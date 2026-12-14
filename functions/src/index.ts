import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  createServerDeletionService,
  extractCallerRateLimitKey,
  ServerDeletionError,
  type CallerAuthContext,
} from './accountDeletionLogic.js';
import { createAdminDeletionResources } from './adminResources.js';

export { extractCallerRateLimitKey };

const MINDRA_FIRESTORE_DATABASE_ID = 'ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01';

const adminApp = initializeApp();
const adminAuth = getAuth(adminApp);
const adminDefaultDb = getFirestore(adminApp);
const adminDb = getFirestore(adminApp, MINDRA_FIRESTORE_DATABASE_ID);
const adminStorage = getStorage(adminApp);

const { store, authAdmin, storageAdmin } = createAdminDeletionResources({
  adminDb,
  adminDefaultDb,
  adminAuth,
  adminStorage,
});

const service = createServerDeletionService({
  store,
  authAdmin,
  storageAdmin,
});

function toCallerContext(
  auth: { uid: string; token: Record<string, unknown> } | undefined
): CallerAuthContext | null {
  if (!auth?.uid) return null;
  return {
    uid: auth.uid,
    email: typeof auth.token.email === 'string' ? auth.token.email : '',
    emailVerified: auth.token.email_verified === true,
    authTimeSec: typeof auth.token.auth_time === 'number' ? auth.token.auth_time : undefined,
  };
}

function mapServerError(err: unknown): never {
  if (err instanceof ServerDeletionError) {
    throw new HttpsError(err.code, err.message, { reason: err.reason });
  }
  if (err instanceof HttpsError) {
    throw err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  throw new HttpsError('internal', msg);
}

export const startAccountDeletion = onCall(async (request) => {
  try {
    return await service.startAccountDeletion(toCallerContext(request.auth));
  } catch (err) {
    mapServerError(err);
  }
});

export const executeServerCloudDataDeletion = onCall(async (request) => {
  try {
    const operationId = String((request.data as { operationId?: unknown } | undefined)?.operationId || '');
    return await service.executeServerCloudDataDeletion(toCallerContext(request.auth), {
      operationId,
    });
  } catch (err) {
    mapServerError(err);
  }
});

export const verifyAccountDeletionAuthStatus = onCall(async (request) => {
  try {
    const data = (request.data as { operationId?: unknown; recoveryToken?: unknown } | undefined) || {};
    return await service.verifyAccountDeletionAuthStatus(toCallerContext(request.auth), {
      operationId: String(data.operationId || ''),
      recoveryToken: typeof data.recoveryToken === 'string' ? data.recoveryToken : undefined,
    });
  } catch (err) {
    mapServerError(err);
  }
});

export const finalizeAndCloseAccountDeletion = onCall(async (request) => {
  try {
    const data = (request.data as { operationId?: unknown; recoveryToken?: unknown } | undefined) || {};
    return await service.finalizeAndCloseAccountDeletion(toCallerContext(request.auth), {
      operationId: String(data.operationId || ''),
      recoveryToken: typeof data.recoveryToken === 'string' ? data.recoveryToken : undefined,
    });
  } catch (err) {
    mapServerError(err);
  }
});

export const checkPreAuthDeletionLock = onCall(async (request) => {
  try {
    const email = String((request.data as { email?: unknown } | undefined)?.email || '');
    const callerRateLimitKey = extractCallerRateLimitKey(request);
    return await service.checkPreAuthDeletionLock({ email, callerRateLimitKey });
  } catch (err) {
    mapServerError(err);
  }
});

export const inspectAuthenticatedAccountDeletionStatus = onCall(async (request) => {
  try {
    return await service.inspectAuthenticatedAccountDeletionStatus(toCallerContext(request.auth));
  } catch (err) {
    mapServerError(err);
  }
});
