import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteObject, getBytes, listAll, ref, uploadBytes } from 'firebase/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINDRA_FIRESTORE_DATABASE_ID } from '../src/lib/firebase';
import { createNamedEmulatorHarness, type NamedEmulatorHarness } from './emulatorHelpers';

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

  it('5. Supports Spark Client-SDK Storage cleanup during active UID deletion lock while blocking cross-user and unverified operations', async () => {
    const ownerDb = harness.authenticatedFirestore('u_spark_del', {
      email: 'sparkdel@example.com',
      email_verified: true,
    });
    const ownerStorage = harness.authenticatedStorage('u_spark_del', {
      email: 'sparkdel@example.com',
      email_verified: true,
    });
    const otherUserStorage = harness.authenticatedStorage('u_other_spark', {
      email: 'other@example.com',
      email_verified: true,
    });
    const unverifiedStorage = harness.authenticatedStorage('u_spark_del', {
      email: 'sparkdel@example.com',
      email_verified: false,
    });

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const bannerRef = ref(ownerStorage, 'users/u_spark_del/banner.png');
    await assertSucceeds(uploadBytes(bannerRef, pngBytes, { contentType: 'image/png' }));

    // Activate UID-scoped deletion lock in named Firestore DB
    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', 'u_spark_del', 'accountDeletion', 'state'), {
        uid: 'u_spark_del',
        status: 'in_progress',
        lockActive: true,
        phase: 'storage',
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Cross-user and unverified attempts remain strictly unauthorized on Spark
    await assertStorageDenied(deleteObject(ref(otherUserStorage, 'users/u_spark_del/banner.png')));
    await assertStorageDenied(getBytes(ref(unverifiedStorage, 'users/u_spark_del/banner.png')));
    await assertStorageDenied(deleteObject(ref(unverifiedStorage, 'users/u_spark_del/banner.png')));

    // Verified owner can list and drain all their Storage objects while locked
    const listing = await assertSucceeds(listAll(ref(ownerStorage, 'users/u_spark_del')));
    expect(listing.items.length).toBe(1);
    await assertSucceeds(deleteObject(bannerRef));

    // Other verified user remains completely unaffected
    await assertSucceeds(
      uploadBytes(ref(otherUserStorage, 'users/u_other_spark/safe.png'), pngBytes, {
        contentType: 'image/png',
      })
    );
  });
});
