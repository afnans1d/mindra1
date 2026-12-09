import React, { useEffect, useRef, useState } from 'react';
import { BrandLoader } from '../components/common/BrandLoader';
import { AppShell, type AppRouteKey } from '../components/navigation/AppShell';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useAuth } from '../hooks/useAuth';
import { firebaseMissingKeys } from '../lib/firebase';
import { AccountStatusPage } from '../pages/AccountStatusPage';
import { AdminPage } from '../pages/AdminPage';
import { CalendarPage } from '../pages/CalendarPage';
import { DashboardPage } from '../pages/DashboardPage';
import { LoginPage } from '../pages/LoginPage';
import { SettingsPage } from '../pages/SettingsPage';
import { StatsPage } from '../pages/StatsPage';
import { WelcomePage } from '../pages/WelcomePage';

export const MindraRoutes: React.FC = () => {
  const {
    authReady,
    user,
    profile,
    needsEmailVerification,
    isAdmin,
    canAccessAppData,
    deviceVerification,
    firebaseReady,
    authError,
    refreshSession,
    logout,
  } = useAuth();
  const { syncStatus, flushPendingQueue } = useMindraData();
  const { isRtl, t } = useLocale();

  const [preAuthScreen, setPreAuthScreen] = useState<'welcome' | 'login'>('welcome');
  const [activeRoute, setActiveRoute] = useState<AppRouteKey>('dashboard');
  const [journalJumpSignal, setJournalJumpSignal] = useState<{
    dateKey?: string;
    nonce: number;
  } | null>(null);
  const wasSignedInRef = useRef(false);

  useEffect(() => {
    if (user) {
      wasSignedInRef.current = true;
      return;
    }
    setActiveRoute('dashboard');
    setJournalJumpSignal(null);
    if (wasSignedInRef.current) {
      wasSignedInRef.current = false;
      setPreAuthScreen('login');
    }
  }, [user]);

  useEffect(() => {
    if (!canAccessAppData && isAdmin) {
      setActiveRoute('admin');
    } else if (canAccessAppData && activeRoute === 'admin' && !isAdmin) {
      setActiveRoute('dashboard');
    }
  }, [activeRoute, canAccessAppData, isAdmin]);

  if (!authReady) {
    return (
      <BrandLoader
        fullScreen
        size="lg"
        label={t('جارٍ تجهيز مساحتك في MINDRA...', 'Preparing your MINDRA space...')}
      />
    );
  }

  if (!user) {
    if (preAuthScreen === 'welcome') {
      return (
        <WelcomePage
          onContinue={() => setPreAuthScreen('login')}
          firebaseReady={firebaseReady}
          missingKeys={firebaseMissingKeys}
        />
      );
    }
    return <LoginPage onBackToWelcome={() => setPreAuthScreen('welcome')} />;
  }

  if (needsEmailVerification) {
    return <LoginPage onBackToWelcome={() => setPreAuthScreen('welcome')} />;
  }

  if (authError && !profile) {
    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="min-h-dvh flex items-center justify-center text-[var(--text-primary)] px-6"
      >
        <div className="w-full max-w-md rounded-[2rem] ios-glass-floating p-6 text-center space-y-4">
          <h2 className="text-lg font-semibold">
            {t('تعذر تحميل بيانات الحساب', 'Unable to load account data')}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{authError}</p>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="flex-1 rounded-full mindra-gradient-bg px-4 py-2.5 text-sm font-medium hover:opacity-90 transition"
            >
              {t('إعادة المحاولة', 'Try again')}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="flex-1 rounded-full ios-glass-subtle px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:opacity-90 transition"
            >
              {t('تسجيل الخروج', 'Sign out')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <BrandLoader
        fullScreen
        size="lg"
        label={t('جارٍ التحقق من حالة الحساب...', 'Checking account status...')}
      />
    );
  }

  // Wait cleanly during initial device check for non-admin approved users so UI doesn't flicker
  if (!canAccessAppData) {
    if (isAdmin) {
      return (
        <AppShell
          activeRoute="admin"
          onNavigate={setActiveRoute}
          syncStatus={syncStatus}
          onRetrySync={() => void flushPendingQueue()}
        >
          <AdminPage />
        </AppShell>
      );
    }

    if (deviceVerification.state === 'checking') {
      return (
        <BrandLoader
          fullScreen
          size="lg"
          label={t('جارٍ التحقق من الترخيص والجهاز...', 'Verifying license & device...')}
        />
      );
    }

    return <AccountStatusPage />;
  }

  const handleOpenDailyJournalOnHome = (dateKey?: string) => {
    setJournalJumpSignal({ dateKey, nonce: Date.now() });
    setActiveRoute('dashboard');
  };

  const resolvedRoute: AppRouteKey =
    activeRoute === 'admin' && !isAdmin ? 'dashboard' : activeRoute;

  return (
    <AppShell
      activeRoute={resolvedRoute}
      onNavigate={setActiveRoute}
      syncStatus={syncStatus}
      onRetrySync={() => void flushPendingQueue()}
    >
      {resolvedRoute === 'dashboard' && (
        <DashboardPage journalJumpSignal={journalJumpSignal} />
      )}
      {resolvedRoute === 'stats' && (
        <StatsPage onWriteOnHome={handleOpenDailyJournalOnHome} />
      )}
      {resolvedRoute === 'calendar' && <CalendarPage />}
      {resolvedRoute === 'settings' && (
        <SettingsPage onShowGuide={() => setActiveRoute('dashboard')} />
      )}
      {resolvedRoute === 'admin' && isAdmin && <AdminPage />}
    </AppShell>
  );
};
