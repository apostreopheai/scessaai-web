'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateProductStorageRegistration,
  validateStorageDeletionIdentity,
} = require('./storage-contract');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const STORAGE_ID = '22222222-2222-4222-8222-222222222222';
const ORG_ID = '33333333-3333-4333-8333-333333333333';
const FIREBASE_UID = 'firebase-user-abc_123';

test('product registration uses a fixed product bucket and owner folder', () => {
  const result = validateProductStorageRegistration({
    productKey: 'wager',
    firebaseUid: FIREBASE_UID,
    bucketId: 'apostrophe-animate-assets',
    objectName: `${FIREBASE_UID}/animation/scene/output.mp4`,
    sizeBytes: 1200,
    contentType: 'video/mp4',
    originalName: 'output.mp4',
  });

  assert.equal(result.bucketId, 'apostrophe-animate-assets');
  assert.equal(result.objectName, `${FIREBASE_UID}/animation/scene/output.mp4`);
});

test('product registration rejects unapproved bucket and path traversal', () => {
  const base = {
    productKey: 'ginger',
    firebaseUid: FIREBASE_UID,
    bucketId: 'ginger-assets',
    objectName: `${FIREBASE_UID}/media/image.png`,
    sizeBytes: 10,
    contentType: 'image/png',
  };

  assert.throws(
    () => validateProductStorageRegistration({ ...base, bucketId: 'chat-attachments' }),
    /bucket does not match/
  );
  assert.throws(
    () => validateProductStorageRegistration({ ...base, objectName: `${FIREBASE_UID}/media/../secret` }),
    /path does not match/
  );
  assert.throws(
    () => validateProductStorageRegistration({ ...base, objectName: `${FIREBASE_UID}/media/%2fsecret` }),
    /path is invalid/
  );
});

test('product registration rejects invalid size and MIME metadata', () => {
  const base = {
    productKey: 'air',
    firebaseUid: FIREBASE_UID,
    bucketId: 'air-artifacts',
    objectName: `${FIREBASE_UID}/artifacts/build.zip`,
    sizeBytes: 15,
    contentType: 'application/zip',
  };

  assert.throws(
    () => validateProductStorageRegistration({ ...base, sizeBytes: 0 }),
    /positive safe integer/
  );
  assert.throws(
    () => validateProductStorageRegistration({ ...base, contentType: 'javascript:alert(1)' }),
    /valid MIME type/
  );
});

test('user storage deletion must match the registered Firebase owner namespace', () => {
  assert.equal(validateStorageDeletionIdentity({
    storageObjectId: STORAGE_ID,
    actorUserId: USER_ID,
    subjectType: 'user',
    userId: USER_ID,
    organizationId: null,
    bucketId: 'chat-attachments',
    objectName: `${FIREBASE_UID}/chat-uploads/image.png`,
    firebaseUid: FIREBASE_UID,
  }), true);

  assert.throws(() => validateStorageDeletionIdentity({
    storageObjectId: STORAGE_ID,
    actorUserId: USER_ID,
    subjectType: 'user',
    userId: '44444444-4444-4444-8444-444444444444',
    organizationId: null,
    bucketId: 'chat-attachments',
    objectName: `${FIREBASE_UID}/chat-uploads/image.png`,
    firebaseUid: FIREBASE_UID,
  }), /ownership or path/);
});

test('organization storage deletion must match its organization namespace', () => {
  assert.equal(validateStorageDeletionIdentity({
    storageObjectId: STORAGE_ID,
    actorUserId: USER_ID,
    subjectType: 'organization',
    userId: null,
    organizationId: ORG_ID,
    bucketId: 'ginger-assets',
    objectName: `organizations/${ORG_ID}/media/project.mov`,
    firebaseUid: null,
  }), true);
});
