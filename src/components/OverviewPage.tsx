import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  Fuel,
  Link2,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { MAINNET_NETWORKS, type TokenSymbol } from '../../shared/networks.ts';
import {
  formatBrlFromCents,
  formatTokenUnits,
  formatUsdFromMicros,
  shortenAddress,
  type LimitUsageSummary,
  type QuoteSnapshot,
  type UserProfile,
} from '../../shared/types.ts';
import { summarizeTokenBalances, type NetworkWalletBalances, type WalletProviderKind } from '../lib/wallet.ts';

export type AppSection =
  | 'overview'
  | 'send'
  | 'charges'
  | 'links'
  | 'contacts'
  | 'invoices'
  | 'limits'
  | 'history'
  | 'admin';

interface Props {
  user?: UserProfile | null;
  quote: QuoteSnapshot | null;
  limits: LimitUsageSummary | null;
  pendingChargesCount: number;
  openInvoiceBrlCents: number;
  openInvoiceUsdMicros: number;
  recentTransfers: Array<{
    id: string;
    recipient_nickname: string;
    token: string;
    network: string;
    amount_smallest: string;
    token_decimals: number;
    brl_cents: number;
    status: string;
    created_at: string;
  }>;
  walletBalances?: NetworkWalletBalances[];
  balancesLoading?: boolean;
  onRefreshBalances?: () => void;
  walletProviderLabel?: string;
  walletProviderKind?: WalletProviderKind | null;
  onOpenSettings?: () => void;
  onNavigate: (section: AppSection) => void;
}

function estimateBrlCentsFromSmallest18(totalSmallest18: string, rateBrl: number): number {
  if (!Number.isFinite(rateBrl) || rateBrl <= 0) return 0;
  try {
    const micros = Number(BigInt(totalSmallest18) / 1_000_000_000_000n);
    return Math.round((micros / 1_000_000) * rateBrl * 100);
  } catch {
    return 0;
  }
}

function isZeroWei(wei: string | undefined): boolean {
  if (!wei) return true;
  try {
    return BigInt(wei) === 0n;
  } catch {
    return true;
  }
}

export function OverviewPage({
  user = null,
  quote,
  limits,
  pendingChargesCount,
  openInvoiceBrlCents,
  openInvoiceUsdMicros,
  recentTransfers,
  walletBalances,
  balancesLoading = false,
  onRefreshBalances,
  walletProviderLabel,
  walletProviderKind = null,
  onOpenSettings,
  onNavigate,
}: Props) {
  const [copiedAddress, setCopiedAddress] = useState(false);

  const available24h = limits
    ? Math.max(0, limits.sendLimits.h24BrlCents - limits.sendLimits.used24hBrlCents)
    : 0;

  const tokenSummaries = walletBalances
    ? (['USDC', 'USDT'] as TokenSymbol[]).map((symbol) => summarizeTokenBalances(walletBalances, symbol))
    : null;

  async function handleCopyPrimaryAddress() {
    if (!user?.primaryAddress) return;
    try {
      await navigator.clipboard?.writeText(user.primaryAddress);
      setCopiedAddress(true);
      setTimeout(() => setCopiedAddress(false), 1800);
    } catch {
      // ignora indisponibilidade de clipboard
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {limits && !limits.canSendOrCreateCharge && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <h3 className="text-sm font-semibold text-red-800 dark:text-red-200">Operações temporariamente bloqueadas</h3>
              <p className="mt-0.5 text-sm text-red-700 dark:text-red-300">{limits.blockReason}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('invoices')}
            className="min-h-[44px] shrink-0 whitespace-nowrap rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
          >
            Ver Faturas
          </button>
        </div>
      )}

      {user && walletProviderKind === 'google-embedded' && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center">
          <div className="space-y-1 text-xs text-amber-900 dark:text-amber-200">
            <div className="font-semibold">
              Carteira Google de passagem · Não somos banco e não há rendimentos
            </div>
            <p className="leading-relaxed">
              Mantenha aqui apenas o saldo operacional para envios e cobranças (lembrando de deixar um pouco de gas nativo na rede escolhida). Para guardar reservas, exporte a chave privada ou transfira para MetaMask/Rabby em{' '}
              <strong>Configurações</strong>, onde também é possível ativar um PIN opcional.
            </p>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-[40px] shrink-0 whitespace-nowrap rounded-lg border border-amber-600/30 bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-text)] hover:border-[var(--app-accent)] cursor-pointer"
            >
              PIN e Exportação
            </button>
          )}
        </div>
      )}

      {/* Seção 1: Saldos atuais da carteira — USDC e USDT por rede */}
      {!user ? (
        <section
          aria-labelledby="balances-heading"
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 flex items-start sm:items-center gap-3.5"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] text-[var(--app-accent-fg)]">
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id="balances-heading" className="font-display text-base font-semibold text-[var(--app-text)]">
              Saldos da carteira (USDC e USDT)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--app-text-muted)]">
              Conecte sua carteira Web3 pelo botão no topo da tela para consultar seus saldos nativos nas redes oficiais, acompanhar faturas e assinar operações.
            </p>
          </div>
        </section>
      ) : (tokenSummaries || balancesLoading) && (
        <section aria-labelledby="balances-heading" className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Wallet className="h-4 w-4 shrink-0 text-[var(--app-accent-fg)] mt-1" />
              <div className="min-w-0">
                <h2 id="balances-heading" className="font-display text-base font-semibold text-[var(--app-text)]">
                  Saldos atuais da carteira (USDC e USDT)
                </h2>
                <p className="text-xs text-[var(--app-text-muted)] truncate font-mono tabular-nums">
                  {walletProviderLabel ? `${walletProviderLabel} · ` : ''}
                  {shortenAddress(user.primaryAddress)}
                  {user.isSandbox
                    ? ' · Saldo simulado Sandbox por rede'
                    : ' · Leitura direta nas redes oficiais (sem tokens ponteados)'}
                </p>
              </div>
            </div>
            {onRefreshBalances && (
              <button
                type="button"
                onClick={onRefreshBalances}
                disabled={balancesLoading}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] disabled:opacity-50 transition-colors self-start sm:self-auto whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[var(--app-accent-fg)] ${balancesLoading ? 'animate-spin' : ''}`} />
                {balancesLoading ? 'Consultando redes...' : 'Atualizar saldos'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {(['USDC', 'USDT'] as TokenSymbol[]).map((symbol) => {
              const summary = tokenSummaries?.find((s) => s.symbol === symbol);
              const rateBrl = quote ? (symbol === 'USDC' ? quote.usdcBrl : quote.usdtBrl) : 0;
              const estBrlCents = summary ? estimateBrlCentsFromSmallest18(summary.totalSmallest18, rateBrl) : 0;

              return (
                <article
                  key={symbol}
                  className="h-full rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 flex flex-col gap-4"
                >
                  <header className="flex items-start justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <h3 className="text-xs font-medium text-[var(--app-text-muted)]">
                        Saldo {symbol} ({symbol === 'USDC' ? 'USD Coin nativo' : 'Tether USD oficial'})
                      </h3>
                      <p className="font-mono text-2xl font-semibold text-[var(--app-text)] tabular-nums">
                        {summary ? `${summary.totalFormatted} ${symbol}` : '—'}
                      </p>
                      <p className="font-mono text-xs text-[var(--app-text-muted)] tabular-nums">
                        {quote && summary ? `≈ ${formatBrlFromCents(estBrlCents)}` : '—'}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap ${
                        symbol === 'USDC'
                          ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
                          : 'bg-[var(--app-surface-alt)] text-[var(--app-text-muted)] border border-[var(--app-border)]'
                      }`}
                    >
                      {symbol === 'USDC' ? 'USDC Nativo' : 'USDT Oficial'}
                    </span>
                  </header>

                  {summary && (
                    <div className="border-t border-[var(--app-border)] pt-3 flex flex-col gap-2 text-xs">
                      {summary.perNetwork.map(({ networkKey, shortName, entry }) => (
                        <div key={networkKey} className="flex items-center justify-between gap-2 py-0.5">
                          <span className="text-[var(--app-text-muted)]">{shortName}</span>
                          {!entry.supported ? (
                            <span className="text-[11px] text-[var(--app-text-muted)] opacity-85 text-right">
                              Não suportado (sem emissor nativo)
                            </span>
                          ) : entry.status === 'error' ? (
                            <span className="text-[11px] text-amber-600 dark:text-amber-400">
                              Falha ao consultar RPC
                            </span>
                          ) : (
                            <span className="font-mono font-medium text-[var(--app-text)] tabular-nums">
                              {entry.formatted} {symbol}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <article
            aria-labelledby="gas-balances-heading"
            className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 flex flex-col gap-4"
          >
            <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Fuel className="h-4 w-4 shrink-0 text-[var(--app-accent-fg)] mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <h3 id="gas-balances-heading" className="text-sm font-semibold text-[var(--app-text)]">
                    Saldo de Gás por Rede (ETH e POL)
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--app-text-muted)]">
                    Assinaturas de login e autorização são gratuitas; envios e quitações consomem gás nativo na rede escolhida.
                  </p>
                </div>
              </div>
              {user.primaryAddress && (
                <button
                  type="button"
                  onClick={() => void handleCopyPrimaryAddress()}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] text-xs font-medium text-[var(--app-text)] hover:border-[var(--app-accent)] transition-colors self-start sm:self-auto whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedAddress ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Endereço copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[var(--app-accent-fg)]" />
                      Copiar endereço 0x
                    </>
                  )}
                </button>
              )}
            </header>

            <div className="border-t border-[var(--app-border)] pt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-0 lg:divide-x lg:divide-[var(--app-border)]">
              {MAINNET_NETWORKS.map((net) => {
                const netBal = walletBalances?.find((b) => b.networkKey === net.key);
                const nativeSymbol = netBal?.nativeSymbol ?? net.nativeCurrencySymbol;
                const nativeErr = netBal?.nativeStatus === 'error';
                const zeroGas = netBal ? isZeroWei(netBal.nativeBalanceWei) : false;

                return (
                  <div
                    key={net.key}
                    className="flex flex-col gap-1 lg:px-4 first:lg:pl-0 last:lg:pr-0"
                  >
                    <div className="flex items-center gap-1.5 text-xs text-[var(--app-text-muted)]">
                      <span className="font-medium text-[var(--app-text)]">{net.shortName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{nativeSymbol}</span>
                    </div>

                    <p className="font-mono text-base font-semibold text-[var(--app-text)] tabular-nums">
                      {!netBal
                        ? balancesLoading
                          ? '...'
                          : `— ${nativeSymbol}`
                        : nativeErr
                          ? `Falha RPC (${nativeSymbol})`
                          : `${formatTokenUnits(netBal.nativeBalanceWei, 18, 5)} ${nativeSymbol}`}
                    </p>

                    {nativeErr ? (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        Não foi possível consultar
                      </p>
                    ) : netBal && zeroGas ? (
                      <p className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Sem gás · deposite {nativeSymbol}
                      </p>
                    ) : (
                      <p className="text-[11px] text-[var(--app-text-muted)] tabular-nums">
                        Gás est. ~R$ {net.estimatedGasBrl.toFixed(2).replace('.', ',')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </article>
        </section>
      )}

      {/* Seção 2: 4 Cards de KPI */}
      <section aria-label="Indicadores principais" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
        <article className="h-full rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-5 flex flex-col justify-between gap-2">
          <h3 className="text-xs font-medium text-[var(--app-text-muted)]">Cotação USD / BRL</h3>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-lg sm:text-xl font-semibold text-[var(--app-text)] tabular-nums">
              {quote ? `R$ ${quote.usdBrl.toFixed(4).replace('.', ',')}` : '—'}
            </p>
            <p className="text-[11px] text-[var(--app-text-muted)] tabular-nums">
              {quote?.circuitBreakerActive ? (
                <span className="font-medium text-red-600 dark:text-red-400">Bloqueada (circuit breaker)</span>
              ) : (
                `${quote?.sources.length ?? 0} fontes · Div. ${quote?.divergencePct.toFixed(2)}%`
              )}
            </p>
          </div>
        </article>

        <article className="h-full rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-5 flex flex-col justify-between gap-2">
          <h3 className="text-xs font-medium text-[var(--app-text-muted)]">Fatura de Taxas em Aberto</h3>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-lg sm:text-xl font-semibold text-[var(--app-text)] tabular-nums">
              {user ? formatBrlFromCents(openInvoiceBrlCents) : '—'}
            </p>
            <p className="font-mono text-[11px] text-[var(--app-text-muted)] tabular-nums">
              {user ? formatUsdFromMicros(openInvoiceUsdMicros) : 'Requer carteira conectada'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('invoices')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--app-accent-fg)] hover:underline self-start cursor-pointer"
          >
            {user ? 'Quitar fatura' : 'Ver faturas e regras'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </article>

        <article className="h-full rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-5 flex flex-col justify-between gap-2">
          <h3 className="text-xs font-medium text-[var(--app-text-muted)]">Disponível em 24h (Envio)</h3>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-lg sm:text-xl font-semibold text-[var(--app-text)] tabular-nums">
              {user ? formatBrlFromCents(available24h) : '—'}
            </p>
            <p className="text-[11px] text-[var(--app-text-muted)] tabular-nums">
              {user
                ? `Nível ${user.tier} · Teto ${limits ? formatBrlFromCents(limits.sendLimits.h24BrlCents) : '—'}`
                : 'Inicia em N0 · Veja níveis disponíveis'}
            </p>
          </div>
        </article>

        <article className="h-full rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-5 flex flex-col justify-between gap-2">
          <h3 className="text-xs font-medium text-[var(--app-text-muted)]">Cobranças Pendentes</h3>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-lg sm:text-xl font-semibold text-[var(--app-text)] tabular-nums">
              {user ? pendingChargesCount : '—'}
            </p>
            <p className="text-[11px] text-[var(--app-text-muted)]">
              {user ? 'Vínculos mútuos ativos' : 'Disponível após conectar carteira'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('charges')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--app-accent-fg)] hover:underline self-start cursor-pointer"
          >
            Abrir caixa
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </article>
      </section>

      {/* Seção 3: Ações Rápidas (Grid 2x2 no desktop / 1 col no mobile) */}
      <section aria-labelledby="actions-heading" className="flex flex-col gap-3">
        <h2 id="actions-heading" className="font-display text-base font-semibold text-[var(--app-text)]">
          Ações Rápidas
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('send')}
            className="min-h-[48px] rounded-xl bg-[var(--app-accent)] text-white hover:bg-[var(--app-accent-hover)] px-4 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium">
              <ArrowUpRight className="h-4 w-4 shrink-0" />
              Enviar USDC ou USDT em R$
            </span>
            <ChevronRight className="h-4 w-4 opacity-80 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('charges')}
            className="min-h-[48px] rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] px-4 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium">
              <Receipt className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
              Cobrar usuário vinculado
            </span>
            <ChevronRight className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('links')}
            className="min-h-[48px] rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] px-4 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium">
              <Link2 className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
              Novo vínculo
            </span>
            <ChevronRight className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('contacts')}
            className="min-h-[48px] rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] px-4 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium">
              <Users className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
              Novo contato
            </span>
            <ChevronRight className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" />
          </button>
        </div>
      </section>

      {/* Seção 4: Transferências Recentes + Redes Oficiais */}
      <section aria-labelledby="transfers-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="transfers-heading" className="font-display text-base font-semibold text-[var(--app-text)]">
            Transferências Recentes
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs font-medium text-[var(--app-accent-fg)] hover:underline cursor-pointer"
          >
            Ver histórico completo
          </button>
        </div>

        {recentTransfers.length === 0 ? (
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] py-10 px-6 text-center">
            <p className="text-sm font-medium text-[var(--app-text)]">
              {user ? 'Nenhum envio registrado ainda' : 'Conecte sua carteira para visualizar seus envios'}
            </p>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              {user
                ? 'Cadastre um contato ou utilize um vínculo mútuo para realizar seu primeiro envio em USDC ou USDT.'
                : 'Você pode simular valores na aba Enviar ou conhecer as regras de limites antes de conectar sua carteira pelo topo da tela.'}
            </p>
            {user && (
              <button
                type="button"
                onClick={() => onNavigate('send')}
                className="mt-4 inline-flex items-center justify-center min-h-[44px] rounded-lg bg-[var(--app-accent)] px-5 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] cursor-pointer"
              >
                Iniciar primeiro envio
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Lista de cards no Mobile */}
            <div className="flex flex-col gap-3 lg:hidden">
              {recentTransfers.slice(0, 6).map((tr) => (
                <article
                  key={tr.id}
                  className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--app-text)] truncate">
                      {tr.recipient_nickname}
                    </span>
                    <span className="font-mono text-sm font-semibold text-[var(--app-text)] tabular-nums shrink-0">
                      {formatBrlFromCents(tr.brl_cents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[var(--app-text-muted)] tabular-nums truncate">
                      {formatTokenUnits(tr.amount_smallest, tr.token_decimals)} {tr.token} · {tr.network} ·{' '}
                      {new Date(tr.created_at).toLocaleDateString('pt-BR')}
                    </span>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded shrink-0 ${
                        tr.status === 'confirmada'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : tr.status === 'falhou'
                            ? 'bg-red-500/15 text-red-700 dark:text-red-400'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {tr.status === 'confirmada' ? 'Confirmada' : tr.status === 'falhou' ? 'Falhou' : 'Pendente'}
                    </span>
                  </div>
                </article>
              ))}
            </div>

            {/* Tabela no Desktop */}
            <div className="hidden lg:block rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[var(--app-surface-alt)] border-b border-[var(--app-border)]">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-xs font-medium text-[var(--app-text-muted)]">Data / Hora</th>
                    <th scope="col" className="px-4 py-3 text-xs font-medium text-[var(--app-text-muted)]">Destinatário</th>
                    <th scope="col" className="px-4 py-3 text-xs font-medium text-[var(--app-text-muted)]">Rede</th>
                    <th scope="col" className="px-4 py-3 text-xs font-medium text-[var(--app-text-muted)] text-right">Ativo</th>
                    <th scope="col" className="px-4 py-3 text-xs font-medium text-[var(--app-text-muted)] text-right">Valor em R$</th>
                    <th scope="col" className="px-4 py-3 text-xs font-medium text-[var(--app-text-muted)] text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)] text-sm">
                  {recentTransfers.slice(0, 6).map((tr) => (
                    <tr key={tr.id} className="hover:bg-[var(--app-surface-alt)]/60 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-[var(--app-text-muted)] tabular-nums">
                        {new Date(tr.created_at).toLocaleString('pt-BR')}
                      </td>
                      <td className="px-4 py-3 font-medium text-[var(--app-text)]">{tr.recipient_nickname}</td>
                      <td className="px-4 py-3 text-xs text-[var(--app-text-muted)] capitalize">{tr.network}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[var(--app-text)] tabular-nums">
                        {formatTokenUnits(tr.amount_smallest, tr.token_decimals)} {tr.token}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium text-[var(--app-text)] tabular-nums">
                        {formatBrlFromCents(tr.brl_cents)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded ${
                            tr.status === 'confirmada'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : tr.status === 'falhou'
                                ? 'bg-red-500/15 text-red-700 dark:text-red-400'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {tr.status === 'confirmada' ? 'Confirmada' : tr.status === 'falhou' ? 'Falhou' : 'Pendente'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Redes e tokens oficiais suportados */}
      <section className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--app-border)]">
          <h2 className="text-sm font-semibold text-[var(--app-text)]">Redes e tokens oficiais (Sem bridged)</h2>
          <span className="text-xs text-[var(--app-text-muted)]">Verificado 27/11/2026</span>
        </div>
        <div className="mt-2 divide-y divide-[var(--app-border)] text-xs">
          {MAINNET_NETWORKS.map((net) => {
            const tokenNames = Object.values(net.tokens)
              .map((t) => `${t?.symbol} (${t?.decimals} dec)`)
              .join(' · ');
            return (
              <div key={net.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <span className="font-medium text-[var(--app-text)]">{net.name}</span>
                  <span className="mx-1.5 text-[var(--app-text-muted)]">/</span>
                  <span className="text-[var(--app-text-muted)]">Chain {net.chainId}</span>
                </div>
                <div className="font-mono text-[var(--app-text)] tabular-nums">{tokenNames}</div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
