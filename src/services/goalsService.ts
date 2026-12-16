import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import type { MonthlyGoal } from '../types/goals';

function tsToIso(value: unknown): string | undefined {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  return undefined;
}

function mapMonthlyGoalDoc(id: string, uid: string, data: DocumentData): MonthlyGoal {
  return {
    id,
    userId: String(data.userId || uid),
    title: String(data.title || ''),
    monthKey: String(data.monthKey || ''),
    completed: Boolean(data.completed),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function fetchAllMonthlyGoals(uid: string): Promise<MonthlyGoal[]> {
  if (!db) return [];
  const path = `users/${uid}/monthlyGoals`;
  const q = query(collection(db, 'users', uid, 'monthlyGoals'), where('userId', '==', uid));
  try {
    const snap = await getDocsFromServer(q).catch(async (err) => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '').toLowerCase()
          : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (code.includes('unavailable') || msg.includes('client is offline') || msg.includes('unavailable')) {
        return getDocs(q);
      }
      throw err;
    });
    return snap.docs
      .map((d) => mapMonthlyGoalDoc(d.id, uid, d.data()))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeMonthlyGoals(
  uid: string,
  onData: (goals: MonthlyGoal[], meta: { fromCache: boolean; hasPendingWrites: boolean }) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db) return () => {};
  const q = query(collection(db, 'users', uid, 'monthlyGoals'), where('userId', '==', uid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items = snap.docs
        .map((d) => mapMonthlyGoalDoc(d.id, uid, d.data({ serverTimestamps: 'estimate' })))
        .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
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

export async function createMonthlyGoal(
  uid: string,
  monthKey: string,
  title: string
): Promise<MonthlyGoal> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const colRef = collection(db, 'users', uid, 'monthlyGoals');
  const newRef = doc(colRef);
  const path = `users/${uid}/monthlyGoals/${newRef.id}`;
  const cleanTitle = title.trim().slice(0, 160);

  try {
    await setDoc(newRef, {
      userId: uid,
      title: cleanTitle,
      monthKey,
      completed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const now = new Date().toISOString();
  return {
    id: newRef.id,
    userId: uid,
    title: cleanTitle,
    monthKey,
    completed: false,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateMonthlyGoal(
  uid: string,
  goalId: string,
  updates: { title?: string; completed?: boolean }
): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const path = `users/${uid}/monthlyGoals/${goalId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof updates.title === 'string') {
    payload.title = updates.title.trim().slice(0, 160);
  }
  if (typeof updates.completed === 'boolean') {
    payload.completed = updates.completed;
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'monthlyGoals', goalId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMonthlyGoal(uid: string, goalId: string): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const path = `users/${uid}/monthlyGoals/${goalId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'monthlyGoals', goalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
