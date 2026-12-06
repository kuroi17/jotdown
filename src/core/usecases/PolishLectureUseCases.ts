import {
  getSlideRawTranscriptText,
  isPlaceholderPolished,
  type Lecture,
  type LocalAiModelId,
  type Slide,
} from "../domain/lecture.ts";
import type {
  AiPolisherPort,
  PolishProgressEvent,
  PolishSlideOutput,
} from "../ports/AiPolisherPort.ts";
import type { LectureRepositoryPort } from "../ports/LectureRepositoryPort.ts";

export class PolishLectureUseCases {
  private readonly polisher: AiPolisherPort;
  private readonly repo: LectureRepositoryPort;

  constructor(polisher: AiPolisherPort, repo: LectureRepositoryPort) {
    this.polisher = polisher;
    this.repo = repo;
  }

  prewarmModel(modelId: LocalAiModelId): void {
    this.polisher.prewarmIfCached(modelId);
  }

  cancelActivePolish(): void {
    this.polisher.cancel();
  }

  getUnpolishedSlideIds(lecture: Lecture, queuedForVerification: ReadonlySet<string> = new Set()): string[] {
    return lecture.slides
      .filter(
        (slide) =>
          isPlaceholderPolished(slide.polished) &&
          (queuedForVerification.has(slide.id) || getSlideRawTranscriptText(slide).length > 0),
      )
      .map((slide) => slide.id);
  }

  async polishAndPersistSlide(params: {
    lectureId: string;
    lectureTitle?: string;
    slide: Slide;
    modelId: LocalAiModelId;
    rawTranscriptOverride?: string;
    onProgress?: (progress: PolishProgressEvent) => void;
    signal?: AbortSignal;
  }): Promise<PolishSlideOutput> {
    const rawTranscript = (params.rawTranscriptOverride ?? getSlideRawTranscriptText(params.slide)).trim();
    if (!rawTranscript) {
      throw new Error("No raw captions on this slide to polish.");
    }

    const result = await this.polisher.polishSlide(
      {
        modelId: params.modelId,
        slideNumber: params.slide.number,
        slideTitle: params.slide.title,
        lectureTitle: params.lectureTitle,
        rawTranscript,
      },
      params.onProgress,
      params.signal,
    );

    params.signal?.throwIfAborted();
    await this.repo.saveSlidePolish(params.lectureId, params.slide.id, result.html);
    return result;
  }
}
