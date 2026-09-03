import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost } from "../../host/core/index.js";
import type {
  ModelEvent,
  ResourceBinding,
  SelectAdapter,
  StartRunInput,
  UsageLedger,
} from "../../model/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import { assertAssembled, type AssembledModules, type ScopedStorage } from "../../runtime/core/index.js";
import {
  assertSummaryIsBounded,
  selectInheritedRuns,
  type ForkInput,
  type ForkReceipt,
} from "./fork.js";
import {
  buildExport,
  deserializeEvents,
  readExport,
  serializeEvents,
  type SessionExport,
} from "./export.js";
import { startRun, type Run, type RunDriver } from "./run.js";

/**
 * - `active`：能开 Run。
 * - `archived`：墓碑。**可以再恢复成活跃**——归档不是删除。
 * - `purged`：按密钥作废，正文再也读不出来。
 */
export type SessionState = "active" | "archived" | "purged";

const SESSION_KIND = "sessions";
/** 已终态 Run 的事件账。**正文进加密体**——事件里有模型说的话。 */
const RUN_KIND = "runs";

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
   *
   * 事件账落盘，所以**重启之后仍然回放得出来**。
   */
  replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]>;
  /** 这条 Session 上已终态的 Run。分叉选锚点、导出都要它。 */
  terminalRuns(): Promise<readonly ExactRef<"run">[]>;
  /** 接一本已终态事件账。分叉和导入用；**不是给业务代码伪造历史的口子**。 */
  adoptRun(runRef: ExactRef<"run">, events: readonly ModelEvent[]): Promise<void>;
  /**
   * 从已提交历史分出一条旁路。
   *
   * **打开中的批准、密钥、授权根能力、正在跑的回合都不跟着走**——
   * 新线看不到父线还没批的那次写文件。
   */
  fork(input: ForkInput): Promise<{ readonly session: Session; readonly receipt: ForkReceipt }>;
  /** 打成一个**已脱敏**的包：没有密钥，没有裸路径。SDK 只给包，不上传。 */
  exportPackage(): Promise<SessionExport>;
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
  /**
   * 事件账落盘失败时叫一声。
   *
   * 落盘是异步的、事件是同步发的，所以这一条只能事后报。**不能悄悄吞掉**
   * ——那等于「回放不了但没人知道」。
   */
  readonly onLedgerFailure?: (runRef: ExactRef<"run">, error: unknown) => void;
  /** 装配好的协议名单。Session 不认识具体协议，只负责把它传下去。 */
  readonly selectAdapter: SelectAdapter;
  /** 资源绑定的解析器（含血缘核对）。Session 同样只是传下去。 */
  readonly bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) => BoundAttachments;
  readonly assertBindable: (binding: ResourceBinding) => void;
  /** 跨次预算。整个 Runtime 一本账——每条 Session 一本就没有「跨次」了。 */
  readonly usage: UsageLedger;
}

/** 落盘的那部分。正文在加密体里，这里只有状态。 */
interface Persisted {
  readonly state: SessionState;
  /** 这条 Session 上已终态的 Run，按发生顺序。分叉锚点按它选。 */
  readonly runs?: readonly string[];
}

function secureBodyFor(id: string): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ sessionId: id }));
}

/** Run 的落盘身份。**带上 Session**——别的 Session 不该翻到它。 */
function runRecordId(sessionId: string, runId: string): string {
  return `${sessionId}.${runId}`;
}

/** 从盘上读一本事件账。读不出来就是「没有」，不是空账。 */
async function readLedger(
  deps: SessionDeps,
  sessionId: string,
  runId: string,
  ephemeral: boolean,
): Promise<readonly ModelEvent[] | undefined> {
  if (ephemeral) {
    return undefined;
  }
  const id = runRecordId(sessionId, runId);
  const record = await deps.store.get({ kind: RUN_KIND, id });
  if (record === undefined || record.tombstoned) {
    return undefined;
  }
  const bytes = await deps.store.readSecure({ kind: RUN_KIND, id });
  // 账坏了就是坏了——`deserializeEvents` 会抛。返回空数组会被当成
  // 「这次什么也没发生」。
  return deserializeEvents(new TextDecoder().decode(bytes));
}

/**
 * 唯一的 Session 工厂。新建和重开走同一条路，区别只在起始版本与状态——
 * 持久化逻辑因此只有一份。
 */
function makeSession(
  deps: SessionDeps,
  seed: {
    readonly id: string;
    readonly state: SessionState;
    readonly version: number;
    readonly ephemeral: boolean;
    readonly runs: readonly string[];
  },
): Session {
  const ref = mintRef("session", seed.id);
  // 进程内的一份快取。**真值在盘上**——这里只是省一次读。
  const terminal = new Map<string, readonly ModelEvent[]>();
  // 已终态 Run 的落盘顺序。分叉锚点和导出都按它走。
  const order: string[] = [...seed.runs];
  let state = seed.state;
  let version = seed.version;

  const persist = async (next: SessionState): Promise<void> => {
    if (!seed.ephemeral) {
      const record = await deps.store.commit({
        kind: SESSION_KIND,
        id: seed.id,
        expectedVersion: version,
        metadata: { state: next, runs: [...order] } satisfies Persisted as unknown as Record<
          string,
          unknown
        >,
        // 状态变更保留加密体；只有清除才作废它。
        secureBody: secureBodyFor(seed.id),
      });
      version = record.version;
    }
    state = next;
  };

  /**
   * 一条 Run 走到终态：**先把事件账落盘，再记进目录**。
   *
   * 反过来会留下「目录里有、账上没有」的悬挂——重启后回放会找不到东西，
   * 而调用方以为它在。
   */
  const recordTerminal = async (runId: string, events: readonly ModelEvent[]): Promise<void> => {
    terminal.set(runId, events);
    if (seed.ephemeral) {
      // 临时 Session 不落盘，**也不承诺跨进程**。
      order.push(runId);
      return;
    }
    await deps.store.commit({
      kind: RUN_KIND,
      id: runRecordId(seed.id, runId),
      expectedVersion: 0,
      metadata: { sessionId: seed.id, runId },
      // 事件里有模型说的话。**进加密体**，不明文躺在盘上。
      secureBody: new TextEncoder().encode(serializeEvents(events)),
    });
    order.push(runId);
    await persist(state);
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
        usage: deps.usage,
        onTerminal: (runId, events) => {
          // 落盘是异步的，而事件是同步发出来的。失败要看得见——
          // 悄悄吞掉就等于「回放不了但没人知道」。
          void recordTerminal(runId, events).catch((error: unknown) => {
            deps.onLedgerFailure?.(mintRef("run", runId), error);
          });
        },
        ...(drive === undefined ? {} : { drive }),
      });
      deps.track(run);
      return run;
    },

    async terminalRuns(): Promise<readonly ExactRef<"run">[]> {
      assertActive();
      return order.map((runId) => mintRef("run", runId));
    },

    async fork(input: ForkInput): Promise<{ readonly session: Session; readonly receipt: ForkReceipt }> {
      assertActive();
      const committed = order.map((runId) => mintRef("run", runId));
      const inherited = selectInheritedRuns({ committed, fork: input });
      const summary = input.summary === undefined ? undefined : assertSummaryIsBounded(input.summary);

      const child = await createSession(deps, { ephemeral: seed.ephemeral });
      // **只搬已提交的事件账。** 打开中的批准、密钥、授权根能力和正在跑的
      // 回合根本不在候选里——候选只有已终态的 Run。
      for (const runRef of inherited) {
        const events = await this.replay(runRef);
        await child.adoptRun(runRef, events);
      }
      return {
        session: child,
        receipt: {
          session: child.ref,
          parent: ref,
          inheritance: input.inheritance,
          inherited,
          summary,
        },
      };
    },

    /** 把一本已终态事件账接过来。**只在分叉和导入时用。** */
    async adoptRun(runRef: ExactRef<"run">, events: readonly ModelEvent[]): Promise<void> {
      await recordTerminal(runRef.id, events);
    },

    async exportPackage(): Promise<SessionExport> {
      assertActive();
      const runs: { runId: string; events: readonly ModelEvent[] }[] = [];
      for (const runId of order) {
        runs.push({ runId, events: await this.replay(mintRef("run", runId)) });
      }
      return buildExport({ sessionId: seed.id, runs });
    },

    async replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]> {
      assertActive();
      const cached = terminal.get(runRef.id);
      if (cached !== undefined) {
        return cached;
      }
      // 进程内没有就去盘上找。**这才是重启之后还回放得出来的原因。**
      const held = await readLedger(deps, seed.id, runRef.id, seed.ephemeral);
      if (held !== undefined) {
        terminal.set(runRef.id, held);
        return held;
      }
      {
        // 没到终态、或不是这个 Session 的 Run。不含糊地报不可回放，
        // 也不悄悄再打一次模型。
        throw createPrologueError(
          "RUN_NOT_REPLAYABLE",
          "Only a run that already reached a terminal state can be replayed by reference.",
        );
      }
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
        // **先清事件账再清 Session**。反过来的话，Session 那条没了而
        // 各个 Run 的账还躺在盘上——那里面有模型说过的每一句话，
        // 而且再也没有目录指向它们，谁也不会去清。
        for (const runId of order) {
          const id = runRecordId(seed.id, runId);
          const record = await deps.store.get({ kind: RUN_KIND, id });
          if (record === undefined) {
            continue;
          }
          if (!record.tombstoned) {
            await deps.store.remove({ kind: RUN_KIND, id, expectedVersion: record.version });
          }
          await deps.store.purge({ kind: RUN_KIND, id });
        }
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
      order.length = 0;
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
    return makeSession(deps, { id, state: "active", version: 0, ephemeral: true, runs: [] });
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
  return makeSession(deps, { id, state: "active", version: record.version, ephemeral: false, runs: [] });
}

/**
 * 按精确引用把落盘的 Session 打开。
 *
 * 异应用拿不到——`store` 已经按应用身份隔离，越权看到的是「没有」。
 * 已清除的也是「没有」：报「不许」会泄漏邻域里到底有没有这条。
 */
/**
 * 从一个包新建 Session。
 *
 * **校验后成为新 Session，不直写事件账本**——包坏了、版本认不出来都在
 * 这一步失败，不半懂不懂地导进去让人以为拿回了完整会话。
 * **不迁移密钥和授权根。**
 */
export async function importSession(deps: SessionDeps, value: unknown): Promise<Session> {
  const held = readExport(value);
  const session = await createSession(deps);
  for (const run of held.runs) {
    await session.adoptRun(mintRef("run", run.runId), run.events);
  }
  return session;
}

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
    // 重开时把已终态 Run 的目录带回来。没有它，回放就只剩「这个进程里跑过的」。
    runs: Array.isArray(persisted.runs) ? [...persisted.runs] : [],
  });
}
