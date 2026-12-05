export type ThemeMode = 'light' | 'dark';
export type LocaleCode = 'ar' | 'en';
export type WeekStartDay = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday .. 6 = Saturday
export type ColorThemeId =
  | 'sky_mist'
  | 'dawn_rose'
  | 'twilight_lavender'
  | 'sunset_amber'
  | 'meadow_dew'
  | 'sunlit_citrus'
  | 'velvet_nectar';

export interface UserPreferences {
  theme: ThemeMode;
  locale: LocaleCode;
  weekStartsOn: WeekStartDay;
  colorTheme?: ColorThemeId;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  preferences: UserPreferences;
  createdAt?: string;
  updatedAt?: string;
}

export type SyncStateStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStatus {
  status: SyncStateStatus;
  pendingCount: number;
  lastSyncedAt: string | null;
  errorMessage: string | null;
}
