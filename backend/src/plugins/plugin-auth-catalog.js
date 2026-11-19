
'use strict';

/**
 * ThinkClerk Universal Plugin Authentication Catalog
 *
 * Central catalogue of marketplace plugin IDs, categories and
 * authentication implementation state.
 *
 * OAuth is marked implemented only where a provider adapter
 * already exists in provider-registry.js.
 *
 * This file does not perform authentication.
 * Never store credentials, tokens or client secrets here.
 */

const CATEGORY_GROUPS = Object.freeze([
  {
    id: 'productivity',
    name: 'Productivity',
    pluginIds: [
      'notion', 'granola', 'fireflies', 'plaud', 'otter-ai', 'todoist',
      'trello', 'asana', 'clickup', 'evernote', 'readwise', 'acumen',
      'remote-desktop-commander', 'mailopoly', 'superhuman-mail',
      'linkedin-headline', 'rhythm-ai', 'monday', 'atlassian-rovo',
    ],
  },
  {
    id: 'communication',
    name: 'Communication',
    pluginIds: [
      'gmail', 'outlook-email', 'outlook-calendar', 'google-calendar',
      'microsoft-teams', 'slack', 'zoom', 'hostinger-mail', 'sharepoint',
      'zendesk', 'intercom', 'freshdesk', 'superhuman-mail', 'fireflies',
      'otter-ai', 'plaud',
    ],
  },
  {
    id: 'files-and-storage',
    name: 'Files & Storage',
    pluginIds: [
      'google-drive', 'dropbox', 'sharepoint', 'evernote', 'readwise',
    ],
  },
  {
    id: 'development',
    name: 'Development',
    pluginIds: [
      'github', 'gitlab', 'bitbucket', 'linear', 'jira', 'postman',
      'datadog', 'supabase', 'vercel', 'neon-postgres', 'devpost',
      'context7', 'base44', 'firecrawl', 'render', 'parallel-search',
      'posthog', 'atlassian-rovo', 'codex-security',
      'remote-desktop-commander',
    ],
  },
  {
    id: 'design-and-creative',
    name: 'Design & Creative',
    pluginIds: [
      'canva', 'higgsfield', 'product-design', 'figma', 'magnific',
      'heygen', 'mobbin', 'runway', 'invideo', 'tldraw', 'magicpath',
      'superpowers', 'adobe', 'webflow', 'wix', 'wpvibe',
    ],
  },
  {
    id: 'business-and-crm',
    name: 'Business & CRM',
    pluginIds: [
      'shopify', 'zoho-crm', 'hubspot', 'apollo', 'zoominfo', 'attio',
      'metricool', 'klaviyo', 'stripe', 'wix', 'wpvibe',
      'linkedin-headline', 'indeed', 'linkedin', 'idealista', 'shopee',
      'etsy', 'steer-astro',
    ],
  },
  {
    id: 'data-and-analytics',
    name: 'Data & Analytics',
    pluginIds: [
      'data-analytics', 'mixpanel', 'bigquery', 'motherduck', 'coupler',
      'hex', 'mixpanel-headless', 'snowflake', 'databricks-genie',
      'clickhouse', 'posthog', 'datadog',
    ],
  },
  {
    id: 'research-and-education',
    name: 'Research & Education',
    pluginIds: [
      'exa', 'consensus', 'sider-scholar', 'elicit', 'scispace',
      'academic-writing-toolkit', 'scite', 'undermind',
      'nvidia-bionemo', 'tamarind-bio', 'boltz', 'inductive-bio',
      'biohub-esm', 'devpost', 'context7',
    ],
  },
  {
    id: 'security',
    name: 'Security',
    pluginIds: [
      'codex-security', 'malwarebytes', 'bitdefender', 'vanta',
      'skill-risk-check', 'ansvar-gateway', 'ajaxx-data-scrubber',
      'minimus',
    ],
  },
  {
    id: 'travel',
    name: 'Travel',
    pluginIds: [
      'skyscanner', 'trip-com', 'flight-network', 'edreams', 'wikiloc',
      'komoot', 'foreflight', 'trivago',
    ],
  },
  {
    id: 'media-and-entertainment',
    name: 'Media & Entertainment',
    pluginIds: [
      'podcast-app', 'chessy', 'shazam', 'flixor', 'smart-chess',
      'spotify', 'background-music', 'caveman-mode', 'rhythm-ai',
    ],
  },
  {
    id: 'government-and-public-data',
    name: 'Government & Public Data',
    pluginIds: [
      'data-gov-in', 'govinfo', 'api-data-gov',
    ],
  },
  {
    id: 'writing-and-translation',
    name: 'Writing & Translation',
    pluginIds: [
      'deepl', 'grammarly', 'google-cloud-translation',
    ],
  },
]);

/**
 * Provider adapters already implemented in the existing backend.
 *
 * These providers still require their OAuth application credentials
 * to be configured in the backend environment.
 */
const IMPLEMENTED_OAUTH_PLUGINS = Object.freeze({
  gmail: {
    providerId: 'google',
    authType: 'oauth2',
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    permissionLevel: 'read_only',
  },

  'google-drive': {
    providerId: 'google',
    authType: 'oauth2',
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    permissionLevel: 'file_scoped',
  },

  'google-calendar': {
    providerId: 'google',
    authType: 'oauth2',
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    permissionLevel: 'read_only',
  },

  github: {
    providerId: 'github',
    authType: 'oauth2',
    env: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    permissionLevel: 'profile_only',
  },

  slack: {
    providerId: 'slack',
    authType: 'oauth2',
    env: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'],
    permissionLevel: 'profile_only',
  },

  dropbox: {
    providerId: 'dropbox',
    authType: 'oauth2',
    env: ['DROPBOX_APP_KEY', 'DROPBOX_APP_SECRET'],
    permissionLevel: 'account_info_only',
  },

  figma: {
    providerId: 'figma',
    authType: 'oauth2',
    env: ['FIGMA_CLIENT_ID', 'FIGMA_CLIENT_SECRET'],
    permissionLevel: 'profile_only',
  },
});

function buildCatalog() {
  const byId = new Map();

  for (const category of CATEGORY_GROUPS) {
    for (const pluginId of category.pluginIds) {
      const existing = byId.get(pluginId);
      const auth = IMPLEMENTED_OAUTH_PLUGINS[pluginId];

      const oauthAppConfigured = Boolean(
        auth &&
        auth.env.every(
          (name) =>
            typeof process.env[name] === 'string' &&
            process.env[name].trim()
        )
      );

      if (existing) {
        // A plugin can belong to multiple marketplace categories.
        // Its first category remains its primary category.
        if (!existing.categories.includes(category.id)) {
          existing.categories.push(category.id);
        }

        continue;
      }

      byId.set(pluginId, {
        pluginId,
        category: category.id,
        categories: [category.id],

        authType: auth ? auth.authType : 'not_configured',
        providerId: auth ? auth.providerId : null,

        adapterImplemented: Boolean(auth),
        adapterStatus: auth
          ? 'implemented'
          : 'not_configured',

        oauthAppConfigured,
        connectable: Boolean(auth && oauthAppConfigured),

        requiredEnvironmentVariables: auth
          ? [...auth.env]
          : [],

        permissionLevel: auth
          ? auth.permissionLevel
          : null,
      });
    }
  }

  return byId;
}

const CATALOG_BY_ID = buildCatalog();

const PLUGIN_AUTH_CATALOG = Object.freeze(
  Array.from(CATALOG_BY_ID.values()).map((entry) =>
    Object.freeze({
      ...entry,

      categories: Object.freeze([
        ...entry.categories,
      ]),

      requiredEnvironmentVariables: Object.freeze([
        ...entry.requiredEnvironmentVariables,
      ]),
    })
  )
);

const CATALOG_INDEX = new Map(
  PLUGIN_AUTH_CATALOG.map((entry) => [
    entry.pluginId,
    entry,
  ])
);

/**
 * Get authentication configuration for one plugin.
 */
function getPluginAuthDefinition(pluginId) {
  if (typeof pluginId !== 'string') {
    return null;
  }

  return (
    CATALOG_INDEX.get(
      pluginId.trim().toLowerCase()
    ) || null
  );
}

/**
 * List all plugins or filter by category/connectability.
 */
function listPluginAuthCatalog(options = {}) {
  const {
    category,
    connectableOnly = false,
  } = options;

  let result = PLUGIN_AUTH_CATALOG;

  if (category) {
    const normalizedCategory = String(category)
      .trim()
      .toLowerCase();

    result = result.filter((entry) =>
      entry.categories.includes(normalizedCategory)
    );
  }

  if (connectableOnly) {
    result = result.filter(
      (entry) => entry.connectable
    );
  }

  return result.map((entry) => ({
    ...entry,

    categories: [...entry.categories],

    requiredEnvironmentVariables: [
      ...entry.requiredEnvironmentVariables,
    ],
  }));
}

/**
 * Get all marketplace categories.
 */
function listPluginCategories() {
  return CATEGORY_GROUPS.map((category) => ({
    id: category.id,
    name: category.name,
    pluginIds: [...category.pluginIds],
  }));
}

/**
 * Get plugins belonging to a category.
 */
function getPluginsByCategory(categoryId) {
  const normalizedCategory = String(categoryId || '')
    .trim()
    .toLowerCase();

  return listPluginAuthCatalog({
    category: normalizedCategory,
  });
}

/**
 * Check whether a real OAuth adapter exists for a plugin.
 */
function isPluginOAuthAdapterImplemented(pluginId) {
  const definition = getPluginAuthDefinition(pluginId);

  return Boolean(
    definition &&
    definition.adapterStatus === 'implemented'
  );
}

/**
 * Return implementation and configuration statistics.
 */
function getPluginAuthSummary() {
  const implemented = PLUGIN_AUTH_CATALOG.filter(
    (entry) => entry.adapterImplemented
  );

  const appConfigured = PLUGIN_AUTH_CATALOG.filter(
    (entry) => entry.oauthAppConfigured
  );

  const connectable = PLUGIN_AUTH_CATALOG.filter(
    (entry) => entry.connectable
  );

  const notImplemented = PLUGIN_AUTH_CATALOG.filter(
    (entry) => !entry.adapterImplemented
  );

  const awaitingAppCredentials = implemented.filter(
    (entry) => !entry.oauthAppConfigured
  );

  return {
    totalPlugins: PLUGIN_AUTH_CATALOG.length,

    totalCategories: CATEGORY_GROUPS.length,

    implementedOAuthAdapters: implemented.length,

    oauthAppsConfigured: appConfigured.length,

    currentlyConnectable: connectable.length,

    notImplemented: notImplemented.length,

    awaitingOAuthAppCredentials:
      awaitingAppCredentials.length,

    implementedPluginIds: implemented.map(
      (entry) => entry.pluginId
    ),

    currentlyConnectablePluginIds: connectable.map(
      (entry) => entry.pluginId
    ),

    notImplementedPluginIds: notImplemented.map(
      (entry) => entry.pluginId
    ),
  };
}

module.exports = {
  CATEGORY_GROUPS,
  IMPLEMENTED_OAUTH_PLUGINS,
  PLUGIN_AUTH_CATALOG,

  getPluginAuthDefinition,
  listPluginAuthCatalog,
  listPluginCategories,
  getPluginsByCategory,

  isPluginOAuthAdapterImplemented,
  getPluginAuthSummary,
};
