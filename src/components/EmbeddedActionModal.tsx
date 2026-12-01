import { useEffect, useState } from 'react';
import { AlertTriangle, Fuel, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { getNetworkConfig } from '../../shared/networks.ts';
import { formatTokenUnits, shortenAddress, type EmbeddedWalletStatus } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import type { EmbeddedActionRequest, NetworkWalletBalances } from '../lib/wallet.ts';

interface Props {
  open: boolean;
  request: EmbeddedActionRequest | null;
  embeddedStatus: EmbeddedWalletStatus | null;
  walletBalances?: NetworkWalletBalances[];
  onCancel: () => void;
  onConfirm: (nextStatus?: EmbeddedWalletStatus) => void;
  onOpenSettings?: () => void;
}

export function EmbeddedActionModal({
  open,
  request,
  embeddedStatus,
  walletBalances,
  onCancel,
  onConfirm,
  onOpenSettings,
}: Props) {
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgotHelp, setShowForgotHelp] = useState(false);

  useEffect(() => {
    if (!open) {
      setPin('');
      setError(null);
      setSubmitting(false);
      setShowForgotHelp(false);
    }
  }, [open, request]);

  if (!open || !request) return null;

  const requiresPin = Boolean(embeddedStatus?.hasPin && !embeddedStatus?.pinUnlocked);
  const net = request.networkKey ? getNetworkConfig(request.networkKey) : null;
  const netGasBalance = request.networkKey
    ? walletBalances?.find((b) => b.networkKey === request.networkKey) ?? null
    : null;
  const isZeroGas = (() => {
    if (!netGasBalance || netGasBalance.nativeStatus === 'error') return false;
    try {
      return BigInt(netGasBalance.nativeBalanceWei) === 0n;
    } catch {
      return false;
    }
  })();

  async function handleConfirm() {
    setError(null);
    if (requiresPin) {
      if (!pin.trim()) {
        setError('Informe seu PIN para desbloquear e autorizar esta operação.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiRequest<{ ok: boolean; status: EmbeddedWalletStatus }>(
          '/wallet/embedded/unlock',
          {
            method: 'POST',
            body: { pin },
          }
        );
        setPin('');
        onConfirm(res.status);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível validar o PIN.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    onConfirm();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="embedded-action-title"
        className="w-full max-w-md rounded-t-2xl sm:rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 shadow-xl text-[var(--app-text)] space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--app-accent)]/30 bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]">
              {requiresPin ? <Lock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            </div>
            <div>
              <h2 id="embedded-action-title" className="text-base font-semibold">
                {request.title}
              </h2>
              <p className="text-xs text-[var(--app-text-muted)]">Carteira Google Integrada</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Fechar confirmação"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-sm text-[var(--app-text)] leading-relaxed">{request.description}</p>

        {request.kind === 'transfer-erc20' && (
          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--app-text-muted)]">Valor</span>
              <span className="font-mono font-semibold text-[var(--app-text)] tabular-nums">
                {request.amountFormatted} {request.tokenSymbol}
              </span>
            </div>
            {net && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--app-text-muted)]">Rede</span>
                <span className="font-medium text-[var(--app-text)]">
                  {net.name} (Chain {net.chainId})
                </span>
              </div>
            )}
            {request.to && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--app-text-muted)]">Destino</span>
                <span className="font-mono text-[var(--app-text)]" title={request.to}>
                  {shortenAddress(request.to)}
                </span>
              </div>
            )}
            {net && (
              <div className="border-t border-[var(--app-border)] pt-2 space-y-1.5 text-[11px] text-[var(--app-text-muted)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Fuel className="h-3.5 w-3.5 shrink-0 text-[var(--app-accent-fg)]" aria-hidden="true" />
                    <span>Saldo de gás ({net.nativeCurrencySymbol})</span>
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      isZeroGas ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--app-text)]'
                    }`}
                  >
                    {netGasBalance?.nativeStatus === 'error'
                      ? 'Falha ao consultar'
                      : netGasBalance
                        ? `${formatTokenUnits(netGasBalance.nativeBalanceWei, 18, 5)} ${net.nativeCurrencySymbol}`
                        : `— ${net.nativeCurrencySymbol}`}
                  </span>
                </div>
                <p>
                  A transação consome taxa de rede (gas) em <strong>{net.nativeCurrencySymbol}</strong> na própria Carteira Google.
                </p>
                {isZeroGas && (
                  <p className="flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Sem saldo de {net.nativeCurrencySymbol} nesta rede — deposite gás na Carteira Google antes de enviar.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {requiresPin && (
          <div className="space-y-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="embedded-unlock-pin" className="text-xs font-semibold flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-[var(--app-accent-fg)]" />
                PIN da Carteira Google
              </label>
              <button
                type="button"
                onClick={() => setShowForgotHelp((v) => !v)}
                className="text-[11px] font-medium text-[var(--app-accent-fg)] hover:underline cursor-pointer"
              >
                Esqueci meu PIN
              </button>
            </div>
            <input
              id="embedded-unlock-pin"
              type="password"
              autoComplete="current-password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !submitting) {
                  void handleConfirm();
                }
              }}
              placeholder="Digite seu PIN de proteção"
              className="w-full min-h-[42px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
            />
            <p className="text-[11px] text-[var(--app-text-muted)]">
              Após validar, o desbloqueio vale por até 30 minutos apenas nesta sessão.
            </p>
            {showForgotHelp && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-200 space-y-1.5">
                <p>
                  Não há recuperação de PIN por e-mail, suporte ou novo login Google. Sem o PIN, os ativos deste endereço não podem ser movidos nem exportados.
                </p>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onCancel();
                      onOpenSettings();
                    }}
                    className="font-semibold underline cursor-pointer"
                  >
                    Ir para Configurações e substituir por nova carteira vazia
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="min-h-[44px] sm:min-h-[40px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className="min-h-[44px] sm:min-h-[40px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] cursor-pointer disabled:opacity-50"
          >
            {submitting
              ? 'Validando PIN...'
              : requiresPin
                ? 'Desbloquear e confirmar'
                : 'Confirmar operação'}
          </button>
        </div>
      </div>
    </div>
  );
}
