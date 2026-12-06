import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Script } from "node:vm";
import { evaluateCaptionQuality, isWhisperHallucination } from "../src/core/domain/captionQuality.ts";
import { compareMeetCaptions as compare } from "../src/core/domain/whisperComparison.ts";

const ROOT = process.cwd();
const readJoin = (files) =>
  files.map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");

const BG_SCRIPT_FILES = [
  "public/background/capture-adapter.js",
  "public/background/caption-utils.js",
  "public/background/offscreen-audio.js",
  "public/background/whisper-handlers.js",
  "public/background.js",
];
const CONTENT_SCRIPT_FILES = [
  "public/content/overlay-styles.js",
  "public/content/slide-math.js",
  "public/content/caption-dom.js",
  "public/content/caption-scraper.js",
  "public/content/local-audio.js",
  "public/content/meet-prompt.js",
  "public/content.js",
];

const bgSrc = readJoin(BG_SCRIPT_FILES);
const contentSrc = readJoin(CONTENT_SCRIPT_FILES);

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

console.log(
  "\nJotDown Core Verification Suite\n-------------------------------",
);

test("Gibberish detector flags real Google Meet Taglish hallucinations", () => {
  const gibberishSamples = [
    "Temperature mismo. El cupras. So, enjoy Bayan! Reindeer effectiven. Uh, Par. Super! Young.",
    "The superb. And support. Ming. Instead. It don't? Other. Okay.",
    "In de potato.",
    "For the St jpunited, so the apartment? Any sdg? Yo yino pina final project, I know. If nabalita and the dimpune then? Opposel, or if Pakistan?",
    "So? So? Uh, parametric test. Yeah, rather so. Ah, parameters. The parametric test download.",
    "Bautista. Buena Vista. Bueno. Voila on! Casem. Catap on Kirsten.",
    "I know. I said about BSS. Summation of x sub 1 + x sub 2 + x sub 3. 0. - CF. Summation of x sub 1. Divided by. 19 / 5. 3.5. Divided by 5. Okay. 9.07. Okay. Then, So within groups Naman. Within groups. So we have? Was. Was is the within sum of squares. That is the difference between the TSS minus bss so. Difference. Now, the TSS and BSS? 9.07. Then ctsa Naman.",
  ];
  for (const s of gibberishSamples) {
    const res = evaluateCaptionQuality(s, 0.5);
    assert.equal(
      res.isGibberish,
      true,
      `Expected gibberish=true for "${s.slice(0, 45)}..." (score=${res.score})`,
    );
  }
});

test("Gibberish detector passes clean English lecture sentences without false triggers", () => {
  const cleanSamples = [
    "At the end of this lesson, students are expected to explain inferential statistics, differentiate test types, and interpret results.",
    "Why use parametric test? First, parametric tests require data to follow a normal distribution and apply to interval or ratio data.",
    "A t-test is a statistical tool used to compare means and determines whether a difference between groups is significant.",
    "It allows researchers to generate results from a sample to a population and uses probability to support decision making.",
  ];
  for (const s of cleanSamples) {
    const res = evaluateCaptionQuality(s, 0.5);
    assert.equal(
      res.isGibberish,
      false,
      `Expected clean for "${s.slice(0, 45)}..." (score=${res.score}, reason=${res.reason})`,
    );
  }
});

const diffMatch = contentSrc.match(
  /const DIFF_GRID_W[\s\S]*?const STABLE_CHANGED_RATIO[^;\n]+;[\s\S]*?function compareLumaFrames[\s\S]*?function isCandidateStable[\s\S]*?\n  \}/,
);
const constantsMatch = contentSrc.match(
  /const DIFF_GRID_W = \d+;[\s\S]*?const STABLE_CHANGED_RATIO = [0-9.]+;/,
);
const funcsMatch = contentSrc.match(
  /function compareLumaFrames\(a, b\) \{[\s\S]*?function isNearBlackFrame\(luma\) \{[\s\S]*?\n  \}/,
);
assert(
  constantsMatch && funcsMatch,
  "Could not locate slide diff functions in public/content.js",
);
const diffApi = new Function(
  constantsMatch[0] +
    "\n" +
    funcsMatch[0] +
    "\nreturn { DIFF_GRID_W, DIFF_GRID_H, compareLumaFrames, isSlideChanged, isCandidateStable, isNearBlackFrame };",
)();

test("isNearBlackFrame skips blank black loading frames while preserving dark-theme slides", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const blackLoading = new Uint8Array(size).fill(2);
  for (let i = size - 20; i < size; i++) blackLoading[i] = 45; // tiny dim player bar
  assert.equal(diffApi.isNearBlackFrame(blackLoading), true);

  // Dark-theme slide (navy slate bg luma ~24 + white title text blocks) must NEVER be skipped
  const darkSlide = new Uint8Array(size).fill(24);
  for (let i = 400; i < 480; i++) darkSlide[i] = 220;
  assert.equal(diffApi.isNearBlackFrame(darkSlide), false);

  const whiteSlide = new Uint8Array(size).fill(240);
  assert.equal(diffApi.isNearBlackFrame(whiteSlide), false);
});

test("64x36 mean-centered diff ignores uniform WebRTC brightness/exposure shifts", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const base = new Uint8Array(size).fill(210);
  for (let i = 200; i < 400; i++) base[i] = 70; // slide title block
  const brighter = new Uint8Array(size);
  for (let i = 0; i < size; i++) brighter[i] = Math.min(255, base[i] + 22);
  assert.equal(diffApi.isSlideChanged(base, brighter), false);
});

test("64x36 mean-centered diff ignores small laser pointer / red underline (<2% pixels)", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const base = new Uint8Array(size).fill(220);
  const annotated = new Uint8Array(base);
  for (let i = 600; i < 625; i++) annotated[i] = 110; // ~1.1% red underline
  assert.equal(diffApi.isSlideChanged(base, annotated), false);
});

test("64x36 mean-centered diff detects same-template text slide transition (~12% text change)", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const slideA = new Uint8Array(size).fill(225);
  for (let i = 200; i < 420; i++) slideA[i] = 85;
  const slideB = new Uint8Array(size).fill(225);
  for (let i = 700; i < 920; i++) slideB[i] = 85;
  assert.equal(diffApi.isSlideChanged(slideA, slideB), true);
});

test("Extension scripts pass Node syntax check & dist/ build contains all MV3 bundles", () => {
  for (const f of [
    ...CONTENT_SCRIPT_FILES,
    ...BG_SCRIPT_FILES,
    "public/db.js",
  ]) {
    new Script(fs.readFileSync(path.join(ROOT, f), "utf8"), { filename: f });
  }
  const distDir = path.join(ROOT, "dist");
  assert(fs.existsSync(distDir), "dist/ folder missing — run npm run build");
  for (const req of [
    "manifest.json",
    "background.js",
    "background/live-capture.js",
    "background/capture-adapter.js",
    "background/caption-utils.js",
    "background/offscreen-audio.js",
    "background/whisper-handlers.js",
    "content.js",
    "content/overlay-styles.js",
    "content/slide-math.js",
    "content/caption-dom.js",
    "content/caption-scraper.js",
    "content/local-audio.js",
    "content/meet-prompt.js",
    "assets/feedback.js",
    "assets/live-transcript.js",
    "db.js",
    "index.html",
    "popup.html",
    "offscreen.html",
  ]) {
    assert(fs.existsSync(path.join(distDir, req)), `Missing dist/${req}`);
  }
  const workerGlobals = {};
  new Script(fs.readFileSync(path.join(distDir, "background/live-capture.js"), "utf8"))
    .runInNewContext(workerGlobals);
  assert.equal(typeof workerGlobals.JotDownLiveCapture?.CaptureCaptionUseCase, "function");
  assert.equal(typeof workerGlobals.JotDownLiveCapture?.CaptureSlideUseCase, "function");
  const assets = fs.readdirSync(path.join(distDir, "assets"));
  assert(
    assets.some((f) => f.startsWith("whisperWorker-") && f.endsWith(".js")),
    "Missing whisperWorker bundle in dist/assets",
  );
  assert(
    assets.some((f) => f.startsWith("polishWorker-") && f.endsWith(".js")),
    "Missing polishWorker bundle in dist/assets",
  );
  assert(
    assets.some((f) => f.startsWith("offscreen-") && f.endsWith(".js")),
    "Missing offscreen bundle in dist/assets",
  );
});

test("Manifest grants unlimitedStorage & Popup awaits START_CAPTURE_FROM_POPUP before closing", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public/manifest.json"), "utf8"),
  );
  assert(
    manifest.permissions.includes("unlimitedStorage"),
    "manifest.json missing unlimitedStorage permission",
  );

  const popupSrc = fs.readFileSync(
    path.join(ROOT, "src/popup/Popup.tsx"),
    "utf8",
  );
  assert(
    /async function startCapture\([^)]*\)[\s\S]*?await chrome\.runtime\.sendMessage\(\{[\s\S]*?START_CAPTURE_FROM_POPUP[\s\S]*?window\.close\(\)/.test(
      popupSrc,
    ),
    "Popup startCapture() must await START_CAPTURE_FROM_POPUP before calling window.close()",
  );
  assert(
    popupSrc.includes("const showingOnboarding = !isActive"),
    "Popup must skip onboarding automatically when capture is already active",
  );
  assert(
    !popupSrc.includes("hasSeenOnboarding"),
    "Popup must restart onboarding on every idle open",
  );
});

test("Local AI polisher drops previousSummary bleed & blocks invented HCI acronym expansions", () => {
  const workerSrc = fs.readFileSync(
    path.join(ROOT, "src/ai/polishWorker.ts"),
    "utf8",
  );
  assert(
    !workerSrc.includes('req.previousSummary || ""'),
    "polishWorker sourceCorpus must NOT include previousSummary (causes snowball hallucinations)",
  );
  assert(
    !workerSrc.includes("Previous Slide Context:"),
    "polishWorker prompt must NOT inject Previous Slide Context",
  );
  assert(
    workerSrc.includes("high-capacity intelligent") &&
      workerSrc.includes("acronymExpansion") &&
      workerSrc.includes("isWebGpuRuntimeError") &&
      workerSrc.includes("destroy") &&
      workerSrc.includes("cleanLatexFormatting") &&
      workerSrc.includes("isTaglishTranscript") &&
      !workerSrc.includes("### <Short Topic Title>"),
    "polishWorker missing invented acronym expansion guard, WebGPU destroy recovery, Taglish grounding, or LaTeX cleanup",
  );
  const latexMatch = workerSrc.match(
    /function cleanLatexFormatting\(text: string\): string \{[\s\S]*?\n\}/,
  );
  const taglishMatch = workerSrc.match(
    /function isTaglishTranscript\(text: string\): boolean \{[\s\S]*?\n\}/,
  );
  assert(latexMatch && taglishMatch, "Could not extract cleanLatexFormatting / isTaglishTranscript");
  const cleanLatex = new Function(
    latexMatch[0].replace(/\(text: string\): string/, "(text)") + "; return cleanLatexFormatting;",
  )();
  const isTaglish = new Function(
    taglishMatch[0].replace(/\(text: string\): boolean/, "(text)") + "; return isTaglishTranscript;",
  )();
  assert.equal(
    cleanLatex("\\[ \\text{Y} = 40 + 5x \\] and \\( Y \\) score"),
    "Y = 40 + 5x and Y score",
    "cleanLatexFormatting must strip raw LaTeX delimiters cleanly",
  );
  assert.equal(
    isTaglish("So ngayon naman is Paano natin siya ipe-perform sa SPSS ano"),
    true,
    "isTaglishTranscript must recognize Taglish lecture speech",
  );
  assert.equal(
    isTaglish("Simple linear regression predicts exam scores from study hours."),
    false,
    "isTaglishTranscript must not flag pure English",
  );
  assert(
    workerSrc.includes("travel\\s+secret") &&
      workerSrc.includes("(?:sub)+topics?") &&
      workerSrc.includes("plainWordCount <= 5") &&
      workerSrc.includes("tokens.length >= 1"),
    "polishWorker must fix JS ASR mishearings, block Subsubtopic outline loops, and enforce short-line grounding",
  );
  const polisherSrc = fs.readFileSync(
    path.join(ROOT, "src/ai/localPolisher.ts"),
    "utf8",
  );
  assert(
    polisherSrc.includes("isWebGpuCrash") &&
      polisherSrc.includes("destroy") &&
      polisherSrc.includes("preferWasmAfterGpuLoss"),
    "localPolisher.ts must reset worker and fall back to wasm after WebGPU device loss or destroy crash",
  );
  assert(
    bgSrc.includes("APPLY_SLIDE_WHISPER_TRANSCRIPT") &&
      bgSrc.includes("OFFSCREEN_ENQUEUE_SAVED_SLIDE") &&
      bgSrc.includes("captureTranscript.verifySlide"),
    "The worker must enqueue saved audio and route verification to the transcription use case",
  );
  for (const bad of [
    "you",
    "You.",
    "you you",
    "Thank you.",
    "Thanks for watching!",
    "[BLANK_AUDIO]",
    "uh",
    "you you you you",
  ]) {
    assert.equal(
      isWhisperHallucination(bad),
      true,
      `Expected "${bad}" to be rejected as Whisper silence hallucination`,
    );
  }
  for (const good of [
    "Dito sa DOM tree makikita natin kung paano binabasa ng browser ang HTML.",
    "Explain inferential statistics and differentiate test types.",
  ]) {
    assert.equal(
      isWhisperHallucination(good),
      false,
      `Expected real lecture sentence "${good}" to pass`,
    );
  }

  const whisperWorkerSrc = fs.readFileSync(
    path.join(ROOT, "src/ai/whisperWorker.ts"),
    "utf8",
  );
  assert(
    whisperWorkerSrc.includes("computeRms(req.samples) < MIN_SPEECH_RMS") &&
      whisperWorkerSrc.includes("isWhisperHallucination"),
    "whisperWorker.ts must guard against silent audio RMS and silence hallucinations",
  );
  const offscreenSrc = fs.readFileSync(
    path.join(ROOT, "src/offscreen/offscreen.ts"),
    "utf8",
  );
  assert(
    !offscreenSrc.includes('check.reason !== "captions-missing"') &&
      offscreenSrc.includes("OFFSCREEN_ENQUEUE_SAVED_SLIDE") &&
      offscreenSrc.includes("isWhisperHallucination") &&
      offscreenSrc.includes("transcribeSamplesLocally") &&
      offscreenSrc.includes('document.createElement("audio")'),
    "offscreen.ts must process saved slides via Web Worker, use native <audio> playback, and block silence hallucinations",
  );
  assert(
    /function enqueueSlideAutoProcess[\s\S]*?canVerifyLiveAudio\(activeWhisperMode, job.durationSec\)/.test(
      offscreenSrc,
    ),
    "offscreen.ts must enqueue sequential per-slide Whisper in auto mode on both CPU and WebGPU (Option A)",
  );
  const appSrc = readJoin([
    "src/App.tsx",
    "src/pages/ReviewPage.tsx",
    "src/pages/useLecturePolishing.ts",
    "src/adapters/driven/printLecturePdf.ts",
    "src/pages/LibraryPage.tsx",
    "src/pages/SettingsPages.tsx",
  ]);
  assert(
    appSrc.includes("useLecturePolishing({") &&
      appSrc.includes("if (automatic) latest.current.onAutoFinishConsumed();") &&
      appSrc.includes("jotdownApp.audio.verifySlideAudio(") &&
      appSrc.includes("Retry Local Transcription") &&
      !appSrc.includes('style={tab === "raw" ? undefined : noteStyle}') &&
      !appSrc.includes("Student profile") &&
      appSrc.includes("Whisper Audio Backup") &&
      appSrc.includes("document.title = safePdfTitle") &&
      appSrc.includes("formatSlideHeading") &&
      appSrc.includes("★ Bookmarked") &&
      appSrc.includes("getSlideQuickNotes"),
    "Lecture Review and Settings must compare audio, expose Whisper toggle, omit dead-end profile badge, and use unified lecture exports",
  );
  const popupSrc = fs.readFileSync(
    path.join(ROOT, "src/popup/Popup.tsx"),
    "utf8",
  );
  assert(
    popupSrc.includes("START_AUDIO_FALLBACK") &&
      popupSrc.includes("SET_CAPTURE_WHISPER_MODE") &&
      popupSrc.includes("Whisper Audio Backup"),
    "Popup.tsx must expose default-ON Whisper Audio Backup switch and auto-attach silent tab audio",
  );
});

test("Whisper comparison requires matching context and preserves original captions", () => {
  const text = "We are going to estimatte the population mean.";
  const original = { id: "one", time: "00:03", speaker: "Instructor", text };
  const spoken = "We are going to estimate the population mean.";
  assert.deepEqual(compare([original], spoken), [
    { ...original, correctedText: spoken },
  ]);
  const timed = { ...original, captionEvents: [{ elapsedMs: 3000, from: 0, text }] };
  assert.deepEqual(compare([timed], spoken), [{
    ...timed,
    correctedText: spoken,
    captionCorrections: [{ offset: text.indexOf("estimatte"), originalLength: 9, correctedLength: 8 }],
  }]);
  assert.deepEqual(
    compare([original], "We are going to explain the population mean."),
    [original],
  );
  assert.deepEqual(
    compare([original], "Today they estimate the population mean."),
    [original],
  );
  assert.deepEqual(compare([original], `${spoken} ${spoken}`), [original]);
  assert.deepEqual(compare([original, { ...original, id: "two" }], spoken), [
    original,
    { ...original, id: "two" },
  ]);
  assert.equal(original.text, text);
});

test("Meet caption state and activation prompt wired across manifest, background, and content", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public/manifest.json"), "utf8"),
  );
  const war = manifest.web_accessible_resources?.[0]?.resources || [];
  assert(
    war.includes("jot/*") && war.includes("logo.png"),
    "manifest web_accessible_resources must expose jot/* and logo.png",
  );
  assert(
    contentSrc.includes("beginCaptionSession") &&
      contentSrc.includes("restoreMeetCaptionSetting") &&
      !contentSrc.includes('code: "KeyC"'),
    "Capture must track caption changes and restore them without a shortcut",
  );
  assert(
    contentSrc.includes("isMeetCaptionToggleButton") &&
      contentSrc.includes("isExplicitTurnOnCaptionsButton") &&
      contentSrc.includes("isExplicitTurnOffCaptionsButton") &&
      contentSrc.includes("getMeetCaptionControls") &&
      contentSrc.includes('jsname="RrG0hf"') &&
      contentSrc.includes(".gPfPb"),
    "content.js missing live-verified 2026 Meet sub-bar auto-caption engine",
  );
  assert(
    contentSrc.includes("startCallEndWatcher") &&
      contentSrc.includes("finishCaptureAndOpenDashboard") &&
      contentSrc.includes("isMeetCallEndedScreen"),
    "content.js missing auto-stop & Dashboard redirect on Meet call end",
  );
  assert(
    contentSrc.includes("startMeetJoinWatcher") &&
      contentSrc.includes("jotdown-meet-prompt") &&
      contentSrc.includes("DISMISS_MEET_PROMPT") &&
      contentSrc.includes("maskMeetCaptions(document)") &&
      contentSrc.includes("ensureMeetCaptionsEnabled()") &&
      contentSrc.includes("ensureFilipinoCaptionLanguage") &&
      contentSrc.includes("setCaptionsHidden") &&
      contentSrc.includes("btn-captions-toggle") &&
      contentSrc.includes("restoreCaptionVisibility()") &&
      contentSrc.includes("Enter lecture title…") &&
      !contentSrc.includes("prompt-btn-dashboard") &&
      !contentSrc.includes("jotdown-caption-hint") &&
      !contentSrc.includes("void localAudio.startLocalTabAudioCapture()"),
    "Content script must enable Filipino captions, expose CC show/hide toggle, restore visibility, and avoid modal getDisplayMedia banner",
  );
  assert(
    bgSrc.includes("MEET_CALL_STATUS") &&
      bgSrc.includes("extractMeetRoomCodeFromUrl") &&
      bgSrc.includes("SAVE_LOCAL_SLIDE_AUDIO") &&
      bgSrc.includes("captureAnnotations.preview(query)") &&
      contentSrc.includes("assets/live-transcript.js") &&
      contentSrc.includes("IGNORED_CAPTION_TEXT_RE") &&
      contentSrc.includes("setSlideTransitionHold") &&
      contentSrc.includes("CAPTION_SEGMENT_ROTATE_MS") &&
      /UPDATE_ACTIVE_CAPTURE_SUBJECT[\s\S]*?captureSession\.rename\(message\.lectureId, message\.subject, message\.confirmedTitle\)/.test(
        bgSrc,
      ),
    "background.js / content.js missing Meet badge, room-exit redirect, Live Preview timestamps, language-picker filter, or subject rename",
  );
});

test("Shared Space routes sends through the sharing use case and keeps the chunked WebRTC transport", () => {
  const peerSrc = fs.readFileSync(
    path.join(ROOT, "src/p2p/sharedSpacePeer.ts"),
    "utf8",
  );
  const sharedUiSrc = fs.readFileSync(
    path.join(ROOT, "src/components/SharedSpace.tsx"),
    "utf8",
  );
  const wiring = fs.readFileSync(path.join(ROOT, "src/composition/sharedSpace.ts"), "utf8");
  assert(
    peerSrc.includes("SharedSpacePeerManager") &&
      peerSrc.includes("LECTURE_CHUNK_START") &&
      peerSrc.includes("LECTURE_CHUNK_END") &&
      peerSrc.includes("TRANSFER_ACK"),
    "The peer manager must send chunks and wait for acknowledgment",
  );
  assert(
    sharedUiSrc.includes("createSharedSpaceSession") &&
      sharedUiSrc.includes(".sendLectureToPeer(") &&
      sharedUiSrc.includes("connectToCode") &&
      sharedUiSrc.includes("onReceiveLecture") &&
      !sharedUiSrc.includes(".sendLecture(") &&
      wiring.includes("new ShareLectureUseCases(new PeerJsTransferAdapter(manager)"),
    "SharedSpace.tsx must send through the sharing use case wired to the WebRTC adapter",
  );
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) process.exit(1);
