
"use client";

import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  GithubAuthProvider,
  GoogleAuthProvider,
  TwitterAuthProvider,
  signInWithCustomToken,
  signInWithPopup,
} from "firebase/auth";
import { auth } from "@/lib/firebase";

type AuthMode = "providers" | "email" | "otp";

export default function LoginPage() {
  const router = useRouter();

  const [authMode, setAuthMode] = useState<AuthMode>("providers");

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");

  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isGithubLoading, setIsGithubLoading] = useState(false);
  const [isXLoading, setIsXLoading] = useState(false);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isVerifyingCode, setIsVerifyingCode] = useState(false);
  const [isResendingCode, setIsResendingCode] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const isProviderLoading =
    isGoogleLoading || isGithubLoading || isXLoading;

  const clearMessages = () => {
    setError("");
    setSuccess("");
  };

  const handleGoogleLogin = async () => {
    if (isProviderLoading) return;

    setIsGoogleLoading(true);
    clearMessages();

    try {
      const provider = new GoogleAuthProvider();

      await signInWithPopup(auth, provider);

      router.push("/");
    } catch (error: unknown) {
      console.error("Google Sign-In Error:", error);

      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/popup-closed-by-user"
      ) {
        setError("Google sign-in was cancelled.");
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/popup-blocked"
      ) {
        setError(
          "The Google sign-in popup was blocked by your browser."
        );
      } else {
        setError("Google sign-in failed. Please try again.");
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleGithubLogin = async () => {
    if (isProviderLoading) return;

    setIsGithubLoading(true);
    clearMessages();

    try {
      const provider = new GithubAuthProvider();

      await signInWithPopup(auth, provider);

      router.push("/");
    } catch (error: unknown) {
      console.error("GitHub Sign-In Error:", error);

      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/popup-closed-by-user"
      ) {
        setError("GitHub sign-in was cancelled.");
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/popup-blocked"
      ) {
        setError(
          "The GitHub sign-in popup was blocked by your browser."
        );
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code ===
          "auth/account-exists-with-different-credential"
      ) {
        setError(
          "An account already exists with the same email using another sign-in method."
        );
      } else {
        setError("GitHub sign-in failed. Please try again.");
      }
    } finally {
      setIsGithubLoading(false);
    }
  };

  const handleXLogin = async () => {
    if (isProviderLoading) return;

    setIsXLoading(true);
    clearMessages();

    try {
      const provider = new TwitterAuthProvider();

      await signInWithPopup(auth, provider);

      router.push("/");
    } catch (error: unknown) {
      console.error("X Sign-In Error:", error);

      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/popup-closed-by-user"
      ) {
        setError("X sign-in was cancelled.");
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/popup-blocked"
      ) {
        setError(
          "The X sign-in popup was blocked by your browser."
        );
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code ===
          "auth/account-exists-with-different-credential"
      ) {
        setError(
          "An account already exists with the same email using another sign-in method."
        );
      } else {
        setError("X sign-in failed. Please try again.");
      }
    } finally {
      setIsXLoading(false);
    }
  };

  const sendVerificationCode = async (
    resend = false
  ) => {
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      setError("Please enter your email address.");
      return;
    }

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      setError("Please enter a valid email address.");
      return;
    }

    if (resend) {
      setIsResendingCode(true);
    } else {
      setIsSendingCode(true);
    }

    clearMessages();

    try {
      const response = await fetch(
        "/api/auth/email/send-code",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: normalizedEmail,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to send verification code."
        );
      }

      setEmail(normalizedEmail);
      setCode("");
      setAuthMode("otp");
      setSuccess("Verification code sent to your email.");
    } catch (error: unknown) {
      console.error("Send OTP Error:", error);

      if (error instanceof Error) {
        setError(error.message);
      } else {
        setError(
          "Unable to send verification code. Please try again."
        );
      }
    } finally {
      setIsSendingCode(false);
      setIsResendingCode(false);
    }
  };

  const handleVerifyCode = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim();

    if (!/^\d{6}$/.test(normalizedCode)) {
      setError("Please enter the 6-digit verification code.");
      return;
    }

    setIsVerifyingCode(true);
    clearMessages();

    try {
      const response = await fetch(
        "/api/auth/email/verify-code",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: normalizedEmail,
            code: normalizedCode,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Verification failed."
        );
      }

      if (!data.token) {
        throw new Error(
          "Authentication token was not returned."
        );
      }

      await signInWithCustomToken(auth, data.token);

      router.push("/");
    } catch (error: unknown) {
      console.error("Verify OTP Error:", error);

      if (error instanceof Error) {
        setError(error.message);
      } else {
        setError(
          "Verification failed. Please try again."
        );
      }
    } finally {
      setIsVerifyingCode(false);
    }
  };

  const handleBackToProviders = () => {
    clearMessages();
    setAuthMode("providers");
    setEmail("");
    setCode("");
  };

  const handleBackToEmail = () => {
    clearMessages();
    setCode("");
    setAuthMode("email");
  };

  return (
    <main className="min-h-screen bg-white text-black">
      <div className="flex min-h-screen items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">

          {/* Logo + Heading */}
          <div className="flex flex-col items-center text-center">
            <Image
              src="/clerk-logo.svg"
              alt="ClerkAI"
              width={72}
              height={72}
              priority
              className="h-[72px] w-[72px] object-contain"
            />

            <h1 className="mt-5 text-3xl font-semibold tracking-tight">
              {authMode === "providers" && "Welcome to ClerkAI"}
              {authMode === "email" && "Continue with Email"}
              {authMode === "otp" && "Check your email"}
            </h1>

            <p className="mt-2 text-sm text-neutral-500">
              {authMode === "providers" &&
                "Sign in to continue to your AI assistant."}

              {authMode === "email" &&
                "Enter your email address to continue."}

              {authMode === "otp" && (
                <>
                  We sent a verification code to{" "}
                  <span className="font-medium text-neutral-700">
                    {email}
                  </span>
                </>
              )}
            </p>
          </div>

          {/* Provider Login */}
          {authMode === "providers" && (
            <div className="mt-10">
              <div className="space-y-3">

                {/* Google */}
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={isProviderLoading}
                  className="flex h-12 w-full items-center justify-center rounded-full border border-neutral-200 bg-white text-sm font-medium shadow-sm transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="inline-flex items-center justify-center gap-2.5">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      width="20"
                      height="20"
                      aria-hidden="true"
                      className="h-5 w-5 shrink-0"
                    >
                      <path
                        fill="#4285F4"
                        d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.6-4.1 6v5.1h6.6c3.9-3.6 6.1-8.7 6.1-14.8z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3C9.2 39.6 16.1 44 24 44z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M12.6 27.6c-.4-1.1-.7-2.3-.7-3.6s.2-2.5.7-3.6v-5.3H5.8C4.3 18 3.5 21 3.5 24s.8 6 2.3 8.9l6.8-5.3z"
                      />
                      <path
                        fill="#EA4335"
                        d="M24 9.6c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 3.5 29.5 1.5 24 1.5c-7.9 0-14.8 4.4-18.2 11l6.8 5.3c1.6-4.8 6.1-8.2 11.4-8.2z"
                      />
                    </svg>

                    {isGoogleLoading
                      ? "Connecting to Google..."
                      : "Continue with Google"}
                  </span>
                </button>

                {/* GitHub */}
                <button
                  type="button"
                  onClick={handleGithubLogin}
                  disabled={isProviderLoading}
                  className="flex h-12 w-full items-center justify-center rounded-full border border-neutral-200 bg-white text-sm font-medium shadow-sm transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isGithubLoading
                    ? "Connecting to GitHub..."
                    : "Continue with GitHub"}
                </button>

                {/* X */}
                <button
                  type="button"
                  onClick={handleXLogin}
                  disabled={isProviderLoading}
                  className="flex h-12 w-full items-center justify-center rounded-full border border-neutral-200 bg-white text-sm font-medium shadow-sm transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isXLoading
                    ? "Connecting to X..."
                    : "Continue with X"}
                </button>
              </div>

              {error && (
                <p className="mt-4 text-center text-sm text-red-500">
                  {error}
                </p>
              )}

              <div className="my-7 flex items-center gap-4">
                <div className="h-px flex-1 bg-neutral-200" />

                <span className="text-xs text-neutral-400">
                  OR
                </span>

                <div className="h-px flex-1 bg-neutral-200" />
              </div>

              {/* Email */}
              <button
                type="button"
                onClick={() => {
                  clearMessages();
                  setAuthMode("email");
                }}
                className="flex h-12 w-full items-center justify-center rounded-full bg-black text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800"
              >
                <span className="inline-flex items-center justify-center gap-2.5">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0"
                  >
                    <rect
                      x="3"
                      y="5"
                      width="18"
                      height="14"
                      rx="2"
                    />
                    <path d="m3 7 9 6 9-6" />
                  </svg>

                  Continue with Email
                </span>
              </button>

              <p className="mt-6 text-center text-xs leading-5 text-neutral-400">
                By continuing, you agree to ClerkAI&apos;s Terms
                of Service and Privacy Policy.
              </p>
            </div>
          )}

          {/* Email */}
          {authMode === "email" && (
            <div className="mt-10">
              <label
                htmlFor="email"
                className="mb-2 block text-sm font-medium text-neutral-700"
              >
                Email address
              </label>

              <input
                id="email"
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  clearMessages();
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    void sendVerificationCode();
                  }
                }}
                placeholder="you@example.com"
                autoComplete="email"
                autoFocus
                className="h-12 w-full rounded-full border border-neutral-200 bg-white px-5 text-sm outline-none transition placeholder:text-neutral-400 focus:border-black focus:ring-1 focus:ring-black"
              />

              {error && (
                <p className="mt-4 text-center text-sm text-red-500">
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={() => void sendVerificationCode()}
                disabled={isSendingCode}
                className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-black text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSendingCode
                  ? "Sending code..."
                  : "Send verification code"}
              </button>

              <button
                type="button"
                onClick={handleBackToProviders}
                disabled={isSendingCode}
                className="mt-4 flex h-11 w-full items-center justify-center rounded-full text-sm font-medium text-neutral-600 transition hover:bg-neutral-50"
              >
                Back to sign in options
              </button>

              <p className="mt-6 text-center text-xs leading-5 text-neutral-400">
                We&apos;ll send a one-time verification code to
                your email. No password is required.
              </p>
            </div>
          )}

          {/* OTP */}
          {authMode === "otp" && (
            <div className="mt-10">
              <label
                htmlFor="verification-code"
                className="mb-2 block text-sm font-medium text-neutral-700"
              >
                Verification code
              </label>

              <input
                id="verification-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => {
                  const value = event.target.value
                    .replace(/\D/g, "")
                    .slice(0, 6);

                  setCode(value);
                  clearMessages();
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    code.length === 6
                  ) {
                    void handleVerifyCode();
                  }
                }}
                placeholder="000000"
                autoFocus
                className="h-14 w-full rounded-full border border-neutral-200 bg-white px-5 text-center text-xl font-semibold tracking-[0.35em] outline-none transition placeholder:text-neutral-300 focus:border-black focus:ring-1 focus:ring-black"
              />

              {error && (
                <p className="mt-4 text-center text-sm text-red-500">
                  {error}
                </p>
              )}

              {success && !error && (
                <p className="mt-4 text-center text-sm text-green-600">
                  {success}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleVerifyCode()}
                disabled={
                  isVerifyingCode || code.length !== 6
                }
                className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-black text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isVerifyingCode
                  ? "Verifying..."
                  : "Verify and continue"}
              </button>

              <div className="mt-5 flex items-center justify-center gap-2 text-sm">
                <span className="text-neutral-500">
                  Didn&apos;t receive the code?
                </span>

                <button
                  type="button"
                  onClick={() =>
                    void sendVerificationCode(true)
                  }
                  disabled={isResendingCode}
                  className="font-medium text-black underline underline-offset-4 transition hover:text-neutral-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isResendingCode
                    ? "Sending..."
                    : "Resend"}
                </button>
              </div>

              <button
                type="button"
                onClick={handleBackToEmail}
                disabled={
                  isVerifyingCode || isResendingCode
                }
                className="mt-4 flex h-11 w-full items-center justify-center rounded-full text-sm font-medium text-neutral-600 transition hover:bg-neutral-50"
              >
                Change email
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
