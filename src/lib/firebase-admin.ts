
import { readFileSync } from "node:fs";

import {
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";

import { getAuth } from "firebase-admin/auth";

function parseServiceAccount(
  json: string
): Record<string, any> {
  try {
    return JSON.parse(json);
  } catch {
    throw new Error(
      "Firebase service account credentials contain invalid JSON."
    );
  }
}

function initializeFirebaseAdmin() {
  const existingApps = getApps();

  if (existingApps.length > 0) {
    return existingApps[0];
  }

  let serviceAccount: Record<string, any>;

  const base64Credentials =
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON_BASE64;

  const jsonCredentials =
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (base64Credentials) {
    const decodedJson = Buffer.from(
      base64Credentials.trim(),
      "base64"
    ).toString("utf8");

    serviceAccount = parseServiceAccount(decodedJson);
  } else if (jsonCredentials) {
    serviceAccount = parseServiceAccount(jsonCredentials);
  } else {
    const credentialsPath =
      process.env.GOOGLE_APPLICATION_CREDENTIALS;

    if (!credentialsPath) {
      throw new Error(
        "Firebase Admin credentials are not configured."
      );
    }

    try {
      serviceAccount = parseServiceAccount(
        readFileSync(credentialsPath, "utf8")
      );
    } catch {
      throw new Error(
        "Unable to read Firebase service account credentials."
      );
    }
  }

  if (
    !serviceAccount.project_id ||
    !serviceAccount.client_email ||
    !serviceAccount.private_key
  ) {
    throw new Error(
      "Firebase service account JSON is missing required credentials."
    );
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    serviceAccount.project_id;

  if (projectId !== serviceAccount.project_id) {
    throw new Error(
      "Firebase project ID does not match the service account."
    );
  }

  return initializeApp({
    credential: cert({
      projectId: serviceAccount.project_id,
      clientEmail: serviceAccount.client_email,
      privateKey: serviceAccount.private_key,
    }),
    projectId,
  });
}

const firebaseAdminApp = initializeFirebaseAdmin();

console.log("Firebase Admin Runtime Check:", {
  projectId: firebaseAdminApp.options.projectId,
  credentialType:
    firebaseAdminApp.options.credential?.constructor?.name,
});

export const adminAuth = getAuth(firebaseAdminApp);
