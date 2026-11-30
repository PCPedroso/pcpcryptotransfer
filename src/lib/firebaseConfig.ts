export interface ClientFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export interface ClientFirebaseEnv {
  VITE_FIREBASE_PROJECT_ID?: unknown;
  VITE_FIREBASE_APP_ID?: unknown;
  VITE_FIREBASE_API_KEY?: unknown;
  VITE_FIREBASE_AUTH_DOMAIN?: unknown;
  VITE_FIREBASE_FIRESTORE_DATABASE_ID?: unknown;
  [key: string]: unknown;
}

function readTrimmed(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Resolves Firebase client configuration allowing per-developer overrides via VITE_FIREBASE_*
 * environment variables without mutating the repository's shared firebase-applet-config.json.
 * When VITE_FIREBASE_PROJECT_ID points to a different project, project-specific defaults
 * (such as firestoreDatabaseId) are not inherited from the fallback config.
 */
export function resolveClientFirebaseConfig(
  env: ClientFirebaseEnv | undefined,
  fallbackConfig: ClientFirebaseConfig
): ClientFirebaseConfig {
  const safeEnv = env ?? {};
  const overrideProjectId = readTrimmed(safeEnv.VITE_FIREBASE_PROJECT_ID);
  const overrideApiKey = readTrimmed(safeEnv.VITE_FIREBASE_API_KEY);
  const overrideAppId = readTrimmed(safeEnv.VITE_FIREBASE_APP_ID);
  const overrideAuthDomain = readTrimmed(safeEnv.VITE_FIREBASE_AUTH_DOMAIN);
  const overrideDbId = readTrimmed(safeEnv.VITE_FIREBASE_FIRESTORE_DATABASE_ID);

  const isDifferentProject =
    Boolean(overrideProjectId) && overrideProjectId !== fallbackConfig.projectId;

  if (isDifferentProject && overrideProjectId) {
    return {
      projectId: overrideProjectId,
      apiKey: overrideApiKey ?? '',
      appId: overrideAppId ?? '',
      authDomain: overrideAuthDomain ?? `${overrideProjectId}.firebaseapp.com`,
      firestoreDatabaseId: overrideDbId ?? '(default)',
    };
  }

  const merged: ClientFirebaseConfig = {
    ...fallbackConfig,
    projectId: overrideProjectId ?? fallbackConfig.projectId,
    apiKey: overrideApiKey ?? fallbackConfig.apiKey,
    appId: overrideAppId ?? fallbackConfig.appId,
    authDomain: overrideAuthDomain ?? fallbackConfig.authDomain,
  };

  if (overrideDbId !== undefined) merged.firestoreDatabaseId = overrideDbId;

  return merged;
}
