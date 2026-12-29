const express = require("express");
const { randomUUID } = require("node:crypto");

const YOTI_AGE_API_BASE = "https://age.yoti.com/api/v1";
const AGE_SESSIONS_TABLE = "scessaai_age_verification_sessions";

function getAgeVerificationConfig() {
  const apiKey = String(process.env.YOTI_AGE_API_KEY || "").trim();
  const sdkId = String(process.env.YOTI_AGE_SDK_ID || "").trim();
  const frontendUrl = String(
    process.env.SCESSAAI_FRONTEND_URL ||
      String(process.env.FRONTEND_ORIGIN || "http://localhost:3000").split(",")[0],
  )
    .trim()
    .replace(/\/+$/, "");
  const minimumAge = Number(process.env.SCESSAAI_MINIMUM_AGE);

  if (!apiKey || !sdkId) {
    const error = new Error("Yoti Age Verification credentials are not configured.");
    error.code = "AGE_VERIFICATION_NOT_CONFIGURED";
    throw error;
  }

  if (!Number.isInteger(minimumAge) || minimumAge < 13 || minimumAge > 120) {
    const error = new Error(
      "Set SCESSAAI_MINIMUM_AGE to the minimum age required by ScessaAI (13–120).",
    );
    error.code = "AGE_MINIMUM_AGE_NOT_CONFIGURED";
    throw error;
  }

  let parsedFrontendUrl;
  try {
    parsedFrontendUrl = new URL(frontendUrl);
  } catch {
    const error = new Error("SCESSAAI_FRONTEND_URL must be a valid absolute URL.");
    error.code = "AGE_FRONTEND_URL_INVALID";
    throw error;
  }

  if (
    parsedFrontendUrl.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(parsedFrontendUrl.hostname)
  ) {
    const error = new Error("The ScessaAI age-verification callback URL must use HTTPS.");
    error.code = "AGE_FRONTEND_URL_MUST_USE_HTTPS";
    throw error;
  }

  return { apiKey, sdkId, frontendUrl, minimumAge };
}

function throwDbError(error, context) {
  if (!error) return;
  const wrapped = new Error(`${context}: ${error.message || "Database request failed."}`);
  wrapped.code = error.code || "SUPABASE_QUERY_FAILED";
  wrapped.details = error.details || null;
  wrapped.hint = error.hint || null;
  throw wrapped;
}

async function yotiRequest(path, { apiKey, sdkId }, options = {}) {
  const response = await fetch(`${YOTI_AGE_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Yoti-SDK-Id": sdkId,
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(
      `Yoti Age Verification returned HTTP ${response.status}.`,
    );
    error.code = "YOTI_AGE_PROVIDER_ERROR";
    error.status = response.status;
    // Do not log or return provider payloads: they may contain sensitive verification data.
    throw error;
  }

  return payload;
}

function createAgeVerificationRouter({
  getSupabase,
  requireFirebaseUser,
  requireSupabaseUser,
  requireProductPermission,
  productId,
}) {
  const router = express.Router();
  const requireScessaAiAccount = [
    requireFirebaseUser,
    requireSupabaseUser,
    requireProductPermission("product.access"),
  ];

  // Create a fresh Yoti hosted age-check session for the currently authenticated user.
  router.post(
    "/api/age-verification/session",
    ...requireScessaAiAccount,
    async (req, res) => {
      let config;
      try {
        config = getAgeVerificationConfig();
      } catch (error) {
        return res.status(503).json({
          success: false,
          error: error.message,
          code: error.code || "AGE_VERIFICATION_NOT_CONFIGURED",
        });
      }

      try {
        const supabase = getSupabase();
        const userId = req.supabaseUser.id;
        const referenceId = randomUUID();
        const callbackUrl = `${config.frontendUrl}/age-verification`;
        const cancelUrl = `${config.frontendUrl}/age-verification?verification=cancelled`;

        const providerSession = await yotiRequest(
          "/sessions",
          config,
          {
            method: "POST",
            body: JSON.stringify({
              type: "OVER",
              ttl: 900,
              age_estimation: {
                allowed: true,
                threshold: config.minimumAge,
                level: "PASSIVE",
              },
              block_biometric_consent: false,
              reference_id: referenceId,
              callback: {
                auto: true,
                url: callbackUrl,
              },
              cancel_url: cancelUrl,
              synchronous_checks: true,
            }),
          },
        );

        const providerSessionId =
          typeof providerSession?.id === "string" ? providerSession.id : "";
        if (!providerSessionId) {
          const error = new Error("Yoti did not return an age-verification session ID.");
          error.code = "YOTI_SESSION_ID_MISSING";
          throw error;
        }

        const { error: insertError } = await supabase
          .from(AGE_SESSIONS_TABLE)
          .insert({
            product_id: productId,
            user_id: userId,
            provider: "yoti",
            provider_session_id: providerSessionId,
            reference_id: referenceId,
            status: "pending",
            minimum_age: config.minimumAge,
            expires_at: providerSession.expires_at || null,
          });

        throwDbError(insertError, "Age-verification session save failed");

        const providerUrl = new URL("https://age.yoti.com/");
        providerUrl.searchParams.set("sessionId", providerSessionId);
        providerUrl.searchParams.set("sdkId", config.sdkId);

        return res.status(201).json({
          success: true,
          provider: "yoti",
          sessionId: providerSessionId,
          providerUrl: providerUrl.toString(),
          expiresAt: providerSession.expires_at || null,
        });
      } catch (error) {
        console.error("ScessaAI age-verification session creation failed:", {
          code: error.code || null,
          status: error.status || null,
          message: error.message || null,
        });

        return res.status(error.code === "YOTI_AGE_PROVIDER_ERROR" ? 502 : 503).json({
          success: false,
          error: "Could not start age verification. Please try again.",
          code: error.code || "AGE_VERIFICATION_SESSION_FAILED",
        });
      }
    },
  );

  // Fetch the provider result on the backend, confirm session ownership, then persist only
  // the pass/fail decision. No ID image, face image, date of birth, or estimated age is stored.
  router.post(
    "/api/age-verification/result",
    ...requireScessaAiAccount,
    async (req, res) => {
      const sessionId =
        typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
      if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
        return res.status(400).json({
          success: false,
          error: "A valid age-verification session is required.",
          code: "INVALID_AGE_SESSION_ID",
        });
      }

      let config;
      try {
        config = getAgeVerificationConfig();
      } catch (error) {
        return res.status(503).json({
          success: false,
          error: error.message,
          code: error.code || "AGE_VERIFICATION_NOT_CONFIGURED",
        });
      }

      try {
        const supabase = getSupabase();
        const { data: session, error: sessionError } = await supabase
          .from(AGE_SESSIONS_TABLE)
          .select("id,user_id,product_id,provider_session_id,reference_id,status,minimum_age,expires_at")
          .eq("user_id", req.supabaseUser.id)
          .eq("product_id", productId)
          .eq("provider", "yoti")
          .eq("provider_session_id", sessionId)
          .maybeSingle();

        throwDbError(sessionError, "Age-verification session lookup failed");
        if (!session) {
          return res.status(404).json({
            success: false,
            error: "This age-verification session does not belong to the signed-in account.",
            code: "AGE_SESSION_NOT_FOUND",
          });
        }

        if (session.status === "verified") {
          return res.status(200).json({ success: true, status: "verified", verified: true });
        }

        const result = await yotiRequest(
          `/sessions/${encodeURIComponent(sessionId)}/result`,
          config,
          { method: "GET" },
        );

        if (
          result?.id !== session.provider_session_id ||
          result?.reference_id !== session.reference_id ||
          result?.sdk_id !== config.sdkId ||
          result?.type !== "OVER"
        ) {
          return res.status(403).json({
            success: false,
            error: "The age-verification provider response could not be matched to this session.",
            code: "AGE_PROVIDER_RESULT_MISMATCH",
          });
        }

        const providerStatus = String(result.status || "").toUpperCase();
        if (providerStatus === "PENDING" || providerStatus === "IN_PROGRESS") {
          const { error: pendingUpdateError } = await supabase
            .from(AGE_SESSIONS_TABLE)
            .update({ status: providerStatus.toLowerCase(), updated_at: new Date().toISOString() })
            .eq("id", session.id)
            .eq("user_id", req.supabaseUser.id);
          throwDbError(pendingUpdateError, "Age-verification status update failed");
          return res.status(200).json({ success: true, status: providerStatus.toLowerCase(), verified: false });
        }

        if (providerStatus !== "COMPLETE") {
          const failedStatus = ["FAIL", "ERROR", "CANCELLED", "EXPIRED"].includes(providerStatus)
            ? providerStatus.toLowerCase()
            : "failed";
          const { error: failedUpdateError } = await supabase
            .from(AGE_SESSIONS_TABLE)
            .update({ status: failedStatus, updated_at: new Date().toISOString() })
            .eq("id", session.id)
            .eq("user_id", req.supabaseUser.id);
          throwDbError(failedUpdateError, "Age-verification result update failed");
          return res.status(200).json({ success: true, status: "failed", verified: false });
        }

        const ageEstimation = result.age_estimation || {};
        const thresholdMatches =
          ageEstimation.allowed === true &&
          Number(ageEstimation.threshold) === Number(session.minimum_age);
        if (!thresholdMatches) {
          const { error: failedUpdateError } = await supabase
            .from(AGE_SESSIONS_TABLE)
            .update({ status: "failed", updated_at: new Date().toISOString() })
            .eq("id", session.id)
            .eq("user_id", req.supabaseUser.id);
          throwDbError(failedUpdateError, "Age-verification threshold validation failed");
          return res.status(200).json({ success: true, status: "failed", verified: false });
        }

        const now = new Date().toISOString();
        const { error: verifiedUpdateError } = await supabase
          .from(AGE_SESSIONS_TABLE)
          .update({
            status: "verified",
            provider_method: typeof result.method === "string" ? result.method.slice(0, 60) : null,
            verified_at: now,
            updated_at: now,
          })
          .eq("id", session.id)
          .eq("user_id", req.supabaseUser.id);
        throwDbError(verifiedUpdateError, "Age-verification result save failed");

        const { data: settingsRow, error: settingsReadError } = await supabase
          .from("ecosystem_user_product_settings")
          .select("settings")
          .eq("user_id", req.supabaseUser.id)
          .eq("product_id", productId)
          .maybeSingle();
        throwDbError(settingsReadError, "Age-verification settings lookup failed");

        const currentSettings =
          settingsRow?.settings &&
          typeof settingsRow.settings === "object" &&
          !Array.isArray(settingsRow.settings)
            ? settingsRow.settings
            : {};
        const currentOnboarding =
          currentSettings.onboarding &&
          typeof currentSettings.onboarding === "object" &&
          !Array.isArray(currentSettings.onboarding)
            ? currentSettings.onboarding
            : {};
        const nextSettings = {
          ...currentSettings,
          onboarding: {
            ...currentOnboarding,
            ageVerificationStatus: "verified",
            ageVerificationProvider: "yoti",
            ageVerificationVerifiedAt: now,
          },
        };

        const { error: settingsWriteError } = await supabase
          .from("ecosystem_user_product_settings")
          .upsert(
            {
              user_id: req.supabaseUser.id,
              product_id: productId,
              settings: nextSettings,
              settings_version: 1,
              updated_at: now,
            },
            { onConflict: "user_id,product_id" },
          );
        throwDbError(settingsWriteError, "Age-verification result settings save failed");

        return res.status(200).json({ success: true, status: "verified", verified: true });
      } catch (error) {
        console.error("ScessaAI age-verification result check failed:", {
          code: error.code || null,
          status: error.status || null,
          message: error.message || null,
        });
        return res.status(error.code === "YOTI_AGE_PROVIDER_ERROR" ? 502 : 503).json({
          success: false,
          error: "Could not confirm the age-verification result yet. Please retry.",
          code: error.code || "AGE_VERIFICATION_RESULT_FAILED",
        });
      }
    },
  );

  return router;
}

module.exports = { createAgeVerificationRouter };