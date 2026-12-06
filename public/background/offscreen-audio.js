async function sendOffscreenMessage(payload, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await chrome.runtime.sendMessage(payload);
      if (res) return res;
    } catch {
      // Offscreen document may still be booting
    }
    if (i < retries - 1) {
      await new Promise((r) => setTimeout(r, 180));
    }
  }
  return null;
}

async function hasOffscreenDocument() {
  if ("offscreen" in chrome && typeof chrome.offscreen?.hasDocument === "function") {
    return await chrome.offscreen.hasDocument();
  }
  if ("clients" in self && typeof clients.matchAll === "function") {
    const matched = await clients.matchAll();
    return matched.some((c) => c.url.includes("offscreen.html"));
  }
  return false;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (!chrome.offscreen?.createDocument) return;

  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [
      chrome.offscreen.Reason?.USER_MEDIA || "USER_MEDIA",
      chrome.offscreen.Reason?.AUDIO_PLAYBACK || "AUDIO_PLAYBACK",
    ],
    justification: "Record per-slide lecture audio and verify gibberish captions locally with Whisper",
  });
}

async function prepareTabAudioStream(tabId) {
  await ensureOffscreenDocument();
  const recorder = await sendOffscreenMessage({ action: "OFFSCREEN_AUDIO_READY" }, 10);
  if (!recorder?.ok) {
    throw new Error("JotDown found the recorder page, but its audio code did not respond.");
  }
  // Chrome stream IDs are short-lived and single-use. Request one after the recorder is ready.
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  if (!streamId) throw new Error("Chrome did not provide a tab audio stream.");
  return streamId;
}

async function stopOffscreenDocument() {
  if (await hasOffscreenDocument()) {
    // The offscreen recorder acknowledges after current and earlier slide writes finish.
    await chrome.runtime.sendMessage({ action: "OFFSCREEN_STOP" }).catch((error) =>
      console.warn("Could not confirm JotDown audio was saved:", error),
    );
    try {
      await chrome.offscreen.closeDocument();
    } catch {}
  }
  await chrome.storage.local.set({
    audioFallbackActive: false,
  });
  JotDownDB.broadcastSync("audio-fallback-stopped");
}

async function primeCaptureAudio(tabId, whisperMode) {
  const streamId = await prepareTabAudioStream(tabId);
  const result = await sendOffscreenMessage({
    action: "OFFSCREEN_PRIME_STREAM",
    streamId,
    whisperMode,
  }, 1);
  if (result?.ok) {
    await chrome.storage.local.set({
      audioFallbackActive: true,
    });
  }
  return Boolean(result?.ok);
}

async function sendConfirmedCapture(tabId, subject, confirmedTitle, captureWhisperMode) {
  const message = { action: "START_CONFIRMED_CAPTURE", subject, confirmedTitle, captureWhisperMode, permissionConfirmed: true };
  try {
    const result = await chrome.tabs.sendMessage(tabId, message);
    if (result) return result;
  } catch {
    // A Meet tab opened before the extension loaded may need the content script modules.
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPT_FILES });
  return chrome.tabs.sendMessage(tabId, message);
}

let captureStartPending = false;

async function startCaptureFromPopup(tabId, subject, confirmedTitle, captureWhisperMode) {
  try {
    const stored = await chrome.storage.local.get(["isCapturing", "whisperMode"]);
    const { isCapturing } = stored;
    const whisperMode = captureWhisperMode ?? stored.whisperMode ?? DEFAULT_STATE.whisperMode;
    if (isCapturing) return { status: "busy" };

    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || new URL(tab.url).hostname !== "meet.google.com") {
      throw new Error("The capture tab is no longer in Google Meet");
    }

    await chrome.storage.session.remove("failedCaptureTabId").catch(() => {});
    const title = typeof subject === "string" ? subject.trim() : "";
    const availability = await captureSession.checkTitle(title, confirmedTitle);
    if (availability.status === "duplicate") return availability;
    if (whisperMode !== "off") {
      // Captions still work when Chrome cannot provide a tab audio stream.
      await primeCaptureAudio(tabId, whisperMode).catch(() => {});
    }

    const result = await sendConfirmedCapture(tabId, subject, confirmedTitle, captureWhisperMode);
    if (result?.status === "duplicate") {
      await stopOffscreenDocument().catch(() => {});
      return result;
    }
    if (result?.status !== "started") throw new Error(result?.error || "Capture did not start");
    return result;
  } catch (error) {
    const { isCapturing } = await chrome.storage.local.get("isCapturing").catch(() => ({}));
    if (!isCapturing) {
      await stopOffscreenDocument().catch(() => {});
      await chrome.storage.session.set({ failedCaptureTabId: tabId }).catch(() => {});
    }
    return { status: "error", error: String(error) };
  }
}

async function openOrFocusDashboard(afterCapture = false, lectureId = null) {
  const baseUrl = chrome.runtime.getURL("index.html");
  let targetUrl = baseUrl;
  if (afterCapture) {
    const params = new URLSearchParams({ captured: "1" });
    if (lectureId) params.set("lectureId", lectureId);
    targetUrl = `${baseUrl}?${params.toString()}`;
  }

  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((tab) => tab.url && tab.url.startsWith(baseUrl));

  if (existing && existing.id !== undefined) {
    // Keep existing dashboard tab alive (no URL reload!) so the Local AI Web Worker stays hot in GPU memory
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    if (afterCapture) {
      await chrome.tabs
        .sendMessage(existing.id, { action: "OPEN_CAPTURED_LECTURE", lectureId })
        .catch(() => chrome.tabs.update(existing.id, { url: targetUrl }));
    }
    return;
  }

  await chrome.tabs.create({ url: targetUrl });
}

async function showCaptureStopConfirmation(lectureId) {
  const state = await chrome.storage.local.get(["isCapturing", "activeLectureId", "capturingTabId"]);
  if (!state.isCapturing || !lectureId || lectureId !== state.activeLectureId || typeof state.capturingTabId !== "number") {
    return { status: "inactive" };
  }
  const tabId = state.capturingTabId;
  const result = await chrome.tabs.sendMessage(tabId, { action: "SHOW_STOP_CAPTURE_CONFIRMATION", lectureId });
  if (result?.status !== "shown") return { status: "inactive" };
  const tab = await chrome.tabs.update(tabId, { active: true });
  if (typeof tab?.windowId === "number") await chrome.windows.update(tab.windowId, { focused: true });
  return result;
}
