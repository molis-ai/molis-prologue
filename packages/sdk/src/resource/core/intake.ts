import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { HostIntake } from "../../host/core/index.js";
import type { ResourceHandle, ResourceLimits, ResourceStore } from "./publish.js";

/** 一批最多几份。**在签发来源之前就拦**，不是收下再退。 */
export interface IntakeLimits {
  readonly maxItemsPerBatch: number;
  readonly maxItemBytes: number;
  readonly maxBatchBytes: number;
}

export const DEFAULT_INTAKE_LIMITS: IntakeLimits = {
  maxItemsPerBatch: 30,
  maxItemBytes: 32 * 1024 * 1024,
  maxBatchBytes: 256 * 1024 * 1024,
};

export interface IntakeItem {
  readonly ref: ExactRef<"resource">;
  readonly byteLength: number;
  readonly digest: string;
  readonly label: string;
  /** Host 按魔数嗅出来的类型。**不是从扩展名猜的。** */
  readonly mediaType: string;
}

export type IntakeBatchState = "open" | "published" | "cancelled";

export interface IntakeBatch {
  readonly state: IntakeBatchState;
  readonly items: readonly IntakeItem[];
  /**
   * 把一份本地文件加进这批。**字节直接从 Host 磁盘进 Host 暂存**——
   * 这个调用不返回字节，也没有别的入口能拿到整份。
   */
  add(path: string, label?: string): Promise<IntakeItem>;
  /** 整批发布。要么全部成为正式资源，要么一个都不是。 */
  publish(): Promise<readonly ResourceHandle[]>;
  /** 取消。已写的暂存变成可回收孤儿，读正式资源失败。 */
  cancel(): Promise<void>;
}

export interface IntakeDeps {
  readonly intake: HostIntake | undefined;
  readonly store: ResourceStore;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly newId: () => string;
  readonly limits: IntakeLimits;
  readonly resourceLimits: ResourceLimits;
}

/**
 * 一批本机吸入。
 *
 * **硬边界**：字节不经过域代码；来源必须在授权根内；未发布读不出来；
 * 整批全成或全不成。这几条配不掉，也没有插件能关。
 */
export function beginIntake(deps: IntakeDeps): IntakeBatch {
  if (deps.intake === undefined) {
    // 没挂上就明确不可用，**外部副作用为零**——不是悄悄退回读整份文件。
    throw createPrologueError(
      "HOST_CAPABILITY_MISSING",
      "This Host cannot take in local files; resource.intake is not present.",
    );
  }
  const host = deps.intake;
  const items: IntakeItem[] = [];
  const stageIds: string[] = [];
  let state: IntakeBatchState = "open";
  let batchBytes = 0;
  let pending: Promise<unknown> | undefined;

  const assertOpen = (what: string): void => {
    if (state !== "open") {
      throw createPrologueError(
        "RESOURCE_BATCH_FAILED",
        `This intake batch is ${state}; it cannot be ${what}.`,
      );
    }
  };

  const perform = <T>(what: string, operation: () => Promise<T>): Promise<T> => {
    assertOpen(what);
    if (pending) throw createPrologueError("RESOURCE_BATCH_FAILED", "This intake batch already has an operation in progress.");
    const task = operation(); pending = task;
    void task.then(() => { pending = undefined; }, () => { pending = undefined; });
    return task;
  };
  const assertCapacity = (): void => {
    if (deps.store.publishedBytes + batchBytes > deps.resourceLimits.maxTotalBytes) {
      throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", "Publishing this batch would pass the total resource capacity limit.");
    }
  };
  const discard = async (): Promise<void> => {
    const cleanup = await Promise.allSettled([
      host.discard({ stageIds }),
      ...items.map(item => deps.store.revoke(item.ref)),
    ]);
    const failed = cleanup.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
  };

  return {
    get state() {
      return state;
    },
    get items() {
      return [...items];
    },

    async add(path: string, label?: string): Promise<IntakeItem> {
      return perform("added to", async () => {
        if (items.length >= deps.limits.maxItemsPerBatch) {
          throw createPrologueError(
            "RESOURCE_LIMIT_EXCEEDED",
            `An intake batch may hold at most ${deps.limits.maxItemsPerBatch} items.`,
          );
        }

        // 签发来源。越根、符号链接逃逸和单份超限都在这一步失败，
        // **一个字节都还没读**——上限交给 Host，让它在 fstat 那一刻就判。
        // 两个上限都得过：一批的单份上限，和资源库自己的单份上限。
        // 取更严的那个交给 Host——**这样 `adoptHostBytes` 就不可能在字节
        // 已经搬完之后才拒绝**，否则那份暂存会被发布出去而没人引用它。
        const source = await host.open({
          rootRef: deps.rootRef,
          path,
          maxBytes: Math.min(deps.limits.maxItemBytes, deps.resourceLimits.maxBytes),
      });

      assertOpen("added to");
      if (batchBytes + source.byteLength > deps.limits.maxBatchBytes) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          "Adding that file would pass this batch's total byte limit.",
        );
      }

      const stageId = deps.newId();
      stageIds.push(stageId);
      const receipt = await host.stage({ source: source.ref, stageId });
      assertOpen("added to");
      batchBytes += receipt.byteLength;
      const item: IntakeItem = {
        ref: deps.store.adoptHostBytes(
          {
            stageId,
            byteLength: receipt.byteLength,
            digest: receipt.digest,
            label: label ?? path,
            mediaType: receipt.mediaType,
          },
          // 读回也走 Host。**这是唯一一条能拿到字节的路，而且它是有界的。**
          (offset, length) => host.read({ stageId, offset, length }),
          // 作废也走 Host：先废这一条的密钥，再删文件。
          async () => {
            await host.destroy({ stageIds: [stageId] });
          },
        ),
        byteLength: receipt.byteLength,
        digest: receipt.digest,
        label: label ?? path,
        mediaType: receipt.mediaType,
      };
      items.push(item);
      return item;
      });
    },

    async publish(): Promise<readonly ResourceHandle[]> {
      return perform("published", async () => {
        if (items.length === 0) {
          throw createPrologueError("RESOURCE_BATCH_FAILED", "There is nothing in this batch to publish.");
        }
        // Host 那边是整批原子的。它失败了这里就一个都不标已发布。
        assertCapacity();
        try {
          await host.publish({ stageIds });
          assertOpen("published");
          // Another batch or a memory-backed resource may have consumed capacity during Host I/O.
          assertCapacity();
          const handles = deps.store.publishHostBatch(items.map(item => item.ref));
          state = "published";
          return handles;
        } catch (error) {
          state = "cancelled";
          await discard();
          throw error;
        }
      });
    },

    async cancel(): Promise<void> {
      if (state === "published") return;
      state = "cancelled";
      // 先改状态再丢弃：丢弃失败也不能让这批回到「还能发布」。
      await pending?.catch(() => {});
      await discard();
    },
  };
}
