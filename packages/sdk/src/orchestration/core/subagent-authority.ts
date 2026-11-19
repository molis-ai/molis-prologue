import { assertSubagentAuthority } from "./subagent-input.js";
import type { TaskBoardStore } from "./taskboard.js";
import type { SubagentRegistry } from "./subagent.js";
import { isTerminalRunState, type Run } from "../../session/core/index.js";

/** Last synchronous fence after receipt preparation, before recording any direct/peer input. */
export function assertChildInputAuthority(boards: TaskBoardStore, registry: SubagentRegistry, session: string, run: string | undefined, assertCurrent?: () => void): void {
  assertCurrent?.();
  const child = registry.list().find(one => one.session.id === session && one.run.id === run);
  if (child !== undefined) assertSubagentAuthority(boards, child, registry);
}

/** Cancel the original Run as soon as its frozen graph authority changes; never acquire the new holder's scope. */
export async function watchSubagentAuthority(boards: TaskBoardStore, run: Run, assertCurrent?: () => void): Promise<void> {
  if (assertCurrent === undefined) return;
  const stop = boards.subscribe(() => { try { assertCurrent(); } catch { void run.cancel(); } });
  run.subscribe(() => { if (isTerminalRunState(run.state)) stop(); });
  try { assertCurrent(); } catch (error) { await run.cancel(); throw error; }
}
