import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { assertParamsSupported, paramsForTarget, type ModelCatalog, type ModelTarget, type StartRunInput } from "../../model/core/index.js";

type Target = Pick<ModelTarget, "model" | "protocol" | "endpoint">;
type Catalog = Pick<ModelCatalog, "list" | "readinessOf" | "isSupportedProtocol" | "protocols">;
type Preference = Pick<Target, "protocol" | "model">;

function matches(one: Preference, other: Preference): boolean {
  return one.protocol === other.protocol && one.model === other.model;
}

/** A direct App target does not need a catalog entry. An explicit disable is still binding. */
function available(catalog: Catalog, target: Target, required?: { tools: boolean; start: StartRunInput }): boolean {
  if (!catalog.isSupportedProtocol(target.protocol) || !target.model?.trim()) return false;
  if (required) {
    const { start } = required;
    const protocol = catalog.protocols().find(one => one.protocol === target.protocol);
    if (!protocol || (start.promptCache === "required" && !protocol.supportsPromptCache)) return false;
    try {
      assertParamsSupported(protocol, paramsForTarget(start, { ...start, ...target }));
    } catch (error) {
      if (isPrologueError(error) && (error.code === "MODEL_PARAM_UNSUPPORTED" || error.code === "MODEL_STRUCTURED_UNSUPPORTED")) return false;
      throw error;
    }
  }
  return catalog.list().every(entry => {
    if (!matches(entry, target) || entry.endpoint !== target.endpoint) return true;
    const supports = entry.capabilities;
    return catalog.readinessOf(entry.ref).readiness === "ready" &&
      (!required || ((!required.tools || supports.tools) &&
        (required.start.promptCache !== "required" || supports.promptCache) &&
        (required.start.params?.structured?.mode !== "native" || supports.structuredOutput)));
  });
}

export function assertSubagentModel(catalog: Catalog, target: Target): void {
  if (!available(catalog, target)) throw createPrologueError("MODEL_NOT_FOUND",
    "The selected subagent model is no longer available for this run.");
}

/** The profile can change the model, never the credential, endpoint, or limits. */
export function routeSubagentModel(catalog: Catalog, start: StartRunInput, tools: boolean, prefer?: Preference): StartRunInput {
  const { fallback = [], ...run } = start;
  const targets: Preference[] = [start];
  for (const other of fallback) {
    const key = other.credentialRef;
    if (other.endpoint !== start.endpoint || (key &&
        (key.id !== start.credentialRef?.id || key.revision !== start.credentialRef.revision))) continue;
    if (!targets.some(one => matches(one, other))) targets.push(other);
  }
  if (prefer) {
    const offered = targets.findIndex(one => matches(one, prefer));
    if (offered >= 0) targets.unshift(...targets.splice(offered, 1));
    else if (prefer.protocol === start.protocol && !fallback.some(one => matches(one, prefer))) {
      const registrations = catalog.list().filter(one => matches(one, prefer));
      if (!registrations.length || registrations.some(one => one.endpoint === start.endpoint)) targets.unshift(prefer);
    }
  }
  const candidates = targets.map(({ protocol, model }) => ({ protocol, model, endpoint: start.endpoint }))
    .filter(one => available(catalog, one, { tools, start }));
  const [first, ...others] = candidates;
  if (first === undefined) throw createPrologueError("MODEL_NOT_FOUND",
    "No available model for this subagent. Supply an enabled model on this account with an installed protocol.");
  return { ...run, ...first, ...(start.params && { params: paramsForTarget(start, { ...start, ...first }) }),
    ...(others.length && { fallback: others }) };
}
