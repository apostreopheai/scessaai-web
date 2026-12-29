"use strict";

const express = require("express");

/**
 * Creates the account-switch verification route.
 *
 * The browser first restores the selected account's own persisted Firebase
 * Auth session. This endpoint verifies that account's Firebase ID token and
 * refuses a targetUid that does not match the verified token subject.
 *
 * Do not store a global active UID in the server process. Every subsequent API
 * request must continue to carry the selected account's own Bearer ID token;
 * the backend then scopes that request to the verified Firebase UID.
 */
function createAccountSwitchRouter({ firebaseAdminAuth } = {}) {
  if (!firebaseAdminAuth || typeof firebaseAdminAuth.verifyIdToken !== "function") {
    throw new TypeError(
      "createAccountSwitchRouter requires an initialized Firebase Admin Auth instance.",
    );
  }

  const router = express.Router();

  router.post("/switch", async (req, res) => {
    res.set("Cache-Control", "no-store");

    const authorization = req.get("authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    const idToken = tokenMatch?.[1]?.trim();

    if (!idToken) {
      return res.status(401).json({
        success: false,
        error: "A Firebase ID token is required to switch accounts.",
      });
    }

    const targetUid =
      typeof req.body?.targetUid === "string" ? req.body.targetUid.trim() : "";

    if (!targetUid) {
      return res.status(400).json({
        success: false,
        error: "targetUid is required.",
      });
    }

    try {
      // true checks whether the Firebase ID token has been revoked.
      const decoded = await firebaseAdminAuth.verifyIdToken(idToken, true);

      if (!decoded?.uid) {
        return res.status(401).json({
          success: false,
          error: "The Firebase ID token is invalid.",
        });
      }

      if (decoded.uid !== targetUid) {
        return res.status(403).json({
          success: false,
          error: "The selected account does not match the authenticated session.",
        });
      }

      return res.status(200).json({
        success: true,
        account: {
          uid: decoded.uid,
          email: decoded.email || null,
          emailVerified: decoded.email_verified === true,
          displayName: decoded.name || null,
          photoURL: decoded.picture || null,
          providerId: decoded.firebase?.sign_in_provider || null,
        },
        context: {
          uid: decoded.uid,
          verified: true,
        },
      });
    } catch (error) {
      const code = error?.code || "";
      const message =
        code === "auth/id-token-expired"
          ? "This account session has expired. Sign in to this account again."
          : "The selected account session could not be verified.";

      // Avoid returning Firebase internals or token details to the browser.
      console.warn("Account switch token verification failed:", code || error?.message);
      return res.status(401).json({
        success: false,
        error: message,
      });
    }
  });

  return router;
}

module.exports = createAccountSwitchRouter;