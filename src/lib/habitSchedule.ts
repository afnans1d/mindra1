import type {
  Habit,
  HabitAdherenceSummary,
  HabitEntry,
  HabitStreakSummary,
} from '../types/habit';
import type { MonthlyGoal, MonthlyGoalsSummary } from '../types/goals';
import type { LocaleCode, WeekStartDay } from '../types/user';
import { addDays, getDayOfWeek, getWeekDateKeys, toLocalDateKey } from './dateUtils';

/**
 * Deduplicates entries by deterministic `${habitId}_${dateKey}` key, keeping the latest record.
 */
export function buildEntryMap(entries: HabitEntry[]): Map<string, HabitEntry> {
  const map = new Map<string, HabitEntry>();
  for (const entry of entries) {
    if (!entry.habitId || !entry.dateKey) continue;
    const key = `${entry.habitId}_${entry.dateKey}`;
    map.set(key, entry);
  }
  return map;
}

/**
 * Checks whether a habit is scheduled on a given local dateKey.
 * - Never considers days before the habit's creation day as scheduled unless an entry already exists there.
 * - For `daily`: every day.
 * - For `specific_days`: only days in `habit.targetDays`.
 * - For `weekly_target`: flexible across the week (never marks individual uncompleted days as failures; weekly progress is evaluated per week).
 */
export function isHabitDueOnDate(habit: Habit, dateKey: string): boolean {
  if (habit.archived) return false;
  if (habit.frequencyType === 'daily') return true;
  if (habit.frequencyType === 'specific_days') {
    const dow = getDayOfWeek(dateKey);
    return habit.targetDays.includes(dow);
  }
  // weekly_target can be performed on any day of the week
  return true;
}

export function isHabitScheduledForMatrixCell(habit: Habit, dateKey: string): boolean {
  if (habit.frequencyType === 'specific_days') {
    return habit.targetDays.includes(getDayOfWeek(dateKey));
  }
  return true;
}

export function isHabitActiveOnDate(habit: Habit, dateKey: string, entryMap?: Map<string, HabitEntry>): boolean {
  if (entryMap?.has(`${habit.id}_${dateKey}`)) return true;
  if (!habit.createdAtKey) return true;
  return dateKey >= habit.createdAtKey;
}

/**
 * Computes habit adherence over the full [startDateKey, endDateKey] period
 * (e.g., all scheduled days in the month) so completing a daily habit once in a
 * 31-day month reports 1/31 (3%), never 100%.
 * - Completely unlogged habits (zero entries in range) return `adherenceRate: null`
 *   and `dueDays: 0` so untouched habits cleanly render "—".
 * - `skipped` entries are excluded from `dueDays`.
 * - For `weekly_target`, each week intersecting the range contributes up to
 *   `Math.min(weeklyTarget, nonSkippedDaysInRange)`.
 */
export function calculateHabitAdherence(
  habit: Habit,
  entries: HabitEntry[] | Map<string, HabitEntry>,
  startDateKey: string,
  endDateKey: string,
  _todayKey: string = toLocalDateKey(),
  weekStartsOn: WeekStartDay = 6
): HabitAdherenceSummary {
  const entryMap = entries instanceof Map ? entries : buildEntryMap(entries);

  if (endDateKey < startDateKey) {
    return { dueDays: 0, completedDays: 0, skippedDays: 0, missedDays: 0, adherenceRate: null };
  }

  let hasAnyLog = false;
  let completedUnits = 0;
  let skippedDays = 0;
  let missedDays = 0;
  const skippedDateSet = new Set<string>();

  for (const entry of entryMap.values()) {
    if (entry.habitId !== habit.id) continue;
    if (entry.dateKey < startDateKey || entry.dateKey > endDateKey) continue;

    hasAnyLog = true;
    if (entry.status === 'skipped') {
      skippedDays += 1;
      skippedDateSet.add(entry.dateKey);
    } else if (entry.status === 'done') {
      completedUnits += 1;
    } else if (entry.status === 'half') {
      completedUnits += 0.5;
    } else if (entry.status === 'missed') {
      missedDays += 1;
    }
  }

  if (!hasAnyLog) {
    return {
      dueDays: 0,
      completedDays: 0,
      skippedDays: 0,
      missedDays: 0,
      adherenceRate: null,
    };
  }

  let dueDays = 0;
  if (habit.frequencyType === 'weekly_target') {
    const weeklyGoal = Math.max(1, habit.weeklyTarget || 1);
    const weekNonSkippedCounts = new Map<string, number>();
    let cursor = startDateKey;
    while (cursor <= endDateKey) {
      if (!skippedDateSet.has(cursor)) {
        const weekStart = getWeekDateKeys(cursor, weekStartsOn)[0];
        weekNonSkippedCounts.set(weekStart, (weekNonSkippedCounts.get(weekStart) ?? 0) + 1);
      }
      cursor = addDays(cursor, 1);
    }
    for (const nonSkippedCount of weekNonSkippedCounts.values()) {
      dueDays += Math.min(weeklyGoal, nonSkippedCount);
    }
  } else if (habit.frequencyType === 'specific_days' && habit.targetDays.length > 0) {
    let cursor = startDateKey;
    while (cursor <= endDateKey) {
      if (!skippedDateSet.has(cursor) && habit.targetDays.includes(getDayOfWeek(cursor))) {
        dueDays += 1;
      }
      cursor = addDays(cursor, 1);
    }
  } else {
    let cursor = startDateKey;
    while (cursor <= endDateKey) {
      if (!skippedDateSet.has(cursor)) {
        dueDays += 1;
      }
      cursor = addDays(cursor, 1);
    }
  }

  const completedDays = Math.round(completedUnits * 10) / 10;
  const adherenceRate =
    dueDays > 0 ? Math.min(100, Math.round((completedUnits / dueDays) * 100)) : null;

  return {
    dueDays,
    completedDays,
    skippedDays,
    missedDays,
    adherenceRate,
  };
}

/**
 * Calculates current and best streak from explicitly logged entries only.
 * - `done` increments the streak.
 * - `half` and `skipped` preserve the streak without incrementing.
 * - `missed` resets the streak.
 * - Unlogged (blank) days are ignored so skipped logging never breaks a streak.
 */
export function calculateHabitStreak(
  habit: Habit,
  entries: HabitEntry[] | Map<string, HabitEntry>,
  todayKey: string = toLocalDateKey(),
  weekStartsOn: WeekStartDay = 6
): HabitStreakSummary {
  const entryMap = entries instanceof Map ? entries : buildEntryMap(entries);

  const habitEntries = Array.from(entryMap.values())
    .filter((e) => e.habitId === habit.id)
    .sort((a, b) => (a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0));

  if (habitEntries.length === 0) {
    return { currentStreak: 0, bestStreak: 0 };
  }

  if (habit.frequencyType === 'weekly_target') {
    const latestEntryKey = habitEntries[habitEntries.length - 1].dateKey;
    const anchorKey = latestEntryKey > todayKey ? latestEntryKey : todayKey;
    const currentWeekStart = getWeekDateKeys(anchorKey, weekStartsOn)[0];

    const loggedWeeks = new Map<string, { doneCount: number; hasLogged: boolean }>();
    for (const e of habitEntries) {
      const ws = getWeekDateKeys(e.dateKey, weekStartsOn)[0];
      const bucket = loggedWeeks.get(ws) ?? { doneCount: 0, hasLogged: false };
      if (e.status === 'done') {
        bucket.doneCount += 1;
        bucket.hasLogged = true;
      } else if (e.status === 'half') {
        bucket.doneCount += 0.5;
        bucket.hasLogged = true;
      } else if (e.status === 'missed') {
        bucket.hasLogged = true;
      }
      loggedWeeks.set(ws, bucket);
    }

    const sortedWeeks = Array.from(loggedWeeks.entries())
      .filter(([, b]) => b.hasLogged)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

    let bestStreak = 0;
    let running = 0;
    for (const [weekStart, info] of sortedWeeks) {
      const met = info.doneCount >= habit.weeklyTarget;
      if (met) {
        running += 1;
        if (running > bestStreak) bestStreak = running;
      } else if (weekStart !== currentWeekStart) {
        running = 0;
      }
    }

    let currentStreak = 0;
    for (let i = sortedWeeks.length - 1; i >= 0; i -= 1) {
      const [weekStart, info] = sortedWeeks[i];
      if (info.doneCount >= habit.weeklyTarget) {
        currentStreak += 1;
      } else if (weekStart === currentWeekStart) {
        continue;
      } else {
        break;
      }
    }

    return { currentStreak, bestStreak };
  }

  // Daily or Specific Days — evaluate strictly across logged entries
  let bestStreak = 0;
  let running = 0;
  for (const entry of habitEntries) {
    if (entry.status === 'done') {
      running += 1;
      if (running > bestStreak) bestStreak = running;
    } else if (entry.status === 'missed') {
      running = 0;
    }
    // `half` and `skipped` preserve the running streak without incrementing
  }

  let currentStreak = 0;
  for (let i = habitEntries.length - 1; i >= 0; i -= 1) {
    const entry = habitEntries[i];
    if (entry.status === 'done') {
      currentStreak += 1;
    } else if (entry.status === 'half' || entry.status === 'skipped') {
      continue;
    } else {
      break;
    }
  }

  return { currentStreak, bestStreak };
}

export function calculateMonthlyGoalsSummary(
  goals: MonthlyGoal[],
  monthKey: string
): MonthlyGoalsSummary {
  const scoped = goals.filter((goal) => goal.monthKey === monthKey);
  const total = scoped.length;
  const completed = scoped.filter((goal) => goal.completed).length;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : null;
  return { total, completed, percentage };
}

export function formatHabitFrequencyLabel(habit: Habit, locale: LocaleCode = 'ar'): string {
  if (locale === 'en') {
    if (habit.frequencyType === 'daily') return 'Daily';
    if (habit.frequencyType === 'weekly_target') {
      return habit.weeklyTarget === 1
        ? '1× per week'
        : `${habit.weeklyTarget}× per week`;
    }
    const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    if (habit.targetDays.length === 0) return 'Custom days';
    return habit.targetDays
      .slice()
      .sort((a, b) => a - b)
      .map((d) => dayNamesEn[d])
      .join(' · ');
  }
  if (habit.frequencyType === 'daily') {
    return 'يوميًا';
  }
  if (habit.frequencyType === 'weekly_target') {
    return `${habit.weeklyTarget} مرات أسبوعيًا`;
  }
  const dayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  if (habit.targetDays.length === 0) return 'أيام محددة';
  return habit.targetDays
    .slice()
    .sort((a, b) => a - b)
    .map((d) => dayNames[d])
    .join(' · ');
}

export function formatCompactHabitFrequencyLabel(
  habit: Habit,
  locale: LocaleCode = 'ar'
): string {
  if (locale === 'en') {
    if (habit.frequencyType === 'daily') return 'Daily';
    if (habit.frequencyType === 'weekly_target') return `${habit.weeklyTarget}×/wk`;
    if (habit.targetDays.length === 0) return 'Custom';
    if (habit.targetDays.length <= 2) return formatHabitFrequencyLabel(habit, 'en');
    return `${habit.targetDays.length} d/wk`;
  }
  if (habit.frequencyType === 'daily') {
    return 'يوميًا';
  }
  if (habit.frequencyType === 'weekly_target') {
    return `${habit.weeklyTarget}× أسبوعيًا`;
  }
  if (habit.targetDays.length === 0) return 'محددة';
  if (habit.targetDays.length <= 2) {
    return formatHabitFrequencyLabel(habit, 'ar');
  }
  return `${habit.targetDays.length} أيام/أسبوع`;
}
