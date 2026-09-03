import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost } from "../../host/core/index.js";
import type {
  ModelEvent,
  ResourceBinding,
  SelectAdapter,
  StartRunInput,
} from "../../model/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import { assertAssembled, type AssembledModules, type ScopedStorage } from "../../runtime/core/index.js";
import { startRun, type Run, type RunDriver } from "./run.js";

/**
 * - `active`：能开 Run。
 * - `archived`：墓碑。**可以再恢复成活跃**——归档不是删除。
 * - `purged`：按密钥作废，正文再也读不出来。
 */
export type SessionState = "active" | "archived" | "purged";

const SESSION_KIND = "sessions";

/** 清除前的预览。**过期预览不能拿来真删**，所以它带着当时的版本。 */
export interface PurgePreview {
  readonly sessionRef: ExactRef<"session">;
  /** 会一起作废的已终态 Run 数。 */
  readonly runs: number;
  /** 预览时这条记录的版本。真删时版本变了就作废。 */
  readonly atVersion: number;
}

export interface Session {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  /** 临时 Session 不落盘，**不承诺跨进程**。 */
  readonly ephemeral: boolean;
  startRun(input: StartRunInput, drive?: RunDriver): Promise<Run>;
  /**
   * 已终态的 Run 按精确引用回放。**Provider 调用次数为零**——
   * 回放读的是事件账，不是再打一次模型。
   */
  replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]>;
  archive(): Promise<void>;
  restore(): Promise<void>;
  previewPurge(): Promise<PurgePreview>;
  purge(preview: PurgePreview): Promise<void>;
}

export interface SessionDeps {
  readonly host: PrologueHost;
  readonly assembled: AssembledModules;
  readonly store: ScopedStorage;
  readonly track: (run: Run) => void;
  readonly newId: () => string;
  /** 装配好的协议名单。Session 不认识具体协议，只负责把它传下去。 */
  readonly selectAdapter: SelectAdapter;
  /** 资源绑定的解析器（含血缘核对）。Session 同样只是传下去。 */
  readonly bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) => BoundAttachments;
  readonly assertBindable: (binding: ResourceBinding) => void;
}

/** 落盘的那部分。正文在加密体里，这里只有状态。 */
interface Persisted {
  readonly state: SessionState;
}

function secureBodyFor(id: string): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ sessionId: id }));
}

/**
 * 唯一的 Session 工厂。新建和重开走同一条路，区别只在起始版本与状态——
 * 持久化逻辑因此只有一份。
 */
function makeSession(
  deps: SessionDeps,
  seed: { readonly id: string; readonly state: SessionState; readonly version: number; readonly ephemeral: boolean },
): Session {
  const ref = mintRef("session", seed.id);
  // 已终态 Run 的事件账。回放只读这里，不碰 Provider。
  const terminal = new Map<string, readonly ModelEvent[]>();
  let state = seed.state;
  let version = seed.version;

  const persist = async (next: SessionState): Promise<void> => {
    if (!seed.ephemeral) {
      const record = await deps.store.commit({
        kind: SESSION_KIND,
        id: seed.id,
        expectedVersion: version,
        metadata: { state: next } satisfies Persisted as unknown as Record<string, unknown>,
        // 状态变更保留加密体；只有清除才作废它。
        secureBody: secureBodyFor(seed.id),
      });
      version = record.version;
    }
    state = next;
  };

  const assertActive = (): void => {
    if (state !== "active") {
      throw createPrologueError(
        "SESSION_NOT_ACTIVE",
        `This session is ${state}; only an active session can start or replay work.`,
      );
    }
  };

  const assertNotPurged = (what: string): void => {
    if (state === "purged") {
      // 清除是按密钥作废，回不来。不能假装成功。
      throw createPrologueError("SESSION_NOT_ACTIVE", `A purged session cannot be ${what}.`);
    }
  };

  return {
    ref,
    get state() {
      return state;
    },
    ephemeral: seed.ephemeral,

    async startRun(start: StartRunInput, drive?: RunDriver): Promise<Run> {
      assertActive();
      assertAssembled(deps.assembled, "model", "Starting a model run");
      // 带授权根就是 Agent 那条路：要装了 Agent 和工作区才有。
      // 未装配时这里失败，出网和读盘次数都为零。
      if (start.rootRef !== undefined) {
        assertAssembled(deps.assembled, "agent", "Running an Agent over a project");
        assertAssembled(deps.assembled, "workspace", "Reading a project");
      }
      const run = startRun({
        host: deps.host,
        start,
        runRef: mintRef("run", deps.newId()),
        selectAdapter: deps.selectAdapter,
        bindAttachments: deps.bindAttachments,
        assertBindable: deps.assertBindable,
        onTerminal: (runId, events) => terminal.set(runId, events),
        ...(drive === undefined ? {} : { drive }),
      });
      deps.track(run);
      return run;
    },

    async replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]> {
      assertActive();
      const held = terminal.get(runRef.id);
      if (held === undefined) {
        // 没到终态、或不是这个 Session 的 Run。不含糊地报不可回放，
        // 也不悄悄再打一次模型。
        throw createPrologueError(
          "RUN_NOT_REPLAYABLE",
          "Only a run that already reached a terminal state can be replayed by reference.",
        );
      }
      return held;
    },

    async archive(): Promise<void> {
      assertNotPurged("archived");
      await persist("archived");
    },

    async restore(): Promise<void> {
      assertNotPurged("restored");
      await persist("active");
    },

    async previewPurge(): Promise<PurgePreview> {
      assertNotPurged("previewed");
      return { sessionRef: ref, runs: terminal.size, atVersion: version };
    },

    async purge(preview: PurgePreview): Promise<void> {
      if (preview.sessionRef.id !== seed.id) {
        throw createPrologueError("SESSION_NOT_ACTIVE", "That purge preview is for another session.");
      }
      // 过期预览不能拿来真删：中间状态变过就作废，让调用方重新看一遍。
      if (preview.atVersion !== version) {
        throw createPrologueError(
          "SESSION_PURGE_PREVIEW_STALE",
          "This session changed after the purge preview; look at it again before purging.",
        );
      }
      if (!seed.ephemeral) {
        // 按密钥作废：先墓碑（记录还在账上），再物理清掉带密钥的正文。
        const tombstone = await deps.store.remove({
          kind: SESSION_KIND,
          id: seed.id,
          expectedVersion: version,
        });
        version = tombstone.version;
        await deps.store.purge({ kind: SESSION_KIND, id: seed.id });
      }
      terminal.clear();
      state = "purged";
    },
  };
}

export async function createSession(
  deps: SessionDeps,
  options: { readonly ephemeral?: boolean } = {},
): Promise<Session> {
  const id = deps.newId();
  const ephemeral = options.ephemeral === true;
  if (ephemeral) {
    return makeSession(deps, { id, state: "active", version: 0, ephemeral: true });
  }
  // 默认加密：Session 的私有正文走加密体，元数据只留状态。
  // 加密不可用时这里就失败，不会退成明文存一份。
  const record = await deps.store.commit({
    kind: SESSION_KIND,
    id,
    expectedVersion: 0,
    metadata: { state: "active" } satisfies Persisted as unknown as Record<string, unknown>,
    secureBody: secureBodyFor(id),
  });
  return makeSession(deps, { id, state: "active", version: record.version, ephemeral: false });
}

/**
 * 按精确引用把落盘的 Session 打开。
 *
 * 异应用拿不到——`store` 已经按应用身份隔离，越权看到的是「没有」。
 * 已清除的也是「没有」：报「不许」会泄漏邻域里到底有没有这条。
 */
export async function openSession(
  deps: SessionDeps,
  ref: ExactRef<"session">,
): Promise<Session | undefined> {
  const held = await deps.store.get({ kind: SESSION_KIND, id: ref.id });
  if (held === undefined || held.tombstoned) {
    return undefined;
  }
  const persisted = held.metadata as unknown as Persisted;
  return makeSession(deps, {
    id: ref.id,
    state: persisted.state,
    version: held.version,
    ephemeral: false,
  });
}
