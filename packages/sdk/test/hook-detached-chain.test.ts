import { describe, expect, it } from "vitest";
import { createHookBus, createRuntime, type HookContext, type ToolRegistration } from "../src/index.js";
import { commandHook, promptHook } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const ALLOW = { outcome: "allow" as const, reason: "rule-allow" as const };
const AFTER: HookContext = { event: "tool-after", toolName: "write", input: { ok: true } };
const BEFORE: HookContext = { event: "tool-before", toolName: "write", input: {} };
const never = <T>(): Promise<T> => new Promise<T>(() => {});
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const TOOL: ToolRegistration = {
  name: "t",
  description: "does a thing",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "local_write",
  timeoutMs: 1_000,
};

describe("事后钩子里又去调工具：递归护栏照样截得住", () => {
  it("**一条每次都再调一次工具的事后钩子,调几代就停**", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime.tools.register(TOOL);
    let calls = 0;
    const callTool = async (): Promise<void> => {
      await runtime.createToolInvoker().invoke({
        request: { name: "t", args: {} },
        run: async () => {
          calls += 1;
          return "done";
        },
        recheck: () => true,
        now: await runtime.readClock(),
      });
    };
    const skipped: string[] = [];
    runtime.hooks.register({
      id: "again",
      event: "tool-after",
      handler: async () => {
        // App 写错的那种钩子：每次工具跑完都再调一次工具。
        await callTool();
        return { kind: "allow" };
      },
    });
    // 截断那一下记在回执里，而不是静默丢。
    const bus = runtime.hooks;
    const original = bus.fire.bind(bus);
    bus.fire = async (context, floor) => {
      const outcome = await original(context, floor);
      for (const note of outcome.notes) if (note.kind === "skipped" && note.why !== undefined) skipped.push(note.why);
      return outcome;
    };

    await callTool();
    await pause(300);
    const settled = calls;
    await pause(200);
    expect(calls).toBe(settled);
    // 第一下加上 8 代以内。
    expect(calls).toBeLessThanOrEqual(9);
    expect(skipped.some((why) => why.includes("depth limit"))).toBe(true);
    await runtime.shutdown();
  });

  it("**两条事后钩子互相触发也截得住**", async () => {
    const bus = createHookBus();
    let fired = 0;
    const kick = (): Promise<unknown> => bus.fire(AFTER, ALLOW);
    for (const id of ["ping", "pong"]) {
      bus.register({
        id,
        event: "tool-after",
        handler: async () => {
          fired += 1;
          await kick();
          await pause(1);
          return { kind: "allow" };
        },
      });
    }
    await kick();
    // 每一下都叫醒两条，所以是扇出的；但每一代都比上一代深，到上限就停。
    let settled = -1;
    for (let tries = 0; tries < 50 && settled !== fired; tries += 1) {
      settled = fired;
      await pause(100);
    }
    expect(fired).toBe(settled);
    expect(fired).toBeLessThanOrEqual(2 * 2 ** 9);
  }, 10_000);

  it.each([false, true])("解释失败的观察器再开新 Run 仍失败时，沿用总线的递归边界，blocking=%s", async blocking => {
    const runtime = await createRuntime({
      app: { appId: "test.observer", appVersion: "1.0.0" }, preset: "local-agent", network: { model: true },
      host: createMemoryHost({ network: { model: true }, script: {
        fail: { code: "MODEL_HTTP_ERROR", message: "fixture", status: 400 },
        failSignal: { dispatched: true, retryable: false },
      } }),
    });
    try {
      const key = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("test-key") } });
      let failures = 0, calls = 0, pending = 0;
      const fail = async (text: string) => {
        const session = await runtime.sessions.create({ ephemeral: true });
        const run = await session.startRun({ model: "test", protocol: "openai-compatible", endpoint: "https://example.org/v1/chat/completions",
          credentialRef: key.ref, messages: [{ role: "user", text }] });
        await new Promise<void>(resolve => run.subscribe(event => {
          if (event.type === "failed") { failures++; resolve(); }
        }));
      };
      runtime.hooks.register({ id: "explain", event: "session-stop-failed", blocking, handler: promptHook(async ({ prompt }) => {
        if (++calls >= 12) return '{"kind":"allow"}'; // stop a broken implementation in the fixture
        pending++;
        try { await fail(prompt); } finally { pending--; }
        throw Error("explanation unavailable");
      }, { instruction: "explain" }) });
      await fail("first");
      await expect.poll(() => pending === 0 && calls > 0).toBe(true);
      expect(calls).toBeLessThanOrEqual(8);
      expect(failures).toBe(1 + calls);
    } finally { await runtime.shutdown(); }
  });

  it.each([false, true])("处理器创建新任务就返回，后续异步失败继承同一触发链，blocking=%s", async blocking => {
    const runtime = await createRuntime({
      app: { appId: "test.scope", appVersion: "1.0.0" }, preset: "local-agent", network: { model: true },
      host: createMemoryHost({ network: { model: true }, script: {
        fail: { code: "MODEL_HTTP_ERROR", message: "fixture", status: 400 },
        failSignal: { dispatched: true, retryable: false },
      } }),
    });
    try {
      const key = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const called: string[] = [], failed: string[] = [];
      let retained: Awaited<ReturnType<typeof runtime.sessions.create>> | undefined;
      const launch = async (reuse = false) => {
        const session = reuse ? retained! : await runtime.sessions.create();
        retained = session;
        const run = await session.startRun({ model: "test", protocol: "openai-compatible", endpoint: "https://example.org/v1/chat/completions",
          credentialRef: key.ref, messages: [{ role: "user", text: "observe" }] });
        run.subscribe(event => { if (event.type === "failed") failed.push(run.ref.id); });
      };
      runtime.hooks.register({ id: "explain", event: "session-stop-failed", blocking, async handler(context) {
        called.push(context.origin!.run!);
        if (called.length < 12) await launch();
        return { kind: "allow" };
      } });
      await launch();
      await expect.poll(() => failed.length > called.length || called.length >= 12).toBe(true);
      expect(called.length).toBeGreaterThan(0);
      expect(called.length).toBeLessThanOrEqual(8);
      runtime.hooks.unregister("explain");
      const fresh: string[] = [];
      runtime.hooks.register({ id: "standalone", event: "session-stop-failed", blocking, handler(context) {
        fresh.push(context.origin!.session!);
        return { kind: "allow" };
      } });
      expect(new Set(failed).size).toBe(called.length + 1);
      await launch(true);
      await expect.poll(() => fresh).toEqual([retained!.ref.id]);
    } finally { await runtime.shutdown(); }
  });

  it.each([false, true])("十个失败并发时各自通知，慢处理器不占其他任务的递归深度，blocking=%s", async blocking => {
    const runtime = await createRuntime({
      app: { appId: "test.scope", appVersion: "1.0.0" }, preset: "local-agent", network: { model: true },
      host: createMemoryHost({ network: { model: true }, script: {
        fail: { code: "MODEL_HTTP_ERROR", message: "fixture", status: 400 },
        failSignal: { dispatched: true, retryable: false },
      } }),
    });
    const gate = Promise.withResolvers<void>();
    try {
      const key = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const sessions = await Promise.all(Array.from({ length: 10 }, () => runtime.sessions.create({ ephemeral: true })));
      const observed = new Set<string>(), terminal: string[] = [];
      runtime.hooks.register({ id: "observe", event: "session-stop-failed", blocking, async handler(context) {
        observed.add(context.origin!.run!);
        await gate.promise;
        return { kind: "allow" };
      } });
      const runs = await Promise.all(sessions.map(session => session.startRun({
        model: "test", protocol: "openai-compatible", endpoint: "https://example.org/v1/chat/completions",
        credentialRef: key.ref, messages: [{ role: "user", text: "separate" }],
      })));
      for (const run of runs) run.subscribe(event => { if (event.type === "failed") terminal.push(run.ref.id); });
      await expect.poll(() => [...observed].sort()).toEqual(runs.map(run => run.ref.id).sort());
      if (blocking) expect(terminal).toEqual([]);
      else await expect.poll(() => terminal.length).toBe(runs.length);
      gate.resolve();
      await expect.poll(() => terminal.length).toBe(runs.length);
    } finally { gate.resolve(); await runtime.shutdown(); }
  });

  it("**一跑里模型发起的调用不按代算**", async () => {
    const bus = createHookBus();
    let seen = 0;
    bus.register({
      id: "slow",
      event: "tool-after",
      handler: async () => {
        seen += 1;
        await pause(5);
        return { kind: "allow" };
      },
    });
    for (let n = 0; n < 20; n += 1) {
      const outcome = await bus.fire({ ...AFTER, origin: { session: "s", run: "r" } }, ALLOW);
      expect(outcome.notes[0]?.kind).toBe("detached");
    }
    await pause(300);
    expect(seen).toBe(20);
  });
});

describe("后台积压按会话计,不挡门前的调用（PL-19 / M2）", () => {
  it("**说不出会话的后台钩子积压再多,门前那一下照常过**", async () => {
    const bus = createHookBus();
    bus.register({ id: "slow-log", event: "tool-after", timeoutMs: 60_000, handler: () => never() });
    bus.register({ id: "guard", event: "tool-before", handler: () => ({ kind: "allow" }) });
    for (let n = 0; n < 70; n += 1) await bus.fire({ ...AFTER, origin: { session: "s", run: "r" } }, ALLOW);
    for (let n = 0; n < 70; n += 1) await bus.fire({ ...AFTER, origin: { session: "", run: "r" } }, ALLOW);
    const before = await bus.fire(BEFORE, ALLOW);
    expect(before.outcome).toBe("allow");
    const elsewhere = await bus.fire({ ...BEFORE, origin: { session: "other" } }, ALLOW);
    expect(elsewhere.outcome).toBe("allow");
  });

  it("**积压满了记 skipped,不静默丢;别的会话照排**", async () => {
    const bus = createHookBus();
    bus.register({ id: "slow-log", event: "tool-after", timeoutMs: 60_000, handler: () => never() });
    const busy = { ...AFTER, origin: { session: "busy", run: "r" } };
    let last;
    for (let n = 0; n < 257; n += 1) last = await bus.fire(busy, ALLOW);
    expect(last?.notes[0]).toMatchObject({ id: "slow-log", kind: "skipped" });
    expect(last?.notes[0]?.why).toContain("queued");
    expect(last?.outcome).toBe("allow");
    const calm = await bus.fire({ ...AFTER, origin: { session: "calm", run: "r" } }, ALLOW);
    expect(calm.notes[0]).toMatchObject({ id: "slow-log", kind: "detached" });
  });
});

describe("同一条钩子按发生顺序看事件（L4）", () => {
  it("**第二次调用的那一下等第一次的跑完**", async () => {
    const bus = createHookBus();
    const order: string[] = [];
    bus.register({
      id: "log",
      event: "tool-after",
      handler: async (context) => {
        const n = (context.input as { n: number }).n;
        order.push(`start ${n}`);
        await pause(n === 1 ? 30 : 1);
        order.push(`end ${n}`);
        return { kind: "allow" };
      },
    });
    await bus.fire({ ...AFTER, input: { n: 1 } }, ALLOW);
    await bus.fire({ ...AFTER, input: { n: 2 } }, ALLOW);
    await pause(100);
    expect(order).toEqual(["start 1", "end 1", "start 2", "end 2"]);
  });
});

describe("关闭时收尾后台钩子（L3）", () => {
  it("**关了之后不再起新的,排着的丢掉,在跑的收到取消**", async () => {
    const bus = createHookBus();
    let aborted = 0;
    let started = 0;
    bus.register({
      id: "slow",
      event: "tool-after",
      handler: (context) =>
        new Promise((resolve) => {
          started += 1;
          context.signal?.addEventListener("abort", () => {
            aborted += 1;
            resolve({ kind: "allow" });
          });
        }),
    });
    await bus.fire(AFTER, ALLOW);
    await bus.fire(AFTER, ALLOW);
    await bus.close?.({ waitMs: 1_000 });
    expect(started).toBe(1);
    expect(aborted).toBe(1);
    const after = await bus.fire(AFTER, ALLOW);
    expect(after.notes[0]).toMatchObject({ kind: "skipped" });
    await pause(10);
    expect(started).toBe(1);
    // 关过再关不是错误。
    await bus.close?.();
  });

  it("**Runtime 关机时一并收尾后台钩子**：在跑的收到取消，关机之后不再起新的", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    let aborted = 0;
    let started = 0;
    runtime.hooks.register({
      id: "slow-on-shutdown",
      event: "tool-after",
      handler: (context) =>
        new Promise((resolve) => {
          started += 1;
          context.signal?.addEventListener("abort", () => {
            aborted += 1;
            resolve({ kind: "allow" });
          });
        }),
    });
    await runtime.hooks.fire(AFTER, ALLOW);
    await pause(5);
    await runtime.shutdown();
    expect(started).toBe(1);
    expect(aborted).toBe(1);
    const after = await runtime.hooks.fire(AFTER, ALLOW);
    expect(after.notes[0]).toMatchObject({ kind: "skipped" });
  });

  it("**关之后内置命令型钩子不再起进程**", async () => {
    let ran = 0;
    const hook = commandHook(
      {
        runCommand: async () => {
          ran += 1;
          return { exitCode: 0, stdout: "", stderr: "", timedOut: false };
        },
      },
      { rootRef: mintRef("authorized-root", "r1"), executable: "./log.sh" },
    );
    const closed = new AbortController();
    closed.abort();
    await expect(Promise.resolve(hook({ ...AFTER, signal: closed.signal }))).rejects.toMatchObject({ code: "CANCELLED" });
    expect(ran).toBe(0);
  });

  it("**一直不收尾的后台钩子最多等到上限**", async () => {
    const bus = createHookBus();
    bus.register({ id: "stuck", event: "tool-after", timeoutMs: 60_000, handler: () => never() });
    await bus.fire(AFTER, ALLOW);
    const started = Date.now();
    await bus.close?.({ waitMs: 50 });
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("后台钩子出事记进审计（不改业务结果）", () => {
  it("**挂了的事后钩子在 Runtime 上记一条 hook-detached-failed，调用照常成功**", async () => {
    const recorded: { kind: string; detail?: string; code?: string; count?: number }[] = [];
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      audit: { record: (entry) => { recorded.push(entry); } },
    });
    try {
      runtime.tools.register(TOOL);
      runtime.hooks.register({ id: "audit-mirror", event: "tool-after", handler: () => { throw new Error("PAYLOAD_TEXT_LEAK"); } });
      const observed = await runtime.createToolInvoker().invoke({
        request: { name: "t", args: { note: "PAYLOAD_TEXT_LEAK" } },
        run: async () => "done",
        recheck: () => true,
        now: await runtime.readClock(),
      });
      expect(observed.text).toBe("done");
      for (let tries = 0; tries < 100 && !runtime.ledgerFailures.some((one) => one.kind === "hook-detached-failed"); tries += 1) await pause(5);
      const entry = runtime.ledgerFailures.find((one) => one.kind === "hook-detached-failed");
      expect(entry?.detail).toBe('background hook "audit-mirror" on tool-after: failed');
      expect(recorded.some((one) => one.kind === "hook-detached-failed")).toBe(true);
      expect(JSON.stringify([runtime.ledgerFailures, recorded])).not.toContain("PAYLOAD_TEXT_LEAK");
      // The same hook failing on every call stays one record with a count, not one record per call.
      for (let index = 0; index < 9; index += 1) {
        await runtime.createToolInvoker().invoke({ request: { name: "t", args: {} }, run: async () => "done", recheck: () => true, now: await runtime.readClock() });
      }
      const hooked = () => runtime.ledgerFailures.filter((one) => one.kind === "hook-detached-failed");
      for (let tries = 0; tries < 100 && hooked().length < 4; tries += 1) await pause(5);
      await pause(20);
      // Sampled at the 1st, 2nd, 4th and 8th time: each its own record with a fresh seq and a numeric count.
      expect(hooked().map((one) => one.count)).toEqual([1, 2, 4, 8]);
      expect(new Set(hooked().map((one) => one.seq)).size).toBe(4);
      expect(hooked().every((one) => one.detail === 'background hook "audit-mirror" on tool-after: failed')).toBe(true);
      expect(recorded.filter((one) => one.kind === "hook-detached-failed").map((one) => one.count)).toEqual([1, 2, 4, 8]);
    } finally {
      await runtime.shutdown();
    }
  });
});
