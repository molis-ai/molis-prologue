import { describe, expect, it } from "vitest";
import { createRuntime, createSameModelCompactor, type ContextCompactor, type ModelEvent, type Run } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const app = { appId: "example.editor", appVersion: "1.0.0" };
type Protocol = "openai-compatible" | "anthropic-compatible";
const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n`;
function reply(protocol: Protocol, text: string, toolId?: string) {
  if (protocol === "openai-compatible") {
    const delta = toolId ? { tool_calls: [{ index: 0, id: toolId, type: "function",
      function: { name: "read", arguments: JSON.stringify({ path: "sample.md" }) } }] } : { content: text };
    return { frames: [frame({ choices: [{ index: 0, delta }] }), "data: [DONE]\n"] };
  }
  const content = toolId
    ? frame({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: toolId, name: "read", input: { path: "sample.md" } } })
    : frame({ type: "content_block_delta", delta: { type: "text_delta", text } });
  return { frames: [content, frame({ type: "message_delta", delta: { stop_reason: toolId ? "tool_use" : "end_turn" } }),
    frame({ type: "message_stop" })] };
}

function ended(run: Run, events: ModelEvent[]) {
  return new Promise<ModelEvent>(resolve => run.subscribe(event => {
    events.push(event);
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
  }));
}

describe.each(["anthropic-compatible", "openai-compatible"] as const)("same-prefix summary %s", protocol => {
  it.each(["warm", "off", "foreign", "cancel", "late", "detached", "changed", "revoked", "cold-revoked"] as const)("keeps the active model scope and usage (%s)", async mode => {
    const probe: MemoryHostPrepareProbe = {};
    const revoked = mode === "revoked" || mode === "cold-revoked";
    const large = revoked || mode === "changed";
    const host = createMemoryHost({ files: { "sample.md": large ? "a".repeat(40_000) : "evidence ".repeat(310) }, script: {
      turns: [reply(protocol, "", "r1"), reply(protocol, "", "r2"), reply(protocol, "Two verified reads."), reply(protocol, "complete")],
    } }, probe);
    let release!: () => void;
    let ready!: () => void;
    const held = new Promise<void>(r => { release = r; });
    const prepared = new Promise<void>(r => { ready = r; });
    const original = host.executeModelNetwork.bind(host);
    const cancel = host.cancelModelNetwork.bind(host);
    let cancelled = 0;
    if (mode === "cancel" || mode === "detached") {
      host.executeModelNetwork = async request => {
        if (probe.prepareCount === 3) { ready(); await held; }
        if (mode === "detached" && probe.prepareCount === 4 && !cancelled) release();
        return original(request);
      };
      host.cancelModelNetwork = async handle => { cancelled++; await cancel(handle); release(); };
    }
    const observed: string[] = [];
    const runtime = await createRuntime({ app, host, onModelRequest: req => { observed.push(new TextDecoder().decode(req.body)); },
      preset: "local-agent", network: { model: true }, ...(large && { config: { context: { compaction: { keepTailRatio: 0 } } } }) });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } })).ref;
      const root = await runtime.workspace.authorize({ path: "/project" });
      const session = await runtime.sessions.create();
      const endpoint = protocol === "anthropic-compatible" ? "https://api.anthropic.com/v1/messages" : "https://api.example.com/v1/chat/completions";
      const target = { protocol, endpoint, model: "example", credentialRef };
      let cold = 0;
      const events: ModelEvent[] = [];
      let saved: Parameters<ContextCompactor>[0]["summarizeWithPrefix"];
      let denied: string | undefined;
      let child: Promise<string | undefined> | undefined;
      const summarize = createSameModelCompactor({
        target: mode === "foreign" ? { ...target, model: "summary-only" } : target,
        sessions: () => { cold++; return runtime.sessions; },
      });
      const compactor: ContextCompactor = async request => {
        if (mode === "late") {
          saved = request.summarizeWithPrefix;
          return "Inline snapshot.";
        }
        if (mode === "detached") {
          child = request.summarizeWithPrefix!({ target, instruction: "summarize" });
          void child.catch(() => undefined);
          await prepared;
          return "Inline snapshot.";
        }
        if (revoked) {
          const event = events.findLast(one => one.type === "tool-result" && one.resourceRef);
          if (event?.type !== "tool-result" || !event.resourceRef) throw Error("missing observation");
          denied = event.resourceRef.id;
          await runtime.resources.revoke(event.resourceRef);
          await expect(runtime.resources.readChunk(event.resourceRef, 0, 1))
            .rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
        }
        return summarize(request);
      };
      let late: string | undefined = "unused";
      if (mode === "late") host.executeModelNetwork = async request => {
        if (probe.prepareCount === 3) late = await saved!({ target, instruction: "too late" });
        return original(request);
      };
      const { run } = await runtime.startAgentRun({
        session, rootRef: root.ref, compactor,
        start: { ...target, promptCache: mode === "off" || mode === "cold-revoked" ? "off" : "best-effort",
          messages: [{ role: "system", text: "STATIC-SCOPE" }, { role: "user", text: "Collect evidence." }] },
        context: { compactAboveTokens: large ? 15_000 : 1, ...(large && { windowTokens: 64_000 }), continueWhenCompactionFails: false,
          dynamicInstructions: [{ origin: "app:turn", text: "DYNAMIC-SCOPE" }] },
        agent: { mode: "plan", idempotencyKey: "collect", toolNames: large ? ["read", "read-resource"] : ["read"] },
      });
      const done = ended(run, events);
      if (mode === "cancel") {
        await Promise.race([prepared, done]);
        await run.cancel();
        expect((await done).type).toBe("cancelled");
        expect(observed).toEqual(probe.bodies?.slice(0, 2));
        expect(cancelled).toBeGreaterThan(0);
        expect(events.some(e => e.type === "compacted")).toBe(false);
        expect(probe.prepareCount).toBe(3);
        return;
      }
      expect(await done).toMatchObject({ type: "completed" });
      expect(observed).toEqual([probe.bodies?.[0], probe.bodies?.[1], probe.bodies?.at(-1)]);
      expect(observed.join("")).not.toContain("snapshot-task-");
      expect(events.filter(event => event.type === "tool-result")).toHaveLength(2);
      const accounted = events.filter(event => event.type === "usage-recorded" || event.type === "compaction-usage-recorded");
      expect(runtime.usage.spentTokens).toBe(accounted.reduce((n, { receipt }) =>
        n + (receipt.input.tokens ?? 0) + (receipt.output.tokens ?? 0), 0));
      if (mode === "late" || mode === "detached") {
        if (mode === "late") {
          expect(saved).toBeTypeOf("function");
          expect(late).toBeUndefined();
          expect(probe.prepareCount).toBe(3);
        } else {
          await expect(child).rejects.toMatchObject({ code: "CANCELLED" });
          expect(cancelled).toBeGreaterThan(0);
          expect(probe.prepareCount).toBe(4);
        }
        expect(probe.bodies?.at(-1)).toContain("Inline snapshot.");
        return;
      }
      if (revoked) {
        expect(denied).toBeTruthy();
        expect(probe.prepareCount).toBe(3);
        expect(probe.bodies?.at(-1)).not.toContain(denied);
        expect(probe.bodies?.at(-1)).toContain("no longer available");
        expect(events.some(e => e.type === "compacted")).toBe(false);
        return;
      }
      expect(events.filter(event => event.type === "compaction-usage-recorded")).toHaveLength(1);
      expect(accounted).toHaveLength(4);
      const bodies = probe.bodies ?? [];
      expect(bodies).toHaveLength(4);
      type Body = { system?: unknown; tools?: unknown[]; messages: unknown[] };
      const parent = JSON.parse(bodies[1]!) as Body;
      const summary = JSON.parse(bodies[2]!) as Body;
      if (mode === "warm") {
        expect(cold).toBe(0);
        expect(summary.system).toEqual(parent.system);
        expect(summary.tools).toEqual(parent.tools);
        expect(summary.tools?.length).toBeGreaterThan(0);
        expect(summary.messages.slice(0, parent.messages.length)).toEqual(parent.messages);
        expect(JSON.stringify(summary.messages.at(-1))).toContain("snapshot-task-");
        expect(bodies[2]).toContain("STATIC-SCOPE");
        expect(bodies[2]).toContain("DYNAMIC-SCOPE");
        expect(bodies[2]).toContain("r2");
      } else {
        expect(cold).toBe(1);
        expect(bodies[2]).not.toContain("STATIC-SCOPE");
        expect(summary.tools).toBeUndefined();
      }
      if (mode === "changed") {
        expect(bodies[1]!.length).toBeGreaterThan(30_000);
        expect(bodies[2]!).not.toContain("snapshot-task-");
        return;
      }
      expect(bodies[3]).toContain("Two verified reads.");
      expect(bodies[3]).toContain("cross-session");
      expect(bodies[3]).not.toContain("snapshot-task-");
      expect((await session.replay(run.ref)).filter(event => event.type === "compaction-usage-recorded")).toHaveLength(1);
    } finally { release(); await runtime.shutdown(); }
  }, 20000);
});
