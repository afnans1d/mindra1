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
  getDocs,
  getDocsFromServer,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  clearAllCalendarPlannerStores,
  clearCalendarPlannerStore,
} from '../lib/calendarPlannerStorage';
import { auth, db, ensureFirestoreOnline, googleProvider } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { DEFAULT_COLOR_THEME, isValidColorThemeId } from '../lib/themePalettes';
import {
  clearAllTourSeenFlags,
  clearAllUserStores,
  clearTourSeenOnce,
  clearUserLocalStore,
  setActiveStorageUid,
} from '../lib/sync/offlineStore';
import type { UserPreferences, UserProfile } from '../types/user';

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
  clearAllUserStores();
  setActiveStorageUid(null);
  if (auth) {
    await signOut(auth);
  }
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
    snap = await getDoc(ref);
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
    const data = snap.data();
    const prefs: UserPreferences = {
      theme: data.preferences?.theme === 'dark' ? 'dark' : 'light',
      locale: data.preferences?.locale === 'en' ? 'en' : 'ar',
      weekStartsOn:
        typeof data.preferences?.weekStartsOn === 'number' &&
        Number.isInteger(data.preferences.weekStartsOn) &&
        data.preferences.weekStartsOn >= 0 &&
        data.preferences.weekStartsOn <= 6
          ? (data.preferences.weekStartsOn as UserPreferences['weekStartsOn'])
          : 6,
      colorTheme:
        data.preferences?.colorTheme === 'twilight_lavender'
          ? 'velvet_nectar'
          : isValidColorThemeId(data.preferences?.colorTheme)
            ? data.preferences.colorTheme
            : DEFAULT_COLOR_THEME,
    };

    const nextDisplayName = (data.displayName || user.displayName || '').slice(0, 80);
    const nextPhotoURL = (user.photoURL || data.photoURL || '').slice(0, 1000);
    const nextEmail = (user.email || data.email || '').slice(0, 254);

    if (
      user.emailVerified &&
      (nextPhotoURL !== (data.photoURL || '') || nextEmail !== (data.email || ''))
    ) {
      try {
        await updateDoc(ref, {
          displayName: nextDisplayName,
          photoURL: nextPhotoURL,
          email: nextEmail,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }

    return {
      profile: {
        uid: user.uid,
        displayName: nextDisplayName,
        email: nextEmail,
        photoURL: nextPhotoURL,
        preferences: prefs,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      },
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return { profile: fallbackProfile, isNewAccount: true };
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
    ] as const;

    for (const colName of subcollections) {
      const colPath = `users/${uid}/${colName}`;
      try {
        const q = query(collection(db, 'users', uid, colName), where('userId', '==', uid));
        for (let pass = 0; pass < 20; pass += 1) {
          let snap;
          try {
            snap = await getDocsFromServer(q);
          } catch {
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
        if (code !== 'not-found') {
          handleFirestoreError(error, OperationType.DELETE, colPath);
        }
      }
    }

    try {
      await deleteDoc(doc(db, 'users', uid));
    } catch (error) {
      const code = getAuthErrorCode(error).toLowerCase();
      if (code !== 'not-found') {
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
  clearAllUserStores();
  clearCalendarPlannerStore(uid);
  clearAllCalendarPlannerStores();
  clearTourSeenOnce(uid);
  clearAllTourSeenFlags();
  setActiveStorageUid(null);

  if (auth) {
    await signOut(auth).catch(() => {
      // User already deleted on server; ignore redundant local signOut errors
    });
  }
}
