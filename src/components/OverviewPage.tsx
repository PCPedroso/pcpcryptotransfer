import { ArrowUpRight, FileText, Link2, Receipt, ShieldAlert, Users } from 'lucide-react';
import { MAINNET_NETWORKS } from '../../shared/networks.ts';
import {
  formatBrlFromCents,
  formatTokenUnits,
  formatUsdFromMicros,
  shortenAddress,
  type LimitUsageSummary,
  type QuoteSnapshot,
  type UserProfile,
} from '../../shared/types.ts';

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
  user: UserProfile;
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
  onNavigate: (section: AppSection) => void;
}

export function OverviewPage({
  user,
  quote,
  limits,
  pendingChargesCount,
  openInvoiceBrlCents,
  openInvoiceUsdMicros,
  recentTransfers,
  onNavigate,
}: Props) {
  const available24h = limits
    ? Math.max(0, limits.sendLimits.h24BrlCents - limits.sendLimits.used24hBrlCents)
    : 0;

  return (
    <div className="space-y-8">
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
            className="shrink-0 whitespace-nowrap rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
          >
            Ver Faturas
          </button>
        </div>
      )}

      {/* Faixa de 4 métricas principais */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">Cotação USD / BRL (Referência)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[var(--app-text)] tabular-nums">
            {quote ? `R$ ${quote.usdBrl.toFixed(4).replace('.', ',')}` : '—'}
          </div>
          <div className="mt-2 text-xs text-[var(--app-text-muted)] tabular-nums">
            {quote?.circuitBreakerActive ? (
              <span className="font-medium text-red-600 dark:text-red-400">Bloqueada (circuit breaker)</span>
            ) : (
              <span>
                {quote?.sources.length ?? 0} fontes · Div. {quote?.divergencePct.toFixed(2)}%
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">Fatura de Taxas em Aberto</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[var(--app-text)] tabular-nums">
            {formatBrlFromCents(openInvoiceBrlCents)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[var(--app-text-muted)] tabular-nums">
            <span>{formatUsdFromMicros(openInvoiceUsdMicros)}</span>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="font-medium text-[var(--app-accent-fg)] hover:underline"
            >
              Quitar fatura
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">Disponível em 24h (Envio)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[var(--app-text)] tabular-nums">
            {formatBrlFromCents(available24h)}
          </div>
          <div className="mt-2 text-xs text-[var(--app-text-muted)] tabular-nums">
            Nível {user.tier} · Teto diário {limits ? formatBrlFromCents(limits.sendLimits.h24BrlCents) : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">Cobranças Recebidas Pendentes</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[var(--app-text)] tabular-nums">
            {pendingChargesCount}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[var(--app-text-muted)]">
            <span>Vínculos mútuos ativos</span>
            <button
              type="button"
              onClick={() => onNavigate('charges')}
              className="font-medium text-[var(--app-accent-fg)] hover:underline"
            >
              Abrir caixa
            </button>
          </div>
        </div>
      </div>

      {/* Ações principais e atividade recente */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
            <h2 className="text-base font-semibold text-[var(--app-text)]">Ações rápidas</h2>
            <p className="mt-1 text-sm text-[var(--app-text-muted)]">
              Todas as transferências são assinadas diretamente pela sua carteira, sem custódia nem contrato intermediário no MVP.
            </p>
            <div className="mt-5 grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('send')}
                className="flex items-center justify-between rounded-lg bg-[var(--app-accent)] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-[var(--app-accent-hover)]"
              >
                <span className="flex items-center gap-2.5">
                  <ArrowUpRight className="h-4 w-4" />
                  Enviar USDC ou USDT em R$
                </span>
                <span className="text-xs text-white/80">Taxa 0,50% na fatura</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('charges')}
                className="flex items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-3 text-sm font-medium text-[var(--app-text)] transition-colors hover:border-[var(--app-accent)] hover:bg-[var(--app-surface-alt)]"
              >
                <span className="flex items-center gap-2.5">
                  <Receipt className="h-4 w-4 text-[var(--app-accent-fg)]" />
                  Cobrar usuário vinculado (QR / Link)
                </span>
                <span className="text-xs text-[var(--app-text-muted)]">Taxa 1,00% do cobrador</span>
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('links')}
                  className="flex items-center gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2.5 text-sm font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                >
                  <Link2 className="h-4 w-4 text-[var(--app-text-muted)]" />
                  Novo vínculo
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('contacts')}
                  className="flex items-center gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2.5 text-sm font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                >
                  <Users className="h-4 w-4 text-[var(--app-text-muted)]" />
                  Novo contato
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--app-text)]">Redes e tokens oficiais (Sem bridged)</h2>
              <span className="text-xs text-[var(--app-text-muted)]">Verificado 27/11/2026</span>
            </div>
            <div className="mt-3 divide-y divide-[var(--app-border)] text-xs">
              {MAINNET_NETWORKS.map((net) => {
                const tokenNames = Object.values(net.tokens)
                  .map((t) => `${t?.symbol} (${t?.decimals} dec)`)
                  .join(' · ');
                return (
                  <div key={net.key} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="font-medium text-[var(--app-text)]">{net.name}</span>
                      <span className="mx-1.5 text-[var(--app-text-muted)]">/</span>
                      <span className="text-[var(--app-text-muted)]">Chain {net.chainId}</span>
                    </div>
                    <div className="font-mono text-[var(--app-text)]">{tokenNames}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] pb-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--app-text)]">Envios recentes</h2>
                <p className="text-xs text-[var(--app-text-muted)]">
                  Conta {shortenAddress(user.primaryAddress)} · Valores em R$ informados na cotação do momento
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="flex items-center gap-1.5 text-xs font-medium text-[var(--app-accent-fg)] hover:underline"
              >
                <FileText className="h-3.5 w-3.5" />
                Histórico completo
              </button>
            </div>

            {recentTransfers.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-medium text-[var(--app-text)]">Nenhum envio registrado ainda</p>
                <p className="mt-1 text-xs text-[var(--app-text-muted)]">
                  Cadastre um contato ou utilize um vínculo mútuo para realizar seu primeiro envio em USDC ou USDT.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('send')}
                  className="mt-4 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)]"
                >
                  Iniciar primeiro envio
                </button>
              </div>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--app-border)] text-xs font-medium text-[var(--app-text-muted)]">
                      <th className="py-2.5 pr-3">Destinatário</th>
                      <th className="py-2.5 px-3">Rede / Token</th>
                      <th className="py-2.5 px-3 text-right">Valor</th>
                      <th className="py-2.5 pl-3 text-right">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]">
                    {recentTransfers.slice(0, 6).map((tr) => (
                      <tr key={tr.id} className="hover:bg-[var(--app-surface-alt)]/60">
                        <td className="py-3 pr-3">
                          <div className="font-medium text-[var(--app-text)]">{tr.recipient_nickname}</div>
                          <div className="text-xs text-[var(--app-text-muted)]">
                            {new Date(tr.created_at).toLocaleString('pt-BR')}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-[var(--app-text-muted)]">
                          <span className="capitalize">{tr.network}</span> · {tr.token}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="font-medium text-[var(--app-text)]">{formatBrlFromCents(tr.brl_cents)}</div>
                          <div className="text-xs text-[var(--app-text-muted)]">
                            {formatTokenUnits(tr.amount_smallest, tr.token_decimals)} {tr.token}
                          </div>
                        </td>
                        <td className="py-3 pl-3 text-right text-xs font-medium">
                          {tr.status === 'confirmada' ? (
                            <span className="text-emerald-600 dark:text-emerald-400">Confirmada</span>
                          ) : tr.status === 'falhou' ? (
                            <span className="text-red-600 dark:text-red-400">Falhou</span>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400">Pendente</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
