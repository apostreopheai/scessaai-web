"use client";

import Image from "next/image";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  ChangeEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent,
  WheelEvent,
  ReactNode,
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
import {
  clearAccountSessionReference,
  ensureAccountSession,
  getAccountSessionReference,
} from "@/lib/account-sessions";
import { Upload as TusUpload } from "tus-js-client";
import {
  CHAT_ATTACHMENTS_BUCKET,
  deleteSupabaseChatAttachment,
  getSupabaseAccessToken,
  getSupabaseClient,
  getSupabaseStorageConfig,
} from "@/lib/supabase";
import { MultiactionButton } from "@/components/multiaction-icons";
import ScessaLogoLoader from "@/components/scessaai-logo-loader";
import NotificationHost from "@/components/notification-host";
import PluginsInterface from "@/components/plugins-interface";
import LibraryInterface from "@/components/library-interface";
import ImageInterface from "@/components/image-interface";
import ProjectsInterface from "@/components/projects-interface";

const BACKEND_URL = (
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  (process.env.NODE_ENV === "production"
    ? "https://scessaai-backend.vercel.app"
    : "http://localhost:4000")
).replace(/\/$/, "");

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

const DEFAULT_FREE_MODEL_ID = "nvidia/nemotron-3.5-lightning:free";

const DEFAULT_FREE_MODEL_OPTION: ModelOption = {
  id: DEFAULT_FREE_MODEL_ID,
  name: "Nemotron 3.5 Lightning",
  provider: "nvidia",
  type: "model",
  isFree: true,
};

const MODEL_PROVIDER_GROUPS = [
  { id: "openai", label: "ChatGPT" },
  { id: "anthropic", label: "Claude" },
  { id: "google", label: "Gemini" },
  { id: "perplexity", label: "Perplexity" },
  { id: "x-ai", label: "Grok" },
  { id: "nvidia", label: "NVIDIA" },
] as const;

// Ordered curated allowlists: at most five current, general-purpose chat models
// per provider. Provider catalogue results remain dynamic, but only these
// explicitly selected flagship families can appear in the picker.
const BEST_MODEL_PATTERNS: Record<string, RegExp[]> = {
  openai: [
    /gpt[-\s]?6\.3[-\s]?astra/i,
    /gpt[-\s]?6\.2[-\s]?sol/i,
    /gpt[-\s]?6\.1[-\s]?terra/i,
    /gpt[-\s]?6[-\s]?luna/i,
    /gpt[-\s]?6\.2[-\s]?astra/i,
  ],
  anthropic: [
    /claude[-\s]+opus[-\s]+5\.6/i,
    /claude[-\s]+sonnet[-\s]+5\.6/i,
    /claude[-\s]+fable[-\s]+5\.2/i,
    /claude[-\s]+haiku[-\s]+5\.5/i,
  ],
  google: [
    /gemini[-\s]+helium[-\s]+latest/i,
    /gemini[-\s]+helium(?![-\s]+latest)/i,
    /gemini[-\s]+(?:carbon(?:[-\s]+latest)?|4[-\s]+carbon)/i,
    /gemini[-\s]+(?:neon(?:[-\s]+latest)?|4[-\s]+neon)/i,
    /gemini[-\s]+4[-\s]+hydrogen/i,
  ],
  perplexity: [
    /sonar[-\s]+pro[-\s]+search/i,
    /sonar[-\s]+deep[-\s]+research/i,
    /sonar[-\s]+reasoning[-\s]+pro/i,
    /sonar[-\s]+pro/i,
    /sonar(?!.*(?:decider|guardian|embed|reasoning))/i,
  ],
  "x-ai": [
    /grok[-\s]+4\.7(?:\b|$)/i,
    /grok[-\s]+4\.6(?:\b|$)/i,
    /grok[-\s]+4\.5(?:\b|$)/i,
    /grok[-\s]+4\.3(?:\b|$)/i,
    /grok[-\s]+4\.20(?:[-\s]+multi[-\s]?agent)?/i,
  ],
  nvidia: [
    /nemotron[-\s]+3\.5[-\s]+super[-\s]+vl/i,
    /nemotron[-\s]+3\.5[-\s]+lightning/i,
    /nemotron[-\s]+3(?:\.5)?[-\s]+ultra/i,
    /nemotron[-\s]+3(?:\.5)?[-\s]+nano[-\s]+omni/i,
    /nemotron[-\s]+3\.5[-\s]+bolt/i,
  ],
};

const BATCH_MODEL_PATTERN = /(?:\(\s*batch\s*\)|\bbatch\b|:batch(?:$|[/:._-])|[-_.]batch(?:$|[-_.]))/i;
const NON_CHAT_MODEL_PATTERN = /\b(?:embedding|embeddings|embed|rerank|moderation|transcrib(?:e|er|tion)|speech[-\s]?to[-\s]?text|text[-\s]?to[-\s]?speech|\btts\b|\basr\b|decider|guardian|image[-\s]?generation)\b/i;

const PROVIDER_LOGO_PATHS: Record<string, string> = {
  openai: "/icons/chatgpt.svg",
  anthropic: "/icons/claude.svg",
  google: "/icons/gemini.svg",
  perplexity: "/icons/perplexity.svg",
  "x-ai": "/icons/grok.svg",
  nvidia: "/icons/nvidia.svg",
};

function isBatchModel(model: Pick<OpenRouterModel, "id" | "name">) {
  return BATCH_MODEL_PATTERN.test(`${model.id} ${model.name}`);
}

function isSelectableChatModel(model: OpenRouterModel) {
  const label = `${model.id} ${model.name}`;
  return !isBatchModel(model) && !NON_CHAT_MODEL_PATTERN.test(label);
}

function ProviderLogo({ provider, size = 20 }: { provider: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const src = PROVIDER_LOGO_PATHS[provider.toLowerCase()];
  const fallback = ({ openai: "O", anthropic: "C", google: "G", perplexity: "P", "x-ai": "X", nvidia: "N" } as Record<string, string>)[provider.toLowerCase()] || provider.slice(0, 1).toUpperCase();

  if (!src || failed) {
    return (
      <span
        aria-label={formatProviderName(provider)}
        className="inline-flex shrink-0 items-center justify-center rounded-full bg-neutral-200 text-[10px] font-semibold text-neutral-700 dark:bg-white/10 dark:text-neutral-200"
        style={{ width: size, height: size }}
      >
        {fallback}
      </span>
    );
  }

  return (
    <Image
      src={src}
      alt={`${formatProviderName(provider)} logo`}
      width={size}
      height={size}
      className="shrink-0 object-contain"
      onError={() => setFailed(true)}
      unoptimized
    />
  );
}

const greetings = [
  "How can I help you?",
  "What can you help me with?",
  "What are you working on?",
  "What would you like to explore?",
  "What can we create today?",
  "What would you like to know?",
  "How can Scessa help?",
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

interface WebSource {
  url: string;
  title: string;
  domain: string;
}

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  sources?: WebSource[];
  isStreaming?: boolean;
}

type WorkspacePanelTab = "all" | "files" | "images" | "code" | "sources";

type WorkspacePanelAsset = {
  storagePath: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  previewUrl?: string;
  ready: boolean;
};

type WorkspaceCodeSnippet = {
  id: string;
  messageId: number;
  title: string;
  language: string;
  code: string;
};

type WorkspacePanelPreview =
  | { kind: "asset"; asset: WorkspacePanelAsset; url: string; textContent?: string }
  | { kind: "snippet"; snippet: WorkspaceCodeSnippet }
  | { kind: "source"; source: WebSource };

function extractWorkspaceCodeSnippets(chatMessages: ChatMessage[]): WorkspaceCodeSnippet[] {
  const snippets: WorkspaceCodeSnippet[] = [];
  for (const message of chatMessages) {
    const fencePattern = /```([\w+#.-]*)[ \t]*\r?\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    let index = 0;
    while ((match = fencePattern.exec(message.text)) !== null) {
      const code = (match[2] || "").replace(/\n$/, "");
      if (!code.trim()) continue;
      const language = (match[1] || "text").trim().toLowerCase();
      snippets.push({
        id: `${message.id}-${index++}`,
        messageId: message.id,
        title: language === "text" ? "Code snippet" : `${language.toUpperCase()} code`,
        language,
        code,
      });
    }
  }
  return snippets;
}

function getWorkspaceAssetIconKind(name: string, contentType: string): AttachmentIconKind {
  const lowerName = name.toLowerCase();
  const lowerType = contentType.toLowerCase();
  if (lowerType.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|avif)$/i.test(lowerName)) return "image";
  if (lowerType === "application/pdf" || lowerName.endsWith(".pdf")) return "pdf";
  if (/\.(doc|docx|odt|rtf)$/i.test(lowerName) || lowerType.includes("word")) return "document";
  if (/\.(xls|xlsx|csv|ods)$/i.test(lowerName) || lowerType.includes("sheet") || lowerType.includes("excel")) return "spreadsheet";
  if (/\.(ppt|pptx|odp)$/i.test(lowerName) || lowerType.includes("presentation") || lowerType.includes("powerpoint")) return "presentation";
  if (lowerType.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(lowerName)) return "audio";
  if (lowerType.startsWith("video/") || /\.(mp4|mov|avi|mkv|webm)$/i.test(lowerName)) return "video";
  if (/\.(zip|rar|7z|tar|gz)$/i.test(lowerName)) return "archive";
  if (/\.(js|jsx|ts|tsx|py|java|c|cpp|cs|html|css|json|xml|yml|yaml|sql|sh|md|txt)$/i.test(lowerName) || lowerType.startsWith("text/")) return "code";
  return "file";
}

function formatWorkspaceFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "File";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface RecentChat {
  id: number;
  title: string;
  group: "Today" | "Yesterday" | "Older";
  messages?: ChatMessage[];
  pinned?: boolean;
  isLocked?: boolean;
  lockSalt?: string;
  lockHash?: string;
  projectName?: string;
}

type SidebarChatIconName = "pin" | "rename" | "share" | "link" | "lock" | "project" | "delete";

const SIDEBAR_CHAT_ICON_PATHS: Record<SidebarChatIconName, string> = {
  pin: "/icons/pin.svg",
  rename: "/icons/edit.svg",
  share: "/icons/share.svg",
  link: "/icons/link.svg",
  lock: "/icons/lock.svg",
  project: "/icons/projects.svg",
  delete: "/icons/delete.svg",
};

function SidebarChatIcon({ name, className = "h-4 w-4" }: { name: SidebarChatIconName; className?: string }) {
  return (
    <Image
      src={SIDEBAR_CHAT_ICON_PATHS[name]}
      alt=""
      aria-hidden="true"
      width={16}
      height={16}
      className={`scessaai-sidebar-action-icon ${className}`}
      unoptimized
    />
  );
}

function deriveChatTopicTitle(prompt: string): string {
  const firstSentence = String(prompt || "")
    .replace(/@[\w-]+/g, " ")
    .split(/\n|(?<=[.!?])\s+/)[0]
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  let topic = firstSentence
    .replace(/^(?:please\s+)?(?:can you|could you|would you|will you|tell me|explain|describe|what is|what are|who is|who are|when is|where is|why is|why are|how does|how do|how can|how to|compare|difference between|make|create|build|write|draft|generate|show me|give me|help me(?:\s+with)?|find|search for)\s+/i, "")
    .replace(/^(?:please|kindly|compare|explain|describe|build|create|make|write|draft|generate|show me|give me|about|difference between)\s+/i, "")
    .replace(/\b(?:in detail|step by step|in simple words|with examples|for me|please)\b/gi, " ")
    .replace(/[?!.,:;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!topic) topic = firstSentence;
  if (!topic) return "New chat";

  // Keep a topic-like phrase rather than a full sentence in the chat list/header.
  const words = topic.split(" ");
  if (words.length > 7) {
    const stopWords = new Set(["a", "an", "the", "is", "are", "was", "were", "for", "to", "of", "in", "on", "and", "or", "with", "from", "by", "about", "please", "me", "my", "your", "you", "can", "could", "would", "should", "what", "how", "why", "when", "where"]);
    const compact = words.filter((word, index) => index === 0 || !stopWords.has(word.toLowerCase()));
    topic = compact.slice(0, 6).join(" ");
  }

  if (topic.length > 48) {
    topic = `${topic.slice(0, 45).replace(/\s+\S*$/, "").trim()}…`;
  }

  return topic.charAt(0).toLocaleUpperCase() + topic.slice(1);
}

function createChatLockSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function hashChatLockPassphrase(passphrase: string, saltHex: string): Promise<string> {
  const salt = new Uint8Array(saltHex.match(/.{1,2}/g)?.map((part) => Number.parseInt(part, 16)) ?? []);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 150000, hash: "SHA-256" }, key, 256);
  return Array.from(new Uint8Array(bits), (value) => value.toString(16).padStart(2, "0")).join("");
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
  type: "model";
  isFree?: boolean;
}

const SCESSAAI_BADGE_RING_PATH = "M1051.1 803.3 L1067.9 795.3 L1083.9 785.7 L1098.8 774.6 L1112.6 762.1 L1125.0 748.3 L1136.1 733.3 L1145.7 717.4 L1153.6 700.5 L1159.9 683.0 L1164.4 665.0 L1167.1 646.6 L1168.0 628.0 L1167.1 609.4 L1164.4 591.0 L1159.9 573.0 L1153.6 555.5 L1145.7 538.6 L1136.1 522.7 L1125.0 507.7 L1112.6 493.9 L1098.8 481.4 L1083.9 470.3 L1067.9 460.7 L1051.1 452.7 L1051.1 452.7 L1057.4 435.2 L1061.9 417.2 L1064.6 398.7 L1065.4 380.2 L1064.5 361.6 L1061.8 343.2 L1057.2 325.2 L1050.9 307.6 L1043.0 290.8 L1033.4 274.9 L1022.3 259.9 L1009.8 246.2 L996.1 233.7 L981.1 222.6 L965.2 213.0 L948.4 205.1 L930.8 198.8 L912.8 194.2 L894.4 191.5 L875.8 190.6 L857.3 191.4 L838.8 194.1 L820.8 198.6 L803.3 204.9 L803.3 204.9 L795.3 188.1 L785.7 172.1 L774.6 157.2 L762.1 143.4 L748.3 131.0 L733.3 119.9 L717.4 110.3 L700.5 102.4 L683.0 96.1 L665.0 91.6 L646.6 88.9 L628.0 88.0 L609.4 88.9 L591.0 91.6 L573.0 96.1 L555.5 102.4 L538.6 110.3 L522.7 119.9 L507.7 131.0 L493.9 143.4 L481.4 157.2 L470.3 172.1 L460.7 188.1 L452.7 204.9 L452.7 204.9 L435.2 198.6 L417.2 194.1 L398.7 191.4 L380.2 190.6 L361.6 191.5 L343.2 194.2 L325.2 198.8 L307.6 205.1 L290.8 213.0 L274.9 222.6 L259.9 233.7 L246.2 246.2 L233.7 259.9 L222.6 274.9 L213.0 290.8 L205.1 307.6 L198.8 325.2 L194.2 343.2 L191.5 361.6 L190.6 380.2 L191.4 398.7 L194.1 417.2 L198.6 435.2 L204.9 452.7 L204.9 452.7 L188.1 460.7 L172.1 470.3 L157.2 481.4 L143.4 493.9 L131.0 507.7 L119.9 522.7 L110.3 538.6 L102.4 555.5 L96.1 573.0 L91.6 591.0 L88.9 609.4 L88.0 628.0 L88.9 646.6 L91.6 665.0 L96.1 683.0 L102.4 700.5 L110.3 717.4 L119.9 733.3 L131.0 748.3 L143.4 762.1 L157.2 774.6 L172.1 785.7 L188.1 795.3 L204.9 803.3 L204.9 803.3 L198.6 820.8 L194.1 838.8 L191.4 857.3 L190.6 875.8 L191.5 894.4 L194.2 912.8 L198.8 930.8 L205.1 948.4 L213.0 965.2 L222.6 981.1 L233.7 996.1 L246.2 1009.8 L259.9 1022.3 L274.9 1033.4 L290.8 1043.0 L307.6 1050.9 L325.2 1057.2 L343.2 1061.8 L361.6 1064.5 L380.2 1065.4 L398.7 1064.6 L417.2 1061.9 L435.2 1057.4 L452.7 1051.1 L452.7 1051.1 L460.7 1067.9 L470.3 1083.9 L481.4 1098.8 L493.9 1112.6 L507.7 1125.0 L522.7 1136.1 L538.6 1145.7 L555.5 1153.6 L573.0 1159.9 L591.0 1164.4 L609.4 1167.1 L628.0 1168.0 L646.6 1167.1 L665.0 1164.4 L683.0 1159.9 L700.5 1153.6 L717.4 1145.7 L733.3 1136.1 L748.3 1125.0 L762.1 1112.6 L774.6 1098.8 L785.7 1083.9 L795.3 1067.9 L803.3 1051.1 L803.3 1051.1 L820.8 1057.4 L838.8 1061.9 L857.3 1064.6 L875.8 1065.4 L894.4 1064.5 L912.8 1061.8 L930.8 1057.2 L948.4 1050.9 L965.2 1043.0 L981.1 1033.4 L996.1 1022.3 L1009.8 1009.8 L1022.3 996.1 L1033.4 981.1 L1043.0 965.2 L1050.9 948.4 L1057.2 930.8 L1061.8 912.8 L1064.5 894.4 L1065.4 875.8 L1064.6 857.3 L1061.9 838.8 L1057.4 820.8 L1051.1 803.3 Z";
const SCESSAAI_POINTER_PATH = "M398 378 L912 565 L730 618 Q675 638 645 690 L560 870 Z";

const GENERATION_STATUS_PHRASES: Record<
  "thinking" | "searching" | "generating",
  string[]
> = {
  thinking: [
    "Thinking through your question",
    "Understanding what you need",
    "Planning the clearest explanation",
    "Checking the relevant context",
  ],
  searching: [
    "Searching the web",
    "Reviewing useful sources",
    "Comparing information",
    "Checking source details",
    "Putting the findings together",
  ],
  generating: [
    "Writing a response",
    "Organizing the explanation",
    "Checking the important details",
    "Preparing examples",
    "Polishing the answer",
  ],
};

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

      const normalizedModel = model as OpenRouterModel;
      return (
        ALLOWED_PROVIDERS.has(getModelProvider(normalizedModel)) &&
        isSelectableChatModel(normalizedModel)
      );
    },
  );
}

function formatMessageDateTime(messageId: number) {
  const timestamp = Number.isFinite(messageId) && messageId > 100_000_000_000
    ? messageId
    : Date.now();

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));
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


type AnswerChartSeries = {
  name?: string;
  values: number[];
};

type AnswerChartSpec = {
  type: "bar" | "line" | "doughnut" | "donut";
  title?: string;
  xLabel?: string;
  yLabel?: string;
  categories: string[];
  series: AnswerChartSeries[];
};

const ANSWER_CHART_COLORS = [
  "var(--scessaai-accent, #5b5bd6)",
  "#159b78",
  "#d58a32",
  "#8b6acb",
  "#3988c9",
  "#c46c86",
];

function AnswerChart({ source, appearance }: { source: string; appearance: "light" | "dark" }) {
  let spec: AnswerChartSpec | null = null;

  try {
    const parsed = JSON.parse(source) as Partial<AnswerChartSpec>;
    const type = parsed.type === "donut" ? "doughnut" : parsed.type;
    const categories = Array.isArray(parsed.categories) ? parsed.categories : [];
    const series = Array.isArray(parsed.series) ? parsed.series : [];
    const validSeries = series.every((item) =>
      item &&
      Array.isArray(item.values) &&
      item.values.length === categories.length &&
      item.values.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0),
    );

    if (
      (type === "bar" || type === "line" || type === "doughnut") &&
      categories.length >= 2 &&
      categories.length <= 24 &&
      series.length >= 1 &&
      series.length <= 6 &&
      validSeries &&
      (type !== "doughnut" || series.length === 1)
    ) {
      spec = {
        type,
        title: typeof parsed.title === "string" ? parsed.title : undefined,
        xLabel: typeof parsed.xLabel === "string" ? parsed.xLabel : undefined,
        yLabel: typeof parsed.yLabel === "string" ? parsed.yLabel : undefined,
        categories: categories.map((value) => String(value)),
        series: series as AnswerChartSeries[],
      };
    }
  } catch {
    spec = null;
  }

  if (!spec) {
    return (
      <pre className="my-3 max-w-full overflow-x-auto rounded-2xl border border-black/10 bg-black/[0.035] p-3 text-xs dark:border-white/10 dark:bg-white/[0.045]">
        <code>{source}</code>
      </pre>
    );
  }

  const width = 720;
  const height = 350;
  const left = 58;
  const right = 22;
  const top = 34;
  const bottom = 66;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const values = spec.series.flatMap((item) => item.values);
  const maximum = Math.max(1, ...values);
  const gridColor = appearance === "dark" ? "rgba(255,255,255,.13)" : "rgba(0,0,0,.10)";
  const textColor = appearance === "dark" ? "#d4d4d8" : "#52525b";
  const background = appearance === "dark" ? "#17171b" : "#ffffff";
  const fmt = (value: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value);

  const legend = spec.type === "doughnut"
    ? spec.categories.map((name, index) => ({ name, color: ANSWER_CHART_COLORS[index % ANSWER_CHART_COLORS.length] }))
    : spec.series.map((item, index) => ({ name: item.name || `Series ${index + 1}`, color: ANSWER_CHART_COLORS[index % ANSWER_CHART_COLORS.length] }));

  let doughnutPaths: Array<{ path: string; color: string }> = [];
  if (spec.type === "doughnut") {
    const valuesForSlices = spec.series[0].values;
    const total = valuesForSlices.reduce((sum, value) => sum + value, 0);
    if (total > 0) {
      let angle = -Math.PI / 2;
      const cx = width / 2;
      const cy = 174;
      const outerRadius = 112;
      const innerRadius = 66;
      doughnutPaths = valuesForSlices.map((value, index) => {
        const nextAngle = angle + (value / total) * Math.PI * 2;
        const x1 = cx + Math.cos(angle) * outerRadius;
        const y1 = cy + Math.sin(angle) * outerRadius;
        const x2 = cx + Math.cos(nextAngle) * outerRadius;
        const y2 = cy + Math.sin(nextAngle) * outerRadius;
        const ix2 = cx + Math.cos(nextAngle) * innerRadius;
        const iy2 = cy + Math.sin(nextAngle) * innerRadius;
        const ix1 = cx + Math.cos(angle) * innerRadius;
        const iy1 = cy + Math.sin(angle) * innerRadius;
        const largeArc = nextAngle - angle > Math.PI ? 1 : 0;
        const path = [
          `M ${x1} ${y1}`,
          `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2} ${y2}`,
          `L ${ix2} ${iy2}`,
          `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${ix1} ${iy1}`,
          "Z",
        ].join(" ");
        angle = nextAngle;
        return { path, color: ANSWER_CHART_COLORS[index % ANSWER_CHART_COLORS.length] };
      });
    }
  }

  return (
    <section className="scessaai-answer-chart my-4 min-w-0 max-w-full overflow-hidden rounded-[20px] border p-3 sm:p-4" style={{ background, borderColor: gridColor, color: appearance === "dark" ? "#f4f4f5" : "#18181b" }}>
      {spec.title && <h4 className="mb-2 px-1 text-[14px] font-semibold leading-5">{spec.title}</h4>}
      <div className="w-full min-w-0 overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={spec.title || `${spec.type} chart`} className="block h-auto w-full max-w-full">
          {spec.type === "doughnut" ? (
            <>
              {doughnutPaths.map((slice, index) => <path key={index} d={slice.path} fill={slice.color} stroke={background} strokeWidth="2" />)}
              <text x={width / 2} y="170" textAnchor="middle" fill={textColor} fontSize="13">Total</text>
              <text x={width / 2} y="194" textAnchor="middle" fill="currentColor" fontSize="21" fontWeight="600">{fmt(values.reduce((sum, value) => sum + value, 0))}</text>
            </>
          ) : (
            <>
              {[0, 1, 2, 3, 4].map((tick) => {
                const y = top + (plotHeight / 4) * tick;
                const value = maximum * (1 - tick / 4);
                return (
                  <g key={tick}>
                    <line x1={left} y1={y} x2={width - right} y2={y} stroke={gridColor} strokeDasharray={tick === 4 ? "0" : "4 5"} />
                    <text x={left - 10} y={y + 4} textAnchor="end" fontSize="11" fill={textColor}>{fmt(value)}</text>
                  </g>
                );
              })}
              {spec.type === "bar" && spec.series.map((item, seriesIndex) => {
                const groupWidth = plotWidth / spec!.categories.length;
                const availableWidth = groupWidth * 0.72;
                const barWidth = Math.min(36, availableWidth / spec!.series.length);
                return item.values.map((value, categoryIndex) => {
                  const x = left + categoryIndex * groupWidth + (groupWidth - barWidth * spec!.series.length) / 2 + seriesIndex * barWidth;
                  const barHeight = (value / maximum) * plotHeight;
                  return <rect key={`${seriesIndex}-${categoryIndex}`} x={x} y={top + plotHeight - barHeight} width={Math.max(2, barWidth - 3)} height={barHeight} rx="5" fill={ANSWER_CHART_COLORS[seriesIndex % ANSWER_CHART_COLORS.length]} opacity=".92" />;
                });
              })}
              {spec.type === "line" && spec.series.map((item, seriesIndex) => {
                const groupWidth = plotWidth / Math.max(1, spec!.categories.length - 1);
                const points = item.values.map((value, index) => ({
                  x: left + index * groupWidth,
                  y: top + plotHeight - (value / maximum) * plotHeight,
                }));
                const d = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
                return (
                  <g key={seriesIndex}>
                    <path d={d} fill="none" stroke={ANSWER_CHART_COLORS[seriesIndex % ANSWER_CHART_COLORS.length]} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    {points.map((point, pointIndex) => <circle key={pointIndex} cx={point.x} cy={point.y} r="4.5" fill={ANSWER_CHART_COLORS[seriesIndex % ANSWER_CHART_COLORS.length]} stroke={background} strokeWidth="2" />)}
                  </g>
                );
              })}
              {spec.categories.map((category, index) => {
                const groupWidth = plotWidth / spec!.categories.length;
                const x = spec!.type === "line"
                  ? left + index * (plotWidth / Math.max(1, spec!.categories.length - 1))
                  : left + index * groupWidth + groupWidth / 2;
                const label = category.length > 13 ? `${category.slice(0, 12)}…` : category;
                return <text key={index} x={x} y={top + plotHeight + 24} textAnchor="middle" fontSize="11" fill={textColor}>{label}</text>;
              })}
            </>
          )}
        </svg>
      </div>
      {(spec.xLabel || spec.yLabel) && (
        <div className="mt-1 flex flex-wrap justify-between gap-2 px-1 text-[10px] opacity-65">
          <span>{spec.xLabel || ""}</span><span>{spec.yLabel || ""}</span>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-1">
        {legend.map((item, index) => (
          <span key={`${item.name}-${index}`} className="inline-flex min-w-0 items-center gap-1.5 text-[11px] leading-4" style={{ color: textColor }}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: item.color }} />
            <span className="max-w-[180px] truncate">{item.name}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

function MermaidDiagram({ code, appearance }: { code: string; appearance: "light" | "dark" }) {
  const reactId = useId();
  const safeId = `scessaai-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [svg, setSvg] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSvg("");
    setFailed(false);

    void import("mermaid")
      .then(async (module) => {
        const mermaid = module.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: appearance === "dark" ? "dark" : "neutral",
          fontFamily: "inherit",
        });
        return mermaid.render(safeId, code);
      })
      .then((result) => {
        if (!cancelled) setSvg(result.svg);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [appearance, code, safeId]);

  if (failed) {
    return <pre className="my-3 max-w-full overflow-x-auto rounded-2xl border border-black/10 bg-black/[0.035] p-3 text-xs dark:border-white/10 dark:bg-white/[0.045]"><code>{code}</code></pre>;
  }

  if (!svg) {
    return <div role="status" className="my-3 flex min-h-24 items-center justify-center rounded-2xl border border-black/10 text-xs text-neutral-500 dark:border-white/10 dark:text-neutral-400">Preparing diagram…</div>;
  }

  return <div className="scessaai-answer-diagram my-4 min-w-0 max-w-full overflow-x-auto rounded-[18px] border border-black/10 bg-white p-3 dark:border-white/10 dark:bg-[#17171b]" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function AnswerMarkdown({ text, accentColor, appearance }: { text: string; accentColor: string; appearance: "light" | "dark" }) {
  const components: Components = {
    h1: ({ children }) => <h2 className={`mb-3 mt-6 text-[23px] font-semibold leading-[1.25] tracking-[-0.025em] first:mt-0 ${appearance === "dark" ? "text-white" : "text-neutral-950"}`}>{children}</h2>,
    h2: ({ children }) => <h3 className={`mb-2.5 mt-5 text-[20px] font-semibold leading-[1.3] tracking-[-0.02em] first:mt-0 ${appearance === "dark" ? "text-white" : "text-neutral-950"}`}>{children}</h3>,
    h3: ({ children }) => <h4 className={`mb-2 mt-4 text-[17px] font-semibold leading-[1.35] first:mt-0 ${appearance === "dark" ? "text-zinc-200" : "text-neutral-800"}`}>{children}</h4>,
    h4: ({ children }) => <h5 className={`mb-1.5 mt-3 text-[15px] font-semibold leading-6 first:mt-0 ${appearance === "dark" ? "text-zinc-300" : "text-neutral-700"}`}>{children}</h5>,
    p: ({ children }) => <p className={`my-2.5 whitespace-normal text-[15px] font-normal leading-[1.72] last:mb-0 ${appearance === "dark" ? "text-zinc-300" : "text-neutral-700"}`}>{children}</p>,
    strong: ({ children }) => <strong className={`font-semibold ${appearance === "dark" ? "text-zinc-100" : "text-neutral-900"}`}>{children}</strong>,
    em: ({ children }) => <em className="italic">{children}</em>,
    ul: ({ children }) => <ul className={`my-2.5 list-disc space-y-1.5 pl-6 text-[15px] font-normal leading-[1.68] marker:opacity-75 ${appearance === "dark" ? "text-zinc-300 marker:text-zinc-500" : "text-neutral-700 marker:text-neutral-400"}`}>{children}</ul>,
    ol: ({ children }) => <ol className={`my-2.5 list-decimal space-y-1.5 pl-6 text-[15px] font-normal leading-[1.68] marker:font-normal marker:opacity-75 ${appearance === "dark" ? "text-zinc-300 marker:text-zinc-500" : "text-neutral-700 marker:text-neutral-400"}`}>{children}</ol>,
    li: ({ children }) => <li className="pl-0.5 font-normal">{children}</li>,
    blockquote: ({ children }) => <blockquote className="my-3 border-l-[3px] pl-4 text-[14px] leading-6 opacity-85" style={{ borderColor: accentColor }}>{children}</blockquote>,
    hr: () => <hr className="my-5 border-black/10 dark:border-white/10" />,
    a: ({ href, children }) => <a href={href} target={href?.startsWith("http") ? "_blank" : undefined} rel={href?.startsWith("http") ? "noopener noreferrer" : undefined} className="underline decoration-current/40 underline-offset-2 hover:decoration-current" style={{ color: accentColor }}>{children}</a>,
    table: ({ children }) => <div className="my-3 block w-full min-w-0 max-w-full box-border overflow-x-auto rounded-xl border border-black/10 dark:border-white/10"><table className="w-full min-w-[420px] border-collapse text-left text-[13px] leading-5">{children}</table></div>,
    thead: ({ children }) => <thead className="bg-black/[0.045] dark:bg-white/[0.07]">{children}</thead>,
    th: ({ children }) => <th className="border-b border-black/10 px-3 py-2.5 text-left font-semibold dark:border-white/10">{children}</th>,
    td: ({ children }) => <td className="border-b border-black/[0.07] px-3 py-2.5 align-top font-normal dark:border-white/[0.08]">{children}</td>,
    pre: ({ children }) => <div className="my-3 block w-full min-w-0 max-w-full box-border overflow-x-auto rounded-2xl border border-black/10 bg-black/[0.035] p-3 text-[13px] leading-6 dark:border-white/10 dark:bg-white/[0.045] [&_code]:block [&_code]:whitespace-pre">{children}</div>,
    code: ({ className, children }) => {
      const language = /language-([\w-]+)/i.exec(className || "")?.[1]?.toLowerCase();
      const source = String(children ?? "").replace(/\n$/, "");
      if (language === "mermaid") return <MermaidDiagram code={source} appearance={appearance} />;
      if (language === "chart") return <AnswerChart source={source} appearance={appearance} />;
      return <code className={className ? "font-mono text-[12px]" : "rounded-md bg-black/[0.06] px-1.5 py-0.5 font-mono text-[0.88em] dark:bg-white/[0.09]"}>{children}</code>;
    },
  };

  return (
    <div className="scessaai-answer-markdown block box-border min-w-0 w-full max-w-full text-[15px] font-normal leading-6 [overflow-wrap:anywhere]">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown>
    </div>
  );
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
      className="scessaai-chat-header-action-icon scessaai-no-icon-bubble group flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-colors duration-200"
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

function MessageActionButton({
  src,
  label,
  onClick,
  active = false,
  disabled = false,
}: {
  src: string;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active ? true : undefined}
      data-scessaai-tooltip={label}
      data-scessaai-tooltip-side="top"
      disabled={disabled}
      onClick={onClick}
      className={`scessaai-message-action-button flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-transparent transition-all duration-150 ${active ? "is-active" : ""}`}
    >
      <Image
        src={src}
        alt=""
        width={17}
        height={17}
        className="scessaai-message-action-icon h-[17px] w-[17px] object-contain"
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
      className="scessaai-liquid-icon scessaai-sidebar-hover-bubble group flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-all duration-200"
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
  const [settingsNavigationPending, setSettingsNavigationPending] = useState(false);

  // Prefetch Settings before the user selects it, so a large Settings bundle
  // does not make the click appear unresponsive on a slower connection.
  useEffect(() => {
    void router.prefetch("/settings/personalisation");
    void router.prefetch("/settings/storage");
  }, [router]);

  useEffect(() => {
    if (!settingsNavigationPending) return;
    const timeoutId = window.setTimeout(() => {
      setSettingsNavigationPending(false);
    }, 15000);
    return () => window.clearTimeout(timeoutId);
  }, [settingsNavigationPending]);

  // Viewport-level tooltips are desktop-only. Touch/mobile layouts never show tooltips.
  useEffect(() => {
    const tooltipMedia = window.matchMedia("(max-width: 767px), (hover: none), (pointer: coarse)");
    const clearNativeTitles = (root: ParentNode) => {
      const candidates: HTMLElement[] = [];
      if (root instanceof HTMLElement && root.hasAttribute("title")) candidates.push(root);
      root.querySelectorAll<HTMLElement>("[title]").forEach((element) => candidates.push(element));
      candidates.forEach((element) => {
        const title = (element.getAttribute("title") || "").trim();
        if (title && !element.hasAttribute("data-scessaai-tooltip")) {
          element.setAttribute("data-scessaai-tooltip", title);
        }
        element.removeAttribute("title");
      });
    };

    if (tooltipMedia.matches) clearNativeTitles(document);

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
      if (tooltipMedia.matches) return hideTooltip();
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
    const titleObserver = new MutationObserver((records) => {
      if (!tooltipMedia.matches) return;
      records.forEach((record) => {
        if (record.type === "childList") {
          record.addedNodes.forEach((node) => {
            if (node instanceof HTMLElement) clearNativeTitles(node);
          });
        } else if (record.target instanceof HTMLElement) {
          clearNativeTitles(record.target);
        }
      });
    });
    titleObserver.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["title"],
    });
    const handleTooltipModeChange = () => {
      if (tooltipMedia.matches) {
        hideTooltip();
        clearNativeTitles(document);
      }
    };
    tooltipMedia.addEventListener("change", handleTooltipModeChange);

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
      tooltipMedia.removeEventListener("change", handleTooltipModeChange);
      titleObserver.disconnect();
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
  const [sidebarLogoHovered, setSidebarLogoHovered] = useState(false);
  const mobileSidebarTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [activeView, setActiveView] = useState<"chat" | "images" | "plugins" | "library" | "projects">("chat");
  const activeViewRef = useRef<typeof activeView>("chat");
  const [viewTransitionLoading, setViewTransitionLoading] = useState(false);
  const viewTransitionTimerRef = useRef<number | null>(null);

  // Keep the existing ChatScreen shell and switch only the content view + URL.
  useLayoutEffect(() => {
    const syncViewFromUrl = () => {
      const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
      const nextView = pathname === "/plugins"
        ? "plugins"
        : pathname === "/library"
          ? "library"
          : pathname === "/projects" || pathname.startsWith("/projects/")
            ? "projects"
            : pathname === "/images" || pathname.startsWith("/images/")
              ? "images"
              : "chat";
      if (activeViewRef.current !== nextView) {
        activeViewRef.current = nextView;
        setViewTransitionLoading(true);
        if (viewTransitionTimerRef.current !== null) window.clearTimeout(viewTransitionTimerRef.current);
        viewTransitionTimerRef.current = window.setTimeout(() => {
          setViewTransitionLoading(false);
          viewTransitionTimerRef.current = null;
        }, 520);
      }
      setActiveView(nextView);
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
  const [messageMoreMenuId, setMessageMoreMenuId] = useState<number | null>(null);
  const [messageSourcesMenuId, setMessageSourcesMenuId] = useState<number | null>(null);
  const [messageFeedback, setMessageFeedback] = useState<Record<number, "like" | "dislike" | null>>({});
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const [selectedModelId, setSelectedModelId] =
    useState(DEFAULT_FREE_MODEL_ID);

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
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [chatMenuOpenId, setChatMenuOpenId] = useState<number | null>(null);
  const [chatMenuPosition, setChatMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [chatHistoryOpen, setChatHistoryOpen] = useState(false);
  const chatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const chatSearchSheetRef = useRef<HTMLDivElement | null>(null);
  const chatHistorySheetRef = useRef<HTMLDivElement | null>(null);
  const [editingChatId, setEditingChatId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameInputWidth, setRenameInputWidth] = useState<number | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const skipRenameBlurCommitRef = useRef(false);
  const activeChatForHeader = recentChats.find((chat) => chat.id === activeChatId) ?? null;
  const chatMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (editingChatId === null) return;
    const frame = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingChatId]);
  const [greeting, setGreeting] = useState(greetings[0]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStatus, setGenerationStatus] = useState<"thinking" | "searching" | "generating">("thinking");
  const [generationPhraseIndex, setGenerationPhraseIndex] = useState(0);
  const [voiceActive, setVoiceActive] = useState(false);

  useEffect(() => {
    if (!isGenerating) {
      setGenerationPhraseIndex(0);
      return;
    }

    setGenerationPhraseIndex(0);
    const phrases = GENERATION_STATUS_PHRASES[generationStatus];
    const intervalId = window.setInterval(() => {
      setGenerationPhraseIndex((current) => (current + 1) % phrases.length);
    }, 2250);

    return () => window.clearInterval(intervalId);
  }, [isGenerating, generationStatus]);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspacePanelOpen, setWorkspacePanelOpen] = useState(false);
  const [workspacePanelTab, setWorkspacePanelTab] = useState<WorkspacePanelTab>("all");
  const [workspacePanelAssets, setWorkspacePanelAssets] = useState<WorkspacePanelAsset[]>([]);
  const [workspacePanelLoading, setWorkspacePanelLoading] = useState(false);
  const [workspacePanelError, setWorkspacePanelError] = useState("");
  const [workspacePanelPreview, setWorkspacePanelPreview] = useState<WorkspacePanelPreview | null>(null);
  const [workspacePanelPreviewLoading, setWorkspacePanelPreviewLoading] = useState(false);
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
  const [addAccountLimitSheetOpen, setAddAccountLimitSheetOpen] = useState(false);
  const [selectedAddAccountLogoutUid, setSelectedAddAccountLogoutUid] = useState("");
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [logoutTargetAccount, setLogoutTargetAccount] = useState<StoredAccount | null>(null);
  const [isConversationAtBottom, setIsConversationAtBottom] =
    useState(true);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const conversationRef = useRef<HTMLDivElement | null>(null);
  const pendingPromptScrollIdRef = useRef<number | null>(null);
  const suppressConversationScrollRef = useRef(false);
  const messageMenuRef = useRef<HTMLDivElement | null>(null);
  const messageMoreMenuRef = useRef<HTMLDivElement | null>(null);
  const messageSourcesMenuRef = useRef<HTMLDivElement | null>(null);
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

  const workspaceCodeSnippets = useMemo(
    () => extractWorkspaceCodeSnippets(messages),
    [messages],
  );
  const workspaceSources = useMemo(() => {
    const seen = new Set<string>();
    return messages.flatMap((message) => message.sources ?? []).filter((source) => {
      if (!source?.url || seen.has(source.url)) return false;
      seen.add(source.url);
      return true;
    });
  }, [messages]);
  const workspaceFiles = useMemo(() => {
    const byPath = new Map<string, WorkspacePanelAsset>();
    workspacePanelAssets.forEach((asset) => byPath.set(asset.storagePath, asset));
    selectedAttachments.forEach((attachment) => {
      if (!attachment.storagePath) return;
      byPath.set(attachment.storagePath, {
        storagePath: attachment.storagePath,
        originalName: attachment.file.name,
        contentType: attachment.file.type || "application/octet-stream",
        sizeBytes: attachment.file.size,
        ...(attachment.previewUrl ? { previewUrl: attachment.previewUrl } : {}),
        ready: attachment.ready,
      });
    });
    return Array.from(byPath.values()).sort((a, b) => a.originalName.localeCompare(b.originalName));
  }, [workspacePanelAssets, selectedAttachments]);
  const workspacePanelTabContentEmpty =
    (workspacePanelTab === "files" && !workspaceFiles.some((asset) => {
      const kind = getWorkspaceAssetIconKind(asset.originalName, asset.contentType);
      return kind !== "image" && kind !== "code";
    })) ||
    (workspacePanelTab === "images" && !workspaceFiles.some((asset) => getWorkspaceAssetIconKind(asset.originalName, asset.contentType) === "image")) ||
    (workspacePanelTab === "code" && workspaceCodeSnippets.length === 0 && !workspaceFiles.some((asset) => getWorkspaceAssetIconKind(asset.originalName, asset.contentType) === "code")) ||
    (workspacePanelTab === "sources" && workspaceSources.length === 0);

  useEffect(() => {
    if (!workspacePanelOpen) return;
    if (!user) {
      setWorkspacePanelAssets([]);
      setWorkspacePanelPreview(null);
      setWorkspacePanelError("");
      setWorkspacePanelLoading(false);
      return;
    }
    let cancelled = false;
    setWorkspacePanelAssets([]);
    setWorkspacePanelLoading(true);
    setWorkspacePanelError("");
    void (async () => {
      try {
        const supabase = getSupabaseClient(user);
        const { data, error } = await supabase
          .from("chat_attachments")
          .select("storage_path,original_name,content_type,size_bytes")
          .eq("user_id", user.uid)
          .limit(100);
        if (error) throw error;
        if (cancelled) return;
        const rows = (data ?? []) as Array<{
          storage_path?: string;
          original_name?: string;
          content_type?: string;
          size_bytes?: number;
        }>;
        setWorkspacePanelAssets(rows.filter((row) => typeof row.storage_path === "string" && typeof row.original_name === "string").map((row) => ({
          storagePath: row.storage_path as string,
          originalName: row.original_name as string,
          contentType: row.content_type || "application/octet-stream",
          sizeBytes: Number(row.size_bytes) || 0,
          ready: true,
        })));
      } catch (error) {
        if (!cancelled) {
          setWorkspacePanelError(error instanceof Error ? error.message : "Could not load your uploaded files.");
        }
      } finally {
        if (!cancelled) setWorkspacePanelLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [workspacePanelOpen, user]);

  useEffect(() => {
    if (!workspacePanelOpen) return;
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setWorkspacePanelOpen(false);
        setWorkspacePanelPreview(null);
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [workspacePanelOpen]);

  const openWorkspaceAsset = async (asset: WorkspacePanelAsset) => {
    if (!asset.ready) return;
    setWorkspacePanelPreviewLoading(true);
    try {
      let url = asset.previewUrl || "";
      if (!url) {
        if (!user) throw new Error("Sign in to open this uploaded file.");
        const supabase = getSupabaseClient(user);
        const { data, error } = await supabase.storage
          .from(CHAT_ATTACHMENTS_BUCKET)
          .createSignedUrl(asset.storagePath, 3600);
        if (error || !data?.signedUrl) throw error || new Error("Could not create a secure preview link.");
        url = data.signedUrl;
      }

      let textContent: string | undefined;
      const assetKind = getWorkspaceAssetIconKind(asset.originalName, asset.contentType);
      if (assetKind === "code") {
        try {
          const response = await fetch(url);
          if (response.ok) textContent = await response.text();
        } catch {
          // If text preview is blocked by storage CORS, the signed URL remains available to open externally.
        }
      }
      setWorkspacePanelPreview({ kind: "asset", asset, url, ...(textContent !== undefined ? { textContent } : {}) });
    } catch (error) {
      setWorkspacePanelError(error instanceof Error ? error.message : "Could not open this file.");
    } finally {
      setWorkspacePanelPreviewLoading(false);
    }
  };

  const navigateToView = (view: "chat" | "images" | "plugins" | "library" | "projects") => {
    const targetPaths: Record<typeof view, string> = {
      chat: "/chat",
      images: "/images",
      plugins: "/plugins",
      library: "/library",
      projects: "/projects",
    };
    const targetPath = targetPaths[view];
    if (view !== activeViewRef.current) {
      setViewTransitionLoading(true);
      if (viewTransitionTimerRef.current !== null) {
        window.clearTimeout(viewTransitionTimerRef.current);
      }
      viewTransitionTimerRef.current = window.setTimeout(() => {
        setViewTransitionLoading(false);
        viewTransitionTimerRef.current = null;
      }, 520);
    }
    activeViewRef.current = view;
    setActiveView(view);

    if (window.location.pathname !== targetPath) {
      // Native History API keeps this a single-page view switch, without replacing the workspace.
      window.history.pushState({ ScessaAIView: view }, "", targetPath);
    }
  };

  useEffect(() => {
    return () => {
      if (switchAccountCloseTimerRef.current) clearTimeout(switchAccountCloseTimerRef.current);
      if (profileHelpCloseTimerRef.current) clearTimeout(profileHelpCloseTimerRef.current);
      if (viewTransitionTimerRef.current !== null) window.clearTimeout(viewTransitionTimerRef.current);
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

  const curatedRemoteModels: ModelOption[] = MODEL_PROVIDER_GROUPS.flatMap((provider) => {
    const providerModels = remoteModelOptions.filter(
      (model) => model.provider === provider.id && model.id !== DEFAULT_FREE_MODEL_ID,
    );
    const patterns = BEST_MODEL_PATTERNS[provider.id] || [];
    const selected: ModelOption[] = [];
    const selectedIds = new Set<string>();

    for (const pattern of patterns) {
      const match = providerModels.find((model) =>
        !selectedIds.has(model.id) && pattern.test(`${model.name} ${model.id}`),
      );
      if (match) {
        selected.push(match);
        selectedIds.add(match.id);
      }
      if (selected.length === 5) break;
    }

    return selected;
  });

  const freeModelOption =
    remoteModelOptions.find((model) => model.id === DEFAULT_FREE_MODEL_ID) ||
    DEFAULT_FREE_MODEL_OPTION;
  const modelOptions = [freeModelOption, ...curatedRemoteModels];
  const selectedModel =
    modelOptions.find((model) => model.id === selectedModelId) ?? freeModelOption;

  const normalizedModelSearch = modelSearch.trim().toLowerCase();
  const matchesModelSearch = (model: ModelOption) => {
    const providerName = formatProviderName(model.provider);
    return [model.name, model.provider, providerName, model.id].some((value) =>
      value.toLowerCase().includes(normalizedModelSearch),
    );
  };
  const filteredFreeModel = matchesModelSearch(freeModelOption)
    ? freeModelOption
    : null;
  const filteredRemoteModels = curatedRemoteModels.filter(matchesModelSearch);

  useEffect(() => {
    if (modelCatalogueLoading) return;
    const selectableModelIds = new Set(modelOptions.map((model) => model.id));
    if (!selectableModelIds.has(selectedModelId)) {
      setSelectedModelId(DEFAULT_FREE_MODEL_ID);
    }
  }, [modelCatalogueLoading, selectedModelId, availableModels]);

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

        // The opening flow normally creates this record first. Calling the
        // idempotent endpoint here also covers account switches and restored
        // Firebase Auth instances inside ChatWorkspace.
        await ensureAccountSession(currentUser, activeAuthAppName, BACKEND_URL);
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
                activeChatId?: number | null;
                selectedModelId?: string;
                powerLevel?: PowerLevel;
              } : null;

              const restoredMessages = Array.isArray(workspace?.messages) ? workspace.messages : [];
              const restoredChats = Array.isArray(workspace?.recentChats) ? workspace.recentChats : [];
              let restoredPinnedCount = 0;
              const normalizedRestoredChats = restoredChats.map((chat) => {
                if (!chat.pinned) return chat;
                if (restoredPinnedCount >= 10) return { ...chat, pinned: false };
                restoredPinnedCount += 1;
                return chat;
              });
              const restoredActiveChatId = typeof workspace?.activeChatId === "number"
                ? workspace.activeChatId
                : (restoredMessages.length > 0 ? normalizedRestoredChats[0]?.id ?? null : null);
              setMessages(restoredMessages);
              setActiveChatId(restoredActiveChatId);
              setRecentChats(normalizedRestoredChats.map((chat) => (
                chat.id === restoredActiveChatId && !Array.isArray(chat.messages)
                  ? { ...chat, messages: restoredMessages }
                  : chat
              )));
              if (typeof workspace?.selectedModelId === "string") {
                setSelectedModelId(
                  workspace.selectedModelId.startsWith("mode:")
                    ? DEFAULT_FREE_MODEL_ID
                    : workspace.selectedModelId,
                );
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
            setLogoutConfirmOpen(false);
            setLogoutTargetAccount(null);
            setLogoutError("");
            setAddAccountLoading(false);
            setMessages([]);
            setRecentChats([]);
            setActiveChatId(null);
            setChatMenuOpenId(null);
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

  // Re-check the current device-session record periodically. If another
  // device signs this session out, clear this local Firebase session as well.
  useEffect(() => {
    if (!user || !activeAuth || !authReady) return;

    let cancelled = false;
    let timer: number | null = null;

    const removeRevokedAccountFromLocalList = () => {
      setStoredAccounts((previous) => {
        const next = previous.filter((account) => account.uid !== user.uid);
        try {
          localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
        } catch {
          // The current browser will still leave the revoked session.
        }
        return next;
      });
    };

    const checkCurrentSession = async () => {
      const sessionReference = getAccountSessionReference(user.uid, activeAuthAppName);
      if (!sessionReference) return;

      try {
        const token = await getIdToken(user);
        const response = await fetch(`${BACKEND_URL}/api/auth/sessions`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            "X-Scessa-Session": sessionReference,
            Accept: "application/json",
          },
          cache: "no-store",
        });
        const payload = await response.json().catch(() => ({})) as { code?: string };
        if (cancelled) return;

        if (
          response.status === 401 &&
          ["ACCOUNT_SESSION_REVOKED", "ACCOUNT_SESSION_EXPIRED", "ACCOUNT_SESSION_NOT_FOUND", "ACCOUNT_SESSION_REQUIRED"].includes(payload.code || "")
        ) {
          clearAccountSessionReference(user.uid, activeAuthAppName);
          removeRevokedAccountFromLocalList();
          await signOut(activeAuth).catch(() => undefined);
          window.dispatchEvent(new CustomEvent("scessaai:logout", {
            detail: { authAppName: activeAuthAppName },
          }));
        }
      } catch (error) {
        // A temporary network failure must not sign the user out.
        console.warn("Account session refresh check failed:", error);
      }
    };

    void ensureAccountSession(user, activeAuthAppName, BACKEND_URL)
      .then(() => {
        if (cancelled) return;
        void checkCurrentSession();
        timer = window.setInterval(() => void checkCurrentSession(), 60_000);
      })
      .catch(async (error) => {
        const code = (error as Error & { code?: string })?.code;
        if (!cancelled && (code === "ACCOUNT_SESSION_REVOKED" || code === "ACCOUNT_SESSION_EXPIRED")) {
          clearAccountSessionReference(user.uid, activeAuthAppName);
          removeRevokedAccountFromLocalList();
          await signOut(activeAuth).catch(() => undefined);
          window.dispatchEvent(new CustomEvent("scessaai:logout", {
            detail: { authAppName: activeAuthAppName },
          }));
        }
      });

    return () => {
      cancelled = true;
      if (timer !== null) window.clearInterval(timer);
    };
  }, [user?.uid, activeAuth, activeAuthAppName, authReady]);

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
          activeChatId,
          selectedModelId,
          powerLevel,
        }),
      );
    } catch (error) {
      console.error("Could not save this account's local chat workspace:", error);
    }
  }, [user?.uid, messages, recentChats, activeChatId, selectedModelId, powerLevel]);

  useEffect(() => {
    if (activeChatId === null || messages.length === 0) return;
    setRecentChats((previous) => {
      const index = previous.findIndex((chat) => chat.id === activeChatId);
      if (index < 0 || previous[index].messages === messages) return previous;
      const next = [...previous];
      next[index] = { ...next[index], messages };
      return next;
    });
  }, [activeChatId, messages]);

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
      displayName: user.displayName ?? "Scessa user",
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

  // Reconcile inactive saved accounts against Firebase. A saved row is only
  // kept while its independent Firebase session can still refresh; this also
  // removes accounts remotely signed out from another browser.
  useEffect(() => {
    if (!user || !authReady || storedAccounts.length === 0) return;

    let cancelled = false;
    const reconcileSavedAccounts = async () => {
      const revokedUids = new Set<string>();
      const revokedAuthCodes = new Set([
        "auth/user-token-expired",
        "auth/invalid-user-token",
        "auth/user-disabled",
        "auth/user-not-found",
        "auth/id-token-revoked",
      ]);

      for (const account of storedAccounts) {
        if (cancelled || account.uid === user.uid) continue;

        const appName = account.authAppName || (
          auth.currentUser?.uid === account.uid
            ? DEFAULT_AUTH_APP_NAME
            : createAccountAuthAppName(account.uid)
        );
        const accountAuth = getAuthForAppName(appName);

        let accountUser: User | null = null;
        try {
          accountUser = await waitForInitialAuthUser(accountAuth);
        } catch {
          continue;
        }

        if (!accountUser || accountUser.uid !== account.uid) {
          revokedUids.add(account.uid);
          continue;
        }

        try {
          await getIdToken(accountUser, true);
        } catch (refreshError) {
          const code = (refreshError as { code?: string })?.code || "";
          if (revokedAuthCodes.has(code)) {
            await signOut(accountAuth).catch(() => undefined);
            revokedUids.add(account.uid);
          }
        }
      }

      if (cancelled || revokedUids.size === 0) return;

      setStoredAccounts((previous) => {
        const next = previous.filter((account) => !revokedUids.has(account.uid));
        try {
          localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
        } catch {
          // The in-memory account list is still reconciled for this page.
        }
        return next;
      });
    };

    void reconcileSavedAccounts();
    return () => {
      cancelled = true;
    };
  }, [user?.uid, authReady, storedAccounts]);

  // --------------------------------------------------
  // Close popovers when clicking outside
  // --------------------------------------------------

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) return;

      if (chatSearchSheetRef.current && !chatSearchSheetRef.current.contains(target)) {
        const searchTrigger = (target as Element).closest?.('[aria-label="Search"]');
        if (!searchTrigger) setChatSearchOpen(false);
      }
      if (chatHistorySheetRef.current && !chatHistorySheetRef.current.contains(target)) {
        const chatsTrigger = (target as Element).closest?.('[aria-label="Chats"]');
        if (!chatsTrigger) setChatHistoryOpen(false);
      }

      if (
        messageMenuRef.current &&
        !messageMenuRef.current.contains(target)
      ) {
        setMessageMenuOpen(false);
      }

      if (
        messageMoreMenuRef.current &&
        !messageMoreMenuRef.current.contains(target)
      ) {
        setMessageMoreMenuId(null);
      }

      if (
        messageSourcesMenuRef.current &&
        !messageSourcesMenuRef.current.contains(target)
      ) {
        setMessageSourcesMenuId(null);
      }

      if (chatMenuRef.current && !chatMenuRef.current.contains(target)) {
        setChatMenuOpenId(null);
        setChatMenuPosition(null);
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
    if (messages.length === 0) return;

    const pendingPromptId = pendingPromptScrollIdRef.current;
    const frameId = window.requestAnimationFrame(() => {
      const conversation = conversationRef.current;
      if (!conversation) return;

      if (pendingPromptId !== null) {
        const promptElement = conversation.querySelector<HTMLElement>(
          `[data-message-id="${pendingPromptId}"]`,
        );

        if (promptElement) {
          const promptTop =
            promptElement.getBoundingClientRect().top -
            conversation.getBoundingClientRect().top +
            conversation.scrollTop;

          // Put the latest user prompt near the top; subsequent streamed tokens
          // then keep the newest assistant answer anchored above the composer.
          suppressConversationScrollRef.current = true;
          conversation.scrollTo({ top: Math.max(0, promptTop - 16), behavior: "auto" });
          pendingPromptScrollIdRef.current = null;
          setIsConversationAtBottom(true);
          window.setTimeout(() => {
            suppressConversationScrollRef.current = false;
          }, 100);
          return;
        }
      }

      if (!isConversationAtBottom) return;

      // During generation, follow the growing answer so its latest text remains
      // visible immediately above the fixed asking bar.
      suppressConversationScrollRef.current = true;
      conversation.scrollTo({ top: conversation.scrollHeight, behavior: "auto" });
      window.setTimeout(() => {
        suppressConversationScrollRef.current = false;
      }, 100);
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [messages, isGenerating, isConversationAtBottom]);

  const handleConversationScroll = () => {
    if (suppressConversationScrollRef.current) return;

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

    // A shared-chat deep link may leave ?chat=<id> on /chat. The restore effect
    // watches that parameter and would otherwise reopen the previous chat
    // immediately after this reset. Remove only the chat parameter, preserving
    // any unrelated query parameters and the current URL hash.
    const nextUrl = new URL(window.location.href);
    if (nextUrl.searchParams.has("chat")) {
      nextUrl.searchParams.delete("chat");
      window.history.replaceState(
        { ...(window.history.state ?? {}), ScessaAIView: "chat" },
        "",
        `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`,
      );
    }

    cancelActiveGeneration();
    pendingPromptScrollIdRef.current = null;
    suppressConversationScrollRef.current = false;

    setMessages([]);
    setActiveChatId(null);
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
    setInput("");
    setSelectedPlusOptions([]);
    clearSelectedAttachments();
    setIsGenerating(false);
    setGenerationStatus("thinking");
    setGenerationPhraseIndex(0);
    setVoiceActive(false);
    setMessageMenuOpen(false);
    setMessageMoreMenuId(null);
    setMessageSourcesMenuId(null);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
    setChatSearchOpen(false);
    setChatHistoryOpen(false);
    setChatSearchQuery("");
    setEditingChatId(null);
    setRenameDraft("");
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
    if (activeChatId !== null) {
      setRecentChats((previous) => previous.filter((chat) => chat.id !== activeChatId));
    }
    setActiveChatId(null);
    setMessages([]);
    setInput("");
    setSelectedPlusOptions([]);
    clearSelectedAttachments();
    setIsGenerating(false);
    setGenerationStatus("thinking");
    setMessageMenuOpen(false);
    setMessageSourcesMenuId(null);
    setIsConversationAtBottom(true);
  };

  const handleSendMessage = async (retryContext?: {
    text: string;
    history: ChatMessage[];
  }) => {
    const rawText = (retryContext?.text ?? input).trim();
    const activePlusOptions = retryContext ? [] : [...selectedPlusOptions];
    const studyMode = activePlusOptions.includes("Study Mode");
    const deepResearch = activePlusOptions.includes("Deep Research");

    if (isGenerating) return;

    if (!user) {
      router.push("/login");
      return;
    }

    const attachmentsForThisUser = retryContext
      ? []
      : selectedAttachments.filter(
          (attachment) => attachment.ownerUser.uid === user.uid,
        );
    const attachmentsFromAnotherAccount = retryContext
      ? false
      : selectedAttachments.some(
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

    if (!retryContext && selectedAttachments.some((attachment) => !attachment.ready || !attachment.storagePath)) {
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
      freeModelOption;

    const controller = new AbortController();
    generationAbortRef.current = controller;

    const previousMessages = retryContext?.history ?? messages;
    const userMessage: ChatMessage = {
      id: Date.now(),
      role: "user",
      text,
    };

    if (previousMessages.length === 0) {
      const titleSource = deriveChatTopicTitle(rawText || attachmentNames.join(", ") || "New chat");
      setActiveChatId(userMessage.id);
      setRecentChats((previous) => [
        {
          id: userMessage.id,
          title: titleSource,
          group: "Today",
          messages: [],
        },
        ...previous,
      ]);
    } else if (activeChatId === null) {
      setActiveChatId(userMessage.id);
    }

    const assistantMessageId = userMessage.id + 1;
    pendingPromptScrollIdRef.current = userMessage.id;
    setMessages([
      ...previousMessages,
      userMessage,
      { id: assistantMessageId, role: "assistant", text: "", isStreaming: true, sources: [] },
    ]);
    setInput("");
    setSelectedPlusOptions([]);
    setIsGenerating(true);
    setGenerationStatus("thinking");
    setVoiceActive(false);
    setIsConversationAtBottom(true);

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
        stream: true,
      };

      const requestBody = {
        model: selectedOption.id,
        ...sharedRequestFields,
      };

      const response = await fetch(`${BACKEND_URL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "X-Scessa-Session": getAccountSessionReference(
            user.uid,
            activeAuthAppName,
          ) || "",
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      type ChatApiPayload = {
        success?: boolean;
        reply?: string;
        error?: string;
        sources?: WebSource[];
      };

      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("text/event-stream")) {
        if (!response.ok || !response.body) {
          throw new Error(`The request could not be completed (HTTP ${response.status}).`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let eventName = "message";
        // Keep streamed completion data in a mutable holder. TypeScript does not
        // track assignments made from the nested SSE event callback when a local
        // variable is initialized to null, which otherwise narrows it to never.
        const streamResult: { completed?: ChatApiPayload } = {};
        let streamError = "";

        const handleStreamEvent = (name: string, dataText: string) => {
          if (!dataText) return;
          let data: Record<string, unknown>;
          try { data = JSON.parse(dataText) as Record<string, unknown>; } catch { return; }

          if (name === "status") {
            const status = data.status;
            if (status === "thinking" || status === "searching" || status === "generating") {
              setGenerationStatus(status);
            }
            return;
          }

          if (name === "delta" && typeof data.delta === "string") {
            setGenerationStatus("generating");
            setMessages((current) => current.map((item) => item.id === assistantMessageId
              ? { ...item, text: item.text + data.delta as string, isStreaming: true }
              : item));
            return;
          }

          if (name === "complete") {
            streamResult.completed = data as ChatApiPayload;
            const completedPayload = streamResult.completed;
            const sourceList = Array.isArray(data.sources)
              ? data.sources.filter((item): item is WebSource => Boolean(item && typeof item === "object" && typeof (item as WebSource).url === "string" && /^https?:\/\//i.test((item as WebSource).url))).slice(0, 12)
              : [];
            setMessages((current) => current.map((item) => item.id === assistantMessageId
              ? { ...item, text: typeof completedPayload?.reply === "string" ? completedPayload.reply : item.text, sources: sourceList, isStreaming: false }
              : item));
            return;
          }

          if (name === "error") {
            streamError = typeof data.error === "string" ? data.error : "The AI response stream failed.";
          }
        };

        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let newlineIndex: number;
            while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
              let line = buffer.slice(0, newlineIndex);
              buffer = buffer.slice(newlineIndex + 1);
              if (line.endsWith("\r")) line = line.slice(0, -1);
              if (!line) { eventName = "message"; continue; }
              if (line.startsWith(":")) continue;
              if (line.startsWith("event:")) { eventName = line.slice(6).trim() || "message"; continue; }
              if (line.startsWith("data:")) handleStreamEvent(eventName, line.slice(5).trim());
            }
          }
        } finally {
          reader.releaseLock();
        }

        if (controller.signal.aborted) return;
        if (streamError) throw new Error(streamError);
        const completedPayload = streamResult.completed;
        if (!completedPayload?.success || typeof completedPayload.reply !== "string" || !completedPayload.reply.trim()) {
          throw new Error("The backend stream ended before a complete AI response arrived.");
        }
      } else {
        let payload: ChatApiPayload;
        try { payload = await response.json() as ChatApiPayload; }
        catch { throw new Error("The backend returned an invalid response."); }

        if (!response.ok || !payload.success) {
          throw new Error(payload.error || `The request could not be completed (HTTP ${response.status}).`);
        }
        if (typeof payload.reply !== "string" || !payload.reply.trim()) {
          throw new Error("The AI returned an empty response.");
        }
        setMessages((previous) => previous.map((item) => item.id === assistantMessageId
          ? { ...item, text: payload.reply as string, sources: payload.sources ?? [], isStreaming: false }
          : item));
      }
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
          : "Unable to connect to Scessa.";

      setMessages((previous) => {
        const hasPlaceholder = previous.some((item) => item.id === assistantMessageId);
        if (!hasPlaceholder) {
          return [...previous, { id: assistantMessageId, role: "assistant", text: `Request failed: ${errorText}` }];
        }
        return previous.map((item) => item.id === assistantMessageId
          ? { ...item, text: item.text ? `${item.text}\n\nRequest failed: ${errorText}` : `Request failed: ${errorText}`, isStreaming: false }
          : item);
      });
    } finally {
      if (generationAbortRef.current === controller) {
        generationAbortRef.current = null;
        setIsGenerating(false);
        setGenerationStatus("thinking");
      }
    }
  };

  const handlePauseGeneration = () => {
    cancelActiveGeneration();
    setIsGenerating(false);
    setGenerationStatus("thinking");
    setMessages((previous) => previous.map((item) => item.isStreaming ? { ...item, isStreaming: false } : item));
  };

  const handleCopyMessage = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      console.error("Could not copy this ScessaAI message:", error);
    }
  };

  const handleShareMessage = async (text: string) => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Scessa message", text });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        console.warn("Native message sharing was unavailable:", error);
      }
    }

    await handleCopyMessage(text);
  };

  const handleEditMessage = (messageId: number) => {
    const messageIndex = messages.findIndex((message) => message.id === messageId);
    if (messageIndex < 0 || messages[messageIndex].role !== "user") return;

    const message = messages[messageIndex];
    setInput(message.text);
    setMessages(messages.slice(0, messageIndex));
    setMessageMoreMenuId(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleMessageFeedback = (messageId: number, value: "like" | "dislike") => {
    setMessageFeedback((previous) => ({
      ...previous,
      [messageId]: previous[messageId] === value ? null : value,
    }));
  };

  const handleReadMessage = (text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = document.documentElement.lang || navigator.language || "en-IN";
    window.speechSynthesis.speak(utterance);
  };

  const handleBranchMessage = (messageId: number) => {
    const messageIndex = messages.findIndex((message) => message.id === messageId);
    if (messageIndex < 0) return;

    const branchMessages = messages.slice(0, messageIndex + 1);
    const lastUserMessage = [...branchMessages].reverse().find((message) => message.role === "user");
    const branchTitleSource = deriveChatTopicTitle(lastUserMessage?.text || "New chat branch");
    const branchId = Date.now();

    cancelActiveGeneration();
    clearSelectedAttachments();
    navigateToView("chat");
    setMessages(branchMessages);
    setActiveChatId(branchId);
    setRecentChats((previous) => [
      {
        id: branchId,
        title: `Branch: ${branchTitleSource}`,
        group: "Today",
        messages: branchMessages,
      },
      ...previous,
    ]);
    setInput("");
    setSelectedPlusOptions([]);
    setIsGenerating(false);
    setVoiceActive(false);
    setMessageMoreMenuId(null);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
    setIsConversationAtBottom(true);

    requestAnimationFrame(() => scrollConversationToBottom("smooth"));
  };

  const openRecentChat = async (chat: RecentChat): Promise<boolean> => {
    if (chat.isLocked && chat.lockSalt && chat.lockHash) {
      const passphrase = window.prompt("This chat is locked. Enter its passphrase to open it:");
      if (passphrase === null) return false;
      try {
        const suppliedHash = await hashChatLockPassphrase(passphrase, chat.lockSalt);
        if (suppliedHash !== chat.lockHash) {
          window.alert("That passphrase is not correct.");
          return false;
        }
      } catch (error) {
        console.error("Could not verify this chat lock:", error);
        window.alert("Chat lock verification is unavailable in this browser.");
        return false;
      }
    }

    if (!Array.isArray(chat.messages)) {
      window.alert("This older chat does not have a saved message history on this device yet.");
      return false;
    }

    setSidebarOpen(false);
    cancelActiveGeneration();
    navigateToView("chat");
    setMessages(chat.messages);
    setActiveChatId(chat.id);
    setInput("");
    setSelectedPlusOptions([]);
    clearSelectedAttachments();
    setIsGenerating(false);
    setVoiceActive(false);
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
    setIsConversationAtBottom(true);
    window.history.replaceState({ ScessaAIView: "chat" }, "", `/chat?chat=${chat.id}`);
    requestAnimationFrame(() => scrollConversationToBottom("smooth"));
    return true;
  };

  const toggleRecentChatPin = (chatId: number) => {
    const targetChat = recentChats.find((chat) => chat.id === chatId);
    if (!targetChat) return;

    if (!targetChat.pinned && recentChats.filter((chat) => chat.pinned).length >= 10) {
      window.alert("You can pin a maximum of 10 chats.");
      setChatMenuOpenId(null);
      setChatMenuPosition(null);
      return;
    }

    setRecentChats((previous) =>
      previous.map((chat) =>
        chat.id === chatId ? { ...chat, pinned: !chat.pinned } : chat,
      ),
    );
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
  };

  const renameRecentChat = (chat: RecentChat) => {
    const beginHeaderRename = () => {
      skipRenameBlurCommitRef.current = false;
      setRenameDraft(chat.title);
      setEditingChatId(chat.id);
      setChatMenuOpenId(null);
      setChatMenuPosition(null);
      setChatSearchOpen(false);
      setChatHistoryOpen(false);
    };

    // The title editor lives only in the page header. If another chat is
    // selected from a history/search sheet, load it first and edit it there.
    if (activeChatId !== chat.id) {
      void openRecentChat(chat).then((opened) => {
        if (opened) beginHeaderRename();
      });
      return;
    }
    beginHeaderRename();
  };

  const commitRecentChatRename = (chatId: number) => {
    if (skipRenameBlurCommitRef.current) {
      skipRenameBlurCommitRef.current = false;
      return;
    }
    const trimmed = renameDraft.trim();
    if (trimmed) {
      setRecentChats((previous) => previous.map((item) => item.id === chatId ? { ...item, title: trimmed } : item));
    }
    setEditingChatId(null);
    setRenameDraft("");
    setRenameInputWidth(null);
  };

  const cancelRecentChatRename = () => {
    skipRenameBlurCommitRef.current = true;
    setEditingChatId(null);
    setRenameDraft("");
    setRenameInputWidth(null);
  };

  const openChatSearchSheet = () => {
    setSidebarOpen(false);
    setChatHistoryOpen(false);
    setChatSearchQuery("");
    setChatSearchOpen(true);
    requestAnimationFrame(() => chatSearchInputRef.current?.focus());
  };

  const openChatHistorySheet = () => {
    setSidebarOpen(false);
    setChatSearchOpen(false);
    setChatHistoryOpen(true);
  };

  const closeChatSheets = () => {
    setChatSearchOpen(false);
    setChatHistoryOpen(false);
    setChatSearchQuery("");
  };

  const openChatFromSheet = async (chat: RecentChat) => {
    const opened = await openRecentChat(chat);
    if (opened) closeChatSheets();
  };

  const getRecentChatLink = (chat: RecentChat) => `${window.location.origin}/chat?chat=${chat.id}`;

  const copyRecentChatLink = async (chat: RecentChat) => {
    const link = getRecentChatLink(chat);
    try {
      await navigator.clipboard.writeText(link);
      window.alert("Chat link copied.");
    } catch {
      window.prompt("Copy this chat link:", link);
    }
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
  };

  const shareRecentChat = async (chat: RecentChat) => {
    const link = getRecentChatLink(chat);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: chat.title, text: `Open this Scessa chat: ${chat.title}`, url: link });
      } else {
        await navigator.clipboard.writeText(link);
        window.alert("Chat link copied. You can share it now.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        try { await navigator.clipboard.writeText(link); window.alert("Chat link copied."); }
        catch { window.prompt("Copy this chat link:", link); }
      }
    }
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
  };

  const toggleRecentChatLock = async (chat: RecentChat) => {
    if (chat.isLocked && chat.lockSalt && chat.lockHash) {
      const passphrase = window.prompt("Enter this chat's passphrase to remove its lock:");
      if (passphrase === null) return;
      try {
        const suppliedHash = await hashChatLockPassphrase(passphrase, chat.lockSalt);
        if (suppliedHash !== chat.lockHash) {
          window.alert("That passphrase is not correct.");
          return;
        }
      } catch (error) {
        console.error("Could not verify this chat lock:", error);
        window.alert("Chat lock verification is unavailable in this browser.");
        return;
      }
      setRecentChats((previous) => previous.map((item) => item.id === chat.id
        ? { ...item, isLocked: false, lockSalt: undefined, lockHash: undefined }
        : item));
    } else {
      const passphrase = window.prompt("Create a passphrase for this chat (at least 6 characters):");
      if (passphrase === null) return;
      if (passphrase.length < 6) {
        window.alert("Use a passphrase with at least 6 characters.");
        return;
      }
      const confirmation = window.prompt("Confirm the chat passphrase:");
      if (confirmation !== passphrase) {
        window.alert("The passphrases did not match. The chat was not locked.");
        return;
      }
      try {
        const salt = createChatLockSalt();
        const hash = await hashChatLockPassphrase(passphrase, salt);
        setRecentChats((previous) => previous.map((item) => item.id === chat.id
          ? { ...item, isLocked: true, lockSalt: salt, lockHash: hash }
          : item));
        if (activeChatId === chat.id) {
          cancelActiveGeneration();
          setMessages([]);
          setActiveChatId(null);
          setIsGenerating(false);
        }
      } catch (error) {
        console.error("Could not create this chat lock:", error);
        window.alert("Chat lock could not be created in this browser.");
        return;
      }
    }
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
  };

  const moveRecentChatToProject = (chat: RecentChat) => {
    const projectName = window.prompt("Enter the project name for this chat. Leave blank to remove it from a project:", chat.projectName || "");
    if (projectName === null) return;
    const trimmed = projectName.trim();
    setRecentChats((previous) => previous.map((item) => item.id === chat.id
      ? { ...item, projectName: trimmed || undefined }
      : item));
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
  };

  const deleteRecentChat = (chat: RecentChat) => {
    if (!window.confirm(`Delete “${chat.title}”? This cannot be undone on this device.`)) return;
    setRecentChats((previous) => previous.filter((item) => item.id !== chat.id));
    if (activeChatId === chat.id) {
      cancelActiveGeneration();
      setMessages([]);
      setActiveChatId(null);
      setInput("");
      setIsGenerating(false);
      setIsConversationAtBottom(true);
    }
    setChatMenuOpenId(null);
    setChatMenuPosition(null);
  };

  useEffect(() => {
    if (!authReady || !user || recentChats.length === 0) return;
    const requestedChatId = new URLSearchParams(window.location.search).get("chat");
    if (!requestedChatId) return;
    const target = recentChats.find((chat) => String(chat.id) === requestedChatId);
    if (target && target.id !== activeChatId) void openRecentChat(target);
  }, [authReady, user?.uid, recentChats, activeChatId]);

  const handleRetryMessage = (assistantMessageId: number) => {
    if (isGenerating) return;

    const assistantIndex = messages.findIndex((message) => message.id === assistantMessageId);
    if (assistantIndex < 0 || messages[assistantIndex].role !== "assistant") return;

    let userIndex = assistantIndex - 1;
    while (userIndex >= 0 && messages[userIndex].role !== "user") userIndex -= 1;
    if (userIndex < 0) return;

    const originalPrompt = messages[userIndex];
    const history = messages.slice(0, userIndex);
    setMessageMoreMenuId(null);
    void handleSendMessage({ text: originalPrompt.text, history });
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

  const getKnownAccounts = (): StoredAccount[] => {
    const provider = user?.providerData.find(
      (item) => item.providerId !== "password" && item.providerId !== "firebase",
    );
    const currentAccount: StoredAccount | null = user
      ? {
          uid: user.uid,
          providerId: provider?.providerId ?? "password",
          displayName: user.displayName ?? "Scessa user",
          email: user.email ?? "",
          photoURL: user.photoURL ?? provider?.photoURL ?? null,
          authAppName: activeAuthAppName,
        }
      : null;
    const combined = currentAccount
      ? [currentAccount, ...storedAccounts]
      : [...storedAccounts];
    return Array.from(
      new Map(combined.map((account) => [account.uid, account])).values(),
    ).slice(0, MAX_ACCOUNT_SESSIONS);
  };

  const beginAdditionalAccountFlow = async (
    appName: string,
    recentlySignedOutUid?: string,
  ) => {
    if (!appName.startsWith("scessa-account-")) {
      throw new Error("Could not prepare another account. Please try again.");
    }

    // The login screen is opened in the existing AppOpeningFlow instance; do
    // not depend on router navigation or a manual browser refresh.
    // Firebase's auth observer can briefly retain the signed-out user in React
    // state. Exclude that exact UID after a successful logout so it cannot be
    // counted as a third account while the next login screen is being opened.
    const knownAccounts = getKnownAccounts().filter(
      (account) => account.uid !== recentlySignedOutUid,
    );
    if (knownAccounts.length >= MAX_ACCOUNT_SESSIONS) {
      throw new Error("Scessa supports up to two accounts on this device. Log out of one account before adding another.");
    }

    const accountAuth = getAuthForAppName(appName);
    await setPersistence(accountAuth, browserLocalPersistence);
    try {
      sessionStorage.setItem(PENDING_ADDITIONAL_AUTH_APP_STORAGE_KEY, appName);
    } catch {
      // The active Auth instance and in-memory event still allow this flow to continue.
    }

    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.set("addAccount", "1");
    window.history.replaceState(
      window.history.state,
      "",
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
    );

    window.dispatchEvent(
      new CustomEvent("scessaai:add-account", {
        detail: { authAppName: appName },
      }),
    );
  };

  const activateSavedAccount = async (account: StoredAccount) => {
    const appName = account.authAppName || (
      auth.currentUser?.uid === account.uid
        ? DEFAULT_AUTH_APP_NAME
        : createAccountAuthAppName(account.uid)
    );
    const targetAuth = getAuthForAppName(appName);

    setAccountSwitching(true);
    setSwitchingAccountName(account.displayName || account.email || "your account");

    try {
      await setPersistence(targetAuth, browserLocalPersistence);
      const targetUser = await waitForInitialAuthUser(targetAuth);

      if (!targetUser || targetUser.uid !== account.uid) {
        throw new Error(
          `${account.displayName || account.email || "This account"} no longer has an active sign-in session on this device.`,
        );
      }

      await getIdToken(targetUser, true);

      const updatedAccount: StoredAccount = { ...account, authAppName: appName };
      setStoredAccounts((previous) => {
        const next = [
          updatedAccount,
          ...previous.filter((item) => item.uid !== account.uid),
        ].slice(0, MAX_ACCOUNT_SESSIONS);
        try {
          localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
        } catch {
          // Firebase Auth persistence remains authoritative if browser storage is unavailable.
        }
        return next;
      });

      pendingSwitchUidRef.current = targetUser.uid;
      localStorage.setItem(ACTIVE_AUTH_APP_STORAGE_KEY, appName);
      setActiveAuthAppName(appName);
      setActiveAuth(targetAuth);
    } catch (error) {
      pendingSwitchUidRef.current = null;
      setAccountSwitching(false);
      setSwitchingAccountName("");
      throw error;
    }
  };

  const handleSwitchAccount = async (account: StoredAccount) => {
    if (accountSwitching || logoutLoading || addAccountLoading) return;

    if (account.uid === user?.uid) {
      setSwitchAccountsOpen(false);
      setAccountSwitchError("");
      return;
    }

    setAccountSwitchError("");
    setSwitchAccountsOpen(false);
    setProfileMenuOpen(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);

    try {
      await activateSavedAccount(account);
    } catch (error) {
      console.error("Scessa account switch failed:", error);

      const code = (error as { code?: string })?.code || "";
      const revokedAuthCodes = new Set([
        "auth/user-token-expired",
        "auth/invalid-user-token",
        "auth/user-disabled",
        "auth/user-not-found",
        "auth/id-token-revoked",
      ]);
      if (revokedAuthCodes.has(code)) {
        const appName = account.authAppName || createAccountAuthAppName(account.uid);
        await signOut(getAuthForAppName(appName)).catch(() => undefined);
        setStoredAccounts((previous) => {
          const next = previous.filter((item) => item.uid !== account.uid);
          try {
            localStorage.setItem("scessa-added-accounts", JSON.stringify(next));
          } catch {
            // Keep the in-memory account list accurate.
          }
          return next;
        });
        setAccountSwitchError("This account was signed out on another browser and has been removed from this list.");
      } else {
        setAccountSwitchError(
          error instanceof Error
            ? error.message
            : "Could not switch accounts. Please try again.",
        );
      }
      setProfileMenuOpen(true);
      setSwitchAccountsOpen(true);
    }
  };

  const handleAddAccount = async () => {
    if (addAccountLoading || logoutLoading || accountSwitching) return;

    const knownAccounts = getKnownAccounts();
    if (knownAccounts.length >= MAX_ACCOUNT_SESSIONS) {
      setAccountSwitchError("");
      setLogoutError("");
      // Require an explicit choice between the two saved accounts.
      setSelectedAddAccountLogoutUid("");
      setAddAccountLimitSheetOpen(true);
      setSwitchAccountsOpen(false);
      setProfileMenuOpen(false);
      setProfileHelpOpen(false);
      return;
    }

    setAccountSwitchError("");
    setAddAccountLoading(true);
    setSwitchAccountsOpen(false);
    setProfileMenuOpen(false);
    setProfileHelpOpen(false);

    try {
      const appName = createAccountAuthAppName();
      await beginAdditionalAccountFlow(appName);
    } catch (error) {
      console.error("Could not prepare an additional account session:", error);
      setAccountSwitchError(
        error instanceof Error
          ? error.message
          : "Could not prepare another account. Please try again.",
      );
      setProfileMenuOpen(true);
      setSwitchAccountsOpen(true);
    } finally {
      setAddAccountLoading(false);
    }
  };

  const openLogoutConfirmation = (account: StoredAccount) => {
    if (logoutLoading || accountSwitching || addAccountLoading) return;
    setLogoutTargetAccount(account);
    setLogoutError("");
    setProfileHelpOpen(false);
    setSwitchAccountsOpen(false);
    setProfileMenuOpen(false);
    setLogoutConfirmOpen(true);
  };

  const handleLogout = async (
    selectedAccount?: StoredAccount,
    switchToRemainingAfterLogout = false,
  ) => {
    const targetAccount = selectedAccount || logoutTargetAccount;
    if (!targetAccount || logoutLoading || addAccountLoading || accountSwitching) return;
    const accountsBeforeLogout = getKnownAccounts();

    setLogoutLoading(true);
    setLogoutError("");
    setSwitchAccountsOpen(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);

    const persistRemainingAccounts = () => {
      const remaining = accountsBeforeLogout
        .filter((item) => item.uid !== targetAccount.uid)
        .slice(0, MAX_ACCOUNT_SESSIONS);
      try {
        localStorage.setItem("scessa-added-accounts", JSON.stringify(remaining));
      } catch {
        // Keep the in-memory account switcher accurate if local storage is unavailable.
      }
      setStoredAccounts(remaining);
      return remaining;
    };

    const revokeAccountSessionsEverywhere = async (
      accountUser: User,
      appName: string,
    ) => {
      let sessionReference = getAccountSessionReference(accountUser.uid, appName);
      if (!sessionReference) {
        await ensureAccountSession(accountUser, appName, BACKEND_URL);
        sessionReference = getAccountSessionReference(accountUser.uid, appName);
      }
      if (!sessionReference) {
        throw new Error("Could not verify this account's active Scessa session. Please try again.");
      }

      const firebaseToken = await getIdToken(accountUser);
      const response = await fetch(`${BACKEND_URL}/api/auth/sessions/revoke-all`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${firebaseToken}`,
          "X-Scessa-Session": sessionReference,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({})) as {
        success?: boolean;
        error?: string;
      };
      if (!response.ok || payload.success === false) {
        throw new Error(payload.error || "Could not sign out this account on every browser.");
      }
    };

    const closeAddAccountLimitSheet = () => {
      setAddAccountLimitSheetOpen(false);
      setSelectedAddAccountLogoutUid("");
      setLogoutConfirmOpen(false);
      setLogoutTargetAccount(null);
      setLogoutError("");
    };

    try {
      if (targetAccount.uid === user?.uid) {
        if (!user) throw new Error("The selected account is no longer active.");

        await revokeAccountSessionsEverywhere(user, activeAuthAppName);
        clearAccountSessionReference(targetAccount.uid, activeAuthAppName);
        await signOut(activeAuth);
        const remaining = persistRemainingAccounts();

        setLogoutLoading(false);
        closeAddAccountLimitSheet();

        if (switchToRemainingAfterLogout && remaining.length > 0) {
          try {
            await activateSavedAccount(remaining[0]);
            return;
          } catch (switchError) {
            console.error("Could not activate the remaining Scessa account:", switchError);
            setAccountSwitchError(
              switchError instanceof Error
                ? switchError.message
                : "Could not switch to the remaining account.",
            );
            setAccountSwitching(false);
            setSwitchingAccountName("");
          }
        }

        // If there is no remaining authenticated account, return to login.
        window.dispatchEvent(
          new CustomEvent("scessaai:logout", {
            detail: { authAppName: activeAuthAppName },
          }),
        );
        return;
      }

      // Revoke the selected account on every browser, not only this local Auth app.
      const appName = targetAccount.authAppName || createAccountAuthAppName(targetAccount.uid);
      const targetAuth = getAuthForAppName(appName);
      const sessionUser = await waitForInitialAuthUser(targetAuth);
      if (sessionUser?.uid === targetAccount.uid) {
        await revokeAccountSessionsEverywhere(sessionUser, appName);
        clearAccountSessionReference(targetAccount.uid, appName);
        await signOut(targetAuth);
      }

      persistRemainingAccounts();
      setLogoutLoading(false);
      closeAddAccountLimitSheet();
      // When a non-active account is removed, the current account is already
      // the remaining signed-in account. Keep its workspace open; do not show login.
    } catch (error) {
      console.error("Logout failed:", error);
      setLogoutError(
        error instanceof Error
          ? error.message
          : "Could not log out. Please try again.",
      );
      setLogoutLoading(false);
    }
  };

  const openSettingsAt = (section: string) => {
    const sectionSlug = section
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    setSettingsNavigationPending(true);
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

  const prefetchSettingsInterface = () => {
    void router.prefetch("/settings/personalisation");
    // Warm the Settings client component as soon as the user points at the
    // Settings entry, rather than starting its download after the click.
    void import("@/components/settings-interface").catch(() => undefined);
  };

  const openSettings = () => openSettingsAt("Personalisation");
  const openStorageSettings = () => openSettingsAt("Storage");

  const openSwitchAccounts = () => {
    if (switchAccountCloseTimerRef.current) {
      clearTimeout(switchAccountCloseTimerRef.current);
      switchAccountCloseTimerRef.current = null;
    }

    setProfileHelpOpen(false);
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

  const pinnedChats = recentChats.filter((chat) => Boolean(chat.pinned));
  const unpinnedRecentChats = recentChats.filter((chat) => !chat.pinned);

  const renderSidebarChatRow = (chat: RecentChat) => (
    <div
      key={chat.id}
      className={[
        "scessaai-chat-history-row group relative flex h-10 min-h-10 w-full min-w-0 items-center overflow-hidden rounded-[12px] border border-transparent transition-colors duration-150",
        activeChatId === chat.id ? "is-active" : "",
      ].join(" ")}
    >
      <button
        type="button"
        onClick={() => void openRecentChat(chat)}
        className="scessaai-chat-row-main flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-none pl-3 pr-1 text-left text-[13px]"
      >
        <span className="min-w-0 flex-1 truncate">{chat.title}</span>
        {chat.projectName ? <span className="max-w-[62px] shrink-0 truncate text-[10px] text-neutral-400">{chat.projectName}</span> : null}
        {chat.isLocked ? <SidebarChatIcon name="lock" className="h-[13px] w-[13px] shrink-0 text-neutral-400" /> : null}
      </button>
      <button
        type="button"
        aria-label={chat.pinned ? `Unpin ${chat.title}` : `Pin ${chat.title}`}
        data-scessaai-tooltip={chat.pinned ? "Unpin chat" : "Pin chat"}
        data-scessaai-tooltip-side="right"
        onClick={() => toggleRecentChatPin(chat.id)}
        className={[
          "scessaai-chat-row-icon-action flex h-8 w-7 shrink-0 cursor-pointer items-center justify-center rounded-none border-0 bg-transparent shadow-none transition-colors",
          chat.pinned ? "text-neutral-800 dark:text-neutral-100" : "text-neutral-400",
        ].join(" ")}
      >
        <Image src="/icons/pin.svg" alt="" aria-hidden="true" width={15} height={15} className="scessaai-sidebar-action-icon h-[15px] w-[15px]" unoptimized />
      </button>
      <button
        type="button"
        aria-label={`More options for ${chat.title}`}
        aria-haspopup="menu"
        aria-expanded={chatMenuOpenId === chat.id}
        data-scessaai-tooltip="Chat options"
        data-scessaai-tooltip-side="right"
        onClick={(event) => {
          event.stopPropagation();
          if (chatMenuOpenId === chat.id) {
            setChatMenuOpenId(null);
            setChatMenuPosition(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setChatMenuPosition({
            top: Math.max(8, Math.min(rect.top - 8, window.innerHeight - 342)),
            left: Math.min(rect.right + 8, window.innerWidth - 224),
          });
          setChatMenuOpenId(chat.id);
        }}
        className="scessaai-chat-row-icon-action mr-1 flex h-8 w-7 shrink-0 cursor-pointer items-center justify-center rounded-none border-0 bg-transparent text-neutral-400 shadow-none transition-colors"
      >
        <Image src="/icons/more.svg" alt="" aria-hidden="true" width={17} height={17} className="scessaai-sidebar-action-icon h-[17px] w-[17px]" unoptimized />
      </button>
    </div>
  );

  const actionState: "waveform" | "send" | "pause" =
    isGenerating
      ? "pause"
      : input.trim()
        ? "send"
        : "waveform";

  const renderWorkspacePanelPreview = (): ReactNode => {
    const preview = workspacePanelPreview;
    if (!preview) return null;

    if (preview.kind === "snippet") {
      return (
        <pre className="h-full min-h-[180px] overflow-auto rounded-[16px] border p-3 text-[11px] leading-5" style={{ backgroundColor: appearance === "dark" ? "#111114" : "#f6f6f7", borderColor: appearance === "dark" ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.08)" }}>
          <code>{preview.snippet.code}</code>
        </pre>
      );
    }

    if (preview.kind === "source") {
      return (
        <div className="space-y-3">
          <p className="text-[13px] font-medium leading-5">{preview.source.title}</p>
          <p className="break-all text-[11px] opacity-55">{preview.source.url}</p>
          <a href={preview.source.url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-full border px-4 text-[11px] font-medium" style={{ borderColor: appearance === "dark" ? "rgba(255,255,255,.18)" : "rgba(0,0,0,.12)" }}>Open source</a>
        </div>
      );
    }

    const assetKind = getWorkspaceAssetIconKind(preview.asset.originalName, preview.asset.contentType);
    if (assetKind === "image") {
      return <img src={preview.url} alt={preview.asset.originalName} className="mx-auto max-h-full max-w-full rounded-[14px] object-contain" />;
    }
    if (assetKind === "video") return <video src={preview.url} controls className="w-full rounded-[14px]" />;
    if (assetKind === "audio") return <audio src={preview.url} controls className="w-full" />;
    if (assetKind === "pdf") return <iframe title={preview.asset.originalName} src={preview.url} className="h-full min-h-[420px] w-full rounded-[12px] border-0" />;
    if (preview.textContent !== undefined) {
      return (
        <pre className="h-full min-h-[180px] overflow-auto rounded-[16px] border p-3 text-[11px] leading-5" style={{ backgroundColor: appearance === "dark" ? "#111114" : "#f6f6f7", borderColor: appearance === "dark" ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.08)" }}>
          <code>{preview.textContent}</code>
        </pre>
      );
    }
    return (
      <div className="space-y-3">
        <p className="text-[12px] leading-5 opacity-65">Preview is not available for this file type.</p>
        <a href={preview.url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-full border px-4 text-[11px] font-medium" style={{ borderColor: appearance === "dark" ? "rgba(255,255,255,.18)" : "rgba(0,0,0,.12)" }}>Open file</a>
      </div>
    );
  };

  return (
    <main
      onDragStartCapture={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest("img, svg, [role='img']")) {
          event.preventDefault();
        }
      }}
      data-scessaai-appearance={appearance}
      className={`scessaai-app-root h-screen w-full overflow-hidden font-sans font-normal antialiased [&_button]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_input[type=range]]:cursor-pointer ${appearance === "dark" ? "bg-[#09090b] text-[#f4f4f5]" : "bg-white text-black"}`}
      style={{ backgroundColor: appearance === "dark" ? "#09090b" : "#ffffff", color: appearance === "dark" ? "#f4f4f5" : "#171717" }}
      onDragEnter={handleAppDragEnter}
      onDragOver={handleAppDragOver}
      onDragLeave={handleAppDragLeave}
      onDrop={handleAppDrop}
      onTouchStartCapture={(event) => {
        if (window.innerWidth > 767) return;
        const touch = event.touches[0];
        if (touch) mobileSidebarTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEndCapture={(event) => {
        const start = mobileSidebarTouchStartRef.current;
        mobileSidebarTouchStartRef.current = null;
        const touch = event.changedTouches[0];
        if (!start || !touch || window.innerWidth > 767) return;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
        if (dx > 0 && !sidebarOpen && start.x <= 26) setSidebarOpen(true);
        else if (dx < 0 && sidebarOpen && start.x <= Math.min(340, window.innerWidth - 24)) setSidebarOpen(false);
      }}
    >
      <NotificationHost />

      {/* Central chat search sheet */}
      {chatSearchOpen && (
        <div
          className="scessaai-chat-search-overlay fixed inset-0 z-[320] flex items-start justify-center bg-black/25 px-4 pt-[min(18vh,150px)] backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeChatSheets();
          }}
        >
          <section
            ref={chatSearchSheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Search chats"
            className="scessaai-chat-search-sheet w-full max-w-[560px] overflow-hidden rounded-[20px] border shadow-[0_24px_80px_rgba(0,0,0,0.22)]"
            style={appearance === "dark"
              ? { backgroundColor: "#1d1d21", borderColor: "rgba(255,255,255,0.13)", color: "#f4f4f5" }
              : { backgroundColor: "#ffffff", borderColor: "rgba(0,0,0,0.09)", color: "#171717" }}
          >
            <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-4 dark:border-white/[0.09]">
              <div className="text-[15px] font-semibold">Search chats</div>
              <button
                type="button"
                aria-label="Close search"
                data-scessaai-tooltip="Close search"
                data-scessaai-tooltip-side="bottom"
                onClick={closeChatSheets}
                className="flex h-8 w-8 items-center justify-center rounded-[10px] text-neutral-500 transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.09]"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-[17px] w-[17px]" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
              </button>
            </div>
            <div className="p-4">
              <div className="flex h-11 items-center gap-3 rounded-[12px] border px-3" style={appearance === "dark" ? { background: "#26262b", borderColor: "#414148" } : { background: "#f7f7f8", borderColor: "#e5e5e7" }}>
                <Image src="/icons/search.svg" alt="" width={18} height={18} className="h-[18px] w-[18px] opacity-60" unoptimized />
                <input
                  ref={chatSearchInputRef}
                  type="search"
                  value={chatSearchQuery}
                  onChange={(event) => setChatSearchQuery(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Escape") closeChatSheets(); }}
                  placeholder="Search your chats"
                  aria-label="Search your chats"
                  className="h-full min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-neutral-400"
                />
                {chatSearchQuery ? (
                  <button type="button" aria-label="Clear search" data-scessaai-tooltip="Clear search" onClick={() => setChatSearchQuery("")} className="flex h-7 w-7 items-center justify-center rounded-[9px] text-neutral-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.09]">
                    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                  </button>
                ) : null}
              </div>
              <div className="mt-3 max-h-[min(52vh,430px)] overflow-y-auto overscroll-contain">
                {[...recentChats]
                  .filter((chat) => chat.title.toLowerCase().includes(chatSearchQuery.trim().toLowerCase()))
                  .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
                  .map((chat) => (
                    <button
                      key={chat.id}
                      type="button"
                      onClick={() => void openChatFromSheet(chat)}
                      className="flex min-h-[44px] w-full items-center gap-3 rounded-[10px] px-3 text-left text-[13px] transition-colors hover:bg-black/[0.055] dark:hover:bg-white/[0.09]"
                    >
                      <Image src="/icons/message-circle.svg" alt="" width={17} height={17} className="h-[17px] w-[17px] shrink-0 opacity-55" unoptimized />
                      <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                      {chat.pinned ? <Image src="/icons/pin.svg" alt="Pinned" width={14} height={14} className="h-[14px] w-[14px] shrink-0 opacity-55" unoptimized /> : null}
                    </button>
                  ))}
                {recentChats.length === 0 ? <p className="px-3 py-8 text-center text-[13px] text-neutral-400">No chats yet</p> : null}
                {recentChats.length > 0 && !recentChats.some((chat) => chat.title.toLowerCase().includes(chatSearchQuery.trim().toLowerCase())) ? <p className="px-3 py-8 text-center text-[13px] text-neutral-400">No matching chats</p> : null}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Floating side sheet containing only the user's chat history */}
      {chatHistoryOpen && (
        <div className="fixed inset-0 z-[310]" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeChatSheets(); }}>
          <section
            ref={chatHistorySheetRef}
            role="dialog"
            aria-modal="false"
            aria-label="Your chats"
            className="scessaai-chat-history-sheet absolute left-[84px] top-[78px] flex max-h-[min(72vh,620px)] w-[min(340px,calc(100vw-104px))] flex-col overflow-hidden rounded-[18px] border shadow-[0_18px_58px_rgba(0,0,0,0.18)] max-[640px]:left-[64px] max-[640px]:top-[68px]"
            style={appearance === "dark"
              ? { backgroundColor: "#1d1d21", borderColor: "rgba(255,255,255,0.13)", color: "#f4f4f5" }
              : { backgroundColor: "#ffffff", borderColor: "rgba(0,0,0,0.09)", color: "#171717" }}
          >
            <div className="flex h-[54px] shrink-0 items-center justify-between border-b border-black/[0.07] px-4 dark:border-white/[0.09]">
              <span className="text-[14px] font-semibold">Chats</span>
              <button type="button" aria-label="Close chats" data-scessaai-tooltip="Close chats" data-scessaai-tooltip-side="right" onClick={closeChatSheets} className="flex h-8 w-8 items-center justify-center rounded-[10px] text-neutral-500 transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.09]">
                <svg viewBox="0 0 24 24" fill="none" className="h-[17px] w-[17px]" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {[...recentChats]
                .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
                .map((chat) => (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => void openChatFromSheet(chat)}
                    className={[
                      "flex min-h-[42px] w-full items-center gap-3 rounded-[10px] px-3 text-left text-[13px] transition-colors",
                      activeChatId === chat.id ? (appearance === "dark" ? "bg-white/[0.10]" : "bg-black/[0.055]") : "hover:bg-black/[0.055] dark:hover:bg-white/[0.09]",
                    ].join(" ")}
                  >
                    <Image src="/icons/message-circle.svg" alt="" width={17} height={17} className="h-[17px] w-[17px] shrink-0 opacity-55" unoptimized />
                    <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                    {chat.pinned ? <Image src="/icons/pin.svg" alt="Pinned" width={14} height={14} className="h-[14px] w-[14px] shrink-0 opacity-55" unoptimized /> : null}
                  </button>
                ))}
              {recentChats.length === 0 ? <p className="px-3 py-8 text-center text-[13px] text-neutral-400">No chats yet</p> : null}
            </div>
          </section>
        </div>
      )}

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
        /* Keep only a subtle top fade; no separate header panel or blur layer. */
        .scessaai-conversation-fade {
          height: 96px;
          pointer-events: none;
          transition: opacity 180ms ease, background 180ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-conversation-fade {
          background: linear-gradient(
            180deg,
            rgba(255, 255, 255, 0.58) 0%,
            rgba(255, 255, 255, 0.27) 48%,
            rgba(255, 255, 255, 0) 100%
          );
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-conversation-fade {
          background: linear-gradient(
            180deg,
            rgba(9, 9, 11, 0.60) 0%,
            rgba(9, 9, 11, 0.28) 48%,
            rgba(9, 9, 11, 0) 100%
          );
        }

        /* Structured assistant answers stay inside the message column and wrap long tokens safely. */
        /* Keep every text node inside the available chat column. Flex children and
           long URLs/identifiers must not size the answer wider than its parent. */
        .scessaai-ai-answer,
        .scessaai-answer-markdown,
        .scessaai-answer-markdown > *,
        .scessaai-answer-markdown :where(p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, a, strong, em, span, td, th) {
          box-sizing: border-box;
          min-width: 0;
          max-width: 100%;
          overflow-wrap: anywhere;
          word-break: normal;
        }
        .scessaai-answer-markdown {
          display: block;
          width: 100%;
          white-space: normal;
        }
        .scessaai-answer-markdown p,
        .scessaai-answer-markdown li,
        .scessaai-answer-markdown h1,
        .scessaai-answer-markdown h2,
        .scessaai-answer-markdown h3,
        .scessaai-answer-markdown h4,
        .scessaai-answer-markdown h5,
        .scessaai-answer-markdown h6 {
          white-space: normal;
          overflow-wrap: anywhere;
        }
        .scessaai-answer-markdown :not(pre) > code {
          white-space: break-spaces;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        .scessaai-answer-markdown > :first-child { margin-top: 0; }
        .scessaai-answer-markdown > :last-child { margin-bottom: 0; }
        .scessaai-answer-diagram svg {
          display: block;
          width: 100%;
          max-width: 100%;
          height: auto;
        }
        .scessaai-answer-chart svg text { font-family: inherit; }

        /* The real ScessaAI scalloped badge rotates; the pointer/logo in its centre stays still. */
        .scessaai-generation-badge-spin {
          transform-box: view-box;
          transform-origin: 628px 628px;
          animation: scessaai-generation-badge-rotate 2.8s linear infinite;
          will-change: transform;
        }
        @keyframes scessaai-generation-badge-rotate {
          to { transform: rotate(360deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .scessaai-generation-badge-spin,
          .scessaai-generation-status-shimmer::after,
          .scessaai-generation-status-text {
            animation: none !important;
          }
        }

        /* Assistant text, status text and composer input share the exact same left/right inset. */
        .scessaai-assistant-message-row,
        .scessaai-generation-indicator {
          padding-left: 20px;
        }
        .scessaai-assistant-message-row {
          padding-right: 20px;
        }
        .scessaai-chat-composer-input-area {
          padding-left: 20px !important;
          padding-right: 20px !important;
        }
        .scessaai-generation-indicator {
          min-width: 0;
        }
        .scessaai-generation-status-text {
          display: inline-block;
          position: relative;
          animation: scessaai-generation-text-enter 420ms cubic-bezier(0.2, 0.75, 0.25, 1) both;
        }
        .scessaai-generation-status-shimmer {
          position: relative;
          display: inline-block;
          max-width: min(72vw, 420px);
          overflow: hidden;
          padding: 2px 0;
          line-height: 1.45;
          color: #52525b;
          isolation: isolate;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-generation-status-shimmer {
          color: #d4d4d8;
        }
        .scessaai-generation-status-shimmer::after {
          content: "";
          position: absolute;
          z-index: 1;
          inset: 0;
          pointer-events: none;
          opacity: 0.34;
          background: linear-gradient(105deg, transparent 0%, rgba(255, 255, 255, 0.95) 48%, transparent 100%);
          background-size: 220% 100%;
          animation: scessaai-generation-text-shimmer 1.5s ease-in-out infinite;
          mix-blend-mode: screen;
        }
        @keyframes scessaai-generation-text-enter {
          from { opacity: 0; transform: translateY(5px); filter: blur(1px); }
          to { opacity: 1; transform: translateY(0); filter: blur(0); }
        }
        @keyframes scessaai-generation-text-shimmer {
          0% { background-position: 120% 0; }
          100% { background-position: -120% 0; }
        }

        /* Message action rows line up with the same centered column as the composer. */
        .scessaai-message-action-row {
          display: flex;
          align-items: center;
          gap: 2px;
          min-height: 30px;
        }
        .scessaai-message-action-button {
          color: #737373;
          background: transparent;
          opacity: 0.84;
        }
        .scessaai-message-action-button:hover,
        .scessaai-message-action-button:focus-visible {
          opacity: 1;
          outline: none;
          background: rgba(0, 0, 0, 0.055);
          border-color: rgba(0, 0, 0, 0.075);
        }
        .scessaai-message-action-button.is-active {
          opacity: 1;
          background: rgba(0, 0, 0, 0.075);
          border-color: rgba(0, 0, 0, 0.11);
        }
        .scessaai-message-action-button:disabled {
          opacity: 0.35;
          cursor: not-allowed;
        }
        .scessaai-message-action-icon {
          filter: brightness(0) saturate(100%);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-action-button {
          color: #a1a1aa;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-action-button:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-action-button:focus-visible,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-action-button.is-active {
          background: rgba(255, 255, 255, 0.09);
          border-color: rgba(255, 255, 255, 0.10);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-action-icon {
          filter: brightness(0) saturate(100%) invert(72%);
        }
        .scessaai-message-more-menu {
          min-width: 224px;
          padding: 8px;
          border: 1px solid transparent;
          border-radius: 18px;
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.13);
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-message-more-menu {
          background: #ffffff;
          border-color: #e7e7e7;
          color: #171717;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-more-menu {
          background: #222226;
          border-color: #4a4a53;
          color: #e4e4e7;
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.38);
        }
        .scessaai-chat-popover button,
        .scessaai-message-more-menu button,
        .scessaai-message-sources-menu button,
        .scessaai-profile-menu-item,
        .scessaai-account-switch-item {
          border-radius: 11px !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-popover button:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-popover button:focus-visible {
          background: #f2f2f2 !important;
          border-color: #e5e5e5 !important;
          outline: none;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover button:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover button:focus-visible {
          background: #34343a !important;
          border-color: #4b4b53 !important;
          outline: none;
        }

        .scessaai-message-more-item {
          display: flex;
          width: 100%;
          min-height: 38px;
          align-items: center;
          gap: 10px;
          border: 1px solid transparent;
          border-radius: 11px;
          padding: 0 11px;
          text-align: left;
          font-size: 12px;
          transition: background 140ms ease, border-color 140ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-message-more-item:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-message-more-item:focus-visible {
          background: #f7f7f7;
          border-color: #e9e9e9;
          outline: none;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-more-item:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-more-item:focus-visible {
          background: rgba(255, 255, 255, 0.075);
          border-color: rgba(255, 255, 255, 0.10);
          outline: none;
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

        /* App artwork and UI icons must never become draggable cursor attachments. */
        .scessaai-app-root img,
        .scessaai-app-root svg {
          -webkit-user-drag: none !important;
          user-select: none !important;
          -webkit-user-select: none !important;
        }

        /* Interactive option highlights use a consistent rounded-rectangle shape. */
        .scessaai-sidebar-hover-bubble {
          border-radius: 13px;
          transition:
            background-color 180ms ease,
            border-color 180ms ease,
            box-shadow 180ms ease;
        }
        .scessaai-chat-history-row {
          background: transparent;
          border-radius: 13px;
          overflow: hidden;
          transition: background-color 150ms ease, border-color 150ms ease;
        }
        .scessaai-chat-history-row > button {
          background: transparent !important;
          box-shadow: none !important;
        }
        .scessaai-chat-history-row:hover > button,
        .scessaai-chat-history-row.is-active > button {
          background: transparent !important;
          box-shadow: none !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-history-row:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-history-row.is-active {
          background: #eeeeef;
          border-color: #e7e7e7;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row.is-active {
          background: rgba(255, 255, 255, 0.085);
          border-color: rgba(255, 255, 255, 0.11);
        }

        /* Keep the profile photograph/avatar circular; it is not an option highlight. */
        .scessaai-profile-trigger {
          border-radius: 9999px !important;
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
        /* All interactive option rows use the same soft grey rounded-rectangle hover. */
        .scessaai-app-root [role="menu"] button,
        .scessaai-app-root .scessaai-chat-popover button,
        .scessaai-app-root .scessaai-profile-menu-item,
        .scessaai-app-root .scessaai-profile-help-item,
        .scessaai-app-root .scessaai-message-more-menu button {
          border-radius: 10px;
          transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] [role="menu"] button:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] [role="menu"] button:focus-visible,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-popover button:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-menu-item:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-profile-help-item:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-message-more-menu button:hover {
          background: #eeeeef;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] [role="menu"] button:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] [role="menu"] button:focus-visible,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-popover button:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-menu-item:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-profile-help-item:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-message-more-menu button:hover {
          background: rgba(255, 255, 255, 0.105);
        }

        /* Preserve the supplied ScessaAI loader SVG exactly: its metallic badge and
           pointer strokes come from the asset itself, never CSS recolouring. */
        .scessaai-logout-real-logo {
          filter: none !important;
          opacity: 1 !important;
          mix-blend-mode: normal !important;
        }

        /* Sidebar glyphs stay crisp without overriding the logo's hover visibility. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-icon,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-action-pill img {
          filter: brightness(0) saturate(100%) !important;
        }
        /* Keep every functional sidebar and chat-toolbar icon the same black
           in Light theme, regardless of the source SVG/PNG's original tint. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-sidebar .scessaai-sidebar-icon,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-sidebar .scessaai-sidebar-action-icon,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-sidebar button > svg,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-sidebar button > span > svg,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-header-actions button > svg,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-header-actions button > img {
          color: #202020 !important;
          filter: brightness(0) saturate(100%) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-icon,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-action-pill img {
          filter: brightness(0) saturate(100%) invert(68%) !important;
        }
        .scessaai-sidebar-icon {
          width: 18px !important;
          height: 18px !important;
          flex-shrink: 0;
          object-fit: contain;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-action-icon {
          filter: brightness(0) saturate(100%) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-action-icon {
          filter: brightness(0) saturate(100%) invert(68%) !important;
        }
        .scessaai-sidebar-action-icon {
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
        .scessaai-profile-menu .scessaai-profile-menu-item,
        .scessaai-profile-menu .scessaai-account-switch-trigger,
        .scessaai-account-switch-float .scessaai-account-switch-item,
        .scessaai-profile-help-submenu .scessaai-profile-help-item {
          border-radius: 12px !important;
        }
        .scessaai-account-switch-float,
        .scessaai-profile-help-submenu {
          z-index: 10020 !important;
        }
        .scessaai-profile-help-item[aria-current="true"],
        .scessaai-profile-menu-item[aria-pressed="true"] {
          border-color: rgba(128, 128, 128, 0.22);
          background: rgba(128, 128, 128, 0.10);
        }
        @media (max-width: 640px) {
          .scessaai-account-switch-float,
          .scessaai-profile-help-submenu {
            left: calc(100% + 8px);
            width: min(218px, calc(100vw - 280px));
          }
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
          left: calc(100% + 12px);
          display: flex;
          width: 218px;
          height: max-content;
          max-height: min(360px, calc(100dvh - 24px));
          flex-direction: column;
          overflow-x: hidden;
          overflow-y: auto;
          overscroll-behavior: contain;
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
          border-radius: 10px;
          opacity: 0.65;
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
          left: calc(100% + 12px);
          top: auto;
          bottom: 8px;
          width: 224px;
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
          left: -12px;
          width: 12px;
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
          border-radius: 12px;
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

        /* Theme-aware chat popovers and sidebar controls. */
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
        .scessaai-app-root[data-scessaai-appearance="dark"] [aria-label="Scessa is responding"] {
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
            width: 40px !important;
            min-width: 40px !important;
            height: 40px !important;
            min-height: 40px !important;
          }
          .scessaai-chat-sidebar .scessaai-app-logo {
            width: 27px !important;
            height: 27px !important;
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
            padding-left: 8px !important;
            padding-right: 8px !important;
          }
          .scessaai-assistant-message-row,
          .scessaai-generation-indicator {
            padding-left: 12px !important;
          }
          .scessaai-assistant-message-row {
            padding-right: 12px !important;
          }
          .scessaai-chat-composer-input-area {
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

        /* Mobile app shell: one top-left menu trigger, full-width chat, and a slide-in drawer. */
        .scessaai-mobile-sidebar-trigger { display: none; }
        @media (max-width: 767px) {
          .scessaai-app-root {
            width: 100vw !important;
            max-width: 100vw !important;
            height: 100dvh !important;
            min-height: 100dvh !important;
            max-height: 100dvh !important;
            overflow: hidden !important;
            overscroll-behavior: none !important;
          }

          /* The desktop rail is removed from the mobile layout completely. */
          .scessaai-chat-sidebar {
            position: fixed !important;
            inset: 0 auto 0 0 !important;
            width: min(328px, calc(100vw - 52px)) !important;
            min-width: min(328px, calc(100vw - 52px)) !important;
            max-width: min(328px, calc(100vw - 52px)) !important;
            height: 100dvh !important;
            min-height: 100dvh !important;
            max-height: 100dvh !important;
            flex: 0 0 auto !important;
            z-index: 90 !important;
            overflow: visible !important;
            border: 0 !important;
            border-radius: 0 22px 22px 0 !important;
            box-shadow: none;
            transform: translate3d(-105%, 0, 0);
            pointer-events: none;
            transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease;
            will-change: transform;
            -webkit-backface-visibility: hidden;
            backface-visibility: hidden;
          }
          .scessaai-chat-sidebar[data-sidebar-open="true"] {
            transform: translate3d(0, 0, 0);
            pointer-events: auto;
            box-shadow: 18px 0 48px rgba(0, 0, 0, 0.20);
          }
          .scessaai-chat-sidebar > .scessaai-sidebar-icon-motion:not(.scessaai-sidebar-expanded) {
            display: none !important;
          }
          .scessaai-chat-sidebar .scessaai-sidebar-expanded {
            position: absolute !important;
            inset: 0 !important;
            width: 100% !important;
            min-width: 100% !important;
            max-width: 100% !important;
            height: 100% !important;
            min-height: 100% !important;
            max-height: 100% !important;
            left: 0 !important;
            right: 0 !important;
            top: 0 !important;
            bottom: 0 !important;
            z-index: 1 !important;
            overflow: hidden !important;
            border-radius: 0 22px 22px 0 !important;
          }
          .scessaai-chat-sidebar .scessaai-profile-anchor {
            left: 16px !important;
            bottom: max(16px, env(safe-area-inset-bottom)) !important;
          }
          .scessaai-mobile-sidebar-backdrop {
            display: block !important;
            position: fixed !important;
            inset: 0 !important;
            z-index: 80 !important;
            width: 100vw !important;
            height: 100dvh !important;
            border: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            background: rgba(0, 0, 0, 0.38) !important;
            -webkit-tap-highlight-color: transparent;
            touch-action: manipulation;
          }

          /* The only persistent header button on mobile is the sidebar toggle. */
          .scessaai-chat-header {
            height: calc(54px + env(safe-area-inset-top)) !important;
            padding-top: env(safe-area-inset-top) !important;
            padding-left: 12px !important;
            padding-right: 12px !important;
            gap: 8px !important;
            z-index: 35 !important;
          }
          .scessaai-chat-header > div:first-child {
            display: flex !important;
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            flex: 1 1 auto !important;
            gap: 8px !important;
            padding-left: 0 !important;
          }
          .scessaai-mobile-sidebar-trigger {
            display: inline-flex !important;
            position: static !important;
            inset: auto !important;
            z-index: auto !important;
            width: 38px !important;
            min-width: 38px !important;
            height: 38px !important;
            min-height: 38px !important;
            flex: 0 0 38px !important;
            align-items: center !important;
            justify-content: center !important;
            border: 1px solid rgba(128,128,128,.24) !important;
            border-radius: 12px !important;
            background: transparent !important;
            box-shadow: none !important;
            -webkit-tap-highlight-color: transparent;
          }
          .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-mobile-sidebar-trigger {
            color: #171717 !important;
            background: #ffffff !important;
            border-color: #e8e8e8 !important;
          }
          .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-mobile-sidebar-trigger {
            color: #f4f4f5 !important;
            background: #17171b !important;
            border-color: rgba(255,255,255,0.12) !important;
          }
          /* Message actions + New chat stay together in one compact liquid-glass pill. */
          .scessaai-chat-header-actions {
            display: inline-flex !important;
            flex: 0 0 auto !important;
            align-items: center !important;
            justify-content: center !important;
            gap: 4px !important;
            margin-left: auto !important;
            min-width: 0 !important;
            min-height: 42px !important;
            padding: 3px 5px !important;
            border-radius: 9999px !important;
            background: rgba(255,255,255,.48) !important;
            border: 1px solid rgba(128,128,128,.20) !important;
            box-shadow: inset 0 1px 0 rgba(255,255,255,.58), 0 6px 20px rgba(0,0,0,.08) !important;
            -webkit-backdrop-filter: blur(22px) saturate(180%) !important;
            backdrop-filter: blur(22px) saturate(180%) !important;
          }
          .scessaai-chat-header-actions > div {
            display: block !important;
            flex: 0 0 auto !important;
          }
          .scessaai-chat-header-actions > button {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 36px !important;
            min-width: 36px !important;
            height: 36px !important;
            min-height: 36px !important;
            flex: 0 0 36px !important;
          }
          .scessaai-chat-header-actions .scessaai-chat-header-message-menu > button {
            display: inline-flex !important;
            width: 36px !important;
            min-width: 36px !important;
            height: 36px !important;
            min-height: 36px !important;
          }
          .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-header-actions {
            background: rgba(35,35,39,.68) !important;
            border-color: rgba(255,255,255,.13) !important;
            box-shadow: inset 0 1px 0 rgba(255,255,255,.10), 0 8px 24px rgba(0,0,0,.24) !important;
          }
          .scessaai-chat-header-actions[data-renaming="true"] { display: none !important; }
          .scessaai-chat-title-pill {
            display: inline-flex !important;
            align-items: center !important;
            max-width: calc(100vw - 126px) !important;
            min-height: 34px !important;
            padding: 0 10px !important;
            border: 1px solid rgba(128,128,128,.22) !important;
            border-radius: 999px !important;
            background: rgba(128,128,128,.07) !important;
          }
          .scessaai-chat-title-input {
            width: min(100%, calc(100vw - 126px)) !important;
            max-width: calc(100vw - 76px) !important;
            min-width: 0 !important;
          }

          /* Keep every floating sheet inside the mobile viewport. */
          .scessaai-chat-search-overlay {
            align-items: center !important;
            justify-content: center !important;
            padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom)) !important;
          }
          .scessaai-chat-search-sheet {
            width: 100% !important;
            max-width: min(560px, calc(100vw - 24px)) !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow: hidden !important;
          }
          .scessaai-chat-search-sheet > div:last-child {
            min-height: 0 !important;
            max-height: calc(100dvh - 110px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-y: auto !important;
          }
          .scessaai-chat-history-sheet {
            position: absolute !important;
            left: 12px !important;
            right: 12px !important;
            top: calc(62px + env(safe-area-inset-top)) !important;
            bottom: max(12px, env(safe-area-inset-bottom)) !important;
            width: auto !important;
            max-width: none !important;
            max-height: none !important;
            min-height: 0 !important;
          }
          .scessaai-chat-header-message-menu {
            position: fixed !important;
            top: calc(58px + env(safe-area-inset-top)) !important;
            right: 12px !important;
            left: auto !important;
            bottom: auto !important;
            width: min(220px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 78px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-chat-popover[role="dialog"],
          .scessaai-chat-popover[aria-label="Composer options"] {
            position: fixed !important;
            left: 12px !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(104px + env(safe-area-inset-bottom)) !important;
            width: auto !important;
            max-width: 440px !important;
            max-height: calc(100dvh - 160px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            margin-left: auto !important;
            margin-right: auto !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-chat-popover[role="dialog"] {
            display: flex !important;
          }
          /* All chat menus and floating surfaces must remain fully inside the visual viewport. */
          .scessaai-app-root [role="menu"],
          .scessaai-app-root [role="listbox"],
          .scessaai-app-root [role="alertdialog"],
          .scessaai-app-root .scessaai-chat-popover,
          .scessaai-app-root .scessaai-chat-search-sheet,
          .scessaai-app-root .scessaai-chat-history-sheet,
          .scessaai-app-root .scessaai-profile-menu,
          .scessaai-app-root .scessaai-account-switch-float,
          .scessaai-app-root .scessaai-profile-help-submenu,
          .scessaai-app-root .scessaai-message-more-menu,
          .scessaai-app-root .scessaai-message-sources-menu {
            box-sizing: border-box !important;
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x: hidden !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-app-root .scessaai-chat-popover[aria-label="Select AI model"] {
            left: auto !important;
            right: 12px !important;
            bottom: calc(100px + env(safe-area-inset-bottom)) !important;
            top: auto !important;
            width: max-content !important;
            min-width: min(270px, calc(100vw - 24px)) !important;
            max-width: min(360px, calc(100vw - 24px)) !important;
            height: auto !important;
            max-height: min(60dvh, calc(100dvh - 150px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            margin: 0 !important;
            display: flex !important;
            flex-direction: column !important;
            overflow: hidden !important;
          }
          .scessaai-app-root .scessaai-chat-popover[aria-label="Select AI model"] .model-picker-scrollbar {
            min-height: 0 !important;
            max-height: min(52dvh, calc(100dvh - 190px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-app-root .scessaai-chat-search-overlay,
          .scessaai-app-root .scessaai-chat-search-overlay > div {
            max-height: 100dvh !important;
          }
          .scessaai-app-root .scessaai-chat-search-sheet,
          .scessaai-app-root .scessaai-chat-search-sheet > div:last-child {
            min-height: 0 !important;
            overflow-y: auto !important;
          }
          .scessaai-app-root [role="alertdialog"] {
            width: min(430px, calc(100vw - 24px)) !important;
            overflow-y: auto !important;
          }
          .scessaai-message-more-menu {
            position: fixed !important;
            left: 12px !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(12px + env(safe-area-inset-bottom)) !important;
            width: auto !important;
            max-width: 340px !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            margin-left: auto !important;
            margin-right: auto !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-chat-conversation-scroll [aria-label="Web search sources"] {
            position: fixed !important;
            left: 12px !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(12px + env(safe-area-inset-bottom)) !important;
            width: auto !important;
            max-width: 420px !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            margin-left: auto !important;
            margin-right: auto !important;
            overflow-y: auto !important;
          }
          .scessaai-profile-menu {
            max-width: calc(100vw - 32px) !important;
            max-height: calc(100dvh - 112px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-account-switch-float,
          .scessaai-profile-help-submenu {
            position: fixed !important;
            left: 12px !important;
            right: 12px !important;
            top: 50% !important;
            bottom: auto !important;
            width: auto !important;
            max-width: 320px !important;
            max-height: calc(100dvh - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            margin-left: auto !important;
            margin-right: auto !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
            transform: translateY(-50%) !important;
          }
          .scessaai-profile-help-submenu::before,
          .scessaai-account-switch-float::before {
            display: none !important;
          }

          /* Remove the desktop sidebar width from the conversation and composer. */
          .scessaai-chat-conversation-scroll {
            width: 100% !important;
            max-width: 100% !important;
            padding-left: 14px !important;
            padding-right: 14px !important;
            padding-top: calc(58px + env(safe-area-inset-top)) !important;
          }
          .scessaai-assistant-message-row {
            padding-left: 4px !important;
            padding-right: 4px !important;
          }
          .scessaai-generation-indicator {
            padding-left: 4px !important;
          }
          .scessaai-chat-composer-dock {
            left: 0 !important;
            right: 0 !important;
            width: 100% !important;
            padding-left: 12px !important;
            padding-right: 12px !important;
            padding-bottom: max(12px, env(safe-area-inset-bottom)) !important;
          }
          .scessaai-chat-composer-dock > div {
            width: 100% !important;
            max-width: none !important;
            min-width: 0 !important;
          }
          .scessaai-chat-composer {
            width: 100% !important;
            max-width: none !important;
            border-radius: 25px !important;
          }
          .scessaai-chat-composer-input-area {
            padding-left: 15px !important;
            padding-right: 15px !important;
            padding-top: 13px !important;
          }
          .scessaai-chat-composer-controls {
            display: flex !important;
            width: 100% !important;
            min-width: 0 !important;
            flex-wrap: nowrap !important;
            gap: 5px !important;
            padding-left: 9px !important;
            padding-right: 9px !important;
            padding-bottom: 10px !important;
          }
          .scessaai-chat-composer-left {
            min-width: 0 !important;
            flex: 1 1 auto !important;
            gap: 4px !important;
          }
          .scessaai-chat-composer-tools {
            min-width: 0 !important;
            flex: 0 0 auto !important;
            gap: 3px !important;
          }
          .scessaai-chat-model-trigger {
            max-width: 112px !important;
            min-width: 0 !important;
            height: 36px !important;
            gap: 5px !important;
            padding-left: 8px !important;
            padding-right: 8px !important;
            font-size: 11px !important;
          }
          .scessaai-chat-model-trigger span {
            min-width: 0 !important;
            max-width: 68px !important;
          }
          .scessaai-chat-dictate {
            width: 34px !important;
            height: 34px !important;
            flex: 0 0 34px !important;
          }
          .scessaai-chat-composer .scessa-multiaction-button {
            width: 36px !important;
            height: 36px !important;
            min-width: 36px !important;
            flex: 0 0 36px !important;
          }
          .scessaai-chat-composer textarea {
            width: 100% !important;
            max-width: 100% !important;
            font-size: 16px !important;
            line-height: 22px !important;
          }
          .scessaai-chat-greeting {
            max-width: 100% !important;
            padding-left: 8px !important;
            padding-right: 8px !important;
            font-size: clamp(25px, 7vw, 34px) !important;
            text-align: center !important;
            overflow-wrap: anywhere !important;
          }
          .scessaai-chat-popover[role="dialog"] {
            width: min(360px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
          }
          .scessaai-chat-popover[aria-label="Composer options"] {
            width: min(280px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
          }
        }
        @media (max-width: 380px) {
          .scessaai-chat-composer-dock {
            padding-left: 8px !important;
            padding-right: 8px !important;
          }
          .scessaai-chat-composer-controls {
            gap: 2px !important;
            padding-left: 7px !important;
            padding-right: 7px !important;
          }
          .scessaai-chat-model-trigger {
            max-width: 96px !important;
            padding-left: 6px !important;
            padding-right: 6px !important;
          }
          .scessaai-chat-model-trigger span {
            max-width: 56px !important;
          }
        }
        /* Floating sheets are viewport overlays. Their presence must never
           compress the chat toolbar or scale its icon artwork through flex shrink. */
        .scessaai-app-root .scessaai-chat-header-actions > button,
        .scessaai-app-root .scessaai-chat-header-actions > div > button,
        .scessaai-app-root .scessaai-chat-composer-plus,
        .scessaai-app-root .scessaai-chat-dictate,
        .scessaai-app-root .scessaai-chat-composer .scessa-multiaction-button,
        .scessaai-app-root .scessaai-message-action-button {
          flex-shrink: 0 !important;
        }
        .scessaai-app-root .scessaai-chat-header-actions button,
        .scessaai-app-root .scessaai-chat-composer-controls button,
        .scessaai-app-root .scessaai-chat-composer-plus,
        .scessaai-app-root .scessaai-chat-dictate,
        .scessaai-app-root .scessaai-chat-composer .scessa-multiaction-button {
          flex-shrink: 0 !important;
          transform-origin: center !important;
        }
        .scessaai-app-root button > img,
        .scessaai-app-root button > svg,
        .scessaai-app-root button span > img,
        .scessaai-app-root button span > svg,
        .scessaai-app-root .scessaai-sidebar-icon,
        .scessaai-app-root .scessaai-sidebar-action-icon {
          flex-shrink: 0 !important;
        }


        /* Apple-like liquid-glass icon bubbles and consistent option feedback. */
        .scessaai-app-root button:has(> svg:only-child):not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-no-icon-bubble):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button),
        .scessaai-app-root button:has(> img:only-child):not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-no-icon-bubble):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button),
        .scessaai-app-root button.scessaai-liquid-icon:not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button) {
          border-radius: 9999px !important;
          border-color: rgba(128,128,128,.27) !important;
          background: linear-gradient(145deg, rgba(245,246,248,.90), rgba(229,232,237,.68)) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.88), inset 0 -1px 0 rgba(255,255,255,.36), 0 4px 14px rgba(0,0,0,.065) !important;
          -webkit-backdrop-filter: blur(18px) saturate(180%) !important;
          backdrop-filter: blur(18px) saturate(180%) !important;
          transition: background-color 180ms ease, border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] button:has(> svg:only-child):not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-no-icon-bubble):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button),
        .scessaai-app-root[data-scessaai-appearance="dark"] button:has(> img:only-child):not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-no-icon-bubble):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button),
        .scessaai-app-root[data-scessaai-appearance="dark"] button.scessaai-liquid-icon:not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button) {
          border-color: rgba(255,255,255,.14) !important;
          background: rgba(255,255,255,.085) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 5px 18px rgba(0,0,0,.22) !important;
        }
        @media (hover: hover) and (pointer: fine) {
          .scessaai-app-root button:not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button):not(.scessaai-no-icon-bubble):not([class*="danger"]):not([class*="delete"]):not(:disabled):hover,
          .scessaai-app-root [role="menuitem"]:not(:disabled):hover,
          .scessaai-app-root [role="option"]:not(:disabled):hover {
            background-color: rgba(128,128,128,.13) !important;
            border-color: rgba(128,128,128,.24) !important;
            box-shadow: inset 0 1px 0 rgba(255,255,255,.16) !important;
          }
        }
        .scessaai-app-root button:not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not(.scessaai-chat-row-icon-action):not(.scessaai-message-action-button):not(.scessaai-no-icon-bubble):not([class*="danger"]):not([class*="delete"]):not(:disabled):active,
        .scessaai-app-root [role="menuitem"]:not(:disabled):active,
        .scessaai-app-root [role="option"]:not(:disabled):active {
          background-color: rgba(128,128,128,.18) !important;
        }
        .scessaai-app-root .scessaai-chat-action-pill {
          border-radius: 9999px !important;
          background: rgba(255,255,255,.42) !important;
          border-color: rgba(128,128,128,.22) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.62), 0 7px 22px rgba(0,0,0,.08) !important;
          -webkit-backdrop-filter: blur(22px) saturate(185%) !important;
          backdrop-filter: blur(22px) saturate(185%) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-action-pill {
          background: rgba(32,32,36,.72) !important;
          border-color: rgba(255,255,255,.13) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.11), 0 8px 24px rgba(0,0,0,.24) !important;
        }
        @media (max-width: 767px) {
          html, body { scrollbar-width: none !important; -ms-overflow-style: none !important; }
          html::-webkit-scrollbar, body::-webkit-scrollbar { display:none !important; width:0 !important; height:0 !important; }
          .scessaai-app-root, .scessaai-app-root * {
            scrollbar-width: none !important;
            -ms-overflow-style: none !important;
          }
          .scessaai-app-root *::-webkit-scrollbar { display:none !important; width:0 !important; height:0 !important; }
          .scessaai-chat-composer-dock {
            position: absolute !important;
            top: auto !important;
            bottom: 0 !important;
            left: 0 !important;
            right: 0 !important;
            width: 100% !important;
            transform: none !important;
            margin: 0 !important;
            padding-bottom: max(10px, env(safe-area-inset-bottom)) !important;
          }
          .scessaai-chat-composer-dock > div { width:100% !important; max-width:none !important; min-width:0 !important; }
          .scessaai-mobile-sidebar-trigger,
          .scessaai-chat-header .scessaai-mobile-sidebar-trigger {
            width: 40px !important; min-width:40px !important; height:40px !important; min-height:40px !important;
            flex: 0 0 40px !important; border-radius:9999px !important;
            background: rgba(255,255,255,.42) !important;
            border: 1px solid rgba(128,128,128,.22) !important;
            box-shadow: inset 0 1px 0 rgba(255,255,255,.62), 0 5px 16px rgba(0,0,0,.075) !important;
            -webkit-backdrop-filter: blur(20px) saturate(185%) !important;
            backdrop-filter: blur(20px) saturate(185%) !important;
          }
          .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-mobile-sidebar-trigger,
          .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-header .scessaai-mobile-sidebar-trigger {
            background: rgba(35,35,39,.72) !important;
            border-color: rgba(255,255,255,.14) !important;
            box-shadow: inset 0 1px 0 rgba(255,255,255,.11), 0 5px 18px rgba(0,0,0,.24) !important;
          }
          .scessaai-chat-header-message-menu {
            display:flex !important; flex-direction:column !important; align-items:stretch !important;
            width:max-content !important; min-width:min(224px,calc(100vw - 24px)) !important;
            max-width:calc(100vw - 24px) !important; height:max-content !important;
            max-height:min(62dvh,calc(100dvh - 84px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain !important;
          }
          .scessaai-chat-header-message-menu > button {
            display:flex !important; flex:0 0 auto !important; width:100% !important;
            min-height:44px !important; height:auto !important; white-space:normal !important;
            line-height:1.35 !important; justify-content:flex-start !important; padding:9px 11px !important;
          }
          .scessaai-app-root [role="menu"],
          .scessaai-app-root [role="listbox"],
          .scessaai-app-root [role="menu"],
          .scessaai-app-root .library-menu-popover,
          .scessaai-app-root .plugins-popover,
          .scessaai-app-root .plugins-menu-popover,
          .scessaai-app-root .plugin-detail-more-menu {
            box-sizing:border-box !important; width:max-content !important;
            min-width:min(184px,calc(100vw - 24px)) !important;
            max-width:calc(100vw - 24px) !important; height:max-content !important;
            max-height:min(66dvh,calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain !important;
          }
          .scessaai-app-root [role="menu"] > button,
          .scessaai-app-root [role="listbox"] > button {
            display:flex !important; flex:0 0 auto !important; min-height:42px !important;
            height:auto !important; white-space:normal !important; line-height:1.35 !important;
          }
          .scessaai-app-root [role="dialog"], .scessaai-app-root [role="alertdialog"] {
            box-sizing:border-box !important; max-width:calc(100vw - 24px) !important;
            max-height:calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain !important;
          }
          .scessaai-account-switch-float, .scessaai-profile-help-submenu {
            width:max-content !important; min-width:min(220px,calc(100vw - 24px)) !important;
            max-width:calc(100vw - 24px) !important; height:max-content !important;
            max-height:calc(100dvh - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x:hidden !important; overflow-y:auto !important;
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
          style={{ backgroundColor: appearance === "dark" ? "#151518" : "#ffffff" }}
        >
          {/* COLLAPSED RAIL — app logo changes to the sidebar icon on hover */}
          <div
            className={[
              "scessaai-sidebar-icon-motion absolute inset-y-0 left-0 flex w-[72px] max-[640px]:w-[52px] flex-col items-center py-1",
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
              onMouseEnter={() => setSidebarLogoHovered(true)}
              onMouseLeave={() => setSidebarLogoHovered(false)}
              onFocus={() => setSidebarLogoHovered(true)}
              onBlur={() => setSidebarLogoHovered(false)}
              onClick={() => {
                setSidebarLogoHovered(false);
                setProfileMenuOpen(false);
                setSidebarOpen(true);
              }}
              className="scessaai-logo-sidebar-trigger scessaai-liquid-icon scessaai-sidebar-hover-bubble group relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all duration-200"
            >
              {sidebarLogoHovered ? (
                <Image
                  src="/icons/sidebar.svg"
                  alt=""
                  width={20}
                  height={20}
                  unoptimized
                  draggable={false}
                  className="scessaai-sidebar-icon pointer-events-none h-5 w-5 object-contain"
                />
              ) : (
                <Image
                  src={appearance === "dark" ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"}
                  alt="Scessa"
                  width={28}
                  height={28}
                  unoptimized
                  draggable={false}
                  className="scessaai-app-logo pointer-events-none h-7 w-7 object-contain"
                />
              )}
            </button>

            <div className="mt-7 flex flex-col items-center gap-3">
              <SidebarIconButton
                src="/icons/new-chat.svg"
                alt="New chat"
                onClick={handleNewChat}
              />
              <SidebarIconButton
                src="/icons/search.svg"
                alt="Search"
                onClick={openChatSearchSheet}
              />
              <SidebarIconButton
                src="/icons/message-circle.svg"
                alt="Chats"
                onClick={openChatHistorySheet}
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
              <div className="flex min-w-0 items-center gap-2.5">
                <Image
                  src={appearance === "dark" ? "/icons/scessa-logo-white.svg" : "/icons/scessa-logo-black.svg"}
                  alt="Scessa"
                  width={30}
                  height={30}
                  unoptimized
                  draggable={false}
                  className="h-[30px] w-[30px] shrink-0 object-contain"
                />
                <span
                  className="truncate text-[22px] font-bold leading-none tracking-[-0.035em] text-current [font-synthesis:none]"
                  style={{ WebkitFontSmoothing: "antialiased", MozOsxFontSmoothing: "grayscale", textRendering: "geometricPrecision" }}
                >
                  Scessa
                </span>
              </div>

              <div className="flex items-center gap-1">
                <SidebarIconButton src="/icons/search.svg" alt="Search" onClick={openChatSearchSheet} />

                <button
                  type="button"
                  aria-label="Close sidebar"
                  onClick={() => setSidebarOpen(false)}
                  className="scessaai-liquid-icon scessaai-sidebar-hover-bubble group flex h-10 w-10 items-center justify-center rounded-full border border-transparent bg-transparent transition-all duration-200"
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
                      setSidebarOpen(false);
                      if (item.action === "new-chat") {
                        navigateToView("chat");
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
                      "scessaai-sidebar-hover-bubble group flex h-10 w-full shrink-0 items-center gap-3 rounded-[13px] border border-transparent px-3 text-[14px] transition-all duration-200",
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

              <div className="mt-7 space-y-6">
                {pinnedChats.length > 0 ? (
                  <section aria-label="Pinned chats">
                    <div className="flex items-center justify-between px-3 pb-3 text-[13px] text-neutral-500">
                      <span>Pinned</span>
                      <span className="text-[11px] opacity-60">{pinnedChats.length}/10</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      {pinnedChats.map(renderSidebarChatRow)}
                    </div>
                  </section>
                ) : null}

                <section aria-label="Recent chats">
                  <div className="px-3 pb-3 text-[13px] text-neutral-500">
                    Recent chats
                  </div>
                  <div className="flex flex-col gap-1">
                    {unpinnedRecentChats.map(renderSidebarChatRow)}
                    {recentChats.length === 0 ? (
                      <p className="px-3 py-2 text-[12px] text-neutral-400">No recent chats yet</p>
                    ) : null}
                  </div>
                </section>

                {chatMenuOpenId !== null && chatMenuPosition ? (() => {
                  const selectedChat = recentChats.find((chat) => chat.id === chatMenuOpenId);
                  if (!selectedChat) return null;
                  const menuItems: { label: string; icon: SidebarChatIconName; action: () => void; danger?: boolean }[] = [
                    { label: selectedChat.pinned ? "Unpin" : "Pin", icon: "pin", action: () => toggleRecentChatPin(selectedChat.id) },
                    { label: "Rename", icon: "rename", action: () => renameRecentChat(selectedChat) },
                    { label: "Share", icon: "share", action: () => void shareRecentChat(selectedChat) },
                    { label: "Copy link", icon: "link", action: () => void copyRecentChatLink(selectedChat) },
                    { label: selectedChat.isLocked ? "Unlock" : "Lock", icon: "lock", action: () => void toggleRecentChatLock(selectedChat) },
                    { label: "Move to project", icon: "project", action: () => moveRecentChatToProject(selectedChat) },
                    { label: "Delete", icon: "delete", action: () => deleteRecentChat(selectedChat), danger: true },
                  ];
                  return (
                    <div
                      ref={chatMenuRef}
                      role="menu"
                      aria-label={`Options for ${selectedChat.title}`}
                      className="fixed z-[260] w-[208px] rounded-[17px] border p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.16)] backdrop-blur-xl"
                      style={{
                        top: chatMenuPosition.top,
                        left: chatMenuPosition.left,
                        backgroundColor: appearance === "dark" ? "rgba(35,35,39,0.98)" : "rgba(255,255,255,0.98)",
                        borderColor: appearance === "dark" ? "rgba(255,255,255,0.13)" : "rgba(0,0,0,0.10)",
                        color: appearance === "dark" ? "#f4f4f5" : "#262626",
                      }}
                    >
                      {menuItems.map((item, index) => (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={item.action}
                          className={[
                            "flex h-[37px] w-full items-center gap-3 rounded-[10px] px-2.5 text-left text-[13px] transition-colors",
                            item.danger ? "text-red-500 hover:bg-red-500/[0.09]" : "hover:bg-black/[0.055] dark:hover:bg-white/[0.08]",
                            index === 6 ? "mt-1 border-t border-black/[0.07] pt-1 dark:border-white/[0.10]" : "",
                          ].join(" ")}
                        >
                          <SidebarChatIcon name={item.icon} className="h-[16px] w-[16px] shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  );
                })() : null}
              </div>
            </div>

          </div>

          {/* PROFILE MENU — anchored to the bottom of the sidebar and opens upward. */}
          <div ref={profileMenuRef} className="scessaai-profile-anchor absolute bottom-4 left-4 right-4 z-[160] flex w-auto items-center gap-2">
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
              className="scessaai-liquid-icon scessaai-profile-trigger scessaai-sidebar-hover-bubble flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border shadow-[0_2px_8px_rgba(0,0,0,0.08)] transition-all duration-200"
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
            {sidebarOpen ? (
              <button
                type="button"
                className="scessaai-liquid-pill scessaai-sidebar-upgrade-pill inline-flex h-10 w-full min-w-0 flex-1 items-center justify-center rounded-full border px-4 text-[12px] font-semibold transition-all duration-200"
              >
                Upgrade plan
              </button>
            ) : null}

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
                  <div className="flex w-full items-center gap-1">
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
                      className="scessaai-account-switch-trigger flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left"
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
                        {user.displayName || "Scessa user"}
                      </span>
                      <span className="block truncate text-[11px] opacity-60">
                        {user.email || ""}
                      </span>
                    </span>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4 shrink-0 opacity-45" aria-hidden="true">
                        <path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>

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
                        {storedAccounts.map((account) => (
                          <button
                            key={account.uid}
                            type="button"
                            role="menuitem"
                            disabled={accountSwitching || logoutLoading || addAccountLoading}
                            onClick={() => void handleSwitchAccount(account)}
                            className="scessaai-account-switch-item flex min-h-[48px] w-full min-w-0 flex-col justify-center gap-0.5 rounded-[12px] px-3 py-2 text-left transition-colors disabled:opacity-50"
                          >
                            <span className="block w-full truncate text-[12px] font-medium">{account.displayName || "Scessa user"}</span>
                            <span className="block w-full truncate text-[10px] opacity-60">{account.email}</span>
                          </button>
                        ))}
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
                        disabled={logoutLoading || accountSwitching || addAccountLoading}
                        onClick={() => void handleAddAccount()}
                        className="scessaai-profile-menu-item flex h-10 w-full items-center gap-3 rounded-[12px] border border-transparent px-3 text-left text-[12px] transition-all duration-180 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 shrink-0" aria-hidden="true">
                          <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                        </svg>
                        <span>
                          {addAccountLoading ? "Preparing account…" : "Add another account"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>


                <button
                  type="button"
                  role="menuitem"
                  onClick={openSettings}
                  onMouseEnter={() => {
                    setProfileHelpOpen(false);
                    prefetchSettingsInterface();
                  }}
                  onFocus={() => {
                    setProfileHelpOpen(false);
                    prefetchSettingsInterface();
                  }}
                  className="scessaai-profile-menu-item flex h-11 w-full items-center gap-3 rounded-[12px] border border-transparent px-3 text-left text-[13px] transition-all duration-180"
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
                      className="scessaai-profile-menu-item flex h-11 w-full items-center gap-3 rounded-[12px] border border-transparent px-3 text-left text-[13px] transition-all duration-180"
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

                <div className="my-1 border-t border-black/[0.08]" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={logoutLoading || accountSwitching || addAccountLoading}
                  onClick={() => {
                    const currentAccount = storedAccounts.find((account) => account.uid === user.uid) || {
                      uid: user.uid,
                      providerId: user.providerData.find((item) => item.providerId !== "password" && item.providerId !== "firebase")?.providerId || "firebase",
                      displayName: user.displayName || "Scessa user",
                      email: user.email || "",
                      photoURL: user.photoURL,
                      authAppName: activeAuthAppName,
                    };
                    openLogoutConfirmation(currentAccount);
                  }}
                  className="scessaai-profile-menu-item flex h-11 w-full items-center gap-3 rounded-[12px] border border-transparent px-3 text-left text-[13px] text-red-600 transition-all duration-180 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Image src="/icons/log-out.svg" alt="" width={19} height={19} className="h-[19px] w-[19px] shrink-0" unoptimized />
                  <span>Log out</span>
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

        <section className="relative h-full min-h-0 min-w-0 flex-1 overflow-hidden">
          {activeView === "images" ? (
            <div className="h-full min-h-0 overflow-y-auto">
              <ImageInterface
                onBack={() => navigateToView("chat")}
                onOpenSidebar={() => { setProfileMenuOpen(false); setSidebarOpen(true); }}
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
            <ProjectsInterface
              onBack={() => navigateToView("chat")}
              onOpenSidebar={() => { setProfileMenuOpen(false); setSidebarOpen(true); }}
            />
          ) : activeView === "plugins" ? (
            <PluginsInterface
              onBack={() => navigateToView("chat")}
              onOpenSidebar={() => { setProfileMenuOpen(false); setSidebarOpen(true); }}
            />
          ) : activeView === "library" ? (
            <LibraryInterface
              onBack={() => navigateToView("chat")}
              onOpenSidebar={() => { setProfileMenuOpen(false); setSidebarOpen(true); }}
              onOpenStorageSettings={openStorageSettings}
            />
          ) : (
            <div className="flex h-full min-h-0 flex-col overflow-hidden">
              {/* HEADER */}

            <header
              className="scessaai-chat-header pointer-events-none absolute left-0 right-0 top-0 z-30 flex h-[58px] w-full items-center justify-between gap-3 px-7 max-[640px]:px-3"
              style={{ backgroundColor: "transparent", border: 0, boxShadow: "none", color: appearance === "dark" ? "#f4f4f5" : "#171717" }}
            >
              <div className="pointer-events-auto flex min-w-0 max-w-[min(52%,520px)] items-center gap-2">
                <button
                  type="button"
                  aria-label="Open navigation sidebar"
                  aria-expanded={sidebarOpen}
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setSidebarOpen(true);
                  }}
                  className="scessaai-liquid-icon scessaai-mobile-sidebar-trigger h-10 w-10 min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-neutral-200 bg-transparent text-current dark:border-neutral-700"
                >
                  <Image src="/icons/sidebar.svg" alt="" width={20} height={20} className="h-5 w-5" unoptimized />
                </button>
                {activeChatForHeader ? (
                  editingChatId === activeChatForHeader.id ? (
                  <input
                    ref={renameInputRef}
                    type="text"
                    aria-label="Rename chat"
                    value={renameDraft}
                    maxLength={80}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onBlur={() => commitRecentChatRename(activeChatForHeader.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitRecentChatRename(activeChatForHeader.id);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        cancelRecentChatRename();
                      }
                    }}
                    style={{ width: renameInputWidth ? `${renameInputWidth}px` : "min(52vw, 360px)" }}
                    className="scessaai-chat-title-input h-10 min-w-[120px] rounded-full border border-neutral-300 bg-white px-4 text-[14px] font-semibold text-neutral-900 outline-none transition-[width,border-color,box-shadow] duration-200 ease-out focus:border-neutral-500"
                  />
                ) : (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Chat title: ${activeChatForHeader.title}. Double-click to rename.`}
                    className="scessaai-chat-title-pill inline-flex h-10 min-h-10 min-w-0 max-w-[min(42vw,420px)] cursor-pointer select-none items-center truncate rounded-full border border-transparent px-4 text-[14px] font-semibold leading-5 tracking-[-0.01em] outline-none transition-[width,background-color,border-color,box-shadow] duration-200"
                    onDoubleClick={(event) => {
                      if (!activeChatForHeader) return;
                      const currentWidth = event.currentTarget.getBoundingClientRect().width;
                      setRenameInputWidth(currentWidth);
                      renameRecentChat(activeChatForHeader);
                      window.requestAnimationFrame(() => {
                        window.requestAnimationFrame(() => {
                          setRenameInputWidth(Math.min(Math.max(280, currentWidth + 80), Math.min(window.innerWidth * 0.52, 360)));
                        });
                      });
                    }}
                    onKeyDown={(event) => {
                      if ((event.key === "Enter" || event.key === " ") && activeChatForHeader) {
                        event.preventDefault();
                        renameRecentChat(activeChatForHeader);
                        setRenameInputWidth(Math.min(window.innerWidth * 0.52, 360));
                      }
                    }}
                  >
                    {activeChatForHeader.title}
                  </span>
                  )
                ) : null}
              </div>

              <div data-renaming={activeChatForHeader && editingChatId === activeChatForHeader.id ? "true" : "false"} data-message-open={messageMenuOpen ? "true" : "false"} className="scessaai-chat-header-actions scessaai-chat-action-pill pointer-events-auto flex shrink-0 items-center gap-2 rounded-full border px-2 py-1 max-[640px]:gap-1">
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
                      className="scessaai-chat-popover scessaai-chat-header-message-menu absolute right-0 top-[52px] z-[70] w-[220px] rounded-[22px] border p-2 shadow-[0_8px_28px_rgba(0,0,0,0.08)]"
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
                            "group flex h-10 w-full items-center gap-3 rounded-[12px] border border-transparent px-3 text-[13px] transition-all duration-200 hover:border-[#e7e7e7] hover:bg-neutral-50 hover:shadow-[0_2px_5px_rgba(0,0,0,0.045)]",
                            item.label === "Delete" ? "text-red-600" : "",
                          ].join(" ")}
                        >
                          <Image
                            src={item.icon}
                            alt=""
                            width={22}
                            height={22}
                            className="scessaai-sidebar-icon h-[22px] w-[22px]"
                          />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  aria-label={workspacePanelOpen ? "Close workspace panel" : "Open workspace panel"}
                  aria-expanded={workspacePanelOpen}
                  aria-controls="scessaai-workspace-panel"
                  data-scessaai-tooltip={workspacePanelOpen ? "Close workspace panel" : "Open workspace panel"}
                  data-scessaai-tooltip-side="left"
                  onClick={() => {
                    setMessageMenuOpen(false);
                    setPlusMenuOpen(false);
                    setModelMenuOpen(false);
                    setProfileMenuOpen(false);
                    setWorkspacePanelOpen((open) => !open);
                    setWorkspacePanelPreview(null);
                  }}
                  className="scessaai-chat-new-action scessaai-chat-panel-toggle scessaai-no-icon-bubble hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-colors md:inline-flex"
                >
                  <Image src="/icons/toggle.svg" alt="" width={19} height={19} className="scessaai-sidebar-icon h-[19px] w-[19px]" unoptimized />
                </button>
                <button
                  type="button"
                  aria-label="New chat"
                  data-scessaai-tooltip="New chat"
                  data-scessaai-tooltip-side="left"
                  onClick={() => {
                    setMessageMenuOpen(false);
                    setPlusMenuOpen(false);
                    setModelMenuOpen(false);
                    setProfileMenuOpen(false);
                    handleNewChat();
                  }}
                  className="scessaai-chat-new-action scessaai-no-icon-bubble inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent transition-colors md:hidden"
                >
                  <Image src="/icons/new-chat.svg" alt="" width={19} height={19} className="scessaai-sidebar-icon h-[19px] w-[19px]" unoptimized />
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
                className="scessaai-chat-conversation-scroll absolute inset-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain px-5 [scrollbar-width:thin] [scrollbar-color:#b8b8b8_transparent] [&::-webkit-scrollbar]:w-[7px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#b8b8b8] [&::-webkit-scrollbar-thumb]:hover:bg-[#888]"
              >
                {messages.length === 0 ? (
                  <div className="flex min-h-full items-center justify-center pb-[145px]">
                    <div className="flex flex-col items-center justify-center gap-5">
                      <ScessaLogoLoader
                        theme={appearance === "dark" ? "Dark" : "Light"}
                        label="Scessa"
                        size={64}
                        spinOnHover
                        className="scessaai-chat-logo-hover h-16 w-16 shrink-0 cursor-pointer"
                      />
                      <h1 className="scessaai-chat-greeting select-none text-center text-[clamp(28px,4vw,42px)] font-normal leading-[1.2] tracking-[-0.035em]">
                        {greeting}
                      </h1>
                    </div>
                  </div>
                ) : (
                  <div
                    className="mx-auto flex min-h-full w-full min-w-0 max-w-[820px] flex-col justify-end gap-2.5 pt-3"
                    style={{
                      paddingBottom: `${Math.max(
                        164,
                        128 + Math.max(0, composerTextHeight - 40) + (selectedAttachments.length ? 178 : 0) + 30,
                      )}px`,
                    }}
                  >
                    {messages.map((message) => {
                      if (message.role === "user") {
                        return (
                          <div
                            key={message.id}
                            data-message-id={message.id}
                            className="flex w-full min-w-0 flex-col items-end gap-1"
                          >
                            <div
                              data-message-role="user"
                              className="min-w-0 w-fit max-w-[min(82%,680px)] whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-[24px] border px-4 py-3 text-[15px] leading-6 shadow-[0_2px_5px_rgba(0,0,0,0.045)]"
                              style={appearance === "dark"
                                ? { backgroundColor: "#222226", borderColor: "#4a4a53", color: "#e4e4e7" }
                                : { backgroundColor: "#ffffff", borderColor: "#e7e7e7", color: "#171717" }}
                            >
                              {renderMessageWithLinks(message.text, accentColor)}
                            </div>
                            <div className="scessaai-message-action-row justify-end pr-1">
                              <MessageActionButton
                                src="/icons/copy.svg"
                                label="Copy message"
                                onClick={() => void handleCopyMessage(message.text)}
                              />
                              <MessageActionButton
                                src="/icons/share-message.svg"
                                label="Share message"
                                onClick={() => void handleShareMessage(message.text)}
                              />
                              <MessageActionButton
                                src="/icons/edit.svg"
                                label="Edit message"
                                onClick={() => handleEditMessage(message.id)}
                              />
                            </div>
                          </div>
                        );
                      }

                      const feedback = messageFeedback[message.id] ?? null;
                      const moreMenuOpen = messageMoreMenuId === message.id;

                      return (
                        <div
                          key={message.id}
                          data-message-id={message.id}
                          data-message-role="assistant"
                          className="scessaai-assistant-message-row flex w-full min-w-0 flex-col items-stretch gap-1"
                        >
                          <div
                            className="scessaai-ai-answer block box-border min-w-0 w-full max-w-full self-stretch break-words px-0 py-0 [overflow-wrap:anywhere]"
                            style={{ color: appearance === "dark" ? "#f4f4f5" : "#171717" }}
                          >
                            <AnswerMarkdown text={message.text} accentColor={accentColor} appearance={appearance} />
                          </div>
                          {message.text.trim().length > 0 && (
                          <div className="scessaai-message-action-row justify-start">
                            <MessageActionButton
                              src="/icons/copy.svg"
                              label="Copy response"
                              onClick={() => void handleCopyMessage(message.text)}
                            />
                            <MessageActionButton
                              src="/icons/like.svg"
                              label="Like response"
                              active={feedback === "like"}
                              onClick={() => handleMessageFeedback(message.id, "like")}
                            />
                            <MessageActionButton
                              src="/icons/dislike.svg"
                              label="Dislike response"
                              active={feedback === "dislike"}
                              onClick={() => handleMessageFeedback(message.id, "dislike")}
                            />
                            <MessageActionButton
                              src="/icons/read.svg"
                              label="Read response aloud"
                              onClick={() => handleReadMessage(message.text)}
                            />
                            <MessageActionButton
                              src="/icons/share-message.svg"
                              label="Share response"
                              onClick={() => void handleShareMessage(message.text)}
                            />
                            <div
                              ref={moreMenuOpen ? messageMoreMenuRef : undefined}
                              className="relative"
                            >
                              <MessageActionButton
                                src="/icons/more.svg"
                                label="More message actions"
                                active={moreMenuOpen}
                                onClick={() => setMessageMoreMenuId((current) => current === message.id ? null : message.id)}
                              />
                              {moreMenuOpen && (
                                <div
                                  role="menu"
                                  aria-label="More message actions"
                                  className="scessaai-message-more-menu absolute left-0 top-[calc(100%+7px)] z-[120]"
                                >
                                  <div className="px-3 pb-2 pt-1 text-[11px] leading-4 opacity-65">
                                    {formatMessageDateTime(message.id)}
                                  </div>
                                  <div className="mb-1 border-t border-black/[0.08] dark:border-white/[0.10]" />
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="scessaai-message-more-item"
                                    onClick={() => handleBranchMessage(message.id)}
                                  >
                                    <Image src="/icons/branch.svg" alt="" width={17} height={17} className="scessaai-message-action-icon h-[17px] w-[17px]" />
                                    <span>Branch in new chat</span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={isGenerating}
                                    className="scessaai-message-more-item disabled:cursor-not-allowed disabled:opacity-40"
                                    onClick={() => handleRetryMessage(message.id)}
                                  >
                                    <Image src="/icons/retry.svg" alt="" width={17} height={17} className="scessaai-message-action-icon h-[17px] w-[17px]" />
                                    <span>Retry</span>
                                  </button>
                                </div>
                              )}
                            </div>
                            {Array.isArray(message.sources) && message.sources.length > 0 && (
                              <div ref={messageSourcesMenuId === message.id ? messageSourcesMenuRef : undefined} className="relative ml-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Open ${message.sources.length} web sources`}
                                  aria-expanded={messageSourcesMenuId === message.id}
                                  onClick={() => setMessageSourcesMenuId((current) => current === message.id ? null : message.id)}
                                  className="inline-flex h-[29px] max-w-[190px] items-center gap-1.5 rounded-full border border-black/[0.10] bg-black/[0.035] px-2.5 text-[10px] font-medium text-neutral-600 transition hover:bg-black/[0.07] dark:border-white/[0.12] dark:bg-white/[0.055] dark:text-zinc-300 dark:hover:bg-white/[0.10]"
                                >
                                  <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5 shrink-0" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.2"/><path d="M2.5 8h11M8 2c1.4 1.5 2 3.5 2 6s-.6 4.5-2 6c-1.4-1.5-2-3.5-2-6s.6-4.5 2-6Z" stroke="currentColor" strokeWidth="1.1"/></svg>
                                  <span className="truncate">{message.sources.length} sources</span>
                                  <svg viewBox="0 0 12 12" aria-hidden="true" className={`h-3 w-3 shrink-0 transition-transform ${messageSourcesMenuId === message.id ? "rotate-180" : ""}`} fill="none"><path d="m2.5 4.5 3.5 3 3.5-3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                </button>
                                {messageSourcesMenuId === message.id && (
                                  <div role="menu" aria-label="Web search sources" className="absolute left-0 top-[calc(100%+7px)] z-[125] max-h-64 w-[min(310px,calc(100vw-40px))] overflow-y-auto rounded-2xl border border-black/10 bg-white p-2 shadow-[0_12px_36px_rgba(0,0,0,0.14)] dark:border-white/10 dark:bg-[#202024]">
                                    <p className="px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-neutral-400">Sources used</p>
                                    {message.sources.map((source, index) => (
                                      <a key={`${source.url}-${index}`} role="menuitem" href={source.url} target="_blank" rel="noopener noreferrer" className="block rounded-xl px-2.5 py-2 text-left transition hover:bg-black/[0.045] dark:hover:bg-white/[0.07]">
                                        <span className="block truncate text-[12px] font-medium text-neutral-800 dark:text-zinc-100">{source.title || source.domain}</span>
                                        <span className="mt-0.5 block truncate text-[10px] text-neutral-500 dark:text-zinc-400">{source.domain}</span>
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                          )}
                        </div>
                      );
                    })}

                    {isGenerating && !messages.some((item) => item.role === "assistant" && item.isStreaming && item.text) && (
                      <div
                        className="scessaai-generation-indicator flex w-full items-center justify-start gap-3 pb-[265px]"
                        data-scessaai-generation-indicator="true"
                      >
                        <ScessaLogoLoader
                          theme={appearance === "dark" ? "Dark" : "Light"}
                          label="Scessa is generating"
                          size={28}
                          className="scessaai-thinking-badge h-7 w-7 shrink-0"
                        />
                        <span
                          aria-live="polite"
                          aria-atomic="true"
                          aria-label={generationStatus === "searching" ? "Scessa is searching the web" : generationStatus === "generating" ? "Scessa is writing a response" : "Scessa is thinking"}
                          className="scessaai-generation-status-shimmer text-[14px] font-medium"
                        >
                          <span
                            key={`${generationStatus}-${generationPhraseIndex}`}
                            className="scessaai-generation-status-text"
                          >
                            {GENERATION_STATUS_PHRASES[generationStatus][generationPhraseIndex]}
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Subtle fade at the top edge of the conversation */}
              <div
                aria-hidden="true"
                className="scessaai-conversation-fade pointer-events-none absolute inset-x-0 top-0 z-10"
              />

              {/* ASKING BAR — original two-to-five-line behavior preserved */}

              <div
                className="scessaai-chat-composer-dock pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-5 pb-5"
              >
                <div className="pointer-events-auto relative w-full max-w-[820px]">
                  {messages.length > 0 && !isConversationAtBottom && (
                    <button
                      type="button"
                      aria-label="Scroll to latest messages"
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
                              className="scessaai-sidebar-icon h-[22px] w-[22px]"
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
                            <ProviderLogo provider={selectedModel.provider} size={19} />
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
                                  {filteredFreeModel && (
                                    <section className="mb-2">
                                      <div className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">
                                        Free model
                                      </div>
                                      <button
                                        key={filteredFreeModel.id}
                                        type="button"
                                        onClick={() => {
                                          setSelectedModelId(filteredFreeModel.id);
                                          setModelMenuOpen(false);
                                          setModelSearch("");
                                        }}
                                        className="scessaai-chat-model-option flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[14px] font-normal transition-colors hover:bg-black/[0.045]"
                                      >
                                        <span className="flex min-w-0 flex-1 items-center gap-3">
                                          <ProviderLogo provider={filteredFreeModel.provider} size={23} />
                                          <span className="min-w-0 flex-1">
                                            <span className="block truncate">{filteredFreeModel.name}</span>
                                            <span className="mt-0.5 block truncate text-[12px] text-neutral-500">
                                              {formatProviderName(filteredFreeModel.provider)} · No-cost endpoint
                                            </span>
                                          </span>
                                          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                            FREE
                                          </span>
                                        </span>
                                        {selectedModelId === filteredFreeModel.id && (
                                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0"><polyline points="5,12 10,17 19,7" /></svg>
                                        )}
                                      </button>
                                    </section>
                                  )}

                                  <div className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">
                                    Best models
                                  </div>

                                  {MODEL_PROVIDER_GROUPS.map((provider) => {
                                    const providerModels = filteredRemoteModels.filter(
                                      (model) => model.provider === provider.id,
                                    );
                                    if (providerModels.length === 0) return null;

                                    return (
                                      <section key={provider.id} className="mb-2">
                                        <div className="flex items-center gap-2 px-3 pb-1 pt-2 text-[12px] font-semibold text-neutral-500">
                                          <ProviderLogo provider={provider.id} size={17} />
                                          <span>{provider.label}</span>
                                          <span className="ml-auto text-[10px] font-normal text-neutral-400">
                                            {providerModels.length}/5
                                          </span>
                                        </div>
                                        {providerModels.map((model) => (
                                          <button
                                            key={model.id}
                                            type="button"
                                            data-scessaai-tooltip={model.name || model.id}
                                            onClick={() => {
                                              setSelectedModelId(model.id);
                                              setModelMenuOpen(false);
                                              setModelSearch("");
                                            }}
                                            className="scessaai-chat-model-option flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[14px] font-normal transition-colors hover:bg-black/[0.045]"
                                          >
                                            <span className="flex min-w-0 flex-1 items-center gap-3">
                                              <ProviderLogo provider={model.provider} size={23} />
                                              <span className="min-w-0 flex-1">
                                                <span className="block truncate">{model.name}</span>
                                                <span className="mt-0.5 block truncate text-[12px] text-neutral-500">{provider.label}</span>
                                              </span>
                                            </span>
                                            {selectedModelId === model.id && (
                                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0"><polyline points="5,12 10,17 19,7" /></svg>
                                            )}
                                          </button>
                                        ))}
                                      </section>
                                    );
                                  })}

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

                                  {!modelCatalogueLoading && !modelCatalogueError && filteredRemoteModels.length === 0 && !filteredFreeModel && (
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

          {workspacePanelOpen && activeView === "chat" ? (
            <aside
              id="scessaai-workspace-panel"
              role="complementary"
              aria-label="Workspace panel"
              className="scessaai-workspace-panel absolute right-3 top-[68px] z-[85] hidden h-[calc(100%_-_80px)] w-[min(390px,calc(100%_-_24px))] min-w-0 flex-col overflow-hidden rounded-[24px] border shadow-[0_18px_64px_rgba(0,0,0,.20)] md:flex"
              style={{
                backgroundColor: appearance === "dark" ? "rgba(28,28,32,.96)" : "rgba(255,255,255,.96)",
                borderColor: appearance === "dark" ? "rgba(255,255,255,.13)" : "rgba(0,0,0,.09)",
                color: appearance === "dark" ? "#f4f4f5" : "#171717",
                backdropFilter: "blur(24px) saturate(170%)",
                WebkitBackdropFilter: "blur(24px) saturate(170%)",
              }}
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-4" style={{ borderColor: appearance === "dark" ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.07)" }}>
                <div className="min-w-0">
                  <h2 className="truncate text-[15px] font-semibold tracking-[-0.02em]">Workspace</h2>
                  <p className="mt-0.5 truncate text-[11px] opacity-55">Files, images, code and sources</p>
                </div>
                <button
                  type="button"
                  aria-label="Close workspace panel"
                  onClick={() => { setWorkspacePanelOpen(false); setWorkspacePanelPreview(null); }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.09]"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[17px] w-[17px]" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              </div>

              {!workspacePanelPreview ? (
                <>
                  <div role="tablist" aria-label="Workspace content" className="flex shrink-0 gap-1 overflow-x-auto border-b px-3 py-2" style={{ borderColor: appearance === "dark" ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.07)" }}>
                    {([
                      ["all", "All"],
                      ["files", "Files"],
                      ["images", "Images"],
                      ["code", "Code"],
                      ["sources", "Sources"],
                    ] as const).map(([tab, label]) => (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={workspacePanelTab === tab}
                        onClick={() => setWorkspacePanelTab(tab)}
                        className="shrink-0 rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors"
                        style={{
                          backgroundColor: workspacePanelTab === tab
                            ? appearance === "dark" ? "rgba(255,255,255,.13)" : "rgba(0,0,0,.075)"
                            : "transparent",
                          color: "inherit",
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3" style={{ scrollbarWidth: "thin" }}>
                    {workspacePanelLoading ? (
                      <div className="flex items-center gap-2 px-2 py-4 text-[12px] opacity-60">
                        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />
                        Loading your files...
                      </div>
                    ) : null}
                    {workspacePanelError ? <p role="status" className="px-2 py-2 text-[11px] text-red-500">{workspacePanelError}</p> : null}

                    {(workspacePanelTab === "all" || workspacePanelTab === "files" || workspacePanelTab === "images" || workspacePanelTab === "code") && (
                      <div className="space-y-1">
                        {workspaceFiles
                          .filter((asset) => {
                            const kind = getWorkspaceAssetIconKind(asset.originalName, asset.contentType);
                            if (workspacePanelTab === "images") return kind === "image";
                            if (workspacePanelTab === "files") return kind !== "image" && kind !== "code";
                            if (workspacePanelTab === "code") return kind === "code";
                            return true;
                          })
                          .map((asset) => {
                            const kind = getWorkspaceAssetIconKind(asset.originalName, asset.contentType);
                            return (
                              <button
                                key={asset.storagePath}
                                type="button"
                                disabled={!asset.ready}
                                onClick={() => void openWorkspaceAsset(asset)}
                                className="flex w-full min-w-0 items-center gap-3 rounded-[14px] border border-transparent px-3 py-2.5 text-left transition-colors hover:bg-black/[0.045] disabled:cursor-wait disabled:opacity-50 dark:hover:bg-white/[0.07]"
                              >
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]" style={{ backgroundColor: appearance === "dark" ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.045)" }}>
                                  <AttachmentTypeIcon kind={kind} />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[12px] font-medium">{asset.originalName}</span>
                                  <span className="mt-0.5 block text-[10px] opacity-50">{asset.ready ? formatWorkspaceFileSize(asset.sizeBytes) : "Uploading"}</span>
                                </span>
                                <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 opacity-45" fill="none"><path d="m9 5 7 7-7 7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                              </button>
                            );
                          })}
                      </div>
                    )}

                    {(workspacePanelTab === "all" || workspacePanelTab === "code") && workspaceCodeSnippets.length > 0 ? (
                      <section className="mt-4">
                        <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[.09em] opacity-45">Code snippets</p>
                        <div className="space-y-1">
                          {workspaceCodeSnippets.map((snippet) => (
                            <button
                              key={snippet.id}
                              type="button"
                              onClick={() => setWorkspacePanelPreview({ kind: "snippet", snippet })}
                              className="flex w-full min-w-0 items-center gap-3 rounded-[14px] px-3 py-2.5 text-left transition-colors hover:bg-black/[0.045] dark:hover:bg-white/[0.07]"
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]" style={{ backgroundColor: appearance === "dark" ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.045)" }}>
                                <AttachmentTypeIcon kind="code" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[12px] font-medium">{snippet.title}</span>
                                <span className="mt-0.5 block truncate text-[10px] opacity-50">{snippet.code.split("\n").length} lines · Chat response</span>
                              </span>
                              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 opacity-45" fill="none"><path d="m9 5 7 7-7 7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            </button>
                          ))}
                        </div>
                      </section>
                    ) : null}

                    {(workspacePanelTab === "all" || workspacePanelTab === "sources") && workspaceSources.length > 0 ? (
                      <section className="mt-4">
                        <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[.09em] opacity-45">Sources</p>
                        <div className="space-y-1">
                          {workspaceSources.map((source) => (
                            <button
                              key={source.url}
                              type="button"
                              onClick={() => setWorkspacePanelPreview({ kind: "source", source })}
                              className="flex w-full min-w-0 items-center gap-3 rounded-[14px] px-3 py-2.5 text-left transition-colors hover:bg-black/[0.045] dark:hover:bg-white/[0.07]"
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]" style={{ backgroundColor: appearance === "dark" ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.045)" }}>
                                <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[17px] w-[17px]" fill="none"><path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[12px] font-medium">{source.title || source.domain}</span>
                                <span className="mt-0.5 block truncate text-[10px] opacity-50">{source.domain}</span>
                              </span>
                              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 opacity-45" fill="none"><path d="m9 5 7 7-7 7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            </button>
                          ))}
                        </div>
                      </section>
                    ) : null}

                    {!workspacePanelLoading && workspacePanelTabContentEmpty ? (
                      <div className="flex min-h-[150px] flex-col items-center justify-center px-5 text-center">
                        <p className="text-[12px] font-medium">No {workspacePanelTab === "sources" ? "sources" : workspacePanelTab} yet</p>
                        <p className="mt-1 text-[11px] leading-5 opacity-50">Items of this type will appear here when they are added to your workspace.</p>
                      </div>
                    ) : null}

                    {!workspacePanelLoading && workspacePanelTab === "all" && workspaceFiles.length === 0 && workspaceCodeSnippets.length === 0 && workspaceSources.length === 0 ? (
                      <div className="flex h-full min-h-[180px] flex-col items-center justify-center px-5 text-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-[16px]" style={{ backgroundColor: appearance === "dark" ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.045)" }}>
                          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 opacity-55" fill="none"><path d="M5 4.5h9l5 5V20H5zM14 4.5V10h5M8 14h8M8 17h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        </span>
                        <p className="mt-3 text-[12px] font-medium">Nothing here yet</p>
                        <p className="mt-1 text-[11px] leading-5 opacity-50">Files, images, code snippets and web sources from your chats will appear here.</p>
                      </div>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: appearance === "dark" ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.07)" }}>
                    <button type="button" onClick={() => setWorkspacePanelPreview(null)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.09]" aria-label="Back to workspace list">
                      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="none"><path d="m15 5-7 7 7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                      {workspacePanelPreview.kind === "asset" ? workspacePanelPreview.asset.originalName : workspacePanelPreview.kind === "snippet" ? workspacePanelPreview.snippet.title : workspacePanelPreview.source.title || workspacePanelPreview.source.domain}
                    </span>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto p-3" style={{ scrollbarWidth: "thin" }}>
                    {workspacePanelPreviewLoading ? <p className="py-4 text-[12px] opacity-55">Opening preview...</p> : null}
                    {renderWorkspacePanelPreview()}
                  </div>
                </div>
              )}
            </aside>
          ) : null}
        </section>


        {addAccountLimitSheetOpen && (
          <div
            className="fixed inset-0 z-[430] flex items-end justify-center bg-black/40 px-0 pb-0 backdrop-blur-[3px] sm:items-center sm:px-4 sm:py-6"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !logoutLoading) {
                setAddAccountLimitSheetOpen(false);
                setSelectedAddAccountLogoutUid("");
                setLogoutError("");
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="scessa-add-account-limit-title"
              className="w-full max-w-[430px] rounded-t-[26px] border px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-5 shadow-[0_18px_70px_rgba(0,0,0,0.28)] sm:rounded-[24px] sm:pb-5"
              style={{
                backgroundColor: appearance === "dark" ? "#202024" : "#ffffff",
                borderColor: appearance === "dark" ? "#44444c" : "#e7e7e7",
                color: appearance === "dark" ? "#f4f4f5" : "#171717",
              }}
            >
              {logoutLoading ? (
                <div className="flex flex-col items-center justify-center py-7 text-center" role="status" aria-live="polite">
                  <ScessaLogoLoader
                    theme={appearance === "dark" ? "Dark" : "Light"}
                    label="Logging out of Scessa"
                    size={78}
                    className="h-[78px] w-[78px]"
                  />
                  <p className="mt-4 text-[14px] font-semibold">Logging out</p>
                  <p className="mt-1 max-w-[270px] truncate text-[12px] opacity-60">
                    {getKnownAccounts().find((account) => account.uid === selectedAddAccountLogoutUid)?.email || "Selected account"}
                  </p>
                </div>
              ) : (
                <>
                  <div className="mb-4">
                    <h2 id="scessa-add-account-limit-title" className="text-[16px] font-semibold tracking-[-0.02em]">
                      Add another account
                    </h2>
                    <p className="mt-1.5 text-[12px] leading-5 opacity-65">
                      Choose one account to log out. Scessa will automatically switch to the account that remains signed in.
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    {getKnownAccounts().map((account) => {
                      const selected = account.uid === selectedAddAccountLogoutUid;
                      return (
                        <button
                          key={account.uid}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setSelectedAddAccountLogoutUid(account.uid);
                            setLogoutError("");
                          }}
                          className="flex w-full cursor-pointer items-center gap-3 rounded-[15px] border px-3 py-3 text-left transition-colors"
                          style={{
                            backgroundColor: selected
                              ? appearance === "dark" ? "rgba(255,255,255,0.09)" : "#f3f3f3"
                              : "transparent",
                            borderColor: selected
                              ? appearance === "dark" ? "#777780" : "#b9b9b9"
                              : appearance === "dark" ? "#3b3b42" : "#e8e8e8",
                          }}
                        >
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-200 text-[12px] font-medium text-neutral-700">
                            {account.photoURL ? (
                              <img src={account.photoURL} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                            ) : (
                              (account.displayName || account.email || "S").slice(0, 1).toUpperCase()
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium">{account.displayName || "Scessa user"}</span>
                            <span className="mt-0.5 block truncate text-[11px] opacity-60">{account.email || "No email address"}</span>
                          </span>
                          <span
                            className="inline-flex h-8 min-w-[70px] shrink-0 items-center justify-center rounded-full border px-3 text-[11px] font-medium"
                            style={{
                              borderColor: appearance === "dark" ? "#55555c" : "#d8d8d8",
                              backgroundColor: selected
                                ? appearance === "dark" ? "#f4f4f5" : "#171717"
                                : "transparent",
                              color: selected
                                ? appearance === "dark" ? "#171717" : "#ffffff"
                                : "inherit",
                            }}
                          >
                            {selected ? "Chosen" : "Choose"}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {logoutError ? (
                    <p role="alert" className="mt-3 text-[12px] leading-5 text-red-500">{logoutError}</p>
                  ) : null}

                  <div className="mt-5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddAccountLimitSheetOpen(false);
                        setSelectedAddAccountLogoutUid("");
                        setLogoutError("");
                      }}
                      className="h-10 min-w-[92px] cursor-pointer rounded-full border px-4 text-[12px] font-medium opacity-80 transition-colors hover:bg-neutral-100 dark:hover:bg-white/[0.08]"
                      style={{ borderColor: appearance === "dark" ? "#4a4a52" : "#dedede" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!selectedAddAccountLogoutUid}
                      onClick={() => {
                        const selectedAccount = getKnownAccounts().find(
                          (account) => account.uid === selectedAddAccountLogoutUid,
                        );
                        if (selectedAccount) void handleLogout(selectedAccount, true);
                      }}
                      className="h-10 min-w-[112px] cursor-pointer rounded-full bg-neutral-900 px-5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
                    >
                      Log out
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {logoutConfirmOpen && (
          <div
            className="fixed inset-0 z-[420] flex items-center justify-center bg-black/35 px-4 py-6 backdrop-blur-[3px]"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !logoutLoading) {
                setLogoutConfirmOpen(false);
                setLogoutTargetAccount(null);
                setLogoutError("");
              }
            }}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="scessaai-logout-dialog-title"
              aria-describedby="scessaai-logout-dialog-description"
              className="w-full max-w-[310px] rounded-[20px] border px-5 py-5 shadow-[0_18px_60px_rgba(0,0,0,0.24)]"
              style={{
                backgroundColor: appearance === "dark" ? "#202024" : "#ffffff",
                borderColor: appearance === "dark" ? "#44444c" : "#e7e7e7",
                color: appearance === "dark" ? "#f4f4f5" : "#171717",
              }}
            >
              {logoutLoading ? (
                <div className="flex flex-col items-center justify-center py-3 text-center" role="status" aria-live="polite">
                  <ScessaLogoLoader
                    theme={appearance === "dark" ? "Dark" : "Light"}
                    label="Logging out of Scessa"
                    size={76}
                    className="scessaai-logout-real-logo h-[76px] w-[76px]"
                  />
                  <p id="scessaai-logout-dialog-title" className="mt-4 text-[14px] font-semibold">Logging out</p>
                  <p id="scessaai-logout-dialog-description" className="mt-1 text-[12px] opacity-60">
                    {logoutTargetAccount?.displayName || logoutTargetAccount?.email || "Your account"}
                  </p>
                </div>
              ) : (
                <>
                  <h2 id="scessaai-logout-dialog-title" className="text-[15px] font-semibold tracking-[-0.01em]">Are you sure you want to log out?</h2>
                  <p id="scessaai-logout-dialog-description" className="mt-2 text-[12px] leading-5 opacity-65">
                    {logoutTargetAccount?.displayName || logoutTargetAccount?.email || "This account"} will be signed out of Scessa on this device.
                  </p>
                  {logoutError ? <p role="alert" className="mt-3 text-[12px] leading-5 text-red-500">{logoutError}</p> : null}
                  <div className="mt-5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLogoutConfirmOpen(false);
                        setLogoutTargetAccount(null);
                        setLogoutError("");
                      }}
                      className="h-9 min-w-[88px] rounded-full border border-neutral-200 px-4 text-[12px] font-medium opacity-80 transition-colors hover:bg-neutral-100 dark:border-white/10 dark:hover:bg-white/[0.08]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="h-9 min-w-[88px] rounded-full border border-neutral-900 bg-neutral-900 px-5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-700 dark:border-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
                    >
                      {logoutError ? "Try again" : "Log out"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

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
            <ScessaLogoLoader
              theme={appearance === "dark" ? "Dark" : "Light"}
              label="Switching account"
              size={82}
              className="h-[82px] w-[82px]"
            />
            <div className="text-center">
              <p className="text-[15px] font-medium">Switching account</p>
              <p className="mt-1 text-[13px] opacity-65">{switchingAccountName}</p>
            </div>
          </div>
        )}

        {viewTransitionLoading && (
          <div
            role="status"
            aria-live="polite"
            aria-label="Opening interface"
            className="fixed inset-0 z-[600] flex items-center justify-center backdrop-blur-[2px]"
            style={{
              backgroundColor: appearance === "dark" ? "rgba(9, 9, 11, 0.94)" : "rgba(255, 255, 255, 0.94)",
            }}
          >
            <ScessaLogoLoader
              theme={appearance === "dark" ? "Dark" : "Light"}
              label="Opening interface"
              size={82}
              className="h-[82px] w-[82px]"
            />
          </div>
        )}

      </div>
          <style jsx global>{`
        /* Mobile app: keep all scrollable surfaces usable without visible scrollbars. */
        @media (max-width: 767px) {
          .scessaai-app-root,
          .scessaai-app-root * {
            scrollbar-width: none !important;
            -ms-overflow-style: none !important;
          }
          .scessaai-app-root *::-webkit-scrollbar {
            display: none !important;
            width: 0 !important;
            height: 0 !important;
          }
          .scessaai-chat-conversation-scroll,
          .scessaai-chat-sidebar .scessaai-sidebar-expanded > div,
          .scessaai-image-workspace,
          .scessaai-library-root,
          .scessaai-plugins-root,
          .scessaai-trash-root,
          .scessaai-projects-root {
            scrollbar-width: none !important;
            -ms-overflow-style: none !important;
          }
          .scessaai-chat-composer-dock {
            position: absolute !important;
            top: auto !important;
            bottom: 0 !important;
            left: 0 !important;
            right: 0 !important;
            transform: none !important;
          }
          /* A consistent grey interaction bubble; composer controls keep their own design. */
          @media (hover: hover) and (pointer: fine) {
            .scessaai-app-root button:not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not([class*="danger"]):not([class*="delete"]):not(:disabled):hover,
            .scessaai-app-root [role="menuitem"]:not(:disabled):hover {
              background-color: rgba(128, 128, 128, 0.12) !important;
              border-color: rgba(128, 128, 128, 0.22) !important;
              box-shadow: none !important;
            }
          }
          .scessaai-app-root button:not(.scessaai-chat-composer button):not(.scessaai-image-composer button):not([class*="danger"]):not([class*="delete"]):not(:disabled):active,
          .scessaai-app-root [role="menuitem"]:not(:disabled):active {
            background-color: rgba(128, 128, 128, 0.16) !important;
          }
          /* Sidebar icon-only actions use round grey bubbles. Text navigation stays rounded-rectangular. */
          .scessaai-chat-sidebar .scessaai-sidebar-hover-bubble:has(> img:only-child),
          .scessaai-chat-sidebar .scessaai-sidebar-hover-bubble:has(> svg:only-child),
          .scessaai-mobile-sidebar-trigger,
          .scessaai-chat-header .scessaai-mobile-sidebar-trigger {
            border-radius: 9999px !important;
          }
          .scessaai-chat-action-pill {
            min-height: 42px !important;
            gap: 4px !important;
            padding: 2px 5px !important;
            border-radius: 9999px !important;
            background: rgba(128,128,128,0.07) !important;
            border-color: rgba(128,128,128,0.20) !important;
          }
          .scessaai-chat-header-actions > button {
            display: inline-flex !important;
            width: 36px !important;
            min-width: 36px !important;
            height: 36px !important;
            min-height: 36px !important;
            flex: 0 0 36px !important;
          }
          .scessaai-chat-header-actions > div {
            display: block !important;
            flex: 0 0 auto !important;
          }
          .scessaai-chat-header-message-menu {
            display: flex !important;
            flex-direction: column !important;
            align-items: stretch !important;
            width: max-content !important;
            min-width: min(224px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
            height: max-content !important;
            max-height: min(62dvh, calc(100dvh - 84px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
            padding: 8px !important;
          }
          .scessaai-chat-header-message-menu > button {
            display: flex !important;
            flex: 0 0 auto !important;
            width: 100% !important;
            min-width: 0 !important;
            min-height: 44px !important;
            height: auto !important;
            white-space: normal !important;
            line-height: 1.35 !important;
            justify-content: flex-start !important;
            align-items: center !important;
            padding: 9px 11px !important;
          }
          .scessaai-profile-anchor {
            display: flex !important;
            align-items: center !important;
            gap: 8px !important;
            bottom: max(14px, env(safe-area-inset-bottom)) !important;
            left: 14px !important;
          }
          .scessaai-sidebar-upgrade-pill {
            min-width: 108px !important;
            height: 38px !important;
            padding: 0 13px !important;
            font-size: 11px !important;
            white-space: nowrap !important;
          }
          .scessaai-profile-menu {
            width: min(280px, calc(100vw - 28px)) !important;
            max-width: calc(100vw - 28px) !important;
            max-height: calc(100dvh - 112px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
          }
          .scessaai-account-switch-float,
          .scessaai-profile-help-submenu {
            width: max-content !important;
            min-width: min(220px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
            height: max-content !important;
            max-height: calc(100dvh - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
          }
          .scessaai-account-switch-item {
            min-height: 48px !important;
            height: auto !important;
            white-space: normal !important;
          }
          /* Every semantic dropdown, picker and sheet is constrained to the visual viewport. */
          .scessaai-app-root [role="menu"],
          .scessaai-app-root [role="listbox"],
          .scessaai-app-root [role="dialog"],
          .scessaai-app-root [role="alertdialog"],
          .scessaai-app-root [data-radix-popper-content-wrapper],
          .scessaai-app-root .library-menu-popover,
          .scessaai-app-root .plugins-popover,
          .scessaai-app-root .plugins-menu-popover {
            box-sizing: border-box !important;
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-app-root [role="menu"],
          .scessaai-app-root [role="listbox"] {
            overflow-x: hidden !important;
            overflow-y: auto !important;
          }
          .scessaai-app-root [role="menu"] > button,
          .scessaai-app-root [role="listbox"] > button {
            flex: 0 0 auto !important;
            min-height: 40px !important;
            height: auto !important;
          }
        }

        /* One shared liquid-glass pill for Message + New Chat; no individual icon bubbles. */
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-no-icon-bubble,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-header-action-icon,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action {
          border: 1px solid transparent !important;
          border-radius: 9999px !important;
          background: transparent !important;
          box-shadow: none !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-no-icon-bubble:hover,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-no-icon-bubble:active,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action:hover,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action:active {
          background: rgba(128,128,128,.13) !important;
          box-shadow: none !important;
        }
        /* Message + New Chat are two actions inside ONE continuous liquid-glass
           control. Never draw separate grey/glass circles behind either icon. */
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-header-action-icon,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action {
          width: 36px !important;
          height: 36px !important;
          flex: 0 0 36px !important;
          border: 1px solid transparent !important;
          border-radius: 9999px !important;
          background: transparent !important;
          box-shadow: none !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
          transition: opacity 160ms ease, transform 160ms ease !important;
        }
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-header-action-icon:hover,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-header-action-icon:focus,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-header-action-icon:focus-visible,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-header-action-icon:active,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action:hover,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action:focus,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action:focus-visible,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action:active {
          background: transparent !important;
          border-color: transparent !important;
          box-shadow: none !important;
          opacity: .78 !important;
        }
        /* Interaction feedback belongs to the entire glass pill, not each icon. */
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-header-action-icon:hover),
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-header-action-icon:focus-visible),
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-new-action:hover),
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-new-action:focus-visible) {
          filter: brightness(.985) saturate(1.04);
          box-shadow: inset 0 1px 0 rgba(255,255,255,.24), 0 8px 24px rgba(0,0,0,.10) !important;
        }
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-header-action-icon:active),
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-new-action:active),
        .scessaai-app-root .scessaai-chat-action-pill[data-message-open="true"] {
          filter: brightness(.97) saturate(1.06);
        }
        /* Pin, More, Copy, Like and Dislike stay as bare icons, not glass/grey bubbles. */
        .scessaai-app-root .scessaai-chat-row-icon-action,
        .scessaai-app-root .scessaai-chat-row-icon-action:hover,
        .scessaai-app-root .scessaai-chat-row-icon-action:focus-visible,
        .scessaai-app-root .scessaai-chat-row-icon-action:active,
        .scessaai-app-root .scessaai-message-action-button,
        .scessaai-app-root .scessaai-message-action-button:hover,
        .scessaai-app-root .scessaai-message-action-button:focus-visible,
        .scessaai-app-root .scessaai-message-action-button:active,
        .scessaai-app-root .scessaai-message-action-button.is-active {
          background: transparent !important;
          border-color: transparent !important;
          box-shadow: none !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
        .scessaai-app-root .scessaai-chat-row-icon-action:hover,
        .scessaai-app-root .scessaai-chat-row-icon-action:focus-visible,
        .scessaai-app-root .scessaai-chat-row-icon-action:active {
          opacity: .72 !important;
        }
        .scessaai-app-root .scessaai-chat-history-row > button,
        .scessaai-app-root .scessaai-chat-history-row > button:hover,
        .scessaai-app-root .scessaai-chat-history-row > button:focus-visible,
        .scessaai-app-root .scessaai-chat-history-row > button:active {
          background: transparent !important;
          border-color: transparent !important;
          box-shadow: none !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
        /* A chat row is one uninterrupted pill from title through Pin and More.
           None of the three child controls paints its own hover/active bubble. */
        .scessaai-app-root .scessaai-chat-history-row {
          width: 100% !important;
          height: 40px !important;
          min-height: 40px !important;
          border-radius: 12px !important;
          overflow: hidden !important;
          background: transparent !important;
          cursor: pointer !important;
        }
        .scessaai-app-root .scessaai-chat-history-row:hover,
        .scessaai-app-root .scessaai-chat-history-row:focus-within,
        .scessaai-app-root .scessaai-chat-history-row:active,
        .scessaai-app-root .scessaai-chat-history-row.is-active {
          background: #eeeeef !important;
          border-color: transparent !important;
          box-shadow: none !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row:focus-within,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row:active,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row.is-active {
          background: rgba(255,255,255,.085) !important;
          border-color: transparent !important;
        }
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-main,
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-main:hover,
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-main:focus-visible,
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-main:active,
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-icon-action,
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-icon-action:hover,
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-icon-action:focus-visible,
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-icon-action:active {
          background: transparent !important;
          border: 0 !important;
          border-radius: 0 !important;
          box-shadow: none !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
        .scessaai-app-root .scessaai-chat-history-row > .scessaai-chat-row-icon-action {
          position: relative !important;
          z-index: 1 !important;
          cursor: pointer !important;
        }
        .scessaai-app-root .scessaai-message-action-button:hover,
        .scessaai-app-root .scessaai-message-action-button:focus-visible,
        .scessaai-app-root .scessaai-message-action-button:active {
          opacity: 1 !important;
          outline: none !important;
        }

        /* Sidebar footer: avatar remains fixed-size; Upgrade fills the remaining
           width exactly to the sidebar's inner right edge on desktop and mobile. */
        .scessaai-app-root .scessaai-profile-anchor {
          left: 16px !important;
          right: 16px !important;
          width: auto !important;
          align-items: center !important;
          gap: 9px !important;
        }
        .scessaai-app-root .scessaai-sidebar-upgrade-pill {
          display: inline-flex !important;
          flex: 1 1 0% !important;
          width: 100% !important;
          min-width: 0 !important;
          max-width: 100% !important;
          height: 40px !important;
          box-sizing: border-box !important;
          padding-left: 12px !important;
          padding-right: 12px !important;
          white-space: nowrap !important;
        }
        @media (max-width: 767px) {
          .scessaai-app-root .scessaai-profile-anchor {
            left: 14px !important;
            right: 14px !important;
            width: auto !important;
            gap: 8px !important;
          }
          .scessaai-app-root .scessaai-sidebar-upgrade-pill {
            flex: 1 1 0% !important;
            width: 100% !important;
            min-width: 0 !important;
            padding-left: 10px !important;
            padding-right: 10px !important;
          }
        }

        /* Apple-style liquid glass is enabled in Light as well as Dark mode
           for the sidebar Upgrade pill and the combined Message/New Chat pill. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-liquid-pill,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-action-pill {
          color: #171717 !important;
          border: 1px solid rgba(255,255,255,.86) !important;
          background: linear-gradient(145deg, rgba(245,246,248,.94), rgba(232,234,238,.82) 52%, rgba(216,220,227,.70)) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.96), inset 0 -1px 0 rgba(255,255,255,.42), 0 7px 22px rgba(25,35,50,.10) !important;
          -webkit-backdrop-filter: blur(22px) saturate(190%) brightness(1.04) !important;
          backdrop-filter: blur(22px) saturate(190%) brightness(1.04) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-liquid-pill,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-action-pill {
          color: #f4f4f5 !important;
          border: 1px solid rgba(255,255,255,.17) !important;
          background: linear-gradient(145deg, rgba(70,70,78,.78), rgba(34,34,40,.78) 54%, rgba(22,22,27,.72)) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.19), inset 0 -1px 0 rgba(255,255,255,.045), 0 8px 24px rgba(0,0,0,.28) !important;
          -webkit-backdrop-filter: blur(24px) saturate(175%) !important;
          backdrop-filter: blur(24px) saturate(175%) !important;
        }
        .scessaai-app-root .scessaai-liquid-pill:active,
        .scessaai-app-root .scessaai-chat-action-pill:active {
          transform: translateY(1px) scale(.99);
        }

        /* One full-width grey hover/active surface for each navigation option
           and each chat row, including the row's separate Pin and More controls. */
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-expanded .scessaai-sidebar-hover-bubble:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-expanded .scessaai-sidebar-hover-bubble:focus-visible,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-sidebar-expanded .scessaai-sidebar-hover-bubble:active,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-history-row:hover,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-history-row:focus-within,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-history-row:active,
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-history-row.is-active {
          background: #eeeeef !important;
          border-color: #e3e3e5 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-expanded .scessaai-sidebar-hover-bubble:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-expanded .scessaai-sidebar-hover-bubble:focus-visible,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-sidebar-expanded .scessaai-sidebar-hover-bubble:active,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row:hover,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row:focus-within,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row:active,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-history-row.is-active {
          background: rgba(255,255,255,.085) !important;
          border-color: rgba(255,255,255,.12) !important;
        }

        /* The combined Message + desktop Workspace toggle pill is liquid glass
           at rest. Hover only changes its response; it does not create the glass. */
        .scessaai-app-root .scessaai-chat-action-pill {
          position: relative !important;
          isolation: isolate !important;
          overflow: visible !important;
          border-radius: 9999px !important;
          transition: filter 180ms ease, box-shadow 180ms ease, transform 180ms ease !important;
        }
        .scessaai-app-root[data-scessaai-appearance="light"] .scessaai-chat-action-pill {
          background: linear-gradient(145deg, rgba(245,246,248,.94) 0%, rgba(232,234,238,.84) 43%, rgba(216,220,227,.72) 100%) !important;
          border: 1px solid rgba(255,255,255,.96) !important;
          box-shadow: inset 0 1.2px 0 rgba(255,255,255,.99), inset 0 -1px 0 rgba(255,255,255,.58), 0 8px 24px rgba(36,48,68,.13), 0 1px 3px rgba(25,35,50,.08) !important;
          -webkit-backdrop-filter: blur(26px) saturate(205%) brightness(1.06) !important;
          backdrop-filter: blur(26px) saturate(205%) brightness(1.06) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-action-pill {
          background: linear-gradient(145deg, rgba(77,78,87,.88) 0%, rgba(46,47,55,.83) 48%, rgba(26,27,33,.88) 100%) !important;
          border: 1px solid rgba(255,255,255,.22) !important;
          box-shadow: inset 0 1.2px 0 rgba(255,255,255,.24), inset 0 -1px 0 rgba(255,255,255,.065), 0 9px 26px rgba(0,0,0,.34), 0 1px 3px rgba(0,0,0,.18) !important;
          -webkit-backdrop-filter: blur(28px) saturate(190%) !important;
          backdrop-filter: blur(28px) saturate(190%) !important;
        }
        .scessaai-app-root .scessaai-chat-action-pill::before {
          content: "";
          position: absolute;
          inset: 1px;
          z-index: 0;
          border-radius: inherit;
          pointer-events: none;
          background: linear-gradient(165deg, rgba(255,255,255,.48), rgba(255,255,255,.12) 34%, transparent 70%);
          opacity: .78;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-action-pill::before {
          background: linear-gradient(165deg, rgba(255,255,255,.25), rgba(255,255,255,.075) 34%, transparent 72%);
          opacity: .82;
        }
        .scessaai-app-root .scessaai-chat-action-pill > * {
          position: relative;
          z-index: 1;
        }
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-header-action-icon,
        .scessaai-app-root .scessaai-chat-action-pill .scessaai-chat-new-action {
          background: transparent !important;
          border-color: transparent !important;
          box-shadow: none !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-header-action-icon:hover),
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-panel-toggle:hover),
        .scessaai-app-root .scessaai-chat-action-pill:has(.scessaai-chat-new-action:hover) {
          filter: brightness(1.015) saturate(1.06);
        }
        .scessaai-app-root .scessaai-workspace-panel {
          animation: scessaai-workspace-panel-enter 190ms cubic-bezier(.2,.75,.25,1) both;
        }
        @keyframes scessaai-workspace-panel-enter {
          from { opacity: 0; transform: translateX(14px) scale(.99); }
          to { opacity: 1; transform: translateX(0) scale(1); }
        }

        /* The collapsed top-left logo is the same 40px liquid-glass button as
           the other rail actions. Hover swaps only its artwork to sidebar.svg. */
        .scessaai-app-root .scessaai-logo-sidebar-trigger {
          position: relative !important;
          isolation: isolate !important;
          overflow: hidden !important;
          width: 40px !important;
          min-width: 40px !important;
          height: 40px !important;
          min-height: 40px !important;
          border: 1px solid rgba(255,255,255,.90) !important;
          border-radius: 9999px !important;
          background: linear-gradient(145deg, rgba(246,247,249,.92), rgba(232,234,238,.80) 52%, rgba(218,222,229,.68)) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.98), inset 0 -1px 0 rgba(255,255,255,.44), 0 4px 14px rgba(28,39,58,.105) !important;
          -webkit-backdrop-filter: blur(22px) saturate(190%) !important;
          backdrop-filter: blur(22px) saturate(190%) !important;
        }
        .scessaai-app-root .scessaai-logo-sidebar-trigger::before {
          content: "";
          position: absolute;
          inset: 1px;
          z-index: 0;
          border-radius: inherit;
          pointer-events: none;
          background: linear-gradient(160deg, rgba(255,255,255,.70), rgba(255,255,255,.16) 46%, transparent 78%);
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-logo-sidebar-trigger {
          border-color: rgba(255,255,255,.18) !important;
          background: linear-gradient(145deg, rgba(76,77,86,.88), rgba(43,44,52,.82) 54%, rgba(26,27,33,.86)) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.23), inset 0 -1px 0 rgba(255,255,255,.06), 0 5px 16px rgba(0,0,0,.30) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-logo-sidebar-trigger::before {
          background: linear-gradient(160deg, rgba(255,255,255,.27), rgba(255,255,255,.08) 46%, transparent 78%);
        }
        .scessaai-app-root .scessaai-logo-sidebar-trigger > img {
          position: relative !important;
          z-index: 1 !important;
          transition: opacity 140ms ease, transform 140ms ease !important;
        }

        /* Plus and microphone use the same always-visible liquid-glass finish.
           The glass belongs to each complete circular button, not just hover. */
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-composer-plus,
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-dictate {
          position: relative !important;
          isolation: isolate !important;
          overflow: hidden !important;
          width: 36px !important;
          min-width: 36px !important;
          height: 36px !important;
          min-height: 36px !important;
          border: 1px solid rgba(255,255,255,.92) !important;
          border-radius: 9999px !important;
          background: linear-gradient(145deg, rgba(245,246,248,.94), rgba(232,234,238,.84) 52%, rgba(215,220,228,.72)) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.98), inset 0 -1px 0 rgba(255,255,255,.54), 0 4px 14px rgba(28,39,58,.12) !important;
          -webkit-backdrop-filter: blur(22px) saturate(195%) brightness(1.04) !important;
          backdrop-filter: blur(22px) saturate(195%) brightness(1.04) !important;
          transition: filter 160ms ease, box-shadow 160ms ease, transform 160ms ease !important;
        }
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-composer-plus::before,
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-dictate::before {
          content: "";
          position: absolute;
          inset: 1px;
          z-index: 0;
          border-radius: inherit;
          pointer-events: none;
          background: linear-gradient(160deg, rgba(255,255,255,.62), rgba(255,255,255,.14) 45%, transparent 76%);
        }
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-composer-plus > img,
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-dictate > img {
          position: relative !important;
          z-index: 1 !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer .scessaai-chat-composer-plus,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer .scessaai-chat-dictate {
          border-color: rgba(255,255,255,.18) !important;
          background: linear-gradient(145deg, rgba(76,77,86,.88), rgba(43,44,52,.82) 54%, rgba(26,27,33,.86)) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.23), inset 0 -1px 0 rgba(255,255,255,.06), 0 5px 16px rgba(0,0,0,.30) !important;
          -webkit-backdrop-filter: blur(24px) saturate(185%) !important;
          backdrop-filter: blur(24px) saturate(185%) !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer .scessaai-chat-composer-plus::before,
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-composer .scessaai-chat-dictate::before {
          background: linear-gradient(160deg, rgba(255,255,255,.27), rgba(255,255,255,.08) 45%, transparent 76%);
        }
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-composer-plus:active,
        .scessaai-app-root .scessaai-chat-composer .scessaai-chat-dictate:active {
          transform: translateY(1px) scale(.97) !important;
        }
        @media (hover: hover) and (pointer: fine) {
          .scessaai-app-root .scessaai-chat-composer .scessaai-chat-composer-plus:hover,
          .scessaai-app-root .scessaai-chat-composer .scessaai-chat-dictate:hover {
            filter: brightness(1.035) saturate(1.08) !important;
          }
        }


        /* Consistent hand cursor on every interactive control across ChatScreen. */
        .scessaai-app-root button:not(:disabled),
        .scessaai-app-root a[href],
        .scessaai-app-root [role="button"]:not([aria-disabled="true"]),
        .scessaai-app-root [role="menuitem"]:not([aria-disabled="true"]),
        .scessaai-app-root [role="option"]:not([aria-disabled="true"]),
        .scessaai-app-root summary,
        .scessaai-app-root select,
        .scessaai-app-root label[for],
        .scessaai-app-root input[type="checkbox"],
        .scessaai-app-root input[type="radio"],
        .scessaai-app-root input[type="range"] {
          cursor: pointer !important;
        }
        .scessaai-app-root button:disabled,
        .scessaai-app-root [aria-disabled="true"] {
          cursor: not-allowed !important;
        }

        /* The conversation title is always a visible pill on desktop and mobile. */
        .scessaai-app-root .scessaai-chat-title-pill {
          display: inline-flex !important;
          align-items: center !important;
          height: 40px !important;
          min-height: 40px !important;
          max-width: min(42vw, 420px) !important;
          padding: 0 14px !important;
          border: 1px solid rgba(0,0,0,.105) !important;
          border-radius: 9999px !important;
          background: rgba(128,128,128,.085) !important;
          color: inherit !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.48) !important;
          white-space: nowrap !important;
          overflow: hidden !important;
          text-overflow: ellipsis !important;
        }
        .scessaai-app-root[data-scessaai-appearance="dark"] .scessaai-chat-title-pill {
          border-color: rgba(255,255,255,.13) !important;
          background: rgba(255,255,255,.075) !important;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.08) !important;
        }
        .scessaai-app-root .scessaai-chat-title-input {
          height: 40px !important;
          min-height: 40px !important;
          border-radius: 9999px !important;
          transition: width 200ms cubic-bezier(.2,.75,.25,1), border-color 160ms ease, box-shadow 160ms ease !important;
        }
      `}</style>
      {settingsNavigationPending ? (
        <div
          className="fixed inset-0 z-[2500] flex h-dvh min-h-dvh w-full items-center justify-center"
          style={{ backgroundColor: appearance === "dark" ? "#09090b" : "#ffffff" }}
          role="status"
          aria-label="Opening Settings"
        >
          <ScessaLogoLoader theme={appearance} label="Opening Settings" size={72} />
        </div>
      ) : null}
</main>
  );
}