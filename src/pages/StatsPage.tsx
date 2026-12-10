import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart2,
  BarChart3,
  CircleDot,
  Edit3,
  Flame,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
} from 'lucide-react';
import { motion } from 'motion/react';
import { CircularRing } from '../components/charts/CircularRing';
import {
  HabitsColorBarChart,
  OverviewMultiLineChart,
  WellnessMultiLineChart,
} from '../components/charts/MultiSeriesCharts';
import { BrandLoader } from '../components/common/BrandLoader';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EmptyState } from '../components/common/EmptyState';
import {
  StatsInsightPanel,
  StatsInsightTrigger,
} from '../components/common/StatsInsightPanel';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import { useJournal } from '../hooks/useJournal';
import {
  formatArabicFullDate,
  formatArabicMonthYear,
  monthKeyFromDateKey,
  toLocalDateKey,
  toLocalMonthKey,
} from '../lib/dateUtils';
import { PASTEL_PALETTE } from '../lib/pastelPalette';
import {
  buildHabitsInsight,
  buildOverviewInsight,
  buildWellnessInsight,
} from '../lib/statsInsights';
import { readUserStore, writeUserStore } from '../lib/sync/offlineStore';
import { computeStatsReport } from '../services/statsService';
import type { GratitudeItem, JournalNote, MomentItem } from '../types/journal';

type StatsViewMode = 'rings' | 'chart';
type StatsDisplayPeriod = 'month' | 'year';

type StatsHabitFilter = 'all' | 'positive' | 'negative';
type ArchiveRangeFilter = 'day' | 'month' | 'year';

interface DayArchiveSummary {
  dateKey: string;
  notes: JournalNote[];
  gratitudeItems: GratitudeItem[];
  moments: MomentItem[];
}

interface StatsPageProps {
  onWriteOnHome?: (dateKey?: string) => void;
}

const PILL_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 32,
  mass: 0.72,
};

interface DayTitleAccent {
  dot: string;
  textLight: string;
  textDark: string;
}

/**
 * Distinct Fresh Spring date-title accents (card body stays pure crisp white).
 */
const DAY_TITLE_ACCENTS: DayTitleAccent[] = [
  { dot: '#76DDFF', textLight: '#0A7CA3', textDark: '#76DDFF' },
  { dot: '#F86C0D', textLight: '#C95200', textDark: '#FFB4A0' },
  { dot: '#BCDF45', textLight: '#5C7300', textDark: '#BCDF45' },
  { dot: '#FA757A', textLight: '#C93A40', textDark: '#FA757A' },
  { dot: '#D1BFF3', textLight: '#6544AE', textDark: '#D1BFF3' },
  { dot: '#FFB4A0', textLight: '#B24B30', textDark: '#FFB4A0' },
];

const STATS_VIEW_MODE_KEY = 'stats_view_mode';
const STATS_PERIOD_KEY = 'stats_period';
const STATS_HABIT_FILTER_KEY = 'stats_habit_filter';

function readSavedViewMode(uid: string): StatsViewMode {
  const saved = readUserStore<string>(uid, STATS_VIEW_MODE_KEY, 'rings');
  return saved === 'chart' ? 'chart' : 'rings';
}

function readSavedPeriod(uid: string): StatsDisplayPeriod {
  const saved = readUserStore<string>(uid, STATS_PERIOD_KEY, 'month');
  return saved === 'year' ? 'year' : 'month';
}

function readSavedHabitFilter(uid: string): StatsHabitFilter {
  const saved = readUserStore<string>(uid, STATS_HABIT_FILTER_KEY, 'all');
  return saved === 'positive' || saved === 'negative' ? saved : 'all';
}

export const StatsPage: React.FC<StatsPageProps> = ({ onWriteOnHome }) => {
  const { user, profile } = useAuth();
  const { theme } = useTheme();
  const { locale, isRtl, t } = useLocale();
  const isDark = theme === 'dark';
  const uid = user?.uid ?? '';
  const { loading, habits, entries, notes, dailyMetrics, monthlyGoals } = useMindraData();
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;
  const todayKey = toLocalDateKey();
  const currentMonthKey = toLocalMonthKey();
  const currentYear = todayKey.slice(0, 4);

  const { removeNote } = useJournal(todayKey);

  const [viewMode, setViewMode] = useState<StatsViewMode>(() => readSavedViewMode(uid));
  const [period, setPeriod] = useState<StatsDisplayPeriod>(() => readSavedPeriod(uid));
  const [habitFilter, setHabitFilter] = useState<StatsHabitFilter>(() => readSavedHabitFilter(uid));

  useEffect(() => {
    if (!uid) return;
    setViewMode(readSavedViewMode(uid));
    setPeriod(readSavedPeriod(uid));
    setHabitFilter(readSavedHabitFilter(uid));
  }, [uid]);

  const handleSelectViewMode = (next: StatsViewMode) => {
    setViewMode(next);
    if (uid) writeUserStore(uid, STATS_VIEW_MODE_KEY, next);
  };

  const handleSelectPeriod = (next: StatsDisplayPeriod) => {
    setPeriod(next);
    if (uid) writeUserStore(uid, STATS_PERIOD_KEY, next);
  };

  const handleSelectHabitFilter = (next: StatsHabitFilter) => {
    setHabitFilter(next);
    if (uid) writeUserStore(uid, STATS_HABIT_FILTER_KEY, next);
  };

  // Integrated single-box-per-day Notes & Gratitude Archive state
  const [archiveRange, setArchiveRange] = useState<ArchiveRangeFilter>('month');
  const [selectedYear, setSelectedYear] = useState<string>(currentYear);
  const [searchQuery, setSearchQuery] = useState('');
  const [deletingNote, setDeletingNote] = useState<JournalNote | null>(null);

  const periodOptions: Array<{ key: StatsDisplayPeriod; label: string }> = [
    { key: 'month', label: t('شهري', 'Monthly') },
    { key: 'year', label: t('سنوي', 'Yearly') },
  ];

  const activePeriodLabel =
    period === 'year' ? currentYear : formatArabicMonthYear(currentMonthKey, locale);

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

  const positiveBreakdown = useMemo(
    () => report.habitBreakdown.filter((item) => item.habit.type === 'positive'),
    [report.habitBreakdown]
  );
  const negativeBreakdown = useMemo(
    () => report.habitBreakdown.filter((item) => item.habit.type === 'negative'),
    [report.habitBreakdown]
  );
  const filteredBreakdown = useMemo(() => {
    if (habitFilter === 'positive') return positiveBreakdown;
    if (habitFilter === 'negative') return negativeBreakdown;
    return report.habitBreakdown;
  }, [habitFilter, negativeBreakdown, positiveBreakdown, report.habitBreakdown]);

  // On-demand section reading panels (always hidden until the user taps the info icon)
  const [openInsights, setOpenInsights] = useState<{
    overview: boolean;
    habits: boolean;
    wellness: boolean;
  }>({ overview: false, habits: false, wellness: false });

  const toggleInsight = (key: 'overview' | 'habits' | 'wellness') => {
    setOpenInsights((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const overviewInsight = useMemo(
    () =>
      buildOverviewInsight({
        report,
        period,
        periodLabel: activePeriodLabel,
        locale,
        isDark,
      }),
    [activePeriodLabel, isDark, locale, period, report]
  );

  const habitsInsight = useMemo(
    () =>
      buildHabitsInsight({
        items: filteredBreakdown,
        entries,
        startDateKey: report.startDateKey,
        endDateKey: report.endDateKey,
        period,
        periodLabel: activePeriodLabel,
        filter: habitFilter,
        locale,
      }),
    [
      activePeriodLabel,
      entries,
      filteredBreakdown,
      habitFilter,
      locale,
      period,
      report.endDateKey,
      report.startDateKey,
    ]
  );

  const wellnessInsight = useMemo(
    () =>
      buildWellnessInsight({
        report,
        dailyMetrics,
        period,
        periodLabel: activePeriodLabel,
        locale,
        isDark,
      }),
    [activePeriodLabel, dailyMetrics, isDark, locale, period, report]
  );

  // Available years for the year filter
  const availableYears = useMemo(() => {
    const set = new Set<string>([currentYear]);
    for (const n of notes) set.add(n.dateKey.slice(0, 4));
    for (const m of dailyMetrics) {
      if (m.gratitudeItems.length > 0 || m.moments.length > 0) {
        set.add(m.dateKey.slice(0, 4));
      }
    }
    return Array.from(set).sort((a, b) => (a > b ? -1 : 1));
  }, [currentYear, dailyMetrics, notes]);

  // Merge all notes, gratitude items, and memorable moments recorded on the SAME day into ONE box
  const dayArchiveSummaries = useMemo(() => {
    const matchesPeriod = (dk: string) => {
      if (archiveRange === 'day') return dk === todayKey;
      if (archiveRange === 'month') return dk.startsWith(currentMonthKey);
      return dk.startsWith(selectedYear);
    };

    const byDate = new Map<string, DayArchiveSummary>();
    const getOrCreate = (dk: string): DayArchiveSummary => {
      let bucket = byDate.get(dk);
      if (!bucket) {
        bucket = { dateKey: dk, notes: [], gratitudeItems: [], moments: [] };
        byDate.set(dk, bucket);
      }
      return bucket;
    };

    for (const n of notes) {
      if (!matchesPeriod(n.dateKey)) continue;
      if (!n.content.trim() && !n.title.trim()) continue;
      getOrCreate(n.dateKey).notes.push(n);
    }

    for (const m of dailyMetrics) {
      if (!matchesPeriod(m.dateKey)) continue;
      if (m.gratitudeItems.length === 0 && m.moments.length === 0) continue;
      const bucket = getOrCreate(m.dateKey);
      if (m.gratitudeItems.length > 0) {
        bucket.gratitudeItems.push(...m.gratitudeItems);
      }
      if (m.moments.length > 0) {
        bucket.moments.push(...m.moments);
      }
    }

    const q = searchQuery.trim().toLowerCase();
    const list: DayArchiveSummary[] = [];

    for (const summary of byDate.values()) {
      if (!q) {
        list.push(summary);
        continue;
      }
      const matchedNotes = summary.notes.filter(
        (n) => n.content.toLowerCase().includes(q) || n.title.toLowerCase().includes(q)
      );
      const matchedGratitude = summary.gratitudeItems.filter((item) =>
        item.text.toLowerCase().includes(q)
      );
      const matchedMoments = summary.moments.filter((item) =>
        item.text.toLowerCase().includes(q)
      );
      if (
        matchedNotes.length > 0 ||
        matchedGratitude.length > 0 ||
        matchedMoments.length > 0
      ) {
        list.push({
          dateKey: summary.dateKey,
          notes: matchedNotes,
          gratitudeItems: matchedGratitude,
          moments: matchedMoments,
        });
      }
    }

    return list.sort((a, b) => (a.dateKey === b.dateKey ? 0 : a.dateKey > b.dateKey ? -1 : 1));
  }, [archiveRange, currentMonthKey, dailyMetrics, notes, searchQuery, selectedYear, todayKey]);

  // Group day summaries by Month & Year when viewing year
  const groupedArchive = useMemo(() => {
    const groups: Array<{ monthKey: string; label: string; days: DayArchiveSummary[] }> = [];
    const byMonth = new Map<string, DayArchiveSummary[]>();
    for (const day of dayArchiveSummaries) {
      const mk = monthKeyFromDateKey(day.dateKey);
      const bucket = byMonth.get(mk);
      if (bucket) {
        bucket.push(day);
      } else {
        byMonth.set(mk, [day]);
      }
    }
    for (const [mk, days] of byMonth.entries()) {
      groups.push({
        monthKey: mk,
        label: formatArabicMonthYear(mk, locale),
        days,
      });
    }
    return groups;
  }, [dayArchiveSummaries, locale]);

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

  const habitFilterTabs: Array<{ key: StatsHabitFilter; label: string; count: number }> = [
    { key: 'all', label: t('الكل', 'All'), count: report.habitBreakdown.length },
    { key: 'positive', label: t('إيجابية', 'Positive'), count: positiveBreakdown.length },
    { key: 'negative', label: t('سلبية', 'Negative'), count: negativeBreakdown.length },
  ];

  const archiveRangeTabs: Array<{ key: ArchiveRangeFilter; label: string }> = [
    { key: 'day', label: t('اليوم', 'Today') },
    { key: 'month', label: t('خلال شهر', 'This month') },
    { key: 'year', label: t('خلال سنة', 'This year') },
  ];

  return (
    <div className="space-y-5">
      {/* Clean Header & Silky Spring Switchers */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
        <h1 className="font-display text-3xl font-extrabold mindra-gradient-text">
          {t('الإحصائيات', 'Statistics')}
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          {/* Rings vs Chart Switch */}
          <div className="inline-flex items-center gap-1 p-1 rounded-full ios-glass-floating">
            {(
              [
                { key: 'rings', label: t('دوائر', 'Rings'), icon: CircleDot },
                { key: 'chart', label: t('شارت', 'Chart'), icon: BarChart2 },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const isActive = viewMode === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectViewMode(opt.key)}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'text-white dark:text-neutral-900'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="stats-view-thumb"
                      transition={PILL_SPRING}
                      className="absolute inset-0 rounded-full mindra-gradient-bg shadow-xs"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Period Switch (شهري · سنوي) */}
          <div className="inline-flex items-center gap-1 p-1 rounded-full ios-glass-floating">
            {periodOptions.map((opt) => {
              const isActive = period === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectPeriod(opt.key)}
                  className={`relative px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'text-white dark:text-neutral-900'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="stats-period-thumb"
                      transition={PILL_SPRING}
                      className="absolute inset-0 rounded-full mindra-gradient-bg shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {!hasAnyData ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title={t('لا توجد بيانات كافية بعد', 'Not enough data yet')}
          description=""
        />
      ) : (
        <motion.div
          key={`${viewMode}-${period}`}
          initial={{ opacity: 0.45 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="space-y-5"
        >
          {/* Box 1 — Unified Overview Box (Rings in rings mode, Flat Pill Chart in chart mode) */}
          <section className="ios-glass rounded-[2rem] p-5 sm:p-7 space-y-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] truncate">
                  {t('ملخص الأداء', 'Overview')}
                </h2>
                <StatsInsightTrigger
                  open={openInsights.overview}
                  onToggle={() => toggleInsight('overview')}
                  label={t('عرض قراءة ملخص الأداء', 'Show overview reading')}
                  controlsId="stats-insight-overview"
                />
              </div>
              <span className="text-xs font-bold text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                {activePeriodLabel}
              </span>
            </div>

            <StatsInsightPanel
              id="stats-insight-overview"
              open={openInsights.overview}
              reading={overviewInsight}
              onClose={() => setOpenInsights((prev) => ({ ...prev, overview: false }))}
            />

            {viewMode === 'rings' ? (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                <div className="flex flex-col items-center justify-center text-center gap-2.5 rounded-[22px] bg-[#F7F7F7] dark:bg-white/[0.05] py-4 px-1.5 sm:px-3">
                  <div className="w-[68px] sm:w-[86px] flex justify-center">
                    <CircularRing
                      value={report.positiveAdherence}
                      size={86}
                      strokeWidth={7.5}
                      color="#BCDF45"
                      trackColor={
                        isDark ? 'rgba(255, 255, 255, 0.10)' : '#E9E9EC'
                      }
                      label={t('العادات الإيجابية', 'Positive Habits')}
                    />
                  </div>
                  <div className="space-y-0.5 min-w-0 w-full">
                    <p className="text-[11px] sm:text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight truncate">
                      {t('العادات الإيجابية', 'Positive Habits')}
                    </p>
                    <p className="text-[10.5px] text-[#86868B] dark:text-[#98989D] tabular-nums">
                      {report.positiveLoggedDays > 0
                        ? `${report.positiveLoggedDays} ${t('أيام', 'd')}`
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center text-center gap-2.5 rounded-[22px] bg-[#F7F7F7] dark:bg-white/[0.05] py-4 px-1.5 sm:px-3">
                  <div className="w-[68px] sm:w-[86px] flex justify-center">
                    <CircularRing
                      value={report.negativeAdherence}
                      size={86}
                      strokeWidth={7.5}
                      color="#FA757A"
                      trackColor={
                        isDark ? 'rgba(255, 255, 255, 0.10)' : '#E9E9EC'
                      }
                      label={t('العادات السلبية', 'Negative Habits')}
                    />
                  </div>
                  <div className="space-y-0.5 min-w-0 w-full">
                    <p className="text-[11px] sm:text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight truncate">
                      {t('العادات السلبية', 'Negative Habits')}
                    </p>
                    <p className="text-[10.5px] text-[#86868B] dark:text-[#98989D] tabular-nums">
                      {report.negativeLoggedDays > 0
                        ? `${report.negativeLoggedDays} ${t('أيام', 'd')}`
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center text-center gap-2.5 rounded-[22px] bg-[#F7F7F7] dark:bg-white/[0.05] py-4 px-1.5 sm:px-3">
                  <div className="w-[68px] sm:w-[86px] flex justify-center">
                    <CircularRing
                      value={report.moodAverageRate}
                      size={86}
                      strokeWidth={7.5}
                      color={isDark ? '#FFF653' : '#EFE014'}
                      trackColor={
                        isDark ? 'rgba(255, 255, 255, 0.10)' : '#E9E9EC'
                      }
                      label={t('المزاج', 'Mood')}
                    />
                  </div>
                  <div className="space-y-0.5 min-w-0 w-full">
                    <p className="text-[11px] sm:text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight truncate">
                      {t('المزاج', 'Mood')}
                    </p>
                    <p className="text-[10.5px] text-[#86868B] dark:text-[#98989D] tabular-nums">
                      {report.moodCount > 0
                        ? `${report.moodCount} ${t('أيام', 'd')}`
                        : '—'}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <OverviewMultiLineChart
                points={report.overviewTrend}
                positiveAvg={report.positiveAdherence}
                negativeAvg={report.negativeAdherence}
                moodAvg={report.moodAverageRate}
                positiveCount={report.positiveLoggedDays}
                negativeCount={report.negativeLoggedDays}
                moodCount={report.moodCount}
                isDark={isDark}
              />
            )}

            {/* Clean borderless 2-column highlight row inside the same section */}
            {(report.bestHabit || topAttentionHabit) && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-[18px] bg-[#F7F7F7] dark:bg-white/[0.05] px-4 py-3">
                  <div className="min-w-0">
                    <span
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold"
                      style={{ color: isDark ? '#EEFF7C' : '#5C7300' }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{t('الأكثر انتظامًا', 'Most consistent')}</span>
                    </span>
                    <p className="mt-0.5 text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {report.bestHabit ? report.bestHabit.habit.title : '—'}
                    </p>
                  </div>
                  {report.bestHabit && (
                    <span
                      className="text-[14px] font-bold tabular-nums shrink-0"
                      style={{ color: isDark ? '#BCDF45' : '#5C7300' }}
                    >
                      {report.bestHabit.adherenceRate ?? 0}%
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 rounded-[18px] bg-[#F7F7F7] dark:bg-white/[0.05] px-4 py-3">
                  <div className="min-w-0">
                    <span
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold"
                      style={{ color: isDark ? '#FFB4A0' : '#C25000' }}
                    >
                      <TrendingDown className="h-3.5 w-3.5" />
                      <span>{t('تحتاج تركيزًا', 'Needs focus')}</span>
                    </span>
                    <p className="mt-0.5 text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {topAttentionHabit
                        ? topAttentionHabit.habit.title
                        : t('متوازنة', 'Balanced')}
                    </p>
                  </div>
                  {topAttentionHabit && (
                    <span
                      className="text-[14px] font-bold tabular-nums shrink-0"
                      style={{ color: isDark ? '#F86C0D' : '#C25000' }}
                    >
                      {topAttentionHabit.adherenceRate ?? 0}%
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Box 2 — Unified Habits & Tracking White Label Box */}
          {report.habitBreakdown.length > 0 && (
            <section className="ios-glass rounded-[2rem] p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
                    {t('العادات وتتبعها', 'Habits & Tracking')}
                  </h2>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                      isDark
                        ? 'bg-white/[0.07] text-neutral-300'
                        : 'bg-[#F4F4F5] text-neutral-600'
                    }`}
                  >
                    {filteredBreakdown.length}
                  </span>
                  <StatsInsightTrigger
                    open={openInsights.habits}
                    onToggle={() => toggleInsight('habits')}
                    label={t('عرض قراءة العادات وتوصياتها', 'Show habits reading and tips')}
                    controlsId="stats-insight-habits"
                  />
                </div>

                {/* Silky Spring Filter Pill */}
                <div
                  className={`inline-flex flex-wrap items-center gap-1 rounded-full p-1 ${
                    isDark ? 'bg-[#1F1F23]' : 'bg-[#F4F4F5]'
                  }`}
                >
                  {habitFilterTabs.map((tab) => {
                    const isActive = habitFilter === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => handleSelectHabitFilter(tab.key)}
                        className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                          isActive
                            ? 'text-neutral-900'
                            : isDark
                              ? 'text-neutral-400 hover:text-white'
                              : 'text-neutral-500 hover:text-neutral-900'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="stats-habit-filter-thumb"
                            transition={PILL_SPRING}
                            className="absolute inset-0 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.06)]"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                        <span
                          className={`relative z-10 text-[10px] tabular-nums ${
                            isActive ? 'text-neutral-500' : 'opacity-60'
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <StatsInsightPanel
                id="stats-insight-habits"
                open={openInsights.habits}
                reading={habitsInsight}
                onClose={() => setOpenInsights((prev) => ({ ...prev, habits: false }))}
              />

              {viewMode === 'rings' ? (
                <motion.div
                  key={`rings-${habitFilter}`}
                  initial={{ opacity: 0.45 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                >
                  {filteredBreakdown.length === 0 ? (
                    <div className="rounded-2xl bg-[#F9F9F9] dark:bg-[#222226] px-6 py-8 text-center text-xs sm:text-sm font-medium text-[var(--text-muted)]">
                      {t('لا توجد عادات في هذا القسم', 'No habits in this group')}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                      {filteredBreakdown.map((item) => {
                        const palette = PASTEL_PALETTE[item.habit.color];
                        const typeLabel =
                          item.habit.type === 'negative'
                            ? t('سلبية', 'Negative')
                            : t('إيجابية', 'Positive');
                        const doneFormatted = Number.isInteger(item.completedDays)
                          ? item.completedDays
                          : item.completedDays.toFixed(1);

                        return (
                          <article
                            key={item.habit.id}
                            className="rounded-[24px] bg-white dark:bg-[#1C1C1E] ring-1 ring-black/[0.055] dark:ring-white/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.024)] dark:shadow-none p-4 flex flex-col items-center justify-between text-center gap-3 min-h-[166px] sm:min-h-[184px]"
                          >
                            {/* Top: Color Dot + Habit Title */}
                            <div className="w-full min-w-0 space-y-0.5">
                              <div className="flex items-center justify-center gap-1.5 min-w-0">
                                <span
                                  className="h-2.5 w-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: palette.swatchHex }}
                                />
                                <p className="text-[14px] sm:text-[15.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] line-clamp-2 break-words leading-snug">
                                  {item.habit.title}
                                </p>
                              </div>
                              {habitFilter === 'all' && (
                                <p className="text-[10.5px] font-medium text-[#86868B] dark:text-[#98989D] truncate">
                                  {typeLabel}
                                </p>
                              )}
                            </div>

                            {/* Center: Crisp Spring Ring */}
                            <CircularRing
                              value={item.adherenceRate}
                              size={74}
                              strokeWidth={6.5}
                              color={
                                item.habit.color === 'honey' && !isDark
                                  ? palette.strokeHex
                                  : palette.swatchHex
                              }
                              trackColor={
                                isDark ? 'rgba(255, 255, 255, 0.10)' : '#EFEFF1'
                              }
                              label={item.habit.title}
                            />

                            {/* Bottom: Compact Done/Logged + Streak */}
                            <div className="flex items-center justify-center gap-2 text-[11px] font-medium text-[#6E6E73] dark:text-[#AEAEB2] tabular-nums">
                              {item.dueDays > 0 ? (
                                <span>
                                  {doneFormatted}/{item.dueDays}
                                </span>
                              ) : (
                                <span className="text-[#8E8E93]">
                                  {t('غير مسجّل', 'Not logged')}
                                </span>
                              )}
                              <span aria-hidden="true" className="opacity-35">
                                ·
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <Flame className="h-3 w-3 text-[#F86C0D]" />
                                <span>{item.currentStreak}</span>
                              </span>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              ) : (
                /* Chart Mode: ONE unified multi-colored chart only (no duplicate habit list underneath) */
                <motion.div
                  key={`chart-${habitFilter}`}
                  initial={{ opacity: 0.45 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                >
                  <HabitsColorBarChart items={filteredBreakdown} isDark={isDark} />
                </motion.div>
              )}
            </section>
          )}

          {/* Box 3 — Mood, Energy & Stress (Rings in rings mode, Full-Width Multi-Line Chart in chart mode) */}
          <section className="ios-glass rounded-[2rem] p-5 sm:p-7 space-y-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] truncate">
                  {t('المزاج والطاقة والتوتر', 'Mood, Energy & Stress')}
                </h2>
                <StatsInsightTrigger
                  open={openInsights.wellness}
                  onToggle={() => toggleInsight('wellness')}
                  label={t('عرض قراءة المزاج والطاقة والتوتر', 'Show wellness reading')}
                  controlsId="stats-insight-wellness"
                />
              </div>
              <span className="text-xs font-bold text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                {activePeriodLabel}
              </span>
            </div>

            <StatsInsightPanel
              id="stats-insight-wellness"
              open={openInsights.wellness}
              reading={wellnessInsight}
              onClose={() => setOpenInsights((prev) => ({ ...prev, wellness: false }))}
            />

            {viewMode === 'rings' ? (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                <div className="flex flex-col items-center justify-start text-center gap-2.5 min-w-0 rounded-[22px] bg-[#F7F7F7] dark:bg-white/[0.05] py-4 px-1.5 sm:px-3">
                  <div className="w-[68px] sm:w-[86px] flex justify-center">
                    <CircularRing
                      value={report.moodAverageRate}
                      size={86}
                      strokeWidth={7.5}
                      color={isDark ? '#FFF653' : '#EFE014'}
                      trackColor={
                        isDark ? 'rgba(255, 255, 255, 0.10)' : '#E9E9EC'
                      }
                      label={t('المزاج', 'Mood')}
                    />
                  </div>
                  <div>
                    <p className="text-[11.5px] sm:text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {t('المزاج', 'Mood')}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#86868B] dark:text-[#98989D] tabular-nums">
                      {moodScoreOutOf5 !== null
                        ? `${moodScoreOutOf5}/5 · ${report.moodCount}${t('ي', 'd')}`
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-start text-center gap-2.5 min-w-0 rounded-[22px] bg-[#F7F7F7] dark:bg-white/[0.05] py-4 px-1.5 sm:px-3">
                  <div className="w-[68px] sm:w-[86px] flex justify-center">
                    <CircularRing
                      value={report.energyAverageRate}
                      size={86}
                      strokeWidth={7.5}
                      color="#BCDF45"
                      trackColor={
                        isDark ? 'rgba(255, 255, 255, 0.10)' : '#E9E9EC'
                      }
                      label={t('الطاقة', 'Energy')}
                    />
                  </div>
                  <div>
                    <p className="text-[11.5px] sm:text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {t('الطاقة', 'Energy')}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#86868B] dark:text-[#98989D] tabular-nums">
                      {report.energyCount > 0
                        ? `${report.energyCount} ${t('أيام', 'd')}`
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-start text-center gap-2.5 min-w-0 rounded-[22px] bg-[#F7F7F7] dark:bg-white/[0.05] py-4 px-1.5 sm:px-3">
                  <div className="w-[68px] sm:w-[86px] flex justify-center">
                    <CircularRing
                      value={report.stressAverageRate}
                      size={86}
                      strokeWidth={7.5}
                      color="#F86C0D"
                      trackColor={
                        isDark ? 'rgba(255, 255, 255, 0.10)' : '#E9E9EC'
                      }
                      label={t('التوتر', 'Stress')}
                    />
                  </div>
                  <div>
                    <p className="text-[11.5px] sm:text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {t('التوتر', 'Stress')}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#86868B] dark:text-[#98989D] tabular-nums">
                      {report.stressCount > 0
                        ? `${report.stressCount} ${t('أيام', 'd')}`
                        : '—'}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <WellnessMultiLineChart
                points={report.wellnessTrend}
                moodAvg={report.moodAverageRate}
                energyAvg={report.energyAverageRate}
                stressAvg={report.stressAverageRate}
                moodCount={report.moodCount}
                energyCount={report.energyCount}
                stressCount={report.stressCount}
                isDark={isDark}
              />
            )}
          </section>
        </motion.div>
      )}

      {/* Box 4 — Unified Daily Summary Archive (Today | This Month | This Year, one box per day) */}
      <section className="ios-glass rounded-[2rem] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
              {t('الملاحظات والامتنان', 'Notes & Gratitude')}
            </h2>
            {dayArchiveSummaries.length > 0 && (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  isDark
                    ? 'bg-white/[0.07] text-neutral-300'
                    : 'bg-[#F4F4F5] text-neutral-600'
                }`}
              >
                {dayArchiveSummaries.length}
              </span>
            )}
          </div>
        </div>

        {/* Clean Range Filter (اليوم | خلال شهر | خلال سنة) & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-full ${
                isDark ? 'bg-[#1F1F23]' : 'bg-[#F4F4F5]'
              }`}
            >
              {archiveRangeTabs.map((tab) => {
                const isActive = archiveRange === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setArchiveRange(tab.key)}
                    className={`relative px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'text-neutral-900'
                        : isDark
                          ? 'text-neutral-400 hover:text-white'
                          : 'text-neutral-500 hover:text-neutral-900'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="stats-archive-range-thumb"
                        transition={PILL_SPRING}
                        className="absolute inset-0 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.06)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {archiveRange === 'year' && availableYears.length > 1 && (
              <div
                className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-full ${
                  isDark ? 'bg-[#1F1F23]' : 'bg-[#F4F4F5]'
                }`}
              >
                {availableYears.map((yr) => {
                  const isActive = selectedYear === yr;
                  return (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setSelectedYear(yr)}
                      className={`relative px-3 py-1.5 rounded-full text-xs font-bold tabular-nums transition-colors ${
                        isActive
                          ? 'text-neutral-900'
                          : isDark
                            ? 'text-neutral-400 hover:text-white'
                            : 'text-neutral-500 hover:text-neutral-900'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="stats-archive-year-thumb"
                          transition={PILL_SPRING}
                          className="absolute inset-0 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.06)]"
                        />
                      )}
                      <span className="relative z-10">{yr}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="relative md:w-64">
            <Search
              className={`h-4 w-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                isRtl ? 'right-3.5' : 'left-3.5'
              }`}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('بحث...', 'Search...')}
              aria-label={t('ابحث في الملاحظات والامتنان', 'Search notes and gratitude')}
              className={`w-full min-w-0 rounded-full py-2 text-xs sm:text-sm outline-none focus:outline-none focus-visible:outline-none transition ${
                isDark
                  ? 'bg-[#1F1F23] text-white placeholder:text-neutral-500 ring-1 ring-white/[0.06] focus:ring-white/25'
                  : 'bg-[#F9F9F9] text-neutral-900 placeholder:text-neutral-400 ring-1 ring-black/[0.05] focus:bg-white focus:ring-neutral-900/15'
              } ${isRtl ? 'pr-9 pl-3.5' : 'pl-9 pr-3.5'}`}
            />
          </div>
        </div>

        {/* One Unified Single-Level Summary Box per Day */}
        {groupedArchive.length === 0 ? (
          <div className="rounded-2xl bg-[#F9F9F9] dark:bg-[#222226] border border-black/[0.045] dark:border-white/[0.08] px-6 py-9 text-center">
            <p className="text-xs sm:text-sm font-medium text-[var(--text-muted)]">
              {t('لا توجد تدوينات في هذه الفترة', 'No entries for this period')}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedArchive.map((group) => (
              <div key={group.monthKey} className="space-y-2.5">
                {archiveRange === 'year' && (
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-extrabold ${
                        isDark
                          ? 'bg-white/[0.07] text-neutral-200'
                          : 'bg-[#F4F4F5] text-neutral-700'
                      }`}
                    >
                      <span>{group.label}</span>
                      <span className="opacity-55 tabular-nums">{group.days.length}</span>
                    </span>
                  </div>
                )}

                <div className="grid gap-3 md:grid-cols-2">
                  {group.days.map((day, dayIndex) => {
                    const accent = DAY_TITLE_ACCENTS[dayIndex % DAY_TITLE_ACCENTS.length];
                    return (
                      <article
                        key={day.dateKey}
                        className="rounded-[22px] bg-white dark:bg-[#1C1C1E] ring-1 ring-black/[0.06] dark:ring-white/[0.09] shadow-[0_1px_8px_rgba(0,0,0,0.024)] dark:shadow-none p-4 sm:p-5 space-y-3.5"
                      >
                        {/* Pure White Card — ONLY the Date Heading & Dot are Colored per Day */}
                        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-black/[0.055] dark:border-white/[0.08]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: accent.dot }}
                            />
                            <p
                              className="text-[13px] sm:text-[13.5px] font-bold truncate"
                              style={{ color: isDark ? accent.textDark : accent.textLight }}
                            >
                              {formatArabicFullDate(day.dateKey, locale)}
                            </p>
                          </div>
                          {onWriteOnHome && day.notes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onWriteOnHome(day.dateKey)}
                              aria-label={t('تعديل تدوينة اليوم', "Edit day's entry")}
                              className="h-7 w-7 flex items-center justify-center rounded-full text-[#8E8E93] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Combined Daily Reflection Content */}
                        <div className="space-y-3.5">
                          {day.notes.length > 0 && (
                            <div className="space-y-2">
                              {day.notes.map((note) => (
                                <div
                                  key={note.id}
                                  className="flex items-start justify-between gap-2.5"
                                >
                                  <p className="text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-pre-wrap leading-relaxed min-w-0">
                                    {note.content}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingNote(note)}
                                    aria-label={t('حذف الملاحظة', 'Delete note')}
                                    className="h-7 w-7 shrink-0 flex items-center justify-center rounded-full text-[#AEAEB2] hover:text-[#FA757A] hover:bg-[#FFDAE1]/60 transition-colors"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}

                          {day.gratitudeItems.length > 0 && (
                            <div
                              className={
                                day.notes.length > 0
                                  ? 'pt-3 border-t border-black/[0.045] dark:border-white/[0.06] space-y-1.5'
                                  : 'space-y-1.5'
                              }
                            >
                              <p className="text-[11px] font-semibold text-[#86868B] dark:text-[#98989D]">
                                {t('الامتنان', 'Gratitude')}
                              </p>
                              <ol className="space-y-1 text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7]">
                                {day.gratitudeItems.map((item, i) => (
                                  <li key={item.id} className="flex items-start gap-2">
                                    <span className="text-[12px] font-medium text-[#8E8E93] tabular-nums mt-0.5">
                                      {i + 1}.
                                    </span>
                                    <span className="leading-relaxed">{item.text}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}

                          {day.moments.length > 0 && (
                            <div
                              className={
                                day.notes.length > 0 || day.gratitudeItems.length > 0
                                  ? 'pt-3 border-t border-black/[0.045] dark:border-white/[0.06] space-y-1.5'
                                  : 'space-y-1.5'
                              }
                            >
                              <p className="text-[11px] font-semibold text-[#86868B] dark:text-[#98989D]">
                                {t('لحظات', 'Moments')}
                              </p>
                              <div className="space-y-1">
                                {day.moments.map((m) => (
                                  <p
                                    key={m.id}
                                    className="text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7] leading-relaxed"
                                  >
                                    {isRtl ? `«${m.text}»` : `“${m.text}”`}
                                  </p>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deletingNote)}
        title={t('حذف الملاحظة', 'Delete note')}
        description={t(
          'هل تريد حذف هذه الملاحظة نهائيًا؟',
          'Are you sure you want to permanently delete this note?'
        )}
        confirmLabel={t('حذف', 'Delete')}
        danger
        onConfirm={async () => {
          if (deletingNote) {
            await removeNote(deletingNote.id);
            setDeletingNote(null);
          }
        }}
        onCancel={() => setDeletingNote(null)}
      />
    </div>
  );
};
