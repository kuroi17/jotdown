import type { CaptureSessionState } from "../domain/captureSession.ts";
import type { Bookmark, Lecture } from "../domain/lecture.ts";

export interface CaptureAnnotationPort {
  readSession(): Promise<CaptureSessionState>;
  getLecture(lectureId: string): Promise<Lecture | undefined>;
  saveLecture(lecture: Lecture): Promise<void>;
  listBookmarks(lectureId: string): Promise<Bookmark[]>;
  saveBookmark(bookmark: Bookmark, createIfMissing: boolean): Promise<Bookmark | undefined>;
  deleteBookmark(lectureId: string, slideId: string, bookmarkId: string): Promise<boolean>;
  publishChange(
    reason: "slide-quick-notes-updated" | "bookmark-captured" | "bookmark-deleted",
  ): Promise<void>;
}
