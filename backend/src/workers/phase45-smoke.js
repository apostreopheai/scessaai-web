'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

try {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

const PRODUCT_ID_DEFAULT = '2d7327c4-9cf5-4757-9e2b-7c0b63c4bec5';
const ACTIVE_JOB_STATUSES = ['queued', 'processing'];
const ACTIVE_OUTBOX_STATUSES = ['pending', 'processing'];
const ACTIVE_DELIVERY_STATUSES = ['queued', 'processing'];

function requiredEnv(primary, fallback) {
  const value = (process.env[primary] || (fallback && process.env[fallback]) || '').trim();
  if (!value) throw new Error(`${primary}${fallback ? ` or ${fallback}` : ''} is required.`);
  return value;
}

async function countActive(supabase, table, statuses) {
  const { count, error } = await supabase
    .from(table)
    .select('id', { count: 'exact', head: true })
    .in('status', statuses);

  if (error) throw error;
  return Number(count || 0);
}

async function waitForStatus(supabase, table, id, expectedStatus, timeoutMs = 30000) {
  const started = Date.now();
  let latest = null;

  while (Date.now() - started < timeoutMs) {
    const { data, error } = await supabase
      .from(table)
      .select('id,status,last_error_code,last_error_message')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    latest = data;
    if (latest?.status === expectedStatus) return latest;
    if (latest && ['dead_letter', 'failed', 'cancelled'].includes(latest.status)) {
      throw new Error(`${table} row ${id} finished as ${latest.status}: ${latest.last_error_code || 'no error code'}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(
    `Timed out waiting for ${table} row ${id} to reach ${expectedStatus}. Latest status: ${latest?.status || 'not found'}.`
  );
}

async function main() {
  const supabaseUrl = requiredEnv('SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL');
  if (!/^https:\/\/.+/i.test(supabaseUrl)) {
    throw new Error('SUPABASE_URL must be an HTTPS URL.');
  }
  const serviceKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY');
  const { createClient } = require('@supabase/supabase-js');
  const { enqueueBackgroundJob } = require('./job-queue');

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  const active = await Promise.all([
    countActive(supabase, 'ecosystem_background_jobs', ACTIVE_JOB_STATUSES),
    countActive(supabase, 'ecosystem_event_outbox', ACTIVE_OUTBOX_STATUSES),
    countActive(supabase, 'ecosystem_webhook_deliveries', ACTIVE_DELIVERY_STATUSES),
  ]);

  if (active.some((count) => count > 0)) {
    throw new Error(
      `Smoke test stopped to avoid claiming existing work. Active queue counts: jobs=${active[0]}, outbox=${active[1]}, webhook deliveries=${active[2]}. Run only while these queues are idle.`
    );
  }

  const runId = crypto.randomUUID();
  const productId = process.env.SCESSAAI_PRODUCT_ID || PRODUCT_ID_DEFAULT;
  const queueName = 'phase45-smoke';
  const idempotencyKey = `phase45-smoke:${runId}`;
  const aggregateId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  const { job, created } = await enqueueBackgroundJob(supabase, {
    productId,
    queueName,
    jobType: 'system.health_check',
    idempotencyKey,
    payload: { check: 'worker_health', smoke_run_id: runId },
    priority: 10,
    maxAttempts: 1,
  });

  if (!created) throw new Error('Smoke job idempotency key unexpectedly already existed.');

  const { data: event, error: eventError } = await supabase
    .from('ecosystem_event_outbox')
    .insert({
      product_id: productId,
      event_type: 'phase45.worker.smoke',
      aggregate_type: 'phase45.worker',
      aggregate_id: aggregateId,
      event_version: 1,
      idempotency_key: `phase45-smoke:${runId}`,
      payload: { check: 'outbox_dispatch', smoke_run_id: runId, created_at: createdAt },
      metadata: { source: 'phase45-smoke', non_sensitive: true },
    })
    .select('id,status')
    .single();

  if (eventError) throw eventError;

  process.stdout.write(`Created smoke job ${job.id} and outbox event ${event.id}.\n`);
  process.stdout.write('Starting the worker once. Ensure application traffic is quiet during this check.\n');

  const workerPath = path.resolve(__dirname, 'ecosystem-worker.js');
  const worker = spawnSync(process.execPath, [workerPath], {
    cwd: path.resolve(__dirname, '../..'),
    env: {
      ...process.env,
      ECOSYSTEM_WORKER_ENABLED: 'true',
      ECOSYSTEM_WORKER_ONESHOT: 'true',
      ECOSYSTEM_JOB_HANDLERS_MODULE: path.resolve(__dirname, 'job-handlers.js'),
      ECOSYSTEM_JOB_QUEUE_NAME: queueName,
      ECOSYSTEM_JOB_BATCH_SIZE: '1',
      ECOSYSTEM_OUTBOX_BATCH_SIZE: '1',
      ECOSYSTEM_WEBHOOK_BATCH_SIZE: '1',
    },
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 1024 * 1024,
  });

  if (worker.stdout) process.stdout.write(worker.stdout);
  if (worker.stderr) process.stderr.write(worker.stderr);
  if (worker.error) throw worker.error;
  if (worker.status !== 0) throw new Error(`Worker exited with code ${worker.status}.`);

  const [completedJob, dispatchedEvent] = await Promise.all([
    waitForStatus(supabase, 'ecosystem_background_jobs', job.id, 'succeeded'),
    waitForStatus(supabase, 'ecosystem_event_outbox', event.id, 'dispatched'),
  ]);

  process.stdout.write('\nPhase 45 worker smoke test passed.\n');
  process.stdout.write(`Job: ${completedJob.status} (${completedJob.id})\n`);
  process.stdout.write(`Outbox: ${dispatchedEvent.status} (${dispatchedEvent.id})\n`);
  process.stdout.write('The two non-sensitive smoke records are retained as audit records.\n');
}

main().catch((error) => {
  process.stderr.write(`[phase45-smoke] ${error.message}\n`);
  process.exitCode = 1;
});
