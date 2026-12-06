import type { Transcript } from "../domain/lecture.ts";

export type TranscribeProgressEvent = {
  stage: "loading" | "transcribing";
  device: "webgpu" | "wasm";
  modelName: string;
  progress: number;
  message: string;
};

export type TranscribeSlideOutput = {
  text: string;
  device: "webgpu" | "wasm";
  modelName: string;
};

export interface AudioTranscriberPort {
  transcribeSlideAudio(
    slideId: string,
    slideNumber: number,
    onProgress?: (progress: TranscribeProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<TranscribeSlideOutput>;
}

export interface WhisperComparisonPort {
  saveWhisperComparison(
    lectureId: string,
    slideId: string,
    spokenText: string,
  ): Promise<Transcript[] | null>;
}
