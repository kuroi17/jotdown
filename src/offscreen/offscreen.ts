import { getSlideAudio, saveSlideAudioBlob } from "../db/jotdownDb";
import type { LocalAiModelId, WhisperMode } from "../core/domain/lecture";
import type { RuntimeAction, RuntimeMessage, RuntimeResponse } from "../extension/messages";
import { cancelLocalPolish, polishSlideLocally } from "../ai/localPolisher";
import { transcribeSamplesLocally } from "../ai/localWhisper";
import { cleanWhisperOutput, isWhisperHallucination } from "../core/domain/captionQuality";
import { canPolishLiveAudio, canVerifyLiveAudio } from "../core/domain/captureAudio";

const SAMPLE_RATE = 16000;
const MIN_RMS_THRESHOLD = 0.009;
const MAX_SLIDE_AUDIO_SEC = 360; // Cap per-slide compressed recording at 6 mins (~1.1MB)

let detectedDevice: "webgpu" | "wasm" | null = null;
let playbackAudioEl: HTMLAudioElement | null = null;
let mediaStream: MediaStream | null = null;

// Per-slide Opus MediaRecorder (lightweight ~24kbps for Post-Lecture Whisper Verification)
let mediaRecorder: MediaRecorder | null = null;
let recorderSlideId: string | null = null;
let recorderStartedAt = 0;
let recorderPausedAt: number | null = null;
let recorderPausedMs = 0;
let recordedSlideSeconds = 0;
const pendingAudioWrites = new Set<Promise<void>>();

let sessionAttached = false;
let currentLectureId: string | null = null;
let currentLectureTitle = "";
let currentSlideId: string | null = null;
let isPaused = false;
let captureEpoch = 0;
let activeWhisperMode: WhisperMode = "auto";
let activeAiModel: LocalAiModelId = "Qwen2.5-0.5B-Instruct";
let livePolishDisabled = false;

type PendingSlideJob = {
  lectureId: string;
  slideId: string;
  blob: Blob;
  mimeType: string;
  durationSec: number;
};
let slideProcessQueue: PendingSlideJob[] = [];
let isDrainingSlideQueue = false;
let activeSlideJob: AbortController | null = null;

type TabAudioConstraints = MediaTrackConstraints & {
  mandatory: { chromeMediaSource: "tab"; chromeMediaSourceId: string };
};

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  if (detectedDevice) return detectedDevice;
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        detectedDevice = "webgpu";
        return "webgpu";
      }
    }
  } catch {}
  detectedDevice = "wasm";
  return "wasm";
}

function sendBg<Action extends RuntimeAction>(
  payload: { action: Action } & RuntimeMessage<Action>,
): Promise<RuntimeResponse<Action> | null> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage<Action>(payload, (res) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(res || null);
      });
    } catch {
      resolve(null);
    }
  });
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

async function decodeBlobTo16kMono(blob: Blob): Promise<Float32Array | null> {
  const arrayBuf = await blob.arrayBuffer();
  if (arrayBuf.byteLength < 512) return null;

  const decodeCtx = new AudioContext();
  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    if (decoded.duration < 1.2) return null;
    const targetLength = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, targetLength, SAMPLE_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } catch {
    return null;
  } finally {
    decodeCtx.close().catch(() => {});
  }
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / samples.length);
}

function enqueueSlideAutoProcess(job: PendingSlideJob) {
  // Process completed slides sequentially while Meet captions continue on the active slide.
  if (!sessionAttached || !canVerifyLiveAudio(activeWhisperMode, job.durationSec)) return;
  if (slideProcessQueue.length >= 30) return;
  if (slideProcessQueue.some((existing) => existing.slideId === job.slideId)) return;
  slideProcessQueue.push(job);
  void drainSlideQueue();
}

async function drainSlideQueue() {
  if (isDrainingSlideQueue) return;
  isDrainingSlideQueue = true;

  try {
    while (slideProcessQueue.length > 0 && sessionAttached && !isPaused) {
      const job = slideProcessQueue.shift()!;
      if (job.lectureId !== currentLectureId) continue;
      const controller = new AbortController();
      const { signal } = controller;
      activeSlideJob = controller;
      const epoch = captureEpoch;
      let verified = false;

      try {
        const samples = await decodeBlobTo16kMono(job.blob);
        signal.throwIfAborted();
        if (!samples || computeRms(samples) < MIN_RMS_THRESHOLD) continue;

        const result = await transcribeSamplesLocally(samples, undefined, undefined, signal);

        signal.throwIfAborted();
        const text = cleanWhisperOutput(result?.text || "");
        if (isWhisperHallucination(text)) continue;

        const applyRes = await sendBg({
          action: "APPLY_SLIDE_WHISPER_TRANSCRIPT",
          lectureId: job.lectureId,
          slideId: job.slideId,
          captureEpoch: epoch,
          text,
        });
        verified = applyRes?.status === "saved" || applyRes?.status === "ignored-hallucination";
        signal.throwIfAborted();
        if (applyRes?.status === "inactive-capture-result") {
          const state = await sendBg({ action: "OFFSCREEN_GET_CAPTURE_STATE" });
          if (state) setCapturePauseState(state.activeLectureId, Boolean(state.isPaused), state.captureEpoch ?? 0);
          signal.throwIfAborted();
          continue;
        }
        if (!verified) {
          throw new Error("Could not save the transcription comparison.");
        }

        const device = await detectDevice();
        signal.throwIfAborted();
        if (canPolishLiveAudio(device, applyRes?.status === "saved", !livePolishDisabled && sessionAttached, slideProcessQueue.length)) {
          try {
            const polished = await polishSlideLocally({
              modelId: activeAiModel,
              slideNumber: applyRes!.slideNumber || 1,
              slideTitle: applyRes!.slideTitle || "Slide",
              lectureTitle: applyRes!.lectureTitle || currentLectureTitle,
              rawTranscript: applyRes!.rawTranscript || text,
            }, undefined, signal);
            signal.throwIfAborted();
            if (polished?.html) {
              await sendBg({
                action: "UPDATE_SLIDE_FIELDS",
                lectureId: job.lectureId,
                slideId: job.slideId,
                captureEpoch: epoch,
                fields: { polished: polished.html },
              });
            }
          } catch (polishErr) {
            if (signal.aborted) throw polishErr;
            console.warn(
              "[JotDown Auto-Polish] Deferring remaining polish to Stop & Review:",
              polishErr,
            );
            livePolishDisabled = true;
          }
        }
      } catch (err) {
        if (signal.aborted) {
          // The clip was recorded before Pause. Keep only unfinished work for Resume.
          if (!verified && sessionAttached && job.lectureId === currentLectureId) slideProcessQueue.unshift(job);
          continue;
        }
        console.warn("[JotDown Auto-Whisper] Per-slide processing failed:", err);
        if (sessionAttached && job.lectureId === currentLectureId) {
          void sendBg({ action: "TRANSCRIPTION_FAILURE", lectureId: job.lectureId, issue: "processing" });
        }
      } finally {
        activeSlideJob = null;
      }
    }
  } finally {
    isDrainingSlideQueue = false;
  }
}

function stopSlideRecorder(options: { autoProcess?: boolean } = {}): Promise<void> {
  const rec = mediaRecorder;
  if (!rec) return Promise.resolve();
  const write = new Promise<void>((resolve) => {
    const targetSlideId = recorderSlideId;
    const targetLectureId = currentLectureId;
    const activeMs = (recorderPausedAt ?? Date.now()) - recorderStartedAt - recorderPausedMs;
    const dur = Math.max(1, Math.round(activeMs / 1000));
    mediaRecorder = null;
    recorderSlideId = null;
    recorderPausedAt = null;

    if (rec.state === "inactive") {
      resolve();
      return;
    }

    const parts: Blob[] = [];
    const mime = rec.mimeType || "audio/webm";

    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) parts.push(ev.data);
    };
    rec.onstop = async () => {
      try {
        if (parts.length > 0 && targetSlideId && targetLectureId) {
          const fullBlob = new Blob(parts, { type: mime });
          if (currentLectureId === targetLectureId && currentSlideId === targetSlideId) recordedSlideSeconds += dur;
          await saveSlideAudioBlob(targetSlideId, targetLectureId, fullBlob, mime, dur);
          void sendBg({ action: "SLIDE_AUDIO_SAVED", lectureId: targetLectureId, slideId: targetSlideId });
          if (options.autoProcess) {
            enqueueSlideAutoProcess({
              lectureId: targetLectureId,
              slideId: targetSlideId,
              blob: fullBlob,
              mimeType: mime,
              durationSec: dur,
            });
          }
        }
      } catch (err) {
        console.warn("[JotDown Hybrid Whisper] Failed to save slide audio blob:", err);
        if (targetLectureId) {
          void sendBg({ action: "TRANSCRIPTION_FAILURE", lectureId: targetLectureId, issue: "audio-save" });
        }
      }
      resolve();
    };
    try {
      rec.stop();
    } catch {
      resolve();
    }
  });
  pendingAudioWrites.add(write);
  void write.then(() => pendingAudioWrites.delete(write));
  return write;
}

function startSlideRecorder(slideId: string | null) {
  if (!mediaStream || mediaRecorder || !sessionAttached || !currentLectureId || !slideId || isPaused) return;
  if (recordedSlideSeconds >= MAX_SLIDE_AUDIO_SEC) return;
  if (typeof MediaRecorder === "undefined") return;

  try {
    const mimeType = pickAudioMimeType();
    const opts: MediaRecorderOptions = { audioBitsPerSecond: 24000 };
    if (mimeType) opts.mimeType = mimeType;

    const rec = new MediaRecorder(mediaStream, opts);
    mediaRecorder = rec;
    recorderSlideId = slideId;
    recorderStartedAt = Date.now();
    recorderPausedAt = null;
    recorderPausedMs = 0;
    rec.start(); // Single standalone WebM container per slide (valid EBML header for decodeAudioData)
  } catch (err) {
    console.warn("[JotDown Hybrid Whisper] MediaRecorder start failed:", err);
    mediaRecorder = null;
    void sendBg({ action: "TRANSCRIPTION_FAILURE", lectureId: currentLectureId, issue: "audio" });
  }
}

function setCapturePauseState(lectureId: string | null | undefined, paused: boolean, epoch: number) {
  if (!sessionAttached || currentLectureId !== lectureId || epoch < captureEpoch) return;
  if (epoch !== captureEpoch || paused) activeSlideJob?.abort();
  captureEpoch = epoch;
  if (isPaused === paused) return;
  isPaused = paused;
  if (paused && mediaRecorder?.state === "recording") {
    mediaRecorder.pause();
    recorderPausedAt = Date.now();
  } else if (!paused) {
    if (mediaRecorder?.state === "paused") {
      mediaRecorder.resume();
      if (recorderPausedAt !== null) recorderPausedMs += Date.now() - recorderPausedAt;
      recorderPausedAt = null;
    } else if (!mediaRecorder) {
      startSlideRecorder(currentSlideId);
    }
    void drainSlideQueue();
  }
}

async function primeAudioStream(streamId: string, whisperMode: WhisperMode = "auto") {
  await stopAudioCapture();
  activeWhisperMode = whisperMode || "auto";

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId,
        },
      } as TabAudioConstraints,
      video: false,
    });

    // Play back Meet tab audio via native <audio> element on Chromium's media audio thread
    // so JS/ONNX workload never causes choppy or dropped speaker voices.
    playbackAudioEl = document.createElement("audio");
    playbackAudioEl.srcObject = mediaStream;
    playbackAudioEl.autoplay = true;
    playbackAudioEl.volume = 1;
    playbackAudioEl.play().catch(() => {});

    mediaStream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (sessionAttached && currentLectureId) {
        void sendBg({ action: "TRANSCRIPTION_FAILURE", lectureId: currentLectureId, issue: "audio" });
      }
    });
    return { ok: true };
  } catch (err) {
    console.error("[JotDown Hybrid Whisper] Failed to prime tab audio stream:", err);
    await stopAudioCapture();
    return { ok: false, error: String(err) };
  }
}

async function attachSession(
  lectureId: string,
  activeSlideId: string | null,
  whisperMode?: WhisperMode,
  lectureTitle?: string,
  aiModel?: LocalAiModelId,
  paused = false,
  epoch = 0,
) {
  if (!mediaStream?.getAudioTracks().some((track) => track.readyState === "live")) {
    return { ok: false, reason: "no-primed-stream" };
  }

  if (whisperMode) activeWhisperMode = whisperMode;
  if (aiModel) activeAiModel = aiModel;
  currentLectureId = lectureId;
  currentLectureTitle = lectureTitle || "";
  currentSlideId = activeSlideId;
  sessionAttached = true;
  isPaused = paused;
  captureEpoch = epoch;
  livePolishDisabled = false;
  slideProcessQueue = [];
  recordedSlideSeconds = 0;

  if (currentSlideId) {
    startSlideRecorder(currentSlideId);
  }

  await sendBg({ action: "OFFSCREEN_STATUS_UPDATE", audioFallbackActive: true });
  return { ok: true };
}

async function stopAudioCapture() {
  sessionAttached = false;
  slideProcessQueue = [];
  activeSlideJob?.abort();
  cancelLocalPolish();
  void stopSlideRecorder({ autoProcess: false });
  await Promise.all(pendingAudioWrites);

  if (playbackAudioEl) {
    try {
      playbackAudioEl.pause();
      playbackAudioEl.srcObject = null;
      playbackAudioEl.remove();
    } catch {}
    playbackAudioEl = null;
  }
  if (mediaStream) {
    try {
      mediaStream.getTracks().forEach((track) => track.stop());
    } catch {}
    mediaStream = null;
  }
  currentLectureId = null;
  currentSlideId = null;
  recordedSlideSeconds = 0;
  console.log("[JotDown Hybrid Whisper] Audio capture stopped and freed.");
}

chrome.runtime.onMessage.addListener(
  (message, sender, sendResponse) => {
    if (message.action === "SET_CAPTURE_PAUSED" && message.paused === true &&
        sender.tab && message.captureEpoch === captureEpoch) {
      // Pause audio immediately while the background saves captions already received.
      // Resume waits for the background's committed capture state.
      setCapturePauseState(message.lectureId, true, captureEpoch);
      return false;
    }
    if (message.action === "OFFSCREEN_AUDIO_READY") {
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === "OFFSCREEN_PRIME_STREAM") {
      primeAudioStream(message.streamId, message.whisperMode)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_ATTACH_SESSION") {
      attachSession(
        message.lectureId,
        message.activeSlideId,
        message.whisperMode,
        message.lectureTitle,
        message.aiModel,
        message.isPaused,
        message.captureEpoch,
      )
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_START_CAPTURE") {
      (async () => {
        const mode = message.whisperMode || "auto";
        const primeRes = await primeAudioStream(message.streamId, mode);
        if (!primeRes.ok) return primeRes;
        return await attachSession(
          message.lectureId,
          message.activeSlideId,
          mode,
          message.lectureTitle,
          message.aiModel,
          message.isPaused,
          message.captureEpoch,
        );
      })()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_ENQUEUE_SAVED_SLIDE") {
      (async (): Promise<RuntimeResponse<"OFFSCREEN_ENQUEUE_SAVED_SLIDE">> => {
        const { lectureId, slideId, durationSec, whisperMode, aiModel, lectureTitle } = message;
        if (!lectureId || !slideId) return { status: "ignored" };
        const rec = await getSlideAudio(slideId);
        const state = await sendBg({ action: "OFFSCREEN_GET_CAPTURE_STATE" });
        if (!state?.isCapturing || state.isPaused || state.activeLectureId !== lectureId ||
            (state.captureEpoch ?? 0) !== message.captureEpoch) return { status: "ignored" };
        if (whisperMode) activeWhisperMode = whisperMode;
        if (aiModel) activeAiModel = aiModel;
        if (lectureTitle) currentLectureTitle = lectureTitle;
        if (!sessionAttached || currentLectureId !== lectureId) {
          currentLectureId = lectureId;
          sessionAttached = true;
          livePolishDisabled = false;
          isPaused = false;
          captureEpoch = message.captureEpoch;
        }
        if (!rec || !Array.isArray(rec.chunks) || rec.chunks.length === 0) {
          return { status: "missing-audio" };
        }
        const mimeType = rec.mimeType || "audio/webm";
        const fullBlob = new Blob(rec.chunks, { type: mimeType });
        enqueueSlideAutoProcess({
          lectureId,
          slideId,
          blob: fullBlob,
          mimeType,
          durationSec: rec.durationSec || durationSec || 3,
        });
        return { status: "enqueued" };
      })()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ status: "error", error: String(err) }));
      return true;
    }

    if (message.action === "OFFSCREEN_UPDATE_SLIDE") {
      const nextSlideId = message.slideId || null;
      if (sessionAttached && nextSlideId && nextSlideId !== currentSlideId) {
        currentSlideId = nextSlideId;
        recordedSlideSeconds = 0;
        void stopSlideRecorder({ autoProcess: true });
        startSlideRecorder(nextSlideId);
        sendResponse({ status: "updated" });
        return false;
      }
      sendResponse({ status: "unchanged" });
      return false;
    }

    if (message.action === "OFFSCREEN_SET_CAPTURE_PAUSED") {
      setCapturePauseState(message.lectureId, message.isPaused, message.captureEpoch);
      sendResponse({ status: "ok" });
      return false;
    }

    if (message.action === "OFFSCREEN_STOP") {
      stopAudioCapture().finally(() => sendResponse({ status: "stopped" }));
      return true;
    }
  },
);

console.log("[JotDown Hybrid Whisper] Offscreen document ready.");
