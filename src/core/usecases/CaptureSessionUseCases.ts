import {
  captureSubjectId,
  cleanCaptureTitle,
  createCaptureLecture,
  elapsedCaptureDuration,
  getCaptureWhisperOverride,
  transitionCapturePause,
  type ActiveCaptureSession,
  type CaptureFinish,
} from "../domain/captureSession.ts";
import { finalizeCapturedLecture } from "../domain/capturedSlides.ts";
import type { CaptureSessionPort } from "../ports/CaptureSessionPort.ts";

type StartCapture = {
  subject?: unknown;
  confirmedTitle?: string;
  rawTitle?: string;
  tabId: number | null;
  roomCode: string;
  whisperOverride?: unknown;
};
type FinishCapture = {
  tabId: number;
  lectureId?: string;
  duration?: string;
  nextRoom?: string;
  discard?: boolean;
};

export class CaptureSessionUseCases {
  private readonly port: CaptureSessionPort;
  private readonly now: () => number;

  constructor(port: CaptureSessionPort, now: () => number) {
    this.port = port;
    this.now = now;
  }

  async checkTitle(title: string, confirmedTitle?: string, exceptLectureId?: string) {
    if (
      title &&
      confirmedTitle !== title &&
      (await this.port.hasLectureTitle(title, exceptLectureId))
    ) {
      return { status: "duplicate", title } as const;
    }
    return { status: "available" } as const;
  }

  async start(command: StartCapture) {
    const startTime = this.now();
    const preferences = await this.port.readSession();
    if (preferences.isCapturing) return { status: "busy" } as const;
    const subject = typeof command.subject === "string" ? command.subject.trim() : "";
    const availability = await this.checkTitle(subject, command.confirmedTitle);
    if (availability.status === "duplicate") return availability;

    const lecture = createCaptureLecture(subject, command.rawTitle, startTime);
    const lectureTitle = await this.port.saveLecture(lecture, !subject);
    const session: ActiveCaptureSession = {
      lectureId: lecture.id,
      lectureTitle,
      tabId: command.tabId,
      roomCode: command.roomCode,
      subject,
      startTime,
      whisperMode:
        getCaptureWhisperOverride(command.whisperOverride) ?? preferences.whisperMode ?? "auto",
      aiModel: preferences.aiModel || "Qwen2.5-0.5B-Instruct",
    };
    try {
      await this.port.activateSession(session);
    } catch (error) {
      await this.port.discardLecture(lecture.id).catch(() => {});
      throw error;
    }
    const audioFallbackActive =
      session.whisperMode !== "off" && (await this.port.attachAudio(session));
    this.port.publishStarted();
    return {
      status: "started",
      tabId: session.tabId,
      lectureId: lecture.id,
      startTime,
      whisperMode: session.whisperMode,
      audioFallbackActive,
    } as const;
  }

  async rename(lectureId: string, value: unknown, confirmedTitle?: string) {
    const state = await this.port.readSession();
    if (
      typeof value !== "string" ||
      !lectureId ||
      !state.isCapturing ||
      state.activeLectureId !== lectureId
    ) {
      return { status: "ignored" } as const;
    }
    const lecture = await this.port.getLecture(lectureId);
    if (!lecture) return { status: "not-found" } as const;
    const subject = value.trim();
    const title = cleanCaptureTitle(undefined, subject);
    const availability = await this.checkTitle(subject, confirmedTitle, lectureId);
    if (availability.status === "duplicate") return availability;
    await this.port.saveLecture(
      { ...lecture, title, subjectId: captureSubjectId(subject) },
      !subject,
    );
    await this.port.publishSubject(subject);
    return { status: "saved" } as const;
  }

  async setPaused(command: Parameters<typeof transitionCapturePause>[1]) {
    const transition = transitionCapturePause(await this.port.readSession(), command, this.now());
    if (!transition) return { status: "inactive" } as const;
    if (transition.changed) await this.port.savePause(transition.state);
    return { status: "ok", ...transition.state } as const;
  }

  async finish({
    tabId,
    lectureId,
    duration,
    nextRoom,
    discard,
  }: FinishCapture): Promise<CaptureFinish | { status: "inactive" }> {
    const state = await this.port.readSession();
    const id = state.activeLectureId;
    if (
      !state.isCapturing ||
      state.capturingTabId !== tabId ||
      (lectureId && id !== lectureId) ||
      (nextRoom !== undefined &&
        (!state.capturedMeetRoomCode || nextRoom === state.capturedMeetRoomCode))
    ) {
      return { status: "inactive" };
    }
    if (discard && id) {
      await this.port.discardLecture(id);
      await this.port.stopRecording(tabId);
      const result = { status: "discarded", lectureId: id } as const;
      await this.port.finishSession(result);
      return result;
    }

    await this.port.stopRecording(tabId);
    const lecture = id ? await this.port.getLecture(id) : undefined;
    if (lecture) {
      const bookmarks =
        lecture.slides.length > 1
          ? await this.port.getBookmarkedSlideIds(lecture.id)
          : new Set<string>();
      finalizeCapturedLecture(
        lecture,
        bookmarks,
        duration || elapsedCaptureDuration(state, lecture.duration, this.now()),
      );
      await this.port.saveLecture(lecture);
    }
    const result = { status: "stopped", lectureId: lecture?.id ?? null } as const;
    await this.port.finishSession(result);
    return result;
  }
}
