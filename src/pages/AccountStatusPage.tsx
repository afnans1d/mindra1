import React, { useState } from 'react';
import {
  Clock,
  LogOut,
  Moon,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  Sun,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { AppFooter } from '../components/common/AppFooter';
import { MindraWordmark } from '../components/common/MindraWordmark';
import { useLocale } from '../contexts/LocaleContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import { toArabicErrorMessage } from '../lib/firestoreError';

export const AccountStatusPage: React.FC = () => {
  const {
    user,
    profile,
    isApprovedAndLicensed,
    deviceVerification,
    refreshSession,
    savePreferences,
    logout,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { locale, isRtl, setLocale, t } = useLocale();
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const isDark = theme === 'dark';

  const handleToggleTheme = () => {
    const nextTheme = isDark ? 'light' : 'dark';
    toggleTheme();
    if (profile) {
      void savePreferences({ ...profile.preferences, theme: nextTheme });
    }
  };

  const handleToggleLocale = () => {
    const nextLocale = locale === 'ar' ? 'en' : 'ar';
    setLocale(nextLocale);
    if (profile) {
      void savePreferences({ ...profile.preferences, locale: nextLocale });
    }
  };

  const handleRefresh = async () => {
    if (busy) return;
    setBusy(true);
    setStatusError(null);
    try {
      await refreshSession();
    } catch (err) {
      setStatusError(toArabicErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  };

  const accountStatus = profile?.accountStatus ?? 'pending';
  const licenseStatus = profile?.licenseStatus ?? 'inactive';
  const deviceState = deviceVerification.state;

  let badgeLabel = t('بانتظار التفعيل', 'Awaiting Activation');
  let badgeStyle: React.CSSProperties = {
    backgroundColor: 'var(--pastel-honey-bg)',
    color: 'var(--pastel-honey-fg)',
    borderColor: 'var(--pastel-honey-border)',
  };
  let Icon = Clock;
  let title = t('حسابك بانتظار تفعيل الوصول', 'Your account is awaiting activation');
  let description = t(
    'تم تأكيد بريدك الإلكتروني بنجاح. حسابك الآن بانتظار تفعيل الوصول، وسيتم فتح مساحتك في MINDRA تلقائيًا فور التفعيل دون الحاجة إلى إعادة التسجيل.',
    'Your email has been verified. Your account is awaiting access activation, and your MINDRA space will open automatically once activated with no need to re-register.'
  );

  if (isApprovedAndLicensed && deviceState === 'checking') {
    badgeLabel = t('جارٍ التحقق', 'Verifying');
    badgeStyle = {
      backgroundColor: 'var(--pastel-mistyBlue-bg)',
      color: 'var(--pastel-mistyBlue-fg)',
      borderColor: 'var(--pastel-mistyBlue-border)',
    };
    Icon = RefreshCw;
    title = t('جارٍ التحقق من الوصول', 'Verifying access');
    description = t(
      'يتم الآن التحقق من حالة حسابك لفتح مساحتك في MINDRA.',
      'Checking your account access before opening your MINDRA space.'
    );
  } else if (isApprovedAndLicensed && deviceState === 'offline_unverified') {
    badgeLabel = t('مطلوب اتصال', 'Connection Required');
    badgeStyle = {
      backgroundColor: 'var(--pastel-mistyBlue-bg)',
      color: 'var(--pastel-mistyBlue-fg)',
      borderColor: 'var(--pastel-mistyBlue-border)',
    };
    Icon = WifiOff;
    title = t('يرجى الاتصال بالإنترنت للمتابعة', 'Internet connection required');
    description = t(
      'يتطلب التحقق الأولي من الوصول اتصالًا بالإنترنت. بعد التحقق، يمكنك متابعة استخدام التطبيق بشكل طبيعي.',
      'Initial access verification requires an internet connection. Once verified, you can continue using the app normally.'
    );
  } else if (isApprovedAndLicensed && deviceState === 'error') {
    const rawDevErr = (deviceVerification.errorMessage || '').toLowerCase();
    const isPermissionIssue =
      rawDevErr.includes('permission-denied') ||
      rawDevErr.includes('missing or insufficient permissions');
    badgeLabel = t('تعذر التحقق', 'Verification Error');
    badgeStyle = {
      backgroundColor: 'var(--pastel-coral-bg)',
      color: 'var(--pastel-coral-fg)',
      borderColor: 'var(--pastel-coral-border)',
    };
    Icon = ShieldAlert;
    title = isPermissionIssue
      ? t('صلاحيات قاعدة البيانات تحتاج تحديثًا', 'Database permissions require update')
      : t('تعذر التحقق من الوصول حاليًا', 'Unable to verify access');
    description = isPermissionIssue
      ? t(
          'رفضت قاعدة البيانات تسجيل هذا المتصفح لأن قواعد Firestore المنشورة على المشروع ما زالت أقدم من التحديث الحالي. يرجى نشر ملف firestore.rules المحدّث ثم تحديث الحالة.',
          'Firestore denied registering this browser because the deployed Firestore security rules on the project are older than this build. Deploy the updated firestore.rules and refresh status.'
        )
      : t(
          'حدث خطأ مؤقت أثناء التحقق من الوصول. يرجى المحاولة مرة أخرى بعد لحظات.',
          'A temporary error occurred while verifying access. Please try again in a moment.'
        );
  } else if (accountStatus === 'rejected') {
    badgeLabel = t('غير مفعّل', 'Not Activated');
    badgeStyle = {
      backgroundColor: 'var(--pastel-coral-bg)',
      color: 'var(--pastel-coral-fg)',
      borderColor: 'var(--pastel-coral-border)',
    };
    Icon = XCircle;
    title = t('تعذر تفعيل الوصول لهذا الحساب', 'Account access was not activated');
    description = t(
      'لا تتوفر صلاحية الوصول إلى التطبيق لهذا الحساب حاليًا، مع بقاء بياناتك محفوظة دون حذف.',
      'App access is currently unavailable for this account, while your saved data remains preserved.'
    );
  } else if (accountStatus === 'suspended') {
    badgeLabel = t('موقوف مؤقتًا', 'Temporarily Paused');
    badgeStyle = {
      backgroundColor: 'var(--pastel-amber-bg)',
      color: 'var(--pastel-amber-fg)',
      borderColor: 'var(--pastel-amber-border)',
    };
    Icon = PauseCircle;
    title = t('تم إيقاف الوصول مؤقتًا', 'Access temporarily paused');
    description = t(
      'تم تعليق الوصول والمزامنة لهذا الحساب مؤقتًا. تظل جميع بياناتك محفوظة كما هي دون حذف، وسيعود التطبيق للعمل فور إعادة التفعيل.',
      'Access and syncing for this account are temporarily paused. All of your local and cloud records remain preserved until access is restored.'
    );
  } else if (licenseStatus === 'revoked') {
    badgeLabel = t('الوصول متوقف', 'Access Disabled');
    badgeStyle = {
      backgroundColor: 'var(--pastel-coral-bg)',
      color: 'var(--pastel-coral-fg)',
      borderColor: 'var(--pastel-coral-border)',
    };
    Icon = ShieldAlert;
    title = t('تم إيقاف صلاحية الوصول', 'Access has been disabled');
    description = t(
      'تم إيقاف الوصول والمزامنة لهذا الحساب حاليًا، مع بقاء جميع سجلاتك وبياناتك محفوظة دون حذف.',
      'Access and syncing for this account are currently disabled, while all of your records remain safely preserved.'
    );
  }

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="min-h-dvh w-full max-w-full overflow-x-clip flex flex-col px-safe py-5 sm:py-8 text-[var(--text-primary)]"
    >
      <header className="w-full max-w-4xl mx-auto flex items-center justify-between gap-3 mb-6">
        <MindraWordmark size="md" quoteMotion="none" />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleLocale}
            aria-label={t('Switch to English', 'التبديل إلى العربية')}
            className="ios-glass-floating flex h-10 w-10 items-center justify-center rounded-full text-xs font-extrabold text-[var(--accent-primary)] hover:scale-105 active:scale-95 transition-transform"
          >
            {locale === 'ar' ? 'EN' : 'ع'}
          </button>
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={
              isDark
                ? t('التبديل للوضع الفاتح', 'Switch to light mode')
                : t('التبديل للوضع الداكن', 'Switch to dark mode')
            }
            className="ios-glass-floating flex h-10 w-10 items-center justify-center rounded-full text-[var(--accent-primary)] hover:scale-105 active:scale-95 transition-transform"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center">
        <section className="w-full max-w-xl ios-glass-floating rounded-[2rem] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span
              style={badgeStyle}
              className="inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold"
            >
              <Icon className={`h-4 w-4 ${deviceState === 'checking' ? 'animate-spin' : ''}`} />
              <span>{badgeLabel}</span>
            </span>
          </div>

          <div className="space-y-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed">
              {description}
            </p>
          </div>

          {/* Account summary */}
          <div className="ios-glass-subtle rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
            <div>
              <span className="text-[var(--text-muted)] block text-xs">
                {t('الاسم', 'Name')}
              </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {profile?.displayName || user?.displayName || t('مستخدم MINDRA', 'MINDRA User')}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block text-xs">
                {t('البريد الإلكتروني', 'Email')}
              </span>
              <span className="font-medium text-[var(--text-primary)] break-all" dir="ltr">
                {profile?.email || user?.email || '—'}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block text-xs">
                {t('الحالة', 'Status')}
              </span>
              <span className="font-semibold">{badgeLabel}</span>
            </div>
            <div>
              <span className="text-[var(--text-muted)] block text-xs">
                {t('تاريخ التسجيل', 'Registered At')}
              </span>
              <span className="font-medium">{formatDate(profile?.createdAt)}</span>
            </div>
          </div>

          {statusError && (
            <div
              style={{
                backgroundColor: 'var(--pastel-coral-bg)',
                color: 'var(--pastel-coral-fg)',
                borderColor: 'var(--pastel-coral-border)',
              }}
              className="rounded-2xl border px-4 py-3 text-xs sm:text-sm"
            >
              {statusError}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-full mindra-gradient-bg px-5 py-3 text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              <span>{t('تحديث الحالة', 'Refresh Status')}</span>
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center justify-center gap-2 rounded-full ios-glass-subtle px-5 py-3 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-[0.98] transition"
            >
              <LogOut className="h-4 w-4" />
              <span>{t('تسجيل الخروج', 'Sign Out')}</span>
            </button>
          </div>
        </section>
      </main>

      <AppFooter className="mt-6 pt-2" />
    </div>
  );
};
