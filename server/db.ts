import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { TierLevel } from '../shared/types.ts';

const ENV_DB_PATH = process.env.SQLITE_DB_PATH?.trim();
const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!ENV_DB_PATH && !fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = ENV_DB_PATH || path.join(DATA_DIR, 'lastro.db');
if (ENV_DB_PATH && ENV_DB_PATH !== ':memory:') {
  fs.mkdirSync(path.dirname(path.resolve(ENV_DB_PATH)), { recursive: true });
}
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Chave de criptografia em repouso para campos privados (apelidos e vínculos)
let cachedDbEncKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY?.trim();
  if (raw) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  if (cachedDbEncKey) {
    return cachedDbEncKey;
  }
  try {
    const existing = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get('encryption_aes_key') as { value: string } | undefined;
    if (existing?.value) {
      cachedDbEncKey = Buffer.from(existing.value, 'hex');
      return cachedDbEncKey;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
      'encryption_aes_key',
      generated,
      new Date().toISOString()
    );
    const row = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get('encryption_aes_key') as { value: string } | undefined;
    cachedDbEncKey = Buffer.from(row?.value ?? generated, 'hex');
    return cachedDbEncKey;
  } catch {
    cachedDbEncKey = crypto.randomBytes(32);
    return cachedDbEncKey;
  }
}

export function getServerEncryptionKey(): Buffer {
  return getEncryptionKey();
}

export function encryptSensitive(plainText: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(cipherText: string): string {
  try {
    const parts = cipherText.split(':');
    if (parts.length !== 3) return cipherText;
    const [ivHex, tagHex, dataHex] = parts;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '[Dado protegido por outra chave de sessão]';
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      primary_address TEXT NOT NULL UNIQUE,
      display_label TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'N0',
      status TEXT NOT NULL DEFAULT 'ativo',
      freeze_reason TEXT,
      closing_day INTEGER NOT NULL,
      promotion_locked_until TEXT,
      is_sandbox INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_registrations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      address TEXT NOT NULL,
      wallet_type TEXT NOT NULL,
      network TEXT,
      proof_signature TEXT NOT NULL,
      verified_at TEXT NOT NULL,
      UNIQUE(user_id, address, wallet_type, network)
    );

    CREATE TABLE IF NOT EXISTS google_wallet_links (
      google_uid TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      address TEXT NOT NULL,
      provider_kind TEXT NOT NULL,
      provider_label TEXT NOT NULL,
      chain_id INTEGER NOT NULL DEFAULT 8453,
      auto_connect INTEGER NOT NULL DEFAULT 1,
      verified_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS embedded_wallets (
      google_uid TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      address TEXT NOT NULL,
      encryption_mode TEXT NOT NULL DEFAULT 'google_only',
      private_key_enc TEXT NOT NULL,
      pin_salt TEXT,
      pin_verifier_hash TEXT,
      pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
      pin_locked_until TEXT,
      last_exported_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS siwe_nonces (
      nonce TEXT PRIMARY KEY,
      address TEXT,
      expires_at TEXT NOT NULL,
      used_at TEXT
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id),
      nickname_enc TEXT NOT NULL,
      address TEXT NOT NULL,
      network TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'em_carencia',
      grace_until TEXT NOT NULL,
      link_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(owner_user_id, address, network)
    );

    CREATE TABLE IF NOT EXISTS link_invites (
      id TEXT PRIMARY KEY,
      inviter_user_id TEXT NOT NULL REFERENCES users(id),
      inviter_declared_name_enc TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS links (
      id TEXT PRIMARY KEY,
      user_a_id TEXT NOT NULL REFERENCES users(id),
      user_b_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'ativo',
      accepted_at TEXT NOT NULL,
      revoked_at TEXT,
      eip712_signature TEXT NOT NULL,
      reduced_limit_until TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_a_id, user_b_id)
    );

    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      usd_brl REAL NOT NULL,
      usdc_usd REAL NOT NULL,
      usdt_usd REAL NOT NULL,
      ptax_ref REAL,
      divergence_pct REAL NOT NULL,
      sources_json TEXT NOT NULL,
      circuit_breaker_active INTEGER NOT NULL DEFAULT 0,
      circuit_breaker_reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quote_locks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      quote_id TEXT NOT NULL REFERENCES quotes(id),
      token TEXT NOT NULL,
      network TEXT NOT NULL,
      brl_cents INTEGER NOT NULL,
      token_amount_smallest TEXT NOT NULL,
      token_decimals INTEGER NOT NULL,
      rate_brl_per_token REAL NOT NULL,
      fee_bps INTEGER NOT NULL,
      fee_usd_micros INTEGER NOT NULL,
      fee_brl_cents INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transfers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      contact_id TEXT NOT NULL REFERENCES contacts(id),
      recipient_address TEXT NOT NULL,
      token TEXT NOT NULL,
      network TEXT NOT NULL,
      amount_smallest TEXT NOT NULL,
      token_decimals INTEGER NOT NULL,
      brl_cents INTEGER NOT NULL,
      quote_lock_id TEXT NOT NULL REFERENCES quote_locks(id),
      fee_bps INTEGER NOT NULL,
      fee_usd_micros INTEGER NOT NULL,
      fee_brl_cents INTEGER NOT NULL,
      tx_hash TEXT,
      confirmations INTEGER NOT NULL DEFAULT 0,
      required_confirmations INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pendente',
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      confirmed_at TEXT,
      UNIQUE(user_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS charges (
      id TEXT PRIMARY KEY,
      public_id TEXT NOT NULL UNIQUE,
      collector_user_id TEXT NOT NULL REFERENCES users(id),
      payer_user_id TEXT NOT NULL REFERENCES users(id),
      link_id TEXT NOT NULL REFERENCES links(id),
      value_mode TEXT NOT NULL,
      brl_cents INTEGER,
      token_amount_smallest TEXT,
      token_decimals INTEGER,
      fixed_token TEXT,
      accepted_networks_json TEXT NOT NULL,
      accepted_tokens_json TEXT NOT NULL,
      description_sanitized TEXT NOT NULL,
      internal_ref TEXT,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pendente',
      chosen_network TEXT,
      chosen_token TEXT,
      quote_lock_id TEXT,
      paid_brl_cents INTEGER,
      paid_amount_smallest TEXT,
      paid_token_decimals INTEGER,
      fee_bps INTEGER,
      fee_usd_micros INTEGER,
      fee_brl_cents INTEGER,
      tx_hash TEXT,
      confirmations INTEGER NOT NULL DEFAULT 0,
      required_confirmations INTEGER NOT NULL DEFAULT 0,
      paid_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      due_at TEXT NOT NULL,
      total_usd_micros INTEGER NOT NULL DEFAULT 0,
      total_brl_cents INTEGER NOT NULL DEFAULT 0,
      paid_usd_micros INTEGER NOT NULL DEFAULT 0,
      paid_brl_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'aberta',
      closed_at TEXT,
      paid_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fee_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      op_type TEXT NOT NULL,
      op_id TEXT NOT NULL,
      base_brl_cents INTEGER NOT NULL,
      bps INTEGER NOT NULL,
      fee_usd_micros INTEGER NOT NULL,
      rate_usd_brl REAL NOT NULL,
      fee_brl_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'aberta',
      invoice_id TEXT REFERENCES invoices(id),
      reason TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(op_type, op_id)
    );

    CREATE TABLE IF NOT EXISTS invoice_payments (
      id TEXT PRIMARY KEY,
      invoice_id TEXT REFERENCES invoices(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      tx_hash TEXT NOT NULL,
      network TEXT NOT NULL,
      token TEXT NOT NULL,
      sender_address TEXT NOT NULL,
      amount_smallest TEXT NOT NULL,
      token_decimals INTEGER NOT NULL,
      usd_micros INTEGER NOT NULL,
      brl_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'confirmado',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS limit_policies (
      id TEXT PRIMARY KEY,
      tier TEXT NOT NULL,
      family TEXT NOT NULL,
      per_op_brl_cents INTEGER NOT NULL,
      h24_brl_cents INTEGER NOT NULL,
      d30_brl_cents INTEGER NOT NULL,
      version INTEGER NOT NULL,
      effective_from TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      reason TEXT NOT NULL,
      UNIQUE(tier, family, version)
    );

    CREATE TABLE IF NOT EXISTS fee_policies (
      id TEXT PRIMARY KEY,
      op_type TEXT NOT NULL,
      network TEXT NOT NULL,
      bps INTEGER NOT NULL,
      floor_usd_micros INTEGER NOT NULL,
      cap_usd_micros INTEGER NOT NULL,
      version INTEGER NOT NULL,
      effective_from TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      reason TEXT NOT NULL,
      UNIQUE(op_type, network, version)
    );

    CREATE TABLE IF NOT EXISTS risk_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      rule_code TEXT NOT NULL,
      severity TEXT NOT NULL,
      details_json TEXT NOT NULL,
      decision TEXT NOT NULL DEFAULT 'pendente_analise',
      decided_by TEXT,
      decided_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_user_id TEXT NOT NULL REFERENCES users(id),
      reported_user_id TEXT NOT NULL REFERENCES users(id),
      link_id TEXT REFERENCES links(id),
      charge_id TEXT REFERENCES charges(id),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'aberto',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      read_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      email TEXT PRIMARY KEY,
      added_by TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transfers_user_date ON transfers(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_charges_collector_date ON charges(collector_user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_charges_payer_date ON charges(payer_user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_fee_entries_user_status ON fee_entries(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
  `);

  seedDefaultPolicies();
}

function seedDefaultPolicies(): void {
  const now = new Date().toISOString();

  const killSwitch = db
    .prepare('SELECT key FROM system_settings WHERE key = ?')
    .get('kill_switch');
  if (!killSwitch) {
    db.prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
      'kill_switch',
      'off',
      now
    );
  }

  const limitCount = db.prepare('SELECT COUNT(*) as c FROM limit_policies').get() as { c: number };
  if (limitCount.c === 0) {
    const defaults: Array<{
      tier: TierLevel;
      perOp: number;
      h24: number;
      d30: number;
    }> = [
      { tier: 'N0', perOp: 30000, h24: 50000, d30: 200000 },
      { tier: 'N1', perOp: 100000, h24: 250000, d30: 1000000 },
      { tier: 'N2', perOp: 500000, h24: 1000000, d30: 4000000 },
      { tier: 'N3', perOp: 2000000, h24: 3000000, d30: 15000000 },
      { tier: 'N4', perOp: 5000000, h24: 10000000, d30: 50000000 },
    ];

    const insertLimit = db.prepare(`
      INSERT INTO limit_policies (id, tier, family, per_op_brl_cents, h24_brl_cents, d30_brl_cents, version, effective_from, updated_by, reason)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'sistema', 'Política inicial MVP')
    `);

    for (const d of defaults) {
      insertLimit.run(crypto.randomUUID(), d.tier, 'send', d.perOp, d.h24, d.d30, now);
      insertLimit.run(crypto.randomUUID(), d.tier, 'charge', d.perOp, d.h24, d.d30, now);
    }
  }

  const feeCount = db.prepare('SELECT COUNT(*) as c FROM fee_policies').get() as { c: number };
  if (feeCount.c === 0) {
    const insertFee = db.prepare(`
      INSERT INTO fee_policies (id, op_type, network, bps, floor_usd_micros, cap_usd_micros, version, effective_from, updated_by, reason)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'sistema', 'Parâmetros iniciais MVP')
    `);
    insertFee.run(crypto.randomUUID(), 'send', '*', 50, 50000, 5000000, now); // 0.50% | US$ 0.05 | US$ 5.00
    insertFee.run(crypto.randomUUID(), 'charge', '*', 100, 50000, 10000000, now); // 1.00% | US$ 0.05 | US$ 10.00
  }

  const adminCount = db.prepare('SELECT COUNT(*) as c FROM admin_users').get() as { c: number };
  if (adminCount.c === 0) {
    const insertAdmin = db.prepare(`
      INSERT OR IGNORE INTO admin_users (email, added_by, note, created_at)
      VALUES (?, 'system_bootstrap', 'Administrador inicial autorizado', ?)
    `);
    insertAdmin.run('pcpcryptotransfer@gmail.com', now);
    insertAdmin.run('pclpedroso@gmail.com', now);
    insertAdmin.run('nexus.suite.core@gmail.com', now);
    db.prepare('INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
      'seeded_admin_nexus_suite_core_v1',
      '1',
      now
    );
  } else {
    const nexusSeeded = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get('seeded_admin_nexus_suite_core_v1') as { value: string } | undefined;
    if (!nexusSeeded) {
      db.prepare(`
        INSERT OR IGNORE INTO admin_users (email, added_by, note, created_at)
        VALUES (?, 'system_bootstrap', 'Administrador inicial autorizado', ?)
      `).run('nexus.suite.core@gmail.com', now);
      db.prepare('INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
        'seeded_admin_nexus_suite_core_v1',
        '1',
        now
      );
    }
  }
}

export function appendAuditLog(
  actor: string,
  action: string,
  beforeObj: unknown,
  afterObj: unknown,
  reason: string
): void {
  db.prepare(`
    INSERT INTO audit_logs (id, actor, action, before_json, after_json, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    actor,
    action,
    beforeObj !== undefined ? JSON.stringify(beforeObj) : null,
    afterObj !== undefined ? JSON.stringify(afterObj) : null,
    reason,
    new Date().toISOString()
  );
}
