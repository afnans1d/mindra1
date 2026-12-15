import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  clearCalendarPlannerStore,
  loadCalendarPlannerStore,
  saveCalendarPlannerStore,
  type CalendarPlannerStore,
} from '../lib/calendarPlannerStorage';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { HERO_BANNER_STORE_KEY, type StoredHeroBanner } from '../lib/headerMedia';
import { readUserStore, removeUserStoreKey, writeUserStore } from '../lib/sync/offlineStore';
import {
  createInitialSyncStatus,
  enqueueMutation,
  getPendingMutations,
  removeMutation,
} from '../lib/sync/syncEngine';
import {
  fetchCalendarPlannerCloud,
  fetchHeroBannerCloud,
  saveCalendarPlannerCloud,
  saveHeroBannerCloud,
  subscribeCalendarPlannerCloud,
  subscribeHeroBannerCloud,
} from '../services/appStateService';
import {
  createMonthlyGoal,
  deleteMonthlyGoal,
  fetchAllMonthlyGoals,
  subscribeMonthlyGoals,
  updateMonthlyGoal,
} from '../services/goalsService';
import {
  createHabit,
  deleteHabitWithEntries,
  fetchAllHabitEntries,
  fetchHabits,
  removeHabitEntry,
  reorderHabits,
  subscribeHabitEntries,
  subscribeHabits,
  toggleHabitArchive,
  toggleHabitMain,
  updateHabit,
  updateHabitColor,
  upsertHabitEntry,
} from '../services/habitService';
import {
  createNote,
  deleteNote,
  fetchDailyMetrics,
  fetchNotes,
  saveDailyMetric,
  subscribeDailyMetrics,
  subscribeNotes,
  updateNote,
} from '../services/journalService';
import type { MonthlyGoal } from '../types/goals';
import type {
  Habit,
  HabitColor,
  HabitEntry,
  HabitEntryStatus,
  HabitFormValues,
} from '../types/habit';
import type {
  DailyMetric,
  EnergyLevel,
  GratitudeItem,
  JournalNote,
  MomentItem,
  MoodType,
  StressLevel,
} from '../types/journal';
import type { SyncStatus } from '../types/user';
import { useAuthContext } from './AuthContext';

const EMPTY_CALENDAR_STORE: CalendarPlannerStore = {
  mode: 'both',
  days: {},
  months: {},
};

interface MindraDataContextValue {
  loading: boolean;
  error: string | null;
  syncStatus: SyncStatus;
  habits: Habit[];
  entries: HabitEntry[];
  notes: JournalNote[];
  dailyMetrics: DailyMetric[];
  monthlyGoals: MonthlyGoal[];
  heroBanner: StoredHeroBanner;
  calendarPlanner: CalendarPlannerStore;
  reloadAll: () => Promise<void>;
  flushPendingQueue: () => Promise<void>;
  updateHeroBanner: (next: StoredHeroBanner) => void;
  updateCalendarPlanner: (
    updater: (prev: CalendarPlannerStore) => CalendarPlannerStore
  ) => void;
  addHabit: (values: HabitFormValues) => Promise<void>;
  editHabit: (habitId: string, values: HabitFormValues) => Promise<void>;
  setHabitArchived: (habitId: string, archived: boolean) => Promise<void>;
  setHabitMain: (habitId: string, isMain: boolean) => Promise<void>;
  setHabitColor: (habitId: string, color: HabitColor) => Promise<void>;
  moveHabitOrder: (habitId: string, direction: 'up' | 'down') => Promise<void>;
  removeHabit: (habitId: string) => Promise<void>;
  toggleEntryStatus: (
    habitId: string,
    dateKey: string,
    nextStatus?: HabitEntryStatus
  ) => Promise<void>;
  addNote: (payload: { title: string; content: string; dateKey: string }) => Promise<JournalNote>;
  editNote: (
    noteId: string,
    payload: { title: string; content: string; dateKey: string }
  ) => Promise<void>;
  removeNote: (noteId: string) => Promise<void>;
  saveDailyReflection: (
    dateKey: string,
    payload: {
      mood: MoodType;
      energyLevel?: EnergyLevel;
      stressLevel?: StressLevel;
      gratitudeItems: GratitudeItem[];
      moments: MomentItem[];
    }
  ) => Promise<void>;
  addGoal: (monthKey: string, title: string) => Promise<void>;
  editGoal: (goalId: string, updates: { title?: string; completed?: boolean }) => Promise<void>;
  removeGoal: (goalId: string) => Promise<void>;
}

const MindraDataContext = createContext<MindraDataContextValue | null>(null);

function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    code.includes('permission-denied') || msg.includes('missing or insufficient permissions')
  );
}

function mergeEntriesWithPending(uid: string, cloudEntries: HabitEntry[]): HabitEntry[] {
  const pending = getPendingMutations(uid).filter(
    (m) => m.kind === 'habit_entry_set' || m.kind === 'habit_entry_delete'
  );
  if (pending.length === 0) return cloudEntries;
  const map = new Map<string, HabitEntry>(cloudEntries.map((e) => [e.id, e]));
  for (const item of pending) {
    if (item.kind === 'habit_entry_delete') {
      const { habitId, dateKey } = item.payload as { habitId: string; dateKey: string };
      map.delete(`${habitId}_${dateKey}`);
    } else if (item.kind === 'habit_entry_set') {
      const { habitId, dateKey, status } = item.payload as {
        habitId: string;
        dateKey: string;
        status: HabitEntryStatus;
      };
      const entryId = `${habitId}_${dateKey}`;
      map.set(entryId, {
        id: entryId,
        userId: uid,
        habitId,
        dateKey,
        status,
        updatedAt: new Date(item.clientUpdatedAt).toISOString(),
      });
    }
  }
  return Array.from(map.values());
}

function mergeMetricsWithPending(uid: string, cloudMetrics: DailyMetric[]): DailyMetric[] {
  const pending = getPendingMutations(uid).filter((m) => m.kind === 'daily_metric_upsert');
  if (pending.length === 0) return cloudMetrics;
  const map = new Map<string, DailyMetric>(cloudMetrics.map((m) => [m.dateKey, m]));
  for (const item of pending) {
    const p = item.payload as {
      dateKey: string;
      mood: MoodType;
      energyLevel?: EnergyLevel;
      stressLevel?: StressLevel;
      gratitudeItems: GratitudeItem[];
      moments: MomentItem[];
    };
    const existing = map.get(p.dateKey);
    map.set(p.dateKey, {
      id: p.dateKey,
      userId: uid,
      dateKey: p.dateKey,
      mood: p.mood,
      energyLevel: p.energyLevel ?? '',
      stressLevel: p.stressLevel ?? '',
      gratitudeItems: p.gratitudeItems,
      moments: p.moments,
      createdAt: existing?.createdAt ?? new Date(item.clientUpdatedAt).toISOString(),
      updatedAt: new Date(item.clientUpdatedAt).toISOString(),
    });
  }
  return Array.from(map.values());
}

export type CloudAppStateResolution = 'apply' | 'reset_to_default' | 'ignore';

export function resolveCloudAppStateSnapshot(params: {
  exists: boolean;
  fromCache: boolean;
  hasPendingWrites: boolean;
  hasPendingMutation: boolean;
  inFlightSaveCount: number;
}): CloudAppStateResolution {
  if (params.hasPendingMutation || params.inFlightSaveCount > 0 || params.hasPendingWrites) {
    return 'ignore';
  }
  if (!params.exists) {
    return params.fromCache ? 'ignore' : 'reset_to_default';
  }
  return 'apply';
}

export const MindraDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, needsEmailVerification, canAccessAppData, refreshSession } = useAuthContext();
  const uid = user && !needsEmailVerification && canAccessAppData ? user.uid : null;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [entries, setEntries] = useState<HabitEntry[]>([]);
  const [notes, setNotes] = useState<JournalNote[]>([]);
  const [dailyMetrics, setDailyMetrics] = useState<DailyMetric[]>([]);
  const [monthlyGoals, setMonthlyGoals] = useState<MonthlyGoal[]>([]);
  const [heroBanner, setHeroBanner] = useState<StoredHeroBanner>({ mode: 'default' });
  const [calendarPlanner, setCalendarPlanner] =
    useState<CalendarPlannerStore>(EMPTY_CALENDAR_STORE);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => createInitialSyncStatus(null));

  const activeUidRef = useRef<string | null>(null);
  activeUidRef.current = uid;
  const inFlightFlushRef = useRef<Promise<void> | null>(null);
  const inFlightBannerSavesRef = useRef<number>(0);
  const inFlightCalendarSavesRef = useRef<number>(0);
  const localCalendarUpdatedAtRef = useRef<number>(0);
  const calendarSyncTimerRef = useRef<number | null>(null);
  const calendarLatestRef = useRef<CalendarPlannerStore>(EMPTY_CALENDAR_STORE);
  const permissionRefreshUidRef = useRef<string | null>(null);

  const triggerPermissionRefreshOnce = useCallback(
    (targetUid: string) => {
      if (!targetUid || permissionRefreshUidRef.current === targetUid) return;
      permissionRefreshUidRef.current = targetUid;
      void refreshSession();
    },
    [refreshSession]
  );

  // Persist UID-scoped snapshots for instant non-empty reload while Firestore refreshes
  const persistSnapshot = useCallback(
    (
      targetUid: string,
      patch: Partial<{
        habits: Habit[];
        entries: HabitEntry[];
        notes: JournalNote[];
        dailyMetrics: DailyMetric[];
        monthlyGoals: MonthlyGoal[];
        heroBanner: StoredHeroBanner;
        calendarPlanner: CalendarPlannerStore;
      }>
    ) => {
      if (!targetUid || activeUidRef.current !== targetUid) return;
      if (patch.habits) writeUserStore(targetUid, 'cache_habits', patch.habits);
      if (patch.entries) writeUserStore(targetUid, 'cache_entries', patch.entries);
      if (patch.notes) writeUserStore(targetUid, 'cache_notes', patch.notes);
      if (patch.dailyMetrics) writeUserStore(targetUid, 'cache_metrics', patch.dailyMetrics);
      if (patch.monthlyGoals) writeUserStore(targetUid, 'cache_goals', patch.monthlyGoals);
      if (patch.heroBanner) writeUserStore(targetUid, HERO_BANNER_STORE_KEY, patch.heroBanner);
      if (patch.calendarPlanner) saveCalendarPlannerStore(targetUid, patch.calendarPlanner);
    },
    []
  );

  const flushPendingQueue = useCallback(async () => {
    if (!uid) return;
    if (inFlightFlushRef.current) {
      return inFlightFlushRef.current;
    }

    const run = (async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus((prev) => ({
          ...prev,
          status: 'offline',
          pendingCount: getPendingMutations(uid).length,
        }));
        return;
      }

      const queue = getPendingMutations(uid);
      if (queue.length === 0) {
        setSyncStatus((prev) => ({
          ...prev,
          status: 'synced',
          pendingCount: 0,
          errorMessage: null,
        }));
        return;
      }

      setSyncStatus((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));

      for (const item of queue) {
        if (activeUidRef.current !== uid) return;
        try {
          if (item.kind === 'habit_entry_set') {
            const { habitId, dateKey, status, alreadyExists } = item.payload as {
              habitId: string;
              dateKey: string;
              status: HabitEntryStatus;
              alreadyExists: boolean;
            };
            await upsertHabitEntry(uid, habitId, dateKey, status, alreadyExists);
          } else if (item.kind === 'habit_entry_delete') {
            const { habitId, dateKey } = item.payload as { habitId: string; dateKey: string };
            await removeHabitEntry(uid, habitId, dateKey);
          } else if (item.kind === 'daily_metric_upsert') {
            const {
              dateKey,
              mood,
              energyLevel,
              stressLevel,
              gratitudeItems,
              moments,
              alreadyExists,
            } = item.payload as {
              dateKey: string;
              mood: MoodType;
              energyLevel?: EnergyLevel;
              stressLevel?: StressLevel;
              gratitudeItems: GratitudeItem[];
              moments: MomentItem[];
              alreadyExists: boolean;
            };
            await saveDailyMetric(
              uid,
              dateKey,
              { mood, energyLevel, stressLevel, gratitudeItems, moments },
              alreadyExists
            );
          } else if (item.kind === 'hero_banner_set') {
            const banner = item.payload as unknown as StoredHeroBanner;
            await saveHeroBannerCloud(uid, banner, item.clientUpdatedAt);
          } else if (item.kind === 'calendar_planner_set') {
            const store = item.payload as unknown as CalendarPlannerStore;
            await saveCalendarPlannerCloud(uid, store, item.clientUpdatedAt);
          }

          const remaining = removeMutation(uid, item.id);
          setSyncStatus((prev) => ({
            ...prev,
            pendingCount: remaining.length,
          }));
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            setSyncStatus((prev) => ({
              ...prev,
              status: 'error',
              errorMessage: toArabicErrorMessage(err),
            }));
            triggerPermissionRefreshOnce(uid);
            return;
          }
          setSyncStatus((prev) => ({
            ...prev,
            status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
            errorMessage: toArabicErrorMessage(err),
          }));
          return;
        }
      }

      setSyncStatus({
        status: 'synced',
        pendingCount: 0,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      });
    })();

    inFlightFlushRef.current = run;
    try {
      await run;
    } finally {
      if (inFlightFlushRef.current === run) {
        inFlightFlushRef.current = null;
      }
    }
  }, [triggerPermissionRefreshOnce, uid]);

  const reloadAll = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    setError(null);
    setSyncStatus((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));

    try {
      await flushPendingQueue();
      const [h, e, n, m, g, cloudBanner, cloudCalendar] = await Promise.all([
        fetchHabits(uid),
        fetchAllHabitEntries(uid),
        fetchNotes(uid),
        fetchDailyMetrics(uid),
        fetchAllMonthlyGoals(uid),
        fetchHeroBannerCloud(uid),
        fetchCalendarPlannerCloud(uid),
      ]);

      if (activeUidRef.current !== uid) return;

      const mergedEntries = mergeEntriesWithPending(uid, e);
      const mergedMetrics = mergeMetricsWithPending(uid, m);

      setHabits(h);
      setEntries(mergedEntries);
      setNotes(n);
      setDailyMetrics(mergedMetrics);
      setMonthlyGoals(g);
      persistSnapshot(uid, {
        habits: h,
        entries: mergedEntries,
        notes: n,
        dailyMetrics: mergedMetrics,
        monthlyGoals: g,
      });

      const pendingList = getPendingMutations(uid);
      const hasPendingBanner = pendingList.some((m) => m.kind === 'hero_banner_set');
      const hasPendingCalendar = pendingList.some((m) => m.kind === 'calendar_planner_set');

      if (cloudBanner.exists) {
        setHeroBanner(cloudBanner.banner);
        persistSnapshot(uid, { heroBanner: cloudBanner.banner });
      } else if (!hasPendingBanner && inFlightBannerSavesRef.current === 0) {
        const defaultBanner: StoredHeroBanner = { mode: 'default' };
        setHeroBanner(defaultBanner);
        removeUserStoreKey(uid, HERO_BANNER_STORE_KEY);
      }

      if (cloudCalendar.exists) {
        calendarLatestRef.current = cloudCalendar.store;
        setCalendarPlanner(cloudCalendar.store);
        persistSnapshot(uid, { calendarPlanner: cloudCalendar.store });
      } else if (!hasPendingCalendar && inFlightCalendarSavesRef.current === 0 && !calendarSyncTimerRef.current) {
        calendarLatestRef.current = EMPTY_CALENDAR_STORE;
        setCalendarPlanner(EMPTY_CALENDAR_STORE);
        clearCalendarPlannerStore(uid);
      }

      setSyncStatus({
        status: 'synced',
        pendingCount: getPendingMutations(uid).length,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      });
    } catch (err) {
      if (activeUidRef.current !== uid) return;
      if (isPermissionDeniedError(err)) {
        triggerPermissionRefreshOnce(uid);
      }
      const msg = toArabicErrorMessage(err);
      setError(msg);
      setSyncStatus((prev) => ({
        ...prev,
        status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
        errorMessage: msg,
      }));
    } finally {
      if (activeUidRef.current === uid) {
        setLoading(false);
      }
    }
  }, [flushPendingQueue, persistSnapshot, triggerPermissionRefreshOnce, uid]);

  // Real-time Firestore subscriptions across all user collections & synced app state
  useEffect(() => {
    if (calendarSyncTimerRef.current) {
      window.clearTimeout(calendarSyncTimerRef.current);
      calendarSyncTimerRef.current = null;
    }

    if (!uid) {
      permissionRefreshUidRef.current = null;
      inFlightBannerSavesRef.current = 0;
      inFlightCalendarSavesRef.current = 0;
      localCalendarUpdatedAtRef.current = 0;
      calendarLatestRef.current = EMPTY_CALENDAR_STORE;
      setHabits([]);
      setEntries([]);
      setNotes([]);
      setDailyMetrics([]);
      setMonthlyGoals([]);
      setHeroBanner({ mode: 'default' });
      setCalendarPlanner(EMPTY_CALENDAR_STORE);
      setError(null);
      setLoading(false);
      setSyncStatus(createInitialSyncStatus(null));
      return;
    }

    // Load UID-isolated cache immediately before network snapshots arrive
    const cachedHabits = readUserStore<Habit[]>(uid, 'cache_habits', []);
    const cachedEntries = readUserStore<HabitEntry[]>(uid, 'cache_entries', []);
    const cachedNotes = readUserStore<JournalNote[]>(uid, 'cache_notes', []);
    const cachedMetrics = readUserStore<DailyMetric[]>(uid, 'cache_metrics', []);
    const cachedGoals = readUserStore<MonthlyGoal[]>(uid, 'cache_goals', []);
    const cachedBanner = readUserStore<StoredHeroBanner>(uid, HERO_BANNER_STORE_KEY, {
      mode: 'default',
    });
    const cachedCalendar = loadCalendarPlannerStore(uid);

    inFlightBannerSavesRef.current = 0;
    inFlightCalendarSavesRef.current = 0;
    localCalendarUpdatedAtRef.current = 0;
    calendarLatestRef.current = cachedCalendar;

    setHabits(cachedHabits);
    setEntries(cachedEntries);
    setNotes(cachedNotes);
    setDailyMetrics(cachedMetrics);
    setMonthlyGoals(cachedGoals);
    setHeroBanner(cachedBanner);
    setCalendarPlanner(cachedCalendar);
    setSyncStatus(createInitialSyncStatus(uid));
    setError(null);

    let settledCount = 0;
    const initialFlags = {
      habits: false,
      entries: false,
      notes: false,
      metrics: false,
      goals: false,
      banner: false,
      calendar: false,
    };
    const markSettled = (key: keyof typeof initialFlags) => {
      if (initialFlags[key]) return;
      initialFlags[key] = true;
      settledCount += 1;
      if (settledCount >= 5 && activeUidRef.current === uid) {
        setLoading(false);
      }
    };

    const hasCachedData =
      cachedHabits.length > 0 || cachedEntries.length > 0 || cachedNotes.length > 0;
    if (!hasCachedData) {
      setLoading(true);
    }

    void flushPendingQueue();

    const handleListenerError = (err: unknown) => {
      if (activeUidRef.current !== uid) return;
      if (isPermissionDeniedError(err)) {
        triggerPermissionRefreshOnce(uid);
      }
      const msg = toArabicErrorMessage(err);
      setError(msg);
      setLoading(false);
      setSyncStatus((prev) => ({
        ...prev,
        status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
        errorMessage: msg,
      }));
    };

    const markLiveSynced = () => {
      if (activeUidRef.current !== uid) return;
      permissionRefreshUidRef.current = null;
      setError(null);
      setSyncStatus((prev) => ({
        ...prev,
        status: getPendingMutations(uid).length > 0 ? prev.status : 'synced',
        pendingCount: getPendingMutations(uid).length,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      }));
    };

    const unsubHabits = subscribeHabits(
      uid,
      (items) => {
        if (activeUidRef.current !== uid) return;
        setHabits(items);
        persistSnapshot(uid, { habits: items });
        markSettled('habits');
        markLiveSynced();
      },
      handleListenerError
    );

    const unsubEntries = subscribeHabitEntries(
      uid,
      (items) => {
        if (activeUidRef.current !== uid) return;
        const merged = mergeEntriesWithPending(uid, items);
        setEntries(merged);
        persistSnapshot(uid, { entries: merged });
        markSettled('entries');
        markLiveSynced();
      },
      handleListenerError
    );

    const unsubNotes = subscribeNotes(
      uid,
      (items) => {
        if (activeUidRef.current !== uid) return;
        setNotes(items);
        persistSnapshot(uid, { notes: items });
        markSettled('notes');
        markLiveSynced();
      },
      handleListenerError
    );

    const unsubMetrics = subscribeDailyMetrics(
      uid,
      (items) => {
        if (activeUidRef.current !== uid) return;
        const merged = mergeMetricsWithPending(uid, items);
        setDailyMetrics(merged);
        persistSnapshot(uid, { dailyMetrics: merged });
        markSettled('metrics');
        markLiveSynced();
      },
      handleListenerError
    );

    const unsubGoals = subscribeMonthlyGoals(
      uid,
      (items) => {
        if (activeUidRef.current !== uid) return;
        setMonthlyGoals(items);
        persistSnapshot(uid, { monthlyGoals: items });
        markSettled('goals');
        markLiveSynced();
      },
      handleListenerError
    );

    const unsubHeroBanner = subscribeHeroBannerCloud(
      uid,
      ({ exists, banner, fromCache, hasPendingWrites }) => {
        if (activeUidRef.current !== uid) return;
        markSettled('banner');
        const hasPendingBanner = getPendingMutations(uid).some(
          (m) => m.kind === 'hero_banner_set'
        );
        const resolution = resolveCloudAppStateSnapshot({
          exists,
          fromCache,
          hasPendingWrites,
          hasPendingMutation: hasPendingBanner,
          inFlightSaveCount: inFlightBannerSavesRef.current,
        });
        if (resolution === 'ignore') return;
        if (resolution === 'reset_to_default') {
          setHeroBanner({ mode: 'default' });
          removeUserStoreKey(uid, HERO_BANNER_STORE_KEY);
          markLiveSynced();
          return;
        }
        setHeroBanner(banner);
        persistSnapshot(uid, { heroBanner: banner });
        markLiveSynced();
      },
      handleListenerError
    );

    const unsubCalendar = subscribeCalendarPlannerCloud(
      uid,
      ({ exists, store, fromCache, hasPendingWrites }) => {
        if (activeUidRef.current !== uid) return;
        markSettled('calendar');
        const hasPendingCalendar = getPendingMutations(uid).some(
          (m) => m.kind === 'calendar_planner_set'
        );
        const resolution = resolveCloudAppStateSnapshot({
          exists,
          fromCache,
          hasPendingWrites,
          hasPendingMutation: hasPendingCalendar,
          inFlightSaveCount:
            inFlightCalendarSavesRef.current + (calendarSyncTimerRef.current ? 1 : 0),
        });
        if (resolution === 'ignore') return;
        if (resolution === 'reset_to_default') {
          calendarLatestRef.current = EMPTY_CALENDAR_STORE;
          setCalendarPlanner(EMPTY_CALENDAR_STORE);
          clearCalendarPlannerStore(uid);
          markLiveSynced();
          return;
        }
        calendarLatestRef.current = store;
        setCalendarPlanner(store);
        persistSnapshot(uid, { calendarPlanner: store });
        markLiveSynced();
      },
      handleListenerError
    );

    return () => {
      unsubHabits();
      unsubEntries();
      unsubNotes();
      unsubMetrics();
      unsubGoals();
      unsubHeroBanner();
      unsubCalendar();
      if (calendarSyncTimerRef.current) {
        window.clearTimeout(calendarSyncTimerRef.current);
        calendarSyncTimerRef.current = null;
      }
    };
  }, [flushPendingQueue, persistSnapshot, triggerPermissionRefreshOnce, uid]);

  useEffect(() => {
    const handleBeforeDelete = () => {
      if (calendarSyncTimerRef.current) {
        window.clearTimeout(calendarSyncTimerRef.current);
        calendarSyncTimerRef.current = null;
      }
      inFlightBannerSavesRef.current = 0;
      inFlightCalendarSavesRef.current = 0;
      activeUidRef.current = null;
    };
    window.addEventListener('mindra:before-account-delete', handleBeforeDelete);
    return () => {
      window.removeEventListener('mindra:before-account-delete', handleBeforeDelete);
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    const onOnline = () => {
      void flushPendingQueue();
    };
    const onOffline = () => {
      setSyncStatus((prev) => ({ ...prev, status: 'offline' }));
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushPendingQueue, uid]);

  const updateHeroBanner = useCallback(
    (next: StoredHeroBanner) => {
      const clientUpdatedAt = Date.now();
      const stamped: StoredHeroBanner = { ...next, updatedAt: clientUpdatedAt };
      setHeroBanner(stamped);
      if (!uid) return;

      persistSnapshot(uid, { heroBanner: stamped });
      setSyncStatus((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));
      inFlightBannerSavesRef.current += 1;

      void saveHeroBannerCloud(uid, stamped, clientUpdatedAt)
        .then(() => {
          if (activeUidRef.current !== uid) return;
          const remaining = removeMutation(uid, 'appState:heroBanner');
          setSyncStatus((prev) => ({
            ...prev,
            status: 'synced',
            pendingCount: remaining.length,
            lastSyncedAt: new Date().toISOString(),
            errorMessage: null,
          }));
        })
        .catch((err) => {
          if (activeUidRef.current !== uid) return;
          const queue = enqueueMutation(uid, {
            id: 'appState:heroBanner',
            kind: 'hero_banner_set',
            payload: stamped as unknown as Record<string, unknown>,
            clientUpdatedAt,
          });
          setSyncStatus((prev) => ({
            ...prev,
            status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
            pendingCount: queue.length,
            errorMessage: toArabicErrorMessage(err),
          }));
        })
        .finally(() => {
          inFlightBannerSavesRef.current = Math.max(0, inFlightBannerSavesRef.current - 1);
        });
    },
    [persistSnapshot, uid]
  );

  const updateCalendarPlanner = useCallback(
    (updater: (prev: CalendarPlannerStore) => CalendarPlannerStore) => {
      const next = updater(calendarLatestRef.current);
      calendarLatestRef.current = next;
      const clientUpdatedAt = Date.now();
      localCalendarUpdatedAtRef.current = clientUpdatedAt;
      setCalendarPlanner(next);

      if (!uid) return;
      persistSnapshot(uid, { calendarPlanner: next });

      if (calendarSyncTimerRef.current) {
        window.clearTimeout(calendarSyncTimerRef.current);
      }
      calendarSyncTimerRef.current = window.setTimeout(() => {
        calendarSyncTimerRef.current = null;
        if (activeUidRef.current !== uid) return;
        const snapshotToSave = calendarLatestRef.current;
        const saveTs = localCalendarUpdatedAtRef.current || Date.now();
        setSyncStatus((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));
        inFlightCalendarSavesRef.current += 1;
        void saveCalendarPlannerCloud(uid, snapshotToSave, saveTs)
          .then(() => {
            if (activeUidRef.current !== uid) return;
            const remaining = removeMutation(uid, 'appState:calendarPlanner');
            setSyncStatus((prev) => ({
              ...prev,
              status: 'synced',
              pendingCount: remaining.length,
              lastSyncedAt: new Date().toISOString(),
              errorMessage: null,
            }));
          })
          .catch((err) => {
            if (activeUidRef.current !== uid) return;
            const queue = enqueueMutation(uid, {
              id: 'appState:calendarPlanner',
              kind: 'calendar_planner_set',
              payload: snapshotToSave as unknown as Record<string, unknown>,
              clientUpdatedAt: saveTs,
            });
            setSyncStatus((prev) => ({
              ...prev,
              status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
              pendingCount: queue.length,
              errorMessage: toArabicErrorMessage(err),
            }));
          })
          .finally(() => {
            inFlightCalendarSavesRef.current = Math.max(0, inFlightCalendarSavesRef.current - 1);
          });
      }, 280);
    },
    [persistSnapshot, uid]
  );

  const addHabit = useCallback(
    async (values: HabitFormValues) => {
      if (!uid) return;
      const nextSortOrder =
        habits.length > 0 ? Math.max(...habits.map((h) => h.sortOrder)) + 1 : 0;
      const created = await createHabit(uid, values, nextSortOrder);
      if (activeUidRef.current !== uid) return;
      setHabits((prev) => {
        if (prev.some((h) => h.id === created.id)) return prev;
        const next = [...prev, created].sort((a, b) => a.sortOrder - b.sortOrder);
        persistSnapshot(uid, { habits: next });
        return next;
      });
    },
    [habits, persistSnapshot, uid]
  );

  const editHabit = useCallback(
    async (habitId: string, values: HabitFormValues) => {
      if (!uid) return;
      await updateHabit(uid, habitId, values);
      if (activeUidRef.current !== uid) return;
      setHabits((prev) => {
        const next = prev.map((h) =>
          h.id === habitId
            ? {
                ...h,
                ...values,
                title: values.title.trim(),
                description: values.description.trim(),
                updatedAt: new Date().toISOString(),
              }
            : h
        );
        persistSnapshot(uid, { habits: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const setHabitArchived = useCallback(
    async (habitId: string, archived: boolean) => {
      if (!uid) return;
      await toggleHabitArchive(uid, habitId, archived);
      if (activeUidRef.current !== uid) return;
      setHabits((prev) => {
        const next = prev.map((h) => (h.id === habitId ? { ...h, archived } : h));
        persistSnapshot(uid, { habits: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const setHabitMain = useCallback(
    async (habitId: string, isMain: boolean) => {
      if (!uid) return;
      await toggleHabitMain(uid, habitId, isMain);
      if (activeUidRef.current !== uid) return;
      setHabits((prev) => {
        const next = prev.map((h) => (h.id === habitId ? { ...h, isMain } : h));
        persistSnapshot(uid, { habits: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const setHabitColor = useCallback(
    async (habitId: string, color: HabitColor) => {
      if (!uid) return;
      await updateHabitColor(uid, habitId, color);
      if (activeUidRef.current !== uid) return;
      setHabits((prev) => {
        const next = prev.map((h) => (h.id === habitId ? { ...h, color } : h));
        persistSnapshot(uid, { habits: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const moveHabitOrder = useCallback(
    async (habitId: string, direction: 'up' | 'down') => {
      if (!uid) return;
      const activeList = habits.filter((h) => !h.archived);
      const idx = activeList.findIndex((h) => h.id === habitId);
      if (idx < 0) return;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= activeList.length) return;

      const reordered = [...activeList];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(swapIdx, 0, moved);

      const orderedIds = reordered.map((h) => h.id);
      const orderMap = new Map(orderedIds.map((id, i) => [id, i]));

      setHabits((prev) => {
        const next = prev
          .map((h) => (orderMap.has(h.id) ? { ...h, sortOrder: orderMap.get(h.id)! } : h))
          .sort((a, b) => a.sortOrder - b.sortOrder);
        persistSnapshot(uid, { habits: next });
        return next;
      });

      await reorderHabits(uid, orderedIds);
    },
    [habits, persistSnapshot, uid]
  );

  const removeHabit = useCallback(
    async (habitId: string) => {
      if (!uid) return;
      await deleteHabitWithEntries(uid, habitId);
      if (activeUidRef.current !== uid) return;
      setHabits((prev) => {
        const next = prev.filter((h) => h.id !== habitId);
        persistSnapshot(uid, { habits: next });
        return next;
      });
      setEntries((prev) => {
        const next = prev.filter((e) => e.habitId !== habitId);
        persistSnapshot(uid, { entries: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const toggleEntryStatus = useCallback(
    async (habitId: string, dateKey: string, nextStatus?: HabitEntryStatus) => {
      if (!uid) return;
      const entryId = `${habitId}_${dateKey}`;
      const existing = entries.find((e) => e.id === entryId);
      const targetStatus: HabitEntryStatus | null = nextStatus
        ? existing?.status === nextStatus
          ? null
          : nextStatus
        : existing?.status === 'done'
          ? null
          : 'done';

      setEntries((prev) => {
        const filtered = prev.filter((e) => e.id !== entryId);
        const next = targetStatus
          ? [
              ...filtered,
              {
                id: entryId,
                userId: uid,
                habitId,
                dateKey,
                status: targetStatus,
                updatedAt: new Date().toISOString(),
              },
            ]
          : filtered;
        persistSnapshot(uid, { entries: next });
        return next;
      });

      setSyncStatus((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));
      try {
        if (targetStatus === null) {
          if (existing) {
            await removeHabitEntry(uid, habitId, dateKey);
          }
        } else {
          await upsertHabitEntry(uid, habitId, dateKey, targetStatus, Boolean(existing));
        }
        if (activeUidRef.current !== uid) return;
        const remaining = removeMutation(uid, `entry:${entryId}`);
        setSyncStatus((prev) => ({
          ...prev,
          status: 'synced',
          pendingCount: remaining.length,
          lastSyncedAt: new Date().toISOString(),
          errorMessage: null,
        }));
      } catch (err) {
        if (activeUidRef.current !== uid) return;
        const queue = enqueueMutation(uid, {
          id: `entry:${entryId}`,
          kind: targetStatus === null ? 'habit_entry_delete' : 'habit_entry_set',
          payload:
            targetStatus === null
              ? { habitId, dateKey }
              : { habitId, dateKey, status: targetStatus, alreadyExists: Boolean(existing) },
          clientUpdatedAt: Date.now(),
        });
        setSyncStatus({
          status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
          pendingCount: queue.length,
          lastSyncedAt: syncStatus.lastSyncedAt,
          errorMessage: toArabicErrorMessage(err),
        });
      }
    },
    [entries, persistSnapshot, syncStatus.lastSyncedAt, uid]
  );

  const addNote = useCallback(
    async (payload: { title: string; content: string; dateKey: string }) => {
      if (!uid) throw new Error('يرجى تسجيل الدخول أولًا.');
      const created = await createNote(uid, payload);
      if (activeUidRef.current !== uid) return created;
      setNotes((prev) => {
        if (prev.some((n) => n.id === created.id)) return prev;
        const next = [created, ...prev].sort((a, b) =>
          a.dateKey !== b.dateKey ? (a.dateKey > b.dateKey ? -1 : 1) : 0
        );
        persistSnapshot(uid, { notes: next });
        return next;
      });
      return created;
    },
    [persistSnapshot, uid]
  );

  const editNote = useCallback(
    async (noteId: string, payload: { title: string; content: string; dateKey: string }) => {
      if (!uid) return;
      await updateNote(uid, noteId, payload);
      if (activeUidRef.current !== uid) return;
      setNotes((prev) => {
        const next = prev.map((n) =>
          n.id === noteId
            ? {
                ...n,
                title: payload.title.trim(),
                content: payload.content.trim(),
                dateKey: payload.dateKey,
                updatedAt: new Date().toISOString(),
              }
            : n
        );
        persistSnapshot(uid, { notes: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const removeNote = useCallback(
    async (noteId: string) => {
      if (!uid) return;
      await deleteNote(uid, noteId);
      if (activeUidRef.current !== uid) return;
      setNotes((prev) => {
        const next = prev.filter((n) => n.id !== noteId);
        persistSnapshot(uid, { notes: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const saveDailyReflection = useCallback(
    async (
      dateKey: string,
      payload: {
        mood: MoodType;
        energyLevel?: EnergyLevel;
        stressLevel?: StressLevel;
        gratitudeItems: GratitudeItem[];
        moments: MomentItem[];
      }
    ) => {
      if (!uid) return;
      const existing = dailyMetrics.find((m) => m.dateKey === dateKey);
      const energyLevel = payload.energyLevel ?? existing?.energyLevel ?? '';
      const stressLevel = payload.stressLevel ?? existing?.stressLevel ?? '';
      const updatedMetric: DailyMetric = {
        id: dateKey,
        userId: uid,
        dateKey,
        mood: payload.mood,
        energyLevel,
        stressLevel,
        gratitudeItems: payload.gratitudeItems,
        moments: payload.moments,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setDailyMetrics((prev) => {
        const filtered = prev.filter((m) => m.dateKey !== dateKey);
        const next = [...filtered, updatedMetric];
        persistSnapshot(uid, { dailyMetrics: next });
        return next;
      });

      setSyncStatus((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));
      try {
        await saveDailyMetric(
          uid,
          dateKey,
          { ...payload, energyLevel, stressLevel },
          Boolean(existing)
        );
        if (activeUidRef.current !== uid) return;
        const remaining = removeMutation(uid, `metric:${dateKey}`);
        setSyncStatus((prev) => ({
          ...prev,
          status: 'synced',
          pendingCount: remaining.length,
          lastSyncedAt: new Date().toISOString(),
          errorMessage: null,
        }));
      } catch (err) {
        if (activeUidRef.current !== uid) return;
        const queue = enqueueMutation(uid, {
          id: `metric:${dateKey}`,
          kind: 'daily_metric_upsert',
          payload: {
            dateKey,
            mood: payload.mood,
            energyLevel,
            stressLevel,
            gratitudeItems: payload.gratitudeItems,
            moments: payload.moments,
            alreadyExists: Boolean(existing),
          },
          clientUpdatedAt: Date.now(),
        });
        setSyncStatus({
          status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
          pendingCount: queue.length,
          lastSyncedAt: syncStatus.lastSyncedAt,
          errorMessage: toArabicErrorMessage(err),
        });
        throw err;
      }
    },
    [dailyMetrics, persistSnapshot, syncStatus.lastSyncedAt, uid]
  );

  const addGoal = useCallback(
    async (monthKey: string, title: string) => {
      if (!uid) return;
      const created = await createMonthlyGoal(uid, monthKey, title);
      if (activeUidRef.current !== uid) return;
      setMonthlyGoals((prev) => {
        if (prev.some((g) => g.id === created.id)) return prev;
        const next = [...prev, created];
        persistSnapshot(uid, { monthlyGoals: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const editGoal = useCallback(
    async (goalId: string, updates: { title?: string; completed?: boolean }) => {
      if (!uid) return;
      await updateMonthlyGoal(uid, goalId, updates);
      if (activeUidRef.current !== uid) return;
      setMonthlyGoals((prev) => {
        const next = prev.map((g) =>
          g.id === goalId
            ? {
                ...g,
                ...updates,
                title: updates.title !== undefined ? updates.title.trim() : g.title,
                updatedAt: new Date().toISOString(),
              }
            : g
        );
        persistSnapshot(uid, { monthlyGoals: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const removeGoal = useCallback(
    async (goalId: string) => {
      if (!uid) return;
      await deleteMonthlyGoal(uid, goalId);
      if (activeUidRef.current !== uid) return;
      setMonthlyGoals((prev) => {
        const next = prev.filter((g) => g.id !== goalId);
        persistSnapshot(uid, { monthlyGoals: next });
        return next;
      });
    },
    [persistSnapshot, uid]
  );

  const value = useMemo<MindraDataContextValue>(
    () => ({
      loading,
      error,
      syncStatus,
      habits,
      entries,
      notes,
      dailyMetrics,
      monthlyGoals,
      heroBanner,
      calendarPlanner,
      reloadAll,
      flushPendingQueue,
      updateHeroBanner,
      updateCalendarPlanner,
      addHabit,
      editHabit,
      setHabitArchived,
      setHabitMain,
      setHabitColor,
      moveHabitOrder,
      removeHabit,
      toggleEntryStatus,
      addNote,
      editNote,
      removeNote,
      saveDailyReflection,
      addGoal,
      editGoal,
      removeGoal,
    }),
    [
      addGoal,
      addHabit,
      addNote,
      calendarPlanner,
      dailyMetrics,
      editGoal,
      editHabit,
      editNote,
      entries,
      error,
      flushPendingQueue,
      habits,
      heroBanner,
      loading,
      monthlyGoals,
      moveHabitOrder,
      notes,
      reloadAll,
      removeGoal,
      removeHabit,
      removeNote,
      saveDailyReflection,
      setHabitArchived,
      setHabitColor,
      setHabitMain,
      syncStatus,
      toggleEntryStatus,
      updateCalendarPlanner,
      updateHeroBanner,
    ]
  );

  return <MindraDataContext.Provider value={value}>{children}</MindraDataContext.Provider>;
};

export function useMindraData(): MindraDataContextValue {
  const ctx = useContext(MindraDataContext);
  if (!ctx) throw new Error('useMindraData must be used inside MindraDataProvider');
  return ctx;
}
