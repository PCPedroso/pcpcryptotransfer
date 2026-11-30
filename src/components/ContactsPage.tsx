import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { NETWORK_LIST, type NetworkKey } from '../../shared/networks.ts';
import { shortenAddress } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import { deleteContactFromFirestore, saveContactToFirestore } from '../lib/firebase.ts';
import { signTypedDataWithWallet, type ConnectedWalletState } from '../lib/wallet.ts';

export interface ContactItem {
  id: string;
  nickname: string;
  address: string;
  network: NetworkKey;
  status: 'em_carencia' | 'ativo' | 'bloqueado';
  graceUntil: string;
  inGrace: boolean;
  linkId: string | null;
  createdAt: string;
}

interface Props {
  firebaseUid?: string;
  wallet?: ConnectedWalletState | null;
  contacts: ContactItem[];
  onRefresh: () => Promise<void>;
}

const STEP_UP_TYPES = {
  StepUpAction: [
    { name: 'action', type: 'string' },
    { name: 'target', type: 'string' },
    { name: 'nonce', type: 'string' },
    { name: 'timestamp', type: 'uint256' },
  ],
} as const;

export function ContactsPage({
  firebaseUid,
  wallet = null,
  contacts,
  onRefresh,
}: Props) {
  const [nickname, setNickname] = useState('');
  const [address, setAddress] = useState('');
  const [network, setNetwork] = useState<NetworkKey>('base');
  const [screeningInfo, setScreeningInfo] = useState<{
    valid: boolean;
    blocked: boolean;
    checksumAddress?: string;
    reason?: string;
    similarContacts: Array<{ contactId: string; nickname: string; address: string; network: string }>;
  } | null>(null);
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const [confirmMultiChainWarning, setConfirmMultiChainWarning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!wallet) {
      setScreeningInfo(null);
      return;
    }
    const trimmed = address.trim();
    if (trimmed.length < 40) {
      setScreeningInfo(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<typeof screeningInfo>('/contacts/screen', {
          method: 'POST',
          body: { address: trimmed },
        });
        setScreeningInfo(res);
      } catch {
        setScreeningInfo(null);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [address, wallet]);

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para assinar EIP-712 e salvar o contato.');
      return;
    }
    if (!confirmMultiChainWarning) {
      setError('Confirme que o endereço pertence ao destinatário nesta rede específica.');
      return;
    }

    setSubmitting(true);
    try {
      const targetAddr = screeningInfo?.checksumAddress ?? address.trim();
      const nonce = crypto.randomUUID();
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = await signTypedDataWithWallet(wallet, {
        domain: { name: 'PCP Crypto Transfer', version: '1', chainId: wallet.chainId },
        types: STEP_UP_TYPES,
        primaryType: 'StepUpAction',
        message: {
          action: 'adicionar_contato',
          target: `${targetAddr}:${network}`,
          nonce,
          timestamp: BigInt(timestamp),
        },
      });

      const created = await apiRequest<{
        id: string;
        nickname: string;
        address: string;
        network: NetworkKey;
        status: 'em_carencia' | 'ativo' | 'bloqueado';
        graceUntil: string;
      }>('/contacts', {
        method: 'POST',
        body: {
          nickname: nickname.trim(),
          address: targetAddr,
          network,
          confirmSimilarWarning: confirmSimilar,
          stepUp: {
            chainId: wallet.chainId,
            nonce,
            timestamp,
            signature,
          },
        },
      });

      if (firebaseUid) {
        const nowIso = new Date().toISOString();
        await saveContactToFirestore(firebaseUid, wallet.address, {
          ...created,
          linkId: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        }).catch((err) => console.error('Erro ao salvar contato no Firestore:', err));
      }

      setNickname('');
      setAddress('');
      setConfirmSimilar(false);
      setConfirmMultiChainWarning(false);
      setScreeningInfo(null);
      setSuccessMsg('Contato cadastrado com carência de 24h (limite R$ 300,00 durante a carência).');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar contato.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (!wallet) {
      setError('Conecte sua carteira pelo topo da tela para remover contatos.');
      return;
    }
    setError(null);
    try {
      await apiRequest(`/contacts/${id}`, { method: 'DELETE' });
      if (firebaseUid) {
        await deleteContactFromFirestore(firebaseUid, id).catch((err) =>
          console.error('Erro ao remover contato do Firestore:', err)
        );
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover o contato.');
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-5">
        <form onSubmit={handleAddContact} className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">Cadastrar contato</h2>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              Endereços nunca são importados do histórico on-chain. Exige assinatura EIP-712 e entra em carência de 24h para valores acima de R$ 300,00.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--app-text-muted)]">Apelido privado (criptografado)</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={50}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Ex.: Ana · Fornecedora Lisboa"
              className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--app-text-muted)]">Rede específica do destinatário</label>
            <select
              value={network}
              onChange={(e) => setNetwork(e.target.value as NetworkKey)}
              className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
            >
              {NETWORK_LIST.map((n) => (
                <option key={n.key} value={n.key}>
                  {n.name} (Chain {n.chainId})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--app-text-muted)]">Endereço EVM completo (EIP-55)</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="0x..."
              className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-xs text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none"
            />
          </div>

          {screeningInfo && !screeningInfo.valid && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{screeningInfo.reason}</span>
            </div>
          )}

          {screeningInfo?.valid && screeningInfo.similarContacts.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-2">
              <div className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                Alerta anti address-poisoning: início e fim parecidos com outro contato
              </div>
              {screeningInfo.similarContacts.map((m) => (
                <div key={m.contactId} className="font-mono text-[11px]">
                  {m.nickname}: {m.address} ({m.network})
                </div>
              ))}
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={confirmSimilar}
                  onChange={(e) => setConfirmSimilar(e.target.checked)}
                />
                Conferi todos os caracteres do endereço completo
              </label>
            </div>
          )}

          <label className="flex items-start gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-3 text-xs text-[var(--app-text-muted)]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={confirmMultiChainWarning}
              onChange={(e) => setConfirmMultiChainWarning(e.target.checked)}
            />
            <span>
              Entendo que carteiras de contrato (como Safe) possuem endereços diferentes por rede e confirmo este par (endereço + {network}).
            </span>
          </label>

          {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
          {successMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{successMsg}</p>}

          {!wallet && (
            <p className="text-xs text-[var(--app-text-muted)]">
              Conecte sua carteira Web3 pelo topo da tela para assinar via EIP-712 e cadastrar contatos.
            </p>
          )}

          <button
            type="submit"
            disabled={!wallet || submitting || (screeningInfo !== null && !screeningInfo.valid)}
            title={!wallet ? 'Conecte sua carteira pelo topo da tela para salvar contato' : undefined}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--app-accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {submitting ? 'Assinando EIP-712...' : 'Assinar e salvar contato'}
          </button>
        </form>
      </div>

      <div className="lg:col-span-7">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
          <div className="flex items-center justify-between border-b border-[var(--app-border)] pb-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--app-text)]">Seus contatos verificados</h2>
              <p className="text-xs text-[var(--app-text-muted)]">
                Apelidos são criptografados no servidor. Cada par (endereço, rede) é validado individualmente.
              </p>
            </div>
            <span className="font-mono text-xs text-[var(--app-text-muted)] tabular-nums">{contacts.length} contatos</span>
          </div>

          {contacts.length === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--app-text-muted)]">
              {wallet
                ? 'Nenhum contato cadastrado ainda. Adicione um destinatário ao lado ou aceite um vínculo mútuo.'
                : 'Conecte sua carteira Web3 para consultar e cadastrar contatos com assinatura EIP-712.'}
            </div>
          ) : (
            <div className="mt-2 divide-y divide-[var(--app-border)]">
              {contacts.map((c) => (
                <div key={c.id} className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--app-text)]">{c.nickname}</span>
                      <span className="text-xs text-[var(--app-text-muted)]">·</span>
                      <span className="text-xs font-medium capitalize text-[var(--app-text-muted)]">{c.network}</span>
                      {c.linkId && (
                        <>
                          <span className="text-xs text-[var(--app-text-muted)]">·</span>
                          <span className="text-xs text-[var(--app-accent-fg)]">Vínculo mútuo</span>
                        </>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-xs text-[var(--app-text-muted)]" title={c.address}>
                      {c.address} ({shortenAddress(c.address)})
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    {c.inGrace ? (
                      <div className="flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                        <Clock className="h-3.5 w-3.5" />
                        <span>Carência até {new Date(c.graceUntil).toLocaleDateString('pt-BR')}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Ativo</span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDelete(c.id)}
                      className="rounded-md p-1.5 text-[var(--app-text-muted)] hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                      title="Remover contato"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
