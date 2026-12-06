import { normalizeWhisperMode } from "./captureAudio.ts";
import {
  defaultAppearance,
  type Appearance,
  type Bookmark,
  type JotDownSnapshot,
  type Lecture,
  type LibraryFolder,
  type LocalAiModelId,
  type WhisperMode,
} from "./lecture.ts";

export type BackupPayload = {
  lectures: Lecture[];
  bookmarks: Bookmark[];
  folders?: LibraryFolder[];
  appearance?: Partial<Appearance>;
  lectureAppearances?: Record<string, Partial<Appearance>>;
  aiModel?: LocalAiModelId;
  whisperMode?: WhisperMode;
};

export function parseLibraryBackup(text: string): BackupPayload {
  const data = JSON.parse(text) as BackupPayload | null;
  if (!data || !Array.isArray(data.lectures) || !Array.isArray(data.bookmarks) ||
    (data.folders != null && !Array.isArray(data.folders))) {
    throw new Error("Invalid library backup");
  }
  return data;
}

export function serializeLibraryBackup(snapshot: JotDownSnapshot, exportedAt: string): string {
  const lectures = snapshot.lectures.map(({ pendingAudioDeletion: _, ...lecture }) => lecture);
  return JSON.stringify({ ...snapshot, lectures, onboardingComplete: true, exportedAt }, null, 2);
}

export function normalizeAppearance(raw?: Partial<Appearance>): Appearance {
  const appearance = { ...defaultAppearance, ...raw };
  if (appearance.font !== "DM Sans" && appearance.font !== "Arial" && appearance.font !== "Georgia") {
    appearance.font = defaultAppearance.font;
  }
  return appearance;
}

export function unfileMissingFolder(lecture: Lecture, folderIds: ReadonlySet<string>): Lecture {
  if (lecture.folderId === null || (lecture.folderId && folderIds.has(lecture.folderId))) return lecture;
  return { ...lecture, folderId: null };
}

export function prepareLibraryRestore(
  data: BackupPayload,
  excludedLectureIds: ReadonlySet<string>,
): JotDownSnapshot {
  const folders = data.folders ?? [];
  const folderIds = new Set(folders.map(({ id }) => id));
  const lectures = data.lectures.filter(({ id }) => !excludedLectureIds.has(id))
    .map(({ pendingAudioDeletion: _, ...lecture }) => unfileMissingFolder(lecture, folderIds));
  const bookmarks = data.bookmarks.filter(({ lectureId }) => !excludedLectureIds.has(lectureId));
  const appearances = data.lectureAppearances ?? {};
  const lectureAppearances = Object.fromEntries(lectures.flatMap(({ id }) =>
    Object.prototype.hasOwnProperty.call(appearances, id)
      ? [[id, normalizeAppearance(appearances[id])] as const]
      : [],
  ));

  return {
    lectures,
    bookmarks,
    folders,
    appearance: normalizeAppearance(data.appearance),
    lectureAppearances,
    aiModel: data.aiModel === "SmolLM2-360M-Instruct" ? data.aiModel : "Qwen2.5-0.5B-Instruct",
    whisperMode: normalizeWhisperMode(data.whisperMode),
  };
}
