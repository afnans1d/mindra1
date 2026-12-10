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
export type DeviceSlotId = string;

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

export type SyncStateStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStatus {
  status: SyncStateStatus;
  pendingCount: number;
  lastSyncedAt: string | null;
  errorMessage: string | null;
}

const DIRECT_OWNER_EMAIL = 'afnanva59@gmail.com';

export function hasDirectPrimaryOwnerAccess(
  identity?: { email?: string | null; emailVerified?: boolean } | null
): boolean {
  if (!identity || identity.emailVerified !== true || typeof identity.email !== 'string') {
    return false;
  }
  return identity.email.trim().toLowerCase() === DIRECT_OWNER_EMAIL;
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

export function hasFullAppAccess(
  identity?: { email?: string | null; emailVerified?: boolean } | null,
  profile?: Pick<UserProfile, 'accountStatus' | 'licenseStatus' | 'licenseType'> | null
): boolean {
  return hasDirectPrimaryOwnerAccess(identity) || isProfileApprovedAndLicensed(profile);
}
