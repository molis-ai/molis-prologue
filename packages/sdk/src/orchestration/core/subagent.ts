import {
  createPrologueError,
  mintRef,
  type ExactRef,
  type PrologueErrorCode,
} from "../../kernel/core/index.js";
import type { ContextInheritance } from "../../session/core/index.js";
import {
  SUBAGENT_ROW_SHAPE,
  SUBAGENT_ROW_VERSION,
  type StoredSubagent,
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
  readonly network: { readonly model: boolean; readonly web: boolean };
}

export interface SubagentRequest {
  /** 幂等键。**同一键同一请求只产生一个子运行。** */
  readonly idempotencyKey: string;
  readonly instruction: string;
  /** 想要的工具。**求交之后可能更少**，多要不会多给。 */
  readonly tools: readonly string[];
  /**
   * 让哪个角色去干。不给就是默认执行者。
   *
   * **档案只提供默认包，不是权限来源**：它在求交之后再收一次，
   * 声明了父亲没有的工具只会被收窄——而 `tools` 里明确要父亲没有的
   * 是派出失败。前者是一份能复用的档案在这个场景被收紧，后者是模型
   * 这一次的假设错了，得让它知道。
   */
  readonly characterRef?: ExactRef<"character">;
  readonly network?: { readonly model?: boolean; readonly web?: boolean };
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
  /**
   * The step the subagent takes on: a ready step under the step the dispatching run is bound to. It passes to the
   * subagent's session before it starts, so only it reports on it while it runs; whatever it leaves unfinished passes
   * back to the dispatching session when it ends. Omitted: a new step under the dispatching run's own is added for it.
   */
  readonly node?: string;
}

/** 受信 App 回收来源用的那一份：展示 id 加真实根引用。 */
export interface SubagentWorkspaceBinding {
  readonly id: string;
  readonly rootRef: ExactRef<"authorized-root">;
}

export interface SubagentLimits {
  /** 派出深度上限。**递归会把机器打满**，所以超限稳定失败。 */
  readonly maxDepth: number;
  /** 同时进行的子运行上限。一批最多 8 个。 */
  readonly maxConcurrent: number;
}

export const DEFAULT_SUBAGENT_LIMITS: SubagentLimits = { maxDepth: 3, maxConcurrent: 8 };

/**
 * 已经走完的那三种。
 *
 * 单独拿出来是因为**回报只在终态产生**：一份 `state` 是 `running` 的
 * 回报没有意义，而类型比现实宽的时候，每个消费者都得写一个永远走不到
 * 的分支。
 */
export type SubagentTerminalState = "completed" | "failed" | "cancelled";

/**
 * 登记表上的状态。
 *
 * `reconcile-required` 是当前投影：该子 Session 仍有未知 Effect，或
 * 恢复后没有可靠 Run 终态。它**不是** `SubagentReport` 的终态——回报
 * 仍然只有三种已知收场。对账之后若有原终态，把手回到那三种。
 */
export type SubagentState = "running" | "reconcile-required" | SubagentTerminalState;

/**
 * 父亲收回来的东西。
 *
 * **只有摘要、结构化结果、证据和引用。** 子对话原文、推理过程、大工具
 * 输出、路径和密钥不得灌进父亲的消息——父亲的窗口不是子任务的日志。
 */
export interface SubagentReport {
  readonly sessionRef: ExactRef<"session">;
  readonly state: SubagentTerminalState;
  readonly summary: string;
  readonly refs: readonly ExactRef<"resource">[];
  /**
   * 终态。
   *
   * **终态 ≠ 做对了 ≠ Goal 已满足。** 三件事分开——把它们混成一个
   * 布尔值是这一块最容易犯的错。
   */
  readonly terminal: boolean;
  /**
   * 终止时的稳定错误原因。历史事实，对账后不删改。
   * 当前还要不要对账不看这一项。
   */
  readonly error?: { readonly code: PrologueErrorCode };
}

/** 摘要的字数上限。子任务全文不该以「摘要」的名义搬回父亲那里。 */

/**
 * 求交。
 *
 * 四个来源都只能收窄。**多要的部分直接不给，而不是报错**——
 * 请求想要一件父亲没有的工具，是很正常的事（子任务不知道父亲有什么），
 * 但它不能因此拿到。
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
  const tools = input.requested.tools.filter(
    (name) => parentTools.has(name) && host.has(name) && policy.has(name),
  );
  return {
    tools,
    network: {
      // 父亲没开的，子的请求开不了。
      model: input.parent.network.model && input.requested.network?.model !== false,
      web: input.parent.network.web && input.requested.network?.web === true,
    },
  };
}

/**
 * 显式给出工具名单时，**父亲已经批准过的集合不自动泄漏给子 Agent**。
 *
 * 这条容易被写成「子的名单为空就继承父亲的」——那正好是泄漏。
 * 空名单的意思是「什么都不要」，不是「都给我」。
 */
export function assertNoImplicitInheritance(request: SubagentRequest): void {
  if (!Array.isArray(request.tools)) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      "A subagent request must state its tool list explicitly; an omitted list is not " +
        "an inheritance of the parent's approved set.",
    );
  }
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
export interface SubagentHandle {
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
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  /**
   * 哪个角色在干这活。没点名就是默认执行者，这里是 `undefined`。
   *
   * 派了三个不同角色出去的时候，**登记表得分得清谁是谁**——只有键和
   * 引用的话，外面看到的是三个长得一样的子运行。
   */
  readonly character?: ExactRef<"character">;
  /**
   * 这一次绑的已分配目录。没选就是沿用父根，这里没有。
   *
   * **给受信 App 精确回收来源**；模型侧事件和工具结果只带 `id`。
   */
  readonly workspace?: SubagentWorkspaceBinding;
  /**
   * 这一次派出求交之后的工具名单。**继续这个子代理时用它求交**——续跑
   * 不能比原来宽。旧行没有这一段；那些不能续跑，续的时候明确拒绝。
   */
  readonly tools?: readonly string[];
  /**
   * 它工作的目录根。没有就是 App 模式（不带目录）。
   *
   * 续跑按它起——**不重新选根**，也不因为续跑换到别处。
   */
  readonly root?: ExactRef<"authorized-root">;
  /**
   * 这个子任务跑过的每一跑，第一项是派出那一次。
   *
   * 续跑**记成同一子任务的新尝试**：`run` 指向最新那一跑，旧结果仍留在
   * 各自的 Run 里，不覆盖。
   */
  readonly attempts?: readonly ExactRef<"run">[];
  readonly state: SubagentState;
  readonly startedAtMs: number;
}

/**
 * 一份回报说给模型听的那几行。**一处拼**：前台派出、等待、提醒、写回、
 * 叫醒说的是同一句话。
 *
 * **失败不回空。** 不管终态是什么都带 `resume: session … run …`——那是
 * 可续跑引用：父亲或 App 可以照着它转向、分叉、发信，而不是拿到一句
 * 「失败了」就没了下文。
 */
export function describeSubagentReport(
  handle: Pick<SubagentHandle, "ref" | "session" | "run" | "character" | "workspace">,
  report: SubagentReport,
): string {
  const who = handle.character === undefined ? "subagent" : `subagent ${handle.character.id}`;
  const state = report.error === undefined ? report.state : `${report.state} ${report.error.code}`;
  const where = handle.workspace === undefined ? "" : ` workspace ${handle.workspace.id}`;
  return [
    `${who} ${state}${where}: ${report.summary}`,
    `  resume: subagent ${handle.ref.id} session ${handle.session.id} run ${handle.run.id}`,
    ...report.refs.map((ref) => `  resource ${ref.id}`),
  ].join("\n");
}

/** 一个子运行的活口：怎么等它、怎么掐它、怎么跟它说话。 */
export interface SubagentControls {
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
  steer(text: string, interrupt: boolean): void;
}

/** 一条发给在跑的子 Agent 的话最长多少字。**有界**，父亲不是在转发日志。 */
export const MAX_STEER_CHARS = 2_000;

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
  childKey: string,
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

export interface SubagentRegistry {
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
      /** 它工作的目录根；不给就是 App 模式。续跑按它起。 */
      readonly root?: ExactRef<"authorized-root">;
      /**
       * 这个孩子的直接父亲还活着时，标它的 control。登记表只存回调，
       * 用来沿原始关系通知还没终态的祖先；不另建关系账。
       */
      readonly onParentUncertain?: () => void;
    },
    make: () => Promise<{
      readonly session: ExactRef<"session">;
      readonly run: ExactRef<"run">;
      /** 冻成功的那份角色。**绑定失败根本走不到这里**，所以它是准的。 */
      readonly character?: ExactRef<"character">;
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
    readonly handle: SubagentHandle;
    readonly report?: SubagentReport;
    readonly live?: boolean;
  }): SubagentHandle;
  /** 关系 / 终态该落的都落下。关机时等它。 */
  flush(): Promise<void>;
  list(): readonly SubagentHandle[];
  get(ref: ExactRef<"subagent">): SubagentHandle | undefined;
  /**
   * 续跑：**记成同一子任务的新尝试**。
   *
   * 只改登记表这一条：状态回到 running、`run` 指到最新那一跑、`attempts`
   * 追加一项。旧的 Run 与它的结果原样留着——续跑不是覆盖。
   */
  recordAttempt(ref: ExactRef<"subagent">, run: ExactRef<"run">): void;
  /** 续跑那一跑走到终态：记下这一次的结果，登记表回到终态。 */
  recordContinuationEnd(ref: ExactRef<"subagent">, report: SubagentReport): void;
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
  /** 已经到手的回报。还没到终态就是 `undefined`——**不编一个**。 */
  reportOf(ref: ExactRef<"subagent">): SubagentReport | undefined;
  cancel(ref: ExactRef<"subagent">): Promise<void>;
  /**
   * 父亲取消了，**传给还没走到终态的孩子**。
   *
   * 不传的话，父亲那边显示已取消，而几个子进程还在改文件、还在花钱。
   *
   * 点名父 Session/Run 就只掐它自己派出的直接孩子——**别人的不牵连**。
   * 不点名是掐全部，那是 Runtime 关门时的用法。
   */
  cancelAll(parent?: SubagentParentIdentity): Promise<void>;
  steer(
    ref: ExactRef<"subagent">,
    text: string,
    when: "now" | "next",
    parent?: SubagentParentIdentity,
  ): void;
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
    readonly parent?: SubagentParentIdentity;
  }): Promise<WaitOutcome>;
  /**
   * 按当前对账判定刷新把手投影和目录占用。装配根在 Effect 核销后调用。
   * 不暴露给 App。
   */
  refreshCurrentProjection(): void;
  /** Current Effect facts plus reliable terminal reports across the owned tree. Internal composition only. */
  requiresReconciliation(sessionId: string): boolean;
  /**
   * 从某个 Session 沿原始 parentSession 往上通知还活着的祖先。
   * 已终态的中间父亲回调自己会跳过改写。
   */
  notifyUncertainAncestors(sessionId: string): void;
}

interface Entry {
  handle: SubagentHandle;
  controls: SubagentControls;
  report: SubagentReport | undefined;
  live: boolean;
  durable: boolean;
  /** 起始提交失败之后，终态不得再写盘。 */
  abandoned: boolean;
  persistTail: Promise<void>;
  onParentUncertain?: () => void;
}

const scope = { kind: "global" } as const;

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

function recoveredControls(report: SubagentReport | undefined): SubagentControls {
  const notLive = (): never => {
    throw createPrologueError(
      "SUBAGENT_NOT_RUNNING",
      "That recovered subagent has no live control; a remote action cannot be cancelled or steered.",
    );
  };
  const settled =
    report === undefined
      ? Promise.reject(
          createPrologueError(
            "SUBAGENT_NOT_RUNNING",
            "That recovered subagent has no live control; waiting cannot invent a terminal report.",
          ),
        )
      : Promise.resolve(report);
  void settled.catch(() => undefined);
  return {
    settled,
    cancel: async () => notLive(),
    steer: () => notLive(),
  };
}

export function createSubagentRegistry(input: {
  readonly newId: () => string;
  /**
   * 现在几点。**走 Host 的钟**——域代码不直取系统时钟，那是一台机器
   * 上的另一个事实。异步是因为读钟本来就是异步的。
   */
  readonly now: () => Promise<number>;
  /** 睡一小会儿。装配根给，好让测试换掉它。 */
  readonly sleep: (ms: number) => Promise<void>;
  /** 不给就是不落盘——那时它和以前一样是个纯内存表。 */
  readonly store?: SubagentRowStore;
  /** 落盘失败时叫一声。**不吞**——吞了就等于重启后登记表是空的，没人知道。 */
  readonly onPersistFailure?: (error: unknown) => void;
  /**
   * 这个子 Session 当前是否仍有未知 Effect。composition 提供，
   * 只问 Effect 账，不准再回调 list。
   */
  readonly sessionNeedsReconcile?: (sessionId: string) => boolean;
}): SubagentRegistry {
  /** 父 Session/Run + 子键 → 那一条。**同一父亲下同一子键只出一个**靠它。 */
  const byKey = new Map<string, Entry>();
  const byRef = new Map<string, Entry>();
  /** 同一个父亲下同一个子键正在建的那一次。并发两笔不能各建一个。 */
  const claiming = new Map<string, Promise<SubagentHandle>>();
  /**
   * 已分配根 → 占着它的那个孩子身份。
   *
   * **先预占再 await make**：两个请求交错时只有一个真正进子 Run。
   * 键是真实 root id，不是展示 id 或幂等前缀。
   */
  const occupied = new Map<string, string>();
  const pendingWrites: Promise<void>[] = [];

  const releaseOccupied = (workspace: SubagentWorkspaceBinding | undefined, owner: string): void => {
    if (workspace === undefined) {
      return;
    }
    const id = rootIdentity(workspace.rootRef);
    if (occupied.get(id) === owner) {
      occupied.delete(id);
    }
  };

  const descendantIdsOf = (rootSessionId: string): Set<string> => {
    const ids = new Set<string>([rootSessionId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const entry of byRef.values()) {
        if (ids.has(entry.handle.parentSession.id) && !ids.has(entry.handle.session.id)) {
          ids.add(entry.handle.session.id);
          grew = true;
        }
      }
    }
    return ids;
  };

  const requiresReconciliation = (sessionId: string): boolean => {
    const ids = descendantIdsOf(sessionId);
    for (const id of ids) {
      if (input.sessionNeedsReconcile?.(id) === true) return true;
    }
    for (const entry of byRef.values()) {
      if (ids.has(entry.handle.session.id) && !entry.live && entry.report === undefined) return true;
    }
    return false;
  };

  const projectedState = (entry: Entry): SubagentState => {
    if (requiresReconciliation(entry.handle.session.id)) {
      return "reconcile-required";
    }
    if (entry.report !== undefined) {
      return entry.report.state;
    }
    return entry.live ? "running" : "reconcile-required";
  };

  const notifyUncertainAncestors = (sessionId: string): void => {
    const seen = new Set<string>();
    let current = sessionId;
    while (!seen.has(current)) {
      seen.add(current);
      let found: Entry | undefined;
      for (const entry of byRef.values()) {
        if (entry.handle.session.id === current) {
          found = entry;
          break;
        }
      }
      if (found === undefined) {
        return;
      }
      found.onParentUncertain?.();
      current = found.handle.parentSession.id;
    }
  };

  const holdsRoot = (entry: Entry): boolean => {
    const state = projectedState(entry);
    if (state === "running" || state === "reconcile-required") return true;
    const descendants = descendantIdsOf(entry.handle.session.id);
    for (const child of byRef.values()) {
      if (descendants.has(child.handle.session.id) && child.live && child.report === undefined) return true;
    }
    return false;
  };

  const occupyRoot = (workspace: SubagentWorkspaceBinding | undefined, owner: string): void => {
    if (workspace === undefined) {
      return;
    }
    const id = rootIdentity(workspace.rootRef);
    const current = occupied.get(id);
    if (current !== undefined && current !== owner) {
      throw createPrologueError(
        "SUBAGENT_ROOT_OCCUPIED",
        "That authorized root is already used by another running subagent.",
      );
    }
    for (const entry of byRef.values()) {
      const held = entry.handle.workspace;
      if (
        held !== undefined &&
        rootIdentity(held.rootRef) === id &&
        holdsRoot(entry) &&
        handleIdentityKey(entry.handle) !== owner
      ) {
        throw createPrologueError(
          "SUBAGENT_ROOT_OCCUPIED",
          "That authorized root is already used by another running subagent.",
        );
      }
    }
    occupied.set(id, owner);
  };

  const applyProjectedHandle = (entry: Entry): SubagentHandle => {
    const state = projectedState(entry);
    if (entry.handle.state !== state) {
      entry.handle = Object.freeze({ ...entry.handle, state });
    }
    const owner = handleIdentityKey(entry.handle);
    if (isKnownTerminal(state) && !holdsRoot(entry)) {
      releaseOccupied(entry.handle.workspace, owner);
    } else if (state === "reconcile-required" && entry.handle.workspace !== undefined) {
      const id = rootIdentity(entry.handle.workspace.rootRef);
      if (!occupied.has(id)) {
        occupied.set(id, owner);
      }
    }
    return entry.handle;
  };

  const refreshCurrentProjection = (): void => {
    for (const entry of byRef.values()) {
      applyProjectedHandle(entry);
    }
  };

  const rememberWrite = (work: Promise<void>): Promise<void> => {
    const tracked = work.catch((error: unknown) => {
      input.onPersistFailure?.(error);
      throw error;
    });
    pendingWrites.push(tracked.then(() => undefined, () => undefined));
    return tracked;
  };

  const save = async (entry: Entry): Promise<void> => {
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

  const queueSave = (entry: Entry): Promise<void> => {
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

  const settle = (entry: Entry, report: SubagentReport): void => {
    entry.report = report;
    refreshCurrentProjection();
  };

  const bind = (entry: Entry): void => {
    byKey.set(handleIdentityKey(entry.handle), entry);
    byRef.set(entry.handle.ref.id, entry);
  };

  return {
    recordAttempt(ref, run) {
      const entry = byRef.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("SUBAGENT_NOT_FOUND", `Subagent "${ref.id}" is not registered.`);
      }
      const before = entry.handle;
      entry.handle = Object.freeze({
        ...before,
        run,
        attempts: Object.freeze([...(before.attempts ?? [before.run]), run]),
        state: "running" as const,
      });
      entry.report = undefined;
      entry.live = true;
      if (entry.durable && !entry.abandoned) void queueSave(entry).catch(() => undefined);
    },
    recordContinuationEnd(ref, report) {
      const entry = byRef.get(ref.id);
      if (entry === undefined) return;
      entry.report = report;
      entry.live = false;
      refreshCurrentProjection();
      if (entry.durable && !entry.abandoned) void queueSave(entry).catch(() => undefined);
    },
    known(input): boolean {
      const scoped = identityKey(input.parentSession, input.parentRun, input.key);
      return byKey.has(scoped) || claiming.has(scoped);
    },

    restore({ handle, report, live = false }): SubagentHandle {
      const frozen = Object.freeze({ ...handle });
      const entry: Entry = {
        handle: frozen,
        controls: recoveredControls(report),
        report,
        live,
        durable: true,
        abandoned: false,
        persistTail: Promise.resolve(),
      };
      bind(entry);
      return applyProjectedHandle(entry);
    },

    async flush(): Promise<void> {
      if (pendingWrites.length === 0) {
        return;
      }
      await Promise.all(pendingWrites.splice(0, pendingWrites.length));
    },

    async claim(
      { key, parent, parentSession, parentRun, childKey, durable, workspace, tools, root, onParentUncertain },
      make,
    ): Promise<SubagentHandle> {
      const scoped = identityKey(
        parentSession,
        parentRun,
        requestedChildKey({ key, parent, ...(childKey === undefined ? {} : { childKey }) }),
      );
      const held = byKey.get(scoped);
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
        occupyRoot(workspace, scoped);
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
          handle: Object.freeze({
            ref: mintRef("subagent", input.newId()),
            key,
            parent,
            parentSession,
            parentRun,
            session: made.session,
            run: made.run,
            ...(made.character === undefined ? {} : { character: made.character }),
            ...(boundWorkspace === undefined ? {} : { workspace: boundWorkspace }),
            ...(tools === undefined ? {} : { tools: Object.freeze([...tools]) }),
            ...(root === undefined ? {} : { root: Object.freeze({ ...root }) }),
            attempts: Object.freeze([made.run]),
            state: "running" as const,
            startedAtMs: startedAtMs,
          }),
          controls: made.controls,
          report: undefined,
          live: true,
          durable: persist,
          abandoned: false,
          persistTail: Promise.resolve(),
          ...(onParentUncertain === undefined ? {} : { onParentUncertain }),
        };
        const wrapped: SubagentControls = {
          settled: made.controls.settled.then(async (report) => {
            settle(entry, report);
            if (entry.durable && !entry.abandoned) {
              try {
                await queueSave(entry);
              } catch {
                // 终态已经在登记表里；落盘失败走 onPersistFailure，不把一次成功的孩子改写成失败。
              }
            }
            return report;
          }),
          cancel: () => made.controls.cancel(),
          steer: (text, interrupt) => made.controls.steer(text, interrupt),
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
            byKey.delete(scoped);
            byRef.delete(entry.handle.ref.id);
            releaseOccupied(boundWorkspace, scoped);
            occupiedHere = false;
            await made.controls.cancel().catch(() => undefined);
            throw error;
          }
        }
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
    requiresReconciliation,
    notifyUncertainAncestors,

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

    reportOf(ref): SubagentReport | undefined {
      return byRef.get(ref.id)?.report;
    },

    async cancel(ref): Promise<void> {
      const held = byRef.get(ref.id);
      if (held === undefined) {
        return;
      }
      applyProjectedHandle(held);
      if (held.report !== undefined) {
        // 已经有终态回报。未知写不能靠取消说成没发生，占用留给对账释放。
        return;
      }
      if (isKnownTerminal(held.handle.state)) {
        // 已经结束的再掐一次**不是错误**，恢复回来的 completed / failed /
        // cancelled 也一样——只有没有活控制、终态未知的才拒。
        return;
      }
      if (!held.live || held.handle.state === "reconcile-required") {
        throw createPrologueError(
          "SUBAGENT_NOT_RUNNING",
          "That recovered subagent has no live control; cancel cannot reach a remote action.",
        );
      }
      if (held.handle.state !== "running") {
        return;
      }
      await held.controls.cancel();
    },

    async cancelAll(parent): Promise<void> {
      /*
       * 一个掐不掉不该拦住其余的。**父亲已经取消了**，剩下几个还在
       * 改文件才是真正的坏结果。
       */
      await Promise.allSettled(
        [...byRef.values()]
          .filter((one) => one.live && applyProjectedHandle(one).state === "running")
          .filter((one) => parent === undefined || ownedByParent(one.handle, parent))
          .map((one) => one.controls.cancel()),
      );
    },

    steer(ref, text, when, parent): void {
      const held = byRef.get(ref.id);
      if (held === undefined || (parent !== undefined && !ownedByParent(held.handle, parent))) {
        throw createPrologueError("SUBAGENT_NOT_FOUND", "There is no subagent by that reference.");
      }
      applyProjectedHandle(held);
      if (!held.live) {
        throw createPrologueError(
          "SUBAGENT_NOT_RUNNING",
          "That recovered subagent has no live control; it cannot be steered.",
        );
      }
      if (held.handle.state !== "running") {
        // 对一个已经结束的说话是**明确的失败**：静默吞掉会让父亲以为
        // 那句话进去了，然后按它没进去的结果继续干。
        throw createPrologueError(
          "SUBAGENT_NOT_RUNNING",
          `That subagent already ended as ${held.handle.state}; it cannot be steered.`,
        );
      }
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw createPrologueError("AGENT_CONTROL_INVALID", "A steer needs something to say.");
      }
      if (trimmed.length > MAX_STEER_CHARS) {
        throw createPrologueError(
          "AGENT_CONTROL_INVALID",
          `A steer may not exceed ${MAX_STEER_CHARS} characters; that is a transcript, not a nudge.`,
        );
      }
      /*
       * 「立刻」= 把当轮那段话掐掉，让它马上走到下一个模型边界；
       * 「排到下一轮」= 等它说完这段。**转向本身两种都在边界生效**
       * ——当轮已经冻住的东西一律不动，那是转向这件事的定义。
       */
      held.controls.steer(trimmed, when === "now");
    },

    async wait({ refs, mode, timeoutMs, parent }): Promise<WaitOutcome> {
      if (refs !== undefined) {
        for (const one of refs) {
          const held = byRef.get(one.id);
          if (held === undefined || (parent !== undefined && !ownedByParent(held.handle, parent))) {
            throw createPrologueError(
              "SUBAGENT_NOT_FOUND",
              "There is no subagent by that reference.",
            );
          }
        }
      }

      const chosen = (): Entry[] => {
        if (refs !== undefined) {
          return refs.map((one) => byRef.get(one.id)).filter((one): one is Entry => one !== undefined);
        }
        const all = [...byRef.values()];
        return parent === undefined ? all : all.filter((one) => ownedByParent(one.handle, parent));
      };

      const unresolved = (entry: Entry): boolean => {
        applyProjectedHandle(entry);
        return entry.handle.state === "reconcile-required" && entry.report === undefined;
      };

      const assertKnown = (): void => {
        if (chosen().some(unresolved)) {
          throw createPrologueError(
            "SUBAGENT_NOT_RUNNING",
            "That recovered subagent has no live control; waiting cannot invent a terminal report.",
          );
        }
      };

      const enough = (): boolean => {
        const held = chosen();
        if (held.length === 0) {
          return true;
        }
        const done = held.filter((one) => one.report !== undefined);
        return mode === "any" ? done.length > 0 : done.length === held.length;
      };

      const answer = (timedOut: boolean): WaitOutcome => {
        refreshCurrentProjection();
        const held = chosen();
        return Object.freeze({
          settled: Object.freeze(
            held
              .filter((one) => one.report !== undefined)
              .map((one) => Object.freeze({ handle: one.handle, report: one.report as SubagentReport })),
          ),
          pending: Object.freeze(
            held.filter((one) => one.handle.state === "running").map((one) => one.handle),
          ),
          timedOut,
        });
      };

      /*
       * `timeoutMs` 为 0 是**立刻看一眼**，不是「等 0 毫秒」。
       *
       * 先判一次再决定要不要睡：不判就睡的话，一个已经全部结束的批次
       * 也要白等一个时间片。
       */
      assertKnown();
      if (timeoutMs <= 0 || enough()) {
        return answer(timeoutMs <= 0 && !enough());
      }

      const deadline = (await input.now()) + timeoutMs;
      // 轮询而不是各自挂回调：`settled` 那几个 Promise 属于登记表，
      // 在这里再挂一层监听会让「谁在等谁」变成一张说不清的网。
      for (;;) {
        assertKnown();
        const left = deadline - (await input.now());
        if (left <= 0) {
          return answer(true);
        }
        await input.sleep(Math.min(left, 25));
        if (enough()) {
          return answer(false);
        }
      }
    },
  };
}
