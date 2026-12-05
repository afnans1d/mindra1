import { useMemo } from 'react';
import { useMindraData } from '../contexts/MindraDataContext';
import { toLocalDateKey } from '../lib/dateUtils';
import {
  buildEntryMap,
  calculateHabitAdherence,
  calculateHabitStreak,
  isHabitDueOnDate,
} from '../lib/habitSchedule';
import { useAuth } from './useAuth';

export function useHabits(dateKey: string = toLocalDateKey()) {
  const { profile } = useAuth();
  const data = useMindraData();
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;

  const entryMap = useMemo(() => buildEntryMap(data.entries), [data.entries]);

  const activeHabits = useMemo(
    () => data.habits.filter((h) => !h.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [data.habits]
  );

  const archivedHabits = useMemo(
    () => data.habits.filter((h) => h.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [data.habits]
  );

  const dueTodayHabits = useMemo(
    () => activeHabits.filter((h) => isHabitDueOnDate(h, dateKey)),
    [activeHabits, dateKey]
  );

  const todaySummary = useMemo(() => {
    let dueCount = 0;
    let doneUnits = 0;
    let doneCount = 0;
    for (const h of dueTodayHabits) {
      const st = entryMap.get(`${h.id}_${dateKey}`)?.status;
      if (st === 'skipped') continue;
      dueCount += 1;
      if (st === 'done') {
        doneUnits += 1;
        doneCount += 1;
      } else if (st === 'half') {
        doneUnits += 0.5;
      }
    }
    const remainingCount = Math.max(0, dueCount - doneCount);
    const rate = dueCount > 0 ? Math.round((doneUnits / dueCount) * 100) : null;
    return { dueCount, doneCount, remainingCount, rate };
  }, [dateKey, dueTodayHabits, entryMap]);

  return {
    ...data,
    entryMap,
    activeHabits,
    archivedHabits,
    dueTodayHabits,
    todaySummary,
    getHabitStreak: (habitId: string) => {
      const habit = data.habits.find((h) => h.id === habitId);
      if (!habit) return { currentStreak: 0, bestStreak: 0 };
      return calculateHabitStreak(habit, entryMap, dateKey, weekStartsOn);
    },
    getHabitAdherence: (habitId: string, startDateKey: string, endDateKey: string) => {
      const habit = data.habits.find((h) => h.id === habitId);
      if (!habit) {
        return { dueDays: 0, completedDays: 0, skippedDays: 0, missedDays: 0, adherenceRate: null };
      }
      return calculateHabitAdherence(habit, entryMap, startDateKey, endDateKey, dateKey, weekStartsOn);
    },
  };
}
