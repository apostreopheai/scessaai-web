"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  KeyboardEvent,
  WheelEvent,
} from "react";
import type { User } from "firebase/auth";
import {
  GithubAuthProvider,
  GoogleAuthProvider,
  TwitterAuthProvider,
  getIdToken,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";

import { auth, ensureAuthPersistence } from "@/lib/firebase";
import LoginSheet from "@/components/login-sheet";
import SettingsSheet from "@/components/settings-sheet";
import NotificationHost from "@/components/notification-host";
import PluginsInterface from "@/components/plugins-interface";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

const ALLOWED_PROVIDERS = new Set([
  "anthropic",
  "openai",
  "google",
  "perplexity",
  "qwen",
  "x-ai",
  "nvidia",
]);

const greetings = [
  "How can I help you?",
  "What can you help me with?",
  "What are you working on?",
  "What would you like to explore?",
  "What can we create today?",
  "What would you like to know?",
  "How can ThinkClerk help?",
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
  { label: "Photos", icon: "/icons/photos.svg" },
  { label: "Files", icon: "/icons/files.svg" },
  { label: "Create Image", icon: "/icons/create-image.svg" },
  { label: "Sketch", icon: "/icons/sketch.svg" },
  { label: "Visualise", icon: "/icons/visualise.svg" },
  { label: "Web Search", icon: "/icons/web-search.svg" },
];

const sidebarNavigationItems = [
  { label: "New chat", icon: "/icons/new-chat.svg", action: "new-chat" },
  { label: "Images", icon: "/icons/photos.svg", action: "images" },
  { label: "Plugins", icon: "/icons/plugins.svg", action: "plugins" },
  { label: "Projects", icon: "/icons/projects.svg", action: "projects" },
  { label: "Library", icon: "/icons/library.svg", action: "library" },
] as const;

type PowerLevel = 0 | 1 | 2 | 3;

const powerLabels: Record<PowerLevel, string> = {
  0: "Low",
  1: "Normal",
  2: "High",
  3: "Extreme",
};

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
    provider: "ThinkClerk",
    type: "mode",
    mode: "vision-pro",
  },
  {
    id: "mode:vision-pro-x",
    name: "Vision Pro X",
    provider: "ThinkClerk",
    type: "mode",
    mode: "vision-pro-x",
  },
  {
    id: "mode:vision-pro-x1",
    name: "Vision Pro X1",
    provider: "ThinkClerk",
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
    openai: "OpenAI / ChatGPT",
    google: "Google Gemini",
    perplexity: "Perplexity",
    qwen: "Qwen",
    "x-ai": "Grok",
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

function IconButton({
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
      onClick={onClick}
      className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e7e7e7] bg-white shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all duration-200 hover:bg-[#fafafa] hover:shadow-[0_4px_12px_rgba(0,0,0,0.08)] active:scale-[0.96]"
    >
      <Image
        src={src}
        alt=""
        width={22}
        height={22}
        className="h-[22px] w-[22px] object-contain"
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
      onClick={onClick}
      className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-transparent transition-colors duration-200 hover:bg-black/[0.045] active:scale-95"
    >
      <Image
        src={src}
        alt=""
        width={22}
        height={22}
        className="h-[22px] w-[22px] object-contain"
      />
    </button>
  );
}

function FeatureSwitch({
  enabled,
  onChange,
  label,
}: {
  enabled: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={`${label} ${enabled ? "on" : "off"}`}
      onClick={() => onChange(!enabled)}
      className={[
        "flex h-7 w-12 shrink-0 items-center rounded-full px-1",
        "transition-colors duration-200",
        enabled ? "bg-black" : "bg-neutral-200",
      ].join(" ")}
    >
      <span
        className={[
          "h-5 w-5 rounded-full bg-white shadow-sm",
          "transition-transform duration-200",
          enabled ? "translate-x-5" : "translate-x-0",
        ].join(" ")}
      />
    </button>
  );
}

function ComposerWaveformIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-[22px] w-[22px]"
    >
      <rect x="2.4" y="9.25" width="2.7" height="5.5" rx="1.35" />
      <rect x="6.6" y="6" width="2.7" height="12" rx="1.35" />
      <rect x="10.7" y="1.5" width="2.7" height="21" rx="1.35" />
      <rect x="14.8" y="4" width="2.7" height="16" rx="1.35" />
      <rect x="18.9" y="7.5" width="2.7" height="9" rx="1.35" />
    </svg>
  );
}

function ComposerSendIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[22px] w-[22px]"
    >
      <line x1="12" y1="20" x2="12" y2="4" />
      <polyline points="5,11 12,4 19,11" />
    </svg>
  );
}

function ComposerPauseIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-[22px] w-[22px]"
    >
      <rect x="5.5" y="5.5" width="13" height="13" rx="3" />
    </svg>
  );
}

function ComposerActionButton({
  state,
  onClick,
}: {
  state: "waveform" | "send" | "pause";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={
        state === "waveform"
          ? "Live voice"
          : state === "send"
            ? "Send message"
            : "Pause generation"
      }
      onClick={onClick}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black text-white transition-all duration-200 hover:brightness-90 active:scale-95"
    >
      {state === "waveform" && <ComposerWaveformIcon />}
      {state === "send" && <ComposerSendIcon />}
      {state === "pause" && <ComposerPauseIcon />}
    </button>
  );
}

export default function ChatPage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<"chat" | "plugins">("chat");

  // Keep the existing ChatScreen shell and switch only the content view + URL.
  useEffect(() => {
    const syncViewFromUrl = () => {
      const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
      setActiveView(pathname === "/plugins" ? "plugins" : "chat");
    };

    syncViewFromUrl();
    window.addEventListener("popstate", syncViewFromUrl);
    return () => window.removeEventListener("popstate", syncViewFromUrl);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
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

  const [studyMode, setStudyMode] = useState(false);
  const [deepResearch, setDeepResearch] = useState(false);
  const [input, setInput] = useState("");

  const [composerTextHeight, setComposerTextHeight] = useState(40);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [recentChats, setRecentChats] = useState<RecentChat[]>([]);
  const [greeting, setGreeting] = useState(greetings[0]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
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
  const profileImageInputRef = useRef<HTMLInputElement | null>(null);
  const generationAbortRef = useRef<AbortController | null>(null);

  const navigateToView = (view: "chat" | "plugins") => {
    const targetPath = view === "plugins" ? "/plugins" : "/chat";
    setActiveView(view);

    if (window.location.pathname !== targetPath) {
      // Native History API keeps this a single-page view switch, without replacing the workspace.
      window.history.pushState({ thinkClerkView: view }, "", targetPath);
    }
  };

  const switchAccountCloseTimerRef =
    useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const filteredProductModes = productModes.filter((model) =>
    [model.name, model.id, model.mode ?? ""].some((value) =>
      value.toLowerCase().includes(normalizedModelSearch),
    ),
  );

  const filteredRemoteModels = remoteModelOptions.filter((model) => {
    if (!normalizedModelSearch) return true;

    const providerName = formatProviderName(model.provider);

    return [
      model.name,
      model.provider,
      providerName,
      model.id,
    ].some((value) =>
      value.toLowerCase().includes(normalizedModelSearch),
    );
  });

  // --------------------------------------------------
  // Firebase authentication
  // --------------------------------------------------

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    void ensureAuthPersistence()
      .then(() => {
        if (cancelled) return;

        unsubscribe = onAuthStateChanged(auth, (currentUser) => {
          setUser(currentUser);
          setAuthReady(true);

          if (currentUser) {
            setLoginOpen(false);
            setLogoutLoading(false);
            setAddAccountLoading(false);
          } else {
            setProfileSheetOpen(false);
            setSwitchAccountsOpen(false);
            setLogoutLoading(false);
            setAddAccountLoading(false);
          }
        });
      })
      .catch((error) => {
        console.error("Firebase auth initialization failed:", error);
        setAuthReady(true);
      });

    return () => {
      cancelled = true;
      unsubscribe?.();

      if (switchAccountCloseTimerRef.current) {
        clearTimeout(switchAccountCloseTimerRef.current);
      }
    };
  }, []);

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
      const raw = localStorage.getItem("clerk-added-accounts");

      if (!raw) return;

      const parsed: unknown = JSON.parse(raw);

      if (Array.isArray(parsed)) {
        setStoredAccounts(parsed as StoredAccount[]);
      }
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
        localStorage.getItem(`clerk-app-profile-image:${user.uid}`),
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
      displayName: user.displayName ?? "ThinkClerk user",
      email: user.email ?? "",
      photoURL: user.photoURL ?? provider?.photoURL ?? null,
    };

    setStoredAccounts((previous) => {
      const next = [
        account,
        ...previous.filter((item) => item.uid !== account.uid),
      ];

      try {
        localStorage.setItem("clerk-added-accounts", JSON.stringify(next));
      } catch {
        // Keep the current account available during this session.
      }

      return next;
    });
  }, [user]);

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
    setIsGenerating(false);
    setVoiceActive(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
    setProfileSheetOpen(false);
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
    setIsGenerating(false);
    setMessageMenuOpen(false);
    setIsConversationAtBottom(true);
  };

  const handleSendMessage = async () => {
    const text = input.trim();

    if (!text || isGenerating) return;

    if (!user) {
      setLoginOpen(true);
      return;
    }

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
      setRecentChats((previous) => [
        {
          id: userMessage.id,
          title: text.length > 42 ? `${text.slice(0, 42)}...` : text,
          group: "Today",
        },
        ...previous,
      ]);
    }

    setMessages((previous) => [...previous, userMessage]);
    setInput("");
    setIsGenerating(true);
    setVoiceActive(false);
    setIsConversationAtBottom(true);

    requestAnimationFrame(() => scrollConversationToBottom());

    try {
      const token = await getIdToken(user);

      const chatHistory = [...previousMessages, userMessage]
        .slice(-20)
        .map((message) => ({
          role: message.role,
          content: message.text,
        }));

      const requestBody =
        selectedOption.type === "mode"
          ? {
              mode: selectedOption.mode,
              messages: chatHistory,
              powerLevel,
              studyMode,
              deepResearch,
            }
          : {
              model: selectedOption.id,
              messages: chatHistory,
              powerLevel,
              studyMode,
              deepResearch,
            };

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
          : "Unable to connect to ThinkClerk.";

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
      setLoginOpen(true);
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
          `clerk-app-profile-image:${user.uid}`,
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
      localStorage.removeItem(`clerk-app-profile-image:${user.uid}`);
    } catch {
      // Continue using the account photo in this session.
    }

    setAppProfileImage(null);
  };

  // --------------------------------------------------
  // Account switching
  // --------------------------------------------------

  const getProvider = (providerId: string) => {
    if (providerId === "google.com") {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      return provider;
    }

    if (providerId === "github.com") {
      return new GithubAuthProvider();
    }

    if (providerId === "twitter.com") {
      return new TwitterAuthProvider();
    }

    return null;
  };

  const handleSwitchAccount = async (account: StoredAccount) => {
    if (accountSwitching || logoutLoading || addAccountLoading) return;

    if (account.uid === user?.uid) {
      setSwitchAccountsOpen(false);
      return;
    }

    const provider = getProvider(account.providerId);

    if (!provider) {
      setSwitchAccountsOpen(false);
      setProfileSheetOpen(false);
      setLoginOpen(true);
      return;
    }

    try {
      setAccountSwitching(true);
      setSwitchAccountsOpen(false);

      const result = await signInWithPopup(auth, provider);

      if (result.user.uid !== account.uid) {
        console.warn(
          "The selected sign-in provider returned a different account.",
        );
      }
    } catch (error) {
      console.error("Switch account failed:", error);
    } finally {
      setAccountSwitching(false);
    }
  };

  const handleAddAccount = async () => {
    if (addAccountLoading || logoutLoading) return;

    setAddAccountLoading(true);
    setSwitchAccountsOpen(false);

    await new Promise<void>((resolve) => setTimeout(resolve, 600));

    setProfileSheetOpen(false);
    setLoginOpen(true);
    setAddAccountLoading(false);
  };

  const handleLogout = async () => {
    if (!user || logoutLoading || addAccountLoading) return;

    setLogoutLoading(true);
    setSwitchAccountsOpen(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);

    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 700));
      await signOut(auth);
    } catch (error) {
      console.error("Logout failed:", error);
      setLogoutLoading(false);
    }
  };

  const openSettings = () => {
    setSettingsOpen(true);
    setSidebarOpen(false);
    setProfileSheetOpen(false);
    setSwitchAccountsOpen(false);
    setMessageMenuOpen(false);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
  };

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

  const actionState: "waveform" | "send" | "pause" =
    isGenerating
      ? "pause"
      : input.trim()
        ? "send"
        : "waveform";

  return (
    <main className="h-screen w-full overflow-hidden bg-[#f7f7f7] font-sans font-normal text-black antialiased [&_button]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_input[type=range]]:cursor-pointer">
      <NotificationHost />

      <div className="flex h-full w-full overflow-hidden">
        {/* SIDEBAR — docked layout with smooth width animation */}

        <aside
          className={[
            "relative z-30 flex h-full shrink-0 flex-col overflow-hidden",
            "[border-right:1px_solid_rgba(128,128,128,0.42)]",
            "transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
            sidebarOpen
              ? "w-[318px] bg-white"
              : "w-[72px] bg-transparent",
          ].join(" ")}
        >
          {/* COLLAPSED RAIL — app logo changes to the sidebar icon on hover */}
          <div
            className={[
              "absolute inset-y-0 left-0 flex w-[72px] flex-col items-center py-4",
              "transition-opacity duration-200",
              sidebarOpen
                ? "pointer-events-none opacity-0"
                : "opacity-100",
            ].join(" ")}
            aria-hidden={sidebarOpen}
          >
            <button
              type="button"
              aria-label="Open sidebar"
              onClick={() => {
                setProfileSheetOpen(false);
                setSidebarOpen(true);
              }}
              className="group relative flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-xl bg-transparent transition-colors duration-200 hover:bg-black/[0.045] active:scale-95"
            >
              <Image
                src="/clerk-logo.svg"
                alt="ThinkClerk"
                width={42}
                height={42}
                className="absolute h-[42px] w-[42px] object-contain transition-all duration-200 ease-out group-hover:scale-90 group-hover:opacity-0"
              />
              <Image
                src="/icons/sidebar.svg"
                alt=""
                width={22}
                height={22}
                className="absolute h-[22px] w-[22px] scale-90 object-contain opacity-0 brightness-0 transition-all duration-200 ease-out group-hover:scale-100 group-hover:opacity-100"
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

            <div className="mt-auto">
              <SidebarIconButton
                src="/icons/settings.svg"
                alt="Settings"
                onClick={openSettings}
              />
            </div>
          </div>

          {/* EXPANDED SIDEBAR CONTENT — no app logo in the expanded header */}
          <div
            className={[
              "absolute inset-y-0 left-0 flex w-[318px] min-w-[318px] flex-col",
              "transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
              sidebarOpen
                ? "translate-x-0 opacity-100 delay-75"
                : "pointer-events-none -translate-x-7 opacity-0",
            ].join(" ")}
            aria-hidden={!sidebarOpen}
          >
            <div className="flex shrink-0 items-center justify-between px-5 pb-3 pt-5">
              <span className="text-[19px] font-medium">ThinkClerk</span>

              <div className="flex items-center gap-1">
                <IconButton src="/icons/search.svg" alt="Search" />

                <button
                  type="button"
                  aria-label="Close sidebar"
                  onClick={() => setSidebarOpen(false)}
                  className="group flex h-9 w-9 items-center justify-center rounded-full border border-[#e7e7e7] bg-white shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:bg-neutral-50 active:scale-95"
                >
                  <Image
                    src="/icons/sidebar.svg"
                    alt=""
                    width={22}
                    height={22}
                    className="h-[22px] w-[22px] object-contain brightness-0 transition-transform duration-200 group-hover:scale-90"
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
                      } else if (item.action === "plugins") {
                        navigateToView("plugins");
                        setMessageMenuOpen(false);
                        setPlusMenuOpen(false);
                        setModelMenuOpen(false);
                        setProfileSheetOpen(false);
                        setSwitchAccountsOpen(false);
                      }
                    }}
                    className={[
                      "group flex h-[46px] w-full shrink-0 items-center gap-3 rounded-full px-3 text-[14px] transition-all active:scale-[0.99]",
                      item.action === "plugins" && activeView === "plugins"
                        ? "bg-black/[0.06] font-medium"
                        : "hover:bg-black/[0.04]",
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
                    className="flex min-h-[40px] w-full items-center rounded-full px-3 text-left text-[13px] transition-all hover:bg-black/[0.04]"
                  >
                    <span className="truncate">{chat.title}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="shrink-0 px-4 pb-4 pt-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  className="h-10 flex-1 rounded-full border border-[#e7e7e7] bg-white text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:bg-neutral-50 active:scale-[0.98]"
                >
                  Help
                </button>

                <IconButton
                  src="/icons/settings.svg"
                  alt="Settings"
                  onClick={openSettings}
                />
              </div>

              <div className="mt-3 text-center text-[11px] text-neutral-400">
                Terms &amp; Conditions&nbsp;&nbsp;|&nbsp;&nbsp;Privacy Policy
              </div>

              <div className="mt-2 text-center text-[11px] text-neutral-400">
                Powered by OdouleAI
              </div>
            </div>
          </div>

        </aside>

        {/* MAIN */}

        <section className="h-full min-h-0 min-w-0 flex-1 overflow-hidden">
          {activeView === "plugins" ? (
            <PluginsInterface onBack={() => navigateToView("chat")} />
          ) : (
            <div className="flex h-full min-h-0 flex-col overflow-hidden">
              {/* HEADER */}

            <header className="relative z-20 flex h-[82px] shrink-0 items-center justify-end px-7">
              <div className="flex items-center gap-3">
                <div ref={messageMenuRef} className="relative">
                  <IconButton
                    src="/icons/message.svg"
                    alt="Message actions"
                    onClick={() => {
                      setMessageMenuOpen((value) => !value);
                      setPlusMenuOpen(false);
                      setModelMenuOpen(false);
                      setProfileSheetOpen(false);
                    }}
                  />

                  {messageMenuOpen && (
                    <div className="absolute right-0 top-[52px] z-[70] w-[220px] rounded-[22px] border border-[#e7e7e7] bg-white p-2 shadow-[0_8px_28px_rgba(0,0,0,0.08)]">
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
                            "group flex h-10 w-full items-center gap-3 rounded-full px-3 text-[13px] transition-colors hover:bg-black/[0.04]",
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
                  className="h-10 rounded-full border border-[#e7e7e7] bg-white px-5 text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:bg-neutral-50 active:scale-[0.98]"
                >
                  Upgrade
                </button>

                {!authReady ? (
                  <div className="h-10 w-[76px] rounded-full border border-[#e7e7e7] bg-white shadow-[0_2px_5px_rgba(0,0,0,0.045)]" />
                ) : user ? (
                  <button
                    type="button"
                    aria-label="Open profile"
                    onClick={() => {
                      setMessageMenuOpen(false);
                      setPlusMenuOpen(false);
                      setModelMenuOpen(false);
                      setProfileSheetOpen(true);
                    }}
                    className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-[#e7e7e7] bg-white shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:shadow-[0_4px_12px_rgba(0,0,0,0.08)]"
                  >
                    {displayedProfileImage ? (
                      <img
                        key={displayedProfileImage}
                        src={displayedProfileImage}
                        alt="Profile"
                        referrerPolicy="no-referrer"
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-black text-[15px] text-white">
                        {profileFallback.toUpperCase()}
                      </span>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMessageMenuOpen(false);
                      setPlusMenuOpen(false);
                      setModelMenuOpen(false);
                      setLoginOpen(true);
                    }}
                    className="h-10 rounded-full border border-[#e7e7e7] bg-white px-5 text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:bg-neutral-50 hover:shadow-[0_4px_12px_rgba(0,0,0,0.08)] active:scale-[0.98]"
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
                className="absolute inset-0 overflow-y-auto overscroll-contain px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {messages.length === 0 ? (
                  <div className="flex min-h-full items-center justify-center pb-[145px]">
                    <h1 className="select-none text-center text-[clamp(28px,4vw,42px)] font-normal leading-[1.2] tracking-[-0.035em]">
                      {greeting}
                    </h1>
                  </div>
                ) : (
                  <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col justify-end gap-3 pb-[158px] pt-8">
                    {messages.map((message) => {
                      if (message.role === "user") {
                        return (
                          <div
                            key={message.id}
                            className="flex w-full justify-end"
                          >
                            <div className="w-fit max-w-[min(82%,620px)] whitespace-pre-wrap break-words rounded-[24px] border border-[#e7e7e7] bg-white px-4 py-3 text-[15px] leading-6 text-black shadow-[0_2px_5px_rgba(0,0,0,0.045)]">
                              {message.text}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={message.id}
                          className="flex w-full justify-start"
                        >
                          <div className="w-fit max-w-[min(84%,680px)] whitespace-pre-wrap break-words rounded-[24px] border border-[#e7e7e7] bg-white px-4 py-3 text-[15px] leading-6 text-black shadow-[0_2px_5px_rgba(0,0,0,0.045)]">
                            {message.text}
                          </div>
                        </div>
                      );
                    })}

                    {isGenerating && (
                      <div className="flex w-full justify-start">
                        <div
                          aria-label="ThinkClerk is responding"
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

              {/* ASKING BAR — original two-to-five-line behavior preserved */}

              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-5 pb-5">
                <div className="pointer-events-auto w-full max-w-[820px] rounded-[28px] border border-[#e7e7e7] bg-white shadow-[0_5px_22px_rgba(0,0,0,0.065)]">
                  <div
                    className="flex flex-col transition-[min-height] duration-200 ease-out"
                    style={{
                      minHeight: `${128 + Math.max(0, composerTextHeight - 40)}px`,
                    }}
                    onPointerDown={(event) => {
                      const target = event.target as HTMLElement;

                      if (target.closest("button")) return;

                      textareaRef.current?.focus();
                    }}
                  >
                    <div className="min-h-0 flex-1 px-5 pt-4">
                      <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={handleInputChange}
                        onKeyDown={handleTextareaKeyDown}
                        rows={2}
                        placeholder="Message ThinkClerk..."
                        aria-label="Message ThinkClerk"
                        onWheel={(event) => event.stopPropagation()}
                        className="block h-[40px] max-h-[100px] min-h-[40px] w-full resize-none overflow-y-hidden overscroll-contain bg-transparent text-[15px] leading-5 outline-none placeholder:text-neutral-400 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                      />
                    </div>

                    <div className="flex shrink-0 items-center justify-between px-4 pb-4">
                      {/* PLUS */}

                      <div ref={plusMenuRef} className="relative">
                        <button
                          type="button"
                          aria-label="Add"
                          onClick={() => {
                            setPlusMenuOpen((value) => !value);
                            setMessageMenuOpen(false);
                            setModelMenuOpen(false);
                            setProfileSheetOpen(false);
                          }}
                          className="group flex h-9 w-9 items-center justify-center rounded-full border border-[#e7e7e7] bg-white shadow-[0_2px_5px_rgba(0,0,0,0.04)] transition-all hover:bg-neutral-50 active:scale-95"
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
                          <div className="absolute bottom-[48px] left-0 z-[100] max-h-[calc(100vh-120px)] w-[280px] overflow-y-auto overscroll-contain rounded-[22px] border border-[#e7e7e7] bg-white p-2 shadow-[0_10px_35px_rgba(0,0,0,0.09)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                            {plusMenuItems.map((item) => (
                              <button
                                key={item.label}
                                type="button"
                                className="group flex h-10 w-full items-center gap-3 rounded-full px-3 text-[13px] transition-colors hover:bg-black/[0.04]"
                                onClick={() => {
                                  if (!user) {
                                    setLoginOpen(true);
                                    return;
                                  }

                                  setPlusMenuOpen(false);
                                }}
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

                            <div className="my-2 border-t border-black/[0.06]" />

                            <div className="flex items-center justify-between rounded-2xl px-3 py-2.5">
                              <div className="flex items-center gap-3">
                                <Image
                                  src="/icons/study-mode.svg"
                                  alt=""
                                  width={22}
                                  height={22}
                                  className="h-[22px] w-[22px]"
                                />
                                <span className="text-[13px]">Study Mode</span>
                              </div>

                              <FeatureSwitch
                                label="Study Mode"
                                enabled={studyMode}
                                onChange={(value) => {
                                  if (!user && value) {
                                    setLoginOpen(true);
                                    return;
                                  }

                                  setStudyMode(value);
                                }}
                              />
                            </div>

                            <div className="flex items-center justify-between rounded-2xl px-3 py-2.5">
                              <div className="flex items-center gap-3">
                                <Image
                                  src="/icons/deep-research.svg"
                                  alt=""
                                  width={22}
                                  height={22}
                                  className="h-[22px] w-[22px]"
                                />
                                <span className="text-[13px]">
                                  Deep Research
                                </span>
                              </div>

                              <FeatureSwitch
                                label="Deep Research"
                                enabled={deepResearch}
                                onChange={(value) => {
                                  if (!user && value) {
                                    setLoginOpen(true);
                                    return;
                                  }

                                  setDeepResearch(value);
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* MODEL SELECTOR, MIC AND SEND */}

                      <div className="flex min-w-0 items-center gap-2">
                        <div ref={modelMenuRef} className="relative min-w-0">
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-expanded={modelMenuOpen}
                            onClick={() => {
                              setModelMenuOpen((value) => !value);
                              setPlusMenuOpen(false);
                              setMessageMenuOpen(false);
                              setProfileSheetOpen(false);
                            }}
                            className="flex h-10 max-w-[190px] items-center gap-3 rounded-full border border-[#e7e7e7] bg-white px-4 text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all hover:bg-[#fafafa] hover:shadow-[0_4px_12px_rgba(0,0,0,0.07)] active:scale-[0.98]"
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
                              className="absolute bottom-[48px] right-0 z-[100] flex max-h-[min(72vh,650px)] w-[min(360px,calc(100vw-32px))] flex-col overflow-hidden rounded-[24px] border border-[#e7e7e7] bg-white p-2 shadow-[0_12px_40px_rgba(0,0,0,0.10)]"
                            >
                              <div className="shrink-0 px-2 pb-2 pt-2">
                                <div className="text-[14px] font-medium">
                                  Choose a model
                                </div>

                                <div className="mt-1 text-[12px] leading-5 text-neutral-500">
                                  ThinkClerk modes and selected AI providers
                                </div>

                                <input
                                  type="search"
                                  value={modelSearch}
                                  onChange={(event) =>
                                    setModelSearch(event.target.value)
                                  }
                                  placeholder="Search models or providers..."
                                  aria-label="Search AI models"
                                  className="mt-3 h-10 w-full rounded-full border border-[#e7e7e7] bg-white px-4 text-[13px] outline-none shadow-[0_1px_3px_rgba(0,0,0,0.025)] placeholder:text-neutral-400 focus:border-black/30"
                                />
                              </div>

                              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
                                <div className="px-3 pb-1 pt-2 text-[12px] font-medium text-neutral-500">
                                  ThinkClerk modes
                                </div>

                                {filteredProductModes.map((model) => (
                                  <button
                                    key={model.id}
                                    type="button"
                                    onClick={() => {
                                      setSelectedModelId(model.id);
                                      setModelMenuOpen(false);
                                      setModelSearch("");
                                    }}
                                    className="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-full px-3 py-2 text-left transition-colors hover:bg-black/[0.04]"
                                  >
                                    <span className="min-w-0">
                                      <span className="block truncate text-[13px]">
                                        {model.name}
                                      </span>
                                      <span className="mt-0.5 block text-[11px] text-neutral-500">
                                        ThinkClerk product mode
                                      </span>
                                    </span>

                                    {selectedModelId === model.id && (
                                      <svg
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        className="h-4 w-4 shrink-0"
                                      >
                                        <polyline points="5,12 10,17 19,7" />
                                      </svg>
                                    )}
                                  </button>
                                ))}

                                <div className="my-2 border-t border-black/[0.06]" />

                                <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-1">
                                  <span className="text-[12px] font-medium text-neutral-500">
                                    AI models
                                  </span>

                                  {!modelCatalogueLoading && (
                                    <span className="text-[11px] text-neutral-400">
                                      {filteredRemoteModels.length}
                                    </span>
                                  )}
                                </div>

                                {modelCatalogueLoading && (
                                  <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-neutral-500">
                                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-black/20 border-t-black" />
                                    Loading models...
                                  </div>
                                )}

                                {!modelCatalogueLoading &&
                                  modelCatalogueError && (
                                    <div className="px-3 py-3">
                                      <div className="text-[12px] leading-5 text-red-600">
                                        {modelCatalogueError}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => void retryModelCatalogue()}
                                        className="mt-2 h-9 rounded-full border border-[#e7e7e7] bg-white px-4 text-[12px] shadow-sm transition-colors hover:bg-neutral-50"
                                      >
                                        Retry
                                      </button>
                                    </div>
                                  )}

                                {!modelCatalogueLoading &&
                                  !modelCatalogueError &&
                                  filteredRemoteModels.map((model) => (
                                    <button
                                      key={model.id}
                                      type="button"
                                      title={model.id}
                                      onClick={() => {
                                        setSelectedModelId(model.id);
                                        setModelMenuOpen(false);
                                        setModelSearch("");
                                      }}
                                      className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-full px-3 py-2 text-left transition-colors hover:bg-black/[0.04]"
                                    >
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[13px]">
                                          {model.name}
                                        </span>
                                        <span className="mt-0.5 block truncate text-[11px] text-neutral-500">
                                          {formatProviderName(model.provider)}
                                        </span>
                                      </span>

                                      {selectedModelId === model.id && (
                                        <svg
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          className="h-4 w-4 shrink-0"
                                        >
                                          <polyline points="5,12 10,17 19,7" />
                                        </svg>
                                      )}
                                    </button>
                                  ))}

                                {!modelCatalogueLoading &&
                                  !modelCatalogueError &&
                                  filteredRemoteModels.length === 0 && (
                                    <div className="px-3 py-4 text-[12px] leading-5 text-neutral-500">
                                      No matching models were found.
                                    </div>
                                  )}
                              </div>

                              <div className="mt-2 shrink-0 border-t border-black/[0.06] px-3 pb-2 pt-3">
                                <div className="flex justify-between text-[13px]">
                                  <span>Power</span>
                                  <span className="text-neutral-500">
                                    {powerLabels[powerLevel]}
                                  </span>
                                </div>

                                <input
                                  type="range"
                                  min="0"
                                  max="3"
                                  step="1"
                                  value={powerLevel}
                                  onChange={(event) =>
                                    setPowerLevel(
                                      Number(event.target.value) as PowerLevel,
                                    )
                                  }
                                  className="mt-3 w-full accent-black"
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          aria-label="Speech to text"
                          onClick={() => {
                            if (!user) {
                              setLoginOpen(true);
                              return;
                            }

                            setVoiceActive((value) => !value);
                          }}
                          className={[
                            "group flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#e7e7e7]",
                            "bg-white shadow-[0_2px_5px_rgba(0,0,0,0.04)] transition-all hover:bg-neutral-50 active:scale-95",
                            voiceActive ? "ring-2 ring-black/10" : "",
                          ].join(" ")}
                        >
                          <Image
                            src="/icons/mic.svg"
                            alt=""
                            width={22}
                            height={22}
                            className="h-[22px] w-[22px]"
                          />
                        </button>

                        <ComposerActionButton
                          state={actionState}
                          onClick={handleMultiaction}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            </div>
          )}
        </section>

        {/* SETTINGS SHEET */}

        <div className="[&_*]:font-sans">
          <SettingsSheet
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
          />
        </div>

        {/* PROFILE SHEET */}

        {profileSheetOpen && user && (
          <div
            className="fixed inset-0 z-[100] flex items-start justify-end bg-black/10 p-4 sm:p-6"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setProfileSheetOpen(false);
                setSwitchAccountsOpen(false);
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label="Profile"
              className="mt-[64px] w-full max-w-[360px] rounded-[26px] border border-[#e7e7e7] bg-white shadow-[0_24px_70px_rgba(0,0,0,0.13)]"
            >
              <div className="flex items-center justify-between px-5 pb-3 pt-5">
                <span className="text-[18px] font-medium">Profile</span>

                <button
                  type="button"
                  aria-label="Close profile"
                  onClick={() => {
                    setProfileSheetOpen(false);
                    setSwitchAccountsOpen(false);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e7e7e7] bg-white shadow-sm transition-colors hover:bg-neutral-50"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    className="h-5 w-5"
                  >
                    <line x1="6" y1="6" x2="18" y2="18" />
                    <line x1="18" y1="6" x2="6" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="px-5 pb-5">
                <div className="flex flex-col items-center pt-3">
                  <div className="relative">
                    <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-[#e7e7e7] bg-black">
                      {displayedProfileImage ? (
                        <img
                          key={displayedProfileImage}
                          src={displayedProfileImage}
                          alt="Profile"
                          referrerPolicy="no-referrer"
                          onError={(event) => {
                            event.currentTarget.style.display = "none";
                          }}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="text-[30px] text-white">
                          {profileFallback.toUpperCase()}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-label="Change profile photo"
                      onClick={() => profileImageInputRef.current?.click()}
                      className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border border-[#e7e7e7] bg-white shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-[17px] w-[17px]"
                      >
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
                      </svg>
                    </button>
                  </div>

                  <input
                    ref={profileImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleProfileImageChange}
                    className="hidden"
                  />

                  <div className="mt-4 text-center">
                    <div className="text-[17px] font-medium">
                      {user.displayName || "ThinkClerk user"}
                    </div>

                    <div className="mt-1 break-all text-[13px] text-neutral-500">
                      {user.email || ""}
                    </div>
                  </div>
                </div>

                <div className="mt-6 rounded-[20px] border border-[#e7e7e7] bg-white px-4 py-3.5 shadow-[0_2px_5px_rgba(0,0,0,0.025)]">
                  <div className="text-[13px] text-neutral-500">
                    Profile photo
                  </div>
                  <div className="mt-1 text-[13px] leading-5 text-neutral-700">
                    This photo is used only inside ThinkClerk.
                  </div>
                </div>

                {appProfileImage && (
                  <button
                    type="button"
                    onClick={handleRemoveAppProfileImage}
                    className="mt-3 flex h-11 w-full items-center justify-center rounded-full border border-[#e7e7e7] bg-white text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.04)] transition-all hover:bg-neutral-50 active:scale-[0.99]"
                  >
                    Use account photo again
                  </button>
                )}

                <div className="mt-5 border-t border-black/[0.06] pt-3">
                  <div
                    className="relative"
                    onMouseEnter={openSwitchAccounts}
                    onMouseLeave={scheduleCloseSwitchAccounts}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (switchAccountsOpen) {
                          setSwitchAccountsOpen(false);
                        } else {
                          openSwitchAccounts();
                        }
                      }}
                      onFocus={openSwitchAccounts}
                      className="group flex h-11 w-full items-center justify-between rounded-full px-3 text-[13px] transition-colors hover:bg-black/[0.04]"
                    >
                      <span className="flex items-center gap-3">
                        <Image
                          src="/icons/switch-account.svg"
                          alt=""
                          width={21}
                          height={21}
                          className="h-[21px] w-[21px]"
                        />
                        <span>Switch account</span>
                      </span>

                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        className="h-4 w-4"
                      >
                        <polyline points="9,6 15,12 9,18" />
                      </svg>
                    </button>

                    {switchAccountsOpen && (
                      <div
                        className="absolute right-full top-0 z-[120] mr-0 w-[290px] rounded-[22px] border border-[#e7e7e7] bg-white p-2 shadow-[0_12px_40px_rgba(0,0,0,0.10)]"
                        onMouseEnter={openSwitchAccounts}
                        onMouseLeave={scheduleCloseSwitchAccounts}
                      >
                        <div className="px-3 pb-2 pt-2 text-[12px] text-neutral-500">
                          Accounts
                        </div>

                        {storedAccounts.map((account) => {
                          const image =
                            account.uid === user.uid
                              ? appProfileImage ??
                                account.photoURL ??
                                accountPhotoURL
                              : account.photoURL;

                          const initial =
                            account.displayName?.trim()?.charAt(0) ||
                            account.email?.trim()?.charAt(0) ||
                            "U";

                          return (
                            <button
                              key={account.uid}
                              type="button"
                              disabled={
                                accountSwitching ||
                                logoutLoading ||
                                addAccountLoading
                              }
                              onClick={() => void handleSwitchAccount(account)}
                              className="group flex w-full items-center gap-3 rounded-full px-3 py-2.5 text-left transition-colors hover:bg-black/[0.04] disabled:opacity-60"
                            >
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#e7e7e7] bg-black">
                                {image ? (
                                  <img
                                    src={image}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <span className="text-[14px] text-white">
                                    {initial.toUpperCase()}
                                  </span>
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[13px]">
                                  {account.displayName || "ThinkClerk user"}
                                </div>
                                <div className="truncate text-[11px] text-neutral-500">
                                  {account.email}
                                </div>
                              </div>

                              {account.uid === user.uid && (
                                <svg
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  className="h-4 w-4"
                                >
                                  <polyline points="5,12 10,17 19,7" />
                                </svg>
                              )}
                            </button>
                          );
                        })}

                        {storedAccounts.length === 0 && (
                          <div className="px-3 py-3 text-[12px] text-neutral-500">
                            No added accounts yet.
                          </div>
                        )}

                        {accountSwitching && (
                          <div className="flex items-center gap-2 px-3 py-3 text-[12px] text-neutral-500">
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-black/20 border-t-black" />
                            Switching account...
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={addAccountLoading || logoutLoading}
                    onClick={() => void handleAddAccount()}
                    className="group mt-1 flex h-11 w-full items-center gap-3 rounded-full px-3 text-[13px] transition-colors hover:bg-black/[0.04] disabled:opacity-60"
                  >
                    {addAccountLoading ? (
                      <span
                        aria-hidden="true"
                        className="h-[21px] w-[21px] shrink-0 animate-spin rounded-full border-2 border-black/20 border-t-black"
                      />
                    ) : (
                      <Image
                        src="/icons/add-account.svg"
                        alt=""
                        width={21}
                        height={21}
                        className="h-[21px] w-[21px]"
                      />
                    )}

                    <span>
                      {addAccountLoading
                        ? "Opening sign in..."
                        : "Add account"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={logoutLoading || addAccountLoading}
                    onClick={() => void handleLogout()}
                    className="group mt-1 flex h-11 w-full items-center gap-3 rounded-full px-3 text-[13px] transition-colors hover:bg-black/[0.04] disabled:opacity-60"
                  >
                    {logoutLoading ? (
                      <span
                        aria-hidden="true"
                        className="h-[21px] w-[21px] shrink-0 animate-spin rounded-full border-2 border-black/20 border-t-black"
                      />
                    ) : (
                      <Image
                        src="/icons/log-out.svg"
                        alt=""
                        width={21}
                        height={21}
                        className="h-[21px] w-[21px]"
                      />
                    )}

                    <span>
                      {logoutLoading ? "Logging out..." : "Log out"}
                    </span>
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* LOGIN SHEET — sans-serif and pill-style buttons */}

        <div
          className={[
            "[&_*]:font-sans",
            "[&_button]:rounded-full",
            "[&_button]:transition-all",
            "[&_button]:duration-200",
            "[&_button:active]:scale-[0.98]",
          ].join(" ")}
        >
          <LoginSheet
            open={loginOpen}
            onClose={() => setLoginOpen(false)}
            onAuthenticated={() => setLoginOpen(false)}
          />
        </div>
      </div>
    </main>
  );
}