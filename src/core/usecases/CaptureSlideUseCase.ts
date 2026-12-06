import { acceptsCaptureWrite } from "../domain/captureSession.ts";
import { applyCapturedSlide, type CapturedSlide } from "../domain/capturedSlides.ts";
import type { CaptureSlidePort } from "../ports/LiveCapturePorts.ts";

type CaptureSlideCommand = CapturedSlide & { lectureId?: string; captureEpoch?: number };

type CaptureSlideResult =
  | { status: "ignored" | "not-found" }
  | { status: "saved"; slideId: string; slideNumber: number };

export class CaptureSlideUseCase {
  private readonly port: CaptureSlidePort;

  constructor(port: CaptureSlidePort) {
    this.port = port;
  }

  async execute(command: CaptureSlideCommand): Promise<CaptureSlideResult> {
    const { lectureId } = command;
    if (!lectureId || !acceptsCaptureWrite(await this.port.getCaptureState(), command)) return { status: "ignored" };
    const lecture = await this.port.getLecture(lectureId);
    if (!lecture) return { status: "not-found" };

    const bookmarkedSlideIds = await this.port.getBookmarkedSlideIds(lectureId);
    const slide = applyCapturedSlide(lecture, command, bookmarkedSlideIds);
    await this.port.saveLecture(lecture);
    await this.port.publishSlideUpdate(lectureId, { slideId: slide.id, slideCount: lecture.slides.length });
    return { status: "saved", slideId: slide.id, slideNumber: slide.number };
  }
}
