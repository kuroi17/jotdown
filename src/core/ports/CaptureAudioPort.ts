import type { CaptureAudioJob, CaptureAudioState } from "../domain/captureAudio.ts";
import type { Lecture } from "../domain/lecture.ts";

export type RecordingPayload = { size: number; type: string };

export interface CaptureAudioPort<Recording extends RecordingPayload> {
  getAudioState(): Promise<CaptureAudioState>;
  getLecture(lectureId: string): Promise<Lecture | undefined>;
  saveAudio(
    slideId: string,
    lectureId: string,
    recording: Recording,
    mimeType: string,
    durationSec: number,
  ): Promise<void>;
  publishAudioSaved(): Promise<void>;
  enqueueVerification(
    job: CaptureAudioJob & { slideId: string; durationSec: number },
  ): Promise<void>;
  startTabAudio(
    tabId: number,
    job: CaptureAudioJob & { activeSlideId?: string | null; isPaused: boolean },
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  publishAudioStarted(tabId: number): Promise<void>;
  setWhisperOverride(mode: "auto" | "off"): Promise<void>;
  stopAudio(): Promise<void>;
}
