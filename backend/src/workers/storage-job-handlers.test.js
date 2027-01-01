'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createStorageDeletionHandler } = require('./storage-job-handlers');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const STORAGE_ID = '22222222-2222-4222-8222-222222222222';
const FIREBASE_UID = 'firebase-user-abc_123';

function makeRegistry(overrides = {}) {
  return {
    id: STORAGE_ID,
    subject_type: 'user',
    user_id: USER_ID,
    organization_id: null,
    actor_user_id: USER_ID,
    bucket_id: 'ginger-assets',
    object_name: `${FIREBASE_UID}/media/image.png`,
    status: 'deletion_pending',
    deletion_requested_by: USER_ID,
    legal_hold: false,
    retention_until: null,
    ...overrides,
  };
}

function fakeSupabase({ registry = makeRegistry(), removeError = null, confirmBehavior = 'ok' } = {}) {
  const calls = { remove: [], confirm: [] };
  const supabase = {
    from(table) {
      const query = {
        select() { return this; },
        eq() { return this; },
        maybeSingle() {
          if (table === 'ecosystem_storage_objects') {
            return Promise.resolve({ data: registry, error: null });
          }
          if (table === 'ecosystem_identities') {
            return Promise.resolve({ data: { provider_subject: FIREBASE_UID }, error: null });
          }
          throw new Error(`Unexpected table: ${table}`);
        },
      };
      return query;
    },
    rpc(name, args) {
      assert.equal(name, 'ecosystem_confirm_storage_object_deletion');
      calls.confirm.push(args);
      if (args.p_deleted && confirmBehavior === 'object_present') {
        return Promise.resolve({ data: null, error: { code: '55000', message: 'object still present' } });
      }
      if (confirmBehavior === 'rpc_error') {
        return Promise.resolve({ data: null, error: { code: '08006', message: 'database unavailable' } });
      }
      return Promise.resolve({ data: true, error: null });
    },
    storage: {
      from(bucket) {
        return {
          async remove(paths) {
            calls.remove.push({ bucket, paths });
            return { data: null, error: removeError };
          },
        };
      },
    },
  };
  return { supabase, calls };
}

const payload = { storageObjectId: STORAGE_ID, actorUserId: USER_ID };

test('storage deletion removes only the validated registry object and confirms it', async () => {
  const { supabase, calls } = fakeSupabase();
  const handler = createStorageDeletionHandler();

  const result = await handler({
    supabase,
    payload,
    attemptNumber: 1,
    signal: new AbortController().signal,
  });

  assert.equal(result.deleted, true);
  assert.equal(calls.remove.length, 1);
  assert.equal(calls.remove[0].bucket, 'ginger-assets');
  assert.deepEqual(calls.remove[0].paths, [`${FIREBASE_UID}/media/image.png`]);
  assert.equal(calls.confirm.length, 1);
  assert.equal(calls.confirm[0].p_deleted, true);
});

test('storage deletion replay is idempotent after registry reaches deleted', async () => {
  const { supabase, calls } = fakeSupabase({ registry: makeRegistry({ status: 'deleted' }) });
  const handler = createStorageDeletionHandler();

  const result = await handler({ supabase, payload });

  assert.equal(result.alreadyDeleted, true);
  assert.equal(calls.remove.length, 0);
  assert.equal(calls.confirm.length, 0);
});

test('storage deletion refuses a registry row owned by another actor', async () => {
  const { supabase, calls } = fakeSupabase({
    registry: makeRegistry({ deletion_requested_by: '33333333-3333-4333-8333-333333333333' }),
  });
  const handler = createStorageDeletionHandler();

  await assert.rejects(
    handler({ supabase, payload }),
    (error) => error.code === 'storage_deletion_state_mismatch' && error.retryable === false
  );
  assert.equal(calls.remove.length, 0);
});

test('a remove error is accepted only when the database confirms the object is already absent', async () => {
  const { supabase, calls } = fakeSupabase({
    removeError: { code: '404', message: 'not found' },
  });
  const handler = createStorageDeletionHandler();

  const result = await handler({ supabase, payload, attemptNumber: 1 });

  assert.equal(result.deleted, true);
  assert.equal(result.removalHadError, true);
  assert.equal(calls.confirm[0].p_deleted, true);
});

test('permanent storage failure marks registry deletion_failed after retry exhaustion', async () => {
  const { supabase, calls } = fakeSupabase({
    removeError: { code: '403', message: 'forbidden' },
    confirmBehavior: 'object_present',
  });
  const handler = createStorageDeletionHandler({ maxAttempts: 2 });

  await assert.rejects(
    handler({ supabase, payload, attemptNumber: 2 }),
    (error) => error.code === '403' && error.retryable === false
  );

  assert.equal(calls.confirm.length, 2);
  assert.equal(calls.confirm[0].p_deleted, true);
  assert.equal(calls.confirm[1].p_deleted, false);
});
