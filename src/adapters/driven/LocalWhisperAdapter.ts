import type {
  AudioTranscriberPort,
  TranscribeProgressEvent,
  TranscribeSlideOutput,
} from "../../core/ports/AudioTranscriberPort";
import { transcribeSlideAudioLocally } from "../../ai/localWhisper";
import { getSlideAudio } from "../../db/jotdownDb";

export class LocalWhisperAdapter implements AudioTranscriberPort {
  async transcribeSlideAudio(
    slideId: string,
    slideNumber: number,
    onProgress?: (progress: TranscribeProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<TranscribeSlideOutput> {
    const recording = await getSlideAudio(slideId);
    return transcribeSlideAudioLocally(recording, slideNumber, onProgress, signal);
  }
}
