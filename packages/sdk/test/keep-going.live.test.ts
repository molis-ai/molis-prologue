import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type AgentControl, type ContextCompactor, type DynamicTool, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 装满了不停：同一跑里收起旧内容接着做；人说的话、做完的事各一行、结局不明的写入都还在；下一跑从收好的地方开。
 * 模型是本机一个真的 HTTP 服务，存储和事件账是真的。
 */
type Step = readonly { readonly name: string; readonly args: object }[];
const WINDOW = 12_000;
const log = (n: number): string => `FAIL case-${n}\n${"output ".repeat(330)}MIDDLE-${n}.\n${"output ".repeat(330)}\nTests ${n} failed`;
const work = (count: number, from = 0): Step[] => Array.from({ length: count }, (_, n) => [{ name: "run-tests", args: { n: from + n } }]);

interface RoundOptions {
  readonly compactor?: ContextCompactor;
  readonly window?: number;
  readonly above?: number;
  readonly keepTailRatio?: number;
  readonly material?: string;
  readonly onEvent?: (event: ModelEvent, control: AgentControl) => void;
}

async function lab(use: (lab: {
  bodies: string[]; made: () => number; summarize: ContextCompactor; refuse: (count: number) => void;
  round: (key: string, said: string, steps: readonly Step[], options?: RoundOptions) => Promise<ModelEvent[]>;
  compactNow: (options?: RoundOptions & { readonly signal?: AbortSignal }) => ReturnType<Awaited<ReturnType<typeof createRuntime>>["compactSession"]>;
  runs: () => Promise<number>;
}) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "keep-going-"));
  const bodies: string[] = [];
  let queue: Step[] = [], ids = 0, made = 0, refusals = 0;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    bodies.push(body);
    if (refusals > 0) {
      refusals -= 1;
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "This model's maximum context length is 9000 tokens", code: "context_length_exceeded" } }));
      return;
    }
    const step = queue.shift();
    const delta = step === undefined ? { content: "Finished." } : { tool_calls: step.map((call, index) => ({ index, id: `id-${++ids}`, type: "function",
      function: { name: call.name, arguments: JSON.stringify(call.args) } })) };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("loopback required");
  const tools: DynamicTool[] = [{ registration: { name: "run-tests", description: "Run the tests", effectKind: "exec", timeoutMs: 5_000,
    parameters: { type: "object", properties: { n: { type: "integer" } } } }, run: ({ args }) => Promise.resolve(log(Number(args.n))) }];
  const runtime = await createRuntime({ app: { appId: "keep-going.example", appVersion: "1.0.0" }, preset: "local-agent",
    host: createNodeHost({ storageRoot: join(dir, "store") }), network: { model: true, loopback: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    config: { context: { microCompaction: { keepRecentTurns: 1_000 } } } });
  const summarize: ContextCompactor = () => Promise.resolve(`summary-${++made}`);
  try {
    const session = await runtime.sessions.create();
    const { ref: credentialRef } = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const start = { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, model: "test", credentialRef, promptCache: "off" } as const;
    const recipe = async (options: RoundOptions) => {
      const stage = options.material === undefined ? undefined
        : runtime.resources.stage({ mediaKind: "text", byteLength: Buffer.byteLength(options.material), label: "board" });
      stage?.write(new TextEncoder().encode(options.material));
      const resource = stage?.publish().ref;
      return { session, tools, compactor: options.compactor ?? summarize,
        context: { windowTokens: options.window ?? WINDOW, compactAboveTokens: options.above ?? 9_000,
          ...(options.keepTailRatio !== undefined && { keepTailRatio: options.keepTailRatio }) },
        agent: { toolNames: ["run-tests"], ...(resource && { mount: { textResources: [{ ref: resource, as: "original" as const }] } }) } };
    };
    await use({ bodies, made: () => made, summarize, refuse: (count) => { refusals = count; },
      runs: async () => (await session.terminalRuns()).length,
      compactNow: async ({ signal, ...options } = {}) => runtime.compactSession({ ...await recipe(options), start, ...(signal && { signal }) }),
      round: async (key, said, steps, options = {}) => {
        queue = [...steps];
        const { agent, ...rest } = await recipe(options);
        const started = await runtime.startAgentRun({ ...rest, history: "session", agent: { ...agent, idempotencyKey: key },
          start: { ...start, messages: [{ role: "user", text: said }] } });
        return ended(started.run, (event) => options.onEvent?.(event, started.control));
      } });
  } finally {
    await runtime.shutdown();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
}

function ended(run: Run, onEvent: (event: ModelEvent) => void): Promise<ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve) => run.subscribe((event) => {
    seen.push(event);
    onEvent(event);
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(seen);
  }));
}
const kinds = (seen: readonly ModelEvent[]): string[] => seen.map((event) => event.type);
/** Only in the full output: a receipt keeps its start and its end. */
const whole = (n: number): string => `MIDDLE-${n}.`;

it("命令结果攒满窗口，摘要一直写不成：同一跑里接着做完，人的话每次都在，做过的各留一行", async () => {
  await lab(async ({ round, bodies }) => {
    const seen = await round("full", "Fix the export. 别动数据库。", work(14), { compactor: () => Promise.reject(new Error("no summary")) });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(seen.filter((event) => event.type === "compacted").length).toBeGreaterThan(0);
    expect(seen.find((event) => event.type === "compacted")).toMatchObject({ withoutSummary: true });
    expect(bodies).toHaveLength(15);
    for (const body of bodies) expect(body).toContain("别动数据库");
    const last = bodies.at(-1)!;
    expect(last).toContain(whole(13));
    expect(last).not.toContain(whole(0));
    // The first run's receipt: what was asked, and how it ended.
    expect(last).toContain("tool-receipt");
    expect(last).toContain("FAIL case-0");
    expect(last).toContain("Tests 0 failed");
    expect(last).toContain("earlier-content-released");
  });
});

it("摘要写成了：旧命令不再原样留着，摘要和每笔一行都在，窗口真的空出来", async () => {
  await lab(async ({ round, bodies, made }) => {
    const seen = await round("summed", "Fix the export. 别动数据库。", work(12));
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(made()).toBeGreaterThan(0);
    expect(made()).toBeLessThan(6);
    const last = bodies.at(-1)!;
    expect(last).toContain(`summary-${made()}`);
    expect(last).toContain("Tests 0 failed");
    expect(last).not.toContain(whole(0));
    // Lines for finished steps come before the summary: the next compaction leaves them where they are.
    expect(last.indexOf("Tests 0 failed")).toBeLessThan(last.indexOf(`summary-${made()}`));
  });
});

it("下一跑从收好的地方开：不重压整段历史，每跑换了固定资料也接得上", async () => {
  await lab(async ({ round, bodies, made }) => {
    await round("one", "Fix the export. 别动数据库。", work(12), { material: "board as of round one" });
    const before = made();
    const seen = await round("two", "Now write it up.", [], { material: "board as of round two" });
    expect(kinds(seen)).not.toContain("compaction-started");
    expect(made()).toBe(before);
    const last = bodies.at(-1)!;
    expect(last).toContain(`summary-${before}`);
    expect(last).toContain("别动数据库");
    expect(last).toContain("board as of round two");
    expect(last).not.toContain(whole(0));
  });
});

it("对方两次说放不下：先压，再丢掉旧内容，同一步接着做，不重跑命令", async () => {
  await lab(async ({ round, bodies, refuse }) => {
    let calls = 0;
    const seen = await round("refused", "Fix the export. 别动数据库。", work(4), { window: 1_000_000, above: 900_000, onEvent: (event) => {
      if (event.type === "tool-result" && ++calls === 4) refuse(2);
    } });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(seen.filter((event) => event.type === "tool-result")).toHaveLength(4);
    expect(bodies).toHaveLength(7);
    expect(bodies[6]!.length).toBeLessThan(bodies[5]!.length);
    expect(bodies[5]!.length).toBeLessThan(bodies[4]!.length);
    expect(bodies.at(-1)).toContain("别动数据库");
  });
});

it("在跑时点整理：下一次请求前就变小，不等装满；没有旧内容就说跳过", async () => {
  await lab(async ({ round, bodies, made }) => {
    let calls = 0;
    const seen = await round("asked", "Fix the export. 别动数据库。", work(5), { window: 1_000_000, above: 900_000, onEvent: (event, control) => {
      if (event.type === "tool-result" && ++calls === 4) control.compact();
    } });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(made()).toBe(1);
    expect(bodies[4]!.length).toBeLessThan(bodies[3]!.length);
    expect(bodies[4]).toContain("summary-1");
    const nothing = await round("nothing", "And now?", work(1), { window: 1_000_000, above: 900_000, onEvent: (event, control) => {
      if (event.type === "tool-call") control.compact();
    } });
    expect(nothing.at(-1)).toMatchObject({ type: "completed" });
  });
});

it("停着时点整理：当场存下，不开新的一跑、不发给主模型；下一跑直接用", async () => {
  await lab(async ({ round, bodies, made, compactNow, runs }) => {
    await round("one", "Fix the export. 别动数据库。", work(6), { window: 1_000_000, above: 900_000 });
    const sent = bodies.length;
    const outcome = await compactNow({ window: 1_000_000, above: 900_000 });
    expect(outcome).toMatchObject({ status: "compacted" });
    expect(made()).toBe(1);
    expect(await runs()).toBe(1);
    expect(bodies).toHaveLength(sent);
    await round("two", "Now write it up.", [], { window: 1_000_000, above: 900_000 });
    const last = bodies.at(-1)!;
    expect(last.length).toBeLessThan(bodies[sent - 1]!.length / 2);
    expect(last).toContain("summary-1");
    expect(last).toContain("Tests 0 failed");
    expect(last).toContain("别动数据库");
    expect(made()).toBe(1);
  });
});

it("停着整理没写成：抛出原因，历史和上一份都不变；正在跑的会话不收", async () => {
  await lab(async ({ round, bodies, compactNow }) => {
    let busy: Promise<unknown> | undefined;
    await round("one", "Fix the export.", work(4), { window: 1_000_000, above: 900_000, onEvent: (event) => {
      if (event.type === "tool-call" && !busy) busy = compactNow().then(() => "ran", (error: { code?: string }) => error.code);
    } });
    expect(await busy).toBe("SESSION_RUN_ACTIVE");
    await expect(compactNow({ compactor: () => Promise.reject(new Error("offline")) })).rejects.toThrow("offline");
    await expect(compactNow({ signal: AbortSignal.abort() })).rejects.toMatchObject({ code: "CANCELLED" });
    await round("two", "Now write it up.", [], { window: 1_000_000, above: 900_000 });
    expect(bodies.at(-1)).toContain(whole(0));
  });
});

it("留多少按这一跑说的算", async () => {
  await lab(async ({ round, bodies }) => {
    await round("wide", "Fix it.", work(6), { keepTailRatio: 0.6, above: 11_000 });
    const wide = bodies.at(-1)!.split("tool_call_id").length;
    await expect(round("bad", "x", [], { keepTailRatio: 2 })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(wide).toBeGreaterThan(2);
  });
});
