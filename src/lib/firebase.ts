import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
interface FirebaseAppletConfigFile {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

const configModules = import.meta.glob('../../firebase-applet-config.json', {
  eager: true,
  import: 'default',
}) as Record<string, FirebaseAppletConfigFile>;
const fileConfig: FirebaseAppletConfigFile = Object.values(configModules)[0] ?? {};

const resolvedProjectId =
  fileConfig.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID || '';

const rawDatabaseId =
  fileConfig.firestoreDatabaseId || import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '';
const normalizedDatabaseId =
  rawDatabaseId && rawDatabaseId !== 'default' && rawDatabaseId !== '(default)'
    ? rawDatabaseId
    : resolvedProjectId === 'mindra-490a6'
      ? 'ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01'
      : '';

const measurementId =
  fileConfig.measurementId || import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '';

const firebaseConfig = {
  apiKey: fileConfig.apiKey || import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: fileConfig.authDomain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: resolvedProjectId,
  storageBucket: fileConfig.storageBucket || import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId:
    fileConfig.messagingSenderId || import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: fileConfig.appId || import.meta.env.VITE_FIREBASE_APP_ID || '',
  ...(measurementId ? { measurementId } : {}),
  firestoreDatabaseId: normalizedDatabaseId,
};

const missingKeys: string[] = [];
if (!firebaseConfig.apiKey) missingKeys.push('VITE_FIREBASE_API_KEY');
if (!firebaseConfig.authDomain) missingKeys.push('VITE_FIREBASE_AUTH_DOMAIN');
if (!firebaseConfig.projectId) missingKeys.push('VITE_FIREBASE_PROJECT_ID');
if (!firebaseConfig.appId) missingKeys.push('VITE_FIREBASE_APP_ID');

export const isFirebaseConfigured = missingKeys.length === 0;
export const firebaseMissingKeys = missingKeys;
export const firebaseProjectId = firebaseConfig.projectId;

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let googleProviderInstance: GoogleAuthProvider | null = null;

function createFirestoreInstance(app: FirebaseApp, databaseId: string): Firestore {
  try {
    return databaseId
      ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, databaseId)
      : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

if (isFirebaseConfigured) {
  appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
  dbInstance = createFirestoreInstance(appInstance, firebaseConfig.firestoreDatabaseId);

  googleProviderInstance = new GoogleAuthProvider();
  googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
}

export const app = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const googleProvider = googleProviderInstance;

/**
 * Firestore starts with networking enabled and disableNetwork() is never invoked.
 * Avoiding redundant enableNetwork() calls while already online prevents Firebase SDK
 * PersistentWriteStream race conditions (assertion c050) during queued/in-flight writes.
 */
export async function ensureFirestoreOnline(): Promise<void> {
  return;
}

export async function testFirestoreConnection(): Promise<'online' | 'offline' | 'unconfigured'> {
  if (!dbInstance) return 'unconfigured';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'offline';
  }

  const checkOnce = async (): Promise<'online' | 'offline'> => {
    try {
      await getDocFromServer(doc(dbInstance!, 'test', 'connection'));
      return 'online';
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code).toLowerCase()
          : '';
      if (
        code === 'permission-denied' ||
        code === 'not-found' ||
        code === 'unauthenticated' ||
        code === 'failed-precondition'
      ) {
        return 'online';
      }
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('client is offline') || code === 'unavailable' || msg.includes('unavailable')) {
        return 'offline';
      }
      return 'online';
    }
  };

  const firstAttempt = await checkOnce();
  if (firstAttempt === 'online') return 'online';

  await new Promise((resolve) => setTimeout(resolve, 900));

  const secondAttempt = await checkOnce();
  if (secondAttempt === 'offline') {
    console.error('يرجى التحقق من إعدادات Firebase واتصال الشبكة.');
  }
  return secondAttempt;
}
