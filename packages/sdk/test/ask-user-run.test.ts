import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { type ModelEvent, type PendingAnswer, type PrologueError, type Run } from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function openaiTool(id: string, name: string, args: Record<string, unknown>) {
  return {
    frames: [
      `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":${JSON.stringify(name)},"arguments":${JSON.stringify(JSON.stringify(args))}}}]}}]}\n`,
      "data: [DONE]\n",
    ],
  };
}

function openaiSays(text: string) {
  return {
    frames: [
      `data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ],
  };
}

type AwaitingInput = Extract<ModelEvent, { type: "awaiting-input" }>;

function terminalOf(seen: readonly ModelEvent[]): ModelEvent | undefined {
  return seen.find(
    (one) =>
      one.type === "completed" ||
      one.type === "failed" ||
      one.type === "cancelled" ||
      one.type === "tripped",
  );
}

async function failure(run: () => unknown): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function waitUntil(check: () => boolean, ms = 8_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (check()) {
        clearInterval(timer);
        resolve();
        return;
      }
      if (Date.now() - start > ms) {
        clearInterval(timer);
        reject(new Error("timed out waiting"));
      }
    }, 5);
  });
}

async function boot(
  script: { readonly turns: readonly { readonly frames: readonly string[] }[] },
  extra?: {
    readonly character?: boolean;
    readonly inputWaitTtlMs?: number;
    readonly ephemeral?: boolean;
    readonly storageGuard?: Parameters<typeof openForInspection>[0]["storageGuard"];
    readonly host?: ReturnType<typeof createMemoryHost>;
    readonly probe?: MemoryHostPrepareProbe;
    readonly mode?: "build" | "plan";
    readonly toolNames?: readonly string[];
  },
) {
  const probe = extra?.probe ?? {};
  const host =
    extra?.host ??
    createMemoryHost(
      {
        network: { model: true },
        script,
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    );
  const runtime = await openForInspection({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    ...(extra?.storageGuard && { storageGuard: extra.storageGuard }),
    ...(extra?.inputWaitTtlMs === undefined
      ? {}
      : { config: { tool: { inputWaitTtlMs: extra.inputWaitTtlMs } } }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const characterRef = extra?.character
    ? (() => {
        const ref = runtime.characters.create({
          id: "reviewer",
          name: "Reviewer",
          role: "asks the person",
          tools: ["ask-user"],
        }).ref;
        return ref;
      })()
    : undefined;
  const session = await runtime.sessions.create(extra?.ephemeral ? { ephemeral: true } : {});
  const seen: ModelEvent[] = [];
  let capturedRun: Run | undefined;
  const started = runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "ask me" }],
    },
    agent: {
      idempotencyKey: `ask-${Math.random()}`,
      mode: extra?.mode ?? "build",
      toolNames: [...(extra?.toolNames ?? ["ask-user"])],
      ...(characterRef === undefined ? {} : { characterRef }),
    },
  });
  const awaiting = new Promise<AwaitingInput>((resolve, reject) => {
    void started.then(
      ({ run }) => {
        capturedRun = run;
        run.subscribe((event) => {
          seen.push(event);
          if (event.type === "awaiting-input") {
            resolve(event);
          }
        });
      },
      reject,
    );
  });
  return { runtime, host, probe, seen, awaiting, session, started, run: () => capturedRun };
}

describe("一跑结束，它留下的等待跟着关", () => {
  it("没人在等的离开计划确认与代码替它开的审批：跑完就关，晚到的「允许」什么都不授权、零派出", async () => {
    const { runtime, seen, awaiting, run } = await boot(
      { turns: [openaiTool("c0", "leave-plan", {}), openaiTool("c1", "ask-user", { why: "Go on?" }), openaiSays("done")] },
      { mode: "plan", toolNames: ["leave-plan", "ask-user"] },
    );
    const event = await awaiting;
    const runId = run()!.ref.id;
    const leave = (await runtime.restorePendings()).find((one) => one.kind === "confirmation" && one.origin?.run === runId);
    expect(leave?.state).toBe("open");
    expect(runtime.effects.pendings.hasLiveWaiter(leave!.ref)).toBe(false);
    // 代码在这一跑里替它开的一笔审批（像脚本或配方步骤留下的那样），没有活的等待者。
    const inner = await effectOwner(runtime).prepare(
      {
        kind: "local_write",
        subject: { what: "tool", name: "inner-step", input: "{}" },
        summary: "inner step",
        inputFingerprint: "inner-step",
        origin: { session: event.origin!.session!, run: runId },
      },
      await runtime.readClock(),
      "ask",
    );
    expect(inner.state).toBe("awaiting-approval");

    await runtime.effects.answer(event.pendingRef, { kind: "text", text: "yes" });
    await waitUntil(() => terminalOf(seen) !== undefined);
    await waitUntil(() => runtime.effects.pendings.get(inner.pending!.ref)?.state === "cancelled");
    expect(runtime.effects.pendings.get(leave!.ref)?.state).toBe("cancelled");
    expect(runtime.effects.get(inner.ref)?.state).toBe("cancelled");

    const at = await runtime.readClock();
    const late = await failure(() => runtime.effects.answer(inner.pending!.ref, { kind: "effect-approval", answer: "allow" }));
    expect(late.code).toBe("PENDING_ALREADY_SETTLED");
    let writes = 0;
    const refused = await failure(() => effectOwner(runtime).dispatch(inner.ref, { recheck: () => true, run: async () => void (writes += 1) }));
    expect(refused.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(writes).toBe(0);
    await runtime.shutdown();
  });
});

describe("AskUser：同一 Run 真停真续", () => {
  it("收到输入事件后模型调用数不变，答后同一 Run 的下一请求包含实际答案", async () => {
    const { runtime, probe, seen, awaiting } = await boot({
      turns: [openaiTool("c1", "ask-user", { why: "What color?" }), openaiSays("got blue")],
    });
    const event = await awaiting;
    expect(event.type).toBe("awaiting-input");
    expect(event.kind).toBe("text");
    expect(event.why).toBe("What color?");
    expect(event.origin?.session).toEqual(expect.any(String));
    expect(event.origin?.run).toEqual(expect.any(String));
    expect(seen.some((one) => one.type === "awaiting-approval")).toBe(false);
    expect(seen.some((one) => one.type === "tool-result")).toBe(false);
    expect(terminalOf(seen)).toBeUndefined();
    expect(probe.prepareCount).toBe(1);

    await runtime.effects.answer(event.pendingRef, { kind: "text", text: "blue" });
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(2);
    const result = seen.find((one) => one.type === "tool-result");
    expect(result && "text" in result ? result.text : undefined).toContain("blue");
    await runtime.shutdown();
  });

  it("选项写成 { label, description } 时取 label；写不出 label 的才拒，并给出写法", async () => {
    const { runtime, seen, awaiting } = await boot({
      turns: [openaiTool("c1", "ask-user", { why: "改名吗？", questions: [{ prompt: "现在改名？", options: [{ label: "现在改", description: "别的会话要跟着改" }, { label: "先不改" }] }] }), openaiSays("ok")],
    });
    const event = await awaiting;
    expect(event.kind).toBe("questionnaire");
    await runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }] });
    await waitUntil(() => terminalOf(seen) !== undefined);
    const answered = seen.find((one) => one.type === "tool-result");
    expect(answered && "text" in answered ? answered.text : "").toContain("现在改");
    await runtime.shutdown();
    const refused = await boot({
      turns: [openaiTool("c1", "ask-user", { why: "?", questions: [{ prompt: "?", options: [{ weight: 1 }] }] }), openaiSays("ok")],
    });
    await waitUntil(() => refused.seen.some((one) => one.type === "tool-result"));
    const result = refused.seen.find((one) => one.type === "tool-result");
    expect(result && "text" in result ? result.text : "").toContain('like "options": [');
    await refused.runtime.shutdown();
  });

  // 模型把 `"pending": <id>` 照字面读成「还在等」，拿到答案也不往下做（Molis 评测 8 跑有 3 跑）。
  const ANSWERED: Readonly<Record<"text" | "questionnaire", {
    readonly args: Record<string, unknown>;
    readonly answer: PendingAnswer;
    readonly result: Record<string, unknown>;
  }>> = {
    text: { args: { why: "What color?" }, answer: { kind: "text", text: "blue" }, result: { kind: "text", value: "blue" } },
    questionnaire: {
      args: { why: "Rename?", questions: [{ prompt: "Rename now?", options: ["Now", "Later"] }] },
      answer: { kind: "questionnaire", answers: [{ question: 0, indexes: [1] }] },
      result: { kind: "questionnaire", picked: [{ question: 0, labels: ["Later"] }] },
    },
  };
  it.each(["text", "questionnaire"] as const)("答上了的 %s 题：模型下一请求里的结果用 answered 带题号，没有 pending 这个键", async (kind) => {
    const { args, answer, result } = ANSWERED[kind];
    const { runtime, probe, seen, awaiting } = await boot({ turns: [openaiTool("c1", "ask-user", args), openaiSays("ok")] });
    const event = await awaiting;
    await runtime.effects.answer(event.pendingRef, answer);
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("completed");
    const body = JSON.parse(probe.bodyText ?? "{}") as { messages: { role: string; tool_call_id?: string; content?: unknown }[] };
    const content = body.messages.find((message) => message.role === "tool" && message.tool_call_id === "c1")?.content;
    const read = JSON.parse(typeof content === "string" ? content : "{}") as Record<string, unknown>;
    expect(read).toEqual({ ...result, answered: event.pendingRef.id });
    expect(read).not.toHaveProperty("pending");
    await runtime.shutdown();
  });

  it("事件内立即回答不丢失，普通答案不授权 Effect", async () => {
    const { runtime, probe, seen, awaiting } = await boot({
      turns: [openaiTool("c1", "ask-user", { why: "now?" }), openaiSays("ok")],
    });
    const event = await awaiting;
    const outcome = await runtime.effects.answer(event.pendingRef, { kind: "text", text: "immediate" });
    expect(outcome.authorized).toBe(false);
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("completed");
    const result = seen.find((one) => one.type === "tool-result");
    expect(result && "text" in result ? result.text : undefined).toContain("immediate");
    expect(probe.prepareCount).toBe(2);
    await runtime.shutdown();
  });

  it("订阅回调里立刻回答也不丢", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      {
        network: { model: true },
        script: { turns: [openaiTool("c1", "ask-user", { why: "sync?" }), openaiSays("ok")] },
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    );
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "ask" }],
      },
      agent: { idempotencyKey: `imm-${Math.random()}`, mode: "build", toolNames: ["ask-user"] },
    });
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "awaiting-input") {
        void runtime.readClock().then((now) =>
          runtime.effects.answer(event.pendingRef, { kind: "text", text: "sync" }),
        );
      }
    });
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(2);
    await runtime.shutdown();
  });

  it("两个并行 Run 互不答错，取消一条不影响另一条", async () => {
    const script = {
      turns: [openaiTool("c1", "ask-user", { why: "one?" }), openaiSays("done")],
    };
    const first = await boot(script);
    const second = await boot(script);
    const a = await first.awaiting;
    const b = await second.awaiting;
    expect(a.pendingRef.id).not.toBe(b.pendingRef.id);
    expect(a.origin?.run).not.toBe(b.origin?.run);

    await first.runtime.effects.answer(a.pendingRef, { kind: "text", text: "A" });
    await waitUntil(() => terminalOf(first.seen) !== undefined);
    expect(terminalOf(first.seen)?.type).toBe("completed");
    expect(terminalOf(second.seen)).toBeUndefined();
    expect(second.probe.prepareCount).toBe(1);

    await effectOwner(second.runtime).pendings.cancel(b.pendingRef);
    await waitUntil(() => terminalOf(second.seen) !== undefined);
    expect(second.probe.prepareCount).toBeGreaterThanOrEqual(1);
    expect(terminalOf(first.seen)?.type).toBe("completed");
    await first.runtime.shutdown();
    await second.runtime.shutdown();
  });

  it("Stop 结束等待，迟到答复不能复活，恰好一个终态", async () => {
    const { runtime, probe, seen, awaiting, run } = await boot({
      turns: [openaiTool("c1", "ask-user", { why: "stop?" }), openaiSays("should not")],
    });
    const event = await awaiting;
    const live = run();
    expect(live).toBeDefined();
    await live!.cancel();
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("cancelled");
    expect(probe.prepareCount).toBe(1);
    expect(seen.filter((one) => one.type === "cancelled")).toHaveLength(1);
    const lateNow = await runtime.readClock();
    expect(
      (
        await failure(() =>
          runtime.effects.answer(event.pendingRef, { kind: "text", text: "late" }),
        )
      ).code,
    ).toBe("PENDING_ALREADY_SETTLED");
    expect(probe.prepareCount).toBe(1);
    await runtime.shutdown();
  });

  it("问题自己的期限到点结束", async () => {
    const { runtime, seen, awaiting } = await boot(
      { turns: [openaiTool("c1", "ask-user", { why: "expire?" }), openaiSays("late")] },
      { inputWaitTtlMs: 40 },
    );
    const event = await awaiting;
    await waitUntil(() => runtime.effects.pendings.get(event.pendingRef)?.state === "expired", 4_000);
    await waitUntil(() => terminalOf(seen) !== undefined);
    const result = seen.find((one) => one.type === "tool-result");
    expect(result && "text" in result ? result.text : "").toContain("PENDING_EXPIRED");
    await runtime.shutdown();
  });

  it("实际来源带 Session/Run/Character", async () => {
    const { runtime, awaiting } = await boot(
      { turns: [openaiTool("c1", "ask-user", { why: "who?" }), openaiSays("ok")] },
      { character: true },
    );
    const event = await awaiting;
    expect(event.origin?.character).toBe("reviewer");
    expect(event.origin?.session).toEqual(expect.any(String));
    expect(event.origin?.run).toEqual(expect.any(String));
    await waitUntil(() => runtime.effects.pendings.hasLiveWaiter(event.pendingRef));
    await runtime.effects.answer(event.pendingRef, { kind: "text", text: "ok" });
    await runtime.shutdown();
  });

  it("重启：原期限不刷新，已结束不复活，无自动重放，无活执行者可分辨", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      {
        network: { model: true },
        script: { turns: [openaiTool("c1", "ask-user", { why: "restart?" }), openaiSays("nope")] },
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    );
    const first = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const now = await first.readClock();
    const opened = await effectOwner(first).pendings.open(
      {
        kind: "text",
        why: "orphaned question",
        ttlMs: 10 * 60 * 1000,
        origin: { session: "s-1", run: "r-1" },
      },
      now,
    );
    expect(first.effects.pendings.hasLiveWaiter(opened.ref)).toBe(false);
    const answered = await effectOwner(first).pendings.open(
      { kind: "text", why: "already answered", ttlMs: 10 * 60 * 1000 },
      now,
    );
    await first.effects.answer(answered.ref, { kind: "text", text: "done" });
    const firstPrepare = probe.prepareCount ?? 0;
    await first.shutdown();

    const second = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const back = await second.restorePendings();
    expect(back.map((one) => one.ref.id)).toContain(opened.ref.id);
    expect(back.map((one) => one.ref.id)).not.toContain(answered.ref.id);
    expect(second.effects.pendings.get(opened.ref)?.state).toBe("open");
    expect(second.effects.pendings.hasLiveWaiter(opened.ref)).toBe(false);
    expect(second.effects.pendings.get(answered.ref)).toBeUndefined();
    expect(probe.prepareCount ?? 0).toBe(firstPrepare);
    await second.shutdown();
  });
});

it("回答停放的问题后，续跑的动态读仍能按参数决定并发", async () => {
  const first = await boot({ turns: [
    openaiTool("ask", "ask-user", { why: "Which color?" }),
    openaiTool("check", "lookup", { color: "blue" }), openaiSays("done"),
  ] });
  const session = first.session.ref;
  const run = (await first.started).run.ref;
  const pending = (await first.awaiting).pendingRef;
  await first.runtime.shutdown();
  const runtime = await openForInspection({ app: APP, host: first.host, preset: "local-agent", network: { model: true } });
  try {
    const view = (await runtime.sessions.inspectRecovery(session)).runs.find(r => r.ref.id === run.id)!;
    const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("test") } })).ref;
    const checked: unknown[] = [];
    const result = await runtime.answerAndContinue({
      session, run, pending, expectedVersion: view.version, answer: { kind: "text", text: "blue" },
      resume: {
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1", model: "m", credentialRef },
        agent: { mode: "plan", idempotencyKey: "resume-read", toolNames: ["lookup"] },
        tools: [{
          registration: { name: "lookup", effectKind: "read", description: "look up color", parameters: { type: "object" },
            timeoutMs: 1000, concurrentRead: args => { checked.push(args.color); return true; } },
          run: async ({ args }) => "found " + String(args.color),
        }],
      },
    });
    if (result.status !== "continued") throw Error("Expected a new run, got " + result.status);
    const seen: ModelEvent[] = [];
    result.started.run.subscribe(event => seen.push(event));
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("completed");
    expect(checked).toEqual(["blue"]);
    expect(first.probe.bodies?.at(-1)).toContain("found blue");
  } finally { await runtime.shutdown(); }
});

it.each(["text", "questionnaire"] as const)("answers a live %s in the same run with no duplicate input", async kind => {
  const { runtime, session, started, awaiting, probe, seen } = await boot({
    turns: [openaiTool("question", "ask-user", { why: "What color?",
      ...(kind === "questionnaire" && { questions: [{ prompt: "Color?", options: ["blue", "red"] }] }) }), openaiSays("ok")],
  });
  try {
    const { run } = await started;
    const { pendingRef } = await awaiting;
    const answer = kind === "text" ? { kind, text: "blue" } as const :
      { kind, answers: [{ question: 0, indexes: [0] }] } as const;
    const input = { session: session.ref, run: run.ref, pending: pendingRef, answer };
    const wrong = await runtime.sessions.create();
    await expect(runtime.answerAndContinue({ ...input, session: wrong.ref })).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    await expect(runtime.answerAndContinue({ ...input, assertCurrent: () => { throw Error("withdrawn"); } })).rejects.toThrow();
    expect(runtime.effects.pendings.get(pendingRef)?.state).toBe("open");
    expect(await runtime.answerAndContinue(input)).toEqual({ status: "delivered" });
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("completed");
    expect(await runtime.answerAndContinue(input)).toEqual({ status: "already-answered" });
    expect(probe.prepareCount).toBe(2);
    expect(probe.bodies!.at(-1)).toContain("blue");
    expect((await session.inputQueue()).queued).toEqual([]);
  } finally { await runtime.shutdown(); }
});

it.each([true, false])("rechecks the live answer before dispatch, ephemeral=%s", async ephemeral => {
  let armed = false, allowed = true;
  const { runtime, session, started, awaiting, probe, seen } = await boot({
    turns: [openaiTool("question", "ask-user", { why: "Which color?" }), openaiSays("ok")],
  }, { ephemeral, storageGuard: { beforeWrite: async ({ entries }) => {
    if (armed && entries.some(e => e.kind === "pendings")) { armed = false; allowed = false; }
  } } });
  try {
    const { run } = await started;
    const { pendingRef } = await awaiting;
    const input = { session: session.ref, run: run.ref, pending: pendingRef, answer: { kind: "text", text: "blue" } as const,
      assertCurrent: () => { if (!allowed) throw Error("revoked"); } };
    if (!ephemeral) {
      armed = true;
      await expect(runtime.answerAndContinue(input)).rejects.toThrow("revoked");
      expect(allowed).toBe(false);
      expect(runtime.effects.pendings.get(pendingRef)?.state).toBe("open");
      expect(probe.prepareCount).toBe(1);
      allowed = true;
    }
    expect(await runtime.answerAndContinue(input)).toEqual({ status: "delivered" });
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("completed");
    expect(await runtime.answerAndContinue(input)).toEqual({ status: "already-answered" });
    expect(probe.prepareCount).toBe(2);
  } finally { await runtime.shutdown(); }
});

it("cancelling the live Run during the answer write guard prevents delivery", async () => {
  let cancel: (() => void) | undefined;
  const { runtime, session, started, awaiting, probe, seen } = await boot({
    turns: [openaiTool("question", "ask-user", { why: "Which color?" }), openaiSays("unreachable")],
  }, { storageGuard: { beforeWrite: async ({ entries }) => {
    if (entries.some(entry => entry.kind === "pendings")) cancel?.();
  } } });
  try {
    const { run } = await started;
    const { pendingRef } = await awaiting;
    cancel = () => { cancel = undefined; void run.cancel(); };
    await expect(runtime.answerAndContinue({ session: session.ref, run: run.ref, pending: pendingRef,
      answer: { kind: "text", text: "blue" } })).rejects.toMatchObject({ code: "RUN_NOT_RUNNING" });
    await waitUntil(() => terminalOf(seen) !== undefined);
    expect(terminalOf(seen)?.type).toBe("cancelled");
    expect(runtime.effects.pendings.get(pendingRef)?.state).toBe("cancelled");
    expect(probe.prepareCount).toBe(1);
  } finally { await runtime.shutdown(); }
});
