"use strict";

const express = require("express");
const { parseUsername } = require("../lib/username-rules");

function safePublicImageUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function publicText(value, maxLength) {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  return cleaned ? cleaned.slice(0, maxLength) : null;
}

function createPublicUsersRouter({ getSupabase, productId }) {
  if (typeof getSupabase !== "function") {
    throw new TypeError("createPublicUsersRouter requires getSupabase.");
  }
  if (!productId) {
    throw new TypeError("createPublicUsersRouter requires productId.");
  }

  const router = express.Router();

  router.get("/api/public/users/:username", async (req, res) => {
    const parsed = parseUsername(req.params.username);

    if (!parsed.ok) {
      res.set("Cache-Control", "no-store");
      return res.status(404).json({
        success: false,
        error: "This Scessa profile is not available.",
        code: "PUBLIC_PROFILE_NOT_FOUND",
      });
    }

    try {
      const supabase = getSupabase();

      const { data: profile, error: profileError } = await supabase
        .from("ecosystem_user_profiles")
        .select("user_id,username,first_name,last_name,profile_visibility")
        .eq("username", parsed.username)
        .maybeSingle();

      if (profileError) throw profileError;

      if (!profile) {
        res.set("Cache-Control", "no-store");
        return res.status(404).json({
          success: false,
          error: "This Scessa profile is not available.",
          code: "PUBLIC_PROFILE_NOT_FOUND",
        });
      }

      const [userResult, productProfileResult] = await Promise.all([
        supabase
          .from("ecosystem_users")
          .select("display_name,avatar_url,status")
          .eq("id", profile.user_id)
          .maybeSingle(),
        supabase
          .from("ecosystem_user_product_profiles")
          .select("display_name,avatar_url,bio,profile_visibility")
          .eq("user_id", profile.user_id)
          .eq("product_id", productId)
          .maybeSingle(),
      ]);

      if (userResult.error) throw userResult.error;
      if (productProfileResult.error) throw productProfileResult.error;

      const user = userResult.data;
      const productProfile = productProfileResult.data;
      const visibility =
        productProfile?.profile_visibility ||
        profile.profile_visibility ||
        "private";

      if (!user || user.status !== "active" || visibility !== "public") {
        res.set("Cache-Control", "no-store");
        return res.status(404).json({
          success: false,
          error: "This Scessa profile is not available.",
          code: "PUBLIC_PROFILE_NOT_FOUND",
        });
      }

      const fallbackName = [profile.first_name, profile.last_name]
        .filter((part) => typeof part === "string" && part.trim())
        .join(" ")
        .trim();

      const displayName =
        publicText(productProfile?.display_name, 80) ||
        publicText(fallbackName, 80) ||
        publicText(user.display_name, 80) ||
        "Scessa user";
      const photoURL = safePublicImageUrl(
        productProfile?.avatar_url || user.avatar_url
      );
      const bio = publicText(productProfile?.bio, 500);

      // Do not cache profile responses at the edge: a user may change
      // visibility from Public to Private at any time.
      res.set("Cache-Control", "no-store");

      return res.status(200).json({
        success: true,
        profile: {
          username: profile.username,
          displayName,
          photoURL,
          bio,
        },
      });
    } catch (error) {
      console.error(
        "Public profile lookup failed:",
        error?.code || error?.message || "UNKNOWN_ERROR"
      );

      return res.status(503).json({
        success: false,
        error: "Profiles are temporarily unavailable. Please try again.",
        code: "PUBLIC_PROFILE_LOOKUP_FAILED",
      });
    }
  });

  return router;
}

module.exports = { createPublicUsersRouter };
