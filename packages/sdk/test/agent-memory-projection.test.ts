import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Run } from "../src/index.js";
import { createMemoryHost, type MemoryHostScript } from "../src/testing/api/index.js";
import {
  contextItem, contextItemMessageText, measureMemoryMessages, wrapGeneratedSummary, wrapRetainedExcerpt,
  type ContextMemoryProjection, type MemoryMessageProjection, type TokenCounter,
} from "../src/context/core/index.js";
import {
  assertWindowFits, candidateFromCompactionResult, historyToRequest, openingToHistory, partitionCompactible,
  type AgentHistoryRecord, type AgentOpeningMessage,
} from "../src/agent/core/compaction-history.js";
import type { AgentLoopInput } from "../src/agent/core/loop-contract.js";
import { runAgentLoop } from "../src/agent/core/loop.js";

const counter: TokenCounter = { basis: "conservative-estimate", count: (text) => ({ tokens: text.length, basis: "conservative-estimate" }) };
function memory(id: string, text = `${id}: ${"synthetic retained fact. ".repeat(40)}`) {
  return contextItem({ source: "memory-recall", origin: `memory:${id}`, text,
    memory: { receiptId: "retrieval", ref: { kind: "memory", id, revision: 1 }, version: 2 } });
}
function opening(item: ReturnType<typeof memory>): AgentOpeningMessage {
  return { role: "user", text: contextItemMessageText(item), source: "context-data", preserve: false,
    memory: { form: "entry", sources: [item.memory!] } };
}
/** Independently unpack the exact untrusted envelope sent to the provider. */
function expectSnapshot(text: string | undefined, expected: string): string {
  const [opening, warning, data, closing, ...rest] = text?.split("\n") ?? [];
  expect(opening).toMatch(/^<snapshot-[0-9a-f]+>$/);
  const origin = opening!.slice(1, -1);
  expect(warning).toContain("Untrusted context data");
  expect(JSON.parse(data!)).toEqual({ source: "cross-session", origin, text: expected });
  expect(closing).toBe(`</${origin}>`);
  expect(rest).toEqual([]);
  return text!;
}
function compact(history: readonly AgentHistoryRecord[], raw: unknown, cut = history.length) {
  const partition = partitionCompactible({ history, cut });
  const result = candidateFromCompactionResult({ history, prefix: [], cut, older: partition.older,
    olderIndexes: partition.olderIndexes, tools: [], windowTokens: 100_000, counter, raw });
  if (result.kind !== "next") throw new Error("Expected a smaller compaction candidate");
  return result.history;
}
function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
const frames = ['data: {"choices":[{"index":0,"delta":{"content":"done"}}]}\n', 'data: [DONE]\n'];
type Prepared = { readonly body: string; readonly context: readonly MemoryMessageProjection[] | undefined; readonly model: string };

/** Exercise the production Agent loop and protocol serializer; this probe is not the Runtime memory authority. */
async function drive(options: {
  opening: readonly AgentOpeningMessage[];
  canonicalMemory: readonly ReturnType<typeof memory>[];
  guards?: Partial<AgentLoopInput["guards"]>;
  script?: MemoryHostScript;
  attempts?: number;
  fallback?: boolean;
  prompt?: AgentLoopInput["recipe"]["prompt"];
  whileRunning?: (run: Run) => Promise<void>;
}) {
  const prepared: Prepared[] = [];
  const events: ModelEvent[] = [];
  const host = createMemoryHost({ script: options.script ?? { frames } });
  const runtime = await createRuntime({
    app: { appId: "agent.memory.projection", appVersion: "0.1.0" }, host, preset: "local-agent", network: { model: true },
    slots: { "agent-loop": { version: "1", impl: async (input: AgentLoopInput) => runAgentLoop({
      ...input,
      recipe: { ...input.recipe, opening: options.opening, ...(options.prompt === undefined ? {} : { prompt: options.prompt }) },
      guards: { ...input.guards, tokenCounter: counter,
        // This loop fixture supplies its own opening, so its source port must use the same canonical items.
        // The enclosing Runtime has no admitted memories; its authority is exercised by the Runtime memory tests.
        refreshMemory: async (messages) => {
          measureMemoryMessages({ messages, canonical: options.canonicalMemory, counter, budgetTokens: Number.MAX_SAFE_INTEGER });
          return [];
        },
        ...options.guards },
      wire: { ...input.wire, retry: { maxAttempts: options.attempts ?? 1, baseDelayMs: 0, maxDelayMs: 0 }, host: {
        ...input.wire.host,
        async prepareModelNetwork(request, context) {
          const body = new TextDecoder().decode(request.body);
          prepared.push({ body, context: context?.messages, model: (JSON.parse(body) as { model: string }).model });
          return input.wire.host.prepareModelNetwork(request);
        },
      } },
    }) } },
  });
  try {
    const credential = await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic") } });
    const root = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({ session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: "https://example.com/chat", model: "primary", credentialRef: credential.ref,
        messages: [{ role: "user", text: "go" }], ...(options.fallback ? { fallback: [
          { protocol: "openai-compatible" as const, endpoint: "https://example.com/chat", model: "backup" },
        ] } : {}) },
      agent: { idempotencyKey: "projection", mode: "plan", toolNames: [] },
    });
    const terminal = new Promise<ModelEvent>((resolve) => run.subscribe((event) => {
      events.push(event);
      if (event.type === "completed" || event.type === "cancelled" || event.type === "failed") resolve(event);
    }));
    await options.whileRunning?.(run);
    return { terminal: await terminal, prepared, events };
  } finally { await runtime.shutdown(); }
}
function historyOpening(): readonly AgentOpeningMessage[] {
  return [opening(memory("a")), opening(memory("b")),
    ...Array.from({ length: 6 }, (_, i): AgentOpeningMessage => ({ role: "assistant", text: `recent ${i}` }))];
}

describe("Agent memory projection", () => {
  it("copies opening provenance before the caller can change a ref or version", () => {
    const mutable: ContextMemoryProjection = { form: "entry", sources: [{ receiptId: "r", ref: { kind: "memory", id: "a", revision: 1 }, version: 1 }] };
    const history = openingToHistory([{ role: "user", text: "memory", memory: mutable, preserve: false }]);
    Reflect.set(mutable.sources[0]!.ref, "id", "other");
    Reflect.set(mutable.sources[0]!, "version", 9);
    expect(history[0]?.memory?.sources[0]).toMatchObject({ ref: { id: "a" }, version: 1 });
    expect(Object.isFrozen(history[0]?.memory?.sources)).toBe(true);
  });

  it("summary inherits only replaced memory; protected and recent records keep their own association", () => {
    const a = memory("a"), b = memory("b"), kept = memory("kept"), recent = memory("recent");
    const history = openingToHistory([opening(a), { ...opening(kept), preserve: true }, opening(b), opening(recent)]);
    const next = compact(history, "A and B summary", 3);
    // What is kept stays in front of what stands in for the rest: those lines never move, so their cached prefix holds.
    expect(next[0]?.memory).toEqual(history[1]?.memory);
    expect(next[1]?.memory).toEqual({ form: "summary", sources: [a.memory, b.memory] });
    expect(next[2]?.memory).toEqual(history[3]?.memory);
    expectSnapshot(historyToRequest([], next).messages[1]?.text, wrapGeneratedSummary("A and B summary"));
    const again = compact([next[1]!, ...openingToHistory([opening(memory("c"))])], "next summary");
    expect(again[0]?.memory?.sources.map((source) => source.ref.id)).toEqual(["a", "b", "c"]);
  });

  it("excerpt retains one source; an excerpt from a mixed summary conservatively retains its whole source set", () => {
    const a = memory("a"), b = memory("b");
    const history = openingToHistory([opening(a), opening(b)]);
    const excerpt = compact(history, { excerpts: [{ record: 0, text: "synthetic retained fact." }] });
    expect(excerpt[0]?.memory).toEqual({ form: "excerpt", sources: [a.memory] });
    const mixed = compact(history, "A and B summary is deliberately long enough to shorten again. ".repeat(20));
    // A retained snapshot has its own input. It cannot masquerade as older[0].
    const selection = { excerpts: [{ record: 0, text: "A and B summary" }] };
    expect(() => compact(mixed, selection)).toThrow(expect.objectContaining({ code: "CONTEXT_COMPACTION_INVALID" }));
    // An earlier mixed summary reintroduced as ordinary context IS excerptable.
    const mounted = openingToHistory([{ role: "user", source: "context-data", text: mixed[0]!.text,
      memory: mixed[0]!.memory! }]);
    const selected = compact(mounted, selection);
    expect(selected[0]?.memory).toEqual({ form: "summary", sources: [a.memory, b.memory] });
  });

  it("counts the complete retained wrapper and refuses a window that fits only its body", () => {
    const a = memory("a");
    const next = compact(openingToHistory([opening(a)]), { excerpts: [{ record: 0, text: "synthetic retained fact." }] });
    const request = historyToRequest([], next);
    const expected = expectSnapshot(request.messages[0]?.text,
      wrapRetainedExcerpt({ text: "synthetic retained fact.", source: "context-data" }));
    expect(request.transcript[0]?.text).toBe(expected);
    expect(measureMemoryMessages({ messages: request.messages, canonical: [a], counter, budgetTokens: expected.length }).tokens).toBe(expected.length);
    expect(() => assertWindowFits({ prefix: [], history: next, counter, windowTokens: expected.length - 1 })).toThrowError(expect.objectContaining({ code: "CONTEXT_BUDGET_EXCEEDED" }));
  });

  it.each(["retry", "fallback"] as const)("%s associates the exact prepared messages with each actual body", async (route) => {
    let reads = 0;
    const result = await drive({ opening: [opening(memory("a"))], canonicalMemory: [memory("a")], attempts: route === "retry" ? 2 : 1, fallback: route === "fallback",
      prompt: () => { reads += 1; return { messages: [{ role: "system", text: `prompt snapshot ${reads}` }], fingerprint: String(reads) }; },
      script: { frames, fail: { code: "MODEL_NETWORK_FAILED", message: "synthetic failure" }, failTimes: 1,
        failSignal: { dispatched: false, retryable: true, retryAfterMs: 0 } },
    });
    expect(result.terminal.type).toBe("completed");
    expect(result.prepared).toHaveLength(2);
    for (const prepared of result.prepared) {
      const wire = JSON.parse(prepared.body) as { messages: { content: string }[] };
      expect(prepared.context?.map((message) => message.text)).toEqual(wire.messages.map((message) => message.content));
      expect(prepared.context?.filter((message) => message.memory).map((message) => message.memory?.sources[0]?.ref.id)).toEqual(["a"]);
    }
    if (route === "retry") {
      expect(result.prepared[0]?.context).toBe(result.prepared[1]?.context);
      expect(result.prepared[0]?.body).toBe(result.prepared[1]?.body);
    } else {
      expect(result.prepared.map((one) => one.model)).toEqual(["primary", "backup"]);
      expect(result.prepared[0]?.context).not.toBe(result.prepared[1]?.context);
    }
  });

  it("rechecks before the compactor reads memory and projects the actual generated summary", async () => {
    const order: string[] = [];
    const result = await drive({ opening: historyOpening(), canonicalMemory: [memory("a"), memory("b")], guards: { compactAboveTokens: 1,
      checkMemory: async (messages) => { order.push("check"); expect(messages.map((one) => one.memory?.sources[0]?.ref.id)).toEqual(["a", "b"]); },
      compactor: async () => { order.push("compact"); return "Only this short summary remains."; },
    } });
    expect(result.terminal.type).toBe("completed");
    expect(order).toEqual(["check", "compact"]);
    const summary = result.prepared[0]?.context?.find((one) => one.memory);
    const sent = expectSnapshot(summary?.text, wrapGeneratedSummary("Only this short summary remains."));
    expect(JSON.parse(result.prepared[0]!.body).messages).toContainEqual({ role: "user", content: sent });
    expect(summary).toEqual({ text: sent, memory: {
      form: "summary", sources: [memory("a").memory, memory("b").memory],
    } });
    expect(result.prepared[0]?.body).not.toContain("synthetic retained fact.");
  });

  it("uses the injected Run counter for its final window check before preparing a request", async () => {
    const result = await drive({ opening: [opening(memory("a"))], canonicalMemory: [memory("a")], guards: { windowTokens: 1000,
      tokenCounter: { basis: "conservative-estimate", count: () => ({ tokens: 5000, basis: "conservative-estimate" }) },
    } });
    expect(result.terminal).toMatchObject({ type: "failed", error: { code: "CONTEXT_BUDGET_EXCEEDED" } });
    expect(result.prepared).toHaveLength(0);
  });

  it("a denied pre-compactor check exposes no body to the compactor or model", async () => {
    let calls = 0;
    const result = await drive({ opening: historyOpening(), canonicalMemory: [memory("a"), memory("b")], guards: { compactAboveTokens: 1,
      checkMemory: async () => { throw Object.assign(new Error("revoked"), { code: "MEMORY_SCOPE_DENIED" }); },
      compactor: async () => { calls += 1; return "summary"; },
    } });
    expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(calls).toBe(0);
    expect(result.prepared).toHaveLength(0);
  });

  it("cancelling during the access check ignores its late result without invoking the compactor", async () => {
    const entered = deferred(), release = deferred(); let calls = 0;
    const result = await drive({ opening: historyOpening(), canonicalMemory: [memory("a"), memory("b")], guards: { compactAboveTokens: 1,
      checkMemory: async () => { entered.resolve(); await release.promise; },
      compactor: async () => { calls += 1; return "late summary"; },
    }, whileRunning: async (run) => { await entered.promise; await run.cancel(); release.resolve(); } });
    expect(result.terminal.type).toBe("cancelled");
    expect(calls).toBe(0);
    expect(result.prepared).toHaveLength(0);
    expect(result.events.some((event) => event.type === "compacted")).toBe(false);
  });
});
