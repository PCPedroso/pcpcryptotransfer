import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Fuel, ShieldCheck, X } from 'lucide-react';
import { MAINNET_NETWORKS, getNetworkConfig, type NetworkKey, type TokenSymbol } from '../../shared/networks.ts';
import {
  TIER_CYCLE_META,
  formatBrlFromCents,
  formatTokenUnits,
  formatUsdFromMicros,
  type LimitUsageSummary,
  type QuoteSnapshot,
} from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import {
  executeDirectErc20Transfer,
  readWalletNetworkBalances,
  signTypedDataWithWallet,
  type ConnectedWalletState,
  type NetworkWalletBalances,
} from '../lib/wallet.ts';

export interface InvoiceItem {
  id: string;
  period_start: string;
  period_end: string;
  due_at: string;
  total_usd_micros: number;
  total_brl_cents: number;
  paid_usd_micros: number;
  paid_brl_cents: number;
  status: 'aberta' | 'fechada' | 'paga' | 'vencida';
}

export interface FeeEntryItem {
  id: string;
  op_type: 'send' | 'charge';
  op_id: string;
  base_brl_cents: number;
  bps: number;
  fee_usd_micros: number;
  rate_usd_brl: number;
  fee_brl_cents: number;
  status: string;
  created_at: string;
}

interface Props {
  wallet?: ConnectedWalletState | null;
  walletBalances?: NetworkWalletBalances[];
  invoices: InvoiceItem[];
  feeEntries: FeeEntryItem[];
  reconciliation: {
    ledgerTotalUsdMicros: number;
    invoicesTotalUsdMicros: number;
    diffUsdMicros: number;
    balanced: boolean;
  } | null;
  limits: LimitUsageSummary | null;
  quote: QuoteSnapshot | null;
  onRefresh: () => Promise<void>;
}

const STEP_UP_TYPES = {
  StepUpAction: [
    { name: 'action', type: 'string' },
    { name: 'target', type: 'string' },
    { name: 'nonce', type: 'string' },
    { name: 'timestamp', type: 'uint256' },
  ],
} as const;

export function InvoicesPage({
  wallet = null,
  walletBalances,
  invoices,
  feeEntries,
  reconciliation,
  limits,
  quote,
  onRefresh,
}: Props) {
  const [payingInv, setPayingInv] = useState<InvoiceItem | null>(null);
  const [payNet, setPayNet] = useState<NetworkKey>('base');
  const [payTok, setPayTok] = useState<TokenSymbol>('USDC');
  const [payBrlText, setPayBrlText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [fetchedPayBalance, setFetchedPayBalance] = useState<NetworkWalletBalances | null>(null);
  const [loadingPayBalance, setLoadingPayBalance] = useState(false);

  const cachedPayBalance = useMemo(
    () => walletBalances?.find((b) => b.networkKey === payNet) ?? null,
    [walletBalances, payNet]
  );
  const activePayBalance = fetchedPayBalance ?? cachedPayBalance;
  const payNetConfig = getNetworkConfig(payNet);
  const payGasSymbol = activePayBalance?.nativeSymbol ?? payNetConfig?.nativeCurrencySymbol ?? 'ETH';
  const hasZeroPayGas = useMemo(() => {
    if (!wallet || !activePayBalance || activePayBalance.nativeStatus === 'error') return false;
    try {
      return BigInt(activePayBalance.nativeBalanceWei) === 0n;
    } catch {
      return false;
    }
  }, [wallet, activePayBalance]);

  useEffect(() => {
    setFetchedPayBalance(null);
    if (!payingInv || !wallet || cachedPayBalance) return;
    let active = true;
    setLoadingPayBalance(true);
    void readWalletNetworkBalances(wallet, payNet)
      .then((res) => {
        if (active) setFetchedPayBalance(res);
      })
      .finally(() => {
        if (active) setLoadingPayBalance(false);
      });
    return () => {
      active = false;
    };
  }, [payingInv, wallet, payNet, cachedPayBalance]);

  const cycleMeta = limits ? TIER_CYCLE_META[limits.tier] : TIER_CYCLE_META.N0;
  const oldestOpenFee = feeEntries.find((e) => e.status === 'aberta' || e.status === 'em_fatura');
  const oldestAgeDays = oldestOpenFee
    ? Math.floor((Date.now() - new Date(oldestOpenFee.created_at).getTime()) / 86400_000)
    : 0;

  const primaryOpenInvoice =
    invoices.find((inv) => inv.status !== 'paga' && inv.total_usd_micros - inv.paid_usd_micros > 0) ?? null;
  const primaryRemainingBrl = primaryOpenInvoice
    ? Math.max(0, primaryOpenInvoice.total_brl_cents - primaryOpenInvoice.paid_brl_cents)
    : 0;
  const primaryRemainingUsd = primaryOpenInvoice
    ? Math.max(0, primaryOpenInvoice.total_usd_micros - primaryOpenInvoice.paid_usd_micros)
    : 0;

  function openSettleModal(inv: InvoiceItem) {
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para quitar faturas.');
      return;
    }
    const remaining = Math.max(100, inv.total_brl_cents - inv.paid_brl_cents);
    setPayingInv(inv);
    setPayBrlText((remaining / 100).toFixed(2).replace('.', ','));
    setPayNet('base');
    setPayTok('USDC');
    setError(null);
  }

  async function handleSettle(e: React.FormEvent) {
    e.preventDefault();
    if (!payingInv) return;
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para assinar a quitação.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const brlCentsToPay = Math.round(Number(payBrlText.replace(/\./g, '').replace(',', '.')) * 100);
      if (!Number.isFinite(brlCentsToPay) || brlCentsToPay <= 0) {
        throw new Error('Informe um valor válido em R$.');
      }

      const netCfg = getNetworkConfig(payNet)!;
      const tokCfg = netCfg.tokens[payTok];
      if (!tokCfg) {
        throw new Error(`Token ${payTok} não disponível na rede ${netCfg.name}.`);
      }

      const rate = quote?.usdBrl ?? 5.75;
      const usdMicros = Math.max(10_000, Math.round(((brlCentsToPay / 100) / rate) * 1_000_000));
      const amountSmallest = ((BigInt(usdMicros) * 10n ** BigInt(tokCfg.decimals)) / 1_000_000n).toString();

      const nonce = crypto.randomUUID();
      const timestamp = Math.floor(Date.now() / 1000);
      const stepUpSig = await signTypedDataWithWallet(wallet, {
        domain: { name: 'PCP Crypto Transfer', version: '1', chainId: wallet.chainId },
        types: STEP_UP_TYPES,
        primaryType: 'StepUpAction',
        message: {
          action: 'quitar_fatura',
          target: payingInv.id,
          nonce,
          timestamp: BigInt(timestamp),
        },
      });

      const txHash = await executeDirectErc20Transfer({
        wallet,
        networkKey: payNet,
        tokenSymbol: payTok,
        to: netCfg.treasuryAddress,
        amountSmallest,
      });

      await apiRequest(`/invoices/${payingInv.id}/payments`, {
        method: 'POST',
        body: {
          network: payNet,
          token: payTok,
          brlCentsToPay,
          txHash,
          stepUp: {
            chainId: wallet.chainId,
            nonce,
            timestamp,
            signature: stepUpSig,
          },
        },
      });

      setPayingInv(null);
      setFeedback('Quitação registrada e abatida nos lançamentos mais antigos (FIFO).');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao quitar fatura.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Resumo da fatura aberta em destaque */}
      {primaryOpenInvoice && (
        <section
          aria-labelledby="invoice-summary-heading"
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 lg:p-6 flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-[var(--app-text-muted)]">
                Ciclo {new Date(primaryOpenInvoice.period_start).toLocaleDateString('pt-BR')} a{' '}
                {new Date(primaryOpenInvoice.period_end).toLocaleDateString('pt-BR')} · Vencimento{' '}
                {new Date(primaryOpenInvoice.due_at).toLocaleDateString('pt-BR')}
              </span>
              <h2 id="invoice-summary-heading" className="font-display text-lg font-semibold text-[var(--app-text)]">
                Fatura em Aberto
              </h2>
            </div>
            <span
              className={`text-xs font-medium px-2.5 py-1 rounded-md capitalize shrink-0 ${
                primaryOpenInvoice.status === 'vencida'
                  ? 'bg-red-500/15 text-red-700 dark:text-red-400'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
              }`}
            >
              {primaryOpenInvoice.status === 'vencida' ? 'Vencida' : 'Em aberto'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)]">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-[var(--app-text-muted)]">Saldo devedor acumulado</span>
              <span className="font-mono text-2xl font-semibold text-[var(--app-text)] tabular-nums">
                {formatBrlFromCents(primaryRemainingBrl)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 sm:text-right">
              <span className="text-[11px] text-[var(--app-text-muted)]">Equivalente em micro-USD</span>
              <span className="font-mono text-base font-medium text-[var(--app-text)] tabular-nums">
                {formatUsdFromMicros(primaryRemainingUsd)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openSettleModal(primaryOpenInvoice)}
            className="w-full sm:w-auto sm:self-start inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg bg-[var(--app-accent)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] transition-colors cursor-pointer"
          >
            <CreditCard className="h-4 w-4" />
            Quitar fatura em 1 toque
          </button>
        </section>
      )}

      {/* Regras do ciclo e travas */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">1. Trava de valor pendente</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--app-text)] tabular-nums">
            {formatBrlFromCents(limits?.pendingFeeBrlCents ?? 0)}{' '}
            <span className="text-xs font-normal text-[var(--app-text-muted)]">
              / {formatBrlFromCents(cycleMeta.pendingFeeCapBrlCents)}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[var(--app-text-muted)]">
            Teto de 1% do limite mensal do nível {cycleMeta.label}.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">2. Ciclo de fechamento</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--app-text)] tabular-nums">
            {cycleMeta.invoiceCloseDays} dias{' '}
            <span className="text-xs font-normal text-[var(--app-text-muted)]">
              (+{cycleMeta.invoicePayGraceDays}d p/ pagar)
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[var(--app-text-muted)]">
            Corte às 23:59 (America/Sao_Paulo). Sem juros ou multa por atraso.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">3. Idade máxima da taxa</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--app-text)] tabular-nums">
            {oldestAgeDays} dias{' '}
            <span className="text-xs font-normal text-[var(--app-text-muted)]">/ {cycleMeta.maxFeeAgeDays} dias</span>
          </div>
          <p className="mt-1.5 text-xs text-[var(--app-text-muted)]">
            2 faturas vencidas em 6 meses rebaixam o nível e travam promoções por 90 dias.
          </p>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Histórico de faturas */}
      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 lg:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--app-border)] pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--app-text)]">Faturas de taxas</h2>
            <p className="text-xs text-[var(--app-text-muted)]">
              Você pode quitar parcial ou totalmente a qualquer momento enviando para o tesouro oficial.
            </p>
          </div>
          {reconciliation && (
            <div className="flex items-center gap-1.5 text-xs text-[var(--app-text-muted)]">
              <CheckCircle2 className={`h-4 w-4 ${reconciliation.balanced ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'}`} />
              <span>
                Conciliação diária: {reconciliation.balanced ? 'Livro e faturas balanceados' : 'Divergência detectada'}
              </span>
            </div>
          )}
        </div>

        {invoices.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--app-text-muted)]">
            {wallet
              ? 'Nenhuma fatura gerada ainda. Taxas só são lançadas quando envios ou cobranças confirmam na rede.'
              : 'Conecte sua carteira Web3 para visualizar faturas de taxas associadas ao seu endereço.'}
          </div>
        ) : (
          <div className="mt-2 divide-y divide-[var(--app-border)]">
            {invoices.map((inv) => {
              const remainingBrl = Math.max(0, inv.total_brl_cents - inv.paid_brl_cents);
              const remainingUsd = Math.max(0, inv.total_usd_micros - inv.paid_usd_micros);
              return (
                <div key={inv.id} className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium text-[var(--app-text)]">
                      <span>
                        Ciclo {new Date(inv.period_start).toLocaleDateString('pt-BR')} a{' '}
                        {new Date(inv.period_end).toLocaleDateString('pt-BR')}
                      </span>
                      <span className="text-xs text-[var(--app-text-muted)]">·</span>
                      <span
                        className={`text-xs font-semibold ${
                          inv.status === 'paga'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : inv.status === 'vencida'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {inv.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--app-text-muted)]">
                      Vencimento: {new Date(inv.due_at).toLocaleDateString('pt-BR')} · Total:{' '}
                      {formatBrlFromCents(inv.total_brl_cents)} ({formatUsdFromMicros(inv.total_usd_micros)}) · Pago:{' '}
                      {formatBrlFromCents(inv.paid_brl_cents)}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                    <div className="sm:text-right font-mono tabular-nums">
                      <div className="text-sm font-semibold text-[var(--app-text)]">
                        {formatBrlFromCents(remainingBrl)}
                      </div>
                      <div className="text-[11px] text-[var(--app-text-muted)]">{formatUsdFromMicros(remainingUsd)} em aberto</div>
                    </div>

                    {inv.status !== 'paga' && remainingUsd > 0 && (
                      <button
                        type="button"
                        onClick={() => openSettleModal(inv)}
                        className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] whitespace-nowrap cursor-pointer"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Extrato detalhado de taxas — Cards no Mobile / Tabela no Desktop */}
      <section aria-labelledby="ledger-heading" className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
          <h2 id="ledger-heading" className="font-display text-base font-semibold text-[var(--app-text)]">
            Livro de taxas (Lançamentos imutáveis)
          </h2>
          <p className="text-xs text-[var(--app-text-muted)]">
            Envio: 0,50% (piso US$ 0,05 / teto US$ 5,00) · Cobrança: 1,00% do cobrador.
          </p>
        </div>

        {feeEntries.length === 0 ? (
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] py-10 text-center text-sm text-[var(--app-text-muted)]">
            Nenhum lançamento de taxa ainda.
          </div>
        ) : (
          <>
            {/* Cards no Mobile */}
            <div className="flex flex-col gap-3 lg:hidden">
              {feeEntries.map((fe) => (
                <article
                  key={fe.id}
                  className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--app-text)]">
                      {fe.op_type === 'send' ? 'Envio simples' : 'Cobrança recebida'}
                    </span>
                    <span className="font-mono text-sm font-semibold text-[var(--app-text)] tabular-nums">
                      {formatBrlFromCents(fe.fee_brl_cents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--app-text-muted)] tabular-nums">
                    <span>
                      {new Date(fe.created_at).toLocaleDateString('pt-BR')} · {(fe.bps / 100).toFixed(2)}% s/{' '}
                      {formatBrlFromCents(fe.base_brl_cents)}
                    </span>
                    <span>{formatUsdFromMicros(fe.fee_usd_micros)}</span>
                  </div>
                </article>
              ))}
            </div>

            {/* Tabela no Desktop */}
            <div className="hidden lg:block rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[var(--app-surface-alt)] border-b border-[var(--app-border)] text-[var(--app-text-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Data</th>
                    <th className="px-4 py-3 font-medium">Operação</th>
                    <th className="px-4 py-3 font-medium text-right">Base (R$)</th>
                    <th className="px-4 py-3 font-medium text-right">Taxa (bps)</th>
                    <th className="px-4 py-3 font-medium text-right">Valor Taxa</th>
                    <th className="px-4 py-3 font-medium text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]">
                  {feeEntries.map((fe) => (
                    <tr key={fe.id} className="hover:bg-[var(--app-surface-alt)]/60 transition-colors">
                      <td className="px-4 py-3 font-mono text-[var(--app-text-muted)] tabular-nums">
                        {new Date(fe.created_at).toLocaleString('pt-BR')}
                      </td>
                      <td className="px-4 py-3 font-medium text-[var(--app-text)]">
                        {fe.op_type === 'send' ? 'Envio simples' : 'Cobrança recebida'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[var(--app-text)]">
                        {formatBrlFromCents(fe.base_brl_cents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[var(--app-text-muted)]">
                        {(fe.bps / 100).toFixed(2)}% ({fe.bps} bps)
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-[var(--app-text)] tabular-nums whitespace-nowrap">
                        {formatBrlFromCents(fe.fee_brl_cents)} · {formatUsdFromMicros(fe.fee_usd_micros)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium capitalize text-[var(--app-text-muted)]">
                        {fe.status.replace('_', ' ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {payingInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleSettle} className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-[var(--app-border)] pb-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--app-text)]">Quitar fatura ao Tesouro</h3>
                <p className="text-xs text-[var(--app-text-muted)]">
                  Pagamento direto da sua carteira registrada para o multisig do tesouro.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingInv(null)}
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--app-text-muted)]">Rede e Token aceitos</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <select
                  value={payNet}
                  onChange={(e) => {
                    const next = e.target.value as NetworkKey;
                    setPayNet(next);
                    const cfg = getNetworkConfig(next);
                    const toks = cfg ? (Object.keys(cfg.tokens) as TokenSymbol[]) : ['USDC' as TokenSymbol];
                    if (!toks.includes(payTok)) setPayTok(toks[0]);
                  }}
                  className="min-h-[44px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
                >
                  {MAINNET_NETWORKS.map((n) => (
                    <option key={n.key} value={n.key}>
                      {n.name}
                    </option>
                  ))}
                </select>
                <select
                  value={payTok}
                  onChange={(e) => setPayTok(e.target.value as TokenSymbol)}
                  className="min-h-[44px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
                >
                  {Object.keys(getNetworkConfig(payNet)?.tokens ?? {}).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--app-text-muted)]">Valor a quitar em R$ (parcial ou total)</label>
              <input
                type="text"
                required
                value={payBrlText}
                onChange={(e) => setPayBrlText(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-sm text-[var(--app-text)]"
              />
            </div>

            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3 text-xs text-[var(--app-text-muted)] space-y-2">
              <div className="flex items-center gap-1.5 font-medium text-[var(--app-text)]">
                <ShieldCheck className="h-4 w-4 text-[var(--app-accent-fg)]" />
                Tesouro oficial ({payNetConfig?.name})
              </div>
              <div className="break-all font-mono text-[11px]">{payNetConfig?.treasuryAddress}</div>
              <div className="border-t border-[var(--app-border)] pt-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[var(--app-text-muted)]">
                    <Fuel className="h-3.5 w-3.5 text-[var(--app-accent-fg)] shrink-0" aria-hidden="true" />
                    Saldo de gás ({payGasSymbol})
                  </span>
                  <span className="font-mono font-medium text-[var(--app-text)] tabular-nums">
                    {activePayBalance?.nativeStatus === 'error'
                      ? 'Falha ao consultar'
                      : activePayBalance
                        ? `${formatTokenUnits(activePayBalance.nativeBalanceWei, 18, 5)} ${payGasSymbol}`
                        : loadingPayBalance
                          ? '...'
                          : `— ${payGasSymbol}`}
                  </span>
                </div>
                {hasZeroPayGas && (
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Sem saldo de {payGasSymbol} para taxa de gás nesta rede.
                  </p>
                )}
              </div>
              <p className="text-[11px]">
                Pagamento a maior fica como crédito para a próxima fatura; nunca há devolução automática.
              </p>
            </div>

            {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] rounded-lg bg-[var(--app-accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Assinando EIP-712 e enviando...' : 'Assinar step-up e transferir ao Tesouro'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
