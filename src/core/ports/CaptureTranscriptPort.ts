import type { CaptureState } from "../domain/captureSession.ts";
import type { Lecture } from "../domain/lecture.ts";

export interface CaptureTranscriptPort {
  getCaptureState(): Promise<CaptureState>;
  getLecture(lectureId: string): Promise<Lecture | undefined>;
  saveLecture(lecture: Lecture): Promise<void>;
  publishSlideEdit(): Promise<void>;
  publishVerification(counts?: { wordCount: number; slideCount: number }): Promise<void>;
}
