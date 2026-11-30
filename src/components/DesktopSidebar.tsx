import type { ComponentType } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

export interface DesktopSidebarNavItem {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export interface DesktopSidebarProps {
  primaryItems: DesktopSidebarNavItem[];
  secondaryItems: DesktopSidebarNavItem[];
  activeSection: string;
  collapsed: boolean;
  hasAuthenticatedWallet: boolean;
  pendingChargesCount: number;
  onSelectSection: (id: string) => void;
  onToggleCollapse: () => void;
}

export function DesktopSidebar({
  primaryItems,
  secondaryItems,
  activeSection,
  collapsed,
  hasAuthenticatedWallet,
  pendingChargesCount,
  onSelectSection,
  onToggleCollapse,
}: DesktopSidebarProps) {
  function renderNavButton(item: DesktopSidebarNavItem) {
    const Icon = item.icon;
    const active = activeSection === item.id;
    const requiresWallet = item.id !== 'settings' && item.id !== 'admin';
    const locked = requiresWallet && !hasAuthenticatedWallet;
    const hasPendingBadge = item.id === 'charges' && pendingChargesCount > 0;
    const accessibleLabel = hasPendingBadge
      ? `${item.label} (${pendingChargesCount} pendente${pendingChargesCount > 1 ? 's' : ''})`
      : locked
        ? `${item.label} (requer carteira)`
        : item.label;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectSection(item.id)}
        title={collapsed ? accessibleLabel : undefined}
        aria-label={collapsed ? accessibleLabel : undefined}
        aria-current={active ? 'page' : undefined}
        className={`relative flex w-full items-center rounded-lg min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
          collapsed ? 'justify-center px-0' : 'justify-between px-3 py-2'
        } ${
          active
            ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent-fg)]'
            : 'text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)]'
        }`}
      >
        <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3 min-w-0'}`}>
          <Icon
            className={`h-4 w-4 shrink-0 ${
              active ? 'text-[var(--app-accent-fg)]' : 'text-[var(--app-text-muted)]'
            }`}
            aria-hidden="true"
          />
          {!collapsed && <span className="truncate">{item.label}</span>}
        </span>

        {!collapsed && hasPendingBadge ? (
          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--app-accent-soft)] font-mono text-[11px] font-semibold text-[var(--app-accent-fg)] tabular-nums">
            {pendingChargesCount}
          </span>
        ) : !collapsed && locked ? (
          <span className="text-[10px] font-medium text-[var(--app-text-muted)] opacity-75">SIWE</span>
        ) : collapsed && hasPendingBadge ? (
          <span className="absolute top-1.5 right-2.5 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[var(--app-accent)] font-mono text-[10px] font-semibold text-white tabular-nums">
            {pendingChargesCount}
          </span>
        ) : null}
      </button>
    );
  }

  return (
    <aside
      className={`hidden lg:flex lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:flex-col lg:border-r lg:border-[var(--app-border)] lg:bg-[var(--app-surface)] transition-[width] duration-200 ${
        collapsed ? 'lg:w-[72px]' : 'lg:w-[256px]'
      }`}
    >
      <div
        className={`border-b border-[var(--app-border)] flex items-center min-h-[64px] py-2.5 ${
          collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-5'
        }`}
      >
        {!collapsed && (
          <span className="font-display text-sm font-bold tracking-tight text-[var(--app-text)] truncate">
            PCP Crypto Transfer
          </span>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
          title={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-[var(--app-text-muted)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-text)] transition-colors shrink-0 cursor-pointer"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <nav
        aria-label="Navegação principal"
        className={`flex-1 overflow-y-auto py-4 flex flex-col gap-1 ${
          collapsed ? 'px-2' : 'px-3'
        }`}
      >
        {primaryItems.map(renderNavButton)}
        <div className="my-2 border-t border-[var(--app-border)]" />
        {secondaryItems.map(renderNavButton)}
      </nav>

      {!collapsed && (
        <footer className="border-t border-[var(--app-border)] px-5 py-4 text-[11px] leading-relaxed text-[var(--app-text-muted)]">
          Não custodial · Rede pública rastreável · Cotação apenas referência.
        </footer>
      )}
    </aside>
  );
}
