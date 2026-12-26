import { sessionCommands } from "../../session/core/index.js";
import type { RuntimeScope } from "./runtime-scope.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";
import type { AgentOpeningMessage } from "../../agent/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { readInResult, wrapInputNote } from "../../context/core/index.js";

/** Same receipt authority before a model turn and at the final reply boundary. */
export async function pendingChildUpdates(scope: Pick<RuntimeScope, "delivery">, launch: Pick<AgentLaunch, "session" | "writeback">) {
  await launch.writeback.drainReports();
  const available = await sessionCommands(launch.session).pendingInjections();
  const notices = new Map<string, string>();
  if (available.length) {
    for (const one of scope.delivery.mailbox.list({ to: launch.session.ref })) {
      if (one.kind !== "inject") continue;
      const key = one.attachments.find(ref => ref.kind === "subagent-message");
      if (key) notices.set(one.ref.id, key.id);
    }
  }
  return { available, notices };
}

/**
 * Session remains the inbox. Its journal consumes these exact envelopes with this Run's progress in one commit.
 * `results`: what the results of the step just ended said; a letter that is among them was read there, and is only received.
 */
export async function receiveAcceptedInjections(scope: Pick<RuntimeScope, "runtime" | "delivery">,
  launch: Pick<AgentLaunch, "session" | "control" | "remindedSubagents" | "writeback">, cells: RunCells, results: readonly string[]): Promise<readonly AgentOpeningMessage[]> {
  const { available, notices } = await pendingChildUpdates(scope, launch);
  if (available.length === 0) return [];
  const atMs = (await scope.runtime.readClock()).wallTimeMs;
  if (launch.control.shouldStop() || !cells.emitToRun || !cells.flushRunProgress) throw createPrologueError("CANCELLED", "The parent stopped before consuming its accepted updates.");
  for (const one of available) cells.emitToRun({ type: "prompt", role: "user", source: "peer", text: one.text, injection: one.envelope, atMs });
  await cells.flushRunProgress("current");
  for (const one of available) {
    const child = notices.get(one.envelope.id);
    if (child) launch.remindedSubagents.add(child);
  }
  return available.filter(one => !readInResult(one.text, results)).map(one => ({ role: "user", source: "context-data", preserve: true, origin: `injected:${one.from.id}`, text: wrapInputNote("peer", one.text) }));
}
