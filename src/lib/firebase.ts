import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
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

const rawDatabaseId =
  fileConfig.firestoreDatabaseId || import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '';
const normalizedDatabaseId =
  rawDatabaseId && rawDatabaseId !== 'default' && rawDatabaseId !== '(default)'
    ? rawDatabaseId
    : '';

const measurementId =
  fileConfig.measurementId || import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '';

const firebaseConfig = {
  apiKey: fileConfig.apiKey || import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: fileConfig.authDomain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: fileConfig.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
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

if (isFirebaseConfigured) {
  appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
  dbInstance = firebaseConfig.firestoreDatabaseId
    ? getFirestore(appInstance, firebaseConfig.firestoreDatabaseId)
    : getFirestore(appInstance);

  googleProviderInstance = new GoogleAuthProvider();
  googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
}

export const app = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const googleProvider = googleProviderInstance;

export async function ensureFirestoreOnline(): Promise<void> {
  if (!dbInstance) return;
  try {
    await enableNetwork(dbInstance);
  } catch {
    // Ignore network-enable errors; caller will handle subsequent Firestore operations.
  }
}

export async function testFirestoreConnection(): Promise<'online' | 'offline' | 'unconfigured'> {
  if (!dbInstance) return 'unconfigured';
  const checkOnce = async (): Promise<'online' | 'offline'> => {
    try {
      await getDocFromServer(doc(dbInstance!, 'test', 'connection'));
      return 'online';
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('client is offline') || msg.includes('unavailable')) {
        return 'offline';
      }
      // Permission denied on /test/connection confirms the client reached Firestore online.
      return 'online';
    }
  };

  const firstAttempt = await checkOnce();
  if (firstAttempt === 'online') return 'online';

  await ensureFirestoreOnline();
  const secondAttempt = await checkOnce();
  if (secondAttempt === 'offline') {
    console.error('يرجى التحقق من إعدادات Firebase واتصال الشبكة.');
  }
  return secondAttempt;
}
