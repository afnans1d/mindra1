import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toArabicErrorMessage } from '../lib/firestoreError';
import { readUserStore, writeUserStore } from '../lib/sync/offlineStore';
import {
  createInitialSyncStatus,
  enqueueMutation,
  getPendingMutations,
  removeMutation,
} from '../lib/sync/syncEngine';
import {
  createMonthlyGoal,
  deleteMonthlyGoal,
  fetchAllMonthlyGoals,
  updateMonthlyGoal,
} from '../services/goalsService';
import {
  createHabit,
  deleteHabitWithEntries,
  fetchAllHabitEntries,
  fetchHabits,
  removeHabitEntry,
  reorderHabits,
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

interface MindraDataContextValue {
  loading: boolean;
  error: string | null;
  syncStatus: SyncStatus;
  habits: Habit[];
  entries: HabitEntry[];
  notes: JournalNote[];
  dailyMetrics: DailyMetric[];
  monthlyGoals: MonthlyGoal[];
  reloadAll: () => Promise<void>;
  flushPendingQueue: () => Promise<void>;
  addHabit: (values: HabitFormValues) => Promise<void>;
  editHabit: (habitId: string, values: HabitFormValues) => Promise<void>;
  setHabitArchived: (habitId: string, archived: boolean) => Promise<void>;
  setHabitMain: (habitId: string, isMain: boolean) => Promise<void>;
  setHabitColor: (habitId: string, color: HabitColor) => Promise<void>;
  moveHabitOrder: (habitId: string, direction: 'up' | 'down') => Promise<void>;
  removeHabit: (habitId: string) => Promise<void>;
  toggleEntryStatus: (habitId: string, dateKey: string, nextStatus?: HabitEntryStatus) => Promise<void>;
  addNote: (payload: { title: string; content: string; dateKey: string }) => Promise<JournalNote>;
  editNote: (noteId: string, payload: { title: string; content: string; dateKey: string }) => Promise<void>;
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
  return code.includes('permission-denied') || msg.includes('missing or insufficient permissions');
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
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => createInitialSyncStatus(null));

  const activeUidRef = useRef<string | null>(null);
  activeUidRef.current = uid;
  const inFlightFlushRef = useRef<Promise<void> | null>(null);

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
      }>
    ) => {
      if (!targetUid || activeUidRef.current !== targetUid) return;
      if (patch.habits) writeUserStore(targetUid, 'cache_habits', patch.habits);
      if (patch.entries) writeUserStore(targetUid, 'cache_entries', patch.entries);
      if (patch.notes) writeUserStore(targetUid, 'cache_notes', patch.notes);
      if (patch.dailyMetrics) writeUserStore(targetUid, 'cache_metrics', patch.dailyMetrics);
      if (patch.monthlyGoals) writeUserStore(targetUid, 'cache_goals', patch.monthlyGoals);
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
            const { dateKey, mood, energyLevel, stressLevel, gratitudeItems, moments, alreadyExists } =
              item.payload as {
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
          }
          const remaining = removeMutation(uid, item.id);
          setSyncStatus((prev) => ({
            ...prev,
            pendingCount: remaining.length,
          }));
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            // Freeze access cleanly while keeping pending_mutations & local cache intact until re-approval
            setSyncStatus((prev) => ({
              ...prev,
              status: 'error',
              errorMessage: toArabicErrorMessage(err),
            }));
            void refreshSession();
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
  }, [refreshSession, uid]);

  const reloadAll = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    setError(null);
    setSyncStatus((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));

    try {
      await flushPendingQueue();
      const [h, e, n, m, g] = await Promise.all([
        fetchHabits(uid),
        fetchAllHabitEntries(uid),
        fetchNotes(uid),
        fetchDailyMetrics(uid),
        fetchAllMonthlyGoals(uid),
      ]);

      if (activeUidRef.current !== uid) return;

      setHabits(h);
      setEntries(e);
      setNotes(n);
      setDailyMetrics(m);
      setMonthlyGoals(g);
      persistSnapshot(uid, {
        habits: h,
        entries: e,
        notes: n,
        dailyMetrics: m,
        monthlyGoals: g,
      });

      setSyncStatus({
        status: 'synced',
        pendingCount: getPendingMutations(uid).length,
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      });
    } catch (err) {
      if (activeUidRef.current !== uid) return;
      if (isPermissionDeniedError(err)) {
        void refreshSession();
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
  }, [flushPendingQueue, persistSnapshot, refreshSession, uid]);

  useEffect(() => {
    if (!uid) {
      setHabits([]);
      setEntries([]);
      setNotes([]);
      setDailyMetrics([]);
      setMonthlyGoals([]);
      setError(null);
      setLoading(false);
      setSyncStatus(createInitialSyncStatus(null));
      return;
    }

    // Load UID-isolated cache immediately before network fetch finishes
    const cachedHabits = readUserStore<Habit[]>(uid, 'cache_habits', []);
    const cachedEntries = readUserStore<HabitEntry[]>(uid, 'cache_entries', []);
    const cachedNotes = readUserStore<JournalNote[]>(uid, 'cache_notes', []);
    const cachedMetrics = readUserStore<DailyMetric[]>(uid, 'cache_metrics', []);
    const cachedGoals = readUserStore<MonthlyGoal[]>(uid, 'cache_goals', []);

    setHabits(cachedHabits);
    setEntries(cachedEntries);
    setNotes(cachedNotes);
    setDailyMetrics(cachedMetrics);
    setMonthlyGoals(cachedGoals);
    setSyncStatus(createInitialSyncStatus(uid));

    void reloadAll();
  }, [reloadAll, uid]);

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

  const addHabit = useCallback(
    async (values: HabitFormValues) => {
      if (!uid) return;
      const nextSortOrder =
        habits.length > 0 ? Math.max(...habits.map((h) => h.sortOrder)) + 1 : 0;
      const created = await createHabit(uid, values, nextSortOrder);
      if (activeUidRef.current !== uid) return;
      setHabits((prev) => {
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

      // Optimistic local state update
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
        setSyncStatus((prev) => ({
          ...prev,
          status: 'synced',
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
        setSyncStatus((prev) => ({
          ...prev,
          status: 'synced',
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
      reloadAll,
      flushPendingQueue,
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
      dailyMetrics,
      editGoal,
      editHabit,
      editNote,
      entries,
      error,
      flushPendingQueue,
      habits,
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
    ]
  );

  return <MindraDataContext.Provider value={value}>{children}</MindraDataContext.Provider>;
};

export function useMindraData(): MindraDataContextValue {
  const ctx = useContext(MindraDataContext);
  if (!ctx) throw new Error('useMindraData must be used inside MindraDataProvider');
  return ctx;
}
