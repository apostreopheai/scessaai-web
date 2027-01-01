'use strict';

const net = require('node:net');

/**
 * Build a DNS lookup callback for a previously validated, pinned IPv4 address.
 *
 * Node's dns.lookup callback has two shapes:
 *   - options.all === true: callback(error, [{ address, family }])
 *   - otherwise:            callback(error, address, family)
 *
 * Recent Node releases may request the all-addresses form while connecting to
 * HTTPS endpoints. Returning the scalar form in that case makes Node read an
 * undefined address and fail with ERR_INVALID_IP_ADDRESS.
 */
function createPinnedIPv4Lookup(address) {
  if (net.isIP(address) !== 4) {
    throw new TypeError('A validated IPv4 address is required for DNS pinning.');
  }

  return (_hostname, options, callback) => {
    if (typeof callback !== 'function') {
      throw new TypeError('DNS lookup callback is required.');
    }

    if (options && options.all) {
      callback(null, [{ address, family: 4 }]);
      return;
    }

    callback(null, address, 4);
  };
}

module.exports = { createPinnedIPv4Lookup };
