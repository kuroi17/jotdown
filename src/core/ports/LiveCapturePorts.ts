import type { Lecture } from "../domain/lecture.ts";
import type { CaptureState } from "../domain/captureSession.ts";

interface CaptureLecturePort {
  getCaptureState(): Promise<CaptureState>;
  getLecture(lectureId: string): Promise<Lecture | undefined>;
  saveLecture(lecture: Lecture): Promise<void>;
}

export interface CaptureCaptionPort extends CaptureLecturePort {
  publishCaptionUpdate(
    lectureId: string,
    counts: { wordCount: number; slideCount: number },
  ): Promise<void>;
}

export interface CaptureSlidePort extends CaptureLecturePort {
  getBookmarkedSlideIds(lectureId: string): Promise<ReadonlySet<string>>;
  publishSlideUpdate(lectureId: string, slide: { slideId: string; slideCount: number }): Promise<void>;
}
