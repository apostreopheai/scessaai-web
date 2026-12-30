"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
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
import {
  browserLocalPersistence,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { getApps, initializeApp } from "firebase/app";
import { auth } from "@/lib/firebase";
import {
  accountSessionRequest,
  clearAccountSessionReference,
  type AccountSession,
  type AccountSessionsPayload,
} from "@/lib/account-sessions";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000";
const ACTIVE_AUTH_APP_STORAGE_KEY = "scessa-active-auth-app";
const DEFAULT_AUTH_APP_NAME = "[DEFAULT]";

function getSelectedAuth(): Auth {
  let appName = DEFAULT_AUTH_APP_NAME;
  try {
    const savedName = localStorage.getItem(ACTIVE_AUTH_APP_STORAGE_KEY);
    if (savedName && (savedName === DEFAULT_AUTH_APP_NAME || savedName.startsWith("scessa-account-"))) {
      appName = savedName;
    }
  } catch {
    // The default Firebase account remains the safe fallback.
  }
  if (appName === DEFAULT_AUTH_APP_NAME) return auth;
  const existing = getApps().find((app) => app.name === appName);
  return getAuth(existing ?? initializeApp(auth.app.options, appName));
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function DeviceIcon({ session }: { session: AccountSession }) {
  const value = `${session.deviceLabel} ${session.platform}`.toLowerCase();
  const Icon = /android|iphone|ipad|ios|mobile/.test(value)
    ? Smartphone
    : /tablet/.test(value)
      ? Tablet
      : /windows|mac|linux|chrome os|desktop/.test(value)
        ? Monitor
        : Laptop;
  return <Icon className="h-5 w-5" aria-hidden="true" />;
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

export default function AccountSessionsPage() {
  const router = useRouter();
  const [activeAuth, setActiveAuth] = useState<Auth | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authAppName, setAuthAppName] = useState(DEFAULT_AUTH_APP_NAME);
  const [sessions, setSessions] = useState<AccountSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(document.documentElement.getAttribute("data-scessaai-app-theme") === "Dark");
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-scessaai-app-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const selectedAuth = getSelectedAuth();
    const selectedAppName = selectedAuth.app.name || DEFAULT_AUTH_APP_NAME;
    setActiveAuth(selectedAuth);
    setAuthAppName(selectedAppName);

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void setPersistence(selectedAuth, browserLocalPersistence)
      .catch(() => undefined)
      .then(() => {
        if (cancelled) return;
        unsubscribe = onAuthStateChanged(selectedAuth, (currentUser) => {
          if (cancelled) return;
          setUser(currentUser);
          setAuthReady(true);
          if (!currentUser) router.replace("/login");
        });
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [router]);

  const loadSessions = useCallback(async (quiet = false) => {
    if (!user) return;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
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
      if (["ACCOUNT_SESSION_REVOKED", "ACCOUNT_SESSION_EXPIRED", "ACCOUNT_SESSION_NOT_FOUND", "ACCOUNT_SESSION_REQUIRED"].includes(code || "")) {
        clearAccountSessionReference(user.uid, authAppName);
        await signOut(activeAuth || auth).catch(() => undefined);
        router.replace("/login");
        return;
      }
      setError(loadError instanceof Error ? loadError.message : "Could not load your account sessions.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, authAppName, activeAuth, router]);

  useEffect(() => {
    if (authReady && user) void loadSessions();
  }, [authReady, user?.uid, loadSessions]);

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
    if (!window.confirm(current
      ? "Sign out of Scessa on this device?"
      : `Sign out ${deviceName}?`)) return;

    setBusyId(session.id);
    setError("");
    setNotice("");
    try {
      await accountSessionRequest(
        user,
        authAppName,
        BACKEND_URL,
        current ? "/api/auth/sessions/current" : `/api/auth/sessions/${session.id}`,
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
      setError(requestError instanceof Error ? requestError.message : "Could not sign out that device.");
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
      const result = await accountSessionRequest<{ success: boolean; revokedCount: number }>(
        user,
        authAppName,
        BACKEND_URL,
        "/api/auth/sessions/revoke-others",
        { method: "POST", body: JSON.stringify({}) },
      );
      setNotice(`${result.revokedCount} other session${result.revokedCount === 1 ? "" : "s"} signed out.`);
      await loadSessions(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not sign out the other devices.");
    } finally {
      setBusyId("");
    }
  };

  const signOutEverywhere = async () => {
    if (!user || busyId) return;
    if (!window.confirm("Sign out all devices, including this one? You will need to sign in again everywhere.")) return;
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
      setError(requestError instanceof Error ? requestError.message : "Could not sign out every device.");
    } finally {
      setBusyId("");
    }
  };

  const dark = isDark;
  const pageClass = dark ? "min-h-screen bg-[#090909] text-white" : "min-h-screen bg-[#f7f7f7] text-neutral-950";
  const panelClass = dark ? "border-white/10 bg-[#121212]" : "border-neutral-200 bg-white";
  const mutedClass = dark ? "text-white/55" : "text-neutral-500";
  const borderClass = dark ? "border-white/10" : "border-neutral-100";

  return (
    <main className={pageClass}>
      <div className="mx-auto w-full max-w-[920px] px-4 pb-16 pt-5 sm:px-7 sm:pt-8">
        <header className="mb-10 flex items-center justify-between gap-4">
          <a href="/chat" className="flex items-center gap-2.5 text-[17px] font-semibold tracking-[-.04em]">
            <span className={`flex h-9 w-9 items-center justify-center rounded-xl border ${panelClass}`}>
              <ShieldCheck className="h-[18px] w-[18px]" />
            </span>
            Scessa
          </a>
          <a href="/chat" className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[12px] font-medium transition hover:opacity-80 ${panelClass}`}>
            <ArrowLeft className="h-4 w-4" /> Back to Scessa
          </a>
        </header>

        <div className="mb-7">
          <p className={`text-[11px] font-semibold uppercase tracking-[.18em] ${mutedClass}`}>Account security</p>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[clamp(28px,5vw,38px)] font-semibold tracking-[-.055em]">Account sessions</h1>
              <p className={`mt-2 max-w-[620px] text-[13px] leading-6 ${mutedClass}`}>
                Review where your Scessa account is signed in. You can end sessions on devices you no longer use or do not recognise.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadSessions(true)}
              disabled={refreshing || loading || !user}
              className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[12px] font-medium transition disabled:opacity-50 ${panelClass}`}
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </div>

        {user && (
          <section className={`mb-5 rounded-[22px] border p-5 sm:p-6 ${panelClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className={`text-[12px] ${mutedClass}`}>Signed in as</p>
                <p className="mt-1 break-all text-[14px] font-medium">{user.email || user.displayName || "Scessa account"}</p>
                <p className={`mt-1 text-[11px] ${mutedClass}`}>{activeSessions.length} active session{activeSessions.length === 1 ? "" : "s"}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void signOutOthers()}
                  disabled={loading || busyId !== "" || activeSessions.filter((s) => s.id !== currentSessionId).length === 0}
                  className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[12px] font-medium transition hover:opacity-80 disabled:opacity-40 ${panelClass}`}
                >
                  {busyId === "others" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                  Log out other sessions
                </button>
                <button
                  type="button"
                  onClick={() => void signOutEverywhere()}
                  disabled={loading || busyId !== "" || activeSessions.length === 0}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-red-600 px-4 text-[12px] font-medium text-white transition hover:bg-red-700 disabled:opacity-40"
                >
                  {busyId === "all" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                  Log out all devices
                </button>
              </div>
            </div>
          </section>
        )}

        {error && (
          <div role="alert" className="mb-4 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-[12px] leading-5 text-red-600 dark:text-red-300">{error}</div>
        )}
        {notice && (
          <div role="status" className={`mb-4 rounded-2xl border px-4 py-3 text-[12px] leading-5 ${dark ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{notice}</div>
        )}

        <section className={`overflow-hidden rounded-[22px] border ${panelClass}`}>
          <div className={`flex items-center justify-between border-b px-5 py-4 sm:px-6 ${borderClass}`}>
            <div>
              <h2 className="text-[15px] font-semibold">Active sessions</h2>
              <p className={`mt-1 text-[11px] ${mutedClass}`}>Devices currently authorised to access this account.</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-[10px] font-semibold ${dark ? "bg-white/10 text-white/70" : "bg-neutral-100 text-neutral-600"}`}>{activeSessions.length} active</span>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-3 px-6 py-16 text-[12px]">
              <LoaderCircle className="h-5 w-5 animate-spin" /> Loading sessions…
            </div>
          ) : activeSessions.length === 0 ? (
            <div className={`px-6 py-14 text-center ${mutedClass}`}>
              <ShieldCheck className="mx-auto h-8 w-8 opacity-50" />
              <p className="mt-3 text-[13px] font-medium">No active sessions found</p>
              <p className="mt-1 text-[11px]">Refresh this page or sign in again to register this device.</p>
            </div>
          ) : (
            <div className={`divide-y ${dark ? "divide-white/10" : "divide-neutral-100"}`}>
              {activeSessions.map((session) => {
                const isCurrent = session.id === currentSessionId || session.isCurrent;
                return (
                  <article key={session.id} className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="flex min-w-0 items-start gap-3.5">
                      <div className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${dark ? "bg-white/8 text-white/75" : "bg-neutral-100 text-neutral-700"}`}>
                        <DeviceIcon session={session} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-[13px] font-semibold">{session.deviceLabel}</h3>
                          {isCurrent && (
                            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-semibold ${dark ? "bg-emerald-400/10 text-emerald-300" : "bg-emerald-50 text-emerald-700"}`}>
                              <CheckCircle2 className="h-3 w-3" /> This device
                            </span>
                          )}
                        </div>
                        <p className={`mt-1 text-[11px] ${mutedClass}`}>{session.platform} · Signed in with {providerLabel(session.authProvider)}</p>
                        <div className={`mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] ${mutedClass}`}>
                          <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" /> Last active {formatDate(session.lastSeenAt)}</span>
                          <span>Signed in {formatDate(session.issuedAt)}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void requestSignOut(session)}
                      disabled={busyId !== ""}
                      className={`inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-[11px] font-medium transition hover:border-red-500/40 hover:text-red-500 disabled:opacity-40 ${panelClass}`}
                    >
                      {busyId === session.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
                      Log out
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {inactiveSessions.length > 0 && !loading && (
          <section className={`mt-5 overflow-hidden rounded-[22px] border ${panelClass}`}>
            <div className={`border-b px-5 py-4 sm:px-6 ${borderClass}`}>
              <h2 className="text-[15px] font-semibold">Recent inactive sessions</h2>
              <p className={`mt-1 text-[11px] ${mutedClass}`}>Sessions that were signed out or expired.</p>
            </div>
            <div className={`divide-y ${dark ? "divide-white/10" : "divide-neutral-100"}`}>
              {inactiveSessions.map((session) => (
                <div key={session.id} className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${dark ? "bg-white/6 text-white/45" : "bg-neutral-100 text-neutral-400"}`}><DeviceIcon session={session} /></span>
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-medium">{session.deviceLabel}</p>
                      <p className={`mt-1 text-[10px] ${mutedClass}`}>Last active {formatDate(session.lastSeenAt)}</p>
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-semibold ${session.status === "revoked" ? "bg-red-500/10 text-red-500" : dark ? "bg-white/10 text-white/50" : "bg-neutral-100 text-neutral-500"}`}>
                    {session.status === "revoked" ? "Signed out" : "Expired"}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        <p className={`mt-5 flex items-start gap-2 px-1 text-[10px] leading-5 ${mutedClass}`}>
          <Globe2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Last activity updates while a device uses Scessa. Remote sign-out is enforced on that device's next secure request; the app also checks session status periodically.
        </p>
      </div>
    </main>
  );
}