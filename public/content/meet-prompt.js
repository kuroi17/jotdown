(function () {
  if (window.__JOTDOWN_CREATE_MEET_PROMPT__) return;

  const MEET_PROMPT_NOTICE = "I’m capturing captions and shared slides with JotDown for personal study.";

  function meetPromptIcon(path, size = 18) {
    return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  }

  const MEET_PROMPT_BACK_BUTTON = `<button id="prompt-btn-back" class="meet-prompt-secondary meet-prompt-back" type="button">Back</button>`;

  function meetPromptMascot(step) {
    const idle = step === "onboarding";
    const invitation = step === "invitation";
    const asset = idle ? "01_Idle_Default" : "02_Ready_to_Record";
    const base = chrome.runtime.getURL(`jot/${asset}`);
    return `
      <div class="meet-prompt-mascot" aria-hidden="true">
        <span class="meet-prompt-mascot-art" data-mood="${idle ? "idle" : "ready"}">
          ${invitation ? "" : `<img class="meet-prompt-mascot-shadow" src="${base}.shadow.webp" alt="" />`}
          <span class="meet-prompt-mascot-body">
            <span class="meet-prompt-mascot-halo"></span>
            <img src="${base}.bubble.webp" data-mascot-bubble alt="" />
            ${idle ? `<img src="${base}.eyes.webp" data-mascot-eyes alt="" />` : ""}
          </span>
        </span>
      </div>
    `;
  }

  window.__JOTDOWN_CREATE_MEET_PROMPT__ = function createMeetPromptController(deps) {
    const {
      isMeetPage,
      isMeetRoomUrl,
      getMeetRoomCode,
      isInActiveMeetCall,
      getShadowRoot,
      createHost,
      isCapturing,
      isStartingCapture,
      startCaptureSession,
      sendBgMessage,
      openOverlayConfirmation,
      showToast,
    } = deps;

    let showMeetJoinPrompt = false;
    let meetPromptStep = "invitation";
    let meetPromptConsentChecked = false;
    let meetPromptSubject = "";
    let confirmedMeetTitle;
    let meetPromptReturnFocus = null;
    let disposeMeetPromptMascot = null;
    let disposeSubjectConfirmation = null;
    let meetPromptPollTimer = null;

    function getPromptDismissKey() {
      return `jotdown-meet-prompt-dismissed:${getMeetRoomCode()}`;
    }

    function isMeetPromptDismissed() {
      try {
        return sessionStorage.getItem(getPromptDismissKey()) === "1";
      } catch {
        return false;
      }
    }

    function dismissMeetJoinPrompt(persist = true) {
      showMeetJoinPrompt = false;
      meetPromptStep = "invitation";
      meetPromptConsentChecked = false;
      meetPromptSubject = "";
      confirmedMeetTitle = undefined;
      if (meetPromptPollTimer) {
        window.clearInterval(meetPromptPollTimer);
        meetPromptPollTimer = null;
      }
      if (persist) {
        try {
          sessionStorage.setItem(getPromptDismissKey(), "1");
        } catch {}
        sendBgMessage({ action: "MEET_CALL_STATUS", state: "idle" }).catch(() => {});
      }
      renderMeetJoinPrompt();
    }

    async function animateMeetPromptMascot(card) {
      const mascot = card.querySelector(".meet-prompt-mascot-art");
      const bubble = mascot.querySelector("[data-mascot-bubble]");
      bubble.onerror = () => {
        bubble.onerror = null;
        bubble.src = chrome.runtime.getURL("logo.png");
      };

      try {
        const { animateJot } = await import(chrome.runtime.getURL("assets/jot-motion.js"));
        if (!mascot.isConnected) return;
        const { dispose } = animateJot(mascot.dataset.mood, {
          body: mascot.querySelector(".meet-prompt-mascot-body"),
          shadow: mascot.querySelector(".meet-prompt-mascot-shadow"),
          eyes: mascot.querySelector("[data-mascot-eyes]"),
          halo: mascot.querySelector(".meet-prompt-mascot-halo"),
        });
        disposeMeetPromptMascot = dispose;
      } catch {
        // Keep the still mascot if the animation module is unavailable.
      }
    }

    function setMeetPromptStep(step) {
      meetPromptStep = step;
      meetPromptConsentChecked = false;
      renderMeetJoinPrompt();
    }

    function renderMeetJoinPrompt() {
      const shadowRoot = getShadowRoot();
      disposeSubjectConfirmation?.();
      disposeSubjectConfirmation = null;
      disposeMeetPromptMascot?.();
      disposeMeetPromptMascot = null;
      const slot = shadowRoot?.getElementById("prompt-slot");
      if (!slot) return;

      if (!showMeetJoinPrompt || isCapturing()) {
        const hadFocus = slot.contains(shadowRoot.activeElement);
        slot.replaceChildren();
        if (hadFocus && meetPromptReturnFocus?.isConnected) {
          meetPromptReturnFocus.focus({ preventScroll: true });
        }
        meetPromptReturnFocus = null;
        return;
      }

      let card = shadowRoot.getElementById("jotdown-meet-prompt");
      if (!card) {
        meetPromptReturnFocus = document.activeElement;
        slot.innerHTML = `
          <div id="meet-prompt-backdrop" class="meet-prompt-backdrop">
            <div id="jotdown-meet-prompt" class="meet-prompt-card" role="dialog" aria-modal="true" tabindex="-1"></div>
          </div>
        `;
        const backdrop = shadowRoot.getElementById("meet-prompt-backdrop");
        backdrop.onclick = (event) => {
          if (event.target === backdrop) dismissMeetJoinPrompt(true);
        };
        card = shadowRoot.getElementById("jotdown-meet-prompt");
        card.onkeydown = (event) => {
          if (event.key !== "Tab" || event.target.closest("dialog")) return;
          const controls = card.querySelectorAll('button:not(:disabled):not([hidden]), input:not(:disabled):not([tabindex="-1"])');
          const first = controls[0];
          const last = controls[controls.length - 1];
          const focused = shadowRoot.activeElement;
          if (event.shiftKey && (focused === first || focused === card)) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && focused === last) {
            event.preventDefault();
            first?.focus();
          }
        };
      }

      card.dataset.step = meetPromptStep;
      card.removeAttribute("aria-busy");
      card.removeAttribute("aria-label");
      card.setAttribute("aria-labelledby", "meet-prompt-heading");

      if (meetPromptStep === "invitation") {
        card.innerHTML = `
          <div class="meet-prompt-panel">
            ${meetPromptMascot(meetPromptStep)}
            <h2 id="meet-prompt-heading" class="meet-prompt-title">Capture this lecture with JotDown?</h2>
            <p class="meet-prompt-desc">Stay focused. JotDown takes care of your notes and slides.</p>
            <div class="meet-prompt-actions">
              <button id="prompt-btn-later" class="meet-prompt-secondary" type="button">Not now</button>
              <button id="prompt-btn-setup" class="meet-prompt-primary" type="button">Set Up Capture</button>
            </div>
          </div>
        `;
        card.querySelector("#prompt-btn-later").onclick = () => dismissMeetJoinPrompt(true);
        card.querySelector("#prompt-btn-setup").onclick = () => setMeetPromptStep("onboarding");
      } else if (meetPromptStep === "onboarding") {
        const captions = meetPromptIcon('<path d="M6 7h12M6 11h8M6 15h4"/><path d="M21 15a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2z"/>');
        const videoOff = meetPromptIcon('<path d="m2 2 20 20M9 4h5a2 2 0 0 1 2 2v3l4.5-3 1.5 1v10M16 16v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1"/>');
        const storage = meetPromptIcon('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>');
        card.innerHTML = `
          <div class="meet-prompt-panel">
            ${meetPromptMascot(meetPromptStep)}
            <h2 id="meet-prompt-heading" class="meet-prompt-title">Your lecture, on your device.</h2>
            <div class="meet-prompt-info-cards">
              <section class="meet-prompt-info-card">
                <span class="meet-prompt-info-icon">${captions}</span>
                <div><h3>Captured</h3><p>JotDown takes care of your lecture notes and slides.</p></div>
              </section>
              <section class="meet-prompt-info-card">
                <span class="meet-prompt-info-icon">${videoOff}</span>
                <div><h3>Not Captured</h3><p>No microphone or camera recordings.</p></div>
              </section>
              <section class="meet-prompt-info-card">
                <span class="meet-prompt-info-icon">${storage}</span>
                <div><h3>Processed Locally</h3><p>Your lecture audio is processed privately on your device.</p></div>
              </section>
            </div>
            <div class="meet-prompt-actions">
              ${MEET_PROMPT_BACK_BUTTON}
              <button id="prompt-btn-continue" class="meet-prompt-primary" type="button">Review Permission</button>
            </div>
          </div>
        `;
        card.querySelector("#prompt-btn-back").onclick = () => setMeetPromptStep("invitation");
        card.querySelector("#prompt-btn-continue").onclick = () => setMeetPromptStep("permission");
      } else {
        card.removeAttribute("aria-labelledby");
        card.setAttribute("aria-label", "Capture permission");
        renderMeetPromptPermission(card);
      }

      const closeLabel = meetPromptStep === "invitation" ? "Dismiss" : "Close popup";
      card.insertAdjacentHTML("afterbegin", `
        <button id="prompt-btn-close" class="meet-prompt-close" type="button" title="Dismiss for this meeting" aria-label="${closeLabel}">
          ${meetPromptIcon('<path d="m6 6 12 12M18 6 6 18"/>', 16)}
        </button>
      `);
      card.querySelector("#prompt-btn-close").onclick = () => dismissMeetJoinPrompt(true);

      void animateMeetPromptMascot(card);
      card.scrollTop = 0;
      card.focus({ preventScroll: true });
    }

    function renderMeetPromptPermission(card) {
      const trash = meetPromptIcon('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m5 4v6m4-6v6"/>', 15);
      const copy = meetPromptIcon('<rect width="13" height="14" x="8" y="8" rx="2"/><path d="M16 8V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4"/>');
      card.innerHTML = `
        <div class="meet-prompt-panel">
          ${meetPromptMascot("permission")}
          <div class="meet-prompt-field">
            <div>
              <label class="meet-prompt-label" for="prompt-subject-input">Subject</label>
              <input id="prompt-subject-input" class="meet-prompt-input" type="text" placeholder="Enter lecture title…" readonly />
            </div>
            <div class="meet-prompt-subject-actions">
              <button id="prompt-btn-delete-subject" class="meet-prompt-text-button" type="button" aria-label="Delete lecture title" title="Delete lecture title" hidden>${trash}</button>
              <button class="meet-prompt-secondary" type="button" id="prompt-btn-cancel-subject" hidden>Cancel</button>
              <button class="meet-prompt-primary" type="button" id="prompt-btn-save-subject" hidden>Save</button>
            </div>
          </div>
          <label class="meet-prompt-consent">
            <input id="prompt-consent-check" type="checkbox" />
            <span>The instructor has allowed capture for personal study.</span>
          </label>
          <div class="meet-prompt-notice">
            <strong>Notice to share when required</strong>
            <p>“${MEET_PROMPT_NOTICE}”</p>
            <button id="prompt-btn-copy" type="button" class="meet-prompt-text-button">${copy} Copy notice</button>
          </div>
          <p class="meet-prompt-error" role="alert" hidden></p>
          <div class="meet-prompt-actions">
            ${MEET_PROMPT_BACK_BUTTON}
            <button id="prompt-btn-start-direct" class="meet-prompt-primary" type="button" disabled>Start Capture</button>
          </div>
        </div>
      `;

      const subjectInput = card.querySelector("#prompt-subject-input");
      const subjectActions = card.querySelector(".meet-prompt-subject-actions");
      const deleteButton = card.querySelector("#prompt-btn-delete-subject");
      const saveButton = card.querySelector("#prompt-btn-save-subject");
      const cancelButton = card.querySelector("#prompt-btn-cancel-subject");
      const backButton = card.querySelector("#prompt-btn-back");
      const consentBox = card.querySelector("#prompt-consent-check");
      const copyButton = card.querySelector("#prompt-btn-copy");
      const startButton = card.querySelector("#prompt-btn-start-direct");
      const error = card.querySelector(".meet-prompt-error");

      function renderSubjectField(editing) {
        subjectInput.value = meetPromptSubject;
        subjectInput.readOnly = !editing;
        subjectActions.hidden = !editing && !meetPromptSubject;
        deleteButton.hidden = editing || !meetPromptSubject;
        saveButton.hidden = !editing;
        cancelButton.hidden = !editing;
        startButton.disabled = editing || !meetPromptConsentChecked;
      }
      function setSubjectEditing(editing, focusSubject = true) {
        renderSubjectField(editing);
        if (focusSubject) subjectInput.focus();
        else subjectInput.blur();
      }
      async function showTitleConflict(title, keepTitle, renameTitle) {
        try {
          disposeSubjectConfirmation = await openOverlayConfirmation(error.parentElement, {
            title: "This title is already in use",
            description: `A recording named “${title}” already exists in My Library.`,
            cancelLabel: "Rename",
            confirmLabel: "Save Anyway",
            onClose: (confirmed) => {
              disposeSubjectConfirmation = null;
              if (confirmed) keepTitle();
              else renameTitle();
            },
          });
        } catch {
          error.textContent = "Could not open the title confirmation. Try again.";
          error.hidden = false;
        }
      }
      function editTitle(draft) {
        setSubjectEditing(true);
        subjectInput.value = draft;
        subjectInput.select();
      }
      async function saveSubject(focusSubject) {
        const draft = subjectInput.value.trim();
        const keepTitle = (confirmedTitle) => {
          meetPromptSubject = draft;
          confirmedMeetTitle = confirmedTitle;
          setSubjectEditing(false, focusSubject);
        };
        if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
          keepTitle();
          return;
        }
        const controls = [subjectInput, saveButton, cancelButton];
        for (const control of controls) control.disabled = true;
        error.hidden = true;
        const result = await sendBgMessage({ action: "CHECK_CAPTURE_SUBJECT", subject: draft });
        if (!subjectInput.isConnected) return;
        for (const control of controls) control.disabled = false;
        if (result?.status === "duplicate") {
          void showTitleConflict(result.title, () => keepTitle(result.title), () => editTitle(draft));
        } else if (result?.status === "available") {
          keepTitle();
        } else {
          error.textContent = "Could not save the title. Try again.";
          error.hidden = false;
          subjectInput.focus();
        }
      }
      renderSubjectField(false);
      deleteButton.onclick = async (event) => {
        const focusSubject = event.detail === 0;
        deleteButton.disabled = true;
        try {
          disposeSubjectConfirmation = await openOverlayConfirmation(subjectActions, {
            title: "Delete this lecture title?",
            description: "This will clear the title you entered for this capture.",
            onConfirm: () => {
              meetPromptSubject = "";
              confirmedMeetTitle = undefined;
            },
            onClose: (confirmed) => {
              disposeSubjectConfirmation = null;
              if (confirmed) {
                setSubjectEditing(false, focusSubject);
              } else {
                deleteButton.focus({ preventScroll: true });
              }
            },
          }, true);
        } catch {
          error.textContent = "Could not open the delete confirmation.";
          error.hidden = false;
        } finally {
          deleteButton.disabled = false;
        }
      };
      saveButton.onclick = (event) => void saveSubject(event.detail === 0);
      cancelButton.onclick = () => setSubjectEditing(false);
      subjectInput.onclick = () => {
        if (subjectInput.readOnly) setSubjectEditing(true);
      };
      subjectInput.onkeydown = (event) => {
        if (event.key === "Tab") return;
        event.stopPropagation();
        if (event.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          if (subjectInput.readOnly) setSubjectEditing(true);
          else void saveSubject(false);
        } else if (event.key === "Escape" && !subjectInput.readOnly) {
          event.preventDefault();
          setSubjectEditing(false);
        }
      };

      backButton.onclick = () => setMeetPromptStep("onboarding");
      consentBox.onchange = () => {
        meetPromptConsentChecked = consentBox.checked;
        startButton.disabled = !meetPromptConsentChecked || !subjectInput.readOnly;
      };
      copyButton.onclick = async () => {
        error.hidden = true;
        try {
          await navigator.clipboard.writeText(MEET_PROMPT_NOTICE);
          showToast("Notice copied.", "success");
        } catch {
          error.textContent = "Could not copy the notice. You can select and copy the text.";
          error.hidden = false;
        }
      };
      async function startCapture(confirmedTitle = confirmedMeetTitle) {
        if (meetPromptStep !== "permission" || !meetPromptConsentChecked || !consentBox.checked || !subjectInput.readOnly || isStartingCapture()) return;
        const controls = [
          subjectInput, deleteButton, consentBox, copyButton, backButton, startButton,
          card.querySelector("#prompt-btn-close"),
        ];
        for (const control of controls) control.disabled = true;
        card.setAttribute("aria-busy", "true");
        error.hidden = true;
        const result = await startCaptureSession(meetPromptSubject, confirmedTitle).catch(() => null);
        if (result?.status === "started" || !startButton.isConnected) return;
        card.removeAttribute("aria-busy");
        for (const control of controls) control.disabled = false;
        startButton.disabled = !consentBox.checked;
        if (result?.status === "duplicate") {
          void showTitleConflict(result.title, () => void startCapture(result.title), () => editTitle(meetPromptSubject));
          return;
        }
        error.textContent = "Could not start capture. Please try again.";
        error.hidden = false;
      }
      startButton.onclick = () => void startCapture();
    }

    function startMeetJoinWatcher() {
      if (!isMeetPage() || isCapturing()) return;
      if (meetPromptPollTimer) return;

      const checkAndShowPrompt = () => {
        if (isCapturing()) return;
        if (!isMeetRoomUrl()) return;
        if (!isInActiveMeetCall()) return;

        if (showMeetJoinPrompt || isMeetPromptDismissed()) return;

        const showNow = () => {
          if (isCapturing() || showMeetJoinPrompt || isMeetPromptDismissed()) return;
          createHost();
          showMeetJoinPrompt = true;
          renderMeetJoinPrompt();
          sendBgMessage({ action: "MEET_CALL_STATUS", state: "prompt" }).catch(() => {});
        };

        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.get("isCapturing", (st) => {
            if (!st?.isCapturing) showNow();
          });
        } else {
          showNow();
        }
      };

      // Short delay so Meet toolbar finishes mounting; stays lightweight to catch SPA navigation from meet.google.com/ -> /xxx-yyyy-zzz
      window.setTimeout(checkAndShowPrompt, 1200);
      meetPromptPollTimer = window.setInterval(checkAndShowPrompt, 2500);
    }

    return {
      icon: meetPromptIcon,
      isShowing: () => showMeetJoinPrompt,
      dismissMeetJoinPrompt,
      startMeetJoinWatcher,
    };
  };
})();
