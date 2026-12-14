import { CODING_TOOLS } from "../src/index.js";
import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { OFFICIAL_CODING_PACK, type CreateRuntimeInput, type ModelEvent, type Run, type ScenarioPack } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

function end(run: Run) {
  return new Promise<ModelEvent[]>((resolve, reject) => {
    const events: ModelEvent[] = [];
    const timer = setTimeout(() => reject(new Error(`Run did not finish: ${events.map(e => e.type).join(",")}`)), 8000);
    run.subscribe(event => { events.push(event); if (["completed", "failed", "cancelled"].includes(event.type)) { clearTimeout(timer); resolve(events); } });
  });
}
function say(response: ServerResponse, text = "answered") {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "provider-model", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}
function call(response: ServerResponse, name: string, args: object) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 3 }, choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\ndata: [DONE]\n\n`);
}
async function fixture(handler: (body: any, response: ServerResponse, turn: number) => void, over: Partial<CreateRuntimeInput> = {}) {
  const home = mkdtempSync(join(tmpdir(), "prologue-agent-scopes-"));
  const workspaceCalls: string[] = [];
  const requests: any[] = [];
  const turns = new Map<string, number>();
  const server = createServer(async (request, response) => {
    let raw = ""; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw); requests.push(body);
    const turn = turns.get(body.model) ?? 0; turns.set(body.model, turn + 1);
    handler(body, response, turn);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing endpoint");
  let dispatchGuards = 0;
  const actual = createNodeHost({ storageRoot: join(home, "store"), beforeModelDispatch: async () => { dispatchGuards += 1; } });
  const methods = new Set(["authorizeRoot", "listDir", "readFile", "readBinary", "writeFile", "applyPatch", "prepareCommand", "runCommand"]);
  const host = new Proxy(actual, { get(target, key, receiver) { const value = Reflect.get(target, key, receiver); return typeof value !== "function" ? value : (...args: unknown[]) => { if (methods.has(String(key))) workspaceCalls.push(String(key)); return value.apply(target, args); }; } });
  const runtime = await openForInspection({ app: { appId: "prologue.agent-scopes", appVersion: "1.0.0" }, host, preset: "local-agent",
    network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" }, approvalPolicy: { tier: "ask-all" }, ...over });
  const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const start = (model: string) => ({ protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model, messages: [{ role: "user" as const, text: `task ${model}` }] });
  const root = async (name: string, posture: "read-only" | "workspace-write" = "workspace-write") => { const path = join(home, name); mkdirSync(path); writeFileSync(join(path, "draft.txt"), "before"); return { path, grant: await runtime.workspace.authorize({ path, posture }) }; };
  return { runtime, home, workspaceCalls, requests, start, root, guardCalls: () => dispatchGuards, async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); } };
}

it("a run without rootRef preserves fixed Character, materials, history, model usage and durable Session with zero workspace calls", async () => {
  const f = await fixture((_body, response, turn) => say(response, turn === 0 ? "first answer" : "second answer"));
  try {
    const session = await f.runtime.sessions.create();
    const character = f.runtime.characters.create({ id: "lia", name: "Lia", role: "Fixed warm persona", tools: [] });
    const bytes = new TextEncoder().encode("FIXED MATERIAL");
    const stage = f.runtime.resources.stage({ mediaKind: "text", byteLength: bytes.length, label: "note" }); stage.write(bytes); const material = stage.publish().ref;
    for (const key of ["one", "two"]) {
      const started = await f.runtime.startAgentRun({ session, start: f.start("assistant"), history: "session",
        agent: { idempotencyKey: key, toolNames: [], characterRef: character.ref, mount: { textResources: [{ ref: material, as: "original" }] } } });
      const events = await end(started.run); expect(events.at(-1)?.type).toBe("completed");
      expect(events.some(event => event.type === "usage-recorded")).toBe(true);
      expect(started.pack.items.some(item => item.text.includes("Fixed warm persona"))).toBe(true);
    }
    expect(f.workspaceCalls).toEqual([]);
    expect(f.requests.every(request => !request.tools?.length)).toBe(true);
    expect(JSON.stringify(f.requests[1])).toContain("first answer");
    expect(JSON.stringify(f.requests[1])).toContain("FIXED MATERIAL");
    expect(f.runtime.usage.spentTokens).toBe(20);
    expect(f.guardCalls()).toBe(2);
    expect((await session.conversation()).turns).toHaveLength(2);
  } finally { await f.close(); }
});

it("without rootRef only what lives on a root is refused before the network: path grants, subagent workspaces, an unknown root", async () => {
  const f = await fixture((_body, response) => say(response));
  try {
    const session = await f.runtime.sessions.create();
    const base = { session, start: f.start("reject"), agent: { idempotencyKey: "reject", toolNames: [] } };
    for (const change of [{ grants: { toolNames: [], paths: ["."] } },
      { subagents: { workspaces: [{ id: "w", rootRef: { kind: "authorized-root", id: "r", revision: 1 } }] } },
      { subagents: { requireWorkspace: true } }, { subagents: { parentReads: true } }]) {
      await expect(f.runtime.startAgentRun({ ...base, ...change } as never)).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    }
    await expect(f.runtime.startAgentRun({ ...base, rootRef: { kind: "authorized-root", id: "fake", revision: 1 } } as never)).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
    expect(f.workspaceCalls).toEqual([]); expect(f.requests).toEqual([]);
  } finally { await f.close(); }
});

it("without rootRef the official coding pack still starts: its file tools are unavailable and its own tools stay", async () => {
  const f = await fixture((_body, response) => say(response));
  try {
    const packed = await f.runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, tools: Object.values(CODING_TOOLS).map(registration => ({ registration, run: async () => "unused" })) });
    const started = await f.runtime.startAgentRun({ session: packed, start: f.start("packed"), agent: { idempotencyKey: "packed", mode: "build" } });
    expect((await end(started.run)).at(-1)?.type).toBe("completed");
    const offered: string[] = (f.requests[0].tools ?? []).map((one: any) => one.function.name);
    expect(offered).not.toContain("read");
    expect(offered).not.toContain("run-command");
    expect(offered.some(name => name.includes("git-status"))).toBe(true);
    expect(f.workspaceCalls).toEqual([]);
  } finally { await f.close(); }
});

it("a run without rootRef keeps token budgets and cancellation on the same loop", async () => {
  let arrived!: () => void; const entered = new Promise<void>(resolve => { arrived = resolve; });
  const f = await fixture((body, response) => { if (body.model === "hang") { response.writeHead(200, { "content-type": "text/event-stream" }); response.write(": waiting\n\n"); arrived(); } else call(response, "read", { path: "forbidden.txt" }); });
  try {
    const budget = await f.runtime.startAgentRun({ session: await f.runtime.sessions.create(), start: f.start("budget"), agent: { idempotencyKey: "budget", toolNames: [], budget: { maxTokens: 1 } } });
    expect((await end(budget.run)).at(-1)).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
    const hanging = await f.runtime.startAgentRun({ session: await f.runtime.sessions.create(), start: f.start("hang"), agent: { idempotencyKey: "cancel", toolNames: [] } });
    const ended = end(hanging.run); await entered; await hanging.run.cancel(); expect((await ended).at(-1)?.type).toBe("cancelled");
    expect(f.workspaceCalls).toEqual([]);
  } finally { await f.close(); }
});

it.each(["long", "expanded", "exact", "zero"])("applies only selected skill body budgets %s", async mode => {
  const body = mode === "long" ? "details ".repeat(13000) + "complete-end" : mode === "zero" ? "x" : "$topic and $topic";
  const word = "violet-petals";
  const expanded = word + " and " + word;
  const maxBodyChars = mode === "zero" ? 0 : mode === "exact" ? expanded.length : expanded.length - 1;
  const f = await fixture((_request, response, turn) => turn === 0
    ? call(response, "invoke-skill", { skill: "long", mode: "inline", parameters: { topic: word } }) : say(response),
    { rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      ...(mode !== "long" && { config: { skill: { maxBodyChars } } }) });
  try {
    f.runtime.skills.register({ id: "long", label: "method", tools: [], body,
      parameters: { type: "object", properties: { topic: { type: "string" } }, required: ["topic"] } });
    const { run } = await f.runtime.startAgentRun({ session: await f.runtime.sessions.create(), start: f.start(mode),
      context: { windowTokens: 180000 }, agent: { idempotencyKey: mode, mode: "build", toolNames: ["invoke-skill"] } });
    const events = await end(run);
    const sent = JSON.stringify(f.requests[1]);
    if (mode === "long" || mode === "exact") {
      expect(events).toContainEqual(expect.objectContaining({ type: "skill-invoked", status: "succeeded" }));
      expect(sent).toContain(mode === "long" ? body : expanded);
    } else {
      expect(events).toContainEqual(expect.objectContaining({ type: "tool-result", errorCode: "SKILL_MANIFEST_INVALID" }));
      expect(sent).not.toContain(expanded);
    }
  } finally { await f.close(); }
});

it.each(["budget", "cancel", "approve"])("checks the caller budget before an inner recipe write (%s)", async mode => {
  const f = await fixture((_body, response, turn) => turn === 0 ? call(response, "invoke-skill", { skill: "revise" }) : say(response),
    { rules: [{ source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "ask", kinds: ["local_write"] }] });
  try {
    const root = await f.root("recipe");
    f.runtime.skills.register({ id: "revise", label: "read then revise", tools: ["read", "write"], recipe: { steps: [
      { id: "inspect", tool: "read", args: { path: "draft.txt" } },
      { id: "revise", tool: "write", args: { path: "draft.txt", text: "after" } },
    ] } });
    const { run } = await f.runtime.startAgentRun({
      session: await f.runtime.sessions.create(), rootRef: root.grant.ref, start: f.start(mode),
      agent: { idempotencyKey: mode, mode: "build", toolNames: ["invoke-skill", "read", "write"],
        budget: { maxToolCalls: mode === "budget" ? 2 : 3 } },
    });
    const done = end(run);
    run.subscribe(event => {
      if (event.type === "awaiting-approval") {
        if (mode === "approve") void f.runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "allow" });
        else void run.cancel();
      }
    });
    const events = await done;
    expect(events.filter(e => e.type === "awaiting-approval")).toHaveLength(mode === "budget" ? 0 : 1);
    expect(events.at(-1)?.type).toBe(mode === "cancel" ? "cancelled" : "completed");
    expect(readFileSync(join(root.path, "draft.txt"), "utf8")).toBe(mode === "approve" ? "after" : "before");
    if (mode === "budget") expect(events).toContainEqual(expect.objectContaining({
      type: "tool-result", errorCode: "AGENT_BUDGET_EXCEEDED", text: expect.stringContaining("inspect (read)"),
    }));
    expect(f.requests.length).toBe(mode === "cancel" ? 1 : 2);
  } finally { await f.close(); }
});

it("a Builder grants only its own concurrent Session/root; Coding still awaits approval", async () => {
  const f = await fixture((_body, response, turn) => turn === 0 ? call(response, "read", { path: "draft.txt" }) : turn === 1 ? call(response, "write", { path: "draft.txt", text: "after" }) : say(response));
  try {
    const builder = await f.runtime.sessions.create(), coding = await f.runtime.sessions.create();
    const a = await f.root("builder"), b = await f.root("coding");
    // A subdirectory is a fine grant (113-7 A-05); only what is not a relative path inside the root is refused.
    for (const path of ["../escape", "/absolute", "nested/../../escape", "a\\b", "C:/x"]) {
      await expect(f.runtime.startAgentRun({ session: builder, rootRef: a.grant.ref, grants: { toolNames: ["write"], paths: [path] }, start: f.start("invalid-path"), agent: { idempotencyKey: "invalid-path", mode: "build", toolNames: ["write"] } })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    }
    const grants = { toolNames: ["read", "write"], paths: ["."] };
    const launch = f.runtime.startAgentRun({ session: builder, rootRef: a.grant.ref, grants, start: f.start("builder"), agent: { idempotencyKey: "builder", mode: "build", toolNames: ["read", "write"] } });
    grants.toolNames.length = 0; grants.paths.length = 0;
    const startedA = await launch;
    const startedB = await f.runtime.startAgentRun({ session: coding, rootRef: b.grant.ref, start: f.start("coding"), agent: { idempotencyKey: "coding", mode: "build", toolNames: ["read", "write"] } });
    const bEnd = end(startedB.run);
    const eventsA = await end(startedA.run); expect(eventsA.at(-1)?.type).toBe("completed");
    expect(readFileSync(join(a.path, "draft.txt"), "utf8")).toBe("after");
    expect(readFileSync(join(b.path, "draft.txt"), "utf8")).toBe("before");
    expect(startedB.run.state).not.toBe("completed");
    const recovery = await f.runtime.effects.readRecovery();
    const scoped = recovery.effects.find(effect => effect.proposal.origin?.session === builder.ref.id)!;
    expect(scoped).toBeDefined();
    await expect(effectOwner(f.runtime).prepare(scoped.proposal, await f.runtime.readClock())).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await expect(effectOwner(f.runtime).dispatch(scoped.ref, { recheck: () => true, run: async () => { throw new Error("must not dispatch"); } })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(effectOwner(f.runtime).evaluate({ ...scoped.proposal, inputFingerprint: "origin-spoof" }).outcome).not.toBe("allow");
    await startedB.run.cancel(); await bEnd;
  } finally { await f.close(); }
});

it("a subdirectory path grant pre-approves writes under it only; a write elsewhere still waits for approval (113-7 A-05)", async () => {
  const f = await fixture((_body, response, turn) => turn === 0 ? call(response, "write", { path: "src/app/a.txt", text: "granted" })
    : turn === 1 ? call(response, "read", { path: "draft.txt" }) : turn === 2 ? call(response, "write", { path: "draft.txt", text: "after" }) : say(response));
  try {
    const session = await f.runtime.sessions.create(); const root = await f.root("builder"); mkdirSync(join(root.path, "src", "app"), { recursive: true });
    const started = await f.runtime.startAgentRun({ session, rootRef: root.grant.ref, grants: { toolNames: ["read"], paths: ["./src//app/"] }, start: f.start("subdir"), agent: { idempotencyKey: "subdir", mode: "build", toolNames: ["read", "write"] } });
    const asked = new Promise<void>(resolve => started.run.subscribe(event => { if (event.type === "awaiting-approval") resolve(); }));
    const ended = end(started.run);
    await asked;
    expect(readFileSync(join(root.path, "src", "app", "a.txt"), "utf8")).toBe("granted");
    expect(readFileSync(join(root.path, "draft.txt"), "utf8")).toBe("before");
    await started.run.cancel(); await ended;
    expect(readFileSync(join(root.path, "draft.txt"), "utf8")).toBe("before");
  } finally { await f.close(); }
});

for (const blocker of ["policy", "hook", "sandbox", "escape"] as const) it(`Builder grants cannot bypass ${blocker}`, async () => {
  const f = await fixture((_body, response, turn) => turn === 0 ? call(response, "read", { path: "draft.txt" }) : turn === 1 ? call(response, "write", { path: blocker === "escape" ? "../outside.txt" : "draft.txt", text: "after" }) : say(response),
    blocker === "policy" ? { rules: [{ source: "org", effect: "deny", match: { what: "path", under: ["draft.txt"] } }] } : {});
  try {
    const session = await f.runtime.sessions.create(); const root = await f.root("builder", blocker === "sandbox" ? "read-only" : "workspace-write");
    if (blocker === "hook") f.runtime.hooks.register({ id: "deny-write", event: "tool-before", forSession: session.ref.id, handler: async event => event.toolName === "write" ? { kind: "deny", why: "outside allowed builder files" } : { kind: "allow" } });
    const started = await f.runtime.startAgentRun({ session, rootRef: root.grant.ref, grants: { toolNames: ["read", "write"], paths: ["."] }, start: f.start(blocker), agent: { idempotencyKey: blocker, mode: "build", toolNames: ["read", "write"] } });
    await end(started.run);
    expect(readFileSync(join(root.path, "draft.txt"), "utf8")).toBe("before");
  } finally { await f.close(); }
});

it("two simultaneous granted Sessions retain separate pack executors and effect receipts", async () => {
  const f = await fixture((_body, response, turn) => turn === 0 ? call(response, "builder_checks", {}) : say(response));
  try {
    const pack: ScenarioPack = { id: "builder", permissions: { tools: ["builder.checks"], network: [], paths: [] },
      memory: { scope: "session", write: "deny" }, needs: { hostCapabilities: [] }, roster: [{ role: "builder", skills: [], writes: true }],
      planning: { plannedBy: "builder", planFirst: false }, config: {},
    };
    const registration = { name: "builder.checks", description: "Run builder checks", parameters: { type: "object", properties: {}, additionalProperties: false }, effectKind: "local_write", timeoutMs: 1000, idempotent: true } as const;
    const calls: string[] = [];
    const sessions = await Promise.all(["a", "b"].map(name => f.runtime.sessions.create({ pack, tools: [{ registration, run: async () => { calls.push(name); return `checked ${name}`; } }] })));
    const roots = await Promise.all([f.root("a"), f.root("b")]);
    const started = await Promise.all(sessions.map((session, index) => f.runtime.startAgentRun({ session, rootRef: roots[index]!.grant.ref, grants: { toolNames: ["builder.checks"], paths: ["."] }, start: f.start(`plugin${index}`), agent: { idempotencyKey: `plugin${index}`, mode: "build", toolNames: ["builder.checks"] } })));
    const results = await Promise.all(started.map(item => end(item.run)));
    expect(results.every(events => events.at(-1)?.type === "completed")).toBe(true);
    expect(calls.sort()).toEqual(["a", "b"]);
    const effects = (await f.runtime.effects.readRecovery()).effects.filter(effect => effect.proposal.subject.what === "tool");
    expect(effects).toHaveLength(2); expect(new Set(effects.map(effect => effect.proposal.origin?.session)).size).toBe(2);
    expect(effects.every(effect => effect.state === "completed")).toBe(true);
  } finally { await f.close(); }
});
