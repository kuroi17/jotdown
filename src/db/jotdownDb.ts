import {
  defaultAppearance,
  getSlideQuickNotes,
  subjects,
  type Appearance,
  type Bookmark,
  type Lecture,
  type LibraryFolder,
  type QuickNote,
  type Slide,
} from "../data";
import { normalizeWhisperMode } from "../core/domain/captureAudio";
import { editCapturedQuickNote } from "../core/domain/captureAnnotations";
import { sanitizeLectureTranscripts } from "../core/domain/legacyTranscript";
import {
  normalizeAppearance,
  prepareLibraryRestore,
  unfileMissingFolder,
  type BackupPayload,
} from "../core/domain/libraryBackup";
import type { JotDownSnapshot, LocalAiModelId, WhisperMode } from "../core/domain/lecture";
import type { LibraryChanges, LibraryRecords } from "../core/domain/libraryOrganization";

export const DB_NAME = "jotdown-db";
export const DB_VERSION = 2;
export const SYNC_CHANNEL_NAME = "jotdown-sync";

export type SlideAudioRecord = {
  slideId: string;
  lectureId: string;
  mimeType: string;
  chunks: Blob[];
  durationSec: number;
  updatedAt: number;
};

const STORES = ["lectures", "bookmarks", "folders", "meta", "slideAudio"] as const;
type StoreName = (typeof STORES)[number];
const discardedCapturePrefix = "discardedCapture:";

const bundledLectureIds = new Set([
  "lecture-client-server",
  "lecture-local-first",
  "lecture-web-security",
  "lecture-rest",
  "lecture-heuristics",
  "lecture-accessibility",
  "lecture-research",
  "lecture-normalization",
  "sample-client-server-architecture",
  "sample-css-flexbox-grid",
  "sample-usability-testing",
  "sample-sql-joins",
]);

const bundledFolderIcons = new Map([
  ["it314", "code"],
  ["it321", "layout"],
  ["cs311", "database"],
]);

function isBundledFolder(folder: LibraryFolder): boolean {
  const icon = bundledFolderIcons.get(folder.id);
  const subject = subjects.find(({ id }) => id === folder.id);
  return Boolean(icon && subject && folder.icon === icon && folder.name === subject.code &&
    folder.description === subject.name && folder.color === subject.color);
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("lectures")) {
        db.createObjectStore("lectures", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("bookmarks")) {
        db.createObjectStore("bookmarks", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("folders")) {
        db.createObjectStore("folders", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("slideAudio")) {
        const store = db.createObjectStore("slideAudio", { keyPath: "slideId" });
        store.createIndex("lectureId", "lectureId", { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error("Failed to open IndexedDB"));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  const result = await reqToPromise<T[]>(tx.objectStore(storeName).getAll());
  await txDone(tx);
  return result;
}

async function getByKey<T>(storeName: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  const result = await reqToPromise<T | undefined>(tx.objectStore(storeName).get(key));
  await txDone(tx);
  return result;
}

async function putOne<T>(storeName: StoreName, value: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).put(value);
  await txDone(tx);
}

async function deleteOne(storeName: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

async function getDiscardedCaptureIds(tx: IDBTransaction): Promise<Set<string>> {
  const range = IDBKeyRange.bound(discardedCapturePrefix, `${discardedCapturePrefix}\uffff`);
  const keys = await reqToPromise(tx.objectStore("meta").getAllKeys(range));
  return new Set(keys.map((key) => String(key).slice(discardedCapturePrefix.length)));
}

async function deleteStoredLectureAudio(tx: IDBTransaction, lectureIds: readonly string[]): Promise<void> {
  if (!lectureIds.length) return;
  const audio = tx.objectStore("slideAudio");
  const byLecture = audio.index("lectureId");
  const keys = await Promise.all(lectureIds.map((id) => reqToPromise(byLecture.getAllKeys(id))));
  for (const key of keys.flat()) audio.delete(key);
}

export async function editLibrary(
  plan: (records: LibraryRecords) => LibraryChanges | undefined,
): Promise<LibraryChanges | undefined> {
  const db = await openDb();
  const tx = db.transaction(["lectures", "folders", "slideAudio"], "readwrite");
  const lectures = tx.objectStore("lectures");
  const folders = tx.objectStore("folders");
  try {
    const [currentLectures, currentFolders] = await Promise.all([
      reqToPromise<Lecture[]>(lectures.getAll()),
      reqToPromise<LibraryFolder[]>(folders.getAll()),
    ]);
    const changes = plan({ lectures: currentLectures, folders: currentFolders });
    if (changes) {
      if (changes.deleteAudioIds) await deleteStoredLectureAudio(tx, changes.deleteAudioIds);
      for (const lecture of changes.lectures ?? []) lectures.put(lecture);
      for (const folder of changes.folders ?? []) folders.put(folder);
      if (changes.deleteFolderId) folders.delete(changes.deleteFolderId);
    }
    await txDone(tx);
    return changes;
  } catch (error) {
    try { tx.abort(); } catch {}
    throw error;
  }
}

export async function insertSharedLecture(lecture: Lecture): Promise<Lecture> {
  const db = await openDb();
  const tx = db.transaction(["lectures", "meta"], "readwrite");
  const store = tx.objectStore("lectures");
  const [existing, discarded] = await Promise.all([
    reqToPromise<Lecture | undefined>(store.get(lecture.id)),
    reqToPromise(tx.objectStore("meta").getKey(`${discardedCapturePrefix}${lecture.id}`)),
  ]);
  if (!existing && !discarded) store.add(lecture);
  await txDone(tx);
  if (discarded || existing?.deleted) throw new Error("This recording has been deleted.");
  return existing ?? lecture;
}

export const getAllLectures = () => getAllFromStore<Lecture>("lectures");

async function saveSlideText(
  lectureId: string,
  slideId: string,
  fields: Partial<Pick<Slide, "polished" | "personal">>,
): Promise<boolean> {
  if (typeof chrome !== "undefined" && chrome.runtime?.id) {
    const result = await chrome.runtime.sendMessage({
      action: "UPDATE_SLIDE_FIELDS", lectureId, slideId, fields,
    });
    return result?.status === "saved";
  }
  const db = await openDb();
  const tx = db.transaction("lectures", "readwrite");
  const store = tx.objectStore("lectures");
  const lecture = await reqToPromise<Lecture | undefined>(store.get(lectureId));
  const slide = lecture?.slides.find(({ id }) => id === slideId);
  if (lecture && slide && !lecture.deleted) {
    Object.assign(slide, fields);
    store.put(lecture);
  }
  await txDone(tx);
  if (!slide || lecture?.deleted) return false;
  broadcastSync("slide-fields-updated");
  return true;
}

export async function saveSlidePolish(lectureId: string, slideId: string, polished: string): Promise<void> {
  if (!await saveSlideText(lectureId, slideId, { polished })) {
    throw new Error("Could not save the polished slide.");
  }
}

export const saveSlideStudyNote = (lectureId: string, slideId: string, personal: string) =>
  saveSlideText(lectureId, slideId, { personal });

export async function saveSlideQuickNote(lectureId: string, slideId: string, note: QuickNote): Promise<boolean> {
  if (typeof chrome !== "undefined" && chrome.runtime?.id) {
    const { id: noteId, ...fields } = note;
    const result = await chrome.runtime.sendMessage({
      action: "UPDATE_SLIDE_QUICK_NOTE", lectureId, slideId, noteId, create: true, ...fields,
    });
    return result?.status === "saved";
  }
  const db = await openDb();
  const tx = db.transaction("lectures", "readwrite");
  const store = tx.objectStore("lectures");
  const lecture = await reqToPromise<Lecture | undefined>(store.get(lectureId));
  const slide = !lecture?.deleted && lecture?.slides.find(({ id }) => id === slideId);
  if (lecture && slide) {
    const notes = getSlideQuickNotes(slide);
    if (!notes.some(({ id }) => id === note.id)) {
      slide.quickNotes = [note, ...notes];
      delete slide.quickNote;
      store.put(lecture);
    }
  }
  await txDone(tx);
  if (slide) broadcastSync("slide-quick-notes-updated");
  return Boolean(slide);
}

export async function editSlideQuickNote(lectureId: string, slideId: string, noteId: string, text: string | null): Promise<boolean> {
  const remove = text === null;
  if (typeof chrome !== "undefined" && chrome.runtime?.id) {
    const result = await chrome.runtime.sendMessage({ action: "UPDATE_SLIDE_QUICK_NOTE", lectureId, slideId, noteId, text, remove });
    return result?.status === (remove ? "deleted" : "saved");
  }
  if (text !== null && !text.trim()) return false;
  const db = await openDb();
  const tx = db.transaction("lectures", "readwrite");
  const store = tx.objectStore("lectures");
  const lecture = await reqToPromise<Lecture | undefined>(store.get(lectureId));
  const slide = !lecture?.deleted && lecture?.slides.find(({ id }) => id === slideId);
  const saved = Boolean(slide && editCapturedQuickNote(slide, { noteId, text: text ?? "", remove }, Date.now) !== "not-found");
  if (saved) store.put(lecture);
  await txDone(tx);
  if (saved) broadcastSync("slide-quick-notes-updated");
  return saved;
}

export const getAllBookmarks = () => getAllFromStore<Bookmark>("bookmarks");
export async function putBookmark(bookmark: Bookmark): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["bookmarks", "meta"], "readwrite");
  const discarded = await reqToPromise(tx.objectStore("meta").getKey(`${discardedCapturePrefix}${bookmark.lectureId}`));
  if (!discarded) tx.objectStore("bookmarks").put(bookmark);
  await txDone(tx);
}
export const deleteBookmark = (id: string) => deleteOne("bookmarks", id);

export async function updateBookmarkNote(id: string, note: string): Promise<boolean> {
  const db = await openDb();
  const tx = db.transaction("bookmarks", "readwrite");
  const store = tx.objectStore("bookmarks");
  const bookmark = await reqToPromise<Bookmark | undefined>(store.get(id));
  if (bookmark) store.put({ ...bookmark, note });
  await txDone(tx);
  return Boolean(bookmark);
}

export const getAllFolders = () => getAllFromStore<LibraryFolder>("folders");

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const record = await getByKey<{ key: string; value: T }>("meta", key);
  return record?.value;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await putOne("meta", { key, value });
}

export async function saveLectureAppearance(lectureId: string, appearance: Appearance): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["lectures", "meta"], "readwrite");
  const lecture = await reqToPromise<Lecture | undefined>(tx.objectStore("lectures").get(lectureId));
  if (!lecture || lecture.deleted) {
    await txDone(tx);
    throw new Error("The lecture is no longer available.");
  }
  const meta = tx.objectStore("meta");
  const record = await reqToPromise<{ value: Record<string, Appearance> } | undefined>(
    meta.get("lectureAppearances"),
  );
  meta.put({
    key: "lectureAppearances",
    value: { ...record?.value, [lectureId]: appearance },
  });
  await txDone(tx);
  broadcastSync("lecture-appearance-updated");
}

export async function getSlideAudio(slideId: string): Promise<SlideAudioRecord | undefined> {
  return getByKey<SlideAudioRecord>("slideAudio", slideId);
}

export async function saveSlideAudioBlob(
  slideId: string,
  lectureId: string,
  blob: Blob,
  mimeType: string,
  durationSec: number,
): Promise<void> {
  if (!slideId || !lectureId || !blob || blob.size === 0) return;
  const db = await openDb();
  const tx = db.transaction(["slideAudio", "lectures", "meta"], "readwrite");
  const [discarded, lecture] = await Promise.all([
    reqToPromise(tx.objectStore("meta").getKey(`${discardedCapturePrefix}${lectureId}`)),
    reqToPromise<Lecture | undefined>(tx.objectStore("lectures").get(lectureId)),
  ]);
  if (discarded || (lecture?.deleted && !lecture.pendingAudioDeletion)) {
    await txDone(tx);
    return;
  }
  const store = tx.objectStore("slideAudio");
  const existing = (await reqToPromise(store.get(slideId))) as SlideAudioRecord | undefined;
  const chunks = existing ? [...existing.chunks, blob] : [blob];
  const next: SlideAudioRecord = {
    slideId,
    lectureId,
    mimeType: mimeType || existing?.mimeType || "audio/webm",
    chunks,
    durationSec: (existing?.durationSec || 0) + durationSec,
    updatedAt: Date.now(),
  };
  store.put(next);
  await txDone(tx);
}

export async function getLectureAudioSlideIds(lectureId: string): Promise<string[]> {
  if (!lectureId) return [];
  try {
    const db = await openDb();
    const tx = db.transaction("slideAudio", "readonly");
    const store = tx.objectStore("slideAudio");
    const idx = store.index("lectureId");
    const rows = (await reqToPromise(idx.getAll(lectureId))) as SlideAudioRecord[];
    await txDone(tx);
    return rows.filter((r) => r.chunks && r.chunks.length > 0).map((r) => r.slideId);
  } catch {
    return [];
  }
}

let sharedBroadcastChannel: BroadcastChannel | null = null;

export function broadcastSync(reason = "db-updated"): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    if (!sharedBroadcastChannel) {
      sharedBroadcastChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    }
    sharedBroadcastChannel.postMessage({ type: "DB_UPDATED", reason, ts: Date.now() });
  } catch {
    sharedBroadcastChannel = null;
  }
}

export function subscribeSync(onUpdate: (reason: string) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.onmessage = (event) => {
      if (event.data?.type === "DB_UPDATED") {
        onUpdate(event.data.reason || "db-updated");
      }
    };
    return () => channel.close();
  } catch {
    return () => {};
  }
}

async function repairStoredTranscript(lectureId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("lectures", "readwrite");
  const store = tx.objectStore("lectures");
  const latest = await reqToPromise<Lecture | undefined>(store.get(lectureId));
  if (latest) {
    const { lecture, changed } = sanitizeLectureTranscripts(latest);
    if (changed) store.put(lecture);
  }
  await txDone(tx);
}

export async function readFullSnapshot(options?: {
  skipWriteBackLectureId?: string | null;
}): Promise<JotDownSnapshot> {
  const skipId = options?.skipWriteBackLectureId || null;
  const [rawLectures, bookmarks, folders, rawAppearance, lectureAppearances, rawAiModel, rawWhisperMode] = await Promise.all([
    getAllLectures(),
    getAllBookmarks(),
    getAllFolders(),
    getMeta<Partial<Appearance>>("appearance"),
    getMeta<Record<string, Appearance>>("lectureAppearances"),
    getMeta<LocalAiModelId>("aiModel"),
    getMeta<WhisperMode>("whisperMode"),
  ]);

  const lectures = rawLectures.map((item) => {
    const { lecture: cleaned, changed } = sanitizeLectureTranscripts(item);
    // Never write back the active live-capturing lecture from the Dashboard:
    // background.js owns all writes to it via enqueueDbWrite (prevents overwriting incoming captions/slides).
    if (changed && item.id !== skipId) {
      // Repair the current record so a snapshot cannot undo newer Study Notes edits.
      repairStoredTranscript(item.id).catch(() => {});
    }
    return cleaned;
  });

  return {
    lectures,
    bookmarks,
    folders: folders.filter((folder) => !isBundledFolder(folder)),
    appearance: normalizeAppearance(rawAppearance),
    lectureAppearances: lectureAppearances ?? {},
    aiModel: rawAiModel === "SmolLM2-360M-Instruct" ? rawAiModel : "Qwen2.5-0.5B-Instruct",
    whisperMode: normalizeWhisperMode(rawWhisperMode),
  };
}

export async function restoreLibraryBackup(data: BackupPayload): Promise<JotDownSnapshot> {
  const folders = (data.folders ?? []).filter((folder) => !isBundledFolder(folder));
  const db = await openDb();
  const tx = db.transaction(["lectures", "bookmarks", "folders", "meta", "slideAudio"], "readwrite");
  try {
    const [discarded, currentLectures] = await Promise.all([
      getDiscardedCaptureIds(tx),
      reqToPromise<Lecture[]>(tx.objectStore("lectures").getAll()),
    ]);
    const snapshot = prepareLibraryRestore({ ...data, folders }, new Set([...bundledLectureIds, ...discarded]));
    const restoredIds = new Set(snapshot.lectures.filter(({ deleted }) => !deleted).map(({ id }) => id));
    const abandonedDeletions = currentLectures.filter(({ id, deleted, pendingAudioDeletion }) =>
      deleted && pendingAudioDeletion && !restoredIds.has(id),
    );
    await deleteStoredLectureAudio(tx, abandonedDeletions.map(({ id }) => id));
    for (const name of ["lectures", "bookmarks", "folders"] as const) {
      const store = tx.objectStore(name);
      store.clear();
      for (const record of snapshot[name]) store.put(record);
    }

    const meta = tx.objectStore("meta");
    meta.put({ key: "appearance", value: snapshot.appearance });
    meta.put({ key: "lectureAppearances", value: snapshot.lectureAppearances });
    meta.put({ key: "aiModel", value: snapshot.aiModel });
    meta.put({ key: "whisperMode", value: snapshot.whisperMode });
    meta.put({ key: "seeded", value: true });

    await txDone(tx);
    return snapshot;
  } catch (error) {
    try { tx.abort(); } catch {}
    throw error;
  }
}

async function removeBundledLectures() {
  const db = await openDb();
  const tx = db.transaction(["lectures", "bookmarks", "slideAudio", "meta"], "readwrite");
  const meta = tx.objectStore("meta");
  if (!(await reqToPromise(meta.get("bundledLecturesRemoved")))) {
    const lectures = tx.objectStore("lectures");
    const bookmarks = tx.objectStore("bookmarks");
    const audio = tx.objectStore("slideAudio");
    const audioByLecture = audio.index("lectureId");
    const [savedBookmarks, bundledAudioKeys] = await Promise.all([
      reqToPromise<Bookmark[]>(bookmarks.getAll()),
      Promise.all([...bundledLectureIds].map((id) => reqToPromise(audioByLecture.getAllKeys(id)))),
    ]);
    for (const id of bundledLectureIds) lectures.delete(id);
    for (const { id, lectureId } of savedBookmarks) {
      if (bundledLectureIds.has(lectureId)) bookmarks.delete(id);
    }
    for (const key of bundledAudioKeys.flat()) audio.delete(key);
    meta.put({ key: "bundledLecturesRemoved", value: true });
  }
  await txDone(tx);
}

async function removeBundledFolders() {
  const db = await openDb();
  const tx = db.transaction(["folders", "lectures"], "readwrite");
  const folders = tx.objectStore("folders");
  const candidates = await Promise.all([...bundledFolderIcons.keys()].map((id) =>
    reqToPromise<LibraryFolder | undefined>(folders.get(id)),
  ));
  const removedFolderIds = new Set<string>();
  for (const folder of candidates) {
    if (folder && isBundledFolder(folder)) {
      folders.delete(folder.id);
      removedFolderIds.add(folder.id);
    }
  }

  if (removedFolderIds.size) {
    const request = tx.objectStore("lectures").openCursor();
    let cursor = await reqToPromise(request);
    while (cursor) {
      const lecture = cursor.value as Lecture;
      if (lecture.folderId && removedFolderIds.has(lecture.folderId)) {
        cursor.update({ ...lecture, folderId: null });
      }
      cursor.continue();
      cursor = await reqToPromise(request);
    }
  }
  await txDone(tx);
}

export async function loadOrSeedDatabase(legacyStorageKey: string): Promise<JotDownSnapshot> {
  await removeBundledLectures();
  await removeBundledFolders();
  const alreadySeeded = await getMeta<boolean>("seeded");
  if (alreadySeeded) {
    return readFullSnapshot();
  }

  try {
    const legacyRaw = localStorage.getItem(legacyStorageKey);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as {
        lectures?: Lecture[];
        bookmarks?: Bookmark[];
        folders?: LibraryFolder[];
        appearance?: Partial<Appearance>;
      };
      const savedFolders = Array.isArray(parsed.folders)
        ? parsed.folders.filter((folder) => !isBundledFolder(folder))
        : [];
      const db = await openDb();
      const tx = db.transaction(["lectures", "bookmarks", "folders", "meta"], "readwrite");
      const lectureStore = tx.objectStore("lectures");
      const bookmarkStore = tx.objectStore("bookmarks");
      const folderStore = tx.objectStore("folders");
      const [existingLectureKeys, existingBookmarkKeys, existingFolderKeys] = await Promise.all([
        reqToPromise(lectureStore.getAllKeys()),
        reqToPromise(bookmarkStore.getAllKeys()),
        reqToPromise(folderStore.getAllKeys()),
      ]);
      const existingLectureIds = new Set(existingLectureKeys);
      const existingBookmarkIds = new Set(existingBookmarkKeys);
      const folderIds = new Set([
        ...existingFolderKeys.filter((key) => typeof key === "string"),
        ...savedFolders.map(({ id }) => id),
      ]);
      for (const lecture of parsed.lectures || []) {
        if (bundledLectureIds.has(lecture.id) || existingLectureIds.has(lecture.id)) continue;
        lectureStore.put(unfileMissingFolder(lecture, folderIds));
      }
      for (const bookmark of parsed.bookmarks || []) {
        if (!bundledLectureIds.has(bookmark.lectureId) && !existingBookmarkIds.has(bookmark.id)) {
          bookmarkStore.put(bookmark);
        }
      }
      for (const folder of savedFolders) folderStore.put(folder);
      const metaStore = tx.objectStore("meta");
      metaStore.put({ key: "appearance", value: normalizeAppearance(parsed.appearance) });
      metaStore.put({ key: "aiModel", value: "Qwen2.5-0.5B-Instruct" });
      metaStore.put({ key: "whisperMode", value: "auto" });
      metaStore.put({ key: "seeded", value: true });
      await txDone(tx);

      localStorage.removeItem(legacyStorageKey);
      broadcastSync("legacy-migration");
      return readFullSnapshot();
    }
  } catch {
  }

  // Initialize preferences alongside any captures already saved by the extension.
  await Promise.all([
    setMeta("appearance", defaultAppearance),
    setMeta("aiModel", "Qwen2.5-0.5B-Instruct"),
    setMeta("whisperMode", "auto"),
    setMeta("seeded", true),
  ]);
  broadcastSync("initial-seed");
  return readFullSnapshot();
}
