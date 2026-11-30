import { describe, expect, it } from "vitest";
import { createIgnoreRules, createRuntime, createSystemToolRunner, type Runtime } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/**
 * 等待类工具在工具里等的时候不比这次调用自己的期限活得久（113-7 R4-03 跟进）。
 *
 * 等的东西比天花板活得久时，`await-commands` / `await-subagents` 在调用期限之前交回一次普通的「还在跑」，
 * 不是工具超时；再调一次接着等。走的是真的调用器（真的调用期限）和真的系统工具执行器；被等的那一头是替身：
 * 只按收到的时限睡，到点说还在跑。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
/** 天花板压到一秒：等待那一档的工具就是这么长的调用期限。 */
const CEILING_MS = 1_000;

async function bench(): Promise<Runtime> {
  return createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent", network: { model: true },
    config: { tool: { maxTimeoutMs: CEILING_MS } } });
}

/** 被叫醒之前按收到的时限睡；`finishOn` 那一次（从 1 数）在 50 ms 后结束。 */
function sleeper(finishOn: number) {
  const asked: number[] = [];
  const wait = async (timeoutMs: number): Promise<boolean> => {
    asked.push(timeoutMs);
    if (asked.length === finishOn) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, timeoutMs));
    return false;
  };
  return { asked, wait };
}

function runnerWith(runtime: Runtime, extra: Partial<Parameters<typeof createSystemToolRunner>[0]>) {
  return createSystemToolRunner({
    workspace: runtime.workspace,
    pendings: runtime.effects.pendings,
    ignore: createIgnoreRules(),
    now: () => runtime.readClock(),
    ...extra,
  });
}

async function invoke(runtime: Runtime, run: ReturnType<typeof createSystemToolRunner>, name: string, args: Record<string, unknown>) {
  const started = Date.now();
  const observation = await runtime.createToolInvoker().invoke({
    request: { name, args },
    run,
    recheck: () => true,
    now: await runtime.readClock(),
  });
  return { text: observation.text, tookMs: Date.now() - started };
}

describe("等待不比自己的调用期限活得久", () => {
  it("await-commands：命令比天花板活得久 → 期限前交回「还在跑」，不是工具超时；再调一次接着等", async () => {
    const runtime = await bench();
    try {
      const command = sleeper(2);
      const task = { id: "bg-1", session: mintRef("session", "s"), summary: "node server.js", startedAtMs: 0 };
      const run = runnerWith(runtime, {
        background: {
          outlive: true,
          admit: () => undefined,
          started: async () => undefined,
          find: (handle) => (handle === task.id ? { ...task, state: "running" as const } : undefined),
          wait: async ({ timeoutMs }) => (await command.wait(timeoutMs))
            ? { changed: [{ task: { ...task, state: "succeeded" as const, exitCode: 0 } }], timedOut: false, interrupted: false }
            : { changed: [], timedOut: true, interrupted: false },
          stop: async () => true,
        },
      });
      // 不给 timeoutMs：缺省要等 600 秒，远过天花板。
      const first = await invoke(runtime, run, "await-commands", { handles: [task.id] });
      expect(first.text).toContain("the commands are still running");
      expect(first.text).toContain("call await-commands again to keep waiting");
      expect(first.tookMs).toBeLessThan(CEILING_MS);
      expect(command.asked[0]).toBeGreaterThan(0);
      expect(command.asked[0]).toBeLessThan(CEILING_MS);
      const second = await invoke(runtime, run, "await-commands", { handles: [task.id], timeoutMs: 600_000 });
      expect(second.text).toContain("bg-1 (node server.js): succeeded exit 0");
      // 自己的时限没到调用期限的，原样等，不截。
      const short = await invoke(runtime, run, "await-commands", { handles: [task.id], timeoutMs: 100 });
      expect(command.asked[2]).toBe(100);
      expect(short.text).not.toContain("call await-commands again");
    } finally { await runtime.shutdown(); }
  });

  it("await-subagents：子 Agent 比天花板活得久 → 期限前交回「还在跑」，不是工具超时；再调一次接着等", async () => {
    const runtime = await bench();
    try {
      const child = sleeper(2);
      const handle = { ref: mintRef("subagent", "child-1"), key: "child-1", session: mintRef("session", "child-s"),
        run: mintRef("run", "child-r") } as never;
      const report = { state: "succeeded", summary: "all done", refs: [] } as never;
      const run = runnerWith(runtime, {
        subagents: {
          wait: async ({ timeoutMs }: { readonly timeoutMs: number }) => (await child.wait(timeoutMs))
            ? { settled: [{ handle, report }], pending: [], timedOut: false }
            : { settled: [], pending: [handle], timedOut: true },
        } as never,
      });
      const first = await invoke(runtime, run, "await-subagents", { mode: "all", timeoutMs: 3_600_000 });
      expect(first.text).toContain("subagent child-1 is still running");
      expect(first.text).toContain("the wait timed out; the ones above are still running");
      expect(first.text).toContain("call await-subagents again to keep waiting");
      expect(first.tookMs).toBeLessThan(CEILING_MS);
      expect(child.asked[0]).toBeLessThan(CEILING_MS);
      const second = await invoke(runtime, run, "await-subagents", { mode: "all", timeoutMs: 3_600_000 });
      expect(second.text).toContain("subagent succeeded: all done");
      expect(second.text).not.toContain("still running");
      expect(child.asked).toHaveLength(2);
    } finally { await runtime.shutdown(); }
  });
});
