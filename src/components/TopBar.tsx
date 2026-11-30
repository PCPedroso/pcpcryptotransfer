import type { ReactNode } from 'react';
import { Menu, Moon, RefreshCw, Sun } from 'lucide-react';
import { FX_MARKET_WINDOW_LABEL, type FxMarketStatus } from '../../shared/marketHours.ts';
import { QUOTE_REFRESH_SECONDS, type QuoteSnapshot } from '../../shared/types.ts';
import type { ThemeMode } from '../lib/theme.ts';
import { QuoteCountdownRing } from './QuoteCountdownRing.tsx';

export interface TopBarProps {
  sectionLabel: string;
  onOpenMobileMenu: () => void;
  quote: QuoteSnapshot | null;
  quoteCountdown: number;
  quoteTimeLabel: string;
  marketStatus?: FxMarketStatus;
  onRefreshQuote: () => void;
  activeThemeMode: ThemeMode;
  onToggleThemeMode: () => void;
  rightActions?: ReactNode;
  mobileActions?: ReactNode;
}

export function TopBar({
  sectionLabel,
  onOpenMobileMenu,
  quote,
  quoteCountdown,
  quoteTimeLabel,
  marketStatus,
  onRefreshQuote,
  activeThemeMode,
  onToggleThemeMode,
  rightActions,
  mobileActions,
}: TopBarProps) {
  const isMarketOpen = marketStatus ? marketStatus.isOpen : true;
  const pausedReason = marketStatus && !marketStatus.isOpen
    ? `${marketStatus.statusLabel} (${marketStatus.windowLabel}) · Retoma ${marketStatus.nextOpenLabel}`
    : undefined;
  const quoteDisplay = quote ? quote.usdBrl.toFixed(2).replace('.', ',') : '—';

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--app-border)] bg-[var(--app-surface)] px-4 lg:px-8 py-2.5">
      <div className="flex items-center justify-between gap-2 sm:gap-4 min-h-[44px]">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -ml-2 rounded-lg text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] lg:hidden cursor-pointer"
            aria-label="Abrir menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="font-display text-base sm:text-xl font-semibold tracking-tight text-[var(--app-text)] truncate">
            {sectionLabel}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Chip de cotação Desktop com timer circular regressivo (ativo Seg–Sex 09h–18h BRT) */}
          <div
            className="hidden lg:flex items-center gap-2 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)] text-xs tabular-nums"
            title={pausedReason ?? `Cotação de referência (${marketStatus?.windowLabel ?? FX_MARKET_WINDOW_LABEL})`}
          >
            <QuoteCountdownRing
              secondsRemaining={quoteCountdown}
              totalSeconds={QUOTE_REFRESH_SECONDS}
              quoteTimeLabel={quoteTimeLabel}
              paused={!isMarketOpen}
              pausedReason={pausedReason}
            />
            <span className="font-mono text-[13px] font-medium text-[var(--app-text)] whitespace-nowrap">
              1 USD = R$ {quoteDisplay}
            </span>
            <button
              type="button"
              onClick={onRefreshQuote}
              className="inline-flex items-center justify-center w-7 h-7 rounded text-[var(--app-text-muted)] hover:bg-[var(--app-surface)] hover:text-[var(--app-text)] transition-colors cursor-pointer"
              title={isMarketOpen ? 'Atualizar cotação' : 'Atualizar cotação manualmente agora'}
              aria-label={isMarketOpen ? 'Atualizar cotação' : 'Atualizar cotação manualmente agora'}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Alternador rápido Claro / Escuro Desktop (apenas ícone) */}
          <button
            type="button"
            onClick={onToggleThemeMode}
            title={
              activeThemeMode === 'light'
                ? 'Alternar para seu modelo escuro padrão'
                : 'Alternar para seu modelo claro padrão'
            }
            aria-label={
              activeThemeMode === 'light'
                ? 'Alternar para modo escuro'
                : 'Alternar para modo claro'
            }
            className="hidden lg:inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] transition-colors shrink-0 cursor-pointer"
          >
            {activeThemeMode === 'light' ? (
              <Moon className="h-4 w-4 text-[var(--app-text-muted)]" />
            ) : (
              <Sun className="h-4 w-4 text-amber-400" />
            )}
          </button>

          {/* Ações Desktop (>= 1024px) */}
          <div className="hidden lg:flex items-center gap-2">
            {rightActions}
          </div>

          {/* Ações Mobile (< 1024px): Menu 3 pontos */}
          {mobileActions && (
            <div className="flex lg:hidden items-center gap-1.5">
              {mobileActions}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
