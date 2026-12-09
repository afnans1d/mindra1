import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, ensureFirestoreOnline } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  buildMissingLegacyUserFieldsPatch,
  sanitizeLegacyPreferences,
} from './legacyProfileHelper';
import type {
  AccountStatus,
  AdminActionType,
  AdminReviewLog,
  AdminUserRecord,
  DeviceSlot,
  DeviceSlotId,
  LicenseStatus,
  LicenseType,
  UserPreferences,
} from '../types/user';

function tsToIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return undefined;
}

function parseAccountStatus(raw: unknown): AccountStatus {
  if (raw === 'approved' || raw === 'rejected' || raw === 'suspended') {
    return raw;
  }
  return 'pending';
}

function parseLicenseType(raw: unknown): LicenseType {
  return raw === 'lifetime' ? 'lifetime' : 'none';
}

function parseLicenseStatus(raw: unknown): LicenseStatus {
  if (raw === 'active' || raw === 'revoked') {
    return raw;
  }
  return 'inactive';
}

function parsePreferences(raw: unknown): UserPreferences {
  return sanitizeLegacyPreferences(raw);
}

async function fetchUserDevices(uid: string): Promise<DeviceSlot[]> {
  if (!db) return [];
  const colPath = `users/${uid}/devices`;
  try {
    const q = query(collection(db, 'users', uid, 'devices'));
    let snap;
    try {
      snap = await getDocsFromServer(q);
    } catch {
      snap = await getDocs(q);
    }
    return snap.docs
      .map((d) => {
        const data = d.data();
        const slotId: DeviceSlotId = d.id === 'slot_2' ? 'slot_2' : 'slot_1';
        return {
          userId: String(data.userId || uid),
          slotId,
          deviceId: String(data.deviceId || ''),
          label: String(data.label || slotId),
          userAgentShort: String(data.userAgentShort || ''),
          createdAt: tsToIso(data.createdAt),
          lastSeenAt: tsToIso(data.lastSeenAt),
        };
      })
      .sort((a, b) => a.slotId.localeCompare(b.slotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function fetchAllUsersWithDevices(): Promise<AdminUserRecord[]> {
  if (!db) return [];
  await ensureFirestoreOnline();
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), limit(500));
    let snap;
    try {
      snap = await getDocsFromServer(q);
    } catch {
      snap = await getDocs(q);
    }

    const baseProfiles = snap.docs.map((d) => {
      const data = d.data();
      const hasStatusField = typeof data.accountStatus === 'string';
      return {
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || ''),
        email: String(data.email || ''),
        photoURL: String(data.photoURL || ''),
        preferences: parsePreferences(data.preferences),
        accountStatus: hasStatusField ? parseAccountStatus(data.accountStatus) : ('pending' as AccountStatus),
        licenseType: hasStatusField ? parseLicenseType(data.licenseType) : ('none' as LicenseType),
        licenseStatus: hasStatusField ? parseLicenseStatus(data.licenseStatus) : ('inactive' as LicenseStatus),
        maxDevices: typeof data.maxDevices === 'number' ? data.maxDevices : 2,
        reviewedAt: tsToIso(data.reviewedAt) ?? null,
        reviewedBy: String(data.reviewedBy || ''),
        reviewNote: String(data.reviewNote || ''),
        isLegacyUnmigrated: !hasStatusField,
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      };
    });

    const records: AdminUserRecord[] = [];
    for (let i = 0; i < baseProfiles.length; i += 12) {
      const chunk = baseProfiles.slice(i, i + 12);
      const devicesList = await Promise.all(
        chunk.map((u) => fetchUserDevices(u.uid).catch(() => [] as DeviceSlot[]))
      );
      chunk.forEach((u, idx) => {
        records.push({
          ...u,
          devices: devicesList[idx],
        });
      });
    }

    const priority: Record<AccountStatus, number> = {
      pending: 0,
      suspended: 1,
      rejected: 2,
      approved: 3,
    };

    return records.sort((a, b) => {
      if (priority[a.accountStatus] !== priority[b.accountStatus]) {
        return priority[a.accountStatus] - priority[b.accountStatus];
      }
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAdminReviewLogs(maxItems = 80): Promise<AdminReviewLog[]> {
  if (!db) return [];
  const path = 'adminReviewLogs';
  try {
    const q = query(
      collection(db, 'adminReviewLogs'),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    let snap;
    try {
      snap = await getDocsFromServer(q);
    } catch {
      snap = await getDocs(q);
    }
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        targetUid: String(data.targetUid || ''),
        targetEmail: String(data.targetEmail || ''),
        targetDisplayName: String(data.targetDisplayName || ''),
        action: data.action as AdminActionType,
        previousAccountStatus: String(data.previousAccountStatus || ''),
        nextAccountStatus: String(data.nextAccountStatus || ''),
        previousLicenseStatus: String(data.previousLicenseStatus || ''),
        nextLicenseStatus: String(data.nextLicenseStatus || ''),
        note: String(data.note || ''),
        actorUid: String(data.actorUid || ''),
        actorEmail: String(data.actorEmail || ''),
        createdAt: tsToIso(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export type AdminUserDecisionAction =
  | 'approve'
  | 'reject'
  | 'suspend'
  | 'reactivate'
  | 'revoke_license';

export async function applyAdminUserDecision(params: {
  actor: User;
  target: AdminUserRecord;
  action: AdminUserDecisionAction;
  note?: string;
}): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const { actor, target, action, note = '' } = params;
  const actorEmail = (actor.email || '').trim().slice(0, 254);
  const cleanNote = note.trim().slice(0, 400);

  let nextAccountStatus: AccountStatus = target.accountStatus;
  let nextLicenseType: LicenseType = target.licenseType;
  let nextLicenseStatus: LicenseStatus = target.licenseStatus;

  if (action === 'approve' || action === 'reactivate') {
    nextAccountStatus = 'approved';
    nextLicenseType = 'lifetime';
    nextLicenseStatus = 'active';
  } else if (action === 'reject') {
    nextAccountStatus = 'rejected';
    nextLicenseType = 'none';
    nextLicenseStatus = 'inactive';
  } else if (action === 'suspend') {
    nextAccountStatus = 'suspended';
    // Preserve licenseType/licenseStatus history so reactivate restores cleanly while suspended blocks server access
    nextLicenseType = target.licenseType === 'lifetime' ? 'lifetime' : 'none';
    nextLicenseStatus = target.licenseStatus;
  } else if (action === 'revoke_license') {
    nextAccountStatus = target.accountStatus;
    nextLicenseType = target.licenseType === 'lifetime' ? 'lifetime' : 'none';
    nextLicenseStatus = 'revoked';
  }

  const userRef = doc(db, 'users', target.uid);
  let missingLegacyPatch: Record<string, unknown> = {};
  try {
    let rawSnap;
    try {
      rawSnap = await getDocFromServer(userRef);
    } catch {
      rawSnap = await getDoc(userRef);
    }
    if (rawSnap.exists()) {
      missingLegacyPatch = buildMissingLegacyUserFieldsPatch({
        uid: target.uid,
        rawData: rawSnap.data() as Record<string, unknown>,
        fallbackDisplayName: target.displayName,
        fallbackEmail: target.email,
        fallbackPhotoURL: target.photoURL,
      });
    }
  } catch {
    // Proceed with standard review patch if raw pre-read fails
  }

  const batch = writeBatch(db);
  batch.update(userRef, {
    ...missingLegacyPatch,
    accountStatus: nextAccountStatus,
    licenseType: nextLicenseType,
    licenseStatus: nextLicenseStatus,
    maxDevices: 2,
    reviewedAt: serverTimestamp(),
    reviewedBy: actorEmail,
    reviewNote: cleanNote,
    updatedAt: serverTimestamp(),
  });

  const logRef = doc(collection(db, 'adminReviewLogs'));
  batch.set(logRef, {
    targetUid: target.uid,
    targetEmail: (target.email || '').slice(0, 254),
    targetDisplayName: (target.displayName || '').slice(0, 80),
    action,
    previousAccountStatus: target.accountStatus,
    nextAccountStatus,
    previousLicenseStatus: target.licenseStatus,
    nextLicenseStatus,
    note: cleanNote,
    actorUid: actor.uid,
    actorEmail,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
  }
}

export async function removeUserDeviceSlot(params: {
  actor: User;
  target: AdminUserRecord;
  slotId: DeviceSlotId;
  note?: string;
}): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const { actor, target, slotId, note = '' } = params;
  const actorEmail = (actor.email || '').trim().slice(0, 254);
  const cleanNote = (note.trim() || `Removed device ${slotId}`).slice(0, 400);

  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', target.uid, 'devices', slotId));

  const logRef = doc(collection(db, 'adminReviewLogs'));
  batch.set(logRef, {
    targetUid: target.uid,
    targetEmail: (target.email || '').slice(0, 254),
    targetDisplayName: (target.displayName || '').slice(0, 80),
    action: 'remove_device',
    previousAccountStatus: target.accountStatus,
    nextAccountStatus: target.accountStatus,
    previousLicenseStatus: target.licenseStatus,
    nextLicenseStatus: target.licenseStatus,
    note: cleanNote,
    actorUid: actor.uid,
    actorEmail,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${target.uid}/devices/${slotId}`);
  }
}

export async function resetAllUserDevices(params: {
  actor: User;
  target: AdminUserRecord;
  note?: string;
}): Promise<void> {
  if (!db) throw new Error('قاعدة البيانات غير مهيأة بعد.');
  const { actor, target, note = '' } = params;
  const actorEmail = (actor.email || '').trim().slice(0, 254);
  const cleanNote = (note.trim() || 'Reset all registered devices').slice(0, 400);

  const batch = writeBatch(db);
  for (const device of target.devices) {
    batch.delete(doc(db, 'users', target.uid, 'devices', device.slotId));
  }

  const logRef = doc(collection(db, 'adminReviewLogs'));
  batch.set(logRef, {
    targetUid: target.uid,
    targetEmail: (target.email || '').slice(0, 254),
    targetDisplayName: (target.displayName || '').slice(0, 80),
    action: 'reset_devices',
    previousAccountStatus: target.accountStatus,
    nextAccountStatus: target.accountStatus,
    previousLicenseStatus: target.licenseStatus,
    nextLicenseStatus: target.licenseStatus,
    note: cleanNote,
    actorUid: actor.uid,
    actorEmail,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${target.uid}/devices`);
  }
}
