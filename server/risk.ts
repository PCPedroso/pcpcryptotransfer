import crypto from 'node:crypto';
import { getAddress } from 'viem';
import {
  CONTACT_GRACE_MAX_BRL_CENTS,
  LINK_NEW_HOURS,
  TIER_CYCLE_META,
  type LimitUsageSummary,
  type TierLevel,
} from '../shared/types.ts';
import { db, decryptSensitive } from './db.ts';

// Lista de endereços sancionados / bloqueados por emissores (exemplos conhecidos de OFAC/listas públicas para triagem)
const SANCTIONED_OR_BLOCKED_ADDRESSES = new Set<string>([
  '0x8589427373d6d84e98730d7795d8f6f8731fda16',
  '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
  '0x722122df12d4e14e63ac3b65a5a37e6d84164533',
  '0x000000000000000000000000000000000000dead',
]);

export function screenAddress(rawAddress: string): {
  allowed: boolean;
  checksumAddress?: `0x${string}`;
  reason?: string;
  flaggedCode?: string;
} {
  let checksumAddress: `0x${string}`;
  try {
    checksumAddress = getAddress(rawAddress.trim());
  } catch {
    return { allowed: false, reason: 'Endereço EVM inválido (checksum EIP-55 incorreto).' };
  }

  if (SANCTIONED_OR_BLOCKED_ADDRESSES.has(checksumAddress.toLowerCase())) {
    return {
      allowed: false,
      checksumAddress,
      flaggedCode: 'SANCTIONS_OR_ISSUER_BLOCKLIST',
      reason: 'Endereço sinalizado na triagem de sanções ou bloqueado pelo emissor do token.',
    };
  }

  return { allowed: true, checksumAddress };
}

/**
 * Detecta possível address poisoning comparando prefixo (4 hex após 0x) e sufixo (4 hex finais)
 * com contatos já existentes do usuário.
 */
export function detectSimilarContacts(
  userId: string,
  candidateAddress: string
): Array<{ contactId: string; nickname: string; address: string; network: string }> {
  const norm = candidateAddress.toLowerCase();
  const prefix = norm.slice(2, 6);
  const suffix = norm.slice(-4);

  const rows = db
    .prepare('SELECT id, nickname_enc, address, network FROM contacts WHERE owner_user_id = ?')
    .all(userId) as Array<{ id: string; nickname_enc: string; address: string; network: string }>;

  const matches: Array<{ contactId: string; nickname: string; address: string; network: string }> = [];
  for (const r of rows) {
    const other = r.address.toLowerCase();
    if (other === norm) continue;
    if (other.slice(2, 6) === prefix && other.slice(-4) === suffix) {
      matches.push({
        contactId: r.id,
        nickname: decryptSensitive(r.nickname_enc),
        address: r.address,
        network: r.network,
      });
    }
  }
  return matches;
}

export function getActiveLimitPolicy(tier: TierLevel, family: 'send' | 'charge'): {
  perOpBrlCents: number;
  h24BrlCents: number;
  d30BrlCents: number;
} {
  const row = db
    .prepare(
      'SELECT per_op_brl_cents, h24_brl_cents, d30_brl_cents FROM limit_policies WHERE tier = ? AND family = ? ORDER BY version DESC LIMIT 1'
    )
    .get(tier, family) as
    | { per_op_brl_cents: number; h24_brl_cents: number; d30_brl_cents: number }
    | undefined;

  return {
    perOpBrlCents: row?.per_op_brl_cents ?? 30000,
    h24BrlCents: row?.h24_brl_cents ?? 50000,
    d30BrlCents: row?.d30_brl_cents ?? 200000,
  };
}

export function isKillSwitchActive(): boolean {
  const row = db
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get('kill_switch') as { value: string } | undefined;
  return row?.value === 'on';
}

export function getUserLimitUsage(userId: string): LimitUsageSummary {
  const user = db
    .prepare('SELECT tier, status, freeze_reason FROM users WHERE id = ?')
    .get(userId) as { tier: TierLevel; status: string; freeze_reason: string | null } | undefined;

  const tier: TierLevel = user?.tier ?? 'N0';
  const sendPolicy = getActiveLimitPolicy(tier, 'send');
  const chargePolicy = getActiveLimitPolicy(tier, 'charge');
  const cycleMeta = TIER_CYCLE_META[tier];

  const since24h = new Date(Date.now() - 24 * 3600_000).toISOString();
  const since30d = new Date(Date.now() - 30 * 86400_000).toISOString();

  const send24 = (
    db
      .prepare(
        `SELECT COALESCE(SUM(brl_cents), 0) as s FROM transfers WHERE user_id = ? AND status IN ('pendente', 'confirmada') AND created_at >= ?`
      )
      .get(userId, since24h) as { s: number }
  ).s;

  const send30 = (
    db
      .prepare(
        `SELECT COALESCE(SUM(brl_cents), 0) as s FROM transfers WHERE user_id = ? AND status IN ('pendente', 'confirmada') AND created_at >= ?`
      )
      .get(userId, since30d) as { s: number }
  ).s;

  const charge24 = (
    db
      .prepare(
        `SELECT COALESCE(SUM(COALESCE(paid_brl_cents, brl_cents, 0)), 0) as s FROM charges WHERE collector_user_id = ? AND status IN ('pendente', 'paga') AND created_at >= ?`
      )
      .get(userId, since24h) as { s: number }
  ).s;

  const charge30 = (
    db
      .prepare(
        `SELECT COALESCE(SUM(COALESCE(paid_brl_cents, brl_cents, 0)), 0) as s FROM charges WHERE collector_user_id = ? AND status IN ('pendente', 'paga') AND created_at >= ?`
      )
      .get(userId, since30d) as { s: number }
  ).s;

  const dailyChargesCreated = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM charges WHERE collector_user_id = ? AND created_at >= ?`
      )
      .get(userId, since24h) as { c: number }
  ).c;

  const dailyLinksCreated = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM link_invites WHERE inviter_user_id = ? AND created_at >= ?`
      )
      .get(userId, since24h) as { c: number }
  ).c;

  const pendingFeeBrlCents = (
    db
      .prepare(
        `SELECT COALESCE(SUM(fee_brl_cents), 0) as s FROM fee_entries WHERE user_id = ? AND status IN ('aberta', 'em_fatura')`
      )
      .get(userId) as { s: number }
  ).s;

  const overdueCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM invoices WHERE user_id = ? AND status = 'vencida'`)
      .get(userId) as { c: number }
  ).c;

  // Verifica trava de idade máxima de taxa
  const oldestOpenFee = db
    .prepare(
      `SELECT created_at FROM fee_entries WHERE user_id = ? AND status IN ('aberta', 'em_fatura') ORDER BY created_at ASC LIMIT 1`
    )
    .get(userId) as { created_at: string } | undefined;

  let hasExpiredFeeAge = false;
  if (oldestOpenFee) {
    const ageDays = (Date.now() - new Date(oldestOpenFee.created_at).getTime()) / 86400_000;
    if (ageDays > cycleMeta.maxFeeAgeDays) {
      hasExpiredFeeAge = true;
    }
  }

  let blockReason: string | null = null;
  if (isKillSwitchActive()) {
    blockReason = 'Modo de manutenção ativo: novos envios e cobranças estão temporariamente pausados.';
  } else if (user?.status === 'congelado') {
    blockReason = user.freeze_reason || 'Conta congelada para análise de risco.';
  } else if (overdueCount > 0) {
    blockReason = 'Você possui fatura vencida. Quite a fatura pendente para liberar novos envios e cobranças.';
  } else if (pendingFeeBrlCents >= cycleMeta.pendingFeeCapBrlCents) {
    blockReason = `Teto de taxa pendente (${(cycleMeta.pendingFeeCapBrlCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) atingido. Quite parte da fatura para continuar.`;
  } else if (hasExpiredFeeAge) {
    blockReason = `Há taxa pendente acima da idade máxima de ${cycleMeta.maxFeeAgeDays} dias. Quite a fatura para liberar operações.`;
  }

  return {
    tier,
    sendLimits: {
      ...sendPolicy,
      used24hBrlCents: send24,
      used30dBrlCents: send30,
    },
    chargeLimits: {
      ...chargePolicy,
      used24hBrlCents: charge24,
      used30dBrlCents: charge30,
      dailyChargesCreated,
      dailyChargesCap: cycleMeta.dailyChargesLimit,
      dailyLinksCreated,
      dailyLinksCap: cycleMeta.dailyLinksLimit,
    },
    pendingFeeBrlCents,
    pendingFeeCapBrlCents: cycleMeta.pendingFeeCapBrlCents,
    hasOverdueInvoice: overdueCount > 0,
    canSendOrCreateCharge: blockReason === null,
    blockReason,
  };
}

export function validateSendAgainstLimits(params: {
  userId: string;
  contactId: string;
  brlCents: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  const summary = getUserLimitUsage(params.userId);
  if (!summary.canSendOrCreateCharge) {
    return {
      ok: false,
      code: 'OPERATION_BLOCKED',
      message: summary.blockReason ?? 'Operação bloqueada.',
    };
  }

  const contact = db
    .prepare('SELECT status, grace_until FROM contacts WHERE id = ? AND owner_user_id = ?')
    .get(params.contactId, params.userId) as
    | { status: string; grace_until: string }
    | undefined;

  if (!contact) {
    return { ok: false, code: 'CONTACT_NOT_FOUND', message: 'Contato não encontrado.' };
  }
  if (contact.status === 'bloqueado') {
    return { ok: false, code: 'CONTACT_BLOCKED', message: 'Contato bloqueado.' };
  }
  if (new Date(contact.grace_until).getTime() > Date.now() && params.brlCents > CONTACT_GRACE_MAX_BRL_CENTS) {
    return {
      ok: false,
      code: 'CONTACT_IN_GRACE_PERIOD',
      message: `Contato em carência de 24h: limite máximo de R$ 300,00 até ${new Date(contact.grace_until).toLocaleString('pt-BR')}.`,
    };
  }

  const { sendLimits } = summary;
  if (params.brlCents > sendLimits.perOpBrlCents) {
    return {
      ok: false,
      code: 'LIMIT_PER_OP_EXCEEDED',
      message: 'Valor excede o limite por operação do seu nível atual.',
    };
  }
  if (sendLimits.used24hBrlCents + params.brlCents > sendLimits.h24BrlCents) {
    return {
      ok: false,
      code: 'LIMIT_24H_EXCEEDED',
      message: 'Valor excede o limite móvel de 24 horas do seu nível atual.',
    };
  }
  if (sendLimits.used30dBrlCents + params.brlCents > sendLimits.d30BrlCents) {
    return {
      ok: false,
      code: 'LIMIT_30D_EXCEEDED',
      message: 'Valor excede o limite móvel de 30 dias do seu nível atual.',
    };
  }

  return { ok: true };
}

export function validateChargeAgainstLimits(params: {
  collectorUserId: string;
  linkAcceptedAt: string;
  brlCents: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  const summary = getUserLimitUsage(params.collectorUserId);
  if (!summary.canSendOrCreateCharge) {
    return {
      ok: false,
      code: 'OPERATION_BLOCKED',
      message: summary.blockReason ?? 'Operação bloqueada.',
    };
  }

  const { chargeLimits } = summary;
  if (chargeLimits.dailyChargesCreated >= chargeLimits.dailyChargesCap) {
    return {
      ok: false,
      code: 'DAILY_CHARGE_COUNT_EXCEEDED',
      message: `Limite diário de ${chargeLimits.dailyChargesCap} cobranças criadas atingido para o nível ${summary.tier}.`,
    };
  }

  const linkAgeHours = (Date.now() - new Date(params.linkAcceptedAt).getTime()) / 3600_000;
  const effectivePerOp =
    linkAgeHours < LINK_NEW_HOURS
      ? Math.floor(chargeLimits.perOpBrlCents * 0.5)
      : chargeLimits.perOpBrlCents;

  if (params.brlCents > effectivePerOp) {
    return {
      ok: false,
      code: linkAgeHours < LINK_NEW_HOURS ? 'NEW_LINK_LIMIT_EXCEEDED' : 'LIMIT_PER_OP_EXCEEDED',
      message:
        linkAgeHours < LINK_NEW_HOURS
          ? 'Vínculo com menos de 48h possui limite reduzido para 50% do nível.'
          : 'Valor excede o limite por cobrança do seu nível atual.',
    };
  }

  if (chargeLimits.used24hBrlCents + params.brlCents > chargeLimits.h24BrlCents) {
    return {
      ok: false,
      code: 'LIMIT_24H_EXCEEDED',
      message: 'Cobrança excede o limite móvel de 24 horas do seu nível.',
    };
  }

  if (chargeLimits.used30dBrlCents + params.brlCents > chargeLimits.d30BrlCents) {
    return {
      ok: false,
      code: 'LIMIT_30D_EXCEEDED',
      message: 'Cobrança excede o limite móvel de 30 dias do seu nível.',
    };
  }

  return { ok: true };
}

export function evaluateAttentionRules(
  userId: string,
  opType: 'send' | 'charge',
  brlCents: number
): void {
  const user = db.prepare('SELECT tier FROM users WHERE id = ?').get(userId) as
    | { tier: TierLevel }
    | undefined;
  if (!user) return;
  const policy = getActiveLimitPolicy(user.tier, opType);
  const since24h = new Date(Date.now() - 24 * 3600_000).toISOString();

  // Regra 1: Fracionamento (3+ operações entre 70% e 100% do limite por operação em 24h)
  const threshold = Math.floor(policy.perOpBrlCents * 0.7);
  if (brlCents >= threshold) {
    const countNearLimit =
      opType === 'send'
        ? (
            db
              .prepare(
                `SELECT COUNT(*) as c FROM transfers WHERE user_id = ? AND brl_cents >= ? AND created_at >= ?`
              )
              .get(userId, threshold, since24h) as { c: number }
          ).c
        : (
            db
              .prepare(
                `SELECT COUNT(*) as c FROM charges WHERE collector_user_id = ? AND COALESCE(paid_brl_cents, brl_cents, 0) >= ? AND created_at >= ?`
              )
              .get(userId, threshold, since24h) as { c: number }
          ).c;

    if (countNearLimit >= 3) {
      db.prepare(`
        INSERT INTO risk_events (id, user_id, rule_code, severity, details_json, decision, created_at)
        VALUES (?, ?, 'STRUCTURING_PATTERN', 'media', ?, 'pendente_analise', ?)
      `).run(
        crypto.randomUUID(),
        userId,
        JSON.stringify({ opType, countNearLimit, thresholdBrlCents: threshold }),
        new Date().toISOString()
      );
    }
  }
}

export function evaluateAndPromoteTier(userId: string): void {
  const user = db
    .prepare('SELECT id, tier, status, promotion_locked_until, created_at FROM users WHERE id = ?')
    .get(userId) as
    | {
        id: string;
        tier: TierLevel;
        status: string;
        promotion_locked_until: string | null;
        created_at: string;
      }
    | undefined;

  if (!user || user.status !== 'ativo') return;
  if (user.promotion_locked_until && new Date(user.promotion_locked_until).getTime() > Date.now()) {
    return;
  }

  const pendingFee = (
    db
      .prepare(
        `SELECT COALESCE(SUM(fee_brl_cents), 0) as s FROM fee_entries WHERE user_id = ? AND status IN ('aberta', 'em_fatura')`
      )
      .get(userId) as { s: number }
  ).s;
  if (pendingFee > 0) return;

  const confirmedReports = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM reports WHERE reported_user_id = ? AND status = 'confirmado'`
      )
      .get(userId) as { c: number }
  ).c;
  if (confirmedReports > 0) return;

  const ageDays = (Date.now() - new Date(user.created_at).getTime()) / 86400_000;
  const completedOps = (
    db
      .prepare(`SELECT COUNT(*) as c FROM transfers WHERE user_id = ? AND status = 'confirmada'`)
      .get(userId) as { c: number }
  ).c;
  const activeLinks = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM links WHERE (user_a_id = ? OR user_b_id = ?) AND status = 'ativo'`
      )
      .get(userId, userId) as { c: number }
  ).c;
  const volumeCents = (
    db
      .prepare(
        `SELECT COALESCE(SUM(brl_cents), 0) as s FROM transfers WHERE user_id = ? AND status = 'confirmada'`
      )
      .get(userId) as { s: number }
  ).s;

  if (user.tier === 'N0' && ageDays >= 7 && completedOps >= 3 && activeLinks >= 1) {
    db.prepare(`UPDATE users SET tier = 'N1' WHERE id = ?`).run(userId);
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, body, created_at)
      VALUES (?, ?, 'tier_up', 'Nível promovido para N1 Ativo', 'Seus limites de envio e cobrança foram ampliados automaticamente.', ?)
    `).run(crypto.randomUUID(), userId, new Date().toISOString());
  } else if (user.tier === 'N1' && ageDays >= 30 && volumeCents >= 500000 && activeLinks >= 3) {
    db.prepare(`UPDATE users SET tier = 'N2' WHERE id = ?`).run(userId);
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, body, created_at)
      VALUES (?, ?, 'tier_up', 'Nível promovido para N2 Confiável', 'Você atingiu o nível N2 Confiável sem envio de documentos.', ?)
    `).run(crypto.randomUUID(), userId, new Date().toISOString());
  }
}
