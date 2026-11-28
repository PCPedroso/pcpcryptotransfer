import './helpers/testEnv.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  ApiError,
  apiRequest,
  getAdminToken,
  getSessionToken,
  setAdminToken,
  setFirebaseTokenProvider,
  setSessionToken,
  subscribeAdminAuthChange,
} from '../src/lib/api.ts';
import {
  DARK_PRESETS,
  LIGHT_PRESETS,
  applyThemeToDocument,
  loadThemePreferences,
  saveThemePreferences,
} from '../src/lib/theme.ts';
import {
  checkSilentLinkedWalletAccount,
  connectWalletProvider,
  executeDirectErc20Transfer,
  getDetectedInjectedWallets,
  getSandboxAddresses,
  readTokenBalance,
  signMessageWithWallet,
  signTypedDataWithWallet,
} from '../src/lib/wallet.ts';

describe('src/lib/api — tokens em memória, cabeçalhos e eventos admin', () => {
  const originalFetch = globalThis.fetch;

  const origWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setSessionToken(null);
    setAdminToken(null);
    setFirebaseTokenProvider(null);
    if (origWindow !== undefined) (globalThis as { window?: unknown }).window = origWindow;
    else delete (globalThis as { window?: unknown }).window;
  });

  it('persiste tokens no sessionStorage da aba, restaura quando necessário e notifica alterações admin', () => {
    const store = new Map<string, string>();
    (globalThis as unknown as { window: { sessionStorage: Storage } }).window = {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
        key: () => null,
        length: 0,
      },
    };

    const events: boolean[] = [];
    const unsub = subscribeAdminAuthChange((hasAdmin) => events.push(hasAdmin));

    setSessionToken('siwe-tok-1');
    assert.equal(getSessionToken(), 'siwe-tok-1');
    assert.equal(store.get('pcp_siwe_session_v1'), 'siwe-tok-1');

    setAdminToken('adm-tok-1');
    assert.equal(getAdminToken(), 'adm-tok-1');
    assert.equal(store.get('pcp_admin_session_v1'), 'adm-tok-1');

    setAdminToken(null);
    assert.equal(getAdminToken(), null);
    assert.equal(store.has('pcp_admin_session_v1'), false);
    unsub();

    assert.deepEqual(events, [true, false]);
  });

  it('envia X-Firebase-Token, Bearer SIWE, X-Admin-Token (isolado ou combinado) e limpa tokens expirados em 401/403', async () => {
    const capturedHeaders: Record<string, string>[] = [];
    let callIdx = 0;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedHeaders.push((init?.headers ?? {}) as Record<string, string>);
      callIdx += 1;
      if (callIdx === 4) {
        return new Response(JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Expirado' }), {
          status: 401,
        });
      }
      if (callIdx === 5) {
        return new Response(JSON.stringify({ code: 'ADMIN_EXPIRED', message: 'Admin expirado' }), {
          status: 401,
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    setFirebaseTokenProvider(async () => 'fb-jwt-123');
    setSessionToken('siwe-jwt-456');
    setAdminToken('adm-jwt-789');

    await apiRequest('/me');
    assert.equal(capturedHeaders[0]['X-Firebase-Token'], 'fb-jwt-123');
    assert.equal(capturedHeaders[0].Authorization, 'Bearer siwe-jwt-456');
    assert.equal(capturedHeaders[0]['X-Admin-Token'], undefined);

    await apiRequest('/me', { includeAdminToken: true });
    assert.equal(capturedHeaders[1].Authorization, 'Bearer siwe-jwt-456');
    assert.equal(capturedHeaders[1]['X-Admin-Token'], 'adm-jwt-789');

    await apiRequest('/auth/sandbox-init', { method: 'POST', useAdminToken: true, body: {} });
    assert.equal(capturedHeaders[2]['X-Firebase-Token'], 'fb-jwt-123');
    assert.equal(capturedHeaders[2]['X-Admin-Token'], 'adm-jwt-789');
    assert.equal(capturedHeaders[2].Authorization, undefined);

    await assert.rejects(
      () => apiRequest('/me'),
      (err: unknown) => err instanceof ApiError && err.status === 401 && err.code === 'SESSION_EXPIRED'
    );
    assert.equal(getSessionToken(), null);

    await assert.rejects(
      () => apiRequest('/admin/session', { useAdminToken: true }),
      (err: unknown) => err instanceof ApiError && err.status === 401 && err.code === 'ADMIN_EXPIRED'
    );
    assert.equal(getAdminToken(), null);
  });
});

describe('src/lib/theme — presets, persistência e aplicação no DOM', () => {
  const origStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const origDoc = (globalThis as { document?: Document }).document;

  afterEach(() => {
    if (origStorage) (globalThis as { localStorage?: Storage }).localStorage = origStorage;
    else delete (globalThis as { localStorage?: Storage }).localStorage;

    if (origDoc) (globalThis as { document?: Document }).document = origDoc;
    else delete (globalThis as { document?: Document }).document;
  });

  it('salva, valida fallback de preferências inválidas e aplica data-theme + classe dark', () => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    };

    const attrs = new Map<string, string>();
    const classes = new Set<string>();
    (globalThis as unknown as { document: unknown }).document = {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
        },
      },
    };

    assert.equal(LIGHT_PRESETS.length, 3);
    assert.equal(DARK_PRESETS.length, 3);

    const custom = {
      activeMode: 'dark' as const,
      defaultMode: 'dark' as const,
      defaultLightPreset: 'light-mineral' as const,
      defaultDarkPreset: 'dark-ocean' as const,
    };
    saveThemePreferences(custom);
    const loaded = loadThemePreferences();
    assert.deepEqual(loaded, custom);

    applyThemeToDocument(loaded);
    assert.equal(attrs.get('data-theme'), 'dark-ocean');
    assert.equal(classes.has('dark'), true);

    applyThemeToDocument({ ...loaded, activeMode: 'light' });
    assert.equal(attrs.get('data-theme'), 'light-mineral');
    assert.equal(classes.has('dark'), false);

    // Fallback seguro quando storage tem dados inválidos
    store.set('lastro_theme_preferences_v1', '{invalid-json');
    assert.equal(loadThemePreferences().defaultLightPreset, 'light-alabaster');
  });
});

describe('src/lib/wallet — detecção, sandbox determinístico, silent check e assinatura', () => {
  const origWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (origWindow !== undefined) (globalThis as { window?: unknown }).window = origWindow;
    else delete (globalThis as { window?: unknown }).window;
  });

  it('gera endereços sandbox determinísticos, verifica vínculo silencioso e assina SIWE', async () => {
    const { addressA, addressB } = await getSandboxAddresses();
    assert.notEqual(addressA, addressB);

    const silentOk = await checkSilentLinkedWalletAccount('sandbox-a', addressA);
    assert.equal(silentOk.available, true);
    assert.equal(silentOk.addressMatch, true);

    const silentMismatch = await checkSilentLinkedWalletAccount('sandbox-a', addressB);
    assert.equal(silentMismatch.addressMatch, false);

    const connected = await connectWalletProvider('sandbox-a');
    assert.equal(connected.address, addressA);
    assert.equal(connected.isSandbox, true);

    const sig = await signMessageWithWallet(connected, 'Autenticação SIWE teste');
    assert.match(sig, /^0x[0-9a-fA-F]+$/);

    const typedSig = await signTypedDataWithWallet(connected, {
      domain: { name: 'PCP Crypto Transfer', version: '1', chainId: 8453 },
      types: {
        Ping: [{ name: 'msg', type: 'string' }],
      },
      primaryType: 'Ping',
      message: { msg: 'ok' },
    });
    assert.match(typedSig, /^0x[0-9a-fA-F]+$/);

    const bal = await readTokenBalance(connected, 'base', 'USDC');
    assert.equal(bal.balanceSmallest, '2450000000');
    assert.equal(bal.decimals, 6);

    const txHash = await executeDirectErc20Transfer({
      wallet: connected,
      networkKey: 'base',
      tokenSymbol: 'USDC',
      to: addressB,
      amountSmallest: '1000000',
    });
    assert.match(txHash, /^0xsandbox_[0-9a-f]{48}$/);
  });

  it('reconhece provider injetado MetaMask via window.ethereum e valida eth_accounts silencioso', async () => {
    const mockAddr = '0x114917FfEd1f744F45e3040060A5E8BC5471513c';
    const mockProvider = {
      isMetaMask: true,
      request: async ({ method }: { method: string }) => {
        if (method === 'eth_accounts') return [mockAddr];
        if (method === 'eth_chainId') return '0x2105'; // 8453 Base
        throw new Error(`Unexpected method ${method}`);
      },
    };

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      ethereum: mockProvider,
      addEventListener: () => {},
      dispatchEvent: () => true,
    };

    const detected = getDetectedInjectedWallets();
    assert.equal(detected.metamask, mockProvider);

    const silent = await checkSilentLinkedWalletAccount('metamask', mockAddr);
    assert.equal(silent.available, true);
    assert.equal(silent.addressMatch, true);
    assert.equal(silent.currentAddress, mockAddr);

    const connected = await connectWalletProvider('metamask', mockAddr);
    assert.equal(connected.address, mockAddr);
    assert.equal(connected.chainId, 8453);
    assert.equal(connected.providerLabel, 'MetaMask');
  });
});
