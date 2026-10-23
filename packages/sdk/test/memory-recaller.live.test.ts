import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryEntry, type MemoryPolicyConfig, type Runtime,
  type MemoryRecaller, type MemoryRecallReader } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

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
  const host = createNodeHost({ storageRoot: root }), denied = new Set<string>();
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
        host: createNodeHost({ storageRoot: root }), config: { memory: policy() },
        slots: { "memory-recaller": descriptor } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    }
    const runtime = await createRuntime({ app: { appId: "test.custom-slot", appVersion: "1.0.0" },
      host: createNodeHost({ storageRoot: root }), slots: { "memory-recaller": { implementation: "declared", version: "1" } } });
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
