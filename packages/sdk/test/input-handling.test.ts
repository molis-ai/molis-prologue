import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  projectInputReceipts,
  type AppRefResolver,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type Run,
  type SteerReceipt,
} from "../src/index.js";
import { createInputHandling } from "../src/agent/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/**
 * 输入回执第三刀：处理说明与有界提醒（[合同](../../../docs/slices/input-handling.md)）的公开入口证据，内存 Host。
 * 真实 Node Host、强杀、干净包在 `input-handling-node.live.test.ts` 与 `fixtures/input-handling-consumer.mjs`。
 *
 * 模型是**脚本函数**：每次请求给它第几次、请求体、请求体里出现过的输入编号，它回哪些帧——
 * 这样回复里可以点名真实的编号（编号是 Runtime 铸的，事先写不出来）。
 */

const APP = { appId: "prologue.input-handling", appVersion: "0.1.0" };

const says = (text: string): readonly string[] => [
  `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
  "data: [DONE]\n",
];
interface ToolUse {
  readonly id: string;
  readonly name: string;
  readonly args: unknown;
}
const calls = (...uses: readonly ToolUse[]): readonly string[] => [
  ...uses.map(
    (use, index) =>
      `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":${String(index)},"id":"${use.id}","function":{"name":"${use.name}","arguments":${JSON.stringify(
        JSON.stringify(use.args),
      )}}}]}}]}\n`,
  ),
  "data: [DONE]\n",
];
const ack = (id: string, items: unknown): ToolUse => ({ id, name: "acknowledge-inputs", args: { items } });
const look = (id: string): ToolUse => ({ id, name: "context-remaining", args: {} });

interface Call {
  readonly n: number;
  readonly body: string;
  /** 请求体里出现过的输入编号（编号说明里的），按出现顺序。 */
  readonly ids: readonly string[];
}
type Reply = readonly string[] | { readonly hang: readonly string[] };

const idsIn = (body: string): string[] => [...body.matchAll(/has the id ([A-Za-z0-9._~-]+?)\. Use it/g)].map((one) => one[1]!);
const contentsOf = (body: string | undefined): string[] =>
  (JSON.parse(body ?? "{}") as { messages?: { content: unknown }[] }).messages?.map((one) => String(one.content)) ?? [];
const toolNamesOf = (body: string | undefined): string[] =>
  ((JSON.parse(body ?? "{}") as { tools?: { function?: { name?: string } }[] }).tools ?? []).map((one) => one.function?.name ?? "");

function scripted(script: (call: Call) => Reply) {
  const inner = createMemoryHost({ network: { model: true } });
  const bodies: string[] = [];
  const bodyOf = new Map<string, string>();
  const waiters = new Map<string, () => void>();
  let next = 0;
  let n = 0;
  const host: PrologueHost = {
    ...inner,
    async prepareModelNetwork(input) {
      const id = `scripted-${String((next += 1))}`;
      bodyOf.set(id, new TextDecoder().decode(input.body));
      return { id };
    },
    async executeModelNetwork(exec) {
      const body = bodyOf.get(exec.handle.id) ?? "";
      bodies.push(body);
      const reply = script({ n: n++, body, ids: idsIn(body) });
      if ("hang" in reply) {
        for (const frame of reply.hang) exec.onFrame(frame);
        await new Promise<void>((resolve) => { waiters.set(exec.handle.id, resolve); });
        return "cancelled";
      }
      for (const frame of reply) exec.onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork(handle) {
      waiters.get(handle.id)?.();
      waiters.delete(handle.id);
    },
  };
  return { host, bodies };
}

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

interface BootOptions {
  readonly config?: NonNullable<Parameters<typeof createRuntime>[0]["config"]>;
  readonly appRefs?: AppRefResolver;
}

async function boot(host: PrologueHost, options: BootOptions = {}) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    // 失败矩阵一口气连失败十几次；熔断不是这里要测的。
    config: { agent: { breaker: { maxConsecutiveErrors: 99, maxRepeatedCalls: 99, maxRepeatedText: 99 } }, ...options.config },
    ...(options.appRefs === undefined ? {} : { appRefs: options.appRefs }),
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  let starts = 0;
  const start = async (
    text: string,
    extra: {
      readonly history?: "session";
      readonly queued?: "carry" | "leave" | readonly string[];
      readonly mode?: string;
      readonly toolNames?: readonly string[];
      readonly maxTurns?: number;
      readonly compactor?: (input: { readonly instructions?: readonly string[] }) => string;
    } = {},
  ) => {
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
      agent: {
        idempotencyKey: `handling-${String(starts)}`,
        mode: extra.mode ?? "plan",
        ...(extra.toolNames === undefined ? {} : { toolNames: extra.toolNames }),
        ...(extra.maxTurns === undefined ? {} : { budget: { maxTurns: extra.maxTurns } }),
      },
      ...(extra.history === undefined ? {} : { history: extra.history }),
      ...(extra.queued === undefined ? {} : { queued: extra.queued }),
      ...(extra.compactor === undefined ? {} : { context: { compactAboveTokens: 1 }, compactor: async (input) => extra.compactor!(input) }),
    });
    return { seen, ended: waitTerminal(started.run, seen), ...started };
  };
  return { runtime, session, start };
}

const callIds = (events: readonly ModelEvent[]): string[] =>
  events.flatMap((event) => (event.type === "usage-recorded" ? [event.callId] : []));
const toolResult = (events: readonly ModelEvent[], id: string) =>
  events.find((event) => event.type === "tool-result" && event.callId === id);
const acknowledged = (events: readonly ModelEvent[]) => events.filter((event) => event.type === "inputs-acknowledged");

/** 第一段回复说完时收下一条补充，返回它的回执。 */
function steerAfterFirst(one: { run: Run; control: { steer(input: { text: string; source?: "person" | "app" | "peer"; interrupt?: boolean }): Promise<SteerReceipt> } }, ...inputs: { text: string; source?: "app" }[]): Promise<SteerReceipt>[] {
  const asked: Promise<SteerReceipt>[] = [];
  one.run.subscribe((event) => {
    if (event.type === "text-delta" && event.text === "first") for (const input of inputs) asked.push(one.control.steer(input));
  });
  return asked;
}

describe("模型看得见编号，说明落账、投影、不改状态", () => {
  it("补充放进上下文后紧跟一条只有编号的说明；说明工具常驻、每次请求的工具名单逐字节相同；说明落账点名真实的调用，投影有 handling 而 state 仍是 read", async () => {
    const { host, bodies } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(ack("ack-1", [{ input: ids[0], treatment: "apply-now", kind: "constraint", impacts: ["approach", "outputs"], note: "keep fixtures untouched" }]))
        : says("done"));
    const { runtime, session, start } = await boot(host);
    try {
      const one = await start("go");
      const asked = steerAfterFirst(one, { text: "do not touch the fixtures" });
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;

      // 请求体：原文之后紧跟编号说明，编号说明里没有输入正文；工具名单一直都有这一项，逐字节相同。
      const second = contentsOf(bodies[1]);
      const at = second.indexOf("do not touch the fixtures");
      expect(at).toBeGreaterThanOrEqual(0);
      expect(second[at + 1]).toContain(`has the id ${steerId}.`);
      expect(second[at + 1]).not.toContain("fixtures");
      expect(bodies.every((body) => toolNamesOf(body).includes("acknowledge-inputs"))).toBe(true);
      const toolLists = bodies.map((body) => JSON.stringify((JSON.parse(body) as { tools: unknown }).tools));
      expect(new Set(toolLists).size).toBe(1);

      // 账：inputs-acknowledged 的 callId 等于说这句话的那段回复的 usage-recorded.callId，toolCallId 等于那笔 tool-call。
      const calls_ = callIds(one.seen);
      const events = acknowledged(one.seen);
      expect(events).toEqual([{
        type: "inputs-acknowledged",
        callId: calls_[1],
        toolCallId: "ack-1",
        items: [{ steerId, treatment: "apply-now", kind: "constraint", targets: [], impacts: ["approach", "outputs"], note: "keep fixtures untouched" }],
      }]);
      expect(toolResult(one.seen, "ack-1")).toMatchObject({ outcome: "returned" });
      expect((toolResult(one.seen, "ack-1") as { text: string }).text).toContain("declaration");

      // 投影：有说明，state 不变。
      const [receipt] = projectInputReceipts(one.seen);
      expect(receipt).toMatchObject({ steerId, state: "read", readBy: calls_[1], handlingRevisions: 1,
        handling: { treatment: "apply-now", kind: "constraint", impacts: ["approach", "outputs"], note: "keep fixtures untouched", callId: calls_[1], toolCallId: "ack-1" } });
      const bare = projectInputReceipts(one.seen.filter((event) => event.type !== "inputs-acknowledged"))[0]!;
      expect(bare).toMatchObject({ state: "read", readBy: calls_[1] });
      expect(bare.handling).toBeUndefined();
      expect(bare.handlingRevisions).toBeUndefined();
      // 重放同一本账，推出同样的结论。
      expect(projectInputReceipts(await session.replay(one.run.ref))).toEqual(projectInputReceipts(one.seen));
    } finally {
      await runtime.shutdown();
    }
  });

  it("改口：同一条再说明一次，都落账、投影取最新、revisions 为 2、state 不变；批内先后顺序不影响（说明在前或在后都没有提醒）", async () => {
    const { host, bodies } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(
          ack("ack-1", [{ input: ids[0], treatment: "noted" }]),
          look("look-1"),
          ack("ack-2", [{ input: ids[0], treatment: "not-adopted", note: "conflicts with the fixture rule" }]),
        )
        : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const asked = steerAfterFirst(one, { text: "switch to vitest" });
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;
      expect(acknowledged(one.seen)).toHaveLength(2);
      expect(projectInputReceipts(one.seen)[0]).toMatchObject({ steerId, state: "read", handlingRevisions: 2, handling: { treatment: "not-adopted" } });
      expect(bodies.join("\n")).not.toContain("[unacknowledged-input]");

      // 说明在这一批的最后一条之前、最后一条之前后都一样：先看一眼再说明也没有提醒。
    } finally {
      await runtime.shutdown();
    }
  });

  it("merged：两条同一边界进来，说明一条并入另一条，两条各自的 handling 都在", async () => {
    const { host } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(ack("ack-1", [
          { input: ids[1], treatment: "merged", targets: [{ kind: "input", id: ids[0] }] },
          { input: ids[0], treatment: "apply-now" },
        ]))
        : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const asked = steerAfterFirst(one, { text: "also cover signup" }, { text: "and login" });
      expect((await one.ended).type).toBe("completed");
      const [a, b] = await Promise.all(asked);
      const receipts = projectInputReceipts(one.seen);
      expect(receipts.map((r) => [r.steerId, r.handling?.treatment, r.handling?.targets])).toEqual([
        [a!.steerId, "apply-now", []],
        [b!.steerId, "merged", [{ kind: "input", id: a!.steerId }]],
      ]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("说明不改状态；批内顺序", () => {
  it("一批里先看一眼再说明：说明在最后一条之前或之后都没有提醒（提醒只在一批的最后一条观察上算，算的时候说明已经在了）", async () => {
    const { host, bodies } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(look("look-a"), look("look-b"), ack("ack-last", [{ input: ids[0], treatment: "noted" }]))
        : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      steerAfterFirst(one, { text: "heads up" });
      expect((await one.ended).type).toBe("completed");
      expect(acknowledged(one.seen)).toHaveLength(1);
      expect(bodies.join("\n")).not.toContain("[unacknowledged-input]");
    } finally {
      await runtime.shutdown();
    }
  });

  it("投影只投账上有的，不改状态：伪造的账（说明了一条只是放进上下文、没读到的）里 state 仍是 applied，终态后仍是 unread", () => {
    const events: ModelEvent[] = [
      { type: "prompt", role: "user", text: "x", atMs: 1, steerId: "s1" },
      { type: "steer-applied", steerId: "s1" },
      { type: "inputs-acknowledged", items: [{ steerId: "s1", treatment: "noted", targets: [], impacts: [] }] },
    ];
    expect(projectInputReceipts(events)[0]).toMatchObject({ state: "applied", applied: true, handlingRevisions: 1 });
    const ended = projectInputReceipts([...events, { type: "cancelled" } as ModelEvent])[0]!;
    expect(ended).toMatchObject({ state: "unread", endedBy: { state: "cancelled" }, handlingRevisions: 1 });
    // 点名了账上没有的输入：那一项没有地方挂，不凭空造一条回执。
    expect(projectInputReceipts([{ type: "inputs-acknowledged", items: [{ steerId: "ghost", treatment: "noted", targets: [], impacts: [] }] }])).toEqual([]);
  });
});

describe("压缩之后编号仍在", () => {
  it("编号说明保留到压缩之后（模型仍认得编号、说明仍可落账），但它不是人交代的话：不当作「必须记住的指示」交给摘要器", async () => {
    const summaries: (readonly string[] | undefined)[] = [];
    const { host, bodies } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n <= 4 ? calls(look(`look-${String(n)}`))
        : n === 5 ? calls(ack("ack-late", [{ input: ids[0], treatment: "noted" }]))
        : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go", {
        compactor: (input) => {
          summaries.push(input.instructions);
          return `summary ${String(summaries.length)}`;
        },
      });
      const asked = steerAfterFirst(one, { text: "KEEP-ME the human words" });
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;
      expect(summaries.length).toBeGreaterThan(0);
      // 摘要器拿到的「指示」只有人交代的话（开场任务和这条补充），没有编号说明。
      for (const instructions of summaries) {
        expect(instructions?.join("\n") ?? "").not.toContain("has the id");
      }
      expect(summaries.some((instructions) => instructions?.includes("KEEP-ME the human words"))).toBe(true);
      // 压缩发生之后，请求体里编号说明还在；晚到的说明照常落账。
      const late = bodies.at(-1)!;
      expect(contentsOf(late).some((content) => content.includes(`has the id ${steerId}.`))).toBe(true);
      expect(contentsOf(late).some((content) => content.startsWith("[historical") || content.includes("summary"))).toBe(true);
      expect(acknowledged(one.seen)).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("失败整次零落账", () => {
  it("每一种不合法各一笔：错误码对、账上没有任何 inputs-acknowledged、这一跑照常走完；一项不过整次失败，同一次调用里合格的那项也不落", async () => {
    const dropped: { id?: string } = {};
    const long = "x".repeat(501);
    const { host } = scripted(({ n, ids }) => {
      if (n === 0) return says("first");
      if (n > 1) return says("done");
      const a = ids[0]!;
      return calls(
        ack("e-empty", []),
        ack("e-treatment", [{ input: a, treatment: "bogus" }]),
        ack("e-note-missing", [{ input: a, treatment: "not-adopted" }]),
        ack("e-merged-target", [{ input: a, treatment: "merged" }]),
        ack("e-later-nothing", [{ input: a, treatment: "later-step" }]),
        // 第四刀起 board-node 是合法目标，但必须带 board：缺了是形状错（目标本身的存在核对在 input-board-refs.test.ts）。
        ack("e-board", [{ input: a, treatment: "noted", targets: [{ kind: "board-node", id: "n1" }] }]),
        ack("e-dup", [{ input: a, treatment: "noted" }, { input: a, treatment: "noted" }]),
        ack("e-target-outside", [{ input: a, treatment: "merged", targets: [{ kind: "input", id: "steer-nope" }] }]),
        ack("e-target-self", [{ input: a, treatment: "merged", targets: [{ kind: "input", id: a }] }]),
        ack("e-long", [{ input: a, treatment: "noted", note: long }]),
        ack("e-unknown", [{ input: "steer-nope", treatment: "noted" }]),
        ack("e-withdrawn", [{ input: dropped.id, treatment: "noted" }]),
        ack("e-ref", [{ input: a, treatment: "later-step", targets: [{ kind: "app-ref", id: "goal:1" }] }]),
        ack("e-mixed", [{ input: a, treatment: "noted" }, { input: "steer-nope", treatment: "noted" }]),
      );
    });
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const asked = steerAfterFirst(one, { text: "keep the tests" });
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") {
          void one.control.steer({ text: "taken back" }).then(({ steerId }) => {
            dropped.id = steerId;
            return one.control.withdrawSteer(steerId);
          });
        }
      });
      expect((await one.ended).type).toBe("completed");
      await Promise.all(asked);
      const outcome = (id: string) => {
        const event = toolResult(one.seen, id) as { outcome: string; errorCode?: string } | undefined;
        return event === undefined ? "missing" : `${event.outcome}:${event.errorCode ?? ""}`;
      };
      const invalid = "failed:TOOL_ARGUMENTS_INVALID";
      expect(["e-empty", "e-treatment", "e-note-missing", "e-merged-target", "e-later-nothing", "e-board", "e-dup",
        "e-target-outside", "e-target-self", "e-long"].map(outcome)).toEqual(Array(10).fill(invalid));
      expect(["e-unknown", "e-withdrawn"].map(outcome)).toEqual(Array(2).fill("failed:AGENT_INPUT_NOT_READ"));
      expect(outcome("e-ref")).toBe("failed:AGENT_INPUT_REF_REJECTED");
      expect(outcome("e-mixed")).toBe("failed:AGENT_INPUT_NOT_READ");
      expect(acknowledged(one.seen)).toEqual([]);
      expect(projectInputReceipts(one.seen).find((r) => r.state === "read")?.handling).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });

  it("会话队列里没带进来的、别的跑里的输入都说明不了（AGENT_INPUT_NOT_READ）；带进来的读到后可以说明", async () => {
    const stage: { queuedId?: string; oldId?: string } = {};
    const { host } = scripted(({ n, ids }) => {
      if (n === 0) return { hang: ['data: {"choices":[{"index":0,"delta":{"content":"half"}}]}\n'] };
      if (n === 1) return says("second run");
      if (n === 2) return calls(ack("e-queued", [{ input: stage.queuedId, treatment: "noted" }]), ack("e-old", [{ input: stage.oldId, treatment: "noted" }]));
      if (n === 3) return says("third done");
      if (n === 4) return calls(ack("ok-carried", [{ input: ids[0], treatment: "later-step", note: "after the refactor" }]));
      return says("fourth done");
    });
    const { runtime, session, start } = await boot(host);
    try {
      // 第一跑：一条补充放进上下文却没等到回复，停下 → 进会话队列。
      const first = await start("go");
      // 转向只在 Run 真的开跑之后接；`startAgentRun` 返回时状态还是
      // `prepared`，驱动可能还没走到第一轮。
      await waitUntil("the run starts", () => first.run.state === "running");
      const old = await first.control.steer({ text: "left over" });
      stage.oldId = old.steerId;
      await waitUntil("the hanging reply", () => first.seen.some((event) => event.type === "text-delta"));
      first.control.stop("cancelled");
      await first.ended;
      const queued = await session.queueInput({ text: "queued by the app" });
      stage.queuedId = queued.inputId;
      // 第二跑：不带。队列里的与上一跑的编号都说明不了。
      const second = await start("next", { history: "session", queued: "leave" });
      expect((await second.ended).type).toBe("completed");
      expect(toolResult(second.seen, "e-queued")).toBeUndefined();
      // 第三跑：（n=2、3）说明队列里的与旧跑的。
      const third = await start("then", { history: "session", queued: "leave" });
      expect((await third.ended).type).toBe("completed");
      expect(["e-queued", "e-old"].map((id) => (toolResult(third.seen, id) as { errorCode?: string }).errorCode)).toEqual(["AGENT_INPUT_NOT_READ", "AGENT_INPUT_NOT_READ"]);
      expect(acknowledged(third.seen)).toEqual([]);
      // 第四跑：带进来，第一段被留下的回复读到之后可以说明；说明不改 state，来源仍标带进来的。
      const fourth = await start("carry", { history: "session", queued: [queued.inputId] });
      expect((await fourth.ended).type).toBe("completed");
      expect(acknowledged(fourth.seen)).toHaveLength(1);
      expect(projectInputReceipts(fourth.seen)[0]).toMatchObject({ steerId: queued.inputId, state: "read", carried: {}, handling: { treatment: "later-step" } });
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("app-ref 只经 App 注入的解析器", () => {
  it("认：落账带着目标；同一次调用里同一个引用只问一次；解析器收到会话与 Run。不认和抛错：AGENT_INPUT_REF_REJECTED，抛错的原文不交给模型", async () => {
    const asked: { ref: string; session: string; run: string }[] = [];
    const appRefs: AppRefResolver = {
      async resolve(ref, at) {
        asked.push({ ref, session: at.session, run: at.run });
        if (ref === "boom") throw new Error("SECRET-INTERNAL-DETAIL");
        return ref.startsWith("goal:");
      },
    };
    const { host } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(
          ack("ok", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "app-ref", id: "goal:7" }] }, { input: ids[1], treatment: "apply-now", targets: [{ kind: "app-ref", id: "goal:7" }] }]),
          ack("unknown", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "app-ref", id: "nope:1" }] }]),
          ack("boom", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "app-ref", id: "boom" }] }]),
        )
        : says("done"));
    const { runtime, session, start } = await boot(host, { appRefs });
    try {
      const one = await start("go");
      const asking = steerAfterFirst(one, { text: "tie to the goal" }, { text: "and this too" });
      expect((await one.ended).type).toBe("completed");
      await Promise.all(asking);
      expect(asked.map((one_) => one_.ref)).toEqual(["goal:7", "nope:1", "boom"]);
      expect(asked[0]).toMatchObject({ session: session.ref.id, run: one.run.ref.id });
      expect(acknowledged(one.seen)).toHaveLength(1);
      expect(projectInputReceipts(one.seen).map((r) => r.handling?.targets)).toEqual([
        [{ kind: "app-ref", id: "goal:7" }],
        [{ kind: "app-ref", id: "goal:7" }],
      ]);
      for (const id of ["unknown", "boom"]) expect(toolResult(one.seen, id)).toMatchObject({ outcome: "failed", errorCode: "AGENT_INPUT_REF_REJECTED" });
      expect(JSON.stringify(one.seen)).not.toContain("SECRET-INTERNAL-DETAIL");
    } finally {
      await runtime.shutdown();
    }
  });

  it("没注入解析器：app-ref 一律拒，而且零解析调用", async () => {
    const { host } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? calls(ack("ref", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "app-ref", id: "goal:1" }] }]))
        : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      steerAfterFirst(one, { text: "tie to the goal" });
      expect((await one.ended).type).toBe("completed");
      expect(toolResult(one.seen, "ref")).toMatchObject({ outcome: "failed", errorCode: "AGENT_INPUT_REF_REJECTED" });
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("只提这一轮收的目标：注入了解析器才有 app-ref，名单里有任务图工具才有 board-node", () => {
  const node = (id: string) => ({ id, title: id, dependsOn: [] as string[], onFailure: "block-for-human" as const });
  const ackSpecOf = (body: string | undefined): unknown =>
    ((JSON.parse(body ?? "{}") as { tools?: { function?: { name?: string; parameters?: unknown } }[] }).tools ?? [])
      .find((one) => one.function?.name === "acknowledge-inputs")?.function?.parameters;
  const cases = [
    { appRefs: false, boardTool: false, kinds: ["input", "todo", "pending"] },
    { appRefs: true, boardTool: false, kinds: ["input", "app-ref", "todo", "pending"] },
    { appRefs: false, boardTool: true, kinds: ["input", "board-node", "todo", "pending"] },
    { appRefs: true, boardTool: true, kinds: ["input", "app-ref", "board-node", "todo", "pending"] },
  ];
  for (const { appRefs: injected, boardTool, kinds } of cases) {
    it(`解析器${injected ? "注入了" : "没注入"}、任务图工具${boardTool ? "列了" : "没列"}：说明和 schema 只写收的那几种；不收的硬写进来 AGENT_INPUT_REF_REJECTED，收的照常收`, async () => {
      let board = "";
      const asked: string[] = [];
      const appRefs: AppRefResolver = { async resolve(ref) { asked.push(ref); return ref.startsWith("goal:"); } };
      const { host, bodies } = scripted(({ n, ids }) =>
        n === 0 ? says("first")
          : n === 1 ? calls(
            ack("ref", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "app-ref", id: "goal:7" }] }]),
            ack("node", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "board-node", board, id: "a" }] }]),
          )
          : says("done"));
      const { runtime, start } = await boot(host, injected ? { appRefs } : {});
      try {
        board = (await runtime.boards.admit({ nodes: [node("a")] })).ref.id;
        // 名单里列了 update-todo，todo 照提：这一组只看 app-ref 和 board-node（todo 见下一组）。
        const toolNames = boardTool ? ["acknowledge-inputs", "board-read", "update-todo"] : ["acknowledge-inputs", "update-todo"];
        const one = await start("go", { toolNames });
        steerAfterFirst(one, { text: "leave it for step a" });
        expect((await one.ended).type).toBe("completed");
        expect(toolNamesOf(bodies[1]).sort()).toEqual(toolNames);

        const spec = ackSpecOf(bodies[1]);
        const text = JSON.stringify(spec);
        expect(text).toContain(`"enum":${JSON.stringify(kinds)}`);
        expect(text.includes("app-ref"), "app-ref 出现在说明或 schema 里").toBe(injected);
        expect(text.includes("board"), "board-node、board 字段出现在说明或 schema 里").toBe(boardTool);
        if (injected && boardTool) {
          // 三种都收：就是登记的那一份。
          expect(spec).toEqual(runtime.systemTools.find((one_) => one_.name === "acknowledge-inputs")?.registration.parameters);
        }
        if (!injected && !boardTool) {
          expect(text).toContain("later-step: handle at a later step (point at a todo target, or say which step in note); new-task: a separate task (note says what); ");
        }

        expect(toolResult(one.seen, "ref")).toMatchObject(injected ? { outcome: "returned" } : { outcome: "failed", errorCode: "AGENT_INPUT_REF_REJECTED" });
        expect(toolResult(one.seen, "node")).toMatchObject(boardTool ? { outcome: "returned" } : { outcome: "failed", errorCode: "AGENT_INPUT_REF_REJECTED" });
        expect(asked).toEqual(injected ? ["goal:7"] : []);
        const recorded = one.seen.flatMap((event) => (event.type === "inputs-acknowledged" ? event.items.flatMap((item) => item.targets.map((t) => t.kind)) : []));
        expect(recorded).toEqual([...(injected ? ["app-ref"] : []), ...(boardTool ? ["board-node"] : [])]);
      } finally {
        await runtime.shutdown();
      }
    });
  }
});

describe("只在这一轮收得下时才提 todo：名单里有 update-todo，或者组这一次请求时清单不是空的", () => {
  const ackTextOf = (body: string | undefined): string =>
    JSON.stringify(((JSON.parse(body ?? "{}") as { tools?: { function?: { name?: string; parameters?: unknown } }[] }).tools ?? [])
      .find((one) => one.function?.name === "acknowledge-inputs")?.function?.parameters);
  const resultOf = (events: readonly ModelEvent[], id: string): string => {
    const result = toolResult(events, id);
    return result?.type === "tool-result" ? result.text : "";
  };
  const recordedKinds = (events: readonly ModelEvent[]): string[] =>
    events.flatMap((event) => (event.type === "inputs-acknowledged" ? event.items.flatMap((item) => item.targets.map((t) => t.kind)) : []));
  const cases = [
    { listed: false, written: false },
    { listed: true, written: false },
    { listed: false, written: true },
    { listed: true, written: true },
  ];
  for (const { listed, written } of cases) {
    const offered = listed || written;
    it(`update-todo ${listed ? "列了" : "没列"}、App ${written ? "在这一次请求之前写了清单" : "没写清单"}：todo ${offered ? "提" : "不提"}；硬写 todo、later-step 不带目标也不带 note，说明和报错都只点这一轮收的`, async () => {
      const { host, bodies } = scripted(({ n, ids }) =>
        n === 0 ? says("first")
          : n === 1 ? calls(
            ack("todo", [{ input: ids[0], treatment: "later-step", targets: [{ kind: "todo", id: "readme" }] }]),
            ack("bare", [{ input: ids[0], treatment: "later-step" }]),
            ack("noted", [{ input: ids[0], treatment: "later-step", note: "after the JSDoc step" }]),
          )
          : says("done"));
      const { runtime, start } = await boot(host);
      try {
        const toolNames = listed ? ["acknowledge-inputs", "update-todo"] : ["acknowledge-inputs"];
        const one = await start("go", { toolNames });
        // 补充和清单在第一段回复说完时一起到：下一次请求组好的时候清单已经有那一项。
        if (written) one.run.subscribe((event) => { if (event.type === "text-delta" && event.text === "first") one.todo.replace([{ text: "readme usage", id: "readme" }]); });
        steerAfterFirst(one, { text: "add README usage afterwards" });
        expect((await one.ended).type).toBe("completed");
        expect(toolNamesOf(bodies[1]).sort()).toEqual(toolNames);

        const text = ackTextOf(bodies[1]);
        expect(text).toContain(`"enum":${JSON.stringify(offered ? ["input", "todo", "pending"] : ["input", "pending"])}`);
        expect(text.includes("todo"), "todo 出现在说明或 schema 里").toBe(offered);
        expect(text).toContain(offered
          ? "later-step: handle at a later step (point at a todo target, or say which step in note); "
          : "later-step: handle at a later step (say which step in note); ");

        // 硬写的 todo：提了就按清单核（有那一项才收）；没提就整笔拒，不去读清单。
        expect(toolResult(one.seen, "todo")).toMatchObject(written ? { outcome: "returned" } : { outcome: "failed", errorCode: "AGENT_INPUT_REF_REJECTED" });
        if (!written) {
          expect(resultOf(one.seen, "todo")).toContain(offered
            ? `There is no todo item "readme" in this run's list.`
            : "This turn lists no update-todo tool and this run's todo list was empty, so it has no item to point at; remove the todo targets.");
        }
        // later-step 只剩 note 可用时，报错只说 note。
        expect(toolResult(one.seen, "bare")).toMatchObject({ outcome: "failed", errorCode: "TOOL_ARGUMENTS_INVALID" });
        expect(resultOf(one.seen, "bare")).toContain(offered
          ? '"later-step" needs a todo target, or a note saying which step.'
          : '"later-step" needs a note saying which step.');
        expect(toolResult(one.seen, "noted")).toMatchObject({ outcome: "returned" });
        expect(recordedKinds(one.seen)).toEqual(written ? ["todo"] : []);
      } finally {
        await runtime.shutdown();
      }
    });
  }

  it("一轮中途 App 才写进清单的，这一轮照样不提、照样拒；下一次请求才提、才收（校验认请求里那一份，不在调用时另算）", async () => {
    let list: { replace(entries: readonly { readonly text: string; readonly id?: string }[]): void } | undefined;
    const { host, bodies } = scripted(({ n, ids }) => {
      if (n === 0) return says("first");
      const point = (id: string) => calls(ack(id, [{ input: ids[0], treatment: "later-step", targets: [{ kind: "todo", id: "readme" }] }]));
      // 这一次请求已经组好、发出去了，App 才写清单：模型这一轮看到的说明里没有 todo。
      if (n === 1) {
        list?.replace([{ text: "readme usage", id: "readme" }]);
        return point("mid-turn");
      }
      return n === 2 ? point("next-turn") : says("done");
    });
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go", { toolNames: ["acknowledge-inputs"] });
      list = one.todo;
      steerAfterFirst(one, { text: "add README usage afterwards" });
      expect((await one.ended).type).toBe("completed");
      expect(ackTextOf(bodies[1])).toContain('"enum":["input","pending"]');
      expect(ackTextOf(bodies[2])).toContain('"enum":["input","todo","pending"]');
      expect(toolResult(one.seen, "mid-turn")).toMatchObject({ outcome: "failed", errorCode: "AGENT_INPUT_REF_REJECTED" });
      expect(toolResult(one.seen, "next-turn")).toMatchObject({ outcome: "returned" });
      expect(recordedKinds(one.seen)).toEqual(["todo"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("不在流里提前开跑", () => {
  it("说明工具的调用在流里拼完整了，也要等这一段回复被留下之后才执行：流结束前账上没有说明；打断后作废的回复里一笔都不落", async () => {
    const stage: { id?: string | undefined } = {};
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const inner = scripted(({ n, ids }) => {
      if (n === 0) return says("first");
      if (n === 1) {
        stage.id = ids[0];
        // 第二个调用在后面：OpenAI 线上一个调用要等下一个下标开始才知道拼完整，所以 ack 在 [DONE] 之前就完整了。
        return calls(ack("ack-early", [{ input: ids[0], treatment: "noted" }]), look("look-early"));
      }
      return says("done");
    });
    // 第二次请求：交完工具调用的帧就攥住 [DONE]，等测试放行——这一段时间里模型「还在说话」。
    const host: PrologueHost = {
      ...inner.host,
      async executeModelNetwork(exec) {
        let held: Promise<void> | undefined;
        const outcome = await inner.host.executeModelNetwork({
          ...exec,
          onFrame: (frame: string) => {
            if (inner.bodies.length === 2 && frame.includes("[DONE]")) {
              held = gate.then(() => exec.onFrame(frame));
              return;
            }
            exec.onFrame(frame);
          },
        });
        await held;
        return outcome;
      },
    };
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      steerAfterFirst(one, { text: "heads up" });
      await waitUntil("the second reply to stream its tool call", () => one.seen.some((event) => event.type === "tool-call"));
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(stage.id).toBeDefined();
      // 流还没结束：它不能已经跑了（提前开跑的话，这时「读到」还没记，会被拒绝或落一笔作废的账）。
      expect(one.seen.some((event) => event.type === "inputs-acknowledged" || (event.type === "tool-result" && event.callId === "ack-early"))).toBe(false);
      release();
      expect((await one.ended).type).toBe("completed");
      expect(acknowledged(one.seen)).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("回复被打断丢弃：这段回复里的说明一笔都不落", async () => {
    const { host } = scripted(({ n, ids }) =>
      n === 0 ? says("first")
        : n === 1 ? { hang: calls(ack("ack-lost", [{ input: ids[0], treatment: "noted" }]), look("look-lost")).slice(0, 2) }
        : says("after the interrupt"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      steerAfterFirst(one, { text: "heads up" });
      await waitUntil("the hanging second reply", () => one.seen.some((event) => event.type === "tool-call"));
      await one.control.steer({ text: "never mind, stop that", interrupt: true });
      expect((await one.ended).type).toBe("completed");
      expect(acknowledged(one.seen)).toEqual([]);
      // 被打断的调用账上只有占位，不是回执；它没执行过。
      expect(toolResult(one.seen, "ack-lost")).toMatchObject({ outcome: "failed", errorCode: "TOOL_INTERRUPTED" });
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("有界提醒", () => {
  it("读到没说明：一批工具的最后一条观察后面附提醒，恰好 max 次、只有编号不带正文（含应用来源）、不在事件账正文里；到上限不再提醒", async () => {
    const { host, bodies } = scripted(({ n }) =>
      n === 0 ? says("first") : n <= 3 ? calls(look(`look-${String(n)}`)) : says("done"));
    const { runtime, start } = await boot(host);
    try {
      const one = await start("go");
      const asked = steerAfterFirst(one, { text: "APPSECRET-TEXT do the thing", source: "app" });
      expect((await one.ended).type).toBe("completed");
      const { steerId } = (await Promise.all(asked))[0]!;
      const reminders = bodies.map((body) => body.split("[unacknowledged-input]").length - 1);
      // 请求 0、1 没有；2、3、4 带着累计的提醒：默认 max=2。
      expect(reminders).toEqual([0, 0, 1, 2, 2]);
      const text = contentsOf(bodies[4]).find((content) => content.includes("[unacknowledged-input]"))!;
      expect(text).toContain(steerId);
      expect(text).toContain("acknowledge-inputs");
      expect(text).not.toContain("APPSECRET");
      expect(contentsOf(bodies[4]).filter((content) => content.includes("[unacknowledged-input]")).join("\n")).not.toContain("APPSECRET");
      // 事件账里 tool-result 的正文没有提醒（提醒只进给模型的那一份）。
      expect(JSON.stringify(one.seen.filter((event) => event.type === "tool-result"))).not.toContain("unacknowledged-input");
      // 读到了、没说明：投影照实。
      expect(projectInputReceipts(one.seen)[0]).toMatchObject({ state: "read" });
      expect(projectInputReceipts(one.seen)[0]!.handling).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });

  it("max 配 1 只提醒一次；配 0 一次都不提醒也不挡；配成不合法的值创建 Runtime 当场失败", async () => {
    const run = async (max: number) => {
      const { host, bodies } = scripted(({ n }) => (n === 0 ? says("first") : n <= 3 ? calls(look(`look-${String(n)}`)) : says("done")));
      const { runtime, start } = await boot(host, { config: { agent: { inputReminders: { max } } } });
      try {
        const one = await start("go");
        steerAfterFirst(one, { text: "heads up" });
        expect((await one.ended).type).toBe("completed");
        return Math.max(...bodies.map((body) => body.split("[unacknowledged-input]").length - 1));
      } finally {
        await runtime.shutdown();
      }
    };
    expect(await run(1)).toBe(1);
    expect(await run(0)).toBe(0);
    for (const bad of [{ max: 9 }, { max: -1 }, { max: 1.5 }, { holdFinish: "yes" as never }]) {
      await expect(createRuntime({ app: APP, host: createMemoryHost({ network: { model: true } }), preset: "local-agent",
        config: { agent: { inputReminders: bad } } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    }
  });

  it("这一轮名单里没有 acknowledge-inputs：不写编号说明、不提醒、不挡，照常收工；直接调它是名单之外", async () => {
    const { host, bodies } = scripted(({ n }) => (n === 0 ? says("first") : n <= 2 ? calls(look(`look-${String(n)}`)) : says("done")));
    const { runtime, start } = await boot(host, { config: { agent: { inputReminders: { holdFinish: true } } } });
    try {
      const one = await start("go", { toolNames: ["context-remaining"] });
      steerAfterFirst(one, { text: "heads up" });
      expect((await one.ended).type).toBe("completed");
      // 补充照样进上下文，后面不跟编号说明：说明里点名的工具这一跑看不见。
      expect(bodies.some((body) => contentsOf(body).includes("heads up"))).toBe(true);
      expect(bodies.join("\n")).not.toContain("[input id]");
      expect(bodies.join("\n")).not.toContain("[unacknowledged-input]");
      expect(one.seen.some((event) => event.type === "model-response-repair")).toBe(false);
      expect(bodies.every((body) => !toolNamesOf(body).includes("acknowledge-inputs"))).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("带进来的排队输入，名单里没有 acknowledge-inputs", () => {
  it("原文照样放在本轮任务之后，后面不跟编号说明", async () => {
    const { host, bodies } = scripted(() => says("done"));
    const { runtime, session, start } = await boot(host);
    try {
      const queued = await session.queueInput({ text: "queued by the app" });
      const one = await start("go", { queued: [queued.inputId], toolNames: ["context-remaining"] });
      expect((await one.ended).type).toBe("completed");
      expect(contentsOf(bodies[0]).some((content) => content.includes("queued by the app"))).toBe(true);
      expect(bodies[0]).not.toContain("[input id]");
      expect(bodies[0]).not.toContain(`has the id ${queued.inputId}`);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("收工前挡一次（holdFinish）", () => {
  it("关着（默认）：读到没说明也照常 completed，零挡；打开：挡次数等于上限、最终 completed 不是失败、提醒只写编号", async () => {
    const closed = async (hold: boolean) => {
      const { host, bodies } = scripted(({ n }) => (n === 0 ? says("first") : says("the answer")));
      const { runtime, start } = await boot(host, { config: { agent: { inputReminders: { holdFinish: hold } } } });
      try {
        const one = await start("go");
        const asked = steerAfterFirst(one, { text: "PRIVATE-WORDS please" });
        const end = await one.ended;
        const { steerId } = (await Promise.all(asked))[0]!;
        return { end, repairs: one.seen.filter((event) => event.type === "model-response-repair" && event.reason === "input-unacknowledged").length, bodies, steerId, seen: one.seen };
      } finally {
        await runtime.shutdown();
      }
    };
    const off = await closed(false);
    expect(off.end.type).toBe("completed");
    expect(off.repairs).toBe(0);
    const on = await closed(true);
    expect(on.end.type).toBe("completed");
    expect(on.repairs).toBe(2);
    expect(on.bodies).toHaveLength(4);
    const held = contentsOf(on.bodies[3]).filter((content) => content.includes("not been acknowledged"));
    expect(held).toHaveLength(2);
    expect(held.join("\n")).toContain(on.steerId);
    expect(held.join("\n")).not.toContain("PRIVATE-WORDS");
  });

  it("挡了之后说明了就放行；只剩最后一轮时不挡（结局不被改写成轮次耗尽）", async () => {
    const { host } = scripted(({ n, ids }) =>
      n === 0 ? says("first") : n === 1 ? says("answer without ack") : n === 2 ? calls(ack("ack", [{ input: ids[0], treatment: "noted" }])) : says("answer"));
    const { runtime, start } = await boot(host, { config: { agent: { inputReminders: { holdFinish: true } } } });
    try {
      const one = await start("go");
      steerAfterFirst(one, { text: "heads up" });
      expect((await one.ended).type).toBe("completed");
      expect(one.seen.filter((event) => event.type === "model-response-repair" && event.reason === "input-unacknowledged")).toHaveLength(1);
      expect(acknowledged(one.seen)).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
    const last = scripted(({ n }) => (n === 0 ? says("first") : says("final answer")));
    const again = await boot(last.host, { config: { agent: { inputReminders: { holdFinish: true } } } });
    try {
      // 两轮：第二轮就是最后一轮，不能再挡。
      const one = await again.start("go", { maxTurns: 2 });
      steerAfterFirst(one, { text: "heads up" });
      expect((await one.ended).type).toBe("completed");
      expect(one.seen.some((event) => event.type === "model-response-repair" && event.reason === "input-unacknowledged")).toBe(false);
    } finally {
      await again.runtime.shutdown();
    }
  });
});

describe("工具在各模式里都在", () => {
  it("plan、ask 模式的工具名单里有它", async () => {
    for (const mode of ["plan", "ask"]) {
      const { host, bodies } = scripted(() => says("hello"));
      const { runtime, start } = await boot(host);
      try {
        const one = await start("go", { mode });
        expect((await one.ended).type).toBe("completed");
        expect(toolNamesOf(bodies[0])).toContain("acknowledge-inputs");
      } finally {
        await runtime.shutdown();
      }
    }
  });

  it("workspace:app（只用 App 自己的工具）里可用：点名它就在名单里，说明照常落账", async () => {
    const { host, bodies } = scripted(({ n, ids }) =>
      n === 0 ? says("first") : n === 1 ? calls(ack("ack", [{ input: ids[0], treatment: "answered" }])) : says("done"));
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true } });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const session = await runtime.sessions.create();
      const seen: ModelEvent[] = [];
      const started = await runtime.startAgentRun({
        session,
        workspace: "app",
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }] },
        agent: { idempotencyKey: "handling-app-mode", toolNames: ["acknowledge-inputs"] },
      });
      const ended = waitTerminal(started.run, seen);
      started.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") void started.control.steer({ text: "what time is it?" });
      });
      expect((await ended).type).toBe("completed");
      expect(toolNamesOf(bodies[0])).toEqual(["acknowledge-inputs"]);
      expect(projectInputReceipts(seen)[0]).toMatchObject({ state: "read", handling: { treatment: "answered" } });
    } finally {
      await runtime.shutdown();
    }
  });
});

/**
 * 说明账本身的状态矩阵（确定性，不起模型）：公开入口覆盖不到的几种「还没读到」的区别。
 * 账只是这一跑内存里的一份状态；对外行为都在上面经公开入口验过了。
 */
describe("说明账：还没读到的几种", () => {
  // 直接造账：这一轮三种有条件的目标都提了。
  const OFFERED = { appRef: true, boardNode: true, todo: true };
  const make = (limits = { max: 2, holdFinish: false }) => {
    const events: ModelEvent[] = [];
    const ledger = createInputHandling({ emit: (event) => events.push(event), limits });
    return { ledger, events };
  };
  const code = async (act: () => Promise<unknown>): Promise<string | undefined> => {
    try {
      await act();
      return undefined;
    } catch (error) {
      return (error as PrologueError).code;
    }
  };

  it("还在队里、放进上下文还没等到被留下的回复、撤回的、编出来的：都是 AGENT_INPUT_NOT_READ，零落账；读到之后才收", async () => {
    const { ledger, events } = make();
    ledger.noteAccepted("queued");
    ledger.noteAccepted("applied");
    ledger.noteApplied("applied");
    ledger.noteAccepted("dropped");
    ledger.noteWithdrawn("dropped");
    const item = (input: string) => [{ input, treatment: "noted" }];
    for (const id of ["queued", "applied", "dropped", "made-up"]) {
      expect(await code(() => ledger.acknowledge(item(id), { targets: OFFERED })), id).toBe("AGENT_INPUT_NOT_READ");
    }
    expect(events).toEqual([]);
    ledger.noteReplyKept("call-1");
    ledger.noteRead(["applied"], "call-1");
    await expect(ledger.acknowledge(item("applied"), { toolCallId: "t1", targets: OFFERED })).resolves.toContain("declaration");
    expect(events).toEqual([{ type: "inputs-acknowledged", callId: "call-1", toolCallId: "t1",
      items: [{ steerId: "applied", treatment: "noted", targets: [], impacts: [] }] }]);
  });

  it("报错只点这一轮收的目标种类", async () => {
    const { ledger } = make();
    ledger.noteApplied("a");
    ledger.noteReplyKept("c");
    ledger.noteRead(["a"], "c");
    const none = { targets: { appRef: false, boardNode: false, todo: false } };
    const message = async (item: unknown, at = none) => {
      try {
        await ledger.acknowledge([item], at);
        return "";
      } catch (error) {
        return (error as PrologueError).message;
      }
    };
    expect(await message({ input: "a", treatment: "later-step" })).toContain('"later-step" needs a note saying which step.');
    expect(await message({ input: "a", treatment: "new-task" })).toContain('"new-task" needs a note saying what.');
    expect(await message({ input: "a", treatment: "noted", targets: [{ kind: "goal", id: "g" }] })).toContain("target kind must be one of: input, pending.");
    expect(await message({ input: "a", treatment: "later-step" }, { targets: { appRef: false, boardNode: false, todo: true } }))
      .toContain('"later-step" needs a todo target, or a note saying which step.');
    expect(await message({ input: "a", treatment: "new-task" }, { targets: { appRef: true, boardNode: false, todo: false } }))
      .toContain('"new-task" needs a note saying what, or an app-ref target for the task already created.');
    expect(await message({ input: "a", treatment: "later-step" }, { targets: OFFERED }))
      .toContain('"later-step" needs a board-node, todo or app-ref target, or a note saying which step.');
  });

  it("没提 todo 时硬写 todo：AGENT_INPUT_REF_REJECTED，零落账，拒之前一次清单都不读；提了才按清单核", async () => {
    let reads = 0;
    const events: ModelEvent[] = [];
    const ledger = createInputHandling({
      emit: (event) => events.push(event),
      limits: { max: 2, holdFinish: false },
      todoIds: () => { reads += 1; return ["t"]; },
    });
    ledger.noteApplied("a");
    ledger.noteReplyKept("c");
    ledger.noteRead(["a"], "c");
    const item = [{ input: "a", treatment: "later-step", targets: [{ kind: "todo", id: "t" }] }];
    expect(await code(() => ledger.acknowledge(item, { targets: { ...OFFERED, todo: false } }))).toBe("AGENT_INPUT_REF_REJECTED");
    expect(reads).toBe(0);
    expect(events).toEqual([]);
    await expect(ledger.acknowledge(item, { targets: OFFERED })).resolves.toContain("declaration");
    expect(reads).toBe(1);
    expect(events).toHaveLength(1);
  });

  it("解析器等待中这一跑被取消：不落账", async () => {
    let cancelled = false;
    const events: ModelEvent[] = [];
    const ledger = createInputHandling({
      emit: (event) => events.push(event),
      limits: { max: 2, holdFinish: false },
      isCancelled: () => cancelled,
      resolveAppRef: async () => { cancelled = true; return true; },
    });
    ledger.noteApplied("a");
    ledger.noteReplyKept("c");
    ledger.noteRead(["a"], "c");
    expect(await code(() => ledger.acknowledge([{ input: "a", treatment: "later-step", targets: [{ kind: "app-ref", id: "x" }] }], { targets: OFFERED }))).toBe("CANCELLED");
    expect(events).toEqual([]);
  });

  it("提醒：同一段回复只一次；说明过的不再提醒；到上限不再提醒；holdFinish 把这段回复将要读到的也算上，受同一上限约束", async () => {
    const { ledger } = make({ max: 2, holdFinish: true });
    ledger.noteApplied("a");
    // 还没读到：批末提醒不点它；收工前挡要把它算上。
    ledger.noteReplyKept("c1");
    expect(ledger.reminder()).toBeUndefined();
    const hold = ledger.holdFinish();
    expect(hold).toContain("a");
    ledger.noteRead(["a"], "c1");
    ledger.noteReplyKept("c2");
    expect(ledger.reminder()).toContain("a");
    expect(ledger.reminder()).toBeUndefined();
    // 两次用完（一次挡、一次批末）：不再提醒，不再挡。
    ledger.noteReplyKept("c3");
    expect(ledger.reminder()).toBeUndefined();
    expect(ledger.holdFinish()).toBeUndefined();
  });
});
