import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertTriangle, Check, Copy, CreditCard, Flag, Fuel, Info, Plus, QrCode, Share2, X } from 'lucide-react';
import { MAINNET_NETWORKS, getNetworkConfig, type NetworkKey, type TokenSymbol } from '../../shared/networks.ts';
import {
  formatBrlFromCents,
  formatTokenUnits,
  parseTokenInputToSmallest,
  shortenAddress,
  type QuoteLockDTO,
} from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import {
  executeDirectErc20Transfer,
  readWalletNetworkBalances,
  type ConnectedWalletState,
  type NetworkWalletBalances,
} from '../lib/wallet.ts';
import type { LinkItem } from './LinksPage.tsx';

export interface ChargeItem {
  id: string;
  public_id: string;
  role: 'collector' | 'payer';
  collector_user_id: string;
  payer_user_id: string;
  link_id: string;
  peerAddress: string;
  peerNickname: string;
  value_mode: 'fixed_brl' | 'fixed_token';
  brl_cents: number | null;
  token_amount_smallest: string | null;
  token_decimals: number | null;
  fixed_token: TokenSymbol | null;
  acceptedNetworks: NetworkKey[];
  acceptedTokens: TokenSymbol[];
  description_sanitized: string;
  expires_at: string;
  status: string;
  tx_hash: string | null;
  created_at: string;
}

interface Props {
  wallet?: ConnectedWalletState | null;
  walletBalances?: NetworkWalletBalances[];
  links: LinkItem[];
  charges: ChargeItem[];
  initialChargePublicId?: string | null;
  onRefresh: () => Promise<void>;
}

export function ChargesPage({
  wallet = null,
  walletBalances,
  links,
  charges,
  initialChargePublicId,
  onRefresh,
}: Props) {
  const activeLinks = links.filter((l) => l.status === 'ativo');
  const [tab, setTab] = useState<'received' | 'created'>('received');
  const [showCreate, setShowCreate] = useState(false);

  const [linkId, setLinkId] = useState(activeLinks[0]?.id ?? '');
  const [valueMode, setValueMode] = useState<'fixed_brl' | 'fixed_token'>('fixed_brl');
  const [brlText, setBrlText] = useState('250,00');
  const [tokenText, setTokenText] = useState('45,00');
  const [fixedToken, setFixedToken] = useState<TokenSymbol>('USDC');
  const [acceptedNetworks, setAcceptedNetworks] = useState<NetworkKey[]>(['base', 'polygon', 'arbitrum']);
  const [acceptedTokens] = useState<TokenSymbol[]>(['USDC', 'USDT']);
  const [description, setDescription] = useState('');
  const [validDays, setValidDays] = useState(7);

  const [qrCharge, setQrCharge] = useState<ChargeItem | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [payingCharge, setPayingCharge] = useState<{
    id: string;
    public_id: string;
    collector_user_id: string;
    link_id: string;
    collectorNickname: string;
    description_sanitized: string;
    value_mode: 'fixed_brl' | 'fixed_token';
    brl_cents: number | null;
    token_amount_smallest: string | null;
    token_decimals: number | null;
    fixed_token: TokenSymbol | null;
    acceptedNetworks: NetworkKey[];
    acceptedTokens: TokenSymbol[];
    isFirstChargeOnLink: boolean;
  } | null>(null);
  const [payNet, setPayNet] = useState<NetworkKey>('base');
  const [payTok, setPayTok] = useState<TokenSymbol>('USDC');
  const [payIntent, setPayIntent] = useState<{
    chargeId: string;
    collectorAddress: `0x${string}`;
    network: NetworkKey;
    token: TokenSymbol;
    quoteLock: QuoteLockDTO;
    estimatedGasBrl: number;
  } | null>(null);
  const [confirmFirstCharge, setConfirmFirstCharge] = useState(false);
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
    if (!linkId && activeLinks.length > 0) setLinkId(activeLinks[0].id);
  }, [activeLinks, linkId]);

  useEffect(() => {
    setFetchedPayBalance(null);
    if (!payingCharge || !wallet || cachedPayBalance) return;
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
  }, [payingCharge, wallet, payNet, cachedPayBalance]);

  useEffect(() => {
    if (initialChargePublicId && wallet) {
      void openChargeByPublicId(initialChargePublicId);
    }
  }, [initialChargePublicId, wallet]);

  async function openChargeByPublicId(publicId: string) {
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para visualizar e pagar esta cobrança.');
      return;
    }
    setError(null);
    try {
      const res = await apiRequest<{ charge: NonNullable<typeof payingCharge> }>(
        `/charges/public/${publicId}`
      );
      setPayingCharge(res.charge);
      setPayNet(res.charge.acceptedNetworks[0] ?? 'base');
      setPayTok(res.charge.fixed_token ?? res.charge.acceptedTokens[0] ?? 'USDC');
      setPayIntent(null);
      setConfirmFirstCharge(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cobrança não acessível para esta conta.');
    }
  }

  async function handleCreateCharge(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para emitir cobranças.');
      return;
    }
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const brlCents = Math.round(Number(brlText.replace(/\./g, '').replace(',', '.')) * 100);
      const tokenSmallest = parseTokenInputToSmallest(tokenText, 6);
      await apiRequest('/charges', {
        method: 'POST',
        body: {
          linkId,
          valueMode,
          brlCents: valueMode === 'fixed_brl' ? brlCents : undefined,
          tokenAmountSmallest: valueMode === 'fixed_token' ? tokenSmallest : undefined,
          fixedToken: valueMode === 'fixed_token' ? fixedToken : undefined,
          acceptedNetworks,
          acceptedTokens,
          description: description.trim(),
          validDays,
        },
      });
      setDescription('');
      setShowCreate(false);
      setTab('created');
      setFeedback('Cobrança criada e entregue na caixa de entrada do pagador vinculado.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar cobrança.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGeneratePayIntent() {
    if (!payingCharge) return;
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para preparar o pagamento.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ payIntent: NonNullable<typeof payIntent> }>(
        `/charges/${payingCharge.id}/pay-intent`,
        {
          method: 'POST',
          body: { network: payNet, token: payTok },
        }
      );
      setPayIntent(res.payIntent);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao preparar pagamento.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignChargePayment() {
    if (!payingCharge || !payIntent) return;
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para assinar o pagamento.');
      return;
    }
    if (payingCharge.isFirstChargeOnLink && !confirmFirstCharge) {
      setError('Confirme que reconhece esta primeira cobrança deste vínculo.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const txHash = await executeDirectErc20Transfer({
        wallet,
        networkKey: payIntent.network,
        tokenSymbol: payIntent.token,
        to: payIntent.collectorAddress,
        amountSmallest: payIntent.quoteLock.tokenAmountSmallest,
      });

      await apiRequest(`/charges/${payingCharge.id}/tx`, {
        method: 'POST',
        body: { quoteLockId: payIntent.quoteLock.id, txHash },
      });

      setPayingCharge(null);
      setPayIntent(null);
      setFeedback('Pagamento enviado! Aguardando confirmações da rede para baixa automática.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao assinar pagamento.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReportAndBlock() {
    if (!payingCharge) return;
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para registrar denúncia.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/reports', {
        method: 'POST',
        body: {
          reportedUserId: payingCharge.collector_user_id,
          linkId: payingCharge.link_id,
          chargeId: payingCharge.id,
          reason: 'Cobrança não reconhecida ou suspeita de engenharia social.',
          blockLink: true,
        },
      });
      setPayingCharge(null);
      setFeedback('Cobrador denunciado e vínculo bloqueado. Cobranças pendentes foram canceladas.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar denúncia.');
    } finally {
      setBusy(false);
    }
  }

  const receivedCharges = charges.filter((c) => c.role === 'payer');
  const createdCharges = charges.filter((c) => c.role === 'collector');
  const visibleList = tab === 'received' ? receivedCharges : createdCharges;

  function toggleNet(key: NetworkKey) {
    setAcceptedNetworks((prev) =>
      prev.includes(key) ? (prev.length > 1 ? prev.filter((k) => k !== key) : prev) : [...prev, key]
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Controle segmentado + botão Nova cobrança */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div
          role="tablist"
          aria-label="Filtro de cobranças"
          className="grid grid-cols-3 p-1 rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)] max-w-md w-full"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!showCreate && tab === 'received'}
            onClick={() => {
              setShowCreate(false);
              setTab('received');
            }}
            className={`min-h-[40px] rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              !showCreate && tab === 'received'
                ? 'bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)]'
                : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            Recebidas ({receivedCharges.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!showCreate && tab === 'created'}
            onClick={() => {
              setShowCreate(false);
              setTab('created');
            }}
            className={`min-h-[40px] rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              !showCreate && tab === 'created'
                ? 'bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)]'
                : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            Criadas ({createdCharges.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={showCreate}
            onClick={() => setShowCreate(true)}
            className={`min-h-[40px] rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              showCreate
                ? 'bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)]'
                : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            Nova cobrança
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="hidden sm:inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          {showCreate ? 'Ver lista' : 'Nova cobrança'}
        </button>
      </div>

      {initialChargePublicId && !wallet && (
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-xs text-[var(--app-text-muted)]">
          <strong className="text-[var(--app-text)]">Link de cobrança detectado:</strong> conecte a carteira vinculada do pagador pelo topo da tela para visualizar os detalhes e quitar com segurança.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateCharge}
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 lg:p-6 flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--app-border)] pb-3">
            <div>
              <h3 className="font-display text-base font-semibold text-[var(--app-text)]">
                Emitir cobrança para vínculo ativo
              </h3>
              <p className="text-xs text-[var(--app-text-muted)]">
                Quem cobra paga a taxa (1,00% acumulada em fatura). O pagador quita exatamente o valor cobrado.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-lg text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)] cursor-pointer"
              aria-label="Fechar formulário"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!wallet ? (
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4">
              <p className="text-xs text-[var(--app-text-muted)]">
                Conecte sua carteira Web3 pelo topo da tela para selecionar um vínculo mútuo ativo e emitir cobranças com QR Code oficial.
              </p>
            </div>
          ) : activeLinks.length === 0 ? (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              Você precisa de pelo menos um vínculo mútuo ativo para emitir cobranças.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[var(--app-text)]">Pagador (vínculo mútuo)</label>
                <select
                  value={linkId}
                  onChange={(e) => setLinkId(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
                >
                  {activeLinks.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.peerNickname} ({l.peerAddress.slice(0, 6)}…{l.peerAddress.slice(-4)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[var(--app-text)]">Modo de referência</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={valueMode === 'fixed_brl'}
                    onClick={() => setValueMode('fixed_brl')}
                    className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      valueMode === 'fixed_brl'
                        ? 'border-2 border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
                        : 'border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]'
                    }`}
                  >
                    Valor em BRL (R$)
                  </button>
                  <button
                    type="button"
                    aria-pressed={valueMode === 'fixed_token'}
                    onClick={() => setValueMode('fixed_token')}
                    className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      valueMode === 'fixed_token'
                        ? 'border-2 border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
                        : 'border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)]'
                    }`}
                  >
                    Token fixo
                  </button>
                </div>
              </div>

              {valueMode === 'fixed_brl' ? (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--app-text)]">Valor da cobrança (R$)</label>
                  <input
                    type="text"
                    required
                    value={brlText}
                    onChange={(e) => setBrlText(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-base text-[var(--app-text)] tabular-nums"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-[var(--app-text)]">Quantidade</label>
                    <input
                      type="text"
                      required
                      value={tokenText}
                      onChange={(e) => setTokenText(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-base text-[var(--app-text)] tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-[var(--app-text)]">Token fixo</label>
                    <select
                      value={fixedToken}
                      onChange={(e) => setFixedToken(e.target.value as TokenSymbol)}
                      className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
                    >
                      <option value="USDC">USDC</option>
                      <option value="USDT">USDT</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[var(--app-text)]">Descrição curta</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex.: Honorários projeto frontend"
                  className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[var(--app-text)]">Redes aceitas</label>
                <div className="flex flex-wrap gap-2">
                  {MAINNET_NETWORKS.map((n) => (
                    <button
                      key={n.key}
                      type="button"
                      onClick={() => toggleNet(n.key)}
                      className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        acceptedNetworks.includes(n.key)
                          ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
                          : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-muted)]'
                      }`}
                    >
                      {n.shortName}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[var(--app-text)]">Validade (dias)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={validDays}
                  onChange={(e) => setValidDays(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-sm text-[var(--app-text)]"
                />
              </div>

              <div className="sm:col-span-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3 flex items-start gap-2 text-xs text-[var(--app-text-muted)]">
                <Info className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0 mt-0.5" />
                <span>Taxa 1,00% do cobrador acumulada na fatura mensal após confirmação na rede.</span>
              </div>

              <div className="sm:col-span-2 flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full sm:w-auto min-h-[48px] rounded-lg bg-[var(--app-accent)] px-6 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  Emitir cobrança e QR
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Lista de cobranças em cards responsivos */}
      {visibleList.length === 0 ? (
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] py-12 px-6 text-center text-sm text-[var(--app-text-muted)]">
          {!wallet
            ? 'Conecte sua carteira Web3 para visualizar cobranças recebidas e emitidas nos seus vínculos.'
            : tab === 'received'
              ? 'Nenhuma cobrança recebida na sua caixa de entrada.'
              : 'Você ainda não emitiu cobranças.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleList.map((ch) => (
            <article
              key={ch.id}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 flex flex-col justify-between gap-4"
            >
              <header className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-xs text-[var(--app-text-muted)]">
                    {ch.role === 'payer' ? 'Cobrança recebida · Vínculo mútuo' : 'Cobrança emitida · Vínculo mútuo'}
                  </span>
                  <h3 className="font-display text-base font-semibold text-[var(--app-text)] truncate">
                    {ch.peerNickname}
                  </h3>
                  <p className="text-xs text-[var(--app-text-muted)] truncate">{ch.description_sanitized}</p>
                  <span className="font-mono text-[11px] text-[var(--app-text-muted)] tabular-nums">
                    {shortenAddress(ch.peerAddress)} · Vence {new Date(ch.expires_at).toLocaleDateString('pt-BR')} ·{' '}
                    {ch.acceptedNetworks.join(', ')}
                  </span>
                </div>
                <span
                  className={`text-xs font-medium px-2.5 py-1 rounded-md capitalize shrink-0 ${
                    ch.status === 'paga'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : ch.status === 'pendente'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                        : 'bg-[var(--app-surface-alt)] text-[var(--app-text-muted)]'
                  }`}
                >
                  {ch.status}
                </span>
              </header>

              <div className="p-3.5 rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)] flex items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-[var(--app-text-muted)]">
                    {ch.value_mode === 'fixed_brl' ? 'Valor fixado em BRL' : 'Valor fixado em token'}
                  </span>
                  <span className="font-mono text-xl font-semibold text-[var(--app-text)] tabular-nums">
                    {ch.value_mode === 'fixed_brl' && ch.brl_cents
                      ? formatBrlFromCents(ch.brl_cents)
                      : ch.token_amount_smallest
                        ? `${formatTokenUnits(ch.token_amount_smallest, ch.token_decimals ?? 6)} ${ch.fixed_token}`
                        : '—'}
                  </span>
                </div>
                <div className="text-right text-xs text-[var(--app-text-muted)]">
                  {ch.acceptedTokens.join(' / ')}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                {ch.role === 'payer' && ch.status === 'pendente' && !ch.tx_hash && (
                  <button
                    type="button"
                    onClick={() => void openChargeByPublicId(ch.public_id)}
                    className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] whitespace-nowrap cursor-pointer"
                  >
                    <CreditCard className="h-4 w-4" />
                    Revisar e pagar
                  </button>
                )}

                {ch.role === 'collector' && (
                  <button
                    type="button"
                    onClick={() => setQrCharge(ch)}
                    className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] whitespace-nowrap cursor-pointer"
                  >
                    <QrCode className="h-4 w-4" />
                    Copiar link / QR
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {qrCharge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--app-text)]">QR Code e Link da Cobrança</h3>
                <p className="text-xs text-[var(--app-text-muted)]">
                  O QR contém exclusivamente a URL oficial do app (nunca endereço cru EIP-681).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrCharge(null)}
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex justify-center rounded-lg border border-[var(--app-border)] bg-white p-6">
              <QRCodeSVG value={`${window.location.origin}/?charge=${qrCharge.public_id}`} size={180} level="M" />
            </div>

            <div className="truncate rounded border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 font-mono text-xs text-[var(--app-text)]">
              {`${window.location.origin}/?charge=${qrCharge.public_id}`}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}/?charge=${qrCharge.public_id}`);
                  setCopiedUrl(true);
                  setTimeout(() => setCopiedUrl(false), 2000);
                }}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--app-border)] px-3 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] cursor-pointer"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedUrl ? 'Copiado' : 'Copiar link'}
              </button>
              {typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={() =>
                    void navigator.share({
                      title: 'Cobrança PCP Crypto Transfer',
                      text: qrCharge.description_sanitized,
                      url: `${window.location.origin}/?charge=${qrCharge.public_id}`,
                    })
                  }
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Compartilhar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {payingCharge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-[var(--app-border)] pb-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--app-text)]">Pagar cobrança vinculada</h3>
                <p className="text-xs text-[var(--app-text-muted)]">
                  Cobrador (apelido definido por você): <strong className="text-[var(--app-text)]">{payingCharge.collectorNickname}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayingCharge(null);
                  setPayIntent(null);
                }}
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 text-sm">
              <div className="font-medium text-[var(--app-text)]">{payingCharge.description_sanitized}</div>
              <div className="mt-1 font-mono text-lg font-semibold text-[var(--app-text)] tabular-nums">
                {payingCharge.value_mode === 'fixed_brl' && payingCharge.brl_cents
                  ? formatBrlFromCents(payingCharge.brl_cents)
                  : payingCharge.token_amount_smallest
                    ? `${formatTokenUnits(payingCharge.token_amount_smallest, payingCharge.token_decimals ?? 6)} ${payingCharge.fixed_token}`
                    : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--app-text-muted)]">
                Você paga exatamente o valor cobrado. A taxa da plataforma é de responsabilidade de quem cobra.
              </div>
            </div>

            {payingCharge.isFirstChargeOnLink && (
              <label className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={confirmFirstCharge}
                  onChange={(e) => setConfirmFirstCharge(e.target.checked)}
                />
                <span>
                  Esta é a <strong>primeira cobrança</strong> neste vínculo. Confirmo que conheço{' '}
                  {payingCharge.collectorNickname} e solicitei esta cobrança.
                </span>
              </label>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--app-text-muted)]">Rede para pagamento</label>
                <select
                  value={payNet}
                  onChange={(e) => {
                    setPayNet(e.target.value as NetworkKey);
                    setPayIntent(null);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
                >
                  {payingCharge.acceptedNetworks.map((n) => (
                    <option key={n} value={n}>
                      {getNetworkConfig(n)?.name ?? n}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--app-text-muted)]">Token</label>
                <select
                  value={payTok}
                  disabled={payingCharge.value_mode === 'fixed_token'}
                  onChange={(e) => {
                    setPayTok(e.target.value as TokenSymbol);
                    setPayIntent(null);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] disabled:opacity-60"
                >
                  {payingCharge.acceptedTokens.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[var(--app-text-muted)]">
                  <Fuel className="h-3.5 w-3.5 text-[var(--app-accent-fg)] shrink-0" aria-hidden="true" />
                  Saldo de gás ({payGasSymbol}) · {payNetConfig?.shortName ?? payNet}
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
                  Sem saldo de {payGasSymbol} para pagar a taxa de gás nesta rede.
                </p>
              )}
            </div>

            {payIntent && (
              <div className="rounded-lg border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] p-3.5 text-xs space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[var(--app-text-muted)]">Valor exato travado (45s)</span>
                  <strong className="shrink-0 whitespace-nowrap font-mono text-[var(--app-text)] tabular-nums">
                    {payIntent.quoteLock.tokenAmountFormatted} {payIntent.token}
                  </strong>
                </div>
                <div>
                  <div className="text-[var(--app-text-muted)]">Destino (cobrador)</div>
                  <div className="mt-0.5 break-all font-mono text-[11px] text-[var(--app-text)]">
                    {payIntent.collectorAddress}
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[var(--app-text-muted)]">Gás estimado (pago por você)</span>
                  <span className="shrink-0 whitespace-nowrap font-mono text-[var(--app-text)] tabular-nums">
                    ~R$ {payIntent.estimatedGasBrl.toFixed(2).replace('.', ',')}
                  </span>
                </div>
                <p className="pt-1 text-[11px] text-amber-700 dark:text-amber-300">
                  Irreversível após assinatura na carteira. Sem pagamento parcial nem estorno automático.
                </p>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleReportAndBlock}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
              >
                <Flag className="h-3.5 w-3.5" />
                Denunciar e bloquear
              </button>

              {!payIntent ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGeneratePayIntent}
                  className="min-h-[44px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Simulando...' : 'Calcular e travar cotação'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignChargePayment}
                  className="min-h-[44px] rounded-lg bg-[var(--app-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Assinando...' : 'Assinar e pagar agora'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
