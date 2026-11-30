import { useEffect, useState } from 'react';
import { Lock, Power, ShieldAlert, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { HARD_MAX_FEE_BPS, formatUsdFromMicros } from '../../shared/types.ts';
import { ApiError, apiRequest } from '../lib/api.ts';

interface AdminUserRow {
  email: string;
  source: 'env' | 'database';
  addedBy: string;
  note: string | null;
  createdAt: string | null;
  removable: boolean;
}

interface AdminOverview {
  killSwitch: boolean;
  reconciliation: {
    ledgerTotalUsdMicros: number;
    invoicesTotalUsdMicros: number;
    diffUsdMicros: number;
    balanced: boolean;
  };
  admins: AdminUserRow[];
  users: Array<{
    id: string;
    primary_address: string;
    display_label: string;
    tier: string;
    status: string;
    freeze_reason: string | null;
  }>;
  feePolicies: Array<{
    id: string;
    op_type: string;
    network: string;
    bps: number;
    floor_usd_micros: number;
    cap_usd_micros: number;
    version: number;
    reason: string;
  }>;
  riskEvents: Array<{
    id: string;
    user_id: string;
    display_label: string;
    rule_code: string;
    severity: string;
    decision: string;
    created_at: string;
  }>;
  reports: Array<{
    id: string;
    reporter_label: string;
    reported_label: string;
    reason: string;
    status: string;
  }>;
  auditLogs: Array<{
    id: string;
    actor: string;
    action: string;
    reason: string;
    created_at: string;
  }>;
}

interface Props {
  isAdmin?: boolean;
  adminEmail?: string | null;
  adminSource?: 'env' | 'database' | null;
}

export function AdminPage({
  isAdmin = true,
  adminEmail = null,
  adminSource = null,
}: Props) {
  const [forbidden, setForbidden] = useState(!isAdmin);
  const [overview, setOverview] = useState<AdminOverview | null>(null);

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminNote, setNewAdminNote] = useState('');
  const [feeOpType, setFeeOpType] = useState<'send' | 'charge'>('send');
  const [feeBps, setFeeBps] = useState(50);
  const [feeReason, setFeeReason] = useState('');
  const [killReason, setKillReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadOverview() {
    try {
      const data = await apiRequest<AdminOverview>('/admin/overview');
      setForbidden(false);
      setOverview(data);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 401)) {
        setForbidden(true);
        setOverview(null);
        return;
      }
      setError(err instanceof Error ? err.message : 'Erro ao carregar console administrativo.');
    }
  }

  useEffect(() => {
    setForbidden(!isAdmin);
    if (isAdmin) {
      void loadOverview();
    } else {
      setOverview(null);
    }
  }, [isAdmin, adminEmail]);

  async function handleAddAdmin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/admin/admins', {
        method: 'POST',
        body: {
          email: newAdminEmail.trim(),
          note: newAdminNote.trim() || undefined,
        },
      });
      setNewAdminEmail('');
      setNewAdminNote('');
      setFeedback('Administrador Google autorizado com registro na trilha de auditoria.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar administrador.');
    }
  }

  async function handleRemoveAdmin(email: string) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/admin/admins/${encodeURIComponent(email)}`, {
        method: 'DELETE',
      });
      setFeedback(`Acesso administrativo revogado para ${email}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover administrador.');
    }
  }

  async function handleToggleKillSwitch() {
    if (!overview) return;
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/admin/kill-switch', {
        method: 'POST',
        body: { active: !overview.killSwitch, reason: killReason },
      });
      setKillReason('');
      setFeedback('Modo de manutenção (kill switch) atualizado com registro em auditoria.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Informe o motivo (mín. 5 caracteres).');
    }
  }

  async function handleUpdateFee(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/admin/policies/fee', {
        method: 'POST',
        body: {
          opType: feeOpType,
          network: '*',
          bps: feeBps,
          floorUsdMicros: 50_000,
          capUsdMicros: feeOpType === 'send' ? 5_000_000 : 10_000_000,
          reason: feeReason,
        },
      });
      setFeeReason('');
      setFeedback('Nova versão da política de taxa publicada.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar política de taxa.');
    }
  }

  async function handleFreezeToggle(userId: string, currentlyFrozen: boolean) {
    setError(null);
    try {
      await apiRequest(`/admin/users/${userId}/freeze`, {
        method: 'POST',
        body: {
          freeze: !currentlyFrozen,
          reason: !currentlyFrozen ? 'Revisão preventiva de risco pelo analista' : 'Liberação após análise',
        },
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar conta.');
    }
  }

  async function handleDecideRisk(id: string, decision: 'liberado' | 'confirmado_risco') {
    await apiRequest(`/admin/risk-events/${id}/decide`, {
      method: 'POST',
      body: { decision, reason: `Decisão de triagem: ${decision}` },
    });
    await loadOverview();
  }

  if (forbidden) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <Lock className="h-5 w-5 text-amber-500 shrink-0" />
          <h2 className="text-base font-semibold text-[var(--app-text)]">
            Acesso administrativo restrito
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-[var(--app-text-muted)]">
          Este painel é liberado exclusivamente para contas Google autorizadas em{' '}
          <span className="font-mono text-[var(--app-text)]">ADMIN_EMAILS</span> (via{' '}
          <span className="font-mono">.env.local</span> / <span className="font-mono">.env</span>) ou cadastradas por um administrador.
        </p>
        {adminEmail && (
          <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 text-xs text-[var(--app-text-muted)]">
            Conta Google atual: <span className="font-mono text-[var(--app-text)]">{adminEmail}</span>
          </div>
        )}
      </div>
    );
  }

  if (!overview) {
    return <div className="py-12 text-center text-sm text-[var(--app-text-muted)]">Carregando console administrativo...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] px-4 py-3 text-xs">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-semibold text-[var(--app-accent-fg)]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              Administrador autenticado via Google{adminEmail ? ` (${adminEmail})` : ''}
            </span>
          </div>
          <p className="text-[var(--app-text-muted)]">
            Autorização validada no servidor ({adminSource === 'env' ? 'definida via ADMIN_EMAILS' : 'cadastrada no banco'}). Modo Sandbox Testnet disponível em Conectar Carteira.
          </p>
        </div>
      </div>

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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Power className={`h-5 w-5 ${overview.killSwitch ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`} />
              <h2 className="text-base font-semibold text-[var(--app-text)]">
                Modo de manutenção (Kill Switch): {overview.killSwitch ? 'ATIVO' : 'Desligado'}
              </h2>
            </div>
          </div>
          <p className="text-xs text-[var(--app-text-muted)]">
            Pausa imediatamente novos envios e criação de cobranças em caso de incidente, mantendo quitações liberadas.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={killReason}
              onChange={(e) => setKillReason(e.target.value)}
              placeholder="Motivo obrigatório para auditoria"
              className="flex-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs text-[var(--app-text)]"
            />
            <button
              type="button"
              onClick={handleToggleKillSwitch}
              className={`rounded-lg px-4 py-2 text-xs font-medium text-white whitespace-nowrap ${
                overview.killSwitch ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-red-700 hover:bg-red-800'
              }`}
            >
              {overview.killSwitch ? 'Retomar operações' : 'Ativar Kill Switch'}
            </button>
          </div>
        </div>

        <form onSubmit={handleUpdateFee} className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-3">
          <h2 className="text-base font-semibold text-[var(--app-text)]">
            Política de taxa (Teto fixo no código: {HARD_MAX_FEE_BPS} bps = 2,00%)
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={feeOpType}
              onChange={(e) => setFeeOpType(e.target.value as 'send' | 'charge')}
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs text-[var(--app-text)]"
            >
              <option value="send">Envio simples</option>
              <option value="charge">Cobrança (cobrador)</option>
            </select>
            <input
              type="number"
              min={0}
              max={HARD_MAX_FEE_BPS}
              value={feeBps}
              onChange={(e) => setFeeBps(Number(e.target.value))}
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 font-mono text-xs text-[var(--app-text)]"
              placeholder="bps (ex: 50 = 0.50%)"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              required
              minLength={5}
              value={feeReason}
              onChange={(e) => setFeeReason(e.target.value)}
              placeholder="Motivo da alteração de taxa"
              className="flex-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs text-[var(--app-text)]"
            />
            <button
              type="submit"
              className="rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] whitespace-nowrap"
            >
              Publicar versão
            </button>
          </div>
          <div className="text-[11px] text-[var(--app-text-muted)]">
            Conciliação global: Livro {formatUsdFromMicros(overview.reconciliation.ledgerTotalUsdMicros)} · Faturas{' '}
            {formatUsdFromMicros(overview.reconciliation.invoicesTotalUsdMicros)}
          </div>
        </form>
      </div>

      {/* Administradores Google autorizados */}
      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--app-text)]">
              Contas Google com acesso administrativo
            </h3>
            <p className="text-xs text-[var(--app-text-muted)]">
              Combinado entre <span className="font-mono">ADMIN_EMAILS</span> (.env / .env.local) e o cadastro abaixo.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddAdmin} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input
            type="email"
            required
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            placeholder="novo.admin@gmail.com"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs text-[var(--app-text)]"
          />
          <input
            type="text"
            maxLength={140}
            value={newAdminNote}
            onChange={(e) => setNewAdminNote(e.target.value)}
            placeholder="Observação opcional (ex.: Compliance)"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs text-[var(--app-text)]"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--app-accent-hover)] whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Adicionar admin
          </button>
        </form>

        <div className="divide-y divide-[var(--app-border)] text-xs">
          {overview.admins.map((adm) => {
            const isSelf = Boolean(adminEmail && adm.email.toLowerCase() === adminEmail.toLowerCase());
            return (
              <div key={adm.email} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-[var(--app-text)]">{adm.email}</span>
                    <span className="rounded bg-[var(--app-surface-alt)] px-2 py-0.5 text-[10px] font-medium text-[var(--app-text-muted)]">
                      {adm.source === 'env' ? 'ADMIN_EMAILS (.env)' : 'Cadastro'}
                    </span>
                    {isSelf && (
                      <span className="rounded bg-[var(--app-accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--app-accent-fg)]">
                        Você
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--app-text-muted)]">
                    {adm.note || 'Sem observação'} · por {adm.addedBy}
                  </div>
                </div>
                {adm.removable && !isSelf && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAdmin(adm.email)}
                    className="inline-flex items-center gap-1 rounded-md border border-red-500/30 px-2.5 py-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remover
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
          <h3 className="text-sm font-semibold text-[var(--app-text)]">Contas e controle de congelamento</h3>
          <div className="mt-3 divide-y divide-[var(--app-border)] text-xs">
            {overview.users.map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="font-medium text-[var(--app-text)]">
                    {u.display_label} · {u.tier}
                  </div>
                  <div className="break-all font-mono text-[11px] text-[var(--app-text-muted)]">{u.primary_address}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleFreezeToggle(u.id, u.status === 'congelado')}
                  className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 font-medium ${
                    u.status === 'congelado'
                      ? 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                      : 'border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10'
                  }`}
                >
                  {u.status === 'congelado' ? 'Descongelar' : 'Congelar'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--app-text)]">
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            Eventos de risco e denúncias ({overview.riskEvents.length + overview.reports.length})
          </h3>
          {overview.riskEvents.length === 0 && overview.reports.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--app-text-muted)]">Nenhum evento de risco ou denúncia pendente.</p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--app-border)] text-xs">
              {overview.riskEvents.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-medium text-[var(--app-text)]">
                      {ev.rule_code} ({ev.severity}) — {ev.display_label}
                    </div>
                    <div className="text-[var(--app-text-muted)]">Decisão: {ev.decision}</div>
                  </div>
                  {ev.decision === 'pendente_analise' && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleDecideRisk(ev.id, 'liberado')}
                        className="rounded border border-[var(--app-border)] px-2 py-1 text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
                      >
                        Liberar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecideRisk(ev.id, 'confirmado_risco')}
                        className="rounded border border-red-500/30 px-2 py-1 text-red-600 dark:text-red-400 hover:bg-red-500/10"
                      >
                        Confirmar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
        <h3 className="text-sm font-semibold text-[var(--app-text)]">Trilha de auditoria imutável (somente inclusão)</h3>
        <div className="mt-3 divide-y divide-[var(--app-border)] text-xs">
          {overview.auditLogs.map((log) => (
            <div key={log.id} className="flex flex-col justify-between gap-1 py-2.5 sm:flex-row">
              <div>
                <span className="font-mono font-semibold text-[var(--app-text)]">{log.action}</span>
                <span className="mx-1.5 text-[var(--app-text-muted)]">·</span>
                <span className="text-[var(--app-text-muted)]">{log.reason}</span>
              </div>
              <div className="text-[var(--app-text-muted)] tabular-nums">
                {log.actor} · {new Date(log.created_at).toLocaleString('pt-BR')}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
