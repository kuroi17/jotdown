import { parseTimeToSec } from "./captureSession.ts";
import { createCapturedSlide } from "./capturedSlides.ts";
import type { CaptionEvent, Lecture, Slide, Transcript } from "./lecture.ts";

export type CapturedCaption = {
  id: string;
  time?: string;
  speaker?: string;
  avatarUrl?: string | null;
  text: string;
  captionEvents?: CaptionEvent[];
};

export function countLectureWords(lecture: Lecture | undefined | null): number {
  if (!lecture || !Array.isArray(lecture.slides)) return 0;
  let total = 0;
  for (const slide of lecture.slides) {
    if (!Array.isArray(slide.transcript)) continue;
    for (const segment of slide.transcript) {
      total += (segment.text || "").trim().split(/\s+/).filter(Boolean).length;
    }
  }
  return total;
}

export function applyCapturedCaption(
  lecture: Lecture,
  slideId: string | null | undefined,
  caption: CapturedCaption,
): void {
  if (lecture.slides.length === 0) {
    // Captions can reach the worker before the first slide image does.
    lecture.slides.push(createCapturedSlide(lecture.id, 1, { time: caption.time }));
    lecture.slideCount = 1;
  }

  const requestedIndex = slideId ? lecture.slides.findIndex((slide) => slide.id === slideId) : -1;
  const targetIndex = requestedIndex >= 0 ? requestedIndex : lecture.slides.length - 1;
  const targetSlide = lecture.slides[targetIndex];
  const captionEvents = Array.isArray(caption.captionEvents) ? caption.captionEvents : undefined;
  const existingIndex = targetSlide.transcript.findIndex((segment) => segment.id === caption.id);

  if (existingIndex >= 0) {
    const existing = targetSlide.transcript[existingIndex];
    const updated = updateCaption(existing, caption, captionEvents);
    targetSlide.transcript[existingIndex] = updated;
    if (updated.text !== existing.text) targetSlide.whisperCompared = false;
  } else {
    targetSlide.whisperCompared = false;
    if (captionEvents?.length || !distributeDelayedCaption(lecture.slides, targetIndex, caption)) {
      appendCaption(targetSlide, caption, captionEvents);
    }
  }

  if (
    lecture.instructor === "Google Meet" &&
    caption.speaker &&
    caption.speaker !== "Speaker" &&
    caption.speaker.toLowerCase() !== "you"
  ) {
    lecture.instructor = caption.speaker;
  }
  if (caption.time && parseTimeToSec(caption.time) >= parseTimeToSec(lecture.duration)) {
    lecture.duration = caption.time;
  }
}

function updateCaption(
  existing: Transcript,
  caption: CapturedCaption,
  captionEvents?: CaptionEvent[],
): Transcript {
  let text = caption.text;
  if (typeof existing._splitOffset === "number" && text.length > existing._splitOffset) {
    text =
      text
        .slice(existing._splitOffset)
        .replace(/^[\s.,;:!?–—-]+/, "")
        .trim() || existing.text;
  }
  // Keep the full caption when a much shorter interim update would overwrite it.
  if (text.length < (existing.text || "").length * 0.5 && !existing.text.endsWith(text)) {
    text = existing.text;
  }
  const sameText = text === existing.text;
  const useNewEvents =
    captionEvents?.length && text === caption.text && existing._splitOffset === undefined;
  return {
    ...existing,
    speaker: caption.speaker || existing.speaker,
    avatarUrl: caption.avatarUrl || existing.avatarUrl || null,
    text,
    captionEvents: useNewEvents ? captionEvents : sameText ? existing.captionEvents : undefined,
    correctedText: sameText ? existing.correctedText : undefined,
    captionCorrections: sameText ? existing.captionCorrections : undefined,
  };
}

function distributeDelayedCaption(
  slides: Slide[],
  targetIndex: number,
  caption: CapturedCaption,
): boolean {
  const target = slides[targetIndex];
  if (caption.text.length < 120 || target.transcript.length > 0) return false;

  let firstEmptyIndex = targetIndex;
  while (
    firstEmptyIndex > 0 &&
    Array.isArray(slides[firstEmptyIndex - 1].transcript) &&
    slides[firstEmptyIndex - 1].transcript.length === 0
  ) {
    firstEmptyIndex--;
  }
  if (firstEmptyIndex === targetIndex) return false;

  const sentences = caption.text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean);
  if (sentences.length < 2) return false;

  // Untimed batches can span empty slides when the browser delays caption updates.
  const span = slides.slice(firstEmptyIndex, targetIndex + 1);
  const end = Math.max(parseTimeToSec(caption.time), parseTimeToSec(target.time) + 5);
  const weights = span.map((slide, index) => {
    const next = index + 1 < span.length ? parseTimeToSec(span[index + 1].time) : end;
    return Math.max(4, next - parseTimeToSec(slide.time));
  });
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);

  let cursor = 0;
  let splitOffset = 0;
  for (const [index, slide] of span.entries()) {
    const remainingSlides = span.length - index;
    const remainingSentences = sentences.length - cursor;
    if (remainingSentences === 0) break;

    let take = remainingSentences;
    if (remainingSlides > 1) {
      const weighted = Math.max(1, Math.round((weights[index] / totalWeight) * sentences.length));
      take = Math.min(weighted, Math.max(1, remainingSentences - remainingSlides + 1));
    }

    const text = sentences
      .slice(cursor, cursor + take)
      .join(" ")
      .trim();
    cursor += take;
    const last = remainingSlides === 1;
    slide.transcript.push({
      id: last ? caption.id : `${caption.id}-p${index + 1}`,
      time: slide.time || caption.time || "00:00",
      speaker: caption.speaker || "Speaker",
      avatarUrl: caption.avatarUrl || null,
      text,
      ...(last ? { _splitOffset: splitOffset } : {}),
    });
    splitOffset += text.length + 1;
  }
  return true;
}

function appendCaption(
  slide: Slide,
  caption: CapturedCaption,
  captionEvents?: CaptionEvent[],
): void {
  const last = slide.transcript[slide.transcript.length - 1];
  const speaker = caption.speaker || "Speaker";
  if (
    last &&
    !captionEvents?.length &&
    !last.captionEvents?.length &&
    last.speaker === speaker &&
    (last.text === caption.text ||
      last.text.endsWith(caption.text) ||
      caption.text.startsWith(last.text))
  ) {
    if (caption.text.length > last.text.length) {
      last.text = caption.text;
      delete last.correctedText;
      delete last.captionCorrections;
    }
    if (caption.avatarUrl && !last.avatarUrl) last.avatarUrl = caption.avatarUrl;
    return;
  }

  const time =
    captionEvents?.length || parseTimeToSec(caption.time) >= parseTimeToSec(slide.time)
      ? caption.time || slide.time || "00:00"
      : slide.time || caption.time || "00:00";
  slide.transcript.push({
    id: caption.id,
    time,
    speaker,
    avatarUrl: caption.avatarUrl || null,
    text: caption.text,
    captionEvents,
  });
}
