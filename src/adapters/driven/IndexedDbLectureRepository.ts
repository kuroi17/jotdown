import type {
  Appearance,
  Bookmark,
  JotDownSnapshot,
  Lecture,
  QuickNote,
} from "../../core/domain/lecture";
import type { LibraryChanges, LibraryRecords } from "../../core/domain/libraryOrganization";
import type { BackupPayload } from "../../core/domain/libraryBackup";
import type { LectureRepositoryPort, SlideRecording } from "../../core/ports/LectureRepositoryPort";
import {
  broadcastSync,
  deleteBookmark,
  editLibrary,
  editSlideQuickNote,
  getLectureAudioSlideIds,
  getSlideAudio,
  insertSharedLecture,
  loadOrSeedDatabase,
  putBookmark,
  readFullSnapshot,
  restoreLibraryBackup,
  saveLectureAppearance,
  saveSlidePolish,
  saveSlideQuickNote,
  saveSlideStudyNote,
  setMeta,
  subscribeSync,
  updateBookmarkNote,
} from "../../db/jotdownDb";

export class IndexedDbLectureRepository implements LectureRepositoryPort {
  loadOrSeed(legacyStorageKey: string): Promise<JotDownSnapshot> {
    return loadOrSeedDatabase(legacyStorageKey);
  }

  readSnapshot(options?: { skipWriteBackLectureId?: string | null }): Promise<JotDownSnapshot> {
    return readFullSnapshot(options);
  }

  insertSharedLecture(lecture: Lecture): Promise<Lecture> {
    return insertSharedLecture(lecture);
  }

  editLibrary(plan: (records: LibraryRecords) => LibraryChanges | undefined) {
    return editLibrary(plan);
  }

  saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void> {
    return saveSlidePolish(lectureId, slideId, polished);
  }

  saveSlideStudyNote(lectureId: string, slideId: string, personal: string): Promise<boolean> {
    return saveSlideStudyNote(lectureId, slideId, personal);
  }

  saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean> {
    return saveSlideQuickNote(lectureId, slideId, note);
  }

  editSlideQuickNote(lectureId: string, slideId: string, noteId: string, text: string | null): Promise<boolean> {
    return editSlideQuickNote(lectureId, slideId, noteId, text);
  }

  putBookmark(bookmark: Bookmark): Promise<void> {
    return putBookmark(bookmark);
  }

  deleteBookmark(id: string): Promise<void> {
    return deleteBookmark(id);
  }

  updateBookmarkNote(id: string, note: string): Promise<boolean> {
    return updateBookmarkNote(id, note);
  }

  saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void> {
    return saveLectureAppearance(lectureId, appearance);
  }

  setMeta<T>(key: string, value: T): Promise<void> {
    return setMeta(key, value);
  }

  getLectureAudioSlideIds(lectureId: string): Promise<string[]> {
    return getLectureAudioSlideIds(lectureId);
  }

  getSlideRecording(slideId: string): Promise<SlideRecording | undefined> {
    return getSlideAudio(slideId);
  }

  restoreBackup(data: BackupPayload): Promise<JotDownSnapshot> {
    return restoreLibraryBackup(data);
  }

  broadcastSync(reason?: string): void {
    broadcastSync(reason);
  }

  subscribeSync(onUpdate: (reason: string) => void): () => void {
    return subscribeSync(onUpdate);
  }
}
