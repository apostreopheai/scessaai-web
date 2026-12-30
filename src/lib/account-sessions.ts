import { getIdToken, type User } from "firebase/auth";

const STORAGE_PREFIX = "scessa-account-session-v1";

export type AccountSession = {
  id: string;
  authProvider: string;
  deviceLabel: string;
  platform: string;
  trusted: boolean;
  status: "active" | "revoked" | "expired";
  issuedAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
};

export type AccountSessionsPayload = {
  success: boolean;
  currentSessionId: string;
  activeCount: number;
  sessions: AccountSession[];
};

type ApiErrorPayload = {
  error?: string;
  message?: string;
  code?: string;
};

function storageKey(uid: string, authAppName: string): string {
  return `${STORAGE_PREFIX}:${encodeURIComponent(authAppName || "[DEFAULT]")}:${uid}`;
}

function readStoredValue(key: string): string | null {
  try {
    const value = window.localStorage.getItem(key);
    if (value) return value;
  } catch {
    // Fall back to the current tab when persistent browser storage is unavailable.
  }
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStoredValue(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
    return;
  } catch {
    // Fall back to a tab-scoped reference. The Firebase Auth session remains separate.
  }
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    throw new Error("Browser storage is unavailable. Scessa cannot keep this device session safely.");
  }
}

export function getAccountSessionReference(
  uid: string,
  authAppName: string,
): string | null {
  if (typeof window === "undefined" || !uid) return null;
  return readStoredValue(storageKey(uid, authAppName));
}

export function clearAccountSessionReference(
  uid: string,
  authAppName: string,
): void {
  if (typeof window === "undefined" || !uid) return;
  const key = storageKey(uid, authAppName);
  try { window.localStorage.removeItem(key); } catch { /* Continue with tab storage. */ }
  try { window.sessionStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
}

function createSessionReference(): string {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function detectDeviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? "Microsoft Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua) && !/Chromium\//.test(ua)
          ? "Google Chrome"
          : /Safari\//.test(ua) && !/Chrome\//.test(ua)
            ? "Safari"
            : "Web browser";
  const os = /Windows NT/.test(ua)
    ? "Windows"
    : /Mac OS X/.test(ua)
      ? "macOS"
      : /Android/.test(ua)
        ? "Android"
        : /iPhone|iPad|iPod/.test(ua)
          ? "iOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "device";
  return `${browser} on ${os}`.slice(0, 120);
}

function detectPlatform(): string {
  const platform = typeof navigator.platform === "string" ? navigator.platform : "";
  if (platform) return platform.slice(0, 40);
  const ua = navigator.userAgent;
  if (/Android/.test(ua)) return "Android";
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  return "Web";
}

async function readPayload<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as T & ApiErrorPayload;
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || `Request failed (${response.status}).`) as Error & { code?: string };
    error.code = payload.code;
    throw error;
  }
  return payload;
}

export async function ensureAccountSession(
  user: User,
  authAppName: string,
  backendUrl: string,
): Promise<AccountSession> {
  if (typeof window === "undefined") {
    throw new Error("Account sessions can only be prepared in a browser.");
  }

  const key = storageKey(user.uid, authAppName);
  const existingReference = readStoredValue(key);
  const sessionReference = existingReference || createSessionReference();
  const token = await getIdToken(user);
  const response = await fetch(`${backendUrl}/api/auth/sessions`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "X-Scessa-Session": sessionReference,
    },
    body: JSON.stringify({
      deviceLabel: detectDeviceLabel(),
      platform: detectPlatform(),
    }),
    cache: "no-store",
  });

  try {
    const payload = await readPayload<{ success: boolean; session: AccountSession }>(response);
    writeStoredValue(key, sessionReference);
    return payload.session;
  } catch (error) {
    const code = (error as Error & { code?: string }).code;
    if (code === "ACCOUNT_SESSION_REVOKED" || code === "ACCOUNT_SESSION_EXPIRED") {
      clearAccountSessionReference(user.uid, authAppName);
    }
    throw error;
  }
}

export async function accountSessionRequest<T>(
  user: User,
  authAppName: string,
  backendUrl: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const sessionReference = getAccountSessionReference(user.uid, authAppName);
  if (!sessionReference) {
    throw new Error("This device has no active Scessa session reference. Sign in again.");
  }
  const token = await getIdToken(user);
  const response = await fetch(`${backendUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      "X-Scessa-Session": sessionReference,
      ...(init.headers || {}),
    },
    cache: "no-store",
  });
  return readPayload<T>(response);
}
