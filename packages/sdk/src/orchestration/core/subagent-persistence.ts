import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import type { SubagentHandle, SubagentReport } from "./subagent.js";
/**
 * 子任务登记的落盘形状。
 *
 * **只存关系、引用和收场标记**：谁派的、派给谁、哪一次 Run、哪个角色、当时是否报告未知写。不复制
 * 另一本事件账，也不把子任务正文或完整开始输入写进公开元数据。
 *
 * 完整合同在 `runtime/` 的登记表存法里。这一册只声明「我要什么」，
 * 装配根把真的那一份传进来——从这里 import 回去会成环。
 */

export interface StoredSubagent {
  readonly queued?: string;
  readonly unstartedRun?: string;
  readonly authority?: import("./subagent-input.js").SubagentAuthority;
  readonly id: string;
  readonly key: string;
  /** 父亲那一次的幂等键。兼容旧的 `parent` 字段。 */
  readonly parent: string;
  /** The depth already used at dispatch. A missing intermediate row does not promote its descendants. */
  readonly depth?: number;
  readonly parentSessionId: string;
  readonly parentSessionRevision: number;
  readonly parentRunId: string;
  readonly parentRunRevision: number;
  readonly sessionId: string;
  readonly sessionRevision: number;
  readonly runSessionId?: string;
  readonly runId: string;
  readonly runRevision: number;
  readonly packRole?: SubagentHandle["packRole"];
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
  readonly attempts?: readonly { readonly id: string; readonly revision: number; readonly reconcileRequired?: true }[];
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
    readonly shape: number;
    readonly value: StoredSubagent;
  }): Promise<unknown>;
  get?(scope: { readonly kind: "global" }, id: string): Promise<{ readonly value: StoredSubagent } | undefined>;
  list(scope: { readonly kind: "global" }): Promise<
    readonly { readonly value: StoredSubagent }[]
  >;
}

/** 这一版代码认的行形状。 */
export const SUBAGENT_ROW_SHAPE = 1;
export function subagentRow(handle: SubagentHandle, report?: SubagentReport, uncertainAtEnd?: ReadonlySet<string>, depth?: number) {
  return { scope: { kind: "global" } as const, id: handle.ref.id,
    shape: SUBAGENT_ROW_SHAPE, value: { ...storedOf(handle, report, uncertainAtEnd), ...(depth === undefined ? {} : { depth }) } };
}

function storedOf(handle: SubagentHandle, report?: SubagentReport, uncertainAtEnd?: ReadonlySet<string>): StoredSubagent {
  const persisted: StoredSubagent["state"] =
    handle.queued ? "running" : report !== undefined
      ? report.state
      : handle.state === "completed" || handle.state === "failed" || handle.state === "cancelled"
        ? handle.state
        : "running";
  return {
    ...(handle.queued && { queued: handle.queued }),
    ...(handle.unstartedRun && { unstartedRun: handle.unstartedRun }),
    id: handle.ref.id,
    key: handle.key,
    parent: handle.parent,
    parentSessionId: handle.parentSession.id,
    parentSessionRevision: handle.parentSession.revision,
    parentRunId: handle.parentRun.id,
    parentRunRevision: handle.parentRun.revision,
    sessionId: handle.session.id,
    sessionRevision: handle.session.revision,
    ...(handle.runSession && { runSessionId: handle.runSession.id }),
    runId: handle.run.id,
    runRevision: handle.run.revision,
    ...(handle.packRole && { packRole: handle.packRole }),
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
    attempts: (handle.attempts ?? [handle.run]).map(({ id, revision }) => ({
      id, revision, ...(uncertainAtEnd?.has(id) && { reconcileRequired: true as const }),
    })),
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
  readonly uncertainAtEnd?: ReadonlySet<string>;
  readonly report: SubagentReport | undefined;
  readonly durable: boolean;
  readonly abandoned: boolean;
  persistTail: Promise<void>;
}

/** Serialize each row's writes, expose admission failures, and drain all queued writes at shutdown. */
export function createSubagentPersistence(input: { readonly depthOf?: (session: string) => number | undefined; readonly store?: SubagentRowStore; readonly onPersistFailure?: (error: unknown) => void }) {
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

  const queueSave = (entry: PersistedEntry, snapshot: Pick<PersistedEntry, "handle" | "report"> = entry): Promise<void> => {
    // A preceding save must never pick up the next (still provisional) attempt while it waits in line.
    const row = subagentRow(snapshot.handle, snapshot.report, entry.uncertainAtEnd, input.depthOf?.(entry.handle.session.id));
    const write = entry.persistTail.then(async () => {
      if (entry.abandoned || !entry.durable || !input.store) return;
      try {
        await input.store.put(row);
      } catch (error) {
        if (!input.store.get) throw error;
        // The Host may have committed without returning the acknowledgement. Never retry the write here.
        let observed;
        try {
          observed = await input.store.get(row.scope, row.id);
        } catch {
          throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The child registration could not be confirmed.");
        }
        if (!observed || stableStringify(observed.value) !== stableStringify(row.value)) throw error;
      }
    });
    entry.persistTail = write.then(
      () => undefined,
      () => undefined,
    );
    return rememberWrite(write);
  };

  return {
    queueSave,
    trackSettlement(work: Promise<void>) {
      // Handback begins synchronously at the terminal event. Its durable write may be queued much later.
      void rememberWrite(work).catch(() => undefined);
    },
    async flush() {
      while (pendingWrites.size > 0) {
        await Promise.all([...pendingWrites]);
      }
    },
  };
}
