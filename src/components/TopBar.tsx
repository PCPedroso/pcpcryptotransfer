import type { ReactNode } from 'react';
import { Menu, Moon, RefreshCw, Sun } from 'lucide-react';
import { QUOTE_REFRESH_SECONDS, type QuoteSnapshot } from '../../shared/types.ts';
import type { ThemeMode } from '../lib/theme.ts';
import { QuoteCountdownRing } from './QuoteCountdownRing.tsx';

export interface TopBarProps {
  sectionLabel: string;
  onOpenMobileMenu: () => void;
  quote: QuoteSnapshot | null;
  quoteCountdown: number;
  quoteTimeLabel: string;
  onRefreshQuote: () => void;
  activeThemeMode: ThemeMode;
  onToggleThemeMode: () => void;
  rightActions?: ReactNode;
}

export function TopBar({
  sectionLabel,
  onOpenMobileMenu,
  quote,
  quoteCountdown,
  quoteTimeLabel,
  onRefreshQuote,
  activeThemeMode,
  onToggleThemeMode,
  rightActions,
}: TopBarProps) {
  return (
    <header className="flex h-16 items-center justify-between gap-4 border-b border-[var(--app-border)] bg-[var(--app-surface)] px-4 sm:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg p-2 text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] lg:hidden"
          aria-label="Abrir menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="text-sm sm:text-base font-semibold text-[var(--app-text)] truncate">
          {sectionLabel}
        </h1>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Referência de cotação com timer circular regressivo */}
        <div className="hidden sm:flex items-center gap-2 text-xs text-[var(--app-text-muted)] tabular-nums">
          <QuoteCountdownRing
            secondsRemaining={quoteCountdown}
            totalSeconds={QUOTE_REFRESH_SECONDS}
            quoteTimeLabel={quoteTimeLabel}
          />
          <span className="font-mono font-medium text-[var(--app-text)]">
            1 USD = R$ {quote ? quote.usdBrl.toFixed(4).replace('.', ',') : '—'}
          </span>
          <button
            type="button"
            onClick={onRefreshQuote}
            className="rounded p-1 text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)]"
            title="Atualizar cotação"
            aria-label="Atualizar cotação"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Alternador rápido entre o padrão Claro e o padrão Escuro */}
        <button
          type="button"
          onClick={onToggleThemeMode}
          title={
            activeThemeMode === 'light'
              ? 'Alternar para seu modelo escuro padrão'
              : 'Alternar para seu modelo claro padrão'
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 sm:px-3 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] whitespace-nowrap shrink-0"
        >
          {activeThemeMode === 'light' ? (
            <>
              <Moon className="h-3.5 w-3.5 text-[var(--app-text-muted)]" />
              <span className="hidden xl:inline">Modo Escuro</span>
            </>
          ) : (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden xl:inline">Modo Claro</span>
            </>
          )}
        </button>

        {rightActions}
      </div>
    </header>
  );
}
