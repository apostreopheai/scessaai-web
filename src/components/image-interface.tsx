"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { MultiactionButton } from "@/components/multiaction-icons";
import {
  ChevronLeft, ChevronRight, Check, Image as ImageIcon, Search, X,
  ArrowUpRight, Upload, ShieldCheck, AlertCircle,
} from "lucide-react";

const SIDEBAR_SVG = <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2.2" /><path d="M9 4v16" /></svg>;

type AppTheme = "Dark" | "Light";
type ImageTab = "templates" | "my-images";
type ImageTemplate = {
  id: string;
  name: string;
  category: string;
  image: string;
  trending?: boolean;
};
type ImageRoute =
  | { kind: "directory" }
  | { kind: "category"; category: string }
  | { kind: "template"; templateId: string };

type TemplateReferenceAttachment = {
  templateId: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
};

type ImageGenerationRequestSummary = {
  prompt: string;
  modelName: string;
  templateName: string | null;
  templateCategory: string | null;
  referenceImageName: string | null;
};

type ComposerImageModel = {
  id: string;
  name: string;
  provider: "ChatGPT" | "Gemini";
  description: string;
};

const COMPOSER_IMAGE_MODELS: ComposerImageModel[] = [
  {
    id: "gpt-image-2.6-sunburst",
    name: "GPT Image 2.6 Sunburst",
    provider: "ChatGPT",
    description: "High-precision image generation and editing",
  },
  {
    id: "gpt-image-2.6-flare",
    name: "GPT Image 2.6 Flare",
    provider: "ChatGPT",
    description: "Fast image generation and editing",
  },
  {
    id: "chatgpt-image-latest",
    name: "ChatGPT Image Latest",
    provider: "ChatGPT",
    description: "Latest ChatGPT image-generation model alias",
  },
  {
    id: "gemini-nano-banana-3",
    name: "Nano Banana 3",
    provider: "Gemini",
    description: "Advanced image generation and editing",
  },
  {
    id: "gemini-nano-banana-2.1",
    name: "Nano Banana 2.1",
    provider: "Gemini",
    description: "High-fidelity image generation and editing",
  },
  {
    id: "gemini-3-pro-image",
    name: "Gemini 3 Pro Image",
    provider: "Gemini",
    description: "Reasoning-led composition and detailed text rendering",
  },
  {
    id: "gemini-3.1-flash-image",
    name: "Gemini 3.1 Flash Image",
    provider: "Gemini",
    description: "Fast image generation and conversational editing",
  },
  {
    id: "gemini-3.1-flash-lite-image",
    name: "Gemini 3.1 Flash-Lite Image",
    provider: "Gemini",
    description: "Lightweight image generation",
  },
  {
    id: "gemini-2.5-flash-image",
    name: "Gemini 2.5 Flash Image",
    provider: "Gemini",
    description: "Image generation and editing",
  },
];

// The Images composer intentionally exposes only these two attachment sources.
const COMPOSER_PLUS_ITEMS = [
  { label: "Photos", icon: "/icons/photos.svg", source: "photos" },
  { label: "Files", icon: "/icons/files.svg", source: "files" },
] as const;

const photo = (id: string) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=900&q=85`;

/*
 * Curated frontend catalogue. These are preview records only; user-specific
 * trending rankings, generated-image history and live catalogue data can be
 * supplied by the backend integration later.
 */
const CATALOGUE: Array<[string, string, string]> = [
  // Stickers
  ["Cute animal sticker pack", "Stickers", "1573860291463-7f5f4f5b7f2d"],
  ["Botanical sticker set", "Stickers", "1497250681960-ef046c08a56e"],
  ["Retro smiley stickers", "Stickers", "1513364776144-60967b0f800f"],
  ["Food doodle stickers", "Stickers", "1490645935967-10de6ba17061"],
  ["Travel icon stickers", "Stickers", "1470770841072-f978cf4d019e"],
  ["Playful character stickers", "Stickers", "1534528741775-53994a69daeb"],
  // Posters and print
  ["Bold typography poster", "Posters", "1541701494587-cb58502866ab"],
  ["Minimal event poster", "Posters", "1494438639946-1ebd1d20bf85"],
  ["Vintage music poster", "Posters", "1519608487953-e999c86e7455"],
  ["Festival announcement", "Posters", "1500530855697-b586d89ba3ee"],
  ["Modern art print", "Posters", "1549490349-8643362247b5"],
  ["Independence celebration", "Posters", "1470770841072-f978cf4d019e"],
  // Education and diagrams
  ["Photosynthesis diagram", "Education & diagrams", "1497250681960-ef046c08a56e"],
  ["Plant cell study chart", "Education & diagrams", "1501004318641-b39e6451bec6"],
  ["Solar system infographic", "Education & diagrams", "1462331940025-496dfbfc7564"],
  ["Human anatomy learning board", "Education & diagrams", "1576091160399-112ba8d25d1d"],
  ["Water cycle infographic", "Education & diagrams", "1470252649378-9c29740c9fa8"],
  ["Geometry classroom poster", "Education & diagrams", "1509860634-5f1b5e5f4f8b"],
  ["Science experiment worksheet", "Education & diagrams", "1532094349884-543bc11b234d"],
  // Maps and geography
  ["Map of ancient Rome", "Maps & geography", "1524666041070-9a8762a2aa0c"],
  ["World travel map", "Maps & geography", "1451187580459-43490279c0fa"],
  ["Mountain trail map", "Maps & geography", "1464822759023-fed622ff2c3b"],
  ["Fantasy kingdom map", "Maps & geography", "1500530855697-b586d89ba3ee"],
  ["City transit map concept", "Maps & geography", "1519501025264-65ba15a82390"],
  // History
  ["Civil War timeline", "History & timelines", "1506784983877-45594eca4cbe"],
  ["Ancient civilization timeline", "History & timelines", "1461360370896-922624d12aa1"],
  ["Historical event infographic", "History & timelines", "1455390582262-044cdead277a"],
  ["Royal dynasty family tree", "History & timelines", "1455390582262-044cdead277a"],
  ["Space exploration timeline", "History & timelines", "1446776811953-b23d57bd21aa"],
  // Characters and avatars
  ["Create a caricature", "Characters & avatars", "1534528741775-53994a69daeb"],
  ["Anime-inspired character", "Characters & avatars", "1529139574466-a303027c1d8"],
  ["Fantasy hero portrait", "Characters & avatars", "1508214751196-bcfd4ca60f91"],
  ["3D mascot concept", "Characters & avatars", "1531123897727-8f129e1688ce"],
  ["Profile avatar portrait", "Characters & avatars", "1500648767791-00dcc994a43e"],
  // Illustration
  ["Botanical illustration", "Illustration", "1490750967868-88aa4486c946"],
  ["Whimsical nature artwork", "Illustration", "1468327768560-75b778cbb551"],
  ["Watercolour landscape", "Illustration", "1470252649378-9c29740c9fa8"],
  ["Cute pet illustration", "Illustration", "1517849845537-4d257902454a"],
  ["Children's storybook scene", "Illustration", "1476231682828-37e571bc172f"],
  // Social
  ["Instagram carousel cover", "Social media", "1497366754035-f200968a6e72"],
  ["YouTube thumbnail concept", "Social media", "1492619375914-88005aa9e8fb"],
  ["Podcast cover artwork", "Social media", "1478737270239-2f02b77fc618"],
  ["Social media announcement", "Social media", "1516321318423-f06f85e504b3"],
  ["Quote post layout", "Social media", "1494438639946-1ebd1d20bf85"],
  // Branding
  ["Minimal logo direction", "Logos & branding", "1513364776144-60967b0f800f"],
  ["Coffee brand identity", "Logos & branding", "1495474472287-4d71bcdd2085"],
  ["Beauty brand moodboard", "Logos & branding", "1556228720-195a672e8a03"],
  ["Modern packaging identity", "Logos & branding", "1542291026-7eec264c27ff"],
  ["Creative brand board", "Logos & branding", "1513364776144-60967b0f800f"],
  // Wallpapers
  ["Dreamy mountain wallpaper", "Wallpapers", "1519681393784-d120267933ba"],
  ["Abstract gradient wallpaper", "Wallpapers", "1541701494587-cb58502866ab"],
  ["Night sky wallpaper", "Wallpapers", "1462331940025-496dfbfc7564"],
  ["Ocean blue wallpaper", "Wallpapers", "1518837695005-2083093ee35b"],
  ["Minimal botanical wallpaper", "Wallpapers", "1497250681960-ef046c08a56e"],
  // Photography
  ["Cinematic portrait", "Photography", "1534528741775-53994a69daeb"],
  ["Golden hour portrait", "Photography", "1500648767791-00dcc994a43e"],
  ["Street photography", "Photography", "1524230572899-a752b3835840"],
  ["Coastal landscape", "Photography", "1518837695005-2083093ee35b"],
  ["Food editorial", "Photography", "1490645935967-10de6ba17061"],
  // Product and ads
  ["Product studio campaign", "Product & advertising", "1542291026-7eec264c27ff"],
  ["Luxury watch advertisement", "Product & advertising", "1523275335684-37898b6baf30"],
  ["Skincare product launch", "Product & advertising", "1556228720-195a672e8a03"],
  ["Coffee campaign", "Product & advertising", "1495474472287-4d71bcdd2085"],
  ["Premium tech product", "Product & advertising", "1526170375885-4d8ecf77b99f"],
  // Fashion
  ["Editorial fashion lookbook", "Fashion", "1515886657613-9f3515b0c78f"],
  ["Streetwear campaign", "Fashion", "1529139574466-a303027c1d8"],
  ["Runway editorial", "Fashion", "1539109136881-3be0616acf4b"],
  ["Seasonal outfit board", "Fashion", "1490481651871-ab68de25d43d"],
  ["Minimal couture portrait", "Fashion", "1524504388940-b1c1722653e1"],
  // Travel
  ["Travel postcard", "Travel", "1470770841072-f978cf4d019e"],
  ["Island getaway", "Travel", "1500375592092-40eb2168fd21"],
  ["Desert road trip", "Travel", "1509316785289-025f5b846b35"],
  ["Alpine escape", "Travel", "1501785888041-af3ef285b470"],
  ["City break guide", "Travel", "1519501025264-65ba15a82390"],
  // Interior
  ["Cozy reading nook", "Interior design", "1600210492486-724fe5c67fb0"],
  ["Modern living room", "Interior design", "1505693416388-ac5ce068fe85"],
  ["Serene bedroom", "Interior design", "1616486338812-3dadae4b4ace"],
  ["Minimal workspace", "Interior design", "1497366754035-f200968a6e72"],
  ["Warm kitchen concept", "Interior design", "1600566753086-00f18fb6b3ea"],
  // Architecture
  ["Modern glass house", "Architecture", "1486406146926-c627a92ad1ab"],
  ["Urban architecture study", "Architecture", "1518005020951-eccb494ad742"],
  ["Architectural lines", "Architecture", "1511818966892-d7d671e672a2"],
  ["Contemporary facade", "Architecture", "1487958449943-2429e8be8625"],
  // Food
  ["Fresh pasta story", "Food & recipes", "1473093295043-cdd812d0e601"],
  ["Dessert editorial", "Food & recipes", "1488477181946-6428a0291777"],
  ["Healthy recipe card", "Food & recipes", "1490645935967-10de6ba17061"],
  ["Bakery menu design", "Food & recipes", "1509440159596-0249088772ff"],
  ["Gourmet plating", "Food & recipes", "1476224203421-9ac39bcb3327"],
  // Nature
  ["Spring florals", "Nature", "1490750967868-88aa4486c946"],
  ["Forest escape", "Nature", "1448375240586-882707db888b"],
  ["Botanical study", "Nature", "1497250681960-ef046c08a56e"],
  ["Wildlife editorial", "Nature", "1474511320723-9a56873867b5"],
  // Abstract and cinematic
  ["Fluid colour forms", "Abstract art", "1541701494587-cb58502866ab"],
  ["Geometric abstraction", "Abstract art", "1513364776144-60967b0f800f"],
  ["Soft gradient artwork", "Abstract art", "1549490349-8643362247b5"],
  ["Cinematic film still", "Cinematic", "1478720568477-152d9b164e26"],
  ["Noir city frame", "Cinematic", "1519501025264-65ba15a82390"],
  ["Night drive sequence", "Cinematic", "1519608487953-e999c86e7455"],
  // Business and documents
  ["Business presentation cover", "Business & documents", "1497366216548-37526070297c"],
  ["Professional resume layout", "Business & documents", "1455390582262-044cdead277a"],
  ["Project roadmap infographic", "Business & documents", "1454165804606-c3d57bc86b40"],
  ["Meeting notes template", "Business & documents", "1456324504439-367cee3b3c32"],
  // Events and hobbies
  ["Birthday invitation", "Events & invitations", "1513151233558-d860c5398176"],
  ["Wedding stationery", "Events & invitations", "1519741497674-611481863552"],
  ["Concert announcement", "Events & invitations", "1506157786151-b8491531f063"],
  ["Skateboard sticker set", "Hobbies & activities", "1547448415-e9f5b28e570d"],
  ["Gaming stream overlay", "Hobbies & activities", "1542751371-adc38448a05e"],
  ["Music playlist cover", "Hobbies & activities", "1516280440614-37939bbacd81"],
];

const IMAGE_TEMPLATES: ImageTemplate[] = CATALOGUE.map(([name, category, photoId], index) => ({
  id: `scessaai-${category.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${index + 1}`,
  name,
  category,
  image: photoId.includes(":") || photoId === "1524230572899-a752b3835840"
    ? photo("1519608487953-e999c86e7455")
    : photo(photoId),
}));

function readAppTheme(): AppTheme {
  if (typeof document === "undefined") return "Light";
  const selected = document.documentElement.getAttribute("data-scessaai-app-theme");
  if (selected === "Dark" || selected === "Light") return selected;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "Dark" : "Light";
}
function slug(value: string) {
  return value.toLowerCase().trim().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function routePath(route: ImageRoute) {
  if (route.kind === "directory") return "/images";
  if (route.kind === "category") return `/images/category/${slug(route.category)}`;
  return `/images/template/${encodeURIComponent(route.templateId)}`;
}
function readRoute(pathname: string): ImageRoute {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "images") return { kind: "directory" };
  if (parts[1] === "category" && parts[2]) {
    let value = parts[2];
    try { value = decodeURIComponent(value); } catch {}
    const categories = [...new Set(IMAGE_TEMPLATES.map((item) => item.category))];
    const category = value.toLowerCase() === "trending"
      ? "Trending"
      : categories.find((item) => slug(item) === value.toLowerCase());
    return category ? { kind: "category", category } : { kind: "directory" };
  }
  if (parts[1] === "template" && parts[2]) {
    let id = parts[2];
    try { id = decodeURIComponent(id); } catch {}
    return IMAGE_TEMPLATES.some((item) => item.id === id)
      ? { kind: "template", templateId: id }
      : { kind: "directory" };
  }
  return { kind: "directory" };
}

const TEMPLATE_DESCRIPTIONS: Record<string, string> = {
  "Stickers": "A coordinated sticker concept with a playful visual style, ready to personalise.",
  "Posters": "A print-focused layout with a clear focal point and space for a strong headline.",
  "Education & diagrams": "An educational visual designed to make key concepts and details easy to scan.",
  "Maps & geography": "A geography-led composition for places, routes, landmarks and location details.",
  "History & timelines": "A structured historical layout for presenting events, dates and milestones.",
  "Characters & avatars": "A character-focused portrait concept with room to refine the style and details.",
  "Illustration": "An illustrated scene concept with a distinct artistic direction and visual mood.",
  "Social media": "A social-ready composition designed to communicate a clear message at a glance.",
  "Logos & branding": "A brand identity concept for exploring a consistent and recognisable visual direction.",
  "Wallpapers": "A full-frame visual composition designed to work as a clean screen background.",
  "Photography": "A photographic direction focused on framing, lighting, atmosphere and subject detail.",
  "Product & advertising": "A product-led campaign visual for presenting an item with clarity and impact.",
  "Fashion": "An editorial fashion concept for styling, lookbooks and campaign imagery.",
  "Travel": "A travel-led visual concept for destinations, landscapes and trip storytelling.",
  "Interior design": "An interior concept exploring spatial mood, materials, lighting and decor.",
  "Architecture": "An architectural composition highlighting structure, form, materials and environment.",
  "Food & recipes": "A food-focused visual with emphasis on presentation, ingredients and fine details.",
  "Nature": "A nature-led composition featuring organic forms, landscapes and natural detail.",
  "Abstract art": "An expressive visual direction built around shape, colour, movement and texture.",
  "Cinematic": "A cinematic visual concept with film-like framing, lighting and atmosphere.",
  "Business & documents": "A structured visual for communicating business information in a clear, polished way.",
  "Events & invitations": "An event-focused composition for invitations, announcements and special occasions.",
  "Hobbies & activities": "A creative activity concept that can be personalised around your interests.",
};

function ArcSpinner({ dark, label }: { dark: boolean; label?: string }) {
  return (
    <div className="flex min-h-[150px] flex-col items-center justify-center gap-3" role="status" aria-label={label || "Loading"}>
      <span className={`h-8 w-8 animate-spin rounded-full border-[3px] border-t-transparent ${dark ? "border-white/20 border-t-white" : "border-black/15 border-t-neutral-900"}`} />
      {label ? <span className={`text-xs ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{label}</span> : null}
    </div>
  );
}

function SkeletonCard({ dark }: { dark: boolean }) {
  return (
    <div className="min-w-0 animate-pulse">
      <div className={`aspect-square rounded-[24px] ${dark ? "bg-white/[0.09]" : "bg-neutral-200"}`} />
      <div className={`mt-3 h-3 w-3/4 rounded-full ${dark ? "bg-white/[0.10]" : "bg-neutral-200"}`} />
      <div className={`mt-2 h-2.5 w-1/2 rounded-full ${dark ? "bg-white/[0.07]" : "bg-neutral-100"}`} />
    </div>
  );
}
function DirectorySkeleton({ dark }: { dark: boolean }) {
  return (
    <div className="space-y-9" aria-label="Loading image templates" role="status">
      {[0, 1, 2].map((section) => (
        <div key={section}>
          <div className={`mb-4 h-4 w-36 animate-pulse rounded-full ${dark ? "bg-white/10" : "bg-neutral-200"}`} />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => <SkeletonCard key={i} dark={dark} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

function TemplateCard({
  template, selected, dark, onSelect,
}: {
  template: ImageTemplate; selected: boolean; dark: boolean; onSelect: (id: string) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button type="button" draggable={false} onDragStart={(event) => event.preventDefault()}
      onClick={() => onSelect(template.id)} aria-pressed={selected}
      aria-label={`Open ${template.name} template`}
      data-scessaai-no-tooltip
      className="group w-full min-w-0 select-none text-left outline-none">
      <div className={`relative aspect-square overflow-hidden rounded-[24px] border transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_10px_30px_rgba(0,0,0,0.16)] ${
        selected ? dark ? "border-white ring-2 ring-white/70 ring-offset-2 ring-offset-[#09090b]" : "border-neutral-900 ring-2 ring-neutral-900/20 ring-offset-2 ring-offset-white"
        : dark ? "border-white/10" : "border-black/[0.07]"
      }`}>
        {!loaded && !failed ? <div className={`absolute inset-0 animate-pulse ${dark ? "bg-white/10" : "bg-neutral-200"}`} /> : null}
        {failed ? <div className={`absolute inset-0 flex items-center justify-center ${dark ? "bg-neutral-800 text-neutral-400" : "bg-neutral-100 text-neutral-500"}`}><ImageIcon size={25} /></div> : null}
        <img src={template.image} alt={`${template.name} template preview`} loading="lazy" draggable={false}
          onLoad={() => setLoaded(true)} onError={() => setFailed(true)}
          onDragStart={(event) => event.preventDefault()}
          className={`pointer-events-none h-full w-full select-none object-cover [-webkit-user-drag:none] transition duration-500 group-hover:scale-[1.045] ${loaded ? "opacity-100" : "opacity-0"}`}
          style={{ userSelect: "none" }} />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/[0.03]" />
        {template.trending ? <span className="absolute left-3 top-3 rounded-full border border-white/20 bg-black/40 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-md">Trending</span> : null}
        {selected ? <span className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-white text-neutral-950 shadow-lg"><Check size={15} strokeWidth={2.5} /></span> : null}
      </div>
      <div className="px-1 pb-1 pt-3">
        <p className={`truncate text-[13px] font-semibold tracking-[-0.01em] ${dark ? "text-neutral-100" : "text-neutral-900"}`}>{template.name}</p>
        <p className="mt-1 truncate text-[11px] text-neutral-500">{template.category}</p>
      </div>
    </button>
  );
}

function TemplateSection({
  title, description, templates, dark, selectedTemplate, onSelect, onViewAll, emptyMessage,
}: {
  title: string; description: string; templates: ImageTemplate[]; dark: boolean;
  selectedTemplate: string | null; onSelect: (id: string) => void; onViewAll: () => void; emptyMessage: string;
}) {
  const row = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ pointerId: number; target: HTMLElement; x: number; scroll: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const scrollAnimation = useRef<number | null>(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = row.current;
    if (el) setScrollState({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => { el.removeEventListener("scroll", update); observer?.disconnect(); };
  }, [templates.length, update]);
  const scroll = (direction: -1 | 1) => {
    const element = row.current;
    if (!element) return;
    if (scrollAnimation.current !== null) window.cancelAnimationFrame(scrollAnimation.current);
    const originalScrollBehavior = element.style.scrollBehavior;
    element.style.scrollBehavior = "auto";
    const start = element.scrollLeft;
    const distance = direction * Math.max(260, element.clientWidth * 0.72);
    const startedAt = performance.now();
    const duration = 620;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2;
      element.scrollLeft = start + distance * eased;
      if (progress < 1) scrollAnimation.current = window.requestAnimationFrame(tick);
      else {
        element.style.scrollBehavior = originalScrollBehavior || "smooth";
        scrollAnimation.current = null;
        update();
      }
    };
    scrollAnimation.current = window.requestAnimationFrame(tick);
  };
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Let touch devices use native momentum scrolling; custom pointer dragging is desktop-mouse only.
    if (event.pointerType !== "mouse") return;
    if (event.button !== 0) return;
    const target = event.target instanceof HTMLElement ? event.target : event.currentTarget;
    dragged.current = false;
    drag.current = { pointerId: event.pointerId, target, x: event.clientX, scroll: event.currentTarget.scrollLeft, moved: false };
    try { target.setPointerCapture(event.pointerId); } catch {}
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const delta = event.clientX - d.x;
    if (Math.abs(delta) > 6) { d.moved = true; dragged.current = true; }
    if (d.moved) { event.preventDefault(); event.currentTarget.scrollLeft = d.scroll - delta; }
  };
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    try { if (d.target.hasPointerCapture(event.pointerId)) d.target.releasePointerCapture(event.pointerId); } catch {}
    drag.current = null; update();
    if (dragged.current) window.setTimeout(() => { dragged.current = false; }, 0);
  };
  return (
    <section aria-label={title} className="min-w-0">
      <div className="mb-3 flex min-w-0 items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 className="truncate text-[17px] font-semibold tracking-[-0.025em]">{title}</h2>
          <p className={`mt-1 text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => scroll(-1)} disabled={!scrollState.left} aria-label={`Scroll ${title} left`}
            className={`flex h-8 w-8 items-center justify-center rounded-full border disabled:opacity-30 ${dark ? "border-white/10 text-neutral-300 hover:bg-white/10" : "border-black/10 text-neutral-600 hover:bg-black/5"}`}><ChevronLeft size={17} /></button>
          <button type="button" onClick={() => scroll(1)} disabled={!scrollState.right} aria-label={`Scroll ${title} right`}
            className={`flex h-8 w-8 items-center justify-center rounded-full border disabled:opacity-30 ${dark ? "border-white/10 text-neutral-300 hover:bg-white/10" : "border-black/10 text-neutral-600 hover:bg-black/5"}`}><ChevronRight size={17} /></button>
          <button type="button" onClick={onViewAll} className={`ml-1 inline-flex items-center gap-1 rounded-full px-3 py-2 text-[12px] font-semibold ${dark ? "text-neutral-200 hover:bg-white/10" : "text-neutral-700 hover:bg-black/5"}`}>View all <ArrowUpRight size={13} /></button>
        </div>
      </div>
      {templates.length ? (
        <div ref={row} role="region" aria-label={`${title} template previews`}
          className="scessaai-image-template-row flex min-w-0 cursor-grab select-none gap-5 overflow-x-auto overscroll-x-contain snap-x snap-proximity scroll-smooth pb-3 pr-1 active:cursor-grabbing [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ touchAction: "pan-x pan-y", userSelect: "none", WebkitOverflowScrolling: "touch", scrollBehavior: "smooth" }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onDragStart={(e) => e.preventDefault()}
          onClickCapture={(e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); dragged.current = false; } }}>
          {templates.map((template) => <div key={template.id} className="w-[210px] shrink-0 snap-start sm:w-[232px] lg:w-[250px] 2xl:w-[260px]">
            <TemplateCard template={template} selected={selectedTemplate === template.id} dark={dark} onSelect={onSelect} />
          </div>)}
        </div>
      ) : <p className={`rounded-[18px] border px-4 py-6 text-[13px] ${dark ? "border-white/10 bg-[#151518] text-neutral-400" : "border-black/[0.06] bg-white text-neutral-500"}`}>{emptyMessage}</p>}
    </section>
  );
}

export default function ImageInterface({
  onOpenSidebar,
  onGenerationPanelOpen,
}: {
  onBack?: () => void;
  onOpenSidebar?: () => void;
  onGenerationPanelOpen?: () => void;
}) {
  const [theme, setTheme] = useState<AppTheme>("Light");
  const [activeTab, setActiveTab] = useState<ImageTab>("templates");
  const [search, setSearch] = useState("");
  const [imagePrompt, setImagePrompt] = useState("");
  const [composerTextHeight, setComposerTextHeight] = useState(40);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gpt-image-2.6-sunburst");
  const [accentColor, setAccentColor] = useState("#2563eb");
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const photosInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [templateReference, setTemplateReference] = useState<TemplateReferenceAttachment | null>(null);
  const [referenceVerification, setReferenceVerification] = useState<"idle" | "verifying" | "verified" | "error">("idle");
  const [referenceVerificationError, setReferenceVerificationError] = useState("");
  const referencePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const referenceVerificationToken = useRef(0);
  const [imageRoute, setImageRoute] = useState<ImageRoute>({ kind: "directory" });
  const [initialLoading, setInitialLoading] = useState(true);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const categoryLoadingTimer = useRef<number | null>(null);
  const [workspaceBounds, setWorkspaceBounds] = useState({ left: 0, width: 0 });
  const [generationPanelOpen, setGenerationPanelOpen] = useState(false);
  const [generationRequest, setGenerationRequest] = useState<ImageGenerationRequestSummary | null>(null);
  const [generationStatus, setGenerationStatus] = useState<"submitted" | "generating" | "complete" | "error">("submitted");
  const [generationImageUrl, setGenerationImageUrl] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState("");

  const scrollToTop = useCallback(() => {
    window.requestAnimationFrame(() => {
      let node = rootRef.current?.parentElement ?? null;
      while (node && node !== document.body) {
        const style = window.getComputedStyle(node);
        if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 2) node.scrollTo({ top: 0, behavior: "auto" });
        node = node.parentElement;
      }
      rootRef.current?.scrollTo({ top: 0, behavior: "auto" });
      window.scrollTo({ top: 0, behavior: "auto" });
    });
  }, []);

  const navigate = useCallback((next: ImageRoute) => {
    const path = routePath(next);
    if (window.location.pathname !== path) window.history.pushState({ ScessaAIImageRoute: next }, "", path);
    setImageRoute(next);
    scrollToTop();
    if (categoryLoadingTimer.current !== null) {
      window.clearTimeout(categoryLoadingTimer.current);
      categoryLoadingTimer.current = null;
    }
    if (next.kind === "category") {
      setCategoryLoading(true);
      categoryLoadingTimer.current = window.setTimeout(() => {
        setCategoryLoading(false);
        categoryLoadingTimer.current = null;
      }, 5000);
    } else setCategoryLoading(false);
  }, [scrollToTop]);

  useEffect(() => {
    const timer = window.setTimeout(() => setInitialLoading(false), 5000);
    const sync = () => {
      const route = readRoute(window.location.pathname);
      setImageRoute(route);
      if (route.kind === "template") {
        setSelectedTemplate(route.templateId);
      } else {
        setSelectedTemplate(null);
      }
      scrollToTop();
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => {
      window.clearTimeout(timer);
      if (categoryLoadingTimer.current !== null) window.clearTimeout(categoryLoadingTimer.current);
      window.removeEventListener("popstate", sync);
    };
  }, [scrollToTop]);

  useEffect(() => {
    if (!selectedTemplate || templateReference || referenceVerification === "verifying") return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      referenceVerificationToken.current += 1;
      setReferenceVerification("idle");
      setReferenceVerificationError("");
      setSelectedTemplate(null);
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [selectedTemplate, templateReference, referenceVerification]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (plusMenuRef.current && !plusMenuRef.current.contains(target)) setPlusMenuOpen(false);
      if (modelMenuRef.current && !modelMenuRef.current.contains(target)) setModelMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setTheme(readAppTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-scessaai-app-theme"] });
    media.addEventListener?.("change", sync);
    return () => { observer.disconnect(); media.removeEventListener?.("change", sync); };
  }, []);

  // Track the actual main-workspace rectangle. The parent Chat Screen changes
  // this width while its sidebar opens/closes, so the floating composer follows
  // the workspace instead of staying centred in the full browser viewport.
  useEffect(() => {
    const workspace = rootRef.current;
    if (!workspace) return;

    const updateBounds = () => {
      const rect = workspace.getBoundingClientRect();
      setWorkspaceBounds((current) => {
        if (Math.abs(current.left - rect.left) < 0.5 && Math.abs(current.width - rect.width) < 0.5) {
          return current;
        }
        return { left: rect.left, width: rect.width };
      });
    };

    updateBounds();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateBounds) : null;
    observer?.observe(workspace);
    window.addEventListener("resize", updateBounds);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateBounds);
    };
  }, []);

  // Read the app-wide accent token so this shared MultiactionButton matches
  // Chat Screen, including changes made from Settings while Images is open.
  useEffect(() => {
    const root = document.documentElement;
    const syncAccent = () => {
      const value = window.getComputedStyle(root).getPropertyValue("--scessaai-accent").trim();
      setAccentColor(value || "#2563eb");
    };
    syncAccent();
    const observer = new MutationObserver(syncAccent);
    observer.observe(root, { attributes: true, attributeFilter: ["style"] });
    return () => observer.disconnect();
  }, []);

  // The generation service can report progress, a returned image URL, or an
  // error through these app-level events. The panel itself stays frontend-only
  // until the generation handler is connected.
  useEffect(() => {
    const handleGenerating = () => setGenerationStatus("generating");
    const handleGenerated = (event: Event) => {
      const detail = (event as CustomEvent<{ imageUrl?: string; url?: string; dataUrl?: string; image?: string }>).detail;
      const imageUrl = detail?.imageUrl ?? detail?.url ?? detail?.dataUrl ?? detail?.image;
      if (typeof imageUrl === "string" && imageUrl.length > 0) {
        setGenerationImageUrl(imageUrl);
        setGenerationStatus("complete");
        setGenerationError("");
      } else {
        setGenerationStatus("error");
        setGenerationError("The image service returned no preview URL.");
      }
    };
    const handleGenerationError = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; error?: string }>).detail;
      setGenerationStatus("error");
      setGenerationError(detail?.message ?? detail?.error ?? "Image generation failed. Please try again.");
    };

    window.addEventListener("scessaai:image:generating", handleGenerating);
    window.addEventListener("scessaai:image:generated", handleGenerated);
    window.addEventListener("scessaai:image:error", handleGenerationError);
    return () => {
      window.removeEventListener("scessaai:image:generating", handleGenerating);
      window.removeEventListener("scessaai:image:generated", handleGenerated);
      window.removeEventListener("scessaai:image:error", handleGenerationError);
    };
  }, []);

  const dark = theme === "Dark";
  // Keep the composer at its normal Chat Screen width in both sidebar states.
  // Its centre follows the measured Images workspace, not the browser viewport.
  const composerMaxWidth = 820;
  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => !query ? IMAGE_TEMPLATES : IMAGE_TEMPLATES.filter((item) => `${item.name} ${item.category}`.toLowerCase().includes(query)), [query]);
  const trending = filtered.filter((item) => item.trending);
  const categories = useMemo(() => [...new Set(IMAGE_TEMPLATES.map((item) => item.category))], []);
  const sections = useMemo(() => categories.map((category) => ({
    category, templates: filtered.filter((item) => item.category === category),
  })).filter((section) => section.templates.length), [categories, filtered]);
  const currentTemplate = imageRoute.kind === "template" ? IMAGE_TEMPLATES.find((item) => item.id === imageRoute.templateId) ?? null : null;
  const currentCategoryTemplates = imageRoute.kind === "category"
    ? imageRoute.category === "Trending" ? trending : filtered.filter((item) => item.category === imageRoute.category)
    : [];
  const selectedTemplateRecord = selectedTemplate
    ? IMAGE_TEMPLATES.find((item) => item.id === selectedTemplate) ?? null
    : null;
  const activeComposerTemplate = templateReference
    ? IMAGE_TEMPLATES.find((item) => item.id === templateReference.templateId) ?? null
    : selectedTemplateRecord;
  const openTemplate = (id: string) => {
    const template = IMAGE_TEMPLATES.find((item) => item.id === id);
    if (!template) return;

    // The floating template sheet is an overlay, not a route. Keep the exact
    // directory/category screen underneath it so closing the sheet returns
    // to the screen from which the user selected the template.
    referenceVerificationToken.current += 1;
    setTemplateReference((previous) => {
      if (previous) URL.revokeObjectURL(previous.previewUrl);
      return null;
    });
    setReferenceVerification("idle");
    setReferenceVerificationError("");
    setSelectedTemplate(id);
  };
  const actionState = imagePrompt.trim() || selectedTemplateRecord || templateReference ? "send" : "waveform";
  const selectedImageModel = COMPOSER_IMAGE_MODELS.find((model) => model.id === selectedModel) ?? COMPOSER_IMAGE_MODELS[0];

  // Match Chat Screen exactly: two lines minimum, five lines maximum,
  // then the textarea scrolls internally while the composer stops growing.
  useEffect(() => {
    const textarea = promptRef.current;
    if (!textarea) return;

    const lineHeight = 20;
    const twoLineHeight = lineHeight * 2;
    const maximumTextHeight = lineHeight * 5;

    // Keep the empty composer at its compact two-line starting height.
    // Measuring an empty textarea can report an inflated scrollHeight in some
    // browsers, so start from the known two-line height instead.
    textarea.style.scrollbarWidth = "thin";
    textarea.style.scrollbarColor = dark ? "#52525b transparent" : "#d4d4d8 transparent";

    if (!imagePrompt) {
      textarea.style.height = `${twoLineHeight}px`;
      textarea.style.overflowY = "hidden";
      textarea.scrollTop = 0;
      setComposerTextHeight(twoLineHeight);
      return;
    }

    textarea.style.height = "auto";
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
  }, [imagePrompt, dark]);

  const handleSelectedFiles = (source: "photos" | "files", fileList: FileList | null) => {
    const files = Array.from(fileList ?? []);
    if (!files.length) return;

    // Frontend hand-off for the later upload integration. The selected File
    // objects are exposed to the app without pretending they are uploaded yet.
    window.dispatchEvent(new CustomEvent("scessaai:image:attachments-selected", {
      detail: { source, files },
    }));
  };

  const handleReferenceImageSelection = async (file: File | undefined) => {
    if (!file || !selectedTemplateRecord) return;

    const token = ++referenceVerificationToken.current;
    setReferenceVerification("verifying");
    setReferenceVerificationError("");

    if (!file.type.startsWith("image/")) {
      setReferenceVerification("error");
      setReferenceVerificationError("Choose an image file to use as a reference.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setReferenceVerification("error");
      setReferenceVerificationError("The reference image must be 20 MB or smaller.");
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    try {
      const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const probe = new window.Image();
        probe.onload = () => {
          if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
            resolve({ width: probe.naturalWidth, height: probe.naturalHeight });
          } else reject(new Error("This image could not be verified."));
        };
        probe.onerror = () => reject(new Error("This image file could not be opened. Try another image."));
        probe.src = previewUrl;
      });

      if (token !== referenceVerificationToken.current) {
        URL.revokeObjectURL(previewUrl);
        return;
      }

      setTemplateReference((previous) => {
        if (previous) URL.revokeObjectURL(previous.previewUrl);
        return {
          templateId: selectedTemplateRecord.id,
          file,
          previewUrl,
          width: dimensions.width,
          height: dimensions.height,
        };
      });
      setReferenceVerification("verified");
      setReferenceVerificationError("");
      setSelectedTemplate(null);
      window.requestAnimationFrame(() => promptRef.current?.focus());
    } catch (error) {
      URL.revokeObjectURL(previewUrl);
      if (token !== referenceVerificationToken.current) return;
      setReferenceVerification("error");
      setReferenceVerificationError(error instanceof Error ? error.message : "The image could not be verified.");
    }
  };

  const dismissSelectedTemplateCard = () => {
    referenceVerificationToken.current += 1;
    setReferenceVerification("idle");
    setReferenceVerificationError("");
    setSelectedTemplate(null);
  };

  const removeTemplateReference = () => {
    referenceVerificationToken.current += 1;
    setTemplateReference((previous) => {
      if (previous) URL.revokeObjectURL(previous.previewUrl);
      return null;
    });
    setReferenceVerification("idle");
    setReferenceVerificationError("");
  };

  useEffect(() => () => {
    if (templateReference?.previewUrl) URL.revokeObjectURL(templateReference.previewUrl);
  }, [templateReference?.previewUrl]);

  const openGenerationPanel = () => {
    setGenerationPanelOpen(true);
    onGenerationPanelOpen?.();
  };

  const handleImageComposerAction = () => {
    const prompt = imagePrompt.trim();
    const template = activeComposerTemplate;
    if (!prompt && !template && !templateReference) {
      setVoiceActive((previous) => !previous);
      return;
    }

    const requestSummary: ImageGenerationRequestSummary = {
      prompt,
      modelName: selectedImageModel.name,
      templateName: template?.name ?? null,
      templateCategory: template?.category ?? null,
      referenceImageName: templateReference?.file.name ?? null,
    };

    setGenerationRequest(requestSummary);
    setGenerationImageUrl(null);
    setGenerationError("");
    setGenerationStatus("submitted");
    setSelectedTemplate(null);
    setPlusMenuOpen(false);
    setModelMenuOpen(false);
    openGenerationPanel();

    // The event remains the integration hand-off for the image-generation
    // service. The right-side panel can render the result when the service
    // later emits scessaai:image:generated with an imageUrl.
    window.dispatchEvent(new CustomEvent("scessaai:image:generate", {
      detail: {
        prompt,
        model: selectedImageModel.id,
        template: template ? {
          id: template.id,
          name: template.name,
          category: template.category,
          previewImage: template.image,
        } : null,
        referenceImage: templateReference?.file ?? null,
        referenceImageDimensions: templateReference
          ? { width: templateReference.width, height: templateReference.height }
          : null,
      },
    }));
  };

  const handleImagePromptKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (imagePrompt.trim()) handleImageComposerAction();
    }
  };

  const style = {
    "--image-background": dark ? "#09090b" : "#ffffff",
    "--image-surface": dark ? "#18181b" : "#ffffff",
    "--image-border": dark ? "rgba(244,244,245,.48)" : "rgba(23,23,23,.16)",
    "--image-text": dark ? "#f4f4f5" : "#171717",
    "--image-muted": dark ? "#a1a1aa" : "#737373",
    "--image-pill-track": dark ? "#27272a" : "#f0f0f0",
  } as CSSProperties;

  return (
    <div ref={rootRef} data-scessaai-image-theme={theme} style={style}
      className={`scessaai-image-workspace min-h-full w-full overflow-y-auto transition-colors duration-200 ${dark ? "bg-[#09090b] text-neutral-100" : "bg-white text-neutral-900"}`}>
      <style jsx global>{`
        @media (max-width: 767px) {
          .scessaai-image-workspace,
          .scessaai-image-workspace * {
            scrollbar-width: none !important;
            -ms-overflow-style: none !important;
          }
          .scessaai-image-workspace *::-webkit-scrollbar {
            display: none !important;
            width: 0 !important;
            height: 0 !important;
          }
          .scessaai-image-template-row {
            scroll-snap-type: none !important;
            scroll-behavior: auto !important;
            -webkit-overflow-scrolling: touch !important;
            touch-action: pan-x pan-y !important;
          }
          .scessaai-image-template-row > * { scroll-snap-align: none !important; }
          .scessaai-image-workspace [role="menu"],
          .scessaai-image-workspace [role="dialog"] {
            box-sizing: border-box !important;
            width: max-content !important;
            min-width: min(184px, calc(100vw - 24px)) !important;
            max-width: calc(100vw - 24px) !important;
            height: max-content !important;
            max-height: min(66dvh, calc(100dvh - 130px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-image-workspace [role="dialog"][aria-label="Select image model"] {
            width: max-content !important;
            min-width: min(280px, calc(100vw - 24px)) !important;
            max-width: min(360px, calc(100vw - 24px)) !important;
            height: min(62dvh, calc(100dvh - 150px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
          }
          .scessaai-image-workspace .scessaai-image-composer-dock {
            left: 0 !important;
            right: 0 !important;
            width: 100vw !important;
            max-width: 100vw !important;
            box-sizing: border-box !important;
            padding-left: 10px !important;
            padding-right: 10px !important;
            padding-bottom: max(10px, env(safe-area-inset-bottom)) !important;
          }
          .scessaai-image-workspace .scessaai-image-composer-dock > div {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
          }
          .scessaai-image-workspace [role="menu"][aria-label="Add to image prompt"] {
            position: fixed !important;
            left: 12px !important;
            right: auto !important;
            top: auto !important;
            bottom: calc(100px + env(safe-area-inset-bottom)) !important;
            width: max-content !important;
            min-width: 184px !important;
            max-width: calc(100vw - 24px) !important;
            height: max-content !important;
            max-height: calc(100dvh - 150px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-y: auto !important;
            margin: 0 !important;
            box-sizing: border-box !important;
          }
          .scessaai-image-workspace [role="dialog"][aria-label="Select image model"] {
            position: fixed !important;
            left: auto !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(100px + env(safe-area-inset-bottom)) !important;
            width: max-content !important;
            min-width: min(280px, calc(100vw - 24px)) !important;
            max-width: min(360px, calc(100vw - 24px)) !important;
            max-height: calc(100dvh - 150px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            margin: 0 !important;
            overflow: hidden !important;
            box-sizing: border-box !important;
          }
          .scessaai-image-workspace [role="dialog"][aria-label="Select image model"] > div:last-child {
            min-height: 0 !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          .scessaai-image-workspace [role="dialog"][aria-label$="template"] {
            width: calc(100vw - 24px) !important;
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            overflow-y: auto !important;
            box-sizing: border-box !important;
          }
          .scessaai-image-workspace .scessaai-image-generation-panel {
            top: max(10px, env(safe-area-inset-top)) !important;
            right: 10px !important;
            bottom: max(10px, env(safe-area-inset-bottom)) !important;
            left: 10px !important;
            width: auto !important;
            max-width: none !important;
            max-height: calc(100dvh - 20px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            border-radius: 22px !important;
            box-sizing: border-box !important;
          }
          .scessaai-image-workspace .scessaai-image-generation-reopen {
            top: max(10px, env(safe-area-inset-top)) !important;
            right: 12px !important;
            left: auto !important;
            max-width: calc(100vw - 24px) !important;
          }
        }
      `}</style>
      <div className="mx-auto w-full max-w-[1440px] px-5 pb-40 max-[767px]:!pt-10 pt-10 sm:px-8 sm:pt-10 lg:px-10">
        {imageRoute.kind !== "directory" ? (
          <div className="mb-5 flex min-h-8 min-w-0 items-center">
            <nav aria-label="Image navigation path" className="flex min-w-0 items-center gap-2 text-[13px]">
              <button
                type="button"
                onClick={() => {
                  if (imageRoute.kind === "category") {
                    navigate({ kind: "directory" });
                  } else if (currentTemplate) {
                    navigate({ kind: "category", category: currentTemplate.category });
                  } else {
                    navigate({ kind: "directory" });
                  }
                }}
                aria-label={imageRoute.kind === "category" ? "Back to Images" : `Back to ${currentTemplate?.category ?? "Images"}`}
                title={imageRoute.kind === "category" ? "Back to Images" : `Back to ${currentTemplate?.category ?? "Images"}`}
                className={`-ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${dark ? "text-neutral-300 hover:bg-white/[0.07]" : "text-neutral-700 hover:bg-black/[0.05]"}`}
              >
                <ChevronLeft size={19} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={() => navigate({ kind: "directory" })}
                className={`shrink-0 font-medium transition-colors ${dark ? "text-neutral-400 hover:text-white" : "text-neutral-500 hover:text-neutral-900"}`}
              >
                Images
              </button>
              <ChevronRight size={14} className={`shrink-0 ${dark ? "text-neutral-600" : "text-neutral-400"}`} />
              {imageRoute.kind === "category" ? (
                <span aria-current="page" className={`truncate font-medium ${dark ? "text-neutral-200" : "text-neutral-800"}`}>
                  {imageRoute.category}
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => currentTemplate && navigate({ kind: "category", category: currentTemplate.category })}
                    className={`truncate transition-colors ${dark ? "text-neutral-400 hover:text-white" : "text-neutral-500 hover:text-neutral-900"}`}
                  >
                    {currentTemplate?.category ?? "Category"}
                  </button>
                  <ChevronRight size={14} className={`shrink-0 ${dark ? "text-neutral-600" : "text-neutral-400"}`} />
                  <span aria-current="page" className={`truncate font-medium ${dark ? "text-neutral-200" : "text-neutral-800"}`}>
                    {currentTemplate?.name ?? "Template"}
                  </span>
                </>
              )}
            </nav>
          </div>
        ) : null}

        {imageRoute.kind === "directory" ? <header className="mb-6 flex min-w-0 items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {onOpenSidebar ? (
              <button
                type="button"
                aria-label="Open navigation sidebar"
                onClick={onOpenSidebar}
                className={`scessaai-mobile-sidebar-trigger mt-0.5 h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border bg-transparent ${dark ? "border-white/15 text-neutral-100" : "border-black/15 text-neutral-800"}`}
              >
                {SIDEBAR_SVG}
              </button>
            ) : null}
            <div className="min-w-0">
              <h1 className="text-[25px] font-semibold tracking-[-0.045em] sm:text-[30px]">Create images</h1>
              <p className={`mt-1 max-w-[640px] text-[13px] leading-5 sm:text-[14px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Explore creative templates across every category, or revisit your images.</p>
            </div>
          </div>
        </header> : null}

        <div className="mb-8 flex w-full flex-col items-start gap-3">
          <label className="library-search-field flex h-[52px] w-full min-w-0 items-center gap-2 rounded-full border border-[var(--image-border)] bg-[var(--image-surface)] px-3 pl-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)] transition-all duration-200 focus-within:border-[var(--image-text)]/25 focus-within:shadow-[0_0_0_3px_rgba(128,128,128,0.06)]">
            <Search size={17} className="shrink-0 text-[var(--image-muted)]" strokeWidth={1.9} />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              onFocus={() => { if (activeTab !== "templates") setActiveTab("templates"); if (imageRoute.kind !== "directory") navigate({ kind: "directory" }); }}
              placeholder="Search templates, styles and categories" aria-label="Search image templates" autoComplete="off"
              className="h-full min-w-0 flex-1 appearance-none bg-transparent px-1 text-[13px] text-[var(--image-text)] outline-none placeholder:text-[var(--image-muted)]" />
            {search ? <button type="button" aria-label="Clear search" onClick={() => setSearch("")} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--image-muted)] hover:bg-[var(--image-pill-track)]"><X size={16} /></button> : null}
          </label>
          <div role="tablist" aria-label="Image library sections" className="flex w-full min-w-0 items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(["templates", "my-images"] as ImageTab[]).map((tab) => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab}
              onClick={() => { setActiveTab(tab); navigate({ kind: "directory" }); }}
              className={`inline-flex h-9 shrink-0 items-center justify-center rounded-full border px-4 text-[12px] font-medium whitespace-nowrap transition-colors ${activeTab === tab
                ? dark ? "border-[#71717a] bg-[#27272a] text-neutral-100" : "border-[#c7c7c7] bg-white text-neutral-900"
                : dark ? "border-transparent text-neutral-400 hover:text-neutral-100" : "border-transparent text-neutral-500 hover:text-neutral-900"}`}>
              {tab === "templates" ? "Templates" : "My Images"}
            </button>)}
          </div>
        </div>

        {activeTab === "templates" ? initialLoading && imageRoute.kind === "directory" ? <DirectorySkeleton dark={dark} /> :
          imageRoute.kind === "template" ? currentTemplate ? <section aria-label={`${currentTemplate.name} template details`}>
            <div className="mb-6 flex min-w-0 items-start gap-3">
              {onOpenSidebar ? (
                <button
                  type="button"
                  aria-label="Open navigation sidebar"
                  onClick={onOpenSidebar}
                  className={`scessaai-mobile-sidebar-trigger mt-0.5 h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border bg-transparent ${dark ? "border-white/15 text-neutral-100" : "border-black/15 text-neutral-800"}`}
                >
                  {SIDEBAR_SVG}
                </button>
              ) : null}
              <div className="min-w-0">
                <h2 className="text-[20px] font-semibold tracking-[-0.03em]">{currentTemplate.name}</h2>
                <p className={`mt-1 text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{currentTemplate.category} template</p>
              </div>
            </div>
            <div className="grid min-w-0 grid-cols-1 items-start gap-7 lg:grid-cols-[minmax(0,560px)_minmax(260px,1fr)]">
              <div className={`overflow-hidden rounded-[28px] border ${dark ? "border-white/10 bg-[#151518]" : "border-black/[0.07] bg-white"}`}>
                <img src={currentTemplate.image} alt={`${currentTemplate.name} template preview`} draggable={false} onDragStart={(e) => e.preventDefault()} className="pointer-events-none block aspect-square w-full select-none object-cover [-webkit-user-drag:none]" />
              </div>
              <div className="min-w-0 py-1"><p className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Template preview</p>
                <h3 className="mt-3 text-[24px] font-semibold tracking-[-0.035em]">{currentTemplate.name}</h3>
                <p className={`mt-2 text-[13px] leading-6 ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Preview this template and return to the {currentTemplate.category.toLowerCase()} collection whenever you're ready.</p>
                <button type="button" onClick={() => setSelectedTemplate(currentTemplate.id)} className={`mt-6 rounded-full border px-4 py-2.5 text-[12px] font-semibold ${selectedTemplate === currentTemplate.id ? dark ? "border-white/25 bg-white text-neutral-950" : "border-neutral-900 bg-neutral-900 text-white" : dark ? "border-white/15 text-neutral-100 hover:bg-white/10" : "border-black/15 text-neutral-900 hover:bg-black/5"}`}>{selectedTemplate === currentTemplate.id ? "Template selected" : "Select template"}</button>
              </div>
            </div>
          </section> : <p className="text-sm text-neutral-500">This template is not in the current catalogue. <button onClick={() => navigate({ kind: "directory" })} className="underline">Back to templates</button></p> :
          imageRoute.kind === "category" ? <section aria-label={`${imageRoute.category} template directory`}>
            <div className="mb-6 flex min-w-0 items-start gap-3">
              {onOpenSidebar ? (
                <button
                  type="button"
                  aria-label="Open navigation sidebar"
                  onClick={onOpenSidebar}
                  className={`scessaai-mobile-sidebar-trigger mt-0.5 h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border bg-transparent ${dark ? "border-white/15 text-neutral-100" : "border-black/15 text-neutral-800"}`}
                >
                  {SIDEBAR_SVG}
                </button>
              ) : null}
              <div className="min-w-0">
                <h2 className="text-[22px] font-semibold tracking-[-0.03em]">{imageRoute.category}</h2>
                <p className={`mt-1 text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Browse the complete {imageRoute.category.toLowerCase()} collection.</p>
              </div>
            </div>
            {categoryLoading ? <ArcSpinner dark={dark} label={`Loading ${imageRoute.category.toLowerCase()} templates`} /> :
              currentCategoryTemplates.length ? <div className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 xl:grid-cols-4">
                {currentCategoryTemplates.map((template) => <TemplateCard key={template.id} template={template} selected={selectedTemplate === template.id} dark={dark} onSelect={openTemplate} />)}
              </div> :
              <p className={`rounded-[18px] border px-4 py-6 text-[13px] ${dark ? "border-white/10 bg-[#151518] text-neutral-400" : "border-black/[0.06] bg-white text-neutral-500"}`}>{imageRoute.category === "Trending" ? "Trending templates will appear here when backend activity rankings are connected." : `No ${imageRoute.category.toLowerCase()} templates match your search.`}</p>}
          </section> :
          <div className="space-y-10">
            <TemplateSection title="Trending" description="Templates people are exploring right now." templates={trending} dark={dark} selectedTemplate={selectedTemplate} onSelect={openTemplate} onViewAll={() => navigate({ kind: "category", category: "Trending" })} emptyMessage="Trending rankings will appear here when backend activity data is connected." />
            {sections.map(({ category, templates }) => <TemplateSection key={category} title={category} description={`Explore ${category.toLowerCase()} templates.`} templates={templates} dark={dark} selectedTemplate={selectedTemplate} onSelect={openTemplate} onViewAll={() => navigate({ kind: "category", category })} emptyMessage={`No ${category.toLowerCase()} templates match your search.`} />)}
          </div>
        : <section aria-labelledby="my-images-heading">
          <div className="mb-5"><h2 id="my-images-heading" className="text-[17px] font-semibold tracking-[-0.025em]">My Images</h2><p className={`mt-1 text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Your generated images will appear here when image history is connected.</p></div>
          <div className={`flex min-h-[340px] flex-col items-center justify-center rounded-[24px] border px-6 py-12 text-center ${dark ? "border-white/[0.08] bg-[#151518]" : "border-black/[0.06] bg-white"}`}>
            <div className={`mb-4 flex h-[58px] w-[58px] items-center justify-center rounded-[19px] ${dark ? "bg-white/[0.07] text-neutral-300" : "bg-neutral-100 text-neutral-600"}`}><ImageIcon size={25} strokeWidth={1.6} /></div>
            <h3 className="text-[15px] font-semibold">No images yet</h3>
            <p className={`mt-2 max-w-[340px] text-[12px] leading-5 ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Images you generate with ScessaAI will appear here once your image history is connected, ready to view and revisit.</p>
            <button type="button" onClick={() => { setActiveTab("templates"); navigate({ kind: "directory" }); }} className={`mt-5 rounded-full px-5 py-2.5 text-[12px] font-semibold shadow-sm ${dark ? "bg-white text-neutral-950 hover:bg-neutral-200" : "bg-neutral-900 text-white hover:bg-neutral-700"}`}>Explore templates</button>
          </div>
        </section>}
      </div>

      {/* FLOATING ASKING BAR — shared Chat Screen dimensions and behaviour */}
      <div
        className="scessaai-image-composer-dock pointer-events-none fixed bottom-0 z-[60] flex justify-center px-5 pb-5 max-sm:px-3 max-sm:pb-[max(10px,env(safe-area-inset-bottom))]"
        style={{
          left: `${workspaceBounds.left}px`,
          width: `${workspaceBounds.width}px`,
          boxSizing: "border-box",
        }}
      >
        <div
          className="pointer-events-auto relative w-full"
          style={{ maxWidth: `${composerMaxWidth}px` }}
        >
          {/* CENTERED FLOATING TEMPLATE CARD — reference upload moves the
              verified template + image into the asking bar automatically. */}
          {selectedTemplateRecord && !templateReference ? (
            <div
              className="pointer-events-auto fixed inset-0 z-[90] flex items-center justify-center bg-black/35 px-4 py-6 backdrop-blur-[5px]"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && referenceVerification !== "verifying") {
                  dismissSelectedTemplateCard();
                }
              }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-label={`${selectedTemplateRecord.name} template`}
                className={`relative flex max-h-[min(82vh,500px)] w-full max-w-[780px] flex-col overflow-hidden rounded-[28px] border shadow-[0_28px_100px_rgba(0,0,0,0.34)] animate-in fade-in zoom-in-95 duration-200 sm:min-h-[420px] sm:flex-row ${dark ? "border-white/[0.10] bg-[#18181b] text-neutral-100" : "border-white/80 bg-white text-neutral-900"}`}
              >
                <div className={`relative h-[210px] shrink-0 overflow-hidden sm:h-auto sm:min-h-[420px] sm:w-[54%] ${dark ? "bg-[#27272a]" : "bg-neutral-100"}`}>
                  <img
                    src={selectedTemplateRecord.image}
                    alt={`${selectedTemplateRecord.name} template preview`}
                    draggable={false}
                    className="h-full w-full select-none object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />
                </div>

                <div className="flex min-h-[270px] min-w-0 flex-1 flex-col overflow-y-auto p-5 sm:min-h-[420px] sm:p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${dark ? "bg-white/[0.08] text-neutral-300" : "bg-neutral-100 text-neutral-600"}`}>
                        {selectedTemplateRecord.category}
                      </span>
                      <h2 className="mt-3 text-[21px] font-semibold tracking-[-0.035em] sm:text-[25px]">
                        {selectedTemplateRecord.name}
                      </h2>
                    </div>
                    <button
                      type="button"
                      aria-label="Close selected template card"
                      onClick={dismissSelectedTemplateCard}
                      disabled={referenceVerification === "verifying"}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${dark ? "text-neutral-400 hover:bg-white/[0.08] hover:text-white" : "text-neutral-500 hover:bg-black/[0.05] hover:text-black"}`}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <p className={`mt-3 max-w-[470px] text-[13px] leading-[1.7] ${dark ? "text-neutral-400" : "text-neutral-600"}`}>
                    {TEMPLATE_DESCRIPTIONS[selectedTemplateRecord.category] ?? `A ${selectedTemplateRecord.category.toLowerCase()} design concept. Use its visual direction as a starting point and customise the details with your prompt.`}
                  </p>

                  <div className="mt-auto pt-7">
                    <input
                      ref={referencePhotoInputRef}
                      type="file"
                      accept="image/*"
                      tabIndex={-1}
                      aria-label="Choose a reference image"
                      className="hidden"
                      onChange={(event) => {
                        void handleReferenceImageSelection(event.currentTarget.files?.[0]);
                        event.currentTarget.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => referencePhotoInputRef.current?.click()}
                      disabled={referenceVerification === "verifying"}
                      className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border px-5 text-[12px] font-semibold transition-colors disabled:cursor-wait disabled:opacity-60 ${dark ? "border-white/[0.14] bg-white/[0.07] text-neutral-100 hover:bg-white/[0.12]" : "border-black/[0.10] bg-neutral-950 text-white hover:bg-neutral-800"}`}
                    >
                      {referenceVerification === "verifying" ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Upload size={15} />}
                      {referenceVerification === "verifying" ? "Verifying image…" : "Add reference image"}
                    </button>
                    <p className={`mt-3 text-[11px] leading-5 ${dark ? "text-neutral-500" : "text-neutral-500"}`}>
                      Add a photo to use as the reference. After verification, the template and photo will be attached to the asking bar.
                    </p>
                    {referenceVerification === "error" ? (
                      <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-5 text-red-500" role="alert">
                        <AlertCircle size={14} className="mt-0.5 shrink-0" />
                        <span>{referenceVerificationError}</span>
                      </p>
                    ) : null}
                  </div>
                </div>
              </section>
            </div>
          ) : null}
          <div
            className={`scessaai-image-composer rounded-[28px] border shadow-[0_5px_22px_rgba(0,0,0,0.065)] ${dark ? "border-white/[0.09] bg-[#18181b] text-neutral-100" : "border-[#e7e7e7] bg-white text-black"}`}
          >
            <div
              className="flex flex-col transition-[min-height] duration-300 ease-out"
              style={{
                minHeight: `${116 + Math.max(0, composerTextHeight - 40) + (templateReference ? 76 : 0)}px`,
              }}
              onPointerDown={(event) => {
                const target = event.target as HTMLElement;
                if (target.closest("button")) return;
                promptRef.current?.focus();
              }}
            >
              {/* PROMPT — 40px two-line start, smooth growth to a 100px five-line cap */}
              <div className="min-h-0 flex-1 px-5 pt-3">
                {templateReference && activeComposerTemplate ? (
                  <div className={`mb-3 flex min-w-0 items-center gap-3 rounded-[18px] border p-2 ${dark ? "border-white/[0.09] bg-white/[0.035]" : "border-black/[0.07] bg-neutral-50"}`} aria-label="Template and verified reference image attached">
                    <div className="flex shrink-0 items-center gap-1.5">
                      <div className="h-[48px] w-[48px] overflow-hidden rounded-[12px] border border-black/[0.06] dark:border-white/[0.08]">
                        <img src={activeComposerTemplate.image} alt="Selected template" className="h-full w-full object-cover" draggable={false} />
                      </div>
                      <div className="h-[48px] w-[48px] overflow-hidden rounded-[12px] border border-black/[0.06] dark:border-white/[0.08]">
                        <img src={templateReference.previewUrl} alt="Verified reference image" className="h-full w-full object-cover" draggable={false} />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                        <ShieldCheck size={13} className="shrink-0 text-emerald-600" />
                        <span className="truncate">Template + reference image</span>
                      </div>
                      <p className={`mt-1 truncate text-[11px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{activeComposerTemplate.name}</p>
                      <p className="mt-0.5 text-[10px] text-emerald-600">Reference image verified · {templateReference.width} × {templateReference.height}</p>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove template and reference image"
                      onClick={removeTemplateReference}
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${dark ? "text-neutral-400 hover:bg-white/[0.08] hover:text-white" : "text-neutral-500 hover:bg-black/[0.06] hover:text-black"}`}
                    ><X size={14} /></button>
                  </div>
                ) : null}
                <textarea
                  ref={promptRef}
                  value={imagePrompt}
                  onChange={(event) => setImagePrompt(event.target.value)}
                  onKeyDown={handleImagePromptKeyDown}
                  onWheel={(event) => {
                    // Keep wheel input on the prompt once it reaches its cap;
                    // do not let the surrounding Images workspace scroll instead.
                    event.stopPropagation();
                  }}
                  rows={2}
                  placeholder="Describe image"
                  aria-label="Describe image"
                  className={`block h-[40px] max-h-[100px] min-h-[40px] w-full resize-none overflow-y-auto overscroll-contain bg-transparent pr-2 text-[15px] leading-5 outline-none placeholder:text-neutral-400 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-[6px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full ${dark ? "text-neutral-100 placeholder:text-neutral-500 [&::-webkit-scrollbar-thumb]:bg-neutral-600" : "text-black [&::-webkit-scrollbar-thumb]:bg-neutral-300"} transition-[height] duration-200 ease-out` }
                />
              </div>

              {/* CONTROLS — same alignment, control sizes and gaps as Chat Screen */}
              <div className="flex shrink-0 items-center justify-between px-4 pb-3">
                {/* PLUS */}
                <div ref={plusMenuRef} className="relative">
                  <button
                    type="button"
                    aria-label="Add"
                    aria-haspopup="menu"
                    aria-expanded={plusMenuOpen}
                    onClick={() => {
                      setPlusMenuOpen((previous) => !previous);
                      setModelMenuOpen(false);
                    }}
                    className="group flex h-9 w-9 items-center justify-center bg-transparent transition-transform hover:scale-105 active:scale-95"
                  >
                    <Image
                      src="/icons/plus.svg"
                      alt=""
                      width={22}
                      height={22}
                      className={`h-[22px] w-[22px] object-contain ${dark ? "brightness-0 invert" : ""}`}
                    />
                  </button>

                  {/* Dedicated pickers: Photos accepts images; Files accepts any file. */}
                  <input
                    ref={photosInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    tabIndex={-1}
                    aria-label="Choose photos"
                    className="hidden"
                    onChange={(event) => {
                      handleSelectedFiles("photos", event.currentTarget.files);
                      event.currentTarget.value = "";
                    }}
                  />
                  <input
                    ref={filesInputRef}
                    type="file"
                    multiple
                    tabIndex={-1}
                    aria-label="Choose files"
                    className="hidden"
                    onChange={(event) => {
                      handleSelectedFiles("files", event.currentTarget.files);
                      event.currentTarget.value = "";
                    }}
                  />

                  {plusMenuOpen ? (
                    <div
                      role="menu"
                      aria-label="Add to image prompt"
                      className={`absolute bottom-[48px] left-0 z-[100] w-[220px] overflow-hidden rounded-[22px] border p-2 shadow-[0_10px_35px_rgba(0,0,0,0.09)] ${dark ? "border-white/[0.09] bg-[#202023] text-neutral-100" : "border-[#e7e7e7] bg-white text-black"}`}
                    >
                      {COMPOSER_PLUS_ITEMS.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            if (item.source === "photos") photosInputRef.current?.click();
                            else filesInputRef.current?.click();
                          }}
                          className={`group flex h-10 w-full items-center gap-3 rounded-full px-3 text-left text-[13px] transition-colors ${dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"}`}
                        >
                          <Image
                            src={item.icon}
                            alt=""
                            width={22}
                            height={22}
                            className={`h-[22px] w-[22px] object-contain ${dark ? "brightness-0 invert" : ""}`}
                          />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* IMAGE MODEL SELECTOR, MIC AND SHARED MULTIACTION BUTTON */}
                <div className="flex min-w-0 items-center gap-2">
                  <div ref={modelMenuRef} className="relative min-w-0">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={modelMenuOpen}
                      aria-label="Select image model"
                      onClick={() => {
                        setModelMenuOpen((value) => !value);
                        setPlusMenuOpen(false);
                      }}
                      className={`flex h-10 max-w-[190px] items-center gap-3 rounded-full border px-4 text-[13px] shadow-[0_2px_5px_rgba(0,0,0,0.045)] transition-all active:scale-[0.98] ${dark ? "border-white/[0.12] bg-[#18181b] hover:bg-white/[0.04] hover:shadow-[0_4px_12px_rgba(0,0,0,0.2)]" : "border-[#e7e7e7] bg-white hover:bg-[#fafafa] hover:shadow-[0_4px_12px_rgba(0,0,0,0.07)]"}`}
                    >
                      <span className="truncate">{selectedImageModel.name}</span>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`h-4 w-4 shrink-0 transition-transform ${modelMenuOpen ? "rotate-180" : ""}`} aria-hidden="true">
                        <polyline points="6,9 12,15 18,9" />
                      </svg>
                    </button>

                    {modelMenuOpen ? (
                      <div role="dialog" aria-label="Select image model" className={`absolute bottom-[48px] right-0 z-[100] flex max-h-[min(72vh,520px)] w-[min(340px,calc(100vw-32px))] flex-col overflow-hidden rounded-[24px] border p-2 shadow-[0_12px_40px_rgba(0,0,0,0.10)] ${dark ? "border-white/[0.09] bg-[#202023] text-neutral-100" : "border-[#e7e7e7] bg-white text-black"}`}>
                        <div className={`shrink-0 px-2 pb-2 pt-2 text-[12px] font-medium ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Image models</div>
                        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin]">
                          {(["ChatGPT", "Gemini"] as const).map((provider) => (
                            <section key={provider} className="mb-2">
                              <h3 className={`px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{provider}</h3>
                              {COMPOSER_IMAGE_MODELS.filter((model) => model.provider === provider).map((model) => {
                                const selected = selectedModel === model.id;
                                return (
                                  <button
                                    key={model.id}
                                    type="button"
                                    onClick={() => { setSelectedModel(model.id); setModelMenuOpen(false); }}
                                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"}`}
                                  >
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-[13px]">{model.name}</span>
                                      <span className={`mt-0.5 block text-[11px] leading-4 ${dark ? "text-neutral-500" : "text-neutral-400"}`}>{model.description}</span>
                                    </span>
                                    {selected ? <Check size={16} className="shrink-0" /> : null}
                                  </button>
                                );
                              })}
                            </section>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    aria-label={voiceActive ? "Stop speech to text" : "Speech to text"}
                    onClick={() => setVoiceActive((value) => !value)}
                    className="group flex h-9 w-9 shrink-0 items-center justify-center bg-transparent transition-transform hover:scale-105 active:scale-95"
                  >
                    <Image src="/icons/mic.svg" alt="" width={22} height={22} className={`h-[22px] w-[22px] object-contain ${dark ? "brightness-0 invert" : ""}`} />
                  </button>

                  <MultiactionButton
                    state={actionState}
                    onClick={handleImageComposerAction}
                    label={imagePrompt.trim() || selectedTemplateRecord || templateReference ? "Create image" : "Voice"}
                    accentColor={accentColor}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT-SIDE IMAGE GENERATION PANEL. It slides in from the workspace's
          right edge and sits above the gallery without changing its layout. */}
      {generationRequest && !generationPanelOpen ? (
        <button
          type="button"
          aria-label="Reopen image generation panel"
          onClick={openGenerationPanel}
          className={`scessaai-image-generation-reopen fixed z-[55] inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[12px] font-semibold shadow-[0_5px_22px_rgba(0,0,0,0.12)] transition-colors ${dark ? "border-white/[0.12] bg-[#202023] text-neutral-100 hover:bg-[#27272a]" : "border-[#e7e7e7] bg-white text-neutral-900 hover:bg-neutral-50"}`}
          style={{
            top: "16px",
            left: `${workspaceBounds.left + Math.max(12, workspaceBounds.width - 174)}px`,
          }}
        >
          <ImageIcon size={16} />
          View generation
        </button>
      ) : null}

      <aside
        aria-label="Image generation panel"
        aria-hidden={!generationPanelOpen}
        inert={!generationPanelOpen}
        className={`scessaai-image-generation-panel fixed z-[55] flex flex-col overflow-hidden rounded-[26px] border shadow-[-12px_10px_45px_rgba(0,0,0,0.14)] transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${generationPanelOpen ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-[calc(100%_+_28px)] opacity-0"} ${dark ? "border-white/[0.10] bg-[#18181b] text-neutral-100" : "border-[#e7e7e7] bg-white text-neutral-900"}`}
        style={{
          top: "12px",
          bottom: "12px",
          left: `${workspaceBounds.left + Math.max(12, workspaceBounds.width - Math.min(460, Math.max(280, workspaceBounds.width - 24)) - 16)}px`,
          width: `${Math.min(460, Math.max(280, workspaceBounds.width - 24))}px`,
          maxWidth: "calc(100vw - 24px)",
        }}
      >
        <div className={`flex shrink-0 items-center justify-between border-b px-5 py-4 ${dark ? "border-white/[0.08]" : "border-black/[0.06]"}`}>
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold tracking-[-0.02em]">Image generation</h2>
            <p className={`mt-0.5 text-[11px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>Your image workspace</p>
          </div>
          <button
            type="button"
            aria-label="Close image generation panel"
            onClick={() => setGenerationPanelOpen(false)}
            className={`ml-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${dark ? "text-neutral-400 hover:bg-white/[0.08] hover:text-white" : "text-neutral-500 hover:bg-black/[0.05] hover:text-black"}`}
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 [scrollbar-width:thin]">
          <div className={`flex min-h-[280px] items-center justify-center overflow-hidden rounded-[20px] border ${dark ? "border-white/[0.08] bg-[#101012]" : "border-black/[0.06] bg-neutral-50"}`}>
            {generationImageUrl ? (
              <img src={generationImageUrl} alt="Generated image" className="block max-h-full w-full object-contain" />
            ) : generationStatus === "error" ? (
              <div className="flex max-w-[280px] flex-col items-center px-6 py-12 text-center">
                <AlertCircle size={28} className={dark ? "text-red-300" : "text-red-500"} />
                <p className="mt-3 text-[13px] font-semibold">Image generation failed</p>
                <p className={`mt-1 text-[12px] leading-5 ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{generationError}</p>
              </div>
            ) : (
              <div className="flex max-w-[280px] flex-col items-center px-6 py-12 text-center">
                {generationStatus === "generating" ? (
                  <span className={`h-8 w-8 animate-spin rounded-full border-[3px] border-t-transparent ${dark ? "border-white/20 border-t-white" : "border-black/15 border-t-neutral-900"}`} />
                ) : (
                  <div className={`flex h-14 w-14 items-center justify-center rounded-[18px] ${dark ? "bg-white/[0.07] text-neutral-300" : "bg-white text-neutral-500 shadow-sm"}`}>
                    <ImageIcon size={25} strokeWidth={1.6} />
                  </div>
                )}
                <p className="mt-4 text-[13px] font-semibold">{generationStatus === "generating" ? "Creating your image" : "Your image will appear here"}</p>
                <p className={`mt-1 text-[12px] leading-5 ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
                  {generationStatus === "generating"
                    ? "The image service is processing your request."
                    : "The generation panel is ready. Your output will display here when the image service returns it."}
                </p>
              </div>
            )}
          </div>

          {generationRequest ? (
            <section className={`mt-4 rounded-[18px] border p-4 ${dark ? "border-white/[0.08] bg-white/[0.025]" : "border-black/[0.06] bg-white"}`}>
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[12px] font-semibold">Request details</h3>
                <span className={`max-w-[150px] truncate text-[10px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{generationRequest.modelName}</span>
              </div>
              {generationRequest.prompt ? (
                <p className={`mt-3 whitespace-pre-wrap break-words text-[12px] leading-5 ${dark ? "text-neutral-300" : "text-neutral-700"}`}>{generationRequest.prompt}</p>
              ) : (
                <p className={`mt-3 text-[12px] leading-5 ${dark ? "text-neutral-400" : "text-neutral-500"}`}>No additional prompt supplied.</p>
              )}
              {generationRequest.templateName ? (
                <div className={`mt-3 border-t pt-3 ${dark ? "border-white/[0.08]" : "border-black/[0.06]"}`}>
                  <p className="text-[12px] font-medium">{generationRequest.templateName}</p>
                  <p className={`mt-0.5 text-[11px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>{generationRequest.templateCategory}</p>
                </div>
              ) : null}
              {generationRequest.referenceImageName ? (
                <p className={`mt-3 truncate text-[11px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
                  Reference image: {generationRequest.referenceImageName}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
      </aside>
    </div>
  );
}