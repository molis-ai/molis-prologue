export {
  assertScope,
  createSurfaceRefusal,
  createUiControl,
  createUiControlOwner,
  redactSurfaceError,
  surfaceRefusalOf,
  DEFAULT_UI_LIMITS,
  DESKTOP_NO_APP_SCOPE,
  type Observation,
  type ObservationKind,
  type ScreenshotPolicy,
  type SurfaceKind,
  type SurfaceRefusal,
  type SurfaceRefusalReason,
  type UiAssessment,
  type UiReadiness,
  type UiActPicture,
  type UiAction,
  type UiControl,
  type UiControlDeps,
  type UiLimits,
  type UiProposal,
  type UiReceipt,
  type UiExpectedTarget,
  type UiReviewTarget,
  type UiSurface,
  type UiTarget,
} from "./control.js";

/** Internal composition port for the same synchronous per-call guards. */
export { surfaceCancellation } from "./control-state.js";
export { assertSurfaceAuthority } from "./surface.js";
export * from "./surface-tool-resources.js";

export { sameIdentity } from "./surface.js";
