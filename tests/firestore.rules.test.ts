import crypto from 'node:crypto';
import {
  assertFails,
  assertSucceeds,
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
import { MINDRA_FIRESTORE_DATABASE_ID } from '../src/lib/firebase';
import { createNamedEmulatorHarness, type NamedEmulatorHarness } from './emulatorHelpers';

function sha256LowerHex(value: string): string {
  return crypto.createHash('sha256').update(value.toLowerCase(), 'utf8').digest('hex');
}

async function assertPermissionDenied(promise: Promise<unknown>): Promise<void> {
  const err = await assertFails(promise);
  const code = String((err as { code?: string } | null | undefined)?.code ?? '').toLowerCase();
  const msg = String(
    (err as { message?: string } | null | undefined)?.message ?? err ?? ''
  ).toLowerCase();

  // Require an explicit permission-denied / permission_denied signal independently first;
  // never let `false for ` act as a substitute for the denial code/status.
  const hasPermissionDeniedSignal =
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('permission_denied');
  expect(hasPermissionDeniedSignal).toBe(true);
  expect(msg).toContain('false for ');
  expect(msg).not.toContain('1000 expressions');
  expect(msg).not.toContain('maximum of 1000');
  expect(msg).not.toContain('unable to evaluate');
  expect(msg).not.toContain('null value error');

  // Firestore Emulator evaluates rules in a pre-I/O pass (which logs "evaluation error at L<rule>:<start> for '<op>' @ L<rule>"
  // when deferring resource/exists/get lookups) followed by a full-context pass.
  // Verify that any pre-I/O evaluation error ONLY occurs on the rule's own outer line (never inside helper logic),
  // AND that the final resolved verdict for the operation is strictly `false` (no real evaluation error).
  if (msg.includes('evaluation error')) {
    const verdicts = msg
      .replace(/^7 permission_denied:\s*/i, '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    expect(verdicts.length).toBeGreaterThan(0);
    const lastVerdict = verdicts[verdicts.length - 1];
    expect(lastVerdict).not.toContain('evaluation error');
    expect(lastVerdict).toMatch(/^false for '(get|list|create|update|delete)' @ l\d+$/);

    const lastRuleVerdict = new Map<string, string>();
    for (const verdict of verdicts) {
      if (verdict.includes('evaluation error')) {
        const evalMatch = verdict.match(/^evaluation error at (l\d+):\d+ for '(get|list|create|update|delete)' @ (l\d+)$/);
        // Must match the exact outer allow line (pre-I/O deferral), never an inner expression/helper line
        expect(evalMatch).not.toBeNull();
        expect(evalMatch?.[1]).toBe(evalMatch?.[3]);
      }
      const ruleMatch = verdict.match(/for '([a-z]+)' @ (l\d+)$/);
      if (ruleMatch) {
        lastRuleVerdict.set(`${ruleMatch[1]}@${ruleMatch[2]}`, verdict);
      }
    }
    const resolvedAsCreate = /^false for 'create' @ l\d+$/.test(lastVerdict);
    for (const [key, verdict] of lastRuleVerdict) {
      if (resolvedAsCreate && key.startsWith('update@')) continue;
      expect(verdict).not.toContain('evaluation error');
      expect(verdict).toMatch(/^false for '(get|list|create|update|delete)' @ l\d+$/);
    }
  }
}

const DEFAULT_PREFS = {
  theme: 'light',
  locale: 'ar',
  weekStartsOn: 6,
  colorTheme: 'sky_mist',
};

let harness: NamedEmulatorHarness;

beforeAll(async () => {
  harness = await createNamedEmulatorHarness();
});

beforeEach(async () => {
  await harness.clearFirestore();
});

afterAll(async () => {
  await harness.cleanup();
});

describe('Official Firebase Emulator Firestore Rules Tests', () => {
  it('0. Connects strictly to the named Firestore database used by the app (not default)', () => {
    const sampleDb = harness.unauthenticatedFirestore() as unknown as {
      _databaseId?: { database?: string };
    };
    expect(harness.databaseId).toBe(MINDRA_FIRESTORE_DATABASE_ID);
    expect(sampleDb._databaseId?.database).toBe(MINDRA_FIRESTORE_DATABASE_ID);
  });

  it('1. New user defaults strictly to pending/inactive, cannot self-approve or write/sync, and gains access after Admin approval', async () => {
    const newDb = harness.authenticatedFirestore('u_new', {
      email: 'new@example.com',
      email_verified: true,
    });
    const adminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: true,
    });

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
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Self-approve via update must fail
    await assertPermissionDenied(
      updateDoc(doc(newDb, 'users', 'u_new'), {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        updatedAt: serverTimestamp(),
      })
    );

    // Direct write/read to habits / notes / devices / adminReviewLogs must fail while pending
    await assertPermissionDenied(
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
    await assertPermissionDenied(getDocs(collection(newDb, 'adminReviewLogs')));
    await assertPermissionDenied(getDocs(collection(newDb, 'users')));

    // Admin approves new user cleanly
    await assertSucceeds(
      updateDoc(doc(adminDb, 'users', 'u_new'), {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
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

  it('2. Legacy user preserves existing/null fields, supports safe Tier 2 pending backfill, blocks self-grant/overwrite, and recovers old data after Admin approval', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
      // Legacy doc A: missing license fields, null photoURL/createdAt, partial preferences (for Admin batch approval test)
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

      // Legacy doc B: for positive Tier 2 self-backfill test strictly to pending/inactive
      await setDoc(doc(db, 'users', 'u_legacy_self'), {
        uid: 'u_legacy_self',
        displayName: 'اسم قديم ثابت',
        email: 'legacyself@example.com',
        photoURL: '',
        preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
    });

    const legacyDb = harness.authenticatedFirestore('u_legacy', {
      email: 'legacy@example.com',
      email_verified: true,
    });
    const legacySelfDb = harness.authenticatedFirestore('u_legacy_self', {
      email: 'legacyself@example.com',
      email_verified: true,
    });
    const adminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: true,
    });

    // Blocked from reading old habits & blocked from self-approving via Tier 2
    await assertPermissionDenied(
      getDocs(query(collection(legacyDb, 'users', 'u_legacy', 'habits'), where('userId', '==', 'u_legacy')))
    );
    await assertPermissionDenied(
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

    // Tier 2 negative: legacy user CANNOT alter existing displayName during self-backfill
    await assertPermissionDenied(
      updateDoc(doc(legacySelfDb, 'users', 'u_legacy_self'), {
        displayName: 'اسم مزور',
        accountStatus: 'pending',
        licenseType: 'none',
        licenseStatus: 'inactive',
        maxDevices: 2,
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        updatedAt: serverTimestamp(),
      })
    );

    // Tier 2 positive: legacy user CAN self-backfill strictly to pending/inactive preserving original data
    await assertSucceeds(
      updateDoc(doc(legacySelfDb, 'users', 'u_legacy_self'), {
        accountStatus: 'pending',
        licenseType: 'none',
        licenseStatus: 'inactive',
        maxDevices: 2,
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        updatedAt: serverTimestamp(),
      })
    );

    // Tier 1 Admin CANNOT alter existing valid displayName on legacy account
    await assertPermissionDenied(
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

    // Non-destructive Admin approval + audit log inside atomic writeBatch (must stay well below 1000 expressions)
    const approveBatch = writeBatch(adminDb);
    approveBatch.update(doc(adminDb, 'users', 'u_legacy'), {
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
    });
    approveBatch.set(doc(adminDb, 'adminReviewLogs', 'log_legacy_approve'), {
      targetUid: 'u_legacy',
      targetEmail: 'legacy@example.com',
      targetDisplayName: 'مستخدم قديم',
      action: 'approve',
      previousAccountStatus: 'pending',
      nextAccountStatus: 'approved',
      previousLicenseStatus: 'inactive',
      nextLicenseStatus: 'active',
      note: 'Legacy approved',
      actorUid: 'u_admin',
      actorEmail: 'afnanva59@gmail.com',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(approveBatch.commit());

    // Old habit accessible immediately without recreating user doc
    const snap = await assertSucceeds(
      getDocs(query(collection(legacyDb, 'users', 'u_legacy', 'habits'), where('userId', '==', 'u_legacy')))
    );
    expect(snap.size).toBe(1);
  });

  it('3. Rejected, suspended, and revoked accounts cannot read/write/sync, modify devices, or delete preserved data, and recover on reactivation', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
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
        await setDoc(doc(db, 'users', item.uid, 'devices', 'slot_1'), {
          userId: item.uid,
          slotId: 'slot_1',
          deviceId: 'dev_frozen_12345',
          label: 'Mac • Chrome',
          userAgentShort: 'Mac',
          createdAt: Timestamp.now(),
          lastSeenAt: Timestamp.now(),
        });
      }
    });

    const rejDb = harness.authenticatedFirestore('u_rej', {
      email: 'u_rej@example.com',
      email_verified: true,
    });
    const susDb = harness.authenticatedFirestore('u_sus', {
      email: 'u_sus@example.com',
      email_verified: true,
    });
    const revDb = harness.authenticatedFirestore('u_rev', {
      email: 'u_rev@example.com',
      email_verified: true,
    });
    const adminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: true,
    });

    for (const [uid, clientDb] of [
      ['u_rej', rejDb],
      ['u_sus', susDb],
      ['u_rev', revDb],
    ] as const) {
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'notes', 'n_saved')));
      await assertPermissionDenied(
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
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'notes', 'n_saved')));
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid)));
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid), {
          accountStatus: 'approved',
          licenseStatus: 'active',
          licenseType: 'lifetime',
          updatedAt: serverTimestamp(),
        })
      );
      // Frozen accounts cannot register, heartbeat, or delete device slots
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'devices', 'slot_2'), {
          userId: uid,
          slotId: 'slot_2',
          deviceId: 'dev_new_frozen_2',
          label: 'iPhone • Safari',
          userAgentShort: 'iPhone',
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'devices', 'slot_1'), {
          label: 'Renamed',
          lastSeenAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'devices', 'slot_1')));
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

    // Rejected and revoked accounts' preserved cloud data remains intact (never deleted on block)
    await harness.withSecurityRulesDisabled(async (db) => {
      expect((await getDoc(doc(db, 'users', 'u_rej', 'notes', 'n_saved'))).exists()).toBe(true);
      expect((await getDoc(doc(db, 'users', 'u_rev', 'notes', 'n_saved'))).exists()).toBe(true);
    });
  });

  it('4. Admin afnanva59@gmail.com accesses Admin Dashboard without regular license; unverified Admin email is strictly rejected; audit logs stay immutable', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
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
      await setDoc(doc(db, 'users', 'u_target'), {
        uid: 'u_target',
        displayName: 'Target',
        email: 'target@example.com',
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

    // Unverified Admin email MUST NOT gain any Admin privilege
    const unverifiedAdminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: false,
    });
    await assertPermissionDenied(getDocs(query(collection(unverifiedAdminDb, 'users'), limit(500))));
    await assertPermissionDenied(getDocs(collection(unverifiedAdminDb, 'adminReviewLogs')));
    await assertPermissionDenied(
      updateDoc(doc(unverifiedAdminDb, 'users', 'u_target'), {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        reviewedAt: serverTimestamp(),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        updatedAt: serverTimestamp(),
      })
    );
    await assertPermissionDenied(
      setDoc(doc(unverifiedAdminDb, 'adminReviewLogs', 'log_unverified'), {
        targetUid: 'u_target',
        targetEmail: 'target@example.com',
        targetDisplayName: 'Target',
        action: 'approve',
        previousAccountStatus: 'pending',
        nextAccountStatus: 'approved',
        previousLicenseStatus: 'inactive',
        nextLicenseStatus: 'active',
        note: '',
        actorUid: 'u_admin',
        actorEmail: 'afnanva59@gmail.com',
        createdAt: serverTimestamp(),
      })
    );

    const adminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: true,
    });

    // Unfiltered Admin list queries succeed cleanly
    await assertSucceeds(getDocs(query(collection(adminDb, 'users'), limit(500))));
    await assertSucceeds(
      getDocs(query(collection(adminDb, 'adminReviewLogs'), orderBy('createdAt', 'desc'), limit(100)))
    );

    // Verified primary owner afnanva59@gmail.com accesses personal tracker subcollections & appState directly without approved status
    await assertSucceeds(
      getDocs(query(collection(adminDb, 'users', 'u_admin', 'habits'), where('userId', '==', 'u_admin')))
    );
    await assertSucceeds(
      setDoc(doc(adminDb, 'users', 'u_admin', 'appState', 'heroBanner'), {
        userId: 'u_admin',
        stateKey: 'heroBanner',
        mode: 'default',
        dataUrl: '',
        positionX: 50,
        positionY: 50,
        zoom: 1,
        clientUpdatedAt: 1,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(adminDb, 'users', 'u_admin'), {
        preferences: { ...DEFAULT_PREFS, theme: 'dark' },
        updatedAt: serverTimestamp(),
      })
    );

    const logRef = doc(adminDb, 'adminReviewLogs', 'log_test_1');
    await assertSucceeds(
      setDoc(logRef, {
        targetUid: 'u_target',
        targetEmail: 'target@example.com',
        targetDisplayName: 'Target',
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

    // Even Admin cannot modify or delete audit log, while single-doc get & personal tracker CRUD succeed
    const logGetSnap = await assertSucceeds(getDoc(logRef));
    expect(logGetSnap.exists()).toBe(true);
    await assertPermissionDenied(updateDoc(logRef, { note: 'tampered' }));
    await assertPermissionDenied(deleteDoc(logRef));

    const adminHabitRef = doc(adminDb, 'users', 'u_admin', 'habits', 'h_admin_1');
    await assertSucceeds(
      setDoc(adminHabitRef, {
        userId: 'u_admin',
        title: 'مراجعة يومية',
        description: '',
        type: 'positive',
        color: 'sage',
        frequencyType: 'daily',
        targetDays: [],
        weeklyTarget: 7,
        isMain: true,
        archived: false,
        sortOrder: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(adminHabitRef));
    await assertSucceeds(updateDoc(adminHabitRef, { archived: true, updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(adminHabitRef));
  });

  it('5. Unlimited devices allowed on same verified account, deviceId hijacking blocked, Admin device reset allowed, and atomic account+devices deletion works cleanly', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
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

    const ownerDb = harness.authenticatedFirestore('u_ok', {
      email: 'ok@example.com',
      email_verified: true,
    });
    const adminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: true,
    });

    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_one_123456'), {
        userId: 'u_ok',
        slotId: 'dev_one_123456',
        deviceId: 'dev_one_123456',
        label: 'Mac • Chrome',
        userAgentShort: 'Mac',
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_two_123456'), {
        userId: 'u_ok',
        slotId: 'dev_two_123456',
        deviceId: 'dev_two_123456',
        label: 'iPhone • Safari',
        userAgentShort: 'iPhone',
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      })
    );
    // 3rd device on the same verified account succeeds!
    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_three_1234'), {
        userId: 'u_ok',
        slotId: 'dev_three_1234',
        deviceId: 'dev_three_1234',
        label: 'iPad • Safari',
        userAgentShort: 'iPad',
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      })
    );

    // Authorized device heartbeat update: allowed fields (label, userAgentShort, lastSeenAt) succeed and deviceId stays unchanged
    await assertSucceeds(
      updateDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_one_123456'), {
        label: 'Mac • Chrome (Updated)',
        userAgentShort: 'Mac/Chrome Updated',
        lastSeenAt: serverTimestamp(),
      })
    );
    const updatedSlotSnap = await assertSucceeds(getDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_one_123456')));
    expect(updatedSlotSnap.exists()).toBe(true);
    expect(updatedSlotSnap.data()?.deviceId).toBe('dev_one_123456');
    expect(updatedSlotSnap.data()?.label).toBe('Mac • Chrome (Updated)');
    expect(updatedSlotSnap.data()?.userAgentShort).toBe('Mac/Chrome Updated');

    // Replacing deviceId in existing device doc fails
    await assertPermissionDenied(
      updateDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_one_123456'), {
        deviceId: 'dev_hijack_1234',
        lastSeenAt: serverTimestamp(),
      })
    );

    // User self-deleting device record independently fails
    await assertPermissionDenied(deleteDoc(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_one_123456')));

    // Admin can remove/reset user device record cleanly
    await assertSucceeds(deleteDoc(doc(adminDb, 'users', 'u_ok', 'devices', 'dev_three_1234')));

    // Remaining devices + user profile atomic batch deletion succeeds cleanly without orphan docs
    const batch = writeBatch(ownerDb);
    batch.delete(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_one_123456'));
    batch.delete(doc(ownerDb, 'users', 'u_ok', 'devices', 'dev_two_123456'));
    batch.delete(doc(ownerDb, 'users', 'u_ok'));
    await assertSucceeds(batch.commit());

    await harness.withSecurityRulesDisabled(async (db) => {
      expect((await getDoc(doc(db, 'users', 'u_ok', 'devices', 'dev_one_123456'))).exists()).toBe(false);
      expect((await getDoc(doc(db, 'users', 'u_ok', 'devices', 'dev_two_123456'))).exists()).toBe(false);
      expect((await getDoc(doc(db, 'users', 'u_ok'))).exists()).toBe(false);
    });
  });

  it('6. Unauthenticated & unverified users blocked cleanly (even without existing /users/{uid} doc) and strict cross-user isolation enforced', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
      for (const uid of ['u_a', 'u_b']) {
        await setDoc(doc(db, 'users', uid), {
          uid,
          displayName: uid,
          email: `${uid}@example.com`,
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
      }
      await setDoc(doc(db, 'users', 'u_b', 'habits', 'hb_1'), {
        userId: 'u_b',
        title: 'عادة ب',
        description: '',
        type: 'positive',
        color: 'sage',
        frequencyType: 'daily',
        targetDays: [],
        weeklyTarget: 3,
        isMain: false,
        archived: false,
        sortOrder: 0,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      await setDoc(doc(db, 'users', 'u_b', 'devices', 'slot_1'), {
        userId: 'u_b',
        slotId: 'slot_1',
        deviceId: 'dev_b_12345678',
        label: 'Mac • Safari',
        userAgentShort: 'Mac',
        createdAt: Timestamp.now(),
        lastSeenAt: Timestamp.now(),
      });
    });

    // Unauthenticated client blocked on all collections (including when user doc does not exist)
    const anonDb = harness.unauthenticatedFirestore();
    await assertPermissionDenied(getDoc(doc(anonDb, 'users', 'u_missing')));
    await assertPermissionDenied(getDoc(doc(anonDb, 'users', 'u_missing', 'habits', 'h1')));
    await assertPermissionDenied(getDoc(doc(anonDb, 'users', 'u_b')));
    await assertPermissionDenied(getDocs(collection(anonDb, 'adminReviewLogs')));

    // Signed-in user with unverified email cannot create profile or access subcollections/devices
    const unverifiedDb = harness.authenticatedFirestore('u_unverified', {
      email: 'unverified@example.com',
      email_verified: false,
    });
    await assertPermissionDenied(
      setDoc(doc(unverifiedDb, 'users', 'u_unverified'), {
        uid: 'u_unverified',
        displayName: 'Unverified',
        email: 'unverified@example.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'pending',
        licenseType: 'none',
        licenseStatus: 'inactive',
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    // Tests userDocExists(userId) guard in hasActiveLicense when /users/u_unverified does not exist
    await assertPermissionDenied(getDoc(doc(unverifiedDb, 'users', 'u_unverified', 'habits', 'h1')));

    // Approved User A CANNOT read/write/delete User B's profile, habits, notes, or devices
    const userADb = harness.authenticatedFirestore('u_a', {
      email: 'u_a@example.com',
      email_verified: true,
    });
    await assertPermissionDenied(getDoc(doc(userADb, 'users', 'u_b')));
    await assertPermissionDenied(getDoc(doc(userADb, 'users', 'u_b', 'habits', 'hb_1')));
    await assertPermissionDenied(getDoc(doc(userADb, 'users', 'u_b', 'devices', 'slot_1')));
    await assertPermissionDenied(
      setDoc(doc(userADb, 'users', 'u_b', 'notes', 'hack_note'), {
        userId: 'u_b',
        title: 'Hack',
        content: 'Injected',
        dateKey: '2026-12-09',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertPermissionDenied(deleteDoc(doc(userADb, 'users', 'u_b', 'habits', 'hb_1')));
  });

  it('7. Licensed owner Tier 3 allowed/forbidden updates & full subcollection create/update/delete boundary enforcement', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
      await setDoc(doc(db, 'users', 'u_ok'), {
        uid: 'u_ok',
        displayName: 'مستخدم نشط',
        email: 'ok@example.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: Timestamp.fromMillis(1700000000000),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: 'Verified',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
    });

    const okDb = harness.authenticatedFirestore('u_ok', {
      email: 'ok@example.com',
      email_verified: true,
    });

    // Tier 3 ALLOWED: update preferences + displayName cleanly
    await assertSucceeds(
      updateDoc(doc(okDb, 'users', 'u_ok'), {
        displayName: 'اسم محدث',
        preferences: { theme: 'dark', locale: 'en', weekStartsOn: 0, colorTheme: 'velvet_nectar' },
        updatedAt: serverTimestamp(),
      })
    );

    // Tier 3 FORBIDDEN: altering reviewNote, maxDevices, licenseType, or invalid weekStartsOn
    await assertPermissionDenied(
      updateDoc(doc(okDb, 'users', 'u_ok'), {
        reviewNote: 'Edited by owner',
        updatedAt: serverTimestamp(),
      })
    );
    await assertPermissionDenied(
      updateDoc(doc(okDb, 'users', 'u_ok'), {
        maxDevices: 5,
        updatedAt: serverTimestamp(),
      })
    );
    await assertPermissionDenied(
      updateDoc(doc(okDb, 'users', 'u_ok'), {
        preferences: { theme: 'dark', locale: 'en', weekStartsOn: 9, colorTheme: 'sky_mist' },
        updatedAt: serverTimestamp(),
      })
    );

    // Habits CRUD + immutability bounds
    const habitRef = doc(okDb, 'users', 'u_ok', 'habits', 'h_ok');
    await assertSucceeds(
      setDoc(habitRef, {
        userId: 'u_ok',
        title: 'رياضة',
        description: '',
        type: 'positive',
        color: 'lavender',
        frequencyType: 'daily',
        targetDays: [],
        weeklyTarget: 3,
        isMain: true,
        archived: false,
        sortOrder: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(habitRef, {
        archived: true,
        updatedAt: serverTimestamp(),
      })
    );
    // Changing createdAt must fail
    await assertPermissionDenied(
      updateDoc(habitRef, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // HabitEntries: non-existent habitId & wrong entryId must fail; valid entry CRUD succeeds
    await assertPermissionDenied(
      setDoc(doc(okDb, 'users', 'u_ok', 'habitEntries', 'h_missing_2026-12-09'), {
        userId: 'u_ok',
        habitId: 'h_missing',
        dateKey: '2026-12-09',
        status: 'done',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertPermissionDenied(
      setDoc(doc(okDb, 'users', 'u_ok', 'habitEntries', 'wrong_entry_id'), {
        userId: 'u_ok',
        habitId: 'h_ok',
        dateKey: '2026-12-09',
        status: 'done',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    const entryRef = doc(okDb, 'users', 'u_ok', 'habitEntries', 'h_ok_2026-12-09');
    await assertSucceeds(
      setDoc(entryRef, {
        userId: 'u_ok',
        habitId: 'h_ok',
        dateKey: '2026-12-09',
        status: 'done',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(entryRef, {
        status: 'half',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(entryRef));
    await assertSucceeds(getDoc(habitRef));
    await assertSucceeds(deleteDoc(entryRef));
    await assertSucceeds(deleteDoc(habitRef));

    // Notes CRUD + getDoc
    const noteRef = doc(okDb, 'users', 'u_ok', 'notes', 'n_ok');
    await assertSucceeds(
      setDoc(noteRef, {
        userId: 'u_ok',
        title: 'عنوان',
        content: 'محتوى اليومية',
        dateKey: '2026-12-09',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(noteRef));
    await assertSucceeds(
      updateDoc(noteRef, {
        title: 'عنوان محدث',
        content: 'محتوى محدث',
        dateKey: '2026-12-09',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(deleteDoc(noteRef));

    // DailyMetrics CRUD + getDoc
    const metricRef = doc(okDb, 'users', 'u_ok', 'dailyMetrics', '2026-12-09');
    await assertSucceeds(
      setDoc(metricRef, {
        userId: 'u_ok',
        dateKey: '2026-12-09',
        mood: 'calm',
        energyLevel: 'high',
        stressLevel: 'low',
        gratitudeItems: [{ id: 'g1', text: 'الحمد لله' }],
        moments: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(metricRef));
    await assertSucceeds(
      updateDoc(metricRef, {
        mood: 'grateful',
        energyLevel: 'medium',
        stressLevel: 'low',
        gratitudeItems: [{ id: 'g1', text: 'الحمد لله' }],
        moments: [{ id: 'm1', text: 'لحظة جميلة' }],
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(deleteDoc(metricRef));

    // MonthlyGoals CRUD + getDoc
    const goalRef = doc(okDb, 'users', 'u_ok', 'monthlyGoals', 'goal_1');
    await assertSucceeds(
      setDoc(goalRef, {
        userId: 'u_ok',
        title: 'إنهاء كتاب',
        monthKey: '2026-12',
        completed: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(goalRef));
    await assertSucceeds(
      updateDoc(goalRef, {
        completed: true,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(deleteDoc(goalRef));

    // AppState (heroBanner & calendarPlanner) positive create, getDoc, updateDoc, deleteDoc
    const bannerRef = doc(okDb, 'users', 'u_ok', 'appState', 'heroBanner');
    await assertSucceeds(
      setDoc(bannerRef, {
        userId: 'u_ok',
        stateKey: 'heroBanner',
        mode: 'default',
        dataUrl: '',
        positionX: 50,
        positionY: 50,
        zoom: 1,
        clientUpdatedAt: 100,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(bannerRef));
    await assertSucceeds(
      updateDoc(bannerRef, {
        userId: 'u_ok',
        stateKey: 'heroBanner',
        mode: 'hidden',
        dataUrl: '',
        positionX: 50,
        positionY: 50,
        zoom: 1,
        clientUpdatedAt: 200,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(deleteDoc(bannerRef));

    const calendarRef = doc(okDb, 'users', 'u_ok', 'appState', 'calendarPlanner');
    await assertSucceeds(
      setDoc(calendarRef, {
        userId: 'u_ok',
        stateKey: 'calendarPlanner',
        mode: 'both',
        payloadJson: '{"mode":"both","days":{},"months":{}}',
        clientUpdatedAt: 100,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(calendarRef));
    await assertSucceeds(
      updateDoc(calendarRef, {
        userId: 'u_ok',
        stateKey: 'calendarPlanner',
        mode: 'hijri',
        payloadJson: '{"mode":"hijri","days":{},"months":{}}',
        clientUpdatedAt: 200,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(deleteDoc(calendarRef));
  });

  it('8. Active licensed owner succeeds on real app getDocs queries for devices, habitEntries, notes, dailyMetrics, and monthlyGoals', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
      await setDoc(doc(db, 'users', 'u_list_ok'), {
        uid: 'u_list_ok',
        displayName: 'مستخدم استعلامات',
        email: 'listok@example.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: Timestamp.fromMillis(1700000000000),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: 'Verified',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'devices', 'slot_1'), {
        userId: 'u_list_ok',
        slotId: 'slot_1',
        deviceId: 'dev_list_123456',
        label: 'Mac • Chrome',
        userAgentShort: 'Mac',
        createdAt: Timestamp.fromMillis(1700000000000),
        lastSeenAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'habits', 'h_list_1'), {
        userId: 'u_list_ok',
        title: 'عادة',
        description: '',
        type: 'positive',
        color: 'lavender',
        frequencyType: 'daily',
        targetDays: [],
        weeklyTarget: 3,
        isMain: false,
        archived: false,
        sortOrder: 0,
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'habitEntries', 'h_list_1_2026-12-09'), {
        userId: 'u_list_ok',
        habitId: 'h_list_1',
        dateKey: '2026-12-09',
        status: 'done',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'notes', 'n_list_1'), {
        userId: 'u_list_ok',
        title: 'ملاحظة',
        content: 'محتوى',
        dateKey: '2026-12-09',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'dailyMetrics', '2026-12-09'), {
        userId: 'u_list_ok',
        dateKey: '2026-12-09',
        mood: 'calm',
        energyLevel: 'high',
        stressLevel: 'low',
        gratitudeItems: [],
        moments: [],
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'monthlyGoals', 'g_list_1'), {
        userId: 'u_list_ok',
        title: 'هدف شهري',
        monthKey: '2026-12',
        completed: false,
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'appState', 'heroBanner'), {
        userId: 'u_list_ok',
        stateKey: 'heroBanner',
        mode: 'default',
        dataUrl: '',
        positionX: 50,
        positionY: 50,
        zoom: 1,
        clientUpdatedAt: 1,
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_list_ok', 'appState', 'calendarPlanner'), {
        userId: 'u_list_ok',
        stateKey: 'calendarPlanner',
        mode: 'both',
        payloadJson: '{"mode":"both","days":{},"months":{}}',
        clientUpdatedAt: 1,
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
    });

    const okDb = harness.authenticatedFirestore('u_list_ok', {
      email: 'listok@example.com',
      email_verified: true,
    });

    const [devicesSnap, entriesSnap, notesSnap, metricsSnap, goalsSnap, appStateSnap] = await Promise.all([
      assertSucceeds(
        getDocs(query(collection(okDb, 'users', 'u_list_ok', 'devices'), where('userId', '==', 'u_list_ok')))
      ),
      assertSucceeds(
        getDocs(query(collection(okDb, 'users', 'u_list_ok', 'habitEntries'), where('userId', '==', 'u_list_ok')))
      ),
      assertSucceeds(
        getDocs(query(collection(okDb, 'users', 'u_list_ok', 'notes'), where('userId', '==', 'u_list_ok')))
      ),
      assertSucceeds(
        getDocs(query(collection(okDb, 'users', 'u_list_ok', 'dailyMetrics'), where('userId', '==', 'u_list_ok')))
      ),
      assertSucceeds(
        getDocs(query(collection(okDb, 'users', 'u_list_ok', 'monthlyGoals'), where('userId', '==', 'u_list_ok')))
      ),
      assertSucceeds(
        getDocs(query(collection(okDb, 'users', 'u_list_ok', 'appState'), where('userId', '==', 'u_list_ok')))
      ),
    ]);

    expect(devicesSnap.size).toBe(1);
    expect(entriesSnap.size).toBe(1);
    expect(notesSnap.size).toBe(1);
    expect(metricsSnap.size).toBe(1);
    expect(goalsSnap.size).toBe(1);
    expect(appStateSnap.size).toBe(2);

    // Invalid stateKey or oversized heroBanner rejected
    await assertPermissionDenied(
      setDoc(doc(okDb, 'users', 'u_list_ok', 'appState', 'otherKey'), {
        userId: 'u_list_ok',
        stateKey: 'otherKey',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('9. Server-managed accountDeletionRecords & accountDeletionLocks deny client writes/tampering and block cross-device /users create', async () => {
    const emailHash = sha256LowerHex('locked@example.com');
    await harness.withSecurityRulesDisabled(async (db) => {
      await setDoc(doc(db, 'accountDeletionRecords', 'del_u_orig_1'), {
        operationId: 'del_u_orig_1',
        uid: 'u_orig',
        email: 'locked@example.com',
        emailHash,
        status: 'in_progress',
        startedAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      });
      await setDoc(doc(db, 'accountDeletionLocks', 'uid_u_orig'), {
        lockType: 'uid',
        activeOperationId: 'del_u_orig_1',
        uid: 'u_orig',
        emailHash,
        updatedAt: '2026-12-12T00:00:00.000Z',
      });
      await setDoc(doc(db, 'accountDeletionLocks', `email_${emailHash}`), {
        lockType: 'email',
        activeOperationId: 'del_u_orig_1',
        uid: 'u_orig',
        emailHash,
        updatedAt: '2026-12-12T00:00:00.000Z',
      });
    });

    const origDb = harness.authenticatedFirestore('u_orig', {
      email: 'locked@example.com',
      email_verified: true,
    });
    const deviceBGoogleDb = harness.authenticatedFirestore('u_device_b_new', {
      email: 'Locked@Example.com',
      email_verified: true,
    });
    const otherDb = harness.authenticatedFirestore('u_other', {
      email: 'other@example.com',
      email_verified: true,
    });
    const adminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: true,
    });

    // Owner and Admin can get single record by ID; unrelated user cannot; listing/creating/updating/deleting forbidden for ALL clients
    await assertSucceeds(getDoc(doc(origDb, 'accountDeletionRecords', 'del_u_orig_1')));
    await assertSucceeds(getDoc(doc(adminDb, 'accountDeletionRecords', 'del_u_orig_1')));
    await assertPermissionDenied(getDoc(doc(otherDb, 'accountDeletionRecords', 'del_u_orig_1')));
    await assertPermissionDenied(getDocs(collection(origDb, 'accountDeletionRecords')));
    await assertPermissionDenied(
      setDoc(doc(origDb, 'accountDeletionRecords', 'forged_op'), {
        operationId: 'forged_op',
        uid: 'u_orig',
        status: 'closed',
      })
    );
    await assertPermissionDenied(
      updateDoc(doc(origDb, 'accountDeletionRecords', 'del_u_orig_1'), {
        status: 'closed',
      })
    );
    await assertPermissionDenied(deleteDoc(doc(origDb, 'accountDeletionRecords', 'del_u_orig_1')));

    // Locks and pre-auth rate-limit buckets are completely unreadable & unwritable by clients
    await assertPermissionDenied(getDoc(doc(origDb, 'accountDeletionLocks', `email_${emailHash}`)));
    await assertPermissionDenied(getDocs(collection(origDb, 'accountDeletionLocks')));
    await assertPermissionDenied(deleteDoc(doc(origDb, 'accountDeletionLocks', `email_${emailHash}`)));
    await assertPermissionDenied(
      setDoc(doc(otherDb, 'accountDeletionLocks', 'uid_u_other'), { activeOperationId: 'x' })
    );
    await assertPermissionDenied(getDoc(doc(otherDb, 'preAuthRateLimits', 'caller_test')));
    await assertPermissionDenied(
      setDoc(doc(otherDb, 'preAuthRateLimits', 'caller_test'), { hits: [] })
    );

    // Brand-new UID signing in with the locked email (Device B Google) CANNOT create /users profile
    await assertPermissionDenied(
      setDoc(doc(deviceBGoogleDb, 'users', 'u_device_b_new'), {
        uid: 'u_device_b_new',
        displayName: 'Device B User',
        email: 'Locked@Example.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'pending',
        licenseType: 'none',
        licenseStatus: 'inactive',
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('10. Unresolved UID, Email, and token-claim deletion locks block ALL client get/list/create/update/delete across all 8 collections & cross-device sessions', async () => {
    const emailHash = sha256LowerHex('deleting@example.com');
    const secondUidEmailHash = sha256LowerHex('sharedlocked@example.com');

    await harness.withSecurityRulesDisabled(async (db) => {
      for (const [uid, email] of [
        ['u_deleting', 'deleting@example.com'],
        ['u_second_uid', 'SharedLocked@Example.com'],
        ['u_claim_only', 'claimonly@example.com'],
      ] as const) {
        await setDoc(doc(db, 'users', uid), {
          uid,
          displayName: `User ${uid}`,
          email,
          photoURL: '',
          preferences: DEFAULT_PREFS,
          accountStatus: 'approved',
          licenseType: 'lifetime',
          licenseStatus: 'active',
          maxDevices: 2,
          reviewedAt: Timestamp.fromMillis(1700000000000),
          reviewedBy: 'afnanva59@gmail.com',
          reviewNote: 'Active',
          createdAt: Timestamp.fromMillis(1700000000000),
          updatedAt: Timestamp.fromMillis(1700000000000),
        });
        await setDoc(doc(db, 'users', uid, 'devices', 'slot_1'), {
          userId: uid,
          slotId: 'slot_1',
          deviceId: 'dev_locked_12345',
          label: 'Mac • Chrome',
          userAgentShort: 'Mac',
          createdAt: Timestamp.fromMillis(1700000000000),
          lastSeenAt: Timestamp.fromMillis(1700000000000),
        });
        await setDoc(doc(db, 'users', uid, 'appState', 'heroBanner'), {
          userId: uid,
          stateKey: 'heroBanner',
          mode: 'default',
          dataUrl: '',
          positionX: 50,
          positionY: 50,
          zoom: 1,
          clientUpdatedAt: 1,
          updatedAt: Timestamp.fromMillis(1700000000000),
        });
        await setDoc(doc(db, 'users', uid, 'habits', 'h_lock'), {
          userId: uid,
          title: 'عادة مقفلة',
          description: '',
          type: 'positive',
          color: 'lavender',
          frequencyType: 'daily',
          targetDays: [],
          weeklyTarget: 3,
          isMain: false,
          archived: false,
          sortOrder: 0,
          createdAt: Timestamp.fromMillis(1700000000000),
          updatedAt: Timestamp.fromMillis(1700000000000),
        });
        await setDoc(doc(db, 'users', uid, 'habitEntries', 'h_lock_2026-12-10'), {
          userId: uid,
          habitId: 'h_lock',
          dateKey: '2026-12-10',
          status: 'done',
          createdAt: Timestamp.fromMillis(1700000000000),
          updatedAt: Timestamp.fromMillis(1700000000000),
        });
        await setDoc(doc(db, 'users', uid, 'notes', 'n_lock'), {
          userId: uid,
          title: 'ملاحظة',
          content: 'محتوى',
          dateKey: '2026-12-10',
          createdAt: Timestamp.fromMillis(1700000000000),
          updatedAt: Timestamp.fromMillis(1700000000000),
        });
        await setDoc(doc(db, 'users', uid, 'dailyMetrics', '2026-12-10'), {
          userId: uid,
          dateKey: '2026-12-10',
          mood: 'calm',
          energyLevel: 'high',
          stressLevel: 'low',
          gratitudeItems: [],
          moments: [],
          createdAt: Timestamp.fromMillis(1700000000000),
          updatedAt: Timestamp.fromMillis(1700000000000),
        });
        await setDoc(doc(db, 'users', uid, 'monthlyGoals', 'g_lock'), {
          userId: uid,
          title: 'هدف',
          monthKey: '2026-12',
          completed: false,
          createdAt: Timestamp.fromMillis(1700000000000),
          updatedAt: Timestamp.fromMillis(1700000000000),
        });
      }

      // Lock 1: UID-only lock for u_deleting
      await setDoc(doc(db, 'accountDeletionLocks', 'uid_u_deleting'), {
        lockType: 'uid',
        activeOperationId: 'del_op_uid_1',
        uid: 'u_deleting',
        emailHash,
        updatedAt: '2026-12-14T00:00:00.000Z',
      });
      // Lock 2: Email-only lock matching u_second_uid (case-insensitive)
      await setDoc(doc(db, 'accountDeletionLocks', `email_${secondUidEmailHash}`), {
        lockType: 'email',
        activeOperationId: 'del_op_email_1',
        uid: 'u_orig_deleted',
        emailHash: secondUidEmailHash,
        updatedAt: '2026-12-14T00:00:00.000Z',
      });
    });

    const uidLockedDb = harness.authenticatedFirestore('u_deleting', {
      email: 'deleting@example.com',
      email_verified: true,
    });
    const emailLockedSecondDeviceDb = harness.authenticatedFirestore('u_second_uid', {
      email: 'sharedlocked@example.com',
      email_verified: true,
    });
    const claimLockedDb = harness.authenticatedFirestore('u_claim_only', {
      email: 'claimonly@example.com',
      email_verified: true,
      accountDeletionPending: true,
    });

    for (const [uid, clientDb] of [
      ['u_deleting', uidLockedDb],
      ['u_second_uid', emailLockedSecondDeviceDb],
      ['u_claim_only', claimLockedDb],
    ] as const) {
      // 1) /users/{uid}: get, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid)));
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid), {
          displayName: 'Tampered Mid-Deletion',
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid)));

      // 2) /devices: get, list (getDocs), create, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'devices', 'slot_1')));
      await assertPermissionDenied(
        getDocs(query(collection(clientDb, 'users', uid, 'devices'), where('userId', '==', uid)))
      );
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'devices', 'slot_device_b'), {
          userId: uid,
          slotId: 'slot_device_b',
          deviceId: 'dev_b_98765432',
          label: 'Device B',
          userAgentShort: 'Safari',
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'devices', 'slot_1'), {
          label: 'Updated While Locked',
          lastSeenAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'devices', 'slot_1')));

      // 3) /appState: get, list, create, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'appState', 'heroBanner')));
      await assertPermissionDenied(
        getDocs(query(collection(clientDb, 'users', uid, 'appState'), where('userId', '==', uid)))
      );
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'appState', 'calendarPlanner'), {
          userId: uid,
          stateKey: 'calendarPlanner',
          mode: 'both',
          payloadJson: '{"mode":"both"}',
          clientUpdatedAt: 99,
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'appState', 'heroBanner'), {
          userId: uid,
          stateKey: 'heroBanner',
          mode: 'hidden',
          dataUrl: '',
          positionX: 50,
          positionY: 50,
          zoom: 1,
          clientUpdatedAt: 100,
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'appState', 'heroBanner')));

      // 4) /habits: get, list, create, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'habits', 'h_lock')));
      await assertPermissionDenied(
        getDocs(query(collection(clientDb, 'users', uid, 'habits'), where('userId', '==', uid)))
      );
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'habits', 'h_new'), {
          userId: uid,
          title: 'New Habit',
          description: '',
          type: 'positive',
          color: 'lavender',
          frequencyType: 'daily',
          targetDays: [],
          weeklyTarget: 3,
          isMain: false,
          archived: false,
          sortOrder: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'habits', 'h_lock'), {
          archived: true,
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'habits', 'h_lock')));

      // 5) /habitEntries: get, list, create, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'habitEntries', 'h_lock_2026-12-10')));
      await assertPermissionDenied(
        getDocs(
          query(collection(clientDb, 'users', uid, 'habitEntries'), where('userId', '==', uid))
        )
      );
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'habitEntries', 'h_lock_2026-12-11'), {
          userId: uid,
          habitId: 'h_lock',
          dateKey: '2026-12-11',
          status: 'done',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'habitEntries', 'h_lock_2026-12-10'), {
          status: 'skipped',
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        deleteDoc(doc(clientDb, 'users', uid, 'habitEntries', 'h_lock_2026-12-10'))
      );

      // 6) /notes: get, list, create, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'notes', 'n_lock')));
      await assertPermissionDenied(
        getDocs(query(collection(clientDb, 'users', uid, 'notes'), where('userId', '==', uid)))
      );
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'notes', 'n_new'), {
          userId: uid,
          title: 'New',
          content: 'Blocked',
          dateKey: '2026-12-11',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'notes', 'n_lock'), {
          title: 'Updated',
          content: 'Blocked',
          dateKey: '2026-12-10',
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'notes', 'n_lock')));

      // 7) /dailyMetrics: get, list, create, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'dailyMetrics', '2026-12-10')));
      await assertPermissionDenied(
        getDocs(
          query(collection(clientDb, 'users', uid, 'dailyMetrics'), where('userId', '==', uid))
        )
      );
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'dailyMetrics', '2026-12-11'), {
          userId: uid,
          dateKey: '2026-12-11',
          mood: 'calm',
          gratitudeItems: [],
          moments: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'dailyMetrics', '2026-12-10'), {
          mood: 'grateful',
          gratitudeItems: [],
          moments: [],
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'dailyMetrics', '2026-12-10')));

      // 8) /monthlyGoals: get, list, create, update, delete ALL blocked
      await assertPermissionDenied(getDoc(doc(clientDb, 'users', uid, 'monthlyGoals', 'g_lock')));
      await assertPermissionDenied(
        getDocs(
          query(collection(clientDb, 'users', uid, 'monthlyGoals'), where('userId', '==', uid))
        )
      );
      await assertPermissionDenied(
        setDoc(doc(clientDb, 'users', uid, 'monthlyGoals', 'g_new'), {
          userId: uid,
          title: 'Goal New',
          monthKey: '2026-12',
          completed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(
        updateDoc(doc(clientDb, 'users', uid, 'monthlyGoals', 'g_lock'), {
          completed: true,
          updatedAt: serverTimestamp(),
        })
      );
      await assertPermissionDenied(deleteDoc(doc(clientDb, 'users', uid, 'monthlyGoals', 'g_lock')));
    }

    // Even AFTER server Admin SDK deletes /users/u_deleting while lock remains active, client STILL cannot access/delete remaining subcollections or devices
    await harness.withSecurityRulesDisabled(async (db) => {
      await deleteDoc(doc(db, 'users', 'u_deleting'));
    });
    await assertPermissionDenied(getDoc(doc(uidLockedDb, 'users', 'u_deleting', 'devices', 'slot_1')));
    await assertPermissionDenied(
      getDocs(query(collection(uidLockedDb, 'users', 'u_deleting', 'devices'), where('userId', '==', 'u_deleting')))
    );
    await assertPermissionDenied(deleteDoc(doc(uidLockedDb, 'users', 'u_deleting', 'devices', 'slot_1')));
    await assertPermissionDenied(getDoc(doc(uidLockedDb, 'users', 'u_deleting', 'notes', 'n_lock')));
    await assertPermissionDenied(deleteDoc(doc(uidLockedDb, 'users', 'u_deleting', 'habits', 'h_lock')));
    await assertPermissionDenied(getDoc(doc(uidLockedDb, 'users', 'u_deleting', 'appState', 'heroBanner')));
  });

  it('11. Deletion locks isolate other users & immutable adminReviewLogs cleanly, enforce Admin self-lock, and restore normal access when cleared', async () => {
    await harness.withSecurityRulesDisabled(async (db) => {
      await setDoc(doc(db, 'users', 'u_safe'), {
        uid: 'u_safe',
        displayName: 'Safe User',
        email: 'safe@example.com',
        photoURL: '',
        preferences: DEFAULT_PREFS,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: Timestamp.fromMillis(1700000000000),
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_safe', 'notes', 'n_safe'), {
        userId: 'u_safe',
        title: 'آمنة',
        content: 'بيانات مستخدم آخر لا تتأثر',
        dateKey: '2026-12-10',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_admin'), {
        uid: 'u_admin',
        displayName: 'Admin',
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
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      await setDoc(doc(db, 'users', 'u_admin', 'notes', 'n_admin'), {
        userId: 'u_admin',
        title: 'Admin Note',
        content: 'Private',
        dateKey: '2026-12-10',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
      // Unrelated user has an active lock
      await setDoc(doc(db, 'accountDeletionLocks', 'uid_u_locked_other'), {
        lockType: 'uid',
        activeOperationId: 'del_other',
        uid: 'u_locked_other',
        emailHash: sha256LowerHex('lockedother@example.com'),
        updatedAt: '2026-12-14T00:00:00.000Z',
      });
    });

    const safeDb = harness.authenticatedFirestore('u_safe', {
      email: 'safe@example.com',
      email_verified: true,
    });
    const adminDb = harness.authenticatedFirestore('u_admin', {
      email: 'afnanva59@gmail.com',
      email_verified: true,
    });

    // Safe user and unlocked Admin remain 100% functional
    await assertSucceeds(getDoc(doc(safeDb, 'users', 'u_safe')));
    await assertSucceeds(getDoc(doc(safeDb, 'users', 'u_safe', 'notes', 'n_safe')));
    await assertSucceeds(getDocs(query(collection(adminDb, 'users'), limit(100))));
    await assertSucceeds(
      setDoc(doc(adminDb, 'adminReviewLogs', 'log_safe_audit'), {
        targetUid: 'u_safe',
        targetEmail: 'safe@example.com',
        targetDisplayName: 'Safe User',
        action: 'approve',
        previousAccountStatus: 'pending',
        nextAccountStatus: 'approved',
        previousLicenseStatus: 'inactive',
        nextLicenseStatus: 'active',
        note: 'Unaffected by other deletion lock',
        actorUid: 'u_admin',
        actorEmail: 'afnanva59@gmail.com',
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDocs(collection(adminDb, 'adminReviewLogs')));

    // When primary owner afnanva59@gmail.com has a deletion lock, their own data AND Admin access are blocked
    await harness.withSecurityRulesDisabled(async (db) => {
      await setDoc(doc(db, 'accountDeletionLocks', 'uid_u_admin'), {
        lockType: 'uid',
        activeOperationId: 'del_admin_1',
        uid: 'u_admin',
        emailHash: sha256LowerHex('afnanva59@gmail.com'),
        updatedAt: '2026-12-14T00:00:00.000Z',
      });
    });
    await assertPermissionDenied(getDoc(doc(adminDb, 'users', 'u_admin')));
    await assertPermissionDenied(getDoc(doc(adminDb, 'users', 'u_admin', 'notes', 'n_admin')));
    await assertPermissionDenied(getDocs(query(collection(adminDb, 'users'), limit(100))));
    await assertPermissionDenied(getDocs(collection(adminDb, 'adminReviewLogs')));

    // Removing the lock cleanly restores access
    await harness.withSecurityRulesDisabled(async (db) => {
      await deleteDoc(doc(db, 'accountDeletionLocks', 'uid_u_admin'));
    });
    await assertSucceeds(getDoc(doc(adminDb, 'users', 'u_admin')));
    await assertSucceeds(getDoc(doc(adminDb, 'users', 'u_admin', 'notes', 'n_admin')));
    await assertSucceeds(getDocs(collection(adminDb, 'adminReviewLogs')));
  });
});
