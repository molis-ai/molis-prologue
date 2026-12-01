import { expect, it } from "vitest";
import { createSubagentRegistry, sessionTreeDescendants, type StoredSubagent, type SubagentHandle, type SubagentReport } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import type { Session } from "../src/session/core/index.js";
import { parkWaitingRuns } from "../src/orchestration/core/run-parking.js";
import { refreshClosedSubagentRuns } from "../src/orchestration/core/subagent-recovery.js";

const child: SubagentHandle = { ref: mintRef("subagent", "child"), key: "kid", parent: "parent", parentSession: mintRef("session", "parent"), parentRun: mintRef("run", "parent"),
  session: mintRef("session", "child"), run: mintRef("run", "old"), state: "reconcile-required", startedAtMs: 1,
  authority: { board: mintRef("task-board", "board"), node: "kid", generation: 7 }, attempts: [mintRef("run", "first"), mintRef("run", "old")] };
const report: SubagentReport = { sessionRef: child.session, state: "failed", summary: "original result", refs: [], terminal: true };
const registry = () => createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {} });
const row: StoredSubagent = { id: "child", key: "kid", parent: "parent", parentSessionId: "parent", parentSessionRevision: 1, parentRunId: "parent", parentRunRevision: 1,
  sessionId: "child", sessionRevision: 1, runId: "old", runRevision: 1, state: "running", startedAtMs: 1 };

it("SAI-06/10: recovered terminal fills only the exact inactive attempt and preserves current authority and original report", () => {
  const owner = registry(); owner.restore({ handle: child });
  const staleMetadata = { ...child, authority: { ...child.authority!, generation: 1 }, attempts: [] };
  expect(owner.recoverTerminal(staleMetadata, report)).toBe(true);
  expect(owner.get(child.ref)?.authority).toEqual(child.authority); expect(owner.get(child.ref)?.attempts).toEqual(child.attempts);
  expect(owner.recoverTerminal(child, { ...report, summary: "replacement" })).toBe(false);
  expect(owner.reportOf(child.ref)).toEqual(report);
  owner.restore({ handle: { ...child, state: "running" }, live: true });
  expect(owner.recoverTerminal(child, report)).toBe(false); expect(owner.get(child.ref)?.state).toBe("running");
  owner.restore({ handle: child });
  expect(owner.recoverTerminal({ ...child, parentRun: mintRef("run", "wrong") }, report)).toBe(false);
  expect(owner.reportOf(child.ref)).toBeUndefined();
});

it("SAI-08/10: delayed recovered replay cannot replace a new attempt; unavailable history cannot manufacture a report", async () => {
  const owner = registry(); owner.restore({ handle: child });
  let release!: () => void, entered!: () => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  const refresh = refreshClosedSubagentRuns({ rows: [row], registry: owner, sessionId: "child", maxSummaryChars: 100,
    openSession: async () => ({ ref: child.session, replay: async () => { entered(); await held; return [{ type: "completed", atMs: 1 }]; } }) as unknown as Session });
  await waiting;
  const current = mintRef("run", "new");
  await owner.recordAttempt(child.ref, current, { settled: new Promise(() => {}), cancel: async () => {}, steer: () => {} });
  release(); await refresh;
  expect(owner.get(child.ref)?.run).toEqual(current); expect(owner.reportOf(child.ref)).toBeUndefined();
  owner.restore({ handle: child });
  await refreshClosedSubagentRuns({ rows: [row], registry: owner, sessionId: "child", maxSummaryChars: 100,
    openSession: async () => ({ ref: child.session, replay: async () => { throw new Error("history unavailable"); } }) as unknown as Session });
  expect(owner.get(child.ref)?.state).toBe("reconcile-required"); expect(owner.reportOf(child.ref)).toBeUndefined();
});

it("SAI-10: a running grandchild behind a completed direct child prevents parking", async () => {
  const completed = { ...child, state: "completed" as const };
  const grandchild = { ...child, ref: mintRef("subagent", "grand"), parentSession: child.session, session: mintRef("session", "grand"), state: "running" as const };
  const ids = sessionTreeDescendants("parent", [grandchild, completed]);
  expect([...ids]).toEqual(["parent", "child", "grand"]);
  let seals = 0;
  const parked = await parkWaitingRuns({ live: new Set([{ ref: child.parentRun, state: "running" }]),
    liveRuns: new Map([[child.parentRun.id, { session: "parent", startedAtMs: 1 }]]),
    runSeals: new Map([[child.parentRun.id, async () => { seals++; throw new Error("must not seal an ancestor with live work"); }]]),
    effects: { openEffects: () => [], pendings: { readByOrigin: async () => [{ ref: mintRef("pending", "question"), state: "open", kind: "text" }], hasLiveWaiter: () => true } },
    subagents: { list: () => [grandchild, completed] }, background: { list: () => [] },
  } as unknown as Parameters<typeof parkWaitingRuns>[0]);
  expect(parked).toEqual([]); expect(seals).toBe(0);
});

it("R4-10: an unknown write in a session the model made under the child (session-create / session-fork) projects the child as reconcile-required, like the board does", () => {
  const unknownIn = new Set(["made"]);
  const links: { session: { id: string }; parentSession: { id: string } }[] = [];
  const owner = createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {},
    sessionNeedsReconcile: (id) => unknownIn.has(id), treeEdges: () => links });
  owner.restore({ handle: { ...child, state: "completed" }, report: { ...report, state: "completed" } });
  // Without the model-created edge the write is in a tree of its own.
  expect(owner.get(child.ref)?.state).toBe("completed");
  links.push({ session: { id: "made" }, parentSession: { id: "child" } });
  owner.refreshCurrentProjection();
  expect(owner.get(child.ref)?.state).toBe("reconcile-required");
  // Reconciled: the projection goes back to the child's own terminal.
  unknownIn.clear();
  owner.refreshCurrentProjection();
  expect(owner.get(child.ref)?.state).toBe("completed");
});
