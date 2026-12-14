type BoardArrangement = Extract<WaitArrangement, { scope: { kind: "board-step" } }>;
import { sessionCommands } from "../src/session/core/index.js";
import { openForInspection as createRuntime, waitOwner } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { type CheckerResult, type ConditionCheckers, type Runtime, type WaitArrangement } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createNodeHost } from "../src/node.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * The App's wait that ends its step (docs/slices/app-wait-ends-step.md): a step nobody runs, a job the App watches through
 * its own read-only checker, ends the way the wait did. No continuation is written, so nothing goes on from it and nothing
 * stays eligible; no run takes the step on while the wait holds it. Real Node Host and disk.
 */
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

async function until(check: () => boolean, why: string) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(why);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function fixture() {
  const home = mkdtempSync(join(tmpdir(), "prologue-app-wait-ends-"));
  const state = { result: { status: "pending" } as CheckerResult, checks: 0 };
  const conditionCheckers: ConditionCheckers = {
    describe: (id) => id === "job" ? { readOnly: true, checkParams: () => undefined } : undefined,
    check: async () => { state.checks++; return state.result; },
  };
  let failBoard = false;
  const open = () => createRuntime({ storageGuard: { beforeWrite({ entries }) {
    if (failBoard && entries.some(e => e.kind === "taskboards")) { failBoard = false; throw Error("board write interrupted"); }
  } }, app: { appId: "prologue.app-wait-ends", appVersion: "1.0.0" }, host: createNodeHost({ storageRoot: join(home, "store") }),
    preset: "local-agent", network: { model: true, loopback: true }, conditionCheckers,
    config: { waits: { external: { minFirstMs: 20, maxIntervalMs: 60 } } } });
  let runtime: Runtime = await open();
  const session = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
    { id: "root", title: "the work", ...NODE, assignee: session.ref },
    ...["job-1", "job-2", "job-3"].map(id => ({ id, title: id, ...NODE, parent: "root" })),
    { id: "done", title: "already done", ...NODE, parent: "root" },
  ] });
  for (const id of ["job-1", "job-2", "job-3"]) await runtime.boards.transition({ ref: board.ref, nodeId: id, to: "running" });
  for (const to of ["running", "succeeded"] as const) await runtime.boards.transition({ ref: board.ref, nodeId: "done", to });
  const step = (id = "job-1") => runtime.boards.get(board.ref).nodes.find(node => node.id === id)!;
  const arrangement = (id = "job-1", over: Partial<BoardArrangement> = {}): BoardArrangement => ({
    scope: { kind: "board-step" as const, board: board.ref.id, node: id, generation: step(id).generation },
    on: [{ kind: "external", check: { checker: { id: "job" }, params: { id }, source: { kind: "job", id } } }],
    mode: "all", until: "success", onFailure: "continue", onEarlyContinue: "keep",
    // On, to show that nothing goes on from a wait that ends its step even when it may.
    autoContinue: true, afterwards: "end-step", ...over,
  });
  const arm = (id = "job-1", over: Partial<BoardArrangement> = {}, by: "app" | "agent" = "app") =>
    by === "agent" ? waitOwner(runtime).arm({ session: session.ref, reason: `${id} 结束`, by, arrangement: arrangement(id, over) }, Date.now()) :
    runtime.waits.arm({ session: session.ref, reason: `${id} 结束`, by, arrangement: arrangement(id, over) });
  return { get runtime() { return runtime; }, session, board, state, step, arm, arrangement,
    failNextBoardCommit() { failBoard = true; },
    async reopen() { await runtime.shutdown(); runtime = await open(); },
    async close() { await runtime.shutdown(); rmSync(home, { recursive: true, force: true }); },
  };
}

it("不替应用限制条件数、截止或理由长度，真实 Node 重启保留逐字理由和每个条件", async () => {
  const f = await fixture();
  try {
    const on = Array.from({ length: 13 }, (_, i) => ({
      kind: "external" as const, check: { checker: { id: "job" }, params: { id: String(i) } },
    }));
    const deadlineMs = (await f.runtime.readClock()).wallTimeMs + 45 * 86400_000;
    const reason = "  说明\n" + "全文不截断".repeat(900) + "\n  ";
    const { wait } = await f.runtime.waits.arm({ session: f.session.ref, reason, arrangement: f.arrangement("job-1", { on, deadlineMs }) });
    expect(wait).toMatchObject({ state: "waiting", reason, deadlineMs, on });
    await f.reopen();
    expect(f.runtime.waits.get(wait.ref.id)).toMatchObject({ state: "waiting", reason, deadlineMs, on });
    f.state.result = { status: "satisfied" };
    await until(() => f.step().state === "succeeded", "the step did not finish");
    expect(f.runtime.waits.get(wait.ref.id)?.observations.map(item => item.status)).toEqual(on.map(() => "satisfied"));
  } finally { await f.close(); }
}, 15000);

it("AWE-01: a wait without a deadline survives a Node Host restart and ends its step when the job is done", async () => {
  const f = await fixture();
  try {
    const { wait } = await f.arm();
    expect(wait).not.toHaveProperty("deadlineMs");
    expect([f.step().state, f.step().wait, f.step().continuation]).toEqual(["running", { ref: wait.ref, ends: true }, undefined]);
    await until(() => f.state.checks > 0, "no first look");

    await f.reopen();
    // Check well beyond the usual seven-day limit while the job is still pending.
    await waitOwner(f.runtime).check(wait.createdAtMs + 30 * 24 * 60 * 60 * 1000);
    expect(f.runtime.waits.get(wait.ref.id)).toMatchObject({ state: "waiting", afterwards: "end-step", checks: { generation: 2 } });
    expect(f.runtime.waits.get(wait.ref.id)).not.toHaveProperty("deadlineMs");
    expect(f.step().wait?.ref).toEqual(wait.ref);
    f.state.result = { status: "satisfied" };
    await until(() => f.step().state === "succeeded", "the step did not end with its wait");
    const settled = f.runtime.waits.get(wait.ref.id)!;
    expect(settled.state).toBe("satisfied");
    expect([f.step().wait, f.step().continuation, f.step().attempts, f.step().endedAtMs]).toEqual([undefined, undefined, [], settled.settledAtMs]);
    // The work's own step is untouched: nothing went on in its session.
    expect([f.step("root").state, f.step("root").continuation, f.step("root").attempts]).toEqual(["ready", undefined, []]);
    expect(f.runtime.ledgerFailures).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it.each([
  { name: "a failed job fails its step", result: { status: "failed" }, onFailure: "continue", step: "failed", wait: "failed" },
  { name: "with onFailure block the person gets it", result: { status: "failed" }, onFailure: "block", step: "blocked", wait: "failed" },
  { name: "past its deadline the step fails", result: { status: "pending" }, onFailure: "continue", step: "failed", wait: "expired", deadlineInMs: 300 },
  { name: "a refused look needs a person", result: { status: "unknown", refused: { code: "JOB_ACCESS_REVOKED" } }, onFailure: "continue", step: "needs-reconciliation", wait: "needs-reconciliation" },
] as const)("AWE-02: $name", async ({ result, onFailure, step, wait: state, ...rest }) => {
  const f = await fixture();
  try {
    f.state.result = result;
    const { wait } = await f.arm("job-1", { onFailure, ...("deadlineInMs" in rest ? { deadlineMs: Date.now() + rest.deadlineInMs } : {}) });
    await until(() => f.runtime.waits.get(wait.ref.id)?.state !== "waiting", "the wait did not end");
    expect([f.runtime.waits.get(wait.ref.id)?.state, f.step().state, f.step().wait, f.step().continuation]).toEqual([state, step, undefined, undefined]);
  } finally { await f.close(); }
}, 20_000);

it("AWE-03: cancelling leaves the step as it was and free to wait again; going on early is refused", async () => {
  const f = await fixture();
  try {
    const first = await f.arm();
    await expect(f.runtime.waits.continueEarly(first.wait.ref.id)).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    await f.runtime.waits.cancel(first.wait.ref.id, "换一个作业");
    expect([f.runtime.waits.get(first.wait.ref.id)?.state, f.step().state, f.step().wait, f.step().continuation]).toEqual(["cancelled", "running", undefined, undefined]);
    const second = await f.arm();
    f.state.result = { status: "satisfied" };
    await until(() => f.step().state === "succeeded", "the second wait did not end the step");
    expect(f.runtime.waits.get(second.wait.ref.id)?.state).toBe("satisfied");
  } finally { await f.close(); }
}, 20_000);

it.each(["cancel", "shutdown"] as const)("a Run stopped by %s ends its own wait and leaves the App's independent wait armed", async (how) => {
  const f = await fixture();
  try {
    const credential = await f.runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const run = await sessionCommands(f.session).startRun({
      protocol: "openai-compatible", endpoint: "http://127.0.0.1:1/chat", model: "fixture", credentialRef: credential.ref,
      messages: [{ role: "user", text: "wait" }],
    }, ({ onCancelRequest }) => new Promise<void>(resolve => onCancelRequest(resolve)));
    const independent = await f.arm("job-2");
    const { wait } = await f.runtime.waits.arm({
      session: f.session.ref, run: run.ref, by: "app", reason: "follow up on this Run's job", arrangement: f.arrangement(),
    });
    if (how === "cancel") {
      await run.cancel();
      await until(() => f.runtime.waits.get(wait.ref.id)?.state === "cancelled" && !f.step().wait, "the stopped Run kept its wait");
    }
    await f.reopen();
    expect(f.runtime.waits.get(wait.ref.id)?.state).toBe("cancelled");
    expect(f.step().wait).toBeUndefined();
    expect(f.runtime.waits.get(independent.wait.ref.id)?.state).toBe("waiting");
  } finally { await f.close(); }
}, 20_000);

it("AWE-04: only the App ends a step with a wait, only on a step nobody runs, and no run takes such a step on", async () => {
  const f = await fixture();
  try {
    // A run's wait is for going on from.
    await expect(f.arm("job-1", {}, "agent")).rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
    // A step a run works on.
    const board = f.board.ref;
    await runBoardOf(f.runtime).beginAttempt({ ref: board, expectedVersion: f.runtime.boards.get(board).version, nodeId: "job-2",
      attempt: { session: f.session.ref, requestKey: "busy" }, atMs: Date.now() });
    await expect(f.arm("job-2")).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect([f.runtime.waits.list(), f.step("job-2").wait]).toEqual([[], undefined]);

    const { wait } = await f.arm("job-1");
    await expect(runBoardOf(f.runtime).beginAttempt({ ref: board, expectedVersion: f.runtime.boards.get(board).version, nodeId: "job-1",
      attempt: { session: f.session.ref, requestKey: "takes-it-on" }, atMs: Date.now() })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    // Through the start path too: the step is handed to the session, and the board still refuses the attempt.
    await f.runtime.boards.handOver({ ref: board, nodeId: "job-3", from: undefined, to: f.session.ref, note: "交给这项工作", atMs: Date.now() });
    await f.arm("job-3");
    const credentialRef = (await f.runtime.credentials.write({ label: "unused", secret: { plaintext: new TextEncoder().encode("x") } })).ref;
    await expect(f.runtime.startAgentRun({ session: f.session, collaboration: { board: board.id, node: "job-3" },
      start: { protocol: "openai-compatible", endpoint: "http://127.0.0.1:1/chat", credentialRef, model: "m", messages: [{ role: "user", text: "做这一步" }] },
      agent: { idempotencyKey: "job-3-run", toolNames: [] } })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect([f.step("job-1").attempts, f.step("job-3").attempts, f.runtime.waits.get(wait.ref.id)?.state]).toEqual([[], [], "waiting"]);
  } finally { await f.close(); }
}, 20_000);

it("AWE-05: already decided when it is armed, the step ends at once", async () => {
  const f = await fixture();
  try {
    const result = await f.arm("job-1", { on: [{ kind: "node", board: f.board.ref.id, node: "done" }] });
    expect([result.already, result.wait.state, f.step().state, f.step().wait, f.step().continuation]).toEqual([true, "satisfied", "succeeded", undefined, undefined]);
  } finally { await f.close(); }
});

it("AWE-06: a step ended or handed on another way drops the wait; the registry cancels it and a late result changes nothing", async () => {
  const f = await fixture();
  try {
    const ended = await f.arm("job-1");
    const handed = await f.arm("job-2");
    await f.runtime.boards.transition({ ref: f.board.ref, nodeId: "job-1", to: "failed" });
    // A handover moves the step's generation on: the wait registered at the old one no longer holds it.
    await f.runtime.boards.handOver({ ref: f.board.ref, nodeId: "job-2", from: undefined, to: f.session.ref, note: "换人看", atMs: Date.now() });
    expect([f.step("job-1").state, f.step("job-1").wait, f.step("job-2").generation, f.step("job-2").wait]).toEqual(["failed", undefined, 2, undefined]);
    await until(() => [ended, handed].every(one => f.runtime.waits.get(one.wait.ref.id)?.state === "cancelled"), "the dropped waits were not cancelled");
    const version = f.runtime.boards.get(f.board.ref).version;
    f.state.result = { status: "satisfied" };
    await new Promise(resolve => setTimeout(resolve, 200));
    expect([f.step("job-1").state, f.step("job-2").state, f.runtime.boards.get(f.board.ref).version]).toEqual(["failed", "running", version]);
  } finally { await f.close(); }
}, 20_000);

it("AWE-07: on reopen, a wait that ended while the board still held it ends the step; one that is nowhere is only dropped", async () => {
  const f = await fixture();
  try {
    // The real wait commits on job-2. Interrupt its own board commit, leaving the exact binding in place.
    const stop = f.runtime.waits.subscribe(event => { if (event.type === "settled") f.failNextBoardCommit(); });
    await expect(f.arm("job-2", { on: [{ kind: "node", board: f.board.ref.id, node: "done" }] })).rejects.toThrow();
    stop();
    const wait = f.runtime.waits.list({ board: f.board.ref.id, node: "job-2" })[0]!;
    expect(wait.state).toBe("satisfied");
    expect(f.step("job-2").wait?.ref).toEqual(wait.ref);
    const scope = (node: string) => ({ node, generation: f.step(node).generation });
    // A crash between the board's write and the wait's: a step holds a wait that was never written.
    await runBoardOf(f.runtime).armWait({ ref: f.board.ref, scope: scope("job-3"), wait: mintRef("wait", "nowhere"), target: f.session.ref, auto: true, ends: true });
    await f.reopen();
    expect([f.step("job-2").state, f.step("job-2").wait, f.step("job-2").endedAtMs]).toEqual(["succeeded", undefined, wait.settledAtMs]);
    expect([f.step("job-3").state, f.step("job-3").wait, f.step("job-3").continuation]).toEqual(["running", undefined, undefined]);
    expect(f.runtime.ledgerFailures).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it.each(["satisfy", "archive", "handoff", "cancel", "restart", "purge", "archive-after-commit"])("observes without a board or a new Run (%s)", async action => {
  const home = mkdtempSync(join(tmpdir(), "prologue-session-observe-"));
  const arrived = Promise.withResolvers<AbortSignal>(), release = Promise.withResolvers<CheckerResult>();
  const saved = Promise.withResolvers<void>(), ack = Promise.withResolvers<void>();
  let delay = false;
  const events: string[] = [], scopes: unknown[] = [];
  let checks = 0;
  const open = async () => {
    const host = createNodeHost({ storageRoot: home });
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async request => {
      const result = await commit(request);
      if (delay && request.kind.endsWith("~waits")) { saved.resolve(); await ack.promise; }
      return result;
    };
    const rt = await createRuntime({
      app: { appId: "prologue.observe", appVersion: "1.0.0" }, host,
      preset: "local-agent", config: { waits: { external: { minFirstMs: 5 } } },
      conditionCheckers: {
        describe: id => id === "print@store" ? { readOnly: true, checkParams: () => undefined } : undefined,
        async check(request, signal) {
          checks++;
          scopes.push(request.scope); arrived.resolve(signal);
          return release.promise;
        },
      },
    });
    rt.waits.subscribe(e => events.push(e.type + "/" + e.wait.state));
    return rt;
  };
  let rt = await open();
  try {
    const original = await rt.sessions.create(), session = original.ref;
    const arrangement = {
      scope: { kind: "session", session }, mode: "all", until: "success",
      on: [{ kind: "external", check: { checker: { id: "print@store" }, params: {} } }],
    } as const;
    const request = { session, arrangement, reason: "printing" };
    const other = await rt.sessions.create();
    await expect(rt.waits.arm({ ...request, session: other.ref })).rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
    await expect(rt.waits.arm({ ...request, arrangement: Object.assign({}, arrangement, { autoContinue: true }) as WaitArrangement }))
      .rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
    expect(rt.waits.list()).toEqual([]);
    const { wait } = await rt.waits.arm(request);
    expect(rt.waits.list({ session: session.id, states: ["waiting"] }).map(w => w.ref)).toEqual([wait.ref]);
    expect(rt.waits.list({ board: "any" })).toEqual([]);
    await expect(rt.waits.continueEarly(wait.ref.id)).rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
    const signal = await arrived.promise;
    expect(scopes).toEqual([arrangement.scope]);
    expect(events).toEqual([]);
    if (action === "cancel") await rt.waits.cancel(wait.ref.id);
    if (action === "archive") await original.archive();
    if (action === "handoff") {
      const moved = await rt.handoffSession({ from: session, idempotencyKey: "adopt" });
      expect(rt.waits.list({ session: moved.sessionSuccessor.id })).toEqual([]);
    }
    if (action === "purge") await original.purge(await original.previewPurge());
    if (action === "restart") {
      await rt.shutdown();
      rt = await open();
      await until(() => checks === 2, "check did not restart");
    }
    if (action === "archive-after-commit") {
      delay = true;
      release.resolve({ status: "satisfied" });
      await saved.promise;
      const archiving = original.archive();
      ack.resolve();
      await archiving;
    } else if (action !== "satisfy") expect(signal.aborted).toBe(true);
    release.resolve({ status: "satisfied" });
    const expected = action === "restart" || action === "satisfy" || action === "archive-after-commit" ? "satisfied" : "cancelled";
    if (action !== "purge") await until(() => rt.waits.get(wait.ref.id)?.state === expected, "wait did not settle");
    expect(events).toEqual(action === "purge" ? [] : ["settled/" + expected]);
    await rt.shutdown();
    rt = await open();
    expect(rt.waits.get(wait.ref.id)?.state).toBe(action === "purge" ? undefined : expected);
    expect(checks).toBe(action === "restart" ? 2 : 1);
    expect(rt.boards.refs()).toEqual([]);
    const restored = await rt.sessions.open(session);
    if (restored) expect(await restored.terminalRuns()).toEqual([]);
    expect(rt.subagents.list()).toEqual([]);
  } finally {
    ack.resolve(); release.resolve({ status: "pending" });
    await rt.shutdown();
    rmSync(home, { recursive: true, force: true });
  }
}, 15000);

it.each(["armed", "observed", "other runtime"])("never revives a Session observation after archive and restore (%s)", async pause => {
  const home = mkdtempSync(join(tmpdir(), "prologue-observe-archive-"));
  const landed = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let checks = 0, writes = 0;
  const open = async (delay = false) => {
    const host = createNodeHost({ storageRoot: home });
    if (delay) {
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async request => {
        const saved = await commit(request);
        if (request.kind.endsWith("~waits") && ++writes === (pause === "observed" ? 2 : 1)) {
          landed.resolve(); await release.promise;
        }
        return saved;
      };
    }
    return createRuntime({
      app: { appId: "prologue.observe", appVersion: "1.0.0" }, host, preset: "local-agent",
      conditionCheckers: {
        describe: () => ({ readOnly: true, checkParams: () => undefined }),
        async check() { checks++; return { status: "satisfied" }; },
      },
    });
  };
  let rt = await open(pause !== "other runtime");
  try {
    const original = await rt.sessions.create(), session = original.ref;
    const second = pause === "other runtime" ? await open() : undefined;
    const arm = rt.waits.arm({ session, reason: "receipt", arrangement: {
      scope: { kind: "session", session }, mode: "all", until: "success",
      on: [{ kind: "external", check: { checker: { id: "receipt" }, params: {}, schedule: { firstMs: 60000 } } }],
    } });
    if (second) {
      try {
        await arm;
        const handle = (await second.sessions.open(session))!;
        await handle.archive(); await handle.restore();
      } finally { await second.shutdown(); }
    } else {
      await landed.promise;
      const archiving = original.archive(), restoring = original.restore();
      release.resolve();
      const [result, archived, restored] = await Promise.allSettled([arm, archiving, restoring]);
      expect(result).toMatchObject({ status: "rejected", reason: { code: "SESSION_NOT_ACTIVE" } });
      expect(archived.status).toBe("fulfilled");
      expect(restored.status).toBe("fulfilled");
    }
    await rt.shutdown();
    rt = await open();
    expect(rt.waits.list({ session: session.id }).map(wait => wait.state)).toEqual(["cancelled"]);
    expect(checks).toBe(0);
  } finally {
    release.resolve(); await rt.shutdown(); rmSync(home, { recursive: true, force: true });
  }
}, 15000);
