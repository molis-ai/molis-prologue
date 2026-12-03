import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 引擎里的通用资产。
 *
 * **未登记的类型失败，不猜。** 一个「差不多是知识」的类型被当成知识
 * 收下，之后查询、权限、晋升都会按知识那套走——而它其实不是。
 */
export interface ArtifactType {
  readonly name: string;
  /** 能不能回退。**不能回退的类别必须说出来**，不假装成功。 */
  readonly revertible: boolean;
}

export const BUILT_IN_ARTIFACT_TYPES: readonly ArtifactType[] = Object.freeze([
  { name: "goal", revertible: true },
  { name: "task", revertible: true },
  { name: "knowledge", revertible: true },
  { name: "material", revertible: true },
  { name: "note", revertible: true },
]);

export type ArtifactState = "candidate" | "published";

export interface Artifact {
  readonly ref: ExactRef<"artifact">;
  readonly type: string;
  readonly title: string;
  /** 大正文**只保存引用**。这里放不下一篇文章。 */
  readonly bodyRef: ExactRef<"resource"> | undefined;
  /** 列表用的索引：标量元数据。正文和密钥该进 `bodyRef` 指向的资源——这是 App 的合同，SDK 不按键名或长度猜。 */
  readonly index: Readonly<Record<string, string | number | boolean>>;
  readonly related: readonly ExactRef<"artifact">[];
  readonly state: ArtifactState;
  readonly version: number;
  /** 候选的来源。**收获来的东西要说得出从哪来。** */
  readonly origin: string | undefined;
}

/** 一次变更的预览。**预览不是批准**，而且它会过期。 */
export interface MutationPreview {
  readonly ref: ExactRef<"artifact">;
  readonly before: { readonly title: string; readonly bodyRef: string | undefined };
  readonly after: { readonly title: string; readonly bodyRef: string | undefined };
  /** 预览时那条记录的版本。**确认时对不上就零写入。** */
  readonly atVersion: number;
  readonly expiresAtMs: number;
}

/**
 * 资产登记表怎么落盘。**装配根接上**——这一册不认识存储。
 *
 * 形状和 Goal / 任务图 / 记忆那几份一样，存法的合同在
 * `runtime/registry-store`，这里只声明用得着的那两件。
 */
export interface ArtifactRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredArtifact;
  }): Promise<unknown>;
  list(scope: {
    readonly kind: "global";
  }): Promise<readonly { readonly value: StoredArtifact }[]>;
  /** 真删。**先墓碑再按密钥作废**都在它那一侧。 */
  purge(scope: { readonly kind: "global" }, id: string, version: number): Promise<void>;
}

/** 落盘那一行长什么样。**正文仍然只有引用。** */
export interface StoredArtifact {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly bodyRef: string | undefined;
  readonly index: Readonly<Record<string, string | number | boolean>>;
  readonly related: readonly string[];
  readonly state: ArtifactState;
  readonly version: number;
  readonly origin: string | undefined;
  /** 上一版。**回退要它**，所以它也得跟着落盘。 */
  readonly previous:
    | {
        readonly title: string;
        readonly bodyRef: string | undefined;
        readonly version: number;
      }
    | undefined;
}

export interface ArtifactRegistry {
  /**
   * 把落盘的那份读回来。**重启后先调它**，否则这张表只剩这个进程里
   * 发生过的。不给存储就是不落盘——那时它是个纯内存表。
   */
  hydrate(): Promise<void>;
  /** 登记一个类型。**幂等**：同名再登记就以这一份为准（热重载），不报冲突。 */
  registerType(type: ArtifactType): ArtifactType;
  types(): readonly ArtifactType[];
  /** 直接发布一条资产。 */
  create(input: {
    readonly type: string;
    readonly title: string;
    readonly bodyRef?: ExactRef<"resource">;
    readonly index?: Readonly<Record<string, string | number | boolean>>;
    readonly related?: readonly ExactRef<"artifact">[];
  }): Promise<Artifact>;
  /**
   * 从一次执行结果里收一条候选。
   *
   * **默认停在候选，不自动发布。** 晋升是 App 自己的入口（`promote`），
   * 不在任何 Agent 工具上——模型不能自己把候选标成已发布。
   */
  harvest(input: {
    readonly type: string;
    readonly title: string;
    readonly origin: string;
    readonly bodyRef?: ExactRef<"resource">;
  }): Promise<Artifact>;
  /**
   * 晋升：候选成为正式资产。调到这个入口本身就是 App 的决定——谁有权点它
   * 归 App 的权限层。**幂等**：已经发布的原样返回。
   */
  promote(ref: ExactRef<"artifact">): Promise<Artifact>;
  /** 丢弃候选。**不影响正式资产。** */
  discard(ref: ExactRef<"artifact">): Promise<void>;
  get(ref: ExactRef<"artifact">): Artifact | undefined;
  list(filter?: { readonly type?: string; readonly state?: ArtifactState }): readonly Artifact[];
  /**
   * 一步改标题 / 换正文引用。保留上一版供回退。
   * 给了 `expectedVersion` 就按它做条件写：对不上零写入；不给就直接改当前那一版。
   */
  update(input: {
    readonly ref: ExactRef<"artifact">;
    readonly title?: string;
    readonly bodyRef?: ExactRef<"resource">;
    readonly expectedVersion?: number;
  }): Promise<Artifact>;
  /** 可选：先算出将变成什么样给人看，带过期时间。**零写入。** 不需要预览的直接用 `update`。 */
  preview(input: {
    readonly ref: ExactRef<"artifact">;
    readonly title?: string;
    readonly bodyRef?: ExactRef<"resource">;
    readonly nowMs: number;
    readonly ttlMs?: number;
  }): MutationPreview;
  /** 确认一份预览。**核预览仍有效、基础内容没被别人改过。** */
  commit(preview: MutationPreview, nowMs: number): Promise<Artifact>;
  /** 回到确认前那一版。**不能回退的类别要说出来。** */
  revert(ref: ExactRef<"artifact">): Promise<Artifact>;
}

interface Held {
  artifact: Artifact;
  /** 上一版。回退回到它。 */
  previous: Artifact | undefined;
}

const DEFAULT_PREVIEW_TTL_MS = 5 * 60 * 1000;

function isValidStoredArtifact(value: unknown): value is StoredArtifact {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Partial<StoredArtifact>;
  if (
    typeof row.id !== "string" ||
    row.id.length === 0 ||
    typeof row.type !== "string" ||
    row.type.length === 0 ||
    typeof row.title !== "string" ||
    (row.bodyRef !== undefined && typeof row.bodyRef !== "string") ||
    row.index === null ||
    typeof row.index !== "object" ||
    Array.isArray(row.index) ||
    !Array.isArray(row.related) ||
    row.related.some((each) => typeof each !== "string") ||
    (row.state !== "candidate" && row.state !== "published") ||
    typeof row.version !== "number" ||
    !Number.isInteger(row.version) ||
    row.version < 1 ||
    (row.origin !== undefined && typeof row.origin !== "string")
  ) {
    return false;
  }
  if (row.previous !== undefined) {
    if (
      row.previous === null ||
      typeof row.previous !== "object" ||
      Array.isArray(row.previous) ||
      typeof row.previous.title !== "string" ||
      (row.previous.bodyRef !== undefined && typeof row.previous.bodyRef !== "string") ||
      typeof row.previous.version !== "number" ||
      !Number.isInteger(row.previous.version) ||
      row.previous.version < 1
    ) {
      return false;
    }
  }
  return true;
}

export function createArtifactRegistry(input: {
  readonly newId: () => string;
  readonly includeBuiltIns?: boolean;
  /** 落盘。**不给就是不落盘**——那时它是个纯内存表，和以前一样。 */
  readonly store?: ArtifactRowStore;
}): ArtifactRegistry {
  const types = new Map<string, ArtifactType>();
  const held = new Map<string, Held>();

  if (input.includeBuiltIns !== false) {
    for (const type of BUILT_IN_ARTIFACT_TYPES) {
      types.set(type.name, type);
    }
  }

  const typeOf = (name: string): ArtifactType => {
    const found = types.get(name);
    if (found === undefined) {
      // **fail-closed。** 不猜、不自动登记。
      throw createPrologueError(
        "ARTIFACT_TYPE_UNKNOWN",
        `There is no registered artifact type "${name}"; nothing was written.`,
      );
    }
    return found;
  };

  const entryOf = (ref: ExactRef<"artifact">): Held => {
    const found = held.get(ref.id);
    if (found === undefined) {
      throw createPrologueError("ARTIFACT_NOT_FOUND", "That artifact does not exist.");
    }
    return found;
  };

  const make = (
    type: string,
    title: string,
    state: ArtifactState,
    options: {
      readonly bodyRef?: ExactRef<"resource">;
      readonly index?: Readonly<Record<string, string | number | boolean>>;
      readonly related?: readonly ExactRef<"artifact">[];
      readonly origin?: string;
    },
  ): Artifact => {
    typeOf(type);
    return {
      ref: mintRef("artifact", input.newId()),
      type,
      title,
      bodyRef: options.bodyRef,
      index: { ...(options.index ?? {}) },
      related: [...(options.related ?? [])],
      state,
      version: 1,
      origin: options.origin,
    };
  };

  const scope = { kind: "global" } as const;
  /** 这一版代码认的行形状。 */
  const SHAPE = 1;
  /**
   * 落盘那一行的版本号。**恒等于 1。**
   *
   * 存储那一层的「版本」是形状指纹：一个 id 的每个版本是一条独立记录。
   * 资产的 `version` 是改了几次，拿它当存储版本的话，改一次就多留一
   * 条记录，而这张表从来不删——盘上会越积越多，且没人指得着旧的那些。
   */
  const ROW_VERSION = 1;

  const save = async (entry: Held): Promise<void> => {
    if (input.store === undefined) {
      return;
    }
    const one = entry.artifact;
    await input.store.put({
      scope,
      id: one.ref.id,
      version: ROW_VERSION,
      shape: SHAPE,
      value: {
        id: one.ref.id,
        type: one.type,
        title: one.title,
        bodyRef: one.bodyRef?.id,
        index: { ...one.index },
        related: one.related.map((each) => each.id),
        state: one.state,
        version: one.version,
        origin: one.origin,
        previous:
          entry.previous === undefined
            ? undefined
            : {
                title: entry.previous.title,
                bodyRef: entry.previous.bodyRef?.id,
                version: entry.previous.version,
              },
      },
    });
  };

  /**
   * 同一条资产上的改动**一个接一个**跑：版本核对、落盘、改内存在同一段里做完，
   * 下一笔才开始。不排队的话，两笔都按 v1 核过、都去落盘，后到的那笔悄悄盖掉
   * 先到的——条件写就成了后写赢。
   */
  const lanes = new Map<string, Promise<unknown>>();
  const serially = <T>(id: string, task: () => Promise<T>): Promise<T> => {
    const run = (lanes.get(id) ?? Promise.resolve()).then(task);
    const tail = run.then(() => undefined, () => undefined);
    lanes.set(id, tail);
    void tail.then(() => {
      if (lanes.get(id) === tail) lanes.delete(id);
    });
    return run;
  };

  /** 一次改动：上一版留着供回退，版本 +1。**先落盘，再改内存。** 只在 `serially` 里调。 */
  const change = async (
    entry: Held,
    after: { readonly title: string; readonly bodyRef: ExactRef<"resource"> | undefined },
  ): Promise<Artifact> => {
    const next: Held = {
      previous: entry.artifact,
      artifact: { ...entry.artifact, title: after.title, bodyRef: after.bodyRef, version: entry.artifact.version + 1 },
    };
    await save(next);
    entry.previous = next.previous;
    entry.artifact = next.artifact;
    return entry.artifact;
  };

  return {
    async hydrate(): Promise<void> {
      if (input.store === undefined) {
        return;
      }
      // **落盘那份是真相。** 逐行校验与坏行隔离：一条损坏记录不拖垮其余资产，同步清掉盘上已不存在的旧内存项。
      const seen = new Set<string>();
      for (const row of await input.store.list(scope)) {
        try {
          const one = row?.value;
          if (!isValidStoredArtifact(one)) continue;
          const artifact: Artifact = {
            // 引用**重新铸**：存下去的那个是上一个进程铸的。
            ref: mintRef("artifact", one.id),
            type: one.type,
            title: one.title,
            bodyRef: one.bodyRef === undefined ? undefined : mintRef("resource", one.bodyRef),
            index: Object.freeze({ ...one.index }),
            related: Object.freeze(one.related.map((each) => mintRef("artifact", each))),
            state: one.state,
            version: one.version,
            origin: one.origin,
          };
          held.set(one.id, {
            artifact,
            /*
             * 上一版也读回来。
             *
             * 不读的话，重启之后一条刚改过的资产就**回退不了了**——而
             * 人看着它明明有一个「改过」的版本号。
             */
            previous:
              one.previous === undefined
                ? undefined
                : {
                    ...artifact,
                    title: one.previous.title,
                    bodyRef:
                      one.previous.bodyRef === undefined
                        ? undefined
                        : mintRef("resource", one.previous.bodyRef),
                    version: one.previous.version,
                  },
          });
          seen.add(one.id);
        } catch {
          // 坏行隔离跳过。
        }
      }
      for (const id of held.keys()) {
        if (!seen.has(id)) held.delete(id);
      }
    },

    registerType(type): ArtifactType {
      types.set(type.name, type);
      return type;
    },

    types(): readonly ArtifactType[] {
      return [...types.values()];
    },

    async create(request): Promise<Artifact> {
      const artifact = make(request.type, request.title, "published", request);
      const entry = { artifact, previous: undefined };
      // **先落盘，再进表**——反过来一次写不下去会留下「内存里有、盘上没有」。
      await save(entry);
      held.set(artifact.ref.id, entry);
      return artifact;
    },

    async harvest(request): Promise<Artifact> {
      // **默认未发布。**
      const artifact = make(request.type, request.title, "candidate", request);
      const entry = { artifact, previous: undefined };
      await save(entry);
      held.set(artifact.ref.id, entry);
      return artifact;
    },

    promote(ref): Promise<Artifact> {
      return serially(ref.id, async () => {
        const entry = entryOf(ref);
        if (entry.artifact.state === "published") {
          return entry.artifact;
        }
        const next = { ...entry.artifact, state: "published" as const, version: entry.artifact.version + 1 };
        // 晋升开启正式生命周期：清空候选阶段的 previous，确保 revert 绝不会把已发布资产退回 candidate，并与 hydrate 对齐。
        await save({ artifact: next, previous: undefined });
        entry.artifact = next;
        entry.previous = undefined;
        return entry.artifact;
      });
    },

    discard(ref): Promise<void> {
      return serially(ref.id, async () => {
        const entry = held.get(ref.id);
        if (entry === undefined || entry.artifact.state !== "candidate") {
          // **不影响正式资产。** 只有候选能被丢弃。
          return;
        }
        /*
         * **盘上那份也真删掉。**
         *
         * 丢弃的是一条**从没被人点过头的候选**——它不是一件该留在账上
         * 的事实。只从内存里拿掉的话，重启之后它又回来了，而人明明丢过。
         */
        if (input.store !== undefined) {
          await input.store.purge(scope, ref.id, ROW_VERSION);
        }
        held.delete(ref.id);
      });
    },

    get(ref): Artifact | undefined {
      return held.get(ref.id)?.artifact;
    },

    list(filter = {}): readonly Artifact[] {
      return [...held.values()]
        .map((entry) => entry.artifact)
        .filter(
          (artifact) =>
            (filter.type === undefined || artifact.type === filter.type) &&
            (filter.state === undefined || artifact.state === filter.state),
        );
    },

    preview(request): MutationPreview {
      const entry = entryOf(request.ref);
      // **零写入。** 这个函数只算「将变成什么样」。
      return {
        ref: request.ref,
        before: { title: entry.artifact.title, bodyRef: entry.artifact.bodyRef?.id },
        after: {
          title: request.title ?? entry.artifact.title,
          bodyRef: (request.bodyRef ?? entry.artifact.bodyRef)?.id,
        },
        atVersion: entry.artifact.version,
        expiresAtMs: request.nowMs + (request.ttlMs ?? DEFAULT_PREVIEW_TTL_MS),
      };
    },

    commit(preview, nowMs): Promise<Artifact> {
      return serially(preview.ref.id, async () => {
        const entry = entryOf(preview.ref);
        if (nowMs >= preview.expiresAtMs) {
          // 过期预览不能拿来真改。**让人重新看一遍。**
          throw createPrologueError(
            "ARTIFACT_PREVIEW_STALE",
            "That preview expired; look at the change again before confirming. Nothing was written.",
          );
        }
        if (entry.artifact.version !== preview.atVersion) {
          // **别人已经改过。** 零写入。
          throw createPrologueError(
            "ARTIFACT_PREVIEW_STALE",
            "That artifact changed after the preview was taken; nothing was written.",
          );
        }
        return change(entry, {
          title: preview.after.title,
          bodyRef: preview.after.bodyRef === undefined ? undefined : mintRef("resource", preview.after.bodyRef),
        });
      });
    },

    update(request): Promise<Artifact> {
      return serially(request.ref.id, async () => {
        const entry = entryOf(request.ref);
        if (request.expectedVersion !== undefined && entry.artifact.version !== request.expectedVersion) {
          throw createPrologueError(
            "ARTIFACT_PREVIEW_STALE",
            `That artifact is at version ${String(entry.artifact.version)}, not ${String(request.expectedVersion)}; nothing was written.`,
          );
        }
        return change(entry, {
          title: request.title ?? entry.artifact.title,
          bodyRef: request.bodyRef ?? entry.artifact.bodyRef,
        });
      });
    },

    revert(ref): Promise<Artifact> {
      return serially(ref.id, async () => {
        const entry = entryOf(ref);
        const type = typeOf(entry.artifact.type);
        if (!type.revertible) {
          // **说出来，不假装成功。**
          throw createPrologueError(
            "ARTIFACT_NOT_REVERTIBLE",
            `Artifacts of type "${type.name}" cannot be reverted; nothing changed.`,
          );
        }
        if (entry.previous === undefined) {
          throw createPrologueError(
            "ARTIFACT_NOT_REVERTIBLE",
            "That artifact has no confirmed change to revert; nothing changed.",
          );
        }
        const next: Held = {
          artifact: { ...entry.previous, state: entry.artifact.state, version: entry.artifact.version + 1 },
          previous: undefined,
        };
        await save(next);
        entry.artifact = next.artifact;
        entry.previous = undefined;
        return entry.artifact;
      });
    },
  };
}
