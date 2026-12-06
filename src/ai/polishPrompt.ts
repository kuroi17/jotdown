export type SlidePolishContext = {
  slideNumber: number;
  slideTitle: string;
  lectureTitle?: string;
};

export function buildMessages(
  cleanedTranscript: string,
  req: SlidePolishContext,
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
