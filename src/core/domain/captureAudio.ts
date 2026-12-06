import type { CaptureSessionState } from "./captureSession.ts";
import type { LocalAiModelId, WhisperMode } from "./lecture.ts";

export type CaptureAudioState = CaptureSessionState & {
  captureWhisperMode?: WhisperMode | null;
  audioFallbackActive?: boolean;
  activeSlideId?: string | null;
};

export type CaptureAudioJob = {
  lectureId: string;
  lectureTitle: string;
  captureEpoch: number;
  whisperMode: WhisperMode;
  aiModel: LocalAiModelId;
};

export function normalizeWhisperMode(value: unknown): WhisperMode {
  return value === "live" || value === "post" || value === "off" ? value : "auto";
}

export function canVerifyLiveAudio(mode: WhisperMode, durationSec: number): boolean {
  return mode !== "off" && mode !== "post" && durationSec >= 2;
}

export function canPolishLiveAudio(
  device: string,
  hasSavedTranscript: boolean,
  enabled: boolean,
  pendingSlides: number,
): boolean {
  return hasSavedTranscript && enabled && device === "webgpu" && pendingSlides <= 3;
}
