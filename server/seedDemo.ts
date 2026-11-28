import crypto from 'node:crypto';
import { getAddress } from 'viem';
import { db, encryptSensitive } from './db.ts';
import { recordFeeEntryIdempotent } from './indexer.ts';

/**
 * Garante contas de demonstração para o Modo Sandbox Preview (sem chaves privadas no servidor),
 * permitindo testar o fluxo completo entre duas partes (vínculo mútuo, cobrança, envio e fatura).
 */
export function ensureSandboxDemoData(userAAddressRaw: string, userBAddressRaw: string): {
  userAId: string;
  userBId: string;
} {
  const addrA = getAddress(userAAddressRaw);
  const addrB = getAddress(userBAddressRaw);
  const now = new Date();
  const createdOld = new Date(now.getTime() - 18 * 86400_000).toISOString();
  const graceExpired = new Date(now.getTime() - 2 * 86400_000).toISOString();

  const existingA = db
    .prepare('SELECT id FROM users WHERE primary_address = ?')
    .get(addrA) as { id: string } | undefined;
  const existingB = db
    .prepare('SELECT id FROM users WHERE primary_address = ?')
    .get(addrB) as { id: string } | undefined;

  if (existingA && existingB) {
    return { userAId: existingA.id, userBId: existingB.id };
  }

  const userAId = existingA?.id ?? crypto.randomUUID();
  const userBId = existingB?.id ?? crypto.randomUUID();

  if (!existingA) {
    db.prepare(`
      INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
      VALUES (?, ?, 'Maria Silva (Conta A)', 'N1', 'ativo', 15, 1, ?)
    `).run(userAId, addrA, createdOld);

    db.prepare(`
      INSERT OR IGNORE INTO wallet_registrations (id, user_id, address, wallet_type, network, proof_signature, verified_at)
      VALUES (?, ?, ?, 'login', NULL, 'sandbox-verified', ?)
    `).run(crypto.randomUUID(), userAId, addrA, createdOld);
  }

  if (!existingB) {
    db.prepare(`
      INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
      VALUES (?, ?, 'João Costa (Conta B)', 'N0', 'ativo', 10, 1, ?)
    `).run(userBId, addrB, createdOld);

    db.prepare(`
      INSERT OR IGNORE INTO wallet_registrations (id, user_id, address, wallet_type, network, proof_signature, verified_at)
      VALUES (?, ?, ?, 'login', NULL, 'sandbox-verified', ?)
    `).run(crypto.randomUUID(), userBId, addrB, createdOld);
  }

  // Cria vínculo mútuo ativo entre A e B se não existir
  const linkRow = db
    .prepare('SELECT id FROM links WHERE (user_a_id = ? AND user_b_id = ?) OR (user_a_id = ? AND user_b_id = ?)')
    .get(userAId, userBId, userBId, userAId) as { id: string } | undefined;

  const linkId = linkRow?.id ?? crypto.randomUUID();
  if (!linkRow) {
    const linkAcceptedAt = new Date(now.getTime() - 5 * 86400_000).toISOString();
    const reducedLimitUntil = new Date(now.getTime() - 3 * 86400_000).toISOString();
    db.prepare(`
      INSERT INTO links (id, user_a_id, user_b_id, status, accepted_at, eip712_signature, reduced_limit_until, created_at)
      VALUES (?, ?, ?, 'ativo', ?, 'sandbox-eip712-verified', ?, ?)
    `).run(linkId, userAId, userBId, linkAcceptedAt, reducedLimitUntil, linkAcceptedAt);

    db.prepare(`
      INSERT OR IGNORE INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, link_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'base', 'ativo', ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      userAId,
      encryptSensitive('João Costa (Freela)'),
      addrB,
      graceExpired,
      linkId,
      linkAcceptedAt,
      linkAcceptedAt
    );

    db.prepare(`
      INSERT OR IGNORE INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, link_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'base', 'ativo', ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      userBId,
      encryptSensitive('Maria Silva (Cliente)'),
      addrA,
      graceExpired,
      linkId,
      linkAcceptedAt,
      linkAcceptedAt
    );

    // Uma cobrança pendente de Maria -> João para demonstração imediata
    const chargeId = crypto.randomUUID();
    const publicId = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(now.getTime() + 6 * 86400_000).toISOString();
    db.prepare(`
      INSERT INTO charges (
        id, public_id, collector_user_id, payer_user_id, link_id, value_mode,
        brl_cents, accepted_networks_json, accepted_tokens_json, description_sanitized,
        expires_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, 'fixed_brl', 45000, ?, ?, 'Consultoria de Design — Novembro', ?, 'pendente', ?)
    `).run(
      chargeId,
      publicId,
      userAId,
      userBId,
      linkId,
      JSON.stringify(['base', 'polygon', 'arbitrum']),
      JSON.stringify(['USDC', 'USDT']),
      expiresAt,
      now.toISOString()
    );

    // Um lançamento de taxa aberto para Maria (de um envio anterior já confirmado)
    recordFeeEntryIdempotent({
      userId: userAId,
      opType: 'send',
      opId: `seed-transfer-${userAId}`,
      baseBrlCents: 80000,
      bps: 50,
      feeUsdMicros: 700000, // US$ 0,70
      rateUsdBrl: 5.75,
      feeBrlCents: 403, // R$ 4,03
    });
  }

  return { userAId, userBId };
}
