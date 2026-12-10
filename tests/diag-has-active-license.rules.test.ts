import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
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

describe('Isolated hasActiveLicense Diagnostic via L433 allow get', () => {
  it('1. u_ok (approved/lifetime/active) succeeds on getDoc at L433', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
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
      await setDoc(doc(db, 'users', 'u_ok', 'habitEntries', 'h_diag_2026-12-09'), {
        userId: 'u_ok',
        habitId: 'h_diag',
        dateKey: '2026-12-09',
        status: 'done',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
    });

    const okDb = testEnv
      .authenticatedContext('u_ok', { email: 'ok@example.com', email_verified: true })
      .firestore();

    const okSnap = await assertSucceeds(
      getDoc(doc(okDb, 'users', 'u_ok', 'habitEntries', 'h_diag_2026-12-09'))
    );
    expect(okSnap.exists()).toBe(true);
  });

  it('2. u_pend (pending/none/inactive) fails on getDoc at L433', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users', 'u_pend'), {
        uid: 'u_pend',
        displayName: 'مستخدم قيد المراجعة',
        email: 'pend@example.com',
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
      await setDoc(doc(db, 'users', 'u_pend', 'habitEntries', 'h_diag_2026-12-09'), {
        userId: 'u_pend',
        habitId: 'h_diag',
        dateKey: '2026-12-09',
        status: 'done',
        createdAt: Timestamp.fromMillis(1700000000000),
        updatedAt: Timestamp.fromMillis(1700000000000),
      });
    });

    const pendDb = testEnv
      .authenticatedContext('u_pend', { email: 'pend@example.com', email_verified: true })
      .firestore();

    await assertFails(
      getDoc(doc(pendDb, 'users', 'u_pend', 'habitEntries', 'h_diag_2026-12-09'))
    );
  });
});
