import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  OFFICIAL_WALLETS,
  connectWalletProvider,
  getDetectedInjectedWallets,
  getSandboxAddresses,
  isEmbeddedInIframe,
  signMessageWithWallet,
  subscribeWalletDiscovery,
  type ConnectedWalletState,
  type WalletProviderKind,
} from '../lib/wallet.ts';
import { apiRequest, setSessionToken } from '../lib/api.ts';
import type { LinkedWalletRecord } from '../lib/firebase.ts';
import { shortenAddress, type UserProfile } from '../../shared/types.ts';

interface Props {
  open: boolean;
  isAdminSession?: boolean;
  linkedWallet?: LinkedWalletRecord | null;
  connectedAddress?: string | null;
  onDisconnectSession?: () => void;
  onUnlinkWallet?: () => Promise<void>;
  onClose?: () => void;
  onAuthenticated: (wallet: ConnectedWalletState, user: UserProfile) => void;
}

export function ConnectWalletModal({
  open,
  isAdminSession = false,
  linkedWallet,
  connectedAddress,
  onDisconnectSession,
  onUnlinkWallet,
  onClose,
  onAuthenticated,
}: Props) {
  const [loadingKind, setLoadingKind] = useState<WalletProviderKind | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detected, setDetected] = useState(() => getDetectedInjectedWallets());
  const inIframe = isEmbeddedInIframe();

  useEffect(() => {
    if (!open) return;
    setDetected(getDetectedInjectedWallets());
    const unsub = subscribeWalletDiscovery(() => {
      setDetected(getDetectedInjectedWallets());
    });
    const t1 = window.setTimeout(() => setDetected(getDetectedInjectedWallets()), 300);
    const t2 = window.setTimeout(() => setDetected(getDetectedInjectedWallets()), 1000);
    return () => {
      unsub();
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [open]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const anyInjectedDetected = Boolean(
    detected.metamask || detected.rabby || detected.coinbase || detected.other
  );

  const linkedIsSandbox =
    linkedWallet?.providerKind === 'sandbox-a' || linkedWallet?.providerKind === 'sandbox-b';
  const linkedBlockedByAdmin = Boolean(linkedWallet && linkedIsSandbox && !isAdminSession);

  async function handleConnect(kind: WalletProviderKind, preferredAddress?: string) {
    setError(null);
    const isSandboxKind = kind === 'sandbox-a' || kind === 'sandbox-b';
    if (isSandboxKind && !isAdminSession) {
      setError('O Modo Sandbox Testnet está restrito a sessões administrativas autenticadas.');
      return;
    }

    setLoadingKind(kind);
    try {
      if (isSandboxKind) {
        const { addressA, addressB } = await getSandboxAddresses();
        await apiRequest('/auth/sandbox-init', {
          method: 'POST',
          useAdminToken: true,
          body: { addressA, addressB },
        });
      }

      const wallet = await connectWalletProvider(kind, preferredAddress);
      const challenge = await apiRequest<{
        nonce: string;
        expiresAt: string;
        issuedAt: string;
        message: string;
      }>('/auth/nonce', {
        method: 'POST',
        body: { address: wallet.address, chainId: wallet.chainId },
      });

      const signature = await signMessageWithWallet(wallet, challenge.message);
      const verified = await apiRequest<{ token: string; user: UserProfile }>('/auth/verify', {
        method: 'POST',
        useAdminToken: isSandboxKind,
        body: {
          address: wallet.address,
          message: challenge.message,
          signature,
          nonce: challenge.nonce,
          isSandbox: wallet.isSandbox,
          displayLabel: wallet.isSandbox ? wallet.providerLabel : undefined,
          providerKind: wallet.providerKind,
          providerLabel: wallet.providerLabel,
          chainId: wallet.chainId,
        },
      });

      setSessionToken(verified.token);
      onAuthenticated(wallet, verified.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao autenticar carteira via SIWE.');
    } finally {
      setLoadingKind(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full max-w-lg max-h-[88dvh] sm:max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl text-[var(--app-text)]">
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[var(--app-border)] px-4 pt-4 pb-3 sm:px-6 sm:pt-6 sm:pb-4">
          <div>
            <h2 className="text-base sm:text-lg font-semibold">Conectar Carteira (SIWE)</h2>
            <p className="mt-1 text-xs sm:text-sm text-[var(--app-text-muted)]">
              Autenticação EIP-4361 sem custódia. Você assina apenas uma mensagem de posse.
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 rounded-lg p-2 text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] cursor-pointer shrink-0"
              aria-label="Fechar"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:pb-6 sm:pt-4">
        {linkedWallet && (
          <div className="rounded-lg border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--app-accent-fg)]">
                Carteira vinculada à sua conta Google
              </span>
              <span className="font-mono text-[var(--app-text)]">
                {linkedWallet.providerLabel} · {shortenAddress(linkedWallet.address)}
              </span>
            </div>
            {linkedBlockedByAdmin && (
              <p className="text-xs text-[var(--app-text-muted)]">
                O Modo Sandbox está restrito a contas administrativas no momento. Autentique na aba Administração para reconectar esta conta de teste ou desvincule para usar uma carteira real.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {!linkedBlockedByAdmin && (
                <button
                  type="button"
                  disabled={loadingKind !== null}
                  onClick={() => void handleConnect(linkedWallet.providerKind, linkedWallet.address)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--app-accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  {loadingKind === linkedWallet.providerKind
                    ? 'Reconectando...'
                    : 'Reconectar carteira vinculada'}
                </button>
              )}
              {connectedAddress && onDisconnectSession && (
                <button
                  type="button"
                  disabled={loadingKind !== null || unlinking}
                  onClick={() => {
                    onDisconnectSession();
                    onClose?.();
                  }}
                  className="inline-flex items-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] disabled:opacity-50 cursor-pointer"
                >
                  Desconectar sessão
                </button>
              )}
              {onUnlinkWallet && (
                <button
                  type="button"
                  disabled={loadingKind !== null || unlinking}
                  onClick={() => {
                    setUnlinking(true);
                    void onUnlinkWallet().finally(() => setUnlinking(false));
                  }}
                  className="inline-flex items-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-medium text-[var(--app-text-muted)] hover:text-[var(--app-text)] disabled:opacity-50 cursor-pointer"
                >
                  {unlinking ? 'Desvinculando...' : 'Desvincular'}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="mt-4 space-y-2.5">
          <div className="text-xs font-medium text-[var(--app-text-muted)]">
            Carteiras de navegador (Mainnet / Testnet)
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {OFFICIAL_WALLETS.map((item) => {
              const isInstalled = Boolean(detected[item.id]);
              if (isInstalled) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={loadingKind !== null}
                    onClick={() => handleConnect(item.id)}
                    className="flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-3.5 py-2.5 text-left transition-colors hover:border-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] disabled:opacity-50"
                  >
                    <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                      <Wallet className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="mt-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      {loadingKind === item.id ? 'Conectando...' : 'Detectada · Conectar'}
                    </span>
                  </button>
                );
              }

              return (
                <a
                  key={item.id}
                  href={item.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2.5 text-left transition-colors hover:border-[var(--app-accent)] hover:bg-[var(--app-surface-alt)]"
                >
                  <span className="flex min-w-0 items-center justify-between gap-2 text-sm font-medium">
                    <span className="flex min-w-0 items-center gap-2">
                      <Wallet className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 text-[var(--app-text-muted)] shrink-0" />
                  </span>
                  <span className="mt-1 text-[11px] text-[var(--app-text-muted)]">
                    Não detectada · Baixar oficial
                  </span>
                </a>
              );
            })}
          </div>

          {detected.other && (
            <button
              type="button"
              disabled={loadingKind !== null}
              onClick={() => handleConnect('other')}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--app-accent)] bg-[var(--app-accent-soft)] px-3.5 py-2.5 text-sm font-medium"
            >
              <span className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[var(--app-accent-fg)]" />
                Carteira EVM detectada no navegador
              </span>
              <span className="text-xs font-semibold text-[var(--app-accent-fg)]">Conectar agora</span>
            </button>
          )}

          {!anyInjectedDetected && inIframe && (
            <div className="flex flex-col justify-between gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs sm:flex-row sm:items-center">
              <div className="text-amber-800 dark:text-amber-200">
                Você está no preview em iframe: extensões como MetaMask costumam bloquear a injeção dentro de iframes. Se já possui carteira instalada, abra em uma nova aba.
              </div>
              <a
                href={typeof window !== 'undefined' ? window.location.href : '/'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700 whitespace-nowrap"
              >
                Abrir nova aba
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}

          {!anyInjectedDetected && !inIframe && (
            <p className="text-xs text-[var(--app-text-muted)]">
              {isAdminSession
                ? 'Nenhuma extensão Web3 detectada. Clique em qualquer carteira acima para ir diretamente à página oficial de download ou use o Modo Sandbox abaixo.'
                : 'Nenhuma extensão Web3 detectada. Clique em qualquer carteira acima para ir diretamente à página oficial de download e instalar sua carteira.'}
            </p>
          )}
        </div>

        {isAdminSession && (
          <div className="mt-5 border-t border-[var(--app-border)] pt-4">
            <div className="text-xs font-medium text-[var(--app-text-muted)]">
              Modo Sandbox Testnet (exclusivo para sessão administrativa)
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={loadingKind !== null}
                onClick={() => handleConnect('sandbox-a')}
                className="flex items-center justify-between rounded-lg border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] px-3.5 py-2.5 text-left text-sm font-medium transition-colors hover:border-[var(--app-accent)] disabled:opacity-50"
              >
                <div>
                  <div className="font-semibold">Maria Silva (Conta A)</div>
                  <div className="text-xs text-[var(--app-text-muted)]">N1 Ativo · Cobradora e remetente</div>
                </div>
                <ArrowRight className="h-4 w-4 text-[var(--app-accent-fg)]" />
              </button>

              <button
                type="button"
                disabled={loadingKind !== null}
                onClick={() => handleConnect('sandbox-b')}
                className="flex items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-left text-sm font-medium transition-colors hover:border-[var(--app-accent)] disabled:opacity-50"
              >
                <div>
                  <div className="font-semibold">João Costa (Conta B)</div>
                  <div className="text-xs text-[var(--app-text-muted)]">N0 Início · Pagador vinculado</div>
                </div>
                <ArrowRight className="h-4 w-4 text-[var(--app-text-muted)]" />
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 text-xs text-[var(--app-text-muted)] space-y-1.5">
          <div className="flex items-center gap-1.5 font-medium text-[var(--app-text)]">
            <ShieldCheck className="h-4 w-4 text-[var(--app-accent-fg)]" />
            Regras de custódia e privacidade
          </div>
          <p>
            100% não custodial: o PCP Crypto Transfer nunca acessa nem solicita sua chave privada ou seed phrase. A blockchain pública é pseudonímica e rastreável — nenhuma transação é anônima.
          </p>
        </div>
        </div>
      </div>
    </div>
  );
}
