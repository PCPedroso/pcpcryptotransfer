import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Lock, Send } from 'lucide-react';
import { getNetworkConfig, type NetworkKey, type TokenSymbol } from '../../shared/networks.ts';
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
import { executeDirectErc20Transfer, readTokenBalance, type ConnectedWalletState } from '../lib/wallet.ts';
import type { ContactItem } from './ContactsPage.tsx';

interface Props {
  firebaseUid?: string;
  wallet: ConnectedWalletState;
  contacts: ContactItem[];
  quote: QuoteSnapshot | null;
  limits: LimitUsageSummary | null;
  onSuccessNavigateHistory: () => void;
  onRefreshData: () => Promise<void>;
}

export function SendPage({
  firebaseUid,
  wallet,
  contacts,
  quote,
  limits,
  onSuccessNavigateHistory,
  onRefreshData,
}: Props) {
  const activeContacts = useMemo(() => contacts.filter((c) => c.status !== 'bloqueado'), [contacts]);
  const [contactId, setContactId] = useState<string>('');
  const selectedContact = activeContacts.find((c) => c.id === contactId) ?? null;

  const networkKey: NetworkKey = selectedContact?.network ?? 'base';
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
  const [balanceInfo, setBalanceInfo] = useState<{
    balanceSmallest: string;
    decimals: number;
    nativeBalanceWei: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void readTokenBalance(wallet, networkKey, token).then((res) => {
      if (active) setBalanceInfo(res);
    });
    return () => {
      active = false;
    };
  }, [wallet, networkKey, token]);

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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-7">
        <form onSubmit={handleReviewSend} className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-5">
          <div className="border-b border-[var(--app-border)] pb-4">
            <h2 className="text-base font-semibold text-[var(--app-text)]">Enviar stablecoin para contato</h2>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              Transferência ERC-20 direta da sua carteira para o destinatário (sem approve nem contrato intermediário). Taxa acumulada na fatura.
            </p>
          </div>

          {limits && !limits.canSendOrCreateCharge && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{limits.blockReason}</span>
            </div>
          )}

          {activeContacts.length === 0 ? (
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 text-sm text-[var(--app-text-muted)]">
              Você ainda não possui contatos cadastrados. Cadastre um destinatário na aba Contatos antes de enviar.
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--app-text-muted)]">Contato destinatário</label>
                <select
                  value={contactId}
                  onChange={(e) => {
                    setContactId(e.target.value);
                    setQuoteLock(null);
                  }}
                  className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2.5 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
                >
                  {activeContacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nickname} — {c.network.toUpperCase()} ({c.address.slice(0, 8)}…{c.address.slice(-4)})
                    </option>
                  ))}
                </select>
                {selectedContact?.inGrace && (
                  <p className="mt-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                    Contato em carência de 24h: limite máximo de R$ 300,00 até{' '}
                    {new Date(selectedContact.graceUntil).toLocaleString('pt-BR')}.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text-muted)]">Rede do contato</label>
                  <div
                    className="mt-1 truncate rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2.5 text-sm font-medium text-[var(--app-text)]"
                    title={`${networkConfig?.name} (Chain ${networkConfig?.chainId})`}
                  >
                    {networkConfig?.name} (Chain {networkConfig?.chainId})
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--app-text-muted)]">Stablecoin (oficial na rede)</label>
                  <select
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value as TokenSymbol);
                      setQuoteLock(null);
                    }}
                    className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2.5 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
                  >
                    {availableTokens.map((t) => (
                      <option key={t} value={t}>
                        {t} — {networkConfig?.tokens[t]?.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text-muted)]">Valor em Reais (Referência R$)</label>
                  <input
                    type="text"
                    value={brlText}
                    onChange={(e) => handleBrlChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2.5 font-mono text-base font-medium text-[var(--app-text)] tabular-nums focus:border-[var(--app-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--app-text-muted)]">Quantidade em {token}</label>
                  <input
                    type="text"
                    value={tokenText}
                    onChange={(e) => handleTokenChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2.5 font-mono text-base font-medium text-[var(--app-text)] tabular-nums focus:border-[var(--app-accent)] focus:outline-none"
                  />
                </div>
              </div>

              {balanceInfo && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs text-[var(--app-text-muted)]">
                  <span>
                    Saldo na carteira ({networkConfig?.shortName}):{' '}
                    <strong className="font-mono text-[var(--app-text)] tabular-nums">
                      {formatTokenUnits(balanceInfo.balanceSmallest, balanceInfo.decimals)} {token}
                    </strong>
                  </span>
                  <span>
                    Gás estimado pago por você:{' '}
                    <strong className="font-mono text-[var(--app-text)] tabular-nums">
                      ~R$ {networkConfig?.estimatedGasBrl.toFixed(2).replace('.', ',')}
                    </strong>
                  </span>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {txDoneHash && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200">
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
                    className="shrink-0 whitespace-nowrap rounded-md bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800"
                  >
                    Ver Histórico
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={creatingLock || Boolean(limits && !limits.canSendOrCreateCharge) || Boolean(quote?.circuitBreakerActive)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--app-accent)] px-4 py-3 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                {creatingLock ? 'Calculando e travando cotação (45s)...' : 'Revisar envio e travar cotação'}
              </button>
            </>
          )}
        </form>
      </div>

      {/* Painel lateral de revisão */}
      <div className="lg:col-span-5">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
          <h3 className="text-base font-semibold text-[var(--app-text)]">Confirmação transparente</h3>
          {!quoteLock || !selectedContact ? (
            <div className="mt-4 space-y-3 text-xs text-[var(--app-text-muted)]">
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
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs">
                <span className="font-medium text-[var(--app-text)]">Trava de cotação do servidor</span>
                <span className={`font-mono font-semibold tabular-nums ${lockCountdown <= 10 ? 'text-red-600 dark:text-red-400' : 'text-[var(--app-accent-fg)]'}`}>
                  {lockCountdown > 0 ? `Expira em ${lockCountdown}s` : 'Expirada'}
                </span>
              </div>

              <div className="divide-y divide-[var(--app-border)] text-xs">
                <div className="py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[var(--app-text-muted)]">De (sua carteira)</span>
                    <span className="shrink-0 font-medium text-[var(--app-text)]">{wallet.providerLabel}</span>
                  </div>
                  <div className="mt-1 break-all font-mono text-[11px] text-[var(--app-text)]">
                    {wallet.address}
                  </div>
                </div>
                <div className="py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-[var(--app-text-muted)]">Para ({selectedContact.nickname})</span>
                    <span className="shrink-0 font-medium text-[var(--app-text)]">{networkConfig?.name}</span>
                  </div>
                  <div className="mt-1 break-all font-mono text-[11px] text-[var(--app-text-muted)]">
                    {selectedContact.address}
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <span className="text-[var(--app-text-muted)]">Valor enviado ({quoteLock.token})</span>
                  <span className="shrink-0 whitespace-nowrap text-right font-mono text-sm font-semibold text-[var(--app-text)] tabular-nums">
                    {quoteLock.tokenAmountFormatted} {quoteLock.token}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <span className="text-[var(--app-text-muted)]">Equivalente em R$ (referência)</span>
                  <span className="shrink-0 whitespace-nowrap text-right font-mono font-medium text-[var(--app-text)] tabular-nums">
                    {formatBrlFromCents(quoteLock.brlCents)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <span className="text-[var(--app-text-muted)]">
                    Taxa acumulada na fatura ({(quoteLock.feeBps / 100).toFixed(2)}%)
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-right font-mono text-[var(--app-text)] tabular-nums">
                    {formatBrlFromCents(quoteLock.feeBrlCents)} ({formatUsdFromMicros(quoteLock.feeUsdMicros)})
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <span className="text-[var(--app-text-muted)]">Gás estimado (pago na carteira)</span>
                  <span className="shrink-0 whitespace-nowrap text-right font-mono text-[var(--app-text)] tabular-nums">
                    ~R$ {networkConfig?.estimatedGasBrl.toFixed(2).replace('.', ',')}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <strong>Aviso de irreversibilidade:</strong> transferências em blockchain pública são definitivas e rastreáveis. Confirme todos os dígitos do endereço de destino antes de assinar.
              </div>

              {lockCountdown <= 0 ? (
                <button
                  type="button"
                  onClick={handleReviewSend}
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-sm font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                >
                  Recalcular cotação (45s)
                </button>
              ) : (
                <button
                  type="button"
                  disabled={signing}
                  onClick={handleConfirmAndSign}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--app-accent)] px-4 py-3 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {signing ? 'Simulando e aguardando assinatura...' : 'Assinar e enviar na carteira'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
