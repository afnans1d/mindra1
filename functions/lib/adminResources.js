"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RATE_LIMITS_COLLECTION = exports.LOCKS_COLLECTION = exports.RECORDS_COLLECTION = exports.USER_DATA_SUBCOLLECTIONS = void 0;
exports.createAdminDeletionResources = createAdminDeletionResources;
const accountDeletionLogic_js_1 = require("./accountDeletionLogic.js");
exports.USER_DATA_SUBCOLLECTIONS = [
    'habitEntries',
    'habits',
    'notes',
    'dailyMetrics',
    'monthlyGoals',
    'appState',
    'devices',
];
exports.RECORDS_COLLECTION = 'accountDeletionRecords';
exports.LOCKS_COLLECTION = 'accountDeletionLocks';
exports.RATE_LIMITS_COLLECTION = 'preAuthRateLimits';
function validateSafeUidSegment(uid) {
    const clean = String(uid || '').trim();
    if (!clean ||
        clean.length > 128 ||
        clean === '.' ||
        clean === '..' ||
        clean.includes('/') ||
        clean.includes('\\')) {
        throw new accountDeletionLogic_js_1.ServerDeletionError('invalid-argument', 'deletion/invalid-uid', 'معرّف المستخدم غير صالح لتنفيذ الحذف السحابي.');
    }
    return clean;
}
function createAdminDeletionResources(params) {
    const { adminDb, adminDefaultDb, adminAuth, adminStorage } = params;
    const maxPassesPerCollection = Math.max(1, params.options?.maxPassesPerCollection ?? 500);
    const batchSize = Math.max(1, Math.min(450, params.options?.batchSize ?? 200));
    async function deleteCollectionRecursively(colRef) {
        for (let pass = 0; pass < maxPassesPerCollection; pass += 1) {
            const docRefs = await colRef.listDocuments();
            if (docRefs.length === 0) {
                return;
            }
            const chunk = docRefs.slice(0, batchSize);
            for (const docRef of chunk) {
                const nestedCollections = await docRef.listCollections();
                for (const nestedCol of nestedCollections) {
                    await deleteCollectionRecursively(nestedCol);
                }
            }
            const batch = adminDb.batch();
            for (const docRef of chunk) {
                batch.delete(docRef);
            }
            await batch.commit();
        }
        const remaining = await colRef.listDocuments();
        if (remaining.length > 0) {
            throw new accountDeletionLogic_js_1.ServerDeletionError('internal', 'firestore/delete-incomplete', `Firestore cleanup reached max passes (${maxPassesPerCollection}) with ${remaining.length} remaining document(s) in ${colRef.path}`);
        }
    }
    const store = {
        async getUserProfile(uid) {
            const safeUid = validateSafeUidSegment(uid);
            const snap = await adminDb.doc(`users/${safeUid}`).get();
            if (!snap.exists)
                return null;
            const data = snap.data();
            return {
                accountStatus: typeof data?.accountStatus === 'string' ? data.accountStatus : undefined,
                licenseType: typeof data?.licenseType === 'string' ? data.licenseType : undefined,
                licenseStatus: typeof data?.licenseStatus === 'string' ? data.licenseStatus : undefined,
            };
        },
        async deleteAllUserCloudData(uid) {
            const safeUid = validateSafeUidSegment(uid);
            const userRef = adminDb.doc(`users/${safeUid}`);
            // Discover ALL subcollections dynamically via Admin SDK (handles nested & legacy subcollections too)
            const discoveredSubCols = await userRef.listCollections();
            const subCollectionNames = new Set(exports.USER_DATA_SUBCOLLECTIONS);
            for (const col of discoveredSubCols) {
                subCollectionNames.add(col.id);
            }
            for (const subColName of subCollectionNames) {
                await deleteCollectionRecursively(userRef.collection(subColName));
            }
            await userRef.delete();
            const [verifyUserSnap, remainingSubCols] = await Promise.all([
                userRef.get(),
                userRef.listCollections(),
            ]);
            if (verifyUserSnap.exists || remainingSubCols.length > 0) {
                throw new accountDeletionLogic_js_1.ServerDeletionError('internal', 'firestore/delete-incomplete', `Cloud profile or subcollections for users/${safeUid} still remain after server cleanup`);
            }
        },
        async hasRemainingUserCloudData(uid) {
            const safeUid = validateSafeUidSegment(uid);
            const userRef = adminDb.doc(`users/${safeUid}`);
            const [userSnap, remainingSubCols] = await Promise.all([
                userRef.get(),
                userRef.listCollections(),
            ]);
            return userSnap.exists || remainingSubCols.length > 0;
        },
        async getLock(lockKey) {
            const snap = await adminDb.doc(`${exports.LOCKS_COLLECTION}/${lockKey}`).get();
            return snap.exists ? snap.data() : null;
        },
        async getRecord(operationId) {
            const snap = await adminDb.doc(`${exports.RECORDS_COLLECTION}/${operationId}`).get();
            return snap.exists ? snap.data() : null;
        },
        async consumePreAuthRateLimit(rateParams) {
            const { callerKey, emailHash, nowMs, callerWindowMs, emailWindowMs, maxCallerRequests, maxEmailRequests, } = rateParams;
            const callerRef = adminDb.doc(`${exports.RATE_LIMITS_COLLECTION}/caller_${callerKey}`);
            const emailRef = emailHash
                ? adminDb.doc(`${exports.RATE_LIMITS_COLLECTION}/target_${emailHash}`)
                : null;
            return adminDb.runTransaction(async (tx) => {
                const callerSnap = await tx.get(callerRef);
                const emailSnap = emailRef ? await tx.get(emailRef) : null;
                const callerRaw = callerSnap.data()?.hits;
                const callerHits = Array.isArray(callerRaw)
                    ? callerRaw.filter((ts) => typeof ts === 'number' && ts > nowMs - callerWindowMs)
                    : [];
                if (callerHits.length >= maxCallerRequests) {
                    const oldest = callerHits[0] ?? nowMs;
                    return {
                        allowed: false,
                        retryAfterSec: Math.max(1, Math.ceil((oldest + callerWindowMs - nowMs) / 1000)),
                    };
                }
                let emailHits = [];
                if (emailRef && emailSnap) {
                    const emailRaw = emailSnap.data()?.hits;
                    emailHits = Array.isArray(emailRaw)
                        ? emailRaw.filter((ts) => typeof ts === 'number' && ts > nowMs - emailWindowMs)
                        : [];
                    if (emailHits.length >= maxEmailRequests) {
                        const oldest = emailHits[0] ?? nowMs;
                        return {
                            allowed: false,
                            retryAfterSec: Math.max(1, Math.ceil((oldest + emailWindowMs - nowMs) / 1000)),
                        };
                    }
                }
                const nextCallerHits = [...callerHits, nowMs].slice(-Math.max(maxCallerRequests, 1));
                tx.set(callerRef, {
                    hits: nextCallerHits,
                    updatedAtMs: nowMs,
                    expiresAtMs: nowMs + callerWindowMs,
                });
                if (emailRef) {
                    const nextEmailHits = [...emailHits, nowMs].slice(-Math.max(maxEmailRequests, 1));
                    tx.set(emailRef, {
                        hits: nextEmailHits,
                        updatedAtMs: nowMs,
                        expiresAtMs: nowMs + emailWindowMs,
                    });
                }
                return { allowed: true };
            });
        },
        async runTransaction(fn) {
            let committedDefaultLockOps = [];
            const result = await adminDb.runTransaction(async (tx) => {
                const attemptDefaultLockOps = [];
                const txResult = await fn({
                    async getRecord(operationId) {
                        const snap = await tx.get(adminDb.doc(`${exports.RECORDS_COLLECTION}/${operationId}`));
                        return snap.exists ? snap.data() : null;
                    },
                    async setRecord(record) {
                        tx.set(adminDb.doc(`${exports.RECORDS_COLLECTION}/${record.operationId}`), record);
                    },
                    async getLock(lockKey) {
                        const snap = await tx.get(adminDb.doc(`${exports.LOCKS_COLLECTION}/${lockKey}`));
                        return snap.exists ? snap.data() : null;
                    },
                    async setLock(lockKey, lock) {
                        tx.set(adminDb.doc(`${exports.LOCKS_COLLECTION}/${lockKey}`), lock);
                        if (adminDefaultDb && adminDefaultDb !== adminDb) {
                            const lockCopy = { ...lock };
                            attemptDefaultLockOps.push(async () => {
                                await adminDefaultDb.doc(`${exports.LOCKS_COLLECTION}/${lockKey}`).set(lockCopy);
                            });
                        }
                    },
                    async deleteLock(lockKey) {
                        tx.delete(adminDb.doc(`${exports.LOCKS_COLLECTION}/${lockKey}`));
                        if (adminDefaultDb && adminDefaultDb !== adminDb) {
                            attemptDefaultLockOps.push(async () => {
                                await adminDefaultDb.doc(`${exports.LOCKS_COLLECTION}/${lockKey}`).delete();
                            });
                        }
                    },
                });
                committedDefaultLockOps = attemptDefaultLockOps;
                return txResult;
            });
            if (committedDefaultLockOps.length > 0) {
                await Promise.all(committedDefaultLockOps.map((op) => op()));
            }
            return result;
        },
    };
    const authAdmin = {
        async getUser(uid) {
            try {
                const user = await adminAuth.getUser(uid);
                return {
                    uid: user.uid,
                    email: user.email,
                    emailVerified: user.emailVerified,
                };
            }
            catch (err) {
                const code = err?.code || '';
                if (code === 'auth/user-not-found') {
                    return null;
                }
                throw err;
            }
        },
        async getUserByEmail(email) {
            try {
                const user = await adminAuth.getUserByEmail(email);
                return { uid: user.uid, email: user.email };
            }
            catch (err) {
                const code = err?.code || '';
                if (code === 'auth/user-not-found') {
                    return null;
                }
                throw err;
            }
        },
        async deleteUser(uid) {
            try {
                await adminAuth.deleteUser(uid);
            }
            catch (err) {
                const code = err?.code || '';
                if (code === 'auth/user-not-found')
                    return;
                throw err;
            }
        },
        async markUserDeletionPending(uid, pending) {
            try {
                const userRecord = await adminAuth.getUser(uid);
                const existingClaims = { ...(userRecord.customClaims ?? {}) };
                if (pending) {
                    existingClaims.accountDeletionPending = true;
                }
                else {
                    delete existingClaims.accountDeletionPending;
                }
                await adminAuth.setCustomUserClaims(uid, existingClaims);
            }
            catch (err) {
                const code = err?.code || '';
                if (code === 'auth/user-not-found')
                    return;
                throw err;
            }
        },
    };
    const storageAdmin = {
        async deleteAllUserFiles(uid) {
            if (!adminStorage) {
                throw new accountDeletionLogic_js_1.ServerDeletionError('internal', 'storage/delete-incomplete', 'خدمة التخزين السحابي غير مهيأة على الخادم للتحقق من حذف الملفات.');
            }
            const safeUid = validateSafeUidSegment(uid);
            const userPrefix = `users/${safeUid}/`;
            const bucket = adminStorage.bucket();
            try {
                await bucket.deleteFiles({ prefix: userPrefix, force: true });
            }
            catch (err) {
                if (err instanceof accountDeletionLogic_js_1.ServerDeletionError) {
                    throw err;
                }
                const detail = err instanceof Error ? err.message : String(err);
                throw new accountDeletionLogic_js_1.ServerDeletionError('internal', 'storage/delete-incomplete', `تعذر تنفيذ حذف ملفات المستخدم من التخزين السحابي: ${detail}`);
            }
            const [remainingFiles] = await bucket.getFiles({
                prefix: userPrefix,
                maxResults: 1,
            });
            if (remainingFiles.length > 0) {
                throw new accountDeletionLogic_js_1.ServerDeletionError('internal', 'storage/delete-incomplete', 'تعذر إتمام حذف جميع ملفات المستخدم من التخزين السحابي؛ لا تزال هناك ملفات محفوظة.');
            }
        },
        async hasRemainingUserFiles(uid) {
            if (!adminStorage) {
                throw new accountDeletionLogic_js_1.ServerDeletionError('internal', 'storage/delete-incomplete', 'خدمة التخزين السحابي غير مهيأة على الخادم للتحقق من حذف الملفات.');
            }
            const safeUid = validateSafeUidSegment(uid);
            const bucket = adminStorage.bucket();
            const [remainingFiles] = await bucket.getFiles({
                prefix: `users/${safeUid}/`,
                maxResults: 1,
            });
            return remainingFiles.length > 0;
        },
    };
    return { store, authAdmin, storageAdmin };
}
//# sourceMappingURL=adminResources.js.map