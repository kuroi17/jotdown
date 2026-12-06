import type {
  ActiveCaptureSession,
  CaptureFinish,
  CaptureSessionState,
  transitionCapturePause,
} from "../domain/captureSession.ts";
import type { Lecture } from "../domain/lecture.ts";

type CapturePause = NonNullable<ReturnType<typeof transitionCapturePause>>["state"];

export interface CaptureSessionPort {
  readSession(): Promise<CaptureSessionState>;
  hasLectureTitle(title: string, exceptLectureId?: string): Promise<boolean>;
  getLecture(lectureId: string): Promise<Lecture | undefined>;
  saveLecture(lecture: Lecture, uniqueTitle?: boolean): Promise<string>;
  discardLecture(lectureId: string): Promise<void>;
  getBookmarkedSlideIds(lectureId: string): Promise<ReadonlySet<string>>;
  activateSession(session: ActiveCaptureSession): Promise<void>;
  attachAudio(session: ActiveCaptureSession): Promise<boolean>;
  savePause(state: CapturePause): Promise<void>;
  publishSubject(subject: string): Promise<void>;
  stopRecording(tabId: number): Promise<void>;
  finishSession(outcome: CaptureFinish): Promise<void>;
  publishStarted(): void;
}
