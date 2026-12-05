import React, { useMemo, useState } from 'react';
import {
  BarChart2,
  BarChart3,
  CircleDot,
  Flame,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { CircularRing } from '../components/charts/CircularRing';
import { PastelLineChart } from '../components/charts/PastelLineChart';
import { BrandLoader } from '../components/common/BrandLoader';
import { EmptyState } from '../components/common/EmptyState';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import { formatArabicMonthYear, toLocalMonthKey } from '../lib/dateUtils';
import { formatHabitFrequencyLabel } from '../lib/habitSchedule';
import { getLiquidGlassOrbStyle } from '../lib/liquidGlass';
import { PASTEL_PALETTE } from '../lib/pastelPalette';
import { computeStatsReport, type StatsPeriod } from '../services/statsService';

export const StatsPage: React.FC = () => {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const { locale, t } = useLocale();
  const isDark = theme === 'dark';
  const { loading, habits, entries, notes, dailyMetrics, monthlyGoals } = useMindraData();
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;
  const currentMonthKey = toLocalMonthKey();

  const [viewMode, setViewMode] = useState<'rings' | 'chart'>('rings');
  const [period, setPeriod] = useState<StatsPeriod>('month');

  const periodOptions: Array<{ key: StatsPeriod; label: string }> = [
    { key: 'day', label: t('يوم', 'Day') },
    { key: 'week', label: t('أسبوع', 'Week') },
    { key: 'month', label: t('شهر', 'Month') },
    { key: 'year', label: t('سنة', 'Year') },
  ];

  const report = useMemo(
    () =>
      computeStatsReport({
        period,
        habits,
        entries,
        notes,
        dailyMetrics,
        monthlyGoals,
        weekStartsOn,
        locale,
      }),
    [dailyMetrics, entries, habits, locale, monthlyGoals, notes, period, weekStartsOn]
  );

  const activeHabitsCount = habits.filter((h) => !h.archived).length;
  const hasAnyData = activeHabitsCount > 0 || notes.length > 0 || dailyMetrics.length > 0;
  const topAttentionHabit = report.needsAttentionHabits[0] ?? null;

  const moodScoreOutOf5 =
    report.moodAverageRate !== null && report.moodCount > 0
      ? Math.max(1, Math.min(5, Math.round(report.moodAverageRate / 20)))
      : null;

  if (loading && !hasAnyData) {
    return <BrandLoader label={t('جارٍ تحميل الإحصائيات...', 'Loading stats...')} />;
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold mindra-gradient-text">
            {t('الإحصائيات', 'Statistics')}
          </h1>
          <p className="mt-1 text-sm font-semibold text-[var(--text-secondary)]">
            {formatArabicMonthYear(currentMonthKey, locale)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Rings vs Chart Switch */}
          <div className="inline-flex items-center gap-1 p-1 rounded-full ios-glass-floating">
            <button
              type="button"
              onClick={() => setViewMode('rings')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                viewMode === 'rings'
                  ? 'mindra-gradient-bg shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <CircleDot className="h-3.5 w-3.5" />
              <span>{t('دوائر', 'Rings')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('chart')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                viewMode === 'chart'
                  ? 'mindra-gradient-bg shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span>{t('شارت', 'Chart')}</span>
            </button>
          </div>

          {/* Period Switch */}
          <div className="inline-flex items-center gap-1 p-1 rounded-full ios-glass-floating">
            {periodOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  period === opt.key
                    ? 'mindra-gradient-bg shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!hasAnyData ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title={t('لا توجد بيانات كافية بعد', 'Not enough data yet')}
          description={t(
            'أضف عاداتك وسجّل إنجازك أو يومياتك لتظهر هنا دوائر التقدم وسلاسل الاستمرار.',
            'Add habits and log your progress or daily notes to see rings and streaks here.'
          )}
        />
      ) : viewMode === 'rings' ? (
        <div className="space-y-6">
          {/* Primary KPI Circular Rings (2x2 on iPhone/Fold, 4-across on iPad/Mac) */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4">
            <section className="ios-glass rounded-[2rem] p-3.5 sm:p-5 lg:p-6 flex flex-col items-center justify-center text-center gap-3">
              <CircularRing
                value={report.overallAdherence ?? 0}
                size={112}
                strokeWidth={11}
                gradientColors={['#BAE6FD', '#38BDF8', '#A78BFA']}
                trackColor={isDark ? 'rgba(56, 189, 248, 0.20)' : 'rgba(186, 230, 253, 0.55)'}
                label={t('الالتزام العام', 'Overall')}
              />
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                  {t('الالتزام العام', 'Overall')}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                  {t(
                    `${activeHabitsCount} عادات متابعة`,
                    `${activeHabitsCount} tracked ${activeHabitsCount === 1 ? 'habit' : 'habits'}`
                  )}
                </p>
              </div>
            </section>

            <section className="ios-glass rounded-[2rem] p-3.5 sm:p-5 lg:p-6 flex flex-col items-center justify-center text-center gap-3">
              <CircularRing
                value={report.positiveAdherence ?? 0}
                size={112}
                strokeWidth={11}
                gradientColors={['#A7F3D0', '#34D399', '#10B981']}
                trackColor={isDark ? 'rgba(52, 211, 153, 0.20)' : 'rgba(167, 243, 208, 0.55)'}
                label={t('العادات الإيجابية', 'Positive Habits')}
              />
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                  {t('العادات الإيجابية', 'Positive Habits')}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {t('معدل الإنجاز', 'Completion rate')}
                </p>
              </div>
            </section>

            <section className="ios-glass rounded-[2rem] p-3.5 sm:p-5 lg:p-6 flex flex-col items-center justify-center text-center gap-3">
              <CircularRing
                value={report.negativeAdherence ?? 0}
                size={112}
                strokeWidth={11}
                gradientColors={['#FFDAE1', '#FDA4AF', '#F26D7D']}
                trackColor={isDark ? 'rgba(242, 109, 125, 0.20)' : 'rgba(255, 218, 225, 0.62)'}
                label={t('العادات السلبية', 'Negative Habits')}
              />
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                  {t('العادات السلبية', 'Negative Habits')}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {t('معدل التجاوز والالتزام', 'Control rate')}
                </p>
              </div>
            </section>

            <section className="ios-glass rounded-[2rem] p-3.5 sm:p-5 lg:p-6 flex flex-col items-center justify-center text-center gap-3">
              <CircularRing
                value={report.moodAverageRate ?? 0}
                size={112}
                strokeWidth={11}
                gradientColors={['#FEF3C7', '#FCD34D', '#F5A64B']}
                trackColor={isDark ? 'rgba(245, 166, 75, 0.20)' : 'rgba(254, 243, 199, 0.72)'}
                label={t('متوسط المزاج', 'Average Mood')}
              />
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                  {t('متوسط المزاج', 'Average Mood')}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                  {t(
                    `${report.moodCount} أيام مسجلة`,
                    `${report.moodCount} logged ${report.moodCount === 1 ? 'day' : 'days'}`
                  )}
                </p>
              </div>
            </section>
          </div>

          {/* 2 Insight Cards */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="ios-glass rounded-[2rem] p-5 sm:p-6 flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-1.5">
                <p
                  className="inline-flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: isDark ? '#A7F3D0' : '#18754E' }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t('أكثر عادة سهلة ومنتظمة', 'Most consistent habit')}</span>
                </p>
                {report.bestHabit ? (
                  <>
                    <h2 className="text-lg font-extrabold text-[var(--text-primary)] truncate">
                      {report.bestHabit.habit.title}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {t('إنجاز', 'Rate')} {report.bestHabit.adherenceRate ?? 0}% •{' '}
                      {formatHabitFrequencyLabel(report.bestHabit.habit, locale)} •{' '}
                      {t(
                        `استمرارية ${report.bestHabit.currentStreak} أيام`,
                        `${report.bestHabit.currentStreak}d streak`
                      )}
                    </p>
                  </>
                ) : (
                  <p className="text-sm font-semibold text-[var(--text-secondary)]">
                    {t('لا توجد بيانات كافية بعد', 'Not enough data yet')}
                  </p>
                )}
              </div>

              <CircularRing
                value={report.bestHabit?.adherenceRate ?? 0}
                size={84}
                strokeWidth={9}
                gradientColors={
                  report.bestHabit
                    ? PASTEL_PALETTE[report.bestHabit.habit.color].gradientStops
                    : ['#A7F3D0', '#34D399', '#10B981']
                }
                trackColor={
                  report.bestHabit
                    ? isDark
                      ? `${PASTEL_PALETTE[report.bestHabit.habit.color].bgHex}3D`
                      : `${PASTEL_PALETTE[report.bestHabit.habit.color].bgHex}88`
                    : undefined
                }
                label={t('أكثر عادة منتظمة', 'Top habit')}
              />
            </section>

            <section className="ios-glass rounded-[2rem] p-5 sm:p-6 flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-1.5">
                <p
                  className="inline-flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: isDark ? '#FDE0B6' : '#A86212' }}
                >
                  <TrendingDown className="h-3.5 w-3.5" />
                  <span>{t('أكثر عادة تحتاج تركيزًا', 'Needs the most focus')}</span>
                </p>
                {topAttentionHabit ? (
                  <>
                    <h2 className="text-lg font-extrabold text-[var(--text-primary)] truncate">
                      {topAttentionHabit.habit.title}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {t('إنجاز', 'Rate')} {topAttentionHabit.adherenceRate ?? 0}% •{' '}
                      {formatHabitFrequencyLabel(topAttentionHabit.habit, locale)}
                    </p>
                  </>
                ) : (
                  <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
                    {t('كل عاداتك متوازنة حتى الآن', 'All habits are well-balanced so far')}
                  </h2>
                )}
              </div>

              {topAttentionHabit && (
                <CircularRing
                  value={topAttentionHabit.adherenceRate ?? 0}
                  size={84}
                  strokeWidth={9}
                  gradientColors={PASTEL_PALETTE[topAttentionHabit.habit.color].gradientStops}
                  trackColor={
                    isDark
                      ? `${PASTEL_PALETTE[topAttentionHabit.habit.color].bgHex}3D`
                      : `${PASTEL_PALETTE[topAttentionHabit.habit.color].bgHex}88`
                  }
                  label={t('تحتاج تركيزًا', 'Needs focus')}
                />
              )}
            </section>
          </div>

          {/* Per-Habit Continuity & Completion Rings */}
          {report.habitBreakdown.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
                {t('تفاصيل استمرارية وإنجاز كل عادة', 'Per-habit consistency breakdown')}
              </h2>
              <div className="grid gap-4 md:grid-cols-2">
                {report.habitBreakdown.map((item) => {
                  const palette = PASTEL_PALETTE[item.habit.color];
                  const statusLabel =
                    item.adherenceRate === null ||
                    (item.completedDays === 0 && item.dueDays <= 1)
                      ? t('تحتاج استمرارية', 'Building')
                      : item.adherenceRate >= 75
                        ? t('سهلة', 'Effortless')
                        : item.adherenceRate >= 45
                          ? t('متوسطة', 'Steady')
                          : item.adherenceRate >= 20
                            ? t('تحتاج استمرارية', 'Building')
                            : t('صعبة وتحتاج قوة', 'Challenging');

                  return (
                    <article
                      key={item.habit.id}
                      className="ios-glass rounded-[2rem] p-5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <p className="text-xs text-[var(--text-muted)]">
                          {item.habit.type === 'negative'
                            ? t('سلبية', 'Negative')
                            : t('إيجابية', 'Positive')}{' '}
                          • {formatHabitFrequencyLabel(item.habit, locale)} • {statusLabel}
                        </p>
                        <h3 className="text-lg font-extrabold text-[var(--text-primary)] truncate">
                          {item.habit.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={getLiquidGlassOrbStyle({
                                lightHex: palette.bgHex,
                                swatchHex: palette.swatchHex,
                                selected: true,
                                isDark,
                                compact: true,
                              })}
                            />
                            <span>
                              {item.completedDays}/{item.dueDays} {t('يوم', 'days')}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Flame className="h-3.5 w-3.5 text-[var(--status-warning)]" />
                            <span>
                              {item.currentStreak} {t('أيام', 'd')}
                            </span>
                          </span>
                        </div>
                      </div>

                      <CircularRing
                        value={item.adherenceRate ?? 0}
                        size={86}
                        strokeWidth={9}
                        gradientColors={palette.gradientStops}
                        trackColor={isDark ? `${palette.bgHex}3D` : `${palette.bgHex}88`}
                        label={item.habit.title}
                      />
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Mood, Energy & Stress Rings inside a single rounded card */}
          <section className="ios-glass rounded-[2rem] p-4 sm:p-7 space-y-5">
            <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
              {t('دوائر المزاج والطاقة والتوتر', 'Mood, Energy & Stress')}
            </h2>
            <div className="grid grid-cols-3 gap-2 sm:gap-6">
              <div className="flex flex-col items-center justify-start text-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-[74px] sm:w-[96px] flex justify-center">
                  <CircularRing
                    value={report.moodAverageRate ?? 0}
                    size={96}
                    strokeWidth={10}
                    gradientColors={['#FEF3C7', '#FCD34D', '#F5A64B']}
                    trackColor={isDark ? 'rgba(245, 166, 75, 0.20)' : 'rgba(254, 243, 199, 0.72)'}
                    label={t('معدل المزاج', 'Mood')}
                  />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)]">
                    {t('معدل المزاج', 'Mood')}
                  </h3>
                  <p className="mt-0.5 text-[11px] sm:text-xs text-[var(--text-muted)] tabular-nums">
                    {moodScoreOutOf5 !== null
                      ? `${moodScoreOutOf5} / 5 • ${report.moodCount} ${t('أيام', 'd')}`
                      : t('لم يُسجل بعد', 'Not logged')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-center justify-start text-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-[74px] sm:w-[96px] flex justify-center">
                  <CircularRing
                    value={report.energyAverageRate ?? 0}
                    size={96}
                    strokeWidth={10}
                    gradientColors={['#A7F3D0', '#34D399', '#38BDF8']}
                    trackColor={isDark ? 'rgba(52, 211, 153, 0.20)' : 'rgba(167, 243, 208, 0.55)'}
                    label={t('مستوى الطاقة', 'Energy')}
                  />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)]">
                    {t('مستوى الطاقة', 'Energy')}
                  </h3>
                  <p className="mt-0.5 text-[11px] sm:text-xs text-[var(--text-muted)] tabular-nums">
                    {report.energyCount > 0
                      ? t(`${report.energyCount} أيام مسجلة`, `${report.energyCount} logged`)
                      : t('لم يُسجل بعد', 'Not logged')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-center justify-start text-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-[74px] sm:w-[96px] flex justify-center">
                  <CircularRing
                    value={report.stressAverageRate ?? 0}
                    size={96}
                    strokeWidth={10}
                    gradientColors={['#DDD6FE', '#A78BFA', '#F26D7D']}
                    trackColor={isDark ? 'rgba(167, 139, 250, 0.20)' : 'rgba(221, 214, 254, 0.60)'}
                    label={t('مؤشر التوتر', 'Stress')}
                  />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)]">
                    {t('مؤشر التوتر', 'Stress')}
                  </h3>
                  <p className="mt-0.5 text-[11px] sm:text-xs text-[var(--text-muted)] tabular-nums">
                    {report.stressCount > 0
                      ? t(`${report.stressCount} أيام مسجلة`, `${report.stressCount} logged`)
                      : t('لم يُسجل بعد', 'Not logged')}
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      ) : (
        /* Chart Mode */
        <div className="space-y-6">
          <section className="ios-glass rounded-[2rem] p-5 sm:p-6 space-y-3">
            <div>
              <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                {t('مسار الالتزام عبر الزمن', 'Consistency over time')}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {t(
                  'نسبة إنجاز العادات المستحقة يومًا بيوم',
                  'Day-by-day completion rate for scheduled habits'
                )}
              </p>
            </div>
            <PastelLineChart points={report.dailyTrend} />
          </section>

          {report.habitBreakdown.length > 0 && (
            <section className="ios-glass rounded-[2rem] p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                {t('تفصيل الالتزام حسب العادة', 'Adherence by habit')}
              </h2>
              <div className="space-y-3.5">
                {report.habitBreakdown.map((item) => {
                  const palette = PASTEL_PALETTE[item.habit.color];
                  const rate = item.adherenceRate ?? 0;
                  return (
                    <div key={item.habit.id} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {item.habit.title}
                        </span>
                        <span className="flex items-center gap-3 text-xs text-[var(--text-secondary)] tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Flame className="h-3.5 w-3.5 text-[var(--status-warning)]" />
                            <span>
                              {item.currentStreak} ({t('أفضل:', 'Best:')} {item.bestStreak})
                            </span>
                          </span>
                          <span className="font-bold text-[var(--text-primary)]">
                            {item.adherenceRate !== null
                              ? `${item.adherenceRate}% (${item.completedDays}/${item.dueDays})`
                              : t('لا بيانات كافية', 'No data yet')}
                          </span>
                        </span>
                      </div>
                      <div
                        className="h-2.5 rounded-full overflow-hidden"
                        style={{
                          backgroundColor: isDark
                            ? 'rgba(255, 255, 255, 0.12)'
                            : `${palette.bgHex}88`,
                        }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${item.adherenceRate !== null ? rate : 0}%`,
                            background: `linear-gradient(90deg, ${palette.gradientStops[0]} 0%, ${palette.gradientStops[1]} 50%, ${palette.gradientStops[2]} 100%)`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
