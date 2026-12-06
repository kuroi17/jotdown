import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import AnnotationEditor from "../components/AnnotationEditor";
import { Bookmark, Edit3, X } from "../components/Icons";
import type { HighlightedPassage, Slide } from "../core/domain/lecture";
import type { AnnotationKind, HighlightSelection, SavedAnnotation } from "../core/domain/annotations";
import { AnnotationPreviews, type AnnotationMenuHandler } from "./ReviewAnnotations";
import { captureHighlight, containsPoint, highlightRanges, renderedPassages } from "./transcriptHighlights";

type Point = { x: number; y: number };
type Popup = { point: Point } & (
  | { kind: "menu"; selection: HighlightSelection }
  | { kind: "saved"; keys: string[] }
);

const savedHighlightName = "jotdown-saved-passage";
const draftHighlightName = "jotdown-selected-passage";

function AnnotationPopup({ popup, onClose, children }: {
  popup: Popup;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { x, y } = popup.point;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    element.style.left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)) + "px";
    element.style.top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)) + "px";
  }, [x, y, children]);

  useEffect(() => {
    const closeFromOutside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("pointerdown", closeFromOutside, true);
    document.addEventListener("scroll", closeFromOutside, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeFromOutside, true);
      document.removeEventListener("scroll", closeFromOutside, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  const menu = popup.kind === "menu";
  return createPortal(
    <div
      ref={ref}
      className={"transcript-highlight-overlay transcript-highlight-popup" + (menu ? " transcript-highlight-menu" : "")}
      role={menu ? "group" : "dialog"}
      aria-label={menu ? "Selected text actions" : "Highlighted annotations"}
    >
      {children}
    </div>,
    document.body,
  );
}

export function TranscriptHighlighter({ slide, surface, annotations, target, enabled, onSave, onAnnotationMenu, children }: {
  slide: Slide;
  surface: HighlightedPassage["surface"];
  annotations: SavedAnnotation[];
  target?: { annotationKey?: string };
  enabled: boolean;
  onSave: (kind: AnnotationKind, selection: HighlightSelection, text: string, id: string) => Promise<boolean>;
  onAnnotationMenu?: AnnotationMenuHandler;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const savedRanges = useRef(new Map<string, Range[]>());
  const [popup, setPopup] = useState<Popup | null>(null);
  const [draft, setDraft] = useState<{ kind: AnnotationKind; selection: HighlightSelection; id: string } | null>(null);
  const closePopup = useCallback(() => setPopup(null), []);
  const draftPassage = draft?.selection.highlight ?? (popup?.kind === "menu" ? popup.selection.highlight : undefined);

  useEffect(() => {
    if (!enabled) {
      setPopup(null);
      setDraft(null);
    }
  }, [enabled]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !enabled || typeof Highlight === "undefined" || !CSS.highlights) return;

    function paint() {
      if (!element) return;
      const passages = renderedPassages(element, slide, surface);
      const ranges = new Map<string, Range[]>();
      for (const { key, highlight } of annotations) {
        if (highlight?.surface === surface) ranges.set(key, highlightRanges(highlight, passages));
      }
      savedRanges.current = ranges;
      CSS.highlights.set(savedHighlightName, new Highlight(...Array.from(ranges.values()).flat()));
      const pending = draftPassage ? highlightRanges(draftPassage, passages) : [];
      CSS.highlights.set(draftHighlightName, new Highlight(...pending));
    }

    paint();
    const observer = new MutationObserver(paint);
    observer.observe(element, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["open"] });
    return () => {
      observer.disconnect();
      savedRanges.current.clear();
      CSS.highlights.delete(savedHighlightName);
      CSS.highlights.delete(draftHighlightName);
    };
  }, [annotations, slide, surface, draftPassage, enabled]);

  const targetKey = target?.annotationKey;
  const targetAnnotation = annotations.find(({ key, highlight }) => key === targetKey && highlight?.surface === surface);
  const hasTarget = Boolean(targetAnnotation);
  const targetTranscriptId = targetAnnotation?.transcriptId;
  useEffect(() => {
    if (!targetKey || !hasTarget || !enabled) return;
    let revealFrame = 0;
    const frame = requestAnimationFrame(() => {
      const element = root.current;
      if (!element) return;
      const range = savedRanges.current.get(targetKey)?.[0];
      const source = surface === "raw" && targetTranscriptId
        ? element.querySelector("[data-transcript-id=" + CSS.escape(targetTranscriptId) + "]")
        : undefined;
      const anchor = () => range?.getClientRects()[0] ?? (source || element).getBoundingClientRect();
      const viewport = element.closest<HTMLElement>(".review-notes-content");
      const box = viewport?.getBoundingClientRect();
      const rect = anchor();
      const reveal = () => {
        const { left, top, bottom } = anchor();
        setPopup({ kind: "saved", keys: [targetKey], point: { x: left, y: (range ? bottom : top) + 6 } });
      };
      if (viewport && box && (rect.top < box.top || (range && rect.bottom > box.bottom))) {
        viewport.scrollTop += rect.top - box.top - 16;
        // Let the programmatic scroll settle before opening the scroll-dismissed popup.
        revealFrame = requestAnimationFrame(reveal);
      } else {
        reveal();
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(revealFrame);
    };
  }, [target, targetKey, hasTarget, targetTranscriptId, surface, enabled]);

  function savedKeysAt(event: MouseEvent<HTMLDivElement>) {
    return Array.from(savedRanges.current)
      .filter(([, ranges]) => ranges.some((range) => containsPoint(range, event.clientX, event.clientY)))
      .map(([key]) => key);
  }

  function openSelectionMenu(event: MouseEvent<HTMLDivElement>) {
    if (!enabled) return;
    const selection = window.getSelection();
    const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
    const keyboard = event.clientX === 0 && event.clientY === 0;
    if (!selection || !range || (!keyboard && !containsPoint(range, event.clientX, event.clientY))) {
      if (keyboard || !onAnnotationMenu) return;
      const keys = savedKeysAt(event);
      const annotation = keys.length === 1 && annotations.find(({ key }) => key === keys[0]);
      if (annotation) {
        event.preventDefault();
        closePopup();
        onAnnotationMenu(annotation, event.currentTarget, event);
      } else if (keys.length) {
        event.preventDefault();
        setPopup({ kind: "saved", keys, point: { x: event.clientX, y: event.clientY + 8 } });
      }
      return;
    }
    const picked = captureHighlight(event.currentTarget, slide, surface, range, selection.toString());
    if (!picked) return;
    event.preventDefault();
    const rect = range.getBoundingClientRect();
    setPopup({
      kind: "menu",
      point: { x: keyboard ? rect.left : event.clientX, y: keyboard ? rect.bottom : event.clientY },
      selection: picked,
    });
  }

  function revealHighlight(event: MouseEvent<HTMLDivElement>) {
    if (!enabled || window.getSelection()?.isCollapsed === false) return;
    const keys = savedKeysAt(event);
    if (keys.length) setPopup({ kind: "saved", keys, point: { x: event.clientX, y: event.clientY + 8 } });
  }

  function annotate(kind: AnnotationKind, selection: HighlightSelection) {
    setDraft({ kind, selection, id: crypto.randomUUID() });
    closePopup();
    window.getSelection()?.removeAllRanges();
  }

  const revealed = popup?.kind === "saved"
    ? annotations.filter(({ key }) => popup.keys.includes(key))
    : [];

  return (
    <>
      <div ref={root} onContextMenu={openSelectionMenu} onClick={revealHighlight}>
        {children}
      </div>
      {enabled && popup?.kind === "menu" && (
        <AnnotationPopup popup={popup} onClose={closePopup}>
          <button type="button" onClick={() => annotate("note", popup.selection)} autoFocus>
            <Edit3 size={15} aria-hidden="true" /> Add Note
          </button>
          <button type="button" onClick={() => annotate("bookmark", popup.selection)}>
            <Bookmark size={15} aria-hidden="true" /> Bookmark
          </button>
        </AnnotationPopup>
      )}
      {enabled && popup?.kind === "saved" && revealed.length > 0 && (
        <AnnotationPopup popup={popup} onClose={closePopup}>
          <button type="button" className="transcript-highlight-close" aria-label="Close annotation" onClick={closePopup}>
            <X size={16} aria-hidden="true" />
          </button>
          <AnnotationPreviews annotations={revealed} onMenu={onAnnotationMenu} />
        </AnnotationPopup>
      )}
      {enabled && draft && createPortal(
        <div className="transcript-highlight-overlay">
          <AnnotationEditor
            kind={draft.kind}
            text=""
            passage={draft.selection.highlight.text}
            creating
            onSave={(text) => onSave(draft.kind, draft.selection, text, draft.id)}
            onClose={() => setDraft(null)}
          />
        </div>,
        document.body,
      )}
    </>
  );
}
