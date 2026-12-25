import { awaitWhileActive, createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { MicroCompactionLimits } from "../../context/core/index.js";
import type { ContextInheritance } from "../../session/core/index.js";
import type { SessionTreeEdge } from "./session-tree.js";
import { withSuccessor, sameSubagentAttempt, requireSubagentTarget, snapshotSubagentHandle, type SubagentAuthority, type SubagentTarget, type SubagentUserMessage, type SubagentInputReceipt } from "./subagent-input.js";
import {
  subagentRow,
  createSubagentPersistence,
  type SubagentRowStore,
} from "./subagent-persistence.js";

/**
 * 派出一个子 Agent 的有效权限。
 *
 * **有效权限 = 父亲冻住 ∩ 请求 ∩ Host ∩ 策略。只收窄。**
 * 可以和父亲一样窄，不能比父亲更宽——这是这一块唯一真正的硬边界。
 */
export interface EffectivePermissions {
  readonly tools: readonly string[];
  readonly network: { readonly model: boolean; readonly web: boolean; readonly loopback?: boolean };
}

export interface SubagentRequest {
  /** 幂等键。**同一键同一请求只产生一个子运行。** */
  readonly idempotencyKey: string;
  readonly instruction: string;
  /**
   * 想要的工具。**不给就承接父亲这一跑授权的全部工具**（系统、插件、场景包、动态、MCP）；给了就只收窄到这几样。
   * 求交之后可能更少，多要不会多给——永远不比父亲宽。
   */
  readonly tools?: readonly string[];
  /**
   * 让哪个角色去干。不给就是默认执行者。
   *
   * **档案只提供默认包，不是权限来源**：它在求交之后再收一次，
   * 声明了父亲没有的工具只会被收窄。
   */
  readonly characterRef?: ExactRef<"character">;
  /** 出网。不给就承接父亲的；只能关，父亲没开的开不了。 */
  readonly network?: { readonly model?: boolean; readonly web?: boolean; readonly loopback?: boolean };
  /** 历史怎么带。正在跑的批准、密钥和授权根能力**不跟着复制**。 */
  readonly inheritance?: ContextInheritance;
  readonly anchor?: ExactRef<"run">;
  /**
   * 冻结集合里的目录 id。**只收标识**，不收 rootRef、路径或授权数据。
   *
   * 不给且父 Run 未要求目录时，沿用父根。点了集合里没有的 id，
   * 在 fork / 子 Provider / 工具之前失败。
   */
  readonly workspace?: string;
  /** Step owned by this subagent while running (returns to dispatcher if unfinished). Omitted: adds a new step. */
  readonly node?: string;
  /**
   * Read-only KV-cache-safe fork: the tools are narrowed to the `read` ones (others are left out, not refused),
   * `mode: "plan"`, `sandbox: "read-only"`; web stays as the parent has it (reading the web is a read).
   */
  readonly cacheSafeFork?: true;
}

/** 受信 App 回收来源用的那一份：展示 id 加真实根引用。 */
export interface SubagentWorkspaceBinding {
  readonly id: string;
  readonly rootRef: ExactRef<"authorized-root">;
}

export interface SubagentLimits {
  /** 派出深度上限。**递归会把机器打满**，所以超限稳定失败。 */
  readonly maxDepth: number;
  /** 同时进行的子运行上限。 */
  readonly maxConcurrent: number;
  /** 父代理转向的显式预览长度。未配置或 Infinity 时保留整条。 */
  readonly maxSteerChars?: number;
}

export const DEFAULT_SUBAGENT_LIMITS: SubagentLimits = { maxDepth: 3, maxConcurrent: 8, maxSteerChars: Infinity };

/**
 * 已经走完的那三种。
 *
 * 单独拿出来是因为**回报只在终态产生**：一份 `state` 是 `running` 的
 * 回报没有意义，而类型比现实宽的时候，每个消费者都得写一个永远走不到
 * 的分支。
 */
import {
  type AttemptRegistration,
  recordReport,
  attemptRecorder,
  createSubagentEventBus,
  describeSubagentReport,
  recoveredSubagentControls as recoveredControls,
  steerRegisteredSubagent,
  type SubagentEvent,
  type SubagentListener,
  type SubagentReport,
  type SubagentState,
  type SubagentTerminalState,
} from "./subagent-report.js";
export { describeSubagentReport };
export type { SubagentEvent, SubagentListener, SubagentReport, SubagentState, SubagentTerminalState };
/** 摘要的字数上限。子任务全文不该以「摘要」的名义搬回父亲那里。 */

/**
 * 求交。
 *
 * 四个来源都只能收窄。**多要的部分直接不给，而不是报错**——
 * 请求想要一件父亲没有的工具，是很正常的事（子任务不知道父亲有什么），
 * 但它不能因此拿到。请求不点名工具就是要父亲这一跑授权的全部（C-11：仍不比父亲宽）；
 * 出网不点名同样承接父亲的，点了 `false` 就关。
 */
export function intersectPermissions(input: {
  readonly parent: EffectivePermissions;
  readonly requested: SubagentRequest;
  readonly host: readonly string[];
  readonly policyAllowed: readonly string[];
}): EffectivePermissions {
  const parentTools = new Set(input.parent.tools);
  const host = new Set(input.host);
  const policy = new Set(input.policyAllowed);
  const tools = (input.requested.tools ?? input.parent.tools).filter(
    (name) => parentTools.has(name) && host.has(name) && policy.has(name),
  );
  return {
    tools: [...new Set(tools)],
    network: {
      // 父亲没开的，子的请求开不了；父亲开着的，不说就承接。
      model: input.parent.network.model && input.requested.network?.model !== false,
      web: input.parent.network.web && input.requested.network?.web !== false,
      ...(input.parent.network.loopback === undefined
        ? {}
        : { loopback: input.parent.network.loopback && input.requested.network?.loopback !== false }),
    },
  };
}

export interface SubagentTracker {
  readonly depth: number;
  readonly running: number;
  /** 派出前问一次。超限**稳定失败**。 */
  assertCanDispatch(): void;
  enter(): void;
  leave(): void;
}

/**
 * Runtime 共享的并发名额。每一层派出都改这一份，不能每层重置后绕过上限。
 */
export interface SubagentConcurrentSlot {
  running: number;
}

export function createSubagentTracker(
  limits: SubagentLimits = DEFAULT_SUBAGENT_LIMITS,
  depth = 0,
  concurrent?: SubagentConcurrentSlot,
): SubagentTracker {
  const slot = concurrent ?? { running: 0 };

  return {
    depth,
    get running() {
      return slot.running;
    },

    assertCanDispatch(): void {
      if (depth >= limits.maxDepth) {
        throw createPrologueError(
          "SUBAGENT_LIMIT_EXCEEDED",
          `Subagent depth ${depth} already reached the limit of ${limits.maxDepth}; nothing was dispatched.`,
        );
      }
      if (slot.running >= limits.maxConcurrent) {
        throw createPrologueError(
          "SUBAGENT_LIMIT_EXCEEDED",
          `${slot.running} subagents are already running, at the limit of ${limits.maxConcurrent}; ` +
            "nothing was dispatched.",
        );
      }
    },

    enter(): void {
      slot.running += 1;
    },

    leave(): void {
      slot.running = Math.max(0, slot.running - 1);
    },
  };
}

/**
 * 检一份回报。**摘要超限就是把全文搬回来**，拒。
 *
 * 上限由装配根按 `config.orchestration.maxReportSummaryChars` 发下来。
 */
export function assertReportIsBounded(report: SubagentReport, maxChars: number): SubagentReport {
  if (report.summary.length > maxChars) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      `A subagent report may not exceed ${maxChars} characters; ` +
        "that is the child's transcript, not a summary.",
    );
  }
  return report;
}

/**
 * 已经派出去的那几个子运行。
 *
 * **可寻址**：同一个键只出一个，列得出来，取消得掉。没有这一层的话，
 * 「派出去」和「等它做完」就只能是同一次调用——父亲永远只能一个一个
 * 串着派，而它本来是可以同时派三个然后等第一个回来的。
 */
/**
 * The narrowing envelope a dispatch recorded. **Every axis a continuation may not widen**; tools live separately
 * (`SubagentHandle.tools`) because older rows already carried them.
 */
export interface SubagentEnvelope {
  readonly network: { readonly model: boolean; readonly web: boolean; readonly loopback?: boolean };
  readonly mode: string;
  readonly sandbox?: string;
  readonly askUserReferenceKinds?: readonly Readonly<{ kind: string; title: string }>[];
  /**
   * The memory recipe the child was dispatched with (plain data: `recall`, `write` and the read recipe). A continuation
   * without memory keeps exactly this; an explicit one may only narrow it. Absent on rows from before it was recorded:
   * read as no memory.
   */
  readonly memory?: SubagentMemoryRecipe;
  /**
   * The window settings the child was dispatched with. Not a permission: a continuation that gives none of its own keeps
   * these, so a history the first attempt could hold is held by the next one as well. Absent on rows from before it was recorded.
   */
  readonly context?: SubagentContextRecipe;
}

/** The plain-data part of a child's context settings. Instruction text is the App's to give each time. */
export type SubagentContextRecipe = Readonly<{
  windowTokens: number;
  compactAboveTokens: number;
  continueWhenCompactionFails?: false;
  keepTailRatio?: number;
  timeZone?: string;
  microCompaction?: Readonly<Partial<MicroCompactionLimits>>;
  /** Dispatched on a project the person trusted. A ceiling only: a continuation is trusted when the App says so again. */
  projectTrusted?: true;
}>;

/** A dispatched child's memory recipe, as recorded. A subagent never writes memory. */
export type SubagentMemoryRecipe = Readonly<{ recall: boolean; write: false }> & Readonly<Record<string, unknown>>;

export interface SubagentHandle {
  /** App reservation still held before the first dispatch. No child execution has been admitted. */
  readonly queued?: string;
  /** Initial registration interrupted before admission. It has no result to report or retry budget to charge. */
  readonly unstartedRun?: string;
  readonly authority?: SubagentAuthority;
  readonly ref: ExactRef<"subagent">;
  /**
   * 幂等键。**同一键只出一个。**
   *
   * 带上父亲那一段（`父键.子键`）：两个不同的父亲各自用 `step-1` 当
   * 子键是很正常的事，不带父亲的话它们会撞成同一个子运行，而第二个
   * 父亲拿回的是第一个父亲的孩子。
   */
  readonly key: string;
  /** 谁派的。父亲取消时按它找自己的孩子，**不牵连别人的**。 */
  readonly parent: string;
  /** 精确的父 Session。归属判断用它，不靠幂等键形状。 */
  readonly parentSession: ExactRef<"session">;
  /** 精确的父 Run。归属判断用它，不靠幂等键形状。 */
  readonly parentRun: ExactRef<"run">;
  /** A completed attempt still belongs to its archived predecessor until the next Run starts. */
  readonly runSession?: ExactRef<"session">;
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  /**
   * 哪个角色在干这活。没点名就是默认执行者，这里是 `undefined`。
   *
   * 派了三个不同角色出去的时候，**登记表得分得清谁是谁**——只有键和
   * 引用的话，外面看到的是三个长得一样的子运行。
   */
  readonly character?: ExactRef<"character">;
  /** The role selected from the inherited preset. Its local character id may change on restart. */
  readonly packRole?: Readonly<{ packId: string; role: string }>;
  /**
   * 这一次绑的已分配目录。没选就是沿用父根，这里没有。
   *
   * **给受信 App 精确回收来源**；模型侧事件和工具结果只带 `id`。
   */
  readonly workspace?: SubagentWorkspaceBinding;
  /** 求交之后的工具名单：续跑按它收窄，不比原来宽。旧行没有这一段，不能续跑。 */
  readonly tools?: readonly string[];
  /** 最新尝试使用的授权根；没有就是这一跑没有根。显式派发的目录归属仍在 workspace。 */
  readonly root?: ExactRef<"authorized-root">;
  /** 跑过的每一跑，第一项是派出那一次：续跑记成同一子任务的新尝试，旧结果不覆盖。 */
  readonly attempts?: readonly ExactRef<"run">[];
  /** 派出的那一刻冻住的收窄面（网络、模式、沙箱、引用题）；续跑每一维都不许更宽。旧行没有这一段。 */
  readonly envelope?: SubagentEnvelope;
  readonly state: SubagentState;
  readonly startedAtMs: number;
}

/** 一个子运行的活口：怎么等它、怎么掐它、怎么跟它说话。 */
export interface SubagentControls {
  /** Only dispatch/natural handback may issue this scope. */
  readonly authority?: () => SubagentAuthority;
  /** Trusted App input, separate from model peer steering. */
  readonly send?: (input: SubagentUserMessage, child: SubagentHandle) => Promise<SubagentInputReceipt>;
  /** 走到终态时给出这一次的结果。 */
  readonly settled: Promise<SubagentReport>;
  cancel(): Promise<void>;
  /**
   * 跟它说一句。
   *
   * **转向一律在下一个模型边界生效**——当轮已经冻住的东西一律不动，
   * 那是转向这件事的定义。`interrupt` 决定的是要不要把当轮那段话
   * 掐掉：`true` 是「别说了，听我的」，`false` 是「说完这段再看」。
   */
  steer(text: string, interrupt: boolean): void | Promise<void>;
}

export type WaitMode = "any" | "all";

/** 模型侧观察 / 控制绑的就是这一对：精确的父 Session 和父 Run。 */
export interface SubagentParentIdentity {
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
}

export interface WaitOutcome {
  /** 已经走到终态的那几个。 */
  readonly settled: readonly { readonly handle: SubagentHandle; readonly report: SubagentReport }[];
  /** 还在跑的那几个。**超时不是失败**，说清楚谁还没回来就行。 */
  readonly pending: readonly SubagentHandle[];
  /** 是不是等到超时才回来的。 */
  readonly timedOut: boolean;
}

function sameExact<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function ownedByParent(handle: SubagentHandle, parent: SubagentParentIdentity): boolean {
  return sameExact(handle.parentSession, parent.session) && sameExact(handle.parentRun, parent.run);
}

/**
 * 幂等查找用的是精确父身份 + 孩子自己的键，不是展示用的点号拼接串。
 *
 * `root.with.dots` + `child` 和 `root` + `with.dots.child` 展示键一样，
 * 但它们是两个父亲的两个孩子。
 */
function childKeyOf(displayKey: string, parentKey: string): string {
  const prefix = `${parentKey}.`;
  return displayKey.startsWith(prefix) ? displayKey.slice(prefix.length) : displayKey;
}

function identityKey(
  parentSession: ExactRef<"session">,
  parentRun: ExactRef<"run">,
  childKey?: string,
): string {
  return JSON.stringify([
    parentSession.id,
    parentSession.revision,
    parentRun.id,
    parentRun.revision,
    childKey,
  ]);
}

function requestedChildKey(input: {
  readonly key: string;
  readonly parent: string;
  readonly childKey?: string;
}): string {
  return input.childKey ?? childKeyOf(input.key, input.parent);
}

function handleIdentityKey(handle: SubagentHandle): string {
  return identityKey(handle.parentSession, handle.parentRun, childKeyOf(handle.key, handle.parent));
}

function isKnownTerminal(state: SubagentState): state is SubagentTerminalState {
  return state === "completed" || state === "failed" || state === "cancelled";
}

/** Immutable assignment facts only. No state projection or workspace occupancy side effects. */
export type SubagentLink = Pick<SubagentHandle, "ref" | "session" | "run" | "parentSession" | "parentRun" | "authority" | "attempts" | "character" | "workspace" | "queued" | "unstartedRun">;

export interface SubagentRegistry {
  /** The start barrier stays closed until removal of the reservation is durable. */
  setQueued(handle: SubagentHandle, reservation?: string): Promise<SubagentHandle>;
  assertReservation(handle: SubagentHandle): void;
  /**
   * 登记一个子运行。**同一父 Session/Run 下同一子键只出一个**——重复派出
   * 拿回的是同一个把手，而不是第二次执行。
   *
   * `key` 仍是给外面看的展示串；查找按精确父身份 + 孩子自己的键。
   * `make` 只在这个父亲下这个子键头一次出现时才跑。
   */
  claim(
    input: {
      readonly key: string;
      readonly parent: string;
      readonly parentSession: ExactRef<"session">;
      readonly parentRun: ExactRef<"run">;
      /**
       * 孩子请求里的幂等键。不给就从展示键里按我们自己写下的
       * `父键.子键` 还原——查找仍以父 Session/Run 为准，不靠猜前缀授权。
       */
      readonly childKey?: string;
      /**
       * 持久 Session 才落盘。临时 Session **不承诺恢复**，写下去也读不回来。
       */
      readonly durable?: boolean;
      /**
       * 这一次选出的目录绑定。同一父 Session/Run+子键换绑定是冲突；
       * 已分配根被另一个活跃孩子占着则当场拒，不进 make。
       */
      readonly workspace?: SubagentWorkspaceBinding;
      /** 求交之后的工具名单，随这一条登记落下；续跑按它收窄。 */
      readonly tools?: readonly string[];
      /** 它工作的目录根；不给就是没有根。续跑按它起。 */
      readonly root?: ExactRef<"authorized-root">;
      /** 派出时冻住的收窄面；续跑按它求交。 */
      readonly envelope?: SubagentEnvelope;
    },
    make: () => Promise<{
      readonly session: ExactRef<"session">;
      readonly run: ExactRef<"run">;
      /** 冻成功的那份角色。**绑定失败根本走不到这里**，所以它是准的。 */
      readonly character?: ExactRef<"character">;
      readonly packRole?: SubagentHandle["packRole"];
      readonly controls: SubagentControls;
    }>,
  ): Promise<SubagentHandle>;
  /**
   * 这个父亲下这个子键是不是已经有了、或者正在建。
   *
   * `key` 是孩子自己的幂等键，不是展示用的点号拼接串。
   * 查已存在对象**不得先占名额**：同键重试在已经顶到深度 / 并发上限时
   * 仍应拿回同一个孩子。
   */
  known(input: {
    readonly key: string;
    readonly parentSession: ExactRef<"session">;
    readonly parentRun: ExactRef<"run">;
  }): boolean;
  /**
   * 把一条从 Host 事实恢复出来的关系装回去。**不跑 make、不占并发名额。**
   */
  restore(input: {
    readonly uncertainAtEnd?: readonly string[];
    readonly handle: SubagentHandle;
    readonly report?: SubagentReport;
    readonly live?: boolean;
  }): void;
  /** Fill the missing terminal report of an exact recovered attempt; never replace a live/newer attempt or its authority. */
  recoverTerminal(handle: SubagentHandle, report: SubagentReport): boolean;
  /** 关系 / 终态该落的都落下。关机时等它。 */
  flush(): Promise<void>;
  trackSettlement(work: Promise<void>): void;
  hasRunningChild(parentRun: string): boolean;
  /** A child has its own session. A supplied run must be its current attempt. */
  linkForSession(session: string, run?: string): SubagentLink | undefined;
  links(): readonly SubagentLink[];
  list(): readonly SubagentHandle[];
  get(ref: ExactRef<"subagent">): SubagentHandle | undefined;
  /** Subscribe to subagent lifecycle transitions (started, continued, settled, reconcile-required). */
  subscribe(listener: SubagentListener): () => void;
  /**
   * 续跑：**记成同一子任务的新尝试**。
   *
   * 只改登记表这一条：状态回到 running、`run` 指到最新那一跑、`attempts`
   * 追加一项。旧的 Run 与它的结果原样留着——续跑不是覆盖。
   */
  claimContinuation(ref: ExactRef<"subagent">): () => void;
  prepareAttempt(ref: ExactRef<"subagent">, run: ExactRef<"run">, controls: SubagentControls, renewedRoot?: ExactRef<"authorized-root">, roleRef?: ExactRef<"character">): AttemptRegistration;
  /** 续跑那一跑走到终态：记下这一次的结果，登记表回到终态。 */
  recordContinuationEnd(ref: ExactRef<"subagent">, run: ExactRef<"run">, report: SubagentReport, authority?: SubagentAuthority): SubagentHandle | undefined;
  /**
   * 子任务在板上那一步挪到了新的一代（续跑重开或交还、起跑被拒后交还，113-7 G2）：记下它现在的位置，
   * 下一次核权威看的是这一代。只改这一项，不动状态和尝试。
   */
  recordAuthority(ref: ExactRef<"subagent">, authority: SubagentAuthority): void;
  /**
   * 这一个的结果。**走到终态才给**，已经结束的立刻就给。
   *
   * 和 `wait` 的分工：那一个等的是一批（任意一个 / 全部），要一个
   * 超时值；这一个等的是**点名的那一个**，无限等。重复派出要拿的
   * 正是「同一个键那个孩子」的结果——按批次等答不了这件事。
   *
   * 认不出这个引用就是 `undefined`：**不编一个永远不给结果的等待**。
   */
  settledOf(ref: ExactRef<"subagent">): Promise<SubagentReport> | undefined;
  /** Snapshot of a settled attempt, independent of current effect state. */
  uncertainAtEnd(ref: ExactRef<"subagent">, run: ExactRef<"run">): boolean;
  /** 已经到手的回报。还没到终态就是 `undefined`——**不编一个**。 */
  reportOf(ref: ExactRef<"subagent">): SubagentReport | undefined;
  send(target: SubagentTarget, input: SubagentUserMessage): Promise<SubagentInputReceipt>;
  cancel(ref: ExactRef<"subagent">): Promise<void>;
  /**
   * 父亲取消了，**传给还没走到终态的孩子**。
   *
   * 不传的话，父亲那边显示已取消，而几个子进程还在改文件、还在花钱。
   *
   * 点名父 Session/Run 就只掐它自己派出的直接孩子——**别人的不牵连**。
   * 不点名是掐全部，那是 Runtime 关门时的用法。
   */
  cancelAll(parent?: SubagentParentIdentity, keep?: ReadonlySet<string>): Promise<void>;
  steer(
    ref: ExactRef<"subagent">,
    text: string,
    when: "now" | "next",
    parent?: SubagentParentIdentity,
    maxChars?: number,
  ): Promise<{ readonly truncated: boolean }>;
  /**
   * 等其中任意一个、或者全部。
   *
   * `timeoutMs` 为 0 就是**立刻看一眼**：谁回来了、谁还在跑，马上给答案。
   *
   * 给了 `parent` 就是模型侧：省略 refs 只等这个父 Run 自己的直接孩子；
   * 显式 refs 里有不认识的或别人的，整次 `SUBAGENT_NOT_FOUND`，不读摘要。
   */
  wait(input: {
    readonly refs?: readonly ExactRef<"subagent">[];
    readonly mode: WaitMode;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
    readonly parent?: SubagentParentIdentity;
  }): Promise<WaitOutcome>;
  /**
   * 按当前对账判定刷新把手投影和目录占用。装配根在 Effect 核销后调用。
   * 不暴露给 App。
   */
  refreshCurrentProjection(): void;
  /** Current Effect facts plus reliable terminal reports across the owned tree. Internal composition only. */
  prepareHandoff(from: string, to: ExactRef<"session">, moved: Parameters<typeof withSuccessor>[3]): Promise<{
    readonly rows: readonly ReturnType<typeof subagentRow>[];
    assertCurrent(): void;
    apply(): void;
  }>;
  hasUnfinishedChild(parentSession: string, options?: { readonly checkWritesSeparately: true }): boolean;
  requiresReconciliation(sessionId: string): boolean;
}

interface Entry {
  withdrawal?: Promise<void> | "unconfirmed";
  uncertainAtEnd?: Set<string>;
  handle: SubagentHandle;
  controls: SubagentControls;
  report: SubagentReport | undefined;
  live: boolean;
  durable: boolean;
  /** 起始提交失败之后，终态不得再写盘。 */
  abandoned: boolean;
  registered: boolean;
  persistTail: Promise<void>;
}


function sameWorkspaceBinding(
  left: SubagentHandle["workspace"],
  right: SubagentWorkspaceBinding | undefined,
): boolean {
  if (left === undefined && right === undefined) {
    return true;
  }
  if (left === undefined || right === undefined) {
    return false;
  }
  return (
    left.id === right.id &&
    left.rootRef.id === right.rootRef.id &&
    left.rootRef.revision === right.rootRef.revision
  );
}

function rootIdentity(rootRef: ExactRef<"authorized-root">): string {
  return rootRef.id;
}

/**
 * Effective live workspace root binding for occupation tracking: keeps `handle.workspace`
 * as the immutable original dispatch binding while tracking any renewed live `handle.root`.
 */
function liveWorkspaceBinding(handle: SubagentHandle): SubagentWorkspaceBinding | undefined {
  if (handle.workspace === undefined) return undefined;
  const rootRef = handle.root ?? handle.workspace.rootRef;
  return rootRef.id === handle.workspace.rootRef.id ? handle.workspace : { ...handle.workspace, rootRef };
}

/**
 * 这个孩子只读：派出时冻住的沙箱是 `read-only`（只读分叉、只读根）。同根可以和别的只读孩子共享。
 *
 * 这把锁只管 **SDK 工作区里的写**：`read-only` 沙箱下改文件与跑命令的工具不给（`agent/core/modes.ts`
 * 的 `mayMutateFiles` / `mayRunCommands`），所以按沙箱判就够，不再逐个看工具的效果种类——登记表只拿到工具名，
 * 种类归工具模块，而沙箱是 Host 最终执行的那一档。App 自带执行器或 MCP 在工作区之外写的东西，从来不归这把锁管。
 */
function readsOnly(envelope: SubagentEnvelope | undefined): boolean {
  return envelope?.sandbox === "read-only";
}

export function createSubagentRegistry(input: {
  readonly newId: () => string;
  /**
   * 现在几点。**走 Host 的钟**——域代码不直取系统时钟，那是一台机器
   * 上的另一个事实。异步是因为读钟本来就是异步的。
   */
  readonly now: () => Promise<number>;
  /**
   * 睡到时候。装配根给，好让测试换掉它。`wait` 只在超时上睡一次（传的是整段 `timeoutMs`），有人走到终态由登记表自己的
   * 事件叫醒；叫醒之后 `signal` 中止，那一觉的定时器要收掉。中止时 resolve 或 reject 都行。只收一个参数的旧实现照样可用，
   * 但它拿到的是整段 `timeoutMs`、收不掉：定时器会一直挂到时候。中止之前就 reject 的，`wait` 照实抛出那个错。
   */
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** 不给就是不落盘——那时它和以前一样是个纯内存表。 */
  readonly depthOf?: (session: string) => number | undefined;
  readonly store?: SubagentRowStore;
  /** 落盘失败时叫一声。**不吞**——吞了就等于重启后登记表是空的，没人知道。 */
  readonly onPersistFailure?: (error: unknown) => void;
  /** Read once per projection. "any" means a write cannot be attributed reliably. */
  readonly unknownWriteSessions?: () => ReadonlySet<string> | "any";
  /**
   * 登记表之外的会话树边（模型经 `session-create` / `session-fork` 建出的会话挂在建它的会话底下）。投影「子树里有没有
   * 未知写」和板上那条路用同一份边：不给就只认派出边。
   */
  readonly treeEdges?: () => readonly SessionTreeEdge[];
}): SubagentRegistry {
  /** 父 Session/Run + 子键 → 那一条。**同一父亲下同一子键只出一个**靠它。 */
  const byParent = new Map<string, Map<string, Entry>>();
  const bySession = new Map<string, Entry>();
  const byRef = new Map<string, Entry>();
  /** 同一个父亲下同一个子键正在建的那一次。并发两笔不能各建一个。 */
  const claiming = new Map<string, Promise<SubagentHandle>>();
  /**
   * 已分配根 → 占着它的那几个孩子身份，以及各自是不是只读（读写锁）。
   *
   * **只读的孩子同根共享，写的独占**：两个只读孩子可以同时在一个根上看；有一个会写的，别的都进不来，它也进不了别人
   * 占着的根。**先预占再 await make**：两个请求交错时只有能共存的那几个真正进子 Run。键是真实 root id，不是展示 id 或幂等前缀。
   */
  const occupied = new Map<string, Map<string, boolean>>();
  const { queueSave, trackSettlement, flush } = createSubagentPersistence(input);
  const events = createSubagentEventBus();
  /*
   * 登记表里的事实变了、却没有公开事件可发的那几处（派出落盘失败撤回刚放进去的一条、续跑落盘失败回滚）：只叫醒正在
   * `wait` 的人，让它重看一眼，不漏醒。
   */
  const waiters = new Set<() => void>();
  const nudgeWaiters = (): void => {
    for (const wake of [...waiters]) wake();
  };

  const releaseOccupied = (workspace: SubagentWorkspaceBinding | undefined, owner: string): void => {
    if (workspace === undefined) {
      return;
    }
    const id = rootIdentity(workspace.rootRef);
    const holders = occupied.get(id);
    if (holders?.delete(owner) === true && holders.size === 0) {
      occupied.delete(id);
    }
  };

  // Rebuild from the current ledger on demand. A result never survives a reconciliation,
  // handoff or fresh dispatch. Propagating up parent links visits each affected edge once.
  const projection = () => {
    const writes = input.unknownWriteSessions?.();
    const pending = new Set<string>(writes === "any" ? [] : writes);
    const running = new Set<string>();
    for (const { handle, live, report } of byRef.values()) {
      if (!report) (live ? running : pending).add(handle.session.id);
    }
    if (pending.size || running.size) {
      const parents = new Map<string, string[]>();
      const add = ({ session, parentSession }: SessionTreeEdge) => {
        const existing = parents.get(session.id);
        if (existing) existing.push(parentSession.id);
        else parents.set(session.id, [parentSession.id]);
      };
      for (const entry of byRef.values()) add(entry.handle);
      for (const edge of input.treeEdges?.() ?? []) add(edge);
      // Set iterators include newly added ancestors and terminate even for cyclic input.
      for (const marked of [pending, running]) {
        for (const id of marked) for (const parent of parents.get(id) ?? []) marked.add(parent);
      }
    }
    const needsReconciliation = (session: string) => writes === "any" || pending.has(session);
    const stateOf = (entry: Entry): SubagentState => {
      if (entry.live && !entry.report) return "running";
      if (!entry.report || needsReconciliation(entry.handle.session.id)) return "reconcile-required";
      return entry.report.state;
    };
    const holdsRoot = (entry: Entry) => {
      const session = entry.handle.session.id;
      return running.has(session) || needsReconciliation(session);
    };
    return { needsReconciliation, stateOf, holdsRoot };
  };

  const occupyRoot = (workspace: SubagentWorkspaceBinding | undefined, owner: string, shared = false): void => {
    if (workspace === undefined) {
      return;
    }
    const id = rootIdentity(workspace.rootRef);
    const occupiedBy = (): never => {
      throw createPrologueError(
        "SUBAGENT_ROOT_OCCUPIED",
        shared
          ? "That authorized root is already used by a running subagent that writes to it."
          : "That authorized root is already used by another running subagent.",
      );
    };
    for (const [holder, holderShared] of occupied.get(id) ?? []) {
      if (holder !== owner && !(shared && holderShared)) occupiedBy();
    }
    let current: ReturnType<typeof projection> | undefined;
    for (const entry of byRef.values()) {
      const held = liveWorkspaceBinding(entry.handle);
      if (
        held !== undefined &&
        rootIdentity(held.rootRef) === id &&
        (current ??= projection()).holdsRoot(entry) &&
        handleIdentityKey(entry.handle) !== owner &&
        !(shared && readsOnly(entry.handle.envelope))
      ) {
        occupiedBy();
      }
    }
    const holders = occupied.get(id) ?? new Map<string, boolean>();
    holders.set(owner, shared);
    occupied.set(id, holders);
  };

  const applyProjectedHandle = (entry: Entry, batch?: ReturnType<typeof projection>): SubagentHandle => {
    if (entry.live && !entry.report && entry.handle.state === "running") return entry.handle;
    const current = batch ?? projection();
    const prevState = entry.handle.state;
    const state = current.stateOf(entry);
    if (prevState !== state) {
      entry.handle = Object.freeze({ ...entry.handle, state });
      if (state === "reconcile-required" && entry.registered && !entry.abandoned) {
        events.emit({ type: "reconcile-required", handle: entry.handle });
      }
    }
    const owner = handleIdentityKey(entry.handle);
    const liveWorkspace = liveWorkspaceBinding(entry.handle);
    if (isKnownTerminal(state) && !current.holdsRoot(entry)) {
      releaseOccupied(liveWorkspace, owner);
    } else if (state === "reconcile-required" && liveWorkspace !== undefined) {
      const id = rootIdentity(liveWorkspace.rootRef);
      if (!occupied.has(id)) {
        occupied.set(id, new Map([[owner, readsOnly(entry.handle.envelope)]]));
      }
    }
    return entry.handle;
  };

  const refreshCurrentProjection = (): void => {
    if (!byRef.size) return;
    const current = projection();
    for (const entry of byRef.values()) applyProjectedHandle(entry, current);
  };

  const settle = (entry: Entry, report: SubagentReport): void => {
    if (entry.handle.queued) {
      const { queued: _reservation, ...current } = entry.handle;
      entry.handle = snapshotSubagentHandle(current);
    }
    recordReport(entry, report);
    refreshCurrentProjection();
    if (entry.registered && !entry.abandoned) events.emit({ type: "settled", handle: entry.handle, report });
  };
  const detach = (handle: SubagentHandle): void => {
    const id = identityKey(handle.parentSession, handle.parentRun);
    const group = byParent.get(id);
    group?.delete(childKeyOf(handle.key, handle.parent));
    if (!group?.size) byParent.delete(id);
  };
  const bind = (entry: Entry): void => {
    const { parentSession, parentRun, key, parent } = entry.handle;
    const id = identityKey(parentSession, parentRun);
    const group = byParent.get(id) ?? new Map<string, Entry>();
    group.set(childKeyOf(key, parent), entry);
    byParent.set(id, group);
    byRef.set(entry.handle.ref.id, entry);
    bySession.set(entry.handle.session.id, entry);
  };

  return {
    ...attemptRecorder({ byRef, depthOf: input.depthOf, save: async (entry: Entry) => { if (entry.durable && !entry.abandoned) await queueSave(entry); }, refresh: refreshCurrentProjection, ownerOf: handleIdentityKey, occupyRoot, releaseOccupied, emit: events.emit, rolledBack: nudgeWaiters }),
    assertReservation(handle) {
      const entry = byRef.get(handle.ref.id);
      if (!entry || entry.withdrawal || !handle.queued || entry.handle.queued !== handle.queued
        || entry.handle.run.id !== handle.run.id || applyProjectedHandle(entry).state !== "failed") {
        throw createPrologueError("SUBAGENT_NOT_RUNNING", "The reservation was withdrawn.");
      }
    },
    async setQueued(handle, reservation) {
      const entry = byRef.get(handle.ref.id);
      if (!entry || !entry.live || entry.abandoned || entry.report || entry.handle.run.id !== handle.run.id
        || entry.handle.queued !== handle.queued || (reservation !== undefined && (!reservation || reservation.length > 200))) {
        throw createPrologueError("SUBAGENT_NOT_RUNNING", "That dispatch is no longer waiting for admission.");
      }
      const { queued: _reservation, ...current } = entry.handle;
      const next = snapshotSubagentHandle({ ...current, ...(reservation && { queued: reservation }) });
      entry.handle = next;
      if (entry.durable) await queueSave(entry);
      if (!entry.live || entry.report || entry.handle !== next) {
        throw createPrologueError("SUBAGENT_NOT_RUNNING", "The child changed while reserving its dispatch.");
      }
      events.emit({ type: "admission", handle: next });
      return next;
    },
    subscribe: events.subscribe,
    known(input): boolean {
      const scoped = identityKey(input.parentSession, input.parentRun, input.key);
      return claiming.has(scoped) || byParent.get(identityKey(input.parentSession, input.parentRun))?.has(input.key) === true;
    },

    restore({ handle, report, uncertainAtEnd, live = false }): void {
      const frozen = snapshotSubagentHandle(handle);
      const entry: Entry = {
        handle: frozen,
        ...(uncertainAtEnd?.length && { uncertainAtEnd: new Set(uncertainAtEnd) }),
        controls: recoveredControls(report),
        report,
        live,
        durable: true,
        abandoned: false,
        registered: true,
        persistTail: Promise.resolve(),
      };
      // Project only after all recovered relationships have been bound.
      bind(entry);
    },

    recoverTerminal(handle, report): boolean {
      const entry = byRef.get(handle.ref.id);
      if (!entry || entry.live || entry.report || !sameSubagentAttempt(entry.handle, handle)) return false;
      entry.handle = snapshotSubagentHandle({ ...entry.handle, state: report.state });
      entry.controls = recoveredControls(report);
      settle(entry, report);
      return true;
    },

    trackSettlement,
    flush,

    async claim(
      { key, parent, parentSession, parentRun, childKey, durable, workspace, tools, root, envelope },
      make,
    ): Promise<SubagentHandle> {
      const keyWithinParent = requestedChildKey({ key, parent, ...(childKey === undefined ? {} : { childKey }) });
      const scoped = identityKey(parentSession, parentRun, keyWithinParent);
      const held = byParent.get(identityKey(parentSession, parentRun))?.get(keyWithinParent);
      if (held !== undefined) {
        if (!sameWorkspaceBinding(held.handle.workspace, workspace)) {
          throw createPrologueError(
            "RUNTIME_IDEMPOTENCY_CONFLICT",
            "That subagent key is already bound to a different workspace.",
          );
        }
        return applyProjectedHandle(held);
      }
      /*
       * **同一个父亲下同一个子键并发两笔也只建一个。**
       *
       * `make` 里有 `await`，所以「查过没有」和「登记进去」之间有空档；
       * 两笔同时进来会各建一个子运行，而幂等键说的正是不许这样。
       * 展示键撞车的两个父亲不共用这一次。
       */
      const building = claiming.get(scoped);
      if (building !== undefined) {
        return building.then((handle) => {
          if (!sameWorkspaceBinding(handle.workspace, workspace)) {
            throw createPrologueError(
              "RUNTIME_IDEMPOTENCY_CONFLICT",
              "That subagent key is already bound to a different workspace.",
            );
          }
          return handle;
        });
      }
      let resolveStarted: (handle: SubagentHandle) => void = () => undefined;
      let rejectStarted: (error: unknown) => void = () => undefined;
      const started = new Promise<SubagentHandle>((resolve, reject) => {
        resolveStarted = resolve;
        rejectStarted = reject;
      });
      void started.catch(() => undefined);
      claiming.set(scoped, started);
      let occupiedHere = false;
      try {
        /*
         * **先预占再 await。** 占位按真实 root id，两个别名同一个根
         * 也绕不过。失败、取消、重复派出都要在这条路径上把占位还回去。
         */
        occupyRoot(workspace, scoped, readsOnly(envelope));
        occupiedHere = workspace !== undefined;
        const made = await make();
        const startedAtMs = await input.now();
        const persist = durable === true && input.store !== undefined;
        const boundWorkspace =
          workspace === undefined
            ? undefined
            : Object.freeze({
                id: workspace.id,
                rootRef: Object.freeze({
                  kind: "authorized-root" as const,
                  id: workspace.rootRef.id,
                  revision: workspace.rootRef.revision,
                }) as ExactRef<"authorized-root">,
              });
        const entry: Entry = {
          handle: snapshotSubagentHandle({
            ref: mintRef("subagent", input.newId()),
            key,
            parent,
            parentSession,
            parentRun,
            session: made.session,
            run: made.run,
            ...(made.packRole && { packRole: made.packRole }),
            ...(made.character === undefined ? {} : { character: made.character }),
            ...(made.controls.authority === undefined ? {} : { authority: made.controls.authority() }),
            ...(boundWorkspace === undefined ? {} : { workspace: boundWorkspace }),
            ...(tools === undefined ? {} : { tools: Object.freeze([...tools]) }),
            ...(root === undefined ? {} : { root: Object.freeze({ ...root }) }),
            ...(envelope === undefined ? {} : { envelope: Object.freeze({ ...envelope, network: { ...envelope.network } }) }),
            attempts: Object.freeze([made.run]),
            state: "running" as const,
            startedAtMs: startedAtMs,
          }),
          controls: made.controls,
          report: undefined,
          live: true,
          durable: persist,
          abandoned: false,
          registered: false,
          persistTail: Promise.resolve(),
        };
        const initialHandle = entry.handle;
        const wrapped: SubagentControls = {
          settled: made.controls.settled.then(async (report) => {
            if (entry.controls === wrapped) {
              entry.live = false;
              if (made.controls.authority !== undefined) entry.handle = snapshotSubagentHandle({ ...entry.handle, authority: made.controls.authority() });
              settle(entry, report);
              if (entry.durable && !entry.abandoned) {
                try {
                  await queueSave(entry);
                } catch {
                  // 终态已经在登记表里；落盘失败走 onPersistFailure，不把一次成功的孩子改写成失败。
                }
              }
            }
            return report;
          }),
          cancel: () => made.controls.cancel(),
          steer: (text, interrupt) => made.controls.steer(text, interrupt),
          ...(made.controls.send === undefined ? {} : { send: made.controls.send }),
        };
        void wrapped.settled.catch(() => undefined);
        entry.controls = wrapped;
        bind(entry);
        if (persist) {
          try {
            await queueSave(entry);
          } catch (error) {
            entry.abandoned = true;
            entry.durable = false;
            detach(entry.handle);
            bySession.delete(entry.handle.session.id);
            byRef.delete(entry.handle.ref.id);
            releaseOccupied(boundWorkspace, scoped);
            occupiedHere = false;
            nudgeWaiters();
            await made.controls.cancel().catch(() => undefined);
            throw error;
          }
        }
        entry.registered = true;
        events.emit({ type: "started", handle: initialHandle });
        if (entry.report !== undefined) events.emit({ type: "settled", handle: entry.handle, report: entry.report });
        if (entry.handle.state === "reconcile-required") events.emit({ type: "reconcile-required", handle: entry.handle });
        resolveStarted(entry.handle);
        return entry.handle;
      } catch (error) {
        if (occupiedHere) {
          releaseOccupied(workspace, scoped);
        }
        rejectStarted(error);
        throw error;
      } finally {
        claiming.delete(scoped);
      }
    },

    refreshCurrentProjection,
    async prepareHandoff(from, to, moved) {
      const changed = [...byRef.values()].filter(({ handle }) => handle.parentSession.id === from || handle.session.id === from)
        .map(entry => ({
          entry, previous: entry.handle, next: withSuccessor(entry.handle, from, to, moved), pending: entry.persistTail,
        }));
      await Promise.all(changed.map(one => one.pending));
      const assertCurrent = () => {
        for (const { entry, previous, pending } of changed) {
          if (entry.handle !== previous || pending !== entry.persistTail || entry.withdrawal || entry.handle.queued || !entry.report || entry.abandoned) {
            throw createPrologueError("SESSION_HANDOFF_BUSY", "A child changed during handoff. Let it settle before retrying.");
          }
        }
      };
      assertCurrent();
      return {
        rows: changed.flatMap(({ entry, next }) => entry.durable ? [subagentRow(next, entry.report, entry.uncertainAtEnd, input.depthOf?.(entry.handle.session.id))] : []),
        assertCurrent,
        apply() {
          for (const { entry, previous, next } of changed) {
            detach(previous);
            if (previous.session.id !== next.session.id) bySession.delete(previous.session.id);
            entry.handle = next;
            bind(entry);
          }
        },
      };
    },
    hasRunningChild(parentRun) {
      for (const entry of byRef.values()) {
        if (entry.live && !entry.report && entry.handle.parentRun.id === parentRun) return true;
      }
      return false;
    },
    hasUnfinishedChild(parentSession, options) {
      const current = options?.checkWritesSeparately ? undefined : projection();
      for (const entry of byRef.values()) {
        if (entry.handle.parentSession.id !== parentSession) continue;
        if (entry.handle.queued || entry.withdrawal || !entry.report || current?.needsReconciliation(entry.handle.session.id)) return true;
      }
      return false;
    },
    requiresReconciliation: session => projection().needsReconciliation(session),

    links: () => Array.from(byRef.values(), entry => entry.handle),

    linkForSession(session, run) {
      const handle = bySession.get(session)?.handle;
      return run === undefined || handle?.run.id === run ? handle : undefined;
    },

    list(): readonly SubagentHandle[] {
      refreshCurrentProjection();
      return Object.freeze([...byRef.values()].map((one) => one.handle));
    },

    get(ref): SubagentHandle | undefined {
      const held = byRef.get(ref.id);
      if (held === undefined) {
        return undefined;
      }
      return applyProjectedHandle(held);
    },

    settledOf(ref): Promise<SubagentReport> | undefined {
      const held = byRef.get(ref.id);
      if (held === undefined) {
        return undefined;
      }
      if (!held.live && held.report === undefined) {
        return undefined;
      }
      return held.controls.settled;
    },

    uncertainAtEnd(ref, run) {
      return byRef.get(ref.id)?.uncertainAtEnd?.has(run.id) === true;
    },

    reportOf(ref): SubagentReport | undefined {
      return byRef.get(ref.id)?.report;
    },

    async send(target, message) {
      const child = requireSubagentTarget({ get: ref => byRef.get(ref.id)?.handle }, target);
      const held = byRef.get(child.ref.id)!;
      applyProjectedHandle(held);
      if (!held.registered || !held.live || held.handle.state !== "running" || held.controls.send === undefined) {
        throw createPrologueError("SUBAGENT_NOT_RUNNING", "This child has no current live input control; nothing was sent.");
      }
      return held.controls.send(message, child);
    },

    async cancel(ref): Promise<void> {
      const held = byRef.get(ref.id);
      if (held === undefined) {
        return;
      }
      applyProjectedHandle(held);
      if (!held.live && held.handle.queued) {
        if (held.withdrawal && held.withdrawal !== "unconfirmed") return held.withdrawal;
        const { queued: _reservation, ...current } = held.handle;
        const handle = snapshotSubagentHandle({ ...current, unstartedRun: current.run.id, state: "cancelled" });
        const report: SubagentReport = { sessionRef: current.session, terminal: true, state: "cancelled", refs: [], summary: "Cancelled before dispatch." };
        // Do not advertise a withdrawal until storage confirms it. A failed acknowledgement fences
        // admission and is retried against the same row by an explicit second cancellation.
        held.withdrawal = (held.durable ? queueSave(held, { handle, report }) : Promise.resolve()).then(() => {
          held.handle = handle;
          held.controls = recoveredControls(report);
          delete held.withdrawal;
          settle(held, report);
        }, (error: unknown) => { held.withdrawal = "unconfirmed"; throw error; });
        return held.withdrawal;
      }
      if (held.report !== undefined || (!held.live && isKnownTerminal(held.handle.state))) {
        return;
      }
      if (!held.live) {
        throw createPrologueError(
          "SUBAGENT_NOT_RUNNING",
          "That recovered subagent has no live control; cancel cannot reach a remote action.",
        );
      }
      await held.controls.cancel();
    },

    async cancelAll(parent, keep): Promise<void> {
      await Promise.allSettled(
        [...byRef.values()]
          .filter((one) => one.live && one.report === undefined)
          .filter((one) => parent === undefined || (ownedByParent(one.handle, parent) && !keep?.has(one.handle.ref.id)))
          .map((one) => one.controls.cancel()),
      );
    },

    steer(ref, text, when, parent, maxChars = Infinity) {
      const held = byRef.get(ref.id);
      return steerRegisteredSubagent({
        entry: held?.registered ? held : undefined,
        owned: held !== undefined && (parent === undefined || ownedByParent(held.handle, parent)),
        refresh: () => { if (held !== undefined) applyProjectedHandle(held); },
        text,
        when,
        maxChars,
      });
    },

    async wait({ refs, mode, timeoutMs, parent, signal }): Promise<WaitOutcome> {
      const active = () => {
        if (signal?.aborted) throw createPrologueError("CANCELLED", "Waiting stopped. No child was cancelled.");
      };
      const time = async () => {
        try { return await awaitWhileActive(input.now(), signal); }
        finally { active(); }
      };
      const owner = parent && identityKey(parent.session, parent.run);
      const chosen = (): Entry[] => {
        active();
        const held = refs !== undefined ? refs.map(ref => {
          const entry = byRef.get(ref.id);
          if (!entry || !sameExact(entry.handle.ref, ref) || (parent && !ownedByParent(entry.handle, parent))) {
            throw createPrologueError("SUBAGENT_NOT_FOUND", "There is no subagent by that reference.");
          }
          return entry;
        }) : owner === undefined ? [...byRef.values()] : Array.from(byParent.get(owner)?.values() ?? []);
        if (held.some(entry => !entry.live && !entry.report)) {
          throw createPrologueError("SUBAGENT_NOT_RUNNING", "That recovered subagent has no live control; waiting cannot invent a terminal report.");
        }
        return held;
      };
      const enough = (held: Entry[]): boolean => !held.length ||
        (mode === "any" ? held.some(one => one.report) : held.every(one => one.report));
      const answer = (held: Entry[], timedOut: boolean): WaitOutcome => {
        const settled = held.filter(one => one.report !== undefined);
        if (settled.length) {
          const batch = projection();
          for (const entry of settled) applyProjectedHandle(entry, batch);
        }
        active();
        return Object.freeze({
          settled: Object.freeze(settled.map(one => Object.freeze({ handle: one.handle, report: one.report! }))),
          pending: Object.freeze(held.filter(one => !one.report).map(one => one.handle)),
          timedOut,
        });
      };
      // A model asking after an admitted-but-unstarted child needs its queue state now.
      // The app owns capacity. A parked parent cannot make the child runnable by waiting.
      const queued = (held: Entry[]) => !!parent && held.some(entry => !entry.report && entry.handle.queued);
      const initial = chosen();
      if (queued(initial)) return answer(initial, false);
      if (timeoutMs <= 0 || enough(initial)) return answer(initial, !enough(initial));

      const deadline = (await time()) + timeoutMs;
      let changed = false;
      let wake: () => void = () => undefined;
      const onChange = (): void => {
        changed = true;
        wake();
      };
      const unsubscribe = events.subscribe(onChange);
      waiters.add(onChange);
      signal?.addEventListener("abort", onChange, { once: true });
      const stop = new AbortController();
      let timeUp = false;
      let sleepFailed: { readonly error: unknown } | undefined;
      // Subscribe once per timer, even if many unrelated children change while it runs.
      const arm = (ms: number): void => {
        void input.sleep(ms, stop.signal).then(
          () => { timeUp = true; onChange(); },
          (error: unknown) => { if (!stop.signal.aborted) { sleepFailed = { error }; onChange(); } },
        );
      };
      try {
        active();
        arm(timeoutMs);
        for (;;) {
          changed = false;
          const held = chosen();
          if (queued(held) || enough(held)) return answer(held, false);
          const left = deadline - (await time());
          if (left <= 0) {
            const last = chosen();
            return answer(last, !enough(last));
          }
          if (sleepFailed) throw sleepFailed.error;
          if (timeUp) {
            timeUp = false;
            arm(left);
          }
          if (!changed) await new Promise<void>(resolve => { wake = resolve; });
        }
      } finally {
        unsubscribe();
        waiters.delete(onChange);
        signal?.removeEventListener("abort", onChange);
        stop.abort();
      }
    },
  };
}
