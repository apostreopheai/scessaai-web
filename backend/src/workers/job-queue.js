'use strict';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const QUEUE_PATTERN = /^[a-z][a-z0-9_-]{0,62}$/;
const JOB_TYPE_PATTERN = /^[a-z][a-z0-9_.-]{1,127}$/;
const MAX_PAYLOAD_BYTES = 256 * 1024;

const JOB_SELECT = [
  'id',
  'product_id',
  'queue_name',
  'job_type',
  'status',
  'payload',
  'idempotency_key',
  'scheduled_at',
  'created_at',
].join(',');

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function optionalUuid(value, fieldName) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new TypeError(`${fieldName} must be a valid UUID or null.`);
  }
  return value;
}

function validateJobInput(input) {
  if (!isPlainObject(input)) {
    throw new TypeError('Background job input must be a plain object.');
  }

  const productId = optionalUuid(input.productId, 'productId');
  const organizationId = optionalUuid(input.organizationId, 'organizationId');
  const createdByUserId = optionalUuid(input.createdByUserId, 'createdByUserId');

  const queueName = input.queueName === undefined ? 'default' : input.queueName;
  if (typeof queueName !== 'string' || !QUEUE_PATTERN.test(queueName)) {
    throw new TypeError('queueName has an invalid format.');
  }

  const jobType = input.jobType;
  if (typeof jobType !== 'string' || !JOB_TYPE_PATTERN.test(jobType)) {
    throw new TypeError('jobType has an invalid format.');
  }

  const idempotencyKey = input.idempotencyKey;
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length < 1 ||
    idempotencyKey.length > 200
  ) {
    throw new TypeError('idempotencyKey must contain 1 to 200 characters.');
  }

  const payload = input.payload === undefined ? {} : input.payload;
  if (!isPlainObject(payload)) {
    throw new TypeError('payload must be a JSON object.');
  }

  let serializedPayload;
  try {
    serializedPayload = JSON.stringify(payload);
  } catch {
    throw new TypeError('payload must be JSON serializable.');
  }

  if (Buffer.byteLength(serializedPayload, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new TypeError('payload exceeds the 256 KiB limit.');
  }

  const priority = input.priority === undefined ? 100 : input.priority;
  if (!Number.isInteger(priority) || priority < 0 || priority > 1000) {
    throw new TypeError('priority must be an integer from 0 to 1000.');
  }

  const maxAttempts = input.maxAttempts === undefined ? 5 : input.maxAttempts;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    throw new TypeError('maxAttempts must be an integer from 1 to 20.');
  }

  const scheduledAtInput = input.scheduledAt;
  const scheduledAt = scheduledAtInput === undefined
    ? new Date().toISOString()
    : new Date(scheduledAtInput).toISOString();

  return {
    productId,
    organizationId,
    createdByUserId,
    queueName,
    jobType,
    idempotencyKey,
    payload,
    priority,
    maxAttempts,
    scheduledAt,
  };
}

async function enqueueBackgroundJob(supabase, input) {
  if (!supabase || typeof supabase.from !== 'function') {
    throw new TypeError('A Supabase client is required.');
  }

  const job = validateJobInput(input);
  const row = {
    product_id: job.productId,
    organization_id: job.organizationId,
    created_by_user_id: job.createdByUserId,
    queue_name: job.queueName,
    job_type: job.jobType,
    idempotency_key: job.idempotencyKey,
    payload: job.payload,
    priority: job.priority,
    max_attempts: job.maxAttempts,
    scheduled_at: job.scheduledAt,
    available_at: job.scheduledAt,
  };

  const { data, error } = await supabase
    .from('ecosystem_background_jobs')
    .insert(row)
    .select(JOB_SELECT)
    .single();

  if (!error) return { job: data, created: true };
  if (error.code !== '23505') throw error;

  let existingQuery = supabase
    .from('ecosystem_background_jobs')
    .select(JOB_SELECT)
    .eq('queue_name', job.queueName)
    .eq('idempotency_key', job.idempotencyKey);

  existingQuery = job.productId
    ? existingQuery.eq('product_id', job.productId)
    : existingQuery.is('product_id', null);

  const { data: existing, error: lookupError } = await existingQuery.maybeSingle();
  if (lookupError) throw lookupError;
  if (!existing) throw error;

  return { job: existing, created: false };
}

module.exports = {
  MAX_PAYLOAD_BYTES,
  enqueueBackgroundJob,
  validateJobInput,
};
