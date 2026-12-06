(function () {
  if (window.__JOTDOWN_SLIDE_MATH__) return;

  const SAMPLE_INTERVAL_MS = 700;
  const DIFF_GRID_W = 64;
  const DIFF_GRID_H = 36;
  const DIFF_PIXEL_DELTA = 14;
  const DIFF_MEAN_THRESHOLD = 0.035;
  const DIFF_CHANGED_RATIO = 0.045; // >4.5% of 64x36 blocks changed (catches same-template text slides, ignores tiny pointer/underline)
  const STABLE_MEAN_DELTA = 0.025;
  const STABLE_CHANGED_RATIO = 0.02;
  const DWELL_TIME_MS = 1200; // >=1.2s persistence before committing new slide (prevents transition/shimmer spam)
  const MIN_SLIDE_INTERVAL_MS = 3500; // >=3.5s cooldown between automatic slides (prevents rapid micro-slides)
  const MAX_SNAPSHOT_WIDTH = 1280;

  const diffCanvas = document.createElement("canvas");
  diffCanvas.width = DIFF_GRID_W;
  diffCanvas.height = DIFF_GRID_H;
  const diffCtx = diffCanvas.getContext("2d", { willReadFrequently: true });

  const snapCanvas = document.createElement("canvas");
  const snapCtx = snapCanvas.getContext("2d");

  function computeGrayscaleLuma(source, sw, sh) {
    if (!diffCtx || !sw || !sh) return null;
    try {
      diffCtx.drawImage(source, 0, 0, sw, sh, 0, 0, DIFF_GRID_W, DIFF_GRID_H);
      const pixels = diffCtx.getImageData(0, 0, DIFF_GRID_W, DIFF_GRID_H).data;
      const count = DIFF_GRID_W * DIFF_GRID_H;
      const luma = new Uint8Array(count);
      for (let i = 0, p = 0; i < count; i++, p += 4) {
        // Rec. 601 perceptual luminance
        luma[i] = Math.round(0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]);
      }
      return luma;
    } catch {
      return null;
    }
  }

  function compareLumaFrames(a, b) {
    if (!a || !b || a.length !== b.length) {
      return { meanDelta: 1, changedRatio: 1 };
    }
    let meanDiffSum = 0;
    for (let i = 0; i < a.length; i++) {
      meanDiffSum += a[i] - b[i];
    }
    const globalShift = meanDiffSum / a.length;

    let sum = 0;
    let changed = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = Math.abs(a[i] - b[i] - globalShift);
      sum += diff;
      if (diff >= DIFF_PIXEL_DELTA) changed++;
    }
    return {
      meanDelta: sum / (a.length * 255),
      changedRatio: changed / a.length,
    };
  }

  function isSlideChanged(a, b) {
    const { meanDelta, changedRatio } = compareLumaFrames(a, b);
    return meanDelta > DIFF_MEAN_THRESHOLD || changedRatio > DIFF_CHANGED_RATIO;
  }

  function isCandidateStable(a, b) {
    const { meanDelta, changedRatio } = compareLumaFrames(a, b);
    return meanDelta <= STABLE_MEAN_DELTA && changedRatio <= STABLE_CHANGED_RATIO;
  }

  function isNearBlackFrame(luma) {
    if (!luma || !luma.length) return false;
    let sum = 0;
    let brightCount = 0;
    for (let i = 0; i < luma.length; i++) {
      const v = luma[i];
      sum += v;
      if (v >= 60) brightCount++;
    }
    const mean = sum / luma.length;
    const brightRatio = brightCount / luma.length;
    // Skip near-pure-black loading/player screens while preserving dark-theme slides with readable text.
    return mean < 14 && brightRatio < 0.015;
  }

  function encodeCanvasSnapshot(source, sw, sh) {
    if (!snapCtx || !sw || !sh) return null;
    try {
      const scale = sw > MAX_SNAPSHOT_WIDTH ? MAX_SNAPSHOT_WIDTH / sw : 1;
      const dw = Math.max(1, Math.round(sw * scale));
      const dh = Math.max(1, Math.round(sh * scale));
      snapCanvas.width = dw;
      snapCanvas.height = dh;
      snapCtx.drawImage(source, 0, 0, sw, sh, 0, 0, dw, dh);
      const webp = snapCanvas.toDataURL("image/webp", 0.78);
      if (webp && webp.startsWith("data:image/webp")) return webp;
      return snapCanvas.toDataURL("image/jpeg", 0.78);
    } catch {
      return null;
    }
  }

  function loadImageFromDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  function locatePresentationVideo(isMeetPage, getActiveDocuments, cachedVideo) {
    if (
      cachedVideo &&
      cachedVideo.isConnected &&
      !cachedVideo.ended &&
      cachedVideo.readyState >= 2 &&
      cachedVideo.videoWidth >= 320 &&
      cachedVideo.videoHeight >= 180
    ) {
      const ownerDoc = cachedVideo.ownerDocument || document;
      if (ownerDoc.hidden) {
        return cachedVideo;
      }
      const r = cachedVideo.getBoundingClientRect();
      if (r.width >= 200 && r.height >= 120) {
        return cachedVideo;
      }
    }

    const docs = getActiveDocuments();
    let best = null;
    let bestScore = 0;

    for (const doc of docs) {
      const isPip = doc !== document;
      const win = doc.defaultView || window;

      if (isMeetPage()) {
        const presContainer = doc.querySelector(
          '[data-requested-participant-id*="presentation" i], [data-is-presentation="true"], [data-participant-id*="presentation" i], [aria-label*="presentation" i], [aria-label*="presenting" i]'
        );
        if (presContainer) {
          const v = presContainer.querySelector("video");
          if (v && v.readyState >= 2 && !v.ended && v.videoWidth >= 320 && v.videoHeight >= 180) {
            return v;
          }
        }
      }

      const candidates = [];
      const videos = Array.from(doc.querySelectorAll("video"));
      for (const v of videos) {
        if (v.readyState < 2 || v.ended || v.videoWidth < 320 || v.videoHeight < 180) continue;

        const rect = v.getBoundingClientRect();
        const streamArea = v.videoWidth * v.videoHeight;

        if (!isPip && !doc.hidden) {
          if (isMeetPage()) {
            const minW = Math.max(260, win.innerWidth * 0.26);
            const minH = Math.max(150, win.innerHeight * 0.22);
            if (rect.width < minW || rect.height < minH) continue;
          } else {
            if (rect.width < 160 || rect.height < 90) continue;
          }
          if (rect.bottom < 0 || rect.top > win.innerHeight) continue;
        } else if (isPip) {
          if (rect.width < 80 || rect.height < 45) continue;
        } else if (doc.hidden && isMeetPage()) {
          if (v.videoWidth < 480) continue;
        }

        const displayArea = Math.max(1, rect.width * rect.height);
        const score = isPip || doc.hidden ? streamArea : Math.max(displayArea, streamArea * 0.25);
        candidates.push({ v, score, displayArea, streamArea });
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) => b.score - a.score);

      if (isMeetPage() && candidates.length >= 2 && !isPip && !doc.hidden) {
        const top = candidates[0];
        const second = candidates[1];
        const areaRatio = top.displayArea / Math.max(1, second.displayArea);
        const streamRatio = top.streamArea / Math.max(1, second.streamArea);
        if (areaRatio < 1.35 && streamRatio < 1.35) {
          continue;
        }
      }

      if (candidates[0].score > bestScore) {
        bestScore = candidates[0].score;
        best = candidates[0].v;
      }
    }
    return best;
  }

  window.__JOTDOWN_SLIDE_MATH__ = {
    SAMPLE_INTERVAL_MS,
    DIFF_GRID_W,
    DIFF_GRID_H,
    DIFF_PIXEL_DELTA,
    DIFF_MEAN_THRESHOLD,
    DIFF_CHANGED_RATIO,
    STABLE_MEAN_DELTA,
    STABLE_CHANGED_RATIO,
    DWELL_TIME_MS,
    MIN_SLIDE_INTERVAL_MS,
    MAX_SNAPSHOT_WIDTH,
    computeGrayscaleLuma,
    compareLumaFrames,
    isSlideChanged,
    isCandidateStable,
    isNearBlackFrame,
    encodeCanvasSnapshot,
    loadImageFromDataUrl,
    locatePresentationVideo,
  };
})();
