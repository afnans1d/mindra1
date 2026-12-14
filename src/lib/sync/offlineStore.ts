import {
  AccountDeletionStageError,
  isAccountDeletionStateStorageKey,
} from '../accountDeletionState';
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
      if (
        k &&
        (k.startsWith('mindra:') || k.startsWith('mindra_')) &&
        !isAccountDeletionStateStorageKey(k)
      ) {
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

export interface IndexedDbDeleteAttempt {
  name: string;
  status: 'deleted' | 'error' | 'blocked' | 'timeout';
  reason?: string;
}

export interface LocalCleanupVerificationResult {
  ok: boolean;
  deletedDatabases: string[];
  failedDatabases: IndexedDbDeleteAttempt[];
  remainingDatabases: string[];
  deletedCaches: string[];
  failedCaches: string[];
  remainingLocalKeys: string[];
  sessionStorageCleared: boolean;
}

function isTargetAppDatabaseName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes('mindra') ||
    lower.includes('firestore') ||
    lower.includes('firebase') ||
    lower.includes('workbox')
  );
}

function isTargetAppCacheName(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.includes('mindra') || lower.includes('workbox');
}

function isTargetAppLocalKey(key: string): boolean {
  return key.startsWith('mindra:') || key.startsWith('mindra_');
}

export function deleteIndexedDbByNameVerified(
  idb: IDBFactory,
  dbName: string,
  options?: { timeoutMs?: number; blockedGraceMs?: number }
): Promise<IndexedDbDeleteAttempt> {
  const timeoutMs = options?.timeoutMs ?? 2500;
  const blockedGraceMs = options?.blockedGraceMs ?? 250;

  return new Promise((resolve) => {
    let settled = false;
    let blockedTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (result: IndexedDbDeleteAttempt) => {
      if (settled) return;
      settled = true;
      clearTimeout(mainTimer);
      if (blockedTimer !== undefined) clearTimeout(blockedTimer);
      resolve(result);
    };

    const mainTimer = setTimeout(() => {
      finish({
        name: dbName,
        status: 'timeout',
        reason: `انتهت مهلة انتظار حذف قاعدة البيانات (${dbName}) دون تأكيد.`,
      });
    }, timeoutMs);

    try {
      const req = idb.deleteDatabase(dbName);
      req.onsuccess = () => {
        finish({ name: dbName, status: 'deleted' });
      };
      req.onerror = () => {
        const errObj = (req as { error?: { message?: string; name?: string } }).error;
        finish({
          name: dbName,
          status: 'error',
          reason: errObj?.message || errObj?.name || 'IndexedDB deleteDatabase failed',
        });
      };
      req.onblocked = () => {
        if (blockedGraceMs <= 0) {
          finish({
            name: dbName,
            status: 'blocked',
            reason: `قاعدة البيانات (${dbName}) محجوزة حاليًا (onblocked). أغلق أي تبويب آخر للتطبيق ثم أعد المحاولة.`,
          });
          return;
        }
        blockedTimer = setTimeout(() => {
          finish({
            name: dbName,
            status: 'blocked',
            reason: `قاعدة البيانات (${dbName}) محجوزة حاليًا (onblocked). أغلق أي تبويب آخر للتطبيق ثم أعد المحاولة.`,
          });
        }, blockedGraceMs);
      };
    } catch (err) {
      finish({
        name: dbName,
        status: 'error',
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

const KNOWN_FALLBACK_IDB_NAMES = [
  'firebaseLocalStorageDb',
  'firebase-heartbeat-database',
  'firebase-installations-database',
];

export async function clearMindraIndexedDbAndCaches(options?: {
  timeoutMs?: number;
  blockedGraceMs?: number;
  terminateConnections?: () => Promise<void>;
}): Promise<Omit<LocalCleanupVerificationResult, 'remainingLocalKeys' | 'sessionStorageCleared'>> {
  const result = {
    ok: true,
    deletedDatabases: [] as string[],
    failedDatabases: [] as IndexedDbDeleteAttempt[],
    remainingDatabases: [] as string[],
    deletedCaches: [] as string[],
    failedCaches: [] as string[],
  };

  if (typeof globalThis === 'undefined') {
    return result;
  }

  if (options?.terminateConnections) {
    await options.terminateConnections().catch(() => {
      // Proceed to delete attempt; any active lock will be detected by onblocked/post-verification
    });
  }

  const idb = (
    globalThis as {
      indexedDB?: IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> };
    }
  ).indexedDB;

  if (idb && typeof idb.deleteDatabase === 'function') {
    let targetNames: string[] = [];
    let canEnumerate = false;

    if (typeof idb.databases === 'function') {
      canEnumerate = true;
      try {
        const dbs = await idb.databases();
        targetNames = Array.from(
          new Set(
            dbs
              .map((d) => d.name)
              .filter(
                (name): name is string => typeof name === 'string' && isTargetAppDatabaseName(name)
              )
          )
        );
      } catch (err) {
        result.ok = false;
        result.failedDatabases.push({
          name: 'indexedDB.databases()',
          status: 'error',
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      targetNames = [...KNOWN_FALLBACK_IDB_NAMES];
    }

    if (targetNames.length > 0) {
      const attempts = await Promise.all(
        targetNames.map((name) =>
          deleteIndexedDbByNameVerified(idb, name, {
            timeoutMs: options?.timeoutMs,
            blockedGraceMs: options?.blockedGraceMs,
          })
        )
      );
      for (const attempt of attempts) {
        if (attempt.status === 'deleted') {
          result.deletedDatabases.push(attempt.name);
        } else {
          result.ok = false;
          result.failedDatabases.push(attempt);
        }
      }
    }

    if (canEnumerate && typeof idb.databases === 'function') {
      try {
        const afterDbs = await idb.databases();
        const remaining = afterDbs
          .map((d) => d.name)
          .filter(
            (name): name is string => typeof name === 'string' && isTargetAppDatabaseName(name)
          );
        if (remaining.length > 0) {
          result.ok = false;
          result.remainingDatabases = Array.from(new Set(remaining));
        }
      } catch (err) {
        result.ok = false;
        result.failedDatabases.push({
          name: 'indexedDB.databases(verify)',
          status: 'error',
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const cacheStorage = (globalThis as { caches?: CacheStorage }).caches;
  if (cacheStorage && typeof cacheStorage.keys === 'function') {
    try {
      const cacheKeys = await cacheStorage.keys();
      const targetCaches = cacheKeys.filter(isTargetAppCacheName);
      for (const key of targetCaches) {
        const deleted = await cacheStorage.delete(key);
        if (deleted) {
          result.deletedCaches.push(key);
        } else {
          result.ok = false;
          result.failedCaches.push(key);
        }
      }
      const afterKeys = await cacheStorage.keys();
      const remainingCaches = afterKeys.filter(isTargetAppCacheName);
      for (const rem of remainingCaches) {
        if (!result.failedCaches.includes(rem)) {
          result.ok = false;
          result.failedCaches.push(rem);
        }
      }
    } catch (err) {
      result.ok = false;
      result.failedCaches.push(err instanceof Error ? err.message : 'cacheStorage');
    }
  }

  return result;
}

export async function clearAndVerifyAllLocalBrowserData(options?: {
  preserveKey?: string;
  timeoutMs?: number;
  blockedGraceMs?: number;
  terminateConnections?: () => Promise<void>;
}): Promise<LocalCleanupVerificationResult> {
  const idbAndCache = await clearMindraIndexedDbAndCaches({
    timeoutMs: options?.timeoutMs,
    blockedGraceMs: options?.blockedGraceMs,
    terminateConnections: options?.terminateConnections,
  });

  if (typeof window !== 'undefined') {
    const keysToRemove: string[] = [];
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (
          k &&
          isTargetAppLocalKey(k) &&
          k !== options?.preserveKey &&
          !isAccountDeletionStateStorageKey(k)
        ) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // Checked below via remainingLocalKeys
    }
    try {
      window.sessionStorage?.clear();
    } catch {
      // Checked below via sessionStorageCleared
    }
  }

  const remainingLocalKeys: string[] = [];
  let sessionStorageCleared = true;
  if (typeof window !== 'undefined') {
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (
          k &&
          isTargetAppLocalKey(k) &&
          k !== options?.preserveKey &&
          !isAccountDeletionStateStorageKey(k)
        ) {
          remainingLocalKeys.push(k);
        }
      }
    } catch {
      remainingLocalKeys.push('localStorage_unreadable');
    }
    try {
      if (window.sessionStorage && typeof window.sessionStorage.length === 'number') {
        sessionStorageCleared = window.sessionStorage.length === 0;
      }
    } catch {
      sessionStorageCleared = false;
    }
  }

  const ok = idbAndCache.ok && remainingLocalKeys.length === 0 && sessionStorageCleared;
  const fullResult: LocalCleanupVerificationResult = {
    ...idbAndCache,
    remainingLocalKeys,
    sessionStorageCleared,
    ok,
  };

  if (!fullResult.ok) {
    const reasons: string[] = [];
    if (fullResult.failedDatabases.length > 0) {
      reasons.push(
        `IndexedDB: ${fullResult.failedDatabases
          .map((d) => `${d.name} (${d.status}${d.reason ? `: ${d.reason}` : ''})`)
          .join(', ')}`
      );
    }
    if (fullResult.remainingDatabases.length > 0) {
      reasons.push(`قواعد متبقية: ${fullResult.remainingDatabases.join(', ')}`);
    }
    if (fullResult.failedCaches.length > 0) {
      reasons.push(`CacheStorage: ${fullResult.failedCaches.join(', ')}`);
    }
    if (fullResult.remainingLocalKeys.length > 0) {
      reasons.push(`LocalStorage: ${fullResult.remainingLocalKeys.join(', ')}`);
    }
    if (!fullResult.sessionStorageCleared) {
      reasons.push('SessionStorage لم يفرغ بالكامل');
    }

    throw new AccountDeletionStageError(
      'localCleanup',
      fullResult.failedDatabases.some((d) => d.status === 'blocked')
        ? 'indexeddb/blocked'
        : 'local-cleanup/incomplete',
      reasons.join(' | ')
    );
  }

  return fullResult;
}
