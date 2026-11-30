import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

/*
 * 观察读（`observations`）在同一个 SQLite 引擎上对**所有种类**都成立：一次捕获、正文从同一份字节认证、
 * 跨查询的认证证明有界（LRU），写只让写到的那一条失效（B-22）。
 */
const APP = { appId: "indexed.test", appVersion: "1.0.0" };
const KINDS = ["indexed.test~memories", "indexed.test~memory-candidates"] as const;
const runtimes = new Set<Runtime>();
const fresh = () => mkdtempSync(join(tmpdir(), "prologue-indexed-synthetic-"));
const bytes = (text: string) => new TextEncoder().encode(text);
async function opened(root = fresh()) {
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: APP, host });
  runtimes.add(runtime);
  return { host, runtime, root };
}
async function put(host: ReturnType<typeof createNodeHost>, id: string, text: string, kind: string = KINDS[0]) {
  return host.storage.commit({ kind, id, expectedVersion: 0, metadata: { label: "original" }, secureBody: bytes(text) });
}
afterEach(async () => {
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
});

it("NodeHost closeStorage ends only storage, is idempotent, and other Host services keep working", async () => {
  const f = await opened(); await put(f.host, "A", "original"); await f.runtime.shutdown(); runtimes.delete(f.runtime);
  expect((await f.host.storage.get({ kind: KINDS[0], id: "A" }))?.version).toBe(1);
  await Promise.all([f.host.closeStorage(), f.host.closeStorage()]); await f.host.closeStorage();
  await expect(f.host.storage.get({ kind: KINDS[0], id: "A" })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
  expect((await f.host.readClock()).wallTimeMs).toBeGreaterThan(0);
  const reopened = createNodeHost({ storageRoot: f.root });
  expect((await reopened.storage.get({ kind: KINDS[0], id: "A" }))?.version).toBe(1);
});

describe("observation reads over the one SQLite engine", () => {
  it("every kind has observation pages, bounded and keyset-continued", async () => {
    const { host } = await opened();
    await put(host, "a", "short", "app-index"); await put(host, "b", "cross-page-".repeat(2000), "app-index");
    const page = await host.storage.list({ kind: "app-index", limit: 1 });
    expect(page.records.map(row => row.id)).toEqual(["a"]); expect(page.cost).toMatchObject({ scanned: 1, metadataReads: 1, directoryTraversal: "bounded" });
    expect((await host.storage.list({ kind: "app-index", limit: 1, cursor: page.cursor! })).records.map(row => row.id)).toEqual(["b"]);
    expect(new TextDecoder().decode(await host.storage.readSecure({ kind: "app-index", id: "b" }))).toBe("cross-page-".repeat(2000));
    expect(host.storage.observations!("app-index")).toBeDefined();
  });

  it("observation refresh preserves requested order and the first issued duplicate identity", async () => {
    const { host } = await opened(); await put(host, "a", "body-a"); await put(host, "b", "body-b");
    const captured = await host.storage.observations!(KINDS[0])!.capture(["a", "b", "a", "absent"]);
    expect(captured.records[2]).not.toBe(captured.records[0]);
    const refreshed = await captured.refresh(["b", "a", "a", "absent"]);
    expect(refreshed.ids).toEqual(["b", "a", "a", "absent"]);
    expect(refreshed.records[0]).toBe(captured.records[1]);
    expect(refreshed.records[1]).toBe(captured.records[0]);
    expect(refreshed.records[2]).toBe(captured.records[0]);
    expect(refreshed.records[3]).toBeUndefined();
    expect(new TextDecoder().decode(refreshed.readSecure("a"))).toBe("body-a");
    expect(new TextDecoder().decode(refreshed.readSecure("b"))).toBe("body-b");
    await expect(refreshed.refresh(["unissued"])).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    expect((await refreshed.refresh(["a"])).records[0]).toBe(captured.records[0]);
  });

  it("prefix observation pages keep exact BINARY bounds and same-range continuation", async () => {
    const { host } = await opened();
    const ids = ["owner.A.case.v1", "owner.alice-.outside.v1", "owner.alice.first.v1", "owner.alice.child.second.v1",
      "owner.alice.last.v1", "owner.alice2.outside.v1", "owner.alice_.outside.v1", "owner.a_b.literal.v1"];
    for (const id of ids) await put(host, id, id);
    const reader = host.storage.observations!(KINDS[0])!;
    const first = await reader.pagePrefix!({ prefix: "owner.alice.", limit: 2 });
    expect(first.observation.ids).toEqual(["owner.alice.child.second.v1", "owner.alice.first.v1"]);
    expect(first.cost).toMatchObject({ scanned: 2, metadataReads: 2, directoryTraversal: "bounded" });
    expect(first.cursor).toBeTypeOf("string");
    const second = await reader.pagePrefix!({ prefix: "owner.alice.", limit: 2, cursor: first.cursor! });
    expect(second.observation.ids).toEqual(["owner.alice.last.v1"]);
    expect(second.cursor).toBeUndefined();
    expect(second.cost.scanned).toBe(1);
    expect((await reader.pagePrefix!({ prefix: "owner.a_b.", limit: 10 })).observation.ids).toEqual(["owner.a_b.literal.v1"]);
    expect((await reader.pagePrefix!({ prefix: "owner.ALICE.", limit: 10 })).observation.ids).toEqual([]);
    await expect(first.observation.refresh(["owner.alice2.outside.v1"])).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
  });

  it("only successful authentication yields an opaque cross-query proof, never warm plaintext", async () => {
    const { host } = await opened(); await put(host, "a", "retained-private");
    const reader = host.storage.observations!(KINDS[0])!;
    const page = () => reader.pagePrefix!({ prefix: "a", limit: 1, retainAuthentication: true });
    const observed = (await page()).observation;
    const cold = observed.readAuthenticatedMany!([{ id: "a", proof: {} }]);
    expect(new TextDecoder().decode(cold[0]!.body)).toBe("retained-private");
    const proof = cold[0]!.proof!; expect(Object.keys(proof)).toEqual([]); cold[0]!.body!.fill(0);
    const warm = (await page()).observation.readAuthenticatedMany!([{ id: "a", proof }]);
    expect(warm).toEqual([{ proof }]); expect(JSON.stringify(warm)).not.toContain("retained-private");
    // A caller-created lookalike token cannot suppress authentication/body decoding.
    const forged = (await page()).observation.readAuthenticatedMany!([{ id: "a", proof: { ...proof } }]);
    expect(new TextDecoder().decode(forged[0]!.body)).toBe("retained-private"); forged[0]!.body!.fill(0);
    const ordinary = (await reader.page({ limit: 1 })).observation;
    expect(ordinary.readAuthenticatedMany).toBeUndefined();
    const plain = ordinary.readSecure("a"); expect(new TextDecoder().decode(plain)).toBe("retained-private"); plain.fill(0);
  });

  it("authenticated proofs are bounded by entries and serialized bytes, with zero disabling reuse", async () => {
    for (const observationCache of [{ maxEntries: 1, maxBytes: 4096 }, { maxEntries: 10, maxBytes: 1 }, { maxEntries: 0, maxBytes: 4096 }]) {
      const root = fresh(), host = createNodeHost({ storageRoot: root, observationCache });
      const runtime = await createRuntime({ app: APP, host }); runtimes.add(runtime);
      try {
        await put(host, "a", "private-a"); await put(host, "b", "private-b");
        const reader = host.storage.observations!(KINDS[0])!;
        const read = async (id: string, proof?: object) => {
          const observed = (await reader.pagePrefix!({ prefix: id, limit: 1, retainAuthentication: true })).observation;
          if (observationCache.maxEntries === 0) { expect(observed.readAuthenticatedMany).toBeUndefined(); return { body: observed.readSecure(id) }; }
          return observed.readAuthenticatedMany!([{ id, ...(proof === undefined ? {} : { proof }) }])[0]!;
        };
        const a = await read("a"), b = await read("b"); a.body!.fill(0); b.body!.fill(0);
        const again = await read("a", "proof" in a ? a.proof : undefined);
        expect(new TextDecoder().decode(again.body)).toBe("private-a"); again.body!.fill(0);
        if (observationCache.maxBytes === 1) expect(again).not.toHaveProperty("proof");
      } finally { await runtime.shutdown(); await host.closeStorage(); }
    }
  });

  it("authenticated observation cache evicts least-recently-used entry (LRU) instead of FIFO", async () => {
    const root = fresh();
    const host = createNodeHost({
      storageRoot: root,
      observationCache: { maxEntries: 2, maxBytes: 16_384 },
    });
    const runtime = await createRuntime({ app: APP, host });
    runtimes.add(runtime);
    try {
      await put(host, "a", "private-a");
      await put(host, "b", "private-b");
      await put(host, "c", "private-c");
      const reader = host.storage.observations!(KINDS[0])!;
      const read = async (id: string, proof?: object) => {
        const observed = (await reader.pagePrefix!({ prefix: id, limit: 1, retainAuthentication: true })).observation;
        return observed.readAuthenticatedMany!([{ id, ...(proof === undefined ? {} : { proof }) }])[0]!;
      };
      // Populate cache with [a, b].
      const coldA = await read("a");
      const proofA = coldA.proof!;
      coldA.body!.fill(0);
      const coldB = await read("b");
      const proofB = coldB.proof!;
      coldB.body!.fill(0);
      // Access "a" with its proof -> warm hit promotes "a" to tail ([b, a]).
      const warmA = await read("a", proofA);
      expect(warmA).toEqual({ proof: proofA });
      // Load "c" -> capacity 2 evicts LRU head "b" (NOT "a"), leaving [a, c].
      const coldC = await read("c");
      coldC.body!.fill(0);
      // "a" must still be a warm hit (no body re-decoded).
      const stillWarmA = await read("a", proofA);
      expect(stillWarmA).toEqual({ proof: proofA });
      // "b" was evicted, so passing proofB must cold-read and return decoded body.
      const evictedB = await read("b", proofB);
      expect(new TextDecoder().decode(evictedB.body)).toBe("private-b");
      evictedB.body!.fill(0);
    } finally {
      await runtime.shutdown();
      await host.closeStorage();
    }
  });

  it("B-22: a write forgets only the record it wrote; every other proof stays warm", async () => {
    const { host } = await opened(); await put(host, "a", "private-a"); await put(host, "b", "private-b");
    const reader = host.storage.observations!(KINDS[0])!;
    const read = async (id: string, proof?: object) => {
      const observed = (await reader.pagePrefix!({ prefix: id, limit: 1, retainAuthentication: true })).observation;
      return observed.readAuthenticatedMany!([{ id, ...(proof === undefined ? {} : { proof }) }])[0]!;
    };
    const coldA = await read("a"), coldB = await read("b"); coldA.body!.fill(0); coldB.body!.fill(0);
    await host.storage.commit({ kind: KINDS[0], id: "a", expectedVersion: 1, metadata: {}, secureBody: bytes("next-a") });
    // The other record in the same store is still a warm hit: no body was decoded again.
    expect(await read("b", coldB.proof!)).toEqual({ proof: coldB.proof });
    // The written record re-authenticates its new bytes.
    const changed = await read("a", coldA.proof!);
    expect(new TextDecoder().decode(changed.body)).toBe("next-a"); changed.body!.fill(0);
  });

  it("proofs never cross Apps and a purged record has nothing to read", async () => {
    const { host } = await opened(); await put(host, "a", "first-private");
    const kind = "indexed.other~memories"; await put(host, "a", "other-private", kind);
    const observe = async (which: string) => (await host.storage.observations!(which)!.pagePrefix!({ prefix: "a", limit: 1, retainAuthentication: true })).observation;
    const cold = (await observe(KINDS[0])).readAuthenticatedMany!([{ id: "a" }])[0]!, proof = cold.proof!; cold.body!.fill(0);
    const foreign = (await observe(kind)).readAuthenticatedMany!([{ id: "a", proof }])[0]!;
    expect(new TextDecoder().decode(foreign.body)).toBe("other-private"); foreign.body!.fill(0);
    const before = await observe(KINDS[0]);
    await host.storage.remove({ kind: KINDS[0], id: "a", expectedVersion: 1 });
    await host.storage.purge({ kind: KINDS[0], id: "a" });
    const missing = await before.refresh(["a"]);
    expect(missing.records).toEqual([undefined]);
    expect(() => missing.readAuthenticatedMany!([{ id: "a", proof }])).toThrow(expect.objectContaining({ code: "STORAGE_NOT_FOUND" }));
  });
});
