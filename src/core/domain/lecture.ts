export type Subject = {
  id: string;
  code: string;
  name: string;
  color: string;
  soft: string;
};

export type CaptionEvent = { elapsedMs: number; from: number; text: string };
export type CaptionCorrection = { offset: number; originalLength: number; correctedLength: number };

export type Transcript = {
  id: string;
  time: string;
  speaker: string;
  avatarUrl?: string | null;
  text: string;
  correctedText?: string;
  captionEvents?: CaptionEvent[];
  captionCorrections?: CaptionCorrection[];
  source?: "meet" | "whisper-verified" | "whisper-fallback";
  _splitOffset?: number;
};

export type HighlightedPassage = {
  surface: "raw" | "polished";
  text: string;
  parts: {
    offset: number;
    text: string;
    before: string;
    after: string;
    transcriptId?: string;
    original?: boolean;
  }[];
};

export type QuickNote = {
  id: string;
  text: string;
  time: string;
  transcriptId?: string;
  createdAt?: number;
  elapsedMs?: number;
  highlight?: HighlightedPassage;
};

export type Slide = {
  id: string;
  number: number;
  title: string;
  time: string;
  kicker: string;
  points: string[];
  transcript: Transcript[];
  whisperCompared?: boolean;
  polished: string;
  originalPolished: string;
  personal: string;
  quickNote?: { text: string; time: string };
  quickNotes?: QuickNote[];
  theme: "violet" | "teal" | "blue" | "warm";
  imageDataUrl?: string;
  isSetupPlaceholder?: boolean;
};

export type Lecture = {
  id: string;
  subjectId: string;
  folderId: string | null;
  title: string;
  instructor?: string;
  date: string;
  duration: string;
  slideCount: number;
  slides: Slide[];
  announcement?: string;
  deleted?: boolean;
  pendingAudioDeletion?: { id: string; purgeAfter: number };
};

export type LibraryFolder = {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  createdAt: string;
  updatedAt: string;
  order: number;
};

export type Bookmark = {
  id: string;
  lectureId: string;
  slideId: string;
  title: string;
  timestamp: string;
  excerpt: string;
  note?: string;
  transcriptId?: string;
  slideNumber?: number;
  source?: "capture" | "review";
  createdAt?: number;
  elapsedMs?: number;
  highlight?: HighlightedPassage;
  category?: string; // Retained in legacy records and backups.
};

export type Appearance = {
  size: 12 | 14 | 18 | 22;
  font: "DM Sans" | "Arial" | "Georgia";
  line: 1.2 | 1.4 | 1.6 | 1.8;
  paragraph: number;
  text: "Navy" | "Dark Gray" | "Violet" | "Teal";
  accent: "Violet" | "Blue" | "Green" | "Yellow";
  background: "Default Light" | "Warm Paper" | "High Contrast" | "Dark Mode";
  boldTerms: boolean;
  timestamps: boolean;
  examTips: boolean;
  compact: boolean;
};

export type LocalAiModelId = "Qwen2.5-0.5B-Instruct" | "SmolLM2-360M-Instruct";
export type WhisperMode = "auto" | "live" | "post" | "off";
export type ShareScope = "raw" | "full";
export type ExportMode = "both" | "raw" | "polished";

export type JotDownSnapshot = {
  lectures: Lecture[];
  bookmarks: Bookmark[];
  folders: LibraryFolder[];
  appearance: Appearance;
  lectureAppearances: Record<string, Appearance>;
  aiModel: LocalAiModelId;
  whisperMode: WhisperMode;
};

export const UNPOLISHED_PLACEHOLDER_HTML =
  "<p>Click Re-polish with Local AI to organize into structured notes.</p>";

export const defaultAppearance: Appearance = {
  size: 14,
  font: "DM Sans",
  line: 1.6,
  paragraph: 12,
  text: "Navy",
  accent: "Violet",
  background: "Default Light",
  boldTerms: true,
  timestamps: true,
  examTips: true,
  compact: false,
};

export const subjects: Subject[] = [
  {
    id: "it314",
    code: "IT 314",
    name: "Web Systems & Technologies",
    color: "#6247F5",
    soft: "#EEEAFF",
  },
  {
    id: "it321",
    code: "IT 321",
    name: "Human–Computer Interaction",
    color: "#2775E7",
    soft: "#EAF3FF",
  },
  { id: "cs311", code: "CS 311", name: "Database Management", color: "#D88934", soft: "#FFF3E4" },
];

export function getSlideQuickNotes(slide: Slide): QuickNote[] {
  return slide.quickNotes ?? (slide.quickNote ? [{ ...slide.quickNote, id: "legacy-quick-note" }] : []);
}

export function getSlideRawTranscriptText(slide: Slide): string {
  return slide.transcript
    .map((segment) => `(${segment.time}) ${segment.correctedText || segment.text}`)
    .join("\n")
    .trim();
}

export function formatSlideHeading(slide: Slide): string {
  const title = (slide.title || "").trim();
  if (!title || /^slide\s+\d+$/i.test(title)) {
    return `Slide ${slide.number}`;
  }
  return `Slide ${slide.number}: ${title}`;
}

export function cleanPolishedHtml(html: string): string {
  return (html || "")
    .replace(
      /<(?:h[1-6]|p)[^>]*>\s*(?:&lt;|<)\s*(?:short\s+topic\s+title|topic\s+title)\s*(?:&gt;|>)\s*<\/(?:h[1-6]|p)>/gi,
      "",
    )
    .replace(/\\text\{([^}]*)\}/g, "$1")
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1) / ($2)")
    .replace(/\\times/g, "×")
    .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, "$1")
    .replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, "$1")
    .trim();
}

export function isPlaceholderPolished(html: string): boolean {
  const plain = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return true;
  return /Click\s+Re-polish with Local AI\s+to organize into structured notes/i.test(plain);
}

/**
 * Pure privacy-first domain rule for Shared Space P2P transfers:
 * - "raw" strips personal study notes, quick notes, and resets AI polished notes to placeholder.
 * - "full" preserves all polished notes, study notes, and quick notes.
 */
export function buildScopedLectureForShare(lecture: Lecture, scope: ShareScope): Lecture {
  return {
    ...lecture,
    slides: lecture.slides.map((slide) => ({
      ...slide,
      personal: scope === "full" ? slide.personal || "" : "",
      quickNote: scope === "full" ? slide.quickNote : undefined,
      quickNotes: scope === "full" ? slide.quickNotes : undefined,
      polished: scope === "full" ? slide.polished : UNPOLISHED_PLACEHOLDER_HTML,
      originalPolished: scope === "full" ? slide.originalPolished : UNPOLISHED_PLACEHOLDER_HTML,
    })),
  };
}

export function stripHtmlToText(html: string): string {
  return (html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
