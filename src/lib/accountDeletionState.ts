export type DeletionStageKey =
  | 'reauth'
  | 'permissionCheck'
  | 'firestore'
  | 'storage'
  | 'auth'
  | 'localCleanup';

export type DeletionStageStatus = 'pending' | 'running' | 'succeeded' | 'failed';

export interface DeletionStageLogEntry {
  stage: DeletionStageKey;
  status: DeletionStageStatus;
  at: string;
  errorCode?: string;
  errorMessage?: string;
}

export type CloudDeletionLockStatus = 'in_progress' | 'failed' | 'cloud_deleted';

export interface AccountDeletionState {
  uid: string;
  email: string;
  status: 'in_progress' | 'failed' | 'completed';
  lockPath?: string;
  cloudLockStatus?: CloudDeletionLockStatus;
  authVerificationSource?: 'client_sdk' | null;
  startedAt: string;
  updatedAt: string;
  failedStage: DeletionStageKey | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  stages: Record<DeletionStageKey, DeletionStageStatus>;
  history: DeletionStageLogEntry[];
}

const DELETION_STATE_PREFIX = 'mindra:account_deletion_state:v1:';

export const DELETION_STAGE_LABELS: Record<DeletionStageKey, { ar: string; en: string }> = {
  reauth: {
    ar: 'التحقق من الهوية وإعادة المصادقة',
    en: 'Identity verification & re-authentication',
  },
  permissionCheck: {
    ar: 'تفعيل قفل الحذف والتحقق من الملكية',
    en: 'Deletion lock & ownership verification',
  },
  firestore: {
    ar: 'حذف بيانات Firestore السحابية',
    en: 'Cloud Firestore data deletion',
  },
  storage: {
    ar: 'التحقق من خلو الحساب من روابط Storage القديمة',
    en: 'Legacy Storage reference verification',
  },
  auth: {
    ar: 'حذف حساب المصادقة (Firebase Auth)',
    en: 'Firebase Authentication account deletion',
  },
  localCleanup: {
    ar: 'تنظيف والتحقق من بيانات المتصفح المحلية',
    en: 'Local browser storage & IndexedDB cleanup',
  },
};

export class AccountDeletionStageError extends Error {
  readonly stage: DeletionStageKey;
  readonly code: string;
  readonly state?: AccountDeletionState;

  constructor(
    stage: DeletionStageKey,
    code: string,
    message: string,
    state?: AccountDeletionState
  ) {
    super(message);
    this.name = 'AccountDeletionStageError';
    this.stage = stage;
    this.code = code;
    this.state = state;
  }
}

export function isAccountDeletionStateStorageKey(key: string): boolean {
  return key.startsWith(DELETION_STATE_PREFIX);
}

export function getDeletionStateStorageKey(uid: string): string {
  return `${DELETION_STATE_PREFIX}${uid}`;
}

export function getAccountDeletionLockDocPath(uid: string): string {
  return `users/${uid}/accountDeletion/state`;
}

export function createInitialAccountDeletionState(
  uid: string,
  email: string
): AccountDeletionState {
  const now = new Date().toISOString();
  return {
    uid,
    email,
    status: 'in_progress',
    lockPath: getAccountDeletionLockDocPath(uid),
    authVerificationSource: null,
    startedAt: now,
    updatedAt: now,
    failedStage: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    stages: {
      reauth: 'pending',
      permissionCheck: 'pending',
      firestore: 'pending',
      storage: 'pending',
      auth: 'pending',
      localCleanup: 'pending',
    },
    history: [],
  };
}

export interface CloudDeletionLockMirrorInput {
  uid: string;
  email?: string;
  status: CloudDeletionLockStatus;
  phase: DeletionStageKey;
  failedStage?: DeletionStageKey | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  startedAt?: string;
  updatedAt?: string;
}

export function toAccountDeletionStateFromLock(
  lock: CloudDeletionLockMirrorInput,
  existingLocal?: AccountDeletionState | null
): AccountDeletionState {
  const now = new Date().toISOString();
  const cloudDeleted = lock.status === 'cloud_deleted';
  const base = existingLocal && existingLocal.uid === lock.uid
    ? {
        ...existingLocal,
        stages: { ...existingLocal.stages },
        history: existingLocal.history.map((h) => ({ ...h })),
      }
    : createInitialAccountDeletionState(lock.uid, lock.email || '');

  base.lockPath = getAccountDeletionLockDocPath(lock.uid);
  base.cloudLockStatus = lock.status;
  base.status = lock.status === 'failed' || cloudDeleted ? 'failed' : 'in_progress';
  if (cloudDeleted || lock.phase !== 'reauth') {
    base.stages.reauth = 'succeeded';
  }
  base.stages.permissionCheck = 'succeeded';
  if (cloudDeleted) {
    base.stages.firestore = 'succeeded';
  }
  if (lock.phase === 'auth' && base.stages.storage === 'pending' && cloudDeleted) {
    base.stages.storage = 'succeeded';
  }
  if (lock.failedStage) {
    base.failedStage = lock.failedStage;
    base.stages[lock.failedStage] = 'failed';
  }
  if (lock.lastErrorCode !== undefined) {
    base.lastErrorCode = lock.lastErrorCode ?? null;
  }
  if (lock.lastErrorMessage !== undefined) {
    base.lastErrorMessage = lock.lastErrorMessage ?? null;
  }
  if (lock.startedAt) base.startedAt = lock.startedAt;
  base.updatedAt = lock.updatedAt || now;
  return base;
}

export function readAccountDeletionState(uid: string): AccountDeletionState | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(getDeletionStateStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AccountDeletionState>;
    if (!parsed || parsed.uid !== uid || !parsed.stages) return null;
    return parsed as AccountDeletionState;
  } catch {
    return null;
  }
}

function isQuotaExceededStorageError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof errObj.name === 'string' ? errObj.name : '';
  const msg = typeof errObj.message === 'string' ? errObj.message.toLowerCase() : '';
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    errObj.code === 22 ||
    errObj.code === 1014 ||
    msg.includes('quota')
  );
}

export function writeAccountDeletionState(
  state: AccountDeletionState,
  stageForError: DeletionStageKey = 'permissionCheck'
): void {
  if (!state.uid) {
    throw new AccountDeletionStageError(
      stageForError,
      'deletion-state/invalid-uid',
      'تعذر حفظ حالة حذف الحساب لعدم توفر معرّف المستخدم.'
    );
  }
  if (typeof window === 'undefined' || !window.localStorage) {
    throw new AccountDeletionStageError(
      stageForError,
      'deletion-state/storage-unavailable',
      'التخزين المحلي (LocalStorage) غير متاح لحفظ حالة استكمال حذف الحساب، تم إيقاف الحذف لحماية بياناتك.'
    );
  }

  const key = getDeletionStateStorageKey(state.uid);
  const boundedState: AccountDeletionState = {
    ...state,
    history: state.history.slice(-40),
  };
  const serialized = JSON.stringify(boundedState);

  try {
    window.localStorage.setItem(key, serialized);
  } catch (error) {
    if (isQuotaExceededStorageError(error)) {
      throw new AccountDeletionStageError(
        stageForError,
        'deletion-state/quota-exceeded',
        'مساحة التخزين المحلي ممتلئة (QuotaExceededError)، تعذر حفظ حالة استكمال حذف الحساب قبل تنفيذ الحذف.',
        boundedState
      );
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new AccountDeletionStageError(
      stageForError,
      'deletion-state/write-failed',
      `تعذر حفظ حالة استكمال حذف الحساب في المتصفح: ${detail}`,
      boundedState
    );
  }

  let readBackRaw: string | null = null;
  try {
    readBackRaw = window.localStorage.getItem(key);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new AccountDeletionStageError(
      stageForError,
      'deletion-state/readback-failed',
      `تعذر قراءة حالة حذف الحساب بعد كتابتها: ${detail}`,
      boundedState
    );
  }

  if (!readBackRaw) {
    throw new AccountDeletionStageError(
      stageForError,
      'deletion-state/readback-missing',
      'فشل التحقق من حفظ حالة حذف الحساب (تعذر قراءتها مجددًا)، تم إيقاف العملية قبل تنفيذ أي حذف.',
      boundedState
    );
  }

  try {
    const parsed = JSON.parse(readBackRaw) as Partial<AccountDeletionState>;
    const stagesMatch =
      Boolean(parsed.stages) &&
      JSON.stringify(parsed.stages) === JSON.stringify(boundedState.stages);
    if (
      parsed.uid !== boundedState.uid ||
      parsed.status !== boundedState.status ||
      parsed.updatedAt !== boundedState.updatedAt ||
      !stagesMatch
    ) {
      throw new AccountDeletionStageError(
        stageForError,
        'deletion-state/readback-mismatch',
        'البيانات المقروءة لحالة حذف الحساب لا تطابق الحالة المحفوظة، تم إيقاف العملية قبل تنفيذ أي حذف.',
        boundedState
      );
    }
  } catch (error) {
    if (error instanceof AccountDeletionStageError) throw error;
    throw new AccountDeletionStageError(
      stageForError,
      'deletion-state/readback-corrupt',
      'تعذر تحليل حالة حذف الحساب بعد حفظها، تم إيقاف العملية قبل تنفيذ أي حذف.',
      boundedState
    );
  }
}

export function tryWriteAccountDeletionState(
  state: AccountDeletionState,
  stageForError: DeletionStageKey = 'permissionCheck'
): boolean {
  try {
    writeAccountDeletionState(state, stageForError);
    return true;
  } catch {
    return false;
  }
}

export function isRecoverableAccountDeletionState(
  state: Partial<AccountDeletionState> | null | undefined
): state is AccountDeletionState {
  if (!state || !state.uid || state.status === 'completed' || !state.stages) {
    return false;
  }
  if (state.stages.localCleanup === 'succeeded') {
    return false;
  }
  return (
    state.cloudLockStatus === 'cloud_deleted' ||
    state.stages.auth === 'succeeded' ||
    state.stages.auth === 'running' ||
    state.stages.firestore === 'succeeded' ||
    state.stages.permissionCheck === 'succeeded'
  );
}

export function clearAccountDeletionState(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.removeItem(getDeletionStateStorageKey(uid));
  } catch {
    // Ignore storage errors
  }
}

export function findPendingLocalCleanupDeletionState(): AccountDeletionState | null {
  if (typeof window === 'undefined') return null;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(DELETION_STATE_PREFIX)) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<AccountDeletionState>;
      if (
        parsed &&
        parsed.uid &&
        parsed.status !== 'completed' &&
        parsed.stages?.auth === 'succeeded' &&
        parsed.stages?.localCleanup !== 'succeeded'
      ) {
        return parsed as AccountDeletionState;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function findRecoverableAccountDeletionState(): AccountDeletionState | null {
  if (typeof window === 'undefined') return null;
  try {
    let fallback: AccountDeletionState | null = null;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(DELETION_STATE_PREFIX)) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<AccountDeletionState>;
      if (!isRecoverableAccountDeletionState(parsed)) continue;
      if (parsed.stages.auth === 'succeeded') {
        return parsed;
      }
      if (!fallback) {
        fallback = parsed;
      }
    }
    return fallback;
  } catch {
    return null;
  }
}

export function clearAllAccountDeletionStates(): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(DELETION_STATE_PREFIX)) {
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
