"use strict";

const { parseUsername } = require("./username-rules");

/**
 * Resolve a Scessa handle to the canonical internal account record.
 *
 * This helper is for trusted backend feature handlers (for example, a future
 * friend invitation or conference participant endpoint). Never return its
 * `userId` to an unauthenticated client. The caller must still enforce the
 * relevant product permission, relationship and profile-visibility rules.
 */
async function resolveScessaUsername(supabase, rawUsername) {
  if (!supabase || typeof supabase.from !== "function") {
    throw new TypeError("resolveScessaUsername requires a Supabase client.");
  }

  const parsed = parseUsername(rawUsername);
  if (!parsed.ok) {
    return { ok: false, code: parsed.code, error: parsed.error };
  }

  const { data: profile, error: profileError } = await supabase
    .from("ecosystem_user_profiles")
    .select("user_id,username,profile_visibility")
    .eq("username", parsed.username)
    .maybeSingle();

  if (profileError) throw profileError;
  if (!profile) return { ok: false, code: "USER_NOT_FOUND" };

  const { data: user, error: userError } = await supabase
    .from("ecosystem_users")
    .select("id,status")
    .eq("id", profile.user_id)
    .maybeSingle();

  if (userError) throw userError;
  if (!user || user.status !== "active") {
    return { ok: false, code: "USER_NOT_FOUND" };
  }

  return {
    ok: true,
    userId: user.id,
    username: profile.username,
    profileVisibility: profile.profile_visibility || "private",
  };
}

module.exports = { resolveScessaUsername };
