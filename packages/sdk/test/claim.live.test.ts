import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { type PrologueError } from "../src/index.js";
import { createClaimRegistry, holderOf } from "../src/experimental.js";

let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "claim-"));
});
afterEach(() => {
  rmSync(store, { recursive: true, force: true });
});

/**
 * **两个真 Host 实例 = 两个工人。**
 *
 * 同一个实例上的两次认领只能证明进程内的一个布尔值；跨进程的独占
 * 要两个 Host 各自去问同一份租约记录。
 */
function worker() {
  const host = createNodeHost({ storageRoot: store });
  return createClaimRegistry({
    acquireLease: (one) => host.acquireLease(one),
    renewLease: (one) => host.renewLease(one),
    releaseLease: (one) => host.releaseLease(one),
    listLeases: () => host.listLeases(),
  });
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("同一任务只能被一个工人认领", () => {
  it("**第一个拿到,第二个拿不到**", async () => {
    const one = worker();
    const two = worker();
    const held = await one.claim({ taskId: "long-job", ttlMs: 60_000 });
    expect(held.taskId).toBe("long-job");
    const error = await failure(() => two.claim({ taskId: "long-job", ttlMs: 60_000 }));
    // **「被别人认领了」是一件独立的事**，不是一个泛泛的失败。
    expect(error.code).toBe("LEASE_HELD");
  });

  it("**放开之后别人拿得到**", async () => {
    const one = worker();
    const two = worker();
    const held = await one.claim({ taskId: "long-job", ttlMs: 60_000 });
    await one.release(held);
    const next = await two.claim({ taskId: "long-job", ttlMs: 60_000 });
    expect(next.taskId).toBe("long-job");
  });

  it("**已经放开的再放一次不是错误**", async () => {
    const one = worker();
    const held = await one.claim({ taskId: "long-job", ttlMs: 60_000 });
    await one.release(held);
    await expect(one.release(held)).resolves.toBeUndefined();
  });

  it("**两个任务互不相干**", async () => {
    const one = worker();
    const two = worker();
    await one.claim({ taskId: "a", ttlMs: 60_000 });
    const other = await two.claim({ taskId: "b", ttlMs: 60_000 });
    expect(other.taskId).toBe("b");
  });

  it("**取消传得到持有者**", async () => {
    // 这一册只说传给谁；怎么停是持有者的事。
    const one = worker();
    const held = await one.claim({ taskId: "long-job", ttlMs: 60_000 });
    expect(holderOf(held)).toEqual({ holder: held.holder, leaseId: held.leaseId });
  });
});

describe("续约", () => {
  it("**干活期间续得上,到期时刻往后走**", async () => {
    const one = worker();
    // 声明一个**不是默认值**的重入性：默认那个丢没丢看不出来。
    const held = await one.claim({
      taskId: "long-job",
      ttlMs: 1_000,
      reentrancy: "idempotent",
    });
    const renewed = await one.renew(held, 60_000);
    expect(renewed.expiresAtMs).toBeGreaterThan(held.expiresAtMs);
    /*
     * 重入性声明**跟着走**。
     *
     * 续约把它弄丢的话，一个本来接得下去的任务会在续过一次之后变成
     * 「说不清」——于是它挂了之后没人敢接。
     */
    expect(renewed.reentrancy).toBe("idempotent");
  });

  it("**过期不能续**", async () => {
    /*
     * 能续的话，一个挂了二十分钟的进程醒过来还能宣布自己一直占着
     * ——而那段时间里别人可能已经接手了。
     */
    const one = worker();
    const held = await one.claim({ taskId: "long-job", ttlMs: 20 });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const error = await failure(() => one.renew(held, 60_000));
    expect(error.code).toMatch(/LEASE/);
  });

  it("**别人的租约续不了**", async () => {
    const one = worker();
    const two = worker();
    const held = await one.claim({ taskId: "long-job", ttlMs: 60_000 });
    // 另一个工人拿着同一个 id 去续——只有持有者能续。
    const error = await failure(() => two.renew({ ...held, holder: "someone-else" }, 60_000));
    expect(error.code).toMatch(/LEASE/);
  });
});

describe("过期之后接手：只有证明得了才接", () => {
  it("**说不清的不接,进对账**", async () => {
    /*
     * 「租约过期就自动重跑」对非幂等的任务等于做两次——两次转账、
     * 两次发信不是一回事。
     */
    const one = worker();
    const two = worker();
    await one.claim({ taskId: "send-invoices", ttlMs: 20 });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const error = await failure(() => two.reclaim({ taskId: "send-invoices", ttlMs: 60_000 }));
    expect(error.code).toBe("CLAIM_NOT_REENTRANT");
    expect(error.message).toContain("reconciliation");
  });

  it("**幂等的接得下去**", async () => {
    const one = worker();
    const two = worker();
    await one.claim({ taskId: "reindex", ttlMs: 20, reentrancy: "idempotent" });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const next = await two.reclaim({
      taskId: "reindex",
      ttlMs: 60_000,
      reentrancy: "idempotent",
    });
    expect(next.taskId).toBe("reindex");
    expect(next.reentrancy).toBe("idempotent");
  });

  it("**上一步判定得了的也接得下去**", async () => {
    const one = worker();
    const two = worker();
    await one.claim({ taskId: "deploy", ttlMs: 20, reentrancy: "checkpointed" });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const next = await two.reclaim({
      taskId: "deploy",
      ttlMs: 60_000,
      reentrancy: "checkpointed",
    });
    expect(next.reentrancy).toBe("checkpointed");
  });

  it("**没过期的接不了,而且报的是「被别人认领了」**", async () => {
    /*
     * 这两件事要分开报：一个是「等一等」，一个是「这一笔已经不安全
     * 了」，上层该做的事完全不同。
     */
    const one = worker();
    const two = worker();
    await one.claim({ taskId: "reindex", ttlMs: 60_000, reentrancy: "idempotent" });
    const error = await failure(() =>
      two.reclaim({ taskId: "reindex", ttlMs: 60_000, reentrancy: "idempotent" }),
    );
    expect(error.code).toBe("LEASE_HELD");
  });

  it("**默认就是说不清**", async () => {
    // 一个没人声明过重入性的任务，唯一安全的读法是「不知道」。
    const one = worker();
    const two = worker();
    await one.claim({ taskId: "whatever", ttlMs: 20 });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(
      (await failure(() => two.reclaim({ taskId: "whatever", ttlMs: 60_000 }))).code,
    ).toBe("CLAIM_NOT_REENTRANT");
  });
});

describe("崩溃之后列得出来", () => {
  it("**还挂在谁名下、什么时候过期,都说得出**", async () => {
    const one = worker();
    const held = await one.claim({ taskId: "long-job", ttlMs: 60_000 });
    const listed = await one.outstanding();
    const found = listed.find((each) => each.taskId === "long-job");
    expect(found?.holder).toBe(held.holder);
    expect(found?.expiresAtMs).toBe(held.expiresAtMs);
    expect(found?.expired).toBe(false);
  });

  it("**没过期的不标成「可接手」**", async () => {
    // 它们接不了，但那不是因为不可重入——只是还有人在干。
    const one = worker();
    await one.claim({ taskId: "reindex", ttlMs: 60_000, reentrancy: "idempotent" });
    const found = (await one.outstanding()).find((each) => each.taskId === "reindex");
    expect(found?.reclaimable).toBe(false);
  });

  it("**过期且可重入的才标成可接手**", async () => {
    const one = worker();
    await one.claim({ taskId: "reindex", ttlMs: 20, reentrancy: "idempotent" });
    await one.claim({ taskId: "send-invoices", ttlMs: 20 });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const listed = await one.outstanding();
    expect(listed.find((each) => each.taskId === "reindex")?.reclaimable).toBe(true);
    // 说不清的那一件**过期了也不可接**——它进对账。
    expect(listed.find((each) => each.taskId === "send-invoices")?.reclaimable).toBe(false);
    expect(listed.find((each) => each.taskId === "send-invoices")?.expired).toBe(true);
  });

  it("**别的资源的租约不混进来**", async () => {
    // 任务在租约里带前缀，不和别的资源撞。
    const host = createNodeHost({ storageRoot: store });
    await host.acquireLease({ resource: "some-file.txt", ttlMs: 60_000 });
    const one = createClaimRegistry({
      acquireLease: (i) => host.acquireLease(i),
      renewLease: (i) => host.renewLease(i),
      releaseLease: (i) => host.releaseLease(i),
      listLeases: () => host.listLeases(),
    });
    await one.claim({ taskId: "long-job", ttlMs: 60_000 });
    const listed = await one.outstanding();
    expect(listed.map((each) => each.taskId)).toEqual(["long-job"]);
  });

  it("**列出来不等于重派**", async () => {
    /*
     * 这一册明确不自动重派：列出来是给人看的，接不接手是另一次
     * 明确的动作。
     */
    const one = worker();
    await one.claim({ taskId: "reindex", ttlMs: 20, reentrancy: "idempotent" });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const before = await one.outstanding();
    await one.outstanding();
    const after = await one.outstanding();
    // 列了三次，持有者一次都没换过。
    expect(after[0]?.holder).toBe(before[0]?.holder);
  });
});
