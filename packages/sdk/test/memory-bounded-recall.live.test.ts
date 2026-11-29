import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type MemoryCallerContext, type MemoryPolicyConfig,
  type RecallQuery, type Runtime, type VectorBackend } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";

const A = { scope: "user" as const, owner: "alice" }, B = { scope: "project" as const, owner: "alpha" };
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
  matrix: { default: { actions: ["save", "read", "manage-read", "delete"], formation: [], read: { modes: ["task", "explicit"], algorithm: "keyword" } } } };
}
async function setup(options: { root?: string; policy?: MemoryPolicyConfig; queryAuthority?: false; vector?: VectorBackend;
  beforeQuery?: () => Promise<void>; beforeGrant?: () => Promise<void> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-bounded-recall-"));
  if (!roots.includes(root)) roots.push(root);
  const host = withoutObservations(createNodeHost({ storageRoot: root })), grants = { query: true, entries: true, visibleCost: true, denied: [] as string[] };
  const queryScopes: RecallQuery["scopes"][] = [], entryIds: string[] = [];
  const authority: MemoryAuthority = {
    defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
    async authorize(batch) {
      entryIds.push(...batch.map((one) => one.target.ref.id));
      await options.beforeGrant?.();
      return batch.every((one) => grants.entries && !grants.denied.includes(one.target.ref.id)
        && [A, B].some((identity) => identity.scope === one.target.scope && identity.owner === one.target.owner)
        && (one.context.purpose === "management" ? one.context.consumer === "person" : one.context.consumer === "agent" && one.action === "read"));
    },
    ...(options.queryAuthority === false ? {} : { async authorizeRecall(request) {
      queryScopes.push(request.scopes);
      await options.beforeQuery?.();
      return { allowed: grants.query && request.scopes.every((one) => [A, B].some((identity) => identity.scope === one.scope && identity.owner === one.owner)),
        ...(grants.visibleCost ? { storageCost: "visible" as const } : {}) };
    } } satisfies Pick<MemoryAuthority, "authorizeRecall">),
  };
  const runtime = await createRuntime({ app: { appId: "test.bounded-recall", appVersion: "0.1.0" }, host,
    config: { memory: options.policy ?? policy() }, memoryAuthority: authority,
    ...(options.vector === undefined ? {} : { vectorRecall: options.vector }) });
  runtimes.push(runtime);
  const task = (facts?: MemoryCallerContext["facts"]) => runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", ...(facts === undefined ? {} : { facts }) }).memory;
  return { runtime, host, root, grants, queryScopes, entryIds, task };
}
const query = (changes: Partial<RecallQuery> = {}): RecallQuery => ({ receiptId: "recall-1", scopes: [A], ...changes });
function barrier() {
  let enter!: () => void, release!: () => void;
  return { entered: new Promise<void>((resolve) => { enter = resolve; }), wait: new Promise<void>((resolve) => { release = resolve; }), enter, release };
}

describe("bounded public Runtime memory recall on real Node storage", () => {
  it("shares a record-slot ceiling across scopes and reports actual bounded page work", async () => {
    const { runtime, host, task } = await setup();
    for (let at = 0; at < 8; at += 1) await runtime.memory.write({ ...(at % 2 ? A : B), text: `fact ${at}`, origin: "person" });
    const list = host.storage.list.bind(host.storage), limits: (number | undefined)[] = [];
    host.storage.list = async (request) => { limits.push(request.limit); return list(request); };
    const result = await task().recall(query({ scopes: [A, B], limits: { maxScanned: 5 } }));
    expect(result).toMatchObject({ receiptId: "recall-1", policyVersion: 4, taxonomyVersion: 2, stopped: "scan-limit" });
    expect(result.cost).toMatchObject({ directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", recordsScanned: 5, complete: true });
    expect(result.cost.bodyReads).toBeGreaterThanOrEqual(result.hits.length * 2);
    expect(result.cost.metadataReads).toBeGreaterThanOrEqual(5);
    expect(limits).toEqual([5]);
    expect(result.hits.every((hit) => hit.entry.owner === A.owner)).toBe(true);
  });

  it("authorizes query before any scan, and missing query authority never falls back to hydrate", async () => {
    for (const missing of [true, false]) {
      const fixture = await setup({ ...(missing ? { queryAuthority: false as const } : {}) });
      await fixture.runtime.memory.write({ ...A, text: "private fact", origin: "person" });
      let reads = 0;
      const list = fixture.host.storage.list.bind(fixture.host.storage), get = fixture.host.storage.get.bind(fixture.host.storage);
      fixture.host.storage.list = async (request) => { reads += 1; return list(request); };
      fixture.host.storage.get = async (request) => { reads += 1; return get(request); };
      if (missing) expect(await fixture.task().recall(query())).toMatchObject({ outcome: "unavailable", hits: [] });
      else {
        fixture.grants.query = false;
        await expect(fixture.task().recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      }
      expect(reads).toBe(0);
    }
  });

  it("redacts physical counts while exposing only authorized candidates", async () => {
    const fixture = await setup();
    await fixture.runtime.memory.write({ ...A, text: "permitted", origin: "person" });
    const denied = await fixture.runtime.memory.write({ ...A, text: "private", origin: "person" });
    fixture.grants.denied.push(denied.ref.id); fixture.grants.visibleCost = false;
    const result = await fixture.task().recall(query());
    expect(result.hits.map((hit) => hit.entry.text)).toEqual(["permitted"]);
    expect(result.cost).toMatchObject({ recordsScanned: "unknown", directoryEntries: "unknown", directoryEnumerations: "unknown",
      metadataReads: "unknown", bodyReads: "unknown", candidatesExposed: 1, complete: true });
    expect(result.stopped).toBe("unknown");
    expect((await fixture.task().recall(query({ limits: { maxScanned: 1 } }))).stopped).toBe("unknown");
    expect(JSON.stringify(result)).not.toContain(denied.ref.id);
  });

  it("returns distinct skip and empty receipts, while explicit recall cannot be swallowed", async () => {
    const fixture = await setup(); let scans = 0;
    const list = fixture.host.storage.list.bind(fixture.host.storage);
    fixture.host.storage.list = async (request) => { scans += 1; return list(request); };
    expect(await fixture.task().recall(query({ skip: true }))).toMatchObject({ outcome: "skip", hits: [] });
    await expect(fixture.task().recall(query({ skip: true, readMode: "explicit" }))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(scans).toBe(0);
    expect(await fixture.task().recall(query())).toMatchObject({ outcome: "none", hits: [], stopped: "end" });
    expect(scans).toBe(1);
  });

  it("filters structured applicability before ranking, but natural-language task is a relevance hint", async () => {
    let seen: readonly string[] = [];
    const cfg = policy();
    const fixture = await setup({ policy: { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { modes: ["task"], algorithm: "vector" } } } },
      vector: (_query, entries) => { seen = entries.map((entry) => entry.text); return entries.map((entry) => ({ entry, score: 1, by: "vector" })); } });
    await fixture.runtime.memory.write({ ...A, text: "fits facts", origin: "person", meta: { appliesWhen: { plugins: ["coding"], goals: ["ship"], objectKinds: ["code"], task: "a natural-language hint, not exact input" } } });
    await fixture.runtime.memory.write({ ...A, text: "wrong plugin", origin: "person", meta: { appliesWhen: { plugins: ["mail"] } } });
    const result = await fixture.task({ plugins: ["coding"], goals: ["ship"], objectKinds: ["code"] }).recall(query({ text: "different wording" }));
    expect(seen).toEqual(["fits facts"]); expect(result.hits.map((hit) => hit.entry.text)).toEqual(seen);
    expect((await fixture.task().recall(query())).hits).toEqual([]);
  });

  it("ignores unrelated class ceilings, then enforces shared candidate/item/character limits", async () => {
    const cfg = policy();
    const fixture = await setup({ policy: { ...cfg, matrix: { ...cfg.matrix, rows: [
      { id: "habit-only", selector: { kinds: ["habit"] }, budgets: { maxScanned: 0 } },
    ] } } });
    await fixture.runtime.memory.write({ ...A, text: "alpha beta ".repeat(20), origin: "person" });
    await fixture.runtime.memory.write({ ...A, text: "alpha", origin: "person" });
    await fixture.runtime.memory.write({ ...A, text: "beta", origin: "person" });
    const result = await fixture.task().recall(query({ keywords: ["alpha", "beta"], filter: { kinds: ["fact"] }, limits: { maxChars: 5, maxItems: 1, maxCandidates: 3 } }));
    expect(result.outcome).toBe("ready"); expect(result.hits).toHaveLength(1);
    expect(result.hits[0]!.entry.text.length).toBeLessThanOrEqual(5);
    expect(result.cost.candidatesExposed).toBe(3);
    expect((await fixture.task().recall(query({ filter: { kinds: ["habit"] } }))).cost.recordsScanned).toBe(0);
  });

  it.each(["cancelled", "timeout"] as const)("closes %s while Host I/O is pending and drops the late page", async (reason) => {
    const writer = await setup(); const entry = await writer.runtime.memory.write({ ...A, text: "late body", origin: "person" });
    const reader = await setup({ root: writer.root }); const gate = barrier();
    const list = reader.host.storage.list.bind(reader.host.storage); let reads = 0;
    reader.host.storage.list = async (request) => { const page = await list(request); reads += 1; gate.enter(); await gate.wait; return page; };
    const controller = new AbortController();
    const pending = reader.task().recall(query({ signal: controller.signal, limits: { timeoutMs: reason === "timeout" ? 30 : 5000 } }));
    await gate.entered; if (reason === "cancelled") controller.abort();
    const result = await pending;
    expect(result).toMatchObject({ outcome: reason, hits: [], cost: { complete: false, candidatesExposed: 0, bodyReads: "unknown", recordsScanned: "unknown" } });
    gate.release(); await new Promise<void>((resolve) => setImmediate(resolve));
    expect(reads).toBe(1); expect(reader.entryIds).toEqual([]);
    expect(await reader.runtime.memory.get(entry.ref)).toBeUndefined();
  });

  it("fixes scopes and filters before asynchronous query authorization", async () => {
    const gate = barrier(); let entered = false;
    const fixture = await setup({ beforeQuery: async () => { if (!entered) { entered = true; gate.enter(); await gate.wait; } } });
    await fixture.runtime.memory.write({ ...A, text: "alice fact", origin: "person" });
    await fixture.runtime.memory.write({ ...B, text: "project fact", origin: "person" });
    const mutable = { receiptId: "fixed", scopes: [{ ...A }], filter: { kinds: ["fact"] } };
    const pending = fixture.task().recall(mutable); await gate.entered;
    mutable.scopes[0]!.owner = "outsider"; mutable.filter.kinds[0] = "habit"; gate.release();
    expect((await pending).hits.map((hit) => hit.entry.text)).toEqual(["alice fact"]);
    expect(fixture.queryScopes).toEqual([[A], [A]]);
  });

  it("rejects final query revocation and stale canonical versions after ranking", async () => {
    const gate = barrier(); let queries = 0;
    const fixture = await setup({ beforeQuery: async () => { queries += 1; if (queries === 2) { gate.enter(); await gate.wait; } } });
    const entry = await fixture.runtime.memory.write({ ...A, text: "before", origin: "person" });
    const pending = fixture.task().recall(query()); await gate.entered;
    await fixture.runtime.memory.update(entry.ref, { text: "after" }, { expectedVersion: 1, operationId: "edit-during-final-grant" });
    gate.release(); await expect(pending).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    fixture.grants.query = false;
    await expect(fixture.task().recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("does not expose forged ranker bodies and rejects unissued versions without fallback", async () => {
    const cfg = policy(); let corrupt = false;
    const fixture = await setup({ policy: { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { modes: ["task"], algorithm: "vector" } } } },
      vector: (_query, entries) => entries.map((entry) => ({ entry: { ...entry, text: "forged", version: entry.version + (corrupt ? 1 : 0) }, score: 1, by: "vector" })) });
    await fixture.runtime.memory.write({ ...A, text: "canonical", origin: "person" });
    expect((await fixture.task().recall(query())).hits.map((hit) => hit.entry.text)).toEqual(["canonical"]);
    corrupt = true;
    await expect(fixture.task().recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("returns failed with no partial body when a later Host page fails", async () => {
    const fixture = await setup();
    await fixture.runtime.memory.write({ ...A, text: "first scope body", origin: "person" });
    await fixture.runtime.memory.write({ ...B, text: "second scope body", origin: "person" });
    const list = fixture.host.storage.list.bind(fixture.host.storage); let scans = 0;
    fixture.host.storage.list = async (request) => { scans += 1; if (scans === 2) throw new Error("private host diagnostic"); return list(request); };
    const result = await fixture.task().recall(query({ scopes: [A, B] }));
    expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { complete: false, bodyReads: "unknown" } });
    expect(JSON.stringify(result)).not.toContain("private host diagnostic");
    expect(scans).toBe(2);
  });

  it("checks Host monotonic deadline after an await even before the real timer fires", async () => {
    const fixture = await setup();
    await fixture.runtime.memory.write({ ...A, text: "past deadline", origin: "person" });
    const clock = fixture.host.readClock.bind(fixture.host), list = fixture.host.storage.list.bind(fixture.host.storage); let shift = 0;
    fixture.host.readClock = async () => { const value = await clock(); return { ...value, monotonicMs: value.monotonicMs + shift }; };
    fixture.host.storage.list = async (request) => { const value = await list(request); shift = 10000; return value; };
    expect(await fixture.task().recall(query())).toMatchObject({ outcome: "timeout", hits: [], cost: { complete: false } });
  });

  it("rechecks the final scope grant and can revoke cost visibility without exposing its old decision", async () => {
    let fixture!: Awaited<ReturnType<typeof setup>>, calls = 0, revoke = false;
    fixture = await setup({ beforeQuery: async () => { calls += 1; if (calls % 2 === 0) {
      if (revoke) fixture.grants.query = false; else fixture.grants.visibleCost = false;
    } } });
    await fixture.runtime.memory.write({ ...A, text: "permitted", origin: "person" });
    expect((await fixture.task().recall(query())).cost.bodyReads).toBe("unknown");
    revoke = true;
    await expect(fixture.task().recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("does not add Host I/O after the final grant and lifecycle check", async () => {
    let finalGrant = false, clocksAfterFinalGrant = 0;
    const fixture = await setup({ beforeGrant: async () => {
      if (fixture.queryScopes.length === 2) finalGrant = true;
    } });
    const clock = fixture.host.readClock.bind(fixture.host);
    fixture.host.readClock = async () => ({ ...await clock(),
      wallTimeMs: finalGrant && ++clocksAfterFinalGrant >= 2 ? 2000 : 1000 });
    await fixture.runtime.memory.write({ ...A, text: "temporary fact", origin: "person", meta: { expiresAtMs: 1500 } });
    const result = await fixture.task().recall(query());
    expect(result.outcome).toBe("ready");
    expect(clocksAfterFinalGrant).toBe(1);
  });

  it.each(["failed", "cancelled", "timeout"] as const)("redacts physical cost on %s without waiting for another diagnostic grant", async (outcome) => {
    const cfg = policy(), gate = barrier(), controller = new AbortController();
    let fixture!: Awaited<ReturnType<typeof setup>>;
    fixture = await setup({ policy: { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { modes: ["task"], algorithm: "vector" } } } },
      beforeQuery: async () => {
        if (fixture.queryScopes.length === 2) { gate.enter(); await gate.wait; }
      },
      vector: (_query, entries) => {
        fixture.grants.visibleCost = false;
        if (outcome === "failed") throw new Error("ranking unavailable");
        return entries.map((entry) => ({ entry, score: 1, by: "vector" }));
      } });
    await fixture.runtime.memory.write({ ...A, text: "visible before failure", origin: "person" });
    const pending = fixture.task().recall(query({ signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 30 : 5000 } }));
    if (outcome !== "failed") { await gate.entered; if (outcome === "cancelled") controller.abort(); }
    const result = await pending;
    expect(result).toMatchObject({ outcome, hits: [], cost: { directoryEntries: "unknown", metadataReads: "unknown",
      recordsScanned: "unknown", bodyReads: "unknown", candidatesExposed: 1 } });
    expect(fixture.queryScopes).toHaveLength(outcome === "failed" ? 1 : 2);
    gate.release();
  });

  it.each(["cancelled", "timeout"] as const)("keeps %s active during the final batch grant", async (outcome) => {
    const gate = barrier(), controller = new AbortController();
    const fixture = await setup({ beforeGrant: async () => {
      if (fixture.queryScopes.length === 2) { gate.enter(); await gate.wait; }
    } });
    await fixture.runtime.memory.write({ ...A, text: "waiting for current grant", origin: "person" });
    const pending = fixture.task().recall(query({ signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 30 : 5000 } }));
    await gate.entered; if (outcome === "cancelled") controller.abort();
    expect(await pending).toMatchObject({ outcome, hits: [], cost: { recordsScanned: "unknown" } });
    gate.release();
  });
});

function vectorFallback(on: readonly ("unavailable" | "failed")[] = ["unavailable", "failed"]): MemoryPolicyConfig {
  const cfg = policy();
  return { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { ...cfg.matrix.default!.read,
    algorithm: "vector", fallback: { algorithm: "keyword", on } } } } };
}
describe("explicit vector fallback through public Runtime", () => {
  it("admits the missing backend only with explicit unavailable fallback, then reports its actual keyword hits", async () => {
    const f = await setup({ policy: vectorFallback() });
    const entry = await f.runtime.memory.write({ ...A, text: "amber convention", origin: "person" });
    const result = await f.task().recall(query({ text: "amber" }));
    expect(result).toMatchObject({ outcome: "ready", vectorised: false, cost: { recallerCalls: 0, recordsScanned: 1, complete: true } });
    expect(result.hits.map(one => [one.entry.ref, one.by])).toEqual([[entry.ref, "keyword"]]);
    expect(result.attempts).toEqual([{ algorithm: "vector", outcome: "unavailable", errorCode: "RUNTIME_MODULE_UNAVAILABLE" },
      { algorithm: "keyword", outcome: "ready", fallbackFrom: "vector" }]);
    expect((await f.task().recall(query({ references: [{ ...A, ref: entry.ref, version: entry.version }] }))).attempts).toEqual([]);
    expect((await f.task().recall(query({ skip: true }))).attempts).toEqual([]);
    const cfg = policy();
    for (const read of [{ algorithm: "vector" }, { algorithm: "vector", fallback: { algorithm: "keyword" as const, on: ["failed" as const] } }]) {
      await expect(setup({ policy: { ...cfg, matrix: { default: { ...cfg.matrix.default, read } } } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    }
  });

  it("preserves the installed vector call and only falls back for safe callback failures", async () => {
    let calls = 0;
    const f = await setup({ policy: vectorFallback(), vector: () => { calls++; throw new Error("private ranker error"); } });
    await f.runtime.memory.write({ ...A, text: "amber", origin: "person" });
    const result = await f.task().recall(query({ text: "amber" }));
    expect(result).toMatchObject({ outcome: "ready", vectorised: true, cost: { complete: false } });
    expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["vector", "failed"], ["keyword", "ready"]]);
    expect(result.hits[0]?.by).toBe("keyword"); expect(calls).toBe(1);
    expect(JSON.stringify(result)).not.toContain("private ranker error");
  });

  it.each(["host", "clock", "shape"] as const)("never uses fallback to hide a %s boundary failure", async fault => {
    let calls = 0;
    const f = await setup({ policy: vectorFallback(), vector: (_q, entries) => {
      calls++; return entries.map(entry => ({ entry: { ...entry, version: entry.version + 1 }, score: 1, by: "vector" }));
    } });
    await f.runtime.memory.write({ ...A, text: "amber", origin: "person" });
    if (fault === "host") f.host.storage.list = async () => { throw new Error("private I/O error"); };
    if (fault === "clock") {
      const clock = f.host.readClock.bind(f.host); let count = 0;
      f.host.readClock = async () => { const value = await clock(); return { ...value, monotonicMs: ++count > 1 ? NaN : value.monotonicMs }; };
    }
    const pending = f.task().recall(query({ text: "amber" }));
    if (fault === "shape") await expect(pending).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    else { const result = await pending; expect(result.hits).toEqual([]); expect(result.outcome).toBe("failed"); expect(result.attempts.some(one => one.fallbackFrom !== undefined)).toBe(false); }
    expect(calls).toBe(fault === "shape" ? 1 : 0);
  });
});
