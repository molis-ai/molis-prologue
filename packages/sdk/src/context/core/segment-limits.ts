/** The numbers a segmented compaction goes by. The first eight are shares: of the window, or of what a summary was written from. */
export interface SegmentLimits {
  /** A matter shorter than this share of the window goes together with the one behind it. */
  readonly shortest: number;
  /** A matter longer than this is cut where a step ended. */
  readonly longest: number;
  /** How long a stretch's summary may be, of what it was written from. */
  readonly summary: number;
  /** The same for several stretches written as one. */
  readonly merged: number;
  /** How much of the window is read at most to write several stretches as one. */
  readonly mergedFrom: number;
  /** All summaries and titles together, of the window. Beyond it the earliest ones give way. */
  readonly total: number;
  /** The page that says where things stand, of the window. */
  readonly page: number;
  /** That page, in tokens, whatever the window. */
  readonly pageTokens: number;
  /** No summary is asked to be shorter than this many tokens: below it nothing exact fits. Where many short matters are written at once, neighbours go together until each has this much. */
  readonly leastTokens: number;
}
export const DEFAULT_SEGMENT_LIMITS: SegmentLimits = Object.freeze({ shortest: 0.03, longest: 0.2, summary: 0.05, merged: 0.02, mergedFrom: 0.6, total: 0.1, page: 0.02, pageTokens: 4_000, leastTokens: 400 });
