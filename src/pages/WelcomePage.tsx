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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t('Switch to English', 'التبديل إلى العربية')}
            className="flex h-11 w-11 items-center justify-center rounded-full ios-glass-floating text-xs font-extrabold text-[var(--text-primary)] active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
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
            className="flex h-11 w-11 items-center justify-center rounded-full ios-glass-floating text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Content: Centered Stack (Headline -> Cards -> Intro) + Bottom-Anchored Continue CTA */}
      <main className="flex-1 w-full max-w-[440px] sm:max-w-2xl lg:max-w-4xl mx-auto px-5 sm:px-8 pt-4 pb-6 sm:py-10 flex flex-col justify-between gap-6">
        <div className="my-auto flex flex-col items-center gap-5 sm:gap-6 lg:gap-7 w-full">
          {/* 1. Headline gently raised above the cards */}
          <div className="w-full max-w-2xl lg:max-w-3xl mx-auto text-center mb-4 sm:mb-6">
            <h1 className="font-display text-[23px] sm:text-[32px] lg:text-[2.65rem] font-extrabold leading-[1.3] lg:leading-[1.22] tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
              {t(
                'مساحة شخصية هادئة ليومك وعاداتك وتقدمك الحقيقي.',
                'A calm personal space for your day, habits, and real progress.'
              )}
            </h1>
          </div>

          {/* 2. Middle: Interactive Feature & Stats Cards */}
          <div className="w-full max-w-[440px] sm:max-w-[540px] lg:max-w-[620px] mx-auto">
            <WelcomeFeatureDeck />
          </div>

          {/* 3. App Introduction gently below the cards */}
          <div className="w-full max-w-xl lg:max-w-2xl mx-auto text-center mt-2 sm:mt-3">
            <p className="text-[13.5px] sm:text-[15px] lg:text-base text-[var(--text-secondary)] leading-[1.65] [text-wrap:balance]">
              {t(
                'تجمع MINDRA متابعة العادات الإيجابية والسلبية، اليوميات والامتنان، وإحصائيات التزام واقعية بعيداً عن الضجيج.',
                'MINDRA brings together positive and negative habit tracking, daily journaling and gratitude, and honest consistency stats in one calm space.'
              )}
            </p>
          </div>
        </div>

        {/* 4. Bottom: Continue to Account CTA */}
        <div className="w-full max-w-xl lg:max-w-2xl mx-auto text-center flex flex-col items-center gap-3 pb-safe">
          {!firebaseReady && (
            <div
              role="alert"
              className="w-full text-start rounded-2xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 sm:p-4 text-xs sm:text-sm text-[var(--text-primary)]"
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

          <button
            type="button"
            onClick={onContinue}
            className="w-full sm:w-auto sm:min-w-[260px] h-12 touch-target inline-flex items-center justify-center gap-2.5 rounded-full mindra-gradient-bg px-7 text-[14px] sm:text-[15px] font-bold whitespace-nowrap shrink-0 hover:opacity-95 active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-2"
          >
            <span>{t('المتابعة إلى مساحتك', 'Continue to your space')}</span>
            {isRtl ? (
              <ArrowLeft className="h-4 w-4 shrink-0" />
            ) : (
              <ArrowRight className="h-4 w-4 shrink-0" />
            )}
          </button>
        </div>
      </main>
    </div>
  );
};
