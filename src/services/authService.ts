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
import { clearCalendarPlannerStore } from '../lib/calendarPlannerStorage';
import {
  auth,
  db,
  deleteUserStorageFiles,
  ensureFirestoreOnline,
  googleProvider,
} from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { DEFAULT_COLOR_THEME } from '../lib/themePalettes';
import {
  clearAllMindraBrowserData,
  clearMindraIndexedDbAndCaches,
  clearTourSeenOnce,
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
  if (!auth) throw new Error('إعدادات Firebase غير مكتملة بعد.');
  const trimmedName = displayName.trim().slice(0, 80);
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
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

export interface AccountDeletionPipelineDeps {
  uid: string;
  shouldDeleteCloudData: boolean;
  reauthenticateFirst: () => Promise<void>;
  deleteCloudCollectionsAndProfile: () => Promise<void>;
  deleteStorageFiles: () => Promise<void>;
  deleteAuthAccount: () => Promise<void>;
  clearLocalData: () => Promise<void>;
  signOutAfterDelete: () => Promise<void>;
}

/**
 * Deterministic, fail-closed account deletion pipeline:
 * 1. Cancel local timers / require online state.
 * 2. Re-authenticate upfront if session is stale.
 * 3. Delete all Firestore collections & profile on server (throws on permission-denied / partial failure).
 * 4. Delete user Storage files if present.
 * 5. Only AFTER cloud deletion succeeds, delete Firebase Auth account.
 * 6. Only AFTER all remote deletions succeed, wipe localStorage, sessionStorage, IndexedDB & CacheStorage and sign out.
 */
export async function executeAccountDeletionPipeline(
  deps: AccountDeletionPipelineDeps
): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineErr = new Error('client is offline') as Error & { code: string };
    offlineErr.code = 'unavailable';
    throw offlineErr;
  }

  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('mindra:before-account-delete', { detail: { uid: deps.uid } })
    );
  }

  await deps.reauthenticateFirst();

  if (deps.shouldDeleteCloudData) {
    await deps.deleteCloudCollectionsAndProfile();
  }

  await deps.deleteStorageFiles();
  await deps.deleteAuthAccount();
  await deps.clearLocalData();
  await deps.signOutAfterDelete();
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

    // Verify /users/{uid} is deleted on server before touching Firebase Auth
    const verifySnap = await getDocFromServer(userRef);
    if (verifySnap.exists()) {
      throw new Error(`Cloud profile users/${uid} still exists after deletion`);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, userPath);
  }
}

/**
 * Deletes all user data from Firestore in server-verified client batches, removes any user
 * Storage files, deletes the Firebase Auth account ONLY after cloud deletion succeeds, and
 * wipes all browser storage (localStorage, sessionStorage, IndexedDB, CacheStorage).
 */
export async function deleteUserAccountAndData(user: User, password?: string): Promise<void> {
  let activeUser = auth?.currentUser ?? user;
  const hasPassword = activeUser.providerData.some((p) => p.providerId === 'password');
  const hasGoogle = activeUser.providerData.some((p) => p.providerId === 'google.com');
  const uid = activeUser.uid;

  await executeAccountDeletionPipeline({
    uid,
    shouldDeleteCloudData: Boolean(db && activeUser.emailVerified),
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
    },
    deleteCloudCollectionsAndProfile: () => deleteAllUserCloudDataFromServer(uid),
    deleteStorageFiles: () => deleteUserStorageFiles(uid, activeUser.photoURL),
    deleteAuthAccount: async () => {
      try {
        await deleteUser(activeUser);
      } catch (error) {
        const code = getAuthErrorCode(error);
        if (code === 'auth/requires-recent-login' && hasGoogle && googleProvider) {
          const res = await reauthenticateWithPopup(activeUser, googleProvider);
          activeUser = res.user;
          await deleteUser(activeUser);
        } else {
          throw error;
        }
      }
    },
    clearLocalData: async () => {
      clearUserLocalStore(uid);
      clearCalendarPlannerStore(uid);
      clearTourSeenOnce(uid);
      clearAllMindraBrowserData();
      setActiveStorageUid(null);
      await clearMindraIndexedDbAndCaches();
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
