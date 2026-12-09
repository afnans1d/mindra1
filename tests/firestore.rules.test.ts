import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_ID = 'mindra-490a6';
const RULES_PATH = path.resolve(__dirname, '../firestore.rules');

const DEFAULT_PREFS = {
  theme: 'light',
  locale: 'ar',
  weekStartsOn: 6,
  colorTheme: 'sky_mist',
};

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe('Official Firebase Emulator Firestore Rules Tests', () => {
  it('1. New user defaults strictly to pending/inactive, cannot self-approve or write/sync, and gains access after Admin approval', async () => {
    const newDb = testEnv
      .authenticatedContext('u_new', {
        email: 'new@example.com',
        email_verified: true,
      })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext('u_admin', {
        email: 'afnanva59@gmail.com',
        email_verified: true,
      })
      .firestore();

    await assertSucceeds(
      setDoc(doc(newDb, 'users', 'u_new'), {
        uid: 'u_new',
        displayName: 'مستخدم جديد',
        email: 'new@example.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'pending',
        licenseType: 'none',
        licenseStatus: 'inactive',
        maxDevices: 2,
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Self-approve via update must fail
    await assertFails(
      updateDoc(doc(newDb, 'users', 'u_new'), {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        updatedAt: serverTimestamp(),
      })
    );

    // Direct write/read to habits / notes / devices / adminReviewLogs must fail while pending
    await assertFails(
      setDoc(doc(newDb, 'users', 'u_new', 'habits', 'h1'), {
        userId: 'u_new',
        title: 'قراءة',
        description: '',
        type: 'positive',
        color: 'lavender',
        frequencyType: 'daily',
        targetDays: [],
        weeklyTarget: 3,
        isMain: false,
        archived: false,
        sortOrder: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(getDocs(collection(newDb, 'adminReviewLogs')));

    // Admin approves new user to approved + lifetime + active
    await assertSucceeds(
      updateDoc(doc(adminDb, 'users', 'u_new'), {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: serverTimestamp(),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: 'Approved new user',
        updatedAt: serverTimestamp(),
      })
    );

    // Newly approved user can now create and list habits
    await assertSucceeds(
      setDoc(doc(newDb, 'users', 'u_new', 'habits', 'h1'), {
        userId: 'u_new',
        title: 'قراءة',
        description: '',
        type: 'positive',
        color: 'lavender',
        frequencyType: 'daily',
        targetDays: [],
        weeklyTarget: 3,
        isMain: false,
        archived: false,
        sortOrder: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      getDocs(query(collection(newDb, 'users', 'u_new', 'habits'), where('userId', '==', 'u_new')))
    );
  });

  it('2. Legacy user preserves existing/null fields, cannot self-grant or alter original data, and recovers old subcollections after Admin approval', async () => {
    await testEnv.withSecurityRulesDisabled(async (adminDb) => {
      const db = adminDb.firestore();
      // Legacy doc with null photoURL/createdAt and partial preferences, missing licensing fields
      await setDoc(doc(db, 'users', 'u_legacy'), {
        uid: 'u_legacy',
        displayName: 'مستخدم قديم',
        email: 'legacy@example.com',
        photoURL: null,
        createdAt: null,
        preferences: { theme: 'dark', locale: 'ar' },
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_legacy', 'habits', 'h_legacy'), {
        userId: 'u_legacy',
        title: 'عادة قديمة',
        description: '',
        type: 'positive',
        color: 'sage',
        frequencyType: 'daily',
        targetDays: [],
        weeklyTarget: 3,
        isMain: true,
        archived: false,
        sortOrder: 0,
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
    });

    const legacyDb = testEnv
      .authenticatedContext('u_legacy', { email: 'legacy@example.com', email_verified: true })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext('u_admin', { email: 'afnanva59@gmail.com', email_verified: true })
      .firestore();

    // Blocked from reading old habits & blocked from self-approving via Tier 2
    await assertFails(
      getDocs(query(collection(legacyDb, 'users', 'u_legacy', 'habits'), where('userId', '==', 'u_legacy')))
    );
    await assertFails(
      updateDoc(doc(legacyDb, 'users', 'u_legacy'), {
        photoURL: '',
        createdAt: Timestamp.fromMillis(1700000000000),
        preferences: { theme: 'dark', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        updatedAt: serverTimestamp(),
      })
    );

    // Tier 1 Admin CANNOT alter existing valid displayName on legacy account
    await assertFails(
      updateDoc(doc(adminDb, 'users', 'u_legacy'), {
        displayName: 'اسم مغير',
        photoURL: '',
        createdAt: Timestamp.fromMillis(1700000000000),
        preferences: { theme: 'dark', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: serverTimestamp(),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: 'Should fail',
        updatedAt: serverTimestamp(),
      })
    );

    // Non-destructive Admin approval repairing only missing/null fields while preserving displayName/email
    await assertSucceeds(
      updateDoc(doc(adminDb, 'users', 'u_legacy'), {
        photoURL: '',
        createdAt: Timestamp.fromMillis(1700000000000),
        preferences: { theme: 'dark', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: serverTimestamp(),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: 'Legacy approved',
        updatedAt: serverTimestamp(),
      })
    );

    // Old habit accessible immediately without recreating user doc
    const snap = await assertSucceeds(
      getDocs(query(collection(legacyDb, 'users', 'u_legacy', 'habits'), where('userId', '==', 'u_legacy')))
    );
    expect(snap.size).toBe(1);
  });

  it('3. Rejected, suspended, and revoked accounts cannot read/write/sync or delete data, and recover preserved data on reactivation', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      for (const item of [
        { uid: 'u_rej', accountStatus: 'rejected', licenseType: 'none', licenseStatus: 'inactive' },
        { uid: 'u_sus', accountStatus: 'suspended', licenseType: 'lifetime', licenseStatus: 'active' },
        { uid: 'u_rev', accountStatus: 'approved', licenseType: 'lifetime', licenseStatus: 'revoked' },
      ]) {
        await setDoc(doc(db, 'users', item.uid), {
          uid: item.uid,
          displayName: item.uid,
          email: `${item.uid}@example.com`,
          photoURL: '',
          preferences: DEFAULT_PREFS,
          accountStatus: item.accountStatus,
          licenseType: item.licenseType,
          licenseStatus: item.licenseStatus,
          maxDevices: 2,
          reviewedAt: Timestamp.now(),
          reviewedBy: 'afnanva59@gmail.com',
          reviewNote: 'Frozen',
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
        await setDoc(doc(db, 'users', item.uid, 'notes', 'n_saved'), {
          userId: item.uid,
          title: 'ملاحظة محفوظة',
          content: 'يجب ألا تُحذف عند التجميد',
          dateKey: '2026-12-09',
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
      }
    });

    const rejDb = testEnv
      .authenticatedContext('u_rej', { email: 'u_rej@example.com', email_verified: true })
      .firestore();
    const susDb = testEnv
      .authenticatedContext('u_sus', { email: 'u_sus@example.com', email_verified: true })
      .firestore();
    const revDb = testEnv
      .authenticatedContext('u_rev', { email: 'u_rev@example.com', email_verified: true })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext('u_admin', { email: 'afnanva59@gmail.com', email_verified: true })
      .firestore();

    for (const [uid, clientDb] of [
      ['u_rej', rejDb],
      ['u_sus', susDb],
      ['u_rev', revDb],
    ] as const) {
      await assertFails(getDoc(doc(clientDb, 'users', uid, 'notes', 'n_saved')));
      await assertFails(
        setDoc(doc(clientDb, 'users', uid, 'dailyMetrics', '2026-12-09'), {
          userId: uid,
          dateKey: '2026-12-09',
          mood: 'calm',
          gratitudeItems: [],
          moments: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(deleteDoc(doc(clientDb, 'users', uid, 'notes', 'n_saved')));
      await assertFails(deleteDoc(doc(clientDb, 'users', uid)));
      await assertFails(
        updateDoc(doc(clientDb, 'users', uid), {
          accountStatus: 'approved',
          licenseStatus: 'active',
          licenseType: 'lifetime',
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Admin reactivates suspended user -> preserved cloud note is still there and readable
    await assertSucceeds(
      updateDoc(doc(adminDb, 'users', 'u_sus'), {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        reviewedAt: serverTimestamp(),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: 'Reactivated',
        updatedAt: serverTimestamp(),
      })
    );
    const noteSnap = await assertSucceeds(getDoc(doc(susDb, 'users', 'u_sus', 'notes', 'n_saved')));
    expect(noteSnap.exists()).toBe(true);
    expect(noteSnap.data()?.content).toBe('يجب ألا تُحذف عند التجميد');
  });

  it('4. Admin afnanva59@gmail.com accesses Admin Dashboard without regular user license & audit logs stay immutable', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users', 'u_admin'), {
        uid: 'u_admin',
        displayName: 'أفنان',
        email: 'afnanva59@gmail.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'pending',
        licenseType: 'none',
        licenseStatus: 'inactive',
        maxDevices: 2,
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    });

    const adminDb = testEnv
      .authenticatedContext('u_admin', { email: 'afnanva59@gmail.com', email_verified: true })
      .firestore();

    // Unfiltered Admin list queries succeed cleanly without active user tracker license
    await assertSucceeds(getDocs(query(collection(adminDb, 'users'), limit(500))));
    await assertSucceeds(
      getDocs(query(collection(adminDb, 'adminReviewLogs'), orderBy('createdAt', 'desc'), limit(100)))
    );

    // Admin still cannot use personal tracker subcollections until own account is approved
    await assertFails(getDocs(query(collection(adminDb, 'users', 'u_admin', 'habits'), where('userId', '==', 'u_admin'))));

    const logRef = doc(adminDb, 'adminReviewLogs', 'log_test_1');
    await assertSucceeds(
      setDoc(logRef, {
        targetUid: 'u_other',
        targetEmail: 'other@example.com',
        targetDisplayName: 'Other',
        action: 'approve',
        previousAccountStatus: 'pending',
        nextAccountStatus: 'approved',
        previousLicenseStatus: 'inactive',
        nextLicenseStatus: 'active',
        note: 'Approved',
        actorUid: 'u_admin',
        actorEmail: 'afnanva59@gmail.com',
        createdAt: serverTimestamp(),
      })
    );

    // Even Admin cannot modify or delete audit log
    await assertFails(updateDoc(logRef, { note: 'tampered' }));
    await assertFails(deleteDoc(logRef));
  });

  it('5. 3rd device blocked, slot hijacking blocked, Admin device reset allowed, and atomic account+devices deletion works cleanly', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users', 'u_ok'), {
        uid: 'u_ok',
        displayName: 'مفعّل',
        email: 'ok@example.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: Timestamp.now(),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    });

    const ownerDb = testEnv
      .authenticatedContext('u_ok', { email: 'ok@example.com', email_verified: true })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext('u_admin', { email: 'afnanva59@gmail.com', email_verified: true })
      .firestore();

    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'slot_1'), {
        userId: 'u_ok',
        slotId: 'slot_1',
        deviceId: 'dev_one_123456',
        label: 'Mac • Chrome',
        userAgentShort: 'Mac',
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'slot_2'), {
        userId: 'u_ok',
        slotId: 'slot_2',
        deviceId: 'dev_two_123456',
        label: 'iPhone • Safari',
        userAgentShort: 'iPhone',
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      })
    );

    // 3rd device (slot_3) fails
    await assertFails(
      setDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'slot_3'), {
        userId: 'u_ok',
        slotId: 'slot_3',
        deviceId: 'dev_three_1234',
        label: 'iPad',
        userAgentShort: 'iPad',
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      })
    );

    // Replacing deviceId in slot_1 fails
    await assertFails(
      updateDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'slot_1'), {
        deviceId: 'dev_three_1234',
        lastSeenAt: serverTimestamp(),
      })
    );

    // User self-deleting device slot independently fails
    await assertFails(deleteDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'slot_1')));

    // Admin can remove/reset user device slot(s) cleanly
    await assertSucceeds(deleteDoc(doc(adminDb, 'users', 'u_ok', 'devices', 'slot_1')));

    // Remaining device (slot_2) + user profile atomic batch deletion succeeds cleanly without orphan docs
    const batch = writeBatch(ownerDb);
    batch.delete(doc(ownerDb, 'users', 'u_ok', 'devices', 'slot_2'));
    batch.delete(doc(ownerDb, 'users', 'u_ok'));
    await assertSucceeds(batch.commit());
  });
});
