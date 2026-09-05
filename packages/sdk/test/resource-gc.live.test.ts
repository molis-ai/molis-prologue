import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
    runtime.resourceLeases.lease({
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
    const lease = runtime.resourceLeases.lease({
      ref,
      holder: "someone",
      expiresAtMs: now.wallTimeMs + 60_000,
    });
    expect((await runtime.collectResources()).purged).toEqual([]);

    // 松手之后就收得掉了。
    runtime.resourceLeases.release(lease.id);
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
    runtime.resourceLeases.lease({ ref, holder: "gone", expiresAtMs: now.wallTimeMs - 1 });
    expect((await runtime.collectResources()).purged.map((one) => one.id)).toContain(ref.id);
  });
});
