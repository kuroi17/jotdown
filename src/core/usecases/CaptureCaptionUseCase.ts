import {
  applyCapturedCaption,
  countLectureWords,
  type CapturedCaption,
} from "../domain/capturedCaptions.ts";
import { acceptsCaptureWrite } from "../domain/captureSession.ts";
import type { CaptureCaptionPort } from "../ports/LiveCapturePorts.ts";

type CaptureCaptionCommand = {
  lectureId?: string;
  slideId?: string | null;
  captureEpoch?: number;
  segment?: CapturedCaption;
};

type CaptureCaptionResult =
  | { status: "ignored" | "not-found" }
  | { status: "saved"; wordCount: number };

export class CaptureCaptionUseCase {
  private readonly port: CaptureCaptionPort;

  constructor(port: CaptureCaptionPort) {
    this.port = port;
  }

  async execute(command: CaptureCaptionCommand): Promise<CaptureCaptionResult> {
    const { lectureId, slideId, segment } = command;
    if (!lectureId || !segment?.text) return { status: "ignored" };

    const state = await this.port.getCaptureState();
    if (!acceptsCaptureWrite(state, command)) return { status: "ignored" };

    const lecture = await this.port.getLecture(lectureId);
    if (!lecture) return { status: "not-found" };

    applyCapturedCaption(lecture, slideId, segment);
    const wordCount = countLectureWords(lecture);
    await this.port.saveLecture(lecture);
    await this.port.publishCaptionUpdate(lectureId, { wordCount, slideCount: lecture.slideCount });

    return { status: "saved", wordCount };
  }
}
