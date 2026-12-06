import { canVerifyLiveAudio, type CaptureAudioState } from "../domain/captureAudio.ts";
import { getCaptureWhisperOverride } from "../domain/captureSession.ts";
import type { WhisperMode } from "../domain/lecture.ts";
import type { CaptureAudioPort, RecordingPayload } from "../ports/CaptureAudioPort.ts";

export class CaptureAudioUseCases<Recording extends RecordingPayload> {
  private readonly port: CaptureAudioPort<Recording>;

  constructor(port: CaptureAudioPort<Recording>) {
    this.port = port;
  }

  async saveRecordedSlide(
    {
      lectureId,
      slideId,
      mimeType,
      durationSec: duration,
    }: { lectureId?: string; slideId?: string; mimeType?: string; durationSec?: number },
    loadRecording: () => Promise<Recording>,
  ) {
    if (!lectureId || !slideId) return { status: "ignored" } as const;
    const lecture = await this.port.getLecture(lectureId);
    if (!lecture) return { status: "not-found" } as const;
    const recording = await loadRecording();
    if (recording.size === 0) return { status: "empty" } as const;
    const durationSec = Number(duration) || 0;
    await this.port.saveAudio(
      slideId,
      lectureId,
      recording,
      mimeType || recording.type || "audio/webm",
      durationSec,
    );
    const state = await this.port.getAudioState();
    await this.port.publishAudioSaved();
    const whisperMode = state.captureWhisperMode ?? state.whisperMode ?? "auto";
    if (
      state.isCapturing &&
      state.activeLectureId === lectureId &&
      !state.isPaused &&
      canVerifyLiveAudio(whisperMode, durationSec)
    ) {
      await this.port.enqueueVerification({
        ...audioJob(state, lectureId, lecture.title, whisperMode),
        slideId,
        durationSec,
      });
    }
    return { status: "saved" } as const;
  }

  async startFallback({
    tabId,
    senderTabId,
    lectureId,
    whisperMode,
  }: {
    tabId?: number;
    senderTabId?: number;
    lectureId?: string;
    whisperMode?: WhisperMode;
  }) {
    const state = await this.port.getAudioState();
    const targetTabId = tabId ?? state.capturingTabId ?? senderTabId;
    const activeId = state.activeLectureId;
    if (
      !state.isCapturing ||
      !activeId ||
      targetTabId == null ||
      targetTabId !== state.capturingTabId ||
      (lectureId && lectureId !== activeId)
    ) {
      return { status: "error", error: "No active capture session or tab found" } as const;
    }
    const mode = state.captureWhisperMode ?? whisperMode ?? state.whisperMode ?? "auto";
    if (mode === "off") return { status: "disabled" } as const;
    if (state.audioFallbackActive) return { status: "active" } as const;

    const lecture = await this.port.getLecture(activeId).catch(() => undefined);
    const result = await this.port.startTabAudio(targetTabId, {
      ...audioJob(state, activeId, lecture?.title || "", mode),
      activeSlideId: state.activeSlideId,
      isPaused: Boolean(state.isPaused),
    });
    if (!result.ok) return { status: "error", error: result.error } as const;
    await this.port.publishAudioStarted(targetTabId);
    return { status: "active" } as const;
  }

  async setOverride(lectureId: string, requestedMode: unknown) {
    const mode = getCaptureWhisperOverride(requestedMode);
    const state = await this.port.getAudioState();
    if (!mode || !lectureId || !state.isCapturing || state.activeLectureId !== lectureId)
      return { status: "inactive" } as const;
    await this.port.setWhisperOverride(mode);
    if (mode === "off") await this.port.stopAudio();
    return { status: "ok" } as const;
  }
}

function audioJob(
  state: CaptureAudioState,
  lectureId: string,
  lectureTitle: string,
  whisperMode: WhisperMode,
) {
  return {
    lectureId,
    lectureTitle,
    whisperMode,
    captureEpoch: state.captureEpoch ?? 0,
    aiModel: state.aiModel || "Qwen2.5-0.5B-Instruct",
  } as const;
}
