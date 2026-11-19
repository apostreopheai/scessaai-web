
'use strict';

/**
 * ThinkClerk Universal Provider Registry
 *
 * File:
 * backend/src/plugins/provider-registry.js
 *
 * Responsibilities:
 * - Define reusable OAuth provider configurations.
 * - Share a provider between multiple marketplace plugin IDs.
 * - Build provider adapters for the connection routes.
 * - Verify provider accounts after OAuth authorization.
 * - Refresh supported OAuth tokens.
 * - Revoke provider tokens where an official endpoint is available.
 *
 * This file never stores OAuth tokens or client secrets.
 * Tokens are stored by plugin-connections.js.
 */

const DEFAULT_TIMEOUT_MS = 20000;

class ProviderError extends Error {
  constructor(message, code = 'PROVIDER_ERROR', statusCode = 502) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const PLUGIN_PROVIDER_CONFIG = Object.freeze({
  gmail: {
    providerId: 'google',
    scopes: [
      'openid',
      'email',
      'profile',
      'https://www.googleapis.com/auth/gmail.readonly',
    ],
    permissionSummary:
      'Read Gmail messages and account metadata. No sending, deleting or modifying messages.',
    permissionLevel: 'read_only',
  },

  'google-drive': {
    providerId: 'google',
    scopes: [
      'openid',
      'email',
      'profile',
      'https://www.googleapis.com/auth/drive.file',
    ],
    permissionSummary:
      'Access files created by the app or explicitly opened/shared with it.',
    permissionLevel: 'file_scoped',
  },

  'google-calendar': {
    providerId: 'google',
    scopes: [
      'openid',
      'email',
      'profile',
      'https://www.googleapis.com/auth/calendar.events.readonly',
    ],
    permissionSummary:
      'Read calendar events. No event creation or modification.',
    permissionLevel: 'read_only',
  },

  github: {
    providerId: 'github',
    scopes: [
      'read:user',
      'user:email',
    ],
    permissionSummary:
      'Read GitHub profile and email information only. Repository operations are not enabled by this adapter.',
    permissionLevel: 'profile_only',
  },

  slack: {
    providerId: 'slack',
    scopes: [
      'users:read',
    ],
    permissionSummary:
      'Read basic Slack user identity information only. Reading channels and messages is not enabled by this adapter.',
    permissionLevel: 'profile_only',
  },

  dropbox: {
    providerId: 'dropbox',
    scopes: [
      'account_info.read',
    ],
    permissionSummary:
      'Read Dropbox account information only. File browsing and file operations are not enabled by this adapter.',
    permissionLevel: 'account_info_only',
  },

  figma: {
    providerId: 'figma',
    scopes: [
      'current_user:read',
    ],
    permissionSummary:
      'Read the authenticated Figma user profile only. Design-file operations are not enabled by this adapter.',
    permissionLevel: 'profile_only',
  },
});

const PROVIDER_ENVIRONMENT = Object.freeze({
  google: {
    clientId: 'GOOGLE_CLIENT_ID',
    clientSecret: 'GOOGLE_CLIENT_SECRET',
  },

  github: {
    clientId: 'GITHUB_CLIENT_ID',
    clientSecret: 'GITHUB_CLIENT_SECRET',
  },

  slack: {
    clientId: 'SLACK_CLIENT_ID',
    clientSecret: 'SLACK_CLIENT_SECRET',
  },

  dropbox: {
    clientId: 'DROPBOX_APP_KEY',
    clientSecret: 'DROPBOX_APP_SECRET',
  },

  figma: {
    clientId: 'FIGMA_CLIENT_ID',
    clientSecret: 'FIGMA_CLIENT_SECRET',
  },
});

function getRequiredEnvironment(names, env = process.env) {
  const required = Array.isArray(names)
    ? names
    : [];

  return required.filter((name) => {
    return (
      typeof env[name] !== 'string' ||
      env[name].trim().length === 0
    );
  });
}

function getProviderEnvironment(providerId) {
  const config = PROVIDER_ENVIRONMENT[providerId];

  if (!config) {
    return [];
  }

  return [
    config.clientId,
    config.clientSecret,
  ];
}

function getClientCredentials(providerId, env = process.env) {
  const config = PROVIDER_ENVIRONMENT[providerId];

  if (!config) {
    throw new ProviderError(
      `Provider "${providerId}" is not registered.`,
      'PROVIDER_NOT_REGISTERED',
      404
    );
  }

  const missing = getRequiredEnvironment(
    [config.clientId, config.clientSecret],
    env
  );

  if (missing.length > 0) {
    throw new ProviderError(
      `OAuth credentials are not configured for ${providerId}. Missing: ${missing.join(', ')}`,
      'PROVIDER_NOT_CONFIGURED',
      503
    );
  }

  return {
    clientId: env[config.clientId].trim(),
    clientSecret: env[config.clientSecret].trim(),
  };
}

function encodeForm(data) {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(data || {})) {
    if (value === undefined || value === null) {
      continue;
    }

    params.set(key, String(value));
  }

  return params.toString();
}

async function fetchJson(url, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs)
    ? Math.min(
        120000,
        Math.max(1000, options.timeoutMs)
      )
    : DEFAULT_TIMEOUT_MS;

  const fetchImpl = options.fetchImpl || global.fetch;

  if (typeof fetchImpl !== 'function') {
    throw new ProviderError(
      'The Node.js fetch API is not available.',
      'FETCH_UNAVAILABLE',
      503
    );
  }

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  let response;

  try {
    response = await fetchImpl(url, {
      ...options,
      timeoutMs: undefined,
      fetchImpl: undefined,
      signal: options.signal || controller.signal,
    });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new ProviderError(
        'The provider request timed out.',
        'PROVIDER_TIMEOUT',
        504
      );
    }

    throw new ProviderError(
      'Could not reach the authentication provider.',
      'PROVIDER_NETWORK_ERROR',
      502
    );
  } finally {
    clearTimeout(timeout);
  }

  const text = await response.text();

  let data = {};

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new ProviderError(
        'The provider returned an invalid JSON response.',
        'PROVIDER_INVALID_RESPONSE',
        502
      );
    }
  }

  if (!response.ok) {
    const message =
      data.error_description ||
      data.error?.message ||
      data.error ||
      data.message ||
      `Provider request failed with HTTP ${response.status}.`;

    throw new ProviderError(
      String(message),
      'PROVIDER_REQUEST_FAILED',
      response.status >= 400 && response.status < 500
        ? 400
        : 502
    );
  }

  return data;
}

function bearerHeaders(accessToken, extra = {}) {
  if (
    typeof accessToken !== 'string' ||
    !accessToken.trim()
  ) {
    throw new ProviderError(
      'A valid provider access token is required.',
      'ACCESS_TOKEN_REQUIRED',
      401
    );
  }

  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    ...extra,
  };
}

function normalizeAccount(account = {}) {
  return {
    id: account.id ? String(account.id) : undefined,
    email: account.email || undefined,
    name: account.name || undefined,
    username: account.username || undefined,
    avatarUrl: account.avatarUrl || undefined,
  };
}

function createGoogleAdapter({
  pluginId,
  env,
  fetchImpl,
}) {
  const credentials = getClientCredentials('google', env);

  const pluginConfig = PLUGIN_PROVIDER_CONFIG[pluginId];

  if (!pluginConfig) {
    throw new ProviderError(
      `Google plugin "${pluginId}" is not configured.`,
      'PLUGIN_PROVIDER_NOT_CONFIGURED',
      404
    );
  }

  return {
    pluginId,
    providerId: 'google',
    authType: 'oauth2',

    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,

    authorizationUrl:
      'https://accounts.google.com/o/oauth2/v2/auth',

    tokenUrl:
      'https://oauth2.googleapis.com/token',

    refreshTokenUrl:
      'https://oauth2.googleapis.com/token',

    tokenAuthMethod: 'body',
    sendClientIdWithBasicAuth: false,
    includeRefreshGrantType: true,
    supportsPKCE: true,

    scopes: [...pluginConfig.scopes],
    permissionSummary: pluginConfig.permissionSummary,
    permissionLevel: pluginConfig.permissionLevel,

    extraAuthorizationParams: {
      access_type: 'offline',
      include_granted_scopes: 'true',
    },

    async getAccount({ accessToken }) {
      const headers = bearerHeaders(accessToken);

      const identity = await fetchJson(
        'https://openidconnect.googleapis.com/v1/userinfo',
        { headers, fetchImpl }
      );

      let providerAccount;

      if (pluginId === 'gmail') {
        providerAccount = await fetchJson(
          'https://gmail.googleapis.com/gmail/v1/users/me/profile',
          { headers, fetchImpl }
        );
      } else if (pluginId === 'google-drive') {
        providerAccount = await fetchJson(
          'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id,name,mimeType)',
          { headers, fetchImpl }
        );
      } else if (pluginId === 'google-calendar') {
        providerAccount = await fetchJson(
          'https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1&singleEvents=true',
          { headers, fetchImpl }
        );
      } else {
        throw new ProviderError(
          'Unsupported Google plugin.',
          'UNSUPPORTED_GOOGLE_PLUGIN',
          400
        );
      }

      return {
        ...normalizeAccount({
          id: identity.sub,
          email: identity.email,
          name: identity.name,
          avatarUrl: identity.picture,
        }),

        providerId: 'google',
        providerAccountId: identity.sub,
        verifiedEmail: identity.email_verified === true,
        pluginVerified: Boolean(providerAccount),
      };
    },

    async refreshTokens({ refreshToken }) {
      if (!refreshToken) {
        throw new ProviderError(
          'Google refresh token is unavailable. Reconnect the account.',
          'REFRESH_TOKEN_MISSING',
          401
        );
      }

      return fetchJson(
        'https://oauth2.googleapis.com/token',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: encodeForm({
            client_id: credentials.clientId,
            client_secret: credentials.clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
          }),
          fetchImpl,
        }
      );
    },

    async revoke({ tokens }) {
      const token =
        tokens?.access_token ||
        tokens?.accessToken ||
        tokens?.refresh_token;

      if (!token) return false;

      await fetchJson(
        'https://oauth2.googleapis.com/revoke',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: encodeForm({ token }),
          fetchImpl,
        }
      );

      return true;
    },
  };
}

function createGitHubAdapter({
  pluginId,
  env,
  fetchImpl,
}) {
  const credentials = getClientCredentials('github', env);

  const pluginConfig = PLUGIN_PROVIDER_CONFIG[pluginId];

  if (!pluginConfig) {
    throw new ProviderError(
      `GitHub plugin "${pluginId}" is not configured.`,
      'PLUGIN_PROVIDER_NOT_CONFIGURED',
      404
    );
  }

  return {
    pluginId,
    providerId: 'github',
    authType: 'oauth2',

    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,

    authorizationUrl:
      'https://github.com/login/oauth/authorize',

    tokenUrl:
      'https://github.com/login/oauth/access_token',

    refreshTokenUrl: null,

    tokenAuthMethod: 'body',
    supportsPKCE: true,

    scopes: [...pluginConfig.scopes],
    permissionSummary: pluginConfig.permissionSummary,
    permissionLevel: pluginConfig.permissionLevel,

    async getAccount({ accessToken }) {
      const headers = bearerHeaders(accessToken, {
        'X-GitHub-Api-Version': '2022-11-28',
      });

      const user = await fetchJson(
        'https://api.github.com/user',
        { headers, fetchImpl }
      );

      let email = user.email || undefined;

      if (!email) {
        try {
          const emails = await fetchJson(
            'https://api.github.com/user/emails',
            { headers, fetchImpl }
          );

          if (Array.isArray(emails)) {
            const primary = emails.find(
              (item) => item.primary && item.verified
            );

            email = primary?.email;
          }
        } catch {
          // Public profile connection can still succeed.
        }
      }

      return {
        ...normalizeAccount({
          id: user.id,
          email,
          name: user.name || user.login,
          username: user.login,
          avatarUrl: user.avatar_url,
        }),

        providerId: 'github',
        providerAccountId: String(user.id),
        profileUrl: user.html_url,
      };
    },

    async refreshTokens() {
      throw new ProviderError(
        'GitHub OAuth token refresh is not enabled for this adapter. Reconnect if the token expires.',
        'REFRESH_NOT_SUPPORTED',
        501
      );
    },

    async revoke({ tokens }) {
      const token =
        tokens?.access_token ||
        tokens?.accessToken;

      if (!token) return false;

      const endpoint =
        `https://api.github.com/applications/${encodeURIComponent(credentials.clientId)}/token`;

      await fetchJson(endpoint, {
        method: 'DELETE',
        headers: {
          Authorization:
            `Basic ${Buffer.from(
              `${credentials.clientId}:${credentials.clientSecret}`
            ).toString('base64')}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ access_token: token }),
        fetchImpl,
      });

      return true;
    },
  };
}

function createSlackAdapter({
  pluginId,
  env,
  fetchImpl,
}) {
  const credentials = getClientCredentials('slack', env);

  const pluginConfig = PLUGIN_PROVIDER_CONFIG[pluginId];

  if (!pluginConfig) {
    throw new ProviderError(
      `Slack plugin "${pluginId}" is not configured.`,
      'PLUGIN_PROVIDER_NOT_CONFIGURED',
      404
    );
  }

  return {
    pluginId,
    providerId: 'slack',
    authType: 'oauth2',

    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,

    authorizationUrl:
      'https://slack.com/oauth/v2/authorize',

    tokenUrl:
      'https://slack.com/api/oauth.v2.access',

    refreshTokenUrl:
      'https://slack.com/api/oauth.v2.access',

    tokenAuthMethod: 'body',
    supportsPKCE: false,

    scopes: [...pluginConfig.scopes],
    permissionSummary: pluginConfig.permissionSummary,
    permissionLevel: pluginConfig.permissionLevel,

    async getAccount({ accessToken }) {
      const result = await fetchJson(
        'https://slack.com/api/auth.test',
        {
          method: 'POST',
          headers: {
            ...bearerHeaders(accessToken),
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: '',
          fetchImpl,
        }
      );

      if (result.ok !== true) {
        throw new ProviderError(
          result.error || 'Slack authentication failed.',
          'SLACK_AUTH_FAILED',
          401
        );
      }

      return {
        ...normalizeAccount({
          id: result.user_id,
          name: result.user,
          username: result.user,
        }),

        providerId: 'slack',
        providerAccountId: result.user_id,
        teamId: result.team_id,
        teamName: result.team,
      };
    },

    async refreshTokens({ refreshToken }) {
      if (!refreshToken) {
        throw new ProviderError(
          'Slack refresh token is unavailable. Reconnect the account.',
          'REFRESH_TOKEN_MISSING',
          401
        );
      }

      return fetchJson(
        'https://slack.com/api/oauth.v2.access',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: encodeForm({
            client_id: credentials.clientId,
            client_secret: credentials.clientSecret,
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
          }),
          fetchImpl,
        }
      );
    },

    async revoke({ tokens }) {
      const token =
        tokens?.access_token ||
        tokens?.accessToken;

      if (!token) return false;

      const result = await fetchJson(
        'https://slack.com/api/auth.revoke',
        {
          method: 'POST',
          headers: {
            ...bearerHeaders(token),
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: '',
          fetchImpl,
        }
      );

      return result.ok === true;
    },
  };
}

function createDropboxAdapter({
  pluginId,
  env,
  fetchImpl,
}) {
  const credentials = getClientCredentials('dropbox', env);

  const pluginConfig = PLUGIN_PROVIDER_CONFIG[pluginId];

  if (!pluginConfig) {
    throw new ProviderError(
      `Dropbox plugin "${pluginId}" is not configured.`,
      'PLUGIN_PROVIDER_NOT_CONFIGURED',
      404
    );
  }

  return {
    pluginId,
    providerId: 'dropbox',
    authType: 'oauth2',

    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,

    authorizationUrl:
      'https://www.dropbox.com/oauth2/authorize',

    tokenUrl:
      'https://api.dropboxapi.com/oauth2/token',

    refreshTokenUrl:
      'https://api.dropboxapi.com/oauth2/token',

    tokenAuthMethod: 'body',
    supportsPKCE: true,

    scopes: [...pluginConfig.scopes],
    permissionSummary: pluginConfig.permissionSummary,
    permissionLevel: pluginConfig.permissionLevel,

    extraAuthorizationParams: {
      token_access_type: 'offline',
    },

    async getAccount({ accessToken }) {
      const account = await fetchJson(
        'https://api.dropboxapi.com/2/users/get_current_account',
        {
          method: 'POST',
          headers: {
            ...bearerHeaders(accessToken),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
          fetchImpl,
        }
      );

      return {
        ...normalizeAccount({
          id: account.account_id,
          email: account.email,
          name: account.name?.display_name,
          username: account.name?.abbreviated_name,
          avatarUrl: account.profile_photo_url,
        }),

        providerId: 'dropbox',
        providerAccountId: account.account_id,
        verifiedEmail: account.email_verified === true,
      };
    },

    async refreshTokens({ refreshToken }) {
      if (!refreshToken) {
        throw new ProviderError(
          'Dropbox refresh token is unavailable. Reconnect the account.',
          'REFRESH_TOKEN_MISSING',
          401
        );
      }

      return fetchJson(
        'https://api.dropboxapi.com/oauth2/token',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: encodeForm({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
            client_id: credentials.clientId,
            client_secret: credentials.clientSecret,
          }),
          fetchImpl,
        }
      );
    },

    async revoke({ tokens }) {
      const token =
        tokens?.access_token ||
        tokens?.accessToken;

      if (!token) return false;

      await fetchJson(
        'https://api.dropboxapi.com/2/auth/token/revoke',
        {
          method: 'POST',
          headers: bearerHeaders(token),
          fetchImpl,
        }
      );

      return true;
    },
  };
}

function createFigmaAdapter({
  pluginId,
  env,
  fetchImpl,
}) {
  const credentials = getClientCredentials('figma', env);

  const pluginConfig = PLUGIN_PROVIDER_CONFIG[pluginId];

  if (!pluginConfig) {
    throw new ProviderError(
      `Figma plugin "${pluginId}" is not configured.`,
      'PLUGIN_PROVIDER_NOT_CONFIGURED',
      404
    );
  }

  return {
    pluginId,
    providerId: 'figma',
    authType: 'oauth2',

    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,

    authorizationUrl:
      'https://www.figma.com/oauth',

    tokenUrl:
      'https://api.figma.com/v1/oauth/token',

    refreshTokenUrl:
      'https://api.figma.com/v1/oauth/token',

    tokenAuthMethod: 'basic',
    sendClientIdWithBasicAuth: false,
    includeRefreshGrantType: true,
    supportsPKCE: true,

    scopes: [...pluginConfig.scopes],
    permissionSummary: pluginConfig.permissionSummary,
    permissionLevel: pluginConfig.permissionLevel,

    async getAccount({ accessToken }) {
      const user = await fetchJson(
        'https://api.figma.com/v1/me',
        {
          headers: {
            'X-Figma-Token': accessToken,
            Accept: 'application/json',
          },
          fetchImpl,
        }
      );

      return {
        ...normalizeAccount({
          id: user.id,
          email: user.email,
          name: user.handle || user.name,
          username: user.handle,
          avatarUrl: user.img_url,
        }),

        providerId: 'figma',
        providerAccountId: String(user.id),
      };
    },

    async refreshTokens({ refreshToken }) {
      if (!refreshToken) {
        throw new ProviderError(
          'Figma refresh token is unavailable. Reconnect the account.',
          'REFRESH_TOKEN_MISSING',
          401
        );
      }

      const basicAuth = Buffer.from(
        `${credentials.clientId}:${credentials.clientSecret}`
      ).toString('base64');

      return fetchJson(
        'https://api.figma.com/v1/oauth/token',
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: encodeForm({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
          }),
          fetchImpl,
        }
      );
    },

    async revoke() {
      // This adapter currently has no configured remote Figma
      // revocation operation. Local credentials must still be deleted.
      return false;
    },
  };
}

const PROVIDER_FACTORIES = Object.freeze({
  google: createGoogleAdapter,
  github: createGitHubAdapter,
  slack: createSlackAdapter,
  dropbox: createDropboxAdapter,
  figma: createFigmaAdapter,
});

/**
 * Build one adapter for each configured marketplace plugin.
 *
 * Multiple plugins may use the same provider and OAuth app,
 * but each receives its own plugin-specific scopes and account check.
 */
function buildProviderAdapters(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || global.fetch;

  const adapters = new Map();

  for (const [pluginId, pluginConfig] of Object.entries(
    PLUGIN_PROVIDER_CONFIG
  )) {
    const factory =
      PROVIDER_FACTORIES[pluginConfig.providerId];

    if (typeof factory !== 'function') {
      continue;
    }

    const requiredEnvironment = getProviderEnvironment(
      pluginConfig.providerId
    );

    const missingEnvironment = getRequiredEnvironment(
      requiredEnvironment,
      env
    );

    let adapter;

    if (missingEnvironment.length > 0) {
      adapter = {
        pluginId,
        providerId: pluginConfig.providerId,
        authType: 'oauth2',
        configured: false,
        missingEnvironment,
        scopes: [...pluginConfig.scopes],
        permissionSummary: pluginConfig.permissionSummary,
        permissionLevel: pluginConfig.permissionLevel,
      };
    } else {
      try {
        adapter = {
          ...factory({
            pluginId,
            env,
            fetchImpl,
          }),
          configured: true,
          missingEnvironment: [],
        };
      } catch (error) {
        adapter = {
          pluginId,
          providerId: pluginConfig.providerId,
          authType: 'oauth2',
          configured: false,
          missingEnvironment,
          configurationError:
            error instanceof Error
              ? error.message
              : 'Provider configuration failed.',
          scopes: [...pluginConfig.scopes],
          permissionSummary: pluginConfig.permissionSummary,
          permissionLevel: pluginConfig.permissionLevel,
        };
      }
    }

    adapters.set(pluginId, Object.freeze(adapter));
  }

  return adapters;
}

const providerAdapters = buildProviderAdapters();

module.exports = {
  ProviderError,

  PLUGIN_PROVIDER_CONFIG,
  PROVIDER_ENVIRONMENT,
  PROVIDER_FACTORIES,

  providerAdapters,
  buildProviderAdapters,

  getRequiredEnvironment,
  getProviderEnvironment,
  getClientCredentials,

  fetchJson,
};
