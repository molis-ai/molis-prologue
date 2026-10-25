import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import { assertSessionPurgeSelection, type MemoryAuthority, type MemoryPurgeInspectionAuthorizationRequest,
  type MemoryScope, type MemorySessionPurgeSelection } from "../../memory/core/index.js";

/** Offline discovery intersects the original selection, fixed scopes and independent current App permission. */
export function recoveryPurgeAuthority(supplied: MemoryAuthority,
  scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[],
  input: readonly MemorySessionPurgeSelection[] | undefined, current: () => void):
  Pick<MemoryAuthority, "authorizePurgeInspection" | "assertPurgeInspectionCurrent"> {
  const denied = () => createPrologueError("MEMORY_SCOPE_DENIED", "That purge inspection is outside its fixed recovery permission.");
  const selections = structuredClone(input ?? []);
  if (!Array.isArray(selections)) throw denied();
  for (const selection of selections) assertSessionPurgeSelection(selection);
  const fixed = new Set(selections.map(selection => stableStringify(selection)));
  const own = (identity: { readonly scope: MemoryScope; readonly owner: string }) => {
    if (!scopes.some(scope => scope.scope === identity.scope && scope.owner === identity.owner)) throw denied();
  };
  const guard = (request: MemoryPurgeInspectionAuthorizationRequest) => {
    current();
    if (request.purpose === "owner-coverage") for (const scope of request.knownScopes) own(scope);
    else {
      if (!fixed.has(stableStringify(request.selection))) throw denied();
      if (request.purpose === "session-purge") own(request.identity);
    }
  };
  const authorize = supplied.authorizePurgeInspection?.bind(supplied);
  const check = supplied.assertPurgeInspectionCurrent?.bind(supplied);
  return {
    ...(authorize === undefined ? {} : { async authorizePurgeInspection(request: MemoryPurgeInspectionAuthorizationRequest) {
      guard(request); const allowed = await authorize(request); guard(request); return allowed;
    } }),
    ...(check === undefined ? {} : { assertPurgeInspectionCurrent(request: MemoryPurgeInspectionAuthorizationRequest) {
      guard(request); const result: unknown = check(request);
      if (result !== undefined) { void Promise.resolve(result).catch(() => undefined); throw denied(); }
      guard(request);
    } }),
  };
}
