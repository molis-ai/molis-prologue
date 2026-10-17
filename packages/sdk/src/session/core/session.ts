import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { ContextCompactor } from "../../context/core/index.js";
import { decodeMetadata, encodeMetadata, type PrologueHost, type StorageCommitInput } from "../../host/core/index.js";
import type {
  ModelParamDefaults,
  ModelEvent,
  ResourceBinding,
  SelectAdapter,
  StartRunInput,
  UsageLedger,
} from "../../model/core/index.js";
import { withParamDefaults } from "../../model/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import { assertAssembled, type AssembledModules, type ScopedStorage } from "../../runtime/core/index.js";
import { forkSession, type ForkInput, type ForkReceipt } from "./fork.js";
import { buildExport, readExport, type SessionExport } from "./export.js";
import {
  assertRunStartable,
  isTerminalEventType,
  openingEvents,
  startRun,
  type Run,
  type RunDriver,
  type TerminalRunState,
} from "./run.js";
import {
  conversationRunRef,
  projectConversationTurn,
  type SessionConversation,
} from "./conversation.js";

// 终态那几个值也从这一册转出去：接终态回调的人要拿它做全表。
export type { TerminalRunState };
import {
  assertObjective,
  type ObjectiveInput,
  type SessionObjective,
} from "./objective.js";
import {
  applyMetadataPatch,
  EMPTY_METADATA,
  type SessionMetadata,
  type SessionMetadataPatch,
} from "./metadata.js";
import {
  ENTRIES_KIND,
  isPersisted,
  readEntries,
  readLedger,
  readPersisted,
  runRecordId,
  RUN_KIND,
  secureBodyFor,
  SESSION_KIND,
  writeEntries,
  type Persisted,
} from "./records.js";
import {
  assertEntryInput,
  type EntryLimits,
  type SessionEntry,
  type SessionEntryInput,
} from "./entries.js";
import {
  listSessionRunRecords,
  abandonRunStart,
  persistRunProgress,
  readRunProgress,
  persistRunStart,
  persistRunTerminal,
  purgeSessionRunRecords,
} from "./run-journal.js";
import {
  assertQueueInput,
  carriedOpening,
  DEFAULT_INPUT_QUEUE_LIMITS,
  EMPTY_INPUT_BOOK,
  inputBookCommit,
  inputQueueView,
  INPUTS_KIND,
  knownKeys,
  queueDirect,
  readInputBook,
  settleRunInputs,
  takeQueued,
  withdrawQueued,
  type InputBook,
  type InputQueueLimits,
  type InputQueueView,
  type InputRecord,
  type QueuedInputRequest,
  type QueuedInputCarry,
  type QueuedInputReceipt,
} from "./input-queue.js";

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

/** 一条已被接受、还没进下一轮的注入。 */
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

export interface Session {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  /** 临时 Session 不落盘，**不承诺跨进程**。 */
  readonly ephemeral: boolean;
  /**
   * 开一跑。`options.carry` 是装配根用的：把会话排队里的这几条带进这一跑——再核一次它们都还排着，
   * 开始记录与「已带走」同一笔提交；有一条已经不在了，整次 `STORAGE_CONFLICT`，什么都没派出去。
   */
  startRun(input: StartRunInput, drive?: RunDriver, options?: { readonly carry?: readonly string[] }): Promise<Run>;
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
  conversation(): Promise<SessionConversation>;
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
  /**
   * 收下一封已被接受的注入信，进**下一轮**的上下文。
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
  }): Promise<InjectionReceipt>;
  /** 还没被下一轮带走的注入条目。**空就是空。** */
  pendingInjections(): Promise<readonly Injection[]>;
  /**
   * 交给会话排着一句话，等 App 决定带进哪一跑。**不开跑。**
   *
   * 一跑结束时没读到的补充会自己进来（编号不变），这里是 App 直接交来的那一种：例如没有
   * 合适的一跑，或一跑刚结束、补充被 `RUN_NOT_RUNNING` 退回。整条会话里同键同内容只算一次，
   * 同键异内容冲突。见 [合同](../../../../../docs/slices/input-queue.md)。
   */
  queueInput(input: QueuedInputRequest): Promise<QueuedInputReceipt>;
  /** 现在排着什么、离开队列的去哪了、下一跑默认带不带。 */
  inputQueue(): Promise<InputQueueView>;
  /** 撤回一条还排着的。已撤回的原样成功；已被带走、或没有这一条，`SESSION_INPUT_NOT_QUEUED`。 */
  withdrawQueuedInput(inputId: string): Promise<void>;
  /**
   * 下一跑默认带不带排着的输入。缺省 `ask`：不带，App 先问人。`auto`：App 开的 Agent 跑默认全带。
   * 子任务完成后 SDK 叫醒的续跑**一律不带**，设成 `auto` 也一样。
   */
  setQueuedInputCarry(carry: QueuedInputCarry): Promise<void>;
  /** 装配根用的：开跑时给控制面键表起头的那份（键 → 编号与内容指纹）。 */
  knownInputKeys(): Promise<ReadonlyMap<string, { readonly inputId: string; readonly fingerprint: string }>>;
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
   * 记一笔「回退发生过」。**装配根用的**——它手上同时有会话和工作区，
   * 而 Session 不认识工作区。不是给业务代码伪造历史的口子。
   */
  noteRewound(input: SessionRewind): Promise<void>;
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
   * 换一份目标状态。**装配根用的**——循环每一轮判完把新的写回来。
   * 人要关掉目标走 `closeObjective`。
   */
  noteObjective(next: SessionObjective): Promise<void>;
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
  /**
   * 把别处已经记下的条目照原样接过来——**分叉与导入用**，和 `adoptRun`
   * 同类。序号按这条会话重新编，时刻保留。
   */
  adoptEntries(entries: readonly SessionEntry[]): Promise<void>;
  metadata(): Promise<SessionMetadata>;
  /**
   * 改元数据。没给的那几样保持原样，不是清空。
   *
   * **App 写，模型写不了**——让模型给自己打标签或收藏，等于让它影响
   * 人下次检索时看到什么。
   */
  updateMetadata(patch: SessionMetadataPatch): Promise<SessionMetadata>;
  previewPurge(): Promise<PurgePreview>;
  purge(preview: PurgePreview): Promise<void>;
}

interface SessionDeps {
  /** Runtime excludes recovery while the initial record is being committed. */
  readonly acquireRunStart?: (sessionId: string) => () => void;
  readonly host: PrologueHost;
  readonly assembled: AssembledModules;
  readonly store: ScopedStorage;
  readonly track: (
    run: Run,
    origin: { readonly session: string; readonly startedAtMs: number },
  ) => void;
  /**
   * 这条会话有一跑停放在没回答的题上就拒绝开新的一跑（`SESSION_RUN_PARKED`）。没有停放的跑时同步回 `undefined`，不多一次等待。
   */
  readonly parkedCheck?: (sessionId: string) => Promise<void> | undefined;
  /** 每一跑的封口交给装配根：正常关机停放这一跑时用（见 `startRun` 的 `onSealable`）。 */
  readonly sealable?: (runId: string, seal: () => Promise<void>) => void;
  /** 分支摘要留多长。装配根按 `config.session.branchSummaryChars` 发下来。 */
  readonly branchSummaryChars: number;
  /** App 自有条目的上限。装配根按 `config.session` 发下来。 */
  readonly entryLimits: EntryLimits;
  /** 会话排队的上限。装配根按 `config.session` 发下来；不给用模块默认。 */
  readonly inputLimits?: InputQueueLimits;
  /**
   * 这条会话的模型参数默认档（例如 `config.model.reasoningEffort`）。
   *
   * 由装配根按「App 显式 › 场景包 › 模块默认」解析后发下来；Session 不长
   * 自己的默认，只把它和这一次显式给的合起来再走同一条预检——所以配了
   * 一档而 adapter 不支持，失败和调用方自己写错一样，发出前、零出网。
   */
  readonly modelParamDefaults?: (sessionId: string) => ModelParamDefaults;
  /**
   * 生成分支摘要的那个人。**由装配给**（和压缩共用一个槽）——
   * 写摘要要么调模型、要么按规则截，两样都是产品判断。
   *
   * 不给就是不生成：分叉照常进行，回执里标明没有摘要。
   */
  readonly summariseBranch?: ContextCompactor;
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
  readonly onRunSettled?: (input: {
    readonly sessionRef: ExactRef<"session">;
    readonly runRef: ExactRef<"run">;
    /** 停在哪一种终态。**Run 的状态机说的**，不是从事件里猜的。 */
    readonly state: TerminalRunState;
    readonly events: readonly ModelEvent[];
  }) => void;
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
/** 盘上那份变成内存里那份。缺字段就是**默认值**，不是「坏了」。 */
function metadataFrom(held: Persisted["meta"]): SessionMetadata {
  if (held === undefined) {
    return EMPTY_METADATA;
  }
  return Object.freeze({
    tags: Object.freeze([...(held.tags ?? [])]),
    favorite: held.favorite ?? false,
    title: held.title,
    privacy: held.privacy ?? false,
  });
}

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
  const ref = mintRef("session", seed.id);
  // 进程内的一份快取。**真值在盘上**——这里只是省一次读。
  const terminal = new Map<string, readonly ModelEvent[]>();
  /**
   * 已被接受、还没进下一轮的注入条目。
   *
   * 放在这里而不是直接写进事件账：**注入要进的是「下一轮模型看见什么」**，
   * 那是上下文，不是历史。写进账里等于伪造一条从没发生过的回合。
   */
  let runCount = seed.runs.length;
  // 已终态 Run 的落盘顺序。分叉锚点和导出都按它走。
  const order: string[] = [...seed.runs];
  /** 这条 Session 开过的 Run，含还没到终态的。清除要扫到它们。 */
  const startedRunIds = new Set<string>(seed.runs);
  let state = seed.state;
  let version = seed.version;
  /** 清除已经开始、还没把 `state` 改成 purged。迟到的开始提交要看见它。 */
  let purging = false;
  /**
   * 已经开始、还没结束的事件账提交。
   *
   * 终态事件是同步发的，落盘是异步的。读历史必须等这些，不能把「还没
   * 写上盘」当成「这一轮没发生过」。失败的那几份留着——提交失败不是
   * 空历史。
   */
  const pendingCommits = new Map<string, Promise<void>>();
  const progressCommits = new Set<Promise<void>>();

  /**
   * 临时 Session 的注入队列。
   *
   * 它本来就不落盘，所以只能放在进程内——和它「不承诺跨进程」那条一致。
   */
  const ephemeralInjected: { envelope: string; from: string; text: string }[] = [];
  const ephemeralInjectionReceipts = new Map<string, number>();

  /** 读这条 Session 现在挂着的注入。落盘的那种从盘上读，**不吃闭包里的旧值**。 */
  const readInjected = async (): Promise<
    readonly { envelope: string; from: string; text: string }[]
  > => {
    if (seed.ephemeral) {
      return [...ephemeralInjected];
    }
    const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    const held = readPersisted(record);
    return held?.injected ?? [];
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
   * **同一实例上串成一条写链。** Run 收工写状态、别的会话的注入被收下、
   * 回退记一笔——这几样会同时发生，而它们改的是同一条记录：并发各读一次
   * 版本再各提交一次，后到的那笔就是 `STORAGE_CONFLICT`，而 Run 收工那笔
   * 一失败，终态事件就永远发不出来。链上每一笔都在前一笔落定之后再读
   * 当前版本，所以没有丢失更新，也没有版本竞争。跨实例仍归存储的锁。
   */
  let persistTail: Promise<void> = Promise.resolve();
  /** 排进写链。读-改-写要整段排进来，不然并发的两笔各读一次旧值，后写的把前写的盖掉。 */
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const run = persistTail.then(work, work);
    persistTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
  const commitPersisted = (patch: Partial<Persisted>): Promise<void> =>
    serialize(() => commitPersistedNow(patch));
  const commitPersistedNow = async (change: Partial<Persisted> | ((current: Persisted | undefined) => Partial<Persisted> | undefined)): Promise<void> => {
    const current = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    const held = readPersisted(current);
    const patch = typeof change === "function" ? change(held) : change;
    if (patch === undefined) return;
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
      } satisfies Persisted),
      // 状态变更保留加密体；只有清除才作废它。
      secureBody: secureBodyFor(seed.id),
    });
    version = record.version;
  };

  /** 更新会话状态；持久实例经唯一写链提交。 */
  const persist = async (next: SessionState): Promise<void> => {
    if (!seed.ephemeral) {
      // Run 目录也一起写回：终态那一笔正是靠它记下去的。
      await commitPersisted({ state: next, runs: [...order] });
    }
    state = next;
  };

  /**
   * 元数据的进程内一份。
   *
   * 隐私开关要**逐条事件同步读**——每条事件回盘上问一次是不可能的。
   * 所以它的作用域是「本进程这一次」：别的进程改了开关，这一份要等
   * 下次 `open` 才看得见。写这一侧仍然以盘上那份为准。
   */
  let meta: SessionMetadata = seed.meta;

  /** 临时 Session 的回退记录。它本来就不落盘。 */
  const ephemeralRewinds: SessionRewind[] = [];
  const ephemeralEntries: SessionEntry[] = [];
  /** 这条会话认不认得这次 Run：已终态的在目录里，还在跑的在开跑名单里。 */
  const knowsRun = (runId: string): boolean => order.includes(runId) || startedRunIds.has(runId);
  /** 临时 Session 的目标。同上。 */
  let ephemeralObjective: SessionObjective | undefined;
  /** 临时 Session 的输入记录。它本来就不落盘。 */
  let ephemeralInputs: InputBook = EMPTY_INPUT_BOOK;
  const inputLimits = deps.inputLimits ?? DEFAULT_INPUT_QUEUE_LIMITS;
  /** 输入记录：落盘的从盘上读（别的实例写过的要看得见），临时的在内存。 */
  const readInputs = (): Promise<InputBook> =>
    seed.ephemeral ? Promise.resolve(ephemeralInputs) : readInputBook(deps.store, seed.id);
  /** 单独改输入记录的那几样（排队、撤回、设置）。和终态、开跑同改的走它们自己那一批。 */
  const writeInputs = async (book: InputBook, next: { readonly carry: QueuedInputCarry; readonly records: readonly InputRecord[] }): Promise<void> => {
    if (seed.ephemeral) {
      ephemeralInputs = { ...next, version: undefined };
      return;
    }
    await deps.store.commit(inputBookCommit(seed.id, next, book.version));
  };

  /**
   * 一条 Run 走到终态：**先把事件账落盘，再记进目录**。
   *
   * 反过来会留下「目录里有、账上没有」的悬挂——重启后回放会找不到东西，
   * 而调用方以为它在。清除之后的迟到终态不得把记录再写回来。
   */
  const recordTerminal = async (
    runId: string,
    events: readonly ModelEvent[],
    runState: TerminalRunState,
    mode: "update" | "adopt",
  ): Promise<void> => {
    if (state === "purged" || purging) {
      return;
    }
    if (seed.ephemeral) {
      // 临时 Session 不落盘，**也不承诺跨进程**。
      terminal.set(runId, events);
      if (!order.includes(runId)) {
        order.push(runId);
      }
      if (mode === "update") {
        const settled = settleRunInputs(ephemeralInputs.records, runId, events, inputLimits);
        if (settled !== undefined) ephemeralInputs = { ...ephemeralInputs, records: settled };
      }
      return;
    }
    const sessionHeld = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    if (sessionHeld === undefined || sessionHeld.tombstoned) {
      return;
    }
    if (mode === "update") {
      /*
       * **没读到的先进队列，再写终态。** 顺序是保证：崩在两笔之间，盘上这一跑仍是未结束的，
       * 重启收口时再核一遍（已经在队列里的不重复）；反过来先写终态，崩在中间就是一本终态账
       * 而队列里没有它们——人说过的话就这么没了。进不了队列，整个终态落盘失败，和终态写不下去
       * 同一条规则：账不可信，有人知道（`onLedgerFailure`）。
       */
      await serialize(async () => {
        const book = await readInputs();
        const settled = settleRunInputs(book.records, runId, events, inputLimits);
        if (settled !== undefined) await writeInputs(book, { carry: book.carry, records: settled });
      });
    }
    await persistRunTerminal({
      store: deps.store,
      sessionId: seed.id,
      runId,
      events,
      state: runState,
      mode,
    });
    const written = await deps.store.get({ kind: RUN_KIND, id: runRecordId(seed.id, runId) });
    if (written === undefined || written.tombstoned) {
      return;
    }
    terminal.set(runId, events);
    if (!order.includes(runId)) {
      order.push(runId);
    }
    const still = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    if (still === undefined || still.tombstoned) {
      return;
    }
    await persist(state);
  };

  /**
   * 开跑带走已接受的注入：会话记录那一笔。读到的时候就核一遍它们都还在——另一跑先带走了，
   * 就是 `STORAGE_CONFLICT`，这一跑什么都没派出去。
   */
  const injectionConsumption = async (
    carried: readonly { readonly envelope: string }[],
  ): Promise<StorageCommitInput> => {
    const current = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    const held = readPersisted(current);
    const pending = held?.injected ?? [];
    if (carried.some((one) => !pending.some((still) => still.envelope === one.envelope))) {
      throw createPrologueError("STORAGE_CONFLICT", "Another run consumed this Session's injection; this run was not dispatched.");
    }
    const consumed = new Set(carried.map((one) => one.envelope));
    return {
      kind: SESSION_KIND,
      id: seed.id,
      expectedVersion: current?.version ?? version,
      metadata: encodeMetadata({
        ...held,
        state: held?.state ?? state,
        runs: held?.runs ?? [...order],
        injected: pending.filter((one) => !consumed.has(one.envelope)),
      } satisfies Persisted),
      secureBody: secureBodyFor(seed.id),
    };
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

    async acceptInjected(input: {
      envelope: ExactRef<"envelope">;
      from: ExactRef<"session">;
      text: string;
    }): Promise<InjectionReceipt> {
      assertActive();
      // 读-改-写整段排进写链：并发收几封信，每一封都在前一封落定之后再读。
      return serialize(async () => {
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
          });
        }
        return { envelope: input.envelope, beforeRun };
      });
    },

    async pendingInjections(): Promise<readonly Injection[]> {
      return (await readInjected()).map((one) => ({
        envelope: mintRef("envelope", one.envelope),
        from: mintRef("session", one.from),
        text: one.text,
      }));
    },

    async queueInput(submitted: QueuedInputRequest): Promise<QueuedInputReceipt> {
      assertActive();
      // 第一次 await 之前复制并校验：调用方事后改自己的对象，改不了这一条。
      const input = assertQueueInput(submitted);
      // 这个实例上已经走到终态的那几跑先落定：它们没读到的补充要先进键表，同一个键才认得出来。
      await Promise.allSettled(pendingCommits.values());
      const atMs = (await deps.host.readClock()).wallTimeMs;
      const inputId = `input-${deps.newId()}`;
      return serialize(async () => {
        assertActive();
        const book = await readInputs();
        const { next, receipt } = queueDirect(book.records, input, inputId, atMs, inputLimits);
        if (next !== undefined) await writeInputs(book, { carry: book.carry, records: next });
        return Object.freeze(receipt);
      });
    },

    async inputQueue(): Promise<InputQueueView> {
      assertNotPurged("read");
      await Promise.allSettled(pendingCommits.values());
      return inputQueueView(await readInputs());
    },

    async withdrawQueuedInput(inputId: string): Promise<void> {
      assertActive();
      if (typeof inputId !== "string" || inputId.length < 1) {
        throw createPrologueError("SESSION_INPUT_NOT_QUEUED", "This session has no queued input with that id.");
      }
      const atMs = (await deps.host.readClock()).wallTimeMs;
      await serialize(async () => {
        const book = await readInputs();
        const next = withdrawQueued(book.records, inputId, atMs, inputLimits);
        if (next !== undefined) await writeInputs(book, { carry: book.carry, records: next });
      });
    },

    async setQueuedInputCarry(carry: QueuedInputCarry): Promise<void> {
      assertActive();
      if (carry !== "ask" && carry !== "auto") {
        throw createPrologueError("SESSION_INPUT_INVALID", `Queued inputs are carried on "ask" or "auto"; "${String(carry)}" is neither.`);
      }
      await serialize(async () => {
        const book = await readInputs();
        if (book.carry !== carry) await writeInputs(book, { carry, records: book.records });
      });
    },

    async knownInputKeys() {
      assertActive();
      await Promise.allSettled(pendingCommits.values());
      return knownKeys((await readInputs()).records);
    },

    async startRun(start: StartRunInput, drive?: RunDriver, options?: { readonly carry?: readonly string[] }): Promise<Run> {
      const parked = deps.parkedCheck?.(seed.id);
      if (parked !== undefined) await parked;
      const releaseStart = deps.acquireRunStart?.(seed.id);
      try {
        return await serialize(async () => {
          assertActive();
          assertAssembled(deps.assembled, "model", "Starting a model run");
          // 带授权根就是 Agent 那条路：要装了 Agent 和工作区才有。
          // 未装配时这里失败，出网和读盘次数都为零。
          if (start.rootRef !== undefined) {
            assertAssembled(deps.assembled, "agent", "Running an Agent over a project");
            assertAssembled(deps.assembled, "workspace", "Reading a project");
          }
          /*
           * 把已接受的注入放到这一轮**最前面**，而且标成 `cross-session`
           * 那一类的数据——从别的会话来的字排在指令之后、不以指令身份进模型。
           *
           * 带走就清掉：注入是**一次性**进下一轮，不是每一轮都重放一遍。
           */
          // 先读取，预检和开始记录成功后才消费；失败不能把已接受报告清掉。
          const carried = await readInjected();
          // 显式盖默认。合出来的那份和调用方直接写全一样，下面走同一条预检。
          const defaults = deps.modelParamDefaults?.(seed.id);
          const withDefaults: StartRunInput =
            defaults === undefined
              ? start
              : { ...start, params: withParamDefaults(defaults, start.params) };
          const withInjections: StartRunInput =
            carried.length === 0
              ? withDefaults
              : {
                  ...withDefaults,
                  messages: [
                    ...carried.map((one) => ({
                      role: "user" as const,
                      text: `<injected from="${one.from}">\n${one.text}\n</injected>`,
                    })),
                    ...withDefaults.messages,
                  ],
                };
          // **时刻由 Host 的钟说了算。** 回退要拿这一刻去对检查点，
          // 而 JS 自己那个钟在别的进程眼里不算数。
          const startedAtMs = (await deps.host.readClock()).wallTimeMs;
          const runRef = mintRef("run", deps.newId());
          // 预检过了才写记录：不合法输入不能冒充一次已执行。
          assertRunStartable({
            start: withInjections,
            selectAdapter: deps.selectAdapter,
            assertBindable: deps.assertBindable,
          });
          /*
           * 会话排队里要带进这一跑的那几条：**在写链里再核一次**都还排着。有一条刚被撤回或被
           * 另一跑带走，整次 `STORAGE_CONFLICT`，开始记录也没有。
           */
          const carryIds = options?.carry ?? [];
          const inputs = carryIds.length > 0 ? await readInputs() : undefined;
          const took = inputs === undefined ? undefined : takeQueued(inputs.records, carryIds, runRef.id, startedAtMs, inputLimits);
          const opening = [
            ...openingEvents(withInjections.messages, startedAtMs),
            ...carriedOpening(took?.taken ?? [], startedAtMs),
          ];
          if (!seed.ephemeral) {
            try {
              await persistRunStart({
                store: deps.store,
                sessionId: seed.id,
                runId: runRef.id,
                startedAtMs,
                events: opening,
              });
            } catch (error) {
              if (isPrologueError(error) && error.code === "SESSION_LEDGER_COMMIT_FAILED") {
                throw error;
              }
              throw createPrologueError(
                "SESSION_LEDGER_COMMIT_FAILED",
                "A run could not be recorded before it started; nothing was dispatched.",
              );
            }
          }
          /*
           * 开始记录提交期间会话可能已经被清掉。迟到的提交不能再派模型，
           * 也不能留下一条已脱离 Session 的 Run。
           */
          if (state !== "active" || purging) {
            if (!seed.ephemeral) {
              const id = runRecordId(seed.id, runRef.id);
              const written = await deps.store.get({ kind: RUN_KIND, id });
              if (written !== undefined) {
                if (!written.tombstoned) {
                  await deps.store.remove({ kind: RUN_KIND, id, expectedVersion: written.version });
                }
                await deps.store.purge({ kind: RUN_KIND, id });
              }
            }
            throw createPrologueError(
              "SESSION_NOT_ACTIVE",
              `This session is ${purging ? "purged" : state}; only an active session can start or replay work.`,
            );
          }
          if (seed.ephemeral) {
            const consumed = new Set(carried.map((one) => one.envelope));
            const remaining = ephemeralInjected.filter((one) => !consumed.has(one.envelope));
            ephemeralInjected.splice(0, ephemeralInjected.length, ...remaining);
            if (took !== undefined) ephemeralInputs = { ...ephemeralInputs, records: took.next };
          } else if (carried.length > 0 || took !== undefined) {
            /*
             * **开始记录落下之后再带走**，带走时再核一次都还在：注入在会话记录里、排着的输入在输入记录里，
             * 两样同一批提交。另一跑先带走了（或刚被撤回）就是 `STORAGE_CONFLICT`，撤掉这一跑的开始记录，
             * 什么都没派出去。崩在开始记录与带走之间：盘上是一跑未结束的、输入仍排着；收口时它们留在队列里。
             */
            try {
              const consume = carried.length > 0 ? await injectionConsumption(carried) : undefined;
              const book = took === undefined ? undefined : await readInputs();
              const retaken = book === undefined ? undefined : takeQueued(book.records, carryIds, runRef.id, startedAtMs, inputLimits);
              const commits: StorageCommitInput[] = [
                ...(consume === undefined ? [] : [consume]),
                ...(book === undefined || retaken === undefined ? [] : [inputBookCommit(seed.id, { carry: book.carry, records: retaken.next }, book.version)]),
              ];
              const written = commits.length === 1 ? [await deps.store.commit(commits[0]!)] : await deps.store.commitBatch(commits);
              if (consume !== undefined) version = written[0]?.version ?? version;
            } catch (error) {
              await abandonRunStart(deps.store, seed.id, runRef.id);
              throw error;
            }
          }
          runCount += 1;
          startedRunIds.add(runRef.id);
          const run = startRun({
            startedAtMs,
            host: deps.host,
            start: withInjections,
            opening,
            runRef,
            selectAdapter: deps.selectAdapter,
            bindAttachments: deps.bindAttachments,
            assertBindable: deps.assertBindable,
            usage: deps.usage,
            // 逐条事件现读，所以给的是取值的方法，不是开跑时的那个值。
            privacy: () => meta.privacy,
            onTerminalPending: (settlement) => { pendingCommits.set(runRef.id, settlement); },
            ...(seed.ephemeral || deps.sealable === undefined ? {} : { onSealable: (seal: () => Promise<void>) => deps.sealable!(runRef.id, seal) }),
            ...(seed.ephemeral ? {} : { onProgress: (runId: string, events: readonly ModelEvent[]) => {
              const commit = (async () => {
                if (state === "purged" || purging) throw createPrologueError("SESSION_NOT_ACTIVE", "A purged session cannot publish more progress.");
                await persistRunProgress({ store: deps.store, sessionId: seed.id, runId, events });
              })();
              progressCommits.add(commit);
              void commit.then(() => progressCommits.delete(commit), () => progressCommits.delete(commit));
              return commit;
            } }),
            onTerminal: (runId, events, runState) => {
              // 落盘是异步的，而事件是同步发出来的。失败要看得见——
              // 悄悄吞掉就等于「回放不了但没人知道」。
              //
              // **先记下这份提交再发终态给订阅者**：下一轮若立刻读历史，
              // 必须能等到这一份，而不是看见终态就当已经落盘。
              const commit = recordTerminal(runId, events, runState, "update");
              void commit.then(
                () => {
                  /*
                   * **终态告诉 App。**
                   *
                   * 接在这里而不是在循环里：这一处每次终态**恰好走一遍**——
                   * 取消那条路不经过循环的正常出口，接在循环上会漏掉它。
                   *
                   * 通知发不出去不改 Run 的终态，那一条在通知器自己那侧兜着；
                   * 这里连 `await` 都不用等——等它的话，一个慢落点会把「这一
                   * 跑结束了」这件事拖住。
                   */
                  void deps.onRunSettled?.({
                    // **会话身份从这儿带过去**：装配根那一份 deps 是所有会话
                    // 共用的，它自己认不出这一条是哪一个。
                    sessionRef: mintRef("session", seed.id),
                    runRef: mintRef("run", runId),
                    state: runState,
                    events,
                  });
                },
                (error: unknown) => {
                  deps.onLedgerFailure?.(mintRef("run", runId), error);
                },
              );
              return commit;
            },
            ...(drive === undefined ? {} : { drive }),
          });
          deps.track(run, { session: seed.id, startedAtMs });
          return run;
        });
      } finally { releaseStart?.(); }
    },

    async terminalRuns(): Promise<readonly ExactRef<"run">[]> {
      assertActive();
      return order.map((runId) => mintRef("run", runId));
    },

    async conversation(): Promise<SessionConversation> {
      assertActive();
      try {
        await Promise.all(pendingCommits.values());
      } catch {
        throw createPrologueError(
          "SESSION_LEDGER_COMMIT_FAILED",
          "A session ledger commit failed; history cannot be read as if it were empty.",
        );
      }
      const turns = [];
      for (const runId of order) {
        let events: readonly ModelEvent[];
        try {
          events = await this.replay(conversationRunRef(runId));
        } catch (error) {
          if (isPrologueError(error) && error.code === "RUN_NOT_REPLAYABLE") {
            throw createPrologueError(
              "SESSION_HISTORY_UNAVAILABLE",
              "A committed run is listed but its ledger cannot be read; history cannot be invented.",
            );
          }
          throw error;
        }
        turns.push(projectConversationTurn(conversationRunRef(runId), events));
      }
      return Object.freeze({
        sessionRef: ref,
        turns: Object.freeze(turns),
      });
    },

    fork(input: ForkInput): Promise<{ readonly session: Session; readonly receipt: ForkReceipt }> {
      return forkSession(
        {
          ref,
          assertActive,
          committedRuns: () => order.map((runId) => mintRef("run", runId)),
          replay: (runRef) => this.replay(runRef),
          entries: () => this.entries(),
          createChild: () => createSession(deps, { ephemeral: seed.ephemeral }),
          summariseBranch: deps.summariseBranch,
          branchSummaryChars: deps.branchSummaryChars,
        },
        input,
      );
    },

    /** 把一本已终态事件账接过来。**只在分叉和导入时用。** */
    async adoptRun(runRef: ExactRef<"run">, events: readonly ModelEvent[]): Promise<void> {
      startedRunIds.add(runRef.id);
      const commit = recordTerminal(runRef.id, events, terminalStateOf(events), "adopt");
      pendingCommits.set(runRef.id, commit);
      await commit;
    },

    async exportPackage(): Promise<SessionExport> {
      assertActive();
      const runs: { runId: string; events: readonly ModelEvent[] }[] = [];
      for (const runId of order) {
        runs.push({ runId, events: await this.replay(mintRef("run", runId)) });
      }
      return buildExport({ sessionId: seed.id, runs, entries: await this.entries() });
    },

    async replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]> {
      assertActive();
      // 失败由原提交口报告；回放仍只消费已提交事实，保持原公开失败码。
      await pendingCommits.get(runRef.id)?.catch(() => undefined);
      const cached = terminal.get(runRef.id);
      if (cached !== undefined) {
        return cached;
      }
      // 进程内没有就去盘上找。**这才是重启之后还回放得出来的原因。**
      const held = seed.ephemeral ? undefined : await readLedger(deps.store, seed.id, runRef.id);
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

    async readRunProgress(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]> {
      assertActive();
      if (seed.ephemeral || runRef.kind !== "run" || runRef.revision !== 1) {
        throw createPrologueError("RUN_NOT_REPLAYABLE", "This Run has no persisted progress prefix.");
      }
      return readRunProgress(deps.store, seed.id, runRef.id);
    },

    async archive(): Promise<void> {
      assertNotPurged("archived");
      await persist("archived");
    },

    async restore(): Promise<void> {
      assertNotPurged("restored");
      await persist("active");
    },

    async entries(query): Promise<readonly SessionEntry[]> {
      assertNotPurged("read");
      const held = seed.ephemeral ? ephemeralEntries : (await readEntries(deps.store, seed.id)).entries;
      return Object.freeze(
        held
          .filter(
            (one) =>
              (query?.key === undefined || one.key === query.key) &&
              (query?.run === undefined || one.about?.run.id === query.run.id),
          )
          .map((one) => Object.freeze({ ...one })),
      );
    },

    async appendEntry(input: SessionEntryInput): Promise<SessionEntry> {
      assertNotPurged("annotated");
      const current = seed.ephemeral
        ? { entries: ephemeralEntries, version: undefined }
        : await readEntries(deps.store, seed.id);
      assertEntryInput(input, deps.entryLimits, current.entries.length);
      if (input.about !== undefined && !knowsRun(input.about.run.id)) {
        throw createPrologueError(
          "SESSION_ENTRY_INVALID",
          "That entry points at a run this session does not have; nothing was recorded.",
        );
      }
      // **时刻由 Host 的钟说了算**，和账上别的时刻同一口钟。
      const atMs = (await deps.host.readClock()).wallTimeMs;
      const entry: SessionEntry = Object.freeze({
        seq: current.entries.length + 1,
        atMs,
        key: input.key,
        data: input.data,
        ...(input.about === undefined ? {} : { about: Object.freeze({ ...input.about }) }),
      });
      if (seed.ephemeral) {
        ephemeralEntries.push(entry);
      } else {
        await writeEntries(deps.store, seed.id, [...current.entries, entry], current.version);
      }
      return entry;
    },

    async adoptEntries(entries: readonly SessionEntry[]): Promise<void> {
      assertNotPurged("annotated");
      if (entries.length === 0) return;
      const current = seed.ephemeral
        ? { entries: ephemeralEntries, version: undefined }
        : await readEntries(deps.store, seed.id);
      const next = [...current.entries];
      for (const one of entries) {
        assertEntryInput(one, deps.entryLimits, next.length);
        if (one.about !== undefined && !knowsRun(one.about.run.id)) {
          throw createPrologueError(
            "SESSION_ENTRY_INVALID",
            "That entry points at a run this session does not have; nothing was adopted.",
          );
        }
        next.push(Object.freeze({ ...one, seq: next.length + 1 }));
      }
      if (seed.ephemeral) {
        ephemeralEntries.splice(0, ephemeralEntries.length, ...next);
      } else {
        await writeEntries(deps.store, seed.id, next, current.version);
      }
    },

    async rewinds(): Promise<readonly SessionRewind[]> {
      if (seed.ephemeral) {
        return Object.freeze([...ephemeralRewinds]);
      }
      const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
      const held = readPersisted(record);
      return Object.freeze((held?.rewinds ?? []).map((one) => Object.freeze({ ...one })));
    },

    async noteRewound(one: SessionRewind): Promise<void> {
      assertActive();
      const held = await this.rewinds();
      if (seed.ephemeral) {
        ephemeralRewinds.push({ ...one });
        return;
      }
      await commitPersisted({ rewinds: [...held, { ...one }] });
    },

    async objective(): Promise<SessionObjective | undefined> {
      if (seed.ephemeral) {
        return ephemeralObjective;
      }
      const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
      const held = readPersisted(record);
      return held?.objective === undefined
        ? undefined
        : (Object.freeze({ ...held.objective }) as unknown as SessionObjective);
    },

    async setObjective(objectiveInput: ObjectiveInput): Promise<SessionObjective> {
      assertActive();
      const next = assertObjective(objectiveInput);
      await this.noteObjective(next);
      return next;
    },

    async noteObjective(next: SessionObjective): Promise<void> {
      if (seed.ephemeral) {
        ephemeralObjective = next;
        return;
      }
      await commitPersisted({
        objective: {
          description: next.description,
          conditions: [...next.conditions],
          state: next.state,
          stalledTurns: next.stalledTurns,
          maxStalledTurns: next.maxStalledTurns,
        },
      });
    },

    async closeObjective(): Promise<void> {
      const held = await this.objective();
      if (held === undefined) {
        // 没登记过就没什么可关。**不是错误。**
        return;
      }
      await this.noteObjective(Object.freeze({ ...held, state: "closed" as const }));
    },

    async metadata(): Promise<SessionMetadata> {
      if (seed.ephemeral) {
        return meta;
      }
      // 落盘的那种**从盘上读**，不吃闭包里的旧值——别的实例改过的，
      // 这里要看得见。
      const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
      const held = readPersisted(record);
      meta = metadataFrom(held?.meta);
      return meta;
    },

    async updateMetadata(patch: SessionMetadataPatch): Promise<SessionMetadata> {
      // 已清除的会话没有元数据可改——记录本身已经作废了。
      assertNotPurged("relabelled");
      const next = applyMetadataPatch(await this.metadata(), patch);
      if (!seed.ephemeral) {
        await commitPersisted({
          meta: {
            tags: [...next.tags],
            favorite: next.favorite,
            ...(next.title === undefined ? {} : { title: next.title }),
            privacy: next.privacy,
          },
        });
      }
      meta = next;
      return next;
    },

    async previewPurge(): Promise<PurgePreview> {
      assertNotPurged("previewed");
      /*
       * 资源份数从已终态 Run 的账里数。
       *
       * 数不出来时**报 0 是错的**——那会让人以为没东西可毁。所以数不动
       * 就让预览失败，宁可让人再看一眼。
       */
      let resources = 0;
      let runs = terminal.size;
      if (!seed.ephemeral) {
        const records = await listSessionRunRecords(deps.store, seed.id);
        runs = records.filter((one) => !one.tombstoned).length;
        for (const record of records) {
          if (record.tombstoned) {
            continue;
          }
          const held = record.metadata as { resources?: unknown };
          if (Array.isArray(held.resources)) {
            resources += held.resources.length;
          }
        }
      }
      return {
        sessionRef: ref,
        runs,
        resources,
        // 临时 Session 本来没落盘，所以没有钥匙可毁。
        destroysKey: !seed.ephemeral,
        atVersion: version,
      };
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
      purging = true;
      try {
        await Promise.allSettled([...progressCommits, ...pendingCommits.values()]);
        if (!seed.ephemeral) {
          // **先清事件账再清 Session**。反过来的话，Session 那条没了而
          // 各个 Run 的账还躺在盘上——那里面有模型说过的每一句话，
          // 而且再也没有目录指向它们，谁也不会去清。未结束的记录也要清。
          await purgeSessionRunRecords(deps.store, seed.id);
          // App 的条目、排着的输入和账一样：先墓碑，再物理清掉带密钥的正文。
          for (const kind of [ENTRIES_KIND, INPUTS_KIND]) {
            const held = await deps.store.get({ kind, id: seed.id });
            if (held === undefined) continue;
            if (!held.tombstoned) await deps.store.remove({ kind, id: seed.id, expectedVersion: held.version });
            await deps.store.purge({ kind, id: seed.id });
          }
          for (const runId of startedRunIds) {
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
        ephemeralEntries.length = 0;
        ephemeralInputs = EMPTY_INPUT_BOOK;
        startedRunIds.clear();
        state = "purged";
      } finally {
        if (state !== "purged") {
          purging = false;
        }
      }
    },
  };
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

export async function createSession(
  deps: SessionDeps,
  options: { readonly ephemeral?: boolean } = {},
): Promise<Session> {
  const id = deps.newId();
  const ephemeral = options.ephemeral === true;
  if (ephemeral) {
    return makeSession(deps, {
      id,
      state: "active",
      version: 0,
      ephemeral: true,
      runs: [],
      meta: EMPTY_METADATA,
    });
  }
  // 默认加密：Session 的私有正文走加密体，元数据只留状态。
  // 加密不可用时这里就失败，不会退成明文存一份。
  const record = await deps.store.commit({
    kind: SESSION_KIND,
    id,
    expectedVersion: 0,
    metadata: encodeMetadata({ state: "active" } satisfies Persisted),
    secureBody: secureBodyFor(id),
  });
  return makeSession(deps, {
    id,
    state: "active",
    version: record.version,
    ephemeral: false,
    runs: [],
    meta: EMPTY_METADATA,
  });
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
  if (held.entries !== undefined) {
    await session.adoptEntries(held.entries);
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
  const persisted = decodeMetadata(held, isPersisted, "session");
  return makeSession(deps, {
    id: ref.id,
    state: persisted.state,
    version: held.version,
    ephemeral: false,
    // 重开时把已终态 Run 的目录带回来。没有它，回放就只剩「这个进程里跑过的」。
    runs: Array.isArray(persisted.runs) ? [...persisted.runs] : [],
    // 标签、收藏、标题、隐私开关也带回来。**跨重启还在**，否则「打了
    // 标签」这件事只在上一个进程里成立。
    meta: metadataFrom(persisted.meta),
  });
}
