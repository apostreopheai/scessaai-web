
import { readFileSync } from "node:fs";

import {
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";

import { getAuth } from "firebase-admin/auth";

function initializeFirebaseAdmin() {
  const existingApps = getApps();

  if (existingApps.length > 0) {
    return existingApps[0];
  }

  let serviceAccount: Record<string, any>;

  // Vercel / production: read credentials from environment variable.
  const serviceAccountJson =
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (serviceAccountJson) {
    try {
      serviceAccount = JSON.parse(serviceAccountJson);
    } catch {
      throw new Error(
        "FIREBASE_SERVICE_ACCOUNT_JSON contains invalid JSON."
      );
    }
  } else {
    // Local development: read credentials from the JSON file path.
    const credentialsPath =
      process.env.GOOGLE_APPLICATION_CREDENTIALS;

    if (!credentialsPath) {
      throw new Error(
        "Firebase Admin credentials are not configured."
      );
    }

    try {
      serviceAccount = JSON.parse(
        readFileSync(credentialsPath, "utf8")
      );
    } catch {
      throw new Error(
        "Unable to read or parse Firebase service account JSON."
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
