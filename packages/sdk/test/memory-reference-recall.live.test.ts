import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type MemoryRecord, type MemoryPolicyConfig,
  type MemoryRecallReference, type RecallQuery, type Runtime, type VectorBackend } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";

const A = { scope: "user" as const, owner: "alice" }, B = { scope: "project" as const, owner: "atlas" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function policy(): MemoryPolicyConfig {
  return { version: 4, preset: "manual", taxonomy: { version: 2,
    scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
    kinds: { values: [{ id: "fact", label: "Fact" }, { id: "habit", label: "Habit" }], default: "fact" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
  }, budgets: { maxScanned: 100, maxCandidates: 20, maxItems: 10, maxChars: 1000, timeoutMs: 5000 },
  matrix: { default: { actions: ["write", "read"], formation: [],
    read: { modes: ["task", "explicit", "resident"], algorithm: "keyword" } } } };
}
async function setup(options: { root?: string; config?: MemoryPolicyConfig; vector?: VectorBackend;
  beforeQuery?: () => Promise<void> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-reference-recall-"));
  if (!roots.includes(root)) roots.push(root);
  const host = withoutObservations(createNodeHost({ storageRoot: root }));
  const grants = { query: true, denied: new Set<string>() }, revocation = new AbortController();
  // Each task-side App question, with the exact refs it names.
  const queries: (readonly string[])[] = [];
  const authority: MemoryAuthority = {
    defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
    async authorize(request) {
      if (request.context.purpose === "task") { queries.push((request.refs ?? []).map((ref) => ref.id)); await options.beforeQuery?.(); }
      return { revoked: revocation.signal, allowed: grants.query && !(request.refs ?? []).some((ref) => grants.denied.has(ref.id))
        && request.scopes.every((one) => [A, B].some((scope) => scope.scope === one.scope && scope.owner === one.owner))
        && (request.context.purpose === "management" || request.action === "read") };
    },
  };
  const runtime = await createRuntime({ app: { appId: "test.reference-recall", appVersion: "0.1.0" }, host,
    config: { memory: options.config ?? policy() }, memoryAuthority: authority,
    ...(options.vector === undefined ? {} : { vectorRecall: options.vector }) });
  runtimes.push(runtime);
  const memory = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory;
  return { runtime, memory, host, root, grants, queries, revoke: () => revocation.abort() };
}
const reference = (entry: MemoryRecord): MemoryRecallReference => ({ scope: entry.scope, owner: entry.owner, ref: entry.ref, version: entry.version });
const query = (references: readonly MemoryRecallReference[], changes: Partial<RecallQuery> = {}): RecallQuery =>
  ({ receiptId: "exact-1", scopes: [A, B], readMode: "resident", references, ...changes });
function barrier() {
  let enter!: () => void, release!: () => void;
  return { entered: new Promise<void>((resolve) => { enter = resolve; }), wait: new Promise<void>((resolve) => { release = resolve; }), enter, release };
}
function observeStorage(fixture: Awaited<ReturnType<typeof setup>>) {
  const counts = { get: 0, list: 0 }, get = fixture.host.storage.get.bind(fixture.host.storage), list = fixture.host.storage.list.bind(fixture.host.storage);
  fixture.host.storage.get = async (request) => { counts.get += 1; return get(request); };
  fixture.host.storage.list = async (request) => { counts.list += 1; return list(request); };
  return counts;
}

describe("bounded exact memory references through public Runtime and Node storage", () => {
  it("reads fresh persisted identities in requested order without hydration or a ranker", async () => {
    const writer = await setup();
    const a = await writer.runtime.memory.write({ ...A, text: "alpha", origin: "person" });
    const b = await writer.runtime.memory.write({ ...B, text: "bravo", origin: "person" });
    let rankings = 0;
    const cfg = policy();
    const reader = await setup({ root: writer.root, config: { ...cfg, matrix: { default: { ...cfg.matrix.default,
      read: { modes: ["resident"], algorithm: "vector" } } } }, vector: () => { rankings += 1; throw new Error("not a reference reader"); } });
    const counts = observeStorage(reader);
    const result = await reader.memory.recall(query([reference(b), reference(a), reference(b)]));
    expect(result).toMatchObject({ outcome: "ready", readMode: "resident", vectorised: false,
      cost: { recordsScanned: 2, candidatesExposed: 2, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", complete: true } });
    expect(result.hits.map((hit) => [hit.entry.text, hit.by])).toEqual([["bravo", "reference"], ["alpha", "reference"]]);
    // One App question naming both exact refs; nothing per entry.
    expect(reader.queries).toEqual([[b.ref.id, a.ref.id]]);
    expect(rankings).toBe(0); expect(counts.list).toBe(0); expect(counts.get).toBeGreaterThan(0);
    expect((await reader.memory.toContextItems(result, 1000)).map((item) => item.text)).toEqual(["bravo", "alpha"]);
  });

  it("treats empty references as zero storage work in all supported read modes", async () => {
    const fixture = await setup(); await fixture.runtime.memory.write({ ...A, text: "must not scan", origin: "person" });
    const counts = observeStorage(fixture);
    for (const readMode of ["resident", "task", "explicit"] as const) {
      expect(await fixture.memory.recall(query([], { readMode }))).toMatchObject({ outcome: "none", hits: [], stopped: "end",
        cost: { recordsScanned: 0, metadataReads: 0, bodyReads: 0, candidatesExposed: 0 } });
    }
    expect(counts).toEqual({ get: 0, list: 0 });
  });

  it("rejects ambiguous references, undeclared scopes, query mixing and resident scanning before I/O", async () => {
    const fixture = await setup(), entry = await fixture.runtime.memory.write({ ...A, text: "fact", origin: "person" });
    const exact = reference(entry), counts = observeStorage(fixture), { version: _version, ...unpinned } = exact;
    const requests: RecallQuery[] = [
      { receiptId: "resident-scan", scopes: [A], readMode: "resident" },
      query([exact], { text: "fact" }), query([exact], { keywords: [] }), query([exact], { skip: true }),
      query([exact, { ...exact, version: 2 }]), query([exact, unpinned]),
      query([exact, { ...exact, ...B }]), query([exact], { scopes: [B] }),
      query([{ ...exact, version: 0 }]), query([{ ...exact, ref: { ...exact.ref, revision: 2 } }]),
    ];
    for (const request of requests) await expect(fixture.memory.recall(request)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(fixture.memory.list({ ...A, readMode: "resident" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(counts).toEqual({ get: 0, list: 0 }); expect(fixture.queries).toEqual([]);
  });

  it("requires the App decision before reading even a known reference", async () => {
    const fixture = await setup();
    const entry = await fixture.runtime.memory.write({ ...A, text: "private", origin: "person" });
    const counts = observeStorage(fixture); fixture.grants.query = false;
    await expect(fixture.memory.recall(query([reference(entry)]))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(counts).toEqual({ get: 0, list: 0 });
  });

  it("reports version conflict only for currently readable entries", async () => {
    const fixture = await setup(), original = await fixture.runtime.memory.write({ ...A, text: "before", origin: "person" });
    const current = await fixture.runtime.memory.update(original.ref, { text: "after" }, { expectedVersion: 1, operationId: "edit" });
    await expect(fixture.memory.recall(query([reference(original)]))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    // A refused named ref refuses the operation before any read, so no conflict is disclosed.
    fixture.grants.denied.add(original.ref.id);
    await expect(fixture.memory.recall(query([reference(original)]))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    fixture.grants.denied.clear();
    const { version: _version, ...unpinned } = reference(original);
    expect((await fixture.memory.recall(query([unpinned]))).hits[0]?.entry).toEqual(current);
  });

  it("counts missing, ineligible and other-scope identities against one shared scan ceiling", async () => {
    const fixture = await setup(), written = await fixture.runtime.memory.write({ ...A, text: "private", origin: "person" });
    const a = await fixture.runtime.memory.write({ ...A, text: "alpha", origin: "person" });
    const b = await fixture.runtime.memory.write({ ...B, text: "bravo", origin: "person" });
    const denied = await fixture.runtime.memory.disable(written.ref, "hidden", { expectedVersion: 1, operationId: "hide" });
    const missing = { ...reference(a), ref: { ...a.ref, id: "missing-record" } };
    const result = await fixture.memory.recall(query([missing, reference(denied), reference(b), reference(a)], { limits: { maxScanned: 3 } }));
    expect(result).toMatchObject({ stopped: "scan-limit", cost: { recordsScanned: 3, candidatesExposed: 1 } });
    expect(result.hits.map((hit) => hit.entry.text)).toEqual(["bravo"]);
    const wrongScope = await fixture.memory.recall(query([{ ...reference(a), ...B }]));
    expect(wrongScope).toMatchObject({ outcome: "none", hits: [], cost: { recordsScanned: 1 } });
  });

  it("shares candidate/item/character limits and respects per-class policy ceilings", async () => {
    const cfg = policy(), fixture = await setup({ config: { ...cfg, matrix: { ...cfg.matrix, rows: [
      { id: "facts", selector: { kinds: ["fact"] }, budgets: { maxScanned: 2 } },
      { id: "habits", selector: { kinds: ["habit"] }, budgets: { maxScanned: 0 } },
    ] } } });
    const long = await fixture.runtime.memory.write({ ...A, text: "too long", origin: "person" });
    const small = await fixture.runtime.memory.write({ ...B, text: "yes", origin: "person" });
    const refs = [reference(long), reference(small)];
    const filtered = { filter: { kinds: ["fact"] } };
    const result = await fixture.memory.recall(query(refs, { ...filtered, limits: { maxChars: 3, maxItems: 1 } }));
    expect(result.hits.map((hit) => hit.entry.text)).toEqual(["yes"]);
    expect(result.cost.recordsScanned).toBe(2);
    expect(await fixture.memory.recall(query(refs, { ...filtered, limits: { maxCandidates: 1 } })))
      .toMatchObject({ stopped: "candidate-limit", cost: { recordsScanned: 1, candidatesExposed: 1 } });
    expect((await fixture.memory.recall(query(refs))).cost.recordsScanned).toBe(0);
  });

  it("filters paused, disabled, expired, removed and excluded versions without disclosing them", async () => {
    const fixture = await setup(), refs: MemoryRecallReference[] = [];
    let wallTimeMs = 1000;
    const clock = fixture.host.readClock.bind(fixture.host);
    fixture.host.readClock = async () => ({ ...await clock(), wallTimeMs });
    for (const state of ["paused", "disabled", "expired", "removed", "excluded"] as const) {
      let entry = await fixture.runtime.memory.write({ ...A, text: state, origin: "person", ...(state === "expired" ? { meta: { expiresAtMs: 1500 } } : {}) });
      if (state === "paused") entry = await fixture.runtime.memory.disable(entry.ref, "review", { expectedVersion: 1, operationId: state });
      if (state === "disabled") entry = await fixture.runtime.memory.disable(entry.ref, "person", { expectedVersion: 1, operationId: state });
      if (state === "removed") await fixture.runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: state });
      refs.push(reference(entry));
    }
    wallTimeMs = 2000;
    const excluded = refs.at(-1)!;
    const result = await fixture.memory.recall(query(refs, { exclude: [{ ref: excluded.ref, version: excluded.version! }] }));
    expect(result).toMatchObject({ outcome: "none", hits: [], cost: { recordsScanned: 5, candidatesExposed: 0 } });
  });

  it.each(["cancelled", "timeout"] as const)("drops a late exact read after %s and starts no following read", async (outcome) => {
    const writer = await setup(), a = await writer.runtime.memory.write({ ...A, text: "late", origin: "person" });
    const b = await writer.runtime.memory.write({ ...B, text: "next", origin: "person" });
    const reader = await setup({ root: writer.root }), gate = barrier(), controller = new AbortController();
    const get = reader.host.storage.get.bind(reader.host.storage); let reads = 0;
    reader.host.storage.get = async (request) => { const result = await get(request); reads += 1; gate.enter(); await gate.wait; return result; };
    const pending = reader.memory.recall(query([reference(a), reference(b)], { signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } }));
    await gate.entered; if (outcome === "cancelled") controller.abort();
    expect(await pending).toMatchObject({ outcome, hits: [], cost: { complete: false, bodyReads: "unknown", recordsScanned: "unknown" } });
    gate.release(); await new Promise<void>((resolve) => setImmediate(resolve));
    expect(reads).toBe(1); expect(reader.queries).toEqual([[a.ref.id, b.ref.id]]);
    expect(await reader.runtime.memory.get(a.ref)).toBeUndefined();
  });

  it("fixes reference identity and requested version before asynchronous authorization", async () => {
    const gate = barrier(); let calls = 0;
    const fixture = await setup({ beforeQuery: async () => { if (++calls === 1) { gate.enter(); await gate.wait; } } });
    const a = await fixture.runtime.memory.write({ ...A, text: "fixed", origin: "person" });
    const b = await fixture.runtime.memory.write({ ...B, text: "changed input", origin: "person" });
    const mutable = { ...reference(a), ref: { ...a.ref } }, pending = fixture.memory.recall(query([mutable]));
    await gate.entered; mutable.ref.id = b.ref.id; mutable.owner = B.owner; mutable.version = 900; gate.release();
    expect((await pending).hits.map((hit) => hit.entry.text)).toEqual(["fixed"]);
  });

  it("reads the canonical version changed by another Runtime during the App decision", async () => {
    const writer = await setup(), entry = await writer.runtime.memory.write({ ...A, text: "before", origin: "person" });
    let calls = 0;
    const reader = await setup({ root: writer.root, beforeQuery: async () => {
      if (++calls === 1) await writer.runtime.memory.update(entry.ref, { text: "after" }, { expectedVersion: 1, operationId: "other-runtime-edit" });
    } });
    await expect(reader.memory.recall(query([reference(entry)]))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await writer.runtime.memory.get(entry.ref))?.text).toBe("after");
  });

  it("drops partial selections and redacts costs when a later exact read fails", async () => {
    const writer = await setup(), a = await writer.runtime.memory.write({ ...A, text: "first", origin: "person" });
    const b = await writer.runtime.memory.write({ ...B, text: "second", origin: "person" });
    const reader = await setup({ root: writer.root }), get = reader.host.storage.get.bind(reader.host.storage);
    reader.host.storage.get = async (request) => {
      if (request.id.includes(b.ref.id)) throw new Error("private storage failure");
      return get(request);
    };
    const result = await reader.memory.recall(query([reference(a), reference(b)]));
    expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { candidatesExposed: 1, recordsScanned: "unknown", bodyReads: "unknown", complete: false } });
    expect(JSON.stringify(result)).not.toContain("private storage failure");
  });

  it.each(["revoke", "change"] as const)("rejects %s after the exact read and before the recall returns", async (action) => {
    const fixture = await setup();
    const entry = await fixture.runtime.memory.write({ ...A, text: "selected", origin: "person" });
    const get = fixture.host.storage.get.bind(fixture.host.storage); let armed = true;
    fixture.host.storage.get = async (request) => {
      const result = await get(request);
      if (armed && request.kind.endsWith("~memories")) {
        armed = false;
        if (action === "revoke") fixture.revoke();
        else await fixture.runtime.memory.update(entry.ref, { text: "new version" }, { expectedVersion: 1, operationId: "change-before-use" });
      }
      return result;
    };
    await expect(fixture.memory.recall(query([reference(entry)]))).rejects.toMatchObject({ code: action === "revoke" ? "MEMORY_SCOPE_DENIED" : "STORAGE_CONFLICT" });
  });
});
