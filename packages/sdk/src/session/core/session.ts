import { injectionConsumption, consumeEphemeralInjections } from "./session-injections.js";
import type { SessionOpeningReader } from "./opening.js";
import type { createSessionLifecycle } from "./lifecycle.js";
import { type EphemeralPurge, assertSessionPresent, heldResourceCount, previewSessionPurge, purgeEphemeralSession, purgeSession, purgeSessionIfEmpty, snapshotPurgePreview } from "./purge.js";
import type { ContextCompactor } from "../../context/core/index.js";
import { readCommittedRecord, assertStorageSegment, decodeMetadata, encodeMetadata, isPlainRecord, type PrologueHost, type StorageCommitInput, type StorageRecord } from "../../host/core/index.js";
import { createPrologueError, isPrologueError, mintRef, validateExactRef, type ExactRef, type PrologueError } from "../../kernel/core/index.js";
import type {
  ModelEvent,
  ModelParamDefaults,
  ModelAnswerReader,
  ModelRetry,
  ResourceBinding,
  SelectAdapter,
  StartRunInput,
  UsageLedger,
} from "../../model/core/index.js";
import { currentEvents, paramsForTarget, withParamDefaults } from "../../model/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import { assertAssembled, type AssembledModules, type ScopedStorage } from "../../runtime/core/index.js";
import { adoptedEntries, metadataFrom, SessionAnnotations } from "./annotations.js";
import {
  readConversation,
  type SessionConversation,
} from "./conversation.js";
import {
  snapshotEntry,
  type EntryLimits,
  type SessionEntry,
  type SessionEntryInput
} from "./entries.js";
import { buildExport, readExport, type SessionExport } from "./export.js";
import { forkSession, inheritedEntries, type SessionContent, type ForkInput, type ForkReceipt } from "./fork.js";
import {
  carriedOpening,
  inputBookCommit,
  settleRunInputs,
  stillQueued,
  takeQueued,
  type InputQueueLimits,
  type SessionInputs,
} from "./input-queue.js";
import type { RewindReceipt } from "./rewind.js";
import { SessionIntent, storedObjectivePatch } from "./intent.js";
import {
  EMPTY_METADATA,
  type SessionMetadata,
  type SessionMetadataPatch
} from "./metadata.js";
import {
  assertObjective,
  snapshotObjective,
  type ObjectiveInput,
  type ObjectiveLimits,
  type SessionObjective
} from "./objective.js";
import { SessionInputQueue } from "./queued-inputs.js";
import {
  isPersisted,
  readLedger,
  readPersisted,
  runRecordId,
  compareSession,
  secureBodyFor,
  SESSION_KIND,
  entriesWrite,
  type Persisted
} from "./records.js";
import { sessionRunJournal } from "./run-journal-callbacks.js";
import {
  abandonRunStart,
  eventResourceIds,
  persistRunStart,
  persistRunTerminal, terminalWrite,
  readRunProgress
} from "./run-journal.js";
import {
  assertRunAcceptance,
  assertRunStartable,
  isTerminalEventType,
  openingEvents,
  startRun,
  type Run,
  eventSnapshot,
  type RunDriver,
  type TerminalRunState,
} from "./run.js";

// 终态那几个值也从这一册转出去：接终态回调的人要拿它做全表。
export type { TerminalRunState };

/** 一次回退发生过的事实。 */
export interface SessionRewind {
  readonly runId: string;
  readonly seq: number;
  readonly atMs: number;
  readonly restored: readonly string[];
}

/**
 * - `active`：能开 Run。
 * - `archived`：墓碑。**可以再恢复成活跃**——归档不是删除。
 * - `purged`：按密钥作废，正文再也读不出来。
 */
export type SessionState = "active" | "archived" | "purged";

/** 清除前的预览。**过期预览不能拿来真删**，所以它带着当时的版本。 */
export interface PurgePreview {
  /** Only when purging a handoff. All members and the exclusive, settled boards shown here share one decision. */
  readonly handoffChain?: readonly {
    readonly sessionRef: ExactRef<"session">; readonly atVersion: number; readonly inputsVersion: number; readonly entriesVersion: number;
    readonly runs: number; readonly resources: number;
  }[];
  readonly relatedBoards?: readonly { readonly ref: ExactRef<"task-board">; readonly version: number }[];
  readonly sessionRef: ExactRef<"session">;
  /** 会一起作废的已终态 Run 数。 */
  readonly runs: number;
  /**
   * 会跟着一起作废的资源份数。
   *
   * **人要决定的是「这一下会毁掉多少东西」**，而 Run 数说不全这件事：
   * 一次 Run 可能挂着几十份资源正文。
   */
  readonly resources: number;
  /**
   * 这一下要不要毁钥。
   *
   * 落盘的 Session 是**按密钥作废**的——毁了就再也读不出来，和「删了一条
   * 记录」不是一回事。临时 Session 本来就没落盘，所以不毁钥。
   */
  readonly destroysKey: boolean;
  /** 预览时这条记录的版本。真删时版本变了就作废。 */
  readonly atVersion: number;
}

/** 一条已被接受、尚未被 Run 消费的注入。 */
export interface Injection {
  readonly envelope: ExactRef<"envelope">;
  readonly from: ExactRef<"session">;
  readonly text: string;
}

export interface InjectionReceipt {
  readonly envelope: ExactRef<"envelope">;
  /** 它会进哪一轮之前——也就是这条 Session 接下来的第几次 Run。 */
  readonly beforeRun: number;
}

/** 目录里的一条。**只给事实，不给正文**。 */
export interface SessionSummary {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  /** 这条上已终态的 Run 数。 */
  readonly runs: number;
  /**
   * App 自己写下的那几样标记。**不含对话正文。**
   *
   * 隐私开关不在这里：它是这条会话怎么发事件的事，不是目录里的一栏。
   */
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly title: string | undefined;
}

export interface SessionPage {
  readonly sessions: readonly SessionSummary[];
  /** 还有下一页时给游标；没有就是没有。 */
  readonly cursor: string | undefined;
}

export interface Session extends SessionInputs {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  /** 临时 Session 不落盘，**不承诺跨进程**。 */
  readonly ephemeral: boolean;
  /** Single model call. Agent control and journal writes are owned by the SDK. */
  startRun(input: StartRunInput): Promise<Run>;
  /**
   * 已终态的 Run 按精确引用回放。**Provider 调用次数为零**——
   * 回放读的是事件账，不是再打一次模型。
   *
   * 事件账落盘，所以**重启之后仍然回放得出来**。
   */
  replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]>;
  /** Read a persisted unfinished prefix; no terminal claim, model request or control resurrection. */
  readRunProgress(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]>;
  /** 这条 Session 上已终态的 Run。分叉选锚点、导出都要它。 */
  terminalRuns(): Promise<readonly ExactRef<"run">[]>;
  /**
   * 已提交 Run 事件账上的双方文本投影。**不另建一本聊天账。**
   *
   * 终态通知和落盘有时序差：这里等待本 Session **已经开始**的提交。
   * 提交失败、目录里有账却读不出来，都明确失败，不返回假的空历史。
   */
  conversation(options?: { readonly readOpening?: SessionOpeningReader }): Promise<SessionConversation>;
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
  /**
   * 给人用的元数据：标签、收藏、标题、隐私开关。**跨重启还在。**
   *
   * 只给事实，**界面怎么画归 App**。
   */
  /**
   * 这条会话被回退过几次，按发生顺序。**空就是没回退过。**
   *
   * 回退删的是视野不是历史，所以 `replay` 仍然给整本账；这几条是
   * 「视野为什么比账短」的答案。
   */
  rewinds(): Promise<readonly SessionRewind[]>;
  /**
   * 这条会话上登记的目标。**没有就是没有**——没登记时循环照常收工。
   */
  objective(): Promise<SessionObjective | undefined>;
  /**
   * 登记一个「干到做成为止」的目标。**人登记**。
   *
   * 目标还活着的时候，循环不许自然收工——模型说「我做完了」不算数，
   * 得按证据关掉。
   */
  setObjective(input: ObjectiveInput): Promise<SessionObjective>;
  /**
   * 人把目标关掉。**模型关不了**——它可以提议，但自己关等于让它给
   * 自己判及格。
   */
  closeObjective(): Promise<void>;
  /**
   * App 自己的条目：随会话落盘、分叉、导出；**模型永远看不见**。
   *
   * 指向某一次 Run 的话，那次 Run 必须是这条会话的。只增不改；要撤销
   * 就再记一条。上限由装配根按 `config.session` 发下来。
   */
  appendEntry(input: SessionEntryInput): Promise<SessionEntry>;
  /** 按键或按 Run 筛。**空就是空。** */
  entries(query?: {
    readonly key?: string;
    readonly run?: ExactRef<"run">;
  }): Promise<readonly SessionEntry[]>;
  metadata(): Promise<SessionMetadata>;
  /**
   * 改元数据。没给的那几样保持原样，不是清空。
   *
   * **App 写，模型写不了**——让模型给自己打标签或收藏，等于让它影响
   * 人下次检索时看到什么。
   */
  updateMetadata(patch: SessionMetadataPatch): Promise<SessionMetadata>;
  previewPurge(): Promise<PurgePreview>;
  /** Direct purge includes the entire handoff chain. A supplied preview must still match. */
  purge(...args: [] | [preview: PurgePreview]): Promise<void>;
  /**
   * 一条还什么都没有的会话一步清掉，免预览：没有任何 Run（含没跑完的）、待收的注入、App 条目和输入记录。
   * 有任何一样、或其间被写过，什么都不动，回 `false`。已经清掉的回 `true`（可重复调）。标签、标题不算内容。
   */
  deleteIfEmpty(): Promise<boolean>;
}

export function snapshotRunRequest(start: StartRunInput): StartRunInput {
  try { return structuredClone(start); }
  catch { throw createPrologueError("MODEL_REQUEST_INVALID", "Submit model request data without live callbacks."); }
}

/** Child continuation only. A durable registration joins this Run's opening and input consumption. */
export interface ChildRegistration {
  prepare(run: ExactRef<"run">): Promise<StorageCommitInput | undefined>;
  assertCurrent(): void;
  accepted(): void;
}

export interface SessionCommands {
  fork(input: ForkInput, packId?: string): ReturnType<Session["fork"]>;
  /**
   * 开一跑。`options.carry` 是装配根用的：把会话排队里的这几条带进这一跑——在写链里只带走此刻**还排着**的那几条，
   * 开始记录与「已带走」同一笔提交；已经撤回或被别的一跑带走的那几条不带、也不让这一次起不来。真正带走了哪几条，
   * 在 Run 起来之前经 `options.onCarried` 交回（驱动器开跑前就知道），调用方照它定这一跑发给模型的内容。
   * `options.injections` 是这一跑收下的信，按开场里的先后；`unread` 的那几封没放进开场，排在最后，账上写明没读到。
   */
  startRun(input: StartRunInput, drive?: RunDriver, options?: { readonly registration?: ChildRegistration; readonly carry?: readonly string[]; readonly onCarried?: (taken: readonly string[]) => void; readonly injections?: readonly { readonly id: string; readonly unread?: true }[]; readonly allowQueuedOpening?: true; readonly requiredInput?: string; readonly assertBeforeAccept?: () => void }): Promise<Run>;
  /** 接一本已终态事件账。分叉和导入用；**不是给业务代码伪造历史的口子**。 */
  adoptRun(runRef: ExactRef<"run">, events: readonly ModelEvent[]): Promise<void>;
  /**
   * 收下一封已被接受的注入信，进当前 Run 下个模型边界，或后续显式启动的 Run 的上下文；不自动起跑。
   *
   * 三条：
   *   · 走 Session **唯一的写入口**——不直写事件账，也不另开一本。
   *   · 进去的是**数据**，来源是 `cross-session`。从别的会话来的字不该
   *     以指令身份进模型（见 `context/untrusted`）。
   *   · **要被接受才算进去。** 光发一封信不算——那封信在投递箱里，
   *     收件 Session 的下一轮里还没有它。
   *
   * 返回一个回执：这一条什么时候进的、进的是哪一轮之前。
   */
  acceptInjected(input: {
    readonly envelope: ExactRef<"envelope">;
    readonly from: ExactRef<"session">;
    readonly text: string;
  }, assertCurrent?: () => void): Promise<InjectionReceipt>;
  /** 尚未被 Run 消费的注入条目。**空就是空。** */
  pendingInjections(): Promise<readonly Injection[]>;
  /**
   * 记一笔「回退发生过」。**装配根用的**——它手上同时有会话和工作区，
   * 而 Session 不认识工作区。不是给业务代码伪造历史的口子。
   */
  rewind(atMs: number, apply: () => Promise<RewindReceipt>): Promise<RewindReceipt>;
  /**
   * 把别处已经记下的条目照原样接过来——**分叉与导入用**，和 `adoptRun`
   * 同类。序号按这条会话重新编，时刻保留。
   */
  adoptEntries(entries: readonly SessionEntry[]): Promise<void>;
}
const commands = new WeakMap<Session, { readonly lifecycle: SessionDeps["lifecycle"]; readonly port: SessionCommands }>();

/** Resolve only an issued handle. Its public id is not proof of Runtime ownership. */
export function sessionCommands(session: Session, lifecycle?: SessionDeps["lifecycle"]): SessionCommands {
  const owner = commands.get(session);
  if (!owner || (lifecycle && owner.lifecycle !== lifecycle)) {
    throw createPrologueError("SESSION_NOT_ACTIVE", "Use a Session created or reopened on this Runtime.");
  }
  return owner.port;
}

export interface SessionDeps {
  readonly beforeSingleDispatch?: () => Promise<void | (() => void)>;
  readonly summary?: {
    readonly host: Parameters<typeof startRun>[0]["host"];
    readonly wire: NonNullable<Parameters<typeof startRun>[0]["summary"]>;
  };
  readonly lifecycle: ReturnType<typeof createSessionLifecycle>;
  readonly handoffPurge?: {
    boards(sessions: ReadonlySet<string>): NonNullable<PurgePreview["relatedBoards"]>;
    assertIdle(id: string): void;
    remove(sessions: ReadonlySet<string>, boards: NonNullable<PurgePreview["relatedBoards"]>): Promise<void>;
  };
  readonly purgeOrchestrationRecords?: (ref: ExactRef<"session">, current: () => void) => Promise<void>; readonly onPurge?: (sessionId: string) => void;
  /**
   * 这条会话名下的审阅资源：效果链上 `origin.session` 是它、或 `origin.run` 是给出的某一跑的提案的 `reviewRef`，带上
   * `origin.run`。装配根接到效果链，只读手里的记录。不给就是没有审阅可数、可撤。
   */
  readonly reviewResourcesOf?: (input: { readonly session: string; readonly runs: ReadonlySet<string> }) => readonly { readonly id: string; readonly run?: string }[];
  /**
   * 清会话时撤掉它握着的资源（内存的、盘上的一起）。装配根接到资源仓的撤销；已经不在的编号什么都不做。
   * 不给就是这台 Runtime 没有资源可撤。
   */
  readonly purgeResources?: (ids: readonly string[], current: () => void) => Promise<void>;
  /** Runtime lifecycle fence for caller-initiated mutations. Settlement has its own drain. */
  readonly assertMutable?: () => void;
  readonly isStopping?: () => boolean;
  /** Runtime excludes recovery while the initial record is being committed. */
  readonly canCarryInjection?: (session: string, envelope: string) => boolean;
  readonly acquireRunStart?: (sessionId: string) => () => void;
  readonly host: PrologueHost;
  readonly assembled: AssembledModules;
  readonly store: ScopedStorage;
  readonly track: (
    run: Run,
    origin: { readonly session: string; readonly startedAtMs: number; readonly singleDispatched?: () => boolean; readonly canAct: () => boolean },
  ) => void;
  /**
   * 这条会话有一跑停放在没回答的题上就拒绝开新的一跑（`SESSION_RUN_PARKED`）。没有停放的跑时同步回 `undefined`，不多一次等待。
   */
  readonly parkedCheck?: (sessionId: string) => Promise<void> | undefined;
  /** 每一跑的封口交给装配根：正常关机停放这一跑时用（见 `startRun` 的 `onSealable`）。 */
  readonly sealable?: (runId: string, seal: () => Promise<void>) => void;
  /** App 自有条目的上限。装配根按 `config.session` 发下来。 */
  readonly entryLimits: EntryLimits;
  /** 会话排队的上限。装配根按 `config.session` 发下来；不给用模块默认。 */
  readonly inputLimits?: InputQueueLimits;
  /** 目标描述与条件的上限。装配根按 `config.session` 发下来；不给用模块默认。 */
  readonly objectiveLimits?: ObjectiveLimits;
  /**
   * 这条会话的模型参数默认档（例如 `config.model.reasoningEffort`）。
   *
   * 由装配根按「App 显式 › 场景包 › 模块默认」解析后发下来；Session 不长
   * 自己的默认，只把它和这一次显式给的合起来再走同一条预检——所以配了
   * 一档而 adapter 不支持，失败和调用方自己写错一样，发出前、零出网。
   */
  readonly modelRetry?: (hasFallback: boolean) => ModelRetry | undefined;
  readonly modelAnswers?: ModelAnswerReader | undefined;
  readonly modelParamDefaults?: (sessionId: string, protocol?: StartRunInput["protocol"]) => ModelParamDefaults;
  /** 这条会话的模型超时默认档（`config.model.timeoutMs`）。按次给的 `timeoutMs` 盖它。 */
  readonly modelTimeoutMs?: (sessionId: string) => number | undefined;
  /**
   * 生成分支摘要的那个人。**由装配给**（和压缩共用一个槽）——
   * 写摘要要么调模型、要么按规则截，两样都是产品判断。
   *
   * 不给就是不生成：分叉照常进行，回执里标明没有摘要。
   */
  readonly branchCompaction: (sessionId: string) => {
    readonly branchSummaryChars: number;
    readonly maxSummaryBytes?: number;
    readonly maxOriginChars?: number;
  };
  readonly summariseBranch?: ContextCompactor;
  /** Whether one of these named sources is gone, by the time it is now. */
  readonly takenBack?: () => Promise<(sources: readonly string[]) => boolean>;
  readonly newId: () => string;
  /**
   * 事件账落盘失败时叫一声。
   *
   * 落盘是异步的、事件是同步发的，所以这一条只能事后报。**不能悄悄吞掉**
   * ——那等于「回放不了但没人知道」。
   */
  readonly onLedgerFailure?: (runRef: ExactRef<"run">, error: unknown) => void;
  /**
   * 一次 Run 走到终态了。
   *
   * **每次终态恰好一遍**：取消那条路不经过循环的正常出口，所以这一
   * 处（而不是循环里）才是唯一走得全的地方。完成通知接在它上面。
   *
   * 不给就是没人听——Session 不替 App 决定要不要通知。
   */
  /** A live transition of an active Session. Reopening or replaying one is not a transition. */
  readonly onSessionTransition?: (id: string, event: "session-start" | "session-end") => Promise<void>;
  readonly onRunSettled?: (input: {
    readonly sessionRef: ExactRef<"session">;
    readonly runRef: ExactRef<"run">;
    /** 停在哪一种终态。**Run 的状态机说的**，不是从事件里猜的。 */
    readonly state: TerminalRunState;
    readonly events: readonly ModelEvent[];
  }) => void | Promise<void>;
  /** 装配好的协议名单。Session 不认识具体协议，只负责把它传下去。 */
  readonly selectAdapter: SelectAdapter;
  /** 资源绑定的解析器（含血缘核对）。Session 同样只是传下去。 */
  readonly bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) => BoundAttachments;
  readonly assertBindable: (binding: ResourceBinding) => void;
  /** 跨次预算。整个 Runtime 一本账——每条 Session 一本就没有「跨次」了。 */
  readonly usage: UsageLedger;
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
    readonly meta: SessionMetadata;
  },
): Session {
  const ref = Object.freeze(mintRef("session", seed.id));
  // 进程内的一份快取。**真值在盘上**——这里只是省一次读；持久会话按 LRU 有界淘汰。
  const MAX_TERMINAL_CACHE_RUNS = 32;
  const MAX_RETAINED_FAILED_COMMITS = 64;
  const terminal = new Map<string, readonly ModelEvent[]>();
  const cacheTerminal = (runId: string, events: readonly ModelEvent[]): void => {
    terminal.delete(runId);
    terminal.set(runId, Object.freeze(events));
    if (!seed.ephemeral) {
      while (terminal.size > MAX_TERMINAL_CACHE_RUNS) {
        const oldest = terminal.keys().next().value;
        if (oldest === undefined) break;
        terminal.delete(oldest);
      }
    }
  };
  let runCount = seed.runs.length;
  // 已终态 Run 的落盘顺序。分叉锚点和导出都按它走。
  const order: string[] = [...seed.runs];
  /** 这条 Session 开过的 Run，含还没到终态的。清除要扫到它们。 */
  const startedRunIds = new Set<string>(seed.runs);
  let state = seed.state;
  const ephemeralLease = seed.ephemeral ? deps.lifecycle.bindEphemeral(seed.id, () => state, () => terminal.keys(), () => session) : undefined; // 句柄的闭包握着它：句柄没了，生命周期表跟着放。
  const objectives = deps.lifecycle.objectivePresence(seed.id);
  let version = seed.version;
  /** 清除已经开始、还没把 `state` 改成 purged。迟到的开始提交要看见它。 */
  let purging = false;
  /**
   * 已经开始、还没结束的事件账提交与已失败提交分表维护。
   *
   * 终态先落盘再发布。读历史只等在途提交（`inFlightCommits` 永不淘汰，
   * 结算即删）；失败的提交移入有界 LRU `failedCommits` 保留——提交失败不是空历史。
   */
  const inFlightCommits = new Map<string, Promise<void>>();
  const failedCommits = new Map<string, Promise<void>>();
  const trackPendingCommit = (runId: string, commit: Promise<void>): void => {
    failedCommits.delete(runId);
    inFlightCommits.set(runId, commit);
    void commit.then(
      () => {
        if (inFlightCommits.get(runId) === commit) {
          inFlightCommits.delete(runId);
        }
      },
      () => {
        if (inFlightCommits.get(runId) !== commit) {
          return;
        }
        inFlightCommits.delete(runId);
        failedCommits.delete(runId);
        failedCommits.set(runId, commit);
        while (failedCommits.size > MAX_RETAINED_FAILED_COMMITS) {
          const oldest = failedCommits.keys().next().value;
          if (oldest === undefined) break;
          failedCommits.delete(oldest);
        }
      },
    );
  };
  const progressCommits = new Set<Promise<void>>();

  /**
   * 临时 Session 的注入队列。
   *
   * 它本来就不落盘，所以只能放在进程内——和它「不承诺跨进程」那条一致。
   */
  const ephemeralInjected: { envelope: string; from: string; text: string }[] = [];
  const ephemeralInjectionReceipts = new Map<string, number>();

  /** 读这条 Session 现在挂着的注入。落盘的那种从盘上读，**不吃闭包里的旧值**。 */
  const canCarry = (id: string) => deps.canCarryInjection?.(seed.id, id) !== false;
  const readInjected = async (): Promise<
    readonly { envelope: string; from: string; text: string }[]
  > => {
    if (seed.ephemeral) {
      return ephemeralInjected.filter(one => canCarry(one.envelope));
    }
    const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    const held = readPersisted(record);
    return (held?.injected ?? []).filter(one => canCarry(one.envelope));
  };

  /**
   * **落盘只有这一条路。**
   *
   * 这条记录上挂着状态、Run 目录、注入队列和元数据四样，而每一次写
   * 只改其中一样。以前三个写入点各自把整份重建一遍，于是每加一个
   * 字段就要记得在三处都带上它——漏一处的后果是「改了状态，标签
   * 没了」，而那种丢失事后根本看不出是谁弄的。
   *
   * 这里先读回当前那份，只覆盖 `patch` 点到的字段，剩下的原样带走。
   *
   * 同 Runtime、同 Session 的所有句柄共用这一条写链；每笔进入时读取持久状态。
   * App 仍负责独占自己的 Runtime 存储，跨 Runtime 不承诺并发写入。
   */
  const refresh = async (): Promise<StorageRecord | undefined> => {
    const current = seed.ephemeral ? undefined : await assertSessionPresent(deps.store, seed.id);
    if (current) {
      const held = readPersisted(current)!;
      objectives.note(held.objective?.state === "open", current.version, held.objective?.changedAt ?? 0);
      if (held.sessionSuccessor) deps.lifecycle.markHandoff(seed.id);
      state = held.state;
      version = current.version;
      const persistedRuns = held.runs ?? [];
      order.length = 0;
      for (const runId of persistedRuns) order.push(runId);
      for (const runId of persistedRuns) startedRunIds.add(runId);
      runCount = Math.max(runCount, persistedRuns.length);
      annotations.syncMeta(metadataFrom(held.meta));
    }
    assertNotPurged("read");
    return current;
  };
  const serialize = <T>(work: (owner: StorageRecord | undefined) => Promise<T>): Promise<T> =>
    deps.lifecycle.serialize(seed.id, async () => work(await refresh()));
  /** Recheck after I/O too: a cached body cannot escape after permanent termination. */
  const annotate = <T>(work: () => Promise<T>): Promise<T> => serialize(async () => {
    if (deps.lifecycle.handedOff(seed.id)) throw createPrologueError("SESSION_NOT_ACTIVE", "Open the successor to add entries.");
    return work();
  });
  const read = async <T>(work: (check: () => void) => Promise<T>): Promise<T> => {
    assertNotPurged("read");
    const current = deps.lifecycle.capture(ref);
    const check = () => {
      if (!current()) throw createPrologueError("SESSION_NOT_ACTIVE", "The Session changed while its content was being read.");
    };
    await refresh();
    check();
    const result = await work(check);
    await refresh();
    check();
    return result;
  };
  const commitPersistedNow = async (change: Partial<Persisted> | ((current: Persisted | undefined) => Partial<Persisted> | undefined), settling = false, beforeDispatch?: () => void): Promise<void> => {
    const current = await assertSessionPresent(deps.store, seed.id);
    const held = readPersisted(current);
    if (held?.sessionSuccessor) {
      throw createPrologueError("SESSION_NOT_ACTIVE", "This Session was handed off. Open the successor to continue.");
    }
    const patch = typeof change === "function" ? change(held) : change;
    if (patch === undefined) return;
    if (!settling) deps.assertMutable?.();
    const record = await deps.store.commit({
      kind: SESSION_KIND,
      id: seed.id,
      expectedVersion: current?.version ?? version,
      metadata: encodeMetadata({
        /*
         * **整份原样带走，再盖上要改的那几个。**
         *
         * 不逐个字段列：列过一次就漏过一次——`objective` 就是这么丢的，
         * 一次 Run 走到终态会写一下状态，而那一下把目标抹了。字段还会
         * 再加，而每加一个都记得回来补一行这件事是靠不住的。
         */
        ...held,
        state: held?.state ?? state,
        runs: held?.runs ?? [...order],
        injected: held?.injected ?? [],
        ...patch,
        ...(patch.state === "archived" && held?.state !== "archived" && { lastArchive: current.version + 1 }),
        ...(patch.objective && { objective: { ...patch.objective, changedAt: current.version + 1 } }),
      } satisfies Persisted),
      // 状态变更保留加密体；只有清除才作废它。
      secureBody: secureBodyFor(seed.id),
    }, beforeDispatch && { beforeDispatch });
    version = record.version;
    if (patch.objective) objectives.note(patch.objective.state === "open", version, version);
  };

  /** 更新会话状态；持久实例经唯一写链提交。 */
  const persist = async (next: "active" | "archived"): Promise<void> => {
    const finish = deps.lifecycle.begin(seed.id);
    let changed = false;
    try {
      assertNotPurged(next === "active" ? "restored" : "archived");
      await serialize(async () => {
        deps.assertMutable?.();
        const previous = state;
        const previousVersion = version;
        if (!seed.ephemeral) {
          try {
            await commitPersistedNow({ state: next });
          } catch (error) {
            // Observe a confirmed transition even if the Host lost its reply. Never replay a write.
            if (previous !== next && !(isPrologueError(error) && error.code === "STORAGE_CONFLICT")) {
              const saved = await deps.store.get({ kind: SESSION_KIND, id: seed.id }).then(row => {
                if (!row || row.tombstoned || row.version !== previousVersion + 1) return false;
                const actual = readPersisted(row);
                return actual?.state === next && !actual.sessionSuccessor;
              }).catch(() => false);
              if (saved) { version = previousVersion + 1; state = next; changed = true; }
            }
            throw error;
          }
        }
        changed = previous !== next;
        state = next;
      });
    } finally {
      finish();
      if (changed) await deps.onSessionTransition?.(seed.id, next === "active" ? "session-start" : "session-end");
    }
  };
  const endEphemeral = (): boolean => {
    const wasActive = state === "active";
    state = "purged";
    return wasActive;
  };

  const knowsRun = (runId: string): boolean => order.includes(runId) || startedRunIds.has(runId);
  /** The terminal, its directory entry and any unread return share one transaction. */
  const recordTerminal = async (
    runId: string,
    events: readonly ModelEvent[],
    runState: TerminalRunState,
    mode: "update" | "adopt",
  ): Promise<void> => deps.lifecycle.serialize(seed.id, async () => {
    if (state === "purged") {
      throw createPrologueError("SESSION_NOT_ACTIVE", "A purged Session cannot publish more history.");
    }
    if (seed.ephemeral) {
      // 临时 Session 不落盘，**也不承诺跨进程**。
      terminal.set(runId, Object.freeze(events));
      if (!order.includes(runId)) {
        order.push(runId);
      }
      if (mode === "update") {
        const settled = settleRunInputs(queued.ephemeral.records, runId, events, queued.inputLimits);
        if (settled !== undefined) queued.replaceEphemeral(settled);
      }
      return;
    }
    const sessionHeld = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    const owner = readPersisted(sessionHeld);
    if (owner?.sessionSuccessor) throw createPrologueError("SESSION_NOT_ACTIVE", "History of a handed-off Session is sealed.");
    if (sessionHeld === undefined || sessionHeld.tombstoned || owner?.state === "purged") {
      state = "purged";
      throw createPrologueError("SESSION_NOT_ACTIVE", "A permanently ended Session cannot publish more history.");
    }
    // Never expose an unread input for withdrawal while recovery can still return it.
    let returned: StorageCommitInput[] | undefined;
    if (mode === "update") {
      const book = await queued.readInputs();
      const settled = settleRunInputs(book.records, runId, events, queued.inputLimits);
      if (settled !== undefined) {
        returned = inputBookCommit(seed.id, book, { carry: book.carry, records: settled }).writes;
      }
    }
    if (mode === "adopt") deps.assertMutable?.();
    const recorded = await persistRunTerminal({
      directory: {
        kind: SESSION_KIND, id: seed.id, expectedVersion: sessionHeld.version,
        metadata: { ...sessionHeld.metadata, runs: [...new Set([...(owner?.runs ?? []), runId])] },
        secureBody: secureBodyFor(seed.id),
      },
      store: deps.store,
      sessionId: seed.id,
      runId,
      events,
      state: runState,
      mode,
      ...(returned && { returned }),
    });
    if (!recorded) return;
    cacheTerminal(runId, events);
    if (!order.includes(runId)) {
      order.push(runId);
    }
  });

  /**
   * 开跑带走已接受的注入：会话记录那一笔。读到的时候就核一遍它们都还在——另一跑先带走了，
   * 就是 `STORAGE_CONFLICT`，这一跑什么都没派出去。
   */

  const assertActive = (): void => {
    deps.assertMutable?.();
    if (state !== "active") {
      throw createPrologueError(
        "SESSION_NOT_ACTIVE",
        `This session is ${state}; only an active session can start or replay work.`,
      );
    }
  };

  const assertNotPurged = (what: string): void => {
    if (what !== "read" && what !== "previewed") deps.assertMutable?.();
    if (state === "purged") {
      // 清除是按密钥作废，回不来。不能假装成功。
      throw createPrologueError("SESSION_NOT_ACTIVE", `A purged session cannot be ${what}.`);
    }
  };

  const consumeInjected = async (events: readonly ModelEvent[]): Promise<StorageCommitInput | undefined> => {
    if (seed.ephemeral) { consumeEphemeralInjections(ephemeralInjected, ephemeralInjectionReceipts, events); return undefined; }
    return injectionConsumption({ store: deps.store, session: seed.id, secureBody: secureBodyFor(seed.id), events });
  };
  const queued = new SessionInputQueue(seed, deps, serialize, read, () => Promise.allSettled(inFlightCommits.values()), assertActive, assertNotPurged);
  const intent = new SessionIntent(seed, deps, assertActive, commitPersistedNow);
  const annotations = new SessionAnnotations(seed, deps, assertNotPurged, knowsRun, commitPersistedNow);
  /** 临时会话手里每一跑引用的资源（回执、卸出的工具结果）。 */
  const ephemeralRuns = (): ReadonlyMap<string, readonly string[]> =>
    new Map([...terminal].map(([runId, events]) => [runId, eventResourceIds(events)]));
  /** 清除落定后这个句柄上的一切进程内状态一并作废。 */
  const ephemeralPurge: EphemeralPurge = { runs: ephemeralRuns, markPurged: endEphemeral };
  const ephemeralPreview = () => snapshotPurgePreview({ sessionRef: ref, runs: terminal.size, resources: heldResourceCount(seed.id, ephemeralRuns(), deps.reviewResourcesOf),
        destroysKey: false, atVersion: version });
  const forgetPurged = (): void => {
    terminal.clear(); order.length = 0; annotations.clear(); queued.clear(); startedRunIds.clear();
    inFlightCommits.clear(); failedCommits.clear();
    ephemeralInjected.length = 0; ephemeralInjectionReceipts.clear();
    state = "purged"; ephemeralLease?.purged();
  };
  async function launch(reserved: boolean, start: StartRunInput, drive?: RunDriver, options?: Parameters<SessionCommands["startRun"]>[2]): Promise<Run> {
    const letters = options?.injections, injectionIds = letters && new Set(letters.map(one => one.id));
    const { assertBeforeAccept, allowQueuedOpening } = options ?? {};
    const stillCurrent = deps.lifecycle.capture(ref);
    const beforeAccept = () => {
      options?.registration?.assertCurrent();
      if (assertBeforeAccept) assertRunAcceptance(assertBeforeAccept);
      deps.assertMutable?.();
      if (purging || !stillCurrent()) throw createPrologueError("SESSION_NOT_ACTIVE", "The Session changed before acceptance.");
      for (const id of injectionIds ?? []) {
        if (!canCarry(id)) throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", "A wait was cancelled or handed over while packing this run.");
      }
    };
    // Only an explicit App fence requires a Host with guarded storage. Internal
    // wait ownership checks also work at dispatch on Hosts without that option.
    const acceptance = assertBeforeAccept ? beforeAccept
      : { beforeDispatch: beforeAccept, ...(!injectionIds?.size && { observeOnly: true as const }) };
    const parked = deps.parkedCheck?.(seed.id);
    if (parked !== undefined) await parked;
    const releaseStart = reserved ? undefined : deps.acquireRunStart?.(seed.id);
    try {
      return await serialize(async owner => {
        assertActive();
        assertAssembled(deps.assembled, "model", "Starting a model run");
        // 带授权根就是 Agent 那条路：要装了 Agent 和工作区才有。
        // 未装配时这里失败，出网和读盘次数都为零。
        if (start.rootRef !== undefined) {
          assertAssembled(deps.assembled, "agent", "Running an Agent over a project");
          assertAssembled(deps.assembled, "workspace", "Reading a project");
        }
        // 只消费装配根已经打包的注入，迟到注入留给模型边界。
        const pendingLetters = await readInjected();
        const carried = letters === undefined ? pendingLetters
          : letters.flatMap(({ id, unread }) => pendingLetters.filter(one => one.envelope === id).map(one => ({ ...one, ...(unread && { unread }) })));
        // 显式盖默认。合出来的那份和调用方直接写全一样，下面走同一条预检。
        const defaults = deps.modelParamDefaults?.(seed.id, start.protocol);
        const timeoutMs = start.timeoutMs ?? deps.modelTimeoutMs?.(seed.id);
        const withDefaults: StartRunInput = {
          ...start,
          ...(defaults === undefined ? {} : { params: withParamDefaults(defaults, start.params) }),
          ...(timeoutMs === undefined ? {} : { timeoutMs }),
        };
        const withInjections: StartRunInput =
          carried.length === 0
            ? withDefaults
            : {
              ...withDefaults,
              messages: [
                ...carried.map((one) => ({
                  role: "user" as const,
                  text: `<injected from="${escapeInjectedAttr(one.from)}">\n${escapeInjectedTag(one.text)}\n</injected>`,
                })),
                ...withDefaults.messages,
              ],
            };
        // 启动及检查点共用 Host 时刻。
        const startedAtMs = (await deps.host.readClock()).wallTimeMs;
        const runRef = Object.freeze(mintRef("run", deps.newId()));
        // 在写链中只取点名里此刻仍排着的那几条（撤回、已被别处带走的不带），实际接受前不消费。
        const named = options?.carry ?? [];
        const inputs = named.length > 0 ? await queued.readInputs() : undefined;
        const carryIds = inputs === undefined ? [] : stillQueued(inputs.records, named);
        if (options?.requiredInput !== undefined && !carryIds.includes(options.requiredInput)) {
          throw createPrologueError("SESSION_INPUT_NOT_QUEUED", "The required answer is no longer queued.");
        }
        const took = inputs === undefined ? undefined : takeQueued(inputs.records, carryIds, runRef.id, startedAtMs, queued.inputLimits);
        const opening = [
          ...openingEvents(withInjections.messages, startedAtMs, carried),
          ...carriedOpening(took?.taken ?? [], startedAtMs),
        ];
        const queuedOpening = allowQueuedOpening === true && (took?.taken.length ?? 0) > 0;
        assertRunStartable({ start: withInjections, queuedOpening, ...(drive === undefined ? {} : { drive }), selectAdapter: deps.selectAdapter, assertBindable: deps.assertBindable });
        // 读钟与读排队输入均为异步，落盘或改内存状态前复核运行期仍可变。
        deps.assertMutable?.();
        if (purging || !stillCurrent()) {
          throw createPrologueError("SESSION_NOT_ACTIVE", "The Session changed before this Run could start.");
        }
        const registration = options?.registration ? await options.registration.prepare(runRef) : undefined;
        if (seed.ephemeral) {
          beforeAccept();
          const consumed = new Set(carried.map(one => one.envelope));
          const remaining = ephemeralInjected.filter(one => !consumed.has(one.envelope));
          ephemeralInjected.splice(0, ephemeralInjected.length, ...remaining);
          if (took !== undefined) queued.replaceEphemeral(took.next);
          options?.registration?.accepted();
        } else {
          const consume: StorageCommitInput[] = registration ? [registration] : [];
          if (carried.length) {
            const pending = await injectionConsumption({ store: deps.store, session: seed.id, secureBody: secureBodyFor(seed.id), carried });
            if (pending) consume.push(pending);
          }
          if (inputs && took?.taken.length) {
            if (owner && !carried.length) consume.push(compareSession(owner));
            consume.push(...inputBookCommit(seed.id, inputs, { carry: inputs.carry, records: took.next }).writes);
          }
          if (!stillCurrent()) throw createPrologueError("SESSION_NOT_ACTIVE", "The Session changed before acceptance.");
          await persistRunStart({ store: deps.store, sessionId: seed.id, runId: runRef.id, startedAtMs, events: opening,
            consume, assertBeforeAccept: acceptance, assertMutable: deps.assertMutable });
          options?.registration?.accepted();
          if (purging || !stillCurrent()) {
            // Only a Run with no consumed inputs can be removed. Otherwise recovery owns the accepted inputs.
            if (!consume.length) await abandonRunStart(deps.store, seed.id, runRef.id);
            throw createPrologueError("SESSION_NOT_ACTIVE", "The Session changed before dispatch.");
          }
        }
        // 所有异步等待（persistRunStart / commitBatch / readClock / readInputs）完成后最后再核一次可变性，避免在关机中途派出 Run。
        deps.assertMutable?.();
        runCount += 1;
        startedRunIds.add(runRef.id);
        if (inputs !== undefined) options?.onCarried?.(carryIds);
        let dispatched = false;
        let canAct = () => false;
        const run = startRun({
          onActivity: check => { canAct = check; },
          ...(deps.isStopping && { isStopping: deps.isStopping }),
          ...(drive === undefined && {
            onSingleDispatch: () => { dispatched = true; },
            modelRetry: deps.modelRetry?.(!!start.fallback?.length), modelAnswers: deps.modelAnswers,
            fallbackParams: target => withParamDefaults(deps.modelParamDefaults?.(seed.id, target.protocol),
              paramsForTarget(start, target)),
          }),
          startedAtMs,
          ...(deps.beforeSingleDispatch && { beforeSingleDispatch: deps.beforeSingleDispatch }),
          host: deps.summary?.host ?? deps.host,
          ...(deps.summary && { summary: deps.summary.wire }),
          start: withInjections,
          opening,
          queuedOpening,
          runRef,
          selectAdapter: deps.selectAdapter,
          bindAttachments: deps.bindAttachments,
          assertBindable: deps.assertBindable,
          usage: deps.usage,
          // 逐条事件现读，所以给的是取值的方法，不是开跑时的那个值。
          privacy: () => annotations.privacy,
          ...sessionRunJournal({ seed, runRef, deps, serialize, trackPendingCommit, progressCommits, recordTerminal,
            committed: () => { inFlightCommits.delete(runRef.id); }, isPurged: () => state === "purged",
            consumeInjected,
          }),
          ...(drive === undefined ? {} : { drive }),
        });
        deps.track(run, { session: seed.id, startedAtMs, canAct: () => !purging && state === "active" && stillCurrent() && canAct(),
          ...(drive === undefined && { singleDispatched: () => dispatched }),
        });
        return run;
      });
    } finally { releaseStart?.(); }
  }

  async function readTerminal(runRef: ExactRef<"run">, check: () => void, promote = true): Promise<readonly ModelEvent[]> {
    check();
    deps.assertMutable?.();
    // 失败由原提交口报告；回放仍只消费已提交事实，保持原公开失败码。
    if (runRef.kind !== "run" || runRef.revision !== 1) {
      throw createPrologueError("RUN_NOT_REPLAYABLE", "Use the exact committed Run reference.");
    }
    await inFlightCommits.get(runRef.id)?.catch(() => undefined);
    check();
    const cached = terminal.get(runRef.id);
    if (cached !== undefined) {
      if (promote && !seed.ephemeral) cacheTerminal(runRef.id, cached);
      return cached;
    }
    // 进程内没有就去盘上找。**这才是重启之后还回放得出来的原因。**
    const held = seed.ephemeral ? undefined : await readLedger(deps.store, seed.id, runRef.id);
    check();
    if (held !== undefined) {
      const snapshot = Object.freeze(held.map(eventSnapshot));
      if (promote) cacheTerminal(runRef.id, snapshot);
      return snapshot;
    }
    {
      // 没到终态、或不是这个 Session 的 Run。不含糊地报不可回放，
      // 也不悄悄再打一次模型。
      throw createPrologueError(
        "RUN_NOT_REPLAYABLE",
        "Only a run that already reached a terminal state can be replayed by reference.",
      );
    }
  }

  // 一次扫描只把末尾的轮次放进缓存，避免长历史开头的冷读挤掉即将重用的最近回执。
  function historyReader(ids: readonly string[], check: () => void) {
    const hot = new Set(ids.slice(-MAX_TERMINAL_CACHE_RUNS));
    return (runRef: ExactRef<"run">) => readTerminal(runRef, check, hot.has(runRef.id));
  }

  /*
   * 分叉要读父亲已提交的账（带历史、带条目）时排父会话的写队：读到的是落定的那一份。一样都不读的
   * （`inheritance: "none"`）不排：它只建一条新会话，用不着等父亲还没落完的过程块。清除照样挡得住：清除
   * 一开始就在会话的生命周期上记一笔（`begin`，不等排到队），建孩子之前的最后一刻还在进行就拒，什么都不建。
   */
  function fork(input: ForkInput, packId?: string): Promise<{ readonly session: Session; readonly receipt: ForkReceipt }> {
    input = { ...input, ...(input.anchor && { anchor: { ...input.anchor } }) };
    const readsParent = input.inheritance !== "none";
    const current = deps.lifecycle.capture(ref);
    const untouched = (): void => {
      if (!current()) {
        throw createPrologueError("SESSION_NOT_ACTIVE", "This session is being purged or replaced; nothing was forked.");
      }
    };
    const work = () => forkSession(
      {
        ref,
        assertActive,
        committedRuns: () => order.map((runId) => mintRef("run", runId)),
        replay: historyReader(order, untouched),
        entries: () => annotations.entries(),
        createChild: async content => {
          untouched();
          return createSessionRecord(deps, { ephemeral: seed.ephemeral, parent: seed.id, ...(packId && { packId }) },
            deps.newId(), content, untouched);
        },
        ...deps.branchCompaction(seed.id),
        summariseBranch: deps.summariseBranch,
        takenBack: deps.takenBack,
      },
      input,
    );
    const created = readsParent ? serialize(work) : (async () => {
      untouched();
      await refresh();
      return work();
    })();
    return created.then(async branch => {
      await deps.onSessionTransition?.(branch.session.ref.id, "session-start");
      return branch;
    });
  }

  const session: Session = {
    ref,
    get state() {
      if (deps.lifecycle.purged(seed.id)) return "purged";
      return state === "active" && deps.lifecycle.handedOff(seed.id) ? "archived" : state;
    },
    ephemeral: seed.ephemeral,

    ...queued.surface,

    async startRun(start, ...extra: unknown[]) {
      if (extra.length) throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A single call takes one request. Use startAgentRun for Agent execution.");
      return launch(false, snapshotRunRequest(start));
    },

    async terminalRuns(): Promise<readonly ExactRef<"run">[]> {
      return read(async () => {
        deps.assertMutable?.();
        return order.map((runId) => mintRef("run", runId));
      });
    },

    async conversation(options?: { readonly readOpening?: SessionOpeningReader }): Promise<SessionConversation> {
      const readOpening = options?.readOpening;
      // Archived history stays readable; `read` still refuses a purged or mid-transition Session.
      return read(async check => {
        deps.assertMutable?.();
        try {
          await Promise.all([...inFlightCommits.values(), ...failedCommits.values()]);
        } catch {
          throw createPrologueError(
            "SESSION_LEDGER_COMMIT_FAILED",
            "A session ledger commit failed; history cannot be read as if it were empty.",
          );
        }
        const ids = [...order];
        return readConversation(ref, ids, historyReader(ids, check), readOpening, check);
      });
    },

    fork: input => fork(input),

    async exportPackage(): Promise<SessionExport> {
      return read(async check => {
        deps.assertMutable?.();
        const runs: { runId: string; events: readonly ModelEvent[] }[] = [];
        const ids = [...order];
        const replay = historyReader(ids, check);
        for (const runId of ids) runs.push({ runId, events: await replay(mintRef("run", runId)) });
        check();
        return buildExport({ sessionId: seed.id, runs, entries: inheritedEntries(await annotations.entries(), new Set(ids)) });
      });
    },

    async replay(inputRef: ExactRef<"run">): Promise<readonly ModelEvent[]> {
      const runRef = { ...inputRef };
      return read(check => readTerminal(runRef, check));
    },

    async readRunProgress(inputRef: ExactRef<"run">): Promise<readonly ModelEvent[]> {
      const runRef = { ...inputRef };
      return read(async () => {
        deps.assertMutable?.();
        if (seed.ephemeral || runRef.kind !== "run" || runRef.revision !== 1) {
          throw createPrologueError("RUN_NOT_REPLAYABLE", "This Run has no persisted progress prefix.");
        }
        // 读到断口照实报一次（只有起止号），不悄悄少字。读的中途会话被清除（记录随之没了），报的是会话不在，不是这一跑不可读。
        const onGap = (error: PrologueError) => deps.onLedgerFailure?.(runRef, error);
        return readRunProgress(deps.store, seed.id, runRef.id, onGap)
          .catch((error: unknown) => {
            // 读得太慢、一直撞上本进程的并块：最后一遍排进会话写链里读，那里不会有并块，必然读稳。
            if (isPrologueError(error) && error.code === "STORAGE_UNAVAILABLE") return serialize(() => readRunProgress(deps.store, seed.id, runRef.id, onGap));
            throw error;
          })
          .catch(async (error: unknown) => { await refresh(); throw error; });
      });
    },

    archive: () => persist("archived"),
    restore: () => persist("active"),

    entries: (query) => {
      const request = query && { ...query, ...(query.run && { run: { ...query.run } }) };
      return read(() => annotations.entries(request));
    },

    appendEntry: async (input) => {
      const entry = snapshotEntry(input, deps.entryLimits);
      return annotate(() => annotations.appendEntry(entry));
    },

    rewinds: () => read(intent.rewinds),

    objective: () => read(intent.objective),

    setObjective: async (input) => {
      const snapshot = assertObjective(input, deps.objectiveLimits);
      return serialize(async () => {
        const stored = await intent.setObjective(snapshot);
        if (seed.ephemeral) objectives.note(true, version);
        return stored;
      });
    },

    closeObjective: () => serialize(async () => {
      await intent.closeObjective();
      if (seed.ephemeral) objectives.note(false, version);
    }),

    metadata: () => read(annotations.metadata),

    updateMetadata: async (patch) => {
      const request = { ...patch, ...(Array.isArray(patch.tags) && { tags: [...patch.tags] }) };
      return serialize(() => annotations.updateMetadata(request));
    },

    async previewPurge(): Promise<PurgePreview> {
      assertNotPurged("previewed");
      if (!seed.ephemeral) return previewSessionPurge(deps.store, seed.id, deps.reviewResourcesOf, deps.handoffPurge);
      return ephemeralPreview();
    },

    async purge(...args: [] | [preview: PurgePreview]): Promise<void> {
      const preview = args.length ? snapshotPurgePreview(args[0]) : undefined;
      deps.assertMutable?.();
      if (preview && preview.sessionRef.id !== seed.id) throw createPrologueError("SESSION_NOT_ACTIVE", "That purge preview is for another session.");
      purging = true;
      try {
        if (seed.ephemeral) {
          const decision = preview ?? ephemeralPurge.decision?.preview ?? ephemeralPreview();
          await purgeEphemeralSession(deps, decision, version, ephemeralPurge);
        } else {
          await purgeSession(deps, preview ?? ref);
        }
        forgetPurged();
      } finally { purging = false; }
    },

    async deleteIfEmpty(): Promise<boolean> {
      if (state === "purged") {
        if (!seed.ephemeral || ephemeralPurge.decision?.phase === "cleaning") await session.purge();
        return true;
      }
      deps.assertMutable?.();
      // No `purging` flag: emptiness is decided inside the Session lane, so a Run started first makes it non-empty.
      let deleted: boolean;
      if (seed.ephemeral) {
        const preview = snapshotPurgePreview({ sessionRef: ref, runs: terminal.size, resources: 0, destroysKey: false, atVersion: version });
        deleted = await purgeEphemeralSession(deps, preview, version, ephemeralPurge,
          () => startedRunIds.size === 0 && ephemeralInjected.length === 0 && annotations.isEmpty && queued.ephemeral.records.length === 0);
      } else {
        let preview: PurgePreview;
        try { preview = await previewSessionPurge(deps.store, seed.id, deps.reviewResourcesOf, deps.handoffPurge); }
        catch (error) {
          // 别的句柄已经清掉了：结果就是「没了」，照样算成功。
          if (isPrologueError(error) && error.code === "SESSION_NOT_ACTIVE" && readPersisted(await deps.store.get({ kind: SESSION_KIND, id: seed.id }))?.state === "purged") {
            await session.purge();
            return true;
          }
          throw error;
        }
        deleted = !preview.handoffChain && preview.runs === 0 && await purgeSessionIfEmpty(deps, preview) !== undefined;
      }
      if (deleted) forgetPurged();
      return deleted;
    },
  };
  const port: SessionCommands = {
    fork,
    startRun: (start, drive, options) => launch(false, start, drive, options),
    async acceptInjected(input: {
      envelope: ExactRef<"envelope">;
      from: ExactRef<"session">;
      text: string;
    }, assertCurrent?: () => void): Promise<InjectionReceipt> {
      assertActive();
      // 读-改-写整段排进写链：并发收几封信，每一封都在前一封落定之后再读。
      return serialize(async () => {
        assertActive();
        assertCurrent?.();
        let beforeRun = runCount + 1;
        const injection = { envelope: input.envelope.id, from: input.from.id, text: input.text };
        if (seed.ephemeral) {
          const existing = ephemeralInjectionReceipts.get(input.envelope.id);
          if (existing !== undefined) return { envelope: input.envelope, beforeRun: existing };
          ephemeralInjected.push(injection);
          ephemeralInjectionReceipts.set(input.envelope.id, beforeRun);
        } else {
          await commitPersistedNow((current) => {
            const receipts = current?.injectionReceipts ?? [];
            const existing = receipts.find((one) => one.envelope === input.envelope.id);
            if (existing !== undefined) { beforeRun = existing.beforeRun; return undefined; }
            const pending = current?.injected ?? [];
            return {
              injected: pending.some((one) => one.envelope === input.envelope.id) ? pending : [...pending, injection],
              injectionReceipts: [...receipts, { envelope: input.envelope.id, beforeRun }],
            };
          }, false, assertCurrent);
        }
        return { envelope: input.envelope, beforeRun };
      });
    },

    async pendingInjections(): Promise<readonly Injection[]> {
      return read(async () => (await readInjected()).map((one) => ({
        envelope: mintRef("envelope", one.envelope),
        from: mintRef("session", one.from),
        text: one.text,
      })));
    },

    async adoptRun(runRef: ExactRef<"run">, events: readonly ModelEvent[]): Promise<void> {
      deps.assertMutable?.();
      startedRunIds.add(runRef.id);
      const commit = recordTerminal(runRef.id, events.map(eventSnapshot), terminalStateOf(events), "adopt");
      trackPendingCommit(runRef.id, commit);
      await commit;
    },

    adoptEntries: (entries) => annotate(() => annotations.adoptEntries(entries)),

    rewind: (atMs, apply) => {
      const current = deps.lifecycle.capture(ref);
      return serialize(async () => {
        assertActive();
        if (!current() || deps.lifecycle.handedOff(seed.id)) {
          throw createPrologueError("SESSION_NOT_ACTIVE", "This Session changed before rewind.");
        }
        const receipt = await apply();
        await intent.noteRewound({ runId: receipt.target.run.id, seq: receipt.target.seq, atMs, restored: receipt.restored });
        return receipt;
      });
    },
  };
  commands.set(session, { port, lifecycle: deps.lifecycle });
  const readObjective = async () => {
    assertActive();
    const observed = objectives.changedAt();
    const record = seed.ephemeral ? undefined : await assertSessionPresent(deps.store, seed.id);
    const stored = readPersisted(record)?.objective;
    const objective = seed.ephemeral ? await intent.objective() :
      stored && snapshotObjective(stored, deps.objectiveLimits);
    if (!objective || objective.state !== "open") return;
    if (record) objectives.note(true, record.version, stored?.changedAt ?? 0);
    const edited = seed.ephemeral ? observed : stored?.changedAt ?? 0;
    const unchanged = () => objectives.changedAt() === edited;
    return {
      objective, unchanged,
      accept: (next: SessionObjective, current: () => void) => serialize(async () => {
        current();
        assertActive();
        if (seed.ephemeral) {
          const accepted = intent.acceptEphemeral(objective, next);
          if (accepted) objectives.note(next.state === "open", version);
          return accepted;
        }
        let accepted = false;
        await commitPersistedNow(held => {
          // The read and the verifier can span human edits on a second handle.
          // Even replacing a goal with identical text invalidates the old verdict.
          if (held?.objective?.state !== "open" || held.objective.changedAt !== stored?.changedAt) return;
          accepted = true;
          return storedObjectivePatch(next);
        }, false, current);
        return accepted;
      }),
    };
  };
  runAdmissions.set(session, () => {
    const release = deps.acquireRunStart?.(seed.id);
    return { start: (start, drive, options) => launch(true, start, drive, options), release: () => release?.() };
  });
  objectiveReaders.set(session, { read: readObjective, onOpen: objectives.onOpen });
  return Object.freeze(session);
}

/** The same one-run gate, acquired before touching a continuation or opening an attempt. */
interface RunAdmission {
  readonly start: SessionCommands["startRun"];
  release(): void;
}
const runAdmissions = new WeakMap<Session, () => RunAdmission>();
export function admitBoundRun(session: Session): RunAdmission {
  const acquire = runAdmissions.get(session);
  if (!acquire) throw createPrologueError("SESSION_NOT_ACTIVE", "An active session is required for this step.");
  return acquire();
}

interface ObjectiveAssessment {
  readonly objective: SessionObjective;
  unchanged(): boolean;
  accept(next: SessionObjective, current: () => void): Promise<boolean>;
}
export type ObjectiveReader = () => Promise<ObjectiveAssessment | undefined>;
const objectiveReaders = new WeakMap<Session, {
  read: ObjectiveReader;
  onOpen(start: () => void): () => void;
}>();
export function observeSessionObjective(session: Session, start: (read: ObjectiveReader) => void) {
  const owner = objectiveReaders.get(session);
  if (!owner) throw createPrologueError("SESSION_NOT_ACTIVE", "No objective owner for this session.");
  return owner.onOpen(() => start(owner.read));
}

function escapeInjectedAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeInjectedTag(text: string): string {
  return text.replace(/<(\/?\s*injected(?=[\s/>]|$))/gi, "&lt;$1");
}

function terminalStateOf(events: readonly ModelEvent[]): TerminalRunState {
  const last = events[events.length - 1];
  if (last !== undefined && isTerminalEventType(last.type)) {
    return last.type;
  }
  // 没有终态的账不能按 `completed` 落盘——那是编造一条从没发生过的终局
  //（与 `conversation.ts terminalOf` 同一先例：历史不能被发明出来）。
  throw createPrologueError(
    "RUN_NOT_REPLAYABLE",
    "Only a run that already reached a terminal state can be adopted.",
  );
}

/** 分叉出来的会话 → 它的父会话 id。句柄上不加字段（公开类型不变），装配根经 `forkParentOf` 查。 */
const forkParents = new WeakMap<Session, string>();

/** 这条会话是从哪条会话分出来的；不是分叉出来的（或记录早于这一栏）回 `undefined`。 */
export function forkParentOf(session: Session): string | undefined {
  return forkParents.get(session);
}

function withParent(session: Session, parent: string | undefined): Session {
  if (parent !== undefined) forkParents.set(session, parent);
  return session;
}

interface SessionSeedOptions {
  readonly ephemeral?: boolean;
  readonly packId?: string;
  readonly parent?: string;
}

export async function createSession(deps: SessionDeps, options: SessionSeedOptions = {}, bind?: (created: Session) => void): Promise<Session> {
  const created = await createSessionRecord(deps, options);
  bind?.(created);
  await deps.onSessionTransition?.(created.ref.id, "session-start");
  return created;
}

// Fork and import assemble inherited content before announcing the new Session.
async function createSessionRecord(
  deps: SessionDeps, options: SessionSeedOptions, id = deps.newId(),
  content?: SessionContent, assertParent?: () => void,
): Promise<Session> {
  deps.assertMutable?.();
  const ephemeral = options.ephemeral === true;
  if (ephemeral) {
    const child = withParent(makeSession(deps, {
      id,
      state: "active",
      version: 0,
      ephemeral: true,
      runs: [],
      meta: EMPTY_METADATA,
    }), options.parent);
    if (content) {
      const writer = sessionCommands(child);
      for (const run of content.runs) await writer.adoptRun(mintRef("run", run.runId), run.events);
      await writer.adoptEntries(content.entries);
      if (options.parent) deps.lifecycle.inheritPeers(id, options.parent);
      assertParent?.();
    }
    return child;
  }
  // 默认加密：Session 的私有正文走加密体，元数据只留状态。
  // 加密不可用时这里就失败，不会退成明文存一份。
  const runs = content?.runs.map(run => run.runId) ?? [];
  const directory: StorageCommitInput = {
    kind: SESSION_KIND,
    id,
    expectedVersion: 0,
    metadata: encodeMetadata({
      state: "active",
      ...(runs.length > 0 && { runs }),
      ...(options.packId === undefined ? {} : { pack: { id: options.packId } }),
      ...(options.parent === undefined ? {} : { parent: { id: options.parent } }),
    } satisfies Persisted),
    secureBody: secureBodyFor(id),
  };
  let record: StorageRecord;
  if (content && (runs.length || content.entries.length)) {
    const writes = content.runs.map(run => terminalWrite({ ...run, sessionId: id, state: terminalStateOf(run.events) }));
    const known = new Set(runs);
    if (content.entries.length) {
      writes.push(entriesWrite(id, adoptedEntries([], content.entries, deps.entryLimits, run => known.has(run))));
    }
    try {
      const committed = await deps.store.commitBatch([directory, ...writes], { beforeDispatch() {
        assertParent?.();
        deps.assertMutable?.();
      } });
      record = committed[0]!;
    } catch (error) {
      if (isPrologueError(error) && error.code === "STORAGE_CONFLICT") throw error;
      // The new session id is unique and its directory is created only by this batch.
      const committed = await readCommittedRecord(deps.store, directory).catch(() => undefined);
      if (!committed) throw error;
      record = committed;
    }
    deps.lifecycle.noteAdoption(id, known);
  } else {
    record = await deps.store.commit(directory, { beforeDispatch() {
      assertParent?.();
      deps.assertMutable?.();
    } });
  }
  return withParent(makeSession(deps, {
    id,
    state: "active",
    version: record.version,
    ephemeral: false,
    runs,
    meta: EMPTY_METADATA,
  }), options.parent);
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
 * **校验后成为新 Session，不直写事件账本**——包坏了（缺核心内容、账不以终态结尾）
 * 在这一步失败，不半懂不懂地导进去让人以为拿回了完整会话；格式戳不作拒读理由。
 * **不迁移密钥和授权根。**
 */
export async function importSession(deps: SessionDeps, value: unknown): Promise<Session> {
  const held = readExport(value, deps.entryLimits);
  const id = deps.newId();
  try {
    for (const run of held.runs) assertStorageSegment(runRecordId(id, run.runId), "id");
  } catch {
    throw createPrologueError("SESSION_EXPORT_INVALID", "A run identity cannot be stored; nothing was imported.");
  }
  const session = await createSessionRecord(deps, {}, id, {
    runs: held.runs.map(run => ({ runId: run.runId, events: currentEvents(run.events) as ModelEvent[] })),
    entries: held.entries ?? [],
  });
  await deps.onSessionTransition?.(id, "session-start");
  return session;
}

export async function openSession(
  deps: SessionDeps,
  ref: ExactRef<"session">,
): Promise<Session | undefined> {
  if (ref?.kind !== "session" || ref.revision !== 1) return undefined;
  ref = validateExactRef(ref, "session");
  const held = await deps.store.get({ kind: SESSION_KIND, id: ref.id });
  if (held === undefined || held.tombstoned) {
    return undefined;
  }
  const persisted = decodeMetadata(held, isPersisted, "session");
  if (persisted.state === "purged") return undefined;
  const parent: unknown = persisted.parent;
  return withParent(makeSession(deps, {
    id: ref.id,
    state: persisted.state,
    version: held.version,
    ephemeral: false,
    // 重开时把已终态 Run 的目录带回来。没有它，回放就只剩「这个进程里跑过的」。
    runs: Array.isArray(persisted.runs) ? [...persisted.runs] : [],
    // 标签、收藏、标题、隐私开关也带回来。**跨重启还在**，否则「打了
    // 标签」这件事只在上一个进程里成立。
    meta: metadataFrom(persisted.meta),
  }), isPlainRecord(parent) && typeof parent.id === "string" && parent.id.length > 0 ? parent.id : undefined);
}
