import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type AgentControl,
  type AgentControlState,
  type ContextCompactor,
  type ModelEvent,
  type PrologueError,
  type Run,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

const SEED = 8;

function seedScriptTurns(
  turns: readonly { frames: readonly string[] }[],
  count = SEED,
): { frames: string[] }[] {
  return [
    ...Array.from({ length: count }, (_, index) => ({
      frames: [...says(`seeded reply ${index}`).frames],
    })),
    ...turns.map((one) => ({ frames: [...one.frames] })),
  ];
}

async function waitUntil(label: string, check: () => boolean, ms = 4_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

function waitState(control: AgentControl, state: AgentControlState): Promise<void> {
  return new Promise((resolve) => {
    let stop: () => void = () => undefined;
    stop = control.subscribe(() => {
      if (control.state === state) {
        stop();
        resolve();
      }
    });
  });
}

async function seedHistory(
  runtime: Awaited<ReturnType<typeof createRuntime>>,
  session: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["sessions"]["create"]>>,
  cred: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["credentials"]["write"]>>,
  grant: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["workspace"]["authorize"]>>,
): Promise<void> {
  for (let index = 0; index < SEED; index += 1) {
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: `earlier turn ${index}` }],
      },
      agent: { idempotencyKey: `seed-${index}-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    await waitTerminal(run, seen);
  }
}

function overflowOnExecute(
  host: ReturnType<typeof createMemoryHost>,
  executeNumber: number,
): ReturnType<typeof createMemoryHost> {
  let executes = 0;
  const overflowed = new Set<string>();
  const execute = host.executeModelNetwork.bind(host);
  const inspect = host.inspectModelNetwork.bind(host);
  return {
    ...host,
    async executeModelNetwork(input) {
      executes += 1;
      if (executes === executeNumber) {
        overflowed.add(input.handle.id);
        const error = new Error("This model's maximum context length is 8192 tokens") as Error & {
          code: string;
        };
        error.code = "MODEL_HTTP_ERROR";
        throw error;
      }
      return execute(input);
    },
    async inspectModelNetwork(handle) {
      if (overflowed.has(handle.id)) {
        return { status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined };
      }
      return inspect(handle);
    },
  };
}

async function agentRuntime(input: {
  readonly probe?: MemoryHostPrepareProbe;
  readonly compactor?: ContextCompactor;
  readonly disabled?: boolean;
  readonly turns?: readonly { frames: readonly string[] }[];
  readonly failOnceOverflow?: boolean;
  readonly seed?: boolean | number;
}) {
  const seedCount = typeof input.seed === "number" ? input.seed : input.seed === true ? SEED : 0;
  const turns =
    seedCount > 0
      ? seedScriptTurns(input.turns ?? [says("done")], seedCount)
      : (input.turns ?? [says("done")]).map((one) => ({ frames: [...one.frames] }));
  let host = createMemoryHost(
    {
      script: { turns },
      files: {
        "a.ts": "export const a = 1;\n",
        "AGENTS.md": "改任何文件之前先跑一次检查命令。",
      },
    },
    input.probe,
  );
  if (input.failOnceOverflow === true) {
    host = overflowOnExecute(host, seedCount + 1);
  }
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(input.disabled === true
      ? {
          slots: {
            "context-compaction": { implementation: "test", version: "1", disabled: true },
          },
        }
      : input.compactor === undefined
        ? {}
        : {
            slots: {
              "context-compaction": {
                implementation: "test",
                version: "1.0.0",
                impl: input.compactor,
              },
            },
          }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, cred, grant };
}

async function beginCompactRun(input: {
  readonly runtime: Awaited<ReturnType<typeof agentRuntime>>["runtime"];
  readonly cred: Awaited<ReturnType<typeof agentRuntime>>["cred"];
  readonly grant: Awaited<ReturnType<typeof agentRuntime>>["grant"];
  readonly key: string;
  readonly maxTokens?: number;
  readonly context?: Parameters<Awaited<ReturnType<typeof createRuntime>>["startAgentRun"]>[0]["context"];
  readonly compactor?: ContextCompactor;
  readonly model?: string;
  readonly probe?: MemoryHostPrepareProbe;
  readonly session?: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["sessions"]["create"]>>;
}): Promise<{
  readonly session: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["sessions"]["create"]>>;
  readonly run: Run;
  readonly control: AgentControl;
  readonly prepared: number;
}> {
  const session = input.session ?? (await input.runtime.sessions.create());
  await seedHistory(input.runtime, session, input.cred, input.grant);
  const prepared = input.probe?.prepareCount ?? 0;
  const started = await input.runtime.startAgentRun({
    session,
    rootRef: input.grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: input.model ?? "m",
      credentialRef: input.cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: input.key, mode: "plan", ...(input.maxTokens === undefined ? {} : { budget: { maxTokens: input.maxTokens } }) },
    history: "session",
    ...(input.context === undefined ? {} : { context: input.context }),
    ...(input.compactor === undefined ? {} : { compactor: input.compactor }),
  });
  return { session, run: started.run, control: started.control, prepared };
}

describe("公开路径：按次压缩装配", () => {
  it("按次摘要器优先于默认槽，也能填补未装配的默认槽", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let used = "";
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: true,
      compactor: async () => {
        used = "default";
        return "DEFAULT-SUMMARY";
      },
    });
    const seen: ModelEvent[] = [];
    const { run } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-run-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 1, projectTrusted: true },
      compactor: async () => {
        used = "run";
        return "RUN-SUMMARY";
      },
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(used).toBe("run");
    expect(probe.bodyText).toContain("RUN-SUMMARY");
    expect(probe.bodyText).not.toContain("DEFAULT-SUMMARY");
    expect(probe.bodyText).not.toContain("You inspect a local project");
    expect(probe.bodyText).toContain("改任何文件之前先跑一次检查命令。");
    expect(probe.bodyText).not.toContain("earlier turn 0");
    await runtime.shutdown();
  }, 20_000);

  it("未装配时按次摘要器可以填上", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred, grant } = await agentRuntime({ probe, seed: true });
    expect(runtime.assembly.slots["context-compaction"].state).toBe("unavailable");
    const seen: ModelEvent[] = [];
    const { run } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-fill-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 1 },
      compactor: async () => "FILLED-SUMMARY",
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(probe.bodyText).toContain("FILLED-SUMMARY");
    await runtime.shutdown();
  }, 20_000);

  it("明确 disabled 的压缩槽不能被按次摘要器绕过", async () => {
    const { runtime, cred, grant } = await agentRuntime({ disabled: true });
    let failure: PrologueError | undefined;
    try {
      await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "cp-disabled", mode: "plan" },
        compactor: async () => "nope",
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(failure?.message).toContain("disabled");
    await runtime.shutdown();
  });

  it("compactAboveTokens 必须是正整数", async () => {
    const { runtime, cred, grant } = await agentRuntime({});
    for (const value of [0, -1, 1.5, Number.NaN]) {
      let failure: PrologueError | undefined;
      try {
        await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: grant.ref,
          start: {
            protocol: "openai-compatible",
            endpoint: "https://api.example.com/v1/chat/completions",
            model: "m",
            credentialRef: cred.ref,
            messages: [{ role: "user", text: "go" }],
          },
          agent: { idempotencyKey: `cp-th-${value}-${Math.random()}`.replace(".", "-"), mode: "plan" },
          context: { compactAboveTokens: value },
        });
      } catch (caught) {
        failure = caught as PrologueError;
      }
      expect(failure?.code).toBe("AGENT_START_INVALID");
    }
    await runtime.shutdown();
  });
});

describe("公开路径：压缩校验、取消与账", () => {
  it("有效摘要后旧事件账仍在，摘要正文不进增量事件", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: true,
      compactor: async () => "bounded nonblank summary",
    });
    const seen: ModelEvent[] = [];
    const { session, run } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-keep-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 1, projectTrusted: true },
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    const started = seen.find((one) => one.type === "compaction-started");
    const compacted = seen.find((one) => one.type === "compacted");
    expect(started).toEqual({ type: "compaction-started" });
    expect(compacted).toMatchObject({ type: "compacted" });
    expect(JSON.stringify(started)).not.toContain("bounded nonblank summary");
    expect(JSON.stringify(compacted)).not.toContain("bounded nonblank summary");
    const replayed = await session.replay(run.ref);
    expect(replayed.some((one) => one.type === "prompt" && "text" in one && one.text.includes("go"))).toBe(true);
    const conversation = await session.conversation();
    expect(
      conversation.turns.some((turn) => turn.user.some((message) => message.text.includes("earlier turn 0"))),
    ).toBe(true);
    expect(replayed.some((one) => one.type === "compacted")).toBe(true);
    expect(probe.bodyText).toContain("bounded nonblank summary");
    expect(probe.bodyText).not.toContain("You inspect a local project");
    await runtime.shutdown();
  }, 20_000);

  it("空白、超限、抛错都不提交；`continueWhenCompactionFails: false` 时当场失败、不新增模型请求", async () => {
    for (const [label, impl] of [
      ["blank", async () => "   "],
      ["oversized", async () => "x".repeat(65_537)],
      [
        "throw",
        async () => {
          throw new Error("summariser down");
        },
      ],
    ] as const) {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, cred, grant } = await agentRuntime({
        probe,
        seed: true,
        compactor: impl,
      });
      const seen: ModelEvent[] = [];
      const { session, run, prepared } = await beginCompactRun({
        runtime,
        cred,
        grant,
        probe,
        key: `cp-${label}-${Math.random()}`.replace(".", "-"),
        context: { compactAboveTokens: 1, continueWhenCompactionFails: false },
      });
      const terminal = await waitTerminal(run, seen);
      expect(terminal.type, label).toBe("failed");
      expect(
        seen.some((one) => one.type === "compaction-failed"),
        label,
      ).toBe(true);
      expect(
        seen.some((one) => one.type === "compacted"),
        label,
      ).toBe(false);
      expect(probe.prepareCount ?? 0, label).toBe(prepared);
      const replayed = await session.replay(run.ref);
      expect(
        replayed.some((one) => one.type === "prompt" && "text" in one && one.text.includes("go")),
        label,
      ).toBe(true);
      const conversation = await session.conversation();
      expect(
        conversation.turns.some((turn) => turn.user.some((message) => message.text.includes("earlier turn 0"))),
        label,
      ).toBe(true);
      await runtime.shutdown();
    }
  }, 20_000);

  it("默认（D-46）：提前压失败但窗口放得下就接着跑，再攒一个阈值后再压；放不下仍然失败", async () => {
    let attempts = 0;
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: true,
      compactor: async () => {
        attempts += 1;
        throw new Error("summariser down");
      },
    });
    const seen: ModelEvent[] = [];
    const { run, prepared } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-continue-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 1 },
    });
    const terminal = await waitTerminal(run, seen);
    expect(terminal.type).toBe("completed");
    expect(seen.some((one) => one.type === "compaction-failed")).toBe(true);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(probe.prepareCount).toBe(prepared + 1);
    expect(attempts).toBe(1);
    await runtime.shutdown();

    // A window too small for what the run has: the failure still ends it.
    const tight: MemoryHostPrepareProbe = {};
    const second = await agentRuntime({ probe: tight, seed: true, compactor: async () => { throw new Error("summariser down"); } });
    const seenTight: ModelEvent[] = [];
    const small = await beginCompactRun({
      runtime: second.runtime,
      cred: second.cred,
      grant: second.grant,
      probe: tight,
      key: `cp-continue-tight-${Math.random()}`.replace(".", "-"),
      // Room for what a run starts with, not for the earlier turns it carries.
      context: { compactAboveTokens: 1, windowTokens: 400 },
    });
    expect((await waitTerminal(small.run, seenTight)).type).toBe("failed");
    expect(seenTight.some((one) => one.type === "compaction-failed")).toBe(true);
    expect(tight.prepareCount ?? 0).toBe(small.prepared);
    await second.runtime.shutdown();
  }, 20_000);

  it("挂起后取消只中止本次摘要，迟到结果忽略", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let seenSignal: AbortSignal | undefined;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: true,
      compactor: async ({ signal }) => {
        seenSignal = signal;
        return hung;
      },
    });
    const seen: ModelEvent[] = [];
    const { session, run, prepared } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-hang-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 1 },
    });
    const ended = waitTerminal(run, seen);
    await waitUntil("compactor entered", () => seenSignal !== undefined);
    const startedAt = Date.now();
    await run.cancel();
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect((await ended).type).toBe("cancelled");
    expect(seenSignal?.aborted).toBe(true);
    expect(seen.some((one) => one.type === "compaction-cancelled")).toBe(true);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    release("LATE-SUMMARY-MUST-NOT-COMMIT");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(probe.bodyText ?? "").not.toContain("LATE-SUMMARY-MUST-NOT-COMMIT");
    const replayed = await session.replay(run.ref);
    expect(replayed.some((one) => one.type === "prompt" && "text" in one && one.text.includes("go"))).toBe(true);
    await runtime.shutdown();
  }, 20_000);

  it("两条交错 Run：取消一条只中止它自己的 signal", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let releaseA: (text: string) => void = () => undefined;
    let releaseB: (text: string) => void = () => undefined;
    const hungA = new Promise<string>((resolve) => {
      releaseA = resolve;
    });
    const hungB = new Promise<string>((resolve) => {
      releaseB = resolve;
    });
    const signals: { a?: AbortSignal | undefined; b?: AbortSignal | undefined } = {};
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: SEED * 2,
      turns: [says("from B")],
    });
    const seenA: ModelEvent[] = [];
    const seenB: ModelEvent[] = [];
    const sessionA = await runtime.sessions.create();
    const sessionB = await runtime.sessions.create();
    await seedHistory(runtime, sessionA, cred, grant);
    await seedHistory(runtime, sessionB, cred, grant);
    const a = await runtime.startAgentRun({
      session: sessionA,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m-a",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `cp-a-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 1 },
      compactor: async ({ signal }) => {
        signals.a = signal;
        return hungA;
      },
    });
    const b = await runtime.startAgentRun({
      session: sessionB,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m-b",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `cp-b-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 1 },
      compactor: async ({ signal }) => {
        signals.b = signal;
        return hungB;
      },
    });
    const endedA = waitTerminal(a.run, seenA);
    const endedB = waitTerminal(b.run, seenB);
    await waitUntil("both compactors", () => signals.a !== undefined && signals.b !== undefined);
    await a.run.cancel();
    expect((await endedA).type).toBe("cancelled");
    expect(signals.a?.aborted).toBe(true);
    expect(signals.b?.aborted).toBe(false);
    expect(seenA.some((one) => one.type === "compaction-cancelled")).toBe(true);
    expect(seenB.some((one) => one.type === "compacted")).toBe(false);
    releaseA("ALPHA-MUST-NOT-APPEAR");
    releaseB("BRAVO-SUMMARY");
    expect((await endedB).type).toBe("completed");
    expect(seenB.some((one) => one.type === "compacted")).toBe(true);
    expect(seenA.some((one) => one.type === "compacted")).toBe(false);
    expect(probe.bodyText).toContain("BRAVO-SUMMARY");
    expect(probe.bodyText ?? "").not.toContain("ALPHA-MUST-NOT-APPEAR");
    await runtime.shutdown();
  }, 20_000);

  it("上下文溢出入口与阈值入口同一套取消/校验", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: true,
      failOnceOverflow: true,
      compactor: async () => "  ",
    });
    const seen: ModelEvent[] = [];
    const { run, prepared } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-overflow-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 10_000_000 },
    });
    const terminal = await waitTerminal(run, seen);
    expect(terminal.type).toBe("failed");
    expect(seen.some((one) => one.type === "compaction-started")).toBe(true);
    expect(seen.some((one) => one.type === "compaction-failed")).toBe(true);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(probe.prepareCount).toBe(prepared + 1);
    await runtime.shutdown();
  }, 20_000);
});

describe("公开路径：摘要等待期间的暂停边界", () => {
  it("挂起摘要时暂停：释放后实际 paused、零请求；两条转向 resume 后一次请求含摘要和转向", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: true,
      turns: [says("after resume")],
    });
    const seen: ModelEvent[] = [];
    const { run, control, prepared } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-pause-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const runId = run.ref.id;
    const ended = waitTerminal(run, seen);
    await waitUntil("compactor held", () => held);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    control.pause();
    expect(control.state).toBe("pausing");
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(control.state).toBe("paused");
    expect(run.ref.id).toBe(runId);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    control.steer({ text: "first steer" });
    control.steer({ text: "second steer" });
    expect(control.queuedSteers).toBe(2);
    control.resume();
    expect((await ended).type).toBe("completed");
    expect(run.ref.id).toBe(runId);
    expect(control.state).toBe("completed");
    expect(probe.prepareCount).toBe(prepared + 1);
    const body = probe.bodies?.at(-1) ?? probe.bodyText ?? "";
    expect(body).toContain("HELD-SUMMARY");
    expect(body.indexOf("first steer")).toBeGreaterThanOrEqual(0);
    expect(body.indexOf("second steer")).toBeGreaterThan(body.indexOf("first steer"));
    expect(seen.filter((one) => one.type === "compacted")).toHaveLength(1);
    await runtime.shutdown();
  }, 20_000);

  it("该 paused 边界上取消：零后续请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const { runtime, cred, grant } = await agentRuntime({
      probe,
      seed: true,
      turns: [says("should not run")],
    });
    const seen: ModelEvent[] = [];
    const { run, control, prepared } = await beginCompactRun({
      runtime,
      cred,
      grant,
      probe,
      key: `cp-pause-cancel-${Math.random()}`.replace(".", "-"),
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const ended = waitTerminal(run, seen);
    await waitUntil("compactor held", () => held);
    control.pause();
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(probe.prepareCount ?? 0).toBe(prepared);
    await run.cancel();
    expect((await ended).type).toBe("cancelled");
    expect(control.state).toBe("cancelled");
    expect(probe.prepareCount ?? 0).toBe(prepared);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    await runtime.shutdown();
  }, 20_000);
});


describe("整理调用的原回执归入父 Run", () => {
  for (const outcome of ["success", "invalid", "budget"] as const) it(outcome, async () => {
    const modelReply = { frames: [
      'data: {"choices":[{"index":0,"delta":{"content":"summary"}}],"usage":{"prompt_tokens":13,"completion_tokens":7}}\n',
      'data: [DONE]\n',
    ] };
    const { runtime, cred, grant } = await agentRuntime({ seed: true, turns: [modelReply, modelReply] });
    try {
      let before = 0;
      const seen: ModelEvent[] = [];
      const { run, session } = await beginCompactRun({ runtime, cred, grant, key: `usage-${outcome}`,
        // 这一条只核用量归属：无效摘要按显式 `false` 当场收工，不再多发一轮。
        context: { compactAboveTokens: 1, ...(outcome === "invalid" ? { continueWhenCompactionFails: false } : {}) },
        ...(outcome === "budget" ? { maxTokens: 10 } : {}),
        compactor: async request => {
          before = runtime.usage.spentTokens;
          const childSession = await runtime.sessions.create({ ephemeral: true });
          const child = await childSession.startRun({ protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
            model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "Select original context." }] });
          const childEvents: ModelEvent[] = [];
          await waitTerminal(child, childEvents);
          const recorded = childEvents.find((event): event is Extract<ModelEvent, { type: "usage-recorded" }> => event.type === "usage-recorded")!;
          expect(recorded.receipt.input.tokens).toBe(13);
          expect(request.reportUsage).toBeTypeOf("function");
          await request.reportUsage!(recorded);
          await request.reportUsage!(recorded);
          expect(runtime.usage.spentTokens - before).toBe(20);
          return outcome === "invalid" ? " " : "short summary";
        },
      });
      const end = await waitTerminal(run, seen);
      expect(end.type).toBe(outcome === "success" ? "completed" : "failed");
      const attributed = seen.filter(event => event.type === "compaction-usage-recorded");
      expect(attributed).toHaveLength(1);
      expect(runtime.usage.spentTokens - before).toBe(outcome === "success" ? 40 : 20);
      expect((await session.replay(run.ref)).filter(event => event.type === "compaction-usage-recorded")).toEqual(attributed);
      expect(runtime.usage.spentTokens - before).toBe(outcome === "success" ? 40 : 20);
      if (outcome === "success") expect(seen.find(event => event.type === "compacted")).toMatchObject({ usageRecorded: true });
      if (outcome === "budget") expect(end).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
    } finally { await runtime.shutdown(); }
  });

  it("取消后迟到的摘要回执不能改写父 Run", async () => {
    const { runtime, cred, grant } = await agentRuntime({ seed: true });
    let release!: () => void, report!: NonNullable<Parameters<ContextCompactor>[0]["reportUsage"]>;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    try {
      const { run, control, session } = await beginCompactRun({ runtime, cred, grant, key: "usage-cancel", context: { compactAboveTokens: 1 },
        compactor: async request => { report = request.reportUsage!; await waiting; return "summary"; },
      });
      const seen: ModelEvent[] = [], ended = waitTerminal(run, seen);
      await waitUntil("compactor", () => report !== undefined);
      await control.stop("stopped"); await ended;
      const before = await session.replay(run.ref);
      await report({ callId: "late", receipt: { input: { source: "reported", tokens: 1 }, output: { source: "reported", tokens: 1 },
        cacheRead: { source: "unknown", tokens: undefined }, cacheWrite: { source: "unknown", tokens: undefined }, cost: { source: "unknown", amount: undefined, currency: undefined } } });
      release(); await new Promise(resolve => setTimeout(resolve, 5));
      expect(await session.replay(run.ref)).toEqual(before);
      expect(seen.some(event => event.type === "compaction-usage-recorded")).toBe(false);
    } finally { release(); await runtime.shutdown(); }
  });
});
