import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  projectInputReceipts,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type Run,
  type SteerReceipt,
  type SteerWithdrawal,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { createRunControl } from "../src/agent/core/control.js";
import { createModelBoundary } from "../src/agent/core/loop-boundary.js";
import type { AgentHistoryRecord } from "../src/agent/core/compaction-history.js";
import type { FrozenStart } from "../src/agent/core/start-input.js";
import type { AgentLoopInput } from "../src/agent/core/loop-contract.js";
import type { RepeatWatch } from "../src/agent/core/repeat-notice.js";

/**
 * 输入回执第一刀（[合同](../../../docs/slices/steer-receipts.md)）的公开入口证据：内存 Host 上的状态机。
 * 真实 Node Host 那一层在 `session-node.live.test.ts`。
 */

const APP = { appId: "prologue.steer-receipts", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

const HALF = 'data: {"choices":[{"index":0,"delta":{"content":"half reply"}}]}\n';

async function waitUntil(label: string, check: () => boolean, ms = 4_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
}

/** 第 `at` 次生成流出半句话后挂住，直到被取消（打断或停止）；其余照脚本走。 */
function hangGeneration(inner: PrologueHost, at: number): PrologueHost {
  let generation = 0;
  const waiters = new Map<string, () => void>();
  return {
    ...inner,
    async executeModelNetwork(input: Parameters<PrologueHost["executeModelNetwork"]>[0]) {
      const n = generation;
      generation += 1;
      if (n === at) {
        input.onFrame(HALF);
        await new Promise<void>((resolve) => { waiters.set(input.handle.id, resolve); });
        return "cancelled" as const;
      }
      return inner.executeModelNetwork(input);
    },
    async cancelModelNetwork(handle: { readonly id: string }) {
      waiters.get(handle.id)?.();
      waiters.delete(handle.id);
      return inner.cancelModelNetwork(handle);
    },
  } as PrologueHost;
}

async function boot(host: PrologueHost) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  let starts = 0;
  const start = async (text: string, history?: "session") => {
    const seen: ModelEvent[] = [];
    starts += 1;
    const started = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text }],
      },
      agent: { idempotencyKey: `receipts-${String(starts)}`, mode: "plan" },
      ...(history === undefined ? {} : { history }),
    });
    return { seen, ended: waitTerminal(started.run, seen), ...started };
  };
  return { runtime, session, start };
}

const callIds = (events: readonly ModelEvent[]): string[] =>
  events.flatMap((event) => (event.type === "usage-recorded" ? [event.callId] : []));

const caught = (act: () => unknown): PrologueError | undefined => {
  try {
    act();
    return undefined;
  } catch (error) {
    return error as PrologueError;
  }
};

describe("收补话的那一小段", () => {
  it("补充说在「等完」和「取走」之间，这一跑不断，收好之后同一个边界带上", async () => {
    const start = { protocol: "openai-compatible" as const, endpoint: "https://api.example.com/v1/chat/completions", model: "m" };
    // 晚几个微任务说，总有一次正落在那一小段里。
    for (let late = 0; late < 24; late += 1) {
      const control = createRunControl({} as FrozenStart, { onSteer: async () => { await Promise.resolve(); } });
      const history: AgentHistoryRecord[] = [];
      const reached = createModelBoundary({
        input: { guards: { control }, run: { isCancelled: () => false, emit: () => undefined }, recipe: { start } } as unknown as AgentLoopInput,
        state: { currentTarget: start }, history, repeats: { noteNewInstruction: () => undefined } as unknown as RepeatWatch,
      })();
      for (let i = 0; i < late; i += 1) await Promise.resolve();
      const said = control.steer({ text: "leave the tests alone" });
      expect(await reached, `said ${String(late)} microtasks later`).toBe(true);
      await said;
      // 边界过了才说的，留给下一个边界。
      expect(history.length + control.queuedSteers).toBe(1);
    }
  });
});

describe("补充有身份", () => {
  it("返回的编号跨 Run 不重复；同键同文回原来那条、账上只一笔、不再打断；同键异文冲突且不连累后面的补充", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [says("first"), says("second"), says("run two"), says("run two again")] } }, probe);
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const asked: Promise<SteerReceipt>[] = [];
      let conflict: PrologueError | undefined;
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") {
          asked.push(one.control.steer({ text: "use a new fixture", key: "k-1", mode: "next-boundary" }));
          asked.push(one.control.steer({ text: "use a new fixture", key: "k-1", mode: "interrupt" }));
          conflict = caught(() => one.control.steer({ text: "something else", key: "k-1" }));
          asked.push(one.control.steer({ text: "and keep the tests" }));
        }
      });
      expect((await one.ended).type).toBe("completed");
      const [first, again, other] = await Promise.all(asked);
      expect(first?.replayed).toBe(false);
      expect(again).toEqual({ steerId: first?.steerId, replayed: true });
      expect(conflict?.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      expect(other?.replayed).toBe(false);
      expect(other?.steerId).not.toBe(first?.steerId);

      const prompts = one.seen.filter((event) => event.type === "prompt" && event.steerId !== undefined);
      expect(prompts).toHaveLength(2);
      expect(prompts[0]).toMatchObject({ steerId: first?.steerId, key: "k-1", text: "use a new fixture" });
      expect(prompts[1]).not.toHaveProperty("key");
      expect(prompts[1]).not.toHaveProperty("source");

      const two = await start("again");
      let later: Promise<SteerReceipt> | undefined;
      two.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "run two") later = two.control.steer({ text: "one more" });
      });
      expect((await two.ended).type).toBe("completed");
      const third = await later;
      expect(third?.steerId).toBeDefined();
      expect([first?.steerId, other?.steerId]).not.toContain(third?.steerId);
    } finally {
      await runtime.shutdown();
    }
  });

  it("S1-08 提交后改写调用方对象，不改变队列、落账、幂等和下一跑历史里的同一条输入", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [says("first"), says("second"), says("next run")] } }, probe);
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const input = { text: "original app notice", key: "original-key", source: "app" as const, about: "original-input" };
      let receipt: Promise<SteerReceipt> | undefined;
      let replay: Promise<SteerReceipt> | undefined;
      one.run.subscribe((event) => {
        if (event.type !== "text-delta" || event.text !== "first") return;
        receipt = one.control.steer(input);
        input.text = "changed after submit";
        input.key = "changed-key";
        input.about = "changed-input";
        Object.assign(input, { source: "person" });
        replay = one.control.steer({ text: "original app notice", key: "original-key", source: "app", about: "original-input" });
      });
      expect((await one.ended).type).toBe("completed");
      const accepted = await receipt!;
      expect(await replay).toEqual({ steerId: accepted.steerId, replayed: true });
      expect(projectInputReceipts(one.seen)).toMatchObject([{
        steerId: accepted.steerId, text: "original app notice", key: "original-key",
        source: "app", about: "original-input", state: "read",
      }]);
      expect(probe.bodies![1]).toContain("original app notice");
      expect(probe.bodies![1]).not.toContain("changed after submit");
      expect((await (await start("continue", "session")).ended).type).toBe("completed");
      expect(probe.bodies![2]).toContain("original app notice");
      expect(probe.bodies![2]).not.toContain("changed after submit");
    } finally {
      await runtime.shutdown();
    }
  });

  it("键与指向要是一个寻址片段，来源只认人、应用、同伴；不合法零变化", async () => {
    const host = createMemoryHost({ script: { turns: [says("first"), says("second")] } });
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const errors: (PrologueError | undefined)[] = [];
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") {
          errors.push(caught(() => one.control.steer({ text: "x", mode: "after-run" as never })));
          errors.push(caught(() => one.control.steer({ text: "x", mode: "interrupt", interrupt: false })));
          errors.push(caught(() => one.control.steer({ text: "x", key: "has space" })));
          errors.push(caught(() => one.control.steer({ text: "x", about: "a/b" })));
          errors.push(caught(() => one.control.steer({ text: "x", source: "robot" as never })));
        }
      });
      expect((await one.ended).type).toBe("completed");
      expect(errors.map((error) => error?.code)).toEqual(Array(5).fill("AGENT_CONTROL_INVALID"));
      expect(one.seen.some((event) => event.type === "prompt" && event.steerId !== undefined)).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("撤回", () => {
  it("放进上下文之前同步移出、不进请求、账上一笔；再撤一次不多记；已放进上下文的回 already-applied；没有这一条回 not-found（113-7 A-11：不抛错）", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [says("first"), says("second")] } }, probe);
    const { runtime, session, start } = await boot(host);
    try {
      const one = await start("go");
      let drop: Promise<SteerReceipt> | undefined;
      let keep: Promise<SteerReceipt> | undefined;
      const withdrawals: Promise<SteerWithdrawal>[] = [];
      const answers: Promise<SteerWithdrawal>[] = [];
      let keepId: string | undefined;
      one.run.subscribe((event) => {
        if (event.type === "prompt" && event.text === "keep me") keepId = event.steerId;
        if (event.type === "text-delta" && event.text === "first") {
          drop = one.control.steer({ text: "drop me" });
          keep = one.control.steer({ text: "keep me" });
          void drop.then(({ steerId }) => {
            withdrawals.push(one.control.withdrawSteer(steerId), one.control.withdrawSteer(steerId));
          });
        }
        if (event.type === "text-delta" && event.text === "second" && keepId !== undefined) {
          answers.push(one.control.withdrawSteer(keepId!), one.control.withdrawSteer("steer-nope"));
        }
      });
      expect((await one.ended).type).toBe("completed");
      const dropped = await drop!;
      const kept = await keep!;
      expect(withdrawals).toHaveLength(2);
      expect(await Promise.all(withdrawals)).toEqual([
        { steerId: dropped.steerId, outcome: "withdrawn" },
        { steerId: dropped.steerId, outcome: "withdrawn" },
      ]);
      expect(await Promise.all(answers)).toEqual([
        { steerId: kept.steerId, outcome: "already-applied" },
        { steerId: "steer-nope", outcome: "not-found" },
      ]);

      expect(probe.bodies).toHaveLength(2);
      expect(probe.bodies![1]).toContain("keep me");
      expect(probe.bodies![1]).not.toContain("drop me");
      expect(one.seen.filter((event) => event.type === "steer-withdrawn")).toEqual([
        { type: "steer-withdrawn", steerId: dropped.steerId },
      ]);
      const receipts = projectInputReceipts(one.seen);
      expect(receipts.map((receipt) => [receipt.steerId, receipt.state])).toEqual([
        [dropped.steerId, "withdrawn"],
        [kept.steerId, "read"],
      ]);
      const conversation = await session.conversation();
      expect(conversation.turns[0]?.user.map((message) => message.text)).toEqual(["go", "keep me"]);
      // S1-09：活跃 Run 内撤回幂等；终态以后不返回此前的成功回执，也不改账：没读到的回 not-found（去会话排队里撤），读到的回 already-applied。
      expect(await one.control.withdrawSteer(dropped.steerId)).toEqual({ steerId: dropped.steerId, outcome: "not-found" });
      expect(await one.control.withdrawSteer(kept.steerId)).toEqual({ steerId: kept.steerId, outcome: "already-applied" });
      expect(one.seen.filter((event) => event.type === "steer-withdrawn")).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("读到有回执", () => {
  it("同一边界取走的几条由同一次调用读到，点名的调用就是那次的 usage-recorded，读到在终态之前", async () => {
    const host = createMemoryHost({ script: { turns: [says("first"), says("second")] } });
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const asked: Promise<SteerReceipt>[] = [];
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") {
          asked.push(one.control.steer({ text: "a" }), one.control.steer({ text: "b" }));
        }
      });
      expect((await one.ended).type).toBe("completed");
      const ids = (await Promise.all(asked)).map((receipt) => receipt.steerId);
      const calls = callIds(one.seen);
      expect(calls).toHaveLength(2);
      const read = one.seen.filter((event) => event.type === "steer-read");
      expect(read).toEqual([{ type: "steer-read", steerIds: ids, callId: calls[1] }]);
      const at = one.seen.findIndex((event) => event.type === "steer-read");
      const usage = one.seen.findIndex((event) => event.type === "usage-recorded" && event.callId === calls[1]);
      expect(usage).toBeLessThan(at);
      expect(at).toBeLessThan(one.seen.findIndex((event) => event.type === "completed"));
      expect(projectInputReceipts(one.seen).map((receipt) => [receipt.state, receipt.readBy])).toEqual([
        ["read", calls[1]],
        ["read", calls[1]],
      ]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("被打断的那一轮不算读到；下一段被留下的回复才算，点名的是那一次调用", async () => {
    const inner = createMemoryHost({ script: { turns: [says("first"), says("done")] } });
    const { runtime, start } = await boot(hangGeneration(inner, 1));
    try {
      const one = await start("go");
      let before: Promise<SteerReceipt> | undefined;
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") before = one.control.steer({ text: "look at b.ts too" });
      });
      await waitUntil("the second generation to stream", () =>
        one.seen.some((event) => event.type === "text-delta" && event.text === "half reply"));
      // 这时第一条已放进上下文，正在跑的这一次带着它——但这一次会被打断，不算读到。
      expect(one.seen.some((event) => event.type === "steer-applied")).toBe(true);
      const after = await one.control.steer({ text: "stop, use c.ts", interrupt: true });
      expect((await one.ended).type).toBe("completed");
      const first = await before!;
      const read = one.seen.filter((event) => event.type === "steer-read");
      expect(read).toEqual([{ type: "steer-read", steerIds: [first.steerId, after.steerId], callId: callIds(one.seen).at(-1) }]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("停下时没读到的如实落成 unread：一直在队里的、进了上下文没等到回复的分得开", async () => {
    const inner = createMemoryHost({ script: { turns: [says("first")] } });
    const { runtime, start } = await boot(hangGeneration(inner, 1));
    try {
      const one = await start("go");
      let applied: Promise<SteerReceipt> | undefined;
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") applied = one.control.steer({ text: "goes into context" });
      });
      await waitUntil("the second generation to stream", () =>
        one.seen.some((event) => event.type === "text-delta" && event.text === "half reply"));
      const queued = await one.control.steer({ text: "never reaches the model" });
      one.control.stop("cancelled");
      expect((await one.ended).type).toBe("cancelled");
      const inContext = await applied!;
      expect(one.seen.some((event) => event.type === "steer-read")).toBe(false);
      const receipts = projectInputReceipts(one.seen);
      expect(receipts.map((receipt) => [receipt.steerId, receipt.state, receipt.applied, receipt.endedBy])).toEqual([
        [inContext.steerId, "unread", true, { state: "cancelled" }],
        [queued.steerId, "unread", false, { state: "cancelled" }],
      ]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("谁说的", () => {
  it("应用写的话以数据入模，不冒充人说的话；账、回执与对话投影都带着来源；下一跑的历史里同样是数据，撤回的不出现", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [says("first"), says("second"), says("next run")] } }, probe);
    const { runtime, session, start } = await boot(host);
    try {
      const one = await start("go");
      let note: Promise<SteerReceipt> | undefined;
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") {
          note = one.control.steer({ text: "board updated: step 2 done", source: "app" });
          void one.control.steer({ text: "taken back" }).then(({ steerId }) => one.control.withdrawSteer(steerId));
        }
      });
      expect((await one.ended).type).toBe("completed");
      const { steerId } = await note!;
      const second = JSON.parse(probe.bodies![1]!) as { messages: { role: string; content: string }[] };
      const contents = second.messages.map((message) => message.content);
      expect(contents).not.toContain("board updated: step 2 done");
      expect(contents.some((content) =>
        content.startsWith("[app note, not the person's words]") && content.includes(JSON.stringify({ text: "board updated: step 2 done" })))).toBe(true);
      expect(one.seen.find((event) => event.type === "prompt" && event.steerId === steerId)).toMatchObject({ source: "app" });
      expect(projectInputReceipts(one.seen)[0]).toMatchObject({ steerId, source: "app", state: "read" });
      const turn = (await session.conversation()).turns[0];
      expect(turn?.entries.find((entry) => entry.kind === "user" && entry.text === "board updated: step 2 done")).toMatchObject({ source: "app" });

      const two = await start("continue", "session");
      expect((await two.ended).type).toBe("completed");
      const next = probe.bodies!.at(-1)!;
      expect(next).not.toContain("taken back");
      const nextContents = (JSON.parse(next) as { messages: { content: string }[] }).messages.map((message) => message.content);
      expect(nextContents).not.toContain("board updated: step 2 done");
      // Written the way the run that heard it had it.
      expect(nextContents.filter((content) => content.includes("board updated: step 2 done"))).toEqual(contents.filter((content) => content.includes("board updated: step 2 done")));
    } finally {
      await runtime.shutdown();
    }
  });
});
