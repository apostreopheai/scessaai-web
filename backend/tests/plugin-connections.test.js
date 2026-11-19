
'use strict';

const {
  test,
  before,
  after,
} = require('node:test');

const assert = require('node:assert/strict');

const {
  getPluginAuthDefinition,
  listPluginAuthCatalog,
  listPluginCategories,
  getPluginAuthSummary,
} = require('../src/plugins/plugin-auth-catalog');

const {
  buildProviderAdapters,
  getRequiredEnvironment,
  getProviderEnvironment,
} = require('../src/plugins/provider-registry');

const {
  encryptJson,
  decryptJson,
  PluginConnectionError,
} = require('../src/routes/plugin-connections');

const REQUIRED_ENV = {
  GOOGLE_CLIENT_ID: 'test-google-client-id',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',

  GITHUB_CLIENT_ID: 'test-github-client-id',
  GITHUB_CLIENT_SECRET: 'test-github-client-secret',

  SLACK_CLIENT_ID: 'test-slack-client-id',
  SLACK_CLIENT_SECRET: 'test-slack-client-secret',

  DROPBOX_APP_KEY: 'test-dropbox-app-key',
  DROPBOX_APP_SECRET: 'test-dropbox-app-secret',

  FIGMA_CLIENT_ID: 'test-figma-client-id',
  FIGMA_CLIENT_SECRET: 'test-figma-client-secret',
};

const PLUGIN_IDS = [
  'gmail',
  'google-drive',
  'google-calendar',
  'github',
  'slack',
  'dropbox',
  'figma',
];

let originalEncryptionKey;

before(() => {
  originalEncryptionKey =
    process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY;

  // Exactly 32 bytes = 64 hexadecimal characters.
  process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY =
    Buffer.alloc(32, 0x41).toString('hex');
});

after(() => {
  if (originalEncryptionKey === undefined) {
    delete process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY;
  } else {
    process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY =
      originalEncryptionKey;
  }
});

test('plugin authentication catalog is available', () => {
  const catalog = listPluginAuthCatalog();

  assert.ok(Array.isArray(catalog));
  assert.ok(catalog.length > 0);

  for (const plugin of catalog) {
    assert.equal(typeof plugin.pluginId, 'string');
    assert.equal(typeof plugin.category, 'string');
    assert.ok(Array.isArray(plugin.categories));
  }
});

test('marketplace categories are available', () => {
  const categories = listPluginCategories();

  assert.ok(Array.isArray(categories));
  assert.ok(categories.length > 0);

  for (const category of categories) {
    assert.equal(typeof category.id, 'string');
    assert.equal(typeof category.name, 'string');
    assert.ok(Array.isArray(category.pluginIds));
  }
});

test('Google plugins share the Google provider', () => {
  for (const pluginId of [
    'gmail',
    'google-drive',
    'google-calendar',
  ]) {
    const definition =
      getPluginAuthDefinition(pluginId);

    assert.ok(definition);
    assert.equal(definition.providerId, 'google');
    assert.equal(definition.authType, 'oauth2');
    assert.equal(definition.adapterImplemented, true);
  }
});

test('all seven existing integrations are registered', () => {
  for (const pluginId of PLUGIN_IDS) {
    const definition =
      getPluginAuthDefinition(pluginId);

    assert.ok(
      definition,
      `Missing catalog entry: ${pluginId}`
    );

    assert.equal(
      definition.adapterImplemented,
      true,
      `${pluginId} adapter should be implemented`
    );
  }
});

test('currently known marketplace plugins without adapters are not falsely connectable', () => {
  for (const pluginId of [
    'notion',
    'outlook-email',
    'microsoft-teams',
    'canva',
    'shopify',
    'hubspot',
    'skyscanner',
  ]) {
    const definition =
      getPluginAuthDefinition(pluginId);

    if (!definition) {
      continue;
    }

    assert.equal(
      definition.adapterImplemented,
      false
    );

    assert.equal(
      definition.connectable,
      false
    );
  }
});

test('provider environment names are registered', () => {
  assert.deepEqual(
    getProviderEnvironment('google'),
    [
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
    ]
  );

  assert.deepEqual(
    getProviderEnvironment('github'),
    [
      'GITHUB_CLIENT_ID',
      'GITHUB_CLIENT_SECRET',
    ]
  );

  assert.deepEqual(
    getProviderEnvironment('slack'),
    [
      'SLACK_CLIENT_ID',
      'SLACK_CLIENT_SECRET',
    ]
  );

  assert.deepEqual(
    getProviderEnvironment('dropbox'),
    [
      'DROPBOX_APP_KEY',
      'DROPBOX_APP_SECRET',
    ]
  );

  assert.deepEqual(
    getProviderEnvironment('figma'),
    [
      'FIGMA_CLIENT_ID',
      'FIGMA_CLIENT_SECRET',
    ]
  );
});

test('environment validation identifies missing provider credentials', () => {
  const missing = getRequiredEnvironment(
    [
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
    ],
    {}
  );

  assert.deepEqual(missing, [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ]);
});

test('provider adapters remain unavailable without OAuth app credentials', () => {
  const adapters = buildProviderAdapters({
    env: {},
  });

  assert.ok(adapters instanceof Map);

  for (const pluginId of PLUGIN_IDS) {
    const adapter = adapters.get(pluginId);

    assert.ok(adapter);
    assert.equal(adapter.configured, false);
    assert.ok(adapter.missingEnvironment.length > 0);
  }
});

test('all seven provider adapters build when test credentials are supplied', () => {
  const adapters = buildProviderAdapters({
    env: REQUIRED_ENV,
  });

  assert.ok(adapters instanceof Map);

  for (const pluginId of PLUGIN_IDS) {
    const adapter = adapters.get(pluginId);

    assert.ok(adapter);

    assert.equal(
      adapter.configured,
      true,
      `${pluginId} adapter should be configured in this test`
    );

    assert.equal(adapter.authType, 'oauth2');
    assert.ok(adapter.authorizationUrl);
    assert.ok(adapter.tokenUrl);
    assert.ok(Array.isArray(adapter.scopes));
    assert.ok(adapter.scopes.length > 0);
    assert.equal(typeof adapter.getAccount, 'function');
  }
});

test('Google adapters preserve separate plugin permission scopes', () => {
  const adapters = buildProviderAdapters({
    env: REQUIRED_ENV,
  });

  const gmail = adapters.get('gmail');
  const drive = adapters.get('google-drive');
  const calendar = adapters.get('google-calendar');

  assert.ok(
    gmail.scopes.includes(
      'https://www.googleapis.com/auth/gmail.readonly'
    )
  );

  assert.ok(
    drive.scopes.includes(
      'https://www.googleapis.com/auth/drive.file'
    )
  );

  assert.ok(
    calendar.scopes.includes(
      'https://www.googleapis.com/auth/calendar.events.readonly'
    )
  );

  assert.notDeepEqual(gmail.scopes, drive.scopes);
  assert.notDeepEqual(drive.scopes, calendar.scopes);
});

test('Figma token endpoint and refresh configuration are registered', () => {
  const adapters = buildProviderAdapters({
    env: REQUIRED_ENV,
  });

  const figma = adapters.get('figma');

  assert.equal(
    figma.tokenUrl,
    'https://api.figma.com/v1/oauth/token'
  );

  assert.equal(
    figma.refreshTokenUrl,
    'https://api.figma.com/v1/oauth/token'
  );

  assert.equal(
    figma.supportsPKCE,
    true
  );
});

test('credential encryption and decryption round trip works', () => {
  const original = {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'Bearer',
  };

  const encrypted = encryptJson(original);

  assert.equal(typeof encrypted, 'string');
  assert.notEqual(encrypted, JSON.stringify(original));

  const decrypted = decryptJson(encrypted);

  assert.deepEqual(decrypted, original);
});

test('encrypted credentials are not stored as plaintext', () => {
  const credentials = {
    access_token: 'private-access-token',
  };

  const encrypted = encryptJson(credentials);

  assert.equal(
    encrypted.includes('private-access-token'),
    false
  );
});

test('decryption rejects modified ciphertext', () => {
  const encrypted = encryptJson({
    access_token: 'example-token',
  });

  const parts = encrypted.split('.');

  assert.equal(parts.length, 4);

  parts[3] =
    Buffer.from('modified-data').toString('base64url');

  assert.throws(
    () => decryptJson(parts.join('.')),
    (error) => {
      return (
        error instanceof PluginConnectionError &&
        error.code === 'DECRYPTION_FAILED'
      );
    }
  );
});

test('encryption rejects an invalid encryption key', () => {
  const originalKey =
    process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY;

  try {
    process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY =
      'invalid-key';

    assert.throws(
      () => encryptJson({ test: true }),
      (error) => {
        return (
          error instanceof PluginConnectionError &&
          error.code === 'ENCRYPTION_NOT_CONFIGURED'
        );
      }
    );
  } finally {
    process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY =
      originalKey;
  }
});

test('authentication summary reports existing adapter coverage', () => {
  const summary = getPluginAuthSummary();

  assert.ok(summary.totalPlugins > 0);
  assert.ok(summary.totalCategories > 0);

  assert.equal(
    summary.implementedOAuthAdapters,
    7
  );

  assert.equal(
    summary.implementedPluginIds.length,
    7
  );
});
