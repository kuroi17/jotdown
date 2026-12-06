import { env, pipeline } from "@huggingface/transformers";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import type { LocalAiModelId } from "../core/domain/lecture";
import { formatShortOrTransitionSlide, verifyAndCleanModelOutput } from "./polishOutput.ts";
import { buildMessages, type SlidePolishContext } from "./polishPrompt.ts";
import { cleanAsrTranscript, sampleFullSlideTranscript } from "./polishTranscript.ts";

const MODEL_REPOS: Record<LocalAiModelId, string> = {
  "Qwen2.5-0.5B-Instruct": "onnx-community/Qwen2.5-0.5B-Instruct",
  "SmolLM2-360M-Instruct": "HuggingFaceTB/SmolLM2-360M-Instruct",
};

// Configure local ONNX Runtime WASM binaries (Chrome MV3 CSP-safe, zero CDN or blob: script imports)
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

type PolishRequest =
  | (SlidePolishContext & {
      type: "POLISH_SLIDE";
      requestId: string;
      modelId: LocalAiModelId;
      rawTranscript: string;
      previousSummary?: string;
      forceDevice?: "wasm";
    })
  | {
      type: "PREWARM_MODEL";
      modelId: LocalAiModelId;
    };

let loadedModelId: LocalAiModelId | null = null;
let loadedDevice: "webgpu" | "wasm" = "wasm";
let forceWasm = false;
let receivedPolishRequest = false;
let loadingRequestId = "prewarm";
let generatorPromise: Promise<any> | null = null;

function isWebGpuRuntimeError(message: string): boolean {
  return /webgpu|wgpu|mapasync|device was lost|gpubuffer|onrun|out of memory|destroy/i.test(message);
}

async function requestPersistentStorage(): Promise<void> {
  try {
    if (self.navigator?.storage?.persist) {
      await self.navigator.storage.persist();
    }
  } catch {
  }
}

async function isModelCached(repoId: string): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    return keys.some((req) => req.url.includes(repoId) && /\.onnx/i.test(req.url));
  } catch {
    return false;
  }
}

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {
  }
  return "wasm";
}

async function getGenerator(
  modelId: LocalAiModelId,
  requestId: string,
  forceDevice?: "wasm",
) {
  if (forceDevice === "wasm") {
    forceWasm = true;
  }
  const mustSwitchToWasm = forceWasm && loadedDevice === "webgpu";
  if (generatorPromise && loadedModelId === modelId && !mustSwitchToWasm) {
    if (requestId !== "prewarm") loadingRequestId = requestId;
    return generatorPromise;
  }

  generatorPromise = null;
  loadedModelId = modelId;
  loadingRequestId = requestId;
  const repoId = MODEL_REPOS[modelId] || MODEL_REPOS["Qwen2.5-0.5B-Instruct"];
  const loadWith = async (device: "webgpu" | "wasm", dtype: "q4" | "q8", cachedLocally: boolean) => {
    loadedDevice = device;
    if (loadingRequestId !== "prewarm") {
      self.postMessage({
        type: "PROGRESS",
        requestId: loadingRequestId,
        stage: "loading",
        modelId,
        device,
        progress: 0,
        message: cachedLocally
          ? `Loading cached ${modelId} (${device.toUpperCase()})…`
          : `Downloading ${modelId} (${device.toUpperCase()})…`,
      });
    }

    return pipeline("text-generation", repoId, {
      device,
      dtype,
      progress_callback: (info: any) => {
        if (loadingRequestId === "prewarm") return;
        if (info?.status === "progress" && typeof info.progress === "number") {
          const pct = Math.round(info.progress);
          self.postMessage({
            type: "PROGRESS",
            requestId: loadingRequestId,
            stage: "loading",
            modelId,
            device,
            progress: pct,
            file: info.file || "",
            message: cachedLocally
              ? `Loading cached ${modelId} (${device.toUpperCase()}) — ${pct}%`
              : `Downloading ${modelId} (${device.toUpperCase()}) — ${pct}%`,
          });
        } else if (info?.status === "ready") {
          self.postMessage({
            type: "PROGRESS",
            requestId: loadingRequestId,
            stage: "ready",
            modelId,
            device,
            progress: 100,
            message: `${modelId} ready (${device.toUpperCase()})`,
          });
        }
      },
    });
  };

  generatorPromise = (async () => {
    await requestPersistentStorage();
    const preferredDevice = forceWasm ? "wasm" : await detectDevice();
    const cachedLocally = await isModelCached(repoId);
    try {
      return await loadWith(preferredDevice, "q4", cachedLocally);
    } catch {
      if (preferredDevice === "webgpu") {
        try {
          return await loadWith("wasm", "q4", cachedLocally);
        } catch {
          return await loadWith("wasm", "q8", cachedLocally);
        }
      }
      return await loadWith("wasm", "q8", cachedLocally);
    }
  })().catch((err) => {
    generatorPromise = null;
    loadedModelId = null;
    throw err;
  });

  return generatorPromise;
}

function extractGeneratedText(output: any): string {
  const first = Array.isArray(output) ? output[0] : output;
  const gen = first?.generated_text;
  if (typeof gen === "string") return gen.trim();
  if (Array.isArray(gen) && gen.length > 0) {
    const last = gen[gen.length - 1];
    if (typeof last?.content === "string") return last.content.trim();
  }
  return "";
}

self.onmessage = async (event: MessageEvent<PolishRequest>) => {
  const req = event.data;
  if (!req) return;

  if (req.type === "PREWARM_MODEL") {
    const repoId = MODEL_REPOS[req.modelId] || MODEL_REPOS["Qwen2.5-0.5B-Instruct"];
    if (!receivedPolishRequest && await isModelCached(repoId) && !receivedPolishRequest) {
      getGenerator(req.modelId, "prewarm").catch(() => {});
    }
    return;
  }

  if (req.type !== "POLISH_SLIDE") return;
  receivedPolishRequest = true;

  try {
    const cleanedTranscript = cleanAsrTranscript(req.rawTranscript);
    const plainWords = cleanedTranscript.split(/\s+/).filter(Boolean);

    if (plainWords.length < 30) {
      self.postMessage({
        type: "RESULT",
        requestId: req.requestId,
        markdown: formatShortOrTransitionSlide(cleanedTranscript, req),
        device: loadedDevice,
        modelId: req.modelId,
      });
      return;
    }

    const sampledTranscript = sampleFullSlideTranscript(cleanedTranscript, 1050);
    const messages = buildMessages(sampledTranscript, req);
    const dynamicMaxTokens = Math.min(115, Math.max(60, Math.round(plainWords.length * 1.1)));
    const genOptions = {
      max_new_tokens: dynamicMaxTokens,
      do_sample: false,
      repetition_penalty: 1.12,
      return_full_text: false,
    };

    const runWithDevice = async (forceDevice?: "wasm") => {
      const generator = await getGenerator(req.modelId, req.requestId, forceDevice);
      self.postMessage({
        type: "PROGRESS",
        requestId: req.requestId,
        stage: "generating",
        modelId: req.modelId,
        device: loadedDevice,
        progress: 100,
        message: `Polishing Slide ${req.slideNumber} with ${req.modelId} (${loadedDevice.toUpperCase()})…`,
      });
      return generator(messages, genOptions);
    };

    let output: any;
    try {
      output = await runWithDevice(req.forceDevice);
    } catch (runErr) {
      const runMsg = runErr instanceof Error ? runErr.message : String(runErr);
      if (loadedDevice === "webgpu" && isWebGpuRuntimeError(runMsg)) {
        generatorPromise = null;
        loadedModelId = null;
        forceWasm = true;
        output = await runWithDevice("wasm");
      } else {
        throw runErr;
      }
    }

    const rawMarkdown = extractGeneratedText(output);
    const markdown = verifyAndCleanModelOutput(rawMarkdown, sampledTranscript, req);
    if (!markdown) {
      throw new Error("Model returned an empty response.");
    }

    self.postMessage({
      type: "RESULT",
      requestId: req.requestId,
      markdown,
      device: loadedDevice,
      modelId: req.modelId,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    self.postMessage({
      type: "ERROR",
      requestId: req.requestId,
      error: errorMessage,
    });
  }
};
