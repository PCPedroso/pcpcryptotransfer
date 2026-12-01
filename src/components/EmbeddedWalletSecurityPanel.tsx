import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import type { EmbeddedWalletStatus, UserProfile } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import type { WalletProviderKind } from '../lib/wallet.ts';
import { ExportPrivateKeyModal } from './ExportPrivateKeyModal.tsx';

export interface ResetEmbeddedResult {
  token: string;
  user: UserProfile;
  wallet: {
    address: `0x${string}`;
    providerKind: WalletProviderKind;
    providerLabel: string;
    chainId: number;
  };
  embeddedStatus: EmbeddedWalletStatus;
}

interface Props {
  embeddedStatus: EmbeddedWalletStatus | null;
  walletAddress?: string | null;
  onRefreshStatus: () => Promise<void>;
  onResetWalletDone?: (res: ResetEmbeddedResult) => Promise<void> | void;
  onProvisionWallet?: () => Promise<void>;
}

export function EmbeddedWalletSecurityPanel({
  embeddedStatus,
  onRefreshStatus,
  onResetWalletDone,
  onProvisionWallet,
}: Props) {
  const [exportOpen, setExportOpen] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [ackIrreversible, setAckIrreversible] = useState(false);

  const [unlockPin, setUnlockPin] = useState('');
  const [removePinInput, setRemovePinInput] = useState('');

  const [showResetBox, setShowResetBox] = useState(false);
  const [resetAck, setResetAck] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const hasWallet = Boolean(embeddedStatus?.exists && embeddedStatus.address);
  const hasPin = Boolean(embeddedStatus?.hasPin);

  async function handleCopyAddress() {
    if (!embeddedStatus?.address) return;
    try {
      await navigator.clipboard.writeText(embeddedStatus.address);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 2000);
    } catch {
      // ignora falha de clipboard
    }
  }

  async function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (newPin.length < 6 || newPin.length > 64) {
      setFeedback({ kind: 'error', text: 'O PIN deve ter entre 6 e 64 caracteres.' });
      return;
    }
    if (newPin !== confirmNewPin) {
      setFeedback({ kind: 'error', text: 'A confirmação do novo PIN não confere.' });
      return;
    }
    if (!ackIrreversible) {
      setFeedback({
        kind: 'error',
        text: 'Confirme ciência de que o PIN é irreversível e não pode ser recuperado pelo suporte ou login Google.',
      });
      return;
    }
    if (hasPin && !currentPin.trim()) {
      setFeedback({ kind: 'error', text: 'Informe o PIN atual antes de definir um novo PIN.' });
      return;
    }

    setBusyAction('pin-save');
    try {
      await apiRequest('/wallet/embedded/pin', {
        method: 'POST',
        body: {
          currentPin: hasPin ? currentPin : undefined,
          newPin,
          acknowledgedIrreversible: true,
        },
      });
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      setAckIrreversible(false);
      await onRefreshStatus();
      setFeedback({
        kind: 'ok',
        text: hasPin
          ? 'PIN criptográfico alterado e chave privada re-cifrada com sucesso.'
          : 'Proteção com PIN criptográfico ativada! Guarde seu PIN em local seguro.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao configurar PIN.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUnlockNow(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!unlockPin.trim()) {
      setFeedback({ kind: 'error', text: 'Informe seu PIN para desbloquear nesta sessão.' });
      return;
    }
    setBusyAction('unlock');
    try {
      await apiRequest('/wallet/embedded/unlock', {
        method: 'POST',
        body: { pin: unlockPin },
      });
      setUnlockPin('');
      await onRefreshStatus();
      setFeedback({ kind: 'ok', text: 'Carteira Google desbloqueada nesta sessão por 30 minutos.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'PIN incorreto.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisablePin(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!removePinInput.trim()) {
      setFeedback({ kind: 'error', text: 'Informe o PIN atual para voltar ao modo sem PIN.' });
      return;
    }
    setBusyAction('pin-remove');
    try {
      await apiRequest('/wallet/embedded/pin', {
        method: 'DELETE',
        body: { currentPin: removePinInput },
      });
      setRemovePinInput('');
      await onRefreshStatus();
      setFeedback({
        kind: 'ok',
        text: 'PIN removido. Sua carteira voltou ao desbloqueio automático via Google.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível remover o PIN.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResetForgottenWallet() {
    setFeedback(null);
    if (!resetAck || resetPhrase.trim().toUpperCase() !== 'CONFIRMAR PERDA') {
      setFeedback({
        kind: 'error',
        text: 'Marque a ciência da perda do endereço antigo e digite CONFIRMAR PERDA.',
      });
      return;
    }
    setBusyAction('reset');
    try {
      const res = await apiRequest<ResetEmbeddedResult>('/wallet/embedded/reset', {
        method: 'POST',
        body: { confirmLossOfOldAddress: true },
      });
      setShowResetBox(false);
      setResetAck(false);
      setResetPhrase('');
      if (onResetWalletDone) {
        await onResetWalletDone(res);
      } else {
        await onRefreshStatus();
      }
      setFeedback({
        kind: 'ok',
        text: `Nova Carteira Google criada: ${res.wallet.address}. A antiga foi permanentemente descartada.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao substituir carteira.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section
      aria-labelledby="embedded-security-heading"
      className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-col justify-between gap-3 border-b border-[var(--app-border)] pb-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--app-accent)]/30 bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h2 id="embedded-security-heading" className="text-base font-semibold text-[var(--app-text)]">
              Carteira Google Integrada, PIN Opcional e Exportação
            </h2>
            <p className="mt-0.5 text-xs text-[var(--app-text-muted)]">
              Gerencie o modo de proteção criptográfica da sua carteira embutida ou exporte a chave privada para autocustódia.
            </p>
          </div>
        </div>

        {hasWallet && (
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[38px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--app-text)] hover:border-[var(--app-accent)] cursor-pointer shrink-0"
          >
            <KeyRound className="h-3.5 w-3.5 text-[var(--app-accent-fg)]" />
            Exportar Chave Privada (0x)
          </button>
        )}
      </div>

      {/* Aviso fixo de carteira de passagem (não somos banco / sem rendimentos) */}
      <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <div className="space-y-1 leading-relaxed">
          <div className="font-semibold">Carteira operacional de passagem · Não somos banco</div>
          <p>
            O PCP Crypto Transfer não é um banco, não oferece rendimentos sobre saldo e não deve ser usado para guardar patrimônio parado. Utilize esta Carteira Google apenas para movimentação pontual e transfira valores acumulados para uma carteira externa sob sua custódia exclusiva (MetaMask, Rabby ou hardware wallet).
          </p>
        </div>
      </div>

      {!hasWallet ? (
        <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs space-y-1">
            <div className="font-semibold text-[var(--app-text)]">
              Você ainda não possui uma Carteira Google integrada ativa
            </div>
            <p className="text-[var(--app-text-muted)]">
              Se você estiver usando uma carteira de navegador (MetaMask/Rabby), continue normalmente ou crie agora uma Carteira Google para operar sem extensões.
            </p>
          </div>
          {onProvisionWallet && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                setBusyAction('provision');
                void onProvisionWallet().finally(() => setBusyAction(null));
              }}
              className="min-h-[42px] shrink-0 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {busyAction === 'provision' ? 'Criando carteira...' : 'Ativar Carteira Google'}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Endereço e modo atual */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--app-text-muted)]">Endereço EVM da Carteira Google</div>
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono text-xs text-[var(--app-text)] break-all">
                  {embeddedStatus?.address}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyAddress()}
                  aria-label="Copiar endereço da Carteira Google"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
                >
                  {copiedAddr ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--app-text-muted)]">Modo de proteção atual</div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--app-text)]">
                {hasPin ? (
                  <>
                    <Lock className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Protegida por PIN criptográfico</span>
                  </>
                ) : (
                  <>
                    <Unlock className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>Desbloqueio automático via Google (sem PIN)</span>
                  </>
                )}
              </div>
              <div className="text-[11px] text-[var(--app-text-muted)]">
                {hasPin
                  ? embeddedStatus?.pinUnlocked
                    ? 'Desbloqueada para esta sessão (até 30 min).'
                    : 'Bloqueada no servidor — solicitará seu PIN para assinar ou enviar.'
                  : 'Você pode adicionar um PIN opcional abaixo quando desejar.'}
              </div>
            </div>
          </div>

          {/* Comparativo honesto: Sem PIN vs Com PIN */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 space-y-2">
              <div className="font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                <Unlock className="h-3.5 w-3.5 text-amber-500" />
                Opção A · Apenas Login Google (Padrão)
              </div>
              <p className="text-[var(--app-text-muted)] leading-relaxed">
                <strong className="text-emerald-600 dark:text-emerald-400">Prós:</strong> Acesso rápido em qualquer aparelho logado no seu Google; zero risco de perder o acesso aos fundos por esquecer um código numérico.
              </p>
              <p className="text-[var(--app-text-muted)] leading-relaxed">
                <strong className="text-amber-600 dark:text-amber-400">Contras:</strong> Quem tiver acesso à sua sessão ou conta Google consegue movimentar os valores desta carteira de passagem.
              </p>
            </div>

            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 space-y-2">
              <div className="font-semibold text-[var(--app-text)] flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Opção B · Login Google + PIN Criptográfico
              </div>
              <p className="text-[var(--app-text-muted)] leading-relaxed">
                <strong className="text-emerald-600 dark:text-emerald-400">Prós:</strong> A chave privada é cifrada com seu PIN real. Sem o PIN, nem o login Google nem o servidor conseguem enviar transações ou exportar a chave.
              </p>
              <p className="text-[var(--app-text-muted)] leading-relaxed">
                <strong className="text-red-600 dark:text-red-400">Contras (“com grandes poderes, vêm grandes responsabilidades”):</strong> Não existe recuperação por e-mail ou suporte. Se perder o PIN, os ativos deste endereço serão perdidos e só será possível criar uma nova carteira vazia.
              </p>
            </div>
          </div>

          {hasPin && !embeddedStatus?.pinUnlocked && (
            <form
              onSubmit={(e) => void handleUnlockNow(e)}
              className="rounded-lg border border-[var(--app-accent)]/35 bg-[var(--app-accent-soft)] p-3.5 flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1 space-y-1">
                <label htmlFor="settings-unlock-pin" className="text-xs font-semibold text-[var(--app-text)]">
                  Desbloquear carteira nesta sessão (opcional antes de operar)
                </label>
                <input
                  id="settings-unlock-pin"
                  type="password"
                  value={unlockPin}
                  onChange={(e) => setUnlockPin(e.target.value)}
                  placeholder="Digite seu PIN atual"
                  className="w-full min-h-[40px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-sm text-[var(--app-text)]"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="min-h-[40px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer shrink-0"
              >
                {busyAction === 'unlock' ? 'Validando...' : 'Desbloquear por 30 min'}
              </button>
            </form>
          )}

          {/* Formulário Ativar / Alterar PIN */}
          <form
            onSubmit={(e) => void handleSavePin(e)}
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 space-y-3"
          >
            <div className="text-xs font-semibold text-[var(--app-text)]">
              {hasPin ? 'Alterar PIN criptográfico' : 'Ativar proteção opcional com PIN criptográfico'}
            </div>

            <div className={`grid grid-cols-1 gap-3 ${hasPin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
              {hasPin && (
                <div className="space-y-1">
                  <label htmlFor="pin-current" className="text-[11px] font-medium text-[var(--app-text-muted)]">
                    PIN atual
                  </label>
                  <input
                    id="pin-current"
                    type="password"
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value)}
                    placeholder="PIN atual"
                    className="w-full min-h-[40px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-sm text-[var(--app-text)]"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="pin-new" className="text-[11px] font-medium text-[var(--app-text-muted)]">
                  Novo PIN (mínimo 6 caracteres)
                </label>
                <input
                  id="pin-new"
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Ex.: frase ou 6+ dígitos"
                  className="w-full min-h-[40px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-sm text-[var(--app-text)]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="pin-confirm" className="text-[11px] font-medium text-[var(--app-text-muted)]">
                  Confirmar novo PIN
                </label>
                <input
                  id="pin-confirm"
                  type="password"
                  value={confirmNewPin}
                  onChange={(e) => setConfirmNewPin(e.target.value)}
                  placeholder="Repita o novo PIN"
                  className="w-full min-h-[40px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-sm text-[var(--app-text)]"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={ackIrreversible}
                onChange={(e) => setAckIrreversible(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--app-accent)]"
              />
              <span className="text-[var(--app-text-muted)] leading-relaxed">
                Estou ciente de que <strong className="text-[var(--app-text)]">não existe recuperação do PIN</strong> por suporte ou login Google: caso eu esqueça este PIN, os ativos neste endereço ficarão inacessíveis de forma definitiva.
              </span>
            </label>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busyAction !== null}
                className="min-h-[40px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'pin-save'
                  ? 'Salvando...'
                  : hasPin
                    ? 'Atualizar PIN'
                    : 'Ativar proteção com PIN'}
              </button>
            </div>
          </form>

          {/* Remover PIN ou Substituir carteira em caso de esquecimento */}
          {hasPin && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <form
                onSubmit={(e) => void handleDisablePin(e)}
                className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 space-y-2.5"
              >
                <div className="text-xs font-semibold text-[var(--app-text)]">
                  Voltar ao modo sem PIN (apenas Login Google)
                </div>
                <p className="text-[11px] text-[var(--app-text-muted)]">
                  Exige o PIN atual para remover a camada criptográfica extra.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={removePinInput}
                    onChange={(e) => setRemovePinInput(e.target.value)}
                    placeholder="PIN atual"
                    aria-label="PIN atual para remover proteção"
                    className="flex-1 min-h-[38px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-text)]"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="min-h-[38px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:border-[var(--app-accent)] disabled:opacity-50 cursor-pointer"
                  >
                    {busyAction === 'pin-remove' ? 'Removendo...' : 'Remover PIN'}
                  </button>
                </div>
              </form>

              <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-red-700 dark:text-red-300 flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Esqueci meu PIN · Substituir carteira
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowResetBox((v) => !v)}
                    className="text-[11px] font-semibold text-red-700 dark:text-red-300 hover:underline cursor-pointer"
                  >
                    {showResetBox ? 'Ocultar' : 'Abrir opção'}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--app-text-muted)]">
                  Como o PIN cifra a chave de verdade, esquecê-lo impede recuperar o endereço atual. Esta opção descarta a carteira travada e gera uma nova vazia.
                </p>

                {showResetBox && (
                  <div className="space-y-2.5 border-t border-red-500/20 pt-2.5">
                    <label className="flex items-start gap-2 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={resetAck}
                        onChange={(e) => setResetAck(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-red-600"
                      />
                      <span className="text-red-800 dark:text-red-200">
                        Confirmo que o endereço atual e eventuais saldos nele serão perdidos de forma irreversível.
                      </span>
                    </label>
                    <input
                      type="text"
                      value={resetPhrase}
                      onChange={(e) => setResetPhrase(e.target.value)}
                      placeholder="Digite: CONFIRMAR PERDA"
                      aria-label="Confirmação textual de perda da carteira antiga"
                      className="w-full min-h-[38px] rounded-lg border border-red-500/30 bg-[var(--app-surface)] px-3 py-1.5 font-mono text-xs text-[var(--app-text)]"
                    />
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleResetForgottenWallet()}
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {busyAction === 'reset' ? 'Gerando nova carteira...' : 'Substituir por nova carteira vazia'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <Check className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <ExportPrivateKeyModal
        open={exportOpen}
        hasPin={hasPin}
        walletAddress={embeddedStatus?.address ?? null}
        onClose={() => setExportOpen(false)}
        onExported={() => void onRefreshStatus()}
      />
    </section>
  );
}
