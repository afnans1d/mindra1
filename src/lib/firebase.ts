import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import {
  deleteObject,
  getStorage,
  listAll,
  ref as storageRef,
  type FirebaseStorage,
  type StorageReference,
} from 'firebase/storage';
import { AccountDeletionStageError } from './accountDeletionState';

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
export const firebaseFirestoreDatabaseId = firebaseConfig.firestoreDatabaseId;

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let storageInstance: FirebaseStorage | null = null;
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
  if (firebaseConfig.storageBucket) {
    try {
      storageInstance = getStorage(appInstance);
    } catch {
      storageInstance = null;
    }
  }

  googleProviderInstance = new GoogleAuthProvider();
  googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
}

export const app = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const storage = storageInstance;
export const googleProvider = googleProviderInstance;

function getStorageErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code || '').toLowerCase();
  }
  return '';
}

export function isStorageNotFoundError(error: unknown): boolean {
  const code = getStorageErrorCode(error);
  return code === 'storage/object-not-found' || code.endsWith('/object-not-found');
}

export function hasUserStorageFileReference(
  photoUrl: string | null | undefined,
  uid: string
): boolean {
  if (!photoUrl || !uid) return false;
  return (
    (photoUrl.includes('firebasestorage.googleapis.com') || photoUrl.startsWith('gs://')) &&
    (photoUrl.includes(`/users/${uid}`) || photoUrl.includes(`users%2F${uid}`))
  );
}

function toStorageStageError(error: unknown, targetPath: string): AccountDeletionStageError {
  if (error instanceof AccountDeletionStageError) return error;
  const code = getStorageErrorCode(error) || 'storage/unknown';
  if (code.includes('unauthorized') || code.includes('permission-denied')) {
    return new AccountDeletionStageError(
      'storage',
      code,
      `لا تملك صلاحية الوصول إلى ملفات التخزين أو حذفها في المسار (${targetPath}).`
    );
  }
  if (code.includes('unauthenticated')) {
    return new AccountDeletionStageError(
      'storage',
      code,
      `جلسة المصادقة غير صالحة لحذف ملفات التخزين في المسار (${targetPath}). أعد تسجيل الدخول واستكمل الحذف.`
    );
  }
  if (code.includes('bucket-not-found')) {
    return new AccountDeletionStageError(
      'storage',
      code,
      `حاوية Firebase Storage غير موجودة أو غير مهيأة للمسار (${targetPath}).`
    );
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new AccountDeletionStageError(
    'storage',
    code,
    `تعذر حذف ملفات التخزين في المسار (${targetPath}): ${detail}`
  );
}

export interface StorageDeleteOps<TRef> {
  createRef: (pathOrUrl: string) => TRef;
  listAll: (folderRef: TRef) => Promise<{ items: TRef[]; prefixes: TRef[] }>;
  deleteObject: (itemRef: TRef) => Promise<void>;
  getPath?: (itemRef: TRef) => string;
}

async function deleteStoragePrefixRecursiveWithOps<TRef>(
  folderRef: TRef,
  folderPath: string,
  ops: StorageDeleteOps<TRef>
): Promise<number> {
  let listing: { items: TRef[]; prefixes: TRef[] };
  try {
    listing = await ops.listAll(folderRef);
  } catch (err) {
    // Only object-not-found means the folder genuinely does not exist; unauthorized/unauthenticated MUST fail
    if (isStorageNotFoundError(err)) {
      return 0;
    }
    throw toStorageStageError(err, folderPath);
  }

  let deletedCount = 0;
  for (const itemRef of listing.items) {
    const itemPath = ops.getPath ? ops.getPath(itemRef) : folderPath;
    try {
      await ops.deleteObject(itemRef);
      deletedCount += 1;
    } catch (err) {
      if (!isStorageNotFoundError(err)) {
        throw toStorageStageError(err, itemPath);
      }
    }
  }

  for (const subPrefix of listing.prefixes) {
    const subPath = ops.getPath ? ops.getPath(subPrefix) : folderPath;
    deletedCount += await deleteStoragePrefixRecursiveWithOps(subPrefix, subPath, ops);
  }

  return deletedCount;
}

export async function deleteUserStorageWithOps<TRef>(
  uid: string,
  photoUrl: string | null | undefined,
  ops: StorageDeleteOps<TRef>
): Promise<{ deletedCount: number }> {
  if (!uid) return { deletedCount: 0 };

  let deletedCount = await deleteStoragePrefixRecursiveWithOps(
    ops.createRef(`users/${uid}`),
    `users/${uid}`,
    ops
  );

  // Only delete profile photoURL if it explicitly points to THIS user's Firebase Storage folder
  if (hasUserStorageFileReference(photoUrl, uid) && photoUrl) {
    try {
      await ops.deleteObject(ops.createRef(photoUrl));
      deletedCount += 1;
    } catch (err) {
      if (!isStorageNotFoundError(err)) {
        throw toStorageStageError(err, photoUrl);
      }
    }
  }

  return { deletedCount };
}

export async function deleteUserStorageFiles(
  uid: string,
  photoUrl?: string | null
): Promise<{ deletedCount: number; skippedReason?: string }> {
  if (!uid) return { deletedCount: 0, skippedReason: 'no-uid' };
  const hasExplicitRef = hasUserStorageFileReference(photoUrl, uid);
  if (!firebaseConfig.storageBucket || !storageInstance) {
    if (hasExplicitRef) {
      throw new AccountDeletionStageError(
        'storage',
        'storage/not-initialized',
        'تعذر تهيئة خدمة Firebase Storage لحذف ملف الصورة المرتبط بالحساب.'
      );
    }
    return { deletedCount: 0, skippedReason: 'storage-not-configured' };
  }

  const activeStorage = storageInstance;
  try {
    return await deleteUserStorageWithOps<StorageReference>(uid, photoUrl, {
      createRef: (pathOrUrl) => storageRef(activeStorage, pathOrUrl),
      listAll: (folderRef) => listAll(folderRef),
      deleteObject: (itemRef) => deleteObject(itemRef),
      getPath: (itemRef) => itemRef.fullPath || itemRef.toString(),
    });
  } catch (err) {
    // On Firebase Spark free plan, Storage may not be provisioned/enabled when no files exist in Storage.
    // Never block account deletion if the app has no Storage files for this user unless session is unauthenticated or offline.
    if (err instanceof AccountDeletionStageError && !hasExplicitRef) {
      const code = (err.code || '').toLowerCase();
      if (
        code.includes('bucket-not-found') ||
        code.includes('object-not-found') ||
        code.includes('retry-limit-exceeded') ||
        code.includes('unauthorized') ||
        code.includes('unknown')
      ) {
        return { deletedCount: 0, skippedReason: code };
      }
    }
    throw err;
  }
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
