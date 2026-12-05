import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Feather,
  Moon,
  Sun,
} from 'lucide-react';
import { AppFooter } from '../components/common/AppFooter';
import { MindraWordmark } from '../components/common/MindraWordmark';
import { useLocale } from '../contexts/LocaleContext';
import { useTheme } from '../contexts/ThemeContext';
import { getLiquidGlassOrbStyle } from '../lib/liquidGlass';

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
  const isDark = theme === 'dark';

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip flex flex-col text-[var(--text-primary)]">
      <header className="w-full max-w-5xl mx-auto px-safe pt-safe pb-4 flex items-center justify-between">
        <MindraWordmark size="md" />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t('Switch to English', 'التبديل إلى العربية')}
            className="touch-target flex h-11 w-11 items-center justify-center rounded-full ios-glass-floating text-xs font-extrabold text-[var(--text-primary)] hover:scale-105 active:scale-95 transition-transform"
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
            className="touch-target flex h-11 w-11 items-center justify-center rounded-full ios-glass-floating text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:scale-105 active:scale-95 transition-all"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-safe py-6 sm:py-14 flex flex-col justify-center">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-6">
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold leading-[1.22] text-[var(--text-primary)]">
              {t(
                'مساحة شخصية هادئة ليومك وعاداتك وتقدمك الحقيقي.',
                'A calm personal space for your day, habits, and real progress.'
              )}
            </h1>
            <p className="max-w-xl text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed">
              {t(
                'تجمع MINDRA متابعة العادات الإيجابية والسلبية، اليوميات والامتنان، وإحصائيات التزام واقعية في مساحة منظمة بعيدة عن الضجيج والتعقيد.',
                'MINDRA brings together positive and negative habit tracking, daily journaling and gratitude, and honest consistency stats in one uncluttered space.'
              )}
            </p>

            {!firebaseReady && (
              <div
                role="alert"
                className="rounded-2xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--text-primary)]"
              >
                <p className="font-semibold mb-1">
                  {t('إعدادات Firebase غير مكتملة بعد', 'Firebase configuration is incomplete')}
                </p>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {t(
                    'أضف متغيرات البيئة التالية في ملف .env لتفعيل المصادقة وقاعدة البيانات:',
                    'Add the following environment variables in .env to enable authentication and database sync:'
                  )}{' '}
                  {missingKeys.join(', ')}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onContinue}
                className="touch-target inline-flex items-center justify-center gap-2.5 rounded-full mindra-gradient-bg px-7 py-3.5 text-sm sm:text-base font-bold hover:opacity-95 transition-opacity shadow-[var(--shadow-soft)]"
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

          <div className="lg:col-span-5">
            <div className="ios-glass rounded-[2rem] p-6 sm:p-7 space-y-5">
              <div className="flex items-start gap-3.5">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={getLiquidGlassOrbStyle({
                    lightHex: '#EEFF7C',
                    swatchHex: '#BCDF45',
                    selected: false,
                    isDark,
                    idleIconHex: '#526800',
                  })}
                >
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">
                    {t('عادات مرنة وواضحة', 'Flexible, clear habits')}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {t(
                      'جدولة يومية أو بأيام محددة أو هدف أسبوعي، دون احتساب أيام الراحة كإخفاق.',
                      'Daily, custom-day, or weekly goals where rest days never break your momentum.'
                    )}
                  </p>
                </div>
              </div>

              <hr className="border-[var(--border-hairline)]" />

              <div className="flex items-start gap-3.5">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={getLiquidGlassOrbStyle({
                    lightHex: '#ECE3FB',
                    swatchHex: '#D1BFF3',
                    selected: false,
                    isDark,
                    idleIconHex: '#593D94',
                  })}
                >
                  <CalendarDays className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">
                    {t('إحصائيات ورسوم واضحة', 'Clear insights & rings')}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {t(
                      'متابعة مرئية لنسب الإنجاز، سلاسل الاستمرار، ومؤشرات المزاج والطاقة والتوتر.',
                      'Visual rings and trends for adherence, streaks, mood, energy, and stress.'
                    )}
                  </p>
                </div>
              </div>

              <hr className="border-[var(--border-hairline)]" />

              <div className="flex items-start gap-3.5">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={getLiquidGlassOrbStyle({
                    lightHex: '#FFE7DF',
                    swatchHex: '#FFB4A0',
                    selected: false,
                    isDark,
                    idleIconHex: '#B24B30',
                  })}
                >
                  <Feather className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">
                    {t('يوميات وامتنان', 'Journal & gratitude')}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {t(
                      'مساحة مريحة لتدوين ملاحظاتك اليومية، أشياء تمتن لها، وحالتك المزاجية.',
                      'A quiet spot for daily reflections, gratitude lists, memorable moments, and mood.'
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
      <AppFooter className="px-safe pt-2 pb-safe" />
    </div>
  );
};
