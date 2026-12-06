import { parseTimeToSec } from "./captureSession.ts";
import { getSlideQuickNotes, type Lecture, type Slide } from "./lecture.ts";

export type CapturedSlide = {
  imageDataUrl?: string;
  time?: string;
  title?: string;
  isPresentation?: boolean;
  isSetupPlaceholder?: boolean;
};

export function createCapturedSlide(lectureId: string, slideNumber: number, capture: CapturedSlide): Slide {
  const placeholder = `<p>Raw captions captured for Slide ${slideNumber}. Click <strong>Re-polish with Local AI</strong> to organize into structured notes.</p>`;
  return {
    id: `${lectureId}-s${slideNumber}`,
    number: slideNumber,
    title: capture.title || `Slide ${slideNumber}`,
    time: capture.time || "00:00",
    kicker: "Live capture",
    points: [],
    transcript: [],
    polished: placeholder,
    originalPolished: placeholder,
    personal: "",
    theme: "violet",
    ...(capture.imageDataUrl && { imageDataUrl: capture.imageDataUrl }),
    ...(capture.isSetupPlaceholder && { isSetupPlaceholder: true }),
  };
}

function isEmptySetupSlide(slide: Slide, bookmarkedSlideIds: ReadonlySet<string>): boolean {
  const hasCaptions = Array.isArray(slide.transcript) && slide.transcript.length > 0;
  return Boolean(slide.isSetupPlaceholder) && !hasCaptions &&
    !getSlideQuickNotes(slide).length && !slide.personal?.trim() && !bookmarkedSlideIds.has(slide.id);
}

export function applyCapturedSlide(lecture: Lecture, capture: CapturedSlide, bookmarkedSlideIds: ReadonlySet<string>): Slide {
  const { imageDataUrl, time, title, isPresentation } = capture;
  const firstSlide = lecture.slides[0];
  const onlyEmptySetupSlides = firstSlide && isPresentation &&
    lecture.slides.every((slide) => isEmptySetupSlide(slide, bookmarkedSlideIds));
  const isInitialDuplicate = lecture.slides.length === 1 && firstSlide && imageDataUrl &&
    (!firstSlide.imageDataUrl || (parseTimeToSec(firstSlide.time) <= 2 && parseTimeToSec(time) <= 2 && !firstSlide.transcript?.length));

  // Replace an early placeholder or duplicate snapshot in place so caption and audio links keep their slide ID.
  if (onlyEmptySetupSlides || isInitialDuplicate) {
    if (lecture.slides.length > 1) {
      lecture.slides = [firstSlide];
      lecture.slideCount = 1;
    }
    firstSlide.imageDataUrl = imageDataUrl;
    if (time) firstSlide.time = time;
    if (title) firstSlide.title = title;
    if (isPresentation) delete firstSlide.isSetupPlaceholder;
    return firstSlide;
  }

  const slide = createCapturedSlide(lecture.id, lecture.slides.length + 1, capture);
  lecture.slides.push(slide);
  lecture.slideCount = lecture.slides.length;
  if (time && parseTimeToSec(time) >= parseTimeToSec(lecture.duration)) lecture.duration = time;
  return slide;
}

export function finalizeCapturedLecture(lecture: Lecture, bookmarkedSlideIds: ReadonlySet<string>, elapsed: string): void {
  // Keep the last slide even when the recording only contains setup slides.
  let leadingEmptyCount = 0;
  while (leadingEmptyCount < lecture.slides.length - 1 && isEmptySetupSlide(lecture.slides[leadingEmptyCount], bookmarkedSlideIds)) {
    leadingEmptyCount++;
  }
  if (leadingEmptyCount > 0) {
    lecture.slides = lecture.slides.slice(leadingEmptyCount);
    lecture.slides.forEach((slide, index) => {
      if (!slide.title || slide.title === `Slide ${slide.number}`) slide.title = `Slide ${index + 1}`;
      slide.number = index + 1;
    });
  }
  if (parseTimeToSec(elapsed) >= parseTimeToSec(lecture.duration)) lecture.duration = elapsed;
  lecture.slideCount = lecture.slides.length;
}
