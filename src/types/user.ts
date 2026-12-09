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

export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type LicenseType = 'none' | 'lifetime';
export type LicenseStatus = 'inactive' | 'active' | 'revoked';
export type DeviceSlotId = 'slot_1' | 'slot_2';

export type AdminActionType =
  | 'approve'
  | 'reject'
  | 'suspend'
  | 'reactivate'
  | 'revoke_license'
  | 'remove_device'
  | 'reset_devices';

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
  accountStatus: AccountStatus;
  licenseType: LicenseType;
  licenseStatus: LicenseStatus;
  maxDevices: number;
  reviewedAt?: string | null;
  reviewedBy?: string;
  reviewNote?: string;
  isLegacyUnmigrated?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface DeviceSlot {
  userId: string;
  slotId: DeviceSlotId;
  deviceId: string;
  label: string;
  userAgentShort: string;
  createdAt?: string;
  lastSeenAt?: string;
}

export interface AdminUserRecord extends UserProfile {
  devices: DeviceSlot[];
}

export interface AdminReviewLog {
  id: string;
  targetUid: string;
  targetEmail: string;
  targetDisplayName: string;
  action: AdminActionType;
  previousAccountStatus: string;
  nextAccountStatus: string;
  previousLicenseStatus: string;
  nextLicenseStatus: string;
  note: string;
  actorUid: string;
  actorEmail: string;
  createdAt?: string;
}

export type SyncStateStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStatus {
  status: SyncStateStatus;
  pendingCount: number;
  lastSyncedAt: string | null;
  errorMessage: string | null;
}

export function isProfileApprovedAndLicensed(
  profile?: Pick<UserProfile, 'accountStatus' | 'licenseStatus' | 'licenseType'> | null
): boolean {
  if (!profile) return false;
  return (
    profile.accountStatus === 'approved' &&
    profile.licenseStatus === 'active' &&
    profile.licenseType === 'lifetime'
  );
}
