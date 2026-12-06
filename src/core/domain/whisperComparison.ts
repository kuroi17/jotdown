import { evaluateCaptionQuality } from "./captionQuality.ts";
import type { CaptionCorrection, Slide, Transcript } from "./lecture.ts";

function captionTokens(text: string) {
  return Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu), (match) => ({
    word: match[0],
    key: match[0].normalize("NFC").toLowerCase().replace(/’/g, "'"),
    offset: match.index ?? 0,
  }));
}

function captionContext(tokens: ReturnType<typeof captionTokens>, index: number) {
  return [
    tokens[index - 2].key,
    tokens[index - 1].key,
    tokens[index + 1].key,
    tokens[index + 2].key,
  ].join(" ");
}

function isSupportedCaptionCorrection(original: string, candidate: string) {
  if (original === candidate || Math.min(original.length, candidate.length) < 4) return false;
  if (!/^\p{L}+$/u.test(original) || !/^\p{L}+$/u.test(candidate)) return false;

  const [shorter, longer] =
    original.length <= candidate.length ? [original, candidate] : [candidate, original];
  if (longer.length - shorter.length > 1) return false;
  let firstDifference = 0;
  while (firstDifference < shorter.length && shorter[firstDifference] === longer[firstDifference]) {
    firstDifference++;
  }
  if (shorter.length === longer.length) {
    return shorter.slice(firstDifference + 1) === longer.slice(firstDifference + 1);
  }
  return shorter.slice(firstDifference) === longer.slice(firstDifference + 1);
}

export function compareMeetCaptions(rawCaptions: Transcript[], whisperText: string): Transcript[] {
  const whisperTokens = captionTokens(whisperText);
  const whisperContexts = new Map<string, ReturnType<typeof captionTokens>[number] | null>();
  for (let i = 2; i < whisperTokens.length - 2; i++) {
    const context = captionContext(whisperTokens, i);
    whisperContexts.set(context, whisperContexts.has(context) ? null : whisperTokens[i]);
  }
  const captionRows = rawCaptions.map((caption) => captionTokens(caption.text));
  const meetContexts = new Map<string, number>();
  for (const tokens of captionRows) {
    for (let i = 2; i < tokens.length - 2; i++) {
      const context = captionContext(tokens, i);
      meetContexts.set(context, (meetContexts.get(context) || 0) + 1);
    }
  }

  return rawCaptions.map((caption, row) => {
    const tokens = captionRows[row];
    let corrected = caption.text;
    const captionCorrections: CaptionCorrection[] = [];
    for (let i = tokens.length - 3; i >= 2; i--) {
      const original = tokens[i];
      const context = captionContext(tokens, i);
      const candidate = whisperContexts.get(context);
      if (
        !candidate ||
        meetContexts.get(context) !== 1 ||
        !isSupportedCaptionCorrection(original.key, candidate.key)
      )
        continue;
      // Leave capitalized names and acronyms as captured.
      if (original.word !== original.key || candidate.word !== candidate.key) continue;
      corrected =
        corrected.slice(0, original.offset) +
        candidate.word +
        corrected.slice(original.offset + original.word.length);
      if (caption.captionEvents?.length) {
        captionCorrections.push({
          offset: original.offset,
          originalLength: original.word.length,
          correctedLength: candidate.word.length,
        });
      }
    }
    const { correctedText: _oldCorrection, captionCorrections: _oldOffsets, ...raw } = caption;
    if (corrected === raw.text) return raw;
    return captionCorrections.length
      ? { ...raw, correctedText: corrected, captionCorrections }
      : { ...raw, correctedText: corrected };
  });
}

export function applyWhisperComparison(slide: Slide, text: string): void {
  const rawCaptions = (slide.transcript || []).filter(
    ({ source }) => source !== "whisper-verified" && source !== "whisper-fallback",
  );
  if (rawCaptions.length > 0) {
    slide.transcript = compareMeetCaptions(rawCaptions, text);
  } else if (!evaluateCaptionQuality(text, 0.5).isGibberish) {
    slide.transcript = [
      {
        id: `whisper-slide-${slide.id}`,
        time: slide.time || "00:00",
        speaker: "Speaker (Audio)",
        text,
        source: "whisper-fallback",
      },
    ];
  }
  slide.whisperCompared = true;
}
