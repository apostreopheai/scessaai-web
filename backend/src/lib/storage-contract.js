'use strict';

const STORAGE_DELETE_MAX_ATTEMPTS = 5;

// The backend accepts product keys, never caller-selected bucket names.
// Folder names mirror the database-side source-link triggers.
const PRODUCT_STORAGE_CONFIG = Object.freeze({
  air: Object.freeze({ bucketId: 'air-artifacts', folder: 'artifacts' }),
  wager: Object.freeze({ bucketId: 'apostrophe-animate-assets', folder: 'animation' }),
  ginger: Object.freeze({ bucketId: 'ginger-assets', folder: 'media' }),
  stitchlabs: Object.freeze({ bucketId: 'stitchlabs-audio-assets', folder: 'audio' }),
  apostrophe360: Object.freeze({ bucketId: 'apostrophe360-evidence', folder: 'evidence' }),
});

const BUCKET_FOLDER_CONFIG = Object.freeze({
  'chat-attachments': 'chat-uploads',
  'air-artifacts': 'artifacts',
  'apostrophe-animate-assets': 'animation',
  'ginger-assets': 'media',
  'stitchlabs-audio-assets': 'audio',
  'apostrophe360-evidence': 'evidence',
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIREBASE_UID_PATTERN = /^[A-Za-z0-9@._:+-]{1,128}$/;

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateProductStorageRegistration({
  productKey,
  firebaseUid,
  bucketId,
  objectName,
  sizeBytes,
  contentType,
  originalName,
}) {
  const product = PRODUCT_STORAGE_CONFIG[productKey];
  if (!product) {
    throw new TypeError('Unsupported storage product.');
  }

  if (
    typeof firebaseUid !== 'string' ||
    !FIREBASE_UID_PATTERN.test(firebaseUid)
  ) {
    throw new TypeError('Authenticated Firebase identity is invalid.');
  }

  if (bucketId !== product.bucketId) {
    throw new TypeError('Storage bucket does not match the requested product.');
  }

  if (
    typeof objectName !== 'string' ||
    objectName.length < 1 ||
    objectName.length > 1024 ||
    objectName.includes('\\') ||
    objectName.includes('\0') ||
    objectName.includes('%') ||
    objectName.includes('?') ||
    objectName.includes('#') ||
    /[\u0000-\u001f\u007f]/.test(objectName)
  ) {
    throw new TypeError('Storage object path is invalid.');
  }

  const segments = objectName.split('/');
  if (
    segments.length < 3 ||
    segments.some((segment) => !segment || segment === '.' || segment === '..') ||
    segments[0] !== firebaseUid ||
    segments[1] !== product.folder
  ) {
    throw new TypeError('Storage object path does not match the product owner namespace.');
  }

  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
    throw new TypeError('sizeBytes must be a positive safe integer.');
  }

  if (
    contentType !== undefined &&
    contentType !== null &&
    (typeof contentType !== 'string' ||
      contentType.length > 255 ||
      !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:\s*;[^\r\n]{0,100})?$/i.test(contentType))
  ) {
    throw new TypeError('contentType must be a valid MIME type.');
  }

  if (
    originalName !== undefined &&
    originalName !== null &&
    (typeof originalName !== 'string' ||
      originalName.length > 255 ||
      originalName.includes('/') ||
      originalName.includes('\\') ||
      /[\u0000-\u001f\u007f]/.test(originalName))
  ) {
    throw new TypeError('originalName must be a valid file name.');
  }

  return {
    productKey,
    bucketId: product.bucketId,
    objectName,
    sizeBytes,
    contentType: typeof contentType === 'string' ? contentType.trim() : null,
    originalName: typeof originalName === 'string' ? originalName.trim() : null,
  };
}

function validateStorageDeletionIdentity({
  storageObjectId,
  actorUserId,
  subjectType,
  userId,
  organizationId,
  bucketId,
  objectName,
  firebaseUid,
}) {
  if (!UUID_PATTERN.test(String(storageObjectId || ''))) {
    throw new TypeError('Storage object identifier is invalid.');
  }

  if (!UUID_PATTERN.test(String(actorUserId || ''))) {
    throw new TypeError('Storage deletion actor is invalid.');
  }

  const expectedFolder = BUCKET_FOLDER_CONFIG[bucketId];
  if (!expectedFolder || typeof objectName !== 'string' || objectName.length > 1024) {
    throw new TypeError('Storage object location is not supported.');
  }

  const segments = objectName.split('/');
  if (
    segments.length < 3 ||
    segments.some((segment) => !segment || segment === '.' || segment === '..') ||
    objectName.includes('\\') ||
    objectName.includes('\0') ||
    objectName.includes('%') ||
    objectName.includes('?') ||
    objectName.includes('#')
  ) {
    throw new TypeError('Storage object path is invalid.');
  }

  if (subjectType === 'user') {
    if (
      !FIREBASE_UID_PATTERN.test(String(firebaseUid || '')) ||
      userId !== actorUserId ||
      organizationId !== null && organizationId !== undefined ||
      segments[0] !== firebaseUid ||
      segments[1] !== expectedFolder
    ) {
      throw new TypeError('User storage ownership or path does not match.');
    }
  } else if (subjectType === 'organization') {
    if (
      userId !== null && userId !== undefined ||
      !UUID_PATTERN.test(String(organizationId || '')) ||
      segments[0] !== 'organizations' ||
      segments[1] !== organizationId ||
      segments[2] !== expectedFolder
    ) {
      throw new TypeError('Organization storage ownership or path does not match.');
    }
  } else {
    throw new TypeError('Unsupported storage ownership type.');
  }

  return true;
}

module.exports = {
  BUCKET_FOLDER_CONFIG,
  FIREBASE_UID_PATTERN,
  PRODUCT_STORAGE_CONFIG,
  STORAGE_DELETE_MAX_ATTEMPTS,
  UUID_PATTERN,
  isPlainObject,
  validateProductStorageRegistration,
  validateStorageDeletionIdentity,
};
