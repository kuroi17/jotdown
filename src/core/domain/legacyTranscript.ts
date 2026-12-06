import type { Lecture } from "./lecture.ts";

function normToken(w: string): string {
  return (w || "").toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

function collapseTranscriptStutterLoops(text: string): string {
  const words = (text || "").trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return (text || "").trim();

  const out: string[] = [];
  let runLen = 0;
  for (const w of words) {
    const nw = normToken(w);
    if (out.length > 0 && nw && nw === normToken(out[out.length - 1])) {
      runLen++;
      if (runLen >= 1 && nw.length >= 3) continue;
      if (runLen >= 2) continue;
    } else {
      runLen = 0;
    }
    out.push(w);
  }

  let current = out;
  for (const n of [2, 3, 4]) {
    if (current.length < n * 3) continue;
    const cleaned: string[] = [];
    let i = 0;
    while (i < current.length) {
      if (i + n * 3 <= current.length) {
        let repeat = true;
        for (let j = 0; j < n; j++) {
          const w0 = normToken(current[i + j]);
          const w1 = normToken(current[i + n + j]);
          const w2 = normToken(current[i + 2 * n + j]);
          if (!w0 || w0 !== w1 || w0 !== w2) {
            repeat = false;
            break;
          }
        }
        if (repeat) {
          for (let j = 0; j < n; j++) cleaned.push(current[i + j]);
          const pattern = current.slice(i, i + n).map(normToken);
          i += n;
          while (i + n <= current.length) {
            let matchNext = true;
            for (let j = 0; j < n; j++) {
              if (normToken(current[i + j]) !== pattern[j]) {
                matchNext = false;
                break;
              }
            }
            if (matchNext) i += n;
            else break;
          }
          continue;
        }
      }
      cleaned.push(current[i]);
      i++;
    }
    current = cleaned;
  }

  return current.join(" ");
}

function sanitizeSlideWords(
  words: string[],
  priorNgrams: Set<string>,
  ngramSize = 6,
): string[] {
  if (words.length < ngramSize) return words;
  const normed = words.map(normToken);

  // 1. Excised spans that match 6-grams already spoken on earlier slides
  const keep = new Array<boolean>(words.length).fill(true);
  if (priorNgrams.size > 0) {
    for (let i = 0; i <= words.length - ngramSize; i++) {
      let valid = true;
      const parts: string[] = [];
      for (let j = 0; j < ngramSize; j++) {
        if (!normed[i + j]) {
          valid = false;
          break;
        }
        parts.push(normed[i + j]);
      }
      if (valid && priorNgrams.has(parts.join(" "))) {
        for (let j = i; j < i + ngramSize; j++) keep[j] = false;
      }
    }
  }

  // Bridge tiny 1-5 word islands of keep=true surrounded by keep=false (minor ASR edits inside leaked blocks)
  let idx = 0;
  while (idx < keep.length) {
    if (keep[idx]) {
      let end = idx;
      while (end < keep.length && keep[end]) end++;
      const islandLen = end - idx;
      const leftFalse = idx > 0 && !keep[idx - 1];
      const rightFalse = end < keep.length && !keep[end];
      if (leftFalse && rightFalse && islandLen <= 5) {
        for (let k = idx; k < end; k++) keep[k] = false;
      }
      idx = end;
    } else {
      idx++;
    }
  }

  const chunks: string[][] = [];
  let cur: string[] = [];
  for (let i = 0; i < words.length; i++) {
    if (keep[i]) {
      cur.push(words[i]);
    } else if (cur.length > 0) {
      chunks.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) chunks.push(cur);
  if (chunks.length === 0) return [];

  // 2. Drop earlier partial snapshot chunks that are superseded by a later chunk sharing a 5-gram
  const chunkNgrams: Set<string>[] = chunks.map((c) => {
    const cn = c.map(normToken);
    const set = new Set<string>();
    for (let i = 0; i <= cn.length - 5; i++) {
      const slice = cn.slice(i, i + 5);
      if (slice.every(Boolean)) set.add(slice.join(" "));
    }
    return set;
  });

  const finalChunks: string[][] = [];
  for (let i = 0; i < chunks.length; i++) {
    const ngs = chunkNgrams[i];
    if (ngs.size === 0) {
      if (chunks.slice(i + 1).some((later) => later.length >= 8)) continue;
      finalChunks.push(chunks[i]);
      continue;
    }
    let superseded = false;
    for (let later = i + 1; later < chunks.length; later++) {
      const laterSet = chunkNgrams[later];
      for (const g of ngs) {
        if (laterSet.has(g)) {
          superseded = true;
          break;
        }
      }
      if (superseded) break;
    }
    if (!superseded) finalChunks.push(chunks[i]);
  }

  const merged = finalChunks.flat();

  // 3. Collapse any remaining large within-chunk backward-splice restart loop (10-word exact repeat >= 35 words apart)
  const mNorm = merged.map(normToken);
  const result: string[] = [];
  let p = 0;
  const anchorLen = 10;
  while (p < merged.length) {
    if (p + anchorLen <= merged.length) {
      const anchorSlice = mNorm.slice(p, p + anchorLen);
      if (anchorSlice.every(Boolean)) {
        const anchorKey = anchorSlice.join(" ");
        let lastPos = -1;
        for (let j = merged.length - anchorLen; j >= p + 35; j--) {
          if (mNorm.slice(j, j + anchorLen).join(" ") === anchorKey) {
            lastPos = j;
            break;
          }
        }
        if (lastPos !== -1) {
          p = lastPos;
        }
      }
    }
    result.push(merged[p]);
    p++;
  }

  return result;
}

export function sanitizeLectureTranscripts(lecture: Lecture): {
  lecture: Lecture;
  changed: boolean;
} {
  if (!lecture || !Array.isArray(lecture.slides) || lecture.slides.length === 0) {
    return { lecture, changed: false };
  }

  let changed = false;
  const priorNgrams = new Set<string>();
  const ngramSize = 6;

  const nextSlides = lecture.slides.map((slide) => {
    if (!Array.isArray(slide.transcript) || slide.transcript.length === 0) {
      return slide;
    }

    let slideChanged = false;
    const nextTranscript: typeof slide.transcript = [];
    for (const seg of slide.transcript) {
      // Caption events are edits against the stored text. Capture already cleans these
      // revisions before timing them, so legacy cleanup must leave their text intact.
      const hasCaptionEvents = Boolean(seg.captionEvents?.length);
      const collapsed = hasCaptionEvents ? seg.text : collapseTranscriptStutterLoops(seg.text || "");
      const rawWords = collapsed.split(/\s+/).filter(Boolean);
      const cleanWords =
        !hasCaptionEvents && rawWords.length >= 30
          ? sanitizeSlideWords(rawWords, priorNgrams, ngramSize)
          : rawWords;
      const cleanText = hasCaptionEvents ? seg.text : cleanWords
        .join(" ")
        .replace(/^[\s.,;:!?–—-]+/, "")
        .trim();

      if (cleanText !== (seg.text || "").trim()) {
        slideChanged = true;
      }

      if (cleanText) {
        const prevSeg = nextTranscript[nextTranscript.length - 1];
        if (
          prevSeg &&
          !hasCaptionEvents &&
          !prevSeg.captionEvents?.length &&
          prevSeg.speaker === seg.speaker &&
          (prevSeg.text === cleanText ||
            prevSeg.text.endsWith(cleanText) ||
            cleanText.startsWith(prevSeg.text))
        ) {
          prevSeg.text = cleanText.length > prevSeg.text.length ? cleanText : prevSeg.text;
          slideChanged = true;
        } else {
          nextTranscript.push({ ...seg, text: cleanText });
        }
      } else {
        slideChanged = true;
      }

      const normed = cleanWords.map(normToken);
      for (let i = 0; i <= normed.length - ngramSize; i++) {
        const slice = normed.slice(i, i + ngramSize);
        if (slice.every(Boolean)) {
          priorNgrams.add(slice.join(" "));
        }
      }
    }

    if (slideChanged) changed = true;
    return slideChanged ? { ...slide, transcript: nextTranscript } : slide;
  });

  if (!changed) return { lecture, changed: false };
  return {
    lecture: { ...lecture, slides: nextSlides },
    changed: true,
  };
}
