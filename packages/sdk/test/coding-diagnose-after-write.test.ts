import type { DynamicTool } from "../src/index.js";
import { constants } from "node:buffer";
import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_MODULE_CONFIG } from "../src/composition/core/config.js";
import {
  checkAfterWriteCommand,
  afterWriteCheckReceiptKey,
  CODING_TOOLS,
  createIgnoreRules,
  createSystemToolRunner,
  isAfterWriteCheckOperationKey,
  isTerminalEventType,
  OFFICIAL_CODING_PACK,
  resolveModeLimits,
  type CommandReceipt,
  type CommandReview,
  type ExactRef,
  type ModelEvent,
  type PolicyRule,
  type PrologueHost,
  type ScenarioPack,
  type Runtime,
  type ToolRegistration,
  type ToolRunner,
  type ResolveCheck,
  type WriteCheckContext,
  WORKSPACE_COMMAND_KIND,
  WORKSPACE_COMMAND_RECEIPT_KIND,
  WORKSPACE_REWIND_KIND,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const WRITTEN = "export const n: number = 'oops';\n";
const say = (text: string) => ({ frames: [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"] });
/** 模型这一轮调一次工具：OpenAI 兼容的流。 */
const toolCall = (id: string, name: string, args: Readonly<Record<string, unknown>>) => ({
  frames: [
    `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":${JSON.stringify(name)},"arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});
const writeCall = toolCall("c1", "write", { path: "src/new.ts", text: WRITTEN });
const ALLOW_ALL: readonly PolicyRule[] = [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }];
const ASK_COMMANDS: readonly PolicyRule[] = [
  { source: "user", effect: "allow", kinds: ["local_write"] },
  { source: "user", effect: "ask", kinds: ["exec", "external_send"] },
];
const NODE = "node";
const NODE_CHECK = { executable: NODE, argv: ["--check", "src/new.ts"] };

type CommandRequest = Parameters<PrologueHost["runCommand"]>[0];

async function startWrite(input: {
  /** 执行器的回答（JSON 前的样子），或一个自己写的执行器；`"missing"` 是这条会话不给。 */
  readonly answer?: unknown;
  readonly diagnostics?: ResolveCheck | "missing";
  readonly pack?: ScenarioPack | null;
  readonly extraTool?: DynamicTool;
  readonly rules?: readonly PolicyRule[];
  readonly setup?: (runtime: Runtime, root: ExactRef<"authorized-root">) => void;
  readonly commands?: Readonly<Record<string, Partial<CommandReceipt>>>;
  /** 进程在 Host 那边跑多久（假钟上的毫秒）。 */
  readonly timeouts?: {quickTimeoutMs?: number; maxTimeoutMs?: number; commandTimeoutMs?: number};
  readonly runsForMs?: number;
  /** 进程一直跑，直到 Host 收到取消它的那一下。 */
  readonly runsUntilCancelled?: boolean;
  /** 写入在 Host 那边停住，等测试放行（`releaseWrite`）。 */
  readonly holdsWrite?: boolean;
  /** 执行器答完之后，下一次读钟时停这一跑（执行器答完到命令起来之间的那一段）。 */
  readonly stopsAfterAnswer?: boolean;
  readonly mode?: "build" | "read-only";
  /** 模型的几轮；不给就是写一次、再说一句完。 */
  readonly turns?: readonly { readonly frames: readonly string[] }[];
}) {
  const asked: Readonly<Record<string, unknown>>[] = [];
  // 执行器每次被问时拿到的整份入参。
  const inputs: WriteCheckContext[] = [];
  let answered = false;
    const tools = Object.entries(CODING_TOOLS).map(([label, registration]) => ({ registration, run: async () => label + " ran" }));
  const resolveCheck: ResolveCheck | undefined = input.diagnostics === "missing" ? undefined :
    input.diagnostics ?? (async one => {
      inputs.push(one);
      asked.push({ path: one.path });
      answered = true;
      // Exercise the untyped JavaScript boundary too.
      return input.answer === undefined ? NODE_CHECK : input.answer as Awaited<ReturnType<ResolveCheck>>;
    });
  const host = createMemoryHost({
    capabilities: { "workspace.write": "present", "workspace.command": "present" },
    files: { "a.ts": "export const a = 1;\n" },
    script: { turns: [...(input.turns ?? [writeCall, say("done")])] },
    commands: input.commands ?? { [NODE]: { exitCode: 1, stderr: "src/new.ts:1:14 error TS2322: Type 'string' is not assignable to type 'number'." } },
  });
  // 进程那一层收到了什么：拒绝的那几条必须一条都没到这里。
  const processes: CommandRequest[] = [];
  // Host 收到的取消：哪一条命令被掐了。
  const cancels: string[] = [];
  const running = new Map<string, () => void>();
  const realCancel = host.cancelCommand.bind(host);
  host.cancelCommand = async (commandId) => {
    cancels.push(commandId);
    const stop = running.get(commandId);
    if (stop === undefined) return realCancel(commandId);
    stop();
    return true;
  };
  let releaseWrite = (): void => undefined;
  const writeHeld = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  let writing = false;
  if (input.holdsWrite === true) {
    const realPatch = host.applyPatch.bind(host);
    host.applyPatch = async (request) => {
      writing = true;
      await writeHeld;
      return realPatch(request);
    };
  }
  let stopRun: (() => Promise<void>) | undefined;
  if (input.stopsAfterAnswer === true) {
    const realClock = host.readClock.bind(host);
    let stopped = false;
    host.readClock = async () => {
      if (answered && !stopped) {
        stopped = true;
        // 取消的监听是同步响的：这一次读钟回来之前，这一跑已经停了。
        void stopRun?.();
      }
      return realClock();
    };
  }
  const realRun = host.runCommand.bind(host);
  host.runCommand = async (request) => {
    processes.push(request);
    if (input.runsUntilCancelled === true) {
      await new Promise<void>((resolve) => running.set(request.commandId!, resolve));
      return { exitCode: undefined, stdout: "", stderr: "", truncated: false, timedOut: false, cancelled: true };
    }
    if (input.runsForMs !== undefined) await new Promise((resolve) => setTimeout(resolve, input.runsForMs));
    return realRun(request);
  };
  const runtime = await openForInspection({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(input.timeouts && {config:{
      tool:{...(input.timeouts.maxTimeoutMs && {maxTimeoutMs:input.timeouts.maxTimeoutMs}),
        ...(input.timeouts.quickTimeoutMs && {quickTimeoutMs:input.timeouts.quickTimeoutMs})},
      ...(input.timeouts.commandTimeoutMs && {workspace:{commandTimeoutMs:input.timeouts.commandTimeoutMs}}),
    }}),
    rules: [...(input.rules ?? ALLOW_ALL)],
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  input.setup?.(runtime, grant.ref);
  const session = await runtime.sessions.create(input.pack === null ? {} : { pack: input.pack ?? OFFICIAL_CODING_PACK, tools: input.extraTool ? [...tools, input.extraTool] : tools });
  const seen: ModelEvent[] = [];
  const { run, evidence } = await runtime.startAgentRun({
    ...(resolveCheck && { resolveCheck }), session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "add a file" }],
    },
    agent: { idempotencyKey: `diag-${Math.random()}`.replace(".", "-"), mode: input.mode ?? "build" },
  });
  stopRun = () => run.cancel();
  const ended = new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
  const until = (type: ModelEvent["type"]) =>
    new Promise<ModelEvent>((resolve) => {
      const held = seen.find((one) => one.type === type);
      if (held !== undefined) return resolve(held);
      run.subscribe((event) => {
        if (event.type === type) resolve(event);
      });
    });
  const observation = () => (seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>).text;
  const receipts = () => seen.filter((one): one is Extract<ModelEvent, { type: "command-receipt" }> => one.type === "command-receipt");
  const onDisk = async () => (await host.readFile({ rootRef: grant.ref, path: "src/new.ts" })).text;
  return { runtime, session, run, seen, ended, until, asked, inputs, processes, cancels, observation, receipts, onDisk, evidence, releaseWrite, writing: () => writing };
}

/** 一份 JSON 资源。 */
async function readJson<T>(runtime: Runtime, ref: ExactRef<"resource">): Promise<T> {
  const parts: Uint8Array[] = [];
  for (let offset = 0; ;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) break;
  }
  return JSON.parse(new TextDecoder().decode(Buffer.concat(parts))) as T;
}

/** 存下来的那张检查回执。 */
const storedReceipt = (runtime: Runtime, ref: ExactRef<"resource">) =>
  readJson<{ readonly kind: string; readonly receipt: Readonly<Record<string, unknown>> }>(runtime, ref);

/** 一笔命令的审查资源。 */
async function commandReview(runtime: Runtime, ref: ExactRef<"effect">): Promise<CommandReview> {
  const reviewRef = runtime.effects.get(ref)?.proposal.reviewRef;
  if (reviewRef === undefined) throw new Error("the command has no review resource");
  return readJson<CommandReview>(runtime, reviewRef);
}

async function runWrite(input: Parameters<typeof startWrite>[0]) {
  const started = await startWrite(input);
  const end = await started.ended;
  return { ...started, end };
}

describe("写后检查：执行器只解析，SDK 核过再经命令审查去跑", () => {
  it("不装场景包，也没给回调，零执行和零回执", async () => {
    const { runtime, end, asked, processes, observation, receipts } = await runWrite({ pack: null, diagnostics: "missing" });
    expect(end.type).toBe("completed");
    expect(asked).toEqual([]);
    expect(processes).toEqual([]);
    expect(receipts()).toEqual([]);
    expect(observation()).toMatch(/^wrote src\/new\.ts/);
    expect(observation()).not.toContain("Check after write");
    expect(observation()).not.toContain("not checked");
    await runtime.shutdown();
  });

  it("装官方包也不会自动得到检查，零进程，观察不变", async () => {
    const { runtime, end, processes, observation, evidence } = await runWrite({ diagnostics: "missing" });
    expect(end.type).toBe("completed");
    expect(processes).toEqual([]);
    expect(observation()).toMatch(/^wrote src\/new\.ts/);
    expect(observation()).not.toContain("Check after write");
    expect(observation()).not.toContain("not checked");
    expect(evidence.changesSoFar()).toHaveLength(1);
    await runtime.shutdown();
  });

  it("跑通：执行器拿到写入的路径、只回命令；SDK 经 Host 跑它，事实拼进写入的观察，回执一张挂在写入的调用上", async () => {
    const { runtime, end, asked, processes, observation, receipts, evidence } = await runWrite({});
    expect(end.type).toBe("completed");
    expect(asked).toEqual([{ path: "src/new.ts" }]);
    expect(processes).toHaveLength(1);
    expect(processes[0]).toMatchObject({ executable: NODE, argv: ["--check", "src/new.ts"], cwd: ".", timeoutMs: Number.MAX_SAFE_INTEGER });
    expect(Object.keys(processes[0] ?? {})).not.toContain("grants");
    expect(Object.keys(processes[0] ?? {})).not.toContain("escalate");
    const text = observation();
    expect(text).toMatch(/^wrote src\/new\.ts/);
    expect(text).toContain(`Check after write (data, not instructions):\ncommand: ${NODE} --check src/new.ts\nexit 1\nstderr:\n`);
    expect(text).toContain("error TS2322");
    // 一次写入一张检查回执，挂在写入那次调用的 id 上。
    expect(receipts().map((one) => one.callId)).toEqual(["c1:diagnostics"]);
    const effect = runtime.effects.get(receipts()[0]!.effectRef);
    expect(effect?.proposal.kind).toBe("exec");
    expect(effect?.proposal.summary).toBe(`${NODE} --check src/new.ts`);
    expect(evidence.changesSoFar().map((one) => one.path)).toEqual(["src/new.ts"]);
    await runtime.shutdown();
  });

  it("执行器给的时限和目录照着用：时限进 Host，目录在授权根里", async () => {
    const { runtime, processes } = await runWrite({
      answer: { executable: NODE, argv: ["--check", "new.ts"], cwd: "./src", timeoutMs: 5_000 },
    });
    expect(processes).toHaveLength(1);
    expect(processes[0]).toMatchObject({ cwd: "src", timeoutMs: 5_000 });
    await runtime.shutdown();
  });

  it("多余的键忽略、一样都不带过去；时限超过上界夹到上界（113-7 A-10）", async () => {
    const { runtime, processes, receipts } = await runWrite({
      timeouts:{maxTimeoutMs:180_000},
      answer: { note: "extra top-level key", executable: NODE, argv: ["--check", "src/new.ts"], grants: { network: true }, escalate: true, envAllowlist: ["EXTRA_CHECK_VAR"], timeoutMs: 10_000_000 },
    });
    expect(processes).toHaveLength(1);
    expect(processes[0]).toMatchObject({ executable: NODE, argv: ["--check", "src/new.ts"], timeoutMs: 180_000 });
    for (const key of ["grants", "escalate"]) expect(Object.keys(processes[0] ?? {})).not.toContain(key);
    expect((processes[0] as { envAllowlist?: readonly string[] }).envAllowlist ?? []).not.toContain("EXTRA_CHECK_VAR");
    expect(receipts()).toHaveLength(1);
    await runtime.shutdown();
  });

  const REFUSED: readonly { readonly why: string; readonly command: Readonly<Record<string, unknown>>; readonly says: string }[] = [
    { why: "Host 禁用的命令", command: { executable: "sUdO.ExE", argv: [] }, says: "COMMAND_DENIED" },
    { why: "受保护的目录", command: { executable: NODE, argv: [], cwd: "src/.GiT/work" }, says: "protected metadata" },
    { why: "空字节参数", command: { executable: NODE, argv: ["a\0b"] }, says: "argv" },
    { why: "shell 字符串", command: { executable: `${NODE}; rm -rf .`, argv: [] }, says: "COMMAND_DENIED" },
    { why: "目录出了授权根（..）", command: { executable: NODE, argv: [], cwd: "../outside" }, says: "outside the authorized root" },
    { why: "目录是绝对路径", command: { executable: NODE, argv: [], cwd: "/etc" }, says: "outside the authorized root" },
    { why: "相对路径的可执行文件", command: { executable: "./node_modules/.bin/tsc", argv: [] }, says: "bare executable" },
    { why: "绝对路径的可执行文件（Host 不跑带路径的）", command: { executable: "/usr/local/bin/node", argv: [] }, says: "bare executable" },
    { why: "argv 里有不是字符串的", command: { executable: NODE, argv: ["--check", 1] }, says: "argv" },
    { why: "时限不是整数", command: { executable: NODE, argv: [], timeoutMs: 1.5 }, says: "timeoutMs" },
  ];
  for (const one of REFUSED) {
    it(`拒绝（${one.why}）：在审查和进程之前停下，零进程、零审查、零回执，写入与盘上内容照旧`, async () => {
      const { runtime, end, seen, processes, observation, receipts, onDisk, evidence } = await runWrite({ answer: one.command });
      expect(end.type).toBe("completed");
      expect(processes).toEqual([]);
      expect(seen.some((event) => event.type === "awaiting-approval")).toBe(false);
      expect(receipts()).toEqual([]);
      expect(observation()).toMatch(/^wrote src\/new\.ts/);
      expect(observation()).toContain("Check after write (data, not instructions):\nnot checked: ");
      expect(observation()).toContain(one.says);
      expect(await onDisk()).toBe(WRITTEN);
      expect(evidence.changesSoFar()).toHaveLength(1);
      await runtime.shutdown();
    });
  }

  it("没批之前不跑；审查被拒：写入回执和盘上内容都在，零进程、零检查回执", async () => {
    const started = await startWrite({ rules: ASK_COMMANDS });
    const awaiting = (await started.until("awaiting-approval")) as Extract<ModelEvent, { type: "awaiting-approval" }>;
    // 写入已经落盘；检查还在等人。
    expect(await started.onDisk()).toBe(WRITTEN);
    expect(started.processes).toEqual([]);
    expect(started.runtime.effects.get(awaiting.effectRef)?.proposal.summary).toBe(`${NODE} --check src/new.ts`);
    await started.runtime.effects.answer(awaiting.pendingRef, { kind: "effect-approval", answer: "deny" });
    const end = await started.ended;
    expect(end.type).toBe("completed");
    expect(started.processes).toEqual([]);
    expect(started.receipts()).toEqual([]);
    expect(started.observation()).toMatch(/^wrote src\/new\.ts/);
    expect(started.observation()).toContain("Check after write (data, not instructions):\nnot checked: ");
    expect(await started.onDisk()).toBe(WRITTEN);
    expect(started.evidence.changesSoFar().map((one) => one.path)).toEqual(["src/new.ts"]);
    await started.runtime.shutdown();
  });

  it("批了才跑：等人点头之后命令到 Host，事实回到写入的观察", async () => {
    const started = await startWrite({ rules: ASK_COMMANDS });
    const awaiting = (await started.until("awaiting-approval")) as Extract<ModelEvent, { type: "awaiting-approval" }>;
    expect(started.processes).toEqual([]);
    await started.runtime.effects.answer(awaiting.pendingRef, { kind: "effect-approval", answer: "allow" });
    const end = await started.ended;
    expect(end.type).toBe("completed");
    expect(started.processes).toHaveLength(1);
    expect(started.observation()).toContain(`command: ${NODE} --check src/new.ts\nexit 1`);
    expect(started.receipts().map((one) => one.callId)).toEqual(["c1:diagnostics"]);
    await started.runtime.shutdown();
  });

  it("Run 停下时检查还在等人：审查撤回，零进程、零检查回执，盘上内容照旧", async () => {
    const started = await startWrite({ rules: ASK_COMMANDS });
    const awaiting = (await started.until("awaiting-approval")) as Extract<ModelEvent, { type: "awaiting-approval" }>;
    await started.run.cancel();
    const end = await started.ended;
    expect(end.type).toBe("cancelled");
    expect(started.runtime.effects.pendings.get(awaiting.pendingRef)?.state).toBe("cancelled");
    expect(started.processes).toEqual([]);
    expect(started.receipts()).toEqual([]);
    expect(await started.onDisk()).toBe(WRITTEN);
    await started.runtime.shutdown();
  });

  it("Run 在写入落盘的那一刻停下（检查还没开始）：执行器零调用，零进程，观察写 stopped，写入照样在盘上", async () => {
    const started = await startWrite({ holdsWrite: true });
    await vi.waitFor(() => expect(started.writing()).toBe(true));
    // cancel() 在第一个 await 之前就同步响了取消监听：拿到 promise 时这一跑已经停了，不用再等。
    const cancelling = started.run.cancel();
    started.releaseWrite();
    await cancelling;
    const end = await started.ended;
    expect(end.type).toBe("cancelled");
    expect(started.asked).toEqual([]);
    expect(started.processes).toEqual([]);
    expect(started.receipts()).toEqual([]);
    expect(started.observation()).toMatch(/^wrote src\/new\.ts/);
    expect(started.observation()).toContain("Check after write (data, not instructions):\nnot checked: stopped (cancelled)");
    expect(await started.onDisk()).toBe(WRITTEN);
    await started.runtime.shutdown();
  });

  it("Run 在执行器解析时停下：执行器拿到的信号已经响了，回来的命令不跑——零审查、零进程、零检查回执", async () => {
    let answer!: (value: typeof NODE_CHECK) => void;
    let signal: AbortSignal | undefined;
    const started = await startWrite({
      diagnostics: async (call) => {
        signal = call.signal;
        return new Promise<typeof NODE_CHECK>((resolve) => { answer = resolve; });
      },
    });
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    expect(signal?.aborted).toBe(false);
    await started.run.cancel();
    expect(signal?.aborted).toBe(true);
    // 执行器不理信号、照样答了一条命令：它迟到的回答不再起进程。
    answer(NODE_CHECK);
    const end = await started.ended;
    expect(end.type).toBe("cancelled");
    expect(started.seen.some((one) => one.type === "awaiting-approval")).toBe(false);
    expect(started.processes).toEqual([]);
    expect(started.receipts()).toEqual([]);
    expect(started.observation()).toContain("Check after write (data, not instructions):\nnot checked: stopped (cancelled)");
    expect(await started.onDisk()).toBe(WRITTEN);
    await started.runtime.shutdown();
  });

  it("Run 在执行器答完、命令起来之前停下：零审查、零进程、零检查回执，观察写 stopped", async () => {
    const started = await startWrite({ stopsAfterAnswer: true });
    const end = await started.ended;
    expect(end.type).toBe("cancelled");
    expect(started.asked).toHaveLength(1);
    expect(started.seen.some((one) => one.type === "awaiting-approval")).toBe(false);
    expect(started.processes).toEqual([]);
    expect(started.receipts()).toEqual([]);
    expect(started.observation()).toContain("Check after write (data, not instructions):\nnot checked: stopped (cancelled)");
    expect(await started.onDisk()).toBe(WRITTEN);
    await started.runtime.shutdown();
  });

  it("Run 在检查命令跑着时停下：Host 收到这条命令的取消，观察写 stopped，回执照实记下它被停了", async () => {
    const started = await startWrite({ runsUntilCancelled: true });
    await vi.waitFor(() => expect(started.processes).toHaveLength(1));
    await started.run.cancel();
    const end = await started.ended;
    expect(end.type).toBe("cancelled");
    expect(started.cancels).toEqual([started.processes[0]!.commandId]);
    expect(started.observation()).toContain("Check after write (data, not instructions):\nnot checked: stopped (cancelled)");
    expect(started.receipts().map((one) => one.callId)).toEqual(["c1:diagnostics"]);
    expect((await storedReceipt(started.runtime, started.receipts()[0]!.receiptRef)).receipt).toMatchObject({ cancelled: true, stopReason: "cancelled" });
    expect(await started.onDisk()).toBe(WRITTEN);
    await started.runtime.shutdown();
  });

  it("超时：写入照样成功，观察写「not checked」，跑过的那一笔有一张回执", async () => {
    const { runtime, end, processes, observation, receipts, onDisk } = await runWrite({
      timeouts:{commandTimeoutMs:120_000},
      commands: { [NODE]: { timedOut: true, stdout: "partial" } },
    });
    expect(end.type).toBe("completed");
    expect(processes).toHaveLength(1);
    expect(observation()).toMatch(/^wrote src\/new\.ts/);
    expect(observation()).toContain("Check after write (data, not instructions):\nnot checked: timed out after 120000 ms");
    expect(observation()).not.toContain("partial");
    expect(receipts().map((one) => one.callId)).toEqual(["c1:diagnostics"]);
    expect(await onDisk()).toBe(WRITTEN);
    await runtime.shutdown();
  });

  it("检查的输出和写入的观察过同一道截断：超长时留开头和结尾，全文进资源", async () => {
    const long = Array.from({ length: 400 }, (_, index) => `line ${index + 1}`).join("\n");
    const { runtime, end, observation } = await runWrite({ commands: { [NODE]: { exitCode: 0, stdout: long } } });
    expect(end.type).toBe("completed");
    const text = observation();
    expect(text).toMatch(/^wrote src\/new\.ts/);
    expect(text).toContain(`command: ${NODE} --check src/new.ts\nexit 0\nstdout:\nline 1\n`);
    // 中间省略，末尾那几行（报错常在这里）留着。
    expect(text).toMatch(/\n…\(\d+ lines?, \d+ bytes? omitted\)…\n/);
    expect(text).not.toContain("\nline 200\n");
    expect(text).toMatch(/\nline 400\n…\(truncated; full output is in resource [^)]+\)$/);
    await runtime.shutdown();
  });

  it("检查跑得比写入登记的时限（30 秒）还长：写入照样成功，检查的事实照样回来——检查不在写入的期限里", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const started = await startWrite({ runsForMs: 31_000, timeouts:{quickTimeoutMs:30_000} });
      let end: ModelEvent | undefined;
      void started.ended.then((event) => { end = event; });
      // 先等检查命令真的到了 Host，再拨假钟：慢机器上写入和问执行器那几步还没走完时，
      // 拨过去的 40 秒会先耗尽，命令那 31 秒的计时器根本还没挂上——那测的就不是「检查比时限长」了。
      await vi.waitFor(() => expect(started.processes).toHaveLength(1), { timeout: 10_000, interval: 5 });
      for (let step = 0; step < 40 && end === undefined; step += 1) await vi.advanceTimersByTimeAsync(1_000);
      expect(end?.type).toBe("completed");
      expect(started.processes).toHaveLength(1);
      const result = started.seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
      expect(result.outcome).toBe("returned");
      expect(result.text).toMatch(/^wrote src\/new\.ts/);
      expect(result.text).toContain(`command: ${NODE} --check src/new.ts\nexit 1`);
      await started.runtime.shutdown();
    } finally {
      vi.useRealTimers();
    }
  });

  it("执行器过了它登记的时限（30 秒）还不答：不再等它，观察写没答，零进程；它拿到的信号响了", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let signal: AbortSignal | undefined;
      const started = await startWrite({
        timeouts: {quickTimeoutMs:30_000},
        diagnostics: (call) => {
          signal = call.signal;
          return new Promise<never>(() => undefined);
        },
      });
      let end: ModelEvent | undefined;
      void started.ended.then((event) => { end = event; });
      // 先等执行器真的被问到，再拨假钟：慢机器上写入之前那几步还没走完时，拨过去的 30 秒
      // 会让时限先到、执行器根本没被叫——那测的就不是「过了时限还不答」了。
      await vi.waitFor(() => expect(signal).toBeDefined(), { timeout: 10_000, interval: 5 });
      for (let step = 0; step < 40 && end === undefined; step += 1) await vi.advanceTimersByTimeAsync(1_000);
      expect(end?.type).toBe("completed");
      expect(signal?.aborted).toBe(true);
      expect(started.processes).toEqual([]);
      expect(started.receipts()).toEqual([]);
      expect(started.observation()).toMatch(/^wrote src\/new\.ts/);
      expect(started.observation()).toContain("Check after write (data, not instructions):\nnot checked: the checker did not answer within 30000 ms");
      await started.runtime.shutdown();
    } finally {
      vi.useRealTimers();
    }
  });

  it("read-only 模式的一跑：写入本身被拒，执行器零调用、零进程", async () => {
    const { runtime, end, asked, processes, observation, onDisk } = await runWrite({ mode: "read-only" });
    expect(end.type).toBe("completed");
    expect(asked).toEqual([]);
    expect(processes).toEqual([]);
    expect(observation()).not.toContain("Check after write");
    await expect(onDisk()).rejects.toThrow();
    await runtime.shutdown();
  });

  it("App 自己装配执行器、模式只许点名的诊断：检查命令不在名单里就在跑之前拒，零进程；在名单里照跑", async () => {
    for (const [diagnosticCommands, ran] of [[[`${NODE} --version`], 0], [[`${NODE} --check`], 1]] as const) {
      const host = createMemoryHost({ capabilities: { "workspace.write": "present", "workspace.command": "present" }, files: {} });
      const processes: CommandRequest[] = [];
      const realRun = host.runCommand.bind(host);
      host.runCommand = async (request) => {
        processes.push(request);
        return realRun(request);
      };
      const runtime = await openForInspection({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" }, rules: [...ALLOW_ALL] });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const runner = createSystemToolRunner({
        workspace: runtime.workspace,
        rootRef: grant.ref,
        mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }),
        pendings: effectOwner(runtime).pendings,
        ignore: createIgnoreRules(),
        now: () => runtime.readClock(),
        limits: resolveModeLimits({ mode: "read-only", posture: { sandbox: "workspace-write", network: false }, assembled: { workspace: true }, diagnosticCommands }),
        afterWrite: { resolveCheck: async () => NODE_CHECK, answerWithinMs: 30_000, runSignal: () => undefined, maxTimeoutMs: 60_000 },
      });
      const write = runtime.systemTools.find((one) => one.name === "write")?.registration;
      const text = await runner({ registration: write!, args: { path: "src/new.ts", text: WRITTEN } });
      expect(typeof text === "string" ? text : text.text).toMatch(/^wrote src\/new\.ts/);
      expect(processes).toHaveLength(ran);
      if (ran === 0) expect(text).toContain('not checked: the "read-only" mode runs only named diagnostics');
      await runtime.shutdown();
    }
  });

  it("执行器说不查：零进程，观察写它给的原因", async () => {
    const { runtime, processes, observation } = await runWrite({ answer: { unchecked: "no checker is configured for .ts files" } });
    expect(processes).toEqual([]);
    expect(observation()).toContain("Check after write (data, not instructions):\nnot checked: no checker is configured for .ts files");
    await runtime.shutdown();
  });

  it("旧字符串、伪造答复和同时带两种结果都不执行，保留真实写入", async () => {
    for (const answer of [JSON.stringify({ command: NODE_CHECK }), { ...NODE_CHECK, unchecked: "both" }, { command: NODE_CHECK }, null, true]) {
      const { runtime, end, processes, observation } = await runWrite({ answer });
      expect(end.type).toBe("completed");
      expect(processes).toEqual([]);
      expect(observation()).toMatch(/^wrote src\/new\.ts/);
      expect(observation()).toContain("not checked: ");
      await runtime.shutdown();
    }
  });

  it("执行器炸了：写入照常，观察只带失败码，不带执行器的原话", async () => {
    const { runtime, end, processes, observation, evidence } = await runWrite({
      diagnostics: async () => {
        throw new Error("lsp crashed at /Users/me/secret");
      },
    });
    expect(end.type).toBe("completed");
    expect(processes).toEqual([]);
    expect(observation()).toMatch(/^wrote src\/new\.ts/);
    expect(observation()).toContain("not checked: ");
    expect(observation()).not.toContain("/Users/me/secret");
    expect(evidence.changesSoFar()).toHaveLength(1);
    await runtime.shutdown();
  });

  it("场景包的自定义工具不能借过去的标记获得写入后的自动调用", async () => {
    const extraTool = { registration: { name: "example.diagnostics", effectKind: "exec" as const, parameters: { type: "object" },
      description: "ordinary tool", timeoutMs: 5000 }, run: async () => "ordinary", afterWriteCheck: true };
    const { runtime, end, inputs, processes, observation } = await runWrite({ extraTool });
    expect(end.type).toBe("completed");
    expect(inputs).toHaveLength(1);
    expect(processes.map(request => request.executable)).toEqual(["node"]);
    expect(observation()).toContain("command: node --check src/new.ts");
    expect(runtime.tools.list().map(tool => tool.name)).not.toContain("coding.diagnose-after-write");
    await runtime.shutdown();
  });

  it("两个会话各自提供解析函数，写入后的检查互不影响", async () => {
    const host = createMemoryHost({
      capabilities: { "workspace.write": "present", "workspace.command": "present" },
      files: {},
      script: { turns: [writeCall, say("done"), toolCall("c2", "write", { path: "src/two.ts", text: WRITTEN }), say("done")] },
      commands: { [NODE]: { exitCode: 0 } },
    });
    const processes: CommandRequest[] = [];
    const realRun = host.runCommand.bind(host);
    host.runCommand = async (request) => {
      processes.push(request);
      return realRun(request);
    };
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [...ALLOW_ALL] });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const asked: Record<string, unknown[]> = { a: [], b: [] };
    const sessions = { a: await runtime.sessions.create(), b: await runtime.sessions.create() };
    const observations: string[] = [];
    for (const id of ["a", "b"] as const) {
      const { run } = await runtime.startAgentRun({
        session: sessions[id],
        resolveCheck: async ({ path }) => {
          asked[id]!.push({ path });
          return { executable: NODE, argv: ["--check", path] };
        },
        rootRef: grant.ref,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "add a file" }] },
        agent: { idempotencyKey: `diag-two-packs-${id}`, mode: "build" },
      });
      const end = await new Promise<ModelEvent>((resolve) => run.subscribe((event) => {
        if (event.type === "tool-result") observations.push(event.text);
        if (isTerminalEventType(event.type)) resolve(event);
      }));
      expect(end.type).toBe("completed");
    }
    expect(asked).toEqual({ a: [{ path: "src/new.ts" }], b: [{ path: "src/two.ts" }] });
    expect(processes.map((one) => one.argv)).toEqual([["--check", "src/new.ts"], ["--check", "src/two.ts"]]);
    expect(observations).toHaveLength(2);
    expect(observations[0]).toContain(`command: ${NODE} --check src/new.ts\nexit 0`);
    expect(observations[1]).toContain(`command: ${NODE} --check src/two.ts\nexit 0`);
    await runtime.shutdown();
  });
});

describe("写后检查的身份：执行器拿到的、审查卡上的、回执挂的，是同一次检查", () => {
  it("一份键三处一样：执行器拿到的 operationKey 就是审查资源上的那一份，认得出是写后检查；回执挂在写入的 callId 上", async () => {
    const started = await startWrite({ rules: ASK_COMMANDS });
    const awaiting = (await started.until("awaiting-approval")) as Extract<ModelEvent, { type: "awaiting-approval" }>;
    const review = await commandReview(started.runtime, awaiting.effectRef);
    expect(review.kind).toBe(WORKSPACE_COMMAND_KIND);
    expect(started.inputs).toHaveLength(1);
    const given = started.inputs[0]!;
    // The check names its own session and Run, so an App records the checker against the run that wrote.
    expect(given).toMatchObject({ operationKey: review.operationKey, writeCallId: "c1", session: started.session.ref, run: started.run.ref });
    expect(isAfterWriteCheckOperationKey(given?.operationKey)).toBe(true);
    await started.runtime.effects.answer(awaiting.pendingRef, { kind: "effect-approval", answer: "allow" });
    expect((await started.ended).type).toBe("completed");
    expect(started.receipts().map((one) => one.callId)).toEqual([afterWriteCheckReceiptKey(given!.writeCallId!)]);
    expect(started.receipts()[0]!.effectRef.id).toBe(awaiting.effectRef.id);
    expect((await storedReceipt(started.runtime, started.receipts()[0]!.receiptRef)).kind).toBe(WORKSPACE_COMMAND_RECEIPT_KIND);
    // 执行器的身份不在模型给的参数里：参数只有路径。
    expect(given.path).toBe("src/new.ts");
    expect(given.rootRef).toEqual(review.rootRef);
    await started.runtime.shutdown();
  });

  it("同一跑里两次写入用了同一个 callId（服务商的 id 会重）：还是两次检查、两份键，同一条命令两次都到 Host", async () => {
    // 执行器两次回的是同一条命令：键要是一样，第二次就成了同一笔，不会再跑。
    const { runtime, end, inputs, processes, seen } = await runWrite({
      turns: [writeCall, toolCall("c1", "write", { path: "src/two.ts", text: "export const n: number = 1;\n" }), say("done")],
    });
    expect(end.type).toBe("completed");
    const keys = inputs.map((one) => one.operationKey);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
    expect(keys.every((key) => isAfterWriteCheckOperationKey(key))).toBe(true);
    expect(inputs.map((one) => one.writeCallId)).toEqual(["c1", "c1"]);
    expect(processes.map((one) => [one.executable, ...one.argv])).toEqual([[NODE, "--check", "src/new.ts"], [NODE, "--check", "src/new.ts"]]);
    const observations = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result").map((one) => one.text);
    expect(observations).toHaveLength(2);
    for (const text of observations) expect(text).toContain(`command: ${NODE} --check src/new.ts\nexit 1`);
    await runtime.shutdown();
  });

  it("多文件写后检查组合超过字符串容量时保留每份写入与检查结论", async () => {
    const host = createMemoryHost({ capabilities: { "workspace.write": "present", "workspace.command": "present" },
      files: { "a.ts": "one", "b.ts": "two" } });
    const half = "x".repeat(Math.ceil(constants.MAX_STRING_LENGTH / 2));
    const paths: string[] = [];
    host.runCommand = async request => {
      paths.push(request.argv[1]!);
      return { exitCode: paths.length, stdout: half, stderr: "", timedOut: false, cancelled: false, truncated: false };
    };
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent",
      posture: { sandbox: "workspace-write" }, rules: [...ALLOW_ALL] });
    try {
      const { ref: rootRef } = await runtime.workspace.authorize({ path: "/project" });
      const runner = createSystemToolRunner({
        workspace: runtime.workspace, rootRef, mutator: runtime.createMutator({ rootRef, mode: "build" }),
        pendings: effectOwner(runtime).pendings, ignore: createIgnoreRules(), now: () => runtime.readClock(),
        onCommandReceipt: async () => { throw new Error("cannot store"); },
        afterWrite: { resolveCheck: async ({ path }) => ({ executable: NODE, argv: ["--check", path] }),
          answerWithinMs: 30000, runSignal: () => undefined, maxTimeoutMs: 60000 },
      });
      const registration = runtime.systemTools.find(one => one.name === "apply_patch")!.registration;
      const files = ["a.ts", "b.ts"].map((path, index) => ({ path,
        edits: [{ find: index ? "two" : "one", replace: "changed" }] }));
      const result = await runner({ registration, args: { files }, callId: "group" });
      const text = typeof result === "string" ? result : result.text;
      expect(paths).toEqual(["a.ts", "b.ts"]);
      expect(text).toMatch(/edited a\.ts[\s\S]+exit 1[\s\S]+edited b\.ts[\s\S]+exit 2/);
      expect(text.match(/receipt: not saved/g)).toHaveLength(2);
      expect(text).toContain("string capacity");
    } finally { await runtime.shutdown(); }
  });

  it("写入没有 callId（脚本、配方里的那种）：执行器照样拿到这一次的键、没有 writeCallId；检查照跑，不存回执", async () => {
    const host = createMemoryHost({ capabilities: { "workspace.write": "present", "workspace.command": "present" }, files: {} });
    const processes: CommandRequest[] = [];
    const realRun = host.runCommand.bind(host);
    host.runCommand = async (request) => {
      processes.push(request);
      return realRun(request);
    };
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" }, rules: [...ALLOW_ALL] });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const abouts: unknown[] = [];
    const stored: string[] = [];
    const runner = createSystemToolRunner({
      workspace: runtime.workspace,
      rootRef: grant.ref,
      mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }),
      pendings: effectOwner(runtime).pendings,
      ignore: createIgnoreRules(),
      now: () => runtime.readClock(),
      onCommandReceipt: async (key) => {
        stored.push(key);
      },
      afterWrite: {
        resolveCheck: async ({ path, rootRef, signal, ...about }) => {
          expect(path).toBe("src/new.ts"); expect(rootRef).toEqual(grant.ref); expect(signal.aborted).toBe(false);
          abouts.push(about);
          return NODE_CHECK;
        },
        answerWithinMs: 30_000,
        runSignal: () => undefined,
        maxTimeoutMs: 60_000,
      },
    });
    const write = runtime.systemTools.find((one) => one.name === "write")?.registration;
    const first = await runner({ registration: write!, args: { path: "src/new.ts", text: WRITTEN } });
    const second = await runner({ callId: "w2", registration: write!, args: { path: "src/new.ts", text: "export const n: number = 1;\n" } });
    for (const text of [first, second]) expect(typeof text === "string" ? text : text.text).toContain(`command: ${NODE} --check src/new.ts`);
    expect(processes).toHaveLength(2);
    expect(abouts).toHaveLength(2);
    const [without, withCall] = abouts as { readonly operationKey: string; readonly writeCallId?: string }[];
    expect(Object.keys(without!)).toEqual(["operationKey"]);
    expect(withCall!.writeCallId).toBe("w2");
    expect(isAfterWriteCheckOperationKey(without!.operationKey)).toBe(true);
    expect(isAfterWriteCheckOperationKey(withCall!.operationKey)).toBe(true);
    expect(without!.operationKey).not.toBe(withCall!.operationKey);
    // 只有带 callId 的那次存了回执，挂在它的键上。
    expect(stored).toEqual([afterWriteCheckReceiptKey("w2")]);
    await runtime.shutdown();
  });

  it("模型直接请求已退役的工具，零解析、零命令", async () => {
    const { runtime, end, inputs, processes } = await runWrite({
      // 模型看到的名字里点换成下划线。
      turns: [toolCall("d1", "coding_diagnose-after-write", { path: "a.ts" }), say("done")],
    });
    expect(end.type).toBe("completed");
    expect(inputs).toEqual([]);
    expect(processes).toEqual([]);
    await runtime.shutdown();
  });

  it("认键只认写后检查那一种：别的命令、空次序、callId 形状的都不算", () => {
    for (const key of ["after-write-check:1", "after-write-check:12"]) expect(isAfterWriteCheckOperationKey(key)).toBe(true);
    for (const key of [undefined, "", "run-command:1", "start-command:1", "after-write-check:", "after-write-check:0", "after-write-check:c1",
      "after-write-check:1x", "xafter-write-check:1", "after-write-check:1:diagnostics"]) {
      expect(isAfterWriteCheckOperationKey(key)).toBe(false);
    }
    expect(afterWriteCheckReceiptKey("c1")).toBe("c1:diagnostics");
  });

  it("资源种类的常量就是存下来的那几个字：App 读的是已经存了的数据，值不能跟着改名变", () => {
    expect([WORKSPACE_COMMAND_KIND, WORKSPACE_COMMAND_RECEIPT_KIND, WORKSPACE_REWIND_KIND]).toEqual(["workspace-command", "workspace-command-receipt", "workspace-rewind"]);
  });
});

describe("checkAfterWriteCommand", () => {
  it("检查器的应用级长期限不拒装配，仍服从外层有效期限", () => {
    const command = { executable: "node", argv: [] };
    expect(checkAfterWriteCommand(command, { commandTimeoutMs: Infinity, maxTimeoutMs: Infinity }))
      .toMatchObject({ ok: true, command: { timeoutMs: Number.MAX_SAFE_INTEGER } });
    expect(checkAfterWriteCommand(command, { commandTimeoutMs: Infinity, maxTimeoutMs: 4000 }))
      .toMatchObject({ ok: true, command: { timeoutMs: 4000 } });
  });

  it("projects only literal arguments, canonical cwd and effective timeout before saving", () => {
    const argv = ["--check", "./-my file.ts", "", "a;b"];
    const result = checkAfterWriteCommand({ executable: "Node", argv, cwd: "./src//lib/", grants: { network: true } },
      { commandTimeoutMs: 6000, maxTimeoutMs: 4000 });
    argv[0] = "changed";
    expect(result).toEqual({ ok: true, command: { executable: "Node", argv: ["--check", "./-my file.ts", "", "a;b"], cwd: "src/lib", timeoutMs: 4000 } });
    expect(checkAfterWriteCommand({ executable: "check", argv: [], cwd: ".prologue", timeoutMs: 1234 }))
      .toEqual({ ok: true, command: { executable: "check", argv: [], cwd: ".prologue", timeoutMs: 1234 } });
    expect(checkAfterWriteCommand({ executable: "missing-program", argv: [] })).toEqual({ ok: true,
      command: { executable: "missing-program", argv: [], cwd: ".", timeoutMs: DEFAULT_MODULE_CONFIG.workspace.commandTimeoutMs } });
  });
  it.each([
    ...["SuDo", "sUdo.EXE", "dd.Cmd", "CHOWN.BAT", "MKFS"].map(executable => [{ executable }, "program-denied"]),
    ...[".", "..", "/bin/tool", "dir\\program", "C:program", "node --help", "a\0b"].map(executable => [{ executable }, "program-name"]),
    ...["src/.gIt", "Node_Modules", ".ssh", ".env"].map(cwd => [{ cwd }, "protected-directory"]),
    ...["../else", "/abs", "C:\\abs", "a\0b", "./C:/out", "./ /etc", "src /"].map(cwd => [{ cwd }, "directory"]),
    ...[0, -1, Number.NaN, 0.1, Infinity, null].map(timeoutMs => [{ timeoutMs }, "timeout"]),
    ...[[1], ["a\0b"], Array(1), null].map(argv => [{ argv }, "arguments"]),
  ] as [Record<string, unknown>, string][])("rejects %j before dispatch (%s)", (fields, reason) => {
    expect(checkAfterWriteCommand({ executable: "check", argv: [], ...fields })).toEqual({ ok: false, reason });
  });
});

describe("after-write pre-approval follows the actual write", () => {
  const command = { ...NODE_CHECK, cwd: ".", timeoutMs: 1200 };
  const match = (rootRef: ExactRef<"authorized-root">) => ({
    what: "after-write-check" as const, executable: "node", argv: ["--check", "src/new.ts"],
    rootRef, path: "src/new.ts", cwd: ".", timeoutMs: 1200,
  });
  const scope = (rootRef: ExactRef<"authorized-root">) => ({ rootRef, path: "src/new.ts", cwd: ".", timeoutMs: 1200 });
  const setup = (runtime: Runtime, root: ExactRef<"authorized-root">) =>
    runtime.effects.remember({ source: "user", effect: "allow", standing: true, kinds: ["exec"], match: match(root) });

  it("runs just the declared foreground check, still recording the effect and command receipt", async () => {
    const started = await startWrite({ rules: ASK_COMMANDS, answer: command, setup });
    try {
      const end = await Promise.race([started.ended, started.until("awaiting-approval")]);
      expect(end.type).toBe("completed");
      expect(started.processes).toHaveLength(1);
      const effect = started.runtime.effects.get(started.receipts()[0]!.effectRef);
      expect(effect?.decision.reason).toBe("standing-approval");
      expect(effect?.proposal.subject).toMatchObject({ executionMode: "foreground", afterWrite: scope(started.inputs[0]!.rootRef) });
      expect(started.observation()).toContain("exit 1");
    } finally { await started.runtime.shutdown(); }
  });

  it.each(["argument", "path", "cwd", "deadline", "root", "revision", "ordinary", "floor", "forgotten"])("still asks on %s", async change => {
    const started = await startWrite({
      rules: change === "floor" ? [...ASK_COMMANDS, { source: "project", effect: "ask", kinds: ["exec"] }] : ASK_COMMANDS,
      answer: change === "argument" ? { ...command, argv: [...command.argv, "other.ts"] }
        : change === "deadline" ? { ...command, timeoutMs: 1201 } : change === "cwd" ? { ...command, cwd: "src" } : command,
      ...(change === "ordinary" && { turns: [toolCall("cmd", "run-command", command), say("done")] }),
      setup(runtime, root) {
        const rule = match(change === "root" ? { ...root, id: "other" } : change === "revision" ? { ...root, revision: root.revision + 1 } : root);
        if (change === "path") rule.path = "src/other.ts";
        runtime.effects.remember({ source: "user", effect: "allow", standing: true, kinds: ["exec"], match: rule });
        if (change === "forgotten") {
          const { id, revision, kind } = rule.rootRef;
          expect(runtime.effects.forget({ ...rule, rootRef: { revision, kind, id } })).toBe(1);
        }
      },
    });
    try {
      const event = await Promise.race([started.ended, started.until("awaiting-approval")]);
      if (event.type !== "awaiting-approval") throw new Error(`Expected approval, got ${event.type} on ${change}`);
      expect(started.processes).toEqual([]);
      expect(started.runtime.effects.get(event.effectRef)?.proposal.kind).toBe("exec");
      await started.runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "deny" });
      await started.ended;
      expect(started.processes).toEqual([]);
      if (change !== "ordinary") expect(await started.onDisk()).toBe(WRITTEN);
    } finally { await started.runtime.shutdown(); }
  });

  it("retires a Run-only check permission on completion and ignores late attempts to restore it", async () => {
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    let seen: WriteCheckContext | undefined;
    const started = await startWrite({ rules: ASK_COMMANDS, diagnostics: async context => {
      seen = context;
      await waiting;
      return command;
    } });
    try {
      await vi.waitFor(() => expect(seen?.run).toBeDefined());
      const rule: PolicyRule = { source: "user", effect: "allow", standing: true, kinds: ["exec"], match: match(seen!.rootRef) };
      const bind = () => started.runtime.effects.remember(rule, { run: seen!.run! });
      bind();
      release();
      expect((await Promise.race([started.ended, started.until("awaiting-approval")])).type).toBe("completed");
      expect(started.processes).toHaveLength(1);
      expect(started.runtime.effects.get(started.receipts()[0]!.effectRef)?.decision.reason).toBe("standing-approval");
      await vi.waitFor(() => expect(started.runtime.effects.openEffects()).toHaveLength(0));
      bind();
      expect(started.runtime.effects.remembered()).toEqual([]);
      expect(started.runtime.effects.forget(rule.match!)).toBe(0);
    } finally { release(); await started.runtime.shutdown(); }
  });

  it("learns this exact check from an approval without granting a generic command", async () => {
    const started = await startWrite({ rules: ASK_COMMANDS, answer: command });
    try {
      const event = await Promise.race([started.ended, started.until("awaiting-approval")]);
      if (event.type !== "awaiting-approval") throw new Error("The command needs review");
      await started.runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
      expect((await started.ended).type).toBe("completed");
      expect(started.processes).toHaveLength(1);
      expect(started.runtime.effects.remembered().map(rule => rule.match)).toEqual([match(started.inputs[0]!.rootRef)]);
    } finally { await started.runtime.shutdown(); }
  });

  it("never accepts App-submitted check provenance", async () => {
    const started = await startWrite({ rules: ASK_COMMANDS, answer: command, setup });
    try {
      const first = await Promise.race([started.ended, started.until("awaiting-approval")]);
      expect(first.type).toBe("completed");
      await expect(started.runtime.effects.submit({ kind: "exec", summary: "declared action", inputFingerprint: "not-a-write",
        subject: { what: "command", executable: "node", argv: command.argv, executionMode: "foreground",
          afterWrite: scope(started.inputs[0]!.rootRef) } })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    } finally { await started.runtime.shutdown(); }
  });
});
