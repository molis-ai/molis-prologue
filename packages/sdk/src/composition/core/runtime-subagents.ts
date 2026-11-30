import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import { runtimeStartAgentRun } from "./start-agent-run.js";
import { continueSubagent } from "./subagent-continuation.js";
import { createSubagentWriteback } from "../../orchestration/core/index.js";
import { acceptSessionInjection } from "../../delivery/core/index.js";
import type { Session } from "../../session/core/index.js";
import { assertSubagentAuthority, requireSubagentTarget, type SubagentHandle } from "../../orchestration/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";

/** Trusted App controls expose the registry's original identities, never its dispatch/claim internals. */
export function runtimeSubagents(scope: RuntimeScope): Runtime["subagents"] {
  const { subagentRegistry: registry, boards, cells } = scope;
  return {
    list: () => registry.list(),
    get: ref => registry.get(ref),
    subscribe: listener => registry.subscribe(listener),
    async send(input) {
      assertReady(cells);
      const child = requireSubagentTarget(registry, input);
      assertSubagentAuthority(boards, child, registry);
      return registry.send(input, input);
    },
    async cancel(ref) { await registry.cancel(ref); await registry.settledOf(ref)?.catch(() => undefined); },
    async continue({ assertBeforeAccept, ...input }) {
      if (assertBeforeAccept !== undefined && input.expected === undefined) {
        throw createPrologueError("SUBAGENT_ESCALATION", "A child acceptance guard needs the exact parent and attempt.");
      }
      const acceptance = input.expected === undefined ? undefined : { assertBeforeAccept };
      const { runPermissions } = scope;
      const parentRun = registry.get(input.child)?.parentRun.id;
      return continueSubagent({
        ...input, runtime: scope.runtime, registry,
        maxReportSummaryChars: scope.runtimeConfig.orchestration.maxReportSummaryChars,
        // A continuation is the same child: its identity derives from the parent run's while that run is registered, else
        // from the Runtime's (only with the App's permission port attached; nothing changes without one).
        startRun: (start, assertCurrent) => runtimeStartAgentRun(scope, runPermissions === undefined ? start : {
          ...start,
          identity: runPermissions.childIdentity(parentRun, { kind: "subagent", session: start.session.ref.id }),
        }, assertCurrent, acceptance),
        barrier: scope.childStartBarrier,
        onSettled: (handle, report) => { void subagentWriteback(scope, handle.parentSession).onChildSettled(handle, report); },
        onInput: (handle, inputId) => subagentWriteback(scope, handle.parentSession).onUserInput(handle, inputId),
      });
    },
  };
}

/** One mailbox per parent Session; original parent Run remains attribution, not a restriction to a dead reader. */
export function subagentWriteback(scope: Pick<RuntimeScope, "runtime" | "delivery" | "ledgerFailures">, parentSession: SubagentHandle["parentSession"], session?: Session) {
  return createSubagentWriteback({
    delivery: scope.delivery, parentSession,
    readClock: () => scope.runtime.readClock(),
    acceptInjection: async envelope => session === undefined
      ? scope.runtime.acceptInjection({ envelope, accepted: true })
      : acceptSessionInjection({ delivery: scope.delivery, session, envelope, nowMs: (await scope.runtime.readClock()).wallTimeMs }),
    onFailure: () => scope.ledgerFailures.push({ seq: scope.ledgerFailures.length + 1, kind: "subagent-writeback-failed", detail: "Could not deliver a child update." }),
  });
}
