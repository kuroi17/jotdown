import { BrowserExportAdapter } from "../adapters/driven/BrowserExportAdapter";
import { ChromeCaptureSettingsAdapter } from "../adapters/driven/ChromeCaptureSettingsAdapter";
import { ChromeWorkspaceAdapter } from "../adapters/driven/ChromeWorkspaceAdapter";
import { IndexedDbLectureRepository } from "../adapters/driven/IndexedDbLectureRepository";
import { LocalAiPolisherAdapter } from "../adapters/driven/LocalAiPolisherAdapter";
import { LocalWhisperAdapter } from "../adapters/driven/LocalWhisperAdapter";
import type { AiPolisherPort } from "../core/ports/AiPolisherPort";
import type { AudioTranscriberPort, WhisperComparisonPort } from "../core/ports/AudioTranscriberPort";
import type { CaptureSettingsPort } from "../core/ports/CaptureSettingsPort";
import type { ExportPort } from "../core/ports/ExportPort";
import type { LectureRepositoryPort } from "../core/ports/LectureRepositoryPort";
import { ExportLectureUseCases } from "../core/usecases/ExportLectureUseCases";
import { LectureLibraryUseCases } from "../core/usecases/LectureLibraryUseCases";
import { PolishLectureUseCases } from "../core/usecases/PolishLectureUseCases";
import { VerifyAudioUseCases } from "../core/usecases/VerifyAudioUseCases";

export type JotDownPorts = {
  lectureRepository: LectureRepositoryPort;
  aiPolisher: AiPolisherPort;
  audioTranscriber: AudioTranscriberPort;
  whisperComparison: WhisperComparisonPort;
  exporter: ExportPort;
  captureSettings: CaptureSettingsPort;
};

export type JotDownContainer = {
  library: LectureLibraryUseCases;
  polish: PolishLectureUseCases;
  audio: VerifyAudioUseCases;
  exporting: ExportLectureUseCases;
};

export const workspaceHost = new ChromeWorkspaceAdapter();

export function createJotDownContainer(overrides: Partial<JotDownPorts> = {}): JotDownContainer {
  const lectureRepository = overrides.lectureRepository ?? new IndexedDbLectureRepository();
  const aiPolisher = overrides.aiPolisher ?? new LocalAiPolisherAdapter();
  const audioTranscriber = overrides.audioTranscriber ?? new LocalWhisperAdapter();
  const whisperComparison = overrides.whisperComparison ?? workspaceHost;
  const exporter = overrides.exporter ?? new BrowserExportAdapter();
  const captureSettings = overrides.captureSettings ?? new ChromeCaptureSettingsAdapter();

  return {
    library: new LectureLibraryUseCases(lectureRepository, captureSettings, () => crypto.randomUUID()),
    polish: new PolishLectureUseCases(aiPolisher, lectureRepository),
    audio: new VerifyAudioUseCases(audioTranscriber, lectureRepository, whisperComparison),
    exporting: new ExportLectureUseCases(exporter, lectureRepository),
  };
}

export const jotdownApp = createJotDownContainer();
