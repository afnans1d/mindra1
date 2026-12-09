import { serverTimestamp, type FieldValue } from 'firebase/firestore';
import { DEFAULT_COLOR_THEME, isValidColorThemeId } from '../lib/themePalettes';
import type { UserPreferences } from '../types/user';

function isRawPreferencesValid(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const prefs = raw as Record<string, unknown>;
  const allowedKeys = new Set(['theme', 'locale', 'weekStartsOn', 'colorTheme']);
  for (const key of Object.keys(prefs)) {
    if (!allowedKeys.has(key)) return false;
  }
  if (prefs.theme !== 'light' && prefs.theme !== 'dark') return false;
  if (prefs.locale !== 'ar' && prefs.locale !== 'en') return false;
  if (
    typeof prefs.weekStartsOn !== 'number' ||
    !Number.isInteger(prefs.weekStartsOn) ||
    prefs.weekStartsOn < 0 ||
    prefs.weekStartsOn > 6
  ) {
    return false;
  }
  if (
    'colorTheme' in prefs &&
    prefs.colorTheme !== undefined &&
    !isValidColorThemeId(String(prefs.colorTheme))
  ) {
    return false;
  }
  return true;
}

export function sanitizeLegacyPreferences(raw: unknown): UserPreferences {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawColor = typeof p.colorTheme === 'string' ? p.colorTheme : undefined;
  return {
    theme: p.theme === 'dark' ? 'dark' : 'light',
    locale: p.locale === 'en' ? 'en' : 'ar',
    weekStartsOn:
      typeof p.weekStartsOn === 'number' &&
      Number.isInteger(p.weekStartsOn) &&
      p.weekStartsOn >= 0 &&
      p.weekStartsOn <= 6
        ? (p.weekStartsOn as UserPreferences['weekStartsOn'])
        : 6,
    colorTheme:
      rawColor === 'twilight_lavender'
        ? 'velvet_nectar'
        : isValidColorThemeId(rawColor)
          ? (rawColor as UserPreferences['colorTheme'])
          : DEFAULT_COLOR_THEME,
  };
}

function isFirestoreTimestampLike(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  return typeof (val as { toDate?: unknown }).toDate === 'function' || 'seconds' in val;
}

/**
 * Computes a minimal, strictly non-destructive patch ONLY for structural user fields
 * that are genuinely missing or structurally invalid on legacy /users/{uid} documents.
 * Existing valid fields (displayName, email, photoURL, preferences, createdAt, uid)
 * are never overwritten.
 */
export function buildMissingLegacyUserFieldsPatch(params: {
  uid: string;
  rawData: Record<string, unknown>;
  fallbackDisplayName?: string;
  fallbackEmail?: string;
  fallbackPhotoURL?: string;
  createdAtValue?: unknown;
}): Record<string, unknown> {
  const {
    uid,
    rawData,
    fallbackDisplayName = '',
    fallbackEmail = '',
    fallbackPhotoURL = '',
    createdAtValue,
  } = params;

  const patch: Record<string, unknown> = {};

  if (typeof rawData.uid !== 'string' || rawData.uid !== uid) {
    patch.uid = uid;
  }
  if (typeof rawData.displayName !== 'string') {
    patch.displayName = fallbackDisplayName.slice(0, 80);
  }
  if (typeof rawData.email !== 'string') {
    patch.email = fallbackEmail.slice(0, 254);
  }
  if (typeof rawData.photoURL !== 'string') {
    patch.photoURL = fallbackPhotoURL.slice(0, 1000);
  }
  if (!isRawPreferencesValid(rawData.preferences)) {
    patch.preferences = sanitizeLegacyPreferences(rawData.preferences);
  }
  if (!isFirestoreTimestampLike(rawData.createdAt)) {
    patch.createdAt =
      createdAtValue ??
      (isFirestoreTimestampLike(rawData.updatedAt) ? rawData.updatedAt : (serverTimestamp() as FieldValue));
  }

  return patch;
}
