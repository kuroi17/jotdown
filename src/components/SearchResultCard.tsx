import { useId, type MouseEventHandler, type ReactNode } from "react";
import { Badge, Button, cx, highlight, SlideArtwork } from "./DashboardPrimitives";
import { ArrowRight, Clock3, FileText } from "./Icons";
import { subjects, type Lecture, type Slide } from "../core/domain/lecture";

export function SearchResultCard({
  kind,
  lecture,
  title,
  slide,
  slideNumber = slide?.number,
  timestamp,
  detail,
  snippet,
  terms = [],
  selected,
  selection,
  menu,
  onOpen,
  onContextMenu,
}: {
  kind: "Lecture" | "Bookmark" | "Quick Note" | "Study Note";
  lecture: Lecture;
  title: string;
  slide?: Slide;
  slideNumber?: number;
  timestamp?: string;
  detail?: ReactNode;
  snippet?: string;
  terms?: string[];
  selected?: boolean;
  selection?: ReactNode;
  menu?: ReactNode;
  onOpen: () => void;
  onContextMenu?: MouseEventHandler<HTMLLIElement>;
}) {
  const titleId = useId();
  const course = subjects.find(({ id }) => id === lecture.subjectId);
  const source = kind === "Lecture" ? lecture.instructor : lecture.title;
  const action = kind === "Lecture" ? "Open Lecture" : kind === "Study Note" ? "Open Study Notes" : "Go to Moment";
  const preview = snippet?.replace(/\s+/g, " ").trim();
  const shorterPreview = preview && (preview.length > 260 ? preview.slice(0, 260).trimEnd() + "…" : preview);

  return (
    <li className={cx("card search-result-card", selected && "library-recording-selected")} onContextMenu={onContextMenu}>
      {selection}
      <div className="search-result-thumbnail">
        {slide ? <SlideArtwork slide={slide} compact /> : <FileText size={28} aria-hidden="true" />}
      </div>
      <div className="search-result-body">
        <div className="search-result-badges">
          <Badge>{kind}</Badge>
          {course && <Badge tone="violet">{course.code}</Badge>}
        </div>
        <h3 id={titleId}>{highlight(title, terms)}</h3>
        {(source || slideNumber != null || timestamp || detail) && (
          <div className="search-result-meta">
            {source && <span className="search-result-source">{source}</span>}
            {slideNumber != null && <span>Slide {slideNumber}</span>}
            {timestamp && <time><Clock3 size={13} aria-hidden="true" />{timestamp}</time>}
            {detail}
          </div>
        )}
        {shorterPreview && <p className="search-result-snippet">{highlight(shorterPreview, terms)}</p>}
      </div>
      <div className="search-result-actions">
        <Button
          type="button"
          variant="secondary"
          className="search-result-open"
          aria-describedby={titleId}
          onClick={onOpen}
        >
          {action} <ArrowRight size={15} aria-hidden="true" />
        </Button>
        {menu && <div className="search-result-menu">{menu}</div>}
      </div>
    </li>
  );
}
