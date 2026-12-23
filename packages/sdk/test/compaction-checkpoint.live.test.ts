import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { assembleAgentContext, createSameModelCompactor, type ContextCompactor, type ModelEvent, type Run, type Runtime, type Session } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const app = { appId: "checkpoint.example", appVersion: "1.0.0" };
function observe(run: Run, seen: ModelEvent[]) {
  return new Promise<ModelEvent>(resolve => run.subscribe(event => {
    seen.push(event);
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
  }));
}

it.each(["mounted", "source-dispatch", "source-commit", "source-continue", "restart", "large", "tighter", "excerpt", "extension", "chunks", "chunk-budget", "dispatch-revoke", "preview", "copy", "deny", "cancel", "ephemeral", "empty", "identity", "revoke"] as const)("keeps the accepted snapshot across %s", async mode => {
  const large = mode === "large" || mode === "tighter";
  const dir = mkdtempSync(join(tmpdir(), "working-snapshot-"));
  const storageRoot = join(dir, "store");
  const project = join(dir, "project");
  const other = join(dir, "other");
  mkdirSync(project);
  mkdirSync(other);
  for (let i = 1; i <= 4; i++) writeFileSync(join(project, `item-${i}.txt`), `evidence-${i} `.repeat(large ? 11_000 : 230));
  const duringSummary = mode === "source-dispatch" || mode === "source-continue";
  const mounted = mode === "mounted" || mode === "source-commit" || duringSummary;
  let withdraw: (() => void) | undefined;
  const chunks = duringSummary || mode === "chunks" || mode === "chunk-budget" || mode === "dispatch-revoke";
  const withResource = mode === "revoke" || mode === "dispatch-revoke";
  const calls: string[][] = [];
  const maxInputChars = 2150;
  let made = 0;
  const bodies: string[] = [];
  let reads = withResource ? 2 : 4;
  if (withResource) writeFileSync(join(project, "large.txt"), "private observation ".repeat(2000));
  const seen: ModelEvent[] = [];
  let revoked: string | undefined;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    if (chunks) {
      const parsed = JSON.parse(body) as { messages: { role: string; content: string }[] };
      if (parsed.messages[0]?.content.startsWith("roll-the-summary")) {
        calls.push(parsed.messages.map(message => message.content));
        const delta = { content: `saved-continuity-text:${made}` };
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }], usage: { prompt_tokens: 12, completion_tokens: 8 } })}\n\ndata: [DONE]\n\n`);
        return;
      }
    }
    bodies.push(body);
    const n = bodies.length;
    const delta = reads-- > 0 ? {
      tool_calls: [{ index: 0, id: `id-${n}`, type: "function",
        function: { name: "read", arguments: JSON.stringify({ path: `item-${n}.txt` }) } }],
    } : { content: `Finished ${n}` };
    if (withResource && n === 1) delta.tool_calls!.push({ index: 1, id: "large", type: "function",
      function: { name: "read", arguments: JSON.stringify({ path: "large.txt" }) } });
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }], ...(chunks && { usage: { prompt_tokens: 2, completion_tokens: 1 } }) })}\n\ndata: [DONE]\n\n`);
  });
  let runtime: Runtime | undefined;
  let writes = 0;
  let release!: () => void;
  let waiting!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const blocked = new Promise<void>(resolve => { waiting = resolve; });
  let exposed = false;
  let dispatch = 0;
  let projected = false;
  let internalMetadata = false;
  function instrument(host: ReturnType<typeof createNodeHost>) {
    if (!duringSummary) return host;
    const execute = host.executeModelNetwork.bind(host);
    host.executeModelNetwork = request => execute({
      ...request,
      beforeDispatch: async () => {
        const check = await request.beforeDispatch?.();
        return () => {
          if (made && !revoked) withdraw!();
          check?.();
        };
      },
    });
    return host;
  }
  const open = (principal = "alice") => openForInspection({
    ...((mode === "preview" || mode === "copy") && writes > 0 && !projected && { slots: { "context-pack": {
      version: "1",
      impl: async (input: Parameters<typeof assembleAgentContext>[0]) => {
        const base = await assembleAgentContext(input);
        const conversation = base.pack.conversation.map(row => {
          if (Reflect.has(row, "snapshot") || Reflect.has(row, "cursor")) internalMetadata = true;
          if (row.text.includes("saved-continuity-text:3")) {
            projected = true;
            if (mode === "preview") return { ...row, text: "implementation preview", preserve: true };
          }
          return structuredClone(row);
        });
        return { ...base, pack: { ...base.pack, conversation } };
      },
    } } }),
    ...(mode === "extension" && writes > 0 && { slots: { "agent-loop": {
      version: "1",
      impl: async (input: import("../src/index.js").AgentLoopInput) => {
        const save = Reflect.get(input.run, "saveCheckpoint");
        if (typeof save === "function") {
          exposed = true;
          await save({ parts: ["unapproved"], volatile: false, covered: [] }, () => undefined);
        }
        input.run.emit({ type: "completed" });
      },
    } } }),
    ...(mode === "identity" && { permissions: { identity: { scope: "team", principal },
      port: { check: () => undefined, recordGrant: () => ({ grantId: "test" }), onRevoked: () => () => undefined } } }),
    ...(large && { config: { tool: { observation: { maxBytes: 140_000 } },
      ...(mode === "tighter" && writes > 0 && { context: { compaction: { maxSummaryBytes: 65_536 } } }) } }),
    host: instrument(createNodeHost({ storageRoot, beforeModelDispatch: async () => {
      if (mode !== "dispatch-revoke" || ++dispatch !== 3) return;
      const observed = seen.find(e => e.type === "tool-result" && e.resourceRef);
      if (observed?.type !== "tool-result" || !observed.resourceRef) throw Error("missing grant");
      await runtime!.resources.revoke(observed.resourceRef);
      revoked = observed.resourceRef.id;
    } })), app, preset: "local-agent", network: { model: true, loopback: true },
    storageGuard: { beforeWrite: async ({ operation, entries }) => {
      if (operation !== "commit" || !entries.some(e => e.kind === "compaction-checkpoint")) return;
      if (mode === "source-commit" && !revoked) withdraw!();
      if (mode === "revoke") {
        const observed = seen.find(e => e.type === "tool-result" && e.resourceRef);
        if (observed?.type !== "tool-result" || !observed.resourceRef) throw Error("missing grant");
        await runtime!.resources.revoke(observed.resourceRef);
        revoked = observed.resourceRef.id;
      }
      if (++writes === 2) {
        if (mode === "deny") throw Error("storage offline");
        if (mode === "cancel") { waiting(); await barrier; }
      }
    } },
  });
  try {
    await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    if (!address || typeof address === "string") throw Error("loopback required");
    const endpoint = `http://127.0.0.1:${address.port}/chat`;
    const summary = (n: number) => `saved-continuity-text:${n}` +
      (large ? "<".repeat(12_000) + "keep-the-constraint-at-the-end" : "");
    const compactor: ContextCompactor = async request => {
      if ((mode === "preview" || mode === "copy") && projected) return "after-the-pack";
      if (mode === "excerpt") {
        const text = `evidence-${++made}`;
        return { excerpts: [{ record: request.older.findIndex(row => row.text.includes(text)), text }] };
      }
      if (made && (made === 1 || mode !== "empty")) expect(request.retained?.map(part => part.text)).toContain(summary(made));
      if (mode === "empty" && made >= 1) { made++; return { excerpts: [] }; }
      return summary(++made);
    };
    async function start(appRuntime: Runtime, session: Session, path: string, key: string) {
      const root = await appRuntime.workspace.authorize({ path });
      const { ref } = await appRuntime.credentials.write({ label: key, secret: { plaintext: new TextEncoder().encode("fixture") } });
      if (mounted) {
        const doc = appRuntime.sources.register({ id: "paper", kind: "web-page", label: "paper" });
        withdraw = () => { appRuntime.sources.revoke(doc.ref); revoked = doc.ref.id; };
        appRuntime.sources.build({ ref: doc.ref, chunks: [{ id: "same", origin: "doc", text: "Request source-" + key + " context".repeat(250) }] });
      }
      return appRuntime.startAgentRun({
        session, rootRef: root.ref, history: "session",
        compactor: !chunks ? compactor : request => {
          made++;
          return createSameModelCompactor({
            target: { protocol: "openai-compatible", endpoint, model: "test", credentialRef: ref },
            prompt: "roll-the-summary", sessions: () => appRuntime.sessions, maxInputChars,
          })(request);
        },
        start: { protocol: "openai-compatible", endpoint, model: "test", credentialRef: ref, promptCache: "off",
          messages: [{ role: "user", text: `Request ${key}` }] },
        context: { compactAboveTokens: key === "initial" || (key === "resumed" && (mode === "preview" || mode === "copy")) ? 1 : large ? 270_000 : 95_000, windowTokens: large ? 300_000 : 100_000, continueWhenCompactionFails: mode === "source-continue" },
        agent: { idempotencyKey: key, mode: "plan", ...(mounted && { mount: { sources: ["paper"] } }), ...(mode === "chunk-budget" && { budget: { maxTokens: 26 } }), toolNames: withResource ? ["read", "read-resource"] : ["read"] },
      });
    }
    runtime = await open();
    const session = await runtime.sessions.create({ ephemeral: mode === "ephemeral" });
    const { run } = await start(runtime, session, project, "initial");
    const done = observe(run, seen);
    if (mode === "cancel") {
      await Promise.race([blocked, done]);
      const cancelling = run.cancel();
      release();
      await cancelling;
    }
    if (duringSummary || mode === "source-commit") {
      const end = await done;
      expect(revoked).toBe("paper");
      expect(calls).toHaveLength(0);
      expect(bodies).toHaveLength(1);
      expect(await hostRows(runtime).get({ kind: "compaction-checkpoint", id: session.ref.id })).toBeUndefined();
      expect(seen.some(event => event.type === "compacted" || event.type === "retry-waiting" || event.type === "fallback")).toBe(false);
      expect(seen.find(event => event.type === "compaction-failed")).toMatchObject({ error: { code: "SOURCE_REVISION_REVOKED" } });
      expect(end).toMatchObject({ type: "failed", error: { code: "SOURCE_REVISION_REVOKED" } });
      return;
    }
    if (mode === "dispatch-revoke") {
      const end = await done;
      expect(revoked).toBeTruthy();
      expect(calls).toHaveLength(0);
      expect(seen.some(event => event.type === "compaction-usage-recorded")).toBe(false);
      expect(end).toMatchObject({ type: "completed" });
      expect(bodies.at(-1)).toContain("no longer available");
      expect(writes).toBe(0);
      return;
    }
    if (mode === "chunk-budget") {
      expect(await done).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
      expect(calls).toHaveLength(1);
      expect(bodies).toHaveLength(2);
      expect(runtime.usage.spentTokens).toBe(26);
      expect(seen.filter(event => event.type === "compaction-usage-recorded")).toHaveLength(1);
      expect(writes).toBe(0);
      return;
    }
    const expected = mode === "cancel" ? "cancelled" : mode === "deny" ? "failed" : "completed";
    expect(await done).toMatchObject({ type: expected });
    if (mode === "revoke") {
      expect(made).toBe(1);
      expect(revoked).toBeTruthy();
      expect(writes).toBe(1);
      expect(seen.some(e => e.type === "compaction-skipped")).toBe(true);
      expect(seen.some(e => e.type === "compacted")).toBe(false);
      expect(bodies.at(-1)).toContain("no longer available");
      expect(bodies.at(-1)).not.toContain(revoked);
      expect(await hostRows(runtime).get({ kind: "compaction-checkpoint", id: session.ref.id })).toBeUndefined();
      return;
    }
    if (chunks) {
      expect(calls.length).toBeGreaterThan(3);
      for (const messages of calls) expect(messages.join("\n").length).toBeLessThanOrEqual(maxInputChars);
      expect(seen.filter(event => event.type === "compaction-usage-recorded")).toHaveLength(calls.length);
      expect(bodies).toHaveLength(5);
      expect(runtime.usage.spentTokens).toBe(20 * calls.length + 15);
      const records = calls.flatMap(pair => [...pair[1]!.matchAll(/<record-([0-9a-f]+) [^>]*source="tool-result"[^>]*>\n([\s\S]*?)\n<\/record-\1>/g)]
        .map(match => match[2])).join("");
      for (const i of [1, 2, 3]) expect(records.split(`evidence-${i}`)).toHaveLength(231);
    }
    const accepted = mode === "mounted" ? 4 : expected === "completed" ? 3 : 1;
    expect(seen.filter(e => e.type === "compacted")).toHaveLength(accepted);
    const key = { kind: "compaction-checkpoint", id: session.ref.id };
    const saved = await hostRows(runtime).get(key);
    if (mode === "ephemeral") {
      expect(saved).toBeUndefined();
      expect(writes).toBe(0);
      return;
    }
    expect(saved).toMatchObject({ version: accepted, hasSecureBody: true,
      metadata: { parentRunId: run.ref.id, anchorSeq: expect.any(Number) } });
    expect(JSON.stringify(saved!.metadata)).not.toContain("saved-continuity-text:");
    const ref = session.ref;
    await runtime.shutdown();
    runtime = await open(mode === "identity" ? "bob" : "alice");
    const reopened = (await runtime.sessions.open(ref))!;
    const replay = await reopened.replay(run.ref);
    expect(replay.some(e => e.type === "tool-result" && e.text.includes("evidence-1"))).toBe(true);
    reads = 0;
    const savedWrites = writes;
    const resumed = await start(runtime, reopened, project, "resumed");
    expect(await observe(resumed.run, [])).toMatchObject({ type: "completed" });
    if (mode === "preview" || mode === "copy") {
      expect(projected).toBe(true);
      expect(bodies.at(-1)).toContain("after-the-pack");
      if (mode === "preview") {
        expect(bodies.at(-1)).toContain("implementation preview");
        expect(await hostRows(runtime).get(key)).toEqual(saved);
      } else {
        expect((await hostRows(runtime).get(key))!.version).toBeGreaterThan(saved!.version);
      }
      if (mode === "preview") expect(writes).toBe(savedWrites);
      else expect(writes).toBeGreaterThan(savedWrites);
      await runtime.shutdown();
      runtime = await open("alice");
      const verify = await start(runtime, (await runtime.sessions.open(ref))!, project, "verify");
      expect(await observe(verify.run, [])).toMatchObject({ type: "completed" });
      expect(bodies.at(-1)).toContain(mode === "preview" ? "saved-continuity-text:3" : "after-the-pack");
      expect(bodies.at(-1)).not.toContain("implementation preview");
      if (mode === "preview") expect(bodies.at(-1)).not.toContain("after-the-pack");
      expect(internalMetadata).toBe(false);
      return;
    }
    if (mode === "extension") {
      expect(exposed).toBe(false);
      expect(await hostRows(runtime).get(key)).toEqual(saved);
      return;
    }
    const body = bodies.at(-1)!;
    if (mode === "excerpt") {
      for (const request of [bodies.at(-2), body]) {
        expect(request).toContain("[retained tool-result read:id-3]");
        expect(request).toContain("evidence-3");
        expect(request).not.toContain("[earlier conversation, summarised]");
      }
      expect(body).not.toContain("evidence-1");
      expect(body).toContain("evidence-4");
      return;
    }
    if (mode === "mounted") {
      expect(bodies[0]).toContain("source-initial");
      expect(bodies.at(-2)).toContain("saved-continuity-text:4");
      expect(body).toContain("source-resumed");
      // None of the text made from a mounted source outlives its Run. Where the history was compacted to does.
      expect(body).toContain("Request initial");
      expect(body).toContain("earlier-content-released");
      expect(body).not.toContain("evidence-1");
      expect(body).not.toContain("source-initial");
      expect(body).not.toContain("saved-continuity-text:");
      return;
    }
    if (mode === "identity" || mode === "tighter") {
      expect(body).not.toContain("saved-continuity-text:3");
      expect(body).toContain("evidence-1");
      return;
    }
    if (mode === "large") {
      expect(body).toContain("keep-the-constraint-at-the-end");
      expect(body).toContain("\\\\u003c".repeat(12_000));
      expect(body).not.toContain("<".repeat(12_000));
    }
    if (mode !== "empty") expect(body).toContain(`saved-continuity-text:${accepted}`);
    expect(body).not.toContain(accepted === 3 ? "saved-continuity-text:1" : "saved-continuity-text:2");
    if (mode !== "empty") expect(body).toContain("cross-session");
    expect(body).toContain("Request initial");
    expect(body).toContain("Request resumed");
    expect(body).not.toContain("evidence-1");
    expect(body).toContain(`evidence-${accepted + 1}`);
    const foreign = await start(runtime, reopened, other, "different-root");
    expect(await observe(foreign.run, [])).toMatchObject({ type: "completed" });
    expect(bodies.at(-1)).not.toContain(`saved-continuity-text:${accepted}`);
    expect(bodies.at(-1)).toContain("evidence-1");
    await runtime.sessions.purge(await reopened.previewPurge());
    expect(await hostRows(runtime).get(key)).toBeUndefined();
  } finally {
    release();
    await runtime?.shutdown();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(dir, { force: true, recursive: true });
  }
}, 45_000);
