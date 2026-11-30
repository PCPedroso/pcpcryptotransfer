import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { before, describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { privateKeyToAccount } from 'viem/accounts';
import {
  LASTRO_EIP712_DOMAIN,
  LINK_ACCEPT_TYPES,
  STEP_UP_TYPES,
  buildSiweMessage,
  claimAdminPasscode,
  createSiweNonce,
  getAdminAuthStatus,
  getDeterministicSandboxAddresses,
  requireAdmin,
  requireAuth,
  signAdminToken,
  signSessionToken,
  verifyAdminPasscode,
  verifyAdminRequest,
  verifyLinkAcceptSignature,
  verifySessionToken,
  verifySiweLogin,
  verifyStepUpTypedSignature,
  type AuthenticatedRequest,
} from '../server/auth.ts';
import { db, initDatabase } from '../server/db.ts';
import { requireGoogleAuth, resolveServerFirebaseProjectId } from '../server/firebaseAdmin.ts';

function makeMockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('server/auth & firebaseAdmin — SIWE, EIP-712, sessões, Google e Admin', () => {
  const accountA = privateKeyToAccount(
    ('0x' + crypto.createHash('sha256').update('test-account-a').digest('hex')) as `0x${string}`
  );
  const accountB = privateKeyToAccount(
    ('0x' + crypto.createHash('sha256').update('test-account-b').digest('hex')) as `0x${string}`
  );

  before(() => {
    initDatabase();
  });

  it('assina e verifica token de sessão vinculado ao googleUid, rejeitando adulterações', () => {
    const token = signSessionToken('user-1', accountA.address, 'google-uid-123');
    const payload = verifySessionToken(token);
    assert.ok(payload);
    assert.equal(payload.userId, 'user-1');
    assert.equal(payload.address, accountA.address);
    assert.equal(payload.googleUid, 'google-uid-123');

    const tampered = `${token.slice(0, -4)}xxxx`;
    assert.equal(verifySessionToken(tampered), null);
    assert.equal(verifySessionToken('invalid'), null);
  });

  it('requireAuth exige Google user + Bearer token correspondente ao mesmo googleUid', () => {
    const token = signSessionToken('user-1', accountA.address, 'google-uid-123');

    // Sem googleUser
    const res1 = makeMockRes();
    let nextCalled = false;
    requireAuth(
      { headers: { authorization: `Bearer ${token}` } } as unknown as AuthenticatedRequest,
      res1 as unknown as Response,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(res1.statusCode, 401);

    // Google UID divergente do token SIWE
    const res2 = makeMockRes();
    requireAuth(
      {
        headers: { authorization: `Bearer ${token}` },
        googleUser: { uid: 'other-google-uid', email: 'a@b.com', name: 'A', picture: '' },
      } as unknown as AuthenticatedRequest,
      res2 as unknown as Response,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(res2.statusCode, 401);

    // Correspondência válida
    const req3 = {
      headers: { authorization: `Bearer ${token}` },
      googleUser: { uid: 'google-uid-123', email: 'a@b.com', name: 'A', picture: '' },
    } as unknown as AuthenticatedRequest;
    const res3 = makeMockRes();
    requireAuth(req3, res3 as unknown as Response, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(req3.auth?.userId, 'user-1');
  });

  it('valida login SIWE com assinatura real e impede replay de nonce', async () => {
    const { nonce, expiresAt } = createSiweNonce(accountA.address);
    const issuedAt = new Date().toISOString();
    const message = buildSiweMessage({
      domain: 'pcpcryptotransfer.ai.studio',
      address: accountA.address,
      chainId: 8453,
      nonce,
      issuedAt,
      expirationTime: expiresAt,
    });
    const signature = await accountA.signMessage({ message });

    const first = await verifySiweLogin({
      address: accountA.address,
      message,
      signature,
      nonce,
    });
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.equal(first.checksumAddress, accountA.address);
    }

    // Reutilização do mesmo nonce deve falhar (proteção replay)
    const replay = await verifySiweLogin({
      address: accountA.address,
      message,
      signature,
      nonce,
    });
    assert.equal(replay.ok, false);
    if (!replay.ok) {
      assert.match(replay.error, /utilizado/i);
    }
  });

  it('rejeita SIWE com nonce expirado ou assinatura de outra carteira', async () => {
    const expiredNonce = crypto.randomBytes(16).toString('hex');
    const past = new Date(Date.now() - 60_000).toISOString();
    db.prepare('INSERT INTO siwe_nonces (nonce, address, expires_at) VALUES (?, ?, ?)').run(
      expiredNonce,
      accountA.address,
      past
    );

    const msgExpired = buildSiweMessage({
      domain: 'pcpcryptotransfer.ai.studio',
      address: accountA.address,
      chainId: 8453,
      nonce: expiredNonce,
      issuedAt: past,
      expirationTime: past,
    });
    const sigExpired = await accountA.signMessage({ message: msgExpired });
    const resExpired = await verifySiweLogin({
      address: accountA.address,
      message: msgExpired,
      signature: sigExpired,
      nonce: expiredNonce,
    });
    assert.equal(resExpired.ok, false);

    // Assinatura feita por accountB para endereço accountA
    const { nonce, expiresAt } = createSiweNonce(accountA.address);
    const msg = buildSiweMessage({
      domain: 'pcpcryptotransfer.ai.studio',
      address: accountA.address,
      chainId: 8453,
      nonce,
      issuedAt: new Date().toISOString(),
      expirationTime: expiresAt,
    });
    const wrongSig = await accountB.signMessage({ message: msg });
    const resWrong = await verifySiweLogin({
      address: accountA.address,
      message: msg,
      signature: wrongSig,
      nonce,
    });
    assert.equal(resWrong.ok, false);
  });

  it('valida assinaturas EIP-712 de step-up e aceite de vínculo mútuo', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const stepNonce = crypto.randomBytes(8).toString('hex');
    const stepSig = await accountA.signTypedData({
      domain: { ...LASTRO_EIP712_DOMAIN, chainId: 8453 },
      types: STEP_UP_TYPES,
      primaryType: 'StepUpAction',
      message: {
        action: 'adicionar_contato',
        target: `${accountB.address}:base`,
        nonce: stepNonce,
        timestamp: BigInt(nowSec),
      },
    });

    assert.equal(
      await verifyStepUpTypedSignature({
        address: accountA.address,
        chainId: 8453,
        action: 'adicionar_contato',
        target: `${accountB.address}:base`,
        nonce: stepNonce,
        timestamp: nowSec,
        signature: stepSig,
      }),
      true
    );

    // Timestamp expirado (> 5 minutos)
    assert.equal(
      await verifyStepUpTypedSignature({
        address: accountA.address,
        chainId: 8453,
        action: 'adicionar_contato',
        target: `${accountB.address}:base`,
        nonce: stepNonce,
        timestamp: nowSec - 600,
        signature: stepSig,
      }),
      false
    );

    // Aceite de vínculo mútuo EIP-712 por partyB
    const inviteId = crypto.randomUUID();
    const linkNonce = crypto.randomBytes(8).toString('hex');
    const expiresAtUnix = nowSec + 3600;
    const linkSig = await accountB.signTypedData({
      domain: { ...LASTRO_EIP712_DOMAIN, chainId: 8453 },
      types: LINK_ACCEPT_TYPES,
      primaryType: 'MutualLinkAccept',
      message: {
        inviteId,
        partyA: accountA.address,
        partyB: accountB.address,
        nonce: linkNonce,
        expiresAt: BigInt(expiresAtUnix),
      },
    });

    assert.equal(
      await verifyLinkAcceptSignature({
        partyA: accountA.address,
        partyB: accountB.address,
        chainId: 8453,
        inviteId,
        nonce: linkNonce,
        expiresAtUnix,
        signature: linkSig,
      }),
      true
    );
  });

  it('gerencia reivindicação, login e validação de token administrativo (incluindo endereços sandbox)', () => {
    assert.equal(getAdminAuthStatus().configured, false);

    // Senha curta é recusada
    const shortRes = claimAdminPasscode('1234567');
    assert.equal(shortRes.ok, false);

    // Primeira reivindicação válida funciona; segunda é recusada
    const claimOk = claimAdminPasscode('AdminSeguro2026!');
    assert.equal(claimOk.ok, true);
    assert.equal(getAdminAuthStatus().source, 'claimed');
    assert.equal(claimAdminPasscode('OutraSenha2026!').ok, false);

    assert.equal(verifyAdminPasscode('AdminSeguro2026!'), true);
    assert.equal(verifyAdminPasscode('SenhaErrada'), false);

    const adminToken = signAdminToken();
    assert.equal(verifyAdminRequest({ headers: { 'x-admin-token': adminToken } } as unknown as Request).ok, true);
    assert.equal(verifyAdminRequest({ headers: {} } as unknown as Request).ok, false);

    const res401 = makeMockRes();
    let adminPassed = false;
    requireAdmin({ headers: {} } as unknown as Request, res401 as unknown as Response, () => {
      adminPassed = true;
    });
    assert.equal(adminPassed, false);
    assert.equal(res401.statusCode, 401);

    const [addrA, addrB] = getDeterministicSandboxAddresses();
    assert.match(addrA, /^0x[0-9a-f]{40}$/);
    assert.match(addrB, /^0x[0-9a-f]{40}$/);
    assert.notEqual(addrA, addrB);
  });

  it('requireGoogleAuth bloqueia requisições sem token Firebase ou com token inválido', async () => {
    const resMissing = makeMockRes();
    let called = false;
    await requireGoogleAuth(
      { headers: {} } as never,
      resMissing as unknown as Response,
      () => {
        called = true;
      }
    );
    assert.equal(called, false);
    assert.equal(resMissing.statusCode, 401);
    assert.equal((resMissing.body as { code: string }).code, 'GOOGLE_AUTH_REQUIRED');

    const resInvalid = makeMockRes();
    await requireGoogleAuth(
      { headers: { 'x-firebase-token': 'token-invalido-123' } } as never,
      resInvalid as unknown as Response,
      () => {
        called = true;
      }
    );
    assert.equal(called, false);
    assert.equal(resInvalid.statusCode, 401);
    assert.equal((resInvalid.body as { code: string }).code, 'GOOGLE_AUTH_INVALID');
  });

  it('resolveServerFirebaseProjectId prioriza VITE_FIREBASE_PROJECT_ID e usa fallback do arquivo', () => {
    assert.equal(
      resolveServerFirebaseProjectId(
        { VITE_FIREBASE_PROJECT_ID: 'vite-proj' },
        { projectId: 'file-proj' }
      ),
      'vite-proj'
    );
    assert.equal(
      resolveServerFirebaseProjectId({}, { projectId: 'file-proj' }),
      'file-proj'
    );
    assert.equal(
      resolveServerFirebaseProjectId({}, { projectId: 'remixed-project-id' }),
      null
    );
  });
});
