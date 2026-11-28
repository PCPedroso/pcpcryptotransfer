// Must be imported first in every test module so server/db.ts uses an isolated in-memory database
// and server.ts does not auto-bind port 3000 or start background intervals.
process.env.SQLITE_DB_PATH = ':memory:';
process.env.SKIP_SERVER_BOOTSTRAP = '1';
process.env.SESSION_SECRET = 'test-session-secret-pcp-crypto-transfer-2026';
process.env.ENCRYPTION_KEY = 'test-encryption-key-pcp-crypto-transfer-2026';
delete process.env.ADMIN_PASSCODE;

export {};
