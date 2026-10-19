import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createPrologueError,
  type InputQuestion,
  type PrologueError,
  type ToolRegistration,
  type ToolRunner,
} from "../src/index.js";
import { createPendingLedger } from "../src/effect-policy/core/index.js";
import { settlementFromHeld } from "../src/effect-policy/core/pending-wait.js";
import { serializeEvents, deserializeEvents } from "../src/session/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NOW = { wallTimeMs: 1_700_000_000_000, monotonicMs: 1_000 };

async function failure(run: () => unknown): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function ledger() {
  let n = 0;
  return createPendingLedger(() => `ask-${(n += 1)}`);
}

describe("Pending: 真等、持久答案、提交后才醒", () => {
  it("注册等待前已经提交的答案立刻返回，不丢", async () => {
    const l = ledger();
    const pending = await l.open({ kind: "text", why: "name?", ttlMs: 60_000 }, NOW);
    await l.answer(pending.ref, { kind: "text", text: "Ada" }, NOW);
    const settled = await l.whenSettled(pending.ref, NOW);
    expect(settled.pending.state).toBe("settled");
    expect(settled.value).toBe("Ada");
    expect(settled.authorized).toBe(false);
    expect(settled.unavailable).toBeUndefined();
  });

  it("事件处理器立刻回答不丢答案", async () => {
    const l = ledger();
    const pending = await l.open({ kind: "text", why: "color?", ttlMs: 60_000 }, NOW);
    const waiting = l.whenSettled(pending.ref, NOW);
    const outcome = await l.answer(pending.ref, { kind: "text", text: "blue" }, NOW);
    expect(outcome.authorized).toBe(false);
    expect((await waiting).value).toBe("blue");
  });

  it("种类不对、编号越界、重复答：等待零变化", async () => {
    const l = ledger();
    const pending = await l.open(
      {
        kind: "questionnaire",
        why: "pick",
        ttlMs: 60_000,
        questions: [
          {
            index: 0,
            prompt: "Which?",
            options: [
              { index: 0, label: "keep" },
              { index: 1, label: "drop" },
            ],
          },
        ],
      },
      NOW,
    );
    expect((await failure(() => l.answer(pending.ref, { kind: "text", text: "no" }, NOW))).code).toBe(
      "PENDING_KIND_MISMATCH",
    );
    expect(l.get(pending.ref)?.state).toBe("open");
    expect(
      (await failure(() =>
        l.answer(pending.ref, { kind: "questionnaire", answers: [{ question: 0, indexes: [9] }] }, NOW),
      )).code,
    ).toBe("PENDING_KIND_MISMATCH");
    expect(l.get(pending.ref)?.state).toBe("open");

    const first = l.answer(
      pending.ref,
      { kind: "questionnaire", answers: [{ question: 0, indexes: [1] }] },
      NOW,
    );
    const second = l.answer(
      pending.ref,
      { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }] },
      NOW,
    );
    const results = await Promise.allSettled([first, second]);
    const fulfilled = results.filter((one) => one.status === "fulfilled");
    const rejected = results.filter((one) => one.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const winner = fulfilled[0];
    expect(winner?.status).toBe("fulfilled");
    if (winner?.status === "fulfilled") {
      expect(winner.value.picked?.[0]?.labels).toEqual(["drop"]);
    }
    expect(l.get(pending.ref)?.state).toBe("settled");
  });

  it("存储失败不唤醒，同一笔可以重试", async () => {
    let fail = false;
    let n = 0;
    const l = createPendingLedger(
      () => `store-${(n += 1)}`,
      {
        async commit() {
          if (fail) {
            throw createPrologueError("STORAGE_CONFLICT", "required commit rejected");
          }
        },
        async loadAll() {
          return {
            effects: [],
            pendings: [],
            effectIssue: undefined,
            pendingIssue: undefined,
          };
        },
        async readPending() {
          return undefined;
        },
      },
    );
    const pending = await l.open({ kind: "text", why: "retry?", ttlMs: 60_000 }, NOW);
    let woke = false;
    const waiting = l.whenSettled(pending.ref, NOW).then((settled) => {
      woke = true;
      return settled;
    });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (l.hasLiveWaiter(pending.ref)) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    expect(l.hasLiveWaiter(pending.ref)).toBe(true);

    fail = true;
    expect(
      (await failure(() => l.answer(pending.ref, { kind: "text", text: "first" }, NOW))).code,
    ).toBe("STORAGE_CONFLICT");
    await Promise.resolve();
    expect(woke).toBe(false);
    expect(l.get(pending.ref)?.state).toBe("open");
    expect(l.hasLiveWaiter(pending.ref)).toBe(true);

    fail = false;
    const outcome = await l.answer(pending.ref, { kind: "text", text: "second" }, NOW);
    expect(outcome.value).toBe("second");
    expect((await waiting).value).toBe("second");
    expect(woke).toBe(true);
  });

  it.each(["abort", "expiry"] as const)("%s 持久失败交回错误，不伪造终态也不遗留活等待", async (trigger) => {
    let rejectCommit = false;
    const ledger = createPendingLedger(() => "failed-wait", {
      async commit() { if (rejectCommit) throw createPrologueError("STORAGE_CONFLICT", "commit rejected"); },
      async loadAll() { return { effects: [], pendings: [], effectIssue: undefined, pendingIssue: undefined }; },
      async readPending() { return undefined; },
    });
    const pending = await ledger.open({ kind: "text", why: "source?", ttlMs: trigger === "expiry" ? 25 : 60_000 }, NOW);
    const controller = new AbortController();
    const waiting = ledger.whenSettled(pending.ref, NOW, controller.signal);
    const result = waiting.then(() => "settled", error => (error as PrologueError).code);
    await new Promise<void>(resolve => setImmediate(resolve));
    rejectCommit = true;
    if (trigger === "abort") controller.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const outcome = await Promise.race([result, new Promise<string>(resolve => { timer = setTimeout(() => resolve("hung"), 150); })]);
      expect(outcome).toBe("STORAGE_CONFLICT");
      expect(ledger.get(pending.ref)?.state).toBe("open");
      expect(ledger.hasLiveWaiter(pending.ref)).toBe(false);
    } finally {
      clearTimeout(timer);
      rejectCommit = false;
      await ledger.cancel(pending.ref);
      await result;
    }
    expect(ledger.get(pending.ref)?.state).toBe("cancelled");
  });

  it("Host 期限到点结束等待，取消释放监听", async () => {
    const l = ledger();
    const pending = await l.open({ kind: "text", why: "expire?", ttlMs: 20 }, NOW);
    const waiting = l.whenSettled(pending.ref, NOW);
    const settled = await waiting;
    expect(settled.pending.state).toBe("expired");
    expect(l.hasLiveWaiter(pending.ref)).toBe(false);

    const other = await l.open({ kind: "text", why: "cancel?", ttlMs: 60_000 }, NOW);
    const controller = new AbortController();
    const cancelledWait = l.whenSettled(other.ref, NOW, controller.signal);
    controller.abort();
    expect((await cancelledWait).pending.state).toBe("cancelled");
    expect(l.hasLiveWaiter(other.ref)).toBe(false);
  });

  it("旧的已结束记录没有答案时明确不可恢复", () => {
    const settled = settlementFromHeld("old", {
      kind: "text",
      state: "settled",
      why: "legacy",
      options: [],
      questions: [],
      effectRef: undefined,
      origin: undefined,
      expiresAtMs: 1,
      deadlineWallMs: 1,
      preparedAtMs: 1,
      adjusted: undefined,
    });
    expect(settled.unavailable).toBe(true);
    expect(settled.value).toBeUndefined();
  });
});

describe("公开 Runner：真等且能取消", () => {
  async function ready() {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, rootRef: grant.ref };
  }

  it("文本提问等到提交后才把实际答案当工具结果", async () => {
    const { runtime, rootRef } = await ready();
    const invoker = runtime.createToolInvoker();
    const runner = runtime.createSystemToolRunner(rootRef);
    let question: InputQuestion | undefined;
    let resolved = false;
    const result = invoker
      .invoke({
        request: { name: "ask-user", args: { why: "What color?" } },
        run: runner,
        recheck: () => true,
        recheckInput: () => true,
        now: await runtime.readClock(),
        onAwaitingInput: (held) => {
          question = held;
        },
      })
      .then((observed) => {
        resolved = true;
        return observed;
      });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (question !== undefined) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    expect(resolved).toBe(false);
    expect(question?.kind).toBe("text");
    expect(runtime.effects.pendings.get(question!.pendingRef)?.state).toBe("open");
    expect(runtime.effects.pendings.hasLiveWaiter(question!.pendingRef)).toBe(true);
    expect(runtime.effects.openEffects()).toEqual([]);

    await runtime.effects.pendings.answer(
      question!.pendingRef,
      { kind: "text", text: "blue" },
      await runtime.readClock(),
    );
    const observed = await result;
    // 第四刀：结果多带问题编号，模型才能在处理说明里指向它；答上了的题，键叫 answered（BL-176）。
    expect(JSON.parse(observed.text)).toEqual({ kind: "text", value: "blue", answered: question!.pendingRef.id });
    await runtime.shutdown();
  });

  it("问卷从冻住选项取值；无效输入零变化", async () => {
    const { runtime, rootRef } = await ready();
    const invoker = runtime.createToolInvoker();
    const runner = runtime.createSystemToolRunner(rootRef);
    let question: InputQuestion | undefined;
    const result = invoker.invoke({
      request: {
        name: "ask-user",
        args: {
          why: "Need a few decisions.",
          questions: [
            { prompt: "Package?", options: ["model", "tool"] },
            { prompt: "Checks?", options: ["types", "tests", "lint"], multiple: true, allowOther: true },
          ],
        },
      },
      run: runner,
      recheck: () => true,
      recheckInput: () => true,
      now: await runtime.readClock(),
      onAwaitingInput: (held) => {
        question = held;
      },
    });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (question !== undefined) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    const opened = runtime.effects.pendings.get(question!.pendingRef);
    expect(opened?.kind).toBe("questionnaire");
    expect(opened?.questions).toHaveLength(2);

    const now = await runtime.readClock();
    expect(
      (
        await failure(() =>
          runtime.effects.pendings.answer(
            question!.pendingRef,
            { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }] },
            now,
          ),
        )
      ).code,
    ).toBe("PENDING_KIND_MISMATCH");
    expect(runtime.effects.pendings.get(question!.pendingRef)?.state).toBe("open");

    const outcome = await runtime.effects.pendings.answer(
      question!.pendingRef,
      {
        kind: "questionnaire",
        answers: [
          { question: 0, indexes: [1] },
          { question: 1, indexes: [0, 2], other: "live suite" },
        ],
      },
      now,
    );
    expect(outcome.authorized).toBe(false);
    expect(outcome.picked?.[0]).toEqual({ question: 0, labels: ["tool"], other: undefined });
    expect(outcome.picked?.[1]?.labels).toEqual(["types", "lint"]);
    expect(JSON.parse((await result).text)).toEqual({
      kind: "questionnaire",
      picked: outcome.picked,
      answered: outcome.pending.ref.id,
    });
    await runtime.shutdown();
  });

  it("公开调用可取消，取消后不能再答", async () => {
    const { runtime, rootRef } = await ready();
    const controller = new AbortController();
    const invoker = runtime.createToolInvoker();
    const runner = runtime.createSystemToolRunner(rootRef);
    let question: InputQuestion | undefined;
    const result = invoker.invoke({
      request: { name: "ask-user", args: { why: "stop?" } },
      run: runner,
      recheck: () => true,
      recheckInput: () => true,
      now: await runtime.readClock(),
      signal: controller.signal,
      onAwaitingInput: (held) => {
        question = held;
      },
    });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (question !== undefined) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    controller.abort();
    expect((await failure(() => result)).code).toBe("CANCELLED");
    expect(runtime.effects.pendings.get(question!.pendingRef)?.state).toBe("cancelled");
    const lateNow = await runtime.readClock();
    expect(
      (
        await failure(() =>
          runtime.effects.pendings.answer(question!.pendingRef, { kind: "text", text: "late" }, lateNow),
        )
      ).code,
    ).toBe("PENDING_ALREADY_SETTLED");
    await runtime.shutdown();
  });

  it("等人超过普通工具 timeout 仍在，因为停了执行表", async () => {
    const { runtime } = await ready();
    const registration: ToolRegistration = {
      name: "slow-wait",
      version: "1",
      description: "waits",
      parameters: { type: "object", properties: {}, additionalProperties: true },
      effectKind: "mutate-local",
      timeoutMs: 40,
      idempotency: "none",
    };
    runtime.tools.register(registration);
    const observed = await runtime.createToolInvoker().invoke({
      request: { name: "slow-wait", args: {} },
      run: async ({ waitForInput }) => {
        await waitForInput!(
          new Promise<string>((resolve) => {
            setTimeout(() => resolve("ok"), 80);
          }),
        );
        return "ok";
      },
      recheck: () => true,
      recheckInput: () => true,
      now: await runtime.readClock(),
    });
    expect(observed.text).toBe("ok");
    await runtime.shutdown();
  });

  it("deny 规则挡住 ask-user，不造虚构 Effect", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "x\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "deny", match: { what: "tool", name: "ask-user" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const now = await runtime.readClock();
    let sawApproval = false;
    let sawInput: InputQuestion | undefined;
    expect(
      (
        await failure(() =>
          runtime.createToolInvoker().invoke({
            request: { name: "ask-user", args: { why: "nope" } },
            run: runtime.createSystemToolRunner(grant.ref),
            recheck: () => true,
            recheckInput: () => true,
            now,
            onAwaiting: () => {
              sawApproval = true;
            },
            onAwaitingInput: (held) => {
              sawInput = held;
            },
          }),
        )
      ).code,
    ).toBe("EFFECT_NOT_AUTHORIZED");
    expect(sawApproval).toBe(false);
    expect(sawInput).toBeUndefined();
    expect(runtime.effects.openEffects()).toEqual([]);
    await runtime.shutdown();
  });
});

describe("AskUser 调用边界：钩子、复核、同名自定义", () => {
  async function ready(effect: "allow" | "ask" | "deny" = "allow") {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect, match: { what: "tool" as const, name: "ask-user" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, rootRef: grant.ref, asker: runtime.createSystemToolRunner(grant.ref) };
  }

  function counting(inner: ToolRunner): { run: ToolRunner; calls: () => number } {
    let calls = 0;
    const run: ToolRunner = Object.assign(
      async (input: Parameters<ToolRunner>[0]) => {
        calls += 1;
        return inner(input);
      },
      {
        ...(inner.ownedTools === undefined ? {} : { ownedTools: inner.ownedTools }),
        ...(inner.asksUser === true ? { asksUser: true as const } : {}),
      },
    );
    return { run, calls: () => calls };
  }

  async function waitFor(check: () => boolean): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const started = Date.now();
      const timer = setInterval(() => {
        if (check()) {
          clearInterval(timer);
          resolve();
          return;
        }
        if (Date.now() - started > 8_000) {
          clearInterval(timer);
          reject(new Error("timed out waiting"));
        }
      }, 5);
    });
  }

  it("内置提问者：before 钩子拒绝则零 Pending、执行器不跑", async () => {
    const { runtime, asker } = await ready();
    const counted = counting(asker);
    let hookCalls = 0;
    let question: InputQuestion | undefined;
    runtime.hooks.register({
      id: "stop-question",
      event: "tool-before",
      timeoutMs: 100,
      handler: async () => {
        hookCalls += 1;
        return { kind: "deny", why: "This tool is not permitted for the current operation." };
      },
    });
    const now = await runtime.readClock();
    const error = await failure(() =>
      runtime.createToolInvoker().invoke({
        request: { name: "ask-user", args: { why: "Choose source." } },
        run: counted.run,
        recheck: () => true,
        recheckInput: () => true,
        now,
        onAwaitingInput: (held) => {
          question = held;
        },
      }),
    );
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(hookCalls).toBe(1);
    expect(counted.calls()).toBe(0);
    expect(question).toBeUndefined();
    expect(runtime.effects.openEffects()).toEqual([]);
    await runtime.shutdown();
  });

  it("未点名的执行器同样走 before 钩子，拒绝则零执行", async () => {
    const { runtime } = await ready();
    let calls = 0;
    let hookCalls = 0;
    runtime.hooks.register({
      id: "stop-question",
      event: "tool-before",
      timeoutMs: 100,
      handler: async () => {
        hookCalls += 1;
        return { kind: "deny", why: "This tool is not permitted for the current operation." };
      },
    });
    const now = await runtime.readClock();
    const error = await failure(() =>
      runtime.createToolInvoker().invoke({
        request: { name: "ask-user", args: { why: "Choose source." } },
        run: async () => {
          calls += 1;
          return "executor was invoked";
        },
        recheck: () => true,
        recheckInput: () => true,
        now,
      }),
    );
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(hookCalls).toBe(1);
    expect(calls).toBe(0);
    await runtime.shutdown();
  });

  it("钩子改写的输入进入冻住的 Pending，答后仍是同一笔", async () => {
    const { runtime, asker } = await ready();
    runtime.hooks.register({
      id: "rewrite-why",
      event: "tool-before",
      timeoutMs: 100,
      handler: () => ({ kind: "rewrite" as const, input: { why: "Rewritten question." } }),
    });
    let question: InputQuestion | undefined;
    const result = runtime.createToolInvoker().invoke({
      request: { name: "ask-user", args: { why: "Choose source." } },
      run: asker,
      recheck: () => { throw new Error("Input is not an Effect"); },
      recheckInput: () => true,
      now: await runtime.readClock(),
      onAwaitingInput: (held) => {
        question = held;
      },
    });
    await waitFor(() => question !== undefined);
    expect(question?.why).toBe("Rewritten question.");
    const opened = runtime.effects.pendings.get(question!.pendingRef);
    expect(opened?.state).toBe("open");
    expect(opened?.why).toBe("Rewritten question.");
    expect(runtime.effects.openEffects()).toEqual([]);
    await runtime.effects.pendings.answer(
      question!.pendingRef,
      { kind: "text", text: "from-rewrite" },
      await runtime.readClock(),
    );
    expect(JSON.parse((await result).text)).toEqual({ kind: "text", value: "from-rewrite", answered: expect.any(String) });
    await runtime.shutdown();
  });

  it("未提供输入复核时零 Pending、执行器不跑，也不调用 Effect 复核", async () => {
    const { runtime, asker } = await ready();
    const counted = counting(asker);
    let questions = 0;
    const error = await failure(() => runtime.createToolInvoker().invoke({
      request: { name: "ask-user", args: { why: "Choose source." } },
      run: counted.run,
      recheck: () => { throw new Error("Input is not an Effect"); },
      now: { wallTimeMs: 1, monotonicMs: 1 },
      onAwaitingInput: () => { questions += 1; },
    }));
    expect(error.code).toBe("TOOL_UNAVAILABLE");
    expect(counted.calls()).toBe(0);
    expect(questions).toBe(0);
    expect(runtime.effects.openEffects()).toEqual([]);
    await runtime.shutdown();
  });

  it("Host 在调用前撤回：零 Pending、执行器不跑", async () => {
    const { runtime, asker } = await ready();
    const counted = counting(asker);
    let question: InputQuestion | undefined;
    const now = await runtime.readClock();
    const error = await failure(() =>
      runtime.createToolInvoker().invoke({
        request: { name: "ask-user", args: { why: "Choose source." } },
        run: counted.run,
        recheck: () => { throw new Error("Input is not an Effect"); },
        recheckInput: () => false,
        now,
        onAwaitingInput: (held) => {
          question = held;
        },
      }),
    );
    expect(error.code).toBe("POLICY_DENIED");
    expect(counted.calls()).toBe(0);
    expect(question).toBeUndefined();
    expect(runtime.effects.openEffects()).toEqual([]);
        await runtime.shutdown();
  });

  it("未点名执行器：Host 撤回同样零执行", async () => {
    const { runtime } = await ready();
    let calls = 0;
    const now = await runtime.readClock();
    const error = await failure(() =>
      runtime.createToolInvoker().invoke({
        request: { name: "ask-user", args: { why: "Choose source." } },
        run: async () => {
          calls += 1;
          return "executor was invoked";
        },
        recheck: () => false,
        now,
      }),
    );
    expect(error.code).toBe("POLICY_DENIED");
    expect(calls).toBe(0);
    await runtime.shutdown();
  });

  it("同名自定义 mutate-local 仍走审批，未批准则零执行", async () => {
    const { runtime } = await ready("ask");
    runtime.tools.register({
      name: "ask-user",
      version: "custom-1",
      description: "An application-supplied mutating tool with a conflicting name",
      parameters: {
        type: "object",
        properties: { why: { type: "string" } },
        required: ["why"],
        additionalProperties: false,
      },
      effectKind: "mutate-local",
      timeoutMs: 1000,
      idempotency: "none",
    });
    let calls = 0;
    let sawInput: InputQuestion | undefined;
    const now = await runtime.readClock();
    const error = await failure(() =>
      runtime.createToolInvoker().invoke({
        request: { name: "ask-user", args: { why: "Choose source." } },
        run: async () => {
          calls += 1;
          return "executor was invoked";
        },
        recheck: () => true,
        recheckInput: () => true,
        now,
        onAwaitingInput: (held) => {
          sawInput = held;
        },
      }),
    );
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(calls).toBe(0);
    expect(sawInput).toBeUndefined();
    await runtime.shutdown();
  });

  it("ask 规则下内置提问仍只发 awaiting-input，不造审批 Effect", async () => {
    const { runtime, asker } = await ready("ask");
    let question: InputQuestion | undefined;
    let sawApproval = false;
    const result = runtime.createToolInvoker().invoke({
      request: { name: "ask-user", args: { why: "Need a choice." } },
      run: asker,
      recheck: () => { throw new Error("Input is not an Effect"); },
      recheckInput: () => true,
      now: await runtime.readClock(),
      onAwaiting: () => {
        sawApproval = true;
      },
      onAwaitingInput: (held) => {
        question = held;
      },
    });
    await waitFor(() => question !== undefined);
    expect(sawApproval).toBe(false);
    expect(question?.kind).toBe("text");
    expect(runtime.effects.openEffects()).toEqual([]);
    await runtime.effects.pendings.answer(
      question!.pendingRef,
      { kind: "text", text: "keep-asking" },
      await runtime.readClock(),
    );
    expect(JSON.parse((await result).text)).toEqual({ kind: "text", value: "keep-asking", answered: expect.any(String) });
    await runtime.shutdown();
  });

  it("主人过门的执行器仍自己送进链，经纪人层没意见", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "x\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" as const } },
        { source: "user", effect: "allow", match: { what: "path" as const } },
      ],
    });
    runtime.tools.register({
      name: "own",
      version: "1",
      description: "owner gated",
      parameters: { type: "object", properties: {}, additionalProperties: true },
      effectKind: "mutate-local",
      timeoutMs: 1000,
      idempotency: "none",
      gate: "owner",
    });
    let gated = false;
    const run: ToolRunner = Object.assign(
      async ({ gate }: Parameters<ToolRunner>[0]) => {
        gated = gate !== undefined;
        const now = await runtime.readClock();
        const effect = await runtime.effects.prepare(
          {
            kind: "mutate-local",
            subject: { what: "path", segments: ["a.ts"] },
            summary: "write",
            inputFingerprint: `own-floor-${now.monotonicMs}`,
            ...(gate?.origin === undefined ? {} : { origin: gate.origin }),
          },
          now,
          gate?.restrict,
        );
        await runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => undefined });
        return "owned";
      },
      { ownedTools: ["own"] },
    );
    const observed = await runtime.createToolInvoker().invoke({
      request: { name: "own", args: {} },
      run,
      recheck: () => true,
      recheckInput: () => true,
      now: await runtime.readClock(),
    });
    expect(observed.text).toBe("owned");
    expect(gated).toBe(true);
    await runtime.shutdown();
  });
});

describe("awaiting-input 事件可序列化", () => {
  it("往返后仍是同一份公开契约", () => {
    const events = [
      {
        type: "awaiting-input" as const,
        pendingRef: { kind: "pending" as const, id: "p1", revision: 1 },
        kind: "text" as const,
        why: "What color?",
        origin: { session: "s1", run: "r1", character: "reviewer@1" },
      },
    ];
    const back = deserializeEvents(serializeEvents(events));
    expect(back).toEqual(events);
  });
});
