import type { LocalAiModelId } from "../core/domain/lecture";

export type PolishProgress = {
  stage: "loading" | "ready" | "generating";
  modelId: LocalAiModelId;
  device: "webgpu" | "wasm";
  progress: number;
  message: string;
};

export type PolishResult = {
  html: string;
  summary: string;
  device: "webgpu" | "wasm";
  modelId: LocalAiModelId;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
}

export function markdownToSafeHtml(markdown: string, fallbackHeading: string): string {
  const lines = markdown
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim());

  const parts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push("</ul>");
      inList = false;
    }
  };

  for (const line of lines) {
    if (!line || line === "---") {
      closeList();
      continue;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const headingText = headingMatch[1].trim();
      // Only render concise titles as <h3>; prevent full paragraphs prefixed with ### from turning into giant bold text
      if (headingText.length <= 75) {
        parts.push(`<h3>${formatInline(headingText)}</h3>`);
      } else {
        parts.push(`<p>${formatInline(headingText)}</p>`);
      }
      continue;
    }

    const bulletMatch = line.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        parts.push("<ul>");
        inList = true;
      }
      parts.push(`<li>${formatInline(bulletMatch[1])}</li>`);
      continue;
    }

    closeList();
    parts.push(`<p>${formatInline(line)}</p>`);
  }

  closeList();

  if (parts.length === 0) {
    return `<h3>${escapeHtml(fallbackHeading)}</h3><p>${formatInline(markdown)}</p>`;
  }

  return parts.join("");
}

export function extractCarryOverSummary(markdown: string): string {
  const plain = markdown
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/^[-*•]\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentenceMatch = plain.match(/^.{15,180}?[.!?](?:\s|$)/);
  return (sentenceMatch ? sentenceMatch[0] : plain.slice(0, 160)).trim();
}

let worker: Worker | null = null;
let activeCancel: (() => void) | null = null;
let workerModel: LocalAiModelId | null = null;
let reqCounter = 0;
let preferWasmAfterGpuLoss = false;

function isWebGpuCrash(message: string): boolean {
  return /webgpu|wgpu|mapasync|device was lost|gpubuffer|onrun|out of memory|destroy/i.test(message);
}

function resetWorker(): void {
  if (worker) {
    worker.terminate();
    worker = null;
    workerModel = null;
  }
}

function getWorker(modelId: LocalAiModelId): Worker {
  if (workerModel !== modelId) resetWorker();
  if (!worker) {
    worker = new Worker(new URL("./polishWorker.ts", import.meta.url), { type: "module" });
    workerModel = modelId;
  }
  return worker;
}

export function prewarmLocalAiIfCached(modelId: LocalAiModelId): void {
  if (activeCancel) return;
  try {
    const w = getWorker(modelId);
    w.postMessage({ type: "PREWARM_MODEL", modelId });
  } catch {
  }
}

export function cancelLocalPolish(): void {
  if (activeCancel) activeCancel();
  else resetWorker();
}

function runPolishOnce(
  params: {
    modelId: LocalAiModelId;
    slideNumber: number;
    slideTitle: string;
    lectureTitle?: string;
    rawTranscript: string;
    previousSummary?: string;
  },
  forceDevice: "wasm" | undefined,
  onProgress?: (progress: PolishProgress) => void,
  signal?: AbortSignal,
): Promise<PolishResult> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    if (activeCancel) throw new Error("Local AI polishing is already running.");
    const w = getWorker(params.modelId);
    const requestId = `polish-${Date.now()}-${++reqCounter}`;

    const cleanup = () => {
      w.removeEventListener("message", handleMessage);
      w.removeEventListener("error", handleError);
      signal?.removeEventListener("abort", cancel);
      if (activeCancel === cancel) activeCancel = null;
    };

    const cancel = () => {
      cleanup();
      resetWorker();
      reject(signal?.reason ?? new Error("POLISH_CANCELLED"));
    };

    const handleMessage = (event: MessageEvent<any>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === "PROGRESS") {
        onProgress?.({
          stage: msg.stage,
          modelId: msg.modelId,
          device: msg.device,
          progress: msg.progress,
          message: msg.message,
        });
      } else if (msg.type === "RESULT") {
        cleanup();
        resolve({
          html: markdownToSafeHtml(msg.markdown, params.slideTitle),
          summary: extractCarryOverSummary(msg.markdown),
          device: msg.device,
          modelId: msg.modelId,
        });
      } else if (msg.type === "ERROR") {
        cleanup();
        reject(new Error(msg.error || "Local AI polishing failed."));
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      resetWorker();
      reject(new Error(err.message || "Local AI worker error."));
    };

    w.addEventListener("message", handleMessage);
    w.addEventListener("error", handleError);
    signal?.addEventListener("abort", cancel, { once: true });
    activeCancel = cancel;
    try {
      w.postMessage({
        type: "POLISH_SLIDE",
        requestId,
        modelId: params.modelId,
        slideNumber: params.slideNumber,
        slideTitle: params.slideTitle,
        lectureTitle: params.lectureTitle,
        rawTranscript: params.rawTranscript,
        previousSummary: params.previousSummary,
        forceDevice,
      });
    } catch (err) {
      cleanup();
      reject(err);
    }
  });
}

export async function polishSlideLocally(
  params: {
    modelId: LocalAiModelId;
    slideNumber: number;
    slideTitle: string;
    lectureTitle?: string;
    rawTranscript: string;
    previousSummary?: string;
  },
  onProgress?: (progress: PolishProgress) => void,
  signal?: AbortSignal,
): Promise<PolishResult> {
  try {
    return await runPolishOnce(
      params,
      preferWasmAfterGpuLoss ? "wasm" : undefined,
      onProgress,
      signal,
    );
  } catch (err) {
    signal?.throwIfAborted();
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "POLISH_CANCELLED") throw err;
    if (!preferWasmAfterGpuLoss && isWebGpuCrash(msg)) {
      preferWasmAfterGpuLoss = true;
      resetWorker();
      return runPolishOnce(params, "wasm", onProgress, signal);
    }
    throw err;
  }
}
