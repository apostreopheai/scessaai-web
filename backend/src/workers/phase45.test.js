'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const handlers = require('./job-handlers');
const { isPublicIPv4 } = require('../routes/webhook-endpoints');

const routeSource = fs.readFileSync(
  path.resolve(__dirname, '../routes/webhook-endpoints.js'),
  'utf8'
);
const serverSource = fs.readFileSync(
  path.resolve(__dirname, '../server.js'),
  'utf8'
);
const workerSource = fs.readFileSync(
  path.resolve(__dirname, 'ecosystem-worker.js'),
  'utf8'
);
const smokeSource = fs.readFileSync(
  path.resolve(__dirname, 'phase45-smoke.js'),
  'utf8'
);
const storageRouteSource = fs.readFileSync(
  path.resolve(__dirname, '../routes/storage.js'),
  'utf8'
);
const storageContractSource = fs.readFileSync(
  path.resolve(__dirname, '../lib/storage-contract.js'),
  'utf8'
);
const storageWorkerSource = fs.readFileSync(
  path.resolve(__dirname, 'storage-job-handlers.js'),
  'utf8'
);

const EXPECTED_EVENTS = [
  'scessaai.settings.saved',
  'scessaai.account.product_profile.created',
  'scessaai.account.product_profile.updated',
  'ecosystem.account.profile.created',
  'ecosystem.account.profile.updated',
  'scessaai.report.created',
  'scessaai.parent_invitation.created',
  'scessaai.parent_invitation.updated',
  'scessaai.chat.message.created',
];

test('webhook event allowlist matches the Phase 45 producer contract', () => {
  for (const eventName of EXPECTED_EVENTS) {
    assert.ok(routeSource.includes(`"${eventName}"`), `missing ${eventName}`);
  }
});

test('webhook router uses self-service permission and scopes endpoint queries to the owner', () => {
  assert.match(routeSource, /requireProductPermission\("webhooks\.manage_self"\)/);
  assert.match(routeSource, /\.eq\("owner_type", "user"\)/);
  assert.match(routeSource, /\.eq\("user_id", userId\)/);
  assert.match(routeSource, /\.eq\("product_id", productId\)/);
  assert.doesNotMatch(routeSource, /requireProductPermission\("webhooks\.manage"\)/);
});

test('server mounts webhook routes before 404 and smoke selects its isolated health handler', async () => {
  const mountPosition = serverSource.indexOf('createWebhookEndpointsRouter({');
  const notFoundPosition = serverSource.indexOf('// 404 handler');

  assert.notEqual(mountPosition, -1);
  assert.notEqual(notFoundPosition, -1);
  assert.ok(mountPosition < notFoundPosition);
  assert.ok(workerSource.includes("registerJobHandler('storage.object.delete'"));
  assert.ok(workerSource.includes("queueNames.add('storage')"));
  assert.ok(workerSource.includes('if (hasCustomHandlers)'));
  assert.ok(smokeSource.includes("path.resolve(__dirname, 'job-handlers.js')"));

  const result = await handlers['system.health_check']({
    payload: { check: 'worker_health' },
    signal: new AbortController().signal,
  });

  assert.equal(result.ok, true);
  assert.equal(result.check, 'worker_health');
  assert.equal(result.worker, 'ecosystem-worker');
  assert.equal(Number.isNaN(Date.parse(result.checked_at)), false);
});


test('webhook allowlist uses the exact product-profile event keys emitted by the database trigger', () => {
  assert.ok(routeSource.includes('"scessaai.account.product_profile.created"'));
  assert.ok(routeSource.includes('"scessaai.account.product_profile.updated"'));
  assert.doesNotMatch(routeSource, /"scessaai\.product_profile\.(created|updated)"/);
});

test('webhook endpoint IPv4 validation blocks special-use and non-routable ranges', () => {
  assert.equal(
    (routeSource.match(/function isPublicIPv4\(address\)/g) || []).length,
    1,
    'the route must contain one authoritative IPv4 validator'
  );

  for (const address of ['8.8.8.8', '1.1.1.1']) {
    assert.equal(isPublicIPv4(address), true, `${address} should be accepted`);
  }

  for (const address of [
    '0.1.2.3', '10.0.0.1', '100.64.0.1', '127.0.0.1',
    '169.254.169.254', '172.16.0.1', '192.0.0.1', '192.0.2.1',
    '192.88.99.1', '192.168.1.1', '198.18.0.1', '198.51.100.1',
    '203.0.113.1', '224.0.0.1', '240.0.0.1', 'not-an-ip',
  ]) {
    assert.equal(isPublicIPv4(address), false, `${address} should be rejected`);
  }
});


test('Phase 47.5 storage routes use registry RPCs and enqueue deletion instead of deleting inline', () => {
  assert.ok(serverSource.includes('createStorageRouter({'));
  assert.ok(storageRouteSource.includes("'ecosystem_register_storage_object'"));
  assert.ok(storageRouteSource.includes("'ecosystem_request_storage_object_deletion'"));
  assert.ok(storageRouteSource.includes("jobType: 'storage.object.delete'"));
  assert.ok(storageRouteSource.includes("queueName: 'storage'"));
  assert.doesNotMatch(storageRouteSource, /storage\.from\([^)]*\)\s*\.remove/);
  for (const product of ['air', 'wager', 'ginger', 'stitchlabs', 'apostrophe360']) {
    assert.match(storageContractSource, new RegExp(`${product}: Object\.freeze`));
  }
  assert.ok(storageWorkerSource.includes("'ecosystem_confirm_storage_object_deletion'"));
  assert.ok(storageWorkerSource.includes('.remove([registry.object_name])'));
});


test('CORS allows credentials only for configured frontend origins', () => {
  assert.match(serverSource, /cors\(\{[\s\S]*?credentials:\s*true/);
  assert.ok(serverSource.includes('"http://localhost:3000"'));
  assert.ok(serverSource.includes('"https://scessa.vercel.app"'));
  assert.ok(serverSource.includes('process.env.FRONTEND_ORIGIN'));
  assert.doesNotMatch(serverSource, /origin:\s*["']\*["']/);
});
