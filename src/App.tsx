import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  FileText,
  History,
  LayoutDashboard,
  Link2,
  LogOut,
  Receipt,
  Settings,
  Shield,
  SlidersHorizontal,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { NetworkKey, TokenSymbol } from '../shared/networks.ts';
import {
  shortenAddress,
  type LimitUsageSummary,
  type QuoteSnapshot,
  type TierLevel,
  type UserProfile,
} from '../shared/types.ts';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  apiRequest,
  getAdminToken,
  getSessionToken,
  setAdminToken,
  setFirebaseTokenProvider,
  setSessionToken,
  subscribeAdminAuthChange,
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
import {
  checkSilentLinkedWalletAccount,
  connectWalletProvider,
  getDetectedInjectedWallets,
  getSandboxAddresses,
  signMessageWithWallet,
  subscribeWalletDiscovery,
  type ConnectedWalletState,
  type WalletProviderKind,
} from './lib/wallet.ts';
import { AdminPage } from './components/AdminPage.tsx';
import { ChargesPage, type ChargeItem } from './components/ChargesPage.tsx';
import { ConnectWalletModal } from './components/ConnectWalletModal.tsx';
import { ContactsPage, type ContactItem } from './components/ContactsPage.tsx';
import { GoogleLoginGate } from './components/GoogleLoginGate.tsx';
import { HistoryPage, type TransferItem } from './components/HistoryPage.tsx';
import { InvoicesPage, type FeeEntryItem, type InvoiceItem } from './components/InvoicesPage.tsx';
import { LimitsPage } from './components/LimitsPage.tsx';
import { LinksPage, type LinkItem } from './components/LinksPage.tsx';
import { OverviewPage, type AppSection } from './components/OverviewPage.tsx';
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
  const [isAdminSession, setIsAdminSession] = useState<boolean>(() => Boolean(getAdminToken()));
  const [wallet, setWallet] = useState<ConnectedWalletState | null>(null);
  const [linkedWallet, setLinkedWallet] = useState<LinkedWalletRecord | null>(null);
  const [linkedWalletDetected, setLinkedWalletDetected] = useState(false);
  const [restoringSession, setRestoringSession] = useState(false);
  const [reconnectingLinked, setReconnectingLinked] = useState(false);
  const [reconnectError, setReconnectError] = useState<string | null>(null);
  const [syncReady, setSyncReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [quote, setQuote] = useState<QuoteSnapshot | null>(null);
  const [quoteCountdown, setQuoteCountdown] = useState(60);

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

  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const [pendingChargePublicId, setPendingChargePublicId] = useState<string | null>(null);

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
              status: (t.status as 'pendente' | 'confirmado' | 'falhou') || 'pendente',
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
      await loadUserWorkspace(nextUser, nextWallet, fbUser);
    },
    [firebaseUser, loadUserWorkspace]
  );

  const handleReconnectLinkedWallet = useCallback(
    async (target: LinkedWalletRecord, activeFirebaseUser?: FirebaseUser | null) => {
      const isSandbox = target.providerKind === 'sandbox-a' || target.providerKind === 'sandbox-b';
      if (isSandbox && !getAdminToken()) {
        setReconnectError(
          'O Modo Sandbox está restrito a administradores. Autentique na aba Administração para usar esta conta.'
        );
        return;
      }

      setReconnectError(null);
      setReconnectingLinked(true);
      try {
        if (isSandbox) {
          const { addressA, addressB } = await getSandboxAddresses();
          await apiRequest('/auth/sandbox-init', {
            method: 'POST',
            useAdminToken: true,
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
          useAdminToken: isSandbox,
          body: {
            address: connected.address,
            message: challenge.message,
            signature,
            nonce: challenge.nonce,
            isSandbox: connected.isSandbox,
            displayLabel: connected.isSandbox ? connected.providerLabel : undefined,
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
    [handleAuthenticated]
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
        const existingAdmin = getAdminToken();
        if (existingSession) {
          setRestoringSession(true);
        }

        void (async () => {
          try {
            if (existingAdmin) {
              await apiRequest('/admin/session', { useAdminToken: true }).catch(() => {
                // Se expirado/inválido, apiRequest já limpa adminToken automaticamente
              });
            }

            const savedWallet = await loadLinkedWallet(nextUser.uid).catch((err) => {
              console.error('Erro ao carregar carteira vinculada:', err);
              return null;
            });
            setLinkedWallet(savedWallet);

            if (existingSession && getSessionToken()) {
              try {
                const meRes = await apiRequest<{ user: UserProfile }>('/me', {
                  includeAdminToken: true,
                });
                const restoredUser = meRes.user;
                let providerKind: WalletProviderKind = savedWallet?.providerKind ?? 'metamask';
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
                const restoredWallet: ConnectedWalletState = {
                  address: restoredUser.primaryAddress as `0x${string}`,
                  chainId: savedWallet?.chainId ?? 8453,
                  providerKind,
                  providerLabel: restoredUser.isSandbox
                    ? restoredUser.displayLabel
                    : savedWallet?.providerLabel ?? 'Carteira conectada',
                  isSandbox: restoredUser.isSandbox,
                  provider: detected
                    ? (detected[injectedKind] ?? detected.other ?? undefined)
                    : undefined,
                };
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

            if (!savedWallet) {
              setLinkedWalletDetected(false);
              return;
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
        setAdminToken(null);
        setWallet(null);
        setLinkedWallet(null);
        setLinkedWalletDetected(false);
        setReconnectError(null);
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
    return subscribeAdminAuthChange((hasAdmin) => {
      setIsAdminSession(hasAdmin);
      if (!hasAdmin) {
        setWallet((prev) => {
          if (prev?.isSandbox) {
            void apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
            setSessionToken(null);
            setSyncReady(false);
            setUser(null);
            setLimits(null);
            return null;
          }
          return prev;
        });
      }
    });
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
      setQuoteCountdown(res.quote.nextRefreshSeconds);
    } catch {
      // ignora erro transitório de rede
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (!firebaseUser) return;
    void loadQuote();
    const poll = setInterval(() => void loadQuote(), 30_000);
    const tick = setInterval(() => {
      setQuoteCountdown((prev) => (prev > 1 ? prev - 1 : 60));
    }, 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [firebaseUser, loadQuote]);

  useEffect(() => {
    if (!user || !syncReady) return;
    const timer = setInterval(() => {
      void loadUserWorkspace();
    }, 5000);
    return () => clearInterval(timer);
  }, [user, syncReady, loadUserWorkspace]);

  function handleDisconnect() {
    autoReconnectAttemptedRef.current = true;
    void apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
    setSyncReady(false);
    setWallet(null);
    setUser(null);
    setLimits(null);
  }

  const linkedWalletIsSandbox =
    linkedWallet?.providerKind === 'sandbox-a' || linkedWallet?.providerKind === 'sandbox-b';
  const linkedWalletRestrictedByAdmin = Boolean(linkedWallet && linkedWalletIsSandbox && !isAdminSession);

  function handleSelectSection(nextSection: FullSection) {
    setSection(nextSection);
    setMobileMenuOpen(false);
    if (nextSection === 'settings' || nextSection === 'admin' || (wallet && user)) {
      return;
    }
    if (linkedWallet && !linkedWalletRestrictedByAdmin && !reconnectingLinked) {
      void handleReconnectLinkedWallet(linkedWallet);
    } else {
      setConnectModalOpen(true);
    }
  }

  async function handleUnlinkWallet() {
    if (!firebaseUser) return;
    await unlinkLinkedWallet(firebaseUser.uid);
    setLinkedWallet(null);
    setLinkedWalletDetected(false);
    setReconnectError(null);
  }

  async function handleGoogleLogout() {
    void apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
    setAdminToken(null);
    setSyncReady(false);
    setWallet(null);
    setLinkedWallet(null);
    setLinkedWalletDetected(false);
    setReconnectError(null);
    setUser(null);
    setLimits(null);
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
    { id: 'admin', label: 'Administração', icon: Settings },
  ];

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
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] flex transition-colors">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[var(--app-border)] lg:bg-[var(--app-surface)]">
        <div className="flex h-16 items-center px-6 border-b border-[var(--app-border)]">
          <span className="font-display text-lg font-bold tracking-tight text-[var(--app-text)]">PCP Crypto Transfer</span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const requiresWallet = item.id !== 'settings' && item.id !== 'admin';
            const locked = requiresWallet && (!wallet || !user);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
                    : 'text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${active ? 'text-[var(--app-accent-fg)]' : 'text-[var(--app-text-muted)]'}`} />
                  {item.label}
                </span>
                {item.id === 'charges' && pendingChargesCount > 0 ? (
                  <span className="font-mono text-xs font-semibold text-[var(--app-accent-fg)] tabular-nums">
                    {pendingChargesCount}
                  </span>
                ) : locked ? (
                  <span className="text-[10px] font-medium text-[var(--app-text-muted)] opacity-75">
                    SIWE
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--app-border)] p-4 text-[11px] leading-relaxed text-[var(--app-text-muted)]">
          Não custodial · Rede pública rastreável (sem anonimato) · Cotação apenas referência.
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-50 flex w-64 flex-col bg-[var(--app-surface)] border-r border-[var(--app-border)]">
            <div className="flex h-16 items-center justify-between px-5 border-b border-[var(--app-border)]">
              <span className="font-display text-lg font-bold text-[var(--app-text)]">PCP Crypto Transfer</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="text-[var(--app-text-muted)]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 px-3 py-4">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active
                        ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
                        : 'text-[var(--app-text-muted)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </aside>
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
          onRefreshQuote={() => void loadQuote(true)}
          activeThemeMode={themePrefs.activeMode}
          onToggleThemeMode={toggleQuickThemeMode}
          rightActions={
            <>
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
                    className="relative rounded-lg border border-[var(--app-border)] p-2 text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)]"
                    aria-label="Notificações"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadNotifCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--app-accent)] text-[10px] font-bold text-white">
                        {unreadNotifCount}
                      </span>
                    )}
                  </button>
                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 shadow-lg z-30">
                      <div className="flex items-center justify-between border-b border-[var(--app-border)] pb-2 text-xs font-semibold text-[var(--app-text)]">
                        <span>Notificações no app</span>
                        <button type="button" onClick={() => setNotifOpen(false)} className="text-[var(--app-text-muted)]">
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

              {/* Botão principal da carteira */}
              {wallet && user ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConnectModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] whitespace-nowrap"
                  >
                    <Wallet className="h-3.5 w-3.5 text-[var(--app-accent-fg)]" />
                    <span className="font-mono">{shortenAddress(user.primaryAddress)}</span>
                    <span className="text-[var(--app-text-muted)]">·</span>
                    <span>{user.tier}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="rounded-lg border border-[var(--app-border)] p-2 text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)]"
                    title="Desconectar sessão da carteira"
                  >
                    <Wallet className="h-4 w-4" />
                  </button>
                </div>
              ) : linkedWallet && !linkedWalletRestrictedByAdmin ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={reconnectingLinked}
                    onClick={() => void handleReconnectLinkedWallet(linkedWallet)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--app-accent)] px-3 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                    title={`Reconectar ${linkedWallet.providerLabel} (${linkedWallet.address})`}
                  >
                    <Wallet className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {reconnectingLinked
                        ? 'Assinando...'
                        : `Reconectar · ${shortenAddress(linkedWallet.address)}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConnectModalOpen(true)}
                    className="hidden sm:inline-flex rounded-lg border border-[var(--app-border)] px-2.5 py-2 text-xs font-medium text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)] whitespace-nowrap"
                  >
                    Opções
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--app-accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] whitespace-nowrap shrink-0"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  Conectar carteira
                </button>
              )}

              {/* Conta Google autenticada + sair */}
              <div className="flex items-center gap-2 pl-2 border-l border-[var(--app-border)]">
                <div
                  className="hidden xl:flex items-center gap-2 text-xs text-[var(--app-text-muted)] max-w-[140px] truncate"
                  title={firebaseUser.email || ''}
                >
                  {firebaseUser.photoURL ? (
                    <img
                      src={firebaseUser.photoURL}
                      alt={firebaseUser.displayName || 'Conta Google'}
                      referrerPolicy="no-referrer"
                      className="h-6 w-6 rounded-full border border-[var(--app-border)] object-cover shrink-0"
                    />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--app-accent-soft)] text-[11px] font-semibold text-[var(--app-accent-fg)] shrink-0">
                      {(firebaseUser.displayName || firebaseUser.email || 'G')[0].toUpperCase()}
                    </span>
                  )}
                  <span className="truncate font-medium text-[var(--app-text)]">
                    {firebaseUser.displayName || firebaseUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleGoogleLogout()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] px-2.5 py-2 text-xs font-medium text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)] whitespace-nowrap"
                  title="Sair da conta Google"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Sair</span>
                </button>
              </div>
            </>
          }
        />

        {/* Conteúdo */}
        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {section === 'settings' ? (
            <SettingsPage preferences={themePrefs} onUpdatePreferences={updateThemePrefs} />
          ) : section === 'admin' ? (
            <AdminPage />
          ) : !wallet || !user ? (
            <div className="mx-auto max-w-2xl rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-8 space-y-6">
              <div>
                <h2 className="text-2xl font-semibold text-[var(--app-text)] text-balance">
                  {section !== 'overview'
                    ? `Confirme sua carteira para abrir ${SECTION_LABELS[section]}`
                    : 'Envio e cobrança de stablecoins em R$, direto da sua carteira.'}
                </h2>
                <p className="mt-2 text-sm text-[var(--app-text-muted)] leading-relaxed">
                  {linkedWalletRestrictedByAdmin
                    ? 'A carteira Sandbox vinculada anteriormente está disponível apenas para sessões administrativas neste momento. Conecte uma carteira Web3 real ou entre na aba Administração para liberar o Sandbox.'
                    : linkedWallet
                      ? `Sua carteira ${linkedWallet.providerLabel} está vinculada à conta Google, mas a sessão SIWE (EIP-4361) precisa ser confirmada após cada novo login ou atualização do servidor para liberar ${SECTION_LABELS[section]} e demais menus.`
                      : 'Conecte sua carteira via assinatura SIWE (EIP-4361) para cadastrar contatos, enviar USDC e USDT nas principais redes L2 e cobrar pessoas com quem você tenha vínculo mútuo.'}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-y border-[var(--app-border)] py-5 text-xs text-[var(--app-text-muted)]">
                <div>
                  <div className="font-semibold text-[var(--app-text)]">Sem custódia</div>
                  <p className="mt-1">Você assina cada transferência na carteira. Nunca pedimos chaves ou seed phrases.</p>
                </div>
                <div>
                  <div className="font-semibold text-[var(--app-text)]">Taxa em fatura</div>
                  <p className="mt-1">0,50% no envio e 1,00% na cobrança (paga por quem cobra), acumulada em fatura periódica.</p>
                </div>
                <div>
                  <div className="font-semibold text-[var(--app-text)]">Privacidade realista</div>
                  <p className="mt-1">Vínculos e apelidos ficam criptografados fora da chain. Blockchain pública é rastreável.</p>
                </div>
              </div>

              {linkedWallet && (
                <div className="rounded-xl border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[var(--app-accent-fg)]">
                        {linkedWalletRestrictedByAdmin
                          ? 'Conta Sandbox vinculada (restrita a administradores)'
                          : 'Carteira vinculada (aguardando assinatura SIWE)'}
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-[var(--app-text)]">
                        {linkedWallet.providerLabel} ·{' '}
                        <span className="font-mono">{shortenAddress(linkedWallet.address)}</span>
                      </div>
                      <div className="mt-0.5 break-all font-mono text-[11px] text-[var(--app-text-muted)]">
                        {linkedWallet.address}
                      </div>
                    </div>
                    {linkedWalletRestrictedByAdmin ? (
                      <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                        Requer login admin
                      </span>
                    ) : linkedWalletDetected ? (
                      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        Autorizada no navegador
                      </span>
                    ) : null}
                  </div>

                  {reconnectError && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">{reconnectError}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    {linkedWalletRestrictedByAdmin ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setConnectModalOpen(true)}
                          className="inline-flex items-center gap-2 rounded-lg bg-[var(--app-accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)]"
                        >
                          <Wallet className="h-4 w-4" />
                          Conectar carteira real
                        </button>
                        <button
                          type="button"
                          onClick={() => setSection('admin')}
                          className="inline-flex items-center gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-sm font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                        >
                          Ir para Administração
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={reconnectingLinked}
                          onClick={() => void handleReconnectLinkedWallet(linkedWallet)}
                          className="inline-flex items-center gap-2 rounded-lg bg-[var(--app-accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50"
                        >
                          <Wallet className="h-4 w-4" />
                          {reconnectingLinked
                            ? 'Assinando sessão SIWE...'
                            : 'Reconectar carteira vinculada'}
                        </button>
                        <button
                          type="button"
                          disabled={reconnectingLinked}
                          onClick={() => setConnectModalOpen(true)}
                          className="inline-flex items-center gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-sm font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                        >
                          Trocar carteira
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={reconnectingLinked}
                      onClick={() => void handleUnlinkWallet()}
                      className="inline-flex items-center rounded-lg border border-[var(--app-border)] px-3.5 py-2.5 text-xs font-medium text-[var(--app-text-muted)] hover:bg-[var(--app-surface)] hover:text-[var(--app-text)]"
                    >
                      Desvincular da conta
                    </button>
                  </div>
                </div>
              )}

              {!linkedWallet && (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setConnectModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--app-accent)] px-5 py-3 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)]"
                  >
                    <Wallet className="h-4 w-4" />
                    {isAdminSession ? 'Conectar carteira ou entrar no Modo Sandbox' : 'Conectar carteira Web3'}
                  </button>
                </div>
              )}
            </div>
          ) : section === 'overview' ? (
            <OverviewPage
              user={user}
              quote={quote}
              limits={limits}
              pendingChargesCount={pendingChargesCount}
              openInvoiceBrlCents={openInvoiceBrlCents}
              openInvoiceUsdMicros={openInvoiceUsdMicros}
              recentTransfers={transfers}
              onNavigate={setSection}
            />
          ) : section === 'send' ? (
            <SendPage
              firebaseUid={firebaseUser.uid}
              wallet={wallet}
              contacts={contacts}
              quote={quote}
              limits={limits}
              onSuccessNavigateHistory={() => setSection('history')}
              onRefreshData={loadUserWorkspace}
            />
          ) : section === 'contacts' ? (
            <ContactsPage
              firebaseUid={firebaseUser.uid}
              wallet={wallet}
              contacts={contacts}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'links' ? (
            <LinksPage
              wallet={wallet}
              links={links}
              initialInviteToken={pendingInviteToken}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'charges' ? (
            <ChargesPage
              wallet={wallet}
              links={links}
              charges={charges}
              initialChargePublicId={pendingChargePublicId}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'invoices' ? (
            <InvoicesPage
              wallet={wallet}
              invoices={invoices}
              feeEntries={feeEntries}
              reconciliation={reconciliation}
              limits={limits}
              quote={quote}
              onRefresh={loadUserWorkspace}
            />
          ) : section === 'limits' ? (
            <LimitsPage limits={limits} tierPolicies={tierPolicies} />
          ) : (
            <HistoryPage transfers={transfers} charges={charges} />
          )}
        </main>
      </div>

      <ConnectWalletModal
        open={connectModalOpen}
        isAdminSession={isAdminSession}
        linkedWallet={linkedWallet}
        onUnlinkWallet={handleUnlinkWallet}
        onClose={() => setConnectModalOpen(false)}
        onAuthenticated={(w, u) => void handleAuthenticated(w, u)}
      />
    </div>
  );
}
