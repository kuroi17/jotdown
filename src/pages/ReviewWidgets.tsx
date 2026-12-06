import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { ChevronDown, RotateCcw, Trash2, X } from "../components/Icons";
import { appearanceStyle, Button, ControlGroup, CustomSelect, PersonalNotesToolbar, presets } from "../components/DashboardPrimitives";
import { showAnnotationActions } from "../components/AnnotationActions";
import type { Appearance, Lecture, Slide } from "../core/domain/lecture";

export function EditableNote({
  syncKey,
  html,
  placeholder,
  ariaLabel,
  onChange,
}: {
  syncKey: string;
  html: string;
  placeholder: string;
  ariaLabel: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lastInternalHtml = useRef<string | null>(null);
  const lastSyncKey = useRef<string>("");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const keyChanged = lastSyncKey.current !== syncKey;
    const externalUpdate = html !== lastInternalHtml.current;
    if (keyChanged || externalUpdate) {
      if (el.innerHTML !== html) {
        el.innerHTML = html;
      }
      lastInternalHtml.current = html;
      lastSyncKey.current = syncKey;
    }
  }, [html, syncKey]);

  return (
    <div
      ref={ref}
      className="editable-note"
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholder}
      aria-label={ariaLabel}
      onInput={(event) => {
        const raw = event.currentTarget.innerHTML;
        const normalized = raw === "<br>" || raw === "<p><br></p>" ? "" : raw;
        if (normalized === "" && raw !== "") {
          event.currentTarget.innerHTML = "";
        }
        lastInternalHtml.current = normalized;
        onChange(normalized);
      }}
    />
  );
}

export function StudyNotesEditor({ slide, className, style, searchMatch, autoFocus, onChange, onSave, onClear }: {
  slide: Slide;
  className: string;
  style: CSSProperties;
  searchMatch?: boolean;
  autoFocus?: boolean;
  onChange: (html: string) => void;
  onSave: () => void;
  onClear: () => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) surface.current?.querySelector<HTMLElement>(".editable-note")?.focus({ preventScroll: true });
  }, [autoFocus, slide.id]);

  return (
    <div className="review-study-notes">
      <PersonalNotesToolbar />
      <div
        ref={surface}
        className={className}
        style={style}
        data-search-match={searchMatch || undefined}
        onContextMenu={(event) => {
          const editor = event.currentTarget.querySelector<HTMLElement>(".editable-note");
          const selection = window.getSelection();
          if (!editor || !slide.personal?.trim()) return;
          if (selection?.isCollapsed === false && editor.contains(selection.anchorNode)) return;
          event.preventDefault();
          showAnnotationActions(event.currentTarget, event, () => editor.focus(), onClear);
        }}
      >
        <EditableNote
          syncKey={`${slide.id}:personal`}
          html={slide.personal}
          placeholder="Write a summary, reflection, or question…"
          ariaLabel="Editable study notes"
          onChange={onChange}
        />
      </div>
      <div className="notes-actions">
        <Button onClick={onSave}>Save note</Button>
        <Button variant="ghost" icon={Trash2} onClick={onClear}>Clear</Button>
      </div>
    </div>
  );
}

function lecturePreviewText(lecture: Lecture, currentSlide: Slide, tab: "raw" | "polished" | "personal" | "listen") {
  const template = document.createElement("template");
  const noteText = (html: string) => {
    template.innerHTML = html.replace(/(<\/(?:p|div|li|h[1-6])>|<br\b[^>]*>)/gi, "$& ");
    return template.content.textContent?.trim() ?? "";
  };
  const slideText = (slide: Slide) => {
    const preferredNote = tab === "polished" ? slide.polished : tab === "personal" ? slide.personal : "";
    const preferredText = noteText(preferredNote ?? "");
    if (preferredText) return preferredText;
    const caption = slide.transcript.find(({ correctedText, text }) => correctedText?.trim() || text.trim());
    return caption?.correctedText?.trim() || caption?.text.trim()
      || noteText(slide.polished ?? "") || noteText(slide.personal ?? "")
      || slide.points.find((point) => point.trim())?.trim();
  };
  let text = slideText(currentSlide);
  if (!text) {
    for (const slide of lecture.slides) {
      if (slide.id === currentSlide.id) continue;
      text = slideText(slide);
      if (text) break;
    }
  }
  const sample = (text || lecture.title.trim() || "Your lecture notes will appear here.").replace(/\s+/g, " ");
  return sample.length > 220 ? `${sample.slice(0, 220).replace(/\s+\S*$/, "")}…` : sample;
}

export function AppearanceDrawer({
  draft,
  unsaved,
  lecture,
  slide,
  tab,
  onChange,
  onApply,
  onReset,
  onClose,
}: {
  draft: Appearance;
  unsaved: boolean;
  lecture: Lecture;
  slide: Slide;
  tab: "raw" | "polished" | "personal" | "listen";
  onChange: (appearance: Appearance) => void;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const set = <K extends keyof Appearance>(key: K, value: Appearance[K]) =>
    onChange({ ...draft, [key]: value });
  const sample = useMemo(() => lecturePreviewText(lecture, slide, tab), [lecture, slide, tab]);
  const highlighted = sample.match(/^\S+(?: \S+)?/)?.[0] ?? sample;
  const presetName = Object.entries(presets).find(
    ([, value]) => JSON.stringify(value) === JSON.stringify(draft),
  )?.[0];
  const textColors: { label: string; value: Appearance["text"]; color: string }[] = [
    { label: "Navy", value: "Navy", color: "#14153F" },
    { label: "Gray", value: "Dark Gray", color: "#454754" },
    { label: "Violet", value: "Violet", color: "#6247F5" },
    { label: "Teal", value: "Teal", color: "#0F766E" },
  ];
  const accents: { label: string; value: Appearance["accent"]; color: string }[] = [
    { label: "Violet", value: "Violet", color: "#6247F5" },
    { label: "Blue", value: "Blue", color: "#2775E7" },
    { label: "Green", value: "Green", color: "#18885E" },
    { label: "Yellow", value: "Yellow", color: "#E0B62F" },
  ];
  return (
    <div className="appearance-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="appearance-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Note appearance"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.currentTarget.querySelector('[aria-expanded="true"].custom-select-trigger')) return;
          event.preventDefault();
          onClose();
        }}
      >
        <div className="appearance-drawer-head">
          <div>
            <h2>Appearance</h2>
            <p>Reading preferences and typography settings</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close appearance" autoFocus>
            <X size={18} />
          </button>
        </div>
        <section className="appearance-live-preview">
          <h3>Live Preview</h3>
          <div className="note-surface appearance-preview-sample" style={appearanceStyle(draft)}>
            <p><mark>{highlighted}</mark>{sample.slice(highlighted.length)}</p>
          </div>
        </section>
        <div className="appearance-scroll">
          <div className="drawer-field">
            <span>Preset</span>
            <CustomSelect
              value={presetName ?? ""}
              triggerLabel={presetName ?? "Custom"}
              onChange={(val) => {
                const preset = presets[val];
                if (preset) onChange(preset);
              }}
              viewportMenu
              options={Object.keys(presets).map((name) => ({ value: name, label: name }))}
            />
          </div>
          <ControlGroup title="Text size">
            <div className="drawer-segmented four">
              {([12, 14, 18, 22] as const).map((value) => (
                <button
                  className={draft.size === value ? "active" : ""}
                  key={value}
                  onClick={() => set("size", value)}
                >
                  {value === 12 ? "Small" : value === 14 ? "Medium" : value === 18 ? "Large" : "XL"}
                </button>
              ))}
            </div>
          </ControlGroup>
          <div className="drawer-field-pair">
            <div className="drawer-field">
              <span>Font family</span>
              <CustomSelect
                viewportMenu
                value={draft.font}
                onChange={(val) => set("font", val as Appearance["font"])}
                options={["DM Sans", "Arial", "Georgia"].map((font) => ({ value: font, label: font }))}
              />
            </div>
            <div className="drawer-field">
              <span>Line spacing</span>
              <CustomSelect
                viewportMenu
                value={String(draft.line)}
                onChange={(val) => set("line", Number(val) as Appearance["line"])}
                options={[
                  { value: "1.2", label: "Compact (1.2)" },
                  { value: "1.6", label: "Normal (1.6)" },
                  { value: "1.8", label: "Comfortable (1.8)" },
                ]}
              />
            </div>
          </div>
          <ControlGroup title="Text color">
            <div className="drawer-color-row">
              {textColors.map((item) => (
                <button
                  key={item.value}
                  className={draft.text === item.value ? "active" : ""}
                  onClick={() => set("text", item.value)}
                  title={item.label}
                >
                  <i style={{ background: item.color }} />
                  {item.label}
                </button>
              ))}
            </div>
          </ControlGroup>
          <ControlGroup title="Highlight color">
            <div className="drawer-color-row">
              {accents.map((item) => (
                <button
                  key={item.value}
                  className={draft.accent === item.value ? "active" : ""}
                  onClick={() => set("accent", item.value)}
                  title={item.label}
                >
                  <i style={{ background: item.color }} />
                  {item.label}
                </button>
              ))}
            </div>
          </ControlGroup>
          <ControlGroup title="Reading background">
            <div className="drawer-segmented">
              {[
                ["Light", "Default Light"],
                ["Warm Paper", "Warm Paper"],
                ["Dark", "Dark Mode"],
              ].map(([label, value]) => (
                <button
                  key={value}
                  className={draft.background === value ? "active" : ""}
                  onClick={() => set("background", value as Appearance["background"])}
                >
                  {label}
                </button>
              ))}
            </div>
          </ControlGroup>
          <details className="appearance-advanced">
            <summary>
              <span>More options</span>
              <ChevronDown size={16} />
            </summary>
            <div>
              <ControlGroup title="Paragraph spacing" description={`${draft.paragraph}px`}>
                <input
                  type="range"
                  min="4"
                  max="28"
                  step="4"
                  value={draft.paragraph}
                  onChange={(event) => set("paragraph", Number(event.target.value))}
                />
              </ControlGroup>
              {[
                ["Bold key terms", "boldTerms"],
                ["Show slide timestamps", "timestamps"],
                ["Emphasize exam tips", "examTips"],
                ["Compact mode", "compact"],
              ].map(([label, key]) => (
                <label className="drawer-check" key={key}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={draft[key as keyof Appearance] as boolean}
                    onChange={(event) =>
                      set(key as keyof Appearance, event.target.checked as never)
                    }
                  />
                </label>
              ))}
            </div>
          </details>
        </div>
        <div className="appearance-actions">
          <span className={unsaved ? "unsaved" : "saved"}>
            <i /> {unsaved ? "Unsaved changes" : "Saved locally"}
          </span>
          <Button variant="ghost" icon={RotateCcw} onClick={onReset}>
            Reset to Default
          </Button>
          <Button onClick={onApply} disabled={!unsaved}>
            Apply Changes
          </Button>
        </div>
      </aside>
    </div>
  );
}

export function LinkIcon() {
  return (
    <span className="link-icon" aria-hidden="true">
      ↗
    </span>
  );
}
