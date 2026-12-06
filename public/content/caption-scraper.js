(function () {
  if (window.__JOTDOWN_CREATE_CAPTION_SCRAPER__) return;

  const {
    isMeetPage,
    getActiveDocuments,
    MEET_CAPTION_REGIONS,
    MEET_CAPTION_CONTAINERS,
    MEET_CAPTION_UI,
    findCaptionContainers,
    getMeetCaptionControls,
    getMeetRoomCode,
    extractCaptionEntries,
    wordsMatch,
    cleanCaptionSlice,
    collapseStutterLoops,
    computeFrontTrim,
  } = window.__JOTDOWN_CAPTION_DOM__;

  const CAPTION_FLUSH_MS = 650;
  const CAPTION_MISSING_HINT_MS = 10000;
  const CAPTION_MUTATION_THROTTLE_MS = 200;
  const CAPTION_SEGMENT_ROTATE_MS = 60000;
  const CAPTION_SESSION_KEY = "jotdown-meet-caption-session";

  window.__JOTDOWN_CREATE_CAPTION_SCRAPER__ = function createCaptionScraper(
    deps,
  ) {
    let captionObserver = null;
    let pipCaptionObserver = null;
    let pipEnterHandler = null;
    let captionScanInterval = null;
    let captionScanThrottleTimer = null;
    let captionHintTimeout = null;
    let captionToastTimeout = null;
    let captionRetryTimers = [];
    let captionLanguageTimers = [];
    let captionSession = null;
    let hasDetectedCaptions = false;
    let hasAutoSelectedLanguage = false;
    let captionsHidden = true;
    const captionStyles = new Map();
    let captionSeq = 0;
    let captionNodeState = new WeakMap();
    let resumeRows = new WeakMap();
    let resumeCaptions = new Map();
    const pendingCaptionFlushes = new Map();
    let lastCommittedKey = "";
    let lastCommittedSegmentId = null;
    let pendingSlideHold = false;

    function clearCaptionLanguageTimers() {
      for (const id of captionLanguageTimers) {
        window.clearTimeout(id);
      }
      captionLanguageTimers = [];
    }

    function clearCaptionRetryTimers() {
      for (const id of captionRetryTimers) {
        window.clearTimeout(id);
      }
      captionRetryTimers = [];
    }

    function findFilipinoOption(doc) {
      const options = doc.querySelectorAll(
        '[role="option"], [role="menuitemradio"], [role="menuitem"], li',
      );
      let fallback = null;
      for (const opt of options) {
        if (opt.closest("#jotdown-overlay-root")) continue;
        const style = doc.defaultView?.getComputedStyle?.(opt);
        if (style && (style.display === "none" || style.visibility === "hidden")) continue;
        const txt = (opt.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (!txt || txt.length > 48) continue;
        if (txt === "filipino (philippines)" || txt.startsWith("filipino (philippines)")) {
          return opt;
        }
        if (!fallback && (txt === "filipino" || txt.startsWith("filipino ("))) {
          fallback = opt;
        }
      }
      return fallback;
    }

    function findCaptionLanguageTrigger(doc) {
      const scopes = Array.from(
        doc.querySelectorAll(
          MEET_CAPTION_REGIONS + ", " + MEET_CAPTION_CONTAINERS + ", .gPfPb",
        ),
      );
      const seen = new Set();
      const candidates = [];
      for (const scope of scopes) {
        if (scope.closest("#jotdown-overlay-root")) continue;
        for (const el of scope.querySelectorAll(
          'select, [role="combobox"], button[aria-haspopup="listbox"], button[aria-haspopup="menu"], button[aria-label*="language" i], [role="button"][aria-label*="language" i]',
        )) {
          if (el.closest("#jotdown-overlay-root") || seen.has(el)) continue;
          seen.add(el);
          candidates.push(el);
        }
      }
      for (const el of doc.querySelectorAll(
        'select[aria-label*="language" i], [role="combobox"][aria-label*="language" i], button[aria-label*="caption language" i], button[aria-label*="spoken language" i]',
      )) {
        if (el.closest("#jotdown-overlay-root") || seen.has(el)) continue;
        seen.add(el);
        candidates.push(el);
      }

      for (const el of candidates) {
        const style = doc.defaultView?.getComputedStyle?.(el);
        if (style && style.display === "none") continue;
        const label = (
          (el.getAttribute("aria-label") || "") +
          " " +
          (el.textContent || "")
        )
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        if (label.includes("translate") && !label.includes("spoken")) continue;
        return el;
      }
      return null;
    }

    async function ensureFilipinoCaptionLanguage() {
      if (!isMeetPage() || !deps.isCapturing() || hasAutoSelectedLanguage) return false;
      const docs = getActiveDocuments();

      for (const doc of docs) {
        const existingOpt = findFilipinoOption(doc);
        if (existingOpt) {
          if (existingOpt.getAttribute("aria-selected") !== "true") {
            existingOpt.click();
          }
          hasAutoSelectedLanguage = true;
          return true;
        }

        const trigger = findCaptionLanguageTrigger(doc);
        if (!trigger) continue;

        if (trigger.tagName === "SELECT") {
          const opts = Array.from(trigger.options || []);
          const current = opts[trigger.selectedIndex];
          if (current && /\bfilipino\b/i.test(current.text || "")) {
            hasAutoSelectedLanguage = true;
            return true;
          }
          const target =
            opts.find((o) => /filipino\s*\(philippines\)/i.test(o.text || "")) ||
            opts.find((o) => /\bfilipino\b/i.test(o.text || ""));
          if (target) {
            trigger.value = target.value;
            trigger.dispatchEvent(new Event("change", { bubbles: true }));
            hasAutoSelectedLanguage = true;
            return true;
          }
          continue;
        }

        const currentText = (
          (trigger.textContent || "") +
          " " +
          (trigger.getAttribute("aria-label") || "")
        ).toLowerCase();
        if (/\bfilipino\b|\btagalog\b/.test(currentText)) {
          hasAutoSelectedLanguage = true;
          return true;
        }

        try {
          trigger.click();
        } catch {
          continue;
        }

        const selected = await new Promise((resolve) => {
          let attempts = 0;
          const poll = () => {
            if (!deps.isCapturing()) {
              resolve(false);
              return;
            }
            const opt = findFilipinoOption(doc);
            if (opt) {
              opt.click();
              resolve(true);
              return;
            }
            attempts++;
            if (attempts >= 8) {
              resolve(false);
              return;
            }
            const tid = window.setTimeout(poll, 70);
            captionLanguageTimers.push(tid);
          };
          const tid = window.setTimeout(poll, 70);
          captionLanguageTimers.push(tid);
        });

        if (selected) {
          hasAutoSelectedLanguage = true;
          return true;
        }

        try {
          (doc.activeElement || doc.body || doc.documentElement).dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Escape",
              code: "Escape",
              keyCode: 27,
              bubbles: true,
              cancelable: true,
            }),
          );
        } catch {}
      }
      return false;
    }

    function scheduleFilipinoLanguageSelect() {
      if (!isMeetPage() || !deps.isCapturing() || hasAutoSelectedLanguage) return;
      clearCaptionLanguageTimers();
      for (const delay of [650, 2400]) {
        const tid = window.setTimeout(() => {
          if (!deps.isCapturing() || hasAutoSelectedLanguage) return;
          void ensureFilipinoCaptionLanguage();
        }, delay);
        captionLanguageTimers.push(tid);
      }
    }

    function readMeetCaptionSetting() {
      if (!isMeetPage()) return null;
      try {
        return getMeetCaptionControls().enabled;
      } catch {
        return null;
      }
    }

    function persistCaptionSession(session) {
      try {
        const { lectureId, roomCode, originalEnabled, autoEnable } = session;
        sessionStorage.setItem(CAPTION_SESSION_KEY, JSON.stringify({
          lectureId, roomCode, originalEnabled, autoEnable,
        }));
      } catch {}
    }

    function beginCaptionSession(lectureId, roomCode, originalEnabled = readMeetCaptionSetting()) {
      if (!isMeetPage() || !roomCode) return;
      let previous;
      try {
        previous = JSON.parse(sessionStorage.getItem(CAPTION_SESSION_KEY));
      } catch {}
      const resumed = previous?.lectureId === lectureId && previous.roomCode === roomCode;
      captionSession = {
        lectureId,
        roomCode,
        originalEnabled: resumed ? previous.originalEnabled : originalEnabled,
        autoEnable: resumed ? previous.autoEnable : null,
        ending: false,
        enabling: null,
        restoring: null,
      };
      persistCaptionSession(captionSession);
    }

    function isCurrentCaptionSession(session) {
      return captionSession === session && getMeetRoomCode() === session.roomCode;
    }

    async function waitForCaptionControls(accept, stillAllowed) {
      const deadline = Date.now() + 650;
      while (stillAllowed()) {
        const controls = getMeetCaptionControls();
        if (accept(controls)) return true;
        if (Date.now() >= deadline) return false;
        await new Promise((resolve) => window.setTimeout(resolve, 65));
      }
      return false;
    }

    async function setMeetCaptionSetting(session, enabled, stillAllowed, onAction) {
      let openedMenu;
      try {
        if (!stillAllowed()) return false;
        let controls = getMeetCaptionControls();
        if (controls.enabled === enabled) return true;
        if (!controls.action && controls.menu) {
          if (controls.menu.getAttribute("aria-expanded") !== "true") {
            openedMenu = controls.menu;
            openedMenu.click();
          }
          await waitForCaptionControls(
            (current) => current.enabled === enabled || (current.enabled === !enabled && current.action),
            stillAllowed,
          );
        }

        if (!stillAllowed()) return false;
        controls = getMeetCaptionControls();
        if (controls.enabled === enabled) return true;
        if (controls.enabled !== !enabled || !controls.action) return false;
        onAction?.();
        controls.action.click();
        // If capture ends during the click, still verify the change before restoring it.
        return await waitForCaptionControls(
          (current) => current.enabled === enabled,
          () => isCurrentCaptionSession(session),
        );
      } catch {
        return false;
      } finally {
        if (isCurrentCaptionSession(session) && openedMenu?.isConnected &&
            openedMenu.getAttribute("aria-expanded") === "true") {
          try { openedMenu.click(); } catch {}
        }
      }
    }

    function ensureMeetCaptionsEnabled() {
      const session = captionSession;
      if (!session) return;
      const stillAllowed = () => isCurrentCaptionSession(session) &&
        !session.ending && deps.isCapturing() && !hasDetectedCaptions;
      clearCaptionRetryTimers();

      function markEnableResult(enabled) {
        if (!isCurrentCaptionSession(session)) return;
        if (session.autoEnable === "pending") {
          session.autoEnable = enabled ? "confirmed" : null;
          persistCaptionSession(session);
        } else if (enabled && session.originalEnabled === null) {
          session.originalEnabled = true;
          persistCaptionSession(session);
        }
        if (enabled && !session.ending) {
          clearCaptionRetryTimers();
          scheduleFilipinoLanguageSelect();
        }
      }

      if (readMeetCaptionSetting() === true) {
        markEnableResult(true);
        return;
      }
      if (session.originalEnabled === true) return;

      const attempt = () => {
        if (!stillAllowed() || session.enabling) return;
        session.enabling = setMeetCaptionSetting(session, true, stillAllowed, () => {
          session.originalEnabled = false;
          session.autoEnable = "pending";
          persistCaptionSession(session);
        }).then(markEnableResult).finally(() => {
          session.enabling = null;
        });
      };
      for (const delay of [0, 2800]) captionRetryTimers.push(window.setTimeout(attempt, delay));
    }

    function restoreMeetCaptionSetting() {
      const session = captionSession;
      if (!session) return Promise.resolve();
      if (session.restoring) return session.restoring;
      session.ending = true;
      clearCaptionRetryTimers();
      session.restoring = (async () => {
        await session.enabling;
        if (!isCurrentCaptionSession(session) || session.originalEnabled !== false) return;
        const enabledByJotDown = session.autoEnable === "confirmed" ||
          (session.autoEnable === "pending" && readMeetCaptionSetting() === true);
        if (enabledByJotDown) {
          await setMeetCaptionSetting(session, false, () => isCurrentCaptionSession(session));
        }
      })().catch(() => {}).finally(() => {
        if (captionSession === session) {
          captionSession = null;
          try { sessionStorage.removeItem(CAPTION_SESSION_KEY); } catch {}
        }
      });
      return session.restoring;
    }


    function resetCaptionTracking() {
      if (captionScanThrottleTimer !== null) {
        window.clearTimeout(captionScanThrottleTimer);
        captionScanThrottleTimer = null;
      }
      for (const { timer } of pendingCaptionFlushes.values()) window.clearTimeout(timer);
      pendingCaptionFlushes.clear();
      captionNodeState = new WeakMap();
      resumeRows = new WeakMap();
      resumeCaptions = new Map();
      pendingSlideHold = false;
    }

    function markResumeBoundary() {
      resetCaptionTracking();
      for (const container of findCaptionContainers()) {
        for (const { node, speaker, text } of extractCaptionEntries(container)) {
          const words = text.split(/\s+/);
          const origin = { words, latestNode: node };
          resumeRows.set(node, { words, excluded: words.length, origin });
          const cached = resumeCaptions.get(speaker) || [];
          cached.push(origin);
          resumeCaptions.set(speaker, cached);
        }
      }
    }

    function retainedExcludedWords(previous, next, excluded) {
      const sameWords = (offset, count) => {
        for (let i = 0; i < count; i++) {
          if (previous[offset + i] !== next[i] && !wordsMatch(previous[offset + i], next[i])) return false;
        }
        return true;
      };
      if (sameWords(0, Math.min(excluded, next.length))) return Math.min(excluded, next.length);
      // Match a rolling caption window against text actually visible at the boundary.
      // Require the whole overlap to match so a familiar word cannot release the prefix.
      for (let offset = 1; offset < previous.length - 1; offset++) {
        const count = Math.min(previous.length - offset, next.length);
        if (count >= 2 && sameWords(offset, count)) {
          return Math.min(next.length, Math.max(0, excluded - offset));
        }
      }
      return null;
    }

    function skipResumedPrefix(boundary, words) {
      const retained = retainedExcludedWords(boundary.words, words, boundary.excluded);
      if (retained !== null) return retained;
      const before = boundary.words.slice(0, boundary.excluded);
      // A wholly new turn can replace text in the same element. If a rewrite
      // still shares a phrase with the cached turn, wait for an identifiable suffix.
      const sameWord = (a, b) => a === b || wordsMatch(a, b);
      const sharesPhrase = words.some((word, index) => index + 1 < words.length &&
        before.some((previous, i) => i + 1 < before.length &&
          sameWord(word, previous) && sameWord(words[index + 1], before[i + 1])));
      return sharesPhrase ? words.length : 0;
    }

    function captureCaptionEntries(container) {
      return extractCaptionEntries(container).flatMap((entry) => {
        const boundary = resumeRows.get(entry.node);
        const cached = resumeCaptions.get(entry.speaker);
        if (!boundary && !cached) return [entry];
        const words = entry.text.split(/\s+/);
        let excluded = 0;
        let origin = boundary?.origin;
        if (boundary) {
          if (boundary.excluded) {
            excluded = skipResumedPrefix(boundary, words);
          }
        } else {
          // Meet can remount the same accumulated caption in a new element or in PiP.
          for (const candidate of cached) {
            const recent = resumeRows.get(candidate.latestNode);
            const originalMatch = retainedExcludedWords(candidate.words, words, candidate.words.length);
            const moved = !candidate.latestNode.isConnected && recent &&
              retainedExcludedWords(recent.words, words, recent.words.length) !== null;
            if (originalMatch === null && !moved) continue;
            const skipped = moved && recent.excluded
              ? retainedExcludedWords(recent.words, words, recent.excluded) ?? originalMatch ?? words.length
              : moved ? 0 : originalMatch;
            if (origin && (skipped ?? 0) < excluded) continue;
            excluded = skipped ?? 0;
            origin = candidate;
          }
          if (origin && !origin.latestNode.isConnected) {
            const record = captionNodeState.get(origin.latestNode);
            if (record) captionNodeState.set(entry.node, record);
          }
        }
        if (origin) {
          origin.latestNode = entry.node;
          resumeRows.set(entry.node, { words, excluded, origin });
        }
        return excluded < words.length ? [{ ...entry, text: words.slice(excluded).join(" ") }] : [];
      });
    }

    function advanceCaptionSlideBoundary(newSlideId) {
      if (!newSlideId || deps.isPaused()) return;
      const containers = findCaptionContainers();
      for (const container of containers) {
        const entries = captureCaptionEntries(container);
        for (const { node, speaker, avatarUrl, text: fullText } of entries) {
          const words = (fullText || "").trim().split(/\s+/).filter(Boolean);
          let record = captionNodeState.get(node);
          if (!record) {
            record = {
              segmentId: null,
              slideId: newSlideId,
              speaker,
              avatarUrl: avatarUrl || null,
              slideStartWordIndex: words.length,
              committedPrefix: "",
              lastFullText: fullText,
              text: "",
              lastSentText: "",
              captionEvents: [],
            };
            captionNodeState.set(node, record);
          } else if (record.slideId !== newSlideId) {
            if (record.segmentId) {
              const stale = pendingCaptionFlushes.get(record.segmentId);
              if (stale) {
                window.clearTimeout(stale.timer);
                flushCaptionRecord(stale.record);
                pendingCaptionFlushes.delete(record.segmentId);
              }
            }
            record.slideId = newSlideId;
            record.slideStartWordIndex = words.length;
            record.committedPrefix = "";
            record.lastFullText = fullText;
            record.speaker = speaker;
            record.avatarUrl = avatarUrl || record.avatarUrl || null;
            record.segmentId = null;
            record.text = "";
            record.lastSentText = "";
            record.captionEvents = [];
          }
        }
      }
    }

    function recordCaptionUpdate(record, text, elapsedMs) {
      // Store each observed revision as an exact edit to the preceding snapshot.
      // The offset compresses the snapshot and does not estimate speech timing.
      let from = 0;
      while (from < record.text.length && record.text[from] === text[from]) from++;
      record.captionEvents.push({ elapsedMs, from, text: text.slice(from) });
      record.text = text;
    }

    function flushCaptionRecord(record) {
      if (
        !record ||
        !deps.getActiveLectureId() ||
        deps.isPaused() ||
        !record.segmentId ||
        !record.text
      )
        return;
      const cleanedText = record.text;
      if (!cleanedText || (cleanedText === record.lastSentText &&
          record.captionEvents.length === record.lastSentEventCount)) return;

      const prevWordsCount = record.lastSentText
        ? record.lastSentText.trim().split(/\s+/).filter(Boolean).length
        : 0;
      const nextWordsCount = cleanedText
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      if (nextWordsCount > prevWordsCount) {
        deps.addSlideWords(nextWordsCount - prevWordsCount);
      }

      record.lastSentText = cleanedText;
      record.lastSentEventCount = record.captionEvents.length;
      const dedupKey = `${record.slideId || deps.getActiveSlideId()}:${record.time}:${record.speaker}:${cleanedText}`;
      if (dedupKey === lastCommittedKey && lastCommittedSegmentId !== record.segmentId) return;
      lastCommittedKey = dedupKey;
      lastCommittedSegmentId = record.segmentId;

      deps.sendBgMessage({
        action: "CAPTURE_CAPTION",
        lectureId: deps.getActiveLectureId(),
        captureEpoch: deps.getCaptureEpoch(),
        slideId: record.slideId || deps.getActiveSlideId(),
        segment: {
          id: record.segmentId,
          time: record.time,
          speaker: record.speaker,
          avatarUrl: record.avatarUrl || null,
          text: cleanedText,
          captionEvents: record.captionEvents,
        },
      });
    }

    function flushAllPendingCaptions() {
      for (const [id, item] of pendingCaptionFlushes.entries()) {
        window.clearTimeout(item.timer);
        flushCaptionRecord(item.record);
        pendingCaptionFlushes.delete(id);
      }
    }

    function scanMeetCaptions(elapsedMs = deps.getElapsedMs()) {
      if (
        !deps.isCapturing() ||
        deps.isPaused() ||
        !deps.getActiveLectureId() ||
        pendingSlideHold
      )
        return;
      const containers = findCaptionContainers();
      if (containers.length === 0) return;

      for (const container of containers) {
        const entries = captureCaptionEntries(container);
        if (entries.length === 0) continue;

        hasDetectedCaptions = true;

        for (const { node, speaker, avatarUrl, text: fullText } of entries) {
          let record = captionNodeState.get(node);

          if (!record) {
            const initialSlice = collapseStutterLoops(
              cleanCaptionSlice(fullText),
            );
            if (!initialSlice) continue;
            captionSeq++;
            record = {
              segmentId: `cap-${Date.now()}-${captionSeq}`,
              slideId: deps.getActiveSlideId(),
              speaker,
              avatarUrl: avatarUrl || null,
              slideStartWordIndex: 0,
              committedPrefix: "",
              lastFullText: fullText,
              text: "",
              lastSentText: "",
              time: deps.formatElapsed(elapsedMs),
              captionEvents: [],
              segmentStartedAt: Date.now(),
            };
            recordCaptionUpdate(record, initialSlice, elapsedMs);
            captionNodeState.set(node, record);
          } else if (record.slideId !== deps.getActiveSlideId()) {
            // Slide changed while this speaker's DOM node stayed mounted:
            // flush previous slide's pending segment and lock startIdx at the end of previous slide's words
            if (record.segmentId) {
              const stale = pendingCaptionFlushes.get(record.segmentId);
              if (stale) {
                window.clearTimeout(stale.timer);
                flushCaptionRecord(stale.record);
                pendingCaptionFlushes.delete(record.segmentId);
              }
            }

            const prevWords = (record.lastFullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            const nextWords = (fullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            const frontTrim = computeFrontTrim(prevWords, nextWords);

            let startIdx = 0;
            if (frontTrim >= 0) {
              const expectedIdx = Math.max(0, prevWords.length - frontTrim);
              startIdx = Math.min(nextWords.length, expectedIdx);
              // Fine-tune within a tight +-6 word window around expectedIdx (never jumps back into old slides)
              for (
                let trim = 0;
                trim <= Math.min(2, prevWords.length - 1);
                trim++
              ) {
                const pLen = prevWords.length - trim;
                let matched = false;
                for (const aLen of [3, 2]) {
                  if (pLen < aLen || nextWords.length < aLen) continue;
                  const lo = Math.max(0, expectedIdx - 6);
                  const hi = Math.min(nextWords.length - aLen, expectedIdx + 6);
                  for (let pos = hi; pos >= lo; pos--) {
                    let ok = true;
                    for (let i = 0; i < aLen; i++) {
                      if (
                        !wordsMatch(
                          prevWords[pLen - aLen + i],
                          nextWords[pos + i],
                        )
                      ) {
                        ok = false;
                        break;
                      }
                    }
                    if (ok) {
                      startIdx = pos + aLen;
                      matched = true;
                      break;
                    }
                  }
                  if (matched) break;
                }
                if (matched) break;
              }
            }

            record.slideId = deps.getActiveSlideId();
            record.slideStartWordIndex = startIdx;
            record.committedPrefix = "";
            record.lastFullText = fullText;
            record.speaker = speaker;
            record.avatarUrl = avatarUrl || record.avatarUrl || null;
            record.segmentId = null;
            record.text = "";
            record.lastSentText = "";
            record.captionEvents = [];

            const deltaSlice = collapseStutterLoops(
              cleanCaptionSlice(nextWords.slice(startIdx).join(" ")),
            );
            if (!deltaSlice) continue;

            captionSeq++;
            record.segmentId = `cap-${Date.now()}-${captionSeq}`;
            recordCaptionUpdate(record, deltaSlice, elapsedMs);
            record.time = deps.formatElapsed(elapsedMs);
            record.segmentStartedAt = Date.now();
          } else {
            if (record.lastFullText === fullText && record.speaker === speaker)
              continue;

            const prevWords = (record.lastFullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            const nextWords = (fullText || "")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            const frontTrim = computeFrontTrim(prevWords, nextWords);

            if (frontTrim === 0) {
              // Front of the DOM node did not move; clamp start index if ASR consolidated tail tokens right at slide start
              if (nextWords.length < record.slideStartWordIndex) {
                record.slideStartWordIndex = nextWords.length;
              }
            } else if (frontTrim > 0) {
              if (record.slideStartWordIndex >= frontTrim) {
                record.slideStartWordIndex -= frontTrim;
              } else {
                // Preserve the exact words of the current slide that just scrolled off the top
                const scrolledOff = cleanCaptionSlice(
                  prevWords
                    .slice(record.slideStartWordIndex, frontTrim)
                    .join(" "),
                );
                if (scrolledOff) {
                  record.committedPrefix = record.committedPrefix
                    ? `${record.committedPrefix} ${scrolledOff}`.trim()
                    : scrolledOff;
                }
                record.slideStartWordIndex = 0;
              }
            } else {
              if (record.text) {
                record.committedPrefix = record.text;
              }
              record.slideStartWordIndex = 0;
            }

            record.lastFullText = fullText;
            record.speaker = speaker;
            record.avatarUrl = avatarUrl || record.avatarUrl || null;

            const visibleSlice = cleanCaptionSlice(
              nextWords.slice(record.slideStartWordIndex).join(" "),
            );
            const combined = record.committedPrefix
              ? visibleSlice
                ? `${record.committedPrefix} ${visibleSlice}`.trim()
                : record.committedPrefix
              : visibleSlice;
            const nextSlice = collapseStutterLoops(combined);

            if (!nextSlice) continue;
            if (nextSlice === record.text) continue;

            if (!record.segmentId) {
              captionSeq++;
              record.segmentId = `cap-${Date.now()}-${captionSeq}`;
              record.time = deps.formatElapsed(elapsedMs);
              record.segmentStartedAt = Date.now();
            }
            recordCaptionUpdate(record, nextSlice, elapsedMs);

            // Rotate long continuous speech into ~1-minute timestamped segments for readability
            const segAgeMs = Date.now() - (record.segmentStartedAt || 0);
            if (segAgeMs >= CAPTION_SEGMENT_ROTATE_MS && nextSlice.split(/\s+/).length >= 12) {
              const stalePending = pendingCaptionFlushes.get(record.segmentId);
              if (stalePending) window.clearTimeout(stalePending.timer);
              pendingCaptionFlushes.delete(record.segmentId);
              flushCaptionRecord(record);
              record.slideStartWordIndex = nextWords.length;
              record.committedPrefix = "";
              record.segmentId = null;
              record.text = "";
              record.lastSentText = "";
              record.captionEvents = [];
              record.segmentStartedAt = Date.now();
              continue;
            }
          }

          // Keep the first flush deadline while captions continue updating.
          const existingPending = pendingCaptionFlushes.get(record.segmentId);
          if (record.text.length - record.lastSentText.length >= 45) {
            if (existingPending) window.clearTimeout(existingPending.timer);
            pendingCaptionFlushes.delete(record.segmentId);
            flushCaptionRecord(record);
          } else if (!existingPending) {
            const timer = window.setTimeout(() => {
              pendingCaptionFlushes.delete(record.segmentId);
              flushCaptionRecord(record);
            }, CAPTION_FLUSH_MS);
            pendingCaptionFlushes.set(record.segmentId, { timer, record });
          }
        }
      }
    }

    function attachPipCaptionObserver(pipWin) {
      if (pipCaptionObserver) {
        pipCaptionObserver.disconnect();
        pipCaptionObserver = null;
      }
      try {
        const pipDoc = pipWin && !pipWin.closed ? pipWin.document : null;
        if (!pipDoc || !pipDoc.body) return;
        maskMeetCaptions(pipDoc);
        pipCaptionObserver = new MutationObserver(() => {
          if (deps.isCapturing()) {
            maskMeetCaptions(pipDoc);
            if (!deps.isPaused()) scheduleCaptionScan();
          }
        });
        pipCaptionObserver.observe(pipDoc.body, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        pipWin.addEventListener(
          "pagehide",
          () => {
            restoreCaptionVisibility(pipDoc);
            if (pipCaptionObserver) {
              pipCaptionObserver.disconnect();
              pipCaptionObserver = null;
            }
          },
          { once: true },
        );
        scanMeetCaptions();
      } catch {
        // Ignore if PiP document cannot be observed
      }
    }

    function scheduleCaptionScan() {
      if (captionScanThrottleTimer !== null) return;
      captionScanThrottleTimer = window.setTimeout(() => {
        captionScanThrottleTimer = null;
        if (deps.isCapturing() && !deps.isPaused()) {
          scanMeetCaptions();
        }
      }, CAPTION_MUTATION_THROTTLE_MS);
    }

    function startCaptionScraper() {
      stopCaptionScraper();
      hasDetectedCaptions = false;
      hasAutoSelectedLanguage = false;
      captionsHidden = true;

      maskMeetCaptions(document);
      ensureMeetCaptionsEnabled();
      if (isMeetPage()) {
        captionToastTimeout = window.setTimeout(() => {
          captionToastTimeout = null;
          if (deps.isCapturing() && captionsHidden) {
            deps.showToast(
              "Meet captions are hidden from view. Click the crossed-out captions icon in the JotDown toolbar to show them.",
            );
          }
        }, 450);
      }

      captionObserver = new MutationObserver(() => {
        if (deps.isCapturing()) {
          maskMeetCaptions(document);
          if (!deps.isPaused()) scheduleCaptionScan();
        }
      });

      if (document.body) {
        captionObserver.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }

      if (window.documentPictureInPicture) {
        if (window.documentPictureInPicture.window) {
          attachPipCaptionObserver(window.documentPictureInPicture.window);
        }
        pipEnterHandler = (event) => {
          const pipWin =
            event?.window || window.documentPictureInPicture?.window;
          if (pipWin && deps.isCapturing()) {
            attachPipCaptionObserver(pipWin);
          }
        };
        try {
          window.documentPictureInPicture.addEventListener(
            "enter",
            pipEnterHandler,
          );
        } catch {
          // Older browsers without enter event still covered by captionScanInterval
        }
      }

      // Periodic fallback check in case captions region or PiP mounts lazily
      captionScanInterval = window.setInterval(scanMeetCaptions, 1500);

      if (isMeetPage()) {
        captionHintTimeout = window.setTimeout(() => {
          if (
            deps.isCapturing() &&
            !deps.isPaused() &&
            !hasDetectedCaptions &&
            readMeetCaptionSetting() !== true
          ) {
            deps.showToast(
              "Meet captions did not start. Turn them on in Google Meet.",
            );
          }
        }, CAPTION_MISSING_HINT_MS);
      }
    }

    function maskMeetCaptions(doc) {
      if (!isMeetPage() || !captionsHidden) return;
      for (const [region, properties] of captionStyles) {
        if (!region.isConnected) restoreCaptionRegion(region, properties);
      }
      for (const region of doc.querySelectorAll(
        MEET_CAPTION_REGIONS + ", " + MEET_CAPTION_CONTAINERS,
      )) {
        if (
          !region.style ||
          captionStyles.has(region) ||
          region.closest(MEET_CAPTION_UI)
        )
          continue;
        if (
          region.querySelector(
            'button[jsname="RrG0hf"], button[aria-label="Turn on captions"]',
          )
        )
          continue;
        const properties = ["opacity", "pointer-events"].map((name) => [
          name,
          region.style.getPropertyValue(name),
          region.style.getPropertyPriority(name),
        ]);
        captionStyles.set(region, properties);
        region.style.setProperty("opacity", "0", "important");
        region.style.setProperty("pointer-events", "none", "important");
      }
    }

    function restoreCaptionRegion(region, properties) {
      for (const [name, value, priority] of properties) {
        region.style.setProperty(name, value, priority);
      }
      captionStyles.delete(region);
    }

    function restoreCaptionVisibility(doc) {
      for (const [region, properties] of captionStyles) {
        if (!doc || region.ownerDocument === doc)
          restoreCaptionRegion(region, properties);
      }
    }

    function setCaptionsHidden(nextHidden) {
      captionsHidden = Boolean(nextHidden);
      if (captionsHidden) {
        for (const doc of getActiveDocuments()) {
          maskMeetCaptions(doc);
        }
      } else {
        restoreCaptionVisibility();
      }
      return captionsHidden;
    }

    function stopCaptionScraper() {
      flushAllPendingCaptions();
      clearCaptionRetryTimers();
      clearCaptionLanguageTimers();
      if (captionToastTimeout !== null) {
        window.clearTimeout(captionToastTimeout);
        captionToastTimeout = null;
      }
      if (captionScanThrottleTimer !== null) {
        window.clearTimeout(captionScanThrottleTimer);
        captionScanThrottleTimer = null;
      }
      if (captionObserver) {
        captionObserver.disconnect();
        captionObserver = null;
      }
      if (pipCaptionObserver) {
        pipCaptionObserver.disconnect();
        pipCaptionObserver = null;
      }
      if (pipEnterHandler && window.documentPictureInPicture) {
        try {
          window.documentPictureInPicture.removeEventListener(
            "enter",
            pipEnterHandler,
          );
        } catch {
        }
        pipEnterHandler = null;
      }
      if (captionScanInterval !== null) {
        window.clearInterval(captionScanInterval);
        captionScanInterval = null;
      }
      if (captionHintTimeout !== null) {
        window.clearTimeout(captionHintTimeout);
        captionHintTimeout = null;
      }
      restoreCaptionVisibility();
    }

    function setSlideTransitionHold(hold) {
      const next = Boolean(hold);
      if (pendingSlideHold === next) return;
      if (next) {
        flushAllPendingCaptions();
      }
      pendingSlideHold = next;
      if (!next) {
        scanMeetCaptions();
      }
    }

    return {
      beginCaptionSession,
      readMeetCaptionSetting,
      restoreMeetCaptionSetting,
      ensureMeetCaptionsEnabled,
      ensureFilipinoCaptionLanguage,
      setCaptionsHidden,
      areCaptionsHidden: () => captionsHidden,
      markResumeBoundary,
      resetCaptionTracking,
      advanceCaptionSlideBoundary,
      flushAllPendingCaptions,
      setSlideTransitionHold,
      scanMeetCaptions,
      startCaptionScraper,
      stopCaptionScraper,
      hasDetectedCaptions: () => hasDetectedCaptions,
    };
  };
})();
