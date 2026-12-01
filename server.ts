import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getAddress } from 'viem';
import { z } from 'zod';
import {
  NETWORK_LIST,
  getNetworkConfig,
  getTokenConfig,
  type NetworkKey,
  type TokenSymbol,
} from './shared/networks.ts';
import {
  CONTACT_GRACE_HOURS,
  HARD_MAX_FEE_BPS,
  MIN_CHARGE_BRL_CENTS,
  TIER_CYCLE_META,
  formatBrlFromCents,
  formatTokenUnits,
  type TierLevel,
} from './shared/types.ts';
import {
  type AuthenticatedRequest,
  addAdminUser,
  buildSiweMessage,
  createSiweNonce,
  getAdminAuthorization,
  getDeterministicSandboxAddresses,
  getEnvAdminEmails,
  listAdminUsers,
  removeAdminUser,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyAdminRequest,
  verifyLinkAcceptSignature,
  verifySiweLogin,
  verifyStepUpTypedSignature,
} from './server/auth.ts';
import { appendAuditLog, db, decryptSensitive, encryptSensitive, hashToken, initDatabase } from './server/db.ts';
import {
  clearSessionUnlockByToken,
  disableEmbeddedPin,
  exportEmbeddedPrivateKey,
  getEmbeddedWalletStatus,
  provisionOrActivateEmbeddedWallet,
  resetForgottenEmbeddedWallet,
  sendEmbeddedErc20Transfer,
  setOrChangeEmbeddedPin,
  signEmbeddedTypedData,
  unlockEmbeddedWalletWithPin,
} from './server/embeddedWallet.ts';
import { type GoogleAuthRequest, requireGoogleAuth } from './server/firebaseAdmin.ts';
import {
  applyInvoiceSettlementFifo,
  ensureOpenInvoice,
  getReconciliationReport,
  simulateErc20Transfer,
  startIndexerLoop,
} from './server/indexer.ts';
import { createServerQuoteLock, getCurrentQuote, refreshQuote, startQuoteScheduler } from './server/quotes.ts';
import {
  detectSimilarContacts,
  evaluateAttentionRules,
  getUserLimitUsage,
  isKillSwitchActive,
  screenAddress,
  validateChargeAgainstLimits,
  validateSendAgainstLimits,
} from './server/risk.ts';
import { ensureSandboxDemoData } from './server/seedDemo.ts';

if (process.env.SKIP_SERVER_BOOTSTRAP !== '1') {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}

export interface CreateApiAppOptions {
  googleAuthMiddleware?: express.RequestHandler;
  disableRateLimit?: boolean;
}

export function createApiApp(options: CreateApiAppOptions = {}): express.Express {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '256kb' }));

  // Cabeçalhos de segurança (compatível com iframe de preview no AI Studio)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Rate limiting simples em memória por IP
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  function rateLimit(maxPerMinute: number) {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (options.disableRateLimit) {
        next();
        return;
      }
      const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
      const now = Date.now();
      const current = rateBuckets.get(key);
      if (!current || current.resetAt < now) {
        rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
        next();
        return;
      }
      if (current.count >= maxPerMinute) {
        res.status(429).json({
          code: 'RATE_LIMITED',
          message: 'Muitas requisições em sequência. Aguarde alguns segundos.',
        });
        return;
      }
      current.count += 1;
      next();
    };
  }

  function sanitizeText(raw: string, maxLen = 160): string {
    return raw
      .replace(/[<>]/g, '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, maxLen);
  }

  const VALID_NETWORK_KEYS = NETWORK_LIST.map((n) => n.key) as [NetworkKey, ...NetworkKey[]];
  const VALID_TOKENS = ['USDC', 'USDT'] as const;
  const googleAuthHandler =
    options.googleAuthMiddleware ??
    ((req: Request, res: Response, next: NextFunction) => {
      void requireGoogleAuth(req as GoogleAuthRequest, res, next);
    });

  // ==========================================
  // 1. Saúde e Configuração Pública
  // ==========================================

  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true, killSwitch: isKillSwitchActive(), timestamp: new Date().toISOString() });
  });

  app.use('/api/v1', (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    googleAuthHandler(req, res, next);
  });

app.get('/api/v1/auth/google-session', (req: GoogleAuthRequest, res) => {
  const authz = getAdminAuthorization(req.googleUser?.email);
  res.json({
    ok: true,
    googleUser: req.googleUser,
    isAdmin: authz.isAdmin,
    adminSource: authz.source,
  });
});

app.get('/api/v1/networks', (_req, res) => {
  res.json({ networks: NETWORK_LIST });
});

// ==========================================
// 2. Autenticação SIWE (EIP-4361) & Sandbox
// ==========================================

app.post('/api/v1/auth/nonce', rateLimit(30), (req, res) => {
  const parsed = z
    .object({
      address: z.string().optional(),
      chainId: z.number().int().positive().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Parâmetros inválidos para gerar nonce.' });
    return;
  }

  let checksumAddr: string | undefined;
  if (parsed.data.address) {
    try {
      checksumAddr = getAddress(parsed.data.address);
    } catch {
      res.status(400).json({ code: 'INVALID_ADDRESS', message: 'Endereço EVM inválido.' });
      return;
    }
  }

  const { nonce, expiresAt } = createSiweNonce(checksumAddr);
  const host = req.headers.host || 'pcpcryptotransfer.app';
  const issuedAt = new Date().toISOString();
  const message = checksumAddr
    ? buildSiweMessage({
        domain: host,
        address: checksumAddr,
        chainId: parsed.data.chainId ?? 8453,
        nonce,
        issuedAt,
        expirationTime: expiresAt,
      })
    : null;

  res.json({ nonce, expiresAt, issuedAt, message });
});

const VALID_PROVIDER_KINDS = [
  'google-embedded',
  'metamask',
  'rabby',
  'coinbase',
  'other',
  'sandbox-a',
  'sandbox-b',
] as const;

interface UserDbRow {
  id: string;
  primary_address: string;
  display_label: string;
  tier: TierLevel;
  status: 'ativo' | 'congelado';
  freeze_reason: string | null;
  closing_day: number;
  promotion_locked_until: string | null;
  is_sandbox: number;
  created_at: string;
}

function serializeUserProfile(user: UserDbRow) {
  return {
    id: user.id,
    primaryAddress: user.primary_address,
    displayLabel: user.display_label,
    tier: user.tier,
    status: user.status,
    freezeReason: user.freeze_reason,
    closingDay: user.closing_day,
    promotionLockedUntil: user.promotion_locked_until,
    createdAt: user.created_at,
    isSandbox: Boolean(user.is_sandbox),
  };
}

app.post('/api/v1/auth/verify', rateLimit(20), async (req: GoogleAuthRequest, res) => {
  const parsed = z
    .object({
      address: z.string(),
      message: z.string().min(10),
      signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
      nonce: z.string().min(16),
      isSandbox: z.boolean().optional(),
      displayLabel: z.string().max(60).optional(),
      providerKind: z.enum(VALID_PROVIDER_KINDS).optional(),
      providerLabel: z.string().max(64).optional(),
      chainId: z.number().int().positive().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_PAYLOAD', message: 'Dados de autenticação SIWE inválidos.' });
    return;
  }

  const verified = await verifySiweLogin({
    address: parsed.data.address,
    message: parsed.data.message,
    signature: parsed.data.signature as `0x${string}`,
    nonce: parsed.data.nonce,
    isSandbox: parsed.data.isSandbox,
  });

  if (!verified.ok) {
    res.status(401).json({ code: 'SIWE_VERIFICATION_FAILED', message: verified.error });
    return;
  }

  const checksum = verified.checksumAddress;
  const sandboxAddrs = getDeterministicSandboxAddresses();
  const existingSandboxRow = db
    .prepare('SELECT is_sandbox FROM users WHERE primary_address = ?')
    .get(checksum) as { is_sandbox: number } | undefined;
  const isSandboxAuth =
    Boolean(parsed.data.isSandbox) ||
    existingSandboxRow?.is_sandbox === 1 ||
    sandboxAddrs.includes(checksum.toLowerCase());

  if (isSandboxAuth) {
    const adminCheck = verifyAdminRequest(req);
    if (!adminCheck.ok) {
      res.status(403).json({
        code: 'ADMIN_ONLY_SANDBOX',
        message: 'O Modo Sandbox está restrito a contas administrativas autenticadas.',
      });
      return;
    }
  }

  const now = new Date().toISOString();
  let user = db
    .prepare('SELECT * FROM users WHERE primary_address = ?')
    .get(checksum) as
    | {
        id: string;
        primary_address: string;
        display_label: string;
        tier: TierLevel;
        status: 'ativo' | 'congelado';
        freeze_reason: string | null;
        closing_day: number;
        promotion_locked_until: string | null;
        is_sandbox: number;
        created_at: string;
      }
    | undefined;

  if (!user) {
    const userId = crypto.randomUUID();
    const closingDay = (new Date().getUTCDate() % 25) + 1;
    const label = parsed.data.displayLabel
      ? sanitizeText(parsed.data.displayLabel, 48)
      : `Carteira ${checksum.slice(0, 6)}…${checksum.slice(-4)}`;

    db.prepare(`
      INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
      VALUES (?, ?, ?, 'N0', 'ativo', ?, ?, ?)
    `).run(userId, checksum, label, closingDay, isSandboxAuth ? 1 : 0, now);

    db.prepare(`
      INSERT INTO wallet_registrations (id, user_id, address, wallet_type, network, proof_signature, verified_at)
      VALUES (?, ?, ?, 'login', NULL, ?, ?)
    `).run(crypto.randomUUID(), userId, checksum, parsed.data.signature.slice(0, 66), now);

    user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as typeof user;
  }

  if (!user) {
    res.status(500).json({ code: 'USER_CREATE_ERROR', message: 'Erro ao criar conta.' });
    return;
  }

  const resolvedProviderKind =
    parsed.data.providerKind ??
    (isSandboxAuth
      ? checksum.toLowerCase() === sandboxAddrs[0]?.toLowerCase()
        ? 'sandbox-a'
        : 'sandbox-b'
      : 'metamask');
  const resolvedProviderLabel =
    sanitizeText(
      parsed.data.providerLabel || (isSandboxAuth ? user.display_label : 'Carteira EVM'),
      64
    ) || 'Carteira EVM';
  const resolvedChainId = parsed.data.chainId ?? 8453;

  db.prepare(`
    INSERT INTO google_wallet_links (
      google_uid, user_id, address, provider_kind, provider_label, chain_id, auto_connect, verified_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(google_uid) DO UPDATE SET
      user_id = excluded.user_id,
      address = excluded.address,
      provider_kind = excluded.provider_kind,
      provider_label = excluded.provider_label,
      chain_id = excluded.chain_id,
      auto_connect = 1,
      verified_at = excluded.verified_at,
      updated_at = excluded.updated_at
  `).run(
    req.googleUser!.uid,
    user.id,
    user.primary_address,
    resolvedProviderKind,
    resolvedProviderLabel,
    resolvedChainId,
    now,
    now
  );

  const token = signSessionToken(user.id, user.primary_address, req.googleUser!.uid);
  res.json({
    token,
    user: serializeUserProfile(user),
  });
});

app.post('/api/v1/auth/restore-linked', rateLimit(30), (req: GoogleAuthRequest, res) => {
  const row = db
    .prepare(`
      SELECT
        l.provider_kind,
        l.provider_label,
        l.chain_id,
        l.auto_connect,
        u.id,
        u.primary_address,
        u.display_label,
        u.tier,
        u.status,
        u.freeze_reason,
        u.closing_day,
        u.promotion_locked_until,
        u.is_sandbox,
        u.created_at
      FROM google_wallet_links l
      INNER JOIN users u ON u.id = l.user_id
      WHERE l.google_uid = ?
    `)
    .get(req.googleUser!.uid) as
    | (UserDbRow & {
        provider_kind: (typeof VALID_PROVIDER_KINDS)[number];
        provider_label: string;
        chain_id: number;
        auto_connect: number;
      })
    | undefined;

  if (!row) {
    res.json({ linked: false, autoConnect: false, restrictedByAdmin: false });
    return;
  }

  const walletMeta = {
    address: row.primary_address,
    providerKind: row.provider_kind,
    providerLabel: row.provider_label,
    chainId: row.chain_id,
  };

  if (row.auto_connect !== 1) {
    res.json({
      linked: true,
      autoConnect: false,
      restrictedByAdmin: false,
      wallet: walletMeta,
    });
    return;
  }

  if (row.is_sandbox === 1 && !verifyAdminRequest(req).ok) {
    res.json({
      linked: true,
      autoConnect: true,
      restrictedByAdmin: true,
      wallet: walletMeta,
    });
    return;
  }

  const token = signSessionToken(row.id, row.primary_address, req.googleUser!.uid);
  const embeddedStatus = getEmbeddedWalletStatus(req.googleUser!.uid, token);
  res.json({
    linked: true,
    autoConnect: true,
    restrictedByAdmin: false,
    token,
    user: serializeUserProfile(row),
    wallet: walletMeta,
    embeddedStatus: embeddedStatus.exists ? embeddedStatus : null,
  });
});

app.post('/api/v1/auth/embedded/provision', rateLimit(15), (req: GoogleAuthRequest, res) => {
  try {
    const result = provisionOrActivateEmbeddedWallet({
      googleUid: req.googleUser!.uid,
      email: req.googleUser!.email,
    });
    const token = signSessionToken(result.user.id, result.user.primary_address, req.googleUser!.uid);
    const embeddedStatus = getEmbeddedWalletStatus(req.googleUser!.uid, token);
    res.json({
      created: result.created,
      token,
      user: serializeUserProfile(result.user),
      wallet: result.wallet,
      embeddedStatus,
    });
  } catch (err) {
    res.status(500).json({
      code: 'EMBEDDED_PROVISION_ERROR',
      message: err instanceof Error ? err.message : 'Erro ao provisionar Carteira Google integrada.',
    });
  }
});

app.post('/api/v1/auth/disconnect-wallet', rateLimit(30), (req: GoogleAuthRequest, res) => {
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : null;
  clearSessionUnlockByToken(bearer);
  db.prepare('UPDATE google_wallet_links SET auto_connect = 0, updated_at = ? WHERE google_uid = ?').run(
    new Date().toISOString(),
    req.googleUser!.uid
  );
  res.json({ ok: true });
});

app.delete('/api/v1/auth/linked-wallet', rateLimit(30), (req: GoogleAuthRequest, res) => {
  db.prepare('DELETE FROM google_wallet_links WHERE google_uid = ?').run(req.googleUser!.uid);
  res.json({ ok: true });
});

app.post('/api/v1/auth/sandbox-init', requireAdmin, rateLimit(15), (req, res) => {
  const parsed = z
    .object({
      addressA: z.string(),
      addressB: z.string(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Endereços de sandbox inválidos.' });
    return;
  }
  try {
    const ids = ensureSandboxDemoData(parsed.data.addressA, parsed.data.addressB);
    res.json({ ok: true, ...ids });
  } catch {
    res.status(400).json({ code: 'INVALID_ADDRESS', message: 'Endereços inválidos para sandbox.' });
  }
});

app.post('/api/v1/auth/logout', (req, res) => {
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : null;
  clearSessionUnlockByToken(bearer);
  res.json({ ok: true });
});

// ==========================================
// 3. Perfil, Limites, Carteiras e Notificações
// ==========================================

app.get('/api/v1/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(req.auth!.userId) as
    | {
        id: string;
        primary_address: string;
        display_label: string;
        tier: TierLevel;
        status: 'ativo' | 'congelado';
        freeze_reason: string | null;
        closing_day: number;
        promotion_locked_until: string | null;
        is_sandbox: number;
        created_at: string;
      }
    | undefined;

  if (!user) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Usuário não encontrado.' });
    return;
  }

  if (user.is_sandbox === 1 && !verifyAdminRequest(req).ok) {
    res.status(403).json({
      code: 'ADMIN_ONLY_SANDBOX',
      message: 'O Modo Sandbox está restrito a contas administrativas autenticadas.',
    });
    return;
  }

  res.json({
    user: {
      id: user.id,
      primaryAddress: user.primary_address,
      displayLabel: user.display_label,
      tier: user.tier,
      status: user.status,
      freezeReason: user.freeze_reason,
      closingDay: user.closing_day,
      promotionLockedUntil: user.promotion_locked_until,
      createdAt: user.created_at,
      isSandbox: Boolean(user.is_sandbox),
    },
  });
});

function getLatestLimitPolicies() {
  return db
    .prepare(
      `SELECT lp.tier, lp.family, lp.per_op_brl_cents, lp.h24_brl_cents, lp.d30_brl_cents
       FROM limit_policies lp
       INNER JOIN (
         SELECT tier, family, MAX(version) as max_v FROM limit_policies GROUP BY tier, family
       ) latest ON lp.tier = latest.tier AND lp.family = latest.family AND lp.version = latest.max_v`
    )
    .all();
}

app.get('/api/v1/policies/public', (_req, res) => {
  res.json({ tierPolicies: getLatestLimitPolicies(), cycleMeta: TIER_CYCLE_META });
});

app.get('/api/v1/limits', requireAuth, (req: AuthenticatedRequest, res) => {
  const summary = getUserLimitUsage(req.auth!.userId);
  res.json({ summary, tierPolicies: getLatestLimitPolicies(), cycleMeta: TIER_CYCLE_META });
});

app.get('/api/v1/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      'SELECT id, type, title, body, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30'
    )
    .all(req.auth!.userId);
  res.json({ notifications: rows });
});

app.post('/api/v1/notifications/read', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(
    new Date().toISOString(),
    req.auth!.userId
  );
  res.json({ ok: true });
});

app.get('/api/v1/wallets', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      'SELECT id, address, wallet_type, network, verified_at FROM wallet_registrations WHERE user_id = ? ORDER BY verified_at ASC'
    )
    .all(req.auth!.userId);
  res.json({ wallets: rows });
});

app.post('/api/v1/wallets', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      address: z.string(),
      walletType: z.enum(['login', 'recebimento', 'pagamento']),
      network: z.enum(VALID_NETWORK_KEYS).nullable().optional(),
      stepUp: z.object({
        chainId: z.number().int(),
        nonce: z.string(),
        timestamp: z.number().int(),
        signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
      }),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados inválidos para registrar carteira.' });
    return;
  }

  const screen = screenAddress(parsed.data.address);
  if (!screen.allowed || !screen.checksumAddress) {
    res.status(400).json({ code: 'SCREENING_BLOCKED', message: screen.reason ?? 'Endereço inválido.' });
    return;
  }

  const okStepUp = await verifyStepUpTypedSignature({
    address: req.auth!.address as `0x${string}`,
    chainId: parsed.data.stepUp.chainId,
    action: 'registrar_carteira',
    target: screen.checksumAddress,
    nonce: parsed.data.stepUp.nonce,
    timestamp: parsed.data.stepUp.timestamp,
    signature: parsed.data.stepUp.signature as `0x${string}`,
  });

  if (!okStepUp) {
    res.status(403).json({
      code: 'STEP_UP_REQUIRED',
      message: 'Assinatura EIP-712 de confirmação recente inválida ou expirada.',
    });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO wallet_registrations (id, user_id, address, wallet_type, network, proof_signature, verified_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.auth!.userId,
      screen.checksumAddress,
      parsed.data.walletType,
      parsed.data.network ?? null,
      parsed.data.stepUp.signature.slice(0, 66),
      now
    );
  } catch {
    res.status(409).json({ code: 'ALREADY_REGISTERED', message: 'Carteira já registrada para este tipo/rede.' });
    return;
  }

  res.status(201).json({ id, address: screen.checksumAddress, verifiedAt: now });
});

app.get('/api/v1/wallet/embedded/status', rateLimit(30), (req: GoogleAuthRequest, res) => {
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : null;
  const status = getEmbeddedWalletStatus(req.googleUser!.uid, bearer);
  res.json({ status });
});

app.post('/api/v1/wallet/embedded/unlock', requireAuth, rateLimit(20), (req: AuthenticatedRequest, res) => {
  const parsed = z.object({ pin: z.string().min(1).max(64) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Informe o PIN para desbloquear.' });
    return;
  }
  const sessionToken = req.headers.authorization!.slice(7).trim();
  const result = unlockEmbeddedWalletWithPin({
    googleUid: req.googleUser!.uid,
    sessionToken,
    pin: parsed.data.pin,
  });
  if (!result.ok) {
    res.status(result.status).json({ code: result.code, message: result.message });
    return;
  }
  res.json({ ok: true, status: result.status });
});

app.post('/api/v1/wallet/embedded/pin', rateLimit(15), (req: GoogleAuthRequest, res) => {
  const parsed = z
    .object({
      currentPin: z.string().optional(),
      newPin: z.string().min(6).max(64),
      acknowledgedIrreversible: z.boolean(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: 'INVALID_PIN_FORMAT',
      message: 'O PIN deve ter entre 6 e 64 caracteres e requer confirmação explícita de ciência.',
    });
    return;
  }
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : null;
  const result = setOrChangeEmbeddedPin({
    googleUid: req.googleUser!.uid,
    actorEmail: req.googleUser!.email,
    sessionToken: bearer,
    currentPin: parsed.data.currentPin,
    newPin: parsed.data.newPin,
    acknowledgedIrreversible: parsed.data.acknowledgedIrreversible,
  });
  if (!result.ok) {
    res.status(result.status).json({ code: result.code, message: result.message });
    return;
  }
  res.json({ ok: true, status: result.status });
});

app.delete('/api/v1/wallet/embedded/pin', rateLimit(15), (req: GoogleAuthRequest, res) => {
  const parsed = z.object({ currentPin: z.string().min(1).max(64) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'CURRENT_PIN_REQUIRED', message: 'Informe o PIN atual para remover a proteção.' });
    return;
  }
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : null;
  const result = disableEmbeddedPin({
    googleUid: req.googleUser!.uid,
    actorEmail: req.googleUser!.email,
    sessionToken: bearer,
    currentPin: parsed.data.currentPin,
  });
  if (!result.ok) {
    res.status(result.status).json({ code: result.code, message: result.message });
    return;
  }
  res.json({ ok: true, status: result.status });
});

app.post('/api/v1/wallet/embedded/export', rateLimit(10), (req: GoogleAuthRequest, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');

  const parsed = z
    .object({
      pin: z.string().optional(),
      confirmedRisk: z.boolean(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Confirme ciência dos riscos antes de exportar.' });
    return;
  }

  const result = exportEmbeddedPrivateKey({
    googleUid: req.googleUser!.uid,
    actorEmail: req.googleUser!.email,
    pin: parsed.data.pin,
    confirmedRisk: parsed.data.confirmedRisk,
  });
  if (!result.ok) {
    res.status(result.status).json({ code: result.code, message: result.message });
    return;
  }

  res.json({
    address: result.address,
    privateKey: result.privateKey,
    encryptionMode: result.encryptionMode,
  });
});

app.post('/api/v1/wallet/embedded/reset', rateLimit(5), (req: GoogleAuthRequest, res) => {
  const parsed = z
    .object({
      confirmLossOfOldAddress: z.boolean(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'LOSS_ACK_REQUIRED', message: 'Confirme perda irreversível do endereço antigo.' });
    return;
  }

  const result = resetForgottenEmbeddedWallet({
    googleUid: req.googleUser!.uid,
    actorEmail: req.googleUser!.email,
    confirmLossOfOldAddress: parsed.data.confirmLossOfOldAddress,
  });
  if (!result.ok) {
    res.status(result.status).json({ code: result.code, message: result.message });
    return;
  }

  const token = signSessionToken(result.user.id, result.user.primary_address, req.googleUser!.uid);
  const embeddedStatus = getEmbeddedWalletStatus(req.googleUser!.uid, token);
  res.json({
    ok: true,
    token,
    user: serializeUserProfile(result.user),
    wallet: result.wallet,
    embeddedStatus,
  });
});

app.post('/api/v1/wallet/embedded/sign-typed', requireAuth, rateLimit(30), async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      chainId: z.number().int().positive(),
      primaryType: z.enum(['StepUpAction', 'MutualLinkAccept']),
      message: z.record(z.string(), z.unknown()),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Parâmetros EIP-712 inválidos.' });
    return;
  }

  const sessionToken = req.headers.authorization!.slice(7).trim();
  const result = await signEmbeddedTypedData({
    googleUid: req.googleUser!.uid,
    sessionAddress: req.auth!.address,
    sessionToken,
    chainId: parsed.data.chainId,
    primaryType: parsed.data.primaryType,
    message: parsed.data.message,
  });
  if (!result.ok) {
    res.status(result.status).json({ code: result.code, message: result.message });
    return;
  }
  res.json({ signature: result.signature });
});

app.post('/api/v1/wallet/embedded/transfer-erc20', requireAuth, rateLimit(20), async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      networkKey: z.enum(VALID_NETWORK_KEYS),
      tokenSymbol: z.enum(VALID_TOKENS),
      to: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
      amountSmallest: z.string().regex(/^[0-9]+$/),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Parâmetros de transferência ERC-20 inválidos.' });
    return;
  }

  const sessionToken = req.headers.authorization!.slice(7).trim();
  const result = await sendEmbeddedErc20Transfer({
    googleUid: req.googleUser!.uid,
    sessionAddress: req.auth!.address,
    sessionToken,
    networkKey: parsed.data.networkKey,
    tokenSymbol: parsed.data.tokenSymbol,
    to: parsed.data.to as `0x${string}`,
    amountSmallest: parsed.data.amountSmallest,
  });
  if (!result.ok) {
    res.status(result.status).json({
      code: result.code,
      message: result.message,
      ...(result.details ?? {}),
    });
    return;
  }
  res.json({ txHash: result.txHash });
});

// ==========================================
// 4. Contatos (com carência 24h e anti-poisoning)
// ==========================================

app.get('/api/v1/contacts', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM contacts WHERE owner_user_id = ? ORDER BY created_at DESC')
    .all(req.auth!.userId) as Array<{
    id: string;
    nickname_enc: string;
    address: string;
    network: NetworkKey;
    status: string;
    grace_until: string;
    link_id: string | null;
    created_at: string;
    updated_at: string;
  }>;

  const nowMs = Date.now();
  const contacts = rows.map((r) => {
    const inGrace = r.status !== 'bloqueado' && new Date(r.grace_until).getTime() > nowMs;
    return {
      id: r.id,
      nickname: decryptSensitive(r.nickname_enc),
      address: r.address,
      network: r.network,
      status: r.status === 'bloqueado' ? 'bloqueado' : inGrace ? 'em_carencia' : 'ativo',
      graceUntil: r.grace_until,
      inGrace,
      linkId: r.link_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });

  res.json({ contacts });
});

app.post('/api/v1/contacts/screen', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = z.object({ address: z.string() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Endereço ausente.' });
    return;
  }
  const screening = screenAddress(parsed.data.address);
  if (!screening.allowed || !screening.checksumAddress) {
    res.json({
      valid: false,
      blocked: Boolean(screening.flaggedCode),
      reason: screening.reason,
      similarContacts: [],
    });
    return;
  }
  const similarContacts = detectSimilarContacts(req.auth!.userId, screening.checksumAddress);
  res.json({
    valid: true,
    blocked: false,
    checksumAddress: screening.checksumAddress,
    similarContacts,
  });
});

app.post('/api/v1/contacts', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      nickname: z.string().min(2).max(50),
      address: z.string(),
      network: z.enum(VALID_NETWORK_KEYS),
      confirmSimilarWarning: z.boolean().optional(),
      stepUp: z.object({
        chainId: z.number().int(),
        nonce: z.string(),
        timestamp: z.number().int(),
        signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
      }),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados do contato inválidos.' });
    return;
  }

  const screening = screenAddress(parsed.data.address);
  if (!screening.allowed || !screening.checksumAddress) {
    if (screening.flaggedCode) {
      db.prepare(`
        INSERT INTO risk_events (id, user_id, rule_code, severity, details_json, decision, created_at)
        VALUES (?, ?, ?, 'alta', ?, 'pendente_analise', ?)
      `).run(
        crypto.randomUUID(),
        req.auth!.userId,
        screening.flaggedCode,
        JSON.stringify({ address: parsed.data.address, context: 'add_contact' }),
        new Date().toISOString()
      );
    }
    res.status(400).json({ code: 'ADDRESS_BLOCKED', message: screening.reason ?? 'Endereço inválido.' });
    return;
  }

  const similar = detectSimilarContacts(req.auth!.userId, screening.checksumAddress);
  if (similar.length > 0 && !parsed.data.confirmSimilarWarning) {
    res.status(409).json({
      code: 'SIMILAR_ADDRESS_WARNING',
      message: 'Endereço parecido com um contato já cadastrado (risco de address poisoning). Confirme visualmente.',
      similarContacts: similar,
    });
    return;
  }

  const okStepUp = await verifyStepUpTypedSignature({
    address: req.auth!.address as `0x${string}`,
    chainId: parsed.data.stepUp.chainId,
    action: 'adicionar_contato',
    target: `${screening.checksumAddress}:${parsed.data.network}`,
    nonce: parsed.data.stepUp.nonce,
    timestamp: parsed.data.stepUp.timestamp,
    signature: parsed.data.stepUp.signature as `0x${string}`,
  });

  if (!okStepUp) {
    res.status(403).json({
      code: 'STEP_UP_REQUIRED',
      message: 'Assinatura EIP-712 recente exigida para cadastrar contato.',
    });
    return;
  }

  const now = new Date();
  const graceUntil = new Date(now.getTime() + CONTACT_GRACE_HOURS * 3600_000).toISOString();
  const id = crypto.randomUUID();
  const cleanNick = sanitizeText(parsed.data.nickname, 50);

  try {
    db.prepare(`
      INSERT INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'em_carencia', ?, ?, ?)
    `).run(
      id,
      req.auth!.userId,
      encryptSensitive(cleanNick),
      screening.checksumAddress,
      parsed.data.network,
      graceUntil,
      now.toISOString(),
      now.toISOString()
    );
  } catch {
    res.status(409).json({
      code: 'CONTACT_EXISTS',
      message: 'Este endereço já está cadastrado nesta rede.',
    });
    return;
  }

  res.status(201).json({
    id,
    nickname: cleanNick,
    address: screening.checksumAddress,
    network: parsed.data.network,
    status: 'em_carencia',
    graceUntil,
  });
});

app.patch('/api/v1/contacts/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      nickname: z.string().min(2).max(50).optional(),
      address: z.string().optional(),
      stepUp: z.object({
        chainId: z.number().int(),
        nonce: z.string(),
        timestamp: z.number().int(),
        signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
      }),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados inválidos.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM contacts WHERE id = ? AND owner_user_id = ?')
    .get(req.params.id, req.auth!.userId) as
    | { id: string; nickname_enc: string; address: string; network: string; grace_until: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Contato não encontrado.' });
    return;
  }

  let nextAddress = existing.address;
  let nextGrace = existing.grace_until;
  let addressChanged = false;

  if (parsed.data.address && parsed.data.address.toLowerCase() !== existing.address.toLowerCase()) {
    const screening = screenAddress(parsed.data.address);
    if (!screening.allowed || !screening.checksumAddress) {
      res.status(400).json({ code: 'ADDRESS_BLOCKED', message: screening.reason ?? 'Endereço inválido.' });
      return;
    }
    nextAddress = screening.checksumAddress;
    nextGrace = new Date(Date.now() + CONTACT_GRACE_HOURS * 3600_000).toISOString();
    addressChanged = true;
  }

  const okStepUp = await verifyStepUpTypedSignature({
    address: req.auth!.address as `0x${string}`,
    chainId: parsed.data.stepUp.chainId,
    action: 'editar_contato',
    target: existing.id,
    nonce: parsed.data.stepUp.nonce,
    timestamp: parsed.data.stepUp.timestamp,
    signature: parsed.data.stepUp.signature as `0x${string}`,
  });

  if (!okStepUp) {
    res.status(403).json({ code: 'STEP_UP_REQUIRED', message: 'Assinatura EIP-712 recente exigida.' });
    return;
  }

  const nextNickEnc = parsed.data.nickname
    ? encryptSensitive(sanitizeText(parsed.data.nickname, 50))
    : existing.nickname_enc;

  db.prepare(`
    UPDATE contacts
    SET nickname_enc = ?, address = ?, grace_until = ?, status = ?, updated_at = ?
    WHERE id = ? AND owner_user_id = ?
  `).run(
    nextNickEnc,
    nextAddress,
    nextGrace,
    addressChanged ? 'em_carencia' : 'ativo',
    new Date().toISOString(),
    existing.id,
    req.auth!.userId
  );

  res.json({ ok: true, addressChanged, graceUntil: nextGrace });
});

app.delete('/api/v1/contacts/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const result = db
    .prepare('DELETE FROM contacts WHERE id = ? AND owner_user_id = ?')
    .run(req.params.id, req.auth!.userId);
  if (result.changes === 0) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Contato não encontrado.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/v1/sync/restore', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      contacts: z
        .array(
          z.object({
            id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
            nickname: z.string().min(2).max(50),
            address: z.string(),
            network: z.enum(VALID_NETWORK_KEYS),
            status: z.enum(['em_carencia', 'ativo', 'bloqueado']).default('em_carencia'),
            graceUntil: z.string().min(1).max(40),
            linkId: z.string().max(128).optional().nullable(),
            createdAt: z.string().min(1).max(40),
            updatedAt: z.string().min(1).max(40).optional(),
          })
        )
        .max(250)
        .default([]),
      transfers: z
        .array(
          z.object({
            id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
            contactId: z.string().min(1).max(128),
            recipientAddress: z.string(),
            recipientNickname: z.string().min(1).max(60).optional(),
            token: z.enum(VALID_TOKENS),
            network: z.enum(VALID_NETWORK_KEYS),
            amountSmallest: z.string().regex(/^[0-9]+$/).max(80),
            tokenDecimals: z.number().int().min(0).max(18),
            brlCents: z.number().int().positive(),
            feeBps: z.number().int().min(0).max(HARD_MAX_FEE_BPS),
            feeUsdMicros: z.number().int().min(0),
            feeBrlCents: z.number().int().min(0),
            txHash: z.string().max(128).optional().nullable(),
            status: z.enum(['pendente', 'confirmada', 'confirmado', 'falhou']).default('pendente'),
            createdAt: z.string().min(1).max(40),
            confirmedAt: z.string().max(40).optional().nullable(),
          })
        )
        .max(250)
        .default([]),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_SYNC_PAYLOAD', message: 'Dados de restauração inválidos.' });
    return;
  }

  let restoredContacts = 0;
  let restoredTransfers = 0;

  db.transaction(() => {
    for (const c of parsed.data.contacts) {
      const screening = screenAddress(c.address);
      if (!screening.allowed || !screening.checksumAddress) continue;

      const existingById = db
        .prepare('SELECT id FROM contacts WHERE id = ?')
        .get(c.id) as { id: string } | undefined;
      if (existingById) continue;

      const existingByPair = db
        .prepare('SELECT id FROM contacts WHERE owner_user_id = ? AND address = ? AND network = ?')
        .get(req.auth!.userId, screening.checksumAddress, c.network) as { id: string } | undefined;
      if (existingByPair) continue;

      const cleanNick = sanitizeText(c.nickname, 50);
      if (cleanNick.length < 2) continue;

      const info = db
        .prepare(`
          INSERT OR IGNORE INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, link_id, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        `)
        .run(
          c.id,
          req.auth!.userId,
          encryptSensitive(cleanNick),
          screening.checksumAddress,
          c.network,
          c.status,
          c.graceUntil,
          c.createdAt,
          c.updatedAt ?? c.createdAt
        );
      if (info.changes > 0) restoredContacts += 1;
    }

    for (const t of parsed.data.transfers) {
      const screening = screenAddress(t.recipientAddress);
      if (!screening.allowed || !screening.checksumAddress) continue;

      const existingTransfer = db
        .prepare('SELECT id FROM transfers WHERE id = ?')
        .get(t.id) as { id: string } | undefined;
      if (existingTransfer) continue;

      // Garante existência do contato referenciado pela foreign key
      let resolvedContactId = t.contactId;
      const contactById = db
        .prepare('SELECT id FROM contacts WHERE id = ? AND owner_user_id = ?')
        .get(t.contactId, req.auth!.userId) as { id: string } | undefined;
      if (!contactById) {
        const contactByPair = db
          .prepare('SELECT id FROM contacts WHERE owner_user_id = ? AND address = ? AND network = ?')
          .get(req.auth!.userId, screening.checksumAddress, t.network) as { id: string } | undefined;
        if (contactByPair) {
          resolvedContactId = contactByPair.id;
        } else {
          const fallbackId = /^[a-zA-Z0-9_-]{1,128}$/.test(t.contactId)
            ? t.contactId
            : crypto.randomUUID();
          const nick = sanitizeText(t.recipientNickname || 'Contato restaurado', 50);
          db.prepare(`
            INSERT OR IGNORE INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, link_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'ativo', ?, NULL, ?, ?)
          `).run(
            fallbackId,
            req.auth!.userId,
            encryptSensitive(nick.length >= 2 ? nick : 'Contato restaurado'),
            screening.checksumAddress,
            t.network,
            t.createdAt,
            t.createdAt,
            t.createdAt
          );
          const inserted = db
            .prepare('SELECT id FROM contacts WHERE owner_user_id = ? AND address = ? AND network = ?')
            .get(req.auth!.userId, screening.checksumAddress, t.network) as { id: string } | undefined;
          if (!inserted) continue;
          resolvedContactId = inserted.id;
        }
      }

      const net = getNetworkConfig(t.network);
      if (!net) continue;

      const quoteId = `restored-quote-${t.id}`;
      const lockId = `restored-lock-${t.id}`;
      db.prepare(`
        INSERT OR IGNORE INTO quotes (id, usd_brl, usdc_usd, usdt_usd, ptax_ref, divergence_pct, sources_json, circuit_breaker_active, created_at)
        VALUES (?, 5.5, 1.0, 1.0, 5.5, 0, '["firestore-restore"]', 0, ?)
      `).run(quoteId, t.createdAt);

      db.prepare(`
        INSERT OR IGNORE INTO quote_locks (
          id, user_id, quote_id, token, network, brl_cents, token_amount_smallest,
          token_decimals, rate_brl_per_token, fee_bps, fee_usd_micros, fee_brl_cents,
          expires_at, used_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 5.5, ?, ?, ?, ?, ?, ?)
      `).run(
        lockId,
        req.auth!.userId,
        quoteId,
        t.token,
        t.network,
        t.brlCents,
        t.amountSmallest,
        t.tokenDecimals,
        t.feeBps,
        t.feeUsdMicros,
        t.feeBrlCents,
        t.createdAt,
        t.createdAt,
        t.createdAt
      );

      const normalizedStatus = t.status === 'confirmado' ? 'confirmada' : t.status;
      const info = db
        .prepare(`
          INSERT OR IGNORE INTO transfers (
            id, user_id, contact_id, recipient_address, token, network, amount_smallest,
            token_decimals, brl_cents, quote_lock_id, fee_bps, fee_usd_micros, fee_brl_cents,
            tx_hash, confirmations, required_confirmations, status, idempotency_key, created_at, confirmed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          t.id,
          req.auth!.userId,
          resolvedContactId,
          screening.checksumAddress,
          t.token,
          t.network,
          t.amountSmallest,
          t.tokenDecimals,
          t.brlCents,
          lockId,
          t.feeBps,
          t.feeUsdMicros,
          t.feeBrlCents,
          t.txHash && t.txHash.trim() ? t.txHash.trim() : null,
          normalizedStatus === 'confirmada' ? net.requiredConfirmations : 0,
          net.requiredConfirmations,
          normalizedStatus,
          `restored-${t.id}`,
          t.createdAt,
          t.confirmedAt && t.confirmedAt.trim() ? t.confirmedAt.trim() : null
        );
      if (info.changes > 0) restoredTransfers += 1;
    }
  })();

  res.json({ ok: true, restoredContacts, restoredTransfers });
});

// ==========================================
// 5. Vínculo Mútuo (Convites + EIP-712)
// ==========================================

app.post('/api/v1/links/invites', requireAuth, rateLimit(15), (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      declaredName: z.string().min(2).max(50),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Informe seu nome/identificação para o convite.' });
    return;
  }

  const summary = getUserLimitUsage(req.auth!.userId);
  if (summary.chargeLimits.dailyLinksCreated >= summary.chargeLimits.dailyLinksCap) {
    res.status(429).json({
      code: 'DAILY_LINK_CAP',
      message: `Limite diário de ${summary.chargeLimits.dailyLinksCap} convites de vínculo atingido.`,
    });
    return;
  }

  const rawToken = crypto.randomBytes(20).toString('hex'); // 160 bits
  const tokenHash = hashToken(rawToken);
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 86400_000).toISOString();

  db.prepare(`
    INSERT INTO link_invites (id, inviter_user_id, inviter_declared_name_enc, token_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.auth!.userId,
    encryptSensitive(sanitizeText(parsed.data.declaredName, 50)),
    tokenHash,
    expiresAt,
    now.toISOString()
  );

  res.status(201).json({
    id,
    token: rawToken,
    expiresAt,
  });
});

app.get('/api/v1/links/invites/:token', rateLimit(30), (req, res) => {
  const tokenHash = hashToken(req.params.token);
  const row = db
    .prepare(`
      SELECT li.*, u.primary_address as inviter_address
      FROM link_invites li
      JOIN users u ON u.id = li.inviter_user_id
      WHERE li.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        id: string;
        inviter_user_id: string;
        inviter_declared_name_enc: string;
        inviter_address: string;
        expires_at: string;
        used_at: string | null;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ code: 'INVITE_NOT_FOUND', message: 'Convite não encontrado ou inválido.' });
    return;
  }
  if (row.used_at) {
    res.status(410).json({ code: 'INVITE_USED', message: 'Este convite já foi utilizado.' });
    return;
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    res.status(410).json({ code: 'INVITE_EXPIRED', message: 'Este convite expirou.' });
    return;
  }

  res.json({
    inviteId: row.id,
    inviterAddress: row.inviter_address,
    inviterDeclaredName: decryptSensitive(row.inviter_declared_name_enc),
    expiresAt: row.expires_at,
    expiresAtUnix: Math.floor(new Date(row.expires_at).getTime() / 1000),
  });
});

app.post('/api/v1/links/invites/:token/accept', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      nicknameForInviter: z.string().min(2).max(50),
      network: z.enum(VALID_NETWORK_KEYS).default('base'),
      chainId: z.number().int(),
      nonce: z.string(),
      signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados inválidos para aceitar vínculo.' });
    return;
  }

  const tokenHash = hashToken(req.params.token);
  const invite = db
    .prepare(`
      SELECT li.*, u.primary_address as inviter_address
      FROM link_invites li
      JOIN users u ON u.id = li.inviter_user_id
      WHERE li.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        id: string;
        inviter_user_id: string;
        inviter_declared_name_enc: string;
        inviter_address: string;
        expires_at: string;
        used_at: string | null;
      }
    | undefined;

  if (!invite || invite.used_at || new Date(invite.expires_at).getTime() < Date.now()) {
    res.status(400).json({ code: 'INVITE_UNAVAILABLE', message: 'Convite expirado ou já utilizado.' });
    return;
  }
  if (invite.inviter_user_id === req.auth!.userId) {
    res.status(400).json({ code: 'SELF_LINK_FORBIDDEN', message: 'Não é possível criar vínculo consigo mesmo.' });
    return;
  }

  const existingLink = db
    .prepare(
      `SELECT id, status FROM links WHERE (user_a_id = ? AND user_b_id = ?) OR (user_a_id = ? AND user_b_id = ?)`
    )
    .get(invite.inviter_user_id, req.auth!.userId, req.auth!.userId, invite.inviter_user_id) as
    | { id: string; status: string }
    | undefined;

  if (existingLink?.status === 'bloqueado') {
    res.status(403).json({ code: 'LINK_BLOCKED', message: 'Vínculo bloqueado entre estas contas.' });
    return;
  }
  if (existingLink?.status === 'ativo') {
    res.status(409).json({ code: 'LINK_EXISTS', message: 'Já existe um vínculo ativo entre as duas contas.' });
    return;
  }

  const expiresAtUnix = Math.floor(new Date(invite.expires_at).getTime() / 1000);
  const sigOk = await verifyLinkAcceptSignature({
    partyA: invite.inviter_address as `0x${string}`,
    partyB: req.auth!.address as `0x${string}`,
    chainId: parsed.data.chainId,
    inviteId: invite.id,
    nonce: parsed.data.nonce,
    expiresAtUnix,
    signature: parsed.data.signature as `0x${string}`,
  });

  if (!sigOk) {
    res.status(403).json({
      code: 'EIP712_INVALID',
      message: 'Assinatura EIP-712 do aceite de vínculo inválida.',
    });
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const reducedLimitUntil = new Date(now.getTime() + 48 * 3600_000).toISOString();
  const linkId = existingLink?.id ?? crypto.randomUUID();

  db.transaction(() => {
    db.prepare('UPDATE link_invites SET used_at = ? WHERE id = ?').run(nowIso, invite.id);

    if (existingLink) {
      db.prepare(`
        UPDATE links SET status = 'ativo', accepted_at = ?, revoked_at = NULL, eip712_signature = ?, reduced_limit_until = ?
        WHERE id = ?
      `).run(nowIso, parsed.data.signature.slice(0, 80), reducedLimitUntil, linkId);
    } else {
      db.prepare(`
        INSERT INTO links (id, user_a_id, user_b_id, status, accepted_at, eip712_signature, reduced_limit_until, created_at)
        VALUES (?, ?, ?, 'ativo', ?, ?, ?, ?)
      `).run(
        linkId,
        invite.inviter_user_id,
        req.auth!.userId,
        nowIso,
        parsed.data.signature.slice(0, 80),
        reducedLimitUntil,
        nowIso
      );
    }

    // Cria contatos mútuos sem digitação manual de endereço
    const bUser = db
      .prepare('SELECT display_label FROM users WHERE id = ?')
      .get(req.auth!.userId) as { display_label: string } | undefined;

    db.prepare(`
      INSERT OR IGNORE INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, link_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'ativo', ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      invite.inviter_user_id,
      encryptSensitive(bUser?.display_label ?? `Vínculo ${req.auth!.address.slice(0, 6)}`),
      req.auth!.address,
      parsed.data.network,
      nowIso,
      linkId,
      nowIso,
      nowIso
    );

    db.prepare(`
      INSERT OR IGNORE INTO contacts (id, owner_user_id, nickname_enc, address, network, status, grace_until, link_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'ativo', ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      req.auth!.userId,
      encryptSensitive(sanitizeText(parsed.data.nicknameForInviter, 50)),
      invite.inviter_address,
      parsed.data.network,
      nowIso,
      linkId,
      nowIso,
      nowIso
    );
  })();

  res.status(201).json({ linkId, status: 'ativo', reducedLimitUntil });
});

app.get('/api/v1/links', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(`
      SELECT l.*,
        ua.primary_address as addr_a, ua.display_label as label_a,
        ub.primary_address as addr_b, ub.display_label as label_b
      FROM links l
      JOIN users ua ON ua.id = l.user_a_id
      JOIN users ub ON ub.id = l.user_b_id
      WHERE l.user_a_id = ? OR l.user_b_id = ?
      ORDER BY l.created_at DESC
    `)
    .all(req.auth!.userId, req.auth!.userId) as Array<{
    id: string;
    user_a_id: string;
    user_b_id: string;
    addr_a: string;
    label_a: string;
    addr_b: string;
    label_b: string;
    status: string;
    accepted_at: string;
    revoked_at: string | null;
    reduced_limit_until: string;
    created_at: string;
  }>;

  const links = rows.map((r) => {
    const isA = r.user_a_id === req.auth!.userId;
    const peerUserId = isA ? r.user_b_id : r.user_a_id;
    const peerAddress = isA ? r.addr_b : r.addr_a;
    const peerContact = db
      .prepare('SELECT nickname_enc FROM contacts WHERE owner_user_id = ? AND address = ? LIMIT 1')
      .get(req.auth!.userId, peerAddress) as { nickname_enc: string } | undefined;

    return {
      id: r.id,
      peerUserId,
      peerAddress,
      peerNickname: peerContact ? decryptSensitive(peerContact.nickname_enc) : isA ? r.label_b : r.label_a,
      status: r.status,
      acceptedAt: r.accepted_at,
      revokedAt: r.revoked_at,
      reducedLimitUntil: r.reduced_limit_until,
      isNew48h: new Date(r.reduced_limit_until).getTime() > Date.now(),
    };
  });

  res.json({ links });
});

app.post('/api/v1/links/:id/revoke', requireAuth, (req: AuthenticatedRequest, res) => {
  const link = db
    .prepare('SELECT * FROM links WHERE id = ? AND (user_a_id = ? OR user_b_id = ?)')
    .get(req.params.id, req.auth!.userId, req.auth!.userId) as { id: string } | undefined;
  if (!link) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Vínculo não encontrado.' });
    return;
  }
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(`UPDATE links SET status = 'revogado', revoked_at = ? WHERE id = ?`).run(now, link.id);
    db.prepare(`UPDATE charges SET status = 'cancelada' WHERE link_id = ? AND status = 'pendente'`).run(
      link.id
    );
  })();
  res.json({ ok: true, status: 'revogado' });
});

app.post('/api/v1/links/:id/block', requireAuth, (req: AuthenticatedRequest, res) => {
  const link = db
    .prepare('SELECT * FROM links WHERE id = ? AND (user_a_id = ? OR user_b_id = ?)')
    .get(req.params.id, req.auth!.userId, req.auth!.userId) as { id: string } | undefined;
  if (!link) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Vínculo não encontrado.' });
    return;
  }
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(`UPDATE links SET status = 'bloqueado', revoked_at = ? WHERE id = ?`).run(now, link.id);
    db.prepare(`UPDATE charges SET status = 'cancelada' WHERE link_id = ? AND status = 'pendente'`).run(
      link.id
    );
  })();
  res.json({ ok: true, status: 'bloqueado' });
});

// ==========================================
// 6. Cotação USD/BRL & Trava de Cotação (45s)
// ==========================================

app.get('/api/v1/quotes/current', async (req, res) => {
  const force = req.query.force === '1';
  const quote = force ? await refreshQuote() : await getCurrentQuote();
  res.json({ quote });
});

app.post('/api/v1/quote-locks', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      opType: z.enum(['send', 'charge']),
      network: z.enum(VALID_NETWORK_KEYS),
      token: z.enum(VALID_TOKENS),
      inputMode: z.enum(['brl', 'token']),
      brlCents: z.number().int().positive().optional(),
      tokenAmountSmallest: z.string().regex(/^\d+$/).optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados inválidos para travar cotação.' });
    return;
  }

  const result = await createServerQuoteLock({
    userId: req.auth!.userId,
    ...parsed.data,
  });

  if (!result.ok) {
    res.status(400).json({ code: result.code, message: result.message });
    return;
  }

  res.status(201).json({ quoteLock: result.lock });
});

// ==========================================
// 7. Envio Simples (Não Custodial + Idempotente)
// ==========================================

app.post('/api/v1/transfers/intent', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      contactId: z.string().uuid(),
      network: z.enum(VALID_NETWORK_KEYS),
      token: z.enum(VALID_TOKENS),
      quoteLockId: z.string().uuid(),
      idempotencyKey: z.string().min(8).max(80),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Parâmetros inválidos para envio.' });
    return;
  }

  // Idempotência: retorna intenção já criada para a mesma chave
  const existing = db
    .prepare('SELECT * FROM transfers WHERE user_id = ? AND idempotency_key = ?')
    .get(req.auth!.userId, parsed.data.idempotencyKey) as Record<string, unknown> | undefined;
  if (existing) {
    res.json({ transfer: existing, idempotentHit: true });
    return;
  }

  const lock = db
    .prepare('SELECT * FROM quote_locks WHERE id = ? AND user_id = ?')
    .get(parsed.data.quoteLockId, req.auth!.userId) as
    | {
        id: string;
        token: TokenSymbol;
        network: NetworkKey;
        brl_cents: number;
        token_amount_smallest: string;
        token_decimals: number;
        fee_bps: number;
        fee_usd_micros: number;
        fee_brl_cents: number;
        expires_at: string;
        used_at: string | null;
      }
    | undefined;

  if (!lock || lock.used_at || new Date(lock.expires_at).getTime() < Date.now()) {
    res.status(409).json({
      code: 'QUOTE_LOCK_EXPIRED',
      message: 'A trava de cotação (45s) expirou ou já foi usada. Recalcule antes de confirmar.',
    });
    return;
  }

  if (lock.network !== parsed.data.network || lock.token !== parsed.data.token) {
    res.status(400).json({ code: 'LOCK_MISMATCH', message: 'Rede ou token diverge da trava de cotação.' });
    return;
  }

  const contact = db
    .prepare('SELECT * FROM contacts WHERE id = ? AND owner_user_id = ?')
    .get(parsed.data.contactId, req.auth!.userId) as
    | { id: string; address: string; network: NetworkKey; nickname_enc: string }
    | undefined;

  if (!contact) {
    res.status(404).json({ code: 'CONTACT_NOT_FOUND', message: 'Contato não encontrado.' });
    return;
  }
  if (contact.network !== parsed.data.network) {
    res.status(400).json({
      code: 'CONTACT_NETWORK_MISMATCH',
      message: `Este contato está habilitado para a rede ${contact.network}, não ${parsed.data.network}.`,
    });
    return;
  }

  const screen = screenAddress(contact.address);
  if (!screen.allowed) {
    res.status(403).json({ code: 'ADDRESS_SCREENING_BLOCKED', message: screen.reason });
    return;
  }

  const limitCheck = validateSendAgainstLimits({
    userId: req.auth!.userId,
    contactId: contact.id,
    brlCents: lock.brl_cents,
  });
  if (!limitCheck.ok) {
    res.status(403).json({ code: limitCheck.code, message: limitCheck.message });
    return;
  }

  const user = db.prepare('SELECT is_sandbox FROM users WHERE id = ?').get(req.auth!.userId) as {
    is_sandbox: number;
  };
  const net = getNetworkConfig(parsed.data.network)!;
  const tok = getTokenConfig(parsed.data.network, parsed.data.token)!;

  // Simulação eth_call no servidor
  const sim = await simulateErc20Transfer({
    network: parsed.data.network,
    token: parsed.data.token,
    from: req.auth!.address as `0x${string}`,
    to: contact.address as `0x${string}`,
    amountSmallest: lock.token_amount_smallest,
    isSandbox: Boolean(user?.is_sandbox),
  });

  if (!sim.ok) {
    res.status(400).json({
      code: 'SIMULATION_FAILED',
      message: sim.warning ?? 'Falha na simulação da transação ERC-20.',
    });
    return;
  }

  const transferId = crypto.randomUUID();
  const now = new Date().toISOString();

  db.transaction(() => {
    db.prepare('UPDATE quote_locks SET used_at = ? WHERE id = ?').run(now, lock.id);
    db.prepare(`
      INSERT INTO transfers (
        id, user_id, contact_id, recipient_address, token, network, amount_smallest,
        token_decimals, brl_cents, quote_lock_id, fee_bps, fee_usd_micros, fee_brl_cents,
        required_confirmations, status, idempotency_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendente', ?, ?)
    `).run(
      transferId,
      req.auth!.userId,
      contact.id,
      contact.address,
      parsed.data.token,
      parsed.data.network,
      lock.token_amount_smallest,
      lock.token_decimals,
      lock.brl_cents,
      lock.id,
      lock.fee_bps,
      lock.fee_usd_micros,
      lock.fee_brl_cents,
      net.requiredConfirmations,
      parsed.data.idempotencyKey,
      now
    );
  })();

  evaluateAttentionRules(req.auth!.userId, 'send', lock.brl_cents);

  res.status(201).json({
    transfer: {
      id: transferId,
      recipientAddress: contact.address,
      recipientNickname: decryptSensitive(contact.nickname_enc),
      token: parsed.data.token,
      tokenContract: tok.address,
      network: parsed.data.network,
      chainId: net.chainId,
      amountSmallest: lock.token_amount_smallest,
      tokenDecimals: lock.token_decimals,
      brlCents: lock.brl_cents,
      feeBps: lock.fee_bps,
      feeUsdMicros: lock.fee_usd_micros,
      feeBrlCents: lock.fee_brl_cents,
      estimatedGasUnits: sim.estimatedGasUnits,
      estimatedGasBrl: net.estimatedGasBrl,
      requiredConfirmations: net.requiredConfirmations,
    },
  });
});

app.post('/api/v1/transfers/:id/tx', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = z.object({ txHash: z.string().min(10).max(120) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_TX_HASH', message: 'Hash de transação inválido.' });
    return;
  }

  const tr = db
    .prepare('SELECT id, tx_hash FROM transfers WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.auth!.userId) as { id: string; tx_hash: string | null } | undefined;

  if (!tr) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Transferência não encontrada.' });
    return;
  }
  if (tr.tx_hash) {
    res.json({ ok: true, txHash: tr.tx_hash, idempotent: true });
    return;
  }

  db.prepare('UPDATE transfers SET tx_hash = ? WHERE id = ?').run(parsed.data.txHash, tr.id);
  res.json({ ok: true, txHash: parsed.data.txHash });
});

app.get('/api/v1/transfers', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(`
      SELECT t.*, c.nickname_enc
      FROM transfers t
      LEFT JOIN contacts c ON c.id = t.contact_id
      WHERE t.user_id = ?
      ORDER BY t.created_at DESC
      LIMIT 50
    `)
    .all(req.auth!.userId) as Array<Record<string, unknown>>;

  const transfers = rows.map((r) => ({
    ...r,
    recipient_nickname: r.nickname_enc ? decryptSensitive(String(r.nickname_enc)) : 'Contato removido',
    nickname_enc: undefined,
  }));
  res.json({ transfers });
});

// ==========================================
// 8. Cobranças (vínculo mútuo + URL/QR)
// ==========================================

app.post('/api/v1/charges', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      linkId: z.string().uuid(),
      valueMode: z.enum(['fixed_brl', 'fixed_token']).default('fixed_brl'),
      brlCents: z.number().int().positive().optional(),
      tokenAmountSmallest: z.string().regex(/^\d+$/).optional(),
      fixedToken: z.enum(VALID_TOKENS).optional(),
      acceptedNetworks: z.array(z.enum(VALID_NETWORK_KEYS)).min(1).max(5),
      acceptedTokens: z.array(z.enum(VALID_TOKENS)).min(1).max(2),
      description: z.string().min(3).max(140),
      internalRef: z.string().max(40).optional(),
      validDays: z.number().int().min(1).max(30).default(7),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados da cobrança inválidos.' });
    return;
  }

  const link = db
    .prepare('SELECT * FROM links WHERE id = ? AND status = ? AND (user_a_id = ? OR user_b_id = ?)')
    .get(parsed.data.linkId, 'ativo', req.auth!.userId, req.auth!.userId) as
    | { id: string; user_a_id: string; user_b_id: string; accepted_at: string }
    | undefined;

  if (!link) {
    res.status(403).json({
      code: 'LINK_NOT_ACTIVE',
      message: 'Cobranças só podem ser criadas entre usuários com vínculo mútuo ativo.',
    });
    return;
  }

  const payerUserId = link.user_a_id === req.auth!.userId ? link.user_b_id : link.user_a_id;
  const quote = await getCurrentQuote();
  if (quote.circuitBreakerActive) {
    res.status(503).json({
      code: 'QUOTE_CIRCUIT_BREAKER',
      message: quote.circuitBreakerReason ?? 'Cotação indisponível no momento.',
    });
    return;
  }

  let checkBrlCents = parsed.data.brlCents ?? 0;
  let fixedDecimals: number | null = null;
  if (parsed.data.valueMode === 'fixed_token') {
    if (!parsed.data.tokenAmountSmallest || !parsed.data.fixedToken) {
      res.status(400).json({ code: 'INVALID_TOKEN_AMOUNT', message: 'Informe token e quantidade.' });
      return;
    }
    const firstNet = parsed.data.acceptedNetworks[0];
    const tokCfg = getTokenConfig(firstNet, parsed.data.fixedToken);
    fixedDecimals = tokCfg?.decimals ?? 6;
    const units = Number(BigInt(parsed.data.tokenAmountSmallest)) / 10 ** fixedDecimals;
    checkBrlCents = Math.round(units * quote.usdBrl * 100);
  }

  if (checkBrlCents < MIN_CHARGE_BRL_CENTS) {
    res.status(400).json({
      code: 'MIN_CHARGE_VALUE',
      message: `Valor mínimo por cobrança é ${formatBrlFromCents(MIN_CHARGE_BRL_CENTS)}.`,
    });
    return;
  }

  const limitCheck = validateChargeAgainstLimits({
    collectorUserId: req.auth!.userId,
    linkAcceptedAt: link.accepted_at,
    brlCents: checkBrlCents,
  });
  if (!limitCheck.ok) {
    res.status(403).json({ code: limitCheck.code, message: limitCheck.message });
    return;
  }

  const chargeId = crypto.randomUUID();
  const publicId = crypto.randomBytes(16).toString('hex'); // 128 bits não adivinhável
  const now = new Date();
  const expiresAt = new Date(now.getTime() + parsed.data.validDays * 86400_000).toISOString();
  const cleanDesc = sanitizeText(parsed.data.description, 140);
  const cleanRef = parsed.data.internalRef ? sanitizeText(parsed.data.internalRef, 40) : null;

  db.prepare(`
    INSERT INTO charges (
      id, public_id, collector_user_id, payer_user_id, link_id, value_mode,
      brl_cents, token_amount_smallest, token_decimals, fixed_token,
      accepted_networks_json, accepted_tokens_json, description_sanitized, internal_ref,
      expires_at, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendente', ?)
  `).run(
    chargeId,
    publicId,
    req.auth!.userId,
    payerUserId,
    link.id,
    parsed.data.valueMode,
    parsed.data.valueMode === 'fixed_brl' ? checkBrlCents : null,
    parsed.data.valueMode === 'fixed_token' ? parsed.data.tokenAmountSmallest : null,
    fixedDecimals,
    parsed.data.fixedToken ?? null,
    JSON.stringify(parsed.data.acceptedNetworks),
    JSON.stringify(parsed.data.acceptedTokens),
    cleanDesc,
    cleanRef,
    expiresAt,
    now.toISOString()
  );

  db.prepare(`
    INSERT INTO notifications (id, user_id, type, title, body, created_at)
    VALUES (?, ?, 'charge_received', 'Nova cobrança recebida', ?, ?)
  `).run(crypto.randomUUID(), payerUserId, `Descrição: ${cleanDesc}`, now.toISOString());

  evaluateAttentionRules(req.auth!.userId, 'charge', checkBrlCents);

  res.status(201).json({
    charge: {
      id: chargeId,
      publicId,
      status: 'pendente',
      expiresAt,
    },
  });
});

app.get('/api/v1/charges', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(`
      SELECT c.*,
        uc.primary_address as collector_address, uc.display_label as collector_label,
        up.primary_address as payer_address, up.display_label as payer_label
      FROM charges c
      JOIN users uc ON uc.id = c.collector_user_id
      JOIN users up ON up.id = c.payer_user_id
      WHERE c.collector_user_id = ? OR c.payer_user_id = ?
      ORDER BY c.created_at DESC
      LIMIT 60
    `)
    .all(req.auth!.userId, req.auth!.userId) as Array<Record<string, unknown>>;

  const charges = rows.map((r) => {
    const isCollector = r.collector_user_id === req.auth!.userId;
    const peerAddress = isCollector ? String(r.payer_address) : String(r.collector_address);
    const contact = db
      .prepare('SELECT nickname_enc FROM contacts WHERE owner_user_id = ? AND address = ? LIMIT 1')
      .get(req.auth!.userId, peerAddress) as { nickname_enc: string } | undefined;

    return {
      ...r,
      role: isCollector ? 'collector' : 'payer',
      peerAddress,
      peerNickname: contact
        ? decryptSensitive(contact.nickname_enc)
        : isCollector
          ? String(r.payer_label)
          : String(r.collector_label),
      acceptedNetworks: JSON.parse(String(r.accepted_networks_json)),
      acceptedTokens: JSON.parse(String(r.accepted_tokens_json)),
    };
  });

  res.json({ charges });
});

app.post('/api/v1/charges/:id/cancel', requireAuth, (req: AuthenticatedRequest, res) => {
  const result = db
    .prepare(`
      UPDATE charges SET status = 'cancelada'
      WHERE id = ? AND collector_user_id = ? AND status = 'pendente' AND tx_hash IS NULL
    `)
    .run(req.params.id, req.auth!.userId);
  if (result.changes === 0) {
    res.status(400).json({ code: 'CANNOT_CANCEL', message: 'Cobrança não pode ser cancelada.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/v1/charges/public/:publicId', requireAuth, (req: AuthenticatedRequest, res) => {
  const row = db
    .prepare(`
      SELECT c.*, uc.primary_address as collector_address, uc.display_label as collector_label, l.status as link_status
      FROM charges c
      JOIN users uc ON uc.id = c.collector_user_id
      JOIN links l ON l.id = c.link_id
      WHERE c.public_id = ?
    `)
    .get(req.params.publicId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ code: 'CHARGE_NOT_FOUND', message: 'Cobrança não encontrada.' });
    return;
  }

  if (row.payer_user_id !== req.auth!.userId && row.collector_user_id !== req.auth!.userId) {
    res.status(403).json({
      code: 'NOT_DESIGNATED_PAYER',
      message: 'Esta cobrança é privada e pertence a outro pagador vinculado.',
    });
    return;
  }

  const contact = db
    .prepare('SELECT nickname_enc FROM contacts WHERE owner_user_id = ? AND address = ? LIMIT 1')
    .get(req.auth!.userId, String(row.collector_address)) as { nickname_enc: string } | undefined;

  const priorPaidCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM charges WHERE link_id = ? AND status = 'paga'`)
      .get(String(row.link_id)) as { c: number }
  ).c;

  res.json({
    charge: {
      ...row,
      collectorNickname: contact ? decryptSensitive(contact.nickname_enc) : String(row.collector_label),
      acceptedNetworks: JSON.parse(String(row.accepted_networks_json)),
      acceptedTokens: JSON.parse(String(row.accepted_tokens_json)),
      isFirstChargeOnLink: priorPaidCount === 0,
    },
  });
});

app.post('/api/v1/charges/:id/pay-intent', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      network: z.enum(VALID_NETWORK_KEYS),
      token: z.enum(VALID_TOKENS),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Rede ou token inválido.' });
    return;
  }

  const charge = db
    .prepare(`
      SELECT c.*, uc.primary_address as collector_address, l.status as link_status
      FROM charges c
      JOIN users uc ON uc.id = c.collector_user_id
      JOIN links l ON l.id = c.link_id
      WHERE c.id = ?
    `)
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!charge) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Cobrança não encontrada.' });
    return;
  }
  if (charge.payer_user_id !== req.auth!.userId) {
    res.status(403).json({ code: 'FORBIDDEN', message: 'Apenas o pagador designado pode quitar esta cobrança.' });
    return;
  }
  if (charge.link_status !== 'ativo') {
    res.status(403).json({ code: 'LINK_INACTIVE', message: 'O vínculo mútuo não está ativo.' });
    return;
  }
  if (charge.status !== 'pendente' || charge.tx_hash) {
    res.status(409).json({ code: 'CHARGE_NOT_PAYABLE', message: 'Cobrança já paga, cancelada ou em processamento.' });
    return;
  }
  if (new Date(String(charge.expires_at)).getTime() < Date.now()) {
    res.status(410).json({ code: 'CHARGE_EXPIRED', message: 'Esta cobrança expirou.' });
    return;
  }

  const acceptedNets = JSON.parse(String(charge.accepted_networks_json)) as string[];
  const acceptedToks = JSON.parse(String(charge.accepted_tokens_json)) as string[];
  if (!acceptedNets.includes(parsed.data.network) || !acceptedToks.includes(parsed.data.token)) {
    res.status(400).json({ code: 'OPTION_NOT_ACCEPTED', message: 'Rede ou token não aceito pelo cobrador.' });
    return;
  }

  const net = getNetworkConfig(parsed.data.network);
  const tok = getTokenConfig(parsed.data.network, parsed.data.token);
  if (!net || !tok) {
    res.status(400).json({ code: 'UNSUPPORTED_PAIR', message: 'Par rede/token não disponível.' });
    return;
  }

  const lockResult = await createServerQuoteLock({
    userId: req.auth!.userId,
    opType: 'charge',
    network: parsed.data.network,
    token: parsed.data.token,
    inputMode: charge.value_mode === 'fixed_brl' ? 'brl' : 'token',
    brlCents: charge.value_mode === 'fixed_brl' ? Number(charge.brl_cents) : undefined,
    tokenAmountSmallest:
      charge.value_mode === 'fixed_token' ? String(charge.token_amount_smallest) : undefined,
  });

  if (!lockResult.ok) {
    res.status(400).json({ code: lockResult.code, message: lockResult.message });
    return;
  }

  const payerUser = db.prepare('SELECT is_sandbox FROM users WHERE id = ?').get(req.auth!.userId) as {
    is_sandbox: number;
  };
  const sim = await simulateErc20Transfer({
    network: parsed.data.network,
    token: parsed.data.token,
    from: req.auth!.address as `0x${string}`,
    to: String(charge.collector_address) as `0x${string}`,
    amountSmallest: lockResult.lock.tokenAmountSmallest,
    isSandbox: Boolean(payerUser?.is_sandbox),
  });

  if (!sim.ok) {
    res.status(400).json({ code: 'SIMULATION_FAILED', message: sim.warning });
    return;
  }

  res.json({
    payIntent: {
      chargeId: charge.id,
      collectorAddress: charge.collector_address,
      tokenContract: tok.address,
      chainId: net.chainId,
      network: parsed.data.network,
      token: parsed.data.token,
      quoteLock: lockResult.lock,
      estimatedGasBrl: net.estimatedGasBrl,
      requiredConfirmations: net.requiredConfirmations,
    },
  });
});

app.post('/api/v1/charges/:id/tx', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      quoteLockId: z.string().uuid(),
      txHash: z.string().min(10).max(120),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados inválidos.' });
    return;
  }

  const charge = db
    .prepare('SELECT * FROM charges WHERE id = ? AND payer_user_id = ?')
    .get(req.params.id, req.auth!.userId) as Record<string, unknown> | undefined;
  if (!charge) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Cobrança não encontrada.' });
    return;
  }
  if (charge.tx_hash) {
    // Segundo pagamento detectado vai para análise
    db.prepare(`
      INSERT INTO risk_events (id, user_id, rule_code, severity, details_json, decision, created_at)
      VALUES (?, ?, 'DUPLICATE_CHARGE_PAYMENT', 'alta', ?, 'pendente_analise', ?)
    `).run(
      crypto.randomUUID(),
      req.auth!.userId,
      JSON.stringify({ chargeId: charge.id, secondTxHash: parsed.data.txHash }),
      new Date().toISOString()
    );
    res.status(409).json({
      code: 'DUPLICATE_PAYMENT_ALERT',
      message: 'Já existe pagamento registrado para esta cobrança; evento encaminhado para análise.',
    });
    return;
  }

  const lock = db
    .prepare('SELECT * FROM quote_locks WHERE id = ? AND user_id = ?')
    .get(parsed.data.quoteLockId, req.auth!.userId) as
    | {
        id: string;
        network: NetworkKey;
        token: TokenSymbol;
        brl_cents: number;
        token_amount_smallest: string;
        token_decimals: number;
        fee_bps: number;
        fee_usd_micros: number;
        fee_brl_cents: number;
        expires_at: string;
        used_at: string | null;
      }
    | undefined;

  if (!lock || lock.used_at || new Date(lock.expires_at).getTime() < Date.now()) {
    res.status(409).json({ code: 'QUOTE_LOCK_EXPIRED', message: 'Trava de cotação expirada.' });
    return;
  }

  const net = getNetworkConfig(lock.network)!;
  const now = new Date().toISOString();

  db.transaction(() => {
    db.prepare('UPDATE quote_locks SET used_at = ? WHERE id = ?').run(now, lock.id);
    db.prepare(`
      UPDATE charges
      SET chosen_network = ?, chosen_token = ?, quote_lock_id = ?,
          paid_brl_cents = ?, paid_amount_smallest = ?, paid_token_decimals = ?,
          fee_bps = ?, fee_usd_micros = ?, fee_brl_cents = ?,
          tx_hash = ?, required_confirmations = ?
      WHERE id = ?
    `).run(
      lock.network,
      lock.token,
      lock.id,
      lock.brl_cents,
      lock.token_amount_smallest,
      lock.token_decimals,
      lock.fee_bps,
      lock.fee_usd_micros,
      lock.fee_brl_cents,
      parsed.data.txHash,
      net.requiredConfirmations,
      charge.id
    );
  })();

  res.json({ ok: true, txHash: parsed.data.txHash });
});

// ==========================================
// 9. Livro de Taxas, Faturas e Quitação
// ==========================================

app.get('/api/v1/fees/ledger', requireAuth, (req: AuthenticatedRequest, res) => {
  const entries = db
    .prepare('SELECT * FROM fee_entries WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(req.auth!.userId);
  res.json({ entries });
});

app.get('/api/v1/invoices', requireAuth, (req: AuthenticatedRequest, res) => {
  const invoices = db
    .prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.auth!.userId);
  const payments = db
    .prepare('SELECT * FROM invoice_payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.auth!.userId);
  const reconciliation = getReconciliationReport();
  res.json({ invoices, payments, reconciliation });
});

app.post('/api/v1/invoices/:id/payments', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      network: z.enum(VALID_NETWORK_KEYS),
      token: z.enum(VALID_TOKENS),
      brlCentsToPay: z.number().int().positive(),
      txHash: z.string().min(10).max(120),
      stepUp: z.object({
        chainId: z.number().int(),
        nonce: z.string(),
        timestamp: z.number().int(),
        signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
      }),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Dados inválidos para quitação.' });
    return;
  }

  const invoice = db
    .prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.auth!.userId) as
    | { id: string; total_usd_micros: number; paid_usd_micros: number; status: string }
    | undefined;
  if (!invoice) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Fatura não encontrada.' });
    return;
  }

  const tok = getTokenConfig(parsed.data.network, parsed.data.token);
  if (!tok) {
    res.status(400).json({ code: 'UNSUPPORTED_PAIR', message: 'Par rede/token não suportado.' });
    return;
  }

  const okStepUp = await verifyStepUpTypedSignature({
    address: req.auth!.address as `0x${string}`,
    chainId: parsed.data.stepUp.chainId,
    action: 'quitar_fatura',
    target: invoice.id,
    nonce: parsed.data.stepUp.nonce,
    timestamp: parsed.data.stepUp.timestamp,
    signature: parsed.data.stepUp.signature as `0x${string}`,
  });
  if (!okStepUp) {
    res.status(403).json({ code: 'STEP_UP_REQUIRED', message: 'Assinatura EIP-712 recente exigida para quitar fatura.' });
    return;
  }

  const quote = await getCurrentQuote();
  const usdMicros = Math.max(
    10_000,
    Math.round(((parsed.data.brlCentsToPay / 100) / quote.usdBrl) * 1_000_000)
  );
  const smallest = (
    (BigInt(usdMicros) * 10n ** BigInt(tok.decimals)) /
    1_000_000n
  ).toString();

  const settlement = applyInvoiceSettlementFifo({
    userId: req.auth!.userId,
    invoiceId: invoice.id,
    txHash: parsed.data.txHash,
    network: parsed.data.network,
    token: parsed.data.token,
    senderAddress: req.auth!.address,
    amountSmallest: smallest,
    tokenDecimals: tok.decimals,
    usdMicros,
    brlCents: parsed.data.brlCentsToPay,
  });

  ensureOpenInvoice(req.auth!.userId);
  res.status(201).json({ ok: true, ...settlement });
});

// ==========================================
// 10. Denúncias & Exportação CSV
// ==========================================

app.post('/api/v1/reports', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      reportedUserId: z.string().uuid(),
      linkId: z.string().uuid().optional(),
      chargeId: z.string().uuid().optional(),
      reason: z.string().min(5).max(240),
      blockLink: z.boolean().default(true),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Informe o motivo da denúncia.' });
    return;
  }

  const now = new Date().toISOString();
  const reportId = crypto.randomUUID();
  const cleanReason = sanitizeText(parsed.data.reason, 240);

  db.transaction(() => {
    db.prepare(`
      INSERT INTO reports (id, reporter_user_id, reported_user_id, link_id, charge_id, reason, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'aberto', ?)
    `).run(
      reportId,
      req.auth!.userId,
      parsed.data.reportedUserId,
      parsed.data.linkId ?? null,
      parsed.data.chargeId ?? null,
      cleanReason,
      now
    );

    if (parsed.data.blockLink && parsed.data.linkId) {
      db.prepare(`UPDATE links SET status = 'bloqueado', revoked_at = ? WHERE id = ?`).run(
        now,
        parsed.data.linkId
      );
      db.prepare(`UPDATE charges SET status = 'cancelada' WHERE link_id = ? AND status = 'pendente'`).run(
        parsed.data.linkId
      );
    }

    // Se houver 2+ denúncias de vínculos distintos contra o mesmo usuário, congela cobranças para análise
    const distinctReporters = (
      db
        .prepare(`SELECT COUNT(DISTINCT reporter_user_id) as c FROM reports WHERE reported_user_id = ?`)
        .get(parsed.data.reportedUserId) as { c: number }
    ).c;

    if (distinctReporters >= 2) {
      db.prepare(`
        INSERT INTO risk_events (id, user_id, rule_code, severity, details_json, decision, created_at)
        VALUES (?, ?, 'MULTIPLE_USER_REPORTS', 'alta', ?, 'pendente_analise', ?)
      `).run(
        crypto.randomUUID(),
        parsed.data.reportedUserId,
        JSON.stringify({ distinctReporters, latestReportId: reportId }),
        now
      );
    }
  })();

  res.status(201).json({ ok: true, reportId });
});

app.get('/api/v1/export/csv', requireAuth, (req: AuthenticatedRequest, res) => {
  const transfers = db
    .prepare(`
      SELECT t.created_at, 'Envio' as tipo, c.nickname_enc, t.recipient_address as peer_addr,
             t.network, t.token, t.amount_smallest, t.token_decimals, t.brl_cents, t.fee_brl_cents, t.status, t.tx_hash
      FROM transfers t
      LEFT JOIN contacts c ON c.id = t.contact_id
      WHERE t.user_id = ?
      ORDER BY t.created_at DESC
    `)
    .all(req.auth!.userId) as Array<Record<string, unknown>>;

  const header = [
    'Data (UTC)',
    'Tipo',
    'Apelido definido por você',
    'Endereço',
    'Rede',
    'Token',
    'Quantidade Token',
    'Valor Ref (R$)',
    'Taxa Acumulada (R$)',
    'Status',
    'TxHash',
  ].join(';');

  const lines = transfers.map((t) => {
    const nick = t.nickname_enc ? decryptSensitive(String(t.nickname_enc)).replace(/;/g, ',') : '';
    const qty = formatTokenUnits(String(t.amount_smallest), Number(t.token_decimals));
    const brl = (Number(t.brl_cents) / 100).toFixed(2).replace('.', ',');
    const fee = (Number(t.fee_brl_cents) / 100).toFixed(2).replace('.', ',');
    return [
      t.created_at,
      t.tipo,
      nick,
      t.peer_addr,
      t.network,
      t.token,
      qty,
      brl,
      fee,
      t.status,
      t.tx_hash ?? '',
    ].join(';');
  });

  const csv = '\uFEFF' + [header, ...lines].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pcpcryptotransfer-historico.csv"');
  res.send(csv);
});

// ==========================================
// 11. Painel Administrativo (/api/v1/admin/*)
// ==========================================

app.get('/api/v1/admin/status', (req: GoogleAuthRequest, res) => {
  const authz = getAdminAuthorization(req.googleUser?.email);
  res.json({
    isAdmin: authz.isAdmin,
    email: req.googleUser?.email ?? null,
    source: authz.source,
    envConfigured: getEnvAdminEmails().length > 0,
  });
});

app.get('/api/v1/admin/session', requireAdmin, (req: AuthenticatedRequest, res) => {
  const authz = getAdminAuthorization(req.googleUser?.email);
  res.json({
    active: true,
    email: req.googleUser?.email ?? null,
    source: authz.source,
  });
});

app.get('/api/v1/admin/overview', requireAdmin, (_req, res) => {
  const users = db
    .prepare('SELECT id, primary_address, display_label, tier, status, freeze_reason, created_at FROM users ORDER BY created_at DESC LIMIT 50')
    .all();
  const feePolicies = db
    .prepare('SELECT * FROM fee_policies ORDER BY version DESC, op_type ASC LIMIT 20')
    .all();
  const limitPolicies = db
    .prepare('SELECT * FROM limit_policies ORDER BY version DESC, tier ASC LIMIT 30')
    .all();
  const riskEvents = db
    .prepare(`
      SELECT r.*, u.primary_address, u.display_label
      FROM risk_events r
      JOIN users u ON u.id = r.user_id
      ORDER BY r.created_at DESC LIMIT 40
    `)
    .all();
  const reports = db
    .prepare(`
      SELECT rp.*, u1.display_label as reporter_label, u2.display_label as reported_label
      FROM reports rp
      JOIN users u1 ON u1.id = rp.reporter_user_id
      JOIN users u2 ON u2.id = rp.reported_user_id
      ORDER BY rp.created_at DESC LIMIT 40
    `)
    .all();
  const auditLogs = db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 60')
    .all();

  res.json({
    killSwitch: isKillSwitchActive(),
    reconciliation: getReconciliationReport(),
    admins: listAdminUsers(),
    users,
    feePolicies,
    limitPolicies,
    riskEvents,
    reports,
    auditLogs,
  });
});

app.post('/api/v1/admin/admins', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      email: z.string().email().max(254),
      note: z.string().max(140).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_EMAIL', message: 'Informe um e-mail Google válido.' });
    return;
  }
  const result = addAdminUser(parsed.data.email, req.googleUser!.email, parsed.data.note);
  if (!result.ok) {
    res.status(409).json({ code: 'ADMIN_ADD_FAILED', message: result.error });
    return;
  }
  res.status(201).json({ ok: true, email: result.email, admins: listAdminUsers() });
});

app.delete('/api/v1/admin/admins/:email', requireAdmin, (req: AuthenticatedRequest, res) => {
  let targetEmail = req.params.email || '';
  try {
    targetEmail = decodeURIComponent(targetEmail);
  } catch {
    res.status(400).json({ code: 'INVALID_EMAIL', message: 'E-mail inválido na URL.' });
    return;
  }
  const result = removeAdminUser(targetEmail, req.googleUser!.email);
  if (!result.ok) {
    res.status(400).json({ code: 'ADMIN_REMOVE_FAILED', message: result.error });
    return;
  }
  res.json({ ok: true, admins: listAdminUsers() });
});

app.post('/api/v1/admin/kill-switch', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      active: z.boolean(),
      reason: z.string().min(5).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Informe o motivo para acionar o kill switch.' });
    return;
  }
  const actor = req.googleUser?.email || 'admin';
  const prev = isKillSwitchActive();
  const nextVal = parsed.data.active ? 'on' : 'off';
  db.prepare('UPDATE system_settings SET value = ?, updated_at = ? WHERE key = ?').run(
    nextVal,
    new Date().toISOString(),
    'kill_switch'
  );
  appendAuditLog(actor, 'KILL_SWITCH_TOGGLED', { active: prev }, { active: parsed.data.active }, sanitizeText(parsed.data.reason, 200));
  res.json({ ok: true, killSwitch: parsed.data.active });
});

app.post('/api/v1/admin/policies/fee', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      opType: z.enum(['send', 'charge']),
      network: z.string().default('*'),
      bps: z.number().int().min(0).max(HARD_MAX_FEE_BPS),
      floorUsdMicros: z.number().int().min(0).max(5_000_000),
      capUsdMicros: z.number().int().min(50_000).max(100_000_000),
      reason: z.string().min(5).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: 'INVALID_FEE_POLICY',
      message: `Taxa deve respeitar o teto absoluto do sistema (${HARD_MAX_FEE_BPS} bps = 2,00%) e incluir motivo.`,
    });
    return;
  }

  const actor = req.googleUser?.email || 'admin';
  const latest = db
    .prepare('SELECT * FROM fee_policies WHERE op_type = ? AND network = ? ORDER BY version DESC LIMIT 1')
    .get(parsed.data.opType, parsed.data.network) as { version: number; bps: number } | undefined;

  const nextVer = (latest?.version ?? 0) + 1;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO fee_policies (id, op_type, network, bps, floor_usd_micros, cap_usd_micros, version, effective_from, updated_by, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    parsed.data.opType,
    parsed.data.network,
    parsed.data.bps,
    parsed.data.floorUsdMicros,
    parsed.data.capUsdMicros,
    nextVer,
    now,
    actor,
    sanitizeText(parsed.data.reason, 200)
  );

  appendAuditLog(
    actor,
    'FEE_POLICY_UPDATED',
    latest ?? null,
    { opType: parsed.data.opType, bps: parsed.data.bps, version: nextVer },
    sanitizeText(parsed.data.reason, 200)
  );

  res.status(201).json({ ok: true, version: nextVer });
});

app.post('/api/v1/admin/policies/limit', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      tier: z.enum(['N0', 'N1', 'N2', 'N3', 'N4']),
      family: z.enum(['send', 'charge']),
      perOpBrlCents: z.number().int().positive(),
      h24BrlCents: z.number().int().positive(),
      d30BrlCents: z.number().int().positive(),
      reason: z.string().min(5).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Parâmetros de limite ou motivo inválidos.' });
    return;
  }

  const actor = req.googleUser?.email || 'admin';
  const latest = db
    .prepare('SELECT * FROM limit_policies WHERE tier = ? AND family = ? ORDER BY version DESC LIMIT 1')
    .get(parsed.data.tier, parsed.data.family) as { version: number } | undefined;
  const nextVer = (latest?.version ?? 0) + 1;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO limit_policies (id, tier, family, per_op_brl_cents, h24_brl_cents, d30_brl_cents, version, effective_from, updated_by, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    parsed.data.tier,
    parsed.data.family,
    parsed.data.perOpBrlCents,
    parsed.data.h24BrlCents,
    parsed.data.d30BrlCents,
    nextVer,
    now,
    actor,
    sanitizeText(parsed.data.reason, 200)
  );

  appendAuditLog(actor, 'LIMIT_POLICY_UPDATED', latest ?? null, parsed.data, sanitizeText(parsed.data.reason, 200));
  res.status(201).json({ ok: true, version: nextVer });
});

app.post('/api/v1/admin/users/:id/freeze', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      freeze: z.boolean(),
      reason: z.string().min(5).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Motivo obrigatório.' });
    return;
  }

  const actor = req.googleUser?.email || 'admin';
  const user = db.prepare('SELECT id, status FROM users WHERE id = ?').get(req.params.id) as
    | { id: string; status: string }
    | undefined;
  if (!user) {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Usuário não encontrado.' });
    return;
  }

  const nextStatus = parsed.data.freeze ? 'congelado' : 'ativo';
  const cleanReason = sanitizeText(parsed.data.reason, 200);
  db.prepare('UPDATE users SET status = ?, freeze_reason = ? WHERE id = ?').run(
    nextStatus,
    parsed.data.freeze ? cleanReason : null,
    user.id
  );
  appendAuditLog(actor, parsed.data.freeze ? 'USER_FROZEN' : 'USER_UNFROZEN', user, { status: nextStatus }, cleanReason);
  res.json({ ok: true, status: nextStatus });
});

app.post('/api/v1/admin/risk-events/:id/decide', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      decision: z.enum(['liberado', 'confirmado_risco']),
      reason: z.string().min(4).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Decisão e motivo obrigatórios.' });
    return;
  }
  const actor = req.googleUser?.email || 'admin';
  const now = new Date().toISOString();
  db.prepare(`UPDATE risk_events SET decision = ?, decided_by = ?, decided_at = ? WHERE id = ?`).run(
    parsed.data.decision,
    actor,
    now,
    req.params.id
  );
  appendAuditLog(actor, 'RISK_EVENT_DECIDED', { id: req.params.id }, parsed.data, sanitizeText(parsed.data.reason, 200));
  res.json({ ok: true });
});

app.post('/api/v1/admin/reports/:id/decide', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      status: z.enum(['descartado', 'confirmado']),
      reason: z.string().min(4).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Status e motivo obrigatórios.' });
    return;
  }
  const actor = req.googleUser?.email || 'admin';
  db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(parsed.data.status, req.params.id);
  appendAuditLog(actor, 'REPORT_DECIDED', { id: req.params.id }, parsed.data, sanitizeText(parsed.data.reason, 200));
  res.json({ ok: true });
});

  return app;
}

// ==========================================
// 12. Vite Dev Middleware / Produção Estática
// ==========================================

export function getDisabledHmrClientScript(): string {
  return `import "/@vite/env";
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay {}
`;
}

async function bootstrapServer() {
  initDatabase();
  startQuoteScheduler();
  startIndexerLoop();

  const app = createApiApp();
  const PORT = Number(process.env.PORT || 3000);
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(getDisabledHmrClientScript());
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PCP Crypto Transfer server running on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.SKIP_SERVER_BOOTSTRAP !== '1') {
  bootstrapServer().catch((err) => {
    console.error('Failed to start PCP Crypto Transfer server:', err);
    process.exit(1);
  });
}
