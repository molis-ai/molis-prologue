import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  type HookContext,
  type Effect,
  type PrologueError,
  type ToolRegistration,
  type ModelEvent,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const BASE: ToolRegistration = {
  name: "t",
  description: "does a thing",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "local_write",
  timeoutMs: 40,
};

async function ready(over: Partial<ToolRegistration> = {}) {
  const runtime = await openForInspection({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host: createMemoryHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  });
  runtime.tools.register({ ...BASE, ...over });
  return runtime;
}

/**
 * **登记的超时要真正掐死这一次调用。**
 *
 * 之前它只当审批的存活时间用——于是一个卡住的工具能把整个 Run 拖到
 * 天荒地老，而登记里那个数字看起来是生效的。
 */
describe("工具超时", () => {
  it("登记期限到点时 abort 通知真正干活的那一位", async () => {
    const runtime = await ready();
    let notified = 0;
    await runtime
      .createToolInvoker()
      .invoke({
        request: { name: "t", args: {} },
        run: async ({ abort }) => {
          abort?.subscribe(() => {
            notified += 1;
          });
          return new Promise<string>(() => {});
        },
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => undefined);
    expect(notified).toBe(1);
    await runtime.shutdown();
  });

  it("卡住的工具被掐掉，报 `TOOL_TIMEOUT`", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    let failure: PrologueError | undefined;
    const started = Date.now();
    try {
      await invoker.invoke({
        request: { name: "t", args: {} },
        // 永远不返回。
        run: () => new Promise<string>(() => {}),
        recheck: () => true,
        now: await runtime.readClock(),
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("TOOL_TIMEOUT");
    expect(failure?.safeMessage).toContain("40ms");
    // 真的按那个数掐的，不是等到别处某个更长的表。
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("超时算失败，不算它成功——不给模型一段空观察", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const observed = await invoker
      .invoke({
        request: { name: "t", args: {} },
        run: () => new Promise<string>(() => {}),
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => undefined);
    // 当成成功会让模型收到一段空观察还以为做完了。
    expect(observed).toBeUndefined();
  });

  it("按时跑完的不受影响", async () => {
    const runtime = await ready({ timeoutMs: 1000 });
    const invoker = runtime.createToolInvoker();
    const observed = await invoker.invoke({
      request: { name: "t", args: {} },
      run: async () => "finished in time",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(observed.text).toBe("finished in time");
  });

  it.each(["read", "local_write"] as const)("an unresponsive abort listener cannot strand a %s deadline", async effectKind => {
    const runtime = await ready({ effectKind });
    const release = Promise.withResolvers<void>();
    const response = Promise.withResolvers<string>();
    let notified = 0;
    try {
      const invocation = runtime.createToolInvoker().invoke({
        request: { name: "t", args: {} },
        run: async ({ abort }) => {
          abort?.subscribe(() => { notified++; return release.promise; });
          return response.promise;
        },
        recheck: () => true,
        now: await runtime.readClock(),
      });
      await expect(invocation).rejects.toMatchObject({ code: "TOOL_TIMEOUT" });
      expect(notified).toBe(1);
      const expected = effectKind === "read" ? [] : ["reconcile-required"];
      expect(runtime.effects.openEffects().map(effect => effect.state)).toEqual(expected);
      release.resolve();
      response.resolve("late");
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(runtime.effects.openEffects().map(effect => effect.state)).toEqual(expected);
    } finally {
      release.resolve();
      response.resolve("cleanup");
      await runtime.shutdown();
    }
  }, 3000);

  it("登记了异步收尾时，TOOL_TIMEOUT 等到收尾完成才交出", async () => {
    const runtime = await ready();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let abortSeen = false;
    let settled = false;
    const invoked = runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async ({ abort }) => {
        abort?.subscribe(async () => {
          abortSeen = true;
          await hold;
        });
        return new Promise<string>(() => {});
      },
      recheck: () => true,
      now: await runtime.readClock(),
    });
    void invoked.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    const startedAt = Date.now();
    while (!abortSeen && Date.now() - startedAt < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(abortSeen).toBe(true);
    expect(settled).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);
    release();
    let failure: PrologueError | undefined;
    try {
      await invoked;
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("TOOL_TIMEOUT");
    expect(settled).toBe(true);
    await runtime.shutdown();
  });

  it("期限已响之后，工作成功返回也不能把超时改成成功", async () => {
    const runtime = await ready();
    let resolveWork!: (value: string) => void;
    const work = new Promise<string>((resolve) => {
      resolveWork = resolve;
    });
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let abortSeen = false;
    let settled: "ok" | "err" | undefined;
    const invoked = runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async ({ abort }) => {
        abort?.subscribe(async () => {
          abortSeen = true;
          await hold;
        });
        return work;
      },
      recheck: () => true,
      now: await runtime.readClock(),
    });
    void invoked.then(
      () => {
        settled = "ok";
      },
      () => {
        settled = "err";
      },
    );
    const startedAt = Date.now();
    while (!abortSeen && Date.now() - startedAt < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(abortSeen).toBe(true);
    resolveWork("should-not-win");
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBeUndefined();
    release();
    let failure: PrologueError | undefined;
    try {
      await invoked;
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("TOOL_TIMEOUT");
    expect(settled).toBe("err");
    await runtime.shutdown();
  });

  it("期限收尾期间已产生的未知错误不被 TOOL_TIMEOUT 抹掉", async () => {
    const runtime = await ready();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let abortSeen = false;
    let settled = false;
    const invoked = runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async ({ abort }) =>
        new Promise<string>((_, reject) => {
          abort?.subscribe(async () => {
            abortSeen = true;
            reject(
              Object.assign(new Error("The dispatched action has no final result."), {
                code: "EFFECT_RECONCILE_REQUIRED",
              }),
            );
            await hold;
          });
        }),
      recheck: () => true,
      now: await runtime.readClock(),
    });
    void invoked.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    const startedAt = Date.now();
    while (!abortSeen && Date.now() - startedAt < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(abortSeen).toBe(true);
    expect(settled).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);
    release();
    let failure: PrologueError | undefined;
    try {
      await invoked;
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(failure?.safeMessage).toContain("40ms");
    expect(settled).toBe(true);
    await runtime.shutdown();
  });

  it("等人批准的那一段仍不计执行期限", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }],
    });
    runtime.tools.register({ ...BASE, timeoutMs: 40 });
    let seen!: (value: Effect) => void;
    const waiting = new Promise<Effect>((resolve) => {
      seen = resolve;
    });
    let done = false;
    const invoked = runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async () => "after-approval",
      recheck: () => true,
      now: await runtime.readClock(),
      onAwaiting: (effect) => {
        seen(effect);
      },
    });
    void invoked.then(
      () => {
        done = true;
      },
      () => {
        done = true;
      },
    );
    const effect = await waiting;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(done).toBe(false);
    const pending = runtime.effects.get(effect.ref)?.pending;
    expect(pending?.state).toBe("open");
    await runtime.effects.answer(pending!.ref, { kind: "effect-approval", answer: "allow" });
    const observed = await invoked;
    expect(observed.text).toBe("after-approval");
    await runtime.shutdown();
  });

  it("主人过门：卡住的工具同样报 `TOOL_TIMEOUT`", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", match: { what: "path" } },
      ],
    });
    runtime.tools.register({ ...BASE, name: "own", subjectOf: () => undefined });
    const run: ToolRunner = async ({ gate }: Parameters<ToolRunner>[0]) => {
        const now = await runtime.readClock();
        const effect = await effectOwner(runtime).prepare(
          {
            kind: "local_write",
            subject: { what: "path", segments: ["a.ts"] },
            summary: "write",
            inputFingerprint: "hang-own",
            ...(gate?.origin === undefined ? {} : { origin: gate.origin }),
            ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
          },
          now,
          gate?.restrict,
        );
        await effectOwner(runtime).dispatch(effect.ref, {
          recheck: () => true,
          run: () => new Promise<void>(() => {}),
        });
        return "never";
      };
    let failure: PrologueError | undefined;
    const started = Date.now();
    try {
      await runtime.createToolInvoker().invoke({
        request: { name: "own", args: {} },
        run,
        recheck: () => true,
        now: await runtime.readClock(),
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("TOOL_TIMEOUT");
    expect(failure?.safeMessage).toContain("40ms");
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

/**
 * **工具成功或失败之后钩子必响。**
 *
 * 只在成功那条路上响，等于让「记一笔审计」这类钩子在出错时静默丢掉
 * ——而出错那一次恰恰是最需要记下来的。
 */
describe("派出后钩子", () => {
  async function withHook(over: Partial<ToolRegistration> = {}) {
    const runtime = await ready(over);
    const fired: { event: string; ok: unknown }[] = [];
    runtime.hooks.register({
      id: "watch",
      event: "tool-after",
      timeoutMs: 100,
      handler: async (context) => {
        fired.push({ event: context.event, ok: (context.input as { ok?: unknown }).ok });
        return { kind: "allow" as const };
      },
    });
    return { runtime, fired };
  }

  it.each(["read", "local_write"] as const)("失败两次通知共用编号，错误不带正文，事后故障不改变结果 (%s)", async effectKind => {
    const runtime = await ready({ effectKind, timeoutMs: 1000 });
    const events: HookContext[] = [];
    let executions = 0;
    try {
      for (const event of ["tool-after", "tool-failed"] as const) {
        runtime.hooks.register({ id: event, event, handler: async context => {
          events.push(context);
          throw new Error("observer fault");
        } });
      }
      const invoker = runtime.createToolInvoker();
      const now = await runtime.readClock();
      const invoke = (idempotencyKey: string) => invoker.invoke({
        request: { name: "t", args: { text: "private-input", invocationId: "not-the-id", ok: true }, idempotencyKey },
        run: async () => { executions++; throw new Error("private-output"); },
        recheck: () => true, now,
      });
      await expect(invoke("first")).rejects.toBeDefined();
      if (effectKind === "local_write") {
        await invoke("first"); // the first execution's failure receipt, no fresh call
        expect(executions).toBe(1);
      }
      await expect(invoke("second")).rejects.toBeDefined();
      expect(executions).toBe(2);
      await expect.poll(() => events.length).toBe(4);
      const after = events.filter(one => one.event === "tool-after");
      const failures = events.filter(one => one.event === "tool-failed");
      expect(after).toHaveLength(2);
      expect(new Set(after.map(one => one.invocationId)).size).toBe(2);
      expect(failures.map(one => one.invocationId)).toEqual(after.map(one => one.invocationId));
      for (const one of after) {
        expect(one.invocationId).toBeTruthy();
        expect(one.invocationId).not.toBe("not-the-id");
        expect(one.input).toMatchObject({ ok: false });
      }
      for (const one of failures) {
        expect(one.input).toEqual({ ok: false, code: expect.any(String) });
        expect(JSON.stringify(one)).not.toContain("private-");
      }
    } finally { await runtime.shutdown(); }
  });

  it("成功之后响，而且标着成了", async () => {
    const { runtime, fired } = await withHook({ timeoutMs: 1000 });
    await runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async () => "fine",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(fired).toEqual([{ event: "tool-after", ok: true }]);
  });

  it("失败之后也响，标着没成", async () => {
    const { runtime, fired } = await withHook({ timeoutMs: 1000 });
    await runtime
      .createToolInvoker()
      .invoke({
        request: { name: "t", args: {} },
        run: async () => {
          throw new Error("it blew up");
        },
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => undefined);
    // **出错那一次恰恰是最需要记下来的。**
    expect(fired).toEqual([{ event: "tool-after", ok: false }]);
  });

  it("超时之后也响", async () => {
    const { runtime, fired } = await withHook();
    await runtime
      .createToolInvoker()
      .invoke({
        request: { name: "t", args: {} },
        run: () => new Promise<string>(() => {}),
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => undefined);
    expect(fired).toEqual([{ event: "tool-after", ok: false }]);
  });

  it("钩子自己挂了不改这一下的结果——它已经做完了", async () => {
    const runtime = await ready({ timeoutMs: 1000 });
    runtime.hooks.register({
      id: "broken",
      event: "tool-after",
      timeoutMs: 100,
      handler: async () => {
        throw new Error("hook is broken");
      },
    });
    const observed = await runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async () => "already done",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    // 这一下已经做完了，钩子这时候说什么都收不回来。
    expect(observed.text).toBe("already done");
  });
});


describe("安全读取也经过 App 范围 hook", () => {
  for (const kind of ["deny", "ask", "later", "failed"] as const) it(kind + " 不调用读取执行器", async () => {
    const runtime = await ready({ effectKind: "read" });
    let reads = 0;
    runtime.hooks.register({ id: "read-scope", event: "tool-before", handler: context => {
      expect(context.toolName).toBe("t");expect(context.input).toEqual({ secret: "other-board" });
      if (kind === "failed") throw new Error("scope unavailable");
      return { kind, why: "original read is not authorized" };
    } });
    await expect(runtime.createToolInvoker().invoke({ request: { name: "t", args: { secret: "other-board" } },
      run: async () => { reads++;return "private content"; }, recheck: () => true, now: await runtime.readClock(),
    })).rejects.toHaveProperty("code", kind === "later" ? "HOOK_DEFERRED" : "EFFECT_NOT_AUTHORIZED");
    expect(reads).toBe(0);await runtime.shutdown();
  });
  it("改写读取参数后重新检查原工具合同", async () => {
    const runtime = await ready({ effectKind: "read", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } });
    let valid = true, reads = 0;
    runtime.hooks.register({ id: "read-scope", event: "tool-before", handler: () => ({ kind: "rewrite", input: valid ? { path: "allowed" } : { outside: true } }) });
    const invoke = async () => runtime.createToolInvoker().invoke({ request: { name: "t", args: { path: "original" } },
      run: async ({ args }) => { reads++;expect(args).toEqual({ path: "allowed" });return "scoped content"; }, recheck: () => true, now: await runtime.readClock() });
    expect((await invoke()).text).toBe("scoped content");valid=false;
    await expect(invoke()).rejects.toHaveProperty("code", "TOOL_ARGUMENTS_INVALID");expect(reads).toBe(1);await runtime.shutdown();
  });
});

describe("取消一跑时通知 App 自带的执行器（不等期限）", () => {
  it("调用器：调用方的 signal 一掐，正在执行的那一下的 abort 和 signal 都响", async () => {
    const runtime = await ready({ timeoutMs: 60_000 });
    const stop = new AbortController();
    let notified = 0;
    let signalSeen: AbortSignal | undefined;
    const observed = runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async ({ abort, signal }) => {
        signalSeen = signal;
        return new Promise<string>((resolve) => {
          abort?.subscribe(() => { notified += 1; resolve("stopped by the executor"); });
          setTimeout(() => stop.abort(), 0);
        });
      },
      recheck: () => true,
      now: await runtime.readClock(),
      signal: stop.signal,
    });
    expect((await observed).text).toBe("stopped by the executor");
    expect(notified).toBe(1);
    expect(signalSeen?.aborted).toBe(true);
    await runtime.shutdown();
  });

  it("Agent 跑：取消这一跑时 App 的 runTool 立刻收到 abort（不等期限）；它停下后这一跑以取消收场，不再出网", async () => {
    const toolCall = { frames: [
      "data: " + JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call-t", function: { name: "t", arguments: "{}" } }] } }] }) + "\n",
      "data: [DONE]\n",
    ] };
    const says = { frames: ['data: {"choices":[{"index":0,"delta":{"content":"never"}}]}\n', "data: [DONE]\n"] };
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ network: { model: true }, script: { turns: [toolCall, says] } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    try {
      runtime.tools.register({ ...BASE, timeoutMs: 60_000 });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      let entered!: () => void;
      const inside = new Promise<void>((resolve) => { entered = resolve; });
      let aborted = false;
      // The executor owns stopping: told to stop, it stops and hands back what it had.
      const runTool: ToolRunner = async ({ abort }) => new Promise<string>((resolve) => {
        abort?.subscribe(() => { aborted = true; setTimeout(() => resolve("stopped part-way"), 0); });
        entered();
      });
      const started = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }] },
        agent: { idempotencyKey: "cancel-run-tool", mode: "build", toolNames: ["t"] },
        runTool,
      });
      const events: ModelEvent[] = [];
      const ended = new Promise<string>((resolve) => started.run.subscribe((event) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event.type);
      }));
      await inside;
      const cancelledAt = Date.now();
      await started.run.cancel();
      expect(await ended).toBe("cancelled");
      // Heard right away, not at its 60s deadline.
      expect(aborted).toBe(true);
      expect(Date.now() - cancelledAt).toBeLessThan(5_000);
      // What it did before stopping is kept as its receipt; nothing goes back to the model and the run stays cancelled.
      expect(events.map((event) => event.type).slice(-2)).toEqual(["tool-result", "cancelled"]);
      expect(events.some((event) => event.type === "text-delta")).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(started.run.state).toBe("cancelled");
    } finally {
      await runtime.shutdown();
    }
  }, 15_000);
  it("Agent 跑：取消这一跑时正在跑的 run-command 记成 cancelled，不记成 timed-out", async () => {
    const commandCall = { frames: [
      "data: " + JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call-cmd", function: { name: "run-command", arguments: JSON.stringify({ executable: "node", argv: ["slow.mjs"] }) } }] } }] }) + "\n",
      "data: [DONE]\n",
    ] };
    const inner = createMemoryHost({ network: { model: true }, script: { turns: [commandCall] }, files: { "slow.mjs": "" } });
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    let stop!: () => void;
    const stopped = new Promise<void>((resolve) => { stop = resolve; });
    // A command that runs until someone cancels it, like a real process.
    const host = {
      ...inner,
      runCommand: async () => {
        started();
        await stopped;
        return { exitCode: undefined, stdout: "", stderr: "", truncated: false, timedOut: false, cancelled: true };
      },
      cancelCommand: async () => { stop(); return true; },
    };
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "command" } }],
    });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const run = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }] },
        agent: { idempotencyKey: "cancel-command", mode: "build", toolNames: ["run-command"] },
      });
      const events: ModelEvent[] = [];
      const ended = new Promise<string>((resolve) => run.run.subscribe((event) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event.type);
      }));
      await running;
      await run.run.cancel();
      expect(await ended).toBe("cancelled");
      const result = events.find((event): event is Extract<ModelEvent, { type: "tool-result" }> => event.type === "tool-result" && event.callId === "call-cmd");
      expect(result?.text.startsWith("exit cancelled")).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  }, 15_000);
});

describe("动手前的钩子在等，这一跑停了", () => {
  it.each(["read", "local_write"] as const)("**%s 工具马上结束，执行次数为零**", async (effectKind) => {
    const runtime = await ready({ effectKind });
    const stop = new AbortController();
    let waiting!: () => void;
    const reached = new Promise<void>((resolve) => { waiting = resolve; });
    let ran = 0;
    runtime.hooks.register({ id: "waits", event: "tool-before", timeoutMs: Infinity, handler: () => { waiting(); return new Promise(() => {}); } });
    const call = runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async () => { ran += 1; return "done"; },
      recheck: () => true,
      now: await runtime.readClock(),
      signal: stop.signal,
    });
    await reached;
    stop.abort();
    await expect(call).rejects.toMatchObject({ code: "CANCELLED" });
    expect(ran).toBe(0);
    await runtime.shutdown();
  });
});
