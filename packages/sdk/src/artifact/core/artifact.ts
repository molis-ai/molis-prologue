import { artifactStorage, isIndex, type ArtifactRowStore, type Held } from "./artifact-storage.js";
import { createPrologueError, mintRef, validateExactRef, type ExactRef } from "../../kernel/core/index.js";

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

export interface ArtifactRegistry {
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
  /** 回到确认前那一版。**不能回退的类别要说出来。** */
  revert(ref: ExactRef<"artifact">): Promise<Artifact>;
}

export interface ManagedArtifacts {
  readonly app: ArtifactRegistry;
  hydrate(): Promise<void>;
}

function invalid(): never {
  throw createPrologueError("ARTIFACT_INPUT_INVALID", "Supply a registered type, a text title, scalar index fields and valid references.");
}

function exact<K extends "artifact" | "resource">(raw: ExactRef<K>, kind: K): ExactRef<K> {
  const ref = validateExactRef(raw, kind);
  if (ref.revision !== 1) invalid();
  return Object.freeze(ref);
}

function titleOf(title: string): string {
  if (typeof title !== "string") invalid();
  return title;
}

export function createArtifactRegistry(input: {
  readonly newId: () => string;
  readonly now: () => Promise<number>;
  readonly ready?: () => void;
  readonly verifyBody?: (body: ExactRef<"resource">) => Promise<void>;
  readonly checkBody?: (body: ExactRef<"resource">, now: number) => void;
  readonly store?: ArtifactRowStore;
  readonly skipped?: () => void;
}): ManagedArtifacts {
  const ready = input.ready ?? (() => {});
  const storage = input.store && artifactStorage(input.store, input.skipped);
  const types = new Map<string, ArtifactType>();
  let held = new Map<string, Held>();
  const typeOf = (name: string): ArtifactType => {
    const type = types.get(name);
    if (!type) throw createPrologueError("ARTIFACT_TYPE_UNKNOWN", "There is no registered artifact type with that name; nothing was written.");
    return type;
  };
  const entryOf = (id: string): Held => {
    const entry = held.get(id);
    if (!entry) throw createPrologueError("ARTIFACT_NOT_FOUND", "That artifact does not exist.");
    return entry;
  };
  const assertRevertible = (type: string) => {
    if (!typeOf(type).revertible) throw createPrologueError("ARTIFACT_NOT_REVERTIBLE", "This type cannot be reverted, so nothing changed.");
  };
  // A new immutable entry becomes visible only after the write or equivalent readback.
  const save = async (one: Artifact, options: {
    readonly prior?: Held; readonly previous?: Artifact;
    readonly reverting?: true; readonly verifyBody?: boolean;
  } = {}): Promise<Artifact> => {
    const { prior, previous, reverting } = options;
    const body = !prior || prior.artifact.state !== one.state || options.verifyBody ? one.bodyRef : undefined;
    const next = { at: prior?.at ?? 0, artifact: Object.freeze(one), previous };
    let now = 0;
    const current = () => {
      ready();
      if (reverting) assertRevertible(one.type);
      if (body) input.checkBody?.(body, now);
      if (!prior) for (const ref of one.related) entryOf(ref.id);
    };
    const afterAuthorization = async () => {
      ready();
      if (!prior && one.related.length) await storage?.requireRelated(one.related);
      if (body) await input.verifyBody?.(body);
      if (body) {
        now = await input.now();
        if (!Number.isFinite(now)) throw createPrologueError("HOST_RESPONSE_INVALID", "The artifact clock is unavailable.");
      }
    };
    ready();
    if (storage) next.at = await storage.save(next, { current, afterAuthorization });
    else { await afterAuthorization(); current(); }
    held.set(one.ref.id, next);
    return next.artifact;
  };
  const make = (type: string, title: string, state: ArtifactState, bodyRef: Artifact["bodyRef"],
    index: Artifact["index"] = {}, links: Artifact["related"] = [], origin?: string): Artifact => {
    ready();
    typeOf(type);
    if (!isIndex(index) || !Array.isArray(links)) invalid();
    if (state === "candidate" && (typeof origin !== "string" || origin.length === 0)) invalid();
    const related = links.map(ref => exact(ref, "artifact"));
    for (const ref of related) entryOf(ref.id);
    return {
      ref: Object.freeze(mintRef("artifact", input.newId())), type, state, title: titleOf(title),
      bodyRef: bodyRef === undefined ? undefined : exact(bodyRef, "resource"),
      index: Object.freeze({ ...index }), related: Object.freeze(related), origin, version: 1,
    };
  };

  const lanes = new Map<string, Promise<void>>();
  const serially = <T>(id: string, task: (id: string) => Promise<T>): Promise<T> => {
    const run = (lanes.get(id) ?? Promise.resolve()).then(() => { ready(); return task(id); });
    const tail = run.then(() => undefined, () => undefined);
    lanes.set(id, tail);
    void tail.then(() => { if (lanes.get(id) === tail) lanes.delete(id); });
    return run;
  };
  const change = (entry: Held, title: string | undefined, bodyRef: Artifact["bodyRef"]) => {
    const before = entry.artifact;
    typeOf(before.type);
    return save({ ...before, title: title ?? before.title, bodyRef: bodyRef ?? before.bodyRef,
      version: before.version + 1 }, { prior: entry, previous: before, verifyBody: bodyRef !== undefined });
  };

  const app: ArtifactRegistry = {
    registerType({ name, revertible }) {
      ready();
      if (typeof name !== "string" || !name.trim() || typeof revertible !== "boolean") invalid();
      const type = Object.freeze({ name, revertible });
      types.set(name, type);
      return type;
    },
    types() { ready(); return [...types.values()]; },
    async create({ type, title, bodyRef, index, related }) {
      return save(make(type, title, "published", bodyRef, index, related));
    },
    async harvest({ type, title, origin, bodyRef }) {
      return save(make(type, title, "candidate", bodyRef, {}, [], origin));
    },
    async promote(ref) {
      return serially(exact(ref, "artifact").id, async id => {
        const entry = entryOf(id);
        const one = entry.artifact;
        if (one.state === "published") return one;
        typeOf(one.type);
        return save({ ...one, state: "published", version: one.version + 1 }, { prior: entry });
      });
    },
    async discard(ref) {
      return serially(exact(ref, "artifact").id, async id => {
        const entry = held.get(id);
        if (entry?.artifact.state !== "candidate") return;
        await storage?.discard(entry, ready);
        held.delete(id);
      });
    },
    get(ref) { ready(); return held.get(exact(ref, "artifact").id)?.artifact; },
    list({ type, state } = {}) {
      ready();
      return [...held.values()].map(entry => entry.artifact).filter(one =>
        (type === undefined || one.type === type) && (state === undefined || one.state === state));
    },
    async update({ ref, title, bodyRef, expectedVersion }) {
      const body = bodyRef === undefined ? undefined : exact(bodyRef, "resource");
      const text = title === undefined ? undefined : titleOf(title);
      return serially(exact(ref, "artifact").id, async id => {
        const entry = entryOf(id);
        if (expectedVersion !== undefined && entry.artifact.version !== expectedVersion)
          throw createPrologueError("STORAGE_CONFLICT", "This artifact changed. Nothing was written.");
        return change(entry, text, body);
      });
    },
    async revert(ref) {
      return serially(exact(ref, "artifact").id, async id => {
        const entry = entryOf(id);
        assertRevertible(entry.artifact.type);
        if (!entry.previous) {
          throw createPrologueError("ARTIFACT_NOT_REVERTIBLE", "That artifact has no revertible change, so nothing changed.");
        }
        return save({ ...entry.previous, state: entry.artifact.state, version: entry.artifact.version + 1 },
          { prior: entry, reverting: true, verifyBody: entry.previous.bodyRef?.id !== entry.artifact.bodyRef?.id });
      });
    },
  };
  return {
    app: Object.freeze(app),
    async hydrate() { if (storage) held = await storage.load(); },
  };
}
