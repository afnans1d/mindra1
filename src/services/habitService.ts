import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QuerySnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { toLocalDateKey } from '../lib/dateUtils';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import type {
  Habit,
  HabitColor,
  HabitEntry,
  HabitEntryStatus,
  HabitFormValues,
} from '../types/habit';

function toIsoAndDateKey(ts: unknown): { iso?: string; dateKey: string } {
  if (ts && typeof (ts as Timestamp).toDate === 'function') {
    const date = (ts as Timestamp).toDate();
    return { iso: date.toISOString(), dateKey: toLocalDateKey(date) };
  }
  return { dateKey: toLocalDateKey() };
}

function mapHabitDoc(id: string, uid: string, data: DocumentData): Habit {
  const created = toIsoAndDateKey(data.createdAt);
  const updated = toIsoAndDateKey(data.updatedAt);
  return {
    id,
    userId: String(data.userId || uid),
    title: String(data.title || ''),
    description: String(data.description || ''),
    type: data.type === 'negative' ? 'negative' : 'positive',
    color: (data.color as HabitColor) || 'lavender',
    frequencyType:
      data.frequencyType === 'specific_days' || data.frequencyType === 'weekly_target'
        ? data.frequencyType
        : 'daily',
    targetDays: Array.isArray(data.targetDays) ? data.targetDays.map(Number) : [],
    weeklyTarget: typeof data.weeklyTarget === 'number' ? data.weeklyTarget : 3,
    isMain: Boolean(data.isMain),
    archived: Boolean(data.archived),
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    createdAtKey: created.dateKey,
    createdAt: created.iso,
    updatedAt: updated.iso,
  };
}

async function getDocsPreferServer(q: Query<DocumentData>): Promise<QuerySnapshot<DocumentData>> {
  try {
    return await getDocsFromServer(q);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '').toLowerCase()
        : '';
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (code.includes('unavailable') || msg.includes('client is offline') || msg.includes('unavailable')) {
      return getDocs(q);
    }
    throw err;
  }
}

export async function fetchHabits(uid: string): Promise<Habit[]> {
  if (!db) return [];
  const path = `users/${uid}/habits`;
  try {
    const snap = await getDocsPreferServer(
      query(collection(db, 'users', uid, 'habits'), where('userId', '==', uid))
    );
    const items = snap.docs.map((d) => mapHabitDoc(d.id, uid, d.data()));
    return items.sort((a, b) => a.sortOrder - b.sortOrder);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface FirestoreSnapshotMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export function subscribeHabits(
  uid: string,
  onData: (habits: Habit[], meta: FirestoreSnapshotMeta) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db) return () => {};
  const q = query(collection(db, 'users', uid, 'habits'), where('userId', '==', uid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items = snap.docs
        .map((d) => mapHabitDoc(d.id, uid, d.data({ serverTimestamps: 'estimate' })))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(items, {
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function createHabit(
  uid: string,
  values: HabitFormValues,
  sortOrder: number
): Promise<Habit> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const colRef = collection(db, 'users', uid, 'habits');
  const newDocRef = doc(colRef);
  const path = `users/${uid}/habits/${newDocRef.id}`;

  const cleanTitle = values.title.trim().slice(0, 100);
  const cleanDescription = values.description.trim().slice(0, 400);
  const cleanTargetDays = Array.from(
    new Set(values.targetDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ).slice(0, 7);
  const cleanWeeklyTarget = Math.min(7, Math.max(1, Math.round(values.weeklyTarget || 3)));

  try {
    await setDoc(newDocRef, {
      userId: uid,
      title: cleanTitle,
      description: cleanDescription,
      type: values.type,
      color: values.color,
      frequencyType: values.frequencyType,
      targetDays: cleanTargetDays,
      weeklyTarget: cleanWeeklyTarget,
      isMain: Boolean(values.isMain),
      archived: false,
      sortOrder: Math.max(0, Math.min(10000, Math.round(sortOrder))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id: newDocRef.id,
    userId: uid,
    title: cleanTitle,
    description: cleanDescription,
    type: values.type,
    color: values.color,
    frequencyType: values.frequencyType,
    targetDays: cleanTargetDays,
    weeklyTarget: cleanWeeklyTarget,
    isMain: Boolean(values.isMain),
    archived: false,
    sortOrder,
    createdAtKey: toLocalDateKey(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function updateHabit(
  uid: string,
  habitId: string,
  values: HabitFormValues
): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const path = `users/${uid}/habits/${habitId}`;
  const cleanTitle = values.title.trim().slice(0, 100);
  const cleanDescription = values.description.trim().slice(0, 400);
  const cleanTargetDays = Array.from(
    new Set(values.targetDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ).slice(0, 7);
  const cleanWeeklyTarget = Math.min(7, Math.max(1, Math.round(values.weeklyTarget || 3)));

  try {
    await updateDoc(doc(db, 'users', uid, 'habits', habitId), {
      title: cleanTitle,
      description: cleanDescription,
      type: values.type,
      color: values.color,
      frequencyType: values.frequencyType,
      targetDays: cleanTargetDays,
      weeklyTarget: cleanWeeklyTarget,
      isMain: Boolean(values.isMain),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleHabitArchive(
  uid: string,
  habitId: string,
  archived: boolean
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/habits/${habitId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'habits', habitId), {
      archived,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleHabitMain(
  uid: string,
  habitId: string,
  isMain: boolean
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/habits/${habitId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'habits', habitId), {
      isMain,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHabitColor(
  uid: string,
  habitId: string,
  color: HabitColor
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/habits/${habitId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'habits', habitId), {
      color,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reorderHabits(uid: string, orderedIds: string[]): Promise<void> {
  if (!db || orderedIds.length === 0) return;
  const database = db;
  const path = `users/${uid}/habits`;
  try {
    const batch = writeBatch(database);
    orderedIds.forEach((habitId, index) => {
      batch.update(doc(database, 'users', uid, 'habits', habitId), {
        sortOrder: index,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHabitWithEntries(uid: string, habitId: string): Promise<void> {
  if (!db) return;
  const database = db;
  const path = `users/${uid}/habits/${habitId}`;
  try {
    const entriesCol = collection(database, 'users', uid, 'habitEntries');
    const entriesSnap = await getDocsFromServer(entriesCol).catch(async (err) => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '').toLowerCase()
          : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (code.includes('unavailable') || msg.includes('client is offline') || msg.includes('unavailable')) {
        return getDocs(entriesCol);
      }
      throw err;
    });
    const matching = entriesSnap.docs.filter((d) => d.data().habitId === habitId);
    const chunkSize = 400;
    for (let i = 0; i < matching.length; i += chunkSize) {
      const batch = writeBatch(database);
      for (const d of matching.slice(i, i + chunkSize)) {
        batch.delete(d.ref);
      }
      if (i + chunkSize >= matching.length) {
        batch.delete(doc(database, 'users', uid, 'habits', habitId));
      }
      await batch.commit();
    }
    if (matching.length === 0) {
      await deleteDoc(doc(database, 'users', uid, 'habits', habitId));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mapHabitEntryDoc(id: string, uid: string, data: DocumentData): HabitEntry {
  const rawStatus = data.status;
  const status: HabitEntryStatus =
    rawStatus === 'half' || rawStatus === 'missed' || rawStatus === 'skipped'
      ? rawStatus
      : 'done';
  return {
    id,
    userId: String(data.userId || uid),
    habitId: String(data.habitId || ''),
    dateKey: String(data.dateKey || ''),
    status,
    createdAt: toIsoAndDateKey(data.createdAt).iso,
    updatedAt: toIsoAndDateKey(data.updatedAt).iso,
  };
}

export async function fetchAllHabitEntries(uid: string): Promise<HabitEntry[]> {
  if (!db) return [];
  const path = `users/${uid}/habitEntries`;
  try {
    const snap = await getDocsPreferServer(
      query(collection(db, 'users', uid, 'habitEntries'), where('userId', '==', uid))
    );
    return snap.docs.map((d) => mapHabitEntryDoc(d.id, uid, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeHabitEntries(
  uid: string,
  onData: (entries: HabitEntry[], meta: FirestoreSnapshotMeta) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db) return () => {};
  const q = query(collection(db, 'users', uid, 'habitEntries'), where('userId', '==', uid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      onData(
        snap.docs.map((d) =>
          mapHabitEntryDoc(d.id, uid, d.data({ serverTimestamps: 'estimate' }))
        ),
        {
          fromCache: snap.metadata.fromCache,
          hasPendingWrites: snap.metadata.hasPendingWrites,
        }
      );
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function upsertHabitEntry(
  uid: string,
  habitId: string,
  dateKey: string,
  status: HabitEntryStatus,
  alreadyExists: boolean,
  options?: { minClientUpdatedAt?: number }
): Promise<HabitEntry> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const entryId = `${habitId}_${dateKey}`;
  const path = `users/${uid}/habitEntries/${entryId}`;
  const ref = doc(db, 'users', uid, 'habitEntries', entryId);

  const setPayload = {
    userId: uid,
    habitId,
    dateKey,
    status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const updatePayload = {
    status,
    updatedAt: serverTimestamp(),
  };

  try {
    if (typeof options?.minClientUpdatedAt === 'number') {
      const serverSnap = await getDocFromServer(ref);
      if (serverSnap.exists()) {
        const serverUpdatedAt = serverSnap.data().updatedAt;
        if (
          serverUpdatedAt &&
          typeof (serverUpdatedAt as Timestamp).toMillis === 'function' &&
          (serverUpdatedAt as Timestamp).toMillis() > options.minClientUpdatedAt
        ) {
          return mapHabitEntryDoc(serverSnap.id, uid, serverSnap.data());
        }
      }
    }

    if (alreadyExists) {
      try {
        await updateDoc(ref, updatePayload);
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '').toLowerCase()
            : '';
        if (code.includes('not-found')) {
          await setDoc(ref, setPayload);
        } else {
          throw err;
        }
      }
    } else {
      try {
        await setDoc(ref, setPayload);
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '').toLowerCase()
            : '';
        if (code.includes('permission-denied')) {
          const serverSnap = await getDocFromServer(ref);
          if (serverSnap.exists()) {
            await updateDoc(ref, updatePayload);
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(
      error,
      alreadyExists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }

  return {
    id: entryId,
    userId: uid,
    habitId,
    dateKey,
    status,
    updatedAt: new Date().toISOString(),
  };
}

export async function removeHabitEntry(
  uid: string,
  habitId: string,
  dateKey: string,
  options?: { minClientUpdatedAt?: number }
): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const entryId = `${habitId}_${dateKey}`;
  const path = `users/${uid}/habitEntries/${entryId}`;
  const ref = doc(db, 'users', uid, 'habitEntries', entryId);
  try {
    if (typeof options?.minClientUpdatedAt === 'number') {
      const serverSnap = await getDocFromServer(ref);
      if (!serverSnap.exists()) return;
      const serverUpdatedAt = serverSnap.data().updatedAt;
      if (
        serverUpdatedAt &&
        typeof (serverUpdatedAt as Timestamp).toMillis === 'function' &&
        (serverUpdatedAt as Timestamp).toMillis() > options.minClientUpdatedAt
      ) {
        return;
      }
    }
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
