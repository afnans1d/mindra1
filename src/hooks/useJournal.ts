import { useMemo } from 'react';
import { useMindraData } from '../contexts/MindraDataContext';

export function useJournal(dateKey: string) {
  const data = useMindraData();

  const metricForDate = useMemo(
    () =>
      data.dailyMetrics.find((m) => m.dateKey === dateKey) ?? {
        id: dateKey,
        userId: '',
        dateKey,
        mood: '' as const,
        energyLevel: '' as const,
        stressLevel: '' as const,
        gratitudeItems: [],
        moments: [],
      },
    [data.dailyMetrics, dateKey]
  );

  return {
    loading: data.loading,
    notes: data.notes,
    dailyMetrics: data.dailyMetrics,
    metricForDate,
    addNote: data.addNote,
    editNote: data.editNote,
    removeNote: data.removeNote,
    saveDailyReflection: data.saveDailyReflection,
  };
}
