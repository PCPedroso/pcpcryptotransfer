import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface GoogleUserPayload {
  uid: string;
  email: string;
  name: string;
  picture: string;
}

export interface GoogleAuthRequest extends Request {
  googleUser?: GoogleUserPayload;
}

interface FirebaseAppletConfig {
  projectId?: string;
}

let cachedAdminApp: App | null = null;

function getFirebaseAdminApp(): App | null {
  if (cachedAdminApp) return cachedAdminApp;

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    return null;
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    const projectId = parsed.projectId?.trim();
    if (!projectId || projectId === 'remixed-project-id') {
      return null;
    }

    cachedAdminApp = getApps().length ? getApp() : initializeApp({ projectId });
    return cachedAdminApp;
  } catch {
    return null;
  }
}

export async function verifyGoogleIdToken(
  idToken: string
): Promise<{ ok: true; user: GoogleUserPayload } | { ok: false; error: string }> {
  const adminApp = getFirebaseAdminApp();
  if (!adminApp) {
    return { ok: false, error: 'Autenticação Google/Firebase não configurada no servidor.' };
  }

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    if (!decoded.uid || !decoded.email || decoded.email_verified !== true) {
      return {
        ok: false,
        error: 'É necessário entrar com uma conta Google com e-mail verificado.',
      };
    }

    return {
      ok: true,
      user: {
        uid: decoded.uid,
        email: decoded.email,
        name: typeof decoded.name === 'string' && decoded.name.trim() ? decoded.name.trim() : decoded.email,
        picture: typeof decoded.picture === 'string' ? decoded.picture : '',
      },
    };
  } catch {
    return { ok: false, error: 'Sessão Google inválida ou expirada. Faça login novamente.' };
  }
}

export async function requireGoogleAuth(
  req: GoogleAuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const rawHeader = req.headers['x-firebase-token'];
  const idToken = Array.isArray(rawHeader) ? rawHeader[0]?.trim() : rawHeader?.trim();

  if (!idToken) {
    res.status(401).json({
      code: 'GOOGLE_AUTH_REQUIRED',
      message: 'Faça login com sua conta Google antes de usar os recursos do PCP Crypto Transfer.',
    });
    return;
  }

  const verified = await verifyGoogleIdToken(idToken);
  if (!verified.ok) {
    res.status(401).json({
      code: 'GOOGLE_AUTH_INVALID',
      message: verified.error,
    });
    return;
  }

  req.googleUser = verified.user;
  next();
}
