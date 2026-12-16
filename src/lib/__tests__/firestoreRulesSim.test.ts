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
}

type DocRecord = Record<string, unknown>;

interface SimDb {
  users: Map<string, DocRecord>;
  accountDeletionStates: Map<string, DocRecord>; // key: `${uid}/${docId}`
  devices: Map<string, DocRecord>; // key: `${uid}/${slotId}`
  appState: Map<string, DocRecord>; // key: `${uid}/${stateKey}`
  habits: Map<string, DocRecord>; // key: `${uid}/${habitId}`
  notes: Map<string, DocRecord>; // key: `${uid}/${noteId}`
  dailyMetrics: Map<string, DocRecord>; // key: `${uid}/${dateKey}`
  adminReviewLogs: Map<string, DocRecord>;
}

function createEmptyDb(): SimDb {
  return {
    users: new Map(),
    accountDeletionStates: new Map(),
    devices: new Map(),
    appState: new Map(),
    habits: new Map(),
    notes: new Map(),
    dailyMetrics: new Map(),
    adminReviewLogs: new Map(),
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

function isAdminEmail(auth: AuthToken | null): boolean {
  return Boolean(auth && typeof auth.email === 'string' && auth.email.toLowerCase() === 'afnanva59@gmail.com');
}

function hasAppAccess(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  return (
    isVerifiedOwner(auth, userId) &&
    !hasDeletionLock(db, userId) &&
    (isAdminEmail(auth) || hasActiveLicense(db, userId))
  );
}

function canReadOrDrainUserSubcollection(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  return (
    isVerifiedOwner(auth, userId) &&
    (hasDeletionLock(db, userId) || isAdminEmail(auth) || hasActiveLicense(db, userId))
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

function hasDeletionLock(db: SimDb, userId: string): boolean {
  return db.accountDeletionStates.has(`${userId}/state`);
}

function isValidAccountDeletionState(data: DocRecord, userId: string, auth: AuthToken | null): boolean {
  return (
    Boolean(auth) &&
    hasAllKeys(data, ['uid', 'status', 'lockActive', 'phase', 'startedAt', 'updatedAt']) &&
    hasOnlyKeys(data, [
      'uid',
      'status',
      'lockActive',
      'phase',
      'failedStage',
      'lastErrorCode',
      'lastErrorMessage',
      'startedAt',
      'updatedAt',
    ]) &&
    data.uid === userId &&
    data.uid === auth!.uid &&
    ['in_progress', 'failed', 'cloud_deleted'].includes(String(data.status)) &&
    data.lockActive === true &&
    ['reauth', 'permissionCheck', 'firestore', 'storage', 'auth', 'localCleanup'].includes(String(data.phase)) &&
    (!('failedStage' in data) ||
      data.failedStage === null ||
      ['reauth', 'permissionCheck', 'firestore', 'storage', 'auth', 'localCleanup'].includes(
        String(data.failedStage)
      )) &&
    (!('lastErrorCode' in data) ||
      data.lastErrorCode === null ||
      (typeof data.lastErrorCode === 'string' && data.lastErrorCode.length <= 128)) &&
    (!('lastErrorMessage' in data) ||
      data.lastErrorMessage === null ||
      (typeof data.lastErrorMessage === 'string' && data.lastErrorMessage.length <= 500)) &&
    Boolean(data.startedAt) &&
    Boolean(data.updatedAt)
  );
}

function evalUserGet(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  if (!isValidId(userId) || !auth) return false;
  if (auth.uid === userId) {
    return true;
  }
  return isAdmin(auth) && userId !== auth.uid && !hasDeletionLock(db, auth.uid);
}

function evalAccountDeletionStateGet(auth: AuthToken | null, userId: string, docId: string): boolean {
  return isValidId(userId) && docId === 'state' && isVerifiedOwner(auth, userId);
}

function evalAccountDeletionStateList(): boolean {
  return false;
}

function evalAccountDeletionStateCreate(
  auth: AuthToken | null,
  userId: string,
  docId: string,
  incoming: DocRecord
): boolean {
  return (
    isValidId(userId) &&
    docId === 'state' &&
    isVerifiedOwner(auth, userId) &&
    incoming.status === 'in_progress' &&
    incoming.startedAt === SERVER_TIME &&
    incoming.updatedAt === SERVER_TIME &&
    isValidAccountDeletionState(incoming, userId, auth)
  );
}

function evalAccountDeletionStateUpdate(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  docId: string,
  patch: DocRecord
): boolean {
  const existing = db.accountDeletionStates.get(`${userId}/${docId}`);
  if (!existing) return false;
  const incoming: DocRecord = { ...existing, ...patch };
  return (
    isValidId(userId) &&
    docId === 'state' &&
    isVerifiedOwner(auth, userId) &&
    incoming.uid === existing.uid &&
    incoming.startedAt === existing.startedAt &&
    incoming.updatedAt === SERVER_TIME &&
    (existing.status !== 'cloud_deleted' || incoming.status === 'cloud_deleted') &&
    isValidAccountDeletionState(incoming, userId, auth)
  );
}

function evalAccountDeletionStateDelete(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  docId: string
): boolean {
  return (
    isValidId(userId) &&
    docId === 'state' &&
    isVerifiedOwner(auth, userId) &&
    !db.users.has(userId)
  );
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
    (!db || !hasDeletionLock(db, userId)) &&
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
    hasDeletionLock(db, userId) ||
    (auth.uid !== userId && hasDeletionLock(db, auth.uid)) ||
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
  return isValidId(userId) && canReadOrDrainUserSubcollection(db, auth, userId);
}

function evalUsersList(auth: AuthToken | null, db?: SimDb): boolean {
  return Boolean(auth && isAdmin(auth) && (!db || !hasDeletionLock(db, auth.uid)));
}

type SubOp = 'get' | 'list' | 'create' | 'update' | 'delete';

function evalSubcollectionOp(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  op: SubOp
): boolean {
  return op === 'get' || op === 'list' || op === 'delete'
    ? canReadOrDrainUserSubcollection(db, auth, userId)
    : hasAppAccess(db, auth, userId);
}

function evalHabitReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  habitId: string,
  op: SubOp = 'create'
): boolean {
  return isValidId(userId) && isValidId(habitId) && evalSubcollectionOp(db, auth, userId, op);
}

function evalHabitEntryReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  entryId: string,
  op: SubOp = 'create'
): boolean {
  return isValidId(userId) && isValidId(entryId) && evalSubcollectionOp(db, auth, userId, op);
}

function evalNoteReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  noteId: string,
  op: SubOp = 'create'
): boolean {
  return isValidId(userId) && isValidId(noteId) && evalSubcollectionOp(db, auth, userId, op);
}

function evalDailyMetricRead(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  dateKey: string,
  op: SubOp = 'create'
): boolean {
  return isValidId(userId) && isDateKey(dateKey) && evalSubcollectionOp(db, auth, userId, op);
}

function evalMonthlyGoalReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  goalId: string,
  op: SubOp = 'create'
): boolean {
  return isValidId(userId) && isValidId(goalId) && evalSubcollectionOp(db, auth, userId, op);
}

function evalAppStateReadOrWrite(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  stateKey: string,
  op: SubOp = 'create'
): boolean {
  return (
    isValidId(userId) &&
    (stateKey === 'heroBanner' || stateKey === 'calendarPlanner') &&
    evalSubcollectionOp(db, auth, userId, op)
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
  if (!isValidId(userId) || !isValidId(slotId) || !auth || !auth.email_verified) return false;
  if (auth.uid === userId) {
    return true;
  }
  return isAdminEmail(auth) && !hasDeletionLock(db, auth.uid);
}

function evalDeviceList(db: SimDb, auth: AuthToken | null, userId: string): boolean {
  if (!auth || !auth.email_verified) return false;
  if (auth.uid === userId) {
    return true;
  }
  return isAdminEmail(auth) && userId !== auth.uid && !hasDeletionLock(db, auth.uid);
}

function evalDeviceDelete(
  db: SimDb,
  auth: AuthToken | null,
  userId: string,
  slotId: string,
  atomicUserDeleted = false
): boolean {
  if (!isValidId(userId) || !isValidId(slotId) || !auth || !auth.email_verified) return false;
  const adminOk =
    isAdminEmail(auth) &&
    (auth.uid === userId
      ? hasDeletionLock(db, userId) || atomicUserDeleted
      : !hasDeletionLock(db, auth.uid));
  const ownerOk =
    auth.uid === userId &&
    (hasDeletionLock(db, userId) ||
      !db.users.has(userId) ||
      (hasActiveLicense(db, userId) && atomicUserDeleted));
  return adminOk || ownerOk;
}

function evalAdminLogReadOrList(auth: AuthToken | null, db?: SimDb): boolean {
  return Boolean(auth && isAdmin(auth) && (!db || !hasDeletionLock(db, auth.uid)));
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
    (!db || !hasDeletionLock(db, auth!.uid)) &&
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
    expect(rules).toContain('allow list: if isAdmin() && !hasDeletionLock(request.auth.uid);');
    expect(rules).toContain("incoming().accountStatus == 'pending'");
    expect(rules).toContain('hasActiveLicense(userId)');
    expect(rules).toContain("'email_verified' in request.auth.token");
    expect(rules).toContain('userDocExists(userId)');
    expect(rules).toContain('hasActiveLicenseFields(get(/databases/$(database)/documents/users/$(userId)).data)');
    expect(rules).toContain('canAdminOrLegacyBackfillUser(userId, ex, inc, adminEmail)');
    expect(rules).toContain('hasDeletionLock(userId)');
    expect(rules).toContain('canReadOrDrainUserSubcollection(userId)');
    expect(rules).toContain('match /accountDeletion/{docId}');
    expect(rules).toContain('isValidAccountDeletionState(');
    expect(rules).not.toContain('hasDeletionLockTokenClaim');
    expect(rules).not.toContain('accountDeletionRecords');
    expect(rules).not.toContain('accountDeletionLocks');
    expect(rules).not.toContain('preAuthRateLimits');
    // Ensure isValidPreferences is expanded only in isValidPreferences definition, isValidUserProfile, and the shared backfill guard
    expect(rules.match(/isValidPreferences\(/g)?.length).toBe(3);
  });

  it('removes storage deploy from firebase.json while keeping storage.rules purely as a reference file', () => {
    const firebaseJson = JSON.parse(fs.readFileSync(FIREBASE_JSON_PATH, 'utf8'));
    expect(firebaseJson.storage).toBeUndefined();
    expect(firebaseJson.emulators?.storage).toBeUndefined();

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

  it('9. UID-scoped accountDeletion/state lock enforces strict schema, monotonic progression, no early lock removal, and cross-user isolation', () => {
    const db = createEmptyDb();
    const owner: AuthToken = { uid: 'u_orig', email: 'locked@example.com', email_verified: true };
    const otherUser: AuthToken = { uid: 'u_other', email: 'other@example.com', email_verified: true };
    const adminUser: AuthToken = {
      uid: 'u_admin',
      email: 'afnanva59@gmail.com',
      email_verified: true,
    };

    db.users.set('u_orig', {
      uid: 'u_orig',
      displayName: 'قيد الحذف',
      email: 'locked@example.com',
      photoURL: '',
      preferences: defaultPrefs,
      accountStatus: 'rejected',
      licenseType: 'none',
      licenseStatus: 'inactive',
      reviewedBy: 'afnanva59@gmail.com',
      reviewNote: '',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    });

    const lockDoc: DocRecord = {
      uid: 'u_orig',
      status: 'in_progress',
      lockActive: true,
      phase: 'firestore',
      failedStage: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      startedAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    };

    // Only verified owner at docId == 'state' can create the lock; listing, tampering, or forged lockActive=false are blocked
    expect(evalAccountDeletionStateCreate(otherUser, 'u_orig', 'state', lockDoc)).toBe(false);
    expect(evalAccountDeletionStateCreate(adminUser, 'u_orig', 'state', lockDoc)).toBe(false);
    expect(evalAccountDeletionStateCreate(owner, 'u_orig', 'other_doc', lockDoc)).toBe(false);
    expect(evalAccountDeletionStateCreate(owner, 'u_orig', 'state', { ...lockDoc, lockActive: false })).toBe(false);
    expect(evalAccountDeletionStateCreate(owner, 'u_orig', 'state', { ...lockDoc, status: 'cloud_deleted' })).toBe(false);
    expect(evalAccountDeletionStateCreate(owner, 'u_orig', 'state', lockDoc)).toBe(true);
    db.accountDeletionStates.set('u_orig/state', lockDoc);

    expect(evalAccountDeletionStateGet(owner, 'u_orig', 'state')).toBe(true);
    expect(evalAccountDeletionStateGet(otherUser, 'u_orig', 'state')).toBe(false);
    expect(evalAccountDeletionStateGet(adminUser, 'u_orig', 'state')).toBe(false);
    expect(evalAccountDeletionStateList()).toBe(false);

    // While /users/{uid} still exists, owner CANNOT delete or disable the lock
    expect(evalAccountDeletionStateDelete(db, owner, 'u_orig', 'state')).toBe(false);
    expect(evalAccountDeletionStateUpdate(db, owner, 'u_orig', 'state', { lockActive: false, updatedAt: SERVER_TIME })).toBe(false);

    // Owner CAN advance lock phase to cloud_deleted, and cannot revert cloud_deleted back to in_progress
    expect(
      evalAccountDeletionStateUpdate(db, owner, 'u_orig', 'state', {
        status: 'cloud_deleted',
        phase: 'auth',
        updatedAt: SERVER_TIME,
      })
    ).toBe(true);
    db.accountDeletionStates.set('u_orig/state', {
      ...lockDoc,
      status: 'cloud_deleted',
      phase: 'auth',
    });
    expect(
      evalAccountDeletionStateUpdate(db, owner, 'u_orig', 'state', {
        status: 'in_progress',
        phase: 'firestore',
        updatedAt: SERVER_TIME,
      })
    ).toBe(false);

    // Once /users/{uid} is deleted, owner CAN clean up users/{uid}/accountDeletion/state
    db.users.delete('u_orig');
    expect(evalAccountDeletionStateDelete(db, owner, 'u_orig', 'state')).toBe(true);
  });

  it('10. Active UID deletion lock freezes all new writes/updates while allowing verified owner (including restricted) to drain subcollections & /users/{uid}; isolates other users and Admin', () => {
    const db = createEmptyDb();
    const approvedOwner: AuthToken = { uid: 'u_del', email: 'del@example.com', email_verified: true };
    const rejectedOwner: AuthToken = { uid: 'u_rej', email: 'rej@example.com', email_verified: true };
    const safeOther: AuthToken = { uid: 'u_safe', email: 'safe@example.com', email_verified: true };
    const admin: AuthToken = { uid: 'u_admin', email: 'afnanva59@gmail.com', email_verified: true };

    for (const [uid, email, status, licStatus, licType] of [
      ['u_del', 'del@example.com', 'approved', 'active', 'lifetime'],
      ['u_rej', 'rej@example.com', 'rejected', 'inactive', 'none'],
      ['u_safe', 'safe@example.com', 'approved', 'active', 'lifetime'],
      ['u_admin', 'afnanva59@gmail.com', 'pending', 'inactive', 'none'],
    ] as const) {
      db.users.set(uid, {
        uid,
        displayName: uid,
        email,
        photoURL: '',
        preferences: defaultPrefs,
        accountStatus: status,
        licenseType: licType,
        licenseStatus: licStatus,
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

    // Before lock: rejected user cannot read or delete subcollections or /users doc
    expect(evalHabitReadOrWrite(db, rejectedOwner, 'u_rej', 'h1', 'get')).toBe(false);
    expect(evalHabitReadOrWrite(db, rejectedOwner, 'u_rej', 'h1', 'delete')).toBe(false);
    expect(evalUserDelete(db, rejectedOwner, 'u_rej')).toBe(false);

    // Activate UID-scoped deletion locks for both u_del and u_rej
    for (const lockedUid of ['u_del', 'u_rej'] as const) {
      db.accountDeletionStates.set(`${lockedUid}/state`, {
        uid: lockedUid,
        status: 'in_progress',
        lockActive: true,
        phase: 'firestore',
        startedAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      });
    }

    // Active lock blocks ALL creates & updates for BOTH approved and rejected accounts (stale devices cannot sync!)
    expect(evalUserUpdate(db, approvedOwner, 'u_del', { displayName: 'Blocked', updatedAt: SERVER_TIME })).toBe(false);
    expect(evalDeviceCreate(db, approvedOwner, 'u_del', 'slot_2', { ...deviceDoc, slotId: 'slot_2' })).toBe(false);
    expect(evalDeviceUpdate(db, approvedOwner, 'u_del', 'slot_1', { label: 'X', lastSeenAt: SERVER_TIME })).toBe(false);
    expect(evalAppStateReadOrWrite(db, approvedOwner, 'u_del', 'heroBanner', 'create')).toBe(false);
    expect(evalHabitReadOrWrite(db, approvedOwner, 'u_del', 'h1', 'create')).toBe(false);
    expect(evalHabitEntryReadOrWrite(db, approvedOwner, 'u_del', 'h1_2026-12-12', 'update')).toBe(false);
    expect(evalNoteReadOrWrite(db, approvedOwner, 'u_del', 'n1', 'create')).toBe(false);
    expect(evalDailyMetricRead(db, approvedOwner, 'u_del', '2026-12-12', 'create')).toBe(false);
    expect(evalMonthlyGoalReadOrWrite(db, approvedOwner, 'u_del', 'g1', 'update')).toBe(false);
    expect(evalUserUpdate(db, rejectedOwner, 'u_rej', { accountStatus: 'approved', updatedAt: SERVER_TIME })).toBe(false);

    // While locked, verified owners (including rejected) CAN read/list/delete subcollections & devices, and then delete /users/{uid}
    for (const [uid, tok] of [
      ['u_del', approvedOwner],
      ['u_rej', rejectedOwner],
    ] as const) {
      expect(evalDeviceGet(db, tok, uid, 'slot_1')).toBe(true);
      expect(evalDeviceList(db, tok, uid)).toBe(true);
      expect(evalDeviceDelete(db, tok, uid, 'slot_1', false)).toBe(true);
      expect(evalAppStateReadOrWrite(db, tok, uid, 'heroBanner', 'delete')).toBe(true);
      expect(evalHabitReadOrWrite(db, tok, uid, 'h1', 'delete')).toBe(true);
      expect(evalHabitEntryReadOrWrite(db, tok, uid, 'h1_2026-12-12', 'delete')).toBe(true);
      expect(evalNoteReadOrWrite(db, tok, uid, 'n1', 'delete')).toBe(true);
      expect(evalDailyMetricRead(db, tok, uid, '2026-12-12', 'delete')).toBe(true);
      expect(evalMonthlyGoalReadOrWrite(db, tok, uid, 'g1', 'delete')).toBe(true);
      expect(evalUserDelete(db, tok, uid)).toBe(true);
    }

    // Non-deleting user & unlocked Admin remain completely unaffected
    expect(evalUserGet(db, safeOther, 'u_safe')).toBe(true);
    expect(evalHabitReadOrWrite(db, safeOther, 'u_safe', 'h_safe', 'create')).toBe(true);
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

    // Primary owner afnanva59@gmail.com locking their own UID disables Admin queries & writes until unlocked
    db.accountDeletionStates.set('u_admin/state', {
      uid: 'u_admin',
      status: 'in_progress',
      lockActive: true,
      phase: 'firestore',
      startedAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    });
    expect(evalHabitReadOrWrite(db, admin, 'u_admin', 'h_admin', 'create')).toBe(false);
    expect(evalUsersList(admin, db)).toBe(false);
    expect(evalAdminLogReadOrList(admin, db)).toBe(false);
    expect(evalHabitReadOrWrite(db, admin, 'u_admin', 'h_admin', 'delete')).toBe(true);
  });
});
