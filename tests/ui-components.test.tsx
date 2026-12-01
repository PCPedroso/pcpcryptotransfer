import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ArrowUpRight, LayoutDashboard, Receipt, Settings } from 'lucide-react';
import { AdminPage } from '../src/components/AdminPage.tsx';
import { ChargesPage } from '../src/components/ChargesPage.tsx';
import { ConnectWalletModal } from '../src/components/ConnectWalletModal.tsx';
import { ContactsPage } from '../src/components/ContactsPage.tsx';
import { DesktopSidebar } from '../src/components/DesktopSidebar.tsx';
import { EmbeddedActionModal } from '../src/components/EmbeddedActionModal.tsx';
import { EmbeddedWalletSecurityPanel } from '../src/components/EmbeddedWalletSecurityPanel.tsx';
import { ExportPrivateKeyModal } from '../src/components/ExportPrivateKeyModal.tsx';
import { GoogleLoginGate } from '../src/components/GoogleLoginGate.tsx';
import { HistoryPage } from '../src/components/HistoryPage.tsx';
import { InvoicesPage } from '../src/components/InvoicesPage.tsx';
import { LimitsPage } from '../src/components/LimitsPage.tsx';
import { LinksPage } from '../src/components/LinksPage.tsx';
import { OverviewPage } from '../src/components/OverviewPage.tsx';
import { computeCountdownArc, QuoteCountdownRing } from '../src/components/QuoteCountdownRing.tsx';
import { SendPage } from '../src/components/SendPage.tsx';
import { SettingsPage } from '../src/components/SettingsPage.tsx';
import { TopBar } from '../src/components/TopBar.tsx';
import type { NetworkWalletBalances } from '../src/lib/wallet.ts';
import type {
  EmbeddedWalletStatus,
  LimitUsageSummary,
  QuoteSnapshot,
  UserProfile,
} from '../shared/types.ts';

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
    assert.match(publicHtml, /Rabby Wallet/);
    assert.match(publicHtml, /Coinbase Wallet/);
    assert.match(publicHtml, /data-wallet-icon="metamask"/);
    assert.match(publicHtml, /data-wallet-icon="rabby"/);
    assert.match(publicHtml, /data-wallet-icon="coinbase"/);
    assert.match(publicHtml, /<details[\s>]/);
    assert.match(publicHtml, /Regras de custódia, passagem e privacidade/);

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
    assert.match(html, /restrito a contas Google administrativas/i);
    assert.doesNotMatch(html, /Carteira vinculada à conta Google/);
    assert.doesNotMatch(html, /Reconectar carteira vinculada/);
    assert.doesNotMatch(html, />Conectar</);
    assert.match(html, /Desvincular/);
    assert.match(html, />Vinculada</);

    const activeLinkedHtml = renderToStaticMarkup(
      createElement(ConnectWalletModal, {
        open: true,
        isAdminSession: false,
        connectedAddress: '0xf7ad000000000000000000000000000000006568',
        linkedWallet: {
          ownerUid: 'u1',
          address: '0xF7ad000000000000000000000000000000006568',
          providerKind: 'google-embedded',
          providerLabel: 'Carteira Google',
          chainId: 8453,
        },
        onDisconnectSession: () => {},
        onUnlinkWallet: async () => {},
        onAuthenticated: () => {},
      })
    );
    assert.match(activeLinkedHtml, />Ativa</);
    assert.doesNotMatch(activeLinkedHtml, /Carteira vinculada à conta Google/);
    assert.match(activeLinkedHtml, /Carteira Google \(Integrada\)/);
    assert.match(activeLinkedHtml, /lucide-shield-check/);
    assert.doesNotMatch(activeLinkedHtml, /Reconectar carteira vinculada/);
    assert.doesNotMatch(activeLinkedHtml, />Conectar</);
    assert.match(activeLinkedHtml, /grid-cols-2/);
    assert.match(activeLinkedHtml, />Desconectar</);
    assert.match(activeLinkedHtml, /Desvincular/);
    assert.doesNotMatch(activeLinkedHtml, /Carteira integrada sem extensão/);
    assert.doesNotMatch(activeLinkedHtml, /Em uso agora/);
    assert.doesNotMatch(activeLinkedHtml, />Usar agora</);

    const disconnectedLinkedHtml = renderToStaticMarkup(
      createElement(ConnectWalletModal, {
        open: true,
        isAdminSession: false,
        connectedAddress: null,
        linkedWallet: {
          ownerUid: 'u1',
          address: '0xF7ad000000000000000000000000000000006568',
          providerKind: 'google-embedded',
          providerLabel: 'Carteira Google',
          chainId: 8453,
        },
        onDisconnectSession: () => {},
        onUnlinkWallet: async () => {},
        onAuthenticated: () => {},
      })
    );
    assert.match(disconnectedLinkedHtml, />Vinculada</);
    assert.doesNotMatch(disconnectedLinkedHtml, /Carteira vinculada à conta Google/);
    assert.match(disconnectedLinkedHtml, /Carteira Google \(Integrada\)/);
    assert.match(disconnectedLinkedHtml, /lucide-shield-check/);
    assert.doesNotMatch(disconnectedLinkedHtml, /Reconectar carteira vinculada/);
    assert.doesNotMatch(disconnectedLinkedHtml, />Desconectar</);
    assert.match(disconnectedLinkedHtml, /grid-cols-2/);
    assert.match(disconnectedLinkedHtml, />Conectar</);
    assert.match(disconnectedLinkedHtml, /bg-\[var\(--app-accent\)\]/);
    assert.match(disconnectedLinkedHtml, /Desvincular/);
    assert.doesNotMatch(disconnectedLinkedHtml, /Carteira integrada sem extensão/);
    assert.doesNotMatch(disconnectedLinkedHtml, />Usar agora</);
  });

  it('AdminPage, OverviewPage, LimitsPage e SettingsPage renderizam estados iniciais sem falhas', () => {
    const restrictedAdminHtml = renderToStaticMarkup(
      createElement(AdminPage, {
        isAdmin: false,
        adminEmail: 'usuario@gmail.com',
        adminSource: null,
      })
    );
    assert.match(restrictedAdminHtml, /Acesso administrativo restrito/);
    assert.match(restrictedAdminHtml, /usuario@gmail\.com/);

    const authorizedAdminHtml = renderToStaticMarkup(
      createElement(AdminPage, {
        isAdmin: true,
        adminEmail: 'pcpcryptotransfer@gmail.com',
        adminSource: 'database',
      })
    );
    assert.match(authorizedAdminHtml, /Carregando console administrativo/);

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
    assert.match(limitsHtml, /text-emerald-500/);
    assert.match(limitsHtml, /text-sky-500/);
    assert.match(limitsHtml, /text-violet-500/);
    assert.match(limitsHtml, /text-amber-500/);
    assert.match(limitsHtml, /text-fuchsia-500/);
    assert.match(limitsHtml, /Em breve/);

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
    assert.match(settingsHtml, /Padrão inicial ao abrir/);
    assert.match(settingsHtml, /id="light-presets-heading"[^>]*>Modelos de Modo Claro/);
    assert.match(settingsHtml, /id="dark-presets-heading"[^>]*>Modelos de Modo Escuro/);
    assert.doesNotMatch(settingsHtml, /Padrão inicial: Claro/);
    assert.doesNotMatch(settingsHtml, /Padrão inicial: Escuro/);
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
        mobileActions: createElement('button', { type: 'button', 'aria-label': 'Abrir menu de ações' }, '⋮'),
      })
    );
    assert.match(html, /Visão Geral/);
    assert.doesNotMatch(html, /PCP Crypto Transfer/);
    assert.doesNotMatch(html, /atualiza em 12s ·/);
    assert.match(html, /role="timer"/);
    assert.match(html, />12<\/span>/);
    assert.match(html, /1 USD = R\$ 5,56/);
    assert.doesNotMatch(html, /1 USD = R\$ 5,5600/);
    assert.doesNotMatch(html, />Modo Claro<\/span>/);
    assert.match(html, /aria-label="Alternar para modo claro"/);
    assert.match(html, /aria-label="Abrir menu de ações"/);
  });

  it('QuoteCountdownRing e TopBar exibem timer pausado fora do horário comercial sem esconder cotação nem botão manual', () => {
    const ringHtml = renderToStaticMarkup(
      createElement(QuoteCountdownRing, {
        secondsRemaining: 0,
        totalSeconds: 60,
        paused: true,
        pausedReason: 'Fim de semana (Seg–Sex · 09h–18h BRT) · Retoma Seg 09:00 BRT',
      })
    );
    assert.doesNotMatch(ringHtml, />0<\/span>/);
    assert.match(ringHtml, /Timer pausado: Fim de semana/);

    const topBarHtml = renderToStaticMarkup(
      createElement(TopBar, {
        sectionLabel: 'Visão Geral',
        onOpenMobileMenu: () => {},
        quote: sampleQuote,
        quoteCountdown: 0,
        quoteTimeLabel: '18:00:00',
        marketStatus: {
          isOpen: false,
          timezone: 'America/Sao_Paulo',
          windowLabel: 'Seg–Sex · 09h–18h BRT',
          statusLabel: 'Fim de semana',
          nextOpenLabel: 'Seg 09:00 BRT',
          secondsUntilOpen: 3600,
        },
        onRefreshQuote: () => {},
        activeThemeMode: 'dark',
        onToggleThemeMode: () => {},
      })
    );
    assert.match(topBarHtml, /1 USD = R\$ 5,56/);
    assert.doesNotMatch(topBarHtml, /Pausado · Seg–Sex · 09h–18h BRT/);
    assert.match(topBarHtml, /Atualizar cotação manualmente agora/);
  });

  it('OverviewPage e SendPage exibem saldos individuais de USDC e USDT e restrições por rede', () => {
    const sampleBalances: NetworkWalletBalances[] = [
      {
        networkKey: 'base',
        networkName: 'Base',
        shortName: 'Base',
        chainId: 8453,
        nativeSymbol: 'ETH',
        nativeBalanceWei: '15000000000000000',
        tokens: {
          USDC: { symbol: 'USDC', supported: true, status: 'ok', balanceSmallest: '125500000', decimals: 6, formatted: '125,5' },
          USDT: { symbol: 'USDT', supported: false, status: 'unsupported', balanceSmallest: '0', decimals: 6, formatted: '—' },
        },
      },
      {
        networkKey: 'polygon',
        networkName: 'Polygon PoS',
        shortName: 'Polygon',
        chainId: 137,
        nativeSymbol: 'POL',
        nativeBalanceWei: '0',
        nativeStatus: 'ok',
        tokens: {
          USDC: { symbol: 'USDC', supported: true, status: 'ok', balanceSmallest: '0', decimals: 6, formatted: '0' },
          USDT: { symbol: 'USDT', supported: true, status: 'ok', balanceSmallest: '40000000', decimals: 6, formatted: '40' },
        },
      },
    ];

    const overviewWithBal = renderToStaticMarkup(
      createElement(OverviewPage, {
        user: sampleUser,
        quote: sampleQuote,
        limits: sampleLimits,
        pendingChargesCount: 0,
        openInvoiceBrlCents: 0,
        openInvoiceUsdMicros: 0,
        recentTransfers: [],
        walletBalances: sampleBalances,
        walletProviderLabel: 'MetaMask',
        onRefreshBalances: () => {},
        onNavigate: () => {},
      })
    );
    assert.match(overviewWithBal, /Saldos atuais da carteira \(USDC e USDT\)/);
    assert.match(overviewWithBal, /Saldo de Gás por Rede \(ETH e POL\)/);
    assert.match(overviewWithBal, /0,015 ETH/);
    assert.match(overviewWithBal, /Sem gás · deposite POL/);
    assert.match(overviewWithBal, /125,5 USDC/);
    assert.match(overviewWithBal, /40 USDT/);
    assert.match(overviewWithBal, /Não suportado \(sem emissor nativo\)/);
    assert.doesNotMatch(overviewWithBal, /BNB Chain/);

    const sendHtml = renderToStaticMarkup(
      createElement(SendPage, {
        wallet: {
          address: sampleUser.primaryAddress as `0x${string}`,
          chainId: 8453,
          providerKind: 'metamask',
          providerLabel: 'MetaMask',
          isSandbox: false,
        },
        contacts: [
          {
            id: 'c1',
            nickname: 'Contato Base',
            address: '0x4e10000000000000000000000000000000008b2a',
            network: 'base',
            status: 'ativo',
            graceUntil: new Date().toISOString(),
            inGrace: false,
            linkId: null,
            createdAt: new Date().toISOString(),
          },
        ],
        quote: sampleQuote,
        limits: sampleLimits,
        walletBalances: sampleBalances,
        onRefreshBalances: () => {},
        onSuccessNavigateHistory: () => {},
        onRefreshData: async () => {},
      })
    );
    assert.match(sendHtml, /Saldo atual na rede Base/);
    assert.match(sendHtml, /Saldo de gás \(ETH\)/);
    assert.match(sendHtml, /0,015 ETH/);
    assert.match(sendHtml, /125,5 USDC/);
    assert.match(sendHtml, /Indisponível na rede/);
    assert.match(sendHtml, /Apenas USDC nativo habilitado nesta rede/);
    assert.match(sendHtml, /Valor em R\$ apenas ilustrativo/);
    assert.match(sendHtml, /não movimenta moeda fiduciária/);
  });

  it('ChargesPage e InvoicesPage renderizam controle segmentado, resumo de fatura aberta e extrato responsivo', () => {
    const sampleWallet = {
      address: sampleUser.primaryAddress as `0x${string}`,
      chainId: 8453,
      providerKind: 'metamask' as const,
      providerLabel: 'MetaMask',
      isSandbox: false,
    };

    const chargesHtml = renderToStaticMarkup(
      createElement(ChargesPage, {
        wallet: sampleWallet,
        links: [],
        charges: [
          {
            id: 'c1',
            public_id: 'pub-1',
            role: 'payer',
            collector_user_id: 'u2',
            payer_user_id: 'u1',
            link_id: 'l1',
            peerAddress: '0x4e10000000000000000000000000000000008b2a',
            peerNickname: 'Rafael Nogueira',
            value_mode: 'fixed_brl',
            brl_cents: 45000,
            token_amount_smallest: null,
            token_decimals: null,
            fixed_token: null,
            acceptedNetworks: ['base'],
            acceptedTokens: ['USDC'],
            description_sanitized: 'Consultoria frontend',
            expires_at: new Date().toISOString(),
            status: 'pendente',
            tx_hash: null,
            created_at: new Date().toISOString(),
          },
        ],
        onRefresh: async () => {},
      })
    );
    assert.match(chargesHtml, /role="tablist"/);
    assert.match(chargesHtml, /Recebidas \(1\)/);
    assert.match(chargesHtml, /Rafael Nogueira/);
    assert.match(chargesHtml, /Revisar e pagar/);

    const invoicesHtml = renderToStaticMarkup(
      createElement(InvoicesPage, {
        wallet: sampleWallet,
        invoices: [
          {
            id: 'inv1',
            period_start: '2026-11-01T00:00:00Z',
            period_end: '2026-11-30T23:59:59Z',
            due_at: '2026-12-05T23:59:59Z',
            total_usd_micros: 2_230_000,
            total_brl_cents: 1240,
            paid_usd_micros: 0,
            paid_brl_cents: 0,
            status: 'aberta',
          },
        ],
        feeEntries: [
          {
            id: 'fe1',
            op_type: 'send',
            op_id: 'tr1',
            base_brl_cents: 111200,
            bps: 50,
            fee_usd_micros: 1_000_000,
            rate_usd_brl: 5.56,
            fee_brl_cents: 556,
            status: 'em_fatura',
            created_at: new Date().toISOString(),
          },
        ],
        reconciliation: {
          ledgerTotalUsdMicros: 2_230_000,
          invoicesTotalUsdMicros: 2_230_000,
          diffUsdMicros: 0,
          balanced: true,
        },
        limits: sampleLimits,
        quote: sampleQuote,
        onRefresh: async () => {},
      })
    );
    assert.match(invoicesHtml, /Fatura em Aberto/);
    assert.match(invoicesHtml, /Quitar fatura em 1 toque/);
    assert.match(invoicesHtml, /Livro de taxas/);
    assert.match(invoicesHtml, /Envio simples/);
  });

  it('DesktopSidebar exibe PCP Crypto Transfer completo sem ícone de carteira e recolhe para modo apenas ícones', () => {
    const primary = [
      { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
      { id: 'send', label: 'Enviar', icon: ArrowUpRight },
      { id: 'charges', label: 'Cobranças', icon: Receipt },
    ];
    const secondary = [{ id: 'admin', label: 'Administração', icon: Settings }];

    const expandedHtml = renderToStaticMarkup(
      createElement(DesktopSidebar, {
        primaryItems: primary,
        secondaryItems: secondary,
        activeSection: 'overview',
        collapsed: false,
        hasAuthenticatedWallet: true,
        pendingChargesCount: 2,
        onSelectSection: () => {},
        onToggleCollapse: () => {},
      })
    );
    assert.match(expandedHtml, /PCP Crypto Transfer/);
    assert.doesNotMatch(expandedHtml, /lucide-wallet/);
    assert.match(expandedHtml, /aria-label="Recolher menu lateral"/);
    assert.match(expandedHtml, />Visão Geral</);
    assert.match(expandedHtml, />Administração</);
    assert.match(expandedHtml, /lg:w-\[256px\]/);

    const collapsedHtml = renderToStaticMarkup(
      createElement(DesktopSidebar, {
        primaryItems: primary,
        secondaryItems: secondary,
        activeSection: 'overview',
        collapsed: true,
        hasAuthenticatedWallet: true,
        pendingChargesCount: 2,
        onSelectSection: () => {},
        onToggleCollapse: () => {},
      })
    );
    assert.doesNotMatch(collapsedHtml, /PCP Crypto Transfer/);
    assert.match(collapsedHtml, /aria-label="Expandir menu lateral"/);
    assert.match(collapsedHtml, /aria-label="Visão Geral"/);
    assert.match(collapsedHtml, /aria-label="Cobranças \(2 pendentes\)"/);
    assert.match(collapsedHtml, /aria-label="Administração"/);
    assert.doesNotMatch(collapsedHtml, />Visão Geral</);
    assert.match(collapsedHtml, /lg:w-\[72px\]/);
  });

  it('todas as telas e DesktopSidebar renderizam com segurança sem carteira conectada', () => {
    const sidebarNoWallet = renderToStaticMarkup(
      createElement(DesktopSidebar, {
        primaryItems: [
          { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
          { id: 'send', label: 'Enviar', icon: ArrowUpRight },
          { id: 'charges', label: 'Cobranças', icon: Receipt },
        ],
        secondaryItems: [{ id: 'admin', label: 'Administração', icon: Settings }],
        activeSection: 'overview',
        collapsed: false,
        hasAuthenticatedWallet: false,
        pendingChargesCount: 3,
        onSelectSection: () => {},
        onToggleCollapse: () => {},
      })
    );
    assert.doesNotMatch(sidebarNoWallet, />SIWE</);
    assert.doesNotMatch(sidebarNoWallet, />3</);

    const overviewNoWallet = renderToStaticMarkup(
      createElement(OverviewPage, {
        user: null,
        quote: sampleQuote,
        limits: null,
        pendingChargesCount: 0,
        openInvoiceBrlCents: 0,
        openInvoiceUsdMicros: 0,
        recentTransfers: [],
        onNavigate: () => {},
      })
    );
    assert.match(overviewNoWallet, /Saldos da carteira \(USDC e USDT\)/);
    assert.doesNotMatch(overviewNoWallet, /Conectar carteira/);
    assert.match(overviewNoWallet, /R\$ 5,56|5,5600/);

    const sendNoWallet = renderToStaticMarkup(
      createElement(SendPage, {
        wallet: null,
        contacts: [],
        quote: sampleQuote,
        limits: null,
        onSuccessNavigateHistory: () => {},
        onRefreshData: async () => {},
      })
    );
    assert.match(sendNoWallet, /Modo simulação/);
    assert.match(sendNoWallet, /Rede para simulação/);
    assert.doesNotMatch(sendNoWallet, /Conectar carteira para enviar/);
    assert.match(sendNoWallet, /Revisar envio e travar cotação/);

    const chargesNoWallet = renderToStaticMarkup(
      createElement(ChargesPage, {
        wallet: null,
        links: [],
        charges: [],
        initialChargePublicId: 'pub-link-1',
        onRefresh: async () => {},
      })
    );
    assert.match(chargesNoWallet, /Link de cobrança detectado/);
    assert.match(chargesNoWallet, /Conecte sua carteira Web3 para visualizar cobranças/);
    assert.doesNotMatch(chargesNoWallet, /Conectar carteira/);

    const linksNoWallet = renderToStaticMarkup(
      createElement(LinksPage, {
        wallet: null,
        links: [],
        onRefresh: async () => {},
      })
    );
    assert.match(linksNoWallet, /Gerar QR e link de convite/);
    assert.match(linksNoWallet, /Conecte sua carteira Web3 pelo topo da tela/);
    assert.doesNotMatch(linksNoWallet, /Conectar carteira para gerar convite/);

    const contactsNoWallet = renderToStaticMarkup(
      createElement(ContactsPage, {
        wallet: null,
        contacts: [],
        onRefresh: async () => {},
      })
    );
    assert.match(contactsNoWallet, /Assinar e salvar contato/);
    assert.match(contactsNoWallet, /Conecte sua carteira Web3 pelo topo da tela/);
    assert.doesNotMatch(contactsNoWallet, /Conectar carteira para salvar contato/);

    const invoicesNoWallet = renderToStaticMarkup(
      createElement(InvoicesPage, {
        wallet: null,
        invoices: [],
        feeEntries: [],
        reconciliation: null,
        limits: null,
        quote: sampleQuote,
        onRefresh: async () => {},
      })
    );
    assert.match(invoicesNoWallet, /Conecte sua carteira Web3 para visualizar faturas/);

    const limitsNoWallet = renderToStaticMarkup(
      createElement(LimitsPage, {
        limits: null,
        tierPolicies: [
          {
            tier: 'N0',
            family: 'send',
            per_op_brl_cents: 30000,
            h24_brl_cents: 50000,
            d30_brl_cents: 200000,
          },
        ],
      })
    );
    assert.match(limitsNoWallet, /Níveis de conta e limites operacionais/);
    assert.match(limitsNoWallet, /R\$\s*300,00/);

    const historyNoWallet = renderToStaticMarkup(
      createElement(HistoryPage, {
        hasWallet: false,
        transfers: [],
        charges: [],
      })
    );
    assert.match(historyNoWallet, /Conecte sua carteira Web3 pelo topo da tela para consultar o histórico/);
    assert.match(historyNoWallet, /Exportar CSV/);
    assert.doesNotMatch(historyNoWallet, /Conectar carteira/);
    assert.doesNotMatch(historyNoWallet, /Conectar p\/ CSV/);
  });

  it('renderiza Carteira Google integrada no ConnectWalletModal, OverviewPage, SettingsPage, EmbeddedActionModal e ExportPrivateKeyModal', () => {
    const connectHtml = renderToStaticMarkup(
      createElement(ConnectWalletModal, {
        open: true,
        isAdminSession: false,
        onAuthenticated: () => {},
      })
    );
    assert.match(connectHtml, /Carteira Google \(Integrada\)/);
    assert.match(connectHtml, /não somos banco/);

    const embeddedStatusNoPin: EmbeddedWalletStatus = {
      exists: true,
      address: sampleUser.primaryAddress as `0x${string}`,
      encryptionMode: 'google_only',
      hasPin: false,
      pinUnlocked: true,
      pinLockedUntil: null,
      lastExportedAt: null,
      createdAt: new Date().toISOString(),
    };

    const panelHtml = renderToStaticMarkup(
      createElement(EmbeddedWalletSecurityPanel, {
        embeddedStatus: embeddedStatusNoPin,
        onRefreshStatus: async () => {},
      })
    );
    assert.match(panelHtml, /Desbloqueio automático via Google/);
    assert.match(panelHtml, /com grandes poderes, vêm grandes responsabilidades/);
    assert.match(panelHtml, /não somos banco/i);
    assert.match(panelHtml, /Exportar Chave Privada \(0x\)/);
    assert.match(panelHtml, /Ativar proteção com PIN/);

    const embeddedStatusWithPinLocked: EmbeddedWalletStatus = {
      ...embeddedStatusNoPin,
      encryptionMode: 'google_plus_pin',
      hasPin: true,
      pinUnlocked: false,
    };

    const actionPinHtml = renderToStaticMarkup(
      createElement(EmbeddedActionModal, {
        open: true,
        request: {
          kind: 'transfer-erc20',
          title: 'Confirmar envio on-chain (USDC)',
          description: 'Enviar 10 USDC na rede Base.',
          networkKey: 'base',
          tokenSymbol: 'USDC',
          to: '0x4e10000000000000000000000000000000008b2a',
          amountFormatted: '10',
        },
        embeddedStatus: embeddedStatusWithPinLocked,
        walletBalances: [
          {
            networkKey: 'base',
            networkName: 'Base',
            shortName: 'Base',
            chainId: 8453,
            nativeSymbol: 'ETH',
            nativeBalanceWei: '0',
            nativeStatus: 'ok',
            tokens: {
              USDC: { symbol: 'USDC', supported: true, status: 'ok', balanceSmallest: '10000000', decimals: 6, formatted: '10' },
              USDT: { symbol: 'USDT', supported: false, status: 'unsupported', balanceSmallest: '0', decimals: 6, formatted: '—' },
            },
          },
        ],
        onCancel: () => {},
        onConfirm: () => {},
      })
    );
    assert.match(actionPinHtml, /PIN da Carteira Google/);
    assert.match(actionPinHtml, /Esqueci meu PIN/);
    assert.match(actionPinHtml, /Desbloquear e confirmar/);
    assert.match(actionPinHtml, /Saldo de gás \(ETH\)/);
    assert.match(actionPinHtml, /Sem saldo de ETH nesta rede/);

    const exportHtml = renderToStaticMarkup(
      createElement(ExportPrivateKeyModal, {
        open: true,
        hasPin: true,
        walletAddress: sampleUser.primaryAddress,
        onClose: () => {},
      })
    );
    assert.match(exportHtml, /Exportar Chave Privada \(0x\)/);
    assert.match(exportHtml, /PIN atual da Carteira Google/);
    assert.match(exportHtml, /Revelar chave por 30s/);

    const overviewEmbeddedHtml = renderToStaticMarkup(
      createElement(OverviewPage, {
        user: sampleUser,
        quote: sampleQuote,
        limits: sampleLimits,
        pendingChargesCount: 0,
        openInvoiceBrlCents: 0,
        openInvoiceUsdMicros: 0,
        recentTransfers: [],
        walletProviderKind: 'google-embedded',
        walletProviderLabel: 'Carteira Google',
        onOpenSettings: () => {},
        onNavigate: () => {},
      })
    );
    assert.match(overviewEmbeddedHtml, /Carteira Google de passagem/);
    assert.match(overviewEmbeddedHtml, /PIN e Exportação/);
  });
});
