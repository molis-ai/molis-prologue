import { mkdirSync, openSync, closeSync, readdirSync, readFileSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import type { Lease, LeaseRecord } from "../core/index.js";

/**
 * 跨进程的独占租约。
 *
 * **只有 Host 记租约。** JavaScript 侧自己宣布「我拿到了」，等于把
 * 跨进程的独占降级成本进程的一个布尔值——而两个窗口的场景恰恰是
 * 本进程之外的事。
 *
 * 实现是「文件 + 到期时刻」：`O_EXCL` 建文件是原子的，所以「谁先建出
 * 来谁拿到」这件事由内核裁决，不由我们的代码裁决。
 */
interface OnDisk {
  readonly resource: string;
  readonly holder: string;
  readonly leaseId: string;
  readonly expiresAtMs: number;
}

/** 资源名当文件名用，所以要能当得了一个安全片段。 */
function fileNameFor(resource: string): string {
  // 资源名里常有 `/`（`patch:/abs/path`）。**不是截断**——截断会让
  // 两个不同的资源名撞成同一个文件，那就成了假的独占。
  return `${[...resource].map((one) => (/[A-Za-z0-9._-]/.test(one) ? one : `~${one.charCodeAt(0).toString(16)}`)).join("")}.lease`;
}

export function createNodeLeases(input: {
  readonly directory: string;
  readonly holder: string;
  readonly now: () => number;
}): {
  acquire(resource: string, ttlMs: number): Promise<Lease>;
  renew(leaseId: string, ttlMs: number): Promise<Lease>;
  release(leaseId: string): Promise<void>;
  list(): Promise<readonly LeaseRecord[]>;
} {
  mkdirSync(input.directory, { recursive: true });
  /** 这个进程持有的：租约 id → 它占的资源名。 */
  const mine = new Map<string, string>();

  const pathFor = (resource: string): string => join(input.directory, fileNameFor(resource));

  const readHeld = (file: string): OnDisk | undefined => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as OnDisk;
    } catch {
      // 读不懂的那一份**当成没有**：一个坏掉的租约文件把资源永远锁死，
      // 比一次多余的争抢坏得多。
      return undefined;
    }
  };

  const write = (file: string, held: OnDisk, exclusive: boolean): boolean => {
    try {
      const fd = openSync(file, exclusive ? "wx" : "w");
      try {
        writeSync(fd, JSON.stringify(held));
      } finally {
        closeSync(fd);
      }
      return true;
    } catch {
      return false;
    }
  };

  return {
    async acquire(resource, ttlMs): Promise<Lease> {
      const file = pathFor(resource);
      const nowMs = input.now();
      const held = readHeld(file);
      if (held !== undefined && held.expiresAtMs > nowMs) {
        /*
         * **「被别人占着」和「我自己的租约丢了」分开报。**
         *
         * 前者是等一等，后者是这一笔已经不安全了——上层对这两种
         * 该做的事完全不同。
         */
        throw createPrologueError(
          "LEASE_HELD",
          `"${resource}" is held by ${held.holder} until ${held.expiresAtMs}.`,
        );
      }
      const lease: OnDisk = {
        resource,
        holder: input.holder,
        leaseId: `lease-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        expiresAtMs: nowMs + Math.max(1, ttlMs),
      };
      /*
       * **一律用 `wx` 建**，让内核裁决「谁先建出来」。
       *
       * 过期那一份先删再建，而不是直接覆盖：覆盖是「读一下、写下去」，
       * 两个进程同时看到同一份过期租约时**两个都会写成功**，然后
       * 两个都以为自己拿到了——而独占的整个意义就在这里。删完再
       * `wx`，只有一个建得出来。
       *
       * 删和建之间仍有一瞬，但那一瞬里只有一个 `wx` 会成功，
       * 所以结论不变。
       *
       * **这一条在单进程里测不出来。** 从 `readHeld` 到 `write` 中间
       * 没有 `await`，所以同一个 Node 进程里的两次申请本来就排成了
       * 先后——把 `wx` 换成 `w`，测试照样全绿。它守的是真正的两个
       * 操作系统进程，而那要靠 Host 之外的东西才验得了。
       */
      if (held !== undefined) {
        rmSync(file, { force: true });
      }
      if (!write(file, lease, true)) {
        throw createPrologueError("LEASE_HELD", `"${resource}" was taken by someone else.`);
      }
      mine.set(lease.leaseId, resource);
      return { id: lease.leaseId, resource, holder: lease.holder, expiresAtMs: lease.expiresAtMs };
    },

    async renew(leaseId, ttlMs): Promise<Lease> {
      const resource = mine.get(leaseId);
      if (resource === undefined) {
        // 不是这个进程持有的。**这是「我的租约丢了」那一档。**
        throw createPrologueError(
          "LEASE_LOST",
          "That lease is not held by this process; whatever it was protecting is no longer safe.",
        );
      }
      const file = pathFor(resource);
      const held = readHeld(file);
      const nowMs = input.now();
      if (held === undefined || held.leaseId !== leaseId) {
        mine.delete(leaseId);
        throw createPrologueError(
          "LEASE_LOST",
          `The lease on "${resource}" is gone; whatever it was protecting is no longer safe.`,
        );
      }
      if (held.expiresAtMs <= nowMs) {
        // **过期之后不能续，只能重新申请。** 续一个已经过期的租约
        // 等于假装这段时间里没有别人动过它。
        mine.delete(leaseId);
        throw createPrologueError(
          "LEASE_LOST",
          `The lease on "${resource}" expired; acquire it again instead of renewing.`,
        );
      }
      const next: OnDisk = { ...held, expiresAtMs: nowMs + Math.max(1, ttlMs) };
      write(file, next, false);
      return { id: leaseId, resource, holder: next.holder, expiresAtMs: next.expiresAtMs };
    },

    async release(leaseId): Promise<void> {
      const resource = mine.get(leaseId);
      if (resource === undefined) {
        // 已经放开的再放一次**不是错误**。
        return;
      }
      const file = pathFor(resource);
      const held = readHeld(file);
      // 只删自己的那一份：别人接手之后再删，就把别人的独占删掉了。
      if (held?.leaseId === leaseId) {
        rmSync(file, { force: true });
      }
      mine.delete(leaseId);
    },

    async list(): Promise<readonly LeaseRecord[]> {
      /*
       * **崩溃的进程留下的租约看得出来。**
       *
       * 列出来的时候带上「过期没过期」——到期由 Host 时钟说了算，
       * 而不是由那个已经不在了的进程说了算。
       */
      const nowMs = input.now();
      const out: LeaseRecord[] = [];
      for (const name of readdirSync(input.directory)) {
        if (!name.endsWith(".lease")) {
          continue;
        }
        const held = readHeld(join(input.directory, name));
        if (held === undefined) {
          continue;
        }
        out.push({
          id: held.leaseId,
          resource: held.resource,
          holder: held.holder,
          expiresAtMs: held.expiresAtMs,
          expired: held.expiresAtMs <= nowMs,
        });
      }
      return Object.freeze(out);
    },
  };
}
