
'use strict';

/**
 * ThinkClerk Universal Plugin Connections
 *
 * File:
 * backend/src/routes/plugin-connections.js
 *
 * Features:
 * - Start OAuth 2.0 authorization.
 * - Generate and verify single-use OAuth state.
 * - Generate PKCE verifier and challenge.
 * - Exchange authorization codes for tokens.
 * - Verify provider account identity.
 * - Encrypt OAuth credentials using AES-256-GCM.
 * - Store connection records in Firestore.
 * - Refresh supported OAuth tokens.
 * - Disconnect and remove stored credentials.
 * - Clean up connections when plugins are uninstalled.
 *
 * Required environment:
 * PLUGIN_CONNECTION_ENCRYPTION_KEY
 * BACKEND_PUBLIC_URL
 * FRONTEND_URL
 *
 * Encryption key must be 64 hexadecimal characters.
 */

const express = require('express');
const crypto = require('node:crypto');

const {
  listPluginAuthCatalog,
  getPluginAuthDefinition,
} = require('../plugins/plugin-auth-catalog');

const {
  providerAdapters: defaultProviderAdapters,
} = require('../plugins/provider-registry');

const STATE_COLLECTION = 'pluginOAuthStates';

const CONNECTION_SUBCOLLECTION = 'pluginConnections';
const INSTALLED_SUBCOLLECTION = 'installedPlugins';

const STATE_TTL_MS = 10 * 60 * 1000;
const TOKEN_REFRESH_BUFFER_MS = 2 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;

const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const ENCRYPTION_VERSION = 'v1';

class PluginConnectionError extends Error {
  constructor(
    message,
    code = 'PLUGIN_CONNECTION_ERROR',
    statusCode = 400
  ) {
    super(message);

    this.name = 'PluginConnectionError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Helpers                                   */
/* -------------------------------------------------------------------------- */

function normalizePluginId(value) {
  if (typeof value !== 'string') {
    throw new PluginConnectionError(
      'Invalid plugin ID.',
      'INVALID_PLUGIN_ID',
      400
    );
  }

  const pluginId = value.trim().toLowerCase();

  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(pluginId)) {
    throw new PluginConnectionError(
      'Invalid plugin ID.',
      'INVALID_PLUGIN_ID',
      400
    );
  }

  return pluginId;
}

function getEncryptionKey() {
  const value = process.env.PLUGIN_CONNECTION_ENCRYPTION_KEY;

  if (
    typeof value !== 'string' ||
    !/^[a-fA-F0-9]{64}$/.test(value)
  ) {
    throw new PluginConnectionError(
      'Plugin connection encryption is not configured. Set PLUGIN_CONNECTION_ENCRYPTION_KEY to a 64-character hexadecimal key.',
      'ENCRYPTION_NOT_CONFIGURED',
      503
    );
  }

  return Buffer.from(value, 'hex');
}

function encryptJson(value) {
  const key = getEncryptionKey();

  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    ENCRYPTION_ALGORITHM,
    key,
    iv
  );

  const plaintext = Buffer.from(
    JSON.stringify(value),
    'utf8'
  );

  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
  ]);

  const authenticationTag = cipher.getAuthTag();

  return [
    ENCRYPTION_VERSION,
    iv.toString('base64url'),
    authenticationTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

function decryptJson(encryptedValue) {
  if (typeof encryptedValue !== 'string') {
    throw new PluginConnectionError(
      'Encrypted plugin credentials are invalid.',
      'INVALID_ENCRYPTED_DATA',
      500
    );
  }

  const parts = encryptedValue.split('.');

  if (
    parts.length !== 4 ||
    parts[0] !== ENCRYPTION_VERSION
  ) {
    throw new PluginConnectionError(
      'Encrypted plugin credentials have an unsupported format.',
      'INVALID_ENCRYPTED_DATA',
      500
    );
  }

  const key = getEncryptionKey();

  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const authenticationTag = Buffer.from(
      parts[2],
      'base64url'
    );
    const ciphertext = Buffer.from(
      parts[3],
      'base64url'
    );

    if (
      iv.length !== 12 ||
      authenticationTag.length !== 16
    ) {
      throw new Error('Invalid encrypted data.');
    }

    const decipher = crypto.createDecipheriv(
      ENCRYPTION_ALGORITHM,
      key,
      iv
    );

    decipher.setAuthTag(authenticationTag);

    const plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);

    return JSON.parse(
      plaintext.toString('utf8')
    );
  } catch {
    throw new PluginConnectionError(
      'Could not decrypt stored plugin credentials. Check the encryption key.',
      'DECRYPTION_FAILED',
      500
    );
  }
}

function hashState(state) {
  return crypto
    .createHash('sha256')
    .update(state)
    .digest('hex');
}

function createPkcePair() {
  const verifier = crypto
    .randomBytes(32)
    .toString('base64url');

  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');

  return {
    verifier,
    challenge,
  };
}

function getUidFromRequest(req) {
  return (
    req.user?.uid ||
    req.auth?.uid ||
    req.firebaseUser?.uid ||
    null
  );
}

function getAdapter(providerAdapters, pluginId) {
  if (providerAdapters instanceof Map) {
    return providerAdapters.get(pluginId) || null;
  }

  return providerAdapters?.[pluginId] || null;
}

function normalizeBaseUrl(value, fallback) {
  const input =
    typeof value === 'string' && value.trim()
      ? value.trim()
      : fallback;

  return input.replace(/\/+$/, '');
}

function normalizeReturnPath(value) {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\')
  ) {
    return '/';
  }

  return value;
}

function getSafeAccount(account = {}) {
  const allowedFields = [
    'id',
    'email',
    'name',
    'username',
    'avatarUrl',
    'providerId',
    'providerAccountId',
    'verifiedEmail',
    'profileUrl',
    'teamId',
    'teamName',
  ];

  const safe = {};

  for (const field of allowedFields) {
    const value = account[field];

    if (
      typeof value === 'string' &&
      value.length <= 2000
    ) {
      safe[field] = value;
    } else if (typeof value === 'boolean') {
      safe[field] = value;
    }
  }

  return safe;
}

function parseGrantedScopes(tokenResponse, requestedScopes) {
  const value = tokenResponse?.scope;

  if (Array.isArray(value)) {
    return value.filter(
      (scope) => typeof scope === 'string'
    );
  }

  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[,\s]+/)
      .map((scope) => scope.trim())
      .filter(Boolean);
  }

  // Some providers omit the scope field when all requested
  // scopes are granted. Keep this fallback explicit.
  if (Array.isArray(requestedScopes)) {
    return [...requestedScopes];
  }

  return [];
}

function getExpiryDate(tokenResponse) {
  const seconds = Number(tokenResponse?.expires_in);

  if (
    !Number.isFinite(seconds) ||
    seconds <= 0
  ) {
    return null;
  }

  return new Date(Date.now() + seconds * 1000);
}

function toMillis(value) {
  if (!value) {
    return 0;
  }

  if (typeof value.toMillis === 'function') {
    return value.toMillis();
  }

  if (typeof value.toDate === 'function') {
    return value.toDate().getTime();
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? 0
    : date.getTime();
}

function getAuthorizationScopeString(adapter) {
  const scopes = Array.isArray(adapter.scopes)
    ? adapter.scopes
    : [];

  // Slack OAuth v2 uses comma-separated scope values.
  if (adapter.providerId === 'slack') {
    return scopes.join(',');
  }

  return scopes.join(' ');
}

function buildRedirectUri(backendPublicUrl, pluginId) {
  return (
    `${backendPublicUrl}` +
    `/api/plugins/connections/oauth/callback/` +
    encodeURIComponent(pluginId)
  );
}

function buildAuthorizationUrl({
  adapter,
  pluginId,
  state,
  redirectUri,
  pkce,
}) {
  const url = new URL(adapter.authorizationUrl);

  url.searchParams.set(
    'client_id',
    adapter.clientId
  );

  url.searchParams.set(
    'redirect_uri',
    redirectUri
  );

  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);

  const scopes = getAuthorizationScopeString(adapter);

  if (scopes) {
    url.searchParams.set('scope', scopes);
  }

  if (adapter.supportsPKCE && pkce) {
    url.searchParams.set(
      'code_challenge',
      pkce.challenge
    );

    url.searchParams.set(
      'code_challenge_method',
      'S256'
    );
  }

  for (const [key, value] of Object.entries(
    adapter.extraAuthorizationParams || {}
  )) {
    if (
      value !== undefined &&
      value !== null
    ) {
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
}

function buildFrontendReturnUrl({
  frontendUrl,
  returnPath,
  pluginId,
  result,
  errorCode,
}) {
  const base = normalizeBaseUrl(
    frontendUrl,
    'http://localhost:3000'
  );

  const path = normalizeReturnPath(returnPath);

  const url = new URL(path, `${base}/`);

  if (pluginId) {
    url.searchParams.set('plugin', pluginId);
  }

  url.searchParams.set('connection', result);

  if (errorCode) {
    url.searchParams.set(
      'connection_error',
      errorCode
    );
  }

  return url.toString();
}

/* -------------------------------------------------------------------------- */
/*                              Database helpers                              */
/* -------------------------------------------------------------------------- */

async function getUserReferences(getDatabase, uid, pluginId) {
  const db = await getDatabase();

  if (!db) {
    throw new PluginConnectionError(
      'Database is unavailable.',
      'DATABASE_UNAVAILABLE',
      503
    );
  }

  const userRef = db.collection('users').doc(uid);

  return {
    db,

    userRef,

    installedRef: userRef
      .collection(INSTALLED_SUBCOLLECTION)
      .doc(pluginId),

    connectionRef: userRef
      .collection(CONNECTION_SUBCOLLECTION)
      .doc(pluginId),
  };
}

async function ensurePluginInstalled(
  getDatabase,
  uid,
  pluginId
) {
  const references = await getUserReferences(
    getDatabase,
    uid,
    pluginId
  );

  const snapshot = await references.installedRef.get();

  if (
    !snapshot.exists ||
    snapshot.data()?.installed === false
  ) {
    throw new PluginConnectionError(
      'Install this plugin before connecting your account.',
      'PLUGIN_NOT_INSTALLED',
      409
    );
  }

  return references;
}

async function consumeOAuthState({
  getDatabase,
  state,
}) {
  const db = await getDatabase();

  if (!db) {
    throw new PluginConnectionError(
      'Database is unavailable.',
      'DATABASE_UNAVAILABLE',
      503
    );
  }

  const stateId = hashState(state);

  const stateRef = db
    .collection(STATE_COLLECTION)
    .doc(stateId);

  let stateData = null;

  if (typeof db.runTransaction === 'function') {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(stateRef);

      if (!snapshot.exists) {
        return;
      }

      stateData = snapshot.data();

      // State is consumed inside the transaction so it cannot
      // be replayed through concurrent callback requests.
      transaction.delete(stateRef);
    });
  } else {
    const snapshot = await stateRef.get();

    if (snapshot.exists) {
      stateData = snapshot.data();

      await stateRef.delete();
    }
  }

  if (!stateData) {
    throw new PluginConnectionError(
      'OAuth state is invalid, expired or already used.',
      'INVALID_OAUTH_STATE',
      400
    );
  }

  if (toMillis(stateData.expiresAt) < Date.now()) {
    throw new PluginConnectionError(
      'OAuth authorization expired. Please try connecting again.',
      'OAUTH_STATE_EXPIRED',
      400
    );
  }

  return {
    ...stateData,

    codeVerifier: stateData.encryptedVerifier
      ? decryptJson(stateData.encryptedVerifier).verifier
      : null,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Token exchange                               */
/* -------------------------------------------------------------------------- */

async function exchangeAuthorizationCode({
  adapter,
  code,
  redirectUri,
  codeVerifier,
  fetchImpl = global.fetch,
}) {
  if (typeof fetchImpl !== 'function') {
    throw new PluginConnectionError(
      'The server does not support fetch requests.',
      'FETCH_UNAVAILABLE',
      503
    );
  }

  const body = new URLSearchParams();

  body.set('code', code);
  body.set('redirect_uri', redirectUri);

  if (adapter.providerId !== 'github') {
    body.set('grant_type', 'authorization_code');
  }

  if (adapter.supportsPKCE && codeVerifier) {
    body.set('code_verifier', codeVerifier);
  }

  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };

  if (adapter.tokenAuthMethod === 'basic') {
    const encoded = Buffer.from(
      `${adapter.clientId}:${adapter.clientSecret}`
    ).toString('base64');

    headers.Authorization = `Basic ${encoded}`;

    if (adapter.sendClientIdWithBasicAuth === true) {
      body.set('client_id', adapter.clientId);
    }
  } else {
    body.set('client_id', adapter.clientId);
    body.set('client_secret', adapter.clientSecret);
  }

  const controller = new AbortController();

  const timer = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  let response;

  try {
    response = await fetchImpl(adapter.tokenUrl, {
      method: 'POST',
      headers,
      body: body.toString(),
      signal: controller.signal,
    });
  } catch (error) {
    throw new PluginConnectionError(
      error?.name === 'AbortError'
        ? 'The provider token request timed out.'
        : 'Could not contact the OAuth provider.',
      'TOKEN_EXCHANGE_NETWORK_ERROR',
      502
    );
  } finally {
    clearTimeout(timer);
  }

  const responseText = await response.text();

  let tokenData;

  try {
    tokenData = responseText
      ? JSON.parse(responseText)
      : {};
  } catch {
    throw new PluginConnectionError(
      'The OAuth provider returned an invalid token response.',
      'INVALID_TOKEN_RESPONSE',
      502
    );
  }

  if (
    !response.ok ||
    tokenData.error ||
    tokenData.ok === false
  ) {
    throw new PluginConnectionError(
      'The OAuth provider rejected the authorization code.',
      'TOKEN_EXCHANGE_FAILED',
      401
    );
  }

  if (
    typeof tokenData.access_token !== 'string' ||
    !tokenData.access_token
  ) {
    throw new PluginConnectionError(
      'The provider did not return an access token.',
      'ACCESS_TOKEN_MISSING',
      502
    );
  }

  return tokenData;
}

/* -------------------------------------------------------------------------- */
/*                             OAuth callback                                */
/* -------------------------------------------------------------------------- */

async function handleOAuthCallback({
  req,
  res,
  getDatabase,
  providerAdapters,
  backendPublicUrl,
  frontendUrl,
  returnPath,
  fetchImpl,
}) {
  const pluginId = normalizePluginId(
    req.params.pluginId
  );

  const state = req.query.state;

  const providerError = req.query.error;

  const providerCode = req.query.code;

  let stateData = null;

  try {
    if (
      typeof state !== 'string' ||
      state.length < 20 ||
      state.length > 500
    ) {
      throw new PluginConnectionError(
        'OAuth state is missing or invalid.',
        'INVALID_OAUTH_STATE',
        400
      );
    }

    stateData = await consumeOAuthState({
      getDatabase,
      state,
    });

    if (stateData.pluginId !== pluginId) {
      throw new PluginConnectionError(
        'OAuth callback does not match the requested plugin.',
        'PLUGIN_STATE_MISMATCH',
        400
      );
    }

    if (providerError) {
      throw new PluginConnectionError(
        'You cancelled or declined the provider authorization.',
        'PROVIDER_AUTHORIZATION_DECLINED',
        400
      );
    }

    if (
      typeof providerCode !== 'string' ||
      !providerCode
    ) {
      throw new PluginConnectionError(
        'The provider did not return an authorization code.',
        'AUTHORIZATION_CODE_MISSING',
        400
      );
    }

    const uid = stateData.uid;

    const pluginDefinition =
      getPluginAuthDefinition(pluginId);

    if (!pluginDefinition) {
      throw new PluginConnectionError(
        'Plugin is not registered.',
        'PLUGIN_NOT_FOUND',
        404
      );
    }

    const adapter = getAdapter(
      providerAdapters,
      pluginId
    );

    if (!adapter || adapter.configured !== true) {
      throw new PluginConnectionError(
        'This provider is not configured.',
        'PROVIDER_NOT_CONFIGURED',
        503
      );
    }

    const references = await ensurePluginInstalled(
      getDatabase,
      uid,
      pluginId
    );

    const expectedRedirectUri = buildRedirectUri(
      backendPublicUrl,
      pluginId
    );

    if (
      stateData.redirectUri !== expectedRedirectUri
    ) {
      throw new PluginConnectionError(
        'OAuth redirect URI verification failed.',
        'REDIRECT_URI_MISMATCH',
        400
      );
    }

    const tokenResponse =
      await exchangeAuthorizationCode({
        adapter,
        code: providerCode,
        redirectUri: expectedRedirectUri,
        codeVerifier: stateData.codeVerifier,
        fetchImpl,
      });

    const account = await adapter.getAccount({
      accessToken: tokenResponse.access_token,
    });

    if (!account) {
      throw new PluginConnectionError(
        'Provider account verification failed.',
        'ACCOUNT_VERIFICATION_FAILED',
        401
      );
    }

    const scopes = parseGrantedScopes(
      tokenResponse,
      adapter.scopes
    );

    const tokens = {
      access_token: tokenResponse.access_token,

      refresh_token:
        tokenResponse.refresh_token || null,

      token_type:
        tokenResponse.token_type || 'Bearer',

      expires_in:
        tokenResponse.expires_in || null,

      id_token:
        tokenResponse.id_token || null,
    };

    const encryptedTokens = encryptJson(tokens);

    const connectedAt = new Date();

    const connectionRecord = {
      pluginId,
      providerId: adapter.providerId,
      authType: 'oauth2',

      connected: true,

      account: getSafeAccount(account),

      scopes,

      permissionSummary:
        adapter.permissionSummary || null,

      permissionLevel:
        adapter.permissionLevel || null,

      tokensEncrypted: encryptedTokens,

      expiresAt: getExpiryDate(tokenResponse),

      connectedAt,
      updatedAt: connectedAt,
    };

    await references.connectionRef.set(
      connectionRecord,
      { merge: true }
    );

    await references.installedRef.set(
      {
        connected: true,
        connectionStatus: 'connected',
        connectedAt,
        updatedAt: connectedAt,
      },
      { merge: true }
    );

    const redirectUrl = buildFrontendReturnUrl({
      frontendUrl,
      returnPath,
      pluginId,
      result: 'connected',
    });

    return res.redirect(302, redirectUrl);
  } catch (error) {
    const errorCode =
      error instanceof PluginConnectionError
        ? error.code
        : 'OAUTH_CALLBACK_FAILED';

    const redirectUrl = buildFrontendReturnUrl({
      frontendUrl,
      returnPath,
      pluginId,
      result: 'error',
      errorCode,
    });

    return res.redirect(302, redirectUrl);
  }
}

/* -------------------------------------------------------------------------- */
/*                              Public status                                */
/* -------------------------------------------------------------------------- */

function buildPublicStatus({
  pluginId,
  installed,
  connection,
  adapter,
}) {
  const catalogDefinition =
    getPluginAuthDefinition(pluginId);

  const connected =
    Boolean(
      installed &&
      connection?.connected === true &&
      typeof connection?.tokensEncrypted === 'string'
    );

  const configured =
    Boolean(
      adapter &&
      adapter.configured === true
    );

  return {
    pluginId,

    available: Boolean(catalogDefinition),

    installed: Boolean(installed),

    connectable:
      Boolean(installed && configured),

    connected,

    connectionStatus: !catalogDefinition
      ? 'not_configured'
      : !installed
        ? 'not_installed'
        : !configured
          ? 'not_configured'
          : connected
            ? 'connected'
            : 'disconnected',

    providerId:
      adapter?.providerId ||
      catalogDefinition?.providerId ||
      null,

    authType:
      adapter?.authType ||
      catalogDefinition?.authType ||
      null,

    scopes:
      connection?.scopes ||
      adapter?.scopes ||
      [],

    permissionSummary:
      connection?.permissionSummary ||
      adapter?.permissionSummary ||
      null,

    permissionLevel:
      connection?.permissionLevel ||
      adapter?.permissionLevel ||
      null,

    account: connected
      ? getSafeAccount(connection.account || {})
      : null,

    connectedAt:
      connection?.connectedAt || null,

    updatedAt:
      connection?.updatedAt || null,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Router factory                               */
/* -------------------------------------------------------------------------- */

function createPluginConnectionsRouter({
  getDatabase,
  requireFirebaseUser,
  providerAdapters = defaultProviderAdapters,
  backendPublicUrl,
  frontendUrl,
  returnPath = '/',
  fetchImpl = global.fetch,
}) {
  if (typeof getDatabase !== 'function') {
    throw new TypeError(
      'getDatabase must be a function.'
    );
  }

  if (typeof requireFirebaseUser !== 'function') {
    throw new TypeError(
      'requireFirebaseUser must be a middleware function.'
    );
  }

  const router = express.Router();

  const resolvedBackendUrl = normalizeBaseUrl(
    backendPublicUrl || process.env.BACKEND_PUBLIC_URL,
    'http://localhost:4000'
  );

  const resolvedFrontendUrl = normalizeBaseUrl(
    frontendUrl || process.env.FRONTEND_URL,
    'http://localhost:3000'
  );

  const resolvedReturnPath = normalizeReturnPath(
    returnPath || process.env.PLUGIN_CONNECTION_RETURN_PATH
  );

  /* ---------------------------------------------------------------------- */
  /* OAuth callback: public, state-bound, one-time                          */
  /* ---------------------------------------------------------------------- */

  router.get(
    '/oauth/callback/:pluginId',
    async (req, res) => {
      await handleOAuthCallback({
        req,
        res,
        getDatabase,
        providerAdapters,
        backendPublicUrl: resolvedBackendUrl,
        frontendUrl: resolvedFrontendUrl,
        returnPath: resolvedReturnPath,
        fetchImpl,
      });
    }
  );

  /* ---------------------------------------------------------------------- */
  /* Registry                                                               */
  /* ---------------------------------------------------------------------- */

  router.get(
    '/registry',
    requireFirebaseUser,
    async (req, res) => {
      try {
        const uid = getUidFromRequest(req);

        if (!uid) {
          return res.status(401).json({
            success: false,
            code: 'AUTHENTICATION_REQUIRED',
            message: 'Authentication required.',
          });
        }

        const catalog = listPluginAuthCatalog();

        const plugins = catalog.map((definition) => {
          const adapter = getAdapter(
            providerAdapters,
            definition.pluginId
          );

          return {
            ...definition,

            providerConfigured:
              adapter?.configured === true,

            connectable:
              adapter?.configured === true,
          };
        });

        return res.json({
          success: true,
          plugins,
        });
      } catch (error) {
        return res.status(500).json({
          success: false,
          code: 'PLUGIN_REGISTRY_FAILED',
          message: 'Could not load the plugin registry.',
        });
      }
    }
  );

  /* ---------------------------------------------------------------------- */
  /* List installed plugin connection statuses                             */
  /* ---------------------------------------------------------------------- */

  router.get(
    '/',
    requireFirebaseUser,
    async (req, res) => {
      try {
        const uid = getUidFromRequest(req);

        if (!uid) {
          return res.status(401).json({
            success: false,
            message: 'Authentication required.',
          });
        }

        const db = await getDatabase();

        const userRef = db
          .collection('users')
          .doc(uid);

        const installedSnapshot = await userRef
          .collection(INSTALLED_SUBCOLLECTION)
          .get();

        const plugins = await Promise.all(
          installedSnapshot.docs.map(
            async (installedDocument) => {
              const pluginId = installedDocument.id;

              const connectionSnapshot = await userRef
                .collection(CONNECTION_SUBCOLLECTION)
                .doc(pluginId)
                .get();

              const adapter = getAdapter(
                providerAdapters,
                pluginId
              );

              return buildPublicStatus({
                pluginId,
                installed: installedDocument.exists,
                connection: connectionSnapshot.exists
                  ? connectionSnapshot.data()
                  : null,
                adapter,
              });
            }
          )
        );

        return res.json({
          success: true,
          plugins,
        });
      } catch (error) {
        return res.status(500).json({
          success: false,
          code: 'CONNECTION_LIST_FAILED',
          message: 'Could not load plugin connections.',
        });
      }
    }
  );

  /* ---------------------------------------------------------------------- */
  /* Get one plugin status                                                  */
  /* ---------------------------------------------------------------------- */

  router.get(
    '/:pluginId/status',
    requireFirebaseUser,
    async (req, res) => {
      try {
        const uid = getUidFromRequest(req);

        if (!uid) {
          return res.status(401).json({
            success: false,
            message: 'Authentication required.',
          });
        }

        const pluginId = normalizePluginId(
          req.params.pluginId
        );

        const definition =
          getPluginAuthDefinition(pluginId);

        if (!definition) {
          return res.status(404).json({
            success: false,
            code: 'PLUGIN_NOT_FOUND',
            message: 'Plugin not found.',
          });
        }

        const references = await getUserReferences(
          getDatabase,
          uid,
          pluginId
        );

        const [installedSnapshot, connectionSnapshot] =
          await Promise.all([
            references.installedRef.get(),
            references.connectionRef.get(),
          ]);

        const status = buildPublicStatus({
          pluginId,

          installed: installedSnapshot.exists,

          connection: connectionSnapshot.exists
            ? connectionSnapshot.data()
            : null,

          adapter: getAdapter(
            providerAdapters,
            pluginId
          ),
        });

        return res.json({
          success: true,
          ...status,
        });
      } catch (error) {
        return res.status(
          error.statusCode || 500
        ).json({
          success: false,
          code: error.code || 'CONNECTION_STATUS_FAILED',
          message:
            error.statusCode
              ? error.message
              : 'Could not load plugin connection status.',
        });
      }
    }
  );

  /* ---------------------------------------------------------------------- */
  /* Start OAuth connection                                                 */
  /* ---------------------------------------------------------------------- */

  router.post(
    '/:pluginId/connect',
    requireFirebaseUser,
    async (req, res) => {
      try {
        const uid = getUidFromRequest(req);

        if (!uid) {
          return res.status(401).json({
            success: false,
            message: 'Authentication required.',
          });
        }

        const pluginId = normalizePluginId(
          req.params.pluginId
        );

        const definition =
          getPluginAuthDefinition(pluginId);

        if (!definition) {
          return res.status(404).json({
            success: false,
            code: 'PLUGIN_NOT_FOUND',
            message: 'Plugin not found.',
          });
        }

        const references = await ensurePluginInstalled(
          getDatabase,
          uid,
          pluginId
        );

        const adapter = getAdapter(
          providerAdapters,
          pluginId
        );

        if (!adapter || adapter.configured !== true) {
          return res.status(409).json({
            success: false,
            code: 'PROVIDER_NOT_CONFIGURED',
            message:
              'This plugin OAuth provider is not configured yet.',
          });
        }

        if (adapter.authType !== 'oauth2') {
          return res.status(409).json({
            success: false,
            code: 'UNSUPPORTED_AUTH_TYPE',
            message:
              'This plugin does not use an available OAuth connection flow.',
          });
        }

        // Fail early before sending the user to the provider if
        // secure token storage has not been configured.
        getEncryptionKey();

        const state = crypto
          .randomBytes(32)
          .toString('base64url');

        const pkce = adapter.supportsPKCE
          ? createPkcePair()
          : null;

        const redirectUri = buildRedirectUri(
          resolvedBackendUrl,
          pluginId
        );

        const authorizationUrl =
          buildAuthorizationUrl({
            adapter,
            pluginId,
            state,
            redirectUri,
            pkce,
          });

        const stateRecord = {
          uid,
          pluginId,
          providerId: adapter.providerId,

          redirectUri,

          encryptedVerifier: pkce
            ? encryptJson({
                verifier: pkce.verifier,
              })
            : null,

          createdAt: new Date(),

          expiresAt: new Date(
            Date.now() + STATE_TTL_MS
          ),
        };

        const db = references.db;

        await db
          .collection(STATE_COLLECTION)
          .doc(hashState(state))
          .create(stateRecord);

        return res.json({
          success: true,
          pluginId,
          providerId: adapter.providerId,
          authType: 'oauth2',
          authorizationUrl,
          scopes: [...(adapter.scopes || [])],
          permissionSummary:
            adapter.permissionSummary || null,
          permissionLevel:
            adapter.permissionLevel || null,
          expiresIn: STATE_TTL_MS / 1000,
        });
      } catch (error) {
        return res.status(
          error.statusCode || 500
        ).json({
          success: false,
          code: error.code || 'CONNECTION_START_FAILED',
          message:
            error.statusCode
              ? error.message
              : 'Could not start plugin authorization.',
        });
      }
    }
  );

  /* ---------------------------------------------------------------------- */
  /* Disconnect provider and delete local credentials                       */
  /* ---------------------------------------------------------------------- */

  router.delete(
    '/:pluginId/disconnect',
    requireFirebaseUser,
    async (req, res) => {
      try {
        const uid = getUidFromRequest(req);

        if (!uid) {
          return res.status(401).json({
            success: false,
            message: 'Authentication required.',
          });
        }

        const pluginId = normalizePluginId(
          req.params.pluginId
        );

        const references = await getUserReferences(
          getDatabase,
          uid,
          pluginId
        );

        const snapshot =
          await references.connectionRef.get();

        let remoteRevoked = false;

        if (snapshot.exists) {
          const connection = snapshot.data();

          const adapter = getAdapter(
            providerAdapters,
            pluginId
          );

          if (
            adapter &&
            typeof adapter.revoke === 'function' &&
            connection.tokensEncrypted
          ) {
            try {
              const tokens = decryptJson(
                connection.tokensEncrypted
              );

              remoteRevoked = Boolean(
                await adapter.revoke({ tokens })
              );
            } catch {
              // Local deletion must still happen even if remote
              // revocation is unavailable or fails.
              remoteRevoked = false;
            }
          }

          await references.connectionRef.delete();
        }

        await references.installedRef.set(
          {
            connected: false,
            connectionStatus: 'disconnected',
            disconnectedAt: new Date(),
            updatedAt: new Date(),
          },
          { merge: true }
        );

        return res.json({
          success: true,
          pluginId,
          connected: false,
          remoteRevoked,
        });
      } catch (error) {
        return res.status(
          error.statusCode || 500
        ).json({
          success: false,
          code: error.code || 'DISCONNECT_FAILED',
          message:
            error.statusCode
              ? error.message
              : 'Could not disconnect this plugin.',
        });
      }
    }
  );

  /* ---------------------------------------------------------------------- */
  /* Future API-key connection endpoint                                     */
  /* ---------------------------------------------------------------------- */

  router.post(
    '/:pluginId/credentials',
    requireFirebaseUser,
    async (req, res) => {
      const uid = getUidFromRequest(req);

      if (!uid) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required.',
        });
      }

      return res.status(409).json({
        success: false,
        code: 'API_KEY_ADAPTER_NOT_CONFIGURED',
        message:
          'This plugin does not currently have a supported API-key adapter.',
      });
    }
  );

  return router;
}

/* -------------------------------------------------------------------------- */
/*                       Internal credential loader                          */
/* -------------------------------------------------------------------------- */

async function loadPluginCredentials({
  getDatabase,
  uid,
  pluginId,
  providerAdapters = defaultProviderAdapters,
  refreshBufferMs = TOKEN_REFRESH_BUFFER_MS,
}) {
  if (
    typeof getDatabase !== 'function' ||
    typeof uid !== 'string' ||
    !uid.trim()
  ) {
    throw new PluginConnectionError(
      'Authenticated user and database access are required.',
      'AUTHENTICATION_REQUIRED',
      401
    );
  }

  const normalizedPluginId = normalizePluginId(
    pluginId
  );

  const references = await getUserReferences(
    getDatabase,
    uid,
    normalizedPluginId
  );

  const [installedSnapshot, connectionSnapshot] =
    await Promise.all([
      references.installedRef.get(),
      references.connectionRef.get(),
    ]);

  if (
    !installedSnapshot.exists ||
    installedSnapshot.data()?.installed === false
  ) {
    throw new PluginConnectionError(
      'Plugin is not installed.',
      'PLUGIN_NOT_INSTALLED',
      409
    );
  }

  if (!connectionSnapshot.exists) {
    throw new PluginConnectionError(
      'This plugin is not connected.',
      'PLUGIN_NOT_CONNECTED',
      409
    );
  }

  const connection = connectionSnapshot.data();

  if (
    connection.connected !== true ||
    !connection.tokensEncrypted
  ) {
    throw new PluginConnectionError(
      'This plugin is not connected.',
      'PLUGIN_NOT_CONNECTED',
      409
    );
  }

  const adapter = getAdapter(
    providerAdapters,
    normalizedPluginId
  );

  if (!adapter || adapter.configured !== true) {
    throw new PluginConnectionError(
      'The provider adapter is not configured.',
      'PROVIDER_NOT_CONFIGURED',
      503
    );
  }

  let tokens = decryptJson(
    connection.tokensEncrypted
  );

  const expiresAt = toMillis(connection.expiresAt);

  const refreshBefore =
    Date.now() + Math.max(
      0,
      Number(refreshBufferMs) || 0
    );

  if (
    expiresAt > 0 &&
    expiresAt <= refreshBefore
  ) {
    if (
      !tokens.refresh_token ||
      typeof adapter.refreshTokens !== 'function'
    ) {
      throw new PluginConnectionError(
        'The provider token has expired. Reconnect this account.',
        'REAUTHENTICATION_REQUIRED',
        401
      );
    }

    const refreshed = await adapter.refreshTokens({
      refreshToken: tokens.refresh_token,
    });

    if (!refreshed?.access_token) {
      throw new PluginConnectionError(
        'The provider did not return a refreshed access token.',
        'TOKEN_REFRESH_FAILED',
        502
      );
    }

    tokens = {
      ...tokens,
      ...refreshed,

      // Providers may rotate refresh tokens. Preserve the previous
      // token only when the provider did not return a replacement.
      refresh_token:
        refreshed.refresh_token ||
        tokens.refresh_token,
    };

    const updatedAt = new Date();

    await references.connectionRef.set(
      {
        tokensEncrypted: encryptJson(tokens),
        expiresAt: getExpiryDate(refreshed),
        updatedAt,
      },
      { merge: true }
    );
  }

  return {
    pluginId: normalizedPluginId,
    providerId: connection.providerId,
    authType: connection.authType,

    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    tokenType: tokens.token_type || 'Bearer',

    scopes: Array.isArray(connection.scopes)
      ? [...connection.scopes]
      : [],

    account: getSafeAccount(connection.account || {}),

    permissionSummary:
      connection.permissionSummary || null,

    permissionLevel:
      connection.permissionLevel || null,
  };
}

/* -------------------------------------------------------------------------- */
/*                       Uninstall cleanup helper                            */
/* -------------------------------------------------------------------------- */

async function cleanupPluginConnectionOnUninstall({
  getDatabase,
  uid,
  pluginId,
  providerAdapters = defaultProviderAdapters,
}) {
  const normalizedPluginId = normalizePluginId(pluginId);

  const references = await getUserReferences(
    getDatabase,
    uid,
    normalizedPluginId
  );

  const snapshot =
    await references.connectionRef.get();

  let remoteRevoked = false;

  if (snapshot.exists) {
    const connection = snapshot.data();

    const adapter = getAdapter(
      providerAdapters,
      normalizedPluginId
    );

    if (
      adapter &&
      typeof adapter.revoke === 'function' &&
      connection.tokensEncrypted
    ) {
      try {
        const tokens = decryptJson(
          connection.tokensEncrypted
        );

        remoteRevoked = Boolean(
          await adapter.revoke({ tokens })
        );
      } catch {
        remoteRevoked = false;
      }
    }

    await references.connectionRef.delete();
  }

  await references.installedRef.set(
    {
      connected: false,
      connectionStatus: 'disconnected',
      updatedAt: new Date(),
    },
    { merge: true }
  );

  return {
    success: true,
    pluginId: normalizedPluginId,
    remoteRevoked,
  };
}

/* -------------------------------------------------------------------------- */
/*                                  Exports                                   */
/* -------------------------------------------------------------------------- */

module.exports = {
  PluginConnectionError,

  createPluginConnectionsRouter,

  loadPluginCredentials,

  cleanupPluginConnectionOnUninstall,

  encryptJson,
  decryptJson,
};
