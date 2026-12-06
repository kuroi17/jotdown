const captureLectureStorage = {
  getCaptureState: () =>
    chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId", "captureEpoch"]),
  getLecture: (lectureId) => JotDownDB.getLecture(lectureId),
  saveLecture: (lecture) => JotDownDB.putLecture(lecture),
};

async function getBookmarkedSlideIds(lectureId) {
  const bookmarks = await JotDownDB.getLectureBookmarks(lectureId).catch(() => []);
  return new Set(bookmarks.map((bookmark) => bookmark.slideId).filter(Boolean));
}

async function publishCaptureUpdate(lectureId, fields, reason) {
  const { activeLectureId } = await chrome.storage.local.get("activeLectureId");
  const active = activeLectureId === lectureId;
  await chrome.storage.local.set({ ...(active ? fields : {}), lastSyncAt: Date.now() });
  JotDownDB.broadcastSync(reason);
  return active;
}

const captureCaption = new JotDownLiveCapture.CaptureCaptionUseCase({
  ...captureLectureStorage,
  publishCaptionUpdate: (lectureId, counts) =>
    publishCaptureUpdate(lectureId, counts, "caption-captured"),
});

const captureSlide = new JotDownLiveCapture.CaptureSlideUseCase({
  ...captureLectureStorage,
  getBookmarkedSlideIds,
  async publishSlideUpdate(lectureId, { slideId, slideCount }) {
    const active = await publishCaptureUpdate(
      lectureId,
      { activeSlideId: slideId, slideCount },
      "slide-captured",
    );
    if (active) {
      chrome.runtime.sendMessage({ action: "OFFSCREEN_UPDATE_SLIDE", slideId }).catch(() => {});
    }
  },
});

function readCaptureSession() {
  return chrome.storage.local.get([
    "isCapturing",
    "isPaused",
    "activeLectureId",
    "capturingTabId",
    "capturedMeetRoomCode",
    "captureEpoch",
    "capturePausedAt",
    "capturePausedMs",
    "startTime",
    "whisperMode",
    "aiModel",
  ]);
}

const captureSession = new JotDownLiveCapture.CaptureSessionUseCases(
  {
    ...captureLectureStorage,
    readSession: readCaptureSession,
    hasLectureTitle: (title, exceptLectureId) => JotDownDB.hasLectureTitle(title, exceptLectureId),
    saveLecture: (lecture, uniqueTitle) => JotDownDB.putLecture(lecture, { uniqueTitle }),
    discardLecture: (lectureId) => JotDownDB.discardCapture(lectureId),
    getBookmarkedSlideIds,
    async activateSession({ tabId, roomCode, lectureId, subject, whisperMode, startTime }) {
      await chrome.storage.local.set({
        isCapturing: true,
        isPaused: false,
        capturingTabId: tabId,
        capturedMeetRoomCode: roomCode,
        activeLectureId: lectureId,
        activeSlideId: null,
        slideCount: 0,
        wordCount: 0,
        subject,
        captureWhisperMode: whisperMode,
        startTime,
        capturePausedAt: null,
        capturePausedMs: 0,
        captureEpoch: 0,
      });
      toggleMeetBackgroundKeepAlive(tabId, true);
      if (typeof tabId === "number" && chrome.action?.setBadgeText) {
        chrome.action.setBadgeBackgroundColor({ tabId, color: "#dc2626" }).catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        chrome.action.setTitle({ tabId, title: "JotDown — Recording lecture" }).catch(() => {});
      }
    },
    async attachAudio({ tabId, lectureId, lectureTitle, whisperMode, aiModel }) {
      let primed =
        (await hasOffscreenDocument()) &&
        (await chrome.storage.local.get("audioFallbackActive")).audioFallbackActive;
      if (!primed && typeof tabId === "number")
        primed = await primeCaptureAudio(tabId, whisperMode).catch(() => false);
      if (!primed) return false;
      const attached = await sendOffscreenMessage({
        action: "OFFSCREEN_ATTACH_SESSION",
        lectureId,
        lectureTitle,
        activeSlideId: null,
        captureEpoch: 0,
        whisperMode,
        aiModel,
      }).catch(() => null);
      return Boolean(attached?.ok);
    },
    savePause: (state) => chrome.storage.local.set(state),
    async publishSubject(subject) {
      await chrome.storage.local.set({ subject });
      JotDownDB.broadcastSync("lecture-subject-updated");
    },
    async stopRecording(tabId) {
      await stopOffscreenDocument().catch((error) =>
        console.warn("Could not stop JotDown tab audio:", error),
      );
      toggleMeetBackgroundKeepAlive(tabId, false);
      if (chrome.action?.setBadgeText) {
        chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
        chrome.action.setTitle({ tabId, title: "JotDown Lecture Capture" }).catch(() => {});
      }
    },
    async finishSession(outcome) {
      const finalFields =
        outcome.status === "discarded"
          ? {
              subject: "",
              startTime: null,
              slideCount: 0,
              wordCount: 0,
              lastDiscardedLectureId: outcome.lectureId,
            }
          : outcome.lectureId
            ? { lastCompletedLectureId: outcome.lectureId }
            : {};
      await chrome.storage.local.set({
        isCapturing: false,
        isPaused: false,
        capturePausedAt: null,
        capturePausedMs: 0,
        captureEpoch: 0,
        capturingTabId: null,
        capturedMeetRoomCode: "",
        activeLectureId: null,
        activeSlideId: null,
        captureWhisperMode: null,
        audioFallbackActive: false,
        ...finalFields,
      });
      JotDownDB.broadcastSync(
        outcome.status === "discarded" ? "session-discarded" : "session-stopped",
      );
    },
    publishStarted: () => JotDownDB.broadcastSync("session-started"),
  },
  Date.now,
);

const captureAnnotations = new JotDownLiveCapture.CaptureAnnotationUseCases(
  {
    ...captureLectureStorage,
    readSession: readCaptureSession,
    listBookmarks: (lectureId) => JotDownDB.getLectureBookmarks(lectureId),
    saveBookmark: (bookmark, createIfMissing) =>
      JotDownDB.saveBookmarkNote(bookmark, createIfMissing),
    deleteBookmark: (lectureId, slideId, bookmarkId) =>
      JotDownDB.deleteSlideBookmark(lectureId, slideId, bookmarkId),
    async publishChange(reason) {
      const now = Date.now();
      await chrome.storage.local.set({ lastSyncAt: now, lastEntrySyncAt: now });
      JotDownDB.broadcastSync(reason);
    },
  },
  Date.now,
  () => `b-${crypto.randomUUID()}`,
);

const captureTranscript = new JotDownLiveCapture.CaptureTranscriptUseCases({
  ...captureLectureStorage,
  async publishSlideEdit() {
    await chrome.storage.local.set({ lastSyncAt: Date.now() });
    JotDownDB.broadcastSync("slide-fields-updated");
  },
  async publishVerification(counts) {
    await chrome.storage.local.set({ ...counts, lastSyncAt: Date.now() });
    JotDownDB.broadcastSync("whisper-slide-verified");
  },
});

const captureAudio = new JotDownLiveCapture.CaptureAudioUseCases({
  ...captureLectureStorage,
  getAudioState: () =>
    chrome.storage.local.get([
      "isCapturing",
      "capturingTabId",
      "isPaused",
      "activeLectureId",
      "activeSlideId",
      "captureEpoch",
      "captureWhisperMode",
      "whisperMode",
      "aiModel",
      "audioFallbackActive",
    ]),
  saveAudio: (...args) => JotDownDB.saveSlideAudioBlob(...args),
  async publishAudioSaved() {
    await chrome.storage.local.set({ lastSyncAt: Date.now() });
    JotDownDB.broadcastSync("slide-audio-saved");
  },
  async enqueueVerification(job) {
    await ensureOffscreenDocument().catch(() => {});
    void sendOffscreenMessage({ action: "OFFSCREEN_ENQUEUE_SAVED_SLIDE", ...job }).catch(() => {});
  },
  async startTabAudio(tabId, session) {
    const streamId = await prepareTabAudioStream(tabId);
    const result = await sendOffscreenMessage(
      { action: "OFFSCREEN_START_CAPTURE", streamId, ...session },
      1,
    );
    if (result?.ok) return { ok: true };
    const error =
      result?.error ||
      (result?.reason === "no-primed-stream"
        ? "Chrome’s tab audio track ended before recording could start."
        : "The recorder stopped responding while opening the tab audio stream.");
    console.warn("[JotDown] Tab audio connection failed:", error);
    return { ok: false, error };
  },
  async publishAudioStarted(tabId) {
    await chrome.storage.local.set({ audioFallbackActive: true, lastSyncAt: Date.now() });
    if (chrome.action?.setBadgeText) {
      chrome.action.setBadgeBackgroundColor({ tabId, color: "#dc2626" }).catch(() => {});
      chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
    }
    JotDownDB.broadcastSync("audio-fallback-started");
  },
  setWhisperOverride: (captureWhisperMode) => chrome.storage.local.set({ captureWhisperMode }),
  stopAudio: () => stopOffscreenDocument(),
});
