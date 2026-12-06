import type {
  TranscribeProgressEvent as WhisperProgress,
  TranscribeSlideOutput as WhisperResult,
} from "../core/ports/AudioTranscriberPort";

let whisperWorker: Worker | null = null;
let activeRequest = false;
let reqSeq = 0;

function getWhisperWorker(): Worker {
  if (!whisperWorker) {
    whisperWorker = new Worker(new URL("./whisperWorker.ts", import.meta.url), { type: "module" });
  }
  return whisperWorker;
}

async function decodeBlobsTo16kMono(chunks: Blob[], mimeType: string): Promise<Float32Array> {
  const combined = new Blob(chunks, { type: mimeType || "audio/webm" });
  const arrayBuf = await combined.arrayBuffer();
  if (arrayBuf.byteLength === 0) {
    throw new Error("Recorded audio clip is empty.");
  }

  const decodeCtx = new AudioContext();
  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    const targetRate = 16000;
    const targetLength = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, targetLength, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    decodeCtx.close().catch(() => {});
  }
}

export async function transcribeSamplesLocally(
  samples: Float32Array,
  slideNumber = 0,
  onProgress?: (p: WhisperProgress) => void,
  signal?: AbortSignal,
): Promise<WhisperResult> {
  signal?.throwIfAborted();
  if (activeRequest) throw new Error("Whisper transcription is already running.");
  const w = getWhisperWorker();
  const requestId = `wh-${Date.now()}-${++reqSeq}`;

  return new Promise<WhisperResult>((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener("message", onMessage);
      w.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
      activeRequest = false;
    };

    const onAbort = () => {
      cleanup();
      w.terminate();
      whisperWorker = null;
      reject(signal?.reason);
    };

    const onMessage = (event: MessageEvent<any>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;
      if (msg.type === "PROGRESS") {
        onProgress?.({
          stage: msg.stage,
          device: msg.device,
          modelName: msg.modelName,
          progress: msg.progress,
          message: msg.message,
        });
      } else if (msg.type === "RESULT") {
        cleanup();
        resolve({ text: msg.text, device: msg.device, modelName: msg.modelName });
      } else if (msg.type === "ERROR") {
        cleanup();
        reject(new Error(msg.error || "Whisper transcription failed."));
      }
    };

    const onError = (err: ErrorEvent) => {
      cleanup();
      w.terminate();
      whisperWorker = null;
      reject(new Error(err.message || "Whisper worker error."));
    };

    w.addEventListener("message", onMessage);
    w.addEventListener("error", onError);
    signal?.addEventListener("abort", onAbort, { once: true });
    activeRequest = true;

    // Transfer the Float32Array buffer zero-copy to the worker
    try {
      w.postMessage(
        {
          type: "TRANSCRIBE_AUDIO",
          requestId,
          samples,
          slideNumber,
        },
        [samples.buffer],
      );
    } catch (err) {
      cleanup();
      reject(err);
    }
  });
}

export async function transcribeSlideAudioLocally(
  record: { chunks: Blob[]; mimeType: string } | undefined,
  slideNumber: number,
  onProgress?: (p: WhisperProgress) => void,
  signal?: AbortSignal,
): Promise<WhisperResult> {
  signal?.throwIfAborted();
  if (!record || !Array.isArray(record.chunks) || record.chunks.length === 0) {
    throw new Error("No recorded audio clip found for this slide.");
  }

  onProgress?.({
    stage: "loading",
    device: "wasm",
    modelName: "onnx-community/whisper-base",
    progress: 4,
    message: `Decoding Slide ${slideNumber} audio clip…`,
  });

  const samples = await decodeBlobsTo16kMono(record.chunks, record.mimeType);
  return transcribeSamplesLocally(samples, slideNumber, onProgress, signal);
}
