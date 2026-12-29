"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { User } from "firebase/auth";
import { auth } from "@/lib/firebase";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
const BACKEND_URL = (
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000"
).replace(/\/+$/, "");

export const CHAT_ATTACHMENTS_BUCKET = "chat-attachments";

const supabaseClientsByUid = new Map<string, SupabaseClient>();
const supabaseUsersByUid = new Map<string, User>();
const roleSetupByUid = new Map<string, Promise<void>>();

function requireSupabaseConfiguration() {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    throw new Error(
      "Supabase configuration is missing. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local, then restart the Next.js development server.",
    );
  }

  return {
    url: SUPABASE_URL,
    publishableKey: SUPABASE_PUBLISHABLE_KEY,
  };
}

/**
 * Ensures this Firebase user has Supabase's required `authenticated` claim.
 * The backend verifies the Firebase ID token before adding the claim.
 * A forced token refresh is required before the updated claim reaches Supabase.
 */
async function ensureSupabaseRole(user: User): Promise<void> {
  const existingTask = roleSetupByUid.get(user.uid);
  if (existingTask) {
    await existingTask;
    return;
  }

  const setupTask = (async () => {
    const currentToken = await user.getIdTokenResult();

    if (currentToken.claims.role === "authenticated") {
      return;
    }

    const response = await fetch(`${BACKEND_URL}/api/auth/supabase-role`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${currentToken.token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });

    const payload = (await response.json().catch(() => null)) as
      | { success?: boolean; role?: string; error?: string }
      | null;

    if (!response.ok || !payload?.success || payload.role !== "authenticated") {
      throw new Error(
        payload?.error ||
          `Could not prepare Supabase access (HTTP ${response.status}).`,
      );
    }

    const refreshedToken = await user.getIdToken(true);
    const refreshedClaims = await user.getIdTokenResult();

    if (
      !refreshedToken ||
      refreshedClaims.claims.role !== "authenticated"
    ) {
      throw new Error(
        "Firebase did not return the Supabase authenticated role after token refresh. Sign out and sign in again, then retry.",
      );
    }
  })();

  roleSetupByUid.set(user.uid, setupTask);

  try {
    await setupTask;
  } catch (error) {
    roleSetupByUid.delete(user.uid);
    throw error;
  }
}

/**
 * Returns a Firebase ID token that has the Supabase authenticated role.
 * Pass the active named-app Firebase User so account switching stays isolated.
 */
export async function getSupabaseAccessToken(
  suppliedUser?: User | null,
): Promise<string> {
  const user = suppliedUser ?? auth.currentUser;
  if (!user) {
    throw new Error("Sign in before accessing Supabase Storage.");
  }

  await ensureSupabaseRole(user);
  return user.getIdToken();
}

/**
 * Returns the resumable-upload endpoint and public key.
 * Supabase recommends the direct storage hostname for TUS uploads.
 */
export function getSupabaseStorageConfig() {
  const { url, publishableKey } = requireSupabaseConfiguration();
  const parsedUrl = new URL(url);
  const hostname = parsedUrl.hostname.toLowerCase();

  const storageHostname = hostname.endsWith(".supabase.co")
    ? `${hostname.slice(0, -".supabase.co".length)}.storage.supabase.co`
    : hostname;

  return {
    bucket: CHAT_ATTACHMENTS_BUCKET,
    endpoint: `${parsedUrl.protocol}//${storageHostname}/storage/v1/upload/resumable`,
    publishableKey,
  };
}

/**
 * Returns a browser Supabase client authenticated by the supplied Firebase user.
 * Do not call supabase.auth.* on this client; Firebase remains the source of truth
 * for sign-in and sign-out.
 */
export function getSupabaseClient(
  suppliedUser?: User | null,
): SupabaseClient {
  if (typeof window === "undefined") {
    throw new Error("Supabase browser client can only be used in the browser.");
  }

  const { url, publishableKey } = requireSupabaseConfiguration();
  const user = suppliedUser ?? auth.currentUser;
  if (!user?.uid) {
    throw new Error("Sign in before accessing Supabase.");
  }

  // Refresh the User object for this UID before reusing its cached client.
  // This matters when the same account signs out and signs back in.
  supabaseUsersByUid.set(user.uid, user);

  const existingClient = supabaseClientsByUid.get(user.uid);
  if (existingClient) return existingClient;

  const uid = user.uid;
  const client = createClient(url, publishableKey, {
    accessToken: async () => {
      const currentUser = supabaseUsersByUid.get(uid);
      return getSupabaseAccessToken(currentUser);
    },
  });

  supabaseClientsByUid.set(uid, client);
  return client;
}

/**
 * Deletes both the private Storage object and its metadata row.
 * The path is validated before any request is made.
 */
export async function deleteSupabaseChatAttachment(
  user: User,
  storagePath: string,
): Promise<void> {
  const ownedPrefix = `${user.uid}/chat-uploads/`;

  if (!storagePath.startsWith(ownedPrefix)) {
    throw new Error("You can only delete your own uploaded files.");
  }

  const supabase = getSupabaseClient(user);

  const { error: storageError } = await supabase.storage
    .from(CHAT_ATTACHMENTS_BUCKET)
    .remove([storagePath]);

  if (storageError) {
    throw storageError;
  }

  const { error: metadataError } = await supabase
    .from("chat_attachments")
    .delete()
    .eq("user_id", user.uid)
    .eq("storage_path", storagePath);

  if (metadataError) {
    throw metadataError;
  }
}

export default getSupabaseClient;
