import type { Transcript } from "../core/domain/lecture";
import { timestampSeconds, type SavedAnnotation } from "../core/domain/annotations";

export type TranscriptAnnotation = Pick<SavedAnnotation, "key" | "kind" | "text" | "timestamp" | "elapsedMs" | "createdAt" | "transcriptId">;

type AnnotationBreak = { offset: number; annotations: TranscriptAnnotation[] };

function timestampMs(timestamp: string): number | null {
  const seconds = timestampSeconds(timestamp);
  return seconds === null ? null : seconds * 1000;
}

function annotationTime(annotation: TranscriptAnnotation): number | null {
  const { elapsedMs } = annotation;
  return elapsedMs != null && Number.isFinite(elapsedMs) && elapsedMs >= 0
    ? elapsedMs
    : timestampMs(annotation.timestamp);
}

function displayedOffset(segment: Transcript, prefix: string): number | undefined {
  if (!segment.text.startsWith(prefix)) return;
  if (segment.text[prefix.length] && !/\s/u.test(segment.text[prefix.length])) return;
  const displayed = segment.correctedText || segment.text;
  if (prefix === segment.text) return displayed.length;
  if (displayed.startsWith(prefix) && (!displayed[prefix.length] || /\s/u.test(displayed[prefix.length]))) {
    return prefix.length;
  }
  if (!segment.captionCorrections?.length) return;
  let offset = prefix.length;
  for (const correction of segment.captionCorrections) {
    if (correction.offset >= prefix.length) continue;
    if (correction.offset + correction.originalLength > prefix.length) return;
    offset += correction.correctedLength - correction.originalLength;
  }
  return offset > 0 && offset < displayed.length && /\s/u.test(displayed[offset]) ? offset : undefined;
}

function captionOffset(segment: Transcript, time: number): number | undefined {
  if (!segment.captionEvents?.length) return;
  let snapshot = "";
  let atMoment = "";
  let previousTime = -1;
  for (const event of segment.captionEvents) {
    if (!Number.isFinite(event.elapsedMs) || event.elapsedMs < 0 || event.elapsedMs < previousTime ||
        !Number.isInteger(event.from) || event.from < 0 || event.from > snapshot.length ||
        typeof event.text !== "string") return;
    snapshot = snapshot.slice(0, event.from) + event.text;
    previousTime = event.elapsedMs;
    if (event.elapsedMs <= time) atMoment = snapshot;
  }
  if (snapshot !== segment.text) return;
  // Only cut at the end of text actually observed by this moment. If Meet
  // rewrote that prefix later, the edit history may no longer locate it.
  return atMoment ? displayedOffset(segment, atMoment) : 0;
}

function timedBoundary(segment: Transcript, time: number) {
  const events = segment.captionEvents;
  if (!events?.length || time < events[0].elapsedMs || time > events[events.length - 1].elapsedMs) return;
  return captionOffset(segment, time);
}

function placeUnmatchedAnnotations(
  transcript: Transcript[], annotations: TranscriptAnnotation[], breaks: Map<number, AnnotationBreak[]>,
  order: Map<string, number>,
) {
  const paragraphs = transcript.flatMap((segment, index) => {
    const length = (segment.correctedText || segment.text).length;
    if (!length) return [];
    const firstEvent = segment.captionEvents?.[0]?.elapsedMs;
    const start = typeof firstEvent === "number" && Number.isFinite(firstEvent) && firstEvent >= 0
      ? firstEvent : timestampMs(segment.time);
    return [{ segment, index, length, start }];
  });
  if (!paragraphs.length) return annotations;

  for (const annotation of annotations) {
    const time = annotationTime(annotation);
    const linked = paragraphs.find(({ segment }) => segment.id === annotation.transcriptId);
    let exact;
    if (time !== null) {
      const matches = paragraphs.flatMap((paragraph) => {
        const offset = timedBoundary(paragraph.segment, time);
        return offset === undefined ? [] : [{ paragraph, offset }];
      });
      exact = matches.find(({ paragraph }) => paragraph === linked) ?? (matches.length === 1 ? matches[0] : undefined);
    }

    // A paragraph start or a saved link can locate the card without splitting text.
    let before, after;
    if (!exact && !linked && time !== null) {
      for (const paragraph of paragraphs) {
        if (paragraph.start === null) continue;
        if (paragraph.start <= time && (!before || paragraph.start >= before.start)) {
          before = { paragraph, start: paragraph.start };
        } else if (paragraph.start > time && (!after || paragraph.start < after.start)) {
          after = { paragraph, start: paragraph.start };
        }
      }
    }
    const paragraph = exact?.paragraph ?? linked ?? before?.paragraph ?? after?.paragraph ?? paragraphs[paragraphs.length - 1];
    const offset = exact?.offset ?? paragraph.length;
    const entries = breaks.get(paragraph.index) ?? [];
    const next = entries.findIndex((entry) => entry.offset >= offset);
    if (next < 0) entries.push({ offset, annotations: [annotation] });
    else if (entries[next].offset === offset) {
      const group = entries[next].annotations;
      group.push(annotation);
      group.sort((a, b) => order.get(a.key)! - order.get(b.key)!);
    } else entries.splice(next, 0, { offset, annotations: [annotation] });
    breaks.set(paragraph.index, entries);
  }
  return [];
}

export function transcriptBreaks(transcript: Transcript[], annotations: TranscriptAnnotation[]) {
  const starts = transcript.map((segment) => segment.captionEvents?.[0]?.elapsedMs ?? timestampMs(segment.time));
  const sorted = [...annotations].sort((a, b) =>
    ((annotationTime(a) ?? Infinity) - (annotationTime(b) ?? Infinity)) ||
    ((a.createdAt ?? 0) - (b.createdAt ?? 0)));
  const breaks = new Map<number, AnnotationBreak[]>();
  const unplaced: TranscriptAnnotation[] = [];
  let lastParagraph = -1;
  let lastOffset = 0;

  for (const annotation of sorted) {
    const time = annotationTime(annotation);
    if (time === null || !transcript.length) {
      unplaced.push(annotation);
      continue;
    }
    // Keep source order even when caption rows from two speakers overlap.
    let paragraph = 0;
    for (let index = 1; index < starts.length; index++) {
      const start = starts[index];
      if (start !== null && start <= time) paragraph = index;
    }
    const overlapsEarlier = starts.slice(0, paragraph).some((start, index) =>
      start === null || start > time || (transcript[index].captionEvents?.at(-1)?.elapsedMs ?? 0) > time);
    const offset = overlapsEarlier ? undefined : captionOffset(transcript[paragraph], time);
    if (offset === undefined || paragraph < lastParagraph || (paragraph === lastParagraph && offset < lastOffset)) {
      unplaced.push(annotation);
      continue;
    }
    const atParagraph = breaks.get(paragraph) ?? [];
    const previous = atParagraph[atParagraph.length - 1];
    if (previous?.offset === offset) previous.annotations.push(annotation);
    else atParagraph.push({ offset, annotations: [annotation] });
    breaks.set(paragraph, atParagraph);
    lastParagraph = paragraph;
    lastOffset = offset;
  }

  const remaining = unplaced.length
    ? placeUnmatchedAnnotations(transcript, unplaced, breaks, new Map(sorted.map(({ key }, index) => [key, index])))
    : unplaced;
  return { breaks, unplaced: remaining };
}
