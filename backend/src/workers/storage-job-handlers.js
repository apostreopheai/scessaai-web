'use strict';

const {
  STORAGE_DELETE_MAX_ATTEMPTS,
  validateStorageDeletionIdentity,
} = require('../lib/storage-contract');

class StorageDeletionWorkerError extends Error {
  constructor(message, code, retryable = true) {
    super(message);
    this.name = 'StorageDeletionWorkerError';
    this.code = code || 'storage_deletion_failed';
    this.retryable = retryable;
  }
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw new StorageDeletionWorkerError(
      'Storage deletion job was cancelled.',
      'job_cancelled',
      true
    );
  }
}

function safeMessage(error) {
  const message = String(error?.message || 'Storage deletion failed.')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 400);
  return message || 'Storage deletion failed.';
}

async function confirmDeletion(supabase, payload, deleted, errorMessage = null) {
  const { data, error } = await supabase.rpc(
    'ecosystem_confirm_storage_object_deletion',
    {
      p_storage_object_id: payload.storageObjectId,
      p_actor_user_id: payload.actorUserId,
      p_deleted: deleted,
      p_error: errorMessage,
    }
  );

  if (error) throw error;
  if (data !== true) {
    throw new StorageDeletionWorkerError(
      'Storage deletion confirmation was rejected.',
      'storage_deletion_confirmation_rejected',
      true
    );
  }

  return true;
}

function createStorageDeletionHandler({ maxAttempts = STORAGE_DELETE_MAX_ATTEMPTS } = {}) {
  return async function deleteStorageObject({
    supabase,
    payload,
    attemptNumber = 1,
    signal,
  } = {}) {
    if (!supabase || typeof supabase.from !== 'function' || typeof supabase.rpc !== 'function') {
      throw new StorageDeletionWorkerError(
        'Storage deletion handler requires a Supabase admin client.',
        'storage_worker_not_configured',
        false
      );
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      typeof payload.storageObjectId !== 'string' ||
      typeof payload.actorUserId !== 'string'
    ) {
      throw new StorageDeletionWorkerError(
        'Storage deletion job payload is invalid.',
        'invalid_storage_deletion_payload',
        false
      );
    }

    throwIfAborted(signal);

    const { data: registry, error: registryError } = await supabase
      .from('ecosystem_storage_objects')
      .select('id,subject_type,user_id,organization_id,actor_user_id,bucket_id,object_name,status,deletion_requested_by,legal_hold,retention_until')
      .eq('id', payload.storageObjectId)
      .maybeSingle();

    if (registryError) {
      throw new StorageDeletionWorkerError(
        'Could not load the storage deletion registry record.',
        registryError.code || 'storage_registry_lookup_failed',
        true
      );
    }

    if (!registry) {
      throw new StorageDeletionWorkerError(
        'Storage deletion registry record was not found.',
        'storage_registry_record_missing',
        false
      );
    }

    // A worker may replay a job if the Storage operation succeeded but the
    // queue completion acknowledgement was lost. Treat the terminal state as idempotent.
    if (registry.status === 'deleted') {
      return {
        storageObjectId: registry.id,
        deleted: true,
        alreadyDeleted: true,
      };
    }

    if (
      registry.status !== 'deletion_pending' ||
      registry.deletion_requested_by !== payload.actorUserId
    ) {
      throw new StorageDeletionWorkerError(
        'Storage object is not in the expected deletion state.',
        'storage_deletion_state_mismatch',
        false
      );
    }

    if (registry.legal_hold) {
      throw new StorageDeletionWorkerError(
        'Storage object is protected by a legal hold.',
        'storage_legal_hold',
        false
      );
    }

    if (registry.retention_until && new Date(registry.retention_until).getTime() > Date.now()) {
      throw new StorageDeletionWorkerError(
        'Storage object is still within its retention period.',
        'storage_retention_active',
        false
      );
    }

    let firebaseUid = null;
    if (registry.subject_type === 'user') {
      if (
        registry.user_id !== payload.actorUserId ||
        registry.actor_user_id !== payload.actorUserId
      ) {
        throw new StorageDeletionWorkerError(
          'Storage owner does not match the deletion actor.',
          'storage_owner_mismatch',
          false
        );
      }

      const { data: identity, error: identityError } = await supabase
        .from('ecosystem_identities')
        .select('provider_subject')
        .eq('provider', 'firebase')
        .eq('user_id', payload.actorUserId)
        .maybeSingle();

      if (identityError) {
        throw new StorageDeletionWorkerError(
          'Could not verify the storage owner identity.',
          identityError.code || 'storage_identity_lookup_failed',
          true
        );
      }
      firebaseUid = identity?.provider_subject || null;
    } else if (registry.subject_type === 'organization') {
      if (registry.actor_user_id !== payload.actorUserId) {
        throw new StorageDeletionWorkerError(
          'Organization storage uploader does not match the deletion actor.',
          'storage_actor_mismatch',
          false
        );
      }
    }

    try {
      validateStorageDeletionIdentity({
        storageObjectId: registry.id,
        actorUserId: payload.actorUserId,
        subjectType: registry.subject_type,
        userId: registry.user_id,
        organizationId: registry.organization_id,
        bucketId: registry.bucket_id,
        objectName: registry.object_name,
        firebaseUid,
      });
    } catch {
      throw new StorageDeletionWorkerError(
        'Storage registry location or ownership failed validation.',
        'storage_location_validation_failed',
        false
      );
    }

    throwIfAborted(signal);

    let removalError = null;
    try {
      const { error } = await supabase.storage
        .from(registry.bucket_id)
        .remove([registry.object_name]);
      if (error) removalError = error;
    } catch (error) {
      removalError = error;
    }

    throwIfAborted(signal);

    try {
      await confirmDeletion(supabase, payload, true, null);
      return {
        storageObjectId: registry.id,
        deleted: true,
        removalHadError: Boolean(removalError),
      };
    } catch (confirmationError) {
      // A missing object is an idempotent success: the confirmation RPC itself
      // verifies storage.objects and only succeeds when the object is absent.
      if (attemptNumber >= maxAttempts) {
        try {
          await confirmDeletion(
            supabase,
            payload,
            false,
            removalError
              ? `Storage removal failed after retries: ${safeMessage(removalError)}`
              : `Storage deletion could not be verified after retries: ${safeMessage(confirmationError)}`
          );
        } catch (failureUpdateError) {
          throw new StorageDeletionWorkerError(
            'Storage deletion failed and its registry state could not be updated.',
            failureUpdateError.code || 'storage_deletion_failure_update_failed',
            true
          );
        }

        throw new StorageDeletionWorkerError(
          'Storage deletion failed after the configured retry limit.',
          removalError?.code || confirmationError.code || 'storage_deletion_retries_exhausted',
          false
        );
      }

      throw new StorageDeletionWorkerError(
        removalError
          ? 'Storage provider did not confirm object removal.'
          : 'Storage deletion could not yet be verified.',
        removalError?.code || confirmationError.code || 'storage_deletion_not_confirmed',
        true
      );
    }
  };
}

module.exports = {
  StorageDeletionWorkerError,
  confirmDeletion,
  createStorageDeletionHandler,
};
