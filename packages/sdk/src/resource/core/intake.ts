import { createPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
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
   *
   * **每一份各自成败。** 一份加不进来（越根、太大、读到一半文件变了）只让这一次
   * `add` 失败，这批照样开着，已经加进来的照样能发布。可以同时调多次：
   * 按调用顺序一份一份排着做，不报「正在忙」。
   */
  add(path: string, label?: string): Promise<IntakeItem>;
  /**
   * 整批发布**已经加进来的那几份**（`items`）。要么全部成为正式资源，要么一个都不是。
   * 排在还没做完的 `add` 后面。
   */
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
  readonly prepareCapacity?: (upcoming: number) => Promise<void> | undefined;
  /** A tool-owned batch may publish only while its call is active. */
  readonly assertActive?: () => void;
}

/**
 * 一批本机吸入。
 *
 * **硬边界**：字节不经过域代码；来源必须在授权根内；未发布读不出来；
 * 已加进来的那几份发布时全成或全不成。这几条配不掉，也没有插件能关。
 * 加不进来的那一份只让它自己那次 `add` 失败，不连坐这批。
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
  const rootRef = validateExactRef(deps.rootRef, "authorized-root");
  if (rootRef.revision !== 1) throw createPrologueError("ROOT_NOT_FOUND", "That directory grant revision is unavailable.");
  const items: IntakeItem[] = [];
  const stageIds: string[] = [];
  let state: IntakeBatchState = "open";
  let batchBytes = 0;
  // 排着的最后一件。同一批的 add / publish 一件一件做：计数、累计字节和「这批还开着」
  // 都只在一件事里判，不会两件同时看见同一个旧数。
  let tail: Promise<unknown> = Promise.resolve();

  const assertOpen = (what: string): void => {
    deps.assertActive?.();
    if (state !== "open") {
      throw createPrologueError(
        "RESOURCE_BATCH_FAILED",
        `This intake batch is ${state}; it cannot be ${what}.`,
      );
    }
  };

  const perform = <T>(what: string, operation: () => Promise<T>): Promise<T> => {
    const task = tail.then(() => {
      // 轮到它时再判：排队期间被取消或已发布的，不再做。
      assertOpen(what);
      return operation();
    });
    tail = task.catch(() => {});
    return task;
  };
  const assertCapacity = (): void => {
    if (deps.store.reservedBytes + batchBytes > deps.resourceLimits.maxTotalBytes) {
      throw createPrologueError("RESOURCE_CAPACITY_FULL", "Publishing this batch would pass the total resource capacity limit.");
    }
  };
  // One batch owns these until its Host acknowledges cleanup. No failed stage is publishable.
  const abandoned: { source: ExactRef<"intake-source">; stageId: string | undefined }[] = [];
  const discardAbandoned = async (): Promise<void> => {
    if (!abandoned.length) return;
    try {
      await host.discard({
        sources: abandoned.map(entry => entry.source),
        stageIds: abandoned.flatMap(entry => entry.stageId === undefined ? [] : [entry.stageId]),
      });
      abandoned.length = 0;
    } catch {
      throw createPrologueError("RESOURCE_BATCH_FAILED", "Intake cleanup is unconfirmed. Retry cleanup before closing this batch.");
    }
  };
  let publicationRequested = false;
  let unconfirmed: Set<IntakeItem> | undefined;
  let cleaning: Promise<void> | undefined;
  const discard = (): Promise<void> => {
    if (cleaning) return cleaning;
    const pending = unconfirmed ??= new Set(items);
    cleaning = Promise.allSettled([
      discardAbandoned(),
      ...[...pending].map(async item => {
        await deps.store.revoke(item.ref);
        pending.delete(item);
      }),
    ]).then(results => {
      if (results.some(result => result.status === "rejected")) {
        throw createPrologueError("RESOURCE_BATCH_FAILED", "Some intake resources still need cleanup. Retry cancellation.");
      }
    }).finally(() => { cleaning = undefined; });
    return cleaning;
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
        // 单份上限只看吸入自己的 `maxItemBytes`：字节不进 JS，内存暂存的
        // `publish.maxBytes` 管不到这里，拿它压低只会让 App 配的吸入上限不算数。
        const source = await host.open({
          rootRef,
          path,
          maxBytes: deps.limits.maxItemBytes,
        });

        let pendingStage: string | undefined;
        try {
          assertOpen("added to");
          if (batchBytes + source.byteLength > deps.limits.maxBatchBytes) {
            throw createPrologueError(
              "RESOURCE_LIMIT_EXCEEDED",
              "Adding that file would pass this batch's total byte limit.",
            );
          }

          const stageId = deps.newId();
          pendingStage = stageId;
          const receipt = await host.stage({ source: source.ref, stageId });
          assertOpen("added to");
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
                const target = { stageIds: [stageId], sources: [source.ref] };
                if (publicationRequested) await host.destroy(target);
                else await host.discard(target);
              },
            ),
            byteLength: receipt.byteLength,
            digest: receipt.digest,
            label: label ?? path,
            mediaType: receipt.mediaType,
          };
          Object.freeze(item.ref);
          stageIds.push(stageId);
          batchBytes += receipt.byteLength;
          items.push(Object.freeze(item));
          return item;
        } catch (error) {
          // Only this add owns the source. Other batches may be staging concurrently.
          abandoned.push({ source: source.ref, stageId: pendingStage });
          await discardAbandoned();
          throw error;
        }
      });
    },

    async publish(): Promise<readonly ResourceHandle[]> {
      return perform("published", async () => {
        if (abandoned.length) {
          await discardAbandoned();
          assertOpen("published");
        }
        if (items.length === 0) {
          throw createPrologueError("RESOURCE_BATCH_FAILED", "There is nothing in this batch to publish.");
        }
        // Host 那边是整批原子的。它失败了这里就一个都不标已发布。
        const sweep = deps.prepareCapacity?.(batchBytes);
        if (sweep) {
          await sweep;
          assertOpen("published");
        }
        assertCapacity();
        try {
          publicationRequested = true;
          await host.publish({ stageIds });
          assertOpen("published");
          // Another batch or a memory-backed resource may have consumed capacity during Host I/O.
          assertCapacity();
          const handles = deps.store.publishHostBatch(items.map(item => item.ref));
          state = "published";
          return handles.map(handle => ({ ...handle, ref: { ...handle.ref } }));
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
      // 先改状态再丢弃：丢弃失败也不能让这批回到「还能发布」。排着的那几件轮到时
      // 看见已取消就不做；正在做的那一件等它收口，它暂存下的也一并丢掉。
      await tail;
      await discard();
    },
  };
}
