"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent,
  WheelEvent,
} from "react";
import { getApps, initializeApp } from "firebase/app";
import type { Auth, User } from "firebase/auth";
import {
  browserLocalPersistence,
  getAuth,
  getIdToken,
  onAuthStateChanged,
  setPersistence,
  signOut,
} from "firebase/auth";

import { auth } from "@/lib/firebase";
import { Upload as TusUpload } from "tus-js-client";
import {
  CHAT_ATTACHMENTS_BUCKET,
  deleteSupabaseChatAttachment,
  getSupabaseAccessToken,
  getSupabaseClient,
  getSupabaseStorageConfig,
} from "@/lib/supabase";
import { MultiactionButton } from "@/components/multiaction-icons";
import NotificationHost from "@/components/notification-host";
import PluginsInterface from "@/components/plugins-interface";
import LibraryInterface from "@/components/library-interface";
import ImageInterface from "@/components/image-interface";
import ProjectsInterface from "@/components/projects-interface";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

const DEFAULT_AUTH_APP_NAME = "[DEFAULT]";
const ACTIVE_AUTH_APP_STORAGE_KEY = "scessa-active-auth-app";
const PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY = "scessa-pending-additional-auth-app";
const MAX_ACCOUNT_SESSIONS = 2;
const ACCOUNT_SESSION_STORAGE_KEYS = [
  "scessa-added-accounts",
  "c-added-accounts",
  "clerk-added-accounts",
] as const;

/**
 * Every saved ScessaAI account uses its own named Firebase App/Auth instance.
 * Firebase persists each Auth instance independently, so switching accounts
 * does not sign out or overwrite the other account's refresh session.
 */
function getAuthForAppName(appName: string): Auth {
  if (!appName || appName === DEFAULT_AUTH_APP_NAME) return auth;

  const existingApp = getApps().find((app) => app.name === appName);
  const accountApp = existingApp ?? initializeApp(auth.app.options, appName);
  return getAuth(accountApp);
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

function createAccountAuthAppName(uid?: string): string {
  const suffix = uid || (
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  return `scessa-account-${suffix}`;
}

const ALLOWED_PROVIDERS = new Set([
  "anthropic",
  "openai",
  "google",
  "perplexity",
  "x-ai",
  "nvidia",
]);

const FEATURED_MODEL_PATTERNS: Record<string, RegExp> = {
  openai: /gpt[- ]?6(?:\.2)?[ -]?(?:astra|sol|luna)|gpt[- ]?6\.1[ -]?(?:astra|sol)|gpt[- ]?5\.6[ -]?(?:luna|sol)/i,
  anthropic: /claude\s+(?:fable\s+5\.2|opus\s+5\.5|sonnet\s+5\.5|haiku\s+5\.5)/i,
  google: /gemini\s+4\s+(?:neon|carbon|hydrogen)|gemini\s+3\.8\s+(?:pro|flash)/i,
  perplexity: /decider(?:\s+flash)?/i,
  "x-ai": /grok\s+(?:4\.5|latest)/i,
  nvidia: /nemotron\s+(?:3\s+ultra|3\.5\s+(?:super\s+vl|lightning))/i,
};

// Official Suno v6 family. Display-only until a music-generation integration is connected.
const SUNO_MODEL_OPTIONS = [
  { id: "suno:v6", name: "Suno v6", provider: "Suno" },
  { id: "suno:v6-wild", name: "Suno v6-wild", provider: "Suno" },
  { id: "suno:v6-mini", name: "Suno v6-mini", provider: "Suno" },
  { id: "suno:speech", name: "Suno Speech", provider: "Suno" },
] as const;

const greetings = [
  "How can I help you?",
  "What can you help me with?",
  "What are you working on?",
  "What would you like to explore?",
  "What can we create today?",
  "What would you like to know?",
  "How can ScessaAI help?",
  "What should we work on?",
];

const messageMenuItems = [
  { label: "Share", icon: "/icons/share.svg" },
  { label: "Search in chat", icon: "/icons/chat-search.svg" },
  { label: "Pin", icon: "/icons/pin.svg" },
  { label: "Archive", icon: "/icons/archive.svg" },
  {
    label: "Add to home screen",
    icon: "/icons/add-to-home-screen.svg",
  },
  { label: "Delete", icon: "/icons/delete.svg" },
];

const plusMenuItems = [
  { label: "Files and Images", icon: "/icons/files.svg", kind: "files-images" },
  { label: "Create Image", icon: "/icons/create-image.svg", kind: "tool" },
  { label: "Sketch", icon: "/icons/sketch.svg", kind: "tool" },
  { label: "Visualise", icon: "/icons/visualise.svg", kind: "tool" },
  { label: "Web Search", icon: "/icons/web-search.svg", kind: "tool" },
  { label: "Study Mode", icon: "/icons/study-mode.svg", kind: "tool" },
  { label: "Deep Research", icon: "/icons/deep-research.svg", kind: "tool" },
] as const;

type ComposerAttachment = {
  id: string;
  file: File;
  previewUrl?: string;
  progress: number;
  ready: boolean;
  storagePath?: string;
  ownerUser: User;
  uploadFailed?: boolean;
  uploadError?: string;
};

type AttachmentIconKind =
  | "image"
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "audio"
  | "video"
  | "archive"
  | "code"
  | "file";

function getAttachmentIconKind(file: File): AttachmentIconKind {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|avif)$/i.test(name)) return "image";
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (/\.(doc|docx|odt|rtf)$/i.test(name) || type.includes("word")) return "document";
  if (/\.(xls|xlsx|csv|ods)$/i.test(name) || type.includes("sheet") || type.includes("excel")) return "spreadsheet";
  if (/\.(ppt|pptx|odp)$/i.test(name) || type.includes("presentation") || type.includes("powerpoint")) return "presentation";
  if (type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(name)) return "audio";
  if (type.startsWith("video/") || /\.(mp4|mov|avi|mkv|webm)$/i.test(name)) return "video";
  if (/\.(zip|rar|7z|tar|gz)$/i.test(name)) return "archive";
  if (/\.(js|jsx|ts|tsx|py|java|c|cpp|cs|html|css|json|xml|yml|yaml|sql|sh)$/i.test(name)) return "code";

  return "file";
}

function getAttachmentFormat(file: File) {
  const extension = file.name.includes(".")
    ? file.name.split(".").pop()?.trim()
    : "";

  if (extension) return extension.slice(0, 8).toUpperCase();
  if (file.type.startsWith("image/")) return file.type.split("/")[1]?.toUpperCase() || "IMAGE";
  if (file.type.startsWith("audio/")) return file.type.split("/")[1]?.toUpperCase() || "AUDIO";
  if (file.type.startsWith("video/")) return file.type.split("/")[1]?.toUpperCase() || "VIDEO";
  if (file.type === "application/pdf") return "PDF";
  return "FILE";
}

function getStorageUploadErrorMessage(error: unknown): string {
  const candidate = error as {
    code?: string;
    message?: string;
    status?: number;
    originalResponse?: {
      getStatus?: () => number;
      getBody?: () => string;
    };
  };

  const status =
    candidate?.originalResponse?.getStatus?.() ??
    candidate?.status;

  if (status === 401 || status === 403) {
    return "Supabase Storage denied this upload. Check the Firebase third-party authentication setup and Storage policies.";
  }

  if (status === 413) {
    return "This file exceeds the Supabase Storage upload limit.";
  }

  if (
    candidate?.code === "storage/object-not-found" ||
    status === 404
  ) {
    return "The uploaded file could not be found.";
  }

  const responseMessage = candidate?.originalResponse?.getBody?.();
  if (responseMessage) {
    try {
      const parsed = JSON.parse(responseMessage) as { message?: string };
      if (parsed.message) return parsed.message;
    } catch {
      // Use the SDK error message when the response is not JSON.
    }
  }

  return (
    candidate?.message ||
    "Supabase Storage could not complete the file operation. Check your connection and Storage configuration."
  );
}

function AttachmentTypeIcon({ kind }: { kind: AttachmentIconKind }) {
  const common = "h-[15px] w-[15px] shrink-0";

  if (kind === "image") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="3" stroke="currentColor" strokeWidth="1.7" />
        <circle cx="9" cy="9" r="1.7" fill="currentColor" />
        <path d="m5.5 17 4.6-4.6a1.8 1.8 0 0 1 2.55 0L15 14.75l1.35-1.35a1.8 1.8 0 0 1 2.55 0l1.1 1.1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (kind === "audio") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === "video") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <rect x="3" y="5" width="13" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
        <path d="m16 10 5-3v10l-5-3" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    );
  }

  if (kind === "pdf") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <path d="M6.5 2.8h7l4.2 4.2v14.2H6.5a1.7 1.7 0 0 1-1.7-1.7V4.5a1.7 1.7 0 0 1 1.7-1.7Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M13.5 3v4.5H18M7.5 15.5h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <text x="12" y="13.2" textAnchor="middle" fontSize="5.2" fontWeight="700" fill="currentColor">PDF</text>
      </svg>
    );
  }

  if (kind === "document") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <path d="M6.5 2.8h7l4.2 4.2v14.2H6.5a1.7 1.7 0 0 1-1.7-1.7V4.5a1.7 1.7 0 0 1 1.7-1.7Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M13.5 3v4.5H18M8 12h8M8 15.5h8M8 19h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === "spreadsheet") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <rect x="3.5" y="4" width="17" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" />
        <path d="M3.8 9h16.4M9 4.3v15.4M14.8 4.3v15.4M4 14h16" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    );
  }

  if (kind === "presentation") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <rect x="3" y="3.5" width="18" height="13" rx="2" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 16.8v4M8.5 20.8h7M7.5 12v-3M11 12V7M14.5 12V9M18 12V6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === "archive") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <path d="M4 7h16v13H4zM3 4h18v3H3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M10 10h4M10 13h4M10 16h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === "code") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
        <path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4l-3 16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={common}>
      <path d="M6.5 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5.5 20V5a1.5 1.5 0 0 1 1-1.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M13.5 3.8V8h4M8.5 12h7M8.5 15.5h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

const sidebarNavigationItems = [
  { label: "New chat", icon: "/icons/new-chat.svg", action: "new-chat" },
  { label: "Images", icon: "/icons/photos.svg", action: "images" },
  { label: "Plugins", icon: "/icons/plugins.svg", action: "plugins" },
  { label: "Projects", icon: "/icons/projects.svg", action: "projects" },
  { label: "Library", icon: "/icons/library.svg", action: "library" },
] as const;

type PowerLevel = 0 | 1 | 2 | 3;

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
}

interface RecentChat {
  id: number;
  title: string;
  group: "Today" | "Yesterday" | "Older";
}

interface StoredAccount {
  uid: string;
  providerId: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  /** Firebase named-app session key; older saved entries are migrated on first sign-in. */
  authAppName?: string;
}

interface OpenRouterModel {
  id: string;
  name: string;
  description?: string | null;
  contextLength?: number | null;
  provider?: string;
}

interface ModelOption {
  id: string;
  name: string;
  provider: string;
  type: "mode" | "model";
  mode?: string;
}

const productModes: ModelOption[] = [
  {
    id: "mode:vision-pro",
    name: "Vision Pro",
    provider: "ScessaAI",
    type: "mode",
    mode: "vision-pro",
  },
  {
    id: "mode:vision-pro-x",
    name: "Vision Pro X",
    provider: "ScessaAI",
    type: "mode",
    mode: "vision-pro-x",
  },
  {
    id: "mode:vision-pro-x1",
    name: "Vision Pro X1",
    provider: "ScessaAI",
    type: "mode",
    mode: "vision-pro-x1",
  },
];

function getRandomGreeting(previous?: string) {
  const available = greetings.filter((item) => item !== previous);

  return (
    available[Math.floor(Math.random() * available.length)] ??
    greetings[0]
  );
}

function getModelProvider(model: OpenRouterModel) {
  if (model.provider?.trim()) {
    return model.provider.trim().toLowerCase();
  }

  const slashIndex = model.id.indexOf("/");

  return slashIndex >= 0
    ? model.id.slice(0, slashIndex).toLowerCase()
    : "other";
}

function formatProviderName(providerId: string) {
  const labels: Record<string, string> = {
    anthropic: "Claude",
    openai: "ChatGPT",
    google: "Gemini",
    perplexity: "Perplexity",
    "x-ai": "Grok / xAI",
    nvidia: "NVIDIA",
  };

  return (
    labels[providerId.toLowerCase()] ??
    providerId
      .split(/[-_]/g)
      .filter(Boolean)
      .map((part) =>
        part.length <= 3
          ? part.toUpperCase()
          : part.charAt(0).toUpperCase() + part.slice(1),
      )
      .join(" ")
  );
}

async function fetchAllowedModels(signal?: AbortSignal) {
  const response = await fetch(`${BACKEND_URL}/api/models`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  let payload: {
    success?: boolean;
    error?: string;
    models?: unknown;
  };

  try {
    payload = await response.json();
  } catch {
    throw new Error("The backend returned an invalid model catalogue.");
  }

  if (!response.ok || !payload.success) {
    throw new Error(
      payload.error || "Unable to load the AI model catalogue.",
    );
  }

  if (!Array.isArray(payload.models)) {
    throw new Error("The AI model catalogue format is invalid.");
  }

  return payload.models.filter(
    (item: unknown): item is OpenRouterModel => {
      if (!item || typeof item !== "object") return false;

      const model = item as Partial<OpenRouterModel>;

      if (
        typeof model.id !== "string" ||
        typeof model.name !== "string"
      ) {
        return false;
      }

      return ALLOWED_PROVIDERS.has(
        getModelProvider(model as OpenRouterModel),
      );
    },
  );
}

function renderMessageWithLinks(messageText: string, accent: string) {
  const urlPattern = /(https?:\/\/[^\s<>"']+)/g;
  const parts = messageText.split(urlPattern);

  return parts.map((part, index) => {
    if (!/^https?:\/\//i.test(part)) {
      return <span key={`text-${index}`}>{part}</span>;
    }

    const trailing = part.match(/[),.!?;:]+$/)?.[0] ?? "";
    const href = trailing ? part.slice(0, -trailing.length) : part;

    return (
      <span key={`link-${index}`}>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 decoration-current/50 hover:decoration-current"
          style={{ color: accent }}
        >
          {href}
        </a>
        {trailing}
      </span>
    );
  });
}

function IconButton({
  src,
  alt,
  onClick,
  tooltipSide = "bottom",
}: {
  src: string;
  alt: string;
  onClick?: () => void;
  tooltipSide?: "top" | "right" | "bottom" | "left";
}) {
  return (
    <button
      type="button"
      aria-label={alt}
      data-scessaai-tooltip={alt}
      data-scessaai-tooltip-side={tooltipSide}
      onClick={onClick}
      className="scessaai-sidebar-hover-bubble group flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-all duration-200"
    >
      <Image
        src={src}
        alt=""
        width={18}
        height={18}
        className="scessaai-sidebar-icon h-[18px] w-[18px] object-contain"
      />
    </button>
  );
}

function SidebarIconButton({
  src,
  alt,
  onClick,
}: {
  src: string;
  alt: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={alt}
      data-scessaai-tooltip={alt}
      data-scessaai-tooltip-side="right"
      onClick={onClick}
      className="scessaai-sidebar-hover-bubble group flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-all duration-200"
    >
      <Image
        src={src}
        alt=""
        width={18}
        height={18}
        className="scessaai-sidebar-icon h-[18px] w-[18px] object-contain"
      />
    </button>
  );
}

export default function ChatWorkspace({ onWorkspaceReady }: { onWorkspaceReady: () => void }) {
  const router = useRouter();

  // Viewport-level tooltips are not clipped by sidebar or scrolling containers.
  useEffect(() => {
    const floatingTooltip = document.createElement("div");
    floatingTooltip.className = "scessaai-floating-tooltip";
    floatingTooltip.setAttribute("role", "tooltip");
    // Keep this overlay out of normal document flow even before its CSS paints.
    floatingTooltip.style.position = "fixed";
    floatingTooltip.style.zIndex = "2147483000";
    floatingTooltip.style.pointerEvents = "none";
    floatingTooltip.style.display = "none";
    document.body.appendChild(floatingTooltip);
    let activeButton: HTMLButtonElement | null = null;

    const hideTooltip = () => {
      activeButton = null;
      floatingTooltip.style.display = "none";
      floatingTooltip.textContent = "";
    };
    const showTooltip = (button: HTMLButtonElement) => {
      const label = (button.getAttribute("data-scessaai-tooltip") || button.getAttribute("aria-label") || button.getAttribute("title") || "").trim();
      if (!label) return hideTooltip();
      if (!button.hasAttribute("data-scessaai-tooltip")) button.setAttribute("data-scessaai-tooltip", label);
      activeButton = button;
      floatingTooltip.textContent = label;
      floatingTooltip.style.display = "block";
      const r = button.getBoundingClientRect();
      const t = floatingTooltip.getBoundingClientRect();
      const gap = 9, edge = 8;
      let side = button.getAttribute("data-scessaai-tooltip-side") || "";
      if (!side) {
        const centerX = r.left + r.width / 2;
        const centerY = r.top + r.height / 2;
        side = centerX < window.innerWidth * 0.25
          ? "right"
          : centerX > window.innerWidth * 0.75
            ? "left"
            : centerY > window.innerHeight * 0.55
              ? "top"
              : "bottom";
      }
      let left = r.left + (r.width - t.width) / 2;
      let top = r.bottom + gap;
      if (side === "right") {
        left = r.right + gap; top = r.top + (r.height - t.height) / 2;
        if (left + t.width > window.innerWidth - edge) left = r.left - gap - t.width;
      } else if (side === "left") {
        left = r.left - gap - t.width; top = r.top + (r.height - t.height) / 2;
        if (left < edge) left = r.right + gap;
      } else if (side === "top") {
        left = r.left + (r.width - t.width) / 2; top = r.top - gap - t.height;
        if (top < edge) top = r.bottom + gap;
      } else if (top + t.height > window.innerHeight - edge) {
        top = r.top - gap - t.height;
      }
      // Clamp the entire floating tooltip rectangle to the viewport.
      left = Math.max(edge, Math.min(left, window.innerWidth - t.width - edge));
      top = Math.max(edge, Math.min(top, window.innerHeight - t.height - edge));
      floatingTooltip.style.left = `${left}px`;
      floatingTooltip.style.top = `${top}px`;
    };
    const findButton = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return null;
      const button = target.closest<HTMLButtonElement>("button[data-scessaai-tooltip], button[aria-label], button[title]");
      if (
        !button ||
        button.matches(".scessa-multiaction-button, [data-scessaai-no-tooltip]") ||
        button.closest('[role="option"], [role="listbox"], [role="menu"], [data-scessaai-no-tooltip]')
      ) return null;
      return button;
    };
    const onPointerOver = (event: Event) => { const b = findButton(event.target); if (b) showTooltip(b); };
    const onPointerOut = (event: PointerEvent) => { const b = findButton(event.target); if (b && !b.contains(event.relatedTarget as Node | null)) hideTooltip(); };
    const onFocusIn = (event: Event) => { const b = findButton(event.target); if (b) showTooltip(b); };
    const onFocusOut = (event: Event) => { if (findButton(event.target)) hideTooltip(); };
    const reposition = () => { if (activeButton?.isConnected) showTooltip(activeButton); else hideTooltip(); };
    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      floatingTooltip.remove();
    };
  }, []);

  const [appearance, setAppearance] = useState<"light" | "dark">("light");

  // The saved Settings preference is the single source of truth for ChatScreen.
  // Do not observe documentElement theme/style mutations here: writing those
  // attributes from inside a MutationObserver can create an infinite render loop.
  useLayoutEffect(() => {
    const rootElement = document.documentElement;
    const settingsStorageKey = "scessaai-settings-sheet-v1";

    const resolveAppearance = (): "light" | "dark" => {
      let preference: unknown = "System default";
      try {
        const rawSettings = window.localStorage.getItem(settingsStorageKey);
        if (rawSettings) {
          const savedSettings = JSON.parse(rawSettings) as { appearanceTheme?: unknown };
          preference = savedSettings.appearanceTheme ?? preference;
        }
      } catch {
        // Fall back to the system preference if saved settings cannot be read.
      }

      if (preference === "Light") return "light";
      if (preference === "Dark") return "dark";
      return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    };

    const applyAppearance = () => {
      const nextAppearance = resolveAppearance();
      const rootTheme = nextAppearance === "dark" ? "Dark" : "Light";

      // Only mutate the root when the value actually changes.
      if (rootElement.getAttribute("data-scessaai-app-theme") !== rootTheme) {
        rootElement.setAttribute("data-scessaai-app-theme", rootTheme);
      }
      if (rootElement.style.colorScheme !== nextAppearance) {
        rootElement.style.colorScheme = nextAppearance;
      }
      const pageBackground = nextAppearance === "dark" ? "#09090b" : "#ffffff";
      const pageForeground = nextAppearance === "dark" ? "#f4f4f5" : "#171717";
      rootElement.style.backgroundColor = pageBackground;
      if (document.body) {
        document.body.style.backgroundColor = pageBackground;
        document.body.style.color = pageForeground;
      }
      setAppearance((current) => current === nextAppearance ? current : nextAppearance);
    };

    applyAppearance();
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === settingsStorageKey) applyAppearance();
    };
    window.addEventListener("storage", onStorage);

    const mediaQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
    mediaQuery?.addEventListener?.("change", applyAppearance);

    return () => {
      window.removeEventListener("storage", onStorage);
      mediaQuery?.removeEventListener?.("change", applyAppearance);
    };
  }, []);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<"chat" | "images" | "plugins" | "library" | "projects">("chat");

  // Keep the existing ChatScreen shell and switch only the content view + URL.
  useLayoutEffect(() => {
    const syncViewFromUrl = () => {
      const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
      setActiveView(
        pathname === "/plugins"
          ? "plugins"
          : pathname === "/library"
            ? "library"
            : pathname === "/projects" || pathname.startsWith("/projects/")
              ? "projects"
              : pathname === "/images" || pathname.startsWith("/images/")
                ? "images"
                : "chat",
      );
    };

    syncViewFromUrl();
    window.addEventListener("popstate", syncViewFromUrl);
    return () => window.removeEventListener("popstate", syncViewFromUrl);
  }, []);
  const [accentColor, setAccentColor] = useState(() => {
    if (typeof window === "undefined") return "#2563eb";
    try {
      const saved = window.localStorage.getItem("scessaai-settings-sheet-v1");
      if (!saved) return "#2563eb";
      const parsed = JSON.parse(saved) as Record<string, unknown>;
      return typeof parsed.accentColor === "string" ? parsed.accentColor : "#2563eb";
    } catch {
      return "#2563eb";
    }
  });
  const [messageMenuOpen, setMessageMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const [selectedModelId, setSelectedModelId] =
    useState("mode:vision-pro");

  const [availableModels, setAvailableModels] =
    useState<OpenRouterModel[]>([]);

  const [modelCatalogueLoading, setModelCatalogueLoading] =
    useState(true);

  const [modelCatalogueError, setModelCatalogueError] = useState("");
  const [modelSearch, setModelSearch] = useState("");

  const [powerLevel, setPowerLevel] =
    useState<PowerLevel>(1);

  const [selectedPlusOptions, setSelectedPlusOptions] = useState<string[]>([]);
  const [selectedAttachments, setSelectedAttachments] = useState<ComposerAttachment[]>([]);
  const [isFileDragActive, setIsFileDragActive] = useState(false);
  const [playingAttachmentId, setPlayingAttachmentId] = useState<string | null>(null);
  const [input, setInput] = useState("");

  const [composerTextHeight, setComposerTextHeight] = useState(40);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [recentChats, setRecentChats] = useState<RecentChat[]>([]);
  const [greeting, setGreeting] = useState(greetings[0]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeAuth, setActiveAuth] = useState<Auth>(auth);
  const [activeAuthAppName, setActiveAuthAppName] = useState(DEFAULT_AUTH_APP_NAME);
  const [activeAuthInitialized, setActiveAuthInitialized] = useState(false);
  const [accountSwitchError, setAccountSwitchError] = useState("");
  const [switchingAccountName, setSwitchingAccountName] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileHelpOpen, setProfileHelpOpen] = useState(false);
  const [appProfileImage, setAppProfileImage] =
    useState<string | null>(null);

  const [storedAccounts, setStoredAccounts] = useState<StoredAccount[]>([]);
  const [switchAccountsOpen, setSwitchAccountsOpen] = useState(false);
  const [accountSwitching, setAccountSwitching] = useState(false);
  const [addAccountLoading, setAddAccountLoading] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [isConversationAtBottom, setIsConversationAtBottom] =
    useState(true);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const conversationRef = useRef<HTMLDivElement | null>(null);
  const messageMenuRef = useRef<HTMLDivElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const profileImageInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentPreviewUrlsRef = useRef<Set<string>>(new Set());
  const attachmentMediaRefs = useRef<Map<string, HTMLMediaElement>>(new Map());
  const attachmentUploadTasksRef = useRef<
    Map<string, InstanceType<typeof TusUpload>>
  >(new Map());
  const generationAbortRef = useRef<AbortController | null>(null);
  const pendingSwitchUidRef = useRef<string | null>(null);
  const greetingBadgeRef = useRef<SVGGElement | null>(null);
  const greetingBadgeAnimationRef = useRef<Animation | null>(null);
  const greetingBadgeStopFrameRef = useRef<number | null>(null);
  const greetingBadgeAngleRef = useRef(0);

  const navigateToView = (view: "chat" | "images" | "plugins" | "library" | "projects") => {
    const targetPaths: Record<typeof view, string> = {
      chat: "/chat",
      images: "/images",
      plugins: "/plugins",
      library: "/library",
      projects: "/projects",
    };
    const targetPath = targetPaths[view];
    setActiveView(view);

    if (window.location.pathname !== targetPath) {
      // Native History API keeps this a single-page view switch, without replacing the workspace.
      window.history.pushState({ ScessaAIView: view }, "", targetPath);
    }
  };

  const getGreetingBadgeAngle = () => {
    const badge = greetingBadgeRef.current;
    if (!badge) return greetingBadgeAngleRef.current;

    const transform = window.getComputedStyle(badge).transform;
    if (!transform || transform === "none") return greetingBadgeAngleRef.current;

    try {
      const matrix = new DOMMatrixReadOnly(transform);
      return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
    } catch {
      return greetingBadgeAngleRef.current;
    }
  };

  const startGreetingBadgeSpin = () => {
    const badge = greetingBadgeRef.current;
    if (!badge || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    if (greetingBadgeStopFrameRef.current !== null) {
      cancelAnimationFrame(greetingBadgeStopFrameRef.current);
      greetingBadgeStopFrameRef.current = null;
    }

    const runningAnimation = greetingBadgeAnimationRef.current;
    if (runningAnimation) {
      // Pointer re-entered while the badge was easing to a stop: resume smoothly.
      runningAnimation.playbackRate = 1;
      return;
    }

    const startAngle = greetingBadgeAngleRef.current;
    greetingBadgeAnimationRef.current = badge.animate(
      [
        { transform: `rotate(${startAngle}deg)` },
        { transform: `rotate(${startAngle + 360}deg)` },
      ],
      { duration: 3200, iterations: Infinity, easing: "linear" },
    );
  };

  const stopGreetingBadgeSpin = () => {
    const badge = greetingBadgeRef.current;
    const animation = greetingBadgeAnimationRef.current;
    if (!badge || !animation) return;

    if (greetingBadgeStopFrameRef.current !== null) {
      cancelAnimationFrame(greetingBadgeStopFrameRef.current);
    }

    let startedAt: number | null = null;
    const decelerationDuration = 1100;
    const initialRate = Math.max(0.01, animation.playbackRate || 1);

    const decelerate = (now: number) => {
      if (startedAt === null) startedAt = now;
      const progress = Math.min(1, (now - startedAt) / decelerationDuration);
      // Quadratic ease-out on angular velocity: it keeps moving, then gently settles.
      animation.playbackRate = initialRate * Math.pow(1 - progress, 2);

      if (progress < 1) {
        greetingBadgeStopFrameRef.current = requestAnimationFrame(decelerate);
        return;
      }

      const finalAngle = getGreetingBadgeAngle();
      greetingBadgeAngleRef.current = finalAngle;
      badge.style.transform = `rotate(${finalAngle}deg)`;
      animation.cancel();
      greetingBadgeAnimationRef.current = null;
      greetingBadgeStopFrameRef.current = null;
    };

    greetingBadgeStopFrameRef.current = requestAnimationFrame(decelerate);
  };

  useEffect(() => {
    return () => {
      if (greetingBadgeStopFrameRef.current !== null) {
        cancelAnimationFrame(greetingBadgeStopFrameRef.current);
      }
      greetingBadgeAnimationRef.current?.cancel();
      if (switchAccountCloseTimerRef.current) clearTimeout(switchAccountCloseTimerRef.current);
      if (profileHelpCloseTimerRef.current) clearTimeout(profileHelpCloseTimerRef.current);
    };
  }, []);

  const switchAccountCloseTimerRef =
    useRef<ReturnType<typeof setTimeout> | null>(null);
  const profileHelpCloseTimerRef =
    useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const savedAppName =
        localStorage.getItem(ACTIVE_AUTH_APP_STORAGE_KEY) || DEFAULT_AUTH_APP_NAME;
      const savedAuth = getAuthForAppName(savedAppName);
      setActiveAuthAppName(savedAppName);
      setActiveAuth(savedAuth);
    } catch (error) {
      console.error("Could not restore the active ScessaAI account session:", error);
      setActiveAuth(auth);
    } finally {
      setActiveAuthInitialized(true);
    }
  }, []);

  const remoteModelOptions: ModelOption[] = availableModels.map((model) => ({
    id: model.id,
    name: model.name || model.id,
    provider: getModelProvider(model),
    type: "model",
  }));

  const modelOptions = [...productModes, ...remoteModelOptions];

  const selectedModel =
    modelOptions.find((model) => model.id === selectedModelId) ??
    productModes[0];

  const normalizedModelSearch = modelSearch.trim().toLowerCase();

  const featuredRemoteModels = remoteModelOptions.filter((model) => {
    const pattern = FEATURED_MODEL_PATTERNS[model.provider];
    return Boolean(pattern && pattern.test(model.name));
  });

  const filteredProductModes = productModes.filter((model) =>
    [model.name, model.id, model.mode ?? "", model.provider].some((value) =>
      value.toLowerCase().includes(normalizedModelSearch),
    ),
  );

  const filteredRemoteModels = featuredRemoteModels.filter((model) => {
    if (!normalizedModelSearch) return true;
    const providerName = formatProviderName(model.provider);
    return [model.name, model.provider, providerName, model.id].some((value) =>
      value.toLowerCase().includes(normalizedModelSearch),
    );
  });

  const filteredSunoModels = SUNO_MODEL_OPTIONS.filter((model) =>
    [model.name, model.provider, model.id].some((value) =>
      value.toLowerCase().includes(normalizedModelSearch),
    ),
  );

  // --------------------------------------------------
  // Firebase authentication — observe the selected account's Auth instance
  // --------------------------------------------------

  useEffect(() => {
    if (!activeAuthInitialized) return;

    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    const roleSyncInFlight = new Set<string>();
    const roleSynced = new Set<string>();

    setAuthReady(false);

    const syncSupabaseRole = async (currentUser: User) => {
      const uid = currentUser.uid;
      if (roleSynced.has(uid) || roleSyncInFlight.has(uid)) return;

      roleSyncInFlight.add(uid);

      try {
        const firebaseToken = await getIdToken(currentUser);
        const response = await fetch(`${BACKEND_URL}/api/auth/supabase-role`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${firebaseToken}`,
            Accept: "application/json",
          },
        });

        const payload = await response.json().catch(() => null) as
          | {
              success?: boolean;
              role?: string;
              updated?: boolean;
              tokenRefreshRequired?: boolean;
              error?: string;
            }
          | null;

        if (!response.ok || !payload?.success || payload.role !== "authenticated") {
          throw new Error(
            payload?.error || `Supabase role setup failed (HTTP ${response.status}).`,
          );
        }

        if (payload.tokenRefreshRequired) {
          await getIdToken(currentUser, true);
        }

        roleSynced.add(uid);
      } catch (error) {
        console.error("Supabase authentication role sync failed:", error);
      } finally {
        roleSyncInFlight.delete(uid);
      }
    };

    void setPersistence(activeAuth, browserLocalPersistence)
      .then(() => {
        if (cancelled) return;

        unsubscribe = onAuthStateChanged(activeAuth, (currentUser) => {
          if (cancelled) return;

          setUser(currentUser);
          setAuthReady(true);

          if (currentUser) {
            if (pendingSwitchUidRef.current === currentUser.uid) {
              pendingSwitchUidRef.current = null;
              setAccountSwitching(false);
              setSwitchingAccountName("");
            }

            try {
              localStorage.setItem(ACTIVE_AUTH_APP_STORAGE_KEY, activeAuthAppName);
            } catch {
              // Firebase's own Auth persistence remains authoritative.
            }
            setLogoutLoading(false);
            setAddAccountLoading(false);

            // Restore this user's local workspace, not the previous account's chat.
            try {
              const rawWorkspace = localStorage.getItem(`scessa-workspace:${currentUser.uid}`);
              const workspace = rawWorkspace ? JSON.parse(rawWorkspace) as {
                messages?: ChatMessage[];
                recentChats?: RecentChat[];
                selectedModelId?: string;
                powerLevel?: PowerLevel;
              } : null;

              setMessages(Array.isArray(workspace?.messages) ? workspace.messages : []);
              setRecentChats(Array.isArray(workspace?.recentChats) ? workspace.recentChats : []);
              if (typeof workspace?.selectedModelId === "string") {
                setSelectedModelId(workspace.selectedModelId);
              }
              if ([0, 1, 2, 3].includes(workspace?.powerLevel as number)) {
                setPowerLevel(workspace!.powerLevel as PowerLevel);
              }
            } catch (error) {
              console.error("Could not restore this account's chat workspace:", error);
              setMessages([]);
              setRecentChats([]);
            }

            setIsConversationAtBottom(true);
            void syncSupabaseRole(currentUser);
          } else {
            setProfileMenuOpen(false);
            setSwitchAccountsOpen(false);
            setLogoutLoading(false);
            setAddAccountLoading(false);
            setMessages([]);
            setRecentChats([]);
          }
        });
      })
      .catch((error) => {
        console.error("Firebase auth initialization failed:", error);
        if (!cancelled) setAuthReady(true);
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [activeAuth, activeAuthAppName, activeAuthInitialized]);

  useEffect(() => {
    if (authReady) onWorkspaceReady();
  }, [authReady, onWorkspaceReady]);

  // Keep the current chat and recent-chat list separate for each signed-in account.
  useEffect(() => {
    if (!user) return;

    try {
      localStorage.setItem(
        `scessa-workspace:${user.uid}`,
        JSON.stringify({
          messages,
          recentChats,
          selectedModelId,
          powerLevel,
        }),
      );
    } catch (error) {
      console.error("Could not save this account's local chat workspace:", error);
    }
  }, [user?.uid, messages, recentChats, selectedModelId, powerLevel]);

  // --------------------------------------------------
  // Load only the selected providers' models
  // --------------------------------------------------

  useEffect(() => {
    const controller = new AbortController();

    async function loadCatalogue() {
      setModelCatalogueLoading(true);
      setModelCatalogueError("");

      try {
        const models = await fetchAllowedModels(controller.signal);

        if (!controller.signal.aborted) {
          setAvailableModels(models);
        }
      } catch (error) {
        if (controller.signal.aborted) return;

        setModelCatalogueError(
          error instanceof Error
            ? error.message
            : "Unable to load the AI model catalogue.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setModelCatalogueLoading(false);
        }
      }
    }

    void loadCatalogue();

    return () => controller.abort();
  }, []);

  const retryModelCatalogue = async () => {
    setModelCatalogueLoading(true);
    setModelCatalogueError("");

    try {
      const models = await fetchAllowedModels();
      setAvailableModels(models);
    } catch (error) {
      setModelCatalogueError(
        error instanceof Error
          ? error.message
          : "Unable to load the AI model catalogue.",
      );
    } finally {
      setModelCatalogueLoading(false);
    }
  };

  // --------------------------------------------------
  // Previously added accounts
  // --------------------------------------------------

  useEffect(() => {
    try {
      const raw = localStorage.getItem("scessa-added-accounts");
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const validAccounts = Array.isArray(parsed)
        ? parsed.filter(
            (entry): entry is StoredAccount =>
              Boolean(entry) &&
              typeof entry === "object" &&
              typeof (entry as StoredAccount).uid === "string" &&
              Boolean((entry as StoredAccount).uid),
          )
        : [];
      const uniqueAccounts = Array.from(
        new Map(validAccounts.map((account) => [account.uid, account])).values(),
      ).slice(0, MAX_ACCOUNT_SESSIONS);

      setStoredAccounts(uniqueAccounts);
      localStorage.setItem("scessa-added-accounts", JSON.stringify(uniqueAccounts));

      // Do not import old registries again; the account-session reset removes them.
      localStorage.removeItem("c-added-accounts");
      localStorage.removeItem("clerk-added-accounts");
    } catch {
      setStoredAccounts([]);
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setAppProfileImage(null);
      return;
    }

    try {
      setAppProfileImage(
        localStorage.getItem(`scessa-app-profile-image:${user.uid}`),
      );
    } catch {
      setAppProfileImage(null);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const provider = user.providerData.find(
      (item) =>
        item.providerId !== "password" &&
        item.providerId !== "firebase",
    );

    const account: StoredAccount = {
      uid: user.uid,
      providerId: provider?.providerId ?? "password",
      displayName: user.displayName ?? "ScessaAI user",
      email: user.email ?? "",
      photoURL: user.photoURL ?? provider?.photoURL ?? null,
      authAppName: activeAuthAppName,
    };

    setStoredAccounts((previous) => {
      const next = [
        account,
        ...previous.filter((item) => item.uid !== account.uid),
      ].slice(0, MAX_ACCOUNT_SESSIONS);

      try {
        localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
      } catch {
        // Keep the current account available during this session.
      }

      return next;
    });
  }, [user, activeAuthAppName]);

  // --------------------------------------------------
  // Close popovers when clicking outside
  // --------------------------------------------------

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) return;

      if (
        messageMenuRef.current &&
        !messageMenuRef.current.contains(target)
      ) {
        setMessageMenuOpen(false);
      }

      if (
        plusMenuRef.current &&
        !plusMenuRef.current.contains(target)
      ) {
        setPlusMenuOpen(false);
      }

      if (
        modelMenuRef.current &&
        !modelMenuRef.current.contains(target)
      ) {
        setModelMenuOpen(false);
      }

      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(target)
      ) {
        setProfileMenuOpen(false);
        setProfileHelpOpen(false);
        setSwitchAccountsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, []);

  // --------------------------------------------------
  // Composer sizing — preserved
  // --------------------------------------------------

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const lineHeight = 20;
    const twoLineHeight = lineHeight * 2;
    const maximumTextHeight = lineHeight * 5;

    textarea.style.height = "0px";

    const measuredHeight = Math.max(textarea.scrollHeight, lineHeight);

    const nextTextHeight = Math.min(
      Math.max(measuredHeight, twoLineHeight),
      maximumTextHeight,
    );

    textarea.style.height = `${nextTextHeight}px`;
    setComposerTextHeight(nextTextHeight);

    textarea.style.overflowY =
      measuredHeight > maximumTextHeight ? "auto" : "hidden";

    textarea.scrollTop =
      measuredHeight > maximumTextHeight ? textarea.scrollHeight : 0;
  }, [input]);

  useEffect(() => {
    if (messages.length === 0 || !isConversationAtBottom) return;

    requestAnimationFrame(() => {
      const conversation = conversationRef.current;
      if (!conversation) return;

      conversation.scrollTo({
        top: conversation.scrollHeight,
        behavior: "smooth",
      });
    });
  }, [messages, isGenerating, isConversationAtBottom]);

  const handleConversationScroll = () => {
    const conversation = conversationRef.current;
    if (!conversation) return;

    const distanceFromBottom =
      conversation.scrollHeight -
      conversation.scrollTop -
      conversation.clientHeight;

    setIsConversationAtBottom(distanceFromBottom <= 30);
  };

  const scrollConversationToBottom = (
    behavior: ScrollBehavior = "smooth",
  ) => {
    const conversation = conversationRef.current;
    if (!conversation) return;

    conversation.scrollTo({
      top: conversation.scrollHeight,
      behavior,
    });

    setIsConversationAtBottom(true);
  };

  const handlePlusMenuItem = (item: (typeof plusMenuItems)[number]) => {
    if (!user) {
      router.push("/login");
      setPlusMenuOpen(false);
      return;
    }

    if (item.kind === "files-images") {
      setPlusMenuOpen(false);
      filesInputRef.current?.click();
      return;
    }

    setSelectedPlusOptions((previous) =>
      previous.includes(item.label)
        ? previous.filter((option) => option !== item.label)
        : [...previous, item.label],
    );
    setPlusMenuOpen(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const revokeAttachmentPreview = (attachment: ComposerAttachment) => {
    if (!attachment.previewUrl) return;
    URL.revokeObjectURL(attachment.previewUrl);
    attachmentPreviewUrlsRef.current.delete(attachment.previewUrl);
  };

  const deleteStoredAttachment = async (
    storagePath: string,
    attachmentOwner: User | null = user,
  ) => {
    if (
      !attachmentOwner ||
      !storagePath.startsWith(`${attachmentOwner.uid}/chat-uploads/`)
    ) {
      return;
    }

    try {
      await deleteSupabaseChatAttachment(attachmentOwner, storagePath);
    } catch (error) {
      console.error(
        "Could not delete uploaded attachment:",
        getStorageUploadErrorMessage(error),
      );
    }
  };

  const cancelAttachmentUpload = (attachmentId: string) => {
    const task = attachmentUploadTasksRef.current.get(attachmentId);
    if (!task) return;

    attachmentUploadTasksRef.current.delete(attachmentId);
    void task.abort(true).catch((error) => {
      console.warn("Could not terminate the resumable upload:", error);
    });
  };

  const clearSelectedAttachments = () => {
    attachmentUploadTasksRef.current.forEach((task) => {
      void task.abort(true).catch(() => undefined);
    });
    attachmentUploadTasksRef.current.clear();
    attachmentMediaRefs.current.forEach((media) => {
      media.pause();
      media.currentTime = 0;
    });
    attachmentMediaRefs.current.clear();
    setPlayingAttachmentId(null);
    selectedAttachments.forEach((attachment) => {
      revokeAttachmentPreview(attachment);
      if (attachment.ready && attachment.storagePath) {
        void deleteStoredAttachment(attachment.storagePath, attachment.ownerUser);
      }
    });
    setSelectedAttachments([]);
  };

  const removeSelectedAttachment = (attachmentId: string) => {
    const attachment = selectedAttachments.find((item) => item.id === attachmentId);

    // Remove the active task first so a late TUS callback cannot update a removed card.
    cancelAttachmentUpload(attachmentId);

    if (attachment) {
      revokeAttachmentPreview(attachment);
      if (attachment.ready && attachment.storagePath) {
        void deleteStoredAttachment(attachment.storagePath, attachment.ownerUser);
      }
    }

    const media = attachmentMediaRefs.current.get(attachmentId);
    if (media) {
      media.pause();
      media.currentTime = 0;
      attachmentMediaRefs.current.delete(attachmentId);
    }
    setPlayingAttachmentId((previous) => previous === attachmentId ? null : previous);
    setSelectedAttachments((previous) => previous.filter((item) => item.id !== attachmentId));
  };

  const toggleAttachmentPlayback = (attachmentId: string) => {
    const media = attachmentMediaRefs.current.get(attachmentId);
    if (!media) return;

    if (!media.paused && !media.ended) {
      media.pause();
      return;
    }

    attachmentMediaRefs.current.forEach((otherMedia, otherId) => {
      if (otherId !== attachmentId) otherMedia.pause();
    });

    void media.play().catch(() => {
      setPlayingAttachmentId((previous) => previous === attachmentId ? null : previous);
    });
  };

  useEffect(() => {
    return () => {
      attachmentUploadTasksRef.current.forEach((task) => {
        void task.abort(true).catch(() => undefined);
      });
      attachmentUploadTasksRef.current.clear();
      attachmentPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      attachmentPreviewUrlsRef.current.clear();
    };
  }, []);

  const updateAttachmentProgress = (attachmentId: string, progress: number, ready = false, storagePath?: string) => {
    setSelectedAttachments((previous) => previous.map((attachment) =>
      attachment.id === attachmentId
        ? {
            ...attachment,
            progress: Math.min(100, Math.max(0, progress)),
            ready,
            uploadFailed: false,
            uploadError: undefined,
            ...(storagePath ? { storagePath } : {}),
          }
        : attachment,
    ));
  };

  const markAttachmentUploadFailed = (attachmentId: string, message: string) => {
    setSelectedAttachments((previous) => previous.map((attachment) =>
      attachment.id === attachmentId
        ? { ...attachment, ready: false, uploadFailed: true, uploadError: message }
        : attachment,
    ));
  };

  const uploadAttachmentWithProgress = async (
    file: File,
    attachmentId: string,
    existingStoragePath?: string,
  ) => {
    if (!user) {
      router.push("/login");
      markAttachmentUploadFailed(attachmentId, "Sign in before uploading files.");
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      markAttachmentUploadFailed(attachmentId, "This file is larger than the 50 MB upload limit.");
      return;
    }

    let storagePath = existingStoragePath;
    const ownedPrefix = `${user.uid}/chat-uploads/`;

    if (storagePath && !storagePath.startsWith(ownedPrefix)) {
      markAttachmentUploadFailed(
        attachmentId,
        "This attachment belongs to a different account. Remove it and add it again.",
      );
      return;
    }

    if (!storagePath) {
      const safeFileName = file.name
        .replace(/[\\/]/g, "_")
        .replace(/[^a-zA-Z0-9._ ()-]/g, "_")
        .slice(0, 120) || "file";
      const uniqueId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      storagePath = `${user.uid}/chat-uploads/${uniqueId}-${safeFileName}`;
    }

    const resolvedStoragePath = storagePath;

    cancelAttachmentUpload(attachmentId);
    updateAttachmentProgress(attachmentId, 0, false, resolvedStoragePath);

    let uploadTask: InstanceType<typeof TusUpload> | null = null;

    try {
      const { endpoint, publishableKey, bucket } = getSupabaseStorageConfig();

      // This also assigns/refreshes the Firebase `role: authenticated` claim
      // before the first TUS request reaches Supabase.
      await getSupabaseAccessToken(user);

      uploadTask = new TusUpload(file, {
        endpoint,
        retryDelays: [0, 3000, 5000, 10000, 20000],
        headers: {
          apikey: publishableKey,
        },
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        chunkSize: 6 * 1024 * 1024,
        metadata: {
          bucketName: bucket,
          objectName: resolvedStoragePath,
          contentType: file.type || "application/octet-stream",
          cacheControl: "3600",
          metadata: JSON.stringify({
            ownerUid: user.uid,
            originalName: file.name.slice(0, 180),
          }),
        },
        onBeforeRequest: async (request) => {
          const token = await getSupabaseAccessToken(user);
          request.setHeader("authorization", `Bearer ${token}`);
          request.setHeader("apikey", publishableKey);
        },
        onProgress: (bytesUploaded, bytesTotal) => {
          if (bytesTotal <= 0) return;

          // Reserve 100% for the completed TUS upload plus metadata insert.
          const percentage = Math.min(
            99,
            Math.ceil((bytesUploaded / bytesTotal) * 100),
          );
          updateAttachmentProgress(attachmentId, percentage, false, resolvedStoragePath);
        },
        onError: (error) => {
          if (attachmentUploadTasksRef.current.get(attachmentId) !== uploadTask) {
            return;
          }

          attachmentUploadTasksRef.current.delete(attachmentId);

          if (error.name === "AbortError") return;

          markAttachmentUploadFailed(
            attachmentId,
            getStorageUploadErrorMessage(error),
          );
        },
        onSuccess: () => {
          void (async () => {
            try {
              const supabase = getSupabaseClient(user);
              const { error } = await supabase.from("chat_attachments").insert({
                user_id: user.uid,
                storage_path: resolvedStoragePath,
                original_name: file.name.slice(0, 180),
                content_type: file.type || "application/octet-stream",
                size_bytes: file.size,
              });

              if (error) throw error;

              // The card may have been removed while the metadata insert was in flight.
              if (attachmentUploadTasksRef.current.get(attachmentId) !== uploadTask) {
                await deleteSupabaseChatAttachment(user, resolvedStoragePath);
                return;
              }

              attachmentUploadTasksRef.current.delete(attachmentId);
              updateAttachmentProgress(attachmentId, 100, true, resolvedStoragePath);
            } catch (error) {
              if (attachmentUploadTasksRef.current.get(attachmentId) !== uploadTask) {
                try {
                  await deleteSupabaseChatAttachment(user, resolvedStoragePath);
                } catch (cleanupError) {
                  console.error(
                    "Could not clean up a removed attachment:",
                    getStorageUploadErrorMessage(cleanupError),
                  );
                }
                return;
              }

              attachmentUploadTasksRef.current.delete(attachmentId);

              try {
                await deleteSupabaseChatAttachment(user, resolvedStoragePath);
              } catch (cleanupError) {
                console.error(
                  "Could not clean up an attachment after metadata failure:",
                  getStorageUploadErrorMessage(cleanupError),
                );
              }

              markAttachmentUploadFailed(
                attachmentId,
                getStorageUploadErrorMessage(error),
              );
            }
          })();
        },
      });

      attachmentUploadTasksRef.current.set(attachmentId, uploadTask);

      const previousUploads = await uploadTask.findPreviousUploads();

      // The user may have removed the card while tus-js-client checked resumable sessions.
      if (attachmentUploadTasksRef.current.get(attachmentId) !== uploadTask) {
        return;
      }

      // Do not resume a previous selection of the same file into a different object path.
      const matchingPreviousUpload = previousUploads.find((previousUpload) =>
        previousUpload.metadata?.bucketName === bucket &&
        previousUpload.metadata?.objectName === resolvedStoragePath
      );

      if (matchingPreviousUpload) {
        uploadTask.resumeFromPreviousUpload(matchingPreviousUpload);
      }

      uploadTask.start();
    } catch (error) {
      if (
        uploadTask &&
        attachmentUploadTasksRef.current.get(attachmentId) !== uploadTask
      ) {
        return;
      }

      if (uploadTask) {
        attachmentUploadTasksRef.current.delete(attachmentId);
      }

      markAttachmentUploadFailed(
        attachmentId,
        getStorageUploadErrorMessage(error),
      );
    }
  };

  const addAttachmentFiles = (
    files: File[],
    attachmentOwner: User | null = user,
  ) => {
    if (!attachmentOwner) {
      router.push("/login");
      return;
    }

    if (!files.length) return;

    const additions = files.map((file) => {
      const kind = getAttachmentIconKind(file);
      const needsMediaPreview = kind === "image" || kind === "audio" || kind === "video";
      const previewUrl = needsMediaPreview ? URL.createObjectURL(file) : undefined;
      if (previewUrl) attachmentPreviewUrlsRef.current.add(previewUrl);

      const safeFileName = file.name
        .replace(/[\\/]/g, "_")
        .replace(/[^a-zA-Z0-9._ ()-]/g, "_")
        .slice(0, 120) || "file";
      const uniqueId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storagePath = `${attachmentOwner.uid}/chat-uploads/${uniqueId}-${safeFileName}`;

      return {
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl,
        progress: 0,
        ready: false,
        storagePath,
        ownerUser: attachmentOwner,
      } satisfies ComposerAttachment;
    });

    setSelectedAttachments((previous) => [...previous, ...additions]);
    requestAnimationFrame(() => textareaRef.current?.focus());
    additions.forEach((attachment) => {
      void uploadAttachmentWithProgress(
        attachment.file,
        attachment.id,
        attachment.storagePath,
      );
    });
  };

  const handleAttachmentSelection = (event: ChangeEvent<HTMLInputElement>) => {
    addAttachmentFiles(Array.from(event.currentTarget.files ?? []));
    event.currentTarget.value = "";
  };

  const hasFilesInTransfer = (dataTransfer: DataTransfer) =>
    Array.from(dataTransfer.types ?? []).includes("Files") ||
    Array.from(dataTransfer.items ?? []).some((item) => item.kind === "file");

  const handleAppDragEnter = (event: ReactDragEvent<HTMLElement>) => {
    if (!hasFilesInTransfer(event.dataTransfer)) return;
    event.preventDefault();
    setIsFileDragActive(true);
  };

  const handleAppDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!hasFilesInTransfer(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!isFileDragActive) setIsFileDragActive(true);
  };

  const handleAppDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) {
      return;
    }

    setIsFileDragActive(false);
  };

  const handleAppDrop = (event: ReactDragEvent<HTMLElement>) => {
    const droppedFiles = Array.from(event.dataTransfer.files ?? []);
    if (!hasFilesInTransfer(event.dataTransfer) && droppedFiles.length === 0) return;

    event.preventDefault();
    setIsFileDragActive(false);
    addAttachmentFiles(droppedFiles);
  };

  // --------------------------------------------------
  // Chat operations
  // --------------------------------------------------

  const cancelActiveGeneration = () => {
    generationAbortRef.current?.abort();
    generationAbortRef.current = null;
  };

  const handleNewChat = () => {
    navigateToView("chat");
    cancelActiveGeneration();

    setMessages([]);
    setInput("");
    setSelectedPlusOptions([]);
    clearSelectedAttachments();
    setIsGenerating(false);
    setVoiceActive(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
    setProfileMenuOpen(false);
    setSwitchAccountsOpen(false);
    setGreeting((previous) => getRandomGreeting(previous));
    setIsConversationAtBottom(true);

    requestAnimationFrame(() => {
      conversationRef.current?.scrollTo({
        top: 0,
        behavior: "smooth",
      });

      textareaRef.current?.focus();
    });
  };

  const handleDeleteChat = () => {
    cancelActiveGeneration();

    setMessages([]);
    setInput("");
    setSelectedPlusOptions([]);
    clearSelectedAttachments();
    setIsGenerating(false);
    setMessageMenuOpen(false);
    setIsConversationAtBottom(true);
  };

  const handleSendMessage = async () => {
    const rawText = input.trim();
    const activePlusOptions = [...selectedPlusOptions];
    const studyMode = activePlusOptions.includes("Study Mode");
    const deepResearch = activePlusOptions.includes("Deep Research");

    if (isGenerating) return;

    if (!user) {
      router.push("/login");
      return;
    }

    const attachmentsForThisUser = selectedAttachments.filter(
      (attachment) => attachment.ownerUser.uid === user.uid,
    );
    const attachmentsFromAnotherAccount = selectedAttachments.some(
      (attachment) => attachment.ownerUser.uid !== user.uid,
    );

    if (attachmentsFromAnotherAccount) {
      setMessages((previous) => [
        ...previous,
        {
          id: Date.now(),
          role: "assistant",
          text: "These attachments belong to another signed-in account. Remove them and attach the files again with the active account.",
        },
      ]);
      return;
    }

    if (selectedAttachments.some((attachment) => !attachment.ready || !attachment.storagePath)) {
      setMessages((previous) => [
        ...previous,
        {
          id: Date.now(),
          role: "assistant",
          text: "Wait for every attachment to finish uploading before sending your message. Retry any failed upload first.",
        },
      ]);
      return;
    }

    if (!rawText && attachmentsForThisUser.length === 0) return;

    const attachmentNames = attachmentsForThisUser.map((item) => item.file.name);
    const promptText = rawText || (
      attachmentNames.length === 1
        ? `Please review the attached file: ${attachmentNames[0]}.`
        : `Please review these attached files: ${attachmentNames.join(", ")}.`
    );
    const optionMentions = activePlusOptions.map((option) => `@${option}`).join(" ");
    const text = optionMentions ? `${optionMentions}\n\n${promptText}` : promptText;

    const selectedOption =
      modelOptions.find((model) => model.id === selectedModelId) ??
      productModes[0];

    const controller = new AbortController();
    generationAbortRef.current = controller;

    const previousMessages = messages;
    const userMessage: ChatMessage = {
      id: Date.now(),
      role: "user",
      text,
    };

    if (previousMessages.length === 0) {
      const titleSource = rawText || attachmentNames.join(", ") || "New chat";
      setRecentChats((previous) => [
        {
          id: userMessage.id,
          title: titleSource.length > 42 ? `${titleSource.slice(0, 42)}...` : titleSource,
          group: "Today",
        },
        ...previous,
      ]);
    }

    setMessages((previous) => [...previous, userMessage]);
    setInput("");
    setSelectedPlusOptions([]);
    setIsGenerating(true);
    setVoiceActive(false);
    setIsConversationAtBottom(true);

    requestAnimationFrame(() => scrollConversationToBottom());

    try {
      const token = await getIdToken(user);

      // Issue short-lived signed URLs only at send time. The bucket stays private;
      // the backend validates each URL's project, bucket, and owner UID again.
      const supabase = getSupabaseClient(user);
      const signedAttachments = await Promise.all(
        attachmentsForThisUser.map(async (attachment) => {
          const storagePath = attachment.storagePath;
          if (!storagePath) {
            throw new Error(`The uploaded path for ${attachment.file.name} is missing.`);
          }

          const { data, error } = await supabase.storage
            .from(CHAT_ATTACHMENTS_BUCKET)
            .createSignedUrl(storagePath, 600);

          if (error || !data?.signedUrl) {
            throw new Error(
              `Could not prepare ${attachment.file.name} for AI access: ${error?.message || "signed URL was not returned"}`,
            );
          }

          return {
            storagePath,
            name: attachment.file.name,
            contentType: attachment.file.type || "application/octet-stream",
            sizeBytes: attachment.file.size,
            signedUrl: data.signedUrl,
          };
        }),
      );

      const chatHistory = [...previousMessages, userMessage]
        .slice(-20)
        .map((message) => ({
          role: message.role,
          content: message.text,
        }));

      const sharedRequestFields = {
        messages: chatHistory,
        attachments: signedAttachments,
        powerLevel,
        studyMode,
        deepResearch,
        activeTools: activePlusOptions.filter(
          (option) => option !== "Study Mode" && option !== "Deep Research",
        ),
      };

      const requestBody =
        selectedOption.type === "mode"
          ? { mode: selectedOption.mode, ...sharedRequestFields }
          : { model: selectedOption.id, ...sharedRequestFields };

      const response = await fetch(`${BACKEND_URL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      let payload: {
        success?: boolean;
        reply?: string;
        error?: string;
      };

      try {
        payload = await response.json();
      } catch {
        throw new Error("The backend returned an invalid response.");
      }

      if (!response.ok || !payload.success) {
        throw new Error(
          payload.error ||
            `The request could not be completed (HTTP ${response.status}).`,
        );
      }

      if (typeof payload.reply !== "string" || !payload.reply.trim()) {
        throw new Error("The AI returned an empty response.");
      }

      if (controller.signal.aborted) return;

      setMessages((previous) => [
        ...previous,
        {
          id: Date.now() + 1,
          role: "assistant",
          text: payload.reply as string,
        },
      ]);
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        return;
      }

      const errorText =
        error instanceof Error
          ? error.message
          : "Unable to connect to ScessaAI.";

      setMessages((previous) => [
        ...previous,
        {
          id: Date.now() + 1,
          role: "assistant",
          text: `Request failed: ${errorText}`,
        },
      ]);
    } finally {
      if (generationAbortRef.current === controller) {
        generationAbortRef.current = null;
        setIsGenerating(false);
      }
    }
  };

  const handlePauseGeneration = () => {
    cancelActiveGeneration();
    setIsGenerating(false);
  };

  const handleMultiaction = () => {
    if (isGenerating) {
      handlePauseGeneration();
      return;
    }

    if (input.trim()) {
      void handleSendMessage();
      return;
    }

    if (!user) {
      router.push("/login");
      return;
    }

    setVoiceActive((previous) => !previous);
  };

  const handleInputChange = (
    event: ChangeEvent<HTMLTextAreaElement>,
  ) => {
    setInput(event.target.value);
  };

  const handleTextareaKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();

      if (input.trim() && !isGenerating) {
        void handleSendMessage();
      }
    }
  };

  const handleConversationWheel = (
    event: WheelEvent<HTMLDivElement>,
  ) => {
    event.stopPropagation();
  };

  // --------------------------------------------------
  // Profile photo
  // --------------------------------------------------

  const accountPhotoURL =
    user?.photoURL ??
    user?.providerData.find((provider) => provider.photoURL)?.photoURL ??
    null;

  const displayedProfileImage = appProfileImage ?? accountPhotoURL;

  const profileFallback =
    user?.displayName?.trim()?.charAt(0) ||
    user?.email?.trim()?.charAt(0) ||
    "U";

  const handleProfileImageChange = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];

    if (!file || !user) return;

    if (!file.type.startsWith("image/")) {
      event.target.value = "";
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== "string") return;

      try {
        localStorage.setItem(
          `scessa-app-profile-image:${user.uid}`,
          reader.result,
        );

        setAppProfileImage(reader.result);
      } catch {
        console.error("Unable to save profile photo locally.");
      }

      event.target.value = "";
    };

    reader.readAsDataURL(file);
  };

  const handleRemoveAppProfileImage = () => {
    if (!user) return;

    try {
      localStorage.removeItem(`scessa-app-profile-image:${user.uid}`);
    } catch {
      // Continue using the account photo in this session.
    }

    setAppProfileImage(null);
  };

  // --------------------------------------------------
  // Account switching — restore a separate persisted Firebase Auth session
  // before changing the active workspace. Backend APIs verify each account
  // independently through that account's own Firebase ID token.
  // --------------------------------------------------

  const handleSwitchAccount = async (account: StoredAccount) => {
    if (accountSwitching || logoutLoading || addAccountLoading) return;

    if (account.uid === user?.uid) {
      setSwitchAccountsOpen(false);
      setAccountSwitchError("");
      return;
    }

    // Older account entries may belong to the default Firebase Auth app.
    // Keep that session mapping when it matches, rather than inventing a
    // different named app and accidentally losing the user's saved session.
    const appName = account.authAppName || (
      auth.currentUser?.uid === account.uid
        ? DEFAULT_AUTH_APP_NAME
        : createAccountAuthAppName(account.uid)
    );

    try {
      setAccountSwitchError("");
      setAccountSwitching(true);
      setSwitchingAccountName(account.displayName || account.email || "your account");
      setSwitchAccountsOpen(false);
      setProfileMenuOpen(false);
      setMessageMenuOpen(false);
      setPlusMenuOpen(false);
      setModelMenuOpen(false);

      const targetAuth = getAuthForAppName(appName);
      await setPersistence(targetAuth, browserLocalPersistence);
      const targetUser = await waitForInitialAuthUser(targetAuth);

      if (!targetUser || targetUser.uid !== account.uid) {
        // A profile row is not proof of an authenticated session. Do not open
        // the Login Sheet just because the user clicked Switch Account. The
        // user can explicitly use Add account once to establish this device's
        // independent Firebase session.
        setAccountSwitching(false);
        setSwitchingAccountName("");
        setAccountSwitchError(
          `${account.displayName || account.email || "This account"} has no saved sign-in session on this device. Select Add account once to connect it; future switches will be direct.`,
        );
        setProfileMenuOpen(true);
        setSwitchAccountsOpen(true);
        return;
      }

      // Verify that Firebase can still refresh this independent account session.
      // Every backend request is then authenticated with this account's own ID token;
      // no separate account-switch endpoint is required on the backend.
      await getIdToken(targetUser, true);

      // Persist the exact Auth app name with this account so the next browser
      // visit restores the same independent Firebase session.
      const updatedAccount: StoredAccount = { ...account, authAppName: appName };
      setStoredAccounts((previous) => {
        const next = [
          updatedAccount,
          ...previous.filter((item) => item.uid !== account.uid),
        ];
        try {
          localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
        } catch {
          // Firebase Auth persistence remains authoritative for sign-in state.
        }
        return next;
      });

      pendingSwitchUidRef.current = targetUser.uid;
      localStorage.setItem(ACTIVE_AUTH_APP_STORAGE_KEY, appName);
      setActiveAuthAppName(appName);
      setActiveAuth(targetAuth);

      // Do not close the arc loader on a timer. The active Auth observer above
      // closes it only after React receives the selected account's real user.
    } catch (error) {
      console.error("ScessaAI account switch failed:", error);
      pendingSwitchUidRef.current = null;
      setAccountSwitching(false);
      setSwitchingAccountName("");
      setAccountSwitchError(
        error instanceof Error
          ? error.message
          : "Could not switch accounts. Please try again.",
      );
      setProfileMenuOpen(true);
      setSwitchAccountsOpen(true);
    }
  };

  const handleRemoveAccount = async (account: StoredAccount) => {
    if (account.uid === user?.uid || accountSwitching || logoutLoading || addAccountLoading) {
      return;
    }

    setAccountSwitchError("");
    try {
      const appName = account.authAppName || (
        auth.currentUser?.uid === account.uid
          ? DEFAULT_AUTH_APP_NAME
          : createAccountAuthAppName(account.uid)
      );
      const accountAuth = getAuthForAppName(appName);
      const sessionUser = await waitForInitialAuthUser(accountAuth);

      // Only sign out the matching saved account; never sign out a different UID.
      if (sessionUser?.uid === account.uid) {
        await signOut(accountAuth);
      }

      setStoredAccounts((previous) => {
        const next = previous.filter((item) => item.uid !== account.uid);
        try {
          localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
        } catch {
          // The account is removed from the current in-memory switcher as well.
        }
        return next;
      });
    } catch (error) {
      console.error("Could not remove the saved ScessaAI account session:", error);
      setAccountSwitchError(
        error instanceof Error
          ? error.message
          : "Could not remove this account session. Please try again.",
      );
    }
  };

  const handleAddAccount = async () => {
    if (addAccountLoading || logoutLoading || accountSwitching) return;

    const knownAccountIds = new Set(storedAccounts.map((entry) => entry.uid));
    if (user?.uid) knownAccountIds.add(user.uid);
    if (knownAccountIds.size >= MAX_ACCOUNT_SESSIONS) {
      setAccountSwitchError("You can keep up to two accounts. Remove a saved account before adding another.");
      setProfileMenuOpen(true);
      setSwitchAccountsOpen(true);
      return;
    }

    setAccountSwitchError("");
    setAddAccountLoading(true);
    setSwitchAccountsOpen(false);
    setProfileMenuOpen(false);
    setProfileHelpOpen(false);

    try {
      const appName = createAccountAuthAppName();
      const accountAuth = getAuthForAppName(appName);
      await setPersistence(accountAuth, browserLocalPersistence);

      // The root opening flow reads this name and opens the full-page login UI
      // on a separate Firebase Auth instance; the current account stays signed in.
      sessionStorage.setItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY, appName);
      router.push("/login?addAccount=1");
    } catch (error) {
      console.error("Could not prepare an additional account session:", error);
      setAccountSwitchError("Could not prepare another account. Please try again.");
      setProfileMenuOpen(true);
      setSwitchAccountsOpen(true);
    } finally {
      setAddAccountLoading(false);
    }
  };

  const handleLogout = async () => {
    if (!user || logoutLoading || addAccountLoading || accountSwitching) return;

    setLogoutLoading(true);
    setSwitchAccountsOpen(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);

    try {
      await signOut(activeAuth);
      setStoredAccounts((previous) => {
        const next = previous.filter((item) => item.uid !== user.uid);
        try {
          localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
        } catch {
          // Firebase has already signed out the selected account.
        }
        return next;
      });
      // Only the selected account is signed out; a second saved session remains.
      // Tell the app-level opening flow to display the dedicated Login route.
      window.dispatchEvent(
        new CustomEvent("scessaai:logout", {
          detail: { authAppName: activeAuthAppName },
        }),
      );
    } catch (error) {
      console.error("Logout failed:", error);
      setLogoutLoading(false);
    }
  };

  const openSettingsAt = (section: string) => {
    const sectionSlug = section
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    setSidebarOpen(false);
    setProfileHelpOpen(false);
    setProfileMenuOpen(false);
    setSwitchAccountsOpen(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
    try {
      sessionStorage.setItem("scessaai-settings-opened-from-chat", "1");
    } catch {
      // The settings page still has its normal /chat navigation fallback.
    }

    router.push(`/settings/${sectionSlug || "personalisation"}`);
  };

  const openSettings = () => openSettingsAt("Personalisation");
  const openStorageSettings = () => openSettingsAt("Storage");

  const openSwitchAccounts = () => {
    if (switchAccountCloseTimerRef.current) {
      clearTimeout(switchAccountCloseTimerRef.current);
      switchAccountCloseTimerRef.current = null;
    }

    setSwitchAccountsOpen(true);
  };

  const scheduleCloseSwitchAccounts = () => {
    if (switchAccountCloseTimerRef.current) {
      clearTimeout(switchAccountCloseTimerRef.current);
    }

    switchAccountCloseTimerRef.current = setTimeout(() => {
      setSwitchAccountsOpen(false);
      switchAccountCloseTimerRef.current = null;
    }, 180);
  };

  const openProfileHelp = () => {
    if (profileHelpCloseTimerRef.current) {
      clearTimeout(profileHelpCloseTimerRef.current);
      profileHelpCloseTimerRef.current = null;
    }
    setSwitchAccountsOpen(false);
    setProfileHelpOpen(true);
  };

  const scheduleCloseProfileHelp = () => {
    if (profileHelpCloseTimerRef.current) {
      clearTimeout(profileHelpCloseTimerRef.current);
    }
    profileHelpCloseTimerRef.current = setTimeout(() => {
      setProfileHelpOpen(false);
      profileHelpCloseTimerRef.current = null;
    }, 180);
  };

  const actionState: "waveform" | "send" | "pause" =
    isGenerating
      ? "pause"
      : input.trim()
        ? "send"
        : "waveform";

  return (
    <main
      data-scessaai-appearance={appearance}
      className={`scessaai-app-root h-screen w-full overflow-hidden font-sans font-normal antialiased [&_button]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_input[type=range]]:cursor-pointer ${appearance === "dark" ? "bg-[#09090b] text-[#f4f4f5]" : "bg-white text-black"}`}
      style={{ backgroundColor: appearance === "dark" ? "#09090b" : "#ffffff", color: appearance === "dark" ? "#f4f4f5" : "#171717" }}
      onDragEnter={handleAppDragEnter}
      onDragOver={handleAppDragOver}
      onDragLeave={handleAppDragLeave}
      onDrop={handleAppDrop}
    >
      <NotificationHost />

      {isFileDragActive && (
        <div className="pointer-events-none fixed inset-0 z-[240] flex items-center justify-center p-3 sm:p-5">
          <div className="scessaai-file-drop-overlay absolute inset-0" aria-hidden="true" />
          <div className="scessaai-file-drop-frame absolute inset-3 rounded-[24px] sm:inset-5 sm:rounded-[30px]" aria-hidden="true" />
          <div
            role="status"
            aria-live="polite"
            className="scessaai-file-drop-content relative flex max-w-[min(92vw,520px)] flex-col items-center rounded-[28px] px-8 py-9 text-center"
          >
            <div
              className="scessaai-file-drop-icon-cluster relative mb-6 h-[112px] w-[218px]"
              aria-hidden="true"
            >
              {/* Left tile: image card, tilted outward to the left. */}
              <span className="scessaai-file-drop-tile scessaai-file-drop-tile-image absolute left-[20px] top-[24px] z-10 flex h-[62px] w-[62px] items-center justify-center rounded-[19px]">
                <svg viewBox="0 0 24 24" fill="none" className="h-[31px] w-[31px]">
                  <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="3" stroke="currentColor" strokeWidth="1.65" />
                  <circle cx="9" cy="9" r="1.7" fill="currentColor" />
                  <path d="m5.5 17 4.6-4.6a1.8 1.8 0 0 1 2.55 0L15 14.75l1.35-1.35a1.8 1.8 0 0 1 2.55 0l1.1 1.1" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>

              {/* Right tile: folder card, tilted outward to the right. */}
              <span className="scessaai-file-drop-tile scessaai-file-drop-tile-folder absolute right-[20px] top-[24px] z-10 flex h-[62px] w-[62px] items-center justify-center rounded-[19px]">
                <svg viewBox="0 0 24 24" fill="none" className="h-[32px] w-[32px]">
                  <path d="M3.25 7.4a2 2 0 0 1 2-2h4.25l2.15 2.2h7.1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5.25a2 2 0 0 1-2-2V7.4Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
                  <path d="M3.7 9.2h16.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </span>

              {/* Middle tile: general file card, upright and slightly higher. */}
              <span className="scessaai-file-drop-tile scessaai-file-drop-tile-file absolute left-1/2 top-[2px] z-20 flex h-[68px] w-[68px] items-center justify-center rounded-[21px]">
                <svg viewBox="0 0 24 24" fill="none" className="h-[35px] w-[35px]">
                  <path d="M6.5 2.8h7l4.2 4.2v14.2H6.5a1.7 1.7 0 0 1-1.7-1.7V4.5a1.7 1.7 0 0 1 1.7-1.7Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                  <path d="M13.5 3v4.5H18M8 12h8M8 15.5h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </span>
            </div>
            <span className="text-[19px] font-semibold tracking-[-0.025em]">
              Drop files anywhere
            </span>
            <span className="scessaai-file-drop-subtitle mt-2 text-[13px] sm:text-[14px]">
              Files, images and more — release to attach to this chat
            </span>
          </div>
        </div>
      )}

      <style jsx global>{`
        /* Theme-aware conversation edge fade, synchronized from the live app theme. */
        .scessaai-conversation-fade {
          height: 32px;
          -webkit-backdrop-filter: blur(7px);
          backdrop-filter: blur(7px);
          transition: background 180ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-conversation-fade {
          background: linear-gradient(
            180deg,
            rgba(255, 255, 255, 0.78) 0%,
            rgba(255, 255, 255, 0.38) 52%,
            rgba(255, 255, 255, 0) 100%
          );
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-conversation-fade {
          background: linear-gradient(
            180deg,
            rgba(18, 18, 18, 0.84) 0%,
            rgba(18, 18, 18, 0.43) 52%,
            rgba(18, 18, 18, 0) 100%
          );
        }

        /* Only the original outer scalloped badge rotates. Web Animations API
           eases its playback rate to zero on pointer leave; the original pointer
           path remains untouched and stationary. */
        .scessaai-chat-logo-badge-spin {
          transform-origin: 50% 50%;
          transform-box: view-box;
        }

        /* Shared, restrained outlined surface used by the login control and attachment bubbles. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-surface-outline,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-attachment-card {
          background-color: #ffffff !important;
          border-color: rgba(0, 0, 0, 0.085) !important;
          color: #262626;
          box-shadow: 0 2px 5px rgba(0, 0, 0, 0.045), 0 1px 2px rgba(0, 0, 0, 0.025);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-surface-outline,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-attachment-card {
          background-color: #1d1d1d !important;
          border-color: rgba(255, 255, 255, 0.105) !important;
          color: #eeeeee;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.24);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-surface-outline:hover {
          background-color: #fafafa !important;
          border-color: rgba(0, 0, 0, 0.12) !important;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.07);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-surface-outline:hover {
          background-color: #252525 !important;
          border-color: rgba(255, 255, 255, 0.15) !important;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
        }

        /* Full-screen liquid-glass layer: translucent, glossy and theme aware. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-file-drop-overlay {
          background:
            radial-gradient(ellipse at 50% 36%, rgba(255, 255, 255, 0.54) 0%, rgba(255, 255, 255, 0.12) 58%, rgba(255, 255, 255, 0.28) 100%),
            linear-gradient(135deg, rgba(255, 255, 255, 0.46), rgba(255, 255, 255, 0.22) 48%, rgba(245, 248, 255, 0.4));
          -webkit-backdrop-filter: blur(22px) saturate(155%) brightness(1.045);
          backdrop-filter: blur(22px) saturate(155%) brightness(1.045);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-file-drop-overlay {
          background:
            radial-gradient(ellipse at 50% 36%, rgba(255, 255, 255, 0.075) 0%, rgba(255, 255, 255, 0.018) 55%, rgba(0, 0, 0, 0.22) 100%),
            linear-gradient(135deg, rgba(31, 31, 34, 0.62), rgba(16, 16, 18, 0.48) 52%, rgba(27, 27, 30, 0.58));
          -webkit-backdrop-filter: blur(24px) saturate(135%) brightness(0.82);
          backdrop-filter: blur(24px) saturate(135%) brightness(0.82);
        }
        /* A fine glass edge and inner highlight, not a bright blue drag outline. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-file-drop-frame {
          border: 1px solid rgba(255, 255, 255, 0.78);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 10px 40px rgba(30, 40, 55, 0.055);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-file-drop-frame {
          border: 1px solid rgba(255, 255, 255, 0.17);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 10px 44px rgba(0, 0, 0, 0.18);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-file-drop-content {
          color: #242424;
          text-shadow: 0 1px 1px rgba(255, 255, 255, 0.55);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-file-drop-content {
          color: #f2f2f2;
          text-shadow: 0 1px 1px rgba(0, 0, 0, 0.28);
        }
        /* Larger translucent glass cards: image leans left, document stays upright, folder leans right. */
        .scessaai-file-drop-tile {
          color: #303030;
          background: linear-gradient(145deg, rgba(255, 255, 255, 0.82), rgba(255, 255, 255, 0.44));
          border: 1px solid rgba(255, 255, 255, 0.82);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 9px 24px rgba(25, 35, 50, 0.11), 0 2px 5px rgba(25, 35, 50, 0.045);
          -webkit-backdrop-filter: blur(16px) saturate(150%);
          backdrop-filter: blur(16px) saturate(150%);
          will-change: transform;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-file-drop-tile {
          color: #eeeeee;
          background: linear-gradient(145deg, rgba(65, 65, 68, 0.78), rgba(30, 30, 33, 0.62));
          border-color: rgba(255, 255, 255, 0.2);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 10px 25px rgba(0, 0, 0, 0.32), 0 2px 5px rgba(0, 0, 0, 0.18);
        }
        .scessaai-file-drop-tile-image {
          animation: scessaai-drop-image-rise 2.2s ease-in-out infinite;
        }
        .scessaai-file-drop-tile-folder {
          animation: scessaai-drop-folder-rise 2.2s ease-in-out infinite;
        }
        .scessaai-file-drop-tile-file {
          animation: scessaai-drop-file-rise 2.2s ease-in-out infinite;
        }
        @keyframes scessaai-drop-image-rise {
          0%, 100% { transform: translate3d(0, 0, 0) rotate(-12deg); }
          50% { transform: translate3d(-2px, -9px, 0) rotate(-12deg); }
        }
        @keyframes scessaai-drop-folder-rise {
          0%, 100% { transform: translate3d(0, 0, 0) rotate(12deg); }
          50% { transform: translate3d(2px, -9px, 0) rotate(12deg); }
        }
        @keyframes scessaai-drop-file-rise {
          0%, 100% { transform: translate3d(-50%, 0, 0) rotate(0deg); }
          50% { transform: translate3d(-50%, -9px, 0) rotate(0deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .scessaai-file-drop-tile-image,
          .scessaai-file-drop-tile-folder,
          .scessaai-file-drop-tile-file {
            animation: none;
          }
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-file-drop-subtitle {
          color: #737373;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-file-drop-subtitle {
          color: #a3a3a3;
        }

        .scessaai-attachment-visual {
          background: rgba(0, 0, 0, 0.035);
          color: #525252;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-attachment-visual {
          background: rgba(255, 255, 255, 0.045);
          color: #d4d4d4;
        }
        .scessaai-attachment-format {
          background: rgba(255, 255, 255, 0.96);
          border: 1px solid rgba(0, 0, 0, 0.075);
          color: #4b4b4b;
          box-shadow: 0 2px 7px rgba(0, 0, 0, 0.11);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-attachment-format {
          background: rgba(29, 29, 29, 0.96);
          border-color: rgba(255, 255, 255, 0.12);
          color: #e5e5e5;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-attachment-remove {
          background: rgba(255, 255, 255, 0.96);
          border-color: rgba(0, 0, 0, 0.09);
          color: #404040;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-attachment-remove {
          background: rgba(34, 34, 34, 0.96);
          border-color: rgba(255, 255, 255, 0.12);
          color: #f0f0f0;
        }
        .scessaai-attachment-play {
          background: rgba(255, 255, 255, 0.94);
          color: #333333;
          box-shadow: 0 2px 7px rgba(0, 0, 0, 0.12);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-attachment-play {
          background: rgba(35, 35, 35, 0.96);
          color: #f1f1f1;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.32);
        }

        /* The light workspace is pure white; the dark workspace keeps its dark surface. */
        .scessaai-app-root[data-scessaai-appearance="light"] {
          background-color: #ffffff !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] {
          background-color: #09090b !important;
        }

        /* Sidebar buttons use the original subtle outlined floating-pill hover treatment. */
        .scessaai-sidebar-hover-bubble {
          border-radius: 9999px;
          transition:
            background-color 180ms ease,
            border-color 180ms ease,
            box-shadow 180ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-hover-bubble:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-hover-bubble:focus-visible {
          border-color: #e7e7e7;
          background: #fafafa;
          box-shadow: 0 2px 5px rgba(0, 0, 0, 0.045), 0 4px 12px rgba(0, 0, 0, 0.035);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-hover-bubble:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-hover-bubble:focus-visible {
          border-color: rgba(255, 255, 255, 0.12);
          background: rgba(255, 255, 255, 0.075);
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
        }

        /* Keep the actual app logo visible until the logo button is hovered/focused. */
        .scessaai-logo-sidebar-trigger .scessaai-app-logo {
          opacity: 1 !important;
          transition: opacity 180ms ease;
        }
        .scessaai-logo-sidebar-trigger .scessaai-logo-sidebar-reveal {
          opacity: 0 !important;
          transition: opacity 180ms ease;
        }
        .scessaai-logo-sidebar-trigger:hover .scessaai-app-logo,
        .scessaai-logo-sidebar-trigger:focus-visible .scessaai-app-logo {
          opacity: 0 !important;
        }
        .scessaai-logo-sidebar-trigger:hover .scessaai-logo-sidebar-reveal,
        .scessaai-logo-sidebar-trigger:focus-visible .scessaai-logo-sidebar-reveal {
          opacity: 1 !important;
        }

        /* Sidebar glyphs stay crisp without overriding the logo's hover visibility. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-icon {
          filter: brightness(0) saturate(100%);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-icon {
          filter: brightness(0) saturate(100%) invert(68%);
        }
        .scessaai-sidebar-icon {
          width: 18px !important;
          height: 18px !important;
          flex-shrink: 0;
          object-fit: contain;
        }

        /* Sidebar profile trigger and its upward-opening account menu. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-trigger {
          background: #ffffff;
          border-color: rgba(0, 0, 0, 0.09);
          color: #171717;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-trigger {
          background: #191919;
          border-color: rgba(255, 255, 255, 0.12);
          color: #f5f5f5;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-menu {
          background: #ffffff;
          border-color: rgba(0, 0, 0, 0.075);
          color: #171717;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-menu {
          background: #1b1b1b;
          border-color: #3f3f46;
          color: #f5f5f5;
        }

        /* Account switcher floats beside the current-account row on hover/focus. */
        .scessaai-profile-anchor {
          z-index: 500 !important;
        }
        .scessaai-profile-menu {
          z-index: 510 !important;
          overflow: visible !important;
          isolation: auto;
        }
        .scessaai-account-switch-anchor {
          position: relative;
          overflow: visible !important;
        }
        .scessaai-account-switch-trigger {
          border: 1px solid transparent;
          border-radius: 14px;
          cursor: pointer;
          transition: background-color 150ms ease, border-color 150ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-account-switch-trigger:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-account-switch-trigger:focus-visible {
          background: #f7f7f7;
          border-color: #e9e9e9;
          outline: none;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-account-switch-trigger:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-account-switch-trigger:focus-visible {
          background: rgba(255, 255, 255, 0.07);
          border-color: #52525b;
          outline: none;
        }
        .scessaai-account-switch-float {
          position: absolute;
          z-index: 9999;
          top: 0;
          left: 100%;
          display: flex;
          width: 204px;
          height: max-content;
          max-height: none;
          flex-direction: column;
          overflow: visible;
          padding: 7px;
          border: 1px solid transparent;
          border-radius: 20px;
          box-shadow: 0 16px 48px rgba(0, 0, 0, 0.16);
          opacity: 0;
          visibility: hidden;
          pointer-events: none;
          transform: translateX(-4px);
          transition: opacity 140ms ease, transform 140ms ease, visibility 140ms ease;
        }
        .scessaai-account-switch-anchor[data-open="true"] .scessaai-account-switch-float,
        .scessaai-account-switch-anchor:hover .scessaai-account-switch-float,
        .scessaai-account-switch-anchor:focus-within .scessaai-account-switch-float {
          opacity: 1;
          visibility: visible;
          pointer-events: auto;
          transform: translateX(0);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-account-switch-float {
          background: #ffffff;
          border-color: rgba(0, 0, 0, 0.075);
          color: #171717;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-account-switch-float {
          background: #1b1b1b;
          border-color: #3f3f46;
          color: #f5f5f5;
        }
        .scessaai-account-switch-row {
          display: flex;
          align-items: center;
          gap: 3px;
        }
        .scessaai-account-switch-item {
          display: flex;
          min-height: 42px;
          min-width: 0;
          flex: 1 1 auto;
          align-items: center;
          gap: 9px;
          border: 1px solid transparent;
          border-radius: 12px;
          padding: 4px 7px;
          text-align: left;
          transition: background-color 140ms ease, border-color 140ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-account-switch-item:hover:not(:disabled),
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-account-switch-item:focus-visible {
          background: #f7f7f7;
          border-color: #e9e9e9;
          outline: none;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-account-switch-item:hover:not(:disabled),
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-account-switch-item:focus-visible {
          background: rgba(255, 255, 255, 0.07);
          border-color: rgba(255, 255, 255, 0.1);
          outline: none;
        }
        .scessaai-account-switch-item:disabled {
          cursor: default;
          opacity: 0.65;
        }
        .scessaai-account-remove {
          display: inline-flex;
          height: 27px;
          width: 27px;
          flex: 0 0 27px;
          align-items: center;
          justify-content: center;
          border: 1px solid transparent;
          border-radius: 9999px;
          opacity: 0.55;
          transition: background-color 140ms ease, opacity 140ms ease, border-color 140ms ease;
        }
        .scessaai-account-remove:hover,
        .scessaai-account-remove:focus-visible {
          opacity: 1;
          outline: none;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-account-remove:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-account-remove:focus-visible {
          background: #f7f7f7;
          border-color: #e9e9e9;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-account-remove:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-account-remove:focus-visible {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.12);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-menu-item:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-menu-item:focus-visible {
          border-color: #e7e7e7;
          background: #fafafa;
          box-shadow: 0 2px 5px rgba(0, 0, 0, 0.045);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-menu-item:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-menu-item:focus-visible {
          border-color: rgba(255, 255, 255, 0.12);
          background: rgba(255, 255, 255, 0.075);
        }

        .scessaai-profile-help-container {
          position: relative;
          overflow: visible !important;
        }
        .scessaai-profile-help-row {
          position: static;
        }
        .scessaai-profile-help-submenu {
          position: absolute;
          z-index: 9999;
          left: 100%;
          top: auto;
          bottom: 0;
          width: 214px;
          height: max-content;
          max-height: min(280px, calc(100dvh - 24px));
          overflow-x: hidden;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding: 8px;
          border: 1px solid transparent;
          border-radius: 20px;
          box-shadow: 0 16px 48px rgba(0, 0, 0, 0.16);
          opacity: 0;
          visibility: hidden;
          pointer-events: none;
          transform: none;
          transition: opacity 140ms ease, visibility 140ms ease;
        }
        .scessaai-profile-help-submenu,
        .scessaai-account-switch-float {
          scrollbar-width: none;
          -ms-overflow-style: none;
        }
        .scessaai-profile-help-submenu::-webkit-scrollbar,
        .scessaai-account-switch-float::-webkit-scrollbar {
          display: none !important;
          width: 0 !important;
          height: 0 !important;
        }
        /* A small invisible bridge keeps pointer movement into either side panel stable. */
        .scessaai-profile-help-submenu::before,
        .scessaai-account-switch-float::before {
          content: "";
          position: absolute;
          top: 0;
          bottom: 0;
          left: -9px;
          width: 9px;
        }
        .scessaai-profile-menu[data-help-open="true"] .scessaai-profile-help-submenu,
        .scessaai-profile-help-container:hover .scessaai-profile-help-submenu,
        .scessaai-profile-help-container:focus-within .scessaai-profile-help-submenu {
          opacity: 1;
          visibility: visible;
          pointer-events: auto;
          transform: none;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-help-submenu {
          background: #ffffff;
          border-color: rgba(0, 0, 0, 0.075);
          color: #171717;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-help-submenu {
          background: #1b1b1b;
          border-color: #3f3f46;
          color: #f5f5f5;
        }
        .scessaai-profile-help-item {
          display: flex;
          width: 100%;
          min-height: 40px;
          align-items: center;
          gap: 11px;
          border: 1px solid transparent;
          border-radius: 9999px;
          padding: 0 12px;
          text-align: left;
          font-size: 12px;
          line-height: 1.25;
          transition: background-color 160ms ease, border-color 160ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-help-item:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-help-item:focus-visible {
          border-color: #e7e7e7;
          background: #fafafa;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-help-item:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-help-item:focus-visible {
          border-color: #52525b;
          background: #303036;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-menu svg,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-help-submenu svg {
          color: #a1a1aa;
        }

        /* Model picker scrollbar styles live in the single top-level global style block. */
        /* ChatScreen surfaces follow the ScessaAI appearance state directly. */
        .scessaai-app-root[data-scessaai-appearance="light"] {
          background-color: #ffffff !important;
          color: #171717 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] {
          background-color: #09090b !important;
          color: #f4f4f5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-greeting {
          color: #171717 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-greeting {
          color: #f4f4f5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-sidebar {
          background-color: #151518 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-sidebar {
          background-color: #ffffff;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-composer {
          background-color: #ffffff !important;
          border-color: rgba(0, 0, 0, 0.085) !important;
          color: #171717 !important;
          box-shadow: 0 5px 22px rgba(0, 0, 0, 0.065);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer {
          background-color: #252529 !important;
          border-color: #4a4a53 !important;
          color: #f4f4f5 !important;
          box-shadow: 0 5px 24px rgba(0, 0, 0, 0.28);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-composer textarea {
          color: #171717 !important;
          caret-color: #171717;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer textarea {
          color: #f4f4f5 !important;
          caret-color: #f4f4f5;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer textarea::placeholder {
          color: #92929b !important;
          opacity: 1;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer button:not(.scessa-multiaction-button) {
          color: #f4f4f5;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer img {
          filter: brightness(0) saturate(100%) invert(72%);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-composer img {
          filter: brightness(0) saturate(100%);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer .scessa-multiaction-button img,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer .scessa-multiaction-button svg {
          filter: none;
        }

        /* Theme-aware chat popovers and the top-right Upgrade control. */
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover {
          background-color: #222226 !important;
          border-color: #4a4a53 !important;
          color: #e4e4e7 !important;
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.35) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover img {
          filter: brightness(0) saturate(100%) invert(70%);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover button:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover button:focus-visible {
          background: #34343a !important;
          border-color: #52525b !important;
          color: #f4f4f5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-popover img {
          filter: brightness(0) saturate(100%);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-popover {
          background-color: #ffffff !important;
          border-color: #e7e7e7 !important;
          color: #171717 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-upgrade {
          background-color: #202023 !important;
          border-color: rgba(255, 255, 255, 0.14) !important;
          color: #f4f4f5 !important;
          box-shadow: none !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover input {
          background-color: #111114 !important;
          border-color: #414149 !important;
          color: #f4f4f5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover input::placeholder {
          color: #85858f !important;
        }

        /* The model trigger, model rows and conversation messages follow the saved theme. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-model-trigger {
          background: #ffffff !important;
          border-color: #e7e7e7 !important;
          color: #171717 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-model-trigger {
          background: #202023 !important;
          border-color: rgba(255, 255, 255, 0.14) !important;
          color: #f4f4f5 !important;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.24) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-model-option {
          color: #f4f4f5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-model-option:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-model-option:focus-visible {
          background: #303036 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-model-option .text-neutral-500 {
          color: #a1a1aa !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] [data-message-role="user"] {
          background: #ffffff !important;
          border-color: #e7e7e7 !important;
          color: #171717 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] [data-message-role="user"] {
          background: #1b1b1f !important;
          border-color: rgba(255, 255, 255, 0.12) !important;
          color: #f4f4f5 !important;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.24) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] [data-message-role="user"] * {
          color: #f4f4f5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] [data-message-role="assistant"] > div {
          color: #171717 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] [data-message-role="assistant"] > div {
          color: #f4f4f5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] [aria-label="ScessaAI is responding"] {
          background: #1b1b1f !important;
          border-color: rgba(255, 255, 255, 0.12) !important;
          color: #f4f4f5 !important;
        }

        .model-picker-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: #b8b8b8 transparent;
        }
        .model-picker-scrollbar::-webkit-scrollbar { width: 6px; }
        .model-picker-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .model-picker-scrollbar::-webkit-scrollbar-thumb {
          background: #b8b8b8;
          border-radius: 999px;
        }
        .model-picker-scrollbar::-webkit-scrollbar-thumb:hover { background: #888; }

        /* Mobile workspace: keep the navigation rail, composer and controls usable
           instead of letting the desktop widths squeeze the chat column. */
        .scessaai-mobile-sidebar-backdrop { display: none; }
        @media (max-width: 640px) {
          .scessaai-app-root {
            width: 100%;
            height: 100dvh !important;
            min-height: 100dvh !important;
            overflow: hidden !important;
          }
          .scessaai-chat-sidebar {
            width: 52px !important;
            min-width: 52px !important;
            max-width: 52px !important;
            flex: 0 0 52px !important;
          }
          .scessaai-chat-sidebar .scessaai-sidebar-icon-motion {
            width: 52px !important;
          }
          .scessaai-chat-sidebar .scessaai-logo-sidebar-trigger {
            width: 44px !important;
            height: 44px !important;
          }
          .scessaai-chat-sidebar .scessaai-app-logo {
            width: 30px !important;
            height: 30px !important;
          }
          .scessaai-chat-sidebar .scessaai-sidebar-expanded {
            position: fixed !important;
            top: 0 !important;
            bottom: 0 !important;
            left: 52px !important;
            right: auto !important;
            width: min(300px, calc(100vw - 52px)) !important;
            min-width: min(300px, calc(100vw - 52px)) !important;
            max-width: calc(100vw - 52px) !important;
            height: 100dvh !important;
            z-index: 60 !important;
            overflow: hidden !important;
            border-radius: 0 20px 20px 0 !important;
            box-shadow: 12px 0 36px rgba(0, 0, 0, 0.16);
          }
          .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-expanded {
            background: #ffffff !important;
          }
          .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-expanded {
            background: #151518 !important;
          }
          .scessaai-chat-sidebar .scessaai-profile-anchor {
            left: 6px !important;
            bottom: max(12px, env(safe-area-inset-bottom)) !important;
          }
          .scessaai-mobile-sidebar-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            z-index: 25;
            border: 0;
            background: rgba(0, 0, 0, 0.34);
            -webkit-tap-highlight-color: transparent;
          }
          .scessaai-chat-header {
            height: 50px !important;
            padding-left: 8px !important;
            padding-right: 8px !important;
          }
          .scessaai-chat-header-actions {
            gap: 6px !important;
          }
          .scessaai-chat-header-actions > button,
          .scessaai-chat-header-actions > div > button {
            min-width: 36px;
            min-height: 36px;
          }
          .scessaai-chat-upgrade {
            height: 36px !important;
            padding-left: 12px !important;
            padding-right: 12px !important;
            font-size: 12px !important;
          }
          .scessaai-chat-conversation-scroll {
            padding-left: 12px !important;
            padding-right: 12px !important;
          }
          .scessaai-chat-logo-hover {
            width: 54px !important;
            height: 54px !important;
          }
          .scessaai-chat-logo-mark {
            width: 54px !important;
            height: 54px !important;
          }
          .scessaai-chat-greeting {
            max-width: 100%;
            padding-left: 4px;
            padding-right: 4px;
            font-size: clamp(24px, 7vw, 32px) !important;
            overflow-wrap: anywhere;
          }
          .scessaai-chat-composer-dock {
            padding-left: 8px !important;
            padding-right: 8px !important;
            padding-bottom: max(10px, env(safe-area-inset-bottom)) !important;
          }
          .scessaai-chat-composer {
            border-radius: 22px !important;
          }
          .scessaai-chat-composer-input-area {
            padding-left: 12px !important;
            padding-right: 12px !important;
            padding-top: 12px !important;
          }
          .scessaai-chat-composer-controls {
            gap: 4px !important;
            padding-left: 8px !important;
            padding-right: 8px !important;
            padding-bottom: 10px !important;
          }
          .scessaai-chat-composer-left {
            gap: 4px !important;
            flex: 1 1 0 !important;
            min-width: 0 !important;
          }
          .scessaai-chat-composer-plus {
            width: 34px !important;
            height: 34px !important;
            flex: 0 0 34px !important;
          }
          .scessaai-chat-composer-plus img {
            width: 20px !important;
            height: 20px !important;
          }
          .scessaai-chat-composer-tools {
            gap: 4px !important;
            flex: 0 0 auto !important;
            min-width: 0 !important;
          }
          .scessaai-chat-model-trigger {
            max-width: 116px !important;
            min-width: 0 !important;
            height: 36px !important;
            gap: 4px !important;
            padding-left: 9px !important;
            padding-right: 9px !important;
            font-size: 11px !important;
          }
          .scessaai-chat-model-trigger span {
            min-width: 0;
            max-width: 78px;
          }
          .scessaai-chat-dictate {
            width: 34px !important;
            height: 34px !important;
            flex: 0 0 34px !important;
          }
          .scessaai-chat-dictate img {
            width: 19px !important;
            height: 19px !important;
          }
          .scessaai-chat-composer .scessa-multiaction-button {
            width: 36px !important;
            height: 36px !important;
            min-width: 36px !important;
            flex: 0 0 36px !important;
          }
          .scessaai-chat-composer textarea {
            font-size: 14px !important;
            line-height: 20px !important;
          }
          .scessaai-chat-popover[role="dialog"] {
            width: min(360px, calc(100vw - 68px)) !important;
            max-width: calc(100vw - 68px) !important;
          }
          .scessaai-chat-popover[aria-label="Composer options"] {
            width: min(280px, calc(100vw - 68px)) !important;
            max-width: calc(100vw - 68px) !important;
          }
        }
        @media (max-width: 360px) {
          .scessaai-chat-model-trigger {
            max-width: 100px !important;
            padding-left: 7px !important;
            padding-right: 7px !important;
          }
          .scessaai-chat-model-trigger span {
            max-width: 64px;
          }
        }
      `}</style>

      <div className="flex h-full w-full overflow-hidden">
        {/* SIDEBAR — docked layout with smooth width animation */}

        <aside
          data-sidebar-open={sidebarOpen ? "true" : "false"}
          className={[
            "relative z-30 flex h-full shrink-0 flex-col overflow-visible rounded-r-[20px]",
            sidebarOpen ? "[border-right:1px_solid_rgba(128,128,128,0.42)]" : "border-r-0",
            "transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
            "scessaai-chat-sidebar",
            sidebarOpen ? "w-[318px] max-[640px]:w-[52px]" : "w-[72px] max-[640px]:w-[52px]",
          ].join(" ")}
          style={{ backgroundColor: appearance === "dark" ? "#151518" : sidebarOpen ? "#ffffff" : "transparent" }}
        >
          {/* COLLAPSED RAIL — app logo changes to the sidebar icon on hover */}
          <div
            className={[
              "scessaai-sidebar-icon-motion absolute inset-y-0 left-0 flex w-[72px] max-[640px]:w-[52px] flex-col items-center py-4",
              "transition-opacity duration-150 ease-out",
              sidebarOpen
                ? "pointer-events-none invisible opacity-0"
                : "visible opacity-100",
            ].join(" ")}
            aria-hidden={sidebarOpen}
          >
            <button
              type="button"
              aria-label="Open sidebar"
              onClick={() => {
                setProfileMenuOpen(false);
                setSidebarOpen(true);
              }}
              className="scessaai-sidebar-hover-bubble scessaai-logo-sidebar-trigger group relative flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-all duration-200"
            >
              <Image
                src={appearance === "dark" ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"}
                alt="ScessaAI"
                width={34}
                height={34}
                className="scessaai-app-logo pointer-events-none absolute h-[34px] w-[34px] object-contain transition-all duration-200 ease-out"
              />
              <Image
                src="/icons/sidebar.svg"
                alt=""
                width={18}
                height={18}
                className="scessaai-sidebar-icon scessaai-logo-sidebar-reveal pointer-events-none absolute h-[18px] w-[18px] object-contain opacity-0 transition-opacity duration-200 ease-out"
              />
            </button>

            <div className="mt-7 flex flex-col items-center gap-3">
              <SidebarIconButton
                src="/icons/new-chat.svg"
                alt="New chat"
                onClick={handleNewChat}
              />
              <SidebarIconButton src="/icons/search.svg" alt="Search" />
              <SidebarIconButton
                src="/icons/message-circle.svg"
                alt="Chats"
              />
            </div>

          </div>

          {/* EXPANDED SIDEBAR CONTENT — no app logo in the expanded header */}
          <div
            className={[
              "scessaai-sidebar-expanded scessaai-sidebar-icon-motion absolute inset-y-0 left-0 flex w-[318px] min-w-[318px] flex-col rounded-r-[20px]",
              "transition-[transform,opacity] duration-150 ease-out",
              sidebarOpen
                ? "visible translate-x-0 opacity-100"
                : "pointer-events-none invisible -translate-x-3 opacity-0",
            ].join(" ")}
            aria-hidden={!sidebarOpen}
          >
            <div className="flex shrink-0 items-center justify-between px-5 pb-3 pt-5">
              <div className="flex min-w-0 items-center">
                <span
                  className="truncate text-[22px] font-bold leading-none tracking-[-0.035em] text-current [font-synthesis:none]"
                  style={{ WebkitFontSmoothing: "antialiased", MozOsxFontSmoothing: "grayscale", textRendering: "geometricPrecision" }}
                >
                  Scessa
                </span>
              </div>

              <div className="flex items-center gap-1">
                <SidebarIconButton src="/icons/search.svg" alt="Search" />

                <button
                  type="button"
                  aria-label="Close sidebar"
                  onClick={() => setSidebarOpen(false)}
                  className="scessaai-sidebar-hover-bubble group flex h-10 w-10 items-center justify-center rounded-full border border-transparent bg-transparent transition-all duration-200"
                >
                  <Image
                    src="/icons/sidebar.svg"
                    alt=""
                    width={18}
                    height={18}
                    className="scessaai-sidebar-icon h-[18px] w-[18px] object-contain"
                  />
                </button>
              </div>
            </div>

            {/* Scrollable navigation and recent chats */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 [scrollbar-width:thin] [scrollbar-color:#969696_transparent] [&::-webkit-scrollbar]:w-[6px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:min-h-[36px] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#969696] [&::-webkit-scrollbar-thumb]:hover:bg-[#b0b0b0]">
              <div className="flex flex-col gap-1">
                {sidebarNavigationItems.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      if (item.action === "new-chat") {
                        setActiveView("chat");
                        handleNewChat();
                      } else if (item.action === "images") {
                        navigateToView("images");
                        setMessageMenuOpen(false);
                        setPlusMenuOpen(false);
                        setModelMenuOpen(false);
                        setProfileMenuOpen(false);
                        setSwitchAccountsOpen(false);
                      } else if (item.action === "plugins") {
                        navigateToView("plugins");
                        setMessageMenuOpen(false);
                        setPlusMenuOpen(false);
                        setModelMenuOpen(false);
                        setProfileMenuOpen(false);
                        setSwitchAccountsOpen(false);
                      } else if (item.action === "projects") {
                        navigateToView("projects");
                        setMessageMenuOpen(false);
                        setPlusMenuOpen(false);
                        setModelMenuOpen(false);
                        setProfileMenuOpen(false);
                        setSwitchAccountsOpen(false);
                      } else if (item.action === "library") {
                        navigateToView("library");
                        setMessageMenuOpen(false);
                        setPlusMenuOpen(false);
                        setModelMenuOpen(false);
                        setProfileMenuOpen(false);
                        setSwitchAccountsOpen(false);
                      }
                    }}
                    className={[
                      "scessaai-sidebar-hover-bubble group flex h-10 w-full shrink-0 items-center gap-3 rounded-full border border-transparent px-3 text-[14px] transition-all duration-200",
                      (item.action === "images" && activeView === "images") ||
                      (item.action === "plugins" && activeView === "plugins") ||
                      (item.action === "projects" && activeView === "projects") ||
                      (item.action === "library" && activeView === "library")
                        ? (appearance === "dark" ? "bg-white/[0.12] font-medium text-neutral-100" : "bg-black/[0.06] font-medium text-neutral-900")
                        : "",
                    ].join(" ")}
                  >
                    <Image
                      src={item.icon}
                      alt=""
                      width={18}
                      height={18}
                      className="scessaai-sidebar-icon h-[18px] w-[18px] shrink-0"
                    />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              <div className="mt-7">
                <div className="px-3 pb-3 text-[13px] text-neutral-500">
                  Recent chats
                </div>

                {recentChats.map((chat) => (
                  <button
                    key={chat.id}
                    type="button"
                    className="scessaai-sidebar-hover-bubble flex h-10 w-full items-center rounded-full border border-transparent px-3 text-left text-[13px] transition-all duration-200"
                  >
                    <span className="truncate">{chat.title}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="shrink-0 px-4 pb-[76px] pt-2">
              <div className="text-center text-[11px] text-neutral-400">
                Powered by ScessaAI
              </div>
            </div>
          </div>

          {/* PROFILE MENU — anchored to the bottom of the sidebar and opens upward. */}
          <div ref={profileMenuRef} className="scessaai-profile-anchor absolute bottom-4 left-4 z-[160]">
            <button
              type="button"
              aria-label={user ? "Open profile menu" : "Log in"}
              aria-haspopup={user ? "menu" : undefined}
              aria-expanded={user ? profileMenuOpen : undefined}
              onClick={() => {
                if (!user) {
                  router.push("/login");
                  return;
                }

                setMessageMenuOpen(false);
                setPlusMenuOpen(false);
                setModelMenuOpen(false);
                setProfileHelpOpen(false);
                setProfileMenuOpen((value) => !value);
              }}
              className="scessaai-profile-trigger scessaai-sidebar-hover-bubble flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border shadow-[0_2px_8px_rgba(0,0,0,0.08)] transition-all duration-200"
            >
              {user && displayedProfileImage ? (
                <img
                  key={displayedProfileImage}
                  src={displayedProfileImage}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : user ? (
                <span className="flex h-full w-full items-center justify-center bg-black text-[15px] text-white">
                  {profileFallback.toUpperCase()}
                </span>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-[18px] w-[18px]" aria-hidden="true">
                  <circle cx="12" cy="8" r="3.5" />
                  <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" strokeLinecap="round" />
                </svg>
              )}
            </button>

            {profileMenuOpen && user && (
              <div
                role="menu"
                aria-label="Account menu"
                className="scessaai-profile-menu absolute bottom-[calc(100%+12px)] left-0 w-[252px] rounded-[22px] border p-2 shadow-[0_16px_48px_rgba(0,0,0,0.16)]"
                data-help-open={profileHelpOpen}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setProfileHelpOpen(false);
                  }
                }}
              >
                <div
                  className="scessaai-account-switch-anchor"
                  data-open={switchAccountsOpen}
                  onMouseEnter={openSwitchAccounts}
                  onMouseLeave={scheduleCloseSwitchAccounts}
                  onFocus={openSwitchAccounts}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      scheduleCloseSwitchAccounts();
                    }
                  }}
                >
                  <button
                    type="button"
                    aria-label="Switch account"
                    aria-haspopup="menu"
                    aria-expanded={switchAccountsOpen}
                    onClick={() => {
                      if (switchAccountCloseTimerRef.current) {
                        clearTimeout(switchAccountCloseTimerRef.current);
                        switchAccountCloseTimerRef.current = null;
                      }
                      openSwitchAccounts();
                    }}
                    className="scessaai-account-switch-trigger flex w-full min-w-0 items-center gap-3 px-3 py-3 text-left"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/10 bg-black text-[13px] text-white">
                      {displayedProfileImage ? (
                        <img
                          src={displayedProfileImage}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        profileFallback.toUpperCase()
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">
                        {user.displayName || "ScessaAI user"}
                      </span>
                      <span className="block truncate text-[11px] opacity-60">
                        {user.email || ""}
                      </span>
                    </span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4 shrink-0 opacity-45" aria-hidden="true">
                      <path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>

                  {switchAccountsOpen && (
                    <div
                      role="menu"
                      aria-label="Switch account"
                      className="scessaai-account-switch-float"
                      onMouseEnter={openSwitchAccounts}
                      onMouseLeave={scheduleCloseSwitchAccounts}
                    >
                      <div className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-[0.09em] opacity-50">
                        Accounts
                      </div>
                      <div className="flex flex-col gap-1">
                        {storedAccounts.map((account) => {
                          const isCurrentAccount = account.uid === user.uid;
                          return (
                            <div key={account.uid} className="scessaai-account-switch-row">
                              <button
                                type="button"
                                role="menuitem"
                                disabled={accountSwitching || logoutLoading || addAccountLoading}
                                onClick={() => void handleSwitchAccount(account)}
                                className="scessaai-account-switch-item"
                              >
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/10 bg-neutral-200 text-[11px] font-medium text-neutral-700">
                                  {account.photoURL ? (
                                    <img src={account.photoURL} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                                  ) : (
                                    (account.displayName || account.email || "S").slice(0, 1).toUpperCase()
                                  )}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[12px] font-medium">{account.displayName || "ScessaAI user"}</span>
                                  <span className="block truncate text-[10px] opacity-60">{account.email}</span>
                                </span>
                                {isCurrentAccount && <span className="shrink-0 text-[10px] opacity-55">Current</span>}
                              </button>
                              {!isCurrentAccount && (
                                <button
                                  type="button"
                                  className="scessaai-account-remove"
                                  aria-label={`Remove ${account.displayName || account.email || "saved account"}`}
                                  title="Remove saved account"
                                  disabled={accountSwitching || logoutLoading || addAccountLoading}
                                  onClick={() => void handleRemoveAccount(account)}
                                >
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
                                    <path d="m7 7 10 10M17 7 7 17" strokeLinecap="round" />
                                  </svg>
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {storedAccounts.length === 0 && (
                          <p className="px-3 py-3 text-[12px] opacity-55">No other accounts saved on this device.</p>
                        )}
                      </div>
                      {accountSwitchError && (
                        <p role="alert" className="px-3 py-2 text-[11px] leading-4 text-red-600">
                          {accountSwitchError}
                        </p>
                      )}
                      <div className="my-1 border-t border-black/[0.08]" />
                      <button
                        type="button"
                        role="menuitem"
                        disabled={
                          logoutLoading ||
                          accountSwitching ||
                          addAccountLoading ||
                          new Set([user.uid, ...storedAccounts.map((entry) => entry.uid)]).size >= MAX_ACCOUNT_SESSIONS
                        }
                        onClick={() => void handleAddAccount()}
                        className="scessaai-profile-menu-item flex h-10 w-full items-center gap-3 rounded-full border border-transparent px-3 text-left text-[12px] transition-all duration-180 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 shrink-0" aria-hidden="true">
                          <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                        </svg>
                        <span>
                          {addAccountLoading
                            ? "Preparing account…"
                            : new Set([user.uid, ...storedAccounts.map((entry) => entry.uid)]).size >= MAX_ACCOUNT_SESSIONS
                              ? "Remove an account to add another"
                              : "Add another account"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="my-1 border-t border-black/[0.08]" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={openSettings}
                  onMouseEnter={() => setProfileHelpOpen(false)}
                  onFocus={() => setProfileHelpOpen(false)}
                  className="scessaai-profile-menu-item flex h-11 w-full items-center gap-3 rounded-full border border-transparent px-3 text-left text-[13px] transition-all duration-180"
                >
                  <Image
                    src="/icons/settings.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="scessaai-sidebar-icon h-5 w-5"
                  />
                  <span>Settings</span>
                </button>

                <div
                  className="scessaai-profile-help-container"
                  onMouseEnter={openProfileHelp}
                  onMouseLeave={scheduleCloseProfileHelp}
                  onFocus={openProfileHelp}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      scheduleCloseProfileHelp();
                    }
                  }}
                >
                  <div
                    className="scessaai-profile-help-row"
                    data-open={profileHelpOpen}
                    onMouseEnter={openProfileHelp}
                    onFocus={openProfileHelp}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={profileHelpOpen}
                      onClick={() => {
                        if (profileHelpCloseTimerRef.current) {
                          clearTimeout(profileHelpCloseTimerRef.current);
                          profileHelpCloseTimerRef.current = null;
                        }
                        openProfileHelp();
                      }}
                      className="scessaai-profile-menu-item flex h-11 w-full items-center gap-3 rounded-full border border-transparent px-3 text-left text-[13px] transition-all duration-180"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5 shrink-0 opacity-75" aria-hidden="true">
                        <circle cx="12" cy="12" r="8.7" />
                        <path d="M9.7 9.2a2.4 2.4 0 1 1 4.1 1.7c-1.1 1-1.8 1.3-1.8 2.8M12 17.1v.1" strokeLinecap="round" />
                      </svg>
                      <span className="flex-1">Help</span>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 shrink-0 opacity-55" aria-hidden="true">
                        <path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>

                  <div
                    role="menu"
                    aria-label="Help and legal"
                    className="scessaai-profile-help-submenu"
                    onMouseEnter={openProfileHelp}
                    onMouseLeave={scheduleCloseProfileHelp}
                  >
                    <div className="px-3 pb-2 pt-1 text-[11px] font-medium uppercase tracking-[0.08em] opacity-50">
                      Help &amp; information
                    </div>
                    <div role="menuitem" tabIndex={0} className="scessaai-profile-help-item">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-[18px] w-[18px] shrink-0 opacity-70" aria-hidden="true">
                        <circle cx="12" cy="12" r="8.7" />
                        <path d="M9.7 9.2a2.4 2.4 0 1 1 4.1 1.7c-1.1 1-1.8 1.3-1.8 2.8M12 17.1v.1" strokeLinecap="round" />
                      </svg>
                      <span>Help Centre</span>
                    </div>
                    <div role="menuitem" tabIndex={0} className="scessaai-profile-help-item">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-[18px] w-[18px] shrink-0 opacity-70" aria-hidden="true">
                        <path d="M12 3 19 6v5.2c0 4.4-2.9 7.6-7 9.8-4.1-2.2-7-5.4-7-9.8V6l7-3Z" strokeLinejoin="round" />
                        <path d="m9.2 12 1.8 1.8 3.9-4" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>Privacy Centre</span>
                    </div>
                    <div role="menuitem" tabIndex={0} className="scessaai-profile-help-item">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-[18px] w-[18px] shrink-0 opacity-70" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2.2" />
                        <path d="M7 9h2M12 9h1M16 9h1M7 13h1M11 13h2M16 13h1M8 16h8" strokeLinecap="round" />
                      </svg>
                      <span>Keyboard Shortcuts</span>
                    </div>
                    <div className="my-1.5 border-t border-black/[0.08]" />
                    <div role="menuitem" tabIndex={0} className="scessaai-profile-help-item">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-[18px] w-[18px] shrink-0 opacity-70" aria-hidden="true">
                        <path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
                        <path d="M14 3.8v4h4M8 12h8M8 15.5h8" strokeLinecap="round" />
                      </svg>
                      <span>Privacy Policy</span>
                    </div>
                    <div role="menuitem" tabIndex={0} className="scessaai-profile-help-item">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-[18px] w-[18px] shrink-0 opacity-70" aria-hidden="true">
                        <path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
                        <path d="M14 3.8v4h4M8 12h8M8 15.5h5" strokeLinecap="round" />
                      </svg>
                      <span>Terms of Service</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  disabled={logoutLoading}
                  onMouseEnter={() => setProfileHelpOpen(false)}
                  onFocus={() => setProfileHelpOpen(false)}
                  onClick={() => {
                    setProfileHelpOpen(false);
                    setProfileMenuOpen(false);
                    void handleLogout();
                  }}
                  className="scessaai-profile-menu-item flex h-11 w-full items-center gap-3 rounded-full border border-transparent px-3 text-left text-[13px] transition-all duration-180 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Image
                    src="/icons/log-out.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="scessaai-sidebar-icon h-5 w-5"
                  />
                  <span>{logoutLoading ? "Logging out..." : "Log out"}</span>
                </button>
              </div>
            )}
          </div>

        </aside>

        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            className="scessaai-mobile-sidebar-backdrop"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* MAIN */}

        <section className="h-full min-h-0 min-w-0 flex-1 overflow-hidden">
          {activeView === "images" ? (
            <div className="h-full min-h-0 overflow-y-auto">
              <ImageInterface
                onBack={() => navigateToView("chat")}
                onGenerationPanelOpen={() => {
                  setSidebarOpen(false);
                  setPlusMenuOpen(false);
                  setModelMenuOpen(false);
                  setMessageMenuOpen(false);
                  setProfileMenuOpen(false);
                  setSwitchAccountsOpen(false);
                }}
              />
            </div>
          ) : activeView === "projects" ? (
            <ProjectsInterface onBack={() => navigateToView("chat")} />
          ) : activeView === "plugins" ? (
            <PluginsInterface onBack={() => navigateToView("chat")} />
          ) : activeView === "library" ? (
            <LibraryInterface
              onBack={() => navigateToView("chat")}
              onOpenStorageSettings={openStorageSettings}
            />
          ) : (
            <div className="flex h-full min-h-0 flex-col overflow-hidden">
              {/* HEADER */}

            <header
              className="scessaai-chat-header relative z-20 flex h-[54px] shrink-0 items-center justify-end px-7"
              style={{ backgroundColor: appearance === "dark" ? "#09090b" : "#ffffff", color: appearance === "dark" ? "#f4f4f5" : "#171717" }}
            >
              <div className="scessaai-chat-header-actions flex items-center gap-3">
                <div ref={messageMenuRef} className="relative">
                  <IconButton
                    src="/icons/message.svg"
                    alt="Message actions"
                    tooltipSide="left"
                    onClick={() => {
                      setMessageMenuOpen((value) => !value);
                      setPlusMenuOpen(false);
                      setModelMenuOpen(false);
                      setProfileMenuOpen(false);
                    }}
                  />

                  {messageMenuOpen && (
                    <div
                      className="scessaai-chat-popover absolute right-0 top-[52px] z-[70] w-[220px] rounded-[22px] border p-2 shadow-[0_8px_28px_rgba(0,0,0,0.08)]"
                      style={appearance === "dark"
                        ? { backgroundColor: "#222226", borderColor: "#4a4a53", color: "#e4e4e7" }
                        : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                    >
                      {messageMenuItems.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => {
                            if (item.label === "Delete") {
                              handleDeleteChat();
                            } else {
                              setMessageMenuOpen(false);
                            }
                          }}
                          className={[
                            "group flex h-10 w-full items-center gap-3 rounded-full border border-transparent px-3 text-[13px] transition-all duration-200 hover:border-[#e7e7e7] hover:bg-neutral-50 hover:shadow-[0_2px_5px_rgba(0,0,0,0.045)]",
                            item.label === "Delete" ? "text-red-600" : "",
                          ].join(" ")}
                        >
                          <Image
                            src={item.icon}
                            alt=""
                            width={22}
                            height={22}
                            className="h-[22px] w-[22px]"
                          />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="scessaai-chat-upgrade h-10 rounded-full border px-5 text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:shadow-[0_4px_12px_rgba(0,0,0,0.08)]"
                  style={appearance === "dark"
                    ? { backgroundColor: "#202023", borderColor: "rgba(255,255,255,0.14)", color: "#f4f4f5" }
                    : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                >
                  Upgrade
                </button>

                {authReady && !user && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessageMenuOpen(false);
                      setPlusMenuOpen(false);
                      setModelMenuOpen(false);
                      router.push("/login");
                    }}
                    className="scessaai-surface-outline h-10 rounded-full border px-5 text-[13px] transition-all"
                  >
                    Log in
                  </button>
                )}
              </div>
            </header>

            {/* CONVERSATION */}

            <div className="relative min-h-0 flex-1 overflow-hidden">
              <div
                ref={conversationRef}
                onScroll={handleConversationScroll}
                onWheel={handleConversationWheel}
                className="scessaai-chat-conversation-scroll absolute inset-0 overflow-y-auto overscroll-contain px-6 pr-7 [scrollbar-width:thin] [scrollbar-color:#b8b8b8_transparent] [&::-webkit-scrollbar]:w-[7px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#b8b8b8] [&::-webkit-scrollbar-thumb]:hover:bg-[#888]"
              >
                {messages.length === 0 ? (
                  <div className="flex min-h-full items-center justify-center pb-[145px]">
                    <div className="flex flex-col items-center justify-center gap-5">
                      <span
                        className="scessaai-chat-logo-hover inline-flex h-16 w-16 shrink-0 select-none items-center justify-center"
                        role="img"
                        aria-label="ScessaAI"
                        draggable={false}
                        onDragStart={(event) => event.preventDefault()}
                        onPointerEnter={startGreetingBadgeSpin}
                        onPointerLeave={stopGreetingBadgeSpin}
                        onFocus={startGreetingBadgeSpin}
                        onBlur={stopGreetingBadgeSpin}
                      >
                        <svg
                          viewBox="0 0 1256 1256"
                          width="64"
                          height="64"
                          aria-hidden="true"
                          focusable="false"
                          className="scessaai-chat-logo-mark h-16 w-16 select-none [-webkit-user-drag:none]"
                          style={{ filter: appearance === "dark" ? "brightness(0) invert(1)" : "none" }}
                        >
                          <defs>
                            <linearGradient id="scessaai-original-logo-metal" gradientUnits="userSpaceOnUse" x1="200" y1="200" x2="1056" y2="1056">
                              <stop offset="0" stopColor="#2B2F36" />
                              <stop offset="0.28" stopColor="#6E747F" />
                              <stop offset="0.5" stopColor="#2E323A" />
                              <stop offset="0.74" stopColor="#666C77" />
                              <stop offset="1" stopColor="#2B2F36" />
                            </linearGradient>
                            <clipPath id="scessaai-chat-greeting-pointer-clip"><path d={'M398 378 L912 565 L730 618 Q675 638 645 690 L560 870 Z'} /></clipPath>
                          </defs>
                          <g ref={greetingBadgeRef} className="scessaai-chat-logo-badge-spin">
                            <path
                              d={'M1051.1 803.3 L1067.9 795.3 L1083.9 785.7 L1098.8 774.6 L1112.6 762.1 L1125.0 748.3 L1136.1 733.3 L1145.7 717.4 L1153.6 700.5 L1159.9 683.0 L1164.4 665.0 L1167.1 646.6 L1168.0 628.0 L1167.1 609.4 L1164.4 591.0 L1159.9 573.0 L1153.6 555.5 L1145.7 538.6 L1136.1 522.7 L1125.0 507.7 L1112.6 493.9 L1098.8 481.4 L1083.9 470.3 L1067.9 460.7 L1051.1 452.7 L1051.1 452.7 L1057.4 435.2 L1061.9 417.2 L1064.6 398.7 L1065.4 380.2 L1064.5 361.6 L1061.8 343.2 L1057.2 325.2 L1050.9 307.6 L1043.0 290.8 L1033.4 274.9 L1022.3 259.9 L1009.8 246.2 L996.1 233.7 L981.1 222.6 L965.2 213.0 L948.4 205.1 L930.8 198.8 L912.8 194.2 L894.4 191.5 L875.8 190.6 L857.3 191.4 L838.8 194.1 L820.8 198.6 L803.3 204.9 L803.3 204.9 L795.3 188.1 L785.7 172.1 L774.6 157.2 L762.1 143.4 L748.3 131.0 L733.3 119.9 L717.4 110.3 L700.5 102.4 L683.0 96.1 L665.0 91.6 L646.6 88.9 L628.0 88.0 L609.4 88.9 L591.0 91.6 L573.0 96.1 L555.5 102.4 L538.6 110.3 L522.7 119.9 L507.7 131.0 L493.9 143.4 L481.4 157.2 L470.3 172.1 L460.7 188.1 L452.7 204.9 L452.7 204.9 L435.2 198.6 L417.2 194.1 L398.7 191.4 L380.2 190.6 L361.6 191.5 L343.2 194.2 L325.2 198.8 L307.6 205.1 L290.8 213.0 L274.9 222.6 L259.9 233.7 L246.2 246.2 L233.7 259.9 L222.6 274.9 L213.0 290.8 L205.1 307.6 L198.8 325.2 L194.2 343.2 L191.5 361.6 L190.6 380.2 L191.4 398.7 L194.1 417.2 L198.6 435.2 L204.9 452.7 L204.9 452.7 L188.1 460.7 L172.1 470.3 L157.2 481.4 L143.4 493.9 L131.0 507.7 L119.9 522.7 L110.3 538.6 L102.4 555.5 L96.1 573.0 L91.6 591.0 L88.9 609.4 L88.0 628.0 L88.9 646.6 L91.6 665.0 L96.1 683.0 L102.4 700.5 L110.3 717.4 L119.9 733.3 L131.0 748.3 L143.4 762.1 L157.2 774.6 L172.1 785.7 L188.1 795.3 L204.9 803.3 L204.9 803.3 L198.6 820.8 L194.1 838.8 L191.4 857.3 L190.6 875.8 L191.5 894.4 L194.2 912.8 L198.8 930.8 L205.1 948.4 L213.0 965.2 L222.6 981.1 L233.7 996.1 L246.2 1009.8 L259.9 1022.3 L274.9 1033.4 L290.8 1043.0 L307.6 1050.9 L325.2 1057.2 L343.2 1061.8 L361.6 1064.5 L380.2 1065.4 L398.7 1064.6 L417.2 1061.9 L435.2 1057.4 L452.7 1051.1 L452.7 1051.1 L460.7 1067.9 L470.3 1083.9 L481.4 1098.8 L493.9 1112.6 L507.7 1125.0 L522.7 1136.1 L538.6 1145.7 L555.5 1153.6 L573.0 1159.9 L591.0 1164.4 L609.4 1167.1 L628.0 1168.0 L646.6 1167.1 L665.0 1164.4 L683.0 1159.9 L700.5 1153.6 L717.4 1145.7 L733.3 1136.1 L748.3 1125.0 L762.1 1112.6 L774.6 1098.8 L785.7 1083.9 L795.3 1067.9 L803.3 1051.1 L803.3 1051.1 L820.8 1057.4 L838.8 1061.9 L857.3 1064.6 L875.8 1065.4 L894.4 1064.5 L912.8 1061.8 L930.8 1057.2 L948.4 1050.9 L965.2 1043.0 L981.1 1033.4 L996.1 1022.3 L1009.8 1009.8 L1022.3 996.1 L1033.4 981.1 L1043.0 965.2 L1050.9 948.4 L1057.2 930.8 L1061.8 912.8 L1064.5 894.4 L1065.4 875.8 L1064.6 857.3 L1061.9 838.8 L1057.4 820.8 L1051.1 803.3 Z'}
                              fill="none"
                              stroke={appearance === "dark" ? "#ffffff" : "#000000"}
                              strokeWidth="76"
                              strokeLinejoin="round"
                              strokeLinecap="round"
                            />
                          </g>
                          <path
                            d={'M398 378 L912 565 L730 618 Q675 638 645 690 L560 870 Z'}
                            fill={appearance === "dark" ? "#ffffff" : "#000000"}
                            stroke={appearance === "dark" ? "#ffffff" : "#000000"}
                            strokeWidth="76"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                          <image
                            href={appearance === "dark" ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"}
                            x="0"
                            y="0"
                            width="1256"
                            height="1256"
                            preserveAspectRatio="xMidYMid meet"
                            clipPath="url(#scessaai-chat-greeting-pointer-clip)"
                          />
                        </svg>
                      </span>
                      <h1 className="scessaai-chat-greeting select-none text-center text-[clamp(28px,4vw,42px)] font-normal leading-[1.2] tracking-[-0.035em]">
                        {greeting}
                      </h1>
                    </div>
                  </div>
                ) : (
                  <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col justify-end gap-3 pb-[158px] pt-3">
                    {messages.map((message) => {
                      if (message.role === "user") {
                        return (
                          <div
                            key={message.id}
                            className="flex w-full min-w-0 justify-end"
                          >
                            <div
                              data-message-role="user"
                              className="w-fit max-w-[min(82%,680px)] whitespace-pre-wrap break-words rounded-[24px] border px-4 py-3 text-[15px] leading-6 shadow-[0_2px_5px_rgba(0,0,0,0.045)]"
                              style={appearance === "dark"
                                ? { backgroundColor: "#222226", borderColor: "#4a4a53", color: "#e4e4e7" }
                                : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                            >
                              {renderMessageWithLinks(message.text, accentColor)}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={message.id}
                          data-message-role="assistant"
                          className="flex w-full min-w-0 justify-start"
                        >
                          <div
                            className="w-full min-w-0 max-w-full whitespace-pre-wrap break-words px-0 py-0 text-[15px] leading-6"
                            style={{ color: appearance === "dark" ? "#f4f4f5" : "#171717" }}
                          >
                            {renderMessageWithLinks(message.text, accentColor)}
                          </div>
                        </div>
                      );
                    })}

                    {isGenerating && (
                      <div className="flex w-full justify-start">
                        <div
                          aria-label="ScessaAI is responding"
                          className="flex h-11 w-fit min-w-[76px] items-center rounded-full border border-[#e7e7e7] bg-white px-5 shadow-[0_2px_5px_rgba(0,0,0,0.045)]"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-black/60 [animation-delay:-0.2s]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-black/60 [animation-delay:-0.1s]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-black/60" />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Subtle fade at the top edge of the conversation */}
              <div
                aria-hidden="true"
                className="scessaai-conversation-fade pointer-events-none absolute inset-x-0 top-0 z-10 h-8"
                style={{
                  background: appearance === "dark"
                    ? "linear-gradient(180deg, rgba(9,9,11,0.96) 0%, rgba(9,9,11,0.62) 58%, rgba(9,9,11,0) 100%)"
                    : "linear-gradient(180deg, rgba(255,255,255,0.86) 0%, rgba(255,255,255,0.42) 58%, rgba(255,255,255,0) 100%)",
                  backdropFilter: appearance === "dark" ? "none" : "blur(7px)",
                  WebkitBackdropFilter: appearance === "dark" ? "none" : "blur(7px)",
                }}
              />

              {/* ASKING BAR — original two-to-five-line behavior preserved */}

              <div className="scessaai-chat-composer-dock pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-5 pb-5">
                <div className="pointer-events-auto relative w-full max-w-[820px]">
                  {messages.length > 0 && !isConversationAtBottom && (
                    <button
                      type="button"
                      aria-label="Scroll to latest messages"
                      title="Scroll to latest messages"
                      data-scessaai-tooltip="Scroll to latest messages"
                      data-scessaai-tooltip-side="top"
                      onClick={() => scrollConversationToBottom("smooth")}
                      className="absolute -top-14 left-1/2 z-30 flex h-10 w-10 -translate-x-1/2 items-center justify-center rounded-full border border-[#e7e7e7] bg-white text-black shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all duration-200 hover:bg-[#fafafa] hover:shadow-[0_4px_12px_rgba(0,0,0,0.08)]"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5">
                        <path d="M12 4.5v14m-6-6 6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  )}
                  <div className="scessaai-chat-composer rounded-[28px] border border-[#e7e7e7] bg-white shadow-[0_5px_22px_rgba(0,0,0,0.065)]">
                  <div
                    className="flex flex-col transition-[min-height] duration-200 ease-out"
                    style={{
                      minHeight: `${128 + Math.max(0, composerTextHeight - 40) + (selectedAttachments.length ? 178 : 0)}px`,
                    }}
                    onPointerDown={(event) => {
                      const target = event.target as HTMLElement;

                      if (target.closest("button")) return;

                      textareaRef.current?.focus();
                    }}
                  >
                    <div className="scessaai-chat-composer-input-area min-h-0 flex-1 px-5 pt-4">
                      {selectedAttachments.length > 0 && (
                        <div
                          aria-label="Attached files and images"
                          className="mb-3 flex max-w-full items-start gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                        >
                          {selectedAttachments.map((attachment) => {
                            const iconKind = getAttachmentIconKind(attachment.file);
                            const isImage = iconKind === "image";
                            const isAudio = iconKind === "audio";
                            const isVideo = iconKind === "video";
                            const isMedia = isAudio || isVideo;
                            const format = getAttachmentFormat(attachment.file);
                            const isPlaying = playingAttachmentId === attachment.id;

                            // Percentage comes directly from Supabase TUS transfer progress.
                            // It stays below 100% until the object and metadata are both saved.
                            const progressIndicator = (
                              <div
                                role="progressbar"
                                aria-label={`Uploading ${attachment.file.name}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={attachment.progress}
                                className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[20px] backdrop-blur-[2px]"
                                style={{ backgroundColor: "var(--scessaai-upload-progress-overlay)" }}
                              >
                                <span
                                  className="text-[22px] font-semibold leading-none tracking-[-0.03em]"
                                  style={{ color: "var(--scessaai-upload-progress-color)" }}
                                >
                                  {attachment.progress}%
                                </span>
                              </div>
                            );

                            const uploadFailedIndicator = attachment.uploadFailed ? (
                              <div
                                className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-[20px] text-[11px] font-medium backdrop-blur-[2px]"
                                style={{ backgroundColor: "var(--scessaai-upload-progress-overlay)", color: "var(--scessaai-upload-progress-color)" }}
                                title={attachment.uploadError || "Upload failed"}
                              >
                                <span>Upload failed</span>
                                {attachment.uploadError && (
                                  <span className="max-w-[128px] text-center text-[9px] font-normal leading-3 opacity-75 line-clamp-2">
                                    {attachment.uploadError}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void uploadAttachmentWithProgress(
                                      attachment.file,
                                      attachment.id,
                                      attachment.storagePath,
                                    )
                                  }
                                  className="scessaai-surface-outline rounded-full border px-3 py-1.5 text-[11px] font-semibold transition"
                                >
                                  Retry
                                </button>
                              </div>
                            ) : null;

                            const removeButton = (
                              <button
                                type="button"
                                aria-label={`Remove ${attachment.file.name}`}
                                data-scessaai-no-tooltip
                                onClick={() => removeSelectedAttachment(attachment.id)}
                                className="scessaai-attachment-remove absolute left-2 top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full border opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100"
                              >
                                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                                  <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                                </svg>
                              </button>
                            );

                            return (
                              <div
                                key={attachment.id}
                                aria-label={`Attached ${format} file`}
                                className="scessaai-attachment-card group relative flex aspect-square h-[154px] w-[154px] shrink-0 flex-col overflow-hidden rounded-[20px] border"
                              >
                                {isImage && attachment.previewUrl ? (
                                  <img
                                    src={attachment.previewUrl}
                                    alt="Uploaded image"
                                    className="absolute inset-0 block h-full w-full object-contain"
                                  />
                                ) : (
                                  <div className="scessaai-attachment-visual absolute inset-0 flex items-center justify-center">
                                    {isMedia && attachment.previewUrl ? (
                                      <>
                                        <button
                                          type="button"
                                          aria-label={`${isPlaying ? "Pause" : "Play"} ${attachment.file.name}`}
                                          data-scessaai-no-tooltip
                                          onClick={() => toggleAttachmentPlayback(attachment.id)}
                                          className="scessaai-attachment-play z-[1] flex h-11 w-11 items-center justify-center rounded-full transition-colors"
                                        >
                                          {isPlaying ? (
                                            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
                                              <rect x="5.5" y="4.5" width="4.5" height="15" rx="1.2" />
                                              <rect x="14" y="4.5" width="4.5" height="15" rx="1.2" />
                                            </svg>
                                          ) : (
                                            <svg aria-hidden="true" viewBox="0 0 24 24" className="ml-0.5 h-5 w-5 fill-current">
                                              <path d="M7 4.9c0-.8.9-1.3 1.6-.9l11 6.5a1.7 1.7 0 0 1 0 2.9l-11 6.5c-.7.4-1.6-.1-1.6-.9V4.9Z" />
                                            </svg>
                                          )}
                                        </button>
                                        {isAudio ? (
                                          <audio
                                            ref={(node) => {
                                              if (node) attachmentMediaRefs.current.set(attachment.id, node);
                                              else attachmentMediaRefs.current.delete(attachment.id);
                                            }}
                                            src={attachment.previewUrl}
                                            preload="metadata"
                                            onPlay={() => setPlayingAttachmentId(attachment.id)}
                                            onPause={() => setPlayingAttachmentId((previous) => previous === attachment.id ? null : previous)}
                                            onEnded={() => setPlayingAttachmentId((previous) => previous === attachment.id ? null : previous)}
                                            className="hidden"
                                          />
                                        ) : (
                                          <video
                                            ref={(node) => {
                                              if (node) attachmentMediaRefs.current.set(attachment.id, node);
                                              else attachmentMediaRefs.current.delete(attachment.id);
                                            }}
                                            src={attachment.previewUrl}
                                            preload="metadata"
                                            onPlay={() => setPlayingAttachmentId(attachment.id)}
                                            onPause={() => setPlayingAttachmentId((previous) => previous === attachment.id ? null : previous)}
                                            onEnded={() => setPlayingAttachmentId((previous) => previous === attachment.id ? null : previous)}
                                            className="hidden"
                                          />
                                        )}
                                      </>
                                    ) : (
                                      <div className="scessaai-attachment-main-icon [&>svg]:!h-[42px] [&>svg]:!w-[42px]">
                                        <AttachmentTypeIcon kind={iconKind} />
                                      </div>
                                    )}
                                  </div>
                                )}

                                <div className="scessaai-attachment-format absolute bottom-2 left-2 z-[5] flex h-7 items-center gap-1.5 rounded-full px-2.5">
                                  <span className="flex h-[15px] w-[15px] shrink-0 items-center justify-center">
                                    <AttachmentTypeIcon kind={iconKind} />
                                  </span>
                                  <span className="text-[9px] font-semibold tracking-[0.06em]">
                                    {format}
                                  </span>
                                </div>

                                {removeButton}
                                {!attachment.ready && !attachment.uploadFailed && progressIndicator}
                                {uploadFailedIndicator}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={handleInputChange}
                        onKeyDown={handleTextareaKeyDown}
                        rows={2}
                        placeholder="Ask Scessa..."
                        aria-label="Ask Scessa"
                        onWheel={(event) => event.stopPropagation()}
                        className="block h-[40px] max-h-[100px] min-h-[40px] w-full resize-none overflow-y-hidden overscroll-contain bg-transparent text-[15px] leading-5 outline-none placeholder:text-neutral-400 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                      />
                    </div>

                    <div className="scessaai-chat-composer-controls flex min-w-0 shrink-0 items-center justify-between gap-2 px-4 pb-4">
                      {/* PLUS AND SELECTED OPTIONS */}

                      <div className="scessaai-chat-composer-left flex min-w-0 flex-1 items-center gap-2">
                        <div ref={plusMenuRef} className="relative shrink-0">
                          <button
                            type="button"
                            aria-label="Add"
                            aria-haspopup="menu"
                            aria-expanded={plusMenuOpen}
                            onClick={() => {
                              setPlusMenuOpen((value) => !value);
                              setMessageMenuOpen(false);
                              setModelMenuOpen(false);
                              setProfileMenuOpen(false);
                            }}
                            className="scessaai-chat-composer-plus group flex h-9 w-9 items-center justify-center bg-transparent transition-colors"
                          >
                            <Image
                              src="/icons/plus.svg"
                              alt=""
                              width={22}
                              height={22}
                              className="h-[22px] w-[22px]"
                            />
                          </button>

                          {plusMenuOpen && (
                            <div
                              role="menu"
                              aria-label="Composer options"
                              className="scessaai-chat-popover absolute bottom-[48px] left-0 z-[100] max-h-[calc(100vh-120px)] w-[280px] overflow-y-auto overscroll-contain rounded-[22px] border p-2 shadow-[0_10px_35px_rgba(0,0,0,0.09)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                              style={appearance === "dark"
                                ? { backgroundColor: "#222226", borderColor: "#4a4a53", color: "#e4e4e7" }
                                : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                            >
                              {plusMenuItems.map((item) => {
                                const isSelected = selectedPlusOptions.includes(item.label);
                                const isSelectable = item.kind === "tool";

                                return (
                                  <button
                                    key={item.label}
                                    type="button"
                                    role={isSelectable ? "menuitemcheckbox" : "menuitem"}
                                    aria-checked={isSelectable ? isSelected : undefined}
                                    onClick={() => handlePlusMenuItem(item)}
                                    className={[
                                      "group flex h-10 w-full items-center gap-3 rounded-full px-3 text-left text-[13px] transition-colors",
                                      item.label === "Study Mode" ? "mt-2 border-t border-black/[0.06] pt-2 h-[46px]" : "",
                                      isSelected
                                        ? (appearance === "dark" ? "bg-[#414149] text-neutral-100" : "bg-[#eff6ff] text-[#2563eb]")
                                        : (appearance === "dark" ? "hover:bg-white/[0.07]" : "hover:bg-black/[0.04]"),
                                    ].join(" ")}
                                  >
                                    <Image
                                      src={item.icon}
                                      alt=""
                                      width={22}
                                      height={22}
                                      className="h-[22px] w-[22px] shrink-0"
                                    />
                                    <span>{item.label}</span>
                                    {isSelected && (
                                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={`ml-auto h-4 w-4 shrink-0 ${appearance === "dark" ? "text-neutral-300" : "text-[#2563eb]"}`}>
                                        <path d="m5 12.5 4.2 4.2L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                      </svg>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <input
                          ref={filesInputRef}
                          type="file"
                          multiple
                          className="hidden"
                          aria-label="Choose files and images"
                          onChange={handleAttachmentSelection}
                        />

                        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                          {selectedPlusOptions.map((option) => (
                            <button
                              key={option}
                              type="button"
                              aria-label={`Remove @${option}`}
                              data-scessaai-no-tooltip
                              onClick={() => setSelectedPlusOptions((previous) => previous.filter((item) => item !== option))}
                              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12px] transition-colors ${appearance === "dark" ? "border-[#52525b] bg-[#3a3a41] text-neutral-200 hover:bg-[#45454d]" : "border-[#bfdbfe] bg-[#eff6ff] text-[#2563eb] hover:bg-[#dbeafe]"}`}
                            >
                              <span className="font-medium">@{option}</span>
                              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={`h-3 w-3 ${appearance === "dark" ? "text-neutral-300" : "text-[#2563eb]"}`}>
                                <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                              </svg>
                            </button>
                          ))}
                        </div>
                      </div>
                      {/* MODEL SELECTOR, MIC AND SEND */}

                      <div className="scessaai-chat-composer-tools flex min-w-0 items-center gap-2">
                        <div ref={modelMenuRef} className="relative min-w-0">
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-expanded={modelMenuOpen}
                            onClick={() => {
                              setModelMenuOpen((value) => !value);
                              setPlusMenuOpen(false);
                              setMessageMenuOpen(false);
                              setProfileMenuOpen(false);
                            }}
                            className="scessaai-chat-model-trigger flex h-10 max-w-[190px] items-center gap-3 rounded-full border px-4 text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:shadow-[0_4px_12px_rgba(0,0,0,0.07)]"
                            style={appearance === "dark"
                              ? { backgroundColor: "#202023", borderColor: "rgba(255,255,255,0.14)", color: "#f4f4f5" }
                              : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                          >
                            <span className="truncate">
                              {selectedModel.name}
                            </span>

                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              className={[
                                "h-4 w-4 shrink-0 transition-transform",
                                modelMenuOpen ? "rotate-180" : "",
                              ].join(" ")}
                            >
                              <polyline points="6,9 12,15 18,9" />
                            </svg>
                          </button>

                          {modelMenuOpen && (
                              <div
                                role="dialog"
                                aria-label="Select AI model"
                                className="scessaai-chat-popover absolute bottom-[48px] right-0 z-[100] flex max-h-[min(72vh,650px)] w-[min(360px,calc(100vw-32px))] flex-col overflow-hidden rounded-[24px] border p-2 shadow-[0_12px_40px_rgba(0,0,0,0.10)]"
                                style={appearance === "dark"
                                  ? { backgroundColor: "#222226", borderColor: "#4a4a53", color: "#e4e4e7" }
                                  : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                              >
                                <div className="shrink-0 px-2 pb-2 pt-2">
                                  <input
                                    type="search"
                                    value={modelSearch}
                                    onChange={(event) => setModelSearch(event.target.value)}
                                    placeholder="Search models or providers..."
                                    aria-label="Search AI models"
                                    className="h-10 w-full rounded-full border px-4 text-[13px] font-normal outline-none shadow-[0_1px_3px_rgba(0,0,0,0.025)] placeholder:text-neutral-400 focus:border-black/30"
                                    style={appearance === "dark"
                                      ? { backgroundColor: "#111114", borderColor: "#414149", color: "#f4f4f5" }
                                      : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                                  />
                                </div>

                                <div className="model-picker-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
                                  {filteredProductModes.map((model) => (
                                    <button key={model.id} type="button" onClick={() => {
                                      setSelectedModelId(model.id);
                                      setModelMenuOpen(false);
                                      setModelSearch("");
                                    }} className="scessaai-chat-model-option flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[14px] font-normal transition-colors hover:bg-black/[0.045]">
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate">{model.name}</span>
                                        <span className="mt-0.5 block truncate text-[12px] text-neutral-500">ScessaAI</span>
                                      </span>
                                      {selectedModelId === model.id && (
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0"><polyline points="5,12 10,17 19,7" /></svg>
                                      )}
                                    </button>
                                  ))}

                                  {modelCatalogueLoading && (
                                    <div className="flex items-center gap-2 px-3 py-4 text-[13px] text-neutral-500">
                                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-black/20 border-t-black" />
                                      Loading models...
                                    </div>
                                  )}

                                  {!modelCatalogueLoading && modelCatalogueError && (
                                    <div className="px-3 py-3">
                                      <div className="text-[13px] leading-5 text-red-600">{modelCatalogueError}</div>
                                      <button type="button" onClick={() => void retryModelCatalogue()} className="mt-2 h-9 rounded-full border border-[#e7e7e7] bg-white px-4 text-[12px] shadow-sm transition-colors hover:bg-neutral-50">Retry</button>
                                    </div>
                                  )}

                                  {!modelCatalogueLoading && !modelCatalogueError && filteredRemoteModels.map((model) => (
                                    <button key={model.id} type="button" title={model.id} onClick={() => {
                                      setSelectedModelId(model.id);
                                      setModelMenuOpen(false);
                                      setModelSearch("");
                                    }} className="scessaai-chat-model-option flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[14px] font-normal transition-colors hover:bg-black/[0.045]">
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate">{model.name}</span>
                                        <span className="mt-0.5 block truncate text-[12px] text-neutral-500">{formatProviderName(model.provider)}</span>
                                      </span>
                                      {selectedModelId === model.id && (
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0"><polyline points="5,12 10,17 19,7" /></svg>
                                      )}
                                    </button>
                                  ))}

                                  {filteredSunoModels.map((model) => (
                                    <div key={model.id} aria-disabled="true" title="Suno music generation requires its own integration" className="scessaai-chat-model-option flex min-h-[48px] w-full cursor-not-allowed items-center rounded-xl px-3 py-2 text-left text-[14px] font-normal opacity-60">
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate">{model.name}</span>
                                        <span className="mt-0.5 block truncate text-[12px] text-neutral-500">{model.provider}</span>
                                      </span>
                                    </div>
                                  ))}

                                  {!modelCatalogueLoading && !modelCatalogueError && filteredRemoteModels.length === 0 && filteredProductModes.length === 0 && filteredSunoModels.length === 0 && (
                                    <div className="px-3 py-4 text-[13px] leading-5 text-neutral-500">No matching models were found.</div>
                                  )}
                                </div>
                              </div>
                          )}
                        </div>

                        <button
                          type="button"
                          aria-label="Dictate"
                          data-scessaai-tooltip="Dictate"
                          data-scessaai-tooltip-side="top"
                          onClick={() => {
                            if (!user) {
                              router.push("/login");
                              return;
                            }

                            setVoiceActive((value) => !value);
                          }}
                          className="scessaai-chat-dictate group flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-colors duration-150"
                        >
                          <Image
                            src="/icons/mic.svg"
                            alt=""
                            width={22}
                            height={22}
                            className="h-[22px] w-[22px]"
                          />
                        </button>

                        <MultiactionButton
                          state={actionState}
                          onClick={handleMultiaction}
                          accentColor={accentColor}
                        />
                      </div>
                    </div>
                  </div>
                  </div>
                </div>
              </div>
            </div>
            </div>
          )}
        </section>


        {accountSwitching && (
          <div
            role="status"
            aria-live="polite"
            aria-label={`Switching to ${switchingAccountName || "another account"}`}
            className="fixed inset-0 z-[250] flex flex-col items-center justify-center gap-5 backdrop-blur-md"
            style={{
              backgroundColor: appearance === "dark"
                ? "rgba(8, 8, 8, 0.88)"
                : "rgba(255, 255, 255, 0.88)",
              color: appearance === "dark" ? "#f5f5f5" : "#171717",
            }}
          >
            <svg className="h-12 w-12 animate-spin" viewBox="0 0 48 48" fill="none" aria-hidden="true">
              <circle cx="24" cy="24" r="19" stroke="currentColor" strokeOpacity="0.12" strokeWidth="3.5" />
              <path d="M24 5a19 19 0 0 1 19 19" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M24 43A19 19 0 0 1 5 24" stroke="currentColor" strokeOpacity="0.32" strokeWidth="3.5" strokeLinecap="round" />
            </svg>
            <div className="text-center">
              <p className="text-[15px] font-medium">Switching account</p>
              <p className="mt-1 text-[13px] opacity-65">{switchingAccountName}</p>
            </div>
          </div>
        )}

      </div>
    </main>
  );
}
