import React from 'react';
import { ArrowLeft, ArrowRight, Moon, Sun } from 'lucide-react';
import { MindraWordmark } from '../components/common/MindraWordmark';
import { WelcomeFeatureDeck } from '../components/common/WelcomeFeatureDeck';
import { useLocale } from '../contexts/LocaleContext';
import { useTheme } from '../contexts/ThemeContext';

interface WelcomePageProps {
  onContinue: () => void;
  firebaseReady: boolean;
  missingKeys: string[];
}

export const WelcomePage: React.FC<WelcomePageProps> = ({
  onContinue,
  firebaseReady,
  missingKeys,
}) => {
  const { theme, toggleTheme } = useTheme();
  const { locale, isRtl, toggleLocale, t } = useLocale();

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip flex flex-col justify-between text-[var(--text-primary)]">
      {/* Compact Native iOS Header */}
      <header className="w-full max-w-5xl mx-auto px-5 sm:px-8 pt-safe pb-2 sm:pb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MindraWordmark className="h-6 sm:h-7" />
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t('Switch to English', 'التبديل إلى العربية')}
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full ios-glass-floating text-[11px] sm:text-xs font-extrabold text-[var(--text-primary)] active:scale-95 transition-transform"
          >
            {locale === 'ar' ? 'EN' : 'ع'}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === 'dark'
                ? t('الوضع الفاتح', 'Light mode')
                : t('الوضع الداكن', 'Dark mode')
            }
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full ios-glass-floating text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-all"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Content — proportioned to fit a single iPhone screen cleanly */}
      <main className="flex-1 w-full max-w-[440px] lg:max-w-5xl mx-auto px-5 sm:px-8 pt-3 pb-safe sm:py-10 flex flex-col justify-center">
        <div className="flex flex-col gap-6 sm:gap-8 lg:grid lg:grid-cols-12 lg:items-center lg:gap-12">
          {/* Hero Copy */}
          <div className="lg:col-span-6 space-y-2.5 sm:space-y-4">
            <h1 className="font-display text-[22px] sm:text-[32px] lg:text-[2.65rem] font-extrabold leading-[1.28] lg:leading-[1.2] tracking-tight text-[var(--text-primary)]">
              {t(
                'مساحة شخصية هادئة ليومك وعاداتك وتقدمك الحقيقي.',
                'A calm personal space for your day, habits, and real progress.'
              )}
            </h1>
            <p className="max-w-xl text-[13px] sm:text-[15px] lg:text-base text-[var(--text-secondary)] leading-[1.6]">
              {t(
                'تجمع MINDRA متابعة العادات الإيجابية والسلبية، اليوميات والامتنان، وإحصائيات التزام واقعية بعيداً عن الضجيج.',
                'MINDRA brings together positive and negative habit tracking, daily journaling and gratitude, and honest consistency stats in one calm space.'
              )}
            </p>

            {!firebaseReady && (
              <div
                role="alert"
                className="rounded-2xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 sm:p-4 text-xs sm:text-sm text-[var(--text-primary)]"
              >
                <p className="font-semibold mb-0.5">
                  {t('إعدادات Firebase غير مكتملة بعد', 'Firebase configuration is incomplete')}
                </p>
                <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] leading-relaxed">
                  {t(
                    'أضف متغيرات البيئة التالية في ملف .env لتفعيل المصادقة وقاعدة البيانات:',
                    'Add the following environment variables in .env to enable authentication and database sync:'
                  )}{' '}
                  {missingKeys.join(', ')}
                </p>
              </div>
            )}

            {/* Desktop CTA inline below hero copy */}
            <div className="hidden lg:flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onContinue}
                className="touch-target inline-flex items-center justify-center gap-2.5 rounded-full mindra-gradient-bg px-7 py-3 text-[15px] font-bold hover:opacity-95 active:scale-[0.98] transition-all"
              >
                <span>{t('المتابعة إلى مساحتك', 'Continue to your space')}</span>
                {isRtl ? (
                  <ArrowLeft className="h-4 w-4" />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Interactive Stacked Motion Swipe Cards (Spring Palette) */}
          <div className="lg:col-span-6">
            <WelcomeFeatureDeck />
          </div>

          {/* Native iOS Full-Width Bottom Action Button (iPhone & iPad Portrait) */}
          <div className="lg:hidden pt-1">
            <button
              type="button"
              onClick={onContinue}
              className="w-full h-12 inline-flex items-center justify-center gap-2 rounded-full mindra-gradient-bg px-6 text-[14px] font-bold hover:opacity-95 active:scale-[0.98] transition-all"
            >
              <span>{t('المتابعة إلى مساحتك', 'Continue to your space')}</span>
              {isRtl ? (
                <ArrowLeft className="h-4 w-4" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
