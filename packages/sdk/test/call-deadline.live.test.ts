import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIgnoreRules, createSystemToolRunner, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/**
 * 工具里自带时限的那几样不比这次调用自己的期限活得久（113-7 R4-03）。
 *
 * - `run-command`：交给 Host 的命令时限跟这次调用的期限走（长的那一档就是天花板），不是写死的 30 秒；Host 先到点，
 *   交回的是一张 `timed-out` 的回执——已知的结局，不是工具超时。
 * - `await-commands` / `await-subagents`：要等的时限高过调用期限时只等到期限前，交回一次普通的「还在跑」，再调一次接着等。
 *
 * 都走真的调用器（真的调用期限）和真的系统工具执行器。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ALLOW = [
  { source: "user", effect: "allow", match: { what: "tool" } },
  { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
] as NonNullable<Parameters<typeof openForInspection>[0]["rules"]>;

async function invoke(runtime: Runtime, run: ReturnType<typeof createSystemToolRunner>, name: string, args: Record<string, unknown>): Promise<string> {
  const observation = await runtime.createToolInvoker().invoke({
    request: { name, args },
    run,
    recheck: () => true,
    now: await runtime.readClock(),
  });
  return observation.text;
}

describe("run-command：Host 的命令时限跟这次调用的期限走", () => {
  let project: string;
  let store: string;
  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "call-deadline-"));
    store = mkdtempSync(join(tmpdir(), "call-deadline-store-"));
  });
  afterEach(() => {
    for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
  });

  /** `hostLimitMs` 给了：真 Host 按这个数掐（看它掐了之后这一笔怎么收），`asked` 仍记下交给它的那个数。 */
  async function bench(maxTimeoutMs: number, hostLimitMs?: number) {
    const host = createNodeHost({ storageRoot: store });
    const asked: number[] = [];
    const runCommand = host.runCommand.bind(host);
    host.runCommand = async (request) => {
      asked.push(request.timeoutMs);
      return runCommand(hostLimitMs === undefined ? request : { ...request, timeoutMs: hostLimitMs });
    };
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent", network: { model: true },
      posture: { sandbox: "workspace-write" }, rules: ALLOW, config: { tool: { maxTimeoutMs } } });
    const grant = await runtime.workspace.authorize({ path: project });
    return { runtime, asked, run: runtime.createSystemToolRunner(grant.ref) };
  }

  it("天花板 10 分钟：Host 收到的时限就是调用期限减余量，不是 30 秒", async () => {
    const { runtime, asked, run } = await bench(600_000);
    try {
      const text = await invoke(runtime, run, "run-command", { executable: "node", argv: ["-e", ""] });
      expect(text).toContain("exit 0");
      expect(asked).toEqual([599_000]);
    } finally { await runtime.shutdown(); }
  });

  it("Host 到点先掐：交回的是 timed-out 的回执，照常成观察，不是工具超时", async () => {
    // 调用期限很宽，真 Host 按很短的时限掐：看的是「Host 自己到点」这一笔怎么收，不靠抢那一点余量。
    const { runtime, asked, run } = await bench(600_000, 200);
    try {
      const text = await invoke(runtime, run, "run-command", { executable: "node", argv: ["-e", "setTimeout(() => {}, 60000)"] });
      expect(text).toMatch(/^exit timed-out/);
      expect(asked).toEqual([599_000]);
    } finally { await runtime.shutdown(); }
  });

  it("天花板配得过了 JS 定时器上限（当成「不设上限」）：命令照常跑完，不在起来时就被当超时掐掉", async () => {
    const { runtime, asked, run } = await bench(Number.MAX_SAFE_INTEGER);
    try {
      const text = await invoke(runtime, run, "run-command", { executable: "node", argv: ["-e", "setTimeout(() => {}, 100)"] });
      expect(text).toMatch(/^exit 0/);
      expect(asked).toEqual([Number.MAX_SAFE_INTEGER - 1_000]);
    } finally { await runtime.shutdown(); }
  });
});

describe("等待不比自己的调用期限活得久", () => {
  /** 被等的那一头：记下收到的时限；`finishOn` 那一次（从 1 数）说结束了，别的立刻说「这段时间里什么都没发生」。 */
  function waited(finishOn: number) {
    const asked: number[] = [];
    return { asked, done: (timeoutMs: number): boolean => asked.push(timeoutMs) === finishOn };
  }

  async function bench(): Promise<Runtime> {
    // This application gives waits three minutes. Its deadline still takes precedence.
    return openForInspection({ app: APP, host: createMemoryHost(), preset: "local-agent", network: { model: true },
      config: { tool: { maxTimeoutMs: 180_000 } } });
  }

  function runnerWith(runtime: Runtime, extra: Partial<Parameters<typeof createSystemToolRunner>[0]>) {
    return createSystemToolRunner({
      workspace: runtime.workspace,
      pendings: effectOwner(runtime).pendings,
      ignore: createIgnoreRules(),
      now: () => runtime.readClock(),
      ...extra,
    });
  }

  it("长等待和合法长表达式按调用方给的时间交给命令，没再夹到一小时", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), preset: "local-agent", network: { model: true },
      config: { tool: { maxTimeoutMs: Number.MAX_SAFE_INTEGER } } });
    const task = { id: "long", session: mintRef("session", "s"), summary: "build", startedAtMs: 0, state: "running" as const };
    const seen: [number, string | undefined][] = [];
    try {
      const run = runnerWith(runtime, { background: {
        outlive: true, admit: () => undefined, started: async () => undefined,
        find: () => task, stop: async () => true,
        wait: async request => {
          seen.push([request.timeoutMs, request.match?.source]);
          return { changed: [], timedOut: true, interrupted: false };
        },
      } });
      const timeoutMs = 7_200_000;
      const args = { handles: [task.id], until: "output", timeoutMs };
      await invoke(runtime, run, "await-commands", args);
      expect(seen).toEqual([[timeoutMs, undefined]]);
      const match = "build".repeat(80) + "(?:part\\d+)+";
      await invoke(runtime, run, "await-commands", { ...args, match });
      expect(seen[1]).toEqual([timeoutMs, match]);
    } finally { await runtime.shutdown(); }
  });

  it("await-commands：要等的比调用期限长 → 只等到期限前，交回「还在跑」；再调一次接着等", async () => {
    const runtime = await bench();
    try {
      const command = waited(2);
      const task = { id: "bg-1", session: mintRef("session", "s"), summary: "node server.js", startedAtMs: 0 };
      const run = runnerWith(runtime, {
        background: {
          outlive: true,
          admit: () => undefined,
          started: async () => undefined,
          find: (handle) => (handle === task.id ? { ...task, state: "running" as const } : undefined),
          wait: async ({ timeoutMs }) => command.done(timeoutMs)
            ? { changed: [{ task: { ...task, state: "succeeded" as const, exitCode: 0 } }], timedOut: false, interrupted: false }
            : { changed: [], timedOut: true, interrupted: false },
          stop: async () => true,
        },
      });
      // 不给 timeoutMs：缺省要等 600 秒，远过调用期限。
      const first = await invoke(runtime, run, "await-commands", { handles: [task.id] });
      expect(command.asked[0]).toBe(179_000);
      expect(first).toContain("nothing happened within 179000 ms; the commands are still running");
      expect(first).toContain("call await-commands again to keep waiting");
      const second = await invoke(runtime, run, "await-commands", { handles: [task.id], timeoutMs: 600_000 });
      expect(second).toContain("bg-1 (node server.js): succeeded exit 0");
      // 自己的时限没到调用期限的，原样等，不截。
      const short = await invoke(runtime, run, "await-commands", { handles: [task.id], timeoutMs: 100 });
      expect(command.asked[2]).toBe(100);
      expect(short).not.toContain("call await-commands again");
    } finally { await runtime.shutdown(); }
  });

  it.each([true, false])("子任务读取口忽略取消也应当结束交付，分页 %s", async page => {
    const runtime = await bench();
    const stop = new AbortController(), started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const block = async () => { started.resolve(); await release.promise; };
    try {
      const read = runnerWith(runtime, { subagents: {
        steer() {},
        wait: async () => { await block(); return { settled: [], pending: [], timedOut: false }; },
        readReport: async () => { await block(); return { text: "late", offset: 0, nextOffset: null, total: 4, state: "completed" }; },
      } });
      const observed = Promise.withResolvers<string>();
      const done = invoke(runtime, async call => {
        try { await read({ ...call, signal: stop.signal }); observed.resolve("delivered"); }
        catch { observed.resolve("cancelled"); }
        return "observed";
      }, "await-subagents", { mode: "all", timeoutMs: 0, refs: ["child"], ...(page && { reportOffset: 0 }) });
      await started.promise;
      stop.abort();
      const first = await Promise.race([observed.promise, new Promise(resolve => setImmediate(() => resolve("still blocked")))]);
      release.resolve();
      await done;
      expect(first).toBe("cancelled");
      expect(await observed.promise).toBe("cancelled");
    } finally { release.resolve(); await runtime.shutdown(); }
  });

  it("await-subagents：要等的比调用期限长 → 只等到期限前，交回「还在跑」；再调一次接着等", async () => {
    const runtime = await bench();
    try {
      const child = waited(2);
      const handle = { ref: mintRef("subagent", "child-1"), key: "child-1", session: mintRef("session", "child-s"),
        run: mintRef("run", "child-r") } as never;
      const report = { state: "succeeded", summary: "all done", refs: [] } as never;
      const run = runnerWith(runtime, {
        subagents: {
          wait: async ({ timeoutMs }: { readonly timeoutMs: number }) => child.done(timeoutMs)
            ? { settled: [{ handle: { ...(handle as object), state: "reconcile-required" }, report }], pending: [], timedOut: false }
            : { settled: [], pending: [handle], timedOut: true },
        } as never,
      });
      const first = await invoke(runtime, run, "await-subagents", { mode: "all", timeoutMs: 3_600_000 });
      expect(child.asked[0]).toBe(179_000);
      expect(first).toContain("subagent child-1 is still running");
      expect(first).toContain("the wait timed out; the ones above are still running");
      expect(first).toContain("call await-subagents again to keep waiting");
      const second = await invoke(runtime, run, "await-subagents", { mode: "all", timeoutMs: 3_600_000 });
      expect(second).toContain("subagent succeeded: all done");
      expect(second).toContain("currently reconcile-required");
      expect(second).not.toContain("still running");
    } finally { await runtime.shutdown(); }
  });
});
