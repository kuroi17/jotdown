function handleWhisperAndAudioMessages(message, sender, sendResponse) {
  if (message.action === "OFFSCREEN_GET_CAPTURE_STATE" && sender.url === chrome.runtime.getURL("offscreen.html")) {
    chrome.storage.local.get(["isCapturing", "isPaused", "activeLectureId", "captureEpoch"])
      .then(sendResponse)
      .catch(() => sendResponse(null));
    return { matched: true, async: true };
  }

  if (message.action === "OFFSCREEN_STATUS_UPDATE") {
    chrome.storage.local
      .set({
        audioFallbackActive: Boolean(message.audioFallbackActive),
        lastSyncAt: Date.now(),
      })
      .then(() => {
        JotDownDB.broadcastSync("whisper-status");
        sendResponse({ status: "ok" });
      })
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "TRANSCRIPTION_FAILURE") {
    chrome.storage.local.get(["isCapturing", "activeLectureId", "capturingTabId"]).then(async (state) => {
      if (!state.isCapturing || state.activeLectureId !== message.lectureId || !state.capturingTabId) return;
      if (message.issue === "audio") await chrome.storage.local.set({ audioFallbackActive: false });
      await chrome.tabs.sendMessage(state.capturingTabId, { action: "TRANSCRIPTION_FAILURE", issue: message.issue });
    }).catch(() => {});
    return { matched: true, async: false };
  }

  if (message.action === "SLIDE_AUDIO_SAVED") {
    chrome.storage.local
      .set({ lastSyncAt: Date.now() })
      .then(() => {
        JotDownDB.broadcastSync("slide-audio-saved");
        sendResponse({ status: "ok" });
      })
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "SAVE_LOCAL_SLIDE_AUDIO") {
    if (typeof message.dataUrl !== "string" || !message.dataUrl.startsWith("data:")) {
      sendResponse({ status: "ignored" });
      return { matched: true, async: false };
    }
    enqueueDbWrite(() => captureAudio.saveRecordedSlide(message, async () => (await fetch(message.dataUrl)).blob()))
      .then(sendResponse)
      .catch((error) => sendResponse({ status: "error", error: String(error) }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_AUDIO_FALLBACK_STATE") {
    const active = Boolean(message.active);
    const tabId = sender.tab?.id;
    chrome.storage.local
      .set({ audioFallbackActive: active, lastSyncAt: Date.now() })
      .then(() => {
        if (active && typeof tabId === "number" && chrome.action?.setBadgeText) {
          chrome.action.setBadgeBackgroundColor({ tabId, color: "#dc2626" }).catch(() => {});
          chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        }
        JotDownDB.broadcastSync("whisper-status");
        sendResponse({ status: "ok", active });
      })
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_WHISPER_MODE") {
    const mode = JotDownLiveCapture.normalizeWhisperMode(message.whisperMode);
    chrome.storage.local.set({ whisperMode: mode }, () => sendResponse({ status: "ok", whisperMode: mode }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_CAPTURE_WHISPER_MODE" && sender.url === chrome.runtime.getURL("popup.html")) {
    enqueueDbWrite(() => captureAudio.setOverride(message.lectureId, message.captureWhisperMode))
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "SET_AI_MODEL") {
    const model =
      message.aiModel === "SmolLM2-360M-Instruct"
        ? "SmolLM2-360M-Instruct"
        : "Qwen2.5-0.5B-Instruct";
    chrome.storage.local.set({ aiModel: model }, () => sendResponse({ status: "ok", aiModel: model }));
    return { matched: true, async: true };
  }

  if (message.action === "APPLY_SLIDE_WHISPER_TRANSCRIPT") {
    const fromRecording = sender.url === chrome.runtime.getURL("offscreen.html");
    enqueueDbWrite(() => captureTranscript.verifySlide(message, fromRecording))
      .then(sendResponse)
      .catch((error) => sendResponse({ status: "error", error: String(error) }));
    return { matched: true, async: true };
  }

  if (message.action === "START_AUDIO_FALLBACK") {
    enqueueDbWrite(() => captureAudio.startFallback({ ...message, senderTabId: sender.tab?.id }))
      .then(sendResponse)
      .catch((error) => sendResponse({ status: "error", error: String(error) }));
    return { matched: true, async: true };
  }

  if (message.action === "STOP_AUDIO_FALLBACK") {
    stopOffscreenDocument()
      .then(() => sendResponse({ status: "stopped" }))
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  if (message.action === "OPEN_DASHBOARD") {
    const afterCapture = Boolean(message.afterCapture);
    const getTargetLectureId = async () => {
      if (message.lectureId) return message.lectureId;
      if (!afterCapture) return null;
      const stored = await chrome.storage.local.get(["lastCompletedLectureId", "activeLectureId"]);
      return stored.lastCompletedLectureId || stored.activeLectureId || null;
    };

    getTargetLectureId()
      .then((lid) => openOrFocusDashboard(afterCapture, lid))
      .then(() => sendResponse({ status: "dashboard_opened" }))
      .catch(() => sendResponse({ status: "error" }));
    return { matched: true, async: true };
  }

  return { matched: false, async: false };
}
