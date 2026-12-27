import { describe, expect, it } from "vitest";
import { createPrologueError, createRuntime, isContextOverflow, createConservativeCounter, type AgentControl, type AgentControlState, type ContextCompactor, type ModelEvent, type Run } from "../src/index.js";
import { shouldCompact } from "../src/experimental.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const READS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

const small = (id: string) => ({ frames: [READS.frames[0]!.replace("c1", id).replace("a.ts", "tiny.md"), READS.frames[1]!] });

const SEED = 8;

interface OverflowOptions {
  readonly overflowOnly?: boolean;
  readonly overflowLabelled?: boolean;
  readonly overflowTooLarge?: boolean;
  readonly inspectionFails?: boolean;
  readonly partialAnswer?: boolean;
}

function overflowFrom(
  host: ReturnType<typeof createMemoryHost>,
  fromExecute: number,
  options: OverflowOptions,
): ReturnType<typeof createMemoryHost> {
  let executes = 0;
  const overflowed = new Set<string>();
  const execute = host.executeModelNetwork.bind(host);
  const inspect = host.inspectModelNetwork.bind(host);
  return {
    ...host,
    async executeModelNetwork(input) {
      executes += 1;
      if (executes >= fromExecute && (!options.overflowOnly || executes === fromExecute)) {
        overflowed.add(input.handle.id);
        if (options.partialAnswer) input.onFrame(says("partial").frames[0]!);
        if (options.overflowTooLarge) {
          // 网关回的 413：正文是一页 HTML，归不进任何闭集标签，只有状态码。
          throw createPrologueError("MODEL_HTTP_ERROR", "The model provider rejected the request (413).", { status: 413 });
        }
        if (options.overflowLabelled) {
          // 真实 Host 的形状：消息里只有状态码，原因是 Host 本机归好的闭集标签。
          throw createPrologueError("MODEL_HTTP_ERROR", "The model provider rejected the request (400).", {
            status: 400,
            providerReason: "context-overflow",
          });
        }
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
        if (options.inspectionFails) throw new Error("Network inspection unavailable");
        return { status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined };
      }
      return inspect(handle);
    },
  };
}

async function seedHistory(
  runtime: Awaited<ReturnType<typeof createRuntime>>,
  session: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["sessions"]["create"]>>,
  cred: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["credentials"]["write"]>>,
  grant: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["workspace"]["authorize"]>>,
  count = SEED,
): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const seen: ModelEvent[] = [];
    const { run: seeded } = await runtime.startAgentRun({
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
    await waitTerminal(seeded, seen);
  }
}

async function run(options: OverflowOptions & {
  readonly turns: readonly { frames: readonly string[] }[];
  readonly compactor?: ContextCompactor;
  readonly aboveTokens?: number;
  readonly windowTokens?: number;
  readonly revokeOutput?: true;
  readonly keepRecentTurns?: number;
  readonly countCharacters?: true;
  readonly inlineBytes?: number;
  readonly maxSummaryBytes?: number;
  readonly triggerRatio?: number;
  readonly toolNames?: readonly string[];
  readonly fileText?: string;
  readonly toolTimeout?: number;
  /** 先提交这么多轮继承历史，再开压缩这一跑。 */
  readonly seed?: number;
  /** 从第几次 execute 起报溢出（含种子轮）。`only` 时只炸这一次。 */
  readonly overflowFrom?: number;
  readonly script?: unknown;
  readonly messages?: readonly { readonly role: "user"; readonly text: string }[];
  /** 项目自己那份 `AGENTS.md`。给了就一并信任——用来核压缩压不到配方。 */
  readonly projectInstructions?: string;
  /** 看最后一次真的送上线的请求体长什么样。 */
  readonly probe?: MemoryHostPrepareProbe;
  /** 不给按默认（提前压失败、窗口放得下就接着跑）。 */
  readonly continueWhenCompactionFails?: boolean;
}) {
  const seed = options.seed ?? 0;
  const turns = [
    ...Array.from({ length: seed }, (_, index) => says(`seeded reply ${index}`)),
    ...options.turns,
  ];
  let host = createMemoryHost(
    {
      script: (options.script ?? {
        turns: turns.map((one) => ({ frames: [...one.frames] })),
      }) as never,
      files: {
        "tiny.md": "x",
        "a.ts": options.fileText ?? "export const a = 1;\n",
        ...(options.projectInstructions === undefined
          ? {}
          : { "AGENTS.md": options.projectInstructions }),
      },
    },
    options.probe,
  );
  if (options.overflowFrom !== undefined) {
    host = overflowFrom(host, options.overflowFrom, options);
  }
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(options.countCharacters && { contextTokenCounter: {
      basis: "conservative-estimate" as const, count: (text: string) => ({ tokens: text.length, basis: "conservative-estimate" as const }),
    } }),
    config: {
      context: {
        ...(options.aboveTokens === undefined ? {} : { compactAboveTokens: options.aboveTokens }),
        ...(options.keepRecentTurns && { microCompaction: { keepRecentTurns: options.keepRecentTurns } }),
        compaction: {
          ...(options.maxSummaryBytes === undefined ? {} : { maxSummaryBytes: options.maxSummaryBytes }),
          ...(options.triggerRatio === undefined ? {} : { triggerRatio: options.triggerRatio }),
        },
      },
      ...(options.countCharacters && { agent: { repeatNotice: { consecutiveErrors: 1 } } }),
      ...(options.inlineBytes === undefined ? {} : { tool: { observation: { maxBytes: options.inlineBytes } } }),
    },
    ...(options.compactor === undefined
      ? {}
      : {
          slots: {
            "context-compaction": {
              implementation: "test",
              version: "1.0.0",
              impl: options.compactor,
            },
          },
        }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create(options.toolTimeout === undefined ? {} : {
    pack: { id: "timed", config: { tool: { maxTimeoutMs: options.toolTimeout } } },
  });
  if (seed > 0) {
    await seedHistory(runtime, session, cred, grant, seed);
  }
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: options.messages ?? [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `cp-${Math.random()}`.replace(".", "-"), mode: "plan", ...(options.toolNames && { toolNames: options.toolNames }) },
    ...(seed > 0 ? { history: "session" as const } : {}),
    ...(options.projectInstructions === undefined && options.aboveTokens === undefined && options.windowTokens === undefined &&
      options.continueWhenCompactionFails === undefined
      ? {}
      : {
          context: {
            ...(options.aboveTokens === undefined ? {} : { compactAboveTokens: options.aboveTokens }),
            ...(options.continueWhenCompactionFails === undefined ? {} : { continueWhenCompactionFails: options.continueWhenCompactionFails }),
            ...(options.windowTokens === undefined ? {} : { windowTokens: options.windowTokens }),
            ...(options.projectInstructions === undefined ? {} : { projectTrusted: true }),
          },
        }),
  });
  let revoke: Promise<unknown> | undefined;
  if (options.revokeOutput) started.subscribe(event => {
    if (event.type === "tool-result" && event.resourceRef) revoke = runtime.resources.revoke(event.resourceRef);
  });
  await waitTerminal(started, seen);
  if (options.revokeOutput) {
    expect(revoke).toBeDefined();
    await revoke;
    const event = seen.find(item => item.type === "tool-result" && item.resourceRef);
    if (event?.type !== "tool-result" || !event.resourceRef) throw new Error("no original");
    await expect(runtime.resources.readChunk(event.resourceRef, 0, 10)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
  }
  await runtime.shutdown();
  return seen;
}

describe("超预算就先压一次", () => {
  it("装了摘要器，压过之后**发一条事件**", async () => {
    // 一次压缩在外面完全不可见的话，模型的回答会突然变得像换了个人。
    let asked = 0;
    const compactor: ContextCompactor = async ({ older }) => {
      asked += 1;
      return `we discussed ${older.length} things`;
    };
    const seen = await run({
      turns: [READS, READS, READS, READS, READS, READS, READS, says("done")],
      compactor,
      // 阈值压到很低，好让它一定触发。
      aboveTokens: 1,
    });
    expect(asked).toBeGreaterThan(0);
    const compacted = seen.filter(
      (one): one is Extract<ModelEvent, { type: "compacted" }> => one.type === "compacted",
    );
    expect(compacted.length).toBeGreaterThan(0);
    expect(compacted[0]?.replaced).toBeGreaterThan(0);
  }, 20_000);

  it.each(["compacted", "skipped"] as const)("protected context does not retrigger soft compaction after %s", async (outcome) => {
    let asked = 0;
    const probe: MemoryHostPrepareProbe = {};
    const instruction = "Keep this user constraint unchanged. ".repeat(2000);
    const seen = await run({
      seed: SEED,
      messages: [{ role: "user", text: instruction }],
      turns: [READS, READS, READS, READS, READS, READS, says("done")],
      aboveTokens: 4000,
      probe,
      compactor: async () => {
        asked += 1;
        return outcome === "compacted" ? { excerpts: [] } : "too long to shorten ".repeat(1000);
      },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(asked).toBe(1);
    expect(seen.filter(one => one.type === "tool-result")).toHaveLength(6);
    expect(probe.bodyText).toContain(instruction);
    expect(seen.some(one => one.type === (outcome === "compacted" ? "compacted" : "compaction-skipped"))).toBe(true);
  }, 20_000);

  it("new tool observations reaching the soft threshold compact again", async () => {
    let asked = 0;
    const seen = await run({
      seed: SEED,
      messages: [{ role: "user", text: "Keep this user constraint. ".repeat(2000) }],
      fileText: "new observation ".repeat(1500),
      turns: [READS, READS, READS, READS, READS, READS, says("done")],
      aboveTokens: 4000,
      compactor: async () => { asked += 1; return { excerpts: [] }; },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(asked).toBeGreaterThan(1);
    expect(seen.filter(one => one.type === "tool-result")).toHaveLength(6);
  }, 20_000);

  it("a provider overflow bypasses the growth wait after a skipped attempt", async () => {
    let asked = 0;
    const seen = await run({
      seed: SEED,
      messages: [{ role: "user", text: "Keep this user constraint. ".repeat(2000) }],
      turns: [READS, says("done")],
      aboveTokens: 4000,
      overflowFrom: SEED + 2,
      overflowOnly: true,
      compactor: async () => {
        asked += 1;
        return asked === 1 ? "too long to shorten ".repeat(1000) : { excerpts: [] };
      },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(asked).toBe(2);
    expect(seen.filter(one => one.type === "tool-result")).toHaveLength(1);
  }, 20_000);

  it("uses a real output reference even in the only round, without starting a summarizer for an empty prefix", async () => {
    for (const allow of [true, false]) {
      const probe: MemoryHostPrepareProbe = {};
      let asked = 0;
      const seen = await run({
        toolTimeout: 8000, fileText: "n".repeat(40000), turns: [READS, says("done")], windowTokens: 5000,
        toolNames: allow ? ["read", "read-resource"] : ["read"], probe,
        compactor: async () => { asked += 1; return "wrong"; },
      });
      const event = seen.find((e) => e.type === "tool-result");
      expect(event?.resourceRef?.id).toBeTruthy();
      expect(asked).toBe(0);
      if (allow) {
        expect(seen.at(-1)?.type).toBe("completed");
        expect(probe.bodyText).toContain(event!.resourceRef!.id);
        expect(probe.bodyText).toContain("observation compacted: read-resource");
        expect(probe.bodyText).not.toContain("n".repeat(100));
        expect(event?.text).toContain("n".repeat(100));
      } else {
        // No reference to offer: the result itself is cut, and says so.
        expect(seen.at(-1)?.type).toBe("completed");
        expect(probe.prepareCount).toBe(2);
        expect(probe.bodyText).toContain("cut to fit this window");
      }
    }
  });

  it.each([1, 4200])("keeps the micro-reduction whether the summary is too large or unnecessary (threshold %i)", async (aboveTokens) => {
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      fileText: "m".repeat(40000), turns: [{ frames: READS.frames.map(s => s.replace("a.ts", "tiny.md")) }, READS, says("ok")],
      toolNames: ["read", "read-resource"], windowTokens: 5200, aboveTokens,
      probe, compactor: async () => "ok",
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(seen.some(e => e.type === "compaction-skipped")).toBe(aboveTokens === 1);
    expect(seen.some(e => e.type === "compacted")).toBe(false);
    expect(probe.bodyText).toContain("observation compacted: read-resource");
    expect(probe.bodyText).toContain("tiny.md");
    expect(probe.bodyText).not.toContain("m".repeat(100));
  });

  // The last one would fit the window and leave the answer too little of it.
  it.each([
    { windowTokens: 18_000, aboveTokens: 300, shown: [0, 1, 1, 1], summaries: 2 },
    { windowTokens: 70_000, aboveTokens: 12_000, shown: [0, 1, 1, 1], summaries: 0 },
    { windowTokens: 14_000, aboveTokens: 300, shown: [0, 0, 0, 0], summaries: 2 },
  ])("a result that just came is given whole and named once the model has had it, for no more summaries ($windowTokens)", async ({ windowTokens, aboveTokens, shown, summaries }) => {
    const probe: MemoryHostPrepareProbe = {};
    let asked = 0;
    const seen = await run({
      toolTimeout: 8000, fileText: `FIRST WORDS ${"n".repeat(40_000)} LAST WORDS`, turns: [READS, READS, READS, says("done")], aboveTokens, windowTokens,
      toolNames: ["read", "read-resource"], probe, compactor: async () => { asked += 1; return "The file holds n."; },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    // After each read the request holds that one's text, and no longer the one before it.
    expect(probe.bodies!.map(body => body.split("FIRST WORDS").length - 1)).toEqual(shown);
    expect(asked).toBe(summaries);
  }, 20_000);

  // The short steps after it add far less than the threshold: the long result must not wait for them to add up.
  it.each([
    { windowTokens: 18_000, aboveTokens: 300 },
    { windowTokens: 18_000, aboveTokens: 600 },
    { windowTokens: 24_000, aboveTokens: 600 },
  ])("a long result given whole beside a summary is named at the next step, and that takes no further summary ($windowTokens, $aboveTokens)", async ({ windowTokens, aboveTokens }) => {
    const probe: MemoryHostPrepareProbe = {};
    const askedBefore: number[] = [];
    let asked = 0;
    const seen = await run({
      toolTimeout: 8000, fileText: `FIRST WORDS ${"n".repeat(40_000)} LAST WORDS`, aboveTokens, windowTokens,
      turns: [small("s1"), small("s2"), small("s3"), READS, READS, small("s4"), small("s5"), small("s6"), says("done")],
      toolNames: ["read", "read-resource"], probe, compactor: async () => { askedBefore.push(probe.bodies!.length); asked += 1; return "The file holds n."; },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(asked).toBeGreaterThan(0);
    // Requests 5 and 6 each bring the read that just came. From the seventh on there is nothing new and long.
    expect(probe.bodies!.map(body => body.split("FIRST WORDS").length - 1)).toEqual([0, 0, 0, 0, 1, 1, 0, 0, 0]);
    expect(askedBefore.filter(sent => sent === 6)).toEqual([]);
  }, 20_000);

  // The person's own text alone is over the threshold, so the request never gets back under it.
  it("only what a compaction left whole is named at the next step: what is read after it stays until the next compaction", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      seed: 2, toolTimeout: 8000, inlineBytes: 5_000, fileText: `FIRST WORDS ${"word ".repeat(1_100)}LAST WORDS`, aboveTokens: 4_000, windowTokens: 80_000,
      messages: [{ role: "user", text: "Keep this constraint. ".repeat(1_100) }], turns: [...Array.from({ length: 12 }, () => READS), says("done")],
      toolNames: ["read", "read-resource"], probe, compactor: async () => "The file holds n.",
    });
    expect(seen.at(-1)?.type).toBe("completed");
    const shown = probe.bodies!.map(body => body.split("FIRST WORDS").length - 1);
    const firstDrop = shown.findIndex((count, at) => at > 0 && count < shown[at - 1]!);
    expect(firstDrop).toBeGreaterThan(0);
    expect(Math.max(...shown.slice(firstDrop))).toBeGreaterThan(1);
  }, 20_000);

  it.each([3_000, 5_000])("a long answer in several pieces after a result left whole can still be summed up (%s)", async words => {
    const piece = { frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "and ".repeat(words) }, finish_reason: "length" }] })}\n`, "data: [DONE]\n"] };
    const seen = await run({
      toolTimeout: 8000, inlineBytes: 5_000, fileText: `FIRST WORDS ${"word ".repeat(2_000)}LAST WORDS`, aboveTokens: 3_000, windowTokens: 16_000,
      continueWhenCompactionFails: false, turns: [READS, READS, READS, READS, ...Array.from({ length: 7 }, () => piece), says("done")],
      toolNames: ["read", "read-resource"], compactor: async () => "The file holds n.",
    });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
  }, 20_000);

  // The model was sent the text and nothing came of it: the request that is made again still needs it.
  const EMPTY = { frames: ["data: [DONE]\n"] }, CUT_OFF = { frames: ['data: {"choices":[{"index":0,"delta":{"content":"half an ans"}}]}\n',
    'data: {"choices":[{"index":0,"delta":{},"finish_reason":"length"}]}\n', "data: [DONE]\n"] };
  it.each([
    ["empty, after other steps", EMPTY, ["s1", "s2", "s3"]], ["cut off, after other steps", CUT_OFF, ["s1", "s2", "s3"]],
    ["empty", EMPTY, []], ["cut off", CUT_OFF, []],
  ] as const)("a long result given whole stays while the answer to it was %s", async (_name, broken, before) => {
      const probe: MemoryHostPrepareProbe = {};
      const seen = await run({
        toolTimeout: 8000, fileText: `FIRST WORDS ${"n".repeat(40_000)} LAST WORDS`, aboveTokens: 300, windowTokens: 24_000,
        turns: [...before.map(small), READS, broken, small("s4"), says("done")],
        toolNames: ["read", "read-resource"], probe, compactor: async () => "The file holds n.",
      });
      expect(seen.at(-1)?.type).toBe("completed");
      expect(probe.bodies!.map(body => body.split("FIRST WORDS").length - 1)).toEqual([...before.map(() => 0), 0, 1, 1, 0]);
    }, 20_000);

  it("a long result that became a reference is summed up from a short piece of what it said, however many there are", async () => {
    const given: string[] = [];
    const seen = await run({
      fileText: `FIRST WORDS ${"evidence ".repeat(5000)} LAST WORDS`, toolTimeout: 8000, turns: [READS, READS, READS, READS, says("done")], aboveTokens: 300,
      toolNames: ["read", "read-resource"], compactor: async ({ older }) => { given.push(...older.map(one => one.text)); return "The file holds evidence."; },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(seen.some(one => one.type === "compacted")).toBe(true);
    const results = given.filter(text => text.includes("observation compacted: read-resource"));
    expect(results.length).toBeGreaterThan(0);
    for (const text of results) {
      expect(text).toContain("FIRST WORDS");
      expect(text.length).toBeLessThan(2_000);
    }
  }, 20_000);

  it("withdrawn outputs cannot become read-resource hints", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      fileText: "w".repeat(40000), turns: [READS, says("done")], windowTokens: 5000, revokeOutput: true,
      toolNames: ["read", "read-resource"], probe, compactor: async () => "unused",
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.bodyText).toContain("no longer available");
    expect(probe.bodyText).not.toContain("observation compacted: read-resource");
    expect(probe.bodyText).not.toContain(seen.find(e => e.type === "tool-result")!.resourceRef!.id);
  });

  it("includes the actual repeat warning in the last check before dispatch", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      turns: [{ frames: READS.frames.map(s => s.replace("a.ts", "none.md")) }, says("must not dispatch")],
      toolNames: ["read", "read-resource"], countCharacters: true, windowTokens: 1351, probe,
    });
    expect(seen.find(e => e.type === "tool-result")).toMatchObject({ outcome: "failed" });
    expect(seen.at(-1)).toMatchObject({ type: "failed", error: { code: "CONTEXT_BUDGET_EXCEEDED" } });
    expect(probe.prepareCount).toBe(1);
  });

  it("retries one overflow with the newly shortened reference, never replaying the read or calling a summarizer", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let asked = 0;
    const seen = await run({
      fileText: "r".repeat(40000), turns: [READS, says("done")], windowTokens: 64000,
      overflowFrom: 2, overflowOnly: true, overflowLabelled: true,
      toolNames: ["read", "read-resource"], probe,
      compactor: async () => { asked += 1; return "wrong"; },
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(3);
    expect(probe.bodies?.[1]).toContain("r".repeat(500));
    expect(probe.bodyText).not.toContain("r".repeat(500));
    expect(probe.bodyText).toContain("observation compacted: read-resource");
    expect(seen.filter((e) => e.type === "tool-result")).toHaveLength(1);
    expect(asked).toBe(0);
  });

  it("reserves 18 percent of the actual window, with two intact 800-character read rounds", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const calls = Array.from({ length: 8 }, (_, i) => ({ frames: READS.frames.map(s => s.replace("c1", `c${i + 1}`)) }));
    const seen = await run({
      turns: [...calls, says("done")], windowTokens: 10000, countCharacters: true, keepRecentTurns: 100,
      toolNames: ["read", "read-resource"], fileText: "t".repeat(735), probe, compactor: async () => "summary",
    });
    expect(seen.at(-1)?.type).toBe("completed");
    const final = JSON.parse(probe.bodyText!) as { messages: { role: string; tool_call_id?: string }[] };
    expect(final.messages.filter(m => m.role === "tool").map(m => m.tool_call_id)).toEqual(["c7", "c8"]);
    expect(seen.filter(e => e.type === "tool-result")).toHaveLength(8);
  });

  it("honours the actual window and the App's trigger, and gives an absolute Run override priority", async () => {
    for (const [windowTokens, triggerRatio, aboveTokens, expected] of [
      [8000, undefined, undefined, 1], [64000, undefined, undefined, 0],
      [64000, 0.08, undefined, 1], [64000, 0.08, 40000, 0],
    ] as const) {
      let asked = 0;
      const seen = await run({
        seed: SEED, turns: [says("done")], messages: [{ role: "user", text: "A".repeat(19000) }],
        windowTokens, toolNames: ["read"], ...(triggerRatio && { triggerRatio }), ...(aboveTokens && { aboveTokens }),
        compactor: async () => { asked += 1; return "verified"; },
      });
      expect(seen.at(-1)?.type).toBe("completed");
      expect(asked).toBe(expected);
    }
  });

  it("hard window pressure bypasses growth wait and goes on with less, never dispatching oversized context", async () => {
    let asked = 0;
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      seed: SEED,
      messages: [{ role: "user", text: "p".repeat(80000) }],
      toolTimeout: 8000, fileText: "n".repeat(40000),
      inlineBytes: 80_000, // No offloaded reference is available, so the final round is cut to fit.
      turns: [READS, says("went on")],
      aboveTokens: 20000,
      // Initial user input plus tool schemas fits; one bounded read pushes it
      // over the window while adding less than the 20k soft growth threshold.
      windowTokens: 40000,
      probe,
      compactor: async () => {
        asked += 1;
        return asked === 1 ? "too long to shorten ".repeat(1000) : { excerpts: [] };
      },
    });
    expect(asked).toBe(2);
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(SEED + 2);
    expect(probe.bodyText).toContain("p".repeat(80000));
    expect(probe.bodyText).toContain("cut to fit this window");
  }, 20_000);

  it("**没装摘要器就压不了**，不是悄悄丢一半历史", async () => {
    const seen = await run({
      turns: [READS, READS, READS, says("done")],
      aboveTokens: 1,
    });
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    // 照常跑完——压不了不等于跑不了。
    expect(seen.at(-1)?.type).toBe("completed");
  }, 20_000);

  it("运行时日期说明在压缩后仍保留", async () => {
    // 系统配方与可压缩的历史分开：运行时提供的日期不被摘要替代。
    const probe: MemoryHostPrepareProbe = {};
    await run({
      turns: [says("a"), says("b")],
      compactor: async () => "the earlier part",
      aboveTokens: 1,
      seed: SEED,
      probe,
    });
    // 压过之后送上线的那一份里，系统提示还在。
    expect(probe.bodyText).toContain("Today's date on this machine");
    // 而被收起来的那些原文不在了。
    // What the person said in every round stays. What came of those rounds went.
    expect(probe.bodyText).toContain("earlier turn 0");
    expect(probe.bodyText).not.toContain("seeded reply 0");
    expect(probe.bodyText).toContain("the earlier part");
  }, 20_000);

  it("**打包出来的配方也留着**：项目那份约定压过之后还在", async () => {
    /*
     * 本册第 23 行要求新前缀仍含档位说明和必需的引用，第 54 行说
     * 「头是系统消息：它说的是这一轮的档位和工具名单」。那个「头」
     * 来自实际打包的指令。循环不另加代码检查人格或固定工具流程。
     *
     * 所以这一条判的是**配方整体**压不掉，不是「第 0 条还在」。
     */
    const probe: MemoryHostPrepareProbe = {};
    await run({
      turns: [says("a"), says("b")],
      compactor: async () => "the earlier part",
      aboveTokens: 1,
      projectInstructions: "改任何文件之前先跑一次检查命令。",
      seed: SEED,
      probe,
    });
    // 确实压过了：旧段没了，摘要在。
    // What the person said in every round stays. What came of those rounds went.
    expect(probe.bodyText).toContain("earlier turn 0");
    expect(probe.bodyText).not.toContain("seeded reply 0");
    expect(probe.bodyText).toContain("the earlier part");
    // 而项目那份约定还在——它是配方，不是发生过的事。
    expect(probe.bodyText).toContain("改任何文件之前先跑一次检查命令。");
  }, 20_000);

  it("没超阈值就不压", async () => {
    let asked = 0;
    const seen = await run({
      turns: [says("short")],
      compactor: async () => {
        asked += 1;
        return "never";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(0);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
  }, 20_000);

  it("**事件账不删**：压过之后先前的工具结果事件还在", async () => {
    // 压的是下一次请求的前缀，不是历史。
    const seen = await run({
      turns: [READS, READS, READS, READS, READS, READS, READS, says("done")],
      compactor: async () => "summary",
      aboveTokens: 1,
    });
    const before = seen.findIndex((one) => one.type === "compacted");
    expect(before).toBeGreaterThan(0);
    // 压缩之前发出的工具结果一条没少。
    expect(seen.slice(0, before).some((one) => one.type === "tool-result")).toBe(true);
  }, 20_000);
});

describe("溢出后压一次再试同一轮", () => {
  it.each([false, true])("网络检查抛错时仅在零回答字节的溢出后压缩并重采样（已有回答 %s）", async partialAnswer => {
    const probe: MemoryHostPrepareProbe = {};
    let summaries = 0;
    const seen = await run({
      turns: [says("recovered")], seed: SEED, probe,
      overflowFrom: SEED + 1, overflowOnly: true, overflowLabelled: true, inspectionFails: true, partialAnswer,
      aboveTokens: 10_000_000,
      compactor: async () => { summaries++; return "condensed earlier turns"; },
    });
    expect(seen.filter(e => e.type === "retry-waiting" || e.type === "fallback")).toEqual([]);
    expect(summaries).toBe(partialAnswer ? 0 : 1);
    expect(seen.filter(e => e.type === "compacted")).toHaveLength(summaries);
    expect(probe.prepareCount).toBe(SEED + 1 + summaries);
    expect(seen.filter(e => e.type === "text-delta")).toMatchObject([{ text: partialAnswer ? "partial" : "recovered" }]);
    if (partialAnswer) {
      expect(seen.at(-1)).toMatchObject({ type: "failed", error: { providerReason: "context-overflow" } });
    } else {
      expect(probe.bodies?.[SEED]).toContain("earlier turn 0");
      expect(probe.bodyText).toContain("condensed earlier turns");
      // What the person said in every round stays. What came of those rounds went.
      expect(probe.bodyText).toContain("earlier turn 0");
      expect(probe.bodyText).not.toContain("seeded reply 0");
      expect(seen.at(-1)?.type).toBe("completed");
    }
  });

  it("对方报窗口装不下：**压一次，从同一个触发点续**", async () => {
    // 第一次调用报溢出，压完之后第二次成功——而且**不扣轮次**：
    // 那一轮什么也没产出。
    let asked = 0;
    const seen = await run({
      turns: [says("recovered")],
      seed: SEED,
      overflowFrom: SEED + 1,
      overflowOnly: true,
      compactor: async () => {
        asked += 1;
        return "the earlier part, summarised";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(1);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    // 续上之后跑完了。
    expect(seen.at(-1)?.type).toBe("completed");
  }, 20_000);

  it("Host 只给 `providerReason: context-overflow` 标签、消息里没有对方原话时，照样压一次再续", async () => {
    let asked = 0;
    const seen = await run({
      turns: [says("recovered")],
      seed: SEED,
      overflowFrom: SEED + 1,
      overflowOnly: true,
      overflowLabelled: true,
      compactor: async () => {
        asked += 1;
        return "the earlier part, summarised";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(1);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(seen.at(-1)?.type).toBe("completed");
  }, 20_000);

  it("对方回 413（请求过大）、没有任何标签时：当成溢出压一次再续，不原样重发", async () => {
    let asked = 0;
    const seen = await run({
      turns: [says("recovered")],
      seed: SEED,
      overflowFrom: SEED + 1,
      overflowOnly: true,
      overflowTooLarge: true,
      compactor: async () => {
        asked += 1;
        return "the earlier part, summarised";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(1);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(seen.at(-1)?.type).toBe("completed");
  }, 20_000);

  it("**同一个触发点上压完还溢出就不再压**", async () => {
    // 比例留尾后仍可能有可压材料。同一轮只给一次恢复机会。
    let asked = 0;
    const seen = await run({
      turns: [says("should not recover")],
      seed: SEED,
      overflowFrom: SEED + 1,
      compactor: async () => {
        asked += 1;
        return "summary";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(1);
    expect(seen.at(-1)?.type).toBe("failed");
  }, 20_000);

  it("**没装摘要器时，溢出就是一次明确的失败**——不是假装压过了", async () => {
    // 假装压过了会让循环以为「续得上」，于是回到同一个触发点再发
    // 一次，而请求体一个字都没变。
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      turns: [says("should not recover")],
      seed: SEED,
      overflowFrom: SEED + 1,
      probe,
    });
    expect(seen.at(-1)?.type).toBe("failed");
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    // **而且没有多发一次。** 假装压过了会让循环回到同一个触发点再发
    // 一次，而请求体一个字都没变——白花一次钱。种子轮不算进这一跑。
    expect(probe.prepareCount).toBe(SEED + 1);
  }, 20_000);

  it("**没有旧段可压时，溢出就是一次明确的失败**", async () => {
    // 只有两条消息的对话，压缩救不了溢出——那时压不了就是压不了，
    // 不是把仅有的那两条也收进摘要。
    let asked = 0;
    const seen = await run({
      turns: [],
      script: {
        frames: [],
        fail: { code: "MODEL_HTTP_ERROR", message: "maximum context length is 8192 tokens" },
        failSignal: { dispatched: true, retryable: false },
      },
      compactor: async () => {
        asked += 1;
        return "never";
      },
      aboveTokens: 10_000_000,
    });
    expect(asked).toBe(0);
    expect(seen.at(-1)?.type).toBe("failed");
  }, 20_000);

  it("**普通失败不触发压缩**", async () => {
    let asked = 0;
    await run({
      turns: [],
      script: {
        frames: [],
        fail: { code: "MODEL_HTTP_ERROR", message: "503 upstream unavailable" },
        failSignal: { dispatched: true, retryable: false },
      },
      compactor: async () => {
        asked += 1;
        return "never";
      },
      aboveTokens: 10_000_000,
    });
    // 一次网络抖动不该让历史被压掉一半。
    expect(asked).toBe(0);
  }, 20_000);
});

describe("摘要必须有效才提交", () => {
  it("空白摘要不发 compacted；窗口还放得下就用原来的接着跑（默认，D-46）", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const seen = await run({
      turns: [says("answered without the summary")],
      compactor: async () => "  ",
      aboveTokens: 1,
      seed: SEED,
      probe,
    });
    expect(seen.some((one) => one.type === "compaction-started")).toBe(true);
    expect(seen.some((one) => one.type === "compaction-failed")).toBe(true);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount ?? 0).toBe(SEED + 1);
  }, 20_000);

  it("超限摘要不提交，这一跑照常收工", async () => {
    const seen = await run({
      turns: [says("no")],
      maxSummaryBytes: 65_536,
      compactor: async () => "x".repeat(65_537),
      aboveTokens: 1,
      seed: SEED,
    });
    expect(seen.some((one) => one.type === "compaction-failed")).toBe(true);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(seen.at(-1)?.type).toBe("completed");
  }, 20_000);

  it("摘要器抛错：旧段还在；默认接着跑，`continueWhenCompactionFails: false` 才当场失败、零新增请求", async () => {
    const down = async (): Promise<string> => {
      throw new Error("summariser down");
    };
    const goesOn: MemoryHostPrepareProbe = {};
    const continued = await run({ turns: [says("no")], compactor: down, aboveTokens: 1, seed: SEED, probe: goesOn });
    expect(continued.some((one) => one.type === "compaction-failed")).toBe(true);
    expect(continued.some((one) => one.type === "compacted")).toBe(false);
    expect(continued.at(-1)?.type).toBe("completed");
    expect(goesOn.prepareCount ?? 0).toBe(SEED + 1);

    const strict: MemoryHostPrepareProbe = {};
    const stopped = await run({
      turns: [says("no")],
      compactor: down,
      aboveTokens: 1,
      seed: SEED,
      probe: strict,
      continueWhenCompactionFails: false,
    });
    expect(stopped.some((one) => one.type === "compaction-failed")).toBe(true);
    expect(stopped.some((one) => one.type === "compacted")).toBe(false);
    expect(strict.prepareCount ?? 0).toBe(SEED);
    expect(stopped.at(-1)?.type).toBe("failed");
  }, 20_000);

  it("挂起时取消：信号送到摘要器，迟到结果不提交，零新增请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let seenSignal: AbortSignal | undefined;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(
        {
          script: {
            turns: [
              ...Array.from({ length: SEED }, (_, index) => ({
                frames: [...says(`seeded reply ${index}`).frames],
              })),
              { frames: [...says("late").frames] },
            ],
          },
          files: { "a.ts": "export const a = 1;\n" },
        },
        probe,
      ),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: {
        "context-compaction": {
          implementation: "test",
          version: "1.0.0",
          impl: async ({ signal }) => {
            seenSignal = signal;
            return hung;
          },
        },
      },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    await seedHistory(runtime, session, cred, grant);
    const prepared = probe.prepareCount ?? 0;
    const seen: ModelEvent[] = [];
    const { run: started } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `hang-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 1 },
    });
    const finished = new Promise<void>((resolve) => {
      started.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (seenSignal !== undefined) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    await started.cancel();
    await finished;
    expect(seenSignal?.aborted).toBe(true);
    expect(seen.some((one) => one.type === "compaction-cancelled")).toBe(true);
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(seen.at(-1)?.type).toBe("cancelled");
    expect(probe.prepareCount ?? 0).toBe(prepared);
    release("late summary that must be ignored");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(seen.some((one) => one.type === "compacted")).toBe(false);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    await runtime.shutdown();
  }, 20_000);
});

describe("溢出判据", () => {
  it("只认明确说了窗口装不下的那几种", () => {
    // 把一切失败都当溢出，一次网络抖动会让历史被压掉一半，而压掉的
    // 那一半在模型看见的那份里再也回不来。
    expect(isContextOverflow({ code: "MODEL_HTTP_ERROR", providerReason: "context-overflow" })).toBe(true);
    expect(isContextOverflow({ code: "MODEL_HTTP_ERROR", providerReason: "param-unsupported" })).toBe(false);
    expect(isContextOverflow({ message: "This model's maximum context length is 8192 tokens" })).toBe(
      true,
    );
    expect(isContextOverflow({ code: "MODEL_HTTP_ERROR", message: "503 upstream" })).toBe(false);
    expect(isContextOverflow({ message: "connection reset" })).toBe(false);
  });

  it("判压不压按估出来的 token 数", () => {
    const counter = createConservativeCounter();
    expect(shouldCompact({ text: "x".repeat(4000), counter, aboveTokens: 100 })).toBe(true);
    expect(shouldCompact({ text: "short", counter, aboveTokens: 100 })).toBe(false);
  });
});

function seedScriptTurns(turns: readonly { frames: readonly string[] }[]): { frames: string[] }[] {
  return [
    ...Array.from({ length: SEED }, (_, index) => ({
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

function waitTerminal(started: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

describe("压缩完成后、下一次模型请求前的控制边界", () => {
  it("阈值入口：摘要挂起时暂停，释放后 paused、零请求；resume 后一次请求含摘要和两条转向", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(
        {
          script: { turns: seedScriptTurns([says("after resume")]) },
          files: { "a.ts": "export const a = 1;\n" },
        },
        probe,
      ),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    await seedHistory(runtime, session, cred, grant);
    const prepared = probe.prepareCount ?? 0;
    const seen: ModelEvent[] = [];
    const { run: started, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `loop-pause-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const runId = started.ref.id;
    const ended = waitTerminal(started, seen);
    await waitUntil("compactor held", () => held);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    control.pause();
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(control.state).toBe("paused");
    expect(started.ref.id).toBe(runId);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    control.steer({ text: "first steer" });
    control.steer({ text: "second steer" });
    expect(control.queuedSteers).toBe(2);
    control.resume();
    expect((await ended).type).toBe("completed");
    expect(started.ref.id).toBe(runId);
    expect(probe.prepareCount).toBe(prepared + 1);
    const body = probe.bodies?.at(-1) ?? probe.bodyText ?? "";
    expect(body).toContain("HELD-SUMMARY");
    expect(body.indexOf("first steer")).toBeGreaterThanOrEqual(0);
    expect(body.indexOf("second steer")).toBeGreaterThan(body.indexOf("first steer"));
    expect(seen.filter((one) => one.type === "compacted")).toHaveLength(1);
    await runtime.shutdown();
  }, 20_000);

  it("阈值入口：该 paused 边界上取消，零后续请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(
        {
          script: { turns: seedScriptTurns([says("should not run")]) },
          files: { "a.ts": "export const a = 1;\n" },
        },
        probe,
      ),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    await seedHistory(runtime, session, cred, grant);
    const prepared = probe.prepareCount ?? 0;
    const seen: ModelEvent[] = [];
    const { run: started, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `loop-pause-cancel-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const ended = waitTerminal(started, seen);
    await waitUntil("compactor held", () => held);
    control.pause();
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(probe.prepareCount ?? 0).toBe(prepared);
    await started.cancel();
    expect((await ended).type).toBe("cancelled");
    expect(control.state).toBe("cancelled");
    expect(probe.prepareCount ?? 0).toBe(prepared);
    await runtime.shutdown();
  }, 20_000);

  it("溢出入口：摘要挂起时暂停，恢复后一次后续请求含摘要和两条转向", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    let host = createMemoryHost(
      {
        script: { turns: seedScriptTurns([says("recovered")]) },
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    );
    host = overflowFrom(host, SEED + 1, { overflowOnly: true });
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
    const session = await runtime.sessions.create();
    await seedHistory(runtime, session, cred, grant);
    const prepared = probe.prepareCount ?? 0;
    const seen: ModelEvent[] = [];
    const { run: started, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `loop-ovf-pause-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 10_000_000 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const runId = started.ref.id;
    const ended = waitTerminal(started, seen);
    await waitUntil("compactor held", () => held);
    expect(probe.prepareCount).toBe(prepared + 1);
    control.pause();
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(control.state).toBe("paused");
    expect(started.ref.id).toBe(runId);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(probe.prepareCount).toBe(prepared + 1);
    control.steer({ text: "first steer" });
    control.steer({ text: "second steer" });
    control.resume();
    expect((await ended).type).toBe("completed");
    expect(started.ref.id).toBe(runId);
    expect(probe.prepareCount).toBe(prepared + 2);
    const later = probe.bodies?.at(-1) ?? "";
    expect(later).toContain("HELD-SUMMARY");
    expect(later.indexOf("first steer")).toBeGreaterThanOrEqual(0);
    expect(later.indexOf("second steer")).toBeGreaterThan(later.indexOf("first steer"));
    expect(seen.filter((one) => one.type === "compacted")).toHaveLength(1);
    await runtime.shutdown();
  }, 20_000);

  it("溢出入口：该 paused 边界上取消，零后续请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    let host = createMemoryHost(
      {
        script: { turns: seedScriptTurns([says("should not run")]) },
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    );
    host = overflowFrom(host, SEED + 1, { overflowOnly: true });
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
    const session = await runtime.sessions.create();
    await seedHistory(runtime, session, cred, grant);
    const prepared = probe.prepareCount ?? 0;
    const seen: ModelEvent[] = [];
    const { run: started, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `loop-ovf-cancel-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 10_000_000 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const ended = waitTerminal(started, seen);
    await waitUntil("compactor held", () => held);
    expect(probe.prepareCount).toBe(prepared + 1);
    control.pause();
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(probe.prepareCount).toBe(prepared + 1);
    await started.cancel();
    expect((await ended).type).toBe("cancelled");
    expect(control.state).toBe("cancelled");
    expect(probe.prepareCount).toBe(prepared + 1);
    await runtime.shutdown();
  }, 20_000);
});
