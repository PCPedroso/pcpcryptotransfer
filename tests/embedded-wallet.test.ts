import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { verifyTypedData } from 'viem';
import { LASTRO_EIP712_DOMAIN, STEP_UP_TYPES } from '../server/auth.ts';
import { db, initDatabase } from '../server/db.ts';
import {
  clearSessionUnlockByToken,
  disableEmbeddedPin,
  exportEmbeddedPrivateKey,
  getEmbeddedWalletStatus,
  provisionOrActivateEmbeddedWallet,
  resetForgottenEmbeddedWallet,
  setOrChangeEmbeddedPin,
  signEmbeddedTypedData,
  unlockEmbeddedWalletWithPin,
} from '../server/embeddedWallet.ts';

describe('server/embeddedWallet — ciclo completo, PIN criptográfico opcional e exportação', () => {
  before(() => {
    initDatabase();
  });

  it('provisiona carteira EVM embutida no modo google_only, permite assinar EIP-712 e preserva idempotência', async () => {
    const uid = 'uid-emb-test-1';
    const email = 'user1@gmail.com';

    const first = provisionOrActivateEmbeddedWallet({ googleUid: uid, email });
    assert.equal(first.created, true);
    assert.match(first.wallet.address, /^0x[a-fA-F0-9]{40}$/);
    assert.equal(first.wallet.providerKind, 'google-embedded');

    const second = provisionOrActivateEmbeddedWallet({ googleUid: uid, email });
    assert.equal(second.created, false);
    assert.equal(second.wallet.address, first.wallet.address);

    const status = getEmbeddedWalletStatus(uid, 'sess-token-1');
    assert.equal(status.exists, true);
    assert.equal(status.encryptionMode, 'google_only');
    assert.equal(status.hasPin, false);
    assert.equal(status.pinUnlocked, true);

    const ts = Math.floor(Date.now() / 1000);
    const sigRes = await signEmbeddedTypedData({
      googleUid: uid,
      sessionAddress: first.wallet.address,
      sessionToken: 'sess-token-1',
      chainId: 8453,
      primaryType: 'StepUpAction',
      message: {
        action: 'adicionar_contato',
        target: `${first.wallet.address}:base`,
        nonce: 'nonce-1234',
        timestamp: ts,
      },
    });
    assert.equal(sigRes.ok, true);
    if (sigRes.ok) {
      const verified = await verifyTypedData({
        address: first.wallet.address,
        domain: { ...LASTRO_EIP712_DOMAIN, chainId: 8453 },
        types: STEP_UP_TYPES,
        primaryType: 'StepUpAction',
        message: {
          action: 'adicionar_contato',
          target: `${first.wallet.address}:base`,
          nonce: 'nonce-1234',
          timestamp: BigInt(ts),
        },
        signature: sigRes.signature,
      });
      assert.equal(verified, true);
    }
  });

  it('ativa PIN opcional com ciência obrigatória, bloqueia assinatura sem unlock, desbloqueia na sessão e exporta chave 0x', async () => {
    const uid = 'uid-emb-pin-2';
    const email = 'user2@gmail.com';
    const tokenA = 'sess-pin-a';
    const tokenB = 'sess-pin-b';

    const prov = provisionOrActivateEmbeddedWallet({ googleUid: uid, email });

    // Sem marcar ciência explícita deve recusar
    const rejectedNoAck = setOrChangeEmbeddedPin({
      googleUid: uid,
      actorEmail: email,
      sessionToken: tokenA,
      newPin: 'segredo-2026',
      acknowledgedIrreversible: false,
    });
    assert.equal(rejectedNoAck.ok, false);
    if (!rejectedNoAck.ok) assert.equal(rejectedNoAck.code, 'ACK_REQUIRED');

    // Ativando PIN com ciência explícita
    const enabled = setOrChangeEmbeddedPin({
      googleUid: uid,
      actorEmail: email,
      sessionToken: tokenA,
      newPin: 'segredo-2026',
      acknowledgedIrreversible: true,
    });
    assert.equal(enabled.ok, true);
    if (enabled.ok) {
      assert.equal(enabled.status.encryptionMode, 'google_plus_pin');
      assert.equal(enabled.status.hasPin, true);
      assert.equal(enabled.status.pinUnlocked, true);
    }

    // Nova sessão sem unlock deve exigir PIN (423)
    const statusB = getEmbeddedWalletStatus(uid, tokenB);
    assert.equal(statusB.hasPin, true);
    assert.equal(statusB.pinUnlocked, false);

    const blockedSign = await signEmbeddedTypedData({
      googleUid: uid,
      sessionAddress: prov.wallet.address,
      sessionToken: tokenB,
      chainId: 8453,
      primaryType: 'StepUpAction',
      message: { action: 'teste', target: 'x', nonce: 'n1', timestamp: 123456 },
    });
    assert.equal(blockedSign.ok, false);
    if (!blockedSign.ok) assert.equal(blockedSign.code, 'EMBEDDED_PIN_REQUIRED');

    // PIN errado não desbloqueia
    const badUnlock = unlockEmbeddedWalletWithPin({
      googleUid: uid,
      sessionToken: tokenB,
      pin: 'errado-999',
    });
    assert.equal(badUnlock.ok, false);
    if (!badUnlock.ok) assert.equal(badUnlock.code, 'INVALID_PIN');

    // PIN correto desbloqueia sessão B e permite assinar
    const goodUnlock = unlockEmbeddedWalletWithPin({
      googleUid: uid,
      sessionToken: tokenB,
      pin: 'segredo-2026',
    });
    assert.equal(goodUnlock.ok, true);
    if (goodUnlock.ok) assert.equal(goodUnlock.status.pinUnlocked, true);

    const okSign = await signEmbeddedTypedData({
      googleUid: uid,
      sessionAddress: prov.wallet.address,
      sessionToken: tokenB,
      chainId: 8453,
      primaryType: 'StepUpAction',
      message: { action: 'teste', target: 'x', nonce: 'n2', timestamp: 123456 },
    });
    assert.equal(okSign.ok, true);

    // Exportação requer confirmação de risco e PIN correto
    const exportNoPin = exportEmbeddedPrivateKey({
      googleUid: uid,
      actorEmail: email,
      confirmedRisk: true,
    });
    assert.equal(exportNoPin.ok, false);
    if (!exportNoPin.ok) assert.equal(exportNoPin.code, 'PIN_REQUIRED');

    const exportOk = exportEmbeddedPrivateKey({
      googleUid: uid,
      actorEmail: email,
      pin: 'segredo-2026',
      confirmedRisk: true,
    });
    assert.equal(exportOk.ok, true);
    if (exportOk.ok) {
      assert.match(exportOk.privateKey, /^0x[0-9a-fA-F]{64}$/);
      assert.equal(exportOk.address, prov.wallet.address);
    }

    // Limpeza de cache no logout
    clearSessionUnlockByToken(tokenB);
    assert.equal(getEmbeddedWalletStatus(uid, tokenB).pinUnlocked, false);

    // Remover PIN volta ao modo google_only
    const disabled = disableEmbeddedPin({
      googleUid: uid,
      actorEmail: email,
      sessionToken: tokenB,
      currentPin: 'segredo-2026',
    });
    assert.equal(disabled.ok, true);
    if (disabled.ok) {
      assert.equal(disabled.status.encryptionMode, 'google_only');
      assert.equal(disabled.status.hasPin, false);
    }
  });

  it('aplica bloqueio temporário progressivo após 5 tentativas de PIN incorretas e permite substituição explícita em esquecimento', () => {
    const uid = 'uid-emb-lock-3';
    const email = 'user3@gmail.com';
    const prov = provisionOrActivateEmbeddedWallet({ googleUid: uid, email });

    setOrChangeEmbeddedPin({
      googleUid: uid,
      actorEmail: email,
      newPin: 'meu-pin-seguro',
      acknowledgedIrreversible: true,
    });

    for (let i = 1; i <= 4; i++) {
      const attempt = unlockEmbeddedWalletWithPin({
        googleUid: uid,
        sessionToken: 'sess-lock',
        pin: `errado-${i}`,
      });
      assert.equal(attempt.ok, false);
      if (!attempt.ok) assert.equal(attempt.code, 'INVALID_PIN');
    }

    const fifth = unlockEmbeddedWalletWithPin({
      googleUid: uid,
      sessionToken: 'sess-lock',
      pin: 'errado-5',
    });
    assert.equal(fifth.ok, false);
    if (!fifth.ok) {
      assert.equal(fifth.status, 423);
      assert.equal(fifth.code, 'EMBEDDED_PIN_TEMP_LOCKED');
    }

    // Até o PIN certo deve ser barrado durante a pausa de segurança
    const blockedEvenRight = unlockEmbeddedWalletWithPin({
      googleUid: uid,
      sessionToken: 'sess-lock',
      pin: 'meu-pin-seguro',
    });
    assert.equal(blockedEvenRight.ok, false);
    if (!blockedEvenRight.ok) assert.equal(blockedEvenRight.code, 'EMBEDDED_PIN_TEMP_LOCKED');

    // Reset por esquecimento exige confirmação explícita e gera endereço distinto vazio no modo google_only
    const deniedReset = resetForgottenEmbeddedWallet({
      googleUid: uid,
      actorEmail: email,
      confirmLossOfOldAddress: false,
    });
    assert.equal(deniedReset.ok, false);

    const resetOk = resetForgottenEmbeddedWallet({
      googleUid: uid,
      actorEmail: email,
      confirmLossOfOldAddress: true,
    });
    assert.equal(resetOk.ok, true);
    if (resetOk.ok) {
      assert.notEqual(resetOk.wallet.address.toLowerCase(), prov.wallet.address.toLowerCase());
      const newStatus = getEmbeddedWalletStatus(uid, 'sess-lock');
      assert.equal(newStatus.encryptionMode, 'google_only');
      assert.equal(newStatus.hasPin, false);
      assert.equal(newStatus.address, resetOk.wallet.address);

      const linkRow = db
        .prepare('SELECT address, provider_kind FROM google_wallet_links WHERE google_uid = ?')
        .get(uid) as { address: string; provider_kind: string };
      assert.equal(linkRow.provider_kind, 'google-embedded');
      assert.equal(linkRow.address, resetOk.wallet.address);
    }
  });
});
