/**
 * ApostreopheAI / ScessaAI ecosystem worker
 *
 * Standalone process. It is deliberately NOT imported by the Express server.
 * Uses existing Phase 31 claim/complete RPCs; it does not modify database schema.
 */

'use strict';

const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const https = require('node:https');
const dns = require('node:dns').promises;
const net = require('node:net');

// Load local environment files when dotenv is installed.
let dotenv = null;
try {
  dotenv = require('dotenv');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

// Match backend/src/server.js: load backend/.env only.
if (dotenv) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const WEBHOOK_ENCRYPTION_VERSION = 'v1';
const WEBHOOK_ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const DEFAULT_LEASE_SECONDS = 60;
const DEFAULT_POLL_INTERVAL_MS = 3000;
const DEFAULT_WEBHOOK_TIMEOUT_MS = 12000;
const MAX_RESPONSE_EXCERPT_BYTES = 2000;
const MAX_JOB_RESULT_BYTES = 256 * 1024;

const jobHandlers = new Map();
let warnedNoJobHandlers = false;
let warnedWebhookKeyMissing = false;

class WorkerError extends Error {
  constructor(message, code, retryable = false) {
    super(message);
    this.name = 'WorkerError';
    this.code = code;
    this.retryable = retryable;
  }
}

function positiveInt(value, fallback, max = 60000) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0
    ? Math.min(parsed, max)
    : fallback;
}

function safeErrorCode(value, fallback) {
  const code = String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '_')
    .slice(0, 120);

  return code || fallback;
}

function getWebhookEncryptionKey(version = WEBHOOK_ENCRYPTION_VERSION) {
  if (version !== 'v1') {
    throw new WorkerError(
      `Unsupported webhook encryption key version: ${version}`,
      'unsupported_encryption_key_version',
      false
    );
  }

  const envName = 'ECOSYSTEM_WEBHOOK_ENCRYPTION_KEY_V1';
  const value = process.env[envName];

  if (typeof value !== 'string' || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new WorkerError(
      `${envName} is not configured as a 64-character hexadecimal key.`,
      'webhook_encryption_key_not_configured',
      false
    );
  }

  return Buffer.from(value, 'hex');
}

/**
 * Ciphertext format stored in the BYTEA column:
 * UTF-8 bytes of "v1.<base64url iv>.<base64url tag>.<base64url ciphertext>"
 *
 * The key is intentionally separate from PLUGIN_CONNECTION_ENCRYPTION_KEY.
 */
function encryptWebhookSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16 || secret.length > 512) {
    throw new WorkerError(
      'Webhook signing secret must be a string between 16 and 512 characters.',
      'invalid_webhook_signing_secret',
      false
    );
  }

  const key = getWebhookEncryptionKey();
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    WEBHOOK_ENCRYPTION_ALGORITHM,
    key,
    iv
  );

  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(secret, 'utf8')),
    cipher.final(),
  ]);

  const encoded = [
    WEBHOOK_ENCRYPTION_VERSION,
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');

  const byteaBytes = Buffer.from(encoded, 'utf8');

  return {
    keyVersion: WEBHOOK_ENCRYPTION_VERSION,
    // PostgreSQL BYTEA canonical hexadecimal representation.
    ciphertext: `\\x${byteaBytes.toString('hex')}`,
  };
}

function decodePostgresBytea(value) {
  if (Buffer.isBuffer(value)) {
    return value;
  }

  if (value instanceof Uint8Array) {
    return Buffer.from(value);
  }

  if (typeof value !== 'string') {
    throw new WorkerError(
      'Webhook signing secret ciphertext has an invalid type.',
      'invalid_webhook_ciphertext',
      false
    );
  }

  // PostgREST normally serializes BYTEA using PostgreSQL's \xHEX form.
  if (/^\\x(?:[a-fA-F0-9]{2})+$/.test(value)) {
    return Buffer.from(value.slice(2), 'hex');
  }

  return Buffer.from(value, 'utf8');
}

function decryptWebhookSecret(ciphertextValue, keyVersion) {
  const ciphertextBytes = decodePostgresBytea(ciphertextValue);
  const encoded = ciphertextBytes.toString('utf8');
  const parts = encoded.split('.');

  if (
    keyVersion !== WEBHOOK_ENCRYPTION_VERSION ||
    parts.length !== 4 ||
    parts[0] !== WEBHOOK_ENCRYPTION_VERSION ||
    !/^[A-Za-z0-9_-]+$/.test(parts[1]) ||
    !/^[A-Za-z0-9_-]+$/.test(parts[2]) ||
    !/^[A-Za-z0-9_-]+$/.test(parts[3])
  ) {
    throw new WorkerError(
      'Webhook signing secret has an unsupported encrypted format.',
      'invalid_webhook_ciphertext',
      false
    );
  }

  try {
    const key = getWebhookEncryptionKey(keyVersion);
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');

    if (iv.length !== 12 || authTag.length !== 16 || encrypted.length < 1) {
      throw new Error('Invalid encrypted payload lengths.');
    }

    const decipher = crypto.createDecipheriv(
      WEBHOOK_ENCRYPTION_ALGORITHM,
      key,
      iv
    );

    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);

    const secret = plaintext.toString('utf8');

    if (!secret || secret.length > 512) {
      throw new Error('Invalid secret length.');
    }

    return secret;
  } catch (error) {
    if (error instanceof WorkerError) throw error;

    throw new WorkerError(
      'Could not decrypt the webhook signing secret. Check its key version and configured key.',
      'webhook_secret_decryption_failed',
      false
    );
  }
}

function createWebhookSignature(secret, timestamp, rawBody) {
  return crypto
    .createHmac('sha256', Buffer.from(secret, 'utf8'))
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');
}

function validateWebhookUrl(rawUrl) {
  let url;

  try {
    url = new URL(rawUrl);
  } catch {
    throw new WorkerError(
      'Webhook endpoint URL is invalid.',
      'invalid_webhook_url',
      false
    );
  }

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !url.hostname ||
    url.search ||
    url.hash
  ) {
    throw new WorkerError(
      'Webhook endpoints must use HTTPS on the standard port without credentials, query strings, or fragments.',
      'webhook_url_not_allowed',
      false
    );
  }

  return url;
}

function ipv4ToNumber(address) {
  if (net.isIP(address) !== 4) return null;

  const octets = address.split('.').map(Number);

  if (
    octets.length !== 4 ||
    octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }

  return (
    ((octets[0] << 24) >>> 0) +
    (octets[1] << 16) +
    (octets[2] << 8) +
    octets[3]
  ) >>> 0;
}

function ipv4InCidr(address, base, prefix) {
  const ipNumber = ipv4ToNumber(address);
  const baseNumber = ipv4ToNumber(base);

  if (ipNumber === null || baseNumber === null) return false;

  const mask = prefix === 0
    ? 0
    : (0xffffffff << (32 - prefix)) >>> 0;

  return (ipNumber & mask) === (baseNumber & mask);
}

const NON_PUBLIC_IPV4_RANGES = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function isPublicIPv4(address) {
  if (ipv4ToNumber(address) === null) return false;

  return !NON_PUBLIC_IPV4_RANGES.some(([base, prefix]) =>
    ipv4InCidr(address, base, prefix)
  );
}

/**
 * Resolves only IPv4 destinations, rejects every non-public A record, and
 * pins the HTTPS socket to a validated address to reduce DNS-rebinding risk.
 */
async function resolvePublicIPv4(hostname) {
  const ipVersion = net.isIP(hostname);

  if (ipVersion === 4) {
    if (!isPublicIPv4(hostname)) {
      throw new WorkerError(
        'Webhook destination resolves to a non-public IP address.',
        'webhook_destination_not_public',
        false
      );
    }

    return hostname;
  }

  if (ipVersion === 6) {
    throw new WorkerError(
      'IPv6 webhook destinations are not supported by this worker yet.',
      'webhook_ipv6_not_supported',
      false
    );
  }

  let records;

  try {
    records = await dns.lookup(hostname, {
      all: true,
      family: 4,
      verbatim: true,
    });
  } catch {
    throw new WorkerError(
      'Webhook destination DNS lookup failed.',
      'webhook_dns_lookup_failed',
      true
    );
  }

  if (!records.length) {
    throw new WorkerError(
      'Webhook destination has no IPv4 address.',
      'webhook_dns_no_ipv4',
      true
    );
  }

  if (records.some((record) => !isPublicIPv4(record.address))) {
    throw new WorkerError(
      'Webhook destination resolves to a non-public IP address.',
      'webhook_destination_not_public',
      false
    );
  }

  return records[0].address;
}

function requestPinnedHttps(url, pinnedIp, rawBody, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    const hostname = url.hostname.replace(/^\[|\]$/g, '');

    const request = https.request(
      {
        protocol: 'https:',
        hostname,
        port: 443,
        method: 'POST',
        path: `${url.pathname}${url.search}`,
        headers,
        servername: net.isIP(hostname) === 0 ? hostname : undefined,
        maxHeaderSize: 16 * 1024,
        lookup: (_host, options, callback) => {
          if (options && options.all) {
            callback(null, [{ address: pinnedIp, family: 4 }]);
          } else {
            callback(null, pinnedIp, 4);
          }
        },
      },
      (response) => {
        const chunks = [];
        let collected = 0;

        response.on('data', (chunk) => {
          if (collected >= MAX_RESPONSE_EXCERPT_BYTES) return;

          const remaining = MAX_RESPONSE_EXCERPT_BYTES - collected;
          const slice = chunk.subarray(0, remaining);

          chunks.push(slice);
          collected += slice.length;
        });

        response.on('error', reject);

        response.on('end', () => {
          resolve({
            statusCode: Number(response.statusCode || 0),
            headers: response.headers,
            excerpt: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    request.setTimeout(timeoutMs, () => {
      const error = new Error('Webhook request timed out.');
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    });

    request.on('error', reject);
    request.end(rawBody);
  });
}

function retryAfterSeconds(headers) {
  const value = headers && headers['retry-after'];

  if (!value) return null;

  const numeric = Number.parseInt(value, 10);

  if (Number.isInteger(numeric) && numeric > 0) {
    return Math.min(numeric, 86400);
  }

  const dateMs = Date.parse(value);

  if (Number.isFinite(dateMs)) {
    const seconds = Math.ceil((dateMs - Date.now()) / 1000);
    return seconds > 0 ? Math.min(seconds, 86400) : null;
  }

  return null;
}

async function rpc(supabase, functionName, parameters) {
  const { data, error } = await supabase.rpc(functionName, parameters);

  if (error) throw error;

  return data;
}

async function mapConcurrent(items, concurrency, task) {
  let cursor = 0;

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor++;
        await task(items[index]);
      }
    }
  );

  await Promise.all(workers);
}

function registerJobHandler(jobType, handler) {
  if (
    typeof jobType !== 'string' ||
    !/^[a-z][a-z0-9_.-]{1,127}$/.test(jobType) ||
    typeof handler !== 'function'
  ) {
    throw new TypeError(
      'registerJobHandler requires a valid job type and function.'
    );
  }

  if (jobHandlers.has(jobType)) {
    throw new Error(
      `A handler is already registered for job type "${jobType}".`
    );
  }

  jobHandlers.set(jobType, handler);
}

function loadConfiguredJobHandlers() {
  // The storage lifecycle handler is a dedicated built-in queue consumer.
  // It is registered without enabling unrelated/default job types.
  const { createStorageDeletionHandler } = require('./storage-job-handlers');
  registerJobHandler('storage.object.delete', createStorageDeletionHandler());

  const modulePath = process.env.ECOSYSTEM_JOB_HANDLERS_MODULE;
  if (!modulePath) return;

  const resolvedPath = path.isAbsolute(modulePath)
    ? modulePath
    : path.resolve(process.cwd(), modulePath);

  const exported = require(resolvedPath);
  const handlers = exported && exported.handlers
    ? exported.handlers
    : exported;

  if (!handlers || typeof handlers !== 'object' || Array.isArray(handlers)) {
    throw new Error(
      'The configured job-handler module must export an object of handlers.'
    );
  }

  for (const [jobType, handler] of Object.entries(handlers)) {
    registerJobHandler(jobType, handler);
  }
}

async function withJobTimeout(handler, job, timeoutMs, supabase) {
  const controller = new AbortController();
  let timeout;

  try {
    return await Promise.race([
      Promise.resolve().then(() => handler({
        supabase,
        id: job.job_id,
        productId: job.product_id,
        jobType: job.job_type,
        queueName: job.queue_name,
        payload: job.payload,
        attemptNumber: job.attempt_number,
        signal: controller.signal,
      })),

      new Promise((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();

          const error = new Error(
            'Background job exceeded its execution timeout.'
          );

          error.code = 'job_timeout';
          error.retryable = true;

          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function completeJob(supabase, job, outcome, result, error) {
  const { data, error: rpcError } = await supabase.rpc(
    'ecosystem_complete_background_job',
    {
      p_job_id: job.job_id,
      p_claim_token: job.claim_token,
      p_outcome: outcome,
      p_result: result,
      p_error_code: error
        ? safeErrorCode(error.code, 'job_execution_failed')
        : null,
      p_error_message: error
        ? String(error.message || 'Job execution failed').slice(0, 2000)
        : null,
      p_retry_after_seconds: null,
    }
  );

  if (rpcError) throw rpcError;

  if (data !== true) {
    process.stdout.write(
      `[worker] stale job claim ignored: ${job.job_id}\n`
    );
  }
}

async function processOneJob(supabase, job, timeoutMs) {
  const handler = jobHandlers.get(job.job_type);

  if (!handler) {
    const unsupported = new WorkerError(
      `No registered handler for job type "${job.job_type}".`,
      'unsupported_job_type',
      false
    );

    await completeJob(supabase, job, 'failed', null, unsupported);
    return;
  }

  try {
    const result = await withJobTimeout(handler, job, timeoutMs, supabase);

    const normalized =
      result === undefined || result === null ? {} : result;

    if (
      typeof normalized !== 'object' ||
      Array.isArray(normalized) ||
      Buffer.isBuffer(normalized)
    ) {
      throw new WorkerError(
        'Job handlers must return a JSON object.',
        'invalid_job_result',
        false
      );
    }

    const serialized = JSON.stringify(normalized);

    if (Buffer.byteLength(serialized, 'utf8') > MAX_JOB_RESULT_BYTES) {
      throw new WorkerError(
        'Job result exceeds the 256 KiB database limit.',
        'job_result_too_large',
        false
      );
    }

    await completeJob(supabase, job, 'succeeded', normalized, null);
  } catch (error) {
    const retryable = error.retryable !== false;

    await completeJob(
      supabase,
      job,
      retryable ? 'retry' : 'failed',
      null,
      error
    );
  }
}

async function processBackgroundJobs(supabase, workerId) {
  const hasStorageHandler = jobHandlers.has('storage.object.delete');
  const hasCustomHandlers = Array.from(jobHandlers.keys())
    .some((jobType) => jobType !== 'storage.object.delete');

  if (!hasStorageHandler && !hasCustomHandlers) {
    if (!warnedNoJobHandlers) {
      process.stdout.write(
        '[worker] background-job queue paused: no job handlers are registered.\n'
      );

      warnedNoJobHandlers = true;
    }

    return;
  }

  // Keep storage lifecycle work isolated from other product/background jobs.
  // The general queue is claimed only when a separate custom handler module
  // has been explicitly configured, preserving the previous pause behavior.
  const storageOnly =
    String(process.env.ECOSYSTEM_WORKER_STORAGE_ONLY).toLowerCase() === 'true';
  const queueNames = new Set();
  if (hasStorageHandler) queueNames.add('storage');
  if (hasCustomHandlers) {
    if (!storageOnly) {
      queueNames.add(process.env.ECOSYSTEM_JOB_QUEUE_NAME || 'default');
    }
  }

  const concurrency = positiveInt(
    process.env.ECOSYSTEM_JOB_CONCURRENCY,
    3,
    20
  );
  const timeoutMs = positiveInt(
    process.env.ECOSYSTEM_JOB_TIMEOUT_MS,
    15000,
    60000
  );

  for (const queueName of queueNames) {
    const jobs = await rpc(
      supabase,
      'ecosystem_claim_background_jobs',
      {
        p_worker_id: workerId,
        p_queue_name: queueName,
        p_batch_size: positiveInt(
          process.env.ECOSYSTEM_JOB_BATCH_SIZE,
          10,
          100
        ),
        p_lease_seconds: DEFAULT_LEASE_SECONDS,
      }
    );

    if (!Array.isArray(jobs) || jobs.length === 0) continue;

    await mapConcurrent(jobs, concurrency, async (job) => {
      try {
        await processOneJob(supabase, job, timeoutMs);
      } catch (error) {
        process.stderr.write(
          `[worker] job completion error ${job.job_id}: ${error.message}\n`
        );
      }
    });
  }
}

async function processEventOutbox(supabase, workerId) {
  const events = await rpc(
    supabase,
    'ecosystem_claim_event_outbox',
    {
      p_worker_id: workerId,
      p_batch_size: positiveInt(
        process.env.ECOSYSTEM_OUTBOX_BATCH_SIZE,
        20,
        100
      ),
      p_lease_seconds: DEFAULT_LEASE_SECONDS,
    }
  );

  if (!Array.isArray(events) || events.length === 0) return;

  await mapConcurrent(events, 5, async (event) => {
    try {
      const { data, error } = await supabase.rpc(
        'ecosystem_complete_event_outbox',
        {
          p_event_id: event.event_id,
          p_claim_token: event.claim_token,
          p_outcome: 'dispatched',
          p_error_code: null,
          p_error_message: null,
          p_retry_after_seconds: null,
        }
      );

      if (error) throw error;

      if (data === -1) {
        process.stdout.write(
          `[worker] stale outbox claim ignored: ${event.event_id}\n`
        );
      } else {
        process.stdout.write(
          `[worker] outbox dispatched ${event.event_id}; webhook deliveries created: ${Number(data) || 0}\n`
        );
      }
    } catch (error) {
      process.stderr.write(
        `[worker] outbox completion error ${event.event_id}: ${error.message}\n`
      );
    }
  });
}

async function processOneWebhookDelivery(supabase, delivery) {
  let outcome = 'retry';
  let httpStatus = null;
  let responseExcerpt = null;
  let errorCode = null;
  let errorMessage = null;
  let retrySeconds = null;

  try {
    const secret = decryptWebhookSecret(
      delivery.signing_secret_ciphertext,
      delivery.encryption_key_version
    );

    const url = validateWebhookUrl(delivery.endpoint_url);

    const pinnedIp = await resolvePublicIPv4(
      url.hostname.replace(/^\[|\]$/g, '')
    );

    const body = JSON.stringify({
      id: delivery.event_id,
      type: delivery.event_type,
      version: delivery.event_version,
      data: delivery.payload,
    });

    if (Buffer.byteLength(body, 'utf8') > 300 * 1024) {
      throw new WorkerError(
        'Webhook body exceeds the worker size limit.',
        'webhook_body_too_large',
        false
      );
    }

    const timestamp = String(Math.floor(Date.now() / 1000));

    const signature = createWebhookSignature(
      secret,
      timestamp,
      body
    );

    const response = await requestPinnedHttps(
      url,
      pinnedIp,
      body,
      {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body, 'utf8'),
        'User-Agent': 'ApostropheAI-Webhooks/1.0',
        'X-ApostropheAI-Delivery-Id': delivery.delivery_id,
        'X-ApostropheAI-Event': delivery.event_type,
        'X-ApostropheAI-Timestamp': timestamp,
        'X-ApostropheAI-Signature': `sha256=${signature}`,
      },
      positiveInt(
        process.env.ECOSYSTEM_WEBHOOK_TIMEOUT_MS,
        DEFAULT_WEBHOOK_TIMEOUT_MS,
        30000
      )
    );

    httpStatus = response.statusCode;
    responseExcerpt = response.excerpt;

    if (httpStatus >= 200 && httpStatus < 300) {
      outcome = 'delivered';
    } else if (
      httpStatus === 408 ||
      httpStatus === 425 ||
      httpStatus === 429 ||
      httpStatus >= 500
    ) {
      outcome = 'retry';
      errorCode = `upstream_http_${httpStatus}`;
      errorMessage =
        `Webhook endpoint returned HTTP ${httpStatus}.`;

      retrySeconds = retryAfterSeconds(response.headers);
    } else {
      outcome = 'failed';
      errorCode = `upstream_http_${httpStatus || 'unknown'}`;
      errorMessage =
        `Webhook endpoint returned non-retryable HTTP ${httpStatus}.`;
    }
  } catch (error) {
    outcome = error.retryable === false ? 'failed' : 'retry';
    errorCode = safeErrorCode(
      error.code,
      'webhook_delivery_failed'
    );

    errorMessage = String(
      error.message || 'Webhook delivery failed'
    ).slice(0, 2000);
  }

  const { data, error } = await supabase.rpc(
    'ecosystem_complete_webhook_delivery',
    {
      p_delivery_id: delivery.delivery_id,
      p_claim_token: delivery.claim_token,
      p_outcome: outcome,
      p_http_status: httpStatus,
      p_response_excerpt: responseExcerpt,
      p_error_code: errorCode,
      p_error_message: errorMessage,
      p_retry_after_seconds: retrySeconds,
    }
  );

  if (error) throw error;

  if (data !== true) {
    process.stdout.write(
      `[worker] stale webhook delivery claim ignored: ${delivery.delivery_id}\n`
    );
  } else {
    process.stdout.write(
      `[worker] webhook ${outcome}: ${delivery.delivery_id}` +
      (httpStatus ? ` (HTTP ${httpStatus})` : '') +
      '\n'
    );
  }
}

async function processWebhookDeliveries(supabase, workerId) {
  try {
    // Do not claim a delivery until its decryption key is configured.
    getWebhookEncryptionKey();
    warnedWebhookKeyMissing = false;
  } catch {
    if (!warnedWebhookKeyMissing) {
      process.stdout.write(
        '[worker] webhook delivery paused: configure ECOSYSTEM_WEBHOOK_ENCRYPTION_KEY_V1 before enabling endpoints.\n'
      );

      warnedWebhookKeyMissing = true;
    }

    return;
  }

  const deliveries = await rpc(
    supabase,
    'ecosystem_claim_webhook_deliveries',
    {
      p_worker_id: workerId,
      p_batch_size: positiveInt(
        process.env.ECOSYSTEM_WEBHOOK_BATCH_SIZE,
        20,
        100
      ),
      p_lease_seconds: DEFAULT_LEASE_SECONDS,
    }
  );

  if (!Array.isArray(deliveries) || deliveries.length === 0) return;

  const concurrency = positiveInt(
    process.env.ECOSYSTEM_WEBHOOK_CONCURRENCY,
    5,
    20
  );

  await mapConcurrent(deliveries, concurrency, async (delivery) => {
    try {
      await processOneWebhookDelivery(supabase, delivery);
    } catch (error) {
      // Failed completion will be recovered after the database lease expires.
      process.stderr.write(
        `[worker] webhook completion error ${delivery.delivery_id}: ${error.message}\n`
      );
    }
  });
}

async function runWorkerCycle(supabase, workerId) {
  await processBackgroundJobs(supabase, workerId);

  // A storage-only pass deliberately leaves the event outbox and webhook
  // delivery queues untouched. This is useful for isolated storage lifecycle
  // verification while unrelated ecosystem events are pending.
  if (
    String(process.env.ECOSYSTEM_WORKER_STORAGE_ONLY).toLowerCase() === 'true'
  ) {
    return;
  }

  await processEventOutbox(supabase, workerId);
  await processWebhookDeliveries(supabase, workerId);
}

function createSupabaseAdminClient() {
  const { createClient } = require('@supabase/supabase-js');

  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();

  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !/^https:\/\/.+/i.test(supabaseUrl)) {
    throw new Error(
      'SUPABASE_URL is missing or invalid.'
    );
  }

  if (!serviceKey) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY is required for the worker.'
    );
  }

  return createClient(supabaseUrl, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startWorker() {
  if (
    String(process.env.ECOSYSTEM_WORKER_ENABLED).toLowerCase() !== 'true'
  ) {
    throw new Error(
      'Worker is disabled. Set ECOSYSTEM_WORKER_ENABLED=true to start it explicitly.'
    );
  }

  loadConfiguredJobHandlers();

  const supabase = createSupabaseAdminClient();

  const workerId = (
    process.env.ECOSYSTEM_WORKER_ID ||
    `scessaai-worker-${os.hostname()}-${process.pid}`
  ).slice(0, 120);

  const pollIntervalMs = positiveInt(
    process.env.ECOSYSTEM_WORKER_POLL_INTERVAL_MS,
    DEFAULT_POLL_INTERVAL_MS,
    60000
  );

  let stopping = false;

  const stop = () => {
    stopping = true;
    process.stdout.write(
      '[worker] shutdown requested; finishing current cycle.\n'
    );
  };

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  process.stdout.write(`[worker] started as ${workerId}\n`);

  try {
    while (!stopping) {
      const cycleStartedAt = Date.now();

      try {
        await runWorkerCycle(supabase, workerId);
      } catch (error) {
        process.stderr.write(
          `[worker] cycle error: ${error.message}\n`
        );
      }

      if (
        String(process.env.ECOSYSTEM_WORKER_ONESHOT).toLowerCase() === 'true'
      ) {
        break;
      }

      const elapsed = Date.now() - cycleStartedAt;

      await delay(
        Math.max(250, pollIntervalMs - elapsed)
      );
    }
  } finally {
    process.stdout.write('[worker] stopped.\n');
  }
}

module.exports = {
  WorkerError,
  createWebhookSignature,
  decryptWebhookSecret,
  encryptWebhookSecret,
  isPublicIPv4,
  registerJobHandler,
  requestPinnedHttps,
  resolvePublicIPv4,
  runWorkerCycle,
  startWorker,
  validateWebhookUrl,
};

if (require.main === module) {
  startWorker().catch((error) => {
    process.stderr.write(
      `[worker] fatal startup error: ${error.message}\n`
    );

    process.exitCode = 1;
  });
}