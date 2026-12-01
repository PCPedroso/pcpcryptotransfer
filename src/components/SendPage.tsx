import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Fuel, Info, Lock, RefreshCw, Send, ShieldCheck, Timer, Wallet } from 'lucide-react';
import { NETWORK_LIST, getNetworkConfig, type NetworkKey, type TokenSymbol } from '../../shared/networks.ts';
import {
  formatBrlFromCents,
  formatTokenUnits,
  formatUsdFromMicros,
  parseTokenInputToSmallest,
  type LimitUsageSummary,
  type QuoteLockDTO,
  type QuoteSnapshot,
} from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import { saveTransferToFirestore } from '../lib/firebase.ts';
import {
  executeDirectErc20Transfer,
  readWalletNetworkBalances,
  type ConnectedWalletState,
  type NetworkWalletBalances,
} from '../lib/wallet.ts';
import type { ContactItem } from './ContactsPage.tsx';

interface Props {
  firebaseUid?: string;
  wallet?: ConnectedWalletState | null;
  contacts: ContactItem[];
  quote: QuoteSnapshot | null;
  limits: LimitUsageSummary | null;
  walletBalances?: NetworkWalletBalances[];
  onRefreshBalances?: () => Promise<void> | void;
  onSuccessNavigateHistory: () => void;
  onRefreshData: () => Promise<void>;
}

export function SendPage({
  firebaseUid,
  wallet = null,
  contacts,
  quote,
  limits,
  walletBalances,
  onRefreshBalances,
  onSuccessNavigateHistory,
  onRefreshData,
}: Props) {
  const activeContacts = useMemo(
    () => contacts.filter((c) => c.status !== 'bloqueado' && Boolean(getNetworkConfig(c.network))),
    [contacts]
  );
  const [contactId, setContactId] = useState<string>('');
  const selectedContact = activeContacts.find((c) => c.id === contactId) ?? null;
  const [previewNetwork, setPreviewNetwork] = useState<NetworkKey>('base');

  const networkKey: NetworkKey = selectedContact?.network ?? previewNetwork;
  const networkConfig = getNetworkConfig(networkKey);
  const availableTokens = useMemo(
    () => (networkConfig ? (Object.keys(networkConfig.tokens) as TokenSymbol[]) : ['USDC' as TokenSymbol]),
    [networkConfig]
  );
  const [token, setToken] = useState<TokenSymbol>('USDC');

  useEffect(() => {
    if (!availableTokens.includes(token)) {
      setToken(availableTokens[0] ?? 'USDC');
    }
  }, [availableTokens, token]);

  useEffect(() => {
    if (!contactId && activeContacts.length > 0) {
      setContactId(activeContacts[0].id);
    }
  }, [activeContacts, contactId]);

  const [inputMode, setInputMode] = useState<'brl' | 'token'>('brl');
  const [brlText, setBrlText] = useState('150,00');
  const [tokenText, setTokenText] = useState('26.00');
  const cachedNetworkBalance = useMemo(
    () => walletBalances?.find((item) => item.networkKey === networkKey) ?? null,
    [walletBalances, networkKey]
  );
  const [fetchedNetworkBalance, setFetchedNetworkBalance] = useState<NetworkWalletBalances | null>(null);
  const [loadingNetworkBalance, setLoadingNetworkBalance] = useState(false);

  const loadNetworkBalances = useCallback(async () => {
    if (!wallet) return;
    setLoadingNetworkBalance(true);
    try {
      const res = await readWalletNetworkBalances(wallet, networkKey);
      setFetchedNetworkBalance(res);
    } finally {
      setLoadingNetworkBalance(false);
    }
  }, [wallet, networkKey]);

  useEffect(() => {
    setFetchedNetworkBalance(null);
    if (!wallet || cachedNetworkBalance) return;
    let active = true;
    setLoadingNetworkBalance(true);
    void readWalletNetworkBalances(wallet, networkKey)
      .then((res) => {
        if (active) setFetchedNetworkBalance(res);
      })
      .finally(() => {
        if (active) setLoadingNetworkBalance(false);
      });
    return () => {
      active = false;
    };
  }, [wallet, networkKey, cachedNetworkBalance]);

  const activeNetworkBalance = fetchedNetworkBalance ?? cachedNetworkBalance;
  const nativeGasSymbol = activeNetworkBalance?.nativeSymbol ?? networkConfig?.nativeCurrencySymbol ?? 'ETH';
  const hasZeroNativeGas = useMemo(() => {
    if (!wallet || !activeNetworkBalance || activeNetworkBalance.nativeStatus === 'error') return false;
    try {
      return BigInt(activeNetworkBalance.nativeBalanceWei) === 0n;
    } catch {
      return false;
    }
  }, [wallet, activeNetworkBalance]);

  const rateBrl = quote ? (token === 'USDC' ? quote.usdcBrl : quote.usdtBrl) : 5.75;

  function handleBrlChange(val: string) {
    setInputMode('brl');
    setBrlText(val);
    const num = Number(val.replace(/\./g, '').replace(',', '.'));
    if (Number.isFinite(num) && num > 0 && rateBrl > 0) {
      setTokenText((num / rateBrl).toFixed(4).replace('.', ','));
    } else {
      setTokenText('');
    }
  }

  function handleTokenChange(val: string) {
    setInputMode('token');
    setTokenText(val);
    const num = Number(val.replace(/\./g, '').replace(',', '.'));
    if (Number.isFinite(num) && num > 0 && rateBrl > 0) {
      setBrlText((num * rateBrl).toFixed(2).replace('.', ','));
    } else {
      setBrlText('');
    }
  }

  const [quoteLock, setQuoteLock] = useState<QuoteLockDTO | null>(null);
  const [lockCountdown, setLockCountdown] = useState(0);
  const [creatingLock, setCreatingLock] = useState(false);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txDoneHash, setTxDoneHash] = useState<string | null>(null);

  useEffect(() => {
    if (!quoteLock) return;
    const interval = setInterval(() => {
      const rem = Math.max(0, Math.floor((new Date(quoteLock.expiresAt).getTime() - Date.now()) / 1000));
      setLockCountdown(rem);
    }, 500);
    return () => clearInterval(interval);
  }, [quoteLock]);

  async function handleReviewSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTxDoneHash(null);
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para travar a cotação e enviar.');
      return;
    }
    if (!selectedContact) {
      setError('Selecione ou cadastre um contato primeiro.');
      return;
    }

    const tokDecimals = networkConfig?.tokens[token]?.decimals ?? 6;
    const brlNum = Number(brlText.replace(/\./g, '').replace(',', '.'));
    const brlCents = Math.round(brlNum * 100);
    const tokSmallest = parseTokenInputToSmallest(tokenText, tokDecimals);

    setCreatingLock(true);
    try {
      const res = await apiRequest<{ quoteLock: QuoteLockDTO }>('/quote-locks', {
        method: 'POST',
        body: {
          opType: 'send',
          network: networkKey,
          token,
          inputMode,
          brlCents: inputMode === 'brl' ? brlCents : undefined,
          tokenAmountSmallest: inputMode === 'token' && tokSmallest ? tokSmallest : undefined,
        },
      });
      setQuoteLock(res.quoteLock);
      setLockCountdown(res.quoteLock.secondsRemaining);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao travar cotação.');
    } finally {
      setCreatingLock(false);
    }
  }

  async function handleConfirmAndSign() {
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para assinar o envio.');
      return;
    }
    if (!quoteLock || !selectedContact) return;
    if (lockCountdown <= 0) {
      setError('A trava de 45s expirou. Clique em Recalcular cotação.');
      return;
    }

    setError(null);
    setSigning(true);
    try {
      const idempotencyKey = crypto.randomUUID();
      const intentRes = await apiRequest<{
        transfer: {
          id: string;
          recipientAddress: `0x${string}`;
          recipientNickname?: string;
          amountSmallest: string;
          tokenDecimals?: number;
          brlCents?: number;
          feeBps?: number;
          feeUsdMicros?: number;
          feeBrlCents?: number;
        };
      }>('/transfers/intent', {
        method: 'POST',
        body: {
          contactId: selectedContact.id,
          network: networkKey,
          token,
          quoteLockId: quoteLock.id,
          idempotencyKey,
        },
      });

      const txHash = await executeDirectErc20Transfer({
        wallet,
        networkKey,
        tokenSymbol: token,
        to: intentRes.transfer.recipientAddress,
        amountSmallest: intentRes.transfer.amountSmallest,
      });

      await apiRequest(`/transfers/${intentRes.transfer.id}/tx`, {
        method: 'POST',
        body: { txHash },
      });

      if (firebaseUid) {
        await saveTransferToFirestore(firebaseUid, wallet.address, {
          id: intentRes.transfer.id,
          contactId: selectedContact.id,
          recipientAddress: intentRes.transfer.recipientAddress,
          recipientNickname: intentRes.transfer.recipientNickname || selectedContact.nickname,
          token: quoteLock.token,
          network: networkKey,
          amountSmallest: intentRes.transfer.amountSmallest,
          tokenDecimals: intentRes.transfer.tokenDecimals ?? quoteLock.tokenDecimals,
          brlCents: intentRes.transfer.brlCents ?? quoteLock.brlCents,
          feeBps: intentRes.transfer.feeBps ?? quoteLock.feeBps,
          feeUsdMicros: intentRes.transfer.feeUsdMicros ?? quoteLock.feeUsdMicros,
          feeBrlCents: intentRes.transfer.feeBrlCents ?? quoteLock.feeBrlCents,
          txHash,
          status: 'pendente',
          createdAt: new Date().toISOString(),
          confirmedAt: '',
        }).catch((err) => console.error('Erro ao salvar transferência no Firestore:', err));
      }

      setTxDoneHash(txHash);
      setQuoteLock(null);
      await onRefreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao assinar ou transmitir transação.');
    } finally {
      setSigning(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Coluna esquerda (7 cols): Saldos na rede + Formulário */}
      <form
        onSubmit={handleReviewSend}
        className="lg:col-span-7 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 lg:p-6 flex flex-col gap-5"
      >
        <div className="border-b border-[var(--app-border)] pb-4">
          <h2 className="font-display text-base font-semibold text-[var(--app-text)]">
            Enviar stablecoin para contato
          </h2>
          <p className="mt-1 text-xs text-[var(--app-text-muted)]">
            Transferência ERC-20 direta da sua carteira para o destinatário (sem approve nem contrato intermediário). Taxa acumulada na fatura.
          </p>
        </div>

        {/* Saldos individuais da carteira na rede ativa (USDC e USDT) */}
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-[var(--app-text)]">
              <Wallet className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
              <span>
                Saldo atual na rede {networkConfig?.name ?? networkKey}
                {!selectedContact && ' (padrão)'}
              </span>
            </div>
            <span className="text-xs font-medium text-[var(--app-text-muted)]">
              {networkConfig?.shortName ?? networkKey}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(['USDC', 'USDT'] as TokenSymbol[]).map((sym) => {
              const entry = activeNetworkBalance?.tokens[sym];
              const isSupportedOnNet = Boolean(networkConfig?.tokens[sym]);
              const isSelected = token === sym && isSupportedOnNet;
              const tokenRate = quote ? (sym === 'USDC' ? quote.usdcBrl : quote.usdtBrl) : 0;

              let estBrl = '';
              if (entry?.supported && entry.status === 'ok' && tokenRate > 0) {
                const units = Number(entry.balanceSmallest) / 10 ** entry.decimals;
                estBrl = formatBrlFromCents(Math.round(units * tokenRate * 100));
              }

              const restrictionReason = 'Apenas USDC nativo habilitado nesta rede';

              return (
                <button
                  key={sym}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={!isSupportedOnNet}
                  onClick={() => {
                    if (isSupportedOnNet) {
                      setToken(sym);
                      setQuoteLock(null);
                    }
                  }}
                  className={`min-h-[44px] rounded-lg p-3.5 text-left transition-colors flex flex-col gap-1 ${
                    !isSupportedOnNet
                      ? 'cursor-not-allowed border border-[var(--app-border)] bg-[var(--app-surface)]/50 opacity-75'
                      : isSelected
                        ? 'border-2 border-[var(--app-accent)] bg-[var(--app-surface)] cursor-pointer'
                        : 'border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-alt)] cursor-pointer'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--app-text)]">
                      {sym === 'USDC' ? 'USDC Nativo' : 'USDT Oficial'}
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        !isSupportedOnNet
                          ? 'text-[var(--app-text-muted)]'
                          : isSelected
                            ? 'text-[var(--app-accent-fg)]'
                            : 'text-[var(--app-text-muted)]'
                      }`}
                    >
                      {!isSupportedOnNet
                        ? 'Indisponível na rede'
                        : isSelected
                          ? 'Selecionado'
                          : 'Clique para usar'}
                    </span>
                  </div>
                  {!isSupportedOnNet ? (
                    <div className="mt-1 text-[11px] text-[var(--app-text-muted)]">{restrictionReason}</div>
                  ) : entry?.status === 'error' ? (
                    <div className="mt-1 text-xs text-amber-600 dark:text-amber-400">Falha ao consultar RPC</div>
                  ) : (
                    <>
                      <span className="font-mono text-base font-semibold text-[var(--app-text)] tabular-nums">
                        {!wallet
                          ? `— ${sym}`
                          : entry
                            ? `${entry.formatted} ${sym}`
                            : loadingNetworkBalance
                              ? '...'
                              : `0 ${sym}`}
                      </span>
                      {estBrl && (
                        <span className="font-mono text-[11px] text-[var(--app-text-muted)] tabular-nums">
                          ≈ {estBrl}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1.5 border-t border-[var(--app-border)] pt-2.5 text-xs text-[var(--app-text-muted)] tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--app-text)]">
                <Fuel className="h-3.5 w-3.5 text-[var(--app-accent-fg)] shrink-0" aria-hidden="true" />
                <span>
                  Saldo de gás ({nativeGasSymbol}):{' '}
                  <strong>
                    {!wallet
                      ? `— ${nativeGasSymbol}`
                      : activeNetworkBalance?.nativeStatus === 'error'
                        ? 'Falha ao consultar'
                        : activeNetworkBalance
                          ? `${formatTokenUnits(activeNetworkBalance.nativeBalanceWei, 18, 5)} ${nativeGasSymbol}`
                          : loadingNetworkBalance
                            ? '...'
                            : `0 ${nativeGasSymbol}`}
                  </strong>
                </span>
                <span className="text-[var(--app-text-muted)]">
                  · Est. ~R$ {networkConfig?.estimatedGasBrl.toFixed(2).replace('.', ',')}
                </span>
              </span>
              {wallet ? (
                <button
                  type="button"
                  onClick={() => {
                    void loadNetworkBalances();
                    if (onRefreshBalances) void onRefreshBalances();
                  }}
                  disabled={loadingNetworkBalance}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--app-accent-fg)] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingNetworkBalance ? 'animate-spin' : ''}`} />
                  Atualizar
                </button>
              ) : (
                <span>Saldos disponíveis após conectar carteira</span>
              )}
            </div>
            {hasZeroNativeGas && (
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Sem saldo de {nativeGasSymbol} para taxa de gás em {networkConfig?.shortName ?? networkKey}. Deposite {nativeGasSymbol} na sua carteira antes de assinar.
                </span>
              </div>
            )}
          </div>
        </div>

        {limits && !limits.canSendOrCreateCharge && (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{limits.blockReason}</span>
          </div>
        )}

        {!wallet ? (
          <>
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3.5 text-xs text-[var(--app-text-muted)]">
              Modo simulação: você pode testar redes, tokens e conversão em R$ pela cotação ao vivo. Conecte sua carteira pelo topo da tela para selecionar um contato e assinar o envio.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="send-network-preview" className="text-xs font-medium text-[var(--app-text)]">
                  Rede para simulação
                </label>
                <select
                  id="send-network-preview"
                  value={previewNetwork}
                  onChange={(e) => {
                    setPreviewNetwork(e.target.value as NetworkKey);
                    setQuoteLock(null);
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
                >
                  {NETWORK_LIST.map((n) => (
                    <option key={n.key} value={n.key}>
                      {n.name} (Chain {n.chainId})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="send-token" className="text-xs font-medium text-[var(--app-text)]">
                  Stablecoin (oficial na rede)
                </label>
                <select
                  id="send-token"
                  value={token}
                  onChange={(e) => {
                    setToken(e.target.value as TokenSymbol);
                    setQuoteLock(null);
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
                >
                  {availableTokens.map((t) => (
                    <option key={t} value={t}>
                      {t} — {networkConfig?.tokens[t]?.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="send-brl" className="text-xs font-medium text-[var(--app-text)]">
                    Valor em Reais (Referência R$)
                  </label>
                  <input
                    id="send-brl"
                    aria-describedby="send-brl-note"
                    type="text"
                    value={brlText}
                    onChange={(e) => handleBrlChange(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-base font-medium text-[var(--app-text)] tabular-nums focus:border-[var(--app-accent)] focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="send-token-amount" className="text-xs font-medium text-[var(--app-text)]">
                    Quantidade em {token}
                  </label>
                  <input
                    id="send-token-amount"
                    type="text"
                    value={tokenText}
                    onChange={(e) => handleTokenChange(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-base font-medium text-[var(--app-text)] tabular-nums focus:border-[var(--app-accent)] focus:outline-none"
                  />
                </div>
              </div>
              <p
                id="send-brl-note"
                className="flex items-start gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 text-xs leading-relaxed text-[var(--app-text-muted)]"
              >
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--app-accent-fg)]" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-[var(--app-text)]">Valor em R$ apenas ilustrativo:</strong>{' '}
                  serve somente para você estimar o custo na cotação atual. A plataforma não movimenta moeda fiduciária, apenas a quantidade em{' '}
                  <strong className="font-medium text-[var(--app-text)]">{token}</strong> é enviada na blockchain.
                </span>
              </p>
            </div>

            <button
              type="submit"
              disabled
              title="Conecte sua carteira pelo topo da tela para enviar"
              className="flex w-full items-center justify-center gap-2 min-h-[48px] rounded-lg bg-[var(--app-accent)] px-4 py-3 text-sm font-medium text-white opacity-50 cursor-not-allowed"
            >
              <Lock className="h-4 w-4" />
              Revisar envio e travar cotação
            </button>
          </>
        ) : activeContacts.length === 0 ? (
          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 text-sm text-[var(--app-text-muted)]">
            Você ainda não possui contatos cadastrados. Cadastre um destinatário na aba Contatos antes de enviar.
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="send-contact" className="text-xs font-medium text-[var(--app-text)]">
                Destinatário (Contato)
              </label>
              <select
                id="send-contact"
                value={contactId}
                onChange={(e) => {
                  setContactId(e.target.value);
                  setQuoteLock(null);
                }}
                className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
              >
                {activeContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nickname} — {c.network.toUpperCase()} ({c.address.slice(0, 8)}…{c.address.slice(-4)})
                  </option>
                ))}
              </select>
              {selectedContact?.inGrace && (
                <div
                  role="status"
                  className="mt-1 px-3 py-2 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 flex items-center gap-2 text-xs"
                >
                  <Info className="h-4 w-4 shrink-0" />
                  <span>
                    Contato em carência de 24h: limite máximo de R$ 300,00 até{' '}
                    {new Date(selectedContact.graceUntil).toLocaleString('pt-BR')}.
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="send-network-locked" className="text-xs font-medium text-[var(--app-text)]">
                  Rede (travada pelo contato)
                </label>
                <div
                  id="send-network-locked"
                  className="min-h-[44px] flex items-center truncate rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 text-sm font-medium text-[var(--app-text-muted)]"
                  title={`${networkConfig?.name} (Chain ${networkConfig?.chainId})`}
                >
                  {networkConfig?.name} (Chain {networkConfig?.chainId})
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="send-token" className="text-xs font-medium text-[var(--app-text)]">
                  Stablecoin (oficial na rede)
                </label>
                <select
                  id="send-token"
                  value={token}
                  onChange={(e) => {
                    setToken(e.target.value as TokenSymbol);
                    setQuoteLock(null);
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
                >
                  {availableTokens.map((t) => (
                    <option key={t} value={t}>
                      {t} — {networkConfig?.tokens[t]?.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="send-brl" className="text-xs font-medium text-[var(--app-text)]">
                    Valor em Reais (Referência R$)
                  </label>
                  <input
                    id="send-brl"
                    aria-describedby="send-brl-note"
                    type="text"
                    value={brlText}
                    onChange={(e) => handleBrlChange(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-base font-medium text-[var(--app-text)] tabular-nums focus:border-[var(--app-accent)] focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="send-token-amount" className="text-xs font-medium text-[var(--app-text)]">
                    Quantidade em {token}
                  </label>
                  <input
                    id="send-token-amount"
                    type="text"
                    value={tokenText}
                    onChange={(e) => handleTokenChange(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-base font-medium text-[var(--app-text)] tabular-nums focus:border-[var(--app-accent)] focus:outline-none"
                  />
                </div>
              </div>
              <p
                id="send-brl-note"
                className="flex items-start gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 text-xs leading-relaxed text-[var(--app-text-muted)]"
              >
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--app-accent-fg)]" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-[var(--app-text)]">Valor em R$ apenas ilustrativo:</strong>{' '}
                  serve somente para você estimar o custo na cotação atual. A plataforma não movimenta moeda fiduciária, apenas a quantidade em{' '}
                  <strong className="font-medium text-[var(--app-text)]">{token}</strong> é enviada na blockchain.
                </span>
              </p>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {txDoneHash && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200">
                <div className="flex min-w-0 items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold">Transação enviada para confirmação on-chain!</div>
                    <div className="mt-0.5 break-all font-mono text-[11px]">{txDoneHash}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSuccessNavigateHistory}
                  className="min-h-[36px] shrink-0 whitespace-nowrap rounded-md bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Ver Histórico
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={creatingLock || Boolean(limits && !limits.canSendOrCreateCharge) || Boolean(quote?.circuitBreakerActive)}
              className="flex w-full items-center justify-center gap-2 min-h-[48px] rounded-lg bg-[var(--app-accent)] px-4 py-3 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Lock className="h-4 w-4" />
              {creatingLock ? 'Calculando e travando cotação (45s)...' : 'Revisar envio e travar cotação'}
            </button>
          </>
        )}
      </form>

      {/* Coluna direita (5 cols): Painel de confirmação transparente */}
      <section
        aria-label="Confirmação transparente"
        className="lg:col-span-5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 lg:p-6 flex flex-col gap-5"
      >
        <header className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--app-border)]">
          <h3 className="font-display text-base font-semibold text-[var(--app-text)]">
            Confirmação transparente
          </h3>
          {quoteLock && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono text-xs font-semibold tabular-nums ${
                lockCountdown <= 10
                  ? 'bg-red-500/15 text-red-700 dark:text-red-400'
                  : 'bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
              }`}
            >
              <Timer className="h-3.5 w-3.5" aria-hidden="true" />
              {lockCountdown > 0 ? `${lockCountdown}s` : 'Expirada'}
            </span>
          )}
        </header>

        {!wallet || !quoteLock || !selectedContact ? (
          <div className="space-y-3 text-xs text-[var(--app-text-muted)] leading-relaxed">
            <p>
              Ao clicar em <strong className="text-[var(--app-text)]">Revisar envio</strong>, o servidor calcula o valor exato na menor unidade do token e trava a cotação por <strong className="text-[var(--app-text)]">45 segundos</strong>.
            </p>
            <ul className="list-disc pl-4 space-y-1.5">
              <li>A taxa da plataforma (0,50%) não é descontada do envio; o destinatário recebe 100% do valor.</li>
              <li>A taxa só entra na sua fatura após a confirmação da transação na rede.</li>
              <li>Não há estorno: revise o endereço completo antes de assinar na carteira.</li>
            </ul>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <dl className="flex flex-col gap-3 text-xs">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[var(--app-text-muted)]">De ({wallet.providerLabel})</dt>
                <dd className="font-mono text-[11px] text-[var(--app-text)] text-right break-all">{wallet.address}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-[var(--app-text-muted)]">
                  Para ({selectedContact.nickname} · {networkConfig?.name})
                </dt>
                <dd className="font-mono text-[11px] text-[var(--app-text)] text-right break-all">
                  {selectedContact.address}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 pt-3 border-t border-[var(--app-border)]">
                <dt className="text-[var(--app-text-muted)]">Valor exato ({quoteLock.token})</dt>
                <dd className="font-mono text-base font-semibold text-[var(--app-text)] tabular-nums shrink-0">
                  {quoteLock.tokenAmountFormatted} {quoteLock.token}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[var(--app-text-muted)]">Referência em BRL</dt>
                <dd className="font-mono font-medium text-[var(--app-text)] tabular-nums shrink-0">
                  {formatBrlFromCents(quoteLock.brlCents)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[var(--app-text-muted)]">
                  Taxa na fatura ({(quoteLock.feeBps / 100).toFixed(2)}%)
                </dt>
                <dd className="font-mono text-[var(--app-text)] tabular-nums shrink-0">
                  {formatBrlFromCents(quoteLock.feeBrlCents)} ({formatUsdFromMicros(quoteLock.feeUsdMicros)})
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[var(--app-text-muted)]">Gás estimado ({networkConfig?.shortName})</dt>
                <dd className="font-mono text-[var(--app-text)] tabular-nums shrink-0">
                  ~R$ {networkConfig?.estimatedGasBrl.toFixed(2).replace('.', ',')}
                </dd>
              </div>
              {activeNetworkBalance && (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--app-text-muted)]">Saldo de gás ({nativeGasSymbol})</dt>
                  <dd
                    className={`font-mono tabular-nums shrink-0 ${
                      hasZeroNativeGas ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-[var(--app-text)]'
                    }`}
                  >
                    {activeNetworkBalance.nativeStatus === 'error'
                      ? 'Indisponível'
                      : `${formatTokenUnits(activeNetworkBalance.nativeBalanceWei, 18, 5)} ${nativeGasSymbol}`}
                  </dd>
                </div>
              )}
            </dl>

            <div className="p-3 rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)] flex items-start gap-2.5 text-xs text-[var(--app-text-muted)]">
              <ShieldCheck className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                <strong>Irreversível:</strong> transferências em blockchain pública são definitivas e rastreáveis. Confirme o destinatário antes de assinar na sua carteira.
              </p>
            </div>

            {lockCountdown <= 0 ? (
              <button
                type="button"
                onClick={handleReviewSend}
                className="w-full min-h-[48px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-sm font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
              >
                Recalcular cotação (45s)
              </button>
            ) : (
              <button
                type="button"
                disabled={signing}
                onClick={handleConfirmAndSign}
                className="flex w-full items-center justify-center gap-2 min-h-[48px] rounded-lg bg-[var(--app-accent)] px-4 py-3 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {signing ? 'Simulando e aguardando assinatura...' : 'Assinar e enviar na carteira'}
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
