importScripts(
  "db.js",
  "background/live-capture.js",
  "background/capture-adapter.js",
  "background/caption-utils.js",
  "background/offscreen-audio.js",
  "background/whisper-handlers.js",
);

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(Object.keys(DEFAULT_STATE), (existing) => {
    chrome.storage.local.set({
      ...DEFAULT_STATE,
      ...existing,
      whisperMode: "auto",
      captureWhisperMode: null,
      isCapturing: false,
      isPaused: false,
      capturingTabId: null,
      capturedMeetRoomCode: "",
      activeLectureId: null,
      activeSlideId: null,
    });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "START_CAPTURE_FROM_POPUP") {
    const popupUrl = chrome.runtime.getURL("popup.html");
    if (
      !sender.url ||
      !sender.url.startsWith(popupUrl) ||
      message.permissionConfirmed !== true ||
      !Number.isInteger(message.tabId)
    ) {
      sendResponse({ status: "permission_required" });
      return false;
    }
    if (captureStartPending) {
      sendResponse({ status: "busy" });
      return false;
    }
    captureStartPending = true;
    startCaptureFromPopup(
      message.tabId,
      message.subject,
      message.confirmedTitle,
      getCaptureWhisperOverride(message.captureWhisperMode),
    )
      .then(sendResponse)
      .finally(() => {
        captureStartPending = false;
      });
    return true;
  }

  if (
    message.action === "REQUEST_STOP_CAPTURE" &&
    sender.url === chrome.runtime.getURL("popup.html")
  ) {
    showCaptureStopConfirmation(message.lectureId)
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (
    message.action === "CHECK_CAPTURE_SUBJECT" &&
    (sender.url === chrome.runtime.getURL("popup.html") ||
      extractMeetRoomCodeFromUrl(sender.url))
  ) {
    const subject =
      typeof message.subject === "string" ? message.subject.trim() : "";
    captureSession.checkTitle(subject)
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (
    message.action === "UPDATE_ACTIVE_CAPTURE_SUBJECT" &&
    sender.url === chrome.runtime.getURL("popup.html")
  ) {
    enqueueDbWrite(() => captureSession.rename(message.lectureId, message.subject, message.confirmedTitle))
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "OPEN_POPUP_FROM_MEET") {
    const targetTabId = sender.tab?.id;
    (async () => {
      try {
        if (chrome.action?.openPopup) {
          const opts = sender.tab?.windowId
            ? { windowId: sender.tab.windowId }
            : undefined;
          await chrome.action.openPopup(opts);
          sendResponse({ opened: true });
          return;
        }
      } catch {
        // Chrome may reject openPopup if window lacks focus or policy restricts it
      }
      if (typeof targetTabId === "number" && chrome.action?.setBadgeText) {
        chrome.action
          .setBadgeBackgroundColor({ tabId: targetTabId, color: "#6d28d9" })
          .catch(() => {});
        chrome.action
          .setBadgeText({ tabId: targetTabId, text: "!" })
          .catch(() => {});
      }
      sendResponse({ opened: false });
    })();
    return true;
  }

  if (message.action === "MEET_CALL_STATUS") {
    const tabId = sender.tab?.id;
    if (typeof tabId === "number" && chrome.action?.setBadgeText) {
      if (message.state === "prompt") {
        chrome.action
          .setBadgeBackgroundColor({ tabId, color: "#6d28d9" })
          .catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "!" }).catch(() => {});
        chrome.action
          .setTitle({
            tabId,
            title: "JotDown — Click to capture this Google Meet lecture",
          })
          .catch(() => {});
      } else if (message.state === "capturing") {
        chrome.action
          .setBadgeBackgroundColor({ tabId, color: "#dc2626" })
          .catch(() => {});
        chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
        chrome.action
          .setTitle({ tabId, title: "JotDown — Recording lecture" })
          .catch(() => {});
      } else {
        chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
        chrome.action
          .setTitle({ tabId, title: "JotDown Lecture Capture" })
          .catch(() => {});
      }
    }
    sendResponse({ status: "ok" });
    return false;
  }

  if (message.action === "GET_TAB_ID") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return false;
  }

  if (message.action === "START_CAPTURE_SESSION") {
    enqueueDbWrite(() => captureSession.start({
      tabId: sender.tab?.id ?? null,
      subject: message.subject,
      confirmedTitle: message.confirmedTitle,
      rawTitle: message.tabTitle || sender.tab?.title,
      roomCode: message.meetRoomCode || extractMeetRoomCodeFromUrl(sender.tab?.url) || "",
      whisperOverride: message.captureWhisperMode,
    }))
      .then(sendResponse)
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "CAPTURE_VISIBLE_TAB") {
    const tab = sender.tab;
    if (!tab || !tab.active || tab.windowId === undefined) {
      sendResponse({ dataUrl: null, reason: "tab-not-active" });
      return false;
    }
    chrome.tabs.captureVisibleTab(
      tab.windowId,
      { format: "jpeg", quality: 75 },
      (dataUrl) => {
        if (chrome.runtime.lastError || !dataUrl) {
          sendResponse({
            dataUrl: null,
            reason: chrome.runtime.lastError?.message || "failed",
          });
          return;
        }
        sendResponse({ dataUrl });
      },
    );
    return true;
  }

  if (message.action === "IS_CAPTURE_POPUP_OPEN") {
    if (!chrome.runtime.getContexts) {
      sendResponse({ open: false });
      return false;
    }
    chrome.runtime
      .getContexts({
        contextTypes: ["POPUP"],
        documentUrls: [chrome.runtime.getURL("popup.html")],
      })
      .then((contexts) => sendResponse({ open: contexts.length > 0 }))
      .catch(() => sendResponse({ open: false }));
    return true;
  }

  if (message.action === "GET_CAPTURE_PREVIEW" || message.action === "GET_CAPTURE_SAVED_ENTRIES") {
    const query = { ...message, tabId: sender.tab?.id };
    const result = message.action === "GET_CAPTURE_PREVIEW"
      ? captureAnnotations.preview(query)
      : captureAnnotations.listEntries(query);
    result.then(sendResponse).catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "SET_CAPTURE_PAUSED") {
    enqueueDbWrite(() => captureSession.setPaused({
      lectureId: message.lectureId,
      tabId: sender.tab?.id,
      paused: message.paused,
      at: message.at,
    })).then(async (result) => {
      if (result.status === "ok") {
        await chrome.runtime.sendMessage({
          action: "OFFSCREEN_SET_CAPTURE_PAUSED",
          lectureId: message.lectureId,
          isPaused: result.isPaused,
          captureEpoch: result.captureEpoch,
        }).catch(() => {});
      }
      sendResponse(result);
    }).catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "CAPTURE_SLIDE") {
    enqueueDbWrite(() => captureSlide.execute(message))
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "CAPTURE_CAPTION") {
    enqueueDbWrite(() => captureCaption.execute(message))
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  if (message.action === "UPDATE_SLIDE_FIELDS") {
    const fromRecording = sender.url === chrome.runtime.getURL("offscreen.html");
    enqueueDbWrite(() => captureTranscript.editSlide(message, fromRecording))
      .then(sendResponse)
      .catch((error) => sendResponse({ status: "error", error: String(error) }));
    return true;
  }

  if (message.action === "UPDATE_SLIDE_QUICK_NOTE") {
    enqueueDbWrite(() => captureAnnotations.saveQuickNote(message))
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "DELETE_CAPTURE_BOOKMARK") {
    enqueueDbWrite(() => captureAnnotations.deleteBookmark(message))
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "CAPTURE_BOOKMARK") {
    enqueueDbWrite(() => captureAnnotations.saveBookmark(message))
      .then(sendResponse)
      .catch(() => sendResponse({ status: "error" }));
    return true;
  }

  if (message.action === "STOP_CAPTURE_SESSION" || message.action === "DISCARD_CAPTURE_SESSION") {
    const { lectureId, duration } = message;
    if (!Number.isInteger(sender.tab?.id) || typeof lectureId !== "string" || !lectureId) {
      sendResponse({ status: "inactive" });
      return false;
    }
    finalizeCapture({
      tabId: sender.tab.id,
      lectureId,
      duration,
      discard: message.action === "DISCARD_CAPTURE_SESSION",
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ status: "error", error: String(err) }));
    return true;
  }

  const delegated = handleWhisperAndAudioMessages(
    message,
    sender,
    sendResponse,
  );
  if (delegated.matched) {
    return delegated.async;
  }
});

async function finalizeCapture({
  tabId,
  lectureId,
  duration,
  nextRoom,
  openReview = true,
  discard = false,
}) {
  const result = await enqueueDbWrite(() => captureSession.finish({ tabId, lectureId, duration, nextRoom, discard }));
  if (result.status === "discarded") return { status: result.status };
  if (!openReview || result.status !== "stopped" || !result.lectureId) return result;
  const reviewOpened = await openOrFocusDashboard(true, result.lectureId).then(
    () => true,
    () => false,
  );
  return { ...result, reviewOpened };
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  finalizeCapture({
    tabId,
    nextRoom: extractMeetRoomCodeFromUrl(changeInfo.url),
  }).catch((error) =>
    console.warn("Could not finalize JotDown capture after navigation:", error),
  );
});

chrome.tabs.onRemoved.addListener((closedTabId) => {
  finalizeCapture({ tabId: closedTabId, openReview: false }).catch((error) =>
    console.warn(
      "Could not finalize JotDown capture after tab closure:",
      error,
    ),
  );
});
