
"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";

import { auth } from "@/lib/firebase";
import { backendRequest } from "@/lib/backend-api";

type AcceptInvitationResponse = {
  success: boolean;
  status?: string;
  adultVerificationStatus?: string;
  consentStatus?: string;
  message?: string;
};

function ParentConsentContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() || "";

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [acceptLoading, setAcceptLoading] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [accepted, setAccepted] = useState(false);

  const [result, setResult] =
    useState<AcceptInvitationResponse | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (currentUser) => {
        setUser(currentUser);
        setAuthLoading(false);
      },
      (authError) => {
        console.error("Parent auth state error:", authError);
        setError("Unable to check your sign-in status.");
        setAuthLoading(false);
      },
    );

    return unsubscribe;
  }, []);

  const handleGoogleSignIn = async () => {
    if (googleLoading) return;

    setGoogleLoading(true);
    setError("");
    setNotice("");

    try {
      const provider = new GoogleAuthProvider();

      provider.setCustomParameters({
        prompt: "select_account",
      });

      const credential = await signInWithPopup(
        auth,
        provider,
      );

      setUser(credential.user);

      setNotice(
        "Account connected. Check that this is the invited parent or guardian account.",
      );
    } catch (error: unknown) {
      console.error("Parent Google sign-in failed:", error);

      setError(
        error instanceof Error
          ? error.message
          : "Google sign-in failed. Please try again.",
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSignOut = async () => {
    setError("");
    setNotice("");

    try {
      await signOut(auth);
      setUser(null);
      setAccepted(false);
      setResult(null);

      setNotice(
        "Signed out. Continue using the invited parent account.",
      );
    } catch (error: unknown) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to sign out.",
      );
    }
  };

  const handleAcceptInvitation = async () => {
    if (!token) {
      setError("The invitation token is missing.");
      return;
    }

    if (!user) {
      setError("Please sign in with the invited account.");
      return;
    }

    if (!user.email || !user.emailVerified) {
      setError(
        "The parent account must have a verified email address.",
      );
      return;
    }

    setAcceptLoading(true);
    setError("");
    setNotice("");

    try {
      const response =
        await backendRequest<AcceptInvitationResponse>(
          "/api/parent/invitations/accept",
          {
            method: "POST",
            body: JSON.stringify({
              token,
            }),
          },
        );

      setResult(response);
      setAccepted(true);

      setNotice(
        "Parent account successfully linked.",
      );
    } catch (error: unknown) {
      console.error(
        "Parent invitation acceptance failed:",
        error,
      );

      setError(
        error instanceof Error
          ? error.message
          : "Unable to accept this invitation.",
      );
    } finally {
      setAcceptLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-50 px-5 py-12 text-neutral-950">
      <section className="w-full max-w-lg rounded-3xl border border-neutral-200 bg-white p-7 shadow-sm sm:p-10">
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">
            Parent or Guardian
          </h1>

          <p className="mt-3 text-sm leading-6 text-neutral-500">
            Accept the ThinkClerk parent or guardian
            invitation using the email address that
            received the invitation.
          </p>
        </div>

        {!token && (
          <div className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            This invitation link is missing its token.
            Please request a new invitation.
          </div>
        )}

        {authLoading ? (
          <p className="mt-8 text-center text-sm text-neutral-500">
            Checking account...
          </p>
        ) : accepted && result ? (
          <div className="mt-8 space-y-4">
            <div className="rounded-2xl border border-neutral-200 p-5">
              <p className="text-sm font-semibold text-neutral-900">
                Parent account linked
              </p>

              <p className="mt-2 text-sm leading-6 text-neutral-500">
                Your account has been authenticated
                and linked to the invitation.
              </p>
            </div>

            <div className="space-y-3 rounded-2xl border border-neutral-200 p-5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-neutral-500">
                  Parent account
                </span>
                <span className="font-medium text-green-700">
                  Authenticated
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-neutral-500">
                  Adult verification
                </span>
                <span className="font-medium text-amber-700">
                  {result.adultVerificationStatus || "PENDING"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-neutral-500">
                  Parental consent
                </span>
                <span className="font-medium text-amber-700">
                  {result.consentStatus || "PENDING"}
                </span>
              </div>
            </div>

            <p className="text-xs leading-5 text-neutral-500">
              Adult verification and explicit parental
              consent have not been completed. This
              account linking does not independently
              authorize age-restricted access.
            </p>
          </div>
        ) : user ? (
          <div className="mt-8 space-y-5">
            <div className="rounded-2xl border border-neutral-200 p-5">
              <p className="text-xs text-neutral-500">
                Signed in account
              </p>

              <p className="mt-1 break-all text-sm font-medium">
                {user.email || "Email unavailable"}
              </p>

              <p className="mt-2 text-xs text-neutral-500">
                Email verification:{" "}
                {user.emailVerified
                  ? "Verified"
                  : "Not verified"}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleAcceptInvitation()}
              disabled={
                !token ||
                !user.emailVerified ||
                acceptLoading
              }
              className="flex h-12 w-full items-center justify-center rounded-full bg-black text-sm font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {acceptLoading
                ? "Accepting invitation..."
                : "Accept parent invitation"}
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="flex h-11 w-full items-center justify-center rounded-full text-sm font-medium text-neutral-600 transition hover:bg-neutral-50"
            >
              Use another account
            </button>
          </div>
        ) : (
          <div className="mt-8 space-y-4">
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={!token || googleLoading}
              className="flex h-12 w-full items-center justify-center rounded-full border border-neutral-200 bg-white text-sm font-medium transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {googleLoading
                ? "Connecting to Google..."
                : "Continue with Google"}
            </button>

            <p className="text-center text-xs leading-5 text-neutral-400">
              Sign in using the exact email address
              that received the invitation.
            </p>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-600"
          >
            {error}
          </p>
        )}

        {notice && !error && (
          <p
            role="status"
            className="mt-5 rounded-xl bg-neutral-50 p-3 text-sm text-neutral-700"
          >
            {notice}
          </p>
        )}

        <div className="mt-8 border-t border-neutral-100 pt-5">
          <p className="text-center text-xs leading-5 text-neutral-400">
            ThinkClerk Parent Portal
          </p>
        </div>
      </section>
    </main>
  );
}

export default function ParentConsentPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-neutral-50">
          <p className="text-sm text-neutral-500">
            Loading parent portal...
          </p>
        </main>
      }
    >
      <ParentConsentContent />
    </Suspense>
  );
}
