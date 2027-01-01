'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPinnedIPv4Lookup } = require('./pinned-dns-lookup');

test('pinned DNS lookup returns an address array when Node requests all results', () => {
  const lookup = createPinnedIPv4Lookup('8.8.8.8');
  let result;

  lookup('receiver.example', { all: true }, (...args) => {
    result = args;
  });

  assert.deepEqual(result, [null, [{ address: '8.8.8.8', family: 4 }]]);
});

test('pinned DNS lookup returns scalar address and family for the legacy callback form', () => {
  const lookup = createPinnedIPv4Lookup('1.1.1.1');
  let result;

  lookup('receiver.example', { all: false }, (...args) => {
    result = args;
  });

  assert.deepEqual(result, [null, '1.1.1.1', 4]);
});

test('pinned DNS lookup rejects undefined, IPv6 and malformed addresses', () => {
  for (const address of [undefined, '', '::1', 'not-an-ip']) {
    assert.throws(() => createPinnedIPv4Lookup(address), TypeError);
  }
});
