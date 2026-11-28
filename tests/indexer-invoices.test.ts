import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, before, describe, it } from 'node:test';
import { db, initDatabase } from '../server/db.ts';
import {
  applyInvoiceSettlementFifo,
  ensureOpenInvoice,
  getReconciliationReport,
  processConfirmationTick,
  recordFeeEntryIdempotent,
  simulateErc20Transfer,
} from '../server/indexer.ts';
import { ensureSandboxDemoData } from '../server/seedDemo.ts';

function seedQuote() {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO quotes (id, usd_brl, usdc_usd, usdt_usd, ptax_ref, divergence_pct, sources_json, circuit_breaker_active, created_at)
    VALUES (?, 5.5, 1.0, 1.0, 5.5, 0, '[]', 0, ?)
  `).run(id, now);
  return id;
}

describe('server/indexer & seedDemo — confirmações, livro de taxas, FIFO, faturas e conciliação', () => {
  before(() => {
    initDatabase();
  });

  afterEach(() => {
    db.prepare('DELETE FROM notifications').run();
    db.prepare('DELETE FROM invoice_payments').run();
    db.prepare('DELETE FROM fee_entries').run();
    db.prepare('DELETE FROM invoices').run();
    db.prepare('DELETE FROM charges').run();
    db.prepare('DELETE FROM transfers').run();
    db.prepare('DELETE FROM quote_locks').run();
    db.prepare('DELETE FROM quotes').run();
    db.prepare('DELETE FROM links').run();
    db.prepare('DELETE FROM contacts').run();
    db.prepare('DELETE FROM wallet_registrations').run();
    db.prepare('DELETE FROM users').run();
  });

  it('recordFeeEntryIdempotent evita duplicidade e mantém conciliação global exata', () => {
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
      VALUES (?, '0x1111111111111111111111111111111111111111', 'Maria', 'N1', 'ativo', 15, 1, ?)
    `).run(userId, now);

    const f1 = recordFeeEntryIdempotent({
      userId,
      opType: 'send',
      opId: 'tx-100',
      baseBrlCents: 50000,
      bps: 50,
      feeUsdMicros: 450_000,
      rateUsdBrl: 5.5,
      feeBrlCents: 248,
    });
    // Segunda chamada com mesma chave opType+opId deve retornar o mesmo id sem somar de novo
    const f1Dup = recordFeeEntryIdempotent({
      userId,
      opType: 'send',
      opId: 'tx-100',
      baseBrlCents: 50000,
      bps: 50,
      feeUsdMicros: 450_000,
      rateUsdBrl: 5.5,
      feeBrlCents: 248,
    });
    assert.equal(f1, f1Dup);

    recordFeeEntryIdempotent({
      userId,
      opType: 'charge',
      opId: 'chg-200',
      baseBrlCents: 100000,
      bps: 100,
      feeUsdMicros: 1_800_000,
      rateUsdBrl: 5.5,
      feeBrlCents: 990,
    });

    const inv = db.prepare('SELECT total_usd_micros, total_brl_cents FROM invoices WHERE user_id = ?').get(userId) as {
      total_usd_micros: number;
      total_brl_cents: number;
    };
    assert.equal(inv.total_usd_micros, 2_250_000);
    assert.equal(inv.total_brl_cents, 1238);

    const rec = getReconciliationReport();
    assert.equal(rec.balanced, true);
    assert.equal(rec.diffUsdMicros, 0);
  });

  it('applyInvoiceSettlementFifo abate lançamentos mais antigos primeiro e fecha fatura ao quitar', () => {
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
      VALUES (?, '0x2222222222222222222222222222222222222222', 'João', 'N0', 'ativo', 10, 0, ?)
    `).run(userId, now);

    const invoiceId = ensureOpenInvoice(userId);
    const t1 = new Date(Date.now() - 20_000).toISOString();
    const t2 = new Date(Date.now() - 10_000).toISOString();

    const feeOldId = crypto.randomUUID();
    const feeNewId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO fee_entries (id, user_id, op_type, op_id, base_brl_cents, bps, fee_usd_micros, rate_usd_brl, fee_brl_cents, status, invoice_id, created_at)
      VALUES (?, ?, 'send', 'old-op', 10000, 50, 100_000, 5.5, 55, 'em_fatura', ?, ?)
    `).run(feeOldId, userId, invoiceId, t1);
    db.prepare(`
      INSERT INTO fee_entries (id, user_id, op_type, op_id, base_brl_cents, bps, fee_usd_micros, rate_usd_brl, fee_brl_cents, status, invoice_id, created_at)
      VALUES (?, ?, 'send', 'new-op', 20000, 50, 200_000, 5.5, 110, 'em_fatura', ?, ?)
    `).run(feeNewId, userId, invoiceId, t2);
    db.prepare(`UPDATE invoices SET total_usd_micros = 300000, total_brl_cents = 165 WHERE id = ?`).run(invoiceId);

    // Pagamento parcial quita apenas o lançamento mais antigo (FIFO)
    const partial = applyInvoiceSettlementFifo({
      userId,
      invoiceId,
      txHash: '0xpartialhash123456',
      network: 'base',
      token: 'USDC',
      senderAddress: '0x2222222222222222222222222222222222222222',
      amountSmallest: '150000',
      tokenDecimals: 6,
      usdMicros: 150_000,
      brlCents: 83,
    });
    assert.equal(partial.isFullyPaid, false);
    assert.equal((db.prepare('SELECT status FROM fee_entries WHERE id = ?').get(feeOldId) as { status: string }).status, 'paga');
    assert.equal((db.prepare('SELECT status FROM fee_entries WHERE id = ?').get(feeNewId) as { status: string }).status, 'em_fatura');

    // Quitação final completa a fatura
    const full = applyInvoiceSettlementFifo({
      userId,
      invoiceId,
      txHash: '0xfullhash12345678',
      network: 'base',
      token: 'USDC',
      senderAddress: '0x2222222222222222222222222222222222222222',
      amountSmallest: '200000',
      tokenDecimals: 6,
      usdMicros: 200_000,
      brlCents: 110,
    });
    assert.equal(full.isFullyPaid, true);
    assert.equal(full.creditMicros, 50_000);
    assert.equal((db.prepare('SELECT status FROM fee_entries WHERE id = ?').get(feeNewId) as { status: string }).status, 'paga');
    assert.equal((db.prepare('SELECT status FROM invoices WHERE id = ?').get(invoiceId) as { status: string }).status, 'paga');
  });

  it('processConfirmationTick confirma envios/cobranças sandbox, expira cobranças e fecha/vence faturas', async () => {
    seedQuote();
    const { userAId, userBId } = ensureSandboxDemoData(
      '0xdfBd000000000000000000000000000000004038',
      '0x9999000000000000000000000000000000001111'
    );

    // 1. Transferência sandbox pendente
    const contactA = db.prepare('SELECT id FROM contacts WHERE owner_user_id = ?').get(userAId) as { id: string };
    const lockId = crypto.randomUUID();
    const quoteRow = db.prepare('SELECT id FROM quotes LIMIT 1').get() as { id: string };
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO quote_locks (id, user_id, quote_id, token, network, brl_cents, token_amount_smallest, token_decimals, rate_brl_per_token, fee_bps, fee_usd_micros, fee_brl_cents, expires_at, created_at)
      VALUES (?, ?, ?, 'USDC', 'base', 10000, '18181818', 6, 5.5, 50, 90909, 50, ?, ?)
    `).run(lockId, userAId, quoteRow.id, now, now);

    const trId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO transfers (id, user_id, contact_id, recipient_address, token, network, amount_smallest, token_decimals, brl_cents, quote_lock_id, fee_bps, fee_usd_micros, fee_brl_cents, tx_hash, confirmations, required_confirmations, status, idempotency_key, created_at)
      VALUES (?, ?, ?, '0x9999000000000000000000000000000000001111', 'USDC', 'base', '18181818', 6, 10000, ?, 50, 90909, 50, '0xsandbox_tr_1', 0, 2, 'pendente', 'idem-tick-1', ?)
    `).run(trId, userAId, contactA.id, lockId, now);

    // 2. Cobrança sandbox paga pelo pagador
    const seedCharge = db.prepare('SELECT id FROM charges WHERE collector_user_id = ?').get(userAId) as { id: string };
    db.prepare(`
      UPDATE charges
      SET chosen_network = 'base', chosen_token = 'USDC', paid_brl_cents = 45000,
          paid_amount_smallest = '81818181', paid_token_decimals = 6,
          fee_bps = 100, fee_usd_micros = 818181, fee_brl_cents = 450,
          tx_hash = '0xsandbox_chg_1', confirmations = 0, required_confirmations = 2
      WHERE id = ?
    `).run(seedCharge.id);

    // 3. Cobrança expirada sem tx_hash
    const linkRow = db.prepare('SELECT id FROM links LIMIT 1').get() as { id: string };
    const expiredChargeId = crypto.randomUUID();
    const pastIso = new Date(Date.now() - 3600_000).toISOString();
    db.prepare(`
      INSERT INTO charges (id, public_id, collector_user_id, payer_user_id, link_id, value_mode, brl_cents, accepted_networks_json, accepted_tokens_json, description_sanitized, expires_at, status, created_at)
      VALUES (?, 'expired-pub-1', ?, ?, ?, 'fixed_brl', 5000, '["base"]', '["USDC"]', 'Expirada', ?, 'pendente', ?)
    `).run(expiredChargeId, userAId, userBId, linkRow.id, pastIso, pastIso);

    // 4. Fatura aberta vazia vencida (deve ser excluída) e fatura fechada vencida (deve virar 'vencida')
    const emptyInvId = crypto.randomUUID();
    const pastClosedInvId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO invoices (id, user_id, period_start, period_end, due_at, total_usd_micros, total_brl_cents, status, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 0, 'aberta', ?)
    `).run(emptyInvId, userBId, pastIso, pastIso, pastIso, pastIso);
    db.prepare(`
      INSERT INTO invoices (id, user_id, period_start, period_end, due_at, total_usd_micros, total_brl_cents, paid_usd_micros, status, created_at)
      VALUES (?, ?, ?, ?, ?, 500000, 275, 0, 'fechada', ?)
    `).run(pastClosedInvId, userBId, pastIso, pastIso, pastIso, pastIso);
    db.prepare(`
      INSERT INTO fee_entries (id, user_id, op_type, op_id, base_brl_cents, bps, fee_usd_micros, rate_usd_brl, fee_brl_cents, status, invoice_id, created_at)
      VALUES (?, ?, 'send', 'past-closed-op', 100000, 50, 500000, 5.5, 275, 'em_fatura', ?, ?)
    `).run(crypto.randomUUID(), userBId, pastClosedInvId, pastIso);

    await processConfirmationTick();

    const trAfter = db.prepare('SELECT status, confirmations FROM transfers WHERE id = ?').get(trId) as {
      status: string;
      confirmations: number;
    };
    assert.equal(trAfter.status, 'confirmada');
    assert.equal(trAfter.confirmations, 2);

    const chAfter = db.prepare('SELECT status FROM charges WHERE id = ?').get(seedCharge.id) as { status: string };
    assert.equal(chAfter.status, 'paga');

    const expAfter = db.prepare('SELECT status FROM charges WHERE id = ?').get(expiredChargeId) as { status: string };
    assert.equal(expAfter.status, 'expirada');

    assert.equal(db.prepare('SELECT id FROM invoices WHERE id = ?').get(emptyInvId), undefined);
    assert.equal(
      (db.prepare('SELECT status FROM invoices WHERE id = ?').get(pastClosedInvId) as { status: string }).status,
      'vencida'
    );

    const rec = getReconciliationReport();
    assert.equal(rec.balanced, true);
  });

  it('simulateErc20Transfer e ensureSandboxDemoData são consistentes e idempotentes', async () => {
    const simOk = await simulateErc20Transfer({
      network: 'base',
      token: 'USDC',
      from: '0x1111111111111111111111111111111111111111',
      to: '0x2222222222222222222222222222222222222222',
      amountSmallest: '1000000',
      isSandbox: true,
    });
    assert.equal(simOk.ok, true);
    assert.equal(simOk.estimatedGasUnits, '52400');

    const simUnsupported = await simulateErc20Transfer({
      network: 'base',
      token: 'USDT',
      from: '0x1111111111111111111111111111111111111111',
      to: '0x2222222222222222222222222222222222222222',
      amountSmallest: '1000000',
      isSandbox: true,
    });
    assert.equal(simUnsupported.ok, false);

    const first = ensureSandboxDemoData(
      '0xaaaa000000000000000000000000000000000001',
      '0xbbbb000000000000000000000000000000000002'
    );
    const second = ensureSandboxDemoData(
      '0xaaaa000000000000000000000000000000000001',
      '0xbbbb000000000000000000000000000000000002'
    );
    assert.deepEqual(first, second);
  });
});
