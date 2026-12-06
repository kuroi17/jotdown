import { useEffect, useId, useRef, useState, type ComponentType } from "react";
import { parseLibraryBackup, type BackupPayload } from "../core/domain/libraryBackup";
import type { LibraryChanges, LibraryCommand } from "../core/domain/libraryOrganization";
import { Database } from "lucide-react";
import {
  appearanceStyle,
  Badge,
  Button,
  ControlGroup,
  CustomSelect,
  cx,
  formatDate,
  Logo,
  Modal,
  presets,
  SunContrast,
  Swatches,
  type Toast,
} from "../components/DashboardPrimitives";
import DeleteConfirmation from "../components/DeleteConfirmation";
import {
  Archive,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  FileText,
  Highlighter,
  Laptop,
  LockKeyhole,
  MessageSquareText,
  MonitorPlay,
  MoveRight,
  Play,
  Printer,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  type IconProps,
} from "../components/Icons";
import {
  defaultAppearance,
  type Appearance,
  type Bookmark as BookmarkType,
  type Lecture,
  type LibraryFolder,
  type LocalAiModelId,
} from "../data";
import { jotdownApp } from "../composition/container";

const MOTION_PREFERENCE_KEY = "jotdown-reduce-motion";

function formatStorageSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[unit]}`;
}

function SettingsCardHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: ComponentType<IconProps>;
  title: string;
  description: string;
}) {
  return (
    <div className="settings-card-heading">
      <span className="settings-card-icon">
        <Icon size={19} aria-hidden="true" />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}

export function SettingsPage({
  visible,
  lectures,
  bookmarks,
  folders,
  appearance,
  aiModel,
  onAiModelChange,
  onRestore,
  onCommand,
  toast,
}: {
  visible: boolean;
  lectures: Lecture[];
  bookmarks: BookmarkType[];
  folders: LibraryFolder[];
  appearance: Appearance;
  aiModel: LocalAiModelId;
  onAiModelChange: (model: LocalAiModelId) => void;
  onRestore: (data: BackupPayload) => Promise<void>;
  onCommand: (command: LibraryCommand) => Promise<LibraryChanges | undefined>;
  toast: (toast: Toast) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const dialogTitle = useId();
  const motionLabel = useId();
  const motionDescription = useId();
  const whisperLabel = useId();
  const whisperDescription = useId();
  const [dialog, setDialog] = useState<"export" | "capture" | "select" | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleteRequest, setDeleteRequest] = useState<{ recordings: Lecture[]; all: boolean } | null>(null);
  const [backupToRestore, setBackupToRestore] = useState<BackupPayload | null>(null);
  const [storageUsage, setStorageUsage] = useState<number>();
  const [whisperEnabled, setWhisperEnabled] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(() => {
    try {
      return localStorage.getItem(MOTION_PREFERENCE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const savedLectures = lectures.filter((lecture) => !lecture.deleted);
  const selectedLectures = savedLectures.filter(({ id }) => selected.includes(id));
  const closeDialog = () => setDialog(null);

  useEffect(() => {
    let active = true;
    void jotdownApp.library.getWhisperMode().then((mode) => {
      if (active) setWhisperEnabled(mode !== "off");
    });
    const unsubscribe = jotdownApp.library.subscribeWhisperMode((mode) => {
      setWhisperEnabled(mode !== "off");
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  function toggleWhisperPreference() {
    const nextEnabled = !whisperEnabled;
    const nextMode = nextEnabled ? "auto" : "off";
    setWhisperEnabled(nextEnabled);
    void jotdownApp.library.setWhisperMode(nextMode);
    toast({
      tone: "success",
      message: nextEnabled ? "Whisper Audio Backup turned on." : "Whisper Audio Backup turned off.",
    });
  }

  useEffect(() => {
    document.documentElement.toggleAttribute("data-jotdown-reduced-motion", reduceMotion);
    window.dispatchEvent(new Event("jotdown-motion-preference-changed"));
    try {
      localStorage.setItem(MOTION_PREFERENCE_KEY, String(reduceMotion));
    } catch {
      // The current dashboard can still honor the preference.
    }
  }, [reduceMotion]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    async function measureStorage() {
      const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
      if (cancelled) return;
      const bytes = estimate?.usage ?? new Blob([
        JSON.stringify({ lectures, bookmarks, folders, appearance }),
      ]).size;
      setStorageUsage(bytes);
    }
    void measureStorage();
    return () => { cancelled = true; };
  }, [visible, lectures, bookmarks, folders, appearance]);

  async function createBackup() {
    try {
      await jotdownApp.exporting.downloadJsonBackup();
      toast({ tone: "success", message: "Backup downloaded." });
    } catch {
      toast({ message: "Could not export backup." });
    }
  }

  async function restoreBackup(file: File) {
    try {
      setBackupToRestore(parseLibraryBackup(await file.text()));
    } catch {
      toast({ message: "This file is not a valid JotDown backup." });
    }
  }

  function exportNotes(format: "markdown" | "print") {
    if (format === "markdown") {
      jotdownApp.exporting.exportLibraryMarkdown(savedLectures);
      toast({ message: "Notes downloaded.", tone: "success" });
    } else {
      jotdownApp.exporting.printLibraryPdf(savedLectures, bookmarks);
    }
    closeDialog();
  }

  async function deleteRecordings(recordings: Lecture[], all: boolean) {
    const changes = await onCommand({ kind: "set-deleted", lectureIds: recordings.map(({ id }) => id), deleted: true });
    if (!changes?.undo) return;
    const { undo } = changes;
    setSelected([]);
    closeDialog();
    if (all) {
      toast({ tone: "success", message: "Library cleared." });
    } else {
      toast({
        tone: "success",
        message: "Selected lectures deleted.",
        action: "Undo",
        onAction: () => { void onCommand(undo); },
      });
    }
  }

  return (
    <div className="settings-page">
      <h1 className="sr-only">Settings</h1>

      <div className="settings-grid">
        <section className="settings-card">
          <SettingsCardHeading
            icon={Database}
            title="Storage & Backup"
            description="Lectures and notes are stored in this browser."
          />
          <dl className="settings-storage-stats">
            <div>
              <dt>Saved lectures</dt>
              <dd>{savedLectures.length}</dd>
            </div>
            <div>
              <dt>Storage used</dt>
              <dd>{storageUsage === undefined ? "—" : formatStorageSize(storageUsage)}</dd>
            </div>
          </dl>
          <div className="settings-backup-actions">
            <Button type="button" icon={Download} onClick={() => void createBackup()}>
              Create Backup
            </Button>
            <Button type="button" variant="secondary" icon={RotateCcw} onClick={() => fileInput.current?.click()}>
              Restore Backup
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void restoreBackup(file);
              }}
            />
          </div>
        </section>

        <section className="settings-card">
          <SettingsCardHeading
            icon={SlidersHorizontal}
            title="Preferences"
            description="A few choices for how JotDown behaves."
          />
          <div className="settings-card-rows">
            <div className="settings-control-row">
              <div>
                <strong id={motionLabel}>Reduce motion</strong>
                <p id={motionDescription}>Limit animations and transitions.</p>
              </div>
              <button
                type="button"
                role="switch"
                className="settings-motion-switch"
                aria-checked={reduceMotion}
                aria-labelledby={motionLabel}
                aria-describedby={motionDescription}
                onClick={() => setReduceMotion((current) => !current)}
              />
            </div>
            <button
              type="button"
              className="settings-control-row settings-export-row"
              aria-haspopup={savedLectures.length ? "dialog" : undefined}
              onClick={() => {
                if (savedLectures.length) setDialog("export");
                else toast({ message: "Capture a lecture to export your notes." });
              }}
            >
              <span>
                <strong>Export notes</strong>
                <span className="settings-row-description">Download a copy of your notes.</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
        </section>

        <section className="settings-card settings-capture-card">
          <SettingsCardHeading
            icon={Database}
            title="Capture Preferences"
            description="Manage how JotDown captures lecture content."
          />
          <div className="settings-card-rows">
            <div className="settings-control-row">
              <div>
                <strong>Consent reminders</strong>
                <p>Required before every capture session.</p>
              </div>
              <span className="settings-always-on">
                <Check size={14} aria-hidden="true" /> Always on
              </span>
            </div>
            <div className="settings-control-row">
              <div>
                <strong>Caption Source</strong>
                <p>Google Meet captions are the primary source.</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                aria-haspopup="dialog"
                onClick={() => setDialog("capture")}
              >
                Google Meet captions <ChevronDown size={17} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </section>

        <section className="settings-card settings-data-card">
          <SettingsCardHeading
            icon={Trash2}
            title="Data Management"
            description="Remove locally stored lectures, slides, and notes from your library."
          />
          <Button
            type="button"
            variant="secondary"
            className="settings-danger-button"
            aria-haspopup={savedLectures.length ? "dialog" : undefined}
            onClick={() => {
              if (savedLectures.length) setDeleteRequest({ recordings: savedLectures, all: true });
              else toast({ message: "There are no saved recordings in your library." });
            }}
          >
            Clear all local data
          </Button>
        </section>
      </div>

      {dialog && visible && (
        <Modal onClose={closeDialog} width="450px" labelledBy={dialogTitle}>
          <div className="dialog-content settings-dialog-content">
            {dialog === "export" ? (
              <>
                <h2 className="dialog-title" id={dialogTitle}>Export notes</h2>
                <p className="dialog-description">Choose a format for your saved lecture notes.</p>
                <div className="modal-actions">
                  <Button type="button" variant="secondary" icon={Printer} disabled={!savedLectures.length} onClick={() => exportNotes("print")}>
                    Print / Save as PDF
                  </Button>
                  <Button type="button" icon={FileDown} disabled={!savedLectures.length} onClick={() => exportNotes("markdown")}>
                    Download Markdown
                  </Button>
                </div>
              </>
            ) : dialog === "capture" ? (
              <>
                <h2 className="dialog-title" id={dialogTitle}>Capture preferences</h2>
                <p className="dialog-description">Google Meet captions are used during capture. On-device Whisper audio backup can verify speech locally when tab audio is available.</p>
                <div className="settings-control-row">
                  <div>
                    <strong id={whisperLabel}>Whisper Audio Backup</strong>
                    <p id={whisperDescription}>Sets the default for new captures.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    className="settings-motion-switch"
                    aria-checked={whisperEnabled}
                    aria-labelledby={whisperLabel}
                    aria-describedby={whisperDescription}
                    onClick={toggleWhisperPreference}
                  />
                </div>
                <div className="settings-model-control">
                  <div>
                    <strong>Local AI polishing model</strong>
                    <p className="dialog-description">Polishes notes on this device.</p>
                  </div>
                  <CustomSelect
                    value={aiModel}
                    onChange={(value) => onAiModelChange(value as LocalAiModelId)}
                    options={[
                      { value: "Qwen2.5-0.5B-Instruct", label: "Qwen2.5-0.5B-Instruct (Default · ~350MB, Taglish)" },
                      { value: "SmolLM2-360M-Instruct", label: "SmolLM2-360M-Instruct (Lightweight · ~220MB)" },
                    ]}
                  />
                </div>
                <div className="modal-actions"><Button type="button" onClick={closeDialog}>Done</Button></div>
              </>
            ) : (
              <>
                <h2 className="dialog-title" id={dialogTitle}>Choose recordings to delete</h2>
                <div className="delete-list settings-delete-list">
                  {savedLectures.map((lecture) => (
                    <label key={lecture.id}>
                      <input
                        type="checkbox"
                        checked={selected.includes(lecture.id)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelected((current) => checked ? [...current, lecture.id] : current.filter((id) => id !== lecture.id));
                        }}
                      />
                      <span>
                        <strong>{lecture.title}</strong>
                        <small>{formatDate(lecture.date)}</small>
                      </span>
                    </label>
                  ))}
                </div>
                <div className="modal-actions">
                  <Button type="button" variant="secondary" onClick={closeDialog}>Cancel</Button>
                  <Button
                    type="button"
                    variant="danger"
                    disabled={!selectedLectures.length}
                    onClick={() => setDeleteRequest({ recordings: selectedLectures, all: false })}
                  >
                    Delete selected ({selectedLectures.length})
                  </Button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
      {visible && deleteRequest && (
        <DeleteConfirmation
          title={deleteRequest.recordings.length === 1 ? "Delete this recording?" : `Delete ${deleteRequest.recordings.length} recordings?`}
          description={deleteRequest.recordings.length === 1
            ? `This will remove “${deleteRequest.recordings[0].title}” and hide its notes, slides, and bookmarks.`
            : "This will remove the recordings and hide their notes, slides, and bookmarks."}
          alternative={deleteRequest.all ? {
            label: "Choose recordings",
            onSelect: () => {
              setSelected([]);
              setDeleteRequest(null);
              setDialog("select");
            },
          } : undefined}
          onConfirm={() => deleteRecordings(deleteRequest.recordings, deleteRequest.all)}
          onClose={() => setDeleteRequest(null)}
        />
      )}
      {visible && backupToRestore && (
        <DeleteConfirmation
          title="Replace local data with this backup?"
          description="Restoring this backup will replace your current lectures, notes, bookmarks, and folders."
          confirmLabel="Restore backup"
          onConfirm={() => onRestore(backupToRestore)}
          onClose={() => setBackupToRestore(null)}
        />
      )}
    </div>
  );
}

export function GettingStarted({ onStart, onComplete }: { onStart: () => void; onComplete: () => void }) {
  const [openFaq, setOpenFaq] = useState(0);
  const steps = [
    [
      "Automatic Meet captions",
      "JotDown enables and hides Meet captions during capture. Their text is saved and captions become visible again when you stop.",
      MessageSquareText,
    ],
    [
      "Open the JotDown extension",
      "Choose a subject for the lecture and allow Chrome to share the Meet tab audio.",
      MonitorPlay,
    ],
    [
      "Confirm capture permission",
      "JotDown reminds you, but it cannot independently verify consent.",
      ShieldCheck,
    ],
    [
      "Start lecture capture",
      "A visible status indicator lets you pause, bookmark, or stop at any time.",
      Play,
    ],
  ] as const;
  const faqs = [
    [
      "What does JotDown capture?",
      "Shared slides, Meet caption text, timestamps, bookmarks, and Meet tab audio for on-device Whisper transcription.",
    ],
    [
      "What permission do I need?",
      "Confirm instructor consent and allow Chrome to share the Meet tab audio.",
    ],
    [
      "Where is my data stored?",
      "In this browser on the current device. Lectures do not automatically synchronize across devices.",
    ],
    [
      "What happens when captions are unavailable?",
      "When tab audio is available, on-device Whisper can transcribe clear speech alongside Meet captions.",
    ],
    [
      "Does JotDown use cloud AI?",
      "Whisper transcription and note polishing run on your device.",
    ],
    [
      "Can I edit generated notes?",
      "Yes. Polished and personal notes are editable while the original raw transcript stays read-only.",
    ],
  ];
  return (
    <div className="onboarding">
      <section className="onboarding-hero">
        <div>
          <Badge tone="teal">
            <ShieldCheck size={13} /> Local-first lecture companion
          </Badge>
          <h1>
            Listen now.
            <br />
            <span>Understand later.</span>
          </h1>
          <p>
            JotDown connects every captured slide to the professor’s explanation, so you can stay
            present during Google Meet lectures.
          </p>
          <div className="hero-actions">
            <Button
              icon={Play}
              onClick={() => {
                onComplete();
                onStart();
              }}
            >
              Start Demo Flow
            </Button>
            <Button variant="secondary" icon={ExternalLink} onClick={onStart}>
              View Extension Popup
            </Button>
          </div>
          <div className="hero-benefits">
            <span>
              <MonitorPlay size={18} />
              <b>Automatic slides</b>
              <small>Simulated capture</small>
            </span>
            <span>
              <MessageSquareText size={18} />
              <b>Linked explanations</b>
              <small>Source-preserving notes</small>
            </span>
            <span>
              <Laptop size={18} />
              <b>On-device privacy</b>
              <small>No account required</small>
            </span>
          </div>
        </div>
        <div
          className="hero-visual"
          aria-label="Illustration of Google Meet connected to the JotDown extension"
        >
          <div className="meet-window">
            <div className="window-bar">
              <i />
              <i />
              <i />
              <span>meet.google.com</span>
            </div>
            <div className="presenter">
              <span className="presenter-slide">
                <b>CLIENT</b>
                <MoveRight />
                <b>SERVER</b>
              </span>
              <small>Professor is presenting</small>
            </div>
            <div className="caption">“The client sends a request to the server…”</div>
          </div>
          <div className="extension-mini">
            <Logo />
            <Badge tone="teal">
              <i className="status-dot" /> Ready
            </Badge>
            <strong>IT 314 — Web Systems</strong>
            <small>Captions detected · Local processing</small>
            <span>
              <Play size={14} /> Start capture
            </span>
          </div>
        </div>
      </section>
      <section className="setup-section">
        <div className="section-title">
          <div>
            <h2>Ready before the lecture begins</h2>
            <p>The demo takes less than a minute and never connects to a real meeting.</p>
          </div>
        </div>
        <div className="steps-grid">
          {steps.map(([title, text, Icon], index) => (
            <article className="step-card" key={title}>
              <span className="step-number">{index + 1}</span>
              <div className="step-icon">
                <Icon size={22} />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
              {index === 0 && (
                <Badge tone="teal">
                  <Check size={12} /> Required
                </Badge>
              )}
            </article>
          ))}
        </div>
      </section>
      <section className="onboarding-bottom">
        <div className="faq-section">
          <h2>Questions students ask</h2>
          {faqs.map(([question, answer], index) => (
            <div className="faq" key={question}>
              <button
                aria-expanded={openFaq === index}
                onClick={() => setOpenFaq(openFaq === index ? -1 : index)}
              >
                <span>{question}</span>
                <ChevronDown size={18} />
              </button>
              {openFaq === index && <p>{answer}</p>}
            </div>
          ))}
        </div>
        <aside className="backup-callout">
          <Archive size={28} />
          <h3>Your browser is the home for your notes</h3>
          <p>
            Clearing browser storage can remove lecture data. Create a JSON backup regularly from
            Privacy & Storage.
          </p>
          <Button variant="navy" icon={ShieldCheck} onClick={onComplete}>
            I understand
          </Button>
        </aside>
      </section>
    </div>
  );
}

export function CustomizePage({
  applied,
  onDirtyChange,
  onApply,
  onReview,
}: {
  applied: Appearance;
  onDirtyChange: (dirty: boolean) => void;
  onApply: (appearance: Appearance) => void;
  onReview: () => void;
}) {
  const [draft, setDraft] = useState(applied);
  const [tab, setTab] = useState<"raw" | "polished" | "personal">("polished");
  const unsaved = JSON.stringify(draft) !== JSON.stringify(applied);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (unsaved) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [unsaved]);
  useEffect(() => {
    onDirtyChange(unsaved);
  }, [onDirtyChange, unsaved]);
  const set = <K extends keyof Appearance>(key: K, value: Appearance[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  return (
    <div>
      <section className="page-heading split-heading">
        <div>
          <h1>Customize Notes</h1>
          <p>
            Adjust only your note content. Navigation, controls, and slide images stay unchanged.
          </p>
        </div>
        <span className={cx("unsaved-label", unsaved && "visible")}>
          <i /> Unsaved changes
        </span>
      </section>
      <div className="preset-row">
        {Object.entries(presets).map(([name, value]) => (
          <button
            key={name}
            className={JSON.stringify(draft) === JSON.stringify(value) ? "active" : ""}
            onClick={() => setDraft(value)}
          >
            <span>
              {name === "Default" ? (
                <FileText />
              ) : name === "Reader Friendly" ? (
                <Eye />
              ) : name === "Exam Focus" ? (
                <Highlighter />
              ) : (
                <SunContrast />
              )}
            </span>
            <strong>{name}</strong>
            <small>
              {name === "Default"
                ? "Balanced spacing"
                : name === "Reader Friendly"
                  ? "Larger, relaxed text"
                  : name === "Exam Focus"
                    ? "Highlights key ideas"
                    : "Maximum clarity"}
            </small>
          </button>
        ))}
      </div>
      <div className="customize-grid">
        <section className="card controls-panel">
          <div className="card-head">
            <div>
              <h2>Note Display</h2>
            </div>
            <SlidersHorizontal size={21} />
          </div>
          <ControlGroup title="Text Size" description={`${draft.size}px`}>
            <div className="segmented">
              {([12, 14, 18, 22] as const).map((value) => (
                <button
                  className={draft.size === value ? "active" : ""}
                  key={value}
                  onClick={() => set("size", value)}
                >
                  <span style={{ fontSize: `${Math.max(11, value - 3)}px` }}>Aa</span>
                  <small>
                    {value === 12
                      ? "Small"
                      : value === 14
                        ? "Medium"
                        : value === 18
                          ? "Large"
                          : "Extra Large"}
                  </small>
                </button>
              ))}
            </div>
          </ControlGroup>
          <div className="control-pair">
            <ControlGroup title="Font Family">
              <CustomSelect
                value={draft.font}
                onChange={(val) => set("font", val as Appearance["font"])}
                options={["DM Sans", "Arial", "Georgia"].map((item) => ({ value: item, label: item }))}
              />
            </ControlGroup>
            <ControlGroup title="Line Spacing">
              <CustomSelect
                value={String(draft.line)}
                onChange={(val) => set("line", Number(val) as Appearance["line"])}
                options={[
                  { value: "1.2", label: "1.2" },
                  { value: "1.4", label: "1.4" },
                  { value: "1.6", label: "1.6" },
                  { value: "1.8", label: "1.8" },
                ]}
              />
            </ControlGroup>
          </div>
          <ControlGroup title="Paragraph Spacing" description={`${draft.paragraph}px`}>
            <input
              className="range"
              type="range"
              min="0"
              max="32"
              step="4"
              value={draft.paragraph}
              onChange={(e) => set("paragraph", Number(e.target.value))}
            />
          </ControlGroup>
          <div className="control-pair">
            <ControlGroup title="Text Color">
              <Swatches
                values={["Navy", "Dark Gray", "Violet", "Teal"]}
                selected={draft.text}
                onSelect={(value) => set("text", value as Appearance["text"])}
              />
            </ControlGroup>
            <ControlGroup title="Accent Color">
              <Swatches
                values={["Violet", "Blue", "Green", "Yellow"]}
                selected={draft.accent}
                onSelect={(value) => set("accent", value as Appearance["accent"])}
              />
            </ControlGroup>
          </div>
          <ControlGroup title="Background Mode">
            <div className="background-options">
              {(["Default Light", "Warm Paper", "High Contrast", "Dark Mode"] as const).map(
                (item) => (
                  <button
                    className={cx(
                      draft.background === item && "active",
                      `bg-${item.toLowerCase().replace(/ /g, "-")}`,
                    )}
                    key={item}
                    onClick={() => set("background", item)}
                  >
                    <i />
                    <span>{item}</span>
                    {draft.background === item && <Check size={14} />}
                  </button>
                ),
              )}
            </div>
          </ControlGroup>
          <ControlGroup title="Display Options">
            <div className="toggle-list">
              {[
                ["boldTerms", "Bold Key Terms", "Make definitions easier to scan"],
                ["timestamps", "Show Slide Timestamps", "Keep source timing visible"],
                ["examTips", "Emphasize Exam Tips", "Use the selected accent color"],
                ["compact", "Compact Mode", "Reduce note padding and gaps"],
              ].map(([key, label, text]) => (
                <label key={key}>
                  <span>
                    <strong>{label}</strong>
                    <small>{text}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={draft[key as keyof Appearance] as boolean}
                    onChange={(e) => set(key as keyof Appearance, e.target.checked as never)}
                  />
                  <i />
                </label>
              ))}
            </div>
          </ControlGroup>
        </section>
        <section className="preview-sticky">
          <div className="preview-label">
            <div>
              <h2>Live Preview</h2>
            </div>
            <Badge tone="teal">
              <Eye size={13} /> Preview
            </Badge>
          </div>
          <div className="preview-window">
            <div className="preview-meta">
              <span>
                <b>IT 314</b> Lecture 4
              </span>
              <small>Client–Server Architecture</small>
            </div>
            <div className="tabs preview-tabs">
              <button
                className={tab === "polished" ? "active" : ""}
                onClick={() => setTab("polished")}
              >
                AI Polished
              </button>
              <button className={tab === "raw" ? "active" : ""} onClick={() => setTab("raw")}>
                Raw Transcript
              </button>
              <button
                className={tab === "personal" ? "active" : ""}
                onClick={() => setTab("personal")}
              >
                My Notes
              </button>
            </div>
            <div className="preview-note" style={appearanceStyle(draft)}>
              {draft.timestamps && <span className="preview-time">05:15 · Slide 4</span>}
              {tab === "polished" && (
                <>
                  <h2>Request / Response Cycle</h2>
                  <p>
                    A <strong>client–server architecture</strong> separates the interface from the
                    system that processes its requests.
                  </p>
                  <h3>Important concepts</h3>
                  <ul>
                    <li>The client initiates a request.</li>
                    <li>The server validates and returns a response.</li>
                  </ul>
                  {draft.examTips && (
                    <aside>
                      <strong>Exam tip</strong>
                      <p>Be ready to trace the complete direction of a request.</p>
                    </aside>
                  )}
                </>
              )}
              {tab === "raw" && (
                <>
                  <div className="source-lock">
                    <LockKeyhole size={15} /> Read-only source
                  </div>
                  <p>
                    “For the exam, I may give you an interaction
                    and ask you to trace it from browser to server, then back.”
                  </p>
                </>
              )}
              {tab === "personal" && (
                <>
                  <h2>My review note</h2>
                  <p>
                    Draw the arrows myself and compare the path with the HTTP methods from slide 5.
                  </p>
                </>
              )}
            </div>
          </div>
          <div className="preview-actions">
            <Button onClick={() => onApply(draft)} disabled={!unsaved}>
              Apply Changes
            </Button>
            <Button
              variant="secondary"
              icon={RotateCcw}
              onClick={() => setDraft(defaultAppearance)}
            >
              Reset to Default
            </Button>
            <Button variant="ghost" onClick={onReview}>
              Return to Lecture
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
