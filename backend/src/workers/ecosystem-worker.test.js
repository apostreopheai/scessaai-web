'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.ECOSYSTEM_WEBHOOK_ENCRYPTION_KEY_V1 =
  crypto.randomBytes(32).toString('hex');

const {
  createWebhookSignature,
  decryptWebhookSecret,
  encryptWebhookSecret,
  isPublicIPv4,
  registerJobHandler,
  runWorkerCycle,
  validateWebhookUrl,
} = require('./ecosystem-worker');

test('webhook secret encrypt/decrypt uses versioned AES-GCM bytea payload', () => {
  const secret = 'test-webhook-signing-secret-123';
  const encrypted = encryptWebhookSecret(secret);

  assert.equal(encrypted.keyVersion, 'v1');
  assert.equal(typeof encrypted.ciphertext, 'string');
  assert.match(encrypted.ciphertext, /^\\x[0-9a-f]+$/i);
  assert.equal(
    decryptWebhookSecret(encrypted.ciphertext, encrypted.keyVersion),
    secret
  );
});

test('webhook secret decrypt accepts PostgreSQL BYTEA hex representation', () => {
  const secret = 'test-webhook-signing-secret-456';
  const encrypted = encryptWebhookSecret(secret);

  assert.match(encrypted.ciphertext, /^\\x[0-9a-f]+$/i);
  assert.equal(decryptWebhookSecret(encrypted.ciphertext, 'v1'), secret);
});

test('webhook signature is deterministic for the same timestamp and body', () => {
  const first = createWebhookSignature(
    'secret-value',
    '1700000000',
    '{"ok":true}'
  );

  const second = createWebhookSignature(
    'secret-value',
    '1700000000',
    '{"ok":true}'
  );

  assert.equal(first, second);
  assert.match(first, /^[a-f0-9]{64}$/);
});

test('webhook URL validation requires HTTPS and rejects embedded credentials', () => {
  assert.equal(
    validateWebhookUrl('https://example.com/hooks').protocol,
    'https:'
  );

  assert.throws(() => validateWebhookUrl('http://example.com/hooks'));

  assert.throws(() =>
    validateWebhookUrl('https://user:pass@example.com/hooks')
  );

  assert.throws(() =>
    validateWebhookUrl('https://example.com:8443/hooks')
  );

  assert.throws(() =>
    validateWebhookUrl('https://example.com/hooks?token=secret')
  );

  assert.throws(() =>
    validateWebhookUrl('https://example.com/hooks#fragment')
  );
});

test('IPv4 validation rejects private, loopback, link-local and reserved ranges', () => {
  assert.equal(isPublicIPv4('8.8.8.8'), true);
  assert.equal(isPublicIPv4('1.1.1.1'), true);
  assert.equal(isPublicIPv4('10.0.0.1'), false);
  assert.equal(isPublicIPv4('127.0.0.1'), false);
  assert.equal(isPublicIPv4('169.254.169.254'), false);
  assert.equal(isPublicIPv4('192.168.1.1'), false);
  assert.equal(isPublicIPv4('203.0.113.10'), false);
});

test('storage-only worker cycle claims only the storage queue and leaves outbox/webhooks untouched', async () => {
  const previousMode = process.env.ECOSYSTEM_WORKER_STORAGE_ONLY;
  process.env.ECOSYSTEM_WORKER_STORAGE_ONLY = 'true';

  const calls = [];
  const supabase = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: [], error: null };
    },
  };

  try {
    registerJobHandler('storage.object.delete', async () => ({ ok: true }));
    await runWorkerCycle(supabase, 'storage-only-test-worker');

    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, 'ecosystem_claim_background_jobs');
    assert.equal(calls[0].args.p_queue_name, 'storage');
  } finally {
    if (previousMode === undefined) {
      delete process.env.ECOSYSTEM_WORKER_STORAGE_ONLY;
    } else {
      process.env.ECOSYSTEM_WORKER_STORAGE_ONLY = previousMode;
    }
  }
});
