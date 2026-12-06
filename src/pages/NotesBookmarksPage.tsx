import { useState, type RefObject } from "react";
import {
  Button,
  CustomSelect,
  EmptyState,
  formatDate,
} from "../components/DashboardPrimitives";
import { AnnotationTrashButton, showAnnotationActions } from "../components/AnnotationActions";
import { SearchResultCard } from "../components/SearchResultCard";
import { FileText, Folder, FolderOpen, Search, X } from "../components/Icons";
import type { Bookmark as BookmarkType, Lecture, LibraryFolder, Slide } from "../core/domain/lecture";
import { annotationLabel, annotationReviewTarget, lectureAnnotations, timestampSeconds, type AnnotationKind, type SavedAnnotation } from "../core/domain/annotations";
import type { ReviewTarget } from "./ReviewPage";

type SavedItem = {
  key: string;
  kind: AnnotationKind | "study";
  lecture: Lecture;
  content: string;
  context?: string;
  timestamp?: string;
  slide?: Slide;
  slideNumber?: number;
  target?: ReviewTarget;
  date: number;
  annotation?: SavedAnnotation;
};

const itemLabels = { ...annotationLabel, study: "Study Note" } as const;
const itemFilters = [
  { value: "all", label: "All" },
  { value: "notes", label: "Notes" },
  { value: "bookmarks", label: "Bookmarks" },
] as const;

function savedItemDate(lecture: Lecture, timestamp?: string, createdAt?: number, bookmarkId?: string) {
  if (typeof createdAt === "number" && Number.isFinite(createdAt)) {
    return createdAt;
  }

  const savedAt = bookmarkId && /^b-(\d{13})$/.exec(bookmarkId)?.[1];
  if (savedAt) return Number(savedAt);

  const captureStart = /^lecture-live-(\d{13})$/.exec(lecture.id)?.[1];
  const lectureStart = captureStart ? Number(captureStart) : Date.parse(lecture.date);
  return (lectureStart || 0) + (timestampSeconds(timestamp) ?? 0) * 1000;
}

function studyNoteText(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const block of template.content.querySelectorAll("br, div, p, li, blockquote, h1, h2, h3, h4, h5, h6")) {
    block.after(" ");
  }
  const text = (template.content.textContent ?? "").replace(/\s+/g, " ").trim();
  return text || (template.content.querySelector("img, audio, video") ? "" : undefined);
}

export function savedNotesAndBookmarks(lectures: Lecture[], bookmarks: BookmarkType[]): SavedItem[] {
  const byLecture = new Map<string, BookmarkType[]>();
  for (const bookmark of bookmarks) {
    const items = byLecture.get(bookmark.lectureId);
    if (items) items.push(bookmark);
    else byLecture.set(bookmark.lectureId, [bookmark]);
  }

  return lectures.flatMap((lecture) => {
    const slides = new Map(lecture.slides.map((slide) => [slide.id, slide]));
    const items = lectureAnnotations(lecture, byLecture.get(lecture.id) ?? []).map((item): SavedItem => {
      const bookmark = item.kind === "bookmark" ? item.bookmark : undefined;
      const slide = slides.get(item.slideId);
      const caption = slide?.transcript?.find(({ id }) => id === item.transcriptId);
      return {
        key: JSON.stringify([lecture.id, item.key]),
        kind: item.kind,
        lecture,
        content: item.text.trim() || (bookmark?.excerpt || bookmark?.title || ""),
        context: item.highlight?.text || bookmark?.excerpt || caption?.correctedText || caption?.text
          || slide?.points?.filter(Boolean).join(" · "),
        timestamp: item.timestamp,
        slide,
        slideNumber: item.slideNumber,
        target: slide ? annotationReviewTarget(item.key, item.highlight) : undefined,
        date: savedItemDate(lecture, item.timestamp, item.createdAt, bookmark?.id),
        annotation: item,
      };
    });
    for (const slide of lecture.slides) {
      if (!slide.personal?.trim()) continue;
      const content = studyNoteText(slide.personal);
      if (content === undefined) continue;
      items.push({
        key: JSON.stringify([lecture.id, "study", slide.id]),
        kind: "study",
        content,
        lecture,
        slide,
        timestamp: slide.time,
        target: { tab: "personal" },
        date: savedItemDate(lecture, slide.time),
      });
    }
    return items;
  });
}

function contentPreview(content: string, terms: string[], limit = 200) {
  const lower = content.toLowerCase();
  let first = content.length;
  for (const term of terms) {
    const index = lower.indexOf(term);
    if (index >= 0) first = Math.min(first, index);
  }
  const start = first < content.length ? Math.max(0, first - 40) : 0;
  const end = Math.min(content.length, start + limit);
  return (start > 0 ? "…" : "") + content.slice(start, end).trim() + (end < content.length ? "…" : "");
}

export function NotesBookmarksPage({
  visible,
  resultsScrollRef,
  lectures,
  folders,
  items,
  onOpen,
  onEditAnnotation,
  onDeleteAnnotation,
  onDeleteStudyNote,
}: {
  visible: boolean;
  resultsScrollRef: RefObject<HTMLDivElement | null>;
  lectures: Lecture[];
  folders: LibraryFolder[];
  items: SavedItem[];
  onOpen: (lectureId: string, slideId?: string, target?: ReviewTarget) => void;
  onEditAnnotation: (lectureId: string, annotation: SavedAnnotation) => void;
  onDeleteAnnotation: (lectureId: string, annotation: SavedAnnotation) => void;
  onDeleteStudyNote: (lectureId: string, slideId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<(typeof itemFilters)[number]["value"]>("all");
  const [scopeFilter, setScopeFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  if (!visible) return null;

  const scrollToTop = () => resultsScrollRef.current?.scrollTo(0, 0);
  const changeQuery = (value: string) => {
    scrollToTop();
    setQuery(value);
  };
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const orderedLectures = [...lectures]
    .sort((a, b) => a.title.localeCompare(b.title) || b.date.localeCompare(a.date));
  const lectureTitleCounts = new Map<string, number>();
  for (const { title } of orderedLectures) {
    lectureTitleCounts.set(title, (lectureTitleCounts.get(title) ?? 0) + 1);
  }
  const folderIds = new Set(folders.map(({ id }) => id));
  const folderOptions = [
    { value: "unfiled", label: "Unfiled", icon: Folder },
    ...[...folders].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => ({
      value: `folder:${id}`,
      label: name,
      icon: Folder,
    })),
  ];
  const lectureOptions = orderedLectures.map(({ id, title, date }) => ({
    value: `lecture:${id}`,
    label: (lectureTitleCounts.get(title) ?? 0) > 1 ? `${title} · ${formatDate(date)}` : title,
    icon: FileText,
  }));
  const selectedScope = folderOptions.some(({ value }) => value === scopeFilter)
    || lectureOptions.some(({ value }) => value === scopeFilter) ? scopeFilter : "all";
  const displayed = items.filter(({ kind, lecture, content, annotation }) => {
    if (typeFilter !== "all" && typeFilter !== (kind === "bookmark" ? "bookmarks" : "notes")) return false;
    const folderScope = lecture.folderId && folderIds.has(lecture.folderId)
      ? `folder:${lecture.folderId}` : "unfiled";
    if (selectedScope !== "all" && selectedScope !== folderScope && selectedScope !== `lecture:${lecture.id}`) {
      return false;
    }
    const bookmarkTitle = annotation?.kind === "bookmark" ? annotation.bookmark.title : undefined;
    const searchable = [content, lecture.title, bookmarkTitle].join(" ").toLowerCase();
    return terms.every((term) => searchable.includes(term));
  }).sort((a, b) => sort === "newest" ? b.date - a.date : a.date - b.date);

  return (
    <div className="results-page">
      <h1 className="sr-only">Notes &amp; Bookmarks</h1>
      <div className="results-controls">
        <div className="library-view-switch notes-bookmarks-filters" role="group" aria-label="Filter by item type">
          {itemFilters.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className={typeFilter === value ? "active" : undefined}
              aria-pressed={typeFilter === value}
              onClick={() => {
                scrollToTop();
                setTypeFilter(value);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="library-tools library-toolbar bookmarks-toolbar">
          <div className="search-box">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Search notes and bookmarks"
              placeholder="Search notes and bookmarks…"
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
            />
            {query && (
              <button type="button" onClick={() => changeQuery("")} aria-label="Clear search">
                <X size={15} />
              </button>
            )}
          </div>
          <CustomSelect
            className="notes-bookmarks-scope"
            label="Filter by"
            viewportMenu
            value={selectedScope}
            onChange={(value) => {
              scrollToTop();
              setScopeFilter(value);
            }}
            options={[
              { value: "all", label: "All Lectures", icon: FolderOpen },
              { label: "Folders", options: folderOptions },
              ...(lectureOptions.length ? [{ label: "Individual Lectures", options: lectureOptions }] : []),
            ]}
          />
          <select aria-label="Sort notes and bookmarks" value={sort} onChange={(event) => {
            scrollToTop();
            setSort(event.target.value);
          }}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
          </select>
        </div>
      </div>
      <div className="results-scroll" ref={resultsScrollRef}>
        {displayed.length > 0 ? (
          <ul className="search-result-list" aria-label="Saved notes and bookmarks" role="list">
            {displayed.map(({ key, kind, content, context, lecture, timestamp, slide, slideNumber, target, annotation }) => {
              const bookmark = annotation?.kind === "bookmark" ? annotation.bookmark : undefined;
              const text = (bookmark && !bookmark.note?.trim() ? bookmark.title?.trim() : "") || content;
              const contextText = context?.trim();
              const hasContext = Boolean(contextText && contextText !== text.trim());
              const title = contentPreview(text, terms, hasContext ? 200 : 120) || itemLabels[kind];
              const titleStart = title.replace(/…$/, "");
              const snippet = hasContext && contextText
                ? contentPreview(contextText, terms)
                : text.startsWith(titleStart) ? text.slice(titleStart.length).trim() : undefined;
              const edit = () => {
                if (annotation) onEditAnnotation(lecture.id, annotation);
                else if (slide) onOpen(lecture.id, slide.id, { tab: "personal", focusEditor: true });
              };
              const remove = () => {
                if (annotation) onDeleteAnnotation(lecture.id, annotation);
                else if (slide) onDeleteStudyNote(lecture.id, slide.id);
              };
              return (
                <SearchResultCard
                  key={key}
                  kind={itemLabels[kind]}
                  lecture={lecture}
                  title={title}
                  slide={slide}
                  slideNumber={slideNumber}
                  timestamp={timestamp}
                  snippet={snippet}
                  terms={terms}
                  menu={<AnnotationTrashButton label={`Delete ${itemLabels[kind]}`} onDelete={remove} />}
                  onOpen={() => onOpen(lecture.id, slide?.id, target)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    showAnnotationActions(event.currentTarget, event, edit, remove);
                  }}
                />
              );
            })}
          </ul>
        ) : (
          <EmptyState
            showJot
            title={items.length ? "No matching notes or bookmarks" : "No notes or bookmarks yet"}
            text={
              items.length
                ? "Try a different search or change the filters."
                : "Notes and bookmarks you save during capture or lecture review appear here."
            }
            action={
              items.length > 0 && (
                <Button variant="secondary" onClick={() => {
                  changeQuery("");
                  setScopeFilter("all");
                  setTypeFilter("all");
                }}>
                  Clear filters
                </Button>
              )
            }
          />
        )}
      </div>
    </div>
  );
}
