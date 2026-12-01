import {
  createPublicClient,
  createWalletClient,
  custom,
  encodeFunctionData,
  getAddress,
  http,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  MAINNET_NETWORKS,
  getNetworkConfig,
  getTokenConfig,
  type NetworkKey,
  type TokenSymbol,
} from '../../shared/networks.ts';
import { formatTokenUnits } from '../../shared/types.ts';
import { apiRequest } from './api.ts';

export type InjectedWalletKind = 'metamask' | 'rabby' | 'coinbase' | 'other';
export type WalletProviderKind = InjectedWalletKind | 'google-embedded' | 'sandbox-a' | 'sandbox-b';

export interface EmbeddedActionRequest {
  kind: 'sign-typed' | 'transfer-erc20';
  title: string;
  description: string;
  networkKey?: NetworkKey;
  tokenSymbol?: TokenSymbol;
  to?: `0x${string}`;
  amountFormatted?: string;
  primaryType?: string;
}

let embeddedActionPrompter: ((request: EmbeddedActionRequest) => Promise<void>) | null = null;

export function setEmbeddedActionPrompter(
  prompter: ((request: EmbeddedActionRequest) => Promise<void>) | null
): void {
  embeddedActionPrompter = prompter;
}

export interface Eip1193Provider {
  isMetaMask?: boolean;
  isRabby?: boolean;
  isCoinbaseWallet?: boolean;
  isBraveWallet?: boolean;
  providers?: Eip1193Provider[];
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

export interface Eip6963ProviderDetail {
  info: {
    uuid: string;
    name: string;
    icon: string;
    rdns: string;
  };
  provider: Eip1193Provider;
}

export interface WalletCatalogItem {
  id: 'metamask' | 'rabby' | 'coinbase';
  label: string;
  downloadUrl: string;
}

export const OFFICIAL_WALLETS: WalletCatalogItem[] = [
  {
    id: 'metamask',
    label: 'MetaMask',
    downloadUrl: 'https://metamask.io/download/',
  },
  {
    id: 'rabby',
    label: 'Rabby Wallet',
    downloadUrl: 'https://rabby.io/',
  },
  {
    id: 'coinbase',
    label: 'Coinbase Wallet',
    downloadUrl: 'https://www.coinbase.com/wallet/downloads',
  },
];

export interface ConnectedWalletState {
  address: `0x${string}`;
  chainId: number;
  providerKind: WalletProviderKind;
  providerLabel: string;
  isSandbox: boolean;
  provider?: Eip1193Provider;
}

const ERC20_ABI = [
  {
    name: 'balanceOf',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    name: 'transfer',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

// Registro global EIP-6963
const eip6963Providers = new Map<string, Eip6963ProviderDetail>();
let eip6963Initialized = false;
const discoveryListeners = new Set<() => void>();

export function initWalletDiscovery(): void {
  if (typeof window === 'undefined' || eip6963Initialized) return;
  eip6963Initialized = true;

  const notify = () => {
    discoveryListeners.forEach((cb) => cb());
  };

  window.addEventListener('eip6963:announceProvider', ((event: CustomEvent<Eip6963ProviderDetail>) => {
    const detail = event.detail;
    if (detail?.info?.uuid && detail?.provider) {
      eip6963Providers.set(detail.info.uuid, detail);
      notify();
    }
  }) as EventListener);

  window.addEventListener('ethereum#initialized', notify);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

export function subscribeWalletDiscovery(callback: () => void): () => void {
  initWalletDiscovery();
  discoveryListeners.add(callback);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  return () => {
    discoveryListeners.delete(callback);
  };
}

export function getDetectedInjectedWallets(): Record<'metamask' | 'rabby' | 'coinbase' | 'other', Eip1193Provider | null> {
  initWalletDiscovery();

  const announced = Array.from(eip6963Providers.values());
  const legacyList: Eip1193Provider[] = [];
  if (typeof window !== 'undefined' && window.ethereum) {
    if (Array.isArray(window.ethereum.providers) && window.ethereum.providers.length > 0) {
      legacyList.push(...window.ethereum.providers);
    } else {
      legacyList.push(window.ethereum);
    }
  }

  const findByEip6963 = (rdnsList: string[], nameNeedle: string): Eip1193Provider | null => {
    const match = announced.find(
      (d) =>
        rdnsList.includes(d.info.rdns.toLowerCase()) ||
        d.info.name.toLowerCase().includes(nameNeedle)
    );
    return match?.provider ?? null;
  };

  const metamask =
    findByEip6963(['io.metamask', 'io.metamask.flask', 'io.metamask.mmi'], 'metamask') ??
    legacyList.find((p) => p.isMetaMask && !p.isRabby && !p.isBraveWallet && !p.isCoinbaseWallet) ??
    null;

  const rabby =
    findByEip6963(['io.rabby'], 'rabby') ??
    legacyList.find((p) => Boolean(p.isRabby)) ??
    null;

  const coinbase =
    findByEip6963(['com.coinbase.wallet'], 'coinbase') ??
    legacyList.find((p) => Boolean(p.isCoinbaseWallet)) ??
    null;

  const other =
    !metamask && !rabby && !coinbase
      ? (announced[0]?.provider ?? legacyList[0] ?? null)
      : null;

  return { metamask, rabby, coinbase, other };
}

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function getSandboxAccount(slot: 'a' | 'b') {
  const label = `lastro-testnet-preview-sandbox-account-${slot}-2026`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(label));
  const bytes = new Uint8Array(digest);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return privateKeyToAccount(`0x${hex}`);
}

export async function getSandboxAddresses(): Promise<{
  addressA: `0x${string}`;
  addressB: `0x${string}`;
}> {
  const [a, b] = await Promise.all([getSandboxAccount('a'), getSandboxAccount('b')]);
  return { addressA: a.address, addressB: b.address };
}

export async function checkSilentLinkedWalletAccount(
  kind: WalletProviderKind,
  expectedAddress: string
): Promise<{
  available: boolean;
  addressMatch: boolean;
  currentAddress: `0x${string}` | null;
}> {
  if (kind === 'google-embedded') {
    const validAddr = /^0x[a-fA-F0-9]{40}$/.test(expectedAddress)
      ? getAddress(expectedAddress)
      : null;
    return {
      available: true,
      addressMatch: Boolean(validAddr),
      currentAddress: validAddr,
    };
  }

  if (kind === 'sandbox-a' || kind === 'sandbox-b') {
    const acc = await getSandboxAccount(kind === 'sandbox-a' ? 'a' : 'b');
    return {
      available: true,
      addressMatch: acc.address.toLowerCase() === expectedAddress.toLowerCase(),
      currentAddress: acc.address,
    };
  }

  const detected = getDetectedInjectedWallets();
  const provider =
    detected[kind] ?? detected.other ?? (typeof window !== 'undefined' ? window.ethereum : undefined);
  if (!provider) {
    return { available: false, addressMatch: false, currentAddress: null };
  }

  try {
    const accounts = (await provider.request({ method: 'eth_accounts' })) as string[];
    if (!accounts || accounts.length === 0) {
      return { available: true, addressMatch: false, currentAddress: null };
    }
    const matching = accounts.find((a) => a.toLowerCase() === expectedAddress.toLowerCase());
    return {
      available: true,
      addressMatch: Boolean(matching),
      currentAddress: getAddress(matching ?? accounts[0]),
    };
  } catch {
    return { available: true, addressMatch: false, currentAddress: null };
  }
}

export async function connectWalletProvider(
  kind: WalletProviderKind,
  preferredAddress?: string
): Promise<ConnectedWalletState> {
  if (kind === 'google-embedded') {
    throw new Error('A Carteira Google integrada é autenticada automaticamente pelo servidor.');
  }

  if (kind === 'sandbox-a' || kind === 'sandbox-b') {
    const acc = await getSandboxAccount(kind === 'sandbox-a' ? 'a' : 'b');
    return {
      address: acc.address,
      chainId: 8453,
      providerKind: kind,
      providerLabel: kind === 'sandbox-a' ? 'Sandbox · Maria (N1)' : 'Sandbox · João (N0)',
      isSandbox: true,
    };
  }

  const detected = getDetectedInjectedWallets();
  const provider =
    detected[kind] ?? detected.other ?? (typeof window !== 'undefined' ? window.ethereum : undefined);

  if (!provider) {
    throw new Error(
      'Carteira não detectada nesta aba. Instale a extensão oficial ou abra a aplicação em uma nova aba.'
    );
  }

  let accounts = (await provider.request({ method: 'eth_accounts' }).catch(() => [])) as string[];
  const hasPreferredAlready =
    Boolean(preferredAddress) &&
    Array.isArray(accounts) &&
    accounts.some((a) => a.toLowerCase() === preferredAddress!.toLowerCase());

  if (!hasPreferredAlready && (!accounts || accounts.length === 0)) {
    accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  }

  if (!accounts || accounts.length === 0) {
    throw new Error('Nenhuma conta foi autorizada na carteira.');
  }

  const chosen =
    preferredAddress
      ? accounts.find((a) => a.toLowerCase() === preferredAddress.toLowerCase()) ?? accounts[0]
      : accounts[0];
  const checksumAddress = getAddress(chosen);
  const chainHex = (await provider.request({ method: 'eth_chainId' })) as string;
  const chainId = Number.parseInt(chainHex, 16) || 8453;

  const labelMap: Record<InjectedWalletKind, string> = {
    metamask: 'MetaMask',
    rabby: 'Rabby Wallet',
    coinbase: 'Coinbase Wallet',
    other: 'Carteira EVM',
  };

  return {
    address: checksumAddress,
    chainId,
    providerKind: kind,
    providerLabel: labelMap[kind],
    isSandbox: false,
    provider,
  };
}

export async function signMessageWithWallet(
  wallet: ConnectedWalletState,
  message: string
): Promise<`0x${string}`> {
  if (wallet.providerKind === 'google-embedded') {
    throw new Error('A Carteira Google integrada não usa assinatura SIWE manual.');
  }
  if (wallet.isSandbox) {
    const acc = await getSandboxAccount(wallet.providerKind === 'sandbox-a' ? 'a' : 'b');
    return acc.signMessage({ message });
  }
  const provider = wallet.provider ?? window.ethereum;
  if (!provider) throw new Error('Carteira desconectada.');

  const client = createWalletClient({
    account: wallet.address,
    transport: custom(provider),
  });
  return client.signMessage({ account: wallet.address, message });
}

export async function signTypedDataWithWallet<
  const TTypes extends Record<string, readonly { name: string; type: string }[]>,
>(
  wallet: ConnectedWalletState,
  params: {
    domain: { name: string; version: string; chainId: number };
    types: TTypes;
    primaryType: keyof TTypes & string;
    message: Record<string, unknown>;
  }
): Promise<`0x${string}`> {
  if (wallet.providerKind === 'google-embedded') {
    if (params.primaryType !== 'StepUpAction' && params.primaryType !== 'MutualLinkAccept') {
      throw new Error('Tipo de assinatura EIP-712 não permitido para a Carteira Google.');
    }
    if (embeddedActionPrompter) {
      const actionLabel =
        params.primaryType === 'MutualLinkAccept'
          ? 'Aceitar vínculo mútuo'
          : typeof params.message.action === 'string'
            ? params.message.action.replace(/_/g, ' ')
            : 'Assinatura de confirmação';
      await embeddedActionPrompter({
        kind: 'sign-typed',
        title: 'Confirmar assinatura na Carteira Google',
        description: `Autorizar operação "${actionLabel}" com assinatura EIP-712.`,
        primaryType: params.primaryType,
      });
    }
    const res = await apiRequest<{ signature: `0x${string}` }>('/wallet/embedded/sign-typed', {
      method: 'POST',
      body: {
        chainId: params.domain.chainId,
        primaryType: params.primaryType,
        message: params.message,
      },
    });
    return res.signature;
  }

  if (wallet.isSandbox) {
    const acc = await getSandboxAccount(wallet.providerKind === 'sandbox-a' ? 'a' : 'b');
    return acc.signTypedData(params as Parameters<typeof acc.signTypedData>[0]);
  }
  const provider = wallet.provider ?? window.ethereum;
  if (!provider) throw new Error('Carteira desconectada.');

  const client = createWalletClient({
    account: wallet.address,
    transport: custom(provider),
  });
  return client.signTypedData({
    account: wallet.address,
    domain: params.domain,
    types: params.types,
    primaryType: params.primaryType,
    message: params.message,
  } as Parameters<typeof client.signTypedData>[0]);
}

export interface TokenBalanceEntry {
  symbol: TokenSymbol;
  supported: boolean;
  status: 'ok' | 'error' | 'unsupported';
  balanceSmallest: string;
  decimals: number;
  formatted: string;
}

export interface NetworkWalletBalances {
  networkKey: NetworkKey;
  networkName: string;
  shortName: string;
  chainId: number;
  nativeSymbol: string;
  nativeBalanceWei: string;
  nativeStatus?: 'ok' | 'error';
  tokens: Record<TokenSymbol, TokenBalanceEntry>;
}

export interface ConsolidatedTokenSummary {
  symbol: TokenSymbol;
  totalSmallest18: string;
  totalFormatted: string;
  supportedNetworksCount: number;
  errorNetworksCount: number;
  perNetwork: Array<{
    networkKey: NetworkKey;
    networkName: string;
    shortName: string;
    entry: TokenBalanceEntry;
  }>;
}

export async function readTokenBalance(
  wallet: ConnectedWalletState,
  networkKey: NetworkKey,
  tokenSymbol: TokenSymbol
): Promise<{ balanceSmallest: string; decimals: number; nativeBalanceWei: string }> {
  const net = getNetworkConfig(networkKey);
  const tok = getTokenConfig(networkKey, tokenSymbol);
  if (!net || !tok) {
    return { balanceSmallest: '0', decimals: 6, nativeBalanceWei: '0' };
  }

  if (wallet.isSandbox) {
    const baseUnits = wallet.providerKind === 'sandbox-a' ? 2450n : 980n;
    const scale = 10n ** BigInt(tok.decimals);
    return {
      balanceSmallest: (baseUnits * scale).toString(),
      decimals: tok.decimals,
      nativeBalanceWei: '15000000000000000',
    };
  }

  for (const rpcUrl of net.rpcUrls) {
    try {
      const client = createPublicClient({
        transport: http(rpcUrl, { timeout: 5000 }),
      });
      const [bal, nativeBal] = await Promise.all([
        client.readContract({
          address: tok.address,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [wallet.address],
        }),
        client.getBalance({ address: wallet.address }).catch(() => 0n),
      ]);
      return {
        balanceSmallest: bal.toString(),
        decimals: tok.decimals,
        nativeBalanceWei: nativeBal.toString(),
      };
    } catch {
      // tenta o próximo RPC configurado na rede
    }
  }

  return { balanceSmallest: '0', decimals: tok.decimals, nativeBalanceWei: '0' };
}

export async function readWalletNetworkBalances(
  wallet: ConnectedWalletState,
  networkKey: NetworkKey
): Promise<NetworkWalletBalances> {
  const net = getNetworkConfig(networkKey);
  if (!net) {
    return {
      networkKey,
      networkName: networkKey,
      shortName: networkKey,
      chainId: 0,
      nativeSymbol: 'ETH',
      nativeBalanceWei: '0',
      nativeStatus: 'error',
      tokens: {
        USDC: { symbol: 'USDC', supported: false, status: 'unsupported', balanceSmallest: '0', decimals: 6, formatted: '—' },
        USDT: { symbol: 'USDT', supported: false, status: 'unsupported', balanceSmallest: '0', decimals: 6, formatted: '—' },
      },
    };
  }

  const symbols: TokenSymbol[] = ['USDC', 'USDT'];

  if (wallet.isSandbox) {
    const baseUnits = wallet.providerKind === 'sandbox-a' ? 2450n : 980n;
    const tokens = {} as Record<TokenSymbol, TokenBalanceEntry>;
    for (const sym of symbols) {
      const tok = net.tokens[sym];
      if (!tok) {
        tokens[sym] = {
          symbol: sym,
          supported: false,
          status: 'unsupported',
          balanceSmallest: '0',
          decimals: 6,
          formatted: '—',
        };
      } else {
        const smallest = (baseUnits * 10n ** BigInt(tok.decimals)).toString();
        tokens[sym] = {
          symbol: sym,
          supported: true,
          status: 'ok',
          balanceSmallest: smallest,
          decimals: tok.decimals,
          formatted: formatTokenUnits(smallest, tok.decimals),
        };
      }
    }
    return {
      networkKey: net.key,
      networkName: net.name,
      shortName: net.shortName,
      chainId: net.chainId,
      nativeSymbol: net.nativeCurrencySymbol,
      nativeBalanceWei: '15000000000000000',
      nativeStatus: 'ok',
      tokens,
    };
  }

  for (const rpcUrl of net.rpcUrls) {
    try {
      const client = createPublicClient({
        transport: http(rpcUrl, { timeout: 5000 }),
      });

      const supportedEntries = symbols.filter((sym) => Boolean(net.tokens[sym]));
      let nativeOk = true;
      const [nativeBal, ...tokenResults] = await Promise.all([
        client.getBalance({ address: wallet.address }).catch(() => {
          nativeOk = false;
          return 0n;
        }),
        ...supportedEntries.map((sym) =>
          client.readContract({
            address: net.tokens[sym]!.address,
            abi: ERC20_ABI,
            functionName: 'balanceOf',
            args: [wallet.address],
          })
        ),
      ]);

      const tokens = {} as Record<TokenSymbol, TokenBalanceEntry>;
      for (const sym of symbols) {
        const tok = net.tokens[sym];
        if (!tok) {
          tokens[sym] = {
            symbol: sym,
            supported: false,
            status: 'unsupported',
            balanceSmallest: '0',
            decimals: 6,
            formatted: '—',
          };
          continue;
        }
        const idx = supportedEntries.indexOf(sym);
        const smallest = (tokenResults[idx] ?? 0n).toString();
        tokens[sym] = {
          symbol: sym,
          supported: true,
          status: 'ok',
          balanceSmallest: smallest,
          decimals: tok.decimals,
          formatted: formatTokenUnits(smallest, tok.decimals),
        };
      }

      return {
        networkKey: net.key,
        networkName: net.name,
        shortName: net.shortName,
        chainId: net.chainId,
        nativeSymbol: net.nativeCurrencySymbol,
        nativeBalanceWei: nativeBal.toString(),
        nativeStatus: nativeOk ? 'ok' : 'error',
        tokens,
      };
    } catch {
      // tenta o próximo RPC configurado na rede
    }
  }

  const errorTokens = {} as Record<TokenSymbol, TokenBalanceEntry>;
  for (const sym of symbols) {
    const tok = net.tokens[sym];
    errorTokens[sym] = tok
      ? {
          symbol: sym,
          supported: true,
          status: 'error',
          balanceSmallest: '0',
          decimals: tok.decimals,
          formatted: '—',
        }
      : {
          symbol: sym,
          supported: false,
          status: 'unsupported',
          balanceSmallest: '0',
          decimals: 6,
          formatted: '—',
        };
  }

  return {
    networkKey: net.key,
    networkName: net.name,
    shortName: net.shortName,
    chainId: net.chainId,
    nativeSymbol: net.nativeCurrencySymbol,
    nativeBalanceWei: '0',
    nativeStatus: 'error',
    tokens: errorTokens,
  };
}

export async function readAllMainnetBalances(
  wallet: ConnectedWalletState
): Promise<NetworkWalletBalances[]> {
  return Promise.all(MAINNET_NETWORKS.map((net) => readWalletNetworkBalances(wallet, net.key)));
}

export function summarizeTokenBalances(
  balances: NetworkWalletBalances[],
  symbol: TokenSymbol
): ConsolidatedTokenSummary {
  let total18 = 0n;
  let supportedNetworksCount = 0;
  let errorNetworksCount = 0;
  const perNetwork: ConsolidatedTokenSummary['perNetwork'] = [];

  for (const net of balances) {
    const entry = net.tokens[symbol];
    if (entry.supported) {
      supportedNetworksCount += 1;
      if (entry.status === 'error') {
        errorNetworksCount += 1;
      } else {
        const scaleDiff = BigInt(Math.max(0, 18 - entry.decimals));
        total18 += BigInt(entry.balanceSmallest) * 10n ** scaleDiff;
      }
    }
    perNetwork.push({
      networkKey: net.networkKey,
      networkName: net.networkName,
      shortName: net.shortName,
      entry,
    });
  }

  return {
    symbol,
    totalSmallest18: total18.toString(),
    totalFormatted: formatTokenUnits(total18.toString(), 18, 4),
    supportedNetworksCount,
    errorNetworksCount,
    perNetwork,
  };
}

export async function executeDirectErc20Transfer(params: {
  wallet: ConnectedWalletState;
  networkKey: NetworkKey;
  tokenSymbol: TokenSymbol;
  to: `0x${string}`;
  amountSmallest: string;
}): Promise<`0x${string}`> {
  const net = getNetworkConfig(params.networkKey);
  const tok = getTokenConfig(params.networkKey, params.tokenSymbol);
  if (!net || !tok) {
    throw new Error('Par rede/token não configurado.');
  }

  if (params.wallet.isSandbox) {
    const randomHex = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
    return `0xsandbox_${randomHex}` as `0x${string}`;
  }

  if (params.wallet.providerKind === 'google-embedded') {
    const amountFormatted = formatTokenUnits(params.amountSmallest, tok.decimals);
    if (embeddedActionPrompter) {
      await embeddedActionPrompter({
        kind: 'transfer-erc20',
        title: `Confirmar envio on-chain (${params.tokenSymbol})`,
        description: `Enviar ${amountFormatted} ${params.tokenSymbol} na rede ${net.name} usando sua Carteira Google.`,
        networkKey: params.networkKey,
        tokenSymbol: params.tokenSymbol,
        to: params.to,
        amountFormatted,
      });
    }
    const res = await apiRequest<{ txHash: `0x${string}` }>('/wallet/embedded/transfer-erc20', {
      method: 'POST',
      body: {
        networkKey: params.networkKey,
        tokenSymbol: params.tokenSymbol,
        to: params.to,
        amountSmallest: params.amountSmallest,
      },
    });
    return res.txHash;
  }

  const provider = params.wallet.provider ?? window.ethereum;
  if (!provider) {
    throw new Error('Carteira do navegador não encontrada.');
  }

  const currentChainHex = (await provider.request({ method: 'eth_chainId' })) as string;
  const currentChain = Number.parseInt(currentChainHex, 16);
  if (currentChain !== net.chainId) {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: `0x${net.chainId.toString(16)}` }],
    });
  }

  const data = encodeFunctionData({
    abi: ERC20_ABI,
    functionName: 'transfer',
    args: [params.to, BigInt(params.amountSmallest)],
  });

  const txHash = (await provider.request({
    method: 'eth_sendTransaction',
    params: [
      {
        from: params.wallet.address,
        to: tok.address,
        data,
      },
    ],
  })) as `0x${string}`;

  return txHash;
}
