"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  browserLocalPersistence,
  GithubAuthProvider,
  GoogleAuthProvider,
  getAuth,
  getIdToken,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithPopup,
  setPersistence,
  signOut,
  TwitterAuthProvider,
  type Auth,
  type User,
} from "firebase/auth";
import { getApps, initializeApp } from "firebase/app";
import { auth } from "@/lib/firebase";
import ScessaLogoLoader from "@/components/scessaai-logo-loader";
import {
  clearAccountSessionReference,
  ensureAccountSession,
  getAccountSessionReference,
} from "@/lib/account-sessions";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000";
const ACTIVE_AUTH_APP_STORAGE_KEY = "scessa-active-auth-app";
const PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY = "scessa-pending-additional-auth-app";
const DEFAULT_AUTH_APP_NAME = "[DEFAULT]";
const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY || "";
const TURNSTILE_SESSION_KEY = "scessaai-turnstile-verified-at";
const TURNSTILE_SESSION_MAX_AGE_MS = 30 * 60 * 1000;
const SETTINGS_STORAGE_KEY = "scessaai-settings-sheet-v1";

const STAGE_PATHS: Partial<Record<Stage, string>> = {
  cloudflare: "/verification",
  login: "/login",
  profile: "/profile-setup",
  chat: "/chat",
};

function hasRecentTurnstileVerification(): boolean {
  // localStorage survives closing and reopening the tab. Keep the same short
  // verification lifetime, but do not force a fresh challenge on every tab.
  let verifiedAt = 0;
  try {
    const value = Number(localStorage.getItem(TURNSTILE_SESSION_KEY));
    if (Number.isFinite(value)) verifiedAt = Math.max(verifiedAt, value);
  } catch {
    // Continue with the per-tab marker when localStorage is unavailable.
  }
  try {
    const value = Number(sessionStorage.getItem(TURNSTILE_SESSION_KEY));
    if (Number.isFinite(value)) verifiedAt = Math.max(verifiedAt, value);
  } catch {
    // The local marker may still be available.
  }
  return (
    Number.isFinite(verifiedAt) &&
    verifiedAt > 0 &&
    verifiedAt <= Date.now() &&
    Date.now() - verifiedAt < TURNSTILE_SESSION_MAX_AGE_MS
  );
}

function applySavedScessaTheme(): void {
  if (typeof document === "undefined") return;
  let preference: unknown = null;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { appearanceTheme?: unknown };
      preference = parsed.appearanceTheme;
    }
  } catch {
    // Use the previously applied theme or system preference if storage is unreadable.
  }

  const existing = document.documentElement.getAttribute("data-scessaai-app-theme");
  const resolved = preference === "Dark"
    ? "Dark"
    : preference === "Light"
      ? "Light"
      : existing === "Dark" || existing === "Light"
        ? existing
        : window.matchMedia?.("(prefers-color-scheme: dark)").matches
          ? "Dark"
          : "Light";

  document.documentElement.setAttribute("data-scessaai-app-theme", resolved);
  document.documentElement.style.colorScheme = resolved === "Dark" ? "dark" : "light";
}

type Stage =
  | "checking"
  | "cloudflare"
  | "loader"
  | "login"
  | "profile"
  | "chat"
  | "error";

type AccountPayload = {
  uid?: string;
  email?: string | null;
  displayName?: string;
  username?: string;
  photoURL?: string;
};

type UserSettings = Record<string, unknown> & {
  onboarding?: {
    selfDeclaredAge?: number;
    selfDeclaredAgeAt?: string;
    [key: string]: unknown;
  };
};

type OpeningFlowRenderProps = {
  onWorkspaceReady: () => void;
};

type AppOpeningFlowProps = {
  children: (props: OpeningFlowRenderProps) => ReactNode;
};

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "light" | "dark" | "auto";
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

function getAuthForAppName(appName: string): Auth {
  if (!appName || appName === DEFAULT_AUTH_APP_NAME) return auth;
  const existingApp = getApps().find((app) => app.name === appName);
  const accountApp = existingApp ?? initializeApp(auth.app.options, appName);
  return getAuth(accountApp);
}

const ACCOUNT_SESSION_STORAGE_KEYS = [
  "scessa-added-accounts",
  "c-added-accounts",
  "clerk-added-accounts",
] as const;

function isScessaAccountAppName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value === DEFAULT_AUTH_APP_NAME || value.startsWith("scessa-account-"))
  );
}

async function resetLocalScessaAccountSessions(): Promise<void> {
  // This reset is only run when the developer explicitly opens
  // /?resetAccountSessions=1 in a non-production environment. It signs out
  // Firebase Auth sessions on this browser and clears only the app's local
  // account-session registry; it never deletes Firebase/Supabase user records.
  const appNames = new Set<string>([DEFAULT_AUTH_APP_NAME]);

  try {
    const activeAppName = localStorage.getItem(ACTIVE_AUTH_APP_STORAGE_KEY);
    if (isScessaAccountAppName(activeAppName)) appNames.add(activeAppName);

    for (const storageKey of ACCOUNT_SESSION_STORAGE_KEYS) {
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      for (const entry of parsed) {
        if (entry && typeof entry === "object" && "authAppName" in entry) {
          const appName = (entry as { authAppName?: unknown }).authAppName;
          if (isScessaAccountAppName(appName)) appNames.add(appName);
        }
      }
    }
  } catch (error) {
    console.warn("Could not read every saved Scessa account session:", error);
  }

  // Include all Scessa Firebase apps already initialized in this page.
  for (const firebaseApp of getApps()) {
    if (isScessaAccountAppName(firebaseApp.name)) appNames.add(firebaseApp.name);
  }

  const signOutResults = await Promise.allSettled(
    Array.from(appNames, (appName) => signOut(getAuthForAppName(appName))),
  );
  const failedSignOuts = signOutResults.filter((result) => result.status === "rejected");
  if (failedSignOuts.length > 0) {
    console.error(
      `Could not sign out ${failedSignOuts.length} Scessa Auth session(s).`,
      failedSignOuts,
    );
    throw new Error("Could not clear every saved Scessa login session. Check the browser console and retry.");
  }

  for (const storageKey of ACCOUNT_SESSION_STORAGE_KEYS) {
    localStorage.removeItem(storageKey);
  }
  localStorage.removeItem(ACTIVE_AUTH_APP_STORAGE_KEY);
  try {
    localStorage.removeItem(TURNSTILE_SESSION_KEY);
    sessionStorage.removeItem(TURNSTILE_SESSION_KEY);
  } catch {
    // The Firebase sessions and local account registry are already cleared.
  }
}

function waitForInitialAuthUser(authInstance: Auth): Promise<User | null> {
  return new Promise((resolve, reject) => {
    let unsubscribe: (() => void) | undefined;
    unsubscribe = onAuthStateChanged(
      authInstance,
      (currentUser) => {
        unsubscribe?.();
        resolve(currentUser);
      },
      (error) => {
        unsubscribe?.();
        reject(error);
      },
    );
  });
}

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    message?: string;
  };
  if (!response.ok) {
    throw new Error(
      payload.error || payload.message || `Request failed (${response.status}).`,
    );
  }
  return payload;
}

async function preloadLoaderLogo(): Promise<void> {
  if (typeof window === "undefined") return;
  await new Promise<void>((resolve) => {
    const image = new window.Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    const darkTheme = document.documentElement.getAttribute("data-scessaai-app-theme") === "Dark";
    image.src = darkTheme ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg";
    if (image.complete) resolve();
  });
}

function LogoLoader({
  label = "Loading Scessa",
  fading = false,
}: {
  label?: string;
  fading?: boolean;
}) {
  const darkTheme = typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-scessaai-app-theme") === "Dark";

  return (
    <div
      className={`scessa-opening-loader fixed inset-0 z-[500] flex items-center justify-center ${darkTheme ? "bg-[#09090b] text-neutral-200" : "bg-[#fafafa] text-neutral-700"}${fading ? " scessa-opening-loader-fading" : ""}`}
    >
      <ScessaLogoLoader theme={darkTheme ? "Dark" : "Light"} label={label} size={76} />
      <style jsx>{`
        .scessa-opening-loader { animation: openingFadeIn 180ms ease-out both; }
        .scessa-opening-loader-fading { animation: openingFadeOut 280ms ease-in both; pointer-events: none; }
        @keyframes openingFadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes openingFadeOut { from { opacity: 1; } to { opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .scessa-opening-loader { animation: none; } }
      `}</style>
    </div>
  );
}

function SpaceScene() {
  return (
    <div className="scessa-space-scene absolute inset-0 overflow-hidden" aria-hidden="true">
      <video
        className="absolute inset-0 h-full w-full object-cover"
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
      >
        <source src="/videos/space-login-background.mp4" type="video/mp4" />
      </video>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050713]/20 via-transparent to-[#050713]/10" />
      <style jsx>{`
        .scessa-space-scene {
          background:
            radial-gradient(ellipse at 60% 45%, rgba(61, 79, 131, .48), transparent 42%),
            radial-gradient(ellipse at 20% 80%, rgba(91, 38, 112, .27), transparent 38%),
            linear-gradient(145deg, #050713 0%, #0b1024 46%, #080a18 100%);
        }
      `}</style>
    </div>
  );
}

function LoginButtonSpinner() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[17px] w-[17px] animate-spin"
      fill="none"
      aria-hidden="true"
    >
      <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M12 2.7v3" opacity="1" />
        <path d="M18.58 5.42l-2.12 2.12" opacity=".88" />
        <path d="M21.3 12h-3" opacity=".76" />
        <path d="m18.58 18.58-2.12-2.12" opacity=".64" />
        <path d="M12 21.3v-3" opacity=".52" />
        <path d="m5.42 18.58 2.12-2.12" opacity=".4" />
        <path d="M2.7 12h3" opacity=".28" />
        <path d="m5.42 5.42 2.12 2.12" opacity=".16" />
      </g>
    </svg>
  );
}

function LoginProviderIcon({ provider }: { provider: "Google" | "GitHub" | "X" | "Email" }) {
  if (provider === "Google") {
    return (
      <svg viewBox="0 0 48 48" className="h-[19px] w-[19px]" aria-hidden="true">
        <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.7c3.9-3.6 6-8.8 6-15Z" />
        <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.7-5.1c-1.8 1.2-4 1.9-6.8 1.9-5.2 0-9.6-3.5-11.2-8.2H5.9v5.3A20 20 0 0 0 24 44Z" />
        <path fill="#FBBC05" d="M12.8 27.7a12 12 0 0 1 0-7.4V15H5.9a20 20 0 0 0 0 18Z" />
        <path fill="#EA4335" d="M24 12.1c3 0 5.7 1 7.8 3.1l5.9-5.9C34.1 5.9 29.5 4 24 4A20 20 0 0 0 5.9 15l6.9 5.3c1.6-4.7 6-8.2 11.2-8.2Z" />
      </svg>
    );
  }

  if (provider === "GitHub") {
    return (
      <svg viewBox="0 0 24 24" className="h-[20px] w-[20px] fill-current" aria-hidden="true">
        <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.54v-2.1c-3.1.67-3.75-1.32-3.75-1.32-.5-1.28-1.23-1.62-1.23-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15.99 1.7 2.59 1.21 3.22.93.1-.72.39-1.21.7-1.49-2.47-.28-5.07-1.23-5.07-5.48 0-1.21.43-2.2 1.15-2.97-.12-.28-.5-1.4.11-2.92 0 0 .94-.3 3.05 1.13a10.6 10.6 0 0 1 5.55 0c2.11-1.43 3.05-1.13 3.05-1.13.61 1.52.23 2.64.11 2.92.72.77 1.15 1.76 1.15 2.97 0 4.26-2.61 5.19-5.1 5.47.4.35.75 1.02.75 2.06v3.08c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
      </svg>
    );
  }

  if (provider === "X") {
    return (
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] fill-current" aria-hidden="true">
        <path d="M18.9 2H22l-6.78 7.75L23.2 22h-6.25l-4.9-7.28L5.68 22H2.53l7.25-8.29L1.8 2h6.4l4.43 6.62L18.9 2Zm-1.1 18h1.73L7.28 3.9H5.42L17.8 20Z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function AppOpeningFlow({ children }: AppOpeningFlowProps) {
  const [stage, setStage] = useState<Stage>("checking");
  const [authInstance, setAuthInstance] = useState<Auth | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountPayload | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings>({});
  const [profileName, setProfileName] = useState("");
  const [username, setUsername] = useState("");
  const [profileAge, setProfileAge] = useState("");
  const [profileError, setProfileError] = useState("");
  const [flowError, setFlowError] = useState("");
  const [loginError, setLoginError] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [loginMode, setLoginMode] = useState<"providers" | "email" | "otp">("providers");
  const [busyProvider, setBusyProvider] = useState("");
  const [providerRedirectLoading, setProviderRedirectLoading] = useState(false);
  const [isDarkTheme, setIsDarkTheme] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [cloudflareBusy, setCloudflareBusy] = useState(false);
  const [cloudflareError, setCloudflareError] = useState("");
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [workspaceLoaderFading, setWorkspaceLoaderFading] = useState(false);
  const [loaderLabel, setLoaderLabel] = useState("Loading Scessa");
  const [turnstileLoaded, setTurnstileLoaded] = useState(false);
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const flowRunRef = useRef(0);
  const authAppNameRef = useRef(DEFAULT_AUTH_APP_NAME);
  const workspaceRevealTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    applySavedScessaTheme();
    const syncTheme = () => {
      setIsDarkTheme(
        document.documentElement.getAttribute("data-scessaai-app-theme") === "Dark",
      );
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-scessaai-app-theme", "class", "style"],
    });
    return () => observer.disconnect();
  }, []);

  // Keep each onboarding screen on its own first-party URL path. The paths all
  // use the same configured domain; the native History API avoids remounting
  // the flow while Next.js still keeps the address bar in sync.
  const setFlowStage = useCallback((nextStage: Stage) => {
    setStage(nextStage);
    const nextPath = STAGE_PATHS[nextStage];
    if (typeof window === "undefined" || !nextPath) return;

    const currentUrl = new URL(window.location.href);
    if (nextStage !== "login" && nextStage !== "loader") {
      // /login?addAccount=1 is a one-time entry instruction. Keep it during
      // the branded loader, then remove it once the new account reaches
      // Profile Setup or ChatScreen so future refreshes restore the session.
      currentUrl.searchParams.delete("addAccount");
      currentUrl.searchParams.delete("resetAccountSessions");
    }
    const nextHref = `${nextPath}${currentUrl.search}${currentUrl.hash}`;
    const currentHref = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
    if (currentHref !== nextHref) {
      window.history.replaceState(window.history.state, "", nextHref);
    }
  }, []);

  const authenticatedRequest = useCallback(
    async <T,>(user: User, path: string, init?: RequestInit): Promise<T> => {
      const token = await getIdToken(user);
      const response = await fetch(`${BACKEND_URL}${path}`, {
        ...init,
        headers: {
          Accept: "application/json",
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
          Authorization: `Bearer ${token}`,
          "X-Scessa-Session": getAccountSessionReference(
            user.uid,
            authAppNameRef.current,
          ) || "",
          ...(init?.headers || {}),
        },
        cache: "no-store",
      });
      return readJson<T>(response);
    },
    [],
  );

  const loadSignedInAccount = useCallback(
    async (user: User, instance: Auth) => {
      const flowId = ++flowRunRef.current;
      const selectedAppName = instance.app.name || DEFAULT_AUTH_APP_NAME;
      authAppNameRef.current = selectedAppName;
      try {
        localStorage.setItem(ACTIVE_AUTH_APP_STORAGE_KEY, selectedAppName);
        sessionStorage.removeItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY);
      } catch {
        // Firebase Auth persistence remains authoritative if browser storage is unavailable.
      }
      setCurrentUser(user);
      setAuthInstance(instance);
      setWorkspaceReady(false);
      setWorkspaceLoaderFading(false);
      if (workspaceRevealTimerRef.current !== null) {
        window.clearTimeout(workspaceRevealTimerRef.current);
        workspaceRevealTimerRef.current = null;
      }
      setFlowError("");
      setLoaderLabel("Preparing your Scessa workspace");
      setFlowStage("loader");

      try {
        let token = await getIdToken(user);

        // New Firebase sign-ins need a server-side identity + product-membership
        // bootstrap before the account/settings endpoints can resolve them.
        // Older backend deployments may not expose this route yet; in that case
        // existing mapped accounts can still continue, while new unmapped users
        // receive the explicit database-mapping error below.
        const bootstrapResponse = await fetch(`${BACKEND_URL}/api/auth/bootstrap`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          cache: "no-store",
        });
        if (bootstrapResponse.status !== 404) {
          const bootstrapPayload = await readJson<{ success?: boolean }>(bootstrapResponse);
          if (!bootstrapPayload.success) {
            throw new Error("Could not prepare your Scessa database account.");
          }
        }

        const roleResponse = await fetch(`${BACKEND_URL}/api/auth/supabase-role`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          cache: "no-store",
        });
        const rolePayload = await readJson<{
          success?: boolean;
          role?: string;
          tokenRefreshRequired?: boolean;
        }>(roleResponse);
        if (!rolePayload.success || rolePayload.role !== "authenticated") {
          throw new Error("Could not prepare your secure account session.");
        }
        if (rolePayload.tokenRefreshRequired) token = await getIdToken(user, true);

        // Register or refresh this browser's independently persisted Firebase
        // account session before any account/settings API request is made.
        await ensureAccountSession(user, selectedAppName, BACKEND_URL);

        const [accountPayload, settingsPayload] = await Promise.all([
          authenticatedRequest<{ success: boolean; account: AccountPayload }>(user, "/api/account"),
          authenticatedRequest<{ success: boolean; settings: UserSettings }>(user, "/api/settings"),
        ]);

        if (flowId !== flowRunRef.current) return;
        if (!accountPayload.success || !accountPayload.account) {
          throw new Error("Your Scessa account profile could not be loaded.");
        }
        const nextAccount = accountPayload.account;
        const nextSettings = settingsPayload.settings || {};
        const savedAge = Number(nextSettings.onboarding?.selfDeclaredAge);
        const hasValidAge = Number.isInteger(savedAge) && savedAge >= 16 && savedAge <= 120;
        setAccount(nextAccount);
        setUserSettings(nextSettings);
        setProfileName(nextAccount.displayName || user.displayName || "");
        setUsername((nextAccount.username || "").replace(/^@/, ""));
        setProfileAge(Number.isFinite(savedAge) ? String(savedAge) : "");

        const hasProfile = Boolean(
          nextAccount.displayName?.trim() &&
          nextAccount.username?.trim() &&
          hasValidAge,
        );
        if (!hasProfile) {
          setProfileError("");
          setFlowStage("profile");
          return;
        }

        // The profile's self-declared age is saved with settings. No separate
        // age-verification page or timed grace period is part of this flow.
        setFlowStage("chat");
      } catch (error) {
        if (flowId !== flowRunRef.current) return;
        const sessionErrorCode = (error as Error & { code?: string })?.code;
        if (
          sessionErrorCode === "ACCOUNT_SESSION_REVOKED" ||
          sessionErrorCode === "ACCOUNT_SESSION_EXPIRED"
        ) {
          clearAccountSessionReference(user.uid, selectedAppName);
          try {
            const rawAccounts = localStorage.getItem("scessa-added-accounts");
            const parsed: unknown = rawAccounts ? JSON.parse(rawAccounts) : [];
            const remaining = Array.isArray(parsed)
              ? parsed.filter(
                  (entry) =>
                    Boolean(entry) &&
                    typeof entry === "object" &&
                    (entry as { uid?: unknown }).uid !== user.uid,
                )
              : [];
            localStorage.setItem("scessa-added-accounts", JSON.stringify(remaining));
          } catch {
            // The account is still signed out even when local storage is unavailable.
          }
          await signOut(instance).catch(() => undefined);
          setCurrentUser(null);
          setAccount(null);
          setUserSettings({});
          setLoginError("This device session ended. Sign in again to continue.");
          setFlowStage("login");
          return;
        }
        console.error("Scessa startup data load failed:", error);
        setFlowError(
          error instanceof Error
            ? error.message
            : "Could not load your Scessa account. Check your connection and retry.",
        );
        setFlowStage("error");
      }
    },
    [authenticatedRequest, setFlowStage],
  );

  // ChatWorkspace notifies this root flow after the selected Firebase account
  // signs out. Returning to /login here keeps the other named Firebase Auth
  // sessions persisted and does not force another Cloudflare challenge.
  useEffect(() => {
    const handleAppLogout = (event: Event) => {
      const detail = (event as CustomEvent<{ authAppName?: string }>).detail;
      const appName =
        typeof detail?.authAppName === "string" && detail.authAppName
          ? detail.authAppName
          : authAppNameRef.current;
      const selectedAuth = getAuthForAppName(appName);

      authAppNameRef.current = appName;
      setAuthInstance(selectedAuth);
      setCurrentUser(null);
      setAccount(null);
      setUserSettings({});
      setWorkspaceReady(false);
      setWorkspaceLoaderFading(false);
      setLoginError("");
      setBusyProvider("");
      setProviderRedirectLoading(false);
      setEmailBusy(false);
      setLoginMode("providers");
      setEmail("");
      setOtp("");
      setFlowError("");
      setLoaderLabel("Signing out of Scessa");
      setFlowStage("loader");
      void Promise.all([
        preloadLoaderLogo(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 520)),
      ]).then(() => setFlowStage("login"));
    };

    const handleAddAccountFlow = (event: Event) => {
      const detail = (event as CustomEvent<{ authAppName?: string }>).detail;
      const appName =
        typeof detail?.authAppName === "string" && detail.authAppName.startsWith("scessa-account-")
          ? detail.authAppName
          : "";
      if (!appName) return;

      // This signal replaces router.push()/manual refresh. Keep the one-time
      // marker in the URL so a genuine page refresh can restore this same flow.
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.set("addAccount", "1");
      window.history.replaceState(
        window.history.state,
        "",
        `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
      );
      try {
        sessionStorage.setItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY, appName);
      } catch {
        // The named Firebase Auth instance remains available in this page session.
      }

      const additionalAuth = getAuthForAppName(appName);
      authAppNameRef.current = appName;
      setAuthInstance(additionalAuth);
      setCurrentUser(null);
      setAccount(null);
      setUserSettings({});
      setWorkspaceReady(false);
      setWorkspaceLoaderFading(false);
      setLoginError("");
      setBusyProvider("");
      setProviderRedirectLoading(false);
      setEmailBusy(false);
      setLoginMode("providers");
      setEmail("");
      setOtp("");
      setFlowError("");
      setLoaderLabel("Preparing another account sign-in");
      setFlowStage("loader");
      // A bounded transition keeps this event-driven path responsive even if
      // an SVG preload is delayed by the browser cache or a network condition.
      void Promise.allSettled([
        preloadLoaderLogo(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 520)),
      ]).then(() => setFlowStage("login"));
    };

    window.addEventListener("scessaai:logout", handleAppLogout);
    window.addEventListener("scessaai:add-account", handleAddAccountFlow);
    return () => {
      window.removeEventListener("scessaai:logout", handleAppLogout);
      window.removeEventListener("scessaai:add-account", handleAddAccountFlow);
    };
  }, [setFlowStage]);

  useEffect(() => {
    let cancelled = false;
    const initializeSession = async () => {
      try {
        // One-time local development cleanup requested for this browser.
        // It is explicit and cannot run in production or on an ordinary visit.
        const resetRequested =
          process.env.NODE_ENV !== "production" &&
          new URLSearchParams(window.location.search).get("resetAccountSessions") === "1";

        if (resetRequested) {
          await resetLocalScessaAccountSessions();
          if (cancelled) return;
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("resetAccountSessions");
          window.history.replaceState(window.history.state, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
          authAppNameRef.current = DEFAULT_AUTH_APP_NAME;
          setAuthInstance(auth);
          setFlowStage("cloudflare");
          return;
        }

        const searchParams = new URLSearchParams(window.location.search);
        const isAddingAccount = searchParams.get("addAccount") === "1";

        // Add-account navigation must show the same branded logo loader before
        // the full Login page. The primary account session remains untouched.
        if (isAddingAccount) {
          setLoaderLabel("Preparing another account sign-in");
          setFlowStage("loader");
        }

        // A pending secondary-account marker is not enough by itself to send
        // every future refresh back to the login screen. If a previous add-
        // account attempt was interrupted, restore that secondary session only
        // when it is actually signed in; otherwise clear the stale marker and
        // restore the currently active account below.
        if (!isAddingAccount) {
          let pendingAppName = "";
          try {
            pendingAppName = sessionStorage.getItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY) || "";
          } catch {
            // The primary Auth session remains available even if sessionStorage is blocked.
          }

          if (pendingAppName.startsWith("scessa-account-")) {
            const pendingAuth = getAuthForAppName(pendingAppName);
            await setPersistence(pendingAuth, browserLocalPersistence);
            const pendingRedirectResult = await getRedirectResult(pendingAuth);
            const pendingUser = pendingRedirectResult?.user ?? await waitForInitialAuthUser(pendingAuth);
            if (cancelled) return;
            if (pendingUser) {
              setAuthInstance(pendingAuth);
              void loadSignedInAccount(pendingUser, pendingAuth);
              return;
            }
            try {
              sessionStorage.removeItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY);
            } catch {
              // A stale marker must never override the active signed-in account.
            }
          }
        }

        if (isAddingAccount) {
          // This route is intended for adding a second account from an already
          // authenticated ChatScreen. If someone opens the query directly
          // without an existing signed-in account, keep the normal Cloudflare
          // entry protection in place.
          let hasExistingPrimarySession = false;
          let existingPrimaryUser: User | null = null;
          try {
            const activeAppName =
              localStorage.getItem(ACTIVE_AUTH_APP_STORAGE_KEY) || DEFAULT_AUTH_APP_NAME;
            const primaryAuth = getAuthForAppName(activeAppName);
            await setPersistence(primaryAuth, browserLocalPersistence);
            existingPrimaryUser = await waitForInitialAuthUser(primaryAuth);
            hasExistingPrimarySession = Boolean(existingPrimaryUser);
          } catch {
            hasExistingPrimarySession = false;
            existingPrimaryUser = null;
          }
          if (!hasExistingPrimarySession && !hasRecentTurnstileVerification()) {
            setFlowStage("cloudflare");
            return;
          }

          let pendingAppName = "";
          try {
            pendingAppName = sessionStorage.getItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY) || "";
          } catch {
            // A new named Auth instance can still be created for this page visit.
          }

          if (!pendingAppName || !pendingAppName.startsWith("scessa-account-")) {
            const suffix =
              typeof window.crypto?.randomUUID === "function"
                ? window.crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            pendingAppName = `scessa-account-${suffix}`;
            try {
              sessionStorage.setItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY, pendingAppName);
            } catch {
              // The active page can still use this in-memory named Auth instance.
            }
          }

          // Guard direct /login?addAccount=1 navigation as well as the UI button.
          try {
            const saved = JSON.parse(localStorage.getItem("scessa-added-accounts") || "[]");
            const knownAccountIds = new Set<string>(
              Array.isArray(saved)
                ? saved
                    .filter((entry) => entry && typeof entry.uid === "string")
                    .map((entry) => entry.uid as string)
                : [],
            );
            if (existingPrimaryUser?.uid) knownAccountIds.add(existingPrimaryUser.uid);
            if (knownAccountIds.size >= 2) {
              setFlowError("Scessa supports up to two accounts on this device. Log out of one of the saved accounts before adding another.");
              setFlowStage("error");
              return;
            }
          } catch {
            // The account manager in ChatWorkspace also enforces the two-account limit.
          }

          const secondaryAuth = getAuthForAppName(pendingAppName);
          authAppNameRef.current = pendingAppName;
          await setPersistence(secondaryAuth, browserLocalPersistence);
          const secondaryRedirectResult = await getRedirectResult(secondaryAuth);
          const secondaryUser = secondaryRedirectResult?.user ?? await waitForInitialAuthUser(secondaryAuth);
          if (cancelled) return;
          setAuthInstance(secondaryAuth);

          if (secondaryUser) {
            void loadSignedInAccount(secondaryUser, secondaryAuth);
          } else {
            // Adding a second account starts from the full Login page. The
            // primary account is already signed in and has passed the app's
            // opening verification, so do not show another Login Sheet or
            // restart the Cloudflare step for this account-add flow.
            setFlowStage("login");
          }
          return;
        }

        let savedAppName = DEFAULT_AUTH_APP_NAME;
        try {
          savedAppName =
            localStorage.getItem(ACTIVE_AUTH_APP_STORAGE_KEY) || DEFAULT_AUTH_APP_NAME;
        } catch {
          // Firebase Auth persistence can still restore the default session.
        }
        let selectedAuth = getAuthForAppName(savedAppName);
        authAppNameRef.current = savedAppName;
        await setPersistence(selectedAuth, browserLocalPersistence);
        const redirectResult = await getRedirectResult(selectedAuth);
        let initialUser = redirectResult?.user ?? await waitForInitialAuthUser(selectedAuth);
        if (cancelled) return;

        // If the last-selected account was signed out or an old session pointer
        // was left behind, recover another still-authenticated saved account
        // instead of incorrectly showing Login. This never signs out or deletes
        // any of the other Firebase sessions.
        if (!initialUser) {
          try {
            const rawAccounts = localStorage.getItem("scessa-added-accounts");
            const parsedAccounts: unknown = rawAccounts ? JSON.parse(rawAccounts) : [];
            const entries = Array.isArray(parsedAccounts) ? parsedAccounts : [];
            const candidateApps = new Map<string, string>();

            for (const entry of entries) {
              if (!entry || typeof entry !== "object") continue;
              const savedEntry = entry as { uid?: unknown; authAppName?: unknown };
              if (typeof savedEntry.uid !== "string" || !savedEntry.uid) continue;
              const candidateName = isScessaAccountAppName(savedEntry.authAppName)
                ? savedEntry.authAppName
                : DEFAULT_AUTH_APP_NAME;
              if (candidateName !== savedAppName && !candidateApps.has(candidateName)) {
                candidateApps.set(candidateName, savedEntry.uid);
              }
            }

            for (const [candidateName, expectedUid] of candidateApps) {
              const candidateAuth = getAuthForAppName(candidateName);
              await setPersistence(candidateAuth, browserLocalPersistence);
              const candidateUser = await waitForInitialAuthUser(candidateAuth);
              if (cancelled) return;
              if (candidateUser?.uid === expectedUid) {
                selectedAuth = candidateAuth;
                initialUser = candidateUser;
                savedAppName = candidateName;
                authAppNameRef.current = candidateName;
                break;
              }
            }
          } catch (error) {
            console.warn("Could not restore another saved Scessa account session:", error);
          }
        }

        if (cancelled) return;
        setAuthInstance(selectedAuth);
        if (initialUser) {
          try {
            localStorage.setItem(ACTIVE_AUTH_APP_STORAGE_KEY, savedAppName);
          } catch {
            // Auth's own persisted session remains the source of truth.
          }
          void loadSignedInAccount(initialUser, selectedAuth);
        } else if (hasRecentTurnstileVerification()) {
          setFlowStage("login");
        } else {
          setFlowStage("cloudflare");
        }
      } catch (error) {
        if (cancelled) return;
        console.error("Scessa authentication session initialization failed:", error);
        setFlowError("Scessa could not restore your login session. Please retry.");
        setFlowStage("error");
      }
    };
    void initializeSession();
    return () => {
      cancelled = true;
      flowRunRef.current += 1;
      if (turnstileWidgetIdRef.current && window.turnstile) {
        window.turnstile.remove(turnstileWidgetIdRef.current);
      }
    };
  }, [loadSignedInAccount, setFlowStage]);

  const verifyTurnstile = useCallback(async (token: string) => {
    if (cloudflareBusy) return;
    setCloudflareBusy(true);
    setCloudflareError("");
    try {
      const response = await fetch("/api/turnstile/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ token }),
        cache: "no-store",
      });
      const payload = await readJson<{ success?: boolean }>(response);
      if (!payload.success) throw new Error("Cloudflare could not verify this browser.");
      if (window.turnstile && turnstileWidgetIdRef.current) {
        window.turnstile.remove(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = null;
      }
      try {
        const verifiedAt = String(Date.now());
        localStorage.setItem(TURNSTILE_SESSION_KEY, verifiedAt);
        sessionStorage.setItem(TURNSTILE_SESSION_KEY, verifiedAt);
      } catch {
        // The current verified flow can continue even when browser storage is unavailable.
      }
      setLoaderLabel("Preparing your sign-in");
      setFlowStage("loader");
      // Keep the animated badge loader visibly on screen after successful
      // verification while the logo and backend readiness check complete.
      // The short minimum prevents a fast local response from skipping the
      // transition visually; it does not delay or replace either real check.
      await Promise.allSettled([
        preloadLoaderLogo(),
        fetch(`${BACKEND_URL}/api/health`, { cache: "no-store" }),
        new Promise<void>((resolve) => window.setTimeout(resolve, 900)),
      ]);
      setFlowStage("login");
    } catch (error) {
      setCloudflareError(
        error instanceof Error ? error.message : "Verification failed. Please try again.",
      );
      if (window.turnstile && turnstileWidgetIdRef.current) {
        window.turnstile.remove(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = null;
      }
      const container = turnstileContainerRef.current;
      if (container) container.innerHTML = "";
      setTurnstileLoaded(false);
    } finally {
      setCloudflareBusy(false);
    }
  }, [cloudflareBusy, setFlowStage]);

  useEffect(() => {
    if (stage !== "cloudflare" || !TURNSTILE_SITE_KEY) return;
    const scriptId = "scessaai-cloudflare-turnstile";
    const renderWidget = () => {
      if (!window.turnstile || !turnstileContainerRef.current || turnstileWidgetIdRef.current) return;
      const widgetId = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        theme: isDarkTheme ? "dark" : "light",
        callback: (token: string) => {
          void verifyTurnstile(token);
        },
        "expired-callback": () => setCloudflareError("Verification expired. Please complete it again."),
        "error-callback": () => setCloudflareError("Cloudflare verification could not load. Check your connection."),
      });
      turnstileWidgetIdRef.current = widgetId;
    };
    const existing = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (window.turnstile) {
      setTurnstileLoaded(true);
      renderWidget();
      return;
    }
    if (existing) {
      existing.addEventListener("load", renderWidget, { once: true });
      return () => existing.removeEventListener("load", renderWidget);
    }
    const script = document.createElement("script");
    script.id = scriptId;
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      setTurnstileLoaded(true);
      renderWidget();
    };
    script.onerror = () => setCloudflareError("Cloudflare verification could not load. Check your connection.");
    document.head.appendChild(script);
    return () => {
      script.onload = null;
    };
    // verifyTurnstile is stable through useCallback and stage gates this effect.
  }, [stage, turnstileLoaded, verifyTurnstile, isDarkTheme]);



  const completeSignIn = useCallback(
    async (signedInUser: User) => {
      const selectedAuth = authInstance || getAuthForAppName(authAppNameRef.current);
      const appName = selectedAuth.app.name || DEFAULT_AUTH_APP_NAME;
      authAppNameRef.current = appName;
      try {
        localStorage.setItem(ACTIVE_AUTH_APP_STORAGE_KEY, appName);
      } catch {
        // Firebase Auth persistence remains authoritative if storage is unavailable.
      }
      await loadSignedInAccount(signedInUser, selectedAuth);
    },
    [authInstance, loadSignedInAccount],
  );

  const handleProviderSignIn = async (providerName: "Google" | "GitHub" | "X") => {
    if (busyProvider || !authInstance) return;

    setBusyProvider(providerName);
    setLoginError("");

    try {
      const provider =
        providerName === "Google"
          ? new GoogleAuthProvider()
          : providerName === "GitHub"
            ? new GithubAuthProvider()
            : new TwitterAuthProvider();

      // Ask Google to show its own account chooser rather than relying on a
      // previously selected Google identity.
      if (providerName === "Google") {
        provider.setCustomParameters({ prompt: "select_account" });
      }

      // Auth persistence is already configured when this Auth instance is
      // selected during app initialization (including named account sessions).
      // Start the popup immediately in the click handler so the browser does
      // not treat it as an unsolicited popup after an awaited operation.
      const popupRequest = signInWithPopup(authInstance, provider);
      setProviderRedirectLoading(true);

      const credential = await popupRequest;
      setProviderRedirectLoading(false);
      await completeSignIn(credential.user);
    } catch (error) {
      setProviderRedirectLoading(false);
      setBusyProvider("");
      setLoginError(
        error instanceof Error
          ? error.message
          : `${providerName} sign-in failed. Please try again.`,
      );
    }
  };

  const sendEmailCode = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setLoginError("Enter a valid email address.");
      return;
    }
    setEmailBusy(true);
    setLoginError("");
    try {
      const response = await fetch("/api/auth/email/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      await readJson<{ success: boolean; message?: string }>(response);
      setEmail(normalizedEmail);
      setOtp("");
      setLoginMode("otp");
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Unable to send the verification code.");
    } finally {
      setEmailBusy(false);
    }
  };

  const verifyEmailCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) {
      setLoginError("Enter the 6-digit verification code.");
      return;
    }
    if (!authInstance) return;
    setEmailBusy(true);
    setLoginError("");
    try {
      const response = await fetch("/api/auth/email/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), code: otp.trim() }),
      });
      const payload = await readJson<{ success: boolean; token?: string; message?: string }>(response);
      if (!payload.token) throw new Error("Authentication token was not returned.");
      await setPersistence(authInstance, browserLocalPersistence);
      const credential = await signInWithCustomToken(authInstance, payload.token);
      await completeSignIn(credential.user);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Email verification failed.");
    } finally {
      setEmailBusy(false);
    }
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!currentUser || profileBusy) return;

    const cleanName = profileName.trim();
    const cleanUsername = username.trim().replace(/^@/, "").toLowerCase();
    const cleanAge = Number(profileAge);

    if (!cleanName || cleanName.length > 80) {
      setProfileError("Your name must contain 1 to 80 characters.");
      return;
    }
    if (!/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
      setProfileError("Username must be 3–20 characters and use only letters, numbers, or underscores.");
      return;
    }
    if (!/^\d{1,3}$/.test(profileAge) || !Number.isInteger(cleanAge) || cleanAge < 16 || cleanAge > 120) {
      setProfileError("Enter a valid age from 16 to 120 to continue.");
      return;
    }

    setProfileBusy(true);
    setProfileError("");
    try {
      const nextSettings: UserSettings = {
        ...userSettings,
        onboarding: {
          ...(userSettings.onboarding || {}),
          selfDeclaredAge: cleanAge,
          selfDeclaredAgeAt: new Date().toISOString(),
        },
      };

      // Save the age in the existing per-user settings record. This is a
      // self-declared age value, not a provider-verified identity check.
      const settingsPayload = await authenticatedRequest<{
        success: boolean;
        settings?: UserSettings;
      }>(currentUser, "/api/settings", {
        method: "PUT",
        body: JSON.stringify({ settings: nextSettings }),
      });
      if (!settingsPayload.success) {
        throw new Error("Could not save your age. Please try again.");
      }

      const accountPayload = await authenticatedRequest<{
        success: boolean;
        account: AccountPayload;
      }>(currentUser, "/api/account", {
        method: "PATCH",
        body: JSON.stringify({ displayName: cleanName, username: cleanUsername }),
      });
      if (!accountPayload.success || !accountPayload.account) {
        throw new Error("Could not save your profile. Please try again.");
      }

      setAccount(accountPayload.account);
      setUserSettings(settingsPayload.settings || nextSettings);
      setProfileName(cleanName);
      setUsername(cleanUsername);
      setProfileAge(String(cleanAge));
      setLoaderLabel("Opening your workspace");
      setWorkspaceReady(false);
      setWorkspaceLoaderFading(false);
      // Show the app loader immediately after the profile save succeeds.
      // Keep it visible briefly while the logo is ready, then mount ChatScreen.
      setFlowStage("loader");
      await Promise.all([
        preloadLoaderLogo(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 650)),
      ]);
      setFlowStage("chat");
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? error.message
          : "Could not save your profile. Please try again.",
      );
    } finally {
      setProfileBusy(false);
    }
  };

  const retryStartup = () => {
    if (currentUser && authInstance) {
      void loadSignedInAccount(currentUser, authInstance);
      return;
    }
    setFlowError("");
    if (window.location.pathname !== "/") {
      window.history.replaceState(window.history.state, "", "/");
    }
    setFlowStage("checking");
    window.location.reload();
  };

  const markWorkspaceReady = useCallback(() => {
    if (stage !== "chat" || workspaceReady || workspaceRevealTimerRef.current !== null) return;
    setWorkspaceLoaderFading(true);
    workspaceRevealTimerRef.current = window.setTimeout(() => {
      setWorkspaceReady(true);
      setWorkspaceLoaderFading(false);
      workspaceRevealTimerRef.current = null;
    }, 280);
  }, [stage, workspaceReady]);

  useEffect(() => {
    return () => {
      if (workspaceRevealTimerRef.current !== null) {
        window.clearTimeout(workspaceRevealTimerRef.current);
      }
    };
  }, []);

  if (stage === "checking") {
    return <LogoLoader label="Verifying your Scessa sign-in" />;
  }

  if (stage === "loader" || stage === "chat") {
    const addingAccount =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("addAccount") === "1";
    const mountWorkspace = stage === "chat" || (stage === "loader" && !addingAccount);
    const showLoader = stage === "loader" || !workspaceReady;

    return (
      <div className="fixed inset-0 h-dvh w-full overflow-hidden">
        {/* Keep the normal ChatWorkspace mounted under the opening loader so
            its Firebase observer completes before the loader is removed. During
            an add-account sign-in, wait until the new Auth instance is selected. */}
        <div
          className="fixed inset-0 h-full w-full"
          style={{
            visibility: stage === "chat" ? "visible" : "hidden",
            opacity: stage === "chat" ? 1 : 0,
            pointerEvents: stage === "chat" ? "auto" : "none",
          }}
          aria-hidden={stage !== "chat"}
        >
          {mountWorkspace ? children({ onWorkspaceReady: markWorkspaceReady }) : null}
        </div>
        {showLoader && (
          <LogoLoader
            label={stage === "loader" ? loaderLabel : "Loading Scessa"}
            fading={stage === "chat" && workspaceLoaderFading}
          />
        )}
      </div>
    );
  }

  if (stage === "error") {
    return (
      <div className="fixed inset-0 z-[500] flex items-center justify-center bg-[#fafafa] px-6 text-neutral-900">
        <div className="w-full max-w-[420px] text-center">
          <Image src="/icons/scessa-logo-black.svg" alt="Scessa" width={58} height={58} className="mx-auto" unoptimized />
          <h1 className="mt-6 text-[23px] font-semibold tracking-tight">Unable to open Scessa</h1>
          <p className="mt-3 text-sm leading-6 text-neutral-500">{flowError}</p>
          <button type="button" onClick={retryStartup} className="mt-7 h-11 rounded-full bg-black px-7 text-sm font-medium text-white transition hover:bg-neutral-800">Retry</button>
        </div>
      </div>
    );
  }

  if (stage === "cloudflare") {
    return (
      <main
        className={`fixed inset-0 z-[500] flex min-h-[100dvh] flex-col overflow-y-auto px-6 ${isDarkTheme ? "bg-[#090a0d] text-neutral-100" : "bg-[#fafafa] text-neutral-900"}`}
      >
        <header className="flex w-full shrink-0 items-center py-6 md:px-5 md:py-7">
          <a href="/" aria-label="Scessa home" className="inline-flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-4">
            <Image src={isDarkTheme ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"} alt="Scessa" width={34} height={34} unoptimized draggable={false} />
            <span className={`text-[19px] font-semibold tracking-[-0.045em] ${isDarkTheme ? "text-neutral-300" : "text-neutral-950"}`}>
              Scessa
            </span>
          </a>
        </header>

        <section className="flex flex-1 items-center justify-center py-8">
          <div className={`w-full max-w-[430px] rounded-[28px] border px-7 py-9 text-center shadow-[0_24px_80px_rgba(0,0,0,.06)] sm:px-9 sm:py-10 ${isDarkTheme ? "border-neutral-800 bg-[#111317]" : "border-neutral-200 bg-white"}`}>
            <div className="mx-auto flex justify-center">
              <Image src={isDarkTheme ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"} alt="Scessa" width={62} height={62} unoptimized draggable={false} />
            </div>
            <h1 className={`mt-5 text-[23px] font-semibold tracking-tight ${isDarkTheme ? "text-neutral-100" : "text-neutral-950"}`}>
              Verify your browser
            </h1>
            <p className={`mx-auto mt-2 max-w-[320px] text-sm leading-6 ${isDarkTheme ? "text-neutral-400" : "text-neutral-500"}`}>
              Complete Cloudflare verification to continue to Scessa.
            </p>
            {!TURNSTILE_SITE_KEY ? (
              <p className={`mt-6 rounded-2xl px-4 py-3 text-left text-xs leading-5 ${isDarkTheme ? "bg-amber-950/40 text-amber-200" : "bg-amber-50 text-amber-800"}`}>
                Cloudflare Turnstile is not configured. Add the site key and secret key to the environment before enabling sign-in.
              </p>
            ) : (
              <div className="mt-7 flex min-h-[66px] justify-center" ref={turnstileContainerRef} />
            )}
            {cloudflareBusy && (
              <p className={`mt-3 text-xs ${isDarkTheme ? "text-neutral-400" : "text-neutral-500"}`}>Verifying…</p>
            )}
            {cloudflareError && (
              <div className="mt-4">
                <p role="alert" className="text-sm text-red-500">{cloudflareError}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className={`mt-3 rounded-full border px-4 py-2 text-[12px] font-medium transition ${isDarkTheme ? "border-neutral-700 text-neutral-300 hover:bg-neutral-800" : "border-neutral-200 text-neutral-700 hover:bg-neutral-50"}`}
                >
                  Reload verification
                </button>
              </div>
            )}
          </div>
        </section>

        <footer className="w-full shrink-0 pb-6 pt-3 md:pb-7">
          <div className="mx-auto flex w-full max-w-[420px] flex-col items-center">
            <Image src={isDarkTheme ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"} alt="Scessa" width={30} height={30} unoptimized draggable={false} />
            <nav aria-label="Legal links" className={`mt-3 flex w-full items-center justify-between px-1 text-[11px] font-medium ${isDarkTheme ? "text-neutral-500" : "text-neutral-500"}`}>
              <a href="/privacy-policy" className={`rounded-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${isDarkTheme ? "hover:text-neutral-200" : "hover:text-neutral-900"}`}>
                Privacy Policy
              </a>
              <a href="/terms-of-service" className={`rounded-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${isDarkTheme ? "hover:text-neutral-200" : "hover:text-neutral-900"}`}>
                Terms of Service
              </a>
            </nav>
          </div>
        </footer>
      </main>
    );
  }

  if (stage === "login") {
    const panelClass = isDarkTheme
      ? "bg-[#090a0d] text-neutral-100 shadow-[8px_0_30px_rgba(0,0,0,0.24)]"
      : "bg-[#f3f3f3] text-neutral-950 shadow-[8px_0_26px_rgba(0,0,0,0.035)]";
    const providerButtonClass = isDarkTheme
      ? "border-neutral-800 bg-[#111214] text-neutral-400 hover:bg-[#191a1e] hover:text-neutral-200"
      : "border-neutral-200 bg-white text-neutral-900 hover:bg-neutral-50";
    const brandTextClass = isDarkTheme ? "text-neutral-400" : "text-neutral-950";
    const secondaryTextClass = isDarkTheme ? "text-neutral-400" : "text-neutral-500";
    return (
      <>
        <main className={`scessaai-login-page fixed inset-0 z-[500] flex min-h-[100dvh] flex-col md:flex-row md:overflow-hidden ${isDarkTheme ? "bg-[#050608] text-neutral-100" : "bg-white text-neutral-950"}`}>
          <div className="relative mx-3 mt-3 h-[23dvh] min-h-[150px] max-h-[240px] w-[calc(100%-24px)] shrink-0 overflow-hidden rounded-[24px] md:hidden">
            <SpaceScene />
          </div>
          <section className={`scessaai-login-panel relative z-10 flex min-h-0 w-full flex-1 shrink-0 flex-col justify-center overflow-y-auto rounded-r-[28px] rounded-l-none px-7 py-8 md:w-[440px] md:flex-none md:rounded-r-[30px] md:rounded-l-none md:px-10 md:py-9 lg:w-[470px] xl:w-[500px] ${panelClass}`}>
            <div className="mx-auto w-full max-w-[360px]">
              <div className="mb-10 flex items-center gap-3">
                <Image src={isDarkTheme ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"} alt="Scessa" width={42} height={42} unoptimized draggable={false} />
                <span className={`text-[21px] font-semibold tracking-[-0.04em] ${brandTextClass}`}>Scessa</span>
              </div>
              <div className="mb-8">
                <h1 className={`text-[30px] font-semibold tracking-[-0.045em] ${isDarkTheme ? "text-neutral-100" : "text-neutral-950"}`}>Welcome to Scessa</h1>
                <p className={`mt-2 text-[14px] leading-6 ${secondaryTextClass}`}>Sign in or create your account to continue.</p>
              </div>

              {loginMode === "providers" && (
                <div className="space-y-3">
                  {(["Google", "GitHub", "X"] as const).map((providerName) => (
                    <button
                      key={providerName}
                      type="button"
                      onClick={() => void handleProviderSignIn(providerName)}
                      disabled={Boolean(busyProvider)}
                      className={`relative flex h-[50px] w-full items-center justify-center rounded-full border text-[14px] font-medium transition disabled:cursor-wait disabled:opacity-60 ${providerButtonClass}`}
                    >
                      <span className="absolute left-5 flex h-5 w-5 items-center justify-center">
                        {busyProvider === providerName ? <LoginButtonSpinner /> : <LoginProviderIcon provider={providerName} />}
                      </span>
                      <span>{busyProvider === providerName ? `Opening ${providerName}…` : `Continue with ${providerName}`}</span>
                    </button>
                  ))}
                  <div className="flex items-center gap-3 py-2">
                    <span className={`h-px flex-1 ${isDarkTheme ? "bg-neutral-800" : "bg-neutral-200"}`} />
                    <span className={`text-[11px] font-semibold tracking-[.16em] ${isDarkTheme ? "text-neutral-500" : "text-neutral-400"}`}>OR</span>
                    <span className={`h-px flex-1 ${isDarkTheme ? "bg-neutral-800" : "bg-neutral-200"}`} />
                  </div>
                  <button
                    type="button"
                    onClick={() => { setLoginError(""); setLoginMode("email"); }}
                    className={`relative flex h-[50px] w-full items-center justify-center rounded-full border text-[14px] font-medium transition ${providerButtonClass}`}
                  >
                    <span className="absolute left-5 flex h-5 w-5 items-center justify-center"><LoginProviderIcon provider="Email" /></span>
                    <span>Continue with Email</span>
                  </button>
                </div>
              )}

              {loginMode === "email" && (
                <form onSubmit={sendEmailCode} className="space-y-4">
                  <label className={`block text-[13px] font-medium ${isDarkTheme ? "text-neutral-300" : "text-neutral-700"}`} htmlFor="scessa-login-email">Email address</label>
                  <input id="scessa-login-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className={`h-[50px] w-full rounded-2xl border px-4 text-[14px] outline-none transition focus:border-neutral-500 ${isDarkTheme ? "border-neutral-800 bg-[#111214] text-neutral-100 placeholder:text-neutral-600" : "border-neutral-200 bg-white text-neutral-950"}`} />
                  <button type="submit" disabled={emailBusy} className={`flex h-[50px] w-full items-center justify-center gap-2 rounded-full border text-[14px] font-medium transition disabled:opacity-60 ${providerButtonClass}`}>{emailBusy && <LoginButtonSpinner />}{emailBusy ? "Sending code…" : "Send verification code"}</button>
                  <button type="button" onClick={() => { setLoginMode("providers"); setLoginError(""); }} className={`w-full py-2 text-[13px] ${secondaryTextClass} ${isDarkTheme ? "hover:text-neutral-200" : "hover:text-neutral-900"}`}>Back to sign-in options</button>
                </form>
              )}

              {loginMode === "otp" && (
                <form onSubmit={verifyEmailCode} className="space-y-4">
                  <p className={`text-[13px] leading-5 ${secondaryTextClass}`}>Enter the 6-digit code sent to <span className={`font-medium ${isDarkTheme ? "text-neutral-200" : "text-neutral-800"}`}>{email}</span>.</p>
                  <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" className={`h-[56px] w-full rounded-2xl border px-4 text-center text-[21px] tracking-[.35em] outline-none focus:border-neutral-500 ${isDarkTheme ? "border-neutral-800 bg-[#111214] text-neutral-100 placeholder:text-neutral-600" : "border-neutral-200 bg-white text-neutral-950"}`} />
                  <button type="submit" disabled={emailBusy || otp.length !== 6} className={`flex h-[50px] w-full items-center justify-center gap-2 rounded-full border text-[14px] font-medium transition disabled:opacity-50 ${providerButtonClass}`}>{emailBusy && <LoginButtonSpinner />}{emailBusy ? "Verifying…" : "Verify and continue"}</button>
                  <button type="button" onClick={() => void sendEmailCode()} disabled={emailBusy} className={`w-full py-1 text-[13px] disabled:opacity-50 ${secondaryTextClass} ${isDarkTheme ? "hover:text-neutral-200" : "hover:text-neutral-900"}`}>Resend code</button>
                  <button type="button" onClick={() => { setLoginMode("email"); setOtp(""); setLoginError(""); }} className={`w-full text-[13px] ${secondaryTextClass} ${isDarkTheme ? "hover:text-neutral-200" : "hover:text-neutral-900"}`}>Change email</button>
                </form>
              )}

              {loginError && <p role="alert" className="mt-5 rounded-xl bg-red-500/10 px-4 py-3 text-[13px] leading-5 text-red-500">{loginError}</p>}
              <p className={`mt-8 text-[11px] leading-5 ${isDarkTheme ? "text-neutral-600" : "text-neutral-400"}`}>By continuing, you agree to the Scessa Terms of Service and Privacy Policy.</p>
            </div>
          </section>

          <section className="relative hidden min-w-0 flex-1 overflow-hidden md:block">
            <SpaceScene />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[#050713]/80 via-[#050713]/20 to-transparent px-12 pb-12 pt-36 text-white">
              <p className="text-[11px] font-semibold uppercase tracking-[.24em] text-white/50">Explore beyond the ordinary</p>
              <h2 className="mt-3 max-w-[600px] text-[clamp(30px,4vw,54px)] font-medium leading-[1.05] tracking-[-.045em]">A wider space for ideas.</h2>
              <p className="mt-4 max-w-[430px] text-[14px] leading-6 text-white/65">Think, create, learn and build with Scessa.</p>
            </div>
          </section>
        </main>
        {providerRedirectLoading && (
          <LogoLoader label={`Opening ${busyProvider || "provider"} sign-in`} />
        )}
      </>
    );
  }

  if (stage === "profile") {
    return (
      <main className="fixed inset-0 z-[500] flex items-center justify-center overflow-y-auto bg-[#fafafa] px-5 py-10 text-neutral-950">
        <div className="w-full max-w-[440px] rounded-[30px] border border-neutral-200 bg-white px-7 py-9 shadow-[0_22px_70px_rgba(0,0,0,.06)] sm:px-10">
          <Image src="/icons/scessa-logo-black.svg" alt="Scessa" width={54} height={54} className="mx-auto" unoptimized draggable={false} />
          <h1 className="mt-6 text-center text-[27px] font-semibold tracking-[-.04em]">Set up your profile</h1>
          <p className="mt-2 text-center text-[13px] leading-6 text-neutral-500">Choose your name, username and age to finish setting up your profile.</p>
          <form onSubmit={saveProfile} className="mt-8 space-y-5">
            <div>
              <label htmlFor="scessa-profile-name" className="mb-2 block text-[13px] font-medium text-neutral-700">Your name</label>
              <input id="scessa-profile-name" type="text" autoComplete="name" required maxLength={80} value={profileName} onChange={(event) => setProfileName(event.target.value)} placeholder="Name" className="h-[51px] w-full rounded-2xl border border-neutral-200 bg-white px-4 text-[14px] outline-none transition focus:border-neutral-500" />
            </div>
            <div>
              <label htmlFor="scessa-profile-username" className="mb-2 block text-[13px] font-medium text-neutral-700">Username</label>
              <div className="flex h-[51px] items-center rounded-2xl border border-neutral-200 bg-white px-4 focus-within:border-neutral-500">
                <span className="mr-1 text-[14px] text-neutral-400">@</span>
                <input id="scessa-profile-username" type="text" autoComplete="username" required maxLength={20} value={username} onChange={(event) => setUsername(event.target.value.replace(/^@/, "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20))} placeholder="yourusername" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-neutral-300" />
              </div>
              <p className="mt-2 text-[11px] leading-5 text-neutral-400">Your unique identity for finding friends, invitations and AI conference chats. Use 3–20 letters, numbers or underscores.</p>
            </div>
            <div>
              <label htmlFor="scessa-profile-age" className="mb-2 block text-[13px] font-medium text-neutral-700">Your age</label>
              <input
                id="scessa-profile-age"
                type="number"
                inputMode="numeric"
                min={16}
                max={120}
                step={1}
                required
                value={profileAge}
                onChange={(event) => setProfileAge(event.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
                placeholder="Age in years"
                className="h-[51px] w-full rounded-2xl border border-neutral-200 bg-white px-4 text-[14px] outline-none transition focus:border-neutral-500"
              />
              <p className="mt-2 text-[11px] leading-5 text-neutral-400">Enter your age in years. Scessa’s stated minimum age is 16.</p>
            </div>
            {profileError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[13px] leading-5 text-red-700">{profileError}</p>}
            <button type="submit" disabled={profileBusy} className="h-[51px] w-full rounded-full bg-neutral-950 text-[14px] font-medium text-white transition hover:bg-neutral-800 disabled:opacity-60">{profileBusy ? "Saving profile…" : "Continue"}</button>
          </form>
        </div>
      </main>
    );
  }

  return <LogoLoader />;
}