export type TokenSymbol = 'USDC' | 'USDT';

export type NetworkKey =
  | 'base'
  | 'polygon'
  | 'arbitrum'
  | 'optimism'
  | 'bsc'
  | 'base-sepolia'
  | 'polygon-amoy'
  | 'arbitrum-sepolia'
  | 'optimism-sepolia';

export interface TokenConfig {
  symbol: TokenSymbol;
  name: string;
  address: `0x${string}`;
  decimals: number;
  isNativeIssuer: boolean;
  officialDocSource: string;
}

export interface NetworkConfig {
  key: NetworkKey;
  chainId: number;
  name: string;
  shortName: string;
  isTestnet: boolean;
  nativeCurrencySymbol: string;
  explorerUrl: string;
  explorerTxPath: string;
  explorerAddressPath: string;
  rpcUrls: string[];
  requiredConfirmations: number;
  estimatedGasBrl: number;
  treasuryAddress: `0x${string}`;
  lastVerifiedAt: string;
  tokens: Partial<Record<TokenSymbol, TokenConfig>>;
}

/**
 * Configuração única de redes e tokens oficiais.
 * Endereços verificados na documentação oficial da Circle (USDC) e Tether (USDT / USDT0).
 * Tokens ponteados não são aceitos no MVP (ex.: USDC na BNB Chain ou USDT ponteado na Base).
 * Tesouraria configurada para multisig Safe por rede (substituir pelos endereços Safe finais antes de mainnet).
 */
export const NETWORKS: Record<NetworkKey, NetworkConfig> = {
  base: {
    key: 'base',
    chainId: 8453,
    name: 'Base',
    shortName: 'Base',
    isTestnet: false,
    nativeCurrencySymbol: 'ETH',
    explorerUrl: 'https://basescan.org',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com', 'https://base.drpc.org'],
    requiredConfirmations: 5,
    estimatedGasBrl: 0.08,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Nativo Circle)',
        address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
    },
  },
  polygon: {
    key: 'polygon',
    chainId: 137,
    name: 'Polygon PoS',
    shortName: 'Polygon',
    isTestnet: false,
    nativeCurrencySymbol: 'POL',
    explorerUrl: 'https://polygonscan.com',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org', 'https://1rpc.io/matic'],
    requiredConfirmations: 32,
    estimatedGasBrl: 0.05,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Nativo Circle)',
        address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
      USDT: {
        symbol: 'USDT',
        name: 'Tether USD (USDT0)',
        address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'usdt0.to / polygonscan.com',
      },
    },
  },
  arbitrum: {
    key: 'arbitrum',
    chainId: 42161,
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    isTestnet: false,
    nativeCurrencySymbol: 'ETH',
    explorerUrl: 'https://arbiscan.io',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'],
    requiredConfirmations: 10,
    estimatedGasBrl: 0.12,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Nativo Circle)',
        address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
      USDT: {
        symbol: 'USDT',
        name: 'Tether USD (USDT0)',
        address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'usdt0.to / arbiscan.io',
      },
    },
  },
  optimism: {
    key: 'optimism',
    chainId: 10,
    name: 'OP Mainnet',
    shortName: 'Optimism',
    isTestnet: false,
    nativeCurrencySymbol: 'ETH',
    explorerUrl: 'https://optimistic.etherscan.io',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://mainnet.optimism.io', 'https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org'],
    requiredConfirmations: 10,
    estimatedGasBrl: 0.1,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Nativo Circle)',
        address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
      USDT: {
        symbol: 'USDT',
        name: 'Tether USD (USDT0)',
        address: '0x01bFF41798a0BcF287b996046Ca68b395DbC1071',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'usdt0.to / optimistic.etherscan.io',
      },
    },
  },
  bsc: {
    key: 'bsc',
    chainId: 56,
    name: 'BNB Chain',
    shortName: 'BNB Chain',
    isTestnet: false,
    nativeCurrencySymbol: 'BNB',
    explorerUrl: 'https://bscscan.com',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com', 'https://bsc-dataseed1.defibit.io'],
    requiredConfirmations: 15,
    estimatedGasBrl: 0.18,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDT: {
        symbol: 'USDT',
        name: 'Tether USD (BEP-20, 18 decimais)',
        address: '0x55d398326f99059fF775485246999027B3197955',
        decimals: 18,
        isNativeIssuer: true,
        officialDocSource: 'tether.to / bscscan.com',
      },
    },
  },
  'base-sepolia': {
    key: 'base-sepolia',
    chainId: 84532,
    name: 'Base Sepolia (Testnet)',
    shortName: 'Base Sepolia',
    isTestnet: true,
    nativeCurrencySymbol: 'ETH',
    explorerUrl: 'https://sepolia.basescan.org',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://sepolia.base.org'],
    requiredConfirmations: 2,
    estimatedGasBrl: 0.01,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Testnet Circle)',
        address: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
    },
  },
  'polygon-amoy': {
    key: 'polygon-amoy',
    chainId: 80002,
    name: 'Polygon Amoy (Testnet)',
    shortName: 'Amoy',
    isTestnet: true,
    nativeCurrencySymbol: 'POL',
    explorerUrl: 'https://amoy.polygonscan.com',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://rpc-amoy.polygon.technology'],
    requiredConfirmations: 2,
    estimatedGasBrl: 0.01,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Testnet Circle)',
        address: '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
    },
  },
  'arbitrum-sepolia': {
    key: 'arbitrum-sepolia',
    chainId: 421614,
    name: 'Arbitrum Sepolia (Testnet)',
    shortName: 'Arb Sepolia',
    isTestnet: true,
    nativeCurrencySymbol: 'ETH',
    explorerUrl: 'https://sepolia.arbiscan.io',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://sepolia-rollup.arbitrum.io/rpc'],
    requiredConfirmations: 2,
    estimatedGasBrl: 0.01,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Testnet Circle)',
        address: '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
    },
  },
  'optimism-sepolia': {
    key: 'optimism-sepolia',
    chainId: 11155420,
    name: 'OP Sepolia (Testnet)',
    shortName: 'OP Sepolia',
    isTestnet: true,
    nativeCurrencySymbol: 'ETH',
    explorerUrl: 'https://sepolia-optimism.etherscan.io',
    explorerTxPath: '/tx/',
    explorerAddressPath: '/address/',
    rpcUrls: ['https://sepolia.optimism.io'],
    requiredConfirmations: 2,
    estimatedGasBrl: 0.01,
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    lastVerifiedAt: '2026-11-27',
    tokens: {
      USDC: {
        symbol: 'USDC',
        name: 'USD Coin (Testnet Circle)',
        address: '0x5fd84259d66Cd46123540766Be93DFE6D43130D7',
        decimals: 6,
        isNativeIssuer: true,
        officialDocSource: 'developers.circle.com/stablecoins/usdc-contract-addresses',
      },
    },
  },
};

export const NETWORK_LIST = Object.values(NETWORKS);
export const MAINNET_NETWORKS = NETWORK_LIST.filter((n) => !n.isTestnet);
export const TESTNET_NETWORKS = NETWORK_LIST.filter((n) => n.isTestnet);

export function getNetworkConfig(key: string): NetworkConfig | undefined {
  return (NETWORKS as Record<string, NetworkConfig | undefined>)[key];
}

export function getTokenConfig(networkKey: string, tokenSymbol: TokenSymbol): TokenConfig | undefined {
  const net = getNetworkConfig(networkKey);
  return net?.tokens[tokenSymbol];
}

export function getExplorerTxUrl(networkKey: string, txHash: string): string {
  const net = getNetworkConfig(networkKey);
  if (!net) return '#';
  return `${net.explorerUrl}${net.explorerTxPath}${txHash}`;
}
