import { httpsCallable } from 'firebase/functions';
import {
  AccountDeletionStageError,
  type DeletionStageKey,
  type DeletionStageStatus,
  type ServerDeletionRecordStatus,
} from '../lib/accountDeletionState';
import { functions } from '../lib/firebase';

export interface PublicServerAccountDeletionRecord {
  operationId: string;
  uid: string;
  email: string;
  emailHash: string;
  status: ServerDeletionRecordStatus;
  stages: Record<DeletionStageKey, DeletionStageStatus>;
  authVerificationSource: 'admin_sdk' | null;
  authVerifiedDeletedAt: string | null;
  closedAt: string | null;
  closureNonce: string | null;
  startedAt: string;
  updatedAt: string;
  failedStage: DeletionStageKey | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  history: Array<{
    stage: DeletionStageKey;
    status: DeletionStageStatus;
    at: string;
    actor: 'server';
    errorCode?: string;
    errorMessage?: string;
  }>;
}

export interface CheckPreAuthDeletionLockResult {
  blocked: boolean;
  message?: string;
}

export interface InspectAuthDeletionStatusResult {
  hasUnresolvedDeletion: boolean;
  action?: 'resume_existing_uid' | 'blocked_duplicate_account';
  duplicateAuthDeleted?: boolean;
  record?: PublicServerAccountDeletionRecord;
  recoveryToken?: string;
  message?: string;
}

export interface AccountDeletionServerClient {
  isAvailable(): boolean;
  startAccountDeletion(): Promise<{
    record: PublicServerAccountDeletionRecord;
    recoveryToken: string;
  }>;
  executeServerCloudDataDeletion(params: {
    operationId: string;
  }): Promise<{ record: PublicServerAccountDeletionRecord }>;
  verifyAccountDeletionAuthStatus(params: {
    operationId: string;
    recoveryToken?: string;
  }): Promise<{
    verifiedDeleted: boolean;
    authStillExists: boolean;
    record: PublicServerAccountDeletionRecord;
  }>;
  finalizeAndCloseAccountDeletion(params: {
    operationId: string;
    recoveryToken?: string;
  }): Promise<{ closed: boolean; record: PublicServerAccountDeletionRecord }>;
  checkPreAuthDeletionLock(params: { email: string }): Promise<CheckPreAuthDeletionLockResult>;
  inspectAuthenticatedAccountDeletionStatus(): Promise<InspectAuthDeletionStatusResult>;
}

function extractCallableReason(error: unknown): { code: string; message: string } {
  if (typeof error === 'object' && error !== null) {
    const errObj = error as {
      code?: unknown;
      message?: unknown;
      details?: { reason?: unknown } | null;
    };
    const reason =
      errObj.details && typeof errObj.details.reason === 'string' && errObj.details.reason
        ? errObj.details.reason
        : typeof errObj.code === 'string'
          ? errObj.code
          : 'functions/internal';
    const message =
      typeof errObj.message === 'string' && errObj.message
        ? errObj.message
        : 'تعذر التواصل مع خدمة حذف الحساب على الخادم.';
    return { code: reason, message };
  }
  return {
    code: 'functions/internal',
    message: error instanceof Error ? error.message : String(error),
  };
}

function toStageError(error: unknown, defaultStage: DeletionStageKey): AccountDeletionStageError {
  if (error instanceof AccountDeletionStageError) return error;
  const { code, message } = extractCallableReason(error);
  return new AccountDeletionStageError(defaultStage, code, message);
}

async function callServerFunction<TReq, TRes>(
  fnName: string,
  payload: TReq,
  stage: DeletionStageKey
): Promise<TRes> {
  if (!functions) {
    throw new AccountDeletionStageError(
      stage,
      'functions/unavailable',
      'خدمة التحقق الخادمية لحذف الحساب غير متاحة حاليًا. تعذر متابعة العملية حرصًا على أمان الحساب.'
    );
  }
  try {
    const callable = httpsCallable<TReq, TRes>(functions, fnName);
    const response = await callable(payload);
    return response.data;
  } catch (error) {
    throw toStageError(error, stage);
  }
}

const defaultServerClient: AccountDeletionServerClient = {
  isAvailable() {
    return Boolean(functions);
  },

  startAccountDeletion() {
    return callServerFunction<
      Record<string, never>,
      { record: PublicServerAccountDeletionRecord; recoveryToken: string }
    >('startAccountDeletion', {}, 'permissionCheck');
  },

  executeServerCloudDataDeletion(params) {
    return callServerFunction<
      { operationId: string },
      { record: PublicServerAccountDeletionRecord }
    >('executeServerCloudDataDeletion', params, 'firestore');
  },

  verifyAccountDeletionAuthStatus(params) {
    return callServerFunction<
      { operationId: string; recoveryToken?: string },
      {
        verifiedDeleted: boolean;
        authStillExists: boolean;
        record: PublicServerAccountDeletionRecord;
      }
    >('verifyAccountDeletionAuthStatus', params, 'auth');
  },

  finalizeAndCloseAccountDeletion(params) {
    return callServerFunction<
      { operationId: string; recoveryToken?: string },
      { closed: boolean; record: PublicServerAccountDeletionRecord }
    >('finalizeAndCloseAccountDeletion', params, 'localCleanup');
  },

  checkPreAuthDeletionLock(params) {
    return callServerFunction<{ email: string }, CheckPreAuthDeletionLockResult>(
      'checkPreAuthDeletionLock',
      params,
      'auth'
    );
  },

  inspectAuthenticatedAccountDeletionStatus() {
    return callServerFunction<Record<string, never>, InspectAuthDeletionStatusResult>(
      'inspectAuthenticatedAccountDeletionStatus',
      {},
      'auth'
    );
  },
};

let overrideServerClient: AccountDeletionServerClient | null = null;

export function setAccountDeletionServerClientForTests(
  client: AccountDeletionServerClient | null
): void {
  overrideServerClient = client;
}

export function getAccountDeletionServerClient(): AccountDeletionServerClient {
  return overrideServerClient ?? defaultServerClient;
}
