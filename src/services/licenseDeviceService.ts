import {
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db, ensureFirestoreOnline } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { readUserStore, writeUserStore } from '../lib/sync/offlineStore';
import type { DeviceSlot, DeviceSlotId } from '../types/user';

const DEVICE_ID_STORAGE_KEY = 'mindra:device_id:v1';
const DEVICE_VERIFIED_STORE_KEY = 'device_verified_v1';
const HEARTBEAT_MIN_INTERVAL_MS = 5 * 60 * 1000;

export type DeviceAuthState =
  | 'idle'
  | 'checking'
  | 'authorized'
  | 'limit_reached'
  | 'offline_unverified'
  | 'error';

export interface DeviceVerificationResult {
  state: DeviceAuthState;
  currentDeviceId: string;
  activeSlotId: DeviceSlotId | null;
  slots: DeviceSlot[];
  errorMessage?: string;
}

interface StoredDeviceVerification {
  deviceId: string;
  slotId: DeviceSlotId;
  verifiedAt: number;
}

function tsToIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return undefined;
}

function isNetworkOrOfflineError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    code.includes('unavailable') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network')
  );
}

export function getOrCreateBrowserDeviceId(): string {
  const fallback = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  if (typeof window === 'undefined') return fallback;
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_\-]{8,128}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev_${crypto.randomUUID().replace(/-/g, '')}`
        : fallback;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return fallback;
  }
}

export function getLocalDeviceMetadata(): { label: string; userAgentShort: string } {
  if (typeof navigator === 'undefined') {
    return { label: 'Web Browser', userAgentShort: 'web' };
  }
  const ua = navigator.userAgent || '';
  let os = 'Desktop';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Macintosh|Mac OS/i.test(ua)) os = 'Mac';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua)) browser = 'Opera';
  else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const label = `${os} • ${browser}`.slice(0, 80);
  const userAgentShort = ua.replace(/\s+/g, ' ').trim().slice(0, 160) || label;
  return { label, userAgentShort };
}

function mapSlotDoc(
  uid: string,
  slotId: DeviceSlotId,
  data: Record<string, unknown>
): DeviceSlot {
  return {
    userId: String(data.userId || uid),
    slotId,
    deviceId: String(data.deviceId || ''),
    label: String(data.label || slotId),
    userAgentShort: String(data.userAgentShort || ''),
    createdAt: tsToIso(data.createdAt),
    lastSeenAt: tsToIso(data.lastSeenAt),
  };
}

async function fetchSlotStrict(uid: string, slotId: DeviceSlotId): Promise<DeviceSlot | null> {
  if (!db) return null;
  const ref = doc(db, 'users', uid, 'devices', slotId);
  let snap;
  try {
    snap = await getDocFromServer(ref);
  } catch (error) {
    if (isNetworkOrOfflineError(error)) {
      throw error;
    }
    snap = await getDoc(ref);
  }
  if (!snap.exists()) return null;
  return mapSlotDoc(uid, slotId, snap.data() as Record<string, unknown>);
}

export async function verifyOrRegisterDevice(uid: string): Promise<DeviceVerificationResult> {
  const localDeviceId = getOrCreateBrowserDeviceId();
  if (!db) {
    return {
      state: 'error',
      currentDeviceId: localDeviceId,
      activeSlotId: null,
      slots: [],
      errorMessage: 'قاعدة البيانات غير مهيأة بعد.',
    };
  }

  const cachedVerification = readUserStore<StoredDeviceVerification | null>(
    uid,
    DEVICE_VERIFIED_STORE_KEY,
    null
  );

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (cachedVerification && cachedVerification.deviceId === localDeviceId) {
      return {
        state: 'authorized',
        currentDeviceId: localDeviceId,
        activeSlotId: cachedVerification.slotId,
        slots: [],
      };
    }
    return {
      state: 'offline_unverified',
      currentDeviceId: localDeviceId,
      activeSlotId: null,
      slots: [],
    };
  }

  try {
    await ensureFirestoreOnline();
    const [slot1, slot2] = await Promise.all([
      fetchSlotStrict(uid, 'slot_1'),
      fetchSlotStrict(uid, 'slot_2'),
    ]);

    const slots: DeviceSlot[] = [slot1, slot2].filter(Boolean) as DeviceSlot[];
    const matched = slots.find((s) => s.deviceId === localDeviceId);
    const { label, userAgentShort } = getLocalDeviceMetadata();

    if (matched) {
      const lastSeenMs = matched.lastSeenAt ? Date.parse(matched.lastSeenAt) : 0;
      const shouldHeartbeat =
        !lastSeenMs || Number.isNaN(lastSeenMs) || Date.now() - lastSeenMs > HEARTBEAT_MIN_INTERVAL_MS;

      if (shouldHeartbeat || matched.label !== label) {
        const path = `users/${uid}/devices/${matched.slotId}`;
        try {
          await updateDoc(doc(db, 'users', uid, 'devices', matched.slotId), {
            label,
            userAgentShort,
            lastSeenAt: serverTimestamp(),
          });
        } catch (err) {
          if (!isNetworkOrOfflineError(err)) {
            handleFirestoreError(err, OperationType.UPDATE, path);
          }
        }
      }

      writeUserStore<StoredDeviceVerification>(uid, DEVICE_VERIFIED_STORE_KEY, {
        deviceId: localDeviceId,
        slotId: matched.slotId,
        verifiedAt: Date.now(),
      });

      return {
        state: 'authorized',
        currentDeviceId: localDeviceId,
        activeSlotId: matched.slotId,
        slots,
      };
    }

    const availableSlotId: DeviceSlotId | null = !slot1 ? 'slot_1' : !slot2 ? 'slot_2' : null;
    if (!availableSlotId) {
      return {
        state: 'limit_reached',
        currentDeviceId: localDeviceId,
        activeSlotId: null,
        slots,
      };
    }

    const slotPath = `users/${uid}/devices/${availableSlotId}`;
    try {
      await setDoc(doc(db, 'users', uid, 'devices', availableSlotId), {
        userId: uid,
        slotId: availableSlotId,
        deviceId: localDeviceId,
        label,
        userAgentShort,
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, slotPath);
    }

    const createdSlot: DeviceSlot = {
      userId: uid,
      slotId: availableSlotId,
      deviceId: localDeviceId,
      label,
      userAgentShort,
      createdAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
    };

    writeUserStore<StoredDeviceVerification>(uid, DEVICE_VERIFIED_STORE_KEY, {
      deviceId: localDeviceId,
      slotId: availableSlotId,
      verifiedAt: Date.now(),
    });

    return {
      state: 'authorized',
      currentDeviceId: localDeviceId,
      activeSlotId: availableSlotId,
      slots: [...slots, createdSlot],
    };
  } catch (error) {
    if (isNetworkOrOfflineError(error)) {
      if (cachedVerification && cachedVerification.deviceId === localDeviceId) {
        return {
          state: 'authorized',
          currentDeviceId: localDeviceId,
          activeSlotId: cachedVerification.slotId,
          slots: [],
        };
      }
      return {
        state: 'offline_unverified',
        currentDeviceId: localDeviceId,
        activeSlotId: null,
        slots: [],
      };
    }

    return {
      state: 'error',
      currentDeviceId: localDeviceId,
      activeSlotId: null,
      slots: [],
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}
