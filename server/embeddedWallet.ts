import crypto from 'node:crypto';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  getAddress,
  http,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { getNetworkConfig, getTokenConfig, type NetworkKey, type TokenSymbol } from '../shared/networks.ts';
import type { EmbeddedEncryptionMode, EmbeddedWalletStatus, TierLevel } from '../shared/types.ts';
import { LASTRO_EIP712_DOMAIN, LINK_ACCEPT_TYPES, STEP_UP_TYPES } from './auth.ts';
import { appendAuditLog, db, getServerEncryptionKey, hashToken } from './db.ts';

const ERC20_ABI = [
  {
    name: 'balanceOf',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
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

const UNLOCK_CACHE_TTL_MS = 30 * 60 * 1000;
const sessionUnlockCache = new Map<
  string,
  { googleUid: string; address: `0x${string}`; privateKey: `0x${string}`; expiresAtMs: number }
>();

export interface EmbeddedWalletDbRow {
  google_uid: string;
  user_id: string;
  address: string;
  encryption_mode: EmbeddedEncryptionMode;
  private_key_enc: string;
  pin_salt: string | null;
  pin_verifier_hash: string | null;
  pin_failed_attempts: number;
  pin_locked_until: string | null;
  last_exported_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserRowForEmbedded {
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

function deriveGoogleOnlyKey(googleUid: string): Buffer {
  return crypto
    .createHmac('sha256', getServerEncryptionKey())
    .update(`embedded-google-v1:${googleUid}`)
    .digest();
}

function derivePinKey(pin: string, saltHex: string): Buffer {
  return crypto.scryptSync(pin, Buffer.from(saltHex, 'hex'), 32, { N: 16384, r: 8, p: 1 });
}

function derivePinEnvelopeKey(googleUid: string, pinKey: Buffer): Buffer {
  return crypto
    .createHmac('sha256', getServerEncryptionKey())
    .update(Buffer.concat([Buffer.from(`embedded-pin-v1:${googleUid}:`, 'utf8'), pinKey]))
    .digest();
}

function derivePinVerifierHash(googleUid: string, pinKey: Buffer): string {
  return crypto
    .createHmac('sha256', pinKey)
    .update(`pin-verifier-v1:${googleUid}`)
    .digest('hex');
}

function encryptPrivateKeyWithAad(privateKey: `0x${string}`, key: Buffer, aad: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(privateKey, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptPrivateKeyWithAad(cipherText: string, key: Buffer, aad: string): `0x${string}` {
  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    throw new Error('Formato de cofre criptográfico inválido.');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]).toString('utf8');
  if (!/^0x[0-9a-fA-F]{64}$/.test(decrypted)) {
    throw new Error('Chave privada decifrada em formato inválido.');
  }
  return decrypted as `0x${string}`;
}

export function validatePinFormat(pin: string): string | null {
  const trimmed = pin.trim();
  if (trimmed.length < 6 || trimmed.length > 64) {
    return 'O PIN deve ter entre 6 e 64 caracteres.';
  }
  return null;
}

export function clearSessionUnlockByToken(rawSessionToken?: string | null): void {
  if (!rawSessionToken) return;
  sessionUnlockCache.delete(hashToken(rawSessionToken));
}

export function clearSessionUnlockForUser(googleUid: string): void {
  for (const [key, entry] of sessionUnlockCache.entries()) {
    if (entry.googleUid === googleUid) {
      sessionUnlockCache.delete(key);
    }
  }
}

function getCachedUnlockedKey(
  rawSessionToken: string | null | undefined,
  googleUid: string,
  expectedAddress: string
): `0x${string}` | null {
  if (!rawSessionToken) return null;
  const key = hashToken(rawSessionToken);
  const entry = sessionUnlockCache.get(key);
  if (!entry) return null;
  if (
    entry.expiresAtMs <= Date.now() ||
    entry.googleUid !== googleUid ||
    entry.address.toLowerCase() !== expectedAddress.toLowerCase()
  ) {
    sessionUnlockCache.delete(key);
    return null;
  }
  entry.expiresAtMs = Date.now() + UNLOCK_CACHE_TTL_MS;
  return entry.privateKey;
}

function setCachedUnlockedKey(
  rawSessionToken: string | null | undefined,
  googleUid: string,
  address: `0x${string}`,
  privateKey: `0x${string}`
): void {
  if (!rawSessionToken) return;
  sessionUnlockCache.set(hashToken(rawSessionToken), {
    googleUid,
    address,
    privateKey,
    expiresAtMs: Date.now() + UNLOCK_CACHE_TTL_MS,
  });
}

function getEmbeddedRow(googleUid: string): EmbeddedWalletDbRow | undefined {
  return db
    .prepare('SELECT * FROM embedded_wallets WHERE google_uid = ?')
    .get(googleUid) as EmbeddedWalletDbRow | undefined;
}

export function getEmbeddedWalletStatus(
  googleUid: string,
  rawSessionToken?: string | null
): EmbeddedWalletStatus {
  const row = getEmbeddedRow(googleUid);
  if (!row) {
    return {
      exists: false,
      address: null,
      encryptionMode: 'google_only',
      hasPin: false,
      pinUnlocked: false,
      pinLockedUntil: null,
      lastExportedAt: null,
      createdAt: null,
    };
  }
  const hasPin = row.encryption_mode === 'google_plus_pin';
  const pinUnlocked = hasPin
    ? Boolean(getCachedUnlockedKey(rawSessionToken, googleUid, row.address))
    : true;
  const activeLock =
    row.pin_locked_until && new Date(row.pin_locked_until).getTime() > Date.now()
      ? row.pin_locked_until
      : null;

  return {
    exists: true,
    address: getAddress(row.address),
    encryptionMode: row.encryption_mode,
    hasPin,
    pinUnlocked,
    pinLockedUntil: activeLock,
    lastExportedAt: row.last_exported_at,
    createdAt: row.created_at,
  };
}

export function provisionOrActivateEmbeddedWallet(params: {
  googleUid: string;
  email: string;
}): {
  created: boolean;
  user: UserRowForEmbedded;
  wallet: {
    address: `0x${string}`;
    providerKind: 'google-embedded';
    providerLabel: string;
    chainId: number;
  };
} {
  const now = new Date().toISOString();
  const existing = getEmbeddedRow(params.googleUid);

  if (existing) {
    const user = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(existing.user_id) as UserRowForEmbedded | undefined;
    if (!user) {
      throw new Error('Perfil associado à carteira Google não encontrado.');
    }

    db.prepare(`
      INSERT INTO google_wallet_links (
        google_uid, user_id, address, provider_kind, provider_label, chain_id, auto_connect, verified_at, updated_at
      )
      VALUES (?, ?, ?, 'google-embedded', 'Carteira Google', 8453, 1, ?, ?)
      ON CONFLICT(google_uid) DO UPDATE SET
        user_id = excluded.user_id,
        address = excluded.address,
        provider_kind = excluded.provider_kind,
        provider_label = excluded.provider_label,
        chain_id = excluded.chain_id,
        auto_connect = 1,
        verified_at = excluded.verified_at,
        updated_at = excluded.updated_at
    `).run(params.googleUid, user.id, user.primary_address, now, now);

    return {
      created: false,
      user,
      wallet: {
        address: getAddress(user.primary_address),
        providerKind: 'google-embedded',
        providerLabel: 'Carteira Google',
        chainId: 8453,
      },
    };
  }

  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  const checksumAddress = getAddress(account.address);
  const userId = crypto.randomUUID();
  const closingDay = (new Date().getUTCDate() % 25) + 1;
  const encryptedKey = encryptPrivateKeyWithAad(
    privateKey,
    deriveGoogleOnlyKey(params.googleUid),
    params.googleUid
  );

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
      VALUES (?, ?, ?, 'N0', 'ativo', ?, 0, ?)
    `).run(userId, checksumAddress, 'Carteira Google', closingDay, now);

    db.prepare(`
      INSERT INTO wallet_registrations (id, user_id, address, wallet_type, network, proof_signature, verified_at)
      VALUES (?, ?, ?, 'embedded_google', NULL, 'google-embedded-v1', ?)
    `).run(crypto.randomUUID(), userId, checksumAddress, now);

    db.prepare(`
      INSERT INTO embedded_wallets (
        google_uid, user_id, address, encryption_mode, private_key_enc,
        pin_salt, pin_verifier_hash, pin_failed_attempts, pin_locked_until,
        last_exported_at, created_at, updated_at
      )
      VALUES (?, ?, ?, 'google_only', ?, NULL, NULL, 0, NULL, NULL, ?, ?)
    `).run(params.googleUid, userId, checksumAddress, encryptedKey, now, now);

    db.prepare(`
      INSERT INTO google_wallet_links (
        google_uid, user_id, address, provider_kind, provider_label, chain_id, auto_connect, verified_at, updated_at
      )
      VALUES (?, ?, ?, 'google-embedded', 'Carteira Google', 8453, 1, ?, ?)
      ON CONFLICT(google_uid) DO UPDATE SET
        user_id = excluded.user_id,
        address = excluded.address,
        provider_kind = excluded.provider_kind,
        provider_label = excluded.provider_label,
        chain_id = excluded.chain_id,
        auto_connect = 1,
        verified_at = excluded.verified_at,
        updated_at = excluded.updated_at
    `).run(params.googleUid, userId, checksumAddress, now, now);

    appendAuditLog(
      params.email,
      'EMBEDDED_WALLET_CREATED',
      null,
      { googleUid: params.googleUid, address: checksumAddress, encryptionMode: 'google_only' },
      'Provisionamento automático da Carteira Google integrada'
    );
  });

  tx();

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRowForEmbedded;
  return {
    created: true,
    user,
    wallet: {
      address: checksumAddress,
      providerKind: 'google-embedded',
      providerLabel: 'Carteira Google',
      chainId: 8453,
    },
  };
}

function verifyPinAndDecrypt(
  row: EmbeddedWalletDbRow,
  pin: string
):
  | { ok: true; privateKey: `0x${string}` }
  | { ok: false; status: 400 | 401 | 423; code: string; message: string } {
  if (row.encryption_mode !== 'google_plus_pin' || !row.pin_salt || !row.pin_verifier_hash) {
    return {
      ok: false,
      status: 400,
      code: 'PIN_NOT_ENABLED',
      message: 'A proteção por PIN não está ativada nesta carteira.',
    };
  }

  if (row.pin_locked_until) {
    const lockMs = new Date(row.pin_locked_until).getTime();
    if (lockMs > Date.now()) {
      const remainingSec = Math.max(1, Math.ceil((lockMs - Date.now()) / 1000));
      const remainingMin = Math.ceil(remainingSec / 60);
      return {
        ok: false,
        status: 423,
        code: 'EMBEDDED_PIN_TEMP_LOCKED',
        message: `Muitas tentativas incorretas de PIN. Aguarde cerca de ${remainingMin} minuto(s) para tentar novamente.`,
      };
    }
  }

  const pinKey = derivePinKey(pin, row.pin_salt);
  const candidateHash = derivePinVerifierHash(row.google_uid, pinKey);
  const candBuf = Buffer.from(candidateHash, 'hex');
  const expBuf = Buffer.from(row.pin_verifier_hash, 'hex');
  const matches = candBuf.length === expBuf.length && crypto.timingSafeEqual(candBuf, expBuf);

  if (!matches) {
    const nextAttempts = row.pin_failed_attempts + 1;
    let lockedUntil: string | null = null;
    if (nextAttempts >= 8) {
      lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    } else if (nextAttempts >= 5) {
      lockedUntil = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    }

    db.prepare(`
      UPDATE embedded_wallets
      SET pin_failed_attempts = ?, pin_locked_until = ?, updated_at = ?
      WHERE google_uid = ?
    `).run(nextAttempts, lockedUntil, new Date().toISOString(), row.google_uid);

    if (lockedUntil) {
      appendAuditLog(
        row.google_uid,
        'EMBEDDED_PIN_LOCKED',
        null,
        { attempts: nextAttempts, lockedUntil },
        'Bloqueio temporário após múltiplas tentativas incorretas de PIN'
      );
      return {
        ok: false,
        status: 423,
        code: 'EMBEDDED_PIN_TEMP_LOCKED',
        message: 'PIN incorreto várias vezes. Proteção bloqueada temporariamente por segurança.',
      };
    }

    return {
      ok: false,
      status: 401,
      code: 'INVALID_PIN',
      message: `PIN incorreto. Lembre-se: não há recuperação de PIN caso seja esquecido (${nextAttempts}/5 tentativas antes da pausa).`,
    };
  }

  if (row.pin_failed_attempts > 0 || row.pin_locked_until) {
    db.prepare(`
      UPDATE embedded_wallets
      SET pin_failed_attempts = 0, pin_locked_until = NULL, updated_at = ?
      WHERE google_uid = ?
    `).run(new Date().toISOString(), row.google_uid);
  }

  const privateKey = decryptPrivateKeyWithAad(
    row.private_key_enc,
    derivePinEnvelopeKey(row.google_uid, pinKey),
    `${row.google_uid}:pin:${row.pin_salt}`
  );
  return { ok: true, privateKey };
}

export function unlockEmbeddedWalletWithPin(params: {
  googleUid: string;
  sessionToken: string;
  pin: string;
}):
  | { ok: true; status: EmbeddedWalletStatus }
  | { ok: false; status: 400 | 401 | 404 | 423; code: string; message: string } {
  const row = getEmbeddedRow(params.googleUid);
  if (!row) {
    return { ok: false, status: 404, code: 'EMBEDDED_WALLET_NOT_FOUND', message: 'Carteira Google não encontrada.' };
  }
  if (row.encryption_mode === 'google_only') {
    return { ok: true, status: getEmbeddedWalletStatus(params.googleUid, params.sessionToken) };
  }

  const dec = verifyPinAndDecrypt(row, params.pin);
  if (!dec.ok) return dec;

  setCachedUnlockedKey(params.sessionToken, params.googleUid, getAddress(row.address), dec.privateKey);
  return { ok: true, status: getEmbeddedWalletStatus(params.googleUid, params.sessionToken) };
}

export function setOrChangeEmbeddedPin(params: {
  googleUid: string;
  actorEmail: string;
  sessionToken?: string | null;
  currentPin?: string;
  newPin: string;
  acknowledgedIrreversible: boolean;
}):
  | { ok: true; status: EmbeddedWalletStatus }
  | { ok: false; status: 400 | 401 | 404 | 423; code: string; message: string } {
  if (!params.acknowledgedIrreversible) {
    return {
      ok: false,
      status: 400,
      code: 'ACK_REQUIRED',
      message: 'Confirme ciência de que o PIN não pode ser recuperado e que a perda impede o acesso aos ativos.',
    };
  }

  const formatErr = validatePinFormat(params.newPin);
  if (formatErr) {
    return { ok: false, status: 400, code: 'INVALID_PIN_FORMAT', message: formatErr };
  }

  const row = getEmbeddedRow(params.googleUid);
  if (!row) {
    return { ok: false, status: 404, code: 'EMBEDDED_WALLET_NOT_FOUND', message: 'Carteira Google não encontrada.' };
  }

  let plainPrivateKey: `0x${string}`;
  const wasPinEnabled = row.encryption_mode === 'google_plus_pin';

  if (wasPinEnabled) {
    if (!params.currentPin) {
      return { ok: false, status: 400, code: 'CURRENT_PIN_REQUIRED', message: 'Informe o PIN atual para alterá-lo.' };
    }
    const dec = verifyPinAndDecrypt(row, params.currentPin);
    if (!dec.ok) return dec;
    plainPrivateKey = dec.privateKey;
  } else {
    plainPrivateKey = decryptPrivateKeyWithAad(
      row.private_key_enc,
      deriveGoogleOnlyKey(params.googleUid),
      params.googleUid
    );
  }

  const newSalt = crypto.randomBytes(16).toString('hex');
  const newPinKey = derivePinKey(params.newPin, newSalt);
  const newVerifier = derivePinVerifierHash(params.googleUid, newPinKey);
  const newEnc = encryptPrivateKeyWithAad(
    plainPrivateKey,
    derivePinEnvelopeKey(params.googleUid, newPinKey),
    `${params.googleUid}:pin:${newSalt}`
  );
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE embedded_wallets
    SET encryption_mode = 'google_plus_pin',
        private_key_enc = ?,
        pin_salt = ?,
        pin_verifier_hash = ?,
        pin_failed_attempts = 0,
        pin_locked_until = NULL,
        updated_at = ?
    WHERE google_uid = ?
  `).run(newEnc, newSalt, newVerifier, now, params.googleUid);

  clearSessionUnlockForUser(params.googleUid);
  if (params.sessionToken) {
    setCachedUnlockedKey(params.sessionToken, params.googleUid, getAddress(row.address), plainPrivateKey);
  }

  appendAuditLog(
    params.actorEmail,
    wasPinEnabled ? 'EMBEDDED_PIN_CHANGED' : 'EMBEDDED_PIN_ENABLED',
    { encryptionMode: row.encryption_mode },
    { encryptionMode: 'google_plus_pin', address: row.address },
    wasPinEnabled ? 'PIN criptográfico alterado pelo usuário' : 'PIN criptográfico opcional ativado pelo usuário'
  );

  return { ok: true, status: getEmbeddedWalletStatus(params.googleUid, params.sessionToken) };
}

export function disableEmbeddedPin(params: {
  googleUid: string;
  actorEmail: string;
  sessionToken?: string | null;
  currentPin: string;
}):
  | { ok: true; status: EmbeddedWalletStatus }
  | { ok: false; status: 400 | 401 | 404 | 423; code: string; message: string } {
  const row = getEmbeddedRow(params.googleUid);
  if (!row) {
    return { ok: false, status: 404, code: 'EMBEDDED_WALLET_NOT_FOUND', message: 'Carteira Google não encontrada.' };
  }
  if (row.encryption_mode !== 'google_plus_pin') {
    return { ok: false, status: 400, code: 'PIN_NOT_ENABLED', message: 'A proteção por PIN já está desativada.' };
  }

  const dec = verifyPinAndDecrypt(row, params.currentPin);
  if (!dec.ok) return dec;

  const newEnc = encryptPrivateKeyWithAad(
    dec.privateKey,
    deriveGoogleOnlyKey(params.googleUid),
    params.googleUid
  );
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE embedded_wallets
    SET encryption_mode = 'google_only',
        private_key_enc = ?,
        pin_salt = NULL,
        pin_verifier_hash = NULL,
        pin_failed_attempts = 0,
        pin_locked_until = NULL,
        updated_at = ?
    WHERE google_uid = ?
  `).run(newEnc, now, params.googleUid);

  clearSessionUnlockForUser(params.googleUid);

  appendAuditLog(
    params.actorEmail,
    'EMBEDDED_PIN_DISABLED',
    { encryptionMode: 'google_plus_pin' },
    { encryptionMode: 'google_only', address: row.address },
    'PIN criptográfico desativado pelo usuário (retorno ao desbloqueio via Google)'
  );

  return { ok: true, status: getEmbeddedWalletStatus(params.googleUid, params.sessionToken) };
}

export function exportEmbeddedPrivateKey(params: {
  googleUid: string;
  actorEmail: string;
  pin?: string;
  confirmedRisk: boolean;
}):
  | { ok: true; address: `0x${string}`; privateKey: `0x${string}`; encryptionMode: EmbeddedEncryptionMode }
  | { ok: false; status: 400 | 401 | 404 | 423; code: string; message: string } {
  if (!params.confirmedRisk) {
    return {
      ok: false,
      status: 400,
      code: 'RISK_CONFIRMATION_REQUIRED',
      message: 'Confirme que entende os riscos antes de revelar a chave privada 0x.',
    };
  }

  const row = getEmbeddedRow(params.googleUid);
  if (!row) {
    return { ok: false, status: 404, code: 'EMBEDDED_WALLET_NOT_FOUND', message: 'Carteira Google não encontrada.' };
  }

  let privateKey: `0x${string}`;
  if (row.encryption_mode === 'google_plus_pin') {
    if (!params.pin) {
      return {
        ok: false,
        status: 400,
        code: 'PIN_REQUIRED',
        message: 'Digite seu PIN de proteção para exportar a chave privada.',
      };
    }
    const dec = verifyPinAndDecrypt(row, params.pin);
    if (!dec.ok) return dec;
    privateKey = dec.privateKey;
  } else {
    privateKey = decryptPrivateKeyWithAad(
      row.private_key_enc,
      deriveGoogleOnlyKey(params.googleUid),
      params.googleUid
    );
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE embedded_wallets SET last_exported_at = ?, updated_at = ? WHERE google_uid = ?').run(
    now,
    now,
    params.googleUid
  );

  appendAuditLog(
    params.actorEmail,
    'EMBEDDED_KEY_EXPORTED',
    null,
    { address: row.address, encryptionMode: row.encryption_mode },
    'Exportação temporária de chave privada 0x autorizada pelo titular'
  );

  return {
    ok: true,
    address: getAddress(row.address),
    privateKey,
    encryptionMode: row.encryption_mode,
  };
}

export function resetForgottenEmbeddedWallet(params: {
  googleUid: string;
  actorEmail: string;
  confirmLossOfOldAddress: boolean;
}):
  | {
      ok: true;
      user: UserRowForEmbedded;
      wallet: {
        address: `0x${string}`;
        providerKind: 'google-embedded';
        providerLabel: string;
        chainId: number;
      };
    }
  | { ok: false; status: 400 | 404; code: string; message: string } {
  if (!params.confirmLossOfOldAddress) {
    return {
      ok: false,
      status: 400,
      code: 'LOSS_ACK_REQUIRED',
      message: 'Confirme que compreende que o endereço antigo sem o PIN ficará inacessível.',
    };
  }

  const existing = getEmbeddedRow(params.googleUid);
  if (!existing) {
    return { ok: false, status: 404, code: 'EMBEDDED_WALLET_NOT_FOUND', message: 'Carteira Google não encontrada.' };
  }

  const now = new Date().toISOString();
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  const newAddress = getAddress(account.address);
  const newUserId = crypto.randomUUID();
  const closingDay = (new Date().getUTCDate() % 25) + 1;
  const encryptedKey = encryptPrivateKeyWithAad(
    privateKey,
    deriveGoogleOnlyKey(params.googleUid),
    params.googleUid
  );

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
      VALUES (?, ?, 'Carteira Google', 'N0', 'ativo', ?, 0, ?)
    `).run(newUserId, newAddress, closingDay, now);

    db.prepare(`
      INSERT INTO wallet_registrations (id, user_id, address, wallet_type, network, proof_signature, verified_at)
      VALUES (?, ?, ?, 'embedded_google', NULL, 'google-embedded-v1', ?)
    `).run(crypto.randomUUID(), newUserId, newAddress, now);

    db.prepare(`
      UPDATE embedded_wallets
      SET user_id = ?,
          address = ?,
          encryption_mode = 'google_only',
          private_key_enc = ?,
          pin_salt = NULL,
          pin_verifier_hash = NULL,
          pin_failed_attempts = 0,
          pin_locked_until = NULL,
          last_exported_at = NULL,
          updated_at = ?
      WHERE google_uid = ?
    `).run(newUserId, newAddress, encryptedKey, now, params.googleUid);

    db.prepare(`
      INSERT INTO google_wallet_links (
        google_uid, user_id, address, provider_kind, provider_label, chain_id, auto_connect, verified_at, updated_at
      )
      VALUES (?, ?, ?, 'google-embedded', 'Carteira Google', 8453, 1, ?, ?)
      ON CONFLICT(google_uid) DO UPDATE SET
        user_id = excluded.user_id,
        address = excluded.address,
        provider_kind = excluded.provider_kind,
        provider_label = excluded.provider_label,
        chain_id = excluded.chain_id,
        auto_connect = 1,
        verified_at = excluded.verified_at,
        updated_at = excluded.updated_at
    `).run(params.googleUid, newUserId, newAddress, now, now);

    appendAuditLog(
      params.actorEmail,
      'EMBEDDED_WALLET_RESET',
      { oldAddress: existing.address },
      { newAddress },
      'Substituição da Carteira Google por esquecimento do PIN com ciência de perda do endereço anterior'
    );
  });

  tx();
  clearSessionUnlockForUser(params.googleUid);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId) as UserRowForEmbedded;
  return {
    ok: true,
    user,
    wallet: {
      address: newAddress,
      providerKind: 'google-embedded',
      providerLabel: 'Carteira Google',
      chainId: 8453,
    },
  };
}

function resolveActivePrivateKey(params: {
  googleUid: string;
  sessionAddress: string;
  sessionToken: string;
}):
  | { ok: true; privateKey: `0x${string}`; address: `0x${string}` }
  | { ok: false; status: 403 | 404 | 423; code: string; message: string } {
  const row = getEmbeddedRow(params.googleUid);
  if (!row) {
    return {
      ok: false,
      status: 404,
      code: 'EMBEDDED_WALLET_NOT_FOUND',
      message: 'Carteira Google integrada não encontrada para esta conta.',
    };
  }

  const embeddedAddr = getAddress(row.address);
  if (embeddedAddr.toLowerCase() !== params.sessionAddress.toLowerCase()) {
    return {
      ok: false,
      status: 403,
      code: 'ACTIVE_WALLET_NOT_EMBEDDED',
      message: 'Sua sessão ativa está usando outra carteira externa. Reconecte a Carteira Google para assinar por ela.',
    };
  }

  if (row.encryption_mode === 'google_plus_pin') {
    const unlocked = getCachedUnlockedKey(params.sessionToken, params.googleUid, embeddedAddr);
    if (!unlocked) {
      return {
        ok: false,
        status: 423,
        code: 'EMBEDDED_PIN_REQUIRED',
        message: 'Esta Carteira Google está protegida por PIN. Digite seu PIN para desbloquear esta sessão.',
      };
    }
    return { ok: true, privateKey: unlocked, address: embeddedAddr };
  }

  const privateKey = decryptPrivateKeyWithAad(
    row.private_key_enc,
    deriveGoogleOnlyKey(params.googleUid),
    params.googleUid
  );
  return { ok: true, privateKey, address: embeddedAddr };
}

export async function signEmbeddedTypedData(params: {
  googleUid: string;
  sessionAddress: string;
  sessionToken: string;
  chainId: number;
  primaryType: 'StepUpAction' | 'MutualLinkAccept';
  message: Record<string, unknown>;
}): Promise<
  | { ok: true; signature: `0x${string}` }
  | { ok: false; status: 400 | 403 | 404 | 423; code: string; message: string }
> {
  const resolved = resolveActivePrivateKey(params);
  if (!resolved.ok) return resolved;

  const account = privateKeyToAccount(resolved.privateKey);
  const domain = {
    name: LASTRO_EIP712_DOMAIN.name,
    version: LASTRO_EIP712_DOMAIN.version,
    chainId: params.chainId,
  };

  if (params.primaryType === 'StepUpAction') {
    const action = String(params.message.action ?? '');
    const target = String(params.message.target ?? '');
    const nonce = String(params.message.nonce ?? '');
    const timestamp = BigInt(String(params.message.timestamp ?? '0'));
    if (!action || !target || !nonce || timestamp <= 0n) {
      return { ok: false, status: 400, code: 'INVALID_TYPED_DATA', message: 'Dados EIP-712 inválidos.' };
    }
    const signature = await account.signTypedData({
      domain,
      types: STEP_UP_TYPES,
      primaryType: 'StepUpAction',
      message: { action, target, nonce, timestamp },
    });
    return { ok: true, signature };
  }

  const inviteId = String(params.message.inviteId ?? '');
  const partyA = getAddress(String(params.message.partyA ?? ''));
  const partyB = getAddress(String(params.message.partyB ?? ''));
  const nonce = String(params.message.nonce ?? '');
  const expiresAt = BigInt(String(params.message.expiresAt ?? '0'));
  if (partyB.toLowerCase() !== resolved.address.toLowerCase()) {
    return {
      ok: false,
      status: 403,
      code: 'ADDRESS_MISMATCH',
      message: 'Endereço de aceite diverge da Carteira Google ativa.',
    };
  }
  const signature = await account.signTypedData({
    domain,
    types: LINK_ACCEPT_TYPES,
    primaryType: 'MutualLinkAccept',
    message: { inviteId, partyA, partyB, nonce, expiresAt },
  });
  return { ok: true, signature };
}

export async function sendEmbeddedErc20Transfer(params: {
  googleUid: string;
  sessionAddress: string;
  sessionToken: string;
  networkKey: NetworkKey;
  tokenSymbol: TokenSymbol;
  to: `0x${string}`;
  amountSmallest: string;
}): Promise<
  | { ok: true; txHash: `0x${string}` }
  | {
      ok: false;
      status: 400 | 403 | 404 | 423 | 502;
      code: string;
      message: string;
      details?: Record<string, unknown>;
    }
> {
  const net = getNetworkConfig(params.networkKey);
  const tok = getTokenConfig(params.networkKey, params.tokenSymbol);
  if (!net || !tok) {
    return { ok: false, status: 400, code: 'UNSUPPORTED_NETWORK_TOKEN', message: 'Par rede/token não suportado.' };
  }

  const resolved = resolveActivePrivateKey(params);
  if (!resolved.ok) return resolved;

  let amountBigInt: bigint;
  try {
    amountBigInt = BigInt(params.amountSmallest);
  } catch {
    return { ok: false, status: 400, code: 'INVALID_AMOUNT', message: 'Quantidade de token inválida.' };
  }
  if (amountBigInt <= 0n) {
    return { ok: false, status: 400, code: 'INVALID_AMOUNT', message: 'Quantidade deve ser maior que zero.' };
  }

  const recipient = getAddress(params.to);
  const account = privateKeyToAccount(resolved.privateKey);
  const envRpcKey = `RPC_${net.key.toUpperCase().replace(/-/g, '_')}_URL`;
  const customRpc = process.env[envRpcKey]?.trim();
  const rpcUrls = customRpc ? [customRpc, ...net.rpcUrls] : net.rpcUrls;

  const chain = defineChain({
    id: net.chainId,
    name: net.name,
    nativeCurrency: {
      name: net.nativeCurrencySymbol,
      symbol: net.nativeCurrencySymbol,
      decimals: 18,
    },
    rpcUrls: {
      default: { http: rpcUrls },
    },
  });

  const data = encodeFunctionData({
    abi: ERC20_ABI,
    functionName: 'transfer',
    args: [recipient, amountBigInt],
  });

  let lastRpcError = '';
  for (const rpcUrl of rpcUrls) {
    try {
      const publicClient = createPublicClient({
        chain,
        transport: http(rpcUrl, { timeout: 8000 }),
      });

      const [tokenBalance, nativeBalance, gasPrice] = await Promise.all([
        publicClient.readContract({
          address: tok.address,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [resolved.address],
        }),
        publicClient.getBalance({ address: resolved.address }),
        publicClient.getGasPrice().catch(() => 1_000_000_000n),
      ]);

      if (tokenBalance < amountBigInt) {
        return {
          ok: false,
          status: 400,
          code: 'INSUFFICIENT_TOKEN_BALANCE',
          message: `Saldo insuficiente de ${params.tokenSymbol} na rede ${net.name} para esta transferência.`,
        };
      }

      const estimatedGas = await publicClient
        .estimateGas({
          account: resolved.address,
          to: tok.address,
          data,
        })
        .catch(() => 75_000n);

      const requiredWei = estimatedGas * gasPrice;
      if (nativeBalance === 0n || nativeBalance < requiredWei) {
        return {
          ok: false,
          status: 400,
          code: 'INSUFFICIENT_GAS',
          message: `Saldo de gás (${net.nativeCurrencySymbol}) insuficiente na rede ${net.name}. Envie uma pequena fração de ${net.nativeCurrencySymbol} para ${resolved.address} antes de transferir.`,
          details: {
            nativeSymbol: net.nativeCurrencySymbol,
            nativeBalanceWei: nativeBalance.toString(),
            requiredNativeWei: requiredWei.toString(),
            address: resolved.address,
          },
        };
      }

      const walletClient = createWalletClient({
        account,
        chain,
        transport: http(rpcUrl, { timeout: 12000 }),
      });

      const txHash = await walletClient.writeContract({
        address: tok.address,
        abi: ERC20_ABI,
        functionName: 'transfer',
        args: [recipient, amountBigInt],
        account,
        chain,
      });

      return { ok: true, txHash };
    } catch (err) {
      lastRpcError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ok: false,
    status: 502,
    code: 'RPC_BROADCAST_FAILED',
    message: `Não foi possível transmitir a transação na rede ${net.name}. ${lastRpcError ? `Detalhe: ${lastRpcError.slice(0, 140)}` : ''}`.trim(),
  };
}
