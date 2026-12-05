export type HabitType = 'positive' | 'negative';

export type HabitColor =
  | 'lavender'
  | 'mistyBlue'
  | 'sage'
  | 'amber'
  | 'honey'
  | 'peach'
  | 'coral'
  | 'rose';

export type HabitFrequencyType = 'daily' | 'specific_days' | 'weekly_target';

export type HabitEntryStatus = 'done' | 'half' | 'missed' | 'skipped';

export interface Habit {
  id: string;
  userId: string;
  title: string;
  description: string;
  type: HabitType;
  color: HabitColor;
  frequencyType: HabitFrequencyType;
  targetDays: number[]; // 0 (Sunday) .. 6 (Saturday)
  weeklyTarget: number; // 1 .. 7
  isMain: boolean;
  archived: boolean;
  sortOrder: number;
  createdAtKey: string; // Local YYYY-MM-DD derived from createdAt
  createdAt?: string;
  updatedAt?: string;
}

export interface HabitFormValues {
  title: string;
  description: string;
  type: HabitType;
  color: HabitColor;
  frequencyType: HabitFrequencyType;
  targetDays: number[];
  weeklyTarget: number;
  isMain: boolean;
}

export interface HabitEntry {
  id: string; // `${habitId}_${dateKey}`
  userId: string;
  habitId: string;
  dateKey: string; // Local YYYY-MM-DD
  status: HabitEntryStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface HabitAdherenceSummary {
  dueDays: number;
  completedDays: number;
  skippedDays: number;
  missedDays: number;
  adherenceRate: number | null; // null when dueDays === 0
}

export interface HabitStreakSummary {
  currentStreak: number;
  bestStreak: number;
}
