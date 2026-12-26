import { describe, expect, it } from "vitest";
import { createRuntime, createSameModelCompactor, type ContextCompactor, type ModelEvent, type Run } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const app = { appId: "example.editor", appVersion: "1.0.0" };
type Protocol = "openai-compatible" | "anthropic-compatible";
const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n`;
function reply(protocol: Protocol, text: string, toolId?: string, path = "sample.md") {
  if (protocol === "openai-compatible") {
    const delta = toolId ? { tool_calls: [{ index: 0, id: toolId, type: "function",
      function: { name: "read", arguments: JSON.stringify({ path }) } }] } : { content: text };
    return { frames: [frame({ choices: [{ index: 0, delta }] }), "data: [DONE]\n"] };
  }
  const content = toolId
    ? frame({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: toolId, name: "read", input: { path } } })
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
  it.each([true, false])("拒绝输出被截断的同前缀快照，结清用量并保留历史（继续=%s）", async proceed => {
    const partial = "unfinished snapshot";
    const truncated = protocol === "openai-compatible"
      ? [frame({ choices: [{ index: 0, delta: { content: partial }, finish_reason: "length" }],
          usage: { prompt_tokens: 13, completion_tokens: 7 } }), "data: [DONE]\n"]
      : [frame({ type: "content_block_delta", delta: { type: "text_delta", text: partial } }),
          frame({ type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { input_tokens: 13, output_tokens: 7 } }),
          frame({ type: "message_stop" })];
    const probe: MemoryHostPrepareProbe = {};
    const evidence = "original evidence ".repeat(150);
    const host = createMemoryHost({ files: { "sample.md": evidence }, script: { turns: [
      reply(protocol, "", "r1"), reply(protocol, "", "r2"), { frames: truncated }, reply(protocol, "complete"),
    ] } }, probe);
    const runtime = await createRuntime({ app, host, preset: "local-agent", network: { model: true } });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } })).ref;
      const target = { protocol, endpoint: "https://api.example.com/v1", model: "example", credentialRef };
      const session = await runtime.sessions.create();
      const { run } = await runtime.startAgentRun({
        session, rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
        start: { ...target, promptCache: "best-effort", params: { maxOutputTokens: 7 },
          messages: [{ role: "user", text: "Collect evidence." }] },
        compactor: createSameModelCompactor({ target, sessions: () => runtime.sessions, maxOutputTokens: 99 }),
        context: { compactAboveTokens: 1, ...(proceed ? {} : { continueWhenCompactionFails: false }) },
        agent: { mode: "plan", idempotencyKey: "truncation", toolNames: ["read"] },
      });
      const events: ModelEvent[] = [];
      const terminal = await ended(run, events);
      const bodies = probe.bodies!;
      expect(bodies[2]).toContain("snapshot-task-");
      expect(JSON.parse(bodies[2]!)).toMatchObject({ max_tokens: 7 });
      expect(events.filter(e => e.type.startsWith("compaction-") || e.type === "compacted")).toMatchObject([
        { type: "compaction-started" },
        { type: "compaction-usage-recorded", receipt: { input: { tokens: 13 }, output: { tokens: 7 } } },
        { type: "compaction-failed", error: { code: "MODEL_OUTPUT_TRUNCATED" } },
      ]);
      const receipts = events.filter(e => e.type === "usage-recorded" || e.type === "compaction-usage-recorded");
      expect(runtime.usage.spentTokens).toBe(receipts.reduce((n, { receipt }) =>
        n + (receipt.input.tokens ?? 0) + (receipt.output.tokens ?? 0), 0));
      expect((await session.replay(run.ref)).filter(e => e.type === "compaction-usage-recorded"))
        .toEqual(events.filter(e => e.type === "compaction-usage-recorded"));
      if (proceed) {
        expect(terminal.type).toBe("completed");
        expect(bodies).toHaveLength(4);
        expect(bodies[3]!.split(evidence)).toHaveLength(3);
        expect(bodies[3]).not.toContain(partial);
      } else {
        expect(terminal).toMatchObject({ type: "failed", error: { code: "MODEL_OUTPUT_TRUNCATED" } });
        expect(bodies).toHaveLength(3);
      }
    } finally { await runtime.shutdown(); }
  });

  it("长结果早先已经换成引用发出去过：摘要拿到的还是模型看过的原文", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const evidence = "original evidence ".repeat(2200);
    const host = createMemoryHost({ files: { "sample.md": evidence, "note.md": "a short note" }, script: { turns: [
      reply(protocol, "", "r1"), reply(protocol, "", "r2", "note.md"), reply(protocol, "Snapshot."), reply(protocol, "complete"),
    ] } }, probe);
    const runtime = await createRuntime({ app, host, preset: "local-agent", network: { model: true }, config: { context: { compaction: { keepTailRatio: 0 } } } });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } })).ref;
      const target = { protocol, endpoint: "https://api.example.com/v1", model: "example", credentialRef };
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
        start: { ...target, promptCache: "best-effort", messages: [{ role: "user", text: "Collect evidence." }] },
        compactor: createSameModelCompactor({ target, sessions: () => runtime.sessions }), context: { compactAboveTokens: 200, windowTokens: 64_000 },
        agent: { mode: "plan", idempotencyKey: "as-shown", toolNames: ["read", "read-resource"] },
      });
      expect((await ended(run, [])).type).toBe("completed");
      const [, sent, summary] = probe.bodies!;
      expect(sent).toContain("observation compacted");
      expect(summary).toContain("original evidence original evidence");
      expect(summary).not.toContain("observation compacted");
    } finally { await runtime.shutdown(); }
  });

  it("同前缀那一次真调了工具：不算摘要，什么也不跑，改走冷摘要", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ files: { "sample.md": "original evidence ".repeat(150) }, script: { turns: [
      reply(protocol, "", "r1"), reply(protocol, "", "r2"), reply(protocol, "", "r3"), reply(protocol, "Cold snapshot."), reply(protocol, "complete"),
    ] } }, probe);
    const runtime = await createRuntime({ app, host, preset: "local-agent", network: { model: true } });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } })).ref;
      const target = { protocol, endpoint: "https://api.example.com/v1", model: "example", credentialRef };
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
        start: { ...target, promptCache: "best-effort", messages: [{ role: "user", text: "Collect evidence." }] },
        compactor: createSameModelCompactor({ target, sessions: () => runtime.sessions }), context: { compactAboveTokens: 1 },
        agent: { mode: "plan", idempotencyKey: "calls-instead", toolNames: ["read"] },
      });
      const events: ModelEvent[] = [];
      expect((await ended(run, events)).type).toBe("completed");
      const bodies = probe.bodies!;
      expect(bodies[2]).toContain("snapshot-task-");
      expect(bodies[3]).toContain("The records end here.");
      expect(bodies.at(-1)).toContain("Cold snapshot.");
      expect(events.filter(event => event.type === "tool-result")).toHaveLength(2);
      expect(events.filter(event => event.type === "compacted")).toHaveLength(1);
    } finally { await runtime.shutdown(); }
  });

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
      if (mode === "warm" || mode === "changed") {
        expect(cold).toBe(0);
        expect(summary.system).toEqual(parent.system);
        expect(summary.tools).toEqual(parent.tools);
        expect(summary.tools?.length).toBeGreaterThan(0);
        expect(summary.messages.slice(0, parent.messages.length)).toEqual(parent.messages);
        // Nothing but the request to summarize follows, and nothing that makes a provider render the prefix differently.
        expect(summary.messages).toHaveLength(parent.messages.length + 1);
        expect(summary).not.toHaveProperty("tool_choice");
        expect(JSON.stringify(summary.messages.at(-1))).toContain("snapshot-task-");
        expect(bodies[2]).toContain("STATIC-SCOPE");
        expect(bodies[2]).toContain("DYNAMIC-SCOPE");
        // The newest step stays word for word after compaction. It is not part of what is summarized.
        expect(bodies[2]).toContain("r1");
        expect(bodies[2]).not.toContain("r2");
        expect(bodies[3]).toContain("r2");
      } else {
        expect(cold).toBe(1);
        expect(bodies[2]).not.toContain("STATIC-SCOPE");
        expect(summary.tools).toBeUndefined();
      }
      if (mode === "changed") {
        // The long result has become a reference since. The summary is written from what the model was given, and the prefix is still the same.
        expect(bodies[1]!.length).toBeGreaterThan(30_000);
        expect(bodies[2]).not.toContain("observation compacted");
        return;
      }
      expect(bodies[3]).toContain("Two verified reads.");
      expect(bodies[3]).toContain("cross-session");
      expect(bodies[3]).not.toContain("snapshot-task-");
      expect((await session.replay(run.ref)).filter(event => event.type === "compaction-usage-recorded")).toHaveLength(1);
    } finally { release(); await runtime.shutdown(); }
  }, 20000);
});
