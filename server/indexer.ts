import crypto from 'node:crypto';
import { createPublicClient, fallback, http, parseAbiItem, decodeEventLog, encodeFunctionData } from 'viem';
import { getNetworkConfig, getTokenConfig, type NetworkKey, type TokenSymbol } from '../shared/networks.ts';
import { TIER_CYCLE_META, type TierLevel } from '../shared/types.ts';
import { db } from './db.ts';
import { getCurrentQuote } from './quotes.ts';
import { evaluateAndPromoteTier } from './risk.ts';

const ERC20_TRANSFER_EVENT = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)'
);

const ERC20_TRANSFER_ABI = [
  {
    name: 'transfer',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

function getPublicClient(networkKey: NetworkKey) {
  const net = getNetworkConfig(networkKey);
  if (!net) throw new Error(`Rede não suportada: ${networkKey}`);
  const envRpcKey = `RPC_${networkKey.toUpperCase().replace(/-/g, '_')}_URL`;
  const customRpc = process.env[envRpcKey]?.trim();
  const urls = customRpc ? [customRpc, ...net.rpcUrls] : net.rpcUrls;
  return createPublicClient({
    transport: fallback(urls.map((u) => http(u, { timeout: 5000 }))),
  });
}

export async function simulateErc20Transfer(params: {
  network: NetworkKey;
  token: TokenSymbol;
  from: `0x${string}`;
  to: `0x${string}`;
  amountSmallest: string;
  isSandbox: boolean;
}): Promise<{ ok: boolean; simulated: boolean; estimatedGasUnits: string; warning?: string }> {
  const tok = getTokenConfig(params.network, params.token);
  if (!tok) {
    return { ok: false, simulated: false, estimatedGasUnits: '0', warning: 'Token não configurado nesta rede.' };
  }

  if (params.isSandbox) {
    return {
      ok: true,
      simulated: true,
      estimatedGasUnits: '52400',
    };
  }

  try {
    const client = getPublicClient(params.network);
    const data = encodeFunctionData({
      abi: ERC20_TRANSFER_ABI,
      functionName: 'transfer',
      args: [params.to, BigInt(params.amountSmallest)],
    });
    await client.call({
      account: params.from,
      to: tok.address,
      data,
    });
    const gas = await client.estimateGas({
      account: params.from,
      to: tok.address,
      data,
    });
    return {
      ok: true,
      simulated: true,
      estimatedGasUnits: gas.toString(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha na simulação eth_call.';
    return {
      ok: false,
      simulated: false,
      estimatedGasUnits: '0',
      warning: `Simulação on-chain falhou (verifique saldo do token e gás nativo): ${msg.slice(0, 140)}`,
    };
  }
}

export function ensureOpenInvoice(userId: string): string {
  const existing = db
    .prepare(`SELECT id FROM invoices WHERE user_id = ? AND status = 'aberta' ORDER BY created_at DESC LIMIT 1`)
    .get(userId) as { id: string } | undefined;

  if (existing) return existing.id;

  const user = db.prepare('SELECT tier, closing_day FROM users WHERE id = ?').get(userId) as
    | { tier: TierLevel; closing_day: number }
    | undefined;
  const tier = user?.tier ?? 'N0';
  const meta = TIER_CYCLE_META[tier];

  const now = new Date();
  const periodEnd = new Date(now.getTime() + meta.invoiceCloseDays * 86400_000);
  const dueAt = new Date(periodEnd.getTime() + meta.invoicePayGraceDays * 86400_000);
  const id = crypto.randomUUID();

  db.prepare(`
    INSERT INTO invoices (id, user_id, period_start, period_end, due_at, total_usd_micros, total_brl_cents, paid_usd_micros, paid_brl_cents, status, created_at)
    VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, 'aberta', ?)
  `).run(id, userId, now.toISOString(), periodEnd.toISOString(), dueAt.toISOString(), now.toISOString());

  return id;
}

export const recordFeeEntryIdempotent = db.transaction(
  (params: {
    userId: string;
    opType: 'send' | 'charge';
    opId: string;
    baseBrlCents: number;
    bps: number;
    feeUsdMicros: number;
    rateUsdBrl: number;
    feeBrlCents: number;
  }) => {
    const exists = db
      .prepare('SELECT id FROM fee_entries WHERE op_type = ? AND op_id = ?')
      .get(params.opType, params.opId) as { id: string } | undefined;
    if (exists) return exists.id;

    const invoiceId = ensureOpenInvoice(params.userId);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO fee_entries (id, user_id, op_type, op_id, base_brl_cents, bps, fee_usd_micros, rate_usd_brl, fee_brl_cents, status, invoice_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'em_fatura', ?, ?)
    `).run(
      id,
      params.userId,
      params.opType,
      params.opId,
      params.baseBrlCents,
      params.bps,
      params.feeUsdMicros,
      params.rateUsdBrl,
      params.feeBrlCents,
      invoiceId,
      now
    );

    db.prepare(`
      UPDATE invoices
      SET total_usd_micros = total_usd_micros + ?, total_brl_cents = total_brl_cents + ?
      WHERE id = ?
    `).run(params.feeUsdMicros, params.feeBrlCents, invoiceId);

    return id;
  }
);

export async function processConfirmationTick(): Promise<void> {
  // 1. Atualiza transferências pendentes
  const pendingTransfers = db
    .prepare(`
      SELECT t.*, u.is_sandbox
      FROM transfers t
      JOIN users u ON u.id = t.user_id
      WHERE t.status = 'pendente' AND t.tx_hash IS NOT NULL
    `)
    .all() as Array<{
    id: string;
    user_id: string;
    recipient_address: string;
    token: TokenSymbol;
    network: NetworkKey;
    amount_smallest: string;
    brl_cents: number;
    fee_bps: number;
    fee_usd_micros: number;
    fee_brl_cents: number;
    tx_hash: string;
    confirmations: number;
    required_confirmations: number;
    is_sandbox: number;
  }>;

  const quote = await getCurrentQuote();

  for (const tr of pendingTransfers) {
    if (tr.is_sandbox && tr.tx_hash.startsWith('0xsandbox_')) {
      const nextConf = Math.min(tr.required_confirmations, tr.confirmations + 2);
      if (nextConf >= tr.required_confirmations) {
        const now = new Date().toISOString();
        db.prepare(`
          UPDATE transfers SET confirmations = ?, status = 'confirmada', confirmed_at = ? WHERE id = ?
        `).run(nextConf, now, tr.id);

        recordFeeEntryIdempotent({
          userId: tr.user_id,
          opType: 'send',
          opId: tr.id,
          baseBrlCents: tr.brl_cents,
          bps: tr.fee_bps,
          feeUsdMicros: tr.fee_usd_micros,
          rateUsdBrl: quote.usdBrl,
          feeBrlCents: tr.fee_brl_cents,
        });
        evaluateAndPromoteTier(tr.user_id);
      } else {
        db.prepare('UPDATE transfers SET confirmations = ? WHERE id = ?').run(nextConf, tr.id);
      }
      continue;
    }

    // Verificação real on-chain via viem
    try {
      const client = getPublicClient(tr.network);
      const receipt = await client.getTransactionReceipt({ hash: tr.tx_hash as `0x${string}` });
      if (receipt.status === 'reverted') {
        db.prepare(`UPDATE transfers SET status = 'falhou' WHERE id = ?`).run(tr.id);
        continue;
      }
      const currentBlock = await client.getBlockNumber();
      const confs = Number(currentBlock - receipt.blockNumber) + 1;
      const tok = getTokenConfig(tr.network, tr.token);

      // Confere evento Transfer do contrato oficial
      let matched = false;
      if (tok) {
        for (const log of receipt.logs) {
          if (log.address.toLowerCase() !== tok.address.toLowerCase()) continue;
          try {
            const parsed = decodeEventLog({
              abi: [ERC20_TRANSFER_EVENT],
              data: log.data,
              topics: log.topics,
            });
            if (
              parsed.args.to.toLowerCase() === tr.recipient_address.toLowerCase() &&
              parsed.args.value.toString() === tr.amount_smallest
            ) {
              matched = true;
              break;
            }
          } catch {
            // ignora logs que não são Transfer
          }
        }
      }

      if (!matched) {
        db.prepare(`UPDATE transfers SET status = 'falhou' WHERE id = ?`).run(tr.id);
        continue;
      }

      if (confs >= tr.required_confirmations) {
        db.prepare(`
          UPDATE transfers SET confirmations = ?, status = 'confirmada', confirmed_at = ? WHERE id = ?
        `).run(confs, new Date().toISOString(), tr.id);

        recordFeeEntryIdempotent({
          userId: tr.user_id,
          opType: 'send',
          opId: tr.id,
          baseBrlCents: tr.brl_cents,
          bps: tr.fee_bps,
          feeUsdMicros: tr.fee_usd_micros,
          rateUsdBrl: quote.usdBrl,
          feeBrlCents: tr.fee_brl_cents,
        });
        evaluateAndPromoteTier(tr.user_id);
      } else {
        db.prepare('UPDATE transfers SET confirmations = ? WHERE id = ?').run(confs, tr.id);
      }
    } catch {
      // Transação ainda no mempool ou RPC temporariamente lento
    }
  }

  // 2. Atualiza cobranças com txHash enviado
  const pendingCharges = db
    .prepare(`
      SELECT c.*, u_pay.is_sandbox as payer_sandbox, u_col.primary_address as collector_address
      FROM charges c
      JOIN users u_pay ON u_pay.id = c.payer_user_id
      JOIN users u_col ON u_col.id = c.collector_user_id
      WHERE c.status = 'pendente' AND c.tx_hash IS NOT NULL
    `)
    .all() as Array<{
    id: string;
    collector_user_id: string;
    payer_user_id: string;
    collector_address: string;
    chosen_network: NetworkKey;
    chosen_token: TokenSymbol;
    paid_brl_cents: number;
    paid_amount_smallest: string;
    fee_bps: number;
    fee_usd_micros: number;
    fee_brl_cents: number;
    tx_hash: string;
    confirmations: number;
    required_confirmations: number;
    payer_sandbox: number;
  }>;

  for (const ch of pendingCharges) {
    if (ch.payer_sandbox && ch.tx_hash.startsWith('0xsandbox_')) {
      const nextConf = Math.min(ch.required_confirmations || 2, ch.confirmations + 2);
      if (nextConf >= (ch.required_confirmations || 2)) {
        const now = new Date().toISOString();
        db.prepare(`
          UPDATE charges SET confirmations = ?, status = 'paga', paid_at = ? WHERE id = ?
        `).run(nextConf, now, ch.id);

        recordFeeEntryIdempotent({
          userId: ch.collector_user_id,
          opType: 'charge',
          opId: ch.id,
          baseBrlCents: ch.paid_brl_cents,
          bps: ch.fee_bps,
          feeUsdMicros: ch.fee_usd_micros,
          rateUsdBrl: quote.usdBrl,
          feeBrlCents: ch.fee_brl_cents,
        });
        db.prepare(`
          INSERT INTO notifications (id, user_id, type, title, body, created_at)
          VALUES (?, ?, 'charge_paid', 'Cobrança recebida', 'Um pagamento de cobrança foi confirmado na rede.', ?)
        `).run(crypto.randomUUID(), ch.collector_user_id, now);
      } else {
        db.prepare('UPDATE charges SET confirmations = ? WHERE id = ?').run(nextConf, ch.id);
      }
      continue;
    }

    try {
      const client = getPublicClient(ch.chosen_network);
      const receipt = await client.getTransactionReceipt({ hash: ch.tx_hash as `0x${string}` });
      if (receipt.status === 'reverted') {
        db.prepare(`UPDATE charges SET status = 'divergente' WHERE id = ?`).run(ch.id);
        continue;
      }
      const currentBlock = await client.getBlockNumber();
      const confs = Number(currentBlock - receipt.blockNumber) + 1;
      const tok = getTokenConfig(ch.chosen_network, ch.chosen_token);

      let matched = false;
      if (tok) {
        for (const log of receipt.logs) {
          if (log.address.toLowerCase() !== tok.address.toLowerCase()) continue;
          try {
            const parsed = decodeEventLog({
              abi: [ERC20_TRANSFER_EVENT],
              data: log.data,
              topics: log.topics,
            });
            if (
              parsed.args.to.toLowerCase() === ch.collector_address.toLowerCase() &&
              parsed.args.value.toString() === ch.paid_amount_smallest
            ) {
              matched = true;
              break;
            }
          } catch {
            // ignore
          }
        }
      }

      if (!matched) {
        db.prepare(`UPDATE charges SET status = 'divergente' WHERE id = ?`).run(ch.id);
        continue;
      }

      if (confs >= (ch.required_confirmations || 2)) {
        const now = new Date().toISOString();
        db.prepare(`
          UPDATE charges SET confirmations = ?, status = 'paga', paid_at = ? WHERE id = ?
        `).run(confs, now, ch.id);

        recordFeeEntryIdempotent({
          userId: ch.collector_user_id,
          opType: 'charge',
          opId: ch.id,
          baseBrlCents: ch.paid_brl_cents,
          bps: ch.fee_bps,
          feeUsdMicros: ch.fee_usd_micros,
          rateUsdBrl: quote.usdBrl,
          feeBrlCents: ch.fee_brl_cents,
        });
      } else {
        db.prepare('UPDATE charges SET confirmations = ? WHERE id = ?').run(confs, ch.id);
      }
    } catch {
      // aguardando confirmação
    }
  }

  // 3. Expira cobranças vencidas sem txHash
  const nowIso = new Date().toISOString();
  db.prepare(`
    UPDATE charges SET status = 'expirada'
    WHERE status = 'pendente' AND tx_hash IS NULL AND expires_at < ?
  `).run(nowIso);

  // 4. Fecha faturas cujo período encerrou e marca vencidas
  const openInvoicesToClose = db
    .prepare(`SELECT id, total_usd_micros FROM invoices WHERE status = 'aberta' AND period_end < ?`)
    .all(nowIso) as Array<{ id: string; total_usd_micros: number }>;

  for (const inv of openInvoicesToClose) {
    if (inv.total_usd_micros === 0) {
      // Sem lançamentos no ciclo: renova o ciclo sem gerar fatura vazia
      db.prepare('DELETE FROM invoices WHERE id = ?').run(inv.id);
    } else {
      db.prepare(`UPDATE invoices SET status = 'fechada', closed_at = ? WHERE id = ?`).run(nowIso, inv.id);
    }
  }

  db.prepare(`
    UPDATE invoices SET status = 'vencida'
    WHERE status = 'fechada' AND due_at < ? AND paid_usd_micros < total_usd_micros
  `).run(nowIso);
}

export const applyInvoiceSettlementFifo = db.transaction(
  (params: {
    userId: string;
    invoiceId: string;
    txHash: string;
    network: NetworkKey;
    token: TokenSymbol;
    senderAddress: string;
    amountSmallest: string;
    tokenDecimals: number;
    usdMicros: number;
    brlCents: number;
  }) => {
    const now = new Date().toISOString();
    const paymentId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO invoice_payments (
        id, invoice_id, user_id, tx_hash, network, token, sender_address,
        amount_smallest, token_decimals, usd_micros, brl_cents, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmado', ?)
    `).run(
      paymentId,
      params.invoiceId,
      params.userId,
      params.txHash,
      params.network,
      params.token,
      params.senderAddress,
      params.amountSmallest,
      params.tokenDecimals,
      params.usdMicros,
      params.brlCents,
      now
    );

    // Abate lançamentos mais antigos primeiro (FIFO)
    let remainingMicros = params.usdMicros;
    const entries = db
      .prepare(`
        SELECT id, fee_usd_micros FROM fee_entries
        WHERE user_id = ? AND status IN ('aberta', 'em_fatura')
        ORDER BY created_at ASC
      `)
      .all(params.userId) as Array<{ id: string; fee_usd_micros: number }>;

    for (const entry of entries) {
      if (remainingMicros >= entry.fee_usd_micros) {
        db.prepare(`UPDATE fee_entries SET status = 'paga' WHERE id = ?`).run(entry.id);
        remainingMicros -= entry.fee_usd_micros;
      } else {
        break;
      }
    }

    const inv = db
      .prepare('SELECT total_usd_micros, paid_usd_micros, total_brl_cents, paid_brl_cents FROM invoices WHERE id = ?')
      .get(params.invoiceId) as {
      total_usd_micros: number;
      paid_usd_micros: number;
      total_brl_cents: number;
      paid_brl_cents: number;
    };

    const newPaidUsd = inv.paid_usd_micros + params.usdMicros;
    const newPaidBrl = inv.paid_brl_cents + params.brlCents;
    const isFullyPaid = newPaidUsd >= inv.total_usd_micros;

    db.prepare(`
      UPDATE invoices
      SET paid_usd_micros = ?, paid_brl_cents = ?, status = CASE WHEN ? THEN 'paga' ELSE status END,
          paid_at = CASE WHEN ? THEN ? ELSE paid_at END
      WHERE id = ?
    `).run(newPaidUsd, newPaidBrl, isFullyPaid ? 1 : 0, isFullyPaid ? 1 : 0, now, params.invoiceId);

    return { paymentId, isFullyPaid, creditMicros: Math.max(0, newPaidUsd - inv.total_usd_micros) };
  }
);

export function getReconciliationReport(): {
  ledgerTotalUsdMicros: number;
  invoicesTotalUsdMicros: number;
  diffUsdMicros: number;
  balanced: boolean;
} {
  const ledgerSum = (
    db
      .prepare(`SELECT COALESCE(SUM(fee_usd_micros), 0) as s FROM fee_entries WHERE status != 'cancelada'`)
      .get() as { s: number }
  ).s;
  const invSum = (
    db.prepare(`SELECT COALESCE(SUM(total_usd_micros), 0) as s FROM invoices`).get() as { s: number }
  ).s;
  const diff = ledgerSum - invSum;
  return {
    ledgerTotalUsdMicros: ledgerSum,
    invoicesTotalUsdMicros: invSum,
    diffUsdMicros: diff,
    balanced: diff === 0,
  };
}

let indexerTimer: ReturnType<typeof setInterval> | null = null;
export function startIndexerLoop(): void {
  if (indexerTimer) return;
  indexerTimer = setInterval(() => {
    void processConfirmationTick();
  }, 2500);
}
