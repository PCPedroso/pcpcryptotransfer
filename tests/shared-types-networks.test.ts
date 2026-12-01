import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAINNET_NETWORKS,
  NETWORKS,
  NETWORK_LIST,
  TESTNET_NETWORKS,
  getExplorerTxUrl,
  getNetworkConfig,
  getTokenConfig,
} from '../shared/networks.ts';
import {
  HARD_MAX_FEE_BPS,
  TIER_CYCLE_META,
  formatBrlFromCents,
  formatTokenUnits,
  formatUsdFromMicros,
  normalizeTransferStatus,
  parseTokenInputToSmallest,
  shortenAddress,
  shortenAddressCompact,
} from '../shared/types.ts';

describe('shared/types — formatação e aritmética de precisão', () => {
  it('converte entrada decimal de token para unidades mínimas sem perda de precisão (6 e 18 decimais)', () => {
    assert.equal(parseTokenInputToSmallest('100', 6), '100000000');
    assert.equal(parseTokenInputToSmallest('100,50', 6), '100500000');
    assert.equal(parseTokenInputToSmallest('1.23456789', 6), '1234567'); // trunca no 6º decimal
    assert.equal(parseTokenInputToSmallest(' 0,000001 ', 6), '1');
    assert.equal(parseTokenInputToSmallest('2.5', 18), '2500000000000000000');
    assert.equal(parseTokenInputToSmallest('0.000000000000000001', 18), '1');
  });

  it('rejeita entradas de token inválidas retornando null', () => {
    assert.equal(parseTokenInputToSmallest('', 6), null);
    assert.equal(parseTokenInputToSmallest('-10', 6), null);
    assert.equal(parseTokenInputToSmallest('10.2.3', 6), null);
    assert.equal(parseTokenInputToSmallest('abc', 6), null);
  });

  it('formata unidades mínimas de token preservando casas decimais significativas e valores altos', () => {
    assert.equal(formatTokenUnits('100500000', 6), '100,5');
    assert.equal(formatTokenUnits('1000000', 6), '1');
    assert.equal(formatTokenUnits('0', 6), '0');
    assert.equal(formatTokenUnits('-2500000', 6), '-2,5');
    assert.equal(formatTokenUnits('2500000000000000000', 18), '2,5');
  });

  it('formata centavos BRL, micro-USD e abrevia endereços EVM corretamente', () => {
    const brl = formatBrlFromCents(123456);
    assert.match(brl, /1\.234,56/);
    assert.ok(brl.includes('R$'));

    const usd = formatUsdFromMicros(1_250_000);
    assert.equal(usd, 'US$ 1,25');

    assert.equal(shortenAddress('0x114917FfEd1f744F45e3040060A5E8BC5471513c'), '0x1149…513c');
    assert.equal(shortenAddress('0x1234'), '0x1234');
    assert.equal(shortenAddressCompact('0x114917FfEd1f744F45e3040060A5E8BC5471513c'), '0x11...513c');
    assert.equal(shortenAddressCompact('0x1234'), '0x1234');
  });

  it('mantém constantes e metadados de níveis consistentes', () => {
    assert.equal(HARD_MAX_FEE_BPS, 200);
    assert.ok(TIER_CYCLE_META.N0.pendingFeeCapBrlCents < TIER_CYCLE_META.N1.pendingFeeCapBrlCents);
    assert.ok(TIER_CYCLE_META.N1.pendingFeeCapBrlCents < TIER_CYCLE_META.N2.pendingFeeCapBrlCents);
    assert.equal(TIER_CYCLE_META.N0.dailyChargesLimit, 3);
    assert.equal(TIER_CYCLE_META.N0.dailyLinksLimit, 2);
    assert.equal(normalizeTransferStatus('confirmada'), 'confirmada');
    assert.equal(normalizeTransferStatus('confirmado'), 'confirmada');
    assert.equal(normalizeTransferStatus('falhou'), 'falhou');
    assert.equal(normalizeTransferStatus('pendente'), 'pendente');
    assert.equal(normalizeTransferStatus('desconhecido'), 'pendente');
  });
});

describe('shared/networks — catálogo oficial de redes e tokens', () => {
  it('separa corretamente redes mainnet e testnet sem duplicidade de chainId', () => {
    assert.equal(MAINNET_NETWORKS.length, 4);
    assert.ok(TESTNET_NETWORKS.length >= 4);
    assert.equal(MAINNET_NETWORKS.length + TESTNET_NETWORKS.length, NETWORK_LIST.length);
    assert.equal(getNetworkConfig('bsc'), undefined);

    const chainIds = NETWORK_LIST.map((n) => n.chainId);
    assert.equal(new Set(chainIds).size, chainIds.length);
  });

  it('garante apenas emissores nativos oficiais (Base sem USDT ponteado; Polygon, Arbitrum e Optimism com USDC/USDT 6 decimais)', () => {
    assert.equal(getTokenConfig('base', 'USDC')?.decimals, 6);
    assert.equal(getTokenConfig('base', 'USDT'), undefined);
    assert.equal(getTokenConfig('polygon', 'USDC')?.isNativeIssuer, true);
    assert.equal(getTokenConfig('polygon', 'USDT')?.isNativeIssuer, true);
    assert.equal(getTokenConfig('polygon', 'USDT')?.decimals, 6);
    assert.equal(getTokenConfig('arbitrum', 'USDT')?.decimals, 6);
    assert.equal(getTokenConfig('optimism', 'USDT')?.decimals, 6);
  });

  it('consulta configuração de rede e gera URL de explorer corretamente', () => {
    assert.equal(getNetworkConfig('base-sepolia')?.chainId, 84532);
    assert.equal(getNetworkConfig('rede-inexistente'), undefined);
    assert.equal(
      getExplorerTxUrl('base', '0xabc123'),
      `${NETWORKS.base.explorerUrl}/tx/0xabc123`
    );
    assert.equal(getExplorerTxUrl('desconhecida', '0xabc123'), '#');
  });
});
