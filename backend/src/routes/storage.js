'use strict';

const express = require('express');
const { randomUUID } = require('node:crypto');
const { enqueueBackgroundJob } = require('../workers/job-queue');
const {
  STORAGE_DELETE_MAX_ATTEMPTS,
  validateProductStorageRegistration,
  UUID_PATTERN,
} = require('../lib/storage-contract');

class StorageRouteError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'STORAGE_OPERATION_FAILED';
  }
}

function currentUserId(req) {
  const id = req.supabaseUser && req.supabaseUser.id;
  if (!id) {
    throw new StorageRouteError(401, 'Authenticated account required.', 'AUTH_REQUIRED');
  }
  return id;
}

function parseRpcRow(data) {
  if (Array.isArray(data)) return data[0] || null;
  return data && typeof data === 'object' ? data : null;
}

function sendError(res, error, label) {
  const status = error instanceof StorageRouteError ? error.status : 500;
  if (status >= 500) {
    console.error(`[storage] ${label}:`, {
      code: error?.code || null,
      status: error?.status || null,
    });
  }

  return res.status(status).json({
    success: false,
    error: status >= 500 ? 'Storage operation could not be completed.' : error.message,
    code: error?.code || 'STORAGE_OPERATION_FAILED',
  });
}

function createStorageRouter({
  getSupabase,
  requireFirebaseUser,
  requireSupabaseUser,
  requireProductPermission,
}) {
  if (
    typeof getSupabase !== 'function' ||
    typeof requireFirebaseUser !== 'function' ||
    typeof requireSupabaseUser !== 'function' ||
    typeof requireProductPermission !== 'function'
  ) {
    throw new Error('Storage router configuration is incomplete.');
  }

  const router = express.Router();
  router.use(requireFirebaseUser);
  router.use(requireSupabaseUser);
  router.use(requireProductPermission('product.access'));

  // Register an already-uploaded product file in the central ecosystem registry.
  // The database RPC independently verifies the physical object, Firebase identity,
  // account membership, bucket policy and declared byte size.
  router.post('/api/storage/:productKey/register', async (req, res) => {
    try {
      const actorUserId = currentUserId(req);
      const input = validateProductStorageRegistration({
        productKey: req.params.productKey,
        firebaseUid: req.user?.uid,
        bucketId: req.body?.bucketId,
        objectName: req.body?.objectName,
        sizeBytes: req.body?.sizeBytes,
        contentType: req.body?.contentType,
        originalName: req.body?.originalName,
      });

      const { data, error } = await getSupabase().rpc(
        'ecosystem_register_storage_object',
        {
          p_product_key: input.productKey,
          p_subject_type: 'user',
          p_user_id: actorUserId,
          p_organization_id: null,
          p_actor_user_id: actorUserId,
          p_bucket_id: input.bucketId,
          p_object_name: input.objectName,
          p_size_bytes: input.sizeBytes,
          p_content_type: input.contentType,
          p_original_name: input.originalName,
          p_source_table: null,
          p_source_record_id: null,
        }
      );

      if (error) {
        // Do not leak database diagnostics or private Storage paths to clients.
        const status = ['42501'].includes(error.code)
          ? 403
          : ['22023', '23503', '23505'].includes(error.code)
            ? 400
            : 503;
        throw new StorageRouteError(
          status,
          status === 403
            ? 'This account cannot register the requested storage object.'
            : status === 400
              ? 'The uploaded object does not match the storage registration requirements.'
              : 'Storage registry is temporarily unavailable.',
          error.code || 'STORAGE_REGISTRATION_FAILED'
        );
      }

      const storageObjectId = typeof data === 'string'
        ? data
        : data?.storage_object_id || data?.id || null;

      if (!UUID_PATTERN.test(String(storageObjectId || ''))) {
        throw new StorageRouteError(
          503,
          'Storage registry returned an invalid result.',
          'STORAGE_REGISTRATION_RESULT_INVALID'
        );
      }

      const { data: registry, error: registryError } = await getSupabase()
        .from('ecosystem_storage_objects')
        .select('id,status,source_table,source_record_id')
        .eq('id', storageObjectId)
        .eq('user_id', actorUserId)
        .maybeSingle();

      if (registryError) throw registryError;
      if (!registry) {
        throw new StorageRouteError(
          503,
          'Storage registry result could not be verified.',
          'STORAGE_REGISTRATION_RESULT_UNVERIFIED'
        );
      }

      return res.status(201).json({
        success: true,
        storageObjectId,
        status: registry.status,
        linked: Boolean(registry.source_table && registry.source_record_id),
        nextStep: registry.status === 'unlinked'
          ? 'Create the product asset or render-output record using this storageObjectId.'
          : null,
      });
    } catch (error) {
      const status = error instanceof TypeError ? 400 : undefined;
      if (status) {
        return res.status(status).json({
          success: false,
          error: error.message,
          code: 'INVALID_STORAGE_REGISTRATION',
        });
      }
      return sendError(res, error, 'registration failed');
    }
  });

  // Request lifecycle-controlled deletion. Physical deletion is performed by the
  // standalone worker, never directly by a client request handler.
  router.post('/api/storage/:storageObjectId/deletion-request', async (req, res) => {
    let storageObjectId = req.params.storageObjectId;
    let actorUserId;
    let supabase;

    try {
      actorUserId = currentUserId(req);
      if (!UUID_PATTERN.test(String(storageObjectId || ''))) {
        throw new StorageRouteError(400, 'Storage object identifier is invalid.', 'INVALID_STORAGE_OBJECT_ID');
      }

      supabase = getSupabase();

      const { data: registry, error: lookupError } = await supabase
        .from('ecosystem_storage_objects')
        .select('id,product_id,subject_type,user_id,actor_user_id,status,deletion_requested_by')
        .eq('id', storageObjectId)
        .maybeSingle();

      if (lookupError) throw lookupError;

      const ownedByActor = registry && (
        registry.subject_type === 'user'
          ? registry.user_id === actorUserId
          : registry.subject_type === 'organization' && registry.actor_user_id === actorUserId
      );

      if (!ownedByActor) {
        throw new StorageRouteError(404, 'Storage object was not found.', 'STORAGE_OBJECT_NOT_FOUND');
      }

      if (registry.status === 'deleted') {
        return res.status(409).json({
          success: false,
          error: 'This storage object has already been deleted.',
          code: 'STORAGE_OBJECT_ALREADY_DELETED',
        });
      }

      if (registry.status === 'deletion_pending') {
        return res.status(409).json({
          success: false,
          error: 'A deletion request for this object is already being processed.',
          code: 'STORAGE_DELETION_ALREADY_PENDING',
        });
      }

      const { data: deletionData, error: deletionError } = await supabase.rpc(
        'ecosystem_request_storage_object_deletion',
        {
          p_storage_object_id: storageObjectId,
          p_actor_user_id: actorUserId,
          p_reason: typeof req.body?.reason === 'string'
            ? req.body.reason.trim().slice(0, 250)
            : null,
        }
      );

      if (deletionError) {
        const status = deletionError.code === '42501'
          ? 403
          : ['22023', 'P0002'].includes(deletionError.code)
            ? 409
            : 503;
        throw new StorageRouteError(
          status,
          status === 403
            ? 'This object is protected by ownership, membership, retention or legal-hold rules.'
            : status === 409
              ? 'This object is not currently eligible for deletion.'
              : 'Storage deletion service is temporarily unavailable.',
          deletionError.code || 'STORAGE_DELETION_REQUEST_FAILED'
        );
      }

      const deletionRow = parseRpcRow(deletionData);
      if (!deletionRow?.bucket_id || !deletionRow?.object_name) {
        throw new StorageRouteError(
          503,
          'Storage deletion request returned an incomplete result.',
          'STORAGE_DELETION_RESULT_INVALID'
        );
      }

      let queued;
      try {
        queued = await enqueueBackgroundJob(supabase, {
          productId: registry.product_id,
          createdByUserId: actorUserId,
          queueName: 'storage',
          jobType: 'storage.object.delete',
          idempotencyKey: `storage-delete:${storageObjectId}:${randomUUID()}`,
          maxAttempts: STORAGE_DELETE_MAX_ATTEMPTS,
          priority: 50,
          payload: {
            storageObjectId,
            actorUserId,
          },
        });
      } catch (queueError) {
        // Compensate the state transition so the user can safely retry later.
        const { error: compensationError } = await supabase.rpc(
          'ecosystem_confirm_storage_object_deletion',
          {
            p_storage_object_id: storageObjectId,
            p_actor_user_id: actorUserId,
            p_deleted: false,
            p_error: 'Deletion job could not be queued; request may be retried.',
          }
        );

        if (compensationError) {
          console.error('[storage] deletion queue compensation failed:', {
            code: compensationError.code || null,
          });
        }

        throw queueError;
      }

      return res.status(202).json({
        success: true,
        storageObjectId,
        jobId: queued.job.id,
        jobStatus: queued.job.status,
        status: 'deletion_pending',
      });
    } catch (error) {
      return sendError(res, error, 'deletion request failed');
    }
  });

  return router;
}

module.exports = {
  StorageRouteError,
  createStorageRouter,
};
