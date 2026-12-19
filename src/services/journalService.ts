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
  type DocumentData,
  type Query,
  type QuerySnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import type {
  DailyMetric,
  EnergyLevel,
  GratitudeItem,
  JournalNote,
  MomentItem,
  MoodType,
  StressLevel,
} from '../types/journal';

function tsToIso(value: unknown): string | undefined {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  return undefined;
}

function mapNoteDoc(id: string, uid: string, data: DocumentData): JournalNote {
  return {
    id,
    userId: String(data.userId || uid),
    title: String(data.title || ''),
    content: String(data.content || ''),
    dateKey: String(data.dateKey || ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function sortNotes(items: JournalNote[]): JournalNote[] {
  return items.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey > b.dateKey ? -1 : 1;
    return (b.updatedAt || '') > (a.updatedAt || '') ? 1 : -1;
  });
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

export async function fetchNotes(uid: string): Promise<JournalNote[]> {
  if (!db) return [];
  const path = `users/${uid}/notes`;
  try {
    const snap = await getDocsPreferServer(
      query(collection(db, 'users', uid, 'notes'), where('userId', '==', uid))
    );
    return sortNotes(snap.docs.map((d) => mapNoteDoc(d.id, uid, d.data())));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeNotes(
  uid: string,
  onData: (notes: JournalNote[], meta: { fromCache: boolean; hasPendingWrites: boolean }) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db) return () => {};
  const q = query(collection(db, 'users', uid, 'notes'), where('userId', '==', uid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      onData(
        sortNotes(
          snap.docs.map((d) => mapNoteDoc(d.id, uid, d.data({ serverTimestamps: 'estimate' })))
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

export async function createNote(
  uid: string,
  payload: { title: string; content: string; dateKey: string }
): Promise<JournalNote> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const colRef = collection(db, 'users', uid, 'notes');
  const newRef = doc(colRef);
  const path = `users/${uid}/notes/${newRef.id}`;
  const cleanTitle = payload.title.trim().slice(0, 140);
  const cleanContent = payload.content.trim().slice(0, 8000);

  try {
    await setDoc(newRef, {
      userId: uid,
      title: cleanTitle,
      content: cleanContent,
      dateKey: payload.dateKey,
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
    content: cleanContent,
    dateKey: payload.dateKey,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateNote(
  uid: string,
  noteId: string,
  payload: { title: string; content: string; dateKey: string }
): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const path = `users/${uid}/notes/${noteId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notes', noteId), {
      title: payload.title.trim().slice(0, 140),
      content: payload.content.trim().slice(0, 8000),
      dateKey: payload.dateKey,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNote(uid: string, noteId: string): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const path = `users/${uid}/notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mapDailyMetricDoc(id: string, uid: string, data: DocumentData): DailyMetric {
  return {
    id,
    userId: String(data.userId || uid),
    dateKey: String(data.dateKey || id),
    mood: (data.mood as MoodType) || '',
    energyLevel: (data.energyLevel as EnergyLevel) || '',
    stressLevel: (data.stressLevel as StressLevel) || '',
    gratitudeItems: Array.isArray(data.gratitudeItems)
      ? (data.gratitudeItems as GratitudeItem[])
      : [],
    moments: Array.isArray(data.moments) ? (data.moments as MomentItem[]) : [],
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function fetchDailyMetrics(uid: string): Promise<DailyMetric[]> {
  if (!db) return [];
  const path = `users/${uid}/dailyMetrics`;
  try {
    const snap = await getDocsPreferServer(
      query(collection(db, 'users', uid, 'dailyMetrics'), where('userId', '==', uid))
    );
    return snap.docs.map((d) => mapDailyMetricDoc(d.id, uid, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeDailyMetrics(
  uid: string,
  onData: (metrics: DailyMetric[], meta: { fromCache: boolean; hasPendingWrites: boolean }) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db) return () => {};
  const q = query(collection(db, 'users', uid, 'dailyMetrics'), where('userId', '==', uid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      onData(
        snap.docs.map((d) =>
          mapDailyMetricDoc(d.id, uid, d.data({ serverTimestamps: 'estimate' }))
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

export async function saveDailyMetric(
  uid: string,
  dateKey: string,
  data: {
    mood: MoodType;
    energyLevel?: EnergyLevel;
    stressLevel?: StressLevel;
    gratitudeItems: GratitudeItem[];
    moments: MomentItem[];
  },
  alreadyExists: boolean,
  options?: { minClientUpdatedAt?: number }
): Promise<DailyMetric> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const path = `users/${uid}/dailyMetrics/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyMetrics', dateKey);

  const cleanGratitude = data.gratitudeItems.slice(0, 30);
  const cleanMoments = data.moments.slice(0, 30);
  const energyLevel: EnergyLevel = data.energyLevel ?? '';
  const stressLevel: StressLevel = data.stressLevel ?? '';

  const updatePayload = {
    mood: data.mood,
    energyLevel,
    stressLevel,
    gratitudeItems: cleanGratitude,
    moments: cleanMoments,
    updatedAt: serverTimestamp(),
  };
  const setPayload = {
    userId: uid,
    dateKey,
    ...updatePayload,
    createdAt: serverTimestamp(),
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
          return mapDailyMetricDoc(serverSnap.id, uid, serverSnap.data());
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
    id: dateKey,
    userId: uid,
    dateKey,
    mood: data.mood,
    energyLevel,
    stressLevel,
    gratitudeItems: cleanGratitude,
    moments: cleanMoments,
    updatedAt: new Date().toISOString(),
  };
}
