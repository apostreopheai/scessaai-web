'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_PAYLOAD_BYTES,
  validateJobInput,
} = require('./job-queue');

const PRODUCT_ID = '2d7327c4-9cf5-4757-9e2b-7c0b63c4bec5';

function validInput(overrides = {}) {
  return {
    productId: PRODUCT_ID,
    queueName: 'default',
    jobType: 'system.health_check',
    idempotencyKey: 'health-check-test-001',
    payload: { check: 'worker_health' },
    ...overrides,
  };
}

test('job queue validation applies safe defaults and preserves valid fields', () => {
  const normalized = validateJobInput(validInput());

  assert.equal(normalized.queueName, 'default');
  assert.equal(normalized.jobType, 'system.health_check');
  assert.equal(normalized.priority, 100);
  assert.equal(normalized.maxAttempts, 5);
  assert.equal(normalized.productId, PRODUCT_ID);
  assert.equal(normalized.payload.check, 'worker_health');
  assert.equal(Number.isNaN(Date.parse(normalized.scheduledAt)), false);
});

test('job queue validation rejects malformed queue, job, and idempotency names', () => {
  assert.throws(() => validateJobInput(validInput({ queueName: 'Bad Queue' })), /queueName/);
  assert.throws(() => validateJobInput(validInput({ jobType: 'System.Health' })), /jobType/);
  assert.throws(() => validateJobInput(validInput({ idempotencyKey: '' })), /idempotencyKey/);
  assert.throws(() => validateJobInput(validInput({ productId: 'not-a-uuid' })), /productId/);
});

test('job queue validation enforces the database 256 KiB JSON payload limit', () => {
  const oversized = { blob: 'x'.repeat(MAX_PAYLOAD_BYTES) };
  assert.throws(() => validateJobInput(validInput({ payload: oversized })), /256 KiB/);
});

test('job queue validation enforces priority, attempt, and schedule constraints', () => {
  assert.throws(() => validateJobInput(validInput({ priority: 1001 })), /priority/);
  assert.throws(() => validateJobInput(validInput({ maxAttempts: 0 })), /maxAttempts/);
  assert.throws(() => validateJobInput(validInput({ maxAttempts: 21 })), /maxAttempts/);
  assert.throws(() => validateJobInput(validInput({ scheduledAt: 'not-a-date' })), /Invalid time value/);
});
