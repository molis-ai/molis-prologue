import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, type MemoryEntry, type MemoryPolicyConfig, type Runtime,
  type MemoryRecaller, type MemoryRecallReader } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";

const owner = { scope: "user" as const, owner: "person" }, roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function policy(): MemoryPolicyConfig {
  return { version: 1, preset: "manual", taxonomy: { version: 1,
    scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
    kinds: { values: [{ id: "fact", label: "Fact" }], default: "fact" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
  }, budgets: { maxItems: 10, maxCandidates: 20, maxScanned: 100, maxChars: 1000, timeoutMs: 5000 },
  matrix: { default: { actions: ["save", "read", "manage-read", "delete"], formation: [],
    read: { modes: ["task", "explicit", "resident"], algorithm: "custom-query" } } } };
}
async function setup(recaller: MemoryRecaller, config = policy()) {
  const root = mkdtempSync(join(tmpdir(), "prologue-custom-recall-")); roots.push(root);
  const host = withoutObservations(createNodeHost({ storageRoot: root })), denied = new Set<string>();
  let queryAllowed = true, storage = 0;
  const runtime = await createRuntime({ app: { appId: "test.custom-recall", appVersion: "1.0.0" }, host,
    slots: { "memory-recaller": { impl: recaller } }, config: { memory: config }, memoryAuthority: {
      defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
      authorize: async requests => requests.every(request => !denied.has(request.target.ref.id)),
      authorizeRecall: async () => ({ allowed: queryAllowed }),
    } });
  runtimes.push(runtime);
  const get = host.storage.get.bind(host.storage), list = host.storage.list.bind(host.storage);
  host.storage.get = async request => { storage++; return get(request); };
  host.storage.list = async request => { storage++; return list(request); };
  return { runtime, host, denied, revokeQuery: () => { queryAllowed = false; }, storage: () => storage,
    reader: runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory,
    write: (text: string) => runtime.memory.write({ ...owner, text, origin: "person" }) };
}
const query = () => ({ receiptId: "custom-1", scopes: [owner], text: "tool preference" });
const hit = (entry: MemoryEntry) => ({ ref: entry.ref, version: entry.version, score: 1 });
function barrier() {
  let enter!: () => void, release!: () => void;
  return { entered: new Promise<void>(resolve => { enter = resolve; }), wait: new Promise<void>(resolve => { release = resolve; }), enter, release };
}

describe("custom memory recaller through Runtime and real Node storage", () => {
  it("only exposes authorized pages lazily and returns canonical references", async () => {
    let calls = 0, savedReader: MemoryRecallReader | undefined;
    const fixture = await setup({ algorithm: "custom-query", async recall({ reader, query: request }) {
      calls++; savedReader = reader;
      expect(Object.keys(request).sort()).toEqual(["readMode", "receiptId", "text"]);
      const page = await reader.next({ limit: 1 });
      expect(Object.keys(page).sort()).toEqual(["done", "entries"]);
      expect(page.entries.map(entry => entry.text)).toEqual(["visible"]);
      return { hits: page.entries.map(hit), usage: { inputTokens: 7, outputTokens: 2 } };
    } });
    const secret = await fixture.write("private"), visible = await fixture.write("visible");
    fixture.denied.add(secret.ref.id);
    const result = await fixture.reader.recall(query());
    expect(calls).toBe(1);
    expect(result.hits.map(one => [one.entry.ref, one.by])).toEqual([[visible.ref, "custom"]]);
    expect(result.cost).toMatchObject({ recallerCalls: 1, recallerUsage: { inputTokens: 7, outputTokens: 2 }, bodyReads: "unknown" });
    const before = fixture.storage();
    await expect(savedReader!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(fixture.storage()).toBe(before);
  });

  it("performs no storage read when the algorithm needs no candidates", async () => {
    const fixture = await setup({ algorithm: "custom-query", recall: async () => ({ hits: [] }) });
    await fixture.write("unneeded"); const before = fixture.storage();
    expect(await fixture.reader.recall(query())).toMatchObject({ outcome: "none", stopped: "algorithm-stop", cost: { recallerCalls: 1 } });
    expect(fixture.storage()).toBe(before);
  });

  it("does not call the plugin for skip or exact references", async () => {
    let calls = 0;
    const fixture = await setup({ algorithm: "custom-query", recall: async () => { calls++; throw new Error("must not execute"); } });
    const entry = await fixture.write("exact");
    expect(await fixture.reader.recall({ ...query(), skip: true })).toMatchObject({ outcome: "skip" });
    expect((await fixture.reader.recall({ receiptId: "exact", scopes: [owner], readMode: "resident",
      references: [{ ...owner, ref: entry.ref, version: entry.version }] })).hits[0]?.entry).toEqual(entry);
    expect(calls).toBe(0);
  });

  it("rejects fabricated references and replacement bodies", async () => {
    for (const replacement of [false, true]) {
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        const entry = (await reader.next({ limit: 1 })).entries[0]!;
        return { hits: [{ ...hit(entry), ...(replacement ? { text: "replacement" } : { ref: { ...entry.ref, id: "fabricated" } }) }] };
      } });
      await fixture.write("canonical");
      await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    }
  });

  it("requires query authority before calling the algorithm or reading storage", async () => {
    let calls = 0;
    const fixture = await setup({ algorithm: "custom-query", recall: async () => { calls++; return { hits: [] }; } });
    await fixture.write("private"); fixture.revokeQuery(); const before = fixture.storage();
    await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(calls).toBe(0); expect(fixture.storage()).toBe(before);
  });

  it.each(["cancelled", "timeout"] as const)("closes late plugin reads after %s", async outcome => {
    const gate = barrier(); let savedReader: MemoryRecallReader | undefined;
    const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      savedReader = reader; gate.enter(); await gate.wait; return { hits: [] };
    } });
    await fixture.write("late"); const before = fixture.storage(), controller = new AbortController();
    const pending = fixture.reader.recall({ ...query(), signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } });
    await gate.entered; if (outcome === "cancelled") controller.abort();
    expect(await pending).toMatchObject({ outcome, hits: [], cost: { recallerCalls: 1 } });
    await expect(savedReader!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    gate.release(); expect(fixture.storage()).toBe(before);
  });

  it("shares scan limits across concurrent pages and direct rereads", async () => {
    let empty = false;
    const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      const pages = await Promise.all([reader.next({ limit: 1 }), reader.next({ limit: 1 })]);
      const entries = pages.flatMap(page => page.entries);
      expect(entries).toHaveLength(2);
      expect(new Set(entries.map(entry => entry.ref.id)).size).toBe(2);
      expect(await reader.read({ ...owner, ref: entries[0]!.ref })).toBeUndefined();
      empty = (await reader.next({ limit: 1 })).entries.length === 0;
      return { hits: entries.map(hit) };
    } });
    for (const text of ["first", "second", "third"]) await fixture.write(text);
    const result = await fixture.reader.recall({ ...query(), limits: { maxScanned: 2 } });
    expect(result.hits).toHaveLength(2); expect(empty).toBe(true);
  });

  it("rechecks revocation after the plugin has returned its selected references", async () => {
    let fixture: Awaited<ReturnType<typeof setup>>;
    fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      const page = await reader.next({ limit: 1 });
      fixture.denied.add(page.entries[0]!.ref.id);
      return { hits: page.entries.map(hit) };
    } });
    await fixture.write("revoke");
    await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("rejects a version changed after the plugin read and before it returns", async () => {
    let fixture: Awaited<ReturnType<typeof setup>>;
    fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      const entry = (await reader.next({ limit: 1 })).entries[0]!;
      await fixture.runtime.memory.update(entry.ref, { text: "changed" }, { expectedVersion: entry.version, operationId: "edit-during-recall" });
      return { hits: [hit(entry)] };
    } });
    await fixture.write("old");
    await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  });

  it("requires an executable enabled slot and reports declaration-only as unavailable", async () => {
    const root = mkdtempSync(join(tmpdir(), "prologue-recaller-slot-")); roots.push(root);
    for (const descriptor of [{}, { implementation: "declared", version: "1" },
      { disabled: true, impl: { algorithm: "custom-query", recall: async () => ({ hits: [] }) } }]) {
      await expect(createRuntime({ app: { appId: "test.custom-slot", appVersion: "1.0.0" },
        host: withoutObservations(createNodeHost({ storageRoot: root })), config: { memory: policy() },
        slots: { "memory-recaller": descriptor } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    }
    const runtime = await createRuntime({ app: { appId: "test.custom-slot", appVersion: "1.0.0" },
      host: withoutObservations(createNodeHost({ storageRoot: root })), slots: { "memory-recaller": { implementation: "declared", version: "1" } } });
    runtimes.push(runtime);
    expect(runtime.assembly.slots["memory-recaller"].state).toBe("unavailable");
  });

  it("mixes different matrix algorithms without exposing native-only entries to the plugin", async () => {
    const cfg = policy();
    const config = { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds,
      values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
      matrix: { ...cfg.matrix, rows: [{ id: "native", selector: { kinds: ["habit"] }, read: { algorithm: "keyword" } }] } };
    const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      const page = await reader.next({ limit: 10 });
      expect(page.entries.map(entry => entry.text)).toEqual(["custom only"]);
      return { hits: page.entries.map(hit) };
    } }, config);
    await fixture.write("custom only");
    await fixture.runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
    const result = await fixture.reader.recall(query());
    expect(result.hits.map(one => one.by)).toEqual(["custom", "keyword"]);
  });

  it("keeps another algorithm's reference and version private without swallowing its native result", async () => {
    const cfg = policy();
    const config = { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds,
      values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
      matrix: { ...cfg.matrix, rows: [{ id: "native", selector: { kinds: ["habit"] }, read: { algorithm: "keyword" } }] } };
    let target: MemoryEntry, version = 1;
    const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      expect(await reader.read({ ...owner, ref: target.ref, version })).toBeUndefined();
      return { hits: [] };
    } }, config);
    target = await fixture.runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
    for (version of [target.version, target.version + 1]) {
      const result = await fixture.reader.recall(query());
      expect(result.hits.map(one => [one.entry.ref, one.by])).toEqual([[target.ref, "keyword"]]);
    }
  });

  it("still rejects a version mismatch for a reference issued to this algorithm", async () => {
    let target: MemoryEntry;
    const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      await reader.read({ ...owner, ref: target.ref, version: target.version + 1 });
      return { hits: [] };
    } });
    target = await fixture.write("current");
    await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  });

  it("closes a failed algorithm's reader without falling back or treating unknown usage as zero", async () => {
    let savedReader: MemoryRecallReader | undefined;
    const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
      savedReader = reader;
      await reader.next({ limit: 1 });
      throw new Error("algorithm failed");
    } });
    await fixture.write("tool preference");
    const result = await fixture.reader.recall(query());
    expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { recallerCalls: 1 } });
    expect(result.cost.recallerUsage).toBeUndefined();
    const before = fixture.storage();
    await expect(savedReader!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(fixture.storage()).toBe(before);
  });
});

const fallbackPolicy = (on: readonly ("failed" | "unavailable")[] = ["failed"]): MemoryPolicyConfig => {
  const cfg = policy();
  return { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { ...cfg.matrix.default!.read,
    fallback: { algorithm: "keyword", on } } } } };
};

describe("explicit custom to keyword fallback on the same bounded reader", () => {
  it("keeps the consumed page, remaining cursor, costs, and permanently closes the old port", async () => {
    let old: MemoryRecallReader | undefined;
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      old = reader; await reader.next({ limit: 1 }); throw new Error("ordinary callback failure");
    } }, fallbackPolicy());
    for (const text of ["tool preference one", "tool preference two", "tool preference outside"]) await f.write(text);
    const pages: (number | undefined)[] = [], list = f.host.storage.list.bind(f.host.storage);
    f.host.storage.list = async request => { pages.push(request.limit); return list(request); };
    const result = await f.reader.recall({ ...query(), limits: { maxScanned: 2, maxCandidates: 2 } });
    expect(result.hits).toHaveLength(2);
    expect(result.hits.every(one => one.by === "keyword" && one.algorithm === undefined)).toBe(true);
    expect(result.attempts).toEqual([{ algorithm: "custom-query", outcome: "failed", errorCode: "MEMORY_RECALL_FAILED" },
      { algorithm: "keyword", fallbackFrom: "custom-query", outcome: "ready" }]);
    expect(result.cost).toMatchObject({ recallerCalls: 1, candidatesExposed: 2, complete: false });
    expect(result.cost.recallerUsage).toBeUndefined();
    expect(pages).toEqual([1, 1]);
    const before = f.storage();
    await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(old!.read({ ...owner, ref: result.hits[0]!.entry.ref })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(f.storage()).toBe(before);
  });

  it("does not fallback for normal empty results or a reason excluded by the recipe", async () => {
    for (const failure of [false, true]) {
      const f = await setup({ algorithm: "custom-query", async recall() {
        if (failure) throw new Error("ordinary failure"); return { hits: [] };
      } }, fallbackPolicy(["unavailable"]));
      await f.write("tool preference");
      const result = await f.reader.recall(query());
      expect(result.outcome).toBe(failure ? "failed" : "none");
      expect(result.hits).toEqual([]); expect(result.attempts).toHaveLength(1);
    }
  });

  it.each(["failed", "unavailable"] as const)("allows an installed callback's safely ended %s", async reason => {
    const f = await setup({ algorithm: "custom-query", async recall() {
      if (reason === "unavailable") throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Synthetic backend unavailable.");
      throw new Error("ordinary failure");
    } }, fallbackPolicy([reason]));
    await f.write("tool preference");
    const result = await f.reader.recall(query());
    expect(result).toMatchObject({ outcome: "ready", cost: { recallerCalls: 1, complete: false } });
    expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["custom-query", reason], ["keyword", "ready"]]);
  });

  it("retains each class's own algorithm and refuses a partial result when one class denies fallback", async () => {
    for (const allowed of [true, false]) {
      const cfg = fallbackPolicy();
      const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
        await reader.next({ limit: 10 }); throw new Error("ordinary failure");
      } }, { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds, values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
        matrix: { ...cfg.matrix, rows: [{ id: "native", selector: { kinds: ["habit"] }, read: { algorithm: "keyword", fallback: false } },
          ...(allowed ? [] : [{ id: "veto", selector: { kinds: ["fact"] }, read: { fallback: false as const } }])] } });
      await f.write("tool preference custom");
      await f.runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
      const result = await f.reader.recall(query());
      expect(result.outcome).toBe(allowed ? "ready" : "failed");
      expect(result.hits.map(one => one.entry.text).sort()).toEqual(allowed ? ["tool preference custom", "tool preference native"] : []);
      if (allowed) expect(result.attempts.filter(one => one.algorithm === "keyword")).toEqual([
        { algorithm: "keyword", fallbackFrom: "custom-query", outcome: "ready" }, { algorithm: "keyword", outcome: "ready" }]);
    }
  });

  it.each(["revoke", "change", "delete"] as const)("keeps the final %s gate after a callback failure", async change => {
    const gate = barrier(); let issued: MemoryEntry | undefined;
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      issued = (await reader.next({ limit: 1 })).entries[0]!; gate.enter(); await gate.wait; throw new Error("ordinary failure");
    } }, fallbackPolicy());
    await f.write("tool preference");
    const pending = f.reader.recall(query()); await gate.entered;
    if (change === "revoke") f.denied.add(issued!.ref.id);
    else if (change === "change") await f.runtime.memory.update(issued!.ref, { text: "changed" }, { expectedVersion: issued!.version, operationId: "fallback-change" });
    else await f.runtime.memory.remove(issued!.ref, { expectedVersion: issued!.version, operationId: "fallback-delete" });
    gate.release();
    await expect(pending).rejects.toMatchObject({ code: change === "revoke" ? "MEMORY_SCOPE_DENIED" : "STORAGE_CONFLICT" });
  });

  it.each(["cancelled", "timeout"] as const)("does not reopen the shared window after %s", async outcome => {
    const gate = barrier(); let old: MemoryRecallReader | undefined;
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      old = reader; await reader.next({ limit: 1 }); gate.enter(); await gate.wait; throw new Error("late ordinary failure");
    } }, fallbackPolicy());
    await f.write("tool preference");
    const controller = new AbortController(), pending = f.reader.recall({ ...query(), signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } });
    await gate.entered; if (outcome === "cancelled") controller.abort();
    const result = await pending; expect(result).toMatchObject({ outcome, hits: [] });
    expect(result.attempts).toHaveLength(1);
    const before = f.storage(); gate.release();
    await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(f.storage()).toBe(before);
  });

  it("does not let a swallowed reader failure become a recoverable callback failure", async () => {
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      try { await reader.next({ limit: 1 }); } catch { /* the SDK retains this failed read */ }
      throw new Error("ordinary replacement error");
    } }, fallbackPolicy());
    await f.write("tool preference");
    f.host.storage.list = async () => { throw createPrologueError("HOST_RESPONSE_INVALID", "Synthetic storage failure."); };
    const result = await f.reader.recall(query());
    expect(result).toMatchObject({ outcome: "failed", hits: [], errorCode: "HOST_RESPONSE_INVALID", cost: { recallerCalls: 1, complete: false } });
    expect(result.attempts).toHaveLength(1);
  });

  it("does not start fallback while a controlled reader operation is still pending", async () => {
    const gate = barrier(); let request: Promise<unknown> | undefined;
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      request = reader.next({ limit: 1 }); void request.catch(() => undefined);
      await gate.entered; throw new Error("ordinary failure while pending");
    } }, fallbackPolicy());
    await f.write("tool preference");
    const list = f.host.storage.list.bind(f.host.storage); let reads = 0;
    f.host.storage.list = async r => { reads++; const page = await list(r); gate.enter(); await gate.wait; return page; };
    await expect(f.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(reads).toBe(1); gate.release(); await request!.catch(() => undefined);
    expect(reads).toBe(1);
  });

  it("still rejects fabricated results and version violations with fallback enabled", async () => {
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      const entry = (await reader.next({ limit: 1 })).entries[0]!;
      return { hits: [{ ...hit(entry), ref: { ...entry.ref, id: "fabricated" } }] };
    } }, fallbackPolicy());
    await f.write("tool preference");
    await expect(f.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });
});

it("keeps an unconfigured immediate callback failure at zero additional storage reads", async () => {
  const f = await setup({ algorithm: "custom-query", async recall() { throw new Error("ordinary failure before reading"); } });
  await f.write("tool preference"); const before = f.storage();
  const result = await f.reader.recall(query());
  expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { recallerCalls: 1, candidatesExposed: 0 } });
  expect(result.attempts).toHaveLength(1); expect(f.storage()).toBe(before);
});

it.each(["reference", "page-getter"] as const)("retains a swallowed synchronous %s boundary error", async boundary => {
  const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
    try {
      if (boundary === "reference") {
        const cyclic = { ...owner, ref: {} }; Object.assign(cyclic.ref, { cycle: cyclic });
        await reader.read(cyclic as never);
      } else await reader.next({ get limit(): number { throw new Error("synthetic getter failure"); } });
    } catch { /* cannot erase SDK input-boundary failures */ }
    throw new Error("ordinary replacement failure");
  } }, fallbackPolicy());
  await f.write("tool preference"); const before = f.storage();
  const pending = f.reader.recall(query());
  if (boundary === "reference") await expect(pending).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  else expect(await pending).toMatchObject({ outcome: "failed", hits: [] });
  expect(f.storage()).toBe(before);
});

it("preserves successful custom physical-completeness semantics when usage is not reported", async () => {
  const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
    return { hits: (await reader.next({ limit: 1 })).entries.map(hit) };
  } });
  await f.write("tool preference");
  const result = await f.reader.recall(query());
  expect(result).toMatchObject({ outcome: "ready", cost: { complete: true, recallerCalls: 1 } });
  expect(result.cost.recallerUsage).toBeUndefined();
});

it("can complete an explicitly permitted fallback over an empty candidate domain", async () => {
  const f = await setup({ algorithm: "custom-query", async recall() { throw new Error("ordinary failure"); } }, fallbackPolicy());
  const result = await f.reader.recall(query());
  expect(result).toMatchObject({ outcome: "none", hits: [], cost: { recallerCalls: 1, complete: false } });
  expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["custom-query", "failed"], ["keyword", "none"]]);
});

it("keeps known custom usage while another class falls back from vector", async () => {
  const cfg = policy(), root = mkdtempSync(join(tmpdir(), "prologue-mixed-fallback-")); roots.push(root);
  const runtime = await createRuntime({ app: { appId: "test.mixed-fallback", appVersion: "1.0.0" },
    host: withoutObservations(createNodeHost({ storageRoot: root })), config: { memory: { ...cfg,
      taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds, values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
      matrix: { ...cfg.matrix, rows: [{ id: "vector", selector: { kinds: ["habit"] },
        read: { algorithm: "vector", fallback: { algorithm: "keyword", on: ["failed"] } } }] } } },
    vectorRecall: () => { throw new Error("ordinary vector failure"); },
    slots: { "memory-recaller": { impl: { algorithm: "custom-query", async recall({ reader }) {
      const page = await reader.next({ limit: 10 }); return { hits: page.entries.map(hit), usage: { inputTokens: 9, outputTokens: 2 } };
    } } } }, memoryAuthority: { defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
      authorize: async () => true, authorizeRecall: async () => ({ allowed: true, storageCost: "visible" }) } });
  runtimes.push(runtime);
  await runtime.memory.write({ ...owner, text: "tool preference custom", origin: "person" });
  await runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
  const result = await runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory.recall(query());
  expect(result.hits.map(one => one.by)).toEqual(["custom", "keyword"]);
  expect(result.cost).toMatchObject({ recallerCalls: 1, recallerUsage: { inputTokens: 9, outputTokens: 2 }, recordsScanned: 2, complete: false });
  expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["custom-query", "ready"], ["vector", "failed"], ["keyword", "ready"]]);
});

it("does not use fallback to pretend an unknown or disabled custom slot was installed", async () => {
  let calls = 0;
  for (const descriptor of [{}, { implementation: "declared", version: "1" },
    { disabled: true, impl: { algorithm: "custom-query", recall: async () => { calls++; return { hits: [] }; } } }]) {
    const root = mkdtempSync(join(tmpdir(), "prologue-fallback-slot-")); roots.push(root);
    await expect(createRuntime({ app: { appId: "test.fallback-slot", appVersion: "1.0.0" },
      host: withoutObservations(createNodeHost({ storageRoot: root })), config: { memory: fallbackPolicy(["failed", "unavailable"]) },
      slots: { "memory-recaller": descriptor } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  }
  expect(calls).toBe(0);
});

it("freezes explicit fallback reasons against mutation of the App's configuration object", async () => {
  const on: ("failed" | "unavailable")[] = ["failed"], cfg = fallbackPolicy(on);
  const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
    await reader.next({ limit: 1 }); on.splice(0, 1, "unavailable"); throw new Error("ordinary failure");
  } }, cfg);
  await f.write("tool preference");
  expect((await f.reader.recall(query())).hits.map(one => one.by)).toEqual(["keyword"]);
  expect(on).toEqual(["unavailable"]);
});

it("rechecks the query grant before any fallback scan after an asynchronous callback", async () => {
  const gate = barrier();
  const f = await setup({ algorithm: "custom-query", async recall() {
    gate.enter(); await gate.wait; throw new Error("ordinary failure without reads");
  } }, fallbackPolicy());
  await f.write("tool preference"); const before = f.storage();
  const pending = f.reader.recall(query()); await gate.entered; f.revokeQuery(); gate.release();
  await expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  expect(f.storage()).toBe(before);
});

it.each(["false-veto", "empty-intersection"] as const)("does no fallback I/O when effective recipe is closed by %s", async mode => {
  const cfg = policy(), f = await setup({ algorithm: "custom-query", async recall() { throw new Error("ordinary failure before reading"); } },
    { ...cfg, matrix: { ...cfg.matrix, rows: [
      { id: "allow", selector: { kinds: ["fact"] }, read: { fallback: { algorithm: "keyword", on: ["failed"] } } },
      { id: "veto", selector: {}, read: { fallback: mode === "false-veto" ? false : { algorithm: "keyword", on: ["unavailable"] } } },
    ] } });
  await f.write("tool preference"); const before = f.storage();
  const result = await f.reader.recall(query());
  expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { candidatesExposed: 0 } });
  expect(f.storage()).toBe(before);
});

it.each(["narrow", "wide-prefix", "wide-prefix-limit"] as const)("uses conservative scan permission without losing the %s contract", async mode => {
  const cfg = fallbackPolicy(); let target: MemoryEntry;
  const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
    await reader.read({ ...owner, ref: target.ref, version: target.version });
    throw new Error("ordinary failure after an authorized prefix");
  } }, { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds,
    values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }, { id: "native", label: "Native" }] } },
    matrix: { ...cfg.matrix, rows: [
      { id: "other-custom-class", selector: { kinds: ["habit"] }, read: { fallback: false } },
      { id: "native-class", selector: { kinds: ["native"] }, read: { algorithm: "keyword", fallback: false } },
    ] } });
  target = await f.write("tool preference prefix");
  const later = await f.write("tool preference later");
  await f.runtime.memory.write({ ...owner, text: "tool preference prohibited class", origin: "person", meta: { kind: "habit" } });
  await f.runtime.memory.write({ ...owner, text: "tool preference native undiscovered", origin: "person", meta: { kind: "native" } });
  const list = f.host.storage.list.bind(f.host.storage); let scans = 0;
  f.host.storage.list = async request => { scans++; return list(request); };
  const result = await f.reader.recall({ ...query(), ...(mode === "narrow" ? { filter: { kinds: ["fact"] } } : mode === "wide-prefix-limit" ? { limits: { maxScanned: 1 } } : {}) });
  expect(result.outcome).toBe("ready");
  expect(result.hits.every(one => one.by === "keyword")).toBe(true);
  if (mode === "narrow") {
    expect(result.hits.map(one => one.entry.ref.id).sort()).toEqual([target.ref.id, later.ref.id].sort());
    expect(scans).toBeGreaterThan(0);
  } else {
    expect(result.hits.map(one => one.entry.ref.id)).toEqual([target.ref.id]);
    expect(result.stopped).toBe("algorithm-stop");
    expect(scans).toBe(0); // canonical fixed-identity rechecks remain permitted and required.
    expect(result.attempts).toHaveLength(2);
  }
});
