import type { SubagentHandle, SubagentReport } from "./subagent.js";
/**
 * 子任务登记的落盘形状。
 *
 * **只存关系与引用**：谁派的、派给谁、哪一次 Run、哪个角色。不复制
 * 另一本事件账，也不把子任务正文或完整开始输入写进公开元数据。
 *
 * 完整合同在 `runtime/` 的登记表存法里。这一册只声明「我要什么」，
 * 装配根把真的那一份传进来——从这里 import 回去会成环。
 */

export interface StoredSubagent {
  readonly authority?: import("./subagent-input.js").SubagentAuthority;
  readonly id: string;
  readonly key: string;
  /** 父亲那一次的幂等键。兼容旧的 `parent` 字段。 */
  readonly parent: string;
  readonly parentSessionId: string;
  readonly parentSessionRevision: number;
  readonly parentRunId: string;
  readonly parentRunRevision: number;
  readonly sessionId: string;
  readonly sessionRevision: number;
  readonly runId: string;
  readonly runRevision: number;
  readonly characterId?: string;
  readonly characterRevision?: number;
  /**
   * 选出的目录标识。旧行可以没有这一段——恢复时当作未绑定目录。
   */
  readonly workspaceId?: string;
  readonly workspaceRootId?: string;
  readonly workspaceRootRevision?: number;
  readonly startedAtMs: number;
  /** 求交之后的工具名单（续跑按它收窄）。旧行没有这一段。 */
  readonly tools?: readonly string[];
  /** 它工作的目录根；没有就是这一跑没有根。旧行没有这一段。 */
  readonly rootId?: string;
  readonly rootRevision?: number;
  /** 同一子任务跑过的每一跑，第一项是派出那一次。旧行没有这一段。 */
  readonly attempts?: readonly { readonly id: string; readonly revision: number }[];
  /** 派出时冻住的收窄面（网络、模式、沙箱、引用题）。旧行没有这一段。 */
  readonly envelope?: {
    readonly network: { readonly model: boolean; readonly web: boolean };
    readonly mode: string;
    readonly sandbox?: string;
    readonly askUserReferenceKinds?: readonly Readonly<{ kind: string; title: string }>[];
    readonly memory?: Readonly<{ recall: boolean; write: false }> & Readonly<Record<string, unknown>>;
  };
  /**
   * 落盘时看到的状态。恢复时仍以原子 Run 的已提交事实为准；
   * `running` 在新进程里不得继续显示为 running。
   */
  readonly state: "running" | "completed" | "failed" | "cancelled";
}

/**
 * 这张表落盘要用到的那两件事。**只要这两样。**
 */
export interface SubagentRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredSubagent;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<
    readonly { readonly value: StoredSubagent }[]
  >;
}

/** 这一版代码认的行形状。 */
export const SUBAGENT_ROW_SHAPE = 1;

/**
 * 落盘那一行的版本号。**恒等于 1。**
 *
 * 存储那一层的「版本」是形状指纹，不是「这条改了几次」。
 */
export const SUBAGENT_ROW_VERSION = 1;

function storedOf(handle: SubagentHandle, report?: SubagentReport): StoredSubagent {
  const persisted: StoredSubagent["state"] =
    report !== undefined
      ? report.state
      : handle.state === "completed" || handle.state === "failed" || handle.state === "cancelled"
        ? handle.state
        : "running";
  return {
    id: handle.ref.id,
    key: handle.key,
    parent: handle.parent,
    parentSessionId: handle.parentSession.id,
    parentSessionRevision: handle.parentSession.revision,
    parentRunId: handle.parentRun.id,
    parentRunRevision: handle.parentRun.revision,
    sessionId: handle.session.id,
    sessionRevision: handle.session.revision,
    runId: handle.run.id,
    runRevision: handle.run.revision,
    ...(handle.character === undefined
      ? {}
      : {
          characterId: handle.character.id,
          characterRevision: handle.character.revision,
        }),
    ...(handle.tools === undefined ? {} : { tools: [...handle.tools] }),
    ...(handle.root === undefined
      ? {}
      : { rootId: handle.root.id, rootRevision: handle.root.revision }),
    ...(handle.attempts === undefined ? {} : { attempts: handle.attempts.map((one) => ({ id: one.id, revision: one.revision })) }),
    ...(handle.envelope === undefined ? {} : { envelope: handle.envelope }),
    ...(handle.authority === undefined ? {} : { authority: handle.authority }),
    ...(handle.workspace === undefined
      ? {}
      : {
          workspaceId: handle.workspace.id,
          workspaceRootId: handle.workspace.rootRef.id,
          workspaceRootRevision: handle.workspace.rootRef.revision,
        }),
    startedAtMs: handle.startedAtMs,
    state: persisted,
  };
}


interface PersistedEntry {
  readonly handle: SubagentHandle;
  readonly report: SubagentReport | undefined;
  readonly durable: boolean;
  readonly abandoned: boolean;
  persistTail: Promise<void>;
}

/** Serialize each row's writes, expose admission failures, and drain all queued writes at shutdown. */
export function createSubagentPersistence(input: { readonly store?: SubagentRowStore; readonly onPersistFailure?: (error: unknown) => void }) {
  const scope = { kind: "global" } as const;
  const pendingWrites = new Set<Promise<void>>();
  const rememberWrite = (work: Promise<void>): Promise<void> => {
    const tracked = work.catch((error: unknown) => {
      input.onPersistFailure?.(error);
      throw error;
    });
    const settled = tracked
      .then(() => undefined, () => undefined)
      .finally(() => {
        pendingWrites.delete(settled);
      });
    pendingWrites.add(settled);
    return tracked;
  };

  const save = async (entry: PersistedEntry): Promise<void> => {
    if (input.store === undefined) {
      return;
    }
    await input.store.put({
      scope,
      id: entry.handle.ref.id,
      version: SUBAGENT_ROW_VERSION,
      shape: SUBAGENT_ROW_SHAPE,
      value: storedOf(entry.handle, entry.report),
    });
  };

  const queueSave = (entry: PersistedEntry): Promise<void> => {
    const write = entry.persistTail.then(async () => {
      if (entry.abandoned || !entry.durable) {
        return;
      }
      await save(entry);
    });
    entry.persistTail = write.then(
      () => undefined,
      () => undefined,
    );
    return rememberWrite(write);
  };

  return {
    queueSave,
    async flush() {
      while (pendingWrites.size > 0) {
        await Promise.all([...pendingWrites]);
      }
    },
  };
}
