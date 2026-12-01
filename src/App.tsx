import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  ChevronDown,
  ChevronUp,
  FileText,
  History,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  MoreVertical,
  Receipt,
  RefreshCw,
  Settings,
  Shield,
  SlidersHorizontal,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { NetworkKey, TokenSymbol } from '../shared/networks.ts';
import { getFxMarketStatus, type FxMarketStatus } from '../shared/marketHours.ts';
import {
  QUOTE_REFRESH_SECONDS,
  TIER_CYCLE_META,
  shortenAddress,
  shortenAddressCompact,
  type EmbeddedWalletStatus,
  type LimitUsageSummary,
  type QuoteSnapshot,
  type TierLevel,
  type UserProfile,
} from '../shared/types.ts';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  apiRequest,
  getSessionToken,
  setFirebaseTokenProvider,
  setSessionToken,
} from './lib/api.ts';
import {
  auth,
  loadLinkedWallet,
  loadSavedContacts,
  loadSavedTransfers,
  saveContactToFirestore,
  saveLinkedWallet,
  saveTransferToFirestore,
  signOutGoogle,
  syncGoogleUserProfile,
  unlinkLinkedWallet,
  type LinkedWalletRecord,
} from './lib/firebase.ts';
import {
  applyThemeToDocument,
  loadThemePreferences,
  saveThemePreferences,
  type ThemePreferences,
} from './lib/theme.ts';
import { getTierWalletIconClass } from './lib/tierStyles.ts';
import {
  checkSilentLinkedWalletAccount,
  connectWalletProvider,
  getDetectedInjectedWallets,
  getSandboxAddresses,
  readAllMainnetBalances,
  setEmbeddedActionPrompter,
  signMessageWithWallet,
  subscribeWalletDiscovery,
  type ConnectedWalletState,
  type EmbeddedActionRequest,
  type NetworkWalletBalances,
  type WalletProviderKind,
} from './lib/wallet.ts';
import { AdminPage } from './components/AdminPage.tsx';
import { ChargesPage, type ChargeItem } from './components/ChargesPage.tsx';
import { ConnectWalletModal } from './components/ConnectWalletModal.tsx';
import { ContactsPage, type ContactItem } from './components/ContactsPage.tsx';
import { DesktopSidebar } from './components/DesktopSidebar.tsx';
import { EmbeddedActionModal } from './components/EmbeddedActionModal.tsx';
import type { ResetEmbeddedResult } from './components/EmbeddedWalletSecurityPanel.tsx';
import { GoogleLoginGate } from './components/GoogleLoginGate.tsx';
import { HistoryPage, type TransferItem } from './components/HistoryPage.tsx';
import { InvoicesPage, type FeeEntryItem, type InvoiceItem } from './components/InvoicesPage.tsx';
import { LimitsPage } from './components/LimitsPage.tsx';
import { LinksPage, type LinkItem } from './components/LinksPage.tsx';
import { OverviewPage, type AppSection } from './components/OverviewPage.tsx';
import { QuoteCountdownRing } from './components/QuoteCountdownRing.tsx';
import { SendPage } from './components/SendPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { TopBar } from './components/TopBar.tsx';

interface TierPolicyRow {
  tier: TierLevel;
  family: 'send' | 'charge';
  per_op_brl_cents: number;
  h24_brl_cents: number;
  d30_brl_cents: number;
}

interface RestoreLinkedResponse {
  linked: boolean;
  autoConnect: boolean;
  restrictedByAdmin: boolean;
  token?: string;
  user?: UserProfile;
  wallet?: {
    address: `0x${string}`;
    providerKind: WalletProviderKind;
    providerLabel: string;
    chainId: number;
  };
  embeddedStatus?: EmbeddedWalletStatus | null;
}

interface EmbeddedProvisionResponse {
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
}

type FullSection = AppSection | 'settings';

const SECTION_LABELS: Record<FullSection, string> = {
  overview: 'Visão Geral',
  send: 'Enviar Stablecoin',
  charges: 'Cobranças',
  links: 'Vínculos Mútuos',
  contacts: 'Contatos',
  invoices: 'Faturas e Taxas',
  limits: 'Limites e Nível',
  history: 'Histórico',
  settings: 'Configurações',
  admin: 'Administração',
};

export default function App() {
  const [section, setSection] = useState<FullSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('pcp_sidebar_collapsed_v1') === '1';
    } catch {
      return false;
    }
  });

  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('pcp_sidebar_collapsed_v1', next ? '1' : '0');
        }
      } catch {
        // ignora indisponibilidade de storage
      }
      return next;
    });
  }

  const [themePrefs, setThemePrefs] = useState<ThemePreferences>(() => {
    const initial = loadThemePreferences();
    applyThemeToDocument(initial);
    return initial;
  });

  function updateThemePrefs(next: ThemePreferences) {
    setThemePrefs(next);
    saveThemePreferences(next);
    applyThemeToDocument(next);
  }

  function toggleQuickThemeMode() {
    const nextMode = themePrefs.activeMode === 'light' ? 'dark' : 'light';
    updateThemePrefs({ ...themePrefs, activeMode: nextMode });
  }

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isAdminSession, setIsAdminSession] = useState<boolean>(false);
  const [adminSource, setAdminSource] = useState<'env' | 'database' | null>(null);
  const [wallet, setWallet] = useState<ConnectedWalletState | null>(null);
  const [linkedWallet, setLinkedWallet] = useState<LinkedWalletRecord | null>(null);
  const [linkedWalletDetected, setLinkedWalletDetected] = useState(false);
  const [restoringSession, setRestoringSession] = useState(false);
  const [reconnectingLinked, setReconnectingLinked] = useState(false);
  const [reconnectError, setReconnectError] = useState<string | null>(null);
  const [syncReady, setSyncReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [quote, setQuote] = useState<QuoteSnapshot | null>(null);
  const [quoteCountdown, setQuoteCountdown] = useState(QUOTE_REFRESH_SECONDS);
  const [marketStatus, setMarketStatus] = useState<FxMarketStatus>(() => getFxMarketStatus());
  const [walletBalances, setWalletBalances] = useState<NetworkWalletBalances[]>([]);
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [embeddedStatus, setEmbeddedStatus] = useState<EmbeddedWalletStatus | null>(null);
  const [newlyCreatedEmbeddedAddress, setNewlyCreatedEmbeddedAddress] = useState<string | null>(null);
  const [embeddedWelcomeDismissed, setEmbeddedWelcomeDismissed] = useState(false);
  const [embeddedPrompt, setEmbeddedPrompt] = useState<{
    request: EmbeddedActionRequest;
    resolve: () => void;
    reject: (err: Error) => void;
  } | null>(null);

  const syncedContactFingerprintsRef = useRef<Map<string, string>>(new Map());
  const syncedTransferFingerprintsRef = useRef<Map<string, string>>(new Map());
  const autoReconnectAttemptedRef = useRef<boolean>(false);

  const [limits, setLimits] = useState<LimitUsageSummary | null>(null);
  const [tierPolicies, setTierPolicies] = useState<TierPolicyRow[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [charges, setCharges] = useState<ChargeItem[]>([]);
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [feeEntries, setFeeEntries] = useState<FeeEntryItem[]>([]);
  const [reconciliation, setReconciliation] = useState<{
    ledgerTotalUsdMicros: number;
    invoicesTotalUsdMicros: number;
    diffUsdMicros: number;
    balanced: boolean;
  } | null>(null);
  const [notifications, setNotifications] = useState<
    Array<{ id: string; title: string; body: string; read_at: string | null; created_at: string }>
  >([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [mobileNotifExpanded, setMobileNotifExpanded] = useState(false);

  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const [pendingChargePublicId, setPendingChargePublicId] = useState<string | null>(null);

  useEffect(() => {
    setEmbeddedActionPrompter((request) => {
      return new Promise<void>((resolve, reject) => {
        setEmbeddedPrompt({ request, resolve, reject });
      });
    });
    return () => {
      setEmbeddedActionPrompter(null);
    };
  }, []);

  const refreshEmbeddedStatus = useCallback(async () => {
    if (!auth.currentUser) {
      setEmbeddedStatus(null);
      return;
    }
    try {
      const res = await apiRequest<{ status: EmbeddedWalletStatus }>('/wallet/embedded/status');
      setEmbeddedStatus(res.status);
    } catch {
      // ignora erro transitório ao consultar status da carteira integrada
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite');
    const chg = params.get('charge');
    if (inv) {
      setPendingInviteToken(inv);
      setSection('links');
    } else if (chg) {
      setPendingChargePublicId(chg);
      setSection('charges');
    }
  }, []);

  const loadUserWorkspace = useCallback(
    async (
      overrideUser?: UserProfile | null,
      overrideWallet?: ConnectedWalletState | null,
      overrideFirebaseUser?: FirebaseUser | null
    ) => {
      const activeUser = overrideUser ?? user;
      const activeWallet = overrideWallet ?? wallet;
      const activeFbUser = overrideFirebaseUser ?? firebaseUser;
      if (!activeUser) return;
      const [meRes, limRes, conRes, linkRes, chgRes, trRes, invRes, feeRes, notifRes] = await Promise.all([
        apiRequest<{ user: UserProfile }>('/me'),
        apiRequest<{ summary: LimitUsageSummary; tierPolicies: TierPolicyRow[] }>('/limits'),
        apiRequest<{ contacts: ContactItem[] }>('/contacts'),
        apiRequest<{ links: LinkItem[] }>('/links'),
        apiRequest<{ charges: ChargeItem[] }>('/charges'),
        apiRequest<{ transfers: TransferItem[] }>('/transfers'),
        apiRequest<{ invoices: InvoiceItem[]; reconciliation: typeof reconciliation }>('/invoices'),
        apiRequest<{ entries: FeeEntryItem[] }>('/fees/ledger'),
        apiRequest<{ notifications: typeof notifications }>('/notifications'),
      ]);
      setUser(meRes.user);
      setLimits(limRes.summary);
      setTierPolicies(limRes.tierPolicies);
      setContacts(conRes.contacts);
      setLinks(linkRes.links);
      setCharges(chgRes.charges);
      setTransfers(trRes.transfers);
      setInvoices(invRes.invoices);
      setReconciliation(invRes.reconciliation);
      setFeeEntries(feeRes.entries);
      setNotifications(notifRes.notifications);

      if (activeFbUser && activeWallet) {
        for (const c of conRes.contacts) {
          const fp = `${c.nickname}|${c.address}|${c.status}|${c.graceUntil}|${c.linkId ?? ''}`;
          if (syncedContactFingerprintsRef.current.get(c.id) !== fp) {
            syncedContactFingerprintsRef.current.set(c.id, fp);
            void saveContactToFirestore(activeFbUser.uid, activeWallet.address, {
              id: c.id,
              nickname: c.nickname,
              address: c.address,
              network: c.network,
              status: c.status,
              graceUntil: c.graceUntil,
              linkId: c.linkId ?? '',
              createdAt: c.createdAt,
              updatedAt: c.createdAt,
            }).catch((err) => {
              syncedContactFingerprintsRef.current.delete(c.id);
              console.error('Erro ao sincronizar contato no Firestore:', err);
            });
          }
        }

        for (const t of trRes.transfers) {
          if (!t.contact_id) continue;
          const fp = `${t.tx_hash ?? ''}|${t.status}|${t.confirmed_at ?? ''}`;
          if (syncedTransferFingerprintsRef.current.get(t.id) !== fp) {
            syncedTransferFingerprintsRef.current.set(t.id, fp);
            void saveTransferToFirestore(activeFbUser.uid, activeWallet.address, {
              id: t.id,
              contactId: t.contact_id,
              recipientAddress: t.recipient_address,
              recipientNickname: t.recipient_nickname,
              token: t.token as TokenSymbol,
              network: t.network as NetworkKey,
              amountSmallest: t.amount_smallest,
              tokenDecimals: t.token_decimals,
              brlCents: t.brl_cents,
              feeBps: t.fee_bps ?? 50,
              feeUsdMicros: t.fee_usd_micros ?? 0,
              feeBrlCents: t.fee_brl_cents ?? 0,
              txHash: t.tx_hash ?? '',
              status: (t.status as 'pendente' | 'confirmada' | 'confirmado' | 'falhou') || 'pendente',
              createdAt: t.created_at,
              confirmedAt: t.confirmed_at ?? '',
            }).catch((err) => {
              syncedTransferFingerprintsRef.current.delete(t.id);
              console.error('Erro ao sincronizar transferência no Firestore:', err);
            });
          }
        }
      }
    },
    [firebaseUser, user, wallet]
  );

  const handleAuthenticated = useCallback(
    async (
      nextWallet: ConnectedWalletState,
      nextUser: UserProfile,
      activeFirebaseUser?: FirebaseUser | null,
      opts?: { skipWalletSave?: boolean }
    ) => {
      const fbUser = activeFirebaseUser ?? firebaseUser;
      setReconnectError(null);
      setSyncReady(false);
      setWallet(nextWallet);
      setUser(nextUser);
      setConnectModalOpen(false);
      syncedContactFingerprintsRef.current.clear();
      syncedTransferFingerprintsRef.current.clear();

      if (fbUser) {
        if (!opts?.skipWalletSave) {
          setLinkedWallet({
            ownerUid: fbUser.uid,
            address: nextWallet.address,
            providerKind: nextWallet.providerKind,
            providerLabel: nextWallet.providerLabel,
            chainId: nextWallet.chainId,
          });
          setLinkedWalletDetected(true);
        }
        try {
          if (!opts?.skipWalletSave) {
            const saved = await saveLinkedWallet(fbUser.uid, {
              address: nextWallet.address,
              providerKind: nextWallet.providerKind,
              providerLabel: nextWallet.providerLabel,
              chainId: nextWallet.chainId,
            });
            if (saved) {
              setLinkedWallet(saved);
              setLinkedWalletDetected(true);
            }
          }

          const [savedContacts, savedTransfers] = await Promise.all([
            loadSavedContacts(fbUser.uid, nextWallet.address),
            loadSavedTransfers(fbUser.uid, nextWallet.address),
          ]);

          for (const c of savedContacts) {
            syncedContactFingerprintsRef.current.set(
              c.id,
              `${c.nickname}|${c.address}|${c.status}|${c.graceUntil}|${c.linkId}`
            );
          }
          for (const t of savedTransfers) {
            syncedTransferFingerprintsRef.current.set(t.id, `${t.txHash}|${t.status}|${t.confirmedAt}`);
          }

          if (savedContacts.length > 0 || savedTransfers.length > 0) {
            await apiRequest('/sync/restore', {
              method: 'POST',
              body: {
                contacts: savedContacts,
                transfers: savedTransfers,
              },
            });
          }
        } catch (err) {
          console.error('Erro ao restaurar dados persistidos do Firestore:', err);
        }
      }

      setSyncReady(true);
      await Promise.all([
        loadUserWorkspace(nextUser, nextWallet, fbUser),
        refreshEmbeddedStatus(),
      ]);
    },
    [firebaseUser, loadUserWorkspace, refreshEmbeddedStatus]
  );

  const handleReconnectLinkedWallet = useCallback(
    async (target: LinkedWalletRecord, activeFirebaseUser?: FirebaseUser | null) => {
      const isSandbox = target.providerKind === 'sandbox-a' || target.providerKind === 'sandbox-b';
      if (isSandbox && !isAdminSession) {
        setReconnectError(
          'O Modo Sandbox está restrito a contas Google administrativas autorizadas.'
        );
        return;
      }

      setReconnectError(null);
      setReconnectingLinked(true);
      try {
        if (target.providerKind === 'google-embedded') {
          const prov = await apiRequest<EmbeddedProvisionResponse>('/auth/embedded/provision', {
            method: 'POST',
          });
          setSessionToken(prov.token);
          setEmbeddedStatus(prov.embeddedStatus);
          await handleAuthenticated(
            {
              address: prov.wallet.address,
              chainId: prov.wallet.chainId,
              providerKind: 'google-embedded',
              providerLabel: prov.wallet.providerLabel,
              isSandbox: false,
            },
            prov.user,
            activeFirebaseUser
          );
          return;
        }

        if (isSandbox) {
          const { addressA, addressB } = await getSandboxAddresses();
          await apiRequest('/auth/sandbox-init', {
            method: 'POST',
            body: { addressA, addressB },
          });
        }

        const connected = await connectWalletProvider(target.providerKind, target.address);
        const challenge = await apiRequest<{
          nonce: string;
          expiresAt: string;
          issuedAt: string;
          message: string;
        }>('/auth/nonce', {
          method: 'POST',
          body: { address: connected.address, chainId: connected.chainId },
        });
        const signature = await signMessageWithWallet(connected, challenge.message);
        const verified = await apiRequest<{ token: string; user: UserProfile }>('/auth/verify', {
          method: 'POST',
          body: {
            address: connected.address,
            message: challenge.message,
            signature,
            nonce: challenge.nonce,
            isSandbox: connected.isSandbox,
            displayLabel: connected.isSandbox ? connected.providerLabel : undefined,
            providerKind: connected.providerKind,
            providerLabel: connected.providerLabel,
            chainId: connected.chainId,
          },
        });

        setSessionToken(verified.token);
        await handleAuthenticated(connected, verified.user, activeFirebaseUser);
      } catch (err) {
        setReconnectError(
          err instanceof Error
            ? err.message
            : 'Não foi possível reconectar a carteira vinculada.'
        );
      } finally {
        setReconnectingLinked(false);
      }
    },
    [handleAuthenticated, isAdminSession]
  );

  const handleAuthenticatedRef = useRef(handleAuthenticated);
  useEffect(() => {
    handleAuthenticatedRef.current = handleAuthenticated;
  }, [handleAuthenticated]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      if (nextUser && nextUser.emailVerified) {
        autoReconnectAttemptedRef.current = false;
        setFirebaseTokenProvider(() => nextUser.getIdToken());
        setFirebaseUser(nextUser);
        void syncGoogleUserProfile(nextUser).catch((err) => {
          console.error('Erro ao sincronizar perfil Google:', err);
        });

        const existingSession = getSessionToken();
        setRestoringSession(true);

        const buildRestoredWallet = async (
          restoredUser: UserProfile,
          meta: {
            providerKind: WalletProviderKind;
            providerLabel: string;
            chainId: number;
          }
        ): Promise<ConnectedWalletState> => {
          let providerKind: WalletProviderKind = meta.providerKind;
          if (restoredUser.isSandbox) {
            const { addressA } = await getSandboxAddresses();
            providerKind =
              restoredUser.primaryAddress.toLowerCase() === addressA.toLowerCase()
                ? 'sandbox-a'
                : 'sandbox-b';
          }
          const detected = !restoredUser.isSandbox ? getDetectedInjectedWallets() : null;
          const injectedKind =
            providerKind === 'metamask' ||
            providerKind === 'rabby' ||
            providerKind === 'coinbase' ||
            providerKind === 'other'
              ? providerKind
              : 'other';
          return {
            address: restoredUser.primaryAddress as `0x${string}`,
            chainId: meta.chainId || 8453,
            providerKind,
            providerLabel: restoredUser.isSandbox
              ? restoredUser.displayLabel
              : meta.providerLabel || 'Carteira conectada',
            isSandbox: restoredUser.isSandbox,
            provider: detected
              ? (detected[injectedKind] ?? detected.other ?? undefined)
              : undefined,
          };
        };

        void (async () => {
          try {
            const googleSession = await apiRequest<{
              ok: boolean;
              isAdmin?: boolean;
              adminSource?: 'env' | 'database' | null;
            }>('/auth/google-session').catch(() => null);
            const resolvedAdmin = Boolean(googleSession?.isAdmin);
            setIsAdminSession(resolvedAdmin);
            setAdminSource(googleSession?.adminSource ?? null);

            const [savedWallet, embStatusRes] = await Promise.all([
              loadLinkedWallet(nextUser.uid).catch((err) => {
                console.error('Erro ao carregar carteira vinculada:', err);
                return null;
              }),
              apiRequest<{ status: EmbeddedWalletStatus }>('/wallet/embedded/status').catch(() => null),
            ]);
            if (embStatusRes?.status) {
              setEmbeddedStatus(embStatusRes.status);
            }
            setLinkedWallet(savedWallet);

            if (existingSession && getSessionToken()) {
              try {
                const meRes = await apiRequest<{ user: UserProfile }>('/me');
                const restoredUser = meRes.user;
                const matchesEmbedded = Boolean(
                  embStatusRes?.status?.exists &&
                    embStatusRes.status.address?.toLowerCase() ===
                      restoredUser.primaryAddress.toLowerCase()
                );
                const restoredWallet = await buildRestoredWallet(restoredUser, {
                  providerKind: matchesEmbedded
                    ? 'google-embedded'
                    : (savedWallet?.providerKind ?? 'metamask'),
                  providerLabel: matchesEmbedded
                    ? 'Carteira Google'
                    : (savedWallet?.providerLabel ?? 'Carteira conectada'),
                  chainId: savedWallet?.chainId ?? 8453,
                });
                setLinkedWalletDetected(true);
                await handleAuthenticatedRef.current(restoredWallet, restoredUser, nextUser, {
                  skipWalletSave: Boolean(
                    savedWallet &&
                      savedWallet.address.toLowerCase() === restoredUser.primaryAddress.toLowerCase()
                  ),
                });
                return;
              } catch {
                setSessionToken(null);
              }
            }

            const restoreRes = await apiRequest<RestoreLinkedResponse>('/auth/restore-linked', {
              method: 'POST',
            }).catch(() => null);

            if (restoreRes?.embeddedStatus) {
              setEmbeddedStatus(restoreRes.embeddedStatus);
            }

            if (restoreRes?.linked && restoreRes.wallet) {
              const serverLinked: LinkedWalletRecord = {
                ownerUid: nextUser.uid,
                address: restoreRes.wallet.address,
                providerKind: restoreRes.wallet.providerKind,
                providerLabel: restoreRes.wallet.providerLabel,
                chainId: restoreRes.wallet.chainId,
              };
              if (
                !savedWallet ||
                savedWallet.address.toLowerCase() !== serverLinked.address.toLowerCase()
              ) {
                setLinkedWallet(serverLinked);
              }

              if (!restoreRes.autoConnect) {
                autoReconnectAttemptedRef.current = true;
                const check = await checkSilentLinkedWalletAccount(
                  serverLinked.providerKind,
                  serverLinked.address
                );
                setLinkedWalletDetected(check.addressMatch);
                return;
              }

              if (restoreRes.token && restoreRes.user && !restoreRes.restrictedByAdmin) {
                setSessionToken(restoreRes.token);
                const restoredWallet = await buildRestoredWallet(
                  restoreRes.user,
                  restoreRes.wallet
                );
                setLinkedWalletDetected(true);
                await handleAuthenticatedRef.current(
                  restoredWallet,
                  restoreRes.user,
                  nextUser,
                  {
                    skipWalletSave: Boolean(
                      savedWallet &&
                        savedWallet.address.toLowerCase() ===
                          restoreRes.user.primaryAddress.toLowerCase()
                    ),
                  }
                );
                return;
              }

              const check = await checkSilentLinkedWalletAccount(
                serverLinked.providerKind,
                serverLinked.address
              );
              setLinkedWalletDetected(check.addressMatch);
              return;
            }

            if (!savedWallet) {
              try {
                const prov = await apiRequest<EmbeddedProvisionResponse>(
                  '/auth/embedded/provision',
                  { method: 'POST' }
                );
                setSessionToken(prov.token);
                setEmbeddedStatus(prov.embeddedStatus);
                if (prov.created) {
                  setNewlyCreatedEmbeddedAddress(prov.wallet.address);
                  setEmbeddedWelcomeDismissed(false);
                }
                setLinkedWalletDetected(true);
                await handleAuthenticatedRef.current(
                  {
                    address: prov.wallet.address,
                    chainId: prov.wallet.chainId,
                    providerKind: 'google-embedded',
                    providerLabel: prov.wallet.providerLabel,
                    isSandbox: false,
                  },
                  prov.user,
                  nextUser
                );
                return;
              } catch (err) {
                console.error('Erro ao provisionar Carteira Google automaticamente:', err);
                setLinkedWalletDetected(false);
                return;
              }
            }
            const check = await checkSilentLinkedWalletAccount(
              savedWallet.providerKind,
              savedWallet.address
            );
            setLinkedWalletDetected(check.addressMatch);
          } finally {
            setRestoringSession(false);
          }
        })();
      } else {
        autoReconnectAttemptedRef.current = false;
        setRestoringSession(false);
        setFirebaseTokenProvider(null);
        setSessionToken(null);
        setIsAdminSession(false);
        setAdminSource(null);
        setWallet(null);
        setLinkedWallet(null);
        setLinkedWalletDetected(false);
        setReconnectError(null);
        setEmbeddedStatus(null);
        setNewlyCreatedEmbeddedAddress(null);
        setEmbeddedWelcomeDismissed(false);
        setEmbeddedPrompt((prev) => {
          prev?.reject(new Error('Sessão Google encerrada.'));
          return null;
        });
        setSyncReady(false);
        setUser(null);
        setLimits(null);
        setFirebaseUser(null);
        syncedContactFingerprintsRef.current.clear();
        syncedTransferFingerprintsRef.current.clear();
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!wallet || wallet.isSandbox || wallet.provider) return;
    const syncProvider = () => {
      const detected = getDetectedInjectedWallets();
      const kind =
        wallet.providerKind === 'metamask' ||
        wallet.providerKind === 'rabby' ||
        wallet.providerKind === 'coinbase' ||
        wallet.providerKind === 'other'
          ? wallet.providerKind
          : 'other';
      const found = detected[kind] ?? detected.other;
      if (found) {
        setWallet((prev) => (prev && !prev.provider ? { ...prev, provider: found } : prev));
      }
    };
    syncProvider();
    return subscribeWalletDiscovery(syncProvider);
  }, [wallet]);

  useEffect(() => {
    if (!linkedWallet || wallet) return;
    let active = true;
    const check = () => {
      void checkSilentLinkedWalletAccount(linkedWallet.providerKind, linkedWallet.address).then(
        (res) => {
          if (active) setLinkedWalletDetected(res.addressMatch);
        }
      );
    };
    check();
    const unsub = subscribeWalletDiscovery(check);
    const t = window.setTimeout(check, 600);
    return () => {
      active = false;
      unsub();
      window.clearTimeout(t);
    };
  }, [linkedWallet, wallet]);

  useEffect(() => {
    if (
      !firebaseUser ||
      !linkedWallet ||
      wallet ||
      restoringSession ||
      reconnectingLinked ||
      autoReconnectAttemptedRef.current
    ) {
      return;
    }
    const isSandbox = linkedWallet.providerKind === 'sandbox-a' || linkedWallet.providerKind === 'sandbox-b';
    if ((isSandbox && isAdminSession) || (!isSandbox && linkedWalletDetected)) {
      autoReconnectAttemptedRef.current = true;
      void handleReconnectLinkedWallet(linkedWallet, firebaseUser);
    }
  }, [
    firebaseUser,
    linkedWallet,
    linkedWalletDetected,
    isAdminSession,
    wallet,
    restoringSession,
    reconnectingLinked,
    handleReconnectLinkedWallet,
  ]);

  const loadQuote = useCallback(async (force = false) => {
    if (!firebaseUser) return;
    try {
      const res = await apiRequest<{ quote: QuoteSnapshot }>(`/quotes/current${force ? '?force=1' : ''}`);
      setQuote(res.quote);
      setQuoteCountdown(res.quote.nextRefreshSeconds || QUOTE_REFRESH_SECONDS);
    } catch {
      // ignora erro transitório de rede
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (!firebaseUser) return;
    void loadQuote();
    void apiRequest<{ tierPolicies: TierPolicyRow[] }>('/policies/public')
      .then((res) => {
        if (Array.isArray(res.tierPolicies)) {
          setTierPolicies(res.tierPolicies);
        }
      })
      .catch(() => {
        // ignora erro transitório ao buscar políticas públicas
      });

    const syncMarketStatus = () => {
      const next = getFxMarketStatus();
      setMarketStatus((prev) =>
        prev.isOpen === next.isOpen &&
        prev.statusLabel === next.statusLabel &&
        prev.nextOpenLabel === next.nextOpenLabel
          ? prev
          : next
      );
    };

    syncMarketStatus();
    const statusTimer = setInterval(syncMarketStatus, 15_000);
    return () => clearInterval(statusTimer);
  }, [firebaseUser, loadQuote]);

  useEffect(() => {
    if (!firebaseUser || !marketStatus.isOpen) return;
    void loadQuote();
    const poll = setInterval(() => void loadQuote(), 30_000);
    const tick = setInterval(() => {
      const currentStatus = getFxMarketStatus();
      if (!currentStatus.isOpen) {
        setMarketStatus(currentStatus);
        return;
      }
      setQuoteCountdown((prev) => (prev > 1 ? prev - 1 : QUOTE_REFRESH_SECONDS));
    }, 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [firebaseUser, marketStatus.isOpen, loadQuote]);

  const refreshWalletBalances = useCallback(async (targetWallet?: ConnectedWalletState | null) => {
    const activeWallet = targetWallet ?? wallet;
    if (!activeWallet) {
      setWalletBalances([]);
      return;
    }
    setBalancesLoading(true);
    try {
      const next = await readAllMainnetBalances(activeWallet);
      setWalletBalances(next);
    } finally {
      setBalancesLoading(false);
    }
  }, [wallet]);

  useEffect(() => {
    if (!wallet || !user) {
      setWalletBalances([]);
      return;
    }
    void refreshWalletBalances(wallet);
  }, [wallet, user, refreshWalletBalances]);

  useEffect(() => {
    if (!user || !syncReady) return;
    const timer = setInterval(() => {
      void loadUserWorkspace();
    }, 5000);
    return () => clearInterval(timer);
  }, [user, syncReady, loadUserWorkspace]);

  function clearWalletWorkspaceState() {
    setSyncReady(false);
    setWallet(null);
    setUser(null);
    setLimits(null);
    setContacts([]);
    setLinks([]);
    setCharges([]);
    setTransfers([]);
    setInvoices([]);
    setFeeEntries([]);
    setReconciliation(null);
    setNotifications([]);
    setWalletBalances([]);
  }

  function handleDisconnect() {
    autoReconnectAttemptedRef.current = true;
    void apiRequest('/auth/disconnect-wallet', { method: 'POST' }).catch(() => {});
    void apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
    clearWalletWorkspaceState();
  }

  const linkedWalletIsSandbox =
    linkedWallet?.providerKind === 'sandbox-a' || linkedWallet?.providerKind === 'sandbox-b';
  const linkedWalletRestrictedByAdmin = Boolean(linkedWallet && linkedWalletIsSandbox && !isAdminSession);

  function handleSelectSection(nextSection: FullSection) {
    setSection(nextSection);
    setMobileMenuOpen(false);
  }

  async function handleProvisionEmbeddedFromSettings() {
    const prov = await apiRequest<EmbeddedProvisionResponse>('/auth/embedded/provision', {
      method: 'POST',
    });
    setSessionToken(prov.token);
    setEmbeddedStatus(prov.embeddedStatus);
    if (prov.created) {
      setNewlyCreatedEmbeddedAddress(prov.wallet.address);
      setEmbeddedWelcomeDismissed(false);
    }
    await handleAuthenticated(
      {
        address: prov.wallet.address,
        chainId: prov.wallet.chainId,
        providerKind: 'google-embedded',
        providerLabel: prov.wallet.providerLabel,
        isSandbox: false,
      },
      prov.user
    );
  }

  async function handleResetEmbeddedWalletDone(res: ResetEmbeddedResult) {
    setSessionToken(res.token);
    setEmbeddedStatus(res.embeddedStatus);
    setNewlyCreatedEmbeddedAddress(res.wallet.address);
    setEmbeddedWelcomeDismissed(false);
    await handleAuthenticated(
      {
        address: res.wallet.address,
        chainId: res.wallet.chainId,
        providerKind: 'google-embedded',
        providerLabel: res.wallet.providerLabel,
        isSandbox: false,
      },
      res.user
    );
  }

  async function handleUnlinkWallet() {
    if (!firebaseUser) return;
    await unlinkLinkedWallet(firebaseUser.uid).catch(() => {});
    await apiRequest('/auth/linked-wallet', { method: 'DELETE' }).catch(() => {});
    setLinkedWallet(null);
    setLinkedWalletDetected(false);
    setReconnectError(null);
  }

  async function handleGoogleLogout() {
    void apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
    setIsAdminSession(false);
    setAdminSource(null);
    setLinkedWallet(null);
    setLinkedWalletDetected(false);
    setReconnectError(null);
    setEmbeddedStatus(null);
    setNewlyCreatedEmbeddedAddress(null);
    setEmbeddedWelcomeDismissed(false);
    setTierPolicies([]);
    clearWalletWorkspaceState();
    await signOutGoogle();
  }

  const pendingChargesCount = charges.filter((c) => c.role === 'payer' && c.status === 'pendente').length;
  const openInvoice = invoices.find((i) => i.status === 'aberta' || i.status === 'vencida' || i.status === 'fechada');
  const openInvoiceBrlCents = openInvoice ? Math.max(0, openInvoice.total_brl_cents - openInvoice.paid_brl_cents) : 0;
  const openInvoiceUsdMicros = openInvoice
    ? Math.max(0, openInvoice.total_usd_micros - openInvoice.paid_usd_micros)
    : 0;
  const unreadNotifCount = notifications.filter((n) => !n.read_at).length;

  const navItems: Array<{ id: FullSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'send', label: 'Enviar', icon: ArrowUpRight },
    { id: 'charges', label: 'Cobranças', icon: Receipt },
    { id: 'links', label: 'Vínculos', icon: Link2 },
    { id: 'contacts', label: 'Contatos', icon: Users },
    { id: 'invoices', label: 'Faturas e Taxas', icon: FileText },
    { id: 'limits', label: 'Limites e Nível', icon: Shield },
    { id: 'history', label: 'Histórico', icon: History },
    { id: 'settings', label: 'Configurações', icon: SlidersHorizontal },
    ...(isAdminSession ? [{ id: 'admin' as FullSection, label: 'Administração', icon: Settings }] : []),
  ];

  const primaryNavIds: FullSection[] = ['overview', 'send', 'charges', 'invoices'];
  const secondaryNavIds: FullSection[] = [
    'links',
    'contacts',
    'limits',
    'history',
    'settings',
    ...(isAdminSession ? (['admin'] as FullSection[]) : []),
  ];
  const primaryNavItems = navItems.filter((item) => primaryNavIds.includes(item.id));
  const secondaryNavItems = navItems.filter((item) => secondaryNavIds.includes(item.id));
  const isMoreSectionActive = secondaryNavIds.includes(section);

  const quoteTime = quote ? new Date(quote.createdAt).toLocaleTimeString('pt-BR') : '--:--:--';

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="font-display text-xl font-bold tracking-tight">PCP Crypto Transfer</div>
          <p className="text-xs text-[var(--app-text-muted)]">Verificando autenticação Google...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <GoogleLoginGate
        activeMode={themePrefs.activeMode}
        onToggleTheme={toggleQuickThemeMode}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] flex flex-col lg:flex-row transition-colors">
      {/* Sidebar Desktop recolhível */}
      <DesktopSidebar
        primaryItems={primaryNavItems}
        secondaryItems={secondaryNavItems}
        activeSection={section}
        collapsed={sidebarCollapsed}
        hasAuthenticatedWallet={Boolean(wallet && user)}
        pendingChargesCount={pendingChargesCount}
        onSelectSection={(id) => handleSelectSection(id as FullSection)}
        onToggleCollapse={toggleSidebarCollapsed}
      />

      {/* Mobile "Mais" Drawer / Bottom Sheet */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-slate-950/50 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-[var(--app-border)] bg-[var(--app-surface)] p-5 pb-7 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[var(--app-border)] mx-auto" />
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--app-text)]">Mais opções</h2>
              <button
                type="button"
                aria-label="Fechar menu"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg border border-[var(--app-border)] text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {secondaryNavItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                const shortLabel =
                  item.id === 'limits' ? 'Limites' : item.label;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-lg border flex items-center gap-2.5 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
                        : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
                    <span className="truncate">{shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[var(--app-border)] flex items-center justify-between gap-3 text-xs">
              <span className="truncate text-[var(--app-text-muted)]">
                {firebaseUser.displayName || firebaseUser.email}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleGoogleLogout();
                }}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--app-border)] text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sair
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar */}
        <TopBar
          sectionLabel={SECTION_LABELS[section]}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          quote={quote}
          quoteCountdown={quoteCountdown}
          quoteTimeLabel={quoteTime}
          marketStatus={marketStatus}
          onRefreshQuote={() => void loadQuote(true)}
          activeThemeMode={themePrefs.activeMode}
          onToggleThemeMode={toggleQuickThemeMode}
          rightActions={
            <>
              {/* Botão único da carteira (cor conforme nível quando conectado, sem cor quando desconectado) */}
              {wallet && user ? (
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  title={`Carteira conectada: ${user.primaryAddress} · ${TIER_CYCLE_META[user.tier].label}`}
                  aria-label={`Carteira conectada ${shortenAddressCompact(user.primaryAddress)} (${TIER_CYCLE_META[user.tier].label})`}
                  className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface)] whitespace-nowrap cursor-pointer"
                >
                  <Wallet
                    className={`h-4 w-4 shrink-0 ${getTierWalletIconClass(user.tier)}`}
                    aria-hidden="true"
                  />
                  <span className="font-mono tabular-nums">{shortenAddressCompact(user.primaryAddress)}</span>
                </button>
              ) : linkedWallet && !linkedWalletRestrictedByAdmin ? (
                <button
                  type="button"
                  disabled={reconnectingLinked}
                  onClick={() => setConnectModalOpen(true)}
                  title={`Carteira desconectada (${linkedWallet.providerLabel} · ${linkedWallet.address}) · Reconectar ou gerenciar`}
                  aria-label={`Carteira desconectada ${shortenAddressCompact(linkedWallet.address)}`}
                  className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Wallet className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" aria-hidden="true" />
                  <span className="font-mono tabular-nums">
                    {reconnectingLinked
                      ? 'Assinando...'
                      : shortenAddressCompact(linkedWallet.address)}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  title="Conectar carteira Web3"
                  aria-label="Conectar carteira Web3"
                  className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Wallet className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Conectar</span>
                </button>
              )}

              {/* Notificações in-app */}
              {user && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen((v) => !v);
                      if (unreadNotifCount > 0) {
                        void apiRequest('/notifications/read', { method: 'POST' }).then(() =>
                          void loadUserWorkspace()
                        );
                      }
                    }}
                    className="relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] lg:min-w-[36px] lg:min-h-[36px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
                    aria-label="Notificações"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadNotifCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 flex h-2 w-2 rounded-full bg-[var(--app-accent)]" />
                    )}
                  </button>
                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 shadow-lg z-30">
                      <div className="flex items-center justify-between border-b border-[var(--app-border)] pb-2 text-xs font-semibold text-[var(--app-text)]">
                        <span>Notificações no app</span>
                        <button type="button" onClick={() => setNotifOpen(false)} className="text-[var(--app-text-muted)] cursor-pointer">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 max-h-64 space-y-2 overflow-y-auto text-xs">
                        {notifications.length === 0 ? (
                          <p className="py-4 text-center text-[var(--app-text-muted)]">Nenhuma notificação.</p>
                        ) : (
                          notifications.map((n) => (
                            <div key={n.id} className="border-b border-[var(--app-border)] pb-2">
                              <div className="font-medium text-[var(--app-text)]">{n.title}</div>
                              <div className="text-[var(--app-text-muted)]">{n.body}</div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Conta Google autenticada (somente foto) + sair (somente ícone) */}
              <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[var(--app-border)]">
                <div
                  className="flex items-center"
                  title={[firebaseUser.displayName, firebaseUser.email].filter(Boolean).join(' · ') || 'Conta Google'}
                >
                  {firebaseUser.photoURL ? (
                    <img
                      src={firebaseUser.photoURL}
                      alt={firebaseUser.displayName || 'Conta Google'}
                      referrerPolicy="no-referrer"
                      className="h-8 w-8 rounded-full border border-[var(--app-border)] object-cover shrink-0"
                    />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--app-accent-soft)] text-xs font-semibold text-[var(--app-accent-fg)] shrink-0">
                      {(firebaseUser.displayName || firebaseUser.email || 'G')[0].toUpperCase()}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleGoogleLogout()}
                  className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-lg border border-[var(--app-border)] text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)] cursor-pointer"
                  title="Sair da conta Google"
                  aria-label="Sair da conta Google"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </>
          }
          mobileActions={
            <div className="relative flex items-center">
              <button
                type="button"
                aria-label="Abrir menu de ações"
                aria-expanded={mobileActionsOpen}
                onClick={() => setMobileActionsOpen((v) => !v)}
                className="relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mr-2 rounded-lg text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)] cursor-pointer"
              >
                <MoreVertical className="h-5 w-5" />
                {unreadNotifCount > 0 && (
                  <span className="absolute top-2.5 right-2.5 flex h-2 w-2 rounded-full bg-[var(--app-accent)]" />
                )}
              </button>

              {mobileActionsOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30 bg-slate-950/20 lg:hidden"
                    onClick={() => {
                      setMobileActionsOpen(false);
                      setMobileNotifExpanded(false);
                    }}
                  />
                  <div className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2 shadow-xl z-40">
                    {/* Usuário Google */}
                    <div className="flex items-center gap-2.5 border-b border-[var(--app-border)] px-2.5 py-2 mb-1.5">
                      {firebaseUser.photoURL ? (
                        <img
                          src={firebaseUser.photoURL}
                          alt={firebaseUser.displayName || 'Conta Google'}
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 rounded-full border border-[var(--app-border)] object-cover shrink-0"
                        />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--app-accent-soft)] text-xs font-semibold text-[var(--app-accent-fg)] shrink-0">
                          {(firebaseUser.displayName || firebaseUser.email || 'G')[0].toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--app-text)]">
                          {firebaseUser.displayName || 'Conta Google'}
                        </div>
                        {firebaseUser.email && (
                          <div className="truncate text-[11px] text-[var(--app-text-muted)]">
                            {firebaseUser.email}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Cotação USD/BRL */}
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-2.5 py-2 mb-1.5 tabular-nums">
                      <div className="flex items-center gap-2 min-w-0">
                        <QuoteCountdownRing
                          secondsRemaining={quoteCountdown}
                          totalSeconds={QUOTE_REFRESH_SECONDS}
                          quoteTimeLabel={quoteTime}
                          paused={!marketStatus.isOpen}
                          pausedReason={
                            !marketStatus.isOpen
                              ? `${marketStatus.statusLabel} (${marketStatus.windowLabel}) · Retoma ${marketStatus.nextOpenLabel}`
                              : undefined
                          }
                        />
                        <span className="font-mono text-xs font-medium text-[var(--app-text)] truncate">
                          1 USD = R$ {quote ? quote.usdBrl.toFixed(2).replace('.', ',') : '—'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadQuote(true)}
                        aria-label="Atualizar cotação"
                        title="Atualizar cotação"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[var(--app-text-muted)] hover:bg-[var(--app-surface)] hover:text-[var(--app-text)] cursor-pointer shrink-0"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Carteira Web3 */}
                    <button
                      type="button"
                      onClick={() => {
                        setMobileActionsOpen(false);
                        setMobileNotifExpanded(false);
                        setConnectModalOpen(true);
                      }}
                      className="flex w-full items-center justify-between gap-2.5 min-h-[44px] rounded-lg px-2.5 py-2 text-left hover:bg-[var(--app-surface-alt)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Wallet
                          className={`h-4 w-4 shrink-0 ${
                            wallet && user
                              ? getTierWalletIconClass(user.tier)
                              : 'text-[var(--app-text-muted)]'
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-mono text-xs font-medium text-[var(--app-text)]">
                            {wallet && user
                              ? shortenAddressCompact(user.primaryAddress)
                              : linkedWallet && !linkedWalletRestrictedByAdmin
                                ? shortenAddressCompact(linkedWallet.address)
                                : 'Conectar carteira'}
                          </span>
                          <span className="block truncate text-[11px] text-[var(--app-text-muted)]">
                            {wallet && user
                              ? `Conectada · ${TIER_CYCLE_META[user.tier].label}`
                              : linkedWallet && !linkedWalletRestrictedByAdmin
                                ? 'Desconectada · Toque para reconectar'
                                : 'Autenticação SIWE'}
                          </span>
                        </span>
                      </span>
                    </button>

                    {/* Alternar Tema */}
                    <button
                      type="button"
                      onClick={() => {
                        toggleQuickThemeMode();
                        setMobileActionsOpen(false);
                        setMobileNotifExpanded(false);
                      }}
                      className="flex w-full items-center gap-2.5 min-h-[44px] rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
                    >
                      {themePrefs.activeMode === 'light' ? (
                        <Moon className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" />
                      ) : (
                        <Sun className="h-4 w-4 text-amber-400 shrink-0" />
                      )}
                      <span>
                        {themePrefs.activeMode === 'light'
                          ? 'Mudar para Modo Escuro'
                          : 'Mudar para Modo Claro'}
                      </span>
                    </button>

                    {/* Notificações */}
                    {user && (
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !mobileNotifExpanded;
                            setMobileNotifExpanded(next);
                            if (next && unreadNotifCount > 0) {
                              void apiRequest('/notifications/read', { method: 'POST' }).then(() =>
                                void loadUserWorkspace()
                              );
                            }
                          }}
                          className="flex w-full items-center justify-between gap-2.5 min-h-[44px] rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <Bell className="h-4 w-4 text-[var(--app-text-muted)] shrink-0" />
                            <span>Notificações</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            {unreadNotifCount > 0 && (
                              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-md bg-[var(--app-accent-soft)] font-mono text-[11px] font-semibold text-[var(--app-accent-fg)]">
                                {unreadNotifCount}
                              </span>
                            )}
                            {mobileNotifExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5 text-[var(--app-text-muted)]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[var(--app-text-muted)]" />
                            )}
                          </span>
                        </button>
                        {mobileNotifExpanded && (
                          <div className="mt-1 max-h-44 space-y-2 overflow-y-auto rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-2.5 text-xs">
                            {notifications.length === 0 ? (
                              <p className="py-2 text-center text-[var(--app-text-muted)]">
                                Nenhuma notificação.
                              </p>
                            ) : (
                              notifications.map((n) => (
                                <div key={n.id} className="border-b border-[var(--app-border)] pb-1.5 last:border-b-0 last:pb-0">
                                  <div className="font-medium text-[var(--app-text)]">{n.title}</div>
                                  <div className="text-[var(--app-text-muted)]">{n.body}</div>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Sair da conta Google */}
                    <div className="mt-1 border-t border-[var(--app-border)] pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileActionsOpen(false);
                          setMobileNotifExpanded(false);
                          void handleGoogleLogout();
                        }}
                        className="flex w-full items-center gap-2.5 min-h-[44px] rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                      >
                        <LogOut className="h-4 w-4 shrink-0" />
                        <span>Sair da conta Google</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          }
        />

        {/* Conteúdo */}
        <main className="flex-1 px-4 lg:px-8 py-6 pb-24 lg:pb-10 max-w-[1160px] w-full mx-auto flex flex-col gap-5">
          {section !== 'settings' && section !== 'admin' && !restoringSession && (!wallet || !user) && (
            <div
              role="status"
              className="rounded-xl border border-amber-500/40 dark:border-amber-400/35 bg-amber-500/10 px-4 py-3.5 sm:px-5 sm:py-4 flex items-start sm:items-center gap-3.5"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                {linkedWallet && !linkedWalletRestrictedByAdmin ? (
                  <>
                    <div className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                      Modo visualização · Carteira vinculada desconectada (
                      <span className="font-mono">{shortenAddress(linkedWallet.address)}</span>)
                    </div>
                    <p className="text-xs sm:text-[13px] leading-relaxed text-amber-900 dark:text-amber-200/90">
                      {reconnectError
                        ? `${reconnectError} `
                        : 'Você pode navegar livremente por todas as telas. '}
                      Para consultar saldos ou assinar operações, clique no botão da carteira no topo da tela.
                    </p>
                  </>
                ) : linkedWalletRestrictedByAdmin ? (
                  <>
                    <div className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                      Modo visualização · Carteira Sandbox restrita a administradores
                    </div>
                    <p className="text-xs sm:text-[13px] leading-relaxed text-amber-900 dark:text-amber-200/90">
                      Conecte uma carteira Web3 real pelo botão{' '}
                      <strong className="font-semibold text-amber-950 dark:text-white">Conectar</strong> no topo da tela para operar.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                      Modo visualização sem carteira conectada
                    </div>
                    <p className="text-xs sm:text-[13px] leading-relaxed text-amber-900 dark:text-amber-200/90">
                      Você pode navegar por todas as telas, simular valores e consultar limites. Para ver seus saldos ou assinar operações, clique em{' '}
                      <strong className="font-semibold text-amber-950 dark:text-white">Conectar</strong> no topo da tela.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          {newlyCreatedEmbeddedAddress &&
            !embeddedWelcomeDismissed &&
            wallet?.providerKind === 'google-embedded' && (
              <div
                role="status"
                className="rounded-xl border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] p-4 sm:p-5 flex items-start justify-between gap-3"
              >
                <div className="space-y-1.5 text-xs">
                  <div className="text-sm font-semibold text-[var(--app-text)]">
                    Carteira Google criada automaticamente para sua conta
                  </div>
                  <p className="text-[var(--app-text-muted)] leading-relaxed">
                    Endereço pronto para receber USDC/USDT sem precisar instalar extensões:{' '}
                    <code className="font-mono font-semibold text-[var(--app-text)]">
                      {newlyCreatedEmbeddedAddress}
                    </code>
                    . Lembre-se de que transações de envio exigem saldo pequeno de gas nativo na rede escolhida. Como não somos banco e não geramos rendimentos, mantenha aqui apenas saldo operacional de passagem.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSection('settings')}
                      className="rounded-lg bg-[var(--app-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] cursor-pointer"
                    >
                      Configurar PIN opcional ou exportar chave 0x
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmbeddedWelcomeDismissed(true)}
                      className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
                    >
                      Dispensar aviso
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEmbeddedWelcomeDismissed(true)}
                  aria-label="Fechar aviso de boas-vindas"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--app-text-muted)] hover:bg-[var(--app-surface)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

          {section === 'settings' ? (
            <SettingsPage
              preferences={themePrefs}
              onUpdatePreferences={updateThemePrefs}
              embeddedStatus={embeddedStatus}
              walletAddress={wallet?.address ?? null}
              onRefreshEmbeddedStatus={refreshEmbeddedStatus}
              onResetEmbeddedWallet={handleResetEmbeddedWalletDone}
              onProvisionEmbeddedWallet={handleProvisionEmbeddedFromSettings}
            />
          ) : section === 'admin' ? (
            <AdminPage
              isAdmin={isAdminSession}
              adminEmail={firebaseUser?.email ?? null}
              adminSource={adminSource}
            />
          ) : restoringSession ? (
            <div className="mx-auto max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 text-center space-y-2">
              <div className="text-sm font-medium text-[var(--app-text)]">Restaurando conexão da carteira...</div>
              <p className="text-xs text-[var(--app-text-muted)]">
                Verificando o vínculo seguro com sua conta Google.
              </p>
            </div>
          ) : section === 'overview' ? (
            <OverviewPage
              user={user}
              quote={quote}
              limits={limits}
              pendingChargesCount={pendingChargesCount}
              openInvoiceBrlCents={openInvoiceBrlCents}
              openInvoiceUsdMicros={openInvoiceUsdMicros}
              recentTransfers={wallet && user ? transfers : []}
              walletBalances={wallet && user ? walletBalances : undefined}
              balancesLoading={balancesLoading}
              onRefreshBalances={() => void refreshWalletBalances()}
              walletProviderLabel={wallet?.providerLabel}
              walletProviderKind={wallet?.providerKind ?? null}
              onOpenSettings={() => setSection('settings')}
              onNavigate={setSection}
            />
          ) : section === 'send' ? (
            <SendPage
              firebaseUid={firebaseUser.uid}
              wallet={wallet}
              contacts={wallet && user ? contacts : []}
              quote={quote}
              limits={limits}
              walletBalances={wallet && user ? walletBalances : undefined}
              onRefreshBalances={() => refreshWalletBalances()}
              onSuccessNavigateHistory={() => setSection('history')}
              onRefreshData={async () => {
                await Promise.all([loadUserWorkspace(), refreshWalletBalances()]);
              }}
            />
          ) : section === 'contacts' ? (
            <ContactsPage
              firebaseUid={firebaseUser.uid}
              wallet={wallet}
              contacts={wallet && user ? contacts : []}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'links' ? (
            <LinksPage
              wallet={wallet}
              links={wallet && user ? links : []}
              initialInviteToken={pendingInviteToken}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'charges' ? (
            <ChargesPage
              wallet={wallet}
              walletBalances={wallet && user ? walletBalances : undefined}
              links={wallet && user ? links : []}
              charges={wallet && user ? charges : []}
              initialChargePublicId={pendingChargePublicId}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'invoices' ? (
            <InvoicesPage
              wallet={wallet}
              walletBalances={wallet && user ? walletBalances : undefined}
              invoices={wallet && user ? invoices : []}
              feeEntries={wallet && user ? feeEntries : []}
              reconciliation={wallet && user ? reconciliation : null}
              limits={limits}
              quote={quote}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'limits' ? (
            <LimitsPage limits={limits} tierPolicies={tierPolicies} />
          ) : (
            <HistoryPage
              hasWallet={Boolean(wallet && user)}
              transfers={wallet && user ? transfers : []}
              charges={wallet && user ? charges : []}
            />
          )}
        </main>
      </div>

      {/* Navegação inferior fixa no Mobile (<1024px) */}
      <nav
        aria-label="Navegação inferior"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--app-surface)]/95 backdrop-blur-md border-t border-[var(--app-border)] grid grid-cols-5"
      >
        {(
          [
            { id: 'overview' as FullSection, label: 'Visão Geral', icon: LayoutDashboard },
            { id: 'send' as FullSection, label: 'Enviar', icon: ArrowUpRight },
            { id: 'charges' as FullSection, label: 'Cobranças', icon: Receipt },
            { id: 'invoices' as FullSection, label: 'Faturas', icon: FileText },
          ] as const
        ).map((tabItem) => {
          const Icon = tabItem.icon;
          const active = section === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => handleSelectSection(tabItem.id)}
              className={`relative flex flex-col items-center justify-center gap-1 py-1.5 min-h-[56px] text-[11px] font-medium transition-colors cursor-pointer ${
                active ? 'text-[var(--app-accent-fg)]' : 'text-[var(--app-text-muted)]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate max-w-[68px]">{tabItem.label}</span>
              {tabItem.id === 'charges' && pendingChargesCount > 0 && (
                <span className="absolute top-1.5 right-3 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[var(--app-accent)] font-mono text-[10px] font-semibold text-white tabular-nums">
                  {pendingChargesCount}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((v) => !v)}
          className={`flex flex-col items-center justify-center gap-1 py-1.5 min-h-[56px] text-[11px] font-medium transition-colors cursor-pointer ${
            mobileMenuOpen || isMoreSectionActive ? 'text-[var(--app-accent-fg)]' : 'text-[var(--app-text-muted)]'
          }`}
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
          <span>Mais</span>
        </button>
      </nav>

      <ConnectWalletModal
        open={connectModalOpen}
        isAdminSession={isAdminSession}
        linkedWallet={linkedWallet}
        connectedAddress={wallet?.address ?? null}
        onDisconnectSession={handleDisconnect}
        onUnlinkWallet={handleUnlinkWallet}
        onClose={() => setConnectModalOpen(false)}
        onEmbeddedStatusUpdated={(status) => setEmbeddedStatus(status)}
        onAuthenticated={(w, u) => void handleAuthenticated(w, u)}
      />

      <EmbeddedActionModal
        open={Boolean(embeddedPrompt)}
        request={embeddedPrompt?.request ?? null}
        embeddedStatus={embeddedStatus}
        walletBalances={wallet && user ? walletBalances : undefined}
        onCancel={() => {
          const pending = embeddedPrompt;
          setEmbeddedPrompt(null);
          pending?.reject(new Error('Operação cancelada pelo usuário.'));
        }}
        onConfirm={(nextStatus) => {
          if (nextStatus) {
            setEmbeddedStatus(nextStatus);
          }
          const pending = embeddedPrompt;
          setEmbeddedPrompt(null);
          pending?.resolve();
        }}
        onOpenSettings={() => {
          const pending = embeddedPrompt;
          setEmbeddedPrompt(null);
          pending?.reject(new Error('Operação cancelada para reconfigurar PIN nas Configurações.'));
          setSection('settings');
        }}
      />
    </div>
  );
}
