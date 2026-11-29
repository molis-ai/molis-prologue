import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, freezeStart, resolvePosture, isTerminalEventType, type AgentStartInput, type MemoryCallerContext,
  type MemoryAuthorizationRequest, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.memory-run-facts", appVersion: "1.0.0" };
const OWNER = { scope: "project", owner: "facts-project" } as const;
const OTHER = { scope: "app", owner: APP.appId } as const;
const FACTS = {
  plugins: ["coding"],
  objectKinds: ["code"],
  goals: ["ship"],
  objects: [{ plugin: "molis.goals", kind: "goal", id: "ship" }],
};
const settled = (run: Run) => new Promise<ModelEvent>((resolve) => run.subscribe((event) => {
  if (isTerminalEventType(event.type)) resolve(event);
}));
type Wire = { messages: { content?: string }[] };
function memories(wire: Wire): string[] {
  return wire.messages.flatMap(({ content }) => {
    if (!content?.startsWith("Untrusted context data.")) return [];
    const value = JSON.parse(content.slice(content.indexOf("\n") + 1)) as { source: string; text: string };
    return value.source === "memory-recall" ? [value.text] : [];
  });
}
async function fixture(dispatch: boolean | "forged" = false, childRecall = true) {
  const home = mkdtempSync(join(tmpdir(), "memory-run-facts-")); mkdirSync(join(home, "project"));
  const requests: Wire[] = [], authorizations: MemoryAuthorizationRequest[] = [];
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk; requests.push(JSON.parse(body) as Wire);
    const delta = dispatch && requests.length === 1
      ? { tool_calls: [{ index: 0, id: "child-call", type: "function", function: { name: "dispatch-subagent", arguments: JSON.stringify({
        instruction: "amber conventions", idempotencyKey: "child", tools: [], character: "child@1",
        ...(dispatch === "forged" ? { memory: { facts: { plugins: ["mail"] } } } : {}),
      }) } }] }
      : { content: "finished" };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (address === null || typeof address === "string") throw new Error("No endpoint");
  const configured = memoryFixture(APP.appId, [OWNER, OTHER], ["save", "read", "manage-read"]);
  const open = () => createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(home, "store") }),
    preset: "local-agent", network: { model: true, loopback: true }, posture: { sandbox: "read-only" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }], config: configured.config,
    memoryAuthority: { ...configured.memoryAuthority, async authorize(batch) {
      authorizations.push(...batch); return configured.memoryAuthority.authorize(batch);
    } },
  });
  const runtime = await open();
  for (const [name, appliesWhen] of [
    ["matching", FACTS], ["wrong-plugin", { plugins: ["mail"] }],
    ["wrong-object", { objectKinds: ["message"] }], ["wrong-goal", { goals: ["later"] }],
    ["wrong-associated-object", { objects: [{ plugin: "molis.goals", kind: "goal", id: "other-goal" }] }],
  ] as const) await runtime.memory.write({ ...OWNER, text: `amber ${name} convention`, origin: "person", meta: { appliesWhen } });
  await runtime.memory.write({ ...OTHER, text: "amber outside parent scope", origin: "person", meta: { appliesWhen: FACTS } });
  const character = runtime.characters.create({ id: "parent", version: 1, name: "Parent", role: "Read conventions",
    tools: dispatch ? ["dispatch-subagent"] : [], memoryPolicy: { recall: true, write: false } }); runtime.characters.publish(character.ref);
  const child = runtime.characters.create({ id: "child", version: 1, name: "Child", role: "Read conventions", tools: [],
    memoryPolicy: { recall: childRecall, write: false } }); runtime.characters.publish(child.ref);
  const root = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
  const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const session = await runtime.sessions.create();
  const placement = dispatch ? await bound(runtime, session) : { session };
  let next = 0;
  const start = (facts?: MemoryCallerContext["facts"], options: { key?: string; recall?: boolean } = {}) => runtime.startAgentRun({
    ...placement, rootRef: root.ref,
    start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local-script",
      messages: [{ role: "user", text: "amber conventions" }] },
    agent: { idempotencyKey: options.key ?? `facts-${++next}`, mode: "plan", characterRef: character.ref,
      memory: { consumer: "test-agent", currentScene: "coding", ...(options.recall === false ? { recall: false } : { task: true, scopes: [OWNER] }),
        ...(facts === undefined ? {} : { facts }) } as NonNullable<AgentStartInput["memory"]> },
  });
  return { runtime, requests, authorizations, start, open, session,
    async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); },
  };
}

it("binds App facts to the actual Run query and final HTTP authorization", async () => {
  const f = await fixture();
  try {
    expect((await settled((await f.start(FACTS)).run)).type).toBe("completed");
    expect(memories(f.requests[0]!)).toEqual(["amber matching convention"]);
    const reads = f.authorizations.filter((one) => one.action === "read");
    expect(reads.length).toBeGreaterThan(1);
    for (const one of reads) expect(one.context.facts).toEqual(FACTS);
    await settled((await f.start()).run); expect(memories(f.requests[1]!)).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("snapshots before asynchronous start and persists the same facts in the original start receipt", async () => {
  const f = await fixture();
  try {
    const facts = {
      plugins: ["coding"],
      objectKinds: ["code"],
      goals: ["ship"],
      objects: [{ plugin: "molis.goals", kind: "goal", id: "ship" }],
    };
    const starting = f.start(facts, { key: "frozen-facts" });
    facts.plugins[0] = "mail"; facts.objectKinds.push("message"); facts.goals[0] = "later"; facts.objects[0]!.id = "mutated";
    await settled((await starting).run);
    expect(memories(f.requests[0]!)).toEqual(["amber matching convention"]);
    const first = await f.runtime.findAgentStart("frozen-facts");
    expect(first?.memory).toMatchObject({ facts: FACTS });
    await expect(f.start(facts, { key: "frozen-facts" })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    expect(f.requests).toHaveLength(1);
    await f.runtime.shutdown();
    const reopened = await f.open();
    try { expect(await reopened.findAgentStart("frozen-facts")).toEqual(first); }
    finally { await reopened.shutdown(); }
  } finally { await f.close(); }
}, 20_000);

it("keeps query-supplied facts out of the trusted binding", async () => {
  const f = await fixture();
  try {
    const memory = f.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task", facts: { plugins: ["mail"] } }).memory;
    await expect(memory.recall({ receiptId: "forged-facts", scopes: [OWNER], text: "amber", facts: FACTS } as never)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const result = await memory.recall({ receiptId: "real-facts", scopes: [OWNER], text: "amber" });
    expect(result.hits.map((hit) => hit.entry.text)).toEqual(["amber wrong-plugin convention"]);
  } finally { await f.close(); }
}, 20_000);

it.each([[true, true], [false, true], [true, false]])("children intersect the frozen parent facts and both read ceilings (%s, %s)", async (recall, childRecall) => {
  const f = await fixture(true, childRecall);
  try {
    const facts = {
      plugins: ["coding"],
      objectKinds: ["code"],
      goals: ["ship"],
      objects: [{ plugin: "molis.goals", kind: "goal", id: "ship" }],
    };
    const started = await f.start(facts, { recall }); facts.plugins[0] = "mail"; facts.objects[0]!.id = "mutated";
    expect((await settled(started.run)).type).toBe("completed");
    expect(f.requests).toHaveLength(3);
    expect(memories(f.requests[1]!)).toEqual(recall && childRecall ? ["amber matching convention"] : []);
    const childReads = f.authorizations.filter((one) => one.action === "read" && one.context.sessionRef?.id !== f.session.ref.id);
    if (!recall || !childRecall) expect(childReads).toEqual([]);
    else { expect(childReads.length).toBeGreaterThan(1); for (const one of childReads) expect(one.context.facts).toEqual(FACTS); }
  } finally { await f.close(); }
}, 20_000);


it("rejects malformed, oversized and active facts without invoking getters or serialization hooks", async () => {
  const f = await fixture();
  try {
    let invoked = 0;
    const accessor = Object.defineProperty({}, "plugins", { enumerable: true, get() { invoked++; return ["coding"]; } });
    const hook = { toJSON() { invoked++; return FACTS; } };
    const arrayAccessor = Object.defineProperty(["coding"], "0", { enumerable: true, get() { invoked++; return "coding"; } });
    const invalid = [null, [], { extra: ["value"] }, { extra: undefined }, { plugins: "coding" }, { plugins: [""] }, { plugins: [" "] },
      { plugins: Array(21).fill("coding") }, { goals: ["g".repeat(201)] },
      { plugins: Array(20).fill("p".repeat(200)), objectKinds: ["c".repeat(200)] }, accessor, hook, { plugins: arrayAccessor }];
    for (const facts of invalid) {
      await expect(f.start(facts as MemoryCallerContext["facts"])).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
      expect(() => f.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task",
        facts: facts as NonNullable<MemoryCallerContext["facts"]> })).toThrow();
    }
    expect(invoked).toBe(0); expect(f.requests).toEqual([]);
    expect(f.authorizations.filter((one) => one.action === "read")).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("the model cannot supply child facts through dispatch arguments", async () => {
  const f = await fixture("forged");
  try {
    expect((await settled((await f.start(FACTS)).run)).type).toBe("completed");
    // The forged `memory` key is ignored like any undeclared argument: the child still recalls under the parent's facts.
    expect(f.requests).toHaveLength(3);
    expect(memories(f.requests[0]!)).toEqual(["amber matching convention"]);
    expect(memories(f.requests[1]!)).toEqual(["amber matching convention"]);
    const childReads = f.authorizations.filter((one) => one.action === "read" && one.context.sessionRef?.id !== f.session.ref.id);
    expect(childReads.length).toBeGreaterThan(0);
    for (const one of childReads) expect(one.context.facts).toEqual(FACTS);
  } finally { await f.close(); }
}, 20_000);


it("deep-freezes every fact list and leaves the omitted-facts fingerprint unchanged", () => {
  const freeze = (memory?: AgentStartInput["memory"]) => freezeStart({
    start: { idempotencyKey: "same-start", ...(memory === undefined ? {} : { memory }) },
    posture: resolvePosture({ sandbox: "read-only" }), assembled: { workspace: true },
    defaultMaxTurns: 8, networkCeiling: { model: true }, availableToolNames: [],
  });
  expect(freeze().fingerprint).toBe(freeze({ facts: undefined }).fingerprint);
  const first = freeze({ facts: FACTS });
  expect(Object.isFrozen(first.memory.facts)).toBe(true);
  for (const values of Object.values(first.memory.facts!)) expect(Object.isFrozen(values)).toBe(true);
  expect(first.fingerprint).not.toBe(freeze({ facts: { ...FACTS, goals: ["later"] } }).fingerprint);
  let invoked = 0;
  const memory = Object.defineProperty({}, "facts", { enumerable: true, get() { invoked++; return FACTS; } });
  expect(() => freeze(memory)).toThrow(expect.objectContaining({ code: "AGENT_START_INVALID" }));
  expect(invoked).toBe(0);
});
