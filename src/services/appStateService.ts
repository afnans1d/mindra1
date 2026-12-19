import {
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type DocumentData,
} from 'firebase/firestore';
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_STICKER_SIZE,
  MAX_FONT_SIZE,
  MAX_STICKER_SIZE,
  MIN_FONT_SIZE,
  MIN_STICKER_SIZE,
  getNextStickerSlot,
  type CalendarDayPlan,
  type CalendarPlannerStore,
  type CalendarStickerItem,
} from '../lib/calendarPlannerStorage';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  clampBannerPercent,
  clampBannerZoom,
  type StoredHeroBanner,
} from '../lib/headerMedia';
import type { CalendarDisplayMode } from '../lib/hijriCalendar';

function isOfflineOrUnavailableError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    code.includes('unavailable') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable')
  );
}

function normalizeHeroBanner(data: DocumentData | undefined): StoredHeroBanner {
  if (!data) return { mode: 'default' };
  const mode =
    data.mode === 'custom' || data.mode === 'hidden' || data.mode === 'default'
      ? data.mode
      : 'default';
  const dataUrl =
    mode === 'custom' && typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:image/')
      ? data.dataUrl
      : '';
  return {
    mode: mode === 'custom' && !dataUrl ? 'default' : mode,
    ...(dataUrl ? { dataUrl } : {}),
    positionX: clampBannerPercent(typeof data.positionX === 'number' ? data.positionX : 50),
    positionY: clampBannerPercent(typeof data.positionY === 'number' ? data.positionY : 50),
    zoom: clampBannerZoom(typeof data.zoom === 'number' ? data.zoom : 1),
    updatedAt:
      typeof data.clientUpdatedAt === 'number' && Number.isFinite(data.clientUpdatedAt)
        ? data.clientUpdatedAt
        : 0,
  };
}

function normalizeStickerItem(raw: Partial<CalendarStickerItem>, idx: number): CalendarStickerItem {
  const slot = getNextStickerSlot(idx);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `st_${idx}`,
    emoji: typeof raw.emoji === 'string' && raw.emoji ? raw.emoji : '✨',
    ...(raw.key ? { key: raw.key } : {}),
    size:
      typeof raw.size === 'number' && Number.isFinite(raw.size)
        ? Math.min(MAX_STICKER_SIZE, Math.max(MIN_STICKER_SIZE, raw.size))
        : DEFAULT_STICKER_SIZE,
    x: typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : slot[0],
    y: typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : slot[1],
  };
}

export function normalizeCalendarPlannerPayload(raw: unknown): CalendarPlannerStore {
  const fallback: CalendarPlannerStore = { mode: 'both', days: {}, months: {} };
  if (!raw || typeof raw !== 'object') return fallback;
  const parsed = raw as Partial<CalendarPlannerStore>;
  const mode: CalendarDisplayMode =
    parsed.mode === 'gregorian' || parsed.mode === 'hijri' || parsed.mode === 'both'
      ? parsed.mode
      : 'both';
  const normalizedDays: Record<string, CalendarDayPlan> = {};
  if (parsed.days && typeof parsed.days === 'object') {
    for (const [dk, plan] of Object.entries(parsed.days)) {
      if (!plan || typeof plan !== 'object') continue;
      const p = plan as Partial<CalendarDayPlan>;
      normalizedDays[dk] = {
        text: typeof p.text === 'string' ? p.text : '',
        fontSize:
          typeof p.fontSize === 'number' && Number.isFinite(p.fontSize)
            ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, p.fontSize))
            : DEFAULT_FONT_SIZE,
        ...(p.boxTint || p.badgeColor ? { boxTint: p.boxTint || p.badgeColor } : {}),
        stickers: Array.isArray(p.stickers)
          ? p.stickers.map((s, idx) => normalizeStickerItem(s, idx))
          : [],
        strokes: Array.isArray(p.strokes) ? p.strokes : [],
        updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
      };
    }
  }
  return {
    mode,
    days: normalizedDays,
    months: parsed.months && typeof parsed.months === 'object' ? parsed.months : {},
  };
}

function parseCalendarPlannerDoc(data: DocumentData | undefined): {
  store: CalendarPlannerStore;
  clientUpdatedAt: number;
} {
  if (!data || typeof data.payloadJson !== 'string') {
    return {
      store: { mode: 'both', days: {}, months: {} },
      clientUpdatedAt: 0,
    };
  }
  try {
    const parsed = JSON.parse(data.payloadJson);
    return {
      store: normalizeCalendarPlannerPayload(parsed),
      clientUpdatedAt:
        typeof data.clientUpdatedAt === 'number' && Number.isFinite(data.clientUpdatedAt)
          ? data.clientUpdatedAt
          : 0,
    };
  } catch {
    return {
      store: { mode: 'both', days: {}, months: {} },
      clientUpdatedAt: 0,
    };
  }
}

export async function fetchHeroBannerCloud(uid: string): Promise<{
  exists: boolean;
  banner: StoredHeroBanner;
}> {
  if (!db) return { exists: false, banner: { mode: 'default' } };
  const path = `users/${uid}/appState/heroBanner`;
  const ref = doc(db, 'users', uid, 'appState', 'heroBanner');
  try {
    let snap;
    try {
      snap = await getDocFromServer(ref);
    } catch (serverErr) {
      if (!isOfflineOrUnavailableError(serverErr)) throw serverErr;
      snap = await getDoc(ref);
    }
    if (!snap.exists()) return { exists: false, banner: { mode: 'default' } };
    return { exists: true, banner: normalizeHeroBanner(snap.data()) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeHeroBannerCloud(
  uid: string,
  onData: (result: {
    exists: boolean;
    banner: StoredHeroBanner;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db) return () => {};
  const ref = doc(db, 'users', uid, 'appState', 'heroBanner');
  return onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      const { fromCache, hasPendingWrites } = snap.metadata;
      if (!snap.exists()) {
        onData({
          exists: false,
          banner: { mode: 'default' },
          fromCache,
          hasPendingWrites,
        });
        return;
      }
      onData({
        exists: true,
        banner: normalizeHeroBanner(snap.data({ serverTimestamps: 'estimate' })),
        fromCache,
        hasPendingWrites,
      });
    },
    (error) => {
      onError?.(error);
    }
  );
}

export interface SaveHeroBannerCloudResult {
  applied: boolean;
  newerCloudBanner?: StoredHeroBanner;
}

export async function saveHeroBannerCloud(
  uid: string,
  banner: StoredHeroBanner,
  clientUpdatedAt = Date.now()
): Promise<SaveHeroBannerCloudResult> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const database = db;
  const path = `users/${uid}/appState/heroBanner`;
  const ref = doc(database, 'users', uid, 'appState', 'heroBanner');
  const mode = banner.mode;
  const rawDataUrl = mode === 'custom' && typeof banner.dataUrl === 'string' ? banner.dataUrl : '';
  if (rawDataUrl.length > 740_000) {
    throw new Error('حجم صورة الغلاف يتجاوز الحد المسموح للمزامنة السحابية.');
  }
  const dataUrl = rawDataUrl.startsWith('data:image/') ? rawDataUrl : '';
  const effectiveMode = mode === 'custom' && !dataUrl ? 'default' : mode;
  const normalizedTs = Math.max(0, Math.round(clientUpdatedAt));

  try {
    return await runTransaction(database, async (tx) => {
      const existingSnap = await tx.get(ref);
      if (existingSnap.exists()) {
        const existingData = existingSnap.data();
        const serverTs =
          typeof existingData.clientUpdatedAt === 'number' &&
          Number.isFinite(existingData.clientUpdatedAt)
            ? existingData.clientUpdatedAt
            : 0;
        if (serverTs > normalizedTs) {
          return {
            applied: false,
            newerCloudBanner: normalizeHeroBanner(existingData),
          };
        }
      }

      tx.set(ref, {
        userId: uid,
        stateKey: 'heroBanner',
        mode: effectiveMode,
        dataUrl: effectiveMode === 'custom' ? dataUrl : '',
        positionX: clampBannerPercent(banner.positionX ?? 50),
        positionY: clampBannerPercent(banner.positionY ?? 50),
        zoom: clampBannerZoom(banner.zoom ?? 1),
        clientUpdatedAt: normalizedTs,
        updatedAt: serverTimestamp(),
      });
      return { applied: true };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCalendarPlannerCloud(uid: string): Promise<{
  exists: boolean;
  store: CalendarPlannerStore;
  clientUpdatedAt: number;
}> {
  if (!db) {
    return {
      exists: false,
      store: { mode: 'both', days: {}, months: {} },
      clientUpdatedAt: 0,
    };
  }
  const path = `users/${uid}/appState/calendarPlanner`;
  const ref = doc(db, 'users', uid, 'appState', 'calendarPlanner');
  try {
    let snap;
    try {
      snap = await getDocFromServer(ref);
    } catch (serverErr) {
      if (!isOfflineOrUnavailableError(serverErr)) throw serverErr;
      snap = await getDoc(ref);
    }
    if (!snap.exists()) {
      return {
        exists: false,
        store: { mode: 'both', days: {}, months: {} },
        clientUpdatedAt: 0,
      };
    }
    const parsed = parseCalendarPlannerDoc(snap.data());
    return { exists: true, ...parsed };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeCalendarPlannerCloud(
  uid: string,
  onData: (result: {
    exists: boolean;
    store: CalendarPlannerStore;
    clientUpdatedAt: number;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db) return () => {};
  const ref = doc(db, 'users', uid, 'appState', 'calendarPlanner');
  return onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      const { fromCache, hasPendingWrites } = snap.metadata;
      if (!snap.exists()) {
        onData({
          exists: false,
          store: { mode: 'both', days: {}, months: {} },
          clientUpdatedAt: 0,
          fromCache,
          hasPendingWrites,
        });
        return;
      }
      const parsed = parseCalendarPlannerDoc(snap.data({ serverTimestamps: 'estimate' }));
      onData({
        exists: true,
        ...parsed,
        fromCache,
        hasPendingWrites,
      });
    },
    (error) => {
      onError?.(error);
    }
  );
}

export interface SaveCalendarPlannerCloudResult {
  applied: boolean;
  newerCloudStore?: CalendarPlannerStore;
  newerClientUpdatedAt?: number;
}

export async function saveCalendarPlannerCloud(
  uid: string,
  store: CalendarPlannerStore,
  clientUpdatedAt = Date.now()
): Promise<SaveCalendarPlannerCloudResult> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const database = db;
  const path = `users/${uid}/appState/calendarPlanner`;
  const ref = doc(database, 'users', uid, 'appState', 'calendarPlanner');
  const cleanStore = normalizeCalendarPlannerPayload(store);
  const payloadJson = JSON.stringify(cleanStore);
  if (payloadJson.length > 495_000) {
    throw new Error('تجاوزت بيانات التقويم الحد الأقصى للمزامنة السحابية.');
  }
  const normalizedTs = Math.max(0, Math.round(clientUpdatedAt));

  try {
    return await runTransaction(database, async (tx) => {
      const existingSnap = await tx.get(ref);
      if (existingSnap.exists()) {
        const existingData = existingSnap.data();
        const serverTs =
          typeof existingData.clientUpdatedAt === 'number' &&
          Number.isFinite(existingData.clientUpdatedAt)
            ? existingData.clientUpdatedAt
            : 0;
        if (serverTs > normalizedTs) {
          const parsed = parseCalendarPlannerDoc(existingData);
          return {
            applied: false,
            newerCloudStore: parsed.store,
            newerClientUpdatedAt: parsed.clientUpdatedAt,
          };
        }
      }

      tx.set(ref, {
        userId: uid,
        stateKey: 'calendarPlanner',
        mode: cleanStore.mode,
        payloadJson,
        clientUpdatedAt: normalizedTs,
        updatedAt: serverTimestamp(),
      });
      return { applied: true };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
