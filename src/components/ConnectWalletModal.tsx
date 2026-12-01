import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ExternalLink,
  LogIn,
  LogOut,
  Shield,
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
import { WalletBrandIcon } from './WalletBrandIcon.tsx';
import type { LinkedWalletRecord } from '../lib/firebase.ts';
import {
  shortenAddress,
  type EmbeddedWalletStatus,
  type UserProfile,
} from '../../shared/types.ts';

interface Props {
  open: boolean;
  isAdminSession?: boolean;
  linkedWallet?: LinkedWalletRecord | null;
  connectedAddress?: string | null;
  onDisconnectSession?: () => void;
  onUnlinkWallet?: () => Promise<void>;
  onClose?: () => void;
  onEmbeddedStatusUpdated?: (status: EmbeddedWalletStatus) => void;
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
  onEmbeddedStatusUpdated,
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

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
      if (kind === 'google-embedded') {
        const res = await apiRequest<{
          created: boolean;
          token: string;
          user: UserProfile;
          wallet: {
            address: `0x${string}`;
            providerKind: WalletProviderKind;
            providerLabel: string;
            chainId: number;
          };
          embeddedStatus: EmbeddedWalletStatus;
        }>('/auth/embedded/provision', { method: 'POST' });

        setSessionToken(res.token);
        onEmbeddedStatusUpdated?.(res.embeddedStatus);
        onAuthenticated(
          {
            address: res.wallet.address,
            chainId: res.wallet.chainId,
            providerKind: 'google-embedded',
            providerLabel: res.wallet.providerLabel,
            isSandbox: false,
          },
          res.user
        );
        return;
      }

      if (isSandboxKind) {
        const { addressA, addressB } = await getSandboxAddresses();
        await apiRequest('/auth/sandbox-init', {
          method: 'POST',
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

  const isLinkedActive = Boolean(
    linkedWallet &&
      connectedAddress &&
      connectedAddress.toLowerCase() === linkedWallet.address.toLowerCase()
  );
  const isEmbeddedLinked = linkedWallet?.providerKind === 'google-embedded';
  const hasDisconnectAction = Boolean(connectedAddress && onDisconnectSession);
  const hasUnlinkAction = Boolean(onUnlinkWallet);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-wallet-modal-title"
        className="w-full max-w-[560px] max-h-[90dvh] sm:max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-xl border-t sm:border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl text-[var(--app-text)]"
      >
        {/* Mobile Bottom-Sheet Drag Handle */}
        <div className="sm:hidden shrink-0 flex justify-center pt-3 pb-1">
          <span className="w-9 h-1 rounded-full bg-[var(--app-border)]" aria-hidden="true" />
        </div>

        {/* Modal Header */}
        <header className="shrink-0 flex items-start justify-between gap-3 border-b border-[var(--app-border)] px-4 pt-3 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4">
          <div className="flex flex-col gap-1">
            <h2
              id="connect-wallet-modal-title"
              className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--app-text)]"
            >
              Conectar Carteira (SIWE)
            </h2>
            <p className="text-xs sm:text-sm text-[var(--app-text-muted)] text-pretty">
              Autenticação EIP-4361 sem custódia. Você assina apenas uma mensagem de posse.
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)] transition-colors cursor-pointer shrink-0"
              aria-label="Fechar janela"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5 flex flex-col gap-5">
          {/* Section 1: Linked Wallet (Primary Focus) */}
          {linkedWallet && (
            <section
              aria-label="Carteira conectada ou vinculada"
              className="rounded-xl border border-[var(--app-accent)] bg-[var(--app-accent-soft)] p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <WalletBrandIcon
                    kind={linkedWallet.providerKind}
                    className="h-5 w-5 shrink-0"
                  />
                  <span className="text-sm sm:text-base font-semibold text-[var(--app-text)]">
                    {isEmbeddedLinked ? 'Carteira Google (Integrada)' : linkedWallet.providerLabel}
                  </span>
                  <span className="text-[var(--app-text-muted)]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-sm tabular-nums text-[var(--app-text)]">
                    {shortenAddress(linkedWallet.address)}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] shrink-0">
                  {isLinkedActive ? 'Ativa' : 'Vinculada'}
                </span>
              </div>

              {linkedBlockedByAdmin && (
                <p className="text-xs text-[var(--app-text-muted)] text-pretty">
                  O Modo Sandbox está restrito a contas Google administrativas. Desvincule esta conta de teste para conectar uma carteira Web3 real.
                </p>
              )}

              {(() => {
                const showConnectButton = !isLinkedActive && !linkedBlockedByAdmin;
                const showDisconnectButton = Boolean(
                  hasDisconnectAction && (isLinkedActive || linkedBlockedByAdmin)
                );
                const showLeftButton = showConnectButton || showDisconnectButton;
                if (!showLeftButton && !hasUnlinkAction) return null;

                return (
                  <div
                    className={`grid gap-2 pt-1 ${
                      showLeftButton && hasUnlinkAction ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {showDisconnectButton && (
                      <button
                        type="button"
                        disabled={loadingKind !== null || unlinking}
                        onClick={() => {
                          onDisconnectSession?.();
                          onClose?.();
                        }}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <LogOut className="h-3.5 w-3.5 shrink-0 text-[var(--app-text-muted)]" aria-hidden="true" />
                        <span>Desconectar</span>
                      </button>
                    )}

                    {showConnectButton && (
                      <button
                        type="button"
                        disabled={loadingKind !== null || unlinking}
                        onClick={() => void handleConnect(linkedWallet.providerKind, linkedWallet.address)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-[var(--app-accent)] bg-[var(--app-accent)] text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {loadingKind === linkedWallet.providerKind ? 'Conectando...' : 'Conectar'}
                        </span>
                      </button>
                    )}

                    {hasUnlinkAction && (
                      <button
                        type="button"
                        disabled={loadingKind !== null || unlinking}
                        onClick={() => {
                          setUnlinking(true);
                          void onUnlinkWallet!().finally(() => setUnlinking(false));
                        }}
                        className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {unlinking ? 'Desvinculando...' : 'Desvincular'}
                      </button>
                    )}
                  </div>
                );
              })()}
            </section>
          )}

          {/* Section 2: Integrated Wallet Option (Only when Google Embedded is not already linked) */}
          {!isEmbeddedLinked && (
            <section aria-labelledby="integrated-wallet-heading" className="flex flex-col gap-2">
              <h3
                id="integrated-wallet-heading"
                className="text-xs font-medium text-[var(--app-text-muted)]"
              >
                Carteira integrada sem extensão
              </h3>
              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck
                      className="h-[18px] w-[18px] text-[var(--app-accent-fg)] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-[var(--app-text)]">
                      Carteira Google (Integrada)
                    </span>
                  </div>
                  <p className="text-xs text-[var(--app-text-muted)] leading-relaxed text-pretty">
                    Operacional de passagem (não somos banco) · PIN opcional e exportação 0x para MetaMask.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingKind !== null}
                  onClick={() => void handleConnect('google-embedded')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-[var(--app-accent-fg)] hover:border-[var(--app-accent)] hover:bg-[var(--app-bg)] transition-colors disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <span>{loadingKind === 'google-embedded' ? 'Ativando...' : 'Usar agora'}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {/* Section 3: Browser Wallets (Full-width rows, zero truncation) */}
          <section aria-labelledby="browser-wallets-heading" className="flex flex-col gap-2">
            <h3
              id="browser-wallets-heading"
              className="text-xs font-medium text-[var(--app-text-muted)]"
            >
              Carteiras de navegador (Autocustódia 100% externa)
            </h3>

            <div className="flex flex-col gap-2">
              {OFFICIAL_WALLETS.map((item) => {
                const isInstalled = Boolean(detected[item.id]);
                if (isInstalled) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={loadingKind !== null}
                      onClick={() => handleConnect(item.id)}
                      className="min-h-[48px] w-full px-3.5 py-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/5 hover:border-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <WalletBrandIcon kind={item.id} className="h-5 w-5 shrink-0" />
                        <span className="text-sm font-medium text-[var(--app-text)]">
                          {item.label}
                        </span>
                      </span>
                      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0 whitespace-nowrap">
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
                    className="min-h-[48px] w-full px-3.5 py-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] hover:border-[var(--app-accent)] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <WalletBrandIcon kind={item.id} className="h-5 w-5 shrink-0" />
                      <span className="text-sm font-medium text-[var(--app-text)]">
                        {item.label}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--app-text-muted)] shrink-0 whitespace-nowrap">
                      <span>Não detectada · Baixar oficial</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </span>
                  </a>
                );
              })}

              {detected.other && (
                <button
                  type="button"
                  disabled={loadingKind !== null}
                  onClick={() => handleConnect('other')}
                  className="min-h-[48px] w-full px-3.5 py-2.5 rounded-lg border border-[var(--app-accent)] bg-[var(--app-accent-soft)] flex items-center justify-between gap-3 text-sm font-medium cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Wallet className="h-5 w-5 text-[var(--app-accent-fg)] shrink-0" aria-hidden="true" />
                    <span>Carteira EVM detectada no navegador</span>
                  </span>
                  <span className="text-xs font-semibold text-[var(--app-accent-fg)] shrink-0 whitespace-nowrap">
                    Conectar agora
                  </span>
                </button>
              )}
            </div>

            {!anyInjectedDetected && inIframe && (
              <div className="flex flex-col justify-between gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs sm:flex-row sm:items-center">
                <div className="text-amber-800 dark:text-amber-200 text-pretty">
                  Você está no preview em iframe: extensões como MetaMask costumam bloquear a injeção dentro de iframes. Se já possui carteira instalada, abra em uma nova aba.
                </div>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 min-h-[36px] rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700 whitespace-nowrap"
                >
                  Abrir nova aba
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            )}

            {!anyInjectedDetected && !inIframe && (
              <p className="text-xs text-[var(--app-text-muted)] text-pretty">
                {isAdminSession
                  ? 'Nenhuma extensão Web3 detectada. Clique em qualquer carteira acima para ir diretamente à página oficial de download ou use o Modo Sandbox abaixo.'
                  : 'Nenhuma extensão Web3 detectada. Clique em qualquer carteira acima para ir diretamente à página oficial de download e instalar sua carteira.'}
              </p>
            )}
          </section>

          {isAdminSession && (
            <section className="border-t border-[var(--app-border)] pt-4 flex flex-col gap-2">
              <div className="text-xs font-medium text-[var(--app-text-muted)]">
                Modo Sandbox Testnet (exclusivo para sessão administrativa)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={loadingKind !== null}
                  onClick={() => handleConnect('sandbox-a')}
                  className="flex items-center justify-between min-h-[48px] rounded-lg border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] px-3.5 py-2.5 text-left text-sm font-medium transition-colors hover:border-[var(--app-accent)] disabled:opacity-50 cursor-pointer"
                >
                  <div>
                    <div className="font-semibold">Maria Silva (Conta A)</div>
                    <div className="text-xs text-[var(--app-text-muted)]">N1 Ativo · Cobradora e remetente</div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  disabled={loadingKind !== null}
                  onClick={() => handleConnect('sandbox-b')}
                  className="flex items-center justify-between min-h-[48px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-left text-sm font-medium transition-colors hover:border-[var(--app-accent)] disabled:opacity-50 cursor-pointer"
                >
                  <div>
                    <div className="font-semibold">João Costa (Conta B)</div>
                    <div className="text-xs text-[var(--app-text-muted)]">N0 Início · Pagador vinculado</div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Section 4: Progressive Disclosure for Custody & Privacy Rules */}
          <details className="group rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5">
            <summary className="flex items-center justify-between gap-2 cursor-pointer list-none min-h-[32px] [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <Shield
                  className="h-[18px] w-[18px] text-[var(--app-accent-fg)] shrink-0"
                  aria-hidden="true"
                />
                <span className="text-xs font-medium text-[var(--app-text)]">
                  Regras de custódia, passagem e privacidade
                </span>
              </span>
              <ChevronDown
                className="h-[18px] w-[18px] text-[var(--app-text-muted)] shrink-0 transition-transform duration-150 group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="pt-3 mt-2.5 border-t border-[var(--app-border)] flex flex-col gap-1.5 text-xs text-[var(--app-text-muted)] leading-relaxed">
              <p className="text-pretty">
                <strong>Carteiras de navegador:</strong> 100% não custodiais (você assina apenas uma mensagem EIP-4361 de posse).
              </p>
              <p className="text-pretty">
                <strong>Carteira Google Integrada:</strong> custódia híbrida para uso operacional de passagem — não somos banco e não oferecemos rendimentos; você pode ativar PIN criptográfico opcional ou exportar sua chave privada (<code className="font-mono">0x</code>) para MetaMask quando quiser. A blockchain pública é pseudonímica e rastreável.
              </p>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
