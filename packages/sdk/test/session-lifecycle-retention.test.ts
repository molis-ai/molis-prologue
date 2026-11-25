import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { createSession, createSessionLifecycle } from "../src/session/core/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { createUsageLedger } from "../src/model/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { mintRef } from "../src/kernel/core/index.js";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

/** 跑几轮 GC，并让 FinalizationRegistry 的回调有机会执行。 */
async function collect(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    gc();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const ref = (id: string) => mintRef("session", id);

describe("Session 生命周期表：闲置即放", () => {
  it("写过、改过、查过的会话在闲置后不再留在表里", async () => {
    const lifecycle = createSessionLifecycle();
    // 在单独的函数里用完：测试自己的栈帧不该替表续命。
    const use = async (id: string) => {
      await lifecycle.serialize(id, async () => undefined);
      lifecycle.begin(id)();
      expect(lifecycle.capture(ref(id))()).toBe(true);
    };
    for (let at = 0; at < 500; at++) await use(`s-${String(at)}`);
    await collect();
    expect(lifecycle.tracked()).toBe(0);
  });

  it("放掉之后再用，行为和第一次一样", async () => {
    const lifecycle = createSessionLifecycle();
    await lifecycle.serialize("again", async () => undefined);
    await collect();
    expect(lifecycle.tracked()).toBe(0);
    const before = lifecycle.capture(ref("again"));
    expect(before()).toBe(true);
    const finish = lifecycle.begin("again");
    expect(before()).toBe(false);
    expect(lifecycle.capture(ref("again"))()).toBe(false);
    finish();
    expect(lifecycle.capture(ref("again"))()).toBe(true);
    expect(await lifecycle.serialize("again", async () => 7)).toBe(7);
  });

  it("给出去的检查还在，表项就不会被换成新的一份：之后的变更仍让旧代数失效", async () => {
    const lifecycle = createSessionLifecycle();
    const check = lifecycle.capture(ref("held"));
    await collect();
    expect(lifecycle.tracked()).toBe(1);
    expect(check()).toBe(true);
    lifecycle.begin("held")();
    expect(check()).toBe(false);
  });

  it("写链上有活时不放：GC 之后进来的写仍排在后面", async () => {
    const lifecycle = createSessionLifecycle(), order: string[] = [];
    let release!: () => void;
    const first = lifecycle.serialize("lane", () => new Promise<void>((resolve) => { release = resolve; }).then(() => { order.push("first"); }));
    await collect();
    expect(lifecycle.tracked()).toBe(1);
    const second = lifecycle.serialize("lane", async () => { order.push("second"); });
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["first", "second"]);
  });

  it("在途的状态变更期间不放：捕获的检查一直答不可用", async () => {
    const lifecycle = createSessionLifecycle();
    let finish: (() => void) | undefined = lifecycle.begin("changing");
    await collect();
    expect(lifecycle.capture(ref("changing"))()).toBe(false);
    finish();
    finish = undefined;
    await collect();
    expect(lifecycle.tracked()).toBe(0);
  });

  it("临时会话：租约还在就认得；租约没了，状态闭包跟着回收", async () => {
    const lifecycle = createSessionLifecycle();
    const bind = () => {
      const payload = new Uint8Array(1 << 20);
      const state = () => (payload.byteLength > 0 ? "active" as const : "archived" as const);
      return { lease: lifecycle.bindEphemeral("tmp", state), watched: new WeakRef(state) };
    };
    let bound: ReturnType<typeof bind>["lease"] | undefined, watched: WeakRef<object>;
    ({ lease: bound, watched } = bind());
    await collect();
    expect(lifecycle.ephemeral("tmp")).toBe("active");
    bound.purged();
    expect(lifecycle.ephemeral("tmp")).toBe("purged");
    bound = undefined;
    await collect();
    expect(watched.deref()).toBeUndefined();
    expect(lifecycle.ephemeral("tmp")).toBeUndefined();
    expect(lifecycle.tracked()).toBe(0);
  });

  it("真实的临时 Session：句柄在就答它的状态，清除后答 purged", async () => {
    const host = createMemoryHost(), lifecycle = createSessionLifecycle();
    const unused = (): never => { throw new Error("No model or resource work belongs to this lifecycle test."); };
    const deps = { host, lifecycle,
      store: new ScopedStorage(host.storage, { app: { appId: "prologue.harness", appVersion: "0.1.0" }, ownerSubjectId: "person", runtimeInstanceId: "retention-test" }),
      assembled: { model: false, typedFunction: false, agent: false, workspace: false },
      track: unused, branchSummaryChars: 100, entryLimits: { maxEntries: 10, maxEntryBytes: 1000 },
      newId: () => "ephemeral-retention", selectAdapter: unused, bindAttachments: unused, assertBindable: unused, usage: createUsageLedger() };
    const session = await createSession(deps, { ephemeral: true });
    await collect();
    expect(lifecycle.ephemeral(session.ref.id)).toBe("active");
    await session.purge(await session.previewPurge());
    await collect();
    expect(lifecycle.ephemeral(session.ref.id)).toBe("purged");
  });
});
