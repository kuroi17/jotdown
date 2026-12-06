import type { HighlightedPassage, Slide, Transcript } from "../core/domain/lecture";
import type { HighlightSelection } from "../core/domain/annotations";

type Surface = HighlightedPassage["surface"];
type PassagePart = HighlightedPassage["parts"][number];
type TranscriptSlide = Pick<Slide, "transcript" | "time">;

export type RenderedPassage = {
  element: HTMLElement;
  text: string;
  offset: number;
  transcriptId?: string;
  original?: boolean;
};

export function renderedPassages(root: HTMLElement, slide: TranscriptSlide, surface: Surface): RenderedPassage[] {
  if (surface === "polished") {
    const element = root.querySelector<HTMLElement>('.editable-note[contenteditable="true"]');
    return element ? [{ element, text: element.textContent ?? "", offset: 0 }] : [];
  }
  const segments = new Map(slide.transcript.map((segment) => [segment.id, segment]));
  return Array.from(root.querySelectorAll<HTMLElement>("[data-transcript-id]")).flatMap((element) => {
    const segment = segments.get(element.dataset.transcriptId ?? "");
    const original = element.hasAttribute("data-transcript-original");
    if (!segment || (original && !element.closest("details")?.open)) return [];
    return [{
      element,
      text: original ? segment.text : segment.correctedText || segment.text,
      offset: Number(element.dataset.transcriptOffset ?? 0),
      transcriptId: segment.id,
      original,
    }];
  });
}

function selectedOffset(element: HTMLElement, node: Node, offset: number, fallback: number) {
  if (!element.contains(node)) return fallback;
  const leading = document.createRange();
  leading.selectNodeContents(element);
  leading.setEnd(node, offset);
  return leading.toString().length;
}

function selectedParts(range: Range, passages: RenderedPassage[]): PassagePart[] {
  const selected: { passage: RenderedPassage; start: number; end: number }[] = [];
  for (const passage of passages) {
    const { element, offset, transcriptId, original } = passage;
    if (!range.intersectsNode(element)) continue;
    const start = offset + selectedOffset(element, range.startContainer, range.startOffset, 0);
    const end = offset + selectedOffset(element, range.endContainer, range.endOffset, element.textContent?.length ?? 0);
    if (end <= start) continue;
    const last = selected.at(-1);
    if (last && last.passage.transcriptId === transcriptId && last.passage.original === original && last.end === start) {
      last.end = end;
    } else {
      selected.push({ passage, start, end });
    }
  }
  return selected.flatMap(({ passage, start, end }) => {
    const text = passage.text.slice(start, end);
    if (!text.trim()) return [];
    return [{
      offset: start,
      text,
      before: passage.text.slice(Math.max(0, start - 24), start),
      after: passage.text.slice(end, end + 24),
      transcriptId: passage.transcriptId,
      original: passage.original,
    }];
  });
}

function originalOffset(segment: Transcript, offset: number, original?: boolean) {
  if (original || !segment.correctedText || segment.correctedText === segment.text) return offset;
  if (!segment.captionCorrections?.length) return;
  let difference = 0;
  for (const correction of segment.captionCorrections) {
    const start = correction.offset + difference;
    if (offset < start) break;
    if (offset < start + correction.correctedLength) return correction.offset;
    difference += correction.correctedLength - correction.originalLength;
  }
  return offset - difference;
}

function captionTime(segment: Transcript, offset: number, original?: boolean) {
  const start = originalOffset(segment, offset, original);
  if (start == null || start < 0 || !segment.captionEvents?.length) return;
  const word = /^\s*\S+/.exec(segment.text.slice(start))?.[0];
  if (!word) return;
  const prefix = segment.text.slice(0, start + word.length);
  let snapshot = "";
  let previousTime = -1;
  let firstObserved: number | undefined;
  for (const { elapsedMs, from, text } of segment.captionEvents) {
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs < previousTime ||
        !Number.isInteger(from) || from < 0 || from > snapshot.length || typeof text !== "string") return;
    snapshot = snapshot.slice(0, from) + text;
    previousTime = elapsedMs;
    // Use the first caption update in which the final prefix through this word stayed present.
    firstObserved = snapshot.startsWith(prefix) ? firstObserved ?? elapsedMs : undefined;
  }
  return snapshot === segment.text ? firstObserved : undefined;
}

function uniqueCaptionMatch(transcript: Transcript[], quote: string) {
  const phrase = quote.split(/\s+/).map((word) => word.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&")).join("\\s+");
  const exact = new RegExp("(?<![\\p{L}\\p{N}_])(?=" + phrase + "(?![\\p{L}\\p{N}_]))", "giu");
  let source: { segment: Transcript; offset: number } | undefined;
  for (const segment of transcript) {
    for (const match of (segment.correctedText || segment.text).matchAll(exact)) {
      if (source) return;
      source = { segment, offset: match.index };
    }
  }
  return source;
}

export function containsPoint(range: Range, x: number, y: number) {
  return Array.from(range.getClientRects()).some((rect) =>
    rect.width > 0 && x >= rect.left && x < rect.right && y >= rect.top && y <= rect.bottom,
  );
}

export function captureHighlight(
  root: HTMLElement, slide: TranscriptSlide, surface: Surface, range: Range, selectedText?: string,
): HighlightSelection | undefined {
  if (range.collapsed || !root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
  const parts = selectedParts(range, renderedPassages(root, slide, surface));
  if (!parts.length) return;
  const first = parts[0];
  const text = (surface === "raw" ? parts.map((part) => part.text).join("\n") : selectedText ?? range.toString()).trim();
  if (!text) return;
  const match = surface === "polished" ? uniqueCaptionMatch(slide.transcript, text) : undefined;
  const segment = match?.segment ?? slide.transcript.find(({ id }) => id === first.transcriptId);
  const offset = match?.offset ?? first.offset + (first.text.length - first.text.trimStart().length);
  const elapsedMs = segment && captionTime(segment, offset, first.original);
  const seconds = elapsedMs === undefined ? undefined : Math.floor(elapsedMs / 1000);
  return {
    highlight: { surface, text, parts },
    timestamp: seconds === undefined
      ? segment?.time || slide.time
      : [Math.floor(seconds / 60), seconds % 60].map((value) => String(value).padStart(2, "0")).join(":"),
    elapsedMs,
    transcriptId: segment?.id,
  };
}

function resolveOffset(source: string, { offset, text, before, after }: PassagePart) {
  if (!text) return;
  if (source.slice(offset, offset + text.length) === text &&
      source.slice(Math.max(0, offset - before.length), offset) === before &&
      source.slice(offset + text.length, offset + text.length + after.length) === after) return offset;
  // An exact passage can survive edits or re-polishing. Context disambiguates repeated text.
  const context = before + text + after;
  const contextual = source.indexOf(context);
  if (contextual >= 0 && source.indexOf(context, contextual + 1) < 0) return contextual + before.length;
  const exact = source.indexOf(text);
  if (exact >= 0 && source.indexOf(text, exact + 1) < 0) return exact;
}

function textRange(element: HTMLElement, start: number, end: number) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let cursor = 0;
  let started = false;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const next = cursor + (node.textContent?.length ?? 0);
    if (!started && start < next) {
      range.setStart(node, start - cursor);
      started = true;
    }
    if (started && end <= next) {
      range.setEnd(node, end - cursor);
      return range;
    }
    cursor = next;
  }
}

export function highlightRanges(highlight: HighlightedPassage, passages: RenderedPassage[]) {
  return highlight.parts.flatMap((part) => {
    const matches = passages.filter(({ transcriptId, original }) =>
      transcriptId === part.transcriptId && Boolean(original) === Boolean(part.original),
    );
    const offset = matches.length ? resolveOffset(matches[0].text, part) : undefined;
    if (offset === undefined) return [];
    return matches.flatMap(({ element, offset: portion }) => {
      const start = Math.max(offset - portion, 0);
      const end = Math.min(offset + part.text.length - portion, element.textContent?.length ?? 0);
      const range = end > start ? textRange(element, start, end) : undefined;
      return range ? [range] : [];
    });
  });
}
