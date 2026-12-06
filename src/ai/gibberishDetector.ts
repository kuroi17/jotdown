// Backward-compatible barrel re-exporting pure caption quality rules from the Hexagonal Core
export {
  evaluateCaptionQuality,
  isWhisperHallucination,
  type CaptionQualityResult,
} from "../core/domain/captionQuality";
