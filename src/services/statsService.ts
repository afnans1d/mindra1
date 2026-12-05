import {
  addDays,
  formatArabicShortDate,
  getMonthDateKeys,
  getWeekDateKeys,
  shiftMonthKey,
  toLocalDateKey,
} from '../lib/dateUtils';
import {
  buildEntryMap,
  calculateHabitAdherence,
  calculateHabitStreak,
  calculateMonthlyGoalsSummary,
  isHabitActiveOnDate,
  isHabitScheduledForMatrixCell,
} from '../lib/habitSchedule';
import type { MonthlyGoal, MonthlyGoalsSummary } from '../types/goals';
import type { Habit, HabitEntry } from '../types/habit';
import type { DailyMetric, EnergyLevel, JournalNote, MoodType, StressLevel } from '../types/journal';
import type { LocaleCode, WeekStartDay } from '../types/user';

export type StatsPeriod = 'day' | 'week' | 'month' | 'year';

export interface DailyTrendPoint {
  dateKey: string;
  label: string;
  rate: number | null;
  completedCount: number;
  dueCount: number;
}

export interface HabitStatItem {
  habit: Habit;
  adherenceRate: number | null;
  completedDays: number;
  dueDays: number;
  currentStreak: number;
  bestStreak: number;
}

export interface MoodSummaryItem {
  mood: Exclude<MoodType, ''>;
  label: string;
  count: number;
}

export interface ComputedStatsReport {
  period: StatsPeriod;
  startDateKey: string;
  endDateKey: string;
  overallAdherence: number | null;
  previousPeriodAdherence: number | null;
  adherenceDelta: number | null;
  positiveAdherence: number | null;
  negativeAdherence: number | null;
  totalCompletions: number;
  totalDue: number;
  dailyTrend: DailyTrendPoint[];
  habitBreakdown: HabitStatItem[];
  bestHabit: HabitStatItem | null;
  needsAttentionHabits: HabitStatItem[];
  journaledDaysCount: number;
  goalsSummary: MonthlyGoalsSummary;
  moodCount: number;
  energyCount: number;
  stressCount: number;
  moodAverageRate: number | null;
  energyAverageRate: number | null;
  stressAverageRate: number | null;
  dominantMoodLabel: string | null;
  moodBreakdown: MoodSummaryItem[];
}

export const MOOD_LABELS: Record<Exclude<MoodType, ''>, string> = {
  optimistic: 'مشرق',
  grateful: 'جيد',
  calm: 'هادئ',
  tired: 'متعب',
  fluctuating: 'مرهق',
};

export const MOOD_LABELS_EN: Record<Exclude<MoodType, ''>, string> = {
  optimistic: 'Bright',
  grateful: 'Good',
  calm: 'Calm',
  tired: 'Tired',
  fluctuating: 'Drained',
};

const MOOD_SCORES: Record<Exclude<MoodType, ''>, number> = {
  optimistic: 100,
  grateful: 85,
  calm: 75,
  tired: 45,
  fluctuating: 25,
};

const ENERGY_SCORES: Record<Exclude<EnergyLevel, ''>, number> = {
  high: 100,
  medium: 65,
  low: 30,
};

const STRESS_SCORES: Record<Exclude<StressLevel, ''>, number> = {
  high: 90,
  medium: 55,
  low: 20,
};

function getPeriodRange(
  period: StatsPeriod,
  todayKey: string,
  weekStartsOn: WeekStartDay
): {
  startDateKey: string;
  endDateKey: string;
  prevStartDateKey: string;
  prevEndDateKey: string;
} {
  if (period === 'day') {
    const yesterday = addDays(todayKey, -1);
    return {
      startDateKey: todayKey,
      endDateKey: todayKey,
      prevStartDateKey: yesterday,
      prevEndDateKey: yesterday,
    };
  }
  if (period === 'week') {
    const weekKeys = getWeekDateKeys(todayKey, weekStartsOn);
    const startDateKey = weekKeys[0];
    const endDateKey = weekKeys[weekKeys.length - 1];
    const prevStart = addDays(startDateKey, -7);
    const prevEnd = addDays(startDateKey, -1);
    return {
      startDateKey,
      endDateKey,
      prevStartDateKey: prevStart,
      prevEndDateKey: prevEnd,
    };
  }
  if (period === 'month') {
    const monthKey = todayKey.slice(0, 7);
    const monthDays = getMonthDateKeys(monthKey);
    const startDateKey = monthDays[0];
    const endDateKey = monthDays[monthDays.length - 1];
    const prevMonth = shiftMonthKey(monthKey, -1);
    const prevDays = getMonthDateKeys(prevMonth);
    return {
      startDateKey,
      endDateKey,
      prevStartDateKey: prevDays[0],
      prevEndDateKey: prevDays[prevDays.length - 1],
    };
  }
  // year
  const yearNum = Number(todayKey.slice(0, 4));
  return {
    startDateKey: `${yearNum}-01-01`,
    endDateKey: `${yearNum}-12-31`,
    prevStartDateKey: `${yearNum - 1}-01-01`,
    prevEndDateKey: `${yearNum - 1}-12-31`,
  };
}

function aggregateAdherence(
  habits: Habit[],
  entryMap: Map<string, HabitEntry>,
  startDateKey: string,
  endDateKey: string,
  todayKey: string,
  weekStartsOn: WeekStartDay
): { rate: number | null; completed: number; due: number } {
  let completed = 0;
  let due = 0;
  for (const habit of habits) {
    const summary = calculateHabitAdherence(
      habit,
      entryMap,
      startDateKey,
      endDateKey,
      todayKey,
      weekStartsOn
    );
    completed += summary.completedDays;
    due += summary.dueDays;
  }
  const rate = due > 0 ? Math.round((completed / due) * 100) : null;
  return { rate, completed: Math.round(completed * 10) / 10, due };
}

export function computeStatsReport(params: {
  period: StatsPeriod;
  habits: Habit[];
  entries: HabitEntry[];
  notes: JournalNote[];
  dailyMetrics: DailyMetric[];
  monthlyGoals: MonthlyGoal[];
  weekStartsOn: WeekStartDay;
  todayKey?: string;
  locale?: LocaleCode;
}): ComputedStatsReport {
  const locale = params.locale ?? 'ar';
  const todayKey = params.todayKey ?? toLocalDateKey();
  const activeHabits = params.habits.filter((h) => !h.archived);
  const entryMap = buildEntryMap(params.entries);
  const { startDateKey, endDateKey, prevStartDateKey, prevEndDateKey } = getPeriodRange(
    params.period,
    todayKey,
    params.weekStartsOn
  );

  const currentAgg = aggregateAdherence(
    activeHabits,
    entryMap,
    startDateKey,
    endDateKey,
    todayKey,
    params.weekStartsOn
  );
  const prevAgg = aggregateAdherence(
    activeHabits,
    entryMap,
    prevStartDateKey,
    prevEndDateKey,
    todayKey,
    params.weekStartsOn
  );

  const positiveHabits = activeHabits.filter((h) => h.type === 'positive');
  const negativeHabits = activeHabits.filter((h) => h.type === 'negative');

  const positiveAgg = aggregateAdherence(
    positiveHabits,
    entryMap,
    startDateKey,
    endDateKey,
    todayKey,
    params.weekStartsOn
  );
  const negativeAgg = aggregateAdherence(
    negativeHabits,
    entryMap,
    startDateKey,
    endDateKey,
    todayKey,
    params.weekStartsOn
  );

  const adherenceDelta =
    currentAgg.rate !== null && prevAgg.rate !== null
      ? currentAgg.rate - prevAgg.rate
      : null;

  // Daily trend points across readable window (up to max(todayKey, latest logged in range))
  let latestLoggedTrend = todayKey;
  for (const entry of entryMap.values()) {
    if (entry.dateKey >= startDateKey && entry.dateKey <= endDateKey && entry.dateKey > latestLoggedTrend) {
      latestLoggedTrend = entry.dateKey;
    }
  }
  const trendEnd = endDateKey < latestLoggedTrend ? endDateKey : latestLoggedTrend;
  const trendStart =
    params.period === 'day'
      ? addDays(todayKey, -6)
      : params.period === 'year'
        ? addDays(trendEnd, -29)
        : startDateKey;
  const dailyTrend: DailyTrendPoint[] = [];
  let cursor = trendStart;
  while (cursor <= trendEnd) {
    let dueCount = 0;
    let completedUnits = 0;
    for (const habit of activeHabits) {
      if (!isHabitActiveOnDate(habit, cursor, entryMap)) continue;
      if (!isHabitScheduledForMatrixCell(habit, cursor)) continue;
      const entry = entryMap.get(`${habit.id}_${cursor}`);
      if (entry?.status === 'skipped') continue;
      dueCount += 1;
      if (entry?.status === 'done') completedUnits += 1;
      else if (entry?.status === 'half') completedUnits += 0.5;
    }
    dailyTrend.push({
      dateKey: cursor,
      label: formatArabicShortDate(cursor, locale),
      rate: dueCount > 0 ? Math.round((completedUnits / dueCount) * 100) : null,
      completedCount: Math.round(completedUnits * 10) / 10,
      dueCount,
    });
    cursor = addDays(cursor, 1);
  }

  const habitBreakdown: HabitStatItem[] = activeHabits.map((habit) => {
    const adherence = calculateHabitAdherence(
      habit,
      entryMap,
      startDateKey,
      endDateKey,
      todayKey,
      params.weekStartsOn
    );
    const streak = calculateHabitStreak(habit, entryMap, todayKey, params.weekStartsOn);
    return {
      habit,
      adherenceRate: adherence.adherenceRate,
      completedDays: adherence.completedDays,
      dueDays: adherence.dueDays,
      currentStreak: streak.currentStreak,
      bestStreak: streak.bestStreak,
    };
  });

  const withData = habitBreakdown.filter((item) => item.adherenceRate !== null && item.dueDays > 0);
  const bestHabit =
    withData.length > 0
      ? [...withData].sort((a, b) => (b.adherenceRate ?? 0) - (a.adherenceRate ?? 0))[0]
      : null;

  const needsAttentionHabits = withData
    .filter((item) => (item.adherenceRate ?? 100) < 60)
    .sort((a, b) => (a.adherenceRate ?? 0) - (b.adherenceRate ?? 0))
    .slice(0, 4);

  // Journaled days & Mood/Energy/Stress averages in range
  const journalDaySet = new Set<string>();
  for (const note of params.notes) {
    if (note.dateKey >= startDateKey && note.dateKey <= endDateKey) {
      journalDaySet.add(note.dateKey);
    }
  }
  const moodCounts = new Map<Exclude<MoodType, ''>, number>();
  let moodCount = 0;
  let moodSum = 0;
  let energyCount = 0;
  let energySum = 0;
  let stressCount = 0;
  let stressSum = 0;

  for (const metric of params.dailyMetrics) {
    if (metric.dateKey >= startDateKey && metric.dateKey <= endDateKey) {
      if (
        metric.gratitudeItems.length > 0 ||
        metric.moments.length > 0 ||
        metric.mood ||
        metric.energyLevel ||
        metric.stressLevel
      ) {
        journalDaySet.add(metric.dateKey);
      }
      if (metric.mood) {
        moodCount += 1;
        moodSum += MOOD_SCORES[metric.mood];
        moodCounts.set(metric.mood, (moodCounts.get(metric.mood) ?? 0) + 1);
      }
      if (metric.energyLevel) {
        energyCount += 1;
        energySum += ENERGY_SCORES[metric.energyLevel];
      }
      if (metric.stressLevel) {
        stressCount += 1;
        stressSum += STRESS_SCORES[metric.stressLevel];
      }
    }
  }

  const moodLabels = locale === 'en' ? MOOD_LABELS_EN : MOOD_LABELS;
  const moodBreakdown: MoodSummaryItem[] = Array.from(moodCounts.entries())
    .map(([mood, count]) => ({
      mood,
      label: moodLabels[mood],
      count,
    }))
    .sort((a, b) => b.count - a.count);

  const dominantMoodLabel =
    moodCount >= 1 && moodBreakdown.length > 0 ? moodBreakdown[0].label : null;

  const currentMonthKey = todayKey.slice(0, 7);
  const goalsSummary = calculateMonthlyGoalsSummary(params.monthlyGoals, currentMonthKey);

  return {
    period: params.period,
    startDateKey,
    endDateKey,
    overallAdherence: currentAgg.rate,
    previousPeriodAdherence: prevAgg.rate,
    adherenceDelta,
    positiveAdherence: positiveAgg.rate,
    negativeAdherence: negativeAgg.rate,
    totalCompletions: currentAgg.completed,
    totalDue: currentAgg.due,
    dailyTrend,
    habitBreakdown,
    bestHabit,
    needsAttentionHabits,
    journaledDaysCount: journalDaySet.size,
    goalsSummary,
    moodCount,
    energyCount,
    stressCount,
    moodAverageRate: moodCount > 0 ? Math.round(moodSum / moodCount) : null,
    energyAverageRate: energyCount > 0 ? Math.round(energySum / energyCount) : null,
    stressAverageRate: stressCount > 0 ? Math.round(stressSum / stressCount) : null,
    dominantMoodLabel,
    moodBreakdown,
  };
}
