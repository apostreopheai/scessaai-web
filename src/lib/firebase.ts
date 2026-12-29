"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import { getStorage } from "firebase/storage";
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

const firebaseApp = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

export const auth = getAuth(firebaseApp);

/*
 * Keep the Firebase session across browser restarts.
 *
 * This means:
 * Login once
 * ↓
 * close browser
 * ↓
 * open website again
 * ↓
 * Firebase restores the same account
 */
let persistencePromise: Promise<void> | null = null;

export function ensureAuthPersistence(): Promise<void> {
  if (!persistencePromise) {
    persistencePromise = setPersistence(
      auth,
      browserLocalPersistence,
    );
  }

  return persistencePromise;
}

export function getFirebaseStorage() {
  const configuredBucket = firebaseApp.options.storageBucket;
  if (typeof configuredBucket !== "string" || !configuredBucket.trim()) {
    throw new Error(
      "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is missing from the Firebase app configuration. Set it to the exact bucket name shown in Firebase Console > Storage, then rebuild and redeploy the frontend."
    );
  }

  // Let the SDK resolve the bucket from the same Firebase app configuration
  // used by Firebase Auth. This avoids accidentally creating a second Storage
  // instance with a malformed gs:// URL.
  const storage = getStorage(firebaseApp);
  storage.maxUploadRetryTime = 120000;
  storage.maxOperationRetryTime = 120000;
  return storage;
}
