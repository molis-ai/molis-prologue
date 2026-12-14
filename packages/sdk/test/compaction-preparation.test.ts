import { describe, expect, it } from "vitest";
import { createRuntime, type BeforeCompaction, type ModelEvent, type Run } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const app = { appId: "reader.toolbox", appVersion: "1.0.0" };
const owner = { scope: "app" as const, owner: app.appId };
const source = { eventId: "tag-style", version: "1" };
const select = {
  operationId: "learn-style",
  sources: [{ ref: { eventId: "one-time-access", version: "1" }, reuse: "once" }, { ref: source, reuse: "cross-task" }],
  slots: [{ id: "format", ...owner, origin: source.eventId,
    meta: { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" } } }],
} as const;

function read(id: string) {
  const call = { index: 0, id, type: "function", function: { name: "read", arguments: JSON.stringify({ path: "a.ts" }) } };
  return { frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [call] } }] })}\n`, "data: [DONE]\n"] };
}
function terminal(run: Run, events: ModelEvent[]) {
  return new Promise<ModelEvent>(resolve => run.subscribe(e => {
    events.push(e);
    if (e.type === "completed" || e.type === "failed" || e.type === "cancelled") resolve(e);
  }));
}

describe("pre-compaction candidate formation", () => {
  it.each(["ok", "ephemeral", "readonly", "timeout", "revoked", "cancelled", "throw"] as const)(
    "%s is bounded, source-authorized and cannot grant or accept a memory", async mode => {
      const host = createMemoryHost({ files: { "a.ts": "code".repeat(1000) },
        script: { turns: [read("a"), read("b"),
          { frames: ['data: {"choices":[{"index":0,"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] }] } });
      const fixture = memoryFixture(app.appId, [owner], ["write", "approve", "read"]);
      const trace: string[] = [];
      let authorized = true;
      let resolveEntered!: () => void;
      const entered = new Promise<void>(r => { resolveEntered = r; });
      let release!: () => void;
      const held = new Promise<void>(r => { release = r; });
      const resolved: string[][] = [];
      const submitted: string[][] = [];
      let signal: AbortSignal | undefined;
      const runtime = await createRuntime({
        app, host, preset: "local-agent", network: { model: true },
        config: { memory: { ...fixture.config.memory, preset: "assisted",
          matrix: { default: { ...fixture.config.memory.matrix.default!, formation: ["app-scheduled"] } } },
          context: { compaction: { beforeCompactionTimeoutMs: mode === "timeout" ? 30 : 8000 } } },
        memoryAuthority: { ...fixture.memoryAuthority, async authorize(request) {
          if (request.context.purpose === "management") return fixture.memoryAuthority.authorize(request);
          return { allowed: authorized && request.context.consumer === "reader" && request.action === "write" && request.operation === "propose" };
        } },
        memorySources: {
          async resolve({ refs }) {
            resolved.push(refs.map(item => item.eventId));
            return [{ ...source, speaker: { kind: "person" as const, id: "author" }, derivation: "original" as const,
              occurredAtMs: 1, text: "Use short release tags." }];
          },
          async check() { return authorized; },
        },
        slots: { "memory-extractor": { implementation: "example", version: "1", impl: {
          async extract({ sources }) {
            trace.push("extract"); submitted.push(sources.map(item => item.text));
            if (mode === "revoked") authorized = false;
            return { drafts: [{ slotId: "format", text: "Use short release tags.",
              evidence: [{ source, quote: "Use short release tags." }] }] };
          },
        } } },
      });
      try {
        const session = await runtime.sessions.create({ ephemeral: mode === "ephemeral" });
        const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } })).ref;
        const root = await runtime.workspace.authorize({ path: "/project" });
        const role = runtime.characters.create({ id: "editor", name: "Editor", role: "Read", tools: ["read"],
          memoryPolicy: { recall: false, write: mode !== "readonly" } });
        const beforeCompaction: BeforeCompaction = async input => {
          trace.push("select"); signal = input.signal; resolveEntered();
          if (mode === "throw") throw new Error("selection failed");
          if (mode === "timeout" || mode === "cancelled") await held;
          return select;
        };
        const events: ModelEvent[] = [];
        const { run } = await runtime.startAgentRun({
          session, rootRef: root.ref, beforeCompaction,
          start: { protocol: "openai-compatible", credentialRef, model: "m", endpoint: "https://api.example.com/v1/chat/completions",
            messages: [{ role: "user", text: "Read the current file. This run only." }] },
          agent: { idempotencyKey: "prepare", characterRef: role.ref, mode: "plan", memory: {
            consumer: "reader", currentScene: "coding", write: mode !== "readonly", recall: false } },
          context: { compactAboveTokens: 1 },
          compactor: async () => { trace.push("summary"); return "Read completed."; },
        });
        const ended = terminal(run, events);
        if (mode === "cancelled") { await entered; await run.cancel(); }
        expect((await ended).type).toBe(mode === "cancelled" ? "cancelled" : "completed");
        release();
        await new Promise<void>(r => setImmediate(r));
        const attempted = mode === "ok" || mode === "revoked";
        expect(submitted).toEqual(attempted ? [["Use short release tags."]] : []);
        if (attempted) expect(resolved).toEqual(mode === "ok"
          ? [[source.eventId], [source.eventId]] // Extractor and candidate owner both verify their original.
          : [[source.eventId]]);
        else expect(resolved).toEqual([]);
        const event = events.find(e => e.type === "compaction-started");
        if (mode === "ephemeral" || mode === "readonly") {
          expect(trace).toEqual(["summary"]); expect(event?.preparation).toBeUndefined();
        } else if (mode === "cancelled") {
          expect(trace).toEqual(["select"]); expect(signal?.aborted).toBe(true);
        } else {
          expect(trace).toEqual(attempted ? ["select", "extract", "summary"] : ["select", "summary"]);
          expect(event?.preparation).toBe(mode === "ok" ? "completed" : mode === "timeout" ? "timeout" : "failed");
          if (mode === "timeout") expect(signal?.aborted).toBe(true);
        }
        const candidates = await runtime.memoryCandidates.list(owner);
        expect(candidates).toHaveLength(mode === "ok" ? 1 : 0);
        if (mode === "ok") expect(candidates[0]?.text).toBe("Use short release tags.");
      } finally { release(); await runtime.shutdown(); }
    }, 20_000);
});
