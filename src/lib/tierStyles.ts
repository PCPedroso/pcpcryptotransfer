import type { TierLevel } from '../../shared/types.ts';

export interface TierWalletStyle {
  iconClass: string;
  colorLabel: string;
}

export const TIER_WALLET_STYLES: Record<TierLevel, TierWalletStyle> = {
  N0: { iconClass: 'text-emerald-500', colorLabel: 'Verde' },
  N1: { iconClass: 'text-sky-500', colorLabel: 'Azul' },
  N2: { iconClass: 'text-violet-500', colorLabel: 'Violeta' },
  N3: { iconClass: 'text-amber-500', colorLabel: 'Âmbar' },
  N4: { iconClass: 'text-fuchsia-500', colorLabel: 'Magenta' },
};

export function getTierWalletIconClass(tier?: TierLevel | null): string {
  if (!tier) return 'text-[var(--app-text-muted)]';
  return TIER_WALLET_STYLES[tier]?.iconClass ?? 'text-emerald-500';
}
