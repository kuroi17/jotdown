import type { LocalAiModelId, QuickNote, Slide, WhisperMode } from "../core/domain/lecture";
import type { CaptureAnnotationUseCases } from "../core/usecases/CaptureAnnotationUseCases";
import type { CaptureAudioUseCases } from "../core/usecases/CaptureAudioUseCases";
import type { CaptureSessionUseCases } from "../core/usecases/CaptureSessionUseCases";
import type { CaptureTranscriptUseCases } from "../core/usecases/CaptureTranscriptUseCases";

type Message<Request extends object, Response> = { request: Request; response: Response };
type Status<Value extends string> = { status: Value };
type ErrorReply = { status: "error"; error?: string };
type AudioReply = { ok: boolean; error?: string; reason?: string };
type LectureReference = { lectureId?: string | null };
type SlideReference = { lectureId: string; slideId: string };
type CaptureWhisperMode = "auto" | "off";
type SubjectRequest = LectureReference & { subject: string; confirmedTitle?: string };
type AudioSession = {
  lectureId: string;
  activeSlideId: string | null;
  whisperMode?: WhisperMode;
  lectureTitle?: string;
  aiModel?: LocalAiModelId;
  isPaused?: boolean;
  captureEpoch?: number;
};
type VerifySlideReply = Awaited<ReturnType<CaptureTranscriptUseCases["verifySlide"]>>;
type SavedComparisonFields = Omit<Extract<VerifySlideReply, { status: "saved" }>, "status">;
type QuickNoteRequest = SlideReference & { noteId: string } & (
    | ({ create: true } & Omit<QuickNote, "id">)
    | { text: string | null; remove: boolean }
  );

type RuntimeMessages = {
  START_CAPTURE_FROM_POPUP: Message<
    {
      tabId: number;
      subject: string;
      confirmedTitle?: string;
      captureWhisperMode: CaptureWhisperMode | null;
      permissionConfirmed: boolean;
    },
    | Awaited<ReturnType<CaptureSessionUseCases["start"]>>
    | { status: "permission_required"; error?: never }
    | ErrorReply
  >;
  CHECK_CAPTURE_SUBJECT: Message<
    SubjectRequest,
    Awaited<ReturnType<CaptureSessionUseCases["checkTitle"]>> | ErrorReply
  >;
  UPDATE_ACTIVE_CAPTURE_SUBJECT: Message<
    SubjectRequest,
    Awaited<ReturnType<CaptureSessionUseCases["rename"]>> | ErrorReply
  >;
  REQUEST_STOP_CAPTURE: Message<LectureReference, Status<"shown" | "inactive"> | ErrorReply>;
  OPEN_DASHBOARD: Message<
    LectureReference & { afterCapture?: boolean },
    Status<"dashboard_opened"> | ErrorReply
  >;
  START_AUDIO_FALLBACK: Message<
    { tabId?: number | null; lectureId: string },
    Awaited<ReturnType<CaptureAudioUseCases<Blob>["startFallback"]>> | ErrorReply
  >;
  SET_WHISPER_MODE: Message<
    { whisperMode: WhisperMode },
    { status: "ok"; whisperMode: WhisperMode }
  >;
  SET_CAPTURE_WHISPER_MODE: Message<
    LectureReference & { captureWhisperMode: CaptureWhisperMode },
    Status<"ok" | "inactive"> | ErrorReply
  >;
  SET_AI_MODEL: Message<{ aiModel: LocalAiModelId }, { status: "ok"; aiModel: LocalAiModelId }>;
  UPDATE_SLIDE_FIELDS: Message<
    SlideReference & {
      fields: Partial<Pick<Slide, "polished" | "personal">>;
      captureEpoch?: number;
    },
    Awaited<ReturnType<CaptureTranscriptUseCases["editSlide"]>> | ErrorReply
  >;
  UPDATE_SLIDE_QUICK_NOTE: Message<
    QuickNoteRequest,
    Awaited<ReturnType<CaptureAnnotationUseCases["saveQuickNote"]>> | ErrorReply
  >;
  APPLY_SLIDE_WHISPER_TRANSCRIPT: Message<
    SlideReference & { text: string; captureEpoch?: number },
    (VerifySlideReply | ErrorReply) & Partial<SavedComparisonFields>
  >;
  TRANSCRIPTION_FAILURE: Message<
    { lectureId: string; issue: "processing" | "audio-save" | "audio" },
    undefined
  >;
  SLIDE_AUDIO_SAVED: Message<SlideReference, Status<"ok"> | ErrorReply>;
  OPEN_CAPTURED_LECTURE: Message<{ lectureId?: string }, undefined>;
  SET_CAPTURE_PAUSED: Message<
    { lectureId: string; paused: boolean; captureEpoch?: number },
    Status<"ok" | "inactive"> | ErrorReply
  >;
  OFFSCREEN_AUDIO_READY: Message<object, { ok: true }>;
  OFFSCREEN_PRIME_STREAM: Message<{ streamId: string; whisperMode?: WhisperMode }, AudioReply>;
  OFFSCREEN_ATTACH_SESSION: Message<AudioSession, AudioReply>;
  OFFSCREEN_START_CAPTURE: Message<AudioSession & { streamId: string }, AudioReply>;
  OFFSCREEN_GET_CAPTURE_STATE: Message<
    object,
    {
      isCapturing?: boolean;
      isPaused?: boolean;
      activeLectureId?: string | null;
      captureEpoch?: number;
    } | null
  >;
  OFFSCREEN_ENQUEUE_SAVED_SLIDE: Message<
    SlideReference & {
      captureEpoch: number;
      durationSec?: number;
      whisperMode?: WhisperMode;
      aiModel?: LocalAiModelId;
      lectureTitle?: string;
    },
    Status<"ignored" | "missing-audio" | "enqueued"> | ErrorReply
  >;
  OFFSCREEN_UPDATE_SLIDE: Message<{ slideId?: string | null }, Status<"updated" | "unchanged">>;
  OFFSCREEN_SET_CAPTURE_PAUSED: Message<
    { lectureId: string; isPaused: boolean; captureEpoch: number },
    Status<"ok">
  >;
  OFFSCREEN_STATUS_UPDATE: Message<{ audioFallbackActive: boolean }, Status<"ok"> | ErrorReply>;
  OFFSCREEN_STOP: Message<object, Status<"stopped">>;
};

export type RuntimeAction = keyof RuntimeMessages;
export type RuntimeMessage<Action extends RuntimeAction = RuntimeAction> = {
  [Key in Action]: { action: Key } & RuntimeMessages[Key]["request"];
}[Action];
export type RuntimeResponse<Action extends RuntimeAction = RuntimeAction> =
  RuntimeMessages[Action]["response"];

export type TabMessage = { action: "CLOSE_LIVE_PREVIEW" | "DISMISS_MEET_PROMPT" };
