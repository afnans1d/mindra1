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
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  AccountDeletionStageError,
  clearAccountDeletionState,
  createInitialAccountDeletionState,
  findRecoverableAccountDeletionState,
  getDeletionStateStorageKey,
  readAccountDeletionState,
  toAccountDeletionStateFromServer,
  tryWriteAccountDeletionState,
  writeAccountDeletionState,
  type AccountDeletionState,
  type DeletionStageKey,
} from '../lib/accountDeletionState';
import {
  auth,
  db,
  deleteUserStorageFiles,
  ensureFirestoreOnline,
  googleProvider,
} from '../lib/firebase';
import {
  getAccountDeletionServerClient,
  type PublicServerAccountDeletionRecord,
} from './accountDeletionServerService';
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

function syncLocalDeletionMirrorFromServer(
  record: PublicServerAccountDeletionRecord,
  recoveryToken?: string
): AccountDeletionState {
  const existing = readAccountDeletionState(record.uid);
  const resolvedToken =
    recoveryToken ??
    (existing?.operationId === record.operationId ? existing.recoveryToken : undefined);
  const mirror = toAccountDeletionStateFromServer(record, resolvedToken);
  tryWriteAccountDeletionState(mirror, 'auth');
  return mirror;
}

export async function signInWithGoogle(): Promise<User> {
  if (!auth || !googleProvider) {
    throw new Error('إعدادات Firebase غير مكتملة بعد.');
  }
  const result = await signInWithPopup(auth, googleProvider);

  // Fail-closed server lock & duplicate UID check across all devices
  const serverClient = getAccountDeletionServerClient();
  const inspection = await serverClient.inspectAuthenticatedAccountDeletionStatus();
  if (inspection.hasUnresolvedDeletion && inspection.record) {
    const mirror = syncLocalDeletionMirrorFromServer(inspection.record, inspection.recoveryToken);
    if (inspection.action === 'blocked_duplicate_account') {
      await signOut(auth).catch(() => {});
      throw new AccountDeletionStageError(
        'auth',
        'auth/unresolved-deletion-state',
        inspection.message ||
          'توجد عملية حذف حساب سابقة غير محسومة لهذا البريد الإلكتروني؛ تم منع إنشاء أو استخدام حساب جديد قبل إغلاق الحذف السابق.',
        cloneDeletionState(mirror)
      );
    }
  }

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
      'توجد عملية حذف حساب غير محسومة حاليًا ولم يُتحقق من حذف حساب Firebase Auth بعد؛ لا يُسمح بإعادة التسجيل باعتبار العملية مكتملة قبل حسم حالة الحذف.',
      cloneDeletionState(pendingDeletion)
    );
  }
  const trimmedEmail = email.trim();
  const serverClient = getAccountDeletionServerClient();
  if (!auth && !serverClient.isAvailable()) {
    throw new Error('إعدادات Firebase غير مكتملة بعد.');
  }

  const lockCheck = await serverClient.checkPreAuthDeletionLock({ email: trimmedEmail });
  if (lockCheck.blocked) {
    throw new AccountDeletionStageError(
      'auth',
      'auth/unresolved-deletion-state',
      lockCheck.message ||
        'توجد عملية حذف سابقة غير محسومة مرتبطة بهذا البريد الإلكتروني على الخادم؛ لا يُسمح بإعادة التسجيل قبل حسم العملية السابقة وإغلاق سجلها.'
    );
  }
  if (!auth) throw new Error('إعدادات Firebase غير مكتملة بعد.');

  const trimmedName = displayName.trim().slice(0, 80);
  const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
  if (trimmedName) {
    await updateProfile(cred.user, { displayName: trimmedName });
  }

  // Secondary race-guard check immediately after signup before sending verification or creating profile
  try {
    const inspection = await serverClient.inspectAuthenticatedAccountDeletionStatus();
    if (inspection.hasUnresolvedDeletion && inspection.record) {
      const mirror = syncLocalDeletionMirrorFromServer(
        inspection.record,
        inspection.recoveryToken
      );
      await signOut(auth).catch(() => {});
      throw new AccountDeletionStageError(
        'auth',
        'auth/unresolved-deletion-state',
        inspection.message ||
          'توجد عملية حذف سابقة غير محسومة لهذا البريد الإلكتروني؛ لا يُسمح بإعادة التسجيل قبل إغلاق الحذف السابق.',
        cloneDeletionState(mirror)
      );
    }
  } catch (err) {
    if (err instanceof AccountDeletionStageError && err.code === 'auth/unresolved-deletion-state') {
      throw err;
    }
    await signOut(auth).catch(() => {});
    throw err;
  }

  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  if (!auth) throw new Error('إعدادات Firebase غير مكتملة بعد.');
  const trimmedEmail = email.trim();
  const serverClient = getAccountDeletionServerClient();

  try {
    const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
    const inspection = await serverClient.inspectAuthenticatedAccountDeletionStatus();
    if (inspection.hasUnresolvedDeletion && inspection.record) {
      const mirror = syncLocalDeletionMirrorFromServer(
        inspection.record,
        inspection.recoveryToken
      );
      if (inspection.action === 'blocked_duplicate_account') {
        await signOut(auth).catch(() => {});
        throw new AccountDeletionStageError(
          'auth',
          'auth/unresolved-deletion-state',
          inspection.message ||
            'توجد عملية حذف سابقة غير محسومة لهذا البريد الإلكتروني؛ يجب استكمالها وإغلاقها أولًا.',
          cloneDeletionState(mirror)
        );
      }
    }
    return cred.user;
  } catch (error) {
    if (error instanceof AccountDeletionStageError) {
      throw error;
    }
    const code = getAuthErrorCode(error).toLowerCase();
    if (code === 'auth/invalid-credential' || code === 'auth/user-not-found') {
      const lockCheck = await serverClient
        .checkPreAuthDeletionLock({ email: trimmedEmail })
        .catch(() => null);
      if (lockCheck?.blocked) {
        throw new AccountDeletionStageError(
          'auth',
          'auth/unresolved-deletion-state',
          lockCheck.message ||
            'توجد عملية حذف سابقة غير محسومة لهذا البريد الإلكتروني على الخادم؛ لا يُسمح باستخدام الحساب أو إعادة إنشائه قبل حسمها.'
        );
      }
    }
    throw error;
  }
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

    // One-time safe backfill for legacy user accounts strictly to pending/inactive (never auto-approve, never overwrite existing fields)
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
        // Keep mapped pending/inactive state even if offline; Firestore rules block subcollections regardless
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
    pendingDeletion.serverStatus !== 'closed' &&
    (pendingDeletion.stages.firestore === 'succeeded' ||
      pendingDeletion.stages.auth === 'running' ||
      pendingDeletion.stages.auth === 'succeeded' ||
      pendingDeletion.serverStatus === 'auth_verified_deleted')
  ) {
    throw new AccountDeletionStageError(
      'auth',
      'auth/unresolved-deletion-state',
      'توجد عملية حذف حساب غير محسومة لهذا الحساب؛ يُمنع إعادة إنشاء مستند الحساب في Firestore قبل حسم حالة الحذف.',
      cloneDeletionState(pendingDeletion)
    );
  }

  // Mandatory fail-closed server deletion lock check BEFORE creating any /users/{uid} document
  const serverClient = getAccountDeletionServerClient();
  const serverInspection = await serverClient.inspectAuthenticatedAccountDeletionStatus();
  if (serverInspection.hasUnresolvedDeletion && serverInspection.record) {
    const mirror = syncLocalDeletionMirrorFromServer(
      serverInspection.record,
      serverInspection.recoveryToken
    );
    if (serverInspection.action === 'blocked_duplicate_account' && auth) {
      await signOut(auth).catch(() => {});
    }
    throw new AccountDeletionStageError(
      'auth',
      'auth/unresolved-deletion-state',
      serverInspection.message ||
        'توجد عملية حذف حساب غير محسومة لهذا البريد أو الحساب على الخادم؛ يُمنع إنشاء ملف شخصي جديد قبل إغلاق الحذف السابق.',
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
      if (!snap.exists()) {
        if (sawExistingDoc && !snap.metadata.fromCache) {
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
  if (!saved || saved.status === 'completed' || saved.serverStatus === 'closed') return null;
  if (
    saved.status === 'failed' ||
    saved.serverStatus === 'auth_verified_deleted' ||
    saved.stages.firestore === 'succeeded' ||
    saved.stages.auth === 'running' ||
    saved.stages.auth === 'succeeded'
  ) {
    return saved;
  }
  return null;
}

export async function inspectAuthenticatedAccountDeletionServer(): Promise<{
  hasUnresolvedDeletion: boolean;
  action?: 'resume_existing_uid' | 'blocked_duplicate_account';
  duplicateAuthDeleted?: boolean;
  mirrorState: AccountDeletionState | null;
  message?: string;
}> {
  const serverClient = getAccountDeletionServerClient();
  const res = await serverClient.inspectAuthenticatedAccountDeletionStatus();
  if (!res.hasUnresolvedDeletion || !res.record) {
    return { hasUnresolvedDeletion: false, mirrorState: null };
  }
  const mirrorState = syncLocalDeletionMirrorFromServer(res.record, res.recoveryToken);
  return {
    hasUnresolvedDeletion: true,
    action: res.action,
    duplicateAuthDeleted: res.duplicateAuthDeleted,
    mirrorState,
    message: res.message,
  };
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
  initServerDeletionRecord?: () => Promise<{
    operationId: string;
    recoveryToken: string;
    record: PublicServerAccountDeletionRecord;
  }>;
  deleteCloudCollectionsAndProfile: (context: { operationId?: string }) => Promise<void>;
  deleteStorageFiles: (context: { operationId?: string }) => Promise<void>;
  deleteAuthAccount: (context: {
    operationId?: string;
    recoveryToken?: string;
  }) => Promise<void>;
  requireServerAuthConfirmation?: boolean;
  clearLocalData: (context: {
    operationId?: string;
    recoveryToken?: string;
  }) => Promise<void>;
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
 * Deterministic, resumable, fail-closed account deletion pipeline:
 * 1. Check online state & notify data layer to stop background writes/timers.
 * 2. Re-authenticate upfront (never skipped silently on resume).
 * 3. Verify deletion permissions before touching cloud data.
 * 4. Delete all Firestore collections & profile on server (skip if already succeeded on resume).
 * 5. Delete user Storage files (skip if already succeeded on resume; fails on unauthorized/unauthenticated).
 * 6. ONLY AFTER BOTH Firestore AND Storage succeed, delete Firebase Auth account.
 * 7. ONLY AFTER remote deletions & Auth succeed, wipe & verify local browser storage and sign out.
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
      // Preserve the primary stage error rather than masking it if storage is also unavailable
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

  const firstUnfinishedStage = (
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

  // Must confirm durable deletion state persistence BEFORE dispatching events or touching cloud/Auth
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
    // Verify checkpoint is persisted BEFORE executing any destructive action in this stage
    persist(state, stage);

    try {
      await fn();
    } catch (err) {
      const failAt = new Date().toISOString();
      const { code, message } = extractDeletionErrorInfo(err);
      state.status = 'failed';
      state.failedStage = stage;
      state.lastErrorCode = code;
      state.lastErrorMessage = message;
      state.updatedAt = failAt;
      state.stages[stage] = 'failed';
      state.history.push({
        stage,
        status: 'failed',
        at: failAt,
        errorCode: code,
        errorMessage: message,
      });
      persistBestEffortOnError(state, stage);

      if (err instanceof AccountDeletionStageError && err.stage === stage) {
        throw new AccountDeletionStageError(
          stage,
          err.code,
          err.message,
          cloneDeletionState(state)
        );
      }
      throw new AccountDeletionStageError(stage, code, message, cloneDeletionState(state));
    }

    const doneAt = new Date().toISOString();
    state.stages[stage] = 'succeeded';
    state.updatedAt = doneAt;
    state.history.push({ stage, status: 'succeeded', at: doneAt });
    try {
      persist(state, stage);
    } catch (persistErr) {
      // Do NOT mark the already-executed stage as 'failed' when only saving checkpoint failed.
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
    if (deps.initServerDeletionRecord) {
      const serverInit = await deps.initServerDeletionRecord();
      state.operationId = serverInit.operationId;
      state.recoveryToken = serverInit.recoveryToken;
      state.serverStatus = serverInit.record.status;
      state.authVerificationSource = serverInit.record.authVerificationSource;
      persist(state, 'permissionCheck');
    }
  });

  await runStage('firestore', true, async () => {
    if (deps.shouldDeleteCloudData) {
      await deps.deleteCloudCollectionsAndProfile({ operationId: state.operationId });
    }
  });

  await runStage('storage', true, async () => {
    await deps.deleteStorageFiles({ operationId: state.operationId });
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
    await deps.deleteAuthAccount({
      operationId: state.operationId,
      recoveryToken: state.recoveryToken,
    });
    if (deps.requireServerAuthConfirmation) {
      state.authVerificationSource = 'admin_sdk';
      state.serverStatus = 'auth_verified_deleted';
    }
  });

  if (
    state.stages.firestore !== 'succeeded' ||
    state.stages.storage !== 'succeeded' ||
    state.stages.auth !== 'succeeded' ||
    (deps.requireServerAuthConfirmation && state.authVerificationSource !== 'admin_sdk')
  ) {
    throw new AccountDeletionStageError(
      'localCleanup',
      'precondition-failed',
      'لا يمكن مسح البيانات المحلية قبل اكتمال حذف السحابة والتحقق الخادمي الموثوق من حذف حساب المصادقة.',
      cloneDeletionState(state)
    );
  }

  // Run localCleanup carefully: do not rewrite localStorage state after localCleanup wipes it
  const cleanupStartAt = new Date().toISOString();
  state.stages.localCleanup = 'running';
  state.updatedAt = cleanupStartAt;
  state.history.push({ stage: 'localCleanup', status: 'running', at: cleanupStartAt });
  persist(state, 'localCleanup');

  try {
    await deps.clearLocalData({
      operationId: state.operationId,
      recoveryToken: state.recoveryToken,
    });
    const cleanupDoneAt = new Date().toISOString();
    state.stages.localCleanup = 'succeeded';
    state.status = 'completed';
    if (state.operationId) {
      state.serverStatus = 'closed';
    }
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

const USER_DATA_SUBCOLLECTIONS = [
  'habitEntries',
  'habits',
  'notes',
  'dailyMetrics',
  'monthlyGoals',
  'appState',
] as const;

async function deleteAllUserCloudDataFromServer(uid: string): Promise<void> {
  if (!db) {
    throw new Error('قاعدة البيانات غير مهيأة بعد.');
  }
  const database = db;
  await ensureFirestoreOnline();

  // Delete subcollection documents in server-verified 400-doc chunks with no upper cap starvation
  for (const colName of USER_DATA_SUBCOLLECTIONS) {
    const colPath = `users/${uid}/${colName}`;
    try {
      const colQuery = query(
        collection(database, 'users', uid, colName),
        where('userId', '==', uid),
        limit(400)
      );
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
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
  }

  // Delete devices + /users/{uid} atomically (or chunk remaining devices after /users/{uid} if > 499)
  const userPath = `users/${uid}`;
  const userRef = doc(database, 'users', uid);
  try {
    const devicesQuery = query(
      collection(database, 'users', uid, 'devices'),
      where('userId', '==', uid),
      limit(499)
    );

    const firstDevicesSnap = await getDocsFromServer(devicesQuery);
    const atomicBatch = writeBatch(database);
    for (const d of firstDevicesSnap.docs) {
      atomicBatch.delete(d.ref);
    }
    atomicBatch.delete(userRef);
    await atomicBatch.commit();

    // If > 499 device docs existed, clean up any remaining device records after /users/{uid} is gone
    let devicesCleared = firstDevicesSnap.size < 499;
    if (!devicesCleared) {
      for (let pass = 0; pass < 200; pass += 1) {
        const nextSnap = await getDocsFromServer(devicesQuery);
        if (nextSnap.empty) {
          devicesCleared = true;
          break;
        }
        const extraBatch = writeBatch(database);
        for (const d of nextSnap.docs) {
          extraBatch.delete(d.ref);
        }
        await extraBatch.commit();
      }
      if (!devicesCleared) {
        throw new Error(`Incomplete deletion for users/${uid}/devices`);
      }
    }

    // Verify /users/{uid} is deleted on server before proceeding to Storage/Auth
    const verifySnap = await getDocFromServer(userRef);
    if (verifySnap.exists()) {
      throw new Error(`Cloud profile users/${uid} still exists after deletion`);
    }
  } catch (error) {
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
  const serverClient = getAccountDeletionServerClient();

  return executeAccountDeletionPipeline({
    uid,
    email: activeUser.email || '',
    shouldDeleteCloudData: resolvedShouldDeleteCloud,
    initialState,
    onStateChange,
    requireServerAuthConfirmation: true,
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
      if (!db) {
        if (!activeUser.emailVerified) {
          resolvedShouldDeleteCloud = false;
          return;
        }
        throw new AccountDeletionStageError(
          'permissionCheck',
          'firestore/unconfigured',
          'قاعدة البيانات غير مهيأة حاليًا.'
        );
      }

      if (initialState?.operationId && isResumeAfterFirestore) {
        resolvedShouldDeleteCloud = false;
        return;
      }

      try {
        const userSnap = await getDocFromServer(doc(db, 'users', uid));
        if (isResumeAfterFirestore) {
          if (userSnap.exists()) {
            const mapped = mapDocToUserProfile(
              activeUser,
              userSnap.data() as Record<string, unknown>
            );
            if (!hasFullAppAccess(activeUser, mapped) || !activeUser.emailVerified) {
              throw new AccountDeletionStageError(
                'permissionCheck',
                'permission-denied',
                'حسابك لا يملك صلاحية حذف البيانات السحابية حاليًا، وتظل بياناتك محفوظة كما هي.'
              );
            }
            resolvedShouldDeleteCloud = true;
          } else {
            resolvedShouldDeleteCloud = false;
          }
          return;
        }

        if (!userSnap.exists()) {
          resolvedShouldDeleteCloud = false;
          return;
        }

        const mapped = mapDocToUserProfile(activeUser, userSnap.data() as Record<string, unknown>);
        if (!hasFullAppAccess(activeUser, mapped) || !activeUser.emailVerified) {
          throw new AccountDeletionStageError(
            'permissionCheck',
            'permission-denied',
            'حسابك لا يملك صلاحية حذف البيانات السحابية حاليًا (الحساب غير مفعّل أو مرفوض/موقوف)، وتظل بياناتك محفوظة كما هي.'
          );
        }
        resolvedShouldDeleteCloud = true;
      } catch (error) {
        if (error instanceof AccountDeletionStageError) {
          throw error;
        }
        const code = getAuthErrorCode(error).toLowerCase();
        if (code.includes('permission-denied')) {
          const activeServerStatus = await serverClient
            .inspectAuthenticatedAccountDeletionStatus()
            .catch(() => null);
          if (
            activeServerStatus?.hasUnresolvedDeletion &&
            activeServerStatus.action === 'resume_existing_uid' &&
            activeServerStatus.record?.uid === uid &&
            activeServerStatus.record.status !== 'closed'
          ) {
            resolvedShouldDeleteCloud =
              Boolean(activeUser.emailVerified) && !isResumeAfterFirestore;
            return;
          }
        }
        throw error;
      }
    },
    initServerDeletionRecord: async () => {
      // Creates the central server-side deletion record + UID/email locks BEFORE touching any account data
      const started = await serverClient.startAccountDeletion();
      return {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
        record: started.record,
      };
    },
    deleteCloudCollectionsAndProfile: async ({ operationId }) => {
      if (operationId) {
        // Server Admin SDK bypasses client deletion locks and verifies zero remaining user docs
        await serverClient.executeServerCloudDataDeletion({ operationId });
        return;
      }
      if (resolvedShouldDeleteCloud && db) {
        await deleteAllUserCloudDataFromServer(uid);
      }
    },
    deleteStorageFiles: async ({ operationId }) => {
      if (operationId) {
        // Server executeServerCloudDataDeletion already deleted Storage cleanly; also sweep client SDK ref if configured
        await deleteUserStorageFiles(uid, activeUser.photoURL).catch((err) => {
          const code = err instanceof AccountDeletionStageError ? err.code : '';
          if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
            return { deletedCount: 0 };
          }
          throw err;
        });
        return;
      }
      await deleteUserStorageFiles(uid, activeUser.photoURL);
    },
    deleteAuthAccount: async ({ operationId, recoveryToken }) => {
      if (!operationId) {
        throw new AccountDeletionStageError(
          'auth',
          'deletion/missing-operation-id',
          'تعذر العثور على معرّف عملية الحذف المركزي للتحقق من حذف الحساب.'
        );
      }
      try {
        await deleteUser(activeUser);
      } catch (error) {
        const code = getAuthErrorCode(error);
        if (code === 'auth/requires-recent-login' && hasGoogle && googleProvider) {
          const res = await reauthenticateWithPopup(activeUser, googleProvider);
          activeUser = res.user;
          await deleteUser(activeUser);
        } else if (code !== 'auth/user-not-found') {
          throw error;
        }
      }

      // Authoritative requirement: auth NEVER becomes 'succeeded' unless Admin SDK server check confirms absence
      const verification = await serverClient.verifyAccountDeletionAuthStatus({
        operationId,
        recoveryToken,
      });
      if (
        !verification.verifiedDeleted ||
        verification.record.authVerificationSource !== 'admin_sdk' ||
        verification.record.stages.auth !== 'succeeded'
      ) {
        throw new AccountDeletionStageError(
          'auth',
          verification.record.lastErrorCode || 'auth/account-still-exists',
          verification.record.lastErrorMessage ||
            'لم يؤكد الخادم (Firebase Admin SDK) حذف حساب المصادقة بعد.'
        );
      }
    },
    clearLocalData: async ({ operationId, recoveryToken }) => {
      if (!operationId) {
        throw new AccountDeletionStageError(
          'localCleanup',
          'deletion/missing-operation-id',
          'معرّف عملية الحذف المركزي مطلوب لإغلاق سجل الحذف.'
        );
      }
      const stateKey = getDeletionStateStorageKey(uid);
      if (auth) {
        await signOut(auth).catch(() => {
          // User already deleted on server; continue local IndexedDB cleanup without open Auth handles
        });
      }
      await clearAndVerifyAllLocalBrowserData({ preserveKey: stateKey });
      setActiveStorageUid(null);

      // Finalize and lock/close the central server record BEFORE deleting the local state key
      const closedRes = await serverClient.finalizeAndCloseAccountDeletion({
        operationId,
        recoveryToken,
      });
      if (!closedRes.closed || closedRes.record.status !== 'closed') {
        throw new AccountDeletionStageError(
          'localCleanup',
          'deletion-record/close-incomplete',
          'تعذر تأكيد إغلاق سجل الحذف المركزي على الخادم.'
        );
      }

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
        await signOut(auth).catch(() => {
          // User already deleted on server; ignore redundant local signOut errors
        });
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
  verificationSource?: 'admin_sdk' | null;
  errorCode?: string;
  requiresAdminSdkForAuthoritativeCheck?: boolean;
}

export async function verifyAuthAccountDuringRecoveryWithDeps(params: {
  targetUid: string;
  currentUser: User | null;
  reloadUser: (user: User) => Promise<User | null>;
  verifyWithServer?: () => Promise<{
    verifiedDeleted: boolean;
    authStillExists: boolean;
    authVerificationSource?: 'admin_sdk' | null;
    errorCode?: string;
  }>;
}): Promise<AuthAccountVerificationResult> {
  const { targetUid, currentUser, reloadUser, verifyWithServer } = params;

  if (verifyWithServer) {
    try {
      const serverCheck = await verifyWithServer();
      if (serverCheck.verifiedDeleted && serverCheck.authVerificationSource === 'admin_sdk') {
        return {
          outcome: 'deleted',
          user: null,
          verificationSource: 'admin_sdk',
        };
      }
      if (serverCheck.authStillExists) {
        return {
          outcome: 'still_exists',
          user: currentUser && currentUser.uid === targetUid ? currentUser : null,
          verificationSource: null,
          errorCode: serverCheck.errorCode || 'auth/account-still-exists',
        };
      }
    } catch (err) {
      const code = getAuthErrorCode(err).toLowerCase();
      if (code.includes('unavailable') || code.includes('network')) {
        return {
          outcome: 'network_error',
          user: currentUser,
          verificationSource: null,
          errorCode: code,
        };
      }
    }
  }

  if (!currentUser || currentUser.uid !== targetUid) {
    return {
      outcome: 'unknown_unauthenticated',
      user: null,
      verificationSource: null,
      requiresAdminSdkForAuthoritativeCheck: true,
    };
  }

  try {
    const refreshed = await reloadUser(currentUser);
    return {
      outcome: 'still_exists',
      user: refreshed ?? currentUser,
      verificationSource: null,
    };
  } catch (error) {
    const code = getAuthErrorCode(error).toLowerCase();
    const message = error instanceof Error ? error.message.toLowerCase() : '';

    // Client-only auth/user-not-found WITHOUT Admin SDK confirmation NEVER authorizes marking Auth deleted
    if (
      code.includes('auth/user-not-found') ||
      code.includes('auth/user-token-expired') ||
      code.includes('auth/user-disabled') ||
      code.includes('auth/invalid-user-token') ||
      message.includes('user-not-found')
    ) {
      return {
        outcome: 'unknown_unauthenticated',
        user: null,
        verificationSource: null,
        errorCode: 'auth/server-verification-required',
        requiresAdminSdkForAuthoritativeCheck: true,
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
  candidateUser?: User | null,
  operationContext?: { operationId?: string; recoveryToken?: string }
): Promise<AuthAccountVerificationResult> {
  const localState = readAccountDeletionState(targetUid);
  const operationId = operationContext?.operationId ?? localState?.operationId;
  const recoveryToken = operationContext?.recoveryToken ?? localState?.recoveryToken;
  const serverClient = getAccountDeletionServerClient();

  return verifyAuthAccountDuringRecoveryWithDeps({
    targetUid,
    currentUser: candidateUser ?? auth?.currentUser ?? null,
    reloadUser: reloadCurrentUser,
    verifyWithServer: operationId
      ? async () => {
          const res = await serverClient.verifyAccountDeletionAuthStatus({
            operationId,
            recoveryToken,
          });
          syncLocalDeletionMirrorFromServer(res.record, recoveryToken);
          return {
            verifiedDeleted: res.verifiedDeleted,
            authStillExists: res.authStillExists,
            authVerificationSource: res.record.authVerificationSource,
            errorCode: res.record.lastErrorCode || undefined,
          };
        }
      : undefined,
  });
}

export function applyVerifiedAuthRecoveryOutcome(
  state: AccountDeletionState,
  outcome: AuthAccountVerificationOutcome,
  options?: { verificationSource?: 'admin_sdk' | null }
): AccountDeletionState {
  const next = cloneDeletionState(state);
  const now = new Date().toISOString();
  next.updatedAt = now;

  if (outcome === 'deleted') {
    if (options?.verificationSource !== 'admin_sdk') {
      next.stages.auth = next.stages.auth === 'succeeded' ? 'running' : next.stages.auth;
      next.authVerificationSource = null;
      next.status = 'failed';
      next.failedStage = 'auth';
      next.lastErrorCode = 'auth/server-verification-required';
      next.lastErrorMessage =
        'يلزم التحقق الخادمي الموثوق عبر Firebase Admin SDK قبل اعتبار حذف حساب المصادقة مكتملًا.';
      next.history.push({
        stage: 'auth',
        status: 'failed',
        at: now,
        errorCode: 'auth/server-verification-required',
        errorMessage: 'Refused to promote auth stage without Admin SDK verification',
      });
      return next;
    }

    next.stages.auth = 'succeeded';
    next.authVerificationSource = 'admin_sdk';
    next.serverStatus = 'auth_verified_deleted';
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
      errorMessage: 'Authoritatively verified via Admin SDK that Firebase Auth account was deleted',
    });
    return next;
  }

  if (outcome === 'still_exists') {
    next.stages.auth = 'failed';
    next.authVerificationSource = null;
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
    pendingState.authVerificationSource === 'admin_sdk'
  ) {
    return deps.runLocalCleanupOnly(cloneDeletionState(pendingState));
  }

  if (pendingState.stages.auth === 'running' || pendingState.stages.auth === 'succeeded') {
    const verification = await deps.probeAuthAccount();

    if (verification.outcome === 'deleted' && verification.verificationSource === 'admin_sdk') {
      const resolved = applyVerifiedAuthRecoveryOutcome(pendingState, 'deleted', {
        verificationSource: 'admin_sdk',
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
          'حساب المصادقة لا يزال موجودًا على الخادم؛ سجل الدخول وأعد المصادقة لاستكمال الحذف.',
        cloneDeletionState(resolved)
      );
    }

    if (verification.outcome === 'unknown_unauthenticated') {
      const now = new Date().toISOString();
      const unresolvedMessage =
        'تعذر التحقق من حذف حساب Firebase Auth لعدم توفر تأكيد خادمي أو جلسة نشطة. تبقى مرحلة المصادقة غير محسومة ولا يُعد الحذف مكتملًا ولا يُحذف سجل حالة الحذف ولا يُسمح بإعادة التسجيل قبل تحقق موثوق عبر Firebase Admin SDK.';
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
        errorMessage: 'Auth deletion remains unverified without authoritative Admin SDK confirmation',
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
  if (verification.outcome === 'deleted' && verification.verificationSource === 'admin_sdk') {
    const resolved = applyVerifiedAuthRecoveryOutcome(pendingState, 'deleted', {
      verificationSource: 'admin_sdk',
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
    pendingState.authVerificationSource !== 'admin_sdk' ||
    !pendingState.operationId
  ) {
    throw new AccountDeletionStageError(
      'auth',
      'auth/server-verification-required',
      'لا يمكن إغلاق الحذف وتنظيف السجل قبل التحقق الخادمي الموثوق عبر Firebase Admin SDK.',
      cloneDeletionState(pendingState)
    );
  }

  const serverClient = getAccountDeletionServerClient();
  const operationId = pendingState.operationId;
  const recoveryToken = pendingState.recoveryToken;

  return executeAccountDeletionPipeline({
    uid: pendingState.uid,
    email: pendingState.email,
    shouldDeleteCloudData: false,
    initialState: pendingState,
    onStateChange,
    requireServerAuthConfirmation: true,
    reauthenticateFirst: async () => {
      // Auth deletion was authoritatively verified via Admin SDK
    },
    verifyDeletePermissions: async () => {
      // Cloud data & Auth verified deleted by server record
    },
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

      const closeRes = await serverClient.finalizeAndCloseAccountDeletion({
        operationId,
        recoveryToken,
      });
      if (!closeRes.closed || closeRes.record.status !== 'closed') {
        throw new AccountDeletionStageError(
          'localCleanup',
          'deletion-record/close-incomplete',
          'تعذر إغلاق سجل الحذف المركزي على الخادم.'
        );
      }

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
 * Manual browser cleanup clears app caches/IndexedDB locally while NEVER promoting `stages.auth`
 * to `'succeeded'`, NEVER deleting the local deletion state, and NEVER closing the server record.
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

  const unresolvedState = cloneDeletionState(pendingState);
  const now = new Date().toISOString();
  // NEVER mark Auth as 'succeeded' or deletion as 'completed' from manual browser cleanup
  unresolvedState.stages.auth = 'running';
  unresolvedState.authVerificationSource = null;
  unresolvedState.stages.localCleanup = 'pending';
  unresolvedState.status = 'failed';
  unresolvedState.failedStage = 'auth';
  unresolvedState.lastErrorCode = 'auth/verification-required-signed-out';
  unresolvedState.lastErrorMessage =
    'تم مسح ذاكرة التطبيق المحلية مؤقتًا، لكن اختيار تنظيف المتصفح لا يُعد دليلًا على نجاح حذف حساب Firebase Auth. تبقى مرحلة المصادقة غير محسومة ولم يتم التحقق من الحذف لعدم وجود تأكيد خادمي، ويُحتفظ بسجل حالة الحذف ويُمنع إعادة التسجيل حتى يتم التحقق الموثوق عبر Firebase Admin SDK.';
  unresolvedState.updatedAt = now;
  unresolvedState.history.push({
    stage: 'auth',
    status: 'running',
    at: now,
    errorCode: 'auth/verification-required-signed-out',
    errorMessage:
      'Local browser caches cleared manually, but Firebase Auth deletion remains unverified and unresolved without server confirmation',
  });

  writeAccountDeletionState(unresolvedState, 'auth');
  onStateChange?.(cloneDeletionState(unresolvedState));

  throw new AccountDeletionStageError(
    'auth',
    'auth/verification-required-signed-out',
    unresolvedState.lastErrorMessage,
    cloneDeletionState(unresolvedState)
  );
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
      'أدخل كلمة المرور للتحقق الآمن من حالة حساب المصادقة.',
      cloneDeletionState(pendingState)
    );
  }

  const serverClient = getAccountDeletionServerClient();

  try {
    const cred = await signInWithEmailAndPassword(auth, pendingState.email, password);
    if (cred.user.uid !== pendingState.uid) {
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

    // If an operationId exists, query Admin SDK authoritatively instead of guessing from browser error codes
    if (pendingState.operationId) {
      const checkRes = await serverClient.verifyAccountDeletionAuthStatus({
        operationId: pendingState.operationId,
        recoveryToken: pendingState.recoveryToken,
      });
      const updated = syncLocalDeletionMirrorFromServer(checkRes.record, pendingState.recoveryToken);
      onStateChange?.(cloneDeletionState(updated));

      if (checkRes.verifiedDeleted && checkRes.record.authVerificationSource === 'admin_sdk') {
        const verified = applyVerifiedAuthRecoveryOutcome(updated, 'deleted', {
          verificationSource: 'admin_sdk',
        });
        tryWriteAccountDeletionState(verified, 'auth');
        onStateChange?.(cloneDeletionState(verified));
        return retryPendingLocalCleanup(verified, onStateChange);
      }
      if (checkRes.authStillExists) {
        throw new AccountDeletionStageError(
          'auth',
          'auth/account-still-exists',
          'أكد الخادم أن حساب Firebase Auth لا يزال موجودًا؛ تحقق من صحة كلمة المرور لإتمام الحذف.',
          cloneDeletionState(updated)
        );
      }
    }

    const code = getAuthErrorCode(error).toLowerCase();
    throw new AccountDeletionStageError(
      'auth',
      code || 'auth/server-verification-required',
      'تعذر التحقق الخادمي من حالة حذف الحساب عبر المتصفح وحده؛ تبقى حالة المصادقة غير محسومة حتى التحقق عبر الخادم.',
      cloneDeletionState(pendingState)
    );
  }
}
