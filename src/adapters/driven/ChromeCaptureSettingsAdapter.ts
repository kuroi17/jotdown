import type { WhisperMode } from "../../core/domain/lecture";
import { normalizeWhisperMode } from "../../core/domain/captureAudio";
import type { CaptureSettingsPort } from "../../core/ports/CaptureSettingsPort";
import type { StorageChanges } from "../../extension/chrome";

export class ChromeCaptureSettingsAdapter implements CaptureSettingsPort {
  async getWhisperMode(): Promise<WhisperMode> {
    if (typeof chrome === "undefined" || !chrome.storage?.local) return "auto";
    try {
      const saved = await chrome.storage.local.get("whisperMode");
      return normalizeWhisperMode(saved?.whisperMode);
    } catch {
      return "auto";
    }
  }

  async setWhisperMode(mode: WhisperMode): Promise<void> {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;
    await chrome.runtime.sendMessage({ action: "SET_WHISPER_MODE", whisperMode: mode }).catch(() => {});
  }

  subscribeWhisperMode(onChange: (mode: WhisperMode) => void): () => void {
    if (typeof chrome === "undefined" || !chrome.storage?.onChanged) {
      return () => {};
    }
    const listener = (changes: StorageChanges, area: string) => {
      if (area === "local" && "whisperMode" in changes) {
        onChange(normalizeWhisperMode(changes.whisperMode?.newValue));
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }
}
