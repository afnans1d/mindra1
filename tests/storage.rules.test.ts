import crypto from 'node:crypto';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteObject, getBytes, listAll, ref, uploadBytes } from 'firebase/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINDRA_FIRESTORE_DATABASE_ID } from '../src/lib/firebase';
import { createNamedEmulatorHarness, type NamedEmulatorHarness } from './emulatorHelpers';

function sha256LowerHex(value: string): string {
  return crypto.createHash('sha256').update(value.trim().toLowerCase(), 'utf8').digest('hex');
}

async function assertStorageDenied(promise: Promise<unknown>): Promise<void> {
  const err = await assertFails(promise);
  const code = String((err as { code?: string } | null | undefined)?.code ?? '').toLowerCase();
  expect(code).toBe('storage/unauthorized');
}

let harness: NamedEmulatorHarness;

beforeAll(async () => {
  harness = await createNamedEmulatorHarness({ withStorage: true });
});

beforeEach(async () => {
  await Promise.all([harness.clearFirestore(), harness.clearStorage()]);
});

afterAll(async () => {
  if (harness) {
    await harness.cleanup();
  }
});

describe('Official Firebase Emulator Storage Rules Tests', () => {
  it('1. Allows verified owner to upload valid images, read, list, and delete ONLY under /users/{uid}', async () => {
    const ownerStorage = harness.authenticatedStorage('u_owner', {
      email: 'owner@example.com',
      email_verified: true,
    });

    const validImageBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const bannerRef = ref(ownerStorage, 'users/u_owner/hero-banner.png');
    const nestedAvatarRef = ref(ownerStorage, 'users/u_owner/profile/avatar.webp');
    const rootFolderRef = ref(ownerStorage, 'users/u_owner');

    await assertSucceeds(
      uploadBytes(bannerRef, validImageBytes, { contentType: 'image/png' })
    );
    await assertSucceeds(
      uploadBytes(nestedAvatarRef, validImageBytes, { contentType: 'image/webp' })
    );

    await assertSucceeds(getBytes(bannerRef));
    await assertSucceeds(listAll(rootFolderRef));

    await assertSucceeds(
      uploadBytes(bannerRef, validImageBytes, { contentType: 'image/png' })
    );

    await assertSucceeds(deleteObject(bannerRef));
    await assertSucceeds(deleteObject(nestedAvatarRef));
  });

  it('2. Denies cross-user access, unauthenticated requests, and unverified emails', async () => {
    const ownerStorage = harness.authenticatedStorage('u_alice', {
      email: 'alice@example.com',
      email_verified: true,
    });
    const otherUserStorage = harness.authenticatedStorage('u_bob', {
      email: 'bob@example.com',
      email_verified: true,
    });
    const unverifiedOwnerStorage = harness.authenticatedStorage('u_alice', {
      email: 'alice@example.com',
      email_verified: false,
    });
    const unauthStorage = harness.unauthenticatedStorage();

    const samplePng = new Uint8Array([137, 80, 78, 71]);
    await assertSucceeds(
      uploadBytes(ref(ownerStorage, 'users/u_alice/banner.png'), samplePng, {
        contentType: 'image/png',
      })
    );

    // Cross-user read, list, upload, and delete must all fail
    await assertFails(getBytes(ref(otherUserStorage, 'users/u_alice/banner.png')));
    await assertFails(listAll(ref(otherUserStorage, 'users/u_alice')));
    await assertFails(
      uploadBytes(ref(otherUserStorage, 'users/u_alice/injected.png'), samplePng, {
        contentType: 'image/png',
      })
    );
    await assertFails(deleteObject(ref(otherUserStorage, 'users/u_alice/banner.png')));

    // Unauthenticated access must fail
    await assertFails(getBytes(ref(unauthStorage, 'users/u_alice/banner.png')));
    await assertFails(listAll(ref(unauthStorage, 'users/u_alice')));
    await assertFails(
      uploadBytes(ref(unauthStorage, 'users/u_alice/unauth.png'), samplePng, {
        contentType: 'image/png',
      })
    );
    await assertFails(deleteObject(ref(unauthStorage, 'users/u_alice/banner.png')));

    // Unverified email (even matching UID) must fail all operations
    await assertFails(getBytes(ref(unverifiedOwnerStorage, 'users/u_alice/banner.png')));
    await assertFails(listAll(ref(unverifiedOwnerStorage, 'users/u_alice')));
    await assertFails(
      uploadBytes(ref(unverifiedOwnerStorage, 'users/u_alice/unverified.png'), samplePng, {
        contentType: 'image/png',
      })
    );
    await assertFails(deleteObject(ref(unverifiedOwnerStorage, 'users/u_alice/banner.png')));
  });

  it('3. Denies non-image MIME types, oversized files (> 5 MB), and writes outside /users/{uid}', async () => {
    const ownerStorage = harness.authenticatedStorage('u_limits', {
      email: 'limits@example.com',
      email_verified: true,
    });

    const smallBytes = new Uint8Array([1, 2, 3, 4]);

    // Disallowed MIME types
    await assertFails(
      uploadBytes(ref(ownerStorage, 'users/u_limits/payload.pdf'), smallBytes, {
        contentType: 'application/pdf',
      })
    );
    await assertFails(
      uploadBytes(ref(ownerStorage, 'users/u_limits/script.js'), smallBytes, {
        contentType: 'application/javascript',
      })
    );
    await assertFails(
      uploadBytes(ref(ownerStorage, 'users/u_limits/note.txt'), smallBytes, {
        contentType: 'text/plain',
      })
    );

    // Oversized image (> 5 MB)
    const overLimitBytes = new Uint8Array(5 * 1024 * 1024 + 1);
    await assertFails(
      uploadBytes(ref(ownerStorage, 'users/u_limits/too-large.png'), overLimitBytes, {
        contentType: 'image/png',
      })
    );

    // Exactly 5 MB image must be allowed
    const exactLimitBytes = new Uint8Array(5 * 1024 * 1024);
    await assertSucceeds(
      uploadBytes(ref(ownerStorage, 'users/u_limits/max-allowed.png'), exactLimitBytes, {
        contentType: 'image/png',
      })
    );

    // Paths outside /users/{uid} must be denied
    await assertFails(
      uploadBytes(ref(ownerStorage, 'public/banner.png'), smallBytes, {
        contentType: 'image/png',
      })
    );
    await assertFails(
      uploadBytes(ref(ownerStorage, 'avatar.png'), smallBytes, {
        contentType: 'image/png',
      })
    );
    await assertFails(getBytes(ref(ownerStorage, 'public/banner.png')));
  });

  it('4. Allows verified owner to delete Storage files even AFTER /users/{uid} Firestore doc is deleted on named DB, while keeping cross-UID denied', async () => {
    const ownerDb = harness.authenticatedFirestore('u_resumable', {
      email: 'resumable@example.com',
      email_verified: true,
    });
    expect(
      (ownerDb as unknown as { _databaseId?: { database?: string } })._databaseId?.database
    ).toBe(MINDRA_FIRESTORE_DATABASE_ID);

    const ownerStorage = harness.authenticatedStorage('u_resumable', {
      email: 'resumable@example.com',
      email_verified: true,
    });
    const intruderStorage = harness.authenticatedStorage('u_intruder', {
      email: 'intruder@example.com',
      email_verified: true,
    });

    // Create active approved /users/{uid} doc on the named database + upload Storage file
    await harness.withSecurityRulesDisabled(async (adminDb) => {
      await setDoc(doc(adminDb, 'users', 'u_resumable'), {
        uid: 'u_resumable',
        displayName: 'Resumable User',
        email: 'resumable@example.com',
        photoURL: '',
        preferences: {
          theme: 'light',
          locale: 'ar',
          weekStartsOn: 6,
          colorTheme: 'sky_mist',
        },
        accountStatus: 'approved',
        licenseType: 'lifetime',
        licenseStatus: 'active',
        reviewedAt: serverTimestamp(),
        reviewedBy: 'console',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const fileRef = ref(ownerStorage, 'users/u_resumable/hero-banner.jpg');
    await assertSucceeds(
      uploadBytes(fileRef, new Uint8Array([255, 216, 255, 224]), {
        contentType: 'image/jpeg',
      })
    );

    // Simulate Firestore stage finishing first during resumable account deletion
    await assertSucceeds(deleteDoc(doc(ownerDb, 'users', 'u_resumable')));

    // Cross-UID access remains denied after Firestore user doc deletion
    await assertFails(deleteObject(ref(intruderStorage, 'users/u_resumable/hero-banner.jpg')));
    await assertFails(listAll(ref(intruderStorage, 'users/u_resumable')));

    // Owner can STILL list and delete Storage files after Firestore /users/{uid} doc is gone
    await assertSucceeds(listAll(ref(ownerStorage, 'users/u_resumable')));
    await assertSucceeds(deleteObject(fileRef));
  });

  it('5. Blocks new Storage uploads and updates during unresolved account deletion even from a stale session on another device', async () => {
    // Stale Device B session (issued before deletion started, WITHOUT accountDeletionPending claim)
    const staleDeviceBStorage = harness.authenticatedStorage('u_locked_storage', {
      email: 'LockedStorage@example.com',
      email_verified: true,
    });
    // Another Auth UID created on another device using the same locked email
    const newUidSameEmailStorage = harness.authenticatedStorage('u_new_uid_same_email', {
      email: 'lockedstorage@example.com',
      email_verified: true,
    });
    // Session carrying accountDeletionPending token claim
    const claimLockedStorage = harness.authenticatedStorage('u_claim_only', {
      email: 'claimonly@example.com',
      email_verified: true,
      accountDeletionPending: true,
    } as never);
    // Unrelated verified user must NOT be affected
    const unrelatedStorage = harness.authenticatedStorage('u_unrelated_ok', {
      email: 'unrelated@example.com',
      email_verified: true,
    });

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const existingRef = ref(staleDeviceBStorage, 'users/u_locked_storage/existing.png');

    // Before deletion lock exists: upload succeeds normally
    await assertSucceeds(uploadBytes(existingRef, pngBytes, { contentType: 'image/png' }));

    // Server creates deletion locks in (default) Firestore DB (as mirrored by adminResources)
    const emailHash = sha256LowerHex('lockedstorage@example.com');
    await harness.withDefaultFirestoreRulesDisabled(async (defaultDb) => {
      await setDoc(doc(defaultDb, 'accountDeletionLocks', 'uid_u_locked_storage'), {
        lockType: 'uid',
        activeOperationId: 'del_u_locked_storage_op1',
        uid: 'u_locked_storage',
        emailHash,
        updatedAt: new Date().toISOString(),
      });
      await setDoc(doc(defaultDb, 'accountDeletionLocks', `email_${emailHash}`), {
        lockType: 'email',
        activeOperationId: 'del_u_locked_storage_op1',
        uid: 'u_locked_storage',
        emailHash,
        updatedAt: new Date().toISOString(),
      });
    });

    // Stale Device B session CANNOT upload new file or overwrite existing file
    await assertFails(
      uploadBytes(ref(staleDeviceBStorage, 'users/u_locked_storage/new_from_device_b.png'), pngBytes, {
        contentType: 'image/png',
      })
    );
    await assertFails(uploadBytes(existingRef, pngBytes, { contentType: 'image/png' }));

    // Different UID sharing the locked email CANNOT upload new files either
    await assertFails(
      uploadBytes(
        ref(newUidSameEmailStorage, 'users/u_new_uid_same_email/dup_upload.png'),
        pngBytes,
        { contentType: 'image/png' }
      )
    );

    // Claim-only accountDeletionPending: true ALSO blocks upload directly
    await assertStorageDenied(
      uploadBytes(ref(claimLockedStorage, 'users/u_claim_only/claim_blocked.png'), pngBytes, {
        contentType: 'image/png',
      })
    );

    // UID-lock-only (without email lock or claim) ALSO blocks upload directly
    const uidOnlyStorage = harness.authenticatedStorage('u_uid_only_storage', {
      email: 'uidonlystorage@example.com',
      email_verified: true,
    });
    await harness.withDefaultFirestoreRulesDisabled(async (defaultDb) => {
      await setDoc(doc(defaultDb, 'accountDeletionLocks', 'uid_u_uid_only_storage'), {
        lockType: 'uid',
        activeOperationId: 'del_uid_only_storage_op',
        uid: 'u_uid_only_storage',
        emailHash: sha256LowerHex('uidonlystorage@example.com'),
        updatedAt: new Date().toISOString(),
      });
    });
    await assertStorageDenied(
      uploadBytes(ref(uidOnlyStorage, 'users/u_uid_only_storage/uid_blocked.png'), pngBytes, {
        contentType: 'image/png',
      })
    );

    // Resumable cleanup delete on existing file remains allowed for owner, and unrelated users stay unaffected
    await assertSucceeds(deleteObject(existingRef));
    await assertSucceeds(
      uploadBytes(ref(unrelatedStorage, 'users/u_unrelated_ok/ok.png'), pngBytes, {
        contentType: 'image/png',
      })
    );

    // Once locks are removed after clean closure, uploads are allowed again
    await harness.withDefaultFirestoreRulesDisabled(async (defaultDb) => {
      await deleteDoc(doc(defaultDb, 'accountDeletionLocks', 'uid_u_locked_storage'));
      await deleteDoc(doc(defaultDb, 'accountDeletionLocks', `email_${emailHash}`));
    });
    await assertSucceeds(
      uploadBytes(ref(staleDeviceBStorage, 'users/u_locked_storage/after_close.png'), pngBytes, {
        contentType: 'image/png',
      })
    );
  });
});
