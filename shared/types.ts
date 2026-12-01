import type { NetworkKey, TokenSymbol } from './networks.ts';

export type TierLevel = 'N0' | 'N1' | 'N2' | 'N3' | 'N4';
export type UserStatus = 'ativo' | 'congelado';
export type ContactStatus = 'em_carencia' | 'ativo' | 'bloqueado';
export type LinkStatus = 'convite_pendente' | 'ativo' | 'recusado' | 'revogado' | 'bloqueado';
export type ChargeValueMode = 'fixed_brl' | 'fixed_token';
export type ChargeStatus = 'pendente' | 'paga' | 'expirada' | 'cancelada' | 'divergente';
export type TransferStatus = 'pendente' | 'confirmada' | 'falhou';
export type FeeEntryStatus = 'aberta' | 'em_fatura' | 'paga' | 'cancelada';
export type InvoiceStatus = 'aberta' | 'fechada' | 'paga' | 'vencida';
export type EmbeddedEncryptionMode = 'google_only' | 'google_plus_pin';

export interface EmbeddedWalletStatus {
  exists: boolean;
  address: `0x${string}` | null;
  encryptionMode: EmbeddedEncryptionMode;
  hasPin: boolean;
  pinUnlocked: boolean;
  pinLockedUntil: string | null;
  lastExportedAt: string | null;
  createdAt: string | null;
}

export const HARD_MAX_FEE_BPS = 200; // Teto absoluto de 2,00% fixo no código
export const QUOTE_REFRESH_SECONDS = 60;
export const QUOTE_LOCK_SECONDS = 45;
export const QUOTE_STALE_SECONDS = 180;
export const QUOTE_MAX_DIVERGENCE_PCT = 1.0;
export const PEG_MIN_USD = 0.995;
export const PEG_MAX_USD = 1.005;
export const CONTACT_GRACE_HOURS = 24;
export const CONTACT_GRACE_MAX_BRL_CENTS = 30000; // R$ 300,00 durante carência
export const LINK_NEW_HOURS = 48;
export const MIN_CHARGE_BRL_CENTS = 500; // R$ 5,00 mínimo em cobrança

export interface TierMeta {
  level: TierLevel;
  label: string;
  invoiceCloseDays: number;
  invoicePayGraceDays: number;
  maxFeeAgeDays: number;
  pendingFeeCapBrlCents: number;
  dailyChargesLimit: number;
  dailyLinksLimit: number;
}

export const TIER_CYCLE_META: Record<TierLevel, TierMeta> = {
  N0: {
    level: 'N0',
    label: 'N0 Início',
    invoiceCloseDays: 7,
    invoicePayGraceDays: 3,
    maxFeeAgeDays: 10,
    pendingFeeCapBrlCents: 2500, // R$ 25,00 mínimo (1% de R$ 2.000 = R$ 20 -> piso R$ 25)
    dailyChargesLimit: 3,
    dailyLinksLimit: 2,
  },
  N1: {
    level: 'N1',
    label: 'N1 Ativo',
    invoiceCloseDays: 15,
    invoicePayGraceDays: 5,
    maxFeeAgeDays: 20,
    pendingFeeCapBrlCents: 10000, // R$ 100,00 (1% de R$ 10.000)
    dailyChargesLimit: 10,
    dailyLinksLimit: 5,
  },
  N2: {
    level: 'N2',
    label: 'N2 Confiável',
    invoiceCloseDays: 25,
    invoicePayGraceDays: 5,
    maxFeeAgeDays: 30,
    pendingFeeCapBrlCents: 40000, // R$ 400,00 (1% de R$ 40.000)
    dailyChargesLimit: 30,
    dailyLinksLimit: 10,
  },
  N3: {
    level: 'N3',
    label: 'N3 Verificado',
    invoiceCloseDays: 25,
    invoicePayGraceDays: 5,
    maxFeeAgeDays: 30,
    pendingFeeCapBrlCents: 150000, // R$ 1.500,00
    dailyChargesLimit: 100,
    dailyLinksLimit: 30,
  },
  N4: {
    level: 'N4',
    label: 'N4 Sob análise',
    invoiceCloseDays: 25,
    invoicePayGraceDays: 5,
    maxFeeAgeDays: 30,
    pendingFeeCapBrlCents: 500000,
    dailyChargesLimit: 200,
    dailyLinksLimit: 50,
  },
};

export interface QuoteSourceReading {
  source: string;
  usdBrl: number;
  usdcUsd: number;
  usdtUsd: number;
  fetchedAt: string;
}

export interface QuoteSnapshot {
  id: string;
  usdBrl: number; // Mediana em R$ por 1 USD
  usdcBrl: number;
  usdtBrl: number;
  usdcUsd: number;
  usdtUsd: number;
  ptaxRef: number | null;
  divergencePct: number;
  sources: QuoteSourceReading[];
  circuitBreakerActive: boolean;
  circuitBreakerReason: string | null;
  createdAt: string;
  nextRefreshSeconds: number;
  staleAfterSeconds: number;
}

export interface QuoteLockDTO {
  id: string;
  quoteId: string;
  token: TokenSymbol;
  network: NetworkKey;
  brlCents: number;
  tokenAmountSmallest: string;
  tokenDecimals: number;
  tokenAmountFormatted: string;
  rateBrlPerToken: number;
  feeBps: number;
  feeUsdMicros: number;
  feeBrlCents: number;
  expiresAt: string;
  secondsRemaining: number;
}

export interface UserProfile {
  id: string;
  primaryAddress: string;
  displayLabel: string;
  tier: TierLevel;
  status: UserStatus;
  freezeReason: string | null;
  closingDay: number;
  promotionLockedUntil: string | null;
  createdAt: string;
  isSandbox: boolean;
}

export interface LimitUsageSummary {
  tier: TierLevel;
  sendLimits: {
    perOpBrlCents: number;
    h24BrlCents: number;
    d30BrlCents: number;
    used24hBrlCents: number;
    used30dBrlCents: number;
  };
  chargeLimits: {
    perOpBrlCents: number;
    h24BrlCents: number;
    d30BrlCents: number;
    used24hBrlCents: number;
    used30dBrlCents: number;
    dailyChargesCreated: number;
    dailyChargesCap: number;
    dailyLinksCreated: number;
    dailyLinksCap: number;
  };
  pendingFeeBrlCents: number;
  pendingFeeCapBrlCents: number;
  hasOverdueInvoice: boolean;
  canSendOrCreateCharge: boolean;
  blockReason: string | null;
}

/**
 * Formata centavos em R$ 1.234,56 (pt-BR) usando aritmética inteira.
 */
export function formatBrlFromCents(cents: number): string {
  const value = cents / 100;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Formata micro-USD (1 USD = 1_000_000 micros) em US$ 0,00.
 */
export function formatUsdFromMicros(micros: number): string {
  const value = micros / 1_000_000;
  return `US$ ${value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })}`;
}

/**
 * Formata unidades mínimas de token (string bigint) para string decimal legível sem usar float.
 */
export function formatTokenUnits(smallestStr: string, decimals: number, maxFraction = 6): string {
  const negative = smallestStr.startsWith('-');
  const raw = negative ? smallestStr.slice(1) : smallestStr;
  const padded = raw.padStart(decimals + 1, '0');
  const intPart = padded.slice(0, padded.length - decimals);
  const fracPart = padded.slice(padded.length - decimals, padded.length - decimals + maxFraction);
  const trimmedFrac = fracPart.replace(/0+$/, '');
  const intFormatted = Number(intPart).toLocaleString('pt-BR');
  return `${negative ? '-' : ''}${intFormatted}${trimmedFrac ? ',' + trimmedFrac : ''}`;
}

/**
 * Converte string decimal de token (ex: "100.50" ou "100,50") para unidades inteiras mínimas (string).
 */
export function parseTokenInputToSmallest(input: string, decimals: number): string | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const [intStr, fracStr = ''] = normalized.split('.');
  if (fracStr.length > decimals) {
    // Trunca com segurança na precisão do token
    const truncated = fracStr.slice(0, decimals);
    return (BigInt(intStr) * 10n ** BigInt(decimals) + BigInt(truncated.padEnd(decimals, '0'))).toString();
  }
  return (BigInt(intStr) * 10n ** BigInt(decimals) + BigInt(fracStr.padEnd(decimals, '0'))).toString();
}

export function shortenAddress(addr: string): string {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function shortenAddressCompact(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function normalizeTransferStatus(status: unknown): TransferStatus {
  if (status === 'confirmada' || status === 'confirmado') return 'confirmada';
  if (status === 'falhou') return 'falhou';
  return 'pendente';
}
