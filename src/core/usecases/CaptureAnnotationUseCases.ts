import {
  buildCapturePreview,
  buildCapturedBookmark,
  editCapturedQuickNote,
  listCaptureEntries,
  type BookmarkEdit,
  type QuickNoteEdit,
} from "../domain/captureAnnotations.ts";
import { ownsCapture } from "../domain/captureSession.ts";
import type { CaptureAnnotationPort } from "../ports/CaptureAnnotationPort.ts";

type CaptureQuery = { lectureId: string; tabId?: number };

export class CaptureAnnotationUseCases {
  private readonly port: CaptureAnnotationPort;
  private readonly now: () => number;
  private readonly newBookmarkId: () => string;

  constructor(port: CaptureAnnotationPort, now: () => number, newBookmarkId: () => string) {
    this.port = port;
    this.now = now;
    this.newBookmarkId = newBookmarkId;
  }

  async preview({ lectureId, tabId, index }: CaptureQuery & { index?: number }) {
    if (!ownsCapture(await this.port.readSession(), lectureId, tabId))
      return { status: "inactive" } as const;
    const lecture = await this.port.getLecture(lectureId);
    const slides = lecture?.slides || [];
    const bookmarks = slides.length ? await this.port.listBookmarks(lectureId) : [];
    return { status: "ok", ...buildCapturePreview(slides, bookmarks, index) } as const;
  }

  async listEntries({ lectureId, tabId, kind }: CaptureQuery & { kind?: string }) {
    if (!ownsCapture(await this.port.readSession(), lectureId, tabId))
      return { status: "inactive" } as const;
    const lecture = await this.port.getLecture(lectureId);
    const bookmarks = kind === "bookmark" ? await this.port.listBookmarks(lectureId) : undefined;
    return { status: "ok", entries: listCaptureEntries(lecture?.slides || [], bookmarks) } as const;
  }

  async saveQuickNote({
    lectureId,
    slideId,
    ...edit
  }: QuickNoteEdit & { lectureId?: string; slideId?: string }) {
    const text = typeof edit.text === "string" ? edit.text : "";
    if (!lectureId || !slideId || !edit.noteId || (!edit.remove && !text.trim())) {
      return { status: "ignored" } as const;
    }
    const lecture = await this.port.getLecture(lectureId);
    const slide = lecture?.slides.find(({ id }) => id === slideId);
    if (!lecture || !slide || (edit.highlight && lecture.deleted))
      return { status: "not-found" } as const;
    const status = editCapturedQuickNote(slide, { ...edit, noteId: edit.noteId, text }, this.now);
    if (status === "not-found") return { status };
    await this.port.saveLecture(lecture);
    await this.port.publishChange("slide-quick-notes-updated");
    return { status };
  }

  async saveBookmark({ lectureId, ...edit }: BookmarkEdit & { lectureId?: string }) {
    if (!lectureId) return { status: "ignored" } as const;
    const lecture = await this.port.getLecture(lectureId);
    const bookmark = lecture && buildCapturedBookmark(lecture, edit, this.newBookmarkId, this.now);
    const saved =
      bookmark &&
      (await this.port.saveBookmark(bookmark, !edit.bookmarkId || edit.createIfMissing === true));
    if (!saved) return { status: "not-found" } as const;
    await this.port.publishChange("bookmark-captured");
    return { status: "saved", bookmarkId: saved.id, bookmark: saved } as const;
  }

  async deleteBookmark({
    lectureId,
    slideId,
    bookmarkId,
  }: {
    lectureId?: string;
    slideId?: string;
    bookmarkId?: string;
  }) {
    if (
      !lectureId ||
      !slideId ||
      !bookmarkId ||
      !(await this.port.deleteBookmark(lectureId, slideId, bookmarkId))
    ) {
      return { status: "not-found" } as const;
    }
    await this.port.publishChange("bookmark-deleted");
    return { status: "deleted" } as const;
  }
}
