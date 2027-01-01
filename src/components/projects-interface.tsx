"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowUpRight,
  FolderKanban,
  Plus,
  Search,
  X,
} from "lucide-react";

const SIDEBAR_SVG = <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2.2" /><path d="M9 4v16" /></svg>;

type ProjectTheme = "light" | "dark";

type Project = {
  id: string;
  name: string;
  createdAt: number;
};

const PROJECTS_STORAGE_KEY = "scessaai-projects-v1";

function readProjectTheme(): ProjectTheme {
  if (typeof document === "undefined") return "light";

  const rootTheme = document.documentElement.getAttribute("data-scessaai-app-theme");
  if (rootTheme === "Dark") return "dark";
  if (rootTheme === "Light") return "light";

  const appRoot = document.querySelector<HTMLElement>(".scessaai-app-root");
  const appAppearance = appRoot?.getAttribute("data-scessaai-appearance");
  if (appAppearance === "dark" || appAppearance === "light") return appAppearance;

  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function ArcSpinner({ dark }: { dark: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3" role="status" aria-label="Creating project">
      <span
        className={`h-8 w-8 animate-spin rounded-full border-[3px] border-t-transparent ${
          dark ? "border-white/20 border-t-white" : "border-black/15 border-t-neutral-900"
        }`}
      />
      <span className={`text-[12px] ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
        Creating project
      </span>
    </div>
  );
}

function formatCreatedDate(timestamp: number) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(timestamp));
  } catch {
    return "Recently created";
  }
}

interface ProjectsInterfaceProps {
  onBack?: () => void;
  onOpenSidebar?: () => void;
}

export default function ProjectsInterface({ onOpenSidebar }: ProjectsInterfaceProps) {
  const [theme, setTheme] = useState<ProjectTheme>(() => readProjectTheme());
  const [projects, setProjects] = useState<Project[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [search, setSearch] = useState("");
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const projectNameInputRef = useRef<HTMLInputElement | null>(null);
  const creationTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const syncTheme = () => setTheme(readProjectTheme());
    syncTheme();

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-scessaai-app-theme", "class", "style"],
    });

    const appRoot = document.querySelector<HTMLElement>(".scessaai-app-root");
    if (appRoot) {
      observer.observe(appRoot, {
        attributes: true,
        attributeFilter: ["data-scessaai-appearance", "class", "style"],
      });
    }

    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    media?.addEventListener?.("change", syncTheme);

    return () => {
      observer.disconnect();
      media?.removeEventListener?.("change", syncTheme);
    };
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const validProjects = parsed.filter((item): item is Project =>
            Boolean(
              item &&
              typeof item === "object" &&
              typeof (item as Project).id === "string" &&
              typeof (item as Project).name === "string" &&
              typeof (item as Project).createdAt === "number",
            ),
          );
          setProjects(validProjects);
        }
      }
    } catch {
      // The empty state remains available when local browser storage is unavailable.
    } finally {
      setStorageReady(true);
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && createSheetOpen && !isCreatingProject) {
        setCreateSheetOpen(false);
        setProjectName("");
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [createSheetOpen, isCreatingProject]);

  useEffect(() => () => {
    if (creationTimerRef.current !== null) {
      window.clearTimeout(creationTimerRef.current);
    }
  }, []);

  const dark = theme === "dark";
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredProjects = useMemo(() => {
    if (!normalizedSearch) return projects;
    return projects.filter((project) =>
      project.name.toLocaleLowerCase().includes(normalizedSearch),
    );
  }, [normalizedSearch, projects]);

  const openCreateSheet = () => {
    setProjectName("");
    setCreateSheetOpen(true);
    window.setTimeout(() => projectNameInputRef.current?.focus(), 40);
  };

  const handleCreateProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = projectName.trim();
    if (!trimmedName || isCreatingProject) return;

    const createdProject: Project = {
      id: typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `project-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: trimmedName,
      createdAt: Date.now(),
    };

    setCreateSheetOpen(false);
    setProjectName("");
    setIsCreatingProject(true);

    creationTimerRef.current = window.setTimeout(() => {
      setProjects((current) => {
        const next = [createdProject, ...current];
        try {
          window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Keep the project in current-session state even if persistence is blocked.
        }
        return next;
      });
      setIsCreatingProject(false);
      creationTimerRef.current = null;
    }, 950);
  };

  return (
    <main
      data-scessaai-projects-theme={theme}
      className={`relative flex h-full min-h-0 w-full flex-col overflow-x-hidden overflow-y-auto transition-colors duration-200 ${
        dark ? "bg-[#09090b] text-neutral-100" : "bg-white text-neutral-900"
      }`}
    >
      <style jsx global>{`
        @media (max-width: 767px) {
          [data-scessaai-projects-theme], [data-scessaai-projects-theme] * { scrollbar-width:none !important; -ms-overflow-style:none !important; }
          [data-scessaai-projects-theme] *::-webkit-scrollbar { display:none !important; width:0 !important; height:0 !important; }
          [data-scessaai-projects-theme] [role="dialog"] {
            box-sizing: border-box !important;
            width: calc(100vw - 24px) !important;
            max-width: calc(100vw - 24px) !important;
            max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
            height: max-content !important;
            overflow-x: hidden !important;
            overflow-y: auto !important;
            overscroll-behavior: contain !important;
          }
          [data-scessaai-projects-theme] [role="presentation"] {
            position: fixed !important;
            inset: 0 !important;
            overflow-y: auto !important;
            padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom)) !important;
          }
        }
      `}</style>
      <div className="mx-auto flex min-h-full w-full max-w-[1440px] flex-1 flex-col px-4 pb-10 pt-8 max-sm:pt-8 sm:px-8 sm:pt-10 lg:px-10">
        <header className="flex shrink-0 items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            {onOpenSidebar ? (
              <button
                type="button"
                aria-label="Open navigation sidebar"
                onClick={onOpenSidebar}
                className={`scessaai-mobile-sidebar-trigger h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] border bg-transparent ${dark ? "border-white/15 text-neutral-100" : "border-black/15 text-neutral-800"}`}
              >
                {SIDEBAR_SVG}
              </button>
            ) : null}
            <h1 className="text-[25px] font-semibold tracking-[-0.045em] sm:text-[30px]">
              Projects
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
          {storageReady && projects.length > 0 && !isCreatingProject ? (
            <button
              type="button"
              onClick={openCreateSheet}
              className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-all duration-200 active:scale-[0.98] ${
                dark
                  ? "border-white/[0.12] bg-[#18181b] text-neutral-100 hover:border-white/20 hover:bg-[#202023]"
                  : "border-[#e7e7e7] bg-white text-neutral-900 hover:border-[#d4d4d4] hover:bg-[#fafafa]"
              }`}
            >
              <Plus size={16} strokeWidth={2} />
              Create New
            </button>
          ) : null}
          </div>
        </header>

        {!storageReady || isCreatingProject ? (
          <section className="flex flex-1 items-center justify-center py-16">
            <ArcSpinner dark={dark} />
          </section>
        ) : projects.length === 0 ? (
          <section aria-label="Create your first project" className="flex flex-1 items-center justify-center py-12">
            <button
              type="button"
              onClick={openCreateSheet}
              className={`group inline-flex min-h-[54px] items-center justify-center gap-2.5 rounded-full border px-6 text-[14px] font-semibold shadow-[0_2px_8px_rgba(0,0,0,0.035)] transition-all duration-200 active:scale-[0.98] ${
                dark
                  ? "border-white/[0.12] bg-[#18181b] text-neutral-100 hover:border-white/20 hover:bg-[#202023] hover:shadow-[0_5px_18px_rgba(0,0,0,0.22)]"
                  : "border-[#e7e7e7] bg-white text-neutral-900 hover:border-[#d4d4d4] hover:bg-[#fafafa] hover:shadow-[0_5px_18px_rgba(0,0,0,0.07)]"
              }`}
            >
              <span className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                dark
                  ? "bg-white/[0.09] text-neutral-100 group-hover:bg-white/[0.14]"
                  : "bg-neutral-100 text-neutral-900 group-hover:bg-neutral-200"
              }`}>
                <Plus size={17} strokeWidth={2} />
              </span>
              <span>Create New</span>
            </button>
          </section>
        ) : (
          <section aria-label="Your projects" className="mt-7 flex min-h-0 flex-1 flex-col">
            <label className={`flex h-[50px] w-full shrink-0 items-center gap-3 rounded-full border px-4 transition-colors ${
              dark
                ? "border-white/[0.12] bg-[#18181b] focus-within:border-white/25"
                : "border-[#e7e7e7] bg-white focus-within:border-neutral-400"
            }`}>
              <Search size={17} className={dark ? "text-neutral-400" : "text-neutral-500"} />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search projects"
                aria-label="Search projects"
                autoComplete="off"
                className={`h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-neutral-400 ${
                  dark ? "text-neutral-100" : "text-neutral-900"
                }`}
              />
              {search ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                    dark ? "text-neutral-400 hover:bg-white/[0.08]" : "text-neutral-500 hover:bg-black/[0.05]"
                  }`}
                >
                  <X size={16} />
                </button>
              ) : null}
            </label>

            {filteredProjects.length > 0 ? (
              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {filteredProjects.map((project) => (
                  <article
                    key={project.id}
                    className={`group flex min-h-[112px] min-w-0 items-center gap-4 rounded-[22px] border p-4 transition-colors ${
                      dark
                        ? "border-white/[0.09] bg-[#141417] hover:border-white/[0.16] hover:bg-[#18181b]"
                        : "border-black/[0.07] bg-white hover:border-black/[0.12] hover:bg-[#fafafa]"
                    }`}
                  >
                    <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[15px] ${
                      dark ? "bg-white/[0.07] text-neutral-300" : "bg-neutral-100 text-neutral-700"
                    }`}>
                      <FolderKanban size={22} strokeWidth={1.7} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-[14px] font-semibold">{project.name}</h2>
                      <p className={`mt-1 text-[11px] ${dark ? "text-neutral-500" : "text-neutral-500"}`}>
                        Created {formatCreatedDate(project.createdAt)}
                      </p>
                    </div>
                    <ArrowUpRight size={16} className={`shrink-0 opacity-0 transition-opacity group-hover:opacity-60 ${dark ? "text-neutral-400" : "text-neutral-500"}`} />
                  </article>
                ))}
              </div>
            ) : (
              <div className={`mt-6 rounded-[20px] border px-5 py-10 text-center text-[13px] ${
                dark ? "border-white/[0.08] text-neutral-400" : "border-black/[0.06] text-neutral-500"
              }`}>
                No projects found for “{search.trim()}”.
              </div>
            )}
          </section>
        )}
      </div>

      {createSheetOpen ? (
        <div
          className="fixed inset-0 z-[180] flex items-center justify-center overflow-y-auto bg-black/30 px-4 py-4 backdrop-blur-[3px] sm:py-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setCreateSheetOpen(false);
              setProjectName("");
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-project-title"
            className={`my-auto w-full max-w-[480px] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-[28px] border p-5 shadow-[0_24px_80px_rgba(0,0,0,0.18)] sm:p-7 ${
              dark
                ? "border-white/[0.10] bg-[#18181b] text-neutral-100"
                : "border-black/[0.08] bg-white text-neutral-900"
            }`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <h2 id="create-project-title" className="text-[19px] font-semibold tracking-[-0.03em]">
                  Create new project
                </h2>
                <p className={`mt-1.5 text-[12px] leading-5 ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
                  Enter a name for your project.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => {
                  setCreateSheetOpen(false);
                  setProjectName("");
                }}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                  dark ? "text-neutral-400 hover:bg-white/[0.08] hover:text-white" : "text-neutral-500 hover:bg-black/[0.05] hover:text-black"
                }`}
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleCreateProject}>
              <label htmlFor="new-project-name" className={`mb-2 block text-[12px] font-medium ${dark ? "text-neutral-300" : "text-neutral-700"}`}>
                Project name
              </label>
              <input
                ref={projectNameInputRef}
                id="new-project-name"
                type="text"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="Project name"
                maxLength={80}
                autoComplete="off"
                className={`h-12 w-full rounded-[14px] border px-4 text-[13px] outline-none transition-colors ${
                  dark
                    ? "border-white/[0.12] bg-[#09090b] text-neutral-100 placeholder:text-neutral-500 focus:border-white/30"
                    : "border-[#e7e7e7] bg-white text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400"
                }`}
              />

              <div className="mt-6">
                <button
                  type="submit"
                  disabled={!projectName.trim()}
                  className={`inline-flex h-11 w-full items-center justify-center rounded-full px-5 text-[13px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                    dark ? "bg-white text-neutral-950 hover:bg-neutral-200" : "bg-neutral-900 text-white hover:bg-neutral-700"
                  }`}
                >
                  Create
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}