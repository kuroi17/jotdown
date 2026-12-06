import type {
  Appearance,
  Bookmark,
  JotDownSnapshot,
  Lecture,
  QuickNote,
} from "../domain/lecture.ts";
import type { BackupPayload } from "../domain/libraryBackup.ts";
import type { LibraryChanges, LibraryRecords } from "../domain/libraryOrganization.ts";

export type SlideRecording = {
  chunks: ReadonlyArray<{ readonly size: number; arrayBuffer(): Promise<ArrayBuffer> }>;
};

export interface LectureRepositoryPort {
  loadOrSeed(legacyStorageKey: string): Promise<JotDownSnapshot>;
  readSnapshot(options?: { skipWriteBackLectureId?: string | null }): Promise<JotDownSnapshot>;
  insertSharedLecture(lecture: Lecture): Promise<Lecture>;
  editLibrary(plan: (records: LibraryRecords) => LibraryChanges | undefined): Promise<LibraryChanges | undefined>;
  saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void>;
  saveSlideStudyNote(lectureId: string, slideId: string, personal: string): Promise<boolean>;
  saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean>;
  editSlideQuickNote(lectureId: string, slideId: string, noteId: string, text: string | null): Promise<boolean>;
  putBookmark(bookmark: Bookmark): Promise<void>;
  deleteBookmark(id: string): Promise<void>;
  updateBookmarkNote(id: string, note: string): Promise<boolean>;
  saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void>;
  setMeta<T>(key: string, value: T): Promise<void>;
  getLectureAudioSlideIds(lectureId: string): Promise<string[]>;
  getSlideRecording(slideId: string): Promise<SlideRecording | undefined>;
  restoreBackup(data: BackupPayload): Promise<JotDownSnapshot>;
  broadcastSync(reason?: string): void;
  subscribeSync(onUpdate: (reason: string) => void): () => void;
}
