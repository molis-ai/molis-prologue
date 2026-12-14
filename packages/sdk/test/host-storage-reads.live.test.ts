import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { type RegistryScope } from "../src/runtime/core/index.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, beforeEach } from "vitest";
import { createNodeHost } from "../src/node.js";
import { MemoryStorage } from "../src/testing/api/index.js";
import { decodeMetadata, isPlainRecord, type HostStorage } from "../src/host/core/index.js";
import { type Runtime, type PrologueError } from "../src/index.js";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  createRegistryStore, registryRecordId, findIdempotent, runIdempotent, ScopedStorage,
} from "../src/runtime/core/index.js";

describe("host-storage-pagination", () => {
  const roots: string[] = [];
  function temporary(): string {
    const root = mkdtempSync(join(tmpdir(), "prologue-storage-page-"));
    roots.push(root);
    return root;
  }
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

  async function seed(store: HostStorage, ids: readonly string[]): Promise<void> {
    for (const id of ids) await store.commit({ kind: "notes", id, expectedVersion: 0, metadata: {} });
  }

  describe("Host keyset continuation", () => {
    for (const mode of ["node", "memory"] as const) {
      it(`${mode}: deleting the consumed last record does not restart the list`, async () => {
        const store = mode === "node" ? createNodeHost({ storageRoot: temporary() }).storage : new MemoryStorage();
        await seed(store, ["d", "b", "a", "c"]);
        const first = await store.list({ kind: "notes", limit: 2 });
        expect(first.records.map((r) => r.id)).toEqual(["a", "b"]);
        expect(first.cursor).toBeDefined();
        await store.remove({ kind: "notes", id: "b", expectedVersion: 1 });
        await store.purge({ kind: "notes", id: "b" });
        await seed(store, ["aa", "bb"]);
        const next = await store.list({ kind: "notes", limit: 2, cursor: first.cursor! });
        expect(next.records.map((r) => r.id)).toEqual(["bb", "c"]);
        const final = await store.list({ kind: "notes", limit: 2, cursor: next.cursor! });
        expect(final.records.map((r) => r.id)).toEqual(["d"]);
        expect(final.cursor).toBeUndefined();
      });
    }

    it("Node: the cursor is a plain continuation that survives a fresh Host; a malformed one is refused", async () => {
      const root = temporary();
      const store = createNodeHost({ storageRoot: root }).storage;
      await seed(store, ["record-a", "record-b", "record-c"]);
      const first = await store.list({ kind: "notes", limit: 1 });
      const token: string = JSON.parse(JSON.stringify(first.cursor));
      expect(token).not.toContain(root);
      const reopened = createNodeHost({ storageRoot: root }).storage;
      expect((await reopened.list({ kind: "notes", limit: 1, cursor: token })).records.map((r) => r.id)).toEqual(["record-b"]);
      await expect(reopened.list({ kind: "notes", cursor: "../escape" })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
      expect((await store.list({ kind: "notes", limit: 1 })).cost).toEqual({ scanned: 1, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", metadataReads: 1 });
    });
  });
});

describe("host-indexed-storage", () => {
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
    const runtime = await openForInspection({ app: APP, host });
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
        const runtime = await openForInspection({ app: APP, host }); runtimes.add(runtime);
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
      const runtime = await openForInspection({ app: APP, host });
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
});

describe("storage-metadata", () => {
  /**
   * 存储记录的 `metadata` 读出来要核形状（Q6）：形状不对是**明确的损坏**（`STORAGE_RECONCILE_REQUIRED`），
   * 不是「读出一份缺字段的东西接着用」。
   *
   * 真 Node Host、真落盘：记录是真写到临时目录里再被写坏的。守卫只核读者要解引用的字段——
   * 旧记录缺后来才加的字段、多出来的字段，都不是损坏，下面第一组就是证明这一点。
   */

  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const RECONCILE = "STORAGE_RECONCILE_REQUIRED";

  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "meta-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
    go().then(
      () => {
        throw new Error("expected the call to fail");
      },
      (error: unknown) => error as PrologueError,
    );

  async function ready(): Promise<{ readonly host: ReturnType<typeof createNodeHost>; readonly runtime: Runtime }> {
    const host = createNodeHost({ storageRoot: root });
    return { host, runtime: await openForInspection({ app: APP, host }) };
  }

  /** 把一条已有记录的 metadata 整个换掉（CAS 对着当前版本），加密体照旧。 */
  async function overwrite(
    store: Pick<ScopedStorage, "get" | "commit" | "readSecure">,
    kind: string,
    id: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    const held = await store.get({ kind, id });
    if (held === undefined) throw new Error(`no such record ${kind}/${id}`);
    await store.commit({
      kind,
      id,
      expectedVersion: held.version,
      metadata,
      ...(held.hasSecureBody ? { secureBody: await store.readSecure({ kind, id }) } : {}),
    });
  }

  /** 错误里不带记录 id，也不带路径——只说是哪一种记录、要人对账。 */
  const safe = (error: PrologueError, ...secrets: string[]): void => {
    expect(error.safeMessage).toContain("damaged");
    for (const secret of secrets) expect(error.safeMessage).not.toContain(secret);
    expect(error.safeMessage).not.toContain(root);
  };

  describe("会话记录：旧的、多出字段的照常，形状坏了的明确失败", () => {
    it("旧的最小记录能打开；多出来的字段整份带走再提交时还在（前向兼容）", async () => {
      const { runtime } = await ready();
      const session = await runtime.sessions.create();
      // 旧账：只有 state。多出的字段：以后某一版才会有。
      await overwrite(hostRows(runtime), "sessions", session.ref.id, { state: "active", futureField: { keep: "me" } });

      const reopened = await runtime.sessions.open(session.ref);
      expect(reopened).toBeDefined();
      await reopened?.updateMetadata({ tags: ["a"] });

      const after = await hostRows(runtime).get({ kind: "sessions", id: session.ref.id });
      expect(after?.metadata).toMatchObject({ state: "active", futureField: { keep: "me" }, meta: { tags: ["a"] } });
    }, 30_000);

    const DAMAGED: readonly [string, Record<string, unknown>][] = [
      ["state 不是三种之一", { state: "bogus" }],
      ["没有 state", {}],
      ["runs 不是字符串数组", { state: "active", runs: "not-an-array" }],
      ["injected 的条目缺字段", { state: "active", injected: [{ envelope: 1 }] }],
      ["rewinds 不是数组", { state: "active", rewinds: {} }],
      ["objective 缺字段", { state: "active", objective: { description: 1 } }],
      ["meta.tags 不是数组", { state: "active", meta: { tags: "x" } }],
    ];
    for (const [label, metadata] of DAMAGED) {
      it(`坏记录（${label}）：打开明确失败，不带 id 或路径`, async () => {
        const { runtime } = await ready();
        const session = await runtime.sessions.create();
        await overwrite(hostRows(runtime), "sessions", session.ref.id, metadata);

        const error = await failure(() => runtime.sessions.open(session.ref));
        expect(error.code).toBe(RECONCILE);
        safe(error, session.ref.id);
      }, 30_000);
    }

    it("一条开着的会话在盘上被写坏之后，再写明确失败，且不把坏内容整份带走再提交", async () => {
      const { runtime } = await ready();
      const session = await runtime.sessions.create();
      await overwrite(hostRows(runtime), "sessions", session.ref.id, { state: "active", runs: 7 });

      const error = await failure(() => session.updateMetadata({ favorite: true }));
      expect(error.code).toBe(RECONCILE);
      // 坏的那份原样还在盘上：没有被「合并」成一份看起来正常的新记录。
      const after = await hostRows(runtime).get({ kind: "sessions", id: session.ref.id });
      expect(after?.metadata).toEqual({ state: "active", runs: 7 });
    }, 30_000);

    it("搜索遇到一条坏会话：记进 unreadable，整次搜索不失败，好的照常搜", async () => {
      const { runtime } = await ready();
      const good = await runtime.sessions.create();
      const bad = await runtime.sessions.create();
      await overwrite(hostRows(runtime), "sessions", bad.ref.id, { state: "active", runs: 7 });

      const report = await runtime.sessions.search({ text: "anything" });
      expect(report.cancelled).toBe(false);
      const flagged = report.unreadable.find((one) => one.session.id === bad.ref.id);
      expect(flagged?.why).toContain("damaged");
      expect(report.unreadable.some((one) => one.session.id === good.ref.id)).toBe(false);
    }, 30_000);
  });

  describe("幂等账", () => {
    it("好的条目照常回放；坏的条目明确失败（不是被当成「同键不同内容」的冲突）", async () => {
      const { runtime } = await ready();
      const store = hostRows(runtime);
      const input = { command: "demo", key: "k1", fingerprint: "fp-1" };
      const first = await runIdempotent(store, input, async () => "value");
      expect(first).toMatchObject({ value: "value", replayed: false });
      expect(await runIdempotent(store, input, async () => "other")).toMatchObject({ value: "value", replayed: true });
      expect(await findIdempotent(store, { command: "demo", key: "k1" })).toBe("value");

      const records = (await store.list({ kind: "idempotency" })).records;
      const original = records.find((one) => one.metadata.command === input.command && one.metadata.key === input.key);
      if (original === undefined) throw new Error("The completed command has no stored identity.");
      await overwrite(store, "idempotency", original.id, { fingerprint: 42 });
      const again = await failure(() => runIdempotent(store, input, async () => "other"));
      expect(again.code).toBe(RECONCILE);
      safe(again, "demo.k1");
      expect((await failure(() => findIdempotent(store, { command: "demo", key: "k1" }))).code).toBe(RECONCILE);
    }, 30_000);

    it("结果是 undefined 的条目（落盘就没有 outcome）仍然是好的", async () => {
      const { runtime } = await ready();
      const input = { command: "demo", key: "k2", fingerprint: "fp-2" };
      await runIdempotent(hostRows(runtime), input, async () => undefined);
      expect(await runIdempotent(hostRows(runtime), input, async () => "other")).toMatchObject({ value: undefined, replayed: true });
    }, 30_000);
  });

  describe("登记表", () => {
    const GLOBAL: RegistryScope = { kind: "global" };
    const SESSION: RegistryScope = { kind: "session", id: "s1" };

    it("坏的行：读、改（put / retire）都明确失败；说不清自己属于哪个作用域的记录不在任何人的视野里", async () => {
      const { runtime } = await ready();
      const rows = createRegistryStore<{ readonly title: string }>({ store: hostRows(runtime), kind: "testrows" });
      await rows.put({ scope: GLOBAL, id: "a", version: 1, shape: 1, value: { title: "A" } });
      await rows.put({ scope: GLOBAL, id: "b", version: 1, shape: 1, value: { title: "B" } });
      expect((await rows.list(GLOBAL)).map((one) => one.id).sort()).toEqual(["a", "b"]);

      // b 说它属于 global，但别的字段坏了：属于这个作用域而形状坏了，要明确失败。
      await overwrite(hostRows(runtime), "testrows", registryRecordId(GLOBAL, "b", 1), { scope: "global", rowId: "b", version: "1", state: "active", shape: 1 });
      expect((await failure(() => rows.get(GLOBAL, "b", 1))).code).toBe(RECONCILE);
      expect((await failure(() => rows.list(GLOBAL))).code).toBe(RECONCILE);
      expect((await failure(() => rows.retire(GLOBAL, "b", 1))).code).toBe(RECONCILE);
      expect((await failure(() => rows.put({ scope: GLOBAL, id: "b", version: 1, shape: 1, value: { title: "B2" } }))).code).toBe(RECONCILE);

      // b 连作用域都说不清：它不属于别的作用域的任何一个读者，别的作用域照常。
      await overwrite(hostRows(runtime), "testrows", registryRecordId(GLOBAL, "b", 1), { junk: true });
      await rows.put({ scope: SESSION, id: "c", version: 1, shape: 1, value: { title: "C" } });
      expect((await rows.list(SESSION)).map((one) => one.id)).toEqual(["c"]);
      expect((await rows.list(GLOBAL)).map((one) => one.id)).toEqual(["a"]);
    }, 30_000);
  });

  describe("派出栅栏（Node Host）", () => {
    it("栅栏记录被写坏：问状态和再开都明确失败，不把它当成「没发生过」或「已经发过」", async () => {
      const { host } = await ready();
      const fingerprint = "effect@{\"path\":\"a.ts\"}";
      const id = createHash("sha256").update(fingerprint).digest("hex");

      const permit = await host.openDispatch({ fingerprint, policyReceipt: "p-1", ttlMs: 60_000 });
      expect((await host.inspectDispatch({ fingerprint })).state).toBe("unknown");
      expect(permit.fingerprint).toBe(fingerprint);

      // 公共 host.storage 已禁止触碰保留的 dispatch bucket，这里直接改库里那一行以验证读回对账。
      const db = new DatabaseSync(join(root, "records.sqlite"));
      try {
        const row = db.prepare("SELECT envelope FROM records WHERE kind='dispatch' AND id=?").get(id) as { envelope: Uint8Array };
        const envelope = JSON.parse(Buffer.from(row.envelope).toString("utf8")) as Record<string, unknown>;
        db.prepare("UPDATE records SET envelope=? WHERE kind='dispatch' AND id=?")
          .run(Buffer.from(JSON.stringify({ ...envelope, metadata: { state: "sent-maybe", permitId: permit.id } })), id);
      } finally { db.close(); }
      const inspected = await failure(() => host.inspectDispatch({ fingerprint }));
      expect(inspected.code).toBe(RECONCILE);
      safe(inspected, id);
      expect((await failure(() => host.openDispatch({ fingerprint, policyReceipt: "p-1", ttlMs: 60_000 }))).code).toBe(RECONCILE);
      expect((await failure(() => host.settleDispatch({ fingerprint, proof: { kind: "known-not-happened", why: "x" } }))).code).toBe(RECONCILE);
    }, 30_000);
  });

  describe("重启时读回来的几样：坏了就明确失败，不当成「没有」", () => {
    it("函数结果缓存里有坏记录：只跳过那一条，建 Runtime 照常（它只是缓存）", async () => {
      const { runtime } = await ready();
      await hostRows(runtime).commit({ kind: "function-attempt", id: "k-1", expectedVersion: 0, metadata: { idempotencyKey: "k-1", phase: "half-way" } });
      const reopened = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }), preset: "typed-function" });
      expect(reopened.state).toBe("ready");
      expect((await failure(() => reopened.replayFunction("k-1"))).code).toBe("FUNCTION_RUN_NOT_REPLAYABLE");
      await reopened.shutdown();
    }, 30_000);

    it("血缘图坏了：建 Runtime 失败，说的是「血缘图损坏」而不是一个 TypeError", async () => {
      const { runtime } = await ready();
      // 还没发布过资源时血缘图这条记录可能不存在：有就换成坏的，没有就直接写一条坏的。
      const held = await hostRows(runtime).get({ kind: "lineage", id: "graph" });
      await hostRows(runtime).commit({ kind: "lineage", id: "graph", expectedVersion: held?.version ?? 0, metadata: { edges: "nope" } });
      const error = await failure(() => openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) }));
      expect(error.code).toBe(RECONCILE);
      expect(error.safeMessage).toContain("lineage graph");
    }, 30_000);

    it("权限快照：形状对的取得回来，坏的明确失败（不是一份空快照）", async () => {
      const { runtime } = await ready();
      const snapshot = {
        ref: { kind: "policy-snapshot", id: "abc12345", revision: 1 },
        rules: [],
        posture: { sandbox: "workspace-write", network: false },
        fingerprint: "abc12345",
        takenAtMs: 1,
      };
      await hostRows(runtime).commit({ kind: "policy-snapshot", id: "abc12345", expectedVersion: 0, metadata: snapshot });
      expect(await runtime.loadPolicySnapshot("abc12345")).toMatchObject({ fingerprint: "abc12345" });

      await hostRows(runtime).commit({ kind: "policy-snapshot", id: "bad00000", expectedVersion: 0, metadata: { ...snapshot, rules: "x", fingerprint: "bad00000" } });
      const error = await failure(() => runtime.loadPolicySnapshot("bad00000"));
      expect(error.code).toBe(RECONCILE);
      safe(error, "bad00000");
    }, 30_000);
  });

  describe("decodeMetadata", () => {
    const isCount = (value: unknown): value is { readonly n: number } => isPlainRecord(value) && typeof value.n === "number";

    it("形状对的原样给回（同一个对象，不拷贝）；不对的抛 STORAGE_RECONCILE_REQUIRED，只说记录种类", () => {
      const metadata = { n: 1, extra: "ok" };
      expect(decodeMetadata({ metadata }, isCount, "counter")).toBe(metadata);
      for (const bad of [{ n: "1" }, {}, { n: null }]) {
        let caught: PrologueError | undefined;
        try {
          decodeMetadata({ metadata: bad }, isCount, "counter");
        } catch (error) {
          caught = error as PrologueError;
        }
        expect(caught?.code).toBe(RECONCILE);
        expect(caught?.safeMessage).toContain("counter");
      }
    });
  });
});
