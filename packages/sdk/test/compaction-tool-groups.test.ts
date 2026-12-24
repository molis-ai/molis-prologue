import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Run } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const PROTOCOLS = ["anthropic-compatible", "openai-compatible"] as const;
type Protocol = (typeof PROTOCOLS)[number];

const MIXED_FILES = ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt", "f.txt"] as const;
const HUGE_FILES = ["g1.txt", "g2.txt", "g3.txt", "g4.txt", "g5.txt", "g6.txt", "g7.txt", "g8.txt"] as const;
const SUMMARY = "Keep the original request and completed read facts.";

function fact(name: string): string {
  return `KEEP-FACT-${name}\n${"Observed workspace record for this file. ".repeat(24)}`;
}

function filesOf(names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [name, fact(name)]));
}

function doneFrames(protocol: Protocol): { frames: string[] } {
  if (protocol === "openai-compatible") {
    return {
      frames: ['data: {"choices":[{"index":0,"delta":{"content":"done"}}]}\n', "data: [DONE]\n"],
    };
  }
  return {
    frames: [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"done"}}\n',
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function readFrames(protocol: Protocol, names: readonly string[], batch: number): { frames: string[] } {
  if (protocol === "openai-compatible") {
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
  return {
    frames: [
      ...names.map(
        (name, index) =>
          `data: ${JSON.stringify({
            type: "content_block_start",
            index,
            content_block: { type: "tool_use", id: `r-${batch}-${index}`, name: "read", input: { path: name } },
          })}\n`,
      ),
      'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n',
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function mixedTurns(protocol: Protocol): { frames: string[] }[] {
  return [
    readFrames(protocol, ["a.txt"], 1),
    readFrames(protocol, ["b.txt"], 2),
    readFrames(protocol, ["c.txt"], 3),
    readFrames(protocol, ["d.txt"], 4),
    readFrames(protocol, ["e.txt", "f.txt"], 5),
    doneFrames(protocol),
  ];
}

function hugeTurns(protocol: Protocol): { frames: string[] }[] {
  return [readFrames(protocol, HUGE_FILES, 1), doneFrames(protocol)];
}

function endpoint(protocol: Protocol): string {
  return protocol === "anthropic-compatible"
    ? "https://api.example.com/v1/messages"
    : "https://api.example.com/v1/chat/completions";
}

/**
 * 从实际协议请求体核对调用/结果配对。不读取生产切点函数。
 */
function pairing(
  protocol: Protocol,
  bodyText: string,
): { readonly orphaned: string[]; readonly missingResults: string[] } {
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
      content?: unknown;
    };
    if (protocol === "openai-compatible") {
      for (const call of row.tool_calls ?? []) {
        if (typeof call.id === "string") {
          pending.add(call.id);
        }
      }
      if (row.role === "tool" && typeof row.tool_call_id === "string" && !pending.delete(row.tool_call_id)) {
        orphaned.push(row.tool_call_id);
      }
      continue;
    }
    if (!Array.isArray(row.content)) {
      continue;
    }
    for (const block of row.content) {
      if (typeof block !== "object" || block === null) {
        continue;
      }
      const item = block as { type?: string; id?: string; tool_use_id?: string };
      if (item.type === "tool_use" && typeof item.id === "string") {
        pending.add(item.id);
      }
      if (
        item.type === "tool_result" &&
        typeof item.tool_use_id === "string" &&
        !pending.delete(item.tool_use_id)
      ) {
        orphaned.push(item.tool_use_id);
      }
    }
  }
  return { orphaned, missingResults: [...pending] };
}

/**
 * 按两条协议把 message / tool_result 正文解码出来，再比完整事实。
 * 原始 JSON 里换行是转义的，不能拿未转义多行串去搜。
 */
function decodedBodies(protocol: Protocol, bodyText: string): string[] {
  const payload = JSON.parse(bodyText) as { messages?: unknown[] };
  const out: string[] = [];
  const take = (content: unknown): void => {
    if (typeof content === "string") {
      out.push(content);
      return;
    }
    if (!Array.isArray(content)) {
      return;
    }
    for (const block of content) {
      if (typeof block === "string") {
        out.push(block);
        continue;
      }
      if (typeof block !== "object" || block === null) {
        continue;
      }
      const item = block as { type?: string; text?: unknown; content?: unknown };
      if (typeof item.text === "string") {
        out.push(item.text);
      }
      if (protocol === "anthropic-compatible" && item.type === "tool_result") {
        take(item.content);
      }
    }
  };
  for (const message of payload.messages ?? []) {
    if (typeof message !== "object" || message === null) {
      continue;
    }
    take((message as { content?: unknown }).content);
  }
  return out;
}

function expectDecodedFacts(
  protocol: Protocol,
  bodyText: string,
  present: readonly string[],
  absent: readonly string[] = [],
): void {
  const bodies = decodedBodies(protocol, bodyText);
  for (const fact of present) {
    expect(bodies.some((body) => body.includes(fact))).toBe(true);
  }
  for (const fact of absent) {
    expect(bodies.some((body) => body.includes(fact))).toBe(false);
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

function countReads(
  host: ReturnType<typeof createMemoryHost>,
  names: readonly string[],
): {
  host: ReturnType<typeof createMemoryHost>;
  reads: () => number;
} {
  let reads = 0;
  const wanted = new Set(names);
  const readFile = host.readFile.bind(host);
  return {
    reads: () => reads,
    host: {
      ...host,
      async readFile(input) {
        const result = await readFile(input);
        const key = typeof input.path === "string" ? input.path.replace(/^\.\//, "") : "";
        if (wanted.has(key) || [...wanted].some((name) => key.endsWith(`/${name}`))) {
          reads += 1;
        }
        return result;
      },
    },
  };
}

async function startMixed(input: {
  readonly protocol: Protocol;
  readonly turns: readonly { frames: readonly string[] }[];
  readonly files: Readonly<Record<string, string>>;
  readonly aboveTokens: number;
  readonly overflowAt?: number;
  readonly probe: MemoryHostPrepareProbe;
}) {
  let asked = 0;
  let host = createMemoryHost(
    {
      script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) },
      files: input.files,
    },
    input.probe,
  );
  const counted = countReads(host, Object.keys(input.files));
  host = counted.host;
  if (input.overflowAt !== undefined) {
    host = overflowOnExecute(host, input.overflowAt);
  }
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    config: { context: { compaction: { keepTailRatio: 0.74 } } },
    network: { model: true },
    posture: { sandbox: "workspace-write" },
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
      protocol: input.protocol,
      endpoint: endpoint(input.protocol),
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "Read the files then report." }],
    },
    agent: {
      idempotencyKey: `tg-${input.protocol}-${Math.random()}`.replace(".", "-"),
      mode: "plan",
      budget: { maxTurns: 20 },
      toolNames: ["read"],
    },
    context: { compactAboveTokens: input.aboveTokens },
    compactor: async () => {
      asked += 1;
      return SUMMARY;
    },
  });
  const terminal = await waitTerminal(run, seen);
  const replayed = await session.replay(run.ref);
  return { runtime, run, seen, terminal, replayed, asked, fileReads: counted.reads(), probe: input.probe };
}

describe("压缩保留完整工具批次", () => {
  describe.each(PROTOCOLS)("%s", (protocol) => {
    it("混合单读与并发双读：阈值压缩后请求配对、最近事实保留、原账与副作用不重放", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const result = await startMixed({
        protocol,
        turns: mixedTurns(protocol),
        files: filesOf(MIXED_FILES),
        aboveTokens: 2_000,
        probe,
      });
      expect(result.terminal.type).toBe("completed");
      expect(result.asked).toBeGreaterThan(0);
      expect(result.seen.filter((one) => one.type === "compacted").length).toBeGreaterThan(0);
      expect(result.seen.filter((one) => one.type === "tool-result")).toHaveLength(6);
      expect(result.fileReads).toBe(6);
      expect(result.replayed.filter((one) => one.type === "tool-result")).toHaveLength(6);
      expect(
        result.replayed.some((one) => one.type === "prompt" && "text" in one && one.text.includes("Read the files")),
      ).toBe(true);
      const final = probe.bodies?.at(-1);
      expect(final).toEqual(expect.any(String));
      expect(pairing(protocol, final as string)).toEqual({ orphaned: [], missingResults: [] });
      expect(final).toContain(SUMMARY);
      expectDecodedFacts(
        protocol,
        final as string,
        [fact("c.txt"), fact("e.txt"), fact("f.txt"), fact("d.txt")],
        [fact("a.txt")],
      );
      await result.runtime.shutdown();
    }, 20_000);

    it("混合批次：溢出入口压缩后请求配对、原账与副作用不重放", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const result = await startMixed({
        protocol,
        turns: mixedTurns(protocol),
        files: filesOf(MIXED_FILES),
        aboveTokens: 10_000_000,
        overflowAt: 6,
        probe,
      });
      expect(result.terminal.type).toBe("completed");
      expect(result.asked).toBe(1);
      expect(result.seen.filter((one) => one.type === "compacted")).toHaveLength(1);
      expect(result.seen.filter((one) => one.type === "tool-result")).toHaveLength(6);
      expect(result.fileReads).toBe(6);
      expect(result.replayed.filter((one) => one.type === "tool-result")).toHaveLength(6);
      const final = probe.bodies?.at(-1);
      expect(final).toEqual(expect.any(String));
      expect(pairing(protocol, final as string)).toEqual({ orphaned: [], missingResults: [] });
      expect(final).toContain(SUMMARY);
      expectDecodedFacts(
        protocol,
        final as string,
        [fact("c.txt"), fact("e.txt"), fact("f.txt")],
        [fact("a.txt")],
      );
      await result.runtime.shutdown();
    }, 20_000);

    it("超大末批无法缩短：阈值入口跳过，请求仍配对且不空转摘要", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const result = await startMixed({
        protocol,
        turns: hugeTurns(protocol),
        files: filesOf(HUGE_FILES),
        aboveTokens: 1,
        probe,
      });
      expect(result.terminal.type).toBe("completed");
      expect(result.asked).toBe(0);
      expect(result.seen.some((one) => one.type === "compacted")).toBe(false);
      expect(result.seen.filter((one) => one.type === "tool-result")).toHaveLength(8);
      expect(result.fileReads).toBe(8);
      const final = probe.bodies?.at(-1);
      expect(final).toEqual(expect.any(String));
      expect(pairing(protocol, final as string)).toEqual({ orphaned: [], missingResults: [] });
      expect(final).not.toContain(SUMMARY);
      expectDecodedFacts(
        protocol,
        final as string,
        HUGE_FILES.map((name) => fact(name)),
      );
      await result.runtime.shutdown();
    }, 20_000);

    it("超大末批没有旧段可压：对方说放不下就截短这一批再送，已发生的读取不重放", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const result = await startMixed({
        protocol,
        turns: hugeTurns(protocol),
        files: filesOf(HUGE_FILES),
        aboveTokens: 10_000_000,
        overflowAt: 2,
        probe,
      });
      expect(result.terminal.type).toBe("completed");
      expect(result.asked).toBe(0);
      expect(result.seen.find((one) => one.type === "compacted")).toMatchObject({ withoutSummary: true });
      expect(result.seen.filter((one) => one.type === "tool-result")).toHaveLength(8);
      expect(result.fileReads).toBe(8);
      expect(probe.prepareCount).toBe(3);
      expect(probe.bodyText).toContain("cut to fit this window");
      const final = probe.bodies?.at(-1);
      expect(final).toEqual(expect.any(String));
      expect(pairing(protocol, final as string)).toEqual({ orphaned: [], missingResults: [] });
      await result.runtime.shutdown();
    }, 20_000);
  });
});

describe("压缩与原生思考块", () => {
  it("anthropic：旧批次原生签名随摘要移除，最近未压缩的调用仍保留，签名因前面换过而拿掉", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const summary = "Keep the original request and completed read facts.";
    const sig = (batch: number) => `native-sig-batch-${batch}`;
    const turns = [1, 2, 3, 4, 5].map((batch) => ({
      frames: [
        `data: ${JSON.stringify({
          type: "content_block_start",
          index: 0,
          content_block: { type: "thinking", thinking: "", signature: "" },
        })}\n`,
        `data: ${JSON.stringify({
          type: "content_block_delta",
          index: 0,
          delta: { type: "thinking_delta", thinking: `think-${batch}` },
        })}\n`,
        `data: ${JSON.stringify({
          type: "content_block_delta",
          index: 0,
          delta: { type: "signature_delta", signature: sig(batch) },
        })}\n`,
        `data: ${JSON.stringify({ type: "content_block_stop", index: 0 })}\n`,
        `data: ${JSON.stringify({
          type: "content_block_start",
          index: 1,
          content_block: {
            type: "tool_use",
            id: `r-${batch}-0`,
            name: "read",
            input: { path: `${["a", "b", "c", "d", "e"][batch - 1]}.txt` },
          },
        })}\n`,
        `data: ${JSON.stringify({ type: "content_block_stop", index: 1 })}\n`,
        'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n',
        'data: {"type":"message_stop"}\n',
      ],
    }));
    turns.push(doneFrames("anthropic-compatible"));
    const result = await startMixed({
      protocol: "anthropic-compatible",
      turns,
      files: filesOf(["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"]),
      aboveTokens: 1,
      probe,
    });
    expect(result.terminal.type).toBe("completed");
    const final = probe.bodies?.at(-1) ?? "";
    expect(final).toContain(SUMMARY);
    expect(final).not.toContain(sig(1));
    // 摘要换掉了它前面的字：签名对不上了，还带着就是一次 400。调用本身照样送。
    expect(final).not.toContain(sig(5));
    expect(final).toContain("r-5-0");
    expect(pairing("anthropic-compatible", final)).toEqual({ orphaned: [], missingResults: [] });
    await result.runtime.shutdown();
  }, 20_000);
});
