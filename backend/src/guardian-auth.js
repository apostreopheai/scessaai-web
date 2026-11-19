
const crypto = require("node:crypto");
const { FieldValue } = require("firebase-admin/firestore");

const INVITATION_COLLECTION = "guardianInvitations";
const INVITATION_TTL_MS = 72 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const GUARDIAN_CONSENT_VERSION = "thinkclerk-parent-consent-v1";

function hashInvitationToken(token) {
  return crypto
    .createHash("sha256")
    .update(token, "utf8")
    .digest("hex");
}

function normalizeEmail(value) {
  return typeof value === "string"
    ? value.trim().toLowerCase()
    : "";
}

function getExpiryDate(value) {
  if (!value) return null;

  if (value instanceof Date) return value;

  if (typeof value.toDate === "function") {
    return value.toDate();
  }

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function sendError(res, status, error, code) {
  return res.status(status).json({
    success: false,
    error,
    code,
  });
}

function registerGuardianAuthRoutes(
  app,
  {
    requireFirebaseUser,
    getFirebaseAuth,
    getFirebaseDb,
    parentPortalOrigin,
  },
) {
  if (
    !app ||
    typeof requireFirebaseUser !== "function" ||
    typeof getFirebaseAuth !== "function" ||
    typeof getFirebaseDb !== "function"
  ) {
    throw new Error(
      "Guardian authentication route dependencies are missing.",
    );
  }

  const configuredOrigin =
    typeof parentPortalOrigin === "string" &&
    parentPortalOrigin.trim()
      ? parentPortalOrigin.split(",")[0].trim()
      : "http://localhost:3000";

  let portalOrigin;

  try {
    const parsedOrigin = new URL(configuredOrigin);

    if (!["http:", "https:"].includes(parsedOrigin.protocol)) {
      throw new Error("Unsupported URL protocol.");
    }

    portalOrigin = parsedOrigin.origin;
  } catch {
    throw new Error(
      "A valid HTTP(S) parent portal URL is required.",
    );
  }

  // =========================================================
  // 1. CREATE PARENT/GUARDIAN INVITATION
  // POST /api/parent/invitations
  // =========================================================

  app.post(
    "/api/parent/invitations",
    requireFirebaseUser,
    async (req, res) => {
      const parentEmail = normalizeEmail(
        req.body?.parentEmail,
      );

      const childEmail = normalizeEmail(req.user?.email);

      if (!EMAIL_PATTERN.test(parentEmail)) {
        return sendError(
          res,
          400,
          "Enter a valid parent or guardian email address.",
          "INVALID_PARENT_EMAIL",
        );
      }

      if (childEmail && parentEmail === childEmail) {
        return sendError(
          res,
          400,
          "Use a different email address for the parent or guardian.",
          "GUARDIAN_EMAIL_MUST_DIFFER",
        );
      }

      try {
        const db = getFirebaseDb();
        const childUid = req.user.uid;

        const relationshipRef = db
          .collection("users")
          .doc(childUid)
          .collection("guardian")
          .doc("relationship");

        const existingRelationship =
          await relationshipRef.get();

        if (
          existingRelationship.exists &&
          existingRelationship.data()?.relationshipStatus !==
            "REVOKED"
        ) {
          return sendError(
            res,
            409,
            "A parent or guardian link already exists.",
            "GUARDIAN_LINK_ALREADY_EXISTS",
          );
        }

        const rawToken = crypto
          .randomBytes(32)
          .toString("base64url");

        const tokenHash = hashInvitationToken(rawToken);

        const expiresAt = new Date(
          Date.now() + INVITATION_TTL_MS,
        );

        await db
          .collection(INVITATION_COLLECTION)
          .doc(tokenHash)
          .create({
            childUid,
            invitedParentEmail: parentEmail,
            status: "PENDING",
            createdAt: FieldValue.serverTimestamp(),
            expiresAt,
          });

        const invitationUrl = new URL(
          "/parent/consent",
          portalOrigin,
        );

        invitationUrl.searchParams.set("token", rawToken);

        return res.status(201).json({
          success: true,
          status: "INVITATION_CREATED",
          invitationUrl: invitationUrl.toString(),
          expiresAt: expiresAt.toISOString(),
          message:
            "Invitation created. Share this link with the intended parent or guardian.",
        });
      } catch (error) {
        console.error(
          "Parent invitation creation failed:",
          error?.code || error?.message,
        );

        return sendError(
          res,
          500,
          "Could not create the parent or guardian invitation.",
          "GUARDIAN_INVITATION_CREATE_FAILED",
        );
      }
    },
  );

  // =========================================================
  // 2. ACCEPT PARENT/GUARDIAN INVITATION
  // POST /api/parent/invitations/accept
  // =========================================================

  app.post(
    "/api/parent/invitations/accept",
    requireFirebaseUser,
    async (req, res) => {
      const token =
        typeof req.body?.token === "string"
          ? req.body.token.trim()
          : "";

      if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) {
        return sendError(
          res,
          400,
          "The invitation link is invalid.",
          "INVALID_GUARDIAN_INVITATION_TOKEN",
        );
      }

      try {
        const adminAuth = getFirebaseAuth();

        const parentUser = await adminAuth.getUser(
          req.user.uid,
        );

        if (
          !parentUser.email ||
          parentUser.emailVerified !== true
        ) {
          return sendError(
            res,
            403,
            "Verify the email address on the parent or guardian account before accepting this invitation.",
            "GUARDIAN_EMAIL_NOT_VERIFIED",
          );
        }

        const parentEmail = normalizeEmail(
          parentUser.email,
        );

        const tokenHash = hashInvitationToken(token);

        const db = getFirebaseDb();

        const invitationRef = db
          .collection(INVITATION_COLLECTION)
          .doc(tokenHash);

        const invitationSnapshot =
          await invitationRef.get();

        if (!invitationSnapshot.exists) {
          return sendError(
            res,
            404,
            "This invitation is invalid or has been removed.",
            "GUARDIAN_INVITATION_NOT_FOUND",
          );
        }

        const invitation = invitationSnapshot.data();

        const childUid = invitation.childUid;

        if (!childUid || childUid === req.user.uid) {
          return sendError(
            res,
            403,
            "The parent or guardian must use a separate account.",
            "GUARDIAN_ACCOUNT_MUST_BE_SEPARATE",
          );
        }

        if (
          normalizeEmail(invitation.invitedParentEmail) !==
          parentEmail
        ) {
          return sendError(
            res,
            403,
            "Sign in using the exact invited email address.",
            "GUARDIAN_EMAIL_MISMATCH",
          );
        }

        const expiry = getExpiryDate(invitation.expiresAt);

        if (!expiry || expiry.getTime() <= Date.now()) {
          return sendError(
            res,
            410,
            "This invitation has expired.",
            "GUARDIAN_INVITATION_EXPIRED",
          );
        }

        const childRelationshipRef = db
          .collection("users")
          .doc(childUid)
          .collection("guardian")
          .doc("relationship");

        const parentLinkRef = db
          .collection("users")
          .doc(req.user.uid)
          .collection("guardianLinks")
          .doc(childUid);

        await db.runTransaction(async (transaction) => {
          const [
            freshInvitation,
            existingRelationship,
          ] = await Promise.all([
            transaction.get(invitationRef),
            transaction.get(childRelationshipRef),
          ]);

          if (!freshInvitation.exists) {
            throw new Error("INVITATION_NOT_FOUND");
          }

          const freshData = freshInvitation.data();

          if (freshData.status !== "PENDING") {
            throw new Error("INVITATION_ALREADY_USED");
          }

          const freshExpiry = getExpiryDate(
            freshData.expiresAt,
          );

          if (
            !freshExpiry ||
            freshExpiry.getTime() <= Date.now()
          ) {
            throw new Error("INVITATION_EXPIRED");
          }

          if (
            normalizeEmail(freshData.invitedParentEmail) !==
              parentEmail ||
            freshData.childUid !== childUid
          ) {
            throw new Error("INVITATION_MISMATCH");
          }

          if (
            existingRelationship.exists &&
            existingRelationship.data()?.relationshipStatus !==
              "REVOKED"
          ) {
            throw new Error(
              "GUARDIAN_LINK_ALREADY_EXISTS",
            );
          }

          transaction.set(childRelationshipRef, {
            parentUid: req.user.uid,
            parentEmail,
            relationshipStatus:
              "PARENT_ACCOUNT_AUTHENTICATED",
            adultVerificationStatus: "PENDING",
            consentStatus: "PENDING",
            linkedAt: FieldValue.serverTimestamp(),
            invitationId: tokenHash,
          });

          transaction.set(parentLinkRef, {
            childUid,
            relationshipStatus:
              "PARENT_ACCOUNT_AUTHENTICATED",
            adultVerificationStatus: "PENDING",
            consentStatus: "PENDING",
            linkedAt: FieldValue.serverTimestamp(),
          });

          transaction.update(invitationRef, {
            status: "ACCEPTED",
            parentUid: req.user.uid,
            acceptedAt: FieldValue.serverTimestamp(),
          });
        });

        return res.status(200).json({
          success: true,
          status: "PARENT_ACCOUNT_AUTHENTICATED",
          adultVerificationStatus: "PENDING",
          consentStatus: "PENDING",
          message:
            "Parent account authenticated. Adult verification and explicit consent are still required.",
        });
      } catch (error) {
        const code = error?.message || "";

        const knownErrors = {
          INVITATION_NOT_FOUND: [
            404,
            "Invitation not found.",
          ],

          INVITATION_ALREADY_USED: [
            409,
            "This invitation has already been accepted.",
          ],

          INVITATION_EXPIRED: [
            410,
            "This invitation has expired.",
          ],

          INVITATION_MISMATCH: [
            403,
            "This invitation does not match this account.",
          ],

          GUARDIAN_LINK_ALREADY_EXISTS: [
            409,
            "A parent or guardian link already exists.",
          ],
        };

        if (knownErrors[code]) {
          const [status, message] = knownErrors[code];

          return sendError(
            res,
            status,
            message,
            code,
          );
        }

        console.error(
          "Parent invitation acceptance failed:",
          error?.code || error?.message,
        );

        return sendError(
          res,
          500,
          "Could not accept the parent or guardian invitation.",
          "GUARDIAN_INVITATION_ACCEPT_FAILED",
        );
      }
    },
  );

  // =========================================================
  // 3. RECORD EXPLICIT PARENT/GUARDIAN CONSENT
  // POST /api/parent/consent
  // =========================================================

  app.post(
    "/api/parent/consent",
    requireFirebaseUser,
    async (req, res) => {
      const childUid =
        typeof req.body?.childUid === "string"
          ? req.body.childUid.trim()
          : "";

      const consent = req.body?.consent;

      if (
        !childUid ||
        childUid.length > 128 ||
        childUid === req.user.uid
      ) {
        return sendError(
          res,
          400,
          "A valid child account is required.",
          "INVALID_CHILD_ACCOUNT",
        );
      }

      if (consent !== true) {
        return sendError(
          res,
          400,
          "Explicit parent or guardian consent is required.",
          "EXPLICIT_CONSENT_REQUIRED",
        );
      }

      try {
        const parentUid = req.user.uid;

        // Recheck the current Firebase account.
        const parentUser = await getFirebaseAuth().getUser(
          parentUid,
        );

        if (
          !parentUser.email ||
          parentUser.emailVerified !== true
        ) {
          return sendError(
            res,
            403,
            "Verify the parent or guardian email address before providing consent.",
            "GUARDIAN_EMAIL_NOT_VERIFIED",
          );
        }

        const parentEmail = normalizeEmail(
          parentUser.email,
        );

        const db = getFirebaseDb();

        const childRelationshipRef = db
          .collection("users")
          .doc(childUid)
          .collection("guardian")
          .doc("relationship");

        const parentLinkRef = db
          .collection("users")
          .doc(parentUid)
          .collection("guardianLinks")
          .doc(childUid);

        let alreadyGranted = false;

        await db.runTransaction(async (transaction) => {
          const [
            relationshipSnapshot,
            parentLinkSnapshot,
          ] = await Promise.all([
            transaction.get(childRelationshipRef),
            transaction.get(parentLinkRef),
          ]);

          if (
            !relationshipSnapshot.exists ||
            !parentLinkSnapshot.exists
          ) {
            throw new Error(
              "GUARDIAN_RELATIONSHIP_NOT_FOUND",
            );
          }

          const relationship =
            relationshipSnapshot.data();

          const parentLink = parentLinkSnapshot.data();

          // Verify that both Firestore records belong
          // to the currently authenticated parent.
          if (
            relationship.parentUid !== parentUid ||
            parentLink.childUid !== childUid ||
            normalizeEmail(relationship.parentEmail) !==
              parentEmail
          ) {
            throw new Error(
              "GUARDIAN_RELATIONSHIP_MISMATCH",
            );
          }

          if (
            relationship.relationshipStatus === "REVOKED" ||
            parentLink.relationshipStatus === "REVOKED"
          ) {
            throw new Error(
              "GUARDIAN_RELATIONSHIP_REVOKED",
            );
          }

          // Adult verification must be independently completed.
          // Firebase sign-in alone is not proof of adulthood.
          if (
            relationship.adultVerificationStatus !==
              "VERIFIED" ||
            parentLink.adultVerificationStatus !==
              "VERIFIED"
          ) {
            throw new Error(
              "GUARDIAN_ADULT_VERIFICATION_REQUIRED",
            );
          }

          if (
            relationship.consentStatus === "GRANTED" &&
            parentLink.consentStatus === "GRANTED"
          ) {
            alreadyGranted = true;
            return;
          }

          const consentRecord = {
            consentStatus: "GRANTED",
            consentAt: FieldValue.serverTimestamp(),
            consentVersion: GUARDIAN_CONSENT_VERSION,
            consentByUid: parentUid,
          };

          transaction.update(
            childRelationshipRef,
            consentRecord,
          );

          transaction.update(
            parentLinkRef,
            consentRecord,
          );
        });

        return res.status(200).json({
          success: true,
          consentStatus: "GRANTED",
          adultVerificationStatus: "VERIFIED",
          alreadyGranted,
          message: alreadyGranted
            ? "Parent or guardian consent was already recorded."
            : "Parent or guardian consent recorded successfully.",
        });
      } catch (error) {
        const code = error?.message || "";

        const knownErrors = {
          GUARDIAN_RELATIONSHIP_NOT_FOUND: [
            404,
            "The parent-child relationship could not be found.",
          ],

          GUARDIAN_RELATIONSHIP_MISMATCH: [
            403,
            "This parent account is not authorized for this child account.",
          ],

          GUARDIAN_RELATIONSHIP_REVOKED: [
            403,
            "This parent or guardian relationship is no longer active.",
          ],

          GUARDIAN_ADULT_VERIFICATION_REQUIRED: [
            409,
            "Independent adult verification must be completed before consent can be recorded.",
          ],
        };

        if (knownErrors[code]) {
          const [status, message] = knownErrors[code];

          return sendError(
            res,
            status,
            message,
            code,
          );
        }

        console.error(
          "Parent consent recording failed:",
          error?.code || error?.message,
        );

        return sendError(
          res,
          500,
          "Could not record parent or guardian consent.",
          "GUARDIAN_CONSENT_FAILED",
        );
      }
    },
  );

  // =========================================================
  // 4. GET CHILD'S PARENT/GUARDIAN RELATIONSHIP
  // GET /api/parent/relationship
  // =========================================================

  app.get(
    "/api/parent/relationship",
    requireFirebaseUser,
    async (req, res) => {
      try {
        const relationshipRef = getFirebaseDb()
          .collection("users")
          .doc(req.user.uid)
          .collection("guardian")
          .doc("relationship");

        const snapshot = await relationshipRef.get();

        if (!snapshot.exists) {
          return res.status(200).json({
            success: true,
            linked: false,
            relationship: null,
          });
        }

        const value = snapshot.data();

        return res.status(200).json({
          success: true,
          linked: value.relationshipStatus !== "REVOKED",
          relationship: {
            parentEmail: value.parentEmail || null,
            relationshipStatus:
              value.relationshipStatus || "UNKNOWN",
            adultVerificationStatus:
              value.adultVerificationStatus || "PENDING",
            consentStatus:
              value.consentStatus || "PENDING",
            linkedAt:
              value.linkedAt?.toDate?.()?.toISOString?.() ||
              null,
            consentAt:
              value.consentAt?.toDate?.()?.toISOString?.() ||
              null,
          },
        });
      } catch (error) {
        console.error(
          "Parent relationship lookup failed:",
          error?.code || error?.message,
        );

        return sendError(
          res,
          500,
          "Could not load the parent or guardian link.",
          "GUARDIAN_RELATIONSHIP_LOAD_FAILED",
        );
      }
    },
  );
}

module.exports = registerGuardianAuthRoutes;
