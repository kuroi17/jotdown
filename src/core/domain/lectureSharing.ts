import { buildScopedLectureForShare, UNPOLISHED_PLACEHOLDER_HTML, type Lecture, type QuickNote, type ShareScope } from "./lecture.ts";

export type PeerLectureSummary = {
  id: string;
  title: string;
  date: string;
  duration: string;
  slideCount: number;
  course: string;
  excerpt: string;
};

export type LectureRequest = {
  id: string;
  peerId: string;
  peerName: string;
  title: string;
  sentAt: number;
  status: "Pending" | "Approved" | "Declined";
  reminded?: boolean;
  lectureId?: string;
};

export function normalizeSpaceCode(raw: string): string {
  const cleaned = (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^\d{4}$/.test(cleaned)) return `JOT-${cleaned}`;
  if (cleaned.startsWith("JOT") && cleaned.length > 3) return `JOT-${cleaned.slice(3)}`;
  return cleaned;
}

export function summarizeLectureForCatalog(lecture: Lecture, folderName?: string): PeerLectureSummary {
  const excerpt = lecture.slides[0]?.transcript?.[0]?.text || "Saved locally in My Library.";
  return {
    id: lecture.id, title: lecture.title, date: lecture.date, duration: lecture.duration,
    slideCount: lecture.slides.length || lecture.slideCount, course: folderName || "Recordings",
    excerpt: excerpt.slice(0, 280),
  };
}

export function matchRequestedLecture(lectures: readonly Lecture[], request: { lectureId?: string; lectureTitle: string }): Lecture | undefined {
  const normalize = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();
  const matches = lectures.filter((lecture) => !lecture.deleted && (request.lectureId
    ? lecture.id === request.lectureId
    : normalize(lecture.title) === normalize(request.lectureTitle)));
  return matches.length === 1 ? matches[0] : undefined;
}

export function getLectureShareItems(scope: ShareScope): string[] {
  return scope === "full"
    ? ["Lecture slides", "Raw transcript", "Personal notes", "AI-polished notes"]
    : ["Lecture slides", "Raw transcript"];
}

export function copyLectureForSharing(lecture: Lecture, scope: ShareScope, sharedId: string): Lecture {
  const scoped = buildScopedLectureForShare(lecture, scope);
  const slides = scoped.slides.map((slide, index) => {
    const id = `${sharedId}-s${index + 1}`;
    const transcriptIds = new Map<string, string>();
    const transcript = (slide.transcript || []).map((segment, segmentIndex) => {
      const segmentId = `${id}-t${segmentIndex + 1}`;
      transcriptIds.set(segment.id, segmentId);
      return { ...segment, id: segmentId };
    });
    return {
      ...slide,
      id,
      transcript,
      polished: slide.polished || UNPOLISHED_PLACEHOLDER_HTML,
      quickNotes: slide.quickNotes?.map((note) => remapNoteTranscript(note, transcriptIds)),
    };
  });
  return { ...scoped, id: sharedId, folderId: null, deleted: false, slideCount: slides.length, slides };
}

function remapNoteTranscript(note: QuickNote, transcriptIds: ReadonlyMap<string, string>): QuickNote {
  const transcriptId = (id?: string) => id === undefined ? undefined : transcriptIds.get(id) ?? id;
  return {
    ...note,
    transcriptId: transcriptId(note.transcriptId),
    ...(note.highlight && {
      highlight: {
        ...note.highlight,
        parts: note.highlight.parts.map((part) => ({ ...part, transcriptId: transcriptId(part.transcriptId) })),
      },
    }),
  };
}

export function estimateLectureShareSize(lecture: Lecture, scope: ShareScope) {
  const enc = new TextEncoder();
  let slideBytes = 0;
  let transcriptBytes = 0;
  let personalBytes = 0;
  let polishedBytes = 0;
  let totalWords = 0;

  for (const slide of lecture.slides) {
    if (slide.imageDataUrl) {
      slideBytes += enc.encode(slide.imageDataUrl).length;
    }
    const transcriptJson = JSON.stringify(slide.transcript || []);
    transcriptBytes += enc.encode(transcriptJson).length;
    for (const seg of slide.transcript || []) {
      totalWords += (seg.text || "").trim().split(/\s+/).filter(Boolean).length;
    }
    if (scope === "full") {
      personalBytes += enc.encode(slide.personal || "").length;
      personalBytes += enc.encode(slide.quickNote?.text || "").length;
      for (const note of slide.quickNotes || []) {
        personalBytes += enc.encode(note.text).length;
      }
      polishedBytes += enc.encode(slide.polished || "").length;
    }
  }

  const totalBytes = slideBytes + transcriptBytes + personalBytes + polishedBytes + 512;
  return {
    totalBytes,
    slideBytes,
    transcriptBytes,
    personalBytes,
    polishedBytes,
    totalWords,
  };
}
