
"use strict";

const express = require("express");
const crypto = require("node:crypto");
const https = require("node:https");
const dns = require("node:dns").promises;
const net = require("node:net");
const { createPinnedIPv4Lookup } = require("./pinned-dns-lookup");

const ALLOWED_EVENTS = new Set([
  "scessaai.settings.saved",
  "scessaai.account.product_profile.created",
  "scessaai.account.product_profile.updated",
  "ecosystem.account.profile.created",
  "ecosystem.account.profile.updated",
  "scessaai.report.created",
  "scessaai.parent_invitation.created",
  "scessaai.parent_invitation.updated",
  "scessaai.chat.message.created",
]);

const MAX_RESPONSE_BYTES = 2048;
const VERIFY_TIMEOUT_MS = 10000;

class WebhookRouteError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function getEncryptionKey() {
  const value = process.env.ECOSYSTEM_WEBHOOK_ENCRYPTION_KEY_V1;

  if (!value || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new WebhookRouteError(
      503,
      "Webhook encryption is not configured."
    );
  }

  return Buffer.from(value, "hex");
}

function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);

  const tag = cipher.getAuthTag();

  const serialized = [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");

  // Store UTF-8 serialized ciphertext as PostgreSQL BYTEA.
  return "\\x" + Buffer.from(serialized, "utf8").toString("hex");
}

function ipv4ToNumber(address) {
  if (net.isIP(address) !== 4) return null;

  const octets = address.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }

  return (
    ((octets[0] << 24) >>> 0) +
    (octets[1] << 16) +
    (octets[2] << 8) +
    octets[3]
  ) >>> 0;
}

function ipv4InCidr(address, base, prefix) {
  const ipNumber = ipv4ToNumber(address);
  const baseNumber = ipv4ToNumber(base);
  if (ipNumber === null || baseNumber === null) return false;

  const mask = prefix === 0
    ? 0
    : (0xffffffff << (32 - prefix)) >>> 0;

  return (ipNumber & mask) === (baseNumber & mask);
}

const NON_PUBLIC_IPV4_RANGES = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

function isPublicIPv4(address) {
  if (ipv4ToNumber(address) === null) return false;

  return !NON_PUBLIC_IPV4_RANGES.some(([base, prefix]) =>
    ipv4InCidr(address, base, prefix)
  );
}

async function validateAndResolveUrl(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    throw new WebhookRouteError(400, "Invalid webhook URL.");
  }

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port && url.port !== "443" ||
    url.search ||
    url.hash
  ) {
    throw new WebhookRouteError(
      400,
      "Webhook URL must use HTTPS without credentials, query strings, or fragments."
    );
  }

  const records = await dns.lookup(url.hostname, {
    all: true,
    verbatim: true,
  });

  if (!records.length) {
    throw new WebhookRouteError(400, "Webhook host did not resolve.");
  }

  // Reject mixed public/private DNS responses as well.
  if (
    records.some(
      (record) =>
        record.family !== 4 || !isPublicIPv4(record.address)
    )
  ) {
    throw new WebhookRouteError(
      400,
      "Webhook host must resolve only to public IPv4 addresses."
    );
  }

  return { url, address: records[0].address };
}

function postPinnedJson(target, address, body) {
  return new Promise((resolve, reject) => {
    const rawBody = Buffer.from(JSON.stringify(body), "utf8");
    let responseBody = Buffer.alloc(0);

    const request = https.request(
      {
        protocol: "https:",
        hostname: target.hostname,
        port: 443,
        method: "POST",
        path: target.pathname,
        servername: target.hostname,
        timeout: VERIFY_TIMEOUT_MS,
        headers: {
          "content-type": "application/json",
          "content-length": rawBody.length,
          "user-agent": "ApostropheAI-Webhook-Verifier/1.0",
        },
        lookup: createPinnedIPv4Lookup(address),
      },
      (response) => {
        response.on("data", (chunk) => {
          if (responseBody.length < MAX_RESPONSE_BYTES) {
            const remaining =
              MAX_RESPONSE_BYTES - responseBody.length;

            responseBody = Buffer.concat([
              responseBody,
              chunk.subarray(0, remaining),
            ]);
          }
        });

        response.on("end", () => {
          resolve({
            status: response.statusCode || 0,
            body: responseBody.toString("utf8"),
          });
        });
      }
    );

    request.on("timeout", () => {
      request.destroy(new Error("Webhook verification timed out."));
    });

    request.on("error", reject);
    request.end(rawBody);
  });
}

function createWebhookEndpointsRouter({
  getSupabase,
  requireFirebaseUser,
  requireSupabaseUser,
  requireProductPermission,
  productId,
}) {
  if (
    typeof getSupabase !== "function" ||
    typeof requireFirebaseUser !== "function" ||
    typeof requireSupabaseUser !== "function" ||
    typeof requireProductPermission !== "function" ||
    !productId
  ) {
    throw new Error("Webhook router configuration is incomplete.");
  }

  const router = express.Router();

  router.use(requireFirebaseUser);
  router.use(requireSupabaseUser);
  router.use(requireProductPermission("webhooks.manage_self"));

  function currentUserId(req) {
    const id = req.supabaseUser && req.supabaseUser.id;

    if (!id) {
      throw new WebhookRouteError(401, "Authenticated user required.");
    }

    return id;
  }

  function endpointQuery(supabase, userId) {
    return supabase
      .from("ecosystem_webhook_endpoints")
      .select(
        "id, endpoint_url, subscribed_event_types, status, verified_at, last_delivery_at, created_at, updated_at"
      )
      .eq("product_id", productId)
      .eq("owner_type", "user")
      .eq("user_id", userId);
  }

  router.get("/api/webhooks/endpoints", async (req, res) => {
    try {
      const userId = currentUserId(req);
      const supabase = getSupabase();

      const { data, error } = await endpointQuery(
        supabase,
        userId
      ).order("created_at", { ascending: false });

      if (error) throw error;

      return res.json({ endpoints: data || [] });
    } catch (error) {
      return sendError(res, error);
    }
  });

  router.post("/api/webhooks/endpoints", async (req, res) => {
    try {
      const userId = currentUserId(req);
      const supabase = getSupabase();

      const endpointUrl =
        typeof req.body?.endpoint_url === "string"
          ? req.body.endpoint_url.trim()
          : "";

      const eventTypes = req.body?.subscribed_event_types;

      if (!endpointUrl || !Array.isArray(eventTypes)) {
        throw new WebhookRouteError(
          400,
          "endpoint_url and subscribed_event_types are required."
        );
      }

      if (
        eventTypes.length < 1 ||
        eventTypes.length > ALLOWED_EVENTS.size ||
        eventTypes.some(
          (event) =>
            typeof event !== "string" ||
            !ALLOWED_EVENTS.has(event)
        ) ||
        new Set(eventTypes).size !== eventTypes.length
      ) {
        throw new WebhookRouteError(
          400,
          "One or more webhook event types are invalid."
        );
      }

      const { url, address } =
        await validateAndResolveUrl(endpointUrl);

      const secret = crypto.randomBytes(32).toString("hex");
      const challenge = crypto.randomUUID();

      const verification = await postPinnedJson(
        url,
        address,
        {
          type: "webhook.endpoint.verify",
          challenge,
          timestamp: new Date().toISOString(),
        }
      );

      if (verification.status < 200 || verification.status >= 300) {
        throw new WebhookRouteError(
          400,
          "Webhook verification endpoint returned a non-success status."
        );
      }

      let responseJson;

      try {
        responseJson = JSON.parse(verification.body);
      } catch {
        throw new WebhookRouteError(
          400,
          "Webhook verification response must be valid JSON."
        );
      }

      if (responseJson.challenge !== challenge) {
        throw new WebhookRouteError(
          400,
          "Webhook challenge verification failed."
        );
      }

      const { data, error } = await supabase
        .from("ecosystem_webhook_endpoints")
        .insert({
          product_id: productId,
          owner_type: "user",
          user_id: userId,
          endpoint_url: url.toString(),
          signing_secret_ciphertext: encryptSecret(secret),
          encryption_key_version: "v1",
          subscribed_event_types: eventTypes,
          status: "active",
          verified_at: new Date().toISOString(),
          created_by_user_id: userId,
          metadata: {
            verification_method: "challenge",
            verification_version: 1,
          },
        })
        .select(
          "id, endpoint_url, subscribed_event_types, status, verified_at, created_at"
        )
        .single();

      if (error) throw error;

      return res.status(201).json({
        endpoint: data,
        signing_secret: secret,
        warning:
          "Save this signing secret now. It will not be shown again.",
      });
    } catch (error) {
      return sendError(res, error);
    }
  });

  router.patch("/api/webhooks/endpoints/:endpointId", async (req, res) => {
    try {
      const userId = currentUserId(req);
      const supabase = getSupabase();
      const { endpointId } = req.params;

      const status = req.body?.status;

      if (!["active", "paused"].includes(status)) {
        throw new WebhookRouteError(
          400,
          "Status must be active or paused."
        );
      }

      const { data, error } = await supabase
        .from("ecosystem_webhook_endpoints")
        .update({
          status,
          updated_at: new Date().toISOString(),
        })
        .eq("id", endpointId)
        .eq("product_id", productId)
        .eq("owner_type", "user")
        .eq("user_id", userId)
        .not("verified_at", "is", null)
        .select(
          "id, endpoint_url, subscribed_event_types, status, verified_at, updated_at"
        )
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        throw new WebhookRouteError(
          404,
          "Verified webhook endpoint not found."
        );
      }

      return res.json({ endpoint: data });
    } catch (error) {
      return sendError(res, error);
    }
  });

  router.delete("/api/webhooks/endpoints/:endpointId", async (req, res) => {
    try {
      const userId = currentUserId(req);
      const supabase = getSupabase();

      const { data, error } = await supabase
        .from("ecosystem_webhook_endpoints")
        .update({
          status: "revoked",
          updated_at: new Date().toISOString(),
        })
        .eq("id", req.params.endpointId)
        .eq("product_id", productId)
        .eq("owner_type", "user")
        .eq("user_id", userId)
        .select("id, status, updated_at")
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        throw new WebhookRouteError(
          404,
          "Webhook endpoint not found."
        );
      }

      return res.json({ endpoint: data });
    } catch (error) {
      return sendError(res, error);
    }
  });

  return router;
}

function sendError(res, error) {
  const status =
    error instanceof WebhookRouteError
      ? error.status
      : 500;

  if (status === 500) {
    console.error("[webhook-endpoints]", error);
  }

  return res.status(status).json({
    error:
      status === 500
        ? "Webhook endpoint operation failed."
        : error.message,
  });
}

module.exports = {
  createWebhookEndpointsRouter,
  ALLOWED_EVENTS,
  isPublicIPv4,
};
