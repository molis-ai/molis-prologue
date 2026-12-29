import {
  createPrologueError,
  type ExactRef
} from "../../kernel/core/index.js";
import type { InputRef } from "../../session/core/index.js";


/**
 * 一个节点的 `origins`、一条报告的 `inputs` 各自最多能指向几条输入：`BoardLimits.maxInputRefs` 的默认
 * （`config.orchestration.board.maxInputRefs` 可改）。超出时整次拒绝（`TASKBOARD_PROPOSAL_INVALID`），图一个字节不动，
 * 不截断、不挑前几条——挑哪几条是调用方的判断，图替它挑了就丢了出处。
 */
export const MAX_BOARD_INPUT_REFS = Infinity;
/**
 * 外面给的输入引用，收成规整的一份：形状对（两个非空的字符串）、去重、不超上限（`max`）。
 * 多余的键丢掉，只留 `session` 和 `input`。`already` 是节点上已有的，合并后的总数才与上限比。
 */
export function inputRefs(
  given: readonly InputRef[] | undefined,
  where: string,
  already: readonly InputRef[] = [],
  max: number = MAX_BOARD_INPUT_REFS,
): readonly InputRef[] {
  const kept: InputRef[] = [...already];
  const known = new Set(kept.map((one) => JSON.stringify([one.session, one.input])));
  for (const one of given ?? []) {
    const ref = one as { session?: unknown; input?: unknown } | null;
    const session = ref?.session;
    const input = ref?.input;
    if (typeof session !== "string" || typeof input !== "string" || !session || !input) {
      throw createPrologueError(
        "TASKBOARD_PROPOSAL_INVALID",
        `${where} has an input reference that is not a { session, input } pair of non-empty strings; nothing changed.`,
      );
    }
    const key = JSON.stringify([session, input]);
    if (known.has(key)) continue;
    known.add(key);
    kept.push({ session, input });
  }
  if (kept.length > max) {
    throw createPrologueError(
      "TASKBOARD_PROPOSAL_INVALID",
      `${where} would point at ${String(kept.length)} inputs, over the limit of ${String(max)}; nothing changed.`,
    );
  }
  return kept;
}
/**
 * 一步被 `rewire` / `reassign` / `abandon` 改过之后的 `revisedIn`：这一次有盖章就换成它，没有（App 自己的调用）就去掉——
 * 这一栏只说最近一次是谁改的，留着上一次的会被读成这一次。
 */
export function revisedBy(node: TaskNode, madeIn: BoardRunStamp | undefined): TaskNode {
  const { revisedIn: _previous, ...rest } = node;
  return madeIn === undefined ? rest : { ...rest, revisedIn: madeIn };
}

/**
 * 一个节点没跑成时，后面怎么办。
 *
 * **进图时就冻住。** 跑到一半再改失败策略，等于让「这张图会怎么收场」
 * 变成事后决定的事。
 */
export type FailurePolicy = "fail-dependents" | "cancel-dependents" | "block-for-human";


export type NodeState =
  | "not-started"
  | "ready"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  /** 按 `block-for-human` 卡住。**这不是失败，也不是成功。** */
  | "blocked"
  /**
   * 挂着等待、此刻没有活着的尝试（父 Run 让出了）。**不是完成。**
   * 等待由等待模块拥有；节点只记它此刻在等。
   */
  | "waiting"
  /**
   * 一次尝试的结果说不清（工具 / Effect 结果未知、开跑应答丢了且查不到）。**不自动重做**，只由人裁定。
   */
  | "needs-reconciliation";


/** 一次执行尝试走到了哪一步。 */
export type AttemptState = "dispatching" | "running" | "settled" | "refused" | "needs-reconciliation";


export type NodeAttemptReceipt =
  | { readonly kind: "file"; readonly effectRef: ExactRef<"effect">; readonly checkpointId: string }
  | { readonly kind: "command"; readonly effectRef: ExactRef<"effect">; readonly commandId: string; readonly receiptRef?: ExactRef<"resource"> };

/**
 * 节点上的一次执行尝试：哪个 Session / Run 在干这个节点、开在第几代。
 *
 * **只存引用，不抄 Run 的终态**——Run 的真实状态、用量、回执归 Session / Agent / Effect。
 * `origin` 只说明是谁派出的，不是授权。
 */
export interface NodeAttempt {
  /** Pointers only. Reading a checkpoint or command result requires its original authority. */
  readonly receipts?: readonly NodeAttemptReceipt[];
  readonly id: string;
  /** 这次尝试开在节点的第几代。 */
  readonly generation: number;
  readonly session: ExactRef<"session">;
  /** 首个 Provider 请求前绑定。 */
  readonly run?: ExactRef<"run">;
  readonly origin?: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> };
  /** 稳定的派出 / 开跑 / 接续请求键：同一个键同一个会话再来一次，回原来那次。 */
  readonly requestKey: string;
  /** App 协作口给的不透明预算预留引用；SDK 不解释它。 */
  readonly reservation?: string;
  readonly state: AttemptState;
  readonly reason?: { readonly code: string; readonly note?: string };
  readonly startedAtMs: number;
  readonly settledAtMs?: number;
}


/** A handover preserves the last attempt, but it no longer belongs to the current holder. */
export function stillHeld(step: TaskNode, attempt: NodeAttempt): boolean {
  return step.assignee?.kind === "session" && step.assignee.id === attempt.session.id && step.generation === attempt.generation;
}

/**
 * 一次来自执行的改图所在的位置：它绑定的节点，和它持有的代次。
 * 代次对不上就是 `TASKBOARD_STALE_GENERATION`，图一个字节不动。
 */
export interface BoardScope {
  readonly node: string;
  readonly generation: number;
}


/**
 * App 开跑时说的：这一跑绑在哪块板上，持哪个节点（`startAgentRun({ collaboration })`）。
 * 受信装配给的，不从模型参数读。不给 `node`：这一跑只绑板、不持步骤，跑中途用 `board-open` 接一步。
 */
export interface AgentCollaboration {
  readonly board: string;
  readonly node?: string;
}


/**
 * 一跑**实际**绑着的位置：板、节点，和开跑那一刻节点的代次。板工具的执行体都从
 * 这一处取；代次是这一跑的，节点后来换手它也不变（所以才会被 `TASKBOARD_STALE_GENERATION` 拦下）。
 */
export interface RunBinding extends BoardScope {
  readonly board: string;
}


/**
 * A person, as a task's assignee. People are not Runtime objects, so this is a plain App-given identity.
 */
export interface HumanPrincipal {
  readonly kind: "human";
  readonly id: string;
}


/**
 * Who a task belongs to: a role (character), a whole session (including a subagent's own session), or a person.
 * Only that assignee reports on the task; an unassigned task takes reports from anyone.
 */
export type BoardAssignee = ExactRef<"character"> | ExactRef<"session"> | HumanPrincipal;


/** The identity a report is made under. Filled by the layer that knows it, never by the model. */
export interface BoardReporter {
  readonly by: ExactRef<"character"> | undefined;
  readonly session?: ExactRef<"session">;
  readonly human?: HumanPrincipal;
  /** The App itself, writing through its own call (a board it keeps for its own use, say). Never set from a tool. */
  readonly app?: true;
}


/** An assignee in a few words, for messages and for reading the board. */
export function describeAssignee(assignee: BoardAssignee | undefined): string {
  if (assignee === undefined) return "no one";
  return `${assignee.kind === "human" ? "person" : assignee.kind} ${assignee.id}`;
}


/** Whether this reporter is the node's assignee (or the node has none). The App's own call reports on any node. */
export function reportsFor(assignee: BoardAssignee | undefined, reporter: BoardReporter): boolean {
  if (assignee === undefined || reporter.app === true) return true;
  if (assignee.kind === "character") return reporter.by?.id === assignee.id;
  if (assignee.kind === "session") return reporter.session?.id === assignee.id;
  return reporter.human?.id === assignee.id;
}


export interface NodeProposal {
  readonly id: string;
  readonly title: string;
  /** 依赖的节点 id。**没满足不得调度。** 重复的只算一条（进图时去重）。 */
  readonly dependsOn: readonly string[];
  readonly parent?: string;
  /** 缺它整张提案被拒。 */
  readonly onFailure: FailurePolicy;
  /**
   * 这活归谁。
   *
   * **不给是合法的**——那是「还没定」，不是「谁都不管」。拆图的人
   * 可以先把步骤和依赖写下来，负责人稍后再定。
   */
  readonly assignee?: BoardAssignee;
  /**
   * 这个节点因哪几条输入而新增（至多 `BoardLimits.maxInputRefs` 条）。只是指向：输入归 Session，图不存它的状态。
   * 不给就是没有。
   */
  readonly origins?: readonly InputRef[];
  /**
   * The step on some board (this one or another) this one was handed over from. Only a pointer: it grants nothing,
   * and the step it names need not still exist.
   */
  readonly from?: StepPointer;
}


/** A step on a board, by ids. */
export interface StepPointer {
  readonly board: string;
  readonly node: string;
}


/** Opening a board by the caller's key. A board means whatever the caller makes of it; the SDK knows no granularity. */
export interface BoardOpening {
  /** Any nonempty key opens the same board across restarts, in full. */
  readonly key: string;
  /**
   * How many finished steps the board keeps: the most recent ones, plus any an unfinished step still depends on or
   * sits under. Not given: it keeps them all, up to `BoardLimits.maxNodes`. Only the first open of a key sets it:
   * opening the board again by the same key returns it as it is, whatever `keepFinished` this open gives.
   */
  readonly keepFinished?: number;
}


export const BOARD_KEY_CHARS = Infinity;


/**
 * 节点上的一条进展。默认全文，应用可以显式配置保留策略。
 *
 * 它是「另一个角色读得到别人干到哪」的唯一来源——只有终态的话，一个
 * 正在跑的节点在别人眼里和没开工没有区别。
 */
/**
 * 板上一笔改动来自哪一跑、哪次模型回复（引擎盖的事实，不是模型的说法）。`modelCall` 与那一跑账上
 * `usage-recorded.callId`、`steer-read.callId` 是同一个值：App 拿 `steer-read` 对上它，就知道读到某条补充的那次回复
 * 改了哪几格。脚本、配方里的步骤不是某次模型回复里的调用，没有 `modelCall`。
 */
export interface BoardRunStamp {
  readonly run: string;
  readonly modelCall?: string;
}


export interface NodeReport {
  /** 谁报的。**没绑档案就是没有人**，不编一个。 */
  readonly by: ExactRef<"character"> | undefined;
  /** The session the report came from, when the reporter runs in one. */
  readonly session?: ExactRef<"session">;
  /** The person who reported, when a person did. */
  readonly human?: HumanPrincipal;
  /** Set when the App itself reported, through its own call. */
  readonly app?: true;
  /** Set when this entry records the task passing from one assignee to another. */
  readonly handover?: { readonly from: BoardAssignee | undefined; readonly to: BoardAssignee | undefined };
  /**
   * 一句有界的说明（可以是空串）。**正文不进图**，大正文走资源引用。超过 `maxReportChars` 的留前面那段、以 `…` 收尾，
   * 读的人看得出后面还有。
   */
  readonly note: string;
  readonly atMs: number;
  /** 这条进展引用了哪几条输入（至多 `BoardLimits.maxInputRefs` 条）；只是指向。 */
  readonly inputs?: readonly InputRef[];
  /** 报这条的那一跑与那次模型回复（板工具盖的）。App 自己报的、交接记的没有。 */
  readonly madeIn?: BoardRunStamp;
}


export interface TaskNode {
  readonly id: string;
  readonly title: string;
  readonly dependsOn: readonly string[];
  readonly parent: string | undefined;
  readonly onFailure: FailurePolicy;
  readonly state: NodeState;
  /** 这活归谁。**没定就是 `undefined`**，那时谁都报得了。 */
  readonly assignee: BoardAssignee | undefined;
  /** 报上来的那几条，早的在前。条数满了丢最早的。 */
  readonly reports: readonly NodeReport[];
  /**
   * 执行代次，从 1 开始。**只在权威换手时加一**：交接 / 改派、取消、重试。旧代次的回调、迟到的工具调用、
   * 旧持有者的报告都靠它被拒。同一个持有者接着开下一轮不加。
   */
  readonly generation: number;
  /** 执行尝试按时间顺序完整保留。显式限制一条时留最新，多条时留第一次和最近几次。 */
  readonly attempts: readonly NodeAttempt[];
  /**
   * 这一步最后一次被改时整张板的版本（P2k，按节点判冲突）。带版本的改图只看这次碰到的那几步：它们没有在给的版本之后
   * 被改过，别处怎么动都不冲突。每次落盘时，凡这一版里换了的节点都记成新的版本；P2k 之前落盘的节点读回时没有这一栏，
   * 按「在落盘那一版刚被改过」算。记回执也算一次改动，只有记它的那一跑自己不受它拦（`RunEntry.receipted`）。
   */
  readonly changedAt?: number;
  /**
   * 这个节点因哪几条输入而新增或修订，早的在前（至多 `BoardLimits.maxInputRefs` 条，修订时累计）。
   * 只是指向：输入的读到、说明、带走都在 Session 的账上。没有就不带这一栏。
   */
  readonly origins?: readonly InputRef[];
  /** The step this one was handed over from (`NodeProposal.from`). */
  readonly from?: StepPointer;
  /** 加这一步的那一跑与那次模型回复（经 `add` 的板工具盖的）。App 自己加的、`board-open` 开的没有。 */
  readonly addedIn?: BoardRunStamp;
  /**
   * 最近一次改它（`rewire` / `reassign` / `abandon`）的那一跑与那次模型回复。只记最近一次：那一次是 App 自己的调用时
   * 这一栏去掉，免得读成别人的改动。
   */
  readonly revisedIn?: BoardRunStamp;
  /**
   * A failed step put down (`abandon`): when, why, and by whom (the session of the run that put it down, or the App). It
   * stays `failed`, its attempts and reports stay, and the step it sits under no longer counts it as a failure that keeps
   * it from succeeding. Nothing else changes: the steps that depend on it keep what their failure policy did (it does not
   * count as succeeded). A retry clears it.
   */
  readonly abandoned?: { readonly atMs: number; readonly note: string; readonly session?: ExactRef<"session">; readonly app?: true };
  /**
   * 节点到终态那一刻，调用方说的时刻（`report` 的 `atMs`，`transition` 可选的 `atMs`）。给不出就没有这一栏。
   * 等待按它判「截止前已经发生」。
   */
  readonly endedAtMs?: number;
  /**
   * 此刻挂着的等待：只存引用，条件、观察、期限在等待登记表里。**挂着等待 ⇔ 接续是 `armed`**，只有 `ends` 的例外；等待落定、取消、
   * 被交接作废时一起清掉。
   *
   * `ends`：App 的等待了结这一步（没有人跑的步骤，比如 App 看着的一项作业）：不写接续，等待的终态就是这一步的终态；
   * 这一步上不再开跑，这一步被别人结束时引用也清掉。
   */
  readonly wait?: { readonly ref: ExactRef<"wait">; readonly ends?: true };
  /** 当前的接续记录（最多一个）；见 `Continuation`。 */
  readonly continuation?: Continuation;
}


/**
 * 接续走到哪一步。**等待是结果的权威**：`eligible` / `blocked` / `needs-reconciliation` 都由等待的终态推出，
 * `cancelled` 是等待取消、步骤换了代次（交接、取消、重试）、或登记时结果先到。`eligible` 之后经占用（`claimed`）
 * 走到 `started`：交给还活着的那一跑并被它吃下，或起了一个新跑。
 */
export type ContinuationState = "armed" | "eligible" | "claimed" | "started" | "blocked" | "cancelled" | "needs-reconciliation";


/** 接续被谁占着：交给还活着的那一跑（它在下一个模型边界吃下），或起一个新跑。 */
export type ContinuationClaim = { readonly mode: "deliver"; readonly run: ExactRef<"run"> } | {
  readonly mode: "start";
  /** This wait contributes material to the named start. It grants no authority on the other step. */
  readonly via?: { readonly board: string; readonly node: string; readonly continuationId: string; readonly requestKey: string };
};
/** 还在路上、步骤换了代次就作废的那几档；`started` 已经交出去了，不再改写。 */
export const LIVE_CONTINUATION: readonly ContinuationState[] = ["armed", "eligible", "claimed"];


/**
 * 节点上等待之后「接着干」的唯一记录。登记等待时与节点的 `wait` 引用同一次写入，`armed`。
 */
export interface Continuation {
  readonly ref: ExactRef<"continuation">;
  /** 每次状态变化加一；占用要用它做 CAS，不用整块板的版本，也不动节点代次。 */
  readonly revision: number;
  readonly wait: { readonly ref: ExactRef<"wait"> };
  /** 接着干的是哪个会话。 */
  readonly target: { readonly session: ExactRef<"session"> };
  /**
   * 稳定：由板与等待推出（`板.等待`；一个等待只挂在一个步骤上），不随重试变化，能直接当开跑的幂等键。不带步骤编号：步骤编号
   * 是谁都能起的名字，不一定能当键。
   */
  readonly requestKey: string;
  readonly state: ContinuationState;
  /** 满足后能不能自动接续；不能就停在 `eligible` 等人。 */
  readonly auto: boolean;
  /** `claimed` 时谁占着。 */
  readonly claim?: ContinuationClaim;
  /** `started` 时接着干的那一跑。 */
  readonly run?: ExactRef<"run">;
  /** `blocked` / `needs-reconciliation` / `cancelled` 的原因；`eligible` 时是 App 把它留给本人的原因（`held`）。 */
  readonly reason?: { readonly code: string; readonly note?: string };
}


export interface TaskBoard {
  readonly ref: ExactRef<"task-board">;
  /** The key it was opened by. */
  readonly key: string;
  /** 图的版本。**改节点要带它。** */
  readonly version: number;
  readonly nodes: readonly TaskNode[];
}


export interface BoardLimits {
  /** 一张图最多几个节点：加节点（`add`）按它。**超预算整次拒绝。** */
  readonly maxNodes: number;
  /** 应用设置时保留最近若干条进展。 */
  readonly maxReportsPerNode: number;
  /**
   * 一条进展（含交接、重试的说明）留多长。**超了截断**：留前面那段、以 `…` 收尾，读的人看得出后面还有；
   * 不因为话多就把整条进展（连同顺带的状态转换）拒掉。长的正文走资源引用。
   */
  readonly maxReportChars: number;
  /** 一个节点上保留几次执行尝试：第一次加最近的。 */
  readonly maxAttemptsPerNode: number;
  /** 一个节点的 `origins`、一条进展的 `inputs` 各自最多几条输入引用。不给就是 `MAX_BOARD_INPUT_REFS`。超了整次拒绝。 */
  readonly maxInputRefs?: number;
}


export const DEFAULT_BOARD_LIMITS: BoardLimits = {
  maxNodes: Infinity,
  maxReportsPerNode: Infinity,
  maxReportChars: Infinity,
  maxAttemptsPerNode: Infinity,
  maxInputRefs: MAX_BOARD_INPUT_REFS,
};
/**
 * 一条说明收进图里的样子：超过 `maxChars` 的留前面那段、以 `…` 收尾（总长不超过上限）。截断点落在一对代理字符中间时
 * 往前退一位，不留半个字符。
 */
export function boundedNote(note: string, maxChars: number): string {
  if (note.length <= maxChars) return note;
  if (maxChars < 1) return "";
  let end = maxChars - 1;
  const last = note.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${note.slice(0, end)}…`;
}
/**
 * 这张表落盘要用到的那三件事：一次提交几行（全成或全不成，每行按自己的存储版本 CAS）、列出、删一行。**只要这三样**——
 * 完整合同在 `runtime/`（`RegistryStore`），从这里 import 回去会成环（§3.6）。装配根把真的那一份传进来。
 */
export interface BoardRowStore {
  /** Reload one competing board on settlement conflict. */
  get?(scope: { readonly kind: "global" }, id: string): Promise<{ readonly id: string; readonly at: number; readonly shape?: number; readonly value: StoredBoardRow } | undefined>;
  putBatch(rows: readonly {
    readonly scope: { readonly kind: "global" };
    readonly id: string;

    readonly shape: number;
    readonly value: StoredBoardRow;
    /** 这一行此刻在存储里的版本；`0` 是「还没有这一行」。 */
    readonly expectedAt: number;
  }[]): Promise<readonly { readonly at: number }[]>;
  /** 这个范围里的每一行。别的形状（旧的整板一行）也会列出来：读回时删掉它，删要带它自己的 `version`。 */
  list(scope: { readonly kind: "global" }, options?: { readonly onUnreadable: (id?: string) => void }):
    Promise<readonly { readonly id: string; readonly at: number; readonly shape?: number; readonly value: StoredBoardRow }[]>;
  purge(scope: { readonly kind: "global" }, id: string, options: { readonly expectedAt: number }): Promise<void>;
}


/**
 * 落盘的那一份：**一张板是板头一行加每格一行**（任务板重构 T5），同在一种存储里。一次改动只写板头和变了的那几格，
 * 一次提交（`putBatch`）；裁掉的格删它那一行。
 *
 * **引用和 Map 都不直接存**：引用是这个进程铸的，Map 序列化不出来。读回来时重新铸、重新建表。
 * 别的形状（整板一行的旧格式、没有键的板）读回来时不认，不迁移。
 */
export type StoredBoardRow = StoredBoardHead | StoredBoardCell;

/** 板头：板本身的事实，和它有哪几格、按什么顺序。 */
export interface StoredBoardHead {
  readonly kind: "board";
  readonly id: string;
  /** The key it was opened by: after a restart the same key opens it again. */
  readonly key: string;
  readonly version: number;
  /** See `BoardOpening.keepFinished`. */
  readonly keepFinished?: number;
  /** 各格那一行的号，按板上的顺序。读回只认这里列的格：没列的是删到一半留下的，读回时补删。 */
  readonly cells: readonly number[];
  /** 下一格用的号。号不复用，所以一格删不掉留下的那一行，不会被后来的格撞上。 */
  readonly nextCell: number;
}

/** 一格：一个步骤，和只属于这一步的那几样。行号是 `<板>.<号>`。 */
export interface StoredBoardCell {
  readonly kind: "cell";
  readonly board: string;
  readonly cell: number;
  readonly node: TaskNode;
  /** 绑在这一步上的 Run → 尝试索引：不随尝试列表的裁剪丢，跟这一格同生命周期。 */
  readonly runs?: readonly RunEntry[];
  /** 续跑把这一步交回孩子、还没开尝试：放回去要的那一步原来的样子。 */
  readonly resumed?: ResumedFrom;
}


/** 一个 Run 是哪个节点的哪次尝试（`TaskBoardStore.attemptOf` 读的就是它）。 */
export interface RunEntry {
  readonly run: string;
  readonly node: string;
  readonly attempt: string;
  readonly generation: number;
  /**
   * 这一跑往这一步记过回执：最后一次记在第 `at` 版，记之前这一步停在第 `since` 版。
   * 步骤还停在 `at` 时，动过它的只有这一跑自己，它带着 `since` 之后读到的版本来改不算冲突；别人照 `changedAt` 比。
   */
  readonly receipted?: { readonly since: number; readonly at: number };
}


/**
 * 任务板给 App 的那一面：开板、加步骤、改状态、报进展、重试、交接、取消、删板、读和订阅。模型的板工具走同一组方法（删板除外）。
 * 只给主流程用的方法（开 / 绑 / 收尝试、等待、接续、续跑、重启读回、核位置）不在这里，在 `RunBoard`。
 */
export interface TaskBoardStore {
  /**
   * Open the board for a key: the same key gives the same board (across restarts), a new key a new, empty board.
   * Refused: `TASKBOARD_PROPOSAL_INVALID` (key empty; `keepFinished` not 0 to
   * `maxNodes - 1`).
   *
   * `limits` 不给就用这张表建时拿到的那份（装配根给的是 `config.orchestration.board`）。
   */
  open(input: BoardOpening, limits?: BoardLimits): Promise<TaskBoard>;
  get(ref: ExactRef<"task-board">): TaskBoard;
  /** The unfinished tasks a session holds, board by board. Read-only; a board with none is left out. */
  assignedTo(session: ExactRef<"session">): readonly { readonly ref: ExactRef<"task-board">; readonly nodes: readonly TaskNode[] }[];
  /**
   * 改一个节点的状态。**必须带当前图版本**——不带就是后写赢，
   * 而两个调度者同时改同一张图时，后写赢会静默丢掉一次转换。
   */
  transition(input: {
    readonly ref: ExactRef<"task-board">;
    /** 不给就不比整张板的版本：这一步自己的检查（尝试、代次、状态）就是它的检查。Runtime 自己记账用这一种；模型与人的改图总带着版本。 */
    readonly expectedVersion?: number;
    readonly nodeId: string;
    readonly to: NodeState;
    /** 来自执行的改图带着它所在跑的位置；代次不符报 `TASKBOARD_STALE_GENERATION`。 */
    readonly scope?: BoardScope;
    /** 到终态时记下的时刻（`endedAtMs`）；不给就不记。 */
    readonly atMs?: number;
  }): Promise<TaskBoard>;
  /**
   * Add steps to a board. **All of them or none**: a duplicate id, a dependency or parent that is neither on the board
   * nor in this group, a cycle, or going over `limits.maxNodes` refuses the whole group with
   * `TASKBOARD_PROPOSAL_INVALID`; a parent that already succeeded refuses it with `TASKBOARD_CONFLICT`. The board does
   * not change. A dependency listed twice counts once.
   */
  add(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodes: readonly NodeProposal[];
    readonly scope?: BoardScope;
    /** 不给就用这张表建时拿到的那份。 */
    readonly limits?: BoardLimits;
    /**
     * 这一笔是哪一跑、哪次模型回复写的：Runtime 的板工具从这次调用的归属（`EffectOrigin.run` / `modelCall`）盖上，
     * **从不读工具参数**；App 自己的调用不给。见 {@link BoardRunStamp}。
     */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /**
   * 换依赖。**成环、悬空、自依赖一律拒**，而且图一个字节不动。重复列的只算一条。
   *
   * 只换还没在跑的：`not-started` / `ready`，以及卡住等人的 `blocked`、被取消的 `cancelled`。后两种换完回到「还没开工」
   * 重新算，代次加一（原来那一跑的迟到写被拒）。在跑、在等、待核对、已成功或已失败的不换（失败的用 `retry`）。
   */
  rewire(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    readonly dependsOn: readonly string[];
    /** 这次修订是因哪几条输入；并进节点的 `origins`（合并去重后总数仍不得超上限）。 */
    readonly origins?: readonly InputRef[];
    readonly scope?: BoardScope;
    /** 不给就用这张表建时拿到的那份。 */
    readonly limits?: BoardLimits;
    /**
     * 这一笔是哪一跑、哪次模型回复写的：Runtime 的板工具从这次调用的归属（`EffectOrigin.run` / `modelCall`）盖上，
     * **从不读工具参数**；App 自己的调用不给。见 {@link BoardRunStamp}。
     */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /**
   * 换负责人。**只在它没有人在干时**：`not-started` / `ready`，以及卡住等人的 `blocked`、被取消的 `cancelled`（状态不动）。
   *
   * 在跑、在等或待核对的节点换个名字，等于说这活是另一个人干的——而干活的那个已经在外面留下副作用了；
   * 那种换手走 `handOver`，进展里留下谁交给谁。已成功或已失败的不换。代次加一。
   *
   * `assignee` 给 `undefined` 就是退回「还没定」。
   */
  reassign(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    readonly assignee: BoardAssignee | undefined;
    /** 这次修订是因哪几条输入；并进节点的 `origins`（合并去重后总数仍不得超上限）。 */
    readonly origins?: readonly InputRef[];
    readonly scope?: BoardScope;
    /** 不给就用这张表建时拿到的那份。 */
    readonly limits?: BoardLimits;
    /**
     * 这一笔是哪一跑、哪次模型回复写的：Runtime 的板工具从这次调用的归属（`EffectOrigin.run` / `modelCall`）盖上，
     * **从不读工具参数**；App 自己的调用不给。见 {@link BoardRunStamp}。
     */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /**
   * Pass an unfinished task from its assignee to another: to a subagent that takes it on, or back from one that
   * ended. Unlike `reassign` this works on a task already under way: its state and reports stay as they are, and a
   * report says who handed it to whom and why, so who did what remains on the record.
   */
  handOver(input: {
    readonly ref: ExactRef<"task-board">;
    /** 不给就不比整张板的版本：这一步自己的检查（尝试、代次、状态）就是它的检查。Runtime 自己记账用这一种；模型与人的改图总带着版本。 */
    readonly expectedVersion?: number;
    readonly nodeId: string;
    /** It must still belong to this assignee (`undefined`: to no one); otherwise someone else changed it and nothing happens. */
    readonly from: BoardAssignee | undefined;
    readonly to: BoardAssignee | undefined;
    readonly note: string;
    readonly atMs: number;
    /** The person who handed it over, when a person did (through the App); recorded on the handover entry. */
    readonly human?: HumanPrincipal;
    readonly scope?: BoardScope;
    /** 不给就用这张表建时拿到的那份：说明同样按字数上限截断、进展条数同样只留最近那些。 */
    readonly limits?: BoardLimits;
  }): Promise<TaskBoard>;
  /**
   * 在一个节点上报一条进展，可以顺带把状态改掉。
   *
   * **只报得了自己名下的**：节点写着别人的名字时这一次是明确失败。
   * 没写名字的谁都报得了。
   *
   * 带 `scope`（一跑持着一步时）只报得了持着的那一步，或它直接底下、负责人是本会话、没有活着或待对账尝试的一步
   * （孩子没做完交回来的，父亲自己做完）；孙步骤、别人名下或没定负责人的、有尝试在跑的报 `TASKBOARD_NOT_ASSIGNED`。
   * 和 `abandon` 同一条范围。
   *
   * 进展和状态是**同一次改动**：分两次的话，那条说明落下去之后版本
   * 就变了，紧跟着的状态转换会撞上自己刚造成的冲突。
   */
  report(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    /** 谁报的。**没绑档案就是 `undefined`**，那时报不了别人名下的活。 */
    readonly by: ExactRef<"character"> | undefined;
    /** The reporter's session, when it runs in one: it can report on tasks assigned to that session. */
    readonly session?: ExactRef<"session">;
    /** The reporting person, when a person reports: it can report on tasks assigned to them. */
    readonly human?: HumanPrincipal;
    /** The App itself reports, through its own call: it can report on any task. The model's board tools never set it. */
    readonly app?: true;
    /**
     * A person's decision on a task someone else holds, recorded by the App: it passes the assignee check and is
     * recorded under `human`. Only the App's own calls set it; the model's board tools never do.
     */
    readonly override?: boolean;
    readonly note: string;
    readonly atMs: number;
    /** 顺带改状态。不给就只留一条进展。 */
    readonly to?: NodeState;
    /** 这条进展引用了哪几条输入（至多 `BoardLimits.maxInputRefs` 条）。 */
    readonly inputs?: readonly InputRef[];
    readonly scope?: BoardScope;
    /** 不给就用这张表建时拿到的那份：说明超过 `maxReportChars` 截断，进展只留最近 `maxReportsPerNode` 条。 */
    readonly limits?: BoardLimits;
    /**
     * 这一笔是哪一跑、哪次模型回复写的：Runtime 的板工具从这次调用的归属（`EffectOrigin.run` / `modelCall`）盖上，
     * **从不读工具参数**；App 自己的调用不给。见 {@link BoardRunStamp}。
     */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /** 取消板上所有还没结束的步骤。**已经发生的外部动作不假装撤销。** 每个被取消的节点代次加一。板仍在，照样收新的步骤。 */
  cancelBoard(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
  }): Promise<TaskBoard>;
  /**
   * 删掉一张板和它落盘的每一行；它的键空出来，再开同一个键是一张新的空板。没有这张板（含已经删过的）照样成功，什么都不做。
   *
   * 板上还有在跑的就不删，报 `TASKBOARD_CONFLICT`，板一个字节不动：有步骤上还开着尝试（`dispatching` / `running`，那一跑
   * 还在）、有步骤结果未知等人裁定（`needs-reconciliation`）、有步骤还挂着等待（`wait`）或接续已被认领（`claimed`）。
   * 每条拒绝都有出路：等那一跑结束、裁定那一步、等待了结或接续交回。没做完但没在跑的步骤不拦（删板就是不要它们了），
   * 只等着被认领的接续（`eligible`）也不拦。已经发生的外部动作不随板删掉而撤销，结果未知的写仍在副作用链上对账。
   */
  remove(ref: ExactRef<"task-board">): Promise<void>;
  /**
   * 重来一个没做成的节点（`failed`、卡住等人的 `blocked`、被取消的 `cancelled`）：回到「没开工」（依赖满足就 `ready`），
   * 代次加一（原来那一跑的迟到写被拒），前一次尝试保留，留一条进展说明（可以是空串，超长截断）。
   * 结果未知的（`needs-reconciliation`）先核对，不走这里；成功的不重来。
   */
  retry(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    readonly note: string;
    readonly atMs: number;
    readonly human?: HumanPrincipal;
    readonly limits?: BoardLimits;
  }): Promise<TaskBoard>;
  /**
   * Put down a failed step: the step above it can then succeed without it. The step stays `failed` (a soft mark, with
   * a report saying why), nothing is deleted, and a later `retry` takes it up again.
   *
   * Who: the App (`app: true`), any step; or the run holding the step right above it (`scope`: that step and its
   * generation) — a failed grandchild is put down by whoever holds its parent, and a top-level step only by the App.
   * Refused: `TASKBOARD_NOT_FOUND` (no such step); `TASKBOARD_CONFLICT` (the step is not `failed`, is already put down, or
   * the board moved past `expectedVersion`); `TASKBOARD_NOT_ASSIGNED` (the step is not directly under `scope.node`);
   * `TASKBOARD_STALE_GENERATION` (the held step changed hands); `TASKBOARD_PROPOSAL_INVALID` (neither or both of `app`
   * and `scope`). Nothing changes on a refusal.
   */
  abandon(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    readonly note: string;
    readonly atMs: number;
    readonly app?: true;
    readonly scope?: BoardScope;
    readonly session?: ExactRef<"session">;
    readonly limits?: BoardLimits;
    /**
     * 这一笔是哪一跑、哪次模型回复写的：Runtime 的板工具从这次调用的归属（`EffectOrigin.run` / `modelCall`）盖上，
     * **从不读工具参数**；App 自己的调用不给。见 {@link BoardRunStamp}。
     */
    readonly madeIn?: BoardRunStamp;
  }): Promise<TaskBoard>;
  /** 这个 Runtime 上读得到的所有板（引用）。重启对账要逐块看，App 也用它列板。 */
  refs(): readonly ExactRef<"task-board">[];
  /** 一个 Run 是哪个节点的哪次尝试；没有就是 `undefined`。跨板查。 */
  attemptOf(run: ExactRef<"run">): { readonly board: ExactRef<"task-board">; readonly node: string; readonly attempt: string; readonly generation: number } | undefined;
  /** Cursor identifies the last node, including when it has since left the requested state.
   * Omitting limit selects the default page size. Infinity selects all remaining matches. */
  page(input: {
    readonly ref: ExactRef<"task-board">;
    readonly state?: NodeState;
    readonly limit?: number;
    readonly cursor?: string;
  }): { readonly version: number; readonly nodes: readonly TaskNode[]; readonly cursor: string | undefined };
  /**
   * 订阅图事件。
   *
   * **只发「发生了什么」，不发图正文**：源码、提示、路径、密钥不得
   * 进图正文，事件里同样不得有。回一个退订。
   */
  subscribe(listener: (event: BoardEvent) => void): () => void;
}

/** The board owner supplies only the changed rows and exact generation transitions. */
export interface SessionTransfer {
  readonly from: ExactRef<"session">;
  readonly to: ExactRef<"session">;
  readonly boards?: readonly ExactRef<"task-board">[] | "assigned";
  readonly commit: (
    rows: Parameters<BoardRowStore["putBatch"]>[0],
    moved: readonly (RunBinding & { readonly nextGeneration: number })[],
  ) => Promise<readonly { readonly at: number }[]>;
}

/** 主流程持有完整操作。App 只能取得收窄后的 TaskBoardStore。 */
export interface RunBoard extends TaskBoardStore {
  transferSession(input: SessionTransfer): Promise<void>;
  exclusiveBoards(sessions: ReadonlySet<string>): readonly { readonly ref: ExactRef<"task-board">; readonly version: number }[];
  removeExclusive(sessions: ReadonlySet<string>, board: { readonly ref: ExactRef<"task-board">; readonly version: number }): Promise<void>;
  assertSessionIdle(id: string): void;
  /**
   * 把落盘的那份读回来。**重启后先调它。** 板头列着、盘上却没有（或对不上）的格：那张板不读进来、不补空格，行原样留在盘上，
   * 它的键空着（再开是一张新板）；告诉 `onUnreadable` 是哪张板、缺哪一格，别的板照常读回。
   */
  hydrate(onUnreadable?: (unreadable: { readonly board: string; readonly cell?: number } | undefined) => void): Promise<void>;
  /**
   * 给节点开一次执行尝试（状态 `dispatching`），带稳定的请求键。
   *
   * 同一个节点、同一个请求键、同一个会话再来一次，回原来那次，版本不动；同一个键换了会话是冲突。
   * 节点写着别的会话负责、或另一个会话还有活着的尝试，也是明确失败。终态节点不收。
   *
   * `claim`：节点还没定负责人时，在**同一次写入**里交给 `attempt.session`（代次加一、进展里留一条从「没有人」交给它的记录），
   * 尝试开在新的那一代上。节点已有负责人时 `claim` 什么都不加。
   */
  beginAttempt(input: {
    readonly ref: ExactRef<"task-board">;
    /** 不给就不比整张板的版本：这一步自己的检查（尝试、代次、状态）就是它的检查。Runtime 自己记账用这一种；模型与人的改图总带着版本。 */
    readonly expectedVersion?: number;
    readonly nodeId: string;
    readonly scope?: BoardScope;
    readonly attempt: {
      readonly session: ExactRef<"session">;
      readonly run?: ExactRef<"run">;
      readonly origin?: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> };
      readonly requestKey: string;
      readonly reservation?: string;
    };
    readonly atMs: number;
    readonly limits?: BoardLimits;
    /** 没定负责人的节点在这一次里认领给 `attempt.session`。 */
    readonly claim?: true;
    /**
     * 这一步还不在板上：**同一次写入**里先加上它（规则同 `add`，id 就是 `nodeId`），再在它上面开尝试。加不上、或加上了
     * 开不了（例如依赖还没成功），整次不落：板上不会留一步没人跑的。派子任务的新步骤和 `board-open` 的新步骤走这一条。
     */
    readonly add?: NodeProposal;
    /**
     * 这一步写着 `from`（会话、角色或没有人）：**同一次写入**里把它交给 `attempt.session`（换代、进展里留一条交接），再开
     * 尝试。写着的已经不是 `from` 就 `TASKBOARD_NOT_ASSIGNED`，零写入。派子任务点名一步交给孩子走这一条。
     */
    readonly take?: { readonly from: BoardAssignee | undefined; readonly note: string };
  }): Promise<TaskBoard>;
  /**
   * 把 Run 绑到 `dispatching` 的尝试上，尝试转 `running`。同一个 Run 再绑一次回原样。
   *
   * `start`：节点还不是 `running`（`ready` / `waiting`）时在**同一次写入**里带到 `running`；带不过去（依赖没满足等）
   * 整次失败，尝试仍是 `dispatching`。节点在开尝试之后换了代，报 `TASKBOARD_STALE_GENERATION`，图零变化。
   */
  bindAttempt(input: {
    readonly ref: ExactRef<"task-board">;
    /** 不给就不比整张板的版本：这一步自己的检查（尝试、代次、状态）就是它的检查。Runtime 自己记账用这一种；模型与人的改图总带着版本。 */
    readonly expectedVersion?: number;
    readonly nodeId: string;
    readonly attemptId: string;
    readonly run: ExactRef<"run">;
    /** 绑上的同时把节点带到 `running`。 */
    readonly start?: true;
  }): Promise<TaskBoard>;
  /**
   * 一次尝试收场：`settled`（正常）、`refused`（没派出去）、`needs-reconciliation`（结果说不清）。
   * 只能从 `dispatching` / `running` 来；已经收场的再收同一个状态回原样。
   */
  recordReceipt(input: {
    readonly ref: ExactRef<"task-board">;
    readonly scope: BoardScope;
    readonly session: string;
    readonly run: string;
    readonly attemptId: string;
    readonly receipt: NodeAttemptReceipt;
  }): Promise<void>;
  settleAttempt(input: {
    readonly ref: ExactRef<"task-board">;
    /** 不给就不比整张板的版本：这一步自己的检查（尝试、代次、状态）就是它的检查。Runtime 自己记账用这一种；模型与人的改图总带着版本。 */
    readonly expectedVersion?: number;
    readonly nodeId: string;
    readonly attemptId: string;
    readonly state: "settled" | "refused" | "needs-reconciliation";
    readonly reason?: { readonly code: string; readonly note?: string };
    readonly atMs: number;
  }): Promise<TaskBoard>;
  /**
   * 记下 App 协作口给的不透明预算预留引用：只在还是 `dispatching` 的那次尝试上、且还没有预留时。
   * 同一个引用再记一次回原样；换一个引用或尝试已不在 `dispatching` 是冲突。
   */
  reserveAttempt(input: {
    readonly ref: ExactRef<"task-board">;
    /** 不给就不比整张板的版本：这一步自己的检查（尝试、代次、状态）就是它的检查。Runtime 自己记账用这一种；模型与人的改图总带着版本。 */
    readonly expectedVersion?: number;
    readonly nodeId: string;
    readonly attemptId: string;
    readonly reservation: string;
  }): Promise<TaskBoard>;
  /**
   * 登记等待的第一步：在跑着的节点上写下 `wait` 引用和一条 `armed` 的接续（**同一次写入**）。
   *
   * 节点必须是 `running`、位置的代次对得上（`TASKBOARD_STALE_GENERATION`）；节点上已经有 `armed` 的接续就是
   * `WAIT_ALREADY_ARMED`（要换先取消）。写下去才返回；写不下去图一个字节不动。`eligible` 等已落定的旧接续被新的换掉。
   * 不比整张板的版本：别的节点随时在动，位置的代次就是这一步的检查。
   *
   * `ends`：只写 `wait` 引用（带 `ends`），不写接续。这一步上有活着的尝试、或接续还在路上（`eligible` / `claimed`）时拒绝
   * （`TASKBOARD_CONFLICT` / `TASKBOARD_CONTINUATION_CONFLICT`）：了结步骤的等待只挂在没有人跑、也没有人要接着干的步骤上。
   */
  armWait(input: {
    readonly ref: ExactRef<"task-board">;
    /** 挂在哪个节点的哪一代：就是登记等待的那一跑绑定的位置。 */
    readonly scope: BoardScope;
    readonly wait: ExactRef<"wait">;
    /** 等待满足之后接着干的会话。 */
    readonly target: ExactRef<"session">;
    readonly auto: boolean;
    /** 等待了结这一步，没有接续。 */
    readonly ends?: true;
  }): Promise<TaskBoard>;
  /**
   * 等待落定（或取消）之后，节点这边跟着的一步：接续从 `armed` 走到下一个状态，`wait` 引用清掉。
   *
   * - `satisfied`、或 `failed` / `expired` 且 `onFailure: "continue"` → `eligible`；
   * - `failed` / `expired` 且 `onFailure: "block"` → `blocked`，挂着等待的（`waiting`）节点跟着 `blocked`；
   * - `needs-reconciliation` → 接续与（`waiting` 的）节点都进 `needs-reconciliation`；
   * - `cancelled` → 接续 `cancelled`，`waiting` 的节点回 `ready`（没有活着的尝试，等人或 App 再开一跑）；
   * - `result-first`：登记时结果已经先到、直接交回了调用 → 接续 `cancelled`（原因 `RESULT_FIRST`），节点不动。
   *
   * 了结步骤的等待（`wait.ends`）没有接续，`running` 的节点跟着它走：`satisfied` → `succeeded`；`failed` / `expired` →
   * `failed`（`onFailure: "block"` 时 `blocked`）；`needs-reconciliation` → `needs-reconciliation`；`cancelled` 节点不动。
   * 结束的时刻是 `atMs`。节点已经不是 `running`（人挡下了、改了）就只清掉引用。
   *
   * 节点不再持有这个等待（已换新引用、已被交接作废）就什么都不动，回原样——迟到的落定不改图。等待的引用就是它的检查，
   * 不比整张板的版本。
   */
  settleWait(input: {
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
    readonly wait: ExactRef<"wait">;
    readonly outcome: WaitSettlement;
    readonly onFailure: "block" | "continue";
    readonly reason?: { readonly code: string; readonly note?: string };
    /** 等待落定的时刻：了结步骤的等待用它记节点结束的时刻。 */
    readonly atMs?: number;
  }): Promise<TaskBoard>;
  /**
   * 占用一条 `eligible` 的接续：用接续身份与它自己的 `revision` 做 CAS，不比整张板的版本、不动节点代次。几个结果同时到、
   * 加上人点「继续」，只有一个占得到；接续已经不是 `eligible`、或 revision 对不上，报 `TASKBOARD_CONTINUATION_CONFLICT`。
   */
  claimContinuation(input: {
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
    readonly continuationId: string;
    readonly revision: number;
    readonly claim: ContinuationClaim;
  }): Promise<TaskBoard>;
  /**
   * 占用没走到起跑：交给的那一跑没吃到就结束、重开时没有开跑记录 → 回 `eligible`；起跑被拒 → `blocked`；
   * 读不清 → `needs-reconciliation`。CAS 同上，只从 `claimed` 走。
   */
  releaseContinuation(input: {
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
    readonly continuationId: string;
    readonly revision: number;
    readonly to: "eligible" | "blocked" | "needs-reconciliation";
    readonly reason?: { readonly code: string; readonly note?: string };
  }): Promise<TaskBoard>;
  /** 接续起来了：`claimed` → `started`，记下接着干的那一跑。CAS 同上。 */
  beginContinuation(input: {
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
    readonly continuationId: string;
    readonly revision: number;
    readonly run: ExactRef<"run">;
  }): Promise<TaskBoard>;
  /**
   * 续跑把一个子任务的那一步交回它自己（113-7 G2）：续跑是同一个子任务的又一次尝试，要落在原来那一步上。
   * - 已结束的（`succeeded` / `failed` / `cancelled`）和卡住等人的 `blocked`：回到「没开工」（依赖满足就 `ready`），
   *   代次加一，交给 `session`。**只有这条路重开做成了的那一步**；`retry` 与模型的板工具照旧「成功的不重来」。
   * - 没结束、在别人手里（交还给了派出方）或没人：换手给 `session`，代次加一。
   * - 已经在 `session` 手里、没结束：负责人不变，代次也加一。
   * 每次续跑都落在新的一代上：同一个子会话前一跑的迟到写因此被拒，不会改写这一次尝试。
   * 结果未知的（`needs-reconciliation`）先核对、挂着等待的（`waiting`）归等待模块：都报 `TASKBOARD_CONFLICT`，板一个字节不动。
   * 前一次尝试与进展都留着，另留一条进展说明（超长截断）。
   */
  resume(input: {
    readonly beforeResume?: () => void;
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
    readonly session: ExactRef<"session">;
    readonly note: string;
    readonly atMs: number;
    readonly limits?: BoardLimits;
  }): Promise<TaskBoard>;
  /**
   * 续跑把那一步交回孩子之后一次尝试都没开成（起跑被拒）：那一步回到续跑之前的样子——状态、负责人、结束时刻——只多
   * 一代和一条进展。所以一步原来做成了，续跑没起来也还是做成了，它上面的父步骤不会因此被挂住。
   * 不是这次续跑换到的那一代、或这一代已经开过尝试，报 `TASKBOARD_CONFLICT`，板一个字节不动。
   */
  abandonResume(input: {
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
    readonly generation: number;
    readonly note: string;
    readonly atMs: number;
    readonly limits?: BoardLimits;
  }): Promise<TaskBoard>;
  /**
   * 续跑把哪几步交回了孩子、还没开尝试（读回来的也算）：重启后这几步的那一跑不会再起来，按 `abandonResume` 放回去。只读。
   */
  unstartedResumes(): readonly { readonly ref: ExactRef<"task-board">; readonly nodeId: string; readonly generation: number }[];
  /**
   * 这个位置还认不认：`ref` 板上的 `scope.node` 还在、代次没变，否则报 `TASKBOARD_STALE_GENERATION`。只读、同步。
   *
   * 改的不是这个节点所在的那块板时（例如一跑绑在项目板的节点上，却要写它自己新开的计划板），
   * 写入方在**同一个同步段里**先问这一句再写，两步之间没有别的调用能插进来。
   */
  canDeliverWait(source: BoardScope & { readonly board: string; readonly continuationId: string }, session: string): boolean;
  assertScope(ref: ExactRef<"task-board">, scope: BoardScope): void;
}


/** 图上发生了什么。**订阅拿到的就是这个**，有界。`board` is the id of the board it happened on. */
export type BoardEvent = BoardChange & { readonly board: string };
export

  type BoardChange =
  | { readonly type: "node-state"; readonly nodeId: string; readonly to: NodeState }
  | { readonly type: "node-added"; readonly nodeId: string }
  | { readonly type: "rewired"; readonly nodeId: string }
  | { readonly type: "reassigned"; readonly nodeId: string }
  | { readonly type: "handed-over"; readonly nodeId: string }
  /** 有人报了一条。**不带那句说明**——事件里只有身份和状态。 */
  | { readonly type: "node-reported"; readonly nodeId: string }
  | { readonly type: "board-cancelled" }
  /** 整张板删掉了（`remove`）：之后读它报 `TASKBOARD_NOT_FOUND`。 */
  | { readonly type: "board-removed" }
  /** 一次执行尝试开了、绑了 Run 或收场了。**不带原因的正文。** */
  | { readonly type: "attempt"; readonly nodeId: string; readonly attempt: string; readonly state: AttemptState }
  /** 一个失败的节点被重试。 */
  | { readonly type: "retried"; readonly nodeId: string }
  /** 节点上的接续变了：登记等待（`armed`）、落定、取消。 */
  | { readonly type: "wait"; readonly nodeId: string; readonly state: ContinuationState };


/**
 * 一个等待怎么收的场，节点这边按它写接续（`TaskBoardStore.settleWait`）。`continued`：人（或 App）不再等、提前继续——
 * 等待记取消，接续直接 `eligible`。
 */
export type WaitSettlement = "satisfied" | "failed" | "expired" | "cancelled" | "needs-reconciliation" | "result-first" | "continued";


export

  interface Held {
  readonly ref: ExactRef<"task-board">;
  version: number;
  nodes: Map<string, TaskNode>;
  order: string[];
  readonly key: string;
  readonly keepFinished?: number;
  /** Run id → 它是哪个节点的哪次尝试。 */
  runs: Map<string, RunEntry>;
  /**
   * 续跑交回孩子之前那一步的样子，按节点记，带续跑换到的那一代。续跑一次尝试都没开成时（`abandonResume`）按它放回去。
   * 那一步开了尝试（续跑起来了）、换了代或被裁掉时删掉。随那一格落盘：续跑交回之后、起跑之前进程没了，重启后放回去
   * （`attempt-recovery.ts` 的 `restoreUnstartedResumes`）。
   */
  resumed: Map<string, ResumedFrom>;
  /** 落盘的那一份在存储里的样子。没有存储时照样记，只是不用。 */
  stored: StoredState;
  /** 一次改图的草稿：它是哪一张在用的板的副本。落盘成功才换进那一张；只写和它比变了的格。 */
  readonly source?: Held;
}
/** 板头那一行与各格那一行此刻的存储版本（`0`：还没写过），各格的号，下一格用的号。 */
export interface StoredState {
  head: number;
  nextCell: number;
  readonly cells: Map<string, { readonly cell: number; readonly at: number }>;
}
/** 续跑之前那一步的状态与负责人，带续跑换到的那一代。 */
export interface ResumedFrom {
  readonly generation: number;
  readonly state: NodeState;
  readonly assignee: BoardAssignee | undefined;
  readonly endedAtMs: number | undefined;
  readonly abandoned: TaskNode["abandoned"];
}
/** 允许的状态转换。**终态不可改写。** */
export const ALLOWED: Readonly<Record<NodeState, readonly NodeState[]>> = {
  "not-started": ["ready", "cancelled"],
  ready: ["running", "cancelled"],
  running: ["succeeded", "failed", "cancelled", "blocked", "waiting", "needs-reconciliation"],
  blocked: ["ready", "cancelled", "failed"],
  waiting: ["running", "ready", "blocked", "cancelled", "needs-reconciliation"],
  "needs-reconciliation": ["ready", "failed", "cancelled"],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export function isTerminal(state: NodeState): boolean {
  return state === "succeeded" || state === "failed" || state === "cancelled";
}
