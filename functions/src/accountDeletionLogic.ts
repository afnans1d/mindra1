import crypto from 'node:crypto';

export type DeletionStageKey =
  | 'reauth'
  | 'permissionCheck'
  | 'firestore'
  | 'storage'
  | 'auth'
  | 'localCleanup';

export type DeletionStageStatus = 'pending' | 'running' | 'succeeded' | 'failed';

export type ServerDeletionRecordStatus =
  | 'in_progress'
  | 'failed'
  | 'auth_verified_deleted'
  | 'closed';

export interface ServerDeletionHistoryEntry {
  stage: DeletionStageKey;
  status: DeletionStageStatus;
  at: string;
  actor: 'server';
  errorCode?: string;
  errorMessage?: string;
}

export interface ServerAccountDeletionRecord {
  operationId: string;
  uid: string;
  email: string;
  emailHash: string;
  status: ServerDeletionRecordStatus;
  stages: Record<DeletionStageKey, DeletionStageStatus>;
  authVerificationSource: 'admin_sdk' | null;
  authVerifiedDeletedAt: string | null;
  challengeTokenHash: string;
  closedAt: string | null;
  closureNonce: string | null;
  startedAt: string;
  updatedAt: string;
  failedStage: DeletionStageKey | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  history: ServerDeletionHistoryEntry[];
}

export type PublicAccountDeletionRecord = Omit<ServerAccountDeletionRecord, 'challengeTokenHash'>;

export interface AccountDeletionLockDoc {
  lockType: 'uid' | 'email';
  activeOperationId: string;
  uid: string;
  emailHash: string;
  updatedAt: string;
}

export interface CallerAuthContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  authTimeSec?: number;
}

export interface ServerUserDocSummary {
  accountStatus?: string;
  licenseType?: string;
  licenseStatus?: string;
}

export type ServerDeletionErrorCode =
  | 'unauthenticated'
  | 'permission-denied'
  | 'failed-precondition'
  | 'invalid-argument'
  | 'not-found'
  | 'resource-exhausted'
  | 'internal';

export class ServerDeletionError extends Error {
  readonly code: ServerDeletionErrorCode;
  readonly reason: string;

  constructor(code: ServerDeletionErrorCode, reason: string, message: string) {
    super(message);
    this.name = 'ServerDeletionError';
    this.code = code;
    this.reason = reason;
  }
}

export interface ServerDeletionTransaction {
  getRecord(operationId: string): Promise<ServerAccountDeletionRecord | null>;
  setRecord(record: ServerAccountDeletionRecord): Promise<void>;
  getLock(lockKey: string): Promise<AccountDeletionLockDoc | null>;
  setLock(lockKey: string, lock: AccountDeletionLockDoc): Promise<void>;
  deleteLock(lockKey: string): Promise<void>;
}

export interface ServerDeletionStore {
  getUserProfile(uid: string): Promise<ServerUserDocSummary | null>;
  deleteAllUserCloudData(uid: string): Promise<void>;
  hasRemainingUserCloudData?(uid: string): Promise<boolean>;
  getLock(lockKey: string): Promise<AccountDeletionLockDoc | null>;
  getRecord(operationId: string): Promise<ServerAccountDeletionRecord | null>;
  consumePreAuthRateLimit?(params: {
    callerKey: string;
    emailHash?: string;
    nowMs: number;
    callerWindowMs: number;
    emailWindowMs: number;
    maxCallerRequests: number;
    maxEmailRequests: number;
  }): Promise<{ allowed: boolean; retryAfterSec?: number }>;
  runTransaction<T>(fn: (tx: ServerDeletionTransaction) => Promise<T>): Promise<T>;
}

export interface ServerAuthAdmin {
  getUser(uid: string): Promise<{ uid: string; email?: string; emailVerified?: boolean } | null>;
  getUserByEmail(email: string): Promise<{ uid: string; email?: string } | null>;
  deleteUser(uid: string): Promise<void>;
  markUserDeletionPending?(uid: string, pending: boolean): Promise<void>;
}

export interface ServerStorageAdmin {
  deleteAllUserFiles(uid: string): Promise<void>;
  hasRemainingUserFiles?(uid: string): Promise<boolean>;
}

export interface RateLimitCallableRequestLike {
  auth?: { uid?: string } | null;
  rawRequest?: {
    ip?: string;
    socket?: { remoteAddress?: string };
    headers?: Record<string, string | string[] | undefined>;
  };
}

export interface PreAuthRateLimitConfig {
  callerWindowMs?: number;
  emailWindowMs?: number;
  maxCallerRequests?: number;
  maxEmailRequests?: number;
}

export interface ServerDeletionServiceDeps {
  store: ServerDeletionStore;
  authAdmin: ServerAuthAdmin;
  storageAdmin: ServerStorageAdmin;
  now?: () => Date;
  randomBytes?: (size: number) => Buffer;
  randomUuid?: () => string;
  recentLoginWindowSec?: number;
  preAuthRateLimit?: PreAuthRateLimitConfig;
}

export const PRIMARY_OWNER_EMAIL = 'afnanva59@gmail.com';
const DEFAULT_RECENT_LOGIN_WINDOW_SEC = 5 * 60;
const DEFAULT_CALLER_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_EMAIL_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_CALLER_PREAUTH_REQUESTS = 10;
const DEFAULT_MAX_EMAIL_PREAUTH_REQUESTS = 15;

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function hashEmail(email: string): string {
  const normalized = normalizeEmail(email);
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function extractCallerRateLimitKey(request: RateLimitCallableRequestLike): string {
  if (request.auth?.uid) {
    return sha256Hex(`uid:${request.auth.uid}`);
  }
  const rawReq = request.rawRequest;
  // Never trust client-supplied x-forwarded-for headers for rate limiting; rely only on
  // the platform-resolved IP or TCP peer address, falling back to a single deterministic bucket.
  const rawIp =
    (typeof rawReq?.ip === 'string' && rawReq.ip.trim()) ||
    (typeof rawReq?.socket?.remoteAddress === 'string' && rawReq.socket.remoteAddress.trim()) ||
    'missing-ip';
  return sha256Hex(`ip:${rawIp}`);
}

export function uidLockKey(uid: string): string {
  return `uid_${uid}`;
}

export function emailLockKey(emailHash: string): string {
  return `email_${emailHash}`;
}

export function isAdminEmail(email: string | undefined | null): boolean {
  return normalizeEmail(email || '') === PRIMARY_OWNER_EMAIL;
}

export function isProfileApprovedAndLicensed(
  profile: ServerUserDocSummary | null | undefined
): boolean {
  if (!profile) return false;
  return (
    profile.accountStatus === 'approved' &&
    profile.licenseType === 'lifetime' &&
    profile.licenseStatus === 'active'
  );
}

export function isApprovedAndLicensedServerProfile(
  profile: ServerUserDocSummary | null,
  email: string,
  emailVerified: boolean
): boolean {
  if (isAdminEmail(email)) {
    return emailVerified;
  }
  if (!profile) {
    // User without a /users/{uid} doc only has Auth-level state (no approved/rejected/suspended profile)
    return true;
  }
  // Account status & license verification is independent of emailVerified so rejected/suspended/pending
  // accounts can never bypass restrictions when emailVerified is false, while still requiring verified email for cloud deletion.
  return isProfileApprovedAndLicensed(profile) && emailVerified;
}

export function sanitizeRecord(record: ServerAccountDeletionRecord): PublicAccountDeletionRecord {
  const { challengeTokenHash: _hidden, ...rest } = record;
  return {
    ...rest,
    stages: { ...rest.stages },
    history: rest.history.map((h) => ({ ...h })),
  };
}

function timingSafeHexMatch(rawToken: string, expectedSha256Hex: string): boolean {
  if (!rawToken || !expectedSha256Hex) return false;
  const candidateHex = sha256Hex(rawToken);
  const a = Buffer.from(candidateHex, 'hex');
  const b = Buffer.from(expectedSha256Hex, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createServerDeletionService(deps: ServerDeletionServiceDeps) {
  const now = deps.now ?? (() => new Date());
  const randomBytes = deps.randomBytes ?? ((size: number) => crypto.randomBytes(size));
  const randomUuid = deps.randomUuid ?? (() => crypto.randomUUID());
  const recentWindowSec = deps.recentLoginWindowSec ?? DEFAULT_RECENT_LOGIN_WINDOW_SEC;
  const callerWindowMs =
    deps.preAuthRateLimit?.callerWindowMs ?? DEFAULT_CALLER_RATE_LIMIT_WINDOW_MS;
  const emailWindowMs =
    deps.preAuthRateLimit?.emailWindowMs ?? DEFAULT_EMAIL_RATE_LIMIT_WINDOW_MS;
  const maxCallerRequests =
    deps.preAuthRateLimit?.maxCallerRequests ?? DEFAULT_MAX_CALLER_PREAUTH_REQUESTS;
  const maxEmailRequests =
    deps.preAuthRateLimit?.maxEmailRequests ?? DEFAULT_MAX_EMAIL_PREAUTH_REQUESTS;
  const memoryCallerBuckets = new Map<string, number[]>();
  const memoryEmailBuckets = new Map<string, number[]>();

  function issueRecoveryToken(): { recoveryToken: string; challengeTokenHash: string } {
    const recoveryToken = randomBytes(32).toString('hex');
    return {
      recoveryToken,
      challengeTokenHash: sha256Hex(recoveryToken),
    };
  }

  function isAuthorizedForRecord(
    caller: CallerAuthContext | null,
    record: ServerAccountDeletionRecord,
    recoveryToken?: string
  ): boolean {
    if (caller && caller.uid === record.uid) {
      return true;
    }
    if (
      caller &&
      caller.emailVerified &&
      caller.email &&
      hashEmail(caller.email) === record.emailHash
    ) {
      return true;
    }
    if (recoveryToken && timingSafeHexMatch(recoveryToken, record.challengeTokenHash)) {
      return true;
    }
    return false;
  }

  async function resolveAndCheckAuthAbsence(uid: string): Promise<boolean> {
    const existingUser = await deps.authAdmin.getUser(uid);
    return existingUser === null;
  }

  async function startAccountDeletion(caller: CallerAuthContext | null): Promise<{
    record: PublicAccountDeletionRecord;
    recoveryToken: string;
  }> {
    if (!caller || !caller.uid) {
      throw new ServerDeletionError(
        'unauthenticated',
        'auth/unauthenticated',
        'يجب تسجيل الدخول قبل بدء حذف الحساب.'
      );
    }

    const nowDate = now();
    const nowIso = nowDate.toISOString();
    const nowSec = Math.floor(nowDate.getTime() / 1000);

    if (typeof caller.authTimeSec === 'number' && nowSec - caller.authTimeSec > recentWindowSec) {
      throw new ServerDeletionError(
        'failed-precondition',
        'auth/requires-recent-login',
        'لأسباب أمنية، يرجى إعادة المصادقة حديثًا قبل بدء حذف الحساب.'
      );
    }

    const authUser = await deps.authAdmin.getUser(caller.uid);
    if (!authUser) {
      throw new ServerDeletionError(
        'not-found',
        'auth/user-not-found',
        'حساب المصادقة غير موجود على الخادم.'
      );
    }

    const resolvedEmail = normalizeEmail(authUser.email || caller.email || '');
    const emailVerified = Boolean(authUser.emailVerified ?? caller.emailVerified);
    const eHash = resolvedEmail ? hashEmail(resolvedEmail) : '';

    // Always inspect /users/{uid} regardless of emailVerified so rejected, suspended, revoked,
    // or pending accounts can never bypass approval/license checks when emailVerified is false.
    const userDoc = await deps.store.getUserProfile(caller.uid);
    if (userDoc && !isApprovedAndLicensedServerProfile(userDoc, resolvedEmail, emailVerified)) {
      throw new ServerDeletionError(
        'permission-denied',
        'permission-denied',
        'حسابك لا يملك صلاحية حذف البيانات السحابية حاليًا (الحساب غير مفعّل أو مرفوض/موقوف)، وتظل بياناتك محفوظة كما هي.'
      );
    }

    const { recoveryToken, challengeTokenHash } = issueRecoveryToken();

    const resultRecord = await deps.store.runTransaction(async (tx) => {
      const uLock = await tx.getLock(uidLockKey(caller.uid));
      const eLock = eHash ? await tx.getLock(emailLockKey(eHash)) : null;
      const existingOpId = uLock?.activeOperationId || eLock?.activeOperationId || null;

      if (existingOpId) {
        const existingRecord = await tx.getRecord(existingOpId);
        if (existingRecord && existingRecord.status !== 'closed') {
          if (existingRecord.uid !== caller.uid) {
            throw new ServerDeletionError(
              'failed-precondition',
              'auth/unresolved-deletion-state',
              'توجد عملية حذف سابقة غير محسومة مرتبطة بهذا البريد الإلكتروني. يجب حسمها وإغلاقها أولًا.'
            );
          }

          const updatedExisting: ServerAccountDeletionRecord = {
            ...existingRecord,
            challengeTokenHash,
            updatedAt: nowIso,
            history: [
              ...existingRecord.history.slice(-39),
              {
                stage: 'reauth',
                status: 'succeeded',
                at: nowIso,
                actor: 'server',
                errorMessage: 'Resumed existing unresolved server deletion operation',
              },
            ],
          };
          await tx.setRecord(updatedExisting);
          return updatedExisting;
        }
      }

      const operationId = `del_${caller.uid}_${randomUuid().replace(/-/g, '')}`;
      const newRecord: ServerAccountDeletionRecord = {
        operationId,
        uid: caller.uid,
        email: resolvedEmail,
        emailHash: eHash,
        status: 'in_progress',
        stages: {
          reauth: 'succeeded',
          permissionCheck: 'succeeded',
          firestore: 'pending',
          storage: 'pending',
          auth: 'pending',
          localCleanup: 'pending',
        },
        authVerificationSource: null,
        authVerifiedDeletedAt: null,
        challengeTokenHash,
        closedAt: null,
        closureNonce: null,
        startedAt: nowIso,
        updatedAt: nowIso,
        failedStage: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        history: [
          { stage: 'reauth', status: 'succeeded', at: nowIso, actor: 'server' },
          { stage: 'permissionCheck', status: 'succeeded', at: nowIso, actor: 'server' },
        ],
      };

      await tx.setRecord(newRecord);
      await tx.setLock(uidLockKey(caller.uid), {
        lockType: 'uid',
        activeOperationId: operationId,
        uid: caller.uid,
        emailHash: eHash,
        updatedAt: nowIso,
      });
      if (eHash) {
        await tx.setLock(emailLockKey(eHash), {
          lockType: 'email',
          activeOperationId: operationId,
          uid: caller.uid,
          emailHash: eHash,
          updatedAt: nowIso,
        });
      }
      return newRecord;
    });

    await deps.authAdmin.markUserDeletionPending?.(caller.uid, true);

    return {
      record: sanitizeRecord(resultRecord),
      recoveryToken,
    };
  }

  async function executeServerCloudDataDeletion(
    caller: CallerAuthContext | null,
    params: { operationId: string }
  ): Promise<{ record: PublicAccountDeletionRecord }> {
    if (!caller || !caller.uid) {
      throw new ServerDeletionError(
        'unauthenticated',
        'auth/unauthenticated',
        'يجب تسجيل الدخول لتنفيذ حذف البيانات السحابية.'
      );
    }
    if (!params.operationId) {
      throw new ServerDeletionError(
        'invalid-argument',
        'deletion/missing-operation-id',
        'معرّف عملية الحذف مطلوب.'
      );
    }

    const current = await deps.store.getRecord(params.operationId);
    if (!current) {
      throw new ServerDeletionError('not-found', 'deletion/not-found', 'سجل عملية الحذف غير موجود.');
    }
    if (current.uid !== caller.uid) {
      throw new ServerDeletionError(
        'permission-denied',
        'permission-denied',
        'لا تملك صلاحية تعديل سجل حذف لمستخدم آخر.'
      );
    }
    if (current.status === 'closed') {
      throw new ServerDeletionError(
        'failed-precondition',
        'deletion-record/already-closed',
        'سجل عملية الحذف مغلق بالفعل ولا يمكن إعادة استخدامه.'
      );
    }

    async function markCloudStageFailure(
      stage: 'firestore' | 'storage',
      err: unknown
    ): Promise<never> {
      const failIso = now().toISOString();
      const reason =
        err instanceof ServerDeletionError
          ? err.reason
          : stage === 'firestore'
            ? 'firestore/delete-incomplete'
            : 'storage/delete-incomplete';
      const message =
        err instanceof Error
          ? err.message
          : stage === 'firestore'
            ? 'تعذر إتمام حذف بيانات Firestore بالكامل.'
            : 'تعذر إتمام حذف ملفات Storage بالكامل.';

      await deps.store.runTransaction(async (tx) => {
        const latest = await tx.getRecord(params.operationId);
        if (!latest || latest.status === 'closed') {
          return;
        }
        await tx.setRecord({
          ...latest,
          status: 'failed',
          stages: {
            ...latest.stages,
            [stage]: 'failed',
          },
          failedStage: stage,
          lastErrorCode: reason,
          lastErrorMessage: message,
          updatedAt: failIso,
          history: [
            ...latest.history.slice(-39),
            {
              stage,
              status: 'failed',
              at: failIso,
              actor: 'server',
              errorCode: reason,
              errorMessage: message,
            },
          ],
        });
      });

      if (err instanceof ServerDeletionError) {
        throw err;
      }
      throw new ServerDeletionError('internal', reason, message);
    }

    if (current.stages.firestore !== 'succeeded') {
      try {
        await deps.store.deleteAllUserCloudData(current.uid);
      } catch (err) {
        await markCloudStageFailure('firestore', err);
      }
    }
    if (current.stages.storage !== 'succeeded') {
      try {
        await deps.storageAdmin.deleteAllUserFiles(current.uid);
      } catch (err) {
        await markCloudStageFailure('storage', err);
      }
    }

    const nowIso = now().toISOString();
    const updated = await deps.store.runTransaction(async (tx) => {
      const latest = await tx.getRecord(params.operationId);
      if (!latest || latest.status === 'closed') {
        throw new ServerDeletionError(
          'failed-precondition',
          'deletion-record/already-closed',
          'سجل عملية الحذف مغلق بالفعل.'
        );
      }

      const nextStages = { ...latest.stages };
      const history = [...latest.history];
      if (nextStages.firestore !== 'succeeded') {
        nextStages.firestore = 'succeeded';
        history.push({ stage: 'firestore', status: 'succeeded', at: nowIso, actor: 'server' });
      }
      if (nextStages.storage !== 'succeeded') {
        nextStages.storage = 'succeeded';
        history.push({ stage: 'storage', status: 'succeeded', at: nowIso, actor: 'server' });
      }
      if (nextStages.auth !== 'succeeded') {
        nextStages.auth = 'running';
        history.push({ stage: 'auth', status: 'running', at: nowIso, actor: 'server' });
      }

      const nextRecord: ServerAccountDeletionRecord = {
        ...latest,
        status: latest.status === 'auth_verified_deleted' ? latest.status : 'in_progress',
        stages: nextStages,
        updatedAt: nowIso,
        failedStage: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        history: history.slice(-40),
      };
      await tx.setRecord(nextRecord);
      return nextRecord;
    });

    return { record: sanitizeRecord(updated) };
  }

  async function verifyAccountDeletionAuthStatus(
    caller: CallerAuthContext | null,
    params: { operationId: string; recoveryToken?: string }
  ): Promise<{
    verifiedDeleted: boolean;
    authStillExists: boolean;
    record: PublicAccountDeletionRecord;
  }> {
    if (!params.operationId) {
      throw new ServerDeletionError(
        'invalid-argument',
        'deletion/missing-operation-id',
        'معرّف عملية الحذف مطلوب.'
      );
    }

    const initial = await deps.store.getRecord(params.operationId);
    if (!initial) {
      throw new ServerDeletionError('not-found', 'deletion/not-found', 'سجل عملية الحذف غير موجود.');
    }
    if (initial.status === 'closed') {
      throw new ServerDeletionError(
        'failed-precondition',
        'deletion-record/already-closed',
        'سجل عملية الحذف مغلق بالفعل ولا يمكن إعادة استخدامه.'
      );
    }
    if (!isAuthorizedForRecord(caller, initial, params.recoveryToken)) {
      throw new ServerDeletionError(
        'permission-denied',
        'permission-denied',
        'لا تملك صلاحية التحقق من سجل الحذف هذا.'
      );
    }

    const isDeletedOnServer = await resolveAndCheckAuthAbsence(initial.uid);
    const nowIso = now().toISOString();

    if (!isDeletedOnServer) {
      const updatedStillExists = await deps.store.runTransaction(async (tx) => {
        const latest = await tx.getRecord(params.operationId);
        if (!latest || latest.status === 'closed') {
          throw new ServerDeletionError(
            'failed-precondition',
            'deletion-record/already-closed',
            'سجل عملية الحذف مغلق بالفعل.'
          );
        }
        const nextRecord: ServerAccountDeletionRecord = {
          ...latest,
          status: 'failed',
          stages: {
            ...latest.stages,
            auth: 'failed',
          },
          authVerificationSource: null,
          authVerifiedDeletedAt: null,
          failedStage: 'auth',
          lastErrorCode: 'auth/account-still-exists',
          lastErrorMessage:
            'حساب Firebase Auth لا يزال موجودًا على الخادم ولم يُحذف بعد؛ أعد المصادقة لاستكمال الحذف.',
          updatedAt: nowIso,
          history: [
            ...latest.history.slice(-39),
            {
              stage: 'auth',
              status: 'failed',
              at: nowIso,
              actor: 'server',
              errorCode: 'auth/account-still-exists',
              errorMessage: 'Admin SDK confirmed Auth UID still exists',
            },
          ],
        };
        await tx.setRecord(nextRecord);
        return nextRecord;
      });

      return {
        verifiedDeleted: false,
        authStillExists: true,
        record: sanitizeRecord(updatedStillExists),
      };
    }

    // Safety net: confirm zero orphan Firestore / Storage remnants remain for the deleted UID
    await deps.store.deleteAllUserCloudData(initial.uid);
    await deps.storageAdmin.deleteAllUserFiles(initial.uid);

    const updatedDeleted = await deps.store.runTransaction(async (tx) => {
      const latest = await tx.getRecord(params.operationId);
      if (!latest || latest.status === 'closed') {
        throw new ServerDeletionError(
          'failed-precondition',
          'deletion-record/already-closed',
          'سجل عملية الحذف مغلق بالفعل.'
        );
      }

      const nextRecord: ServerAccountDeletionRecord = {
        ...latest,
        status: 'auth_verified_deleted',
        stages: {
          ...latest.stages,
          firestore: 'succeeded',
          storage: 'succeeded',
          auth: 'succeeded',
        },
        authVerificationSource: 'admin_sdk',
        authVerifiedDeletedAt: latest.authVerifiedDeletedAt || nowIso,
        failedStage: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        updatedAt: nowIso,
        history: [
          ...latest.history.slice(-39),
          {
            stage: 'auth',
            status: 'succeeded',
            at: nowIso,
            actor: 'server',
            errorMessage: 'Authoritatively verified Auth user deletion via Firebase Admin SDK',
          },
        ],
      };
      await tx.setRecord(nextRecord);
      return nextRecord;
    });

    return {
      verifiedDeleted: true,
      authStillExists: false,
      record: sanitizeRecord(updatedDeleted),
    };
  }

  async function finalizeAndCloseAccountDeletion(
    caller: CallerAuthContext | null,
    params: { operationId: string; recoveryToken?: string }
  ): Promise<{ closed: boolean; record: PublicAccountDeletionRecord }> {
    if (!params.operationId) {
      throw new ServerDeletionError(
        'invalid-argument',
        'deletion/missing-operation-id',
        'معرّف عملية الحذف مطلوب.'
      );
    }

    const current = await deps.store.getRecord(params.operationId);
    if (!current) {
      throw new ServerDeletionError('not-found', 'deletion/not-found', 'سجل عملية الحذف غير موجود.');
    }
    if (current.status === 'closed') {
      throw new ServerDeletionError(
        'failed-precondition',
        'deletion-record/already-closed',
        'تم إغلاق سجل عملية الحذف مسبقًا ولا يمكن إعادة استخدامه.'
      );
    }
    if (!isAuthorizedForRecord(caller, current, params.recoveryToken)) {
      throw new ServerDeletionError(
        'permission-denied',
        'permission-denied',
        'لا تملك صلاحية إغلاق سجل الحذف هذا.'
      );
    }
    if (
      current.status !== 'auth_verified_deleted' ||
      current.stages.auth !== 'succeeded' ||
      current.authVerificationSource !== 'admin_sdk' ||
      !current.authVerifiedDeletedAt ||
      current.stages.firestore !== 'succeeded' ||
      current.stages.storage !== 'succeeded'
    ) {
      throw new ServerDeletionError(
        'failed-precondition',
        'auth/verification-required-signed-out',
        'لا يمكن إغلاق سجل الحذف قبل التحقق الخادمي الموثوق عبر Firebase Admin SDK من حذف الحساب والبيانات.'
      );
    }

    if (deps.store.hasRemainingUserCloudData) {
      const stillHasCloudData = await deps.store.hasRemainingUserCloudData(current.uid);
      if (stillHasCloudData) {
        throw new ServerDeletionError(
          'failed-precondition',
          'firestore/delete-incomplete',
          'لا يمكن إغلاق سجل الحذف أو إزالة الأقفال لبقاء بيانات مرتبطة بالحساب في Firestore.'
        );
      }
    }

    if (deps.storageAdmin.hasRemainingUserFiles) {
      const stillHasStorageFiles = await deps.storageAdmin.hasRemainingUserFiles(current.uid);
      if (stillHasStorageFiles) {
        throw new ServerDeletionError(
          'failed-precondition',
          'storage/delete-incomplete',
          'لا يمكن إغلاق سجل الحذف أو إزالة الأقفال لبقاء ملفات مرتبطة بالحساب في Storage.'
        );
      }
    }

    // Re-confirm via Admin SDK that neither UID nor email currently holds a stray active Auth record
    const uidAbsent = await resolveAndCheckAuthAbsence(current.uid);
    if (!uidAbsent) {
      throw new ServerDeletionError(
        'failed-precondition',
        'auth/account-still-exists',
        'لا يزال حساب المصادقة موجودًا على الخادم، تم رفض إغلاق سجل الحذف.'
      );
    }
    if (current.email) {
      const emailOwner = await deps.authAdmin.getUserByEmail(current.email);
      if (emailOwner) {
        throw new ServerDeletionError(
          'failed-precondition',
          'auth/account-still-exists',
          'لا يزال يوجد حساب مصادقة نشط بنفس البريد الإلكتروني، تم رفض إغلاق سجل الحذف.'
        );
      }
    }

    const nowIso = now().toISOString();
    const closureNonce = randomUuid();

    const closedRecord = await deps.store.runTransaction(async (tx) => {
      // Phase 1: Execute ALL Firestore transaction reads before ANY write or delete
      const latest = await tx.getRecord(params.operationId);
      const uLockKey = latest ? uidLockKey(latest.uid) : '';
      const eLockKey = latest?.emailHash ? emailLockKey(latest.emailHash) : '';
      const uLock = uLockKey ? await tx.getLock(uLockKey) : null;
      const eLock = eLockKey ? await tx.getLock(eLockKey) : null;

      // Phase 2: Re-verify record existence, ownership, and all closure preconditions
      if (!latest || latest.status === 'closed') {
        throw new ServerDeletionError(
          'failed-precondition',
          'deletion-record/already-closed',
          'تم إغلاق سجل عملية الحذف مسبقًا.'
        );
      }
      if (!isAuthorizedForRecord(caller, latest, params.recoveryToken)) {
        throw new ServerDeletionError(
          'permission-denied',
          'permission-denied',
          'لا تملك صلاحية إغلاق سجل الحذف هذا.'
        );
      }
      if (
        latest.status !== 'auth_verified_deleted' ||
        latest.stages.auth !== 'succeeded' ||
        latest.authVerificationSource !== 'admin_sdk' ||
        !latest.authVerifiedDeletedAt ||
        latest.stages.firestore !== 'succeeded' ||
        latest.stages.storage !== 'succeeded'
      ) {
        throw new ServerDeletionError(
          'failed-precondition',
          'auth/verification-required-signed-out',
          'حالة سجل الحذف غير مؤهلة للإغلاق.'
        );
      }

      if (!uLock || uLock.activeOperationId !== latest.operationId || uLock.uid !== latest.uid) {
        throw new ServerDeletionError(
          'failed-precondition',
          'deletion-lock/uid-mismatch',
          'قفل المستخدم النشط مفقود أو لا يطابق عملية الحذف الحالية؛ تم رفض إغلاق سجل الحذف.'
        );
      }
      if (
        eLockKey &&
        (!eLock || eLock.activeOperationId !== latest.operationId || eLock.emailHash !== latest.emailHash)
      ) {
        throw new ServerDeletionError(
          'failed-precondition',
          'deletion-lock/email-mismatch',
          'قفل البريد الإلكتروني النشط مفقود أو لا يطابق عملية الحذف الحالية؛ تم رفض إغلاق سجل الحذف.'
        );
      }

      const nextRecord: ServerAccountDeletionRecord = {
        ...latest,
        status: 'closed',
        stages: {
          ...latest.stages,
          localCleanup: 'succeeded',
        },
        challengeTokenHash: '', // Permanently invalidate recovery token so it can never be replayed
        closedAt: nowIso,
        closureNonce,
        updatedAt: nowIso,
        failedStage: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        history: [
          ...latest.history.slice(-39),
          {
            stage: 'localCleanup',
            status: 'succeeded',
            at: nowIso,
            actor: 'server',
            errorMessage: `Closed deletion record cleanly (nonce=${closureNonce})`,
          },
        ],
      };

      // Phase 3: Execute ALL writes and lock deletions only after all reads, lock checks & preconditions pass
      await tx.setRecord(nextRecord);
      await tx.deleteLock(uLockKey);
      if (eLockKey) {
        await tx.deleteLock(eLockKey);
      }

      return nextRecord;
    });

    await deps.authAdmin.markUserDeletionPending?.(closedRecord.uid, false).catch(() => {});

    return {
      closed: true,
      record: sanitizeRecord(closedRecord),
    };
  }

  function consumeMemoryBucket(
    map: Map<string, number[]>,
    key: string,
    nowMs: number,
    windowMs: number,
    maxRequests: number
  ): boolean {
    const cutoff = nowMs - windowMs;
    const recent = (map.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      map.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    map.set(key, recent);
    return true;
  }

  async function enforcePreAuthRateLimit(callerKey: string, emailHash?: string): Promise<void> {
    const nowMs = now().getTime();
    if (deps.store.consumePreAuthRateLimit) {
      const rateResult = await deps.store.consumePreAuthRateLimit({
        callerKey,
        emailHash,
        nowMs,
        callerWindowMs,
        emailWindowMs,
        maxCallerRequests,
        maxEmailRequests,
      });
      if (!rateResult.allowed) {
        throw new ServerDeletionError(
          'resource-exhausted',
          'rate-limit/too-many-requests',
          'تم تجاوز الحد المسموح به من محاولات التحقق. يرجى الانتظار قليلًا ثم المحاولة مجددًا.'
        );
      }
      return;
    }

    const callerOk = consumeMemoryBucket(
      memoryCallerBuckets,
      callerKey,
      nowMs,
      callerWindowMs,
      maxCallerRequests
    );
    const emailOk =
      !callerOk || !emailHash
        ? callerOk
        : consumeMemoryBucket(
            memoryEmailBuckets,
            emailHash,
            nowMs,
            emailWindowMs,
            maxEmailRequests
          );

    if (!callerOk || !emailOk) {
      throw new ServerDeletionError(
        'resource-exhausted',
        'rate-limit/too-many-requests',
        'تم تجاوز الحد المسموح به من محاولات التحقق. يرجى الانتظار قليلًا ثم المحاولة مجددًا.'
      );
    }
  }

  async function checkPreAuthDeletionLock(params: {
    email: string;
    callerRateLimitKey?: string;
  }): Promise<{
    blocked: boolean;
    message?: string;
  }> {
    const callerKey = (params.callerRateLimitKey || 'anonymous').slice(0, 128);
    const normalized = normalizeEmail(params.email || '');
    const looksLikeValidEmail =
      normalized.length >= 3 &&
      normalized.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
    const eHash = looksLikeValidEmail ? hashEmail(normalized) : undefined;

    await enforcePreAuthRateLimit(callerKey, eHash);

    if (!eHash) {
      return { blocked: false };
    }

    const lock = await deps.store.getLock(emailLockKey(eHash));
    if (!lock) {
      return { blocked: false };
    }
    const record = await deps.store.getRecord(lock.activeOperationId);
    if (!record || record.status === 'closed') {
      return { blocked: false };
    }

    // Minimal pre-auth response: do NOT disclose status, stages, updatedAt, uid, or operationId
    return {
      blocked: true,
      message:
        'لا يمكن متابعة إنشاء الحساب بهذا البريد الإلكتروني حاليًا لوجود معالجة حساب سابقة غير محسومة.',
    };
  }

  async function inspectAuthenticatedAccountDeletionStatus(caller: CallerAuthContext | null): Promise<{
    hasUnresolvedDeletion: boolean;
    action?: 'resume_existing_uid' | 'blocked_duplicate_account';
    duplicateAuthDeleted?: boolean;
    record?: PublicAccountDeletionRecord;
    recoveryToken?: string;
    message?: string;
  }> {
    if (!caller || !caller.uid) {
      throw new ServerDeletionError(
        'unauthenticated',
        'auth/unauthenticated',
        'يلزم تسجيل الدخول للتحقق من حالة الحذف.'
      );
    }

    const normalizedEmail = normalizeEmail(caller.email || '');
    const eHash = normalizedEmail ? hashEmail(normalizedEmail) : '';

    const uLock = await deps.store.getLock(uidLockKey(caller.uid));
    const eLock = !uLock && eHash ? await deps.store.getLock(emailLockKey(eHash)) : null;
    const activeLock = uLock || eLock;

    if (!activeLock) {
      return { hasUnresolvedDeletion: false };
    }

    const record = await deps.store.getRecord(activeLock.activeOperationId);
    if (!record || record.status === 'closed') {
      return { hasUnresolvedDeletion: false };
    }

    const nowIso = now().toISOString();
    const originalUidDeleted = await resolveAndCheckAuthAbsence(record.uid);

    // Case A: Same UID resuming or signing back in before deletion finished
    if (caller.uid === record.uid) {
      const { recoveryToken, challengeTokenHash } = issueRecoveryToken();
      let latestRecord = record;

      if (originalUidDeleted) {
        await deps.store.deleteAllUserCloudData(record.uid);
        await deps.storageAdmin.deleteAllUserFiles(record.uid);
      }

      latestRecord = await deps.store.runTransaction(async (tx) => {
        const fresh = await tx.getRecord(record.operationId);
        if (!fresh || fresh.status === 'closed') {
          return fresh ?? record;
        }
        const promotedToVerified = originalUidDeleted;
        const next: ServerAccountDeletionRecord = {
          ...fresh,
          challengeTokenHash,
          status: promotedToVerified ? 'auth_verified_deleted' : fresh.status,
          stages: promotedToVerified
            ? {
                ...fresh.stages,
                firestore: 'succeeded',
                storage: 'succeeded',
                auth: 'succeeded',
              }
            : { ...fresh.stages },
          authVerificationSource: promotedToVerified ? 'admin_sdk' : fresh.authVerificationSource,
          authVerifiedDeletedAt: promotedToVerified
            ? fresh.authVerifiedDeletedAt || nowIso
            : fresh.authVerifiedDeletedAt,
          updatedAt: nowIso,
        };
        await tx.setRecord(next);
        return next;
      });

      if (latestRecord.status === 'closed') {
        return { hasUnresolvedDeletion: false };
      }

      return {
        hasUnresolvedDeletion: true,
        action: 'resume_existing_uid',
        record: sanitizeRecord(latestRecord),
        recoveryToken,
      };
    }

    // Case B: Different UID (e.g. Google/Email created a new UID on another device while prior deletion was still open!)
    let duplicateAuthDeleted = false;
    const existingDuplicateProfile = await deps.store.getUserProfile(caller.uid);
    if (!existingDuplicateProfile) {
      await deps.authAdmin.deleteUser(caller.uid);
      duplicateAuthDeleted = true;
    }

    let latestRecord = record;
    let issuedToken: string | undefined;

    if (originalUidDeleted) {
      await deps.store.deleteAllUserCloudData(record.uid);
      await deps.storageAdmin.deleteAllUserFiles(record.uid);
    }

    if (caller.emailVerified && eHash && eHash === record.emailHash) {
      const rotated = issueRecoveryToken();
      issuedToken = rotated.recoveryToken;
      latestRecord = await deps.store.runTransaction(async (tx) => {
        const fresh = await tx.getRecord(record.operationId);
        if (!fresh || fresh.status === 'closed') {
          return fresh ?? record;
        }
        const promotedToVerified = originalUidDeleted;
        const next: ServerAccountDeletionRecord = {
          ...fresh,
          challengeTokenHash: rotated.challengeTokenHash,
          status: promotedToVerified ? 'auth_verified_deleted' : fresh.status,
          stages: promotedToVerified
            ? {
                ...fresh.stages,
                firestore: 'succeeded',
                storage: 'succeeded',
                auth: 'succeeded',
              }
            : { ...fresh.stages },
          authVerificationSource: promotedToVerified ? 'admin_sdk' : fresh.authVerificationSource,
          authVerifiedDeletedAt: promotedToVerified
            ? fresh.authVerifiedDeletedAt || nowIso
            : fresh.authVerifiedDeletedAt,
          updatedAt: nowIso,
        };
        await tx.setRecord(next);
        return next;
      });
    }

    return {
      hasUnresolvedDeletion: true,
      action: 'blocked_duplicate_account',
      duplicateAuthDeleted,
      record: sanitizeRecord(latestRecord),
      ...(issuedToken ? { recoveryToken: issuedToken } : {}),
      message: originalUidDeleted
        ? 'توجد عملية حذف سابقة لم تُغلق بعد لهذا البريد الإلكتروني؛ تم التحقق خادميًا من حذف الحساب السابق ومنع إنشاء حساب جديد قبل إغلاق السجل وتنظيف البيانات.'
        : 'توجد عملية حذف حساب غير محسومة مرتبطة بهذا البريد الإلكتروني؛ يجب استكمال الحذف السابق وإغلاقه قبل استخدام هذا البريد.',
    };
  }

  return {
    startAccountDeletion,
    executeServerCloudDataDeletion,
    verifyAccountDeletionAuthStatus,
    finalizeAndCloseAccountDeletion,
    checkPreAuthDeletionLock,
    inspectAuthenticatedAccountDeletionStatus,
  };
}
