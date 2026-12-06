(function () {
  if (window.__JOTDOWN_CAPTION_DOM__) return;

  const MEET_CAPTION_REGIONS = '[role="region"][aria-label*="caption" i], [role="region"][aria-label*="subtitle" i]';
  const MEET_CAPTION_CONTAINERS = '[jsname="dsyhDe"], .a4cQT, .iOzk7, [jsname="YSxPC"]';
  const MEET_CAPTION_TURNS = ".nMcdL, .TBMuR, [data-speaker-id]";
  const MEET_CAPTION_TEXT = '[jsname="tgaKEf"], .bh44bd, .ygicle, .VbkSUe';
  const MEET_CAPTION_SPEAKER = ".NWpY1d, .zs7s8d, .KcIKyf, [data-self-name], [data-name]";
  const MEET_CAPTION_UI = [
    '#jotdown-overlay-root, .gPfPb, button, select, option, input, textarea',
    '[role="button"], [role="combobox"], [role="listbox"], [role="option"], [role="toolbar"]',
    '[role="menu"], [role="menubar"], [role^="menuitem"], [role="dialog"], [role="alertdialog"]',
    '[role="region"]:is([aria-label*="caption settings" i], [aria-label*="caption language" i])',
    '.google-symbols, .google-material-icons, .material-icons, svg',
  ].join(", ");
  function isMeetPage() {
    return window.location.hostname.includes("meet.google.com");
  }

  function getPipDocument() {
    try {
      const pipWin = window.documentPictureInPicture && window.documentPictureInPicture.window;
      if (pipWin && !pipWin.closed && pipWin.document && pipWin.document.body) {
        return pipWin.document;
      }
    } catch {
      // Ignore if PiP window is closing or inaccessible
    }
    return null;
  }

  function getActiveDocuments() {
    const docs = [];
    const seen = new Set();
    const collect = (doc) => {
      if (!doc || seen.has(doc)) return;
      seen.add(doc);
      docs.push(doc);
      try {
        doc.querySelectorAll("iframe").forEach((frame) => {
          try {
            if (frame.contentDocument && frame.contentDocument.body) {
              collect(frame.contentDocument);
            }
          } catch {
            // Cross-origin iframe
          }
        });
      } catch {
      }
    };
    collect(document);
    const pipDoc = getPipDocument();
    if (pipDoc) collect(pipDoc);
    return docs;
  }

  function captionElements(container, selector) {
    const elements = Array.from(container.querySelectorAll(selector));
    if (container.matches(selector)) elements.unshift(container);
    return elements.filter((element) => !element.closest(MEET_CAPTION_UI));
  }

  function findCaptionContainers() {
    const found = new Set();
    const docs = getActiveDocuments();

    const selector = isMeetPage()
      ? MEET_CAPTION_REGIONS + ", " + MEET_CAPTION_CONTAINERS
      : MEET_CAPTION_REGIONS;
    for (const doc of docs) {
      const containers = captionElements(doc.documentElement, selector);
      if (containers.length) {
        containers.forEach((container) => found.add(container));
        continue;
      }

      // Meet also uses polite live regions for UI announcements. Require caption markup.
      for (const region of captionElements(doc.documentElement, '[aria-live="polite"]')) {
        if (captionElements(region, ".nMcdL, .TBMuR, " + MEET_CAPTION_TEXT).length) {
          found.add(region);
        }
      }
    }

    // Filter out nested containers so we never process both parent and child
    const list = Array.from(found);
    return list.filter((el) => !list.some((other) => other !== el && other.contains(el)));
  }

  const speakerAvatarCache = new Map();
  const AVATAR_MISS_TTL_MS = 30000;

  function cacheSpeakerAvatar(speaker, url) {
    if (!speaker || speaker === "Speaker") return;
    speakerAvatarCache.set(speaker.toLowerCase().trim(), { url, ts: Date.now() });
  }

  function resolveSpeakerAvatar(speaker, wrapper) {
    if (wrapper) {
      const img = wrapper.querySelector("img");
      if (img && img.src && !img.src.startsWith("data:")) {
        cacheSpeakerAvatar(speaker, img.src);
        return img.src;
      }
    }

    if (!speaker || speaker === "Speaker") return null;
    const key = speaker.toLowerCase().trim();
    const cached = speakerAvatarCache.get(key);
    if (cached) {
      if (cached.url) return cached.url;
      if (Date.now() - cached.ts < AVATAR_MISS_TTL_MS) return null;
    }

    try {
      const docs = getActiveDocuments();
      const safe = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(speaker) : speaker.replace(/"/g, '\\"');
      for (const doc of docs) {
        const match = doc.querySelector(
          `img[alt*="${safe}" i], [aria-label*="${safe}" i] img, [data-self-name*="${safe}" i] img`
        );
        if (match && match.src && !match.src.startsWith("data:")) {
          cacheSpeakerAvatar(speaker, match.src);
          return match.src;
        }

        if (key === "you") {
          const selfImg = doc.querySelector(
            '[data-self-name] img, [aria-label*="(You)" i] img, button[aria-label*="Google Account" i] img, img[alt*="Google Account" i]'
          );
          if (selfImg && selfImg.src && !selfImg.src.startsWith("data:")) {
            cacheSpeakerAvatar(speaker, selfImg.src);
            return selfImg.src;
          }
        }
      }
    } catch {
    }
    cacheSpeakerAvatar(speaker, null);
    return null;
  }

  function isElementVisiblyRendered(el, doc) {
    if (!el || !el.isConnected) return false;
    const style = doc.defaultView?.getComputedStyle?.(el);
    if (
      style &&
      (style.display === "none" ||
        style.visibility === "hidden" ||
        parseFloat(style.opacity || "1") < 0.05 ||
        style.pointerEvents === "none")
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isMeetCaptionsRegionVisible(docs) {
    for (const doc of docs) {
      const regions = doc.querySelectorAll(MEET_CAPTION_REGIONS + ", .a4cQT");
      for (const el of regions) {
        if (el.closest(MEET_CAPTION_UI)) continue;
        // Our visual masking keeps caption layout and DOM text available.
        const style = doc.defaultView?.getComputedStyle(el);
        if (style?.display === "none" || style?.visibility === "hidden") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 40 || rect.height <= 16) continue;
        // Never mistake the 2026 Meet "Turn on captions | Translate speech" sub-bar for active captions!
        const rawText = (el.innerText || el.textContent || "").toLowerCase();
        if (rawText.includes("turn on captions") || rawText.includes("translate speech")) {
          continue;
        }
        if (
          el.querySelector(".nMcdL, .TBMuR, .iOzk7, .ygicle, [data-speaker-id]") ||
          rawText.trim().length > 0 ||
          el.matches('[role="region"][aria-label*="caption" i], [role="region"][aria-label*="subtitle" i]')
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function getAccessibleButtonLabel(btn, doc) {
    const parts = [
      btn.getAttribute("aria-label") || "",
      btn.getAttribute("data-tooltip") || "",
      btn.getAttribute("title") || "",
    ];
    const labelledBy = btn.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = id ? doc.getElementById(id) : null;
        if (ref?.textContent) parts.push(ref.textContent);
      }
    }
    return parts.join(" ").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function getCaptionIconToken(btn) {
    const text = (btn.textContent || "").toLowerCase();
    if (
      /\bclosed_caption_off\b/.test(text) ||
      /\bclosed_caption_disabled\b/.test(text) ||
      /\bsubtitles_off\b/.test(text)
    ) {
      return "off";
    }
    if (
      /\bclosed_caption\b/.test(text) ||
      /\bclosed_caption_add\b/.test(text) ||
      /\bsubtitles\b/.test(text) ||
      /\bspeech_to_text\b/.test(text) ||
      /\btranslate_cc\b/.test(text) ||
      /\bg_translate\b/.test(text) ||
      /\btranslate\b/.test(text)
    ) {
      return "cc";
    }
    return "";
  }

  function isExcludedCaptionControl(label) {
    return (
      label.includes("setting") ||
      label.includes("language") ||
      label.includes("font") ||
      label.includes("size") ||
      label.includes("color") ||
      label.includes("option") ||
      label.includes("menu") ||
      label.includes("format") ||
      label.includes("background") ||
      label.includes("customize")
    );
  }

  function getVisibleElementText(el) {
    let raw = "";
    try {
      const clone = el.cloneNode(true);
      clone
        .querySelectorAll(
          '[aria-hidden="true"], svg, .google-material-icons, .material-icons, [class*="material-symbols"]'
        )
        .forEach((n) => n.remove());
      raw = clone.textContent || "";
    } catch {
      raw = (typeof el.innerText === "string" && el.innerText) || el.textContent || "";
    }
    if (!raw.trim()) {
      raw = (typeof el.innerText === "string" && el.innerText) || el.textContent || "";
    }
    return raw
      .replace(/\b[a-z]+_[a-z_]+\b/gi, " ")
      .replace(/\b(?:subtitles|translate|captions?)\b(?=\s+turn\s+(?:on|off))/gi, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function getButtonCombinedText(btn, doc) {
    const label = getAccessibleButtonLabel(btn, doc);
    const text = getVisibleElementText(btn);
    return `${label} ${text}`.replace(/\s+/g, " ").trim();
  }

  function isExplicitTurnOnCaptionsButton(btn, doc) {
    if (btn.closest("#jotdown-overlay-root")) return false;
    const text = getVisibleElementText(btn);
    const label = getAccessibleButtonLabel(btn, doc);
    if (text.includes("translate speech") || label.includes("translate speech")) return false;
    if (isExcludedCaptionControl(label)) return false;

    const exactTexts = [
      "turn on captions",
      "turn on live captions",
      "show captions",
      "enable captions",
      "i-on ang mga caption",
    ];
    if (text.length <= 64 && exactTexts.some((t) => text === t || text.includes(t))) {
      return true;
    }
    if (exactTexts.some((t) => label.includes(t)) && !label.includes("setting")) {
      return true;
    }
    return false;
  }

  function isExplicitTurnOffCaptionsButton(btn, doc) {
    if (btn.closest("#jotdown-overlay-root")) return false;
    const text = getVisibleElementText(btn);
    const label = getAccessibleButtonLabel(btn, doc);
    if (text.includes("translate speech") || label.includes("translate speech")) return false;
    if (isExcludedCaptionControl(label)) return false;

    const exactTexts = [
      "turn off captions",
      "turn off live captions",
      "hide captions",
      "disable captions",
      "i-off ang mga caption",
    ];
    if (text.length <= 64 && exactTexts.some((t) => text === t || text.includes(t))) {
      return true;
    }
    if (exactTexts.some((t) => label.includes(t)) && !label.includes("setting")) {
      return true;
    }
    return false;
  }

  function isMeetCaptionToggleButton(btn, doc) {
    if (btn.closest("#jotdown-overlay-root")) return false;
    const label = getAccessibleButtonLabel(btn, doc);
    const combined = getButtonCombinedText(btn, doc);
    if (isExcludedCaptionControl(label) || combined.includes("translate speech")) return false;

    const iconTok = getCaptionIconToken(btn);
    if (btn.getAttribute("jsname") === "r8qRAd") return true;
    if (label.includes("caption") || label.includes("subtitle")) return true;

    const rect = btn.getBoundingClientRect();
    const inBottomBar = rect.top > (doc.defaultView?.innerHeight || window.innerHeight) * 0.65;
    if (inBottomBar && (iconTok === "off" || iconTok === "cc" || label.includes("translat"))) {
      return true;
    }
    return false;
  }

  function getMeetCaptionControls() {
    const docs = getActiveDocuments();
    let availableMenu = null;
    const selector = 'button, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="switch"], [jsaction][tabindex="0"]';
    for (const doc of docs) {
      const states = new Set();
      let action = null;
      let menu = null;
      for (const button of doc.querySelectorAll(selector)) {
        if (typeof button.click !== "function" || button.matches(':disabled, [aria-disabled="true"]') ||
            !isElementVisiblyRendered(button, doc)) continue;
        const turnOn = isExplicitTurnOnCaptionsButton(button, doc);
        const turnOff = isExplicitTurnOffCaptionsButton(button, doc);
        if (turnOn && turnOff) continue;
        const isToggle = isMeetCaptionToggleButton(button, doc);
        if (!turnOn && !turnOff && !isToggle) continue;

        const pressed = button.getAttribute("aria-pressed") ?? button.getAttribute("aria-checked");
        const opensMenu = isToggle && (
          button.hasAttribute("aria-expanded") ||
          ["true", "menu", "dialog"].includes(button.getAttribute("aria-haspopup"))
        );
        if (opensMenu && !menu) menu = button;
        const enabled = !opensMenu && (turnOn || turnOff) ? turnOff :
          pressed === "true" ? true : pressed === "false" ? false : null;
        if (enabled === null) continue;
        states.add(enabled);
        if (!opensMenu && (!action || turnOn || turnOff)) action = button;
      }
      if (states.size === 1) return { enabled: states.has(true), action, menu };
      if (states.size > 1) return { enabled: null, action: null, menu };
      availableMenu ??= menu;
    }
    return { enabled: isMeetCaptionsRegionVisible(docs) ? true : null, action: null, menu: availableMenu };
  }

  function dispatchRealButtonClick(btn, options = {}) {
    const rect = btn.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const win = btn.ownerDocument?.defaultView || window;
    const base = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: win,
      clientX: cx,
      clientY: cy,
      button: 0,
      buttons: 1,
    };

    if (options.mode === "key") {
      try {
        btn.focus?.();
        btn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        btn.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      } catch {}
      return;
    }

    let target = btn;
    if (options.mode === "hit") {
      try {
        const hit = btn.ownerDocument?.elementFromPoint?.(cx, cy);
        if (hit && !hit.closest("#jotdown-overlay-root") && (btn.contains(hit) || hit.contains(btn))) {
          target = hit;
        }
      } catch {}
    }

    try {
      target.dispatchEvent(new PointerEvent("pointerover", base));
      target.dispatchEvent(new MouseEvent("mouseover", base));
      target.dispatchEvent(new PointerEvent("pointerdown", base));
      target.dispatchEvent(new MouseEvent("mousedown", base));
      target.dispatchEvent(new PointerEvent("pointerup", { ...base, buttons: 0 }));
      target.dispatchEvent(new MouseEvent("mouseup", { ...base, buttons: 0 }));
    } catch {
    }
    target.click?.();
  }

  function outermostCaptionElements(elements) {
    return elements.filter((element) =>
      !elements.some((other) => other !== element && other.contains(element))
    );
  }

  function readCaptionText(root) {
    // Keep spoken text intact and skip control and speaker-label subtrees by structure.
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (node.nodeType === Node.TEXT_NODE || node.nodeName === "BR") return NodeFilter.FILTER_ACCEPT;
      return node.matches(MEET_CAPTION_UI + ", " + MEET_CAPTION_SPEAKER)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_SKIP;
    });
    let text = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      text += node.nodeName === "BR" ? " " : node.nodeValue;
    }
    return text;
  }

  const IGNORED_CAPTION_TEXT_RE =
    /^(?:filipino(?:\s*\([^)]+\))?|tagalog|english(?:\s*\([^)]+\))?|jump to bottom|turn (?:on|off) captions|caption settings|arrow_downward)$/i;

  function extractCaptionEntries(container) {
    const entries = [];
    const turns = captionElements(container, MEET_CAPTION_TURNS).filter((turn) =>
      turn.matches(".nMcdL, .TBMuR") || captionElements(turn, MEET_CAPTION_TEXT + ", " + MEET_CAPTION_SPEAKER).length
    );
    const blocks = outermostCaptionElements(turns.length ? turns : captionElements(container, MEET_CAPTION_TEXT));

    for (const block of blocks) {
      const bodies = outermostCaptionElements(captionElements(block, MEET_CAPTION_TEXT));
      const text = (bodies.length ? bodies : [block]).map(readCaptionText).join(" ").replace(/\s+/g, " ").trim();
      if (!text || IGNORED_CAPTION_TEXT_RE.test(text)) continue;

      const wrapper = turns.length ? block : block.parentElement || block;
      const img = captionElements(wrapper, "img")[0];
      const alt = (img?.getAttribute("alt") || "").trim();
      const name = (captionElements(wrapper, MEET_CAPTION_SPEAKER)[0]?.textContent || "").trim();
      let speaker = alt && !/^(profile photo|avatar)$/i.test(alt) ? alt : "Speaker";
      if (name && name.length <= 50) speaker = name;
      let avatarUrl = img?.src && !img.src.startsWith("data:") ? img.src : null;
      if (avatarUrl) cacheSpeakerAvatar(speaker, avatarUrl);
      else avatarUrl = resolveSpeakerAvatar(speaker, wrapper);
      entries.push({ node: block, speaker, avatarUrl, text });
    }

    return entries;
  }

  function normalizeWord(w) {
    return (w || "").toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  }

  function wordsMatch(a, b) {
    const na = normalizeWord(a);
    const nb = normalizeWord(b);
    return Boolean(na && nb && na === nb);
  }

  function cleanCaptionSlice(raw) {
    return (raw || "").replace(/^[\s.,;:!?–—-]+/, "").trim();
  }

  function collapseStutterLoops(text) {
    const words = (text || "").trim().split(/\s+/).filter(Boolean);
    if (words.length <= 2) return (text || "").trim();

    const out = [];
    let runLen = 0;
    for (const w of words) {
      const nw = normalizeWord(w);
      if (out.length > 0 && nw && nw === normalizeWord(out[out.length - 1])) {
        runLen++;
        if (runLen >= 1 && nw.length >= 3) continue;
        if (runLen >= 2) continue;
      } else {
        runLen = 0;
      }
      out.push(w);
    }

    let current = out;
    for (const n of [2, 3, 4]) {
      if (current.length < n * 3) continue;
      const cleaned = [];
      let i = 0;
      while (i < current.length) {
        if (i + n * 3 <= current.length) {
          let repeat = true;
          for (let j = 0; j < n; j++) {
            const w0 = normalizeWord(current[i + j]);
            const w1 = normalizeWord(current[i + n + j]);
            const w2 = normalizeWord(current[i + 2 * n + j]);
            if (!w0 || w0 !== w1 || w0 !== w2) {
              repeat = false;
              break;
            }
          }
          if (repeat) {
            for (let j = 0; j < n; j++) cleaned.push(current[i + j]);
            const pattern = current.slice(i, i + n).map(normalizeWord);
            i += n;
            while (i + n <= current.length) {
              let matchNext = true;
              for (let j = 0; j < n; j++) {
                if (normalizeWord(current[i + j]) !== pattern[j]) {
                  matchNext = false;
                  break;
                }
              }
              if (matchNext) i += n;
              else break;
            }
            continue;
          }
        }
        cleaned.push(current[i]);
        i++;
      }
      current = cleaned;
    }

    return current.join(" ");
  }

  function computeFrontTrim(prevWords, nextWords) {
    if (prevWords.length === 0 || nextWords.length === 0) return 0;

    const checkLen = Math.min(3, prevWords.length, nextWords.length);
    let sameStart = true;
    for (let i = 0; i < checkLen; i++) {
      if (!wordsMatch(prevWords[i], nextWords[i])) {
        sameStart = false;
        break;
      }
    }
    if (sameStart) return 0;

    for (const anchorLen of [4, 3, 2]) {
      if (nextWords.length < anchorLen || prevWords.length < anchorLen) continue;
      for (let k = 1; k <= prevWords.length - anchorLen; k++) {
        let ok = true;
        for (let i = 0; i < anchorLen; i++) {
          if (!wordsMatch(prevWords[k + i], nextWords[i])) {
            ok = false;
            break;
          }
        }
        if (ok) return k;
      }
    }

    if (prevWords.length <= 5) return 0;
    if (nextWords.length < prevWords.length * 0.5) return -1;
    return 0;
  }

  function getMeetRoomCode() {
    try {
      const seg = (window.location.pathname || "").replace(/^\/+/, "").split("/")[0] || "";
      return seg.toLowerCase();
    } catch {
      return "";
    }
  }

  function isMeetRoomUrl() {
    if (!isMeetPage()) return false;
    const code = getMeetRoomCode();
    return /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(code) || /^jot-test/i.test(code);
  }

  function isInActiveMeetCall() {
    if (!isMeetRoomUrl()) return false;
    try {
      const fastSelectors = [
        'button[aria-label*="Leave call" i]',
        'button[aria-label*="End call" i]',
        'button[aria-label="Captions and translation"]',
        'button[aria-label*="Present now" i]',
        'button[aria-label*="Share screen" i]',
        'button[aria-label*="Turn on captions" i]',
        'button[aria-label*="Turn off captions" i]',
        'button[jsname="r8qRAd"]',
        'button[jsname="CQylAd"]',
        '[data-call-ended="false"]',
      ];
      for (const sel of fastSelectors) {
        const el = document.querySelector(sel);
        if (el && !el.closest("#jotdown-overlay-root")) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 || rect.height > 0) return true;
        }
      }
      const buttons = document.querySelectorAll('button, [role="button"]');
      for (const btn of buttons) {
        if (btn.closest("#jotdown-overlay-root")) continue;
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const label = getAccessibleButtonLabel(btn, document);
        const rawText = (btn.textContent || "").toLowerCase();
        if (
          label.includes("leave call") ||
          label.includes("end call") ||
          label.includes("present now") ||
          label.includes("share screen") ||
          label.includes("turn on caption") ||
          label.includes("turn off caption") ||
          /\b(?:call_end|translate_cc|closed_caption_off|closed_caption|present_to_all)\b/.test(rawText)
        ) {
          return true;
        }
      }
    } catch {
    }
    return false;
  }

  function isMeetCallEndedScreen() {
    if (!isMeetPage()) return false;
    try {
      const buttons = isInActiveMeetCall() ? [] : document.querySelectorAll('button, [role="button"], a[role="button"]');
      for (const btn of buttons) {
        if (btn.closest("#jotdown-overlay-root")) continue;
        if (!isElementVisiblyRendered(btn, document)) continue;
        const text = getButtonCombinedText(btn, document);
        if (
          text === "rejoin" ||
          text.includes("return to home screen") ||
          text.includes("rejoin meeting") ||
          text.includes("rejoin call")
        ) {
          return true;
        }
      }
      const headings = document.querySelectorAll('h1, h2, [role="heading"], [data-call-ended="true"]');
      for (const h of headings) {
        if (h.closest("#jotdown-overlay-root")) continue;
        if (!isElementVisiblyRendered(h, document)) continue;
        if (h.getAttribute("data-call-ended") === "true") return true;
        const t = (h.textContent || "").replace(/’/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
        if (
          t.includes("you left the meeting") ||
          t.includes("you've left the meeting") ||
          t.includes("you left the call") ||
          t.includes("meeting has ended") ||
          t.includes("call ended") ||
          t.includes("returning to home screen") ||
          t.includes("removed from the meeting")
        ) {
          return true;
        }
      }
    } catch {
    }
    return false;
  }

  function isMeetLeaveButtonElement(el) {
    if (!el || el.closest("#jotdown-overlay-root")) return false;
    const btn = el.closest('button, [role="button"]') || el;
    if (!btn || btn.closest("#jotdown-overlay-root")) return false;
    const label = getAccessibleButtonLabel(btn, document);
    const combined = getButtonCombinedText(btn, document);
    const rawText = (btn.textContent || "").toLowerCase();
    return (
      btn.getAttribute("jsname") === "CQylAd" ||
      label.includes("leave call") ||
      label.includes("end call") ||
      label.includes("hang up") ||
      combined.includes("just leave the call") ||
      combined.includes("end the call for everyone") ||
      /\bcall_end\b/.test(rawText)
    );
  }

  window.__JOTDOWN_CAPTION_DOM__ = {
    MEET_CAPTION_REGIONS,
    MEET_CAPTION_CONTAINERS,
    MEET_CAPTION_UI,
    isMeetPage,
    getPipDocument,
    getActiveDocuments,
    findCaptionContainers,
    cacheSpeakerAvatar,
    resolveSpeakerAvatar,
    isElementVisiblyRendered,
    isMeetCaptionsRegionVisible,
    getAccessibleButtonLabel,
    getCaptionIconToken,
    isExcludedCaptionControl,
    getVisibleElementText,
    getButtonCombinedText,
    isExplicitTurnOnCaptionsButton,
    isExplicitTurnOffCaptionsButton,
    isMeetCaptionToggleButton,
    getMeetCaptionControls,
    dispatchRealButtonClick,
    extractCaptionEntries,
    normalizeWord,
    wordsMatch,
    cleanCaptionSlice,
    collapseStutterLoops,
    computeFrontTrim,
    getMeetRoomCode,
    isMeetRoomUrl,
    isInActiveMeetCall,
    isMeetCallEndedScreen,
    isMeetLeaveButtonElement,
  };
})();
