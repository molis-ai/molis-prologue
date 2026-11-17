import type { RuntimeScope } from "./runtime-scope.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";
import type { AgentOpeningMessage } from "../../agent/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { wrapInputNote } from "../../context/core/index.js";

/** Session remains the inbox. Its journal consumes these exact envelopes with this Run's progress in one commit. */
export async function receiveChildInjections(scope: Pick<RuntimeScope, "runtime" | "delivery">,
  launch: Pick<AgentLaunch, "session" | "control" | "remindedSubagents">, cells: RunCells): Promise<readonly AgentOpeningMessage[]> {
  const available = await launch.session.pendingInjections();
  if (available.length === 0) return [];
  const notices = new Map(scope.delivery.list({ to: launch.session.ref }).filter(one => one.kind === "inject" && one.state === "completed")
    .flatMap(one => one.attachments.filter(ref => ref.kind === "subagent-message").map(ref => [one.ref.id, ref.id] as const)));
  const pending = available.filter(one => notices.has(one.envelope.id));
  if (pending.length === 0) return [];
  const atMs = (await scope.runtime.readClock()).wallTimeMs;
  if (launch.control.shouldStop() || !cells.emitToRun || !cells.flushRunProgress) throw createPrologueError("CANCELLED", "The parent stopped before consuming its child updates.");
  for (const one of pending) cells.emitToRun({ type: "prompt", role: "user", source: "peer", text: one.text, injection: one.envelope, atMs });
  await cells.flushRunProgress();
  for (const one of pending) launch.remindedSubagents.add(notices.get(one.envelope.id)!);
  return pending.map(one => ({ role: "user", source: "context-data", preserve: true, origin: `injected:${one.from.id}`, text: wrapInputNote("peer", one.text) }));
}
