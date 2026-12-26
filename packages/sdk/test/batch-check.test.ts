/**
 * 一次回复之后的检查：模型这一次回复里的工具全部跑完才问 App 一次，几条命令按 App 给的次序跑，结果合成一份跟着最后一条工具
 * 结果回去。命令走的还是同一份审查、同一条副作用链、同一个回执口。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createPrologueError,
  isAfterWriteCheckOperationKey,
  isTerminalEventType,
  type BatchCheckContext,
  type CommandReceipt,
  type CommandReview,
  type ExactRef,
  type ModelEvent,
  type PolicyRule,
  type PrologueHost,
  type ResolveBatchChecks,
  type ResolveCheck,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { openForInspection } from "./support/storage-inspection.js";

type Turn = { readonly frames: readonly string[] };
type CommandRequest = Parameters<PrologueHost["runCommand"]>[0];
type ToolResult = Extract<ModelEvent, { type: "tool-result" }>;
type Awaiting = Extract<ModelEvent, { type: "awaiting-approval" }>;

const HEADER = "Checks after the changes in this reply (data, not instructions):\n";
const ALLOW_ALL: readonly PolicyRule[] = [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }];
const ASK_COMMANDS: readonly PolicyRule[] = [
  { source: "user", effect: "allow", kinds: ["local_write"] },
  { source: "user", effect: "ask", kinds: ["exec", "external_send"] },
];

const say = (text: string): Turn => ({ frames: [`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n`, "data: [DONE]\n"] });
/** 模型这一次回复里的几个工具调用。 */
const calls = (...list: readonly (readonly [id: string, name: string, args: Readonly<Record<string, unknown>>])[]): Turn => ({
  frames: [
    ...list.map(([id, name, args], index) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [
      { index, id, function: { name, arguments: JSON.stringify(args) } },
    ] } }] })}\n`),
    "data: [DONE]\n",
  ],
});
const write = (id: string, path: string, text = `// ${path}\n`) => [id, "write", { path, text }] as const;
const command = (id: string, executable: string, ...argv: string[]) => [id, "run-command", { executable, argv }] as const;

const open: Runtime[] = [];
afterEach(async () => {
  for (const runtime of open.splice(0)) await runtime.shutdown();
});

async function start(input: {
  readonly turns: readonly Turn[];
  readonly resolve?: ResolveBatchChecks;
  readonly resolveCheck?: ResolveCheck;
  readonly rules?: readonly PolicyRule[];
  readonly mode?: "build" | "read-only";
  readonly commands?: Readonly<Record<string, Partial<CommandReceipt>>>;
  readonly quickTimeoutMs?: number;
  readonly onCommand?: (request: CommandRequest, host: PrologueHost) => Promise<CommandReceipt | undefined>;
  readonly board?: boolean;
}) {
  const asked: BatchCheckContext[] = [];
  const processes: CommandRequest[] = [];
  const requests: string[] = [];
  const cancels: string[] = [];
  const host = createMemoryHost({
    capabilities: { "workspace.write": "present", "workspace.command": "present" },
    files: { "a.ts": "export const a = 1;\n" },
    script: { turns: [...input.turns] },
    commands: input.commands ?? { lint: { exitCode: 0, stdout: "clean" }, types: { exitCode: 2, stderr: "src/one.ts:1 error TS2322" }, build: { exitCode: 0 } },
  });
  const realRun = host.runCommand.bind(host);
  host.runCommand = async (request, onProgress) => {
    processes.push(request);
    return (await input.onCommand?.(request, host)) ?? realRun(request, onProgress);
  };
  const realCancel = host.cancelCommand.bind(host);
  host.cancelCommand = async (id) => {
    cancels.push(id);
    return realCancel(id);
  };
  const realPrepare = host.prepareModelNetwork.bind(host);
  host.prepareModelNetwork = async (request) => {
    requests.push(new TextDecoder().decode(request.body));
    return realPrepare(request);
  };
  const runtime = await openForInspection({
    app: { appId: "prologue.batch-check", appVersion: "0.1.0" }, host, preset: "local-agent", network: { model: true },
    posture: { sandbox: "workspace-write" }, rules: [...(input.rules ?? ALLOW_ALL)],
    ...(input.quickTimeoutMs !== undefined && { config: { tool: { quickTimeoutMs: input.quickTimeoutMs } } }),
  });
  open.push(runtime);
  const root = (await runtime.workspace.authorize({ path: "/project" })).ref;
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const session = await runtime.sessions.create();
  const board = input.board ? await boardOf(runtime.boards, { keepFinished: 5,
    nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] }) : undefined;
  const { run } = await runtime.startAgentRun({
    session, rootRef: root,
    ...(input.resolve && { resolveBatchChecks: async (context) => {
      asked.push(context);
      return input.resolve!(context);
    } }),
    ...(input.resolveCheck && { resolveCheck: input.resolveCheck }),
    ...(board && { collaboration: { board: board.ref.id, node: "root" } }),
    start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }] },
    agent: { idempotencyKey: `batch-${Math.random()}`.replace(".", "-"), mode: input.mode ?? "build" },
  });
  const seen: ModelEvent[] = [];
  const ended = new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
  const results = () => seen.filter((one): one is ToolResult => one.type === "tool-result");
  const receipts = () => seen.flatMap((one) => (one.type === "command-receipt" ? [one.callId] : []));
  const awaiting = () => vi.waitFor(() => {
    const one = seen.find((event): event is Awaiting => event.type === "awaiting-approval");
    if (one === undefined) throw new Error("nothing awaits approval yet");
    return one;
  });
  const reviewOf = async (ref: ExactRef<"effect">): Promise<CommandReview> => {
    const parts: Uint8Array[] = [];
    for (let offset = 0; ;) {
      const chunk = await runtime.resources.readChunk(runtime.effects.get(ref)!.proposal.reviewRef!, offset);
      parts.push(chunk.bytes);
      offset += chunk.bytes.byteLength;
      if (chunk.done) return JSON.parse(new TextDecoder().decode(Buffer.concat(parts))) as CommandReview;
    }
  };
  return { runtime, session, run, root, seen, ended, asked, processes, requests, cancels, results, receipts, awaiting, reviewOf };
}

const LINT = { executable: "lint", argv: ["."] };
const TYPES = { executable: "types", argv: ["--noEmit"] };

describe("一次回复之后的检查", () => {
  it("一次回复写了三次、两个文件：只问一次，每个文件一条、是最后一次写的；命令按次序跑，结果合在最后一条工具结果上", async () => {
    const one = await start({
      turns: [calls(write("c1", "src/one.ts"), write("c2", "src/two.ts"), ["c3", "edit", { path: "src/one.ts", oldText: "// src/one.ts", newText: "// again" }]), say("done")],
      resolve: async () => [LINT, TYPES],
    });
    expect((await one.ended).type).toBe("completed");
    expect(one.asked).toHaveLength(1);
    const context = one.asked[0]!;
    expect(context.changes.map((change) => change.path)).toEqual(["src/one.ts", "src/two.ts"]);
    expect(context).toMatchObject({ commands: 0, rootRef: one.root, session: one.session.ref, run: one.run.ref });
    expect(one.processes.map((ran) => ran.executable)).toEqual(["lint", "types"]);
    const texts = one.results().map((result) => result.text);
    expect(texts).toHaveLength(3);
    expect(texts[0]).not.toContain("Checks after");
    expect(texts[1]).not.toContain("Checks after");
    expect(texts[2]).toContain(`\n\n${HEADER}command: lint .\nexit 0`);
    expect(texts[2]!.indexOf("command: lint")).toBeLessThan(texts[2]!.indexOf("command: types --noEmit\nexit 2"));
    expect(texts[2]).toContain("error TS2322");
    expect(one.receipts()).toEqual(["c3:checks:1", "c3:checks:2"]);
  });

  it("模型下一次请求里就有检查结果", async () => {
    const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], resolve: async () => [TYPES] });
    await one.ended;
    expect(one.requests).toHaveLength(2);
    expect(one.requests[1]).toContain("Checks after the changes in this reply");
    expect(one.requests[1]).toContain("error TS2322");
  });

  it("每次回复各查各的：第二次只看见第二次改的，检查自己改的文件不引出下一次", async () => {
    let formatted = 0;
    const one = await start({
      turns: [calls(write("c1", "src/one.ts")), calls(write("c2", "src/two.ts")), calls(["c3", "read", { path: "a.ts" }]), say("done")],
      resolve: async () => [LINT],
      onCommand: async (request, host) => {
        await host.applyPatch({ rootRef: request.rootRef, path: `formatted-${(formatted += 1)}.ts`, baseText: "", baseExists: false, nextText: "// by the check\n" });
        return undefined;
      },
    });
    expect((await one.ended).type).toBe("completed");
    expect(one.asked.map((context) => context.changes.map((change) => change.path))).toEqual([["src/one.ts"], ["src/two.ts"]]);
    expect(one.asked.map((context) => context.keyOf(0))).toEqual(["after-write-check:1.1", "after-write-check:2.1"]);
    expect(one.processes).toHaveLength(2);
    expect(formatted).toBe(2);
  });

  it("只跑过命令也问：说跑过几条，不猜它改了什么；只读的回复不问", async () => {
    const one = await start({
      turns: [calls(["c0", "read", { path: "a.ts" }]), calls(command("c1", "build"), command("c2", "build", "again")), say("done")],
      resolve: async () => [LINT],
    });
    await one.ended;
    expect(one.asked.map(({ changes, commands }) => ({ changes, commands }))).toEqual([{ changes: [], commands: 2 }]);
    expect(one.processes.map((ran) => ran.executable)).toEqual(["build", "build", "lint"]);
  });

  it("最后一个工具是读、或者没跑成：前面写过的照样查，结果挂在最后那一条上，而且那条读不再当作「再读一次就有」", async () => {
    for (const last of [["c2", "read", { path: "a.ts" }], ["c2", "read", { path: "missing.ts" }]] as const) {
      const one = await start({ turns: [calls(write("c1", "src/one.ts"), last), say("done")], resolve: async () => [LINT] });
      await one.ended;
      const result = one.results().at(-1)!;
      expect(result.callId).toBe("c2");
      expect(result.text).toContain(`${HEADER}command: lint .`);
      expect(result.rereadable).toBeUndefined();
      expect(one.receipts()).toEqual(["c2:checks:1"]);
    }
  });

  it("App 给空表：什么都不跑，也不多说一个字；不给这个回调也一样", async () => {
    for (const resolve of [async () => [], undefined] as const) {
      const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], ...(resolve && { resolve }) });
      expect((await one.ended).type).toBe("completed");
      expect(one.processes).toEqual([]);
      expect(one.results()[0]!.text).not.toContain("Checks after");
    }
  });

  it("App 说不查、答得不对、自己炸了：写入照常，照实说没查和原因，不带 App 的原话", async () => {
    const cases: readonly (readonly [ResolveBatchChecks, string])[] = [
      [async () => ({ unchecked: "nobody turned these on" }), "not checked: nobody turned these on"],
      [async () => LINT as never, "not checked: the checker's answer is not a list of commands"],
      [async () => { throw new Error("/Users/someone/secret"); }, "not checked: the checker's executor failed"],
    ];
    for (const [resolve, says] of cases) {
      const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], resolve });
      expect((await one.ended).type).toBe("completed");
      expect(one.results()[0]!.text).toContain(`${HEADER}${says}`);
      expect(one.results()[0]!.text).not.toContain("/Users/someone");
      expect(one.processes).toEqual([]);
    }
  });

  it("一条不能跑只丢那一条，别的照跑，次序和键不变", async () => {
    const one = await start({
      turns: [calls(write("c1", "src/one.ts")), say("done")],
      resolve: async () => [{ executable: "sudo", argv: ["lint"] }, { executable: "lint", argv: ["."], cwd: "../elsewhere" }, LINT],
    });
    await one.ended;
    expect(one.processes.map((ran) => ran.executable)).toEqual(["lint"]);
    const text = one.results()[0]!.text;
    expect(text).toContain("command 1 of 3\nnot checked: refused before review: ");
    expect(text).toContain("command 2 of 3\nnot checked: refused before review: ");
    expect(text).toContain("command: lint .\nexit 0");
    expect(one.receipts()).toEqual(["c1:checks:3"]);
  });

  it("App 过了时限还不答：不再等它，它拿到的信号响了", async () => {
    const one = await start({
      turns: [calls(write("c1", "src/one.ts")), say("done")], quickTimeoutMs: 50,
      resolve: () => new Promise(() => undefined),
    });
    expect((await one.ended).type).toBe("completed");
    expect(one.results()[0]!.text).toContain("not checked: the checker did not answer within 50 ms");
    expect(one.asked[0]!.signal.aborted).toBe(true);
  });

  it("read-only 模式里写不进去：没有改动，也就不问", async () => {
    const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], mode: "read-only", resolve: async () => [LINT] });
    await one.ended;
    expect(one.asked).toEqual([]);
    expect(one.processes).toEqual([]);
  });

  it("写后检查和这一份可以同时用：前者跟着每次写，后者最后一次，键互不相同", async () => {
    const keys: string[] = [];
    const one = await start({
      turns: [calls(write("c1", "src/one.ts"), write("c2", "src/two.ts")), say("done")],
      resolveCheck: async ({ operationKey }) => (keys.push(operationKey), { executable: "build", argv: [] }),
      resolve: async ({ keyOf }) => (keys.push(keyOf(0)), [LINT]),
    });
    await one.ended;
    expect(one.processes.map((ran) => ran.executable)).toEqual(["build", "build", "lint"]);
    expect(new Set(keys).size).toBe(3);
    expect(keys.every(isAfterWriteCheckOperationKey)).toBe(true);
    expect(one.receipts()).toEqual(["c1:diagnostics", "c2:diagnostics", "c2:checks:1"]);
  });

  it("孩子也查，按它自己的回复：App 拿到的是孩子的会话和运行", async () => {
    const one = await start({
      board: true,
      turns: [
        calls(["p1", "dispatch-subagent", { instruction: "write it", idempotencyKey: "k1", tools: ["write"] }]),
        calls(write("c1", "src/one.ts")), say("wrote it"), say("done"),
      ],
      resolve: async () => [LINT],
    });
    await one.ended;
    const child = one.runtime.subagents.list()[0]!;
    expect(one.asked.find((context) => context.changes.some((change) => change.path === "src/one.ts")))
      .toMatchObject({ session: child.session, run: child.run });
  });
});

describe("这些命令过的是同一道审查", () => {
  it("没批之前不跑；批了才跑，后一条再单独问", async () => {
    const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], rules: ASK_COMMANDS, resolve: async () => [LINT, TYPES] });
    const first = await one.awaiting();
    expect(one.processes).toEqual([]);
    expect(one.runtime.effects.get(first.effectRef)?.proposal).toMatchObject({ kind: "exec", summary: "lint ." });
    expect((await one.reviewOf(first.effectRef)).operationKey).toBe(one.asked[0]!.keyOf(0));
    await one.runtime.effects.answer(first.pendingRef, { kind: "effect-approval", answer: "allow" });
    const second = await vi.waitFor(() => {
      const list = one.seen.filter((event): event is Awaiting => event.type === "awaiting-approval");
      if (list.length < 2) throw new Error("the second check has not asked yet");
      return list[1]!;
    });
    expect(one.processes.map((ran) => ran.executable)).toEqual(["lint"]);
    await one.runtime.effects.answer(second.pendingRef, { kind: "effect-approval", answer: "deny" });
    expect((await one.ended).type).toBe("completed");
    expect(one.processes.map((ran) => ran.executable)).toEqual(["lint"]);
    expect(one.results()[0]!.text).toMatch(/command: lint \.\nexit 0[\s\S]*command: types --noEmit\nnot checked: /);
    expect(one.receipts()).toEqual(["c1:checks:1"]);
  });

  it("还在等人时停下这一跑：审查撤回，一条都不跑", async () => {
    const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], rules: ASK_COMMANDS, resolve: async () => [LINT, TYPES] });
    const asked = await one.awaiting();
    await one.run.cancel();
    expect((await one.ended).type).toBe("cancelled");
    expect(one.runtime.effects.pendings.get(asked.pendingRef)?.state).toBe("cancelled");
    expect(one.processes).toEqual([]);
  });

  it("正跑着时停下：Host 收到取消，后面的不再起", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const one = await start({
      turns: [calls(write("c1", "src/one.ts")), say("done")], resolve: async () => [LINT, TYPES],
      onCommand: async () => {
        await held;
        return { exitCode: undefined, stdout: "", stderr: "", truncated: false, timedOut: false, cancelled: true } as unknown as CommandReceipt;
      },
    });
    await vi.waitFor(() => expect(one.processes).toHaveLength(1));
    const stopping = one.run.cancel();
    await vi.waitFor(() => expect(one.cancels).toEqual([one.processes[0]!.commandId]));
    release();
    await stopping;
    expect((await one.ended).type).toBe("cancelled");
    expect(one.processes).toHaveLength(1);
  });

  it("检查跑出去了但结果丢了：这一跑停下来对账，不再问模型，后面的检查也不跑", async () => {
    const one = await start({
      turns: [calls(write("c1", "src/one.ts")), say("must not be asked for")], resolve: async () => [LINT, TYPES],
      onCommand: async () => { throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command ran but its receipt was lost."); },
    });
    const end = await one.ended;
    expect(end).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
    expect(one.processes).toHaveLength(1);
    expect(one.requests).toHaveLength(1);
    expect(one.results()[0]!.text).toMatch(/^wrote src\/one\.ts/);
    expect(one.results()[0]!.text).toContain("EFFECT_RECONCILE_REQUIRED");
  });
});

describe("命令的标准输入", () => {
  it("到得了 Host，也写在审查上：人批的就是这一份", async () => {
    const stdin = JSON.stringify({ tool_input: { file_path: "src/one.ts" } });
    const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], rules: ASK_COMMANDS, resolve: async () => [{ ...LINT, stdin }] });
    const asked = await one.awaiting();
    expect((await one.reviewOf(asked.effectRef)).stdin).toBe(stdin);
    await one.runtime.effects.answer(asked.pendingRef, { kind: "effect-approval", answer: "allow" });
    await one.ended;
    expect(one.processes[0]!.stdin).toBe(stdin);
  });

  it("不是字就不跑", async () => {
    const one = await start({ turns: [calls(write("c1", "src/one.ts")), say("done")], resolve: async () => [{ ...LINT, stdin: 7 as never }] });
    await one.ended;
    expect(one.processes).toEqual([]);
    expect(one.results()[0]!.text).toContain("not checked: refused before review: stdin must be text");
  });

  it("换了输入是另一笔；交互进程的输入是活的，不收这一份", async () => {
    const one = await start({ turns: [say("done")] });
    await one.ended;
    const mutator = one.runtime.createMutator({ rootRef: one.root, mode: "build" });
    const [plain, first, same, other] = [undefined, "one", "one", "two"].map((stdin) =>
      mutator.prepareCommand({ ...LINT, ...(stdin !== undefined && { stdin }) }));
    expect(first!.fingerprint).toBe(same!.fingerprint);
    expect(new Set([plain, first, other].map((plan) => plan!.fingerprint)).size).toBe(3);
    await expect(mutator.openInteractive(first!, await one.runtime.readClock())).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(one.processes).toEqual([]);
  });
});
