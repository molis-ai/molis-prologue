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

const lifecycleHooks = new WeakMap<
  ResourceLifecycle,
  {
    readonly markPurged: (ref: ExactRef<"resource">) => void;
    readonly markRevoking: (ref: ExactRef<"resource">, createIfMissing: boolean) => void;
  }
>();

/**
 * 模块内部出口：物理撤销成功后把生命周期同步标成终态 `"purged"` 并清掉租约。
 *
 * 不放上公开 `ResourceLifecycle` 接口，避免调用方绕过物理销毁直接标已清。
 */
export function markLifecyclePurged(life: ResourceLifecycle, ref: ExactRef<"resource">): void {
  lifecycleHooks.get(life)?.markPurged(ref);
}

/**
 * 模块内部出口：撤销已对读者隐藏资源、等待物理销毁前先将生命周期置为 `"orphan"` 并清租约。
 * 若物理销毁失败，`assertUsable`/`lifeOf`/`lease` 立即与存储一致表现不可用，且后续 `collect()` 会重试物理销毁。
 */
export function markLifecycleRevoking(
  life: ResourceLifecycle,
  ref: ExactRef<"resource">,
  createIfMissing = false,
): void {
  lifecycleHooks.get(life)?.markRevoking(ref, createIfMissing);
}

export function createResourceLifecycle(): ResourceLifecycle {
  const tracked = new Map<string, Tracked>();
  const leases = new Map<string, Lease>();
  let nextLease = 1;
  let collectTail: Promise<void> = Promise.resolve();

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

  /** 清理过期租约，或摘掉指定资源名下的全部租约。 */
  const pruneLeases = (nowMs?: number, refId?: string): void => {
    for (const [id, lease] of leases) {
      if ((nowMs !== undefined && lease.expiresAtMs <= nowMs) || (refId !== undefined && lease.ref.id === refId)) {
        leases.delete(id);
      }
    }
  };

  const stateAt = (entry: Tracked, nowMs: number): ResourceLifeState => {
    if (entry.state !== "live") {
      return entry.state;
    }
    return entry.expiresAtMs !== undefined && entry.expiresAtMs <= nowMs ? "expired" : "live";
  };

  const life: ResourceLifecycle = {
    track(ref, options): void {
      const held = tracked.get(ref.id);
      if (held !== undefined && (held.state === "purged" || held.state === "orphan")) {
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          `That resource is ${held.state}; it cannot be tracked again.`,
        );
      }
      if (held !== undefined) {
        // 原地更新保留窗口，保证并发 `collect()` 在 await 恢复后重读到最新到期时刻。
        held.expiresAtMs = options?.expiresAtMs;
        return;
      }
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
      // 已发布存活或已终态清除的条目不得被迟到的 discard 覆盖成孤儿。
      if (held.state === "purged" || held.state === "live") {
        return;
      }
      held.state = "orphan";
    },

    lease(input): Lease {
      const held = tracked.get(input.ref.id);
      if (held === undefined || held.state === "purged" || held.state === "orphan") {
        // 给一份已经清掉或待清理的东西发租约，等于让调用方以为它还在。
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

    collect(input): Promise<CollectReceipt> {
      const run = async (): Promise<CollectReceipt> => {
        pruneLeases(input.nowMs);
        const purged: ExactRef<"resource">[] = [];
        const heldByLease: ExactRef<"resource">[] = [];

        for (const id of [...tracked.keys()]) {
          const entry = tracked.get(id);
          if (entry === undefined) {
            continue;
          }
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
          const current = tracked.get(id);
          if (current !== undefined) {
            current.state = "purged";
          }
          pruneLeases(input.nowMs, entry.ref.id);
          purged.push(entry.ref);
        }

        return { purged, heldByLease };
      };
      const result = collectTail.then(run, run);
      collectTail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };

  lifecycleHooks.set(life, {
    markPurged(ref): void {
      const held = tracked.get(ref.id);
      if (held !== undefined) {
        held.state = "purged";
      }
      pruneLeases(undefined, ref.id);
    },
    markRevoking(ref, createIfMissing): void {
      const held = tracked.get(ref.id);
      if (held !== undefined) {
        if (held.state !== "purged") {
          held.state = "orphan";
        }
      } else if (createIfMissing) {
        tracked.set(ref.id, { ref, state: "orphan", expiresAtMs: undefined });
      }
      pruneLeases(undefined, ref.id);
    },
  });

  return life;
}
