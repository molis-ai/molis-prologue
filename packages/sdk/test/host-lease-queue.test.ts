import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/**
 * 租约排队的状态机，在内存 Host 上。**跨进程那一半这里证明不了**——
 * 真实两三个 Host 实例共用一个落盘位置的证据在 `host-lease-queue.live.test.ts`。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 这个 promise 现在结了没有——不等它。 */
async function settledNow(promise: Promise<unknown>): Promise<boolean> {
  const marker = Symbol("pending");
  const result = await Promise.race([promise.then(() => "settled", () => "settled"), Promise.resolve(marker)]);
  return result !== marker;
}

describe("租约排队：拿不到可登记「轮到我叫我」", () => {
  it("**先来先得**：放开一个，队首拿到；再放开，下一个拿到", async () => {
    const host = createMemoryHost();
    const first = await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    const second = host.waitLease({ resource: "patch:/a.ts", ttlMs: 60_000, timeoutMs: 10_000 });
    const third = host.waitLease({ resource: "patch:/a.ts", ttlMs: 60_000, timeoutMs: 10_000 });
    await Promise.resolve();
    expect(await settledNow(second)).toBe(false);
    expect(await settledNow(third)).toBe(false);

    await host.releaseLease(first.id);
    const held = await second;
    expect(held.resource).toBe("patch:/a.ts");
    // 第三个还在等——它排在第二个后面，不是「谁先复核到谁拿」。
    expect(await settledNow(third)).toBe(false);

    await host.releaseLease(held.id);
    expect((await third).resource).toBe("patch:/a.ts");
  });

  it("空着而且没人在前面：当场拿到，形状同 acquireLease", async () => {
    const host = createMemoryHost();
    const held = await host.waitLease({ resource: "patch:/free.ts", ttlMs: 1000, timeoutMs: 10 });
    expect(held.id).toMatch(/^lease-/);
    expect(held.expiresAtMs).toBe(host.clock.read().wallTimeMs + 1000);
  });

  it("**等到头报 LEASE_WAIT_TIMEOUT，票撤掉**", async () => {
    const host = createMemoryHost();
    const first = await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    const waited = failure(() => host.waitLease({ resource: "patch:/a.ts", ttlMs: 60_000, timeoutMs: 100 }));
    host.clock.advance(99);
    await Promise.resolve();
    // 还没到点。
    host.clock.advance(1);
    const error = await waited;
    expect(error.code).toBe("LEASE_WAIT_TIMEOUT");
    // 票撤掉了：放开之后别人直接拿得到，不被一张过期的票挡住。
    await host.releaseLease(first.id);
    expect((await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1000 })).id).toBeDefined();
  });

  it("**取消报 CANCELLED，票撤掉**", async () => {
    const host = createMemoryHost();
    const first = await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    const controller = new AbortController();
    const waited = failure(() =>
      host.waitLease({ resource: "patch:/a.ts", ttlMs: 60_000, timeoutMs: 10_000, signal: controller.signal }),
    );
    controller.abort();
    expect((await waited).code).toBe("CANCELLED");
    await host.releaseLease(first.id);
    expect((await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1000 })).id).toBeDefined();
  });

  it("取消在开始之前就发生了：不登记，直接 CANCELLED", async () => {
    const host = createMemoryHost();
    const controller = new AbortController();
    controller.abort();
    const error = await failure(() =>
      host.waitLease({ resource: "patch:/a.ts", ttlMs: 60_000, timeoutMs: 10_000, signal: controller.signal }),
    );
    expect(error.code).toBe("CANCELLED");
    // 没留票：空着就拿得到。
    expect((await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1000 })).id).toBeDefined();
  });

  it("**持有者过期，队首拿到**——到期由 Host 时钟说了算", async () => {
    const host = createMemoryHost();
    await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 100 });
    const waited = host.waitLease({ resource: "patch:/a.ts", ttlMs: 1000, timeoutMs: 10_000 });
    host.clock.advance(100);
    expect((await waited).resource).toBe("patch:/a.ts");
  });

  it("不同资源各排各的队", async () => {
    const host = createMemoryHost();
    await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    const other = await host.waitLease({ resource: "patch:/b.ts", ttlMs: 1000, timeoutMs: 10 });
    expect(other.resource).toBe("patch:/b.ts");
  });
});

describe("补丁那一侧接上了排队", () => {
  async function build(input: { readonly leaseWaitMs?: number }) {
    const host = createMemoryHost({
      capabilities: { "workspace.write": "present" },
      files: { "a.ts": "one\n" },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
      ...(input.leaseWaitMs === undefined ? {} : { config: { workspace: { leaseWaitMs: input.leaseWaitMs } } }),
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    const resource = `patch:${grant.leaseKey}:a.ts`;
    return { host, runtime, mutator, resource, rootRef: grant.ref };
  }

  it("同目录的只读与可写授权各自生效，换 Host 后重新授权不会复活旧句柄", async () => {
    const first = await build({});
    const oldRoot = first.runtime.workspace.get(first.rootRef)!;
    await first.runtime.shutdown();
    const { host, runtime } = await build({});
    try {
      expect(runtime.workspace.get(oldRoot.ref)).toBeUndefined();
      await expect(runtime.workspace.adopt(oldRoot)).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
      const readOnly = await runtime.workspace.authorize({ path: "/project", posture: "read-only" });
      const writable = await runtime.workspace.authorize({ path: "/project", id: "writer", posture: "workspace-write" });
      expect(runtime.workspace.canWrite(readOnly.ref, "draft.txt")).toBe(false);
      expect(runtime.workspace.canWrite(writable.ref, "draft.txt")).toBe(true);
      const readOnlyMutator = runtime.createMutator({ rootRef: readOnly.ref, mode: "build" });
      await expect(readOnlyMutator.preparePatch({ path: "draft.txt", nextText: "read only" }))
        .rejects.toMatchObject({ code: "COMMAND_DENIED" });
      await expect(host.readFile({ rootRef: writable.ref, path: "draft.txt" })).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
      const mutator = runtime.createMutator({ rootRef: writable.ref, mode: "build" });
      const plan = await mutator.preparePatch({ path: "draft.txt", nextText: "saved" });
      await mutator.applyPatch(plan, await runtime.readClock());
      expect((await host.readFile({ rootRef: readOnly.ref, path: "draft.txt" })).text).toBe("saved");
    } finally {
      await runtime.shutdown();
    }
  });

  it("**默认不等**：别的窗口占着就立刻 LEASE_HELD", async () => {
    const { host, runtime, mutator, resource } = await build({});
    await host.acquireLease({ resource, ttlMs: 60_000 });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    const now = await runtime.readClock();
    const error = await failure(() => mutator.applyPatch(plan, now));
    expect(error.code).toBe("LEASE_HELD");
  });

  it("**配了 leaseWaitMs 就等**：对方放开后这一笔写进去", async () => {
    const { host, runtime, mutator, resource, rootRef } = await build({ leaseWaitMs: 5000 });
    const other = await host.acquireLease({ resource, ttlMs: 60_000 });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    const now = await runtime.readClock();
    const applied = mutator.applyPatch(plan, now);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await settledNow(applied)).toBe(false);
    await host.releaseLease(other.id);
    const receipt = await applied;
    expect(receipt.path).toBe("a.ts");
    expect((await host.readFile({ rootRef, path: "a.ts" })).text).toBe("two\n");
    // 写完就放开：租约表里没有这条了。
    expect((await host.listLeases()).filter((one) => one.resource === resource && !one.expired)).toHaveLength(0);
  });

  it("等到头：LEASE_WAIT_TIMEOUT，文件没动", async () => {
    const { host, runtime, mutator, resource, rootRef } = await build({ leaseWaitMs: 500 });
    await host.acquireLease({ resource, ttlMs: 60_000 });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    const now = await runtime.readClock();
    const failed = failure(() => mutator.applyPatch(plan, now));
    await new Promise((resolve) => setTimeout(resolve, 10));
    host.clock.advance(500);
    expect((await failed).code).toBe("LEASE_WAIT_TIMEOUT");
    expect((await host.readFile({ rootRef, path: "a.ts" })).text).toBe("one\n");
  });

  it("**Run 取消时排队也取消**：CANCELLED，票撤掉，文件没动", async () => {
    const { host, runtime, mutator, resource, rootRef } = await build({ leaseWaitMs: 5000 });
    const other = await host.acquireLease({ resource, ttlMs: 60_000 });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    const now = await runtime.readClock();
    const failed = failure(() => mutator.applyPatch(plan, now));
    await new Promise((resolve) => setTimeout(resolve, 10));
    await mutator.abortForeground();
    expect((await failed).code).toBe("CANCELLED");
    expect((await host.readFile({ rootRef, path: "a.ts" })).text).toBe("one\n");
    await host.releaseLease(other.id);
    expect((await host.acquireLease({ resource, ttlMs: 1000 })).id).toBeDefined();
  });

  it("leaseWaitMs 不合法：createRuntime 当场失败", async () => {
    const error = await failure(() =>
      createRuntime({
        app: APP,
        host: createMemoryHost(),
        preset: "local-agent",
        config: { workspace: { leaseWaitMs: -1 } },
      }),
    );
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  });
});
