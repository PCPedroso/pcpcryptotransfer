import { Wallet } from 'lucide-react';
import { TIER_CYCLE_META, formatBrlFromCents, type LimitUsageSummary, type TierLevel } from '../../shared/types.ts';
import { TIER_WALLET_STYLES } from '../lib/tierStyles.ts';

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
  const currentTier: TierLevel = limits?.tier ?? 'N0';
  const sendPolicies = new Map(tierPolicies.filter((p) => p.family === 'send').map((p) => [p.tier, p]));

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)]">
            <Wallet
              className={`h-4 w-4 ${limits ? TIER_WALLET_STYLES[currentTier].iconClass : 'text-[var(--app-text-muted)]'}`}
              aria-hidden="true"
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[var(--app-text)]">
                {limits
                  ? `Seu nível atual: ${TIER_CYCLE_META[currentTier].label}`
                  : 'Níveis de conta e limites operacionais'}
              </h2>
              {limits && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-2 py-0.5 text-[11px] font-medium text-[var(--app-text-muted)]">
                  <Wallet className={`h-3 w-3 ${TIER_WALLET_STYLES[currentTier].iconClass}`} aria-hidden="true" />
                  Ícone {TIER_WALLET_STYLES[currentTier].colorLabel}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              {limits
                ? 'Os limites controlam exclusivamente o uso da interface PCP Crypto Transfer, não o seu patrimônio: como o sistema é não custodial, sua carteira continua livre na blockchain.'
                : 'Conecte sua carteira para acompanhar seu consumo pessoal em tempo real. Toda nova carteira inicia no nível N0 (sem KYC).'}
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
          N0 a N2 são automáticos sem coleta de documentos. N3 é opcional e N4 (KYC completo) estará disponível em breve. A cor do ícone da carteira no topo identifica o seu nível.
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
                const style = TIER_WALLET_STYLES[t];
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
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        <Wallet
                          className={`h-4 w-4 shrink-0 ${style.iconClass}`}
                          aria-label={`Ícone ${style.colorLabel}`}
                        />
                        <span>{meta.label}</span>
                        {isCurrent && (
                          <span className="rounded-md bg-[var(--app-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--app-accent-fg)]">
                            Atual
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[var(--app-text-muted)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{criteriaMap[t]}</span>
                        {t === 'N4' && (
                          <span className="inline-flex items-center rounded-md border border-fuchsia-500/30 bg-fuchsia-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-600 dark:text-fuchsia-300 whitespace-nowrap">
                            Em breve
                          </span>
                        )}
                      </div>
                    </td>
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
