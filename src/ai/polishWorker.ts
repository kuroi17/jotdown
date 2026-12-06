import { env, pipeline } from "@huggingface/transformers";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import type { LocalAiModelId } from "../core/domain/lecture";

const MODEL_REPOS: Record<LocalAiModelId, string> = {
  "Qwen2.5-0.5B-Instruct": "onnx-community/Qwen2.5-0.5B-Instruct",
  "SmolLM2-360M-Instruct": "HuggingFaceTB/SmolLM2-360M-Instruct",
};

// Configure local ONNX Runtime WASM binaries (Chrome MV3 CSP-safe, zero CDN or blob: script imports)
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
if (env.backends?.onnx?.wasm) {
  const ortBase = new URL("/ort/", self.location.origin).href;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: `${ortBase}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: new URL(ortWasmUrl, self.location.origin).href,
  };
  if (!self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
}

type PolishRequest =
  | {
      type: "POLISH_SLIDE";
      requestId: string;
      modelId: LocalAiModelId;
      slideNumber: number;
      slideTitle: string;
      lectureTitle?: string;
      rawTranscript: string;
      previousSummary?: string;
      forceDevice?: "wasm";
    }
  | {
      type: "PREWARM_MODEL";
      modelId: LocalAiModelId;
    };

let loadedModelId: LocalAiModelId | null = null;
let loadedDevice: "webgpu" | "wasm" = "wasm";
let forceWasm = false;
let receivedPolishRequest = false;
let loadingRequestId = "prewarm";
let generatorPromise: Promise<any> | null = null;

function isWebGpuRuntimeError(message: string): boolean {
  return /webgpu|wgpu|mapasync|device was lost|gpubuffer|onrun|out of memory|destroy/i.test(message);
}

async function requestPersistentStorage(): Promise<void> {
  try {
    if (self.navigator?.storage?.persist) {
      await self.navigator.storage.persist();
    }
  } catch {
  }
}

async function isModelCached(repoId: string): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    return keys.some((req) => req.url.includes(repoId) && /\.onnx/i.test(req.url));
  } catch {
    return false;
  }
}

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {
  }
  return "wasm";
}

async function getGenerator(
  modelId: LocalAiModelId,
  requestId: string,
  forceDevice?: "wasm",
) {
  if (forceDevice === "wasm") {
    forceWasm = true;
  }
  const mustSwitchToWasm = forceWasm && loadedDevice === "webgpu";
  if (generatorPromise && loadedModelId === modelId && !mustSwitchToWasm) {
    if (requestId !== "prewarm") loadingRequestId = requestId;
    return generatorPromise;
  }

  generatorPromise = null;
  loadedModelId = modelId;
  loadingRequestId = requestId;
  const repoId = MODEL_REPOS[modelId] || MODEL_REPOS["Qwen2.5-0.5B-Instruct"];
  const loadWith = async (device: "webgpu" | "wasm", dtype: "q4" | "q8", cachedLocally: boolean) => {
    loadedDevice = device;
    if (loadingRequestId !== "prewarm") {
      self.postMessage({
        type: "PROGRESS",
        requestId: loadingRequestId,
        stage: "loading",
        modelId,
        device,
        progress: 0,
        message: cachedLocally
          ? `Loading cached ${modelId} (${device.toUpperCase()})…`
          : `Downloading ${modelId} (${device.toUpperCase()})…`,
      });
    }

    return pipeline("text-generation", repoId, {
      device,
      dtype,
      progress_callback: (info: any) => {
        if (loadingRequestId === "prewarm") return;
        if (info?.status === "progress" && typeof info.progress === "number") {
          const pct = Math.round(info.progress);
          self.postMessage({
            type: "PROGRESS",
            requestId: loadingRequestId,
            stage: "loading",
            modelId,
            device,
            progress: pct,
            file: info.file || "",
            message: cachedLocally
              ? `Loading cached ${modelId} (${device.toUpperCase()}) — ${pct}%`
              : `Downloading ${modelId} (${device.toUpperCase()}) — ${pct}%`,
          });
        } else if (info?.status === "ready") {
          self.postMessage({
            type: "PROGRESS",
            requestId: loadingRequestId,
            stage: "ready",
            modelId,
            device,
            progress: 100,
            message: `${modelId} ready (${device.toUpperCase()})`,
          });
        }
      },
    });
  };

  generatorPromise = (async () => {
    await requestPersistentStorage();
    const preferredDevice = forceWasm ? "wasm" : await detectDevice();
    const cachedLocally = await isModelCached(repoId);
    try {
      return await loadWith(preferredDevice, "q4", cachedLocally);
    } catch {
      if (preferredDevice === "webgpu") {
        try {
          return await loadWith("wasm", "q4", cachedLocally);
        } catch {
          return await loadWith("wasm", "q8", cachedLocally);
        }
      }
      return await loadWith("wasm", "q8", cachedLocally);
    }
  })().catch((err) => {
    generatorPromise = null;
    loadedModelId = null;
    throw err;
  });

  return generatorPromise;
}

function stripTimestamps(raw: string): string {
  return raw
    .replace(/\(\d{1,2}:\d{2}(?::\d{2})?\)\s*/g, "")
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*[—–-]\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normWord(w: string): string {
  return (w || "").toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

function cleanAsrTranscript(raw: string): string {
  let text = stripTimestamps(raw);
  if (!text) return "";

  const replacements: [RegExp, string][] = [
    [/\b(?:ag|ag-)\s+agenda\b/gi, "agenda"],
    [/\b(?:co|coh)\s+cohort\b/gi, "cohort"],
    [/\bcohort\s+of\s+boarding\b/gi, "cohort offboarding"],
    [/\bcourt\s+of\s+boarding\b/gi, "cohort offboarding"],
    [/\bof\s+boarding\s+and\s+wrapping\s+up\b/gi, "offboarding and wrapping up"],
    [/\b(?:sub\s+)+submit(ted|s|ting)?\b/gi, "submit$1"],
    [/\b(?:certific\s+)+certificate(s)?\b/gi, "certificate$1"],
    [/\b(?:requ\s+)+requirement(s)?\b/gi, "requirement$1"],
    [/\b(?:exper\s+)+experience(s)?\b/gi, "experience$1"],
    [/\b(?:complet\s+)+complete(ly|d)?\b/gi, "complete$1"],
    [/\b(?:ess|essent)\s+essentially\b/gi, "essentially"],
    [/\b(?:orient\s+)+orientation\b/gi, "orientation"],
    [/\b(?:deliver\s+)+deliverables\b/gi, "deliverables"],
    [/\b(?:con\s+)+connection(s)?\b/gi, "connection$1"],
    [/\b(?:peel\s+)+peeling(s)?\b/gi, "peeling$1"],
    [/\b(?:tos|toes)\s+and\s+(?:jan|jam)\b/gi, "toast and jam"],
    [/\bdosan\s+(?:jan\s+)?jam\b/gi, "toast and jam"],
    [/\btosin\s+(?:jan\s+)?(?:janelle|jam)\b/gi, "toast and jam"],
    [/\bkey\s+shaped(?:ness)?\s+evolution\b/gi, "T-shaped evolution"],
    [/\b(?:ea\s+ear\s+)+ea(?:f|rl)?\b/gi, "EAF"],
    // Tech & Mobile App Dev (Flutter/Dart/UI/UX) speech mishearings
    [/\b(?:upper|upper\s+the)\s+(?:tower|power)\b/gi, "AppBar"],
    [/\bapp\s+bar\b/gi, "AppBar"],
    [/\bbottom\s+navigation\s*(?:bar)?\b/gi, "BottomNavigationBar"],
    [/\bfloating\s+action\s+button\b/gi, "FloatingActionButton"],
    [/\bscaffold\b/gi, "Scaffold"],
    [/\b(?:platter|plater)\b/gi, "Flutter"],
    [/\b(?:oppo(?:sel|sal)|opposel)\b/gi, "proposal"],
    [/\bdimpune\b/gi, "proposal"],
    [/\b(?:nabalita\s+and|nabalita)\b/gi, "nabalitaan"],
    [/\b(?:if\s+pakistan|pakistan)\b/gi, "if practical"],
    [/\b(?:st\s+jpunited|st\s+punited|sdg\s+united)\b/gi, "SDG"],
    [/\byo\s+yino\s+pina\b/gi, "'yung pinaka"],
    [/\bany\s+sdg\b/gi, "any SDG"],
    [/\bchaos\s+hardware\b/gi, "kiosk hardware"],
    [/\blighting\s+gestures\b/gi, "writing gestures"],
    [/\bdeficients\b/gi, "deaf individuals"],
    [/\bhelicom\b/gi, "healthcare communication"],
    [/\bmiddle\s+college\b/gi, "medical clinics"],
    [/\bmangas\b/gi, "barangays"],
    [/\bneville\b/gi, "level"],
    [/\bpuns\s+needed\b/gi, "funds needed"],
    // HCI & Mobile Computing ASR corrections
    [/\bpdas\b/gi, "PDAs"],
    [/\bgpsilometers\b/gi, "GPS and accelerometers"],
    [/\bbuilt\s+incense\s+source\b/gi, "built-in sensors"],
    [/\bresponsible\s+web\s+design\b/gi, "responsive web design"],
    [/\boperational\s+digital\s+assistance\b/gi, "Personal Digital Assistants"],
    [/\bvariable\s+devices\b/gi, "wearable devices"],
    // Statistics / SPSS Taglish ASR corrections
    [/\b(?:ragrestion|arrograssion|nag-gression)\b/gi, "regression"],
    [/\bliner\s+regression\b/gi, "linear regression"],
    [/\banalized\b/gi, "analyze"],
    [/\bauto\s+matically\b/gi, "automatically"],
    [/\binferencial\b/gi, "inferential"],
    // JavaScript / Programming Taglish ASR corrections
    [/\b(?:travel\s+secret|world\s+travel\s+script|drop\s+the\s+script|javascription(?:s)?)\b/gi, "JavaScript"],
    [/\bsquartion\b/gi, "coercion"],
    [/\bprevick\b/gi, "predict"],
    [/\bsintaksis\b/gi, "syntax"],
    [/\bsupercipate\b/gi, "participate"],
    [/\bconditional\s+looks\b/gi, "conditional loops"],
    [/\bfunctions\s+and\s+aries\b/gi, "functions and arrays"],
    [/\b(?:um|uh|ah|erm)\b[,.]?\s*/gi, " "],
    [/\b(?:okay\s+so|so\s+okay|so\s+with\s+that)\b[,.]?\s*/gi, " "],
  ];

  for (const [pattern, rep] of replacements) {
    text = text.replace(pattern, rep);
  }

  const words = text.split(/\s+/).filter(Boolean);
  const deduped: string[] = [];
  let run = 0;
  for (const w of words) {
    const nw = normWord(w);
    if (deduped.length > 0 && nw && nw === normWord(deduped[deduped.length - 1])) {
      run++;
      if (run >= 1) continue;
    } else {
      run = 0;
    }
    deduped.push(w);
  }

  return deduped.join(" ").replace(/\s+/g, " ").trim();
}

// Sample full coverage (start, middle, end) for long slides instead of blindly truncating at 1,800 chars
function sampleFullSlideTranscript(cleaned: string, maxChars = 2200): string {
  if (cleaned.length <= maxChars) return cleaned;

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  if (sentences.length <= 4) {
    const third = Math.floor(maxChars / 3);
    const midStart = Math.floor(cleaned.length / 2) - Math.floor(third / 2);
    return `${cleaned.slice(0, third).trim()} ... ${cleaned.slice(midStart, midStart + third).trim()} ... ${cleaned.slice(-third).trim()}`;
  }

  const seenKeys = new Set<string>();
  const highSignal: string[] = [];
  for (const s of sentences) {
    const key = s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .split(/\s+/)
      .slice(0, 7)
      .join(" ");
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (/^(?:give me a second|it's seriously so small|too small again|all right then|of course)$/i.test(s)) {
      continue;
    }
    highSignal.push(s);
  }

  const joined = highSignal.join(" ");
  if (joined.length <= maxChars) return joined;

  const startBudget = Math.floor(maxChars * 0.42);
  const midBudget = Math.floor(maxChars * 0.28);
  const endBudget = maxChars - startBudget - midBudget;

  const startPart: string[] = [];
  let len = 0;
  let startIdx = 0;
  while (startIdx < highSignal.length && len + highSignal[startIdx].length <= startBudget) {
    startPart.push(highSignal[startIdx]);
    len += highSignal[startIdx].length + 1;
    startIdx++;
  }

  const endPart: string[] = [];
  len = 0;
  let endIdx = highSignal.length - 1;
  while (endIdx > startIdx && len + highSignal[endIdx].length <= endBudget) {
    endPart.unshift(highSignal[endIdx]);
    len += highSignal[endIdx].length + 1;
    endIdx--;
  }

  const midPart: string[] = [];
  if (endIdx >= startIdx) {
    const midCenter = Math.floor((startIdx + endIdx) / 2);
    len = 0;
    for (let i = midCenter; i <= endIdx && len + highSignal[i].length <= midBudget; i++) {
      midPart.push(highSignal[i]);
      len += highSignal[i].length + 1;
    }
  }

  return [...startPart, ...midPart, ...endPart].join(" ");
}

function formatShortOrTransitionSlide(
  cleanedText: string,
  req: Extract<PolishRequest, { type: "POLISH_SLIDE" }>,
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

function buildMessages(
  cleanedTranscript: string,
  req: Extract<PolishRequest, { type: "POLISH_SLIDE" }>,
) {
  const slideCtx =
    req.slideTitle && !/^Slide \d+$/i.test(req.slideTitle)
      ? `Slide ${req.slideNumber} (${req.slideTitle})`
      : `Slide ${req.slideNumber}`;
  const lectureCtx = req.lectureTitle ? ` | ${req.lectureTitle}` : "";

  return [
    {
      role: "system",
      content:
        "Rewrite this spoken lecture transcript (English or Taglish) into clean, factual English study notes.\n" +
        "Rules:\n" +
        "- Translate Tagalog/Taglish phrases into clear English while keeping ONLY facts stated in the transcript.\n" +
        "- Never invent topics, years, or acronym expansions.\n" +
        "- Write plain math like y = 40 + 5x (no LaTeX backslashes).\n" +
        "- Use flat bullets only (never write Subtopic, Subsubtopic, or Objective headings).\n" +
        "- Output ONLY:\n" +
        "### Concise Heading\n" +
        "One clear summary sentence.\n" +
        "- **Concept:** Factual detail (1 to 3 bullets).",
    },
    {
      role: "user",
      content: `${slideCtx}${lectureCtx}\nTranscript:\n${cleanedTranscript}`,
    },
  ];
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
  req: Extract<PolishRequest, { type: "POLISH_SLIDE" }>,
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

function verifyAndCleanModelOutput(
  rawMarkdown: string,
  cleanedTranscript: string,
  req: Extract<PolishRequest, { type: "POLISH_SLIDE" }>,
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

function extractGeneratedText(output: any): string {
  const first = Array.isArray(output) ? output[0] : output;
  const gen = first?.generated_text;
  if (typeof gen === "string") return gen.trim();
  if (Array.isArray(gen) && gen.length > 0) {
    const last = gen[gen.length - 1];
    if (typeof last?.content === "string") return last.content.trim();
  }
  return "";
}

self.onmessage = async (event: MessageEvent<PolishRequest>) => {
  const req = event.data;
  if (!req) return;

  if (req.type === "PREWARM_MODEL") {
    const repoId = MODEL_REPOS[req.modelId] || MODEL_REPOS["Qwen2.5-0.5B-Instruct"];
    if (!receivedPolishRequest && await isModelCached(repoId) && !receivedPolishRequest) {
      getGenerator(req.modelId, "prewarm").catch(() => {});
    }
    return;
  }

  if (req.type !== "POLISH_SLIDE") return;
  receivedPolishRequest = true;

  try {
    const cleanedTranscript = cleanAsrTranscript(req.rawTranscript);
    const plainWords = cleanedTranscript.split(/\s+/).filter(Boolean);

    if (plainWords.length < 30) {
      self.postMessage({
        type: "RESULT",
        requestId: req.requestId,
        markdown: formatShortOrTransitionSlide(cleanedTranscript, req),
        device: loadedDevice,
        modelId: req.modelId,
      });
      return;
    }

    const sampledTranscript = sampleFullSlideTranscript(cleanedTranscript, 1050);
    const messages = buildMessages(sampledTranscript, req);
    const dynamicMaxTokens = Math.min(115, Math.max(60, Math.round(plainWords.length * 1.1)));
    const genOptions = {
      max_new_tokens: dynamicMaxTokens,
      do_sample: false,
      repetition_penalty: 1.12,
      return_full_text: false,
    };

    const runWithDevice = async (forceDevice?: "wasm") => {
      const generator = await getGenerator(req.modelId, req.requestId, forceDevice);
      self.postMessage({
        type: "PROGRESS",
        requestId: req.requestId,
        stage: "generating",
        modelId: req.modelId,
        device: loadedDevice,
        progress: 100,
        message: `Polishing Slide ${req.slideNumber} with ${req.modelId} (${loadedDevice.toUpperCase()})…`,
      });
      return generator(messages, genOptions);
    };

    let output: any;
    try {
      output = await runWithDevice(req.forceDevice);
    } catch (runErr) {
      const runMsg = runErr instanceof Error ? runErr.message : String(runErr);
      if (loadedDevice === "webgpu" && isWebGpuRuntimeError(runMsg)) {
        generatorPromise = null;
        loadedModelId = null;
        forceWasm = true;
        output = await runWithDevice("wasm");
      } else {
        throw runErr;
      }
    }

    const rawMarkdown = extractGeneratedText(output);
    const markdown = verifyAndCleanModelOutput(rawMarkdown, sampledTranscript, req);
    if (!markdown) {
      throw new Error("Model returned an empty response.");
    }

    self.postMessage({
      type: "RESULT",
      requestId: req.requestId,
      markdown,
      device: loadedDevice,
      modelId: req.modelId,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    self.postMessage({
      type: "ERROR",
      requestId: req.requestId,
      error: errorMessage,
    });
  }
};
