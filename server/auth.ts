import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getAddress, verifyMessage, verifyTypedData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { appendAuditLog, db } from './db.ts';

let cachedDbSessionSecret: Buffer | null = null;

function getSessionSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  if (cachedDbSessionSecret) {
    return cachedDbSessionSecret;
  }
  try {
    const existing = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get('session_hmac_secret') as { value: string } | undefined;
    if (existing?.value) {
      cachedDbSessionSecret = Buffer.from(existing.value, 'hex');
      return cachedDbSessionSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
      'session_hmac_secret',
      generated,
      new Date().toISOString()
    );
    const row = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get('session_hmac_secret') as { value: string } | undefined;
    cachedDbSessionSecret = Buffer.from(row?.value ?? generated, 'hex');
    return cachedDbSessionSecret;
  } catch {
    cachedDbSessionSecret = crypto.randomBytes(32);
    return cachedDbSessionSecret;
  }
}

import type { GoogleUserPayload } from './firebaseAdmin.ts';

export interface SessionPayload {
  userId: string;
  address: string;
  googleUid: string;
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  auth?: SessionPayload;
  googleUser?: GoogleUserPayload;
}

export function signSessionToken(userId: string, address: string, googleUid: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    userId,
    address,
    googleUid,
    iat: now,
    exp: now + 24 * 60 * 60, // 24h
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || !parsed.address || !parsed.googleUid || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.googleUser) {
    res.status(401).json({ code: 'GOOGLE_AUTH_REQUIRED', message: 'Faça login com sua conta Google primeiro.' });
    return;
  }
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ code: 'UNAUTHORIZED', message: 'Sessão não autenticada. Conecte sua carteira.' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload || payload.googleUid !== req.googleUser.uid) {
    res.status(401).json({ code: 'SESSION_EXPIRED', message: 'Sessão expirada ou inválida. Assine novamente.' });
    return;
  }
  req.auth = payload;
  next();
}

export function createSiweNonce(address?: string): { nonce: string; expiresAt: string } {
  const nonce = crypto.randomBytes(16).toString('hex'); // 128 bits
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO siwe_nonces (nonce, address, expires_at) VALUES (?, ?, ?)').run(
    nonce,
    address ? getAddress(address) : null,
    expiresAt
  );
  return { nonce, expiresAt };
}

export function buildSiweMessage(params: {
  domain: string;
  address: string;
  chainId: number;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}): string {
  return [
    `${params.domain} solicita que você entre com sua conta Ethereum:`,
    params.address,
    '',
    'Autenticação não custodial no PCP Crypto Transfer. Esta assinatura não movimenta fundos nem solicita chaves privadas.',
    '',
    `URI: https://${params.domain}`,
    'Version: 1',
    `Chain ID: ${params.chainId}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
    `Expiration Time: ${params.expirationTime}`,
  ].join('\n');
}

export async function verifySiweLogin(params: {
  message: string;
  signature: `0x${string}`;
  address: string;
  nonce: string;
  isSandbox?: boolean;
}): Promise<{ ok: true; checksumAddress: `0x${string}` } | { ok: false; error: string }> {
  let checksumAddress: `0x${string}`;
  try {
    checksumAddress = getAddress(params.address);
  } catch {
    return { ok: false, error: 'Endereço de carteira inválido (falha no checksum EIP-55).' };
  }

  const nonceRow = db
    .prepare('SELECT nonce, expires_at, used_at FROM siwe_nonces WHERE nonce = ?')
    .get(params.nonce) as { nonce: string; expires_at: string; used_at: string | null } | undefined;

  if (!nonceRow) {
    return { ok: false, error: 'Nonce SIWE desconhecido.' };
  }
  if (nonceRow.used_at) {
    return { ok: false, error: 'Nonce SIWE já utilizado (proteção contra replay).' };
  }
  if (new Date(nonceRow.expires_at).getTime() < Date.now()) {
    return { ok: false, error: 'Nonce SIWE expirado. Solicite um novo desafio.' };
  }

  if (!params.message.includes(`Nonce: ${params.nonce}`) || !params.message.includes(checksumAddress)) {
    return { ok: false, error: 'Mensagem SIWE inconsistente com o endereço ou nonce.' };
  }

  let valid = false;
  try {
    valid = await verifyMessage({
      address: checksumAddress,
      message: params.message,
      signature: params.signature,
    });
  } catch {
    valid = false;
  }

  if (!valid) {
    return { ok: false, error: 'Assinatura criptográfica inválida.' };
  }

  // Consome nonce de forma atômica
  const updated = db
    .prepare('UPDATE siwe_nonces SET used_at = ? WHERE nonce = ? AND used_at IS NULL')
    .run(new Date().toISOString(), params.nonce);

  if (updated.changes === 0) {
    return { ok: false, error: 'Nonce já consumido.' };
  }

  return { ok: true, checksumAddress };
}

export const LASTRO_EIP712_DOMAIN = {
  name: 'PCP Crypto Transfer',
  version: '1',
} as const;

export const STEP_UP_TYPES = {
  StepUpAction: [
    { name: 'action', type: 'string' },
    { name: 'target', type: 'string' },
    { name: 'nonce', type: 'string' },
    { name: 'timestamp', type: 'uint256' },
  ],
} as const;

export async function verifyStepUpTypedSignature(params: {
  address: `0x${string}`;
  chainId: number;
  action: string;
  target: string;
  nonce: string;
  timestamp: number;
  signature: `0x${string}`;
}): Promise<boolean> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - params.timestamp) > 300) {
    return false;
  }
  try {
    return await verifyTypedData({
      address: params.address,
      domain: {
        name: LASTRO_EIP712_DOMAIN.name,
        version: LASTRO_EIP712_DOMAIN.version,
        chainId: params.chainId,
      },
      types: STEP_UP_TYPES,
      primaryType: 'StepUpAction',
      message: {
        action: params.action,
        target: params.target,
        nonce: params.nonce,
        timestamp: BigInt(params.timestamp),
      },
      signature: params.signature,
    });
  } catch {
    return false;
  }
}

export const LINK_ACCEPT_TYPES = {
  MutualLinkAccept: [
    { name: 'inviteId', type: 'string' },
    { name: 'partyA', type: 'address' },
    { name: 'partyB', type: 'address' },
    { name: 'nonce', type: 'string' },
    { name: 'expiresAt', type: 'uint256' },
  ],
} as const;

export async function verifyLinkAcceptSignature(params: {
  partyB: `0x${string}`;
  partyA: `0x${string}`;
  chainId: number;
  inviteId: string;
  nonce: string;
  expiresAtUnix: number;
  signature: `0x${string}`;
}): Promise<boolean> {
  try {
    return await verifyTypedData({
      address: params.partyB,
      domain: {
        name: LASTRO_EIP712_DOMAIN.name,
        version: LASTRO_EIP712_DOMAIN.version,
        chainId: params.chainId,
      },
      types: LINK_ACCEPT_TYPES,
      primaryType: 'MutualLinkAccept',
      message: {
        inviteId: params.inviteId,
        partyA: params.partyA,
        partyB: params.partyB,
        nonce: params.nonce,
        expiresAt: BigInt(params.expiresAtUnix),
      },
      signature: params.signature,
    });
  } catch {
    return false;
  }
}

// ==========================================
// Autenticação Administrativa por Conta Google
// (ADMIN_EMAILS em .env/.env.local + tabela admin_users)
// ==========================================

export const INITIAL_ADMIN_EMAILS = [
  'pcpcryptotransfer@gmail.com',
  'pclpedroso@gmail.com',
  'nexus.suite.core@gmail.com',
] as const;

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeAdminEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getEnvAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS?.trim();
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,;\n]+/)) {
    const norm = normalizeAdminEmail(part);
    if (norm && SIMPLE_EMAIL_RE.test(norm)) {
      seen.add(norm);
    }
  }
  return Array.from(seen);
}

export function getAdminAuthorization(email?: string | null): {
  isAdmin: boolean;
  source: 'env' | 'database' | null;
  email: string | null;
} {
  if (!email) {
    return { isAdmin: false, source: null, email: null };
  }
  const norm = normalizeAdminEmail(email);
  if (!norm || !SIMPLE_EMAIL_RE.test(norm)) {
    return { isAdmin: false, source: null, email: null };
  }

  const envEmails = getEnvAdminEmails();
  if (envEmails.includes(norm)) {
    return { isAdmin: true, source: 'env', email: norm };
  }

  try {
    const row = db
      .prepare('SELECT email FROM admin_users WHERE email = ?')
      .get(norm) as { email: string } | undefined;
    if (row) {
      return { isAdmin: true, source: 'database', email: norm };
    }
  } catch {
    // fallback caso banco ainda não tenha sido inicializado
  }

  return { isAdmin: false, source: null, email: norm };
}

export interface AdminUserSummary {
  email: string;
  source: 'env' | 'database';
  addedBy: string;
  note: string | null;
  createdAt: string | null;
  removable: boolean;
}

export function listAdminUsers(): AdminUserSummary[] {
  const envEmails = new Set(getEnvAdminEmails());
  const dbRows = db
    .prepare('SELECT email, added_by, note, created_at FROM admin_users ORDER BY created_at ASC')
    .all() as Array<{ email: string; added_by: string; note: string | null; created_at: string }>;

  const map = new Map<string, AdminUserSummary>();

  for (const envEmail of envEmails) {
    map.set(envEmail, {
      email: envEmail,
      source: 'env',
      addedBy: 'ADMIN_EMAILS (.env)',
      note: 'Definido via variável de ambiente',
      createdAt: null,
      removable: false,
    });
  }

  for (const row of dbRows) {
    const norm = normalizeAdminEmail(row.email);
    if (envEmails.has(norm)) {
      continue;
    }
    map.set(norm, {
      email: norm,
      source: 'database',
      addedBy: row.added_by,
      note: row.note,
      createdAt: row.created_at,
      removable: true,
    });
  }

  return Array.from(map.values());
}

export function addAdminUser(
  rawEmail: string,
  actorEmail: string,
  note?: string
): { ok: true; email: string } | { ok: false; error: string } {
  const email = normalizeAdminEmail(rawEmail);
  if (!email || email.length > 254 || !SIMPLE_EMAIL_RE.test(email)) {
    return { ok: false, error: 'Informe um endereço de e-mail Google válido.' };
  }

  const existing = db.prepare('SELECT email FROM admin_users WHERE email = ?').get(email) as
    | { email: string }
    | undefined;
  if (existing || getEnvAdminEmails().includes(email)) {
    return { ok: false, error: 'Este e-mail já está autorizado como administrador.' };
  }

  const now = new Date().toISOString();
  const cleanNote = note ? note.replace(/[<>]/g, '').trim().slice(0, 140) || null : null;
  db.prepare(`
    INSERT INTO admin_users (email, added_by, note, created_at)
    VALUES (?, ?, ?, ?)
  `).run(email, normalizeAdminEmail(actorEmail), cleanNote, now);

  appendAuditLog(
    normalizeAdminEmail(actorEmail),
    'ADMIN_USER_ADDED',
    null,
    { email, note: cleanNote },
    `Administrador Google cadastrado: ${email}`
  );
  return { ok: true, email };
}

export function removeAdminUser(
  rawEmail: string,
  actorEmail: string
): { ok: true } | { ok: false; error: string } {
  const email = normalizeAdminEmail(rawEmail);
  const actor = normalizeAdminEmail(actorEmail);
  if (!email) {
    return { ok: false, error: 'E-mail inválido.' };
  }
  if (email === actor) {
    return { ok: false, error: 'Não é permitido remover seu próprio acesso administrativo.' };
  }
  if (getEnvAdminEmails().includes(email)) {
    return {
      ok: false,
      error: 'Administradores definidos em ADMIN_EMAILS (.env/.env.local) só podem ser alterados no arquivo de ambiente.',
    };
  }

  const existing = db.prepare('SELECT email, added_by FROM admin_users WHERE email = ?').get(email) as
    | { email: string; added_by: string }
    | undefined;
  if (!existing) {
    return { ok: false, error: 'Administrador não encontrado no cadastro.' };
  }

  db.prepare('DELETE FROM admin_users WHERE email = ?').run(email);
  appendAuditLog(
    actor,
    'ADMIN_USER_REMOVED',
    existing,
    null,
    `Administrador Google removido: ${email}`
  );
  return { ok: true };
}

export function getDeterministicSandboxAddresses(): [string, string] {
  const addrFor = (slot: 'a' | 'b') => {
    const label = `lastro-testnet-preview-sandbox-account-${slot}-2026`;
    const hex = crypto.createHash('sha256').update(label).digest('hex');
    return privateKeyToAccount(`0x${hex}`).address.toLowerCase();
  };
  return [addrFor('a'), addrFor('b')];
}

export function verifyAdminRequest(
  req: AuthenticatedRequest
):
  | { ok: true; email: string; source: 'env' | 'database' }
  | { ok: false; status: 401 | 403; code: string; message: string } {
  if (!req.googleUser?.email) {
    return {
      ok: false,
      status: 401,
      code: 'GOOGLE_AUTH_REQUIRED',
      message: 'Faça login com sua conta Google primeiro.',
    };
  }
  const authz = getAdminAuthorization(req.googleUser.email);
  if (!authz.isAdmin || !authz.source || !authz.email) {
    return {
      ok: false,
      status: 403,
      code: 'ADMIN_FORBIDDEN',
      message: 'Acesso administrativo restrito a contas Google autorizadas.',
    };
  }
  return { ok: true, email: authz.email, source: authz.source };
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const check = verifyAdminRequest(req);
  if (!check.ok) {
    res.status(check.status).json({ code: check.code, message: check.message });
    return;
  }
  next();
}
