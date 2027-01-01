"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { getAuth, getIdToken, onAuthStateChanged, type Auth, type User } from "firebase/auth";
import { getApps, initializeApp } from "firebase/app";
import { auth } from "@/lib/firebase";
import { notify } from "@/components/notification-system";
import ScessaLogoLoader from "@/components/scessaai-logo-loader";
import { AccountSessionsPanel, LoginHistoryPanel } from "@/components/security-session-panels";
import { ensureAccountSession, getAccountSessionReference } from "@/lib/account-sessions";

interface BugReport {
  title: string;
  description: string;
  type: string;
  appVersion: string;
}

type CommunityPageSection = "about" | "terms" | "privacy" | "help";

interface SettingsInterfaceProps {
  /** Initial section is resolved from the current /settings URL. */
  initialSelectedItem?: string;
  onLogout?: () => void | Promise<void>;
  ageVerified?: boolean;
  onOpenCommunityPage?: (section: CommunityPageSection) => void;
  onAccentColorChange?: (color: string) => void;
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

const BACKEND_URL = (
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  (process.env.NODE_ENV === "production"
    ? "https://scessaai-backend.vercel.app"
    : "http://localhost:4000")
).replace(/\/$/, "");

const ACTIVE_AUTH_APP_STORAGE_KEY = "scessa-active-auth-app";
const DEFAULT_AUTH_APP_NAME = "[DEFAULT]";

function getSelectedAuthInstance(): Auth {
  let appName = DEFAULT_AUTH_APP_NAME;
  try {
    const savedName = window.localStorage.getItem(ACTIVE_AUTH_APP_STORAGE_KEY);
    if (
      savedName &&
      (savedName === DEFAULT_AUTH_APP_NAME || savedName.startsWith("scessa-account-"))
    ) {
      appName = savedName;
    }
  } catch {
    // The default Firebase account remains the safe fallback.
  }

  if (appName === DEFAULT_AUTH_APP_NAME) return auth;
  const existing = getApps().find((app) => app.name === appName);
  return getAuth(existing ?? initializeApp(auth.app.options, appName));
}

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

const APP_FONT = {
  label: "Apostrophe Sans",
  family: '"Apostrophe Sans", Arial, sans-serif',
  style: "normal",
} as const;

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
    items: ["Personalisation", "Memory", "Agent"],
  },
  {
    title: "CUSTOMISATION",
    items: ["Appearance", "Accent color", "Fonts"],
  },
  {
    title: "ACCOUNT",
    items: [
      "Billing",
      "Usage & Limits",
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
      "Log out",
    ],
  },
] as const;

const SETTINGS_ROUTE_SLUGS: Record<string, string> = {
  Personalisation: "personalisation",
  Memory: "memory",
  Agent: "agent",
  Appearance: "appearance",
  "Accent color": "accent-color",
  Fonts: "fonts",
  Billing: "billing",
  "Usage & Limits": "usage-and-limits",
  "Parental controls": "parental-controls",
  Account: "account",
  "Age verification": "age-verification",
  Language: "language",
  Notifications: "notifications",
  "Safety and wellbeing": "safety-and-wellbeing",
  Storage: "storage",
  Security: "security",
  "Data controls": "data-controls",
  "Ads controls": "ads-controls",
  "Report bug": "report-bug",
  About: "about",
};

const SETTINGS_LABELS_BY_SLUG = Object.fromEntries(
  Object.entries(SETTINGS_ROUTE_SLUGS).map(([label, slug]) => [slug, label]),
) as Record<string, string>;

function resolveSettingsPath(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  const slug = segments[1] || "personalisation";
  const label = slug === "voice"
    ? "Agent"
    : slug === "usage-and-analytics"
      ? "Usage & Limits"
      : SETTINGS_LABELS_BY_SLUG[slug] || "Personalisation";
  const subPage = label === "Personalisation" && segments[2] === "advanced"
    ? "advanced" as const
    : "main" as const;

  return { label, subPage };
}

const ICONS: Record<string, string> = {
  Personalisation: "/icons/personalisation.svg",
  Memory: "/icons/memory.svg",
  Agent: "/icons/voice.svg",
  Appearance: "/icons/appearance.svg",
  "Accent color": "/icons/accent-color.svg",
  Fonts: "/icons/fonts.svg",
  Billing: "/icons/billing.svg",
  "Usage & Limits": "/icons/usage-analytics.svg",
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
  fontFamily: "Apostrophe Sans",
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
      className="relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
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
    <div className="tc-setting-row settings-option-bubble flex min-h-[66px] items-center justify-between gap-5 rounded-[17px] px-4 py-3 transition-colors">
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
    <section className="mb-5 rounded-none border-0 bg-transparent p-0">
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

export default function SettingsInterface({
  initialSelectedItem = "Personalisation",
  onLogout,
  ageVerified = false,
  onOpenCommunityPage,
  onAccentColorChange,
}: SettingsInterfaceProps) {
  const router = useRouter();
  const onAccentColorChangeRef = useRef(onAccentColorChange);
  onAccentColorChangeRef.current = onAccentColorChange;
  const settingsRootRef = useRef<HTMLDivElement | null>(null);
  const closeSettings = useCallback(() => {
    let openedFromChat = false;
    try {
      openedFromChat = sessionStorage.getItem("scessaai-settings-opened-from-chat") === "1";
      sessionStorage.removeItem("scessaai-settings-opened-from-chat");
    } catch {
      openedFromChat = false;
    }
    if (openedFromChat) {
      try {
        sessionStorage.setItem("scessaai-return-from-settings-at", String(Date.now()));
      } catch {
        // Returning to Chat intentionally skips the workspace logo loader.
      }
    }
    // Do not calculate a number of history entries to skip. Browser Back can
    // move between Settings sections, so that count becomes stale and can make
    // the Settings Back control jump to the wrong route or appear unresponsive.
    router.replace("/chat");
  }, [router]);
  const open = true;
  const [selectedItem, setSelectedItem] = useState(initialSelectedItem);
  const [settingsMobileNavOpen, setSettingsMobileNavOpen] = useState(false);
  const settingsTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [settingsSearch, setSettingsSearch] = useState("");
  const [activeSubPage, setActiveSubPage] = useState<"main" | "advanced">("main");
  const [securityPanel, setSecurityPanel] = useState<"overview" | "sessions" | "history">("overview");
  // Keep the first render identical on the server and client. Saved local
  // preferences are applied by the existing mount effect after hydration.
  const [values, setValues] = useState<SettingsValues>(() => ({
    ...DEFAULT_VALUES,
    fontFamily: "Apostrophe Sans",
  }));
  const setNotice = useCallback((message: string) => {
    const trimmed = message.trim();
    if (!trimmed) return;

    const lower = trimmed.toLowerCase();
    const isError = /failed|could not|unable|invalid|error|not configured|cannot|expired/.test(lower);
    const isWarning = /not connected|not sent|locally|local preview|draft|requires|needs a connected/.test(lower);
    const type = isError ? "error" : isWarning ? "warning" : "success";

    notify({
      type,
      title: isError ? "Something went wrong" : isWarning ? "Action needs attention" : "ScessaAI",
      message: trimmed,
      duration: 5000,
    });
  }, []);
  const [systemDark, setSystemDark] = useState(false);
  const [settingsThemeReady, setSettingsThemeReady] = useState(false);
  const [settingsOpeningLoaderComplete, setSettingsOpeningLoaderComplete] = useState(false);
  const [usageSnapshot, setUsageSnapshot] = useState<UsageSnapshot | null>(null);
  const [usageToday, setUsageToday] = useState(() => new Date());
  const [usageHistoryStart, setUsageHistoryStart] = useState<{ uid: string; date: string } | null>(null);
  const [usageChartYear, setUsageChartYear] = useState(() => new Date().getFullYear());
  const [usageChartMonth, setUsageChartMonth] = useState(() => new Date().getMonth());
  const lastObservedUsageMonthRef = useRef({
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
  });
  const [selectedUsageDate, setSelectedUsageDate] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  });
  const [hoveredUsageDate, setHoveredUsageDate] = useState<string | null>(null);
  const [usageTooltipPosition, setUsageTooltipPosition] = useState<{ top: number; left: number; placement: "above" | "below" }>({ top: 0, left: 0, placement: "above" });
  const [usageLoading, setUsageLoading] = useState(false);
  const [storageEstimate, setStorageEstimate] = useState<{ usageBytes: number; quotaBytes: number } | null>(null);
  const [storageEstimateStatus, setStorageEstimateStatus] = useState<"idle" | "loading" | "ready" | "unsupported" | "error">("idle");
  const [mounted, setMounted] = useState(false);
  const [floatingOptionMenu, setFloatingOptionMenu] = useState<FloatingOptionMenu | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [activeAuth, setActiveAuth] = useState<Auth>(auth);
  const [authAppName, setAuthAppName] = useState<string>(auth.app.name || DEFAULT_AUTH_APP_NAME);
  const [authReady, setAuthReady] = useState(false);
  const [settingsCloudStatus, setSettingsCloudStatus] = useState<"loading" | "saving" | "saved" | "offline">("loading");
  const settingsCloudReadyUidRef = useRef<string | null>(null);
  const settingsSaveTimerRef = useRef<number | null>(null);
  const [editingAccountField, setEditingAccountField] = useState<"accountName" | "username" | null>(null);
  const [accountFieldDraft, setAccountFieldDraft] = useState("");
  const cloudApiFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!user) throw new Error("Sign in to sync your Scessa settings.");

    let sessionReference = getAccountSessionReference(user.uid, authAppName);
    if (!sessionReference) {
      await ensureAccountSession(user, authAppName, BACKEND_URL);
      sessionReference = getAccountSessionReference(user.uid, authAppName);
    }
    if (!sessionReference) {
      throw new Error("This device has no active Scessa session. Sign in again.");
    }

    const token = await getIdToken(user);
    return fetch(`${BACKEND_URL}${path}`, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
        "X-Scessa-Session": sessionReference,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      cache: "no-store",
    });
  }, [user, authAppName]);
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
  const settingsPageFrameRef = useRef<HTMLElement | null>(null);
  const [floatingOptionPosition, setFloatingOptionPosition] = useState({ top: 12, left: 12 });
  const [floatingOptionPositioned, setFloatingOptionPositioned] = useState(false);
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
    window.visualViewport?.addEventListener("resize", updateFloatingPosition);
    window.visualViewport?.addEventListener("scroll", updateFloatingPosition);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateFloatingPosition);
      window.removeEventListener("scroll", updateFloatingPosition, true);
      window.visualViewport?.removeEventListener("resize", updateFloatingPosition);
      window.visualViewport?.removeEventListener("scroll", updateFloatingPosition);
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
      const settingsPageFrame = settingsPageFrameRef.current;
      if (!anchor || !panel || !settingsPageFrame || !anchor.isConnected) return;

      const anchorRect = anchor.getBoundingClientRect();
      const pageRect = settingsPageFrame.getBoundingClientRect();
      const margin = 12;
      const gap = 6;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      // Keep every dropdown inside the Settings page and use one horizontal
      // alignment rule: its left edge follows the trigger's left edge. Only
      // clamp when the viewport/page boundary would otherwise be crossed.
      const pageLeft = Math.max(margin, pageRect.left + margin);
      const pageRight = Math.min(viewportWidth - margin, pageRect.right - margin);
      const availableWidth = Math.max(120, pageRight - pageLeft);
      const configuredWidth = floatingOptionMenu.panelWidth ?? 245;
      const panelWidth = Math.min(configuredWidth, availableWidth);
      panel.style.width = `${Math.floor(panelWidth)}px`;
      panel.style.maxWidth = `${Math.floor(availableWidth)}px`;

      const maxConfiguredHeight = floatingOptionMenu.panelMaxHeight ?? 390;
      const desiredHeight = Math.min(
        Math.max(panel.scrollHeight, panel.getBoundingClientRect().height),
        maxConfiguredHeight,
      );
      const pageTop = Math.max(margin, pageRect.top + margin);
      const pageBottom = Math.min(viewportHeight - margin, pageRect.bottom - margin);
      const availableBelow = Math.max(0, pageBottom - anchorRect.bottom - gap);
      const availableAbove = Math.max(0, anchorRect.top - pageTop - gap);

      // Dropdowns open below their trigger by default. They flip above only
      // when the full menu will not fit below and there is clearly more room
      // above; the menu itself scrolls if neither side has the full height.
      const openAbove = availableBelow < desiredHeight && availableAbove > availableBelow;
      const availableInChosenDirection = openAbove ? availableAbove : availableBelow;
      const pageAvailableHeight = Math.max(80, pageBottom - pageTop);
      const maxPanelHeight = Math.max(
        80,
        Math.min(maxConfiguredHeight, pageAvailableHeight, Math.max(80, availableInChosenDirection)),
      );
      panel.style.maxHeight = `${Math.floor(maxPanelHeight)}px`;
      panel.style.overflowY = "auto";

      const measuredHeight = Math.min(
        Math.max(panel.getBoundingClientRect().height, Math.min(panel.scrollHeight, maxPanelHeight)),
        maxPanelHeight,
      );
      const preferredTop = openAbove
        ? anchorRect.top - measuredHeight - gap
        : anchorRect.bottom + gap;
      const minTop = pageTop;
      const maxTop = Math.max(minTop, pageBottom - measuredHeight);
      const top = Math.max(minTop, Math.min(preferredTop, maxTop));

      const maxLeft = Math.max(pageLeft, pageRight - panelWidth);
      const preferredLeft = anchorRect.left;
      const left = Math.max(pageLeft, Math.min(preferredLeft, maxLeft));

      setFloatingOptionPosition({ top: Math.round(top), left: Math.round(left) });
      setFloatingOptionPositioned(true);
    };

    const frame = window.requestAnimationFrame(updateOptionPosition);
    window.addEventListener("resize", updateOptionPosition);
    window.addEventListener("scroll", updateOptionPosition, true);
    window.visualViewport?.addEventListener("resize", updateOptionPosition);
    window.visualViewport?.addEventListener("scroll", updateOptionPosition);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateOptionPosition);
      window.removeEventListener("scroll", updateOptionPosition, true);
      window.visualViewport?.removeEventListener("resize", updateOptionPosition);
      window.visualViewport?.removeEventListener("scroll", updateOptionPosition);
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
  const font = APP_FONT;

  const pageDescription: Record<string, string> = {
    Personalisation: "Personalise how ScessaAI responds to you.",
    Memory: "Manage saved memories and preferences.",
    Agent: "Configure your ScessaAI agent and its spoken responses.",
    Appearance: "Choose light, dark, or system appearance.",
    "Accent color": "Choose the main interface accent colour.",
    Fonts: "Choose typography across the interface.",
    Billing: "View your Scessa plan and billing information.",
    "Usage & Limits": "Review monthly usage, daily activity, plugin usage, and analytics.",
    "Parental controls": "Link a parent or legal guardian to your ScessaAI account.",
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

  const settingsSearchIndex = useMemo(() => {
    const entries: Array<{ label: string; parent: string }> = [];
    GROUPS.forEach((group) => group.items.forEach((item) => { if (item !== "Log out") entries.push({ label: item, parent: group.title }); }));
    const internalOptions: Record<string, string[]> = {
      Personalisation: ["Tone", "Warmth", "Enthusiasm", "Emoji", "Visuals", "Headers & Lists", "Advanced", "Response style", "Custom instructions"],
      Memory: ["Saved memories", "Memory summary", "Reference chat history", "Manage memories"],
      Agent: ["Agent", "Spoken responses", "Voice speed", "Voice selection"],
      Appearance: ["Theme", "Light", "Dark", "System default"],
      "Accent color": ["Custom accent color", "Blue", "Violet", "Teal", "Rose", "Amber", "Graphite", "HEX color"],
      Fonts: ["Humanist Sans", "System Default", "Font family", "Font size"],
      "Usage & Limits": ["Monthly usage", "Daily usage", "Plugin usage", "Analytics", "Usage by model", "Usage by feature"],
      "Parental controls": ["Daily limit", "Quiet hours", "Web access", "Image access", "Voice access", "File access", "Break reminders"],
      Account: ["Your name", "Username", "Email", "Invite code", "Delete your account"],
      Language: ["Interface language", "Response language"],
      Notifications: ["Push notifications", "Email notifications", "Product updates"],
      "Safety and wellbeing": ["Content preferences", "Wellbeing reminders", "Break reminders"],
      Storage: ["Storage usage", "Uploads", "Browser storage"],
      Security: ["Password", "Locked Chats", "Authenticator App", "Text Message (SMS)", "Account Sessions", "Login History", "Passkeys", "Recovery Codes"],
      "Data controls": ["Chat history", "Export data", "Delete data"],
      "Ads controls": ["Personalised ads", "Ad preferences"],
      "Report bug": ["Bug title", "Description", "App version"],
      About: ["App version", "Company", "Terms", "Privacy", "Help and support"],
    };
    Object.entries(internalOptions).forEach(([parent, labels]) => labels.forEach((label) => entries.push({ label, parent })));
    const query = settingsSearch.trim().toLowerCase();
    if (!query) return [];
    return entries.filter((entry) => `${entry.label} ${entry.parent}`.toLowerCase().includes(query)).slice(0, 12);
  }, [settingsSearch]);

  // Search filters the existing sidebar list in place. It never opens a
  // floating results panel or a separate search sheet.
  const filteredSettingsGroups = useMemo(() => {
    const query = settingsSearch.trim().toLowerCase();
    if (!query) return GROUPS;

    return GROUPS.map((group) => {
      const groupMatches = group.title.toLowerCase().includes(query);
      const items = group.items.filter((item) => {
        if (item === "Log out") return query === "log out";
        return groupMatches || item.toLowerCase().includes(query) ||
          settingsSearchIndex.some((result) => result.parent === item);
      });
      return { ...group, items };
    }).filter((group) => group.items.length > 0);
  }, [settingsSearch, settingsSearchIndex]);

  const navigateToSetting = (label: string, subPage: "main" | "advanced" = "main") => {
    const slug = SETTINGS_ROUTE_SLUGS[label] || "personalisation";
    const targetPath = `/settings/${slug}${subPage === "advanced" ? "/advanced" : ""}`;

    setSelectedItem(label);
    setActiveSubPage(subPage);
    setSecurityPanel("overview");
    setNotice("");

    if (window.location.pathname !== targetPath) {
      window.history.pushState({ ScessaAISettings: true }, "", targetPath);
    }
  };

  useEffect(() => {
    const syncSelectionFromPath = () => {
      const resolved = resolveSettingsPath(window.location.pathname);
      setSelectedItem(resolved.label);
      setActiveSubPage(resolved.subPage);
      setSecurityPanel("overview");
      setSettingsSearch("");
      };

    if (window.location.pathname === "/settings" || window.location.pathname === "/settings/") {
      window.history.replaceState({ ScessaAISettings: true }, "", "/settings/personalisation");
    }

    syncSelectionFromPath();
    window.addEventListener("popstate", syncSelectionFromPath);
    return () => window.removeEventListener("popstate", syncSelectionFromPath);
  }, []);

  const setValue = useCallback((key: string, value: unknown) => {
    setValues((current) => ({ ...current, [key]: value }));
    if (key === "accentColor" && typeof value === "string") {
      onAccentColorChangeRef.current?.(value);
    }
    setNotice("");
  }, [setNotice]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Keep an offline local copy while synchronizing the full settings object to the account.
  useEffect(() => {
    if (!mounted) return;
    const nextValues: SettingsValues = { ...values, fontFamily: "Apostrophe Sans" };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextValues));
      window.localStorage.setItem(
        PARENTAL_CONTROLS_STORAGE_KEY,
        JSON.stringify(normalizeParentalControls(nextValues.parentalControls)),
      );
    } catch {
      // Local storage remains a best-effort fallback when offline.
    }
  }, [mounted, values]);

  useEffect(() => {
    if (!mounted || !open || !user || settingsCloudReadyUidRef.current !== user.uid) return;
    if (settingsSaveTimerRef.current !== null) window.clearTimeout(settingsSaveTimerRef.current);
    setSettingsCloudStatus("saving");
    settingsSaveTimerRef.current = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await cloudApiFetch("/api/settings", {
            method: "PUT",
            body: JSON.stringify({ settings: { ...values, fontFamily: "Apostrophe Sans" } }),
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok || !payload?.success) throw new Error(payload?.error || `Settings sync failed (HTTP ${response.status}).`);
          setSettingsCloudStatus("saved");
        } catch (error) {
          setSettingsCloudStatus("offline");
          console.error("ScessaAI cloud settings save failed:", error);
        } finally {
          settingsSaveTimerRef.current = null;
        }
      })();
    }, 650);
    return () => {
      if (settingsSaveTimerRef.current !== null) {
        window.clearTimeout(settingsSaveTimerRef.current);
        settingsSaveTimerRef.current = null;
      }
    };
  }, [mounted, open, user?.uid, values, cloudApiFetch]);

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
      return;
    }

    let active = true;
    const selectedAuth = getSelectedAuthInstance();
    setActiveAuth(selectedAuth);
    setAuthAppName(selectedAuth.app.name || DEFAULT_AUTH_APP_NAME);
    setAuthReady(false);

    const unsubscribe = onAuthStateChanged(
      selectedAuth,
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

  // Track the first date this Firebase identity is used inside ScessaAI.
  // This avoids treating an older migrated Firebase Auth creation timestamp
  // as the start of ScessaAI usage history. The date is persisted per UID on
  // this device until a canonical ScessaAI account-created timestamp is
  // supplied by the account API.
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setUsageHistoryStart(null);
      return;
    }

    const storageKey = `scessaai-usage-history-start-v1:${user.uid}`;
    const toLocalDateKey = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    let startDate = "";

    try {
      const savedDate = window.localStorage.getItem(storageKey);
      if (savedDate && /^\d{4}-\d{2}-\d{2}$/.test(savedDate)) {
        startDate = savedDate;
      } else {
        startDate = toLocalDateKey(new Date());
        window.localStorage.setItem(storageKey, startDate);
      }
    } catch {
      // If local storage is unavailable, start tracking from this session.
      startDate = toLocalDateKey(new Date());
    }

    setUsageHistoryStart({ uid: user.uid, date: startDate });
  }, [authReady, user?.uid]);

  useLayoutEffect(() => {
    // Read and publish the saved appearance before the browser paints Settings.
    // This prevents the default/system theme from flashing before a saved Light
    // or Dark preference is restored from local storage.
    try {
      const savedValues = readLocalSettings();
      savedValues.fontFamily = "Apostrophe Sans";
      const preference = String(savedValues.appearanceTheme ?? "System default");
      const resolvedTheme = preference === "Dark"
        ? "Dark"
        : preference === "Light"
          ? "Light"
          : window.matchMedia?.("(prefers-color-scheme: dark)").matches
            ? "Dark"
            : "Light";
      const isDark = resolvedTheme === "Dark";
      const pageBackground = isDark ? "#09090b" : "#ffffff";
      const pageForeground = isDark ? "#f4f4f5" : "#171717";
      document.documentElement.setAttribute("data-scessaai-app-theme", resolvedTheme);
      document.documentElement.classList.toggle("dark", isDark);
      document.documentElement.style.colorScheme = isDark ? "dark" : "light";
      document.documentElement.style.backgroundColor = pageBackground;
      document.documentElement.style.setProperty("--scessaai-page-background", pageBackground);
      document.documentElement.style.setProperty("--scessaai-page-foreground", pageForeground);
      document.body.style.backgroundColor = pageBackground;
      document.body.style.color = pageForeground;
      setValues(savedValues);
      setSystemDark(window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
      onAccentColorChangeRef.current?.(String(savedValues.accentColor ?? "#2563eb"));
      setSettingsThemeReady(true);
      setSettingsOpeningLoaderComplete(true);
    } catch {
      // Keep the current app-wide theme when local preference data is unavailable.
      const resolvedTheme = document.documentElement.getAttribute("data-scessaai-app-theme") === "Dark" ? "Dark" : "Light";
      const isDark = resolvedTheme === "Dark";
      const pageBackground = isDark ? "#09090b" : "#ffffff";
      const pageForeground = isDark ? "#f4f4f5" : "#171717";
      document.documentElement.classList.toggle("dark", isDark);
      document.documentElement.style.colorScheme = isDark ? "dark" : "light";
      document.documentElement.style.backgroundColor = pageBackground;
      document.documentElement.style.setProperty("--scessaai-page-background", pageBackground);
      document.documentElement.style.setProperty("--scessaai-page-foreground", pageForeground);
      document.body.style.backgroundColor = pageBackground;
      document.body.style.color = pageForeground;
      setSettingsThemeReady(true);
      setSettingsOpeningLoaderComplete(true);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !authReady) return;
    let active = true;
    settingsCloudReadyUidRef.current = null;
    setSettingsCloudStatus(user ? "loading" : "offline");

    const loadCloudSettings = async () => {
      let localSettings: SettingsValues = {};
      try { localSettings = readLocalSettings(); } catch { /* defaults remain available */ }

      if (!user) {
        if (!active) return;
        const localValues: SettingsValues = {
          ...DEFAULT_VALUES,
          ...localSettings,
          parentalControls: normalizeParentalControls(localSettings.parentalControls),
          fontFamily: "Apostrophe Sans",
        };
        setValues(localValues);
        onAccentColorChangeRef.current?.(String(localValues.accentColor ?? "#2563eb"));
        return;
      }

      try {
        let token = await getIdToken(user);
        const roleResponse = await fetch(`${BACKEND_URL}/api/auth/supabase-role`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        const rolePayload = await roleResponse.json().catch(() => null);
        if (!roleResponse.ok || !rolePayload?.success) {
          throw new Error(rolePayload?.error || "Could not prepare account settings sync.");
        }
        if (rolePayload.tokenRefreshRequired === true) token = await getIdToken(user, true);

        const response = await fetch(`${BACKEND_URL}/api/settings`, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.success || !payload.settings || typeof payload.settings !== "object") {
          throw new Error(payload?.error || `Could not load cloud settings (HTTP ${response.status}).`);
        }

        if (!active) return;
        const cloudSettings = payload.settings as SettingsValues;
        const nextValues: SettingsValues = {
          ...DEFAULT_VALUES,
          ...localSettings,
          ...cloudSettings,
          parentalControls: normalizeParentalControls(cloudSettings.parentalControls ?? localSettings.parentalControls),
          fontFamily: "Apostrophe Sans",
        };
        setValues(nextValues);
        onAccentColorChangeRef.current?.(String(nextValues.accentColor ?? "#2563eb"));
        settingsCloudReadyUidRef.current = user.uid;
        setSettingsCloudStatus("saved");
      } catch (error) {
        if (!active) return;
        const localValues: SettingsValues = {
          ...DEFAULT_VALUES,
          ...localSettings,
          parentalControls: normalizeParentalControls(localSettings.parentalControls),
          fontFamily: "Apostrophe Sans",
        };
        setValues(localValues);
        setSettingsCloudStatus("offline");
        console.error("ScessaAI cloud settings load failed:", error);
        setNotice(error instanceof Error ? `${error.message} Your local settings remain available.` : "Cloud settings are unavailable. Local settings remain available.");
      }
    };

    void loadCloudSettings();
    return () => {
      active = false;
      settingsCloudReadyUidRef.current = null;
    };
  }, [open, authReady, user, setNotice]);

  useEffect(() => {
    const syncCurrentDay = () => {
      const now = new Date();
      setUsageToday((current) => current.toDateString() === now.toDateString() ? current : now);
    };

    const interval = window.setInterval(syncCurrentDay, 60_000);
    window.addEventListener("focus", syncCurrentDay);
    document.addEventListener("visibilitychange", syncCurrentDay);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", syncCurrentDay);
      document.removeEventListener("visibilitychange", syncCurrentDay);
    };
  }, []);

  // Opening Usage & Limits always starts on today's date, so the current-day
  // bar is selected by default. Manual historical navigation remains intact
  // while the user stays on this setting.
  useEffect(() => {
    if (selectedItem !== "Usage & Limits") return;
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    setUsageChartYear(year);
    setUsageChartMonth(month);
    setSelectedUsageDate(`${year}-${String(month + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`);
  }, [selectedItem]);

  // When a new calendar month begins, advance the graph automatically only
  // if the user was following the previous current month. This unlocks the
  // previous-month control as soon as that month has actually elapsed, while
  // preserving deliberate browsing of older history.
  useEffect(() => {
    const currentYear = usageToday.getFullYear();
    const currentMonth = usageToday.getMonth();
    const previousMonth = lastObservedUsageMonthRef.current;

    if (currentYear === previousMonth.year && currentMonth === previousMonth.month) return;

    const wasFollowingLatestMonth =
      usageChartYear === previousMonth.year && usageChartMonth === previousMonth.month;

    lastObservedUsageMonthRef.current = { year: currentYear, month: currentMonth };

    if (wasFollowingLatestMonth) {
      setUsageChartYear(currentYear);
      setUsageChartMonth(currentMonth);
      setSelectedUsageDate(
        `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-${String(usageToday.getDate()).padStart(2, "0")}`,
      );
    }
  }, [usageToday, usageChartYear, usageChartMonth]);

  useEffect(() => {
    if (!open || selectedItem !== "Usage & Limits") return;
    // Live analytics remain empty until a verified usage-data endpoint is connected.
    setUsageSnapshot(null);
    setUsageLoading(false);
  }, [open, selectedItem]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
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
        // Settings is a full page; Escape only dismisses nested panels.
      }
    };

    document.addEventListener("keydown", handleKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [open, floatingOptionMenu]);

  useLayoutEffect(() => {
    if (!settingsThemeReady) return;
    const root = document.documentElement;

    // Appearance is an app-wide preference. Settings resolves "System default"
    // through the theme value above, then publishes the resolved theme on the
    // document root so ChatPage and other app surfaces can respond consistently.
    const isDark = theme === "Dark";
    const pageBackground = isDark ? "#09090b" : "#ffffff";
    root.setAttribute("data-scessaai-app-theme", theme);
    root.classList.toggle("dark", isDark);
    root.style.colorScheme = isDark ? "dark" : "light";
    root.style.backgroundColor = pageBackground;
    root.style.setProperty("--scessaai-page-background", pageBackground);
    root.style.setProperty("--scessaai-page-foreground", isDark ? "#f4f4f5" : "#171717");
    document.body.style.backgroundColor = pageBackground;
    document.body.style.color = isDark ? "#f4f4f5" : "#171717";

    // Accent colour and typography remain app-wide preferences.
    root.style.setProperty("--scessaai-accent", accent);
    root.style.setProperty("--scessaai-font-family", font.family);
    root.style.setProperty("--scessaai-font-style", font.style);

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
      /* Keep application controls and labels non-selectable; message text remains selectable. */
      body, body * { -webkit-user-select: none !important; user-select: none !important; }
      body input, body textarea, body [contenteditable="true"],
      body .whitespace-pre-wrap, body .whitespace-pre-wrap * {
        -webkit-user-select: text !important; user-select: text !important;
      }
      /* Tooltips are rendered by the chat page's viewport-level floating layer.
         Do not create local pseudo-tooltips here; they clip and conflict. */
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
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"],
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Dark"] body button[aria-label="Send message"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Dark"] body button[aria-label="Pause generation"] {
        background: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
        opacity: 1 !important;
      }
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"] {
        color: #27272a !important;
      }
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Dark"] body button[aria-label="Send message"]:not(.scessa-multiaction-button),
      [data-scessaai-app-theme="Dark"] body button[aria-label="Pause generation"] {
        color: #f4f4f5 !important;
      }
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button):hover,
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"]:hover,
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"]:hover,
      [data-scessaai-app-theme="Light"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button):focus-visible,
      [data-scessaai-app-theme="Light"] body button[aria-label="Send message"]:focus-visible,
      [data-scessaai-app-theme="Light"] body button[aria-label="Pause generation"]:focus-visible {
        background: #ffffff !important;
        border-color: #e7e7e7 !important;
        box-shadow: 0 2px 5px rgba(0, 0, 0, 0.045) !important;
        color: #18181b !important;
        opacity: 1 !important;
      }
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button):hover,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Send message"]:hover,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Pause generation"]:hover,
      [data-scessaai-app-theme="Dark"] body button[aria-label="Live voice"]:not(.scessa-multiaction-button):focus-visible,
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
        background-color: var(--scessaai-accent) !important;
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
      button[aria-label="Send message"]:not(.scessa-multiaction-button),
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
  }, [mounted, settingsThemeReady, theme, accent, font.family, font.style]);

  useEffect(() => {
    if (!mounted) return;

    const tooltipMedia = window.matchMedia("(max-width: 767px), (hover: none), (pointer: coarse)");
    const normalizeButtonTooltip = (element: HTMLButtonElement) => {
      if (element.closest('[role="option"], [role="listbox"], [role="menu"], [data-scessaai-no-tooltip]')) return;

      const title = (element.getAttribute("title") || "").trim();
      const ariaLabel = (element.getAttribute("aria-label") || "").trim();
      const existingTooltip = (element.getAttribute("data-scessaai-tooltip") || "").trim();

      // Keep tooltip mutation idempotent. The observer deliberately does not
      // watch data-scessaai-tooltip, because this routine writes that attribute.
      if (tooltipMedia.matches) {
        if (title && !existingTooltip) {
          element.setAttribute("data-scessaai-tooltip", title);
        }
        if (title) element.removeAttribute("title");
        return;
      }

      const label = ariaLabel || title || existingTooltip;
      if (label && existingTooltip !== label) {
        element.setAttribute("data-scessaai-tooltip", label);
      }
      if (title) element.removeAttribute("title");
    };

    const applyTooltips = (root: ParentNode) => {
      const buttons: HTMLButtonElement[] = [];
      if (root instanceof HTMLButtonElement) buttons.push(root);
      root.querySelectorAll<HTMLButtonElement>("button").forEach((button) => buttons.push(button));
      buttons.forEach(normalizeButtonTooltip);
    };

    const settingsRoot = settingsRootRef.current;
    if (!settingsRoot) return;

    applyTooltips(settingsRoot);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "childList") {
          record.addedNodes.forEach((node) => {
            if (node instanceof HTMLElement) applyTooltips(node);
          });
        } else if (record.type === "attributes" && record.target instanceof HTMLButtonElement) {
          // Normalize only the button whose accessible label/title changed;
          // rescanning the entire parent subtree on every mutation is wasteful.
          normalizeButtonTooltip(record.target);
        }
      }
    });
    observer.observe(settingsRoot, {
      subtree: true,
      childList: true,
      attributes: true,
      // Do NOT observe data-scessaai-tooltip: that attribute is maintained here.
      attributeFilter: ["aria-label", "title"],
    });

    const handleTooltipModeChange = () => applyTooltips(settingsRoot);
    tooltipMedia.addEventListener("change", handleTooltipModeChange);
    return () => {
      observer.disconnect();
      tooltipMedia.removeEventListener("change", handleTooltipModeChange);
    };
  }, [mounted]);



  function resetSettings() {
    const defaults = { ...DEFAULT_VALUES };
    setValues(defaults);
    onAccentColorChangeRef.current?.(String(defaults.accentColor ?? "#2563eb"));

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(defaults));
      window.localStorage.setItem(PARENTAL_CONTROLS_STORAGE_KEY, JSON.stringify(DEFAULT_PARENTAL_CONTROLS));
      setParentLinkStatus({ status: "none", email: null });
      setParentEmail("");
      setNotice("Settings restored to their default values. Account synchronization is queued.");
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
            onClick={() => navigateToSetting("Personalisation", "advanced")}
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
          onClick={() => navigateToSetting("Personalisation", "main")}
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
    setMemoryDraft(String(values.memorySummary ?? ""));
    setMemoryLoadError(settingsCloudStatus === "offline" && user ? "Cloud sync is unavailable right now. Your summary remains saved locally." : "");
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
      setNotice("Memory summary saved. Account synchronization is queued.");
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
                className="settings-option-bubble flex flex-col items-center gap-2 rounded-[17px] p-3 transition-colors"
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
        <div className="settings-option-bubble mt-3 flex items-center justify-between gap-3 rounded-[17px] px-4 py-3">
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
    return (
      <>
        <SettingRow
          label="App-wide font"
          description="Apostrophe Sans SemiBold is applied consistently across ScessaAI, including the chat, settings, navigation, and plugins interface."
        >
          <span className="tc-control inline-flex h-[42px] w-full max-w-[240px] items-center rounded-full border border-neutral-200 bg-white px-4 text-[13px] font-medium">
            Apostrophe Sans
          </span>
        </SettingRow>
        <div className="px-4 pt-5" style={{ fontFamily: '"Apostrophe Sans", Arial, sans-serif' }}>
          <p className="text-[23px] leading-relaxed">ScessaAI helps you think, learn, and create.</p>
          <p className="mt-2 text-[13px] leading-6 text-neutral-500">The quick brown fox jumps over the lazy dog. 0123456789</p>
          <p className="mt-2 text-[13px] leading-6">Aa Bb Cc Dd Ee · 1234567890</p>
        </div>
      </>
    );
  }

  function renderUsage() {
    const usage = usageSnapshot;
    const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
    const dateKey = (year: number, monthIndex: number, day: number) =>
      `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const today = usageToday;
    const todayYear = today.getFullYear();
    const todayMonth = today.getMonth();
    const todayDay = today.getDate();
    const todayKey = dateKey(todayYear, todayMonth, todayDay);
    const currentMonthPrefix = dateKey(todayYear, todayMonth, 1).slice(0, 7);

    // Use the ScessaAI first-tracked date for this UID, not Firebase Auth's
    // creationTime, which can predate ScessaAI for migrated identities.
    const trackedStartDate = user && usageHistoryStart && usageHistoryStart.uid === user.uid
      ? usageHistoryStart.date
      : null;
    const parsedCreationDate = trackedStartDate
      ? new Date(`${trackedStartDate}T12:00:00`)
      : null;
    const hasValidCreationDate = Boolean(
      authReady && user && parsedCreationDate && Number.isFinite(parsedCreationDate.getTime()),
    );
    const accountCreatedDate = hasValidCreationDate ? parsedCreationDate as Date : null;
    const firstAvailableYear = accountCreatedDate?.getFullYear() ?? todayYear;
    const firstAvailableMonth = accountCreatedDate?.getMonth() ?? todayMonth;
    const firstAvailableDay = accountCreatedDate?.getDate() ?? todayDay;
    const firstAvailableMonthIndex = firstAvailableYear * 12 + firstAvailableMonth;
    const currentMonthIndex = todayYear * 12 + todayMonth;
    const displayedMonthIndex = usageChartYear * 12 + usageChartMonth;

    const monthName = new Date(usageChartYear, usageChartMonth, 1).toLocaleDateString(undefined, {
      month: "long",
    });
    const daysInMonth = new Date(usageChartYear, usageChartMonth + 1, 0).getDate();
    const atCurrentMonth = displayedMonthIndex >= currentMonthIndex;
    const atFutureMonth = displayedMonthIndex > currentMonthIndex;
    // Do not allow scrolling before the account's creation month. The first
    // previous-month view becomes available only after a later month begins.
    const atOldestMonth = !hasValidCreationDate || displayedMonthIndex <= firstAvailableMonthIndex;
    const monthIsWithinAccountLifetime = hasValidCreationDate &&
      displayedMonthIndex >= firstAvailableMonthIndex &&
      displayedMonthIndex <= currentMonthIndex;
    const firstVisibleDay = monthIsWithinAccountLifetime &&
      usageChartYear === firstAvailableYear && usageChartMonth === firstAvailableMonth
      ? firstAvailableDay
      : 1;
    // Render every calendar date from the account's first tracked day through
    // the end of the displayed month. Future dates in the current month remain
    // visible as empty placeholders, but cannot be selected or show usage.
    const lastVisibleDay = daysInMonth;

    const usageByDate = new Map<string, UsageDailyEntry>();
    (usage?.daily ?? []).forEach((entry) => usageByDate.set(entry.date.slice(0, 10), entry));

    const monthDays = monthIsWithinAccountLifetime && lastVisibleDay >= firstVisibleDay
      ? Array.from({ length: lastVisibleDay - firstVisibleDay + 1 }, (_, index) => {
          const day = firstVisibleDay + index;
          const date = dateKey(usageChartYear, usageChartMonth, day);
          return {
            date,
            day,
            entry: usageByDate.get(date),
            isFuture: date > todayKey,
          };
        })
      : [];

    const selectedDay = monthDays.find((item) => item.date === selectedUsageDate && !item.isFuture)
      ?? (atCurrentMonth ? monthDays.find((item) => item.date === todayKey) : null)
      ?? monthDays.find((item) => !item.isFuture)
      ?? null;
    const selectedEntry = selectedDay?.entry;
    const selectedTokens = selectedEntry?.totalTokens ?? 0;
    const maxDailyTokens = Math.max(1, ...monthDays.map((item) => item.entry?.totalTokens ?? 0));

    // Daily Usage is deliberately independent from the month being browsed above.
    // Its value always describes today's usage, measured against the recorded
    // usage accumulated in the current calendar month.
    const accountCreatedKey = accountCreatedDate
      ? dateKey(accountCreatedDate.getFullYear(), accountCreatedDate.getMonth(), accountCreatedDate.getDate())
      : null;
    const currentMonthEntries = (usage?.daily ?? []).filter((entry) => {
      const entryDate = entry.date.slice(0, 10);
      return entry.date.slice(0, 7) === currentMonthPrefix &&
        entryDate <= todayKey &&
        (!accountCreatedKey || entryDate >= accountCreatedKey);
    });
    const currentMonthRecordedTokens = currentMonthEntries.reduce((sum, entry) => sum + entry.totalTokens, 0);
    const todayEntry = usageByDate.get(todayKey);
    const todayTokens = todayEntry?.totalTokens ?? 0;
    const todayUsagePercent = todayEntry && currentMonthRecordedTokens > 0
      ? Math.min(100, (todayTokens / currentMonthRecordedTokens) * 100)
      : null;

    const pluginUsage = (usage?.byFeature ?? []).filter((item) =>
      /plugin/i.test(`${item.id} ${item.label}`),
    );
    const maxPluginUsage = Math.max(1, ...pluginUsage.map((item) => item.totalTokens));
    const monthlyLabel = new Date(usageChartYear, usageChartMonth, 1).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
    const yearOptions = hasValidCreationDate
      ? Array.from(
          { length: Math.max(1, todayYear - firstAvailableYear + 1) },
          (_, index) => todayYear - index,
        )
      : [todayYear];

    const defaultDayForMonth = (year: number, month: number) => {
      if (year === firstAvailableYear && month === firstAvailableMonth) return firstAvailableDay;
      if (year === todayYear && month === todayMonth) return todayDay;
      return 1;
    };

    const moveMonth = (offset: number) => {
      if (!hasValidCreationDate) return;
      const next = new Date(usageChartYear, usageChartMonth + offset, 1);
      const nextIndex = next.getFullYear() * 12 + next.getMonth();
      if (nextIndex < firstAvailableMonthIndex || nextIndex > currentMonthIndex) return;
      setUsageChartYear(next.getFullYear());
      setUsageChartMonth(next.getMonth());
      setSelectedUsageDate(dateKey(
        next.getFullYear(),
        next.getMonth(),
        defaultDayForMonth(next.getFullYear(), next.getMonth()),
      ));
    };

    const changeYear = (year: number) => {
      if (!hasValidCreationDate) return;
      const minimumMonth = year === firstAvailableYear ? firstAvailableMonth : 0;
      const maximumMonth = year === todayYear ? todayMonth : 11;
      const nextMonth = Math.max(minimumMonth, Math.min(maximumMonth, usageChartMonth));
      setUsageChartYear(year);
      setUsageChartMonth(nextMonth);
      setSelectedUsageDate(dateKey(year, nextMonth, defaultDayForMonth(year, nextMonth)));
    };

    const formatSelectedDay = selectedDay
      ? new Date(usageChartYear, usageChartMonth, selectedDay.day).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
        })
      : "—";
    const todayLabel = today.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    const hoveredDay = hoveredUsageDate
      ? monthDays.find((item) => item.date === hoveredUsageDate) ?? null
      : null;
    const hoveredEntry = hoveredDay?.entry;
    const hoveredDateLabel = hoveredDay
      ? new Date(usageChartYear, usageChartMonth, hoveredDay.day).toLocaleDateString(undefined, {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : "";

    const showUsageTooltip = (date: string, element: HTMLElement) => {
      const item = monthDays.find((day) => day.date === date);
      if (!item) return;
      const rect = element.getBoundingClientRect();
      const tooltipWidth = 190;
      const tooltipHeight = 78;
      const left = Math.max(tooltipWidth / 2 + 8, Math.min(
        rect.left + rect.width / 2,
        window.innerWidth - tooltipWidth / 2 - 8,
      ));
      const placement = rect.top >= tooltipHeight + 16 ? "above" : "below";
      const top = placement === "above"
        ? Math.max(8, rect.top - 8)
        : Math.min(window.innerHeight - tooltipHeight - 8, rect.bottom + 8);
      setUsageTooltipPosition({ top, left, placement });
      setHoveredUsageDate(date);
    };

    return (
      <div className="space-y-6">
        <GeneralSection title="Monthly usage" description="Select any available day to inspect its recorded usage. Your history starts on the date your ScessaAI account was created.">
          <div data-scessaai-no-tooltip className="rounded-[20px] p-3 sm:p-5">
            <div className="relative mb-5 flex min-h-[42px] items-center justify-between gap-2">
              <div className="min-w-0 pr-2">
                <p className="truncate text-[13px] font-semibold">{monthName}</p>
              </div>

              <div className={`absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border px-4 py-2 sm:flex ${theme === "Dark" ? "border-neutral-700 bg-neutral-800" : "border-neutral-200 bg-white"}`} aria-live="polite">
                <span className="whitespace-nowrap text-[11px] text-neutral-500">{formatSelectedDay}</span>
                <span className="h-3 w-px bg-neutral-300 dark:bg-neutral-600" />
                <span className="whitespace-nowrap text-[12px] font-semibold tabular-nums">
                  {selectedEntry
                    ? `${numberFormat.format(selectedTokens)} tokens`
                    : "No usage recorded"}
                </span>
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous month"
                  title="Previous month"
                  disabled={atOldestMonth}
                  onClick={() => moveMonth(-1)}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-30 ${theme === "Dark" ? "hover:bg-neutral-700" : "hover:bg-neutral-200"}`}
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  title="Next month"
                  disabled={atCurrentMonth || atFutureMonth}
                  onClick={() => moveMonth(1)}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-30 ${theme === "Dark" ? "hover:bg-neutral-700" : "hover:bg-neutral-200"}`}
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
                </button>
                <button
                  type="button"
                  aria-label="Usage chart year"
                  aria-haspopup="listbox"
                  aria-expanded={floatingOptionMenu?.id === "usage-year"}
                  onClick={(event) => openFloatingOptionMenu(event, {
                    id: "usage-year",
                    ariaLabel: "Usage chart year",
                    value: String(usageChartYear),
                    options: yearOptions.map((year) => ({ label: String(year) })),
                    onSelect: (value) => changeYear(Number(value)),
                    panelWidth: 86,
                    panelMaxHeight: 240,
                  })}
                  className={`tc-control inline-flex h-8 min-w-[68px] items-center justify-center rounded-full border px-3 text-[11px] font-medium outline-none transition disabled:cursor-default disabled:opacity-50 ${theme === "Dark" ? "border-neutral-700 bg-neutral-800 text-neutral-100 hover:border-neutral-600" : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-300"}`}
                >
                  {usageChartYear}
                </button>
              </div>
            </div>

            <div className="mb-3 flex justify-center sm:hidden">
              <div className={`flex max-w-full items-center gap-2 rounded-full border px-4 py-2 ${theme === "Dark" ? "border-neutral-700 bg-neutral-800" : "border-neutral-200 bg-white"}`} aria-live="polite">
                <span className="whitespace-nowrap text-[11px] text-neutral-500">{formatSelectedDay}</span>
                <span className="h-3 w-px bg-neutral-300 dark:bg-neutral-600" />
                <span className="truncate text-[11px] font-semibold tabular-nums">
                  {selectedEntry ? `${numberFormat.format(selectedTokens)} tokens` : "No usage recorded"}
                </span>
              </div>
            </div>

            {monthDays.length > 0 ? (
              <div className="overflow-x-auto pb-1 [scrollbar-width:thin]">
                <div className="flex h-[158px] min-w-[620px] items-end gap-1.5 border-b border-neutral-200 px-1 dark:border-neutral-700 sm:gap-2">
                  {monthDays.map(({ date, day, entry, isFuture }) => {
                    const value = entry?.totalTokens ?? 0;
                    const active = selectedDay?.date === date;
                    // Empty dates keep a visible neutral placeholder column; this
                    // is a calendar slot, not an invented usage value.
                    const height = value > 0 ? Math.max(7, (value / maxDailyTokens) * 100) : 10;
                    return (
                      <button
                        key={date}
                        type="button"
                        aria-disabled={isFuture}
                        aria-label={isFuture
                          ? `${date}: Not available yet`
                          : `${date}: ${entry ? `${numberFormat.format(value)} tokens, ${numberFormat.format(entry.requestCount)} requests` : "No usage recorded"}`}
                        aria-pressed={active}
                        onClick={() => {
                          if (!isFuture) {
                            setSelectedUsageDate(date);
                          }
                        }}
                        onFocus={(event) => showUsageTooltip(date, event.currentTarget)}
                        onBlur={() => setHoveredUsageDate(null)}
                        className={`relative group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2 rounded-t-md px-0.5 pt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${isFuture ? "cursor-default" : "cursor-pointer"}`}
                        style={{ ["--tw-ring-color" as string]: accent }}
                      >
                        <span className="flex w-full flex-1 items-end justify-center">
                          <span
                            onPointerEnter={(event) => showUsageTooltip(date, event.currentTarget)}
                            onPointerLeave={() => setHoveredUsageDate(null)}
                            data-usage-date-target="true"
                            className="w-full max-w-[22px] rounded-full transition-[height,opacity] duration-150"
                            style={{
                              height: `${height}%`,
                              backgroundColor: accent,
                              opacity: isFuture ? 0.12 : active ? 1 : value > 0
                                ? Math.max(0.58, 0.58 + (value / maxDailyTokens) * 0.32)
                                : 0.24,
                              minHeight: 5,
                            }}
                          />
                        </span>
                        <span
                          onPointerEnter={(event) => showUsageTooltip(date, event.currentTarget)}
                          onPointerLeave={() => setHoveredUsageDate(null)}
                          data-usage-date-target="true"
                          className={`pb-2 text-[9px] tabular-nums ${active ? "font-semibold" : isFuture ? "text-neutral-400/60" : "text-neutral-500"}`}
                          style={active ? { color: accent } : undefined}
                        >{day}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className={`flex min-h-[158px] items-center justify-center rounded-[16px] px-5 text-center text-[12px] text-neutral-500 ${theme === "Dark" ? "bg-neutral-800/60" : "bg-neutral-100"}`}>
                {!authReady
                  ? "Checking your account creation date…"
                  : !user
                    ? "Sign in to view your account usage history."
                    : !accountCreatedDate
                      ? "Your account creation date is unavailable, so usage history cannot be displayed yet."
                      : displayedMonthIndex < firstAvailableMonthIndex
                        ? "There was no ScessaAI account activity before your account was created."
                        : "No dates are available in this month."}
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-500">
              <span>{monthlyLabel} · {monthDays.length} calendar dates</span>
              <span>{usageLoading ? "Loading usage…" : usage?.daily?.length ? "Recorded token usage" : "No live usage data connected · no sample values shown"}</span>
            </div>
          </div>
          {mounted && hoveredDay && createPortal(
            <div
              role="tooltip"
              className={`pointer-events-none fixed z-[1200] w-[190px] -translate-x-1/2 ${usageTooltipPosition.placement === "above" ? "-translate-y-full" : ""} rounded-[14px] border px-3 py-2.5 shadow-[0_8px_28px_rgba(0,0,0,0.16)] ${theme === "Dark" ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-neutral-200 bg-white text-neutral-900"}`}
              style={{ top: usageTooltipPosition.top, left: usageTooltipPosition.left }}
            >
              <p className="text-[11px] font-semibold leading-4">{hoveredDateLabel}</p>
              <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px]">
                <span className="text-neutral-500">Usage</span>
                <span className="font-semibold tabular-nums">
                  {hoveredDay?.isFuture
                    ? "Not available yet"
                    : hoveredEntry
                      ? `${numberFormat.format(hoveredEntry.totalTokens)} tokens`
                      : "No usage recorded"}
                </span>
              </div>
              {hoveredEntry && !hoveredDay?.isFuture && (
                <div className="mt-1 flex items-center justify-between gap-3 text-[10px]">
                  <span className="text-neutral-500">Requests</span>
                  <span className="tabular-nums">{numberFormat.format(hoveredEntry.requestCount)}</span>
                </div>
              )}
            </div>,
            document.body,
          )}
        </GeneralSection>

        <GeneralSection title="Daily usage" description="Always shows today's usage, regardless of the month selected in the graph.">
          <div className="settings-option-bubble rounded-[18px] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">Today · {todayLabel}</p>
                <p className="mt-1 text-[10px] text-neutral-500">Share of this calendar month's recorded usage</p>
              </div>
              <p className="shrink-0 text-[22px] font-semibold tabular-nums" style={{ color: accent }}>
                {todayUsagePercent === null ? "—" : `${todayUsagePercent.toFixed(1)}%`}
              </p>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700" role="progressbar" aria-label="Today's share of current month's recorded usage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={todayUsagePercent ?? 0}>
              {todayUsagePercent !== null && (
                <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${todayUsagePercent}%`, backgroundColor: accent }} />
              )}
            </div>
            <p className="mt-2 text-[10px] leading-5 text-neutral-500">
              {todayUsagePercent === null
                ? "Today's percentage will appear when verified usage records for today and this month are connected."
                : `${numberFormat.format(todayTokens)} tokens recorded today. This value stays on today's date while you browse historical months.`}
            </p>
          </div>
        </GeneralSection>

        <GeneralSection title="Plugin usage" description="Usage attributed to ScessaAI plugins and connected tools.">
          {pluginUsage.length > 0 ? (
            <div className="space-y-2">
              {pluginUsage.map((item) => {
                const percent = (item.totalTokens / maxPluginUsage) * 100;
                return (
                  <div key={item.id} className="settings-option-bubble rounded-[17px] p-4">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="truncate text-[13px] font-medium">{item.label}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-neutral-500">{numberFormat.format(item.totalTokens)} tokens</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
                      <div className="h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: accent }} />
                    </div>
                    <p className="mt-2 text-[10px] text-neutral-500">{numberFormat.format(item.requestCount)} requests</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="settings-option-bubble rounded-[18px] px-4 py-7 text-center">
              <p className="text-[13px] font-medium text-neutral-600 dark:text-neutral-300">No plugin usage recorded yet</p>
              <p className="mt-1 text-[11px] text-neutral-500">Plugin usage will appear here when verified activity data is available.</p>
            </div>
          )}
        </GeneralSection>

        <GeneralSection title="Analytics" description="A summary of your recorded ScessaAI activity.">
          {usage ? (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { label: "Requests", value: numberFormat.format(usage.requestCount) },
                  { label: "Total tokens", value: numberFormat.format(usage.totalTokens) },
                  { label: "Input tokens", value: numberFormat.format(usage.promptTokens) },
                  { label: "Output tokens", value: numberFormat.format(usage.completionTokens) },
                ].map((metric) => (
                  <div key={metric.label} className="settings-option-bubble rounded-[17px] p-4">
                    <p className="text-[11px] text-neutral-500">{metric.label}</p>
                    <p className="mt-2 text-[21px] font-semibold tabular-nums">{metric.value}</p>
                  </div>
                ))}
              </div>
              {usage.byModel.length > 0 && (
                <div className="settings-option-bubble mt-3 rounded-[18px] p-4">
                  <p className="mb-3 text-[13px] font-semibold">Usage by model</p>
                  <div className="space-y-3">
                    {usage.byModel.slice(0, 6).map((item) => {
                      const maxModelTokens = Math.max(1, ...usage.byModel.map((entry) => entry.totalTokens));
                      return (
                        <div key={item.id}>
                          <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px]">
                            <span className="truncate">{item.label}</span>
                            <span className="shrink-0 tabular-nums text-neutral-500">{numberFormat.format(item.totalTokens)}</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
                            <div className="h-full rounded-full" style={{ width: `${(item.totalTokens / maxModelTokens) * 100}%`, backgroundColor: accent }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="settings-option-bubble rounded-[18px] px-4 py-7 text-center">
              <p className="text-[13px] font-medium text-neutral-600 dark:text-neutral-300">Analytics will appear here</p>
              <p className="mt-1 text-[11px] text-neutral-500">No sample activity is displayed. Connect verified usage records to populate requests, tokens, and model analytics.</p>
            </div>
          )}
        </GeneralSection>
      </div>
    );
  }

  function renderParental() {
    const guardianLinked = parentLinkStatus.status === "linked";
    const invitationPending = parentLinkStatus.status === "pending";

    const inviteParent = async () => {
      const email = parentEmail.trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setNotice("Enter a valid parent or guardian email address.");
        return;
      }
      try {
        const response = await cloudApiFetch("/api/parent-invitations", {
          method: "POST",
          body: JSON.stringify({ email }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.success) throw new Error(payload?.error || "Could not save the invitation request.");
        setParentLinkStatus({ status: "pending", email });
        setParentEmail(email);
        setNotice(payload.message || "Invitation request saved. Email delivery is not configured yet, so no email has been sent.");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Could not save the invitation request.");
      }
    };

    const statusDescription = guardianLinked
      ? `Linked with ${parentLinkStatus.email ?? "your parent or guardian"}.`
      : invitationPending
        ? `Invitation request saved for ${parentLinkStatus.email ?? "your parent or guardian"}. Email delivery is waiting for server configuration.`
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
              <p className="mt-3 text-[13px] leading-6 text-neutral-500">Continue to the approved verification service. ScessaAI must receive a confirmed result before the status changes.</p>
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
        <GeneralSection title="Content preferences" description="Choose how ScessaAI handles potentially sensitive content.">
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
            className={`relative h-[10px] w-full overflow-hidden rounded-full transition-colors duration-200 ${
              theme === "Dark" ? "bg-neutral-700" : "bg-neutral-200"
            }`}
            role="progressbar"
            aria-label="Browser storage used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={isReady ? Math.round(usagePercent) : 0}
            aria-valuetext={isReady ? `${Math.round(usagePercent)}% of available browser storage used` : storageSummary}
          >
            <div
              className={`absolute inset-y-0 left-0 rounded-full transition-[width,background-color] duration-500 ease-out ${
                theme === "Dark" ? "bg-neutral-100" : "bg-neutral-900"
              }`}
              style={{ width: isReady ? `${usagePercent}%` : "0%" }}
            />
          </div>
        </section>

        <section>
          <div className="mb-3">
            <h3 className="text-[15px] font-semibold">Manage storage</h3>
            <p className="mt-1 text-[12px] leading-5 text-neutral-500">Manage your storage to free up space</p>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => showUnavailable("File storage details will be available when ScessaAI's upload storage is connected.")}
              className="tc-setting-row settings-option-bubble flex min-h-[62px] w-full items-center justify-between gap-4 rounded-[17px] px-4 py-3 text-left transition-colors"
            >
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold">Files</span>
                <span className="mt-0.5 block text-[11px] tabular-nums text-neutral-500">0 MB · 0 files</span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
            <button
              type="button"
              onClick={() => showUnavailable("Image storage details will be available when ScessaAI's upload storage is connected.")}
              className="tc-setting-row settings-option-bubble flex min-h-[62px] w-full items-center justify-between gap-4 rounded-[17px] px-4 py-3 text-left transition-colors"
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
    if (securityPanel === "sessions") {
      return (
        <div className="space-y-4 px-3 pb-5">
          <button
            type="button"
            onClick={() => setSecurityPanel("overview")}
            className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[12px] font-medium text-neutral-500 transition hover:bg-neutral-500/10 hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            <Icon name="back" size={14} />
            Back to Security
          </button>
          <AccountSessionsPanel
            user={user}
            authAppName={authAppName}
            activeAuth={activeAuth}
            dark={theme === "Dark"}
            accent={accent}
          />
        </div>
      );
    }

    if (securityPanel === "history") {
      return (
        <div className="space-y-4 px-3 pb-5">
          <button
            type="button"
            onClick={() => setSecurityPanel("overview")}
            className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[12px] font-medium text-neutral-500 transition hover:bg-neutral-500/10 hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            <Icon name="back" size={14} />
            Back to Security
          </button>
          <LoginHistoryPanel
            user={user}
            authAppName={authAppName}
            activeAuth={activeAuth}
            dark={theme === "Dark"}
            accent={accent}
          />
        </div>
      );
    }

    const securityOptions = [
      {
        label: "Password",
        description: "Change or update the password used to sign in to your Scessa account.",
        action: "Change",
        notice: "Password changes will be available when the secure Firebase password-update flow is connected.",
      },
      {
        label: "Locked Chats",
        description: "Manage the additional lock used to protect selected conversations.",
        action: "Manage",
        notice: "Locked Chats protection will be available when its secure lock and verification flow is connected.",
      },
      {
        label: "Authenticator App",
        description: "Use time-based verification codes from an authenticator app when signing in.",
        action: "Set up",
        notice: "Authenticator App setup requires a server-verified multi-factor authentication flow.",
      },
      {
        label: "Text Message (SMS)",
        description: "Use a one-time verification code sent to your verified phone number.",
        action: "Set up",
        notice: "SMS verification requires a verified phone number and a connected authentication provider.",
      },
      {
        label: "Passkeys",
        description: "Set up passkey sign-in using a supported device or security key.",
        action: "Add",
        notice: "Passkeys require a configured WebAuthn credential service and server-side verification.",
      },
      {
        label: "Recovery Codes",
        description: "Generate backup codes for account recovery when another sign-in method is unavailable.",
        action: "Generate",
        notice: "Recovery codes can only be generated securely by the account authentication service.",
      },
    ];

    return (
      <div className="space-y-5 px-3 pb-5">
        <GeneralSection
          title="Account security"
          description="Manage the sign-in and account-protection methods available for your Scessa account."
        >
          <div className="space-y-0">
            {securityOptions.map((item) => (
              <SettingRow key={item.label} label={item.label} description={item.description}>
                <button
                  type="button"
                  onClick={() => showUnavailable(item.notice)}
                  className="flex min-h-[38px] items-center justify-end gap-1.5 rounded-full px-3 py-2 text-[12px] font-medium text-neutral-600 transition hover:bg-neutral-500/10 dark:text-neutral-300"
                >
                  {item.action}
                  <Icon name="chevron" size={15} />
                </button>
              </SettingRow>
            ))}
          </div>
        </GeneralSection>

        <GeneralSection
          title="Sessions"
          description="Review devices and recent sign-ins connected to your Scessa account."
        >
          <div className="space-y-1">
            <SettingRow
              label="Account Sessions"
              description="See active devices and browsers, sign out a selected device, or end other and all sessions."
            >
              <button
                type="button"
                onClick={() => setSecurityPanel("sessions")}
                className="flex min-h-[38px] items-center justify-end gap-1.5 rounded-full px-3 py-2 text-[12px] font-medium text-neutral-600 transition hover:bg-neutral-500/10 dark:text-neutral-300"
              >
                Manage
                <Icon name="chevron" size={15} />
              </button>
            </SettingRow>
            <SettingRow
              label="Login History"
              description="Review successful sign-ins, devices, providers, and session status."
            >
              <button
                type="button"
                onClick={() => setSecurityPanel("history")}
                className="flex min-h-[38px] items-center justify-end gap-1.5 rounded-full px-3 py-2 text-[12px] font-medium text-neutral-600 transition hover:bg-neutral-500/10 dark:text-neutral-300"
              >
                View
                <Icon name="chevron" size={15} />
              </button>
            </SettingRow>
          </div>
        </GeneralSection>

        <p className="px-3 text-[11px] leading-5 text-neutral-400">
          Account Sessions and successful sign-in history use verified device-session records. Other security controls will become active when their verified authentication services are connected.
        </p>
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
        <SettingRow label="Shared links" description="Manage links you have shared from ScessaAI.">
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
                  navigateToSetting("Ads controls", "main");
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
          <p className="mt-1 text-[12px] leading-5 text-neutral-500">Manage optional advertising preferences for your ScessaAI account.</p>
        </div>
        <SettingRow label="Personalised ads" description="Choose whether advertising may be personalised when an advertising service is connected.">
          <Toggle label="Personalised ads" checked={Boolean(values.personalisedAds)} onChange={(next) => setValue("personalisedAds", next)} accent={accent} />
        </SettingRow>
        <SettingRow label="Ad measurement" description="Choose whether optional advertising performance measurement is allowed.">
          <Toggle label="Ad measurement" checked={Boolean(values.adsMeasurement)} onChange={(next) => setValue("adsMeasurement", next)} accent={accent} />
        </SettingRow>
        <p className="px-3 pt-2 text-[11px] leading-5 text-neutral-400">
          These preferences sync to your account. Advertising controls take effect only when an advertising service is connected.
        </p>
      </div>
    );
  }

  const openCommunityPage = (section: CommunityPageSection) => {
    if (!onOpenCommunityPage) {
      showUnavailable("Community page navigation is not connected yet.");
      return;
    }
    onOpenCommunityPage(section);
  };

  function renderAbout() {
    const aboutActionClass = "tc-setting-row settings-option-bubble flex min-h-[58px] w-full items-center justify-between gap-4 rounded-[17px] px-3 py-3 text-left transition-colors";

    const communityLinks: Array<{
      section: CommunityPageSection;
      title: string;
      description: string;
    }> = [
      { section: "about", title: "About ScessaAI", description: "Learn about ScessaAI and Apostreophe." },
      { section: "terms", title: "Terms & Conditions", description: "Read the terms for using ScessaAI." },
      { section: "privacy", title: "Privacy Policy", description: "Understand how ScessaAI handles information." },
      { section: "help", title: "Help", description: "Find answers and get help with ScessaAI." },
    ];

    return (
      <GeneralSection title="About" description="Information, policies, and support for ScessaAI.">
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
          Reports are submitted securely to your ScessaAI account support queue.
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

  async function saveAccountField() {
    if (!editingAccountField) return;
    if (!user) { setNotice("Sign in before updating your account profile."); return; }
    const nextValue = accountFieldDraft.trim();
    if (!nextValue) { setNotice("This field cannot be empty."); return; }

    const field = editingAccountField;
    const normalizedUsername = nextValue.replace(/^@/, "").toLowerCase();
    if (field === "username" && !/^[a-z0-9_]{3,20}$/.test(normalizedUsername)) {
      setNotice("Username must be 3–20 characters and use only lowercase letters, numbers, or underscores.");
      return;
    }

    try {
      const response = await cloudApiFetch("/api/account", {
        method: "PATCH",
        body: JSON.stringify(field === "accountName" ? { displayName: nextValue } : { username: normalizedUsername }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error(payload?.error || "Could not update account details.");
      const account = payload.account || {};
      setValues((current) => ({
        ...current,
        ...(field === "accountName" ? { accountName: account.displayName || nextValue } : { username: account.username || normalizedUsername }),
      }));
      setNotice("Account details updated successfully.");
      setEditingAccountField(null);
      setAccountFieldDraft("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Account details could not be updated.");
    }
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
              className={`absolute bottom-0 right-0 z-10 flex h-9 w-9 items-center justify-center rounded-full border shadow-sm opacity-100 transition ${theme === "Dark" ? "border-neutral-600 bg-neutral-800 text-neutral-100 hover:bg-neutral-700" : "border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50"}`}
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

        <div className="space-y-2">
          {accountRows.map((row) => {
            const isPlaceholder = row.value.startsWith("Add ") || row.value === "Not set";
            return (
              <div
                key={row.key}
                className="tc-setting-row settings-option-bubble flex min-h-[66px] items-center justify-between gap-5 rounded-[17px] px-4 py-3 transition-colors"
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

          <div className="tc-setting-row settings-option-bubble flex min-h-[66px] items-center justify-between gap-5 rounded-[17px] px-4 py-3 transition-colors">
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

  function renderBilling() {
    return (
      <div className="space-y-5 px-4 pb-5">
        <Section title="Billing" description="Your Scessa plan and billing information will be organised here.">
          <div className="settings-option-bubble rounded-[18px] px-4 py-6 sm:px-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-500/10">
                <Icon name="Billing" size={19} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold">Billing overview</p>
                <p className="mt-1 text-[12px] leading-5 text-neutral-500">
                  Plan information, invoices, and payment settings will appear in this section when the billing service is connected.
                </p>
              </div>
            </div>
          </div>
        </Section>
      </div>
    );
  }

  function renderSelectedContent() {
    if (selectedItem === "Personalisation") return activeSubPage === "advanced" ? renderAdvanced() : renderPersonalisation();
    if (selectedItem === "Memory") return renderMemory();
    if (selectedItem === "Agent") return renderVoice();
    if (selectedItem === "Appearance") return renderAppearance();
    if (selectedItem === "Accent color") return renderAccent();
    if (selectedItem === "Fonts") return renderFonts();
    if (selectedItem === "Billing") return renderBilling();
    if (selectedItem === "Usage & Limits") return renderUsage();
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
    return renderPersonalisation();
  }

  async function submitReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const title = reportTitle.trim();
    const description = reportDescription.trim();

    if (!title || !description) {
      setReportError("Enter an issue title and description.");
      return;
    }

    if (!user) { setReportError("Sign in before submitting a report."); return; }
    setReportBusy(true);
    setReportError("");
    try {
      const response = await cloudApiFetch("/api/reports", {
        method: "POST",
        body: JSON.stringify({ title, description, type: reportType, appVersion: "ScessaAI Web" }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error(payload?.error || "Could not submit your report.");
      setReportTitle("");
      setReportDescription("");
      setReportOpen(false);
      setNotice("Your report was submitted successfully.");
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "Your report could not be submitted.");
    } finally {
      setReportBusy(false);
    }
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
    adsControls: "Review and manage your ScessaAI advertising preferences.",
    archivedChats: "Archived conversations need to be loaded from the chat-history API.",
    archiveAll: "No chats will be archived until a chat-history endpoint is connected.",
    deleteAll: "No chats will be deleted from this local preview. A real delete action must use a connected backend and explicit confirmation.",
    exportData: "A secure backend export endpoint is required before account data can be downloaded.",
    cookiePreferences: "These optional cookie preferences are saved on this device only. Cookie enforcement still needs to be applied by the app.",
    marketingPrivacy: "These marketing choices are saved on this device only. Email delivery requires a configured messaging provider.",
  };

  if (!settingsThemeReady || !settingsOpeningLoaderComplete) {
    return (
      <div
        className="fixed inset-0 z-[1200] flex h-dvh min-h-dvh w-full items-center justify-center"
        style={{ backgroundColor: "var(--scessaai-page-background, #ffffff)" }}
        aria-label="Opening Settings"
      >
        <ScessaLogoLoader label="Opening Settings" size={72} />
      </div>
    );
  }

  return (
    <div
      ref={settingsRootRef}
      className="relative h-dvh min-h-dvh w-full overflow-hidden"
      style={{
        backgroundColor: theme === "Dark" ? "#09090b" : "#ffffff",
        color: theme === "Dark" ? "#f4f4f5" : "#171717",
        visibility: settingsThemeReady ? "visible" : "hidden",
      }}
    >

      <span className="sr-only" aria-live="polite">{settingsCloudStatus === "saving" ? "Saving settings to your account" : settingsCloudStatus === "saved" ? "Settings synced to your account" : settingsCloudStatus === "offline" ? "Cloud settings unavailable; using local settings" : "Loading account settings"}</span>
      <style>{`
        /* Every setting option is a distinct, soft-grey rounded rectangle. */
        .settings-content .settings-option-bubble,
        .settings-content .tc-setting-row {
          background-color: #f1f2f4;
          border: 1px solid #e5e7eb !important;
          border-radius: 17px;
          transition: background-color 140ms ease, border-color 140ms ease;
        }
        .settings-content .settings-option-bubble:hover,
        .settings-content .tc-setting-row:hover {
          background-color: #e9ebee;
          border-color: #d9dce1 !important;
        }
        [data-settings-theme="Dark"] .settings-content .settings-option-bubble,
        [data-settings-theme="Dark"] .settings-content .tc-setting-row {
          background-color: #27272a;
          border: 1px solid #3f3f46 !important;
        }
        [data-settings-theme="Dark"] .settings-content .settings-option-bubble:hover,
        [data-settings-theme="Dark"] .settings-content .tc-setting-row:hover {
          background-color: #303036;
          border-color: #52525b !important;
        }
        .settings-content .tc-setting-row {
          position: relative;
        }
        .settings-content .tc-setting-row + .tc-setting-row {
          margin-top: 8px;
        }
        .settings-content .tc-setting-row + .tc-setting-row::before {
          display: none;
        }
        .settings-content .settings-option-bubble + .settings-option-bubble {
          margin-top: 8px;
        }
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
        .settings-sidebar-nav::-webkit-scrollbar { width: 6px; }
        .settings-sidebar-nav::-webkit-scrollbar-track { background: transparent; }
        .settings-sidebar-nav::-webkit-scrollbar-thumb {
          border-radius: 999px;
          background: #d4d4d8;
        }
        [data-settings-theme="Dark"] .settings-sidebar-nav::-webkit-scrollbar-thumb {
          background: #52525b;
        }
        .settings-content > header {
          position: relative;
          z-index: 5;
          isolation: isolate;
        }
        .settings-content > header::after {
          content: "";
          position: absolute;
          left: 0;
          right: 0;
          top: 100%;
          height: 82px;
          pointer-events: none;
          z-index: 2;
          background: linear-gradient(180deg, rgba(255,255,255,.60) 0%, rgba(255,255,255,.28) 48%, rgba(255,255,255,0) 100%);
        }
        [data-settings-theme="Dark"] .settings-content > header::after {
          background: linear-gradient(180deg, rgba(24,24,27,.66) 0%, rgba(24,24,27,.30) 48%, rgba(24,24,27,0) 100%);
        }
        .settings-content > main {
          position: relative;
          z-index: 1;
        }
        .settings-mobile-sidebar-trigger,
        .settings-mobile-sidebar-close,
        .settings-mobile-sidebar-backdrop { display: none; }
        @media (max-width: 767px), (hover: none), (pointer: coarse) {
          .scessaai-floating-tooltip,
          [data-scessaai-tooltip]::before,
          [data-scessaai-tooltip]::after {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
          }
        }
        @media (max-width: 767px) {
          .settings-sidebar {
            position: fixed !important;
            top: 0 !important;
            bottom: 0 !important;
            left: 0 !important;
            z-index: 1301 !important;
            width: min(300px, calc(100vw - 56px)) !important;
            min-width: min(300px, calc(100vw - 56px)) !important;
            max-width: min(300px, calc(100vw - 56px)) !important;
            height: 100dvh !important;
            max-height: 100dvh !important;
            border-radius: 0 22px 22px 0 !important;
            transform: translate3d(-105%, 0, 0);
            visibility: hidden;
            pointer-events: none;
            transition: transform 240ms cubic-bezier(.22,1,.36,1), visibility 240ms;
            box-shadow: none;
          }
          .settings-sidebar[data-settings-mobile-open="true"] {
            transform: translate3d(0, 0, 0);
            visibility: visible;
            pointer-events: auto;
            box-shadow: 16px 0 42px rgba(0,0,0,.18);
          }
          .settings-sidebar > div:first-child { padding: max(18px, env(safe-area-inset-top)) 18px 14px !important; }
          .settings-sidebar > div:first-child > div { justify-content: flex-start !important; }
          .settings-sidebar > div:first-child h2 { display: block !important; }
          .settings-sidebar > div:first-child label { display: flex !important; }
          .settings-sidebar .settings-sidebar-nav p { display: block !important; }
          .settings-sidebar .settings-sidebar-nav button { justify-content: flex-start !important; padding-left: 12px !important; padding-right: 12px !important; }
          .settings-sidebar .settings-sidebar-nav button > span:first-of-type { display: block !important; }
          .settings-sidebar .settings-sidebar-nav button > span:last-child { display: inline-block !important; }
          .settings-content > header { padding-left: 14px !important; padding-right: 14px !important; min-height: 68px !important; }
          .settings-content > header h2 { font-size: 23px !important; }
          .settings-content > header > div { gap: 9px !important; }
          .settings-mobile-sidebar-trigger {
            display: inline-flex !important;
            position: static !important;
            top: auto !important;
            left: auto !important;
            z-index: auto !important;
            width: 38px !important;
            height: 38px !important;
            flex: 0 0 38px !important;
            align-items: center !important;
            justify-content: center !important;
            border: 1px solid var(--settings-trigger-border) !important;
            border-radius: 12px !important;
            color: var(--settings-trigger-foreground) !important;
            background: var(--settings-trigger-background) !important;
            box-shadow: none !important;
            -webkit-tap-highlight-color: transparent;
          }
          .settings-content > main { padding: 12px 12px max(20px, env(safe-area-inset-bottom)) !important; }
          .settings-mobile-sidebar-close {
            display: inline-flex !important;
            width: 34px !important;
            height: 34px !important;
            flex: 0 0 34px !important;
            align-items: center !important;
            justify-content: center !important;
            margin-left: auto !important;
            border-radius: 10px !important;
            color: ${theme === "Dark" ? "#a1a1aa" : "#737373"} !important;
            background: transparent !important;
          }
          .settings-mobile-sidebar-backdrop {
            display: block !important;
            position: fixed !important;
            inset: 0 !important;
            z-index: 1300 !important;
            width: 100vw !important;
            height: 100dvh !important;
            border: 0 !important;
            padding: 0 !important;
            background: rgba(0,0,0,.38) !important;
            -webkit-tap-highlight-color: transparent;
          }
          [data-settings-theme="Dark"] .settings-mobile-sidebar-trigger {
            --settings-trigger-border: rgba(255,255,255,.12);
            --settings-trigger-foreground: #f4f4f5;
            --settings-trigger-background: #17171b;
          }
          [data-settings-theme="Light"] .settings-mobile-sidebar-trigger {
            --settings-trigger-border: #e8e8e8;
            --settings-trigger-foreground: #171717;
            --settings-trigger-background: #ffffff;
          }
          /* All Settings dropdowns and floating panels use the visible mobile viewport. */
          [data-settings-theme][role="dialog"],
          [data-settings-theme][role="listbox"] {
            box-sizing: border-box !important;
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          [data-settings-theme][role="listbox"] {
            width: auto !important;
            min-width: min(180px, calc(100vw - 24px)) !important;
          }
          [data-settings-theme][role="dialog"] {
            margin-inline: 12px !important;
          }
          .settings-content [role="dialog"],
          .settings-content [role="listbox"] {
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
          }
          .settings-content [role="listbox"] {
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .settings-sidebar { transition: none !important; }
        }
        [data-settings-theme] button:has(> svg:only-child),
        [data-settings-theme] button:has(> img:only-child) {
          border-radius:9999px !important;
          border-color:rgba(128,128,128,.24) !important;
          background:rgba(255,255,255,.40) !important;
          box-shadow:inset 0 1px 0 rgba(255,255,255,.62), 0 4px 14px rgba(0,0,0,.055) !important;
          -webkit-backdrop-filter:blur(18px) saturate(180%) !important;
          backdrop-filter:blur(18px) saturate(180%) !important;
        }
        [data-settings-theme="Dark"] button:has(> svg:only-child),
        [data-settings-theme="Dark"] button:has(> img:only-child) {
          border-color:rgba(255,255,255,.14) !important;
          background:rgba(255,255,255,.085) !important;
          box-shadow:inset 0 1px 0 rgba(255,255,255,.12), 0 5px 18px rgba(0,0,0,.22) !important;
        }
        [data-settings-theme] [role="menu"] button:hover,
        [data-settings-theme] [role="menuitem"]:hover,
        [data-settings-theme] button:not(:disabled):active {
          background-color:rgba(128,128,128,.14) !important;
          border-color:rgba(128,128,128,.22) !important;
        }
        /* Interactive settings controls always use the hand cursor. */
        [data-settings-theme] button:not(:disabled),
        [data-settings-theme] a[href],
        [data-settings-theme] [role="button"]:not([aria-disabled="true"]),
        [data-settings-theme] [role="menuitem"]:not([aria-disabled="true"]),
        [data-settings-theme] [role="option"]:not([aria-disabled="true"]),
        [data-settings-theme] summary,
        [data-settings-theme] select,
        [data-settings-theme] label[for],
        [data-settings-theme] input[type="checkbox"],
        [data-settings-theme] input[type="radio"],
        [data-settings-theme] input[type="range"] {
          cursor: pointer !important;
        }
        [data-settings-theme] button:disabled,
        [data-settings-theme] [aria-disabled="true"] {
          cursor: not-allowed !important;
        }
        @media (max-width: 767px) {
          [data-settings-theme], [data-settings-theme] * { scrollbar-width:none !important; -ms-overflow-style:none !important; }
          [data-settings-theme] *::-webkit-scrollbar { display:none !important; width:0 !important; height:0 !important; }
          [data-settings-theme] [role="menu"], [data-settings-theme] [role="listbox"] {
            width:max-content !important; min-width:min(184px,calc(100vw - 24px)) !important;
            max-width:calc(100vw - 24px) !important; height:max-content !important;
            max-height:min(66dvh,calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain !important;
          }
          [data-settings-theme] [role="menu"] > button, [data-settings-theme] [role="listbox"] > button {
            flex:0 0 auto !important; min-height:42px !important; height:auto !important; white-space:normal !important;
          }
        }
      `}</style>

      <section
        ref={(node) => { settingsPageFrameRef.current = node; }}
        aria-label="ScessaAI Settings"
        data-settings-theme={theme}
        style={customStyle}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          if (touch) settingsTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(event) => {
          const start = settingsTouchStartRef.current;
          settingsTouchStartRef.current = null;
          const touch = event.changedTouches[0];
          if (!start || !touch || window.innerWidth > 767) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) < 54 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
          if (dx > 0 && start.x <= 30) setSettingsMobileNavOpen(true);
          else if (dx < 0 && settingsMobileNavOpen && start.x <= 320) setSettingsMobileNavOpen(false);
        }}
        className={`flex h-dvh min-h-dvh w-full overflow-hidden ${theme === "Dark" ? "bg-neutral-900 text-neutral-100" : "bg-white text-neutral-900"}`}
      >
        <aside data-settings-mobile-open={settingsMobileNavOpen ? "true" : "false"} className={`settings-sidebar flex w-[318px] shrink-0 flex-col overflow-hidden rounded-tr-[24px] rounded-br-[24px] border-r ${theme === "Dark" ? "border-neutral-700 bg-neutral-900" : "border-neutral-200 bg-white"}`}>
          <div className="shrink-0 px-5 pb-4 pt-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                aria-label="Back to chat"
                onClick={closeSettings}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${theme === "Dark" ? "text-neutral-300 hover:bg-neutral-800" : "text-neutral-600 hover:bg-black/[0.06]"}`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
              </button>
              <h2 className="flex-1 text-[27px] font-semibold tracking-[-0.045em]">Settings</h2>
            </div>
            <label className={`relative mt-4 flex h-[38px] w-full items-center gap-2 rounded-full border px-3 transition-colors focus-within:border-neutral-400 ${theme === "Dark" ? "border-neutral-700 bg-neutral-800" : "border-neutral-200 bg-white"}`}>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[14px] w-[14px] shrink-0 text-neutral-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.2 4.2" /></svg>
              <input
                type="search"
                value={settingsSearch}
                onChange={(event) => setSettingsSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSettingsSearch("");
                }}
                placeholder="Search settings"
                aria-label="Search settings"
                className="min-w-0 w-full bg-transparent text-[12px] outline-none placeholder:text-neutral-400"
              />
            </label>
          </div>

          <nav
            aria-label="Settings navigation"
            className="settings-sidebar-nav min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 pr-1 sm:px-3"
            style={{ scrollbarWidth: "thin", scrollbarColor: theme === "Dark" ? "#52525b transparent" : "#d4d4d8 transparent" }}
          >
            {filteredSettingsGroups.length === 0 ? (
              <p className="px-3 py-4 text-[12px] text-neutral-500">No matching settings found.</p>
            ) : filteredSettingsGroups.map((group) => (
              <div key={group.title} className="mb-5">
                <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.12em] text-neutral-400">{group.title}</p>
                <div className="flex flex-col gap-1">
                  {group.items.map((label) => {
                    const selected = selectedItem === label;
                    return (
                      <button
                        key={label}
                        type="button"
                        title={label}
                        data-scessaai-tooltip={label}
                        data-scessaai-tooltip-side="right"
                        aria-current={selected ? "page" : undefined}
                        onClick={() => {
                          if (label === "Log out") {
                            if (onLogout) void onLogout();
                            else showUnavailable("Connect the onLogout handler to enable sign-out.");
                            return;
                          }
                          navigateToSetting(label, "main");
                          setSettingsMobileNavOpen(false);
                        }}
                        className={`flex min-h-[40px] w-full items-center gap-3 rounded-full px-3 text-left text-[13px] transition hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 ${label === "Log out" ? (theme === "Dark" ? "text-red-400 hover:bg-red-950/30" : "text-red-600 hover:bg-red-50") : selected ? "font-semibold" : "text-neutral-500 hover:text-neutral-900"}`}
                        style={{
                          backgroundColor: selected ? (theme === "Dark" ? "#303036" : "#ffffff") : "transparent",
                          color: selected ? (theme === "Dark" ? "#d4d4d8" : accent) : undefined,
                          ["--tw-ring-color" as string]: accent,
                        }}
                      >
                        <Icon name={label} size={18} />
                        <span className="min-w-0 truncate">{label}</span>
                        {selected && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: theme === "Dark" ? "#a1a1aa" : accent }} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

        </aside>

        {settingsMobileNavOpen ? (
          <button
            type="button"
            aria-label="Close settings navigation"
            className="settings-mobile-sidebar-backdrop"
            onClick={() => setSettingsMobileNavOpen(false)}
          />
        ) : null}

        <div className={`settings-content flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${theme === "Dark" ? "bg-neutral-900" : "bg-white"}`}>
          <header className="flex min-h-[76px] shrink-0 items-center justify-start gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                aria-label={settingsMobileNavOpen ? "Close settings navigation" : "Open settings navigation"}
                aria-expanded={settingsMobileNavOpen}
                onClick={() => setSettingsMobileNavOpen((isOpen) => !isOpen)}
                className="settings-mobile-sidebar-trigger"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3.5" y="4" width="17" height="16" rx="2.2" />
                  <path d="M9 4v16" />
                </svg>
              </button>
              <h2 className="truncate text-[27px] font-semibold tracking-[-0.045em]">
                {selectedItem === "Security" && securityPanel === "sessions"
                  ? "Account Sessions"
                  : selectedItem === "Security" && securityPanel === "history"
                    ? "Login History"
                    : selectedItem}
              </h2>
            </div>

          </header>

          <main className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
            <div className="w-full border-0 bg-transparent p-0">
              {renderSelectedContent() ?? renderPersonalisation()}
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
            aria-labelledby="ScessaAI-memory-title"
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
                <h3 id="ScessaAI-memory-title" className="text-[19px] font-semibold tracking-[-0.02em]">Memory summary</h3>
                <p className="mt-1 text-[12px] leading-5 text-neutral-500">
                  Saved memories for {user?.displayName || user?.email || "your ScessaAI account"}.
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
                    {values.memoryEnabled ? "ScessaAI can use saved memories to personalise responses." : "Memory is currently turned off."}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${values.memoryEnabled ? "bg-emerald-50 text-emerald-700" : "bg-neutral-200 text-neutral-600"}`}>
                  {values.memoryEnabled ? "On" : "Off"}
                </span>
              </div>

              {memoryLoading ? (
                <div className="flex min-h-[180px] w-full items-center justify-center">
                  <ScessaLogoLoader theme={theme} label="Loading your memory summary" size={56} />
                </div>
              ) : (
                <>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <label htmlFor="ScessaAI-memory-summary" className="text-[13px] font-semibold">What ScessaAI remembers</label>
                    <span className="text-[11px] text-neutral-400">Private to this account</span>
                  </div>
                  <textarea
                    id="ScessaAI-memory-summary"
                    value={memoryDraft}
                    onChange={(event) => setMemoryDraft(event.target.value)}
                    rows={9}
                    placeholder="No saved memories yet. Add details you want ScessaAI to remember for future conversations."
                    className="tc-control min-h-[190px] w-full resize-y rounded-[18px] border border-neutral-200 px-4 py-3.5 text-[13px] leading-6 outline-none focus:ring-2"
                    style={{ ["--tw-ring-color" as string]: accent }}
                  />
                  <p className="mt-2 text-[11px] leading-5 text-neutral-400">
                    This summary is loaded from the signed-in account's ScessaAI settings and can be edited here.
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
            <textarea value={instructionDraft} onChange={(event) => setInstructionDraft(event.target.value)} rows={6} placeholder="Describe how you prefer ScessaAI to respond…" className="tc-control mt-4 w-full resize-y rounded-[18px] border border-neutral-200 px-4 py-3 text-[13px] leading-5 outline-none focus:ring-2" style={{ ["--tw-ring-color" as string]: accent }} />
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