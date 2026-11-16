import type { UiExpectedTarget, UiSurface } from "../../src/index.js";

/** Bind direct driver calls in fixtures to the target they are about to manipulate. Runtime calls carry their own binding. */
export async function fixtureSurfaceTarget(surface: UiSurface): Promise<UiExpectedTarget> {
  const [identity, scope] = await Promise.all([surface.identity(), surface.scope()]);
  return { identity, scope, assertCurrent: () => surface.assertCurrent?.() };
}
