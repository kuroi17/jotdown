const COMMON_SHORT_WORDS = new Set([
  "a", "i", "am", "an", "as", "at", "be", "by", "do", "go", "he", "if", "in", "is", "it",
  "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we",
  "all", "and", "any", "are", "but", "can", "did", "for", "get", "got", "had", "has", "her",
  "him", "his", "how", "its", "let", "may", "new", "not", "now", "off", "old", "one", "our",
  "out", "own", "put", "run", "say", "see", "set", "she", "ten", "the", "too", "two", "use",
  "was", "way", "who", "why", "yes", "yet", "you", "per", "sum", "bar", "sub", "sdg",
  "api", "app", "css", "sql", "ui", "ux", "ai", "ml", "db", "id",
]);

const KNOWN_GIBBERISH_PATTERNS: RegExp[] = [
  /\bin\s+de\b/i,
  /\bel\s+(?:cupras|papa)\b/i,
  /\b(?:dimpune|opposel|jpunited|cupras|playmason|topus|liberta|parentitas|champrenade)\b/i,
  /\b(?:voila\s+on|reindeer\s+effectiv|short\s+door|upper\s+tower|mailing\s+female)\b/i,
  /\byo\s+yino\b/i,
  /\bso\?\s*so\?/i,
  /\bpor\./i,
];

const SILENCE_HALLUCINATION_RE =
  /^(?:you(?:\s+you)*|thank\s+you(?:\s+very\s+much|\s+so\s+much|\s+for\s+watching)?|thanks(?:\s+for\s+watching)?|please\s+subscribe|subtitles?\s+by[\s\S]*|amara\s+org[\s\S]*|bye(?:\s+bye)*|okay|ok|oh|uh|um|ah|hmm|mm|yeah|yes|no|so|the)$/i;

export type CaptionQualityResult = {
  isGibberish: boolean;
  score: number;
  reason: string;
};

export function evaluateCaptionQuality(text: string, threshold = 0.45): CaptionQualityResult {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return { isGibberish: true, score: 1, reason: "empty" };
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 4) {
    const hasKnown = KNOWN_GIBBERISH_PATTERNS.some((p) => p.test(cleaned));
    if (hasKnown) {
      return { isGibberish: true, score: 0.75, reason: "known-asr-artifact" };
    }
    const punctCount = (cleaned.match(/[.!?]/g) || []).length;
    if (words.length >= 2 && punctCount >= words.length) {
      return { isGibberish: true, score: 0.65, reason: "fragmented-short" };
    }
    return { isGibberish: false, score: 0.1, reason: "too-short-to-flag" };
  }

  let score = 0;
  const reasons: string[] = [];

  let patternHits = 0;
  for (const pat of KNOWN_GIBBERISH_PATTERNS) {
    if (pat.test(cleaned)) patternHits++;
  }
  if (patternHits > 0) {
    score += Math.min(0.65, patternHits * 0.45);
    reasons.push("asr-artifact");
  }

  const sentences = cleaned
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sentences.length >= 3) {
    const avgWords = words.length / sentences.length;
    if (avgWords <= 3.6) {
      score += 0.55;
      reasons.push(`micro-sentences(${avgWords.toFixed(1)}w)`);
    } else if (avgWords <= 4.6 && sentences.length >= 5) {
      score += 0.35;
      reasons.push(`choppy-sentences(${avgWords.toFixed(1)}w)`);
    }
  }

  const uncertainMarks = (cleaned.match(/[?!]/g) || []).length;
  const uncertainRatio = uncertainMarks / words.length;
  if (words.length >= 6 && uncertainRatio >= 0.14) {
    score += 0.35;
    reasons.push("excessive-question-marks");
  } else if (words.length >= 8 && uncertainRatio >= 0.09) {
    score += 0.2;
    reasons.push("elevated-question-marks");
  }

  let brokenShort = 0;
  for (const rawWord of words) {
    const w = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
    if (!w) continue;
    if (w.length <= 3 && !COMMON_SHORT_WORDS.has(w)) {
      brokenShort++;
    }
  }
  const brokenRatio = brokenShort / words.length;
  if (words.length >= 6 && brokenRatio >= 0.22) {
    score += 0.35;
    reasons.push(`broken-syllables(${Math.round(brokenRatio * 100)}%)`);
  }

  let weirdCaps = 0;
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1];
    if (/[.!?]$/.test(prev)) continue;
    const w = words[i].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
    if (
      w.length >= 3 &&
      /^[A-Z][a-z]+$/.test(w) &&
      !/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|Google|Meet|Flutter|React|Python|Java|English|Filipino|Tagalog|Group|Step|Slide|Table|Data|Analysis|University|Microsoft|GitHub|Firebase|Supabase)$/i.test(
        w,
      )
    ) {
      weirdCaps++;
    }
  }
  if (weirdCaps >= 2 && words.length <= 28) {
    score += 0.25;
    reasons.push(`mid-sentence-caps(${weirdCaps})`);
  }

  const clamped = Math.min(1, Number(score.toFixed(2)));
  return {
    isGibberish: clamped >= threshold,
    score: clamped,
    reason: reasons.join(", ") || "clean",
  };
}

export function cleanWhisperOutput(raw: string): string {
  return (raw || "")
    .replace(/\[(?:BLANK_AUDIO|MUSIC|APPLAUSE|LAUGHTER|INAUDIBLE|SILENCE)\]/gi, " ")
    .replace(/\((?:music|applause|laughter|silence|inaudible|speaking[^)]*)\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isWhisperHallucination(raw: string): boolean {
  const cleaned = cleanWhisperOutput(raw);
  if (!cleaned || cleaned.length < 3 || /^[.\s,?!…\-–—]+$/.test(cleaned)) return true;

  const norm = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!norm || norm.length < 2) return true;
  if (SILENCE_HALLUCINATION_RE.test(norm)) return true;

  const words = norm.split(" ").filter(Boolean);
  if (words.length >= 4 && new Set(words).size / words.length < 0.25) return true;
  return false;
}
