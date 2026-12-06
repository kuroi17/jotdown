import { Fragment, type ReactNode } from "react";
import { getSpeakerColor, getSpeakerInitials } from "../presentation/speakerAppearance";
import type { Transcript } from "../core/domain/lecture";
import { AnnotationPreviews, type AnnotationMenuHandler } from "./ReviewAnnotations";
import { transcriptBreaks, type TranscriptAnnotation } from "./transcriptTiming";
import "./transcript-layout.css";

export type RawTranscriptTarget = { transcriptId?: string; showOriginal?: boolean; annotationKey?: string };

function SpeakerBadge({ segment, preview }: { segment: Transcript; preview: boolean }) {
  const speaker = segment.speaker?.trim() || "Speaker";
  if (preview) return <span className="lp-speaker">{speaker}</span>;
  const palette = getSpeakerColor(speaker);
  return (
    <div className="transcript-speaker-badge">
      {segment.avatarUrl && (
        <img
          src={segment.avatarUrl}
          alt={speaker}
          className="speaker-avatar-img"
          onError={(event) => {
            const image = event.currentTarget;
            image.style.display = "none";
            const fallback = image.nextElementSibling as HTMLElement | null;
            if (fallback) fallback.style.display = "inline-flex";
          }}
        />
      )}
      <span className="speaker-avatar-initials" style={{ backgroundColor: palette.bg, color: palette.color, display: segment.avatarUrl ? "none" : "inline-flex" }}>
        {getSpeakerInitials(speaker)}
      </span>
      <strong className="speaker-name">{speaker}</strong>
      {(segment.source === "whisper-verified" || segment.source === "whisper-fallback") && (
        <span className="whisper-verified-badge" title="Transcribed locally from lecture audio">✓ Whisper</span>
      )}
    </div>
  );
}

export function ReviewTranscript({
  transcript, annotations, target, showTimestamps, emptyContent, preview = false, onAnnotationMenu, onOpenAnnotation,
}: {
  transcript: Transcript[];
  annotations: TranscriptAnnotation[];
  target?: RawTranscriptTarget;
  showTimestamps: boolean;
  emptyContent?: string;
  preview?: boolean;
  onAnnotationMenu?: AnnotationMenuHandler;
  onOpenAnnotation?: (annotation: TranscriptAnnotation) => void;
}) {
  const { breaks, unplaced } = transcriptBreaks(transcript, annotations);

  return (
    <div className="transcript-list" data-hide-timestamps={!showTimestamps || undefined}>
      {!transcript.length && emptyContent && <p className="placeholder-note">{emptyContent}</p>}
      {transcript.map((segment, index) => {
        const text = segment.correctedText || segment.text;
        const newSpeaker = index === 0 || transcript[index - 1].speaker !== segment.speaker;
        const targeted = target?.transcriptId === segment.id;
        const hasOriginal = !preview && Boolean(segment.correctedText && segment.correctedText !== segment.text);
        const openOriginal = targeted && hasOriginal && target?.showOriginal;
        const portions: ReactNode[] = [];
        let start = 0;

        function renderPortion(end: number, last: boolean) {
          const first = start === 0;
          const match = targeted && (openOriginal ? last : first);
          return (
            <article className={preview ? "lp-transcript-segment" : "transcript-segment"} key={start} data-search-match={match || undefined}>
              {first && newSpeaker && (
                <div className="transcript-line">
                  <div className="transcript-copy"><SpeakerBadge segment={segment} preview={preview} /></div>
                </div>
              )}
              <div className={preview ? "transcript-line lp-seg-row" : "transcript-line transcript-body-line"}>
                {first && showTimestamps && segment.time && <time className={preview ? "lp-seg-time" : undefined}>{segment.time}</time>}
                <div className={preview ? "transcript-copy lp-seg-text" : "transcript-copy"}>
                  <p data-transcript-text data-transcript-id={segment.id} data-transcript-offset={start}>
                    {text.slice(start, end)}
                  </p>
                  {last && hasOriginal && (
                    <details className="transcript-original" open={openOriginal || undefined}>
                      <summary>Original Meet caption</summary>
                      <p data-transcript-id={segment.id} data-transcript-original>{segment.text}</p>
                    </details>
                  )}
                </div>
              </div>
            </article>
          );
        }

        for (const { offset, annotations: entries } of breaks.get(index) ?? []) {
          if (offset > start) portions.push(renderPortion(offset, offset === text.length));
          portions.push(
            <div className="transcript-line transcript-annotation-row" key={entries[0].key}>
              <div className="transcript-copy">
                <AnnotationPreviews annotations={entries} targetKey={target?.annotationKey} onMenu={onAnnotationMenu} onOpen={onOpenAnnotation} />
              </div>
            </div>,
          );
          start = offset;
        }
        if (start < text.length) portions.push(renderPortion(text.length, true));
        return <Fragment key={segment.id}>{portions}</Fragment>;
      })}
      {unplaced.length > 0 && (
        <section className="unlinked-annotations" aria-label="Saved annotations for this slide">
          <h3>Saved annotations for this slide</h3>
          <AnnotationPreviews annotations={unplaced} targetKey={target?.annotationKey} onMenu={onAnnotationMenu} onOpen={onOpenAnnotation} />
        </section>
      )}
    </div>
  );
}
