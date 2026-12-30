"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock3,
  Globe2,
  Laptop,
  LoaderCircle,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
} from "lucide-react";
import { signOut, type Auth, type User } from "firebase/auth";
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

function formatDate(value: string | null | undefined): string {
  if (!value) return "Unknown";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function DeviceIcon({ session }: { session: AccountSession }) {
  const value = `${session.deviceLabel} ${session.platform}`.toLowerCase();
  const Device = /android|iphone|ipad|ios|mobile/.test(value)
    ? Smartphone
    : /tablet/.test(value)
      ? Tablet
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
  const router = useRouter();
  const [sessions, setSessions] = useState<AccountSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadSessions = useCallback(async (quiet = false) => {
    if (!user) {
      setSessions([]);
      setCurrentSessionId("");
      setLoading(false);
      return;
    }

    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      // A Settings entry may be opened from a restored named Firebase account.
      // Ensure the matching account/device reference exists before reading it.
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
        router.replace("/login");
        return;
      }
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load account sessions.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, authAppName, activeAuth, router]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const activeSessions = useMemo(
    () => sessions.filter((session) => session.status === "active"),
    [sessions],
  );
  const inactiveSessions = useMemo(
    () => sessions.filter((session) => session.status !== "active"),
    [sessions],
  );

  const requestSignOut = async (session: AccountSession) => {
    if (!user || busyId) return;
    const current = session.id === currentSessionId || session.isCurrent;
    const deviceName = session.deviceLabel || "this device";
    const confirmed = window.confirm(
      current
        ? "Sign out of Scessa on this device?"
        : `Sign out ${deviceName}?`,
    );
    if (!confirmed) return;

    setBusyId(session.id);
    setError("");
    setNotice("");
    try {
      await accountSessionRequest(
        user,
        authAppName,
        BACKEND_URL,
        current
          ? "/api/auth/sessions/current"
          : `/api/auth/sessions/${session.id}`,
        { method: "DELETE" },
      );

      if (current) {
        clearAccountSessionReference(user.uid, authAppName);
        await signOut(activeAuth || auth);
        router.replace("/login");
        return;
      }

      setNotice(`${deviceName} has been signed out.`);
      await loadSessions(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not sign out that device.",
      );
    } finally {
      setBusyId("");
    }
  };

  const signOutOthers = async () => {
    if (!user || busyId) return;
    if (!window.confirm("Sign out every other device? This device will stay signed in.")) return;
    setBusyId("others");
    setError("");
    setNotice("");
    try {
      const result = await accountSessionRequest<{
        success: boolean;
        revokedCount: number;
      }>(
        user,
        authAppName,
        BACKEND_URL,
        "/api/auth/sessions/revoke-others",
        { method: "POST", body: JSON.stringify({}) },
      );
      setNotice(
        `${result.revokedCount} other session${result.revokedCount === 1 ? "" : "s"} signed out.`,
      );
      await loadSessions(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not sign out the other devices.",
      );
    } finally {
      setBusyId("");
    }
  };

  const signOutEverywhere = async () => {
    if (!user || busyId) return;
    if (!window.confirm(
      "Sign out all devices, including this one? You will need to sign in again everywhere.",
    )) return;

    setBusyId("all");
    setError("");
    setNotice("");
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
      router.replace("/login");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not sign out every device.",
      );
    } finally {
      setBusyId("");
    }
  };

  return {
    sessions,
    currentSessionId,
    activeSessions,
    inactiveSessions,
    loading,
    refreshing,
    busyId,
    error,
    notice,
    loadSessions,
    requestSignOut,
    signOutOthers,
    signOutEverywhere,
  };
}

function SessionMessage({
  error,
  notice,
  dark,
}: {
  error: string;
  notice: string;
  dark: boolean;
}) {
  return (
    <>
      {error && (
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
      )}
      {notice && (
        <div
          role="status"
          className={`rounded-[15px] border px-4 py-3 text-[12px] leading-5 ${
            dark
              ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-200"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {notice}
        </div>
      )}
    </>
  );
}

export function AccountSessionsPanel(props: SecurityPanelProps) {
  const {
    user,
    authAppName,
    activeAuth,
    dark,
    accent,
  } = props;
  const {
    sessions,
    currentSessionId,
    activeSessions,
    inactiveSessions,
    loading,
    refreshing,
    busyId,
    error,
    notice,
    loadSessions,
    requestSignOut,
    signOutOthers,
    signOutEverywhere,
  } = useAccountSessionData({ user, authAppName, activeAuth });

  const panel = dark
    ? "border-neutral-700 bg-neutral-800/50"
    : "border-neutral-200 bg-white";
  const muted = dark ? "text-neutral-400" : "text-neutral-500";
  const divider = dark ? "divide-neutral-700" : "divide-neutral-100";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold">Your devices</h3>
          <p className={`mt-1 text-[12px] leading-5 ${muted}`}>
            Review devices signed in to this Scessa account.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSessions(true)}
          disabled={refreshing || loading || !user}
          className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[11px] font-medium transition disabled:opacity-50 ${panel}`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {user && (
        <div className={`rounded-[18px] border p-4 ${panel}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className={`text-[11px] ${muted}`}>Signed in as</p>
              <p className="mt-1 break-all text-[13px] font-medium">
                {user.email || user.displayName || "Scessa account"}
              </p>
              <p className={`mt-1 text-[11px] ${muted}`}>
                {activeSessions.length} active device{activeSessions.length === 1 ? "" : "s"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void signOutOthers()}
                disabled={
                  loading ||
                  busyId !== "" ||
                  activeSessions.filter((session) => session.id !== currentSessionId).length === 0
                }
                className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[11px] font-medium transition hover:opacity-80 disabled:opacity-40 ${panel}`}
              >
                {busyId === "others"
                  ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  : <LogOut className="h-3.5 w-3.5" />}
                Sign out others
              </button>
              <button
                type="button"
                onClick={() => void signOutEverywhere()}
                disabled={loading || busyId !== "" || activeSessions.length === 0}
                className="inline-flex h-9 items-center gap-2 rounded-full bg-red-600 px-3.5 text-[11px] font-medium text-white transition hover:bg-red-700 disabled:opacity-40"
              >
                {busyId === "all"
                  ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  : <LogOut className="h-3.5 w-3.5" />}
                Sign out all
              </button>
            </div>
          </div>
        </div>
      )}

      <SessionMessage error={error} notice={notice} dark={dark} />

      <section className={`overflow-hidden rounded-[18px] border ${panel}`}>
        <div className={`flex items-center justify-between gap-3 border-b px-4 py-3.5 ${dark ? "border-neutral-700" : "border-neutral-100"}`}>
          <div>
            <h4 className="text-[13px] font-semibold">Active sessions</h4>
            <p className={`mt-1 text-[10px] ${muted}`}>
              Devices currently authorised to access this account.
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
              dark ? "bg-white/10 text-neutral-300" : "bg-neutral-100 text-neutral-600"
            }`}
          >
            {activeSessions.length} active
          </span>
        </div>

        {loading ? (
          <div className={`flex items-center justify-center gap-2 px-5 py-10 text-[12px] ${muted}`}>
            <LoaderCircle className="h-4 w-4 animate-spin" /> Loading sessions…
          </div>
        ) : activeSessions.length === 0 ? (
          <div className={`px-5 py-10 text-center ${muted}`}>
            <ShieldCheck className="mx-auto h-7 w-7 opacity-50" />
            <p className="mt-2 text-[12px] font-medium">No active sessions found</p>
            <p className="mt-1 text-[10px]">
              Refresh this section or sign in again to register this device.
            </p>
          </div>
        ) : (
          <div className={`divide-y ${divider}`}>
            {activeSessions.map((session) => {
              const isCurrent =
                session.id === currentSessionId || session.isCurrent;
              return (
                <article
                  key={session.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] ${
                        dark ? "bg-white/8 text-neutral-300" : "bg-neutral-100 text-neutral-700"
                      }`}
                    >
                      <DeviceIcon session={session} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h5 className="truncate text-[12px] font-semibold">
                          {session.deviceLabel}
                        </h5>
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[9px] font-semibold text-emerald-600 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> This device
                          </span>
                        )}
                      </div>
                      <p className={`mt-1 text-[10px] ${muted}`}>
                        {session.platform} · {providerLabel(session.authProvider)}
                      </p>
                      <div className={`mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] ${muted}`}>
                        <span className="inline-flex items-center gap-1">
                          <Clock3 className="h-3 w-3" />
                          Last active {formatDate(session.lastSeenAt)}
                        </span>
                        <span>Signed in {formatDate(session.issuedAt)}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void requestSignOut(session)}
                    disabled={busyId !== ""}
                    className={`inline-flex h-8 shrink-0 items-center justify-center gap-2 self-start rounded-full border px-3.5 text-[10px] font-medium transition hover:border-red-500/40 hover:text-red-500 disabled:opacity-40 sm:self-center ${panel}`}
                  >
                    {busyId === session.id
                      ? <LoaderCircle className="h-3 w-3 animate-spin" />
                      : <LogOut className="h-3 w-3" />}
                    Sign out
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {!loading && inactiveSessions.length > 0 && (
        <section className={`overflow-hidden rounded-[18px] border ${panel}`}>
          <div className={`border-b px-4 py-3.5 ${dark ? "border-neutral-700" : "border-neutral-100"}`}>
            <h4 className="text-[13px] font-semibold">Recent inactive sessions</h4>
            <p className={`mt-1 text-[10px] ${muted}`}>
              Devices that were signed out or whose sessions expired.
            </p>
          </div>
          <div className={`divide-y ${divider}`}>
            {inactiveSessions.map((session) => (
              <div key={session.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${dark ? "bg-white/6 text-neutral-400" : "bg-neutral-100 text-neutral-500"}`}>
                    <DeviceIcon session={session} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium">{session.deviceLabel}</p>
                    <p className={`mt-1 text-[10px] ${muted}`}>
                      {formatDate(session.issuedAt)} · {providerLabel(session.authProvider)}
                    </p>
                  </div>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-semibold ${
                  session.status === "revoked"
                    ? "bg-red-500/10 text-red-500"
                    : dark
                      ? "bg-white/10 text-neutral-400"
                      : "bg-neutral-100 text-neutral-500"
                }`}>
                  {session.status === "revoked" ? "Signed out" : "Expired"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className={`flex items-start gap-2 px-1 text-[10px] leading-5 ${muted}`}>
        <Globe2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Remote sign-out blocks protected requests after revocation. Other devices also check their session status periodically.
      </p>
      <span className="sr-only" style={{ color: accent }}>
        Account session management
      </span>
    </div>
  );
}

export function LoginHistoryPanel(props: SecurityPanelProps) {
  const { user, authAppName, activeAuth, dark } = props;
  const {
    sessions,
    loading,
    refreshing,
    error,
    loadSessions,
  } = useAccountSessionData({ user, authAppName, activeAuth });

  const muted = dark ? "text-neutral-400" : "text-neutral-500";
  const panel = dark
    ? "border-neutral-700 bg-neutral-800/50"
    : "border-neutral-200 bg-white";
  const divider = dark ? "divide-neutral-700" : "divide-neutral-100";

  const history = useMemo(
    () => [...sessions].sort((a, b) => {
      const aTime = new Date(a.issuedAt).getTime();
      const bTime = new Date(b.issuedAt).getTime();
      return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
    }),
    [sessions],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold">Recent sign-ins</h3>
          <p className={`mt-1 text-[12px] leading-5 ${muted}`}>
            Successful sign-ins recorded for this account.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSessions(true)}
          disabled={refreshing || loading || !user}
          className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[11px] font-medium transition disabled:opacity-50 ${panel}`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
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
      )}

      <section className={`overflow-hidden rounded-[18px] border ${panel}`}>
        {loading ? (
          <div className={`flex items-center justify-center gap-2 px-5 py-12 text-[12px] ${muted}`}>
            <LoaderCircle className="h-4 w-4 animate-spin" /> Loading login history…
          </div>
        ) : history.length === 0 ? (
          <div className={`px-5 py-12 text-center ${muted}`}>
            <Clock3 className="mx-auto h-7 w-7 opacity-50" />
            <p className="mt-2 text-[12px] font-medium">No sign-in history yet</p>
            <p className="mt-1 text-[10px]">
              Successful device sign-ins will appear here.
            </p>
          </div>
        ) : (
          <div className={`divide-y ${divider}`}>
            {history.map((session) => (
              <article key={session.id} className="flex items-start gap-3 px-4 py-4">
                <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  dark ? "bg-white/8 text-neutral-300" : "bg-neutral-100 text-neutral-700"
                }`}>
                  <DeviceIcon session={session} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12px] font-semibold">Successful sign-in</p>
                    <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${
                      session.status === "active"
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                        : session.status === "revoked"
                          ? "bg-red-500/10 text-red-500"
                          : dark
                            ? "bg-white/10 text-neutral-400"
                            : "bg-neutral-100 text-neutral-500"
                    }`}>
                      {session.status === "active"
                        ? "Active"
                        : session.status === "revoked"
                          ? "Signed out"
                          : "Expired"}
                    </span>
                    {session.isCurrent && (
                      <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-300">
                        This device
                      </span>
                    )}
                  </div>
                  <p className={`mt-1 text-[11px] ${muted}`}>
                    {session.deviceLabel} · {session.platform}
                  </p>
                  <p className={`mt-1 text-[10px] ${muted}`}>
                    Provider: {providerLabel(session.authProvider)}
                  </p>
                  <div className={`mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] ${muted}`}>
                    <span>Signed in: {formatDate(session.issuedAt)}</span>
                    <span>Last active: {formatDate(session.lastSeenAt)}</span>
                    {session.revokedAt && (
                      <span>Signed out: {formatDate(session.revokedAt)}</span>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <p className={`px-1 text-[10px] leading-5 ${muted}`}>
        This view shows up to 50 retained successful device-session records. Failed sign-in attempts are not included because the authentication service does not yet store a separate failed-login audit log.
      </p>
    </div>
  );
}