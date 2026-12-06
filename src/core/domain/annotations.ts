import {
  getSlideQuickNotes,
  type Bookmark,
  type HighlightedPassage,
  type Lecture,
  type Slide,
} from "./lecture.ts";

type AnnotationMoment = {
  key: string;
  text: string;
  timestamp: string;
  slideId: string;
  slideNumber?: number;
  transcriptId?: string;
  createdAt?: number;
  elapsedMs?: number;
  highlight?: HighlightedPassage;
};

export type HighlightSelection = {
  highlight: HighlightedPassage;
  timestamp: string;
  elapsedMs?: number;
  transcriptId?: string;
};

export type SavedAnnotation = AnnotationMoment & (
  | { kind: "note"; noteId: string; slide: Slide }
  | { kind: "bookmark"; bookmark: Bookmark }
);

export type AnnotationKind = SavedAnnotation["kind"];

export const annotationLabel = { note: "Quick Note", bookmark: "Bookmark" } as const;

export function timestampSeconds(value?: string): number | null {
  if (!value || !/^\d+(?::[0-5]?\d){1,2}$/.test(value)) return null;
  return value.split(":").reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

export function bookmarkAnnotationKey(id: string): string {
  return `bookmark:${id}`;
}

export function annotationReviewTarget(key: string, highlight?: HighlightedPassage) {
  if (highlight?.surface === "polished") return { tab: "polished" as const, annotationKey: key };
  const original = highlight?.parts.find((part) => part.original);
  return {
    tab: "raw" as const,
    annotationKey: key,
    ...(original && { showOriginal: true, transcriptId: original.transcriptId }),
  };
}

export function lectureAnnotations(lecture: Lecture, bookmarks: Bookmark[]): SavedAnnotation[] {
  const slides = new Map(lecture.slides.map((slide) => [slide.id, slide]));
  const entries: SavedAnnotation[] = lecture.slides.flatMap((slide) =>
    getSlideQuickNotes(slide).map((note) => ({
      kind: "note" as const,
      key: `note:${slide.id}:${note.id}`,
      noteId: note.id,
      text: note.text ?? "",
      timestamp: note.time,
      slideId: slide.id,
      slideNumber: slide.number,
      transcriptId: note.transcriptId,
      createdAt: note.createdAt,
      elapsedMs: note.elapsedMs,
      highlight: note.highlight,
      slide,
    })),
  );
  for (const bookmark of bookmarks) {
    if (bookmark.lectureId !== lecture.id) continue;
    entries.push({
      kind: "bookmark",
      key: bookmarkAnnotationKey(bookmark.id),
      text: bookmark.note ?? "",
      timestamp: bookmark.timestamp,
      slideId: bookmark.slideId,
      slideNumber: slides.get(bookmark.slideId)?.number ?? bookmark.slideNumber,
      transcriptId: bookmark.transcriptId,
      createdAt: bookmark.createdAt,
      elapsedMs: bookmark.elapsedMs,
      highlight: bookmark.highlight,
      bookmark,
    });
  }
  return entries.sort((a, b) => {
    const aTime = timestampSeconds(a.timestamp) ?? Infinity;
    const bTime = timestampSeconds(b.timestamp) ?? Infinity;
    return (aTime - bTime) || ((a.createdAt ?? 0) - (b.createdAt ?? 0));
  });
}
