import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  getFirestore,
  terminate,
  type EmulatorMockTokenOptions,
  type Firestore,
} from 'firebase/firestore';
import { MINDRA_FIRESTORE_DATABASE_ID, MINDRA_PROJECT_ID } from '../src/lib/firebase';

export const FIRESTORE_RULES_PATH = path.resolve(__dirname, '../firestore.rules');
const FIREBASE_JSON_PATH = path.resolve(__dirname, '../firebase.json');

interface FirebaseJsonShape {
  firestore?: { database?: string; rules?: string };
  emulators?: {
    firestore?: { host?: string; port?: number };
  };
}

function parseHostAndPort(
  envValue: string | undefined,
  fallbackHost: string,
  fallbackPort: number
): { host: string; port: number } {
  if (!envValue) {
    return { host: fallbackHost, port: fallbackPort };
  }
  const url = new URL(`http://${envValue}`);
  return {
    host: url.hostname || fallbackHost,
    port: Number(url.port || fallbackPort),
  };
}

export function loadEmulatorConfig(): {
  projectId: string;
  databaseId: string;
  firestore: { host: string; port: number };
} {
  const raw = JSON.parse(fs.readFileSync(FIREBASE_JSON_PATH, 'utf8')) as FirebaseJsonShape;
  const databaseId = raw.firestore?.database || MINDRA_FIRESTORE_DATABASE_ID;
  if (databaseId !== MINDRA_FIRESTORE_DATABASE_ID) {
    throw new Error(
      `firebase.json firestore.database (${databaseId}) does not match app databaseId (${MINDRA_FIRESTORE_DATABASE_ID})`
    );
  }

  return {
    projectId: MINDRA_PROJECT_ID,
    databaseId,
    firestore: parseHostAndPort(
      process.env.FIRESTORE_EMULATOR_HOST,
      raw.emulators?.firestore?.host || '127.0.0.1',
      raw.emulators?.firestore?.port || 8080
    ),
  };
}

export type RulesMockTokenOptions = TokenOptions;

export interface NamedEmulatorHarness {
  readonly projectId: string;
  readonly databaseId: string;
  readonly testEnv: RulesTestEnvironment;
  authenticatedFirestore: (uid: string, tokenOptions?: RulesMockTokenOptions) => Firestore;
  unauthenticatedFirestore: () => Firestore;
  withSecurityRulesDisabled: (callback: (db: Firestore) => Promise<void>) => Promise<void>;
  withDefaultFirestoreRulesDisabled: (callback: (db: Firestore) => Promise<void>) => Promise<void>;
  clearFirestore: () => Promise<void>;
  cleanup: () => Promise<void>;
}

export async function createNamedEmulatorHarness(): Promise<NamedEmulatorHarness> {
  const cfg = loadEmulatorConfig();

  const testEnv = await initializeTestEnvironment({
    projectId: cfg.projectId,
    firestore: {
      rules: fs.readFileSync(FIRESTORE_RULES_PATH, 'utf8'),
      host: cfg.firestore.host,
      port: cfg.firestore.port,
    },
  });

  const trackedClients: Array<{ app: FirebaseApp; db: Firestore }> = [];

  const createModularFirestore = (
    mockUserToken?: EmulatorMockTokenOptions | string,
    track = true
  ): { app: FirebaseApp; db: Firestore } => {
    const appName = `_MindraRules_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const app = initializeApp({ projectId: cfg.projectId }, appName);
    const db = getFirestore(app, cfg.databaseId);
    if (mockUserToken !== undefined) {
      connectFirestoreEmulator(db, cfg.firestore.host, cfg.firestore.port, { mockUserToken });
    } else {
      connectFirestoreEmulator(db, cfg.firestore.host, cfg.firestore.port);
    }
    if (track) {
      trackedClients.push({ app, db });
    }
    return { app, db };
  };

  return {
    projectId: cfg.projectId,
    databaseId: cfg.databaseId,
    testEnv,
    authenticatedFirestore(uid: string, tokenOptions?: RulesMockTokenOptions): Firestore {
      return createModularFirestore({
        ...(tokenOptions as Record<string, unknown>),
        sub: uid,
      } as EmulatorMockTokenOptions).db;
    },
    unauthenticatedFirestore(): Firestore {
      return createModularFirestore(undefined).db;
    },
    async withSecurityRulesDisabled(callback: (db: Firestore) => Promise<void>): Promise<void> {
      const { app, db } = createModularFirestore('owner', false);
      try {
        await callback(db);
      } finally {
        await terminate(db).catch(() => {});
        await deleteApp(app).catch(() => {});
      }
    },
    async withDefaultFirestoreRulesDisabled(callback: (db: Firestore) => Promise<void>): Promise<void> {
      const appName = `_MindraDefaultRules_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const app = initializeApp({ projectId: cfg.projectId }, appName);
      const db = getFirestore(app);
      connectFirestoreEmulator(db, cfg.firestore.host, cfg.firestore.port, {
        mockUserToken: 'owner',
      });
      try {
        await callback(db);
      } finally {
        await terminate(db).catch(() => {});
        await deleteApp(app).catch(() => {});
      }
    },
    async clearFirestore(): Promise<void> {
      const clearNamedUrl = `http://${cfg.firestore.host}:${cfg.firestore.port}/emulator/v1/projects/${cfg.projectId}/databases/${encodeURIComponent(cfg.databaseId)}/documents`;
      const resp = await fetch(clearNamedUrl, { method: 'DELETE' });
      if (!resp.ok) {
        throw new Error(`Failed clearing named Firestore emulator database ${cfg.databaseId}: ${await resp.text()}`);
      }
      await testEnv.clearFirestore();
    },
    async cleanup(): Promise<void> {
      const clients = trackedClients.splice(0, trackedClients.length);
      await Promise.all(
        clients.map(async ({ app, db }) => {
          await terminate(db).catch(() => {});
          await deleteApp(app).catch(() => {});
        })
      );
      await testEnv.cleanup();
    },
  };
}
