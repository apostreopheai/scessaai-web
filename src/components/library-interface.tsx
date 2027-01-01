"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Search, X } from "lucide-react";
import TrashInterface from "./trash-interface";

const SIDEBAR_SVG = <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2.2" /><path d="M9 4v16" /></svg>;

type LibraryDropdown = "filters" | "more" | null;
type LibraryFilterOption = "Latest" | "By name" | "By size" | "Favourite" | "Uploaded";

type LibraryCategory =
  | "All"
  | "Images"
  | "Folders"
  | "Documents"
  | "Audio"
  | "Video"
  | "Files"
  | "Others";

const LIBRARY_CATEGORIES: LibraryCategory[] = [
  "All",
  "Images",
  "Folders",
  "Documents",
  "Audio",
  "Video",
  "Files",
  "Others",
];

interface LibraryInterfaceProps {
  /** Optional close handler, matching the Plugins interface shell contract. */
  onBack?: () => void;
  /** Opens the main application navigation drawer on mobile. */
  onOpenSidebar?: () => void;
  /** Opens the existing Settings sheet directly on its Storage section. */
  onOpenStorageSettings?: () => void;
}


const LIBRARY_LAYOUT_CSS = String.raw`
.scessaai-library-root {
  container-name: library-workspace;
  container-type: inline-size;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  --library-background: var(--background, #f7f7f7);
  --library-surface: #ffffff;
  --library-surface-hover: #f5f5f5;
  --library-border: rgba(23, 23, 23, 0.16);
  --library-text: var(--foreground, #171717);
  --library-muted: var(--muted-foreground, #737373);
  --library-selected-surface: #ffffff;
  --library-selected-border: #c7c7c7;
  --library-toolbar-icon-color: #858585;
  background-color: var(--library-background);
  color: var(--library-text);
}
:root[data-scessaai-app-theme="Dark"] .scessaai-library-root {
  --library-background: #09090b;
  --library-surface: #18181b;
  --library-surface-hover: #27272a;
  --library-border: rgba(244, 244, 245, 0.48);
  --library-text: #f4f4f5;
  --library-muted: #a1a1aa;
  --library-selected-surface: #27272a;
  --library-selected-border: #71717a;
  --library-toolbar-icon-color: #a1a1aa;
}
:root[data-scessaai-app-theme="Light"] .scessaai-library-root {
  --library-background: #ffffff;
  --library-surface: #ffffff;
  --library-surface-hover: #f5f5f5;
  --library-border: rgba(23, 23, 23, 0.16);
  --library-text: #171717;
  --library-muted: #737373;
  --library-selected-surface: #ffffff;
  --library-selected-border: #c7c7c7;
  --library-toolbar-icon-color: #858585;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-scessaai-app-theme]) .scessaai-library-root {
    --library-background: #09090b;
    --library-surface: #18181b;
    --library-surface-hover: #27272a;
    --library-border: rgba(244, 244, 245, 0.48);
    --library-text: #f4f4f5;
    --library-muted: #a1a1aa;
    --library-selected-surface: #27272a;
    --library-selected-border: #71717a;
    --library-toolbar-icon-color: #a1a1aa;
  }
}
.scessaai-library-root,
.scessaai-library-root * {
  box-sizing: border-box;
}
.scessaai-library-root .library-search-sticky {
  background-color: var(--library-background) !important;
}
.scessaai-library-root .library-search-field {
  background-color: var(--library-surface) !important;
  border-color: var(--library-border) !important;
  color: var(--library-text) !important;
}
.scessaai-library-root .library-search-field input {
  color: var(--library-text) !important;
}
.scessaai-library-root .library-search-field input::placeholder {
  color: var(--library-muted) !important;
}
.scessaai-library-root .library-category-indicator {
  background-color: var(--library-selected-surface) !important;
  border-color: var(--library-selected-border) !important;
}
.scessaai-library-root .library-category-button {
  color: var(--library-text) !important;
}
.scessaai-library-root .library-category-button:hover:not([aria-pressed="true"]) {
  background-color: var(--library-surface-hover) !important;
}
.scessaai-library-root .library-category-button[aria-pressed="true"],
.scessaai-library-root .library-category-button[aria-pressed="true"]:hover,
.scessaai-library-root .library-category-button[aria-pressed="true"]:focus {
  background-color: transparent !important;
  outline: none;
}
.scessaai-library-root .library-action-button {
  background-color: var(--library-surface) !important;
  width: 36px !important;
  height: 36px !important;
  min-width: 36px;
  min-height: 36px;
  border-color: var(--library-border) !important;
  color: var(--library-toolbar-icon-color) !important;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.045);
}
.scessaai-library-root .library-action-button:hover,
.scessaai-library-root .library-action-button[aria-pressed="true"] {
  background-color: var(--library-surface-hover) !important;
}
.scessaai-library-root .library-toolbar-icon {
  display: block;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  background-color: currentColor;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: contain;
  mask-size: contain;
}
.scessaai-library-root .library-empty-state {
  background-color: var(--library-surface) !important;
  border-color: var(--library-border) !important;
  color: var(--library-text) !important;
}
.scessaai-library-root .library-muted-text {
  color: var(--library-muted) !important;
}
.scessaai-library-root .library-bottom-fade {
  background: linear-gradient(to bottom, color-mix(in srgb, var(--library-background) 82%, transparent), transparent);
}
.scessaai-library-root .library-workspace-scroll {
  min-height: 0;
  min-width: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-x: none;
  overscroll-behavior-y: contain;
  scrollbar-gutter: stable;
  -webkit-overflow-scrolling: touch;
  scroll-padding-top: 132px;
}
.scessaai-library-root .library-category-nav {
  position: relative;
  isolation: isolate;
  flex: 1 1 auto;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.scessaai-library-root .library-category-nav::-webkit-scrollbar {
  display: none;
}
.scessaai-library-root .library-toolbar-actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
}
.scessaai-library-root .library-menu-popover {
  position: absolute;
  top: calc(100% + 8px);
  z-index: 80;
  min-width: 184px;
  padding: 7px;
  border: 1px solid var(--library-border);
  border-radius: 16px;
  background: var(--library-surface);
  color: var(--library-text);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.16);
}
.scessaai-library-root .library-menu-heading {
  padding: 7px 10px 8px;
  color: var(--library-muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.scessaai-library-root .library-menu-item {
  display: flex;
  width: 100%;
  min-height: 36px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border: 0;
  border-radius: 10px;
  padding: 7px 10px;
  background: transparent;
  color: var(--library-text);
  text-align: left;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.scessaai-library-root .library-menu-item:hover,
.scessaai-library-root .library-menu-item:focus-visible {
  outline: none;
  background: var(--library-surface-hover);
}
.scessaai-library-root .library-menu-item[aria-checked="true"] {
  background: var(--library-surface-hover);
}
.scessaai-library-root .library-menu-check {
  color: var(--library-toolbar-icon-color);
  font-size: 13px;
  font-weight: 700;
}
.scessaai-library-root .library-category-indicator {
  position: absolute;
  z-index: 0;
  top: 0;
  left: 0;
  height: 36px;
  border: 1px solid var(--library-selected-border);
  border-radius: 9999px;
  background: var(--library-selected-surface);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.075);
  pointer-events: none;
  transition: none !important;
  will-change: auto;
}
.scessaai-library-root .library-workspace-content {
  min-height: 100%;
  min-width: 0;
  max-width: 100%;
}
.scessaai-library-root .library-search-sticky {
  position: sticky;
  top: 0;
  z-index: 30;
  isolation: isolate;
  box-shadow: 0 8px 18px -18px rgba(0, 0, 0, 0.38);
}

/* Match Plugins' workspace-width breakpoints, not just the browser viewport. */
@container library-workspace (max-width: 759px) {
  .scessaai-library-root .library-workspace-content {
    max-width: none;
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .scessaai-library-root .library-search-sticky {
    margin-right: -20px !important;
    margin-left: -20px !important;
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
}

@container library-workspace (max-width: 520px) {
  .scessaai-library-root .library-workspace-content {
    padding: 20px 14px 32px !important;
  }
  .scessaai-library-root .library-category-toolbar-row {
    flex-wrap: wrap;
    align-items: center;
  }
  .scessaai-library-root .library-category-nav {
    flex: 1 1 100%;
    width: 100%;
    max-width: 100%;
  }
  .scessaai-library-root .library-toolbar-actions {
    margin-left: auto;
    max-width: 100%;
  }
  .scessaai-library-root .library-search-sticky {
    margin-right: -14px !important;
    margin-left: -14px !important;
    padding-right: 14px !important;
    padding-left: 14px !important;
  }
  .scessaai-library-root .library-page-title {
    font-size: 23px !important;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
}

@container library-workspace (max-width: 360px) {
  .scessaai-library-root .library-category-toolbar-row {
    row-gap: 8px !important;
  }
  .scessaai-library-root .library-toolbar-actions {
    gap: 4px !important;
  }
  .scessaai-library-root .library-workspace-content {
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .scessaai-library-root .library-search-sticky {
    margin-right: -10px !important;
    margin-left: -10px !important;
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .scessaai-library-root .library-page-title {
    font-size: 21px !important;
  }
  .scessaai-library-root .library-action-button {
    width: 36px !important;
    height: 36px !important;
  }
  .scessaai-library-root .library-toolbar-row {
    gap: 8px !important;
  }
  .scessaai-library-root .library-category-toolbar-row {
    gap: 6px !important;
  }
  .scessaai-library-root .library-toolbar-actions {
    gap: 4px !important;
  }
  .scessaai-library-root .library-search-field {
    gap: 5px;
    padding-right: 8px;
    padding-left: 10px;
  }
}
`;

function getEmptyMessage(category: LibraryCategory, query: string): string {
  const normalizedQuery = query.trim();
  if (normalizedQuery) return `No files found for “${normalizedQuery}”.`;
  if (category !== "All") return `No ${category.toLowerCase()} in your library yet.`;
  return "Your library is empty";
}

export default function LibraryInterface({ onOpenSidebar, onOpenStorageSettings }: LibraryInterfaceProps) {
  const [activeCategory, setActiveCategory] = useState<LibraryCategory>("All");
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [activeFilter, setActiveFilter] = useState<LibraryFilterOption>("Latest");
  const [openDropdown, setOpenDropdown] = useState<LibraryDropdown>(null);
  const [showTrash, setShowTrash] = useState(false);
  const toolbarRowRef = useRef<HTMLDivElement | null>(null);
  const categoryNavRef = useRef<HTMLElement | null>(null);
  const categoryButtonRefs = useRef<Partial<Record<LibraryCategory, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const selectedButton = categoryButtonRefs.current[activeCategory];
      if (!selectedButton) return;

      const nav = categoryNavRef.current;
      const nextPosition = {
        left: selectedButton.offsetLeft,
        width: selectedButton.offsetWidth,
      };

      setIndicator(nextPosition);

      // Keep the selected pill visible when keyboard or programmatic selection changes.
      if (nav) {
        const buttonLeft = selectedButton.offsetLeft;
        const buttonRight = buttonLeft + selectedButton.offsetWidth;
        if (buttonLeft < nav.scrollLeft) {
          nav.scrollTo({ left: buttonLeft, behavior: "smooth" });
        } else if (buttonRight > nav.scrollLeft + nav.clientWidth) {
          nav.scrollTo({ left: buttonRight - nav.clientWidth, behavior: "smooth" });
        }
      }
    };

    updateIndicator();
    const nav = categoryNavRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const selectedButton = categoryButtonRefs.current[activeCategory];
      if (!selectedButton) return;
      setIndicator({
        left: selectedButton.offsetLeft,
        width: selectedButton.offsetWidth,
      });
    });
    observer.observe(nav);
    const selectedButton = categoryButtonRefs.current[activeCategory];
    if (selectedButton) observer.observe(selectedButton);
    return () => observer.disconnect();
  }, [activeCategory]);

  useEffect(() => {
    if (!openDropdown) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !toolbarRowRef.current?.contains(target)) {
        setOpenDropdown(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenDropdown(null);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openDropdown]);

  const isFiltering = activeCategory !== "All" || query.trim().length > 0;
  const emptyMessage = useMemo(
    () => getEmptyMessage(activeCategory, query),
    [activeCategory, query],
  );

  const clearFilters = () => {
    setActiveCategory("All");
    setQuery("");
  };

  if (showTrash) {
    return (
      <TrashInterface
        onBack={() => setShowTrash(false)}
        onOpenSidebar={onOpenSidebar}
      />
    );
  }

  return (
    <main className="scessaai-library-root relative flex h-full min-h-0 w-full min-w-0 select-none flex-col overflow-hidden bg-[var(--library-background)] text-[var(--library-text)]">
      <style>{LIBRARY_LAYOUT_CSS}</style>
      <style jsx global>{`
        @media (max-width: 767px) {
          .scessaai-library-root .library-menu-popover {
            position: fixed !important;
            left: auto !important;
            right: 12px !important;
            top: auto !important;
            bottom: calc(82px + env(safe-area-inset-bottom)) !important;
            width: max-content !important;
            min-width: 184px !important;
            max-width: calc(100vw - 24px) !important;
            height: max-content !important;
            max-height: min(54dvh, calc(100dvh - 110px - env(safe-area-inset-top) - env(safe-area-inset-bottom))) !important;
            margin: 0 !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
            box-sizing: border-box !important;
            z-index: 150 !important;
          }
          .scessaai-library-root .library-menu-item { flex: 0 0 auto !important; min-height: 40px !important; height: auto !important; white-space: nowrap !important; }
        }
      `}</style>
      <div className="library-workspace-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:#b8b8b8_transparent] [&::-webkit-scrollbar]:w-[6px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#b8b8b8] [&::-webkit-scrollbar-thumb]:hover:bg-[#999999]">
        <div className="library-workspace-content mx-auto min-h-full w-full max-w-[1120px] min-w-0 px-8 pb-12 pt-6 max-sm:px-4 max-sm:pb-10 max-sm:pt-5">
          <header className="flex items-start justify-between gap-4 pb-3">
            <div className="flex min-w-0 items-start gap-3">
              {onOpenSidebar ? (
                <button
                  type="button"
                  aria-label="Open navigation sidebar"
                  onClick={onOpenSidebar}
                  className="scessaai-mobile-sidebar-trigger mt-0.5 h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--library-border)] bg-[var(--library-surface)] text-[var(--library-text)]"
                >
                  {SIDEBAR_SVG}
                </button>
              ) : null}
              <div className="min-w-0">
                <h1 className="library-page-title min-w-0 text-[27px] font-semibold tracking-[0.01em] max-sm:text-[24px]">
                  Library
                </h1>
                <p className="mt-2.5 max-w-[620px] text-[15px] leading-6 text-[var(--library-muted)]">
                  Access and manage your uploaded and saved files in one place.
                </p>
              </div>
            </div>

          </header>

          <div className="library-search-sticky -mx-8 mt-4 bg-[var(--library-background)]/95 px-8 pb-4 pt-2 backdrop-blur-xl max-sm:-mx-4 max-sm:px-4">
            <div className="library-toolbar-row flex w-full min-w-0 flex-col items-stretch gap-2">
              <div className="library-search-field flex h-[52px] w-full min-w-0 items-center gap-2 rounded-full border border-[var(--library-border)] bg-[var(--library-surface)] px-3 pl-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)] transition-all duration-200 focus-within:border-[var(--foreground,#171717)]/25 focus-within:shadow-[0_0_0_3px_rgba(128,128,128,0.06)]">
                <Search className="h-[17px] w-[17px] shrink-0 text-[var(--library-muted)]" strokeWidth={1.9} />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search your library"
                  aria-label="Search your library"
                  autoComplete="off"
                  className="select-text h-full min-w-0 flex-1 appearance-none bg-transparent px-1 text-[13px] text-[var(--library-text)] outline-none placeholder:text-[var(--library-muted)]"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--library-muted)] transition-colors hover:bg-[var(--library-background)] hover:text-[var(--library-text)]"
                  >
                    <X className="h-4 w-4" strokeWidth={1.8} />
                  </button>
                )}
              </div>

              <div ref={toolbarRowRef} className="library-category-toolbar-row flex w-full min-w-0 items-center gap-2">
                <nav
                  ref={categoryNavRef}
                  aria-label="Library file categories"
                  className="library-category-nav flex min-w-0 items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none]"
                >
                  {indicator && (
                    <span
                      aria-hidden="true"
                      className="library-category-indicator"
                      style={{
                        left: indicator.left,
                        width: indicator.width,
                      }}
                    />
                  )}
                  {LIBRARY_CATEGORIES.map((label) => {
                    const selected = activeCategory === label;
                    return (
                      <button
                        key={label}
                        ref={(element) => { categoryButtonRefs.current[label] = element; }}
                        type="button"
                        onClick={(event) => {
                          const button = event.currentTarget;
                          setIndicator({ left: button.offsetLeft, width: button.offsetWidth });
                          setActiveCategory(label);
                        }}
                        aria-pressed={selected}
                        className={[
                          "library-category-button relative z-[1] inline-flex h-9 shrink-0 items-center rounded-full border border-transparent bg-transparent px-4 text-[12px] font-medium transition-none active:scale-[0.98]",
                          selected ? "" : "hover:bg-[var(--library-surface-hover)]",
                        ].join(" ")}
                      >
                        {label}
                      </button>
                    );
                  })}
                </nav>

                <div className="library-toolbar-actions">
                  <div className="relative">
                    <button
                      type="button"
                      aria-label="Filters"
                      title="Filters"
                      aria-haspopup="menu"
                      aria-expanded={openDropdown === "filters"}
                      onClick={() => setOpenDropdown((current) => current === "filters" ? null : "filters")}
                      className="library-action-button inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors active:scale-[0.97]"
                    >
                      <span
                        aria-hidden="true"
                        className="library-toolbar-icon"
                        style={{ WebkitMaskImage: "url('/icons/filters.svg')", maskImage: "url('/icons/filters.svg')" }}
                      />
                    </button>
                    {openDropdown === "filters" && (
                      <div className="library-menu-popover left-0" role="menu" aria-label="Library filters">
                        <div className="library-menu-heading">Sort and filter</div>
                        {(["Latest", "By name", "By size", "Favourite", "Uploaded"] as LibraryFilterOption[]).map((option) => (
                          <button
                            key={option}
                            type="button"
                            role="menuitemradio"
                            aria-checked={activeFilter === option}
                            onClick={() => {
                              setActiveFilter(option);
                              setOpenDropdown(null);
                            }}
                            className="library-menu-item"
                          >
                            <span>{option}</span>
                            {activeFilter === option && <span className="library-menu-check" aria-hidden="true">✓</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="Grid view"
                    title="Grid view"
                    aria-pressed={viewMode === "grid"}
                    onClick={() => setViewMode("grid")}
                    className="library-action-button inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors active:scale-[0.97]"
                  >
                    <span
                      aria-hidden="true"
                      className="library-toolbar-icon"
                      style={{ WebkitMaskImage: "url('/icons/grid.svg')", maskImage: "url('/icons/grid.svg')" }}
                    />
                  </button>
                  <button
                    type="button"
                    aria-label="List view"
                    title="List view"
                    aria-pressed={viewMode === "list"}
                    onClick={() => setViewMode("list")}
                    className="library-action-button inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors active:scale-[0.97]"
                  >
                    <span
                      aria-hidden="true"
                      className="library-toolbar-icon"
                      style={{ WebkitMaskImage: "url('/icons/list.svg')", maskImage: "url('/icons/list.svg')" }}
                    />
                  </button>
                  <div className="relative">
                    <button
                      type="button"
                      aria-label="More library options"
                      title="More options"
                      aria-haspopup="menu"
                      aria-expanded={openDropdown === "more"}
                      onClick={() => setOpenDropdown((current) => current === "more" ? null : "more")}
                      className="library-action-button inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors active:scale-[0.97]"
                    >
                      <span
                        aria-hidden="true"
                        className="library-toolbar-icon"
                        style={{ WebkitMaskImage: "url('/icons/dots.svg')", maskImage: "url('/icons/dots.svg')" }}
                      />
                    </button>
                    {openDropdown === "more" && (
                      <div className="library-menu-popover right-0" role="menu" aria-label="More library options">
                        <div className="library-menu-heading">Library</div>
                        {(["Upload", "Storage", "Trash"] as const).map((item) => (
                          <button
                            key={item}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenDropdown(null);
                              if (item === "Trash") setShowTrash(true);
                              if (item === "Storage") onOpenStorageSettings?.();
                            }}
                            className="library-menu-item"
                          >
                            <span>{item}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div
              aria-hidden="true"
              className="library-bottom-fade pointer-events-none absolute inset-x-0 top-full h-5"
            />
          </div>

          <section className="mt-5" aria-live="polite" aria-label="Library files">
            <div className="mb-4 flex min-h-8 items-center justify-between gap-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.02em]">
                {activeCategory === "All" ? "Your files" : activeCategory}
              </h2>
              {isFiltering && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="shrink-0 text-[11px] font-medium text-[var(--scessaai-accent,#2563eb)] transition-opacity hover:opacity-75"
                >
                  Clear filters
                </button>
              )}
            </div>

            <div className="library-empty-state flex min-h-[260px] flex-col items-center justify-center rounded-[20px] border border-dashed px-6 py-12 text-center">
              <div className="mb-4 flex h-[58px] w-[58px] items-center justify-center rounded-[18px] bg-[var(--scessaai-accent,#2563eb)]/[0.09]">
                <FolderOpen
                  className="h-[27px] w-[27px] text-[var(--scessaai-accent,#2563eb)]"
                  strokeWidth={1.6}
                />
              </div>
              <h3 className="text-[15px] font-semibold">{emptyMessage}</h3>
              <p className="mt-2 max-w-[410px] text-[12px] leading-6 text-[var(--library-muted)]">
                Files you upload or save from your conversations will appear here, ready to find and access whenever you need them.
              </p>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}