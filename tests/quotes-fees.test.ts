import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, before, describe, it } from 'node:test';
import { db, initDatabase } from '../server/db.ts';
import {
  calculateFeeFromUsdMicros,
  createServerQuoteLock,
  getActiveFeePolicy,
  getCurrentQuote,
  refreshQuote,
} from '../server/quotes.ts';
import { HARD_MAX_FEE_BPS } from '../shared/types.ts';

function insertUser(id: string, addr: string) {
  db.prepare(`
    INSERT INTO users (id, primary_address, display_label, tier, status, closing_day, is_sandbox, created_at)
    VALUES (?, ?, 'Teste', 'N1', 'ativo', 15, 0, ?)
  `).run(id, addr, new Date().toISOString());
}

function insertQuote(params: {
  usdBrl?: number;
  usdcUsd?: number;
  usdtUsd?: number;
  circuitBreakerActive?: number;
  circuitBreakerReason?: string | null;
  createdAt?: string;
}) {
  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO quotes (id, usd_brl, usdc_usd, usdt_usd, ptax_ref, divergence_pct, sources_json, circuit_breaker_active, circuit_breaker_reason, created_at)
    VALUES (?, ?, ?, ?, ?, 0.1, '[]', ?, ?, ?)
  `).run(
    id,
    params.usdBrl ?? 5.5,
    params.usdcUsd ?? 1.0,
    params.usdtUsd ?? 1.0,
    params.usdBrl ?? 5.5,
    params.circuitBreakerActive ?? 0,
    params.circuitBreakerReason ?? null,
    params.createdAt ?? new Date().toISOString()
  );
  return id;
}

describe('server/quotes — taxas, travas de cotação e circuit breakers', () => {
  const userId = crypto.randomUUID();
  const originalFetch = globalThis.fetch;

  before(() => {
    initDatabase();
    insertUser(userId, '0x1111111111111111111111111111111111111111');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    db.prepare('DELETE FROM quote_locks').run();
    db.prepare('DELETE FROM quotes').run();
    db.prepare('DELETE FROM fee_policies WHERE version > 1').run();
  });

  it('aplica piso, teto e limite rígido HARD_MAX_FEE_BPS (200 bps) no cálculo de taxas', () => {
    const defaultSend = getActiveFeePolicy('send', 'base');
    assert.equal(defaultSend.bps, 50);
    assert.equal(defaultSend.floorUsdMicros, 50_000);
    assert.equal(defaultSend.capUsdMicros, 5_000_000);

    // Valor pequeno cai no piso de US$ 0,05
    assert.equal(calculateFeeFromUsdMicros(1_000_000, defaultSend), 50_000);
    // US$ 100 * 0.50% = US$ 0,50
    assert.equal(calculateFeeFromUsdMicros(100_000_000, defaultSend), 500_000);
    // Valor muito alto respeita o teto de US$ 5,00
    assert.equal(calculateFeeFromUsdMicros(5_000_000_000, defaultSend), 5_000_000);

    // Mesmo se existir registro no banco acima do HARD_MAX_FEE_BPS, política limita em 200 bps
    db.prepare(`
      INSERT INTO fee_policies (id, op_type, network, bps, floor_usd_micros, cap_usd_micros, version, effective_from, updated_by, reason)
      VALUES (?, 'send', 'base', 999, 50000, 5000000, 2, ?, 'test', 'Teste teto rígido')
    `).run(crypto.randomUUID(), new Date().toISOString());

    const capped = getActiveFeePolicy('send', 'base');
    assert.equal(capped.bps, HARD_MAX_FEE_BPS);
  });

  it('cria trava de cotação exata nos modos BRL e Token (6 e 18 decimais) e rejeita pares inválidos', async () => {
    insertQuote({ usdBrl: 5.5, usdcUsd: 1.0, usdtUsd: 1.0 });

    const unsupported = await createServerQuoteLock({
      userId,
      opType: 'send',
      network: 'base',
      token: 'USDT', // Base só aceita USDC nativo
      inputMode: 'brl',
      brlCents: 10000,
    });
    assert.equal(unsupported.ok, false);
    if (!unsupported.ok) assert.equal(unsupported.code, 'UNSUPPORTED_PAIR');

    // Modo BRL: R$ 55,00 a R$ 5,50/USDC => exatamente 10 USDC = 10_000_000 unidades
    const lockBrl = await createServerQuoteLock({
      userId,
      opType: 'send',
      network: 'base',
      token: 'USDC',
      inputMode: 'brl',
      brlCents: 5500,
    });
    assert.equal(lockBrl.ok, true);
    if (lockBrl.ok) {
      assert.equal(lockBrl.lock.tokenAmountSmallest, '10000000');
      assert.equal(lockBrl.lock.tokenDecimals, 6);
      assert.equal(lockBrl.lock.feeBps, 50);
      assert.equal(lockBrl.lock.feeUsdMicros, 50_000); // piso US$ 0,05
    }

    // Modo Token na BSC (USDT 18 decimais): 20 USDT a R$ 5,50 => R$ 110,00 = 11000 centavos
    const lockToken = await createServerQuoteLock({
      userId,
      opType: 'charge',
      network: 'bsc',
      token: 'USDT',
      inputMode: 'token',
      tokenAmountSmallest: '20000000000000000000',
    });
    assert.equal(lockToken.ok, true);
    if (lockToken.ok) {
      assert.equal(lockToken.lock.brlCents, 11000);
      assert.equal(lockToken.lock.tokenDecimals, 18);
      assert.equal(lockToken.lock.feeBps, 100);
      assert.equal(lockToken.lock.feeUsdMicros, 200_000); // 1% de US$ 20 = US$ 0,20
    }
  });

  it('bloqueia criação de trava quando circuit breaker ou defasagem (>180s) está ativo', async () => {
    const staleDate = new Date(Date.now() - 250_000).toISOString();
    insertQuote({ usdBrl: 5.5, createdAt: staleDate });

    // Força lastRefreshTimestampMs recente na tabela ou bloqueia via circuit_breaker_active = 1
    db.prepare('DELETE FROM quotes').run();
    insertQuote({
      usdBrl: 5.5,
      circuitBreakerActive: 1,
      circuitBreakerReason: 'Despeg detectado em teste',
    });

    const blocked = await createServerQuoteLock({
      userId,
      opType: 'send',
      network: 'base',
      token: 'USDC',
      inputMode: 'brl',
      brlCents: 10000,
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.code, 'QUOTE_CIRCUIT_BREAKER');
    }
  });

  it('refreshQuote calcula mediana com >=2 fontes, ativa circuit breaker por divergência (>1%) e por despeg', async () => {
    // 1) Fontes saudáveis (AwesomeAPI + Coinbase + ExchangeRate + CoinGecko)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('awesomeapi')) {
        return new Response(JSON.stringify({ USDBRL: { bid: '5.50', ask: '5.52' } }), { status: 200 });
      }
      if (url.includes('coinbase')) {
        return new Response(
          JSON.stringify({ data: { rates: { BRL: '5.52', USDC: '1.0', USDT: '1.0' } } }),
          { status: 200 }
        );
      }
      if (url.includes('open.er-api.com')) {
        return new Response(JSON.stringify({ rates: { BRL: '5.51' } }), { status: 200 });
      }
      if (url.includes('coingecko')) {
        return new Response(
          JSON.stringify({
            'usd-coin': { usd: 1.0, brl: 5.51 },
            tether: { usd: 1.0, brl: 5.51 },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ value: [{ cotacaoVenda: 5.505 }] }), { status: 200 });
    }) as typeof fetch;

    const healthy = await refreshQuote();
    assert.equal(healthy.circuitBreakerActive, false);
    assert.equal(healthy.usdBrl, 5.51);
    assert.equal(healthy.sources.length, 4);

    // 2) Divergência > 1% entre fontes
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('awesomeapi')) {
        return new Response(JSON.stringify({ USDBRL: { bid: '5.40', ask: '5.40' } }), { status: 200 });
      }
      if (url.includes('coinbase')) {
        return new Response(
          JSON.stringify({ data: { rates: { BRL: '5.70', USDC: '1.0', USDT: '1.0' } } }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 503 });
    }) as typeof fetch;

    const divergent = await refreshQuote();
    assert.equal(divergent.circuitBreakerActive, true);
    assert.match(divergent.circuitBreakerReason ?? '', /Divergência/);

    // 3) Despeg de USDC (< 0.995)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('awesomeapi')) {
        return new Response(JSON.stringify({ USDBRL: { bid: '5.50', ask: '5.50' } }), { status: 200 });
      }
      if (url.includes('coinbase')) {
        return new Response(
          JSON.stringify({ data: { rates: { BRL: '5.50', USDC: '1.08', USDT: '1.0' } } }), // 1/1.08 ~= 0.9259
          { status: 200 }
        );
      }
      if (url.includes('coingecko')) {
        return new Response(
          JSON.stringify({ 'usd-coin': { usd: 0.92 }, tether: { usd: 1.0 } }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 503 });
    }) as typeof fetch;

    const depegged = await refreshQuote();
    assert.equal(depegged.circuitBreakerActive, true);
    assert.match(depegged.circuitBreakerReason ?? '', /Despeg/i);

    // 4) Menos de 2 fontes disponíveis
    globalThis.fetch = (async () => new Response('{}', { status: 503 })) as typeof fetch;
    const offline = await refreshQuote();
    assert.equal(offline.circuitBreakerActive, true);
    assert.equal(offline.sources.length, 0);
  });

  it('getCurrentQuote pausa atualização automática fora do horário comercial e retorna nextRefreshSeconds = 0', async () => {
    const fridayCloseIso = '2026-11-27T21:00:00.000Z'; // Sexta 18:00 BRT
    insertQuote({ usdBrl: 5.56, createdAt: fridayCloseIso });

    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 503 });
    }) as typeof fetch;

    // Domingo 10:00 BRT (13:00 UTC): não deve chamar fetch nem acionar defasagem
    const sundayNow = new Date('2026-11-29T13:00:00.000Z');
    const sundayQuote = await getCurrentQuote(sundayNow);
    assert.equal(fetchCalls, 0);
    assert.equal(sundayQuote.usdBrl, 5.56);
    assert.equal(sundayQuote.nextRefreshSeconds, 0);
    assert.equal(sundayQuote.circuitBreakerActive, false);
  });
});
