import {
  deleteDoc,
  doc,
  getDocFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
  type Timestamp,
} from 'firebase/firestore';
import {
  AccountDeletionStageError,
  getAccountDeletionLockDocPath,
  type CloudDeletionLockMirrorInput,
  type CloudDeletionLockStatus,
  type DeletionStageKey,
} from '../lib/accountDeletionState';
import { db } from '../lib/firebase';

export interface UidDeletionLockRecord extends CloudDeletionLockMirrorInput {
  lockActive: boolean;
}

function tsToIso(value: unknown): string | undefined {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  return undefined;
}

function mapLockDoc(uid: string, data: DocumentData): UidDeletionLockRecord {
  const status: CloudDeletionLockStatus =
    data.status === 'cloud_deleted' || data.status === 'failed' ? data.status : 'in_progress';
  const phase: DeletionStageKey =
    data.phase === 'reauth' ||
    data.phase === 'permissionCheck' ||
    data.phase === 'firestore' ||
    data.phase === 'storage' ||
    data.phase === 'auth' ||
    data.phase === 'localCleanup'
      ? data.phase
      : 'permissionCheck';
  const failedStage: DeletionStageKey | null =
    data.failedStage === 'reauth' ||
    data.failedStage === 'permissionCheck' ||
    data.failedStage === 'firestore' ||
    data.failedStage === 'storage' ||
    data.failedStage === 'auth' ||
    data.failedStage === 'localCleanup'
      ? data.failedStage
      : null;

  return {
    uid: typeof data.uid === 'string' && data.uid ? data.uid : uid,
    status,
    lockActive: data.lockActive !== false,
    phase,
    failedStage,
    lastErrorCode: typeof data.lastErrorCode === 'string' ? data.lastErrorCode : null,
    lastErrorMessage: typeof data.lastErrorMessage === 'string' ? data.lastErrorMessage : null,
    startedAt: tsToIso(data.startedAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function getUidDeletionLockFromServer(
  uid: string
): Promise<UidDeletionLockRecord | null> {
  if (!db || !uid) return null;
  const ref = doc(db, 'users', uid, 'accountDeletion', 'state');
  const snap = await getDocFromServer(ref);
  if (!snap.exists()) return null;
  return mapLockDoc(uid, snap.data());
}

export function subscribeUidDeletionLock(
  uid: string,
  onLockChange: (lock: UidDeletionLockRecord | null) => void,
  onError?: (error: unknown) => void
): () => void {
  if (!db || !uid) return () => {};
  const ref = doc(db, 'users', uid, 'accountDeletion', 'state');
  return onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) {
        onLockChange(null);
        return;
      }
      onLockChange(mapLockDoc(uid, snap.data({ serverTimestamps: 'estimate' })));
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function acquireOrAdvanceUidDeletionLock(
  uid: string,
  phase: DeletionStageKey = 'permissionCheck'
): Promise<UidDeletionLockRecord> {
  if (!db) {
    throw new AccountDeletionStageError(
      'permissionCheck',
      'firestore/unconfigured',
      'قاعدة البيانات غير مهيأة بعد.'
    );
  }
  const ref = doc(db, 'users', uid, 'accountDeletion', 'state');
  const existing = await getDocFromServer(ref);

  if (!existing.exists()) {
    await setDoc(ref, {
      uid,
      status: 'in_progress',
      lockActive: true,
      phase,
      failedStage: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const created = await getDocFromServer(ref);
    if (!created.exists()) {
      throw new AccountDeletionStageError(
        'permissionCheck',
        'deletion-lock/create-unverified',
        `تعذر التحقق من إنشاء قفل حذف الحساب في المسار (${getAccountDeletionLockDocPath(uid)}).`
      );
    }
    return mapLockDoc(uid, created.data());
  }

  const current = mapLockDoc(uid, existing.data());
  const nextStatus: CloudDeletionLockStatus =
    current.status === 'cloud_deleted' ? 'cloud_deleted' : 'in_progress';
  await updateDoc(ref, {
    status: nextStatus,
    lockActive: true,
    phase: current.status === 'cloud_deleted' && phase === 'permissionCheck' ? 'storage' : phase,
    failedStage: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    updatedAt: serverTimestamp(),
  });
  return {
    ...current,
    status: nextStatus,
    phase,
    failedStage: null,
    lastErrorCode: null,
    lastErrorMessage: null,
  };
}

export async function updateUidDeletionLockProgress(
  uid: string,
  patch: {
    status: CloudDeletionLockStatus;
    phase: DeletionStageKey;
    failedStage?: DeletionStageKey | null;
    lastErrorCode?: string | null;
    lastErrorMessage?: string | null;
  }
): Promise<void> {
  if (!db || !uid) return;
  const ref = doc(db, 'users', uid, 'accountDeletion', 'state');
  const existing = await getDocFromServer(ref).catch(() => null);
  if (!existing || !existing.exists()) return;
  const currentStatus = existing.data()?.status;
  const enforcedStatus: CloudDeletionLockStatus =
    currentStatus === 'cloud_deleted' ? 'cloud_deleted' : patch.status;

  await updateDoc(ref, {
    status: enforcedStatus,
    lockActive: true,
    phase: patch.phase,
    failedStage: patch.failedStage ?? null,
    lastErrorCode: patch.lastErrorCode ? patch.lastErrorCode.slice(0, 128) : null,
    lastErrorMessage: patch.lastErrorMessage ? patch.lastErrorMessage.slice(0, 500) : null,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Deletes users/{uid}/accountDeletion/state ONLY after verifying /users/{uid} has been removed.
 * Security rules reject deleting this lock while /users/{uid} still exists.
 */
export async function deleteUidDeletionLockAfterUserRemoved(uid: string): Promise<void> {
  if (!db || !uid) return;
  const ref = doc(db, 'users', uid, 'accountDeletion', 'state');
  const existing = await getDocFromServer(ref);
  if (!existing.exists()) return;
  await deleteDoc(ref);
  const check = await getDocFromServer(ref);
  if (check.exists()) {
    throw new AccountDeletionStageError(
      'auth',
      'deletion-lock/delete-incomplete',
      'تعذر إزالة قفل حذف الحساب قبل إغلاق حساب المصادقة.'
    );
  }
}
