import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type ExactRef, type Runtime, type SubagentHandle, type TaskNode } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createNodeHost } from "../src/node.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

// The producer fixture's identity: what it wrote is only readable by the same app.
const APP = { appId: "prologue.subagent-recovery.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/subagent-recovery-child.mjs", import.meta.url));
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const open = (storageRoot: string): Promise<Runtime> =>
  createRuntime({ app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent", network: { model: true } });

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
}

describe("RECOVER-01 重启后板上没收场的尝试按会话账关账，不替节点做决定（真实 Node Host）", () => {
  it("dispatching 没绑上 Run → refused 并把孩子的步骤交还派出方；Run 其实有终态 → settled；终态节点上的尝试只收场；顶层步骤不交还；再重开一次什么都不再动", async () => {
    dir = mkdtempSync(join(tmpdir(), "attempt-recovery-"));
    const storeRoot = join(dir, "store");
    const first = await open(storeRoot);
    const parent = mintRef("session", "parent-s");
    const c1 = mintRef("session", "child-1");
    const c2 = mintRef("session", "child-2");
    const c3 = mintRef("session", "child-3");
    let board = await boardOf(first.boards, { keepFinished: 5, nodes: [
      { id: "p", title: "parent step", ...NODE, assignee: parent },
      { id: "dis", title: "dispatched, never bound", ...NODE, parent: "p", assignee: c1 },
      { id: "lost", title: "ended, settle lost", ...NODE, parent: "p", assignee: c2 },
      { id: "fin", title: "finished", ...NODE, parent: "p", assignee: c3 },
      { id: "solo", title: "top level", ...NODE, assignee: parent },
    ] });
    const ref = board.ref;
    const step = async (fn: (version: number) => Promise<unknown>) => { await fn(first.boards.get(ref).version); };
    const begin = (nodeId: string, session: typeof c1, requestKey: string, run?: ExactRef<"run">) =>
      step((version) => runBoardOf(first).beginAttempt({ ref, expectedVersion: version, nodeId, attempt: { session, requestKey, ...(run === undefined ? {} : { run }) }, atMs: 1 }));
    const move = (nodeId: string, to: "running" | "succeeded") =>
      step((version) => first.boards.transition({ ref, expectedVersion: version, nodeId, to }));
    await begin("dis", c1, "start:dis");
    await begin("lost", c2, "start:lost", mintRef("run", "r-lost"));
    await move("lost", "running");
    await begin("fin", c3, "start:fin", mintRef("run", "r-fin"));
    await move("fin", "running");
    await move("fin", "succeeded");
    await begin("solo", parent, "start:solo");
    board = first.boards.get(ref);
    await first.shutdown();

    const second = await open(storeRoot);
    try {
      const back = second.boards.get(ref);
      const byId = new Map(back.nodes.map((node) => [node.id, node]));
      // Never bound: no model request can have been made. The attempt is refused and the child's step is back with the dispatcher.
      // RR-08: the interrupted dispatch says it never started.
      expect(byId.get("dis")!.attempts[0]).toMatchObject({ state: "refused", reason: { code: "DISPATCH_INTERRUPTED", note: "never started; dispatch again under the same key" } });
      expect(byId.get("dis")).toMatchObject({ state: "ready", assignee: parent });
      expect(byId.get("dis")!.reports.at(-1)).toMatchObject({ handover: { from: c1, to: parent } });
      // Its run is not among the runs left without an end: the end was lost, not the work. Settled; the step goes back.
      expect(byId.get("lost")!.attempts[0]).toMatchObject({ state: "settled", run: { id: "r-lost" } });
      expect(byId.get("lost")!.attempts[0]?.reason).toBeUndefined();
      expect(byId.get("lost")).toMatchObject({ state: "running", assignee: parent });
      // A finished step keeps its holder and state; only the attempt is closed.
      expect(byId.get("fin")).toMatchObject({ state: "succeeded", assignee: c3 });
      expect(byId.get("fin")!.attempts[0]).toMatchObject({ state: "settled" });
      // A top-level step has no dispatcher to give it back to.
      expect(byId.get("solo")!.attempts[0]).toMatchObject({ state: "refused" });
      expect(byId.get("solo")!.assignee).toEqual(parent);
      expect(second.ledgerFailures).toEqual([]);
      const version = back.version;
      await second.shutdown();

      const third = await open(storeRoot);
      try {
        expect(third.boards.get(ref).version).toBe(version);
      } finally {
        await third.shutdown();
      }
    } finally {
      await second.shutdown().catch(() => undefined);
    }
  }, 30_000);
});

describe("RECOVER-02 真的被杀掉的进程：孩子被截断、没有结果未知的写——不进对账，步骤回 blocked 交还派出方", () => {
  it("SIGKILL 一个带着活着的孩子的父进程；重开后孩子的尝试 settled（RUN_INTERRUPTED）、步骤 blocked 并交还父会话、Run 索引还在；retry 照常生效", async () => {
    dir = mkdtempSync(join(tmpdir(), "attempt-recovery-kill-"));
    mkdirSync(join(dir, "project"));
    const child = spawn(process.execPath, [CHILD, dir, "running"], { stdio: ["ignore", "pipe", "pipe"] });
    let report: { readonly handle: SubagentHandle };
    try {
      report = await new Promise((resolve, reject) => {
        let out = "";
        let err = "";
        const timer = setTimeout(() => reject(new Error(`producer did not reach its boundary: ${err.slice(-600)}`)), 20_000);
        child.stderr?.on("data", (chunk) => { err += chunk; });
        child.stdout?.on("data", (chunk) => {
          out += chunk;
          const end = out.indexOf("\n");
          if (end >= 0) { clearTimeout(timer); resolve(JSON.parse(out.slice(0, end)) as { handle: SubagentHandle }); }
        });
        child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`producer exited early: ${String(code)} ${err.slice(-600)}`)); });
      });
    } finally {
      await stop(child);
    }

    const runtime = await open(join(dir, "store"));
    try {
      const [ref] = runtime.boards.refs();
      expect(runtime.boards.refs()).toHaveLength(1);
      const board = runtime.boards.get(ref!);
      const kid = board.nodes.find((node) => node.parent === "root")!;
      expect(kid.attempts).toHaveLength(1);
      expect(kid.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" }, run: { id: report.handle.run.id } });
      // Its child was only waiting on the model: no write with an unknown outcome, so no reconciliation (OM-O10, floor #3).
      expect(runtime.effects.openEffects()).toEqual([]);
      expect(kid.state).toBe("blocked");
      expect(kid.assignee).toEqual(report.handle.parentSession);
      // The run index survives: the run still leads back to its step and attempt.
      expect(runtime.boards.attemptOf(report.handle.run)).toMatchObject({ node: kid.id, attempt: kid.attempts[0]?.id });
      // Nothing is left half-open on the board.
      const open_ = board.nodes.flatMap((node) => node.attempts.filter((one) => one.state === "dispatching" || one.state === "running"));
      expect(open_).toEqual([]);

      // The way on is one step: retry it (blocked → ready), as the board allows.
      const resolved = await runtime.boards.retry({ ref: ref!, expectedVersion: board.version, nodeId: kid.id, note: "", atMs: Date.now() });
      expect(resolved.nodes.find((node) => node.id === kid.id)?.state).toBe("ready");
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);
});

describe("RECOVER-03 续跑把步骤交回孩子之后、起跑之前进程没了（任务板重构 T5，真实 Node Host）", () => {
  it("SIGKILL 停在「交回了孩子、没有尝试」的进程；重开后那一步放回续跑之前的样子（只多一代和一条进展），登记表跟着记下新一代；再重开不再动", async () => {
    dir = mkdtempSync(join(tmpdir(), "attempt-recovery-resume-"));
    mkdirSync(join(dir, "project"));
    const child = spawn(process.execPath, [CHILD, dir, "resumed"], { stdio: ["ignore", "pipe", "pipe"] });
    let report: { readonly handle: SubagentHandle; readonly step: TaskNode };
    try {
      report = await new Promise((resolve, reject) => {
        let out = "";
        let err = "";
        const timer = setTimeout(() => reject(new Error(`producer did not reach its boundary: ${err.slice(-600)}`)), 20_000);
        child.stderr?.on("data", (chunk) => { err += chunk; });
        child.stdout?.on("data", (chunk) => {
          out += chunk;
          const lines = out.split("\n");
          if (lines.length > 2 && lines[1] === "resumed") {
            clearTimeout(timer);
            resolve(JSON.parse(lines[0]!) as { handle: SubagentHandle; step: TaskNode });
          }
        });
        child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`producer exited early: ${String(code)} ${err.slice(-600)}`)); });
      });
    } finally {
      await stop(child);
    }

    const before = report.step;
    const authority = report.handle.authority!;
    let version: number;
    const runtime = await open(join(dir, "store"));
    try {
      const step = runtime.boards.get(authority.board).nodes.find((node) => node.id === authority.node)!;
      // Back to what it was before the continuation took it — state, holder, end time — with one generation and one note more.
      expect(step).toMatchObject({ state: before.state, assignee: before.assignee, generation: before.generation + 1, attempts: before.attempts });
      expect(step.endedAtMs).toBe(before.endedAtMs);
      expect(step.reports.at(-1)).toMatchObject({ note: "the continuation did not start before a restart" });
      // The registry follows the step to its new generation, as after a continuation refused online.
      const handle = runtime.subagents.list().find((one) => one.ref.id === report.handle.ref.id)!;
      expect(handle.authority).toMatchObject({ board: { id: authority.board.id }, node: authority.node, generation: step.generation });
      expect(runtime.ledgerFailures).toEqual([]);
      version = runtime.boards.get(authority.board).version;
    } finally {
      await runtime.shutdown();
    }
    const again = await open(join(dir, "store"));
    try {
      expect(again.boards.get(authority.board).version).toBe(version);
    } finally {
      await again.shutdown();
    }
  }, 60_000);
});
