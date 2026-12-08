// ScoreFrame (D3): slots, page turns, freeze and scale, system numbers (04 §4.3, §4.4, §7.5).
export { ScoreFrame, type ScoreFrameProps } from './ScoreFrame.tsx';
export { CountInBand, type CountInBandProps } from './CountInBand.tsx';
export { SoundingNoteDriver, SoundingNoteLayer, spanAt, type SoundingSource, type SoundingSpan } from './sounding-note.ts';
export {
  ScoreFrameController,
  GUTTER_PX,
  purposeGeometry,
  purposePlan,
  contentBox,
  readInsets,
  type Arrangement,
  type Box,
  type FrameLayoutArgs,
  type FrameLayoutInfo,
  type FramePurpose,
  type FrozenResize,
  type ScoreFrameOptions,
  type SlotBars,
} from './controller.ts';
export {
  bindNotation,
  documentAppearance,
  type FrameNotation,
  type FrameScoreView,
  type FrameViewOptions,
  type NotationModuleLike,
} from './notation-binding.ts';
export {
  beatMs,
  frozenScale,
  orientationChanged,
  planPageTurns,
  slotsAtBeat,
  systemAtBeat,
  systemDurationsMs,
  systemSpans,
  timeTurns,
  type PageTurn,
  type PageTurnPlan,
  type SystemSpan,
  type TimedTurn,
} from './turns.ts';
