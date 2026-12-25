import { compileMemoryPolicy, type MemoryPolicyConfig } from "../../src/memory/core/policy.js";
import { createMemoryAccess, type MemoryAuthority, type MemoryCallerContext, type MemorySessionState } from "../../src/memory/core/access.js";
import { createMemoryStoreOwner } from "../../src/memory/core/index.js";
import { createRunControl } from "../../src/agent/core/index.js";
import { createRunEvidence } from "../../src/observability/core/index.js";
import { createSourceOwner } from "../../src/source/core/index.js";
import { createUiControlOwner } from "../../src/ui-control/core/index.js";
import { createReminderFeed, DEFAULT_REMINDER_LIMITS, type ReminderLimits, type ReminderSources } from "../../src/context/core/index.js";
import { approveScript } from "../../src/tool/core/code-mode.js";
import { budgetWithPendingCharges } from "../../src/agent/core/budget.js";
import { resolveCodeBudget } from "../../src/tool/core/index.js";

/**
 * The owners a Runtime assembles, one at a time, for tests that look at one of them alone. Each is the very constructor
 * the assembly uses, seen through the face it hands out: nothing here has rules of its own.
 */
export const createAgentControl = createRunControl;
export const createEvidenceLedger = () => createRunEvidence().ledger;
export const createRunBudget = (input: Parameters<typeof budgetWithPendingCharges>[0]) => budgetWithPendingCharges(input).budget;
export const createSourceRegistry = (...input: Parameters<typeof createSourceOwner>) => createSourceOwner(...input).sources;
export const createUiControl = (deps: Parameters<typeof createUiControlOwner>[0]) => createUiControlOwner(deps).control;
export const withReminders = (observation: string, sources: ReminderSources, limits: ReminderLimits = DEFAULT_REMINDER_LIMITS) =>
  createReminderFeed(sources, limits)(observation, true);
export const prepareCodeScript = (input: Parameters<typeof approveScript>[0]) => ({ tools: approveScript(input, resolveCodeBudget(input.limits)).tools });

export interface MemoryStandaloneBinding {
  readonly appId: string;
  readonly context?: MemoryCallerContext;
  readonly authority?: MemoryAuthority;
  readonly policy?: MemoryPolicyConfig;
  readonly sessionState?: MemorySessionState;
}
type MemoryOwnerInput = Parameters<typeof createMemoryStoreOwner>[0];
export function createMemoryStore({ binding, ...input }: MemoryOwnerInput & { readonly binding?: MemoryStandaloneBinding }) {
  const owner = createMemoryStoreOwner({ ...input, appId: input.appId ?? binding?.appId ?? "" });
  if (binding === undefined) return owner.bind();
  const { policy, ...identity } = binding;
  return owner.bind(createMemoryAccess({ ...identity, now: input.now ?? (async () => 0), ...(policy !== undefined && { policy: compileMemoryPolicy(policy, { appId: binding.appId,
    recallAlgorithms: ["keyword", ...(input.vector === undefined ? [] : ["vector"]), ...(input.recaller === undefined ? [] : [input.recaller.algorithm])] }) }) }));
}
