import { Shield } from 'lucide-react';
import { TIER_CYCLE_META, formatBrlFromCents, type LimitUsageSummary, type TierLevel } from '../../shared/types.ts';

interface TierPolicyRow {
  tier: TierLevel;
  family: 'send' | 'charge';
  per_op_brl_cents: number;
  h24_brl_cents: number;
  d30_brl_cents: number;
}

interface Props {
  limits: LimitUsageSummary | null;
  tierPolicies: TierPolicyRow[];
}

function ProgressBar({ used, total }: { used: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  return (
    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--app-surface-alt)]">
      <div
        className={`h-full rounded-full transition-all ${
          pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-[var(--app-accent)]'
        }`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function LimitsPage({ limits, tierPolicies }: Props) {
  const tiers: TierLevel[] = ['N0', 'N1', 'N2', 'N3', 'N4'];
  const sendPolicies = new Map(tierPolicies.filter((p) => p.family === 'send').map((p) => [p.tier, p]));

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
        <div className="flex items-start gap-3">
          <Shield className="mt-0.5 h-5 w-5 shrink-0 text-[var(--app-accent-fg)]" />
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">
              Seu nível atual: {limits ? TIER_CYCLE_META[limits.tier].label : 'N0 Início'}
            </h2>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              Os limites controlam exclusivamente o uso da interface PCP Crypto Transfer, não o seu patrimônio: como o sistema é não custodial, sua carteira continua livre na blockchain.
            </p>
          </div>
        </div>

        {limits && (
          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--app-text-muted)]">
                Família Envios (3 eixos)
              </h3>
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--app-text-muted)]">Por operação</span>
                  <span className="font-mono font-medium text-[var(--app-text)] tabular-nums">
                    {formatBrlFromCents(limits.sendLimits.perOpBrlCents)}
                  </span>
                </div>
              </div>
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--app-text-muted)]">Janela móvel 24h</span>
                  <span className="font-mono font-medium text-[var(--app-text)] tabular-nums">
                    {formatBrlFromCents(limits.sendLimits.used24hBrlCents)} /{' '}
                    {formatBrlFromCents(limits.sendLimits.h24BrlCents)}
                  </span>
                </div>
                <ProgressBar used={limits.sendLimits.used24hBrlCents} total={limits.sendLimits.h24BrlCents} />
              </div>
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--app-text-muted)]">Janela móvel 30 dias</span>
                  <span className="font-mono font-medium text-[var(--app-text)] tabular-nums">
                    {formatBrlFromCents(limits.sendLimits.used30dBrlCents)} /{' '}
                    {formatBrlFromCents(limits.sendLimits.d30BrlCents)}
                  </span>
                </div>
                <ProgressBar used={limits.sendLimits.used30dBrlCents} total={limits.sendLimits.d30BrlCents} />
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--app-text-muted)]">
                Família Cobranças e Vínculos
              </h3>
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--app-text-muted)]">Cobranças criadas hoje</span>
                  <span className="font-mono font-medium text-[var(--app-text)] tabular-nums">
                    {limits.chargeLimits.dailyChargesCreated} / {limits.chargeLimits.dailyChargesCap}
                  </span>
                </div>
                <ProgressBar
                  used={limits.chargeLimits.dailyChargesCreated}
                  total={limits.chargeLimits.dailyChargesCap}
                />
              </div>
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--app-text-muted)]">Convites de vínculo hoje</span>
                  <span className="font-mono font-medium text-[var(--app-text)] tabular-nums">
                    {limits.chargeLimits.dailyLinksCreated} / {limits.chargeLimits.dailyLinksCap}
                  </span>
                </div>
                <ProgressBar
                  used={limits.chargeLimits.dailyLinksCreated}
                  total={limits.chargeLimits.dailyLinksCap}
                />
              </div>
              <p className="text-xs text-[var(--app-text-muted)]">
                Vínculos com menos de 48h operam com 50% do limite do nível por cobrança.
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
        <h3 className="text-base font-semibold text-[var(--app-text)]">Progressão de níveis (N0 a N4)</h3>
        <p className="mt-1 text-xs text-[var(--app-text-muted)]">
          N0 a N2 são automáticos sem coleta de documentos. N3 e N4 são opcionais mediante verificação adicional.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--app-border)] text-[var(--app-text-muted)]">
                <th className="py-2.5 pr-3">Nível</th>
                <th className="py-2.5 px-3">Critério de entrada</th>
                <th className="py-2.5 px-3 text-right">Por operação</th>
                <th className="py-2.5 px-3 text-right">24 horas</th>
                <th className="py-2.5 px-3 text-right">30 dias</th>
                <th className="py-2.5 pl-3 text-right">Ciclo fatura</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--app-border)]">
              {tiers.map((t) => {
                const pol = sendPolicies.get(t);
                const meta = TIER_CYCLE_META[t];
                const criteriaMap: Record<TierLevel, string> = {
                  N0: 'Carteira nova (sem KYC)',
                  N1: '7+ dias, 3+ ops concluídas, 1+ vínculo ativo, zero denúncias',
                  N2: '30+ dias, R$ 5 mil+ movimentados, 3+ vínculos, faturas em dia',
                  N3: 'Verificação adicional opcional',
                  N4: 'KYC/KYB completo sob análise manual',
                };
                const isCurrent = limits?.tier === t;
                return (
                  <tr key={t} className={isCurrent ? 'bg-[var(--app-accent-soft)] font-medium' : ''}>
                    <td className="py-3 pr-3 text-[var(--app-text)]">
                      {meta.label} {isCurrent ? '(Atual)' : ''}
                    </td>
                    <td className="py-3 px-3 text-[var(--app-text-muted)]">{criteriaMap[t]}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--app-text)]">
                      {pol ? formatBrlFromCents(pol.per_op_brl_cents) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--app-text)]">
                      {pol ? formatBrlFromCents(pol.h24_brl_cents) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--app-text)]">
                      {pol ? formatBrlFromCents(pol.d30_brl_cents) : '—'}
                    </td>
                    <td className="py-3 pl-3 text-right font-mono tabular-nums text-[var(--app-text-muted)]">
                      {meta.invoiceCloseDays}d (+{meta.invoicePayGraceDays}d)
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
