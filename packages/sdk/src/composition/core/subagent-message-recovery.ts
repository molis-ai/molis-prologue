import type { RuntimeScope } from "./runtime-scope.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { handoffRunReader, openSession } from "../../session/core/index.js";
import { subagentReportKey, type SubagentReport } from "../../orchestration/core/index.js";
import { createSubagentWriteback, retainedSubagentMessageKeys, subagentInputKey } from "../../orchestration/core/index.js";
import { attemptReport } from "../../orchestration/core/index.js";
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
      const readAttempt = await handoffRunReader(scope.sessionDeps(), session);
      const writer = createSubagentWriteback({ delivery: scope.delivery, parentSession: child.parentSession,
        readClock: async () => ({ wallTimeMs: await scope.clockMs() }),
        acceptInjection: async envelope => acceptSessionInjection({ delivery: scope.delivery, session: parent, envelope, nowMs: await scope.clockMs() }),
        onFailure: failure,
      });
      for (const run of child.attempts ?? [child.run]) {
        if (child.unstartedRun === run.id || (child.queued && run.id === child.run.id)) continue;
        try {
          const handle = { ...child, run };
          const { session: owner, events } = await readAttempt(run);
          const summary = known.has(subagentReportKey(handle)) ? undefined : attemptReport(
            owner, scope.runtimeConfig.orchestration.maxReportSummaryChars, () => scope.subagentRegistry.uncertainAtEnd(child.ref, run),
          );
          let report: SubagentReport | undefined;
          for (const event of events) {
            if (event.type === "prompt" && event.steerId !== undefined && (event.source === undefined || (event.source === "app" && event.original?.source === "person"))) {
              if (!known.has(subagentInputKey(handle, event.steerId))) await writer.onUserInput({ ...handle, session: owner }, event.steerId);
            }
            report ??= summary?.observe(event);
          }
          if (report !== undefined) await writer.onChildSettled(handle, report);
        } catch { failure(); }
      }
      // This also completes accepted injections whose Session commit was interrupted.
      await writer.flush();
    } catch { failure(); }
  }
}
