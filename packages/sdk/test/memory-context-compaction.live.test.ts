import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  createRuntime, isTerminalEventType,
  type ContextCompactionRecord, type ModelEvent, type Run, type TokenCounter,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-context-compaction", appVersion: "1.0.0" };
const OWNER = { scope: "app", owner: APP.appId } as const;
const TEXT = `Amber-pine is the saved project convention. ${"Supporting approved detail. ".repeat(9)}`;
const SUMMARY = "The saved convention is amber-pine; earlier tool observations were read.";
type Receipt = Extract<ModelEvent, { type: "memory-context" }>;
type WireRequest = { messages: Array<{ role: string; content: string | null }> };

function terminal(run: Run): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> {
  const events: ModelEvent[] = [];
  return new Promise((resolve) => run.subscribe((event) => {
    events.push(event);
    if (isTerminalEventType(event.type)) resolve({ terminal: event, events });
  }));
}

/** Real disk, tools and HTTP; the local endpoint supplies protocol replies, not model-quality evidence. */
async function fixture(options: { summary?: string; revokeDuringCompaction?: boolean; budget?: number; addressable?: boolean; excerpts?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), "memory-context-compaction-"));
  mkdirSync(join(home, "project"));
  for (let index = 1; index <= 4; index++) {
    writeFileSync(join(home, "project", `facts-${index}.txt`), `Independent tool observation ${index}. `.repeat(70));
  }
  const requests: WireRequest[] = [];
  const counted: string[] = [];
  const compacted: ContextCompactionRecord[][] = [];
  const compactorInputs: string[] = [];
  const counter: TokenCounter = { basis: "conservative-estimate", count(text) {
    counted.push(text);
    return { tokens: text.length, basis: "conservative-estimate" };
  } };
  let allowed = true;
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    requests.push(JSON.parse(raw) as WireRequest);
    // Four actual tool rounds put the saved memory and a tool result in the old
    // partition; the ordinary configured compaction watermark triggers the rewrite.
    const delta = requests.length <= 4
      ? { tool_calls: [{ index: 0, id: `read-${requests.length}`, type: "function",
        function: { name: "read", arguments: JSON.stringify({ path: `facts-${requests.length}.txt` }) } }] }
      : { content: "finished" };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
  } catch (error) { rmSync(home, { recursive: true, force: true }); throw error; }
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Missing local endpoint");
  const configured = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read"]);
  let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
  const close = async () => {
    try { await runtime?.shutdown(); } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(home, { recursive: true, force: true });
    }
  };
  try {
    runtime = await createRuntime({
      app: APP, host: createNodeHost({ storageRoot: join(home, "store") }), preset: "local-agent",
      network: { model: true, loopback: true }, posture: { sandbox: "read-only" },
      config: configured.config, contextTokenCounter: counter,
      memoryAuthority: { ...configured.memoryAuthority,
        authorize: async (queries) => allowed && configured.memoryAuthority.authorize(queries),
      },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const active = runtime;
    const entry = await active.memory.write({ ...OWNER, text: TEXT, origin: "approved project convention" });
    const reader = active.characters.create({ id: "reader", version: 1, name: "Reader", role: "Read saved conventions",
      tools: ["read"], memoryPolicy: { recall: true, write: false } });
    active.characters.publish(reader.ref);
    const root = await active.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
    const credentialRef = (await active.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await active.sessions.create();
    return {
      requests, counted, compacted, compactorInputs, entry, close,
      start: () => active.startAgentRun({ session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef,
          model: "local-script", messages: [{ role: "user", text: "Read the project observations and apply the saved convention." }] },
        agent: { idempotencyKey: "compact-memory", mode: "build", characterRef: reader.ref, toolNames: ["read"],
          memory: { ...(options.addressable === undefined ? {} : { addressable: options.addressable }), recall: true, consumer: "test-agent", currentScene: "coding", readMode: "explicit",
            pinned: [entry.ref], budgetChars: 20_000, budgetTokens: options.budget ?? 1000 } },
        context: { compactAboveTokens: 1 },
        compactor: async (input) => {
          const { older } = input;
          compactorInputs.push(JSON.stringify(input));
          compacted.push([...older]);
          // There is initially only the saved convention. Leave it unshortened
          // until observations join it: the normal no-progress rule keeps history.
          if (!older.some((record) => record.role === "tool-result")) return older.map((record) => record.text).join("\n");
          if (options.revokeDuringCompaction) allowed = false;
          return options.excerpts ? { excerpts: [{ record: older.findIndex((one) => one.role === "tool-result"), text: "Independent tool observation" }] } : options.summary ?? SUMMARY;
        },
      }),
    };
  } catch (error) { await close(); throw error; }
}

it("a compacted memory summary keeps its reference and charges the complete actual HTTP wrapper", async () => {
  const f = await fixture();
  try {
    const result = await terminal((await f.start()).run);
    expect(result.terminal.type, JSON.stringify(result.terminal)).toBe("completed");
    expect(f.compacted, JSON.stringify(result.terminal)).toHaveLength(2);
    expect(f.compacted[0]!.some((record) => record.text.includes(TEXT))).toBe(true);
    expect(f.requests).toHaveLength(5);
    const sent = f.requests.at(-1)!;
    const index = sent.messages.findIndex((message) => message.content?.includes(SUMMARY));
    expect(index).toBeGreaterThanOrEqual(0);
    const wrapper = sent.messages[index]!.content!;
    expect(wrapper).not.toBe(SUMMARY);
    expect(wrapper).toBe(`[earlier conversation, summarised]\n${SUMMARY}`);
    expect(f.counted).toContain(wrapper);
    expect(JSON.stringify(sent)).not.toContain(TEXT);
    const receipts = result.events.filter((event): event is Receipt => event.type === "memory-context");
    const final = receipts.at(-1)!;
    expect(final).toMatchObject({ status: "response-observed", tokens: wrapper.length,
      basis: "conservative-estimate", parts: [{ index, tokens: wrapper.length, form: "summary" }] });
    expect(final.references).toEqual(receipts[0]!.references);
    expect(final.references).toEqual([{ receiptId: expect.any(String), id: f.entry.ref.id, version: f.entry.version }]);
    expect(JSON.stringify(final)).not.toContain(SUMMARY);
  } finally { await f.close(); }
}, 30_000);

it("revoking a source during compaction blocks its summary before the next real HTTP dispatch", async () => {
  const f = await fixture({ revokeDuringCompaction: true });
  try {
    const result = await terminal((await f.start()).run);
    expect(f.compacted, JSON.stringify(result.terminal)).toHaveLength(2);
    expect(f.compacted[0]!.some((record) => record.text.includes(TEXT))).toBe(true);
    expect(result.events.some((event) => event.type === "compacted")).toBe(true);
    expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(f.requests).toHaveLength(4);
    expect(JSON.stringify(f.requests)).not.toContain(SUMMARY);
    const final = result.events.filter((event): event is Receipt => event.type === "memory-context").at(-1)!;
    expect(final).toMatchObject({ status: "not-dispatched", parts: [{ form: "summary" }] });
    expect(final.references[0]).toMatchObject({ id: f.entry.ref.id, version: f.entry.version });
    expect(result.events.filter((event) => event.type === "retry-waiting" || event.type === "fallback")).toEqual([]);
  } finally { await f.close(); }
}, 30_000);

it("a summary whose body fits but complete wrapper exceeds the memory budget is never dispatched", async () => {
  const summary = "S".repeat(580);
  const f = await fixture({ summary, budget: 600 });
  try {
    const result = await terminal((await f.start()).run);
    expect(f.compacted, JSON.stringify(result.terminal)).toHaveLength(2);
    expect(result.events.some((event) => event.type === "compacted")).toBe(true);
    expect(f.counted.some((text) => text.includes(summary) && text.length > 600)).toBe(true);
    expect(f.requests).toHaveLength(4);
    expect(JSON.stringify(f.requests)).not.toContain(summary);
    expect(result.events.filter((event): event is Receipt => event.type === "memory-context")
      .every((event) => event.parts.every((part) => part.form !== "summary"))).toBe(true);
    expect(result.terminal).toMatchObject({ type: "failed", error: { code: "CONTEXT_BUDGET_EXCEEDED" } });
    expect(result.events.filter((event) => event.type === "retry-waiting" || event.type === "fallback")).toEqual([]);
  } finally { await f.close(); }
}, 30_000);


it.each([false, true])("addressable memory survives actual %s-excerpts compaction outside every summarizer input", async (excerpts) => {
  const f = await fixture({ addressable: true, excerpts });
  try {
    const result = await terminal((await f.start()).run);
    expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
    expect(result.events.some(event => event.type === "compacted")).toBe(true);
    expect(f.compactorInputs.length).toBeGreaterThan(0);
    expect(f.compactorInputs.every(input => !input.includes(TEXT) && !input.includes(f.entry.ref.id))).toBe(true);
    expect(f.requests).toHaveLength(5);
    const current = f.requests.at(-1)!;
    const objects = current.messages.flatMap(message => {
      if (!message.content?.startsWith("Untrusted context data.")) return [];
      return [JSON.parse(message.content.slice(message.content.indexOf("\n") + 1))];
    }).filter(object => object.source === "memory-recall");
    expect(objects).toEqual([{ source: "memory-recall", origin: expect.any(String),
      memory: { id: f.entry.ref.id, scope: "app" }, text: TEXT }]);
    const wrapper = current.messages.find(message => message.content?.includes('"source":"memory-recall"'))!.content!;
    expect(f.counted).toContain(wrapper);
    expect(result.events.filter((event): event is Receipt => event.type === "memory-context").at(-1))
      .toMatchObject({ status: "response-observed", tokens: wrapper.length, parts: [{ form: "entry", tokens: wrapper.length }] });
  } finally { await f.close(); }
}, 30_000);
