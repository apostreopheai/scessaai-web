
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

  const credentialsPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS;

  if (!credentialsPath) {
    throw new Error(
      "GOOGLE_APPLICATION_CREDENTIALS is not configured."
    );
  }

  const serviceAccount = JSON.parse(
    readFileSync(credentialsPath, "utf8")
  );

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
    credential: cert(serviceAccount),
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
