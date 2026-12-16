import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  Globe,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  Wifi,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { requestNewUserGuideReplay } from '../components/common/NewUserGuideTubes';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import {
  AccountDeletionStageError,
  DELETION_STAGE_LABELS,
  type DeletionStageKey,
} from '../lib/accountDeletionState';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { sendPasswordReset } from '../services/authService';
import type { LocaleCode } from '../types/user';

const SETTINGS_DELETION_STAGES: DeletionStageKey[] = [
  'reauth',
  'permissionCheck',
  'firestore',
  'storage',
  'auth',
  'localCleanup',
];

interface SettingsPageProps {
  onShowGuide?: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onShowGuide }) => {
  const {
    user,
    profile,
    deletionState,
    saveDisplayName,
    savePreferences,
    deleteAccount,
    resumeAccountDeletion,
    dismissPreMutationDeletionFailure,
    logout,
  } = useAuth();
  const { syncStatus, flushPendingQueue, reloadAll } = useMindraData();
  const { theme, setTheme } = useTheme();
  const { locale, isRtl, setLocale, t } = useLocale();

  const [displayNameInput, setDisplayNameInput] = useState(
    profile?.displayName || user?.displayName || ''
  );

  useEffect(() => {
    const nextRemoteName = profile?.displayName ?? user?.displayName ?? '';
    if (typeof document !== 'undefined' && document.activeElement?.id === 'settings-name') {
      return;
    }
    setDisplayNameInput(nextRemoteName);
  }, [profile?.displayName, user?.displayName]);
  const [nameSaving, setNameSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [deleteStepOpen, setDeleteStepOpen] = useState(() => deletionState?.status === 'failed');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [needsPasswordReauth, setNeedsPasswordReauth] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (deletionState?.status === 'failed') {
      setDeleteStepOpen(true);
    }
  }, [deletionState?.status]);

  const isPasswordProvider = user?.providerData.some((p) => p.providerId === 'password') ?? false;
  const RowChevron = isRtl ? ChevronLeft : ChevronRight;
  const deleteKeyword = locale === 'en' ? 'DELETE' : 'حذف';
  const hasFailedDeletionToResume = Boolean(
    deletionState && deletionState.status === 'failed'
  );
  const isDeleteConfirmed =
    hasFailedDeletionToResume ||
    deleteConfirmText.trim() === 'حذف' ||
    deleteConfirmText.trim().toUpperCase() === 'DELETE';

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayNameInput.trim() || nameSaving) return;
    setNameSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await saveDisplayName(displayNameInput);
      setStatusMessage(
        t('تم تحديث بيانات الحساب بنجاح.', 'Account profile updated successfully.')
      );
    } catch (err) {
      setErrorMessage(toArabicErrorMessage(err));
    } finally {
      setNameSaving(false);
    }
  };

  const handleThemeChange = (nextTheme: 'light' | 'dark') => {
    setTheme(nextTheme);
    if (profile) {
      void savePreferences({
        ...profile.preferences,
        theme: nextTheme,
      });
    }
  };

  const handleLocaleChange = (nextLocale: LocaleCode) => {
    setLocale(nextLocale);
    if (profile) {
      void savePreferences({
        ...profile.preferences,
        locale: nextLocale,
      });
    }
    setStatusMessage(
      nextLocale === 'en' ? 'Language switched to English.' : 'تم تغيير اللغة إلى العربية.'
    );
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email) return;
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await sendPasswordReset(user.email);
      setStatusMessage(
        t(
          `تم إرسال رابط تغيير كلمة المرور إلى ${user.email}.`,
          `Password reset link sent to ${user.email}.`
        )
      );
    } catch (err) {
      setErrorMessage(toArabicErrorMessage(err));
    }
  };

  const handleDeleteAccount = async () => {
    if (!user || deleteBusy || !isDeleteConfirmed) return;
    if (needsPasswordReauth && isPasswordProvider && !deletePassword.trim()) {
      setDeleteError(
        t('أدخل كلمة المرور الحالية لتأكيد حذف الحساب.', 'Enter your current password to confirm.')
      );
      return;
    }
    setDeleteBusy(true);
    setDeleteError(null);
    setErrorMessage(null);
    try {
      if (hasFailedDeletionToResume) {
        await resumeAccountDeletion(deletePassword.trim() || undefined);
      } else {
        await deleteAccount(deletePassword.trim() || undefined);
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setDeleteError(
          t(
            'تم إلغاء نافذة التأكيد. اضغط مرة أخرى لإتمام حذف الحساب.',
            'Confirmation popup was closed. Tap again to finish deleting your account.'
          )
        );
      } else if (code === 'auth/requires-recent-login' && isPasswordProvider) {
        setNeedsPasswordReauth(true);
        setDeleteError(
          t(
            'أدخل كلمة المرور الحالية لتأكيد هويتك ثم اضغط تأكيد الحذف.',
            'Enter your current password to verify your identity, then confirm deletion.'
          )
        );
      } else {
        setDeleteError(toArabicErrorMessage(err));
      }
      setDeleteBusy(false);
    }
  };

  const avatarLetter = (profile?.displayName || user?.displayName || user?.email || 'M')
    .trim()
    .slice(0, 1);

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="font-display text-3xl font-extrabold mindra-gradient-text">
          {t('الإعدادات', 'Settings')}
        </h1>
      </div>

      {statusMessage && (
        <p className="rounded-2xl bg-[var(--status-success-soft)] px-4 py-3 text-sm font-medium text-[var(--status-success)]">
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p
          role="alert"
          className="rounded-2xl bg-[var(--status-danger-soft)] px-4 py-3 text-sm font-medium text-[var(--status-danger)]"
        >
          {errorMessage}
        </p>
      )}

      {/* Account & Profile Card */}
      <section className="ios-glass rounded-[2rem] p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 pb-5 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            {profile?.photoURL || user?.photoURL ? (
              <img
                src={profile?.photoURL || user?.photoURL || ''}
                alt={profile?.displayName || t('صورة الحساب', 'Profile photo')}
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-full object-cover border border-[var(--border-hairline)] shrink-0"
              />
            ) : (
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full mindra-gradient-bg text-lg font-extrabold">
                {avatarLetter}
              </span>
            )}
            <div className="min-w-0 flex-1 flex flex-col justify-center gap-1">
              <h2 className="text-[17px] sm:text-lg font-extrabold leading-tight tracking-tight text-[var(--text-primary)] truncate [unicode-bidi:isolate]">
                {profile?.displayName ||
                  user?.displayName ||
                  t('الحساب والملف الشخصي', 'Account & Profile')}
              </h2>
              {(profile?.email || user?.email) && (
                <p className="flex items-center text-[13px] sm:text-sm font-medium leading-tight text-[var(--text-secondary)] min-w-0">
                  <span dir="ltr" className="truncate [unicode-bidi:isolate]">
                    {profile?.email || user?.email}
                  </span>
                </p>
              )}
            </div>
          </div>

          <div
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold self-start sm:self-center shrink-0 ${
              syncStatus.status === 'error'
                ? 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]'
                : syncStatus.status === 'offline' || syncStatus.pendingCount > 0
                  ? 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                  : syncStatus.status === 'syncing'
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'bg-[var(--status-success-soft)] text-[var(--status-success)]'
            }`}
          >
            {syncStatus.status === 'offline' ? (
              <CloudOff className="h-3.5 w-3.5" />
            ) : syncStatus.status === 'syncing' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : syncStatus.status === 'error' ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <Wifi className="h-3.5 w-3.5" />
            )}
            <span>
              {syncStatus.status === 'synced'
                ? t('تتم المزامنة تلقائيًا بين أجهزتك', 'Automatically synced across devices')
                : syncStatus.status === 'syncing'
                  ? t('جارٍ المزامنة الآن...', 'Syncing now...')
                  : syncStatus.status === 'offline'
                    ? t('غير متصل — الحفظ محلي مؤقتًا', 'Offline — saved locally for now')
                    : syncStatus.status === 'error'
                      ? t('تعذر إتمام المزامنة — اضغط مزامنة الآن', 'Sync issue — tap Sync now')
                      : t(
                          `بانتظار مزامنة ${syncStatus.pendingCount} تعديلات`,
                          `${syncStatus.pendingCount} changes waiting to sync`
                        )}
            </span>
          </div>
        </div>

        <form onSubmit={(e) => void handleSaveName(e)} className="space-y-4">
          <div>
            <label
              htmlFor="settings-name"
              className="block text-xs font-bold text-[var(--text-primary)] mb-1.5"
            >
              {t('الاسم', 'Name')}
            </label>
            <input
              id="settings-name"
              type="text"
              maxLength={80}
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              className="w-full min-w-0 rounded-2xl ios-input px-4 py-3 text-sm font-medium text-[var(--text-primary)] outline-none focus-visible:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={nameSaving || !displayNameInput.trim()}
              className="touch-target rounded-full mindra-gradient-bg px-6 py-2.5 text-sm font-bold hover:opacity-95 disabled:opacity-50 transition-all active:scale-[0.98] whitespace-nowrap"
            >
              {nameSaving
                ? t('جارٍ الحفظ...', 'Saving...')
                : t('حفظ بيانات الحساب', 'Save profile')}
            </button>
          </div>
        </form>
      </section>

      {/* System Preferences Card */}
      <section className="ios-glass rounded-[2rem] p-5 sm:p-7 space-y-4">
        <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
          {t('تفضيلات النظام', 'System Preferences')}
        </h2>

        <div className="rounded-2xl ios-glass-subtle divide-y divide-[var(--glass-border)] overflow-hidden">
          {/* Language */}
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('لغة التطبيق', 'App language')}
            </h3>

            <div className="relative inline-flex items-center p-1 rounded-full ios-segment-track self-start sm:self-center">
              {(
                [
                  { key: 'ar' as LocaleCode, label: 'العربية', showGlobe: true },
                  { key: 'en' as LocaleCode, label: 'English', showGlobe: false },
                ] as const
              ).map((opt) => {
                const active = locale === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleLocaleChange(opt.key)}
                    aria-pressed={active}
                    className={`relative inline-flex items-center justify-center rounded-full px-4 py-1.5 text-xs sm:text-sm font-semibold transition-colors duration-200 whitespace-nowrap ${
                      active
                        ? 'text-[var(--accent-gradient-fg)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings-locale-thumb"
                        transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.72 }}
                        aria-hidden="true"
                        className="absolute inset-0 z-0 rounded-full mindra-gradient-bg shadow-xs"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {opt.showGlobe && <Globe className="h-3.5 w-3.5" />}
                      <span>{opt.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme */}
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('مظهر التطبيق', 'Appearance')}
            </h3>

            <div className="relative inline-flex items-center p-1 rounded-full ios-segment-track self-start sm:self-center">
              {(
                [
                  { key: 'light' as const, label: t('فاتح', 'Light'), icon: Sun },
                  { key: 'dark' as const, label: t('داكن', 'Dark'), icon: Moon },
                ] as const
              ).map((opt) => {
                const active = theme === opt.key;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleThemeChange(opt.key)}
                    aria-pressed={active}
                    className={`relative inline-flex items-center justify-center rounded-full px-4 py-1.5 text-xs sm:text-sm font-semibold transition-colors duration-200 whitespace-nowrap ${
                      active
                        ? 'text-[var(--accent-gradient-fg)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings-theme-thumb"
                        transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.72 }}
                        aria-hidden="true"
                        className="absolute inset-0 z-0 rounded-full mindra-gradient-bg shadow-xs"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5" />
                      <span>{opt.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Sync & PWA Install Card */}
      <section className="ios-glass rounded-[2rem] p-5 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[var(--text-primary)]">
              {t('المزامنة والتثبيت', 'Sync & Install')}
            </h2>
            {syncStatus.errorMessage && (
              <p className="text-xs text-[var(--status-danger)] mt-0.5">
                {syncStatus.errorMessage}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void (syncStatus.pendingCount > 0 ? flushPendingQueue() : reloadAll())}
            className="touch-target inline-flex items-center gap-2 rounded-full ios-glass-subtle px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--text-primary)] hover:opacity-90 transition-all"
          >
            <RefreshCw className="h-4 w-4" />
            <span>{t('مزامنة الآن', 'Sync now')}</span>
          </button>
        </div>

        <div className="pt-2 border-t border-[var(--glass-border)] space-y-2.5">
          <PWAInstallButton />
          {onShowGuide && user?.uid && (
            <button
              type="button"
              onClick={() => {
                requestNewUserGuideReplay(user.uid);
                onShowGuide();
              }}
              className="w-full flex items-center justify-between gap-3 rounded-2xl ios-glass-subtle px-4 py-3 text-start hover:bg-[var(--bg-surface-subtle)] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] shrink-0">
                  <Sparkles className="h-4 w-4" />
                </span>
                <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                  {t('عرض دليل الاستخدام السريع', 'Show quick start guide')}
                </p>
              </div>
              <RowChevron className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            </button>
          )}
        </div>
      </section>

      {/* Sign In & Account Management Card */}
      <section className="ios-glass rounded-[2rem] p-5 sm:p-7 space-y-4">
        <div>
          <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
            {t('تسجيل الدخول وإدارة الحساب', 'Sign In & Account')}
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5" dir="ltr">
            {profile?.email || user?.email}
          </p>
        </div>

        <div className="rounded-2xl ios-glass-subtle divide-y divide-[var(--glass-border)] overflow-hidden">
          {isPasswordProvider && (
            <button
              type="button"
              onClick={() => void handleSendPasswordReset()}
              className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-[var(--bg-surface-subtle)] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] shrink-0">
                  <KeyRound className="h-4 w-4" />
                </span>
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  {t('تغيير كلمة المرور', 'Change password')}
                </p>
              </div>
              <RowChevron className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-[var(--bg-surface-subtle)] transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] shrink-0">
                <LogOut className="h-4 w-4" />
              </span>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {t('تسجيل الخروج', 'Sign out')}
              </p>
            </div>
            <RowChevron className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setDeleteStepOpen((v) => !v)}
            className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-[var(--status-danger-soft)]/40 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--status-danger-soft)] text-[var(--status-danger)] shrink-0">
                <Trash2 className="h-4 w-4" />
              </span>
              <p className="text-sm font-bold text-[var(--status-danger)]">
                {t('حذف الحساب والبيانات', 'Delete account & data')}
              </p>
            </div>
            <RowChevron className="h-4 w-4 text-[var(--status-danger)] shrink-0" />
          </button>
        </div>

        {deleteStepOpen && (
          <div className="rounded-2xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] p-4 sm:p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-5 w-5 text-[var(--status-danger)] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-[var(--text-primary)] space-y-1 leading-relaxed">
                <p className="font-bold">
                  {t(
                    'تنبيه: حذف الحساب نهائي ولا يمكن التراجع عنه.',
                    'Warning: Account deletion is permanent and cannot be undone.'
                  )}
                </p>
                <p className="text-[var(--text-secondary)]">
                  {t(
                    'سيقوم التطبيق بحذف بيانات حسابك بالكامل (العادات، السجلات، اليوميات، التقويم، صورة الهيدر، والمقاييس اليومية) ثم حذف حساب المصادقة. إذا مضى وقت طويل على تسجيل الدخول قد يطلب النظام إعادة تسجيل الدخول أولًا.',
                    'All of your habits, logs, journal notes, calendar plans, custom header, and daily metrics will be deleted along with your authentication account. If you signed in a while ago, you may need to re-authenticate first.'
                  )}
                </p>
              </div>
            </div>

            {deletionState && (deleteBusy || deletionState.status === 'failed') && (
              <ul className="space-y-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 text-xs">
                {SETTINGS_DELETION_STAGES.map((stageKey) => {
                  const st = deletionState.stages[stageKey];
                  const label = DELETION_STAGE_LABELS[stageKey][locale === 'en' ? 'en' : 'ar'];
                  return (
                    <li key={stageKey} className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-primary)] font-medium">{label}</span>
                      <span className="inline-flex items-center gap-1 shrink-0 font-semibold">
                        {st === 'succeeded' && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)]" />
                        )}
                        {st === 'failed' && (
                          <XCircle className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                        )}
                        {st === 'running' && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
                        )}
                        {st === 'pending' && (
                          <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="space-y-3">
              {!hasFailedDeletionToResume && (
                <div>
                  <label
                    htmlFor="confirm-delete-input"
                    className="block text-xs font-semibold text-[var(--text-primary)] mb-1"
                  >
                    {t(
                      'اكتب كلمة «حذف» للتأكيد النهائي:',
                      'Type "DELETE" to confirm permanently:'
                    )}
                  </label>
                  <input
                    id="confirm-delete-input"
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => {
                      setDeleteConfirmText(e.target.value);
                      if (deleteError) setDeleteError(null);
                    }}
                    placeholder={deleteKeyword}
                    className="w-full min-w-0 sm:w-56 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--bg-surface)] px-3.5 py-2 text-sm outline-none focus:outline-none focus-visible:outline-none focus:border-[var(--status-danger)] focus:ring-2 focus:ring-[var(--status-danger-soft)] transition"
                  />
                </div>
              )}

              {(isPasswordProvider || needsPasswordReauth) && isPasswordProvider && (
                <div>
                  <label
                    htmlFor="confirm-delete-password"
                    className="block text-xs font-semibold text-[var(--text-primary)] mb-1"
                  >
                    {t('كلمة المرور الحالية لتأكيد الهوية:', 'Current password to verify identity:')}
                  </label>
                  <input
                    id="confirm-delete-password"
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => {
                      setDeletePassword(e.target.value);
                      if (deleteError) setDeleteError(null);
                    }}
                    placeholder="••••••••"
                    className="w-full min-w-0 sm:w-56 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--bg-surface)] px-3.5 py-2 text-sm outline-none focus:outline-none focus-visible:outline-none focus:border-[var(--status-danger)] focus:ring-2 focus:ring-[var(--status-danger-soft)] transition"
                  />
                </div>
              )}

              {(deleteError || (hasFailedDeletionToResume && deletionState?.lastErrorMessage)) && (
                <p
                  role="alert"
                  className="rounded-xl bg-[var(--bg-surface)] border border-[var(--status-danger)]/35 px-3.5 py-2 text-xs font-semibold text-[var(--status-danger)]"
                >
                  {deleteError ||
                    (deletionState?.failedStage
                      ? toArabicErrorMessage(
                          new AccountDeletionStageError(
                            deletionState.failedStage,
                            deletionState.lastErrorCode || 'unknown',
                            deletionState.lastErrorMessage || ''
                          )
                        )
                      : deletionState?.lastErrorMessage)}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={
                  deleteBusy ||
                  !isDeleteConfirmed ||
                  (needsPasswordReauth && isPasswordProvider && !deletePassword.trim())
                }
                onClick={() => void handleDeleteAccount()}
                className="touch-target rounded-full bg-[var(--status-danger)] px-5 py-2 text-xs sm:text-sm font-semibold text-white disabled:opacity-45"
              >
                {deleteBusy
                  ? t('جارٍ الحذف...', 'Deleting...')
                  : hasFailedDeletionToResume
                    ? t('استكمال حذف الحساب', 'Resume account deletion')
                    : t('تأكيد حذف الحساب نهائيًا', 'Confirm permanent deletion')}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => {
                  dismissPreMutationDeletionFailure();
                  setDeleteStepOpen(false);
                  setDeleteConfirmText('');
                  setDeletePassword('');
                  setNeedsPasswordReauth(false);
                  setDeleteError(null);
                }}
                className="touch-target rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2 text-xs sm:text-sm font-semibold"
              >
                {t('تراجع', 'Cancel')}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
