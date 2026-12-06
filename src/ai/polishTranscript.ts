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

export function cleanAsrTranscript(raw: string): string {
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
export function sampleFullSlideTranscript(cleaned: string, maxChars = 2200): string {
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
