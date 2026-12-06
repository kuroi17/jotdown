const { getCaptureWhisperOverride } = JotDownLiveCapture;

const DEFAULT_STATE = {
  isCapturing: false,
  isPaused: false,
  capturingTabId: null,
  capturedMeetRoomCode: "",
  activeLectureId: null,
  activeSlideId: null,
  lastCompletedLectureId: null,
  slideCount: 0,
  wordCount: 0,
  subject: "",
  whisperMode: "auto",
  captureWhisperMode: null,
  audioFallbackActive: false,
};

const CONTENT_SCRIPT_FILES = [
  "content/overlay-styles.js",
  "content/slide-math.js",
  "content/caption-dom.js",
  "content/caption-scraper.js",
  "content/local-audio.js",
  "content/meet-prompt.js",
  "content.js",
];

// Sequential IndexedDB write queue to prevent read-modify-write races
let writeQueue = Promise.resolve();
function enqueueDbWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

function toggleMeetBackgroundKeepAlive(tabId, enabled) {
  if (!tabId || !chrome.scripting?.executeScript) return;
  chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      args: [Boolean(enabled)],
      func: (isActive) => {
        window.__JOTDOWN_KEEPALIVE__ = isActive;
        if (window.__JOTDOWN_RAF_PATCHED__) return;
        window.__JOTDOWN_RAF_PATCHED__ = true;
        const origRAF = window.requestAnimationFrame.bind(window);
        const origCAF = window.cancelAnimationFrame.bind(window);
        const timerIds = new Map();
        let fakeId = 900000000;

        window.requestAnimationFrame = function (cb) {
          if (window.__JOTDOWN_KEEPALIVE__ && document.hidden) {
            const id = ++fakeId;
            const tid = window.setTimeout(() => {
              timerIds.delete(id);
              try {
                cb(performance.now());
              } catch {}
            }, 60);
            timerIds.set(id, tid);
            return id;
          }
          return origRAF(cb);
        };

        window.cancelAnimationFrame = function (id) {
          if (timerIds.has(id)) {
            window.clearTimeout(timerIds.get(id));
            timerIds.delete(id);
            return;
          }
          return origCAF(id);
        };
      },
    })
    .catch(() => {});
}

function extractMeetRoomCodeFromUrl(urlStr) {
  try {
    const u = new URL(urlStr || "");
    if (u.hostname !== "meet.google.com") return "";
    const seg = (u.pathname || "").replace(/^\/+/, "").split("/")[0] || "";
    return /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(seg) || /^jot-test/i.test(seg) ? seg.toLowerCase() : "";
  } catch {
    return "";
  }
}
