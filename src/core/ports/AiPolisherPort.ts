import type { LocalAiModelId } from "../domain/lecture.ts";

export type PolishProgressEvent = {
  stage: "loading" | "ready" | "generating";
  modelId: LocalAiModelId;
  device: "webgpu" | "wasm";
  progress: number;
  message: string;
};

export type PolishSlideInput = {
  modelId: LocalAiModelId;
  slideNumber: number;
  slideTitle: string;
  lectureTitle?: string;
  rawTranscript: string;
  previousSummary?: string;
};

export type PolishSlideOutput = {
  html: string;
  summary: string;
  device: "webgpu" | "wasm";
  modelId: LocalAiModelId;
};

export interface AiPolisherPort {
  prewarmIfCached(modelId: LocalAiModelId): void;
  polishSlide(
    input: PolishSlideInput,
    onProgress?: (progress: PolishProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<PolishSlideOutput>;
  cancel(): void;
}
