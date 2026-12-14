import { describe, expect, it } from "vitest";
import { createResourceLifecycle, createResourceStore } from "../src/resource/core/index.js";
import { type PrologueError } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

function sync(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("过期", () => {
  it("到点之后是稳定错误，不是空正文", () => {
    const life = createResourceLifecycle();
    const ref = mintRef("resource", "r1");
    life.track(ref, { expiresAtMs: 1_000 });

    expect(life.inspect(ref, 999)?.state).toBe("live");
    expect(() => life.assertUsable(ref, 999)).not.toThrow();

    // 到点。返回空会让下游以为这份资源本来就没内容——所以是硬失败。
    expect(life.inspect(ref, 1_000)?.state).toBe("expired");
    expect(sync(() => life.assertUsable(ref, 1_000)).code).toBe("RESOURCE_EXPIRED");
  });

  it("没定窗口的不会自己过期", () => {
    const life = createResourceLifecycle();
    const ref = mintRef("resource", "r1");
    life.track(ref);
    expect(life.inspect(ref, Number.MAX_SAFE_INTEGER)?.state).toBe("live");
  });
});

describe("租约", () => {
  it("仍被引用的资源不会被回收", async () => {
    const life = createResourceLifecycle();
    const ref = mintRef("resource", "r1");
    life.track(ref, { expiresAtMs: 100 });
    const lease = life.lease({ ref, holder: "run:abc", expiresAtMs: 5_000 });

    const purged: string[] = [];
    const first = await life.collect({
      nowMs: 1_000,
      purge: (r) => {
        purged.push(r.id);
      },
    });
    // 过窗口了，但**有人还在用**。引用方说了算，GC 说了不算。
    expect(purged).toEqual([]);
    expect(first.heldByLease.map((r) => r.id)).toEqual(["r1"]);
    expect(first.purged).toEqual([]);

    life.release(lease.id);
    const second = await life.collect({
      nowMs: 1_000,
      purge: (r) => {
        purged.push(r.id);
      },
    });
    expect(purged).toEqual(["r1"]);
    expect(second.purged.map((r) => r.id)).toEqual(["r1"]);
  });

  it("过期的租约不算还在用——崩掉的持有者不能让资源永远留着", async () => {
    const life = createResourceLifecycle();
    const ref = mintRef("resource", "r1");
    life.track(ref, { expiresAtMs: 100 });
    life.lease({ ref, holder: "run:crashed", expiresAtMs: 500 });

    // 租约本身到期了。持有者已经不在了。
    const purged: string[] = [];
    const receipt = await life.collect({
      nowMs: 1_000,
      purge: (r) => {
        purged.push(r.id);
      },
    });
    expect(purged).toEqual(["r1"]);
    expect(receipt.heldByLease).toEqual([]);
  });

  it("已清掉的东西不能再发租约", async () => {
    const life = createResourceLifecycle();
    const ref = mintRef("resource", "r1");
    life.track(ref, { expiresAtMs: 1 });
    await life.collect({ nowMs: 10, purge: () => {} });
    // 发得出租约就意味着调用方以为它还在。
    expect(sync(() => life.lease({ ref, holder: "h", expiresAtMs: 99 })).code).toBe(
      "RESOURCE_NOT_PUBLISHED",
    );
  });
});

describe("孤儿", () => {
  it("取消或崩溃留下的孤儿可清理，且读不出来", async () => {
    const store = createResourceStore(() => "r1");
    const stage = store.stage({ mediaKind: "text", byteLength: 3, label: "half" });
    stage.write(new Uint8Array([1, 2, 3]));
    stage.discard();

    // 未发布的块不能被当成成功结果读出。
    expect(sync(() => store.read(stage.ref, 0)).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(store.lifeOf(stage.ref, 0)?.state).toBe("orphan");

    // 孤儿不用等保留窗口——它本来就不该在。
    const receipt = await store.collect(0);
    expect(receipt.purged.map((r) => r.id)).toEqual(["r1"]);
  });

  it("还活着的资源，GC 一次也不碰", async () => {
    let n = 0;
    const store = createResourceStore(() => `r${(n += 1)}`);
    const stage = store.stage({ mediaKind: "text", byteLength: 2, label: "live" });
    stage.write(new Uint8Array([7, 8]));
    const handle = stage.publish();

    expect((await store.collect(1_000_000)).purged).toEqual([]);
    // 还读得出来，字节没变。
    expect([...store.read(handle.ref, 0).bytes]).toEqual([7, 8]);
  });
});

describe("回收之后", () => {
  it("清掉的资源读不回来，累计字节数也退回去了", async () => {
    let n = 0;
    const store = createResourceStore(() => `r${(n += 1)}`);
    const stage = store.stage({ mediaKind: "text", byteLength: 4, label: "doomed" });
    stage.write(new Uint8Array([1, 2, 3, 4]));
    const handle = stage.publish();
    expect(store.publishedBytes).toBe(4);

    store.expireAt(handle.ref, 100);
    const receipt = await store.collect(200);
    expect(receipt.purged.map((r) => r.id)).toEqual([handle.ref.id]);

    // 索引没了，字节也没了——**不是只删索引假装没了**。
    expect(sync(() => store.read(handle.ref, 0)).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(store.inspect(handle.ref)).toBeUndefined();
    expect(store.publishedBytes).toBe(0);
  });

  it("PL-24：原件回收之后血缘断了、标 originDeleted；孩子照样当派生用，装不成原件", async () => {
    let n = 0;
    const store = createResourceStore(() => `r${(n += 1)}`);
    const parent = store.stage({ mediaKind: "text", byteLength: 1, label: "orig" });
    parent.write(new Uint8Array([1]));
    const original = parent.publish();

    const child = store.stageDerived(
      { mediaKind: "text", byteLength: 1, label: "preview" },
      { parent: original.ref, kind: "preview" },
    );
    child.write(new Uint8Array([2]));
    const preview = child.publish();
    expect(store.lineageOf(preview.ref).rootedInOriginal).toBe(true);

    store.expireAt(original.ref, 10);
    await store.collect(20);

    // 原件被回收 → 链断了、看得出是原件没了；原件自己读不出，预览本身照样当派生用。
    const walk = store.lineageOf(preview.ref);
    expect(walk.rootedInOriginal).toBe(false);
    expect(walk.originDeleted).toBe(true);
    expect(() => store.assertUsableAs(preview.ref, "derived")).not.toThrow();
    expect(sync(() => store.assertUsableAs(preview.ref, "original")).code).toBe("RESOURCE_LINEAGE_MISMATCH");
    expect(sync(() => store.assertUsableAs(original.ref, "original")).code).toBe("RESOURCE_LINEAGE_BROKEN");
    expect(store.inspect(original.ref)).toBeUndefined();
  });

  it("销毁失败不能报已经清掉，资源仍可读", async () => {
    const life = createResourceLifecycle();
    const ref = mintRef("resource", "r1");
    life.track(ref, { expiresAtMs: 1 });
    const error = { code: "STORAGE_UNAVAILABLE" };
    await expect(
      life.collect({
        nowMs: 10,
        purge: () => {
          throw error;
        },
      }),
    ).rejects.toBe(error);
    // 没标 purged：还能发租约，说明还在账上。
    expect(life.lease({ ref, holder: "still-there", expiresAtMs: 99 }).ref.id).toBe("r1");
  });
});

// 这一条守的是刚修掉的一个洞：准备阶段抛出来的错以前掉在保护外面，
// Run 会永远停在 prepared——既不是成功也不是失败，订阅者等一辈子。
describe("准备阶段失败也要落终态", () => {
  it("准备阶段抛错（要求缓存而协议不支持）时 Run 落到失败，而不是停在半路", async () => {
    const { createRuntime } = await import("../src/index.js");
    const { createMemoryHost } = await import("../src/testing/api/index.js");
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ network: { model: true } }),
      network: { model: true },
    });
    const credential = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://example.com/v1",
      model: "m",
      credentialRef: credential.ref,
      // 这条协议线不支持提示缓存：`required` 在准备阶段（`decidePromptCache`）抛出。
      promptCache: "required",
      messages: [{ role: "user", text: "hi" }],
    });
    const terminal = await new Promise<{ type: string; error?: PrologueError }>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "failed" || event.type === "completed") {
          resolve(event as { type: string; error?: PrologueError });
        }
      });
    });
    expect(terminal.type).toBe("failed");
    expect(terminal.error?.code).toBe("MODEL_PROMPT_CACHE_UNAVAILABLE");
    await runtime.shutdown();
  }, 20_000);
});

it("rejects late leases during physical removal and does not claim success if removal fails", async () => {
  const life = createResourceLifecycle();
  const ref = { kind: "resource" as const, id: "purging", revision: 1 };
  life.track(ref, { expiresAtMs: 2 });
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const sweep = life.collect({ nowMs: 5, purge: async () => {
    entered.resolve();
    await released.promise;
    throw new Error("storage offline");
  } });
  await entered.promise;
  try {
    expect(() => life.lease({ ref, holder: "late", expiresAtMs: 10 })).toThrow(expect.objectContaining({ code: "RESOURCE_NOT_PUBLISHED" }));
  } finally { released.resolve(); }
  await expect(sweep).rejects.toThrow("storage offline");
  const renewed = life.lease({ ref, holder: "recovered", expiresAtMs: 15 });
  expect((await life.collect({ nowMs: 9, purge: () => { throw new Error("leased"); } })).heldByLease).toEqual([ref]);
  life.release(renewed.id);
  expect((await life.collect({ nowMs: 10, purge: () => {} })).purged).toEqual([ref]);
});

it("a caller cannot edit a published observation by mutating a returned block", async () => {
  const store = createResourceStore(() => "immutable");
  const stage = store.stage({ label: "text", mediaKind: "text" });
  stage.write(new Uint8Array([1, 2, 3]));
  const { ref } = stage.publish();
  store.read(ref, 0).bytes.fill(5);
  (await store.readChunk(ref, 0)).bytes.fill(6);
  expect([...store.read(ref, 0).bytes]).toEqual([1, 2, 3]);
});
