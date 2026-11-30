import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { privateKeyToAccount } from 'viem/accounts';
import { createApiApp } from '../server.ts';
import {
  LASTRO_EIP712_DOMAIN,
  LINK_ACCEPT_TYPES,
  STEP_UP_TYPES,
  getDeterministicSandboxAddresses,
} from '../server/auth.ts';
import { db, initDatabase } from '../server/db.ts';
import type { GoogleAuthRequest } from '../server/firebaseAdmin.ts';

async function apiJson<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  opts: {
    method?: string;
    body?: unknown;
    token?: string;
    adminToken?: string;
    googleUid?: string;
  } = {}
): Promise<{ status: number; data: T; raw: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-test-google-uid': opts.googleUid ?? 'google-user-1',
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.adminToken) headers['X-Admin-Token'] = opts.adminToken;

  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const raw = await res.text();
  let data: T;
  try {
    data = JSON.parse(raw) as T;
  } catch {
    data = raw as unknown as T;
  }
  return { status: res.status, data, raw };
}

async function siweLogin(
  baseUrl: string,
  account: ReturnType<typeof privateKeyToAccount>,
  opts: {
    googleUid?: string;
    isSandbox?: boolean;
    adminToken?: string;
    displayLabel?: string;
    providerKind?: string;
    providerLabel?: string;
    chainId?: number;
  } = {}
) {
  const nonceRes = await apiJson<{ nonce: string; message: string }>(baseUrl, '/api/v1/auth/nonce', {
    method: 'POST',
    googleUid: opts.googleUid,
    body: { address: account.address, chainId: opts.chainId ?? 8453 },
  });
  assert.equal(nonceRes.status, 200);
  const signature = await account.signMessage({ message: nonceRes.data.message });
  return apiJson<{ token: string; user: { id: string; primaryAddress: string; tier: string; isSandbox: boolean } }>(
    baseUrl,
    '/api/v1/auth/verify',
    {
      method: 'POST',
      googleUid: opts.googleUid,
      adminToken: opts.adminToken,
      body: {
        address: account.address,
        message: nonceRes.data.message,
        signature,
        nonce: nonceRes.data.nonce,
        isSandbox: opts.isSandbox,
        displayLabel: opts.displayLabel,
        providerKind: opts.providerKind,
        providerLabel: opts.providerLabel,
        chainId: opts.chainId,
      },
    }
  );
}

describe('server.ts — integração de recursos e eventos HTTP completos', () => {
  let server: http.Server;
  let baseUrl = '';

  const walletAlice = privateKeyToAccount(
    ('0x' + crypto.createHash('sha256').update('e2e-alice-2026').digest('hex')) as `0x${string}`
  );
  const walletBob = privateKeyToAccount(
    ('0x' + crypto.createHash('sha256').update('e2e-bob-2026').digest('hex')) as `0x${string}`
  );
  const sandboxAccountA = privateKeyToAccount(
    ('0x' + crypto.createHash('sha256').update('lastro-testnet-preview-sandbox-account-a-2026').digest('hex')) as `0x${string}`
  );

  before(async () => {
    initDatabase();
    db.prepare(`
      INSERT INTO quotes (id, usd_brl, usdc_usd, usdt_usd, ptax_ref, divergence_pct, sources_json, circuit_breaker_active, created_at)
      VALUES (?, 5.5, 1.0, 1.0, 5.5, 0.05, '[]', 0, ?)
    `).run(crypto.randomUUID(), new Date().toISOString());

    const app = createApiApp({
      disableRateLimit: true,
      googleAuthMiddleware: (req: Request, res: Response, next: NextFunction) => {
        const uid = req.headers['x-test-google-uid'];
        if (uid === 'none') {
          res.status(401).json({ code: 'GOOGLE_AUTH_REQUIRED', message: 'Google login required' });
          return;
        }
        (req as GoogleAuthRequest).googleUser = {
          uid: typeof uid === 'string' && uid ? uid : 'google-user-1',
          email: 'teste@pcpcryptotransfer.app',
          name: 'Usuário Teste',
          picture: '',
        };
        next();
      },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('GET /api/v1/health responde público e rotas protegidas exigem Google + SIWE', async () => {
    const health = await apiJson<{ ok: boolean }>(baseUrl, '/api/v1/health', { googleUid: 'none' });
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const noGoogle = await apiJson(baseUrl, '/api/v1/networks', { googleUid: 'none' });
    assert.equal(noGoogle.status, 401);

    const noSiwe = await apiJson(baseUrl, '/api/v1/me');
    assert.equal(noSiwe.status, 401);
  });

  it('restringe Sandbox Testnet exclusivamente a administradores autenticados', async () => {
    const [addrA, addrB] = getDeterministicSandboxAddresses();

    // 1. Sem admin token: sandbox-init deve retornar 401
    const initDenied = await apiJson(baseUrl, '/api/v1/auth/sandbox-init', {
      method: 'POST',
      body: { addressA: addrA, addressB: addrB },
    });
    assert.equal(initDenied.status, 401);

    // 2. Sem admin token: SIWE verify com endereço sandbox ou isSandbox=true deve retornar 403 ADMIN_ONLY_SANDBOX
    const verifyDenied = await siweLogin(baseUrl, sandboxAccountA, {
      googleUid: 'google-admin-1',
      isSandbox: true,
      displayLabel: 'Maria Silva (Conta A)',
    });
    assert.equal(verifyDenied.status, 403);
    assert.equal((verifyDenied.data as unknown as { code: string }).code, 'ADMIN_ONLY_SANDBOX');

    // 3. Faz claim administrativo e autentica Sandbox com sucesso
    const claimRes = await apiJson<{ adminToken: string }>(baseUrl, '/api/v1/admin/claim', {
      method: 'POST',
      body: { passcode: 'AdminTestPass2026!' },
    });
    assert.equal(claimRes.status, 200);
    const adminToken = claimRes.data.adminToken;

    const initAllowed = await apiJson<{ ok: boolean; userAId: string }>(baseUrl, '/api/v1/auth/sandbox-init', {
      method: 'POST',
      adminToken,
      body: { addressA: addrA, addressB: addrB },
    });
    assert.equal(initAllowed.status, 200);
    assert.equal(initAllowed.data.ok, true);

    const verifyAllowed = await siweLogin(baseUrl, sandboxAccountA, {
      googleUid: 'google-admin-1',
      adminToken,
      isSandbox: true,
      displayLabel: 'Maria Silva (Conta A)',
    });
    assert.equal(verifyAllowed.status, 200);
    assert.equal(verifyAllowed.data.user.isSandbox, true);
  });

  it('executa fluxo completo: contatos, anti-poisoning, sync/restore, vínculo mútuo, cobrança, envio idempotente, denúncia e admin', async () => {
    const loginAlice = await siweLogin(baseUrl, walletAlice, { googleUid: 'google-alice' });
    const loginBob = await siweLogin(baseUrl, walletBob, { googleUid: 'google-bob' });
    assert.equal(loginAlice.status, 200);
    assert.equal(loginBob.status, 200);

    const tokenAlice = loginAlice.data.token;
    const tokenBob = loginBob.data.token;
    const aliceUserId = loginAlice.data.user.id;
    const bobUserId = loginBob.data.user.id;

    // 1. Cadastrar contato com step-up EIP-712 + aviso de address poisoning
    const { getAddress } = await import('viem');
    const checksumTarget = getAddress('0xab1200000000000000000000000000000000cd34');
    const ts = Math.floor(Date.now() / 1000);
    const stepNonce = crypto.randomBytes(8).toString('hex');
    const addContactSigChecksum = await walletAlice.signTypedData({
      domain: { ...LASTRO_EIP712_DOMAIN, chainId: 8453 },
      types: STEP_UP_TYPES,
      primaryType: 'StepUpAction',
      message: {
        action: 'adicionar_contato',
        target: `${checksumTarget}:base`,
        nonce: stepNonce,
        timestamp: BigInt(ts),
      },
    });

    const addContactRes = await apiJson<{ id: string; status: string }>(baseUrl, '/api/v1/contacts', {
      method: 'POST',
      token: tokenAlice,
      googleUid: 'google-alice',
      body: {
        nickname: 'Fornecedor Alfa',
        address: checksumTarget,
        network: 'base',
        stepUp: { chainId: 8453, nonce: stepNonce, timestamp: ts, signature: addContactSigChecksum },
      },
    });
    assert.equal(addContactRes.status, 201);
    assert.equal(addContactRes.data.status, 'em_carencia');

    // Endereço parecido aciona SIMILAR_ADDRESS_WARNING (409)
    const lookalike = getAddress('0xab1299999999999999999999999999999999cd34');
    const similarWarningRes = await apiJson<{ code: string }>(baseUrl, '/api/v1/contacts', {
      method: 'POST',
      token: tokenAlice,
      googleUid: 'google-alice',
      body: {
        nickname: 'Suspeito',
        address: lookalike,
        network: 'base',
        stepUp: { chainId: 8453, nonce: stepNonce, timestamp: ts, signature: addContactSigChecksum },
      },
    });
    assert.equal(similarWarningRes.status, 409);
    assert.equal(similarWarningRes.data.code, 'SIMILAR_ADDRESS_WARNING');

    // 2. Sync/Restore restaura contato e transferência do Firestore idempotentemente
    const restoreRes = await apiJson<{ ok: boolean; restoredContacts: number; restoredTransfers: number }>(
      baseUrl,
      '/api/v1/sync/restore',
      {
        method: 'POST',
        token: tokenAlice,
        googleUid: 'google-alice',
        body: {
          contacts: [
            {
              id: 'restored-contact-1',
              nickname: 'Restaurado Nuvem',
              address: '0x2222222222222222222222222222222222222222',
              network: 'base',
              status: 'ativo',
              graceUntil: new Date(Date.now() - 86400_000).toISOString(),
              createdAt: new Date(Date.now() - 172800_000).toISOString(),
            },
          ],
          transfers: [
            {
              id: 'restored-tr-1',
              contactId: 'restored-contact-1',
              recipientAddress: '0x2222222222222222222222222222222222222222',
              recipientNickname: 'Restaurado Nuvem',
              token: 'USDC',
              network: 'base',
              amountSmallest: '5000000',
              tokenDecimals: 6,
              brlCents: 2750,
              feeBps: 50,
              feeUsdMicros: 50000,
              feeBrlCents: 28,
              txHash: '0xrestoredtxhash123456',
              status: 'confirmado',
              createdAt: new Date(Date.now() - 86400_000).toISOString(),
            },
          ],
        },
      }
    );
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.restoredContacts, 1);
    assert.equal(restoreRes.data.restoredTransfers, 1);

    // 3. Exportação CSV inclui o registro restaurado
    const csvRes = await apiJson<string>(baseUrl, '/api/v1/export/csv', {
      token: tokenAlice,
      googleUid: 'google-alice',
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.raw, /Restaurado Nuvem/);

    // 4. Vínculo mútuo entre Alice e Bob (convite -> consulta -> aceite EIP-712)
    const inviteRes = await apiJson<{ id: string; token: string; expiresAt: string }>(
      baseUrl,
      '/api/v1/links/invites',
      {
        method: 'POST',
        token: tokenAlice,
        googleUid: 'google-alice',
        body: { declaredName: 'Alice Empresa' },
      }
    );
    assert.equal(inviteRes.status, 201);

    const inspectInvite = await apiJson<{
      inviteId: string;
      inviterAddress: string;
      expiresAtUnix: number;
    }>(baseUrl, `/api/v1/links/invites/${inviteRes.data.token}`, {
      token: tokenBob,
      googleUid: 'google-bob',
    });
    assert.equal(inspectInvite.status, 200);

    const linkNonce = crypto.randomBytes(8).toString('hex');
    const acceptSig = await walletBob.signTypedData({
      domain: { ...LASTRO_EIP712_DOMAIN, chainId: 8453 },
      types: LINK_ACCEPT_TYPES,
      primaryType: 'MutualLinkAccept',
      message: {
        inviteId: inspectInvite.data.inviteId,
        partyA: walletAlice.address,
        partyB: walletBob.address,
        nonce: linkNonce,
        expiresAt: BigInt(inspectInvite.data.expiresAtUnix),
      },
    });

    const acceptRes = await apiJson<{ linkId: string; status: string }>(
      baseUrl,
      `/api/v1/links/invites/${inviteRes.data.token}/accept`,
      {
        method: 'POST',
        token: tokenBob,
        googleUid: 'google-bob',
        body: {
          nicknameForInviter: 'Alice Pagamentos',
          network: 'base',
          chainId: 8453,
          nonce: linkNonce,
          signature: acceptSig,
        },
      }
    );
    assert.equal(acceptRes.status, 201);
    assert.equal(acceptRes.data.status, 'ativo');
    const linkId = acceptRes.data.linkId;

    // 5. Cobrança criada por Alice -> pay-intent e tx por Bob + bloqueio de pagamento duplicado
    const createChargeRes = await apiJson<{ charge: { id: string; publicId: string } }>(
      baseUrl,
      '/api/v1/charges',
      {
        method: 'POST',
        token: tokenAlice,
        googleUid: 'google-alice',
        body: {
          linkId,
          valueMode: 'fixed_brl',
          brlCents: 10000, // <= R$ 150 (50% do N0 para vínculo <48h)
          acceptedNetworks: ['base'],
          acceptedTokens: ['USDC'],
          description: 'Serviço mensal de novembro',
        },
      }
    );
    assert.equal(createChargeRes.status, 201);
    const chargeId = createChargeRes.data.charge.id;

    // Marca Bob como sandbox temporariamente para pular eth_call RPC externo no pay-intent
    db.prepare('UPDATE users SET is_sandbox = 1 WHERE id = ?').run(bobUserId);
    const payIntentRes = await apiJson<{ payIntent: { quoteLock: { id: string } } }>(
      baseUrl,
      `/api/v1/charges/${chargeId}/pay-intent`,
      {
        method: 'POST',
        token: tokenBob,
        googleUid: 'google-bob',
        body: { network: 'base', token: 'USDC' },
      }
    );
    assert.equal(payIntentRes.status, 200);
    const chargeLockId = payIntentRes.data.payIntent.quoteLock.id;

    const txChargeRes = await apiJson<{ ok: boolean }>(baseUrl, `/api/v1/charges/${chargeId}/tx`, {
      method: 'POST',
      token: tokenBob,
      googleUid: 'google-bob',
      body: { quoteLockId: chargeLockId, txHash: '0xsandbox_charge_tx_1' },
    });
    assert.equal(txChargeRes.status, 200);

    // Segundo pagamento na mesma cobrança gera alerta 409 DUPLICATE_PAYMENT_ALERT
    const dupChargeTx = await apiJson<{ code: string }>(baseUrl, `/api/v1/charges/${chargeId}/tx`, {
      method: 'POST',
      token: tokenBob,
      googleUid: 'google-bob',
      body: { quoteLockId: chargeLockId, txHash: '0xsandbox_charge_tx_2' },
    });
    assert.equal(dupChargeTx.status, 409);
    assert.equal(dupChargeTx.data.code, 'DUPLICATE_PAYMENT_ALERT');

    // 6. Trava de cotação + Envio idempotente por Alice
    db.prepare('UPDATE users SET is_sandbox = 1 WHERE id = ?').run(aliceUserId);
    const sendLockRes = await apiJson<{ quoteLock: { id: string } }>(baseUrl, '/api/v1/quote-locks', {
      method: 'POST',
      token: tokenAlice,
      googleUid: 'google-alice',
      body: {
        opType: 'send',
        network: 'base',
        token: 'USDC',
        inputMode: 'brl',
        brlCents: 15000,
      },
    });
    assert.equal(sendLockRes.status, 201);
    const sendLockId = sendLockRes.data.quoteLock.id;

    const idempotencyKey = `send-key-${crypto.randomUUID()}`;
    const send1 = await apiJson<{ transfer: { id: string }; idempotentHit?: boolean }>(
      baseUrl,
      '/api/v1/transfers/intent',
      {
        method: 'POST',
        token: tokenAlice,
        googleUid: 'google-alice',
        body: {
          contactId: addContactRes.data.id,
          network: 'base',
          token: 'USDC',
          quoteLockId: sendLockId,
          idempotencyKey,
        },
      }
    );
    assert.equal(send1.status, 201);

    const send2 = await apiJson<{ transfer: { id: string }; idempotentHit?: boolean }>(
      baseUrl,
      '/api/v1/transfers/intent',
      {
        method: 'POST',
        token: tokenAlice,
        googleUid: 'google-alice',
        body: {
          contactId: addContactRes.data.id,
          network: 'base',
          token: 'USDC',
          quoteLockId: sendLockId,
          idempotencyKey,
        },
      }
    );
    assert.equal(send2.status, 200);
    assert.equal(send2.data.idempotentHit, true);
    assert.equal(send2.data.transfer.id, send1.data.transfer.id);

    // 7. Denúncia bloqueia o vínculo mútuo e cria registro
    const reportRes = await apiJson<{ ok: boolean; reportId: string }>(baseUrl, '/api/v1/reports', {
      method: 'POST',
      token: tokenBob,
      googleUid: 'google-bob',
      body: {
        reportedUserId: aliceUserId,
        linkId,
        reason: 'Cobrança indevida em teste automatizado',
        blockLink: true,
      },
    });
    assert.equal(reportRes.status, 201);
    assert.equal(
      (db.prepare('SELECT status FROM links WHERE id = ?').get(linkId) as { status: string }).status,
      'bloqueado'
    );

    // 8. Eventos administrativos: login, kill switch e limite rígido de taxa
    const adminLogin = await apiJson<{ adminToken: string }>(baseUrl, '/api/v1/admin/login', {
      method: 'POST',
      body: { passcode: 'AdminTestPass2026!' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.adminToken;

    const killRes = await apiJson<{ killSwitch: boolean }>(baseUrl, '/api/v1/admin/kill-switch', {
      method: 'POST',
      adminToken,
      body: { active: true, reason: 'Teste de manutenção programada' },
    });
    assert.equal(killRes.status, 200);
    assert.equal(killRes.data.killSwitch, true);

    // Envio novo deve ser bloqueado enquanto kill switch está ativo
    const sendLock2 = await apiJson<{ quoteLock: { id: string } }>(baseUrl, '/api/v1/quote-locks', {
      method: 'POST',
      token: tokenAlice,
      googleUid: 'google-alice',
      body: { opType: 'send', network: 'base', token: 'USDC', inputMode: 'brl', brlCents: 10000 },
    });
    const blockedSend = await apiJson<{ code: string }>(baseUrl, '/api/v1/transfers/intent', {
      method: 'POST',
      token: tokenAlice,
      googleUid: 'google-alice',
      body: {
        contactId: addContactRes.data.id,
        network: 'base',
        token: 'USDC',
        quoteLockId: sendLock2.data.quoteLock.id,
        idempotencyKey: `blocked-${crypto.randomUUID()}`,
      },
    });
    assert.equal(blockedSend.status, 403);
    assert.equal(blockedSend.data.code, 'OPERATION_BLOCKED');

    // Política de taxa acima de 200 bps deve ser rejeitada
    const badFee = await apiJson<{ code: string }>(baseUrl, '/api/v1/admin/policies/fee', {
      method: 'POST',
      adminToken,
      body: {
        opType: 'send',
        network: '*',
        bps: 250,
        floorUsdMicros: 50000,
        capUsdMicros: 5000000,
        reason: 'Tentativa acima do teto',
      },
    });
    assert.equal(badFee.status, 400);
    assert.equal(badFee.data.code, 'INVALID_FEE_POLICY');

    const overview = await apiJson<{ auditLogs: Array<{ action: string }> }>(
      baseUrl,
      '/api/v1/admin/overview',
      { adminToken }
    );
    assert.equal(overview.status, 200);
    assert.ok(overview.data.auditLogs.some((l) => l.action === 'KILL_SWITCH_TOGGLED'));
  });

  it('valida /api/v1/admin/session e restauração /api/v1/me (exigindo admin para conta sandbox)', async () => {
    const adminLogin = await apiJson<{ adminToken: string }>(baseUrl, '/api/v1/admin/login', {
      method: 'POST',
      body: { passcode: 'AdminTestPass2026!' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.adminToken;

    const noAdminSession = await apiJson<{ code: string }>(baseUrl, '/api/v1/admin/session');
    assert.equal(noAdminSession.status, 401);

    const okAdminSession = await apiJson<{ active: boolean }>(baseUrl, '/api/v1/admin/session', {
      adminToken,
    });
    assert.equal(okAdminSession.status, 200);
    assert.equal(okAdminSession.data.active, true);

    // Usuário padrão restaura via /me apenas com SIWE token + Google UID
    const charlie = privateKeyToAccount(
      ('0x' + crypto.createHash('sha256').update('e2e-charlie').digest('hex')) as `0x${string}`
    );
    const charlieLogin = await siweLogin(baseUrl, charlie, {
      googleUid: 'google-charlie',
    });
    assert.equal(charlieLogin.status, 200);
    const charlieMe = await apiJson<{ user: { primaryAddress: string; isSandbox: boolean } }>(
      baseUrl,
      '/api/v1/me',
      { token: charlieLogin.data.token, googleUid: 'google-charlie' }
    );
    assert.equal(charlieMe.status, 200);
    assert.equal(charlieMe.data.user.primaryAddress, charlie.address);
    assert.equal(charlieMe.data.user.isSandbox, false);

    // Usuário sandbox exige também X-Admin-Token para restaurar via /me
    const sandboxAcc = privateKeyToAccount(
      ('0x' +
        crypto
          .createHash('sha256')
          .update('lastro-testnet-preview-sandbox-account-a-2026')
          .digest('hex')) as `0x${string}`
    );
    const sandboxLogin = await siweLogin(baseUrl, sandboxAcc, {
      googleUid: 'google-sandbox-me',
      isSandbox: true,
      adminToken,
      displayLabel: 'Sandbox · Maria (N1)',
    });
    assert.equal(sandboxLogin.status, 200);

    const sandboxMeDenied = await apiJson<{ code: string }>(baseUrl, '/api/v1/me', {
      token: sandboxLogin.data.token,
      googleUid: 'google-sandbox-me',
    });
    assert.equal(sandboxMeDenied.status, 403);
    assert.equal(sandboxMeDenied.data.code, 'ADMIN_ONLY_SANDBOX');

    const sandboxMeOk = await apiJson<{ user: { primaryAddress: string; isSandbox: boolean } }>(
      baseUrl,
      '/api/v1/me',
      {
        token: sandboxLogin.data.token,
        googleUid: 'google-sandbox-me',
        adminToken,
      }
    );
    assert.equal(sandboxMeOk.status, 200);
    assert.equal(sandboxMeOk.data.user.primaryAddress, sandboxAcc.address);
    assert.equal(sandboxMeOk.data.user.isSandbox, true);
  });

  it('persiste e restaura a carteira vinculada após reload/logout+login, respeitando desconexão explícita, desvínculo e restrição Sandbox', async () => {
    const adminLogin = await apiJson<{ adminToken: string }>(baseUrl, '/api/v1/admin/login', {
      method: 'POST',
      body: { passcode: 'AdminTestPass2026!' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.adminToken;

    const persistAcc = privateKeyToAccount(
      ('0x' + crypto.createHash('sha256').update('e2e-persist-wallet').digest('hex')) as `0x${string}`
    );

    // 1. Login inicial via SIWE grava vínculo servidor Google UID <-> Carteira
    const loginRes = await siweLogin(baseUrl, persistAcc, {
      googleUid: 'google-persist-user',
      providerKind: 'rabby',
      providerLabel: 'Rabby Wallet',
      chainId: 42161,
    });
    assert.equal(loginRes.status, 200);

    // 2. Simula reload ou novo login Google (sem token SIWE em sessionStorage): restaura automaticamente
    const restored = await apiJson<{
      linked: boolean;
      autoConnect: boolean;
      restrictedByAdmin: boolean;
      token?: string;
      user?: { primaryAddress: string };
      wallet?: { address: string; providerKind: string; providerLabel: string; chainId: number };
    }>(baseUrl, '/api/v1/auth/restore-linked', {
      method: 'POST',
      googleUid: 'google-persist-user',
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.linked, true);
    assert.equal(restored.data.autoConnect, true);
    assert.equal(restored.data.restrictedByAdmin, false);
    assert.ok(restored.data.token);
    assert.equal(restored.data.user?.primaryAddress, persistAcc.address);
    assert.equal(restored.data.wallet?.providerKind, 'rabby');
    assert.equal(restored.data.wallet?.providerLabel, 'Rabby Wallet');
    assert.equal(restored.data.wallet?.chainId, 42161);

    // O token restaurado funciona imediatamente nas rotas protegidas
    const meRestored = await apiJson<{ user: { primaryAddress: string } }>(baseUrl, '/api/v1/me', {
      token: restored.data.token,
      googleUid: 'google-persist-user',
    });
    assert.equal(meRestored.status, 200);
    assert.equal(meRestored.data.user.primaryAddress, persistAcc.address);

    // 3. Outro Google UID nunca recebe a carteira de outro usuário
    const otherUserRestore = await apiJson<{ linked: boolean; token?: string }>(
      baseUrl,
      '/api/v1/auth/restore-linked',
      {
        method: 'POST',
        googleUid: 'google-other-intruder',
      }
    );
    assert.equal(otherUserRestore.status, 200);
    assert.equal(otherUserRestore.data.linked, false);
    assert.equal(otherUserRestore.data.token, undefined);

    // 4. Desconectar sessão explicitamente pausa auto_connect sem apagar o vínculo
    const disconnectRes = await apiJson<{ ok: boolean }>(
      baseUrl,
      '/api/v1/auth/disconnect-wallet',
      {
        method: 'POST',
        googleUid: 'google-persist-user',
      }
    );
    assert.equal(disconnectRes.status, 200);

    const afterDisconnect = await apiJson<{
      linked: boolean;
      autoConnect: boolean;
      token?: string;
    }>(baseUrl, '/api/v1/auth/restore-linked', {
      method: 'POST',
      googleUid: 'google-persist-user',
    });
    assert.equal(afterDisconnect.status, 200);
    assert.equal(afterDisconnect.data.linked, true);
    assert.equal(afterDisconnect.data.autoConnect, false);
    assert.equal(afterDisconnect.data.token, undefined);

    // 5. Reconectar via SIWE reativa auto_connect = 1
    const relogin = await siweLogin(baseUrl, persistAcc, {
      googleUid: 'google-persist-user',
      providerKind: 'rabby',
      providerLabel: 'Rabby Wallet',
      chainId: 42161,
    });
    assert.equal(relogin.status, 200);

    const afterRelogin = await apiJson<{ linked: boolean; autoConnect: boolean; token?: string }>(
      baseUrl,
      '/api/v1/auth/restore-linked',
      {
        method: 'POST',
        googleUid: 'google-persist-user',
      }
    );
    assert.equal(afterRelogin.status, 200);
    assert.equal(afterRelogin.data.linked, true);
    assert.equal(afterRelogin.data.autoConnect, true);
    assert.ok(afterRelogin.data.token);

    // 6. Desvincular remove o vínculo do servidor definitivamente
    const unlinkRes = await apiJson<{ ok: boolean }>(baseUrl, '/api/v1/auth/linked-wallet', {
      method: 'DELETE',
      googleUid: 'google-persist-user',
    });
    assert.equal(unlinkRes.status, 200);

    const afterUnlink = await apiJson<{ linked: boolean }>(
      baseUrl,
      '/api/v1/auth/restore-linked',
      {
        method: 'POST',
        googleUid: 'google-persist-user',
      }
    );
    assert.equal(afterUnlink.status, 200);
    assert.equal(afterUnlink.data.linked, false);

    // 7. Conta Sandbox vinculada exige X-Admin-Token válido para restaurar token de sessão
    const sandboxDeniedRestore = await apiJson<{
      linked: boolean;
      restrictedByAdmin: boolean;
      token?: string;
    }>(baseUrl, '/api/v1/auth/restore-linked', {
      method: 'POST',
      googleUid: 'google-sandbox-me',
    });
    assert.equal(sandboxDeniedRestore.status, 200);
    assert.equal(sandboxDeniedRestore.data.linked, true);
    assert.equal(sandboxDeniedRestore.data.restrictedByAdmin, true);
    assert.equal(sandboxDeniedRestore.data.token, undefined);

    const sandboxAllowedRestore = await apiJson<{
      linked: boolean;
      restrictedByAdmin: boolean;
      token?: string;
      user?: { isSandbox: boolean };
    }>(baseUrl, '/api/v1/auth/restore-linked', {
      method: 'POST',
      googleUid: 'google-sandbox-me',
      adminToken,
    });
    assert.equal(sandboxAllowedRestore.status, 200);
    assert.equal(sandboxAllowedRestore.data.linked, true);
    assert.equal(sandboxAllowedRestore.data.restrictedByAdmin, false);
    assert.ok(sandboxAllowedRestore.data.token);
    assert.equal(sandboxAllowedRestore.data.user?.isSandbox, true);
  });
});
