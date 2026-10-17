import {
  createPrologueError,
  fingerprintText,
  mintRef,
  stableStringify,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { InputRef } from "../../session/core/index.js";

/**
 * 一个节点的 `origins`、一条报告的 `inputs` 各自最多能指向几条输入。
 *
 * **硬上限，不进配置**；超出时整次拒绝（`TASKBOARD_PROPOSAL_INVALID`），图一个字节不动，不截断、不挑前几条。
 */
export const MAX_BOARD_INPUT_REFS = 8;
const INPUT_REF_FIELD_CHARS = 200;
const ATTEMPT_KEY_CHARS = 200;

/**
 * 外面给的输入引用，收成规整的一份：形状对（两个非空、有界的字符串）、去重、不超上限。
 * 多余的键丢掉，只留 `session` 和 `input`。`already` 是节点上已有的，合并后的总数才与上限比。
 */
function inputRefs(
  given: readonly InputRef[] | undefined,
  where: string,
  already: readonly InputRef[] = [],
): readonly InputRef[] {
  const kept: InputRef[] = [...already];
  const known = new Set(kept.map((one) => `${one.session}\u0000${one.input}`));
  for (const one of given ?? []) {
    const ref = one as { session?: unknown; input?: unknown } | null;
    const session = ref?.session;
    const input = ref?.input;
    if (typeof session !== "string" || typeof input !== "string" || session.length < 1 || input.length < 1
        || session.length > INPUT_REF_FIELD_CHARS || input.length > INPUT_REF_FIELD_CHARS) {
      throw createPrologueError(
        "TASKBOARD_PROPOSAL_INVALID",
        `${where} has an input reference that is not a { session, input } pair of short, non-empty strings; nothing changed.`,
      );
    }
    const key = `${session}\u0000${input}`;
    if (known.has(key)) continue;
    known.add(key);
    kept.push({ session, input });
  }
  if (kept.length > MAX_BOARD_INPUT_REFS) {
    throw createPrologueError(
      "TASKBOARD_PROPOSAL_INVALID",
      `${where} would point at ${String(kept.length)} inputs, over the limit of ${String(MAX_BOARD_INPUT_REFS)}; nothing changed.`,
    );
  }
  return kept;
}

/** 节点上 `origins` 这一栏：有才带，没有就不带这一栏（盘上的形状不变）。 */
function originsField(given: readonly InputRef[] | undefined, where: string): { readonly origins?: readonly InputRef[] } {
  const refs = inputRefs(given, where);
  return refs.length === 0 ? {} : { origins: refs };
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

/**
 * 节点上的一次执行尝试：哪个 Session / Run 在干这个节点、开在第几代。
 *
 * **只存引用，不抄 Run 的终态**——Run 的真实状态、用量、回执归 Session / Agent / Effect。
 * `origin` 只说明是谁派出的，不是授权。
 */
export interface NodeAttempt {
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

/**
 * 一次来自执行的改图所在的位置：它绑定的节点，和它持有的代次。
 * 代次对不上就是 `TASKBOARD_STALE_GENERATION`，图一个字节不动。
 */
export interface BoardScope {
  readonly node: string;
  readonly generation: number;
}

/**
 * App 开跑时说的：这一跑绑在哪块板的哪个节点上（`startAgentRun({ collaboration })`）。
 * 受信装配给的，不从模型参数读。
 */
export interface AgentCollaboration {
  readonly board: string;
  readonly node: string;
}

/**
 * 一跑**实际**绑着的位置：板、节点，和开跑那一刻节点的代次。板工具、`acknowledge-inputs` 的执行体都从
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
}

/** An assignee in a few words, for messages and for reading the board. */
export function describeAssignee(assignee: BoardAssignee | undefined): string {
  if (assignee === undefined) return "no one";
  return `${assignee.kind === "human" ? "person" : assignee.kind} ${assignee.id}`;
}

/** Whether this reporter is the node's assignee (or the node has none). */
export function reportsFor(assignee: BoardAssignee | undefined, reporter: BoardReporter): boolean {
  if (assignee === undefined) return true;
  if (assignee.kind === "character") return reporter.by?.id === assignee.id;
  if (assignee.kind === "session") return reporter.session?.id === assignee.id;
  return reporter.human?.id === assignee.id;
}

export interface NodeProposal {
  readonly id: string;
  readonly title: string;
  /** 依赖的节点 id。**没满足不得调度。** */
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
   * 这个节点因哪几条输入而新增（至多 `MAX_BOARD_INPUT_REFS` 条）。只是指向：输入归 Session，图不存它的状态。
   * 不给就是没有。
   */
  readonly origins?: readonly InputRef[];
}

export interface BoardProposal {
  readonly nodes: readonly NodeProposal[];
  /**
   * 同一个键同一份内容再来一次，**回原来那一张**，不长第二张。
   *
   * 不给就是每次一张新板。这一栏是给**模型那条路**的：它会重试，而
   * 「重试一次多一张板」意味着它接着干活的那张不是别人在看的那张。
   * App 自己调的时候手上就有引用，用不着这一栏。
   */
  readonly idempotencyKey?: string;
  /**
   * A board that stays open: it does not end when its nodes do, may start empty, and keeps only the `keepFinished`
   * finished nodes added most recently (plus any an unfinished node still waits on). For a long-lived shared board,
   * such as a project's list of work under way.
   */
  readonly standing?: { readonly keepFinished: number };
}

/**
 * 节点上的一条进展。**有界。**
 *
 * 它是「另一个角色读得到别人干到哪」的唯一来源——只有终态的话，一个
 * 正在跑的节点在别人眼里和没开工没有区别。
 */
export interface NodeReport {
  /** 谁报的。**没绑档案就是没有人**，不编一个。 */
  readonly by: ExactRef<"character"> | undefined;
  /** The session the report came from, when the reporter runs in one. */
  readonly session?: ExactRef<"session">;
  /** The person who reported, when a person did. */
  readonly human?: HumanPrincipal;
  /** Set when this entry records the task passing from one assignee to another. */
  readonly handover?: { readonly from: BoardAssignee | undefined; readonly to: BoardAssignee | undefined };
  /** 一句有界的说明。**正文不进图**，大正文走资源引用。 */
  readonly note: string;
  readonly atMs: number;
  /** 这条进展引用了哪几条输入（至多 `MAX_BOARD_INPUT_REFS` 条）；只是指向。 */
  readonly inputs?: readonly InputRef[];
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
  /** 执行尝试，早的在前。有界：保留第一次和最近的几次（`BoardLimits.maxAttemptsPerNode`）。 */
  readonly attempts: readonly NodeAttempt[];
  /**
   * 这一步最后一次被改时整张板的版本（P2k，按节点判冲突）。带版本的改图只看这次碰到的那几步：它们没有在给的版本之后
   * 被改过，别处怎么动都不冲突。每次落盘时，凡这一版里换了的节点都记成新的版本；P2k 之前落盘的节点读回时没有这一栏，
   * 按「在落盘那一版刚被改过」算。
   */
  readonly changedAt?: number;
  /**
   * 这个节点因哪几条输入而新增或修订，早的在前（至多 `MAX_BOARD_INPUT_REFS` 条，修订时累计）。
   * 只是指向：输入的读到、说明、带走都在 Session 的账上。没有就不带这一栏。
   */
  readonly origins?: readonly InputRef[];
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
export type ContinuationClaim = { readonly mode: "deliver"; readonly run: ExactRef<"run"> } | { readonly mode: "start" };

/** 还在路上、步骤换了代次就作废的那几档；`started` 已经交出去了，不再改写。 */
const LIVE_CONTINUATION: readonly ContinuationState[] = ["armed", "eligible", "claimed"];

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
  /** `blocked` / `needs-reconciliation` / `cancelled` 的原因。 */
  readonly reason?: { readonly code: string; readonly note?: string };
}

export interface TaskBoard {
  readonly ref: ExactRef<"task-board">;
  /** 图的版本。**改节点要带它。** */
  readonly version: number;
  readonly nodes: readonly TaskNode[];
  /** 整张图到终态之后**拒绝新的改图**。 */
  readonly terminal: boolean;
}

export interface BoardLimits {
  /** 一张图最多几个节点。**超预算整张拒绝。** */
  readonly maxNodes: number;
  /**
   * 一个节点上留多少条进展。**满了丢最早的那条。**
   *
   * 不设上限的话，一个跑了两百轮的节点会把整段过程堆在执行真相上，
   * 而这张图是要被读、被落盘、被别的角色翻页看的。
   */
  readonly maxReportsPerNode: number;
  /**
   * 一条进展多长。**超了是明确失败，不是悄悄截断**——图上留半句话，
   * 读的人不知道后面还有。
   */
  readonly maxReportChars: number;
  /** 一个节点上保留几次执行尝试：第一次加最近的。 */
  readonly maxAttemptsPerNode: number;
}

export const DEFAULT_BOARD_LIMITS: BoardLimits = {
  maxNodes: 200,
  maxReportsPerNode: 20,
  maxReportChars: 500,
  maxAttemptsPerNode: 10,
};

/**
 * 这张表落盘要用到的那两件事。**只要这两样**——完整合同在 `runtime/`，
 * 从这里 import 回去会成环（§3.6）。装配根把真的那一份传进来。
 */
interface BoardRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredBoard;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly value: StoredBoard }[]>;
}

/**
 * 落盘的那一份。
 *
 * **引用和 Map 都不直接存**：引用是这个进程铸的，Map 序列化不出来。
 * 存 id 和一份有序的节点数组，读回来时重新铸、重新建表。
 */
export interface StoredBoard {
  readonly id: string;
  readonly version: number;
  readonly nodes: readonly TaskNode[];
  /**
   * 吸入时那个键，和当时那份提案的指纹。
   *
   * **两样一起落盘**：重启后凭键去重（否则「不双份」只在本进程成立），
   * 凭指纹认出「同一个键换了内容」。指纹不能事后从节点算——节点会随
   * 干活变，而要比的是当初提的那一份。
   */
  readonly intake?: { readonly key: string; readonly fingerprint: string };
  /** Set for a standing board; see `BoardProposal.standing`. */
  readonly standing?: { readonly keepFinished: number };
  /** Run → 尝试索引：不随尝试列表的裁剪丢，跟节点同生命周期。 */
  readonly runs?: readonly RunEntry[];
}

/** 一个 Run 是哪个节点的哪次尝试（`TaskBoardStore.attemptOf` 读的就是它）。 */
export interface RunEntry {
  readonly run: string;
  readonly node: string;
  readonly attempt: string;
  readonly generation: number;
}

export interface TaskBoardStore {
  /** 把落盘的那份读回来。**重启后先调它。** */
  hydrate(): Promise<void>;
  /**
   * 进图。
   *
   * **整张成功或整张为零。** 环、悬空依赖、重复边、超预算、缺失败策略，
   * 一个节点都不写，版本号不变。
   */
  admit(proposal: BoardProposal, limits?: BoardLimits): Promise<TaskBoard>;
  get(ref: ExactRef<"task-board">): TaskBoard;
  /**
   * The unfinished tasks a session holds, board by board: its own plan's, and those another session handed to it.
   * Read-only; a board with none is left out.
   */
  assignedTo(session: ExactRef<"session">): readonly { readonly ref: ExactRef<"task-board">; readonly standing: boolean; readonly nodes: readonly TaskNode[] }[];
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
   * 加一个节点。
   *
   * 单开一个入口而不是「再 admit 一次」：`admit` 是整张成功或整张为
   * 零，而这里改的是一张**已经在跑的图**——两件事的失败方式不一样。
   * **终态图拒绝一切新的改图。**
   */
  addNode(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly node: NodeProposal;
    readonly scope?: BoardScope;
  }): Promise<TaskBoard>;
  /** 换依赖。**成环、悬空、自依赖一律拒**，而且图一个字节不动。 */
  rewire(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
    readonly nodeId: string;
    readonly dependsOn: readonly string[];
    /** 这次修订是因哪几条输入；并进节点的 `origins`（合并去重后总数仍不得超上限）。 */
    readonly origins?: readonly InputRef[];
    readonly scope?: BoardScope;
  }): Promise<TaskBoard>;
  /**
   * 换负责人。**只在它还没开工时。**
   *
   * 已经在跑、或者已经到终态的节点换个名字，等于说这活是另一个人干
   * 的——而干活的那个已经在外面留下副作用了。同「已经开工的不换依赖」。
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
    /** 不给就用默认上界：说明同样受字数上限、进展条数同样只留最近那些。 */
    readonly limits?: BoardLimits;
  }): Promise<TaskBoard>;
  /**
   * 在一个节点上报一条进展，可以顺带把状态改掉。
   *
   * **只报得了自己名下的**：节点写着别人的名字时这一次是明确失败。
   * 没写名字的谁都报得了。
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
    /**
     * A person's decision on a task someone else holds, recorded by the App: it passes the assignee check and is
     * recorded under `human`. Only the App's own calls set it; the model's board tools never do.
     */
    readonly override?: boolean;
    readonly note: string;
    readonly atMs: number;
    /** 顺带改状态。不给就只留一条进展。 */
    readonly to?: NodeState;
    /** 这条进展引用了哪几条输入（至多 `MAX_BOARD_INPUT_REFS` 条）。 */
    readonly inputs?: readonly InputRef[];
    readonly scope?: BoardScope;
    readonly limits?: BoardLimits;
  }): Promise<TaskBoard>;
  /** 取消整张图。**已经发生的外部动作不假装撤销。** 每个被取消的节点代次加一。 */
  cancelBoard(input: {
    readonly ref: ExactRef<"task-board">;
    readonly expectedVersion: number;
  }): Promise<TaskBoard>;
  /**
   * 给节点开一次执行尝试（状态 `dispatching`），带稳定的请求键。
   *
   * 同一个节点、同一个请求键、同一个会话再来一次，回原来那次，版本不动；同一个键换了会话是冲突。
   * 节点写着别的会话负责、或另一个会话还有活着的尝试，也是明确失败。终态节点不收。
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
  }): Promise<TaskBoard>;
  /** 把 Run 绑到 `dispatching` 的尝试上，尝试转 `running`。同一个 Run 再绑一次回原样。 */
  bindAttempt(input: {
    readonly ref: ExactRef<"task-board">;
    /** 不给就不比整张板的版本：这一步自己的检查（尝试、代次、状态）就是它的检查。Runtime 自己记账用这一种；模型与人的改图总带着版本。 */
    readonly expectedVersion?: number;
    readonly nodeId: string;
    readonly attemptId: string;
    readonly run: ExactRef<"run">;
  }): Promise<TaskBoard>;
  /**
   * 一次尝试收场：`settled`（正常）、`refused`（没派出去）、`needs-reconciliation`（结果说不清）。
   * 只能从 `dispatching` / `running` 来；已经收场的再收同一个状态回原样。
   */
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
   * 占用一条 `eligible` 的接续：用接续自己的 `revision` 做 CAS，不比整张板的版本、不动节点代次。几个结果同时到、
   * 加上人点「继续」，只有一个占得到；接续已经不是 `eligible`、或 revision 对不上，报 `TASKBOARD_CONTINUATION_CONFLICT`。
   */
  claimContinuation(input: {
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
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
    readonly revision: number;
    readonly to: "eligible" | "blocked" | "needs-reconciliation";
    readonly reason?: { readonly code: string; readonly note?: string };
  }): Promise<TaskBoard>;
  /** 接续起来了：`claimed` → `started`，记下接着干的那一跑。CAS 同上。 */
  beginContinuation(input: {
    readonly ref: ExactRef<"task-board">;
    readonly nodeId: string;
    readonly revision: number;
    readonly run: ExactRef<"run">;
  }): Promise<TaskBoard>;
  /**
   * 重试一个明确失败的节点：回到「没开工」（依赖满足就 `ready`），代次加一，前一次尝试保留，留一条进展说明。
   * 结果未知的先核对，不走这里。只在不会到终态的板（常驻板）上有意义：终态板不收任何改图。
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
   * 这个位置还认不认：`ref` 板上的 `scope.node` 还在、代次没变，否则报 `TASKBOARD_STALE_GENERATION`。只读、同步。
   *
   * 改的不是这个节点所在的那块板时（例如一跑绑在项目板的节点上，却要写它自己新开的计划板），
   * 写入方在**同一个同步段里**先问这一句再写，两步之间没有别的调用能插进来。
   */
  assertScope(ref: ExactRef<"task-board">, scope: BoardScope): void;
  /** 这个 Runtime 上读得到的所有板（引用）。重启对账要逐块看，App 也用它列板。 */
  refs(): readonly ExactRef<"task-board">[];
  /** 一个 Run 是哪个节点的哪次尝试；没有就是 `undefined`。跨板查。 */
  attemptOf(run: ExactRef<"run">): { readonly board: ExactRef<"task-board">; readonly node: string; readonly attempt: string; readonly generation: number } | undefined;
  /**
   * 按状态分页列节点。
   *
   * 一张两百个节点的图整份塞进一次回答里，读的人和模型都用不上。
   */
  page(input: {
    readonly ref: ExactRef<"task-board">;
    readonly state?: NodeState;
    readonly limit?: number;
    readonly cursor?: string;
  }): { readonly nodes: readonly TaskNode[]; readonly cursor: string | undefined };
  /**
   * 订阅图事件。
   *
   * **只发「发生了什么」，不发图正文**：源码、提示、路径、密钥不得
   * 进图正文，事件里同样不得有。回一个退订。
   */
  subscribe(listener: (event: BoardEvent) => void): () => void;
}

/** 图上发生了什么。**订阅拿到的就是这个**，有界。`board` is the id of the board it happened on. */
export type BoardEvent = BoardChange & { readonly board: string };

type BoardChange =
  | { readonly type: "node-state"; readonly nodeId: string; readonly to: NodeState }
  | { readonly type: "node-added"; readonly nodeId: string }
  | { readonly type: "rewired"; readonly nodeId: string }
  | { readonly type: "reassigned"; readonly nodeId: string }
  | { readonly type: "handed-over"; readonly nodeId: string }
  /** 有人报了一条。**不带那句说明**——事件里只有身份和状态。 */
  | { readonly type: "node-reported"; readonly nodeId: string }
  | { readonly type: "board-cancelled" }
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

/** 一页最多几个。 */
export const MAX_BOARD_PAGE = 50;

interface Held {
  readonly ref: ExactRef<"task-board">;
  version: number;
  nodes: Map<string, TaskNode>;
  order: string[];
  /** 吸入时那个键与提案指纹。**没给键就是没有**，那时它不参与去重。 */
  readonly intake: { readonly key: string; readonly fingerprint: string } | undefined;
  readonly standing?: { readonly keepFinished: number };
  /** Run id → 它是哪个节点的哪次尝试。 */
  runs: Map<string, RunEntry>;
  /** 一次改图的草稿：它是哪一张在用的板的副本。落盘成功才换进那一张。 */
  readonly source?: Held;
}

/** 允许的状态转换。**终态不可改写。** */
const ALLOWED: Readonly<Record<NodeState, readonly NodeState[]>> = {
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

/** 已经收场了的那三档。终态不改写，也不再收进展。 */
function isTerminal(state: NodeState): boolean {
  return state === "succeeded" || state === "failed" || state === "cancelled";
}

export function createTaskBoardStore(
  newId: () => string,
  /** 落在哪。**不给就是不落盘**，和以前一样是个纯内存表。 */
  store?: BoardRowStore,
): TaskBoardStore {
  const boards = new Map<string, Held>();
  /**
   * 吸入过的键 → 那张板的 id。
   *
   * 跟着板一起落盘，`hydrate` 里重建——**否则「重启后不双份」只在
   * 本进程成立**：崩一次之后同一个键会再长一张。
   */
  const admitted = new Map<string, string>();
  const scope = { kind: "global" } as const;
  /** Run id → 它所在板的 id。 */
  const runOwner = new Map<string, string>();
  /** 这一版代码认的行形状。 */
  const SHAPE = 1;
  /**
   * 落盘那一行的版本号。**恒等于 1。**
   *
   * 存储那一层的「版本」是**形状指纹**：一个 id 的每个版本是一条独立
   * 记录，正是为了让一次冻住的引用永远指向同一份东西。图的 `version`
   * 不是那个意思——它是 CAS 计数，每改一个节点就加一。
   *
   * 拿它当存储版本的话，一张十二个节点的图跑完会在盘上留下二十五
   * 条记录，而 `list` 是按记录 id **字典序**回来的：`v1, v10, v11 …
   * v2, v20 … v9`。读回来时同一个 id 后写覆盖前写，于是最后落定的是
   * `v9` ——一张跑完的图重启之后显示只做了三分之一，而调度器会把
   * 那八个已经跑过的节点**再派一遍**。
   */
  const ROW_VERSION = 1;

  /**
   * A standing board forgets its oldest finished nodes past its limit, never one an unfinished node still waits on;
   * finished nodes that pointed at a forgotten one no longer do. Runs before every write, so what is kept is saved.
   */
  const prune = (held: Held): void => {
    if (held.standing === undefined) return;
    const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
    const waitedOn = new Set(nodes.filter((node) => !isTerminal(node.state)).flatMap((node) => node.dependsOn));
    const finished = nodes.filter((node) => isTerminal(node.state) && !waitedOn.has(node.id));
    const drop = new Set(finished.slice(0, Math.max(0, finished.length - held.standing.keepFinished)).map((node) => node.id));
    if (drop.size < 1) return;
    held.order = held.order.filter((id) => !drop.has(id));
    for (const id of drop) held.nodes.delete(id);
    for (const [run, entry] of held.runs) {
      if (drop.has(entry.node)) held.runs.delete(run);
    }
    for (const id of held.order) {
      const node = held.nodes.get(id) as TaskNode;
      if (node.dependsOn.some((dep) => drop.has(dep))) {
        held.nodes.set(id, { ...node, dependsOn: node.dependsOn.filter((dep) => !drop.has(dep)) });
      }
    }
  };

  /**
   * 落盘，然后才换进在用的板。**改图先在副本上算出新的一版，写下去成功才算数**：写不下去，在用的板一个字节不动，
   * 内存与盘上不会分叉。给的是在用的板本身（建新板）就只落盘。
   */
  const save = async (held: Held): Promise<void> => {
    prune(held);
    stamp(held);
    await persist(held);
    const live = held.source;
    if (live === undefined) return;
    live.version = held.version;
    live.nodes = held.nodes;
    live.order = held.order;
    live.runs = held.runs;
    for (const [run, board] of runOwner) if (board === live.ref.id && !live.runs.has(run)) runOwner.delete(run);
    for (const run of live.runs.keys()) runOwner.set(run, live.ref.id);
  };

  /**
   * 这一版里换了的节点记下这一版（节点不可变，改了就是换了一个对象）。新建的板，每个节点都是这一版。
   */
  const stamp = (held: Held): void => {
    const before = held.source?.nodes;
    for (const id of held.order) {
      const node = held.nodes.get(id) as TaskNode;
      if (before?.get(id) === node || node.changedAt === held.version) continue;
      held.nodes.set(id, { ...node, changedAt: held.version });
    }
  };

  const persist = async (held: Held): Promise<void> => {
    if (store === undefined) {
      return;
    }
    await store.put({
      scope,
      id: held.ref.id,
      version: ROW_VERSION,
      shape: SHAPE,
      value: {
        id: held.ref.id,
        version: held.version,
        nodes: held.order.map((id) => held.nodes.get(id) as TaskNode),
        ...(held.intake === undefined ? {} : { intake: held.intake }),
        ...(held.standing === undefined ? {} : { standing: held.standing }),
        ...(held.runs.size === 0 ? {} : { runs: [...held.runs.values()] }),
      },
    });
  };

  const view = (held: Held): TaskBoard => {
    const nodes = held.order.map((id) => held.nodes.get(id) as TaskNode);
    return {
      ref: held.ref,
      version: held.version,
      nodes,
      // 整张图到终态 = 每个节点都到终态。A standing board stays open.
      terminal: held.standing === undefined && nodes.every((node) => isTerminal(node.state)),
    };
  };

  const heldOf = (ref: ExactRef<"task-board">): Held => {
    const board = boards.get(ref.id);
    if (board === undefined) {
      throw createPrologueError("TASKBOARD_NOT_FOUND", "That task board does not exist.");
    }
    return board;
  };

  const listeners = new Set<(event: BoardEvent) => void>();
  const announce = (held: Held, change: BoardChange): void => {
    const event: BoardEvent = { ...change, board: held.ref.id };
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // **一个坏掉的订阅者不该把改图搞失败。** 图是执行真相，
        // 而订阅只是有人想知道。
      }
    }
  };

  /**
   * 改图之前的两道门。
   *
   * **终态图拒绝一切新的改图**，而且**必须带当前版本**——不带就是
   * 后写赢，而两个工人同时改同一张图时，后写赢会静默丢掉一次改动。
   */
  const guard = (ref: ExactRef<"task-board">, expectedVersion: number | undefined, touched?: readonly string[]): Held => {
    const held = heldOf(ref);
    if (view(held).terminal) {
      throw createPrologueError(
        "TASKBOARD_TERMINAL",
        "That board reached a terminal state; it does not take further changes.",
      );
    }
    staleness(held, expectedVersion, touched);
    return draftOf(held);
  };

  /**
   * 按节点判冲突（P2k）：给的版本之后，这次碰到的那几步有没有被改过。没给碰到的节点（改整张板）就比整张板的版本；
   * 给了，只有其中某一步在那之后换过，才是冲突。别的步骤、别的会话那一块怎么动，都不让这一次落空。
   */
  const staleness = (held: Held, expectedVersion: number | undefined, touched: readonly string[] | undefined): void => {
    if (expectedVersion === undefined || held.version === expectedVersion) return;
    const moved = touched === undefined || expectedVersion > held.version ? undefined
      : touched.find((id) => held.nodes.has(id) && ((held.nodes.get(id) as TaskNode).changedAt ?? held.version) > expectedVersion);
    if (touched !== undefined && expectedVersion < held.version && moved === undefined) return;
    throw createPrologueError(
      "TASKBOARD_CONFLICT",
      moved === undefined
        ? `That board is at version ${held.version}; nothing changed.`
        : `Step "${moved}" changed after version ${expectedVersion} (the board is at version ${held.version}); read it again. Nothing changed.`,
    );
  };

  /** 改图用的副本：节点、顺序与跑的索引各自一份（节点本身不可变，换而不改）。 */
  const draftOf = (held: Held): Held => ({ ...held, nodes: new Map(held.nodes), order: [...held.order], runs: new Map(held.runs), source: held });

  /**
   * **同一张板一次只改一处。** 改图在副本上算、等落盘，期间另一次改图若也拿当时的板去算，后落盘的就会盖掉先落盘的；
   * 排成一列，后来的那一次在先来的换进去之后再核版本。
   */
  const queues = new Map<string, Promise<unknown>>();
  const serially = <T>(boardId: string, work: () => Promise<T>): Promise<T> => {
    const turn = (queues.get(boardId) ?? Promise.resolve()).then(work, work);
    const settled = turn.then(() => undefined, () => undefined);
    queues.set(boardId, settled);
    void settled.then(() => { if (queues.get(boardId) === settled) queues.delete(boardId); });
    return turn;
  };

  /**
   * 来自执行的改图所在的位置还认不认：它绑定的节点还在、代次没变。
   * **代次对不上就一个字节不动。** 位置不是模型给的参数，是跑的受信上下文。
   */
  const checkScope = (held: Held, at: BoardScope | undefined): void => {
    if (at === undefined) return;
    const node = held.nodes.get(at.node);
    if (node === undefined || node.generation !== at.generation) {
      throw createPrologueError(
        "TASKBOARD_STALE_GENERATION",
        `That run no longer holds "${at.node}" (generation ${String(at.generation)}); nothing changed.`,
      );
    }
  };

  /** 记下「这个 Run 是哪个节点的哪次尝试」。 */
  const indexRun = (held: Held, run: ExactRef<"run">, nodeId: string, attempt: NodeAttempt): void => {
    held.runs.set(run.id, { run: run.id, node: nodeId, attempt: attempt.id, generation: attempt.generation });
  };

  /** 接续的 CAS：节点在、接续在给定的那一档、revision 对得上；否则 `TASKBOARD_CONTINUATION_CONFLICT`，什么都不动。 */
  const continuationAt = (held: Held, nodeId: string, revision: number, state: ContinuationState): TaskNode => {
    const node = held.nodes.get(nodeId);
    if (node === undefined) throw createPrologueError("TASKBOARD_NOT_FOUND", `That board has no node "${nodeId}".`);
    const continuation = node.continuation;
    if (continuation === undefined || continuation.state !== state || continuation.revision !== revision) {
      throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT",
        continuation === undefined ? `"${nodeId}" has no continuation.`
          : `"${nodeId}"'s continuation is ${continuation.state} at revision ${String(continuation.revision)}, not ${state} at ${String(revision)}; nothing changed.`);
    }
    return node;
  };

  /**
   * 权威换手：代次加一。还在路上的接续（`armed` / `eligible` / `claimed`）跟着作废、等待引用清掉——
   * 等它的是旧权威；登记表下次看时见步骤不再持有那个等待，就把它取消。
   */
  const handedOff = (node: TaskNode): TaskNode => {
    const { wait: _dropped, ...rest } = node;
    const live = node.continuation !== undefined && LIVE_CONTINUATION.includes(node.continuation.state);
    if (!live) return { ...rest, generation: node.generation + 1 };
    const { claim: _claim, ...continuation } = node.continuation as Continuation;
    return { ...rest, generation: node.generation + 1,
      continuation: { ...continuation, revision: continuation.revision + 1, state: "cancelled", reason: { code: "STEP_GENERATION_CHANGED" } } };
  };

  /**
   * 这张图还是无环的吗。
   *
   * 改依赖之后**整张重算**，不是只看新加的那条边：一条边能不能加，
   * 取决于当时整张图长什么样。
   */
  const wouldCycle = (
    nodes: readonly { readonly id: string; readonly dependsOn: readonly string[] }[],
  ): boolean => {
    const indegree = new Map(nodes.map((one) => [one.id, one.dependsOn.length] as const));
    const queue = nodes.filter((one) => one.dependsOn.length === 0).map((one) => one.id);
    let visited = 0;
    while (queue.length > 0) {
      const at = queue.shift() as string;
      visited += 1;
      for (const node of nodes) {
        if (!node.dependsOn.includes(at)) {
          continue;
        }
        const left = (indegree.get(node.id) ?? 0) - 1;
        indegree.set(node.id, left);
        if (left === 0) {
          queue.push(node.id);
        }
      }
    }
    return visited !== nodes.length;
  };

  /** 没有入边、尚未开始的节点规范成「可以开工」。 */
  const normalize = (held: Held): void => {
    for (const id of held.order) {
      const node = held.nodes.get(id) as TaskNode;
      if (node.state !== "not-started") {
        continue;
      }
      const satisfied = node.dependsOn.every(
        (dep) => (held.nodes.get(dep) as TaskNode).state === "succeeded",
      );
      if (satisfied) {
        held.nodes.set(id, { ...node, state: "ready" });
      }
    }
  };

  /** 按进图时冻住的失败策略，处理后面那些节点。 */
  const cascade = (held: Held, from: string): void => {
    const policy = (held.nodes.get(from) as TaskNode).onFailure;
    if (policy === "block-for-human") {
      // 卡住等人。**不连带**——它既没成功也没失败，等人决定。
      return;
    }
    const next = policy === "fail-dependents" ? "failed" : "cancelled";
    const queue = [from];
    while (queue.length > 0) {
      const at = queue.shift() as string;
      for (const id of held.order) {
        const node = held.nodes.get(id) as TaskNode;
        if (!node.dependsOn.includes(at)) {
          continue;
        }
        if (isTerminal(node.state)) {
          // 已经到终态的不改写。
          continue;
        }
        held.nodes.set(id, next === "cancelled" ? { ...handedOff(node), state: next } : { ...node, state: next });
        queue.push(id);
      }
    }
  };

  /**
   * 把一个节点挪到另一个状态。**只有这一份**——`transition` 和
   * `report` 走的是同一段。
   *
   * 两处各写一遍的话，报进展顺带改状态就成了第二套状态机：依赖没
   * 满足也能开工、终态也回得去，而那两条正是这张图的头两条规矩。
   *
   * **依赖先看。** 一个节点开不了工，绝大多数时候真正的原因是「它还
   * 等着别人」，而不是「状态机不许这么跳」。先报状态机的话，读到错误
   * 的人得自己回去推为什么它还没 ready。
   */
  const moveTo = (held: Held, nodeId: string, to: NodeState, atMs?: number): void => {
    const node = held.nodes.get(nodeId) as TaskNode;
    if (to === "running") {
      const unmet = node.dependsOn.filter(
        (dep) => (held.nodes.get(dep) as TaskNode).state !== "succeeded",
      );
      if (unmet.length > 0) {
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `Node "${node.id}" still depends on ${unmet.join(", ")}; it cannot start.`,
        );
      }
    }
    if (!ALLOWED[node.state].includes(to)) {
      throw createPrologueError(
        "TASKBOARD_CONFLICT",
        `A ${node.state} node cannot become ${to}; nothing changed.`,
      );
    }
    const ended = isTerminal(to) && atMs !== undefined ? { endedAtMs: atMs } : {};
    // A step that ends while a wait would end it no longer holds that wait: the registry cancels it at its next look.
    const { wait: _ending, ...unwaited } = node;
    const kept = isTerminal(to) && node.wait?.ends === true ? unwaited : node;
    held.nodes.set(node.id, to === "cancelled" ? { ...handedOff(node), state: to, ...ended } : { ...kept, state: to, ...ended });
    if (to === "failed") {
      cascade(held, node.id);
    }
    normalize(held);
  };

  /**
   * A wait that ends its step is over (`settleWait`): its reference goes, and a step still running ends the way the wait
   * did. One that is no longer running (a person stopped it, or moved it on) keeps the state it has.
   */
  const settleEnding = async (live: Held, node: TaskNode, input: { readonly outcome: WaitSettlement; readonly onFailure: "block" | "continue"; readonly atMs?: number }): Promise<TaskBoard> => {
    const held = draftOf(live);
    const { wait: _settled, ...rest } = node;
    held.nodes.set(node.id, rest);
    const failed = input.outcome === "failed" || input.outcome === "expired";
    const to: NodeState | undefined = node.state !== "running" ? undefined
      : input.outcome === "satisfied" ? "succeeded"
      : failed ? (input.onFailure === "block" ? "blocked" : "failed")
      : input.outcome === "needs-reconciliation" ? "needs-reconciliation"
      : undefined;
    if (to !== undefined) moveTo(held, node.id, to, input.atMs);
    held.version += 1;
    await save(held);
    if (to !== undefined) announce(held, { type: "node-state", nodeId: node.id, to });
    return view(held);
  };

  return {
    async hydrate(): Promise<void> {
      if (store === undefined) {
        return;
      }
      // **落盘那份是真相。** 不读回来，这张表只剩这个进程里发生过的。
      for (const row of await store.list(scope)) {
        /*
         * 读回来的先归一。**这是外面的数据进来那道边界**——盘上那份
         * 可能是「负责人」和「进展」这两栏出现之前存的，那时的行里
         * 根本没有这两个键。不归一的话，第一次翻页就会去读一个
         * `undefined` 的 `reports`。
         */
        const nodes = new Map(
          row.value.nodes.map(
            (node) =>
              [
                node.id,
                // A step stored before P2k does not say when it changed: it counts as changed at the board's version.
                { ...node, assignee: node.assignee, reports: node.reports ?? [], generation: node.generation ?? 1, attempts: node.attempts ?? [], changedAt: node.changedAt ?? row.value.version },
              ] as const,
          ),
        );
        const runs = new Map((row.value.runs ?? []).map((entry) => [entry.run, entry] as const));
        for (const run of runs.keys()) runOwner.set(run, row.value.id);
        boards.set(row.value.id, {
          // 引用**重新铸**：存下去的那个是上一个进程铸的。
          ref: mintRef("task-board", row.value.id),
          version: row.value.version,
          nodes,
          order: row.value.nodes.map((node) => node.id),
          intake: row.value.intake,
          runs,
          ...(row.value.standing === undefined ? {} : { standing: row.value.standing }),
        });
        if (row.value.intake !== undefined) {
          admitted.set(row.value.intake.key, row.value.id);
        }
      }
    },

    async admit(proposal, limits = DEFAULT_BOARD_LIMITS): Promise<TaskBoard> {
      /*
       * 零、同一个键再来一次。
       *
       * **排在所有校验之前**：同一个键同一份内容第二次进来，回的就是
       * 原来那一张，一个节点都不重写。换了内容是冲突——不是「照新的
       * 改一遍」，那样一次重试会悄悄改掉别人正在照着干的那张图。
       */
      const fingerprint = fingerprintText(stableStringify(proposal.nodes));
      if (proposal.idempotencyKey !== undefined) {
        const already = admitted.get(proposal.idempotencyKey);
        if (already !== undefined) {
          const held = boards.get(already);
          if (held !== undefined) {
            if (held.intake?.fingerprint !== fingerprint) {
              throw createPrologueError(
                "TASKBOARD_CONFLICT",
                `The key "${proposal.idempotencyKey}" was already used for a different plan; nothing changed.`,
              );
            }
            return view(held);
          }
        }
      }

      // 一、体积。**超预算整张拒绝。**
      if (proposal.standing !== undefined && (!Number.isSafeInteger(proposal.standing.keepFinished) ||
          proposal.standing.keepFinished < 0 || proposal.standing.keepFinished >= limits.maxNodes)) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `A standing board keeps 0 to ${String(limits.maxNodes - 1)} finished nodes.`);
      }
      if (proposal.nodes.length < 1 && proposal.standing === undefined) {
        throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A task board needs at least one node.");
      }
      if (proposal.nodes.length > limits.maxNodes) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          `That proposal has ${proposal.nodes.length} nodes, over the limit of ${limits.maxNodes}; ` +
            "no node was written.",
        );
      }

      // 二、身份唯一。
      const ids = new Set<string>();
      for (const node of proposal.nodes) {
        if (ids.has(node.id)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Two nodes share the id "${node.id}"; no node was written.`,
          );
        }
        ids.add(node.id);
      }

      for (const node of proposal.nodes) {
        // 三、缺失败策略。
        if (node.onFailure === undefined) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Node "${node.id}" has no failure policy; no node was written.`,
          );
        }
        // 三之二、输入引用：形状和上限。**不对整张拒绝。**
        inputRefs(node.origins, `Node "${node.id}"`);
        // 四、悬空依赖与重复边。
        const seen = new Set<string>();
        for (const dep of node.dependsOn) {
          if (!ids.has(dep)) {
            throw createPrologueError(
              "TASKBOARD_PROPOSAL_INVALID",
              `Node "${node.id}" depends on "${dep}", which is not in this proposal; no node was written.`,
            );
          }
          if (seen.has(dep)) {
            throw createPrologueError(
              "TASKBOARD_PROPOSAL_INVALID",
              `Node "${node.id}" lists "${dep}" twice; no node was written.`,
            );
          }
          seen.add(dep);
        }
        if (node.parent !== undefined && !ids.has(node.parent)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Node "${node.id}" has a parent that is not in this proposal; no node was written.`,
          );
        }
      }

      // 五、环。有环就永远没有「可以开工」的起点。
      const indegree = new Map<string, number>();
      for (const node of proposal.nodes) {
        indegree.set(node.id, node.dependsOn.length);
      }
      const queue = proposal.nodes.filter((node) => node.dependsOn.length === 0).map((node) => node.id);
      let visited = 0;
      while (queue.length > 0) {
        const at = queue.shift() as string;
        visited += 1;
        for (const node of proposal.nodes) {
          if (!node.dependsOn.includes(at)) {
            continue;
          }
          const left = (indegree.get(node.id) ?? 0) - 1;
          indegree.set(node.id, left);
          if (left === 0) {
            queue.push(node.id);
          }
        }
      }
      if (visited !== proposal.nodes.length) {
        throw createPrologueError(
          "TASKBOARD_PROPOSAL_INVALID",
          "That proposal has a dependency cycle; no node was written.",
        );
      }

      // 全部校验过了才落。**到这一步之前一个节点都没写。**
      const held: Held = {
        ref: mintRef("task-board", newId()),
        version: 1,
        nodes: new Map(),
        order: [],
        intake:
          proposal.idempotencyKey === undefined
            ? undefined
            : { key: proposal.idempotencyKey, fingerprint },
        runs: new Map(),
        ...(proposal.standing === undefined ? {} : { standing: { keepFinished: proposal.standing.keepFinished } }),
      };
      for (const node of proposal.nodes) {
        held.nodes.set(node.id, {
          id: node.id,
          title: node.title,
          dependsOn: [...node.dependsOn],
          parent: node.parent,
          // **进图时冻住。**
          onFailure: node.onFailure,
          state: "not-started",
          assignee: node.assignee,
          reports: [],
          generation: 1,
          attempts: [],
          ...originsField(node.origins, `Node "${node.id}"`),
        });
        held.order.push(node.id);
      }
      normalize(held);
      /*
       * **先落盘，再进表。**
       *
       * 反过来的话，一次写不下去会留下「内存里有、盘上没有」——这个
       * 进程从此认为整张图进去了，直到重启才发现它从来没存在过。
       */
      await save(held);
      boards.set(held.ref.id, held);
      if (held.intake !== undefined) {
        admitted.set(held.intake.key, held.ref.id);
      }
      return view(held);
    },

    get(ref): TaskBoard {
      return view(heldOf(ref));
    },

    assignedTo(session) {
      const out: { ref: ExactRef<"task-board">; standing: boolean; nodes: TaskNode[] }[] = [];
      for (const held of boards.values()) {
        const nodes = view(held).nodes.filter((node) => node.assignee?.kind === "session" && node.assignee.id === session.id && !isTerminal(node.state));
        if (nodes.length > 0) out.push({ ref: held.ref, standing: held.standing !== undefined, nodes });
      }
      return out;
    },

    async addNode({ ref, expectedVersion, node, scope: at }): Promise<TaskBoard> {
      return serially(ref.id, async () => {
        const held = guard(ref, expectedVersion, [...(node.parent === undefined ? [] : [node.parent]), ...node.dependsOn]);
        checkScope(held, at);
        if (held.nodes.has(node.id)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `This board already has a node called "${node.id}"; nothing changed.`,
          );
        }
        /*
         * **自依赖先判。**
         *
         * 这个节点还没进图，所以「依赖自己」在下一句看起来就是一条悬空
         * 依赖——报出来是「这张图上没有 x」，而人明明在这张图上看得见
         * 自己刚写的那个 x。
         */
        if (node.dependsOn.includes(node.id)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `"${node.id}" depends on itself; nothing changed.`,
          );
        }
        const origins = inputRefs(node.origins, `"${node.id}"`);
        const missing = node.dependsOn.filter((dep) => !held.nodes.has(dep));
        if (missing.length > 0) {
          // 悬空依赖：指向一个不存在的节点，那条边永远满足不了。
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `"${node.id}" depends on ${missing.join(", ")}, which this board does not have; nothing changed.`,
          );
        }
        const next = [
          ...held.order.map((id) => held.nodes.get(id) as TaskNode),
          { id: node.id, dependsOn: node.dependsOn },
        ];
        if (wouldCycle(next)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Adding "${node.id}" would make a cycle; nothing changed.`,
          );
        }
        held.nodes.set(node.id, {
          id: node.id,
          title: node.title,
          dependsOn: [...node.dependsOn],
          parent: node.parent,
          // **进图时冻住**，加进来的这个也一样。
          onFailure: node.onFailure,
          state: "not-started",
          assignee: node.assignee,
          reports: [],
          generation: 1,
          attempts: [],
          ...(origins.length === 0 ? {} : { origins }),
        });
        held.order.push(node.id);
        normalize(held);
        held.version += 1;
        await save(held);
        announce(held, { type: "node-added", nodeId: node.id });
        return view(held);
      });
    },

    async rewire({ ref, expectedVersion, nodeId, dependsOn, origins, scope: at }): Promise<TaskBoard> {
      return serially(ref.id, async () => {
        const held = guard(ref, expectedVersion, [nodeId, ...dependsOn]);
        checkScope(held, at);
        const node = held.nodes.get(nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${nodeId}".`);
        }
        if (node.state !== "not-started" && node.state !== "ready") {
          /*
           * **已经开工的不换依赖。**
           *
           * 它的依赖是它开工那一刻满足的；事后改一遍，等于说「它当初
           * 不该开工」——而它已经开工了。
           */
          throw createPrologueError(
            "TASKBOARD_CONFLICT",
            `"${nodeId}" is ${node.state}; its dependencies were settled when it started.`,
          );
        }
        if (dependsOn.includes(nodeId)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `"${nodeId}" cannot depend on itself; nothing changed.`,
          );
        }
        const missing = dependsOn.filter((dep) => !held.nodes.has(dep));
        if (missing.length > 0) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `"${nodeId}" would depend on ${missing.join(", ")}, which this board does not have; nothing changed.`,
          );
        }
        const next = held.order.map((id) => {
          const one = held.nodes.get(id) as TaskNode;
          return id === nodeId ? { id, dependsOn } : { id, dependsOn: one.dependsOn };
        });
        if (wouldCycle(next)) {
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `Rewiring "${nodeId}" would make a cycle; nothing changed.`,
          );
        }
        /*
         * **回到「还没开工」再算一遍。**
         *
         * 换完依赖之后它可能又不满足了；留在 `ready` 上的话，一个依赖
         * 没满足的节点会被派出去——那正是这张图的第一条规矩。
         */
        const merged = inputRefs(origins, `"${nodeId}"`, node.origins);
        held.nodes.set(nodeId, { ...node, dependsOn: [...dependsOn], state: "not-started", ...(merged.length === 0 ? {} : { origins: merged }) });
        normalize(held);
        held.version += 1;
        await save(held);
        announce(held, { type: "rewired", nodeId });
        return view(held);
      });
    },

    async reassign({ ref, expectedVersion, nodeId, assignee, origins, scope: at }): Promise<TaskBoard> {
      return serially(ref.id, async () => {
        const held = guard(ref, expectedVersion, [nodeId]);
        checkScope(held, at);
        const node = held.nodes.get(nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${nodeId}".`);
        }
        if (node.state !== "not-started" && node.state !== "ready") {
          /*
           * **已经开工的不换负责人。**
           *
           * 它已经在干了，副作用也已经在外面；事后写上另一个名字，等于
           * 说这活是那个人干的。同「已经开工的不换依赖」。
           */
          throw createPrologueError(
            "TASKBOARD_CONFLICT",
            `"${nodeId}" is ${node.state}; who did it was settled when it started.`,
          );
        }
        const merged = inputRefs(origins, `"${nodeId}"`, node.origins);
        held.nodes.set(nodeId, { ...handedOff(node), assignee, ...(merged.length === 0 ? {} : { origins: merged }) });
        held.version += 1;
        await save(held);
        announce(held, { type: "reassigned", nodeId });
        return view(held);
      });
    },

    async handOver(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
        checkScope(held, input.scope);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
        }
        if (isTerminal(node.state)) {
          // A finished task keeps who finished it.
          throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is already ${node.state}; there is nothing to hand over.`);
        }
        const same = (a: BoardAssignee | undefined, b: BoardAssignee | undefined): boolean =>
          a === undefined || b === undefined ? a === b : a.kind === b.kind && a.id === b.id;
        if (!same(node.assignee, input.from)) {
          throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${node.id}" now belongs to ${describeAssignee(node.assignee)}, not the one handing it over.`);
        }
        const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
        if (input.note.length < 1 || input.note.length > limits.maxReportChars) {
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID",
            `Handing a task over needs a note saying why, at most ${String(limits.maxReportChars)} characters.`);
        }
        const report: NodeReport = { by: undefined, ...(input.human === undefined ? {} : { human: input.human }),
          handover: { from: input.from, to: input.to }, note: input.note, atMs: input.atMs };
        held.nodes.set(node.id, { ...handedOff(node), assignee: input.to, reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
        held.version += 1;
        await save(held);
        announce(held, { type: "handed-over", nodeId: node.id });
        return view(held);
      });
    },

    async report(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
        const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
        checkScope(held, input.scope);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
        }
        if (isTerminal(node.state)) {
          // **终态之后不再收。** 再多一条进展，等于它的结论还能变。
          throw createPrologueError(
            "TASKBOARD_CONFLICT",
            `"${node.id}" is already ${node.state}; it takes no further progress.`,
          );
        }
        /*
         * **只报得了自己名下的。**
         *
         * 没绑档案的那一跑（`by` 是 `undefined`）报不了任何写着名字的
         * 节点：那时根本没有「我是谁」可比，而这一栏正是「这活归谁」。
         */
        if (input.override === true && input.human === undefined) {
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A report over the assignee must say which person decided.");
        }
        if (input.override !== true && !reportsFor(node.assignee, input)) {
          throw createPrologueError(
            "TASKBOARD_NOT_ASSIGNED",
            `"${node.id}" is assigned to ${describeAssignee(node.assignee)}; only its assignee reports on it.`,
          );
        }
        if (input.note.length < 1) {
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A progress note needs some text.");
        }
        if (input.note.length > limits.maxReportChars) {
          // **超了是失败，不是截断。** 图上留半句话，读的人不知道后面还有。
          throw createPrologueError(
            "TASKBOARD_PROPOSAL_INVALID",
            `That note is ${input.note.length} characters, over the limit of ${limits.maxReportChars}; ` +
              "shorten it, or put the long form behind a resource reference.",
          );
        }
        const inputs = inputRefs(input.inputs, `A report on "${node.id}"`);
        const report: NodeReport = { by: input.by, ...(input.session === undefined ? {} : { session: input.session }),
          ...(input.human === undefined ? {} : { human: input.human }), note: input.note, atMs: input.atMs,
          ...(inputs.length === 0 ? {} : { inputs }) };
        // 满了丢最早的那条。**不是拒绝**——正在干活的那个不该因为
        // 「说过太多次」就再也报不上来。
        const kept = [...node.reports, report].slice(-limits.maxReportsPerNode);
        /*
         * 进展和状态是**同一次改动**：分两次的话，那条说明落下去之后
         * 版本就变了，紧跟着的状态转换会撞上自己刚造成的冲突。
         *
         * **状态先挪**，因为挪不动是明确失败（依赖没满足、终态回不去），
         * 而这一次要么两样都成、要么一样都不成。反过来的话，一次「从
         * ready 直接报成功」会被拒绝，却已经把那句说明留在了图上——版本
         * 没加、盘上没有，只有这个进程里多了一条谁也解释不了的进展。
         */
        // Reporting the state a node is already in ("still running", "still blocked") is progress, not a move:
        // the note is kept and the state is left alone. Refusing it lost the note and read like a version conflict.
        const moves = input.to !== undefined && input.to !== node.state;
        if (moves) {
          moveTo(held, node.id, input.to as NodeState, input.atMs);
        }
        held.nodes.set(node.id, { ...(held.nodes.get(node.id) as TaskNode), reports: kept });
        held.version += 1;
        await save(held);
        announce(held, { type: "node-reported", nodeId: node.id });
        if (moves) {
          announce(held, { type: "node-state", nodeId: node.id, to: input.to as NodeState });
        }
        return view(held);
      });
    },

    async beginAttempt(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
        checkScope(held, input.scope);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
        }
        const { session, run, origin, requestKey, reservation } = input.attempt;
        if (requestKey.length < 1 || requestKey.length > ATTEMPT_KEY_CHARS) {
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `An attempt needs a request key of 1 to ${String(ATTEMPT_KEY_CHARS)} characters; nothing changed.`);
        }
        const replay = node.attempts.find((one) => one.requestKey === requestKey);
        if (replay !== undefined) {
          // **同一个键同一个会话再来一次，回原来那次**；换了会话是冲突，不是「照新的开一次」。
          if (replay.session.id !== session.id) {
            throw createPrologueError("TASKBOARD_CONFLICT", `The request key "${requestKey}" was already used on "${node.id}" by another session; nothing changed.`);
          }
          return view(held);
        }
        if (isTerminal(node.state)) {
          throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is already ${node.state}; it takes no further attempts.`);
        }
        if (node.assignee?.kind === "session" && node.assignee.id !== session.id) {
          throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `"${node.id}" is assigned to ${describeAssignee(node.assignee)}; only its assignee runs it.`);
        }
        if (node.wait?.ends === true) {
          throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" ends with its wait (${node.wait.ref.id}); no run takes it on.`);
        }
        const other = node.attempts.find((one) => (one.state === "dispatching" || one.state === "running") && one.session.id !== session.id);
        if (other !== undefined) {
          throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is held by session ${other.session.id}; nothing changed.`);
        }
        if (run !== undefined && runOwner.has(run.id)) {
          throw createPrologueError("TASKBOARD_CONFLICT", `Run ${run.id} is already an attempt on a board; nothing changed.`);
        }
        const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
        const attempt: NodeAttempt = {
          id: newId(),
          generation: node.generation,
          session,
          ...(run === undefined ? {} : { run }),
          ...(origin === undefined ? {} : { origin }),
          requestKey,
          ...(reservation === undefined ? {} : { reservation }),
          state: run === undefined ? "dispatching" : "running",
          startedAtMs: input.atMs,
        };
        const all = [...node.attempts, attempt];
        // 有界：保留第一次和最近的几次。被裁掉的尝试，Run 索引仍留着。
        const kept = all.length > limits.maxAttemptsPerNode ? [all[0] as NodeAttempt, ...all.slice(-(limits.maxAttemptsPerNode - 1))] : all;
        held.nodes.set(node.id, { ...node, attempts: kept });
        if (run !== undefined) indexRun(held, run, node.id, attempt);
        held.version += 1;
        await save(held);
        announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: attempt.state });
        return view(held);
      });
    },

    async bindAttempt(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
        }
        const attempt = node.attempts.find((one) => one.id === input.attemptId);
        if (attempt === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `"${node.id}" has no attempt "${input.attemptId}".`);
        }
        if (attempt.state === "running" && attempt.run?.id === input.run.id) {
          return view(held);
        }
        if (attempt.state !== "dispatching") {
          throw createPrologueError("TASKBOARD_CONFLICT", `That attempt is ${attempt.state}; a run can only be bound to a dispatching one.`);
        }
        if (runOwner.has(input.run.id)) {
          throw createPrologueError("TASKBOARD_CONFLICT", `Run ${input.run.id} is already an attempt on a board; nothing changed.`);
        }
        const bound: NodeAttempt = { ...attempt, run: input.run, state: "running" };
        held.nodes.set(node.id, { ...node, attempts: node.attempts.map((one) => (one.id === attempt.id ? bound : one)) });
        indexRun(held, input.run, node.id, bound);
        held.version += 1;
        await save(held);
        announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: "running" });
        return view(held);
      });
    },

    async settleAttempt(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
        }
        const attempt = node.attempts.find((one) => one.id === input.attemptId);
        if (attempt === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `"${node.id}" has no attempt "${input.attemptId}".`);
        }
        if (attempt.state === input.state) {
          return view(held);
        }
        if (attempt.state !== "dispatching" && attempt.state !== "running") {
          throw createPrologueError("TASKBOARD_CONFLICT", `That attempt already ended as ${attempt.state}; nothing changed.`);
        }
        const settled: NodeAttempt = { ...attempt, state: input.state, settledAtMs: input.atMs,
          ...(input.reason === undefined ? {} : { reason: input.reason }) };
        held.nodes.set(node.id, { ...node, attempts: node.attempts.map((one) => (one.id === attempt.id ? settled : one)) });
        held.version += 1;
        await save(held);
        announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: input.state });
        return view(held);
      });
    },

    async reserveAttempt(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
        }
        const attempt = node.attempts.find((one) => one.id === input.attemptId);
        if (attempt === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `"${node.id}" has no attempt "${input.attemptId}".`);
        }
        if (input.reservation.length < 1 || input.reservation.length > ATTEMPT_KEY_CHARS) {
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `A reservation is 1 to ${String(ATTEMPT_KEY_CHARS)} characters; nothing changed.`);
        }
        if (attempt.reservation === input.reservation) {
          return view(held);
        }
        if (attempt.state !== "dispatching" || attempt.reservation !== undefined) {
          throw createPrologueError("TASKBOARD_CONFLICT", `That attempt is ${attempt.state}${attempt.reservation === undefined ? "" : " and already holds a reservation"}; nothing changed.`);
        }
        held.nodes.set(node.id, { ...node, attempts: node.attempts.map((one) => (one.id === attempt.id ? { ...attempt, reservation: input.reservation } : one)) });
        held.version += 1;
        await save(held);
        announce(held, { type: "attempt", nodeId: node.id, attempt: attempt.id, state: attempt.state });
        return view(held);
      });
    },

    async armWait(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = draftOf(heldOf(input.ref));
        checkScope(held, input.scope);
        const node = held.nodes.get(input.scope.node) as TaskNode;
        if (node.state !== "running") {
          throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; only a running step arms a wait.`);
        }
        // A wait that ends its step holds the step with no continuation: either way the step already waits.
        const holding = node.wait?.ref ?? (node.continuation?.state === "armed" ? node.continuation.wait.ref : undefined);
        if (holding !== undefined) {
          throw createPrologueError("WAIT_ALREADY_ARMED", `"${node.id}" already waits (${holding.id}); cancel it before arming another.`);
        }
        if (node.continuation?.state === "claimed") {
          throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", `"${node.id}" is going on from its last wait right now; arm the next one after that.`);
        }
        if (input.ends === true) {
          if (node.continuation?.state === "eligible") {
            throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", `"${node.id}" is to go on from its last wait; take that up or let it go before a wait ends the step.`);
          }
          if (node.attempts.some((one) => one.state === "dispatching" || one.state === "running")) {
            throw createPrologueError("TASKBOARD_CONFLICT", `A run works on "${node.id}"; a wait that ends a step is for a step nobody runs.`);
          }
          held.nodes.set(node.id, { ...node, wait: { ref: input.wait, ends: true } });
          held.version += 1;
          await save(held);
          return view(held);
        }
        const continuation: Continuation = {
          ref: mintRef("continuation", newId()), revision: 1, wait: { ref: input.wait }, target: { session: input.target },
          requestKey: `${held.ref.id}.${input.wait.id}`, state: "armed", auto: input.auto,
        };
        held.nodes.set(node.id, { ...node, wait: { ref: input.wait }, continuation });
        held.version += 1;
        await save(held);
        announce(held, { type: "wait", nodeId: node.id, state: "armed" });
        return view(held);
      });
    },

    async settleWait(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const live = heldOf(input.ref);
        const node = live.nodes.get(input.nodeId);
        // A late settlement (the step holds another wait now, or was handed over) changes nothing.
        if (node === undefined || node.wait?.ref.id !== input.wait.id) return view(live);
        if (node.wait.ends === true) return settleEnding(live, node, input);
        if (node.continuation?.state !== "armed") return view(live);
        const held = draftOf(live);
        const failed = input.outcome === "failed" || input.outcome === "expired";
        const state: ContinuationState = input.outcome === "satisfied" || input.outcome === "continued" || (failed && input.onFailure === "continue") ? "eligible"
          : failed ? "blocked"
          : input.outcome === "needs-reconciliation" ? "needs-reconciliation"
          : "cancelled";
        const reason = input.outcome === "result-first" ? { code: "RESULT_FIRST" } : input.reason;
        const continuation: Continuation = { ...node.continuation, revision: node.continuation.revision + 1, state, ...(reason === undefined ? {} : { reason }) };
        const { wait: _settled, ...rest } = node;
        held.nodes.set(node.id, { ...rest, continuation });
        // The step follows its wait only while it waits with no live attempt; one running again keeps running.
        // A result that came first (the run did not yield) leaves the step where it is.
        const to: NodeState | undefined = node.state !== "waiting" || input.outcome === "result-first" ? undefined
          : state === "blocked" ? "blocked" : state === "needs-reconciliation" ? "needs-reconciliation" : state === "cancelled" ? "ready" : undefined;
        if (to !== undefined) moveTo(held, node.id, to);
        held.version += 1;
        await save(held);
        announce(held, { type: "wait", nodeId: node.id, state });
        if (to !== undefined) announce(held, { type: "node-state", nodeId: node.id, to });
        return view(held);
      });
    },

    async claimContinuation(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = draftOf(heldOf(input.ref));
        const node = continuationAt(held, input.nodeId, input.revision, "eligible");
        const { reason: _reason, ...rest } = node.continuation as Continuation;
        const continuation: Continuation = { ...rest, revision: rest.revision + 1, state: "claimed", claim: input.claim };
        held.nodes.set(node.id, { ...node, continuation });
        held.version += 1;
        await save(held);
        announce(held, { type: "wait", nodeId: node.id, state: "claimed" });
        return view(held);
      });
    },

    async releaseContinuation(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = draftOf(heldOf(input.ref));
        const node = continuationAt(held, input.nodeId, input.revision, "claimed");
        const { claim: _claim, reason: _reason, ...rest } = node.continuation as Continuation;
        const continuation: Continuation = { ...rest, revision: rest.revision + 1, state: input.to, ...(input.reason === undefined ? {} : { reason: input.reason }) };
        held.nodes.set(node.id, { ...node, continuation });
        // A step that waits for its continuation follows it to a person when it cannot go on.
        const to: NodeState | undefined = node.state !== "waiting" ? undefined : input.to === "blocked" ? "blocked" : input.to === "needs-reconciliation" ? "needs-reconciliation" : undefined;
        if (to !== undefined) moveTo(held, node.id, to);
        held.version += 1;
        await save(held);
        announce(held, { type: "wait", nodeId: node.id, state: input.to });
        if (to !== undefined) announce(held, { type: "node-state", nodeId: node.id, to });
        return view(held);
      });
    },

    async beginContinuation(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = draftOf(heldOf(input.ref));
        const node = continuationAt(held, input.nodeId, input.revision, "claimed");
        const { claim: _claim, ...rest } = node.continuation as Continuation;
        const continuation: Continuation = { ...rest, revision: rest.revision + 1, state: "started", run: input.run };
        held.nodes.set(node.id, { ...node, continuation });
        held.version += 1;
        await save(held);
        announce(held, { type: "wait", nodeId: node.id, state: "started" });
        return view(held);
      });
    },

    async retry(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = guard(input.ref, input.expectedVersion, [input.nodeId]);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no node "${input.nodeId}".`);
        }
        if (node.state !== "failed") {
          // 只对明确失败的节点；结果未知的先核对，成功和取消的不重来。
          throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; only a failed node is retried.`);
        }
        const limits = input.limits ?? DEFAULT_BOARD_LIMITS;
        if (input.note.length < 1 || input.note.length > limits.maxReportChars) {
          throw createPrologueError("TASKBOARD_PROPOSAL_INVALID",
            `Retrying a task needs a note saying why, at most ${String(limits.maxReportChars)} characters.`);
        }
        const report: NodeReport = { by: undefined, ...(input.human === undefined ? {} : { human: input.human }), note: input.note, atMs: input.atMs };
        held.nodes.set(node.id, { ...handedOff(node), state: "not-started", reports: [...node.reports, report].slice(-limits.maxReportsPerNode) });
        normalize(held);
        held.version += 1;
        await save(held);
        announce(held, { type: "retried", nodeId: node.id });
        return view(held);
      });
    },

    assertScope(ref, scope) {
      checkScope(heldOf(ref), scope);
    },

    refs() {
      return [...boards.values()].map((held) => held.ref);
    },

    attemptOf(run) {
      const owner = runOwner.get(run.id);
      const held = owner === undefined ? undefined : boards.get(owner);
      const entry = held?.runs.get(run.id);
      return held === undefined || entry === undefined ? undefined : { board: held.ref, node: entry.node, attempt: entry.attempt, generation: entry.generation };
    },

    async cancelBoard({ ref, expectedVersion }): Promise<TaskBoard> {
      return serially(ref.id, async () => {
        const held = guard(ref, expectedVersion);
        for (const id of held.order) {
          const node = held.nodes.get(id) as TaskNode;
          if (isTerminal(node.state)) {
            /*
             * **已经到终态的不改写。**
             *
             * 一个跑成功过的节点被取消整图改成 `cancelled`，就等于说
             * 它没发生过——而它的副作用在外面。
             */
            continue;
          }
          held.nodes.set(id, { ...handedOff(node), state: "cancelled" });
        }
        held.version += 1;
        await save(held);
        announce(held, { type: "board-cancelled" });
        return view(held);
      });
    },

    page({ ref, state, limit, cursor }): {
      readonly nodes: readonly TaskNode[];
      readonly cursor: string | undefined;
    } {
      const held = heldOf(ref);
      const all = held.order
        .map((id) => held.nodes.get(id) as TaskNode)
        .filter((one) => state === undefined || one.state === state);
      const at = cursor === undefined ? 0 : all.findIndex((one) => one.id === cursor) + 1;
      const size = Math.min(limit ?? MAX_BOARD_PAGE, MAX_BOARD_PAGE);
      const page = all.slice(at, at + size);
      return {
        nodes: Object.freeze(page),
        // **拿最后一个的 id 当游标**，不是下标：中间插进一个节点之后，
        // 下标会让下一页跳过一个或重复一个。
        cursor: at + size < all.length ? page[page.length - 1]?.id : undefined,
      };
    },

    subscribe(listener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async transition(input): Promise<TaskBoard> {
      return serially(input.ref.id, async () => {
        const held = draftOf(heldOf(input.ref));
        // **带版本就核这一步在那之后有没有被改过**（P2k）：后写赢会静默丢掉一次转换。
        staleness(held, input.expectedVersion, [input.nodeId]);
        if (view(held).terminal) {
          // **终态图拒绝新的改图。**
          throw createPrologueError(
            "TASKBOARD_CONFLICT",
            "That board already reached a terminal state; it cannot be changed.",
          );
        }
        checkScope(held, input.scope);
        const node = held.nodes.get(input.nodeId);
        if (node === undefined) {
          throw createPrologueError("TASKBOARD_NOT_FOUND", `There is no node "${input.nodeId}".`);
        }
        moveTo(held, node.id, input.to, input.atMs);
        held.version += 1;
        // **落下去再返回**：写不下去是稳定错误，不是「改成功了但没存」。
        await save(held);
        announce(held, { type: "node-state", nodeId: input.nodeId, to: input.to });
        return view(held);
      });
    },
  };
}
