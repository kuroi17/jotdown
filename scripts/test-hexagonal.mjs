import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  defaultAppearance,
  UNPOLISHED_PLACEHOLDER_HTML,
} from "../src/core/domain/lecture.ts";
import { evaluateCaptionQuality, isWhisperHallucination } from "../src/core/domain/captionQuality.ts";
import { lectureAnnotations } from "../src/core/domain/annotations.ts";
import { parseLibraryBackup, prepareLibraryRestore } from "../src/core/domain/libraryBackup.ts";
import { applyLibraryCommand } from "../src/core/domain/libraryOrganization.ts";
import { matchRequestedLecture, summarizeLectureForCatalog } from "../src/core/domain/lectureSharing.ts";
import { sanitizeLectureTranscripts } from "../src/core/domain/legacyTranscript.ts";
import { elapsedCaptureDuration, transitionCapturePause } from "../src/core/domain/captureSession.ts";
import { parseTimeToSec, timestampSeconds } from "../src/core/domain/timestamps.ts";
import { createCapturedSlide, finalizeCapturedLecture } from "../src/core/domain/capturedSlides.ts";
import { CaptureCaptionUseCase } from "../src/core/usecases/CaptureCaptionUseCase.ts";
import { CaptureAnnotationUseCases } from "../src/core/usecases/CaptureAnnotationUseCases.ts";
import { CaptureAudioUseCases } from "../src/core/usecases/CaptureAudioUseCases.ts";
import { CaptureSessionUseCases } from "../src/core/usecases/CaptureSessionUseCases.ts";
import { CaptureSlideUseCase } from "../src/core/usecases/CaptureSlideUseCase.ts";
import { CaptureTranscriptUseCases } from "../src/core/usecases/CaptureTranscriptUseCases.ts";
import { ExportLectureUseCases } from "../src/core/usecases/ExportLectureUseCases.ts";
import { LectureLibraryUseCases } from "../src/core/usecases/LectureLibraryUseCases.ts";
import { PolishLectureUseCases } from "../src/core/usecases/PolishLectureUseCases.ts";
import { ShareLectureUseCases } from "../src/core/usecases/ShareLectureUseCases.ts";
import { VerifyAudioUseCases } from "../src/core/usecases/VerifyAudioUseCases.ts";
import { PeerJsTransferAdapter } from "../src/adapters/driven/PeerJsTransferAdapter.ts";

const ROOT = process.cwd();
const CORE_DIR = path.join(ROOT, "src", "core");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

function collectTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectTsFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) results.push(full);
  }
  return results;
}

function createInMemoryRepo(seedLectures = []) {
  const lectures = new Map(seedLectures.map((l) => [l.id, structuredClone(l)]));
  const bookmarks = new Map();
  const folders = new Map();
  const meta = new Map([
    ["appearance", { ...defaultAppearance }],
    ["aiModel", "Qwen2.5-0.5B-Instruct"],
    ["whisperMode", "auto"],
  ]);
  const audioByLecture = new Map();
  const listeners = new Set();

  return {
    audioByLecture,
    lectures,
    bookmarks,
    async loadOrSeed() {
      return this.readSnapshot();
    },
    async readSnapshot() {
      return {
        lectures: Array.from(lectures.values()),
        bookmarks: Array.from(bookmarks.values()),
        folders: Array.from(folders.values()),
        appearance: meta.get("appearance"),
        lectureAppearances: {},
        aiModel: meta.get("aiModel"),
        whisperMode: meta.get("whisperMode"),
      };
    },
    async editLibrary(plan) {
      const changes = plan({ lectures: [...lectures.values()], folders: [...folders.values()] });
      for (const lecture of changes?.lectures ?? []) lectures.set(lecture.id, structuredClone(lecture));
      for (const folder of changes?.folders ?? []) folders.set(folder.id, structuredClone(folder));
      if (changes?.deleteFolderId) folders.delete(changes.deleteFolderId);
      for (const id of changes?.deleteAudioIds ?? []) audioByLecture.delete(id);
      return changes;
    },
    async saveSlidePolish(lectureId, slideId, polished) {
      const lec = lectures.get(lectureId);
      const slide = lec?.slides.find((s) => s.id === slideId);
      if (!slide) throw new Error("Slide not found");
      slide.polished = polished;
    },
    async saveSlideStudyNote(lectureId, slideId, personal) {
      const lec = lectures.get(lectureId);
      const slide = lec?.slides.find((s) => s.id === slideId);
      if (!slide) return false;
      slide.personal = personal;
      return true;
    },
    async saveSlideQuickNote(lectureId, slideId, note) {
      const lec = lectures.get(lectureId);
      const slide = lec?.slides.find((s) => s.id === slideId);
      if (!slide) return false;
      slide.quickNotes = [...(slide.quickNotes || []), note];
      return true;
    },
    async putBookmark(bm) {
      bookmarks.set(bm.id, structuredClone(bm));
    },
    async deleteBookmark(id) {
      bookmarks.delete(id);
    },
    async updateBookmarkNote(id, note) {
      const bm = bookmarks.get(id);
      if (!bm) return false;
      bm.note = note;
      return true;
    },
    async saveLectureAppearance() {},
    async setMeta(key, value) {
      meta.set(key, value);
    },
    async getLectureAudioSlideIds(lectureId) {
      return audioByLecture.get(lectureId) ?? [];
    },
    broadcastSync(reason = "db-updated") {
      for (const fn of listeners) fn(reason);
    },
    subscribeSync(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

function createInMemoryCaptureSettings(initial = "auto") {
  let mode = initial;
  const subs = new Set();
  return {
    async getWhisperMode() {
      return mode;
    },
    async setWhisperMode(next) {
      mode = next;
      for (const fn of subs) fn(mode);
    },
    subscribeWhisperMode(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

const sampleLecture = {
  id: "lec-hex-1",
  subjectId: "it314",
  folderId: null,
  title: "Hexagonal Architecture Demo",
  instructor: "Prof. Santos",
  date: "2026-12-05",
  duration: "05:30",
  slideCount: 2,
  slides: [
    {
      id: "lec-hex-1-s1",
      number: 1,
      title: "Ports and Adapters",
      time: "00:10",
      kicker: "Live capture",
      points: [],
      transcript: [
        {
          id: "seg-1",
          time: "00:12",
          speaker: "Prof. Santos",
          text: "Hexagonal architecture isolates the domain core behind port interfaces.",
        },
      ],
      polished: UNPOLISHED_PLACEHOLDER_HTML,
      originalPolished: UNPOLISHED_PLACEHOLDER_HTML,
      personal: "<p>My private exam reminder</p>",
      quickNotes: [{ id: "qn-1", time: "00:20", text: "Key definition for finals" }],
      theme: "violet",
    },
    {
      id: "lec-hex-1-s2",
      number: 2,
      title: "Dependency Inversion",
      time: "02:45",
      kicker: "Live capture",
      points: [],
      transcript: [
        {
          id: "seg-2",
          time: "02:50",
          speaker: "Prof. Santos",
          text: "Adapters depend on core ports, never the other way around.",
        },
      ],
      polished: "<h3>Dependency Inversion</h3><p>Adapters implement core ports.</p>",
      originalPolished: UNPOLISHED_PLACEHOLDER_HTML,
      personal: "",
      theme: "teal",
    },
  ],
};

console.log("\nJotDown Hexagonal Architecture Verification Suite\n-------------------------------------------------");

function createCaptureFixture(lecture) {
  let stored = structuredClone(lecture);
  const state = { isCapturing: true, isPaused: false, activeLectureId: lecture.id, captureEpoch: 2 };
  const writes = [];
  const port = {
    async getCaptureState() { return state; },
    async getLecture(id) { return id === stored.id ? structuredClone(stored) : undefined; },
    async saveLecture(lecture) {
      stored = structuredClone(lecture);
      writes.push({ action: "save" });
    },
    async publishCaptionUpdate(lectureId, counts) {
      writes.push({ action: "publish", lectureId, ...counts });
    },
  };
  const useCase = new CaptureCaptionUseCase(port);
  return { state, writes, port, readLecture: () => structuredClone(stored), capture: (command) => useCase.execute(command) };
}

await test("Dependency Rule: src/core/** has zero React, DOM, Chrome, IndexedDB, PeerJS, or AI runtime imports", () => {
  const coreFiles = collectTsFiles(CORE_DIR);
  assert(coreFiles.length >= 10, `Expected >= 10 core modules, found ${coreFiles.length}`);

  const forbiddenImportPatterns = [
    /from\s+["']react(?:\/|["'])/,
    /from\s+["']react-dom/,
    /from\s+["']peerjs["']/,
    /from\s+["']@huggingface\/transformers["']/,
    /from\s+["']lucide-react["']/,
    /from\s+["'](?:\.\.\/|@\/)+(?:db|ai|p2p|adapters|composition|pages|components|popup|offscreen|presentation|public|data)(?:\/|["'])/,
  ];
  const forbiddenGlobals = [
    /\bwindow\./,
    /\bdocument\./,
    /\bchrome\./,
    /\bindexedDB\b/,
    /\blocalStorage\b/,
    /\bnavigator\./,
  ];

  for (const file of coreFiles) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    for (const pattern of forbiddenImportPatterns) {
      assert(!pattern.test(src), `Core boundary violation in ${rel}: matched ${pattern}`);
    }
    for (const pattern of forbiddenGlobals) {
      assert(!pattern.test(src), `Browser/extension global leaked into core ${rel}: matched ${pattern}`);
    }
  }
});

await test("Dashboard components and driven adapters keep persistence and rendering dependencies apart", () => {
  const dashboardFiles = [path.join(ROOT, "src/App.tsx"), ...collectTsFiles(path.join(ROOT, "src/pages")), ...collectTsFiles(path.join(ROOT, "src/components"))];
  for (const file of dashboardFiles) {
    const source = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(source, /from\s+["'](?:\.\.\/|\.\/|@\/)+(?:db|p2p|adapters)\//, path.relative(ROOT, file));
  }
  for (const file of collectTsFiles(path.join(ROOT, "src/adapters/driven"))) {
    const source = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(source, /from\s+["'](?:\.\.\/|@\/)+(?:pages|components)\//, path.relative(ROOT, file));
  }
  const whisper = fs.readFileSync(path.join(ROOT, "src/ai/localWhisper.ts"), "utf8");
  assert.doesNotMatch(whisper, /from\s+["'][^"']*\/db\/|\bchrome\.runtime\b/);
});

await test("Legacy transcript repair removes stutters while preserving timed caption revisions", () => {
  const legacy = { id: "legacy", time: "00:01", speaker: "Lecturer", text: "We estimate estimate the population mean." };
  const timed = {
    id: "timed", time: "00:06", speaker: "Lecturer", text: "We use use this result.",
    captionEvents: [{ elapsedMs: 6000, from: 0, text: "We use use this result." }],
  };
  const lecture = { ...sampleLecture, slides: [{ ...sampleLecture.slides[0], transcript: [legacy, timed] }] };
  const repaired = sanitizeLectureTranscripts(lecture);
  assert.equal(repaired.changed, true);
  assert.equal(repaired.lecture.slides[0].transcript[0].text, "We estimate the population mean.");
  assert.deepEqual(repaired.lecture.slides[0].transcript[1], timed);
  assert.equal(lecture.slides[0].transcript[0].text, "We estimate estimate the population mean.");
  assert.deepEqual(sanitizeLectureTranscripts(repaired.lecture), { lecture: repaired.lecture, changed: false });
});

await test("The Chrome message router and dashboard use their adapter boundaries", () => {
  const router = fs.readFileSync(path.join(ROOT, "public/background.js"), "utf8");
  assert.doesNotMatch(router, /\bJotDownDB\b/);
  const dashboard = fs.readFileSync(path.join(ROOT, "src/App.tsx"), "utf8");
  assert.doesNotMatch(dashboard, /\bchrome\.(?:runtime|storage)\b/);
});

await test("LectureLibraryUseCases works end-to-end with in-memory repository and settings adapters", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  const settings = createInMemoryCaptureSettings("auto");
  const library = new LectureLibraryUseCases(repo, settings, () => "deletion");

  const snapshot = await library.loadWorkspace("legacy");
  assert.equal(snapshot.lectures.length, 1);

  assert.equal(await library.saveSlideStudyNote("lec-hex-1", "lec-hex-1-s1", "<p>Updated note</p>"), true);
  assert.equal(repo.lectures.get("lec-hex-1").slides[0].personal, "<p>Updated note</p>");

  let observedMode = null;
  const unsub = library.subscribeWhisperMode((mode) => {
    observedMode = mode;
  });
  await library.setWhisperMode("off");
  assert.equal(observedMode, "off");
  assert.equal(await library.getWhisperMode(), "off");
  unsub();
});

await test("Library folder Undo preserves intervening moves, edits, and the active capture", async () => {
  const folder = { id: "first", name: "First", order: 0 };
  const repo = createInMemoryRepo([
    { ...sampleLecture, id: "renamed", folderId: folder.id },
    { ...sampleLecture, id: "moved", folderId: folder.id },
    { ...sampleLecture, id: "capturing" },
  ]);
  const library = new LectureLibraryUseCases(repo, createInMemoryCaptureSettings(), () => "deletion");
  const run = (command) => library.changeLibrary(command, "capturing");
  await run({ kind: "save-folder", create: true, folder });
  await run({ kind: "save-folder", create: true, folder: { ...folder, id: "second", name: "Second" } });
  const deletion = await run({ kind: "delete-folder", folderId: folder.id });
  assert.equal(repo.lectures.get("renamed").folderId, null);
  await run({ kind: "rename-lecture", lectureId: "renamed", title: "A newer title" });
  await run({ kind: "move-lectures", lectureIds: ["moved", "capturing"], folderId: "second" });
  await run(deletion.undo);
  assert.equal(repo.lectures.get("renamed").folderId, folder.id);
  assert.equal(repo.lectures.get("renamed").title, "A newer title");
  assert.equal(repo.lectures.get("moved").folderId, "second");
  assert.equal(repo.lectures.get("capturing").folderId, null);
});

await test("Recording Undo keeps audio, and an earlier deletion cannot finalize a later one", async () => {
  const activeId = "live-recording";
  const repo = createInMemoryRepo([sampleLecture, { ...sampleLecture, id: activeId }]);
  const audioIds = [sampleLecture.slides[0].id];
  repo.audioByLecture.set(sampleLecture.id, audioIds);
  let deletionCount = 0;
  const library = new LectureLibraryUseCases(repo, createInMemoryCaptureSettings(), () => String(++deletionCount));
  const change = (command) => library.changeLibrary(command, activeId);
  const deleteCommand = { kind: "delete-lectures", lectureIds: [sampleLecture.id, activeId] };

  const first = await change(deleteCommand);
  assert.equal(repo.lectures.get(sampleLecture.id).deleted, true);
  assert.equal(repo.lectures.get(activeId).deleted, undefined);
  assert.deepEqual(await library.getAudioSlideIds(sampleLecture.id), audioIds);
  await change(first.deletion.undo);
  assert.equal(repo.lectures.get(sampleLecture.id).deleted, false);
  assert.deepEqual(await library.getAudioSlideIds(sampleLecture.id), audioIds);

  const second = await change(deleteCommand);
  assert.equal(await change(first.deletion.finalize), undefined);
  assert.deepEqual(await library.getAudioSlideIds(sampleLecture.id), audioIds);
  await change(second.deletion.finalize);
  assert.deepEqual(await library.getAudioSlideIds(sampleLecture.id), []);
  assert.equal(await change(second.deletion.undo), undefined);
  assert.equal(repo.lectures.get(sampleLecture.id).deleted, true);
});

await test("Recovered deletions purge only expired pending audio", () => {
  const purgeAfter = 60_000;
  const pending = { ...sampleLecture, deleted: true, pendingAudioDeletion: { id: "pending", purgeAfter } };
  const alreadyDeleted = { ...sampleLecture, id: "legacy", deleted: true };
  const active = { ...sampleLecture, id: "active" };
  const records = { lectures: [pending, alreadyDeleted, active], folders: [] };
  const purge = (time) => applyLibraryCommand(records, { kind: "purge-expired-deletions" }, null, new Date(time), () => "unused");
  assert.equal(purge(purgeAfter - 1), undefined);
  const expired = purge(purgeAfter);
  assert.deepEqual(expired.deleteAudioIds, [pending.id]);
  assert.deepEqual(expired.lectures, [{ ...sampleLecture, deleted: true }]);
});

await test("Backup preparation accepts legacy data and excludes discarded recordings", () => {
  const backup = parseLibraryBackup(JSON.stringify({
    lectures: [{ ...sampleLecture, folderId: "missing" }, { ...sampleLecture, id: "discarded" }],
    bookmarks: [{ id: "discarded-note", lectureId: "discarded" }],
    appearance: { font: "Unknown" },
    lectureAppearances: { [sampleLecture.id]: { size: 20 }, discarded: { size: 22 } },
  }));
  const restored = prepareLibraryRestore(backup, new Set(["discarded"]));
  assert.deepEqual(restored.lectures.map(({ folderId }) => folderId), [null]);
  assert.deepEqual(restored.bookmarks, []);
  assert.equal(restored.appearance.font, defaultAppearance.font);
  assert.deepEqual(restored.lectureAppearances, { [sampleLecture.id]: { ...defaultAppearance, size: 20 } });
  assert.throws(() => parseLibraryBackup('{"lectures":[],"bookmarks":[],"folders":{}}'));
});

await test("Peer catalogs omit polished notes and request matching rejects ambiguous titles", () => {
  const privateLecture = {
    ...sampleLecture,
    id: "private",
    slides: [{ ...sampleLecture.slides[0], transcript: [], polished: "<p>Private polished notes</p>" }],
  };
  assert.equal(summarizeLectureForCatalog(privateLecture).excerpt, "Saved locally in My Library.");
  assert.equal(summarizeLectureForCatalog(sampleLecture).excerpt, sampleLecture.slides[0].transcript[0].text);
  assert.equal(matchRequestedLecture([sampleLecture, privateLecture], { lectureTitle: sampleLecture.title }), undefined);
  assert.equal(matchRequestedLecture([sampleLecture, privateLecture], {
    lectureTitle: sampleLecture.title, lectureId: privateLecture.id,
  }), privateLecture);
});

await test("CaptureCaptionUseCase skips inactive, paused, stale, and empty caption writes", async () => {
  const fixture = createCaptureFixture(sampleLecture);
  const command = {
    lectureId: sampleLecture.id,
    captureEpoch: 2,
    segment: { id: "late", text: "This should be ignored." },
  };

  fixture.state.isCapturing = false;
  assert.deepEqual(await fixture.capture(command), { status: "ignored" });
  fixture.state.isCapturing = true;
  fixture.state.isPaused = true;
  assert.deepEqual(await fixture.capture(command), { status: "ignored" });
  fixture.state.isPaused = false;
  assert.deepEqual(await fixture.capture({ ...command, captureEpoch: 1 }), { status: "ignored" });
  assert.deepEqual(await fixture.capture({ ...command, lectureId: "previous-lecture" }), { status: "ignored" });
  assert.deepEqual(await fixture.capture({ ...command, segment: { ...command.segment, text: "" } }), { status: "ignored" });
  fixture.state.activeLectureId = "missing-lecture";
  assert.deepEqual(await fixture.capture({ ...command, lectureId: "missing-lecture" }), { status: "not-found" });
  assert.deepEqual(fixture.writes, []);
  assert.deepEqual(fixture.readLecture(), sampleLecture);
});

await test("CaptureCaptionUseCase creates the first slide and updates timed captions in place", async () => {
  const fixture = createCaptureFixture({ ...sampleLecture, instructor: "Google Meet", duration: "00:00", slideCount: 0, slides: [] });
  const command = { lectureId: sampleLecture.id, captureEpoch: 2 };
  const segment = { id: "caption", speaker: "Prof. Santos", time: "00:04", text: "A caption arrived." };
  const events = [{ elapsedMs: 4000, from: 0, text: segment.text }];

  assert.deepEqual(await fixture.capture({ ...command, segment: { ...segment, captionEvents: events } }), { status: "saved", wordCount: 3 });
  const newLecture = fixture.readLecture();
  assert.equal(newLecture.slides[0].id, `${sampleLecture.id}-s1`);
  assert.equal(newLecture.slides[0].time, "00:04");
  assert.equal(newLecture.instructor, "Prof. Santos");
  assert.deepEqual(fixture.writes, [
    { action: "save" },
    { action: "publish", lectureId: sampleLecture.id, wordCount: 3, slideCount: 1 },
  ]);

  const slideId = newLecture.slides[0].id;
  await fixture.capture({ ...command, slideId, segment: { ...segment, text: "A" } });
  assert.deepEqual(fixture.readLecture().slides[0].transcript[0].captionEvents, events);

  const finalEvents = [...events, { elapsedMs: 6000, from: segment.text.length, text: " Right on time." }];
  const final = { ...segment, time: "00:06", text: `${segment.text} Right on time.`, captionEvents: finalEvents };
  assert.deepEqual(await fixture.capture({ ...command, slideId, segment: final }), { status: "saved", wordCount: 6 });
  const updated = fixture.readLecture();
  assert.equal(updated.duration, "00:06");
  assert.equal(updated.slides[0].transcript.length, 1);
  assert.equal(updated.slides[0].transcript[0].text, final.text);
  assert.deepEqual(updated.slides[0].transcript[0].captionEvents, finalEvents);
});

await test("CaptureCaptionUseCase distributes untimed batches and keeps later edits on the target slide", async () => {
  const slides = sampleLecture.slides.map((slide) => ({ ...slide, transcript: [] }));
  const fixture = createCaptureFixture({ ...sampleLecture, slides });
  const first = "The first example describes a lengthy process with enough detail to fill this sentence.";
  const second = "The next slide explains how the result from the example applies to the rest of the lecture.";
  const segment = { id: "batch", speaker: "Prof. Santos", time: "03:03", text: `${first} ${second}` };
  const command = { lectureId: sampleLecture.id, captureEpoch: 2, slideId: "unknown-slide" };
  await fixture.capture({ ...command, segment });
  assert.deepEqual(fixture.readLecture().slides.map((slide) => slide.transcript.map((line) => line.text)), [[first], [second]]);

  const finalSentence = "Here is the conclusion.";
  await fixture.capture({ ...command, segment: { ...segment, text: `${segment.text} ${finalSentence}` } });
  assert.deepEqual(fixture.readLecture().slides.map((slide) => slide.transcript.map((line) => line.text)), [[first], [`${second} ${finalSentence}`]]);
});

await test("CaptureCaptionUseCase publishes only after the repository saves successfully", async () => {
  const fixture = createCaptureFixture(sampleLecture);
  fixture.port.saveLecture = async () => { throw new Error("storage unavailable"); };
  await assert.rejects(fixture.capture({
    lectureId: sampleLecture.id,
    captureEpoch: 2,
    segment: { id: "caption", text: "This caption could not be saved." },
  }), /storage unavailable/);
  assert.deepEqual(fixture.writes, []);
});

await test("CaptureSlideUseCase replaces a caption-first placeholder and appends later slides", async () => {
  const id = sampleLecture.id;
  const placeholder = createCapturedSlide(id, 1, { time: "00:04" });
  const transcript = [{ id: "early-caption", time: "00:04", speaker: "Prof. Santos", text: "Welcome to the lecture." }];
  placeholder.transcript = transcript;
  const fixture = createCaptureFixture({ ...sampleLecture, slides: [placeholder], slideCount: 1, duration: "00:04" });
  const captureSlide = new CaptureSlideUseCase({
    ...fixture.port,
    async getBookmarkedSlideIds() { return new Set(); },
    async publishSlideUpdate(lectureId, slide) { fixture.writes.push({ action: "slide", lectureId, ...slide }); },
  });
  const command = { lectureId: id, captureEpoch: 2, imageDataUrl: "data:image/png;base64,slide", time: "00:05" };
  assert.deepEqual(await captureSlide.execute({ ...command, captureEpoch: 1 }), { status: "ignored" });
  assert.deepEqual(fixture.writes, []);
  assert.deepEqual(await captureSlide.execute(command), { status: "saved", slideId: placeholder.id, slideNumber: 1 });
  assert.deepEqual(fixture.readLecture().slides[0].transcript, transcript);
  assert.equal(fixture.readLecture().slides[0].imageDataUrl, command.imageDataUrl);
  assert.deepEqual(fixture.writes, [{ action: "save" }, { action: "slide", lectureId: id, slideId: placeholder.id, slideCount: 1 }]);
  assert.deepEqual(await captureSlide.execute({ ...command, time: "00:14" }), { status: "saved", slideId: `${id}-s2`, slideNumber: 2 });
  assert.equal(fixture.readLecture().duration, "00:14");
});

await test("Finalizing a capture trims only leading setup slides without captions, notes or bookmarks", () => {
  const id = sampleLecture.id;
  const setup = (number) => createCapturedSlide(id, number, { isSetupPlaceholder: true });
  const presentation = createCapturedSlide(id, 2, { title: "Actual lecture content" });
  const lecture = { ...sampleLecture, duration: "00:30", slides: [setup(1), presentation] };
  finalizeCapturedLecture(lecture, new Set(), "00:29");
  assert.deepEqual(lecture.slides.map(({ id, number, title }) => ({ id, number, title })), [
    { id: presentation.id, number: 1, title: "Actual lecture content" },
  ]);
  assert.equal(lecture.duration, "00:30");
  assert.equal(lecture.slideCount, 1);

  const captioned = { ...setup(2), transcript: [{ id: "caption", text: "Already recorded" }] };
  const withLegacyNote = { ...setup(2), quickNote: { text: "Keep this slide", time: "00:12" } };
  for (const [slide, bookmarks] of [[captioned, new Set()], [withLegacyNote, new Set()], [setup(2), new Set([captioned.id])]]) {
    const withEntry = { ...sampleLecture, slides: [setup(1), slide, createCapturedSlide(id, 3, {})] };
    finalizeCapturedLecture(withEntry, bookmarks, "08:00");
    assert.deepEqual(withEntry.slides.map(({ id }) => id), [slide.id, `${id}-s3`]);
    assert.deepEqual(withEntry.slides.map(({ title }) => title), ["Slide 1", "Slide 2"]);
  }
});

await test("Capture and annotation timestamps keep their existing formats and fallbacks", () => {
  for (const [value, seconds] of [["00:00", 0], ["05:05", 305], ["1:05:05", 3905], ["1:2:3", 3723]]) {
    assert.equal(parseTimeToSec(value), seconds);
    assert.equal(timestampSeconds(value), seconds);
  }
  for (const value of [undefined, ""]) {
    assert.equal(parseTimeToSec(value), 0);
    assert.equal(timestampSeconds(value), null);
  }
  assert.equal(parseTimeToSec(null), 0);
  for (const [value, seconds] of [["12", 12], ["invalid:07", 7], ["05:65", 365], ["1:2:3:4", 1]]) {
    assert.equal(parseTimeToSec(value), seconds);
    assert.equal(timestampSeconds(value), null);
  }
});

await test("Capture pause rules check the tab and lecture, and exclude paused time from duration", () => {
  const state = { isCapturing: true, activeLectureId: "lecture", capturingTabId: 5, startTime: 1000 };
  const pause = { lectureId: "lecture", tabId: 5, paused: true, at: 31000 };
  assert.equal(transitionCapturePause(state, { ...pause, tabId: 999 }, 31000), null);
  const paused = transitionCapturePause(state, pause, 31000);
  assert.deepEqual(paused, { changed: true, state: { isPaused: true, captureEpoch: 1, capturePausedAt: 31000, capturePausedMs: 0 } });
  const pausedState = { ...state, ...paused.state };
  assert.equal(transitionCapturePause(pausedState, pause, 90000).changed, false);
  assert.equal(elapsedCaptureDuration(pausedState, "00:00", 91000), "00:30");
  const resumed = transitionCapturePause(pausedState, { ...pause, paused: false, at: 91000 }, 91000);
  assert.deepEqual(resumed, { changed: true, state: { isPaused: false, captureEpoch: 2, capturePausedAt: null, capturePausedMs: 60000 } });
  assert.equal(elapsedCaptureDuration({ ...state, ...resumed.state }, "00:00", 121000), "01:00");
});

await test("Capture lifecycle handles title consent, tab ownership, stop and discard through its ports", async () => {
  const stored = new Map();
  const events = [];
  let now = Date.parse("2026-12-06T12:00:00Z");
  let state = { whisperMode: "post", isCapturing: false };
  const capture = new CaptureSessionUseCases({
    async readSession() { return state; },
    async hasLectureTitle(title) { return title === "Databases"; },
    async getLecture(id) { return stored.get(id); },
    async saveLecture(lecture) { stored.set(lecture.id, structuredClone(lecture)); return lecture.title; },
    async discardLecture(id) { events.push("discard"); stored.delete(id); },
    async getBookmarkedSlideIds() { return new Set(); },
    async activateSession(session) {
      state = { ...state, isCapturing: true, activeLectureId: session.lectureId, startTime: now, capturingTabId: session.tabId, capturedMeetRoomCode: session.roomCode };
      events.push("activate");
    },
    async attachAudio() { events.push("attach-audio"); return true; },
    async publishSubject() {},
    async stopRecording() { events.push("stop-audio"); },
    async finishSession(outcome) { state = { ...state, isCapturing: false }; events.push(outcome.status); },
    publishStarted() { events.push("started"); },
  }, () => now);
  const command = { subject: " Databases ", tabId: 8, roomCode: "abc-defg-hij", whisperOverride: "off" };
  assert.deepEqual(await capture.start(command), { status: "duplicate", title: "Databases" });
  assert.deepEqual(events, []);
  const started = await capture.start({ ...command, confirmedTitle: "Databases" });
  assert.equal(started.status, "started");
  assert.equal(started.whisperMode, "off");
  assert.equal(stored.get(started.lectureId).subjectId, "cs311");
  assert.deepEqual(await capture.start(command), { status: "busy" });
  assert.deepEqual(await capture.finish({ tabId: 9, lectureId: started.lectureId, discard: true }), { status: "inactive" });
  assert.deepEqual(await capture.finish({ tabId: 8, nextRoom: command.roomCode }), { status: "inactive" });
  now += 42000;
  assert.deepEqual(await capture.finish({ tabId: 8 }), { status: "stopped", lectureId: started.lectureId });
  assert.equal(stored.get(started.lectureId).duration, "00:42");

  const next = await capture.start({ tabId: 8, roomCode: command.roomCode, rawTitle: "Meet - Class title — Google Meet" });
  assert.equal(stored.get(next.lectureId).title, "Class title");
  assert.equal(next.audioFallbackActive, true);
  assert.deepEqual(await capture.finish({ tabId: 8, lectureId: next.lectureId, discard: true }), { status: "discarded", lectureId: next.lectureId });
  assert.equal(stored.has(next.lectureId), false);
  assert.deepEqual(events, ["activate", "started", "stop-audio", "stopped", "activate", "attach-audio", "started", "discard", "stop-audio", "discarded"]);
});

await test("Capture annotations preserve highlight links, scope bookmark writes, and require the active tab for preview", async () => {
  const fixture = createCaptureFixture(sampleLecture);
  const lectureId = sampleLecture.id;
  const slide = sampleLecture.slides[0];
  const [segment] = slide.transcript;
  const bookmarks = new Map();
  const core = new CaptureAnnotationUseCases({
    ...fixture.port,
    async readSession() { return { ...fixture.state, capturingTabId: 10 }; },
    async listBookmarks() { return [...bookmarks.values()]; },
    async saveBookmark(bookmark, createIfMissing) {
      const previous = bookmarks.get(bookmark.id);
      if (!previous && !createIfMissing) return;
      const saved = { ...(previous || bookmark), note: bookmark.note };
      bookmarks.set(saved.id, saved);
      return saved;
    },
    async deleteBookmark(_lectureId, slideId, id) { return bookmarks.get(id)?.slideId === slideId && bookmarks.delete(id); },
    async publishChange(reason) { fixture.writes.push({ action: reason }); },
  }, () => 123, () => "b-test");
  const highlight = { text: "quoted text", surface: "raw", parts: [] };
  const command = { lectureId, slideId: slide.id, time: "00:25", transcriptId: segment.id, highlight };
  assert.deepEqual(await core.saveQuickNote({ ...command, noteId: "note", text: "first", create: true }), { status: "saved" });
  assert.deepEqual(await core.saveQuickNote({ ...command, noteId: "note", text: "edited" }), { status: "saved" });
  const { bookmark } = await core.saveBookmark({ ...command, note: "bookmark" });
  assert.equal(bookmark.transcriptId, segment.id);
  assert.equal(bookmark.excerpt, highlight.text);
  assert.deepEqual(await core.preview({ lectureId, tabId: 12 }), { status: "inactive" });
  const preview = await core.preview({ lectureId, tabId: 10, index: 0 });
  const [note, savedBookmark] = ["note", "b-test"].map((id) => preview.slide.annotations.find((item) => item.id === id));
  assert.equal(note.text, "edited");
  assert.equal(note.createdAt, 123);
  assert.deepEqual(note.highlight, highlight);
  assert.equal(savedBookmark.transcriptId, segment.id);
  assert.deepEqual(await core.deleteBookmark({ lectureId, slideId: "other-slide", bookmarkId: bookmark.id }), { status: "not-found" });
  assert.deepEqual(await core.deleteBookmark({ ...command, bookmarkId: bookmark.id }), { status: "deleted" });
});

await test("Applying a recorded transcription rejects stale epochs and saves a comparison through the repository", async () => {
  const fixture = createCaptureFixture(sampleLecture);
  const slideId = sampleLecture.slides[0].id;
  const core = new CaptureTranscriptUseCases({
    ...fixture.port,
    async publishVerification(counts) { fixture.writes.push({ action: "verified", ...counts }); },
  });
  const command = { lectureId: sampleLecture.id, slideId, captureEpoch: 2, text: "This is the real captured text for the slide." };
  assert.deepEqual(await core.verifySlide({ ...command, captureEpoch: 1 }, true), { status: "inactive-capture-result" });
  assert.deepEqual(await core.verifySlide({ ...command, text: "Thank you." }, false), { status: "ignored-hallucination" });
  assert.deepEqual(fixture.writes, []);
  const verified = await core.verifySlide(command, true);
  assert.equal(verified.status, "saved");
  assert.equal(fixture.readLecture().slides[0].whisperCompared, true);
  assert.deepEqual(fixture.writes.map(({ action }) => action), ["save", "verified"]);
});

await test("Capture audio persists a recording before queueing eligible live verification", async () => {
  const events = [];
  const state = { isCapturing: true, activeLectureId: sampleLecture.id, captureEpoch: 7, whisperMode: "auto" };
  const core = new CaptureAudioUseCases({
    async getAudioState() { return state; },
    async getLecture() { return sampleLecture; },
    async saveAudio() { events.push("stored"); },
    async publishAudioSaved() { events.push("publish"); },
    async enqueueVerification(job) { events.push(job); },
  });
  const slideId = sampleLecture.slides[0].id;
  const command = { slideId, lectureId: sampleLecture.id, durationSec: 3 };
  const readAudio = async () => ({ size: 512, type: "audio/webm" });
  assert.deepEqual(await core.saveRecordedSlide(command, readAudio), { status: "saved" });
  assert.deepEqual(events, ["stored", "publish", {
    slideId, lectureId: sampleLecture.id, lectureTitle: sampleLecture.title, captureEpoch: 7,
    whisperMode: "auto", aiModel: "Qwen2.5-0.5B-Instruct", durationSec: 3,
  }]);
  state.isPaused = true;
  await core.saveRecordedSlide(command, readAudio);
  assert.deepEqual(events.slice(3), ["stored", "publish"]);
});

await test("PolishLectureUseCases polishes unpolished slides via fake AiPolisherPort and persists via repo", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  const prewarmed = [];
  const fakePolisher = {
    prewarmIfCached(modelId) {
      prewarmed.push(modelId);
    },
    async polishSlide(input) {
      return {
        html: `<h3>${input.slideTitle}</h3><p>Clean notes from ${input.modelId}.</p>`,
        summary: "Clean notes.",
        device: "wasm",
        modelId: input.modelId,
      };
    },
    cancel() {},
  };

  const polishUseCases = new PolishLectureUseCases(fakePolisher, repo);
  polishUseCases.prewarmModel("Qwen2.5-0.5B-Instruct");
  assert.deepEqual(prewarmed, ["Qwen2.5-0.5B-Instruct"]);

  const pending = polishUseCases.getUnpolishedSlideIds(sampleLecture);
  assert.deepEqual(pending, ["lec-hex-1-s1"]);

  const out = await polishUseCases.polishAndPersistSlide({
    lectureId: "lec-hex-1",
    lectureTitle: sampleLecture.title,
    slide: sampleLecture.slides[0],
    modelId: "Qwen2.5-0.5B-Instruct",
  });
  assert.equal(out.device, "wasm");
  assert(repo.lectures.get("lec-hex-1").slides[0].polished.includes("Clean notes from Qwen2.5-0.5B-Instruct"));
});

await test("VerifyAudioUseCases blocks Whisper silence hallucinations before saving and persists real speech", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  repo.audioByLecture.set("lec-hex-1", ["lec-hex-1-s1", "lec-hex-1-s2"]);

  const savedCalls = [];
  let nextText = "Thank you.";
  const fakeTranscriber = {
    async transcribeSlideAudio() {
      return { text: nextText, device: "wasm", modelName: "whisper-base" };
    },
  };
  const fakeComparison = {
    async saveWhisperComparison(lectureId, slideId, spokenText) {
      savedCalls.push({ lectureId, slideId, spokenText });
      return [{ id: "seg-1", time: "00:12", speaker: "Prof. Santos", text: spokenText, source: "whisper-verified" }];
    },
  };

  const audioUseCases = new VerifyAudioUseCases(fakeTranscriber, repo, fakeComparison);
  const pending = await audioUseCases.getSlidesPendingVerification(sampleLecture);
  assert.deepEqual(pending, ["lec-hex-1-s1", "lec-hex-1-s2"]);

  const badRes = await audioUseCases.verifySlideAudio({
    lectureId: "lec-hex-1",
    slide: sampleLecture.slides[0],
  });
  assert.equal(badRes.ignoredHallucination, true);
  assert.equal(savedCalls.length, 0);

  nextText = "Hexagonal architecture separates core domain logic from adapters.";
  const goodRes = await audioUseCases.verifySlideAudio({
    lectureId: "lec-hex-1",
    slide: sampleLecture.slides[0],
  });
  assert.equal(goodRes.ignoredHallucination, false);
  assert.equal(savedCalls.length, 1);
  assert.equal(isWhisperHallucination(nextText), false);
  assert.equal(evaluateCaptionQuality(nextText).isGibberish, false);
});

await test("ExportLectureUseCases builds clean Markdown with bookmarks & notes via fake ExportPort", async () => {
  const repo = createInMemoryRepo([sampleLecture]);
  const downloads = [];
  const fakeExporter = {
    downloadFile(filename, mimeType, content) {
      downloads.push({ filename, mimeType, content });
    },
    printLecture() {},
    printLibrary() {},
  };

  const bookmarks = [
    {
      id: "bm-1",
      lectureId: "lec-hex-1",
      slideId: "lec-hex-1-s1",
      title: "Ports and Adapters",
      timestamp: "00:15",
      excerpt: "Hexagonal architecture isolates the domain core.",
      note: "Important for exemption demo",
    },
  ];
  assert.equal(lectureAnnotations(sampleLecture, bookmarks).length, 2);

  const exportUseCases = new ExportLectureUseCases(fakeExporter, repo);
  exportUseCases.exportLectureMarkdown(sampleLecture, { mode: "both", bookmarks });
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].filename, "hexagonal-architecture-demo.md");
  assert(downloads[0].content.includes("★ Bookmarked"));
  assert(downloads[0].content.includes("Important for exemption demo"));
  assert(downloads[0].content.includes("Key definition for finals"));

  await exportUseCases.downloadJsonBackup();
  assert.equal(downloads[1].filename, "jotdown-backup.json");
  assert.equal(parseLibraryBackup(downloads[1].content).lectures[0].title, sampleLecture.title);
});

await test("Shared Space sends only the selected scope through the WebRTC adapter", async () => {
  const lecture = structuredClone(sampleLecture);
  const slide = lecture.slides[0];
  const originalText = "Private earlier AI notes";
  slide.originalPolished = `<p>${originalText}</p>`;
  slide.quickNote = { text: "Private legacy note", time: "00:20" };
  const [segment] = slide.transcript;
  const note = slide.quickNotes[0];
  note.transcriptId = segment.id;
  note.highlight = {
    surface: "raw",
    text: segment.text,
    parts: [{ offset: 0, text: segment.text, before: "", after: "", transcriptId: segment.id }],
  };

  const sentTransfers = [];
  const manager = {
    async sendLecture(peerId, payload, metadata) {
      sentTransfers.push({ peerId, payload, metadata });
      return { ok: true, totalBytes: 1024, durationMs: 12 };
    },
  };
  const peerId = "jotdown-space-JOT1234";
  const shareUseCases = new ShareLectureUseCases(new PeerJsTransferAdapter(manager), () => `shared-${sentTransfers.length}`);

  await shareUseCases.sendLectureToPeer({ peerId, lecture, scope: "raw" });
  const raw = sentTransfers[0];
  assert.equal(raw.peerId, peerId);
  assert.deepEqual(raw.metadata.includedItems, ["Lecture slides", "Raw transcript"]);
  assert.equal(raw.payload.slides[0].personal, "");
  assert.equal(raw.payload.slides[0].quickNote, undefined);
  assert.equal(raw.payload.slides[0].quickNotes, undefined);
  assert.equal(raw.payload.slides[0].originalPolished, UNPOLISHED_PLACEHOLDER_HTML);
  assert.equal(raw.payload.slides[1].polished, UNPOLISHED_PLACEHOLDER_HTML);
  assert.equal(raw.payload.id, "shared-0");
  assert.equal(raw.payload.folderId, null);

  await shareUseCases.sendLectureToPeer({ peerId, lecture, scope: "full", requestId: "req-1", note: "From class" });
  const full = sentTransfers[1];
  const sharedSlide = full.payload.slides[0];
  assert.deepEqual(full.metadata, {
    scope: "full", includedItems: ["Lecture slides", "Raw transcript", "Personal notes", "AI-polished notes"],
    requestId: "req-1", note: "From class",
  });
  assert.equal(sharedSlide.personal, "<p>My private exam reminder</p>");
  assert.equal(sharedSlide.quickNotes[0].transcriptId, sharedSlide.transcript[0].id);
  assert.equal(sharedSlide.quickNotes[0].highlight.parts[0].transcriptId, sharedSlide.transcript[0].id);
  assert.equal(lecture.slides[0].quickNotes[0].transcriptId, segment.id);
  assert(full.payload.slides[1].polished.includes("Dependency Inversion"));
  assert.equal(sentTransfers.length, 2);
});

console.log(`\nHexagonal Summary: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) process.exit(1);
