import type {
  Appearance,
  Bookmark,
  JotDownSnapshot,
  Lecture,
  LocalAiModelId,
  QuickNote,
  WhisperMode,
} from "../domain/lecture.ts";
import type { CaptureSettingsPort } from "../ports/CaptureSettingsPort.ts";
import type { LectureRepositoryPort, SlideRecording } from "../ports/LectureRepositoryPort.ts";
import type { BackupPayload } from "../domain/libraryBackup.ts";
import { applyLibraryCommand, type LibraryCommand } from "../domain/libraryOrganization.ts";

export class LectureLibraryUseCases {
  private readonly repo: LectureRepositoryPort;
  private readonly captureSettings: CaptureSettingsPort;
  private readonly createDeletionId: () => string;

  constructor(repo: LectureRepositoryPort, captureSettings: CaptureSettingsPort, createDeletionId: () => string) {
    this.repo = repo;
    this.captureSettings = captureSettings;
    this.createDeletionId = createDeletionId;
  }

  loadWorkspace(legacyStorageKey: string): Promise<JotDownSnapshot> {
    return this.repo.loadOrSeed(legacyStorageKey);
  }

  readSnapshot(options?: { skipWriteBackLectureId?: string | null }): Promise<JotDownSnapshot> {
    return this.repo.readSnapshot(options);
  }

  async saveSharedLecture(lecture: Lecture): Promise<Lecture> {
    const saved = await this.repo.insertSharedLecture(lecture);
    this.repo.broadcastSync("lecture-received");
    return saved;
  }

  async changeLibrary(command: LibraryCommand, activeCaptureId: string | null) {
    const changes = await this.repo.editLibrary((records) =>
      applyLibraryCommand(records, command, activeCaptureId, new Date(), this.createDeletionId),
    );
    if (changes) this.repo.broadcastSync("library-changed");
    return changes;
  }

  saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void> {
    return this.repo.saveSlidePolish(lectureId, slideId, polished);
  }

  saveSlideStudyNote(lectureId: string, slideId: string, personal: string): Promise<boolean> {
    return this.repo.saveSlideStudyNote(lectureId, slideId, personal);
  }

  saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean> {
    return this.repo.saveSlideQuickNote(lectureId, slideId, note);
  }

  editSlideQuickNote(lectureId: string, slideId: string, noteId: string, text: string | null): Promise<boolean> {
    return this.repo.editSlideQuickNote(lectureId, slideId, noteId, text);
  }

  saveBookmark(bookmark: Bookmark): Promise<void> {
    return this.repo.putBookmark(bookmark);
  }

  removeBookmark(id: string): Promise<void> {
    return this.repo.deleteBookmark(id);
  }

  updateBookmarkNote(id: string, note: string): Promise<boolean> {
    return this.repo.updateBookmarkNote(id, note);
  }

  saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void> {
    return this.repo.saveLectureAppearance(lectureId, appearance);
  }

  setDefaultAppearance(appearance: Appearance): Promise<void> {
    return this.repo.setMeta("appearance", appearance);
  }

  setAiModel(aiModel: LocalAiModelId): Promise<void> {
    return this.repo.setMeta("aiModel", aiModel);
  }

  getAudioSlideIds(lectureId: string): Promise<string[]> {
    return this.repo.getLectureAudioSlideIds(lectureId);
  }

  getSlideRecording(slideId: string): Promise<SlideRecording | undefined> {
    return this.repo.getSlideRecording(slideId);
  }

  async restoreBackup(data: BackupPayload): Promise<JotDownSnapshot> {
    const snapshot = await this.repo.restoreBackup(data);
    this.repo.broadcastSync("import-backup");
    return snapshot;
  }

  broadcastSync(reason?: string): void {
    this.repo.broadcastSync(reason);
  }

  subscribeSync(onUpdate: (reason: string) => void): () => void {
    return this.repo.subscribeSync(onUpdate);
  }

  getWhisperMode(): Promise<WhisperMode> {
    return this.captureSettings.getWhisperMode();
  }

  setWhisperMode(mode: WhisperMode): Promise<void> {
    return this.captureSettings.setWhisperMode(mode);
  }

  subscribeWhisperMode(onChange: (mode: WhisperMode) => void): () => void {
    return this.captureSettings.subscribeWhisperMode(onChange);
  }
}
