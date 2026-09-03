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
  /** 安全索引。**不放正文，也不放密钥。** */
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

export interface ArtifactRegistry {
  registerType(type: ArtifactType): ArtifactType;
  types(): readonly ArtifactType[];
  /** 直接发布一条资产。 */
  create(input: {
    readonly type: string;
    readonly title: string;
    readonly bodyRef?: ExactRef<"resource">;
    readonly index?: Readonly<Record<string, string | number | boolean>>;
    readonly related?: readonly ExactRef<"artifact">[];
  }): Artifact;
  /**
   * 从一次执行结果里收一条候选。
   *
   * **默认停在候选，不自动发布。** Agent 不能自己把候选标成已发布——
   * 所以晋升是另一个入口，而且要过权限。
   */
  harvest(input: {
    readonly type: string;
    readonly title: string;
    readonly origin: string;
    readonly bodyRef?: ExactRef<"resource">;
  }): Artifact;
  /** 晋升。**过权限之后**候选才成为正式资产。 */
  promote(ref: ExactRef<"artifact">, authorized: boolean): Artifact;
  /** 丢弃候选。**不影响正式资产。** */
  discard(ref: ExactRef<"artifact">): void;
  get(ref: ExactRef<"artifact">): Artifact | undefined;
  list(filter?: { readonly type?: string; readonly state?: ArtifactState }): readonly Artifact[];
  /** 算出将变成什么样，带过期时间。**零写入。** */
  preview(input: {
    readonly ref: ExactRef<"artifact">;
    readonly title?: string;
    readonly bodyRef?: ExactRef<"resource">;
    readonly nowMs: number;
    readonly ttlMs?: number;
  }): MutationPreview;
  /** 确认。**核预览仍有效、基础内容没被别人改过。** */
  commit(preview: MutationPreview, nowMs: number): Artifact;
  /** 回到确认前那一版。**不能回退的类别要说出来。** */
  revert(ref: ExactRef<"artifact">): Artifact;
}

interface Held {
  artifact: Artifact;
  /** 上一版。回退回到它。 */
  previous: Artifact | undefined;
}

const DEFAULT_PREVIEW_TTL_MS = 5 * 60 * 1000;

export function createArtifactRegistry(input: {
  readonly newId: () => string;
  readonly includeBuiltIns?: boolean;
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

  /** 安全索引的体检。**索引是要进列表的**——不许夹带正文或密钥。 */
  const assertIndexSafe = (index: Readonly<Record<string, string | number | boolean>>): void => {
    for (const [key, value] of Object.entries(index)) {
      if (/secret|token|key|password|credential/i.test(key)) {
        throw createPrologueError(
          "ARTIFACT_TYPE_UNKNOWN",
          `An artifact index may not carry "${key}"; that belongs in the body resource.`,
        );
      }
      if (typeof value === "string" && value.length > 200) {
        // 长文本进索引就是把正文塞进列表。
        throw createPrologueError(
          "ARTIFACT_TYPE_UNKNOWN",
          `Index field "${key}" is too long; large content belongs in the body resource.`,
        );
      }
    }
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
    assertIndexSafe(options.index ?? {});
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

  return {
    registerType(type): ArtifactType {
      if (types.has(type.name)) {
        throw createPrologueError(
          "ARTIFACT_TYPE_UNKNOWN",
          `Artifact type "${type.name}" is already registered.`,
        );
      }
      types.set(type.name, type);
      return type;
    },

    types(): readonly ArtifactType[] {
      return [...types.values()];
    },

    create(request): Artifact {
      const artifact = make(request.type, request.title, "published", request);
      held.set(artifact.ref.id, { artifact, previous: undefined });
      return artifact;
    },

    harvest(request): Artifact {
      // **默认未发布。**
      const artifact = make(request.type, request.title, "candidate", request);
      held.set(artifact.ref.id, { artifact, previous: undefined });
      return artifact;
    },

    promote(ref, authorized): Artifact {
      const entry = entryOf(ref);
      if (entry.artifact.state !== "candidate") {
        throw createPrologueError("ARTIFACT_NOT_FOUND", "That artifact is not a candidate.");
      }
      if (!authorized) {
        // **Agent 不能自己把候选标成已发布。** 没过权限就不动。
        throw createPrologueError(
          "ARTIFACT_NOT_FOUND",
          "Promoting a candidate needs authorization; it is still a candidate.",
        );
      }
      entry.artifact = { ...entry.artifact, state: "published", version: entry.artifact.version + 1 };
      return entry.artifact;
    },

    discard(ref): void {
      const entry = held.get(ref.id);
      if (entry === undefined || entry.artifact.state !== "candidate") {
        // **不影响正式资产。** 只有候选能被丢弃。
        return;
      }
      held.delete(ref.id);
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

    commit(preview, nowMs): Artifact {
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
      entry.previous = entry.artifact;
      entry.artifact = {
        ...entry.artifact,
        title: preview.after.title,
        bodyRef:
          preview.after.bodyRef === undefined ? undefined : mintRef("resource", preview.after.bodyRef),
        version: entry.artifact.version + 1,
      };
      return entry.artifact;
    },

    revert(ref): Artifact {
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
      entry.artifact = { ...entry.previous, version: entry.artifact.version + 1 };
      entry.previous = undefined;
      return entry.artifact;
    },
  };
}
