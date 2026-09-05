import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { createResourceLifecycle, type ResourceLifecycle, type CollectReceipt, type Lease, type ResourceLife } from "./gc.js";
import {
  createLineageGraph,
  type DerivationKind,
  type LineageEdge,
  type LineageGraph,
  type LineageWalk,
  type ResourceRole,
} from "./lineage.js";

/**
 * 大正文对外**只给精确引用**。事件、错误、任务图里都不放整段正文——
 * 一次把整份塞进内存就是这一块要挡住的事。
 */
export type ResourceMediaKind = "text" | "binary" | "json";

export interface ResourceDeclaration {
  readonly mediaKind: ResourceMediaKind;
  /** 声明的总字节数。超限在**分配阶段**就失败，不等到撑爆内存。 */
  readonly byteLength: number;
  /** 人能看的简短说明。不是正文。 */
  readonly label: string;
}

export interface ResourceHandle {
  readonly ref: ExactRef<"resource">;
  readonly mediaKind: ResourceMediaKind;
  readonly byteLength: number;
  readonly label: string;
}

export interface ResourceChunk {
  readonly offset: number;
  readonly bytes: Uint8Array;
  /** 还有没有后续块。 */
  readonly done: boolean;
}

/** 容量上限。单块、累计、同时打开的暂存数都有界。 */
export interface ResourceLimits {
  readonly maxBytes: number;
  readonly maxChunkBytes: number;
  readonly maxOpenStages: number;
  readonly maxTotalBytes: number;
}

export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  maxBytes: 8 * 1024 * 1024,
  maxChunkBytes: 64 * 1024,
  maxOpenStages: 16,
  maxTotalBytes: 64 * 1024 * 1024,
};

export interface ResourceStage {
  readonly ref: ExactRef<"resource">;
  /** 往暂存块里写。写满声明的字节数才能发布。 */
  write(bytes: Uint8Array): void;
  /** 原子发布。成功之后才可按引用读；失败则仍不可读。 */
  publish(): ResourceHandle;
  /** 放弃暂存。未发布的块不能被当成成功结果读出。 */
  discard(): void;
}

/** Host 侧持有字节的资源。JS 只记引用、长度和摘要。 */
export interface HostBackedInput {
  readonly stageId: string;
  readonly byteLength: number;
  readonly digest: string;
  readonly label: string;
  readonly mediaType: string;
}

/** 派出时要用的东西：**哪一份、什么类型**。不含字节。 */
export interface HostBackedRef {
  readonly stageId: string;
  readonly mediaType: string;
}

/**
 * 血缘与生命期的落盘口。
 *
 * **只落「已发布的边」和「保留窗口」这两样。**
 * 租约**不落**——需求要求「重启后租约必须重新申明」：一个上次进程里
 * 持着租约的 Run 已经不在了，把它的租约读回来等于让资源永远清不掉。
 */
export interface ResourcePersistence {
  load(): Promise<{
    readonly edges: readonly LineageEdge[];
    readonly originals: readonly string[];
    readonly expiries: readonly { readonly id: string; readonly atMs: number }[];
  } | undefined>;
  save(state: {
    readonly edges: readonly LineageEdge[];
    readonly originals: readonly string[];
    readonly expiries: readonly { readonly id: string; readonly atMs: number }[];
  }): Promise<void>;
}

export interface ResourceStore {
  stage(declaration: ResourceDeclaration): ResourceStage;
  /**
   * 收下一份**字节在 Host 里**的资源。还没发布，读不出来。
   * `readChunk` 由吸入侧接上——store 自己不认识 Host。
   */
  adoptHostBytes(
    input: HostBackedInput,
    readChunk: (offset: number, length: number) => Promise<{ bytes: Uint8Array; done: boolean }>,
    /** 作废这一份的 Host 侧字节和密钥。撤销与回收都会调它。 */
    destroy: () => Promise<void>,
  ): ExactRef<"resource">;
  /** 把已收下的 Host 资源标成已发布。整批原子由吸入侧保证。 */
  publishHostBytes(ref: ExactRef<"resource">): ResourceHandle;
  /**
   * 分块读，**两种背书都走这一条**。
   *
   * 同步的 `read` 只服务字节在 JS 里的那种；Host 持有的字节取不到就得
   * 说清楚是为什么，不能返回空或假装没发布。
   */
  readChunk(ref: ExactRef<"resource">, offset: number, length?: number): Promise<ResourceChunk>;
  /** 按精确引用取句柄。未发布或已放弃的取不到。 */
  inspect(ref: ExactRef<"resource">): ResourceHandle | undefined;
  /** 分块读。一次最多 `maxChunkBytes`，不把整份返回。 */
  read(ref: ExactRef<"resource">, offset: number, length?: number): ResourceChunk;
  /** 当前累计已发布字节数，用来判累计上限。 */
  readonly publishedBytes: number;
  /**
   * 发布一份派生结果并挂上父引用。**这是血缘边唯一的写入口**——
   * 没有别的地方能把一份资源改标成原件。
   */
  stageDerived(
    declaration: ResourceDeclaration,
    from: { readonly parent: ExactRef<"resource">; readonly kind: DerivationKind },
  ): ResourceStage;
  /** 从孩子往上走。断了看得出来。 */
  lineageOf(ref: ExactRef<"resource">): LineageWalk;
  /**
   * 派出前核对：这份能不能以 `as` 这个身份被用。
   * **硬失败，不降级**——预览冒充原件和原件顶替预览都挡。
   */
  assertUsableAs(ref: ExactRef<"resource">, as: ResourceRole): void;
  /** 父母被撤：密钥作废、过期或删除之后，孩子不能再装成有来源。 */
  revoke(ref: ExactRef<"resource">): void;
  /**
   * 这份资源在 Host 暂存里的位置和类型。**不返回字节**——
   * 派出时由 Host 自己去取。字节在 JS 里的资源没有这个。
   */
  hostRefOf(ref: ExactRef<"resource">): HostBackedRef | undefined;
  /**
   * 这些资源的寿命账：谁还握着、谁过了保留窗口。
   *
   * **就是 store 自己那一本**，不是另开一本——两本的话，一边说
   * 「还有人握着」另一边照样作废，而作废是不可逆的。
   */
  readonly life: ResourceLifecycle;
  /** 给一份资源定保留窗口。到点后回放和绑定都失败。 */
  expireAt(ref: ExactRef<"resource">, atMs: number): void;
  /** 申明「我还在用它」。**GC 判断不出这件事，只有引用方知道。** */
  lease(input: {
    readonly ref: ExactRef<"resource">;
    readonly holder: string;
    readonly expiresAtMs: number;
  }): Lease;
  releaseLease(leaseId: string): void;
  lifeOf(ref: ExactRef<"resource">, nowMs: number): ResourceLife | undefined;
  /** 跑一次回收。持租约的和还没过期的都不碰。 */
  collect(nowMs: number): CollectReceipt;
  /** 派出/回放前核一次：过期或已清就是稳定错误。 */
  assertUsable(ref: ExactRef<"resource">, nowMs: number): void;
  /**
   * 从盘上把已发布的血缘和保留窗口读回来。
   *
   * **在 `createRuntime` 里叫一次。** 不叫就等于每次重启血缘都是空的——
   * 那样一份预览会因为「找不到父母」而被判成断链，明明它的原件还在。
   */
  hydrate(): Promise<void>;
  /** 等血缘落盘落完。关机和测试用。 */
  settle(): Promise<void>;
}

interface Staged {
  readonly declaration: ResourceDeclaration;
  readonly parts: Uint8Array[];
  filled: number;
  published: boolean;
}

interface HostBacked {
  readonly handle: ResourceHandle;
  readonly digest: string;
  readonly stageId: string;
  readonly mediaType: string;
  readonly readChunk: (offset: number, length: number) => Promise<{ bytes: Uint8Array; done: boolean }>;
  /**
   * 让 Host 销毁这一份：**先废那一条的密钥，再删文件**。
   *
   * 从 JS 这张表里拿掉**不等于**作废——字节在 Host 那边。没有这个钩子，
   * 「按密钥作废」就只是一句注释。
   */
  readonly destroy: () => Promise<void>;
  published: boolean;
}

export function createResourceStore(
  newId: () => string,
  limits: ResourceLimits = DEFAULT_RESOURCE_LIMITS,
  persistence?: ResourcePersistence,
): ResourceStore {
  const staged = new Map<string, Staged>();
  const published = new Map<string, { handle: ResourceHandle; bytes: Uint8Array }>();
  // 字节在 Host 里的那些。**不和上面那张表混**——混了就迟早有人
  // 从这张表里 `.bytes` 一把拿走整份。
  const hostBacked = new Map<string, HostBacked>();
  const lineage: LineageGraph = createLineageGraph();
  // 落盘用的账。**只记已发布的边和保留窗口**，不记租约。
  const originals: string[] = [];
  const edges: LineageEdge[] = [];
  const expiries = new Map<string, number>();

  /**
   * 把整份账落盘。
   *
   * **写入串行，且只写最后那一份。** 第一版是「每次改都 fire-and-forget
   * 存一次」——两次发布挨得近时，两个 `save` 同时在飞，各自读到同一个
   * 版本号，后一个撞 CAS 冲突被静默丢掉。于是盘上少了一条边，而在这个
   * 进程里一切看着都正常，只有重启之后才发现血缘断了。
   *
   * 所以：一个写者 + 一个「还脏着」的标记。合并写掉的中间态无所谓——
   * 我们存的是整份快照，不是增量。
   */
  let writing: Promise<void> | undefined;
  let dirty = false;

  const flush = (): void => {
    if (persistence === undefined) {
      return;
    }
    dirty = true;
    if (writing !== undefined) {
      return;
    }
    const pump = async (): Promise<void> => {
      while (dirty) {
        dirty = false;
        try {
          await persistence.save({
            edges: [...edges],
            originals: [...originals],
            expiries: [...expiries].map(([id, atMs]) => ({ id, atMs })),
          });
        } catch {
          // 落不下去就是落不下去。不吞掉「已经发布」这个事实——
          // 正文本来就在别处；下一次改动会再试整份快照。
          break;
        }
      }
      writing = undefined;
    };
    writing = pump();
  };

  /** 等落盘落完。测试和关机用——**不是让业务代码等 I/O 的口子**。 */
  const settle = async (): Promise<void> => {
    while (writing !== undefined) {
      await writing;
    }
  };
  const life = createResourceLifecycle();
  // 还没发布的派生边先记在这里。**未发布的派生不进血缘图。**
  const pendingParent = new Map<string, { parent: ExactRef<"resource">; kind: DerivationKind }>();
  let publishedBytes = 0;

  const store: ResourceStore = {
    get publishedBytes() {
      return publishedBytes;
    },

    stage(declaration: ResourceDeclaration): ResourceStage {
      if (!Number.isInteger(declaration.byteLength) || declaration.byteLength < 0) {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "A resource needs a byte length.");
      }
      // 超限在分配阶段就失败，而不是先收下再撑爆。
      if (declaration.byteLength > limits.maxBytes) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          `A single resource may not exceed ${limits.maxBytes} bytes.`,
        );
      }
      if (publishedBytes + declaration.byteLength > limits.maxTotalBytes) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          "Publishing this resource would pass the total capacity limit.",
        );
      }
      const open = [...staged.values()].filter((entry) => !entry.published).length;
      if (open >= limits.maxOpenStages) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          `Only ${limits.maxOpenStages} staged resources may be open at once.`,
        );
      }

      const ref = mintRef("resource", newId());
      const entry: Staged = { declaration, parts: [], filled: 0, published: false };
      staged.set(ref.id, entry);

      return {
        ref,
        write(bytes: Uint8Array): void {
          if (entry.published) {
            throw createPrologueError("RESOURCE_NOT_PUBLISHED", "This resource was already published.");
          }
          if (entry.filled + bytes.byteLength > entry.declaration.byteLength) {
            throw createPrologueError(
              "RESOURCE_LIMIT_EXCEEDED",
              "This write would exceed the declared byte length.",
            );
          }
          entry.parts.push(new Uint8Array(bytes));
          entry.filled += bytes.byteLength;
        },
        publish(): ResourceHandle {
          if (entry.published) {
            throw createPrologueError("RESOURCE_NOT_PUBLISHED", "This resource was already published.");
          }
          // 摘要对不上就不发布：要么完整新值，要么完整旧值，
          // 不留下「看起来成功、内容残缺」的资源。
          if (entry.filled !== entry.declaration.byteLength) {
            throw createPrologueError(
              "RESOURCE_DECLARATION_INVALID",
              `This resource declared ${entry.declaration.byteLength} bytes but staged ${entry.filled}.`,
            );
          }
          const bytes = new Uint8Array(entry.filled);
          let at = 0;
          for (const part of entry.parts) {
            bytes.set(part, at);
            at += part.byteLength;
          }
          const handle: ResourceHandle = {
            ref,
            mediaKind: entry.declaration.mediaKind,
            byteLength: entry.declaration.byteLength,
            label: entry.declaration.label,
          };
          // 原子：published 里出现的那一刻才可读。
          published.set(ref.id, { handle, bytes });
          // 发布这一刻才进血缘图：未发布的派生不该能被指向。
          const from = pendingParent.get(ref.id);
          if (from === undefined) {
            lineage.recordOriginal(ref);
            originals.push(ref.id);
          } else {
            const edge = { child: ref, parent: from.parent, kind: from.kind };
            lineage.recordDerived(edge);
            edges.push(edge);
            pendingParent.delete(ref.id);
          }
          flush();
          life.track(ref);
          publishedBytes += bytes.byteLength;
          entry.published = true;
          staged.delete(ref.id);
          return handle;
        },
        discard(): void {
          staged.delete(ref.id);
          // 放弃的派生不留边。
          pendingParent.delete(ref.id);
          // 取消或崩溃留下的是孤儿：读不出来，且可以被回收。
          life.markOrphan(ref);
        },
      };
    },

    adoptHostBytes(input, readChunk, destroy): ExactRef<"resource"> {
      if (input.byteLength > limits.maxBytes) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          `A single resource may not exceed ${limits.maxBytes} bytes.`,
        );
      }
      const ref = mintRef("resource", newId());
      hostBacked.set(ref.id, {
        handle: { ref, mediaKind: "binary", byteLength: input.byteLength, label: input.label },
        digest: input.digest,
        stageId: input.stageId,
        mediaType: input.mediaType,
        readChunk,
        destroy,
        published: false,
      });
      return ref;
    },

    publishHostBytes(ref: ExactRef<"resource">): ResourceHandle {
      const held = hostBacked.get(ref.id);
      if (held === undefined) {
        throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource was not taken in from a Host.");
      }
      held.published = true;
      // 吸进来的是原件。它可以被指向。
      lineage.recordOriginal(ref);
      originals.push(ref.id);
      life.track(ref);
      flush();
      publishedBytes += held.handle.byteLength;
      return held.handle;
    },

    async readChunk(ref, offset, length): Promise<ResourceChunk> {
      const backed = hostBacked.get(ref.id);
      if (backed !== undefined) {
        if (!backed.published) {
          throw createPrologueError(
            "RESOURCE_NOT_PUBLISHED",
            "That resource is not published; a staged block cannot be read as a finished resource.",
          );
        }
        const want = Math.min(length ?? limits.maxChunkBytes, limits.maxChunkBytes);
        const got = await backed.readChunk(offset, want);
        return { offset, bytes: got.bytes, done: got.done };
      }
      return store.read(ref, offset, length);
    },

    stageDerived(declaration, from): ResourceStage {
      // 父母得已经发布。指向一份还不存在的原件等于让孩子自称有来源。
      if (store.inspect(from.parent) === undefined) {
        throw createPrologueError(
          "RESOURCE_LINEAGE_BROKEN",
          "That parent resource is not published; a derivation cannot point at it.",
        );
      }
      const stage = store.stage(declaration);
      pendingParent.set(stage.ref.id, from);
      return stage;
    },

    hostRefOf(ref): HostBackedRef | undefined {
      const backed = hostBacked.get(ref.id);
      if (backed === undefined || !backed.published) {
        return undefined;
      }
      return { stageId: backed.stageId, mediaType: backed.mediaType };
    },

    lineageOf(ref): LineageWalk {
      return lineage.walk(ref);
    },

    assertUsableAs(ref, as): void {
      lineage.assertUsableAs(ref, as);
    },

    revoke(ref): void {
      lineage.revoke(ref);
      /*
       * Host 手里那份也要作废。
       *
       * 只撤销血缘的话，密文和它的密钥都还在——「撤销」就只是让 JS 忘了
       * 它在哪。**故意不 await**：撤销是同步语义，而销毁失败不该把撤销
       * 变成没发生。失败会被 Host 自己记下。
       */
      const backed = hostBacked.get(ref.id);
      if (backed !== undefined) {
        void backed.destroy();
      }
      /*
       * 字节在 JS 这一侧的那种，**这里就是「按密钥作废」的等价物**：
       * 把它从表里拿掉。
       *
       * 不拿掉的话，一份已经撤销的资源照样读得出正文——而「撤销」
       * 的整个意思就是「读不出来了」。Host 那种走的是销毁密钥，这种
       * 没有密钥可销，那就销掉字节本身。
       */
      published.delete(ref.id);
    },

    life,

    assertUsable(ref, nowMs): void {
      life.assertUsable(ref, nowMs);
    },

    expireAt(ref, atMs): void {
      life.track(ref, { expiresAtMs: atMs });
      expiries.set(ref.id, atMs);
      flush();
    },

    settle,

    async hydrate(): Promise<void> {
      const held = await persistence?.load();
      if (held === undefined) {
        return;
      }
      // 顺序有讲究：**先原件再派生**。反过来 `recordDerived` 会因为
      // 「父母不在图里」而拒掉——那是对的判断，只是喂的顺序错了。
      for (const id of held.originals) {
        const ref = mintRef("resource", id);
        lineage.recordOriginal(ref);
        if (!originals.includes(id)) {
          originals.push(id);
        }
        life.track(ref);
      }
      for (const edge of held.edges) {
        lineage.recordDerived(edge);
        edges.push(edge);
        life.track(edge.child);
      }
      for (const { id, atMs } of held.expiries) {
        life.track(mintRef("resource", id), { expiresAtMs: atMs });
        expiries.set(id, atMs);
      }
    },

    lease(input): Lease {
      return life.lease(input);
    },

    releaseLease(leaseId): void {
      life.release(leaseId);
    },

    lifeOf(ref, nowMs): ResourceLife | undefined {
      return life.inspect(ref, nowMs);
    },

    collect(nowMs): CollectReceipt {
      return life.collect({
        nowMs,
        // 按密钥作废：从两张表里都拿掉，旧字节再拼不出来。
        purge: (ref) => {
          const backed = hostBacked.get(ref.id);
          if (backed !== undefined) {
            publishedBytes -= backed.handle.byteLength;
            // **真的去废那一条的密钥**，不是只从这张表里拿掉。
            void backed.destroy();
          }
          const inMemory = published.get(ref.id);
          if (inMemory !== undefined) {
            publishedBytes -= inMemory.bytes.byteLength;
          }
          hostBacked.delete(ref.id);
          published.delete(ref.id);
          lineage.revoke(ref);
          // 清掉的不再留在落盘账上——留着会让重启后又「活」回来。
          const atOriginal = originals.indexOf(ref.id);
          if (atOriginal >= 0) {
            originals.splice(atOriginal, 1);
          }
          for (let at = edges.length - 1; at >= 0; at -= 1) {
            if (edges[at]?.child.id === ref.id || edges[at]?.parent.id === ref.id) {
              edges.splice(at, 1);
            }
          }
          expiries.delete(ref.id);
          flush();
        },
      });
    },

    inspect(ref: ExactRef<"resource">): ResourceHandle | undefined {
      const backed = hostBacked.get(ref.id);
      if (backed !== undefined) {
        return backed.published ? backed.handle : undefined;
      }
      return published.get(ref.id)?.handle;
    },

    read(ref: ExactRef<"resource">, offset: number, length?: number): ResourceChunk {
      if (hostBacked.has(ref.id)) {
        // 说实话：不是「没发布」，是字节根本不在这一侧。
        throw createPrologueError(
          "RESOURCE_HOST_BACKED",
          "That resource's bytes live in the Host; read it in chunks with readChunk.",
        );
      }
      const held = published.get(ref.id);
      if (held === undefined) {
        // 未发布的块读不成正式资源——这是本块最要紧的一条。
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "That resource is not published; a staged block cannot be read as a finished resource.",
        );
      }
      if (!Number.isInteger(offset) || offset < 0 || offset > held.bytes.byteLength) {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "That read offset is out of range.");
      }
      const want = Math.min(length ?? limits.maxChunkBytes, limits.maxChunkBytes);
      const end = Math.min(offset + want, held.bytes.byteLength);
      return {
        offset,
        bytes: held.bytes.subarray(offset, end),
        done: end >= held.bytes.byteLength,
      };
    },
  };

  return store;
}
