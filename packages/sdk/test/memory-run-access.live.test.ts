import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { assembleAgentContext, createRuntime, isTerminalEventType, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-run", appVersion: "1.0.0" };
const TEXT = "The explicitly saved project convention is amber-pine.";
const end = (run: Run) => new Promise<ModelEvent>((resolve) => {
  run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); });
});

/** Real Node disk and HTTP dispatch; the local server scripts protocol, not model quality. */
async function fixture(stage: "allowed" | "pack" | "later" | "restricted" | "version" | "grant" | "failed-recall") {
  const home = mkdtempSync(join(tmpdir(), "memory-run-access-"));
  mkdirSync(join(home, "project"));
  writeFileSync(join(home, "project", "a.txt"), "tool observation");
  const requests: string[] = [];
  let allowed = true;
  // The user narrows a read preference mid-Run: every later task read answer says "do not read any entry".
  let restricted = false;
  let revokedId: string | undefined;
  let firstId: string | undefined;
  let secondId: string | undefined;
  let dispatchPhase = false;
  let armed = true;
  let reached!: () => void;
  let release!: () => void;
  const packed = new Promise<void>((resolve) => { reached = resolve; });
  const barrier = new Promise<void>((resolve) => { release = resolve; });
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    requests.push(raw);
    const delta = (stage === "later" || stage === "restricted") && requests.length === 1
      ? { tool_calls: [{ index: 0, id: "read-1", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "a.txt" }) } }] }
      : { content: "finished" };
    if (stage === "later") allowed = false;
    if (stage === "restricted") restricted = true;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("missing local endpoint");
  const configured = memoryFixture(APP.appId, [{ scope: "app", owner: APP.appId }], ["write", "read"]);
  const host = createNodeHost({ storageRoot: join(home, "store") });
  const prepare = host.prepareModelNetwork.bind(host);
  host.prepareModelNetwork = async (request) => {
    const prepared = await prepare(request);
    dispatchPhase = true;
    return prepared;
  };
  const runtime = await createRuntime({
    app: APP, host, preset: "local-agent",
    network: { model: true, loopback: true }, posture: { sandbox: "read-only" },
    config: configured.config,
    memoryAuthority: {
      defaultContext: configured.memoryAuthority.defaultContext!,
      authorize: async (request) => {
        // A Run's scope-wide recall names no refs; the carried-context checks name every entry they carry.
        if (stage === "failed-recall" && request.action === "read" && request.context.purpose === "task" && request.refs === undefined) {
          throw new Error("Recall authority temporarily unavailable");
        }
        if (dispatchPhase && armed && (stage === "version" || stage === "grant")
          && request.action === "read" && (request.refs ?? []).some((ref) => ref.id === secondId)) {
          armed = false;
          reached();
          await barrier;
        }
        return { allowed: allowed && !(request.refs ?? []).some((ref) => ref.id === revokedId)
          && (await configured.memoryAuthority.authorize(request)).allowed,
        ...(restricted && request.context.purpose === "task" ? { restrictions: [{ read: "none" as const }] } : {}) };
      },
    },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    ...(stage !== "pack" ? {} : { slots: { "context-pack": {
      implementation: "paused-pack", version: "1", impl: async (input) => {
        const result = await assembleAgentContext(input);
        reached();
        await barrier;
        return result;
      },
    } } }),
  });
  const first = await runtime.memory.write({ scope: "app", owner: APP.appId, text: TEXT, origin: "person" });
  firstId = first.ref.id;
  const second = stage === "version" || stage === "grant"
    ? await runtime.memory.write({ scope: "app", owner: APP.appId, text: "Second saved convention", origin: "person" }) : undefined;
  secondId = second?.ref.id;
  const reader = runtime.characters.create({ id: "reader", name: "Reader", role: "read conventions",
    tools: ["read"], memoryPolicy: { recall: true, write: false } });
  const root = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
  const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const session = await runtime.sessions.create();
  return {
    requests, packed,
    revoke() { allowed = false; }, release,
    revokeFirst() { revokedId = firstId; },
    correctFirst: () => runtime.memory.update(first.ref, { text: "Corrected project convention" },
      { expectedVersion: first.version, operationId: "correct-during-second-authorization" }),
    readFirst: () => runtime.memory.get(first.ref),
    start: () => runtime.startAgentRun({ session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef,
        model: "local-script", messages: [{ role: "user", text: "recall amber-pine" }] },
      agent: { idempotencyKey: `memory-${stage}`, mode: "build", toolNames: ["read"], characterRef: reader.ref,
        memory: { recall: true, consumer: "test-agent", currentScene: "coding", readMode: "explicit",
          ...(second === undefined ? {} : { pinned: [first.ref, second.ref] }) } },
    }),
    async close() {
      release();
      await runtime.shutdown();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(home, { recursive: true, force: true });
    },
  };
}

it("authorized memory reaches the actual local Provider request", async () => {
  const f = await fixture("allowed");
  try {
    expect((await end((await f.start()).run)).type).toBe("completed");
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0]).toContain(TEXT);
  } finally { await f.close(); }
}, 20_000);

it("an optional recall failure is observable and the main task continues without memory", async () => {
  const f = await fixture("failed-recall");
  try {
    const { run } = await f.start();
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    expect((await end(run)).type).toBe("completed");
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0]).not.toContain(TEXT);
    expect(events.find((event) => event.type === "memory-recalled")).toMatchObject({
      injected: [], retrieval: { outcome: "failed" },
    });
  } finally { await f.close(); }
}, 20_000);

it("revocation during asynchronous Context packing stops the first network dispatch", async () => {
  const f = await fixture("pack");
  try {
    const start = f.start();
    await f.packed;
    f.revoke();
    f.release();
    const terminal = await end((await start).run);
    expect(terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(f.requests).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("revocation after a completed model request prevents reusing its memory on the next turn", async () => {
  const f = await fixture("later");
  try {
    const terminal = await end((await f.start()).run);
    expect(terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0]).toContain(TEXT);
  } finally { await f.close(); }
}, 20_000);

it("a read preference narrowed mid-Run drops that memory from the next turn instead of failing the Run", async () => {
  const f = await fixture("restricted");
  try {
    const { run } = await f.start();
    const events: ModelEvent[] = [];
    run.subscribe((event) => events.push(event));
    expect((await end(run)).type).toBe("completed");
    expect(f.requests).toHaveLength(2);
    expect(f.requests[0]).toContain(TEXT);
    expect(f.requests[1]).not.toContain(TEXT);
    expect(events.some((event) => event.type === "memory-recalled" && (event as { unavailable?: readonly string[] }).unavailable?.length === 1)).toBe(true);
  } finally { await f.close(); }
}, 20_000);

it("a carried version changed while authorizing another memory cannot reach the Provider", async () => {
  const f = await fixture("version");
  try {
    const started = await f.start();
    const terminal = end(started.run);
    await f.packed;
    expect((await f.correctFirst()).version).toBe(2);
    f.release();
    expect(await terminal).toMatchObject({ type: "failed" });
    expect(f.requests).toEqual([]);
    expect(await f.readFirst()).toMatchObject({ version: 2, text: "Corrected project convention" });
  } finally { await f.close(); }
}, 20_000);

it("the final grant decision covers the entire carried set after individual checks", async () => {
  const f = await fixture("grant");
  try {
    const started = await f.start();
    const terminal = end(started.run);
    await f.packed;
    f.revokeFirst();
    f.release();
    expect(await terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(f.requests).toEqual([]);
  } finally { await f.close(); }
}, 20_000);
