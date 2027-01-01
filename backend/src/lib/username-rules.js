"use strict";

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_]{1,18}[a-z0-9]$/;

const RESERVED_USERNAMES = new Set([
  "about",
  "account",
  "admin",
  "ai",
  "api",
  "apostreopheai",
  "auth",
  "billing",
  "careers",
  "chat",
  "cookies",
  "dashboard",
  "explore",
  "feedback",
  "help",
  "images",
  "legal",
  "library",
  "login",
  "logout",
  "moderator",
  "new",
  "notifications",
  "plugins",
  "privacy",
  "profile",
  "profile-setup",
  "projects",
  "register",
  "root",
  "search",
  "settings",
  "scessa",
  "scessaai",
  "security",
  "status",
  "support",
  "system",
  "terms",
  "u",
  "verification",
]);

function parseUsername(value) {
  if (typeof value !== "string") {
    return {
      ok: false,
      code: "INVALID_USERNAME",
      error: "Enter a valid username.",
    };
  }

  const username = value.trim().replace(/^@/, "").toLowerCase();

  if (!USERNAME_PATTERN.test(username)) {
    return {
      ok: false,
      code: "INVALID_USERNAME",
      error:
        "Username must be 3–20 characters, start and end with a letter or number, and use only lowercase letters, numbers or underscores.",
    };
  }

  if (RESERVED_USERNAMES.has(username)) {
    return {
      ok: false,
      code: "USERNAME_RESERVED",
      error: "This username is reserved. Choose another one.",
    };
  }

  return { ok: true, username };
}

module.exports = {
  USERNAME_PATTERN,
  RESERVED_USERNAMES,
  parseUsername,
};
