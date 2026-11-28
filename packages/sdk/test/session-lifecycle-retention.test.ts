import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { createRuntime, type DynamicTool, type ScenarioPack, type ToolRunner } from "../src/index.js";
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

  it("begin(id) 释放闭包幂等：重复调用不破坏并发中的状态变更，也不留脏计数", async () => {
    const lifecycle = createSessionLifecycle();
    const exercise = () => {
      const first = lifecycle.begin("idem");
      const second = lifecycle.begin("idem");
      expect(lifecycle.capture(ref("idem"))()).toBe(false);
      first();
      // 重复调用第一次的释放闭包不得把第二次的在途变更提前清零。
      first();
      expect(lifecycle.capture(ref("idem"))()).toBe(false);
      second();
      second();
      expect(lifecycle.capture(ref("idem"))()).toBe(true);
    };
    exercise();
    await collect();
    expect(lifecycle.tracked()).toBe(0);
  });

  it("purge 清理持久化会话的 Runtime 登记表，且临时会话不泄漏进 knownSessions 并在句柄回收后释放包与动态工具闭包", async () => {
    const host = createMemoryHost({ network: { model: true } });
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
    });
    const makePack = (id: string): ScenarioPack => ({
      id,
      version: "1.0.0",
      source: { kind: "app-embedded" },
      permissions: { tools: [`tool-${id}`], network: [], paths: [] },
      memory: { scope: "session", write: "deny" },
      needs: { hostCapabilities: [], executors: ["exec"] },
      roster: [{ role: "planner", skills: [], writes: false }],
      planning: { plannedBy: "planner", planFirst: true },
      config: {},
      tools: [
        {
          registration: {
            name: `tool-${id}`,
            version: "1",
            description: "temp tool",
            parameters: { type: "object", properties: {}, additionalProperties: false },
            effectKind: "safe-read",
            timeoutMs: 1_000,
            idempotency: "pure",
          },
          executor: "exec",
        },
      ],
    });
    try {
      // 1) 持久化会话：purge 后从 knownSessions / sessionPacks / sessionDynamicTools 移除。
      const sender = await runtime.sessions.create();
      const durable = await runtime.sessions.create({
        pack: makePack("durable-pack"),
        executors: { exec: async () => ({ text: "ok" }) },
      });
      expect(runtime.sessions.rosterOf(durable.ref)).toBeDefined();
      const preview = await durable.previewPurge();
      await durable.purge(preview);
      expect(runtime.sessions.rosterOf(durable.ref)).toBeUndefined();
      expect(() =>
        runtime.delivery.send({
          from: sender.ref,
          to: durable.ref,
          kind: "inject",
          body: "after purge",
          idempotencyKey: "after-purge-1",
        }, 1_000),
      ).toThrow(/DELIVERY_RECIPIENT_INVALID|unknown|session/iu);

      // 2) 临时会话：存活期间可接收投递且查得到 roster，不进持久化列表；丢弃句柄并 GC 后闭包与 roster 全被回收。
      const spawnEphemeral = async () => {
        const bigPayload = new Uint8Array(1 << 20).fill(0x5a);
        const exec: ToolRunner = async () => ({ text: String(bigPayload.byteLength) });
        const dyn: DynamicTool = {
          registration: {
            name: "ephemeral-dyn",
            version: "1",
            description: "dyn",
            parameters: { type: "object", properties: {}, additionalProperties: false },
            effectKind: "safe-read",
            timeoutMs: 1_000,
            idempotency: "pure",
          },
          run: async () => ({ text: String(bigPayload.byteLength) }),
        };
        const ephem = await runtime.sessions.create({
          ephemeral: true,
          pack: makePack("ephem-pack"),
          executors: { exec },
          tools: [dyn],
        });
        return {
          ephem,
          ephemRef: ephem.ref,
          watchedExec: new WeakRef(exec),
          watchedDyn: new WeakRef(dyn),
        };
      };
      let held: Awaited<ReturnType<typeof spawnEphemeral>> | undefined = await spawnEphemeral();
      const ephemRef = held.ephemRef;
      const watchedExec = held.watchedExec;
      const watchedDyn = held.watchedDyn;
      // 存活期间：roster 可见，且 live ephemeral 仍可接收投递。
      expect(runtime.sessions.rosterOf(ephemRef)).toBeDefined();
      const sent = runtime.delivery.send({
        from: sender.ref,
        to: ephemRef,
        kind: "inject",
        body: "while alive",
        idempotencyKey: "ephem-alive-1",
      }, 1_000);
      expect(sent.to).toEqual(ephemRef);

      // 丢弃句柄并 GC：onEphemeralReleased 清掉 sessionPacks / sessionDynamicTools，闭包被回收，且不再接受新投递。
      held = undefined;
      await collect();
      expect(watchedExec.deref()).toBeUndefined();
      expect(watchedDyn.deref()).toBeUndefined();
      expect(runtime.sessions.rosterOf(ephemRef)).toBeUndefined();
      expect(() =>
        runtime.delivery.send({
          from: sender.ref,
          to: ephemRef,
          kind: "inject",
          body: "after gc",
          idempotencyKey: "ephem-gc-1",
        }, 2_000),
      ).toThrow();
    } finally {
      await runtime.shutdown();
    }
  });
});
