import { useEffect, useState } from 'react';
import { Lock, Power, ShieldAlert } from 'lucide-react';
import { HARD_MAX_FEE_BPS, formatUsdFromMicros } from '../../shared/types.ts';
import { apiRequest, getAdminToken, setAdminToken } from '../lib/api.ts';

interface AdminOverview {
  killSwitch: boolean;
  reconciliation: {
    ledgerTotalUsdMicros: number;
    invoicesTotalUsdMicros: number;
    diffUsdMicros: number;
    balanced: boolean;
  };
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

export function AdminPage() {
  const [authStatus, setAuthStatus] = useState<{ configured: boolean; source: string } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [hasToken, setHasToken] = useState(Boolean(getAdminToken()));
  const [overview, setOverview] = useState<AdminOverview | null>(null);

  const [feeOpType, setFeeOpType] = useState<'send' | 'charge'>('send');
  const [feeBps, setFeeBps] = useState(50);
  const [feeReason, setFeeReason] = useState('');
  const [killReason, setKillReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadStatus() {
    const st = await apiRequest<{ configured: boolean; source: string }>('/admin/status');
    setAuthStatus(st);
  }

  async function loadOverview() {
    const data = await apiRequest<AdminOverview>('/admin/overview', { useAdminToken: true });
    setOverview(data);
  }

  useEffect(() => {
    void loadStatus();
    if (getAdminToken()) {
      void loadOverview().catch(() => {
        setAdminToken(null);
        setHasToken(false);
      });
    }
  }, []);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const endpoint = authStatus?.configured ? '/admin/login' : '/admin/claim';
      const res = await apiRequest<{ adminToken: string }>(endpoint, {
        method: 'POST',
        body: { passcode },
      });
      setAdminToken(res.adminToken);
      setHasToken(true);
      setPasscode('');
      await loadStatus();
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na autenticação administrativa.');
    }
  }

  async function handleToggleKillSwitch() {
    if (!overview) return;
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/admin/kill-switch', {
        method: 'POST',
        useAdminToken: true,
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
        useAdminToken: true,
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
        useAdminToken: true,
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
      useAdminToken: true,
      body: { decision, reason: `Decisão de triagem: ${decision}` },
    });
    await loadOverview();
  }

  if (!hasToken) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Lock className="h-5 w-5 text-[var(--app-text-muted)]" />
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">
              {authStatus?.configured ? 'Entrar no Painel Administrativo' : 'Configuração Inicial de Administrador'}
            </h2>
            <p className="text-xs text-[var(--app-text-muted)]">
              {authStatus?.configured
                ? 'Toda alteração administrativa exige motivo e grava trilha de auditoria imutável.'
                : 'Defina a senha inicial do administrador (armazenada com hash scrypt no servidor; configurável também via ADMIN_PASSCODE).'}
            </p>
          </div>
        </div>

        <form onSubmit={handleAuthSubmit} className="space-y-3">
          <input
            type="password"
            required
            minLength={8}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={authStatus?.configured ? 'Senha administrativa' : 'Criar senha (mín. 8 caracteres)'}
            className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]"
          />
          {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-lg bg-[var(--app-accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--app-accent-hover)]"
          >
            {authStatus?.configured ? 'Autenticar' : 'Definir senha e entrar'}
          </button>
        </form>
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
          <div className="font-semibold text-[var(--app-accent-fg)]">
            Sessão administrativa ativa
          </div>
          <p className="text-[var(--app-text-muted)]">
            O Modo Sandbox Testnet (Maria Silva / João Costa) está liberado para testes em Conectar Carteira durante esta sessão.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAdminToken(null);
            setHasToken(false);
            setOverview(null);
            setFeedback(null);
            setError(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] whitespace-nowrap"
        >
          <Lock className="h-3.5 w-3.5" />
          Sair do painel admin
        </button>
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
