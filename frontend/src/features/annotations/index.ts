/**
 * @file index.ts
 * @description Public surface of the score-annotations feature.
 * @module features/annotations
 */

export { scoreStandAccessFor, useScoreAnnotator } from "./useScoreAnnotator";
export type {
  DelegateLayer,
  ScoreAnnotatorBindings,
  ScoreAnnotatorMode,
  ScoreStandAccess,
  UseScoreAnnotatorOptions,
} from "./useScoreAnnotator";
export { ScoreStandModal } from "./components/ScoreStandModal";
export type { ScoreStandModalProps } from "./components/ScoreStandModal";
export { ScoreBookModal } from "./components/ScoreBookModal";
export type { ScoreBookModalProps } from "./components/ScoreBookModal";
export { NotifyChoirButton } from "./components/NotifyChoirButton";
export { buildScoreBook, EMPTY_SCORE_BOOK, itemAtPage } from "./lib/scoreBook";
export type {
  BookItem,
  BookPageFrame,
  BookPageKind,
  BookPageLabel,
  ScoreBook,
} from "./lib/scoreBook";
export { prefetchEditionAnnotations } from "./api/annotations.prefetch";
export type { ScoreAnnotation } from "./types/annotations.dto";
