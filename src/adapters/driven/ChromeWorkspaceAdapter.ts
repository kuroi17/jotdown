import type { LocalAiModelId, Transcript } from "../../core/domain/lecture";
import type { WhisperComparisonPort } from "../../core/ports/AudioTranscriberPort";
import type { CaptureStorage, StorageChanges } from "../../extension/chrome";
import type { RuntimeMessage } from "../../extension/messages";

type CaptureChanges = Pick<StorageChanges, "isCapturing" | "isPaused" | "activeLectureId" |
  "lastDiscardedLectureId" | "lastSyncAt" | "slideCount" | "wordCount" | "activeSlideId">;

export class ChromeWorkspaceAdapter implements WhisperComparisonPort {
  supportsMessages(): boolean {
    return typeof chrome !== "undefined" && Boolean(chrome.runtime?.sendMessage);
  }

  supportsCaptureState(): boolean {
    return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
  }

  onOpenCapturedLecture(open: (lectureId?: string) => void): (() => void) | undefined {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) return;
    const onMessage = (message?: RuntimeMessage) => {
      if (message?.action === "OPEN_CAPTURED_LECTURE") open(message.lectureId);
    };
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }

  readCaptureState(
    receive: (state: Partial<Pick<CaptureStorage, "isCapturing" | "isPaused" | "activeLectureId">>) => void,
  ): void {
    chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId"], receive);
  }

  onCaptureStateChange(receive: (changes: CaptureChanges) => void): () => void {
    const listener = (changes: CaptureChanges, area: string) => {
      if (area === "local") receive(changes);
    };
    chrome.storage.onChanged?.addListener(listener);
    return () => chrome.storage.onChanged?.removeListener(listener);
  }

  setRuntimeModel(aiModel: LocalAiModelId): void {
    if (this.supportsMessages()) {
      chrome.runtime.sendMessage({ action: "SET_AI_MODEL", aiModel }, () => {
        void chrome.runtime.lastError;
      });
    }
  }

  publishAnnotationChange(): void {
    if (this.supportsCaptureState()) {
      const now = Date.now();
      void chrome.storage.local.set({ lastSyncAt: now, lastEntrySyncAt: now }).catch(() => {});
    }
  }

  async saveWhisperComparison(lectureId: string, slideId: string, text: string): Promise<Transcript[] | null> {
    // The service worker applies comparisons in the same queue as capture writes.
    const result = await chrome.runtime.sendMessage({ action: "APPLY_SLIDE_WHISPER_TRANSCRIPT", lectureId, slideId, text });
    if (result?.status === "ignored-hallucination") return null;
    if (result?.status !== "saved") throw new Error("Could not save the transcription comparison.");
    return result.transcript;
  }
}
