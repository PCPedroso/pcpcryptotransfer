import { useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { getExplorerTxUrl } from '../../shared/networks.ts';
import { formatBrlFromCents, formatTokenUnits } from '../../shared/types.ts';
import { downloadCsvWithAuth } from '../lib/api.ts';
import type { ChargeItem } from './ChargesPage.tsx';

export interface TransferItem {
  id: string;
  contact_id?: string;
  recipient_nickname: string;
  recipient_address: string;
  token: string;
  network: string;
  amount_smallest: string;
  token_decimals: number;
  brl_cents: number;
  fee_bps?: number;
  fee_usd_micros?: number;
  fee_brl_cents: number;
  tx_hash: string | null;
  status: string;
  created_at: string;
  confirmed_at?: string | null;
}

interface Props {
  hasWallet?: boolean;
  transfers: TransferItem[];
  charges: ChargeItem[];
}

export function HistoryPage({ hasWallet = true, transfers, charges }: Props) {
  const [filter, setFilter] = useState<'all' | 'transfers' | 'charges'>('all');
  const [downloading, setDownloading] = useState(false);

  const unified = [
    ...transfers.map((t) => ({
      id: `tr-${t.id}`,
      date: t.created_at,
      kind: 'Envio simples',
      category: 'transfers' as const,
      peer: t.recipient_nickname,
      network: t.network,
      token: t.token,
      amountFormatted: `${formatTokenUnits(t.amount_smallest, t.token_decimals)} ${t.token}`,
      brlCents: t.brl_cents,
      status: t.status,
      txHash: t.tx_hash,
    })),
    ...charges.map((c) => ({
      id: `ch-${c.id}`,
      date: c.created_at,
      kind: c.role === 'collector' ? 'Cobrança emitida' : 'Cobrança recebida',
      category: 'charges' as const,
      peer: c.peerNickname,
      network: c.acceptedNetworks[0] ?? 'base',
      token: c.fixed_token ?? c.acceptedTokens[0] ?? 'USDC',
      amountFormatted: c.token_amount_smallest
        ? `${formatTokenUnits(c.token_amount_smallest, c.token_decimals ?? 6)} ${c.fixed_token ?? 'USDC'}`
        : c.description_sanitized,
      brlCents: c.brl_cents ?? 0,
      status: c.status,
      txHash: c.tx_hash,
    })),
  ]
    .filter((item) => filter === 'all' || item.category === filter)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  async function handleExport() {
    if (!hasWallet) return;
    setDownloading(true);
    try {
      await downloadCsvWithAuth();
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold text-[var(--app-text)]">Histórico unificado</h2>
          <p className="text-xs text-[var(--app-text-muted)]">
            Exportação em CSV contém apenas seus próprios dados e os apelidos que você definiu (apoio fiscal).
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-[var(--app-surface-alt)] p-1">
            {(
              [
                { id: 'all', label: 'Tudo' },
                { id: 'transfers', label: 'Envios' },
                { id: 'charges', label: 'Cobranças' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  filter === f.id
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                    : 'text-[var(--app-text-muted)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!hasWallet || downloading}
            onClick={handleExport}
            title={!hasWallet ? 'Conecte sua carteira pelo topo da tela para exportar o CSV' : undefined}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {downloading ? 'Exportando...' : 'Exportar CSV'}
          </button>
        </div>
      </div>

      {!hasWallet ? (
        <div className="py-12 text-center">
          <p className="text-sm text-[var(--app-text-muted)]">
            Conecte sua carteira Web3 pelo topo da tela para consultar o histórico de envios e cobranças vinculados a ela.
          </p>
        </div>
      ) : unified.length === 0 ? (
        <div className="py-12 text-center text-sm text-[var(--app-text-muted)]">
          Nenhuma movimentação encontrada para o filtro selecionado.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--app-border)] text-[var(--app-text-muted)]">
                <th className="py-2.5 pr-3">Data</th>
                <th className="py-2.5 px-3">Tipo</th>
                <th className="py-2.5 px-3">Contato / Descrição</th>
                <th className="py-2.5 px-3">Rede</th>
                <th className="py-2.5 px-3 text-right">Valor Ref.</th>
                <th className="py-2.5 px-3 text-right">Estado</th>
                <th className="py-2.5 pl-3 text-right">Explorador</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--app-border)]">
              {unified.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--app-surface-alt)]/60">
                  <td className="py-3 pr-3 text-[var(--app-text-muted)] tabular-nums">
                    {new Date(row.date).toLocaleString('pt-BR')}
                  </td>
                  <td className="py-3 px-3 font-medium text-[var(--app-text)]">{row.kind}</td>
                  <td className="py-3 px-3 text-[var(--app-text)]">
                    <div>{row.peer}</div>
                    <div className="font-mono text-[11px] text-[var(--app-text-muted)]">{row.amountFormatted}</div>
                  </td>
                  <td className="py-3 px-3 capitalize text-[var(--app-text-muted)]">{row.network}</td>
                  <td className="py-3 px-3 text-right font-mono font-medium text-[var(--app-text)] tabular-nums whitespace-nowrap">
                    {row.brlCents > 0 ? formatBrlFromCents(row.brlCents) : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-medium capitalize text-[var(--app-text-muted)]">{row.status}</td>
                  <td className="py-3 pl-3 text-right">
                    {row.txHash ? (
                      row.txHash.startsWith('0xsandbox_') ? (
                        <span className="font-mono text-[11px] text-[var(--app-text-muted)]">Sandbox tx</span>
                      ) : (
                        <a
                          href={getExplorerTxUrl(row.network, row.txHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[var(--app-accent-fg)] hover:underline"
                        >
                          Ver <ExternalLink className="h-3 w-3" />
                        </a>
                      )
                    ) : (
                      <span className="text-[var(--app-text-muted)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
