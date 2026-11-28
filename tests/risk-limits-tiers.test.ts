import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, before, describe, it } from 'node:test';
import { getAddress } from 'viem';
import { db, encryptSensitive, initDatabase } from '../server/db.ts';
import {
  detectSimilarContacts,
  evaluateAndPromoteTier,
  evaluateAttentionRules,
  getUserLimitUsage,
  screenAddress,
  validateChargeAgainstLimits,
  validateSendAgainstLimits,
} from '../server/risk.ts';

function seedUser(opts: {
  id: string;
  address: string;
  tier?: 'N0' | 'N1' | 'N2';
  status?: 'ativo' | 'congelado';
  freezeReason?: string | null;
  createdDaysAgo?: number;
  promotionLockedUntil?: string | null;
}) {
  const created = new Date(Date.now() - (opts.createdDaysAgo ?? 10) * 86400_000).toISOString();
  db.prepare(`
    INSERT INTO users (id, primary_address, display_label, tier, status, freeze_reason, closing_day, promotion_locked_until, is_sandbox, created_at)
    VALUES (?, ?, 'Usuário Teste', ?, ?, ?, 15, ?, 0, ?)
  `).run(
    opts.id,
    getAddress(opts.address),
    opts.tier ?? 'N0',
    opts.status ?? 'ativo',
    opts.freezeReason ?? null,
    opts.promotionLockedUntil ?? null,
    created
  );
}

function seedQuoteAndLock(userId: string, brlCents = 10000): string {
  const quoteId = crypto.randomUUID();
  const lockId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO quotes (id, usd_brl, usdc_usd, usdt_usd, ptax_ref, divergence_pct, sources_json, circuit_breaker_active, created_at)
    VALUES (?, 5.5, 1.0, 1.0, 5.5, 0, '[]', 0, ?)
  `).run(quoteId, now);
  db.prepare(`
    INSERT INTO quote_locks (id, user_id, quote_id, token, network, brl_cents, token_amount_smallest, token_decimals, rate_brl_per_token, fee_bps, fee_usd_micros, fee_brl_cents, expires_at, created_at)
    VALUES (?, ?, ?, 'USDC', 'base', ?, '18181818', 6, 5.5, 50, 90909, 50, ?, ?)
  `).run(lockId, userId, quoteId, brlCents, now, now);
  return lockId;
}

describe('server/risk — triagem, anti-poisoning, limites, fracionamento e promoção de nível', () => {
  before(() => {
    initDatabase();
  });

  afterEach(() => {
    db.prepare('UPDATE system_settings SET value = ? WHERE key = ?').run('off', 'kill_switch');
    db.prepare('DELETE FROM notifications').run();
    db.prepare('DELETE FROM risk_events').run();
    db.prepare('DELETE FROM reports').run();
    db.prepare('DELETE FROM fee_entries').run();
    db.prepare('DELETE FROM invoices').run();
    db.prepare('DELETE FROM charges').run();
    db.prepare('DELETE FROM transfers').run();
    db.prepare('DELETE FROM quote_locks').run();
    db.prepare('DELETE FROM quotes').run();
    db.prepare('DELETE FROM links').run();
    db.prepare('DELETE FROM link_invites').run();
    db.prepare('DELETE FROM contacts').run();
    db.prepare('DELETE FROM wallet_registrations').run();
    db.prepare('DELETE FROM users').run();
  });

  it('screenAddress valida checksum EIP-55 e bloqueia endereços sancionados/queimados', () => {
    assert.equal(screenAddress('nao-e-endereco').allowed, false);

    const sanctioned = screenAddress('0x000000000000000000000000000000000000dead');
    assert.equal(sanctioned.allowed, false);
    assert.equal(sanctioned.flaggedCode, 'SANCTIONS_OR_ISSUER_BLOCKLIST');

    const ok = screenAddress('0x114917ffed1f744f45e3040060a5e8bc5471513c');
    assert.equal(ok.allowed, true);
    assert.equal(ok.checksumAddress, '0x114917FfEd1f744F45e3040060A5E8BC5471513c');
  });

  it('detectSimilarContacts identifica ataque de address poisoning (mesmo prefixo + sufixo)', () => {
    const userId = crypto.randomUUID();
    seedUser({ id: userId, address: '0x1111111111111111111111111111111111111111' });

    const originalAddr = getAddress('0xab1200000000000000000000000000000000cd34');
    const lookalikeAddr = getAddress('0xab1299999999999999999999999999999999cd34');
    const unrelatedAddr = getAddress('0x9999999999999999999999999999999999990000');

    db.prepare(`
      INSERT INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'base', 'ativo', ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      userId,
      encryptSensitive('Fornecedor Principal'),
      originalAddr,
      new Date().toISOString(),
      new Date().toISOString(),
      new Date().toISOString()
    );

    const matches = detectSimilarContacts(userId, lookalikeAddr);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].nickname, 'Fornecedor Principal');

    assert.equal(detectSimilarContacts(userId, originalAddr).length, 0);
    assert.equal(detectSimilarContacts(userId, unrelatedAddr).length, 0);
  });

  it('bloqueia operações por kill switch, conta congelada, fatura vencida, teto e idade de taxa', () => {
    const userId = crypto.randomUUID();
    seedUser({ id: userId, address: '0x2222222222222222222222222222222222222222', tier: 'N0' });
    assert.equal(getUserLimitUsage(userId).canSendOrCreateCharge, true);

    // 1. Kill switch
    db.prepare('UPDATE system_settings SET value = ? WHERE key = ?').run('on', 'kill_switch');
    assert.equal(getUserLimitUsage(userId).canSendOrCreateCharge, false);
    db.prepare('UPDATE system_settings SET value = ? WHERE key = ?').run('off', 'kill_switch');

    // 2. Conta congelada
    db.prepare('UPDATE users SET status = ?, freeze_reason = ? WHERE id = ?').run(
      'congelado',
      'Revisão manual',
      userId
    );
    assert.match(getUserLimitUsage(userId).blockReason ?? '', /Revisão manual/);
    db.prepare('UPDATE users SET status = ?, freeze_reason = NULL WHERE id = ?').run('ativo', userId);

    // 3. Fatura vencida
    const now = new Date().toISOString();
    const invId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO invoices (id, user_id, period_start, period_end, due_at, total_usd_micros, total_brl_cents, status, created_at)
      VALUES (?, ?, ?, ?, ?, 1000000, 550, 'vencida', ?)
    `).run(invId, userId, now, now, now, now);
    assert.equal(getUserLimitUsage(userId).hasOverdueInvoice, true);
    assert.equal(getUserLimitUsage(userId).canSendOrCreateCharge, false);
    db.prepare('DELETE FROM invoices').run();

    // 4. Teto de taxa pendente do nível N0 (R$ 25,00 = 2500 centavos)
    db.prepare(`
      INSERT INTO fee_entries (id, user_id, op_type, op_id, base_brl_cents, bps, fee_usd_micros, rate_usd_brl, fee_brl_cents, status, created_at)
      VALUES (?, ?, 'send', 'op-cap', 500000, 50, 4500000, 5.5, 2500, 'aberta', ?)
    `).run(crypto.randomUUID(), userId, now);
    assert.equal(getUserLimitUsage(userId).canSendOrCreateCharge, false);
    db.prepare('DELETE FROM fee_entries').run();

    // 5. Taxa com idade > 10 dias no nível N0
    const old12d = new Date(Date.now() - 12 * 86400_000).toISOString();
    db.prepare(`
      INSERT INTO fee_entries (id, user_id, op_type, op_id, base_brl_cents, bps, fee_usd_micros, rate_usd_brl, fee_brl_cents, status, created_at)
      VALUES (?, ?, 'send', 'op-age', 10000, 50, 50000, 5.5, 28, 'aberta', ?)
    `).run(crypto.randomUUID(), userId, old12d);
    assert.equal(getUserLimitUsage(userId).canSendOrCreateCharge, false);
  });

  it('valida limites de envio por carência 24h do contato, por operação, 24h e 30d', () => {
    const userId = crypto.randomUUID();
    seedUser({ id: userId, address: '0x3333333333333333333333333333333333333333', tier: 'N1' });

    const contactGraceId = crypto.randomUUID();
    const contactActiveId = crypto.randomUUID();
    const contactBlockedId = crypto.randomUUID();
    const now = new Date().toISOString();
    const future24h = new Date(Date.now() + 20 * 3600_000).toISOString();
    const past24h = new Date(Date.now() - 30 * 3600_000).toISOString();

    db.prepare(`
      INSERT INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, created_at, updated_at)
      VALUES (?, ?, ?, '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'base', 'em_carencia', ?, ?, ?)
    `).run(contactGraceId, userId, encryptSensitive('Novo'), future24h, now, now);

    db.prepare(`
      INSERT INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, created_at, updated_at)
      VALUES (?, ?, ?, '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'base', 'ativo', ?, ?, ?)
    `).run(contactActiveId, userId, encryptSensitive('Antigo'), past24h, now, now);

    db.prepare(`
      INSERT INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, created_at, updated_at)
      VALUES (?, ?, ?, '0xcccccccccccccccccccccccccccccccccccccccc', 'base', 'bloqueado', ?, ?, ?)
    `).run(contactBlockedId, userId, encryptSensitive('Bloqueado'), past24h, now, now);

    // Contato bloqueado
    const resBlocked = validateSendAgainstLimits({ userId, contactId: contactBlockedId, brlCents: 5000 });
    assert.equal(resBlocked.ok, false);
    if (!resBlocked.ok) assert.equal(resBlocked.code, 'CONTACT_BLOCKED');

    // Contato em carência 24h: > R$ 300 bloqueado, <= R$ 300 liberado
    const resGraceFail = validateSendAgainstLimits({ userId, contactId: contactGraceId, brlCents: 35000 });
    assert.equal(resGraceFail.ok, false);
    if (!resGraceFail.ok) assert.equal(resGraceFail.code, 'CONTACT_IN_GRACE_PERIOD');

    assert.equal(validateSendAgainstLimits({ userId, contactId: contactGraceId, brlCents: 30000 }).ok, true);

    // N1 perOp = R$ 1.000 (100000 cents)
    const resPerOp = validateSendAgainstLimits({ userId, contactId: contactActiveId, brlCents: 110000 });
    assert.equal(resPerOp.ok, false);
    if (!resPerOp.ok) assert.equal(resPerOp.code, 'LIMIT_PER_OP_EXCEEDED');

    // Acumula R$ 2.000 nas últimas 24h (N1 h24 = R$ 2.500) -> próximo envio de R$ 600 falha
    const lockId = seedQuoteAndLock(userId, 200000);
    db.prepare(`
      INSERT INTO transfers (id, user_id, contact_id, recipient_address, token, network, amount_smallest, token_decimals, brl_cents, quote_lock_id, fee_bps, fee_usd_micros, fee_brl_cents, required_confirmations, status, idempotency_key, created_at)
      VALUES (?, ?, ?, '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'USDC', 'base', '100', 6, 200000, ?, 50, 50000, 28, 5, 'confirmada', 'k1', ?)
    `).run(crypto.randomUUID(), userId, contactActiveId, lockId, now);

    const res24h = validateSendAgainstLimits({ userId, contactId: contactActiveId, brlCents: 60000 });
    assert.equal(res24h.ok, false);
    if (!res24h.ok) assert.equal(res24h.code, 'LIMIT_24H_EXCEEDED');
  });

  it('validateChargeAgainstLimits reduz em 50% o limite em vínculos com <48h e controla teto diário', () => {
    const collectorId = crypto.randomUUID();
    const payerId = crypto.randomUUID();
    seedUser({ id: collectorId, address: '0x4444444444444444444444444444444444444444', tier: 'N0' });
    seedUser({ id: payerId, address: '0x5555555555555555555555555555555555555555', tier: 'N0' });

    const newLinkAcceptedAt = new Date(Date.now() - 2 * 3600_000).toISOString();
    const oldLinkAcceptedAt = new Date(Date.now() - 72 * 3600_000).toISOString();

    // N0 perOp = R$ 300; em vínculo novo (<48h) cai para R$ 150 (15000 centavos)
    const tooHighForNewLink = validateChargeAgainstLimits({
      collectorUserId: collectorId,
      linkAcceptedAt: newLinkAcceptedAt,
      brlCents: 20000,
    });
    assert.equal(tooHighForNewLink.ok, false);
    if (!tooHighForNewLink.ok) assert.equal(tooHighForNewLink.code, 'NEW_LINK_LIMIT_EXCEEDED');

    assert.equal(
      validateChargeAgainstLimits({
        collectorUserId: collectorId,
        linkAcceptedAt: newLinkAcceptedAt,
        brlCents: 15000,
      }).ok,
      true
    );

    // Após 48h libera até R$ 300
    assert.equal(
      validateChargeAgainstLimits({
        collectorUserId: collectorId,
        linkAcceptedAt: oldLinkAcceptedAt,
        brlCents: 25000,
      }).ok,
      true
    );

    // Atinge limite diário de 3 cobranças no N0
    const linkId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO links (id, user_a_id, user_b_id, status, accepted_at, eip712_signature, reduced_limit_until, created_at)
      VALUES (?, ?, ?, 'ativo', ?, 'sig', ?, ?)
    `).run(linkId, collectorId, payerId, oldLinkAcceptedAt, oldLinkAcceptedAt, oldLinkAcceptedAt);

    for (let i = 0; i < 3; i++) {
      db.prepare(`
        INSERT INTO charges (id, public_id, collector_user_id, payer_user_id, link_id, value_mode, brl_cents, accepted_networks_json, accepted_tokens_json, description_sanitized, expires_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'fixed_brl', 1000, '["base"]', '["USDC"]', 'Teste', ?, 'pendente', ?)
      `).run(
        crypto.randomUUID(),
        `pub-${i}-${crypto.randomUUID()}`,
        collectorId,
        payerId,
        linkId,
        new Date(Date.now() + 86400_000).toISOString(),
        new Date().toISOString()
      );
    }

    const dailyCapHit = validateChargeAgainstLimits({
      collectorUserId: collectorId,
      linkAcceptedAt: oldLinkAcceptedAt,
      brlCents: 1000,
    });
    assert.equal(dailyCapHit.ok, false);
    if (!dailyCapHit.ok) assert.equal(dailyCapHit.code, 'DAILY_CHARGE_COUNT_EXCEEDED');
  });

  it('evaluateAttentionRules detecta fracionamento (3+ operações >=70% do limite em 24h)', () => {
    const userId = crypto.randomUUID();
    seedUser({ id: userId, address: '0x6666666666666666666666666666666666666666', tier: 'N0' });
    const contactId = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, created_at, updated_at)
      VALUES (?, ?, ?, '0xdddddddddddddddddddddddddddddddddddddddd', 'base', 'ativo', ?, ?, ?)
    `).run(contactId, userId, encryptSensitive('Contato'), now, now, now);

    const lockId = seedQuoteAndLock(userId, 25000);
    for (let i = 0; i < 3; i++) {
      db.prepare(`
        INSERT INTO transfers (id, user_id, contact_id, recipient_address, token, network, amount_smallest, token_decimals, brl_cents, quote_lock_id, fee_bps, fee_usd_micros, fee_brl_cents, required_confirmations, status, idempotency_key, created_at)
        VALUES (?, ?, ?, '0xdddddddddddddddddddddddddddddddddddddddd', 'USDC', 'base', '100', 6, 25000, ?, 50, 50000, 28, 5, 'confirmada', ?, ?)
      `).run(crypto.randomUUID(), userId, contactId, lockId, `frac-${i}`, now);
    }

    evaluateAttentionRules(userId, 'send', 25000);
    const events = db
      .prepare(`SELECT rule_code, severity, decision FROM risk_events WHERE user_id = ?`)
      .all(userId) as Array<{ rule_code: string; severity: string; decision: string }>;

    assert.equal(events.length, 1);
    assert.equal(events[0].rule_code, 'STRUCTURING_PATTERN');
    assert.equal(events[0].decision, 'pendente_analise');
  });

  it('evaluateAndPromoteTier promove N0->N1 e N1->N2 respeitando travas de taxa/denúncia/bloqueio', () => {
    const userA = crypto.randomUUID();
    const peer1 = crypto.randomUUID();
    const peer2 = crypto.randomUUID();
    const peer3 = crypto.randomUUID();

    seedUser({ id: userA, address: '0x7777777777777777777777777777777777777777', tier: 'N0', createdDaysAgo: 10 });
    seedUser({ id: peer1, address: '0x8888888888888888888888888888888888888881', tier: 'N0' });
    seedUser({ id: peer2, address: '0x8888888888888888888888888888888888888882', tier: 'N0' });
    seedUser({ id: peer3, address: '0x8888888888888888888888888888888888888883', tier: 'N0' });

    const now = new Date().toISOString();
    const contactId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, created_at, updated_at)
      VALUES (?, ?, ?, '0x8888888888888888888888888888888888888881', 'base', 'ativo', ?, ?, ?)
    `).run(contactId, userA, encryptSensitive('Peer1'), now, now, now);

    db.prepare(`
      INSERT INTO links (id, user_a_id, user_b_id, status, accepted_at, eip712_signature, reduced_limit_until, created_at)
      VALUES (?, ?, ?, 'ativo', ?, 'sig', ?, ?)
    `).run(crypto.randomUUID(), userA, peer1, now, now, now);

    const lockId = seedQuoteAndLock(userA, 20000);
    for (let i = 0; i < 3; i++) {
      db.prepare(`
        INSERT INTO transfers (id, user_id, contact_id, recipient_address, token, network, amount_smallest, token_decimals, brl_cents, quote_lock_id, fee_bps, fee_usd_micros, fee_brl_cents, required_confirmations, status, idempotency_key, created_at)
        VALUES (?, ?, ?, '0x8888888888888888888888888888888888888881', 'USDC', 'base', '100', 6, 20000, ?, 50, 50000, 28, 5, 'confirmada', ?, ?)
      `).run(crypto.randomUUID(), userA, contactId, lockId, `promo-${i}`, now);
    }

    // Se houver taxa aberta, não promove
    const feeId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO fee_entries (id, user_id, op_type, op_id, base_brl_cents, bps, fee_usd_micros, rate_usd_brl, fee_brl_cents, status, created_at)
      VALUES (?, ?, 'send', 'pending-promo', 20000, 50, 50000, 5.5, 28, 'aberta', ?)
    `).run(feeId, userA, now);
    evaluateAndPromoteTier(userA);
    assert.equal((db.prepare('SELECT tier FROM users WHERE id = ?').get(userA) as { tier: string }).tier, 'N0');

    // Quitando a taxa, promove para N1 e cria notificação
    db.prepare(`UPDATE fee_entries SET status = 'paga' WHERE id = ?`).run(feeId);
    evaluateAndPromoteTier(userA);
    assert.equal((db.prepare('SELECT tier FROM users WHERE id = ?').get(userA) as { tier: string }).tier, 'N1');

    const notifs = db
      .prepare(`SELECT type, title FROM notifications WHERE user_id = ?`)
      .all(userA) as Array<{ type: string; title: string }>;
    assert.equal(notifs.length, 1);
    assert.equal(notifs[0].type, 'tier_up');

    // Prepara requisitos para N1 -> N2 (idade >= 30d, volume >= R$ 5.000, 3+ vínculos)
    const old35d = new Date(Date.now() - 35 * 86400_000).toISOString();
    db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(old35d, userA);
    for (const p of [peer2, peer3]) {
      db.prepare(`
        INSERT INTO links (id, user_a_id, user_b_id, status, accepted_at, eip712_signature, reduced_limit_until, created_at)
        VALUES (?, ?, ?, 'ativo', ?, 'sig', ?, ?)
      `).run(crypto.randomUUID(), userA, p, now, now, now);
    }
    db.prepare(`
      INSERT INTO transfers (id, user_id, contact_id, recipient_address, token, network, amount_smallest, token_decimals, brl_cents, quote_lock_id, fee_bps, fee_usd_micros, fee_brl_cents, required_confirmations, status, idempotency_key, created_at)
      VALUES (?, ?, ?, '0x8888888888888888888888888888888888888881', 'USDC', 'base', '100', 6, 460000, ?, 50, 100000, 55, 5, 'confirmada', 'promo-vol', ?)
    `).run(crypto.randomUUID(), userA, contactId, lockId, now);

    evaluateAndPromoteTier(userA);
    assert.equal((db.prepare('SELECT tier FROM users WHERE id = ?').get(userA) as { tier: string }).tier, 'N2');
  });
});
