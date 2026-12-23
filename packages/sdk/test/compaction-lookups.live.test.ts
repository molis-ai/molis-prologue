import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type ContextCompactor, type DynamicTool, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/** 长查询的一轮：每步读一页（约 7 KB），可以同步夹一次被退回的读。窗口 12,000，全部页加起来远超它。 */
type Step = readonly { readonly name: string; readonly args: object }[];
const WINDOW = 12_000;
const page = (n: number): string => `page-${n} `.repeat(900);

async function lab(work: (lab: {
  bodies: string[]; made: () => number;
  round: (key: string, steps: readonly Step[], options?: { compactor?: ContextCompactor | null; above?: number }) => Promise<ModelEvent[]>;
}) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "compaction-lookups-"));
  const bodies: string[] = [];
  let queue: Step[] = [], ids = 0, made = 0;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    bodies.push(body);
    const step = queue.shift();
    const delta = step === undefined ? { content: "Finished." } : { tool_calls: step.map((call, index) => ({ index, id: `id-${++ids}`, type: "function",
      function: { name: call.name, arguments: JSON.stringify(call.args) } })) };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("loopback required");
  const tool = (name: string, effectKind: "read" | "external_send", run: DynamicTool["run"]): DynamicTool => ({
    registration: { name, description: name, effectKind, timeoutMs: 5_000, ...(effectKind === "read" && { idempotent: true }),
      parameters: { type: "object", properties: { n: { type: "integer" } } } }, run });
  const tools = [
    tool("look-up", "read", ({ args }) => Promise.resolve(page(Number(args.n)))),
    tool("look-up-refused", "read", () => Promise.reject(new Error("the input does not match"))),
    tool("look-up-denied", "read", () => Promise.resolve("never read")),
    tool("send", "external_send", () => Promise.reject(new Error("sending failed"))),
  ];
  const runtime = await createRuntime({ app: { appId: "lookups.example", appVersion: "1.0.0" }, preset: "local-agent",
    host: createNodeHost({ storageRoot: join(dir, "store") }), network: { model: true, loopback: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }, { source: "user", effect: "deny", match: { what: "tool", name: "look-up-denied" } }],
    config: { context: { microCompaction: { keepRecentTurns: 1_000 } } } });
  const summarize: ContextCompactor = () => Promise.resolve(`summary-${++made}`);
  try {
    const session = await runtime.sessions.create();
    await work({ bodies, made: () => made, round: async (key, steps, options = {}) => {
      queue = [...steps];
      const { ref } = await runtime.credentials.write({ label: key, secret: { plaintext: new TextEncoder().encode("fixture") } });
      const started = await runtime.startAgentRun({ session, history: "session", tools,
        ...(options.compactor === null ? {} : { compactor: options.compactor ?? summarize }),
        start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, model: "test", credentialRef: ref, promptCache: "off",
          messages: [{ role: "user", text: `Request ${key}` }] },
        context: { windowTokens: options.above === undefined ? WINDOW : 1_000_000, compactAboveTokens: options.above ?? 6_000 },
        agent: { idempotencyKey: key, toolNames: tools.map((one) => one.registration.name) } });
      return ended(started.run);
    } });
  } finally {
    await runtime.shutdown();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
}

function ended(run: Run): Promise<ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve) => run.subscribe((event) => {
    seen.push(event);
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(seen);
  }));
}

const pages = (count: number, beside?: string): Step[] => Array.from({ length: count }, (_, n) =>
  [{ name: "look-up", args: { n } }, ...(beside === undefined ? [] : [{ name: beside, args: { n } }])]);

it("一次被退回的读不把同一步的其他结果钉住，长查询能压缩后做完", async () => {
  await lab(async ({ round, bodies, made }) => {
    const seen = await round("refused", pages(12, "look-up-refused"));
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(made()).toBeGreaterThan(1);
    expect(seen.filter((event) => event.type === "tool-result" && event.outcome === "failed")).toHaveLength(12);
    expect(bodies.at(-1)).toContain("page-11");
    expect(bodies.at(-1)).not.toContain("page-0 ");
  });
});

it.each([["失败的写", "send", "sending failed"], ["被授权拒绝的读", "look-up-denied", "EFFECT_NOT_AUTHORIZED"]])("%s离开窗口后仍留一行：做了什么、怎么没成", async (_what, name, said) => {
  await lab(async ({ round, bodies }) => {
    const seen = await round("kept", [[{ name: "look-up", args: { n: 0 } }, { name, args: { n: 0 } }], ...pages(6).slice(1)]);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    expect(bodies.at(-1)).not.toContain("page-0 page-0 page-0 ");
    expect(bodies.at(-1)).toContain("tool-receipt");
    expect(bodies.at(-1)).toContain(said);
  });
});

it("上一轮的历史放不下时，新一轮先压缩再第一次发送", async () => {
  await lab(async ({ round, bodies, made }) => {
    // 上一轮在很大的窗口里跑完，一次也没压：历史原样在账上，换到小窗口就放不下。
    expect((await round("first", pages(12, "look-up-refused"), { above: 900_000 })).at(-1)).toMatchObject({ type: "completed" });
    expect(made()).toBe(0);
    const sent = bodies.length;
    const seen = await round("second", []);
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(bodies).toHaveLength(sent + 1);
    const order = seen.map((event) => event.type);
    expect(order.indexOf("compacted")).toBeGreaterThan(-1);
    expect(order.indexOf("compacted")).toBeLessThan(order.indexOf("text-delta"));
    expect(bodies.at(-1)).toContain("summary-1");
    expect(bodies.at(-1)).toContain("Request second");
    expect(bodies.at(-1)).not.toContain("page-0 ");
  });
});

it("没装摘要器照旧拒绝开跑；摘要失败就丢掉旧内容，这一轮照样做", async () => {
  await lab(async ({ round, bodies }) => {
    await round("first", pages(12), { above: 900_000 });
    const sent = bodies.length;
    await expect(round("none", [], { compactor: null })).rejects.toMatchObject({ code: "CONTEXT_BUDGET_EXCEEDED" });
    const seen = await round("broken", [], { compactor: () => Promise.reject(new Error("no summary")) });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(seen.map((event) => event.type)).toEqual(expect.arrayContaining(["compaction-failed", "compacted"]));
    expect(bodies).toHaveLength(sent + 1);
    expect(bodies.at(-1)).toContain("Request first");
    expect(bodies.at(-1)).toContain("earlier-content-released");
    expect(bodies.at(-1)).not.toContain("page-0 ");
  });
});
