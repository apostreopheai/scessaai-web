"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Clock3,
  Laptop,
  LogIn,
  LogOut,
  Monitor,
  Smartphone,
  Tablet,
} from "lucide-react";
import {
  getIdToken,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import {
  accountSessionRequest,
  clearAccountSessionReference,
  ensureAccountSession,
  type AccountSession,
  type AccountSessionsPayload,
} from "@/lib/account-sessions";

const BACKEND_URL = (
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === "production"
    ? "https://scessaai-backend.vercel.app"
    : "http://localhost:4000")
).replace(/\/$/, "");

type SecurityPanelProps = {
  user: User | null;
  authAppName: string;
  activeAuth: Auth | null;
  dark: boolean;
  accent: string;
};


const DEFAULT_AUTH_APP_NAME = "[DEFAULT]";
const ACTIVE_AUTH_APP_STORAGE_KEY = "scessa-active-auth-app";
const SAVED_ACCOUNTS_STORAGE_KEY = "scessa-added-accounts";
const MAX_SAVED_ACCOUNTS = 2;

type StoredAccount = {
  uid: string;
  providerId: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  authAppName?: string;
};

function readSavedAccounts(): StoredAccount[] {
  try {
    const raw = window.localStorage.getItem(SAVED_ACCOUNTS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is StoredAccount =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as StoredAccount).uid === "string" &&
        Boolean((entry as StoredAccount).uid),
    );
  } catch {
    return [];
  }
}

function writeSavedAccounts(accounts: StoredAccount[]): void {
  try {
    window.localStorage.setItem(
      SAVED_ACCOUNTS_STORAGE_KEY,
      JSON.stringify(accounts.slice(0, MAX_SAVED_ACCOUNTS)),
    );
  } catch {
    // Firebase Auth persistence remains the source of truth if storage is unavailable.
  }
}

function removeSavedAccount(uid: string): StoredAccount[] {
  const remaining = readSavedAccounts().filter((account) => account.uid !== uid);
  const nextAccount = remaining[0];
  const nextActiveName = nextAccount
    ? nextAccount.authAppName || (
        auth.currentUser?.uid === nextAccount.uid
          ? DEFAULT_AUTH_APP_NAME
          : `scessa-account-${nextAccount.uid}`
      )
    : DEFAULT_AUTH_APP_NAME;
  if (nextAccount && !nextAccount.authAppName) {
    remaining[0] = { ...nextAccount, authAppName: nextActiveName };
  }
  writeSavedAccounts(remaining);
  try {
    window.localStorage.setItem(ACTIVE_AUTH_APP_STORAGE_KEY, nextActiveName);
  } catch {
    // The next app opening can still recover the remaining saved account.
  }
  return remaining;
}

function ArcSpinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`animate-spin ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.22" />
      <path
        d="M12 3a9 9 0 0 1 9 9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Unknown";

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function GoogleLogo() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-label="Google"
      role="img"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44c-.28 1.42-1.07 2.62-2.26 3.42v2.8h3.66c2.14-1.97 3.65-4.87 3.65-8.25z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.08 7.95-2.93l-3.66-2.8c-1.02.68-2.32 1.08-4.29 1.08-3.3 0-6.1-2.23-7.1-5.22H1.12v2.9C3.09 21.12 7.23 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M4.9 14.13a7.2 7.2 0 0 1 0-4.26v-2.9H1.12a12 12 0 0 0 0 10.06z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.36.61 4.61 1.8l3.43-3.43C17.95 1.17 15.24 0 12 0 7.23 0 3.09 2.88 1.12 7l3.78 2.87c1-2.99 3.8-5.12 7.1-5.12z"
      />
    </svg>
  );
}

function SpokeSpinner({
  className = "h-7 w-7",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={`animate-spin ${className}`}
      fill="none"
      aria-hidden="true"
    >
      {Array.from({ length: 8 }, (_, index) => {
        const angle = ((index * 45 - 90) * Math.PI) / 180;
        const innerRadius = 5;
        const outerRadius = 13;

        const x1 = 16 + Math.cos(angle) * innerRadius;
        const y1 = 16 + Math.sin(angle) * innerRadius;
        const x2 = 16 + Math.cos(angle) * outerRadius;
        const y2 = 16 + Math.sin(angle) * outerRadius;

        return (
          <line
            key={index}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            opacity={0.25 + index * 0.1}
          />
        );
      })}
    </svg>
  );
}

function DeviceIcon({ session }: { session: AccountSession }) {
  const value = `${session.deviceLabel} ${session.platform}`.toLowerCase();

  const Device = /ipad|tablet/.test(value)
    ? Tablet
    : /android|iphone|ipod|ios|mobile/.test(value)
      ? Smartphone
      : /windows|mac|linux|chrome os|desktop/.test(value)
        ? Monitor
        : Laptop;

  return <Device className="h-5 w-5" aria-hidden="true" />;
}

function providerLabel(value: string): string {
  const providers: Record<string, string> = {
    "google.com": "Google",
    "github.com": "GitHub",
    "twitter.com": "X",
    password: "Email",
    custom: "Scessa email sign-in",
    phone: "Phone",
  };

  return providers[value] || value.replace(/\.com$/, "").replace(/[-_]/g, " ");
}

function useAccountSessionData({
  user,
  authAppName,
  activeAuth,
}: Pick<SecurityPanelProps, "user" | "authAppName" | "activeAuth">) {
  const [sessions, setSessions] = useState<AccountSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const loadSessions = useCallback(async (quiet = false) => {
    if (!user) {
      setSessions([]);
      setCurrentSessionId("");
      setLoading(false);
      return;
    }

    if (!quiet) {
      setLoading(true);
      setError("");
    }

    try {
      await ensureAccountSession(user, authAppName, BACKEND_URL);

      const payload = await accountSessionRequest<AccountSessionsPayload>(
        user,
        authAppName,
        BACKEND_URL,
        "/api/auth/sessions",
      );

      setSessions(Array.isArray(payload.sessions) ? payload.sessions : []);
      setCurrentSessionId(payload.currentSessionId || "");
    } catch (loadError) {
      const code = (loadError as Error & { code?: string })?.code;

      if (
        [
          "ACCOUNT_SESSION_REVOKED",
          "ACCOUNT_SESSION_EXPIRED",
          "ACCOUNT_SESSION_NOT_FOUND",
          "ACCOUNT_SESSION_REQUIRED",
        ].includes(code || "")
      ) {
        clearAccountSessionReference(user.uid, authAppName);
        await signOut(activeAuth || auth).catch(() => undefined);
        removeSavedAccount(user.uid);
        window.location.assign("/");
        return;
      }

      if (!quiet) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load account sessions.",
        );
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [user, authAppName, activeAuth]);

  useEffect(() => {
    void loadSessions();

    // Keep the displayed device and history data in sync automatically; there
    // is intentionally no manual reload control in either security screen.
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadSessions(true);
      }
    }, 60_000);

    return () => window.clearInterval(intervalId);
  }, [loadSessions]);

  const activeSessions = useMemo(
    () => sessions.filter((session) => session.status === "active"),
    [sessions],
  );

  const requestSignOut = async (session: AccountSession) => {
    if (!user || busyId) return;

    const current = session.id === currentSessionId || session.isCurrent;
    if (current) return;

    setBusyId(session.id);
    setError("");

    try {
      await accountSessionRequest(
        user,
        authAppName,
        BACKEND_URL,
        `/api/auth/sessions/${session.id}`,
        { method: "DELETE" },
      );

      setSessions((previous) => previous.filter((entry) => entry.id !== session.id));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not log out that device.",
      );
    } finally {
      setBusyId("");
    }
  };

  const signOutEverywhere = async () => {
    if (!user || busyId) return;

    setBusyId("all");
    setError("");

    try {
      await accountSessionRequest(
        user,
        authAppName,
        BACKEND_URL,
        "/api/auth/sessions/revoke-all",
        { method: "POST", body: JSON.stringify({}) },
      );

      clearAccountSessionReference(user.uid, authAppName);
      await signOut(activeAuth || auth);
      removeSavedAccount(user.uid);
      window.location.assign("/");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not log out of every session.",
      );
    } finally {
      setBusyId("");
    }
  };

  return {
    sessions,
    currentSessionId,
    activeSessions,
    loading,
    busyId,
    error,
    requestSignOut,
    signOutEverywhere,
  };
}

function SessionMessage({
  error,
  dark,
}: {
  error: string;
  dark: boolean;
}) {
  if (!error) return null;

  return (
    <div
      role="alert"
      className={`rounded-[15px] border px-4 py-3 text-[12px] leading-5 ${
        dark
          ? "border-red-400/20 bg-red-400/10 text-red-200"
          : "border-red-200 bg-red-50 text-red-700"
      }`}
    >
      {error}
    </div>
  );
}

function getDeviceTitle(session: AccountSession): string {
  const label = (session.deviceLabel || "Scessa Web").trim();
  const [browser] = label.split(/\s+on\s+/i);
  return browser || label || "Scessa Web";
}

function getDeviceDetails(session: AccountSession): string {
  const source = `${session.deviceLabel || ""} ${session.platform || ""}`;
  const lower = source.toLowerCase();
  const isTablet = /ipad|tablet/.test(lower);
  const isPhone = !isTablet && /android|iphone|ipod|ios|mobile/.test(lower);
  const type = isTablet ? "Tablet" : isPhone ? "Phone" : "Computer";
  const osMatch = (session.deviceLabel || "").match(/\s+on\s+(.+)$/i);
  const os = osMatch?.[1] || session.platform || "Device";
  return `${type} · ${os} · ${formatDate(session.lastSeenAt)}`;
}

export function AccountSessionsPanel(props: SecurityPanelProps) {
  const { user, authAppName, activeAuth, dark, accent } = props;
  const {
    activeSessions,
    currentSessionId,
    loading,
    busyId,
    error,
    requestSignOut,
    signOutEverywhere,
  } = useAccountSessionData({ user, authAppName, activeAuth });

  const muted = dark ? "text-neutral-400" : "text-neutral-500";
  const divider = dark ? "border-white/15" : "border-neutral-200";
  const isGoogleAccount = Boolean(
    user?.providerData.some((provider) => provider.providerId === "google.com"),
  );

  return (
    <div className="space-y-5">
      {user && (
        <div className="flex min-w-0 items-center justify-between gap-4 py-1">
          <div className="min-w-0">
            <p className={`text-[11px] ${muted}`}>Signed in as</p>
            <div className="mt-1 flex min-w-0 items-center gap-2">
              {isGoogleAccount && <GoogleLogo />}
              <p className="truncate text-[13px] font-medium">
                {user.email || user.displayName || "Scessa account"}
              </p>
            </div>
          </div>
          <p className={`shrink-0 text-[11px] ${muted}`}>
            {activeSessions.length} active device{activeSessions.length === 1 ? "" : "s"}
          </p>
        </div>
      )}

      <SessionMessage error={error} dark={dark} />

      <section aria-label="Active sessions" className="min-w-0">
        <div className={`border-b pb-3 ${divider}`}>
          <h4 className="text-[14px] font-semibold">Active sessions</h4>
        </div>

        {loading ? (
          <div
            role="status"
            className={`flex min-h-[160px] flex-col items-center justify-center gap-3 text-[12px] ${muted}`}
          >
            <SpokeSpinner className="h-8 w-8" />
            <span>Loading devices…</span>
          </div>
        ) : activeSessions.length === 0 ? (
          <div className={`py-10 text-center text-[12px] ${muted}`}>
            No active devices found.
          </div>
        ) : (
          <div>
            {activeSessions.map((session) => {
              const isCurrent =
                session.id === currentSessionId || session.isCurrent;

              return (
                <article
                  key={session.id}
                  className={`flex min-w-0 items-center gap-3 border-b py-3.5 ${divider}`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center">
                    <DeviceIcon session={session} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <h5 className="truncate text-[13px] font-semibold">
                      {getDeviceTitle(session)}
                    </h5>
                    <p className={`mt-1 break-words text-[11px] leading-4 ${muted}`}>
                      {getDeviceDetails(session)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    {isCurrent && (
                      <span className={`whitespace-nowrap text-[10px] sm:text-[11px] ${muted}`}>
                        Current session
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void requestSignOut(session)}
                      disabled={isCurrent || busyId !== ""}
                      className={`inline-flex h-9 min-w-[76px] cursor-pointer items-center justify-center gap-2 rounded-full px-3.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                        dark
                          ? "bg-neutral-900 text-neutral-100 hover:bg-neutral-800"
                          : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200"
                      }`}
                    >
                      {busyId === session.id ? (
                        <ArcSpinner className="h-3.5 w-3.5" />
                      ) : (
                        "Log out"
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <div className={`flex flex-col gap-4 border-t pt-5 sm:flex-row sm:items-center sm:justify-between ${divider}`}>
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold">Log out of all sessions</h4>
          <p className={`mt-1 max-w-[560px] text-[11px] leading-5 ${muted}`}>
            Log out of all active sessions across all devices, including this session.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void signOutEverywhere()}
          disabled={loading || busyId !== "" || activeSessions.length === 0}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 self-start rounded-full bg-red-600 px-4 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40 sm:self-center"
        >
          {busyId === "all" ? <ArcSpinner className="h-4 w-4" /> : "Log out all"}
        </button>
      </div>

      <span className="sr-only" style={{ color: accent }}>
        Account session management
      </span>
    </div>
  );
}

type LoginHistoryEvent = {
  id: string;
  at: string;
  kind: "login" | "logout" | "expired";
  session: AccountSession;
};

function formatHistoryDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function formatHistoryTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown time";
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function LoginHistoryPanel(props: SecurityPanelProps) {
  const { user, authAppName, activeAuth, dark } = props;
  const { sessions, loading, error } = useAccountSessionData({
    user,
    authAppName,
    activeAuth,
  });

  const muted = dark ? "text-neutral-400" : "text-neutral-500";
  const divider = dark ? "border-white/15" : "border-neutral-200";
  const isGoogleAccount = Boolean(
    user?.providerData.some((provider) => provider.providerId === "google.com"),
  );

  const groupedHistory = useMemo(() => {
    const events: LoginHistoryEvent[] = [];

    for (const session of sessions) {
      if (session.issuedAt) {
        events.push({
          id: `${session.id}:login`,
          at: session.issuedAt,
          kind: "login",
          session,
        });
      }

      if (session.revokedAt) {
        events.push({
          id: `${session.id}:logout`,
          at: session.revokedAt,
          kind: "logout",
          session,
        });
      } else if (session.status === "expired" && session.expiresAt) {
        events.push({
          id: `${session.id}:expired`,
          at: session.expiresAt,
          kind: "expired",
          session,
        });
      }
    }

    events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

    const groups = new Map<string, LoginHistoryEvent[]>();
    for (const event of events) {
      const key = formatHistoryDate(event.at);
      const group = groups.get(key) || [];
      group.push(event);
      groups.set(key, group);
    }

    return Array.from(groups.entries()).map(([date, items]) => ({ date, items }));
  }, [sessions]);

  return (
    <div className="space-y-5">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold">Login History</h3>
        <p className={`mt-1 text-[12px] leading-5 ${muted}`}>
          Review sign-in and sign-out activity for this account.
        </p>
        {user && (
          <div className="mt-2 flex min-w-0 items-center gap-2">
            {isGoogleAccount && <GoogleLogo />}
            <span className={`truncate text-[11px] font-medium ${muted}`}>
              {user.email || user.displayName || "Current account"}
            </span>
          </div>
        )}
      </div>

      <SessionMessage error={error} dark={dark} />

      {loading ? (
        <div
          role="status"
          className={`flex min-h-[150px] flex-col items-center justify-center gap-3 text-[12px] ${muted}`}
        >
          <SpokeSpinner className="h-8 w-8" />
          <span>Loading login history…</span>
        </div>
      ) : groupedHistory.length === 0 ? (
        <div className={`py-10 text-center text-[12px] ${muted}`}>
          No login activity has been recorded yet.
        </div>
      ) : (
        <div className="space-y-7">
          {groupedHistory.map((group) => (
            <section key={group.date}>
              <h4 className="pb-3 text-[13px] font-semibold">{group.date}</h4>
              <div>
                {group.items.map((event) => {
                  const EventIcon =
                    event.kind === "login"
                      ? LogIn
                      : event.kind === "logout"
                        ? LogOut
                        : Clock3;
                  const title =
                    event.kind === "login"
                      ? "Logged into Scessa"
                      : event.kind === "logout"
                        ? "Logged out of your account"
                        : "Session expired";

                  return (
                    <article
                      key={event.id}
                      className={`flex items-start gap-3 border-t py-3.5 ${divider}`}
                    >
                      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
                        <EventIcon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-semibold">{title}</p>
                        <p className={`mt-1 break-words text-[11px] leading-4 ${muted}`}>
                          {getDeviceTitle(event.session)} · {getDeviceDetails(event.session).split(" · ").slice(0, 2).join(" · ")} · {formatHistoryTime(event.at)}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <p className={`text-[10px] leading-5 ${muted}`}>
        History includes recorded successful device sessions and their recorded logouts. Failed sign-in attempts are not shown because a separate failed-login audit log is not currently stored.
      </p>
    </div>
  );
}