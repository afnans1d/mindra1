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
 * Computes habit adherence over [startDateKey, endDateKey] inclusive,
 * never penalizing unlogged future days (> todayKey), while always honoring
 * any days the user explicitly logs on any date within the range.
 */
export function calculateHabitAdherence(
  habit: Habit,
  entries: HabitEntry[] | Map<string, HabitEntry>,
  startDateKey: string,
  endDateKey: string,
  todayKey: string = toLocalDateKey(),
  weekStartsOn: WeekStartDay = 6
): HabitAdherenceSummary {
  const entryMap = entries instanceof Map ? entries : buildEntryMap(entries);
  const clampedPastEnd = endDateKey > todayKey ? todayKey : endDateKey;

  let latestLoggedInRange = '';
  for (const entry of entryMap.values()) {
    if (
      entry.habitId === habit.id &&
      entry.dateKey >= startDateKey &&
      entry.dateKey <= endDateKey &&
      entry.dateKey > latestLoggedInRange
    ) {
      latestLoggedInRange = entry.dateKey;
    }
  }

  const effectiveEnd =
    latestLoggedInRange > clampedPastEnd ? latestLoggedInRange : clampedPastEnd;

  if (effectiveEnd < startDateKey) {
    return { dueDays: 0, completedDays: 0, skippedDays: 0, missedDays: 0, adherenceRate: null };
  }

  if (habit.frequencyType === 'weekly_target') {
    const seenWeeks = new Set<string>();
    let dueUnits = 0;
    let completedUnits = 0;
    let skippedUnits = 0;

    let cursor = startDateKey;
    while (cursor <= effectiveEnd) {
      const weekKeys = getWeekDateKeys(cursor, weekStartsOn);
      const weekSignature = weekKeys[0];
      if (!seenWeeks.has(weekSignature)) {
        seenWeeks.add(weekSignature);
        const activeWeekDays = weekKeys.filter(
          (k) =>
            k <= effectiveEnd &&
            (k <= todayKey
              ? isHabitActiveOnDate(habit, k, entryMap)
              : entryMap.has(`${habit.id}_${k}`))
        );
        if (activeWeekDays.length > 0) {
          let weekDone = 0;
          let weekSkipped = 0;
          for (const k of activeWeekDays) {
            const entry = entryMap.get(`${habit.id}_${k}`);
            if (entry?.status === 'done') weekDone += 1;
            else if (entry?.status === 'half') weekDone += 0.5;
            else if (entry?.status === 'skipped') weekSkipped += 1;
          }
          const effectiveTarget = Math.min(habit.weeklyTarget, activeWeekDays.length);
          const cappedDone = Math.min(weekDone, effectiveTarget);
          dueUnits += effectiveTarget;
          completedUnits += cappedDone;
          skippedUnits += Math.min(weekSkipped, Math.max(0, effectiveTarget - cappedDone));
        }
      }
      cursor = addDays(cursor, 1);
    }

    const effectiveDue = Math.max(0, dueUnits - skippedUnits);
    const missedDays = Math.max(0, effectiveDue - completedUnits);
    const adherenceRate =
      effectiveDue > 0 ? Math.min(100, Math.round((completedUnits / effectiveDue) * 100)) : null;

    return {
      dueDays: effectiveDue,
      completedDays: completedUnits,
      skippedDays: skippedUnits,
      missedDays,
      adherenceRate,
    };
  }

  // Daily or Specific Days
  let dueDays = 0;
  let completedUnits = 0;
  let skippedDays = 0;
  let cursor = startDateKey;

  while (cursor <= effectiveEnd) {
    const entry = entryMap.get(`${habit.id}_${cursor}`);

    if (cursor <= todayKey) {
      const active = isHabitActiveOnDate(habit, cursor, entryMap);
      const scheduled = isHabitScheduledForMatrixCell(habit, cursor);
      if (active && scheduled) {
        if (entry?.status === 'skipped') {
          skippedDays += 1;
        } else {
          dueDays += 1;
          if (entry?.status === 'done') {
            completedUnits += 1;
          } else if (entry?.status === 'half') {
            completedUnits += 0.5;
          }
        }
      } else if (entry) {
        if (entry.status === 'skipped') {
          skippedDays += 1;
        } else {
          dueDays += 1;
          if (entry.status === 'done') completedUnits += 1;
          else if (entry.status === 'half') completedUnits += 0.5;
        }
      }
    } else if (entry) {
      // User explicitly logged a future day: count it without penalizing unlogged future days
      if (entry.status === 'skipped') {
        skippedDays += 1;
      } else {
        dueDays += 1;
        if (entry.status === 'done') {
          completedUnits += 1;
        } else if (entry.status === 'half') {
          completedUnits += 0.5;
        }
      }
    }
    cursor = addDays(cursor, 1);
  }

  const completedDays = Math.round(completedUnits * 10) / 10;
  const missedDays = Math.max(0, dueDays - Math.floor(completedUnits));
  const adherenceRate = dueDays > 0 ? Math.round((completedUnits / dueDays) * 100) : null;

  return {
    dueDays,
    completedDays,
    skippedDays,
    missedDays,
    adherenceRate,
  };
}

/**
 * Calculates current and best streak up to `max(todayKey, latestLoggedEntry)`.
 * - Non-scheduled days or unlogged future days do not break a streak.
 * - Today being not-yet-done does not break yesterday's active streak.
 */
export function calculateHabitStreak(
  habit: Habit,
  entries: HabitEntry[] | Map<string, HabitEntry>,
  todayKey: string = toLocalDateKey(),
  weekStartsOn: WeekStartDay = 6
): HabitStreakSummary {
  const entryMap = entries instanceof Map ? entries : buildEntryMap(entries);

  let latestAnyEntryKey = '';
  for (const e of entryMap.values()) {
    if (e.habitId === habit.id && e.dateKey > latestAnyEntryKey) {
      latestAnyEntryKey = e.dateKey;
    }
  }
  const anchorKey = latestAnyEntryKey > todayKey ? latestAnyEntryKey : todayKey;

  if (habit.frequencyType === 'weekly_target') {
    const currentWeekStart = getWeekDateKeys(anchorKey, weekStartsOn)[0];
    const startSearch =
      habit.createdAtKey && habit.createdAtKey < todayKey ? habit.createdAtKey : addDays(todayKey, -90);
    const firstWeekStart = getWeekDateKeys(startSearch, weekStartsOn)[0];

    let weekCursor = firstWeekStart;
    const weekResults: Array<{ weekStart: string; met: boolean; isCurrent: boolean }> = [];

    while (weekCursor <= currentWeekStart) {
      const weekKeys = getWeekDateKeys(weekCursor, weekStartsOn).filter((k) => k <= anchorKey);
      let doneCount = 0;
      for (const k of weekKeys) {
        const st = entryMap.get(`${habit.id}_${k}`)?.status;
        if (st === 'done') doneCount += 1;
        else if (st === 'half') doneCount += 0.5;
      }
      weekResults.push({
        weekStart: weekCursor,
        met: doneCount >= habit.weeklyTarget,
        isCurrent: weekCursor === currentWeekStart,
      });
      weekCursor = addDays(weekCursor, 7);
    }

    let bestStreak = 0;
    let running = 0;
    for (const item of weekResults) {
      if (item.met) {
        running += 1;
        if (running > bestStreak) bestStreak = running;
      } else if (!item.isCurrent) {
        running = 0;
      }
    }

    let currentStreak = 0;
    for (let i = weekResults.length - 1; i >= 0; i -= 1) {
      const item = weekResults[i];
      if (item.met) {
        currentStreak += 1;
      } else if (item.isCurrent) {
        continue;
      } else {
        break;
      }
    }

    return { currentStreak, bestStreak };
  }

  // Daily or Specific Days
  const earliestEntryKey = Array.from(entryMap.values())
    .filter((e) => e.habitId === habit.id && (e.status === 'done' || e.status === 'half'))
    .map((e) => e.dateKey)
    .sort()[0];

  let startKey = habit.createdAtKey || todayKey;
  if (earliestEntryKey && earliestEntryKey < startKey) {
    startKey = earliestEntryKey;
  }
  if (startKey > anchorKey) startKey = anchorKey;

  let bestStreak = 0;
  let running = 0;
  let cursor = startKey;

  while (cursor <= anchorKey) {
    const scheduled = isHabitScheduledForMatrixCell(habit, cursor);
    const entry = entryMap.get(`${habit.id}_${cursor}`);
    if (cursor > todayKey && !entry) {
      // Unlogged future day does not break streak
      cursor = addDays(cursor, 1);
      continue;
    }

    if (scheduled) {
      if (entry?.status === 'done') {
        running += 1;
        if (running > bestStreak) bestStreak = running;
      } else if (entry?.status === 'skipped' || entry?.status === 'half') {
        // skipped/half preserves existing streak without incrementing
      } else if (cursor !== todayKey) {
        running = 0;
      }
    } else if (entry?.status === 'done') {
      running += 1;
      if (running > bestStreak) bestStreak = running;
    }
    cursor = addDays(cursor, 1);
  }

  let currentStreak = 0;
  let backCursor = anchorKey;
  let guard = 0;
  while (backCursor >= startKey && guard < 730) {
    guard += 1;
    const scheduled = isHabitScheduledForMatrixCell(habit, backCursor);
    const entry = entryMap.get(`${habit.id}_${backCursor}`);

    if (entry?.status === 'done') {
      currentStreak += 1;
    } else if (
      entry?.status === 'skipped' ||
      entry?.status === 'half' ||
      !scheduled ||
      (backCursor > todayKey && !entry)
    ) {
      // Rest day, half, skipped, or unlogged future day: keep walking back
    } else if (backCursor === todayKey) {
      // Today not yet completed doesn't reset yesterday's streak
    } else {
      break;
    }
    backCursor = addDays(backCursor, -1);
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
