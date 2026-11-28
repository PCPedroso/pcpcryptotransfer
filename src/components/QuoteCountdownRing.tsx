import { QUOTE_REFRESH_SECONDS } from '../../shared/types.ts';

export interface CountdownArcMetrics {
  clampedSeconds: number;
  safeTotal: number;
  progress: number;
  circumference: number;
  strokeDashoffset: number;
}

export function computeCountdownArc(
  secondsRemaining: number,
  totalSeconds: number = QUOTE_REFRESH_SECONDS,
  radius = 13
): CountdownArcMetrics {
  const safeTotal = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : QUOTE_REFRESH_SECONDS;
  const rawSeconds = Number.isFinite(secondsRemaining) ? Math.round(secondsRemaining) : 0;
  const clampedSeconds = Math.min(safeTotal, Math.max(0, rawSeconds));
  const progress = clampedSeconds / safeTotal;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  return {
    clampedSeconds,
    safeTotal,
    progress,
    circumference,
    strokeDashoffset,
  };
}

export interface QuoteCountdownRingProps {
  secondsRemaining: number;
  totalSeconds?: number;
  quoteTimeLabel?: string;
}

export function QuoteCountdownRing({
  secondsRemaining,
  totalSeconds = QUOTE_REFRESH_SECONDS,
  quoteTimeLabel,
}: QuoteCountdownRingProps) {
  const radius = 13;
  const { clampedSeconds, circumference, strokeDashoffset } = computeCountdownArc(
    secondsRemaining,
    totalSeconds,
    radius
  );

  const label = quoteTimeLabel
    ? `Cotação de ${quoteTimeLabel} — atualiza em ${clampedSeconds}s`
    : `Próxima atualização da cotação em ${clampedSeconds}s`;

  return (
    <div
      role="timer"
      aria-label={label}
      title={label}
      className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center select-none"
    >
      <svg
        viewBox="0 0 32 32"
        className="h-8 w-8 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="16"
          cy="16"
          r={radius}
          fill="none"
          stroke="var(--app-border)"
          strokeWidth="2.5"
        />
        <circle
          cx="16"
          cy="16"
          r={radius}
          fill="none"
          stroke="var(--app-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={circumference.toFixed(3)}
          strokeDashoffset={strokeDashoffset.toFixed(3)}
          className="transition-[stroke-dashoffset] duration-500 ease-linear"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-semibold leading-none text-[var(--app-text)] tabular-nums">
        {clampedSeconds}
      </span>
    </div>
  );
}
