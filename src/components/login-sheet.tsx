"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import {
  GithubAuthProvider,
  GoogleAuthProvider,
  TwitterAuthProvider,
  signInWithCustomToken,
  signInWithPopup,
} from "firebase/auth";

import {
  auth,
  ensureAuthPersistence,
} from "@/lib/firebase";

type AuthMode = "providers" | "email" | "otp";

type LoginSheetProps = {
  open: boolean;
  onClose: () => void;
  onAuthenticated?: () => void;
};

export default function LoginSheet({
  open,
  onClose,
  onAuthenticated,
}: LoginSheetProps) {
  const [authMode, setAuthMode] =
    useState<AuthMode>("providers");

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");

  const [isGoogleLoading, setIsGoogleLoading] =
    useState(false);

  const [isGithubLoading, setIsGithubLoading] =
    useState(false);

  const [isXLoading, setIsXLoading] =
    useState(false);

  const [isSendingCode, setIsSendingCode] =
    useState(false);

  const [isVerifyingCode, setIsVerifyingCode] =
    useState(false);

  const [isResendingCode, setIsResendingCode] =
    useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const isProviderLoading =
    isGoogleLoading ||
    isGithubLoading ||
    isXLoading;

  useEffect(() => {
    if (!open) return;

    setAuthMode("providers");
    setEmail("");
    setCode("");
    setError("");
    setSuccess("");
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener(
        "keydown",
        handleEscape,
      );
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const clearMessages = () => {
    setError("");
    setSuccess("");
  };

  const completeAuthentication = () => {
    onAuthenticated?.();
    onClose();
  };

  const handleGoogleLogin = async () => {
    if (isProviderLoading) return;

    setIsGoogleLoading(true);
    clearMessages();

    try {
      await ensureAuthPersistence();

      const provider = new GoogleAuthProvider();

      // Request the Google account chooser on sign-in.
      provider.setCustomParameters({
        prompt: "select_account",
      });

      await signInWithPopup(auth, provider);

      completeAuthentication();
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
          "The Google sign-in popup was blocked by your browser.",
        );
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/unauthorized-domain"
      ) {
        setError(
          "This website domain is not authorized for Firebase sign-in.",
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
      await ensureAuthPersistence();

      const provider = new GithubAuthProvider();

      await signInWithPopup(auth, provider);

      completeAuthentication();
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
          "The GitHub sign-in popup was blocked by your browser.",
        );
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code ===
          "auth/account-exists-with-different-credential"
      ) {
        setError(
          "An account already exists with the same email using another sign-in method.",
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
      await ensureAuthPersistence();

      const provider = new TwitterAuthProvider();

      await signInWithPopup(auth, provider);

      completeAuthentication();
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
          "The X sign-in popup was blocked by your browser.",
        );
      } else if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code ===
          "auth/account-exists-with-different-credential"
      ) {
        setError(
          "An account already exists with the same email using another sign-in method.",
        );
      } else {
        setError("X sign-in failed. Please try again.");
      }
    } finally {
      setIsXLoading(false);
    }
  };

  const sendVerificationCode = async (
    resend = false,
  ) => {
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      setError("Please enter your email address.");
      return;
    }

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalizedEmail,
      )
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
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
            "Unable to send verification code.",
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
          "Unable to send verification code. Please try again.",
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
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Verification failed.",
        );
      }

      if (!data.token) {
        throw new Error(
          "Authentication token was not returned.",
        );
      }

      await ensureAuthPersistence();

      await signInWithCustomToken(auth, data.token);

      completeAuthentication();
    } catch (error: unknown) {
      console.error("Verify OTP Error:", error);

      if (error instanceof Error) {
        setError(error.message);
      } else {
        setError("Verification failed. Please try again.");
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
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center px-5"
      role="dialog"
      aria-modal="true"
      aria-label="Log in to ThinkClerk"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="absolute inset-0 bg-white/70 backdrop-blur-[3px]" />

      <div
        className="relative z-10 w-full max-w-[430px] overflow-hidden rounded-[28px] border border-neutral-200 bg-white shadow-[0_25px_80px_rgba(0,0,0,0.14)]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close login"
          className="absolute right-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-black"
        >
          <span className="text-xl leading-none">×</span>
        </button>

        <div className="px-8 pb-8 pt-9">
          <div className="flex flex-col items-center text-center">
            <Image
              src="/clerk-logo.svg"
              alt="ThinkClerk"
              width={54}
              height={54}
              priority
              className="h-[54px] w-[54px] object-contain"
            />

            <h2 className="mt-5 font-serif text-[25px] font-normal tracking-tight text-black">
              {authMode === "providers" && "Welcome to ThinkClerk"}
              {authMode === "email" && "Continue with Email"}
              {authMode === "otp" && "Check your email"}
            </h2>

            <p className="mt-2 max-w-[310px] font-serif text-sm font-normal leading-5 text-neutral-500">
              {authMode === "providers" &&
                "Log in to continue with your ThinkClerk account."}

              {authMode === "email" &&
                "Enter your email address to continue."}

              {authMode === "otp" && (
                <>
                  We sent a verification code to{" "}
                  <span className="text-neutral-700">{email}</span>
                </>
              )}
            </p>
          </div>

          {authMode === "providers" && (
            <div className="mt-8">
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  disabled={isProviderLoading}
                  className="group flex h-12 w-full items-center justify-center gap-3 rounded-full border border-neutral-200 bg-white font-serif text-sm font-normal text-black transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Image
                    src="/icons/google.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="h-5 w-5 object-contain transition-transform duration-200 group-hover:scale-90"
                  />
                  <span>
                    {isGoogleLoading ? "Connecting..." : "Continue with Google"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleGithubLogin()}
                  disabled={isProviderLoading}
                  className="group flex h-12 w-full items-center justify-center gap-3 rounded-full border border-neutral-200 bg-white font-serif text-sm font-normal text-black transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Image
                    src="/icons/github.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="h-5 w-5 object-contain transition-transform duration-200 group-hover:scale-90"
                  />
                  <span>
                    {isGithubLoading ? "Connecting..." : "Continue with GitHub"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleXLogin()}
                  disabled={isProviderLoading}
                  className="group flex h-12 w-full items-center justify-center gap-3 rounded-full border border-neutral-200 bg-white font-serif text-sm font-normal text-black transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Image
                    src="/icons/twitter.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="h-5 w-5 object-contain transition-transform duration-200 group-hover:scale-90"
                  />
                  <span>
                    {isXLoading ? "Connecting..." : "Continue with X"}
                  </span>
                </button>
              </div>

              {error && (
                <p className="mt-4 text-center font-serif text-sm font-normal text-red-500">
                  {error}
                </p>
              )}

              <div className="my-6 flex items-center gap-3">
                <div className="h-px flex-1 bg-neutral-200" />
                <span className="font-serif text-xs font-normal text-neutral-400">
                  OR
                </span>
                <div className="h-px flex-1 bg-neutral-200" />
              </div>

              <button
                type="button"
                onClick={() => {
                  clearMessages();
                  setAuthMode("email");
                }}
                className="group flex h-12 w-full items-center justify-center gap-3 rounded-full bg-black font-serif text-sm font-normal text-white transition hover:bg-neutral-800"
              >
                <Image
                  src="/icons/mail.svg"
                  alt=""
                  width={20}
                  height={20}
                  className="h-5 w-5 object-contain brightness-0 invert transition-transform duration-200 group-hover:scale-90"
                />
                <span>Continue with Email</span>
              </button>

              <p className="mt-5 text-center font-serif text-[11px] font-normal leading-5 text-neutral-400">
                By continuing, you agree to ThinkClerk&apos;s Terms of Service and Privacy Policy.
              </p>
            </div>
          )}

          {authMode === "email" && (
            <div className="mt-8">
              <label
                htmlFor="thinkclerk-login-email"
                className="mb-2 block font-serif text-sm font-normal text-neutral-700"
              >
                Email address
              </label>

              <input
                id="thinkclerk-login-email"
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
                className="h-12 w-full rounded-full border border-neutral-200 bg-white px-5 font-serif text-sm font-normal text-black outline-none transition placeholder:text-neutral-400 focus:border-black"
              />

              {error && (
                <p className="mt-4 text-center font-serif text-sm font-normal text-red-500">
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={() => void sendVerificationCode()}
                disabled={isSendingCode}
                className="group mt-5 flex h-12 w-full items-center justify-center gap-3 rounded-full bg-black font-serif text-sm font-normal text-white transition hover:bg-neutral-800 disabled:opacity-50"
              >
                <Image
                  src="/icons/mail.svg"
                  alt=""
                  width={20}
                  height={20}
                  className="h-5 w-5 object-contain brightness-0 invert transition-transform duration-200 group-hover:scale-90"
                />
                <span>
                  {isSendingCode ? "Sending code..." : "Send verification code"}
                </span>
              </button>

              <button
                type="button"
                onClick={handleBackToProviders}
                disabled={isSendingCode}
                className="mt-3 flex h-11 w-full items-center justify-center rounded-full font-serif text-sm font-normal text-neutral-600 transition hover:bg-neutral-50"
              >
                Back to sign in options
              </button>
            </div>
          )}

          {authMode === "otp" && (
            <div className="mt-8">
              <label
                htmlFor="thinkclerk-login-code"
                className="mb-2 block font-serif text-sm font-normal text-neutral-700"
              >
                Verification code
              </label>

              <input
                id="thinkclerk-login-code"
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
                  if (event.key === "Enter" && code.length === 6) {
                    void handleVerifyCode();
                  }
                }}
                placeholder="000000"
                autoFocus
                className="h-14 w-full rounded-full border border-neutral-200 bg-white px-5 text-center font-serif text-xl font-normal tracking-[0.35em] text-black outline-none transition placeholder:text-neutral-300 focus:border-black"
              />

              {error && (
                <p className="mt-4 text-center font-serif text-sm font-normal text-red-500">
                  {error}
                </p>
              )}

              {success && !error && (
                <p className="mt-4 text-center font-serif text-sm font-normal text-green-600">
                  {success}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleVerifyCode()}
                disabled={isVerifyingCode || code.length !== 6}
                className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-black font-serif text-sm font-normal text-white transition hover:bg-neutral-800 disabled:opacity-50"
              >
                {isVerifyingCode ? "Verifying..." : "Verify and continue"}
              </button>

              <div className="mt-5 flex items-center justify-center gap-2">
                <span className="font-serif text-sm font-normal text-neutral-500">
                  Didn&apos;t receive the code?
                </span>

                <button
                  type="button"
                  onClick={() => void sendVerificationCode(true)}
                  disabled={isResendingCode}
                  className="font-serif text-sm font-normal text-black underline underline-offset-4 disabled:opacity-50"
                >
                  {isResendingCode ? "Sending..." : "Resend"}
                </button>
              </div>

              <button
                type="button"
                onClick={handleBackToEmail}
                disabled={isVerifyingCode || isResendingCode}
                className="mt-3 flex h-11 w-full items-center justify-center rounded-full font-serif text-sm font-normal text-neutral-600 transition hover:bg-neutral-50"
              >
                Change email
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
