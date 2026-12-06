import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { Script } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import * as captionQuality from "../src/core/domain/captionQuality.ts";
import * as exportDocument from "../src/core/domain/exportDocument.ts";
import * as lectureDomain from "../src/core/domain/lecture.ts";
import * as speakerAppearance from "../src/presentation/speakerAppearance.ts";
import { compareMeetCaptions as compare } from "../src/core/domain/whisperComparison.ts";
import { normalizeSpaceCode } from "../src/core/domain/lectureSharing.ts";
import { ShareLectureUseCases } from "../src/core/usecases/ShareLectureUseCases.ts";
import { PeerJsTransferAdapter } from "../src/adapters/driven/PeerJsTransferAdapter.ts";
import { cancelLocalPolish, polishSlideLocally } from "../src/ai/localPolisher.ts";
import * as polishOutput from "../src/ai/polishOutput.ts";
import * as polishPrompt from "../src/ai/polishPrompt.ts";
import * as polishTranscript from "../src/ai/polishTranscript.ts";
import * as sharedSpaceStyles from "../src/components/sharedSpace/styles.ts";
import { installBackground, installInferenceWorker, loadTypeScript, readSource, runClassicScript } from "./runtime-test-fixtures.mjs";

const { evaluateCaptionQuality } = captionQuality;
const ROOT = process.cwd();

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

console.log(
  "\nJotDown Core Verification Suite\n-------------------------------",
);

await test("Gibberish detector flags real Google Meet Taglish hallucinations", () => {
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

await test("Gibberish detector passes clean English lecture sentences without false triggers", () => {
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

const window = {};
runClassicScript("public/content/slide-math.js", {
  window,
  document: { createElement: () => ({ getContext: () => null }) },
});
const diffApi = window.__JOTDOWN_SLIDE_MATH__;

await test("isNearBlackFrame skips blank black loading frames while preserving dark-theme slides", () => {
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

await test("64x36 mean-centered diff ignores uniform WebRTC brightness/exposure shifts", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const base = new Uint8Array(size).fill(210);
  for (let i = 200; i < 400; i++) base[i] = 70; // slide title block
  const brighter = new Uint8Array(size);
  for (let i = 0; i < size; i++) brighter[i] = Math.min(255, base[i] + 22);
  assert.equal(diffApi.isSlideChanged(base, brighter), false);
});

await test("64x36 mean-centered diff ignores small laser pointer / red underline (<2% pixels)", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const base = new Uint8Array(size).fill(220);
  const annotated = new Uint8Array(base);
  for (let i = 600; i < 625; i++) annotated[i] = 110; // ~1.1% red underline
  assert.equal(diffApi.isSlideChanged(base, annotated), false);
});

await test("64x36 mean-centered diff detects same-template text slide transition (~12% text change)", () => {
  const size = diffApi.DIFF_GRID_W * diffApi.DIFF_GRID_H;
  const slideA = new Uint8Array(size).fill(225);
  for (let i = 200; i < 420; i++) slideA[i] = 85;
  const slideB = new Uint8Array(size).fill(225);
  for (let i = 700; i < 920; i++) slideB[i] = 85;
  assert.equal(diffApi.isSlideChanged(slideA, slideB), true);
});

await test("Extension scripts pass Node syntax check & dist/ build contains all MV3 bundles", () => {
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


await test("The extension packages storage permission and in-call assets", () => {
  const manifest = JSON.parse(readSource("public/manifest.json"));
  const resources = manifest.web_accessible_resources.flatMap(({ resources }) => resources);
  assert(manifest.permissions.includes("unlimitedStorage"));
  assert(resources.includes("jot/*"));
  assert(resources.includes("logo.png"));
  assert(fs.existsSync(path.join(ROOT, "dist", "logo.png")));
});

await test("The service worker routes capture commands and returns their results", async () => {
  const calls = [];
  const record = (name, response) => async (...args) => {
    calls.push([name, ...structuredClone(args)]);
    return response;
  };
  const { request, popup } = installBackground({
    captureSession: {
      start: record("start", { status: "started" }),
      finish: record("finish", { status: "discarded", lectureId: "lecture" }),
      rename: record("rename", { status: "saved" }),
    },
    captureAnnotations: {
      saveQuickNote: record("note", { status: "saved" }),
      saveBookmark: record("bookmark", { status: "saved" }),
    },
    captureTranscript: { editSlide: record("edit", { status: "saved" }) },
    captureSlide: { execute: record("slide", { status: "saved" }) },
    captureCaption: { execute: record("caption", { status: "saved" }) },
  });

  const lectureId = "lecture";
  const slideId = "slide";
  const start = { action: "START_CAPTURE_SESSION", subject: "Lecture", permissionConfirmed: true };
  const note = { action: "UPDATE_SLIDE_QUICK_NOTE", lectureId, slideId, text: "Review this" };
  const bookmark = { action: "CAPTURE_BOOKMARK", lectureId, slideId, note: "Exam" };
  const edit = { action: "UPDATE_SLIDE_FIELDS", lectureId, slideId, fields: { personal: "Notes" } };
  const slide = { action: "CAPTURE_SLIDE", lectureId, imageDataUrl: "data:image/png;base64,AA==" };
  const caption = { action: "CAPTURE_CAPTION", lectureId, slideId, segment: { text: "An example" } };
  assert.deepEqual(await request(start), { status: "started" });
  assert.equal(calls[0][1].tabId, 7);
  assert.equal(calls[0][1].subject, start.subject);
  for (const command of [note, bookmark, edit, slide, caption]) {
    assert.deepEqual(await request(command), { status: "saved" });
  }
  assert.deepEqual(await request({ action: "UPDATE_ACTIVE_CAPTURE_SUBJECT", lectureId, subject: "Renamed" }, popup), { status: "saved" });
  assert.deepEqual(await request({ action: "DISCARD_CAPTURE_SESSION", lectureId, duration: "00:20" }), { status: "discarded" });
  assert.deepEqual(calls.slice(1), [
    ["note", note], ["bookmark", bookmark], ["edit", edit, false], ["slide", slide], ["caption", caption],
    ["rename", lectureId, "Renamed", undefined],
    ["finish", { tabId: 7, lectureId, duration: "00:20", nextRoom: undefined, discard: true }],
  ]);
});

await test("Popup capture waits for consent and forwards the requested capture to Chrome", async () => {
  const calls = [];
  const { dispatch, request, popup } = installBackground({
    captureStartPending: false,
    startCaptureFromPopup: async (...args) => {
      calls.push(args);
      return { status: "started", lectureId: "lecture" };
    },
  });
  const command = {
    action: "START_CAPTURE_FROM_POPUP", tabId: 7, subject: "Statistics", captureWhisperMode: "off",
  };
  const replies = [];
  assert.equal(dispatch(command, popup, (reply) => replies.push(reply.status)), false);
  assert.equal(dispatch({ ...command, permissionConfirmed: true }, { url: "https://meet.google.com/abc-defg-hij" },
    (reply) => replies.push(reply.status)), false);
  assert.deepEqual(replies, ["permission_required", "permission_required"]);
  assert.deepEqual(calls, []);
  assert.deepEqual(await request({ ...command, permissionConfirmed: true }, popup), { status: "started", lectureId: "lecture" });
  assert.deepEqual(calls, [[7, "Statistics", undefined, "off"]]);
});

await test("Local AI polisher recovers from WebGPU loss and keeps notes grounded in the current slide", async () => {
  const loads = [];
  const prompts = [];
  const worker = installInferenceWorker("src/ai/polishWorker.ts", async (_, __, { device }) => {
    loads.push(device);
    return async (messages) => {
      prompts.push(messages.at(-1).content);
      if (device === "webgpu") throw new Error("WebGPU device was destroyed");
      return [{ generated_text: [
        "### Linear Regression",
        "Linear regression predicts expenses.",
        "- Linear regression predicts expenses.",
        "Subsubtopic Advanced Methods",
        "High-Capacity Intelligent Devices (HCI) were developed in 1998.",
        "The JavaScript example uses y = \\frac{40}{5}.",
      ].join("\n") }];
    };
  }, {
    "./polishOutput.ts": polishOutput,
    "./polishPrompt.ts": polishPrompt,
    "./polishTranscript.ts": polishTranscript,
  }, {
    caches: {
      open: async () => ({
        keys: async () => [{ url: "https://models.test/Qwen/Qwen2.5-0.5B-Instruct/model.onnx" }],
      }),
    },
  });
  assert.equal(worker.env.useBrowserCache, true);
  const request = {
    type: "POLISH_SLIDE", requestId: "polish", modelId: "Qwen2.5-0.5B-Instruct",
    slideNumber: 1, slideTitle: "Linear Regression",
    rawTranscript: "Linear regression predicts expenses. Sa mga examples natin, the travel secret example uses y = 40 divided by 5. Expenses are measured against income and the same equation can predict new observations when the relationship is stable.",
    previousSummary: "Previous lecture covered High-Capacity Intelligent Devices (HCI), archaeology, and 1998.",
  };
  const result = await worker.request(request);
  assert.equal(result.type, "RESULT", result.error);
  assert.equal(result.device, "wasm");
  assert.deepEqual(loads, ["webgpu", "wasm"]);
  assert(prompts.every((prompt) => prompt.includes("JavaScript example") && !prompt.includes("archaeology")));
  assert.match(result.markdown, /Linear regression predicts expenses/);
  assert.equal(result.markdown.split("Linear regression predicts expenses").length, 2);
  assert.match(result.markdown, /\(40\) \/ \(5\)/);
  assert.doesNotMatch(result.markdown, /High-Capacity|1998|Subsubtopic/i);

  const short = await worker.request({ ...request, requestId: "short", rawTranscript: "Linear regression predicts expenses." });
  assert.equal(short.type, "RESULT", short.error);
  assert.match(short.markdown, /Linear regression predicts expenses/i);
  assert.equal(prompts.length, 2, "Short slides should skip model inference");
});

await test("Whisper rejects silent audio and hallucinations before delivering a result", async () => {
  let loads = 0;
  let transcript = "Thank you for watching.";
  const worker = installInferenceWorker("src/ai/whisperWorker.ts", async () => {
    loads++;
    return async () => ({ text: transcript });
  }, { "../core/domain/captionQuality": captionQuality });
  const request = { type: "TRANSCRIBE_AUDIO", requestId: "whisper", slideNumber: 1 };
  const silence = await worker.request({ ...request, samples: new Float32Array(160) });
  assert.equal(silence.type, "ERROR");
  assert.match(silence.error, /silent/);
  assert.equal(loads, 0);
  const speech = new Float32Array(160).fill(0.12);
  const hallucination = await worker.request({ ...request, samples: speech });
  assert.equal(hallucination.type, "ERROR");
  transcript = "Statistics estimate the population mean using observations from a sample.";
  const result = await worker.request({ ...request, samples: speech });
  assert.equal(result.type, "RESULT", result.error);
  assert.equal(result.text, transcript);
  assert.equal(loads, 1);
});

await test("The polishing client restarts a failed worker and keeps later requests on WASM", async () => {
  const workerDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const requests = [];
  let terminated = 0;
  class TestWorker extends EventTarget {
    postMessage(message) {
      requests.push(message);
      const { requestId, modelId } = message;
      const data = message.forceDevice
        ? { type: "RESULT", requestId, modelId, device: "wasm", markdown: "### Regression\nLinear regression predicts expenses." }
        : { type: "ERROR", requestId, error: "WebGPU device was destroyed" };
      queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data })));
    }
    terminate() { terminated++; }
  }

  Object.defineProperty(globalThis, "Worker", { configurable: true, value: TestWorker });
  try {
    const params = {
      modelId: "Qwen2.5-0.5B-Instruct", slideNumber: 1, slideTitle: "Regression",
      rawTranscript: "Linear regression predicts expenses.",
    };
    const recovered = await polishSlideLocally(params);
    assert.equal(recovered.device, "wasm");
    assert.match(recovered.html, /Linear regression predicts expenses/);
    assert.equal(terminated, 1);
    await polishSlideLocally(params);
    assert.deepEqual(requests.map(({ forceDevice }) => forceDevice), [undefined, "wasm", "wasm"]);
  } finally {
    cancelLocalPolish();
    if (workerDescriptor) Object.defineProperty(globalThis, "Worker", workerDescriptor);
    else delete globalThis.Worker;
  }
});

await test("Whisper comparison requires matching context and preserves original captions", () => {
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


await test("PDF printing uses the lecture title and renders bookmarks and quick notes", async () => {
  const previousTitle = "JotDown Dashboard";
  let printTitle;
  let printHtml;
  let afterPrint;
  let removed = false;
  const frame = {
    style: {},
    remove: () => { removed = true; },
    contentWindow: {
      document: {
        open() {},
        write: (html) => { printHtml = html; },
        close() {},
        querySelectorAll: () => [],
      },
      addEventListener: (_, callback) => { afterPrint = callback; },
      focus() {},
      print: () => { printTitle = document.title; },
    },
  };
  const document = { title: previousTitle, body: { appendChild() {} }, createElement: () => frame };
  const { printLecturePdf } = loadTypeScript("src/adapters/driven/printLecturePdf.ts", {
    "../../presentation/speakerAppearance": speakerAppearance,
    "../../core/domain/lecture": lectureDomain,
    "../../core/domain/exportDocument": exportDocument,
  }, { document, window: { setTimeout() {}, addEventListener() {} } });
  printLecturePdf({
    id: "lecture", title: "Statistics", date: "2026-12-06", slides: [{
      id: "slide", title: "Population Mean", number: 1, time: "00:12", transcript: [],
      quickNotes: [{ id: "note", text: "Check the assumptions", time: "00:15" }],
    }],
  }, {
    mode: "raw",
    bookmarks: [{ lectureId: "lecture", slideId: "slide", note: "Review this example", timestamp: "00:12" }],
  });
  await new Promise(setImmediate);
  assert.equal(printTitle, "Statistics - Raw Transcript");
  assert.match(printHtml, /Population Mean/);
  assert.match(printHtml, /★ Bookmarked/);
  assert.match(printHtml, /Review this example/);
  assert.match(printHtml, /Check the assumptions/);
  afterPrint();
  assert.equal(document.title, previousTitle);
  assert.equal(removed, true);
});

await test("Shared Space displays passcode entry, transfer preview, and the saved receipt", () => {
  const card = loadTypeScript("src/components/sharedSpace/Card.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "./styles": sharedSpaceStyles,
  });
  const { ReceiveLecture } = loadTypeScript("src/components/sharedSpace/ReceiveLecture.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "./Card": card,
    "./styles": sharedSpaceStyles,
  });
  const render = (props) => renderToStaticMarkup(createElement(ReceiveLecture, {
    code: "123456", ready: true, busy: false, feedback: "", preview: null, receipt: null,
    onCodeChange() {}, onSubmit() {}, onSave() {}, onOpenLecture() {}, ...props,
  }));
  const transfer = {
    fromName: "Sam", includedItems: ["Lecture slides", "Raw transcript"],
    note: "Review this before class.", lecture: { id: "lecture", title: "Statistics", slides: [{}] },
  };

  const idle = render();
  assert.match(idle, /Six-digit passcode/);
  assert.match(idle, /Enter a passcode to see what the sender shared\./);
  const disabledPasscodeButton = /<button[^>]*\sdisabled=""[^>]*>Check passcode/;
  assert.doesNotMatch(idle, disabledPasscodeButton);
  assert.match(render({ code: "12345" }), disabledPasscodeButton);
  assert.match(render({ ready: false }), disabledPasscodeButton);
  assert.match(render({ busy: true }), /Waiting for the lecture from the sender\./);
  assert.match(render({ feedback: "Invalid passcode" }), /role="alert"[^>]*>Invalid passcode/);

  const preview = render({ preview: transfer });
  assert.match(preview, /From Sam · 1 slide/);
  assert.match(preview, /Raw transcript/);
  assert.match(preview, /Review this before class\./);
  assert.match(preview, /Save to My Library/);
  assert.match(preview, disabledPasscodeButton);
  assert.doesNotMatch(preview, /was saved to My Library/);

  const saved = render({ receipt: transfer });
  assert.match(saved, /Statistics was saved to My Library\./);
  assert.match(saved, /Open lecture/);
});

await test("Shared Space reconstructs chunked transfers and waits for the matching acknowledgment", async () => {
  const peers = new Map();
  class TestPeer extends EventEmitter {
    constructor(id) {
      super();
      peers.set(id, this);
    }
    destroy() {}
  }

  const { SharedSpacePeerManager } = loadTypeScript("src/p2p/sharedSpacePeer.ts", {
    peerjs: { default: TestPeer },
    "../adapters/driven/BrowserSharedSpaceStorage": {},
    "../core/domain/lectureSharing": { normalizeSpaceCode },
  }, { TextEncoder, window: { setTimeout, clearTimeout } });

  const callbacks = {
    onCodeChange() {}, onStatusChange() {}, onPeersChange() {}, onTransferProgress() {}, onTransferAck() {},
  };
  let received;
  const sender = new SharedSpacePeerManager("Sender", "JOT-1234", [], callbacks);
  const recipient = new SharedSpacePeerManager("Recipient", "JOT-4321", [], {
    ...callbacks,
    onLectureReceived(transfer) { received = transfer; },
  });

  const sent = [];
  const outgoing = Object.assign(new EventEmitter(), { peer: "jotdown-space-JOT4321", open: true });
  const incoming = Object.assign(new EventEmitter(), { peer: "jotdown-space-JOT1234", open: true });
  outgoing.send = (message) => {
    sent.push(message);
    incoming.emit("data", message);
  };
  let ack;
  incoming.send = (message) => {
    if (message.type === "TRANSFER_ACK") ack = message;
    else outgoing.emit("data", message);
  };
  outgoing.close = () => outgoing.emit("close");
  incoming.close = () => incoming.emit("close");

  try {
    peers.get(incoming.peer).emit("connection", outgoing);
    peers.get(outgoing.peer).emit("connection", incoming);
    const connection = await sender.connectToCode("4321");
    assert.equal(connection.ok, true);
    const useCases = new ShareLectureUseCases(new PeerJsTransferAdapter(sender), () => "received-lecture");
    const imageDataUrl = "data:image/png;base64," + "A".repeat(35000);
    const lecture = {
      id: "lecture", title: "Statistics", slides: [{
        id: "slide", transcript: [], imageDataUrl, personal: "Private notes", polished: "Private polished notes",
      }],
    };
    let settled = false;
    const transfer = useCases.sendLectureToPeer({
      peerId: connection.peerId, lecture, scope: "raw", requestId: "request-1",
    }).then((result) => {
      settled = true;
      return result;
    });

    assert(sent.filter(({ type }) => type === "LECTURE_CHUNK").length > 1, "The image must span multiple chunks");
    assert.equal(received.lecture.slides[0].imageDataUrl, imageDataUrl);
    assert.equal(received.lecture.slides[0].personal, "");
    assert.doesNotMatch(received.lecture.slides[0].polished, /Private polished notes/);
    assert.equal(received.requestId, "request-1");

    outgoing.emit("data", { ...ack, transferId: "another-transfer" });
    await new Promise(setImmediate);
    assert.equal(settled, false, "An unrelated acknowledgment cannot complete the transfer");
    outgoing.emit("data", ack);
    const result = await transfer;
    assert.equal(result.ok, true);
    assert.equal(result.totalBytes, Buffer.byteLength(JSON.stringify(received.lecture)));
  } finally {
    sender.destroy();
    recipient.destroy();
  }
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) process.exit(1);
