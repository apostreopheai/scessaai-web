
"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import {
  GithubAuthProvider,
  GoogleAuthProvider,
  TwitterAuthProvider,
  browserLocalPersistence,
  setPersistence,
  signInWithCustomToken,
  signInWithPopup,
} from "firebase/auth";
import type { Auth } from "firebase/auth";

import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js";

import type { CountryCode } from "libphonenumber-js";

import { auth } from "@/lib/firebase";

import {
  createClient as createSupabaseBrowserClient,
} from "@/lib/supabase/client";

type AuthMode =
  | "providers"
  | "otp"
  | "phone"
  | "phone-otp";

type PhoneOtpChannel = "sms" | "whatsapp";

type LoginSheetProps = {
  open: boolean;
  onClose: () => void;
  onAuthenticated?: () => void;
  authInstance?: Auth;
  notice?: string;
};

type CountryMenuPosition = {
  top: number;
  left: number;
  width: number;
  height: number;
  listHeight: number;
};

// --------------------------------------------------
// COUNTRY DATA
// --------------------------------------------------

const countryNameFormatter = new Intl.DisplayNames(
  ["en"],
  { type: "region" },
);

const PHONE_COUNTRIES = getCountries()
  .map((country) => ({
    country,
    name: countryNameFormatter.of(country) ?? country,
    dialCode: `+${getCountryCallingCode(country)}`,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

function getCountryFlag(country: CountryCode): string {
  return String.fromCodePoint(
    ...Array.from(country.toUpperCase()).map(
      (character) => 127397 + character.charCodeAt(0),
    ),
  );
}

function getErrorCode(error: unknown): string {
  if (
    error &&
    typeof error === "object" &&
    "code" in error
  ) {
    return String(error.code);
  }

  return "";
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}

export default function LoginSheet({
  open,
  onClose,
  onAuthenticated,
  authInstance = auth,
  notice = "",
}: LoginSheetProps) {
  const [authMode, setAuthMode] =
    useState<AuthMode>("providers");

  // Email
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");

  // Phone
  const [phoneNumber, setPhoneNumber] =
    useState("");

  const [phoneE164, setPhoneE164] =
    useState("");

  const [selectedCountry, setSelectedCountry] =
    useState<CountryCode>("IN");

  const [phoneChannel, setPhoneChannel] =
    useState<PhoneOtpChannel>("sms");

  // Country dropdown
  const [isCountryPickerOpen, setIsCountryPickerOpen] =
    useState(false);

  const [countryMenuPosition, setCountryMenuPosition] =
    useState<CountryMenuPosition | null>(null);

  const countryTriggerRef =
    useRef<HTMLButtonElement>(null);

  const countryMenuRef =
    useRef<HTMLDivElement>(null);

  // Provider loading
  const [isGoogleLoading, setIsGoogleLoading] =
    useState(false);

  const [isAppleLoading, setIsAppleLoading] =
    useState(false);

  const [isGithubLoading, setIsGithubLoading] =
    useState(false);

  const [isXLoading, setIsXLoading] =
    useState(false);

  // Email loading
  const [isSendingCode, setIsSendingCode] =
    useState(false);

  const [isVerifyingCode, setIsVerifyingCode] =
    useState(false);

  const [isResendingCode, setIsResendingCode] =
    useState(false);

  // Phone loading
  const [isSendingPhoneCode, setIsSendingPhoneCode] =
    useState(false);

  const [isVerifyingPhoneCode, setIsVerifyingPhoneCode] =
    useState(false);

  const [isResendingPhoneCode, setIsResendingPhoneCode] =
    useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Track the previous open state so the form can reset on each opening.
  const [previousOpen, setPreviousOpen] = useState(open);

  // A guarded render-time state adjustment avoids synchronously setting state
  // inside an effect while preserving the modal's reset-on-open behavior.
  if (open !== previousOpen) {
    setPreviousOpen(open);

    if (open) {
      setAuthMode("providers");
      setEmail("");
      setCode("");
      setPhoneNumber("");
      setPhoneE164("");
      setSelectedCountry("IN");
      setPhoneChannel("sms");
      setIsCountryPickerOpen(false);
      setCountryMenuPosition(null);
      setError("");
      setSuccess("");
    }
  }

  const isProviderLoading =
    isGoogleLoading ||
    isAppleLoading ||
    isGithubLoading ||
    isXLoading;

  const selectedCountryData = PHONE_COUNTRIES.find(
    (item) => item.country === selectedCountry,
  );

  // --------------------------------------------------
  // COMMON HELPERS
  // --------------------------------------------------

  const clearMessages = () => {
    setError("");
    setSuccess("");
  };

  const closeCountryPicker = () => {
    setIsCountryPickerOpen(false);
    setCountryMenuPosition(null);
  };

  const completeAuthentication = () => {
    onAuthenticated?.();
    onClose();
  };

  // Lock background scrolling.
  useEffect(() => {
    if (!open) return;

    const previousOverflow =
      document.body.style.overflow;

    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow =
        previousOverflow;
    };
  }, [open]);

  // Escape key.
  // Close country sheet before closing the entire modal.
  useEffect(() => {
    if (!open) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      if (isCountryPickerOpen) {
        event.preventDefault();
        closeCountryPicker();
        return;
      }

      onClose();
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener(
        "keydown",
        handleEscape,
      );
    };
  }, [open, onClose, isCountryPickerOpen]);

  // Close the country dropdown only for genuine outside interaction.
  // Do not listen for scroll events: the country list must remain open
  // while the user scrolls its contents or interacts with its scrollbar.
  useEffect(() => {
    if (!isCountryPickerOpen) return;

    const handleOutsideClick = (event: PointerEvent) => {
      const path = event.composedPath();
      const trigger = countryTriggerRef.current;
      const menu = countryMenuRef.current;
      const target = event.target;

      const clickedTrigger =
        (trigger && path.includes(trigger)) ||
        (target instanceof Node && trigger?.contains(target));

      const clickedMenu =
        (menu && path.includes(menu)) ||
        (target instanceof Node && menu?.contains(target));

      if (!clickedTrigger && !clickedMenu) {
        closeCountryPicker();
      }
    };

    const handleViewportResize = () => {
      closeCountryPicker();
    };

    document.addEventListener(
      "pointerdown",
      handleOutsideClick,
    );

    window.addEventListener(
      "resize",
      handleViewportResize,
    );

    return () => {
      document.removeEventListener(
        "pointerdown",
        handleOutsideClick,
      );

      window.removeEventListener(
        "resize",
        handleViewportResize,
      );
    };
  }, [isCountryPickerOpen]);

  // --------------------------------------------------
  // COUNTRY DROPDOWN
  // --------------------------------------------------

  const toggleCountryPicker = () => {
    if (isCountryPickerOpen) {
      closeCountryPicker();
      return;
    }

    const rect =
      countryTriggerRef.current?.getBoundingClientRect();

    if (!rect) return;

    // Compact floating dropdown.
    const menuWidth = Math.min(
      320,
      window.innerWidth - 24,
    );

    const menuHeight = Math.min(
      260,
      window.innerHeight - 24,
    );

    // The search field has been removed; reserve only the menu padding.
    const listHeight = Math.max(
      80,
      menuHeight - 24,
    );

    const spaceBelow =
      window.innerHeight - rect.bottom;

    const spaceAbove = rect.top;

    const showAbove =
      spaceBelow < menuHeight + 12 &&
      spaceAbove > spaceBelow;

    const top = showAbove
      ? Math.max(
          12,
          rect.top - menuHeight - 8,
        )
      : Math.min(
          rect.bottom + 8,
          window.innerHeight - menuHeight - 12,
        );

    const left = Math.max(
      12,
      Math.min(
        rect.left,
        window.innerWidth - menuWidth - 12,
      ),
    );

    setCountryMenuPosition({
      top,
      left,
      width: menuWidth,
      height: menuHeight,
      listHeight,
    });

    setIsCountryPickerOpen(true);
  };

  const handleCountrySelect = (
    country: CountryCode,
  ) => {
    setSelectedCountry(country);

    closeCountryPicker();
    clearMessages();
  };

  const getParsedPhoneNumber = () => {
    const parsedPhone =
      parsePhoneNumberFromString(
        phoneNumber,
        selectedCountry,
      );

    if (
      !parsedPhone ||
      !parsedPhone.isValid()
    ) {
      return null;
    }

    return parsedPhone;
  };

  if (!open) return null;

  // --------------------------------------------------
  // GOOGLE - FIREBASE
  // --------------------------------------------------

  const handleGoogleLogin = async () => {
    if (isProviderLoading) return;

    setIsGoogleLoading(true);
    clearMessages();

    try {
      await setPersistence(authInstance, browserLocalPersistence);

      const provider =
        new GoogleAuthProvider();

      provider.setCustomParameters({
        prompt: "select_account",
      });

      await signInWithPopup(authInstance, provider);

      completeAuthentication();
    } catch (error: unknown) {
      console.error("Google Sign-In Error:", error);

      const errorCode = getErrorCode(error);

      if (
        errorCode === "auth/popup-closed-by-user"
      ) {
        setError("Google sign-in was cancelled.");
      } else if (
        errorCode === "auth/popup-blocked"
      ) {
        setError(
          "The Google sign-in popup was blocked by your browser.",
        );
      } else if (
        errorCode === "auth/unauthorized-domain"
      ) {
        setError(
          "This website domain is not authorized for Firebase sign-in.",
        );
      } else {
        setError(
          "Google sign-in failed. Please try again.",
        );
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  // --------------------------------------------------
  // APPLE - SUPABASE
  // --------------------------------------------------

  const handleAppleLogin = async () => {
    if (isProviderLoading) return;

    setIsAppleLoading(true);
    clearMessages();

    try {
      const supabase =
        createSupabaseBrowserClient();

      const redirectTo = new URL(
        "/auth/callback",
        window.location.origin,
      );

      redirectTo.searchParams.set("next", "/");

      const { error: oauthError } =
        await supabase.auth.signInWithOAuth({
          provider: "apple",
          options: {
            redirectTo: redirectTo.toString(),
          },
        });

      if (oauthError) {
        throw oauthError;
      }
    } catch (error: unknown) {
      console.error("Apple Sign-In Error:", error);

      setError(getErrorMessage(error));
    } finally {
      setIsAppleLoading(false);
    }
  };

  // --------------------------------------------------
  // GITHUB - FIREBASE
  // --------------------------------------------------

  const handleGithubLogin = async () => {
    if (isProviderLoading) return;

    setIsGithubLoading(true);
    clearMessages();

    try {
      const provider =
        new GithubAuthProvider();

      await signInWithPopup(authInstance, provider);

      completeAuthentication();
    } catch (error: unknown) {
      console.error("GitHub Sign-In Error:", error);

      const errorCode = getErrorCode(error);

      if (
        errorCode === "auth/popup-closed-by-user"
      ) {
        setError("GitHub sign-in was cancelled.");
      } else if (
        errorCode === "auth/popup-blocked"
      ) {
        setError(
          "The GitHub sign-in popup was blocked by your browser.",
        );
      } else if (
        errorCode === "auth/account-exists-with-different-credential"
      ) {
        setError(
          "An account already exists with the same email using another sign-in method.",
        );
      } else {
        setError(
          "GitHub sign-in failed. Please try again.",
        );
      }
    } finally {
      setIsGithubLoading(false);
    }
  };

  // --------------------------------------------------
  // X - FIREBASE
  // --------------------------------------------------

  const handleXLogin = async () => {
    if (isProviderLoading) return;

    setIsXLoading(true);
    clearMessages();

    try {
      const provider =
        new TwitterAuthProvider();

      const result = await signInWithPopup(authInstance, provider);

      const twitterProfile = result.user.providerData.find(
        (profile) => profile.providerId === "twitter.com"
      );

      // Log only whether profile fields are present; never log private values.
      console.info("X Profile Diagnostic:", {
        firebaseDisplayName: Boolean(result.user.displayName),
        firebasePhotoURL: Boolean(result.user.photoURL),
        twitterDisplayName: Boolean(twitterProfile?.displayName),
        twitterPhotoURL: Boolean(twitterProfile?.photoURL),
      });

      completeAuthentication();
    } catch (error: unknown) {
      console.error("X Sign-In Error:", error);

      const errorCode = getErrorCode(error);

      if (
        errorCode === "auth/popup-closed-by-user"
      ) {
        setError("X sign-in was cancelled.");
      } else if (
        errorCode === "auth/popup-blocked"
      ) {
        setError(
          "The X sign-in popup was blocked by your browser.",
        );
      } else if (
        errorCode === "auth/account-exists-with-different-credential"
      ) {
        setError(
          "An account already exists with the same email using another sign-in method.",
        );
      } else {
        setError(
          "X sign-in failed. Please try again.",
        );
      }
    } finally {
      setIsXLoading(false);
    }
  };

  // --------------------------------------------------
  // EMAIL OTP - EXISTING FIREBASE BACKEND
  // --------------------------------------------------

  const sendEmailVerificationCode = async (
    resend = false,
  ) => {
    const normalizedEmail =
      email.trim().toLowerCase();

    if (!normalizedEmail) {
      setError("Enter your email address.");
      return;
    }

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalizedEmail,
      )
    ) {
      setError("Enter a valid email address.");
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

      setSuccess(
        "Verification code sent to your email.",
      );
    } catch (error: unknown) {
      console.error("Email OTP Send Error:", error);

      setError(getErrorMessage(error));
    } finally {
      setIsSendingCode(false);
      setIsResendingCode(false);
    }
  };

  const handleVerifyEmailCode = async () => {
    const normalizedEmail =
      email.trim().toLowerCase();

    const normalizedCode = code.trim();

    if (!/^\d{6}$/.test(normalizedCode)) {
      setError(
        "Enter the 6-digit verification code.",
      );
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

      await setPersistence(authInstance, browserLocalPersistence);

      await signInWithCustomToken(
        authInstance,
        data.token,
      );

      completeAuthentication();
    } catch (error: unknown) {
      console.error(
        "Email OTP Verification Error:",
        error,
      );

      setError(getErrorMessage(error));
    } finally {
      setIsVerifyingCode(false);
    }
  };

  // --------------------------------------------------
  // PHONE OTP - SUPABASE
  // SMS + WHATSAPP
  // --------------------------------------------------

  const sendPhoneVerificationCode = async (
    resend = false,
  ) => {
    const parsedPhone = getParsedPhoneNumber();

    if (!parsedPhone) {
      setError(
        "Enter a valid phone number for the selected country.",
      );
      return;
    }

    const normalizedPhone = parsedPhone.number;

    if (resend) {
      setIsResendingPhoneCode(true);
    } else {
      setIsSendingPhoneCode(true);
    }

    clearMessages();

    try {
      const supabase =
        createSupabaseBrowserClient();

      // The selected channel is used for both
      // initial delivery and resend.

      const { error: otpError } =
        await supabase.auth.signInWithOtp({
          phone: normalizedPhone,
          options: {
            channel: phoneChannel,
            shouldCreateUser: true,
          },
        });

      if (otpError) {
        throw otpError;
      }

      setPhoneE164(normalizedPhone);
      setCode("");
      setAuthMode("phone-otp");

      const channelName =
        phoneChannel === "whatsapp"
          ? "WhatsApp"
          : "SMS";

      setSuccess(
        resend
          ? `A new verification code has been requested through ${channelName}.`
          : `Your verification code has been sent through ${channelName}.`,
      );
    } catch (error: unknown) {
      console.error(
        "Supabase Phone OTP Send Error:",
        error,
      );

      const message = getErrorMessage(error);
      const lowerMessage = message.toLowerCase();

      if (
        lowerMessage.includes("rate limit") ||
        lowerMessage.includes("too many") ||
        lowerMessage.includes("over_sms_send_rate_limit")
      ) {
        setError(
          "Please wait before requesting another verification code.",
        );
      } else if (
        lowerMessage.includes("phone_provider_disabled") ||
        lowerMessage.includes("provider is disabled")
      ) {
        setError(
          "Phone authentication is not enabled in Supabase.",
        );
      } else {
        setError(message);
      }
    } finally {
      setIsSendingPhoneCode(false);
      setIsResendingPhoneCode(false);
    }
  };

  const handleVerifyPhoneCode = async () => {
    const normalizedCode = code.trim();

    if (!phoneE164) {
      setError(
        "Your phone number is missing. Request a new code.",
      );
      return;
    }

    if (!/^\d{6}$/.test(normalizedCode)) {
      setError(
        "Enter the 6-digit verification code.",
      );
      return;
    }

    setIsVerifyingPhoneCode(true);
    clearMessages();

    try {
      const supabase =
        createSupabaseBrowserClient();

      const {
        data,
        error: verifyError,
      } = await supabase.auth.verifyOtp({
        phone: phoneE164,
        token: normalizedCode,

        // Supabase uses "sms" for phone OTP
        // verification through both channels.
        type: "sms",
      });

      if (verifyError) {
        throw verifyError;
      }

      if (!data.session) {
        throw new Error(
          "Phone verification completed without an active Supabase session.",
        );
      }

      completeAuthentication();
    } catch (error: unknown) {
      console.error(
        "Supabase Phone OTP Verification Error:",
        error,
      );

      const message = getErrorMessage(error);
      const lowerMessage = message.toLowerCase();

      if (
        lowerMessage.includes("otp_expired") ||
        lowerMessage.includes("expired")
      ) {
        setError(
          "This verification code has expired. Request a new one.",
        );
      } else if (
        lowerMessage.includes("invalid") ||
        lowerMessage.includes("token")
      ) {
        setError(
          "The verification code is incorrect. Please try again.",
        );
      } else {
        setError(message);
      }
    } finally {
      setIsVerifyingPhoneCode(false);
    }
  };

  // --------------------------------------------------
  // NAVIGATION
  // --------------------------------------------------

  const handleBackToProviders = () => {
    closeCountryPicker();
    clearMessages();

    setAuthMode("providers");

    setEmail("");
    setCode("");

    setPhoneNumber("");
    setPhoneE164("");

    setSelectedCountry("IN");
    setPhoneChannel("sms");
  };

  const handleBackToPhone = () => {
    closeCountryPicker();
    clearMessages();

    setCode("");
    setAuthMode("phone");
  };

  // --------------------------------------------------
  // LOGIN SHEET UI
  // --------------------------------------------------

  return (
    <div
      className="
        fixed inset-0 z-[100]
        flex items-center justify-center
        overflow-y-auto
        px-4 py-5 sm:px-6
      "
      role="dialog"
      aria-modal="true"
      aria-label="Sign in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      {/* Backdrop */}
      <div className="
        absolute inset-0
        bg-neutral-950/25
        backdrop-blur-[5px]
      " />

      {/* Main Modal */}
      <section
        className={`
          relative z-10 my-auto
          max-h-[calc(100dvh-2.5rem)]
          w-full max-w-[440px]
          overflow-y-auto
          rounded-[28px]
          border border-neutral-200/90
          bg-white
          shadow-[0_28px_90px_rgba(0,0,0,0.20)]
          ${
            authMode === "providers"
              ? "min-h-[min(560px,calc(100dvh-2.5rem))]"
              : ""
          }
        `}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {/* Close */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign-in"
          className="
            absolute right-4 top-4 z-20
            flex h-9 w-9 items-center justify-center
            rounded-full text-neutral-500
            transition hover:bg-neutral-100
            hover:text-neutral-950
            focus-visible:outline-none
            focus-visible:ring-2
            focus-visible:ring-neutral-400
          "
        >
          <span className="text-[25px] font-light leading-none">
            ×
          </span>
        </button>

        <div className="px-6 pb-8 pt-16 sm:px-8">

          {/* ======================================
              PROVIDER SCREEN
          ====================================== */}

          {authMode === "providers" && (
            <div>
              {notice && (
                <p role="status" className="mb-4 rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-center text-xs leading-5 text-neutral-600">
                  {notice}
                </p>
              )}

              {/* Google + Apple */}
              <div className="space-y-3">

                {/* Google */}
                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  disabled={isProviderLoading}
                  className="
                    flex h-[58px] w-full
                    items-center justify-center gap-3
                    rounded-full border border-neutral-200
                    bg-white px-5 text-sm font-medium
                    text-neutral-900
                    shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                    transition hover:border-neutral-300
                    hover:bg-neutral-50
                    disabled:cursor-not-allowed
                    disabled:opacity-50
                  "
                >
                  {/* Multicolor Google logo */}
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    width="22"
                    height="22"
                    aria-hidden="true"
                    className="h-[22px] w-[22px] shrink-0"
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

                  <span>
                    {isGoogleLoading
                      ? "Connecting..."
                      : "Continue with Google"}
                  </span>
                </button>

                {/* Apple */}
                <button
                  type="button"
                  onClick={() => void handleAppleLogin()}
                  disabled={isProviderLoading}
                  className="
                    flex h-[58px] w-full
                    items-center justify-center gap-3
                    rounded-full border border-neutral-200
                    bg-white px-5 text-sm font-medium
                    text-neutral-900
                    shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                    transition hover:border-neutral-300
                    hover:bg-neutral-50
                    disabled:cursor-not-allowed
                    disabled:opacity-50
                  "
                >
                  <Image
                    src="/icons/apple.svg"
                    alt=""
                    width={22}
                    height={22}
                    className="h-[22px] w-[22px] shrink-0 object-contain"
                  />

                  <span>
                    {isAppleLoading
                      ? "Connecting..."
                      : "Continue with Apple"}
                  </span>
                </button>
              </div>

              {/* GitHub + X + Phone */}
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleGithubLogin()}
                  disabled={isProviderLoading}
                  aria-label="Continue with GitHub"
                  title="GitHub"
                  className="
                    flex h-12 items-center justify-center
                    rounded-full border border-neutral-200
                    bg-white transition hover:bg-neutral-50
                    focus-visible:outline-none
                    focus-visible:ring-2
                    focus-visible:ring-neutral-400
                    disabled:opacity-50
                  "
                >
                  <Image
                    src="/icons/github.svg"
                    alt=""
                    width={22}
                    height={22}
                    className="h-[22px] w-[22px] object-contain"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => void handleXLogin()}
                  disabled={isProviderLoading}
                  aria-label="Continue with X"
                  title="X"
                  className="
                    flex h-12 items-center justify-center
                    rounded-full border border-neutral-200
                    bg-white transition hover:bg-neutral-50
                    focus-visible:outline-none
                    focus-visible:ring-2
                    focus-visible:ring-neutral-400
                    disabled:opacity-50
                  "
                >
                  <Image
                    src="/icons/twitter.svg"
                    alt=""
                    width={22}
                    height={22}
                    className="h-[22px] w-[22px] object-contain"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeCountryPicker();
                    clearMessages();
                    setSelectedCountry("IN");
                    setPhoneChannel("sms");
                    setAuthMode("phone");
                  }}
                  disabled={isSendingPhoneCode}
                  aria-label="Continue with phone"
                  title="Phone"
                  className="
                    flex h-12 items-center justify-center
                    rounded-full border border-neutral-200
                    bg-white transition hover:bg-neutral-50
                    focus-visible:outline-none
                    focus-visible:ring-2
                    focus-visible:ring-neutral-400
                    disabled:opacity-50
                  "
                >
                  <Image
                    src="/icons/phone.svg"
                    alt=""
                    width={21}
                    height={21}
                    className="h-[21px] w-[21px] object-contain"
                  />
                </button>
              </div>

              {/* OR */}
              <div className="my-6 flex items-center gap-3">
                <div className="h-px flex-1 bg-neutral-200" />

                <span className="
                  text-[11px] font-medium
                  tracking-[0.16em] text-neutral-400
                ">
                  OR
                </span>

                <div className="h-px flex-1 bg-neutral-200" />
              </div>

              {/* Email */}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendEmailVerificationCode();
                }}
                className="flex flex-col gap-3"
              >
                <label
                  htmlFor="scessa-login-email"
                  className="sr-only"
                >
                  Email address
                </label>

                <input
                  id="scessa-login-email"
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearMessages();
                  }}
                  placeholder="Email address"
                  autoComplete="email"
                  required
                  className="
                    h-[52px] w-full rounded-full
                    border border-neutral-200
                    bg-white px-5 text-sm
                    text-neutral-900 outline-none
                    placeholder:text-neutral-400
                    focus:border-neutral-500
                    focus:ring-1 focus:ring-neutral-300
                  "
                />

                <button
                  type="submit"
                  disabled={isSendingCode}
                  className="
                    flex h-[54px] w-full items-center
                    justify-center rounded-full border
                    border-neutral-200 bg-white px-5
                    text-sm font-medium text-neutral-900
                    shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                    transition hover:border-neutral-300
                    hover:bg-neutral-50
                    disabled:cursor-not-allowed
                    disabled:opacity-50
                  "
                >
                  {isSendingCode
                    ? "Sending..."
                    : "Continue"}
                </button>
              </form>

              {error && (
                <p role="alert" className="
                  mt-3 text-center text-sm text-red-600
                ">
                  {error}
                </p>
              )}

              <p className="
                mt-5 text-center
                text-[11px] leading-5
                text-neutral-400
              ">
                By continuing, you agree to the
                Terms of Service and Privacy Policy.
              </p>
            </div>
          )}

          {/* ======================================
              EMAIL OTP
          ====================================== */}

          {authMode === "otp" && (
            <div>
              <h2 className="
                text-center text-xl font-semibold
                tracking-tight text-neutral-950
              ">
                Check your email
              </h2>

              <p className="
                mt-2 text-center text-sm
                leading-6 text-neutral-500
              ">
                Enter the 6-digit code sent to{" "}
                <span className="font-medium text-neutral-800">
                  {email}
                </span>.
              </p>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleVerifyEmailCode();
                }}
                className="mt-7"
              >
                <label
                  htmlFor="scessa-email-otp"
                  className="sr-only"
                >
                  Email verification code
                </label>

                <input
                  id="scessa-email-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) => {
                    setCode(
                      event.target.value
                        .replace(/\D/g, "")
                        .slice(0, 6),
                    );

                    clearMessages();
                  }}
                  placeholder="000000"
                  autoFocus
                  className="
                    h-14 w-full rounded-full
                    border border-neutral-200
                    bg-white px-5 text-center
                    text-xl font-semibold
                    tracking-[0.4em]
                    text-neutral-950 outline-none
                    placeholder:text-neutral-300
                    focus:border-neutral-500
                    focus:ring-1 focus:ring-neutral-300
                  "
                />

                {error && (
                  <p role="alert" className="
                    mt-3 text-center text-sm text-red-600
                  ">
                    {error}
                  </p>
                )}

                {success && !error && (
                  <p role="status" className="
                    mt-3 text-center text-sm text-emerald-600
                  ">
                    {success}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={
                    isVerifyingCode ||
                    code.length !== 6
                  }
                  className="
                    mt-4 flex h-[52px] w-full
                    items-center justify-center
                    rounded-full border border-neutral-200
                    bg-white text-sm font-medium text-neutral-900
                    shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                    transition hover:border-neutral-300
                    hover:bg-neutral-50
                    disabled:cursor-not-allowed
                    disabled:opacity-50
                  "
                >
                  {isVerifyingCode
                    ? "Verifying..."
                    : "Verify and continue"}
                </button>
              </form>

              <div className="
                mt-5 flex items-center
                justify-center gap-2 text-sm
              ">
                <span className="text-neutral-500">
                  Didn&apos;t receive the code?
                </span>

                <button
                  type="button"
                  onClick={() =>
                    void sendEmailVerificationCode(true)
                  }
                  disabled={
                    isResendingCode ||
                    isSendingCode
                  }
                  className="
                    font-medium text-neutral-900
                    underline underline-offset-4
                    disabled:opacity-50
                  "
                >
                  {isResendingCode
                    ? "Sending..."
                    : "Resend"}
                </button>
              </div>

              <button
                type="button"
                onClick={handleBackToProviders}
                disabled={isVerifyingCode}
                className="
                  mt-3 flex h-11 w-full
                  items-center justify-center
                  rounded-full text-sm font-medium
                  text-neutral-600 hover:bg-neutral-50
                "
              >
                Back to sign-in options
              </button>
            </div>
          )}

          {/* ======================================
              PHONE NUMBER + COUNTRY CODE
          ====================================== */}

          {authMode === "phone" && (
            <div>
              <h2 className="
                text-center text-xl
                font-semibold tracking-tight
                text-neutral-950
              ">
                Enter your phone number
              </h2>

              <p className="
                mt-2 text-center text-sm
                leading-6 text-neutral-500
              ">
                Select your country and enter your phone number.
              </p>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendPhoneVerificationCode();
                }}
                className="mt-7"
              >
                {/* Compact phone field */}
                <div className="
                  flex h-[54px] w-full items-center
                  rounded-full border border-neutral-200
                  bg-white px-2 transition
                  focus-within:border-neutral-500
                  focus-within:ring-1
                  focus-within:ring-neutral-300
                ">
                  {/* Country trigger */}
                  <button
                    ref={countryTriggerRef}
                    type="button"
                    onClick={toggleCountryPicker}
                    aria-expanded={isCountryPickerOpen}
                    aria-haspopup="listbox"
                    aria-label={`Country ${selectedCountryData?.name ?? "India"}, calling code ${selectedCountryData?.dialCode ?? "+91"}`}
                    className="
                      flex h-10 w-[82px] shrink-0
                      items-center justify-center gap-1
                      rounded-full text-xs font-medium
                      text-neutral-800 transition
                      hover:bg-neutral-100
                      focus-visible:outline-none
                      focus-visible:ring-2
                      focus-visible:ring-neutral-400
                    "
                  >
                    <span
                      aria-hidden="true"
                      className="text-base leading-none"
                    >
                      {getCountryFlag(selectedCountry)}
                    </span>

                    <span>
                      {selectedCountryData?.dialCode ?? "+91"}
                    </span>

                    <svg
                      viewBox="0 0 20 20"
                      fill="none"
                      aria-hidden="true"
                      className={`
                        h-3.5 w-3.5 text-neutral-500
                        transition-transform
                        ${
                          isCountryPickerOpen
                            ? "rotate-180"
                            : ""
                        }
                      `}
                    >
                      <path
                        d="m5 7.5 5 5 5-5"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>

                  <div className="
                    mx-1 h-6 w-px shrink-0
                    bg-neutral-200
                  " />

                  <label
                    htmlFor="scessa-phone-number"
                    className="sr-only"
                  >
                    Phone number
                  </label>

                  <input
                    id="scessa-phone-number"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    value={phoneNumber}
                    onChange={(event) => {
                      setPhoneNumber(event.target.value);
                      clearMessages();
                    }}
                    placeholder="Phone number"
                    required
                    className="
                      h-full min-w-0 flex-1
                      bg-transparent px-3
                      text-sm text-neutral-900
                      outline-none
                      placeholder:text-neutral-400
                    "
                  />
                </div>

                {/* OTP channel selection */}
                <div className="mt-5">
                  <p className="
                    mb-3 text-sm font-medium
                    text-neutral-700
                  ">
                    Where should we send your OTP?
                  </p>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneChannel("sms");
                        clearMessages();
                      }}
                      aria-pressed={phoneChannel === "sms"}
                      className={`
                        flex h-[54px] items-center
                        justify-center gap-2
                        rounded-full border px-4
                        text-sm font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                        transition
                        ${
                          phoneChannel === "sms"
                            ? "border-neutral-300 bg-neutral-50 text-neutral-900 shadow-[0_2px_8px_rgba(0,0,0,0.06)] ring-1 ring-neutral-100"
                            : "border-neutral-200 bg-white text-neutral-900 hover:border-neutral-300 hover:bg-neutral-50"
                        }
                      `}
                    >
                      SMS

                      {phoneChannel === "sms" && (
                        <span aria-hidden="true">✓</span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPhoneChannel("whatsapp");
                        clearMessages();
                      }}
                      aria-pressed={phoneChannel === "whatsapp"}
                      className={`
                        flex h-[54px] items-center
                        justify-center gap-2
                        rounded-full border px-4
                        text-sm font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                        transition
                        ${
                          phoneChannel === "whatsapp"
                            ? "border-neutral-300 bg-neutral-50 text-neutral-900 shadow-[0_2px_8px_rgba(0,0,0,0.06)] ring-1 ring-neutral-100"
                            : "border-neutral-200 bg-white text-neutral-900 hover:border-neutral-300 hover:bg-neutral-50"
                        }
                      `}
                    >
                      WhatsApp

                      {phoneChannel === "whatsapp" && (
                        <span aria-hidden="true">✓</span>
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <p role="alert" className="
                    mt-4 text-center text-sm text-red-600
                  ">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSendingPhoneCode}
                  className="
                    mt-5 flex h-[52px] w-full
                    items-center justify-center
                    rounded-full border border-neutral-200
                    bg-white text-sm font-medium text-neutral-900
                    shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                    transition hover:border-neutral-300
                    hover:bg-neutral-50
                    disabled:cursor-not-allowed
                    disabled:opacity-50
                  "
                >
                  {isSendingPhoneCode
                    ? "Sending OTP..."
                    : "Continue"}
                </button>
              </form>

              <button
                type="button"
                onClick={handleBackToProviders}
                disabled={isSendingPhoneCode}
                className="
                  mt-3 flex h-11 w-full
                  items-center justify-center
                  rounded-full text-sm font-medium
                  text-neutral-600 hover:bg-neutral-50
                "
              >
                Back to sign-in options
              </button>
            </div>
          )}

          {/* ======================================
              PHONE OTP VERIFICATION
          ====================================== */}

          {authMode === "phone-otp" && (
            <div>
              <h2 className="
                text-center text-xl
                font-semibold tracking-tight
                text-neutral-950
              ">
                Enter verification code
              </h2>

              <p className="
                mt-2 text-center text-sm
                leading-6 text-neutral-500
              ">
                We sent your verification code through{" "}
                <span className="font-medium text-neutral-900">
                  {phoneChannel === "whatsapp"
                    ? "WhatsApp"
                    : "SMS"}
                </span>{" "}
                to{" "}
                <span className="font-medium text-neutral-900">
                  {phoneE164}
                </span>.
              </p>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleVerifyPhoneCode();
                }}
                className="mt-7"
              >
                <label
                  htmlFor="scessa-phone-otp"
                  className="sr-only"
                >
                  Phone verification code
                </label>

                <input
                  id="scessa-phone-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) => {
                    setCode(
                      event.target.value
                        .replace(/\D/g, "")
                        .slice(0, 6),
                    );

                    clearMessages();
                  }}
                  placeholder="000000"
                  autoFocus
                  className="
                    h-14 w-full rounded-full
                    border border-neutral-200
                    bg-white px-5 text-center
                    text-xl font-semibold
                    tracking-[0.4em]
                    text-neutral-950 outline-none
                    placeholder:text-neutral-300
                    focus:border-neutral-500
                    focus:ring-1 focus:ring-neutral-300
                  "
                />

                {error && (
                  <p role="alert" className="
                    mt-3 text-center text-sm text-red-600
                  ">
                    {error}
                  </p>
                )}

                {success && !error && (
                  <p role="status" className="
                    mt-3 text-center text-sm text-emerald-600
                  ">
                    {success}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={
                    isVerifyingPhoneCode ||
                    code.length !== 6
                  }
                  className="
                    mt-4 flex h-[52px] w-full
                    items-center justify-center
                    rounded-full border border-neutral-200
                    bg-white text-sm font-medium text-neutral-900
                    shadow-[0_1px_2px_rgba(0,0,0,0.04)]
                    transition hover:border-neutral-300
                    hover:bg-neutral-50
                    disabled:cursor-not-allowed
                    disabled:opacity-50
                  "
                >
                  {isVerifyingPhoneCode
                    ? "Verifying..."
                    : "Verify and continue"}
                </button>
              </form>

              {/* Resend using selected channel */}
              <div className="
                mt-5 flex items-center
                justify-center gap-2 text-sm
              ">
                <span className="text-neutral-500">
                  Didn&apos;t receive the code?
                </span>

                <button
                  type="button"
                  onClick={() =>
                    void sendPhoneVerificationCode(true)
                  }
                  disabled={
                    isResendingPhoneCode ||
                    isSendingPhoneCode
                  }
                  className="
                    font-medium text-neutral-900
                    underline underline-offset-4
                    disabled:opacity-50
                  "
                >
                  {isResendingPhoneCode
                    ? "Sending..."
                    : "Resend"}
                </button>
              </div>

              <button
                type="button"
                onClick={handleBackToPhone}
                disabled={
                  isVerifyingPhoneCode ||
                  isResendingPhoneCode
                }
                className="
                  mt-3 flex h-11 w-full
                  items-center justify-center
                  rounded-full text-sm font-medium
                  text-neutral-600 hover:bg-neutral-50
                "
              >
                Change phone number or channel
              </button>
            </div>
          )}
        </div>
      </section>

      {/* =========================================
          SHORT FLOATING COUNTRY DROPDOWN
      ========================================= */}

      {isCountryPickerOpen && countryMenuPosition && (
        <div
          ref={countryMenuRef}
          role="listbox"
          aria-label="Select country calling code"
          className="
            fixed z-[130]
            overflow-hidden
            rounded-[22px]
            border border-neutral-200
            bg-white p-3
            shadow-[0_16px_50px_rgba(0,0,0,0.16)]
          "
          style={{
            top: countryMenuPosition.top,
            left: countryMenuPosition.left,
            width: countryMenuPosition.width,
            maxHeight: countryMenuPosition.height,
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {/* Scrollable country list — no search field */}
          <div
            className="
              overflow-y-auto overscroll-contain
              touch-pan-y
              [scrollbar-gutter:stable]
            "
            style={{
              maxHeight: countryMenuPosition.listHeight,
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {PHONE_COUNTRIES.map((item) => {
              const isSelected =
                selectedCountry === item.country;

              return (
                <button
                  key={item.country}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() =>
                    handleCountrySelect(item.country)
                  }
                  className={`
                    flex w-full items-center
                    gap-3 rounded-xl px-3 py-2.5
                    text-left transition
                    hover:bg-neutral-100
                    ${
                      isSelected
                        ? "bg-neutral-100"
                        : "bg-white"
                    }
                  `}
                >
                  <span className="text-lg">
                    {getCountryFlag(item.country)}
                  </span>

                  <span className="
                    min-w-0 flex-1 truncate
                    text-sm font-medium
                    text-neutral-800
                  ">
                    {item.name}
                  </span>

                  <span className="
                    shrink-0 text-xs
                    tabular-nums text-neutral-500
                  ">
                    {item.dialCode}
                  </span>

                  {isSelected && (
                    <svg
                      viewBox="0 0 20 20"
                      fill="none"
                      aria-hidden="true"
                      className="
                        h-4 w-4 shrink-0
                        text-neutral-900
                      "
                    >
                      <path
                        d="m4.5 10.5 3.5 3.5 7.5-8"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}