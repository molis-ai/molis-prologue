import { describe, expect, it } from "vitest";
import {
  createPrologueError,
  createRuntime,
  isTerminalEventType,
  type HookContext,
  type ModelEvent,
  type PrologueHost,
  type Runtime,
  type ToolRegistration,
  type ToolRunner,
} from "../src/index.js";
import { COLLABORATION_ID_CHARS, runningStepOf } from "../src/orchestration/core/run-collaboration.js";
import { ORIGIN_STAMP_CHARS } from "../src/effect-policy/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

/**
 * BL-162「调用归属」：一笔副作用准备时，它的归属（`EffectOrigin`）上记着是哪次工具调用（`toolCall`）、
 * 哪一次模型调用（`modelCall`，就是那次调用的 `usage-recorded.callId`），和——说得清时——任务图上的哪一步（`step`）。
 *
 * 这三项在引擎那几条路上由引擎盖：来自循环手里的事实，不读工具参数，不按时间先后推断。它们只作关联，不作授权，
 * 也不进指纹（BL162-15）。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const START = {
  protocol: "anthropic-compatible" as const,
  endpoint: "https://api.anthropic.com/v1/messages",
  model: "primary",
};

/* ---- Anthropic 兼容线：一个 tool_use 块到 content_block_stop 就是完整的。 ---- */
const aTool = (index: number, id: string, name: string, args: Record<string, unknown>) => [
  `data: {"type":"content_block_start","index":${index},"content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":{}}}\n`,
  `data: {"type":"content_block_delta","index":${index},"delta":{"type":"input_json_delta","partial_json":${JSON.stringify(JSON.stringify(args))}}}\n`,
  `data: {"type":"content_block_stop","index":${index}}\n`,
];
const aText = (index: number, text: string) => [
  `data: {"type":"content_block_start","index":${index},"content_block":{"type":"text","text":""}}\n`,
  `data: {"type":"content_block_delta","index":${index},"delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
  `data: {"type":"content_block_stop","index":${index}}\n`,
];
const A_STOP = 'data: {"type":"message_stop"}\n';
const turn = (...frames: readonly (readonly string[] | string)[]) => ({ frames: frames.flat() });

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function usageCalls(seen: readonly ModelEvent[]): string[] {
  return seen.flatMap((event) => (event.type === "usage-recorded" ? [event.callId] : []));
}

function ended(seen: readonly ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      const end = seen.find((event) => isTerminalEventType(event.type));
      if (end !== undefined) {
        clearInterval(timer);
        resolve(end);
      } else if (Date.now() - started > 10_000) {
        clearInterval(timer);
        reject(new Error("the run did not end"));
      }
    }, 5);
  });
}

/** 一块任务图：`root` 归这条会话，`c1` 是它底下的一步（没有人认领，只用来让一个后代也在跑）。 */
async function placedOn(runtime: Runtime) {
  const session = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, {
    keepFinished: 5,
    nodes: [
      { id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
      { id: "c1", title: "child", dependsOn: [], onFailure: "block-for-human", parent: "root" },
    ],
  });
  return { session, board, collaboration: { board: board.ref.id, node: "root" } };
}

describe("调用归属：待批记着是哪次调用、哪次模型调用、哪一步（BL-162）", () => {
  async function approving(input: {
    readonly turns: readonly { readonly frames: readonly string[] }[];
    readonly bind: boolean;
    /** 给了就是 App 自己的执行器：门留在经纪人那一层（`proposalFor` 那条路），不是工作区那一层。 */
    readonly runTool?: ToolRunner;
    /** 给了就把 Host 包一层再交给 Runtime（例如让它给出超长的模型调用编号）。 */
    readonly wrapHost?: (host: PrologueHost) => PrologueHost;
    /** 每见一笔待批，在点允许之前做的事（第几笔从 0 数）。 */
    readonly beforeAnswer?: (at: number, runtime: Runtime, board: Awaited<ReturnType<typeof placedOn>>["board"] | undefined) => Promise<void>;
  }) {
    const memory = createMemoryHost({ network: { model: true }, script: { turns: [...input.turns] } });
    const host = input.wrapHost === undefined ? memory : input.wrapHost(memory);
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const placed = input.bind ? await placedOn(runtime) : undefined;
    const session = placed?.session ?? (await runtime.sessions.create());
    const seen: ModelEvent[] = [];
    const origins: { readonly pending: unknown; readonly effect: unknown }[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      ...(placed === undefined ? {} : { collaboration: placed.collaboration }),
      rootRef: grant.ref,
      start: { ...START, credentialRef: cred.ref, messages: [{ role: "user", text: "go" }] },
      agent: { idempotencyKey: `call-attr-${Math.random()}`, mode: "build" },
      ...(input.runTool === undefined ? {} : { runTool: input.runTool }),
    });
    let at = 0;
    run.subscribe((event) => {
      seen.push(event);
      if (event.type !== "awaiting-approval") {
        return;
      }
      const mine = at;
      at += 1;
      void (async () => {
        const pending = await runtime.effects.pendings.read(event.pendingRef);
        const effect = pending?.effectRef === undefined ? undefined : runtime.effects.get(pending.effectRef);
        origins.push({ pending: pending?.origin, effect: effect?.proposal.origin });
        await input.beforeAnswer?.(mine, runtime, placed?.board);
        await runtime.effects.pendings.answer(
          event.pendingRef,
          { kind: "effect-approval", answer: "allow" },
          await runtime.readClock(),
        );
      })();
    });
    const end = await ended(seen);
    return { runtime, session, board: placed?.board, seen, origins, end };
  }

  it("BL162-10 **绑了任务图的跑：待批的归属带 toolCall、modelCall、step，且和效果上的是同一份**", async () => {
    const { runtime, session, board, seen, origins, end } = await approving({
      bind: true,
      turns: [
        turn(aTool(0, "w1", "write", { path: "n1.md", text: "one\n" }), A_STOP),
        turn(aTool(0, "w2", "write", { path: "n2.md", text: "two\n" }), A_STOP),
        turn(aText(0, "done"), A_STOP),
      ],
      // 第一笔点允许之前，让后代 `c1` 也跑起来：第二笔准备时它也在 `running`。
      beforeAnswer: async (at, rt, placed) => {
        if (at === 0 && placed !== undefined) {
          await rt.boards.transition({ ref: placed.ref, nodeId: "c1", to: "running" });
        }
      },
    });
    expect(end.type).toBe("completed");
    const calls = usageCalls(seen);
    expect(calls).toHaveLength(3);
    expect(new Set(calls).size).toBe(3);

    expect(origins).toHaveLength(2);
    // 第一笔：模型第 1 次回复里的 w1；这时只有 root 在跑。
    expect(origins[0]?.pending).toStrictEqual({
      session: session.ref.id,
      run: expect.any(String),
      toolCall: "w1",
      modelCall: calls[0],
      step: { board: board!.ref.id, node: "root", generation: 1 },
    });
    // 第二笔：模型第 2 次回复里的 w2——另一个调用、另一次模型调用。后代 `c1` 也在跑，但这一笔经的是这一跑自己的门，
    // 它的步骤仍是绑定节点 root：后代不盖，也不挡（`c1` 若有自己的执行者，那一跑的写盖它自己的步骤）。
    expect(origins[1]?.pending).toStrictEqual({
      session: session.ref.id,
      run: expect.any(String),
      toolCall: "w2",
      modelCall: calls[1],
      step: { board: board!.ref.id, node: "root", generation: 1 },
    });
    // 过门时的归属和待批、和效果上记的是同一份。
    expect(origins[0]?.effect).toStrictEqual(origins[0]?.pending);
    expect(origins[1]?.effect).toStrictEqual(origins[1]?.pending);
    await runtime.shutdown();
  }, 20_000);

  it("BL162-11 **没绑任务图的跑：两个编号照记，没有 step**", async () => {
    const { runtime, session, seen, origins, end } = await approving({
      bind: false,
      turns: [turn(aTool(0, "w1", "write", { path: "n1.md", text: "one\n" }), A_STOP), turn(aText(0, "done"), A_STOP)],
    });
    expect(end.type).toBe("completed");
    const calls = usageCalls(seen);
    expect(origins).toHaveLength(1);
    const origin = origins[0]?.pending as Record<string, unknown>;
    expect(origin).toStrictEqual({
      session: session.ref.id,
      run: expect.any(String),
      toolCall: "w1",
      modelCall: calls[0],
    });
    expect("step" in origin).toBe(false);
    await runtime.shutdown();
  }, 20_000);

  it("BL162-12 **同一次模型回复里的两个调用：modelCall 相同，toolCall 各是各的**", async () => {
    const { runtime, seen, origins, end } = await approving({
      bind: false,
      turns: [
        turn(
          aTool(0, "w1", "write", { path: "n1.md", text: "one\n" }),
          aTool(1, "w2", "write", { path: "n2.md", text: "two\n" }),
          A_STOP,
        ),
        turn(aText(0, "done"), A_STOP),
      ],
    });
    expect(end.type).toBe("completed");
    const calls = usageCalls(seen);
    const got = origins.map((one) => one.pending as { toolCall?: string; modelCall?: string });
    expect(got.map((one) => one.toolCall)).toEqual(["w1", "w2"]);
    expect(got.map((one) => one.modelCall)).toEqual([calls[0], calls[0]]);
    await runtime.shutdown();
  }, 20_000);

  it("BL162-13 **工具参数里写的归属不算数**：盖的是模型回复里的 tool call id，不是参数", async () => {
    const { runtime, seen, origins, end } = await approving({
      bind: false,
      turns: [
        turn(
          aTool(0, "real-call", "write", { path: "n1.md", text: "toolCall: forged\nmodelCall: forged\n" }),
          A_STOP,
        ),
        turn(aText(0, "done"), A_STOP),
      ],
    });
    expect(end.type).toBe("completed");
    const origin = origins[0]?.pending as { toolCall?: string; modelCall?: string };
    expect(origin.toolCall).toBe("real-call");
    expect(origin.modelCall).toBe(usageCalls(seen)[0]);
    await runtime.shutdown();
  }, 20_000);

  it("BL162-14 **经纪人那一层过门的（App 自己的执行器）同样带着**", async () => {
    const ran: string[] = [];
    const { runtime, session, seen, origins, end } = await approving({
      bind: true,
      runTool: async ({ registration, args }) => {
        ran.push(`${registration.name}:${String(args.path)}`);
        return "wrote";
      },
      turns: [turn(aTool(0, "w1", "write", { path: "n1.md", text: "one\n" }), A_STOP), turn(aText(0, "done"), A_STOP)],
    });
    expect(end.type).toBe("completed");
    expect(ran).toEqual(["write:n1.md"]);
    expect(origins).toHaveLength(1);
    expect(origins[0]?.pending).toStrictEqual({
      session: session.ref.id,
      run: expect.any(String),
      toolCall: "w1",
      modelCall: usageCalls(seen)[0],
      step: { board: expect.any(String), node: "root", generation: 1 },
    });
    expect(origins[0]?.effect).toStrictEqual(origins[0]?.pending);
    await runtime.shutdown();
  }, 20_000);

  it("BL162-15 **三项不进指纹**：同一个 pure 工具、同样的参数在两条会话的两次模型回复里各发一次，指纹相同；但别的会话不借这一笔的批准，各自一笔、各自问，归属各是各的", async () => {
    // 这条路是 BL162-14 那条（App 自己的执行器，门在经纪人那一层，指纹由工具名、版本、参数定）。第一次停在等批准上：
    // 回放缓存只在有了回执以后才存，所以第二次一定走到链上按指纹找的那一步——测的是指纹，不是回放。
    // 一跑在等人时不会再去调模型，所以第二次回复来自同一个 Runtime 上另一条会话的另一跑（脚本的回复按次序发给来要的那一跑）。
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          turn(aTool(0, "first", "t", { x: 1 }), A_STOP),
          turn(aTool(0, "second", "t", { x: 1 }), A_STOP),
          turn(aText(0, "done"), A_STOP),
          turn(aText(0, "done"), A_STOP),
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "tool" as const } }],
    });
    const pure: ToolRegistration = {
      name: "t",
      description: "does a thing",
      parameters: { type: "object", properties: {}, additionalProperties: true },
      effectKind: "local_write",
      timeoutMs: 1000,
      idempotent: true,
    };
    runtime.tools.register(pure);
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const ran: string[] = [];
    const runTool: ToolRunner = async ({ registration }) => {
      ran.push(registration.name);
      return "did";
    };
    const start = async (label: string) => {
      const session = await runtime.sessions.create();
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: { ...START, credentialRef: cred.ref, messages: [{ role: "user", text: label }] },
        agent: { idempotencyKey: `call-attr-fp-${label}-${Math.random()}`, mode: "build" },
        runTool,
      });
      const awaiting = await new Promise<Extract<ModelEvent, { type: "awaiting-approval" }>>((resolve) => {
        run.subscribe((event) => {
          seen.push(event);
          if (event.type === "awaiting-approval") resolve(event);
        });
      });
      return { session, run, seen, awaiting };
    };
    const a = await start("a");
    const b = await start("b");

    const aCalls = usageCalls(a.seen);
    const bCalls = usageCalls(b.seen);
    expect(aCalls).toHaveLength(1);
    expect(bCalls).toHaveLength(1);
    expect(bCalls[0]).not.toBe(aCalls[0]);
    // 指纹相同（三项不进指纹），可另一条会话不接着用这一笔：各自一笔、各自一条等待。
    expect(runtime.effects.get(b.awaiting.effectRef)?.proposal.inputFingerprint)
      .toBe(runtime.effects.get(a.awaiting.effectRef)?.proposal.inputFingerprint);
    expect(b.awaiting.effectRef).not.toStrictEqual(a.awaiting.effectRef);
    expect(b.awaiting.pendingRef).not.toStrictEqual(a.awaiting.pendingRef);
    const pending = await runtime.effects.pendings.read(a.awaiting.pendingRef);
    const effect = runtime.effects.get(a.awaiting.effectRef);
    // 归属留第一个提案人的：第一跑、它那次模型调用、它那个调用。
    expect(pending?.origin).toStrictEqual({
      session: a.session.ref.id,
      run: a.run.ref.id,
      toolCall: "first",
      modelCall: aCalls[0],
    });
    expect(effect?.proposal.origin).toStrictEqual(pending?.origin);

    expect((await runtime.effects.pendings.read(b.awaiting.pendingRef))?.origin).toMatchObject({
      session: b.session.ref.id,
      run: b.run.ref.id,
      modelCall: bCalls[0],
    });
    for (const one of [a, b]) {
      await runtime.effects.pendings.answer(
        one.awaiting.pendingRef,
        { kind: "effect-approval", answer: "deny" },
        await runtime.readClock(),
      );
    }
    await Promise.all([ended(a.seen), ended(b.seen)]);
    expect(ran).toEqual([]);
    await runtime.shutdown();
  }, 20_000);

  /** 归属里编号（toolCall、modelCall）最多留 256 个字符（`ORIGIN_STAMP_CHARS`，K2）；超长的截到这么长（E-06）。 */
  const AT_LIMIT = 256;

  it("BL162-16 **服务商给的 tool call id 超长（K2 / E-06）**：截到上限照盖，调用照常完成；正好等于上限的原样盖", async () => {
    const tooLong = "x".repeat(AT_LIMIT + 1);
    const atLimit = "y".repeat(AT_LIMIT);
    const { runtime, session, seen, origins, end } = await approving({
      bind: false,
      turns: [
        turn(aTool(0, tooLong, "write", { path: "n1.md", text: "one\n" }), A_STOP),
        turn(aTool(0, atLimit, "write", { path: "n2.md", text: "two\n" }), A_STOP),
        turn(aText(0, "done"), A_STOP),
      ],
    });
    // 引擎自己不会盖出归属收不下的值：这一次工具调用没有因此失败，两笔写都过了门、被人点头、跑完了。
    expect(end.type).toBe("completed");
    const results = seen.filter((event) => event.type === "tool-result");
    expect(results.map((event) => event.outcome)).toEqual(["returned", "returned"]);
    const calls = usageCalls(seen);
    expect(origins).toHaveLength(2);
    const first = origins[0]?.pending as Record<string, unknown>;
    // 超长的那一项截到上限照记，别的照记。
    expect(first).toStrictEqual({ session: session.ref.id, run: expect.any(String), toolCall: "x".repeat(AT_LIMIT), modelCall: calls[0] });
    expect(origins[0]?.effect).toStrictEqual(origins[0]?.pending);
    // 等于上限的整个原样记下。
    expect(origins[1]?.pending).toStrictEqual({
      session: session.ref.id,
      run: expect.any(String),
      toolCall: atLimit,
      modelCall: calls[1],
    });
    await runtime.shutdown();
  }, 20_000);

  it("BL162-17 **Host 给的模型调用编号超长（K2 / E-06）**：modelCall 截到上限照盖，toolCall 照盖，调用照常完成；正好等于上限的原样盖", async () => {
    // 模型调用的编号是 Host 句柄的 id，Host 想给多长就多长。包一层 Host，让第 1 次调用的句柄 id 长一个字符、第 2 次正好等于上限。
    let issued = 0;
    // 对外给的是补长了的 id；回到 Host 手里的仍是它自己发的那一个。
    const realOf = new Map<string, string>();
    const real = (handle: { readonly id: string }) => ({ id: realOf.get(handle.id) ?? handle.id });
    const lengthened = (inner: PrologueHost): PrologueHost => ({
      ...inner,
      async prepareModelNetwork(input) {
        const handle = await inner.prepareModelNetwork(input);
        issued += 1;
        const padded = handle.id + "h".repeat((issued === 1 ? AT_LIMIT + 1 : AT_LIMIT) - handle.id.length);
        realOf.set(padded, handle.id);
        return { id: padded };
      },
      executeModelNetwork: (input) => inner.executeModelNetwork({ ...input, handle: real(input.handle) }),
      cancelModelNetwork: (handle) => inner.cancelModelNetwork(real(handle)),
      inspectModelNetwork: (handle) => inner.inspectModelNetwork(real(handle)),
    });
    const { runtime, session, seen, origins, end } = await approving({
      bind: false,
      wrapHost: lengthened,
      turns: [
        turn(aTool(0, "w1", "write", { path: "n1.md", text: "one\n" }), A_STOP),
        turn(aTool(0, "w2", "write", { path: "n2.md", text: "two\n" }), A_STOP),
        turn(aText(0, "done"), A_STOP),
      ],
    });
    expect(end.type).toBe("completed");
    const results = seen.filter((event) => event.type === "tool-result");
    expect(results.map((event) => event.outcome)).toEqual(["returned", "returned"]);
    const calls = usageCalls(seen);
    // 句柄 id 是真的那么长（事件上的 `usage-recorded.callId` 不受影响），归属上第一笔记的是截到上限的那一段。
    expect(calls.map((id) => id.length).slice(0, 2)).toEqual([AT_LIMIT + 1, AT_LIMIT]);
    expect(origins).toHaveLength(2);
    const first = origins[0]?.pending as Record<string, unknown>;
    expect(first).toStrictEqual({ session: session.ref.id, run: expect.any(String), toolCall: "w1", modelCall: calls[0]!.slice(0, AT_LIMIT) });
    expect(origins[1]?.pending).toStrictEqual({
      session: session.ref.id,
      run: expect.any(String),
      toolCall: "w2",
      modelCall: calls[1],
    });
    await runtime.shutdown();
  }, 20_000);

  it("BL162-18 **绑定过的步骤一定收得下（K2）**：板与节点编号的绑定上限不超过归属编号的上限，上面写死的 256 就是那个上限", () => {
    // `step` 由 `runningStepOf` 直接盖上：绑定上限一旦比归属上限宽，绑在长编号节点上的跑记下的板与节点编号就是截过的，
    // 和任务图上的对不上。
    expect(COLLABORATION_ID_CHARS).toBeLessThanOrEqual(ORIGIN_STAMP_CHARS);
    expect(ORIGIN_STAMP_CHARS).toBe(AT_LIMIT);
  });
});

/* ---- 流式边收边跑：提前开跑的读，modelCall 也是它自己那一次 ---- */

function latch(label: string, ms = 3_000) {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    open: () => open(),
    wait: () =>
      Promise.race([
        opened,
        sleep(ms).then(() => {
          throw new Error(`${label} did not happen while the model was still streaming`);
        }),
      ]),
  };
}

/** 前 `keep` 帧照常交出去，后面的攥着，等 `gate` 放行才交：这一段时间里模型「还在说话」。 */
function gatedHost(
  inner: PrologueHost,
  keep: number,
  gate: () => Promise<void>,
  marks: { streamEndedAt?: number },
): PrologueHost {
  return {
    ...inner,
    async executeModelNetwork(input) {
      let delivered = 0;
      const held: string[] = [];
      const outcome = await inner.executeModelNetwork({
        ...input,
        onFrame: (frame: string) => {
          if (delivered < keep) {
            delivered += 1;
            input.onFrame(frame);
            return;
          }
          held.push(frame);
        },
      });
      if (held.length > 0) {
        await gate();
        for (const frame of held) input.onFrame(frame);
      }
      marks.streamEndedAt ??= Date.now();
      return outcome;
    },
  };
}

describe("调用归属：提前开跑的读也带着自己那一次的 modelCall（BL-162）", () => {
  it("BL162-20 **第 1 轮的读在流结束前开跑，第 2 轮 [写, 读] 一个都不提前：每个调用的 modelCall 都是它所在那一轮的**", async () => {
    const started = latch("the early read");
    const marks: { streamEndedAt?: number } = {};
    const inner = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          // 前三帧是那个 tool_use 块，后面的正文攥着。
          turn(aTool(0, "r1", "read", { path: "a.ts" }), aText(1, "tail"), A_STOP),
          turn(aTool(0, "w1", "write", { path: "n1.md", text: "one\n" }), aTool(1, "r2", "read", { path: "a.ts" }), A_STOP),
          turn(aText(0, "done"), A_STOP),
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const runtime = await createRuntime({
      app: APP,
      host: gatedHost(inner, 3, started.wait, marks),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
    });
    const heard: HookContext[] = [];
    runtime.hooks.register({
      id: "watch",
      event: "tool-before",
      handler: (context: HookContext) => {
        heard.push(context);
        return { kind: "allow" };
      },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const log: { name: string; at: number }[] = [];
    const runTool: ToolRunner = async ({ registration, args }) => {
      log.push({ name: registration.name, at: Date.now() });
      if (registration.name === "read") {
        if (log.length === 1) started.open();
        await sleep(5);
        return `content of ${String(args.path)}`;
      }
      return `wrote ${String(args.path)}`;
    };
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: { ...START, credentialRef: cred.ref, messages: [{ role: "user", text: "look" }] },
      agent: { idempotencyKey: `call-attr-early-${Math.random()}`, mode: "build" },
      runTool,
    });
    run.subscribe((event) => seen.push(event));
    expect((await ended(seen)).type).toBe("completed");

    // 这一条测的就是提前开跑那条路：第一个读确实在流结束前开了跑。
    expect(log[0]?.name).toBe("read");
    expect(log[0]!.at).toBeLessThanOrEqual(marks.streamEndedAt!);

    const calls = usageCalls(seen);
    expect(calls).toHaveLength(3);
    const byCall = new Map(heard.map((context) => [context.origin?.toolCall, context.origin?.modelCall]));
    expect(byCall.get("r1")).toBe(calls[0]);
    expect(byCall.get("w1")).toBe(calls[1]);
    expect(byCall.get("r2")).toBe(calls[1]);
    expect(heard.every((context) => context.origin?.step === undefined)).toBe(true);
    await runtime.shutdown();
  }, 20_000);
});

/* ---- AskUser：事件上的归属 ---- */

describe("调用归属：提问的事件上带着同样几项（BL-162）", () => {
  it("BL162-30 **awaiting-input 的 origin 有 toolCall、modelCall、step**", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          {
            frames: [
              `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"q1","function":{"name":"ask-user","arguments":${JSON.stringify(JSON.stringify({ why: "What color?" }))}}}]}}]}\n`,
              "data: [DONE]\n",
            ],
          },
          { frames: [`data: {"choices":[{"delta":{"content":"got it"}}]}\n`, "data: [DONE]\n"] },
        ],
      },
    });
    const runtime = await createRuntime({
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
    const placed = await placedOn(runtime);
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: placed.session,
      collaboration: placed.collaboration,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "ask me" }],
      },
      agent: { idempotencyKey: `call-attr-ask-${Math.random()}`, mode: "build", toolNames: ["ask-user"] },
    });
    const asked = new Promise<Extract<ModelEvent, { type: "awaiting-input" }>>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "awaiting-input") resolve(event);
      });
    });
    const event = await asked;
    expect(event.origin).toStrictEqual({
      session: placed.session.ref.id,
      run: expect.any(String),
      toolCall: "q1",
      modelCall: usageCalls(seen)[0],
      step: { board: placed.board.ref.id, node: "root", generation: 1 },
    });
    // 待答的那笔上记的是同一份。
    expect((await runtime.effects.pendings.read(event.pendingRef))?.origin).toStrictEqual(event.origin);
    await runtime.effects.pendings.answer(event.pendingRef, { kind: "text", text: "blue" }, await runtime.readClock());
    expect((await ended(seen)).type).toBe("completed");
    await runtime.shutdown();
  }, 20_000);
});

/* ---- step：只认绑定节点，后代不看 ---- */

describe("调用归属：任务图上的哪一步（BL-162）", () => {
  const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

  /** root ← c1 ← g1，另有 c2（root 的另一个孩子）和互不相干的 x。 */
  async function treeOf() {
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`);
    const board = await boardOf(boards, {
      nodes: [
        { id: "root", title: "root", ...NODE },
        { id: "c1", title: "c1", ...NODE, parent: "root" },
        { id: "g1", title: "g1", ...NODE, parent: "c1" },
        { id: "c2", title: "c2", ...NODE, parent: "root" },
        { id: "x", title: "x", ...NODE },
      ],
    });
    const run = async (...ids: readonly string[]) => {
      for (const nodeId of ids) await boards.transition({ ref: board.ref, nodeId, to: "running" });
    };
    const binding = { board: board.ref.id, node: "root", generation: 1 };
    return { boards, board, run, binding };
  }

  it("BL162-40 一个都没在跑：不盖", async () => {
    const { boards, binding } = await treeOf();
    expect(runningStepOf(boards, binding)).toBeUndefined();
  });

  it("BL162-41 只有绑定节点自己在跑：就是它，带它的代次", async () => {
    const { boards, run, binding } = await treeOf();
    await run("root");
    expect(runningStepOf(boards, binding)).toStrictEqual({ board: binding.board, node: "root", generation: 1 });
  });

  it("BL162-42 绑定节点不在跑、只有后代在跑（孩子或孙子）：不盖后代——后代那一步由它自己的执行者盖", async () => {
    const one = await treeOf();
    await one.run("c1");
    expect(runningStepOf(one.boards, one.binding)).toBeUndefined();
    const two = await treeOf();
    await two.run("g1");
    expect(runningStepOf(two.boards, two.binding)).toBeUndefined();
    // 这一跑把自己那一步报成 blocked（在等子任务）或 failed 之后接着写：子任务还在跑，也不记到它头上。
    // （底下还有没做完的步骤时它报不成 succeeded，见 taskboard-schedule 的父步骤那几条。）
    for (const to of ["blocked", "failed"] as const) {
      const reported = await treeOf();
      await reported.run("root", "c1");
      await reported.boards.transition({ ref: reported.board.ref, nodeId: "root", to });
      expect(runningStepOf(reported.boards, reported.binding)).toBeUndefined();
    }
  });

  it("BL162-43 后代在跑不挡绑定节点：绑定节点在跑就是它；只有后代在跑（一个或几个）就不盖", async () => {
    const both = await treeOf();
    await both.run("root", "c1");
    expect(runningStepOf(both.boards, both.binding)).toStrictEqual({ board: both.binding.board, node: "root", generation: 1 });
    const all = await treeOf();
    await all.run("root", "c1", "g1", "c2");
    expect(runningStepOf(all.boards, all.binding)).toStrictEqual({ board: all.binding.board, node: "root", generation: 1 });
    const siblings = await treeOf();
    await siblings.run("c1", "c2");
    expect(runningStepOf(siblings.boards, siblings.binding)).toBeUndefined();
    const nested = await treeOf();
    await nested.run("c1", "g1");
    expect(runningStepOf(nested.boards, nested.binding)).toBeUndefined();
  });

  it("BL162-44 子树之外的节点不算：它在跑不挡 root，它单独在跑也不会被认成这一跑的步骤", async () => {
    const withRoot = await treeOf();
    await withRoot.run("root", "x");
    expect(runningStepOf(withRoot.boards, withRoot.binding)).toStrictEqual({
      board: withRoot.binding.board,
      node: "root",
      generation: 1,
    });
    const alone = await treeOf();
    await alone.run("x");
    expect(runningStepOf(alone.boards, alone.binding)).toBeUndefined();
  });

  it("BL162-45 绑定节点在跑但代次已不是这一跑的（换了手）：不盖；这时有后代在跑也不改去盖后代", async () => {
    const stale = await treeOf();
    await stale.run("root");
    expect(runningStepOf(stale.boards, { ...stale.binding, generation: 2 })).toBeUndefined();
    const child = await treeOf();
    await child.run("c1");
    expect(runningStepOf(child.boards, { ...child.binding, generation: 5 })).toBeUndefined();
    const both = await treeOf();
    await both.run("root", "c1");
    expect(runningStepOf(both.boards, { ...both.binding, generation: 5 })).toBeUndefined();
  });

  it("BL162-46 收场了的不算在跑；板已经不在也不抛，只是不盖", async () => {
    const done = await treeOf();
    await done.run("root");
    await done.boards.transition({ ref: done.board.ref, nodeId: "root", to: "failed" });
    expect(runningStepOf(done.boards, done.binding)).toBeUndefined();
    expect(runningStepOf(done.boards, { board: "no-such-board", node: "root", generation: 1 })).toBeUndefined();
  });

  it("BL162-47 **只认「板不在」（K5）**：读板时别的错误照常抛出，不当成「没有步骤」吞掉", async () => {
    const { boards, run, binding } = await treeOf();
    await run("root");
    // 板读不出来，但原因不是「板不在」：存储坏了、实现有缺陷。吞掉的话，归属悄悄缺一栏，没有人知道板出了问题。
    const failing = (error: unknown): typeof boards => ({
      ...boards,
      get: () => {
        throw error;
      },
    });
    const caught = (error: unknown): unknown => {
      try {
        runningStepOf(failing(error), binding);
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    };
    const unavailable = createPrologueError("STORAGE_UNAVAILABLE", "the board store is down");
    expect(caught(unavailable)).toBe(unavailable);
    const boom = new Error("boom");
    expect(caught(boom)).toBe(boom);
    expect(caught("not even an error")).toBe("not even an error");
    // 「板不在」的错误码才是不抛、不盖：和真的没有这块板（BL162-46）一个结果。
    expect(runningStepOf(failing(createPrologueError("TASKBOARD_NOT_FOUND", "That task board does not exist.")), binding)).toBeUndefined();
    // 同一块板读得出来就照常盖：上面的结果不是因为 binding 或树本身。
    expect(runningStepOf(boards, binding)).toStrictEqual({ board: binding.board, node: "root", generation: 1 });
  });
});
