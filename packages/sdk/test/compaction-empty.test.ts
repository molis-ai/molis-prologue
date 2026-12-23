import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ContextCompactionRecord,
  type ModelEvent,
  type Run,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const FACTS = [
  "The river gauge at Alpha reads 42 centimeters at dawn.",
  "Bravo depot holds 18 crates of copper wire.",
  "Charlie kiln stays at 910 degrees through the night.",
  "Delta quay logs six incoming barges before noon.",
  "Echo orchard counted 240 ripe pears this morning.",
  "Foxtrot mill ground 75 sacks of winter rye.",
] as const;

const FACT_FILES = ["alpha.txt", "bravo.txt", "charlie.txt", "delta.txt", "echo.txt", "foxtrot.txt"] as const;
const TAIL_FILES = ["tail-a.txt", "tail-b.txt", "tail-c.txt"] as const;
const MORE_FILES = ["more-a.txt", "more-b.txt", "more-c.txt"] as const;
const BODY_PAD = "Field log supporting this observation. ".repeat(24);

function factBody(fact: string): string {
  return `${fact}\n${BODY_PAD}`;
}

function factFiles(): Record<string, string> {
  return Object.fromEntries(FACT_FILES.map((name, index) => [name, factBody(FACTS[index] ?? "")]));
}

function dummyFiles(names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [name, `padding for ${name}\n${BODY_PAD}`]));
}

function says(text: string) {
  return {
    frames: [
      `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ],
  };
}

function readFrames(names: readonly string[], batch: number): { frames: string[] } {
  return {
    frames: [
      `data: ${JSON.stringify({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: names.map((name, index) => ({
                index,
                id: `r-${batch}-${index}`,
                type: "function",
                function: { name: "read", arguments: JSON.stringify({ path: name }) },
              })),
            },
          },
        ],
      })}\n`,
      "data: [DONE]\n",
    ],
  };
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

async function waitUntil(label: string, check: () => boolean, ms = 8_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function boot(input: {
  readonly probe?: MemoryHostPrepareProbe;
  readonly turns: readonly { frames: readonly string[] }[];
  readonly files: Readonly<Record<string, string>>;
  readonly overflowAt?: number;
}) {
  let host = createMemoryHost(
    {
      script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) },
      files: input.files,
    },
    input.probe,
  );
  if (input.overflowAt !== undefined) {
    let executes = 0;
    const overflowed = new Set<string>();
    const execute = host.executeModelNetwork.bind(host);
    const inspect = host.inspectModelNetwork.bind(host);
    host = {
      ...host,
      async executeModelNetwork(request) {
        executes += 1;
        if (executes === input.overflowAt) {
          overflowed.add(request.handle.id);
          const error = new Error("This model's maximum context length is 8192 tokens") as Error & {
            code: string;
          };
          error.code = "MODEL_HTTP_ERROR";
          throw error;
        }
        return execute(request);
      },
      async inspectModelNetwork(handle) {
        if (overflowed.has(handle.id)) {
          return { status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined };
        }
        return inspect(handle);
      },
    };
  }
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, cred, grant, host };
}

function findFactExcerpts(older: readonly ContextCompactionRecord[]): {
  readonly excerpts: readonly { readonly record: number; readonly text: string }[];
} {
  const excerpts: { record: number; text: string }[] = [];
  for (const [record, row] of older.entries()) {
    for (const fact of FACTS) {
      if (row.text.includes(fact)) {
        excerpts.push({ record, text: fact });
      }
    }
  }
  return { excerpts };
}

function openaiPairing(bodyText: string): { readonly orphaned: string[]; readonly missing: string[] } {
  const payload = JSON.parse(bodyText) as { messages?: unknown[] };
  const pending = new Set<string>();
  const orphaned: string[] = [];
  for (const message of payload.messages ?? []) {
    if (typeof message !== "object" || message === null) {
      continue;
    }
    const row = message as {
      role?: string;
      tool_calls?: { id?: string }[];
      tool_call_id?: string;
    };
    for (const call of row.tool_calls ?? []) {
      if (typeof call.id === "string") {
        pending.add(call.id);
      }
    }
    if (row.role === "tool" && typeof row.tool_call_id === "string" && !pending.delete(row.tool_call_id)) {
      orphaned.push(row.tool_call_id);
    }
  }
  return { orphaned, missing: [...pending] };
}

describe("显式空选择：公开 startAgentRun", () => {
  it("先保留关键摘录、随后空选择：下一请求保住任务和纠正，旧摘录退出，原账可读", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const calls: {
      older: readonly ContextCompactionRecord[];
      retained?: readonly ContextCompactionRecord[];
    }[] = [];
    const files = { ...factFiles(), ...dummyFiles(TAIL_FILES), ...dummyFiles(MORE_FILES) };
    const { runtime, cred, grant } = await boot({
      probe,
      files,
      turns: [
        readFrames(FACT_FILES, 1),
        ...TAIL_FILES.map((name, index) => readFrames([name], index + 10)),
        ...MORE_FILES.map((name, index) => readFrames([name], index + 20)),
        says("done"),
      ],
    });
    const seen: ModelEvent[] = [];
    let toolResults = 0;
    const session = await runtime.sessions.create();
    const { run, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "Ship the crate labeled ORANGE-TASK before dusk." }],
      },
      agent: {
        idempotencyKey: `empty-keep-${Math.random()}`.replace(".", "-"),
        mode: "plan",
        budget: { maxTurns: 20 },
      },
      context: { compactAboveTokens: 1 },
      compactor: async (input) => {
        calls.push({
          older: input.older,
          ...(input.retained === undefined ? {} : { retained: input.retained }),
        });
        if (calls.length === 1) {
          return findFactExcerpts(input.older);
        }
        return { excerpts: [] };
      },
    });
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        toolResults += 1;
        if (toolResults === 2) {
          control.steer({ text: "First correction: keep ORANGE-TASK." });
          control.steer({ text: "Second correction: also keep the crate count." });
        }
      }
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(calls.length).toBeGreaterThan(1);
    expect(findFactExcerpts(calls[0]?.older ?? []).excerpts).toHaveLength(6);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    expect(seen.some((event) => event.type === "compaction-failed")).toBe(false);
    const body = probe.bodies?.at(-1) ?? "";
    expect(body).toContain("Ship the crate labeled ORANGE-TASK before dusk.");
    expect(body).toContain("First correction: keep ORANGE-TASK.");
    expect(body).toContain("Second correction: also keep the crate count.");
    for (const fact of FACTS) {
      expect(calls[1]?.retained?.some((record) => record.text === fact)).toBe(true);
      expect(body).not.toContain(fact);
    }
    expect(probe.bodies?.some((body) => body.includes("[retained tool-result"))).toBe(true);
    expect(body).not.toContain("[retained tool-result");
    expect(body).toContain("padding for more-c.txt");
    expect(body).not.toContain("padding for tail-a.txt");
    const paired = openaiPairing(body);
    expect(paired.orphaned).toEqual([]);
    expect(paired.missing).toEqual([]);
    const expectedReads = FACT_FILES.length + TAIL_FILES.length + MORE_FILES.length;
    expect(seen.filter((event) => event.type === "tool-result")).toHaveLength(expectedReads);
    const replayed = await session.replay(run.ref);
    expect(replayed.filter((event) => event.type === "tool-result")).toHaveLength(expectedReads);
    expect(replayed.some((event) => event.type === "compacted")).toBe(true);
    expect(
      replayed.some(
        (event) =>
          event.type === "prompt" && "text" in event && event.text.includes("ORANGE-TASK"),
      ),
    ).toBe(true);
    expect(replayed.some((event) => event.type === "completed")).toBe(true);
    await runtime.shutdown();
  }, 20_000);

  it("首次也可以显式空选择，不要求已经有 retained", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let asked = 0;
    const files = { ...factFiles(), ...dummyFiles(TAIL_FILES), ...dummyFiles(MORE_FILES) };
    const { runtime, cred, grant } = await boot({
      probe,
      files,
      turns: [
        readFrames(FACT_FILES, 1),
        ...TAIL_FILES.map((name, index) => readFrames([name], index + 10)),
        ...MORE_FILES.map((name, index) => readFrames([name], index + 20)),
        says("done"),
      ],
    });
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
        messages: [{ role: "user", text: "Keep the live task even if nothing is retained." }],
      },
      agent: {
        idempotencyKey: `empty-first-${Math.random()}`.replace(".", "-"),
        mode: "plan",
        budget: { maxTurns: 20 },
      },
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        asked += 1;
        return { excerpts: [] };
      },
    });
    expect((await waitTerminal(run, seen)).type).toBe("completed");
    expect(asked).toBeGreaterThan(0);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    const body = probe.bodies?.at(-1) ?? "";
    expect(body).toContain("Keep the live task even if nothing is retained.");
    expect(body).not.toContain(FACTS[0]);
    expect(body).toContain("padding for more-c.txt");
    const replayed = await session.replay(run.ref);
    expect(replayed.filter((event) => event.type === "tool-result")).toHaveLength(
      FACT_FILES.length + TAIL_FILES.length + MORE_FILES.length,
    );
    await runtime.shutdown();
  }, 20_000);
});

describe("显式空选择：取消、窗口与无旧段", () => {
  it("取消等待中的摘要后，迟到的空选择不提交、无后续模型请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (value: { readonly excerpts: readonly never[] }) => void = () => undefined;
    let held = false;
    const hung = new Promise<{ readonly excerpts: readonly never[] }>((resolve) => {
      release = resolve;
    });
    const { runtime, cred, grant } = await boot({
      probe,
      files: { "a.ts": `export const a = 1;\n${BODY_PAD}` },
      turns: [
        readFrames(["a.ts"], 1),
        readFrames(["a.ts"], 2),
        readFrames(["a.ts"], 3),
        readFrames(["a.ts"], 4),
        readFrames(["a.ts"], 5),
        readFrames(["a.ts"], 6),
        readFrames(["a.ts"], 7),
        says("should not run"),
      ],
    });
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
        messages: [{ role: "user", text: "Stay with the live task." }],
      },
      agent: { idempotencyKey: `empty-cancel-${Math.random()}`.replace(".", "-"), mode: "plan" },
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const ended = waitTerminal(run, seen);
    await waitUntil("held", () => held);
    const prepared = probe.prepareCount ?? 0;
    await run.cancel();
    expect((await ended).type).toBe("cancelled");
    expect(seen.some((event) => event.type === "compacted")).toBe(false);
    expect(seen.some((event) => event.type === "compaction-cancelled")).toBe(true);
    release({ excerpts: [] });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(seen.some((event) => event.type === "compacted")).toBe(false);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    const replayed = await session.replay(run.ref);
    expect(
      replayed.some(
        (event) => event.type === "prompt" && "text" in event && event.text.includes("Stay with the live task."),
      ),
    ).toBe(true);
    expect(replayed.some((event) => event.type === "cancelled")).toBe(true);
    await runtime.shutdown();
  }, 20_000);

  it("空选择缩短后仍装不下窗口：最近那批截短，同一跑接着做", async () => {
    const huge = `recent required result ${"BLOCK ".repeat(4_000)}`;
    const probe: MemoryHostPrepareProbe = {};
    let asked = 0;
    const { runtime, cred, grant } = await boot({
      probe,
      files: {
        "old-a.txt": "old-a reducible body\nField note.\n",
        "old-b.txt": "old-b reducible body\nField note.\n",
        "old-c.txt": "old-c reducible body\nField note.\n",
        "huge.txt": huge,
      },
      turns: [
        readFrames(["old-a.txt"], 1),
        readFrames(["old-b.txt"], 2),
        readFrames(["old-c.txt"], 3),
        readFrames(["huge.txt"], 4),
        says("should not run"),
      ],
    });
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
        messages: [{ role: "user", text: "Keep the live task." }],
      },
      agent: {
        idempotencyKey: `empty-win-${Math.random()}`.replace(".", "-"),
        mode: "plan",
        toolNames: ["read"],
      },
      context: { compactAboveTokens: 3000, windowTokens: 3000 },
      compactor: async () => {
        asked += 1;
        return { excerpts: [] };
      },
    });
    const terminal = await waitTerminal(run, seen);
    expect(asked).toBe(1);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    expect(terminal.type).toBe("completed");
    expect(probe.prepareCount).toBe(5);
    expect(probe.bodyText).toContain("Keep the live task.");
    expect(probe.bodyText).toContain("cut to fit this window");
    const replayed = await session.replay(run.ref);
    expect(
      replayed.some(
        (event) => event.type === "tool-result" && "text" in event && event.text.includes("recent required result"),
      ),
    ).toBe(true);
    expect(
      replayed.some(
        (event) => event.type === "prompt" && "text" in event && event.text.includes("Keep the live task."),
      ),
    ).toBe(true);
    await runtime.shutdown();
  }, 20_000);

  it("没有可替换旧段时不调用摘要；溢出也不能靠空选择空转", async () => {
    const probeShort: MemoryHostPrepareProbe = {};
    let askedShort = 0;
    const short = await boot({
      probe: probeShort,
      files: { "a.ts": "export const a = 1;\n" },
      turns: [says("done")],
    });
    const seenShort: ModelEvent[] = [];
    const shortRun = await short.runtime.startAgentRun({
      session: await short.runtime.sessions.create(),
      rootRef: short.grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: short.cred.ref,
        messages: [{ role: "user", text: "Nothing old to replace." }],
      },
      agent: { idempotencyKey: `empty-nold-${Math.random()}`.replace(".", "-"), mode: "plan" },
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        askedShort += 1;
        return { excerpts: [] };
      },
    });
    expect((await waitTerminal(shortRun.run, seenShort)).type).toBe("completed");
    expect(askedShort).toBe(0);
    expect(seenShort.some((event) => event.type === "compacted")).toBe(false);
    expect(seenShort.some((event) => event.type === "compaction-started")).toBe(false);
    await short.runtime.shutdown();

    const probeOverflow: MemoryHostPrepareProbe = {};
    let askedOverflow = 0;
    const overflowed = await boot({
      probe: probeOverflow,
      files: { "a.ts": "export const a = 1;\n" },
      overflowAt: 1,
      turns: [says("should not run")],
    });
    const session = await overflowed.runtime.sessions.create();
    const seenOverflow: ModelEvent[] = [];
    const overflowRun = await overflowed.runtime.startAgentRun({
      session,
      rootRef: overflowed.grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: overflowed.cred.ref,
        messages: [{ role: "user", text: "Overflow with no old prefix." }],
      },
      agent: { idempotencyKey: `empty-nprog-${Math.random()}`.replace(".", "-"), mode: "plan" },
      context: { compactAboveTokens: 10_000_000 },
      compactor: async () => {
        askedOverflow += 1;
        return { excerpts: [] };
      },
    });
    const terminal = await waitTerminal(overflowRun.run, seenOverflow);
    expect(askedOverflow).toBe(0);
    expect(seenOverflow.some((event) => event.type === "compacted")).toBe(false);
    expect(terminal.type).toBe("failed");
    expect(probeOverflow.prepareCount).toBe(1);
    const replayed = await session.replay(overflowRun.run.ref);
    expect(
      replayed.some(
        (event) =>
          event.type === "prompt" && "text" in event && event.text.includes("Overflow with no old prefix."),
      ),
    ).toBe(true);
    await overflowed.runtime.shutdown();
  }, 20_000);
});
