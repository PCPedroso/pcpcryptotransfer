// Tokens de sessão escopados à aba atual (sessionStorage + fallback em memória JS, nunca localStorage)
const SESSION_STORAGE_KEY = 'pcp_siwe_session_v1';
const ADMIN_STORAGE_KEY = 'pcp_admin_session_v1';

function readTabStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(key);
    }
  } catch {
    // Ignora bloqueio de sessionStorage em contextos restritos
  }
  return null;
}

function writeTabStorage(key: string, value: string | null): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (value) {
        window.sessionStorage.setItem(key, value);
      } else {
        window.sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Ignora bloqueio de sessionStorage em contextos restritos
  }
}

let sessionTokenMemory: string | null = readTabStorage(SESSION_STORAGE_KEY);
let adminTokenMemory: string | null = readTabStorage(ADMIN_STORAGE_KEY);
let firebaseTokenProvider: (() => Promise<string | null>) | null = null;

export function setFirebaseTokenProvider(provider: (() => Promise<string | null>) | null): void {
  firebaseTokenProvider = provider;
}

export function setSessionToken(token: string | null): void {
  sessionTokenMemory = token;
  writeTabStorage(SESSION_STORAGE_KEY, token);
}

export function getSessionToken(): string | null {
  if (!sessionTokenMemory) {
    sessionTokenMemory = readTabStorage(SESSION_STORAGE_KEY);
  }
  return sessionTokenMemory;
}

const adminAuthListeners = new Set<(hasAdmin: boolean) => void>();

export function setAdminToken(token: string | null): void {
  adminTokenMemory = token;
  writeTabStorage(ADMIN_STORAGE_KEY, token);
  const active = Boolean(token);
  adminAuthListeners.forEach((cb) => cb(active));
}

export function getAdminToken(): string | null {
  if (!adminTokenMemory) {
    adminTokenMemory = readTabStorage(ADMIN_STORAGE_KEY);
  }
  return adminTokenMemory;
}

export function subscribeAdminAuthChange(callback: (hasAdmin: boolean) => void): () => void {
  adminAuthListeners.add(callback);
  return () => {
    adminAuthListeners.delete(callback);
  };
}

export class ApiError extends Error {
  code: string;
  status: number;
  data?: Record<string, unknown>;

  constructor(code: string, message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    useAdminToken?: boolean;
    includeAdminToken?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (firebaseTokenProvider) {
    const firebaseToken = await firebaseTokenProvider();
    if (firebaseToken) {
      headers['X-Firebase-Token'] = firebaseToken;
    }
  }

  const activeAdminToken = getAdminToken();
  const activeSessionToken = getSessionToken();

  if (options.useAdminToken && activeAdminToken) {
    headers['X-Admin-Token'] = activeAdminToken;
  } else {
    if (activeSessionToken) {
      headers['Authorization'] = `Bearer ${activeSessionToken}`;
    }
    if (options.includeAdminToken && activeAdminToken) {
      headers['X-Admin-Token'] = activeAdminToken;
    }
  }

  const res = await fetch(`/api/v1${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    const code = String(json.code ?? 'HTTP_ERROR');
    if (res.status === 401 && (code === 'SESSION_EXPIRED' || code === 'UNAUTHORIZED')) {
      setSessionToken(null);
    }
    if (
      res.status === 401 &&
      options.useAdminToken &&
      (code === 'ADMIN_EXPIRED' || code === 'ADMIN_INVALID' || code === 'ADMIN_UNAUTHORIZED')
    ) {
      setAdminToken(null);
    }
    if (res.status === 403 && code === 'ADMIN_ONLY_SANDBOX' && !options.useAdminToken) {
      setSessionToken(null);
    }
    throw new ApiError(
      code,
      String(json.message ?? 'Erro ao comunicar com o servidor.'),
      res.status,
      json
    );
  }

  return json as T;
}

export async function downloadCsvWithAuth(): Promise<void> {
  const headers: Record<string, string> = {};
  if (firebaseTokenProvider) {
    const firebaseToken = await firebaseTokenProvider();
    if (firebaseToken) {
      headers['X-Firebase-Token'] = firebaseToken;
    }
  }
  const activeSessionToken = getSessionToken();
  if (activeSessionToken) {
    headers['Authorization'] = `Bearer ${activeSessionToken}`;
  }
  const res = await fetch('/api/v1/export/csv', { headers });
  if (!res.ok) {
    throw new Error('Não foi possível exportar o histórico.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pcpcryptotransfer-historico.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
