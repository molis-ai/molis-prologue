import { createPrologueError, mintRef } from "../../kernel/core/index.js";
import { SurfaceState, type Held } from "./control-state.js";
import { observeSurface, prepareSurface, performSurface } from "./control-operations.js";
import type { UiControl, UiControlDeps, UiLimits, UiTarget } from "./surface.js";

export {
  assertScope,
  createSurfaceRefusal,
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
} from "./surface.js";

export function createUiControl(deps: UiControlDeps): UiControl {
  return createUiControlOwner(deps).control;
}

/** Composition-only drain; retired targets are deliberately absent from the public catalog. */
export function createUiControlOwner(deps: UiControlDeps, resourceMaxBytes?: number): { readonly control: UiControl; readonly forTools: (limits: UiLimits) => UiControl; readonly settleDetached: () => Promise<void>; readonly guard: SurfaceState["guard"] } {
  const state = new SurfaceState(deps.chain);
  const { targets, observations, retiring, view, targetOf, closeDriver } = state;
  const control: UiControl = {
    attach(surface, options): UiTarget {
      if (state.ending) throw createPrologueError("UI_TARGET_UNAVAILABLE", "Interface control is shutting down.");
      const entry: Held = {
        ref: mintRef("ui-target", deps.newId()), surface, owner: options?.owner, open: true, epoch: 0,
        preparing: new Set(), effects: new Map(), failedPreparations: new Map(),
      };
      targets.set(entry.ref.id, entry);
      return view(entry);
    },
    targetOfObservation(ref): UiTarget | undefined {
      const seen = observations.get(ref.id);
      return seen === undefined ? undefined : view(seen.target);
    },
    get(ref): UiTarget | undefined {
      const target = targets.get(ref.id);
      return target === undefined ? undefined : view(target);
    },
    list: () => Object.freeze([...targets.values()].map(view)),
    reviewTarget: state.reviewTarget,
    observe: (input) => observeSurface(state, deps, input, resourceMaxBytes),
    prepare: (input) => prepareSurface(state, deps, input),
    perform: (input) => performSurface(state, deps, input),
    async close(ref): Promise<UiTarget> {
      const target = retiring.get(ref.id) ?? targetOf(ref);
      if (state.ending && target.closing === undefined) throw createPrologueError("UI_TARGET_UNAVAILABLE", "Interface control is shutting down; no new close can start.");
      await closeDriver(target);
      return view(target);
    },
    detach(ref): Promise<void> {
      const target = targets.get(ref.id) ?? retiring.get(ref.id);
      if (target === undefined) return Promise.resolve();
      if (state.ending) return target.detaching ?? Promise.reject(createPrologueError("UI_TARGET_UNAVAILABLE", "Interface control is shutting down; no new cleanup can enter its store."));
      return state.detach(target);
    },
  };
  function forTools(limits: UiLimits): UiControl {
    if (limits === deps.limits) return control;
    const scoped = { ...deps, limits };
    return {
      ...control,
      observe: input => observeSurface(state, scoped, input, resourceMaxBytes),
      prepare: input => prepareSurface(state, scoped, input),
    };
  }
  return { control, forTools, settleDetached: state.settleDetached, guard: state.guard };
}
