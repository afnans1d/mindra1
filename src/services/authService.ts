import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  AccountDeletionStageError,
  clearAccountDeletionState,
  createInitialAccountDeletionState,
  findRecoverableAccountDeletionState,
  getAccountDeletionLockDocPath,
  getDeletionStateStorageKey,
  readAccountDeletionState,
  toAccountDeletionStateFromLock,
  tryWriteAccountDeletionState,
  writeAccountDeletionState,
  type AccountDeletionState,
  type DeletionStageKey,
} from '../lib/accountDeletionState';
import {
  assertNoLegacyStorageReferences,
  auth,
  db,
  ensureFirestoreOnline,
  findLegacyStorageReferences,
  findLegacyStorageReferencesInValue,
  googleProvider,
  type LegacyStorageReferenceMatch,
} from '../lib/firebase';
import {
  acquireOrAdvanceUidDeletionLock,
  deleteUidDeletionLockAfterUserRemoved,
  getUidDeletionLockFromServer,
  updateUidDeletionLockProgress,
  type UidDeletionLockRecord,
} from './accountDeletionService';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { DEFAULT_COLOR_THEME } from '../lib/themePalettes';
import {
  clearAllMindraBrowserData,
  clearAndVerifyAllLocalBrowserData,
  clearMindraIndexedDbAndCaches,
  clearUserLocalStore,
  setActiveStorageUid,
} from '../lib/sync/offlineStore';
import {
  buildMissingLegacyUserFieldsPatch,
  sanitizeLegacyPreferences,
} from './legacyProfileHelper';
import {
  hasFullAppAccess,
  type AccountStatus,
  type LicenseStatus,
  type LicenseType,
  type UserPreferences,
  type UserProfile,
} from '../types/user';

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'light',
  locale: 'ar',
  weekStartsOn: 6, // Saturday default for Arabic calendar
  colorTheme: DEFAULT_COLOR_THEME,
};

function timestampToIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return undefined;
}

function isOfflineOrUnavailableError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    code.includes('unavailable') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable')
  );
}

export function syncLocalDeletionMirrorFromLock(
  lock: UidDeletionLockRecord,
  email?: string
): AccountDeletionState {
  const existing = readAccountDeletionState(lock.uid);
  const mirror = toAccountDeletionStateFromLock(
    { ...lock, email: email || existing?.email || '' },
    existing
  );
  tryWriteAccountDeletionState(mirror, 'permissionCheck');
  return mirror;
}

export async function signInWithGoogle(): Promise<User> {
  if (!auth || !googleProvider) {
    throw new Error('إعدادات Firebase غير مكتملة بعد.');
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const pendingDeletion = findRecoverableAccountDeletionState();
  if (pendingDeletion && pendingDeletion.status !== 'completed') {
    throw new AccountDeletionStageError(
      'auth',
      'auth/unresolved-deletion-state',
      'توجد عملية حذف حساب غير مكتملة على هذا المتصفح حاليًا؛ استكملها أو نفّذ تنظيف المتصفح قبل إنشاء حساب جديد من نفس المتصفح.',
      cloneDeletionState(pendingDeletion)
    );
  }
  if (!auth) throw new Error('إعدادات Firebase غير مكتملة بعد.');

  const trimmedEmail = email.trim();
  const trimmedName = displayName.trim().slice(0, 80);
  const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
  if (trimmedName) {
    await updateProfile(cred.user, { displayName: trimmedName });
  }
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  if (!auth) throw new Error('إعدادات Firebase غير مكتملة بعد.');
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function sendPasswordReset(email: string): Promise<void> {
  if (!auth) throw new Error('إعدادات Firebase غير مكتملة بعد.');
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function reloadCurrentUser(user: User): Promise<User> {
  await reload(user);
  return auth?.currentUser ?? user;
}

export async function signOutUser(uid?: string): Promise<void> {
  if (uid) {
    clearUserLocalStore(uid);
  }
  clearAllMindraBrowserData();
  setActiveStorageUid(null);
  if (auth) {
    await signOut(auth);
  }
  await clearMindraIndexedDbAndCaches();
}

function parsePreferencesFromDoc(data: Record<string, unknown>): UserPreferences {
  return sanitizeLegacyPreferences(data.preferences);
}

export function mapDocToUserProfile(
  user: User,
  data: Record<string, unknown>
): UserProfile {
  const prefs = parsePreferencesFromDoc(data);
  const nextDisplayName = String(data.displayName || user.displayName || '').slice(0, 80);
  const nextPhotoURL = String(user.photoURL || data.photoURL || '').slice(0, 1000);
  const nextEmail = String(user.email || data.email || '').slice(0, 254);

  const hasStatusField = typeof data.accountStatus === 'string';
  const accountStatus: AccountStatus =
    data.accountStatus === 'approved' ||
    data.accountStatus === 'rejected' ||
    data.accountStatus === 'suspended'
      ? data.accountStatus
      : 'pending';
  const licenseType: LicenseType = data.licenseType === 'lifetime' ? 'lifetime' : 'none';
  const licenseStatus: LicenseStatus =
    data.licenseStatus === 'active' || data.licenseStatus === 'revoked'
      ? data.licenseStatus
      : 'inactive';

  return {
    uid: user.uid,
    displayName: nextDisplayName,
    email: nextEmail,
    photoURL: nextPhotoURL,
    preferences: prefs,
    accountStatus: hasStatusField ? accountStatus : 'pending',
    licenseType: hasStatusField ? licenseType : 'none',
    licenseStatus: hasStatusField ? licenseStatus : 'inactive',
    reviewedAt: timestampToIso(data.reviewedAt) ?? null,
    reviewedBy: String(data.reviewedBy || ''),
    reviewNote: String(data.reviewNote || ''),
    isLegacyUnmigrated: !hasStatusField,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export interface EnsureUserProfileResult {
  profile: UserProfile;
  isNewAccount: boolean;
}

export async function ensureUserProfile(user: User): Promise<EnsureUserProfileResult> {
  if (!db) {
    throw new Error('قاعدة البيانات غير مهيأة بعد.');
  }
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  // Check UID-scoped Firestore deletion lock BEFORE reading/creating /users/{uid}
  if (user.emailVerified) {
    try {
      const activeLock = await getUidDeletionLockFromServer(user.uid);
      if (activeLock) {
        const mirror = syncLocalDeletionMirrorFromLock(activeLock, user.email || '');
        throw new AccountDeletionStageError(
          'permissionCheck',
          'auth/unresolved-deletion-state',
          'توجد عملية حذف حساب جارية لهذا الحساب؛ يُمنع فتح التطبيق أو تعديل البيانات حتى إتمام الحذف.',
          cloneDeletionState(mirror)
        );
      }
    } catch (lockErr) {
      if (lockErr instanceof AccountDeletionStageError) throw lockErr;
      // If offline during initial probe, defer to Firestore cache/profile read below
    }
  }

  let snap;
  try {
    try {
      snap = await getDocFromServer(ref);
    } catch (serverErr) {
      if (!isOfflineOrUnavailableError(serverErr)) throw serverErr;
      snap = await getDoc(ref);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('client is offline') || msg.includes('unavailable')) {
      try {
        await ensureFirestoreOnline();
        await new Promise((resolve) => setTimeout(resolve, 450));
        snap = await getDoc(ref);
      } catch (retryError) {
        handleFirestoreError(retryError, OperationType.GET, path);
      }
    } else {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  if (snap.exists()) {
    const data = snap.data() as Record<string, unknown>;
    const mapped = mapDocToUserProfile(user, data);

    // One-time safe backfill for legacy user accounts strictly to pending/inactive
    if (mapped.isLegacyUnmigrated && user.emailVerified) {
      try {
        const missingPatch = buildMissingLegacyUserFieldsPatch({
          uid: user.uid,
          rawData: data,
          fallbackDisplayName: mapped.displayName,
          fallbackEmail: mapped.email,
          fallbackPhotoURL: mapped.photoURL,
        });
        await updateDoc(ref, {
          ...missingPatch,
          accountStatus: 'pending',
          licenseType: 'none',
          licenseStatus: 'inactive',
          reviewedAt: null,
          reviewedBy: '',
          reviewNote: '',
          updatedAt: serverTimestamp(),
        });
        mapped.isLegacyUnmigrated = false;
      } catch {
        // Keep mapped pending/inactive state even if offline
      }
    }

    if (
      user.emailVerified &&
      hasFullAppAccess(user, mapped) &&
      (mapped.photoURL !== String(data.photoURL || '') ||
        mapped.email !== String(data.email || ''))
    ) {
      try {
        await updateDoc(ref, {
          displayName: mapped.displayName,
          photoURL: mapped.photoURL,
          email: mapped.email,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }

    return {
      profile: mapped,
      isNewAccount: false,
    };
  }

  // Only create profile once email is verified (required by Firestore security rules)
  const fallbackProfile: UserProfile = {
    uid: user.uid,
    displayName: (user.displayName || '').slice(0, 80),
    email: (user.email || '').slice(0, 254),
    photoURL: (user.photoURL || '').slice(0, 1000),
    preferences: DEFAULT_PREFERENCES,
    accountStatus: 'pending',
    licenseType: 'none',
    licenseStatus: 'inactive',
    reviewedAt: null,
    reviewedBy: '',
    reviewNote: '',
  };

  if (!user.emailVerified) {
    return { profile: fallbackProfile, isNewAccount: false };
  }

  const pendingDeletion = getPendingAccountDeletionState(user.uid);
  if (
    pendingDeletion &&
    pendingDeletion.status !== 'completed' &&
    (pendingDeletion.stages.firestore === 'succeeded' ||
      pendingDeletion.stages.auth === 'running' ||
      pendingDeletion.stages.auth === 'succeeded' ||
      pendingDeletion.cloudLockStatus === 'cloud_deleted')
  ) {
    throw new AccountDeletionStageError(
      'auth',
      'auth/unresolved-deletion-state',
      'توجد عملية حذف حساب غير مكتملة لهذا الحساب؛ يُمنع إعادة إنشاء مستند الحساب في Firestore قبل استكمال الحذف.',
      cloneDeletionState(pendingDeletion)
    );
  }

  // Re-verify server lock directly before creating a new /users/{uid} document
  const serverLock = await getUidDeletionLockFromServer(user.uid);
  if (serverLock) {
    const mirror = syncLocalDeletionMirrorFromLock(serverLock, user.email || '');
    throw new AccountDeletionStageError(
      'permissionCheck',
      'auth/unresolved-deletion-state',
      'توجد عملية حذف سابقة جارية لهذا الحساب؛ يُمنع إعادة إنشاء الملف الشخصي قبل إكمال الحذف.',
      cloneDeletionState(mirror)
    );
  }

  try {
    await setDoc(ref, {
      uid: user.uid,
      displayName: fallbackProfile.displayName,
      email: fallbackProfile.email,
      photoURL: fallbackProfile.photoURL,
      preferences: DEFAULT_PREFERENCES,
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
      reviewedAt: null,
      reviewedBy: '',
      reviewNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return { profile: fallbackProfile, isNewAccount: true };
}

export function subscribeUserProfile(
  user: User,
  onProfile: (profile: UserProfile) => void,
  onError?: (error: unknown) => void,
  onDeleted?: () => void
): () => void {
  if (!db) return () => {};
  const ref = doc(db, 'users', user.uid);
  let sawExistingDoc = false;
  return onSnapshot(
    ref,
    (snap) => {
      const { fromCache } = snap.metadata;
      if (!snap.exists()) {
        if (sawExistingDoc && !fromCache) {
          onDeleted?.();
        }
        return;
      }
      sawExistingDoc = true;
      onProfile(mapDocToUserProfile(user, snap.data() as Record<string, unknown>));
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function updateUserDisplayName(user: User, displayName: string): Promise<string> {
  const cleanName = displayName.trim().slice(0, 80);
  await updateProfile(user, { displayName: cleanName });

  if (db) {
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: cleanName,
        email: (user.email || '').slice(0, 254),
        photoURL: (user.photoURL || '').slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
  return cleanName;
}

export async function updateUserPreferences(
  uid: string,
  preferences: UserPreferences
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferences,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const RECENT_LOGIN_WINDOW_MS = 4 * 60 * 1000;

function getAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code || '');
  }
  return '';
}

function isSessionLikelyStaleForDelete(user: User): boolean {
  const lastSignInMs = user.metadata.lastSignInTime
    ? Date.parse(user.metadata.lastSignInTime)
    : 0;
  if (!lastSignInMs || Number.isNaN(lastSignInMs)) return true;
  return Date.now() - lastSignInMs > RECENT_LOGIN_WINDOW_MS;
}

function extractDeletionErrorInfo(error: unknown): { code: string; message: string } {
  if (error instanceof AccountDeletionStageError) {
    return { code: error.code || 'unknown', message: error.message };
  }
  const directCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error);

  if (directCode) {
    return { code: directCode, message: rawMessage };
  }

  let parsedMessage = rawMessage;
  if (rawMessage.startsWith('{') && rawMessage.includes('"error"')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error) {
        parsedMessage = parsed.error;
      }
    } catch {
      // Keep rawMessage
    }
  }

  const lower = parsedMessage.toLowerCase();
  let inferredCode = 'unknown';
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    inferredCode = 'permission-denied';
  } else if (lower.includes('unauthenticated')) {
    inferredCode = 'unauthenticated';
  } else if (lower.includes('unauthorized')) {
    inferredCode = 'storage/unauthorized';
  } else if (lower.includes('offline') || lower.includes('unavailable')) {
    inferredCode = 'unavailable';
  }

  return { code: inferredCode, message: parsedMessage };
}

export function getPendingAccountDeletionState(uid: string): AccountDeletionState | null {
  const saved = readAccountDeletionState(uid);
  if (!saved || saved.status === 'completed') return null;
  if (
    saved.status === 'failed' ||
    saved.cloudLockStatus === 'cloud_deleted' ||
    saved.stages.permissionCheck === 'succeeded' ||
    saved.stages.firestore === 'succeeded' ||
    saved.stages.auth === 'running' ||
    saved.stages.auth === 'succeeded'
  ) {
    return saved;
  }
  return null;
}

export interface AccountDeletionPipelineDeps {
  uid: string;
  email?: string;
  shouldDeleteCloudData: boolean;
  initialState?: AccountDeletionState | null;
  onStateChange?: (state: AccountDeletionState) => void;
  persistState?: (state: AccountDeletionState) => void;
  reauthenticateFirst: () => Promise<void>;
  verifyDeletePermissions?: (context: { isResumeAfterFirestore: boolean }) => Promise<void>;
  initCloudDeletionLock?: () => Promise<UidDeletionLockRecord | null>;
  deleteCloudCollectionsAndProfile: () => Promise<void>;
  deleteStorageFiles: () => Promise<void>;
  deleteAuthAccount: () => Promise<void>;
  clearLocalData: () => Promise<void>;
  signOutAfterDelete: () => Promise<void>;
}

function cloneDeletionState(state: AccountDeletionState): AccountDeletionState {
  return {
    ...state,
    stages: { ...state.stages },
    history: state.history.map((entry) => ({ ...entry })),
  };
}

/**
 * Deterministic, resumable, Client-SDK-only account deletion pipeline (Firebase Spark):
 * 1. Check online state & notify data layer to stop background writes/timers immediately.
 * 2. Re-authenticate upfront using the original sign-in provider.
 * 3. Create/advance UID-scoped Firestore deletion lock (`users/{uid}/accountDeletion/state`).
 * 4. Fail-closed check for any legacy Firebase Storage URLs before deleting cloud data.
 * 5. Drain all 7 managed user Firestore subcollections in <=400-doc batches, verify empty, delete `/users/{uid}`, and mark lock `cloud_deleted`.
 * 6. Re-verify zero legacy Storage URLs in active session before closing Auth.
 * 7. Delete `users/{uid}/accountDeletion/state` (allowed only after `/users/{uid}` is deleted), then delete Firebase Auth user (`deleteUser`).
 * 8. Wipe & verify local browser storage/IndexedDB/Caches and sign out cleanly.
 */
export async function executeAccountDeletionPipeline(
  deps: AccountDeletionPipelineDeps
): Promise<AccountDeletionState> {
  const persist = (snapshot: AccountDeletionState, stageForError?: DeletionStageKey) => {
    const cloned = cloneDeletionState(snapshot);
    if (deps.persistState) {
      deps.persistState(cloned);
    } else {
      writeAccountDeletionState(cloned, stageForError ?? 'permissionCheck');
    }
    deps.onStateChange?.(cloned);
  };

  const persistBestEffortOnError = (
    snapshot: AccountDeletionState,
    stageForError: DeletionStageKey
  ) => {
    const cloned = cloneDeletionState(snapshot);
    try {
      if (deps.persistState) {
        deps.persistState(cloned);
      } else {
        writeAccountDeletionState(cloned, stageForError);
      }
    } catch {
      // Preserve primary stage error
    } finally {
      deps.onStateChange?.(cloned);
    }
  };

  const state: AccountDeletionState =
    deps.initialState &&
    deps.initialState.uid === deps.uid &&
    deps.initialState.status !== 'completed'
      ? {
          ...cloneDeletionState(deps.initialState),
          status: 'in_progress',
          failedStage: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          updatedAt: new Date().toISOString(),
        }
      : createInitialAccountDeletionState(deps.uid, deps.email || '');

  const firstUnfinishedStage =
    (
      ['reauth', 'permissionCheck', 'firestore', 'storage', 'auth', 'localCleanup'] as DeletionStageKey[]
    ).find((s) => state.stages[s] !== 'succeeded') ?? 'reauth';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const now = new Date().toISOString();
    state.status = 'failed';
    state.failedStage = firstUnfinishedStage;
    state.lastErrorCode = 'unavailable';
    state.lastErrorMessage = 'client is offline';
    state.updatedAt = now;
    state.stages[firstUnfinishedStage] = 'failed';
    state.history.push({
      stage: firstUnfinishedStage,
      status: 'failed',
      at: now,
      errorCode: 'unavailable',
      errorMessage: 'client is offline',
    });
    persistBestEffortOnError(state, firstUnfinishedStage);
    throw new AccountDeletionStageError(
      firstUnfinishedStage,
      'unavailable',
      'الاتصال بالإنترنت غير متاح حاليًا (client is offline). تحقّق من الشبكة ثم استكمل الحذف.',
      cloneDeletionState(state)
    );
  }

  persist(state, firstUnfinishedStage);

  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('mindra:before-account-delete', { detail: { uid: deps.uid } })
    );
  }

  const runStage = async (
    stage: DeletionStageKey,
    skipIfAlreadySucceeded: boolean,
    fn: () => Promise<void>
  ): Promise<void> => {
    if (skipIfAlreadySucceeded && state.stages[stage] === 'succeeded') {
      return;
    }

    const startAt = new Date().toISOString();
    state.stages[stage] = 'running';
    state.updatedAt = startAt;
    state.history.push({ stage, status: 'running', at: startAt });
    persist(state, stage);

    try {
      await fn();
    } catch (err) {
      const failAt = new Date().toISOString();
      const { code, message } = extractDeletionErrorInfo(err);
      const reportedStage =
        err instanceof AccountDeletionStageError && code === 'storage/legacy-files-present-spark'
          ? err.stage
          : stage;
      state.status = 'failed';
      state.failedStage = reportedStage;
      state.lastErrorCode = code;
      state.lastErrorMessage = message;
      state.updatedAt = failAt;
      if (reportedStage !== stage && state.stages[stage] === 'running') {
        state.stages[stage] = 'pending';
      }
      state.stages[reportedStage] = 'failed';
      state.history.push({
        stage: reportedStage,
        status: 'failed',
        at: failAt,
        errorCode: code,
        errorMessage: message,
      });
      persistBestEffortOnError(state, reportedStage);

      if (err instanceof AccountDeletionStageError && err.stage === reportedStage) {
        throw new AccountDeletionStageError(
          reportedStage,
          err.code,
          err.message,
          cloneDeletionState(state)
        );
      }
      throw new AccountDeletionStageError(reportedStage, code, message, cloneDeletionState(state));
    }

    const doneAt = new Date().toISOString();
    state.stages[stage] = 'succeeded';
    state.updatedAt = doneAt;
    state.history.push({ stage, status: 'succeeded', at: doneAt });
    try {
      persist(state, stage);
    } catch (persistErr) {
      const { code, message } = extractDeletionErrorInfo(persistErr);
      state.status = 'failed';
      state.failedStage = stage;
      state.lastErrorCode = code;
      state.lastErrorMessage = message;
      deps.onStateChange?.(cloneDeletionState(state));
      if (persistErr instanceof AccountDeletionStageError) {
        throw new AccountDeletionStageError(
          stage,
          persistErr.code,
          persistErr.message,
          cloneDeletionState(state)
        );
      }
      throw new AccountDeletionStageError(stage, code, message, cloneDeletionState(state));
    }
  };

  await runStage('reauth', false, deps.reauthenticateFirst);

  const isResumeAfterFirestore = state.stages.firestore === 'succeeded';
  await runStage('permissionCheck', false, async () => {
    if (deps.verifyDeletePermissions) {
      await deps.verifyDeletePermissions({ isResumeAfterFirestore });
    }
    if (deps.initCloudDeletionLock) {
      const lock = await deps.initCloudDeletionLock();
      if (lock) {
        state.lockPath = getAccountDeletionLockDocPath(deps.uid);
        state.cloudLockStatus = lock.status;
        if (lock.status === 'cloud_deleted') {
          state.stages.firestore = 'succeeded';
        }
        persist(state, 'permissionCheck');
      }
    }
  });

  await runStage('firestore', true, async () => {
    if (deps.shouldDeleteCloudData && state.cloudLockStatus !== 'cloud_deleted') {
      await deps.deleteCloudCollectionsAndProfile();
    }
    if (state.stages.firestore !== 'succeeded') {
      state.cloudLockStatus = 'cloud_deleted';
    }
  });

  await runStage('storage', true, async () => {
    await deps.deleteStorageFiles();
  });

  if (state.stages.firestore !== 'succeeded' || state.stages.storage !== 'succeeded') {
    throw new AccountDeletionStageError(
      'auth',
      'precondition-failed',
      'لا يمكن حذف حساب المصادقة قبل التأكد من حذف بيانات Firestore وملفات Storage بالكامل.',
      cloneDeletionState(state)
    );
  }

  await runStage('auth', true, async () => {
    await deps.deleteAuthAccount();
    state.authVerificationSource = 'client_sdk';
  });

  if (
    state.stages.firestore !== 'succeeded' ||
    state.stages.storage !== 'succeeded' ||
    state.stages.auth !== 'succeeded'
  ) {
    throw new AccountDeletionStageError(
      'localCleanup',
      'precondition-failed',
      'لا يمكن مسح البيانات المحلية قبل اكتمال حذف السحابة وحذف حساب المصادقة.',
      cloneDeletionState(state)
    );
  }

  const cleanupStartAt = new Date().toISOString();
  state.stages.localCleanup = 'running';
  state.updatedAt = cleanupStartAt;
  state.history.push({ stage: 'localCleanup', status: 'running', at: cleanupStartAt });
  persist(state, 'localCleanup');

  try {
    await deps.clearLocalData();
    const cleanupDoneAt = new Date().toISOString();
    state.stages.localCleanup = 'succeeded';
    state.status = 'completed';
    state.failedStage = null;
    state.lastErrorCode = null;
    state.lastErrorMessage = null;
    state.updatedAt = cleanupDoneAt;
    state.history.push({ stage: 'localCleanup', status: 'succeeded', at: cleanupDoneAt });
    deps.onStateChange?.(cloneDeletionState(state));
  } catch (err) {
    const failAt = new Date().toISOString();
    const { code, message } = extractDeletionErrorInfo(err);
    state.status = 'failed';
    state.failedStage = 'localCleanup';
    state.lastErrorCode = code;
    state.lastErrorMessage = message;
    state.updatedAt = failAt;
    state.stages.localCleanup = 'failed';
    state.history.push({
      stage: 'localCleanup',
      status: 'failed',
      at: failAt,
      errorCode: code,
      errorMessage: message,
    });
    persistBestEffortOnError(state, 'localCleanup');

    if (err instanceof AccountDeletionStageError && err.stage === 'localCleanup') {
      throw new AccountDeletionStageError(
        'localCleanup',
        err.code,
        err.message,
        cloneDeletionState(state)
      );
    }
    throw new AccountDeletionStageError('localCleanup', code, message, cloneDeletionState(state));
  }

  await deps.signOutAfterDelete();
  return cloneDeletionState(state);
}

const ALL_USER_MANAGED_SUBCOLLECTIONS = [
  'habitEntries',
  'habits',
  'notes',
  'dailyMetrics',
  'monthlyGoals',
  'appState',
  'devices',
] as const;

export function inspectAccountLegacyStorageReferences(params: {
  authPhotoUrl?: string | null;
  userDocData?: Record<string, unknown> | null;
  bannerDocData?: Record<string, unknown> | null;
  calendarDocData?: Record<string, unknown> | null;
  subcollectionDocs?: Array<{ path: string; data: Record<string, unknown> }>;
}): LegacyStorageReferenceMatch[] {
  const matches: LegacyStorageReferenceMatch[] = [
    ...findLegacyStorageReferences([{ field: 'auth.photoURL', value: params.authPhotoUrl }]),
  ];

  if (params.userDocData) {
    matches.push(...findLegacyStorageReferencesInValue('users', params.userDocData));
  }
  if (params.bannerDocData) {
    matches.push(
      ...findLegacyStorageReferencesInValue('appState.heroBanner', params.bannerDocData)
    );
  }
  if (params.calendarDocData) {
    matches.push(
      ...findLegacyStorageReferencesInValue('appState.calendarPlanner', params.calendarDocData)
    );
  }
  if (params.subcollectionDocs) {
    for (const entry of params.subcollectionDocs) {
      matches.push(...findLegacyStorageReferencesInValue(entry.path, entry.data));
    }
  }
  return matches;
}

async function verifyNoLegacyStorageReferencesOnServer(
  uid: string,
  authPhotoUrl: string | null | undefined,
  stage: 'permissionCheck' | 'storage'
): Promise<void> {
  const candidates: {
    authPhotoUrl?: string | null;
    userDocData?: Record<string, unknown> | null;
    bannerDocData?: Record<string, unknown> | null;
    calendarDocData?: Record<string, unknown> | null;
    subcollectionDocs: Array<{ path: string; data: Record<string, unknown> }>;
  } = {
    authPhotoUrl,
    subcollectionDocs: [],
  };

  if (db) {
    const database = db;
    const [userSnap, bannerSnap, calendarSnap, ...subSnaps] = await Promise.all([
      getDocFromServer(doc(database, 'users', uid)),
      getDocFromServer(doc(database, 'users', uid, 'appState', 'heroBanner')),
      getDocFromServer(doc(database, 'users', uid, 'appState', 'calendarPlanner')),
      ...ALL_USER_MANAGED_SUBCOLLECTIONS.map((colName) =>
        getDocsFromServer(collection(database, 'users', uid, colName))
      ),
    ]);
    candidates.userDocData = userSnap.exists()
      ? (userSnap.data() as Record<string, unknown>)
      : null;
    candidates.bannerDocData = bannerSnap.exists()
      ? (bannerSnap.data() as Record<string, unknown>)
      : null;
    candidates.calendarDocData = calendarSnap.exists()
      ? (calendarSnap.data() as Record<string, unknown>)
      : null;

    const seenDocPaths = new Set<string>([
      'appState/heroBanner',
      'appState/calendarPlanner',
    ]);
    ALL_USER_MANAGED_SUBCOLLECTIONS.forEach((colName, idx) => {
      const snap = subSnaps[idx];
      if (!snap) return;
      for (const docSnap of snap.docs) {
        const relPath = `${colName}/${docSnap.id}`;
        if (seenDocPaths.has(relPath)) continue;
        seenDocPaths.add(relPath);
        candidates.subcollectionDocs.push({
          path: relPath,
          data: docSnap.data() as Record<string, unknown>,
        });
      }
    });
  }

  const legacyMatches = inspectAccountLegacyStorageReferences(candidates);
  assertNoLegacyStorageReferences(legacyMatches, stage);
}

const DETERMINISTIC_APP_STATE_KEYS = ['heroBanner', 'calendarPlanner'] as const;

async function deleteAllUserCloudDataFromServer(uid: string): Promise<void> {
  if (!db) {
    throw new Error('قاعدة البيانات غير مهيأة بعد.');
  }
  const database = db;
  await ensureFirestoreOnline();

  // Delete ALL documents across all 7 managed user subcollections without filtering by userId
  // so legacy or malformed documents lacking userId cannot remain orphaned.
  for (const colName of ALL_USER_MANAGED_SUBCOLLECTIONS) {
    const colPath = `users/${uid}/${colName}`;
    try {
      const colQuery = query(collection(database, 'users', uid, colName), limit(400));
      let completed = false;
      for (let pass = 0; pass < 500; pass += 1) {
        const snap = await getDocsFromServer(colQuery);
        if (snap.empty) {
          completed = true;
          break;
        }
        const batch = writeBatch(database);
        for (const d of snap.docs) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
      if (!completed) {
        throw new Error(`Incomplete deletion for ${colPath}`);
      }

      // Final unfiltered verification pass on server
      const verifyColSnap = await getDocsFromServer(
        query(collection(database, 'users', uid, colName), limit(1))
      );
      if (!verifyColSnap.empty) {
        throw new AccountDeletionStageError(
          'firestore',
          'firestore/delete-incomplete',
          `تبقّت مستندات في المجموعة (${colPath}) بعد تنفيذ الحذف.`
        );
      }

      // Direct deterministic verification & cleanup for appState keys
      if (colName === 'appState') {
        for (const stateKey of DETERMINISTIC_APP_STATE_KEYS) {
          const stateRef = doc(database, 'users', uid, 'appState', stateKey);
          const stateSnap = await getDocFromServer(stateRef);
          if (stateSnap.exists()) {
            await deleteDoc(stateRef);
            const recheckSnap = await getDocFromServer(stateRef);
            if (recheckSnap.exists()) {
              throw new AccountDeletionStageError(
                'firestore',
                'firestore/delete-incomplete',
                `تبقّى مستند الحالة (users/${uid}/appState/${stateKey}) بعد تنفيذ الحذف.`
              );
            }
          }
        }
      }
    } catch (error) {
      if (error instanceof AccountDeletionStageError) throw error;
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
  }

  // Delete main /users/{uid} document AFTER all subcollections are confirmed empty
  const userPath = `users/${uid}`;
  const userRef = doc(database, 'users', uid);
  try {
    const userSnap = await getDocFromServer(userRef);
    if (userSnap.exists()) {
      await deleteDoc(userRef);
    }

    const verifySnap = await getDocFromServer(userRef);
    if (verifySnap.exists()) {
      throw new AccountDeletionStageError(
        'firestore',
        'firestore/delete-incomplete',
        `تعذر تأكيد حذف مستند الحساب الرئيسي (${userPath}).`
      );
    }
  } catch (error) {
    if (error instanceof AccountDeletionStageError) throw error;
    handleFirestoreError(error, OperationType.DELETE, userPath);
  }
}

export async function deleteUserAccountAndData(
  user: User,
  password?: string,
  onStateChange?: (state: AccountDeletionState) => void,
  initialStateOverride?: AccountDeletionState | null
): Promise<AccountDeletionState> {
  let activeUser = auth?.currentUser ?? user;
  const hasPassword = activeUser.providerData.some((p) => p.providerId === 'password');
  const hasGoogle = activeUser.providerData.some((p) => p.providerId === 'google.com');
  const uid = activeUser.uid;
  const initialState = initialStateOverride ?? getPendingAccountDeletionState(uid);
  let resolvedShouldDeleteCloud = Boolean(activeUser.emailVerified);

  return executeAccountDeletionPipeline({
    uid,
    email: activeUser.email || '',
    shouldDeleteCloudData: resolvedShouldDeleteCloud,
    initialState,
    onStateChange,
    reauthenticateFirst: async () => {
      if (password && hasPassword && activeUser.email) {
        const credential = EmailAuthProvider.credential(activeUser.email, password);
        const res = await reauthenticateWithCredential(activeUser, credential);
        activeUser = res.user;
      } else if (hasPassword && !hasGoogle && isSessionLikelyStaleForDelete(activeUser)) {
        const err = new Error('auth/requires-recent-login') as Error & { code: string };
        err.code = 'auth/requires-recent-login';
        throw err;
      } else if (hasGoogle && googleProvider && isSessionLikelyStaleForDelete(activeUser)) {
        const res = await reauthenticateWithPopup(activeUser, googleProvider);
        activeUser = res.user;
      }
      await activeUser.getIdToken(true);
    },
    verifyDeletePermissions: async ({ isResumeAfterFirestore }) => {
      if (!activeUser.emailVerified) {
        // Unverified users cannot write to Firestore per rules (no cloud profile exists)
        resolvedShouldDeleteCloud = false;
        return;
      }
      if (!db) {
        throw new AccountDeletionStageError(
          'permissionCheck',
          'firestore/unconfigured',
          'قاعدة البيانات غير مهيأة حاليًا.'
        );
      }
      // Verify authenticated user matches target UID (ownership check); works even if accountStatus is pending/rejected/suspended or licenseStatus is revoked
      if (activeUser.uid !== uid) {
        throw new AccountDeletionStageError(
          'permissionCheck',
          'auth/user-mismatch',
          'معرّف الجلسة الحالية لا يطابق الحساب المطلوب حذفه.'
        );
      }
      resolvedShouldDeleteCloud = !isResumeAfterFirestore;
    },
    initCloudDeletionLock: async () => {
      if (!activeUser.emailVerified || !db) return null;
      const lock = await acquireOrAdvanceUidDeletionLock(uid, 'permissionCheck');
      if (lock.status === 'cloud_deleted') {
        resolvedShouldDeleteCloud = false;
      }
      return lock;
    },
    deleteCloudCollectionsAndProfile: async () => {
      if (!activeUser.emailVerified || !db) return;
      await updateUidDeletionLockProgress(uid, {
        status: 'in_progress',
        phase: 'firestore',
      }).catch(() => {});

      try {
        if (resolvedShouldDeleteCloud) {
          // Fail-closed BEFORE deleting Firestore docs if any legacy Firebase Storage URL exists in Auth/Firestore
          await verifyNoLegacyStorageReferencesOnServer(uid, activeUser.photoURL, 'storage');
          await deleteAllUserCloudDataFromServer(uid);
        }
        await updateUidDeletionLockProgress(uid, {
          status: 'cloud_deleted',
          phase: 'storage',
        });
      } catch (err) {
        const info = extractDeletionErrorInfo(err);
        await updateUidDeletionLockProgress(uid, {
          status: 'failed',
          phase: err instanceof AccountDeletionStageError && err.stage === 'storage' ? 'storage' : 'firestore',
          failedStage:
            err instanceof AccountDeletionStageError && err.stage === 'storage' ? 'storage' : 'firestore',
          lastErrorCode: info.code,
          lastErrorMessage: info.message,
        }).catch(() => {});
        throw err;
      }
    },
    deleteStorageFiles: async () => {
      // Fail-closed check: never consider Storage deleted or complete account deletion if legacy Firebase Storage URLs exist
      assertNoLegacyStorageReferences(
        inspectAccountLegacyStorageReferences({ authPhotoUrl: activeUser.photoURL }),
        'storage'
      );
      if (activeUser.emailVerified && db) {
        await updateUidDeletionLockProgress(uid, {
          status: 'cloud_deleted',
          phase: 'auth',
        }).catch(() => {});
      }
    },
    deleteAuthAccount: async () => {
      // Remove UID deletion lock right after /users/{uid} & subcollections are verified gone and right before deleteUser(authUser),
      // so no orphan Firestore document remains owned by an unreachable deleted UID.
      if (activeUser.emailVerified && db) {
        await deleteUidDeletionLockAfterUserRemoved(uid);
      }
      try {
        await deleteUser(activeUser);
      } catch (error) {
        const code = getAuthErrorCode(error);
        if (code === 'auth/requires-recent-login' && hasGoogle && googleProvider) {
          const res = await reauthenticateWithPopup(activeUser, googleProvider);
          activeUser = res.user;
          await deleteUser(activeUser);
        } else if (code === 'auth/requires-recent-login' && hasPassword && password && activeUser.email) {
          const credential = EmailAuthProvider.credential(activeUser.email, password);
          const res = await reauthenticateWithCredential(activeUser, credential);
          activeUser = res.user;
          await deleteUser(activeUser);
        } else if (code !== 'auth/user-not-found') {
          throw error;
        }
      }
    },
    clearLocalData: async () => {
      const stateKey = getDeletionStateStorageKey(uid);
      if (auth) {
        await signOut(auth).catch(() => {
          // User already deleted from Auth
        });
      }
      await clearAndVerifyAllLocalBrowserData({ preserveKey: stateKey });
      setActiveStorageUid(null);
      clearAccountDeletionState(uid);
      if (typeof window !== 'undefined') {
        const leftoverState = window.localStorage.getItem(stateKey);
        if (leftoverState !== null) {
          throw new AccountDeletionStageError(
            'localCleanup',
            'local-cleanup/state-key-remained',
            'تعذر إزالة سجل حالة حذف الحساب من LocalStorage.'
          );
        }
      }
    },
    signOutAfterDelete: async () => {
      if (auth) {
        await signOut(auth).catch(() => {});
      }
    },
  });
}

export type AuthAccountVerificationOutcome =
  | 'deleted'
  | 'still_exists'
  | 'unknown_unauthenticated'
  | 'network_error';

export interface AuthAccountVerificationResult {
  outcome: AuthAccountVerificationOutcome;
  user: User | null;
  verificationSource?: 'client_sdk' | null;
  errorCode?: string;
}

export async function verifyAuthAccountDuringRecoveryWithDeps(params: {
  targetUid: string;
  currentUser: User | null;
  reloadUser: (user: User) => Promise<User | null>;
}): Promise<AuthAccountVerificationResult> {
  const { targetUid, currentUser, reloadUser } = params;

  if (!currentUser || currentUser.uid !== targetUid) {
    return {
      outcome: 'unknown_unauthenticated',
      user: null,
      verificationSource: null,
    };
  }

  try {
    const refreshed = await reloadUser(currentUser);
    return {
      outcome: 'still_exists',
      user: refreshed ?? currentUser,
      verificationSource: 'client_sdk',
    };
  } catch (error) {
    const code = getAuthErrorCode(error).toLowerCase();
    const message = error instanceof Error ? error.message.toLowerCase() : '';

    if (code.includes('auth/user-not-found') || message.includes('user-not-found')) {
      return {
        outcome: 'deleted',
        user: null,
        verificationSource: 'client_sdk',
      };
    }

    if (
      code.includes('auth/user-token-expired') ||
      code.includes('auth/user-disabled') ||
      code.includes('auth/invalid-user-token')
    ) {
      return {
        outcome: 'unknown_unauthenticated',
        user: null,
        verificationSource: null,
        errorCode: code,
      };
    }

    return {
      outcome: 'network_error',
      user: currentUser,
      verificationSource: null,
      errorCode: code || 'auth/network-request-failed',
    };
  }
}

export async function verifyCurrentAuthAccountForRecovery(
  targetUid: string,
  candidateUser?: User | null
): Promise<AuthAccountVerificationResult> {
  return verifyAuthAccountDuringRecoveryWithDeps({
    targetUid,
    currentUser: candidateUser ?? auth?.currentUser ?? null,
    reloadUser: reloadCurrentUser,
  });
}

export function applyVerifiedAuthRecoveryOutcome(
  state: AccountDeletionState,
  outcome: AuthAccountVerificationOutcome,
  options?: { verificationSource?: 'client_sdk' | null }
): AccountDeletionState {
  const next = cloneDeletionState(state);
  const now = new Date().toISOString();
  next.updatedAt = now;

  if (outcome === 'deleted') {
    if (options?.verificationSource !== 'client_sdk') {
      next.stages.auth = next.stages.auth === 'succeeded' ? 'running' : next.stages.auth;
      next.authVerificationSource = null;
      next.status = 'failed';
      next.failedStage = 'auth';
      next.lastErrorCode = 'auth/verification-required-signed-out';
      next.lastErrorMessage =
        'تعذر التحقق من حذف حساب المصادقة دون جلسة نشطة في Client SDK.';
      return next;
    }

    next.stages.auth = 'succeeded';
    next.authVerificationSource = 'client_sdk';
    if (next.failedStage === 'auth') {
      next.failedStage = null;
      next.lastErrorCode = null;
      next.lastErrorMessage = null;
    }
    next.status = 'failed';
    next.history.push({
      stage: 'auth',
      status: 'succeeded',
      at: now,
      errorMessage: 'Active session confirmed Firebase Auth account was removed',
    });
    return next;
  }

  if (outcome === 'still_exists') {
    next.stages.auth = 'failed';
    next.authVerificationSource = 'client_sdk';
    next.status = 'failed';
    next.failedStage = 'auth';
    next.lastErrorCode = 'auth/account-still-exists';
    next.lastErrorMessage =
      'حساب المصادقة (Firebase Auth) لا يزال موجودًا ولم يُحذف قبل انقطاع العملية. أعد المصادقة لاستكمال الحذف.';
    next.history.push({
      stage: 'auth',
      status: 'failed',
      at: now,
      errorCode: 'auth/account-still-exists',
      errorMessage: 'Verified on recovery that Firebase Auth account still exists',
    });
    return next;
  }

  return next;
}

export interface InterruptedDeletionRecoveryDeps {
  pendingState: AccountDeletionState;
  probeAuthAccount: () => Promise<AuthAccountVerificationResult>;
  runLocalCleanupOnly: (resolvedState: AccountDeletionState) => Promise<AccountDeletionState>;
  runRemainingDeletionPipeline: (
    resolvedState: AccountDeletionState,
    activeUser: User
  ) => Promise<AccountDeletionState>;
  persistResolvedState?: (state: AccountDeletionState) => void;
  onStateChange?: (state: AccountDeletionState) => void;
}

export async function recoverInterruptedAccountDeletionWithDeps(
  deps: InterruptedDeletionRecoveryDeps
): Promise<AccountDeletionState> {
  const { pendingState } = deps;

  if (
    pendingState.stages.auth === 'succeeded' &&
    pendingState.authVerificationSource === 'client_sdk'
  ) {
    return deps.runLocalCleanupOnly(cloneDeletionState(pendingState));
  }

  if (pendingState.stages.auth === 'running' || pendingState.stages.auth === 'succeeded') {
    const verification = await deps.probeAuthAccount();

    if (verification.outcome === 'deleted' && verification.verificationSource === 'client_sdk') {
      const resolved = applyVerifiedAuthRecoveryOutcome(pendingState, 'deleted', {
        verificationSource: 'client_sdk',
      });
      if (deps.persistResolvedState) {
        deps.persistResolvedState(resolved);
      } else {
        tryWriteAccountDeletionState(resolved, 'auth');
      }
      deps.onStateChange?.(cloneDeletionState(resolved));
      return deps.runLocalCleanupOnly(resolved);
    }

    if (verification.outcome === 'still_exists' && verification.user) {
      const resolved = applyVerifiedAuthRecoveryOutcome(pendingState, 'still_exists');
      if (deps.persistResolvedState) {
        deps.persistResolvedState(resolved);
      } else {
        tryWriteAccountDeletionState(resolved, 'auth');
      }
      deps.onStateChange?.(cloneDeletionState(resolved));
      return deps.runRemainingDeletionPipeline(resolved, verification.user);
    }

    if (verification.outcome === 'still_exists' && !verification.user) {
      const resolved = applyVerifiedAuthRecoveryOutcome(pendingState, 'still_exists');
      if (deps.persistResolvedState) {
        deps.persistResolvedState(resolved);
      } else {
        tryWriteAccountDeletionState(resolved, 'auth');
      }
      deps.onStateChange?.(cloneDeletionState(resolved));
      throw new AccountDeletionStageError(
        'auth',
        'auth/account-still-exists',
        resolved.lastErrorMessage ||
          'حساب المصادقة لا يزال موجودًا؛ سجل الدخول وأعد المصادقة لاستكمال الحذف.',
        cloneDeletionState(resolved)
      );
    }

    if (verification.outcome === 'unknown_unauthenticated') {
      const now = new Date().toISOString();
      const unresolvedMessage =
        'انقطعت العملية أثناء حذف حساب Firebase Auth والجلسة حاليًا غير مسجّلة الدخول. بدون خادم Admin SDK، لا يستطيع المتصفح الجزم تلقائيًا بحذف حساب المصادقة عند تسجيل الخروج؛ يمكنك التحقق بإدخال كلمة المرور أو تأكيد تنظيف بيانات هذا المتصفح محليًا.';
      const unresolvedState = cloneDeletionState(pendingState);
      unresolvedState.stages.auth = 'running';
      unresolvedState.authVerificationSource = null;
      unresolvedState.status = 'failed';
      unresolvedState.failedStage = 'auth';
      unresolvedState.lastErrorCode = 'auth/verification-required-signed-out';
      unresolvedState.lastErrorMessage = unresolvedMessage;
      unresolvedState.updatedAt = now;
      unresolvedState.history.push({
        stage: 'auth',
        status: 'running',
        at: now,
        errorCode: 'auth/verification-required-signed-out',
        errorMessage: 'Signed-out Client SDK state cannot query Firebase Auth without sign-in',
      });
      if (deps.persistResolvedState) {
        deps.persistResolvedState(unresolvedState);
      } else {
        tryWriteAccountDeletionState(unresolvedState, 'auth');
      }
      deps.onStateChange?.(cloneDeletionState(unresolvedState));

      throw new AccountDeletionStageError(
        'auth',
        'auth/verification-required-signed-out',
        unresolvedMessage,
        cloneDeletionState(unresolvedState)
      );
    }

    throw new AccountDeletionStageError(
      'auth',
      verification.errorCode || 'auth/network-request-failed',
      'تعذر التحقق من حالة حساب المصادقة حاليًا بسبب الشبكة. أعد المحاولة بعد التحقق من الاتصال.',
      cloneDeletionState(pendingState)
    );
  }

  const verification = await deps.probeAuthAccount();
  if (verification.outcome === 'deleted' && verification.verificationSource === 'client_sdk') {
    const resolved = applyVerifiedAuthRecoveryOutcome(pendingState, 'deleted', {
      verificationSource: 'client_sdk',
    });
    return deps.runLocalCleanupOnly(resolved);
  }
  if (verification.outcome === 'still_exists' && verification.user) {
    return deps.runRemainingDeletionPipeline(cloneDeletionState(pendingState), verification.user);
  }
  throw new AccountDeletionStageError(
    'auth',
    verification.errorCode || 'auth/verification-required-signed-out',
    'يلزم وجود جلسة مصادقة صالحة لاستكمال حذف الحساب.',
    cloneDeletionState(pendingState)
  );
}

export async function retryPendingLocalCleanup(
  pendingState: AccountDeletionState,
  onStateChange?: (state: AccountDeletionState) => void
): Promise<AccountDeletionState> {
  if (
    pendingState.stages.auth !== 'succeeded' ||
    pendingState.authVerificationSource !== 'client_sdk'
  ) {
    throw new AccountDeletionStageError(
      'auth',
      'auth/verification-required-signed-out',
      'لا يمكن إغلاق الحذف وتنظيف السجل قبل تأكيد إتمام حذف حساب المصادقة في الجلسة.',
      cloneDeletionState(pendingState)
    );
  }

  return executeAccountDeletionPipeline({
    uid: pendingState.uid,
    email: pendingState.email,
    shouldDeleteCloudData: false,
    initialState: pendingState,
    onStateChange,
    reauthenticateFirst: async () => {},
    verifyDeletePermissions: async () => {},
    deleteCloudCollectionsAndProfile: async () => {},
    deleteStorageFiles: async () => {},
    deleteAuthAccount: async () => {},
    clearLocalData: async () => {
      const stateKey = getDeletionStateStorageKey(pendingState.uid);
      if (auth) {
        await signOut(auth).catch(() => {});
      }
      await clearAndVerifyAllLocalBrowserData({ preserveKey: stateKey });
      setActiveStorageUid(null);
      clearAccountDeletionState(pendingState.uid);
      if (typeof window !== 'undefined' && window.localStorage.getItem(stateKey) !== null) {
        throw new AccountDeletionStageError(
          'localCleanup',
          'local-cleanup/state-key-remained',
          'تعذر إزالة سجل حالة حذف الحساب من LocalStorage.'
        );
      }
    },
    signOutAfterDelete: async () => {
      if (auth) {
        await signOut(auth).catch(() => {});
      }
    },
  });
}

/**
 * Manual browser cleanup clears all local app data & deletion tracking key on this device when Auth
 * status could not be proven while signed out. Never claims server-verified Auth closure.
 */
export async function completeLocalCleanupAfterConfirmedSignedOutAuth(
  pendingState: AccountDeletionState,
  onStateChange?: (state: AccountDeletionState) => void
): Promise<AccountDeletionState> {
  const stateKey = getDeletionStateStorageKey(pendingState.uid);
  if (auth) {
    await signOut(auth).catch(() => {});
  }
  await clearAndVerifyAllLocalBrowserData({ preserveKey: stateKey });
  setActiveStorageUid(null);
  clearAccountDeletionState(pendingState.uid);

  const finalizedLocal = cloneDeletionState(pendingState);
  const now = new Date().toISOString();
  finalizedLocal.stages.localCleanup = 'succeeded';
  finalizedLocal.authVerificationSource = null;
  finalizedLocal.status = 'completed';
  finalizedLocal.failedStage = null;
  finalizedLocal.lastErrorCode = null;
  finalizedLocal.lastErrorMessage = null;
  finalizedLocal.updatedAt = now;
  finalizedLocal.history.push({
    stage: 'localCleanup',
    status: 'succeeded',
    at: now,
    errorMessage:
      'Local browser caches cleared via explicit user confirmation while signed out (Auth status unverified without Admin SDK)',
  });

  onStateChange?.(cloneDeletionState(finalizedLocal));
  return finalizedLocal;
}

export async function verifyEmailPasswordAndCompleteSignedOutDeletion(
  pendingState: AccountDeletionState,
  password: string,
  onStateChange?: (state: AccountDeletionState) => void
): Promise<AccountDeletionState> {
  if (!auth) {
    throw new AccountDeletionStageError(
      'auth',
      'auth/unconfigured',
      'إعدادات Firebase غير مكتملة بعد.',
      cloneDeletionState(pendingState)
    );
  }
  if (!pendingState.email || !password) {
    throw new AccountDeletionStageError(
      'auth',
      'auth/missing-credentials',
      'أدخل كلمة المرور للتحقق من حالة حساب المصادقة.',
      cloneDeletionState(pendingState)
    );
  }

  try {
    const cred = await signInWithEmailAndPassword(auth, pendingState.email, password);
    if (cred.user.uid !== pendingState.uid) {
      await signOut(auth).catch(() => {});
      throw new AccountDeletionStageError(
        'auth',
        'auth/user-mismatch',
        'الحساب المسجّل لا يطابق معرّف الحساب الجاري حذفه.',
        cloneDeletionState(pendingState)
      );
    }
    const stillExistsState = applyVerifiedAuthRecoveryOutcome(pendingState, 'still_exists');
    tryWriteAccountDeletionState(stillExistsState, 'auth');
    onStateChange?.(cloneDeletionState(stillExistsState));
    return deleteUserAccountAndData(cred.user, password, onStateChange, stillExistsState);
  } catch (error) {
    if (error instanceof AccountDeletionStageError) {
      throw error;
    }

    const code = getAuthErrorCode(error).toLowerCase();
    // Firebase Email Enumeration Protection merges user-not-found & wrong-password into auth/invalid-credential.
    // Never falsely assume deleted without proof; surface explicit uncertainty & allow manual browser cleanup.
    if (code === 'auth/invalid-credential' || code === 'auth/user-not-found') {
      throw new AccountDeletionStageError(
        'auth',
        code,
        'تعذر تسجيل الدخول بهذا البريد وكلمة المرور (قد يكون الحساب حُذف بالفعل أو كلمة المرور غير صحيحة). يمكنك تأكيد تنظيف بيانات المتصفح المحلية إذا كنت متأكدًا من إتمام الحذف أو المحاولة بكلمة المرور الصحيحة.',
        cloneDeletionState(pendingState)
      );
    }
    throw new AccountDeletionStageError(
      'auth',
      code || 'auth/network-request-failed',
      'تعذر التحقق من حالة حساب المصادقة حاليًا. تحقّق من الاتصال وحاول مجددًا.',
      cloneDeletionState(pendingState)
    );
  }
}
