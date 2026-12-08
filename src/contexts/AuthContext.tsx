import { onAuthStateChanged, type User } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { auth, isFirebaseConfigured, testFirestoreConnection } from '../lib/firebase';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { setActiveStorageUid } from '../lib/sync/offlineStore';
import {
  deleteUserAccountAndData,
  ensureUserProfile,
  reloadCurrentUser,
  signOutUser,
  updateUserDisplayName,
  updateUserPreferences,
} from '../services/authService';
import type { UserPreferences, UserProfile } from '../types/user';
import { useLocale } from './LocaleContext';
import { useTheme } from './ThemeContext';

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  isNewAccount: boolean;
  consumeNewAccountFlag: () => void;
  needsEmailVerification: boolean;
  firebaseReady: boolean;
  connectionState: 'checking' | 'online' | 'offline' | 'unconfigured';
  authError: string | null;
  refreshSession: () => Promise<void>;
  saveDisplayName: (name: string) => Promise<void>;
  savePreferences: (prefs: UserPreferences) => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setTheme, setColorTheme } = useTheme();
  const { setLocale } = useLocale();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<
    'checking' | 'online' | 'offline' | 'unconfigured'
  >(isFirebaseConfigured ? 'checking' : 'unconfigured');

  useEffect(() => {
    let active = true;
    testFirestoreConnection().then((state) => {
      if (active) setConnectionState(state);
    });
    return () => {
      active = false;
    };
  }, []);

  const hydrateUser = useCallback(
    async (firebaseUser: User | null) => {
      setActiveStorageUid(firebaseUser?.uid ?? null);
      if (!firebaseUser) {
        setUser(null);
        setProfile(null);
        setIsNewAccount(false);
        setAuthError(null);
        setAuthReady(true);
        return;
      }

      setUser(firebaseUser);
      setAuthError(null);

      try {
        const { profile: userProfile, isNewAccount: createdNow } =
          await ensureUserProfile(firebaseUser);
        setProfile(userProfile);
        if (createdNow) {
          setIsNewAccount(true);
        }
        if (userProfile.preferences.theme) {
          setTheme(userProfile.preferences.theme);
        }
        if (userProfile.preferences.colorTheme) {
          setColorTheme(userProfile.preferences.colorTheme);
        }
        if (userProfile.preferences.locale === 'ar' || userProfile.preferences.locale === 'en') {
          setLocale(userProfile.preferences.locale);
        }
      } catch (error) {
        setAuthError(toArabicErrorMessage(error));
      } finally {
        setAuthReady(true);
      }
    },
    [setColorTheme, setLocale, setTheme]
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

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const handleOnline = () => {
      void testFirestoreConnection().then((state) => setConnectionState(state));
      if (auth?.currentUser && !profile) {
        void hydrateUser(auth.currentUser);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [hydrateUser, profile]);

  const refreshSession = useCallback(async () => {
    const state = await testFirestoreConnection();
    setConnectionState(state);
    if (!auth?.currentUser) return;
    const updated = await reloadCurrentUser(auth.currentUser);
    await hydrateUser(updated);
  }, [hydrateUser]);

  const saveDisplayName = useCallback(
    async (name: string) => {
      if (!user) return;
      const saved = await updateUserDisplayName(user, name);
      setProfile((prev) => (prev ? { ...prev, displayName: saved } : prev));
    },
    [user]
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
      if (user && user.emailVerified) {
        await updateUserPreferences(user.uid, prefs);
      }
    },
    [setColorTheme, setLocale, setTheme, user]
  );

  const consumeNewAccountFlag = useCallback(() => {
    setIsNewAccount(false);
  }, []);

  const deleteAccount = useCallback(
    async (password?: string) => {
      const targetUser = auth?.currentUser ?? user;
      if (!targetUser) return;
      await deleteUserAccountAndData(targetUser, password);
      setProfile(null);
      setUser(null);
      setIsNewAccount(false);
      setAuthError(null);
    },
    [user]
  );

  const logout = useCallback(async () => {
    const uid = user?.uid;
    setProfile(null);
    setUser(null);
    setIsNewAccount(false);
    setAuthError(null);
    await signOutUser(uid);
  }, [user]);

  const needsEmailVerification = Boolean(user && !user.emailVerified);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        profile,
        isNewAccount,
        consumeNewAccountFlag,
        needsEmailVerification,
        firebaseReady: isFirebaseConfigured,
        connectionState,
        authError,
        refreshSession,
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
