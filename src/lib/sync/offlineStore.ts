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
    // Scrub any other UID keys left in localStorage so two accounts never share local cache on one device
    const userStorePrefix = `${PREFIX}user:`;
    const calendarPrefix = 'mindra:calendar_planner:';
    const tourPrefix = 'mindra_guide_seen_once:';
    const strayKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (k.startsWith(userStorePrefix)) {
        const rest = k.slice(userStorePrefix.length);
        const targetUid = rest.split(':')[0];
        if (targetUid && targetUid !== uid) {
          strayKeys.push(k);
        }
      } else if (k.startsWith(calendarPrefix)) {
        const rest = k.slice(calendarPrefix.length);
        const targetUid = rest.split(':')[0];
        if (targetUid && targetUid !== uid) {
          strayKeys.push(k);
        }
      } else if (k.startsWith(tourPrefix)) {
        const targetUid = k.slice(tourPrefix.length);
        if (targetUid && targetUid !== uid) {
          strayKeys.push(k);
        }
      }
    }
    for (const k of strayKeys) {
      window.localStorage.removeItem(k);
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

function deleteIndexedDbByName(idb: IDBFactory, dbName: string): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    const timer = setTimeout(done, 800);
    try {
      const req = idb.deleteDatabase(dbName);
      req.onsuccess = () => {
        clearTimeout(timer);
        done();
      };
      req.onerror = () => {
        clearTimeout(timer);
        done();
      };
      req.onblocked = () => {
        clearTimeout(timer);
        done();
      };
    } catch {
      clearTimeout(timer);
      done();
    }
  });
}

export async function clearMindraIndexedDbAndCaches(): Promise<void> {
  if (typeof globalThis === 'undefined') return;

  const idb = (globalThis as { indexedDB?: IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> } }).indexedDB;
  if (idb && typeof idb.databases === 'function') {
    try {
      const dbs = await idb.databases();
      const targetNames = dbs
        .map((d) => d.name)
        .filter(
          (name): name is string =>
            typeof name === 'string' &&
            (name.toLowerCase().includes('mindra') ||
              name.toLowerCase().includes('firestore') ||
              name.toLowerCase().includes('firebase'))
        );
      await Promise.all(targetNames.map((name) => deleteIndexedDbByName(idb, name)));
    } catch {
      // Ignore unsupported browser IndexedDB enumeration
    }
  }

  const cacheStorage = (globalThis as { caches?: CacheStorage }).caches;
  if (cacheStorage && typeof cacheStorage.keys === 'function') {
    try {
      const cacheKeys = await cacheStorage.keys();
      await Promise.all(
        cacheKeys
          .filter((key) => {
            const lower = key.toLowerCase();
            return lower.includes('mindra') || lower.includes('workbox');
          })
          .map((key) => cacheStorage.delete(key))
      );
    } catch {
      // Ignore CacheStorage restrictions
    }
  }
}
