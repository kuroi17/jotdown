import { useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { HighlightedPassage, Slide } from "../core/domain/lecture";
import type { AnnotationKind, HighlightSelection } from "../core/domain/annotations";
import { ReviewTranscript } from "./ReviewTranscript";
import type { TranscriptAnnotation } from "./transcriptTiming";
import layoutStyles from "./transcript-layout.css?inline";
import { CustomSelect } from "../components/DashboardPrimitives";
import { showAnnotationActions, showAnnotationMenu } from "../components/AnnotationActions";
import { captureHighlight, containsPoint, highlightRanges, renderedPassages } from "./transcriptHighlights";

export { showAnnotationActions };

type LiveAnnotation = TranscriptAnnotation & { id: string; highlight?: HighlightedPassage };
type LiveSlide = Pick<Slide, "id" | "time" | "transcript">;
type LiveTranscriptProps = {
  slide?: LiveSlide;
  annotations: LiveAnnotation[];
  emptyContent: string;
  onAction: (annotation: LiveAnnotation, action: "open" | "edit" | "delete") => void;
  onCreate: (kind: AnnotationKind, selection: HighlightSelection) => void;
};

const liveHighlightName = "jotdown-live-passage";

function selectedRange(container: HTMLElement): Range | undefined {
  const doc = container.ownerDocument;
  const scope = container.getRootNode();
  const selection = doc.getSelection();
  const isInPreview = (range: AbstractRange) =>
    !range.collapsed && container.contains(range.startContainer) && container.contains(range.endContainer);
  if (scope instanceof ShadowRoot) {
    const [composed] = selection?.getComposedRanges?.({ shadowRoots: [scope] }) ?? [];
    if (composed && isInPreview(composed)) {
      const range = doc.createRange();
      range.setStart(composed.startContainer, composed.startOffset);
      range.setEnd(composed.endContainer, composed.endOffset);
      return range;
    }
    // Earlier Chromium builds expose the shadow selection directly.
    const local = (scope as ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.();
    if (local?.rangeCount) {
      const range = local.getRangeAt(0);
      if (isInPreview(range)) return range;
    }
  }
  if (selection?.rangeCount) {
    const range = selection.getRangeAt(0);
    if (isInPreview(range)) return range;
  }
}

function LiveTranscript({ slide, annotations, emptyContent, onAction, onCreate }: LiveTranscriptProps) {
  const root = useRef<HTMLDivElement>(null);
  const marks = useRef<{ entry: LiveAnnotation; ranges: Range[] }[]>([]);
  const entries = new Map(annotations.map((annotation) => [annotation.key, annotation]));

  useLayoutEffect(() => {
    if (!root.current || !slide || typeof Highlight === "undefined" || !CSS.highlights) return;
    const passages = renderedPassages(root.current, slide, "raw");
    marks.current = annotations.flatMap((entry) =>
      entry.highlight?.surface === "raw" ? [{ entry, ranges: highlightRanges(entry.highlight, passages) }] : [],
    );
    CSS.highlights.set(liveHighlightName, new Highlight(...marks.current.flatMap(({ ranges }) => ranges)));
    return () => {
      marks.current = [];
      CSS.highlights.delete(liveHighlightName);
    };
  }, [slide, annotations]);

  const markedEntryAt = (x: number, y: number) =>
    marks.current.find(({ ranges }) => ranges.some((range) => containsPoint(range, x, y)))?.entry;

  return (
    <div
      ref={root}
      onContextMenu={(event) => {
        const anchor = event.currentTarget;
        const range = slide && selectedRange(anchor);
        const keyboard = event.clientX === 0 && event.clientY === 0;
        if (slide && range && (keyboard || containsPoint(range, event.clientX, event.clientY))) {
          const selection = captureHighlight(anchor, slide, "raw", range);
          if (!selection) return;
          event.preventDefault();
          const start = (kind: AnnotationKind) => {
            anchor.ownerDocument.getSelection()?.removeAllRanges();
            onCreate(kind, selection);
          };
          showAnnotationMenu(anchor, event, [["Add Note", () => start("note")], ["Bookmark", () => start("bookmark")]]);
        } else {
          const entry = markedEntryAt(event.clientX, event.clientY);
          if (!entry) return;
          event.preventDefault();
          showAnnotationActions(anchor, event, () => onAction(entry, "edit"), () => onAction(entry, "delete"));
        }
      }}
      onClick={(event) => {
        if (selectedRange(event.currentTarget) || !(event.target as HTMLElement).closest("[data-transcript-text]")) return;
        const entry = markedEntryAt(event.clientX, event.clientY);
        if (entry) onAction(entry, "open");
      }}
    >
      <ReviewTranscript
        transcript={slide?.transcript ?? []}
        annotations={annotations.filter((entry) => !entry.highlight)}
        emptyContent={emptyContent}
        showTimestamps
        preview
        onOpenAnnotation={({ key }) => {
          const entry = entries.get(key);
          if (entry) onAction(entry, "open");
        }}
        onAnnotationMenu={({ key }, anchor, point) => {
          const entry = entries.get(key);
          if (entry) showAnnotationActions(anchor, point, () => onAction(entry, "edit"), () => onAction(entry, "delete"));
        }}
      />
    </div>
  );
}

export function mountLiveTranscript(container: HTMLElement) {
  const scope = container.getRootNode();
  if (scope instanceof ShadowRoot && !scope.querySelector("[data-transcript-layout]")) {
    const style = document.createElement("style");
    style.setAttribute("data-transcript-layout", "");
    style.textContent = layoutStyles;
    scope.append(style);
  }
  const root = createRoot(container);
  const doc = container.ownerDocument;
  let pending: LiveTranscriptProps | undefined;
  let renderedSlideId: string | undefined;
  function renderPending() {
    if (!pending) return;
    // Keep the selected DOM text stable while captions continue to be captured.
    if (pending.slide && pending.slide.id === renderedSlideId && selectedRange(container)) return;
    renderedSlideId = pending.slide?.id;
    root.render(<LiveTranscript key={renderedSlideId} {...pending} />);
    pending = undefined;
  }
  doc.addEventListener("selectionchange", renderPending);
  return {
    render(props: LiveTranscriptProps) {
      pending = props;
      renderPending();
    },
    dispose() {
      doc.removeEventListener("selectionchange", renderPending);
      pending = undefined;
      root.unmount();
    },
  };
}

export function mountLiveSlideJump(container: HTMLElement) {
  const root = createRoot(container);
  return {
    render(slideNumbers: number[], index: number, onSelect: (index: number) => void) {
      root.render(
        <CustomSelect
          triggerLabel="Jump to Slide"
          disabled={!slideNumbers.length}
          value={String(index)}
          options={slideNumbers.map((number, index) => ({ label: `Slide ${number}`, value: String(index) }))}
          onChange={(value) => onSelect(Number(value))}
        />,
      );
    },
    dispose: () => root.unmount(),
  };
}
