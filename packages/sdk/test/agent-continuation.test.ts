import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type PrologueError,
  type Run,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
  type MemoryHostScript,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function says(text: string) {
  return {
    frames: [
      `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ],
  };
}

function dialogue(body: string | undefined): { role: string; content: string }[] {
  if (body === undefined) {
    return [];
  }
  const parsed = JSON.parse(body) as { messages?: { role?: unknown; content?: unknown }[] };
  const out: { role: string; content: string }[] = [];
  for (const message of parsed.messages ?? []) {
    if (message.role === "user" || message.role === "assistant") {
      out.push({
        role: message.role,
        content: typeof message.content === "string" ? message.content : "",
      });
    }
  }
  return out;
}

function spoken(body: string | undefined): { role: string; content: string }[] {
  return dialogue(body).filter((row) => !row.content.startsWith("[historical "));
}

function historicalFacts(body: string | undefined): {
  source: string;
  origin: string;
  fact: Record<string, unknown>;
}[] {
  const out: { source: string; origin: string; fact: Record<string, unknown> }[] = [];
  for (const row of dialogue(body)) {
    const match = /^\[historical (\S+) (\S+)\]\n([\s\S]*)$/.exec(row.content);
    if (match === null || match[1] === undefined || match[2] === undefined || match[3] === undefined) {
      continue;
    }
    out.push({
      source: match[1],
      origin: match[2],
      fact: JSON.parse(match[3]) as Record<string, unknown>,
    });
  }
  return out;
}

function nativeHistoryTools(body: string | undefined): boolean {
  if (body === undefined) {
    return false;
  }
  const parsed = JSON.parse(body) as {
    messages?: { role?: unknown; tool_calls?: unknown; content?: unknown }[];
  };
  for (const message of parsed.messages ?? []) {
    if (message.role === "tool" || message.tool_calls !== undefined) {
      return true;
    }
    if (!Array.isArray(message.content)) {
      continue;
    }
    for (const block of message.content) {
      const type = (block as { type?: unknown }).type;
      if (type === "tool_use" || type === "tool_result") {
        return true;
      }
    }
  }
  return false;
}

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

function isUserPrompt(
  event: ModelEvent,
): event is Extract<ModelEvent, { type: "prompt" }> & { readonly role: "user" } {
  return event.type === "prompt" && event.role === "user";
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function startOf(credentialRef: { kind: "credential"; id: string; revision: number }, text: string) {
  return {
    protocol: "openai-compatible" as const,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "m",
    credentialRef,
    messages: [{ role: "user" as const, text }],
  };
}

async function ready(
  turns: readonly { frames: readonly string[] }[],
  probe: MemoryHostPrepareProbe = {},
  extra?: MemoryHostScript,
) {
  const host = createMemoryHost(
    {
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })), ...extra },
      files: { "a.ts": "export const a = 1;\n" },
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
  });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  return { host, runtime, credentialRef: written.ref, grant, session, probe };
}

describe("显式 history: session 续聊", () => {
  it("连续三轮请求保留独立 user/assistant 顺序，新 prompt 只记本轮，不倍增前文", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, credentialRef, grant, session } = await ready(
      [says("TOKEN-BETA"), says("TOKEN-DELTA"), says("TOKEN-ZETA")],
      probe,
    );
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-ALPHA"),
      agent: { idempotencyKey: "cont-1", mode: "plan" },
    });
    const firstEvents: ModelEvent[] = [];
    first.run.subscribe((event) => firstEvents.push(event));
    expect((await terminal(first.run)).type).toBe("completed");

    const secondEvents: ModelEvent[] = [];
    const second = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-GAMMA"),
      agent: { idempotencyKey: "cont-2", mode: "plan" },
      history: "session",
    });
    second.run.subscribe((event) => secondEvents.push(event));
    expect((await terminal(second.run)).type).toBe("completed");

    const thirdEvents: ModelEvent[] = [];
    const third = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-EPSILON"),
      agent: { idempotencyKey: "cont-3", mode: "plan" },
      history: "session",
    });
    third.run.subscribe((event) => thirdEvents.push(event));
    expect((await terminal(third.run)).type).toBe("completed");

    const bodies = probe.bodies ?? [];
    expect(bodies).toHaveLength(3);
    expect(spoken(bodies[0])).toEqual([{ role: "user", content: "TOKEN-ALPHA" }]);
    expect(spoken(bodies[1])).toEqual([
      { role: "user", content: "TOKEN-ALPHA" },
      { role: "assistant", content: "TOKEN-BETA" },
      { role: "user", content: "TOKEN-GAMMA" },
    ]);
    expect(spoken(bodies[2])).toEqual([
      { role: "user", content: "TOKEN-ALPHA" },
      { role: "assistant", content: "TOKEN-BETA" },
      { role: "user", content: "TOKEN-GAMMA" },
      { role: "assistant", content: "TOKEN-DELTA" },
      { role: "user", content: "TOKEN-EPSILON" },
    ]);
    expect(historicalFacts(bodies[1]).map((one) => one.fact)).toEqual([
      { kind: "run-terminal", state: "completed" },
    ]);
    expect(historicalFacts(bodies[2]).map((one) => one.fact)).toEqual([
      { kind: "run-terminal", state: "completed" },
      { kind: "run-terminal", state: "completed" },
    ]);
    expect(bodies[2]?.split("TOKEN-ALPHA").length).toBe(2);

    const secondPrompts = secondEvents.filter(isUserPrompt);
    expect(secondPrompts.map((event) => event.text)).toEqual(["TOKEN-GAMMA"]);
    const thirdPrompts = thirdEvents.filter(isUserPrompt);
    expect(thirdPrompts.map((event) => event.text)).toEqual(["TOKEN-EPSILON"]);
    expect(
      second.pack.conversation
        .filter((one) => one.source === "user" || one.source === "assistant")
        .map((one) => ({ role: one.role, text: one.text })),
    ).toEqual([
      { role: "user", text: "TOKEN-ALPHA" },
      { role: "assistant", text: "TOKEN-BETA" },
    ]);
    expect(second.pack.conversation.some((one) => one.source === "runtime")).toBe(true);
    expect(second.pack.conversation[0]?.origin.startsWith("run:")).toBe(true);
  });

  it("未设置 history 时仍是独立起跑，第二轮不含 TOKEN-ALPHA", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, credentialRef, grant, session } = await ready(
      [says("TOKEN-BETA"), says("TOKEN-DELTA")],
      probe,
    );
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-ALPHA"),
      agent: { idempotencyKey: "legacy-1", mode: "plan" },
    });
    await terminal(first.run);
    const second = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-GAMMA"),
      agent: { idempotencyKey: "legacy-2", mode: "plan" },
    });
    await terminal(second.run);
    const bodies = probe.bodies ?? [];
    expect(dialogue(bodies[1]).some((one) => one.content.includes("TOKEN-ALPHA"))).toBe(false);
    expect(dialogue(bodies[1]).some((one) => one.content.includes("TOKEN-BETA"))).toBe(false);
    expect(dialogue(bodies[1])).toEqual([{ role: "user", content: "TOKEN-GAMMA" }]);
  });

  it("只把 assistant 塞进 start.messages 仍会被摊成 user，不能代替显式续聊", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, credentialRef, grant, session } = await ready([says("TOKEN-DELTA")], probe);
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef,
        messages: [
          { role: "user", text: "TOKEN-ALPHA" },
          { role: "assistant", text: "TOKEN-BETA" },
          { role: "user", text: "TOKEN-GAMMA" },
        ],
      },
      agent: { idempotencyKey: "flat-1", mode: "plan" },
    });
    await terminal(run);
    const roles = dialogue(probe.bodyText).map((one) => one.role);
    expect(roles.every((role) => role === "user")).toBe(true);
    expect(roles).not.toContain("assistant");
  });

  it("历史工具不重放：续聊请求没有 tool 角色，新 prompt 也不复制旧工具事件", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, credentialRef, grant, session } = await ready(
      [
        {
          frames: [
            'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
            "data: [DONE]\n",
          ],
        },
        says("TOKEN-BETA"),
        says("TOKEN-DELTA"),
      ],
      probe,
    );
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-ALPHA"),
      agent: { idempotencyKey: "tool-1", mode: "plan" },
    });
    const firstEvents: ModelEvent[] = [];
    first.run.subscribe((event) => firstEvents.push(event));
    await terminal(first.run);
    expect(firstEvents.some((event) => event.type === "tool-call")).toBe(true);

    const secondEvents: ModelEvent[] = [];
    const second = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-GAMMA"),
      agent: { idempotencyKey: "tool-2", mode: "plan" },
      history: "session",
    });
    second.run.subscribe((event) => secondEvents.push(event));
    await terminal(second.run);

    expect(nativeHistoryTools(probe.bodies?.[2])).toBe(false);
    expect(spoken(probe.bodies?.[2])).toEqual([
      { role: "user", content: "TOKEN-ALPHA" },
      { role: "assistant", content: "TOKEN-BETA" },
      { role: "user", content: "TOKEN-GAMMA" },
    ]);
    const facts = historicalFacts(probe.bodies?.[2]);
    expect(facts.some((one) => one.source === "context-data" && one.fact.kind === "tool-call" && one.fact.name === "read" && one.fact.callId === "c1")).toBe(true);
    expect(facts.some((one) => one.source === "tool-result" && one.fact.kind === "tool-result" && one.fact.callId === "c1")).toBe(true);
    expect(facts.some((one) => one.fact.kind === "run-terminal" && one.fact.state === "completed")).toBe(true);
    expect(secondEvents.filter(isUserPrompt).map((event) => event.text)).toEqual(["TOKEN-GAMMA"]);
    expect(secondEvents.filter((event) => event.type === "tool-call")).toEqual([]);
    expect(secondEvents.filter((event) => event.type === "tool-result")).toEqual([]);
  });

  it("历史放不进窗口就预算失败，第二轮出网为零", async () => {
    /*
     * **两个数都不是随手写的，别往小了改。**
     *
     * 窗口两处用**同一个**，这一条才说得成那句话：*同一个窗口下，带历史
     * 的过不去，不带历史的过得去*。两处用不同的数，它就退化成「小窗口会
     * 失败、大窗口不会」——那什么也没测。
     *
     * 两个数都**留了大余量**，这是刻意的。
     *
     * 窗口要大过「一次光秃秃的 plan 跑」的下限：**工具清单是必需项**，
     * 三十来个系统工具的 schema 自己就要五千上下。第一版写的是 80，于是
     * 不带历史那一半永远过不去——而那跟历史一点关系都没有。
     *
     * 后来写 6000 也不够：**闭集里一加工具，这个下限就往上抬**，加
     * `generate-image` 那一刀就把它顶破了。所以现在取 20000，离下限远
     * 得足够让下一次加工具不会再把这条用例弄红。
     *
     * 历史那 400000 个字符同理：它得**远远**塞不进 20000。
     */
    const probe: MemoryHostPrepareProbe = {};
    const long = `TOKEN-BETA-${"x".repeat(400_000)}`;
    const { runtime, credentialRef, grant, session } = await ready([says(long), says("nope")], probe);
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-ALPHA"),
      agent: { idempotencyKey: "budget-1", mode: "plan" },
    });
    await terminal(first.run);
    const prepared = probe.prepareCount ?? 0;
    const error = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: startOf(credentialRef, "TOKEN-GAMMA"),
        agent: { idempotencyKey: "budget-2", mode: "plan" },
        history: "session",
        context: { windowTokens: 20_000 },
      }),
    );
    expect(error.code).toBe("CONTEXT_BUDGET_EXCEEDED");
    expect(probe.prepareCount ?? 0).toBe(prepared);

    const legacy = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-GAMMA"),
      agent: { idempotencyKey: "budget-legacy", mode: "plan" },
      context: { windowTokens: 20_000 },
    });
    await terminal(legacy.run);
    expect(probe.prepareCount ?? 0).toBe(prepared + 1);
    expect(dialogue(probe.bodyText)).toEqual([{ role: "user", content: "TOKEN-GAMMA" }]);
  });

  it("终态提交中续聊会等待，完成通知后不丢轮", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { host, runtime, credentialRef, grant, session } = await ready(
      [says("TOKEN-BETA"), says("TOKEN-DELTA")],
      probe,
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const atTerminalCommit = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const original = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => {
      if ((String(input.kind).endsWith("~runs") || input.kind === "runs") && input.secureBody !== undefined) {
        const parsed = JSON.parse(new TextDecoder().decode(input.secureBody)) as { events?: { type: string }[] };
        if (parsed.events?.some((event) => event.type === "completed")) {
          entered();
          await held;
        }
      }
      return original(input);
    };
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(credentialRef, "TOKEN-ALPHA"),
      agent: { idempotencyKey: "wait-1", mode: "plan" },
    });
    try {
      await atTerminalCommit;
      let notified = false;
      first.run.subscribe((event) => {
        if (event.type === "completed") notified = true;
      });
      const secondP = runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: startOf(credentialRef, "TOKEN-GAMMA"),
        agent: { idempotencyKey: "wait-2", mode: "plan" },
        history: "session",
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(notified).toBe(false);
      expect(probe.prepareCount ?? 0).toBe(1);
      release();
      await terminal(first.run);
      const second = await secondP;
      await terminal(second.run);
      expect(notified).toBe(true);
      expect(spoken(probe.bodies?.[1])).toEqual([
        { role: "user", content: "TOKEN-ALPHA" },
        { role: "assistant", content: "TOKEN-BETA" },
        { role: "user", content: "TOKEN-GAMMA" },
      ]);
    } finally {
      release();
      await runtime.shutdown();
    }
  });

  it("失败轮的部分答案进入下一轮历史，终态仍是失败", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      {
        script: {
          fail: { code: "MODEL_HTTP_ERROR", message: "provider failed" },
          failTimes: 1,
          failAfterFrames: 1,
          frames: ['data: {"choices":[{"index":0,"delta":{"content":"PARTIAL-OMEGA"}}]}\n'],
          turns: [says("TOKEN-DELTA")],
        },
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    );
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    const written = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(written.ref, "TOKEN-FAIL"),
      agent: { idempotencyKey: "partial-1", mode: "plan" },
    });
    expect((await terminal(first.run)).type).toBe("failed");
    const conversation = await session.conversation();
    expect(conversation.turns[0]?.state).toBe("failed");
    expect(conversation.turns[0]?.assistant).toBe("PARTIAL-OMEGA");
    const second = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: startOf(written.ref, "TOKEN-GAMMA"),
      agent: { idempotencyKey: "partial-2", mode: "plan" },
      history: "session",
    });
    await terminal(second.run);
    expect(spoken(probe.bodies?.[1])).toEqual([
      { role: "user", content: "TOKEN-FAIL" },
      { role: "assistant", content: "PARTIAL-OMEGA" },
      { role: "user", content: "TOKEN-GAMMA" },
    ]);
    expect(historicalFacts(probe.bodies?.[1]).map((one) => one.fact)).toEqual([
      { kind: "run-terminal", state: "failed", code: "MODEL_HTTP_ERROR" },
    ]);
  });
});
