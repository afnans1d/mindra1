import { onAuthStateChanged, type User } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  clearAccountDeletionState,
  findRecoverableAccountDeletionState,
  readAccountDeletionState,
  toAccountDeletionStateFromLock,
  tryWriteAccountDeletionState,
  type AccountDeletionState,
} from '../lib/accountDeletionState';
import { auth, isFirebaseConfigured, testFirestoreConnection } from '../lib/firebase';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { setActiveStorageUid } from '../lib/sync/offlineStore';
import {
  getUidDeletionLockFromServer,
  subscribeUidDeletionLock,
} from '../services/accountDeletionService';
import {
  applyVerifiedAuthRecoveryOutcome,
  completeLocalCleanupAfterConfirmedSignedOutAuth,
  deleteUserAccountAndData,
  ensureUserProfile,
  getPendingAccountDeletionState,
  recoverInterruptedAccountDeletionWithDeps,
  reloadCurrentUser,
  retryPendingLocalCleanup,
  signOutUser,
  subscribeUserProfile,
  syncLocalDeletionMirrorFromLock,
  updateUserDisplayName,
  updateUserPreferences,
  verifyCurrentAuthAccountForRecovery,
  verifyEmailPasswordAndCompleteSignedOutDeletion,
} from '../services/authService';
import {
  getOrCreateBrowserDeviceId,
  verifyOrRegisterDevice,
  type DeviceVerificationResult,
} from '../services/licenseDeviceService';
import {
  hasDirectPrimaryOwnerAccess,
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
  deletionState: AccountDeletionState | null;
  refreshSession: () => Promise<void>;
  recheckDeviceAccess: () => Promise<void>;
  saveDisplayName: (name: string) => Promise<void>;
  savePreferences: (prefs: UserPreferences) => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  resumeAccountDeletion: (
    password?: string,
    options?: { confirmManualLocalCleanup?: boolean }
  ) => Promise<void>;
  dismissPreMutationDeletionFailure: () => void;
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
  const [deletionState, setDeletionState] = useState<AccountDeletionState | null>(null);
  const [deviceVerification, setDeviceVerification] = useState<DeviceVerificationResult>(
    createIdleDeviceResult
  );
  const [connectionState, setConnectionState] = useState<
    'checking' | 'online' | 'offline' | 'unconfigured'
  >(isFirebaseConfigured ? 'checking' : 'unconfigured');

  const deviceCheckSeqRef = useRef(0);
  const inFlightDeviceCheckRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);
  const verifiedUidRef = useRef<string | null>(null);
  const attemptedDeviceCheckUidRef = useRef<string | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const isDeletingAccountRef = useRef(false);
  const deviceStateRef = useRef(deviceVerification.state);
  deviceStateRef.current = deviceVerification.state;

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
        attemptedDeviceCheckUidRef.current = uid;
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

  const clearLocalSessionState = useCallback((preserveDeletionState = false) => {
    verifiedUidRef.current = null;
    attemptedDeviceCheckUidRef.current = null;
    inFlightDeviceCheckRef.current = null;
    activeUidRef.current = null;
    setUser(null);
    setProfile(null);
    setIsNewAccount(false);
    setAuthError(null);
    if (!preserveDeletionState) {
      setDeletionState(null);
    }
    setDeviceVerification(createIdleDeviceResult());
  }, []);

  const hydrateUser = useCallback(
    async (firebaseUser: User | null) => {
      setActiveStorageUid(firebaseUser?.uid ?? null);
      activeUidRef.current = firebaseUser?.uid ?? null;

      if (!firebaseUser) {
        if (isDeletingAccountRef.current) {
          clearLocalSessionState(true);
          setAuthReady(true);
          return;
        }
        clearLocalSessionState(false);
        setDeletionState(findRecoverableAccountDeletionState());
        setAuthReady(true);
        return;
      }

      setUser(firebaseUser);
      setAuthError(null);

      // Check both local deletion state AND UID-scoped Firestore lock (`users/{uid}/accountDeletion/state`)
      let pendingDeletion = getPendingAccountDeletionState(firebaseUser.uid);
      if (!pendingDeletion && firebaseUser.emailVerified) {
        try {
          const cloudLock = await getUidDeletionLockFromServer(firebaseUser.uid);
          if (activeUidRef.current !== firebaseUser.uid) return;
          if (cloudLock) {
            pendingDeletion = syncLocalDeletionMirrorFromLock(
              cloudLock,
              firebaseUser.email || ''
            );
          }
        } catch {
          // Defer transient network failures to ensureUserProfile
        }
      }

      setDeletionState(pendingDeletion);
      if (
        pendingDeletion &&
        pendingDeletion.status !== 'completed' &&
        (pendingDeletion.stages.permissionCheck === 'succeeded' ||
          pendingDeletion.stages.firestore === 'succeeded' ||
          pendingDeletion.stages.auth === 'running' ||
          pendingDeletion.stages.auth === 'succeeded' ||
          pendingDeletion.cloudLockStatus === 'cloud_deleted')
      ) {
        setProfile(null);
        verifiedUidRef.current = null;
        setDeviceVerification(createIdleDeviceResult());

        if (pendingDeletion.stages.auth === 'running') {
          try {
            const verification = await verifyCurrentAuthAccountForRecovery(
              firebaseUser.uid,
              firebaseUser
            );
            if (verification.outcome === 'deleted' || verification.outcome === 'still_exists') {
              const resolved = applyVerifiedAuthRecoveryOutcome(
                pendingDeletion,
                verification.outcome,
                { verificationSource: verification.verificationSource }
              );
              tryWriteAccountDeletionState(resolved, 'auth');
              if (!activeUidRef.current || activeUidRef.current === firebaseUser.uid) {
                setDeletionState(resolved);
              }
            }
          } catch {
            // Keep pendingDeletion as auth:running if probe hits transient error
          }
        }

        setAuthReady(true);
        return;
      }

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
          const keepOwnerAccessDuringRecheck =
            hasDirectPrimaryOwnerAccess(firebaseUser) && deviceStateRef.current === 'error';
          await runDeviceVerification(
            firebaseUser.uid,
            verifiedUidRef.current !== firebaseUser.uid && !keepOwnerAccessDuringRecheck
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
        const pendingAfterErr = getPendingAccountDeletionState(firebaseUser.uid);
        if (pendingAfterErr) {
          setDeletionState(pendingAfterErr);
          setProfile(null);
        } else {
          setAuthError(toArabicErrorMessage(error));
        }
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

  // Live UID deletion lock listener across all devices signed into the same account
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !user.emailVerified) return;

    const unsubscribe = subscribeUidDeletionLock(
      user.uid,
      (cloudLock) => {
        if (activeUidRef.current !== user.uid || isDeletingAccountRef.current) return;
        if (!cloudLock) return;

        const mirror = toAccountDeletionStateFromLock(
          { ...cloudLock, email: user.email || '' },
          readAccountDeletionState(user.uid)
        );
        tryWriteAccountDeletionState(mirror, 'permissionCheck');
        setDeletionState(mirror);
        setProfile(null);
        verifiedUidRef.current = null;
        setDeviceVerification(createIdleDeviceResult());
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
          window.dispatchEvent(
            new CustomEvent('mindra:before-account-delete', { detail: { uid: user.uid } })
          );
        }
      },
      () => {
        // Ignore transient offline listener issues
      }
    );

    return () => {
      unsubscribe();
    };
  }, [user]);

  // Live Firestore profile subscription + automatic clean sign-out when account is deleted remotely
  useEffect(() => {
    if (
      !isFirebaseConfigured ||
      !user ||
      !user.emailVerified ||
      (deletionState &&
        deletionState.status !== 'completed' &&
        (deletionState.stages.permissionCheck === 'succeeded' ||
          deletionState.stages.firestore === 'succeeded'))
    ) {
      return;
    }

    const unsubscribe = subscribeUserProfile(
      user,
      (liveProfile) => {
        if (activeUidRef.current !== user.uid) return;
        setProfile(liveProfile);
        applyProfileVisualPrefs(liveProfile);

        if (hasFullAppAccess(user, liveProfile)) {
          if (
            verifiedUidRef.current !== user.uid &&
            attemptedDeviceCheckUidRef.current !== user.uid
          ) {
            void runDeviceVerification(user.uid, true);
          }
        } else {
          verifiedUidRef.current = null;
          attemptedDeviceCheckUidRef.current = null;
          setDeviceVerification(createIdleDeviceResult());
        }
      },
      () => {
        // Ignore transient offline listener warnings; existing state handles retry
      },
      () => {
        // Never treat local deletion pipeline progress as passive sign-out
        const uid = user.uid;
        if (isDeletingAccountRef.current || getPendingAccountDeletionState(uid)) {
          return;
        }
        clearLocalSessionState();
        void signOutUser(uid).catch(() => {});
      }
    );

    return () => {
      unsubscribe();
    };
  }, [
    applyProfileVisualPrefs,
    clearLocalSessionState,
    deletionState,
    runDeviceVerification,
    user,
  ]);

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
      attemptedDeviceCheckUidRef.current = null;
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

  const resumeAccountDeletion = useCallback(
    async (password?: string, options?: { confirmManualLocalCleanup?: boolean }) => {
      const targetUser = auth?.currentUser ?? user;
      const activePending =
        (targetUser ? getPendingAccountDeletionState(targetUser.uid) : null) ??
        deletionState ??
        findRecoverableAccountDeletionState();

      if (
        activePending &&
        activePending.status !== 'completed' &&
        (activePending.stages.auth === 'succeeded' ||
          activePending.stages.auth === 'running' ||
          activePending.cloudLockStatus === 'cloud_deleted')
      ) {
        isDeletingAccountRef.current = true;
        try {
          let finalState: AccountDeletionState;
          if (activePending.stages.auth === 'running' && options?.confirmManualLocalCleanup) {
            finalState = await completeLocalCleanupAfterConfirmedSignedOutAuth(
              activePending,
              setDeletionState
            );
          } else if (
            activePending.stages.auth === 'running' &&
            (!targetUser || targetUser.uid !== activePending.uid) &&
            password?.trim()
          ) {
            finalState = await verifyEmailPasswordAndCompleteSignedOutDeletion(
              activePending,
              password.trim(),
              setDeletionState
            );
          } else {
            finalState = await recoverInterruptedAccountDeletionWithDeps({
              pendingState: activePending,
              probeAuthAccount: () =>
                verifyCurrentAuthAccountForRecovery(activePending.uid, targetUser),
              runLocalCleanupOnly: (resolvedState) =>
                retryPendingLocalCleanup(resolvedState, setDeletionState),
              runRemainingDeletionPipeline: (resolvedState, activeUser) =>
                deleteUserAccountAndData(activeUser, password, setDeletionState, resolvedState),
              onStateChange: setDeletionState,
            });
          }

          if (finalState.status === 'completed') {
            clearLocalSessionState(false);
          }
        } catch (err) {
          const latest =
            getPendingAccountDeletionState(activePending.uid) ??
            findRecoverableAccountDeletionState();
          if (latest) {
            setDeletionState(latest);
          }
          throw err;
        } finally {
          isDeletingAccountRef.current = false;
        }
        return;
      }

      if (targetUser) {
        isDeletingAccountRef.current = true;
        try {
          const finalState = await deleteUserAccountAndData(
            targetUser,
            password,
            (nextState) => {
              setDeletionState(nextState);
            }
          );
          if (finalState.status === 'completed') {
            clearLocalSessionState(false);
          }
        } catch (err) {
          const latest = getPendingAccountDeletionState(targetUser.uid);
          if (latest) {
            setDeletionState(latest);
          }
          throw err;
        } finally {
          isDeletingAccountRef.current = false;
        }
      }
    },
    [clearLocalSessionState, deletionState, user]
  );

  const deleteAccount = useCallback(
    async (password?: string) => {
      await resumeAccountDeletion(password);
    },
    [resumeAccountDeletion]
  );

  const dismissPreMutationDeletionFailure = useCallback(() => {
    if (
      !deletionState ||
      deletionState.status !== 'failed' ||
      deletionState.stages.permissionCheck === 'succeeded' ||
      deletionState.stages.firestore !== 'pending' ||
      deletionState.stages.storage !== 'pending' ||
      deletionState.stages.auth !== 'pending' ||
      deletionState.stages.localCleanup !== 'pending'
    ) {
      return;
    }
    if (deletionState.uid) {
      clearAccountDeletionState(deletionState.uid);
    }
    setDeletionState(null);
  }, [deletionState]);

  const logout = useCallback(async () => {
    const uid = user?.uid;
    clearLocalSessionState(false);
    await signOutUser(uid);
  }, [clearLocalSessionState, user]);

  const needsEmailVerification = Boolean(user && !user.emailVerified);
  const isPrimaryOwnerVerified = hasDirectPrimaryOwnerAccess(user);
  const isApprovedAndLicensed = hasFullAppAccess(user, profile);
  const isLockedForDeletion = Boolean(
    deletionState &&
      deletionState.status !== 'completed' &&
      (deletionState.stages.permissionCheck === 'succeeded' ||
        deletionState.stages.firestore === 'succeeded' ||
        deletionState.cloudLockStatus === 'cloud_deleted')
  );
  const canAccessAppData = Boolean(
    user &&
      !needsEmailVerification &&
      !isLockedForDeletion &&
      isApprovedAndLicensed &&
      (deviceVerification.state === 'authorized' ||
        (isPrimaryOwnerVerified && deviceVerification.state === 'error'))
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
        deletionState,
        refreshSession,
        recheckDeviceAccess,
        saveDisplayName,
        savePreferences,
        deleteAccount,
        resumeAccountDeletion,
        dismissPreMutationDeletionFailure,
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
