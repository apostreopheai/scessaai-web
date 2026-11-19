
"use strict";

const express = require("express");
const crypto = require("node:crypto");
const curatedPlugins = require("../data/plugin-seed.json");

const COLLECTION = "pluginCatalog";
const META_COLLECTION = "pluginCatalogMeta";
const SEED_VERSION = "2026-11-10-v4";

const REGISTRY_URL =
  process.env.MCP_REGISTRY_URL ||
  "https://registry.modelcontextprotocol.io";

const CATEGORIES = [
  "Productivity",
  "Creativity",
  "Developer Tools",
  "Business & Operations",
  "Data & Analytics",
  "Communication",
  "Education & Research",
  "Security",
  "Finance",
  "Healthcare",
  "Travel",
  "Entertainment",
  "Other",
];

const BLOCKED_TERMS = [
  "malware",
  "ransomware",
  "credential stealer",
  "keylogger",
  "spyware",
  "botnet",
  "exploit kit",
  "phishing kit",
];

let syncTimer = null;
let syncRunning = false;

// --------------------------------------------------
// General helpers
// --------------------------------------------------

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function safeHttpsUrl(value) {
  if (typeof value !== "string" || value.length > 2048) {
    return null;
  }

  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password
    ) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

function getHostname(value) {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function tokenize(value) {
  return Array.from(
    new Set(
      String(value || "")
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter((word) => word.length >= 2)
        .slice(0, 100)
    )
  );
}

function isAllowedDirectoryListing(value) {
  const text = String(value || "").toLowerCase();

  return !BLOCKED_TERMS.some((term) => text.includes(term));
}

function normalizeCategory(value) {
  const text = String(value || "")
    .toLowerCase()
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const direct = CATEGORIES.find(
    (category) => category.toLowerCase() === text
  );

  if (direct) return direct;

  if (/productivity|document|office|calendar|task|file/.test(text)) {
    return "Productivity";
  }

  if (/creativ|design|image|video|media|canvas/.test(text)) {
    return "Creativity";
  }

  if (/developer|development|engineering|database|code|git|software|devops/.test(text)) {
    return "Developer Tools";
  }

  if (/business|operation|crm|sales|marketing|commerce|customer/.test(text)) {
    return "Business & Operations";
  }

  if (/data|analytics|intelligence|warehouse|sql|query/.test(text)) {
    return "Data & Analytics";
  }

  if (/communication|messaging|email|chat|social|slack|discord/.test(text)) {
    return "Communication";
  }

  if (/education|research|academic|learning|science|paper|scholar/.test(text)) {
    return "Education & Research";
  }

  if (/security|compliance|risk|privacy|audit/.test(text)) {
    return "Security";
  }

  if (/finance|accounting|invoice|payment|banking|budget|tax/.test(text)) {
    return "Finance";
  }

  if (/health|medical|wellness|fitness/.test(text)) {
    return "Healthcare";
  }

  if (/travel|flight|hotel|maps|route|booking/.test(text)) {
    return "Travel";
  }

  if (/entertainment|music|podcast|game|movie/.test(text)) {
    return "Entertainment";
  }

  return "Other";
}

function createSearchTokens(plugin) {
  const words = tokenize([
    plugin.name,
    plugin.description,
    plugin.category,
    plugin.domain,
    plugin.publisherName,
    plugin.sourceId,
  ].filter(Boolean).join(" "));

  const tokens = new Set(words);

  for (const word of words) {
    for (
      let length = 2;
      length < Math.min(word.length, 10);
      length += 1
    ) {
      tokens.add(word.slice(0, length));
    }
  }

  return Array.from(tokens).slice(0, 700);
}

function stableId(source, sourceId) {
  const hash = crypto
    .createHash("sha256")
    .update(String(sourceId))
    .digest("hex")
    .slice(0, 40);

  return `${source}-${hash}`;
}

function normalizeCuratedPlugin(input) {
  const name = String(input.name || "").trim();
  const id = slugify(input.id || name);
  const domain = String(input.domain || "").toLowerCase();

  const homepageUrl = safeHttpsUrl(
    input.homepageUrl ||
    (domain ? `https://${domain}` : "")
  );

  const logoUrl = safeHttpsUrl(input.logoUrl);

  const plugin = {
    id,
    name,
    nameLower: name.toLowerCase(),

    description: String(
      input.description || "App integration listing."
    ).slice(0, 1200),

    category: normalizeCategory(input.category),

    logoUrl,
    logoSlug: slugify(input.logoSlug || "") || null,

    logoSource: logoUrl
      ? "publisher-provided"
      : input.logoSlug
        ? "simple-icons-brand-mark"
        : "website-favicon-fallback",

    domain: domain || getHostname(homepageUrl || ""),
    homepageUrl,

    sourceUrl: safeHttpsUrl(input.sourceUrl),
    source: "curated-app-catalog",
    sourceRegistry: "thinkclerk-curated",
    sourceId: id,

    publisherName: String(
      input.publisherName || domain || "App publisher"
    ).slice(0, 160),

    integrationType: "app",
    integrationStatus: "directory-only",

    permissions: Array.isArray(input.permissions)
      ? input.permissions.slice(0, 20)
      : [],

    updatedAt: new Date().toISOString(),
  };

  plugin.searchTokens = createSearchTokens(plugin);

  return plugin;
}

function safePublicPlugin(plugin) {
  return {
    id: plugin.id,
    name: plugin.name,
    description: plugin.description,
    category: plugin.category,

    logoUrl: plugin.logoUrl || null,
    logoSlug: plugin.logoSlug || null,
    logoSource: plugin.logoSource || null,

    domain: plugin.domain || "",
    homepageUrl: plugin.homepageUrl || null,
    sourceUrl: plugin.sourceUrl || null,

    source: plugin.source || "unknown",
    sourceRegistry: plugin.sourceRegistry || null,

    publisherName: plugin.publisherName || null,

    integrationType: plugin.integrationType || "app",
    integrationStatus: plugin.integrationStatus || "directory-only",

    endpointUrl: plugin.endpointUrl || null,
    transport: plugin.transport || null,

    permissions: Array.isArray(plugin.permissions)
      ? plugin.permissions
      : [],
  };
}

// --------------------------------------------------
// Curated catalogue
// --------------------------------------------------

async function writeBatches(db, entries, FieldValue) {
  const batchSize = 400;
  let written = 0;

  for (
    let index = 0;
    index < entries.length;
    index += batchSize
  ) {
    const batch = db.batch();
    const group = entries.slice(index, index + batchSize);

    for (const plugin of group) {
      const ref = db.collection(COLLECTION).doc(plugin.id);

      batch.set(ref, {
        ...plugin,
        updatedAt:
          FieldValue?.serverTimestamp
            ? FieldValue.serverTimestamp()
            : new Date().toISOString(),
      }, { merge: true });
    }

    await batch.commit();
    written += group.length;
  }

  return written;
}

async function seedCuratedCatalog(db, FieldValue) {
  const metaRef = db
    .collection(META_COLLECTION)
    .doc("curatedSeed");

  const metaSnapshot = await metaRef.get();

  if (
    metaSnapshot.exists &&
    metaSnapshot.data().version === SEED_VERSION
  ) {
    return {
      seeded: false,
      count: Number(metaSnapshot.data().count || 0),
    };
  }

  const source = Array.isArray(curatedPlugins)
    ? curatedPlugins
    : curatedPlugins.plugins || [];

  const normalized = source
    .map(normalizeCuratedPlugin)
    .filter((plugin) => plugin.id && plugin.name);

  const unique = new Map();

  for (const plugin of normalized) {
    unique.set(plugin.id, plugin);
  }

  const entries = Array.from(unique.values());

  await writeBatches(db, entries, FieldValue);

  await metaRef.set({
    version: SEED_VERSION,
    count: entries.length,
    completedAt: new Date().toISOString(),
    status: "ready",
  }, { merge: true });

  return {
    seeded: true,
    count: entries.length,
  };
}

// --------------------------------------------------
// MCP Registry mapping and import
// --------------------------------------------------

function mapMcpRecord(record) {
  const server = record?.server || record;

  if (
    !server ||
    typeof server.name !== "string" ||
    !server.name.trim()
  ) {
    return null;
  }

  const name = server.title ||
    server.name.split("/").pop().replace(/[._-]+/g, " ");

  const description = String(
    server.description ||
    "MCP server listed in the public Model Context Protocol Registry."
  ).slice(0, 1200);

  if (!isAllowedDirectoryListing(`${name} ${description}`)) {
    return null;
  }

  const repositoryUrl = safeHttpsUrl(
    server.repository?.url
  );

  const homepageUrl = safeHttpsUrl(server.websiteUrl);

  const remote = Array.isArray(server.remotes)
    ? server.remotes.find((item) => item && item.url)
    : null;

  const endpointUrl = safeHttpsUrl(remote?.url);

  const icons = Array.isArray(server.icons)
    ? server.icons
    : [];

  const preferredIcon =
    icons.find((icon) => icon?.theme === "light") ||
    icons[0];

  const logoUrl = safeHttpsUrl(preferredIcon?.src);

  const domain = getHostname(
    homepageUrl || repositoryUrl || endpointUrl || ""
  );

  const publisherName = server.name.includes("/")
    ? server.name.split("/")[0]
    : "MCP publisher";

  const plugin = {
    id: stableId("mcp", server.name),
    name: String(name).slice(0, 160),
    nameLower: String(name).toLowerCase(),
    description,

    category: normalizeCategory(
      `${server.name} ${server.description || ""}`
    ),

    logoUrl,
    logoSlug: null,

    logoSource: logoUrl
      ? "mcp-registry-publisher-icon"
      : domain
        ? "website-favicon-fallback"
        : "unavailable",

    domain,
    homepageUrl: homepageUrl || repositoryUrl,
    sourceUrl: repositoryUrl,

    source: "official-mcp-registry",
    sourceRegistry: "modelcontextprotocol",
    sourceId: server.name,

    publisherName,
    developerName: publisherName,

    integrationType: "mcp",
    integrationStatus: "directory-only",

    transport: remote?.type === "sse"
      ? "sse"
      : "streamable-http",

    endpointUrl,

    version: server.version || null,
    updatedAt: new Date().toISOString(),
  };

  plugin.searchTokens = createSearchTokens(plugin);

  return plugin;
}

async function syncMcpRegistry({
  db,
  FieldValue,
  maxPages = 8,
  pageSize = 100,
}) {
  const metaRef = db
    .collection(META_COLLECTION)
    .doc("mcpRegistry");

  const oldMeta = await metaRef.get();

  let cursor = oldMeta.exists
    ? oldMeta.data().cursor || ""
    : "";

  let imported = 0;
  let skipped = 0;
  let pages = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL("/v0.1/servers", REGISTRY_URL);

    url.searchParams.set("limit", String(pageSize));

    if (cursor) {
      url.searchParams.set("cursor", cursor);
    }

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(25000),
    });

    if (!response.ok) {
      throw new Error(
        `MCP Registry returned HTTP ${response.status}`
      );
    }

    const payload = await response.json();

    const records = Array.isArray(payload.servers)
      ? payload.servers
      : Array.isArray(payload.data)
        ? payload.data
        : [];

    const entries = [];

    for (const record of records) {
      const plugin = mapMcpRecord(record);

      if (plugin) {
        entries.push(plugin);
      } else {
        skipped += 1;
      }
    }

    imported += await writeBatches(
      db,
      entries,
      FieldValue
    );

    pages += 1;

    cursor =
      payload.metadata?.nextCursor ||
      payload.nextCursor ||
      payload.next_cursor ||
      "";

    await metaRef.set({
      status: "syncing",
      cursor,
      cursorPending: Boolean(cursor),
      lastPageAt: new Date().toISOString(),
      pagesInLastRun: pages,
      importedInLastRun: imported,
      skippedInLastRun: skipped,
    }, { merge: true });

    if (!cursor || records.length === 0) {
      break;
    }
  }

  const completed = !cursor;

  await metaRef.set({
    status: completed ? "ready" : "partial",
    cursor,
    cursorPending: Boolean(cursor),
    lastCompletedAt: completed
      ? new Date().toISOString()
      : null,
    lastSyncAt: new Date().toISOString(),
    pagesInLastRun: pages,
    importedInLastRun: imported,
    skippedInLastRun: skipped,
  }, { merge: true });

  return {
    success: true,
    pages,
    imported,
    skipped,
    cursorPending: Boolean(cursor),
    status: completed ? "ready" : "partial",
  };
}

// --------------------------------------------------
// Catalogue initialization and background sync
// --------------------------------------------------

async function initializePluginMarketplace({
  getDatabase,
  FieldValue,
}) {
  try {
    const result = await seedCuratedCatalog(
      getDatabase(),
      FieldValue
    );

    console.log(
      `[ThinkClerk Plugins] Curated catalogue ready: ${result.count} apps.`
    );

    scheduleBackgroundSync(getDatabase, FieldValue);

    return result;
  } catch (error) {
    console.error(
      "[ThinkClerk Plugins] Initialization failed:",
      error.message
    );

    return {
      seeded: false,
      error: error.message,
    };
  }
}

function scheduleBackgroundSync(getDatabase, FieldValue) {
  if (backgroundSyncDisabled()) return;
  if (syncTimer) return;

  const interval = Math.max(
    60 * 60 * 1000,
    Number(process.env.PLUGIN_CATALOG_SYNC_INTERVAL_MS) ||
      12 * 60 * 60 * 1000
  );

  const run = async () => {
    if (syncRunning) return;

    syncRunning = true;

    try {
      await syncMcpRegistry({
        db: getDatabase(),
        FieldValue,
        maxPages: 4,
        pageSize: 100,
      });
    } catch (error) {
      console.error(
        "[ThinkClerk Plugins] Background sync failed:",
        error.message
      );
    } finally {
      syncRunning = false;
    }
  };

  run();

  syncTimer = setInterval(run, interval);
  syncTimer.unref?.();
}

function backgroundSyncDisabled() {
  return String(
    process.env.PLUGIN_CATALOG_AUTO_SYNC || "true"
  ).toLowerCase() === "false";
}

// --------------------------------------------------
// Router
// --------------------------------------------------

function createPluginMarketplaceRouter({
  getDatabase,
  requireFirebaseUser,
  FieldValue,
  beforePluginUninstall,
}) {
  const router = express.Router();

  // GET /api/plugins/catalog
  router.get("/catalog", async (req, res) => {
    try {
      const db = getDatabase();

      const requestedLimit = Number.parseInt(
        String(req.query.limit || "100"),
        10
      );

      const limit = Number.isFinite(requestedLimit)
        ? Math.min(200, Math.max(1, requestedLimit))
        : 100;

      const search = typeof req.query.search === "string"
        ? req.query.search.trim().toLowerCase().slice(0, 100)
        : "";

      const categoryValue =
        typeof req.query.category === "string"
          ? req.query.category
          : "";

      const category = categoryValue
        ? normalizeCategory(categoryValue)
        : "";

      const cursor =
        typeof req.query.cursor === "string"
          ? req.query.cursor.slice(0, 160)
          : "";

      const searchToken = tokenize(search)[0] || "";

      let query = db.collection(COLLECTION);

      if (category) {
        query = query.where("category", "==", category);
      }

      if (searchToken) {
        query = query.where(
          "searchTokens",
          "array-contains",
          searchToken
        );
      }

      query = query.orderBy("nameLower", "asc");

      if (cursor) {
        const cursorDoc = await db
          .collection(COLLECTION)
          .doc(cursor)
          .get();

        if (cursorDoc.exists) {
          query = query.startAfter(cursorDoc);
        }
      }

      const snapshot = await query.limit(limit + 1).get();

      const hasMore = snapshot.docs.length > limit;
      const pageDocs = snapshot.docs.slice(0, limit);

      let plugins = pageDocs.map((doc) =>
        safePublicPlugin({
          id: doc.id,
          ...doc.data(),
        })
      );

      // User-owned custom plugins are stored separately and are not
      // included in the public catalogue.

      if (search) {
        plugins = plugins.filter((plugin) => {
          const searchable = [
            plugin.name,
            plugin.description,
            plugin.category,
            plugin.domain,
            plugin.publisherName,
          ].join(" ").toLowerCase();

          return searchable.includes(search);
        });
      }

      return res.json({
        success: true,
        plugins,
        count: plugins.length,
        nextCursor:
          hasMore && pageDocs.length
            ? pageDocs[pageDocs.length - 1].id
            : null,
        source: "thinkclerk-plugin-catalog",
        directoryStatus: "catalogue-only",
      });
    } catch (error) {
      console.error(
        "[ThinkClerk Plugins] Catalogue query failed:",
        {
          code: error?.code ?? "unknown",
          message: error?.message ?? String(error),
          details: error?.details ?? null,
        }
      );

      return res.status(503).json({
        success: false,
        error: "Plugin catalogue is unavailable. Check Firestore indexes and permissions.",
        code: "PLUGIN_CATALOG_UNAVAILABLE",
      });
    }
  });

  // GET /api/plugins/catalog/status
  router.get("/catalog/status", async (_req, res) => {
    try {
      const db = getDatabase();

      const ids = [
        "curatedSeed",
        "mcpRegistry",
      ];

      const snapshots = await Promise.all(
        ids.map((id) =>
          db.collection(META_COLLECTION).doc(id).get()
        )
      );

      const values = Object.fromEntries(
        ids.map((id, index) => [
          id,
          snapshots[index].exists
            ? snapshots[index].data()
            : {},
        ])
      );

      const seed = values.curatedSeed;
      const mcp = values.mcpRegistry;

      return res.json({
        success: true,

        curatedSeed: {
          status: seed.version === SEED_VERSION
            ? "ready"
            : "pending",
          count: Number(seed.count || 0),
        },

        mcpRegistry: {
          status: mcp.status || "pending",
          lastCompletedAt: mcp.lastCompletedAt || null,
          lastSyncAt: mcp.lastSyncAt || null,
          pagesInLastRun: Number(mcp.pagesInLastRun || 0),
          importedInLastRun: Number(mcp.importedInLastRun || 0),
          cursorPending: Boolean(mcp.cursor),
        },

        chatgptDirectoryIndex: {
          status: "not-configured",
        },

        communityAppsIndex: {
          status: "not-configured",
        },

        communityPluginsIndex: {
          status: "not-configured",
        },
      });
    } catch (error) {
      return res.status(503).json({
        success: false,
        error: "Plugin catalogue status is unavailable.",
      });
    }
  });

  // Admin-only MCP Registry sync.
  // POST /api/plugins/sync/mcp-registry
  router.post("/sync/mcp-registry", async (req, res) => {
    const expected =
      process.env.PLUGIN_CATALOG_SYNC_SECRET || "";

    const supplied =
      req.get("x-plugin-sync-secret") || "";

    const expectedBuffer = Buffer.from(expected);
    const suppliedBuffer = Buffer.from(supplied);

    if (expectedBuffer.length < 24) {
      return res.status(503).json({
        success: false,
        error: "Configure PLUGIN_CATALOG_SYNC_SECRET with at least 24 characters.",
        code: "PLUGIN_SYNC_NOT_CONFIGURED",
      });
    }

    const valid =
      expectedBuffer.length === suppliedBuffer.length &&
      crypto.timingSafeEqual(
        expectedBuffer,
        suppliedBuffer
      );

    if (!valid) {
      return res.status(403).json({
        success: false,
        error: "Forbidden.",
      });
    }

    try {
      const requested = Number.parseInt(
        String(req.body?.maxPages || "8"),
        10
      );

      const maxPages = Number.isFinite(requested)
        ? Math.min(20, Math.max(1, requested))
        : 8;

      const result = await syncMcpRegistry({
        db: getDatabase(),
        FieldValue,
        maxPages,
        pageSize: 100,
      });

      return res.json(result);
    } catch (error) {
      console.error("Manual MCP sync failed:", error.message);

      return res.status(502).json({
        success: false,
        error: "Could not sync the MCP Registry.",
        code: "PLUGIN_REGISTRY_SYNC_FAILED",
      });
    }
  });

  // GET /api/plugins/installed
  router.get(
    "/installed",
    requireFirebaseUser,
    async (req, res) => {
      try {
        const snapshot = await getDatabase()
          .collection("users")
          .doc(req.user.uid)
          .collection("installedPlugins")
          .orderBy("updatedAt", "desc")
          .limit(500)
          .get();

        return res.json({
          success: true,
          plugins: snapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data(),
          })),
        });
      } catch (error) {
        return res.status(503).json({
          success: false,
          error: "Could not load installed plugins.",
        });
      }
    }
  );

  // PUT /api/plugins/installed/:pluginId
  router.put(
    "/installed/:pluginId",
    requireFirebaseUser,
    async (req, res) => {
      try {
        const pluginId = String(
          req.params.pluginId || ""
        ).slice(0, 160);

        if (!/^[a-zA-Z0-9._-]+$/.test(pluginId)) {
          return res.status(400).json({
            success: false,
            error: "Invalid plugin ID.",
          });
        }

        const db = getDatabase();

        const userRef = db
          .collection("users")
          .doc(req.user.uid);

        const installedRef = userRef
          .collection("installedPlugins")
          .doc(pluginId);

        // Uninstall:
        // 1. Attempt provider token revocation when supported.
        // 2. Delete encrypted credentials from pluginConnections.
        // 3. Delete the installed-plugin record.
        //
        // If cleanup fails unexpectedly, keep the installed record so
        // the user can retry. The connection cleanup helper always tries
        // to remove local credentials even if remote revocation fails.

        if (req.body?.installed === false) {
          if (typeof beforePluginUninstall === "function") {
            await beforePluginUninstall({
              uid: req.user.uid,
              pluginId,
            });
          }

          await installedRef.delete();

          return res.json({
            success: true,
            installed: false,
            connected: false,
            pluginId,
          });
        }

        const catalogDoc = await db
          .collection(COLLECTION)
          .doc(pluginId)
          .get();

        if (!catalogDoc.exists) {
          return res.status(404).json({
            success: false,
            error: "Plugin was not found in the catalogue.",
          });
        }

        const plugin = catalogDoc.data();

        await installedRef.set({
          pluginId,
          name: plugin.name || pluginId,
          category: plugin.category || "Other",
          source: plugin.source || "unknown",
          installed: true,
          connected: false,
          updatedAt: FieldValue?.serverTimestamp
            ? FieldValue.serverTimestamp()
            : new Date().toISOString(),
        }, { merge: true });

        return res.json({
          success: true,
          installed: true,
          connected: false,
          pluginId,
        });
      } catch (error) {
        console.error(
          "[ThinkClerk Plugins] Install/uninstall failed:",
          error.code || error.message
        );

        return res.status(503).json({
          success: false,
          error: "Could not update installed plugins.",
          code: "PLUGIN_INSTALL_UPDATE_FAILED",
        });
      }
    }
  );

  // POST /api/plugins/custom
  router.post(
    "/custom",
    requireFirebaseUser,
    async (req, res) => {
      try {
        const name = typeof req.body?.name === "string"
          ? req.body.name.trim().slice(0, 100)
          : "";

        const description =
          typeof req.body?.description === "string"
            ? req.body.description.trim().slice(0, 1200)
            : "";

        if (!name) {
          return res.status(400).json({
            success: false,
            error: "Plugin name is required.",
          });
        }

        const homepageUrl = safeHttpsUrl(
          req.body?.homepageUrl
        );

        const logoUrl = safeHttpsUrl(
          req.body?.logoUrl
        );

        const id =
          `custom-${slugify(name)}-${crypto.randomBytes(4).toString("hex")}`;

        const plugin = {
          id,
          name,
          nameLower: name.toLowerCase(),

          description:
            description || "User-created plugin listing.",

          category: normalizeCategory(req.body?.category),

          logoUrl,
          logoSlug: null,

          logoSource: logoUrl
            ? "user-provided"
            : "unavailable",

          homepageUrl,
          domain: getHostname(homepageUrl || ""),

          source: "user-custom-plugin",
          sourceRegistry: "user",

          integrationType: "custom",
          integrationStatus: "catalogue-only",

          searchTokens: [],

          createdAt: FieldValue?.serverTimestamp
            ? FieldValue.serverTimestamp()
            : new Date().toISOString(),
        };

        plugin.searchTokens = createSearchTokens(plugin);

        await getDatabase()
          .collection("users")
          .doc(req.user.uid)
          .collection("customPlugins")
          .doc(id)
          .set(plugin);

        return res.status(201).json({
          success: true,
          plugin: safePublicPlugin(plugin),
        });
      } catch (error) {
        return res.status(503).json({
          success: false,
          error: "Could not save your custom plugin.",
        });
      }
    }
  );

  // POST /api/plugins/custom-mcp
  router.post(
    "/custom-mcp",
    requireFirebaseUser,
    async (req, res) => {
      try {
        const name = typeof req.body?.name === "string"
          ? req.body.name.trim().slice(0, 100)
          : "";

        const endpointUrl = safeHttpsUrl(
          req.body?.endpointUrl
        );

        const transport =
          req.body?.transport === "sse"
            ? "sse"
            : "streamable-http";

        if (!name || !endpointUrl) {
          return res.status(400).json({
            success: false,
            error: "A name and valid HTTPS MCP endpoint are required.",
          });
        }

        const id =
          `custom-mcp-${slugify(name)}-${crypto.randomBytes(4).toString("hex")}`;

        const server = {
          id,
          name,
          endpointUrl,
          transport,

          category: "Developer Tools",
          integrationType: "mcp",
          integrationStatus: "saved-not-connected",
          connected: false,

          createdAt: FieldValue?.serverTimestamp
            ? FieldValue.serverTimestamp()
            : new Date().toISOString(),
        };

        await getDatabase()
          .collection("users")
          .doc(req.user.uid)
          .collection("customMcpServers")
          .doc(id)
          .set(server);

        return res.status(201).json({
          success: true,
          server,
        });
      } catch (error) {
        return res.status(503).json({
          success: false,
          error: "Could not save the MCP server.",
        });
      }
    }
  );

  return router;
}

// --------------------------------------------------
// Exports
// --------------------------------------------------

module.exports = {
  createPluginMarketplaceRouter,
  initializePluginMarketplace,
  normalizeCategory,
  mapMcpRecord,
  normalizeCuratedPlugin,
  safePublicPlugin,
  seedCuratedCatalog,
  syncMcpRegistry,
};
