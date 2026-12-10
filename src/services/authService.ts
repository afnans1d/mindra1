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
  getDocs,
  getDocsFromServer,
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
import { auth, db, ensureFirestoreOnline, googleProvider } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { DEFAULT_COLOR_THEME } from '../lib/themePalettes';
import {
  clearAllMindraBrowserData,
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
    maxDevices: typeof data.maxDevices === 'number' ? data.maxDevices : 2,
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
          maxDevices: 2,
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
    maxDevices: 2,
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
      maxDevices: 2,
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

/**
 * Deletes all user data from Firestore in server-verified client batches, clears all local
 * storage (including uploaded hero banners, drafts, offline cache, onboarding flags, and
 * calendar planner boxes), re-authenticates if the session is stale, deletes the Firebase Auth
 * account itself, and signs out cleanly.
 */
export async function deleteUserAccountAndData(user: User, password?: string): Promise<void> {
  let activeUser = auth?.currentUser ?? user;
  const hasPassword = activeUser.providerData.some((p) => p.providerId === 'password');
  const hasGoogle = activeUser.providerData.some((p) => p.providerId === 'google.com');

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

  const uid = activeUser.uid;

  if (db && activeUser.emailVerified) {
    await ensureFirestoreOnline();
    const subcollections = [
      'habitEntries',
      'habits',
      'notes',
      'dailyMetrics',
      'monthlyGoals',
      'appState',
    ] as const;

    for (const colName of subcollections) {
      const colPath = `users/${uid}/${colName}`;
      try {
        const q = query(collection(db, 'users', uid, colName), where('userId', '==', uid));
        for (let pass = 0; pass < 20; pass += 1) {
          let snap;
          try {
            snap = await getDocsFromServer(q);
          } catch (serverErr) {
            if (!isOfflineOrUnavailableError(serverErr)) throw serverErr;
            snap = await getDocs(q);
          }
          if (snap.empty) break;
          const docs = snap.docs;
          for (let i = 0; i < docs.length; i += 400) {
            const batch = writeBatch(db);
            const chunk = docs.slice(i, i + 400);
            for (const d of chunk) {
              batch.delete(d.ref);
            }
            await batch.commit();
          }
        }
      } catch (error) {
        const code = getAuthErrorCode(error).toLowerCase();
        if (code !== 'not-found' && !code.includes('permission-denied')) {
          handleFirestoreError(error, OperationType.DELETE, colPath);
        }
      }
    }

    try {
      const devicesQuery = query(
        collection(db, 'users', uid, 'devices'),
        where('userId', '==', uid)
      );
      let devicesSnap;
      try {
        devicesSnap = await getDocsFromServer(devicesQuery);
      } catch (serverErr) {
        if (!isOfflineOrUnavailableError(serverErr)) throw serverErr;
        devicesSnap = await getDocs(devicesQuery);
      }
      const userDeleteBatch = writeBatch(db);
      for (const d of devicesSnap.docs) {
        userDeleteBatch.delete(d.ref);
      }
      userDeleteBatch.delete(doc(db, 'users', uid));
      await userDeleteBatch.commit();
    } catch (error) {
      const code = getAuthErrorCode(error).toLowerCase();
      if (code !== 'not-found' && !code.includes('permission-denied')) {
        handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
      }
    }
  }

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

  clearUserLocalStore(uid);
  clearCalendarPlannerStore(uid);
  clearTourSeenOnce(uid);
  clearAllMindraBrowserData();
  setActiveStorageUid(null);

  if (auth) {
    await signOut(auth).catch(() => {
      // User already deleted on server; ignore redundant local signOut errors
    });
  }
}
