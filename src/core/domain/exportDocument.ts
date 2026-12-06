import {
  cleanPolishedHtml,
  formatSlideHeading,
  getSlideQuickNotes,
  isPlaceholderPolished,
  stripHtmlToText,
  type Bookmark,
  type ExportMode,
  type Lecture,
} from "./lecture.ts";

export type LectureExportOptions = {
  mode?: ExportMode;
  bookmarks?: Bookmark[];
};

export type BuiltMarkdownExport = {
  filename: string;
  content: string;
};

export function htmlToMarkdown(html: string): string {
  return (html || "")
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, "### $1\n\n")
    .replace(/<strong[^>]*>(.*?)<\/strong>/gi, "**$1**")
    .replace(/<em[^>]*>(.*?)<\/em>/gi, "*$1*")
    .replace(/<li[^>]*>(.*?)<\/li>/gi, "- $1\n")
    .replace(/<\/(p|ul|ol|aside|div)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function formatIsoDateLabel(isoDate: string): string {
  if (!isoDate) return "";
  const parsed = new Date(isoDate.includes("T") ? isoDate : `${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function exportModeSuffix(mode: ExportMode): string {
  if (mode === "raw") return " - Raw Transcript";
  if (mode === "polished") return " - AI Polished";
  return "";
}

export function getSlideBookmarks(lectureId: string, slideId: string, bookmarks?: Bookmark[]): Bookmark[] {
  if (!bookmarks || bookmarks.length === 0) return [];
  return bookmarks.filter((b) => b.lectureId === lectureId && b.slideId === slideId);
}

export function buildLectureExportFilename(title: string, mode: ExportMode = "both", ext = "md"): string {
  const slug = `${title}${exportModeSuffix(mode)}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `${slug || "jotdown-notes"}.${ext}`;
}

export function buildLectureMarkdown(
  lecture: Lecture,
  options: LectureExportOptions = {},
): BuiltMarkdownExport {
  const mode: ExportMode = options.mode || "both";
  const includePolished = mode === "both" || mode === "polished";
  const includeRaw = mode === "both" || mode === "raw";

  const mdBody = lecture.slides
    .map((item) => {
      const slideBookmarks = getSlideBookmarks(lecture.id, item.id, options.bookmarks);
      const isBookmarked = slideBookmarks.length > 0;
      const heading = formatSlideHeading(item);
      const bookmarkBadge = isBookmarked ? " ★ Bookmarked" : "";
      const sections = [`## ${heading}${bookmarkBadge} (${item.time})`];

      if (item.imageDataUrl) {
        sections.push(`![${heading}](${item.imageDataUrl})`);
      }

      if (isBookmarked) {
        const bmLines = slideBookmarks
          .map((b) => `- ★ **Bookmarked (${b.timestamp})**${b.note ? `: ${b.note}` : ""}`)
          .join("\n");
        sections.push(bmLines);
      }

      const cleanedPolished = cleanPolishedHtml(item.polished);
      const hasPolished = includePolished && !isPlaceholderPolished(cleanedPolished);
      if (hasPolished) {
        sections.push(`### AI Polished Summary & Key Points\n\n${htmlToMarkdown(cleanedPolished)}`);
      }

      const hasRaw = includeRaw && Boolean(item.transcript && item.transcript.length > 0);
      if (hasRaw) {
        const rawLines = item.transcript
          .map((seg) => {
            const spk =
              seg.speaker && seg.speaker.trim() && seg.speaker !== "Speaker"
                ? ` **${seg.speaker.trim()}**: `
                : " ";
            return `- (${seg.time})${spk}${seg.correctedText || seg.text}`;
          })
          .join("\n");
        sections.push(`### Raw Transcript\n\n${rawLines}`);
      }

      const quickNotes = getSlideQuickNotes(item);
      const personalText = item.personal ? htmlToMarkdown(item.personal) : "";
      if (personalText || quickNotes.length > 0) {
        const noteParts: string[] = [];
        if (personalText) noteParts.push(personalText);
        if (quickNotes.length > 0) {
          noteParts.push(quickNotes.map((q) => `- (${q.time}) ${q.text}`).join("\n"));
        }
        sections.push(`### My Notes\n\n${noteParts.join("\n\n")}`);
      }

      if (!hasPolished && !hasRaw && !personalText && quickNotes.length === 0) {
        sections.push("_No notes or captions recorded for this slide._");
      }
      return sections.join("\n\n");
    })
    .join("\n\n---\n\n");

  const modeLabel =
    mode === "raw"
      ? "Raw Transcript"
      : mode === "polished"
        ? "AI Polished Notes"
        : "AI Polished + Raw Transcript";

  return {
    filename: buildLectureExportFilename(lecture.title, mode, "md"),
    content: `# ${lecture.title}\n${formatIsoDateLabel(lecture.date)} · ${modeLabel}\n\n${mdBody}\n`,
  };
}

export function buildLibraryMarkdown(lectures: Lecture[]): BuiltMarkdownExport {
  const active = lectures.filter((lecture) => !lecture.deleted);
  const content = active
    .map((lecture) => {
      const slides = lecture.slides.map((slide) => {
        const transcript = slide.transcript
          .map((entry) => `- **${entry.time}** (${entry.speaker}): ${entry.correctedText || entry.text}`)
          .join("\n");
        const polishedText = stripHtmlToText(cleanPolishedHtml(slide.polished));
        const parts = [`## ${formatSlideHeading(slide)} (${slide.time})`];
        if (polishedText && !isPlaceholderPolished(slide.polished)) {
          parts.push(polishedText);
        }
        if (transcript) parts.push(`### Raw Transcript\n\n${transcript}`);
        return parts.join("\n\n");
      });
      return `# ${lecture.title}\n\n${formatIsoDateLabel(lecture.date)}\n\n${slides.join("\n\n")}`;
    })
    .join("\n\n---\n\n");

  return { filename: "jotdown-notes.md", content };
}
