"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { notify } from "@/components/notification-system";

interface BugReport {
  title: string;
  description: string;
  type: string;
  appVersion: string;
}

type CommunityPageSection = "about" | "terms" | "privacy" | "help";

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  onLogout?: () => void;
  ageVerified?: boolean;
  onStartAgeVerification?: () => void | Promise<void>;
  onSubmitBugReport?: (report: BugReport) => void | Promise<void>;
  onOpenCommunityPage?: (section: CommunityPageSection) => void;
}

type Reminder = {
  id: string;
  text: string;
  date: string;
  time: string;
};

type SettingsValues = Record<string, unknown>;

type QuietHours = {
  enabled: boolean;
  start: string;
  end: string;
  timeZone: string;
};

type ParentLinkStatus = {
  status: "none" | "pending" | "linked";
  email: string | null;
  expiresAt?: number | null;
  linkedAt?: number | null;
};

type ParentalControls = {
  dailyLimit: number;
  quietHours: QuietHours;
  web: boolean;
  images: boolean;
  voice: boolean;
  files: boolean;
  contentFilter: boolean;
  safeResponses: boolean;
  breakReminders: boolean;
};

type UsageDailyEntry = {
  date: string;
  requestCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number | null;
};

type UsageAggregate = {
  id: string;
  label: string;
  requestCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number | null;
};

type UsageMonthlyEntry = {
  month: string;
  requestCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costCoverage: "complete" | "partial" | "unavailable" | "unknown";
};

type UsageHistoryEntry = {
  id: string;
  createdAt: string | null;
  feature: string;
  featureLabel: string;
  model: string;
  mode: string;
  provider: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costAvailable: boolean;
};

type UsageSnapshot = {
  month: string;
  currency: "USD";
  monthlyLimitUsd: number | null;
  usedUsd: number | null;
  remainingUsd: number | null;
  costAvailable: boolean;
  costCoverage: "complete" | "partial" | "unavailable" | "unknown";
  pricedRequestCount: number;
  unpricedRequestCount: number;
  requestCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  daily: UsageDailyEntry[];
  monthly: UsageMonthlyEntry[];
  byFeature: UsageAggregate[];
  byModel: UsageAggregate[];
  history: UsageHistoryEntry[];
};

type FloatingOption = {
  label: string;
  description?: string;
};

type FloatingOptionMenu = {
  id: string;
  ariaLabel: string;
  value: string;
  options: FloatingOption[];
  onSelect: (value: string) => void;
  panelWidth?: number;
  panelMaxHeight?: number;
};

const STORAGE_KEY = "scessaai-settings-sheet-v1";
const PARENTAL_CONTROLS_STORAGE_KEY = "scessaai-parental-controls";
const DEFAULT_PARENTAL_CONTROLS: ParentalControls = {
  dailyLimit: 120,
  quietHours: {
    enabled: true,
    start: "21:00",
    end: "07:00",
    timeZone: "Asia/Kolkata",
  },
  web: true,
  images: true,
  voice: true,
  files: true,
  contentFilter: true,
  safeResponses: true,
  breakReminders: true,
};
const DAILY_LIMIT_OPTIONS = [30, 45, 60, 90, 120, 180, 240, 300];

function normalizeParentalControls(value: unknown): ParentalControls {
  const source = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const quietSource = source.quietHours && typeof source.quietHours === "object" && !Array.isArray(source.quietHours)
    ? source.quietHours as Record<string, unknown>
    : {};
  const validTime = (candidate: unknown, fallback: string) =>
    typeof candidate === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(candidate) ? candidate : fallback;
  const dailyLimit = Number(source.dailyLimit);

  return {
    dailyLimit: DAILY_LIMIT_OPTIONS.includes(dailyLimit) ? dailyLimit : DEFAULT_PARENTAL_CONTROLS.dailyLimit,
    quietHours: {
      enabled: typeof quietSource.enabled === "boolean" ? quietSource.enabled : DEFAULT_PARENTAL_CONTROLS.quietHours.enabled,
      start: validTime(quietSource.start, DEFAULT_PARENTAL_CONTROLS.quietHours.start),
      end: validTime(quietSource.end, DEFAULT_PARENTAL_CONTROLS.quietHours.end),
      timeZone: typeof quietSource.timeZone === "string" && quietSource.timeZone.trim()
        ? quietSource.timeZone
        : DEFAULT_PARENTAL_CONTROLS.quietHours.timeZone,
    },
    web: typeof source.web === "boolean" ? source.web : DEFAULT_PARENTAL_CONTROLS.web,
    images: typeof source.images === "boolean" ? source.images : DEFAULT_PARENTAL_CONTROLS.images,
    voice: typeof source.voice === "boolean" ? source.voice : DEFAULT_PARENTAL_CONTROLS.voice,
    files: typeof source.files === "boolean" ? source.files : DEFAULT_PARENTAL_CONTROLS.files,
    // Core safety protections remain enabled; they are not user-disableable.
    contentFilter: true,
    safeResponses: true,
    breakReminders: typeof source.breakReminders === "boolean" ? source.breakReminders : DEFAULT_PARENTAL_CONTROLS.breakReminders,
  };
}


const ACCENTS = [
  { label: "Blue", value: "#2563eb" },
  { label: "Violet", value: "#7c3aed" },
  { label: "Teal", value: "#0f9f8f" },
  { label: "Rose", value: "#e11d48" },
  { label: "Amber", value: "#d97706" },
  { label: "Graphite", value: "#52525b" },
];

const PROFILE_SHAPES = [
  { id: "circle", label: "Circle", clipPath: "circle(50% at 50% 50%)" },
  { id: "rounded-square", label: "Rounded square", clipPath: "inset(0 round 25%)" },
  // Three restrained decorative silhouettes inspired by the supplied shape reference.
  { id: "soft-scallop", label: "Soft scallop", clipPath: "polygon(50% 0%, 61% 7%, 73% 3%, 80% 15%, 93% 19%, 91% 32%, 100% 43%, 93% 54%, 97% 67%, 85% 75%, 86% 89%, 72% 92%, 61% 100%, 50% 93%, 39% 100%, 28% 92%, 14% 89%, 15% 75%, 3% 67%, 7% 54%, 0% 43%, 9% 32%, 7% 19%, 20% 15%, 27% 3%, 39% 7%)" },
  { id: "fine-scallop", label: "Fine scallop", clipPath: "polygon(50% 0%, 56% 7%, 64% 2%, 68% 10%, 77% 7%, 79% 17%, 89% 17%, 88% 27%, 98% 32%, 92% 41%, 100% 50%, 92% 59%, 98% 68%, 88% 73%, 89% 83%, 79% 83%, 77% 93%, 68% 90%, 64% 98%, 56% 93%, 50% 100%, 44% 93%, 36% 98%, 32% 90%, 23% 93%, 21% 83%, 11% 83%, 12% 73%, 2% 68%, 8% 59%, 0% 50%, 8% 41%, 2% 32%, 12% 27%, 11% 17%, 21% 17%, 23% 7%, 32% 10%, 36% 2%, 44% 7%)" },
  { id: "wave-medallion", label: "Wave", clipPath: "polygon(50% 0%, 62% 5%, 73% 2%, 81% 11%, 92% 17%, 93% 30%, 100% 40%, 95% 52%, 98% 64%, 88% 73%, 84% 86%, 71% 89%, 61% 100%, 49% 94%, 38% 100%, 28% 90%, 15% 87%, 12% 74%, 2% 64%, 6% 51%, 0% 40%, 8% 29%, 9% 17%, 21% 12%, 28% 2%, 39% 6%)" },
] as const;

const FONTS = [
  { label: "Inter", family: 'Inter, ui-sans-serif, system-ui, sans-serif', style: "normal" },
  { label: "Roboto", family: 'Roboto, Arial, sans-serif', style: "normal" },
  { label: "Open Sans", family: '"Open Sans", Arial, sans-serif', style: "normal" },
  { label: "Lato", family: 'Lato, Arial, sans-serif', style: "normal" },
  { label: "Montserrat", family: 'Montserrat, Arial, sans-serif', style: "normal" },
  { label: "Poppins", family: 'Poppins, Arial, sans-serif', style: "normal" },
  { label: "Nunito", family: 'Nunito, Arial, sans-serif', style: "normal" },
  { label: "Nunito Sans", family: '"Nunito Sans", Arial, sans-serif', style: "normal" },
  { label: "Ubuntu", family: 'Ubuntu, Arial, sans-serif', style: "normal" },
  { label: "Source Sans 3", family: '"Source Sans 3", Arial, sans-serif', style: "normal" },
  { label: "Noto Sans", family: '"Noto Sans", Arial, sans-serif', style: "normal" },
  { label: "Work Sans", family: '"Work Sans", Arial, sans-serif', style: "normal" },
  { label: "DM Sans", family: '"DM Sans", Arial, sans-serif', style: "normal" },
  { label: "Manrope", family: 'Manrope, Arial, sans-serif', style: "normal" },
  { label: "Raleway", family: 'Raleway, Arial, sans-serif', style: "normal" },
  { label: "Rubik", family: 'Rubik, Arial, sans-serif', style: "normal" },
  { label: "Mulish", family: 'Mulish, Arial, sans-serif', style: "normal" },
  { label: "Figtree", family: 'Figtree, Arial, sans-serif', style: "normal" },
  { label: "Plus Jakarta Sans", family: '"Plus Jakarta Sans", Arial, sans-serif', style: "normal" },
  { label: "IBM Plex Sans", family: '"IBM Plex Sans", Arial, sans-serif', style: "normal" },
  { label: "Arial", family: 'Arial, Helvetica, sans-serif', style: "normal" },
  { label: "Helvetica", family: 'Helvetica, Arial, sans-serif', style: "normal" },
  { label: "Verdana", family: 'Verdana, Geneva, sans-serif', style: "normal" },
  { label: "Tahoma", family: 'Tahoma, Geneva, sans-serif', style: "normal" },
  { label: "Trebuchet MS", family: '"Trebuchet MS", sans-serif', style: "normal" },
  { label: "Georgia", family: 'Georgia, "Times New Roman", serif', style: "normal" },
  { label: "Merriweather", family: 'Merriweather, Georgia, serif', style: "normal" },
  { label: "Playfair Display", family: '"Playfair Display", Georgia, serif', style: "normal" },
  { label: "Lora", family: 'Lora, Georgia, serif', style: "normal" },
  { label: "Libre Baskerville", family: '"Libre Baskerville", Georgia, serif', style: "normal" },
  { label: "PT Serif", family: '"PT Serif", Georgia, serif', style: "normal" },
  { label: "Times New Roman", family: '"Times New Roman", Times, serif', style: "normal" },
  { label: "Garamond", family: 'Garamond, "Times New Roman", serif', style: "normal" },
  { label: "Palatino", family: 'Palatino, "Palatino Linotype", serif', style: "normal" },
  { label: "Roboto Slab", family: '"Roboto Slab", Georgia, serif', style: "normal" },
  { label: "Bitter", family: 'Bitter, Georgia, serif', style: "normal" },
  { label: "Courier New", family: '"Courier New", Courier, monospace', style: "normal" },
  { label: "IBM Plex Mono", family: '"IBM Plex Mono", ui-monospace, monospace', style: "normal" },
  { label: "JetBrains Mono", family: '"JetBrains Mono", ui-monospace, monospace', style: "normal" },
  { label: "Fira Code", family: '"Fira Code", ui-monospace, monospace', style: "normal" },
  { label: "Source Code Pro", family: '"Source Code Pro", ui-monospace, monospace', style: "normal" },
  { label: "Consolas", family: 'Consolas, "Courier New", monospace', style: "normal" },
  { label: "System UI", family: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', style: "normal" },
];

const LANGUAGE_OPTIONS = [
  "English", "Hindi", "Gujarati", "Bengali", "Marathi", "Tamil",
  "Telugu", "Kannada", "Malayalam", "Punjabi", "Urdu", "Assamese",
  "Odia", "Sanskrit", "Spanish", "French", "German", "Italian",
  "Portuguese", "Dutch", "Swedish", "Norwegian", "Danish", "Finnish",
  "Polish", "Czech", "Slovak", "Ukrainian", "Russian", "Greek",
  "Turkish", "Arabic", "Hebrew", "Persian", "Chinese (Simplified)",
  "Chinese (Traditional)", "Japanese", "Korean", "Thai", "Vietnamese",
  "Indonesian", "Malay", "Filipino", "Swahili", "Amharic", "Romanian",
  "Hungarian", "Bulgarian", "Croatian", "Serbian", "Slovenian",
  "Lithuanian", "Latvian", "Estonian", "Icelandic", "Irish", "Welsh",
  "Afrikaans", "Nepali", "Sinhala", "Burmese", "Khmer", "Lao",
];

const GROUPS = [
  {
    title: "MY SCESSA",
    items: ["Personalisation", "Memory", "Voice"],
  },
  {
    title: "CUSTOMISATION",
    items: ["Appearance", "Accent color", "Fonts"],
  },
  {
    title: "ACCOUNT",
    items: [
      "Usage and analytics",
      "Parental controls",
      "Account",
      "Age verification",
    ],
  },
  {
    title: "GENERAL",
    items: [
      "Language",
      "Notifications",
      "Safety and wellbeing",
      "Storage",
      "Security",
      "Data controls",
      "Ads controls",
      "Report bug",
      "About",
    ],
  },
] as const;

const ICONS: Record<string, string> = {
  Personalisation: "/icons/personalisation.svg",
  Memory: "/icons/memory.svg",
  Voice: "/icons/voice.svg",
  Appearance: "/icons/appearance.svg",
  "Accent color": "/icons/accent-color.svg",
  Fonts: "/icons/fonts.svg",
  "Usage and analytics": "/icons/usage-analytics.svg",
  "Parental controls": "/icons/parental-controls.svg",
  Account: "/icons/manage-accounts.svg",
  "Age verification": "/icons/age-verification.svg",
  Language: "/icons/language.svg",
  Notifications: "/icons/notification.svg",
  "Safety and wellbeing": "/icons/safety-wellbeing.svg",
  Storage: "/icons/storage.svg",
  Security: "/icons/security.svg",
  "Data controls": "/icons/data-controls.svg",
  "Ads controls": "/icons/ads-controls.svg",
  "Report bug": "/icons/report-bug.svg",
  About: "/icons/about.svg",
  "Log out": "/icons/log-out.svg",
};

const DEFAULT_VALUES: SettingsValues = {
  tone: "Default",
  warmth: "Default",
  enthusiasm: "Default",
  emoji: "Default",
  visuals: "Default",
  headers: "Default",
  listStyle: "Default",
  customInstructions: "",
  fastAnswers: false,
  referenceHistory: true,
  webSearch: true,
  suggestedPrompts: true,
  scessaaiVoice: true,
  librarySearch: true,
  connectorSearch: true,
  memoryEnabled: true,
  memorySummary: "",
  appearanceTheme: "System default",
  profileShape: "circle",
  accentColor: "#2563eb",
  fontFamily: "System UI",
  voiceEnabled: true,
  voiceModel: "Aira",
  voiceLanguage: "Auto-detect",
  voiceSpeed: 1,
  voiceAutoPlay: false,
  productAnalytics: false,
  parentEmail: "",
  parentalControls: DEFAULT_PARENTAL_CONTROLS,
  interfaceLanguage: "English",
  responseLanguage: "Auto-detect",
  pushNotifications: true,
  emailNotifications: false,
  productUpdates: false,
  securityAlerts: true,
  breakReminders: false,
  reminderText: "",
  reminderDate: "",
  reminderTime: "",
  reminders: [],
  reduceSensitiveContent: true,
  storageImages: 0,
  storageFiles: 0,
  storageImageMB: 0,
  storageFileMB: 0,
  improveModels: false,
  locationEnabled: false,
  cookieAnalytics: false,
  cookiePersonalisation: false,
  marketingEmails: false,
  productAnnouncements: false,
  personalisedAds: false,
  adsMeasurement: false,
  securityTwoFactorAuth: false,
  securityAuthenticatorApp: false,
  securityTextMessage: false,
  securityLockdownMode: false,
  securityEnforceCsp: false,
  securityLoginAlerts: true,
  securityDeviceCodeSignIn: false,
};

function readLocalSettings(): SettingsValues {
  let parsed: SettingsValues = {};
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) parsed = JSON.parse(stored) as SettingsValues;
  } catch {
    parsed = {};
  }

  let separatelyStoredParental: unknown = null;
  try {
    const storedParental = window.localStorage.getItem(PARENTAL_CONTROLS_STORAGE_KEY);
    if (storedParental) separatelyStoredParental = JSON.parse(storedParental);
  } catch {
    separatelyStoredParental = null;
  }

  return {
    ...DEFAULT_VALUES,
    ...parsed,
    parentalControls: normalizeParentalControls(
      parsed.parentalControls ?? separatelyStoredParental ?? DEFAULT_PARENTAL_CONTROLS,
    ),
  };
}


function Icon({
  name,
  size = 19,
}: {
  name: string;
  size?: number;
}) {
  if (name === "close") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    );
  }

  if (name === "check") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m5 12 4 4L19 6" />
      </svg>
    );
  }

  if (name === "chevron") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m9 18 6-6-6-6" />
      </svg>
    );
  }

  if (name === "back") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m15 18-6-6 6-6" />
      </svg>
    );
  }

  if (name === "aa") {
    return <span className="text-[17px] font-medium">Aa</span>;
  }

  if (name === "upload") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
        <path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
      </svg>
    );
  }

  if (name === "refresh") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 7v5h-5" />
        <path d="M4.9 9a7.5 7.5 0 0 1 12.6-2L20 12" />
        <path d="M4 17v-5h5" />
        <path d="M19.1 15a7.5 7.5 0 0 1-12.6 2L4 12" />
      </svg>
    );
  }

  if (name === "pencil") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m15 5 4 4M4 20l4.2-.9L19 8.3a2.1 2.1 0 0 0-3-3L5.2 16.1 4 20Z" />
      </svg>
    );
  }

  const src = ICONS[name] ?? `/icons/${name.toLowerCase().replaceAll(" ", "-")}.svg`;

  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  );
}

function Toggle({
  checked,
  onChange,
  accent,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  accent: string;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        backgroundColor: checked ? accent : "#c9cbd0",
        ["--tw-ring-color" as string]: accent,
      }}
    >
      <span
        className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="tc-setting-row flex min-h-[66px] items-center justify-between gap-5 rounded-[20px] px-4 py-3 transition-colors hover:bg-neutral-500/5">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium leading-5">{label}</p>
        {description && (
          <p className="mt-1 text-[12px] leading-[1.55] text-neutral-500">
            {description}
          </p>
        )}
      </div>
      <div className="flex w-[min(48%,250px)] shrink-0 items-center justify-end">
        {children}
      </div>
    </div>
  );
}

function PillSelect({
  id,
  value,
  label,
  onOpen,
  isOpen = false,
  className = "w-full max-w-[240px]",
}: {
  id?: string;
  value: string;
  label: string;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
  isOpen?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <button
        id={id}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={onOpen}
        className="tc-control flex h-[42px] w-full items-center justify-between gap-3 rounded-full border border-neutral-200 bg-white px-4 text-left text-[13px] font-normal transition hover:border-neutral-300 focus-visible:outline-none focus-visible:ring-2"
      >
        <span className="min-w-0 truncate">{value}</span>
        <span className="shrink-0 text-neutral-500">
          <Icon name="back" size={13} />
        </span>
      </button>
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="mb-4 rounded-[24px] border border-neutral-200 p-4 sm:p-5">
      <div className="mb-3">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        {description && (
          <p className="mt-1 text-[12px] leading-5 text-neutral-500">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}

function GeneralSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="mb-5">
      <div className="mb-3 px-4">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        {description && (
          <p className="mt-1 text-[12px] leading-5 text-neutral-500">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}

function SettingsContentSkeleton({ theme }: { theme: "Dark" | "Light" }) {
  const dark = theme === "Dark";
  const block = dark ? "bg-neutral-700/80" : "bg-neutral-200";
  const softBlock = dark ? "bg-neutral-800" : "bg-neutral-100";

  return (
    <div aria-label="Loading settings" aria-busy="true" className="w-full animate-pulse">
      <div className="mb-5 px-3">
        <div className={`h-3 w-24 rounded-full ${block}`} />
      </div>

      <div className="space-y-1">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="flex min-h-[66px] items-center justify-between gap-5 rounded-[20px] px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className={`h-3.5 rounded-full ${block} ${index % 3 === 0 ? "w-28" : index % 3 === 1 ? "w-24" : "w-32"}`} />
              <div className={`mt-2 h-3 w-[min(72%,280px)] rounded-full ${softBlock}`} />
            </div>
            <div className={`h-[42px] w-full max-w-[240px] shrink-0 rounded-full ${softBlock}`} />
          </div>
        ))}
      </div>

      <div className="mt-5 space-y-3 px-4">
        <div className={`h-3 w-36 rounded-full ${block}`} />
        <div className={`h-3 w-3/4 rounded-full ${softBlock}`} />
      </div>
    </div>
  );
}

export default function SettingsSheet({
  open,
  onClose,
  onLogout,
  ageVerified = false,
  onOpenCommunityPage,
}: SettingsSheetProps) {
  const [selectedItem, setSelectedItem] = useState("Personalisation");
  const [activeSubPage, setActiveSubPage] = useState<"main" | "advanced">("main");
  const [values, setValues] = useState<SettingsValues>(() => ({ ...DEFAULT_VALUES }));
  const setNotice = useCallback((message: string) => {
    const trimmed = message.trim();
    if (!trimmed) return;

    const lower = trimmed.toLowerCase();
    const isError = /failed|could not|unable|invalid|error|not configured|cannot|expired/.test(lower);
    const isWarning = /not connected|not sent|locally|local preview|draft|requires|needs a connected/.test(lower);
    const type = isError ? "error" : isWarning ? "warning" : "success";

    notify({
      type,
      title: isError ? "Something went wrong" : isWarning ? "Action needs attention" : "ThinkClerk",
      message: trimmed,
      duration: 5000,
    });
  }, []);
  const [systemDark, setSystemDark] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [usageSnapshot, setUsageSnapshot] = useState<UsageSnapshot | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState("");
  const [usageChartMetric, setUsageChartMetric] = useState<"tokens" | "requests" | "cost">("tokens");
  const [storageEstimate, setStorageEstimate] = useState<{ usageBytes: number; quotaBytes: number } | null>(null);
  const [storageEstimateStatus, setStorageEstimateStatus] = useState<"idle" | "loading" | "ready" | "unsupported" | "error">("idle");
  const [mounted, setMounted] = useState(false);
  const [fontDraft, setFontDraft] = useState("System UI");
  const [floatingOptionMenu, setFloatingOptionMenu] = useState<FloatingOptionMenu | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [editingAccountField, setEditingAccountField] = useState<"accountName" | "username" | null>(null);
  const [accountFieldDraft, setAccountFieldDraft] = useState("");
  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [profileShapeOpen, setProfileShapeOpen] = useState(false);
  const profileEditButtonRef = useRef<HTMLButtonElement | null>(null);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportTitle, setReportTitle] = useState("");
  const [reportDescription, setReportDescription] = useState("");
  const [reportType, setReportType] = useState("Bug or malfunction");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");

  const [parentOpen, setParentOpen] = useState(false);
  const [parentEmail, setParentEmail] = useState("");
  const [parentLinkStatus, setParentLinkStatus] = useState<ParentLinkStatus>({ status: "none", email: null });

  const [ageOpen, setAgeOpen] = useState(false);

  const [dataDialog, setDataDialog] = useState<string | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState("");
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryLoadError, setMemoryLoadError] = useState("");
  const [memorySaveError, setMemorySaveError] = useState("");
  const [memorySaving, setMemorySaving] = useState(false);
  const [instructionDraft, setInstructionDraft] = useState("");
  const [instructionsOpen, setInstructionsOpen] = useState(false);

  const [reminderDraft, setReminderDraft] = useState("");
  const [reminderDateDraft, setReminderDateDraft] = useState("");
  const [reminderTimeDraft, setReminderTimeDraft] = useState("");

  const memoryLoadRequestRef = useRef(0);
  const floatingAnchorRef = useRef<HTMLElement | null>(null);
  const floatingPanelRef = useRef<HTMLElement | null>(null);
  const [floatingPosition, setFloatingPosition] = useState({ top: 12, left: 12 });
  const [floatingPositioned, setFloatingPositioned] = useState(false);
  const floatingOptionAnchorRef = useRef<HTMLElement | null>(null);
  const floatingOptionPanelRef = useRef<HTMLElement | null>(null);
  const settingsDialogRef = useRef<HTMLElement | null>(null);
  const [floatingOptionPosition, setFloatingOptionPosition] = useState({ top: 12, left: 12 });
  const [floatingOptionPositioned, setFloatingOptionPositioned] = useState(false);
  const floatingSheetOpenRef = useRef(false);
  floatingSheetOpenRef.current = reportOpen || Boolean(dataDialog) || ageOpen || parentOpen || memoryOpen || instructionsOpen || Boolean(floatingOptionMenu) || Boolean(editingAccountField) || profileEditorOpen || profileShapeOpen;

  const setFloatingPanelRef = (node: HTMLElement | null) => {
    floatingPanelRef.current = node;
  };

  const setFloatingOptionPanelRef = (node: HTMLElement | null) => {
    floatingOptionPanelRef.current = node;
  };

  const closeFloatingSheets = () => {
    setReportOpen(false);
    setDataDialog(null);
    setAgeOpen(false);
    setParentOpen(false);
    memoryLoadRequestRef.current += 1;
    setMemoryOpen(false);
    setMemoryLoading(false);
    setMemorySaving(false);
    setInstructionsOpen(false);
    setFloatingOptionMenu(null);
    setEditingAccountField(null);
    setProfileEditorOpen(false);
    setProfileShapeOpen(false);
  };

  const openFloatingSheet = (
    setOpen: (next: boolean) => void,
    event: { currentTarget: HTMLElement },
    _panelWidth = 360,
    _panelHeight = 420,
  ) => {
    // Every floating panel keeps the exact trigger that opened it. Its final
    // position is measured after the panel is mounted, rather than guessed.
    floatingAnchorRef.current = event.currentTarget;
    setFloatingPositioned(false);
    setFloatingPosition({ top: 12, left: 12 });
    closeFloatingSheets();
    setOpen(true);
  };

  const openProfileShapePicker = () => {
    setProfileEditorOpen(false);
    setProfileShapeOpen(true);
  };

  const openFloatingOptionMenu = (
    event: MouseEvent<HTMLButtonElement>,
    menu: FloatingOptionMenu,
  ) => {
    floatingOptionAnchorRef.current = event.currentTarget;
    setFloatingOptionPositioned(false);
    setFloatingOptionPosition({ top: 12, left: 12 });
    setFloatingOptionMenu(menu);
  };

  // A single positioning engine is shared by every trigger-based drawer.
  // It follows the active trigger on scroll/resize and opens on the side with
  // more available space, while remaining fully inside the viewport.
  useEffect(() => {
    const anchor = floatingAnchorRef.current;
    const panel = floatingPanelRef.current;
    const isOpen =
      reportOpen || Boolean(dataDialog) || ageOpen || parentOpen ||
      instructionsOpen || Boolean(floatingOptionMenu);
    if (!isOpen || !anchor || !panel || !anchor.isConnected) {
      if (!isOpen) setFloatingPositioned(false);
      return;
    }

    const updateFloatingPosition = () => {
      const currentAnchor = floatingAnchorRef.current;
      const currentPanel = floatingPanelRef.current;
      if (!currentAnchor || !currentPanel || !currentAnchor.isConnected) return;

      const anchorRect = currentAnchor.getBoundingClientRect();
      const margin = 12;
      const gap = 6;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const panelWidth = Math.min(currentPanel.getBoundingClientRect().width || 360, viewportWidth - margin * 2);
      const desiredHeight = Math.min(
        Math.max(currentPanel.scrollHeight, currentPanel.getBoundingClientRect().height),
        viewportHeight - margin * 2,
      );
      const availableBelow = Math.max(0, viewportHeight - anchorRect.bottom - gap - margin);
      const availableAbove = Math.max(0, anchorRect.top - gap - margin);
      const placeBelow = desiredHeight <= availableBelow || availableBelow >= availableAbove;
      const availableHeight = Math.max(140, placeBelow ? availableBelow : availableAbove);
      currentPanel.style.maxHeight = `${Math.floor(Math.min(availableHeight, viewportHeight - margin * 2))}px`;

      const measuredHeight = Math.min(
        Math.max(currentPanel.scrollHeight, currentPanel.getBoundingClientRect().height),
        availableHeight,
      );
      const top = placeBelow
        ? Math.min(anchorRect.bottom + gap, viewportHeight - measuredHeight - margin)
        : Math.max(margin, anchorRect.top - measuredHeight - gap);
      const preferredLeft = anchorRect.right - panelWidth;
      const left = Math.max(margin, Math.min(preferredLeft, viewportWidth - panelWidth - margin));

      setFloatingPosition({ top: Math.round(top), left: Math.round(left) });
      setFloatingPositioned(true);
    };

    const frame = window.requestAnimationFrame(updateFloatingPosition);
    window.addEventListener("resize", updateFloatingPosition);
    window.addEventListener("scroll", updateFloatingPosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateFloatingPosition);
      window.removeEventListener("scroll", updateFloatingPosition, true);
    };
  }, [
    open,
    reportOpen,
    dataDialog,
    ageOpen,
    parentOpen,
    instructionsOpen,
    floatingOptionMenu,
  ]);

  useEffect(() => {
    if (!floatingOptionMenu) {
      setFloatingOptionPositioned(false);
      return;
    }

    const updateOptionPosition = () => {
      const anchor = floatingOptionAnchorRef.current;
      const panel = floatingOptionPanelRef.current;
      const settingsDialog = settingsDialogRef.current;
      if (!anchor || !panel || !settingsDialog || !anchor.isConnected) return;

      const anchorRect = anchor.getBoundingClientRect();
      const dialogRect = settingsDialog.getBoundingClientRect();
      const margin = 12;
      const gap = 6;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const boundedWidth = Math.max(120, Math.min(dialogRect.width - margin * 2, viewportWidth - margin * 2));
      const configuredWidth = floatingOptionMenu.panelWidth ?? 245;
      const panelWidth = Math.min(configuredWidth, boundedWidth);
      panel.style.width = `${Math.floor(panelWidth)}px`;

      // The dropdown is constrained to the SettingsSheet dialog, not merely
      // the browser viewport. Long language lists scroll inside this boundary.
      const maxConfiguredHeight = floatingOptionMenu.panelMaxHeight ?? 390;
      const containerMaxHeight = Math.max(100, Math.min(dialogRect.height - margin * 2, viewportHeight - margin * 2));
      const desiredHeight = Math.min(
        Math.max(panel.scrollHeight, panel.getBoundingClientRect().height),
        maxConfiguredHeight,
        containerMaxHeight,
      );
      const availableBelow = Math.max(0, Math.min(
        dialogRect.bottom - anchorRect.bottom - gap - margin,
        viewportHeight - anchorRect.bottom - gap - margin,
      ));
      const availableAbove = Math.max(0, Math.min(
        anchorRect.top - dialogRect.top - gap - margin,
        anchorRect.top - gap - margin,
      ));
      const placeBelow = desiredHeight <= availableBelow || availableBelow >= availableAbove;
      const chosenSpace = placeBelow ? availableBelow : availableAbove;
      const availableHeight = Math.max(80, Math.min(chosenSpace, containerMaxHeight));
      panel.style.maxHeight = `${Math.floor(Math.min(maxConfiguredHeight, availableHeight))}px`;

      const measuredHeight = Math.min(
        Math.max(panel.getBoundingClientRect().height, panel.scrollHeight),
        Math.min(maxConfiguredHeight, availableHeight),
      );
      const minTop = Math.max(dialogRect.top + margin, margin);
      const maxTop = Math.min(dialogRect.bottom - measuredHeight - margin, viewportHeight - measuredHeight - margin);
      const preferredTop = placeBelow
        ? anchorRect.bottom + gap
        : anchorRect.top - measuredHeight - gap;
      const top = Math.max(minTop, Math.min(preferredTop, Math.max(minTop, maxTop)));

      const minLeft = Math.max(dialogRect.left + margin, margin);
      const maxLeft = Math.min(dialogRect.right - panelWidth - margin, viewportWidth - panelWidth - margin);
      const preferredLeft = anchorRect.right - panelWidth;
      const left = Math.max(minLeft, Math.min(preferredLeft, Math.max(minLeft, maxLeft)));

      setFloatingOptionPosition({ top: Math.round(top), left: Math.round(left) });
      setFloatingOptionPositioned(true);
    };

    const frame = window.requestAnimationFrame(updateOptionPosition);
    window.addEventListener("resize", updateOptionPosition);
    window.addEventListener("scroll", updateOptionPosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateOptionPosition);
      window.removeEventListener("scroll", updateOptionPosition, true);
    };
  }, [floatingOptionMenu]);

  const themeValue = String(values.appearanceTheme ?? "System default");
  const theme: "Dark" | "Light" = themeValue === "Dark"
    ? "Dark"
    : themeValue === "Light"
      ? "Light"
      : systemDark
        ? "Dark"
        : "Light";

  const accent = String(values.accentColor ?? "#2563eb");
  const fontName = String(values.fontFamily ?? "System");
  const font = FONTS.find((item) => item.label === fontName) ?? FONTS[0];

  const pageDescription: Record<string, string> = {
    Personalisation: "Personalise how ScessaAI responds to you.",
    Memory: "Manage saved memories and preferences.",
    Voice: "Customise voice and spoken responses.",
    Appearance: "Choose light, dark, or system appearance.",
    "Accent color": "Choose the main interface accent colour.",
    Fonts: "Choose typography across the interface.",
    "Usage and analytics": "Review your actual monthly AI usage, recorded tokens, and remaining budget.",
    "Parental controls": "Link a parent or legal guardian to your ThinkClerk account.",
    Account: "",
    "Age verification": "Review verification status or start verification.",
    Language: "Set your preferred interface and response language.",
    Notifications: "Choose notification preferences.",
    "Safety and wellbeing": "Manage content preferences and personal wellbeing reminders.",
    Storage: "Review your browser storage estimate and upload totals.",
    Security: "Review account and application security options.",
    "Data controls": "Manage available privacy and data preferences.",
    "Ads controls": "Choose advertising preferences.",
    "Report bug": "Prepare a bug report.",
    About: "App version, company information, legal documents, and support.",
  };

  const setValue = useCallback((key: string, value: unknown) => {
    setValues((current) => ({ ...current, [key]: value }));
    setNotice("");
  }, [setNotice]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open || selectedItem !== "Storage") return;

    let active = true;
    const readStorageEstimate = async () => {
      const storageManager = typeof navigator !== "undefined" ? navigator.storage : undefined;
      if (!storageManager || typeof storageManager.estimate !== "function") {
        if (active) {
          setStorageEstimate(null);
          setStorageEstimateStatus("unsupported");
        }
        return;
      }

      setStorageEstimateStatus("loading");
      try {
        const estimate = await storageManager.estimate();
        const usageBytes = estimate.usage;
        const quotaBytes = estimate.quota;

        if (
          typeof usageBytes !== "number" || !Number.isFinite(usageBytes) || usageBytes < 0 ||
          typeof quotaBytes !== "number" || !Number.isFinite(quotaBytes) || quotaBytes <= 0
        ) {
          if (active) {
            setStorageEstimate(null);
            setStorageEstimateStatus("error");
          }
          return;
        }

        if (active) {
          setStorageEstimate({ usageBytes, quotaBytes });
          setStorageEstimateStatus("ready");
        }
      } catch {
        if (active) {
          setStorageEstimate(null);
          setStorageEstimateStatus("error");
        }
      }
    };

    void readStorageEstimate();
    const handleWindowFocus = () => void readStorageEstimate();
    window.addEventListener("focus", handleWindowFocus);

    return () => {
      active = false;
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, [open, selectedItem]);

  useEffect(() => {
    if (!open) {
      setAuthReady(false);
      setSettingsLoading(false);
      return;
    }

    let active = true;
    setSettingsLoading(false);

    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        if (!active) return;
        setUser(nextUser);
        setAuthReady(true);
      },
      () => {
        if (!active) return;
        setUser(null);
        setAuthReady(true);
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [open]);

  useEffect(() => {
    // Load the saved local preferences as soon as SettingsSheet mounts, even
    // while the dialog is closed. This lets global appearance preferences be
    // applied to the app before the user opens Settings.
    try {
      const savedValues = readLocalSettings();
      if (savedValues.fontFamily === "System") savedValues.fontFamily = "System UI";
      setValues(savedValues);
      setFontDraft(String(savedValues.fontFamily ?? "System UI"));
    } catch {
      // Settings still work for the current session.
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    // Settings are intentionally disconnected from the backend.
    // Load only this browser's saved preferences and never overwrite them
    // with account/cloud data.
    try {
      const localSettings = readLocalSettings();
      const nextValues: SettingsValues = {
        ...DEFAULT_VALUES,
        ...localSettings,
        parentalControls: normalizeParentalControls(localSettings.parentalControls),
      };
      if (nextValues.fontFamily === "System") nextValues.fontFamily = "System UI";
      setValues(nextValues);
      setFontDraft(String(nextValues.fontFamily ?? "System UI"));
      setParentLinkStatus({ status: "none", email: null });
      setParentEmail("");
    } catch {
      // The in-memory defaults remain available if local storage is unavailable.
    } finally {
      setSettingsLoading(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || selectedItem !== "Usage and analytics") return;
    setUsageSnapshot(null);
    setUsageLoading(false);
    setUsageError("Usage data is disconnected while Settings is being redesigned. No account usage is being requested.");
  }, [open, selectedItem]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (floatingOptionMenu) {
          setFloatingOptionMenu(null);
          return;
        }
        const hasFloatingSheet = floatingSheetOpenRef.current;
        setReportOpen(false);
            setDataDialog(null);
        setAgeOpen(false);
        setParentOpen(false);
        setMemoryOpen(false);
        setInstructionsOpen(false);
        setFloatingOptionMenu(null);
        setEditingAccountField(null);
        setProfileEditorOpen(false);
        setProfileShapeOpen(false);
        if (!hasFloatingSheet) onClose();
      }
    };

    document.addEventListener("keydown", handleKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [open, onClose, floatingOptionMenu]);

  useEffect(() => {
    if (!mounted) return;

    const root = document.documentElement;

    // Appearance is an app-wide preference. Settings resolves "System default"
    // through the theme value above, then publishes the resolved theme on the
    // document root so ChatPage and other app surfaces can respond consistently.
    root.dataset.thinkclerkAppTheme = theme;
    root.style.colorScheme = theme === "Dark" ? "dark" : "light";

    // Accent colour and typography remain app-wide preferences.
    root.style.setProperty("--scessaai-accent", accent);
    root.style.setProperty("--scessaai-font-family", font.family);
    root.style.setProperty("--scessai-font-style", font.style);

    let styleTag = document.getElementById("scessaai-global-settings-style") as HTMLStyleElement | null;
    if (!styleTag) {
      styleTag = document.createElement("style");
      styleTag.id = "scessaai-global-settings-style";
      document.head.appendChild(styleTag);
    }

    styleTag.textContent = `
      :root {
        --scessaai-accent: ${accent};
        --scessaai-font-family: ${font.family};
        --scessaai-font-style: ${font.style};
      }
      body {
        font-family: var(--scessaai-font-family) !important;
        font-style: var(--scessaai-font-style) !important;
      }
      body *:not(svg):not(path) {
        font-family: var(--scessaai-font-family) !important;
      }
      [data-scessaai-font-preview="true"],
      [data-scessaai-font-preview="true"] * {
        font-family: var(--scessaai-preview-font-family) !important;
        font-style: var(--scessaai-preview-font-style) !important;
      }
      [data-settings-theme="Dark"] {
        background: #09090b !important;
        color: #f4f4f5 !important;
      }
      [data-settings-theme="Dark"] [class*="bg-white"],
      [data-settings-theme="Dark"] [class*="bg-neutral-50"],
      [data-settings-theme="Dark"] [class*="bg-neutral-100"],
      [data-settings-theme="Dark"] [class*="bg-[#fafafa]"] {
        background-color: #202023 !important;
      }
      [data-settings-theme="Dark"] [class*="border-neutral-"],
      [data-settings-theme="Dark"] [class*="border-white"] {
        border-color: #3f3f46 !important;
      }
      [data-settings-theme="Dark"] [class*="text-neutral-900"],
      [data-settings-theme="Dark"] [class*="text-neutral-800"],
      [data-settings-theme="Dark"] [class*="text-neutral-700"],
      [data-settings-theme="Dark"] [class*="text-zinc-900"],
      [data-settings-theme="Dark"] [class*="text-black"] {
        color: #f4f4f5 !important;
      }
      [data-settings-theme="Dark"] [class*="text-neutral-600"],
      [data-settings-theme="Dark"] [class*="text-neutral-500"],
      [data-settings-theme="Dark"] [class*="text-neutral-400"],
      [data-settings-theme="Dark"] [class*="text-zinc-500"],
      [data-settings-theme="Dark"] [class*="text-gray-500"] {
        color: #a1a1aa !important;
      }
      [data-settings-theme="Dark"] input,
      [data-settings-theme="Dark"] textarea,
      [data-settings-theme="Dark"] select {
        background-color: #18181b !important;
        border-color: #3f3f46 !important;
        color: #f4f4f5 !important;
      }
      [data-settings-theme="Dark"] img[src^="/icons/"] {
        filter: brightness(0) invert(1) !important;
      }
      [data-settings-theme="Dark"] .settings-sidebar {
        background-color: #202023 !important;
      }
      [data-settings-theme="Dark"] .settings-content {
        background-color: #18181b !important;
      }

      /* App-wide dark appearance for ChatPage and shared application surfaces. */
      [data-scessaai-app-theme="Dark"] body {
        background-color: #09090b !important;
        color: #f4f4f5 !important;
      }
      [data-scessaai-app-theme="Dark"] body main {
        background-color: #09090b !important;
        color: #f4f4f5 !important;
      }
      [data-scessaai-app-theme="Dark"] body [class~="bg-white"],
      [data-scessaai-app-theme="Dark"] body [class~="bg-[#fafafa]"],
      [data-scessaai-app-theme="Dark"] body [class~="bg-[#f7f7f7]"],
      [data-scessaai-app-theme="Dark"] body [class~="bg-neutral-50"],
      [data-scessaai-app-theme="Dark"] body [class~="bg-neutral-100"] {
        background-color: #18181b !important;
      }
      [data-scessaai-app-theme="Dark"] body [class~="text-black"],
      [data-scessaai-app-theme="Dark"] body [class~="text-neutral-900"],
      [data-scessaai-app-theme="Dark"] body [class~="text-neutral-800"],
      [data-scessaai-app-theme="Dark"] body [class~="text-neutral-700"],
      [data-scessaai-app-theme="Dark"] body [class~="text-zinc-900"],
      [data-scessaai-app-theme="Dark"] body [class~="text-gray-900"] {
        color: #f4f4f5 !important;
      }
      [data-scessaai-app-theme="Dark"] body [class~="text-neutral-600"],
      [data-scessaai-app-theme="Dark"] body [class~="text-neutral-500"],
      [data-scessaai-app-theme="Dark"] body [class~="text-neutral-400"],
      [data-scessaai-app-theme="Dark"] body [class~="text-zinc-500"],
      [data-scessaai-app-theme="Dark"] body [class~="text-gray-500"] {
        color: #a1a1aa !important;
      }
      [data-scessaai-app-theme="Dark"] body [class~="border-[#e7e7e7]"],
      [data-scessaai-app-theme="Dark"] body [class~="border-neutral-200"],
      [data-scessaai-app-theme="Dark"] body [class~="border-neutral-100"],
      [data-scessaai-app-theme="Dark"] body [class~="border-white"] {
        border-color: #3f3f46 !important;
      }
      [data-scessaai-app-theme="Dark"] body input:not([type="range"]),
      [data-scessaai-app-theme="Dark"] body textarea,
      [data-scessaai-app-theme="Dark"] body select {
        background-color: #18181b !important;
        border-color: #3f3f46 !important;
        color: #f4f4f5 !important;
      }
      [data-scessaai-app-theme="Dark"] body input::placeholder,
      [data-scessaai-app-theme="Dark"] body textarea::placeholder {
        color: #71717a !important;
      }
      [data-scessaai-app-theme="Dark"] body [class*="hover:bg-neutral-50"]:hover,
      [data-scessaai-app-theme="Dark"] body [class*="hover:bg-neutral-100"]:hover,
      [data-scessaai-app-theme="Dark"] body [class*="hover:bg-black"]:hover {
        background-color: #27272a !important;
      }

      /*
       * App-wide icon treatment for BOTH themes.
       * Icons stay bare by default. A rounded trigger-like bubble appears
       * only while hovering or keyboard-focusing the icon button.
       */
      [data-scessaai-app-theme="Light"] body button:has(> img[src^="/icons/"]):not(:has(> span)),
      [data-scessaai-app-theme="Light"] body button:has(> svg):not(:has(> span)) {
        background: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
        color: #27272a !important;
        opacity: 1 !important;
      }
      [data-scessaai-app-theme="Light"] body button:has(> img[src^="/icons/"]):not(:has(> span)) > img[src^="/icons/"],
      [data-scessaai-app-theme="Light"] body img[src^="/icons/"] {
        filter: brightness(0) saturate(100%) !important;
      }
      [data-scessaai-app-theme="Light"] body button:has(> img[src^="/icons/"]):not(:has(> span)):hover,
      [data-scessaai-app-theme="Light"] body button:has(> svg):not(:has(> span)):hover,
      [data-scessaai-app-theme="Light"] body button:has(> img[src^="/icons/"]):not(:has(> span)):focus-visible,
      [data-scessaai-app-theme="Light"] body button:has(> svg):not(:has(> span)):focus-visible {
        background: #ffffff !important;
        border-color: #e7e7e7 !important;
        box-shadow: 0 2px 5px rgba(0, 0, 0, 0.045) !important;
        color: #18181b !important;
        opacity: 1 !important;
      }

      [data-scessaai-app-theme="Dark"] body button:has(> img[src^="/icons/"]):not(:has(> span)),
      [data-scessaai-app-theme="Dark"] body button:has(> svg):not(:has(> span)) {
        background: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
        color: #f4f4f5 !important;
        opacity: 1 !important;
      }
      [data-scessaai-app-theme="Dark"] body img[src^="/icons/"] {
        filter: brightness(0) invert(1) !important;
      }
      [data-scessaai-app-theme="Dark"] body button:has(> img[src^="/icons/"]):not(:has(> span)):hover,
      [data-scessaai-app-theme="Dark"] body button:has(> svg):not(:has(> span)):hover,
      [data-scessaai-app-theme="Dark"] body button:has(> img[src^="/icons/"]):not(:has(> span)):focus-visible,
      [data-scessaai-app-theme="Dark"] body button:has(> svg):not(:has(> span)):focus-visible {
        background: #202023 !important;
        border-color: #3f3f46 !important;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22) !important;
        color: #ffffff !important;
        opacity: 1 !important;
      }

      /* Composer icon actions follow the same hover-only bubble behaviour. */
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"],
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"],
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"],
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"],
      [data-scessaai-app-theme="Dark"] body button[aria-label="Send message"],
      [data-scessaai-app-theme="Dark"] body button[aria-label="Pause generation"] {
        background: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
        opacity: 1 !important;
      }
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"],
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"],
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"] {
        color: #27272a !important;
      }
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"],
      [data-scessaai-app-theme="Dark"] body button[aria-label="Send message"],
      [data-scessaai-app-theme="Dark"] body button[aria-label="Pause generation"] {
        color: #f4f4f5 !important;
      }
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"]:hover,
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"]:hover,
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"]:hover,
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"]:focus-visible,
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"]:focus-visible,
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"]:focus-visible {
        background: #ffffff !important;
        border-color: #e7e7e7 !important;
        box-shadow: 0 2px 5px rgba(0, 0, 0, 0.045) !important;
        color: #18181b !important;
        opacity: 1 !important;
      }
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"]:hover,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Send message"]:hover,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Pause generation"]:hover,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"]:focus-visible,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Send message"]:focus-visible,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Pause generation"]:focus-visible {
        background: #202023 !important;
        border-color: #3f3f46 !important;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22) !important;
        color: #ffffff !important;
        opacity: 1 !important;
      }

      .user-message-bubble,
      [data-message-role="user"],
      [data-role="user-message"],
      [class*="user-message-bubble"] {
        background-color: var(--thinkclerk-accent) !important;
        color: white !important;
      }
      .user-message-bubble *,
      [data-message-role="user"] *,
      [data-role="user-message"] * {
        color: white !important;
      }
      .composer-send-button,
      [data-testid="composer-send"],
      [data-testid="send-button"],
      button[aria-label="Send message"],
      button[aria-label="Send"],
      button[title="Send message"] {
        background-color: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
      }
      .composer-send-button svg,
      [data-testid="composer-send"] svg,
      [data-testid="send-button"] svg {
        color: currentColor !important;
        stroke: currentColor !important;
      }
    `;

    return () => {
      // The Settings theme is scoped to its dialog; app-wide accent and
      // typography preferences remain available after the dialog closes.
    };
  }, [mounted, theme, accent, font.family, font.style]);

  const selectedPage = useMemo(() => {
    for (const group of GROUPS) {
      if ((group.items as readonly string[]).includes(selectedItem)) {
        return selectedItem;
      }
    }
    return "Personalisation";
  }, [selectedItem]);

  if (!open) return null;

  function saveSettings() {
    const nextValues: SettingsValues = { ...values, fontFamily: fontDraft };
    setValues(nextValues);

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextValues));
      window.localStorage.setItem(
        PARENTAL_CONTROLS_STORAGE_KEY,
        JSON.stringify(normalizeParentalControls(nextValues.parentalControls)),
      );
      setNotice("Settings saved on this device. Cloud sync is currently disconnected.");
    } catch {
      setNotice("Settings are active for this session, but this browser could not save them.");
    }
  }

  function resetSettings() {
    const defaults = { ...DEFAULT_VALUES };
    setValues(defaults);
    setFontDraft("System UI");

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(defaults));
      window.localStorage.setItem(PARENTAL_CONTROLS_STORAGE_KEY, JSON.stringify(DEFAULT_PARENTAL_CONTROLS));
      setParentLinkStatus({ status: "none", email: null });
      setParentEmail("");
      setNotice("Settings restored to their default values on this device. Cloud sync is disconnected.");
    } catch {
      setNotice("Default settings are active for this session, but could not be saved locally.");
    }
  }

  function showUnavailable(message: string) {
    setNotice(message);
  }

  function renderPersonalisation() {
    const preferences = [
      { id: "tone", label: "Tone", description: "The overall communication style." },
      { id: "warmth", label: "Warmth", description: "How warm and personable replies should feel." },
      { id: "enthusiasm", label: "Enthusiasm", description: "The energy level of responses." },
      { id: "emoji", label: "Emoji", description: "How often replies use emojis." },
      { id: "visuals", label: "Visuals", description: "How often visual formatting is used." },
      { id: "headers", label: "Headers", description: "Whether headings are used when helpful." },
      { id: "listStyle", label: "Lists", description: "Whether responses use lists when useful." },
    ];

    return (
      <>
        <p className="mb-2 px-3 text-[11px] font-semibold tracking-[0.12em] text-neutral-400">BEHAVIOUR</p>
        {preferences.map((item) => {
          const currentValue = String(values[item.id] ?? "Default");
          const isTone = item.id === "tone";
          const options: FloatingOption[] = isTone
            ? [
                { label: "Default", description: "Preset style and tone" },
                { label: "Professional", description: "Polished and precise" },
                { label: "Friendly", description: "Warm and chatty" },
                { label: "Candid", description: "Direct and encouraging" },
                { label: "Quirky", description: "Playful and imaginative" },
                { label: "Efficient", description: "Concise and plain" },
                { label: "Cynical", description: "Critical and sarcastic" },
              ]
            : ["Default", "Less", "More"].map((label) => ({ label }));

          return (
            <SettingRow key={item.id} label={item.label} description={item.description}>
              <PillSelect
                label={item.label}
                value={currentValue}
                isOpen={floatingOptionMenu?.id === item.id}
                onOpen={(event) => openFloatingOptionMenu(event, {
                  id: item.id,
                  ariaLabel: `${item.label} options`,
                  value: currentValue,
                  options,
                  onSelect: (next) => setValue(item.id, next),
                  panelWidth: 245,
                  panelMaxHeight: isTone ? 390 : 230,
                })}
              />
            </SettingRow>
          );
        })}

        <SettingRow label="Custom instructions" description="Tell ScessaAI how you prefer responses to be written.">
          <button
            type="button"
            onClick={(event) => {
              setInstructionDraft(String(values.customInstructions ?? ""));
              openFloatingSheet(setInstructionsOpen, event, 360, 360);
            }}
            className="rounded-full border border-neutral-200 px-4 py-2.5 text-[13px] font-medium transition hover:bg-neutral-50"
          >
            Edit
          </button>
        </SettingRow>

        <SettingRow label="Advanced" description="Configure search, history, and response preferences.">
          <button
            type="button"
            onClick={() => setActiveSubPage("advanced")}
            className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100"
            aria-label="Open advanced settings"
          >
            <Icon name="chevron" size={17} />
          </button>
        </SettingRow>
      </>
    );
  }

  function renderAdvanced() {
    const options = [
      { id: "fastAnswers", label: "Fast answers", description: "Prefer quicker, more concise responses." },
      { id: "referenceHistory", label: "Reference history", description: "Use available conversation history when supported." },
      { id: "webSearch", label: "Web search", description: "Allow web search where it is available." },
      { id: "suggestedPrompts", label: "Suggested prompts", description: "Show ideas to help get started." },
      { id: "scessaaiVoice", label: "ScessaAI Voice", description: "Enable voice options in the interface." },
      { id: "librarySearch", label: "Library search", description: "Search supported items in your library." },
      { id: "connectorSearch", label: "Connector search", description: "Search connected services when supported." },
    ];

    return (
      <>
        <button
          type="button"
          onClick={() => setActiveSubPage("main")}
          className="mb-4 flex items-center gap-2 rounded-full px-3 py-2 text-[13px] text-neutral-500 transition hover:bg-neutral-100"
        >
          <Icon name="back" size={16} /> Back
        </button>
        {options.map((item) => (
          <SettingRow key={item.id} label={item.label} description={item.description}>
            <Toggle
              label={item.label}
              checked={Boolean(values[item.id])}
              onChange={(next) => setValue(item.id, next)}
              accent={accent}
            />
          </SettingRow>
        ))}
      </>
    );
  }

  function openMemoryManager() {
    closeFloatingSheets();
    memoryLoadRequestRef.current += 1;
    setMemoryDraft(String(readLocalSettings().memorySummary ?? ""));
    setMemoryLoadError("Memory is currently stored only on this device. Account sync is disconnected.");
    setMemorySaveError("");
    setMemoryLoading(false);
    setMemoryOpen(true);
  }

  function closeMemoryManager() {
    memoryLoadRequestRef.current += 1;
    setMemoryOpen(false);
    setMemoryLoading(false);
    setMemorySaving(false);
  }

  function saveMemorySummary() {
    if (memorySaving || memoryLoading) return;

    setMemorySaving(true);
    setMemorySaveError("");
    const nextValues = { ...values, memorySummary: memoryDraft };
    setValues(nextValues);

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextValues));
      setMemorySaving(false);
      setMemoryOpen(false);
      setNotice("Memory summary saved on this device. Account sync is disconnected.");
    } catch {
      setMemorySaving(false);
      setMemorySaveError("The summary could not be saved in this browser. Check available storage and try again.");
    }
  }

  function renderMemory() {
    return (
      <>
        <SettingRow
          label="Memory"
          description="Allow ScessaAI to use saved memories when personalising your responses."
        >
          <Toggle
            label="Enable memory"
            checked={Boolean(values.memoryEnabled)}
            onChange={(next) => setValue("memoryEnabled", next)}
            accent={accent}
          />
        </SettingRow>

        <SettingRow
          label="ScessaAI Memory"
          description="Review and manage the memory summary available on this device."
        >
          <button
            type="button"
            onClick={() => {
              void openMemoryManager();
            }}
            className="rounded-full border border-neutral-200 px-4 py-2.5 text-[13px] font-medium transition hover:bg-neutral-50"
          >
            Manage
          </button>
        </SettingRow>
      </>
    );
  }

  function renderVoice() {
    return (
      <>
        <SettingRow label="ScessaAI Voice" description="Enable voice-related interface options.">
          <Toggle label="ScessaAI Voice" checked={Boolean(values.voiceEnabled)} onChange={(next) => setValue("voiceEnabled", next)} accent={accent} />
        </SettingRow>
        <SettingRow label="Voice model" description="Choose a voice profile for supported voice features.">
          <PillSelect
            label="Voice model"
            value={String(values.voiceModel)}
            isOpen={floatingOptionMenu?.id === "voice-model"}
            onOpen={(event) => openFloatingOptionMenu(event, {
              id: "voice-model", ariaLabel: "Voice model options", value: String(values.voiceModel),
              options: ["Alina", "Privy", "Peter", "Maya", "Doey", "James"].map((label) => ({ label })),
              onSelect: (next) => setValue("voiceModel", next), panelWidth: 245, panelMaxHeight: 300,
            })}
          />
        </SettingRow>
        <SettingRow label="Preferred language" description="Choose the spoken-response language.">
          <PillSelect
            label="Voice language"
            value={String(values.voiceLanguage)}
            isOpen={floatingOptionMenu?.id === "voice-language"}
            onOpen={(event) => openFloatingOptionMenu(event, {
              id: "voice-language", ariaLabel: "Voice language options", value: String(values.voiceLanguage),
              options: ["Auto-detect", ...LANGUAGE_OPTIONS].map((label) => ({ label })),
              onSelect: (next) => setValue("voiceLanguage", next), panelWidth: 245, panelMaxHeight: 390,
            })}
          />
        </SettingRow>
        <SettingRow label="Speaking speed" description="Choose the speed of supported voice responses.">
          <div className="flex w-full max-w-[250px] items-center gap-3">
            <input
              aria-label="Voice speed"
              type="range"
              min={0.75}
              max={1.5}
              step={0.05}
              value={Number(values.voiceSpeed ?? 1)}
              onChange={(event) => setValue("voiceSpeed", Number(event.target.value))}
              className="tc-range min-w-0 flex-1"
            />
            <output className="w-[55px] text-right text-[12px] tabular-nums">{Number(values.voiceSpeed ?? 1).toFixed(2)}×</output>
          </div>
        </SettingRow>
        <SettingRow label="Automatically play responses" description="Automatically play supported spoken replies.">
          <Toggle label="Automatically play responses" checked={Boolean(values.voiceAutoPlay)} onChange={(next) => setValue("voiceAutoPlay", next)} accent={accent} />
        </SettingRow>
      </>
    );
  }

  function renderAppearance() {
    return (
      <SettingRow label="Appearance" description="Apply light or dark theme to the app interface.">
        <PillSelect
          label="Appearance"
          value={themeValue}
          isOpen={floatingOptionMenu?.id === "appearance"}
          onOpen={(event) => openFloatingOptionMenu(event, {
            id: "appearance", ariaLabel: "Appearance options", value: themeValue,
            options: ["System default", "Light", "Dark"].map((label) => ({ label })),
            onSelect: (next) => setValue("appearanceTheme", next), panelWidth: 245, panelMaxHeight: 220,
          })}
        />
      </SettingRow>
    );
  }

  function renderAccent() {
    return (
      <div className="px-1 py-1">
        <div className="mb-4">
          <h3 className="text-[15px] font-semibold">Accent color</h3>
          <p className="mt-1 text-[12px] leading-5 text-neutral-500">Choose the main interface colour. The app, supported user message bubbles, and send button use this colour.</p>
        </div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {ACCENTS.map((option) => {
            const selected = accent.toLowerCase() === option.value.toLowerCase();
            return (
              <button
                type="button"
                key={option.value}
                aria-pressed={selected}
                onClick={() => setValue("accentColor", option.value)}
                className="flex flex-col items-center gap-2 rounded-[18px] p-3 transition hover:bg-neutral-50"
              >
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: option.value,
                    boxShadow: selected ? `0 0 0 3px white, 0 0 0 5px ${option.value}` : undefined,
                    color: "white",
                  }}
                >
                  {selected && <Icon name="check" size={16} />}
                </span>
                <span className="text-[12px]">{option.label}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 px-3 py-2">
          <label htmlFor="custom-accent-color" className="text-[13px]">Custom colour</label>
          <input
            id="custom-accent-color"
            aria-label="Custom accent color"
            type="color"
            value={accent}
            onChange={(event) => setValue("accentColor", event.target.value)}
            className="h-10 w-10 cursor-pointer appearance-none overflow-hidden rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0"
          />
        </div>
      </div>
    );
  }

  function renderFonts() {
    const previewFont = FONTS.find((item) => item.label === fontDraft) ?? FONTS[0];
    const appliedFont = FONTS.find((item) => item.label === fontName) ?? FONTS[0];

    return (
      <>
        <SettingRow
          label="Font style"
          description="Choose a font for ScessaAI. Preview it here before saving your settings."
        >
          <PillSelect
            label="Font style"
            value={previewFont.label}
            className="w-full max-w-[240px]"
            isOpen={floatingOptionMenu?.id === "font-style"}
            onOpen={(event) => openFloatingOptionMenu(event, {
              id: "font-style", ariaLabel: "Font style options", value: previewFont.label,
              options: FONTS.map((item) => ({ label: item.label })),
              onSelect: (next) => setFontDraft(next), panelWidth: 245, panelMaxHeight: 430,
            })}
          />
        </SettingRow>

        <div className="px-3 pt-3" data-thinkclerk-font-preview="true" style={{
          ["--scessaai-preview-font-family" as string]: previewFont.family,
          ["--scessaai-preview-font-style" as string]: previewFont.style,
        }}>
          <p className="text-[23px] leading-relaxed">ThinkClerk helps you think, learn, and create.</p>
          <p className="mt-2 text-[13px] leading-6 text-neutral-500">The quick brown fox jumps over the lazy dog. 0123456789</p>
          <p className="mt-2 text-[13px] leading-6">Aa Bb Cc Dd Ee · 1234567890</p>
        </div>
        <p className="px-3 pt-3 text-[11px] leading-5 text-neutral-400">
          Preview: {previewFont.label}. {fontDraft === fontName ? "This is the font currently applied across ThinkClerk." : `Your current app font is ${appliedFont.label}. Press Save at the top of Settings to apply ${previewFont.label} across ScessaAI.`}
        </p>
      </>
    );
  }

  function renderUsage() {
    const usage = usageSnapshot;
    const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
    const moneyFormat = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    });
    const formatMoney = (amount: number | null | undefined) =>
      amount === null || amount === undefined || !Number.isFinite(amount)
        ? "—"
        : moneyFormat.format(amount);
    const daily = usage?.daily ?? [];
    const maxDailyTokens = Math.max(1, ...daily.map((item) => item.totalTokens));
    const monthLabel = usage?.month
      ? new Date(`${usage.month}-01T00:00:00Z`).toLocaleDateString(undefined, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })
      : "Current month";
    const hasLimit = usage?.monthlyLimitUsd !== null && usage?.monthlyLimitUsd !== undefined && usage.monthlyLimitUsd > 0;
    const hasCost = usage?.usedUsd !== null && usage?.usedUsd !== undefined;
    const hasRemaining = usage?.remainingUsd !== null && usage?.remainingUsd !== undefined;
    const usagePercent = hasLimit && hasCost
      ? Math.min(100, Math.max(0, (usage!.usedUsd! / usage!.monthlyLimitUsd!) * 100))
      : null;

    return (
      <div className="space-y-5">
        <GeneralSection
          title="Monthly usage"
          description="Usage data is temporarily disconnected. No live account or provider usage is loaded in this Settings version."
        >
          {!user && authReady && !usageError ? (
            <div className="rounded-[18px] border border-neutral-200 p-4 text-[13px] leading-6 text-neutral-500">
              Usage data is disconnected while Settings is being redesigned. No account usage is being requested.
            </div>
          ) : usageLoading ? (
            <div className="space-y-4 rounded-[18px] border border-neutral-200 p-4" aria-label="Loading usage" aria-busy="true">
              <div className="h-4 w-32 animate-pulse rounded bg-neutral-200" />
              <div className="h-7 w-2/3 animate-pulse rounded bg-neutral-200" />
              <div className="h-2 w-full animate-pulse rounded-full bg-neutral-200" />
            </div>
          ) : usageError ? (
            <div className="rounded-[18px] border border-red-200 p-4">
              <p className="text-[13px] leading-5 text-red-600">{usageError}</p>
              <button
                type="button"
                onClick={() => setUsageError("Usage data is disconnected. Reconnect it after the Settings redesign is complete.")}
                className="mt-3 inline-flex items-center gap-2 rounded-full border border-neutral-200 px-4 py-2 text-[12px] font-medium transition hover:bg-neutral-50"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-100 text-neutral-600">
                  <Icon name="refresh" size={13} />
                </span>
                Retry
              </button>
            </div>
          ) : (
            <div className="space-y-4 rounded-[20px] border border-neutral-200 p-4 sm:p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-[12px] text-neutral-500">Monthly limit</p>
                  <p className="mt-1 text-[23px] font-semibold tabular-nums">{formatMoney(usage?.monthlyLimitUsd)}</p>
                </div>
                <div>
                  <p className="text-[12px] text-neutral-500">Used</p>
                  <p className="mt-1 text-[23px] font-semibold tabular-nums">{formatMoney(usage?.usedUsd)}</p>
                  <p className="mt-1 text-[10px] leading-4 text-neutral-400">
                    {usage?.costCoverage === "complete"
                      ? "Complete provider-reported cost"
                      : usage?.costCoverage === "partial"
                        ? "Partial provider-reported cost"
                        : usage?.costCoverage === "unknown"
                          ? "Historical cost coverage unknown"
                          : "No provider cost reported"}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-neutral-500">Remaining</p>
                  <p className="mt-1 text-[23px] font-semibold tabular-nums" style={{ color: accent }}>{formatMoney(usage?.remainingUsd)}</p>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-3 text-[11px] text-neutral-500">
                  <span>Monthly limit usage</span>
                  <span>{usagePercent === null ? "—" : `${usagePercent.toFixed(1)}%`}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700" aria-label="Monthly usage progress">
                  {usagePercent !== null ? (
                    <div className="h-full rounded-full transition-[width]" style={{ width: `${usagePercent}%`, backgroundColor: accent }} />
                  ) : (
                    <div className="h-full w-full rounded-full border border-dashed border-neutral-400 bg-transparent" />
                  )}
                </div>
                <p className="mt-2 text-[10px] leading-5 text-neutral-400">
                  {hasLimit && hasCost
                    ? "Based on provider-reported cost and the configured monthly limit."
                    : "Monthly limit and usage values will appear here when verified account and provider data are available."}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3">
                <div>
                  <p className="text-[12px] font-medium">{numberFormat.format(usage?.requestCount ?? 0)} successful requests</p>
                  <p className="mt-1 text-[10px] text-neutral-400">{numberFormat.format(usage?.totalTokens ?? 0)} total tokens recorded</p>
                </div>
                <button
                  type="button"
                  onClick={() => setUsageError("Usage data is disconnected. Reconnect it after the Settings redesign is complete.")}
                  className="inline-flex items-center gap-2 rounded-full border border-neutral-200 px-3 py-2 text-[11px] font-medium transition hover:bg-neutral-500/5"
                >
                  <Icon name="refresh" size={13} /> Refresh usage
                </button>
              </div>
            </div>
          )}
        </GeneralSection>

        <GeneralSection title="Daily usage" description="Daily token consumption will appear here after the usage connection is restored. No live usage data is loaded in this version.">
          {usageLoading ? (
            <div className="h-[180px] animate-pulse rounded-[18px] bg-neutral-100 dark:bg-neutral-800" />
          ) : daily.length > 0 && daily.some((item) => item.totalTokens > 0) ? (
            <div className="rounded-[18px] bg-neutral-50 p-3 dark:bg-neutral-800/60">
              <div className="mb-3 flex items-center justify-between text-[11px] text-neutral-500">
                <span>Total tokens per day</span>
                <span>{monthLabel}</span>
              </div>
              <div className="flex h-[180px] items-end gap-1.5 overflow-x-auto pb-1">
                {daily.map((item) => {
                  const value = item.totalTokens;
                  const height = value > 0 ? Math.max(5, value / maxDailyTokens * 100) : 2;
                  return (
                    <div key={item.date} className="flex h-full min-w-[22px] flex-1 flex-col items-center justify-end gap-2" title={`${item.date}: ${numberFormat.format(value)} tokens`}>
                      <div className="flex w-full flex-1 items-end justify-center">
                        <div className="w-full max-w-[22px] rounded-t-md" style={{ height: `${height}%`, backgroundColor: accent, opacity: value > 0 ? 0.86 : 0.18 }} />
                      </div>
                      <span className="text-[9px] text-neutral-500">{item.date.slice(-2)}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[10px] text-neutral-400">Day of month · input and output tokens combined</p>
            </div>
          ) : (
            <div className="rounded-[18px] border border-dashed border-neutral-300 px-4 py-8 text-center">
              <p className="text-[12px] font-medium text-neutral-500">No daily usage recorded yet</p>
              <p className="mt-1 text-[10px] text-neutral-400">Your chart will populate automatically after successful AI requests are recorded.</p>
            </div>
          )}
        </GeneralSection>

        <GeneralSection title="Add credit limit" description="A monthly credit limit is added only after the payment provider confirms a successful payment on the server.">
          <div className="flex flex-col gap-3 rounded-[18px] border border-neutral-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[13px] font-medium">Payment method</p>
              <p className="mt-1 text-[11px] leading-5 text-neutral-500">Payment setup is not connected yet. A parent or guardian must manage billing and payment-method setup.</p>
            </div>
            <button
              type="button"
              onClick={() => setNotice("Add Credit Limit is not available yet. A parent or guardian must configure an approved payment provider. ThinkClerk will update the limit only after the backend verifies a successful payment; no payment or credit has been added.")}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-neutral-200 py-1.5 pl-2 pr-4 text-[12px] font-semibold transition hover:bg-neutral-500/5"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100 text-neutral-700">
                <span className="text-[18px] font-normal leading-none">+</span>
              </span>
              Add credit limit
            </button>
          </div>
          <p className="mt-2 px-1 text-[10px] leading-5 text-neutral-400">No card details are collected or stored by this Settings screen. The limit remains unchanged until a verified payment webhook confirms settlement.</p>
        </GeneralSection>
      </div>
    );
  }

  function renderParental() {
    const guardianLinked = parentLinkStatus.status === "linked";
    const invitationPending = parentLinkStatus.status === "pending";

    const inviteParent = () => {
      const email = parentEmail.trim().toLowerCase();
      if (!email || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
        setNotice("Enter a valid parent or guardian email address.");
        return;
      }
      setNotice("Parent invitations are temporarily disconnected. Your email has not been sent or stored.");
    };

    const statusDescription = guardianLinked
      ? `Linked with ${parentLinkStatus.email ?? "your parent or guardian"}.`
      : invitationPending
        ? `Invitation sent to ${parentLinkStatus.email ?? "your parent or guardian"}. Waiting for them to verify and accept.`
        : "Invite a parent or legal guardian to link their ScessaAI account.";

    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-[15px] font-semibold">Parent or guardian</h3>
          <p className="mt-1 text-[12px] leading-5 text-neutral-500">
            Link a parent or legal guardian account. Linking accounts does not give them access to your conversations, chat history, or real-time activity.
          </p>
        </div>

        <SettingRow
          label={guardianLinked ? "Parent linked" : invitationPending ? "Invitation pending" : "Add Parent"}
          description={statusDescription}
        >
          <button
            type="button"
            disabled={guardianLinked}
            onClick={(event) => {
              setParentEmail(String(parentLinkStatus.email ?? parentEmail ?? ""));
              openFloatingSheet(setParentOpen, event, 360, 250);
            }}
            className="rounded-full px-4 py-2.5 text-[12px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: accent }}
          >
            {guardianLinked ? "Linked" : invitationPending ? "Resend invitation" : "Add Parent"}
          </button>
        </SettingRow>

        {parentOpen && createPortal((
          <div className="fixed inset-0 z-[970] bg-transparent" onMouseDown={() => setParentOpen(false)}>
            <section
              ref={setFloatingPanelRef}
              role="dialog"
              aria-modal="false"
              aria-labelledby="parent-dialog-title"
              data-settings-theme={theme}
              style={{ position: "fixed", top: floatingPosition.top, left: floatingPosition.left, visibility: floatingPositioned ? "visible" : "hidden" }}
              className="h-fit max-h-[min(620px,calc(100dvh-40px))] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-[20px] border border-neutral-200 bg-white p-4 text-neutral-900 shadow-[0_18px_55px_rgba(0,0,0,0.18)]"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 id="parent-dialog-title" className="text-[16px] font-semibold">Add a parent or guardian</h3>
                <button type="button" aria-label="Close" onClick={() => setParentOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-neutral-100">
                  <Icon name="close" size={16} />
                </button>
              </div>
              <p className="mt-2 text-[12px] leading-5 text-neutral-500">
                Parent invitation setup is paused. Entering an email will not send an invitation while Settings is disconnected.
              </p>
              <label htmlFor="parent-email" className="mt-4 block text-[13px] font-medium">Parent or guardian email</label>
              <input
                id="parent-email"
                type="email"
                autoComplete="email"
                value={parentEmail}
                onChange={(event) => setParentEmail(event.target.value)}
                placeholder="parent@example.com"
                className="tc-control mt-2 h-11 w-full rounded-full border border-neutral-200 px-4 text-[14px] outline-none focus:ring-2"
                style={{ ["--tw-ring-color" as string]: accent }}
              />
              <button
                type="button"
                onClick={() => void inviteParent()}
                className="mt-4 w-full rounded-full py-3 text-[13px] font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: accent }}
              >
                Send invitation
              </button>
              <p className="mt-3 text-[11px] leading-4 text-neutral-400">
                You can link to only one parent or guardian at a time. Linking does not share your chats or chat history.
              </p>
            </section>
          </div>
        ), document.body)}
      </div>
    );
  }

  function renderAgeVerification() {
    const startVerification = () => {
      setAgeOpen(false);
      setNotice("Age verification is disconnected in this Settings version. No verification request was started.");
    };

    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-[15px] font-semibold">Verification status</h3>
          <p className="mt-1 text-[12px] leading-5 text-neutral-500">The status is controlled by the verification provider.</p>
        </div>
        <SettingRow
          label="Age verification"
          description={ageVerified ? "Your age has been verified." : "Complete verification to confirm your age."}
        >
          <div className="flex items-center justify-end gap-2">
            <span className={`rounded-full px-3 py-2 text-[11px] font-semibold ${ageVerified ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}>
              {ageVerified ? "Verified" : "Not verified"}
            </span>
            <button
              type="button"
              disabled={ageVerified}
              onClick={(event) => openFloatingSheet(setAgeOpen, event, 360, 230)}
              className="rounded-full px-4 py-2.5 text-[12px] font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: accent }}
            >
              {ageVerified ? "Verified" : "Verify"}
            </button>
          </div>
        </SettingRow>
        {ageOpen && createPortal((
          <div className="fixed inset-0 z-[970] bg-transparent" onMouseDown={() => setAgeOpen(false)}>
            <section ref={setFloatingPanelRef} role="dialog" aria-modal="false" aria-labelledby="age-dialog-title" data-settings-theme={theme} style={{ position: "fixed", top: floatingPosition.top, left: floatingPosition.left, visibility: floatingPositioned ? "visible" : "hidden" }} className="h-fit max-h-[min(620px,calc(100dvh-40px))] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-[20px] border border-neutral-200 bg-white p-4 text-neutral-900 shadow-[0_18px_55px_rgba(0,0,0,0.18)]" onMouseDown={(event) => event.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h3 id="age-dialog-title" className="text-[16px] font-semibold">Age verification</h3>
                <button type="button" aria-label="Close" onClick={() => setAgeOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-neutral-100"><Icon name="close" size={16} /></button>
              </div>
              <p className="mt-3 text-[13px] leading-6 text-neutral-500">Continue to the approved verification service. ThinkClerk must receive a confirmed result before the status changes.</p>
              <button type="button" disabled={ageVerified} onClick={startVerification} className="mt-4 w-full rounded-full py-3 text-[13px] font-semibold text-white disabled:opacity-60" style={{ backgroundColor: accent }}>
                Continue verification
              </button>
            </section>
          </div>
        ), document.body)}
      </div>
    );
  }

  function renderLanguage() {
    return (
      <>
        <SettingRow label="Interface language" description="Choose the preferred language for the app interface.">
          <PillSelect
            label="Interface language"
            value={String(values.interfaceLanguage ?? "English")}
            isOpen={floatingOptionMenu?.id === "interface-language"}
            onOpen={(event) => openFloatingOptionMenu(event, {
              id: "interface-language", ariaLabel: "Interface language options", value: String(values.interfaceLanguage ?? "English"),
              options: LANGUAGE_OPTIONS.map((label) => ({ label })),
              onSelect: (next) => setValue("interfaceLanguage", next), panelWidth: 245, panelMaxHeight: 390,
            })}
          />
        </SettingRow>
        <SettingRow label="Preferred response language" description="Choose a preferred language for assistant replies.">
          <PillSelect
            label="Response language"
            value={String(values.responseLanguage ?? "Auto-detect")}
            isOpen={floatingOptionMenu?.id === "response-language"}
            onOpen={(event) => openFloatingOptionMenu(event, {
              id: "response-language", ariaLabel: "Response language options", value: String(values.responseLanguage ?? "Auto-detect"),
              options: ["Auto-detect", ...LANGUAGE_OPTIONS].map((label) => ({ label })),
              onSelect: (next) => setValue("responseLanguage", next), panelWidth: 245, panelMaxHeight: 390,
            })}
          />
        </SettingRow>
        <p className="px-4 text-[11px] leading-5 text-neutral-400">These preferences are saved on this device only while Settings is disconnected. Response language applies to future AI replies; translating the app interface requires localisation files.</p>
      </>
    );
  }

  function renderNotifications() {
    const options = [
      { id: "pushNotifications", label: "Push notifications", description: "Receive supported push notifications." },
      { id: "emailNotifications", label: "Email notifications", description: "Receive optional email notifications." },
      { id: "productUpdates", label: "Product updates", description: "Receive updates about new product features." },
      { id: "securityAlerts", label: "Security alerts", description: "Security alert preference; delivery requires a notification service." },
      { id: "breakReminders", label: "Break reminders", description: "Choose whether to use break reminder prompts." },
    ];
    return (
      <>
        {options.map((item) => (
          <SettingRow key={item.id} label={item.label} description={item.description}>
            <Toggle label={item.label} checked={Boolean(values[item.id])} onChange={(next) => setValue(item.id, next)} accent={accent} />
          </SettingRow>
        ))}
      </>
    );
  }

  function renderWellbeing() {
    const reminders = Array.isArray(values.reminders) ? values.reminders as Reminder[] : [];
    const addReminder = () => {
      if (!reminderDraft.trim() || !reminderDateDraft || !reminderTimeDraft) {
        setNotice("Enter the reminder, date, and time.");
        return;
      }
      const next: Reminder = {
        id: `${Date.now()}-${reminders.length}`,
        text: reminderDraft.trim(),
        date: reminderDateDraft,
        time: reminderTimeDraft,
      };
      setValue("reminders", [...reminders, next]);
      setReminderDraft("");
      setNotice("Reminder added locally. Settings sync is disconnected, and reminder delivery still needs a notification scheduler.");
    };

    return (
      <>
        <GeneralSection title="Content preferences" description="Choose how ThinkClerk handles potentially sensitive content.">
          <SettingRow
            label="Reduce sensitive content"
            description="Reduce potentially sensitive material in responses and content suggestions. This preference is saved with your settings."
          >
            <Toggle
              label="Reduce sensitive content"
              checked={Boolean(values.reduceSensitiveContent)}
              onChange={(next) => setValue("reduceSensitiveContent", next)}
              accent={accent}
            />
          </SettingRow>
        </GeneralSection>

        <GeneralSection title="Set reminder" description="Save a personal reminder with a date and time.">
          <input
            aria-label="Reminder"
            value={reminderDraft}
            onChange={(event) => setReminderDraft(event.target.value)}
            placeholder="What should you be reminded about?"
            className="tc-control h-11 w-full rounded-full border border-neutral-200 px-4 text-[13px] outline-none focus:ring-2"
            style={{ ["--tw-ring-color" as string]: accent }}
          />
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-[12px] text-neutral-500">
              Date
              <input type="date" value={reminderDateDraft} onChange={(event) => setReminderDateDraft(event.target.value)} className="tc-control mt-1 h-11 w-full rounded-full border border-neutral-200 px-3 text-[13px]" />
            </label>
            <label className="text-[12px] text-neutral-500">
              Time
              <input type="time" value={reminderTimeDraft} onChange={(event) => setReminderTimeDraft(event.target.value)} className="tc-control mt-1 h-11 w-full rounded-full border border-neutral-200 px-3 text-[13px]" />
            </label>
          </div>
          <button type="button" onClick={addReminder} className="mt-4 rounded-full px-5 py-2.5 text-[13px] font-semibold text-white" style={{ backgroundColor: accent }}>Add reminder</button>
        </GeneralSection>

        <GeneralSection title="Your reminders">
          {reminders.length === 0 ? (
            <p className="text-[13px] text-neutral-400">No reminders saved yet.</p>
          ) : reminders.map((reminder) => (
            <div key={reminder.id} className="flex items-center justify-between gap-3 rounded-[16px] px-3 py-3 hover:bg-neutral-50">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">{reminder.text}</p>
                <p className="mt-1 text-[11px] text-neutral-500">{reminder.date} · {reminder.time}</p>
              </div>
              <button type="button" onClick={() => setValue("reminders", reminders.filter((entry) => entry.id !== reminder.id))} className="rounded-full px-3 py-2 text-[12px] text-neutral-500 hover:bg-neutral-100">Remove</button>
            </div>
          ))}
        </GeneralSection>
      </>
    );
  }

  function renderStorage() {
    const megabyte = 1024 * 1024;
    const isReady = storageEstimateStatus === "ready" && storageEstimate !== null;
    const usedBytes = isReady ? storageEstimate.usageBytes : 0;
    const quotaBytes = isReady ? storageEstimate.quotaBytes : 0;
    const usedMB = Math.round(usedBytes / megabyte);
    const totalMB = Math.round(quotaBytes / megabyte);
    const usagePercent = isReady && quotaBytes > 0
      ? Math.min(100, Math.max(0, (usedBytes / quotaBytes) * 100))
      : 0;
    const storageSummary = isReady
      ? `${usedMB.toLocaleString()} MB of ${totalMB.toLocaleString()} MB used`
      : storageEstimateStatus === "loading" || storageEstimateStatus === "idle"
        ? "Checking storage usage…"
        : "Storage estimate unavailable in this browser";

    return (
      <div className="space-y-8 px-4 pb-5">
        <section aria-label="Storage usage" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] font-semibold tabular-nums">{storageSummary}</p>
            {isReady ? (
              <span className="text-[11px] font-medium tabular-nums text-neutral-500">{Math.round(usagePercent)}%</span>
            ) : null}
          </div>
          <div
            className="relative h-[9px] w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
            role="progressbar"
            aria-label="Browser storage used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={isReady ? Math.round(usagePercent) : 0}
            aria-valuetext={isReady ? `${Math.round(usagePercent)}% of available browser storage used` : storageSummary}
          >
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-neutral-900 transition-[width] duration-500 ease-out dark:bg-neutral-100"
              style={{ width: isReady ? `${usagePercent}%` : "0%" }}
            />
          </div>
        </section>

        <section>
          <div className="mb-3">
            <h3 className="text-[15px] font-semibold">Manage storage</h3>
            <p className="mt-1 text-[12px] leading-5 text-neutral-500">Manage your storage to free up space</p>
          </div>
          <div className="overflow-hidden rounded-[18px] border border-neutral-200 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => showUnavailable("File storage details will be available when ThinkClerk's upload storage is connected.")}
              className="flex min-h-[62px] w-full items-center justify-between gap-4 border-b border-neutral-200 px-4 py-3 text-left transition-colors hover:bg-neutral-500/5 dark:border-neutral-800"
            >
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold">Files</span>
                <span className="mt-0.5 block text-[11px] tabular-nums text-neutral-500">0 MB · 0 files</span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
            <button
              type="button"
              onClick={() => showUnavailable("Image storage details will be available when ThinkClerk's upload storage is connected.")}
              className="flex min-h-[62px] w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-neutral-500/5"
            >
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold">Images</span>
                <span className="mt-0.5 block text-[11px] tabular-nums text-neutral-500">0 MB · 0 images</span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
          </div>
          {!isReady && storageEstimateStatus !== "loading" && storageEstimateStatus !== "idle" ? (
            <p className="mt-2 text-[11px] leading-5 text-neutral-400">
              This browser does not provide a readable storage estimate. No usage value is being guessed.
            </p>
          ) : null}
        </section>
      </div>
    );
  }

  function renderSecurity() {
    const securityRow = (
      label: string,
      description: string,
      action?: string,
      onClick?: () => void,
      recommended = false,
    ) => (
      <SettingRow key={label} label={label} description={description}>
        <button
          type="button"
          onClick={onClick ?? (() => showUnavailable(`${label} requires a connected authentication service.`))}
          className="flex min-h-[40px] items-center justify-end gap-2 rounded-full px-3 py-2 text-[12px] font-medium text-neutral-600 transition hover:bg-neutral-500/10"
        >
          {recommended ? <span className="h-2 w-2 rounded-full bg-amber-400" aria-label="Recommended" /> : null}
          {action ?? "Manage"}
          <Icon name="chevron" size={15} />
        </button>
      </SettingRow>
    );

    const toggleRow = (label: string, description: string, id: string) => (
      <SettingRow key={id} label={label} description={description}>
        <Toggle label={label} checked={Boolean(values[id])} onChange={(next) => setValue(id, next)} accent={accent} />
      </SettingRow>
    );

    return (
      <div className="space-y-5 px-3 pb-5">
        <GeneralSection title="Security recommendations">
          <div className="space-y-1">
            {securityRow("Add a passkey", "Log in faster and more securely.", "Recommended", undefined, true)}
            {securityRow("Review where you’re logged in", "Log out of any devices you don’t recognize.", "Review", undefined, true)}
          </div>
        </GeneralSection>

        <GeneralSection title="How you log in">
          <div className="space-y-1">
            {securityRow("Passkeys and security keys", "Use a phishing-resistant alternative to passwords", "Add")}
            {securityRow("Password", "Manage the password you use to log in", "Change")}
            {securityRow("Account PIN", "Control how you access your locked chats.", "Manage")}
          </div>
        </GeneralSection>

        <GeneralSection title="Multi-factor authentication (MFA)">
          <div className="space-y-1">
            {toggleRow("Authenticator app", "Use one-time codes from an authenticator app", "securityAuthenticatorApp")}
            {toggleRow("Text message", "Get 6-digit verification codes by SMS or WhatsApp based on your country code", "securityTextMessage")}
          </div>
        </GeneralSection>

        <GeneralSection title="Sessions">
          <div className="space-y-1">
            {securityRow("Active sessions", "View all devices that have accessed your account. You can review active sessions, remove trusted devices, or use Log out all to end all sessions.", "5")}
            {securityRow("Security history", "Review login activity and changes to your security settings.", "Review")}
          </div>
        </GeneralSection>

        <GeneralSection title="Login connections">
          <div className="space-y-1">
            {securityRow("Sign in with ThinkClerk", "Review other apps and sites you’ve signed in to with ThinkClerk, and manage what they can access", "1")}
          </div>
        </GeneralSection>

        <GeneralSection title="Advanced security">
          <div className="space-y-1">
            {securityRow("Advanced account security", "Use stronger sign-in protections and additional safeguards to help prevent unauthorized access to your account", "Enroll")}
            {toggleRow("Lockdown mode", "Helps protect sensitive data from prompt-injection attacks by limiting features that can connect to the web or external services.", "securityLockdownMode")}
          </div>
        </GeneralSection>

        <GeneralSection title="App security">
          <div className="space-y-1">
            {toggleRow("Enforce CSP for custom apps", "When enabled, custom apps without a declared CSP get the same restricted default CSP they would in production instead of unrestricted network access.", "securityEnforceCsp")}
            {toggleRow("Enable device code sign-in for Codex, Excel, PowerPoint, and Word", "Use device codes to sign in to Codex in remote or headless environments, or to ChatGPT in Excel, PowerPoint, and Word through your browser. Exercise caution, as device codes can be phished. Never share a device code.", "securityDeviceCodeSignIn")}
          </div>
        </GeneralSection>
        <p className="px-3 text-[11px] leading-5 text-neutral-400">Security controls that require an identity provider or connected service are shown as interface previews until those integrations are available.</p>
      </div>
    );
  }
  function renderDataControls() {
    const actionRows = [
      { label: "Information shared with apps", id: "sharedApps", kind: "chevron" },
      { label: "Archived chats", id: "archivedChats", kind: "chevron" },
      { label: "Archive all chats", id: "archiveAll", action: "Archive all", kind: "button" },
      { label: "Delete all chats", id: "deleteAll", action: "Delete all", kind: "danger" },
      { label: "Export data", id: "exportData", action: "Export", kind: "button" },
      { label: "Ads controls", id: "adsControls", kind: "chevron" },
      { label: "Cookie preferences", id: "cookiePreferences", action: "Manage", kind: "button" },
      { label: "Marketing privacy", id: "marketingPrivacy", kind: "chevron" },
    ];

    const openDataItem = (id: string, event: React.MouseEvent<HTMLButtonElement>) => {
      openFloatingSheet((next) => setDataDialog(next ? id : null), event, 380, 420);
    };

    return (
      <div className="space-y-1 px-3 pb-5">
        <SettingRow label="Shared links" description="Manage links you have shared from ThinkClerk.">
          <button type="button" onClick={(event) => openDataItem("sharedLinks", event)} className="rounded-full px-4 py-2.5 text-[12px] font-medium transition hover:bg-neutral-500/10">Manage</button>
        </SettingRow>
        <SettingRow label="Improve the model for everyone" description="Control whether your chats are used for model training.">
          <Toggle label="Improve the model for everyone" checked={Boolean(values.improveModels)} onChange={(next) => setValue("improveModels", next)} accent="#16a34a" />
        </SettingRow>
        {actionRows.map((item) => (
          <SettingRow key={item.id} label={item.label}>
            <button
              type="button"
              aria-label={`${item.kind === "chevron" ? "Open" : item.action} ${item.label}`}
              onClick={(event) => {
                if (item.id === "adsControls") {
                  setDataDialog(null);
                  setSelectedItem("Ads controls");
                  setNotice("");
                  return;
                }
                openDataItem(item.id, event);
              }}
              className={item.kind === "danger"
                ? "rounded-full bg-red-500/10 px-4 py-2.5 text-[12px] font-medium text-red-500 transition hover:bg-red-500/15"
                : item.kind === "chevron"
                  ? "flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-500/10"
                  : "rounded-full px-4 py-2.5 text-[12px] font-medium transition hover:bg-neutral-500/10"}
            >
              {item.kind === "chevron" ? <Icon name="chevron" size={16} /> : item.action}
            </button>
          </SettingRow>
        ))}
        <p className="px-3 pt-2 text-[11px] leading-5 text-neutral-400">
          Data actions that need account access will be enabled when their secure services are connected.
        </p>
      </div>
    );
  }

  function renderAdsControls() {
    return (
      <div className="space-y-1 px-3 pb-5">
        <div className="mb-3 px-3">
          <h3 className="text-[15px] font-semibold">Advertising preferences</h3>
          <p className="mt-1 text-[12px] leading-5 text-neutral-500">Manage optional advertising preferences for your ThinkClerk account.</p>
        </div>
        <SettingRow label="Personalised ads" description="Choose whether advertising may be personalised when an advertising service is connected.">
          <Toggle label="Personalised ads" checked={Boolean(values.personalisedAds)} onChange={(next) => setValue("personalisedAds", next)} accent={accent} />
        </SettingRow>
        <SettingRow label="Ad measurement" description="Choose whether optional advertising performance measurement is allowed.">
          <Toggle label="Ad measurement" checked={Boolean(values.adsMeasurement)} onChange={(next) => setValue("adsMeasurement", next)} accent={accent} />
        </SettingRow>
        <p className="px-3 pt-2 text-[11px] leading-5 text-neutral-400">
          These choices are saved on this device only. Account sync and advertising-service integration are disconnected.
        </p>
      </div>
    );
  }

  const openCommunityPage = (section: CommunityPageSection) => {
    if (!onOpenCommunityPage) {
      showUnavailable("Community page navigation is not connected yet. Pass the onOpenCommunityPage handler to SettingsSheet.");
      return;
    }
    onClose();
    onOpenCommunityPage(section);
  };

  function renderAbout() {
    const aboutActionClass = "tc-setting-row flex min-h-[58px] w-full items-center justify-between gap-4 rounded-[18px] px-3 py-3 text-left transition-colors hover:bg-neutral-500/5";

    const communityLinks: Array<{
      section: CommunityPageSection;
      title: string;
      description: string;
    }> = [
      { section: "about", title: "About ThinkClerk", description: "Learn about ThinkClerk and Trigonometry AI." },
      { section: "terms", title: "Terms & Conditions", description: "Read the terms for using ThinkClerk." },
      { section: "privacy", title: "Privacy Policy", description: "Understand how ThinkClerk handles information." },
      { section: "help", title: "Help", description: "Find answers and get help with ThinkClerk." },
    ];

    return (
      <GeneralSection title="About" description="Information, policies, and support for ThinkClerk.">
        {communityLinks.map((item) => (
          <button
            key={item.section}
            type="button"
            onClick={() => openCommunityPage(item.section)}
            className={aboutActionClass}
          >
            <span>
              <span className="block text-[13px] font-medium">{item.title}</span>
              <span className="mt-1 block text-[11px] text-neutral-500">{item.description}</span>
            </span>
            <Icon name="chevron" size={16} />
          </button>
        ))}
      </GeneralSection>
    );
  }

  function renderReport() {
    return (
      <GeneralSection title="Report a bug" description="Describe the issue and what you expected to happen.">
        <button
          type="button"
          onClick={(event) => openFloatingSheet(setReportOpen, event, 380, 560)}
          className="rounded-full px-5 py-3 text-[13px] font-semibold text-white transition hover:opacity-90"
          style={{ backgroundColor: accent }}
        >
          Prepare report
        </button>
        <p className="mt-3 text-[11px] leading-5 text-neutral-400">
          Report submission is paused unless the parent app provides an active report handler.
        </p>
      </GeneralSection>
    );
  }

  function startAccountFieldEdit(field: "accountName" | "username") {
    const currentValue = field === "accountName"
      ? String(values.accountName ?? user?.displayName ?? "")
      : String(values[field] ?? "");
    setAccountFieldDraft(currentValue);
    setEditingAccountField(field);
  }

  function saveAccountField() {
    if (!editingAccountField) return;

    const nextValue = accountFieldDraft.trim();
    if (!nextValue) {
      setNotice("This field cannot be empty.");
      return;
    }

    if (editingAccountField === "username" && /\\s/.test(nextValue)) {
      setNotice("Username cannot contain spaces.");
      return;
    }

    const nextValues = { ...values, [editingAccountField]: nextValue };
    setValues(nextValues);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextValues));
      setNotice("Account detail saved on this device only. Account sync is disconnected.");
    } catch {
      setNotice("Account detail changed for this session, but could not be saved locally.");
    }

    setEditingAccountField(null);
    setAccountFieldDraft("");
  }

  function handleProfilePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice("Choose an image file for your profile photo.");
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setNotice("Choose a profile image smaller than 6 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => setNotice("The selected profile image could not be read.");
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => setNotice("The selected profile image could not be opened.");
      image.onload = () => {
        const canvas = document.createElement("canvas");
        const maxSize = 256;
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          setNotice("Your browser could not prepare the profile image.");
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        setValue("profilePhotoData", canvas.toDataURL("image/webp", 0.8));
        setNotice("Profile photo selected. Press Save to apply it to your account.");
      };
      image.src = String(reader.result ?? "");
    };
    reader.readAsDataURL(file);
  }

  function renderAccount() {
    const accountName = String(values.accountName ?? user?.displayName ?? "");
    const username = String(values.username ?? "");
    const inviteCode = String(values.inviteCode ?? "");
    const profilePhoto = String(values.profilePhotoData ?? user?.photoURL ?? "");
    const profileShape = String(values.profileShape ?? "circle");
    const selectedShape = PROFILE_SHAPES.find((shape) => shape.id === profileShape) ?? PROFILE_SHAPES[0];
    const displayName = accountName || user?.displayName || "Your name";

    const accountRows: Array<{
      key: "accountName" | "username" | "email" | "inviteCode";
      label: string;
      value: string;
      editable: boolean;
    }> = [
      { key: "accountName", label: "Your name", value: accountName || user?.displayName || "Add your name", editable: true },
      { key: "username", label: "Username", value: username || "Add username", editable: true },
      { key: "email", label: "Email", value: user?.email ?? "Not signed in", editable: false },
      { key: "inviteCode", label: "Invite code", value: inviteCode || "Not set", editable: false },
    ];

    return (
      <div className="w-full min-w-0 px-1 pb-5 pt-2">
        <div className="mb-7 flex w-full flex-col items-center text-center">
          <div className="relative h-[120px] w-[120px] shrink-0">
            <div
              className={`absolute inset-0 overflow-hidden ${theme === "Dark" ? "bg-neutral-800" : "bg-neutral-100"}`}
              style={{
                clipPath: selectedShape.clipPath,
                WebkitClipPath: selectedShape.clipPath,
                isolation: "isolate",
              }}
            >
              {profilePhoto ? (
                <img
                  src={profilePhoto}
                  alt="Account profile"
                  draggable={false}
                  className="absolute inset-0 block h-full w-full object-cover object-center"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-neutral-500">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="8" r="3.5" />
                    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                  </svg>
                </div>
              )}
            </div>
            <button
              ref={profileEditButtonRef}
              type="button"
              aria-label="Edit profile icon"
              title="Edit profile icon"
              onClick={() => { closeFloatingSheets(); setProfileEditorOpen(true); }}
              className={`absolute bottom-0 right-0 z-10 flex h-9 w-9 items-center justify-center rounded-full border shadow-sm opacity-100 transition hover:scale-105 ${theme === "Dark" ? "border-neutral-600 bg-neutral-800 text-neutral-100 hover:bg-neutral-700" : "border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50"}`}
              style={{ opacity: 1 }}
            >
              <Icon name="pencil" size={16} />
            </button>
            <input
              ref={profilePhotoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleProfilePhotoChange}
            />
          </div>
          <h3 className="mt-3 max-w-full break-words text-[17px] font-semibold tracking-tight">{displayName}</h3>
        </div>

        <div className="space-y-1">
          {accountRows.map((row) => {
            const isPlaceholder = row.value.startsWith("Add ") || row.value === "Not set";
            return (
              <div
                key={row.key}
                className="tc-setting-row flex min-h-[66px] items-center justify-between gap-5 rounded-[20px] px-4 py-3 transition-colors hover:bg-neutral-500/5"
              >
                <span className="min-w-0 flex-1 text-[14px] font-medium leading-5">{row.label}</span>
                <div className="flex w-[min(48%,250px)] shrink-0 items-center justify-end gap-2">
                  <span className={`min-w-0 break-words text-right text-[13px] ${isPlaceholder ? "text-neutral-400" : ""}`}>{row.value}</span>
                  {row.editable && (
                    <button
                      type="button"
                      aria-label={`Edit ${row.label.toLowerCase()}`}
                      title={`Edit ${row.label.toLowerCase()}`}
                      onClick={() => startAccountFieldEdit(row.key as "accountName" | "username")}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-600 opacity-100 transition hover:bg-neutral-500/10 hover:text-current ${theme === "Dark" ? "text-neutral-300" : "text-neutral-600"}`}
                      style={{ opacity: 1 }}
                    >
                      <Icon name="pencil" size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          <div className="tc-setting-row flex min-h-[66px] items-center justify-between gap-5 rounded-[20px] px-4 py-3 transition-colors hover:bg-neutral-500/5">
            <span className="min-w-0 flex-1 text-[14px] font-medium leading-5 text-red-500">Delete your account</span>
            <div className="flex w-[min(48%,250px)] shrink-0 items-center justify-end">
              <button
                type="button"
                onClick={() => setNotice("Account deletion will be available after the secure account-deletion flow is connected.")}
                className="rounded-full bg-red-500/10 px-4 py-2.5 text-[12px] font-medium text-red-500 transition hover:bg-red-500/15"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  function renderSelectedContent() {
    if (selectedItem === "Personalisation") return activeSubPage === "advanced" ? renderAdvanced() : renderPersonalisation();
    if (selectedItem === "Memory") return renderMemory();
    if (selectedItem === "Voice") return renderVoice();
    if (selectedItem === "Appearance") return renderAppearance();
    if (selectedItem === "Accent color") return renderAccent();
    if (selectedItem === "Fonts") return renderFonts();
    if (selectedItem === "Usage and analytics") return renderUsage();
    if (selectedItem === "Parental controls") return renderParental();
    if (selectedItem === "Account") return renderAccount();
    if (selectedItem === "Age verification") return renderAgeVerification();
    if (selectedItem === "Language") return renderLanguage();
    if (selectedItem === "Notifications") return renderNotifications();
    if (selectedItem === "Safety and wellbeing") return renderWellbeing();
    if (selectedItem === "Storage") return renderStorage();
    if (selectedItem === "Security") return renderSecurity();
    if (selectedItem === "Data controls") return renderDataControls();
    if (selectedItem === "Ads controls") return renderAdsControls();
    if (selectedItem === "Report bug") return renderReport();
    if (selectedItem === "About") return renderAbout();
    return null;
  }

  async function submitReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const title = reportTitle.trim();
    const description = reportDescription.trim();

    if (!title || !description) {
      setReportError("Enter an issue title and description.");
      return;
    }

    setReportError("Bug-report submission is disconnected. Your report has not been sent.");
  }

  const customStyle: CSSProperties = {
    fontFamily: font.family,
    fontStyle: font.style as CSSProperties["fontStyle"],
    ["--settings-accent" as string]: accent,
  };

  const dataDialogTitles: Record<string, string> = {
    sharedLinks: "Shared links",
    sharedApps: "Information shared with apps",
    archivedChats: "Archived chats",
    archiveAll: "Archive all chats",
    deleteAll: "Delete all chats",
    exportData: "Export data",
    adsControls: "Ads controls",
    cookiePreferences: "Cookie preferences",
    marketingPrivacy: "Marketing privacy",
  };

  const dataDialogDescription: Record<string, string> = {
    sharedLinks: "Shared-link management needs a connected shared-links API.",
    sharedApps: "Connected app permissions will appear here after the integration is available.",
    adsControls: "Review and manage your ThinkClerk advertising preferences.",
    archivedChats: "Archived conversations need to be loaded from the chat-history API.",
    archiveAll: "No chats will be archived until a chat-history endpoint is connected.",
    deleteAll: "No chats will be deleted from this local preview. A real delete action must use a connected backend and explicit confirmation.",
    exportData: "A secure backend export endpoint is required before account data can be downloaded.",
    cookiePreferences: "These optional cookie preferences are saved on this device only. Cookie enforcement still needs to be applied by the app.",
    marketingPrivacy: "These marketing choices are saved on this device only. Email delivery requires a configured messaging provider.",
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center overflow-hidden bg-black/40 p-3 backdrop-blur-md sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <style>{`
        .tc-range {
          appearance: none;
          width: 100%;
          height: 4px;
          margin: 12px 0;
          border-radius: 999px;
          background: #d4d4d8;
          cursor: pointer;
          outline: none;
        }
        .tc-range::-webkit-slider-runnable-track {
          height: 4px;
          border-radius: 999px;
          background: #d4d4d8;
        }
        .tc-range::-webkit-slider-thumb {
          appearance: none;
          width: 15px;
          height: 15px;
          margin-top: -5.5px;
          border: 1px solid #fff;
          border-radius: 50%;
          background: #52525b;
          box-shadow: 0 1px 3px rgba(0,0,0,.22);
        }
        .tc-range::-moz-range-track {
          height: 4px;
          border-radius: 999px;
          background: #d4d4d8;
        }
        .tc-range::-moz-range-thumb {
          width: 13px;
          height: 13px;
          border: 1px solid #fff;
          border-radius: 50%;
          background: #52525b;
          box-shadow: 0 1px 3px rgba(0,0,0,.22);
        }
        [data-settings-theme="Dark"] .tc-setting-row:hover { background: #27272a; }
        [data-settings-theme="Dark"] .tc-control {
          background: #18181b !important;
          color: #f4f4f5 !important;
          border-color: #3f3f46 !important;
        }
        [data-settings-theme="Dark"] .tc-range,
        [data-settings-theme="Dark"] .tc-range::-webkit-slider-runnable-track,
        [data-settings-theme="Dark"] .tc-range::-moz-range-track { background: #52525b; }
        [data-settings-theme="Dark"] .tc-control option {
          background: #18181b;
          color: #f4f4f5;
        }
      `}</style>

      <section
        ref={(node) => { settingsDialogRef.current = node; }}
        role="dialog"
        aria-modal="true"
        aria-label="ThinkClerk Settings"
        data-settings-theme={theme}
        style={customStyle}
        className={`flex h-[min(820px,calc(100dvh-24px))] w-full max-w-[1020px] overflow-hidden rounded-[28px] border shadow-[0_36px_120px_rgba(0,0,0,0.3)] sm:h-[min(820px,calc(100dvh-32px))] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-white bg-white text-neutral-900"}`}
      >
        <aside className={`settings-sidebar flex w-[220px] shrink-0 flex-col overflow-hidden border-r max-sm:w-[60px] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900" : "border-neutral-200 bg-[#fafafa]"}`}>
          <div className="flex shrink-0 items-center gap-3 px-4 pb-5 pt-6 max-sm:justify-center max-sm:px-2">
            <img src="/clerk-logo.svg" width={36} height={36} alt="ThinkClerk logo" className="h-9 w-9 shrink-0 object-contain" />
            <div className="min-w-0 max-sm:hidden">
              <p className="truncate text-[15px] font-semibold">ThinkClerk</p>
              <p className="mt-0.5 text-[12px] text-neutral-500">Settings</p>
            </div>
          </div>

          <nav aria-label="Settings navigation" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-3">
            {GROUPS.map((group) => (
              <div key={group.title} className="mb-5">
                <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.12em] text-neutral-400 max-sm:hidden">{group.title}</p>
                <div className="flex flex-col gap-1">
                  {group.items.map((label) => {
                    const selected = selectedItem === label;
                    return (
                      <button
                        key={label}
                        type="button"
                        title={label}
                        aria-current={selected ? "page" : undefined}
                        onClick={() => {
                          setSelectedItem(label);
                          setActiveSubPage("main");
                          setNotice("");
                        }}
                        className={`flex min-h-[40px] w-full items-center gap-3 rounded-full px-3 text-left text-[13px] transition hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 max-sm:justify-center max-sm:px-0 ${selected ? "font-semibold" : "text-neutral-500 hover:text-neutral-900"}`}
                        style={{
                          backgroundColor: selected ? (theme === "Dark" ? "#303036" : "#ffffff") : "transparent",
                          color: selected ? accent : undefined,
                          ["--tw-ring-color" as string]: accent,
                        }}
                      >
                        <Icon name={label} size={18} />
                        <span className="truncate max-sm:hidden">{label}</span>
                        {selected && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full max-sm:hidden" style={{ backgroundColor: accent }} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className={`shrink-0 border-t p-3 ${theme === "Dark" ? "border-neutral-700" : "border-neutral-200"}`}>
            <button
              type="button"
              title="Log out"
              onClick={() => {
                if (onLogout) onLogout();
                else showUnavailable("Connect the onLogout handler to enable sign-out.");
              }}
              className="flex min-h-[40px] w-full items-center gap-3 rounded-full px-3 text-left text-[13px] text-red-600 transition hover:bg-red-50 max-sm:justify-center max-sm:px-0"
            >
              <Icon name="Log out" size={17} />
              <span className="max-sm:hidden">Log out</span>
            </button>
          </div>
        </aside>

        <div className={`settings-content flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${theme === "Dark" ? "bg-neutral-900" : "bg-white"}`}>
          <header className="flex min-h-[76px] shrink-0 items-center justify-between gap-3 border-b border-neutral-200/70 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              {activeSubPage === "advanced" && (
                <button type="button" aria-label="Back to personalisation" onClick={() => setActiveSubPage("main")} className="flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-neutral-100">
                  <Icon name="back" size={18} />
                </button>
              )}
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ color: accent, backgroundColor: `${accent}15` }}>
                <Icon name={selectedItem} size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-[16px] font-semibold tracking-tight">{activeSubPage === "advanced" ? "Advanced" : selectedPage}</h2>
                {activeSubPage === "advanced" ? (
                  <p className="mt-1 line-clamp-2 text-[12px] leading-4 text-neutral-500">Advanced response and discovery preferences.</p>
                ) : pageDescription[selectedPage] ? (
                  <p className="mt-1 line-clamp-2 text-[12px] leading-4 text-neutral-500">{pageDescription[selectedPage]}</p>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={saveSettings}
                className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-semibold text-white transition hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                style={{ backgroundColor: accent }}
              >
                <Icon name="check" size={15} />
                Save
              </button>
              <button type="button" aria-label="Close settings" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100">
                <Icon name="close" size={18} />
              </button>
            </div>
          </header>

          <main className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
            <div
              className={
                selectedItem === "Fonts" || selectedItem === "Usage and analytics"
                  ? "h-full border-0 bg-transparent p-0"
                  : `rounded-[24px] border p-3 sm:p-4 ${
                      theme === "Dark"
                        ? "border-neutral-700 bg-neutral-900/60"
                        : "border-neutral-200 bg-white"
                    }`
              }
            >
              {settingsLoading ? (
                <SettingsContentSkeleton theme={theme} />
              ) : (
                renderSelectedContent()
              )}
            </div>
          </main>
        </div>
      </section>

      {floatingOptionMenu && createPortal(
        <div
          className="fixed inset-0 z-[985] bg-transparent"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFloatingOptionMenu(null);
          }}
        >
          <div
            ref={setFloatingOptionPanelRef}
            role="listbox"
            aria-label={floatingOptionMenu.ariaLabel}
            data-settings-theme={theme}
            style={{
              position: "fixed",
              top: floatingOptionPosition.top,
              left: floatingOptionPosition.left,
              width: `${floatingOptionMenu.panelWidth ?? 245}px`,
              maxHeight: `min(${floatingOptionMenu.panelMaxHeight ?? 390}px, calc(100dvh - 24px))`,
              visibility: floatingOptionPositioned ? "visible" : "hidden",
            }}
            className={`max-w-[calc(100vw-24px)] overflow-y-auto rounded-[22px] border p-1.5 shadow-[0_18px_45px_rgba(0,0,0,0.20)] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-neutral-200 bg-white text-neutral-900"}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            {floatingOptionMenu.options.map((option) => {
              const selected = floatingOptionMenu.value === option.label;
              return (
                <button
                  key={option.label}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    floatingOptionMenu.onSelect(option.label);
                    setFloatingOptionMenu(null);
                  }}
                  className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-[13px] px-3 py-2.5 text-left transition ${selected ? (theme === "Dark" ? "bg-neutral-800" : "bg-neutral-100") : (theme === "Dark" ? "hover:bg-neutral-800/70" : "hover:bg-neutral-50")}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-medium leading-5">{option.label}</span>
                    {option.description && (
                      <span className="mt-0.5 block text-[10px] leading-4 text-neutral-500">{option.description}</span>
                    )}
                  </span>
                  {selected && <span className="shrink-0" style={{ color: accent }}><Icon name="check" size={14} /></span>}
                </button>
              );
            })}
          </div>
        </div>,
        document.body,
      )}

      {editingAccountField && createPortal(
        <div
          className="fixed inset-0 z-[995] flex items-center justify-center bg-black/10 px-4 py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditingAccountField(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-field-editor-title"
            data-settings-theme={theme}
            className={`w-[min(380px,calc(100vw-32px))] max-h-[calc(100dvh-48px)] overflow-y-auto rounded-[22px] border p-5 shadow-[0_22px_65px_rgba(0,0,0,0.22)] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-neutral-200 bg-white text-neutral-900"}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 id="account-field-editor-title" className="text-[15px] font-semibold">
                  Edit {editingAccountField === "accountName" ? "your name" : "username"}
                </h3>
                <p className="mt-1 text-[11px] leading-5 text-neutral-500">
                  {editingAccountField === "accountName" ? "Update the name shown on your profile." : "Choose the username people can use to find you."}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close editor"
                onClick={() => setEditingAccountField(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-500/10"
              >
                <Icon name="close" size={16} />
              </button>
            </div>
            <form
              onSubmit={(event) => { event.preventDefault(); void saveAccountField(); }}
              className="space-y-4"
            >
              <div>
                <label htmlFor="account-field-editor-input" className="mb-2 block text-[12px] font-medium">
                  {editingAccountField === "accountName" ? "Your name" : "Username"}
                </label>
                <input
                  id="account-field-editor-input"
                  autoFocus
                  value={accountFieldDraft}
                  onChange={(event) => setAccountFieldDraft(event.target.value)}
                  maxLength={editingAccountField === "username" ? 32 : 80}
                  placeholder={editingAccountField === "accountName" ? "Enter your name" : "Enter a username"}
                  className="tc-control h-11 w-full rounded-[14px] border border-neutral-200 bg-transparent px-3.5 text-[13px] outline-none focus:ring-2"
                  style={{ ["--tw-ring-color" as string]: accent }}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingAccountField(null)}
                  className="rounded-full px-4 py-2.5 text-[12px] font-medium text-neutral-500 transition hover:bg-neutral-500/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-full px-5 py-2.5 text-[12px] font-semibold text-white transition hover:opacity-90"
                  style={{ backgroundColor: accent }}
                >
                  Save
                </button>
              </div>
            </form>
          </section>
        </div>,
        document.body,
      )}

      {profileEditorOpen && createPortal(
        <div className="fixed inset-0 z-[990] flex items-center justify-center bg-black/10 px-4 py-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileEditorOpen(false); }}>
          <section
            ref={setFloatingPanelRef}
            role="dialog"
            aria-label="Edit profile icon"
            data-settings-theme={theme}
            style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)", maxHeight: "calc(100dvh - 32px)" }}
            className={`w-[min(300px,calc(100vw-24px))] overflow-y-auto rounded-[20px] border p-2 shadow-[0_18px_55px_rgba(0,0,0,0.20)] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-neutral-200 bg-white text-neutral-900"}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={openProfileShapePicker}
              className="flex min-h-[58px] w-full items-center gap-3 rounded-[15px] px-3 text-left transition hover:bg-neutral-500/10"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-neutral-500/10"><Icon name="appearance" size={18} /></span>
              <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">Profile icon shape</span><span className="mt-0.5 block text-[11px] text-neutral-500">Choose a shape for your profile icon.</span></span>
              <Icon name="chevron" size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                setProfileEditorOpen(false);
                profilePhotoInputRef.current?.click();
              }}
              className="flex min-h-[58px] w-full items-center gap-3 rounded-[15px] px-3 text-left transition hover:bg-neutral-500/10"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-neutral-500/10"><Icon name="upload" size={18} /></span>
              <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">Upload icon</span><span className="mt-0.5 block text-[11px] text-neutral-500">Upload an image for your profile.</span></span>
              <Icon name="chevron" size={15} />
            </button>
          </section>
        </div>,
        document.body,
      )}

      {profileShapeOpen && createPortal(
        <div className="fixed inset-0 z-[990] flex items-center justify-center bg-black/10 px-4 py-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileShapeOpen(false); }}>
          <section
            ref={setFloatingPanelRef}
            role="dialog"
            aria-label="Choose profile icon shape"
            data-settings-theme={theme}
            style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)", maxHeight: "calc(100dvh - 32px)" }}
            className={`w-[min(330px,calc(100vw-24px))] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-[20px] border p-4 shadow-[0_18px_55px_rgba(0,0,0,0.20)] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-neutral-200 bg-white text-neutral-900"}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div><h3 className="text-[14px] font-semibold">Profile icon shape</h3><p className="mt-1 text-[11px] text-neutral-500">Choose the shape you want to use.</p></div>
              <button type="button" aria-label="Close shape picker" onClick={() => setProfileShapeOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-500/10"><Icon name="close" size={16} /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {PROFILE_SHAPES.map((shape) => {
                const selected = String(values.profileShape ?? "circle") === shape.id;
                return (
                  <button
                    key={shape.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setValue("profileShape", shape.id);
                      setProfileShapeOpen(false);
                      setNotice("Profile icon shape updated. Press Save to apply it.");
                    }}
                    className={`flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-[14px] border px-2 py-2 transition ${selected ? "border-current bg-neutral-500/10" : theme === "Dark" ? "border-neutral-700 hover:bg-neutral-800" : "border-neutral-200 hover:bg-neutral-50"}`}
                    style={selected ? { borderColor: accent } : undefined}
                  >
                    <span
                      className="flex h-10 w-10 aspect-square shrink-0 items-center justify-center overflow-hidden bg-neutral-500/15 text-neutral-600 dark:text-neutral-200"
                      style={{ clipPath: shape.clipPath, WebkitClipPath: shape.clipPath }}
                    >
                      <svg className="h-[22px] w-[22px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.2" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
                    </span>
                    <span className="text-center text-[10px] font-medium leading-4">{shape.label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>,
        document.body,
      )}

      {reportOpen && createPortal(
        <div className="fixed inset-0 z-[950] bg-transparent" onMouseDown={() => { if (!reportBusy) setReportOpen(false); }}>
          <section ref={setFloatingPanelRef} role="dialog" aria-labelledby="bug-report-title" data-settings-theme={theme} style={{ position: "fixed", top: floatingPosition.top, left: floatingPosition.left, visibility: floatingPositioned ? "visible" : "hidden" }} className="flex max-h-[min(620px,calc(100dvh-40px))] w-[min(360px,calc(100vw-24px))] flex-col overflow-hidden rounded-[20px] border border-neutral-200 bg-white text-neutral-900 shadow-[0_18px_55px_rgba(0,0,0,0.18)]" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-neutral-100 px-5 py-5 sm:px-6">
              <div>
                <h3 id="bug-report-title" className="text-[17px] font-semibold">Report a bug</h3>
                <p className="mt-1 text-[12px] text-neutral-500">Describe what happened and what you expected.</p>
              </div>
              <button type="button" aria-label="Close report form" onClick={() => setReportOpen(false)} disabled={reportBusy} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-neutral-100"><Icon name="close" size={17} /></button>
            </div>
            <form className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6" onSubmit={submitReport}>
              <div>
                <label htmlFor="bug-title" className="mb-2 block text-[13px] font-medium">Issue title</label>
                <input id="bug-title" required maxLength={120} value={reportTitle} onChange={(event) => setReportTitle(event.target.value)} placeholder="Short issue summary" className="tc-control h-11 w-full rounded-[14px] border border-neutral-200 px-3.5 text-[13px] outline-none focus:ring-2" style={{ ["--tw-ring-color" as string]: accent }} />
              </div>
              <div>
                <label htmlFor="bug-type" className="mb-2 block text-[13px] font-medium">Type of issue</label>
                <PillSelect
                  id="bug-type"
                  label="Type of issue"
                  value={reportType}
                  className="w-full"
                  isOpen={floatingOptionMenu?.id === "bug-type"}
                  onOpen={(event) => openFloatingOptionMenu(event, {
                    id: "bug-type", ariaLabel: "Bug report type options", value: reportType,
                    options: ["Bug or malfunction", "UI or design issue", "Sign-in or account issue", "Performance issue", "Security concern", "Incorrect response", "Feature request", "Other"].map((label) => ({ label })),
                    onSelect: setReportType, panelWidth: 320, panelMaxHeight: 340,
                  })}
                />
              </div>
              <div>
                <label htmlFor="bug-description" className="mb-2 block text-[13px] font-medium">Description</label>
                <textarea id="bug-description" required maxLength={6000} rows={5} value={reportDescription} onChange={(event) => setReportDescription(event.target.value)} placeholder="Steps to reproduce the issue…" className="tc-control w-full resize-y rounded-[14px] border border-neutral-200 px-3.5 py-3 text-[13px] leading-5 outline-none focus:ring-2" style={{ ["--tw-ring-color" as string]: accent }} />
              </div>
              {reportError && <p role="alert" className="rounded-[12px] bg-red-50 px-3 py-2 text-[12px] text-red-700">{reportError}</p>}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-[270px] text-[11px] leading-4 text-neutral-400">Avoid including passwords or other sensitive information.</p>
                <button type="submit" disabled={reportBusy} className="rounded-full px-5 py-3 text-[13px] font-semibold text-white disabled:opacity-60" style={{ backgroundColor: accent }}>
                  {reportBusy ? "Sending…" : "Send"}
                </button>
              </div>
            </form>
          </section>
        </div>,
        document.body,
      )}

      {memoryOpen && createPortal(
        <div
          className="fixed inset-0 z-[970] grid place-items-center overflow-y-auto bg-black/35 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !memorySaving) closeMemoryManager();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="thinkclerk-memory-title"
            data-settings-theme={theme}
            className={`flex aspect-square w-[min(620px,calc(100vw-32px),calc(100dvh-32px))] max-h-[calc(100dvh-32px)] flex-col overflow-hidden rounded-[28px] border shadow-[0_24px_80px_rgba(0,0,0,0.24)] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-neutral-200 bg-white text-neutral-900"}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className={`flex shrink-0 items-start justify-between gap-4 border-b px-6 py-5 sm:px-7 ${theme === "Dark" ? "border-neutral-700" : "border-neutral-100"}`}>
              <div className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-400">
                  <Icon name="memory" size={15} />
                  Personal memory
                </div>
                <h3 id="thinkclerk-memory-title" className="text-[19px] font-semibold tracking-[-0.02em]">Memory summary</h3>
                <p className="mt-1 text-[12px] leading-5 text-neutral-500">
                  Saved memories for {user?.displayName || user?.email || "your ThinkClerk account"}.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close memory summary"
                onClick={closeMemoryManager}
                disabled={memorySaving}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition hover:bg-neutral-100 disabled:opacity-50"
              >
                <Icon name="close" size={17} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 sm:px-7">
              <div className={`mb-5 flex items-center justify-between gap-3 rounded-[18px] border px-4 py-3 ${theme === "Dark" ? "border-neutral-700 bg-neutral-800/60" : "border-neutral-200 bg-neutral-50"}`}>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold">Memory</p>
                  <p className="mt-1 text-[11px] leading-4 text-neutral-500">
                    {values.memoryEnabled ? "ThinkClerk can use saved memories to personalise responses." : "Memory is currently turned off."}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${values.memoryEnabled ? "bg-emerald-50 text-emerald-700" : "bg-neutral-200 text-neutral-600"}`}>
                  {values.memoryEnabled ? "On" : "Off"}
                </span>
              </div>

              {memoryLoading ? (
                <div role="status" aria-live="polite" className="space-y-4 py-5">
                  <div className="flex items-center gap-3 text-[13px] font-medium text-neutral-500">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-800" />
                    Loading your memory summary…
                  </div>
                  <div className="space-y-3" aria-hidden="true">
                    <div className="h-3 w-4/5 animate-pulse rounded-full bg-neutral-200/80" />
                    <div className="h-3 w-full animate-pulse rounded-full bg-neutral-200/80" />
                    <div className="h-3 w-11/12 animate-pulse rounded-full bg-neutral-200/80" />
                    <div className="h-3 w-3/5 animate-pulse rounded-full bg-neutral-200/80" />
                    <div className="mt-6 h-20 animate-pulse rounded-[16px] bg-neutral-100" />
                  </div>
                </div>
              ) : (
                <>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <label htmlFor="thinkclerk-memory-summary" className="text-[13px] font-semibold">What ThinkClerk remembers</label>
                    <span className="text-[11px] text-neutral-400">Private to this account</span>
                  </div>
                  <textarea
                    id="thinkclerk-memory-summary"
                    value={memoryDraft}
                    onChange={(event) => setMemoryDraft(event.target.value)}
                    rows={9}
                    placeholder="No saved memories yet. Add details you want ThinkClerk to remember for future conversations."
                    className="tc-control min-h-[190px] w-full resize-y rounded-[18px] border border-neutral-200 px-4 py-3.5 text-[13px] leading-6 outline-none focus:ring-2"
                    style={{ ["--tw-ring-color" as string]: accent }}
                  />
                  <p className="mt-2 text-[11px] leading-5 text-neutral-400">
                    This summary is loaded from the signed-in account's ThinkClerk settings and can be edited here.
                  </p>
                </>
              )}

              {memoryLoadError && !memoryLoading && (
                <div role="alert" className={`mt-4 rounded-[14px] border px-3.5 py-3 text-[12px] leading-5 ${theme === "Dark" ? "border-amber-900/70 bg-amber-950/30 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                  {memoryLoadError}
                  {user && (
                    <button
                      type="button"
                      onClick={() => void openMemoryManager()}
                      className="ml-2 font-semibold underline underline-offset-2"
                    >
                      Try again
                    </button>
                  )}
                </div>
              )}

              {memorySaveError && (
                <p role="alert" className="mt-4 rounded-[14px] border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12px] leading-5 text-amber-800">
                  {memorySaveError}
                </p>
              )}
            </div>

            <div className={`flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-6 py-4 sm:px-7 ${theme === "Dark" ? "border-neutral-700" : "border-neutral-100"}`}>
              <button
                type="button"
                onClick={() => setMemoryDraft("")}
                disabled={memoryLoading || memorySaving}
                className="rounded-full px-4 py-2.5 text-[12px] text-neutral-500 transition hover:bg-neutral-100 disabled:opacity-50"
              >
                Clear draft
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeMemoryManager}
                  disabled={memorySaving}
                  className="rounded-full px-4 py-2.5 text-[12px] text-neutral-500 transition hover:bg-neutral-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void saveMemorySummary()}
                  disabled={memoryLoading || memorySaving}
                  className="rounded-full px-5 py-2.5 text-[12px] font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{ backgroundColor: accent }}
                >
                  {memorySaving ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
          </section>
        </div>,
        document.body,
      )}

      {dataDialog && createPortal(
        <div className="fixed inset-0 z-[960] bg-transparent" onMouseDown={() => setDataDialog(null)}>
          <section ref={setFloatingPanelRef} role="dialog" aria-labelledby="data-dialog-title" data-settings-theme={theme} style={{ position: "fixed", top: floatingPosition.top, left: floatingPosition.left, visibility: floatingPositioned ? "visible" : "hidden" }} className="h-fit max-h-[min(620px,calc(100dvh-40px))] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-[20px] border border-neutral-200 bg-white p-4 text-neutral-900 shadow-[0_18px_55px_rgba(0,0,0,0.18)]" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h3 id="data-dialog-title" className="text-[16px] font-semibold">{dataDialogTitles[dataDialog] ?? "Data controls"}</h3>
              <button type="button" aria-label="Close data dialog" onClick={() => setDataDialog(null)} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-neutral-100"><Icon name="close" size={16} /></button>
            </div>
            <p className="mt-3 text-[13px] leading-6 text-neutral-500">{dataDialogDescription[dataDialog] ?? "Connect the relevant data service to manage this option."}</p>
            {(dataDialog === "cookiePreferences" || dataDialog === "marketingPrivacy") && (
              <div className="mt-4 space-y-2">
                {dataDialog === "cookiePreferences" ? (
                  <>
                    <SettingRow label="Essential cookies" description="Required for core app operation."><span className="text-[12px] text-neutral-500">Always on</span></SettingRow>
                    <SettingRow label="Analytics cookies"><Toggle label="Analytics cookies" checked={Boolean(values.cookieAnalytics)} onChange={(next) => setValue("cookieAnalytics", next)} accent={accent} /></SettingRow>
                    <SettingRow label="Personalisation cookies"><Toggle label="Personalisation cookies" checked={Boolean(values.cookiePersonalisation)} onChange={(next) => setValue("cookiePersonalisation", next)} accent={accent} /></SettingRow>
                  </>
                ) : (
                  <>
                    <SettingRow label="Product announcements"><Toggle label="Product announcements" checked={Boolean(values.productAnnouncements)} onChange={(next) => setValue("productAnnouncements", next)} accent={accent} /></SettingRow>
                    <SettingRow label="Marketing emails"><Toggle label="Marketing emails" checked={Boolean(values.marketingEmails)} onChange={(next) => setValue("marketingEmails", next)} accent={accent} /></SettingRow>
                  </>
                )}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setDataDialog(null)} className="rounded-full px-4 py-2.5 text-[13px] text-neutral-500 hover:bg-neutral-100">Close</button>
              {(dataDialog === "archiveAll" || dataDialog === "deleteAll" || dataDialog === "exportData") && (
                <button type="button" onClick={() => { setDataDialog(null); setNotice(`${dataDialogTitles[dataDialog]} requires a connected backend. No account data was changed.`); }} className="rounded-full px-4 py-2.5 text-[13px] font-semibold text-white" style={{ backgroundColor: accent }}>
                  Continue
                </button>
              )}
            </div>
          </section>
        </div>,
        document.body,
      )}

      {instructionsOpen && createPortal(
        <div className="fixed inset-0 z-[930] bg-transparent" onMouseDown={() => setInstructionsOpen(false)}>
          <section ref={setFloatingPanelRef} role="dialog" aria-labelledby="instructions-title" data-settings-theme={theme} style={{ position: "fixed", top: floatingPosition.top, left: floatingPosition.left, visibility: floatingPositioned ? "visible" : "hidden" }} className="h-fit max-h-[min(620px,calc(100dvh-40px))] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-[20px] border border-neutral-200 bg-white p-4 text-neutral-900 shadow-[0_18px_55px_rgba(0,0,0,0.18)]" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h3 id="instructions-title" className="text-[16px] font-semibold">Custom instructions</h3>
              <button type="button" aria-label="Close instructions" onClick={() => setInstructionsOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-neutral-100"><Icon name="close" size={16} /></button>
            </div>
            <textarea value={instructionDraft} onChange={(event) => setInstructionDraft(event.target.value)} rows={6} placeholder="Describe how you prefer ThinkClerk to respond…" className="tc-control mt-4 w-full resize-y rounded-[18px] border border-neutral-200 px-4 py-3 text-[13px] leading-5 outline-none focus:ring-2" style={{ ["--tw-ring-color" as string]: accent }} />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setInstructionsOpen(false)} className="rounded-full px-4 py-2.5 text-[13px] text-neutral-500 hover:bg-neutral-100">Cancel</button>
              <button type="button" onClick={() => { setValue("customInstructions", instructionDraft); setInstructionsOpen(false); }} className="rounded-full px-5 py-2.5 text-[13px] font-semibold text-white" style={{ backgroundColor: accent }}>Save</button>
            </div>
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}