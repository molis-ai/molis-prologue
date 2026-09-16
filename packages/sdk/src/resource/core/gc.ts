import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * 一份租约。**谁在用它，就由谁说了算**——GC 自己判断不出「还在用」。
 *
 * 租约有到期时间。过期的租约**不算还在用**：一个崩掉的 Run 不该让
 * 它引用过的资源永远留在盘上。
 */
export interface Lease {
  readonly id: string;
  readonly ref: ExactRef<"resource">;
  /** 谁持有：Session、Run、还是一次吸入。出现在回执里，便于对账。 */
  readonly holder: string;
  readonly expiresAtMs: number;
}

export type ResourceLifeState = "live" | "expired" | "orphan" | "purged";

export interface ResourceLife {
  readonly ref: ExactRef<"resource">;
  readonly state: ResourceLifeState;
  /** 到点之后回放和绑定都失败。`undefined` 表示不过期。 */
  readonly expiresAtMs: number | undefined;
  readonly leases: number;
}

/** 一次回收的回执。**说得出清了什么、为什么没清**。 */
export interface CollectReceipt {
  /** 按密钥作废掉的。旧字节再也拼不出来。 */
  readonly purged: readonly ExactRef<"resource">[];
  /** 过窗口但还被引用着，所以留下的。 */
  readonly heldByLease: readonly ExactRef<"resource">[];
}

export interface ResourceLifecycle {
  /** 登记一份新发布的资源。 */
  track(ref: ExactRef<"resource">, options?: { readonly expiresAtMs?: number }): void;
  /** 标成孤儿：取消或崩溃留下的未发布块。 */
  markOrphan(ref: ExactRef<"resource">): void;
  lease(input: {
    readonly ref: ExactRef<"resource">;
    readonly holder: string;
    readonly expiresAtMs: number;
  }): Lease;
  release(leaseId: string): void;
  inspect(ref: ExactRef<"resource">, nowMs: number): ResourceLife | undefined;
  /**
   * 派出/回放之前核一次。过期是**稳定错误**，不是空正文——
   * 返回空会让下游以为这份资源本来就没内容。
   */
  assertUsable(ref: ExactRef<"resource">, nowMs: number): void;
  /**
   * 跑一次回收。**只碰无租约且过了保留窗口的**。
   * 真正的物理清除由 `purge` 回调按密钥作废——GC 自己不删字节。
   * 销毁失败则这一份不能标成已清，整次回收也不能报成功。
   */
  collect(input: {
    readonly nowMs: number;
    readonly purge: (ref: ExactRef<"resource">) => void | Promise<void>;
  }): Promise<CollectReceipt>;
}

interface Tracked {
  readonly ref: ExactRef<"resource">;
  state: ResourceLifeState;
  expiresAtMs: number | undefined;
}

export function createResourceLifecycle(): ResourceLifecycle {
  const tracked = new Map<string, Tracked>();
  const leases = new Map<string, Lease>();
  let nextLease = 1;

  /** 只数**还没过期**的租约。崩掉的持有者不该让资源永远留着。 */
  const liveLeases = (refId: string, nowMs: number): number => {
    let count = 0;
    for (const lease of leases.values()) {
      if (lease.ref.id === refId && lease.expiresAtMs > nowMs) {
        count += 1;
      }
    }
    return count;
  };

  const stateAt = (entry: Tracked, nowMs: number): ResourceLifeState => {
    if (entry.state !== "live") {
      return entry.state;
    }
    return entry.expiresAtMs !== undefined && entry.expiresAtMs <= nowMs ? "expired" : "live";
  };

  return {
    track(ref, options): void {
      tracked.set(ref.id, {
        ref,
        state: "live",
        expiresAtMs: options?.expiresAtMs,
      });
    },

    markOrphan(ref): void {
      const held = tracked.get(ref.id);
      if (held === undefined) {
        tracked.set(ref.id, { ref, state: "orphan", expiresAtMs: undefined });
        return;
      }
      held.state = "orphan";
    },

    lease(input): Lease {
      const held = tracked.get(input.ref.id);
      if (held === undefined || held.state === "purged") {
        // 给一份已经清掉的东西发租约，等于让调用方以为它还在。
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "That resource is not available; a lease cannot be taken on it.",
        );
      }
      const lease: Lease = {
        id: `lease-${nextLease.toString(36)}`,
        ref: input.ref,
        holder: input.holder,
        expiresAtMs: input.expiresAtMs,
      };
      nextLease += 1;
      leases.set(lease.id, lease);
      return lease;
    },

    release(leaseId): void {
      leases.delete(leaseId);
    },

    inspect(ref, nowMs): ResourceLife | undefined {
      const held = tracked.get(ref.id);
      if (held === undefined) {
        return undefined;
      }
      return {
        ref: held.ref,
        state: stateAt(held, nowMs),
        expiresAtMs: held.expiresAtMs,
        leases: liveLeases(ref.id, nowMs),
      };
    },

    assertUsable(ref, nowMs): void {
      const held = tracked.get(ref.id);
      if (held === undefined) {
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "That resource is not published; it cannot be replayed or bound.",
        );
      }
      const state = stateAt(held, nowMs);
      if (state === "expired") {
        throw createPrologueError(
          "RESOURCE_EXPIRED",
          "That resource passed its retention window; it cannot be replayed or sent.",
        );
      }
      if (state !== "live") {
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          `That resource is ${state}; it cannot be replayed or sent.`,
        );
      }
    },

    async collect(input): Promise<CollectReceipt> {
      const purged: ExactRef<"resource">[] = [];
      const heldByLease: ExactRef<"resource">[] = [];

      for (const entry of tracked.values()) {
        const state = stateAt(entry, input.nowMs);
        /*
         * 只有过期的和孤儿才是回收对象。还活着的一律不碰。
         *
         * **收过的也在这一条里**：`stateAt` 对已经作废的那些直接回
         * `purged`，所以它们过不了这一关。不用再单写一道——多写的那道
         * 永远不会真的挡下任何东西。
         */
        if (state !== "expired" && state !== "orphan") {
          continue;
        }
        if (liveLeases(entry.ref.id, input.nowMs) > 0) {
          // 有人还在用。**引用方决定「还在用」，GC 说了不算。**
          heldByLease.push(entry.ref);
          continue;
        }
        // 先真正作废，成功了才标 purged。失败必须失败，不能报已经清掉。
        await input.purge(entry.ref);
        entry.state = "purged";
        purged.push(entry.ref);
      }

      return { purged, heldByLease };
    },
  };
}
