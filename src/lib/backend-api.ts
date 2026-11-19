"use client";

import {
  onAuthStateChanged,
  type Unsubscribe,
  type User,
} from "firebase/auth";

import {
  auth,
  ensureAuthPersistence,
} from "@/lib/firebase";

export class BackendApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly payload: unknown,
  ) {
    super(message);
    this.name = "BackendApiError";
  }
}

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL?.replace(/\/+$/, "");

function waitForAuthUser(): Promise<User | null> {
  return new Promise((resolve, reject) => {
    let unsubscribe: Unsubscribe = () => {};

    unsubscribe = onAuthStateChanged(
      auth,
      (user) => {
        unsubscribe();
        resolve(user);
      },
      (error) => {
        unsubscribe();
        reject(error);
      },
    );
  });
}

async function getFirebaseIdToken(): Promise<string> {
  await ensureAuthPersistence();

  const user = auth.currentUser ?? await waitForAuthUser();

  if (!user) {
    throw new Error(
      "Please sign in before accessing this service.",
    );
  }

  return user.getIdToken();
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function backendRequest<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (!BACKEND_URL) {
    throw new Error(
      "Backend URL is not configured. Check NEXT_PUBLIC_BACKEND_URL.",
    );
  }

  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("Invalid backend API path.");
  }

  const token = await getFirebaseIdToken();

  const headers = new Headers(options.headers);

  headers.set("Accept", "application/json");
  headers.set("Authorization", `Bearer ${token}`);

  const isFormData =
    typeof FormData !== "undefined" &&
    options.body instanceof FormData;

  if (options.body != null && !isFormData) {
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
  }

  const response = await fetch(
    `${BACKEND_URL}${path}`,
    {
      ...options,
      headers,
      cache: options.cache ?? "no-store",
    },
  );

  const raw = await response.text();

  let payload: unknown = null;

  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = { message: raw };
    }
  }

  const unsuccessful =
    isRecord(payload) && payload.success === false;

  if (!response.ok || unsuccessful) {
    const message =
      isRecord(payload) &&
      typeof payload.message === "string"
        ? payload.message
        : isRecord(payload) &&
            typeof payload.error === "string"
          ? payload.error
          : `Backend request failed (${response.status}).`;

    throw new BackendApiError(
      message,
      response.status,
      payload,
    );
  }

  return payload as T;
}