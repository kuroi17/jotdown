(function () {
  if (window.__JOTDOWN_CONTENT_SCRIPT_LOADED__) return;
  window.__JOTDOWN_CONTENT_SCRIPT_LOADED__ = true;

  const {
    SAMPLE_INTERVAL_MS,
    DWELL_TIME_MS,
    MIN_SLIDE_INTERVAL_MS,
    computeGrayscaleLuma,
    isSlideChanged,
    isCandidateStable,
    isNearBlackFrame,
    encodeCanvasSnapshot,
    loadImageFromDataUrl,
    locatePresentationVideo,
  } = window.__JOTDOWN_SLIDE_MATH__;

  const {
    isMeetPage,
    getActiveDocuments,
    getMeetRoomCode,
    isMeetRoomUrl,
    isInActiveMeetCall,
    isMeetCallEndedScreen,
    isMeetLeaveButtonElement,
  } = window.__JOTDOWN_CAPTION_DOM__;

  let hostElement = null;
  let shadowRoot = null;
  let myTabId = null;

  let isCapturing = false;
  let isStartingCapture = false;
  let isFinishingCapture = false;
  let isPaused = false;
  let capturedMeetRoomCode = "";
  let meetLeaveClickHandler = null;
  let callEndWatchTimer = null;
  let callEndCheckTimers = [];
  let captureStartedAt = 0;
  let capturePausedAt = null;
  let capturePausedMs = 0;
  let captureEpoch = 0;
  let pauseTransitionPending = false;
  let slideCount = 0;
  let wordCount = 0;
  let slideWordCount = 0;
  let activeLectureId = null;
  let activeSlideId = null;

  let timerInterval = null;
  let sampleInterval = null;
  let isSamplingFrame = false;

  let committedLuma = null;
  let candidateLuma = null;
  let candidateSince = 0;
  let lastSlideCommitTime = 0;
  let lastPresentationVideo = null;

  let audioFallbackActive = false;
  let reportedTranscriptionFailure = false;
  let disposeStopConfirmation = null;

  let pillX = null;
  let pillY = 16;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let pillStartLeft = 0;
  let pillStartTop = 0;
  let livePreviewRequest = 0;
  let livePreviewIndex = null;
  let livePreviewSlide = null;
  let livePreviewTranscript = null;
  let livePreviewSlideJump = null;
  let entryWriteRequest = null;
  let recordingEntryPopup = null;
  const defaultLivePreviewSize = { width: 326, height: 480 };
  let livePreviewSize;
  let livePreviewPosition = null;
  let livePreviewDraft = null;

  const recordingIcons = {
    preview: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    captionsHidden: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M13 15h4M7 11h2M13 11h4"/><path d="M3 3l18 18"/>',
    captionsVisible: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M13 15h4M7 11h2M13 11h4"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    resume: '<path d="m8 5 11 7-11 7z"/>',
    notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',
    bookmark: '<path d="M6 5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v15l-6-4-6 4z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  };

  function formatTime(totalSec) {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function elapsedCaptureMs() {
    return Math.max(0, (capturePausedAt ?? Date.now()) - captureStartedAt - capturePausedMs);
  }

  function formatElapsed(elapsedMs = elapsedCaptureMs()) {
    return formatTime(Math.floor(elapsedMs / 1000));
  }

  function sendBgMessage(payload) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve(null);
        return;
      }
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function findPresentationVideo() {
    lastPresentationVideo = locatePresentationVideo(
      isMeetPage,
      getActiveDocuments,
      lastPresentationVideo
    );
    return lastPresentationVideo;
  }

  async function sampleCurrentFrame(options = {}) {
    const { allowFallback = false, video: providedVideo } = options;

    const video = providedVideo !== undefined ? providedVideo : findPresentationVideo();
    if (video) {
      const luma = computeGrayscaleLuma(video, video.videoWidth, video.videoHeight);
      if (luma) {
        return {
          luma,
          isPresentation: true,
          getDataUrl: () => encodeCanvasSnapshot(video, video.videoWidth, video.videoHeight),
        };
      }
    }

    // In Google Meet, if no screen share or presentation is actively running,
    // do NOT fall back to screenshotting on every sample tick (prevents webcam flicker spam).
    // Only capture tab screenshot if allowFallback is true (initial Slide 1, or 5-min discussion chapter)
    if (isMeetPage() && !allowFallback) {
      return null;
    }

    const panels = shadowRoot?.querySelectorAll(".live-preview:not([hidden]), .recording-entry-popup:not([hidden]), #toast-slot") || [];
    for (const panel of panels) panel.classList.add("capture-hidden");
    const tabRes = await sendBgMessage({ action: "CAPTURE_VISIBLE_TAB" });
    for (const panel of panels) panel.classList.remove("capture-hidden");
    if (tabRes && tabRes.dataUrl) {
      const img = await loadImageFromDataUrl(tabRes.dataUrl);
      if (img) {
        const luma = computeGrayscaleLuma(img, img.naturalWidth, img.naturalHeight);
        if (luma) {
          return {
            luma,
            isPresentation: false,
            getDataUrl: () =>
              encodeCanvasSnapshot(img, img.naturalWidth, img.naturalHeight) || tabRes.dataUrl,
          };
        }
      }
    }

    return null;
  }

  async function commitSlide(imageDataUrl, luma, meta = {}) {
    const lectureId = activeLectureId;
    if (!lectureId || isPaused) return;
    const epoch = captureEpoch;

    lastSlideCommitTime = Date.now();

    // Finalize any pre-transition captions on the previous slide before advancing activeSlideId
    if (activeSlideId) {
      captionScraper.flushAllPendingCaptions();
    }

    committedLuma = luma;
    candidateLuma = null;
    candidateSince = 0;
    slideWordCount = 0;

    const res = await sendBgMessage({
      action: "CAPTURE_SLIDE",
      lectureId,
      captureEpoch: epoch,
      imageDataUrl,
      time: formatElapsed(),
      isPresentation: Boolean(meta.isPresentation),
      isSetupPlaceholder: Boolean(meta.isSetupPlaceholder),
    });

    if (activeLectureId !== lectureId) return;
    if (res && res.status === "saved") {
      slideCount = res.slideNumber;
      activeSlideId = res.slideId;
      captionScraper.setSlideTransitionHold(false);
      captionScraper.advanceCaptionSlideBoundary(activeSlideId);
      localAudio.rotateLocalSlideAudio(activeSlideId);
      renderPill();
    } else if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      slideCount++;
      activeSlideId = `dev-s${slideCount}`;
      captionScraper.setSlideTransitionHold(false);
      captionScraper.advanceCaptionSlideBoundary(activeSlideId);
      renderPill();
    } else {
      captionScraper.setSlideTransitionHold(false);
    }
  }

  async function captureImmediateFirstSlide() {
    if (!isCapturing || isPaused || !activeLectureId) return;
    const epoch = captureEpoch;
    isSamplingFrame = true;
    try {
      const frame = await sampleCurrentFrame({ allowFallback: true });
      if (frame && frame.luma && epoch === captureEpoch && !isPaused) {
        if (frame.isPresentation && isNearBlackFrame(frame.luma)) {
          return;
        }
        await commitSlide(frame.getDataUrl(), frame.luma, {
          isPresentation: frame.isPresentation,
          isSetupPlaceholder: isMeetPage() && !frame.isPresentation,
        });
      }
    } finally {
      isSamplingFrame = false;
    }
  }

  async function runSlideSampleTick() {
    if (!isCapturing || isPaused || isSamplingFrame || !activeLectureId) return;
    isSamplingFrame = true;
    const epoch = captureEpoch;
    try {
      const now = Date.now();
      const video = findPresentationVideo();

      if (video) {
        const frame = await sampleCurrentFrame({ video, allowFallback: false });
        if (!frame || epoch !== captureEpoch || isPaused) return;

        if (isNearBlackFrame(frame.luma)) {
          candidateLuma = null;
          candidateSince = 0;
          captionScraper.setSlideTransitionHold(false);
          return;
        }

        if (!committedLuma) {
          await commitSlide(frame.getDataUrl(), frame.luma, {
            isPresentation: true,
            isSetupPlaceholder: false,
          });
          return;
        }

        if (!isSlideChanged(frame.luma, committedLuma)) {
          candidateLuma = null;
          candidateSince = 0;
          captionScraper.setSlideTransitionHold(false);
          return;
        }

        if (!candidateLuma || !isCandidateStable(frame.luma, candidateLuma)) {
          candidateLuma = frame.luma;
          candidateSince = now;
          captionScraper.setSlideTransitionHold(true);
          return;
        }

        // Candidate remained stable for >= DWELL_TIME_MS -> commit the SETTLED current frame
        // (never a stale mid-transition frame) so subsequent ticks match committedLuma cleanly.
        if (now - candidateSince >= DWELL_TIME_MS) {
          if (now - lastSlideCommitTime < MIN_SLIDE_INTERVAL_MS && committedLuma) {
            return;
          }
          await commitSlide(frame.getDataUrl(), frame.luma, {
            isPresentation: true,
            isSetupPlaceholder: false,
          });
        }
      } else {
        if (!committedLuma) {
          const frame = await sampleCurrentFrame({ video: null, allowFallback: true });
          if (frame && frame.luma && epoch === captureEpoch && !isPaused) {
            await commitSlide(frame.getDataUrl(), frame.luma, {
              isPresentation: false,
              isSetupPlaceholder: isMeetPage(),
            });
          }
          return;
        }

        const DISCUSSION_CHAPTER_INTERVAL_MS = 5 * 60 * 1000;
        if (now - lastSlideCommitTime >= DISCUSSION_CHAPTER_INTERVAL_MS && slideWordCount >= 180) {
          const frame = await sampleCurrentFrame({ video: null, allowFallback: true });
          if (frame && frame.luma && epoch === captureEpoch && !isPaused) {
            await commitSlide(frame.getDataUrl(), frame.luma, {
              isPresentation: false,
              isSetupPlaceholder: false,
            });
          }
        }
      }
    } finally {
      isSamplingFrame = false;
    }
  }

  function startSlideDetector() {
    stopSlideDetector();
    sampleInterval = window.setInterval(runSlideSampleTick, SAMPLE_INTERVAL_MS);
  }

  function stopSlideDetector() {
    if (sampleInterval !== null) {
      window.clearInterval(sampleInterval);
      sampleInterval = null;
    }
    committedLuma = null;
    candidateLuma = null;
    candidateSince = 0;
    lastPresentationVideo = null;
    slideWordCount = 0;
  }

  const captionScraper = window.__JOTDOWN_CREATE_CAPTION_SCRAPER__({
    isCapturing: () => isCapturing,
    isPaused: () => isPaused,
    getActiveLectureId: () => activeLectureId,
    getActiveSlideId: () => activeSlideId,
    getCaptureEpoch: () => captureEpoch,
    getElapsedMs: elapsedCaptureMs,
    formatElapsed,
    addSlideWords: (delta) => {
      slideWordCount += delta;
    },
    showToast,
    sendBgMessage,
  });

  const localAudio = window.__JOTDOWN_CREATE_LOCAL_AUDIO__({
    isCapturing: () => isCapturing,
    getActiveLectureId: () => activeLectureId,
    getActiveSlideId: () => activeSlideId,
    isPaused: () => isPaused,
    isAudioFallbackActive: () => audioFallbackActive,
    showToast,
    setAudioFallbackActive: (val) => {
      audioFallbackActive = val;
    },
    renderPill: () => renderPill(),
    sendBgMessage,
  });

  function startTimer() {
    if (timerInterval !== null) return;
    timerInterval = window.setInterval(() => {
      if (!isPaused && isCapturing) {
        const timeEl = shadowRoot?.getElementById("jotdown-timer");
        if (timeEl) {
          timeEl.textContent = formatElapsed();
        }
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval !== null) {
      window.clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function createHost() {
    if (hostElement && document.body.contains(hostElement)) return;

    const existing = document.getElementById("jotdown-overlay-root");
    if (existing) existing.remove();

    hostElement = document.createElement("div");
    hostElement.id = "jotdown-overlay-root";
    hostElement.style.all = "initial";
    hostElement.style.caretColor = "transparent";
    hostElement.style.position = "fixed";
    hostElement.style.zIndex = "2147483647";
    hostElement.style.top = "0";
    hostElement.style.left = "0";
    hostElement.style.width = "100vw";
    hostElement.style.height = "100vh";
    hostElement.style.pointerEvents = "none";
    hostElement.style.fontFamily =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    shadowRoot = hostElement.attachShadow({ mode: "open" });
    shadowRoot.innerHTML = window.__JOTDOWN_OVERLAY_TEMPLATE__;

    document.body.appendChild(hostElement);

    const toastSlot = shadowRoot.getElementById("toast-slot");
    void loadFeedback().then(({ installFeedbackStyles }) => {
      if (toastSlot?.isConnected) installFeedbackStyles(toastSlot);
    }).catch(() => {});

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("resize", onViewportResize);
    window.visualViewport?.addEventListener("resize", fitLivePreviewToViewport);
    window.visualViewport?.addEventListener("scroll", fitLivePreviewToViewport);
    window.addEventListener("keydown", onKeyDown);
  }

  function onMouseMove(e) {
    if (!isDragging || !shadowRoot) return;
    const pill = shadowRoot.getElementById("jotdown-pill");
    if (!pill) return;

    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;

    let newLeft = pillStartLeft + dx;
    let newTop = pillStartTop + dy;

    const pillWidth = pill.offsetWidth || 380;
    const pillHeight = pill.offsetHeight || 44;
    const maxLeft = Math.max(8, window.innerWidth - pillWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - pillHeight - 8);

    newLeft = Math.max(8, Math.min(newLeft, maxLeft));
    newTop = Math.max(8, Math.min(newTop, maxTop));

    pillX = newLeft;
    pillY = newTop;

    pill.style.left = `${newLeft}px`;
    pill.style.top = `${newTop}px`;
    pill.style.transform = "none";
    positionToolbarOverlays(pill);
  }

  function onMouseUp() {
    if (isDragging) {
      isDragging = false;
      const pill = shadowRoot?.getElementById("jotdown-pill");
      if (pill) pill.style.cursor = "grab";
    }
  }

  function onResize() {
    if (!shadowRoot) return;
    const pill = shadowRoot.getElementById("jotdown-pill");
    if (!pill) return;

    const pillWidth = pill.offsetWidth || 380;
    const pillHeight = pill.offsetHeight || 44;
    const maxLeft = Math.max(8, window.innerWidth - pillWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - pillHeight - 8);

    if (pillX !== null && pillX > maxLeft) {
      pillX = maxLeft;
      pill.style.left = `${pillX}px`;
    }
    if (pillY > maxTop) {
      pillY = maxTop;
      pill.style.top = `${pillY}px`;
    }
    positionToolbarOverlays(pill);
  }

  function onKeyDown(e) {
    if (e.key !== "Escape" || e.defaultPrevented || disposeStopConfirmation) return;
    if (meetPrompt.isShowing()) {
      meetPrompt.dismissMeetJoinPrompt(true);
    } else if (!closeRecordingEntryPopup() && shadowRoot?.getElementById("btn-live-preview")?.getAttribute("aria-expanded") === "true") {
      setLivePreviewOpen(false);
    }
  }

  function onViewportResize() {
    onResize();
    fitLivePreviewToViewport();
  }

  async function loadFeedback() {
    return import(chrome.runtime.getURL("assets/feedback.js"));
  }

  function resolveFeedbackAsset(path) {
    return chrome.runtime.getURL(path);
  }

  function showToast(message, tone) {
    const slot = shadowRoot?.getElementById("toast-slot");
    if (!slot) return;
    void loadFeedback().then((feedback) => {
      feedback.showToast(slot, { message, tone, resolveAsset: resolveFeedbackAsset });
    }).catch(() => {});
  }

  async function openOverlayConfirmation(container, options, destructive = false) {
    const { showConfirmation } = await loadFeedback();
    if (!container.isConnected || container.hidden) return;
    return showConfirmation(container, {
      ...options,
      resolveAsset: resolveFeedbackAsset,
    }, destructive);
  }

  function recordingAction(id, label, icon, attributes = "") {
    return `
      <span class="toolbar-action">
        <button type="button" id="${id}" class="icon-button" aria-label="${label}" ${attributes}>
          ${meetPromptIcon(recordingIcons[icon], 16)}
        </button>
        <span class="toolbar-tooltip" aria-hidden="true">${label}</span>
      </span>
    `;
  }

  function positionToolbarOverlays(pill) {
    const { top, bottom } = pill.getBoundingClientRect();
    const below = window.innerHeight - bottom;
    const opensAbove = below < 320 && top > below;
    pill.classList.toggle("tooltips-above", opensAbove);
    const popup = shadowRoot.getElementById("jotdown-recording-entry-popup");
    if (popup.parentElement === pill && !popup.hidden) {
      popup.style.maxHeight = `${Math.max(0, (opensAbove ? top : below) - 16)}px`;
    }
  }

  function livePreviewBounds() {
    const viewport = window.visualViewport;
    const x = viewport?.offsetLeft ?? 0;
    const y = viewport?.offsetTop ?? 0;
    const width = viewport?.width || window.innerWidth;
    const height = viewport?.height || window.innerHeight;
    const insetX = Math.min(12, width / 4);
    const insetY = Math.min(12, height / 4);
    return { left: x + insetX, right: x + width - insetX, top: y + insetY, bottom: y + height - insetY, y, height };
  }

  function livePreviewDefaultPlacement(panel, bounds) {
    const preferredTop = bounds.y + Number.parseFloat(getComputedStyle(panel).getPropertyValue("--preview-default-top"));
    const reservedBottom = bounds.y + bounds.height - 86;
    const bottom = reservedBottom - preferredTop >= 245 ? reservedBottom : bounds.bottom;
    const minimumHeight = Math.min(245, bottom - bounds.top);
    const top = Math.max(bounds.top, Math.min(preferredTop, bottom - minimumHeight));
    return { top, bottom, height: bottom - top };
  }

  function applyLivePreviewLayout(panel, size, position) {
    const bounds = livePreviewBounds();
    const placement = position ? null : livePreviewDefaultPlacement(panel, bounds);
    const width = Math.min(size.width, bounds.right - bounds.left);
    const height = Math.min(size.height, placement?.height ?? bounds.bottom - bounds.top);
    const left = Math.max(bounds.left, Math.min(position?.left ?? bounds.right - width, bounds.right - width));
    const top = Math.max(bounds.top, Math.min(position?.top ?? placement?.top ?? bounds.top,
      (placement?.bottom ?? bounds.bottom) - height));
    panel.style.left = `${left}px`;
    panel.style.right = "auto";
    panel.style.setProperty("--preview-top", `${top}px`);
    panel.style.setProperty("--preview-width", `${width}px`);
    panel.style.setProperty("--preview-height", `${height}px`);
    panel.style.setProperty("--preview-slide-height", `${Math.round(width * 0.48)}px`);
    return { left, top, width, height };
  }

  function fitLivePreviewToViewport() {
    const panel = shadowRoot?.getElementById("jotdown-live-preview");
    if (!panel || panel.hidden) return;
    const draft = livePreviewDraft?.panel === panel ? livePreviewDraft : null;
    applyLivePreviewLayout(panel, draft?.size ?? livePreviewSize ?? defaultLivePreviewSize,
      draft ? draft.position : livePreviewPosition);
  }

  function finishLivePreviewGesture(panel) {
    const draft = livePreviewDraft;
    if (draft?.panel !== panel) return;
    livePreviewDraft = null;
    const { left, top, width, height } = applyLivePreviewLayout(panel, draft.size, draft.position);
    const previous = livePreviewSize ?? defaultLivePreviewSize;
    livePreviewSize = {
      width: draft.initial?.width === width ? previous.width : width,
      height: draft.initial?.height === height ? previous.height : height,
    };
    if (draft.position) livePreviewPosition = { left, top };
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      void chrome.storage.local.set({ livePreviewSize, livePreviewPosition }).catch(() => {});
    }
  }

  function setupLivePreviewGeometry(panel) {
    const header = panel.querySelector(".live-preview-header");
    let gesture;

    function resize(initial, width, height) {
      const bounds = livePreviewBounds();
      const maxWidth = Math.max(0, Math.min(initial.right, bounds.right) - bounds.left);
      const bottom = livePreviewPosition ? bounds.bottom : livePreviewDefaultPlacement(panel, bounds).bottom;
      const maxHeight = Math.max(0, bottom - Math.max(initial.top, bounds.top));
      const size = {
        width: Math.min(maxWidth, Math.max(245, Math.round(width))),
        height: Math.min(maxHeight, Math.max(245, Math.round(height))),
      };
      const position = livePreviewPosition ? { left: initial.right - size.width, top: initial.top } : null;
      livePreviewDraft = { panel, size, position, initial };
      applyLivePreviewLayout(panel, size, position);
    }

    for (const handle of [header, ...panel.querySelectorAll(".live-preview-resize")]) {
      const move = handle === header;
      handle.onpointerdown = (event) => {
        if (event.button !== 0 || !event.isPrimary || gesture ||
            (move && event.target.closest?.("button, a, input, textarea, select, [contenteditable]"))) return;
        gesture = { initial: panel.getBoundingClientRect(), x: event.clientX, y: event.clientY, pointerId: event.pointerId };
        handle.setPointerCapture(event.pointerId);
        event.preventDefault();
        event.stopPropagation();
      };
      handle.onpointermove = (event) => {
        if (gesture?.pointerId !== event.pointerId || !handle.hasPointerCapture(event.pointerId)) return;
        const { initial, x, y } = gesture;
        const dx = event.clientX - x;
        const dy = event.clientY - y;
        if (move) {
          if (!livePreviewDraft && Math.hypot(dx, dy) < 3) return;
          const size = { width: initial.width, height: initial.height };
          const position = { left: initial.left + dx, top: initial.top + dy };
          livePreviewDraft = { panel, size, position };
          panel.dataset.dragging = "";
          applyLivePreviewLayout(panel, size, position);
        } else {
          resize(initial, initial.width - (handle.dataset.resize === "bottom" ? 0 : dx),
            initial.height + (handle.dataset.resize === "left" ? 0 : dy));
        }
        event.stopPropagation();
      };
      handle.onpointerup = (event) => {
        if (gesture?.pointerId === event.pointerId) event.stopPropagation();
      };
      handle.onlostpointercapture = (event) => {
        if (gesture?.pointerId !== event.pointerId) return;
        gesture = null;
        delete panel.dataset.dragging;
        finishLivePreviewGesture(panel);
      };
    }

    panel.querySelector('[data-resize="corner"]').onkeydown = (event) => {
      const steps = { ArrowLeft: [16, 0], ArrowRight: [-16, 0], ArrowDown: [0, 16], ArrowUp: [0, -16] };
      const step = steps[event.key];
      if (!step || gesture) return;
      const initial = panel.getBoundingClientRect();
      resize(initial, initial.width + step[0], initial.height + step[1]);
      finishLivePreviewGesture(panel);
      event.preventDefault();
      event.stopPropagation();
    };
  }

  function setLivePreviewOpen(open, restoreFocus = true) {
    const panel = shadowRoot?.getElementById("jotdown-live-preview");
    if (!panel || panel.hidden === !open) return;
    const button = shadowRoot.getElementById("btn-live-preview");
    button.setAttribute("aria-expanded", String(open));
    if (!open) finishLivePreviewGesture(panel);
    if (!open && restoreFocus && panel.contains(shadowRoot.activeElement)) button.focus();
    panel.hidden = !open;
    if (open) {
      fitLivePreviewToViewport();
      void refreshLivePreview();
    } else {
      livePreviewSlideJump?.dispose();
      livePreviewSlideJump = null;
    }
  }

  async function toggleLivePreview() {
    const panel = shadowRoot.getElementById("jotdown-live-preview");
    if (!panel.hidden) {
      setLivePreviewOpen(false);
      return;
    }
    const request = ++livePreviewRequest;
    const [popup, saved] = await Promise.all([
      sendBgMessage({ action: "IS_CAPTURE_POPUP_OPEN" }),
      typeof chrome !== "undefined" && chrome.storage?.local
        ? chrome.storage.local.get(["livePreviewSize", "livePreviewPosition"]).catch(() => ({}))
        : {},
    ]);
    const size = saved.livePreviewSize;
    if (!livePreviewSize && Number.isFinite(size?.width) && size.width > 0 &&
        Number.isFinite(size.height) && size.height > 0) {
      livePreviewSize = size;
    }
    const position = saved.livePreviewPosition;
    if (!livePreviewPosition && Number.isFinite(position?.left) && Number.isFinite(position?.top)) {
      livePreviewPosition = position;
    }
    if (panel.isConnected && request === livePreviewRequest && !popup?.open) {
      setLivePreviewOpen(true);
    }
  }

  function navigateLivePreview(index) {
    livePreviewIndex = index;
    livePreviewSlide = null;
    void refreshLivePreview();
  }

  async function refreshLivePreview() {
    const panel = shadowRoot?.getElementById("jotdown-live-preview");
    if (!panel || panel.hidden) return;
    const request = ++livePreviewRequest;
    const result = await sendBgMessage({
      action: "GET_CAPTURE_PREVIEW",
      lectureId: activeLectureId,
      index: livePreviewIndex,
    });
    if (!panel.isConnected || panel.hidden || request !== livePreviewRequest) return;

    const notes = panel.querySelector(".lp-transcript");
    if (result?.status !== "ok") {
      if (!livePreviewSlide) {
        void renderLivePreviewNotes(notes, null, "Live preview is temporarily unavailable.");
      }
      return;
    }
    const slide = result?.slide;
    const slideChanged = livePreviewSlide?.id !== slide?.id;
    livePreviewSlide = slide && { ...slide, index: result.index };
    const title = panel.querySelector(".live-preview-slide");
    const image = panel.querySelector("img");
    const nextTitle = slide ? `Slide ${slide.number} of ${result.total}` : "No slides yet";
    if (title.textContent !== nextTitle) title.textContent = nextTitle;
    if (slideChanged) {
      panel.querySelector(".live-preview-body").scrollTop = 0;
    }
    shadowRoot.getElementById("jotdown-preview-previous").disabled = result.index <= 0;
    const atLatestSlide = result.index >= result.total - 1;
    shadowRoot.getElementById("jotdown-preview-next").disabled = atLatestSlide;
    if (slide?.imageDataUrl) {
      if (image.getAttribute("src") !== slide.imageDataUrl) image.src = slide.imageDataUrl;
      image.hidden = false;
    } else {
      image.hidden = true;
      image.removeAttribute("src");
    }

    void renderLivePreviewNotes(notes, slide);
    void renderLivePreviewSlideJump(panel, result.slideNumbers, result.index, request);
  }

  async function renderLivePreviewSlideJump(panel, slideNumbers, index, request) {
    const signature = JSON.stringify([slideNumbers, index]);
    if (livePreviewSlideJump?.signature === signature) return;
    try {
      const { mountLiveSlideJump } = await import(chrome.runtime.getURL("assets/live-transcript.js"));
      if (!panel.isConnected || panel.hidden || request !== livePreviewRequest) return;
      livePreviewSlideJump ??= mountLiveSlideJump(panel.querySelector(".live-preview-jump"));
      livePreviewSlideJump.render(slideNumbers, index, (next) => {
        navigateLivePreview(next === slideNumbers.length - 1 ? null : next);
      });
      livePreviewSlideJump.signature = signature;
    } catch {
      // Previous and Next remain available if the dropdown could not load.
    }
  }

  async function renderLivePreviewNotes(notes, slide, error) {
    const lectureId = activeLectureId;
    const segments = slide?.segments || [];
    const annotations = slide?.annotations || [];
    let emptyContent = error || (slide ? "No notes for this slide yet." : "No slide captured yet.");
    if (!segments.length && slide?.polished) {
      const template = document.createElement("template");
      template.innerHTML = slide.polished.replace(/<\/(?:h[1-6]|p|li)>|<br\s*\/?>/gi, "$&\n");
      emptyContent = template.content.textContent.trim() || emptyContent;
    } else if (annotations.length) {
      emptyContent = "";
    }
    const signature = JSON.stringify([slide?.id, segments, annotations, emptyContent]);
    if (notes.dataset.previewSignature === signature) return;
    notes.dataset.previewSignature = signature;

    try {
      const { mountLiveTranscript } = await import(chrome.runtime.getURL("assets/live-transcript.js"));
      if (!notes.isConnected || notes.dataset.previewSignature !== signature) return;
      if (livePreviewTranscript?.container !== notes) {
        livePreviewTranscript?.dispose();
        notes.textContent = "";
        livePreviewTranscript = { container: notes, ...mountLiveTranscript(notes) };
      }
      const openEntry = (kind, options) => {
        if (lectureId !== activeLectureId || !notes.isConnected || notes.closest("[hidden]")) return;
        const trigger = shadowRoot.getElementById(kind === "note" ? "btn-quick-note" : "btn-bookmark");
        openRecordingEntryPopup(kind, trigger, options);
      };
      livePreviewTranscript.render({
        slide: slide && { id: slide.id, time: slide.time, transcript: segments },
        annotations,
        emptyContent,
        onAction: (annotation, action) => {
          if (!slide || !annotation.id) return;
          openEntry(annotation.kind, {
            entry: {
              id: annotation.id,
              slideId: slide.id,
              slideNumber: slide.number,
              time: annotation.timestamp,
              text: annotation.text,
            },
            action,
          });
        },
        onCreate: (kind, selection) => {
          if (!slide) return;
          openEntry(kind, { selection: { ...selection, slideId: slide.id, slideNumber: slide.number } });
        },
      });
    } catch {
      if (!notes.isConnected || notes.dataset.previewSignature !== signature) return;
      delete notes.dataset.previewSignature;
      if (!livePreviewTranscript) notes.textContent = error || "Live preview is temporarily unavailable.";
    }
  }

  function renderPill() {
    if (!shadowRoot) return;
    const slot = shadowRoot.getElementById("pill-slot");
    if (!slot) return;

    if (!isCapturing) {
      livePreviewIndex = null;
      livePreviewSlide = null;
      livePreviewDraft = null;
      livePreviewTranscript?.dispose();
      livePreviewTranscript = null;
      livePreviewSlideJump?.dispose();
      livePreviewSlideJump = null;
      recordingEntryPopup?.disposeConfirmation?.();
      recordingEntryPopup = null;
      slot.innerHTML = "";
      return;
    }

    const slideLabel = `${slideCount} ${slideCount === 1 ? "Slide" : "Slides"}`;
    const wordLabel = `${wordCount.toLocaleString()} ${wordCount === 1 ? "Word" : "Words"}`;
    const pauseLabel = isPaused ? "Resume" : "Pause";
    const captionsHidden = captionScraper.areCaptionsHidden();
    const captionsLabel = captionsHidden ? "Show Meet Captions" : "Hide Meet Captions";
    const existingPill = shadowRoot.getElementById("jotdown-pill");

    if (existingPill) {
      const dot = shadowRoot.getElementById("jotdown-dot");
      const label = shadowRoot.getElementById("jotdown-status-label");
      const slidesEl = shadowRoot.getElementById("jotdown-slides");
      const wordsEl = shadowRoot.getElementById("jotdown-words");
      const timerEl = shadowRoot.getElementById("jotdown-timer");
      const captionsBtn = shadowRoot.getElementById("btn-captions-toggle");
      const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
      const notesBtn = shadowRoot.getElementById("btn-quick-note");
      const bookmarkBtn = shadowRoot.getElementById("btn-bookmark");

      if (dot) dot.className = isPaused ? "dot-paused" : "dot-active";
      if (label) label.textContent = isPaused ? "JotDown Paused" : "JotDown Active";
      if (slidesEl) slidesEl.textContent = slideLabel;
      if (wordsEl) wordsEl.textContent = wordLabel;
      if (timerEl) timerEl.textContent = formatElapsed();
      if (captionsBtn && captionsBtn.getAttribute("aria-label") !== captionsLabel) {
        captionsBtn.setAttribute("aria-label", captionsLabel);
        captionsBtn.setAttribute("aria-pressed", String(!captionsHidden));
        captionsBtn.innerHTML = meetPromptIcon(
          recordingIcons[captionsHidden ? "captionsHidden" : "captionsVisible"],
          16,
        );
        captionsBtn.nextElementSibling.textContent = captionsLabel;
      }
      if (pauseBtn && pauseBtn.getAttribute("aria-label") !== pauseLabel) {
        pauseBtn.setAttribute("aria-label", pauseLabel);
        pauseBtn.innerHTML = meetPromptIcon(recordingIcons[isPaused ? "resume" : "pause"], 16);
        pauseBtn.nextElementSibling.textContent = pauseLabel;
      }
      if (pauseBtn) pauseBtn.disabled = pauseTransitionPending;
      if (bookmarkBtn) bookmarkBtn.disabled = isPaused || slideCount === 0;
      if (notesBtn) notesBtn.disabled = !activeSlideId;
      onResize();
      return;
    }

    const posStyle =
      pillX === null
        ? `top: ${pillY}px; left: 50%; transform: translateX(-50%);`
        : `top: ${pillY}px; left: ${pillX}px; transform: none;`;

    slot.innerHTML = `
      <div id="jotdown-pill" class="pill-container" style="${posStyle}">
        <div class="status-badge">
          <span id="jotdown-dot" class="${isPaused ? "dot-paused" : "dot-active"}"></span>
          <span id="jotdown-status-label">${isPaused ? "JotDown Paused" : "JotDown Active"}</span>
        </div>

        <span id="jotdown-slides" class="meta-stat">${slideLabel}</span>
        <span id="jotdown-words" class="meta-stat">${wordLabel}</span>
        <span id="jotdown-timer" class="meta-stat">${formatElapsed()}</span>

        <div class="btn-group" role="group" aria-label="Recording controls">
          ${recordingAction("btn-live-preview", "Live Preview", "preview", 'aria-expanded="false" aria-controls="jotdown-live-preview"')}
          ${recordingAction("btn-quick-note", "Notes", "notes", `aria-expanded="false" aria-haspopup="dialog" aria-controls="jotdown-recording-entry-popup" ${!activeSlideId ? "disabled" : ""}`)}
          ${recordingAction("btn-bookmark", "Bookmark", "bookmark", `aria-expanded="false" aria-haspopup="dialog" aria-controls="jotdown-recording-entry-popup" ${isPaused || slideCount === 0 ? "disabled" : ""}`)}
          ${isMeetPage() ? recordingAction("btn-captions-toggle", captionsLabel, captionsHidden ? "captionsHidden" : "captionsVisible", `aria-pressed="${String(!captionsHidden)}"`) : ""}
          ${recordingAction("btn-pause-toggle", pauseLabel, isPaused ? "resume" : "pause", pauseTransitionPending ? "disabled" : "")}
          ${recordingAction("btn-stop", "End Capture", "stop")}
        </div>

        <div id="jotdown-recording-entry-popup" class="recording-entry-popup" role="dialog" aria-labelledby="jotdown-recording-entry-title" hidden>
          <header class="recording-entry-header">
            <h2 id="jotdown-recording-entry-title"></h2>
            <button type="button" data-entry-view aria-controls="jotdown-entry-list" aria-expanded="false">View Saved (0)</button>
          </header>
          <button type="button" data-entry-new hidden></button>
          <p id="jotdown-recording-entry-meta" class="recording-entry-meta"></p>
          <form data-entry-page="editor">
            <blockquote class="recording-entry-passage" aria-label="Selected passage" hidden></blockquote>
            <textarea rows="3"></textarea>
            <p id="jotdown-recording-entry-hint" class="recording-entry-hint" hidden>
              In <strong>Live Preview</strong>, highlight transcript text, right-click the selection, and choose <strong>Add Note</strong> or <strong>Bookmark</strong>.
            </p>
            <p class="recording-entry-error" role="alert" hidden></p>
            <div class="modal-actions">
              <button type="button" class="modal-btn-cancel">Cancel</button>
              <button type="submit" class="recording-entry-save"></button>
            </div>
          </form>
          <div id="jotdown-entry-list" data-entry-page="list" hidden>
            <p class="recording-entry-empty"></p>
            <ul class="recording-entry-list"></ul>
          </div>
          <section data-entry-page="details" hidden>
            <p class="recording-entry-text"></p>
            <div class="modal-actions">
              <button type="button" class="modal-btn-cancel" data-entry-edit>Edit</button>
              <button type="button" class="modal-btn-cancel" data-entry-delete>Delete</button>
            </div>
          </section>
        </div>
      </div>

      <section id="jotdown-live-preview" class="live-preview" aria-labelledby="jotdown-preview-title" hidden>
        <header class="live-preview-header">
          <h2 id="jotdown-preview-title">Live Preview</h2>
          <button type="button" id="jotdown-preview-close" class="live-preview-close" aria-label="Close Live Preview">
            ${meetPromptIcon('<path d="m6 6 12 12M6 18 18 6"/>', 14)}
          </button>
        </header>
        <nav class="live-preview-nav" aria-label="Slide navigation">
          <button type="button" id="jotdown-preview-previous" aria-label="Previous" disabled>
            ${meetPromptIcon('<path d="m15 6-6 6 6 6"/>', 12)} <span>Previous</span>
          </button>
          <h3 class="live-preview-slide" aria-live="polite">No slides yet</h3>
          <div class="live-preview-nav-end">
            <button type="button" id="jotdown-preview-next" aria-label="Next" disabled>
              <span>Next</span> ${meetPromptIcon('<path d="m9 6 6 6-6 6"/>', 12)}
            </button>
            <div class="live-preview-jump"></div>
          </div>
        </nav>
        <div class="live-preview-content">
          <div class="live-preview-body">
            <img alt="Captured slide" hidden />
            <div class="live-preview-notes">
              <h3>Lecture notes</h3>
              <div class="lp-transcript">Loading preview…</div>
            </div>
          </div>
        </div>
        <span class="live-preview-resize" data-resize="left" aria-hidden="true"></span>
        <span class="live-preview-resize" data-resize="bottom" aria-hidden="true"></span>
        <button type="button" class="live-preview-resize" data-resize="corner" aria-label="Resize Live Preview" title="Drag to resize or use the arrow keys"></button>
      </section>

    `;

    const pill = shadowRoot.getElementById("jotdown-pill");
    if (pill) {
      pill.onmousedown = (e) => {
        if (e.button !== 0 || e.target.closest?.("button, .recording-entry-popup")) return;
        isDragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        const rect = pill.getBoundingClientRect();
        pillStartLeft = rect.left;
        pillStartTop = rect.top;
        pill.style.cursor = "grabbing";
        e.preventDefault();
      };
      onResize();
    }

    shadowRoot.getElementById("btn-live-preview").onclick = toggleLivePreview;
    const captionsToggleBtn = shadowRoot.getElementById("btn-captions-toggle");
    if (captionsToggleBtn) {
      captionsToggleBtn.onclick = (e) => {
        e.stopPropagation();
        const nextHidden = !captionScraper.areCaptionsHidden();
        captionScraper.setCaptionsHidden(nextHidden);
        renderPill();
      };
    }
    shadowRoot.getElementById("jotdown-preview-previous").onclick = () => {
      if (livePreviewSlide) navigateLivePreview(livePreviewSlide.index - 1);
    };
    shadowRoot.getElementById("jotdown-preview-next").onclick = () => {
      if (livePreviewSlide) navigateLivePreview(livePreviewSlide.index + 1);
    };
    shadowRoot.getElementById("jotdown-preview-close").onclick = () => setLivePreviewOpen(false);

    const previewPanel = shadowRoot.getElementById("jotdown-live-preview");
    setupLivePreviewGeometry(previewPanel);
    const pauseBtn = shadowRoot.getElementById("btn-pause-toggle");
    if (pauseBtn) {
      pauseBtn.onclick = (e) => {
        e.stopPropagation();
        void toggleCapturePause();
      };
    }

    shadowRoot.getElementById("btn-quick-note").onclick = (event) => openRecordingEntryPopup("note", event.currentTarget);
    shadowRoot.getElementById("btn-bookmark").onclick = (event) => openRecordingEntryPopup("bookmark", event.currentTarget);

    const stopBtn = shadowRoot.getElementById("btn-stop");
    if (stopBtn) {
      stopBtn.onclick = (e) => {
        e.stopPropagation();
        void openStopConfirmation(activeLectureId);
      };
    }
  }

  function applyCapturePauseState(next) {
    const boundaryChanged = isPaused !== next.isPaused || captureEpoch !== next.captureEpoch;
    if (boundaryChanged) {
      if (next.isPaused) captionScraper.resetCaptionTracking();
      else captionScraper.markResumeBoundary();
      candidateLuma = null;
      candidateSince = 0;
    }
    isPaused = next.isPaused;
    captureEpoch = next.captureEpoch;
    capturePausedAt = next.capturePausedAt;
    capturePausedMs = next.capturePausedMs;
    if (boundaryChanged) localAudio.setPaused(isPaused);
  }

  async function toggleCapturePause() {
    if (!isCapturing || !activeLectureId || pauseTransitionPending) return;
    const lectureId = activeLectureId;
    const paused = !isPaused;
    const at = Date.now();
    pauseTransitionPending = true;
    if (paused) {
      captionScraper.scanMeetCaptions(elapsedCaptureMs());
      captionScraper.flushAllPendingCaptions();
      applyCapturePauseState({ isPaused: true, captureEpoch, capturePausedAt: at, capturePausedMs });
    }
    renderPill();

    const result = typeof chrome !== "undefined" && chrome.runtime?.id
      ? await sendBgMessage({ action: "SET_CAPTURE_PAUSED", lectureId, captureEpoch, paused, at })
      : {
          status: "ok", isPaused: paused, captureEpoch: captureEpoch + 1,
          capturePausedAt: paused ? at : null,
          capturePausedMs: capturePausedMs + (paused ? 0 : Math.max(0, at - (capturePausedAt ?? at))),
        };
    if (lectureId !== activeLectureId) return;
    pauseTransitionPending = false;
    if (result?.status === "ok") applyCapturePauseState(result);
    else showToast(paused ? "Could not sync the pause. Try resuming capture." : "Could not resume capture. Try again.");
    renderPill();
  }

  function openRecordingEntryPopup(kind, trigger, { entry: initialEntry, action: initialAction, selection: initialSelection } = {}) {
    const isNote = kind === "note";
    const existingPassage = initialEntry || initialSelection;
    if (!trigger || !isCapturing || entryWriteRequest || (!existingPassage && (isNote ? !activeSlideId : isPaused || !slideCount))) return;
    if (!existingPassage && recordingEntryPopup?.trigger === trigger) return;
    closeRecordingEntryPopup(false);

    const popup = shadowRoot.getElementById("jotdown-recording-entry-popup");
    const title = popup.querySelector("h2");
    const meta = popup.querySelector(".recording-entry-meta");
    const viewButton = popup.querySelector("[data-entry-view]");
    const newButton = popup.querySelector("[data-entry-new]");
    const editor = popup.querySelector('[data-entry-page="editor"]');
    const passage = editor.querySelector(".recording-entry-passage");
    const textarea = editor.querySelector("textarea");
    const hint = editor.querySelector(".recording-entry-hint");
    const [cancel, submit] = editor.querySelectorAll("button");
    const editorError = editor.querySelector("[role=alert]");
    const list = popup.querySelector(".recording-entry-list");
    const empty = popup.querySelector(".recording-entry-empty");
    const details = popup.querySelector(".recording-entry-text");
    const editButton = popup.querySelector("[data-entry-edit]");
    const deleteButton = popup.querySelector("[data-entry-delete]");
    const label = isNote ? "Note" : "Bookmark";
    const heading = isNote ? "Quick Note" : "Bookmark moment";
    const lectureId = activeLectureId;
    let entries = null;
    let loadFailed = false;
    let selected = null;
    let page;
    let request = 0;
    const session = { trigger, refresh: refreshEntries, disposeConfirmation: null };
    recordingEntryPopup = session;

    function sameEntry(a, b) {
      return a.id === b.id && a.slideId === b.slideId;
    }

    function showPage(next, nextTitle, moment) {
      page = next;
      title.textContent = nextTitle;
      for (const section of popup.querySelectorAll("[data-entry-page]")) {
        section.hidden = section.dataset.entryPage !== next;
      }
      meta.hidden = !moment;
      meta.textContent = moment ? `Slide ${moment.slideNumber} \u00b7 ${moment.time}` : "";
      if (moment) popup.setAttribute("aria-describedby", meta.id);
      else popup.removeAttribute("aria-describedby");
      viewButton.setAttribute("aria-expanded", String(next === "list"));
      newButton.hidden = next === "editor";
      popup.scrollTop = 0;
    }

    function openEntryMenu(event, entry) {
      if (entryWriteRequest) return;
      event.preventDefault();
      event.stopPropagation();
      const anchor = event.currentTarget;
      const point = { clientX: event.clientX, clientY: event.clientY };
      void import(chrome.runtime.getURL("assets/live-transcript.js")).then(({ showAnnotationActions }) => {
        if (recordingEntryPopup !== session || !anchor.isConnected || anchor.closest("[hidden]")) return;
        showAnnotationActions(anchor, point, () => showEditor(entry), () => {
          showDetails(entry);
          void deleteEntry(entry);
        });
      }).catch(() => {
        if (recordingEntryPopup === session) showToast("Could not open annotation actions.");
      });
    }

    function renderList() {
      viewButton.textContent = `View Saved (${entries?.length ?? 0})`;
      if (page !== "list") return;
      empty.textContent = entries?.length ? "" : loadFailed
        ? `Could not load saved ${kind}s.`
        : entries ? `No saved ${kind}s yet.` : "Loading saved entries\u2026";
      const listKey = JSON.stringify(entries);
      if (list.dataset.entries === listKey) return;
      list.dataset.entries = listKey;
      list.replaceChildren(...(entries || []).map((entry) => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        const time = document.createElement("time");
        const snippet = document.createElement("span");
        button.type = "button";
        time.textContent = entry.time;
        snippet.textContent = entry.text.trim().replace(/\s+/g, " ") || label;
        button.append(time, snippet);
        button.onclick = () => showDetails(entry);
        row.oncontextmenu = (event) => openEntryMenu(event, entry);
        row.append(button);
        return row;
      }));
    }

    async function refreshEntries() {
      const latest = ++request;
      const result = await sendBgMessage({ action: "GET_CAPTURE_SAVED_ENTRIES", lectureId, kind });
      if (recordingEntryPopup !== session || latest !== request) return;
      loadFailed = result?.status !== "ok";
      if (!loadFailed) entries = result.entries;
      renderList();
      if (page === "details" && !loadFailed) {
        const updated = entries.find((entry) => sameEntry(entry, selected));
        if (updated) {
          selected = updated;
          details.textContent = updated.text || "No note added.";
        } else if (!popup.querySelector(".delete-confirmation[open]")) {
          showList();
        }
      }
    }

    function showList() {
      selected = null;
      showPage("list", `Saved ${label}s`);
      renderList();
      newButton.focus();
    }

    function showDetails(entry) {
      selected = entry;
      showPage("details", `Saved ${label}`, entry);
      details.textContent = entry.text || "No note added.";
      editButton.focus();
    }

    function showEditor(entry, selection) {
      const newMoment = !entry && !selection;
      const elapsedMs = newMoment ? elapsedCaptureMs() : selection?.elapsedMs;
      if (newMoment) {
        // Record the caption visible at the chosen moment even if a throttled scan is still pending.
        captionScraper.scanMeetCaptions(elapsedMs);
        captionScraper.flushAllPendingCaptions();
      }
      const moment = {
        lectureId,
        slideId: entry?.slideId ?? selection?.slideId ?? activeSlideId,
        slideNumber: entry?.slideNumber ?? selection?.slideNumber ?? slideCount,
        time: entry?.time ?? selection?.timestamp ?? formatElapsed(elapsedMs),
        elapsedMs,
        ...(selection ? { highlight: selection.highlight, transcriptId: selection.transcriptId } : {}),
      };
      const id = entry?.id || `${isNote ? "n" : "b"}-${crypto.randomUUID()}`;
      selected = entry || null;
      showPage("editor", entry ? `Edit ${label}` : heading, moment);
      passage.hidden = !selection;
      passage.textContent = selection?.highlight.text ?? "";
      hint.hidden = !newMoment;
      if (newMoment) textarea.setAttribute("aria-describedby", hint.id);
      else textarea.removeAttribute("aria-describedby");
      editorError.hidden = true;
      textarea.value = entry?.text || "";
      submit.disabled = isNote && !textarea.value.trim();
      cancel.onclick = () => entry ? showDetails(selected || entry) : closeRecordingEntryPopup();
      textarea.focus();

      editor.onsubmit = async (event) => {
        event.preventDefault();
        if (submit.disabled || entryWriteRequest) return;
        const text = textarea.value;
        popup.setAttribute("aria-busy", "true");
        cancel.disabled = submit.disabled = viewButton.disabled = textarea.readOnly = true;
        editorError.hidden = true;
        entryWriteRequest = sendBgMessage(isNote
          ? { action: "UPDATE_SLIDE_QUICK_NOTE", ...moment, noteId: id, text, create: !entry }
          : { action: "CAPTURE_BOOKMARK", ...moment, bookmarkId: id, note: text, createIfMissing: !entry }
        );
        const result = await entryWriteRequest;
        entryWriteRequest = null;
        if (recordingEntryPopup !== session) return;
        popup.removeAttribute("aria-busy");
        cancel.disabled = submit.disabled = viewButton.disabled = textarea.readOnly = false;
        if (result?.status === "saved") {
          showToast(`${isNote ? "Quick Note" : "Bookmark"} saved!`, "success");
          void refreshLivePreview();
          if (entry) {
            showDetails({ ...entry, text });
            void refreshEntries();
          } else {
            closeRecordingEntryPopup();
          }
        } else {
          editorError.textContent = `Could not save the ${kind}. Try again.`;
          editorError.hidden = false;
          textarea.focus();
        }
      };
    }

    viewButton.onclick = () => {
      if (page !== "list") showList();
      void refreshEntries();
    };
    newButton.onclick = () => showEditor();
    editButton.onclick = () => showEditor(selected);
    deleteButton.onclick = () => { if (selected) void deleteEntry(selected); };
    details.closest("[data-entry-page]").oncontextmenu = (event) => {
      if (selected) openEntryMenu(event, selected);
    };

    async function deleteEntry(entry) {
      if (entryWriteRequest || deleteButton.disabled) return;
      const target = { lectureId, slideId: entry.slideId };
      const payload = isNote
        ? { action: "UPDATE_SLIDE_QUICK_NOTE", ...target, noteId: entry.id, remove: true }
        : { action: "DELETE_CAPTURE_BOOKMARK", ...target, bookmarkId: entry.id };
      deleteButton.disabled = true;
      try {
        session.disposeConfirmation = await openOverlayConfirmation(popup, {
          title: `Delete this ${kind}?`,
          description: isNote
            ? "This will remove the saved note from this slide."
            : "This will remove the saved bookmark from your list.",
          errorMessage: `Could not delete the ${kind}. Try again.`,
          onConfirm: async () => {
            if (entryWriteRequest || recordingEntryPopup !== session) throw new Error("Entry unavailable");
            entryWriteRequest = sendBgMessage(payload);
            try {
              if ((await entryWriteRequest)?.status !== "deleted") throw new Error("Entry deletion failed");
            } finally {
              entryWriteRequest = null;
            }
          },
          onClose: (confirmed) => {
            session.disposeConfirmation = null;
            if (recordingEntryPopup !== session) return;
            if (!confirmed) {
              deleteButton.focus({ preventScroll: true });
              return;
            }
            entries = entries?.filter((item) => !sameEntry(item, entry)) ?? null;
            showList();
            showToast(`${label} deleted`, "success");
            void refreshEntries();
            void refreshLivePreview();
          },
        }, true);
      } catch {
        showToast("Could not open the delete confirmation.");
      } finally {
        deleteButton.disabled = false;
      }
    }
    textarea.oninput = () => { submit.disabled = isNote && !textarea.value.trim(); };
    popup.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key === "Escape" && !popup.querySelector(".delete-confirmation[open]")) {
        event.preventDefault();
        closeRecordingEntryPopup();
      }
    };

    textarea.setAttribute("aria-label", isNote ? "Quick note" : "Bookmark note");
    textarea.placeholder = isNote ? "Write something important before you forget\u2026" : "What makes this moment important?";
    submit.textContent = `Save ${label}`;
    newButton.textContent = `New ${label}`;
    popup.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    positionToolbarOverlays(shadowRoot.getElementById("jotdown-pill"));
    if (initialEntry && initialAction !== "edit") {
      showDetails(initialEntry);
      if (initialAction === "delete") void deleteEntry(initialEntry);
    } else {
      showEditor(initialEntry, initialSelection);
    }
    renderList();
    void refreshEntries();
  }

  function closeRecordingEntryPopup(restoreFocus = true) {
    const popup = shadowRoot?.getElementById("jotdown-recording-entry-popup");
    if (!popup || popup.hidden) return false;
    if (entryWriteRequest) return true;
    recordingEntryPopup?.disposeConfirmation?.();
    popup.hidden = true;
    const trigger = recordingEntryPopup?.trigger;
    recordingEntryPopup = null;
    trigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus && trigger?.isConnected) trigger.focus();
    return true;
  }

  const meetPrompt = window.__JOTDOWN_CREATE_MEET_PROMPT__({
    isMeetPage,
    isMeetRoomUrl,
    getMeetRoomCode,
    isInActiveMeetCall,
    getShadowRoot: () => shadowRoot,
    createHost,
    isCapturing: () => isCapturing,
    isStartingCapture: () => isStartingCapture,
    startCaptureSession,
    sendBgMessage,
    openOverlayConfirmation,
    showToast,
  });

  const { icon: meetPromptIcon } = meetPrompt;

  async function startCaptureSession(subject, confirmedTitle, captureWhisperMode) {
    if (isCapturing || isStartingCapture || isFinishingCapture) return { status: "busy" };
    isStartingCapture = true;
    try {
      const captureSubject = typeof subject === "string" ? subject.trim() : "";
      const hasExtension = typeof chrome !== "undefined" && chrome.runtime?.sendMessage;
      await captionScraper.restoreMeetCaptionSetting();
      const roomCode = isMeetRoomUrl() ? getMeetRoomCode() : "";
      const captionsBeforeCapture = captionScraper.readMeetCaptionSetting();
      const result = await sendBgMessage({
        action: "START_CAPTURE_SESSION",
        subject: captureSubject,
        confirmedTitle,
        captureWhisperMode,
        tabTitle: document.title,
        meetRoomCode: roomCode,
      });
      if (hasExtension && result?.status !== "started") return result ?? { status: "error" };

      isCapturing = true;
      isPaused = false;
      reportedTranscriptionFailure = false;
      audioFallbackActive = Boolean(result?.audioFallbackActive);
      capturedMeetRoomCode = roomCode;
      meetPrompt.dismissMeetJoinPrompt(false);
      captureStartedAt = result?.startTime ?? Date.now();
      capturePausedAt = null;
      capturePausedMs = 0;
      captureEpoch = 0;
      pauseTransitionPending = false;
      slideCount = 0;
      wordCount = 0;
      activeSlideId = null;
      activeLectureId = result?.lectureId || `lecture-dev-${Date.now()}`;
      captionScraper.resetCaptionTracking();
      captionScraper.beginCaptionSession(activeLectureId, roomCode, captionsBeforeCapture);
      if (!hasExtension) {
        localStorage.setItem(
          "jotdown-extension-state",
          JSON.stringify({ isCapturing, isPaused, activeLectureId, slideCount, wordCount: 0, subject: captureSubject })
        );
      }

      createHost();
      startTimer();
      renderPill();
      startCallEndWatcher();
      if (hasExtension && result?.whisperMode !== "off" && !audioFallbackActive) {
        showToast("Original audio is not recording. Open JotDown from the Chrome toolbar on the Meet tab to connect audio.");
      }
      // Centered Meet modal avoids calling getDisplayMedia() so Chrome never shows the
      // "Allow meet.google.com to see this tab" dialog or "Sharing this tab..." banner.
      // Starting from (or opening) the JotDown toolbar icon attaches silent chrome.tabCapture Whisper audio automatically.
      // Start the live detectors after the first slide attempt, even if that frame was unavailable.
      const lectureId = activeLectureId;
      captureImmediateFirstSlide().catch(() => {}).then(() => {
        if (!isCapturing || activeLectureId !== lectureId) return;
        startSlideDetector();
        captionScraper.startCaptionScraper();
      });
      return { status: "started", lectureId };
    } finally {
      isStartingCapture = false;
    }
  }

  function clearCallEndCheckTimers() {
    for (const id of callEndCheckTimers) {
      window.clearTimeout(id);
    }
    callEndCheckTimers = [];
  }

  function warnBeforeLeavingCapture(event) {
    if (!isCapturing || isFinishingCapture) return;
    event.preventDefault();
    event.returnValue = true;
  }

  function flushCaptureCaptions() {
    if (!isCapturing) return;
    try {
      captionScraper.scanMeetCaptions();
    } catch {}
    captionScraper.flushAllPendingCaptions();
  }

  function onCaptureVisibilityChange() {
    if (document.hidden) flushCaptureCaptions();
  }

  function detachMeetLeaveListener() {
    clearCallEndCheckTimers();
    window.removeEventListener("beforeunload", warnBeforeLeavingCapture);
    window.removeEventListener("pagehide", flushCaptureCaptions);
    document.removeEventListener("visibilitychange", onCaptureVisibilityChange);
    if (callEndWatchTimer !== null) {
      window.clearInterval(callEndWatchTimer);
      callEndWatchTimer = null;
    }
    if (meetLeaveClickHandler) {
      document.removeEventListener("click", meetLeaveClickHandler, true);
      meetLeaveClickHandler = null;
    }
  }

  function startCallEndWatcher() {
    detachMeetLeaveListener();
    if (!isMeetPage() || !isCapturing) return;

    const checkIfCallEnded = () => {
      if (!isCapturing || isFinishingCapture) return false;
      if (capturedMeetRoomCode && getMeetRoomCode() !== capturedMeetRoomCode) {
        void finishCaptureAndOpenDashboard();
        return true;
      }
      if (isMeetCallEndedScreen()) {
        void finishCaptureAndOpenDashboard();
        return true;
      }
      return false;
    };

    meetLeaveClickHandler = (event) => {
      if (!isCapturing || isFinishingCapture) return;
      if (!isMeetLeaveButtonElement(event.target)) return;

      const btn = event.target.closest?.('button, [role="button"]') || event.target;
      const combined = getButtonCombinedText(btn, document);
      const isFinalHostChoice =
        combined.includes("just leave the call") ||
        combined.includes("end the call for everyone");

      clearCallEndCheckTimers();
      for (const delay of isFinalHostChoice ? [350, 900] : [550, 1200, 2200]) {
        const tid = window.setTimeout(() => {
          if (!isCapturing || isFinishingCapture) return;
          if (!checkIfCallEnded() && !isInActiveMeetCall()) {
            void finishCaptureAndOpenDashboard();
          }
        }, delay);
        callEndCheckTimers.push(tid);
      }
    };

    window.addEventListener("beforeunload", warnBeforeLeavingCapture);
    window.addEventListener("pagehide", flushCaptureCaptions);
    document.addEventListener("visibilitychange", onCaptureVisibilityChange);
    document.addEventListener("click", meetLeaveClickHandler, true);
    callEndWatchTimer = window.setInterval(checkIfCallEnded, 1000);
  }

  async function saveCaptureAndOpenReview(lectureId, duration) {
    const saved = await sendBgMessage({ action: "STOP_CAPTURE_SESSION", lectureId, duration });
    if (saved?.status === "inactive") return;
    if (saved?.status !== "stopped" || !saved.lectureId) {
      showToast("Could not save the lecture.");
    }
  }

  async function finishCaptureAndOpenDashboard() {
    if (isFinishingCapture || !isCapturing) return;
    isFinishingCapture = true;
    try {
      const finalLectureId = activeLectureId;
      const finalDuration = formatElapsed();

      if (candidateLuma && Date.now() - candidateSince >= 1000) {
        const finalFrame = await sampleCurrentFrame({ allowFallback: false }).catch(() => null);
        if (finalFrame && finalFrame.luma) {
          await commitSlide(finalFrame.getDataUrl(), finalFrame.luma).catch(() => {});
        }
      }
      flushCaptureCaptions();

      // Flush final slide's local audio clip into IndexedDB before stopping the session
      await localAudio.stopLocalTabAudioCapture();
      setLivePreviewOpen(false, false);
      await entryWriteRequest;

      detachMeetLeaveListener();
      captionScraper.stopCaptionScraper();
      stopSlideDetector();
      stopTimer();

      isCapturing = false;
      isPaused = false;
      audioFallbackActive = false;
      activeLectureId = null;
      activeSlideId = null;
      capturedMeetRoomCode = "";

      closeStopConfirmation();
      renderPill();
      await captionScraper.restoreMeetCaptionSetting();

      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        await saveCaptureAndOpenReview(finalLectureId, finalDuration);
      } else {
        localStorage.removeItem("jotdown-extension-state");
        window.open("/index.html?captured=1", "_blank");
      }
    } finally {
      isFinishingCapture = false;
    }
  }

  function closeStopConfirmation() {
    disposeStopConfirmation?.();
    disposeStopConfirmation = null;
  }

  async function discardCapture(lectureId) {
    if (isFinishingCapture || !isCapturing || lectureId !== activeLectureId) return;
    isFinishingCapture = true;
    try {
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        const result = await sendBgMessage({ action: "DISCARD_CAPTURE_SESSION", lectureId });
        if (result?.status !== "discarded") throw new Error("Discard failed");
      } else {
        localStorage.removeItem("jotdown-extension-state");
      }
      if (activeLectureId === lectureId) cleanupSession();
      await captionScraper.restoreMeetCaptionSetting();
    } finally {
      isFinishingCapture = false;
    }
  }

  async function openStopConfirmation(lectureId) {
    const canConfirm = () => isCapturing && !isFinishingCapture && lectureId && lectureId === activeLectureId;
    if (!canConfirm()) return false;
    try {
      const { showConfirmation } = await loadFeedback();
      const slot = shadowRoot?.getElementById("modal-slot");
      if (!canConfirm() || !slot) return false;
      if (!disposeStopConfirmation) {
        const dispose = showConfirmation(slot, {
          title: "End this capture?",
          showCloseButton: true,
          description: "Save this lecture to My Library and open it for review.",
          mascotMood: "thinking",
          resolveAsset: resolveFeedbackAsset,
          cancelLabel: "Keep Capturing",
          confirmLabel: "Save & Review",
          alternative: {
            label: "Discard Capture",
            placement: "below",
            onSelect: () => {
              disposeStopConfirmation = null;
              if (!canConfirm()) return;
              const discardDialog = showConfirmation(slot, {
                title: "Discard this lecture?",
                description: "This permanently discards the current capture, including its slides, transcript, quick notes, and bookmarks.",
                resolveAsset: resolveFeedbackAsset,
                cancelLabel: "Keep Capture",
                confirmLabel: "Discard Lecture",
                errorMessage: "Could not discard this capture. Try again.",
                onConfirm: () => discardCapture(lectureId),
                onClose: () => {
                  if (disposeStopConfirmation === discardDialog) disposeStopConfirmation = null;
                },
              }, true);
              disposeStopConfirmation = discardDialog;
            },
          },
          onConfirm: finishCaptureAndOpenDashboard,
          onClose: () => {
            if (disposeStopConfirmation === dispose) disposeStopConfirmation = null;
          },
        });
        disposeStopConfirmation = dispose;
      }
      return Boolean(disposeStopConfirmation);
    } catch {
      showToast("Could not open the save confirmation. Try again.");
      return false;
    }
  }

  function cleanupSession() {
    localAudio.stopLocalTabAudioCapture();
    detachMeetLeaveListener();
    captionScraper.stopCaptionScraper();
    void captionScraper.restoreMeetCaptionSetting();
    stopSlideDetector();
    stopTimer();
    isCapturing = false;
    isPaused = false;
    pauseTransitionPending = false;
    audioFallbackActive = false;
    activeLectureId = null;
    activeSlideId = null;
    capturedMeetRoomCode = "";
    closeStopConfirmation();
    renderPill();
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === "TRANSCRIPTION_FAILURE") {
        if (isCapturing) {
          if (message.issue === "audio") {
            showToast("Tab audio stopped. Reopen the JotDown popup to reconnect.");
          } else if (message.issue === "audio-save") {
            showToast("A slide’s original audio could not be saved.");
          } else if (!reportedTranscriptionFailure) {
            reportedTranscriptionFailure = true;
            showToast(captionScraper.hasDetectedCaptions()
              ? "Local transcription failed. Meet captions are being saved."
              : "Local transcription failed. Check that Meet captions are enabled.");
          }
        }
        return false;
      }
      if (message.action === "CLOSE_LIVE_PREVIEW") {
        livePreviewRequest++;
        setLivePreviewOpen(false, false);
        sendResponse({ status: "closed" });
        return false;
      }
      if (message.action === "DISMISS_MEET_PROMPT") {
        if (meetPrompt.isShowing()) meetPrompt.dismissMeetJoinPrompt(false);
        sendResponse({ status: "dismissed" });
        return false;
      }
      if (message.action === "SHOW_STOP_CAPTURE_CONFIRMATION") {
        void openStopConfirmation(message.lectureId).then((shown) => {
          sendResponse({ status: shown ? "shown" : "inactive" });
        });
        return true;
      }
      if (message.action !== "START_CONFIRMED_CAPTURE") return;
      if (message.permissionConfirmed !== true) {
        sendResponse({ status: "permission_required" });
        return;
      }
      startCaptureSession(message.subject, message.confirmedTitle, message.captureWhisperMode)
        .then(sendResponse)
        .catch(() => sendResponse({ status: "error" }));
      return true;
    });

    // Always start the Anti-Forgot Meet call watcher independently (never blocked if GET_TAB_ID wakes service worker late)
    meetPrompt.startMeetJoinWatcher();

    chrome.runtime.sendMessage({ action: "GET_TAB_ID" }, (res) => {
      if (chrome.runtime.lastError) return;
      myTabId = res?.tabId ?? null;

      if (chrome.storage && chrome.storage.local && myTabId !== null) {
        chrome.storage.local.get(
          [
            "isCapturing",
            "isPaused",
            "capturingTabId",
            "activeLectureId",
            "activeSlideId",
            "slideCount",
            "wordCount",
            "startTime",
            "capturePausedAt",
            "capturePausedMs",
            "captureEpoch",
            "audioFallbackActive",
            "capturedMeetRoomCode",
          ],
          (result) => {
            audioFallbackActive = Boolean(result.audioFallbackActive);
            if (result.isCapturing && result.capturingTabId === myTabId && result.activeLectureId) {
              const savedRoom = result.capturedMeetRoomCode || "";
              const currentRoom = isMeetRoomUrl() ? getMeetRoomCode() : "";
              captureStartedAt = result.startTime ?? Date.now();
              capturePausedAt = result.isPaused ? (result.capturePausedAt ?? Date.now()) : null;
              capturePausedMs = result.capturePausedMs ?? 0;
              captureEpoch = result.captureEpoch ?? 0;
              if (savedRoom && currentRoom !== savedRoom) {
                void saveCaptureAndOpenReview(result.activeLectureId, formatElapsed());
                return;
              }
              isCapturing = true;
              isPaused = Boolean(result.isPaused);
              capturedMeetRoomCode = savedRoom || currentRoom;
              meetPrompt.dismissMeetJoinPrompt(false);
              activeLectureId = result.activeLectureId;
              captionScraper.beginCaptionSession(activeLectureId, capturedMeetRoomCode);
              activeSlideId = result.activeSlideId || null;
              slideCount = result.slideCount || 0;
              wordCount = result.wordCount || 0;
              createHost();
              startTimer();
              renderPill();
              startCallEndWatcher();
              startSlideDetector();
              if (!isPaused && captureEpoch > 0) captionScraper.markResumeBoundary();
              captionScraper.startCaptionScraper();
            }
          }
        );
      }
    });

    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") return;
        if (changes.audioFallbackActive) {
          audioFallbackActive = Boolean(changes.audioFallbackActive.newValue);
        }
        if (changes.isCapturing && changes.isCapturing.newValue === true && meetPrompt.isShowing()) {
          meetPrompt.dismissMeetJoinPrompt(false);
        }
        if (changes.isCapturing && changes.isCapturing.newValue === false) {
          cleanupSession();
        } else if (
          changes.capturingTabId &&
          myTabId !== null &&
          changes.capturingTabId.newValue !== myTabId &&
          isCapturing
        ) {
          cleanupSession();
        } else if (isCapturing && (changes.isPaused || changes.captureEpoch || changes.wordCount)) {
          if (!pauseTransitionPending && (changes.isPaused || changes.captureEpoch)) {
            applyCapturePauseState({
              isPaused: Boolean(changes.isPaused ? changes.isPaused.newValue : isPaused),
              captureEpoch: changes.captureEpoch?.newValue ?? captureEpoch,
              capturePausedAt: changes.capturePausedAt ? changes.capturePausedAt.newValue : capturePausedAt,
              capturePausedMs: changes.capturePausedMs?.newValue ?? capturePausedMs,
            });
          }
          if (changes.wordCount) wordCount = changes.wordCount.newValue || 0;
          renderPill();
        }
        if (changes.lastEntrySyncAt) void recordingEntryPopup?.refresh();
        if (isCapturing && (changes.lastEntrySyncAt || changes.lastSyncAt || changes.slideCount || changes.wordCount)) {
          void refreshLivePreview();
        }
      });
    }
  } else {
    // Local dev test hook
    window.addEventListener("jotdown-start-capture", (e) => {
      if (e.detail?.permissionConfirmed === true) void startCaptureSession(e.detail.subject);
    });
  }
})();
