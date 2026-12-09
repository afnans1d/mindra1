import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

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

describe('Isolated L854 Diagnostic', () => {
  it('runs only setDoc on users/u_ok/habitEntries/h_missing_2026-12-09', async () => {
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
    });

    const okDb = testEnv
      .authenticatedContext('u_ok', { email: 'ok@example.com', email_verified: true })
      .firestore();

    await assertFails(
      setDoc(doc(okDb, 'users', 'u_ok', 'habitEntries', 'h_missing_2026-12-09'), {
        userId: 'u_ok',
        habitId: 'h_missing',
        dateKey: '2026-12-09',
        status: 'done',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });
});
