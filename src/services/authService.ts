import {
  createUserWithEmailAndPassword,
  deleteUser,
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
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, ensureFirestoreOnline, googleProvider } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { DEFAULT_COLOR_THEME, isValidColorThemeId } from '../lib/themePalettes';
import { clearUserLocalStore } from '../lib/sync/offlineStore';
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
  if (auth) {
    await signOut(auth);
  }
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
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
      uid: user.uid,
      displayName: nextDisplayName,
      email: nextEmail,
      photoURL: nextPhotoURL,
      preferences: prefs,
      createdAt: timestampToIso(data.createdAt),
      updatedAt: timestampToIso(data.updatedAt),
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
    return fallbackProfile;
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

  return fallbackProfile;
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

/**
 * Deletes known user subcollections from Firestore in client batches (Spark-compatible, no Cloud Functions)
 * and then deletes the Firebase Auth account.
 */
export async function deleteUserAccountAndData(user: User): Promise<void> {
  if (!db) {
    await deleteUser(user);
    return;
  }

  const uid = user.uid;
  const subcollections = ['habitEntries', 'habits', 'notes', 'dailyMetrics', 'monthlyGoals'] as const;

  for (const colName of subcollections) {
    const colPath = `users/${uid}/${colName}`;
    try {
      const snap = await getDocs(
        query(collection(db, 'users', uid, colName), where('userId', '==', uid))
      );
      const docs = snap.docs;
      // Batch in chunks of 400 to respect Firestore 500-op batch limit
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        const chunk = docs.slice(i, i + 400);
        for (const d of chunk) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
  }

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }

  clearUserLocalStore(uid);
  await deleteUser(user);
}
