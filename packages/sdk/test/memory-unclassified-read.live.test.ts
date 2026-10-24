import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createRuntime, isTerminalEventType, type MemoryAuthority, type MemoryAuthorizationRequest, type MemoryMeta,
  type MemoryPolicyConfig, type MemoryRecallFilter, type ModelEvent, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "unclassified.read", appVersion: "1.0.0" }, SCOPE = { scope: "app" as const, owner: APP.appId };
const MANAGER = { consumer: "person", currentScene: "coding", purpose: "management" } as const;
const READER = { consumer: "agent", currentScene: "coding", purpose: "task" } as const;
const TEXT = "The person chose amber-pine for this project.";
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function policy(): MemoryPolicyConfig {
  return { version: 1, preset: "manual", taxonomy: { version: 1,
    scenes: { values: [{ id: "coding", label: "Coding" }, { id: "other", label: "Other" }], default: ["coding"] },
    kinds: { values: [{ id: "convention", label: "Convention" }, { id: "retired", label: "Retired", enabled: false }], default: "convention" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
    extra: [{ id: "channel", label: "Channel", cardinality: "one", values: [{ id: "work", label: "Work" }] }],
  }, matrix: { default: { actions: ["save", "read", "manage-read", "delete"], formation: [],
    read: { modes: ["explicit", "task", "resident"], unclassifiedModes: ["explicit", "task"] } } } };
}
type Options = { root?: string; config?: MemoryPolicyConfig; network?: boolean };
async function ready(options: Options = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "memory-unclassified-read-"));
  if (!roots.includes(root)) roots.push(root);
  const state = { allow: true, now: 1000, reads: 0, onRead: undefined as undefined | (() => void | Promise<void>) };
  const inScope = (one: { scope: string; owner: string }) => one.scope === SCOPE.scope && one.owner === SCOPE.owner;
  const caller = (one: { consumer: string; currentScene: string; purpose: string }) => one.currentScene === "coding"
    && (one.purpose === "management" ? one.consumer === "person" : one.consumer === "agent");
  const authority: MemoryAuthority = {
    defaultContext: MANAGER,
    authorizeManagement: async (r) => ({ allowed: r.appId === APP.appId && caller(r.context) && r.context.purpose === "management" && inScope(r) }),
    authorizeAdoption: async (r) => r.appId === APP.appId && caller(r.context) && r.scopes.every(inScope),
    authorizeRecall: async (r) => ({ allowed: state.allow && r.appId === APP.appId && caller(r.context) && r.scopes.every(inScope) }),
    authorize: async (requests: readonly MemoryAuthorizationRequest[]) => {
      if (requests.some((r) => r.action === "read")) { state.reads++; await state.onRead?.(); }
      return state.allow && requests.every((r) => r.appId === APP.appId && caller(r.context) && inScope(r.target)
        && (r.action !== "read" || (r.target.namespace === undefined && r.target.source === "said")));
    },
  };
  const host = createNodeHost({ storageRoot: join(root, "sdk") }), clock = host.readClock.bind(host);
  host.readClock = async () => ({ ...await clock(), wallTimeMs: state.now });
  const runtime = await createRuntime({ app: APP, host, config: { memory: options.config ?? policy() }, memoryAuthority: authority,
    ...(options.network ? { preset: "local-agent", network: { model: true, loopback: true }, posture: { sandbox: "read-only" } } as const : {}) });
  runtimes.push(runtime); await runtime.memory.hydrate([SCOPE]);
  return { root, runtime, host, state, reader: runtime.bindMemory(READER).memory };
}
function old(id = "old", meta: MemoryMeta = {}, state: Record<string, unknown> = {}) {
  return { id, ...SCOPE, text: TEXT, origin: "original-person", tags: ["retained"], version: 3,
    tombstoned: false, meta: { kind: "convention", source: "said", ...meta } as MemoryMeta, createdAtMs: 100, updatedAtMs: 200, ...state };
}
async function seedOld(runtime: Runtime, rows: ReturnType<typeof old>[]) {
  for (const row of rows) {
    await runtime.store.commit({ kind: "memories", id: "owner.app-" + APP.appId + "." + row.id + ".v1", expectedVersion: 0,
      metadata: { scope: "owner.app-" + APP.appId, rowId: row.id, version: 1, state: "active", shape: 2 },
      secureBody: new TextEncoder().encode(JSON.stringify(row)) });
  }
}
async function adopted(rows: ReturnType<typeof old>[] = [old()], options: Options = {}) {
  const first = await ready(options);
  await seedOld(first.runtime, rows);
  const result = await first.runtime.bindMemory(MANAGER).adoptStorage({ ...SCOPE, kind: "memory", classify: () => undefined });
  expect(result).toMatchObject({ outcome: "completed", exhausted: true, issues: [] });
  await first.runtime.shutdown();
  return ready({ ...options, root: first.root });
}
const ref = (id = "old") => ({ kind: "memory" as const, id, revision: 1 });
const query = (filter?: MemoryRecallFilter) => ({ receiptId: "recall-old", scopes: [SCOPE], readMode: "task" as const, ...(filter === undefined ? {} : { filter }) });

it("adopts without defaults, reopens and uses the original formal metadata through bounded recall and Context", async () => {
  const a = await adopted();
  for (const readMode of ["task", "explicit"] as const) {
    const entry = await a.reader.get(ref(), { readMode });
    expect(entry).toMatchObject({ version: 3, meta: old().meta, text: TEXT });
    expect(entry!.meta).not.toHaveProperty("classification");
    const result = await a.reader.recall({ ...query(), readMode });
    expect(result).toMatchObject({ outcome: "ready", hits: [{ entry: { ref: ref(), version: 3 } }] });
    expect(await a.reader.toContextItems(result, 500)).toMatchObject([{ ref: ref(), text: TEXT, version: 3 }]);
  }
  const row = await a.runtime.store.get({ kind: "memories", id: "owner.app-" + APP.appId + ".old.v1" });
  expect(row?.metadata.shape).toBe(8);
  const value = JSON.parse(new TextDecoder().decode(await a.runtime.store.readSecure({ kind: "memories", id: row!.id })));
  expect(value).toEqual(old());
});

it("is closed by default and never changes classified visible restrictions or permits resident", async () => {
  const config = policy();
  const first = await adopted([old()], { config: { ...config, matrix: { default: { ...config.matrix.default, read: { modes: ["task", "explicit"] } } } } });
  await expect(first.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  expect((await first.reader.recall(query())).hits).toEqual([]);
  const a = await adopted([old(), old("classified", { classification: { scenes: ["coding"], lifecycle: "lasting" } })],
    { config: { ...config, matrix: { default: { ...config.matrix.default, read: { ...config.matrix.default!.read, visible: { scenes: ["other"] } } } } } });
  expect(await a.reader.get(ref())).toMatchObject({ text: TEXT });
  await expect(a.reader.get(ref("classified"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  await expect(a.reader.get(ref(), { readMode: "resident" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  expect((await a.reader.recall({ ...query(), readMode: "resident", references: [{ ...SCOPE, ref: ref() }] })).hits).toEqual([]);
});

it.each([{ scenes: ["coding"] }, { lifecycles: ["lasting"] }, { extra: { channel: ["work"] } }, { kinds: ["retired"] }, { namespace: "plugin.other" }])(
  "classification and identity query filter %j cannot fill missing metadata", async (filter) => {
    const a = await adopted();
    expect((await a.reader.recall(query(filter))).hits).toEqual([]);
    expect((await a.reader.recall(query({ kinds: ["convention"], namespace: null }))).hits).toHaveLength(1);
  });

it.each([undefined, "unknown", "retired"])("missing, unknown or disabled kind %s never gains an unclassified grant", async (kind) => {
  const row = old(), { kind: _kind, ...meta } = row.meta;
  const a = await adopted([{ ...row, meta: { ...meta, ...(kind === undefined ? {} : { kind }) } }]);
  await expect(a.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  expect(await a.runtime.memory.get(ref())).toBeDefined();
});

it("keeps raw expiry, appliesWhen, source, namespace and inactive-state boundaries", async () => {
  const a = await adopted([
    old("expired", { expiresAtMs: 999 }),
    old("applicable", { appliesWhen: { plugins: ["coding-plugin"], objectKinds: ["document"], goals: ["goal-1"] } }),
    old("source", { source: "external" }), old("namespace", { namespace: "plugin.other" }), old("future", { appliesWhen: { fromMs: 2000 } }),
    old("paused", {}, { paused: { reason: "pending", atMs: 500 } }),
  ]);
  for (const id of ["expired", "applicable", "source", "namespace", "future", "paused"]) {
    await expect(a.reader.get(ref(id))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  }
  const scoped = a.runtime.bindMemory({ ...READER, facts: { plugins: ["coding-plugin"], objectKinds: ["document"], goals: ["goal-1"] } }).memory;
  expect(await scoped.get(ref("applicable"))).toBeDefined();
  await expect(a.reader.recall({ ...query(), scopes: [{ scope: "user", owner: "bob" }] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
});

it("rejects adoption of an unclassified entry bound to a missing Session before rewriting its old record", async () => {
  const a = await ready(), row = old("session", { sessionRef: { kind: "session", id: "missing", revision: 1 } });
  await seedOld(a.runtime, [row]);
  const key = { kind: "memories", id: "owner.app-" + APP.appId + ".session.v1" };
  const before = await a.runtime.store.get(key), commit = a.host.storage.commit.bind(a.host.storage);
  let writes = 0;
  a.host.storage.commit = async input => { writes++; return commit(input); };
  await expect(a.runtime.bindMemory(MANAGER).adoptStorage({ ...SCOPE, kind: "memory", classify: () => undefined }))
    .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  expect(writes).toBe(0);
  expect(await a.runtime.store.get(key)).toEqual(before);
  expect(JSON.parse(new TextDecoder().decode(await a.runtime.store.readSecure(key)))).toEqual(row);
});

it.each(["expiry", "grant"])("final %s change during asynchronous permission still rejects old body", async (reason) => {
  const a = await adopted([old("old", { expiresAtMs: 2000 })]);
  a.state.onRead = () => { if (a.state.reads === 2) { if (reason === "expiry") a.state.now = 2000; else a.state.allow = false; } };
  await expect(a.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
});

it("one Context budget covers both classified and unclassified selections", async () => {
  const config = policy();
  const a = await adopted([old(), old("classified", { classification: { scenes: ["coding"], lifecycle: "lasting" } })],
    { config: { ...config, budgets: { maxItems: 1, maxChars: 500 } } });
  const entries = await a.reader.getMany([ref(), ref("classified")]);
  const selected = await a.reader.toContextItems({ readMode: "task", hits: entries.map((entry) => ({ entry, score: 1, by: "reference" })) }, 1000);
  expect(selected).toHaveLength(1); expect(selected[0]?.text).toBe(TEXT);
});

it("a present unknown classification cannot fall back to the unclassified permission; off still allows only management", async () => {
  const a = await adopted([old("old", { classification: { scenes: ["retired-scene"], lifecycle: "lasting" } })]);
  await expect(a.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  const b = await adopted([old()], { config: { ...policy(), preset: "off" } });
  await expect(b.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  expect(await b.runtime.memory.get(ref())).toMatchObject({ text: TEXT });
  expect((await b.reader.recall(query())).hits).toEqual([]);
});

it("canonical version changes reject a previously selected unclassified body before Context use", async () => {
  const a = await adopted(), result = await a.reader.recall(query());
  await a.runtime.memory.update(ref(), { text: "A current person correction", meta: { ...old().meta, classification: { scenes: ["coding"], lifecycle: "lasting" } } },
    { expectedVersion: 3, operationId: "correct-before-context" });
  await expect(a.reader.toContextItems(result, 1000)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  expect((await a.reader.get(ref()))?.text).toBe("A current person correction");
});

it.each([false, true])("actual HTTP Run carries authorized old memory; final revoke=%s cannot dispatch it", async (revoke) => {
  const a = await adopted([old()], { network: true });
  const bodies: string[] = [];
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk; bodies.push(body);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end('data: {"choices":[{"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address(); if (!address || typeof address === "string") throw new Error("local endpoint missing");
    const prepare = a.host.prepareModelNetwork.bind(a.host);
    a.host.prepareModelNetwork = async (input) => { const result = await prepare(input); if (revoke) a.state.allow = false; return result; };
    mkdirSync(join(a.root, "project")); writeFileSync(join(a.root, "project", "readme.txt"), "project");
    const root = await a.runtime.workspace.authorize({ path: join(a.root, "project"), posture: "read-only" });
    const credentialRef = (await a.runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const character = a.runtime.characters.create({ id: "reader", version: 1, name: "Reader", role: "read", tools: ["read"], memoryPolicy: { recall: true, write: false } });
    a.runtime.characters.publish(character.ref);
    const session = await a.runtime.sessions.create();
    const { run } = await a.runtime.startAgentRun({ session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: "http://127.0.0.1:" + address.port + "/chat", credentialRef, model: "script", messages: [{ role: "user", text: "recall amber-pine" }] },
      agent: { idempotencyKey: "unclassified-run", mode: "build", toolNames: ["read"], characterRef: character.ref,
        memory: { recall: true, consumer: "agent", currentScene: "coding", readMode: "explicit" } } });
    const terminal = await new Promise<ModelEvent>((resolve) => run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); }));
    expect(terminal.type).toBe(revoke ? "failed" : "completed");
    expect(bodies).toHaveLength(revoke ? 0 : 1); if (!revoke) expect(bodies[0]).toContain(TEXT);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
}, 20_000);
