import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError } from "../src/index.js";

/**
 * 真实 Node Host 上的租约排队。几个 Host 实例共用同一个落盘位置——这正是
 * 「跨进程」在测试里的样子：它们互相看不见对方的内存，只看得见票和租约
 * 文件。复核间隔调短，让测试不必等默认的 50ms。
 */

let store: string;
beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "lease-queue-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function settledNow(promise: Promise<unknown>): Promise<boolean> {
  const marker = Symbol("pending");
  const result = await Promise.race([promise.then(() => "settled", () => "settled"), Promise.resolve(marker)]);
  return result !== marker;
}

const host = (pollMs = 10) => createNodeHost({ storageRoot: store, leaseWaitPollMs: pollMs });

/** 票落在哪儿：和 Host 同一套转义，测试只用它验证「票撤掉了」。 */
const waitersDir = (resource: string) =>
  join(
    store,
    "leases",
    `${createHash("sha256").update(resource).digest("hex")}.waiters`,
  );
const ticketsOf = (resource: string): string[] =>
  existsSync(waitersDir(resource)) ? readdirSync(waitersDir(resource)).filter((one) => one.endsWith(".wait")) : [];

describe("跨进程租约排队", () => {
  it("**放开之后才拿到**：占着的那段时间里等待者不动", async () => {
    const holder = host();
    const waiter = host();
    const held = await holder.acquireLease({ resource: "patch:/a.ts", ttlMs: 60_000 });
    const waited = waiter.waitLease({ resource: "patch:/a.ts", ttlMs: 60_000, timeoutMs: 5_000 });
    await sleep(150);
    expect(await settledNow(waited)).toBe(false);
    expect(ticketsOf("patch:/a.ts")).toHaveLength(1);

    await holder.releaseLease(held.id);
    const got = await waited;
    expect(got.resource).toBe("patch:/a.ts");
    expect(got.id).not.toBe(held.id);
    expect(got.holder).toContain("pid-");
    // 拿到就出队。
    expect(ticketsOf("patch:/a.ts")).toHaveLength(0);
  });

  it("**先来先得**：三个等待者按登记顺序依次拿到，复核得勤的也不能抢在队首前面", async () => {
    const holder = host();
    // 队首复核得慢，后面两个复核得快——顺序仍按登记，不按谁先发现。
    const [b, c, d] = [host(150), host(10), host(10)];
    const held = await holder.acquireLease({ resource: "patch:/q.ts", ttlMs: 60_000 });
    const second = b.waitLease({ resource: "patch:/q.ts", ttlMs: 60_000, timeoutMs: 5_000 });
    await sleep(5);
    const third = c.waitLease({ resource: "patch:/q.ts", ttlMs: 60_000, timeoutMs: 5_000 });
    await sleep(5);
    const fourth = d.waitLease({ resource: "patch:/q.ts", ttlMs: 60_000, timeoutMs: 5_000 });
    await sleep(5);
    expect(ticketsOf("patch:/q.ts")).toHaveLength(3);

    await holder.releaseLease(held.id);
    await sleep(60);
    // 空着、后面两个已经复核过好几轮——**还是没人拿**，因为轮到的是慢的那个。
    expect(await settledNow(second)).toBe(false);
    expect(await settledNow(third)).toBe(false);
    expect(await settledNow(fourth)).toBe(false);
    const gotB = await second;
    await sleep(40);
    expect(await settledNow(third)).toBe(false);
    expect(await settledNow(fourth)).toBe(false);

    await b.releaseLease(gotB.id);
    const gotC = await third;
    await sleep(40);
    expect(await settledNow(fourth)).toBe(false);

    await c.releaseLease(gotC.id);
    expect((await fourth).resource).toBe("patch:/q.ts");
    expect(ticketsOf("patch:/q.ts")).toHaveLength(0);
  });

  it("**等到头 LEASE_WAIT_TIMEOUT，票撤掉**，后来者不受影响", async () => {
    const holder = host();
    const held = await holder.acquireLease({ resource: "patch:/t.ts", ttlMs: 60_000 });
    const started = Date.now();
    const error = await failure(() =>
      host().waitLease({ resource: "patch:/t.ts", ttlMs: 60_000, timeoutMs: 120 }),
    );
    expect(error.code).toBe("LEASE_WAIT_TIMEOUT");
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);
    expect(ticketsOf("patch:/t.ts")).toHaveLength(0);
    await holder.releaseLease(held.id);
    expect((await host().acquireLease({ resource: "patch:/t.ts", ttlMs: 1000 })).id).toBeDefined();
  });

  it("**不插队**：有人登记在前，空着的资源也不给直接申请的", async () => {
    const holder = host();
    // 等待者复核得慢：放开之后有一段窗口它还没发现。
    const slow = host(300);
    const held = await holder.acquireLease({ resource: "patch:/b.ts", ttlMs: 60_000 });
    const waited = slow.waitLease({ resource: "patch:/b.ts", ttlMs: 60_000, timeoutMs: 5_000 });
    await sleep(20);
    await holder.releaseLease(held.id);
    // 刚放开、队首还没复核到——后来者直接申请也拿不到，说的是「有人在等」。
    const barged = await failure(() => host().acquireLease({ resource: "patch:/b.ts", ttlMs: 60_000 }));
    expect(barged.code).toBe("LEASE_HELD");
    expect(barged.message).toContain("queued ahead");
    expect((await waited).resource).toBe("patch:/b.ts");
  });

  it("**取消报 CANCELLED，票撤掉**", async () => {
    const holder = host();
    const held = await holder.acquireLease({ resource: "patch:/c.ts", ttlMs: 60_000 });
    const controller = new AbortController();
    const waited = failure(() =>
      host().waitLease({ resource: "patch:/c.ts", ttlMs: 60_000, timeoutMs: 5_000, signal: controller.signal }),
    );
    await sleep(20);
    expect(ticketsOf("patch:/c.ts")).toHaveLength(1);
    controller.abort();
    expect((await waited).code).toBe("CANCELLED");
    expect(ticketsOf("patch:/c.ts")).toHaveLength(0);
    await holder.releaseLease(held.id);
    expect((await host().acquireLease({ resource: "patch:/c.ts", ttlMs: 1000 })).id).toBeDefined();
  });

  it("**崩溃的等待者不堵队**：过期的票不算数，顺手清掉", async () => {
    const dir = waitersDir("patch:/x.ts");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "w-000-crashed.wait"),
      JSON.stringify({
        resource: "patch:/x.ts",
        holder: "pid-gone",
        ticketId: "w-000-crashed",
        enqueuedAtMs: Date.now() - 10_000,
        expiresAtMs: Date.now() - 5_000,
      }),
    );
    const got = await host().acquireLease({ resource: "patch:/x.ts", ttlMs: 1000 });
    expect(got.resource).toBe("patch:/x.ts");
    expect(ticketsOf("patch:/x.ts")).toHaveLength(0);
  });

  it("同一进程里放开的**立刻**叫醒，不等复核间隔", async () => {
    const one = host(2_000);
    const held = await one.acquireLease({ resource: "patch:/same.ts", ttlMs: 60_000 });
    const waited = one.waitLease({ resource: "patch:/same.ts", ttlMs: 60_000, timeoutMs: 5_000 });
    await sleep(20);
    const started = Date.now();
    await one.releaseLease(held.id);
    expect((await waited).resource).toBe("patch:/same.ts");
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe("补丁那一侧：等到即写，对方真改过不覆盖", () => {
  let project: string;
  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "lease-queue-proj-"));
    writeFileSync(join(project, "a.ts"), "one\n");
  });
  afterEach(() => rmSync(project, { recursive: true, force: true }));

  async function window(leaseWaitMs: number) {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: host(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] }],
      config: { workspace: { leaseWaitMs } },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    return { runtime, grant, mutator, resource: `patch:${grant.leaseKey}:a.ts` };
  }

  it("**另一个窗口占着时排队，放开后写进去**", async () => {
    const { runtime, mutator, resource } = await window(5_000);
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    const other = host();
    const held = await other.acquireLease({ resource, ttlMs: 60_000 });

    const now = await runtime.readClock();
    const applied = mutator.applyPatch(plan, now);
    await sleep(100);
    expect(await settledNow(applied)).toBe(false);
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");

    await other.releaseLease(held.id);
    const receipt = await applied;
    expect(receipt.path).toBe("a.ts");
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("two\n");
  });

  it("**对方真改过：PATCH_BASE_CHANGED，不做谁后写谁赢**", async () => {
    const { runtime, mutator, resource } = await window(5_000);
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    const other = host();
    const held = await other.acquireLease({ resource, ttlMs: 60_000 });

    const now = await runtime.readClock();
    const applied = failure(() => mutator.applyPatch(plan, now));
    await sleep(60);
    // 另一个窗口在它占着的这段里真的改了文件。
    writeFileSync(join(project, "a.ts"), "theirs\n");
    await other.releaseLease(held.id);

    expect((await applied).code).toBe("PATCH_BASE_CHANGED");
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("theirs\n");
  });

  it("单次批准后在真实租约队列取消，重提不能消费已撤销的批准", async () => {
    const { runtime, mutator, resource } = await window(5_000);
    const other = host();
    const held = await other.acquireLease({ resource, ttlMs: 60_000 });
    const abort = new AbortController();
    try {
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
      const now = await runtime.readClock();
      const writing = failure(() => mutator.applyPatch(plan, now, {
        restrict: "ask", awaitApproval: async effect => {
          await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
          return runtime.effects.get(effect.ref)!;
        },
      }, abort.signal));
      for (let i = 0; i < 200 && ticketsOf(resource).length === 0; i++) await sleep(10);
      expect(ticketsOf(resource)).toHaveLength(1);
      const approved = runtime.effects.find(plan.fingerprint)!;
      expect(approved.state).toBe("authorized");
      abort.abort();
      expect((await writing).code).toBe("CANCELLED");
      expect(ticketsOf(resource)).toHaveLength(0);
      await other.releaseLease(held.id);
      expect(runtime.effects.get(approved.ref)?.state).toBe("cancelled");
      expect((await runtime.effects.inspectDispatch(approved.ref)).state).toBe("not-dispatched");
      await expect(mutator.applyPatch(plan, now, { restrict: "ask" })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");
    } finally { abort.abort(); await runtime.shutdown(); }
  });

  it("等到头：LEASE_WAIT_TIMEOUT，文件没动", async () => {
    const { runtime, mutator, resource } = await window(150);
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    await host().acquireLease({ resource, ttlMs: 60_000 });
    const now = await runtime.readClock();
    expect((await failure(() => mutator.applyPatch(plan, now))).code).toBe("LEASE_WAIT_TIMEOUT");
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");
  });
});
