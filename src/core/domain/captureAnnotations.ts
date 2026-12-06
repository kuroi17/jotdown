import { bookmarkAnnotationKey, timestampSeconds } from "./annotations.ts";
import { parseTimeToSec } from "./captureSession.ts";
import {
  getSlideQuickNotes,
  type Bookmark,
  type HighlightedPassage,
  type Lecture,
  type Slide,
  type Transcript,
} from "./lecture.ts";

type AnnotationTarget = {
  time?: string;
  elapsedMs?: number;
  highlight?: HighlightedPassage;
  transcriptId?: string;
};
export type QuickNoteEdit = AnnotationTarget & {
  noteId?: string;
  text?: string | null;
  create?: boolean;
  remove?: boolean;
};
export type BookmarkEdit = AnnotationTarget & {
  bookmarkId?: string;
  note?: string;
  createIfMissing?: boolean;
  slideId?: string;
  slideNumber?: number;
};

function nearbyTranscript(slide: Slide, timestamp: string): Transcript | undefined {
  const time = timestampSeconds(timestamp);
  if (time === null) return;
  let latest: Transcript | undefined;
  let latestTime = -1;
  for (const segment of slide.transcript || []) {
    const segmentTime = timestampSeconds(
      typeof segment.time === "string" ? segment.time : undefined,
    );
    if (segmentTime !== null && segmentTime >= latestTime && segmentTime <= time) {
      latest = segment;
      latestTime = segmentTime;
    }
  }
  return latest;
}

function validElapsed(elapsedMs?: number): number | undefined {
  return typeof elapsedMs === "number" && Number.isFinite(elapsedMs) && elapsedMs >= 0
    ? elapsedMs
    : undefined;
}

export function editCapturedQuickNote(
  slide: Slide,
  edit: QuickNoteEdit & { noteId: string; text: string },
  now: () => number,
): "saved" | "deleted" | "not-found" {
  const { text } = edit;
  const notes = [...getSlideQuickNotes(slide)];
  const index = notes.findIndex(({ id }) => id === edit.noteId);
  if (index < 0 && (!edit.create || edit.remove)) return "not-found";
  if (edit.remove) notes.splice(index, 1);
  else if (index >= 0) notes[index] = { ...notes[index], text };
  else {
    const time = typeof edit.time === "string" ? edit.time : "";
    notes.unshift({
      id: edit.noteId,
      text,
      time,
      elapsedMs: validElapsed(edit.elapsedMs),
      transcriptId: edit.highlight ? edit.transcriptId : nearbyTranscript(slide, time)?.id,
      ...(edit.highlight && { highlight: edit.highlight }),
      createdAt: now(),
    });
  }
  slide.quickNotes = notes;
  delete slide.quickNote;
  return edit.remove ? "deleted" : "saved";
}

export function buildCapturedBookmark(
  lecture: Lecture,
  edit: BookmarkEdit,
  newId: () => string,
  now: () => number,
): Bookmark | undefined {
  if (lecture.deleted || !lecture.slides.length) return;
  const slide = edit.slideId
    ? lecture.slides.find(({ id }) => id === edit.slideId)
    : edit.slideNumber
      ? lecture.slides.find(({ number }) => number === edit.slideNumber)
      : lecture.slides[lecture.slides.length - 1];
  if (!slide) return;
  const timestamp = typeof edit.time === "string" ? edit.time : "";
  const segment = edit.highlight ? undefined : nearbyTranscript(slide, timestamp);
  const note = typeof edit.note === "string" ? edit.note : "";
  return {
    id: edit.bookmarkId || newId(),
    lectureId: lecture.id,
    slideId: slide.id,
    title: timestamp ? `${slide.title} (${timestamp})` : slide.title,
    timestamp,
    elapsedMs: validElapsed(edit.elapsedMs),
    excerpt: edit.highlight?.text || segment?.text || "Bookmarked during live lecture capture.",
    note: edit.bookmarkId ? note : note.trim(),
    transcriptId: edit.highlight ? edit.transcriptId : segment?.id,
    ...(edit.highlight && { highlight: edit.highlight }),
    slideNumber: slide.number,
    source: "capture",
    createdAt: now(),
  };
}

export function listCaptureEntries(slides: Slide[], bookmarks?: Bookmark[]) {
  const slideNumbers = new Map(slides.map(({ id, number }) => [id, number]));
  const entries = bookmarks
    ? bookmarks.map((bookmark) => ({
        id: bookmark.id,
        slideId: bookmark.slideId,
        slideNumber: slideNumbers.get(bookmark.slideId),
        time: bookmark.timestamp,
        text: bookmark.note || "",
      }))
    : slides.flatMap((slide) =>
        getSlideQuickNotes(slide).map((note) => ({
          ...note,
          slideId: slide.id,
          slideNumber: slide.number,
        })),
      );
  return entries.sort((a, b) => parseTimeToSec(b.time) - parseTimeToSec(a.time));
}

export function buildCapturePreview(slides: Slide[], bookmarks: Bookmark[], index?: number) {
  const last = slides.length - 1;
  const selected =
    typeof index === "number" && Number.isInteger(index)
      ? Math.min(Math.max(index, 0), last)
      : last;
  const metadata = {
    total: slides.length,
    index: selected,
    slideNumbers: slides.map(({ number }) => number),
  };
  const slide = slides[selected];
  if (!slide) return metadata;
  return {
    ...metadata,
    slide: {
      id: slide.id,
      number: slide.number,
      time: slide.time,
      imageDataUrl: slide.imageDataUrl,
      segments: (slide.transcript || []).filter((segment) => segment.correctedText || segment.text),
      polished: slide.polished !== slide.originalPolished ? slide.polished : "",
      annotations: previewAnnotations(slide, bookmarks),
    },
  };
}

function previewAnnotations(slide: Slide, bookmarks: Bookmark[]) {
  return [
    ...getSlideQuickNotes(slide).map((note) => ({
      id: note.id,
      key: `note:${slide.id}:${note.id}`,
      kind: "note",
      timestamp: note.time,
      transcriptId: note.transcriptId,
      elapsedMs: note.elapsedMs,
      createdAt: note.createdAt,
      text: note.text || "",
      highlight: note.highlight,
    })),
    ...bookmarks
      .filter(({ slideId }) => slideId === slide.id)
      .map((bookmark) => ({
        id: bookmark.id,
        key: bookmarkAnnotationKey(bookmark.id),
        kind: "bookmark",
        timestamp: bookmark.timestamp,
        transcriptId: bookmark.transcriptId,
        elapsedMs: bookmark.elapsedMs,
        createdAt: bookmark.createdAt,
        text: bookmark.note || "",
        highlight: bookmark.highlight,
      })),
  ];
}
