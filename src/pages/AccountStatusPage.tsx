import React, { useState } from 'react';
import {
  Clock,
  Laptop,
  LogOut,
  Moon,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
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

interface AccountStatusPageProps {
  onOpenAdmin?: () => void;
}

export const AccountStatusPage: React.FC<AccountStatusPageProps> = ({ onOpenAdmin }) => {
  const {
    user,
    profile,
    isAdmin,
    isApprovedAndLicensed,
    deviceVerification,
    refreshSession,
    recheckDeviceAccess,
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
      if (isApprovedAndLicensed) {
        await recheckDeviceAccess();
      }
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

  let badgeLabel = t('بانتظار المراجعة', 'Pending Review');
  let badgeStyle: React.CSSProperties = {
    backgroundColor: 'var(--pastel-honey-bg)',
    color: 'var(--pastel-honey-fg)',
    borderColor: 'var(--pastel-honey-border)',
  };
  let Icon = Clock;
  let title = t('حسابك قيد المراجعة', 'Your account is pending review');
  let description = t(
    'تم استلام تسجيلك بنجاح. تظل حالة الحساب بانتظار المراجعة ولا يمكن الوصول إلى صفحات التطبيق قبل موافقة الإدارة وتفعيل الترخيص مدى الحياة (بحد أقصى جهازين).',
    'Your registration has been received. Your account remains pending until an administrator reviews it and activates your lifetime license (up to 2 devices).'
  );

  if (isApprovedAndLicensed && deviceState === 'checking') {
    badgeLabel = t('جارٍ التحقق', 'Verifying');
    badgeStyle = {
      backgroundColor: 'var(--pastel-mistyBlue-bg)',
      color: 'var(--pastel-mistyBlue-fg)',
      borderColor: 'var(--pastel-mistyBlue-border)',
    };
    Icon = RefreshCw;
    title = t('جارٍ التحقق من الترخيص والجهاز', 'Verifying license & device');
    description = t(
      'يتم الآن التحقق من صلاحية الترخيص وربط هذا المتصفح ضمن الحد المسموح (جهازين كحد أقصى).',
      'Checking license activation and verifying this device slot (max 2 devices).'
    );
  } else if (isApprovedAndLicensed && deviceState === 'limit_reached') {
    badgeLabel = t('حد الأجهزة ممتلئ (2/2)', 'Device Limit Reached (2/2)');
    badgeStyle = {
      backgroundColor: 'var(--pastel-amber-bg)',
      color: 'var(--pastel-amber-fg)',
      borderColor: 'var(--pastel-amber-border)',
    };
    Icon = Laptop;
    title = t('تم الوصول إلى الحد الأقصى للأجهزة', 'Maximum device limit reached');
    description = t(
      'حسابك مفعّل وترخيصه سارٍ، لكنه مستخدم حاليًا على جهازين مسجلين بالفعل. لا يمكن إضافة جهاز ثالث إلا بعد قيام الإدارة بإزالة أحد الأجهزة أو تصفير الأجهزة.',
      'Your lifetime license is active, but 2 device slots are already registered. Only an administrator can remove or reset registered devices.'
    );
  } else if (isApprovedAndLicensed && deviceState === 'offline_unverified') {
    badgeLabel = t('مطلوب اتصال للتحقق', 'Connection Required');
    badgeStyle = {
      backgroundColor: 'var(--pastel-mistyBlue-bg)',
      color: 'var(--pastel-mistyBlue-fg)',
      borderColor: 'var(--pastel-mistyBlue-border)',
    };
    Icon = WifiOff;
    title = t('يرجى الاتصال بالإنترنت للتحقق الأولي', 'Internet connection required for verification');
    description = t(
      'يتطلب التحقق من ترخيص الجهاز لأول مرة اتصالًا بالإنترنت. عند تفعيل هذا الجهاز، سيستمر عملك دون اتصال بشكل طبيعي.',
      'Initial device license verification requires an internet connection. Once verified, offline work continues normally.'
    );
  } else if (isApprovedAndLicensed && deviceState === 'error') {
    badgeLabel = t('تعذر التحقق', 'Verification Error');
    badgeStyle = {
      backgroundColor: 'var(--pastel-coral-bg)',
      color: 'var(--pastel-coral-fg)',
      borderColor: 'var(--pastel-coral-border)',
    };
    Icon = ShieldAlert;
    title = t('تعذر إتمام التحقق من الجهاز', 'Unable to verify this device');
    description =
      deviceVerification.errorMessage ||
      t('حدث خطأ أثناء التحقق من جهازك. يرجى المحاولة مجددًا.', 'An error occurred while verifying your device.');
  } else if (accountStatus === 'rejected') {
    badgeLabel = t('مرفوض', 'Rejected');
    badgeStyle = {
      backgroundColor: 'var(--pastel-coral-bg)',
      color: 'var(--pastel-coral-fg)',
      borderColor: 'var(--pastel-coral-border)',
    };
    Icon = XCircle;
    title = t('لم تتم الموافقة على تفعيل الحساب', 'Account activation was declined');
    description = t(
      'حسابك وبياناتك وسجل المراجعة محفوظة دون حذف، لكن لا يمكن فتح صفحات التطبيق ما لم تقم الإدارة بإعادة المراجعة والتفعيل.',
      'Your account, records, and review history remain preserved, but app access is disabled unless an administrator reactivates your account.'
    );
  } else if (accountStatus === 'suspended') {
    badgeLabel = t('موقوف مؤقتًا', 'Suspended');
    badgeStyle = {
      backgroundColor: 'var(--pastel-amber-bg)',
      color: 'var(--pastel-amber-fg)',
      borderColor: 'var(--pastel-amber-border)',
    };
    Icon = PauseCircle;
    title = t('تم إيقاف الحساب مؤقتًا', 'Account temporarily suspended');
    description = t(
      'تم تجميد الوصول والمزامنة مؤقتًا من قِبل الإدارة. جميع بياناتك السحابية والمحلية محفوظة كما هي ولن تُحذف، وستعود للعمل فور إعادة التفعيل.',
      'Access and syncing are temporarily frozen by administration. All your local and cloud records remain preserved until reactivation.'
    );
  } else if (licenseStatus === 'revoked') {
    badgeLabel = t('الترخيص ملغى', 'License Revoked');
    badgeStyle = {
      backgroundColor: 'var(--pastel-coral-bg)',
      color: 'var(--pastel-coral-fg)',
      borderColor: 'var(--pastel-coral-border)',
    };
    Icon = ShieldAlert;
    title = t('تم إلغاء ترخيص الحساب', 'Account license revoked');
    description = t(
      'تم تجميد الوصول والمزامنة لأن ترخيص هذا الحساب ملغى حاليًا. تظل جميع سجلاتك المحلية والسحابية محفوظة دون حذف حتى إعادة تفعيل الترخيص.',
      'Access and syncing are frozen because this account license is currently revoked. Your local and cloud data remain preserved until reactivation.'
    );
  } else if (accountStatus === 'approved' && licenseStatus !== 'active') {
    badgeLabel = t('ترخيص غير نشط', 'License Inactive');
    badgeStyle = {
      backgroundColor: 'var(--pastel-lavender-bg)',
      color: 'var(--pastel-lavender-fg)',
      borderColor: 'var(--pastel-lavender-border)',
    };
    Icon = ShieldAlert;
    title = t('الحساب بانتظار تفعيل الترخيص', 'Account awaiting license activation');
    description = t(
      'تمت الموافقة المبدئية على الحساب لكنه غير مرتبط بترخيص مدى الحياة نشط حاليًا.',
      'This account does not currently have an active lifetime license.'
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

            {profile?.licenseType === 'lifetime' && licenseStatus === 'active' && (
              <span
                style={{
                  backgroundColor: 'var(--pastel-sage-bg)',
                  color: 'var(--pastel-sage-fg)',
                  borderColor: 'var(--pastel-sage-border)',
                }}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{t('ترخيص مدى الحياة', 'Lifetime License')}</span>
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed">
              {description}
            </p>
          </div>

          {profile?.reviewNote && (
            <div className="ios-glass-subtle rounded-2xl p-4 space-y-1">
              <div className="text-xs font-semibold text-[var(--text-muted)]">
                {t('ملاحظة الإدارة', 'Admin Note')}
              </div>
              <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                {profile.reviewNote}
              </p>
            </div>
          )}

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
                {t('حالة الحساب', 'Account Status')}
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

          {/* Read-only registered devices list when limit reached */}
          {deviceState === 'limit_reached' && deviceVerification.slots.length > 0 && (
            <div className="ios-glass-subtle rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold">
                  {t('الأجهزة المسجلة حاليًا (2 / 2)', 'Currently Registered Devices (2 / 2)')}
                </h2>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {t('الإدارة فقط تدير الأجهزة', 'Admin-managed')}
                </span>
              </div>
              <div className="space-y-2">
                {deviceVerification.slots.map((slot) => (
                  <div
                    key={slot.slotId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] px-3 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Laptop className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{slot.label}</div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate" dir="ltr">
                          {slot.slotId === 'slot_1' ? t('الجهاز 1', 'Device 1') : t('الجهاز 2', 'Device 2')} •{' '}
                          {formatDate(slot.lastSeenAt || slot.createdAt)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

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
              <span>{t('تحديث حالة الحساب', 'Refresh Account Status')}</span>
            </button>

            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-full ios-glass px-5 py-3 text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{t('فتح لوحة الإدارة', 'Open Admin Panel')}</span>
              </button>
            )}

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
