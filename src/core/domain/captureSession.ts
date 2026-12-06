import type { Lecture, LocalAiModelId, WhisperMode } from "./lecture.ts";

export type CaptureState = {
  isCapturing?: boolean;
  isPaused?: boolean;
  activeLectureId?: string | null;
  captureEpoch?: number;
};

type CaptureClock = {
  startTime?: number | null;
  capturePausedAt?: number | null;
  capturePausedMs?: number;
};

export type CaptureSessionState = CaptureState &
  CaptureClock & {
    capturingTabId?: number | null;
    capturedMeetRoomCode?: string;
    whisperMode?: WhisperMode;
    aiModel?: LocalAiModelId;
  };

export type ActiveCaptureSession = {
  lectureId: string;
  lectureTitle: string;
  tabId: number | null;
  roomCode: string;
  subject: string;
  startTime: number;
  whisperMode: WhisperMode;
  aiModel: LocalAiModelId;
};

export type CaptureFinish =
  | { status: "discarded"; lectureId: string }
  | { status: "stopped"; lectureId: string | null };

export function getCaptureWhisperOverride(mode: unknown): "auto" | "off" | null {
  return mode === "auto" || mode === "off" ? mode : null;
}

export function cleanCaptureTitle(rawTitle: string | undefined, subject: string): string {
  if (subject) return subject;
  const cleaned = (rawTitle || "")
    .replace(/^Meet\s*[-–—]\s*/i, "")
    .replace(/\s*[-–—]\s*Google Meet$/i, "")
    .replace(/\s*[-–—]\s*Google Slides$/i, "")
    .trim();
  return cleaned &&
    cleaned.toLowerCase() !== "google meet" &&
    !/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(cleaned)
    ? cleaned
    : "Live Lecture Capture";
}

export function captureSubjectId(subject: string): string {
  const normalized = subject.toLowerCase();
  if (["hci", "321", "usability", "human"].some((term) => normalized.includes(term)))
    return "it321";
  if (["db", "311", "sql", "database"].some((term) => normalized.includes(term))) return "cs311";
  return "it314";
}

export function createCaptureLecture(
  subject: string,
  rawTitle: string | undefined,
  startedAt: number,
): Lecture {
  return {
    id: `lecture-live-${startedAt}`,
    subjectId: captureSubjectId(subject),
    folderId: null,
    title: cleanCaptureTitle(rawTitle, subject),
    instructor: "Google Meet",
    date: new Date(startedAt).toISOString().slice(0, 10),
    duration: "00:00",
    slideCount: 0,
    slides: [],
  };
}

export function ownsCapture(
  state: CaptureSessionState,
  lectureId?: string,
  tabId?: number,
): boolean {
  return (
    Boolean(state.isCapturing) &&
    Boolean(lectureId) &&
    state.activeLectureId === lectureId &&
    tabId != null &&
    tabId === state.capturingTabId
  );
}

export function acceptsCaptureWrite(
  state: CaptureState,
  { lectureId, captureEpoch }: { lectureId?: string; captureEpoch?: number },
): boolean {
  return (
    Boolean(state.isCapturing) &&
    !state.isPaused &&
    state.activeLectureId === lectureId &&
    (state.captureEpoch ?? 0) === captureEpoch
  );
}

export function transitionCapturePause(
  state: CaptureState & CaptureClock & { capturingTabId?: number | null },
  command: { lectureId: string; tabId?: number; paused: boolean; at?: number },
  now: number,
) {
  if (
    !state.isCapturing ||
    state.activeLectureId !== command.lectureId ||
    state.capturingTabId !== command.tabId
  ) {
    return null;
  }

  const current = {
    captureEpoch: state.captureEpoch ?? 0,
    capturePausedAt: state.capturePausedAt ?? null,
    capturePausedMs: state.capturePausedMs ?? 0,
    isPaused: Boolean(command.paused),
  };
  if (current.isPaused === Boolean(state.isPaused)) return { state: current, changed: false };

  const requestedAt =
    typeof command.at === "number" && Number.isFinite(command.at) ? command.at : now;
  const at = Math.max(state.startTime ?? 0, requestedAt);
  return {
    changed: true,
    state: {
      isPaused: current.isPaused,
      captureEpoch: current.captureEpoch + 1,
      capturePausedAt: current.isPaused ? at : null,
      capturePausedMs: current.isPaused
        ? current.capturePausedMs
        : current.capturePausedMs + Math.max(0, at - (current.capturePausedAt ?? at)),
    },
  };
}

export function parseTimeToSec(time?: string | null): number {
  if (!time || typeof time !== "string") return 0;
  const parts = time.split(":").map((part) => Number(part) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function elapsedCaptureDuration(
  clock: CaptureClock,
  previousDuration: string,
  now: number,
): string {
  if (!clock.startTime) return previousDuration;
  const start = clock.startTime + (clock.capturePausedMs ?? 0);
  const end = clock.capturePausedAt ?? now;
  const seconds = start ? Math.max(0, Math.floor((end - start) / 1000)) : 0;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = hours > 0 ? [hours, minutes, seconds % 60] : [minutes, seconds % 60];
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}
