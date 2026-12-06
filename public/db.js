// Keep this database schema in sync with src/db/jotdownDb.ts.

const JotDownDB = (() => {
  const DB_NAME = "jotdown-db";
  const DB_VERSION = 2;
  const SYNC_CHANNEL_NAME = "jotdown-sync";
  let dbPromise = null;

  function open() {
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
        reject(request.error || new Error("Failed to open jotdown-db"));
      };
    });
    return dbPromise;
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
    });
  }

  async function getLecture(id) {
    const db = await open();
    const tx = db.transaction("lectures", "readonly");
    const result = await reqToPromise(tx.objectStore("lectures").get(id));
    await txDone(tx);
    return result;
  }

  async function putLecture(lecture, { uniqueTitle = false } = {}) {
    const db = await open();
    const tx = db.transaction("lectures", "readwrite");
    const store = tx.objectStore("lectures");
    if (uniqueTitle) {
      const title = await getAvailableLectureTitle(store, lecture.title, lecture.id);
      lecture = { ...lecture, title };
    }
    store.put(lecture);
    await txDone(tx);
    return lecture.title;
  }

  async function getAvailableLectureTitle(store, baseTitle, lectureId) {
    const titles = new Set();
    const request = store.openCursor();
    let cursor = await reqToPromise(request);
    while (cursor) {
      const lecture = cursor.value;
      if (lecture.id !== lectureId && typeof lecture.title === "string") {
        titles.add(lecture.title.trim().toLowerCase());
      }
      cursor.continue();
      cursor = await reqToPromise(request);
    }

    let title = baseTitle;
    for (let number = 2; titles.has(title.toLowerCase()); number++) {
      title = `${baseTitle} (${number})`;
    }
    return title;
  }

  function hasMatchingLectureTitle(store, title, lectureId) {
    const normalizedTitle = title.trim().toLowerCase();
    return new Promise((resolve, reject) => {
      const request = store.openCursor();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve(false);
          return;
        }
        const lecture = cursor.value;
        if (lecture.id !== lectureId && !lecture.deleted && typeof lecture.title === "string" &&
            lecture.title.trim().toLowerCase() === normalizedTitle) {
          resolve(true);
          return;
        }
        cursor.continue();
      };
    });
  }

  async function hasLectureTitle(title, lectureId) {
    const db = await open();
    const tx = db.transaction("lectures", "readonly");
    return hasMatchingLectureTitle(tx.objectStore("lectures"), title, lectureId);
  }

  async function getLectureBookmarks(lectureId) {
    const db = await open();
    const tx = db.transaction("bookmarks", "readonly");
    const bookmarks = await reqToPromise(tx.objectStore("bookmarks").getAll());
    await txDone(tx);
    return bookmarks.filter((bookmark) => bookmark.lectureId === lectureId);
  }

  async function discardCapture(lectureId) {
    const db = await open();
    const tx = db.transaction(["lectures", "bookmarks", "slideAudio", "meta"], "readwrite");
    const bookmarks = tx.objectStore("bookmarks");
    const audio = tx.objectStore("slideAudio");
    const [savedBookmarks, audioKeys] = await Promise.all([
      reqToPromise(bookmarks.getAll()),
      reqToPromise(audio.index("lectureId").getAllKeys(lectureId)),
    ]);

    tx.objectStore("lectures").delete(lectureId);
    for (const bookmark of savedBookmarks) {
      if (bookmark.lectureId === lectureId) bookmarks.delete(bookmark.id);
    }
    for (const key of audioKeys) audio.delete(key);
    // A stale dashboard snapshot or pending audio write must not restore this capture.
    tx.objectStore("meta").put({ key: `discardedCapture:${lectureId}`, value: true });
    await txDone(tx);
  }

  async function saveBookmarkNote(bookmark, createIfMissing) {
    const db = await open();
    const tx = db.transaction("bookmarks", "readwrite");
    const store = tx.objectStore("bookmarks");
    const existing = await reqToPromise(store.get(bookmark.id));
    const matches = existing?.lectureId === bookmark.lectureId && existing.slideId === bookmark.slideId;
    let saved;
    if (matches || (!existing && createIfMissing)) {
      saved = { ...(existing || bookmark), note: bookmark.note };
      store.put(saved);
    }
    await txDone(tx);
    return saved;
  }

  async function deleteSlideBookmark(lectureId, slideId, bookmarkId) {
    const db = await open();
    const tx = db.transaction("bookmarks", "readwrite");
    const store = tx.objectStore("bookmarks");
    const bookmark = await reqToPromise(store.get(bookmarkId));
    const matches = bookmark?.lectureId === lectureId && bookmark.slideId === slideId;
    if (matches) store.delete(bookmarkId);
    await txDone(tx);
    return matches;
  }

  async function saveSlideAudioBlob(slideId, lectureId, blob, mimeType, durationSec) {
    if (!slideId || !lectureId || !blob || blob.size === 0) return;
    const db = await open();
    const tx = db.transaction(["slideAudio", "lectures"], "readwrite");
    const store = tx.objectStore("slideAudio");
    const [lecture, existing] = await Promise.all([
      reqToPromise(tx.objectStore("lectures").get(lectureId)),
      reqToPromise(store.get(slideId)),
    ]);
    if (lecture?.deleted && !lecture.pendingAudioDeletion) {
      await txDone(tx);
      return;
    }
    const chunks = existing && Array.isArray(existing.chunks) ? [...existing.chunks, blob] : [blob];
    store.put({
      slideId,
      lectureId,
      mimeType: mimeType || existing?.mimeType || "audio/webm",
      chunks,
      durationSec: (existing?.durationSec || 0) + (Number(durationSec) || 0),
      updatedAt: Date.now(),
    });
    await txDone(tx);
  }

  let syncChannel = null;

  function broadcastSync(reason = "background-update") {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      if (!syncChannel) {
        syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      }
      syncChannel.postMessage({ type: "DB_UPDATED", reason, ts: Date.now() });
    } catch {
      syncChannel = null;
    }
  }

  return {
    open,
    getLecture,
    putLecture,
    discardCapture,
    hasLectureTitle,
    getLectureBookmarks,
    saveBookmarkNote,
    deleteSlideBookmark,
    saveSlideAudioBlob,
    broadcastSync,
  };
})();
