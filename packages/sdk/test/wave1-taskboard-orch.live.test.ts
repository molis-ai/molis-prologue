import { openForInspection as createRuntime, waitOwner } from "./support/storage-inspection.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createPrologueError,
  isPrologueError,
  isTerminalEventType,
  type CheckerResult,
  type ConditionCheckers,
  type ExactRef,
  type ModelEvent,
  type PrologueHost,
  type Runtime,
  type SubagentHandle,
  type WaitArrangement,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createNodeHost } from "../src/node.js";
import {
  armBackgroundWake,
  assertSubagentAuthority,
  unknownWritesCheck,
} from "../src/orchestration/core/index.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";
import { boardOf } from "./support/boards.js";

const APP = { appId: "prologue.wave1.taskboard-orch", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const freshSecret = () => new TextEncoder().encode("sk-wave1-test");

const cleanupDirs: string[] = [];
const cleanupServers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanupServers.length > 0) {
    await cleanupServers.pop()!().catch(() => undefined);
  }
  while (cleanupDirs.length > 0) {
    rmSync(cleanupDirs.pop()!, { recursive: true, force: true });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

async function until(check: () => boolean | Promise<boolean>, why: string, ms = 10_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting: ${why}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

function waitTerminal(run: { subscribe: (listener: (event: ModelEvent) => void) => void }): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
}

function openaiToolCall(id: string, name: string, args: unknown): readonly string[] {
  return [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\n`,
    `data: [DONE]\n\n`,
  ];
}

function openaiSay(text: string): readonly string[] {
  return [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\n`,
    `data: [DONE]\n\n`,
  ];
}

/** Check only the initial user message of the request (never tool-call arguments in history). */
function firstUserMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { messages?: Array<{ role: string; content?: unknown }> };
    const firstUser = (parsed.messages ?? []).find((msg) => msg.role === "user");
    return firstUser === undefined ? "" : JSON.stringify(firstUser.content ?? "");
  } catch {
    return "";
  }
}

/** Real loopback HTTP SSE model server on 127.0.0.1:<ephemeral> for real NodeHost tests. */
async function startModelServer(
  handler: (body: string, firstUser: string, count: number) => Promise<readonly string[]> | readonly string[],
): Promise<{ readonly endpoint: string; readonly bodies: string[]; close(): Promise<void> }> {
  const bodies: string[] = [];
  let count = 0;
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8");
    bodies.push(body);
    count += 1;
    try {
      const frames = await handler(body, firstUserMessage(body), count);
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      for (const frame of frames) res.write(frame);
      res.end();
    } catch (error) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(error instanceof Error ? error.message : String(error));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Failed to bind loopback server");
  const close = () => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
  cleanupServers.push(close);
  return { endpoint: `http://127.0.0.1:${String(address.port)}/v1/chat/completions`, bodies, close };
}

function wrapNodeHost(
  base: PrologueHost,
  storageOverrides: Partial<PrologueHost["storage"]>,
  hostOverrides?: Partial<PrologueHost>,
): PrologueHost {
  const storage: PrologueHost["storage"] = new Proxy(base.storage, {
    get(target, prop) {
      if (typeof prop === "string" && Object.hasOwn(storageOverrides, prop)) {
        return storageOverrides[prop as keyof PrologueHost["storage"]];
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { ...base, storage, ...(hostOverrides ?? {}) };
}

describe("Wave 1 Taskboard & Orchestration live tests (real NodeHost SQLite)", () => {
  it("Item 1 (V-P0-13): keepFinished: 0 protects terminal steps with active attempts (running, dispatching, needs-reconciliation) across SQLite restart", async () => {
    const home = tempDir("prologue-w1-prune-");
    const storeRoot = join(home, "store");
    const open = () => createRuntime({ app: APP, host: createNodeHost({ storageRoot: storeRoot }), preset: "local-agent", network: { model: true } });

    const first = await open();
    const s1 = mintRef("session", "sess-1");
    const s2 = mintRef("session", "sess-2");
    const s3 = mintRef("session", "sess-3");
    const rRunning = mintRef("run", "run-running");
    const rRecon = mintRef("run", "run-recon");
    let boardRef!: ExactRef<"task-board">;
    try {
      const rb = runBoardOf(first);
      let board = await boardOf(first.boards, {
        keepFinished: 0,
        nodes: [
          { id: "n-running", title: "has running attempt", ...NODE, assignee: s1 },
          { id: "n-dispatching", title: "has dispatching attempt", ...NODE, assignee: s2 },
          { id: "n-recon", title: "has needs-reconciliation attempt", ...NODE, assignee: s3 },
          { id: "n-plain", title: "plain terminal", ...NODE },
          { id: "live", title: "still active", ...NODE },
        ],
      });
      boardRef = board.ref;

      // Open active attempts on three nodes, then mark all four nodes terminal.
      board = await rb.beginAttempt({ ref: boardRef, expectedVersion: board.version, nodeId: "n-running", attempt: { session: s1, run: rRunning, requestKey: "k-run" }, atMs: 1 });
      board = await rb.beginAttempt({ ref: boardRef, expectedVersion: board.version, nodeId: "n-dispatching", attempt: { session: s2, requestKey: "k-disp" }, atMs: 1 });
      board = await rb.beginAttempt({ ref: boardRef, expectedVersion: board.version, nodeId: "n-recon", attempt: { session: s3, run: rRecon, requestKey: "k-recon" }, atMs: 1 });
      const reconAttemptId = board.nodes.find((one) => one.id === "n-recon")!.attempts[0]!.id;
      board = await rb.settleAttempt({ ref: boardRef, expectedVersion: board.version, nodeId: "n-recon", attemptId: reconAttemptId, state: "needs-reconciliation", atMs: 2 });

      for (const id of ["n-running", "n-dispatching", "n-recon", "n-plain"]) {
        board = await first.boards.transition({ ref: boardRef, expectedVersion: board.version, nodeId: id, to: "running" });
        board = await first.boards.transition({ ref: boardRef, expectedVersion: board.version, nodeId: id, to: "succeeded" });
      }
      // Plain terminal node (no active attempt) was pruned immediately; all 3 nodes with active attempts MUST stay!
      expect(board.nodes.map((one) => one.id)).toEqual(["n-running", "n-dispatching", "n-recon", "live"]);
      expect(first.boards.attemptOf(rRunning)).toMatchObject({ board: boardRef, node: "n-running" });
      expect(first.boards.attemptOf(rRecon)).toMatchObject({ board: boardRef, node: "n-recon" });

      // Trigger another write: protected nodes and held.runs still survive.
      board = await first.boards.report({ ref: boardRef, expectedVersion: board.version, nodeId: "live", by: undefined, app: true, note: "tick", atMs: 3 });
      expect(board.nodes.map((one) => one.id)).toEqual(["n-running", "n-dispatching", "n-recon", "live"]);
      expect(first.boards.attemptOf(rRunning)?.node).toBe("n-running");
    } finally {
      await first.shutdown();
    }

    // Reopen on real SQLite: boot attempt recovery sees n-running and n-dispatching, settles them,
    // and prune() immediately cleans them up once settled while n-recon stays protected.
    const second = await open();
    try {
      const recovered = second.boards.get(boardRef);
      expect(recovered.nodes.map((one) => one.id)).toEqual(["n-recon", "live"]);
      expect(second.boards.attemptOf(rRunning)).toBeUndefined();
      expect(second.boards.attemptOf(rRecon)?.node).toBe("n-recon");
      expect(second.ledgerFailures).toEqual([]);
    } finally {
      await second.shutdown();
    }
  }, 25_000);

  it("Item 2 (V-P0-14 + RT-NEW-02, TS-28): parent S1 -> board-open S2 isolates S1 subagent authority and armBackgroundWake across SQLite restart", async () => {
    const home = tempDir("prologue-w1-v014-");
    const storeRoot = join(home, "store");
    let boardId = "";
    let runtime!: Runtime;
    let parentTurn = 0;
    let childTurn = 0;
    const server = await startModelServer((_body, user) => {
      const version = () => runtime.boards.get(mintRef("task-board", boardId)).version;
      if (user.includes("SUB-S1-WORK")) {
        childTurn += 1;
        if (childTurn === 1) return openaiToolCall("c1-rep", "board-report", { board: boardId, version: version(), node: "s1.c1", note: "sub done", state: "succeeded" });
        return openaiSay("sub s1 finished");
      }
      if (user.includes("SUB-CONT-WORK")) return openaiSay("sub continued ok");
      parentTurn += 1;
      if (parentTurn === 1) return openaiToolCall("p1", "dispatch-subagent", { instruction: "SUB-S1-WORK", idempotencyKey: "c1", tools: ["read"] });
      if (parentTurn === 2) return openaiToolCall("p2", "board-report", { board: boardId, version: version(), node: "s1", note: "s1 done", state: "succeeded" });
      if (parentTurn === 3) return openaiToolCall("p3", "board-open", { node: "s2" });
      return openaiSay("parent now on s2");
    });

    const open = () => createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: storeRoot }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime = await open();
    let childRef!: ExactRef<"subagent">;
    let expectedTarget!: { readonly parent: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> }; readonly expectedRun: ExactRef<"run"> };
    let boardRef!: ExactRef<"task-board">;
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, {
        keepFinished: 5,
        nodes: [
          { id: "s1", title: "step 1", ...NODE, assignee: session.ref },
          { id: "s2", title: "step 2", ...NODE, assignee: session.ref },
        ],
      });
      boardRef = board.ref;
      boardId = board.ref.id;
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: freshSecret() } });

      const started = await runtime.startAgentRun({
        session,
        collaboration: { board: boardId, node: "s1" },
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "do s1 then s2" }] },
        agent: { idempotencyKey: "parent-s1-s2", mode: "build", budget: { maxTurns: 10 } },
      });
      const end = await waitTerminal(started.run);
      expect(end.type, JSON.stringify(end)).toBe("completed");
      await until(() => runtime.subagents.list().length === 1 && runtime.subagents.list()[0]!.state === "completed", "child settled");

      const child = runtime.subagents.list()[0]!;
      childRef = child.ref;
      expectedTarget = { parent: { session: child.parentSession, run: child.parentRun }, expectedRun: child.run };

      // Parent's latest attemptOf is now s2, while child's authority recorded parentNode: "s1"!
      expect(runtime.boards.attemptOf(started.run.ref)?.node).toBe("s2");
      expect(child.authority).toMatchObject({ board: { id: boardId }, node: "s1.c1", parentNode: "s1", parentGeneration: 1 });

      // RT-NEW-02: armBackgroundWake on s2 MUST NOT attribute s1's child to s2 (even with empty reminded set)!
      await until(() => runtime.boards.get(boardRef).nodes.find((one) => one.id === "s2")?.attempts[0]?.state === "settled", "s2 attempt settled");
      expect(runtime.waits.list({ board: boardId, node: "s2" })).toEqual([]);
      await armBackgroundWake({
        boards: runBoardOf(runtime),
        waits: waitOwner(runtime),
        subagents: runtime.subagents,
        session: session.ref,
        run: started.run.ref,
        binding: { board: boardId, node: "s2", generation: 1 },
        nowMs: Date.now(),
        reminded: new Set(),
        limits: { maxConditions: 8, maxReasonChars: 500, autoContinue: true },
      });
      expect(runtime.waits.list({ board: boardId, node: "s2" })).toEqual([]);

      // Also verify fromBoard: true child is never mis-attributed to s2.
      const fakeFromBoard: SubagentHandle = {
        ...child,
        ref: mintRef("subagent", "fb-child"),
        authority: { board: boardRef, node: "s1.c1", generation: 1, fromBoard: true },
      };
      await armBackgroundWake({
        boards: runBoardOf(runtime),
        waits: waitOwner(runtime),
        subagents: { list: () => [fakeFromBoard] },
        session: session.ref,
        run: started.run.ref,
        binding: { board: boardId, node: "s2", generation: 1 },
        nowMs: Date.now(),
        reminded: new Set(),
        limits: { maxConditions: 8, maxReasonChars: 500, autoContinue: true },
      });
      expect(runtime.waits.list({ board: boardId, node: "s2" })).toEqual([]);
    } finally {
      await runtime.shutdown();
    }

    // Reopen SQLite and verify V-P0-14 across restart:
    // 1. Handing off S2 MUST NOT kill / invalidate S1's subagent.
    // 2. Handing off S1 MUST immediately reject S1's subagent with TASKBOARD_STALE_GENERATION.
    const second = await open();
    try {
      const otherSession = await second.sessions.create();
      const restoredChild = second.subagents.get(childRef)!;
      expect(restoredChild.authority).toMatchObject({ parentNode: "s1", parentGeneration: 1 });

      // Hand off S2 -> S2 moves to generation 2, S1 stays generation 1.
      const bBefore = second.boards.get(boardRef);
      await second.boards.handOver({
        ref: boardRef, expectedVersion: bBefore.version, nodeId: "s2",
        from: bBefore.nodes.find((one) => one.id === "s2")!.assignee, to: otherSession.ref, note: "hand off s2", atMs: Date.now(),
      });
      expect(() => assertSubagentAuthority(runBoardOf(second), second.subagents.get(childRef)!, {
        linkForSession: id => second.subagents.list().find(child => child.session.id === id),
      })).not.toThrow();

      // Continuing S1's subagent succeeds despite S2 handoff!
      const cred2 = await second.credentials.write({ label: "k2", secret: { plaintext: freshSecret() } });
      const cont = await second.subagents.continue({
        child: childRef,
        expected: expectedTarget,
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred2.ref, messages: [{ role: "user", text: "SUB-CONT-WORK" }] },
        agent: { idempotencyKey: "cont-after-s2-handoff", mode: "build" },
      });
      const contEnd = await waitTerminal(cont.run);
      expect(contEnd.type, JSON.stringify(contEnd)).toBe("completed");
      await until(() => second.subagents.get(childRef)?.state === "completed", "continued child settled");

      // Direct revocation test with active S1b -> handoff S1b while parent already moved to S2b.
      const pSession = await second.sessions.create();
      const b2 = await boardOf(second.boards, {
        keepFinished: 5,
        nodes: [
          { id: "s1b", title: "s1b", ...NODE, assignee: pSession.ref },
          { id: "s1b.c", title: "child", ...NODE, parent: "s1b", assignee: otherSession.ref },
          { id: "s2b", title: "s2b", ...NODE, assignee: pSession.ref },
        ],
      });
      const rb2 = runBoardOf(second);
      const pRun = mintRef("run", "p-run-b");
      let v = b2.version;
      v = (await rb2.beginAttempt({ ref: b2.ref, expectedVersion: v, nodeId: "s1b", attempt: { session: pSession.ref, run: pRun, requestKey: "k1" }, atMs: 1 })).version;
      const a1 = second.boards.get(b2.ref).nodes.find((one) => one.id === "s1b")!.attempts[0]!.id;
      v = (await rb2.settleAttempt({ ref: b2.ref, expectedVersion: v, nodeId: "s1b", attemptId: a1, state: "settled", atMs: 2 })).version;
      v = (await rb2.beginAttempt({ ref: b2.ref, expectedVersion: v, nodeId: "s2b", attempt: { session: pSession.ref, run: pRun, requestKey: "k2" }, atMs: 3 })).version;
      expect(second.boards.attemptOf(pRun)?.node).toBe("s2b");

      const handleS1b: SubagentHandle = {
        ref: mintRef("subagent", "sub-s1b"),
        key: "p.c",
        parent: "p",
        parentSession: pSession.ref,
        parentRun: pRun,
        session: otherSession.ref,
        run: mintRef("run", "c-run-b"),
        authority: { board: b2.ref, node: "s1b.c", generation: 1, parentNode: "s1b", parentGeneration: 1 },
        state: "completed",
        startedAtMs: 1,
      };
      expect(() => assertSubagentAuthority(rb2, handleS1b, { linkForSession: () => undefined })).not.toThrow();

      // Hand off S2b -> S1b's subagent STILL valid!
      v = (await second.boards.handOver({ ref: b2.ref, expectedVersion: v, nodeId: "s2b", from: pSession.ref, to: otherSession.ref, note: "move s2b", atMs: 4 })).version;
      expect(() => assertSubagentAuthority(rb2, handleS1b, { linkForSession: () => undefined })).not.toThrow();

      // Hand off S1b -> S1b's subagent MUST be rejected with TASKBOARD_STALE_GENERATION!
      await second.boards.handOver({ ref: b2.ref, expectedVersion: v, nodeId: "s1b", from: pSession.ref, to: otherSession.ref, note: "revoke s1b", atMs: 5 });
      let err: unknown;
      try {
        assertSubagentAuthority(rb2, handleS1b, { linkForSession: () => undefined });
      } catch (caught) {
        err = caught;
      }
      expect(isPrologueError(err) && err.code).toBe("TASKBOARD_STALE_GENERATION");
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("Item 3 (V-P0-15 tail + Guardrail #5): boot waits.check() transient settle error does not crash-loop createRuntime, and end-step wait allows open child steps", async () => {
    const home = tempDir("prologue-w1-v015-");
    const storeRoot = join(home, "store");
    const checkState = { result: { status: "pending" } as CheckerResult };
    const conditionCheckers: ConditionCheckers = {
      describe: (id) => (id === "job" ? { readOnly: true, checkParams: () => undefined } : undefined),
      check: async () => checkState.result,
    };

    const first = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: storeRoot }),
      preset: "local-agent",
      network: { model: true },
      conditionCheckers,
      config: { waits: { external: { minFirstMs: 20, maxIntervalMs: 50 } } },
    });
    let boardRef!: ExactRef<"task-board">;
    let waitId = "";
    try {
      const session = await first.sessions.create();
      const board = await boardOf(first.boards, {
        keepFinished: 5,
        nodes: [
          { id: "parent", title: "parent with child", ...NODE, assignee: session.ref },
          { id: "open-child", title: "still open", ...NODE, parent: "parent" },
          { id: "boot-step", title: "boot wait step", ...NODE, assignee: session.ref },
          { id: "dep", title: "dep", ...NODE },
        ],
      });
      boardRef = board.ref;
      await first.boards.transition({ ref: boardRef, nodeId: "parent", to: "running" });
      await first.boards.transition({ ref: boardRef, nodeId: "boot-step", to: "running" });
      await first.boards.transition({ ref: boardRef, nodeId: "dep", to: "running" });

      // Guardrail #5: armWait({ ends: true }) MUST still be allowed when parent has open child steps!
      const endWait = await first.waits.arm({
        session: session.ref,
        reason: "watch parent job",
        by: "app",
        arrangement: {
          scope: { kind: "board-step" as const, board: boardRef.id, node: "parent", generation: 1 },
          on: [{ kind: "external", check: { checker: { id: "job" }, params: {} } }],
          mode: "all", until: "success", onFailure: "continue", onEarlyContinue: "keep",
          deadlineMs: Date.now() + 60_000, autoContinue: false, afterwards: "end-step",
        },
      });
      expect(endWait.already).toBe(false);
      checkState.result = { status: "satisfied" };
      await until(() => first.boards.get(boardRef).nodes.find((one) => one.id === "parent")?.state === "blocked", "parent moved to blocked instead of crashing");

      // Arm a second wait on boot-step waiting on dep, then shutdown and advance past deadline on boot!
      const bootWait = await first.waits.arm({
        session: session.ref,
        reason: "boot wait",
        by: "app",
        arrangement: {
          scope: { kind: "board-step" as const, board: boardRef.id, node: "boot-step", generation: 1 },
          on: [{ kind: "node", board: boardRef.id, node: "dep" }],
          mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep",
          deadlineMs: Date.now() + 250, autoContinue: false, afterwards: "end-step",
        },
      });
      waitId = bootWait.wait.ref.id;
    } finally {
      await first.shutdown();
    }

    // Wait past boot-step's wait deadline so boot waits.check() will attempt to settle the board immediately.
    await new Promise((resolve) => setTimeout(resolve, 320));

    // Inject a single transient STORAGE_UNAVAILABLE failure on taskboards batch write during boot waits.check().
    const baseHost = createNodeHost({ storageRoot: storeRoot });
    let failOnce = true;
    const flakyHost = wrapNodeHost(baseHost, {
      commitBatch: async (items) => {
        if (failOnce && items.some((one) => one.kind.includes("taskboards"))) {
          failOnce = false;
          throw createPrologueError("STORAGE_UNAVAILABLE", "transient sqlite busy during boot");
        }
        return baseHost.storage.commitBatch(items);
      },
    });

    // createRuntime MUST NOT crash-loop despite the transient board.settle() throw inside waits.check()!
    const second = await createRuntime({ app: APP, host: flakyHost, preset: "local-agent", network: { model: true } });
    try {
      expect(failOnce).toBe(false);
      expect(second.ledgerFailures.some((entry) => entry.kind === "stored-row-skipped" && entry.detail?.includes("waits could not finish settling during reopen"))).toBe(true);
      expect(second.waits.get(waitId)?.state).toBe("expired");
      // Once the transient fault is gone, retry settles the board step cleanly!
      await waitOwner(second).check(Date.now());
      const settledNode = second.boards.get(boardRef).nodes.find((one) => one.id === "boot-step")!;
      expect(settledNode.state).toBe("blocked");
      expect(settledNode.wait).toBeUndefined();
    } finally {
      await second.shutdown();
    }
  }, 25_000);

  it.each([[true, false], [false, false], [false, true]] as const)("交接前已完成子代理，重启后只接受新父会话的续跑，交还到新代（父格绑定 %s，原账暂不可读 %s）", async (bound, blocked) => {
    const storeRoot = join(tempDir("prologue-handoff-child-"), "store");
    let turn = 0;
    const server = await startModelServer(async (_body, user) => {
      if (user.includes("CHILD-HANDOFF")) return openaiSay("observed");
      if (turn++ === 0) return openaiToolCall("p1", "dispatch-subagent", { instruction: "CHILD-HANDOFF", idempotencyKey: "kid", tools: ["read"] });
      return openaiSay("parent done");
    });
    let loseEnvelope = false, rejected = 0, unreadableRun: string | undefined;
    const open = () => {
      const host = createNodeHost({ storageRoot: storeRoot });
      const read = host.storage.readSecure.bind(host.storage);
      host.storage.readSecure = async row => {
        if (row.kind.endsWith("~runs") && row.id === unreadableRun) throw new Error("original run is not readable");
        return read(row);
      };
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async row => {
        if (loseEnvelope && row.kind.endsWith("~envelopes")) {
          rejected++;
          throw new Error("receipt not delivered");
        }
        return commit(row);
      };
      return createRuntime({ app: APP, host, preset: "local-agent",
      network: { model: true, loopback: true }, rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    };
    const first = await open();
    const start = async (rt: typeof first, text: string) => ({ protocol: "openai-compatible" as const, endpoint: server.endpoint, model: "local",
      credentialRef: (await rt.credentials.write({ label: "k", secret: { plaintext: freshSecret() } })).ref,
      messages: [{ role: "user" as const, text }] });
    const parent = await first.sessions.create();
    const board = await boardOf(first.boards, { keepFinished: 5, nodes: bound ?
      [{ id: "root", title: "project", dependsOn: [], onFailure: "block-for-human", assignee: parent.ref }] : [] });
    const { run } = await first.startAgentRun({ session: parent, collaboration: { board: board.ref.id, ...(bound && { node: "root" }) },
      start: await start(first, "delegate"), agent: { idempotencyKey: "first", mode: "build" } });
    expect((await waitTerminal(run)).type).toBe("completed");
    await until(() => first.subagents.list()[0]?.state === "completed", "settled child");
    if (bound) await until(() => first.boards.get(board.ref).nodes.find(n => n.id === "root")?.attempts[0]?.state === "settled", "parent attempt closed");
    const original = first.subagents.list()[0]!;
    const before = first.boards.get(board.ref).nodes.find(n => n.id === original.authority!.node)!;
    expect(before.assignee).toEqual(parent.ref);
    const childHandoff = await first.handoffSession({ from: original.session, boards: "assigned", idempotencyKey: "child-clean" });
    expect(first.subagents.get(original.ref)).toMatchObject({
      session: childHandoff.sessionSuccessor, runSession: original.session, parentSession: parent.ref, run: original.run,
    });
    const receipt = await first.handoffSession({ from: parent.ref, boards: "assigned", idempotencyKey: "to-new" });
    const direct = first.subagents.get(original.ref)!;
    expect(direct.parentSession).toEqual(receipt.sessionSuccessor);
    expect(direct.authority!.generation).toBe(before.generation + 1);
    if (bound) expect(direct.authority!.parentGeneration).toBe(original.authority!.parentGeneration! + 1);
    else expect(direct.authority!.fromBoard).toBe(true);
    await first.shutdown();
    const second = await open();
    const reports = (runtime: typeof first, runId: string) => runtime.delivery.list({ to: receipt.sessionSuccessor })
      .filter(item => item.attachments.some(one => one.kind === "subagent-result" && one.id === runId));
    let latest = "";
    try {
      if (bound) expect(second.ledgerFailures.filter(one => one.kind === "subagent-writeback-failed")).toEqual([]);
      const child = second.subagents.get(original.ref)!;
      expect(child.parentSession).toEqual(receipt.sessionSuccessor);
      expect(child).toMatchObject({ session: childHandoff.sessionSuccessor, runSession: original.session, state: "completed" });
      expect(child.authority).toEqual(direct.authority);
      const cont = { child: child.ref, start: await start(second, "CHILD-HANDOFF follow-up"), agent: { mode: "build" as const, idempotencyKey: "continue" } };
      const target = (session: typeof parent.ref) => ({ parent: { session, run: original.parentRun }, expectedRun: original.run });
      await expect(second.subagents.continue({ ...cont, expected: target(parent.ref) })).rejects.toMatchObject({ code: "SUBAGENT_NOT_FOUND" });
      loseEnvelope = !bound;
      const next = await second.subagents.continue({ ...cont, expected: target(receipt.sessionSuccessor) });
      expect((await waitTerminal(next.run)).type).toBe("completed");
      await until(() => second.subagents.get(child.ref)?.state === "completed", "settled again");
      expect(second.subagents.get(child.ref)?.runSession).toBeUndefined();
      latest = next.run.ref.id;
      if (!bound) {
        await until(() => rejected > 0, "second report was interrupted");
        expect(reports(second, latest)).toHaveLength(0);
      }
      const handed = second.boards.get(board.ref).nodes.find(n => n.id === before.id)!;
      expect(handed.assignee).toEqual(receipt.sessionSuccessor);
      expect(handed.reports.at(-1)).toMatchObject({ handover: { from: child.session, to: receipt.sessionSuccessor } });
      const other = await second.sessions.create();
      await second.boards.handOver({ ref: board.ref, nodeId: before.id, from: receipt.sessionSuccessor, to: other.ref,
        expectedVersion: second.boards.get(board.ref).version, note: "other session took it", atMs: Date.now() });
      const changed = second.boards.get(board.ref);
      await expect(second.subagents.continue({ ...cont, agent: { ...cont.agent, idempotencyKey: "stale" } }))
        .rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
      expect(second.boards.get(board.ref)).toEqual(changed);
    } finally { await second.shutdown(); }
    loseEnvelope = false;
    for (const attempt of ["repair", "check deduplication"]) {
      unreadableRun = blocked && attempt === "repair" ? `${original.session.id}.${original.run.id}` : undefined;
      const reopened = await open();
      try {
        expect(reports(reopened, latest), attempt).toMatchObject([{ from: childHandoff.sessionSuccessor, state: "completed" }]);
        expect(reopened.ledgerFailures.filter(one => one.kind === "subagent-writeback-failed")).toHaveLength(unreadableRun ? 1 : 0);
        expect(reports(reopened, original.run.id)).toEqual([]);
      } finally { await reopened.shutdown(); }
    }
  }, 20_000);

  it.each([
    "assigned", "descendant", "reopen", "interrupted", "split first", "wait first",
    "transfer before", "transfer after", "transfer twice", "assigned reply", "descendant reply", "cancel after report",
  ] as const)("the dispatcher follows the assignment and a helper cannot ask itself for information (%s)", async mode => {
    const storageRoot = tempDir("prologue-w1-child-question-");
    const split = mode === "split first" || mode === "wait first";
    const reportFirst = mode === "assigned reply" || mode === "descendant reply" || mode === "cancel after report";
    const begin = Promise.withResolvers<void>(), work = Promise.withResolvers<void>(), reply = Promise.withResolvers<void>();
    let runtime!: Runtime, board = "", step = "", sent = false, ready = false, reported = false, replying = false;
    const server = await startModelServer(async (_body, user) => {
      if (user.includes("NEW-WORKER")) return openaiSay("received");
      if (user.includes("OTHER-QUESTION")) return openaiToolCall("other", "ask-user", { purpose: "person", why: "What colour?" });
      if (user.includes("ANSWER-RECEIVED")) {
        await reply.promise;
        return openaiSay("all receipts present");
      }
      if (!user.includes("CHECK-RECEIPTS")) {
        if (!sent) {
          sent = true;
          return openaiToolCall("send", "dispatch-subagent", { instruction: "CHECK-RECEIPTS", idempotencyKey: "check", background: true, tools: ["board-plan", "board-open", "board-report", "ask-user"] });
        }
        if (mode !== "wait first") await until(() => ready, "the helper holds its step");
        if (mode === "transfer before") await begin.promise;
        return openaiSay("handed out");
      }
      if (mode === "wait first") await begin.promise;
      const ref = mintRef("task-board", board), current = runtime.boards.get(ref);
      if (!step) {
        step = runtime.subagents.list()[0]!.authority!.node;
        if (mode !== "assigned" && mode !== "assigned reply") {
          const parent = step;
          step += ".receipts";
          return openaiToolCall("plan", "board-plan", { version: current.version, nodes: [
            { id: step, parent, title: "receipts", ...NODE },
            ...(split ? [{ id: step + ".more", parent, title: "invoices", ...NODE }] : []),
          ] });
        }
      } else if (current.nodes.find(one => one.id === step)?.state === "ready") return openaiToolCall("open", "board-open", { node: step });
      if (!ready) {
        ready = true;
        await work.promise;
        if (!split && !reportFirst) return openaiToolCall("question", "ask-user", { purpose: "information", why: "Which receipts?" });
      }
      if (!reported) {
        reported = true;
        return openaiToolCall("report", "board-report", { board, version: current.version, node: step, note: "checked May", state: "succeeded" });
      }
      if (reportFirst) { replying = true; await reply.promise; }
      if (!split) return openaiSay("all receipts present");
      if (current.nodes.find(one => one.id === step + ".more")?.state === "ready")
        return openaiToolCall("invoices", "board-open", { node: step + ".more" });
      return openaiToolCall("question", "ask-user", { purpose: "information", why: "Which invoices?" });
    });
    let block = false, missed = false;
    const boot = () => {
      const host = createNodeHost({ storageRoot }), commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async row => {
        if (block && row.kind.endsWith("~waits")) {
          missed = true;
          throw createPrologueError("STORAGE_UNAVAILABLE", "the question is saved before the observation");
        }
        return commit(row);
      };
      return createRuntime({ app: APP, host, preset: "local-agent",
        network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" },
        collaborationHost: { async admitDispatch() { return { admit: true }; } },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    };
    runtime = await boot();
    try {
      const session = await runtime.sessions.create(), cred = await runtime.credentials.write({ label: "k", secret: { plaintext: freshSecret() } });
      const task = await boardOf(runtime.boards, { keepFinished: 10, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      board = task.ref.id;
      const { run } = await runtime.startAgentRun({ session, collaboration: { board, node: "root" },
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "check the figures" }] },
        agent: { idempotencyKey: "handoff", mode: "build" } });
      const wait = () => runtime.waits.list({ session: session.ref.id }).find(one => one.scope.kind === "board-step")!;
      if (mode === "transfer before" || mode === "transfer after" || mode === "transfer twice") {
        await until(() => ready, "the helper opened the other step");
        const worker = runtime.subagents.list()[0]!, original = worker.authority!.node;
        const other = await runtime.sessions.create();
        await runtime.startAgentRun({ session: other,
          start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "OTHER-QUESTION" }] },
          agent: { idempotencyKey: "other", mode: "build" } });
        const question = () => runtime.effects.pendings.openOf(other.ref.id)[0];
        await until(() => !!question(), "the new owner has an unrelated question");
        const pending = question()!.ref.id;
        if (mode !== "transfer before") await until(() => wait()?.state === "waiting", "old wait");
        let from = worker.session;
        if (mode === "transfer twice") {
          const next = await runtime.sessions.create();
          await runtime.boards.handOver({ ref: task.ref, nodeId: original, from, to: next.ref, note: "transfer", atMs: Date.now() });
          const replacement = await runtime.startAgentRun({ session: next, collaboration: { board, node: original },
            start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "NEW-WORKER" }] },
            agent: { idempotencyKey: "take", mode: "build" } });
          expect((await waitTerminal(replacement.run)).type).toBe("completed");
          from = next.ref;
        }
        await runtime.boards.handOver({ ref: task.ref, nodeId: original, from, to: other.ref, note: "transfer", atMs: Date.now() });
        begin.resolve();
        expect((await waitTerminal(run)).type).toBe("completed");
        const explicit = await runtime.waits.arm({ session: session.ref, reason: "observe the new holder", arrangement: {
          scope: { kind: "session", session: session.ref }, mode: "all", until: "settled", early: true, on: [{ kind: "node", board, node: original, asks: {} }] } });
        expect(explicit.wait.observations[0]?.source?.ref).toBe(pending);
        await until(() => !!wait(), "the wait was registered");
        await runtime.boards.report({ ref: task.ref, expectedVersion: runtime.boards.get(task.ref).version, nodeId: original,
          by: undefined, app: true, note: "work ended", to: "failed", atMs: Date.now() });
        await until(() => wait()?.state !== "waiting", "the assignment ended");
        expect(wait().observations[0]?.source).toBeUndefined();
        expect(wait().observations[0]?.status).toBe("failed");
        return;
      }
      expect((await waitTerminal(run)).type).toBe("completed");
      const at = (id: string) => runtime.boards.get(task.ref).nodes.find(one => one.id === id)!;
      await until(() => at("root").continuation?.state === "armed", "waiting for the helper");
      const child = runtime.subagents.list()[0]!, assigned = child.authority!.node;
      begin.resolve();
      await until(() => ready, "the helper holds its step");
      block = mode === "interrupted";
      work.resolve();
      const observeReport = async () => {
        expect(at(step).state).toBe("succeeded");
        const observer = await runtime.sessions.create();
        const other = await runtime.waits.arm({ session: observer.ref, reason: "observe receipts", arrangement: {
          scope: { kind: "session", session: observer.ref }, mode: "all", until: "settled", early: true, on: [{ kind: "node", board, node: step }] } });
        expect(other.wait.observations[0]?.status).toBe("satisfied");
        expect(other.wait.observations[0]?.source).toBeUndefined();
      };
      if (reportFirst) {
        await until(() => replying, "the helper still owes its reply");
        expect(wait().on).toMatchObject([{ kind: "node", node: assigned }]);
        expect(wait().state).toBe("waiting");
        expect(at("root").continuation?.state).toBe("armed");
        if (mode === "cancel after report") {
          await runtime.subagents.cancel(child.ref);
          expect(runtime.subagents.get(child.ref)?.state).toBe("cancelled");
          await observeReport();
          await until(() => wait().state !== "waiting", "the helper stopped");
          expect(wait().observations[0]?.fact).toBe("node-called-off");
          return;
        }
        await observeReport();
        reply.resolve();
        await until(() => at("root").continuation?.state === "eligible", "the reply reached the dispatcher");
        expect(wait().observations[0]).toMatchObject({ status: "satisfied", source: { version: at(assigned).attempts.at(-1)!.id } });
        expect(runtime.waits.list({ session: session.ref.id })).toHaveLength(1);
        return;
      }
      const pending = () => runtime.effects.pendings.openOf(child.session.id)[0];
      await until(() => pending() !== undefined, "the helper asked");
      const question = pending()!;
      if (mode === "assigned") {
        expect(question).toMatchObject({ purpose: "information", questionParent: { session: session.ref.id, generation: at("root").generation } });
        await until(() => at("root").continuation?.state === "eligible", "the parent can supply the information");
        expect(wait().observations[0]).toMatchObject({ fact: "node-asks", source: { ref: question.ref.id } });
        return;
      }
      if (split) {
        expect(at(step + ".more").attempts.at(-1)?.run).toEqual(child.run);
        await observeReport();
        // Even the dispatcher can look at the first step without waiting for the reply.
        const manual = await runtime.waits.arm({ session: session.ref, reason: "observe receipts", arrangement: {
          scope: { kind: "session", session: session.ref }, mode: "all", until: "settled", early: true, on: [{ kind: "node", board, node: step }] } });
        expect(manual.wait.observations[0]?.status).toBe("satisfied");
        expect(at("root").continuation?.state).toBe("armed");
      }
      expect(wait().on).toMatchObject([{ kind: "node", node: assigned }]);
      expect(question.purpose).toBeUndefined();
      expect(question.questionParent).toBeUndefined();
      if (block) await until(() => missed, "the observation could not be written");
      else await until(() => wait().observations[0]?.source?.ref === question.ref.id, "the question stays with the person");
      let expectedVersion;
      if (mode !== "descendant") {
        await runtime.shutdown();
        block = false;
        runtime = await boot();
        await runtime.sessions.open(session.ref);
        const original = (await runtime.sessions.inspectRecovery(child.session)).runs.find(one => one.ref.id === child.run.id);
        expect(original?.canAnswer).toBe(true);
        expectedVersion = original!.version;
      }
      expect(at("root").continuation?.state).toBe("armed");
      expect(wait()).toMatchObject({ state: "waiting", observations: [{ status: "pending", source: { ref: question.ref.id } }] });
      // A session observation is not the automatic continuation, even for the same parent.
      for (const asks of [{}, { since: question.preparedAtMs }]) {
        const seen = await runtime.waits.arm({ session: session.ref, reason: "observe the question", arrangement: {
          scope: { kind: "session", session: session.ref }, mode: "all", until: "settled", early: true,
          on: [{ kind: "node", board, node: split ? step + ".more" : step, asks }] } });
        expect(seen.wait.observations[0]).toMatchObject({ fact: "node-asks", source: { ref: question.ref.id } });
      }
      const request = { session: child.session, run: child.run, pending: question.ref,
        answer: { kind: "text" as const, text: "May" }, ...(expectedVersion !== undefined && { expectedVersion }) };
      if (mode === "descendant") {
        await expect(runtime.answerAndContinue({ ...request, fromParent: { run: child.run, basis: "the receipts" }, assertCurrent() {} }))
          .rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      }
      const result = await runtime.answerAndContinue(request);
      if (mode !== "descendant") {
        expect(result.status).toBe("queued");
        expect((await runtime.effects.pendings.read(question.ref))?.state).toBe("settled");
        expect(at("root").continuation?.state).toBe("armed");
        if (!split || result.status !== "queued") return;
        await runtime.shutdown();
        runtime = await boot();
        expect(wait().state).toBe("waiting");
        const again = await runtime.credentials.write({ label: "next", secret: { plaintext: freshSecret() } });
        const next = await runtime.subagents.continue({ child: child.ref,
          expected: { parent: { session: child.parentSession, run: child.parentRun }, expectedRun: child.run },
          queued: [result.inputId], agent: { idempotencyKey: "read-answer", mode: "build" },
          start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: again.ref,
            messages: [{ role: "user", text: "ANSWER-RECEIVED" }] } });
        expect(wait().state).toBe("waiting");
        reply.resolve();
        expect((await waitTerminal(next.run)).type).toBe("completed");
        await until(() => at("root").continuation?.state === "eligible", "the final reply reached the dispatcher");
        const receipt = at(assigned).attempts.at(-1)!;
        expect(receipt.run).toEqual(next.run.ref);
        expect(wait().observations[0]).toMatchObject({ status: "satisfied", source: { version: receipt.id } });
        expect(runtime.waits.list({ session: session.ref.id }).filter(one => one.scope.kind === "board-step")).toHaveLength(1);
        return;
      }
      expect(result.status).toBe("delivered");
      await until(() => at("root").continuation?.state === "eligible", "the helper's result arrived");
      expect(wait().observations[0]?.fact).not.toBe("node-asks");
      expect(runtime.waits.list({ session: session.ref.id }).filter(one => one.scope.kind === "board-step")).toHaveLength(1);
    } finally {
      begin.resolve(); work.resolve(); reply.resolve();
      await runtime.shutdown();
      await server.close();
    }
  }, 30_000);

  it.each(["accepted", "completed", "in flight"])("clean handoff preserves exactly one unread report (%s)", async phase => {
    const storageRoot = join(tempDir("prologue-unread-report-"), "store");
    let turn = 0;
    const marker = "UNREAD-child-result-417";
    const server = await startModelServer(async (body, user) => {
      if (user.includes("NEW-CHILD-REQUEST")) return openaiSay(marker);
      if (user.includes("OLD-CHILD-REQUEST")) return openaiSay("first");
      if (turn++ === 0) return openaiToolCall("p1", "dispatch-subagent", { instruction: "OLD-CHILD-REQUEST", idempotencyKey: "kid", tools: ["read"] });
      return openaiSay(body.includes(marker) ? "received" : "done");
    });
    const host = createNodeHost({ storageRoot });
    const open = (source: PrologueHost = createNodeHost({ storageRoot })) => createRuntime({ app: APP, host: source, preset: "local-agent",
      network: { model: true, loopback: true }, rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    const first = await open(host);
    const start = async (rt: typeof first, text: string) => ({ protocol: "openai-compatible" as const, endpoint: server.endpoint, model: "local",
      credentialRef: (await rt.credentials.write({ label: "k", secret: { plaintext: freshSecret() } })).ref,
      messages: [{ role: "user" as const, text }] });
    const key = "handoff-pending";
    const parent = await first.sessions.create();
    let next: ExactRef<"session">;
    const release = Promise.withResolvers<void>(), started = Promise.withResolvers<void>();
    try {
      const board = await boardOf(first.boards, { keepFinished: 5, nodes: [] });
      const { run } = await first.startAgentRun({ session: parent, collaboration: { board: board.ref.id },
        start: await start(first, "delegate"), agent: { idempotencyKey: "first", mode: "build" } });
      expect((await waitTerminal(run)).type).toBe("completed");
      await until(() => first.subagents.list()[0]?.state === "completed", "first child settled");
      const child = first.subagents.list()[0]!;
      await until(() => first.delivery.list({ to: parent.ref }).some(one => one.state === "completed" &&
        one.attachments.some(ref => ref.kind === "subagent-result" && ref.id === child.run.id)), "first report settled");
      const commit = host.storage.commit.bind(host.storage);
      let refused = false;
      host.storage.commit = async row => {
        if (phase === "accepted" && !refused && row.kind.endsWith("~sessions") && row.id === parent.ref.id && Array.isArray(row.metadata.injected)) {
          refused = true;
          throw new Error("parent input not durable");
        }
        if (phase === "in flight" && row.kind.endsWith("~envelopes")) {
          started.resolve();
          await release.promise;
        }
        return commit(row);
      };
      const continued = await first.subagents.continue({ child: child.ref, start: await start(first, "NEW-CHILD-REQUEST"),
        agent: { idempotencyKey: "another", mode: "build" } });
      expect((await waitTerminal(continued.run)).type).toBe("completed");
      const report = () => first.delivery.list({ to: parent.ref }).find(one => one.attachments.some(ref =>
        ref.kind === "subagent-result" && ref.id === continued.run.ref.id));
      if (phase === "in flight") await started.promise;
      else if (phase === "accepted") {
        await until(() => refused && first.ledgerFailures.some(one => one.kind === "subagent-writeback-failed"), "failed after acceptance");
        expect(report()?.state).toBe("accepted");
      } else await until(() => report()?.state === "completed", "unread child report");
      const handoff = first.handoffSession({ from: parent.ref, idempotencyKey: key, boards: "assigned" });
      release.resolve();
      next = (await handoff).sessionSuccessor;
      expect(report()?.state).toBe("completed");
    } finally { release.resolve(); await first.shutdown(); }
    for (const read of [true, false]) {
      const runtime = await open();
      try {
        const session = (await runtime.sessions.open(next))!;
        const run = await session.startRun(await start(runtime, "receive"));
        expect((await waitTerminal(run)).type).toBe("completed");
        expect(server.bodies.at(-1)!.split(marker)).toHaveLength(read ? 2 : 1);
        const inputs = (await session.replay(run.ref)).filter(event => event.type === "prompt" && event.source === "peer" && event.text.includes(marker));
        expect(inputs).toHaveLength(read ? 1 : 0);
        next = (await runtime.handoffSession({ from: next, idempotencyKey: key, boards: "assigned" })).sessionSuccessor;
      } finally { await runtime.shutdown(); }
    }
  }, 20_000);

  it("Item 4 (RT-NEW-03): crash recovery handBack() falls back to attempt.origin.session for T3b top-level child steps and syncs recordAuthority generation", async () => {
    const home = tempDir("prologue-w1-rt03-");
    const storeRoot = join(home, "store");
    let holdRelease!: () => void;
    const heldGate = new Promise<void>((resolve) => { holdRelease = resolve; });
    let childInFlight!: () => void;
    const childStarted = new Promise<void>((resolve) => { childInFlight = resolve; });
    let parentTurn = 0;

    const server = await startModelServer(async (_body, user) => {
      if (user.includes("T3B-CRASH-CHILD")) {
        childInFlight();
        await heldGate;
        return openaiSay("late never seen");
      }
      if (user.includes("T3B-AFTER-RECOVERY")) return openaiSay("recovered and continued");
      parentTurn += 1;
      if (parentTurn === 1) return openaiToolCall("p1", "dispatch-subagent", { instruction: "T3B-CRASH-CHILD", idempotencyKey: "top-kid", background: true, tools: ["read"] });
      return openaiSay("parent launched child");
    });

    const open = () => createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: storeRoot }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });

    const first = await open();
    const session = await first.sessions.create();
    const board = await boardOf(first.boards, { keepFinished: 5, nodes: [] });
    const cred = await first.credentials.write({ label: "k", secret: { plaintext: freshSecret() } });

    const parent = await first.startAgentRun({
      session,
      collaboration: { board: board.ref.id },
      start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "dispatch t3b kid" }] },
      agent: { idempotencyKey: "t3b-parent", mode: "build", budget: { maxTurns: 6 } },
    });
    await childStarted;
    await until(() => first.subagents.list().length === 1, "subagent registered");
    const child = first.subagents.list()[0]!;
    expect(child.authority).toMatchObject({ board: { id: board.ref.id }, node: "top-kid", generation: 1, fromBoard: true });
    expect(first.boards.get(board.ref).nodes.find((one) => one.id === "top-kid")?.parent).toBeUndefined();

    // Simulate abrupt crash: open `second` directly on the same SQLite store while child's run is still in-flight without a terminal event!
    const second = await open();
    try {
      const recoveredStep = second.boards.get(board.ref).nodes.find((one) => one.id === "top-kid")!;
      // RT-NEW-03 part 1: top-level child step (parent === undefined) was handed back to attempt.origin.session (parent)!
      expect(recoveredStep.parent).toBeUndefined();
      expect(recoveredStep.state).toBe("blocked");
      expect(recoveredStep.assignee).toEqual(session.ref);
      expect(recoveredStep.generation).toBe(2);
      expect(recoveredStep.reports.at(-1)).toMatchObject({ handover: { from: child.session, to: session.ref } });

      // RT-NEW-03 part 2: subagent authority generation was synced to 2 immediately!
      const recoveredChild = second.subagents.get(child.ref)!;
      expect(recoveredChild.authority).toMatchObject({ board: { id: board.ref.id }, node: "top-kid", generation: 2, fromBoard: true });

      // Continuing the child after crash recovery MUST NOT fail with TASKBOARD_STALE_GENERATION!
      const cred2 = await second.credentials.write({ label: "k2", secret: { plaintext: freshSecret() } });
      const cont = await second.subagents.continue({
        child: child.ref,
        expected: { parent: { session: child.parentSession, run: child.parentRun }, expectedRun: child.run },
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred2.ref, messages: [{ role: "user", text: "T3B-AFTER-RECOVERY" }] },
        agent: { idempotencyKey: "cont-after-crash", mode: "build" },
      });
      const contEnd = await waitTerminal(cont.run);
      expect(contEnd.type, JSON.stringify(contEnd)).toBe("completed");
      await until(() => second.subagents.get(child.ref)?.state === "completed", "continued child completed");
    } finally {
      holdRelease();
      await second.shutdown();
      await parent.run.cancel().catch(() => undefined);
      await first.shutdown().catch(() => undefined);
    }

    const third = await open();
    try {
      expect(third.boards.get(board.ref).nodes.find((one) => one.id === "top-kid")).toBeDefined();
      expect(third.ledgerFailures).toEqual([]);
      expect(unknownWritesCheck({ openEffects: () => [], effectRecoveryIssue: undefined }, () => [])({ session: "s", run: "r" })).toBe(false);
    } finally {
      await third.shutdown();
    }
  }, 30_000);

  it("Item 5 (V-P1-01, TS-30) + Item 6(c): subagent preserves network.loopback, read-only continuation build -> read-only succeeds, and partial network { web: false } preserves model & loopback", async () => {
    const home = tempDir("prologue-w1-ts30-");
    const storeRoot = join(home, "store");
    let parentDispatched = false;
    const server = await startModelServer((_body, user) => {
      if (user.includes("LOOPBACK-CHILD-INITIAL")) return openaiSay("initial loopback ok");
      if (user.includes("LOOPBACK-CHILD-READONLY-CONT")) return openaiSay("read-only partial network cont ok");
      if (!parentDispatched) {
        parentDispatched = true;
        return openaiToolCall("p1", "dispatch-subagent", { instruction: "LOOPBACK-CHILD-INITIAL", idempotencyKey: "net-kid", tools: ["read"] });
      }
      return openaiSay("parent done");
    });

    const open = () => createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: storeRoot }),
      preset: "local-agent",
      network: { model: true, web: true, loopback: true },
      posture: { sandbox: "workspace-write", network: true },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });

    const first = await open();
    let childRef!: ExactRef<"subagent">;
    try {
      const session = await first.sessions.create();
      const board = await boardOf(first.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", ...NODE, assignee: session.ref }] });
      const cred = await first.credentials.write({ label: "k", secret: { plaintext: freshSecret() } });
      const started = await first.startAgentRun({
        session,
        collaboration: { board: board.ref.id, node: "root" },
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "dispatch on loopback" }] },
        agent: { idempotencyKey: "loopback-parent", mode: "build", network: { model: true, web: true, loopback: true } },
      });
      const end = await waitTerminal(started.run);
      expect(end.type, JSON.stringify(end)).toBe("completed");
      await until(() => first.subagents.list().length === 1 && first.subagents.list()[0]!.state === "completed", "loopback child completed");

      const child = first.subagents.list()[0]!;
      childRef = child.ref;
      // Item 6(c): loopback was preserved on dispatch & recorded on envelope!
      expect(child.envelope?.network).toEqual({ model: true, web: true, loopback: true });
    } finally {
      await first.shutdown();
    }

    // Reopen SQLite and verify TS-30 read-only continuation + partial network preservation!
    const second = await open();
    try {
      const cred2 = await second.credentials.write({ label: "k2", secret: { plaintext: freshSecret() } });
      const child = second.subagents.get(childRef)!;
      expect(child.envelope?.network).toEqual({ model: true, web: true, loopback: true });

      // V-P1-01 + 6(c): narrow mode build -> read-only AND pass partial network: { web: false }!
      // model and loopback MUST stay true (it hits the real 127.0.0.1 loopback server!), and mode: "read-only" MUST NOT throw SUBAGENT_ESCALATION!
      const cont = await second.subagents.continue({
        child: childRef,
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred2.ref, messages: [{ role: "user", text: "LOOPBACK-CHILD-READONLY-CONT" }] },
        agent: { idempotencyKey: "ts30-ro-cont", mode: "read-only", network: { web: false } },
      });
      const contEnd = await waitTerminal(cont.run);
      expect(contEnd.type, JSON.stringify(contEnd)).toBe("completed");
      await until(() => second.subagents.get(childRef)?.state === "completed", "read-only continuation settled");

      // Also verify cacheSafeFork (read-only) refuses widening to "build" AND refuses widening web!
      const sNoLoop = await second.sessions.create();
      const b2 = await boardOf(second.boards, { keepFinished: 5, nodes: [{ id: "r2", title: "r2", ...NODE, assignee: sNoLoop.ref }] });
      let dispatched2 = false;
      const server2 = await startModelServer((_body, user) => {
        if (user.includes("RO-CHILD")) return openaiSay("ro ok");
        if (!dispatched2) {
          dispatched2 = true;
          return openaiToolCall("p2", "dispatch-subagent", { instruction: "RO-CHILD", idempotencyKey: "ro-kid", cacheSafeFork: true });
        }
        return openaiSay("done");
      });
      const roParent = await second.startAgentRun({
        session: sNoLoop,
        collaboration: { board: b2.ref.id, node: "r2" },
        start: { protocol: "openai-compatible", endpoint: server2.endpoint, model: "local", credentialRef: cred2.ref, messages: [{ role: "user", text: "fork ro" }] },
        agent: { idempotencyKey: "ro-parent", mode: "build", network: { model: true, web: false, loopback: true } },
      });
      const roEnd = await waitTerminal(roParent.run);
      expect(roEnd.type, JSON.stringify(roEnd)).toBe("completed");
      const roKid = second.subagents.list().find((one) => one.key.endsWith("ro-kid"))!;
      await until(() => second.subagents.get(roKid.ref)?.state === "completed", "ro kid completed");
      await expect(second.subagents.continue({
        child: roKid.ref,
        start: { protocol: "openai-compatible", endpoint: server2.endpoint, model: "local", credentialRef: cred2.ref, messages: [{ role: "user", text: "widen" }] },
        agent: { idempotencyKey: "widen-build", mode: "build" },
      })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
      await expect(second.subagents.continue({
        child: roKid.ref,
        start: { protocol: "openai-compatible", endpoint: server2.endpoint, model: "local", credentialRef: cred2.ref, messages: [{ role: "user", text: "widen web" }] },
        agent: { idempotencyKey: "widen-web", mode: "read-only", network: { web: true } },
      })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("Item 6(a) (V-P1-14, Guardrail #8): failed beginAttempt({ add }) never cancels a pre-existing unrelated step; admitted then refused dispatch still rolls back its own created step", async () => {
    const home = tempDir("prologue-w1-v114-");
    const storeRoot = join(home, "store");
    let turn = 0;
    const server = await startModelServer(() => {
      turn += 1;
      if (turn === 1) return openaiToolCall("d1", "dispatch-subagent", { instruction: "collide with pre-existing", idempotencyKey: "pre", tools: ["read"] });
      if (turn === 2) return openaiToolCall("d2", "dispatch-subagent", { instruction: "refused by host", idempotencyKey: "host-refused", tools: ["read"] });
      return openaiSay("parent done");
    });

    let boardRef!: ExactRef<"task-board">;
    let unrelatedSession!: ExactRef<"session">;
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: storeRoot }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      collaborationHost: {
        admitDispatch: async (admission) => (admission.key === "host-refused" ? { admit: false, code: "QUOTA_DENIED" } : { admit: true }),
      },
    });
    try {
      const parentSession = await runtime.sessions.create();
      unrelatedSession = (await runtime.sessions.create()).ref;
      const board = await boardOf(runtime.boards, {
        keepFinished: 5,
        nodes: [{ id: "root", title: "root", ...NODE, assignee: parentSession.ref }],
      });
      boardRef = board.ref;

      // Race right between planStep() and beginAttempt({ add }): another actor creates "root.pre" first!
      runtime.hooks.register({
        id: "race-pre-existing",
        event: "subagent-start",
        handler: async () => {
          const cur = runtime.boards.get(boardRef);
          if (!cur.nodes.some((one) => one.id === "root.pre")) {
            await runtime.boards.add({
              ref: boardRef,
              expectedVersion: cur.version,
              nodes: [{ id: "root.pre", title: "unrelated pre-existing step", ...NODE, parent: "root", assignee: unrelatedSession }],
            });
          }
          return { kind: "allow" as const };
        },
      });

      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: freshSecret() } });

      const started = await runtime.startAgentRun({
        session: parentSession,
        collaboration: { board: boardRef.id, node: "root" },
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "test race" }] },
        agent: { idempotencyKey: "race-parent", mode: "build", budget: { maxTurns: 8 } },
      });
      const events: ModelEvent[] = [];
      await new Promise<void>((resolve) => {
        started.run.subscribe((event) => {
          events.push(event);
          if (isTerminalEventType(event.type)) resolve();
        });
      });
      expect(events.at(-1)?.type, JSON.stringify(events.at(-1))).toBe("completed");
      const results = events.filter((e): e is Extract<ModelEvent, { type: "tool-result" }> => e.type === "tool-result");
      expect(results[0]?.text).toContain("TASKBOARD_PROPOSAL_INVALID");
      expect(results[1]?.text).toContain("TASKBOARD_DISPATCH_REFUSED");

      const finalBoard = runtime.boards.get(boardRef);
      // Guardrail #8: pre-existing "root.pre" MUST remain ready and owned by unrelatedSession (NEVER cancelled!).
      const pre = finalBoard.nodes.find((one) => one.id === "root.pre")!;
      expect(pre).toMatchObject({ state: "ready", assignee: unrelatedSession, attempts: [] });

      // Meanwhile, "root.host-refused" WAS created by beginAttempt({ add }) before admitDispatch refused it,
      // so it MUST be rolled back to cancelled with its attempt refused!
      const refused = finalBoard.nodes.find((one) => one.id === "root.host-refused")!;
      expect(refused.state).toBe("cancelled");
      expect(refused.attempts[0]?.state).toBe("refused");
    } finally {
      await runtime.shutdown();
    }
  }, 25_000);

  it.each(["normal", "report", "dispatch", "descendant"] as const)("T3b: child steps preserve initial authority (%s)", async mode => {
    const home = tempDir("prologue-w1-t3b-open-");
    const storeRoot = join(home, "store");
    let runtime!: Runtime;
    let boardId = "";
    let parentTurn = 0;
    let childTurn = 0;

    let returnedGeneration: number | undefined;
    const admissions: string[] = [];
    let grandRequests = 0;
    const handover = async () => {
      const ref = mintRef("task-board", boardId);
      const from = runtime.subagents.list()[0]!.session;
      const other = await runtime.sessions.create();
      const away = await runtime.boards.handOver({ ref, expectedVersion: runtime.boards.get(ref).version, nodeId: "k1",
        from, to: other.ref, note: "handoff", atMs: 10 });
      const back = await runtime.boards.handOver({ ref, expectedVersion: away.version, nodeId: "k1",
        from: other.ref, to: from, note: "return", atMs: 11 });
      returnedGeneration = back.nodes.find(node => node.id === "k1")!.generation;
    };
    const server = await startModelServer(async (_body, user) => {
      const version = () => runtime.boards.get(mintRef("task-board", boardId)).version;
      if (user.includes("GRAND-REVOKED")) { grandRequests++; return openaiSay("unexpected"); }
      if (user.includes("SUB-SPLIT-WORK")) {
        childTurn += 1;
        if (childTurn === 1) {
          return openaiToolCall("c1", "board-plan", {
            version: version(),
            nodes: [
              { id: "k1.a", title: "part a", parent: "k1", ...NODE },
              { id: "k1.b", title: "part b", parent: "k1", dependsOn: ["k1.a"], onFailure: "block-for-human" },
            ],
          });
        }
        // Outside step still refused!
        if (childTurn === 2) return openaiToolCall("c2", "board-open", { node: "outside" });
        // Take up k1.a while k1 is still running (previously deadlocked!)
        if (childTurn === 3) return openaiToolCall("c3", "board-open", { node: "k1.a" });
        if (mode === "dispatch" && childTurn === 4) {
          return openaiToolCall("old-dispatch", "dispatch-subagent", { instruction: "GRAND-REVOKED", idempotencyKey: "grand" });
        }
        if (mode === "report" && childTurn === 4) {
          await handover();
          return openaiToolCall("old-run", "board-report", { board: boardId, version: version(), node: "k1.a",
            note: "late child write", state: "succeeded" });
        }
        // Cannot jump to sibling k1.b while k1.a is still running
        if (childTurn === 4) return openaiToolCall("c4", "board-open", { node: "k1.b" });
        // Finish k1.a
        if (childTurn === 5) return openaiToolCall("c5", "board-report", { board: boardId, version: version(), node: "k1.a", note: "a done", state: "succeeded" });
        if (mode === "descendant") return openaiSay("finished part a");
        // Now take up k1.b (unblocked by k1.a!)
        if (childTurn === 6) return openaiToolCall("c6", "board-open", { node: "k1.b" });
        // Finish k1.b
        if (childTurn === 7) return openaiToolCall("c7", "board-report", { board: boardId, version: version(), node: "k1.b", note: "b done", state: "succeeded" });
        // Re-take own step k1 and report k1 succeeded!
        if (childTurn === 8) return openaiToolCall("c8", "board-open", { node: "k1" });
        if (childTurn === 9) return openaiToolCall("c9", "board-report", { board: boardId, version: version(), node: "k1", note: "k1 all done", state: "succeeded" });
        return openaiSay("child finished k1.a, k1.b, and k1");
      }
      parentTurn += 1;
      if (parentTurn === 1) return openaiToolCall("p1", "dispatch-subagent", { instruction: "SUB-SPLIT-WORK", idempotencyKey: "k1" });
      return openaiSay("parent done");
    });

    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: storeRoot }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      collaborationHost: {
        async admitDispatch(request) { admissions.push(request.key); return { admit: true }; },
      },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, {
        keepFinished: 10,
        nodes: [{ id: "outside", title: "outside step", ...NODE }],
      });
      boardId = board.ref.id;
      if (mode === "dispatch") {
        let starts = 0;
        runtime.hooks.register({ id: "handover-on-grandchild", event: "subagent-start", handler: async () => {
          if (++starts === 2) await handover();
          return { kind: "allow" };
        } });
      }
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: freshSecret() } });

      const parent = await runtime.startAgentRun({
        session,
        collaboration: { board: boardId },
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "run t3b child" }] },
        agent: { idempotencyKey: "t3b-open-parent", mode: "build", budget: { maxTurns: 10 } },
      });
      const end = await waitTerminal(parent.run);
      expect(end.type, JSON.stringify(end)).toBe("completed");

      const child = runtime.subagents.list()[0]!;
      if (mode === "descendant") {
        // The dispatcher observes the step where this run stopped, even though its authority began on k1.
        const part = runtime.boards.get(board.ref).nodes.find(node => node.id === "k1.a")!;
        expect(part.state).toBe("succeeded");
        const observe = async (viewer: typeof session) => (await runtime.waits.arm({
          session: viewer.ref, reason: "observe part a", arrangement: {
            scope: { kind: "session", session: viewer.ref }, mode: "all", until: "settled",
            on: [{ kind: "node", board: boardId, node: part.id }],
          },
        })).wait.observations[0]!;
        const other = await observe(await runtime.sessions.create());
        expect(other.status).toBe("satisfied");
        expect(other.source).toBeUndefined();
        expect(await observe(session)).toMatchObject({ status: "satisfied", source: { version: part.attempts.at(-1)!.id } });
        return;
      }
      const childSession = (await runtime.sessions.open(child.session))!;
      const childResults = (await childSession.replay(child.run))
        .filter((event): event is Extract<ModelEvent, { type: "tool-result" }> => event.type === "tool-result");
      if (mode !== "normal") {
        await vi.waitFor(() => expect(returnedGeneration).toBeDefined());
        const current = runtime.boards.get(board.ref);
        const root = current.nodes.find(node => node.id === "k1")!;
        const part = current.nodes.find(node => node.id === "k1.a")!;
        expect(admissions).toEqual(["k1"]);
        expect(grandRequests).toBe(0);
        expect(current.nodes.map(node => node.id)).not.toContain("k1.a.grand");
        expect(runtime.subagents.list()).toHaveLength(1);
        expect(root.generation).toBe(returnedGeneration);
        expect(root.assignee?.id).toBe(child.session.id);
        expect(part.reports.some(report => report.note === "late child write")).toBe(false);
        expect(part.state).not.toBe("succeeded");
        expect(childTurn).toBe(4);
        const acknowledged = await runtime.boards.report({ ref: current.ref, expectedVersion: current.version, nodeId: root.id,
          scope: { node: root.id, generation: root.generation }, session: child.session, by: undefined, note: "current holder", atMs: 12 });
        expect(acknowledged.nodes.find(node => node.id === root.id)?.reports.at(-1)?.note).toBe("current holder");
        expect((await childSession.replay(child.run)).some(event => event.type === "cancelled")).toBe(true);
        return;
      }
      expect(childResults).toHaveLength(9);
      // c2 ("outside") refused with TASKBOARD_NOT_ASSIGNED; c4 ("k1.b" while holding running "k1.a") refused with TASKBOARD_CONFLICT!
      expect(childResults[1]?.text).toContain("TASKBOARD_NOT_ASSIGNED");
      expect(childResults[2]?.outcome).toBe("returned");
      expect(childResults[3]?.text).toContain("TASKBOARD_CONFLICT");
      for (const idx of [4, 5, 6, 7, 8]) {
        expect(childResults[idx]?.outcome, `child tool call #${String(idx + 1)}: ${childResults[idx]?.text ?? ""}`).toBe("returned");
      }

      const finalBoard = runtime.boards.get(board.ref);
      const byId = new Map(finalBoard.nodes.map((one) => [one.id, one]));
      expect(byId.get("k1")?.state).toBe("succeeded");
      expect(byId.get("k1.a")?.state).toBe("succeeded");
      expect(byId.get("k1.b")?.state).toBe("succeeded");
      expect(byId.get("outside")?.state).toBe("ready");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("Item 6(d): reconcile-required does not mask an actively running entry.live subagent from send, steer, continueSubagent, or board-open", async () => {
    const home = tempDir("prologue-w1-live-mask-");
    const storeRoot = join(home, "store");
    let holdChildTurn2!: () => void;
    const childTurn2Gate = new Promise<void>((resolve) => { holdChildTurn2 = resolve; });
    let childEnteredTurn2!: () => void;
    const childAtTurn2 = new Promise<void>((resolve) => { childEnteredTurn2 = resolve; });
    let holdParentTurn2!: () => void;
    const parentTurn2Gate = new Promise<void>((resolve) => { holdParentTurn2 = resolve; });

    let parentTurn = 0;
    let childTurn = 0;
    let grandTurn = 0;
    let liveKidId = "";
    const server = await startModelServer(async (_body, user) => {
      if (user.includes("GRAND-UNKNOWN")) {
        grandTurn += 1;
        if (grandTurn === 1) return openaiToolCall("g1", "run-command", { executable: "node", argv: ["boom.mjs"] });
        return openaiSay("grand ended");
      }
      if (user.includes("LIVE-CHILD-WITH-UNKNOWN")) {
        childTurn += 1;
        if (childTurn === 1) return openaiToolCall("c1", "dispatch-subagent", { instruction: "GRAND-UNKNOWN", idempotencyKey: "grand", tools: ["run-command"] });
        if (childTurn === 2) {
          childEnteredTurn2();
          await childTurn2Gate;
          return openaiSay("live child finished");
        }
        return openaiSay("live child done");
      }
      parentTurn += 1;
      if (parentTurn === 1) {
        return openaiToolCall("p1", "dispatch-subagent", {
          instruction: "LIVE-CHILD-WITH-UNKNOWN", idempotencyKey: "live-kid", background: true, tools: ["dispatch-subagent", "run-command"],
        });
      }
      if (parentTurn === 2) {
        await parentTurn2Gate;
        // First steer the live child (MUST succeed while live even though grandchild has unknown write!)
        return openaiToolCall("p2", "steer-subagent", { ref: liveKidId, text: "keep watching", when: "next" });
      }
      if (parentTurn === 3) {
        // Then try board-open while live-kid is STILL running (MUST refuse with TASKBOARD_CONFLICT!)
        return openaiToolCall("p3", "board-open", { node: "other" });
      }
      return openaiSay("parent done");
    });

    const baseHost = createNodeHost({ storageRoot: storeRoot });
    const host = wrapNodeHost(baseHost, {}, {
      runCommand: async () => {
        throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "command outcome unknown");
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", match: { what: "command" } },
      ],
    });
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, {
        keepFinished: 5,
        nodes: [
          { id: "root", title: "root", ...NODE, assignee: session.ref },
          { id: "other", title: "other", ...NODE, assignee: session.ref },
        ],
      });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: freshSecret() } });
      const grant = await runtime.workspace.authorize({ path: home });

      const parent = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        collaboration: { board: board.ref.id, node: "root" },
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "parent start" }] },
        agent: { idempotencyKey: "live-mask-parent", mode: "build", budget: { maxTurns: 10 } },
      });
      const parentEvents: ModelEvent[] = [];
      const parentDone = new Promise<void>((resolve) => {
        parent.run.subscribe((ev) => {
          parentEvents.push(ev);
          if (isTerminalEventType(ev.type)) resolve();
        });
      });

      await childAtTurn2;
      await until(() => runtime.effects.openEffects().length === 1, "grandchild unknown write recorded");
      const liveKid = runtime.subagents.list().find((one) => one.key.endsWith("live-kid"))!;
      liveKidId = liveKid.ref.id;
      const grand = runtime.subagents.list().find((one) => one.key.endsWith("grand"))!;

      // Grandchild has settled -> projects as reconcile-required.
      await until(() => runtime.subagents.get(grand.ref)?.state === "reconcile-required", "grand projected reconcile-required");
      // Live child is STILL actively running (entry.live === true) -> MUST stay "running", NOT masked!
      expect(runtime.subagents.get(liveKid.ref)?.state).toBe("running");

      // 1. send() MUST succeed while live!
      const sent = await runtime.subagents.send({
        child: liveKid.ref,
        parent: { session: liveKid.parentSession, run: liveKid.parentRun },
        expectedRun: liveKid.run,
        text: "hello live child",
        key: "live-send-1",
      });
      expect(sent.inputId).toEqual(expect.any(String));

      // 2. continueSubagent MUST refuse with SUBAGENT_STILL_RUNNING!
      await expect(runtime.subagents.continue({
        child: liveKid.ref,
        start: { protocol: "openai-compatible", endpoint: server.endpoint, model: "local", credentialRef: cred.ref, messages: [{ role: "user", text: "double run" }] },
        agent: { idempotencyKey: "double-run", mode: "build" },
      })).rejects.toMatchObject({ code: "SUBAGENT_STILL_RUNNING" });

      // 3. Parent steer-subagent succeeds AND board-open refuses while live-kid is running!
      holdParentTurn2();
      await parentDone;
      const steerResult = parentEvents.find((ev): ev is Extract<ModelEvent, { type: "tool-result" }> => ev.type === "tool-result" && ev.callId === "p2");
      expect(steerResult?.outcome, steerResult?.text).toBe("returned");
      const openResult = parentEvents.find((ev): ev is Extract<ModelEvent, { type: "tool-result" }> => ev.type === "tool-result" && ev.callId === "p3");
      expect(openResult?.text).toContain("TASKBOARD_CONFLICT");
      expect(openResult?.text).toContain("still running");

      // 4. armBackgroundWake armed a wait on live-kid when parent completed (because live-kid is still "running"!),
      //    and continuing that wait early with onEarlyContinue: "cancel" (cancelStep) cancels the live child!
      await until(() => runtime.waits.list({ board: board.ref.id, node: "root", states: ["waiting"] }).length === 1, "armBackgroundWake armed wait on live-kid");
      // Also arm a dedicated cancel-on-early-continue wait on "other" watching live-kid's step so cancelStep runs.
      await runtime.boards.transition({ ref: board.ref, nodeId: "other", to: "running" });
      const { wait: cancelWait } = await runtime.waits.arm({
        session: session.ref,
        reason: "watch live-kid for cancelStep",
        by: "app",
        arrangement: {
          scope: { kind: "board-step" as const, board: board.ref.id, node: "other", generation: 1 },
          on: [{ kind: "node", board: board.ref.id, node: liveKid.authority!.node }],
          mode: "all", until: "settled", onFailure: "continue", onEarlyContinue: "cancel",
          deadlineMs: Date.now() + 60_000, autoContinue: false,
        },
      });
      await runtime.waits.continueEarly(cancelWait.ref.id, "stop live-kid early");
      holdChildTurn2();
      // 5. Once live-kid is cancelled/settled (entry.live === false), it immediately projects to reconcile-required!
      await until(() => runtime.subagents.get(liveKid.ref)?.state === "reconcile-required", "settled child projects reconcile-required");
      expect(runtime.boards.get(board.ref).nodes.find((one) => one.id === liveKid.authority!.node)?.state).toBe("cancelled");
    } finally {
      holdParentTurn2();
      holdChildTurn2();
      await runtime.shutdown();
    }
  }, 30_000);

  it("Item 6(e) + Item 7 (V-P1-07): boards.remove refuses while watched by cross-board wait, succeeds once wait settles, and reportsOf survives removed board", async () => {
    const home = tempDir("prologue-w1-xboard-");
    const storeRoot = join(home, "store");
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: storeRoot }),
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const session = await runtime.sessions.create();
      const b1 = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "waiter", title: "waiter", ...NODE, assignee: session.ref }] });
      const b2 = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "target", title: "target", ...NODE }] });
      await runtime.boards.transition({ ref: b1.ref, nodeId: "waiter", to: "running" });
      await runtime.boards.transition({ ref: b2.ref, nodeId: "target", to: "running" });

      // Arm a cross-board wait on B1 watching B2/target (also tests armBoundedTimeout schedule path!).
      const arrangement: WaitArrangement = {
        scope: { kind: "board-step" as const, board: b1.ref.id, node: "waiter", generation: 1 },
        on: [{ kind: "node", board: b2.ref.id, node: "target" }],
        mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep",
        deadlineMs: Date.now() + 60_000, autoContinue: false,
      };
      const { wait } = await runtime.waits.arm({ session: session.ref, reason: "watch b2/target", by: "app", arrangement });
      await runtime.boards.transition({ ref: b1.ref, nodeId: "waiter", to: "waiting" });

      // While cross-board wait is waiting, removing B2 MUST be refused with TASKBOARD_CONFLICT!
      await expect(runtime.boards.remove(b2.ref)).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
      expect(runtime.boards.get(b2.ref).nodes.map((one) => one.id)).toEqual(["target"]);

      // Finish B2/target -> wait settles -> continuation becomes eligible!
      await runtime.boards.transition({ ref: b2.ref, nodeId: "target", to: "succeeded" });
      await until(() => runtime.waits.get(wait.ref.id)?.state === "satisfied", "cross-board wait satisfied");

      // Now B2 is no longer watched -> removing B2 MUST succeed!
      await runtime.boards.remove(b2.ref);
      expect(() => runtime.boards.get(b2.ref)).toThrow();

      // Trigger continuation delivery after B2 was removed: reportsOf MUST guard TASKBOARD_NOT_FOUND cleanly!
      await waitOwner(runtime).check(Date.now());
      expect(runtime.ledgerFailures.some((entry) => entry.code === "TASKBOARD_NOT_FOUND")).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  }, 25_000);
});
