import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError } from "../src/index.js";

let store: string;
beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "lease-store-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("跨进程租约", () => {
  it("**两个 Host 抢同一个资源名，只有一个拿到**", async () => {
    // 两个窗口各自一个 Host 实例，共用同一个落盘位置——这正是
    // 「跨进程」在测试里的样子。
    const first = createNodeHost({ storageRoot: store });
    const second = createNodeHost({ storageRoot: store });

    const held = await first.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    expect(held.resource).toBe("patch:/a.ts");

    const failed = await failure(() =>
      second.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 }),
    );
    // **「被别人占着」是等一等**，和「我的租约丢了」分开报。
    expect(failed.code).toBe("LEASE_HELD");
    expect(failed.message).toContain("pid-");
  });

  it("HP-25：很长的资源名（八十多个字符的路径）照样拿得到，列出来是原样的名字", async () => {
    const first = createNodeHost({ storageRoot: store });
    const second = createNodeHost({ storageRoot: store });
    const resource = `patch:/Users/Someone/Projects/${"Deep/Path".repeat(40)}/Index.TS`;
    const held = await first.acquireLease({ resource, ttlMs: 60_000 });
    expect(held.resource).toBe(resource);
    expect((await failure(() => second.acquireLease({ resource, ttlMs: 60_000 }))).code).toBe("LEASE_HELD");
    expect((await second.listLeases()).some((one) => one.resource === resource)).toBe(true);
  });

  it("**持有者过期之后另一个才拿得到**", async () => {
    const first = createNodeHost({ storageRoot: store });
    const second = createNodeHost({ storageRoot: store });
    await first.acquireLease({ resource: "patch:/a.ts", ttlMs: 1 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    // 到点了，别人拿得到——**到期由 Host 时钟说了算**。
    const now = await second.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    expect(now.id).toBeDefined();
  });

  it("放开之后立刻能被别人拿到", async () => {
    const first = createNodeHost({ storageRoot: store });
    const second = createNodeHost({ storageRoot: store });
    const held = await first.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    await first.releaseLease(held.id);
    expect((await second.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 })).id).toBeDefined();
    // 已经放开的再放一次不是错误。
    await first.releaseLease(held.id);
  });

  it("**崩溃留下的租约列得出来，而且到期后自动失效**", async () => {
    const crashed = createNodeHost({ storageRoot: store });
    await crashed.acquireLease({ resource: "patch:/a.ts", ttlMs: 1 });

    const survivor = createNodeHost({ storageRoot: store });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const listed = await survivor.listLeases();
    const one = listed.find((held) => held.resource === "patch:/a.ts");
    // 看得出是谁占的、什么时候到期、现在过没过。
    expect(one?.holder).toContain("pid-");
    expect(one?.expired).toBe(true);
  });

  it("续约只有持有者能续，**过期之后不能续**", async () => {
    // 续一个已经过期的租约，等于假装这段时间里没有别人动过它。
    const host = createNodeHost({ storageRoot: store });
    const held = await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    const renewed = await host.renewLease({ leaseId: held.id, ttlMs: 60_000 });
    expect(renewed.expiresAtMs).toBeGreaterThanOrEqual(held.expiresAtMs);

    const other = createNodeHost({ storageRoot: store });
    // 不是我的：**这是「我的租约丢了」那一档**，不是「被占着」。
    expect((await failure(() => other.renewLease({ leaseId: held.id, ttlMs: 1000 }))).code).toBe(
      "LEASE_LOST",
    );
  });

  it("过期之后续不了，只能重新申请", async () => {
    const host = createNodeHost({ storageRoot: store });
    const held = await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect((await failure(() => host.renewLease({ leaseId: held.id, ttlMs: 1000 }))).code).toBe(
      "LEASE_LOST",
    );
    // 重新申请拿得到。
    expect((await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1000 })).id).toBeDefined();
  });

  it("**同时抢一份过期租约，只有一个拿到**", async () => {
    // 「读一下、写下去」的写法在这里会让两个都写成功，然后两个都
    // 以为自己拿到了——而独占的整个意义就在这里。
    const crashed = createNodeHost({ storageRoot: store });
    await crashed.acquireLease({ resource: "patch:/contested.ts", ttlMs: 1 });
    await new Promise((resolve) => setTimeout(resolve, 30));

    const racers = Array.from({ length: 6 }, () => createNodeHost({ storageRoot: store }));
    const results = await Promise.allSettled(
      racers.map((one) => one.acquireLease({ resource: "patch:/contested.ts", ttlMs: 60_000 })),
    );
    expect(results.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    // 输的那些说的是「被占着」，不是别的什么错。
    for (const one of results.filter((held) => held.status === "rejected")) {
      expect((one as PromiseRejectedResult).reason.code).toBe("LEASE_HELD");
    }
  });

  it("不同资源名互不影响——**名字不能撞成同一个文件**", async () => {
    const host = createNodeHost({ storageRoot: store });
    await host.acquireLease({ resource: "patch:/a/b.ts", ttlMs: 60_000 });
    // 这两个名字里的特殊字符不一样，转义之后也不该撞上。
    expect((await host.acquireLease({ resource: "patch:/a:b.ts", ttlMs: 60_000 })).id).toBeDefined();
  });
});

describe("补丁那一侧真的用上了租约", () => {
  it("**别的进程占着时写不进去**", async () => {
    const project = mkdtempSync(join(tmpdir(), "lease-proj-"));
    writeFileSync(join(project, "a.ts"), "one\n");
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] },
      ],
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });

    // 另一个「窗口」先占住同一条路径。
    const other = createNodeHost({ storageRoot: store });
    await other.acquireLease({
      resource: `patch:${grant.durableKey ?? grant.ref.id}:a.ts`,
      ttlMs: 60_000,
    });

    const now = await runtime.readClock();
    const failed = await failure(() => mutator.applyPatch(plan, now));
    expect(failed.code).toBe("LEASE_HELD");
    rmSync(project, { recursive: true, force: true });
  });
});
