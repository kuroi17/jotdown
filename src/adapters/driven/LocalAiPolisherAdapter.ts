import type { LocalAiModelId } from "../../core/domain/lecture";
import type {
  AiPolisherPort,
  PolishProgressEvent,
  PolishSlideInput,
  PolishSlideOutput,
} from "../../core/ports/AiPolisherPort";
import {
  cancelLocalPolish,
  polishSlideLocally,
  prewarmLocalAiIfCached,
} from "../../ai/localPolisher";

export class LocalAiPolisherAdapter implements AiPolisherPort {
  prewarmIfCached(modelId: LocalAiModelId): void {
    prewarmLocalAiIfCached(modelId);
  }

  polishSlide(
    input: PolishSlideInput,
    onProgress?: (progress: PolishProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<PolishSlideOutput> {
    return polishSlideLocally(input, onProgress, signal);
  }

  cancel(): void {
    cancelLocalPolish();
  }
}
