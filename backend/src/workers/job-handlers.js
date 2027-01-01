'use strict';

/**
 * Explicitly configured built-in handler for operational smoke checks.
 * The storage deletion handler is registered by ecosystem-worker.js on its
 * dedicated queue and is intentionally not part of the general queue module.
 */
async function healthCheck({ payload, signal } = {}) {
  if (signal?.aborted) {
    const error = new Error('Health-check job was cancelled.');
    error.code = 'job_cancelled';
    error.retryable = false;
    throw error;
  }

  if (!payload || payload.check !== 'worker_health') {
    const error = new Error('Unsupported system health-check payload.');
    error.code = 'invalid_health_check_payload';
    error.retryable = false;
    throw error;
  }

  return {
    ok: true,
    check: 'worker_health',
    worker: 'ecosystem-worker',
    checked_at: new Date().toISOString(),
  };
}

module.exports = {
  'system.health_check': healthCheck,
};
