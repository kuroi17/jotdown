import { env, pipeline } from "@huggingface/transformers";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import { cleanWhisperOutput, isWhisperHallucination } from "../core/domain/captionQuality";

// Configure local ONNX Runtime WASM binaries (Chrome MV3 CSP-safe)
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
if (env.backends?.onnx?.wasm) {
  const ortBase = new URL("/ort/", self.location.origin).href;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: `${ortBase}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: new URL(ortWasmUrl, self.location.origin).href,
  };
  if (!self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
}

const PRIMARY_WHISPER_MODEL = "onnx-community/whisper-base";
const FALLBACK_WHISPER_MODEL = "onnx-community/whisper-tiny";

type WhisperRequest = {
  type: "TRANSCRIBE_AUDIO";
  requestId: string;
  samples: Float32Array;
  slideNumber: number;
};

let loadedDevice: "webgpu" | "wasm" = "wasm";
let loadedModelName = PRIMARY_WHISPER_MODEL;
let transcriberPromise: Promise<any> | null = null;

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {}
  return "wasm";
}

function postProgress(requestId: string, stage: "loading" | "transcribing", progress: number, message: string) {
  self.postMessage({
    type: "PROGRESS",
    requestId,
    stage,
    device: loadedDevice,
    modelName: loadedModelName,
    progress,
    message,
  });
}

async function requestPersistentStorage(): Promise<void> {
  try {
    if (self.navigator?.storage?.persist) {
      await self.navigator.storage.persist();
    }
  } catch {}
}

async function isWhisperCached(repoId: string): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    return keys.some((req) => req.url.includes(repoId) && /\.onnx/i.test(req.url));
  } catch {
    return false;
  }
}

async function getTranscriber(requestId: string) {
  if (transcriberPromise) return transcriberPromise;

  await requestPersistentStorage();
  const device = await detectDevice();
  loadedDevice = device;
  const cachedLocally = await isWhisperCached(PRIMARY_WHISPER_MODEL);

  const makeProgressCb = (label: string) => (info: any) => {
    if (info?.status === "progress" && typeof info.progress === "number") {
      const pct = Math.max(5, Math.min(95, Math.round(info.progress)));
      postProgress(
        requestId,
        "loading",
        pct,
        cachedLocally
          ? `Loading cached ${label} (${loadedDevice.toUpperCase()}) — ${pct}%`
          : `Downloading ${label} (${loadedDevice.toUpperCase()}) — ${pct}%`,
      );
    }
  };

  transcriberPromise = (async () => {
    try {
      loadedModelName = PRIMARY_WHISPER_MODEL;
      postProgress(requestId, "loading", 8, `Loading Whisper Base (${device.toUpperCase()})…`);
      return await pipeline("automatic-speech-recognition", PRIMARY_WHISPER_MODEL, {
        device,
        dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
        progress_callback: makeProgressCb("Whisper Base"),
      });
    } catch (err) {
      console.warn("[WhisperWorker] Primary load failed, falling back to WASM/tiny:", err);
      loadedDevice = "wasm";
      try {
        loadedModelName = PRIMARY_WHISPER_MODEL;
        return await pipeline("automatic-speech-recognition", PRIMARY_WHISPER_MODEL, {
          device: "wasm",
          dtype: "q8",
          progress_callback: makeProgressCb("Whisper Base"),
        });
      } catch {
        loadedModelName = FALLBACK_WHISPER_MODEL;
        return await pipeline("automatic-speech-recognition", FALLBACK_WHISPER_MODEL, {
          device: "wasm",
          dtype: "q8",
          progress_callback: makeProgressCb("Whisper Tiny"),
        });
      }
    }
  })();

  try {
    return await transcriberPromise;
  } catch (err) {
    transcriberPromise = null;
    throw err;
  }
}

const MIN_SPEECH_RMS = 0.008;

function computeRms(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / samples.length);
}

self.addEventListener("message", async (event: MessageEvent<WhisperRequest>) => {
  const req = event.data;
  if (!req || req.type !== "TRANSCRIBE_AUDIO") return;

  try {
    if (computeRms(req.samples) < MIN_SPEECH_RMS) {
      throw new Error("Slide audio is silent — original captions kept intact.");
    }

    const transcriber = await getTranscriber(req.requestId);
    postProgress(
      req.requestId,
      "transcribing",
      98,
      `Transcribing Slide ${req.slideNumber} audio locally (${loadedDevice.toUpperCase()})…`,
    );

    const result = await transcriber(req.samples, {
      task: "transcribe",
      chunk_length_s: 28,
      stride_length_s: 5,
      return_timestamps: false,
    });

    const text = cleanWhisperOutput(result?.text || "");
    if (isWhisperHallucination(text)) {
      throw new Error("No clear speech detected in this slide's audio clip — original captions kept intact.");
    }

    self.postMessage({
      type: "RESULT",
      requestId: req.requestId,
      text,
      device: loadedDevice,
      modelName: loadedModelName,
    });
  } catch (err) {
    self.postMessage({
      type: "ERROR",
      requestId: req.requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
