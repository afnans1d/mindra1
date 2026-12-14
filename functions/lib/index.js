"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inspectAuthenticatedAccountDeletionStatus = exports.checkPreAuthDeletionLock = exports.finalizeAndCloseAccountDeletion = exports.verifyAccountDeletionAuthStatus = exports.executeServerCloudDataDeletion = exports.startAccountDeletion = exports.extractCallerRateLimitKey = void 0;
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const storage_1 = require("firebase-admin/storage");
const https_1 = require("firebase-functions/v2/https");
const accountDeletionLogic_js_1 = require("./accountDeletionLogic.js");
Object.defineProperty(exports, "extractCallerRateLimitKey", { enumerable: true, get: function () { return accountDeletionLogic_js_1.extractCallerRateLimitKey; } });
const adminResources_js_1 = require("./adminResources.js");
const MINDRA_FIRESTORE_DATABASE_ID = 'ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01';
const adminApp = (0, app_1.initializeApp)();
const adminAuth = (0, auth_1.getAuth)(adminApp);
const adminDefaultDb = (0, firestore_1.getFirestore)(adminApp);
const adminDb = (0, firestore_1.getFirestore)(adminApp, MINDRA_FIRESTORE_DATABASE_ID);
const adminStorage = (0, storage_1.getStorage)(adminApp);
const { store, authAdmin, storageAdmin } = (0, adminResources_js_1.createAdminDeletionResources)({
    adminDb,
    adminDefaultDb,
    adminAuth,
    adminStorage,
});
const service = (0, accountDeletionLogic_js_1.createServerDeletionService)({
    store,
    authAdmin,
    storageAdmin,
});
function toCallerContext(auth) {
    if (!auth?.uid)
        return null;
    return {
        uid: auth.uid,
        email: typeof auth.token.email === 'string' ? auth.token.email : '',
        emailVerified: auth.token.email_verified === true,
        authTimeSec: typeof auth.token.auth_time === 'number' ? auth.token.auth_time : undefined,
    };
}
function mapServerError(err) {
    if (err instanceof accountDeletionLogic_js_1.ServerDeletionError) {
        throw new https_1.HttpsError(err.code, err.message, { reason: err.reason });
    }
    if (err instanceof https_1.HttpsError) {
        throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new https_1.HttpsError('internal', msg);
}
exports.startAccountDeletion = (0, https_1.onCall)(async (request) => {
    try {
        return await service.startAccountDeletion(toCallerContext(request.auth));
    }
    catch (err) {
        mapServerError(err);
    }
});
exports.executeServerCloudDataDeletion = (0, https_1.onCall)(async (request) => {
    try {
        const operationId = String(request.data?.operationId || '');
        return await service.executeServerCloudDataDeletion(toCallerContext(request.auth), {
            operationId,
        });
    }
    catch (err) {
        mapServerError(err);
    }
});
exports.verifyAccountDeletionAuthStatus = (0, https_1.onCall)(async (request) => {
    try {
        const data = request.data || {};
        return await service.verifyAccountDeletionAuthStatus(toCallerContext(request.auth), {
            operationId: String(data.operationId || ''),
            recoveryToken: typeof data.recoveryToken === 'string' ? data.recoveryToken : undefined,
        });
    }
    catch (err) {
        mapServerError(err);
    }
});
exports.finalizeAndCloseAccountDeletion = (0, https_1.onCall)(async (request) => {
    try {
        const data = request.data || {};
        return await service.finalizeAndCloseAccountDeletion(toCallerContext(request.auth), {
            operationId: String(data.operationId || ''),
            recoveryToken: typeof data.recoveryToken === 'string' ? data.recoveryToken : undefined,
        });
    }
    catch (err) {
        mapServerError(err);
    }
});
exports.checkPreAuthDeletionLock = (0, https_1.onCall)(async (request) => {
    try {
        const email = String(request.data?.email || '');
        const callerRateLimitKey = (0, accountDeletionLogic_js_1.extractCallerRateLimitKey)(request);
        return await service.checkPreAuthDeletionLock({ email, callerRateLimitKey });
    }
    catch (err) {
        mapServerError(err);
    }
});
exports.inspectAuthenticatedAccountDeletionStatus = (0, https_1.onCall)(async (request) => {
    try {
        return await service.inspectAuthenticatedAccountDeletionStatus(toCallerContext(request.auth));
    }
    catch (err) {
        mapServerError(err);
    }
});
//# sourceMappingURL=index.js.map