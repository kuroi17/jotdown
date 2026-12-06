// Backward-compatible barrel re-exporting pure annotation rules from the Hexagonal Core
export {
  annotationLabel,
  timestampSeconds,
  bookmarkAnnotationKey,
  annotationReviewTarget,
  lectureAnnotations,
  type HighlightSelection,
  type SavedAnnotation,
  type AnnotationKind,
} from "./core/domain/annotations";
