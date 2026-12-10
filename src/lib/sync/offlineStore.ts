import {
  clearAllCalendarPlannerStores,
  clearCalendarPlannerStore,
} from '../calendarPlannerStorage';

/**
 * UID-isolated local storage cache & pending draft/mutation store.
 * Guarantees strict isolation between accounts on the same browser.
 */

const PREFIX = 'mindra:v1:';
const ACTIVE_UID_KEY = `${PREFIX}active_uid`;

function userKey(uid: string, name: string): string {
  return `${PREFIX}user:${uid}:${name}`;
}

export function setActiveStorageUid(uid: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const prevUid = window.localStorage.getItem(ACTIVE_UID_KEY);
    if (prevUid && prevUid !== uid) {
      clearUserLocalStore(prevUid);
      clearCalendarPlannerStore(prevUid);
      clearTourSeenOnce(prevUid);
    }
    if (uid) {
      window.localStorage.setItem(ACTIVE_UID_KEY, uid);
    } else {
      window.localStorage.removeItem(ACTIVE_UID_KEY);
    }
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function clearUserLocalStore(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const prefix = `${PREFIX}user:${uid}:`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearAllUserStores(): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PREFIX)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
}

export function readUserStore<T>(uid: string, key: string, fallback: T): T {
  if (typeof window === 'undefined' || !uid) return fallback;
  try {
    const raw = window.localStorage.getItem(userKey(uid, key));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeUserStore<T>(uid: string, key: string, value: T): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(userKey(uid, key), JSON.stringify(value));
  } catch {
    // Ignore storage errors
  }
}

export function removeUserStoreKey(uid: string, key: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.removeItem(userKey(uid, key));
  } catch {
    // Ignore
  }
}

function permanentTourKey(uid: string): string {
  return `mindra_guide_seen_once:${uid}`;
}

export function hasSeenTourOnce(uid: string): boolean {
  if (typeof window === 'undefined' || !uid) return true;
  try {
    return window.localStorage.getItem(permanentTourKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function markTourSeenOnce(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(permanentTourKey(uid), '1');
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function clearTourSeenOnce(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.removeItem(permanentTourKey(uid));
  } catch {
    // Ignore
  }
}

export function clearAllTourSeenFlags(): void {
  if (typeof window === 'undefined') return;
  try {
    const prefix = 'mindra_guide_seen_once:';
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
}

export function clearAllMindraBrowserData(): void {
  clearAllUserStores();
  clearAllCalendarPlannerStores();
  clearAllTourSeenFlags();
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem('mindra:device_id:v1');
    const extraKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith('mindra:') || k.startsWith('mindra_'))) {
        extraKeys.push(k);
      }
    }
    for (const k of extraKeys) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
  try {
    window.sessionStorage?.clear();
  } catch {
    // Ignore
  }
}
