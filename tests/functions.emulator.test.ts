import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getStorage, type Storage } from 'firebase-admin/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createServerDeletionService,
  hashEmail,
  PRIMARY_OWNER_EMAIL,
  ServerDeletionError,
} from '../functions/src/accountDeletionLogic';
import { createAdminDeletionResources } from '../functions/src/adminResources';
import { MINDRA_FIRESTORE_DATABASE_ID, MINDRA_PROJECT_ID } from '../src/lib/firebase';
import {
  assertLocalEmulatorHost,
  clearLocalEmulatorStorageBucket,
  loadEmulatorConfig,
} from './emulatorHelpers';

const cfg = loadEmulatorConfig();

function ensureEmulatorEnv(): {
  firestoreHost: string;
  authHost: string;
  storageHost: string;
} {
  const firestoreHost = assertLocalEmulatorHost(
    process.env.FIRESTORE_EMULATOR_HOST || `${cfg.firestore.host}:${cfg.firestore.port}`,
    'FIRESTORE_EMULATOR_HOST'
  );
  const authHost = assertLocalEmulatorHost(
    process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099',
    'FIREBASE_AUTH_EMULATOR_HOST'
  );
  const storageHost = assertLocalEmulatorHost(
    process.env.FIREBASE_STORAGE_EMULATOR_HOST || `${cfg.storage.host}:${cfg.storage.port}`,
    'FIREBASE_STORAGE_EMULATOR_HOST'
  );

  process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = storageHost;
  process.env.GCLOUD_PROJECT = MINDRA_PROJECT_ID;
  process.env.FIREBASE_CONFIG = JSON.stringify({
    projectId: MINDRA_PROJECT_ID,
    storageBucket: `${MINDRA_PROJECT_ID}.firebasestorage.app`,
  });

  return { firestoreHost, authHost, storageHost };
}

async function clearNamedFirestoreEmulator(firestoreHost: string): Promise<void> {
  const url = `http://${firestoreHost}/emulator/v1/projects/${MINDRA_PROJECT_ID}/databases/${encodeURIComponent(MINDRA_FIRESTORE_DATABASE_ID)}/documents`;
  const resp = await fetch(url, { method: 'DELETE' });
  if (!resp.ok) {
    throw new Error(`Failed clearing Firestore emulator named DB: ${await resp.text()}`);
  }
}

async function clearDefaultFirestoreEmulator(firestoreHost: string): Promise<void> {
  const url = `http://${firestoreHost}/emulator/v1/projects/${MINDRA_PROJECT_ID}/databases/(default)/documents`;
  const resp = await fetch(url, { method: 'DELETE' });
  if (!resp.ok) {
    throw new Error(`Failed clearing Firestore emulator default DB: ${await resp.text()}`);
  }
}

async function clearAuthEmulator(authHost: string): Promise<void> {
  const url = `http://${authHost}/emulator/v1/projects/${MINDRA_PROJECT_ID}/accounts`;
  const resp = await fetch(url, { method: 'DELETE' });
  if (!resp.ok) {
    throw new Error(`Failed clearing Auth emulator: ${await resp.text()}`);
  }
}

let adminApp: App;
let adminDb: Firestore;
let adminDefaultDb: Firestore;
let adminAuth: Auth;
let adminStorage: Storage;
let hosts: { firestoreHost: string; authHost: string; storageHost: string };

beforeAll(() => {
  hosts = ensureEmulatorEnv();
  assertLocalEmulatorHost(
    process.env.FIREBASE_STORAGE_EMULATOR_HOST,
    'FIREBASE_STORAGE_EMULATOR_HOST'
  );
  adminApp = initializeApp(
    {
      projectId: MINDRA_PROJECT_ID,
      storageBucket: `${MINDRA_PROJECT_ID}.firebasestorage.app`,
    },
    `_MindraFunctionsTest_${Date.now()}`
  );
  adminDefaultDb = getFirestore(adminApp);
  adminDb = getFirestore(adminApp, MINDRA_FIRESTORE_DATABASE_ID);
  adminAuth = getAuth(adminApp);
  adminStorage = getStorage(adminApp);
});

beforeEach(async () => {
  await Promise.all([
    clearNamedFirestoreEmulator(hosts.firestoreHost),
    clearDefaultFirestoreEmulator(hosts.firestoreHost),
    clearAuthEmulator(hosts.authHost),
  ]);
  await clearLocalEmulatorStorageBucket(adminStorage, process.env.FIREBASE_STORAGE_EMULATOR_HOST);
});

afterAll(async () => {
  if (adminApp) {
    await deleteApp(adminApp).catch(() => {});
  }
});

function buildRealService(options?: {
  maxPassesPerCollection?: number;
  batchSize?: number;
  maxCallerRequests?: number;
  maxEmailRequests?: number;
}) {
  const { store, authAdmin, storageAdmin } = createAdminDeletionResources({
    adminDb,
    adminDefaultDb,
    adminAuth,
    adminStorage,
    options: {
      maxPassesPerCollection: options?.maxPassesPerCollection,
      batchSize: options?.batchSize,
    },
  });

  return createServerDeletionService({
    store,
    authAdmin,
    storageAdmin,
    preAuthRateLimit: {
      maxCallerRequests: options?.maxCallerRequests ?? 10,
      maxEmailRequests: options?.maxEmailRequests ?? 15,
    },
  });
}

async function seedApprovedUser(uid: string, email: string, emailVerified = true): Promise<void> {
  await adminAuth.createUser({ uid, email, emailVerified });
  await adminDb.doc(`users/${uid}`).set({
    uid,
    displayName: `User ${uid}`,
    email,
    photoURL: '',
    preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
    accountStatus: 'approved',
    licenseType: 'lifetime',
    licenseStatus: 'active',
    reviewedAt: Timestamp.now(),
    reviewedBy: PRIMARY_OWNER_EMAIL,
    reviewNote: 'Approved in emulator test',
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
}

describe('Real Firebase Admin SDK & Cloud Functions Emulator Integration Tests', () => {
  it('1. Creates central deletion record + uid/email locks before touching user data, and isolates unauthorized requests', async () => {
    const service = buildRealService();
    await seedApprovedUser('u_real_1', 'real1@example.com', true);
    await adminDb.doc('users/u_real_1/notes/n1').set({
      userId: 'u_real_1',
      title: 'Note',
      content: 'Keep until execution stage',
      dateKey: '2026-12-12',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Unauthenticated rejected
    await expect(service.startAccountDeletion(null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });

    // Stale login rejected
    await expect(
      service.startAccountDeletion({
        uid: 'u_real_1',
        email: 'real1@example.com',
        emailVerified: true,
        authTimeSec: Math.floor(Date.now() / 1000) - 3600,
      })
    ).rejects.toMatchObject({ reason: 'auth/requires-recent-login' });

    const started = await service.startAccountDeletion({
      uid: 'u_real_1',
      email: 'real1@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    const recordSnap = await adminDb
      .doc(`accountDeletionRecords/${started.record.operationId}`)
      .get();
    const uidLockSnap = await adminDb.doc('accountDeletionLocks/uid_u_real_1').get();
    const emailLockSnap = await adminDb
      .doc(`accountDeletionLocks/email_${hashEmail('real1@example.com')}`)
      .get();

    expect(recordSnap.exists).toBe(true);
    expect(uidLockSnap.exists).toBe(true);
    expect(emailLockSnap.exists).toBe(true);
    expect(uidLockSnap.data()?.activeOperationId).toBe(started.record.operationId);
    expect(emailLockSnap.data()?.activeOperationId).toBe(started.record.operationId);
    // Data still untouched until executeServerCloudDataDeletion runs
    expect((await adminDb.doc('users/u_real_1').get()).exists).toBe(true);
    expect((await adminDb.doc('users/u_real_1/notes/n1').get()).exists).toBe(true);
  });

  it('2. Blocks rejected/suspended/pending accounts from deletion even when emailVerified is false, while preserving data', async () => {
    const service = buildRealService();

    for (const [uid, status] of [
      ['u_rej_unver', 'rejected'],
      ['u_sus_unver', 'suspended'],
      ['u_pen_unver', 'pending'],
    ] as const) {
      const email = `${uid}@example.com`;
      await adminAuth.createUser({ uid, email, emailVerified: false });
      await adminDb.doc(`users/${uid}`).set({
        uid,
        displayName: uid,
        email,
        photoURL: '',
        preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6 },
        accountStatus: status,
        licenseType: 'none',
        licenseStatus: 'inactive',
        reviewedBy: '',
        reviewNote: '',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      await adminDb.doc(`users/${uid}/notes/saved`).set({
        userId: uid,
        title: 'Saved',
        content: 'Must stay preserved',
        dateKey: '2026-12-12',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      await expect(
        service.startAccountDeletion({
          uid,
          email,
          emailVerified: false,
          authTimeSec: Math.floor(Date.now() / 1000),
        })
      ).rejects.toMatchObject({ code: 'permission-denied' });

      expect((await adminDb.doc(`users/${uid}`).get()).exists).toBe(true);
      expect((await adminDb.doc(`users/${uid}/notes/saved`).get()).exists).toBe(true);
      expect((await adminAuth.getUser(uid)).uid).toBe(uid);
    }

    // Verified primary owner afnanva59@gmail.com retains direct approval-free access
    await adminAuth.createUser({
      uid: 'u_primary_owner',
      email: PRIMARY_OWNER_EMAIL,
      emailVerified: true,
    });
    await adminDb.doc('users/u_primary_owner').set({
      uid: 'u_primary_owner',
      displayName: 'Primary Owner',
      email: PRIMARY_OWNER_EMAIL,
      photoURL: '',
      preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6 },
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
      reviewedBy: '',
      reviewNote: '',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    const ownerStarted = await service.startAccountDeletion({
      uid: 'u_primary_owner',
      email: PRIMARY_OWNER_EMAIL,
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    expect(ownerStarted.record.uid).toBe('u_primary_owner');
  });

  it('3. Enforces UID ownership on deletion records and recursively deletes all Firestore user data (including nested/unknown subcollections) without touching others or audit logs', async () => {
    const service = buildRealService();
    await seedApprovedUser('u_target_full', 'targetfull@example.com', true);
    await seedApprovedUser('u_bystander', 'bystander@example.com', true);

    // Seed all known subcollections + custom subcollection + nested subcollection + phantom doc subcollection
    await Promise.all([
      adminDb.doc('users/u_target_full/habits/h1').set({ title: 'H1' }),
      adminDb
        .doc('users/u_target_full/habits/h1/nestedCheckpoints/cp1')
        .set({ note: 'deep nested' }),
      adminDb
        .doc('users/u_target_full/habits/phantom_habit/nestedCheckpoints/cp2')
        .set({ note: 'under phantom parent' }),
      adminDb.doc('users/u_target_full/habitEntries/h1_2026-12-12').set({ status: 'done' }),
      adminDb.doc('users/u_target_full/notes/n1').set({ content: 'secret' }),
      adminDb.doc('users/u_target_full/dailyMetrics/2026-12-12').set({ mood: 'calm' }),
      adminDb.doc('users/u_target_full/monthlyGoals/g1').set({ title: 'Goal' }),
      adminDb.doc('users/u_target_full/appState/heroBanner').set({ mode: 'default' }),
      adminDb.doc('users/u_target_full/devices/dev_1').set({ deviceId: 'dev_1' }),
      adminDb.doc('users/u_target_full/legacyCustomSub/item1').set({ legacy: true }),
      // Other user & system audit log must NOT be touched
      adminDb.doc('users/u_bystander/notes/keep_me').set({ content: 'untouched' }),
      adminDb.doc('adminReviewLogs/audit_preserve').set({ targetUid: 'u_target_full', action: 'approve' }),
    ]);

    const started = await service.startAccountDeletion({
      uid: 'u_target_full',
      email: 'targetfull@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    // Different UID must be denied from executing or verifying or closing this operation
    await expect(
      service.executeServerCloudDataDeletion(
        { uid: 'u_bystander', email: 'bystander@example.com', emailVerified: true },
        { operationId: started.record.operationId }
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });

    await expect(
      service.verifyAccountDeletionAuthStatus(
        { uid: 'u_bystander', email: 'bystander@example.com', emailVerified: true },
        { operationId: started.record.operationId, recoveryToken: 'wrong-token' }
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });

    const execRes = await service.executeServerCloudDataDeletion(
      { uid: 'u_target_full', email: 'targetfull@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );

    expect(execRes.record.stages.firestore).toBe('succeeded');
    expect((await adminDb.doc('users/u_target_full').get()).exists).toBe(false);
    expect((await adminDb.doc('users/u_target_full').listCollections()).length).toBe(0);
    expect(
      (await adminDb.doc('users/u_target_full/habits/h1/nestedCheckpoints/cp1').get()).exists
    ).toBe(false);
    expect(
      (await adminDb.doc('users/u_target_full/habits/phantom_habit/nestedCheckpoints/cp2').get())
        .exists
    ).toBe(false);
    expect((await adminDb.doc('users/u_target_full/legacyCustomSub/item1').get()).exists).toBe(false);

    // Bystander data and admin audit logs preserved completely
    expect((await adminDb.doc('users/u_bystander').get()).exists).toBe(true);
    expect((await adminDb.doc('users/u_bystander/notes/keep_me').get()).exists).toBe(true);
    expect((await adminDb.doc('adminReviewLogs/audit_preserve').get()).exists).toBe(true);
  });

  it('4. Fails Firestore stage (never marks succeeded) and blocks closure if pass limit stops with remaining docs', async () => {
    // Small pass/batch ceiling to trigger realistic incomplete deletion on real Emulator data
    const limitedService = buildRealService({ maxPassesPerCollection: 1, batchSize: 2 });
    await seedApprovedUser('u_partial', 'partial@example.com', true);
    for (let i = 1; i <= 5; i += 1) {
      await adminDb.doc(`users/u_partial/habits/h_${i}`).set({ title: `Habit ${i}` });
    }

    const started = await limitedService.startAccountDeletion({
      uid: 'u_partial',
      email: 'partial@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    await expect(
      limitedService.executeServerCloudDataDeletion(
        { uid: 'u_partial', email: 'partial@example.com', emailVerified: true },
        { operationId: started.record.operationId }
      )
    ).rejects.toMatchObject({ reason: 'firestore/delete-incomplete' });

    const failedRecordSnap = await adminDb
      .doc(`accountDeletionRecords/${started.record.operationId}`)
      .get();
    expect(failedRecordSnap.data()?.status).toBe('failed');
    expect(failedRecordSnap.data()?.stages?.firestore).toBe('failed');
    expect((await adminDb.collection('users/u_partial/habits').listDocuments()).length).toBe(3);

    // Delete Auth user manually and prove closure STILL blocks while data remains or firestore != succeeded
    await adminAuth.deleteUser('u_partial');
    await expect(
      limitedService.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ code: 'failed-precondition' });

    // Locks must remain intact
    expect((await adminDb.doc('accountDeletionLocks/uid_u_partial').get()).exists).toBe(true);
  });

  it('5. Refuses closure before real Auth deletion and enforces Google cross-device lock + duplicate cleanup without deleting real profiles', async () => {
    const service = buildRealService();
    await seedApprovedUser('u_google_orig', 'googlelock@example.com', true);

    const started = await service.startAccountDeletion({
      uid: 'u_google_orig',
      email: 'googlelock@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    await service.executeServerCloudDataDeletion(
      { uid: 'u_google_orig', email: 'googlelock@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );

    // While u_google_orig still exists in Auth Emulator -> verify reports still exists & closure denied
    const checkBeforeAuthDelete = await service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(checkBeforeAuthDelete.verifiedDeleted).toBe(false);
    expect(checkBeforeAuthDelete.authStillExists).toBe(true);
    await expect(
      service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ code: 'failed-precondition' });

    // Pre-auth lock check returns minimal { blocked, message } only (no stages, status, updatedAt)
    const lockRes = await service.checkPreAuthDeletionLock({
      email: 'GoogleLock@Example.com',
      callerRateLimitKey: 'caller_device_b',
    });
    expect(lockRes.blocked).toBe(true);
    expect('stages' in lockRes).toBe(false);
    expect('status' in lockRes).toBe(false);
    expect('updatedAt' in lockRes).toBe(false);

    // Delete original UID in Auth -> verifyAccountDeletionAuthStatus MUST transition stages.auth failed -> succeeded using started.recoveryToken!
    await adminAuth.deleteUser('u_google_orig');
    const verifiedOriginalRes = await service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(verifiedOriginalRes.verifiedDeleted).toBe(true);
    expect(verifiedOriginalRes.record.stages.auth).toBe('succeeded');
    expect(verifiedOriginalRes.record.authVerificationSource).toBe('admin_sdk');

    // Before finalize closes the record, if Device B signs in via Google and receives a new UID for the locked email,
    // inspectAuthenticatedAccountDeletionStatus MUST block it, delete the duplicate Auth UID, and keep locks intact.
    await adminAuth.createUser({
      uid: 'u_google_dup_b',
      email: 'googlelock@example.com',
      emailVerified: true,
    });
    const inspectDup = await service.inspectAuthenticatedAccountDeletionStatus({
      uid: 'u_google_dup_b',
      email: 'googlelock@example.com',
      emailVerified: true,
    });
    expect(inspectDup.hasUnresolvedDeletion).toBe(true);
    expect(inspectDup.action).toBe('blocked_duplicate_account');
    expect(inspectDup.duplicateAuthDeleted).toBe(true);
    await expect(adminAuth.getUser('u_google_dup_b')).rejects.toMatchObject({
      code: 'auth/user-not-found',
    });

    // Locks stay unresolved after duplicate cleanup; superseded token is rejected, while rotated recoveryToken closes cleanly
    expect((await adminDb.doc('accountDeletionLocks/uid_u_google_orig').get()).exists).toBe(true);
    expect(inspectDup.recoveryToken).toBeTruthy();
    await expect(
      service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });

    const closed = await service.finalizeAndCloseAccountDeletion(null, {
      operationId: started.record.operationId,
      recoveryToken: inspectDup.recoveryToken!,
    });
    expect(closed.closed).toBe(true);
    expect(closed.record.status).toBe('closed');
    expect((await adminDb.doc('accountDeletionLocks/uid_u_google_orig').get()).exists).toBe(false);
    expect(
      (await adminDb.doc(`accountDeletionLocks/email_${hashEmail('googlelock@example.com')}`).get())
        .exists
    ).toBe(false);

    // Pre-auth lock check now returns unblocked
    const afterClose = await service.checkPreAuthDeletionLock({
      email: 'googlelock@example.com',
      callerRateLimitKey: 'caller_device_b',
    });
    expect(afterClose).toEqual({ blocked: false });

    // Also verify same-UID resume path (`resume_existing_uid`) while original Auth user still exists
    await seedApprovedUser('u_same_resume', 'sameresume@example.com', true);
    const sameStarted = await service.startAccountDeletion({
      uid: 'u_same_resume',
      email: 'sameresume@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    const resumed = await service.inspectAuthenticatedAccountDeletionStatus({
      uid: 'u_same_resume',
      email: 'sameresume@example.com',
      emailVerified: true,
    });
    expect(resumed.hasUnresolvedDeletion).toBe(true);
    expect(resumed.action).toBe('resume_existing_uid');
    expect(resumed.recoveryToken).toBeTruthy();
    expect(resumed.recoveryToken).not.toBe(sameStarted.recoveryToken);
    expect(resumed.record?.stages.auth).toBe('pending');
  });

  it('6. Persists pre-auth rate limiting in Firestore to block rapid email-guessing enumeration attempts', async () => {
    const rateService = buildRealService({ maxCallerRequests: 3, maxEmailRequests: 10 });
    for (let i = 0; i < 3; i += 1) {
      const res = await rateService.checkPreAuthDeletionLock({
        email: `probe_${i}@example.com`,
        callerRateLimitKey: 'attacker_ip_hash_1',
      });
      expect(res).toEqual({ blocked: false });
    }

    await expect(
      rateService.checkPreAuthDeletionLock({
        email: 'probe_3@example.com',
        callerRateLimitKey: 'attacker_ip_hash_1',
      })
    ).rejects.toMatchObject({
      code: 'resource-exhausted',
      reason: 'rate-limit/too-many-requests',
    });
  });

  it('7. Exported onCall Cloud Functions entrypoints enforce auth, HttpsError mapping, and pre-auth IP rate limiting end-to-end', async () => {
    const fnModule = await import('../functions/src/index');
    type CallableReq = Parameters<typeof fnModule.startAccountDeletion.run>[0];

    await seedApprovedUser('u_oncall_1', 'oncall1@example.com', true);
    await adminDb.doc('users/u_oncall_1/habits/h1').set({ title: 'Test' });

    await expect(
      fnModule.startAccountDeletion.run({
        data: {},
        auth: undefined,
        rawRequest: {} as CallableReq['rawRequest'],
        acceptsStreaming: false,
      })
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    const started = await fnModule.startAccountDeletion.run({
      data: {},
      auth: {
        uid: 'u_oncall_1',
        token: {
          email: 'oncall1@example.com',
          email_verified: true,
          auth_time: Math.floor(Date.now() / 1000),
        } as unknown as NonNullable<CallableReq['auth']>['token'],
        rawToken: 'emulator-token',
      },
      rawRequest: {} as CallableReq['rawRequest'],
      acceptsStreaming: false,
    });

    expect(started.record.uid).toBe('u_oncall_1');

    const lockCheck = await fnModule.checkPreAuthDeletionLock.run({
      data: { email: 'oncall1@example.com' },
      auth: undefined,
      rawRequest: {
        ip: '198.51.100.77',
        headers: { 'x-forwarded-for': '203.0.113.1' },
      } as unknown as CallableReq['rawRequest'],
      acceptsStreaming: false,
    });
    expect(lockCheck.blocked).toBe(true);
    expect(Object.keys(lockCheck).sort()).toEqual(['blocked', 'message']);

    // Changing x-forwarded-for across requests from the same platform IP must NOT bypass rate limiting
    for (let i = 1; i < 10; i += 1) {
      await fnModule.checkPreAuthDeletionLock.run({
        data: { email: `spoof_ip_${i}@example.com` },
        auth: undefined,
        rawRequest: {
          ip: '198.51.100.77',
          headers: { 'x-forwarded-for': `203.0.113.${i + 10}` },
        } as unknown as CallableReq['rawRequest'],
        acceptsStreaming: false,
      });
    }

    await expect(
      fnModule.checkPreAuthDeletionLock.run({
        data: { email: 'spoof_ip_10@example.com' },
        auth: undefined,
        rawRequest: {
          ip: '198.51.100.77',
          headers: { 'x-forwarded-for': '203.0.113.99' },
        } as unknown as CallableReq['rawRequest'],
        acceptsStreaming: false,
      })
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
  });

  it('8. Deletes real user Storage files via Admin SDK, isolates other users, blocks closure if files remain, and commits Firestore closure transaction cleanly', async () => {
    const service = buildRealService();
    const bucket = adminStorage.bucket();

    await seedApprovedUser('u_stor_target', 'stortarget@example.com', true);
    await seedApprovedUser('u_stor_target_other', 'storother@example.com', true);

    await Promise.all([
      bucket.file('users/u_stor_target/banner.png').save(Buffer.from('banner-data'), {
        contentType: 'image/png',
      }),
      bucket.file('users/u_stor_target/nested/avatar.jpg').save(Buffer.from('avatar-data'), {
        contentType: 'image/jpeg',
      }),
      bucket.file('users/u_stor_target_other/keep.png').save(Buffer.from('keep-prefix'), {
        contentType: 'image/png',
      }),
      bucket.file('shared/public_notice.txt').save(Buffer.from('shared-data'), {
        contentType: 'text/plain',
      }),
    ]);

    const started = await service.startAccountDeletion({
      uid: 'u_stor_target',
      email: 'stortarget@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    const execRes = await service.executeServerCloudDataDeletion(
      { uid: 'u_stor_target', email: 'stortarget@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );
    expect(execRes.record.stages.firestore).toBe('succeeded');
    expect(execRes.record.stages.storage).toBe('succeeded');

    // Verify all target files are actually removed in Storage Emulator
    const [remainingTargetFiles] = await bucket.getFiles({ prefix: 'users/u_stor_target/' });
    expect(remainingTargetFiles).toHaveLength(0);

    // Other user (including prefix-similar UID) and shared files remain intact
    expect((await bucket.file('users/u_stor_target_other/keep.png').exists())[0]).toBe(true);
    expect((await bucket.file('shared/public_notice.txt').exists())[0]).toBe(true);

    // Delete Auth user -> verify -> even if a stray file re-appears in Storage, closure MUST refuse and retain locks
    await adminAuth.deleteUser('u_stor_target');
    await service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });

    await bucket.file('users/u_stor_target/stray_leftover.png').save(Buffer.from('stray'), {
      contentType: 'image/png',
    });
    await expect(
      service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'storage/delete-incomplete' });
    expect((await adminDb.doc('accountDeletionLocks/uid_u_stor_target').get()).exists).toBe(true);

    // Clean the stray file via real storageAdmin.deleteAllUserFiles -> Firestore Emulator closure transaction now succeeds & removes locks
    const { store, authAdmin, storageAdmin } = createAdminDeletionResources({
      adminDb,
      adminDefaultDb,
      adminAuth,
      adminStorage,
    });
    await storageAdmin.deleteAllUserFiles('u_stor_target');
    const finalRes = await service.finalizeAndCloseAccountDeletion(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(finalRes.closed).toBe(true);
    expect(finalRes.record.status).toBe('closed');
    expect((await adminDb.doc('accountDeletionLocks/uid_u_stor_target').get()).exists).toBe(false);
    expect(
      (await adminDb.doc(`accountDeletionLocks/email_${hashEmail('stortarget@example.com')}`).get())
        .exists
    ).toBe(false);

    // Also prove incomplete Storage deletion fails stages.storage (never marks succeeded) and retains locks
    await seedApprovedUser('u_stor_fail', 'storfail@example.com', true);
    await bucket.file('users/u_stor_fail/still_there.png').save(Buffer.from('locked'), {
      contentType: 'image/png',
    });
    const failingService = createServerDeletionService({
      store,
      authAdmin,
      storageAdmin: {
        async deleteAllUserFiles(uid) {
          const [files] = await bucket.getFiles({ prefix: `users/${uid}/`, maxResults: 1 });
          if (files.length > 0) {
            throw new ServerDeletionError(
              'internal',
              'storage/delete-incomplete',
              'Simulated partial Storage deletion leaving real file behind'
            );
          }
        },
        hasRemainingUserFiles: storageAdmin.hasRemainingUserFiles,
      },
    });
    const failStarted = await failingService.startAccountDeletion({
      uid: 'u_stor_fail',
      email: 'storfail@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    await expect(
      failingService.executeServerCloudDataDeletion(
        { uid: 'u_stor_fail', email: 'storfail@example.com', emailVerified: true },
        { operationId: failStarted.record.operationId }
      )
    ).rejects.toMatchObject({ reason: 'storage/delete-incomplete' });

    const failSnap = await adminDb
      .doc(`accountDeletionRecords/${failStarted.record.operationId}`)
      .get();
    expect(failSnap.data()?.status).toBe('failed');
    expect(failSnap.data()?.stages?.storage).toBe('failed');
    expect((await adminDb.doc('accountDeletionLocks/uid_u_stor_fail').get()).exists).toBe(true);
  });

  it('9. Rejects non-local Storage emulator hosts before deleteFiles, enforces matching UID/email locks on closure, and mirrors locks to default DB + custom claim', async () => {
    let deleteFilesCalled = false;
    const guardBucket = {
      bucket: () => ({
        async deleteFiles() {
          deleteFilesCalled = true;
        },
      }),
    };

    for (const badHost of [
      '',
      'storage.googleapis.com:443',
      '10.0.0.5:9199',
      'localhost.evil.com:9199',
      '127.0.0.1.evil.com:9199',
      'http://127.0.0.1:9199',
    ]) {
      await expect(clearLocalEmulatorStorageBucket(guardBucket, badHost)).rejects.toThrow();
    }
    expect(deleteFilesCalled).toBe(false);

    const service = buildRealService();
    await seedApprovedUser('u_lock_strict', 'lockstrict@example.com', true);
    const eLockId = `email_${hashEmail('lockstrict@example.com')}`;

    const started = await service.startAccountDeletion({
      uid: 'u_lock_strict',
      email: 'lockstrict@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    // Lock docs exist in BOTH named DB and (default) DB, and Auth user carries accountDeletionPending claim
    expect((await adminDb.doc('accountDeletionLocks/uid_u_lock_strict').get()).exists).toBe(true);
    expect((await adminDefaultDb.doc('accountDeletionLocks/uid_u_lock_strict').get()).exists).toBe(
      true
    );
    expect((await adminDefaultDb.doc(`accountDeletionLocks/${eLockId}`).get()).exists).toBe(true);
    const authUserWithClaim = await adminAuth.getUser('u_lock_strict');
    expect(authUserWithClaim.customClaims?.accountDeletionPending).toBe(true);

    await service.executeServerCloudDataDeletion(
      { uid: 'u_lock_strict', email: 'lockstrict@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );
    await adminAuth.deleteUser('u_lock_strict');
    await service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });

    // Mismatched UID lock activeOperationId must refuse closure and preserve record & locks
    await adminDb
      .doc('accountDeletionLocks/uid_u_lock_strict')
      .update({ activeOperationId: 'del_other_op' });
    await expect(
      service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      reason: 'deletion-lock/uid-mismatch',
    });
    expect(
      (await adminDb.doc(`accountDeletionRecords/${started.record.operationId}`).get()).data()
        ?.status
    ).toBe('auth_verified_deleted');

    // Missing UID lock must ALSO refuse closure
    await adminDb.doc('accountDeletionLocks/uid_u_lock_strict').delete();
    await expect(
      service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      reason: 'deletion-lock/uid-mismatch',
    });

    // Restore UID lock, then remove Email lock -> must refuse closure with deletion-lock/email-mismatch
    await adminDb.doc('accountDeletionLocks/uid_u_lock_strict').set({
      lockType: 'uid',
      activeOperationId: started.record.operationId,
      uid: 'u_lock_strict',
      emailHash: hashEmail('lockstrict@example.com'),
      updatedAt: new Date().toISOString(),
    });
    await adminDb.doc(`accountDeletionLocks/${eLockId}`).delete();
    await expect(
      service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      reason: 'deletion-lock/email-mismatch',
    });
    expect((await adminDb.doc('accountDeletionLocks/uid_u_lock_strict').get()).exists).toBe(true);

    // Restore matching Email lock -> closure succeeds and cleans locks from BOTH named DB and (default) DB
    await adminDb.doc(`accountDeletionLocks/${eLockId}`).set({
      lockType: 'email',
      activeOperationId: started.record.operationId,
      uid: 'u_lock_strict',
      emailHash: hashEmail('lockstrict@example.com'),
      updatedAt: new Date().toISOString(),
    });
    const closed = await service.finalizeAndCloseAccountDeletion(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(closed.closed).toBe(true);
    expect((await adminDb.doc('accountDeletionLocks/uid_u_lock_strict').get()).exists).toBe(false);
    expect((await adminDefaultDb.doc('accountDeletionLocks/uid_u_lock_strict').get()).exists).toBe(
      false
    );
    expect((await adminDefaultDb.doc(`accountDeletionLocks/${eLockId}`).get()).exists).toBe(false);
  });
});
