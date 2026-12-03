import type { RuntimeScope } from "./runtime-scope.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { openSession } from "../../session/core/index.js";
import { subagentReportKey, type SubagentReport } from "../../orchestration/core/index.js";
import { createSubagentWriteback, retainedSubagentMessageKeys, subagentInputKey } from "../../orchestration/core/index.js";
import { subagentReportStateFromEvent } from "../../orchestration/core/index.js";
import { acceptSessionInjection } from "../../delivery/core/index.js";

/** Reconcile the acceptance→notification crash window from original input/Run ledgers. Never dispatch a Run. */
export async function recoverSubagentMessages(scope: Pick<RuntimeScope, "subagentRegistry" | "sessionDeps" | "delivery" | "clockMs" | "runtimeConfig" | "ledgerFailures" | "knownSessions">): Promise<void> {
  const known = retainedSubagentMessageKeys(scope.delivery);
  const failure = () => { pushLedgerFailure(scope.ledgerFailures, { kind: "subagent-writeback-failed", detail: "A retained child update could not be reconciled." }); };
  for (const child of scope.subagentRegistry.list()) {
    // Earlier dispatches did not issue this authority or these notification identities. Do not invent either.
    if (child.authority === undefined) continue;
    try {
      const session = await openSession(scope.sessionDeps(), child.session);
      const parent = await openSession(scope.sessionDeps(), child.parentSession);
      if (session === undefined || parent === undefined || parent.state !== "active") continue;
      scope.knownSessions.add(parent.ref.id);
      const terminal = new Set((await session.terminalRuns()).map(one => one.id));
      const writer = createSubagentWriteback({ delivery: scope.delivery, parentSession: child.parentSession,
        readClock: async () => ({ wallTimeMs: await scope.clockMs() }),
        acceptInjection: async envelope => acceptSessionInjection({ delivery: scope.delivery, session: parent, envelope, nowMs: await scope.clockMs() }),
        onFailure: failure,
      });
      for (const [index, run] of (child.attempts ?? [child.run]).entries()) {
        const handle = { ...child, run };
        const events = terminal.has(run.id) ? await session.replay(run) : await session.readRunProgress(run);
        let summary = "";
        let report: SubagentReport | undefined;
        for (const event of events) {
          if (event.type === "prompt" && event.steerId !== undefined && (event.source === undefined || (event.source === "app" && event.original?.source === "person"))) {
            if (!known.has(subagentInputKey(handle, event.steerId))) await writer.onUserInput(handle, event.steerId);
          }
          if (event.type === "tool-call" && index > 0) summary = "";
          if (event.type === "text-delta") summary += event.text;
          const state = subagentReportStateFromEvent(event.type);
          if (state !== undefined) report = { sessionRef: child.session, state, refs: [], terminal: true,
            summary: (summary.trim() || `the subagent ended as ${state} without saying anything`).slice(0, scope.runtimeConfig.orchestration.maxReportSummaryChars),
            ...(event.type === "failed" ? { error: { code: event.error.code } } : {}),
          };
        }
        if (report !== undefined && !known.has(subagentReportKey(handle))) await writer.onChildSettled(handle, report);
      }
      // This also completes accepted injections whose Session commit was interrupted.
      await writer.flush();
    } catch { failure(); }
  }
}
