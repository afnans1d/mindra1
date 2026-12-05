import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  Globe,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  Wifi,
} from 'lucide-react';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { deleteUserAccountAndData, sendPasswordReset } from '../services/authService';
import type { LocaleCode, WeekStartDay } from '../types/user';

export const SettingsPage: React.FC = () => {
  const { user, profile, saveDisplayName, savePreferences, logout } = useAuth();
  const { syncStatus, flushPendingQueue, reloadAll } = useMindraData();
  const { theme, setTheme } = useTheme();
  const { locale, isRtl, setLocale, t } = useLocale();

  const [displayNameInput, setDisplayNameInput] = useState(
    profile?.displayName || user?.displayName || ''
  );
  const [nameSaving, setNameSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [deleteStepOpen, setDeleteStepOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const isPasswordProvider = user?.providerData.some((p) => p.providerId === 'password') ?? false;
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;
  const RowChevron = isRtl ? ChevronLeft : ChevronRight;
  const deleteKeyword = locale === 'en' ? 'DELETE' : 'حذف';
  const isDeleteConfirmed =
    deleteConfirmText.trim() === 'حذف' || deleteConfirmText.trim().toUpperCase() === 'DELETE';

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

  const handleWeekStartChange = (nextDay: WeekStartDay) => {
    if (profile) {
      void savePreferences({
        ...profile.preferences,
        weekStartsOn: nextDay,
      });
      setStatusMessage(
        t(
          'تم حفظ بداية الأسبوع وتحديث التقويم والإحصائيات.',
          'Week start day saved and synced across stats.'
        )
      );
    }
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
    setDeleteBusy(true);
    setErrorMessage(null);
    try {
      await deleteUserAccountAndData(user);
    } catch (err) {
      setErrorMessage(toArabicErrorMessage(err));
      setDeleteBusy(false);
    }
  };

  const avatarLetter = (profile?.displayName || user?.displayName || user?.email || 'M')
    .trim()
    .slice(0, 1);

  const weekdayOptions: Array<{ day: WeekStartDay; label: string }> = [
    { day: 6, label: t('السبت', 'Saturday') },
    { day: 0, label: t('الأحد', 'Sunday') },
    { day: 1, label: t('الاثنين', 'Monday') },
    { day: 2, label: t('الثلاثاء', 'Tuesday') },
    { day: 3, label: t('الأربعاء', 'Wednesday') },
    { day: 4, label: t('الخميس', 'Thursday') },
    { day: 5, label: t('الجمعة', 'Friday') },
  ];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="font-display text-3xl font-extrabold mindra-gradient-text">
          {t('الإعدادات', 'Settings')}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {t(
            'تخصيص الحساب، المظهر، اللغة، وتفضيلات النظام',
            'Customize your account, appearance, language, and preferences'
          )}
        </p>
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
              syncStatus.status === 'offline'
                ? 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                : 'bg-[var(--status-success-soft)] text-[var(--status-success)]'
            }`}
          >
            {syncStatus.status === 'offline' ? (
              <CloudOff className="h-3.5 w-3.5" />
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
              className="w-full rounded-2xl ios-input px-4 py-3 text-sm font-medium text-[var(--text-primary)]"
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
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t('لغة التطبيق', 'App language')}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {t(
                  'التبديل الفوري بين العربية والإنجليزية واتجاه الواجهة',
                  'Switch instantly between Arabic (RTL) and English (LTR)'
                )}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-full ios-segment-track self-start sm:self-center">
              <button
                type="button"
                onClick={() => handleLocaleChange('ar')}
                aria-pressed={locale === 'ar'}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  locale === 'ar'
                    ? 'mindra-gradient-bg shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>العربية</span>
              </button>
              <button
                type="button"
                onClick={() => handleLocaleChange('en')}
                aria-pressed={locale === 'en'}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  locale === 'en'
                    ? 'mindra-gradient-bg shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>English</span>
              </button>
            </div>
          </div>

          {/* Theme */}
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t('مظهر التطبيق', 'Appearance')}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {t(
                  'أبيض هادئ أو أسود ليلي مريح للعين',
                  'Crisp light mode or true black dark mode'
                )}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-full ios-segment-track self-start sm:self-center">
              <button
                type="button"
                onClick={() => handleThemeChange('light')}
                aria-pressed={theme === 'light'}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  theme === 'light'
                    ? 'mindra-gradient-bg shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span>{t('فاتح', 'Light')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleThemeChange('dark')}
                aria-pressed={theme === 'dark'}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  theme === 'dark'
                    ? 'mindra-gradient-bg shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                <span>{t('داكن', 'Dark')}</span>
              </button>
            </div>
          </div>

          {/* Week Start — All 7 Days in Spacious Pill Grid */}
          <div className="p-4 sm:p-5 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t('بداية الأسبوع', 'Week starts on')}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {t(
                  'اختر اليوم الذي يبدأ به أسبوعك في التقويم والإحصائيات',
                  'Choose the first day of your week for calendars and stats'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {weekdayOptions.map((opt) => {
                const selected = weekStartsOn === opt.day;
                return (
                  <button
                    key={opt.day}
                    type="button"
                    onClick={() => handleWeekStartChange(opt.day)}
                    aria-pressed={selected}
                    className={`rounded-full px-4 py-2 min-h-[40px] text-xs sm:text-sm font-bold transition-all whitespace-nowrap active:scale-95 ${
                      selected
                        ? 'mindra-gradient-bg shadow-xs'
                        : 'ios-segment-track text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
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
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {syncStatus.status === 'synced'
                ? t('جميع السجلات متزامنة مع السحابة.', 'All records are synced to the cloud.')
                : syncStatus.errorMessage ||
                  t(
                    'يمكنك إعادة مزامنة التعديلات المحفوظة يدويًا في أي وقت.',
                    'You can manually sync pending edits anytime.'
                  )}
            </p>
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

        <div className="pt-2 border-t border-[var(--glass-border)]">
          <PWAInstallButton />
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
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] shrink-0">
                  <KeyRound className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {t('تغيير كلمة المرور', 'Change password')}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {t(
                      'إرسال رابط إعادة تعيين كلمة المرور إلى بريدك',
                      'Send a password reset link to your email'
                    )}
                  </p>
                </div>
              </div>
              <RowChevron className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-[var(--bg-surface-subtle)] transition-colors"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] shrink-0">
                <LogOut className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  {t('تسجيل الخروج', 'Sign out')}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {t(
                    'الخروج من الجلسة الحالية على هذا الجهاز',
                    'Sign out of your current session on this device'
                  )}
                </p>
              </div>
            </div>
            <RowChevron className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setDeleteStepOpen((v) => !v)}
            className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-[var(--status-danger-soft)]/40 transition-colors"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--status-danger-soft)] text-[var(--status-danger)] shrink-0">
                <Trash2 className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-bold text-[var(--status-danger)]">
                  {t('حذف الحساب والبيانات', 'Delete account & data')}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {t(
                    'إزالة جميع العادات واليوميات نهائيًا ولا يمكن التراجع عنه',
                    'Permanently remove all habits and journal entries'
                  )}
                </p>
              </div>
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
                    'سيقوم التطبيق بحذف بيانات حسابك بالكامل (العادات، السجلات، اليوميات، والمقاييس اليومية) ثم حذف حساب المصادقة. إذا مضى وقت طويل على تسجيل الدخول قد يطلب النظام إعادة تسجيل الدخول أولًا.',
                    'All of your habits, logs, journal notes, and daily metrics will be deleted along with your authentication account. If you signed in a while ago, you may need to re-authenticate first.'
                  )}
                </p>
              </div>
            </div>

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
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={deleteKeyword}
                className="w-full sm:w-56 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--bg-surface)] px-3.5 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={deleteBusy || !isDeleteConfirmed}
                onClick={() => void handleDeleteAccount()}
                className="touch-target rounded-full bg-[var(--status-danger)] px-5 py-2 text-xs sm:text-sm font-semibold text-white disabled:opacity-45"
              >
                {deleteBusy
                  ? t('جارٍ الحذف...', 'Deleting...')
                  : t('تأكيد حذف الحساب نهائيًا', 'Confirm permanent deletion')}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => {
                  setDeleteStepOpen(false);
                  setDeleteConfirmText('');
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
