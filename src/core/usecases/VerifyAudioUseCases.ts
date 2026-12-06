import { isWhisperHallucination } from "../domain/captionQuality.ts";
import type { Lecture, Slide, Transcript } from "../domain/lecture.ts";
import type {
  AudioTranscriberPort,
  TranscribeProgressEvent,
  WhisperComparisonPort,
} from "../ports/AudioTranscriberPort.ts";
import type { LectureRepositoryPort } from "../ports/LectureRepositoryPort.ts";

export class VerifyAudioUseCases {
  private readonly transcriber: AudioTranscriberPort;
  private readonly repo: LectureRepositoryPort;
  private readonly comparison: WhisperComparisonPort;

  constructor(transcriber: AudioTranscriberPort, repo: LectureRepositoryPort, comparison: WhisperComparisonPort) {
    this.transcriber = transcriber;
    this.repo = repo;
    this.comparison = comparison;
  }

  async getSlidesPendingVerification(lecture: Lecture): Promise<string[]> {
    const audioIds = new Set(await this.repo.getLectureAudioSlideIds(lecture.id));
    return lecture.slides
      .filter(
        (slide) =>
          audioIds.has(slide.id) &&
          !slide.whisperCompared &&
          !slide.transcript.some((segment) => segment.source === "whisper-verified"),
      )
      .map((slide) => slide.id);
  }

  async verifySlideAudio(params: {
    lectureId: string;
    slide: Slide;
    onProgress?: (progress: TranscribeProgressEvent) => void;
    signal?: AbortSignal;
  }): Promise<{ transcript: Transcript[] | null; ignoredHallucination: boolean }> {
    const result = await this.transcriber.transcribeSlideAudio(
      params.slide.id,
      params.slide.number,
      params.onProgress,
      params.signal,
    );
    params.signal?.throwIfAborted();

    if (isWhisperHallucination(result.text)) {
      return { transcript: null, ignoredHallucination: true };
    }

    const transcript = await this.comparison.saveWhisperComparison(
      params.lectureId,
      params.slide.id,
      result.text,
    );
    return { transcript, ignoredHallucination: transcript === null };
  }
}
