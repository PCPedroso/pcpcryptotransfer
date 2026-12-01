import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  ShieldAlert,
  X,
} from 'lucide-react';
import { shortenAddress } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface Props {
  open: boolean;
  hasPin: boolean;
  walletAddress: string | null;
  onClose: () => void;
  onExported?: () => void;
}

const EXPORT_VISIBILITY_SECONDS = 30;

export function ExportPrivateKeyModal({
  open,
  hasPin,
  walletAddress,
  onClose,
  onExported,
}: Props) {
  const [step, setStep] = useState<'confirm' | 'reveal'>('confirm');
  const [pin, setPin] = useState('');
  const [confirmedRisk, setConfirmedRisk] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [privateKey, setPrivateKey] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(EXPORT_VISIBILITY_SECONDS);

  function wipeAndReset() {
    setStep('confirm');
    setPin('');
    setConfirmedRisk(false);
    setLoading(false);
    setError(null);
    setPrivateKey(null);
    setRevealed(false);
    setCopied(false);
    setSecondsLeft(EXPORT_VISIBILITY_SECONDS);
  }

  useEffect(() => {
    if (!open) {
      wipeAndReset();
    }
  }, [open]);

  useEffect(() => {
    if (!open || step !== 'reveal' || !privateKey) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setPrivateKey(null);
          setRevealed(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, step, privateKey]);

  if (!open) return null;

  async function handleRequestExport() {
    setError(null);
    if (!confirmedRisk) {
      setError('Marque a confirmação de ciência antes de revelar a chave privada.');
      return;
    }
    if (hasPin && !pin.trim()) {
      setError('Informe seu PIN para descriptografar e exportar a chave privada.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        address: string;
        privateKey: string;
      }>('/wallet/embedded/export', {
        method: 'POST',
        body: {
          pin: hasPin ? pin : undefined,
          confirmedRisk: true,
        },
      });
      setPin('');
      setPrivateKey(res.privateKey);
      setRevealed(false);
      setCopied(false);
      setSecondsLeft(EXPORT_VISIBILITY_SECONDS);
      setStep('reveal');
      onExported?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao exportar a chave privada.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!privateKey) return;
    try {
      await navigator.clipboard.writeText(privateKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione e copie manualmente.');
    }
  }

  function handleClearAndClose() {
    wipeAndReset();
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 p-0 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) handleClearAndClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-key-title"
        className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl text-[var(--app-text)]"
      >
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[var(--app-border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="export-key-title" className="text-base font-semibold">
                Exportar Chave Privada (0x)
              </h2>
              <p className="text-xs text-[var(--app-text-muted)] font-mono">
                {walletAddress ? shortenAddress(walletAddress) : 'Carteira Google'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClearAndClose}
            aria-label="Limpar e fechar"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {step === 'confirm' ? (
            <>
              <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3.5 text-xs text-red-800 dark:text-red-200 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  Atenção crítica de segurança
                </div>
                <ul className="list-disc pl-4 space-y-1 leading-relaxed">
                  <li>
                    Nunca compartilhe sua chave privada em prints, chats, formulários ou extensões não oficiais.
                  </li>
                  <li>
                    Qualquer pessoa com essa chave controla integralmente os tokens e o gas deste endereço.
                  </li>
                  <li>
                    O PCP Crypto Transfer não é banco e não gera rendimentos: exporte ou transfira reservas para sua carteira de autocustódia (MetaMask, Rabby ou hardware wallet).
                  </li>
                </ul>
              </div>

              {!hasPin && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                  Esta carteira está no modo <strong>apenas Login Google (sem PIN)</strong>. Recomendamos ativar um PIN criptográfico nas Configurações se mantiver saldo operacional nela, ou migrar seus ativos para uma carteira externa.
                </div>
              )}

              {hasPin && (
                <div className="space-y-1.5">
                  <label htmlFor="export-pin-input" className="text-xs font-semibold text-[var(--app-text)]">
                    PIN atual da Carteira Google
                  </label>
                  <input
                    id="export-pin-input"
                    type="password"
                    autoComplete="current-password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Digite seu PIN para descriptografar"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
                  />
                </div>
              )}

              <label className="flex items-start gap-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedRisk}
                  onChange={(e) => setConfirmedRisk(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--app-accent)]"
                />
                <span className="leading-relaxed text-[var(--app-text)]">
                  Entendo que qualquer pessoa com esta chave privada terá controle total dos ativos neste endereço e que ela será exibida temporariamente por apenas 30 segundos.
                </span>
              </label>

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleClearAndClose}
                  className="min-h-[44px] sm:min-h-[40px] rounded-lg border border-[var(--app-border)] px-4 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={loading || !confirmedRisk}
                  onClick={() => void handleRequestExport()}
                  className="min-h-[44px] sm:min-h-[40px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  {loading ? 'Descriptografando...' : 'Revelar chave por 30s'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-[var(--app-text)]">
                  <Clock className="h-4 w-4 text-[var(--app-accent-fg)]" />
                  {privateKey
                    ? 'Limpeza automática da tela em:'
                    : 'Tempo esgotado · Chave removida da memória'}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-[var(--app-accent-fg)]">
                  {secondsLeft}s
                </span>
              </div>

              {privateKey ? (
                <div className="space-y-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5">
                  <div className="text-[11px] font-medium text-[var(--app-text-muted)]">
                    Chave privada hexadecimal (compatível com MetaMask e carteiras EVM)
                  </div>
                  <div className="break-all rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] p-3 font-mono text-xs text-[var(--app-text)] select-all">
                    {revealed
                      ? privateKey
                      : '••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRevealed((v) => !v)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
                    >
                      {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {revealed ? 'Ocultar' : 'Revelar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg bg-[var(--app-accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] cursor-pointer"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copiada!' : 'Copiar chave 0x'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
                  A exibição temporária foi encerrada e a chave foi limpa da memória da interface. Se precisar novamente, reinicie a confirmação.
                </div>
              )}

              <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 text-xs space-y-2">
                <div className="font-semibold text-[var(--app-text)]">
                  Como importar no MetaMask em 3 passos
                </div>
                <ol className="list-decimal pl-4 space-y-1 text-[var(--app-text-muted)] leading-relaxed">
                  <li>Abra a extensão MetaMask e clique no seletor de contas no topo.</li>
                  <li>
                    Clique em <strong>Adicionar conta ou carteira de hardware</strong> → <strong>Importar conta</strong>.
                  </li>
                  <li>
                    Cole a chave privada <code className="font-mono">0x...</code> e confirme. Depois, recomendamos transferir reservas para uma conta com seed phrase exclusiva sua.
                  </li>
                </ol>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleClearAndClose}
                  className="min-h-[44px] sm:min-h-[40px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2 text-xs font-semibold text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
                >
                  Limpar e fechar
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
