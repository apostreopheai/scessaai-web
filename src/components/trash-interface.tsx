"use client";

import { useEffect, useMemo, useState } from "react";
import ScessaLogoLoader from "@/components/scessaai-logo-loader";
import {
  File,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  ChevronRight,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";

export type TrashItem = {
  id: string;
  name: string;
  /** Optional type label shown below the file name. */
  type?: string;
  /** Optional preformatted size, for example "2.4 MB". */
  size?: string;
  /** ISO date string or another date value accepted by Date. */
  deletedAt: string;
  /** Optional MIME type or extension, used to choose a small file icon. */
  mimeType?: string;
  /** Set true for folders. */
  isFolder?: boolean;
};

interface TrashInterfaceProps {
  onBack?: () => void;
  onOpenSidebar?: () => void;
  items?: TrashItem[];
  onRestore?: (item: TrashItem) => void;
  onDeletePermanently?: (item: TrashItem) => void;
  onRestoreAll?: (items: TrashItem[]) => void;
  onEmptyTrash?: (items: TrashItem[]) => void;
}

const TRASH_CSS = String.raw`
.scessaai-trash-root {
  container-name: library-workspace;
  container-type: inline-size;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  height: 100%;
  --trash-background: #ffffff;
  --trash-surface: #ffffff;
  --trash-surface-soft: #f7f7f7;
  --trash-surface-hover: #f3f3f3;
  --trash-border: rgba(23, 23, 23, 0.16);
  --trash-text: #171717;
  --trash-muted: #737373;
  --trash-danger: #dc2626;
  background: var(--trash-background);
  color: var(--trash-text);
}
:root[data-scessaai-app-theme="Dark"] .scessaai-trash-root {
  --trash-background: #09090b;
  --trash-surface: #18181b;
  --trash-surface-soft: #111113;
  --trash-surface-hover: #27272a;
  --trash-border: rgba(244, 244, 245, 0.38);
  --trash-text: #f4f4f5;
  --trash-muted: #a1a1aa;
  --trash-danger: #f87171;
}
:root[data-scessaai-app-theme="Light"] .scessaai-trash-root {
  --trash-background: #ffffff;
  --trash-surface: #ffffff;
  --trash-surface-soft: #f7f7f7;
  --trash-surface-hover: #f3f3f3;
  --trash-border: rgba(23, 23, 23, 0.16);
  --trash-text: #171717;
  --trash-muted: #737373;
  --trash-danger: #dc2626;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-scessaai-app-theme]) .scessaai-trash-root {
    --trash-background: #09090b;
    --trash-surface: #18181b;
    --trash-surface-soft: #111113;
    --trash-surface-hover: #27272a;
    --trash-border: rgba(244, 244, 245, 0.38);
    --trash-text: #f4f4f5;
    --trash-muted: #a1a1aa;
    --trash-danger: #f87171;
  }
}
.scessaai-trash-root,
.scessaai-trash-root * { box-sizing: border-box; }
.scessaai-trash-root .trash-search {
  background: var(--trash-surface) !important;
  border-color: var(--trash-border) !important;
  color: var(--trash-text) !important;
}
.scessaai-trash-root .trash-search input { color: var(--trash-text) !important; }
.scessaai-trash-root .trash-search input::placeholder { color: var(--trash-muted) !important; }
.scessaai-trash-root .trash-item-row {
  border-color: var(--trash-border) !important;
  background: var(--trash-surface) !important;
  color: var(--trash-text) !important;
}
.scessaai-trash-root .trash-item-row:hover { background: var(--trash-surface-hover) !important; }
.scessaai-trash-root .trash-muted { color: var(--trash-muted) !important; }
.scessaai-trash-root .trash-outline-button {
  border: 1px solid var(--trash-border);
  background: var(--trash-surface);
  color: var(--trash-text);
}
.scessaai-trash-root .trash-outline-button:hover { background: var(--trash-surface-hover); }
.scessaai-trash-root .trash-danger-button {
  border: 1px solid color-mix(in srgb, var(--trash-danger) 34%, transparent);
  background: color-mix(in srgb, var(--trash-danger) 9%, var(--trash-surface));
  color: var(--trash-danger);
}
.scessaai-trash-root .trash-danger-button:hover {
  background: color-mix(in srgb, var(--trash-danger) 15%, var(--trash-surface));
}
.scessaai-trash-root .trash-mobile-sidebar-trigger {
  border: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  color: var(--trash-text) !important;
}
.scessaai-trash-root .trash-confirm-panel {
  border: 1px solid var(--trash-border);
  background: var(--trash-surface);
  color: var(--trash-text);
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.22);
}
.scessaai-trash-root .trash-workspace-scroll {
  width: 100%;
  flex: 1 1 0%;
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
.scessaai-trash-root .trash-workspace-content {
  width: 100%;
  min-height: 100%;
  min-width: 0;
  max-width: 100%;
  margin-inline: auto;
}
.scessaai-trash-root .trash-table-header {
  display: none;
}
.scessaai-trash-root .trash-item-row {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  align-items: stretch;
  gap: 12px;
  padding-right: 16px;
  padding-left: 16px;
}
.scessaai-trash-root .trash-item-row > * {
  min-width: 0;
}
.scessaai-trash-root .trash-field-label {
  display: inline;
}

/* Layout follows the available ChatScreen workspace width, just like Library.
   This keeps Trash responsive when the sidebar opens or closes. */
@container library-workspace (min-width: 760px) {
  .scessaai-trash-root .trash-table-header {
    display: grid;
  }
  .scessaai-trash-root .trash-item-row {
    grid-template-columns: minmax(0, 1fr) 150px 100px 160px;
    align-items: center;
    gap: 16px;
    padding-right: 20px;
    padding-left: 20px;
  }
  .scessaai-trash-root .trash-field-label {
    display: none;
  }
}
@container library-workspace (max-width: 759px) {
  .scessaai-trash-root .trash-workspace-content {
    max-width: none;
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
}
@container library-workspace (max-width: 520px) {
  .scessaai-trash-root .trash-workspace-content {
    padding: 18px 14px 32px !important;
  }
  .scessaai-trash-root .trash-page-title {
    font-size: 23px !important;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .scessaai-trash-root .trash-header-actions {
    width: 100%;
  }
  .scessaai-trash-root .trash-header-actions button {
    flex: 1 1 auto;
  }
  .scessaai-trash-root .trash-search {
    min-width: 0;
    width: 100%;
  }
}
@container library-workspace (max-width: 360px) {
  .scessaai-trash-root .trash-workspace-content {
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .scessaai-trash-root .trash-page-title {
    font-size: 21px !important;
  }
  .scessaai-trash-root .trash-header-actions {
    gap: 6px;
  }
  .scessaai-trash-root .trash-header-actions button {
    padding-right: 10px;
    padding-left: 10px;
  }
}
`;

function getFileIcon(item: TrashItem) {
  if (item.isFolder) return Folder;
  const value = `${item.mimeType ?? ""} ${item.type ?? ""} ${item.name}`.toLowerCase();
  if (value.includes("image") || /\.(png|jpe?g|gif|webp|svg|heic)$/i.test(item.name)) return FileImage;
  if (value.includes("audio") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(item.name)) return FileAudio;
  if (value.includes("video") || /\.(mp4|mov|mkv|webm|avi)$/i.test(item.name)) return FileVideo;
  if (value.includes("pdf") || value.includes("document") || /\.(pdf|docx?|txt|rtf)$/i.test(item.name)) return FileText;
  return File;
}

function formatDeletedDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

const SIDEBAR_SVG = <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2.2" /><path d="M9 4v16" /></svg>;

export default function TrashInterface({
  onBack,
  onOpenSidebar,
  items = [],
  onRestore,
  onDeletePermanently,
  onRestoreAll,
  onEmptyTrash,
}: TrashInterfaceProps) {
  const [query, setQuery] = useState("");
  const [openingLoaderVisible, setOpeningLoaderVisible] = useState(true);
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setOpeningLoaderVisible(false), 380);
    return () => window.clearTimeout(timer);
  }, []);
  const [pendingDelete, setPendingDelete] = useState<TrashItem | null>(null);

  const visibleItems = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return items;
    return items.filter((item) =>
      `${item.name} ${item.type ?? ""} ${item.mimeType ?? ""}`.toLocaleLowerCase().includes(normalized),
    );
  }, [items, query]);

  const showConfirm = confirmEmpty || Boolean(pendingDelete);

  return (
    <main className="scessaai-trash-root relative flex h-full min-h-0 w-full min-w-0 select-none flex-col overflow-hidden">
      <style>{TRASH_CSS}</style>
      <style jsx global>{`
        @media (max-width: 767px) {
          .scessaai-trash-root, .scessaai-trash-root * { scrollbar-width:none !important; -ms-overflow-style:none !important; }
          .scessaai-trash-root *::-webkit-scrollbar { display:none !important; width:0 !important; height:0 !important; }
        }
      `}</style>
      <div className="trash-workspace-scroll min-h-0 flex-1">
        <div className="trash-workspace-content mx-auto min-h-full w-full max-w-[1120px] min-w-0 px-8 pb-12 pt-6 max-sm:px-4 max-sm:pb-10 max-sm:pt-5">
          <header className="pb-3">
            <nav aria-label="Breadcrumb" className="mb-3 min-w-0">
              <ol className="flex min-w-0 items-center gap-2 text-[12px] leading-5">
                <li className="shrink-0">
                  {onBack ? (
                    <button
                      type="button"
                      onClick={onBack}
                      aria-label="Back to Library"
                      className="trash-muted transition-colors hover:opacity-80"
                    >
                      Library
                    </button>
                  ) : (
                    <span className="trash-muted">Library</span>
                  )}
                </li>
                <li aria-hidden="true" className="trash-muted shrink-0">
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.8} />
                </li>
                <li aria-current="page" className="min-w-0 truncate font-medium text-[var(--trash-text)]">Trash</li>
              </ol>
            </nav>
            <div className="flex min-w-0 items-center gap-2">
              {onOpenSidebar ? (
                <button
                  type="button"
                  aria-label="Open navigation sidebar"
                  onClick={onOpenSidebar}
                  className="scessaai-mobile-sidebar-trigger trash-mobile-sidebar-trigger h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--trash-text)] transition-opacity hover:opacity-70 active:scale-95"
                >
                  {SIDEBAR_SVG}
                </button>
              ) : null}
              <h1 className="trash-page-title min-w-0 truncate text-[27px] font-semibold tracking-[-0.035em] max-sm:text-[24px]">Trash</h1>
            </div>
            <p className="trash-muted mt-2.5 max-w-[620px] text-[15px] leading-6">
              Deleted files stay here until you restore them or permanently delete them.
            </p>
          </header>

          <section className="mt-4" aria-label="Trash contents">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="trash-search flex h-[48px] min-w-[220px] flex-1 items-center gap-2 rounded-full border px-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)]">
                <Search className="trash-muted h-[17px] w-[17px] shrink-0" strokeWidth={1.9} />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search trash"
                  aria-label="Search trash"
                  autoComplete="off"
                  className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-100"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="trash-muted flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                  >
                    <X className="h-4 w-4" strokeWidth={1.8} />
                  </button>
                )}
              </div>
              {items.length > 0 && (
                <div className="trash-header-actions flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRestoreAll?.(items)}
                    disabled={!onRestoreAll}
                    className="trash-outline-button inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={1.8} />
                    Restore all
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEmpty(true)}
                    className="trash-danger-button inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[12px] font-medium transition-colors"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                    Empty trash
                  </button>
                </div>
              )}
            </div>

            <div className="mt-6 flex min-h-8 items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold">{query.trim() ? "Search results" : "Deleted items"}</h2>
              <span className="trash-muted text-[12px]">{visibleItems.length} {visibleItems.length === 1 ? "item" : "items"}</span>
            </div>

            {visibleItems.length > 0 ? (
              <div className="mt-3 overflow-hidden rounded-[18px] border" style={{ borderColor: "var(--trash-border)" }}>
                <div className="trash-table-header grid-cols-[minmax(0,1fr)_150px_100px_160px] gap-4 border-b px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ borderColor: "var(--trash-border)", color: "var(--trash-muted)" }}>
                  <span>Name</span>
                  <span>Deleted</span>
                  <span>Size</span>
                  <span className="text-right">Actions</span>
                </div>
                <div className="divide-y" style={{ borderColor: "var(--trash-border)" }}>
                  {visibleItems.map((item) => {
                    const ItemIcon = getFileIcon(item);
                    return (
                      <div key={item.id} className="trash-item-row border-b py-4 last:border-b-0">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="trash-muted flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px]" style={{ background: "var(--trash-surface-soft)" }}>
                            <ItemIcon className="h-[19px] w-[19px]" strokeWidth={1.7} />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-medium">{item.name}</span>
                            <span className="trash-muted mt-1 block text-[11px]">{item.type ?? (item.isFolder ? "Folder" : "File")}</span>
                          </span>
                        </div>
                        <div className="trash-item-date">
                          <span className="trash-field-label trash-muted mr-2 text-[11px]">Deleted:</span>
                          <span className="text-[12px]">{formatDeletedDate(item.deletedAt)}</span>
                        </div>
                        <div className="trash-item-size">
                          <span className="trash-field-label trash-muted mr-2 text-[11px]">Size:</span>
                          <span className="text-[12px]">{item.size ?? "—"}</span>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => onRestore?.(item)}
                            disabled={!onRestore}
                            className="trash-outline-button inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
                            Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(item)}
                            aria-label={`Delete ${item.name} permanently`}
                            title="Delete permanently"
                            className="trash-danger-button flex h-9 w-9 items-center justify-center rounded-full transition-colors"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mt-3 flex min-h-[300px] flex-col items-center justify-center rounded-[20px] border border-dashed px-6 py-12 text-center" style={{ borderColor: "var(--trash-border)", background: "var(--trash-surface)" }}>
                <div className="trash-muted mb-4 flex h-[60px] w-[60px] items-center justify-center rounded-[19px]" style={{ background: "var(--trash-surface-soft)" }}>
                  {query ? <Search className="h-7 w-7" strokeWidth={1.5} /> : <Trash2 className="h-7 w-7" strokeWidth={1.5} />}
                </div>
                <h3 className="text-[15px] font-semibold">{query ? "No matching items" : "Trash is empty"}</h3>
                <p className="trash-muted mt-2 max-w-[360px] text-[12px] leading-5">
                  {query ? "Try a different search term." : "Items you delete from your Library will appear here."}
                </p>
                {query && (
                  <button type="button" onClick={() => setQuery("")} className="mt-4 text-[12px] font-semibold underline underline-offset-4">
                    Clear search
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {openingLoaderVisible && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Opening Trash"
          className="absolute inset-0 z-[200] flex items-center justify-center"
          style={{ background: "var(--trash-background)" }}
        >
          <ScessaLogoLoader label="Opening Trash" size={78} className="h-[78px] w-[78px]" />
        </div>
      )}

      {showConfirm && (
        <div className="absolute inset-0 z-[100] flex items-center justify-center bg-black/35 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setConfirmEmpty(false);
            setPendingDelete(null);
          }
        }}>
          <section className="trash-confirm-panel w-full max-w-[390px] rounded-[22px] p-5" role="alertdialog" aria-modal="true" aria-labelledby="trash-confirm-title" aria-describedby="trash-confirm-description">
            <h2 id="trash-confirm-title" className="text-[16px] font-semibold">
              {confirmEmpty ? "Empty trash permanently?" : "Delete this item permanently?"}
            </h2>
            <p id="trash-confirm-description" className="trash-muted mt-2 text-[12px] leading-5">
              {confirmEmpty
                ? "All items currently in Trash will be permanently deleted. This action cannot be undone."
                : `“${pendingDelete?.name ?? "This item"}” will be permanently deleted. This action cannot be undone.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setConfirmEmpty(false); setPendingDelete(null); }}
                className="trash-outline-button h-9 rounded-full px-4 text-[12px] font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmEmpty) onEmptyTrash?.(items);
                  else if (pendingDelete) onDeletePermanently?.(pendingDelete);
                  setConfirmEmpty(false);
                  setPendingDelete(null);
                }}
                disabled={confirmEmpty ? !onEmptyTrash : !onDeletePermanently}
                className="trash-danger-button h-9 rounded-full px-4 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                Delete permanently
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}