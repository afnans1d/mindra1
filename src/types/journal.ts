export type MoodType = '' | 'calm' | 'grateful' | 'optimistic' | 'tired' | 'fluctuating';
export type EnergyLevel = '' | 'high' | 'medium' | 'low';
export type StressLevel = '' | 'high' | 'medium' | 'low';

export interface JournalNote {
  id: string;
  userId: string;
  title: string;
  content: string;
  dateKey: string; // Local YYYY-MM-DD
  createdAt?: string;
  updatedAt?: string;
}

export interface GratitudeItem {
  id: string;
  text: string;
  createdAt: string;
}

export interface MomentItem {
  id: string;
  text: string;
  timeLabel: string; // HH:mm
  createdAt: string;
}

export interface DailyMetric {
  id: string; // YYYY-MM-DD
  userId: string;
  dateKey: string;
  mood: MoodType;
  energyLevel?: EnergyLevel;
  stressLevel?: StressLevel;
  gratitudeItems: GratitudeItem[];
  moments: MomentItem[];
  createdAt?: string;
  updatedAt?: string;
}
