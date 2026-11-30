import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Ban, Check, Copy, Link2, ShieldOff, UserPlus } from 'lucide-react';
import { NETWORK_LIST, type NetworkKey } from '../../shared/networks.ts';
import { shortenAddress } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import { signTypedDataWithWallet, type ConnectedWalletState } from '../lib/wallet.ts';

export interface LinkItem {
  id: string;
  peerUserId: string;
  peerAddress: string;
  peerNickname: string;
  status: string;
  acceptedAt: string;
  revokedAt: string | null;
  reducedLimitUntil: string;
  isNew48h: boolean;
}

interface Props {
  wallet?: ConnectedWalletState | null;
  links: LinkItem[];
  initialInviteToken?: string | null;
  onRefresh: () => Promise<void>;
}

const LINK_ACCEPT_TYPES = {
  MutualLinkAccept: [
    { name: 'inviteId', type: 'string' },
    { name: 'partyA', type: 'address' },
    { name: 'partyB', type: 'address' },
    { name: 'nonce', type: 'string' },
    { name: 'expiresAt', type: 'uint256' },
  ],
} as const;

export function LinksPage({
  wallet = null,
  links,
  initialInviteToken,
  onRefresh,
}: Props) {
  const [declaredName, setDeclaredName] = useState('');
  const [createdInvite, setCreatedInvite] = useState<{ token: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const [inviteInput, setInviteInput] = useState(initialInviteToken ?? '');
  const [invitePreview, setInvitePreview] = useState<{
    inviteId: string;
    inviterAddress: `0x${string}`;
    inviterDeclaredName: string;
    expiresAt: string;
    expiresAtUnix: number;
  } | null>(null);
  const [nicknameForInviter, setNicknameForInviter] = useState('');
  const [acceptNetwork, setAcceptNetwork] = useState<NetworkKey>('base');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (initialInviteToken) {
      setInviteInput(initialInviteToken);
      void lookupInvite(initialInviteToken);
    }
  }, [initialInviteToken]);

  function extractToken(raw: string): string {
    const trimmed = raw.trim();
    const match = trimmed.match(/invite=([a-fA-F0-9]+)/);
    return match ? match[1] : trimmed;
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para gerar convites de vínculo.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ id: string; token: string; expiresAt: string }>('/links/invites', {
        method: 'POST',
        body: { declaredName: declaredName.trim() },
      });
      setCreatedInvite({ token: res.token, expiresAt: res.expiresAt });
      setDeclaredName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar convite.');
    } finally {
      setBusy(false);
    }
  }

  async function lookupInvite(rawValue?: string) {
    setError(null);
    setInvitePreview(null);
    const tok = extractToken(rawValue ?? inviteInput);
    if (tok.length < 16) {
      setError('Cole o link ou token do convite recebido.');
      return;
    }
    try {
      const data = await apiRequest<NonNullable<typeof invitePreview>>(`/links/invites/${tok}`);
      setInvitePreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Convite inválido ou expirado.');
    }
  }

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!invitePreview) return;
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para assinar EIP-712 e firmar o vínculo.');
      return;
    }
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const tok = extractToken(inviteInput);
      const nonce = crypto.randomUUID();
      const signature = await signTypedDataWithWallet(wallet, {
        domain: { name: 'PCP Crypto Transfer', version: '1', chainId: wallet.chainId },
        types: LINK_ACCEPT_TYPES,
        primaryType: 'MutualLinkAccept',
        message: {
          inviteId: invitePreview.inviteId,
          partyA: invitePreview.inviterAddress,
          partyB: wallet.address,
          nonce,
          expiresAt: BigInt(invitePreview.expiresAtUnix),
        },
      });

      await apiRequest(`/links/invites/${tok}/accept`, {
        method: 'POST',
        body: {
          nicknameForInviter: nicknameForInviter.trim(),
          network: acceptNetwork,
          chainId: wallet.chainId,
          nonce,
          signature,
        },
      });

      setInvitePreview(null);
      setInviteInput('');
      setNicknameForInviter('');
      setFeedback('Vínculo mútuo firmado via EIP-712! Limite reduzido (50%) nas primeiras 48h.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao aceitar vínculo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(linkId: string, action: 'revoke' | 'block') {
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para gerenciar vínculos.');
      return;
    }
    setError(null);
    try {
      await apiRequest(`/links/${linkId}/${action}`, { method: 'POST' });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar vínculo.');
    }
  }

  const inviteUrl = createdInvite ? `${window.location.origin}/?invite=${createdInvite.token}` : '';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">Gerar convite de vínculo mútuo</h2>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              Cobranças só funcionam entre contas com vínculo mútuo ativo. O convite é de uso único (token de 160 bits, válido por 7 dias) e nunca é gravado na chain.
            </p>
          </div>

          <form onSubmit={handleCreateInvite} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[var(--app-text-muted)]">Como você quer se identificar no convite</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={50}
                value={declaredName}
                onChange={(e) => setDeclaredName(e.target.value)}
                placeholder="Ex.: Paulo Pedroso · Consultoria"
                className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
              />
            </div>
            {!wallet && (
              <p className="text-xs text-[var(--app-text-muted)]">
                Conecte sua carteira Web3 pelo topo da tela para gerar novos convites.
              </p>
            )}
            <button
              type="submit"
              disabled={!wallet || busy}
              title={!wallet ? 'Conecte sua carteira pelo topo da tela para gerar convite' : undefined}
              className="flex items-center justify-center gap-2 rounded-lg bg-[var(--app-accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              Gerar QR e link de convite
            </button>
          </form>

          {createdInvite && (
            <div className="flex flex-col items-center gap-4 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-4 sm:flex-row">
              <div className="rounded-lg bg-white p-2.5 border border-slate-200">
                <QRCodeSVG value={inviteUrl} size={116} level="M" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="text-xs font-medium text-[var(--app-text)]">
                  Link de uso único (expira em {new Date(createdInvite.expiresAt).toLocaleDateString('pt-BR')})
                </div>
                <div className="truncate rounded border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--app-text)]">
                  {inviteUrl}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(inviteUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Link copiado' : 'Copiar link'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">Aceitar convite recebido</h2>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              Cole o link ou token recebido para assinar o acordo EIP-712. Os contatos são criados automaticamente sem digitação de endereço.
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              placeholder="Cole a URL ?invite=... ou o token"
              className="flex-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-xs text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void lookupInvite()}
              className="shrink-0 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
            >
              Verificar
            </button>
          </div>

          {invitePreview && (
            <form onSubmit={handleAcceptInvite} className="space-y-3 rounded-lg border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] p-4">
              <div className="text-xs text-[var(--app-text)]">
                <div>
                  Identificação: <strong>{invitePreview.inviterDeclaredName}</strong>{' '}
                  <span className="text-[var(--app-text-muted)]">(nome informado por quem convidou)</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[var(--app-text-muted)]">
                  Carteira verificada: {invitePreview.inviterAddress}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--app-text-muted)]">
                  Como você quer chamar este contato (só você vê)
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={50}
                  value={nicknameForInviter}
                  onChange={(e) => setNicknameForInviter(e.target.value)}
                  placeholder="Ex.: Paulo · Contador"
                  className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--app-text-muted)]">Rede padrão para contato</label>
                <select
                  value={acceptNetwork}
                  onChange={(e) => setAcceptNetwork(e.target.value as NetworkKey)}
                  className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
                >
                  {NETWORK_LIST.map((n) => (
                    <option key={n.key} value={n.key}>
                      {n.name}
                    </option>
                  ))}
                </select>
              </div>

              {!wallet && (
                <p className="text-xs text-[var(--app-text-muted)]">
                  Conecte sua carteira Web3 pelo topo da tela para assinar EIP-712 e firmar este vínculo.
                </p>
              )}

              <button
                type="submit"
                disabled={!wallet || busy}
                title={!wallet ? 'Conecte sua carteira pelo topo da tela para assinar EIP-712' : undefined}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--app-accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Link2 className="h-4 w-4" />
                {busy ? 'Assinando EIP-712...' : 'Assinar EIP-712 e firmar vínculo'}
              </button>
            </form>
          )}

          {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
          {feedback && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{feedback}</p>}
        </div>
      </div>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
        <div className="flex items-center justify-between border-b border-[var(--app-border)] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">Vínculos mútuos</h2>
            <p className="text-xs text-[var(--app-text-muted)]">
              Revogar ou bloquear cancela imediatamente cobranças pendentes entre as duas partes.
            </p>
          </div>
          <span className="font-mono text-xs text-[var(--app-text-muted)] tabular-nums">{links.length} registros</span>
        </div>

        {links.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--app-text-muted)]">
            {wallet
              ? 'Nenhum vínculo firmado ainda. Envie ou aceite um convite acima para habilitar cobranças.'
              : 'Conecte sua carteira Web3 para consultar seus vínculos mútuos ou firmar um convite recebido.'}
          </div>
        ) : (
          <div className="mt-2 divide-y divide-[var(--app-border)]">
            {links.map((l) => (
              <div key={l.id} className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--app-text)]">{l.peerNickname}</span>
                    <span className="text-xs text-[var(--app-text-muted)]">·</span>
                    <span className="font-mono text-xs text-[var(--app-text-muted)]">{shortenAddress(l.peerAddress)}</span>
                    {l.isNew48h && l.status === 'ativo' && (
                      <>
                        <span className="text-xs text-[var(--app-text-muted)]">·</span>
                        <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Vínculo &lt;48h (limite 50%)</span>
                      </>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--app-text-muted)]">
                    Firmado em {new Date(l.acceptedAt).toLocaleString('pt-BR')} · Estado:{' '}
                    <strong className={l.status === 'ativo' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                      {l.status}
                    </strong>
                  </div>
                </div>

                {l.status === 'ativo' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleAction(l.id, 'revoke')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] px-3 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      Revogar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAction(l.id, 'block')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Bloquear
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
