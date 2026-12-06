import { isWhisperHallucination } from "../domain/captionQuality.ts";
import { acceptsCaptureWrite } from "../domain/captureSession.ts";
import { countLectureWords } from "../domain/capturedCaptions.ts";
import { getSlideRawTranscriptText, type Slide } from "../domain/lecture.ts";
import { applyWhisperComparison } from "../domain/whisperComparison.ts";
import type { CaptureTranscriptPort } from "../ports/CaptureTranscriptPort.ts";

type SlideTarget = { lectureId?: string; slideId?: string; captureEpoch?: number };
type SlideEdit = Partial<Pick<Slide, "polished" | "personal" | "title" | "transcript">>;

export class CaptureTranscriptUseCases {
  private readonly port: CaptureTranscriptPort;

  constructor(port: CaptureTranscriptPort) {
    this.port = port;
  }

  async editSlide(command: SlideTarget & { fields?: SlideEdit }, fromRecording: boolean) {
    const { lectureId, slideId, fields } = command;
    if (!lectureId || !slideId || !fields) return { status: "ignored" } as const;
    if (fromRecording && !acceptsCaptureWrite(await this.port.getCaptureState(), command)) {
      return { status: "ignored" } as const;
    }
    const lecture = await this.port.getLecture(lectureId);
    if (!lecture) return { status: "not-found" } as const;
    const slide = lecture.slides.find(({ id }) => id === slideId);
    if (!slide) return { status: "slide-not-found" } as const;
    if (lecture.deleted && typeof fields.personal === "string")
      return { status: "not-found" } as const;
    if (typeof fields.polished === "string") slide.polished = fields.polished;
    if (typeof fields.personal === "string") slide.personal = fields.personal;
    if (typeof fields.title === "string") slide.title = fields.title;
    if (Array.isArray(fields.transcript)) slide.transcript = fields.transcript;
    await this.port.saveLecture(lecture);
    await this.port.publishSlideEdit();
    return { status: "saved" } as const;
  }

  async verifySlide(command: SlideTarget & { text?: string }, fromRecording: boolean) {
    const { lectureId, slideId, text } = command;
    if (!lectureId || !slideId || typeof text !== "string" || !text.trim())
      return { status: "ignored" } as const;
    const state = await this.port.getCaptureState();
    if (
      (fromRecording && !acceptsCaptureWrite(state, command)) ||
      (state.activeLectureId === lectureId && state.isPaused)
    ) {
      return { status: "inactive-capture-result" } as const;
    }
    const cleaned = text.replace(/\s+/g, " ").trim();
    if (isWhisperHallucination(cleaned)) return { status: "ignored-hallucination" } as const;
    const lecture = await this.port.getLecture(lectureId);
    if (!lecture || lecture.slides.length === 0) return { status: "not-found" } as const;
    const slide = lecture.slides.find(({ id }) => id === slideId);
    if (!slide) return { status: "slide-not-found" } as const;

    applyWhisperComparison(slide, cleaned);
    const wordCount = countLectureWords(lecture);
    await this.port.saveLecture(lecture);
    await this.port.publishVerification(
      state.isCapturing && state.activeLectureId === lectureId
        ? { wordCount, slideCount: lecture.slideCount }
        : undefined,
    );
    return {
      status: "saved",
      wordCount,
      slideNumber: slide.number,
      slideTitle: slide.title,
      lectureTitle: lecture.title,
      transcript: slide.transcript,
      rawTranscript: getSlideRawTranscriptText(slide),
    } as const;
  }
}
