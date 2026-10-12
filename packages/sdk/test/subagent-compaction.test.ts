import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ContextCompactor,
  type ModelEvent,
  type Run,
  type Runtime,
  type SubagentHandle,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const PATHS = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts", "src/f.ts"] as const;

const FILES: Record<string, string> = {
  "AGENTS.md": "TRUSTED-LEAK-MUST-NOT-REACH-CHILD",
  "src/a.ts": "export const a = 'FILE-A-UNIQUE';\n",
  "src/b.ts": "export const b = 'FILE-B-UNIQUE';\n",
  "src/c.ts": "export const c = 'FILE-C-UNIQUE';\n",
  "src/d.ts": "export const d = 'FILE-D-UNIQUE';\n",
  "src/e.ts": "export const e = 'FILE-E-UNIQUE';\n",
  "src/f.ts": "export const f = 'FILE-F-UNIQUE';\n",
  "src/alpha-1.ts": "export const a1 = 'ALPHA-UNIQUE';\n",
  "src/alpha-2.ts": "export const a2 = 'ALPHA-UNIQUE';\n",
  "src/alpha-3.ts": "export const a3 = 'ALPHA-UNIQUE';\n",
  "src/alpha-4.ts": "export const a4 = 'ALPHA-UNIQUE';\n",
  "src/alpha-5.ts": "export const a5 = 'ALPHA-UNIQUE';\n",
  "src/alpha-6.ts": "export const a6 = 'ALPHA-UNIQUE';\n",
  "src/bravo-1.ts": "export const b1 = 'BRAVO-UNIQUE';\n",
  "src/bravo-2.ts": "export const b2 = 'BRAVO-UNIQUE';\n",
  "src/bravo-3.ts": "export const b3 = 'BRAVO-UNIQUE';\n",
  "src/bravo-4.ts": "export const b4 = 'BRAVO-UNIQUE';\n",
  "src/bravo-5.ts": "export const b5 = 'BRAVO-UNIQUE';\n",
  "src/bravo-6.ts": "export const b6 = 'BRAVO-UNIQUE';\n",
};

const FILE_MARKS = [
  "FILE-A-UNIQUE",
  "FILE-B-UNIQUE",
  "FILE-C-UNIQUE",
  "FILE-D-UNIQUE",
  "FILE-E-UNIQUE",
  "FILE-F-UNIQUE",
] as const;

const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
      args.idempotencyKey,
    )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const says = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
      text,
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const readCall = (path: string) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"r-${path}","name":"read","input":${JSON.stringify(
      { path },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const sixReads = (paths: readonly string[]) => paths.map((path) => readCall(path));

type ScriptTurn = { readonly frames: readonly string[] };

function userTaskTexts(body: string): readonly string[] {
  try {
    const parsed = JSON.parse(body) as { readonly messages?: unknown };
    if (!Array.isArray(parsed.messages)) {
      return [];
    }
    const texts: string[] = [];
    for (const message of parsed.messages) {
      if (typeof message !== "object" || message === null) {
        continue;
      }
      if ((message as { role?: unknown }).role !== "user") {
        continue;
      }
      const content = (message as { content?: unknown }).content;
      if (typeof content === "string") {
        texts.push(content);
        continue;
      }
      if (!Array.isArray(content)) {
        continue;
      }
      for (const block of content) {
        if (typeof block === "string") {
          texts.push(block);
          continue;
        }
        if (typeof block !== "object" || block === null) {
          continue;
        }
        if ((block as { type?: unknown }).type !== "text") {
          continue;
        }
        const text = (block as { text?: unknown }).text;
        if (typeof text === "string") {
          texts.push(text);
        }
      }
    }
    return texts;
  } catch {
    return [];
  }
}

function routedHost(input: {
  readonly scripts: Readonly<Record<string, readonly ScriptTurn[]>>;
  readonly files?: Record<string, string>;
  readonly probe?: MemoryHostPrepareProbe;
}): ReturnType<typeof createMemoryHost> {
  const inner = createMemoryHost(
    {
      network: { model: true },
      script: { turns: [{ frames: ['data: {"type":"message_stop"}\n'] }] },
      files: input.files ?? FILES,
    },
    input.probe,
  );
  const queues = new Map(
    Object.entries(input.scripts).map(([owner, turns]) => [owner, [...turns]]),
  );
  const handleOwner = new Map<string, string>();
  const owners = Object.keys(input.scripts).sort((left, right) => right.length - left.length);

  const ownerOf = (body: string): string => {
    const tasks = userTaskTexts(body);
    const ranked = [...owners].sort((left, right) => right.length - left.length);
    for (const owner of ranked) {
      if (tasks.some((text) => text.includes(owner))) {
        return owner;
      }
    }
    throw new Error(
      `unroutable model request; user tasks=${JSON.stringify(tasks)} body=${body.slice(0, 240)}`,
    );
  };

  return {
    ...inner,
    prepareModelNetwork: async (request: Parameters<typeof inner.prepareModelNetwork>[0]) => {
      const body = new TextDecoder().decode(request.body);
      const owner = ownerOf(body);
      const prepared = await inner.prepareModelNetwork(request);
      handleOwner.set(prepared.id, owner);
      return prepared;
    },
    executeModelNetwork: async (request: Parameters<typeof inner.executeModelNetwork>[0]) => {
      const owner = handleOwner.get(request.handle.id);
      if (owner === undefined) {
        throw new Error(`unroutable model handle ${request.handle.id}`);
      }
      const queue = queues.get(owner);
      const turn = queue?.shift();
      const frames = turn?.frames ?? [
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":""}}\n',
        'data: {"type":"message_stop"}\n',
      ];
      for (const frame of frames) {
        request.onFrame(frame);
      }
      return "completed";
    },
  };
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

async function terminalOf(run: Run): Promise<{
  readonly events: ModelEvent[];
  readonly toolResults: string[];
}> {
  const events: ModelEvent[] = [];
  const toolResults: string[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      events.push(event);
      if (event.type === "tool-result") {
        toolResults.push(event.text);
      }
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { events, toolResults };
}

async function childReplay(
  runtime: Runtime,
  handle: Pick<SubagentHandle, "session" | "run">,
): Promise<readonly ModelEvent[]> {
  const child = await runtime.sessions.open(handle.session);
  return child === undefined ? [] : child.replay(handle.run);
}

async function boot(input: {
  readonly turns: readonly ScriptTurn[];
  readonly probe?: MemoryHostPrepareProbe;
  readonly host?: ReturnType<typeof createMemoryHost>;
}): Promise<{
  readonly runtime: Runtime;
  readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  readonly cred: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
}> {
  const host =
    input.host ??
    createMemoryHost(
      {
        network: { model: true },
        script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) },
        files: FILES,
      },
      input.probe,
    );
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, rootRef: grant.ref, cred: cred.ref };
}

async function startParent(input: {
  readonly runtime: Runtime;
  readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  readonly cred: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
  readonly task: string;
  readonly key: string;
  readonly context?: {
    compactAboveTokens?: number;
    windowTokens?: number;
    projectTrusted?: boolean;
  };
  readonly compactor?: ContextCompactor;
  readonly onStarted?: NonNullable<
    Parameters<Runtime["startAgentRun"]>[0]["subagents"]
  >["onStarted"];
}): Promise<Awaited<ReturnType<Runtime["startAgentRun"]>>> {
  return input.runtime.startAgentRun({
    ...(await bound(input.runtime)),
    rootRef: input.rootRef,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: input.cred,
      messages: [{ role: "user", text: input.task }],
    },
    agent: { idempotencyKey: input.key, mode: "build" },
    ...(input.context === undefined ? {} : { context: input.context }),
    ...(input.compactor === undefined ? {} : { compactor: input.compactor }),
    ...(input.onStarted === undefined ? {} : { subagents: { onStarted: input.onStarted } }),
  });
}

describe("子任务沿用冻结的压缩实现", () => {
  it("子循环跨过父冻结阈值后真正调用摘要器，并继续读完六个文件", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let asked = 0;
    const olderBlobs: string[] = [];
    const childEvents: ModelEvent[] = [];
    const { runtime, rootRef, cred } = await boot({
      turns: [
        dispatch({
          instruction: "CHILD-READ-SIX",
          tools: ["read"],
          idempotencyKey: "kid",
        }),
        ...sixReads(PATHS),
        says("child-finished-six"),
        says("parent-done"),
      ],
      probe,
    });
    expect(runtime.assembly.slots["context-compaction"].state).toBe("unavailable");
    const started = await startParent({
      runtime,
      rootRef,
      cred,
      task: "parent-dispatch-task",
      key: "parent-compact-six",
      context: { compactAboveTokens: 1 },
      compactor: async ({ older }) => {
        asked += 1;
        olderBlobs.push(older.map((one) => one.text).join("\n"));
        return "CHILD-SUMMARY";
      },
      onStarted: ({ run }) => {
        run.subscribe((event) => {
          childEvents.push(event);
        });
      },
    });
    const parent = await terminalOf(started.run);
    expect(parent.events.at(-1)?.type).toBe("completed");
    expect(asked).toBeGreaterThan(0);
    expect(olderBlobs.some((blob) => FILE_MARKS.some((mark) => blob.includes(mark)))).toBe(true);
    expect(olderBlobs.some((blob) => blob.includes("parent-dispatch-task"))).toBe(false);
    expect(childEvents.some((one) => one.type === "compaction-started")).toBe(true);
    expect(childEvents.some((one) => one.type === "compacted")).toBe(true);
    expect(childEvents.at(-1)?.type).toBe("completed");
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(1);
    const replayed = await childReplay(runtime, listed[0]!);
    const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
    for (const mark of FILE_MARKS) {
      expect(childTools.some((text) => text.includes(mark)), mark).toBe(true);
    }
    const bodies = probe.bodies ?? [];
    expect(bodies.some((body) => userTaskTexts(body).some((text) => text.includes("CHILD-READ-SIX")))).toBe(
      true,
    );
    expect(
      bodies.some(
        (body) =>
          userTaskTexts(body).some((text) => text.includes("parent-dispatch-task")) &&
          body.includes("dispatch-subagent"),
      ),
    ).toBe(true);
    expect(bodies.some((body) => body.includes("CHILD-SUMMARY"))).toBe(true);
    await runtime.shutdown();
  }, 20_000);

  it("父启动后改调用方对象，不能改已冻结的子阈值、窗口或信任", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let asked = 0;
    const { runtime, rootRef, cred } = await boot({
      turns: [
        dispatch({
          instruction: "CHILD-READ-SIX",
          tools: ["read"],
          idempotencyKey: "kid-frozen",
        }),
        ...sixReads(PATHS),
        says("child-finished-six"),
        says("parent-done"),
      ],
      probe,
    });
    const context: {
      compactAboveTokens: number;
      windowTokens?: number;
      projectTrusted?: boolean;
    } = { compactAboveTokens: 1 };
    const started = await startParent({
      runtime,
      rootRef,
      cred,
      task: "parent-dispatch-task",
      key: "parent-frozen-context",
      context,
      compactor: async () => {
        asked += 1;
        return "FROZEN-CHILD-SUMMARY";
      },
    });
    context.compactAboveTokens = 10_000_000;
    context.windowTokens = 80;
    context.projectTrusted = true;
    const parent = await terminalOf(started.run);
    expect(parent.events.at(-1)?.type).toBe("completed");
    expect(asked).toBeGreaterThan(0);
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(1);
    const replayed = await childReplay(runtime, listed[0]!);
    expect(replayed.some((one) => one.type === "compacted")).toBe(true);
    expect(replayed.at(-1)?.type).toBe("completed");
    const bodies = probe.bodies ?? [];
    const childBodies = bodies.filter((body) =>
      userTaskTexts(body).some((text) => text.includes("CHILD-READ-SIX")),
    );
    expect(childBodies.length).toBeGreaterThan(0);
    expect(childBodies.some((body) => body.includes("TRUSTED-LEAK-MUST-NOT-REACH-CHILD"))).toBe(
      false,
    );
    expect(childBodies.some((body) => body.includes("FROZEN-CHILD-SUMMARY"))).toBe(true);
    await runtime.shutdown();
  }, 20_000);

  it("两个并发父 Run 的不同摘要器不会互串", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const alphaOlder: string[] = [];
    const bravoOlder: string[] = [];
    let alphaCalls = 0;
    let bravoCalls = 0;
    const host = routedHost({
      probe,
      files: FILES,
      scripts: {
        "parent-alpha-go": [
          dispatch({
            instruction: "alpha-child-read",
            tools: ["read"],
            idempotencyKey: "alpha-kid",
          }),
          says("alpha-parent-done"),
        ],
        "alpha-child-read": [
          ...sixReads([
            "src/alpha-1.ts",
            "src/alpha-2.ts",
            "src/alpha-3.ts",
            "src/alpha-4.ts",
            "src/alpha-5.ts",
            "src/alpha-6.ts",
          ]),
          says("alpha-child-done"),
        ],
        "parent-bravo-go": [
          dispatch({
            instruction: "bravo-child-read",
            tools: ["read"],
            idempotencyKey: "bravo-kid",
          }),
          says("bravo-parent-done"),
        ],
        "bravo-child-read": [
          ...sixReads([
            "src/bravo-1.ts",
            "src/bravo-2.ts",
            "src/bravo-3.ts",
            "src/bravo-4.ts",
            "src/bravo-5.ts",
            "src/bravo-6.ts",
          ]),
          says("bravo-child-done"),
        ],
      },
    });
    const { runtime, rootRef, cred } = await boot({ turns: [], host });
    const [alpha, bravo] = await Promise.all([
      startParent({
        runtime,
        rootRef,
        cred,
        task: "parent-alpha-go",
        key: "parent-alpha",
        context: { compactAboveTokens: 1 },
        compactor: async ({ older }) => {
          alphaCalls += 1;
          alphaOlder.push(older.map((one) => one.text).join("\n"));
          return "SUMMARY-ALPHA";
        },
      }),
      startParent({
        runtime,
        rootRef,
        cred,
        task: "parent-bravo-go",
        key: "parent-bravo",
        context: { compactAboveTokens: 1 },
        compactor: async ({ older }) => {
          bravoCalls += 1;
          bravoOlder.push(older.map((one) => one.text).join("\n"));
          return "SUMMARY-BRAVO";
        },
      }),
    ]);
    const [alphaSeen, bravoSeen] = await Promise.all([terminalOf(alpha.run), terminalOf(bravo.run)]);
    expect(alphaSeen.events.at(-1)?.type).toBe("completed");
    expect(bravoSeen.events.at(-1)?.type).toBe("completed");
    expect(alphaCalls).toBeGreaterThan(0);
    expect(bravoCalls).toBeGreaterThan(0);
    expect(alphaOlder.some((blob) => blob.includes("ALPHA-UNIQUE"))).toBe(true);
    expect(bravoOlder.some((blob) => blob.includes("BRAVO-UNIQUE"))).toBe(true);
    expect(alphaOlder.some((blob) => blob.includes("BRAVO-UNIQUE"))).toBe(false);
    expect(bravoOlder.some((blob) => blob.includes("ALPHA-UNIQUE"))).toBe(false);
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(2);
    const bodies = probe.bodies ?? [];
    expect(bodies.some((body) => body.includes("SUMMARY-ALPHA"))).toBe(true);
    expect(bodies.some((body) => body.includes("SUMMARY-BRAVO"))).toBe(true);
    await runtime.shutdown();
  }, 20_000);

  it("父取消中止孩子正在进行的摘要，迟到结果不提交也不续跑", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    let childSignal: AbortSignal | undefined;
    let childRef: Pick<SubagentHandle, "session" | "run"> | undefined;
    const childEvents: ModelEvent[] = [];
    const { runtime, rootRef, cred } = await boot({
      turns: [
        dispatch({
          instruction: "CHILD-READ-SIX",
          tools: ["read"],
          idempotencyKey: "kid-cancel",
        }),
        ...sixReads(PATHS),
        says("child-should-not-continue"),
        says("parent-should-not-continue"),
      ],
      probe,
    });
    const started = await startParent({
      runtime,
      rootRef,
      cred,
      task: "parent-dispatch-task",
      key: "parent-cancel-compact",
      context: { compactAboveTokens: 1 },
      compactor: async ({ signal }) => {
        childSignal = signal;
        return hung;
      },
      onStarted: ({ run, childSession }) => {
        childRef = { session: childSession.ref, run: run.ref };
        run.subscribe((event) => {
          childEvents.push(event);
        });
      },
    });
    const parentEnded = terminalOf(started.run);
    await waitUntil("child compactor entered", () => childSignal !== undefined);
    const preparedWhenHung = probe.prepareCount ?? 0;
    const startedAt = Date.now();
    await started.run.cancel();
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect((await parentEnded).events.at(-1)?.type).toBe("cancelled");
    expect(childSignal?.aborted).toBe(true);
    await waitUntil("child cancelled", () => childEvents.some((one) => one.type === "cancelled"));
    expect(childEvents.some((one) => one.type === "compaction-cancelled")).toBe(true);
    expect(childEvents.some((one) => one.type === "compacted")).toBe(false);
    expect(childEvents.some((one) => one.type === "completed")).toBe(false);
    release("LATE-SUMMARY-MUST-NOT-COMMIT");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(childEvents.some((one) => one.type === "compacted")).toBe(false);
    expect(probe.prepareCount ?? 0).toBe(preparedWhenHung);
    expect(probe.bodyText ?? "").not.toContain("LATE-SUMMARY-MUST-NOT-COMMIT");
    expect(probe.bodyText ?? "").not.toContain("child-should-not-continue");
    expect(childRef).toBeDefined();
    const replayed = await childReplay(runtime, childRef!);
    expect(replayed.some((one) => one.type === "compacted")).toBe(false);
    expect(replayed.at(-1)?.type).toBe("cancelled");
    await runtime.shutdown();
  }, 20_000);

  it("没有摘要实现时仍明确不可用，不自动回落模型摘要器", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, rootRef, cred } = await boot({
      turns: [
        dispatch({
          instruction: "CHILD-READ-SIX",
          tools: ["read"],
          idempotencyKey: "kid-none",
        }),
        ...sixReads(PATHS),
        says("child-finished-without-summary"),
        says("parent-done"),
      ],
      probe,
    });
    expect(runtime.assembly.slots["context-compaction"].state).toBe("unavailable");
    const started = await startParent({
      runtime,
      rootRef,
      cred,
      task: "parent-dispatch-task",
      key: "parent-missing-compactor",
      context: { compactAboveTokens: 1 },
    });
    const parent = await terminalOf(started.run);
    expect(parent.events.at(-1)?.type).toBe("completed");
    expect(parent.events.some((one) => one.type === "compacted")).toBe(false);
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(1);
    const replayed = await childReplay(runtime, listed[0]!);
    expect(replayed.some((one) => one.type === "compacted")).toBe(false);
    expect(replayed.some((one) => one.type === "compaction-started")).toBe(false);
    expect(replayed.at(-1)?.type).toBe("completed");
    const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
    for (const mark of FILE_MARKS) {
      expect(childTools.some((text) => text.includes(mark)), mark).toBe(true);
    }
    expect((probe.bodies ?? []).some((body) => body.includes("CHILD-SUMMARY"))).toBe(false);
    await runtime.shutdown();
  }, 20_000);
});
