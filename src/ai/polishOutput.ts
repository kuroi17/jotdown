import type { SlidePolishContext } from "./polishPrompt.ts";

export function formatShortOrTransitionSlide(
  cleanedText: string,
  req: SlidePolishContext,
): string {
  const lower = cleanedText.toLowerCase();
  const customSlideTitle =
    req.slideTitle && !/^Slide \d+$/i.test(req.slideTitle.trim()) ? req.slideTitle.trim() : "";

  let heading = customSlideTitle || `Slide ${req.slideNumber} Note`;
  let summary = cleanedText.replace(/^[\s.,;:!?–—-]+/, "").trim();
  if (summary) {
    summary = summary.charAt(0).toUpperCase() + summary.slice(1);
    if (!/[.!?]$/.test(summary)) summary += ".";
  }

  if (/\b(offboarding|wrapping up|agenda)\b/.test(lower)) {
    heading = customSlideTitle || "Agenda & Offboarding Transition";
    summary = `Transitioning to the next agenda section (${cleanedText.replace(/[.!?]+$/, "")}).`;
  } else if (/\b(toast and jam|feelings|peelings)\b/.test(lower)) {
    heading = customSlideTitle || "Reflection Activity Transition";
    summary = `Proceeding to the reflection and gratitude activity (${cleanedText.replace(/[.!?]+$/, "")}).`;
  } else if (/\b(camera|cameras|picture|photo|smile)\b/.test(lower)) {
    heading = customSlideTitle || "Group Photo & Camera Session";
    summary = `Participants were invited to open their cameras for the session group photo (${cleanedText.replace(/[.!?]+$/, "")}).`;
  } else if (/\b(proceed|next part)\b/.test(lower)) {
    heading = customSlideTitle || "Session Transition";
    summary = `Moving forward to the next part of the session (${cleanedText.replace(/[.!?]+$/, "")}).`;
  }

  return `### ${heading}\n${summary}`;
}

// Generic meta-words allowed in summaries without requiring verbatim appearance in the transcript
const ALLOWED_META_WORDS = new Set([
  "speaker",
  "host",
  "presenter",
  "author",
  "discusses",
  "discussed",
  "mentions",
  "mentioned",
  "highlights",
  "highlighted",
  "emphasizes",
  "emphasized",
  "explains",
  "explained",
  "outlines",
  "outlined",
  "summarizes",
  "summary",
  "overview",
  "session",
  "meeting",
  "lecture",
  "participants",
  "attendees",
  "members",
  "students",
  "fellows",
  "graduates",
  "cohort",
  "group",
  "activity",
  "transition",
  "section",
  "point",
  "points",
  "topic",
  "title",
  "note",
  "notes",
  "important",
  "importance",
  "expresses",
  "expressed",
  "gratitude",
  "appreciation",
  "encourages",
  "encouraged",
  "asked",
  "invited",
  "shared",
  "sharing",
  "reflection",
  "reflections",
  "review",
  "update",
  "updates",
  "final",
  "process",
  "program",
  "progress",
  "completion",
  "required",
  "requirements",
  "submission",
  "submissions",
]);

// Known hallucination trigger terms that must NEVER appear in output unless verbatim in the source transcript
const HALLUCINATION_BLOCKLIST = [
  "tutankmose",
  "tutankhamun",
  "pharaoh",
  "2000 bc",
  "agriculture",
  "dslr",
  "mirrorless",
  "macro",
  "electronic industries",
  "may 15, 2024",
  "2024",
  "procrastination",
  "instagram",
  "poetry recitation",
  "pakistan",
  "middle east",
  "high-capacity intelligent",
  "no acronym",
];

function buildExtractiveFallback(
  cleanedTranscript: string,
  req: SlidePolishContext,
): string {
  const customTitle =
    req.slideTitle && !/^Slide \d+$/i.test(req.slideTitle.trim())
      ? req.slideTitle.trim()
      : req.lectureTitle
        ? `${req.lectureTitle} — Slide ${req.slideNumber}`
        : `Slide ${req.slideNumber} Summary`;

  const sentences = cleanedTranscript
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 5);

  if (sentences.length <= 1) {
    return formatShortOrTransitionSlide(cleanedTranscript, req);
  }

  const lead = sentences[0].endsWith(".") ? sentences[0] : `${sentences[0]}.`;
  const bullets = sentences.slice(1, 4).map((s) => `- ${s.endsWith(".") ? s : `${s}.`}`);
  return [`### ${customTitle}`, lead, ...bullets].join("\n");
}

function cleanLatexFormatting(text: string): string {
  return (text || "")
    .replace(/\\text\{([^}]*)\}/g, "$1")
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1) / ($2)")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·")
    .replace(/\\div/g, "÷")
    .replace(/\\pm/g, "±")
    .replace(/\\leq/g, "≤")
    .replace(/\\geq/g, "≥")
    .replace(/\\neq/g, "≠")
    .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, "$1")
    .replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, "$1");
}

function isTaglishTranscript(text: string): boolean {
  const matches = (text || "").match(
    /\b(?:natin|niyo|tayo|yung|iyung|kasi|para|kapag|ngayon|naman|dito|doon|kung|paano|meron|wala|ganoon|pwede|dapat|hindi|siya|sila|nila|mga|po|ang|ng|ay|sa)\b/gi,
  );
  return Boolean(matches && matches.length >= 2);
}

export function verifyAndCleanModelOutput(
  rawMarkdown: string,
  cleanedTranscript: string,
  req: SlidePolishContext,
): string {
  // Ground STRICTLY against this slide's own spoken transcript + title (NEVER previousSummary!)
  const sourceCorpus = `${req.lectureTitle || ""} ${req.slideTitle || ""} ${cleanedTranscript}`.toLowerCase();
  const taglish = isTaglishTranscript(cleanedTranscript);
  const sourceWords = new Set(
    sourceCorpus
      .split(/[^a-z0-9]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3),
  );
  const sourceStems = new Set(
    Array.from(sourceWords)
      .filter((w) => w.length >= 4)
      .map((w) => w.slice(0, 4)),
  );

  const lines = trimIncompleteTail(cleanLatexFormatting(rawMarkdown))
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const validLines: string[] = [];
  const seenLineKeys = new Set<string>();
  let headingLine = "";
  let groundedBodyCount = 0;

  for (const line of lines) {
    const lowerLine = line.toLowerCase();

    if (
      /^(?:#{1,4}\s*)?(?:summary(?:\s*&\s*key\s*points)?|key\s*points?|the\s*key\s*points?|takeaway(?:\s+sentence)?|factual\s+bullet\s+points?|bullet\s+points?|topic\s+title|topic\s+summary|introduction|overview|action\s*(?:items|steps)|focus\s*areas|purpose|next\s*steps|additional\s*information|note|notes|conclusion|study\s*notes|concise\s+heading|(?:learning\s+)?objectives?|(?:topic\s+)?(?:sub)+topics?)\s*:?\s*$/i.test(
        line,
      ) ||
      /^(?:#{1,4}\s*)?(?:topic\s+)?(?:sub){2,}topics?\b/i.test(line) ||
      /^(?:#{1,4}\s*)?slide\s+\d+\s*[|:—–-]/i.test(line) ||
      /^one\s+clear\s+summary\s+sentence\.?$/i.test(line) ||
      /<\s*(?:short\s+topic\s+title|topic\s+title|title|1\s+concise[^<>]*|key\s+point|concise\s+fact)\s*>/i.test(
        line,
      )
    ) {
      continue;
    }

    let blocked = false;
    for (const term of HALLUCINATION_BLOCKLIST) {
      if (lowerLine.includes(term) && !sourceCorpus.includes(term)) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    // Block any 4-digit year (e.g. 2024, 1998) that wasn't mentioned in the transcript or lecture title
    const yearsInLine = lowerLine.match(/\b(?:19\d\d|20\d\d)\b/g) || [];
    if (yearsInLine.some((yr) => !sourceCorpus.includes(yr))) {
      continue;
    }

    if (
      /^#{1,4}\s+/.test(line) ||
      /^(?:topic\s+title|title|topic)\s*:\s*/i.test(line) ||
      (!/^[-*•]/.test(line) && /^key\s+point\s*:\s*/i.test(line))
    ) {
      if (!headingLine) {
        const cleanHeading = line
          .replace(/^#{1,4}\s+/, "")
          .replace(/^(?:topic\s+title|title|topic|key\s+point)\s*:\s*/i, "")
          .replace(/\*\*/g, "")
          .trim();
        if (cleanHeading && cleanHeading.length <= 75) {
          headingLine = `### ${cleanHeading}`;
        }
      }
      continue;
    }

    const cleanedBodyLine = line
      .replace(
        /^(?:summary|takeaway(?:\s+sentence)?|topic\s+summary|introduction|(?:learning\s+)?objectives?|(?:topic\s+)?(?:sub)+topics?)\s*:\s*/i,
        "",
      )
      .trim();
    if (!cleanedBodyLine) continue;

    const dedupSignature = cleanedBodyLine
      .toLowerCase()
      .replace(/^[-*•]\s*/, "")
      .replace(/\*\*/g, "")
      .replace(/[^a-z0-9\s]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!dedupSignature || dedupSignature.length < 6 || seenLineKeys.has(dedupSignature)) {
      continue;
    }

    // Reject bare title-case fragment lines from outline loops (e.g., "Arrays as Objects", "Using Variables")
    const isBulletLine = /^[-*•]\s+/.test(cleanedBodyLine);
    const plainWordCount = dedupSignature.split(/\s+/).filter(Boolean).length;
    if (!isBulletLine && plainWordCount <= 5 && !/[.!?]$/.test(cleanedBodyLine)) {
      continue;
    }

    // Block invented acronym expansions like "High-Capacity Intelligent Devices (HCI)" when those words were never spoken
    const acronymExpansion = line.match(/([A-Z][a-zA-Z-]+(?:\s+[A-Z][a-zA-Z-]+){1,4})\s*\(([A-Z]{2,5})\)/);
    if (acronymExpansion) {
      const expandedWords = acronymExpansion[1]
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const anyWordInSource = expandedWords.some((w) => sourceCorpus.includes(w.slice(0, 5)));
      if (expandedWords.length >= 2 && !anyWordInSource) {
        continue;
      }
    }

    // 5. Lexical Grounding Check: enforce grounding even on short 1-2 token lines so small models
    // cannot slip in fabricated fragments, while keeping Taglish->English translation permissive.
    const tokens = dedupSignature.split(/\s+/).filter((w) => w.length >= 4 && !ALLOWED_META_WORDS.has(w));
    if (tokens.length >= 1) {
      let matched = 0;
      for (const t of tokens) {
        if (sourceWords.has(t) || sourceStems.has(t.slice(0, 4)) || sourceCorpus.includes(t.slice(0, 5))) {
          matched++;
        }
      }
      const overlapRatio = matched / tokens.length;
      if (tokens.length < 3 ? matched === 0 : taglish ? matched === 0 : overlapRatio < 0.25) {
        continue;
      }
    }

    seenLineKeys.add(dedupSignature);
    validLines.push(cleanedBodyLine);
    groundedBodyCount++;
    if (validLines.length >= 5) break;
  }

  if (groundedBodyCount === 0) {
    return buildExtractiveFallback(cleanedTranscript, req);
  }

  if (!headingLine) {
    const fallbackTitle =
      req.slideTitle && !/^Slide \d+$/i.test(req.slideTitle.trim())
        ? req.slideTitle.trim()
        : `Slide ${req.slideNumber} Notes`;
    headingLine = `### ${fallbackTitle}`;
  }

  return [headingLine, ...validLines].join("\n");
}

function trimIncompleteTail(markdown: string): string {
  const lines = markdown.trim().split("\n");
  if (lines.length <= 1) return markdown.trim();
  const last = lines[lines.length - 1].trim();
  // If the last line was cut off mid-word/phrase (no terminal punctuation and not a short heading)
  if (last && !/^#{1,4}\s/.test(last) && !/[.!?)"']$/.test(last)) {
    const lastPunct = Math.max(last.lastIndexOf("."), last.lastIndexOf("!"), last.lastIndexOf("?"));
    if (lastPunct > 15) {
      lines[lines.length - 1] = last.slice(0, lastPunct + 1);
    } else {
      lines.pop();
    }
  }
  return lines.join("\n").trim();
}
