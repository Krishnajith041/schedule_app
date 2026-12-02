import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  type Auth,
} from 'firebase/auth';

interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  appId: string;
}

const PLACEHOLDER_VALUES = new Set([
  '',
  'your-firebase-web-api-key',
  'your-project-id.firebaseapp.com',
  'https://your-project-id-default-rtdb.firebaseio.com',
  'your-project-id',
  '1:000000000000:web:0000000000000000000000',
]);

function cleanEnv(value: string | undefined): string {
  const trimmed = (value || '').trim();
  return PLACEHOLDER_VALUES.has(trimmed) ? '' : trimmed;
}

export function getFirebaseWebConfig(): FirebaseWebConfig {
  return {
    apiKey: cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY),
    authDomain: cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
    databaseURL: cleanEnv(import.meta.env.VITE_FIREBASE_DATABASE_URL).replace(/\/+$/, ''),
    projectId: cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID),
    appId: cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID),
  };
}

export function getMissingFirebaseEnvVars(): string[] {
  const cfg = getFirebaseWebConfig();
  const missing: string[] = [];
  if (!cfg.apiKey) missing.push('VITE_FIREBASE_API_KEY');
  if (!cfg.authDomain) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!cfg.databaseURL) missing.push('VITE_FIREBASE_DATABASE_URL');
  if (!cfg.projectId) missing.push('VITE_FIREBASE_PROJECT_ID');
  if (!cfg.appId) missing.push('VITE_FIREBASE_APP_ID');
  return missing;
}

export function isFirebaseConfigured(): boolean {
  return getMissingFirebaseEnvVars().length === 0;
}

export function getDefaultDatabaseUrl(): string {
  return getFirebaseWebConfig().databaseURL;
}

export function getDefaultWorkspaceId(): string {
  const raw = (import.meta.env.VITE_FIREBASE_WORKSPACE_ID || '').trim();
  return raw || 'main-schedule';
}

let primaryApp: FirebaseApp | null = null;
let primaryAuth: Auth | null = null;

export function getFirebaseAuth(): Auth | null {
  if (!isFirebaseConfigured()) return null;

  if (!primaryApp) {
    const existing = getApps().find(a => a.name === '[DEFAULT]');
    primaryApp = existing ?? initializeApp(getFirebaseWebConfig());
  }
  if (!primaryAuth) {
    primaryAuth = getAuth(primaryApp);
  }
  return primaryAuth;
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
  const auth = getFirebaseAuth();
  if (!auth?.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

/**
 * Provisions a new Firebase Authentication account using an isolated in-memory
 * secondary app instance so the signed-in admin session is unaffected.
 */
export async function provisionAuthUser(
  email: string,
  password: string,
  displayName: string
): Promise<{ uid: string; email: string }> {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase Web App configuration is missing.');
  }

  const appName = `provisioner-${Date.now()}`;
  const secondaryApp = initializeApp(getFirebaseWebConfig(), appName);
  const secondaryAuth = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  });

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    }
    return {
      uid: cred.user.uid,
      email: cred.user.email || email.trim(),
    };
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}
