import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminPage } from '../src/components/AdminPage.tsx';
import { ConnectWalletModal } from '../src/components/ConnectWalletModal.tsx';
import { GoogleLoginGate } from '../src/components/GoogleLoginGate.tsx';
import { LimitsPage } from '../src/components/LimitsPage.tsx';
import { OverviewPage } from '../src/components/OverviewPage.tsx';
import { computeCountdownArc, QuoteCountdownRing } from '../src/components/QuoteCountdownRing.tsx';
import { SettingsPage } from '../src/components/SettingsPage.tsx';
import { TopBar } from '../src/components/TopBar.tsx';
import type { LimitUsageSummary, QuoteSnapshot, UserProfile } from '../shared/types.ts';

describe('src/components — renderização segura e regras de autorização na UI', () => {
  const sampleUser: UserProfile = {
    id: 'u1',
    primaryAddress: '0x114917FfEd1f744F45e3040060A5E8BC5471513c',
    displayLabel: 'Conta Teste',
    tier: 'N1',
    status: 'ativo',
    freezeReason: null,
    closingDay: 15,
    promotionLockedUntil: null,
    createdAt: new Date().toISOString(),
    isSandbox: false,
  };

  const sampleQuote: QuoteSnapshot = {
    id: 'q1',
    usdBrl: 5.56,
    usdcBrl: 5.56,
    usdtBrl: 5.56,
    usdcUsd: 1.0,
    usdtUsd: 1.0,
    ptaxRef: 5.55,
    divergencePct: 0.05,
    sources: [],
    circuitBreakerActive: false,
    circuitBreakerReason: null,
    createdAt: new Date().toISOString(),
    nextRefreshSeconds: 45,
    staleAfterSeconds: 180,
  };

  const sampleLimits: LimitUsageSummary = {
    tier: 'N1',
    sendLimits: {
      perOpBrlCents: 100000,
      h24BrlCents: 250000,
      d30BrlCents: 1000000,
      used24hBrlCents: 25000,
      used30dBrlCents: 50000,
    },
    chargeLimits: {
      perOpBrlCents: 100000,
      h24BrlCents: 250000,
      d30BrlCents: 1000000,
      used24hBrlCents: 0,
      used30dBrlCents: 0,
      dailyChargesCreated: 1,
      dailyChargesCap: 10,
      dailyLinksCreated: 0,
      dailyLinksCap: 5,
    },
    pendingFeeBrlCents: 450,
    pendingFeeCapBrlCents: 10000,
    hasOverdueInvoice: false,
    canSendOrCreateCharge: true,
    blockReason: null,
  };

  it('GoogleLoginGate exibe marca PCP Crypto Transfer e botão de entrada Google', () => {
    const html = renderToStaticMarkup(
      createElement(GoogleLoginGate, { activeMode: 'light', onToggleTheme: () => {} })
    );
    assert.match(html, /PCP Crypto Transfer/);
    assert.match(html, /Entrar com Google/);
  });

  it('ConnectWalletModal oculta Modo Sandbox para usuários não administradores e exibe apenas para admins', () => {
    const publicHtml = renderToStaticMarkup(
      createElement(ConnectWalletModal, {
        open: true,
        isAdminSession: false,
        onAuthenticated: () => {},
      })
    );
    assert.doesNotMatch(publicHtml, /Maria Silva \(Conta A\)/);
    assert.doesNotMatch(publicHtml, /João Costa \(Conta B\)/);
    assert.match(publicHtml, /MetaMask/);
    assert.match(publicHtml, /Coinbase Wallet/);

    const adminHtml = renderToStaticMarkup(
      createElement(ConnectWalletModal, {
        open: true,
        isAdminSession: true,
        onAuthenticated: () => {},
      })
    );
    assert.match(adminHtml, /Maria Silva \(Conta A\)/);
    assert.match(adminHtml, /João Costa \(Conta B\)/);
    assert.match(adminHtml, /exclusivo para sessão administrativa/i);
  });

  it('ConnectWalletModal bloqueia botão de reconectar quando vínculo salvo é Sandbox e usuário não é admin', () => {
    const html = renderToStaticMarkup(
      createElement(ConnectWalletModal, {
        open: true,
        isAdminSession: false,
        linkedWallet: {
          ownerUid: 'u1',
          address: '0xdfBd000000000000000000000000000000004038',
          providerKind: 'sandbox-a',
          providerLabel: 'Sandbox · Maria (N1)',
          chainId: 8453,
        },
        onUnlinkWallet: async () => {},
        onAuthenticated: () => {},
      })
    );
    assert.match(html, /restrito a contas administrativas/i);
    assert.doesNotMatch(html, /Reconectar carteira vinculada/);
    assert.match(html, /Desvincular/);
  });

  it('AdminPage, OverviewPage, LimitsPage e SettingsPage renderizam estados iniciais sem falhas', () => {
    const adminHtml = renderToStaticMarkup(createElement(AdminPage));
    assert.match(adminHtml, /Configuração Inicial de Administrador|Entrar no Painel Administrativo/);

    const overviewHtml = renderToStaticMarkup(
      createElement(OverviewPage, {
        user: sampleUser,
        quote: sampleQuote,
        limits: sampleLimits,
        pendingChargesCount: 1,
        openInvoiceBrlCents: 450,
        openInvoiceUsdMicros: 80000,
        recentTransfers: [],
        onNavigate: () => {},
      })
    );
    assert.match(overviewHtml, /R\$ 5,56|5,5600/);

    const limitsHtml = renderToStaticMarkup(
      createElement(LimitsPage, {
        limits: sampleLimits,
        tierPolicies: [
          {
            tier: 'N0',
            family: 'send',
            per_op_brl_cents: 30000,
            h24_brl_cents: 50000,
            d30_brl_cents: 200000,
          },
          {
            tier: 'N1',
            family: 'send',
            per_op_brl_cents: 100000,
            h24_brl_cents: 250000,
            d30_brl_cents: 1000000,
          },
        ],
      })
    );
    assert.match(limitsHtml, /N1 Ativo/);

    const settingsHtml = renderToStaticMarkup(
      createElement(SettingsPage, {
        preferences: {
          activeMode: 'light',
          defaultMode: 'light',
          defaultLightPreset: 'light-alabaster',
          defaultDarkPreset: 'dark-slate',
        },
        onUpdatePreferences: () => {},
      })
    );
    assert.match(settingsHtml, /Alabastro Neutro/);
  });

  it('computeCountdownArc calcula progresso circular proporcional com clamping seguro', () => {
    const full = computeCountdownArc(60, 60, 13);
    assert.equal(full.clampedSeconds, 60);
    assert.equal(full.progress, 1);
    assert.equal(full.strokeDashoffset, 0);

    const half = computeCountdownArc(30, 60, 13);
    assert.equal(half.clampedSeconds, 30);
    assert.equal(half.progress, 0.5);
    assert.ok(Math.abs(half.strokeDashoffset - half.circumference / 2) < 1e-6);

    const empty = computeCountdownArc(0, 60, 13);
    assert.equal(empty.clampedSeconds, 0);
    assert.equal(empty.progress, 0);
    assert.ok(Math.abs(empty.strokeDashoffset - empty.circumference) < 1e-6);

    const clampedNeg = computeCountdownArc(-5, 60, 13);
    assert.equal(clampedNeg.clampedSeconds, 0);

    const clampedOver = computeCountdownArc(120, 60, 13);
    assert.equal(clampedOver.clampedSeconds, 60);
  });

  it('QuoteCountdownRing renderiza progresso circular SVG com segundos centralizados', () => {
    const html = renderToStaticMarkup(
      createElement(QuoteCountdownRing, {
        secondsRemaining: 12,
        totalSeconds: 60,
        quoteTimeLabel: '13:26:20',
      })
    );
    assert.match(html, /role="timer"/);
    assert.match(html, /<svg/);
    assert.match(html, /stroke-dasharray/);
    assert.match(html, /stroke-dashoffset/);
    assert.match(html, />12<\/span>/);
    assert.match(html, /Cotação de 13:26:20 — atualiza em 12s/);
  });

  it('TopBar exibe apenas a seção atual sem duplicar PCP Crypto Transfer e mostra timer circular da cotação', () => {
    const html = renderToStaticMarkup(
      createElement(TopBar, {
        sectionLabel: 'Visão Geral',
        onOpenMobileMenu: () => {},
        quote: sampleQuote,
        quoteCountdown: 12,
        quoteTimeLabel: '13:26:20',
        onRefreshQuote: () => {},
        activeThemeMode: 'dark',
        onToggleThemeMode: () => {},
      })
    );
    assert.match(html, /Visão Geral/);
    assert.doesNotMatch(html, /PCP Crypto Transfer/);
    assert.doesNotMatch(html, /atualiza em 12s ·/);
    assert.match(html, /role="timer"/);
    assert.match(html, />12<\/span>/);
    assert.match(html, /1 USD = R\$ 5,5600/);
    assert.match(html, /Modo Claro/);
  });
});
