import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Database, ExternalLink, FileText, MessageSquareText, Monitor, Pencil, Play, Square, Trash2, VideoOff, X } from "lucide-react";
import DeleteConfirmation, { ConfirmationDialog } from "../components/DeleteConfirmation";
import JotMascot, { type JotMood } from "../components/JotMascot";
import { useToast } from "../components/useToast";
import type { CaptureStorage, ChromeTab, StorageChanges } from "../extension/chrome";
import meetIcon from "./google-meet.png";

const SUBJECT_PLACEHOLDER = "Enter lecture title…";
const MEET_REQUIRED = "Open an active Google Meet tab to start capture.";
const CAPTURE_START_ERROR = "Could not start capture. Refresh the Meet tab and try again.";
const NOTICE = "I’m capturing captions and shared slides with JotDown for personal study.";

type CaptureWhisperMode = "auto" | "off";

const STATE_KEYS = [
  "isCapturing", "isPaused", "capturingTabId", "capturedMeetRoomCode", "activeLectureId",
  "slideCount", "wordCount", "subject", "audioFallbackActive", "whisperMode", "captureWhisperMode", "lastCompletedLectureId",
] as const satisfies readonly (keyof CaptureStorage)[];

type CaptureState = Partial<Pick<CaptureStorage, typeof STATE_KEYS[number]>>;

type ActiveTab = ChromeTab;
type SubjectConflict = { title: string; source: "edit" | "start" };

function getHostname(url?: string) {
  try {
    return url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
}

export default function Popup() {
  const extension = typeof chrome !== "undefined" && Boolean(chrome.storage?.local && chrome.tabs);
  const [interfaceReady, setInterfaceReady] = useState(!extension);
  const [state, setState] = useState<CaptureState | null>(null);
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [recordingTab, setRecordingTab] = useState<ActiveTab | null>(null);
  const [onboardingComplete, setOnboardingComplete] = useState(false);
  const [permissionOpen, setPermissionOpen] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [setupSubject, setSetupSubject] = useState("");
  const [subjectDeletion, setSubjectDeletion] = useState<{ restoreFocus: boolean } | null>(null);
  const [subjectDraft, setSubjectDraft] = useState<string | null>(null);
  const [subjectSaving, setSubjectSaving] = useState(false);
  const [subjectConflict, setSubjectConflict] = useState<SubjectConflict | null>(null);
  const [confirmedSetupTitle, setConfirmedSetupTitle] = useState<string>();
  const subjectEditTrigger = useRef<HTMLButtonElement>(null);
  const subjectInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [audioError, setAudioError] = useState("");
  const [audioConnecting, setAudioConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [whisperBusy, setWhisperBusy] = useState(false);
  const [setupWhisperMode, setSetupWhisperMode] = useState<CaptureWhisperMode | null>(null);
  const [showWhisperOffConfirmation, setShowWhisperOffConfirmation] = useState(false);
  const setToast = useToast();
  const audioAutoRequestedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!extension) {
      setState({});
      setTab({ url: "https://meet.google.com" });
      return;
    }

    let disposed = false;
    let activeTabId: number | undefined;
    const onTabUpdated = (tabId: number, changes: Pick<ActiveTab, "url" | "title">, updatedTab: ActiveTab) => {
      if (tabId !== activeTabId || (changes.url === undefined && changes.title === undefined)) return;
      setTab(updatedTab);
      if (changes.url !== undefined) setConsentChecked(false);
    };
    const onStorageChange = (changes: StorageChanges, area: string) => {
      if (area !== "local") return;
      const updated = Object.fromEntries(STATE_KEYS.filter((key) => key in changes).map((key) => [key, changes[key]!.newValue]));
      setState((previous) => ({ ...previous, ...updated }));
      if (changes.isCapturing || changes.activeLectureId) {
        setSubjectDraft(null);
        setSubjectConflict(null);
        setSubjectDeletion(null);
        setSetupWhisperMode(null);
      }
      if (changes.isCapturing && !changes.isCapturing.newValue) {
        setPermissionOpen(false);
        setConsentChecked(false);
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    chrome.tabs.onUpdated.addListener(onTabUpdated);
    chrome.storage.local.get(STATE_KEYS).then(async (saved: CaptureState) => {
      if (disposed) return;
      if (saved.isCapturing && typeof saved.capturingTabId === "number") {
        await chrome.tabs.sendMessage(saved.capturingTabId, { action: "CLOSE_LIVE_PREVIEW" }).catch(() => {});
      }
      if (!disposed) setState((updated) => ({ ...saved, ...updated }));
    }).catch(() => {
      if (!disposed) {
        setState((updated) => updated ?? {});
        setError("Could not load JotDown settings. Reopen the popup to try again.");
      }
    }).finally(() => {
      if (!disposed) setInterfaceReady(true);
    });
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([activeTab]: ActiveTab[]) => {
      if (disposed) return;
      activeTabId = activeTab?.id;
      setTab(activeTab ?? {});
      if (typeof activeTab?.id === "number") {
        // Prevent double-popup: if the centered Meet modal was open, hide it cleanly when user opens toolbar Popup
        if (getHostname(activeTab.url) === "meet.google.com") {
          chrome.tabs.sendMessage(activeTab.id, { action: "DISMISS_MEET_PROMPT" }).catch(() => {});
        }
        const { failedCaptureTabId } = await chrome.storage.session.get("failedCaptureTabId").catch((): { failedCaptureTabId?: number } => ({}));
        if (!disposed && failedCaptureTabId === activeTab.id) setError(CAPTURE_START_ERROR);
      }
    }).catch(() => {
      if (!disposed) setTab({});
    });

    return () => {
      disposed = true;
      chrome.storage.onChanged.removeListener(onStorageChange);
      chrome.tabs.onUpdated.removeListener(onTabUpdated);
    };
  }, [extension]);

  const hostname = getHostname(tab?.url);
  const isMeet = hostname === "meet.google.com";
  const tabAddress = isMeet ? tab?.url : hostname;
  const isActive = Boolean(state?.isCapturing);
  const whisperOverride = isActive ? state?.captureWhisperMode : setupWhisperMode;
  const whisperEnabled = (whisperOverride ?? state?.whisperMode) !== "off";
  const recordingTabId = isActive ? state?.capturingTabId : null;
  const recordingUrl = recordingTab?.id === recordingTabId ? recordingTab?.url : undefined;
  const roomCode = state?.capturedMeetRoomCode;
  const recordingAddress = recordingUrl && getHostname(recordingUrl) === "meet.google.com"
    && (!roomCode || new URL(recordingUrl).pathname.split("/")[1]?.toLowerCase() === roomCode)
    ? recordingUrl
    : roomCode ? `https://meet.google.com/${roomCode}` : "meet.google.com";
  const subject = isActive ? state?.subject || "" : setupSubject;
  const subjectLabel = subject || SUBJECT_PLACEHOLDER;
  const SubjectDisplay = subject ? "strong" : "span";
  const showingOnboarding = !isActive && !onboardingComplete;
  const showingPermission = permissionOpen && !isActive;
  const savedLecture = Boolean(tab && !isMeet && !isActive && state?.lastCompletedLectureId);

  useEffect(() => {
    if (!extension || typeof recordingTabId !== "number") return;

    let disposed = false;
    let urlChanged = false;
    const onUpdated = (tabId: number, changes: Pick<ActiveTab, "url">, updatedTab: ActiveTab) => {
      if (tabId !== recordingTabId || changes.url === undefined) return;
      urlChanged = true;
      setRecordingTab(updatedTab);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(recordingTabId).then((capturedTab: ActiveTab) => {
      if (!disposed && !urlChanged) setRecordingTab(capturedTab);
    }).catch(() => {});

    return () => {
      disposed = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [extension, recordingTabId]);

  const onRecordingTab = typeof recordingTabId === "number" && tab?.id === recordingTabId;
  const connectTabAudio = useCallback(async () => {
    const lectureId = state?.activeLectureId;
    if (!onRecordingTab || !lectureId) return;
    setAudioError("");
    setAudioConnecting(true);
    try {
      const result = await chrome.runtime.sendMessage({ action: "START_AUDIO_FALLBACK", tabId: recordingTabId, lectureId });
      if (result?.status !== "active") {
        setAudioError(result?.error || "JotDown could not connect to the Meet tab’s audio.");
      }
    } catch {
      setAudioError("JotDown could not connect to the Meet tab’s audio.");
    } finally {
      setAudioConnecting(false);
    }
  }, [onRecordingTab, recordingTabId, state?.activeLectureId]);

  // Opening the toolbar Popup grants Chrome activeTab permission automatically:
  // if capture started from the centered Meet modal without tabCapture audio, attach Whisper audio now.
  useEffect(() => {
    const lectureId = state?.activeLectureId;
    if (
      !extension ||
      !isActive ||
      !lectureId ||
      !onRecordingTab ||
      Boolean(state?.audioFallbackActive) ||
      !whisperEnabled ||
      audioAutoRequestedRef.current === lectureId
    ) {
      return;
    }
    audioAutoRequestedRef.current = lectureId;
    void connectTabAudio();
  }, [extension, isActive, onRecordingTab, state?.activeLectureId, state?.audioFallbackActive, whisperEnabled, connectTabAudio]);

  function closeSubjectEditor() {
    setSubjectDraft(null);
    window.requestAnimationFrame(() => subjectEditTrigger.current?.focus());
  }

  async function commitSubject(confirmedTitle?: string) {
    if (subjectDraft === null || subjectSaving) return;
    const cleaned = subjectDraft.trim();
    setSubjectSaving(true);
    setSubjectConflict(null);
    setError("");
    try {
      if (extension && (isActive ? cleaned !== subject : !confirmedTitle)) {
        const result = await chrome.runtime.sendMessage({
          action: isActive ? "UPDATE_ACTIVE_CAPTURE_SUBJECT" : "CHECK_CAPTURE_SUBJECT",
          subject: cleaned,
          lectureId: state?.activeLectureId,
          confirmedTitle,
        });
        if (result?.status === "duplicate") {
          setSubjectConflict({ title: result.title, source: "edit" });
          return;
        }
        if (result?.status !== (isActive ? "saved" : "available")) throw new Error("Subject update failed");
      }
      if (!isActive) {
        setSetupSubject(cleaned);
        setConfirmedSetupTitle(confirmedTitle);
      }
      setSubjectDraft(null);
    } catch {
      setError("Could not save the title. Try again.");
    } finally {
      setSubjectSaving(false);
    }
  }

  function returnToSubjectEditor() {
    if (subjectConflict?.source === "start") {
      resetPermission(false);
      setSubjectDraft(setupSubject);
    }
    setSubjectConflict(null);
    window.requestAnimationFrame(() => {
      subjectInput.current?.focus();
      subjectInput.current?.select();
    });
  }

  function resetPermission(open: boolean) {
    setSubjectDraft(null);
    setSubjectConflict(null);
    setError("");
    setConsentChecked(false);
    setPermissionOpen(open);
  }

  function backToOnboarding() {
    resetPermission(false);
    setOnboardingComplete(false);
  }

  async function copyNotice() {
    setError("");
    try {
      await navigator.clipboard.writeText(NOTICE);
      setToast({ message: "Notice copied.", tone: "success" });
    } catch {
      setError("Could not copy the notice. You can select and copy the text.");
    }
  }

  async function startCapture(confirmedTitle = confirmedSetupTitle) {
    if (!consentChecked || busy || !isMeet || isActive) return;
    if (!extension) {
      resetPermission(false);
      return;
    }
    if (typeof tab?.id !== "number") {
      setError(MEET_REQUIRED);
      return;
    }
    setError("");
    setBusy(true);
    setSubjectConflict(null);
    try {
      const response = await chrome.runtime.sendMessage({
        action: "START_CAPTURE_FROM_POPUP",
        tabId: tab.id,
        subject: setupSubject.trim(),
        confirmedTitle,
        captureWhisperMode: setupWhisperMode,
        permissionConfirmed: true,
      });
      if (response?.status === "started" || response?.status === "busy") {
        window.close();
        return;
      }
      if (response?.status === "duplicate") {
        setSubjectConflict({ title: response.title, source: "start" });
        return;
      }
      setError(response?.error || CAPTURE_START_ERROR);
    } catch {
      setError(CAPTURE_START_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function requestStopCapture() {
    setError("");
    setBusy(true);
    try {
      const result = await chrome.runtime.sendMessage({
        action: "REQUEST_STOP_CAPTURE",
        lectureId: state?.activeLectureId,
      });
      if (result?.status !== "shown") throw new Error("Stop confirmation unavailable");
      window.close();
    } catch {
      setError("Could not open the confirmation. Use End Capture in Google Meet.");
    } finally {
      setBusy(false);
    }
  }

  const whisperActive = Boolean(state?.audioFallbackActive);

  async function setWhisperAudioEnabled(nextEnabled: boolean) {
    if (busy || whisperBusy) return;
    const nextMode = nextEnabled ? "auto" : "off";
    setError("");
    if (!isActive) {
      setSetupWhisperMode(nextMode);
      return;
    }
    if (!extension) {
      setState((prev) => ({ ...prev, captureWhisperMode: nextMode, audioFallbackActive: nextEnabled }));
      return;
    }
    setWhisperBusy(true);
    try {
      const lectureId = state?.activeLectureId;
      if (nextEnabled && typeof recordingTabId === "number") audioAutoRequestedRef.current = lectureId || null;
      const result = await chrome.runtime.sendMessage({
        action: "SET_CAPTURE_WHISPER_MODE",
        captureWhisperMode: nextMode,
        lectureId,
      });
      if (result?.status !== "ok") throw new Error("Whisper mode update failed");
      if (nextEnabled) await connectTabAudio();
    } catch {
      setError("Could not update Whisper audio setting.");
    } finally {
      setWhisperBusy(false);
    }
  }

  async function openDashboard() {
    if (!extension) {
      window.open("/index.html", "_blank");
      return;
    }
    try {
      await chrome.runtime.sendMessage({ action: "OPEN_DASHBOARD" });
    } catch {
      await chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
    }
    window.close();
  }

  if (!interfaceReady) return null;

  let mood: JotMood = isMeet ? "ready" : "idle";
  if (showingOnboarding) mood = "idle";
  else if (isActive) mood = state?.isPaused ? "paused" : "listening";
  else if (!tab) mood = "thinking";
  else if (showingPermission) mood = "ready";
  else if (savedLecture) mood = "done";
  if (busy) mood = "processing";
  if (error) mood = "error";

  const subjectDisplay = (
    <SubjectDisplay className="capture-subject-name" title={subjectLabel}>
      {subjectLabel}
    </SubjectDisplay>
  );
  const subjectField = (
    <div className="capture-subject">
      <div>
        <label htmlFor={subjectDraft !== null || !isActive ? "popup-subject" : undefined}>Subject</label>
        {subjectDraft !== null ? (
          <input
            id="popup-subject"
            ref={subjectInput}
            className="capture-subject-name"
            placeholder={SUBJECT_PLACEHOLDER}
            autoFocus
            readOnly={subjectSaving}
            value={subjectDraft}
            onChange={(event) => setSubjectDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
              event.preventDefault();
              if (subjectSaving) return;
              if (event.key === "Enter") void commitSubject();
              else closeSubjectEditor();
            }}
          />
        ) : isActive ? subjectDisplay : (
          <button
            id="popup-subject"
            ref={subjectEditTrigger}
            className="capture-subject-trigger"
            type="button"
            disabled={busy}
            aria-label={`Edit lecture title. ${subjectLabel}`}
            onClick={() => setSubjectDraft(subject)}
          >
            {subjectDisplay}
          </button>
        )}
      </div>
      {(subjectDraft !== null || subject || isActive) && (
        <div className="capture-subject-actions">
          {subjectDraft !== null ? (
            <>
              <button type="button" className="popup-secondary" disabled={subjectSaving} onClick={closeSubjectEditor}>Cancel</button>
              <button type="button" className="popup-primary" disabled={subjectSaving} onClick={() => void commitSubject()}>Save</button>
            </>
          ) : isActive ? (
            <button type="button" ref={subjectEditTrigger} className="popup-text-button edit-subject" disabled={busy} onClick={() => setSubjectDraft(subject)} aria-label="Edit subject">
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
          ) : (
            <button type="button" className="popup-text-button" disabled={busy} aria-label="Delete lecture title" title="Delete lecture title" onClick={(event) => {
              setSubjectDeletion({ restoreFocus: event.detail === 0 });
            }}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );

  const whisperRow = (
    <div className="whisper-toggle-row">
      <div className="whisper-toggle-copy">
        <span className="whisper-toggle-title">Whisper Audio Backup</span>
        <span className="whisper-toggle-status">
          {whisperEnabled
            ? isActive
              ? whisperActive
                ? "Active · Silent tab audio"
                : audioConnecting ? "Enabled · Connecting…" : "Enabled · Audio disconnected"
              : "On by default"
            : "Off · Meet captions only"}
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={whisperEnabled}
        aria-label="Whisper Audio Backup"
        className={`whisper-switch${whisperEnabled ? " on" : ""}`}
        disabled={busy || whisperBusy}
        onClick={() => {
          if (whisperEnabled) setShowWhisperOffConfirmation(true);
          else void setWhisperAudioEnabled(true);
        }}
      >
        <span className="whisper-switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <main className="popup" data-view={isActive ? "recording" : showingOnboarding ? "onboarding" : showingPermission ? "permission" : "capture"}>
      <header className="popup-header">
        <img src="/logo.png" className="popup-logo" alt="" width="38" height="38" />
        <h1>JotDown</h1>
        <button type="button" className="popup-close" onClick={() => window.close()} aria-label="Close popup">
          <X size={19} aria-hidden="true" />
        </button>
      </header>

      <div className="popup-mascot">
        <JotMascot mood={mood} />
      </div>

      {isActive ? (
        <section className="popup-recording" aria-labelledby="recording-title">
          <div className="popup-intro" role="status">
            <h2 id="recording-title">{state?.isPaused ? "Lecture capture paused" : "Capturing your lecture…"}</h2>
            <p>{state?.isPaused ? "Resume capture in Google Meet when you’re ready." : "JotDown is capturing captions and shared slides."}</p>
          </div>

          <div className="capture-card recording-status">
            <div className="tab-details">
              <img src={meetIcon} alt="" width="27" height="22" />
              <div><strong>Google Meet</strong><p title={recordingAddress}>{recordingAddress}</p></div>
            </div>
            {subjectField}
            {whisperRow}
          </div>

          <dl className="recording-metrics">
            <div>
              <span className="privacy-icon"><Monitor aria-hidden="true" /></span>
              <dt>Slides Captured</dt>
              <dd>{(state?.slideCount ?? 0).toLocaleString()}</dd>
            </div>
            <div>
              <span className="privacy-icon"><FileText aria-hidden="true" /></span>
              <dt>Words Transcribed</dt>
              <dd>{(state?.wordCount ?? 0).toLocaleString()}</dd>
            </div>
          </dl>

          {error && <p className="popup-error" role="alert">{error}</p>}
          {extension && whisperEnabled && !whisperActive && (
            onRecordingTab ? (
              <>
                {audioError && <p className="popup-error" role="alert">{audioError}</p>}
                <button type="button" className="popup-text-button" disabled={audioConnecting || whisperBusy || busy}
                  onClick={() => void connectTabAudio()}>
                  {audioConnecting ? "Connecting audio…" : "Retry tab audio"}
                </button>
              </>
            ) : <p className="popup-error">Open JotDown from the recorded Meet tab to connect audio.</p>
          )}
          <div className="recording-actions">
            <button type="button" className="dashboard-link" onClick={openDashboard} disabled={busy}>
              <ExternalLink size={17} aria-hidden="true" /> Dashboard
            </button>
            <button type="button" className="popup-primary" onClick={requestStopCapture} disabled={busy || subjectSaving}>
              <Square size={15} fill="currentColor" aria-hidden="true" /> End Capture
            </button>
          </div>
        </section>
      ) : showingOnboarding ? (
        <section className="popup-onboarding" aria-labelledby="onboarding-title">
          <div className="popup-intro">
            <h2 id="onboarding-title">Your lecture, on your device.</h2>
          </div>
          <div className="privacy-cards">
            <section>
              <span className="privacy-icon"><MessageSquareText size={24} aria-hidden="true" /></span>
              <div>
                <h3>Captured</h3>
                <p>JotDown takes care of your lecture notes and slides.</p>
              </div>
            </section>
            <section>
              <span className="privacy-icon"><VideoOff size={24} aria-hidden="true" /></span>
              <div>
                <h3>Not Captured</h3>
                <p>No microphone or camera recordings.</p>
              </div>
            </section>
            <section>
              <span className="privacy-icon"><Database size={24} aria-hidden="true" /></span>
              <div>
                <h3>Processed Locally</h3>
                <p>Your lecture audio is processed privately on your device.</p>
              </div>
            </section>
          </div>
          {error && <p className="popup-error" role="alert">{error}</p>}
          <div className="setup-actions onboarding-actions">
            <button type="button" className="dashboard-link" onClick={openDashboard}>Dashboard</button>
            <button type="button" className="popup-primary" disabled={!state || busy} onClick={() => setOnboardingComplete(true)}>
              Continue
            </button>
          </div>
        </section>
      ) : showingPermission ? (
        <section className="popup-permission" aria-labelledby="permission-title">
          <h2 className="popup-intro" id="permission-title">Confirm capture permission</h2>
          <label className="permission-confirmation">
            <input type="checkbox" checked={consentChecked} disabled={busy} onChange={(event) => setConsentChecked(event.target.checked)} />
            <span>The instructor has allowed capture for personal study.</span>
          </label>
          <div className="permission-notice">
            <strong>Notice to share when required</strong>
            <p>“{NOTICE}”</p>
            <button type="button" className="popup-text-button" onClick={copyNotice}>
              <Copy size={17} aria-hidden="true" />
              Copy notice
            </button>
          </div>
          {error && <p className="popup-error" role="alert">{error}</p>}
          <div className="setup-actions permission-actions">
            <button type="button" className="popup-secondary" disabled={busy} onClick={() => resetPermission(false)}>
              Back
            </button>
            <button type="button" className="popup-primary" disabled={!consentChecked || busy || !isMeet || isActive} onClick={() => void startCapture()}>
              <Play size={16} fill="currentColor" aria-hidden="true" /> Start Capture
            </button>
          </div>
        </section>
      ) : (
        <section className="popup-capture" aria-label="Lecture capture">
          <div className="capture-banner" data-state={isMeet ? "ready" : savedLecture ? "saved" : "waiting"} role="status">
            <div>
              <h2>{savedLecture ? "Last capture ready" : isMeet ? "Ready to capture" : tab ? "Waiting for Google Meet" : "Checking active tab"}</h2>
              {!isMeet && (
                <p>{savedLecture
                    ? "Your last capture is ready in the dashboard."
                    : tab ? MEET_REQUIRED : "Looking for an open Google Meet tab."}</p>
              )}
            </div>
          </div>

          <div className="capture-card">
            <div className="tab-heading">
              <span>ACTIVE TAB</span>
              {isMeet && <span className="meet-badge">MEET DETECTED</span>}
            </div>
            <div className="tab-details">
              {isMeet ? <img src={meetIcon} alt="" width="32" height="26" /> : <Monitor size={23} aria-hidden="true" />}
              <div>
                <strong>{isMeet ? "Google Meet" : tab?.title || (tab ? "Active tab" : "Checking tab…")}</strong>
                {tabAddress && <p title={tabAddress}>{tabAddress}</p>}
              </div>
            </div>
            {subjectField}
            {isMeet && whisperRow}
          </div>

          {error && <p className="popup-error" role="alert">{error}</p>}

          <div className="setup-actions">
            <button type="button" className="popup-secondary" disabled={busy} onClick={backToOnboarding}>
              Back
            </button>
            <button type="button" className="popup-primary" disabled={busy || !isMeet || subjectDraft !== null} onClick={() => resetPermission(true)}>
              Review Permission
            </button>
          </div>
        </section>
      )}
      {subjectDeletion && !isActive && !showingPermission && !showingOnboarding && (
        <DeleteConfirmation
          title="Delete this lecture title?"
          description="This will clear the title you entered for this capture."
          onConfirm={() => {
            setSetupSubject("");
            setConfirmedSetupTitle(undefined);
            if (subjectDeletion.restoreFocus) closeSubjectEditor();
          }}
          onClose={() => setSubjectDeletion(null)}
        />
      )}
      {subjectConflict && (
        <ConfirmationDialog
          title="This title is already in use"
          description={`A recording named “${subjectConflict.title}” already exists in My Library.`}
          cancelLabel="Rename"
          confirmLabel="Save Anyway"
          onClose={(confirmed) => {
            if (!confirmed) returnToSubjectEditor();
            else if (subjectConflict.source === "start") void startCapture(subjectConflict.title);
            else void commitSubject(subjectConflict.title);
          }}
        />
      )}
      {showWhisperOffConfirmation && (
        <ConfirmationDialog
          title="Turn off Whisper Audio Backup?"
          description="This capture will rely on Google Meet captions. Speech may be missed if captions are unavailable."
          mascotMood="thinking"
          cancelLabel="Keep On"
          confirmLabel="Turn Off"
          onConfirm={() => setWhisperAudioEnabled(false)}
          onClose={() => setShowWhisperOffConfirmation(false)}
        />
      )}
    </main>
  );
}
