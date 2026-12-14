import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, LogOut, RefreshCw, XCircle } from 'lucide-react';
import { BrandLoader } from '../components/common/BrandLoader';
import { AppShell, type AppRouteKey } from '../components/navigation/AppShell';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useAuth } from '../hooks/useAuth';
import {
  AccountDeletionStageError,
  DELETION_STAGE_LABELS,
  type DeletionStageKey,
} from '../lib/accountDeletionState';
import { firebaseMissingKeys } from '../lib/firebase';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { AccountStatusPage } from '../pages/AccountStatusPage';
import { CalendarPage } from '../pages/CalendarPage';
import { DashboardPage } from '../pages/DashboardPage';
import { LoginPage } from '../pages/LoginPage';
import { SettingsPage } from '../pages/SettingsPage';
import { StatsPage } from '../pages/StatsPage';
import { WelcomePage } from '../pages/WelcomePage';

const ORDERED_DELETION_STAGES: DeletionStageKey[] = [
  'reauth',
  'permissionCheck',
  'firestore',
  'storage',
  'auth',
  'localCleanup',
];

export const MindraRoutes: React.FC = () => {
  const {
    authReady,
    user,
    profile,
    needsEmailVerification,
    canAccessAppData,
    deviceVerification,
    firebaseReady,
    authError,
    deletionState,
    refreshSession,
    resumeAccountDeletion,
    logout,
  } = useAuth();
  const { syncStatus, flushPendingQueue } = useMindraData();
  const { locale, isRtl, t } = useLocale();

  const [preAuthScreen, setPreAuthScreen] = useState<'welcome' | 'login'>('welcome');
  const [activeRoute, setActiveRoute] = useState<AppRouteKey>('dashboard');
  const [journalJumpSignal, setJournalJumpSignal] = useState<{
    dateKey?: string;
    nonce: number;
  } | null>(null);
  const [resumePassword, setResumePassword] = useState('');
  const [needsResumePassword, setNeedsResumePassword] = useState(false);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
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

  const isPasswordProvider =
    user?.providerData.some((p) => p.providerId === 'password') ?? false;
  const isSignedOutIndeterminateAuth = Boolean(
    !user &&
      deletionState &&
      deletionState.status !== 'completed' &&
      deletionState.serverStatus !== 'closed' &&
      deletionState.stages.auth === 'running' &&
      deletionState.stages.localCleanup !== 'succeeded'
  );
  const hasInterruptedDeletionRecovery = Boolean(
    deletionState &&
      deletionState.status !== 'completed' &&
      deletionState.serverStatus !== 'closed' &&
      ((user &&
        (deletionState.stages.firestore === 'succeeded' ||
          deletionState.stages.auth === 'running' ||
          deletionState.stages.auth === 'succeeded' ||
          deletionState.serverStatus === 'auth_verified_deleted')) ||
        (!user &&
          deletionState.stages.localCleanup !== 'succeeded' &&
          (deletionState.stages.auth === 'succeeded' ||
            deletionState.stages.auth === 'running' ||
            deletionState.serverStatus === 'auth_verified_deleted')))
  );

  const handleResumeDeletion = async (confirmManualLocalCleanup = false) => {
    if (resumeBusy) return;
    if (
      !confirmManualLocalCleanup &&
      needsResumePassword &&
      isPasswordProvider &&
      !resumePassword.trim()
    ) {
      setResumeError(
        t('أدخل كلمة المرور الحالية لاستكمال حذف الحساب.', 'Enter your current password to resume deletion.')
      );
      return;
    }
    setResumeBusy(true);
    setResumeError(null);
    try {
      await resumeAccountDeletion(
        confirmManualLocalCleanup ? undefined : resumePassword.trim() || undefined,
        confirmManualLocalCleanup ? { confirmManualLocalCleanup: true } : undefined
      );
      setResumePassword('');
      setNeedsResumePassword(false);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/requires-recent-login' && isPasswordProvider) {
        setNeedsResumePassword(true);
        setResumeError(
          t(
            'أدخل كلمة المرور الحالية لتأكيد هويتك ثم اضغط استكمال حذف الحساب.',
            'Enter your current password to verify your identity, then resume deletion.'
          )
        );
      } else {
        setResumeError(toArabicErrorMessage(err));
      }
    } finally {
      setResumeBusy(false);
    }
  };

  if (!authReady) {
    return (
      <BrandLoader
        fullScreen
        size="lg"
        label={t('جارٍ تجهيز مساحتك في MINDRA...', 'Preparing your MINDRA space...')}
      />
    );
  }

  if (hasInterruptedDeletionRecovery && deletionState) {
    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="min-h-dvh flex items-center justify-center text-[var(--text-primary)] px-6 py-8"
      >
        <div className="w-full max-w-lg rounded-[2rem] ios-glass-floating p-6 sm:p-7 space-y-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold">
                {t('استكمال حذف الحساب', 'Resume Account Deletion')}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                {isSignedOutIndeterminateAuth
                  ? t(
                      'توقفت عملية حذف الحساب أثناء حذف حساب المصادقة (Firebase Auth) وأصبحت الجلسة غير مسجّلة الدخول. لا يفترض التطبيق نجاح الحذف أو فشله تلقائيًا؛ يمكنك التحقق بكلمة المرور أو تأكيد تنظيف بيانات المتصفح بعد التحقق من حالة الحساب.',
                      'Account deletion was interrupted during Firebase Auth removal while signed out. The app will not guess whether Auth deletion succeeded or failed; verify with your password or confirm local browser cleanup after verifying account status.'
                    )
                  : t(
                      'توقفت عملية حذف الحساب في مرحلة متأخرة قبل اكتمال التنظيف النهائي. يمكنك استكمال الحذف من المرحلة المتوقفة بأمان دون إعادة إنشاء الحساب.',
                      'Account deletion stopped mid-process before final cleanup finished. You can safely resume from the failed stage without recreating the account.'
                    )}
              </p>
            </div>
          </div>

          <ul className="space-y-2 rounded-2xl ios-glass-subtle p-4 text-xs sm:text-sm">
            {ORDERED_DELETION_STAGES.map((stageKey) => {
              const st = deletionState.stages[stageKey];
              const label = DELETION_STAGE_LABELS[stageKey][locale === 'en' ? 'en' : 'ar'];
              return (
                <li key={stageKey} className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text-primary)]">{label}</span>
                  <span className="inline-flex items-center gap-1 shrink-0 font-semibold">
                    {st === 'succeeded' && (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
                        <span className="text-[var(--status-success)]">{t('مكتمل', 'Done')}</span>
                      </>
                    )}
                    {st === 'failed' && (
                      <>
                        <XCircle className="h-4 w-4 text-[var(--status-danger)]" />
                        <span className="text-[var(--status-danger)]">{t('فشل', 'Failed')}</span>
                      </>
                    )}
                    {st === 'running' && (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
                        <span>
                          {stageKey === 'auth' && !user
                            ? t('غير مؤكد', 'Unconfirmed')
                            : t('قيد التنفيذ', 'Running')}
                        </span>
                      </>
                    )}
                    {st === 'pending' && (
                      <>
                        <Clock className="h-4 w-4 text-[var(--text-muted)]" />
                        <span className="text-[var(--text-muted)]">{t('بانتظار', 'Pending')}</span>
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>

          {(resumeError || deletionState.lastErrorMessage) && (
            <p
              role="alert"
              className="rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--status-danger)]"
            >
              {resumeError ||
                (deletionState.failedStage
                  ? toArabicErrorMessage(
                      new AccountDeletionStageError(
                        deletionState.failedStage,
                        deletionState.lastErrorCode || 'unknown',
                        deletionState.lastErrorMessage || ''
                      )
                    )
                  : deletionState.lastErrorMessage)}
            </p>
          )}

          {((user &&
            isPasswordProvider &&
            (needsResumePassword || deletionState.lastErrorCode === 'auth/requires-recent-login')) ||
            (isSignedOutIndeterminateAuth && Boolean(deletionState.email))) && (
            <div>
              <label
                htmlFor="resume-delete-password"
                className="block text-xs font-semibold text-[var(--text-primary)] mb-1"
              >
                {isSignedOutIndeterminateAuth
                  ? t(
                      `كلمة المرور للتحقق من (${deletionState.email}) — اختياري لحسابات البريد:`,
                      `Password to verify (${deletionState.email}) — optional for email accounts:`
                    )
                  : t('كلمة المرور الحالية:', 'Current password:')}
              </label>
              <input
                id="resume-delete-password"
                type="password"
                autoComplete="current-password"
                value={resumePassword}
                onChange={(e) => {
                  setResumePassword(e.target.value);
                  if (resumeError) setResumeError(null);
                }}
                placeholder="••••••••"
                className="w-full rounded-xl ios-input px-3.5 py-2 text-sm outline-none"
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            {(!isSignedOutIndeterminateAuth ||
              Boolean(resumePassword.trim()) ||
              Boolean(deletionState.operationId)) && (
              <button
                type="button"
                disabled={resumeBusy}
                onClick={() => void handleResumeDeletion(false)}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[var(--status-danger)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50 transition"
              >
                <RefreshCw className={`h-4 w-4 ${resumeBusy ? 'animate-spin' : ''}`} />
                <span>
                  {resumeBusy
                    ? t('جارٍ الاستكمال...', 'Resuming...')
                    : t('استكمال حذف الحساب', 'Resume account deletion')}
                </span>
              </button>
            )}
            {isSignedOutIndeterminateAuth && (
              <button
                type="button"
                disabled={resumeBusy}
                onClick={() => void handleResumeDeletion(true)}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-full ios-glass-subtle px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:opacity-90 disabled:opacity-50 transition"
              >
                <span>
                  {t('تأكيد تنظيف بيانات المتصفح المحلية', 'Confirm local browser cleanup')}
                </span>
              </button>
            )}
            {user && (
              <button
                type="button"
                disabled={resumeBusy}
                onClick={() => void logout()}
                className="inline-flex items-center justify-center gap-2 rounded-full ios-glass-subtle px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:opacity-90 transition"
              >
                <LogOut className="h-4 w-4" />
                <span>{t('تسجيل الخروج', 'Sign out')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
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

  // Wait cleanly during initial device check for approved users so UI doesn't flicker
  if (!canAccessAppData) {
    if (deviceVerification.state === 'checking') {
      return (
        <BrandLoader
          fullScreen
          size="lg"
          label={t('جارٍ التحقق من الوصول...', 'Verifying access...')}
        />
      );
    }

    return <AccountStatusPage />;
  }

  const handleOpenDailyJournalOnHome = (dateKey?: string) => {
    setJournalJumpSignal({ dateKey, nonce: Date.now() });
    setActiveRoute('dashboard');
  };

  return (
    <AppShell
      activeRoute={activeRoute}
      onNavigate={setActiveRoute}
      syncStatus={syncStatus}
      onRetrySync={() => void flushPendingQueue()}
    >
      {activeRoute === 'dashboard' && (
        <DashboardPage journalJumpSignal={journalJumpSignal} />
      )}
      {activeRoute === 'stats' && (
        <StatsPage onWriteOnHome={handleOpenDailyJournalOnHome} />
      )}
      {activeRoute === 'calendar' && <CalendarPage />}
      {activeRoute === 'settings' && (
        <SettingsPage onShowGuide={() => setActiveRoute('dashboard')} />
      )}
    </AppShell>
  );
};
