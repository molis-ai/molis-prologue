import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { APP_MODE_SYSTEM_TOOLS, createRuntime, type ModelEvent, type Run, type ScenarioPack, type ToolRunner } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { bound } from "./support/bound.js";

function watch(run: Run) {
  const events: ModelEvent[] = [];
  run.subscribe(event => { events.push(event); });
  const until = (type: ModelEvent["type"] | "terminal") => new Promise<ModelEvent>((resolve, reject) => {
    const timer = setInterval(() => {
      const found = events.find(event => type === "terminal" ? ["completed", "failed", "cancelled"].includes(event.type) : event.type === type);
      if (found) { clearInterval(timer); clearTimeout(limit); resolve(found); }
    }, 5);
    const limit = setTimeout(() => { clearInterval(timer); reject(new Error(`no ${type}: ${events.map(e => e.type + (e.type === "failed" ? JSON.stringify((e as any).error) : e.type === "tool-result" ? JSON.stringify((e as any).text ?? (e as any).error ?? e) : "")).join(",")}`)); }, 4000);
  });
  return { events, until };
}
function say(response: ServerResponse, text = "done") {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "m", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}
function call(response: ServerResponse, name: string, args: object) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 3 }, choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\ndata: [DONE]\n\n`);
}

/** A pack like an App's business actions: one read and one write, each with its own executor. */
function businessPack(executors: { lookup: ToolRunner; save: ToolRunner }): { pack: ScenarioPack; executors: Record<string, ToolRunner> } {
  const tool = (name: string, effectKind: "safe-read" | "mutate-external") => ({ executor: name, registration: { name, version: "1", description: `${name} a business record`,
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false }, effectKind, gate: "broker" as const, timeoutMs: 5000, idempotency: "none" as const } });
  return { executors, pack: { id: "business-actions", version: "1.0.0", source: { kind: "app-embedded" }, needs: { hostCapabilities: [], executors: ["lookup", "save"] },
    permissions: { tools: ["lookup", "save"], network: [], paths: [] }, memory: { scope: "session", write: "deny" },
    roster: [{ role: "assistant", skills: [], writes: true }], planning: { plannedBy: "assistant", planFirst: false }, config: {},
    tools: [tool("lookup", "safe-read"), tool("save", "mutate-external")] } };
}

async function fixture(handler: (body: any, response: ServerResponse, turn: number) => void) {
  const home = mkdtempSync(join(tmpdir(), "prologue-app-mode-"));
  const workspaceCalls: string[] = [], requests: any[] = [];
  let turn = 0;
  const server = createServer(async (request, response) => {
    let raw = ""; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw); requests.push(body); handler(body, response, turn++);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing endpoint");
  const actual = createNodeHost({ storageRoot: join(home, "store") });
  const methods = new Set(["authorizeRoot", "listDirectory", "searchFiles", "readFile", "readBinary", "readBytes", "writeFile", "applyPatch", "prepareCommand", "runCommand"]);
  const host = new Proxy(actual, { get(target, key, receiver) { const value = Reflect.get(target, key, receiver); return typeof value !== "function" ? value : (...args: unknown[]) => { if (methods.has(String(key))) workspaceCalls.push(String(key)); return value.apply(target, args); }; } });
  const runtime = await createRuntime({ app: { appId: "prologue.app-mode", appVersion: "1.0.0" }, host, preset: "local-agent",
    network: { model: true, loopback: true }, posture: { sandbox: "workspace-write", approval: "untrusted" }, permissionMode: { mode: "ask-always" } });
  const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const start = (text = "task") => ({ protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "m", messages: [{ role: "user" as const, text }] });
  return { runtime, workspaceCalls, requests, start, async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); } };
}

it("workspace:app runs the Session pack's own tools and asks the person, with zero workspace calls", async () => {
  const looked: unknown[] = [];
  const f = await fixture((_body, response, turn) => turn === 0 ? call(response, "lookup", { id: "plan-7" }) : turn === 1 ? call(response, "ask-user", { why: "Which week?" }) : say(response, "added"));
  try {
    const { pack, executors } = businessPack({ lookup: async input => { looked.push(input.args); return "plan-7: three items"; }, save: async () => "saved" });
    const session = await f.runtime.sessions.create({ pack, executors });
    const started = await f.runtime.startAgentRun({ session, workspace: "app", start: f.start(), agent: { idempotencyKey: "a1", mode: "build", toolNames: ["lookup", "save", "ask-user"] } });
    const run = watch(started.run);
    const asked = await run.until("awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }>;
    await f.runtime.effects.pendings.answer(asked.pendingRef, { kind: "text", text: "week 42" }, await f.runtime.readClock());
    expect((await run.until("terminal")).type).toBe("completed");
    expect(looked).toEqual([{ id: "plan-7" }]);
    // The model saw exactly the named tools: the pack's and asking, never a file tool.
    const offered = f.requests[0].tools.map((one: any) => one.function.name).sort();
    expect(offered).toEqual(["ask-user", "lookup", "save"]);
    expect(JSON.stringify(f.requests[2])).toContain("week 42");
    expect(f.workspaceCalls).toEqual([]);
  } finally { await f.close(); }
});

it("workspace:app holds a writing pack tool for approval like any other effect", async () => {
  const saved: unknown[] = [];
  const f = await fixture((_body, response, turn) => turn === 0 ? call(response, "save", { id: "plan-7" }) : say(response));
  try {
    const { pack, executors } = businessPack({ lookup: async () => "", save: async input => { saved.push(input.args); return "saved"; } });
    const session = await f.runtime.sessions.create({ pack, executors });
    const started = await f.runtime.startAgentRun({ session, workspace: "app", start: f.start(), agent: { idempotencyKey: "a2", mode: "build", toolNames: ["save"] } });
    const run = watch(started.run);
    const asked = await run.until("awaiting-approval") as Extract<ModelEvent, { type: "awaiting-approval" }>;
    expect(saved).toEqual([]);
    await f.runtime.effects.pendings.answer(asked.pendingRef, { kind: "effect-approval", answer: "allow" }, await f.runtime.readClock());
    expect((await run.until("terminal")).type).toBe("completed");
    expect(saved).toEqual([{ id: "plan-7" }]);
    expect(f.workspaceCalls).toEqual([]);
  } finally { await f.close(); }
});

it("ATW-05: workspace:app refuses file tools, roots, runners, child workspaces, skills and workspace context before the network", async () => {
  const f = await fixture((_body, response) => say(response));
  try {
    const { pack, executors } = businessPack({ lookup: async () => "", save: async () => "" });
    const session = await f.runtime.sessions.create({ pack, executors });
    const base = { session, workspace: "app" as const, start: f.start(), agent: { idempotencyKey: "r", mode: "build" as const, toolNames: ["lookup"] } };
    for (const change of [
      { agent: { idempotencyKey: "missing" } },
      ...["read", "write", "run-command", "list", "session-send"].map(name => ({ agent: { idempotencyKey: name, toolNames: ["lookup", name] } })),
      { rootRef: { kind: "authorized-root", id: "fake", revision: 1 } }, { runTool: async () => "forbidden" },
      // Bounded sub-tasks are allowed (app-mode-subagents.test.ts), a child directory is not: there is no workspace to hand one.
      { subagents: { workspaces: [{ id: "w", rootRef: { kind: "authorized-root", id: "r", revision: 1 } }] } },
      { subagents: { requireWorkspace: true } }, { subagents: { parentReads: true } },
      { grants: { toolNames: ["lookup"], paths: ["."] } }, { context: { projectTrusted: true } },
      { agent: { idempotencyKey: "skills", toolNames: ["lookup"], skillNames: ["anything"] } },
      { agent: { idempotencyKey: "directory", toolNames: ["lookup"], workingDirectory: "." } },
    ]) {
      await expect(f.runtime.startAgentRun({ ...base, ...change } as never)).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    }
    // Another Session's pack tools are not this one's.
    const bare = await f.runtime.sessions.create();
    await expect(f.runtime.startAgentRun({ ...base, session: bare })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(f.requests).toEqual([]);
    expect(f.workspaceCalls).toEqual([]);
    expect(APP_MODE_SYSTEM_TOOLS).toEqual(["ask-user", "update-todo", "find-tools", "context-remaining", "acknowledge-inputs", "board-wait",
      "dispatch-subagent", "await-subagents", "steer-subagent",
      // A dispatched child holds a task-board step; reading and reporting on it needs no directory either.
      "board-read", "board-report"]);
  } finally { await f.close(); }
});

it("workspace:none keeps refusing every tool, including a pack's", async () => {
  const f = await fixture((_body, response) => say(response));
  try {
    const { pack, executors } = businessPack({ lookup: async () => "", save: async () => "" });
    const session = await f.runtime.sessions.create({ pack, executors });
    await expect(f.runtime.startAgentRun({ session, workspace: "none", start: f.start(), agent: { idempotencyKey: "n", toolNames: [] } })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
  } finally { await f.close(); }
});

it("a session-stop hook can hold a run that only announced what it would do; the loop continues with the hook's reason, at most twice", async () => {
  const f = await fixture((_body, response, turn) => turn === 0 ? say(response, "现在去保存。") : turn === 1 ? call(response, "lookup", { id: "plan-7" }) : say(response, turn === 2 ? "Now saving." : turn === 3 ? "Saving now." : "all done"));
  try {
    const { pack, executors } = businessPack({ lookup: async () => "plan-7", save: async () => "saved" });
    const session = await f.runtime.sessions.create({ pack, executors });
    const seen: Array<{ text: unknown; run: unknown }> = [];
    // Holds every stop: the loop's own limit must still end the run.
    f.runtime.hooks.register({ id: "announce-guard", event: "session-stop", forSession: session.ref.id, handler: async context => {
      seen.push({ text: (context.input as { text?: unknown }).text, run: context.origin?.run });
      return { kind: "deny" as const, why: "You only announced the next step; call the tool now or say you are done." };
    } });
    const started = await f.runtime.startAgentRun({ session, workspace: "app", start: f.start(), agent: { idempotencyKey: "s1", mode: "build", toolNames: ["lookup", "save"] } });
    const run = watch(started.run);
    expect((await run.until("terminal")).type).toBe("completed");
    const repairs = run.events.filter(event => event.type === "model-response-repair");
    expect(repairs).toEqual([{ type: "model-response-repair", reason: "stop-held" }, { type: "model-response-repair", reason: "stop-held" }]);
    expect(seen.map(one => one.text)).toEqual(["现在去保存。", "Now saving."]);
    expect(seen.every(one => typeof one.run === "string")).toBe(true);
    // The held answer stays in the model's view, followed by the hook's reason.
    const second = JSON.stringify(f.requests[1]);
    expect(second).toContain("现在去保存。");
    expect(second).toContain("You only announced the next step");
    // Two holds, then it finishes on the third plain answer without asking again.
    expect(f.requests).toHaveLength(4);
  } finally { await f.close(); }
});

it("without a session-stop hook a plain answer completes the run as before", async () => {
  const f = await fixture((_body, response) => say(response, "现在去保存。"));
  try {
    const { pack, executors } = businessPack({ lookup: async () => "plan-7", save: async () => "saved" });
    const session = await f.runtime.sessions.create({ pack, executors });
    const started = await f.runtime.startAgentRun({ session, workspace: "app", start: f.start(), agent: { idempotencyKey: "s2", mode: "build", toolNames: ["lookup"] } });
    const run = watch(started.run);
    expect((await run.until("terminal")).type).toBe("completed");
    expect(run.events.some(event => event.type === "model-response-repair")).toBe(false);
    expect(f.requests).toHaveLength(1);
  } finally { await f.close(); }
});

it("workspace:app dispatches a bounded child that uses the App's own tool, still with zero workspace calls", { timeout: 30_000 }, async () => {
  const looked: unknown[] = [];
  let parentCalls = 0;
  const f = await fixture((body, response) => {
    const child = JSON.stringify(body.messages ?? []).includes("CHILD-ONLY");
    if (child) {
      if (looked.length === 0) call(response, "lookup", { id: "x" }); else say(response, "child looked it up");
      return;
    }
    parentCalls += 1;
    if (parentCalls === 1) {
      call(response, "dispatch-subagent", { instruction: "CHILD-ONLY look up record x", tools: ["lookup"], idempotencyKey: "live-child" });
      return;
    }
    say(response, "done");
  });
  try {
    const { pack, executors } = businessPack({ lookup: async input => { looked.push(input.args); return "x: found"; }, save: async () => "saved" });
    const session = await f.runtime.sessions.create({ pack, executors });
    // Dispatch is a step-bound collaboration tool: the App's board step is what makes it offered.
    const { collaboration } = await bound(f.runtime, session);
    const started = await f.runtime.startAgentRun({ session, workspace: "app", collaboration, start: f.start("dispatch one"), agent: { idempotencyKey: "app-dispatch", mode: "build", toolNames: ["lookup", "dispatch-subagent"] } });
    // The fixture asks before every effect; approve dispatch and the child's read as they come.
    const events: ModelEvent[] = [];
    started.run.subscribe(event => { events.push(event); });
    for (const deadline = Date.now() + 25_000; ;) {
      const approval = events.find(event => event.type === "awaiting-approval");
      if (approval !== undefined) {
        events.splice(events.indexOf(approval), 1);
        await f.runtime.effects.pendings.answer(approval.pendingRef, { kind: "effect-approval", answer: "allow" }, await f.runtime.readClock());
        continue;
      }
      if (events.some(event => ["completed", "failed", "cancelled"].includes(event.type))) break;
      if (Date.now() > deadline) throw new Error(`no terminal: ${events.map(one => one.type).join(",")}`);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(events.some(event => event.type === "failed")).toBe(false);
    // The child really ran the App's own tool with its own input, and the App never touched a directory.
    expect(looked).toEqual([{ id: "x" }]);
    expect(f.workspaceCalls).toEqual([]);
    // The child saw the App's tool, not a file or command tool.
    const childRequest = f.requests.find(one => JSON.stringify(one.messages ?? []).includes("CHILD-ONLY"));
    expect(childRequest).toBeDefined();
    expect((childRequest?.tools ?? []).map((one: any) => one.function.name)).toContain("lookup");
    expect((childRequest?.tools ?? []).map((one: any) => one.function.name)).not.toContain("write-file");
  } finally { await f.close(); }
});
