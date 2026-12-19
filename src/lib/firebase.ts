import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { AccountDeletionStageError } from './accountDeletionState';

interface FirebaseAppletConfigFile {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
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

export const MINDRA_PROJECT_ID = 'mindra-490a6';
export const MINDRA_FIRESTORE_DATABASE_ID = 'ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01';

const resolvedProjectId =
  fileConfig.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID || '';

const rawDatabaseId =
  fileConfig.firestoreDatabaseId || import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '';
const normalizedDatabaseId =
  rawDatabaseId && rawDatabaseId !== 'default' && rawDatabaseId !== '(default)'
    ? rawDatabaseId
    : resolvedProjectId === MINDRA_PROJECT_ID
      ? MINDRA_FIRESTORE_DATABASE_ID
      : '';

const measurementId =
  fileConfig.measurementId || import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '';

const firebaseConfig = {
  apiKey: fileConfig.apiKey || import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: fileConfig.authDomain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: resolvedProjectId,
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
export const firebaseFirestoreDatabaseId = firebaseConfig.firestoreDatabaseId;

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

export interface LegacyStorageReferenceMatch {
  field: string;
  url: string;
}

/**
 * Detects whether a URL/URI points to Firebase Cloud Storage (gs://, firebasestorage.googleapis.com,
 * or *.firebasestorage.app). Returns false for inline data:image/* banners and Google OAuth avatars
 * (e.g. lh3.googleusercontent.com).
 */
export function isFirebaseStorageUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^gs:\/\//i.test(trimmed)) return true;
  if (trimmed.startsWith('data:')) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'firebasestorage.googleapis.com' ||
      host === 'firebasestorage.app' ||
      host.endsWith('.firebasestorage.app')
    );
  } catch {
    const lower = trimmed.toLowerCase();
    return (
      lower.includes('firebasestorage.googleapis.com') ||
      lower.includes('.firebasestorage.app')
    );
  }
}

export function hasUserStorageFileReference(
  url: string | null | undefined,
  uid?: string
): boolean {
  if (!isFirebaseStorageUrl(url) || !url) return false;
  if (!uid) return true;
  return url.includes(`/users/${uid}`) || url.includes(`users%2F${uid}`);
}

const EMBEDDED_STORAGE_URL_REGEX =
  /(?:gs:\/\/[^\s"'<>\\]+|https?:\/\/[^\s"'<>\\]*(?:firebasestorage\.googleapis\.com|(?:^|[./])[a-z0-9-]+\.firebasestorage\.app)[^\s"'<>\\]*)/i;

export function extractLegacyStorageUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /^data:image\//i.test(trimmed)) return null;
  if (isFirebaseStorageUrl(trimmed)) return trimmed;
  const match = trimmed.match(EMBEDDED_STORAGE_URL_REGEX);
  if (match && isFirebaseStorageUrl(match[0])) {
    return match[0];
  }
  return null;
}

export function findLegacyStorageReferences(
  candidates: Array<{ field: string; value: unknown }>
): LegacyStorageReferenceMatch[] {
  const matches: LegacyStorageReferenceMatch[] = [];
  for (const item of candidates) {
    if (typeof item.value !== 'string') continue;
    const foundUrl = extractLegacyStorageUrl(item.value);
    if (foundUrl) {
      matches.push({ field: item.field, url: foundUrl });
    }
  }
  return matches;
}

export function findLegacyStorageReferencesInValue(
  basePath: string,
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0
): LegacyStorageReferenceMatch[] {
  if (value === null || value === undefined || depth > 8) return [];
  if (typeof value === 'string') {
    const foundUrl = extractLegacyStorageUrl(value);
    return foundUrl ? [{ field: basePath, url: foundUrl }] : [];
  }
  if (typeof value !== 'object') return [];
  if (value instanceof Date) return [];
  // Skip Firestore Timestamp objects safely
  if ('toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return [];
  }
  if (seen.has(value)) return [];
  seen.add(value);

  const matches: LegacyStorageReferenceMatch[] = [];
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      matches.push(
        ...findLegacyStorageReferencesInValue(`${basePath}[${index}]`, item, seen, depth + 1)
      );
    });
    return matches;
  }

  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    matches.push(
      ...findLegacyStorageReferencesInValue(`${basePath}.${key}`, nested, seen, depth + 1)
    );
  }
  return matches;
}

/**
 * Spark Fail-Closed Guard: MINDRA stores compressed Hero Banners directly in Firestore and has
 * zero Firebase Storage operational dependency. If legacy Firebase Storage URLs exist anywhere on
 * the account (Auth photoURL, /users/{uid}, or any subcollection document), deletion MUST halt
 * explicitly instead of pretending those cloud files were deleted.
 */
export function assertNoLegacyStorageReferences(
  matches: LegacyStorageReferenceMatch[],
  stage: 'permissionCheck' | 'storage' = 'storage'
): void {
  if (matches.length === 0) return;
  const fieldsSummary = Array.from(new Set(matches.map((m) => m.field))).join(', ');
  throw new AccountDeletionStageError(
    stage,
    'storage/legacy-files-present-spark',
    `يحتوي هذا الحساب على روابط Firebase Storage قديمة غير محذوفة (${fieldsSummary}). تطبيق MINDRA يعمل بدون خدمة Firebase Storage على خطة Spark، لذا تم إيقاف حذف الحساب وعدم اعتباره مكتملًا لحماية عدم بقاء ملفات سحابية يتيمة.`
  );
}

/**
 * Firestore starts with networking enabled and disableNetwork() is never invoked.
 * Avoiding redundant enableNetwork() calls while already online prevents Firebase SDK
 * PersistentWriteStream race conditions (assertion c050) during queued/in-flight writes.
 */
export async function ensureFirestoreOnline(): Promise<void> {
  return;
}

export type FirestoreConnectionStatus = 'online' | 'offline' | 'unconfigured';

export type FirestoreProbeErrorCategory =
  | 'server_reachable'
  | 'network_transient'
  | 'firebase_internal'
  | 'unknown';

export interface FirestoreProbeClassification {
  category: FirestoreProbeErrorCategory;
  connectionStatus: 'online' | 'offline';
  retryable: boolean;
  isExpectedTransient: boolean;
  code: string;
  message: string;
}

export function classifyFirestoreProbeError(error: unknown): FirestoreProbeClassification {
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const baseCode = rawCode.includes('/') ? rawCode.split('/').pop() || '' : rawCode;
  const message = error instanceof Error ? error.message : String(error ?? '');
  const lowerMsg = message.toLowerCase();

  // permission-denied / unauthenticated / not-found indicate the request reached Firestore's server,
  // NOT that the current user holds valid app authorization.
  if (
    baseCode === 'permission-denied' ||
    baseCode === 'unauthenticated' ||
    baseCode === 'not-found'
  ) {
    return {
      category: 'server_reachable',
      connectionStatus: 'online',
      retryable: false,
      isExpectedTransient: true,
      code: baseCode,
      message,
    };
  }

  // Network, offline, and transient connection handshake errors are retryable without console.error noise.
  if (
    baseCode === 'unavailable' ||
    baseCode === 'deadline-exceeded' ||
    baseCode === 'aborted' ||
    baseCode === 'cancelled' ||
    lowerMsg.includes('client is offline') ||
    lowerMsg.includes('unavailable') ||
    lowerMsg.includes('network') ||
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('internet_disconnected') ||
    lowerMsg.includes('timeout') ||
    lowerMsg.includes('timed out')
  ) {
    return {
      category: 'network_transient',
      connectionStatus: 'offline',
      retryable: true,
      isExpectedTransient: true,
      code: baseCode || 'unavailable',
      message,
    };
  }

  // Firebase internal / configuration / precondition errors must fail closed and surface visibly.
  if (
    baseCode === 'internal' ||
    baseCode === 'data-loss' ||
    baseCode === 'failed-precondition' ||
    baseCode === 'invalid-argument' ||
    baseCode === 'resource-exhausted' ||
    baseCode === 'unimplemented' ||
    baseCode === 'out-of-range' ||
    baseCode === 'already-exists'
  ) {
    return {
      category: 'firebase_internal',
      connectionStatus: 'offline',
      retryable: false,
      isExpectedTransient: false,
      code: baseCode,
      message,
    };
  }

  // Unknown errors must NEVER be classified as 'online'.
  return {
    category: 'unknown',
    connectionStatus: 'offline',
    retryable: false,
    isExpectedTransient: false,
    code: baseCode || 'unknown',
    message,
  };
}

export interface TestFirestoreConnectionDeps {
  isConfigured: boolean;
  isNavigatorOnline?: () => boolean;
  probeServer: () => Promise<void>;
  retryDelaysMs?: number[];
  wait?: (ms: number) => Promise<void>;
  onErrorLog?: (message: string, detail?: unknown) => void;
}

export async function testFirestoreConnectionWithDeps(
  deps: TestFirestoreConnectionDeps
): Promise<FirestoreConnectionStatus> {
  if (!deps.isConfigured) return 'unconfigured';
  if (deps.isNavigatorOnline && deps.isNavigatorOnline() === false) {
    return 'offline';
  }

  const retryDelays = deps.retryDelaysMs ?? [900, 1800];
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const logError = deps.onErrorLog ?? ((msg: string, detail?: unknown) => console.error(msg, detail));

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    try {
      await deps.probeServer();
      return 'online';
    } catch (error) {
      const classification = classifyFirestoreProbeError(error);
      if (classification.connectionStatus === 'online') {
        return 'online';
      }

      if (!classification.retryable) {
        if (!classification.isExpectedTransient) {
          logError(
            `فشل فحص الاتصال بـ Firestore (${classification.category}: ${classification.code}).`,
            error
          );
        }
        return 'offline';
      }

      const hasNextAttempt = attempt < retryDelays.length;
      if (!hasNextAttempt) {
        if (!classification.isExpectedTransient) {
          logError(
            `تعذر الاتصال بـ Firestore بعد ${retryDelays.length + 1} محاولات (${classification.category}: ${classification.code}).`,
            error
          );
        }
        return 'offline';
      }

      await wait(retryDelays[attempt]);
    }
  }

  return 'offline';
}

export async function testFirestoreConnection(): Promise<FirestoreConnectionStatus> {
  return testFirestoreConnectionWithDeps({
    isConfigured: Boolean(dbInstance),
    isNavigatorOnline: () =>
      typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    probeServer: async () => {
      await getDocFromServer(doc(dbInstance!, 'test', 'connection'));
    },
    retryDelaysMs: [900, 1800],
  });
}
