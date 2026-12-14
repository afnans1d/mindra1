import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');
const RULES_PATH = path.join(ROOT, 'firestore.rules');
const FIREBASE_JSON_PATH = path.join(ROOT, 'firebase.json');
const FIREBASE_TS_PATH = path.join(ROOT, 'src/lib/firebase.ts');

const SERVER_TIME = Symbol('request.time');

interface AuthToken {
  uid: string;
  email: string;
  email_verified: boolean;
  accountDeletionPending?: boolean;
}

type DocRecord = Record<string, unknown>;

interface SimDb {
  users: Map<string, DocRecord>;
  devices: Map<string, DocRecord>; // key: `${uid}/${slotId}`
  appState: Map<string, DocRecord>; // key: `${uid}/${stateKey}`
  habits: Map<string, DocRecord>; // key: `${uid}/${habitId}`
  notes: Map<string, DocRecord>; // key: `${uid}/${noteId}`
  dailyMetrics: Map<string, DocRecord>; // key: `${uid}/${dateKey}`
  adminReviewLogs: Map<string, DocRecord>;
  accountDeletionRecords: Map<string, DocRecord>;
  accountDeletionLocks: Map<string, DocRecord>;
}

function createEmptyDb(): SimDb {
  return {
    users: new Map(),
    devices: new Map(),
    appState: new Map(),
    habits: new Map(),
    notes: new Map(),
    dailyMetrics: new Map(),
    adminReviewLogs: new Map(),
    accountDeletionRecords: new Map(),
    accountDeletionLocks: new Map(),
  };
}

function isValidId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

function isDateKey(val: unknown): val is string {
  return typeof val === 'string' && val.length === 10 && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(val);
}

function isAdmin(auth: AuthToken | null): boolean {
  return Boolean(
    auth &&
      auth.email_verified === true &&
      typeof auth.email === 'string' &&
      auth.email.toLowerCase() === 'afnanva59@gmail.com'
  );
}

function isVerifiedOwner(auth: AuthToken | null, userId: string): boolean {
  return Boolean(auth && auth.uid === userId && auth.email_verified === true);
}

function hasActiveLicense(db: SimDb, userId: string): boolean {
  const userData = db.users.get(userId);
  if (!userData) return false;
  return (
    userData.accountStatus === 'approved' &&
    userData.licenseStatus === 'active' &&
    userData.licenseType === 'lifetime'
  );
}

function hasAppAccess(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  return (
    isVerifiedOwner(auth, userId) &&
    !hasUnresolvedDeletionLock(db, auth, userId) &&
    (isAdmin(auth) || hasActiveLicense(db, userId))
  );
}

function hasAllKeys(obj: DocRecord, keys: string[]): boolean {
  return keys.every((k) => k in obj);
}

function hasOnlyKeys(obj: DocRecord, keys: string[]): boolean {
  return Object.keys(obj).every((k) => keys.includes(k));
}

function affectedKeysOnly(existing: DocRecord, incoming: DocRecord, allowed: string[]): boolean {
  const keys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  for (const k of keys) {
    if (existing[k] !== incoming[k] && !allowed.includes(k)) {
      return false;
    }
  }
  return true;
}

function isValidPreferences(prefs: unknown): boolean {
  if (!prefs || typeof prefs !== 'object') return false;
  const p = prefs as DocRecord;
  return (
    hasAllKeys(p, ['theme', 'locale', 'weekStartsOn']) &&
    hasOnlyKeys(p, ['theme', 'locale', 'weekStartsOn', 'colorTheme']) &&
    (p.theme === 'light' || p.theme === 'dark') &&
    (p.locale === 'ar' || p.locale === 'en') &&
    typeof p.weekStartsOn === 'number' &&
    Number.isInteger(p.weekStartsOn) &&
    p.weekStartsOn >= 0 &&
    p.weekStartsOn <= 6
  );
}

function isValidUserProfile(data: DocRecord, userId: string): boolean {
  return (
    hasAllKeys(data, [
      'uid',
      'displayName',
      'email',
      'photoURL',
      'preferences',
      'accountStatus',
      'licenseType',
      'licenseStatus',
      'reviewedBy',
      'reviewNote',
      'createdAt',
      'updatedAt',
    ]) &&
    hasOnlyKeys(data, [
      'uid',
      'displayName',
      'email',
      'photoURL',
      'preferences',
      'accountStatus',
      'licenseType',
      'licenseStatus',
      'maxDevices',
      'reviewedAt',
      'reviewedBy',
      'reviewNote',
      'createdAt',
      'updatedAt',
    ]) &&
    data.uid === userId &&
    typeof data.displayName === 'string' &&
    data.displayName.length <= 80 &&
    typeof data.email === 'string' &&
    data.email.length <= 254 &&
    typeof data.photoURL === 'string' &&
    data.photoURL.length <= 1000 &&
    isValidPreferences(data.preferences) &&
    ['pending', 'approved', 'rejected', 'suspended'].includes(String(data.accountStatus)) &&
    ['none', 'lifetime'].includes(String(data.licenseType)) &&
    ['inactive', 'active', 'revoked'].includes(String(data.licenseStatus)) &&
    (!('maxDevices' in data) ||
      (typeof data.maxDevices === 'number' &&
        Number.isInteger(data.maxDevices) &&
        data.maxDevices >= 1 &&
        data.maxDevices <= 999)) &&
    (!('reviewedAt' in data) || data.reviewedAt === null || data.reviewedAt === SERVER_TIME || typeof data.reviewedAt === 'number') &&
    typeof data.reviewedBy === 'string' &&
    data.reviewedBy.length <= 254 &&
    typeof data.reviewNote === 'string' &&
    data.reviewNote.length <= 400 &&
    Boolean(data.createdAt) &&
    Boolean(data.updatedAt)
  );
}

function isValidDeviceSlot(data: DocRecord, userId: string, slotId: string): boolean {
  return (
    hasAllKeys(data, ['userId', 'slotId', 'deviceId', 'label', 'userAgentShort', 'createdAt', 'lastSeenAt']) &&
    hasOnlyKeys(data, ['userId', 'slotId', 'deviceId', 'label', 'userAgentShort', 'createdAt', 'lastSeenAt']) &&
    data.userId === userId &&
    isValidId(slotId) &&
    data.slotId === slotId &&
    typeof data.deviceId === 'string' &&
    data.deviceId.length >= 8 &&
    data.deviceId.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(data.deviceId) &&
    typeof data.label === 'string' &&
    data.label.length >= 1 &&
    data.label.length <= 80 &&
    typeof data.userAgentShort === 'string' &&
    data.userAgentShort.length <= 160 &&
    Boolean(data.createdAt) &&
    Boolean(data.lastSeenAt)
  );
}

function sha256EmailLower(email: string): string {
  return crypto.createHash('sha256').update(email.toLowerCase(), 'utf8').digest('hex').toLowerCase();
}

function hasUnresolvedDeletionLock(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  if (auth?.accountDeletionPending === true) return true;
  if (db.accountDeletionLocks.has(`uid_${userId}`)) return true;
  if (auth && typeof auth.email === 'string' && auth.email.length > 0) {
    const emailHash = sha256EmailLower(auth.email);
    if (db.accountDeletionLocks.has(`email_${emailHash}`)) return true;
  }
  return false;
}

function evalUserGet(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  if (!isValidId(userId) || !auth) return false;
  if (auth.uid === userId) {
    return !hasUnresolvedDeletionLock(db, auth, userId);
  }
  return isAdmin(auth) && !hasUnresolvedDeletionLock(db, auth, auth.uid);
}

function evalDeletionRecordGet(db: SimDb, auth: AuthToken | null, operationId: string): boolean {
  if (!isValidId(operationId)) return false;
  const existing = db.accountDeletionRecords.get(operationId);
  return Boolean((auth && existing && existing.uid === auth.uid) || isAdmin(auth));
}

function evalDeletionRecordWrite(): boolean {
  return false;
}

function evalDeletionRecordList(): boolean {
  return false;
}

function evalDeletionLockAccess(): boolean {
  return false;
}

// Mirrors firestore.rules rule-by-rule evaluation
function evalUserCreate(
  auth: AuthToken | null,
  userId: string,
  incoming: DocRecord,
  db?: SimDb
): boolean {
  return (
    isValidId(userId) &&
    isVerifiedOwner(auth, userId) &&
    (!db || !hasUnresolvedDeletionLock(db, auth, userId)) &&
    isValidUserProfile(incoming, userId) &&
    incoming.uid === auth!.uid &&
    incoming.accountStatus === 'pending' &&
    incoming.licenseType === 'none' &&
    incoming.licenseStatus === 'inactive' &&
    !('maxDevices' in incoming) &&
    (!('reviewedAt' in incoming) || incoming.reviewedAt === null) &&
    incoming.reviewedBy === '' &&
    incoming.reviewNote === '' &&
    incoming.createdAt === SERVER_TIME &&
    incoming.updatedAt === SERVER_TIME
  );
}

function evalUserUpdate(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  patch: DocRecord
): boolean {
  const existing = db.users.get(userId);
  if (!existing) return false;
  const incoming: DocRecord = { ...existing, ...patch };
  if (
    !isValidId(userId) ||
    !auth ||
    auth.email_verified !== true ||
    hasUnresolvedDeletionLock(db, auth, userId) ||
    (auth.uid !== userId && hasUnresolvedDeletionLock(db, auth, auth.uid)) ||
    !isValidUserProfile(incoming, userId) ||
    ('uid' in existing && typeof existing.uid === 'string' && existing.uid === userId && incoming.uid !== existing.uid) ||
    ('createdAt' in existing && existing.createdAt && incoming.createdAt !== existing.createdAt) ||
    incoming.updatedAt !== SERVER_TIME
  ) {
    return false;
  }

  const tier1And2Keys = [
    'uid',
    'displayName',
    'email',
    'photoURL',
    'preferences',
    'createdAt',
    'accountStatus',
    'licenseType',
    'licenseStatus',
    'maxDevices',
    'reviewedAt',
    'reviewedBy',
    'reviewNote',
    'updatedAt',
  ];

  const canAdminOrLegacyBackfill =
    ((isAdmin(auth) &&
      (!('reviewedAt' in incoming) || incoming.reviewedAt === null || incoming.reviewedAt === SERVER_TIME) &&
      (incoming.reviewedBy === '' ||
        String(incoming.reviewedBy).toLowerCase() === auth!.email.toLowerCase())) ||
      (isVerifiedOwner(auth, userId) &&
        !('accountStatus' in existing) &&
        incoming.accountStatus === 'pending' &&
        incoming.licenseType === 'none' &&
        incoming.licenseStatus === 'inactive' &&
        (!('maxDevices' in incoming) || incoming.maxDevices === 2) &&
        (!('reviewedAt' in incoming) || incoming.reviewedAt === null) &&
        incoming.reviewedBy === '' &&
        incoming.reviewNote === '')) &&
    (!('displayName' in existing) ||
      typeof existing.displayName !== 'string' ||
      incoming.displayName === existing.displayName) &&
    (!('email' in existing) || typeof existing.email !== 'string' || incoming.email === existing.email) &&
    (!('photoURL' in existing) ||
      typeof existing.photoURL !== 'string' ||
      incoming.photoURL === existing.photoURL) &&
    (!('preferences' in existing) ||
      !isValidPreferences(existing.preferences) ||
      JSON.stringify(incoming.preferences) === JSON.stringify(existing.preferences)) &&
    affectedKeysOnly(existing, incoming, tier1And2Keys);

  // Tier 3: Licensed owner (or verified primary owner) preferences / profile only
  const canLicensedOwnerUpdate =
    isVerifiedOwner(auth, userId) &&
    'accountStatus' in existing &&
    'licenseType' in existing &&
    'licenseStatus' in existing &&
    'reviewedBy' in existing &&
    'reviewNote' in existing &&
    (isAdmin(auth) ||
      (existing.accountStatus === 'approved' &&
        existing.licenseStatus === 'active' &&
        existing.licenseType === 'lifetime')) &&
    incoming.accountStatus === existing.accountStatus &&
    incoming.licenseType === existing.licenseType &&
    incoming.licenseStatus === existing.licenseStatus &&
    ((!('maxDevices' in existing) && !('maxDevices' in incoming)) ||
      ('maxDevices' in existing && 'maxDevices' in incoming && incoming.maxDevices === existing.maxDevices)) &&
    incoming.reviewedBy === existing.reviewedBy &&
    incoming.reviewNote === existing.reviewNote &&
    ((!('reviewedAt' in existing) && (!('reviewedAt' in incoming) || incoming.reviewedAt === null)) ||
      ('reviewedAt' in existing && 'reviewedAt' in incoming && incoming.reviewedAt === existing.reviewedAt)) &&
    (affectedKeysOnly(existing, incoming, ['displayName', 'photoURL', 'email', 'updatedAt']) ||
      affectedKeysOnly(existing, incoming, ['preferences', 'updatedAt']) ||
      affectedKeysOnly(existing, incoming, ['displayName', 'preferences', 'updatedAt']));

  return canAdminOrLegacyBackfill || canLicensedOwnerUpdate;
}

function evalUserDelete(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  return isValidId(userId) && hasAppAccess(db, auth, userId);
}

function evalUsersList(auth: AuthToken | null, db?: SimDb): boolean {
  return Boolean(auth && isAdmin(auth) && (!db || !hasUnresolvedDeletionLock(db, auth, auth.uid)));
}

function evalHabitReadOrWrite(db: SimDb, auth: AuthToken | null, userId: string, habitId: string): boolean {
  return isValidId(userId) && isValidId(habitId) && hasAppAccess(db, auth, userId);
}

function evalHabitEntryReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  entryId: string
): boolean {
  return isValidId(userId) && isValidId(entryId) && hasAppAccess(db, auth, userId);
}

function evalNoteReadOrWrite(db: SimDb, auth: AuthToken | null, userId: string, noteId: string): boolean {
  return isValidId(userId) && isValidId(noteId) && hasAppAccess(db, auth, userId);
}

function evalDailyMetricRead(db: SimDb, auth: AuthToken | null, userId: string, dateKey: string): boolean {
  return isValidId(userId) && isDateKey(dateKey) && hasAppAccess(db, auth, userId);
}

function evalMonthlyGoalReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  goalId: string
): boolean {
  return isValidId(userId) && isValidId(goalId) && hasAppAccess(db, auth, userId);
}

function evalAppStateReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  stateKey: string
): boolean {
  return (
    isValidId(userId) &&
    (stateKey === 'heroBanner' || stateKey === 'calendarPlanner') &&
    hasAppAccess(db, auth, userId)
  );
}

function evalDeviceCreate(db: SimDb, auth: AuthToken | null, userId: string, slotId: string, incoming: DocRecord): boolean {
  return (
    isValidId(userId) &&
    isValidId(slotId) &&
    hasAppAccess(db, auth, userId) &&
    isValidDeviceSlot(incoming, userId, slotId) &&
    incoming.userId === auth!.uid &&
    incoming.createdAt === SERVER_TIME &&
    incoming.lastSeenAt === SERVER_TIME
  );
}

function evalDeviceUpdate(db: SimDb, auth: AuthToken | null, userId: string, slotId: string, patch: DocRecord): boolean {
  const existing = db.devices.get(`${userId}/${slotId}`);
  if (!existing) return false;
  const incoming = { ...existing, ...patch };
  return (
    isValidId(userId) &&
    isValidId(slotId) &&
    hasAppAccess(db, auth, userId) &&
    isValidDeviceSlot(incoming, userId, slotId) &&
    incoming.userId === existing.userId &&
    incoming.slotId === existing.slotId &&
    incoming.deviceId === existing.deviceId &&
    incoming.createdAt === existing.createdAt &&
    incoming.lastSeenAt === SERVER_TIME &&
    affectedKeysOnly(existing, incoming, ['label', 'userAgentShort', 'lastSeenAt'])
  );
}

function evalDeviceGet(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  slotId: string
): boolean {
  if (!isValidId(userId) || !isValidId(slotId) || !auth) return false;
  if (isVerifiedOwner(auth, userId)) {
    return !hasUnresolvedDeletionLock(db, auth, userId);
  }
  return isAdmin(auth) && auth.uid !== userId && !hasUnresolvedDeletionLock(db, auth, auth.uid);
}

function evalDeviceList(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  if (!auth) return false;
  if (isVerifiedOwner(auth, userId)) {
    return !hasUnresolvedDeletionLock(db, auth, userId);
  }
  return isAdmin(auth) && auth.uid !== userId && !hasUnresolvedDeletionLock(db, auth, auth.uid);
}

function evalDeviceDelete(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  slotId: string,
  atomicUserDeleted = false
): boolean {
  return (
    isValidId(userId) &&
    isValidId(slotId) &&
    Boolean(auth) &&
    !hasUnresolvedDeletionLock(db, auth, userId) &&
    ((isAdmin(auth) && !hasUnresolvedDeletionLock(db, auth, auth!.uid)) ||
      (hasAppAccess(db, auth, userId) && atomicUserDeleted) ||
      (isVerifiedOwner(auth, userId) && !db.users.has(userId)))
  );
}

function evalAdminLogReadOrList(auth: AuthToken | null, db?: SimDb): boolean {
  return Boolean(auth && isAdmin(auth) && (!db || !hasUnresolvedDeletionLock(db, auth, auth.uid)));
}

function evalAdminLogCreate(
  auth: AuthToken | null,
  logId: string,
  incoming: DocRecord,
  db?: SimDb
): boolean {
  return (
    isValidId(logId) &&
    Boolean(auth) &&
    isAdmin(auth) &&
    (!db || !hasUnresolvedDeletionLock(db, auth, auth!.uid)) &&
    hasAllKeys(incoming, [
      'targetUid',
      'targetEmail',
      'targetDisplayName',
      'action',
      'previousAccountStatus',
      'nextAccountStatus',
      'previousLicenseStatus',
      'nextLicenseStatus',
      'note',
      'actorUid',
      'actorEmail',
      'createdAt',
    ]) &&
    incoming.actorUid === auth!.uid &&
    String(incoming.actorEmail).toLowerCase() === auth!.email.toLowerCase() &&
    incoming.createdAt === SERVER_TIME
  );
}

describe('Firestore config & rules static contract', () => {
  it('targets named database ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01 in firebase.json and client SDK', () => {
    const firebaseJson = JSON.parse(fs.readFileSync(FIREBASE_JSON_PATH, 'utf8'));
    expect(firebaseJson.firestore?.rules).toBe('firestore.rules');
    expect(firebaseJson.firestore?.database).toBe('ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01');

    const firebaseTs = fs.readFileSync(FIREBASE_TS_PATH, 'utf8');
    expect(firebaseTs).toContain('ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01');
  });

  it('keeps firestore.rules hardened for verified primary owner direct access, unlimited devices, appState sync, pending default, and immutable audit logs', () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    expect(rules).toContain("request.auth.token.email.lower() == 'afnanva59@gmail.com'");
    expect(rules).not.toContain("slotId in ['slot_1', 'slot_2']");
    expect(rules).toContain('hasAppAccess(userId)');
    expect(rules).toContain('match /appState/{stateKey}');
    expect(rules).toContain('isValidHeroBannerState(');
    expect(rules).toContain('isValidCalendarPlannerState(');
    expect(rules).toContain('allow update, delete: if false;');
    expect(rules).toContain('allow list: if isAdmin() && !hasUnresolvedDeletionLock(request.auth.uid);');
    expect(rules).toContain("incoming().accountStatus == 'pending'");
    expect(rules).toContain('hasActiveLicense(userId)');
    expect(rules).toContain("'email_verified' in request.auth.token");
    expect(rules).toContain('userDocExists(userId)');
    expect(rules).toContain('hasActiveLicenseFields(get(/databases/$(database)/documents/users/$(userId)).data)');
    expect(rules).toContain('canAdminOrLegacyBackfillUser(userId, ex, inc, adminEmail)');
    expect(rules).toContain('hasDeletionLockTokenClaim()');
    expect(rules).toContain('hasUnresolvedDeletionLock(userId)');
    expect(rules).toContain('match /accountDeletionRecords/{operationId}');
    expect(rules).toContain('match /accountDeletionLocks/{lockKey}');
    expect(rules).toContain('allow list, create, update, delete: if false;');
    // Ensure isValidPreferences is expanded only in isValidPreferences definition, isValidUserProfile, and the shared backfill guard
    expect(rules.match(/isValidPreferences\(/g)?.length).toBe(3);
  });

  it('wires hardened storage.rules in firebase.json scoped strictly to verified user/{userId} files', () => {
    const firebaseJson = JSON.parse(fs.readFileSync(FIREBASE_JSON_PATH, 'utf8'));
    expect(firebaseJson.storage?.rules).toBe('storage.rules');

    const storageRulesPath = path.join(ROOT, 'storage.rules');
    expect(fs.existsSync(storageRulesPath)).toBe(true);
    const storageRules = fs.readFileSync(storageRulesPath, 'utf8');
    expect(storageRules).toContain('rules_version = \'2\';');
    expect(storageRules).toContain('match /users/{userId}/{allPaths=**}');
    expect(storageRules).toContain('request.auth.uid == userId');
    expect(storageRules).toContain("request.auth.token.email_verified == true");
    expect(storageRules).toContain('allow read: if isSignedInVerifiedOwner(userId);');
    expect(storageRules).toContain('allow delete: if isSignedInVerifiedOwner(userId);');
    expect(storageRules).toContain('allow read, write: if false;');
  });
});

describe('Firestore Security Rules Simulation (8 required scenarios)', () => {
  const defaultPrefs = { theme: 'light', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' };

  it('1. New user: defaults strictly to pending/inactive, cannot self-approve, cannot access app data', () => {
    const db = createEmptyDb();
    const newUser: AuthToken = { uid: 'u_new', email: 'new@example.com', email_verified: true };

    // Valid signup create (without maxDevices)
    const validCreate: DocRecord = {
      uid: 'u_new',
      displayName: 'مستخدم جديد',
      email: 'new@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
      reviewedAt: null,
      reviewedBy: '',
      reviewNote: '',
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    };
    expect(evalUserCreate(newUser, 'u_new', validCreate)).toBe(true);
    expect(evalUserCreate(newUser, 'u_new', { ...validCreate, maxDevices: 2 })).toBe(false);
    db.users.set('u_new', validCreate);

    // Self-approve on create blocked
    expect(
      evalUserCreate(newUser, 'u_new', {
        ...validCreate,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
      })
    ).toBe(false);

    // Self-upgrade via update blocked
    expect(
      evalUserUpdate(db, newUser, 'u_new', {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);

    // Subcollections & admin logs blocked
    expect(evalHabitReadOrWrite(db, newUser, 'u_new', 'h1')).toBe(false);
    expect(evalNoteReadOrWrite(db, newUser, 'u_new', 'n1')).toBe(false);
    expect(evalDailyMetricRead(db, newUser, 'u_new', '2026-12-09')).toBe(false);
    expect(evalAdminLogReadOrList(newUser)).toBe(false);
  });

  it('2. Legacy user: blocked before approval without losing old data, regains full access after Admin approval', () => {
    const db = createEmptyDb();
    const legacyAuth: AuthToken = { uid: 'u_legacy', email: 'old@example.com', email_verified: true };
    const adminAuth: AuthToken = { uid: 'u_admin', email: 'afnanva59@gmail.com', email_verified: true };

    // Old /users doc missing accountStatus/licenseType/licenseStatus
    db.users.set('u_legacy', {
      uid: 'u_legacy',
      displayName: 'حساب قديم',
      email: 'old@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });
    // Pre-existing legacy habit & note
    db.habits.set('u_legacy/h_old', { userId: 'u_legacy', title: 'قراءة قديمة' });
    db.notes.set('u_legacy/n_old', { userId: 'u_legacy', title: 'يومية قديمة' });

    // Before approval: blocked from accessing subcollections & blocked from self-approving backfill
    expect(evalHabitReadOrWrite(db, legacyAuth, 'u_legacy', 'h_old')).toBe(false);
    expect(
      evalUserUpdate(db, legacyAuth, 'u_legacy', {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);

    // Allowed safe backfill strictly to pending/inactive
    expect(
      evalUserUpdate(db, legacyAuth, 'u_legacy', {
        accountStatus: 'pending',
        licenseType: 'none',
        licenseStatus: 'inactive',
        maxDevices: 2,
        reviewedAt: null,
        reviewedBy: '',
        reviewNote: '',
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);

    // Admin approves legacy user directly (even before user backfilled!)
    const adminApprovePatch: DocRecord = {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
      maxDevices: 2,
      reviewedAt: SERVER_TIME,
      reviewedBy: 'afnanva59@gmail.com',
      reviewNote: 'تفعيل حساب قديم',
      updatedAt: SERVER_TIME,
    };
    expect(evalUserUpdate(db, adminAuth, 'u_legacy', adminApprovePatch)).toBe(true);
    db.users.set('u_legacy', { ...db.users.get('u_legacy')!, ...adminApprovePatch });

    // After approval: legacy user accesses ALL old habits, notes, metrics seamlessly
    expect(evalHabitReadOrWrite(db, legacyAuth, 'u_legacy', 'h_old')).toBe(true);
    expect(evalNoteReadOrWrite(db, legacyAuth, 'u_legacy', 'n_old')).toBe(true);
    expect(evalDailyMetricRead(db, legacyAuth, 'u_legacy', '2026-12-09')).toBe(true);

    // Incomplete legacy shape (missing uid, photoURL, createdAt, weekStartsOn): repaired in place without losing displayName/theme
    db.users.set('u_legacy_sparse', {
      displayName: 'اسم قديم أصلي',
      email: 'sparse@example.com',
      preferences: { theme: 'dark', locale: 'ar' },
      updatedAt: 1700000000,
    });
    // Admin CANNOT overwrite existing original displayName!
    expect(
      evalUserUpdate(db, adminAuth, 'u_legacy_sparse', {
        uid: 'u_legacy_sparse',
        displayName: 'اسم مغير',
        photoURL: '',
        preferences: { theme: 'dark', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
        createdAt: 1700000000,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: SERVER_TIME,
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);
    // Admin CAN fill only missing structural fields while preserving original displayName/theme!
    expect(
      evalUserUpdate(db, adminAuth, 'u_legacy_sparse', {
        uid: 'u_legacy_sparse',
        photoURL: '',
        preferences: { theme: 'dark', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
        createdAt: 1700000000,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: SERVER_TIME,
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);

    // Legacy doc with explicit null values (photoURL: null, createdAt: null) is also repairable in place
    db.users.set('u_legacy_nulls', {
      uid: 'u_legacy_nulls',
      displayName: 'اسم أصلي محفوظ',
      email: 'nulls@example.com',
      photoURL: null,
      createdAt: null,
      preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6, colorTheme: 'sky_mist' },
      updatedAt: 1700000000,
    });
    expect(
      evalUserUpdate(db, adminAuth, 'u_legacy_nulls', {
        photoURL: '',
        createdAt: 1700000000,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: SERVER_TIME,
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);
  });

  it('3. Approved user: accesses own subcollections & preferences, blocked from license escalation or cross-user access', () => {
    const db = createEmptyDb();
    const approvedAuth: AuthToken = { uid: 'u_ok', email: 'ok@example.com', email_verified: true };
    db.users.set('u_ok', {
      uid: 'u_ok',
      displayName: 'مستخدم مفعّل',
      email: 'ok@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
      maxDevices: 2,
      reviewedAt: SERVER_TIME,
      reviewedBy: 'afnanva59@gmail.com',
      reviewNote: '',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });

    expect(evalHabitReadOrWrite(db, approvedAuth, 'u_ok', 'h1')).toBe(true);
    expect(
      evalUserUpdate(db, approvedAuth, 'u_ok', {
        preferences: { ...defaultPrefs, theme: 'dark' },
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);

    // Cannot tamper with reviewNote or maxDevices
    expect(
      evalUserUpdate(db, approvedAuth, 'u_ok', {
        reviewNote: 'hacked',
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);

    // Cross-user access & user listing blocked
    expect(evalHabitReadOrWrite(db, approvedAuth, 'u_other', 'h1')).toBe(false);
    expect(evalUsersList(approvedAuth)).toBe(false);
  });

  it('4. Rejected user: cannot read, write, bypass via direct Firebase calls, or self-reactivate', () => {
    const db = createEmptyDb();
    const rejectedAuth: AuthToken = { uid: 'u_rej', email: 'rej@example.com', email_verified: true };
    db.users.set('u_rej', {
      uid: 'u_rej',
      displayName: 'مرفوض',
      email: 'rej@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'rejected',
      licenseType: 'none',
      licenseStatus: 'inactive',
      maxDevices: 2,
      reviewedAt: SERVER_TIME,
      reviewedBy: 'afnanva59@gmail.com',
      reviewNote: 'غير مكتمل',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });

    expect(evalHabitReadOrWrite(db, rejectedAuth, 'u_rej', 'h1')).toBe(false);
    expect(evalNoteReadOrWrite(db, rejectedAuth, 'u_rej', 'n1')).toBe(false);
    expect(evalUserDelete(db, rejectedAuth, 'u_rej')).toBe(false);
    expect(
      evalUserUpdate(db, rejectedAuth, 'u_rej', {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);
    expect(
      evalUserUpdate(db, rejectedAuth, 'u_rej', {
        preferences: { ...defaultPrefs, theme: 'dark' },
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);
  });

  it('5. Suspended / Revoked user: instant block across all collections and direct Firebase writes', () => {
    const db = createEmptyDb();
    const susAuth: AuthToken = { uid: 'u_sus', email: 'sus@example.com', email_verified: true };
    db.users.set('u_sus', {
      uid: 'u_sus',
      displayName: 'موقوف',
      email: 'sus@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'suspended',
      licenseType: 'lifetime',
      licenseStatus: 'active',
      maxDevices: 2,
      reviewedAt: SERVER_TIME,
      reviewedBy: 'afnanva59@gmail.com',
      reviewNote: 'إيقاف مؤقت',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });

    expect(evalHabitReadOrWrite(db, susAuth, 'u_sus', 'h1')).toBe(false);
    expect(evalDailyMetricRead(db, susAuth, 'u_sus', '2026-12-09')).toBe(false);
    expect(
      evalUserUpdate(db, susAuth, 'u_sus', {
        accountStatus: 'approved',
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);

    // Revoked license even if accountStatus was 'approved'
    db.users.set('u_sus', {
      ...db.users.get('u_sus')!,
      accountStatus: 'approved',
      licenseStatus: 'revoked',
    });
    expect(evalHabitReadOrWrite(db, susAuth, 'u_sus', 'h1')).toBe(false);
    expect(evalNoteReadOrWrite(db, susAuth, 'u_sus', 'n1')).toBe(false);
  });

  it('6. Verified primary owner (afnanva59@gmail.com) gets direct app access without approval; unverified stays blocked; audit logs immutable', () => {
    const db = createEmptyDb();
    const unverifiedAdmin: AuthToken = {
      uid: 'u_admin',
      email: 'afnanva59@gmail.com',
      email_verified: false,
    };
    const verifiedAdmin: AuthToken = {
      uid: 'u_admin',
      email: 'afnanva59@gmail.com',
      email_verified: true,
    };
    const regularUser: AuthToken = {
      uid: 'u_regular',
      email: 'regular@example.com',
      email_verified: true,
    };

    // Primary owner profile starts with pending/inactive by rule create contract
    db.users.set('u_admin', {
      uid: 'u_admin',
      displayName: 'أفنان',
      email: 'afnanva59@gmail.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
      maxDevices: 2,
      reviewedAt: null,
      reviewedBy: '',
      reviewNote: '',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });
    db.users.set('u_regular', {
      uid: 'u_regular',
      displayName: 'مستخدم',
      email: 'regular@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
      maxDevices: 2,
      reviewedAt: null,
      reviewedBy: '',
      reviewNote: '',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });

    // Unverified email cannot act as owner or access tracker
    expect(evalUsersList(unverifiedAdmin)).toBe(false);
    expect(evalAdminLogReadOrList(unverifiedAdmin)).toBe(false);
    expect(evalHabitReadOrWrite(db, unverifiedAdmin, 'u_admin', 'h1')).toBe(false);

    // Verified afnanva59@gmail.com enters app & syncs habits/appState/preferences directly without waiting for approved
    expect(evalHabitReadOrWrite(db, verifiedAdmin, 'u_admin', 'h1')).toBe(true);
    expect(evalAppStateReadOrWrite(db, verifiedAdmin, 'u_admin', 'heroBanner')).toBe(true);
    expect(
      evalUserUpdate(db, verifiedAdmin, 'u_admin', {
        preferences: { ...defaultPrefs, theme: 'dark' },
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);

    // Cross-account operations still follow hardened rules & audit logs stay immutable
    expect(evalUsersList(verifiedAdmin)).toBe(true);
    expect(evalAdminLogReadOrList(verifiedAdmin)).toBe(true);
    expect(
      evalUserUpdate(db, verifiedAdmin, 'u_regular', {
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: SERVER_TIME,
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);

    const logPayload: DocRecord = {
      targetUid: 'u_regular',
      targetEmail: 'regular@example.com',
      targetDisplayName: 'مستخدم',
      action: 'approve',
      previousAccountStatus: 'pending',
      nextAccountStatus: 'approved',
      previousLicenseStatus: 'inactive',
      nextLicenseStatus: 'active',
      note: '',
      actorUid: 'u_admin',
      actorEmail: 'afnanva59@gmail.com',
      createdAt: SERVER_TIME,
    };
    expect(evalAdminLogCreate(regularUser, 'log_1', logPayload)).toBe(false);
    expect(evalAdminLogCreate(verifiedAdmin, 'log_1', logPayload)).toBe(true);
  });

  it('7. Unlimited devices per verified account allowed; deviceId hijacking blocked; atomic account deletion removes all devices', () => {
    const db = createEmptyDb();
    const owner: AuthToken = { uid: 'u_dev', email: 'dev@example.com', email_verified: true };
    const admin: AuthToken = { uid: 'u_admin', email: 'afnanva59@gmail.com', email_verified: true };

    db.users.set('u_dev', {
      uid: 'u_dev',
      displayName: 'عدة أجهزة',
      email: 'dev@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
      maxDevices: 2,
      reviewedAt: SERVER_TIME,
      reviewedBy: 'afnanva59@gmail.com',
      reviewNote: '',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });

    const dev1: DocRecord = {
      userId: 'u_dev',
      slotId: 'dev_first_123456',
      deviceId: 'dev_first_123456',
      label: 'Mac • Chrome',
      userAgentShort: 'Mac',
      createdAt: SERVER_TIME,
      lastSeenAt: SERVER_TIME,
    };
    const dev2: DocRecord = {
      userId: 'u_dev',
      slotId: 'dev_second_12345',
      deviceId: 'dev_second_12345',
      label: 'iPhone • Safari',
      userAgentShort: 'iPhone',
      createdAt: SERVER_TIME,
      lastSeenAt: SERVER_TIME,
    };
    const dev3: DocRecord = {
      userId: 'u_dev',
      slotId: 'dev_third_999999',
      deviceId: 'dev_third_999999',
      label: 'iPad • Safari',
      userAgentShort: 'iPad',
      createdAt: SERVER_TIME,
      lastSeenAt: SERVER_TIME,
    };

    expect(evalDeviceCreate(db, owner, 'u_dev', 'dev_first_123456', dev1)).toBe(true);
    db.devices.set('u_dev/dev_first_123456', dev1);
    expect(evalDeviceCreate(db, owner, 'u_dev', 'dev_second_12345', dev2)).toBe(true);
    db.devices.set('u_dev/dev_second_12345', dev2);

    // 3rd, 4th, etc. devices on the same verified account succeed cleanly!
    expect(evalDeviceCreate(db, owner, 'u_dev', 'dev_third_999999', dev3)).toBe(true);
    db.devices.set('u_dev/dev_third_999999', dev3);

    // Heartbeat update allowed without changing deviceId
    expect(
      evalDeviceUpdate(db, owner, 'u_dev', 'dev_first_123456', {
        label: 'Mac • Chrome',
        lastSeenAt: SERVER_TIME,
      })
    ).toBe(true);

    // Hijacking an existing device record with another deviceId strictly denied!
    expect(
      evalDeviceUpdate(db, owner, 'u_dev', 'dev_first_123456', {
        deviceId: 'dev_hijack_99999',
        lastSeenAt: SERVER_TIME,
      })
    ).toBe(false);

    // Owner cannot delete device doc independently while keeping account!
    expect(evalDeviceDelete(db, owner, 'u_dev', 'dev_first_123456', false)).toBe(false);
    // Owner can delete device docs ONLY atomically with user deletion
    expect(evalDeviceDelete(db, owner, 'u_dev', 'dev_first_123456', true)).toBe(true);
    // Admin can delete/reset any device record
    expect(evalDeviceDelete(db, admin, 'u_dev', 'dev_first_123456', false)).toBe(true);
  });

  it('8. Synced appState (heroBanner & calendarPlanner) gated strictly by hasAppAccess', () => {
    const db = createEmptyDb();
    const pendingUser: AuthToken = { uid: 'u_pend', email: 'pend@example.com', email_verified: true };
    const approvedUser: AuthToken = { uid: 'u_ok', email: 'ok@example.com', email_verified: true };
    db.users.set('u_pend', {
      uid: 'u_pend',
      accountStatus: 'pending',
      licenseStatus: 'inactive',
      licenseType: 'none',
    });
    db.users.set('u_ok', {
      uid: 'u_ok',
      accountStatus: 'approved',
      licenseStatus: 'active',
      licenseType: 'lifetime',
    });

    expect(evalAppStateReadOrWrite(db, pendingUser, 'u_pend', 'heroBanner')).toBe(false);
    expect(evalAppStateReadOrWrite(db, approvedUser, 'u_ok', 'heroBanner')).toBe(true);
    expect(evalAppStateReadOrWrite(db, approvedUser, 'u_ok', 'calendarPlanner')).toBe(true);
    expect(evalAppStateReadOrWrite(db, approvedUser, 'u_ok', 'arbitraryKey')).toBe(false);
    expect(evalAppStateReadOrWrite(db, approvedUser, 'u_pend', 'heroBanner')).toBe(false);
  });

  it('9. Server deletion records/locks cannot be tampered with by clients, and unresolved UID/email locks block /users/{uid} recreation across devices', () => {
    const db = createEmptyDb();
    const owner: AuthToken = { uid: 'u_orig', email: 'locked@example.com', email_verified: true };
    const newDeviceGoogleUser: AuthToken = {
      uid: 'u_google_dev_b',
      email: 'Locked@Example.com',
      email_verified: true,
    };
    const otherUser: AuthToken = { uid: 'u_other', email: 'other@example.com', email_verified: true };
    const adminUser: AuthToken = {
      uid: 'u_admin',
      email: 'afnanva59@gmail.com',
      email_verified: true,
    };

    const eHash = sha256EmailLower('locked@example.com');
    db.accountDeletionRecords.set('op_1', {
      operationId: 'op_1',
      uid: 'u_orig',
      status: 'in_progress',
    });
    db.accountDeletionLocks.set('uid_u_orig', {
      lockType: 'uid',
      activeOperationId: 'op_1',
      uid: 'u_orig',
      emailHash: eHash,
    });
    db.accountDeletionLocks.set(`email_${eHash}`, {
      lockType: 'email',
      activeOperationId: 'op_1',
      uid: 'u_orig',
      emailHash: eHash,
    });

    // Clients have zero write/list access to deletion records and zero read/write access to locks
    expect(evalDeletionRecordWrite()).toBe(false);
    expect(evalDeletionRecordList()).toBe(false);
    expect(evalDeletionLockAccess()).toBe(false);
    expect(evalDeletionRecordGet(db, owner, 'op_1')).toBe(true);
    expect(evalDeletionRecordGet(db, adminUser, 'op_1')).toBe(true);
    expect(evalDeletionRecordGet(db, otherUser, 'op_1')).toBe(false);

    const createPayloadFor = (uid: string, email: string): DocRecord => ({
      uid,
      displayName: 'حساب مكرر',
      email,
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
      reviewedAt: null,
      reviewedBy: '',
      reviewNote: '',
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    });

    // Both original UID and brand-new cross-device UID sharing the locked email are blocked from /users/{uid} create
    expect(evalUserCreate(owner, 'u_orig', createPayloadFor('u_orig', 'locked@example.com'), db)).toBe(false);
    expect(
      evalUserCreate(
        newDeviceGoogleUser,
        'u_google_dev_b',
        createPayloadFor('u_google_dev_b', 'Locked@Example.com'),
        db
      )
    ).toBe(false);

    // Unrelated email can create cleanly
    expect(
      evalUserCreate(otherUser, 'u_other', createPayloadFor('u_other', 'other@example.com'), db)
    ).toBe(true);

    // Once server closes record and deletes locks, creation is allowed again
    db.accountDeletionLocks.delete('uid_u_orig');
    db.accountDeletionLocks.delete(`email_${eHash}`);
    expect(
      evalUserCreate(
        newDeviceGoogleUser,
        'u_google_dev_b',
        createPayloadFor('u_google_dev_b', 'Locked@Example.com'),
        db
      )
    ).toBe(true);
  });

  it('10. Active deletion locks (UID, email, claim) block ALL client get/list/create/update/delete across all 8 collections while keeping other users and non-deleting Admin intact', () => {
    const db = createEmptyDb();
    const owner: AuthToken = { uid: 'u_del', email: 'del@example.com', email_verified: true };
    const secondUidSameEmail: AuthToken = {
      uid: 'u_del_other_uid',
      email: 'DEL@Example.com',
      email_verified: true,
    };
    const claimLocked: AuthToken = {
      uid: 'u_claim',
      email: 'claim@example.com',
      email_verified: true,
      accountDeletionPending: true,
    };
    const safeOther: AuthToken = { uid: 'u_safe', email: 'safe@example.com', email_verified: true };
    const admin: AuthToken = { uid: 'u_admin', email: 'afnanva59@gmail.com', email_verified: true };

    for (const [uid, email] of [
      ['u_del', 'del@example.com'],
      ['u_del_other_uid', 'DEL@Example.com'],
      ['u_claim', 'claim@example.com'],
      ['u_safe', 'safe@example.com'],
      ['u_admin', 'afnanva59@gmail.com'],
    ] as const) {
      db.users.set(uid, {
        uid,
        displayName: uid,
        email,
        photoURL: '',
        preferences: defaultPrefs,
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        maxDevices: 2,
        reviewedAt: 1700000000,
        reviewedBy: 'afnanva59@gmail.com',
        reviewNote: '',
        createdAt: 1700000000,
        updatedAt: 1700000000,
      });
    }

    const deviceDoc: DocRecord = {
      userId: 'u_del',
      slotId: 'slot_1',
      deviceId: 'dev_slot_123456',
      label: 'Mac',
      userAgentShort: 'Mac',
      createdAt: SERVER_TIME,
      lastSeenAt: SERVER_TIME,
    };
    db.devices.set('u_del/slot_1', deviceDoc);

    // Baseline: before lock, owner accesses all 8 collections cleanly
    expect(evalUserGet(db, owner, 'u_del')).toBe(true);
    expect(evalDeviceGet(db, owner, 'u_del', 'slot_1')).toBe(true);
    expect(evalDeviceList(db, owner, 'u_del')).toBe(true);
    expect(evalAppStateReadOrWrite(db, owner, 'u_del', 'heroBanner')).toBe(true);
    expect(evalHabitReadOrWrite(db, owner, 'u_del', 'h1')).toBe(true);
    expect(evalHabitEntryReadOrWrite(db, owner, 'u_del', 'h1_2026-12-12')).toBe(true);
    expect(evalNoteReadOrWrite(db, owner, 'u_del', 'n1')).toBe(true);
    expect(evalDailyMetricRead(db, owner, 'u_del', '2026-12-12')).toBe(true);
    expect(evalMonthlyGoalReadOrWrite(db, owner, 'u_del', 'g1')).toBe(true);

    // Activate UID + Email deletion lock for u_del / del@example.com
    const delEmailHash = sha256EmailLower('del@example.com');
    db.accountDeletionLocks.set('uid_u_del', {
      lockType: 'uid',
      activeOperationId: 'op_del',
      uid: 'u_del',
      emailHash: delEmailHash,
    });
    db.accountDeletionLocks.set(`email_${delEmailHash}`, {
      lockType: 'email',
      activeOperationId: 'op_del',
      uid: 'u_del',
      emailHash: delEmailHash,
    });

    // ALL client operations on all 8 collections are blocked for u_del
    expect(evalUserGet(db, owner, 'u_del')).toBe(false);
    expect(
      evalUserUpdate(db, owner, 'u_del', { displayName: 'Blocked', updatedAt: SERVER_TIME })
    ).toBe(false);
    expect(evalUserDelete(db, owner, 'u_del')).toBe(false);
    expect(evalDeviceGet(db, owner, 'u_del', 'slot_1')).toBe(false);
    expect(evalDeviceList(db, owner, 'u_del')).toBe(false);
    expect(evalDeviceCreate(db, owner, 'u_del', 'slot_2', { ...deviceDoc, slotId: 'slot_2' })).toBe(false);
    expect(evalDeviceUpdate(db, owner, 'u_del', 'slot_1', { label: 'X', lastSeenAt: SERVER_TIME })).toBe(false);
    expect(evalDeviceDelete(db, owner, 'u_del', 'slot_1', true)).toBe(false);
    expect(evalAppStateReadOrWrite(db, owner, 'u_del', 'heroBanner')).toBe(false);
    expect(evalHabitReadOrWrite(db, owner, 'u_del', 'h1')).toBe(false);
    expect(evalHabitEntryReadOrWrite(db, owner, 'u_del', 'h1_2026-12-12')).toBe(false);
    expect(evalNoteReadOrWrite(db, owner, 'u_del', 'n1')).toBe(false);
    expect(evalDailyMetricRead(db, owner, 'u_del', '2026-12-12')).toBe(false);
    expect(evalMonthlyGoalReadOrWrite(db, owner, 'u_del', 'g1')).toBe(false);

    // Even AFTER Admin SDK deletes /users/u_del, client STILL cannot delete devices while lock exists
    db.users.delete('u_del');
    expect(evalDeviceDelete(db, owner, 'u_del', 'slot_1', false)).toBe(false);

    // Another UID sharing the locked email is also blocked across all operations; claim lock blocks u_claim
    expect(evalUserGet(db, secondUidSameEmail, 'u_del_other_uid')).toBe(false);
    expect(evalHabitReadOrWrite(db, secondUidSameEmail, 'u_del_other_uid', 'h1')).toBe(false);
    expect(evalAppStateReadOrWrite(db, secondUidSameEmail, 'u_del_other_uid', 'calendarPlanner')).toBe(false);
    expect(evalUserGet(db, claimLocked, 'u_claim')).toBe(false);
    expect(evalNoteReadOrWrite(db, claimLocked, 'u_claim', 'n1')).toBe(false);

    // Non-deleting user & unlocked Admin remain completely unaffected
    expect(evalUserGet(db, safeOther, 'u_safe')).toBe(true);
    expect(evalHabitReadOrWrite(db, safeOther, 'u_safe', 'h_safe')).toBe(true);
    expect(evalUsersList(admin, db)).toBe(true);
    expect(evalAdminLogReadOrList(admin, db)).toBe(true);
    expect(
      evalUserUpdate(db, admin, 'u_safe', {
        reviewNote: 'Admin OK',
        reviewedAt: SERVER_TIME,
        reviewedBy: 'afnanva59@gmail.com',
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);

    // Primary owner afnanva59@gmail.com deleting THEIR OWN account is blocked on their own data & admin actions
    db.accountDeletionLocks.set('uid_u_admin', {
      lockType: 'uid',
      activeOperationId: 'op_admin',
      uid: 'u_admin',
      emailHash: sha256EmailLower('afnanva59@gmail.com'),
    });
    expect(evalUserGet(db, admin, 'u_admin')).toBe(false);
    expect(evalHabitReadOrWrite(db, admin, 'u_admin', 'h_admin')).toBe(false);
    expect(evalUsersList(admin, db)).toBe(false);
    expect(evalAdminLogReadOrList(admin, db)).toBe(false);
  });
});
