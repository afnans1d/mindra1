import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, MailCheck, RefreshCw } from 'lucide-react';
import { AppFooter } from '../components/common/AppFooter';
import { MindraWordmark } from '../components/common/MindraWordmark';
import { useLocale } from '../contexts/LocaleContext';
import { useAuth } from '../hooks/useAuth';
import { toArabicErrorMessage } from '../lib/firestoreError';
import {
  resendVerificationEmail,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../services/authService';

type AuthMode = 'signin' | 'signup' | 'reset';

interface LoginPageProps {
  onBackToWelcome: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onBackToWelcome }) => {
  const { user, needsEmailVerification, firebaseReady, refreshSession, logout } = useAuth();
  const { locale, isRtl, toggleLocale, t } = useLocale();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    if (submitting || !firebaseReady) return;
    setError(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('MINDRA LOGIN DIAGNOSTIC:', err);
      setError(toArabicErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !firebaseReady) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError(t('يرجى إدخال بريد إلكتروني صحيح.', 'Please enter a valid email address.'));
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setError(
        t(
          'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
          'Password must be at least 6 characters.'
        )
      );
      return;
    }

    if (mode === 'signup' && !displayName.trim()) {
      setError(
        t('يرجى كتابة الاسم الأول أو الاسم المعروض.', 'Please enter your name or display name.')
      );
      return;
    }

    setError(null);
    setInfoMessage(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        await signInWithEmail(cleanEmail, password);
      } else if (mode === 'signup') {
        await signUpWithEmail(cleanEmail, password, displayName);
        setInfoMessage(
          t(
            'تم إنشاء الحساب وإرسال رابط التحقق إلى بريدك الإلكتروني.',
            'Account created and verification link sent to your email.'
          )
        );
      } else {
        await sendPasswordReset(cleanEmail);
        setInfoMessage(
          t(
            'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.',
            'Password reset link sent to your email.'
          )
        );
      }
    } catch (err) {
      console.error('MINDRA LOGIN DIAGNOSTIC:', err);
      setError(toArabicErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user || submitting) return;
    setSubmitting(true);
    setError(null);
    setInfoMessage(null);
    try {
      await resendVerificationEmail(user);
      setInfoMessage(
        t(
          'تم إرسال رابط تحقق جديد إلى بريدك الإلكتروني.',
          'A new verification link has been sent to your email.'
        )
      );
    } catch (err) {
      console.error('MINDRA LOGIN DIAGNOSTIC:', err);
      setError(toArabicErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckVerification = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setInfoMessage(null);
    try {
      await refreshSession();
      setInfoMessage(
        t(
          'إذا لم يتم التفعيل بعد، افتح رابط التحقق في بريدك ثم أعد المحاولة.',
          'If not verified yet, open the link in your inbox and try again.'
        )
      );
    } catch (err) {
      console.error('MINDRA LOGIN DIAGNOSTIC:', err);
      setError(toArabicErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (needsEmailVerification && user) {
    return (
      <div className="min-h-dvh flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-[2rem] ios-glass-floating p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
            <MailCheck className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('تحقق من بريدك الإلكتروني', 'Verify your email')}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {t('أرسلنا رابط تأكيد إلى ', 'We sent a confirmation link to ')}
              <strong className="font-semibold" dir="ltr">
                {user.email}
              </strong>
              {t(
                '. افتح الرسالة واضغط رابط التأكيد لحماية حسابك وبدء استخدام MINDRA.',
                '. Open the email and click the link to protect your account and start using MINDRA.'
              )}
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-[var(--status-danger-soft)] px-4 py-2.5 text-xs sm:text-sm text-[var(--status-danger)]"
            >
              {error}
            </p>
          )}
          {infoMessage && (
            <p className="rounded-xl bg-[var(--status-success-soft)] px-4 py-2.5 text-xs sm:text-sm text-[var(--status-success)]">
              {infoMessage}
            </p>
          )}

          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              onClick={() => void handleCheckVerification()}
              disabled={submitting}
              className="touch-target w-full inline-flex items-center justify-center gap-2 rounded-full mindra-gradient-bg px-5 py-3 text-sm font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${submitting ? 'animate-spin' : ''}`} />
              <span>
                {t('لقد تحققت من بريدي، متابعة', "I've verified my email, continue")}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleResendVerification()}
              disabled={submitting}
              className="touch-target w-full rounded-full border border-[var(--border-strong)] px-5 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-50"
            >
              {t('إعادة إرسال رابط التحقق', 'Resend verification link')}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              disabled={submitting}
              className="touch-target w-full rounded-full px-4 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {t('تسجيل الخروج واستخدام حساب آخر', 'Sign out and use another account')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip flex flex-col text-[var(--text-primary)] px-safe pt-safe pb-safe sm:py-10">
      <div className="w-full max-w-md mx-auto flex items-center justify-between mb-6">
        <button
          type="button"
          onClick={onBackToWelcome}
          className="touch-target inline-flex items-center gap-1.5 rounded-full ios-glass-subtle px-3.5 py-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {isRtl ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
          <span>{t('العودة', 'Back')}</span>
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t('Switch to English', 'التبديل إلى العربية')}
            className="flex h-9 w-9 items-center justify-center rounded-full ios-glass-subtle text-[11px] font-extrabold text-[var(--text-primary)]"
          >
            {locale === 'ar' ? 'EN' : 'ع'}
          </button>
          <MindraWordmark size="sm" />
        </div>
      </div>

      <div className="w-full max-w-md mx-auto my-auto rounded-[2rem] ios-glass-floating p-6 sm:p-8">
        <div className="mb-6">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {mode === 'signin'
              ? t('تسجيل الدخول إلى MINDRA', 'Sign in to MINDRA')
              : mode === 'signup'
                ? t('إنشاء حساب جديد', 'Create an account')
                : t('استعادة كلمة المرور', 'Reset password')}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {mode === 'reset'
              ? t(
                  'أدخل بريدك الإلكتروني لإرسال رابط إعادة تعيين كلمة المرور.',
                  'Enter your email to receive a password reset link.'
                )
              : t(
                  'تُحفظ بياناتك بشكل خاص ومعزول لحسابك فقط.',
                  'Your data is stored privately and isolated to your account.'
                )}
          </p>
        </div>

        {!firebaseReady && (
          <div
            role="alert"
            className="mb-5 rounded-xl bg-[var(--status-warning-soft)] p-3.5 text-xs text-[var(--text-primary)]"
          >
            {t(
              'إعدادات Firebase غير مكتملة. أضف مفاتيح المشروع في .env قبل تسجيل الدخول.',
              'Firebase setup is incomplete. Add your project config before signing in.'
            )}
          </div>
        )}

        {mode !== 'reset' && (
          <>
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={submitting || !firebaseReady}
              className="touch-target w-full flex items-center justify-center gap-3 rounded-2xl ios-glass-subtle px-4 py-3 text-sm font-semibold text-[var(--text-primary)] hover:opacity-90 transition-all disabled:opacity-50"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>{t('المتابعة باستخدام Google', 'Continue with Google')}</span>
            </button>

            <div className="my-5 flex items-center gap-3 text-xs text-[var(--text-muted)]">
              <span className="h-px flex-1 bg-[var(--border-hairline)]" />
              <span>{t('أو بالبريد الإلكتروني', 'or with email')}</span>
              <span className="h-px flex-1 bg-[var(--border-hairline)]" />
            </div>
          </>
        )}

        <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-sm font-medium text-[var(--text-primary)] mb-1.5"
              >
                {t('الاسم', 'Name')}
              </label>
              <input
                id="auth-name"
                type="text"
                maxLength={80}
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('كيف تحب أن نرحب بك؟', 'How should we greet you?')}
                className="w-full rounded-2xl ios-input px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-sm font-medium text-[var(--text-primary)] mb-1.5"
            >
              {t('البريد الإلكتروني', 'Email')}
            </label>
            <input
              id="auth-email"
              type="email"
              dir="ltr"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-2xl ios-input px-3.5 py-2.5 text-sm text-left text-[var(--text-primary)]"
            />
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="auth-password"
                  className="text-sm font-medium text-[var(--text-primary)]"
                >
                  {t('كلمة المرور', 'Password')}
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setInfoMessage(null);
                    }}
                    className="text-xs text-[var(--accent-primary)] hover:underline"
                  >
                    {t('نسيت كلمة المرور؟', 'Forgot password?')}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  required
                  minLength={6}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`w-full rounded-2xl ios-input py-2.5 text-sm text-left text-[var(--text-primary)] ${
                    isRtl ? 'pl-11 pr-3.5' : 'pr-11 pl-3.5'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword
                      ? t('إخفاء كلمة المرور', 'Hide password')
                      : t('إظهار كلمة المرور', 'Show password')
                  }
                  className={`absolute top-1/2 -translate-y-1/2 p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] ${
                    isRtl ? 'left-2' : 'right-2'
                  }`}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--status-danger)] leading-relaxed"
            >
              {error}
            </p>
          )}

          {infoMessage && (
            <p className="rounded-xl bg-[var(--status-success-soft)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--status-success)] leading-relaxed">
              {infoMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !firebaseReady}
            className="touch-target w-full rounded-full mindra-gradient-bg px-5 py-3 text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {submitting
              ? t('جارٍ المعالجة...', 'Processing...')
              : mode === 'signin'
                ? t('تسجيل الدخول', 'Sign in')
                : mode === 'signup'
                  ? t('إنشاء الحساب', 'Create account')
                  : t('إرسال رابط الاستعادة', 'Send reset link')}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[var(--border-hairline)] text-center text-sm text-[var(--text-secondary)]">
          {mode === 'signin' ? (
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
                setInfoMessage(null);
              }}
              className="text-[var(--accent-primary)] font-medium hover:underline"
            >
              {t('ليس لديك حساب؟ أنشئ حسابًا جديدًا', "Don't have an account? Sign up")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
                setInfoMessage(null);
              }}
              className="text-[var(--accent-primary)] font-medium hover:underline"
            >
              {t('لديك حساب بالفعل؟ تسجيل الدخول', 'Already have an account? Sign in')}
            </button>
          )}
        </div>
      </div>
      <AppFooter className="mt-6 pt-2" />
    </div>
  );
};
