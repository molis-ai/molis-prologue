import {
  sniffMediaType, createPrologueError, isPrologueError, mintRef, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { canPageText, renderObservationPage, type ObservationAccess, type ObservationGrant } from "./observation-pages.js";
import { isPlainRecord } from "../../host/core/index.js";
import {
  createManagedLifecycle,
  markLifecyclePurged,
  markLifecycleRevoking,
  type ResourceLifecycle,
  type CollectReceipt,
  type Lease,
  type ResourceLife,
} from "./gc.js";
import {
  createLineageGraph,
  type DerivationKind,
  type LineageEdge,
  type LineageGraph,
  type LineageWalk,
  type ResourceRole,
} from "./lineage.js";
import type { PublishedResourceStore } from "./stored-resource.js";

/**
 * 大正文对外**只给精确引用**。事件、错误、任务图里都不放整段正文——
 * 一次把整份塞进内存就是这一块要挡住的事。
 */
export type ResourceMediaKind = "text" | "binary" | "json";

export interface ResourceDeclaration {
  readonly mediaKind: ResourceMediaKind;
  /**
   * 声明的总字节数。给了就按它判：超限在**分配阶段**就失败，写满它才能发布。
   *
   * **可以不给**——边产出边写、事先不知道多长的那种（流式暂存）。那时每一笔
   * 写都按单份上限 `maxBytes` 和共享总容量判，发布时按实际写了多少记长度。
   */
  readonly byteLength?: number;
  /** 人能看的简短说明。不是正文。 */
  readonly label: string;
}

export interface ResourceHandle {
  readonly ref: ExactRef<"resource">;
  readonly mediaKind: ResourceMediaKind;
  readonly byteLength: number;
  readonly label: string;
  /**
   * 这一份**到底是什么**，按头几个字节认出来的。
   *
   * `mediaKind` 只分「文本还是二进制」——那不够挑解析器：PDF、PNG、
   * 一段录音在它眼里是同一样东西。
   *
   * **认不出来就是 `undefined`，不猜**。也不看调用方说的：说的是它
   * 希望别人怎么当它，字节说的才是它是什么。
   */
  readonly mediaType: string | undefined;
}

export interface ResourceChunk {
  readonly offset: number;
  readonly bytes: Uint8Array;
  /** 还有没有后续块。 */
  readonly done: boolean;
}

/** 容量上限。单块、内存里的累计、同时打开的暂存数都有界；存盘的累计默认不设上限。 */
export interface ResourceLimits {
  readonly maxBytes: number;
  readonly maxChunkBytes: number;
  readonly maxOpenStages: number;
  /** 内存里的累计：内存发布、已发布的 Host 吸入和还开着的暂存。持久发布落盘后不占这一份。满了报 `RESOURCE_CAPACITY_FULL`。 */
  readonly maxTotalBytes: number;
  /** Start expiry collection at this fraction of in-memory capacity, in (0, 1]. */
  readonly collectAtRatio?: number;
  /**
   * 存盘的累计（持久发布，含重启后读回的）。**SDK 不带这个数**：不给就只受磁盘本身限制。
   * 给了，超的那一份报 `RESOURCE_CAPACITY_FULL`，盘上不留。
   */
  readonly maxStoredBytes?: number;
}

export const DEFAULT_COLLECT_AT_RATIO = 0.8;

export function collectionRatio(value: number | undefined, below = DEFAULT_COLLECT_AT_RATIO): number {
  return value !== undefined && value > 0 && value <= 1 ? value : below;
}

export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  collectAtRatio: DEFAULT_COLLECT_AT_RATIO,
  maxBytes: 8 * 1024 * 1024,
  maxChunkBytes: 64 * 1024,
  maxOpenStages: 64,
  maxTotalBytes: 64 * 1024 * 1024,
};

/**
 * 把一份已发布的资源**整个读进内存**。
 *
 * 住在这一册是因为它是资源的事：按块读、拼起来、判「读到头了没有」都是
 * 这一层的语义，别处重写一遍只会在「块回空了算不算读完」这种地方分岔。
 *
 * **必须给上限。** 没有上限的「整个读出来」是一句好听的话——一份 64MB
 * 的资源会把它变成一次 64MB 的分配，而调用它的那一处多半只是想拿一张图。
 * 上限由调用方给：它才知道自己受得了多大。
 */
export async function readAllBytes(
  store: Pick<ResourceStore, "readChunk">,
  ref: ExactRef<"resource">,
  maxBytes: number,
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await store.readChunk(ref, offset);
    offset += chunk.bytes.byteLength;
    if (offset > maxBytes) {
      /*
       * **超界整份失败，不给半份。** 半份图片解出来是坏的，而坏在哪
       * 要到很远的地方才看得出来。
       */
      throw createPrologueError(
        "RESOURCE_LIMIT_EXCEEDED",
        `That resource is over the ${String(maxBytes)}-byte ceiling for reading it whole.`,
      );
    }
    parts.push(chunk.bytes);
    if (chunk.done) {
      break;
    }
    if (chunk.bytes.byteLength === 0) {
      /*
       * 一块都没读出来又说没读完——再转一圈还是零，这就是个死循环。
       * **当场失败**好过把进程挂在这儿。
       */
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "This resource stopped yielding bytes before it was complete.",
      );
    }
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

export interface ResourceStage {
  readonly ref: ExactRef<"resource">;
  /** 往暂存块里写。写满声明的字节数才能发布。 */
  write(bytes: Uint8Array): void;
  /** 原子发布。成功之后才可按引用读；失败则仍不可读。进程内内存行为。 */
  publish(): ResourceHandle;
  /**
   * 持久发布。Promise 只在正文和发布记录都落盘之后成功。
   * 提交前 inspect / readChunk 不得把它当成已发布。
   */
  publishDurable(): Promise<ResourceHandle>;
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
interface ResourcePersistence {
  load(): Promise<LineageSnapshot | undefined>;
  save(state: LineageSnapshot, stopWaiting: AbortSignal): Promise<void>;
  /**
   * 读回时有一条记录用不了、被单独跳过（形状坏、成环、自己指自己）。
   * **只说跳过了什么样的一条，不带 id**；Runtime 照常建起来。
   */
  onSkipped?(detail: string): void;
}

/** 落盘的血缘与保留窗口：已发布的边、原件、各自的到期时间。 */
export interface LineageSnapshot {
  readonly edges: readonly LineageEdge[];
  readonly originals: readonly string[];
  readonly expiries: readonly { readonly id: string; readonly atMs: number }[];
}

const isResourceRef = (value: unknown): boolean =>
  isPlainRecord(value) &&
  value.kind === "resource" &&
  typeof value.id === "string" &&
  value.revision === 1;

/**
 * 读回来的血缘是不是这个形状：三张表都是数组。
 *
 * **只看外形，不逐条看。** 逐条的形状在 `hydrate` 里一条一条判、坏的那一条单独跳过——
 * 在这里判的话，一条坏边会让整张图读不回来，连带建 Runtime 失败。
 */
export function isLineageSnapshot(value: unknown): value is LineageSnapshot {
  return (
    isPlainRecord(value) &&
    Array.isArray(value.edges) &&
    Array.isArray(value.originals) &&
    Array.isArray(value.expiries)
  );
}

const isLineageEdge = (value: unknown): value is LineageEdge =>
  isPlainRecord(value) && isResourceRef(value.child) && isResourceRef(value.parent) && (value.kind === "preview" || value.kind === "output");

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
  /** 把已收下的 Host 资源标成已发布，遵守共享容量；重复标记不重复计数。整批原子由吸入侧保证。 */
  publishHostBytes(ref: ExactRef<"resource">): ResourceHandle;
  /** 验证整批当前引用与共享容量后，一次性标成正式资源。 */
  publishHostBatch(refs: readonly ExactRef<"resource">[]): readonly ResourceHandle[];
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
  /** 内存里的已发布字节数（内存发布与已发布的 Host 吸入），按 `maxTotalBytes` 判。持久发布的不在这里。 */
  readonly publishedBytes: number;
  /** In-memory publications plus the larger of declared and actual bytes of each open stage. */
  readonly reservedBytes: number;
  /** 存盘的已发布字节数（持久发布，含重启后读回的），给了 `maxStoredBytes` 才按它判。 */
  readonly storedBytes: number;
  /**
   * 发布一份派生结果并挂上父引用。**这是血缘边唯一的写入口**——
   * 没有别的地方能把一份资源改标成原件。
   */
  stageDerived(
    declaration: ResourceDeclaration,
    from: { readonly parent: ExactRef<"resource">; readonly kind: DerivationKind },
  ): ResourceStage;
  /** 从孩子往上走。断了看得出来。 */
  lineageOf(ref: ExactRef<"resource">, nowMs?: number): LineageWalk;
  /**
   * 派出前核对：这份能不能以 `as` 这个身份被用。
   * **硬失败，不降级**——预览冒充原件和原件顶替预览都挡。
   */
  assertUsableAs(ref: ExactRef<"resource">, as: ResourceRole): void;
  /**
   * 撤掉一份：密钥作废、过期或删除。物理销毁完成才算成功。
   *
   * 它派生出去的孩子**不跟着撤**：照样能当派生用，从孩子往上走报 `originDeleted`，
   * 永远装不成原件。同一份同时撤两次，第二次等第一次那一趟，不各删一遍。
   */
  revoke(ref: ExactRef<"resource">): Promise<void>;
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
  /** 跑一次回收。持租约的和还没过期的都不碰。物理销毁完成才算成功。 */
  collect(nowMs: number): Promise<CollectReceipt>;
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
  settle(options?: { readonly shutdown: true }): Promise<void>;
}

interface Staged {
  readonly declaration: ResourceDeclaration;
  readonly parts: Uint8Array[];
  filled: number;
  published: boolean;
  persisting: boolean;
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

/** The owner publishes one immutable version. A different revision is never a fallback to the same id. */
export function exactResource(value: ExactRef<"resource">): ExactRef<"resource"> {
  const ref = validateExactRef(value, "resource");
  if (ref.revision !== 1) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource revision is not published.");
  return ref;
}

function validateRead(offset: number, length: number | undefined): void {
  if (!Number.isSafeInteger(offset) || offset < 0 || length !== undefined && (!Number.isSafeInteger(length) || length <= 0)) {
    throw createPrologueError("RESOURCE_DECLARATION_INVALID", "A read needs a non-negative offset and a positive length.");
  }
}

export function createResourceStore(
  newId: () => string,
  limits: ResourceLimits = DEFAULT_RESOURCE_LIMITS,
  persistence?: ResourcePersistence,
  publishedRecords?: PublishedResourceStore,
): ResourceStore {
  return createManagedResourceStore(undefined, newId, limits, persistence, publishedRecords).store;
}

/** The Runtime supplies its clock. Standalone synchronous stores still collect at explicit times. */
export function createManagedResourceStore(
  clock: (() => Promise<number>) | undefined,
  newId: () => string,
  limits: ResourceLimits,
  persistence?: ResourcePersistence,
  publishedRecords?: PublishedResourceStore,
) {
  const staged = new Map<string, Staged>();
  const published = new Map<string, { handle: ResourceHandle; bytes: Uint8Array; grant?: ObservationGrant }>();
  // 已持久发布、字节在 Host 加密体里的句柄。**不把整份正文装回这张表。**
  const storedPublished = new Map<string, ResourceHandle>();
  // 已确认撤销 / 丢弃的 id。迟到的持久提交不能再把它变回可读。
  const blocked = new Set<string>();
  /** 正在撤的那几份：同时再撤同一份就等这一趟（盘上同一条记录删两遍会撞版本）。 */
  const revoking = new Map<string, Promise<void>>();
  // 在途的持久发布。成功清理（撤销和回收）都等它收口后再清盘，不能先报成功再靠迟到回执补偿。
  const inflightDurable = new Map<string, Promise<void>>();
  /**
   * 在途发布的结算信号。没有在途则同步继续——撤销要立刻挡住当前读，
   * 不能包一层 async 再无条件 await。不要返回本次 publishDurable 的结果 Promise。
   */
  const outstandingPublication = (id: string): Promise<void> | undefined => inflightDurable.get(id);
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
  let stopWaiting: AbortController | undefined;

  const flush = (): void => {
    if (persistence === undefined) {
      return;
    }
    dirty = true;
    if (writing !== undefined) {
      return;
    }
    const control = new AbortController();
    stopWaiting = control;
    const pump = async (): Promise<void> => {
      while (dirty) {
        dirty = false;
        try {
          await persistence.save({
            edges: [...edges],
            originals: [...originals],
            expiries: [...expiries].map(([id, atMs]) => ({ id, atMs })),
          }, control.signal);
        } catch {
          // Keep the complete latest snapshot retryable. A failed shutdown must not silently lose it.
          dirty = true;
          break;
        }
      }
      writing = undefined;
      stopWaiting = undefined;
    };
    writing = pump();
  };

  /** 等落盘落完。测试和关机用——**不是让业务代码等 I/O 的口子**。 */
  const settle = async (options?: { readonly shutdown: true }): Promise<void> => {
    // Only interrupt a pre-existing authorization. An explicit retry must be able
    // to await its own asynchronous authorization. The Host fences any new dispatch.
    if (options?.shutdown) stopWaiting?.abort();
    if (dirty && !writing) flush();
    while (writing || collecting) await (collecting ?? writing);
    if (dirty) throw createPrologueError("STORAGE_UNAVAILABLE", "Resource lineage was not saved. Retry shutdown to save it.");
  };
  const { life, collect } = createManagedLifecycle();
  // 还没发布的派生边先记在这里。**未发布的派生不进血缘图。**
  const pendingParent = new Map<string, { parent: ExactRef<"resource">; kind: DerivationKind }>();
  let publishedBytes = 0;
  let storedBytes = 0;
  // Bytes dispatched without a final receipt, or hidden while physical removal is pending,
  // remain charged. A rejected authorization never holds space.
  const reservations = new Map<string, number>();
  let outstandingBytes = 0;
  const reserve = (id: string, bytes: number): void => {
    if (reservations.has(id)) return;
    outstandingBytes += bytes;
    reservations.set(id, bytes);
  };
  const release = (id: string): void => {
    outstandingBytes -= reservations.get(id) ?? 0;
    reservations.delete(id);
  };
  const assertFits = (bytes: number): void => {
    if (limits.maxStoredBytes !== undefined && storedBytes + outstandingBytes + bytes > limits.maxStoredBytes) {
      throw createPrologueError("RESOURCE_CAPACITY_FULL", "Publishing this resource would pass the stored capacity limit.");
    }
  };

  /** 除 `except` 之外、还没发布的暂存所占用的字节数（已写入与声明长度取较大者）。 */
  const openStagedBytes = (except?: Staged): number => {
    let sum = 0;
    for (const one of staged.values()) {
      if (one !== except && !one.published) {
        sum += Math.max(one.filled, one.declaration.byteLength ?? 0);
      }
    }
    return sum;
  };

  const reserved = (except?: Staged) => publishedBytes + openStagedBytes(except);
  const assembleBytes = (entry: Staged): Uint8Array => {
    if (entry.declaration.byteLength !== undefined && entry.filled !== entry.declaration.byteLength) {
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
    return bytes;
  };

  /*
   * 一份资源没了，从落盘的账上拿掉**它自己**那几笔：原件登记、它作为孩子的那条边、
   * 保留窗口。**以它为父母的边留着**——那是孩子的来历，重启后孩子靠它照样当派生用
   * （父母找不到，走出来是 `originDeleted`）。
   */
  const dropFromSnapshot = (id: string): void => {
    const atOriginal = originals.indexOf(id);
    if (atOriginal >= 0) {
      originals.splice(atOriginal, 1);
    }
    for (let at = edges.length - 1; at >= 0; at -= 1) {
      if (edges[at]?.child.id === id) {
        edges.splice(at, 1);
      }
    }
    reclaimable.delete(id);
    expiries.delete(id);
  };

  const forgetMemory = (ref: ExactRef<"resource">): void => {
    const backed = hostBacked.get(ref.id);
    const inMemory = published.get(ref.id);
    const stored = storedPublished.get(ref.id);
    if (backed !== undefined) {
      // 已经对读者藏起来的吸入资源，容量在藏的那一刻扣过，这里不能再扣一次。
      if (backed.published) {
        publishedBytes -= backed.handle.byteLength;
      }
    } else if (inMemory !== undefined) {
      publishedBytes -= inMemory.bytes.byteLength;
    } else if (stored !== undefined) {
      storedBytes -= stored.byteLength;
    }
    hostBacked.delete(ref.id);
    published.delete(ref.id);
    storedPublished.delete(ref.id);
    lineage.revoke(ref);
  };

  /** 带 bytes 是内存发布，占内存池；不带是已经落盘的持久发布，只占存盘那一本。 */
  const installPublished = (ref: ExactRef<"resource">, handle: ResourceHandle, bytes?: Uint8Array): ResourceHandle => {
    if (bytes !== undefined && reserved(staged.get(ref.id)) + handle.byteLength > limits.maxTotalBytes) {
      throw createPrologueError("RESOURCE_CAPACITY_FULL", "Publishing this resource would pass the total capacity limit.");
    }
    if (bytes !== undefined) {
      published.set(ref.id, { handle, bytes });
    } else {
      storedPublished.set(ref.id, handle);
    }
    const from = pendingParent.get(ref.id);
    if (from === undefined) {
      lineage.recordOriginal(ref);
      if (bytes !== undefined) originals.push(ref.id);
    } else {
      const edge = { child: ref, parent: from.parent, kind: from.kind };
      lineage.recordDerived(edge);
      if (bytes !== undefined) edges.push(edge);
      pendingParent.delete(ref.id);
    }
    if (bytes !== undefined) flush();
    life.track(ref);
    if (bytes !== undefined) {
      publishedBytes += handle.byteLength;
    } else storedBytes += handle.byteLength;
    return handle;
  };

  const hide = (ref: ExactRef<"resource">) => {
    const backed = hostBacked.get(ref.id);
    if (backed?.published) {
      backed.published = false;
      publishedBytes -= backed.handle.byteLength;
      lineage.revoke(ref);
    } else if (!backed) {
      const stored = storedPublished.get(ref.id);
      if (stored) reserve(ref.id, stored.byteLength);
      forgetMemory(ref);
    }
    markLifecycleRevoking(life, ref, backed !== undefined);
  };

  // An explicit revocation hides the object immediately, even if collection already owns
  // its physical disposal. Failed GC keeps the expired record for a subsequent attempt.
  const remove = (ref: ExactRef<"resource">, explicit: boolean): Promise<void> => {
    const held = revoking.get(ref.id);
    if (held) {
      if (explicit) hide(ref);
      return held;
    }
    blocked.add(ref.id);
    const pending = staged.get(ref.id);
    if (pending) {
      pending.parts.length = 0;
      staged.delete(ref.id);
    }
    pendingParent.delete(ref.id);
    const outstanding = outstandingPublication(ref.id);
    const backed = hostBacked.get(ref.id);
    const memoryOnly = published.has(ref.id) || (pending && !outstanding);
    if (explicit) hide(ref);
    const work = Promise.resolve().then(async () => {
      if (outstanding) await outstanding;
      if (backed) await backed.destroy();
      else if (publishedRecords && !memoryOnly) await publishedRecords.destroy(ref.id);
      forgetMemory(ref);
      markLifecyclePurged(life, ref);
      release(ref.id);
      dropFromSnapshot(ref.id);
      flush();
    }).finally(() => { revoking.delete(ref.id); });
    revoking.set(ref.id, work);
    return work;
  };
  const purge = (ref: ExactRef<"resource">) => remove(ref, false);

  // Index just the expiring memory contents. Pressure cannot claim durable or live resources.
  const reclaimable = new Set<string>();
  const threshold = limits.maxTotalBytes * collectionRatio(limits.collectAtRatio);
  let collecting: Promise<void> | undefined;
  let requested = false;
  function scheduleCollection(upcoming = 0): Promise<void> | undefined {
    if (!clock || !reclaimable.size || reserved() + upcoming < threshold) return collecting;
    requested = true;
    if (!collecting) {
      const readClock = clock;
      const drain = async () => {
        while (requested && reclaimable.size) {
          requested = false;
          const nowMs = await readClock();
          if (!Number.isFinite(nowMs)) throw createPrologueError("RESOURCE_DECLARATION_INVALID", "Missing resource retention clock.");
          await collect({ nowMs, purge }, reclaimable);
        }
      };
      collecting = drain().catch(() => {
        // No optimistic accounting. A failed purge stays eligible for the next explicit or automatic sweep.
        persistence?.onSkipped?.("Memory pressure collection could not finish. Capacity has not been assumed free.");
      }).finally(() => {
        collecting = undefined;
        if (requested && reclaimable.size) return scheduleCollection(threshold);
        return undefined;
      });
    }
    return collecting;
  }

  const store: ResourceStore = {
    get reservedBytes() { return reserved(); },
    get publishedBytes() {
      return publishedBytes;
    },

    get storedBytes() {
      return storedBytes;
    },

    stage({ mediaKind, label, byteLength: declared }: ResourceDeclaration): ResourceStage {
      if (!["text", "binary", "json"].includes(mediaKind) || typeof label !== "string") {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "A resource needs a media kind and a text label.");
      }
      if (declared !== undefined && (!Number.isInteger(declared) || declared < 0)) {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "A resource needs a byte length.");
      }
      // 超限在分配阶段就失败，而不是先收下再撑爆。没声明长度的按写进来的判（见 `write`）。
      if ((declared ?? 0) > limits.maxBytes) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          `A single resource may not exceed ${limits.maxBytes} bytes.`,
        );
      }
      if (reserved() + (declared ?? 0) > limits.maxTotalBytes) {
        throw createPrologueError(
          "RESOURCE_CAPACITY_FULL",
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
      const entry: Staged = { declaration: { mediaKind, label, ...(declared !== undefined && { byteLength: declared }) }, parts: [], filled: 0, published: false, persisting: false };
      staged.set(ref.id, entry);
      if (declared) scheduleCollection();

      const assertWritable = (): void => {
        if (entry.published || entry.persisting || blocked.has(ref.id)) {
          throw createPrologueError("RESOURCE_NOT_PUBLISHED", "This resource was already published.");
        }
      };

      return {
        ref,
        write(bytes: Uint8Array): void {
          assertWritable();
          if (!(bytes instanceof Uint8Array)) throw createPrologueError("RESOURCE_DECLARATION_INVALID", "Resource writes require bytes.");
          const after = entry.filled + bytes.byteLength;
          if (declared !== undefined && after > declared) {
            throw createPrologueError(
              "RESOURCE_LIMIT_EXCEEDED",
              "This write would exceed the declared byte length.",
            );
          }
          // 流式暂存（没声明长度）：每一笔写都按单份上限和共享总容量判，不等到发布才撑爆。
          if (declared === undefined && after > limits.maxBytes) {
            throw createPrologueError(
              "RESOURCE_LIMIT_EXCEEDED",
              `A single resource may not exceed ${limits.maxBytes} bytes.`,
            );
          }
          /*
           * 总容量算上**所有还没发布的暂存所占字节**：只看已发布的话，几份同时开着的
           * 暂存各自都没超，合起来却能把内存撑过 `maxTotalBytes`。
           */
          if (reserved(entry) + after > limits.maxTotalBytes) {
            throw createPrologueError(
              "RESOURCE_CAPACITY_FULL",
              "Publishing this resource would pass the total capacity limit.",
            );
          }
          entry.parts.push(new Uint8Array(bytes));
          entry.filled += bytes.byteLength;
          if (declared === undefined) scheduleCollection();
        },
        publish(): ResourceHandle {
          assertWritable();
          const bytes = assembleBytes(entry);
          const handle: ResourceHandle = {
            ref,
            mediaKind: entry.declaration.mediaKind,
            byteLength: bytes.byteLength,
            label: entry.declaration.label,
            // **按字节认**，不按调用方说的。认不出就是 `undefined`。
            mediaType: sniffMediaType(bytes),
          };
          installPublished(ref, handle, bytes);
          entry.parts.length = 0;
          entry.published = true;
          staged.delete(ref.id);
          return handle;
        },
        async publishDurable(): Promise<ResourceHandle> {
          assertWritable();
          if (publishedRecords === undefined) {
            throw createPrologueError(
              "STORAGE_UNAVAILABLE",
              "Persistent publication needs a published-resource store; this Runtime does not have one.",
            );
          }
          if (blocked.has(ref.id)) {
            throw createPrologueError(
              "RESOURCE_NOT_PUBLISHED",
              "That resource was discarded or revoked; it cannot be published.",
            );
          }
          const bytes = assembleBytes(entry);
          assertFits(bytes.byteLength);
          const handle: ResourceHandle = {
            ref,
            mediaKind: entry.declaration.mediaKind,
            byteLength: bytes.byteLength,
            label: entry.declaration.label,
            mediaType: sniffMediaType(bytes),
          };
          entry.persisting = true;
          let settleInflight = (): void => {};
          const inflight = new Promise<void>((resolve) => {
            settleInflight = resolve;
          });
          const beforeDispatch = () => {
            if (blocked.has(ref.id) || staged.get(ref.id) !== entry) {
              throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource was discarded before publication.");
            }
            assertFits(bytes.byteLength);
            reserve(ref.id, bytes.byteLength);
            inflightDurable.set(ref.id, inflight);
          };
          try {
            try { await publishedRecords.save({ handle, bytes, from: pendingParent.get(ref.id) }, beforeDispatch); }
            catch (error) {
              if (isPrologueError(error) && error.code === "STORAGE_RECONCILE_REQUIRED") {
                // The id may own committed bytes. Release the staging reservation, but retain destruction
                // responsibility even after the pending write has unwound.
                blocked.add(ref.id);
                entry.parts.length = 0;
                staged.delete(ref.id);
                pendingParent.delete(ref.id);
                life.markOrphan(ref);
              } else release(ref.id);
              throw error;
            }
            if (blocked.has(ref.id) || !staged.has(ref.id) || entry.published) {
              await publishedRecords.destroy(ref.id);
              release(ref.id);
              throw createPrologueError(
                "RESOURCE_NOT_PUBLISHED",
                "That resource was discarded or revoked before durable publication finished.",
              );
            }
            // 持久发布已落入 Host 存储，不在进程内 `published` Map 重复滞留完整字节；读经 `readChunk`。
            try { installPublished(ref, handle); }
            catch (error) { await publishedRecords.destroy(ref.id); release(ref.id); throw error; }
            release(ref.id);
            entry.parts.length = 0;
            entry.published = true;
            staged.delete(ref.id);
            return handle;
          } finally {
            inflightDurable.delete(ref.id);
            settleInflight();
            entry.persisting = false;
          }
        },
        discard(): void {
          if (entry.published || blocked.has(ref.id)) {
            return;
          }
          blocked.add(ref.id);
          entry.parts.length = 0;
          staged.delete(ref.id);
          // 放弃的派生不留边。
          pendingParent.delete(ref.id);
          // 取消或崩溃留下的是孤儿：读不出来，且可以被回收。
          life.markOrphan(ref);
        },
      };
    },

    adoptHostBytes(input, readChunk, destroy): ExactRef<"resource"> {
      /*
       * **不按 `maxBytes` 判。** 那一条管的是 JS 里攒着的暂存——字节在 Host 里的这一种
       * 一个字节都不进 JS，单份多大由吸入那侧在 Host 读第一个字节之前判
       * （`config.resource.intake.maxItemBytes`）。这里再按 `maxBytes` 判，只会把吸入的上限
       * 悄悄压回内存暂存的上限，而且是在字节已经搬完之后才拒。共享总容量在发布时照判。
       */
      const ref = mintRef("resource", newId());
      hostBacked.set(ref.id, {
        handle: {
          ref,
          mediaKind: "binary",
          byteLength: input.byteLength,
          label: input.label,
          // Host 吸入那条路自己认过了，照它说的记。
          mediaType: input.mediaType,
        },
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
      return store.publishHostBatch([ref])[0]!;
    },

    publishHostBatch(refs): readonly ResourceHandle[] {
      const entries = refs.map(ref => {
        const held = hostBacked.get(ref.id);
        if (held === undefined || blocked.has(ref.id)) {
          throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource was not taken in from a Host.");
        }
        return held;
      });
      const fresh = [...new Set(entries)].filter(held => !held.published);
      const bytes = fresh.reduce((sum, held) => sum + held.handle.byteLength, 0);
      if (reserved() + bytes > limits.maxTotalBytes) {
        throw createPrologueError("RESOURCE_CAPACITY_FULL", "Publishing these resources would pass the total capacity limit.");
      }
      for (const held of fresh) {
        held.published = true;
        lineage.recordOriginal(held.handle.ref);
        originals.push(held.handle.ref.id);
        life.track(held.handle.ref);
      }
      publishedBytes += bytes;
      scheduleCollection();
      flush();
      return entries.map(held => held.handle);
    },

    async readChunk(ref, offset, length): Promise<ResourceChunk> {
      if (published.has(ref.id)) return store.read(ref, offset, length);
      validateRead(offset, length);
      const backed = hostBacked.get(ref.id);
      if (backed !== undefined) {
        if (!backed.published) {
          throw createPrologueError(
            "RESOURCE_NOT_PUBLISHED",
            "That resource is not published; a staged block cannot be read as a finished resource.",
          );
        }
        const want = Math.min(length ?? limits.maxChunkBytes, limits.maxChunkBytes);
        if (offset > backed.handle.byteLength) throw createPrologueError("RESOURCE_DECLARATION_INVALID", "That read offset is out of range.");
        const got = await backed.readChunk(offset, want);
        if (!backed.published) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource was revoked during the read.");
        if (got.bytes.byteLength > want || offset + got.bytes.byteLength > backed.handle.byteLength) {
          throw createPrologueError("RESOURCE_DECLARATION_INVALID", "Host returned more than the requested resource range.");
        }
        return { offset, bytes: new Uint8Array(got.bytes), done: got.done };
      }
      if (storedPublished.has(ref.id)) {
        if (publishedRecords === undefined) {
          throw createPrologueError(
            "STORAGE_UNAVAILABLE",
            "That published resource cannot be read; this Runtime has no published-resource store.",
          );
        }
        const chunk = await publishedRecords.readChunk({
          id: ref.id,
          offset,
          length: length ?? limits.maxChunkBytes,
          maxChunkBytes: limits.maxChunkBytes,
        });
        if (!storedPublished.has(ref.id)) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource was revoked during the read.");
        return chunk;
      }
      return store.read(ref, offset, length);
    },

    stageDerived(declaration, from): ResourceStage {
      if (from.kind !== "output" && from.kind !== "preview") throw createPrologueError("RESOURCE_DECLARATION_INVALID", "Unknown derivation kind.");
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
      if (ref.kind !== "resource" || ref.revision !== 1) return undefined;
      const backed = hostBacked.get(ref.id);
      if (backed === undefined || !backed.published) {
        return undefined;
      }
      return { stageId: backed.stageId, mediaType: backed.mediaType };
    },

    lineageOf(ref, nowMs): LineageWalk {
      return lineage.walk(ref, nowMs === undefined ? undefined : id => {
        const due = expiries.get(id);
        return due !== undefined && due <= nowMs;
      });
    },

    assertUsableAs(ref, as): void {
      lineage.assertUsableAs(exactResource(ref), as);
    },

    revoke: ref => remove(ref, true),

    life,

    assertUsable(ref, nowMs): void {
      life.assertUsable(exactResource(ref), nowMs);
    },

    expireAt(ref, atMs): void {
      if (!Number.isFinite(atMs)) throw createPrologueError("RESOURCE_DECLARATION_INVALID", "Expiration needs a finite deadline.");
      const current = life.inspect(ref, 0);
      if (blocked.has(ref.id) || current === undefined || current.state === "purged" || current.state === "orphan") {
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "That resource is not active; a retention window cannot be set on it.",
        );
      }
      life.track(ref, { expiresAtMs: atMs });
      expiries.set(ref.id, atMs);
      if (published.has(ref.id) || hostBacked.has(ref.id)) reclaimable.add(ref.id);
      scheduleCollection();
      flush();
    },

    settle,

    async hydrate(): Promise<void> {
      const known = new Set<string>();
      let pending: LineageEdge[] = [];
      if (publishedRecords !== undefined) {
        for (const { handle, from } of await publishedRecords.listHandles(persistence?.onSkipped)) {
          if (storedPublished.has(handle.ref.id) || blocked.has(handle.ref.id)) {
            continue;
          }
          // 读回的是盘上那一份的句柄，字节不进内存：只记存盘那一本，内存池重启后从 0 开始。
          if (from) pending.push({ child: handle.ref, ...from });
          else { lineage.recordOriginal(handle.ref); known.add(handle.ref.id); }
          storedPublished.set(handle.ref.id, handle);
          storedBytes += handle.byteLength;
          life.track(handle.ref);
        }
      }
      const held = await persistence?.load() ?? { originals: [], edges: [], expiries: [] };
      /*
       * **一条一条读，坏的那一条单独跳过。** 一条坏边让 `createRuntime` 整个失败的话，
       * 用户手里所有资源都打不开了——为的只是其中一条记录。跳过的每一条报给
       * `onSkipped`（不带 id），读完把清理过的账落一次盘。
       */
      let cleaned = false;
      const skip = (detail: string): void => {
        cleaned = true;
        persistence?.onSkipped?.(detail);
      };
      // 顺序有讲究：**先原件再派生**。`recordDerived` 要父母已经在图里。
      for (const id of held.originals as readonly unknown[]) {
        if (typeof id !== "string") {
          skip("an unreadable original in the resource lineage was skipped");
          continue;
        }
        if (blocked.has(id) || storedPublished.has(id) || known.has(id)) continue;
        let ref: ExactRef<"resource">;
        try { ref = mintRef("resource", id); }
        catch { skip("an invalid original was skipped"); continue; }
        lineage.recordOriginal(ref);
        known.add(id);
        originals.push(id);
        life.track(ref);
      }
      for (const edge of held.edges as readonly unknown[]) {
        if (isLineageEdge(edge)) {
          if (!blocked.has(edge.child.id) && !storedPublished.has(edge.child.id)) pending.push(edge);
        } else {
          skip("an unreadable lineage edge was skipped");
        }
      }
      const record = (edge: LineageEdge): void => {
        if (blocked.has(edge.child.id)) {
          return;
        }
        try {
          lineage.recordDerived(edge);
        } catch {
          skip("a lineage edge that points at itself was skipped");
          return;
        }
        if (!storedPublished.has(edge.child.id)) edges.push(edge);
        known.add(edge.child.id);
        life.track(edge.child);
      };
      // 派生的派生：父母那条边可能排在后面，所以一轮一轮记，直到记不动为止。
      const settleEdges = (): void => {
        for (let progressed = true; progressed; ) {
          progressed = false;
          const waiting: LineageEdge[] = [];
          for (const edge of pending) {
            if (known.has(edge.parent.id)) {
              record(edge);
              progressed = true;
            } else {
              waiting.push(edge);
            }
          }
          pending = waiting;
        }
      };
      settleEdges();
      /*
       * 父母哪儿都找不到：原件已经撤掉、回收掉（撤销时故意留下这条边），或者盘上那一份
       * 没落全。**孩子照样当派生用**——父母记成一个已撤的空位，从孩子往上走停在那里，
       * 报 `originDeleted`；它永远装不成原件。这不是坏记录，不报跳过。
       */
      const waitingChildren = new Set(pending.map((edge) => edge.child.id));
      for (const edge of pending) {
        if (!known.has(edge.parent.id) && !waitingChildren.has(edge.parent.id)) {
          lineage.recordOriginal(edge.parent);
          lineage.revoke(edge.parent);
          known.add(edge.parent.id);
        }
      }
      settleEdges();
      // 还剩下的只可能是成环的：环里没有一条走得到头，单独跳过。
      for (let at = 0; at < pending.length; at += 1) {
        skip("a lineage edge in a cycle was skipped");
      }
      for (const one of held.expiries as readonly unknown[]) {
        if (!isPlainRecord(one) || typeof one.id !== "string" || typeof one.atMs !== "number") {
          skip("an unreadable resource retention window was skipped");
          continue;
        }
        if (blocked.has(one.id)) {
          continue;
        }
        life.track(mintRef("resource", one.id), { expiresAtMs: one.atMs });
        expiries.set(one.id, one.atMs);
      }
      if (cleaned) {
        flush();
      }
    },

    lease(input): Lease {
      return life.lease(input);
    },

    releaseLease(leaseId): void {
      life.release(leaseId);
      scheduleCollection();
    },

    lifeOf(ref, nowMs): ResourceLife | undefined {
      return life.inspect(ref, nowMs);
    },

    collect(nowMs): Promise<CollectReceipt> {
      return collect({ nowMs, purge });
    },

    inspect(ref: ExactRef<"resource">): ResourceHandle | undefined {
      if (ref.kind !== "resource" || ref.revision !== 1) return undefined;
      const backed = hostBacked.get(ref.id);
      if (backed !== undefined) {
        return backed.published ? backed.handle : undefined;
      }
      return published.get(ref.id)?.handle ?? storedPublished.get(ref.id);
    },

    read(ref: ExactRef<"resource">, offset: number, length?: number): ResourceChunk {
      if (hostBacked.has(ref.id) || (storedPublished.has(ref.id) && !published.has(ref.id))) {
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
      validateRead(offset, length);
      if (offset > held.bytes.byteLength) {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "That read offset is out of range.");
      }
      const want = Math.min(length ?? limits.maxChunkBytes, limits.maxChunkBytes);
      const end = Math.min(offset + want, held.bytes.byteLength);
      return {
        offset,
        bytes: held.bytes.slice(offset, end),
        done: end >= held.bytes.byteLength,
      };
    },
  };

  // No label or user-provided reference confers authority. Only the owner of a real tool
  // result can bind its scope and only while that in-memory result exists.
  const resolveObservation = (id: string, scope: string, visible: Parameters<ObservationAccess["available"]>[2], nowMs: number) => {
    const held = published.get(id);
    if (!held?.grant || held.grant.scope !== scope || blocked.has(id) || !held.grant.sources.every(one => visible(one.name, one.binding))) {
      throw createPrologueError("RESOURCE_NOT_PUBLISHED", "No available tool output in this scope has that reference.");
    }
    // Pages carry their original result and all inherited sources, including
    // through a recipe. Check the flat set; never follow a recursive grant graph.
    for (const { name } of held.grant.sources) {
      if (typeof name === "string" || !("resource" in name)) continue;
      const source = published.get(name.resource);
      if (!source?.grant || source.grant.scope !== scope || blocked.has(name.resource)) {
        throw createPrologueError("RESOURCE_NOT_PUBLISHED", "A source of this output is no longer available.");
      }
      life.assertUsable(source.handle.ref, nowMs);
    }
    life.assertUsable(held.handle.ref, nowMs);
    return held.bytes;
  };
  const observations: ObservationAccess = {
    remember(ref, grant) {
      const held = published.get(ref.id);
      if (held && held.handle.ref.revision === ref.revision && !held.grant) held.grant = grant;
    },
    available(id, scope, visible, nowMs, maxBytes) {
      try {
        const bytes = resolveObservation(id, scope, visible, nowMs);
        return maxBytes === undefined || canPageText(bytes, maxBytes);
      } catch { return false; }
    },
    page(request, scope, visible, nowMs, budget) {
      return renderObservationPage(resolveObservation(request.resource, scope, visible, nowMs), request, budget.maxBytes);
    },
  };
  return { store, observations, prepareCapacity: scheduleCollection };
}
