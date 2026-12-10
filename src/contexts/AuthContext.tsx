import { onAuthStateChanged, type User } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { auth, isFirebaseConfigured, testFirestoreConnection } from '../lib/firebase';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { setActiveStorageUid } from '../lib/sync/offlineStore';
import {
  deleteUserAccountAndData,
  ensureUserProfile,
  reloadCurrentUser,
  signOutUser,
  subscribeUserProfile,
  updateUserDisplayName,
  updateUserPreferences,
} from '../services/authService';
import {
  getOrCreateBrowserDeviceId,
  verifyOrRegisterDevice,
  type DeviceVerificationResult,
} from '../services/licenseDeviceService';
import {
  hasFullAppAccess,
  type UserPreferences,
  type UserProfile,
} from '../types/user';
import { useLocale } from './LocaleContext';
import { useTheme } from './ThemeContext';

function isDeletedOrInvalidAuthError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code.includes('auth/user-not-found') ||
    code.includes('auth/user-token-expired') ||
    code.includes('auth/user-disabled') ||
    code.includes('auth/invalid-user-token')
  );
}

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  isNewAccount: boolean;
  consumeNewAccountFlag: () => void;
  needsEmailVerification: boolean;
  isApprovedAndLicensed: boolean;
  deviceVerification: DeviceVerificationResult;
  canAccessAppData: boolean;
  firebaseReady: boolean;
  connectionState: 'checking' | 'online' | 'offline' | 'unconfigured';
  authError: string | null;
  refreshSession: () => Promise<void>;
  recheckDeviceAccess: () => Promise<void>;
  saveDisplayName: (name: string) => Promise<void>;
  savePreferences: (prefs: UserPreferences) => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function createIdleDeviceResult(): DeviceVerificationResult {
  return {
    state: 'idle',
    currentDeviceId: getOrCreateBrowserDeviceId(),
    activeSlotId: null,
    slots: [],
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setTheme, setColorTheme } = useTheme();
  const { setLocale } = useLocale();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [deviceVerification, setDeviceVerification] = useState<DeviceVerificationResult>(
    createIdleDeviceResult
  );
  const [connectionState, setConnectionState] = useState<
    'checking' | 'online' | 'offline' | 'unconfigured'
  >(isFirebaseConfigured ? 'checking' : 'unconfigured');

  const deviceCheckSeqRef = useRef(0);
  const inFlightDeviceCheckRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);
  const verifiedUidRef = useRef<string | null>(null);
  const activeUidRef = useRef<string | null>(null);

  const applyProfileVisualPrefs = useCallback(
    (userProfile: UserProfile) => {
      if (userProfile.preferences.theme) {
        setTheme(userProfile.preferences.theme);
      }
      if (userProfile.preferences.colorTheme) {
        setColorTheme(userProfile.preferences.colorTheme);
      }
      if (userProfile.preferences.locale === 'ar' || userProfile.preferences.locale === 'en') {
        setLocale(userProfile.preferences.locale);
      }
    },
    [setColorTheme, setLocale, setTheme]
  );

  useEffect(() => {
    let active = true;
    testFirestoreConnection().then((state) => {
      if (active) setConnectionState(state);
    });
    return () => {
      active = false;
    };
  }, []);

  const runDeviceVerification = useCallback(async (uid: string, showCheckingState = true) => {
    if (inFlightDeviceCheckRef.current?.uid === uid) {
      return inFlightDeviceCheckRef.current.promise;
    }

    const seq = ++deviceCheckSeqRef.current;
    if (showCheckingState) {
      setDeviceVerification((prev) => ({
        ...prev,
        state: 'checking',
        errorMessage: undefined,
      }));
    }

    const task = (async () => {
      try {
        const result = await verifyOrRegisterDevice(uid);
        if (deviceCheckSeqRef.current !== seq || activeUidRef.current !== uid) {
          return;
        }
        if (result.state === 'authorized') {
          verifiedUidRef.current = uid;
        } else {
          verifiedUidRef.current = null;
        }
        setDeviceVerification(result);
      } finally {
        if (inFlightDeviceCheckRef.current?.uid === uid) {
          inFlightDeviceCheckRef.current = null;
        }
      }
    })();

    inFlightDeviceCheckRef.current = { uid, promise: task };
    return task;
  }, []);

  const clearLocalSessionState = useCallback(() => {
    verifiedUidRef.current = null;
    inFlightDeviceCheckRef.current = null;
    activeUidRef.current = null;
    setUser(null);
    setProfile(null);
    setIsNewAccount(false);
    setAuthError(null);
    setDeviceVerification(createIdleDeviceResult());
  }, []);

  const hydrateUser = useCallback(
    async (firebaseUser: User | null) => {
      setActiveStorageUid(firebaseUser?.uid ?? null);
      activeUidRef.current = firebaseUser?.uid ?? null;

      if (!firebaseUser) {
        clearLocalSessionState();
        setAuthReady(true);
        return;
      }

      setUser(firebaseUser);
      setAuthError(null);

      try {
        const { profile: userProfile, isNewAccount: createdNow } =
          await ensureUserProfile(firebaseUser);
        if (activeUidRef.current !== firebaseUser.uid) return;
        setProfile(userProfile);
        if (createdNow) {
          setIsNewAccount(true);
        }
        applyProfileVisualPrefs(userProfile);

        if (firebaseUser.emailVerified && hasFullAppAccess(firebaseUser, userProfile)) {
          await runDeviceVerification(
            firebaseUser.uid,
            verifiedUidRef.current !== firebaseUser.uid
          );
        } else {
          verifiedUidRef.current = null;
          setDeviceVerification(createIdleDeviceResult());
        }
      } catch (error) {
        if (isDeletedOrInvalidAuthError(error)) {
          const uid = firebaseUser.uid;
          clearLocalSessionState();
          await signOutUser(uid).catch(() => {});
          setAuthReady(true);
          return;
        }
        setAuthError(toArabicErrorMessage(error));
      } finally {
        setAuthReady(true);
      }
    },
    [applyProfileVisualPrefs, clearLocalSessionState, runDeviceVerification]
  );

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      void hydrateUser(firebaseUser);
    });

    return () => {
      unsubscribe();
    };
  }, [hydrateUser]);

  // Live Firestore profile subscription + automatic clean sign-out when account is deleted remotely
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !user.emailVerified) return;

    const unsubscribe = subscribeUserProfile(
      user,
      (liveProfile) => {
        if (activeUidRef.current !== user.uid) return;
        setProfile(liveProfile);
        applyProfileVisualPrefs(liveProfile);

        if (hasFullAppAccess(user, liveProfile)) {
          if (verifiedUidRef.current !== user.uid) {
            void runDeviceVerification(user.uid, true);
          }
        } else {
          verifiedUidRef.current = null;
          setDeviceVerification(createIdleDeviceResult());
        }
      },
      () => {
        // Ignore transient offline listener warnings; existing state handles retry
      },
      () => {
        // Account profile deleted from another device -> sign out & wipe cache cleanly
        const uid = user.uid;
        clearLocalSessionState();
        void signOutUser(uid).catch(() => {});
      }
    );

    return () => {
      unsubscribe();
    };
  }, [applyProfileVisualPrefs, clearLocalSessionState, runDeviceVerification, user]);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const handleOnline = () => {
      void testFirestoreConnection().then((state) => setConnectionState(state));
      const currentUser = auth?.currentUser;
      if (!currentUser) return;
      if (!profile) {
        void hydrateUser(currentUser);
      } else if (currentUser.emailVerified && hasFullAppAccess(currentUser, profile)) {
        void runDeviceVerification(currentUser.uid, false);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [hydrateUser, profile, runDeviceVerification]);

  const refreshSession = useCallback(async () => {
    const state = await testFirestoreConnection();
    setConnectionState(state);
    if (!auth?.currentUser) return;
    try {
      const updated = await reloadCurrentUser(auth.currentUser);
      verifiedUidRef.current = null;
      await hydrateUser(updated);
    } catch (error) {
      if (isDeletedOrInvalidAuthError(error)) {
        const uid = auth.currentUser.uid;
        clearLocalSessionState();
        await signOutUser(uid).catch(() => {});
        return;
      }
      throw error;
    }
  }, [clearLocalSessionState, hydrateUser]);

  const recheckDeviceAccess = useCallback(async () => {
    if (!user || !user.emailVerified || !hasFullAppAccess(user, profile)) return;
    await runDeviceVerification(user.uid, true);
  }, [profile, runDeviceVerification, user]);

  const saveDisplayName = useCallback(
    async (name: string) => {
      if (!user || !user.emailVerified || !hasFullAppAccess(user, profile)) return;
      const saved = await updateUserDisplayName(user, name);
      setProfile((prev) => (prev ? { ...prev, displayName: saved } : prev));
    },
    [profile, user]
  );

  const savePreferences = useCallback(
    async (prefs: UserPreferences) => {
      setTheme(prefs.theme);
      if (prefs.colorTheme) {
        setColorTheme(prefs.colorTheme);
      }
      if (prefs.locale === 'ar' || prefs.locale === 'en') {
        setLocale(prefs.locale);
      }
      setProfile((prev) => (prev ? { ...prev, preferences: prefs } : prev));
      if (user && user.emailVerified && hasFullAppAccess(user, profile)) {
        await updateUserPreferences(user.uid, prefs);
      }
    },
    [profile, setColorTheme, setLocale, setTheme, user]
  );

  const consumeNewAccountFlag = useCallback(() => {
    setIsNewAccount(false);
  }, []);

  const deleteAccount = useCallback(
    async (password?: string) => {
      const targetUser = auth?.currentUser ?? user;
      if (!targetUser) return;
      await deleteUserAccountAndData(targetUser, password);
      clearLocalSessionState();
    },
    [clearLocalSessionState, user]
  );

  const logout = useCallback(async () => {
    const uid = user?.uid;
    clearLocalSessionState();
    await signOutUser(uid);
  }, [clearLocalSessionState, user]);

  const needsEmailVerification = Boolean(user && !user.emailVerified);
  const isApprovedAndLicensed = hasFullAppAccess(user, profile);
  const canAccessAppData = Boolean(
    user &&
      !needsEmailVerification &&
      isApprovedAndLicensed &&
      deviceVerification.state === 'authorized'
  );

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        profile,
        isNewAccount,
        consumeNewAccountFlag,
        needsEmailVerification,
        isApprovedAndLicensed,
        deviceVerification,
        canAccessAppData,
        firebaseReady: isFirebaseConfigured,
        connectionState,
        authError,
        refreshSession,
        recheckDeviceAccess,
        saveDisplayName,
        savePreferences,
        deleteAccount,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext must be used inside AuthProvider');
  return ctx;
}
