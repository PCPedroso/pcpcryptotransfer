import crypto from 'node:crypto';
import { getNetworkConfig, getTokenConfig, type NetworkKey, type TokenSymbol } from '../shared/networks.ts';
import {
  HARD_MAX_FEE_BPS,
  PEG_MAX_USD,
  PEG_MIN_USD,
  QUOTE_LOCK_SECONDS,
  QUOTE_MAX_DIVERGENCE_PCT,
  QUOTE_REFRESH_SECONDS,
  QUOTE_STALE_SECONDS,
  type QuoteLockDTO,
  type QuoteSnapshot,
  type QuoteSourceReading,
  formatTokenUnits,
} from '../shared/types.ts';
import { getFxMarketStatus } from '../shared/marketHours.ts';
import { db } from './db.ts';

let lastRefreshTimestampMs = 0;

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAwesomeApi(): Promise<QuoteSourceReading | null> {
  try {
    const res = await fetchWithTimeout('https://economia.awesomeapi.com.br/json/last/USD-BRL');
    if (!res.ok) return null;
    const data = (await res.json()) as { USDBRL?: { bid?: string; ask?: string } };
    const bid = Number(data.USDBRL?.bid);
    const ask = Number(data.USDBRL?.ask);
    if (!Number.isFinite(bid) || bid <= 0) return null;
    const mid = Number.isFinite(ask) && ask > 0 ? (bid + ask) / 2 : bid;
    return {
      source: 'AwesomeAPI (USD/BRL)',
      usdBrl: Number(mid.toFixed(4)),
      usdcUsd: 1.0,
      usdtUsd: 1.0,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function fetchCoinbaseSpot(): Promise<QuoteSourceReading | null> {
  try {
    const res = await fetchWithTimeout('https://api.coinbase.com/v2/exchange-rates?currency=USD');
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: { rates?: Record<string, string> };
    };
    const brl = Number(data.data?.rates?.BRL);
    const usdc = Number(data.data?.rates?.USDC ?? '1');
    const usdt = Number(data.data?.rates?.USDT ?? '1');
    if (!Number.isFinite(brl) || brl <= 0) return null;
    return {
      source: 'Coinbase Spot',
      usdBrl: Number(brl.toFixed(4)),
      usdcUsd: Number((usdc > 0 ? 1 / usdc : 1.0).toFixed(5)),
      usdtUsd: Number((usdt > 0 ? 1 / usdt : 1.0).toFixed(5)),
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function fetchOpenExchangeRates(): Promise<QuoteSourceReading | null> {
  try {
    const res = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD');
    if (!res.ok) return null;
    const data = (await res.json()) as { rates?: Record<string, number> };
    const brl = Number(data.rates?.BRL);
    if (!Number.isFinite(brl) || brl <= 0) return null;
    return {
      source: 'ExchangeRate-API (USD/BRL)',
      usdBrl: Number(brl.toFixed(4)),
      usdcUsd: 1.0,
      usdtUsd: 1.0,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function fetchCoinGeckoStablePeg(usdBrlEstimate: number | null): Promise<QuoteSourceReading | null> {
  try {
    const res = await fetchWithTimeout(
      'https://api.coingecko.com/api/v3/simple/price?ids=usd-coin,tether&vs_currencies=usd,brl'
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      'usd-coin'?: { usd?: number; brl?: number };
      tether?: { usd?: number; brl?: number };
    };
    const usdcUsd = Number(data['usd-coin']?.usd);
    const usdtUsd = Number(data.tether?.usd);
    const usdcBrl = Number(data['usd-coin']?.brl);
    const usdBrl = Number.isFinite(usdcBrl) && usdcBrl > 0 ? usdcBrl : usdBrlEstimate;
    if (!usdBrl || !Number.isFinite(usdcUsd) || !Number.isFinite(usdtUsd)) return null;
    return {
      source: 'CoinGecko (USDC & USDT)',
      usdBrl: Number(usdBrl.toFixed(4)),
      usdcUsd: Number(usdcUsd.toFixed(5)),
      usdtUsd: Number(usdtUsd.toFixed(5)),
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function fetchBcbPtax(): Promise<number | null> {
  try {
    // Tenta últimos 5 dias para cobrir finais de semana/feriados
    for (let offset = 0; offset < 5; offset++) {
      const d = new Date(Date.now() - offset * 86400_000);
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const yyyy = d.getUTCFullYear();
      const dateStr = `${mm}-${dd}-${yyyy}`;
      const url = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='${dateStr}'&$top=1&$format=json`;
      const res = await fetchWithTimeout(url, 3000);
      if (!res.ok) continue;
      const json = (await res.json()) as { value?: Array<{ cotacaoVenda?: number }> };
      const val = json.value?.[0]?.cotacaoVenda;
      if (typeof val === 'number' && val > 0) {
        return Number(val.toFixed(4));
      }
    }
    return null;
  } catch {
    return null;
  }
}

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export async function refreshQuote(): Promise<QuoteSnapshot> {
  const [awesome, coinbase, openEr, ptax] = await Promise.all([
    fetchAwesomeApi(),
    fetchCoinbaseSpot(),
    fetchOpenExchangeRates(),
    fetchBcbPtax(),
  ]);

  const initialRates = [awesome?.usdBrl, coinbase?.usdBrl, openEr?.usdBrl].filter(
    (v): v is number => typeof v === 'number' && v > 0
  );
  const estimate = initialRates.length > 0 ? median(initialRates) : null;
  const coingecko = await fetchCoinGeckoStablePeg(estimate);

  const sources = [awesome, coinbase, openEr, coingecko].filter(
    (s): s is QuoteSourceReading => s !== null
  );

  const now = new Date().toISOString();
  lastRefreshTimestampMs = Date.now();

  if (sources.length < 2) {
    // Circuit breaker: menos de 2 fontes independentes
    const lastValid = db
      .prepare('SELECT * FROM quotes ORDER BY created_at DESC LIMIT 1')
      .get() as
      | {
          id: string;
          usd_brl: number;
          usdc_usd: number;
          usdt_usd: number;
          ptax_ref: number | null;
          divergence_pct: number;
          sources_json: string;
          created_at: string;
        }
      | undefined;

    const fallbackRate = sources[0]?.usdBrl ?? lastValid?.usd_brl ?? 5.75;
    const reason =
      sources.length === 0
        ? 'Fontes externas de cotação indisponíveis no momento (circuit breaker acionado).'
        : 'Apenas 1 fonte de cotação respondeu; mínimo exigido são 2 fontes independentes.';

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO quotes (id, usd_brl, usdc_usd, usdt_usd, ptax_ref, divergence_pct, sources_json, circuit_breaker_active, circuit_breaker_reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, fallbackRate, 1.0, 1.0, ptax, 0, JSON.stringify(sources), reason, now);

    return {
      id,
      usdBrl: fallbackRate,
      usdcBrl: fallbackRate,
      usdtBrl: fallbackRate,
      usdcUsd: 1.0,
      usdtUsd: 1.0,
      ptaxRef: ptax,
      divergencePct: 0,
      sources,
      circuitBreakerActive: true,
      circuitBreakerReason: reason,
      createdAt: now,
      nextRefreshSeconds: QUOTE_REFRESH_SECONDS,
      staleAfterSeconds: QUOTE_STALE_SECONDS,
    };
  }

  const usdBrlValues = sources.map((s) => s.usdBrl);
  const medUsdBrl = Number(median(usdBrlValues).toFixed(4));
  const minUsdBrl = Math.min(...usdBrlValues);
  const maxUsdBrl = Math.max(...usdBrlValues);
  const divergencePct = Number((((maxUsdBrl - minUsdBrl) / medUsdBrl) * 100).toFixed(3));

  const usdcUsd = Number(median(sources.map((s) => s.usdcUsd)).toFixed(5));
  const usdtUsd = Number(median(sources.map((s) => s.usdtUsd)).toFixed(5));

  let circuitBreakerActive = false;
  let circuitBreakerReason: string | null = null;

  if (divergencePct > QUOTE_MAX_DIVERGENCE_PCT) {
    circuitBreakerActive = true;
    circuitBreakerReason = `Divergência entre fontes (${divergencePct.toFixed(2)}%) acima do limite de ${QUOTE_MAX_DIVERGENCE_PCT}%. Novos envios e cobranças pausados.`;
  } else if (usdcUsd < PEG_MIN_USD || usdcUsd > PEG_MAX_USD) {
    circuitBreakerActive = true;
    circuitBreakerReason = `Despeg detectado em USDC (${usdcUsd.toFixed(4)} USD fora da faixa ${PEG_MIN_USD}–${PEG_MAX_USD}).`;
  } else if (usdtUsd < PEG_MIN_USD || usdtUsd > PEG_MAX_USD) {
    circuitBreakerActive = true;
    circuitBreakerReason = `Despeg detectado em USDT (${usdtUsd.toFixed(4)} USD fora da faixa ${PEG_MIN_USD}–${PEG_MAX_USD}).`;
  }

  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO quotes (id, usd_brl, usdc_usd, usdt_usd, ptax_ref, divergence_pct, sources_json, circuit_breaker_active, circuit_breaker_reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    medUsdBrl,
    usdcUsd,
    usdtUsd,
    ptax,
    divergencePct,
    JSON.stringify(sources),
    circuitBreakerActive ? 1 : 0,
    circuitBreakerReason,
    now
  );

  return {
    id,
    usdBrl: medUsdBrl,
    usdcBrl: Number((medUsdBrl * usdcUsd).toFixed(4)),
    usdtBrl: Number((medUsdBrl * usdtUsd).toFixed(4)),
    usdcUsd,
    usdtUsd,
    ptaxRef: ptax,
    divergencePct,
    sources,
    circuitBreakerActive,
    circuitBreakerReason,
    createdAt: now,
    nextRefreshSeconds: QUOTE_REFRESH_SECONDS,
    staleAfterSeconds: QUOTE_STALE_SECONDS,
  };
}

export async function getCurrentQuote(now: Date = new Date()): Promise<QuoteSnapshot> {
  const row = db
    .prepare('SELECT * FROM quotes ORDER BY created_at DESC LIMIT 1')
    .get() as
    | {
        id: string;
        usd_brl: number;
        usdc_usd: number;
        usdt_usd: number;
        ptax_ref: number | null;
        divergence_pct: number;
        sources_json: string;
        circuit_breaker_active: number;
        circuit_breaker_reason: string | null;
        created_at: string;
      }
    | undefined;

  if (!row) {
    return refreshQuote();
  }

  const market = getFxMarketStatus(now);
  const ageSec = Math.floor((now.getTime() - new Date(row.created_at).getTime()) / 1000);
  if (market.isOpen && ageSec >= QUOTE_REFRESH_SECONDS && now.getTime() - lastRefreshTimestampMs > 15_000) {
    return refreshQuote();
  }

  const isStale = market.isOpen && ageSec > QUOTE_STALE_SECONDS;
  const sources = JSON.parse(row.sources_json) as QuoteSourceReading[];
  const circuitBreakerActive = Boolean(row.circuit_breaker_active) || isStale;
  const circuitBreakerReason = isStale
    ? `Cotação defasada há ${ageSec}s (máximo permitido: ${QUOTE_STALE_SECONDS}s). Aguardando atualização.`
    : row.circuit_breaker_reason;

  return {
    id: row.id,
    usdBrl: row.usd_brl,
    usdcBrl: Number((row.usd_brl * row.usdc_usd).toFixed(4)),
    usdtBrl: Number((row.usd_brl * row.usdt_usd).toFixed(4)),
    usdcUsd: row.usdc_usd,
    usdtUsd: row.usdt_usd,
    ptaxRef: row.ptax_ref,
    divergencePct: row.divergence_pct,
    sources,
    circuitBreakerActive,
    circuitBreakerReason,
    createdAt: row.created_at,
    nextRefreshSeconds: market.isOpen ? Math.max(1, QUOTE_REFRESH_SECONDS - ageSec) : 0,
    staleAfterSeconds: QUOTE_STALE_SECONDS,
  };
}

export function getActiveFeePolicy(opType: 'send' | 'charge', network: string): {
  bps: number;
  floorUsdMicros: number;
  capUsdMicros: number;
} {
  const specific = db
    .prepare(
      'SELECT bps, floor_usd_micros, cap_usd_micros FROM fee_policies WHERE op_type = ? AND network = ? ORDER BY version DESC LIMIT 1'
    )
    .get(opType, network) as
    | { bps: number; floor_usd_micros: number; cap_usd_micros: number }
    | undefined;

  const fallback =
    specific ??
    (db
      .prepare(
        'SELECT bps, floor_usd_micros, cap_usd_micros FROM fee_policies WHERE op_type = ? AND network = ? ORDER BY version DESC LIMIT 1'
      )
      .get(opType, '*') as
      | { bps: number; floor_usd_micros: number; cap_usd_micros: number }
      | undefined);

  const bps = Math.min(fallback?.bps ?? (opType === 'send' ? 50 : 100), HARD_MAX_FEE_BPS);
  return {
    bps,
    floorUsdMicros: fallback?.floor_usd_micros ?? 50_000,
    capUsdMicros: fallback?.cap_usd_micros ?? (opType === 'send' ? 5_000_000 : 10_000_000),
  };
}

export function calculateFeeFromUsdMicros(
  amountUsdMicros: number,
  policy: { bps: number; floorUsdMicros: number; capUsdMicros: number }
): number {
  const raw = Math.round((amountUsdMicros * policy.bps) / 10_000);
  return Math.max(policy.floorUsdMicros, Math.min(policy.capUsdMicros, raw));
}

export async function createServerQuoteLock(params: {
  userId: string;
  opType: 'send' | 'charge';
  network: NetworkKey;
  token: TokenSymbol;
  inputMode: 'brl' | 'token';
  brlCents?: number;
  tokenAmountSmallest?: string;
}): Promise<{ ok: true; lock: QuoteLockDTO } | { ok: false; code: string; message: string }> {
  const net = getNetworkConfig(params.network);
  const tok = getTokenConfig(params.network, params.token);
  if (!net || !tok) {
    return {
      ok: false,
      code: 'UNSUPPORTED_PAIR',
      message: 'Par rede/token não habilitado na configuração oficial.',
    };
  }

  const quote = await getCurrentQuote();
  if (quote.circuitBreakerActive) {
    return {
      ok: false,
      code: 'QUOTE_CIRCUIT_BREAKER',
      message: quote.circuitBreakerReason ?? 'Cotação temporariamente pausada por segurança.',
    };
  }

  const rateBrlPerToken = params.token === 'USDC' ? quote.usdcBrl : quote.usdtBrl;
  const tokenPegUsd = params.token === 'USDC' ? quote.usdcUsd : quote.usdtUsd;

  let brlCents: number;
  let tokenAmountSmallestBig: bigint;

  const scale = 10n ** BigInt(tok.decimals);
  // Taxa em centavos por 1 token inteira escalada em 10^6 para aritmética inteira precisa
  const rateCentsScaled = BigInt(Math.round(rateBrlPerToken * 100 * 1_000_000));

  if (params.inputMode === 'brl') {
    if (!params.brlCents || params.brlCents <= 0) {
      return { ok: false, code: 'INVALID_AMOUNT', message: 'Valor em R$ deve ser positivo.' };
    }
    brlCents = Math.round(params.brlCents);
    // tokenSmallest = (brlCents * scale * 1_000_000) / rateCentsScaled (arredondamento meio para cima)
    const numerator = BigInt(brlCents) * scale * 1_000_000n;
    tokenAmountSmallestBig = (numerator + rateCentsScaled / 2n) / rateCentsScaled;
  } else {
    if (!params.tokenAmountSmallest) {
      return { ok: false, code: 'INVALID_AMOUNT', message: 'Quantidade do token é obrigatória.' };
    }
    tokenAmountSmallestBig = BigInt(params.tokenAmountSmallest);
    if (tokenAmountSmallestBig <= 0n) {
      return { ok: false, code: 'INVALID_AMOUNT', message: 'Quantidade do token deve ser positiva.' };
    }
    const numerator = tokenAmountSmallestBig * rateCentsScaled;
    const denom = scale * 1_000_000n;
    brlCents = Number((numerator + denom / 2n) / denom);
  }

  if (tokenAmountSmallestBig <= 0n || brlCents <= 0) {
    return { ok: false, code: 'AMOUNT_TOO_SMALL', message: 'Valor abaixo da precisão mínima do token.' };
  }

  // Cálculo do equivalente em micro-USD para piso/teto da taxa
  const usdMicrosScaled =
    (tokenAmountSmallestBig * BigInt(Math.round(tokenPegUsd * 1_000_000))) / scale;
  const amountUsdMicros = Number(usdMicrosScaled);

  const policy = getActiveFeePolicy(params.opType, params.network);
  const feeUsdMicros = calculateFeeFromUsdMicros(amountUsdMicros, policy);
  const feeBrlCents = Math.max(1, Math.round((feeUsdMicros / 1_000_000) * quote.usdBrl * 100));

  const lockId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + QUOTE_LOCK_SECONDS * 1000).toISOString();

  db.prepare(`
    INSERT INTO quote_locks (
      id, user_id, quote_id, token, network, brl_cents, token_amount_smallest, token_decimals,
      rate_brl_per_token, fee_bps, fee_usd_micros, fee_brl_cents, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    lockId,
    params.userId,
    quote.id,
    params.token,
    params.network,
    brlCents,
    tokenAmountSmallestBig.toString(),
    tok.decimals,
    rateBrlPerToken,
    policy.bps,
    feeUsdMicros,
    feeBrlCents,
    expiresAt,
    now.toISOString()
  );

  return {
    ok: true,
    lock: {
      id: lockId,
      quoteId: quote.id,
      token: params.token,
      network: params.network,
      brlCents,
      tokenAmountSmallest: tokenAmountSmallestBig.toString(),
      tokenDecimals: tok.decimals,
      tokenAmountFormatted: formatTokenUnits(tokenAmountSmallestBig.toString(), tok.decimals),
      rateBrlPerToken,
      feeBps: policy.bps,
      feeUsdMicros,
      feeBrlCents,
      expiresAt,
      secondsRemaining: QUOTE_LOCK_SECONDS,
    },
  };
}

let quoteInterval: ReturnType<typeof setInterval> | null = null;
export function startQuoteScheduler(): void {
  if (quoteInterval) return;

  const hasQuote = Boolean(db.prepare('SELECT 1 FROM quotes LIMIT 1').get());
  if (!hasQuote || getFxMarketStatus().isOpen) {
    void refreshQuote();
  }

  quoteInterval = setInterval(() => {
    if (getFxMarketStatus().isOpen) {
      void refreshQuote();
    }
  }, QUOTE_REFRESH_SECONDS * 1000);
}
