import { openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "gc-store-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

async function ready(): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
}

/** 发布一份小资源，回它的引用。 */
function publish(runtime: Runtime, text: string) {
  const bytes = new TextEncoder().encode(text);
  const stage = runtime.resources.stage({
    mediaKind: "text",
    byteLength: bytes.byteLength,
    label: "a small note",
  });
  stage.write(bytes);
  return stage.publish().ref;
}

describe("过期与回收接到 Runtime", () => {
  it("过了保留窗口又没人握着的**按密钥作废**", async () => {
    const runtime = await ready();
    const ref = publish(runtime, "throwaway");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs - 1);

    const receipt = await runtime.collectResources();
    expect(receipt.purged.map((one) => one.id)).toContain(ref.id);
    // 作废的是密钥：字节再也拼不回来，读它是**稳定错误**而不是空正文。
    let failed: PrologueError | undefined;
    try {
      runtime.resources.read(ref, 0);
    } catch (error) {
      failed = error as PrologueError;
    }
    expect(failed).toBeDefined();
  });

  it("**有人还握着的留下**", async () => {
    // 租约的意思就是「我还要用」。
    const runtime = await ready();
    const ref = publish(runtime, "still needed");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs - 1);
    runtime.resources.lease({
      ref,
      holder: "the open editor tab",
      expiresAtMs: now.wallTimeMs + 60_000,
    });

    const receipt = await runtime.collectResources();
    expect(receipt.purged).toEqual([]);
    expect(receipt.heldByLease.map((one) => one.id)).toContain(ref.id);
    // 还读得到。
    expect(runtime.resources.read(ref, 0).bytes.byteLength).toBeGreaterThan(0);
  });

  it("没过窗口的不动", async () => {
    const runtime = await ready();
    const ref = publish(runtime, "fresh");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs + 60_000);
    const receipt = await runtime.collectResources();
    expect(receipt.purged).toEqual([]);
    expect(receipt.heldByLease).toEqual([]);
  });

  it("**租约账就是资源库自己那一本**", async () => {
    // 两本的话，一边说「还有人握着」另一边照样作废——而作废不可逆。
    const runtime = await ready();
    const ref = publish(runtime, "shared ledger");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs - 1);
    // 从公开面申明租约，回收走的是同一本账。
    const lease = runtime.resources.lease({
      ref,
      holder: "someone",
      expiresAtMs: now.wallTimeMs + 60_000,
    });
    expect((await runtime.collectResources()).purged).toEqual([]);

    // 松手之后就收得掉了。
    runtime.resources.releaseLease(lease.id);
    expect((await runtime.collectResources()).purged.map((one) => one.id)).toContain(ref.id);
  });

  it("收过的**不再收第二遍**", async () => {
    // 第二次回收把已经作废的又报一遍的话，回执上的「这次清掉了几份」
    // 就成了一个越滚越大的假数字。
    const runtime = await ready();
    const ref = publish(runtime, "collected once");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs - 1);
    expect((await runtime.collectResources()).purged.map((one) => one.id)).toContain(ref.id);
    expect((await runtime.collectResources()).purged).toEqual([]);
  });

  it("过期的租约拦不住回收", async () => {
    // 一个过了期的租约和没有租约是一回事——不然一次忘了续的租约
    // 会把东西永远留住。
    const runtime = await ready();
    const ref = publish(runtime, "stale lease");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs - 1);
    runtime.resources.lease({ ref, holder: "gone", expiresAtMs: now.wallTimeMs - 1 });
    expect((await runtime.collectResources()).purged.map((one) => one.id)).toContain(ref.id);
  });

  async function publishDurable(runtime: Runtime, text: string) {
    const bytes = new TextEncoder().encode(text);
    const stage = runtime.resources.stage({
      mediaKind: "text",
      byteLength: bytes.byteLength,
      label: "durable note",
    });
    stage.write(bytes);
    return (await stage.publishDurable()).ref;
  }

  it("持久正文回收成功后，新 Runtime 按原引用读不回来", async () => {
    const runtime = await ready();
    const ref = await publishDurable(runtime, "durable-gc");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs - 1);
    expect((await runtime.collectResources()).purged.map((one) => one.id)).toContain(ref.id);
    await runtime.shutdown();

    const second = await ready();
    expect(second.resources.inspect(ref)).toBeUndefined();
    await expect(second.resources.readChunk(ref, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    await second.shutdown();
  });

  it("真实撤销成功后重建 Runtime 仍不能读原资源", async () => {
    const runtime = await ready();
    const ref = await publishDurable(runtime, "revoked-durable");
    await runtime.resources.revoke(ref);
    expect(runtime.resources.inspect(ref)).toBeUndefined();
    await runtime.shutdown();

    const second = await ready();
    expect(second.resources.inspect(ref)).toBeUndefined();
    await expect(second.resources.readChunk(ref, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    await second.shutdown();
  });

  it("有效租约挡住回收；重启不复活旧进程租约", async () => {
    const runtime = await ready();
    const ref = await publishDurable(runtime, "leased-durable");
    const now = await runtime.readClock();
    runtime.resources.expireAt(ref, now.wallTimeMs - 1);
    runtime.resources.lease({
      ref,
      holder: "old-process",
      expiresAtMs: now.wallTimeMs + 60_000,
    });
    const held = await runtime.collectResources();
    expect(held.purged).toEqual([]);
    expect(held.heldByLease.map((one) => one.id)).toContain(ref.id);
    await runtime.shutdown();

    const second = await ready();
    expect((await second.resources.readChunk(ref, 0)).bytes.byteLength).toBeGreaterThan(0);
    expect((await second.collectResources()).purged.map((one) => one.id)).toContain(ref.id);
    expect(second.resources.inspect(ref)).toBeUndefined();
    await second.shutdown();
  });
});

it.each([undefined, 0.6])("collects only expired unleased memory at the configured threshold %s", async ratio => {
  const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }),
    config: { resource: { publish: { maxTotalBytes: 100, ...(ratio && { collectAtRatio: ratio }) } } } });
  try {
    const capacity = Math.round(100 * (ratio ?? 0.8));
    const now = (await runtime.readClock()).wallTimeMs;
    const { resources } = runtime;
    const durable = resources.stage({ mediaKind: "text", label: "approved", byteLength: 3 });
    durable.write(new TextEncoder().encode("key"));
    const saved = (await durable.publishDurable()).ref;
    resources.expireAt(saved, now - 1);
    const old = publish(runtime, "0123456789");
    resources.expireAt(old, now - 1);
    const held = publish(runtime, "abcdefghij");
    resources.expireAt(held, now - 1);
    const lease = resources.lease({ ref: held, holder: "reader", expiresAtMs: now + 60000 });
    const live = publish(runtime, "x".repeat(capacity - 21));
    await resourceOwner(runtime).settle();
    expect(resources.inspect(old)).toBeDefined();
    publish(runtime, "!");
    await resourceOwner(runtime).settle();
    expect(resources.inspect(old)).toBeUndefined();
    expect(resources.inspect(held)).toBeDefined();
    expect(resources.inspect(live)).toBeDefined();
    expect(resources.inspect(saved)).toBeDefined();
    expect(resources.publishedBytes).toBe(capacity - 10);
    publish(runtime, "0123456789");
    await resourceOwner(runtime).settle();
    resources.releaseLease(lease.id);
    await resourceOwner(runtime).settle();
    expect(resources.inspect(held)).toBeUndefined();
    expect(resources.inspect(live)).toBeDefined();
    expect(resources.inspect(saved)).toBeDefined();
    expect(() => publish(runtime, "x".repeat(100))).toThrow(expect.objectContaining({ code: "RESOURCE_CAPACITY_FULL" }));
  } finally { await runtime.shutdown(); }
});

it("waits for an eligible sweep before admitting a large tool result without replaying the tool", async () => {
  const runtime = await openForInspection({ app: APP, preset: "local-agent", host: createNodeHost({ storageRoot: store }),
    config: { resource: { publish: { maxTotalBytes: 100 } }, tool: { observation: { maxBytes: 10 } } } });
  try {
    const now = await runtime.readClock();
    const old = publish(runtime, "x".repeat(60));
    runtime.resources.expireAt(old, now.wallTimeMs - 1);
    let calls = 0;
    const invoker = runtime.createToolInvoker();
    const read = () => invoker.invoke({ request: { name: "read", args: { path: "readme.md" } }, now, recheck: () => true,
      run: async () => { calls++; return "y".repeat(65); } });
    const result = await read();
    expect(runtime.resources.inspect(old)).toBeUndefined();
    expect(runtime.resources.read(result.resourceRef!, 0).bytes).toHaveLength(65);
    expect(calls).toBe(1);
    await expect(read()).rejects.toMatchObject({ code: "RESOURCE_CAPACITY_FULL" });
    expect(calls).toBe(2);
    expect(runtime.resources.inspect(result.resourceRef!)).toBeDefined();
  } finally { await runtime.shutdown(); }
});

it("counts open stages for the watermark and for Host batch admission, without double charging publish", async () => {
  const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }),
    config: { resource: { publish: { maxTotalBytes: 100 } } } });
  try {
    const pool = resourceOwner(runtime);
    const old = publish(runtime, "x".repeat(50));
    pool.expireAt(old, (await runtime.readClock()).wallTimeMs - 1);
    const active = pool.stage({ label: "active", mediaKind: "text" });
    active.write(new Uint8Array(30));
    await pool.settle();
    expect(pool.inspect(old)).toBeUndefined();
    const held = publish(runtime, "y".repeat(25));
    const ref = pool.adoptHostBytes({ stageId: "h", byteLength: 46, digest: "d", label: "outside", mediaType: "text/plain" },
      async () => ({ bytes: new Uint8Array(46), done: true }), async () => {});
    expect(() => pool.publishHostBytes(ref)).toThrow(expect.objectContaining({ code: "RESOURCE_CAPACITY_FULL" }));
    expect(pool.inspect(ref)).toBeUndefined();
    expect(active.publish().byteLength).toBe(30);
    expect(pool.publishedBytes).toBe(55);
    await pool.revoke(held);
    expect(pool.publishHostBytes(ref).byteLength).toBe(46);
    expect(pool.publishedBytes).toBe(76);
  } finally { await runtime.shutdown(); }
});

it("joins pressure collection, manual collection and revoke at one physical removal", async () => {
  const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }),
    config: { resource: { publish: { maxTotalBytes: 100 } } } });
  const started = Promise.withResolvers<void>(), stop = Promise.withResolvers<void>();
  try {
    let removals = 0;
    const pool = resourceOwner(runtime);
    const ref = pool.adoptHostBytes({ stageId: "h", byteLength: 80, digest: "d", label: "expired", mediaType: "text/plain" },
      async () => ({ bytes: new Uint8Array(80), done: true }),
      async () => { removals++; started.resolve(); await stop.promise; });
    pool.publishHostBytes(ref);
    pool.expireAt(ref, (await runtime.readClock()).wallTimeMs - 1);
    await started.promise;
    const manual = runtime.collectResources();
    const revoke = pool.revoke(ref);
    expect(pool.inspect(ref)).toBeUndefined();
    await expect(pool.readChunk(ref, 0)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
    stop.resolve();
    await Promise.all([manual, revoke, pool.settle()]);
    expect(removals).toBe(1);
    expect(pool.publishedBytes).toBe(0);
    expect(pool.lifeOf(ref, 0)?.state).toBe("purged");
  } finally { stop.resolve(); await runtime.shutdown(); }
});

it.each(["done", "done and a longer receipt with more than 32 bytes"])("preserves the write and cleans the picture if storage is full: %s", async text => {
  const host = createNodeHost({ storageRoot: store });
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const remove = vi.spyOn(host.intake!, "destroy");
  const runtime = await openForInspection({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" },
    config: { resource: { publish: { maxTotalBytes: 32 } }, tool: { observation: { maxBytes: 18 } } },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
  try {
    runtime.tools.register({ name: "record", description: "record", effectKind: "local_write", timeoutMs: 1000, parameters: { type: "object" } });
    const invoker = runtime.createToolInvoker();
    const now = await runtime.readClock();
    let writes = 0;
    const run = () => invoker.invoke({ request: { name: "record", args: {}, idempotencyKey: "one" },
      now, recheck: () => true, run: async () => { writes++; return { text, image }; } });
    const result = await run();
    expect(result.storageError).toBe("RESOURCE_CAPACITY_FULL");
    expect(result.text).toContain("done");
    expect(result.imageRef).toBeUndefined();
    expect(await run()).toEqual(result);
    expect(writes).toBe(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(runtime.resources.publishedBytes).toBe(0);
  } finally { await runtime.shutdown(); }
});

it("a confirmed write keeps its receipt when a referenced image exceeds the per-image limit", async () => {
  const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }), preset: "local-agent",
    config: { tool: { maxImageBytes: 4_000_000 } },
    posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
  try {
    const pool = resourceOwner(runtime);
    const bytes = new Uint8Array(4_000_001);
    bytes[0] = 137;
    const destroy = vi.fn(async () => {});
    const imageRef = pool.adoptHostBytes({ stageId: "image", byteLength: bytes.length, digest: "picture",
      label: "existing", mediaType: "image/png" }, async (offset, length) => ({
      bytes: bytes.slice(offset, offset + length), done: offset + length >= bytes.length,
    }), destroy);
    pool.publishHostBytes(imageRef);
    for (const effectKind of ["local_write", "read"] as const) {
      runtime.tools.register({ name: "image-" + effectKind, description: "attach", effectKind, timeoutMs: 1000,
        parameters: { type: "object" } });
    }
    const invoker = runtime.createToolInvoker();
    const now = await runtime.readClock();
    let writes = 0;
    const run = (name: string) => invoker.invoke({ request: { name, args: {}, idempotencyKey: name },
      now, recheck: () => true, run: async () => {
        if (name === "image-local_write") writes++;
        return { text: "completed receipt", imageRef };
      } });
    const result = await run("image-local_write");
    expect(result).toMatchObject({ storageError: "RESOURCE_LIMIT_EXCEEDED", text: expect.stringContaining("completed receipt") });
    expect(result.imageRef).toBeUndefined();
    expect(await run("image-local_write")).toEqual(result);
    expect(writes).toBe(1);
    await expect(run("image-read")).rejects.toMatchObject({ code: "RESOURCE_LIMIT_EXCEEDED" });
    expect((await pool.readChunk(imageRef, 0, 1)).bytes).toEqual(new Uint8Array([137]));
    expect(destroy).not.toHaveBeenCalled();
  } finally { await runtime.shutdown(); }
});

describe("application resource ownership", () => {
  it("keeps the stage, handles, derivation, leases and receipts independent of application mutations", async () => {
    const runtime = await ready();
    try {
      const resources = runtime.resources;
      const source = publish(runtime, "source"), other = publish(runtime, "other"), parent = { ...source };
      const from = { parent, kind: "output" as const };
      const stage = resources.stageDerived({ mediaKind: "text", label: "child" }, from);
      const child = { ...stage.ref };
      Reflect.set(stage.ref, "id", other.id);
      Reflect.set(parent, "id", other.id);
      Reflect.set(from, "kind", "preview");
      stage.write(new TextEncoder().encode("copy"));
      const handle = stage.publish();
      expect(handle.ref).toEqual(child);
      const actual = resources.inspect(child)!;
      Reflect.set(handle.ref, "id", source.id);
      Reflect.set(handle, "label", "changed");
      Reflect.set(actual, "byteLength", 90);
      const initial = await resources.lineageOf(child);
      expect(initial.chain[0]).toMatchObject({ ref: child, parent: source, kind: "output" });
      Reflect.set(initial.chain[0]!.parent!, "id", other.id);
      expect((await resources.lineageOf(child)).chain[0]?.parent).toEqual(source);
      expect(resources.inspect(child)).toMatchObject({ ref: child, label: "child", byteLength: 4 });
      const now = (await runtime.readClock()).wallTimeMs;
      const held = { ...child };
      const lease = resources.lease({ ref: held, holder: "open", expiresAtMs: now + 60000 });
      Reflect.set(held, "id", other.id);
      Reflect.set(lease.ref, "id", other.id);
      Reflect.set(lease, "expiresAtMs", 0);
      resources.expireAt(child, now - 1);
      const status = await resources.lifeOf(child);
      expect(status).toMatchObject({ ref: child, state: "expired", leases: 1 });
      Reflect.set(status!.ref, "id", other.id);
      expect((await resources.lifeOf(child))?.ref).toEqual(child);
      const receipt = await runtime.collectResources();
      expect(receipt.heldByLease).toContainEqual(child);
      Reflect.set(receipt.heldByLease[0]!, "id", other.id);
      resources.releaseLease(lease.id);
      expect((await runtime.collectResources()).purged).toContainEqual(child);
      expect(resources.inspect(child)).toBeUndefined();
      expect(resources.inspect(other)).toMatchObject({ byteLength: 5 });
    } finally { await runtime.shutdown(); }
  });
  it("rejects a different revision and invalid chunk lengths before touching the original", async () => {
    const runtime = await ready(), resources = runtime.resources;
    try {
      const ref = publish(runtime, "test".repeat(40000)), wrong = { ...ref, revision: 2 };
      for (const n of [-1, 0, 2.5, Number.NaN, Infinity]) {
        expect(() => resources.read(ref, 0, n)).toThrow();
        await expect(resources.readChunk(ref, 0, n)).rejects.toMatchObject({ code: "RESOURCE_DECLARATION_INVALID" });
      }
      await expect(resources.readChunk(wrong, 0)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
      await expect(resources.revoke(wrong)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
      expect(() => resources.expireAt(wrong, 0)).toThrow();
      expect(() => resources.expireAt(ref, NaN)).toThrow();
      expect(() => resources.lease({ ref, holder: "bad", expiresAtMs: Infinity })).toThrow();
      expect(new TextDecoder().decode(resources.read(ref, 0, 4).bytes)).toBe("test");
    } finally { await runtime.shutdown(); }
  });
  it("limits resource ownership and prevents work on a closed Runtime", async () => {
    const runtime = await ready(), resources = runtime.resources;
    const ref = publish(runtime, "busy"), staged = resources.stage({ label: "open", mediaKind: "text" });
    await runtime.shutdown();
    expect(() => staged.publish()).toThrow();
    expect(() => resources.read(ref, 0)).toThrow();
    await expect(resources.revoke(ref)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
    expect(runtime).not.toHaveProperty("resourceLeases");
    for (const name of ["life", "publishHostBatch", "adoptHostBytes", "hostRefOf", "hydrate", "settle", "collect"]) {
      expect(resources).not.toHaveProperty(name);
    }
  });
  it("never delivers a durable chunk after revocation while awaiting the Host", async () => {
    const host = createNodeHost({ storageRoot: store }), runtime = await createRuntime({ app: APP, host });
    const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
    try {
      const stage = runtime.resources.stage({ label: "durable", mediaKind: "text" });
      stage.write(new TextEncoder().encode("revocable bytes"));
      const { ref } = await stage.publishDurable();
      const original = host.storage.readSecure.bind(host.storage);
      let hold = true;
      host.storage.readSecure = async input => {
        const bytes = await original(input);
        if (hold) { hold = false; entered.resolve(); await resume.promise; }
        return bytes;
      };
      const reading = runtime.resources.readChunk(ref, 0, 3);
      await entered.promise;
      const removal = runtime.resources.revoke(ref);
      resume.resolve();
      await expect(reading).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
      await removal;
      expect(runtime.resources.inspect(ref)).toBeUndefined();
    } finally { resume.resolve(); await runtime.shutdown(); }
  });
});

it("shutdown fences a durable publish before a delayed storage dispatch and does not need that dispatch to return", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }),
    storageGuard: { beforeWrite: async ({ entries }) => {
      if (entries.some(one => one.kind === "published-resource")) { entered.resolve(); await release.promise; }
    } } });
  const stage = runtime.resources.stage({ label: "blocked", mediaKind: "text" });
  stage.write(new TextEncoder().encode("must not publish"));
  const failed = expect(stage.publishDurable()).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  try { await entered.promise; await runtime.shutdown(); }
  finally { release.resolve(); }
  await failed;
  const reopened = await ready();
  try { expect(reopened.resources.inspect(stage.ref)).toBeUndefined(); } finally { await reopened.shutdown(); }
});

it("releases and expires only the chosen holder, including across many unrelated leases", async () => {
  const rt = await ready(), { resources } = rt;
  try {
    const now = (await rt.readClock()).wallTimeMs;
    const held = Array.from({ length: 600 }, (_, i) => {
      const ref = publish(rt, "item-" + String(i));
      resources.expireAt(ref, now - 1);
      const first = resources.lease({ ref, holder: "view", expiresAtMs: now + 60000 });
      const second = resources.lease({ ref, holder: "editor", expiresAtMs: i % 2 ? now + 60000 : now - 1 });
      resources.releaseLease(first.id);
      return { ref, second };
    });
    const before = await rt.collectResources();
    expect(before.purged).toEqual(held.filter((_, i) => i % 2 === 0).map(one => one.ref));
    expect(before.heldByLease).toEqual(held.filter((_, i) => i % 2).map(one => one.ref));
    for (const { second } of held) resources.releaseLease(second.id);
    expect((await rt.collectResources()).purged).toEqual(before.heldByLease);
  } finally { await rt.shutdown(); }
});

it("a late lease release from a previous Runtime cannot release its replacement", async () => {
  const a = await ready(), now = (await a.readClock()).wallTimeMs;
  const stage = a.resources.stage({ label: "leased", mediaKind: "text" });
  stage.write(new TextEncoder().encode("hold me"));
  const { ref } = await stage.publishDurable();
  const old = a.resources.lease({ ref, holder: "screen", expiresAtMs: now + 60000 });
  await a.shutdown();
  const b = await ready();
  try {
    const fresh = b.resources.lease({ ref, holder: "screen", expiresAtMs: now + 60000 });
    b.resources.expireAt(ref, now - 1); b.resources.releaseLease(old.id);
    expect((await b.collectResources()).heldByLease).toEqual([ref]);
    expect(new TextDecoder().decode((await b.resources.readChunk(ref, 0)).bytes)).toBe("hold me");
    b.resources.releaseLease(fresh.id);
    expect((await b.collectResources()).purged).toEqual([ref]);
  } finally { await b.shutdown(); }
});

it.each([true, false])("a lost publish acknowledgement never resurrects revoked content, readable on confirmation=%s", async readable => {
  const host = createNodeHost({ storageRoot: store }), runtime = await createRuntime({ app: APP, host });
  const write = host.storage.commitGuarded!.bind(host.storage), read = host.storage.readSecure.bind(host.storage);
  let writes = 0, missing = false;
  host.storage.commitGuarded = async (rows, check) => {
    if (!rows.some(row => row.kind.endsWith("~published-resource"))) return write(rows, check);
    await write(rows, check); writes++; missing = !readable;
    throw new Error("lost after publish");
  };
  host.storage.readSecure = async request => {
    if (missing && request.kind.endsWith("~published-resource-chunk")) throw new Error("temporarily unreadable");
    return read(request);
  };
  const stage = runtime.resources.stage({ mediaKind: "text", label: "durable" });
  stage.write(new TextEncoder().encode("original".repeat(20000)));
  try {
    if (readable) {
      await expect(stage.publishDurable()).resolves.toMatchObject({ ref: stage.ref, byteLength: 160000 });
      expect((await runtime.resources.readChunk(stage.ref, 159999)).bytes[0]).toBe("l".charCodeAt(0));
    } else {
      await expect(stage.publishDurable()).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      missing = false;
      expect(runtime.resources.inspect(stage.ref)).toBeUndefined();
      expect(() => stage.publish()).toThrow();
    }
    await runtime.resources.revoke(stage.ref);
    expect(writes).toBe(1);
  } finally { await runtime.shutdown(); }
  const reopened = await ready();
  try {
    expect(reopened.resources.inspect(stage.ref)).toBeUndefined();
    await expect(reopened.resources.readChunk(stage.ref, 0)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
  } finally { await reopened.shutdown(); }
});

it.each([-1, 0, NaN, Infinity])("invalid chunk cap %s cannot break size or forward progress", async maxChunkBytes => {
  const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }), config: { resource: { publish: { maxChunkBytes } } } });
  try {
    const ref = publish(runtime, "0123456789");
    expect(runtime.resources.read(ref, 0, 1).bytes).toEqual(new Uint8Array([48]));
    expect((await runtime.resources.readChunk(ref, 5, 1)).bytes).toEqual(new Uint8Array([53]));
  } finally { await runtime.shutdown(); }
});

it("an unresolved pre-dispatch lineage guard cannot hang shutdown or overwrite the retried state late", async () => {
  const entered = Promise.withResolvers<void>(), gate = Promise.withResolvers<void>();
  let guard = true, cleaned = 0;
  const host = createNodeHost({ storageRoot: store });
  const rt = await createRuntime({ app: APP, host, storageGuard: {
    onWriteStart: ({ entries }) => entries.some(entry => entry.kind === "lineage") ? () => { cleaned++; } : undefined,
    beforeWrite: async ({entries}) => {
      if (!entries.some(one => one.kind === "lineage")) return;
      if (!guard) { await new Promise<void>(resolve => setImmediate(resolve)); return; }
      entered.resolve(); await gate.promise;
    },
  } });
  const ref = publish(rt, "source");
  await entered.promise;
  const child = rt.resources.stageDerived({ label: "preview", mediaKind: "text" }, { parent: ref, kind: "preview" }).publish();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const attempt = rt.shutdown();
    await expect(Promise.race([attempt, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("hung shutdown")), 1500); })]))
      .rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(cleaned).toBe(1);
    guard = false;
    await rt.shutdown();
    gate.resolve();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(cleaned).toBe(2);
    const reopened = await ready();
    try { expect((await reopened.resources.lineageOf(child.ref)).chain[0]?.parent).toEqual(ref); }
    finally { await reopened.shutdown(); }
  } finally { clearTimeout(timer); gate.resolve(); await rt.shutdown(); }
});

it("a durable child and its lineage restart together even before the Host acknowledges publication", async () => {
  const host = createNodeHost({ storageRoot: store });
  const rt = await createRuntime({ app: APP, host });
  const stage = rt.resources.stage({ label: "original", mediaKind: "text" });
  stage.write(new TextEncoder().encode("original"));
  const parent = (await stage.publishDurable()).ref;
  const write = host.storage.commitGuarded!.bind(host.storage);
  const saved = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  host.storage.commitGuarded = async (rows, check) => {
    const result = await write(rows, check);
    if (rows.some(row => row.kind.endsWith("~published-resource"))) { saved.resolve(); await release.promise; }
    return result;
  };
  const child = rt.resources.stageDerived({ label: "preview", mediaKind: "text" }, { parent, kind: "preview" });
  child.write(new TextEncoder().encode("preview"));
  const publish = child.publishDurable();
  await saved.promise;
  try {
    await rt.shutdown();
    const reopened = await ready();
    try {
      expect((await reopened.resources.lineageOf(child.ref)).chain[0]?.parent).toEqual(parent);
      expect(new TextDecoder().decode((await reopened.resources.readChunk(child.ref, 0)).bytes)).toBe("preview");
    } finally { await reopened.shutdown(); }
  } finally { release.resolve(); await expect(publish).resolves.toMatchObject({ ref: child.ref }); }
});

it("an unacknowledged durable publication already occupies its share of maxStoredBytes", async () => {
  const host = createNodeHost({ storageRoot: store });
  const rt = await createRuntime({ app: APP, host, config: { resource: { publish: { maxStoredBytes: 1 } } } });
  const write = host.storage.commitGuarded!.bind(host.storage);
  const saved = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let writes = 0;
  host.storage.commitGuarded = async (rows, check) => {
    const result = await write(rows, check);
    if (rows.some(row => row.kind.endsWith("~published-resource")) && ++writes === 1) {
      saved.resolve(); await release.promise;
    }
    return result;
  };
  const create = () => {
    const stage = rt.resources.stage({ label: "one", mediaKind: "text" });
    stage.write(new Uint8Array([65]));
    return stage;
  };
  const a = create(), b = create();
  const publishing = a.publishDurable();
  await saved.promise;
  try {
    await expect(b.publishDurable()).rejects.toMatchObject({ code: "RESOURCE_CAPACITY_FULL" });
    expect(writes).toBe(1);
    await rt.shutdown();
    const reopened = await ready();
    try {
      expect(reopened.resources.storedBytes).toBe(1);
      expect(reopened.resources.inspect(a.ref)).toBeDefined();
      expect(reopened.resources.inspect(b.ref)).toBeUndefined();
    } finally { await reopened.shutdown(); }
  } finally { release.resolve(); await publishing.catch(() => undefined); await rt.shutdown(); }
  await expect(publishing).resolves.toMatchObject({ ref: a.ref });
});

it("discard while a publication awaits the application prevents even a transient Host write", async () => {
  const host = createNodeHost({ storageRoot: store });
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const rt = await createRuntime({ app: APP, host, storageGuard: { async beforeWrite({ entries }) {
    if (entries.some(row => row.kind === "published-resource")) { entered.resolve(); await release.promise; }
  } } });
  const write = host.storage.commitGuarded!.bind(host.storage);
  let writes = 0;
  host.storage.commitGuarded = async (rows, check) => {
    const result = await write(rows, check);
    if (rows.some(row => row.kind.endsWith("~published-resource"))) writes++;
    return result;
  };
  const stage = rt.resources.stage({ label: "discard", mediaKind: "text" });
  stage.write(new TextEncoder().encode("do not publish"));
  const pending = stage.publishDurable();
  try {
    await entered.promise;
    stage.discard();
    release.resolve();
    await expect(pending).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
    expect(writes).toBe(0);
  } finally { release.resolve(); await rt.shutdown(); }
  const reopened = await ready();
  try { expect(reopened.resources.inspect(stage.ref)).toBeUndefined(); } finally { await reopened.shutdown(); }
});

it("writes only the modified resource and keeps a different Runtime's independent deadline", async () => {
  const first = await ready();
  const refs = Array.from({ length: 300 }, (_, i) => publish(first, String(i)));
  await first.shutdown();
  const changed: string[] = [];
  const left = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }), storageGuard: {
    beforeWrite({ entries }) { for (const item of entries) if (item.kind === "lineage") changed.push(item.id); },
  } });
  const right = await ready();
  left.resources.expireAt(refs[10]!, 8_000_000_000_000);
  await left.shutdown();
  expect(changed).toEqual([refs[10]!.id]);
  right.resources.expireAt(refs[20]!, 7_000_000_000_000);
  await right.shutdown();
  const again = await ready();
  try {
    expect((await again.resources.lifeOf(refs[10]!))?.expiresAtMs).toBe(8_000_000_000_000);
    expect((await again.resources.lifeOf(refs[20]!))?.expiresAtMs).toBe(7_000_000_000_000);
  } finally { await again.shutdown(); }
});

it("recognizes a committed lineage batch after acknowledgement loss without a second dispatch", async () => {
  const host = createNodeHost({ storageRoot: store });
  const rt = await createRuntime({ app: APP, host });
  const commit = host.storage.commitBatch.bind(host.storage);
  let dispatched = 0;
  host.storage.commitBatch = async rows => {
    const saved = await commit(rows);
    if (rows.some(row => row.kind.endsWith("~lineage")) && ++dispatched === 1) throw new Error("reply lost");
    return saved;
  };
  const a = publish(rt, "first"), b = publish(rt, "second");
  await rt.shutdown();
  expect(dispatched).toBe(1);
  const again = await ready();
  try {
    for (const ref of [a, b]) expect((await again.resources.lineageOf(ref)).rootedInOriginal).toBe(true);
  } finally { await again.shutdown(); }
});

it("reports a stale resource deadline once, then closes and persists another independent deadline", async () => {
  const seed = await ready();
  const a = publish(seed, "first"), b = publish(seed, "second");
  await seed.shutdown();
  const first = await ready(), other = await ready();
  first.resources.expireAt(a, 7_000_000_000_000);
  await first.shutdown();
  other.resources.expireAt(a, 8_000_000_000_000);
  other.resources.expireAt(b, 6_000_000_000_000);
  await expect(other.shutdown()).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  await other.shutdown();
  const again = await ready();
  try {
    expect((await again.resources.lifeOf(a))?.expiresAtMs).toBe(7_000_000_000_000);
    expect((await again.resources.lifeOf(b))?.expiresAtMs).toBe(6_000_000_000_000);
  } finally { await again.shutdown(); }
});

it("retains an unacknowledged lineage until readable before revoking the original", async () => {
  const host = createNodeHost({ storageRoot: store });
  const rt = await openForInspection({ app: APP, host, preset: "local-agent" });
  const commit = host.storage.commitBatch.bind(host.storage), read = host.storage.get.bind(host.storage);
  let lost = false, unreadable = false;
  host.storage.commitBatch = async rows => {
    const saved = await commit(rows);
    if (!lost && rows.some(row => row.kind.endsWith("~lineage"))) { lost = true; throw Error("lost"); }
    return saved;
  };
  host.storage.get = async key => {
    if (lost && key.kind.endsWith("~lineage") && !unreadable) { unreadable = true; throw Error("unavailable"); }
    return read(key);
  };
  const original = publish(rt, "original");
  const stage = rt.resources.stageDerived({ mediaKind: "binary", byteLength: 2, label: "preview" }, { parent: original, kind: "preview" });
  stage.write(new Uint8Array([3, 4]));
  const derived = stage.publish();
  await expect(resourceOwner(rt).settle()).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
  expect(unreadable).toBe(true);
  await rt.resources.revoke(original);
  await rt.shutdown();
  const again = await ready();
  try {
    expect(await again.resources.lineageOf(derived.ref)).toMatchObject({ originDeleted: true, rootedInOriginal: false });
  } finally { await again.shutdown(); }
});

it("纯内存暂存回收不枚举无关持久块，旧暂存不能再次使用", async () => {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({ app: APP, host, config: { resource: { publish: { maxChunkBytes: 256 } } } });
  try {
    const saved = runtime.resources.stage({ label: "saved", mediaKind: "binary" });
    for (let i = 0; i < 120; i++) saved.write(new Uint8Array(256).fill(i));
    const keep = await saved.publishDurable();
    const original = host.storage.list.bind(host.storage);
    let scans = 0;
    host.storage.list = async request => {
      if (request.kind.endsWith("published-resource-chunk")) scans++;
      return original(request);
    };
    const dropped = Array.from({ length: 20 }, () => {
      const stage = runtime.resources.stage({ label: "unused", mediaKind: "binary" });
      stage.write(new Uint8Array([1]));
      stage.discard();
      return stage;
    });
    expect((await runtime.collectResources()).purged).toEqual(dropped.map(stage => stage.ref));
    expect(scans).toBe(0);
    for (const stage of dropped) {
      expect(await runtime.resources.lifeOf(stage.ref)).toBeUndefined();
      expect(() => stage.publish()).toThrow();
      await expect(stage.publishDurable()).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
      stage.discard();
    }
    expect((await runtime.collectResources()).purged).toEqual([]);
    expect(runtime.resources.inspect(keep.ref)?.byteLength).toBe(120 * 256);
  } finally { await runtime.shutdown(); }
});
