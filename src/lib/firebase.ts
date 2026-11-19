
"use client";

import { getApp, getApps, initializeApp } from "firebase/app";

import {
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const requiredConfig = [
  "apiKey",
  "authDomain",
  "projectId",
  "appId",
] as const;

for (const key of requiredConfig) {
  if (!firebaseConfig[key]) {
    throw new Error(
      `Firebase Client configuration is missing: ${key}`
    );
  }
}

const firebaseApp = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

export const auth = getAuth(firebaseApp);

console.log("Firebase Client Config Check:", {
  projectId: firebaseApp.options.projectId,
  authDomain: firebaseApp.options.authDomain,
  apiKeyLength: firebaseApp.options.apiKey?.length,
  apiKeyStartsWithAIza:
    firebaseApp.options.apiKey?.startsWith("AIza"),
  appIdPresent: Boolean(firebaseApp.options.appId),
});

/*
 * Keep the Firebase session across browser restarts.
 *
 * Login once
 * Close browser
 * Open website again
 * Firebase restores the same account
 */

let persistencePromise: Promise<void> | null = null;

export function ensureAuthPersistence(): Promise<void> {
  if (!persistencePromise) {
    persistencePromise = setPersistence(
      auth,
      browserLocalPersistence
    );
  }

  return persistencePromise;
}
