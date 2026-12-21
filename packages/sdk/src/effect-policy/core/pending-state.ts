import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { RuleMatcher, RuleScope } from "./rules.js";
import {
  assertQuestionsAreBounded,
  freezeQuestions,
  pickAnswers,
  QUESTIONNAIRE_LIMITS,
  type QuestionnaireLimits,
  type PendingOption,
  type PendingQuestion,
  type QuestionnaireAnswer,
  type QuestionnairePick,
} from "./questionnaire.js";

export {
  freezeQuestions,
  isPendingQuestionType,
  PENDING_QUESTION_TYPES,
  QUESTIONNAIRE_LIMITS,
  validateQuestionnaireAnswer,
  type PendingOption,
  type PendingQuestion,
  type PendingQuestionType,
  type PendingReference,
  type QuestionnaireAnswer,
  type QuestionnairePick,
  type QuestionnaireProblem,
  type QuestionnaireProblemReason,
  type QuestionnaireValue,
} from "./questionnaire.js";

/**
 * 这一笔是谁提的。
 *
 * **由引擎在过门那一刻记，不由调用方声明**——说得出自己是谁就等于能
 * 把一次写伪造成「这是 Reviewer 要的」，而人正是照着这个名字点头的。
 *
 * 存的是**字符串不是活对象**：等待要落盘、要跨重启读回来。
 * 单独发起的 Workspace 操作可以只有 Session；引擎与绑定 Workspace
 * 设置真实来源，不从 Review 正文猜测。
 */
/**
 * 一个问题是为哪条输入问的：与 Session 的 `InputRef` 同形。结构类型，不 import session（session 依赖 model，
 * 经 model 到这里；反过来引用会成环）。
 */
export type PendingAbout = Readonly<{ session: string; input: string }>;
/** 引用的两段各自的长度上限，与任务图的输入引用一致（`taskboard.ts` 的 `INPUT_REF_FIELD_CHARS`）。 */
const ABOUT_FIELD_CHARS = 200;

export interface EffectOrigin {
  /** 确知的 Session。单独发起的工作区操作可以只有这一项。 */
  readonly session?: string;
  /** 哪一次 Run。子 Agent 在自己那条上，所以这里认得出它。 */
  readonly run?: string;
  /**
   * 那一刻是哪个角色在跑（档案 `id`）。
   *
   * **没点名就是没有**，不编一个：默认执行者不是一份隐形档案。
   */
  readonly character?: string;
  /**
   * 这一笔是在哪次工具调用里准备的：模型给的那个 tool call id（`ToolCallRequest.callId`）。
   *
   * 这一栏和下面两栏：**引擎那几条路由引擎盖**（不从工具参数读）；App 经 `effects.prepare` 和 `gate.origin` 给的
   * 原样收（在 `freezeOrigin` 的判据之内）；**三项只作关联，不作授权。** 脚本和配方里的步骤没有 callId，这一栏就没有；
   * 服务商没给 id 时它是适配器补的名字或次序号，**同一跑里可能重**——只作「这笔来自哪次调用」的关联，不当唯一键。
   * 长度不超 `ORIGIN_STAMP_CHARS`：服务商给的 id 更长时引擎不盖这一栏（调用照常），App 自己给更长的在门口被拒。
   *
   * 叫法：和 `ToolCallRequest.callId`、`tool-result.callId`、
   * `awaiting-input.origin.toolCall` 是同一个值；统一留给以后的命名清理，不改字段名。
   */
  readonly toolCall?: string;
  /**
   * 这一笔是在哪一次模型调用的回复里准备的：就是那次调用的 `usage-recorded.callId`（也是 `steer-read` 的
   * `callId`）。来路同 `toolCall`，长度上限同 `toolCall`。没有模型这一路（脚本、配方、单独发起的
   * 工作区操作）就没有。`ToolCallRequest.modelCallId` 是同一个值。
   */
  readonly modelCall?: string;
  /**
   * 准备这一笔时这一跑绑着的那一步：绑定节点此刻在 `running`、代次还是这一跑开尝试时的那一代，就是它（板、节点、代次）。
   *
   * 这是一条板上的事实，不是推断：绑定节点不在跑、或换了手（代次变了）就不盖，不猜；后代不看——子任务那一步由子 Run
   * 自己盖。没绑板的跑没有。来路同 `toolCall`；板与节点的编号各自非空、不超 `ORIGIN_STAMP_CHARS`。
   */
  readonly step?: Readonly<{ board: string; node: string; generation: number }>;
}

/**
 * **全世界只有一种等待。** 四种形态共用同一个实体和同一套终态，
 * 不给审批另开一套。
 */
export type PendingKind =
  | "text"
  | "single-choice"
  | "confirmation"
  | "effect-approval"
  /**
   * 一次问一组题。每题带**准备时冻住**的选项，可单选或多选，允许的
   * 题还能填「其他」。
   *
   * **它仍是同一个等待实体的一种形态**——不新建一套审批。模型要问一
   * 组问题，和它要一次批准，走的是同一条停下来等人的路。
   */
  | "questionnaire";

export type PendingState = "open" | "settled" | "expired" | "cancelled";

/** 副作用审批的四种答复。**`later` 不是放行。** */
export type ApprovalAnswer = "allow" | "adjust" | "deny" | "later";

export interface PendingRequest {
  readonly questionParent?: Readonly<{ session: string; generation: number }>;
  readonly kind: PendingKind;
  /** Only explicitly informational questions can receive a parent step's evidence. */
  readonly purpose?: "information";
  /** 给人看的安全说明。不含密钥和不必需正文。 */
  readonly why: string;
  /** 单选才有。准备时冻住，回答时不接受新选项。 */
  readonly options?: readonly PendingOption[];
  /** `questionnaire` 才有。准备时冻住，回答时不接受新题也不接受新选项。 */
  readonly questions?: readonly PendingQuestion[];
  /**
   * 相对现在多久过期。**不给（或不是有限数）就永不过期**：等待只因显式回答、拒绝、取消或那一跑
   * 结束而关闭，SDK 不替人设倒计时。只有 App 显式给的有限值才计时，过期判定走 Host 时钟。
   */
  readonly ttlMs?: number;
  /** 副作用审批才有：这一笔动作的引用。 */
  readonly effectRef?: ExactRef<"effect">;
  /** 谁在要。见 `EffectOrigin`——**引擎记的，不是调用方说的**。 */
  readonly origin?: EffectOrigin;
  /**
   * 这个问题是为哪条输入问的。只是指向：不改那条输入，也不改这个问题的任何规则。
   * 没有就没有。Run 里的 `ask-user` 由引擎盖章（只会是这一跑读到的输入）；App 自己开问题时只核形状。
   */
  readonly about?: PendingAbout;
}

export interface Pending {
  readonly questionParent?: PendingRequest["questionParent"];
  readonly purpose?: "information";
  /** Absent for a person's answer. Never confers authority. */
  readonly answeredBy?: Readonly<{ kind: "parent"; session: string; run: string; basis: string }>;
  readonly ref: ExactRef<"pending">;
  readonly kind: PendingKind;
  readonly state: PendingState;
  readonly why: string;
  readonly options: readonly PendingOption[];
  /** `questionnaire` 才非空。准备时冻住的那组题。 */
  readonly questions: readonly PendingQuestion[];
  readonly effectRef: ExactRef<"effect"> | undefined;
  /**
   * 谁在要：哪一次 Run、那一刻哪个角色、确知的 Session。
   *
   * 跟着落盘：重启读回来还在，不然那几笔待批就又变成谁都不是的了。
   */
  readonly origin: EffectOrigin | undefined;
  /** 为哪条输入问的；没有就没有这一栏。 */
  readonly about?: PendingAbout;
  /** 本进程单调钟上的期限。**没有这一栏就是永不过期**（App 没给有限 TTL）。 */
  readonly expiresAtMs?: number;
  /** 实际准备时刻。墙钟，不从 TTL 反推。 */
  readonly preparedAtMs: number;
}

export interface TextAnswer {
  readonly kind: "text";
  readonly text: string;
}
export interface ChoiceAnswer {
  readonly kind: "single-choice";
  readonly index: number;
}
export interface ConfirmationAnswer {
  readonly kind: "confirmation";
  readonly yes: boolean;
}

export interface ApprovalReply {
  readonly kind: "effect-approval";
  readonly answer: ApprovalAnswer;
  /** `adjust` 才有：改过的输入。新旧必须一次提交。 */
  readonly adjusted?: Readonly<Record<string, unknown>>;
  /**
   * 把这次的允许**记下来**，下次同类不再问。
   *
   * 只有 `allow` 认这个字段——「拒绝」「稍后」「调整」都不是一次授权，
   * 拿它们写规则等于把一次犹豫变成一条长期许可。
   *
   * `match` 不给就取**最窄**的那条（见 `narrowestMatch`）：人点的是
   * 「这一次可以」，放宽得是人自己再说一次。
   */
  readonly remember?: Readonly<{ scope: RuleScope; match?: RuleMatcher }>;
}

export type PendingAnswer =
  | TextAnswer
  | ChoiceAnswer
  | ConfirmationAnswer
  | QuestionnaireAnswer
  | ApprovalReply;

/** 回答一次等待的结果。**动作要不要授权由这里说，不由调用方猜。** */
export interface PendingOutcome {
  readonly pending: Pending;
  /** 动作变成已授权了吗。只有 `allow` 会是 `true`。 */
  readonly authorized: boolean;
  /** `later` 会新开一笔仍打开的等待。 */
  readonly reopened?: Pending;
  /** `adjust` 带回来的新输入。旧批准同时作废。 */
  readonly adjusted?: Readonly<Record<string, unknown>>;
  /** 取到的值：文本、选项值、是否确认。 */
  readonly value?: string | boolean;
  /** 一组题取出来的答案。值来自冻住的选项。 */
  readonly picked?: readonly QuestionnairePick[];
  /**
   * 人要求把这次的允许记下来。**只有 `allow` 会带它**——拒绝、稍后、
   * 调整都不是一次授权，从它们身上长出一条长期许可就是把犹豫读成了同意。
   */
  readonly remember?: Readonly<{ scope: RuleScope; match?: RuleMatcher }>;
  /**
   * 这次批准活多久，供 App 进工作记录。**只有批准（`allow`）会带它**：带了 `remember` 是 `permanent`（长期有效），
   * 没带是 `once`（只放这一笔）。
   */
  readonly lifespan?: "permanent" | "once";
}

/**
 * 等待的内部记录。纯状态，不含存储版本。
 *
 * `deadlineWallMs` 是跨进程可比较的墙钟期限；`expiresAtMs` 是本进程
 * 单调钟。恢复时用墙钟剩多少去换新的单调钟，不重置、不延长 TTL。
 * 两栏要么都在（App 给了有限 TTL），要么都不在（永不过期）。
 */
export interface HeldPending {
  readonly questionParent?: PendingRequest["questionParent"];
  readonly purpose?: "information";
  readonly answeredBy?: Pending["answeredBy"];
  readonly kind: PendingKind;
  readonly state: PendingState;
  readonly why: string;
  readonly options: readonly PendingOption[];
  readonly questions: readonly PendingQuestion[];
  readonly effectRef: ExactRef<"effect"> | undefined;
  readonly origin: EffectOrigin | undefined;
  readonly about?: PendingAbout;
  readonly expiresAtMs?: number;
  readonly deadlineWallMs?: number;
  readonly preparedAtMs: number;
  readonly adjusted: Readonly<Record<string, unknown>> | undefined;
  /**
   * 普通提问落定后的文本 / 选项值。跟原记录走，不另开一张答案表。
   * 旧的已结束记录没有这一项：明确不可恢复，不能再拿来续跑。
   */
  readonly value?: string | boolean;
  /** 问卷从冻住选项取出的答案。 */
  readonly picked?: readonly QuestionnairePick[];
}

interface OpenedPending {
  readonly id: string;
  readonly held: HeldPending;
}

interface AnsweredPending {
  readonly held: HeldPending;
  readonly outcome: Omit<PendingOutcome, "pending" | "reopened">;
  readonly reopened: OpenedPending | undefined;
}

const KINDS: readonly PendingKind[] = [
  "text",
  "single-choice",
  "confirmation",
  "effect-approval",
  "questionnaire",
];

const STATES: readonly PendingState[] = ["open", "settled", "expired", "cancelled"];

export function isPendingKind(value: unknown): value is PendingKind {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

export function isPendingState(value: unknown): value is PendingState {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

const ORIGIN_TEXT_FIELDS = ["session", "run", "character"] as const;
const ORIGIN_STAMP_FIELDS = ["toolCall", "modelCall"] as const;

/**
 * 归属里编号（`toolCall`、`modelCall`、`step.board`、`step.node`）最多留多少字符。
 *
 * 这几个编号是服务商或 Host 给的，会原样写进等待、效果和 `awaiting-input` 事件，Host 存储又不限一条记录的大小：
 * 一个会吐超长 id 的服务商，每笔副作用的账都跟着变大，所以超长的编号**截到这么长**再记（不拒、不挡工具——三项只作
 * 关联，截过的前缀照样认得出是哪一次）。取 256，和 SDK 里引用 id 的上限一致（`kernel/core/identity.ts` 的 `ID`）；
 * 比任务图绑定时板与节点编号的上限（`orchestration/core/run-collaboration.ts` 的 `COLLABORATION_ID_CHARS`，200）宽，
 * 所以绑定过的步骤原样收得下。`session` / `run` / `character` 是 SDK 自己造的引用 id，不在此列。
 */
export const ORIGIN_STAMP_CHARS = 256;

/**
 * 编号（tool call、model call、板、节点）收成什么样：非空字符串收下，超过 `ORIGIN_STAMP_CHARS` 的截到那么长（不劈开
 * 代理对）；不是字符串或是空串给 `undefined`。**收、读和引擎盖章（`tool/core/invoke.ts` 的 `originOf`）用的是同一个
 * 取法**：引擎盖出的值，链原样收得下、重启后原样读得回。
 */
export function originStamp(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length < 1) return undefined;
  if (value.length <= ORIGIN_STAMP_CHARS) return value;
  const cut = value.slice(0, ORIGIN_STAMP_CHARS);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

const STAMP_EXPECTED = "a non-empty string";

/** 归属里有一栏在、却不合规：只报是哪一栏（和它该是什么样），不回显值。 */
function originInvalid(field: string, expected?: string): never {
  throw createPrologueError(
    "EFFECT_ORIGIN_INVALID",
    `An effect origin's ${field} is present but cannot be read back${expected === undefined ? "" : ` (${expected})`}.`,
  );
}

function freezeStep(value: unknown): NonNullable<EffectOrigin["step"]> {
  const step = typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
  const board = originStamp(step?.board);
  const node = originStamp(step?.node);
  const generation = step?.generation;
  // 任务图的代次从 1 起。
  if (board === undefined || node === undefined || typeof generation !== "number" || !Number.isInteger(generation)
      || generation < 1) {
    return originInvalid("step", `board and node: ${STAMP_EXPECTED}; generation: an integer from 1`);
  }
  return Object.freeze({ board, node, generation });
}

/**
 * 归属的形状，**收和读同一个判据**：进链（`effects.prepare`、`pendings.open`、工作区的 `gate.origin`）时用它收，
 * 从存储读回来（`stored-policy.ts` 的 `parseOrigin`）也用它。所以 SDK 收下的归属，重启后一定读得回来。
 *
 * - `session` / `run` / `character`：在就得是字符串（空串也收，这三栏一直这样读）；
 * - `toolCall` / `modelCall`：在就得是非空字符串，超过 `ORIGIN_STAMP_CHARS` 的截到那么长（`originStamp`）；
 * - `step`：在就得是 `{ board, node, generation }`，板与节点同上（非空、超长截断），代次是不小于 1 的整数。
 *
 * 在却不合规的栏当场拒绝（`EFFECT_ORIGIN_INVALID`，零写入），不收一个自己读不回来的值。值为 `undefined` 的栏
 * 当不在；不认识的键丢掉；一栏都没有就是没有归属（`undefined`），不留一个空对象。结果连同 `step` 都冻住。
 */
export function freezeOrigin(origin: unknown): EffectOrigin | undefined {
  if (origin === undefined) {
    return undefined;
  }
  if (typeof origin !== "object" || origin === null || Array.isArray(origin)) {
    return originInvalid("shape");
  }
  const row = origin as Record<string, unknown>;
  const out: { -readonly [K in keyof EffectOrigin]: EffectOrigin[K] } = {};
  for (const field of ORIGIN_TEXT_FIELDS) {
    const value = row[field];
    if (value === undefined) continue;
    if (typeof value !== "string") originInvalid(field);
    out[field] = value;
  }
  for (const field of ORIGIN_STAMP_FIELDS) {
    if (row[field] === undefined) continue;
    const value = originStamp(row[field]);
    if (value === undefined) originInvalid(field, STAMP_EXPECTED);
    out[field] = value;
  }
  if (row.step !== undefined) {
    out.step = freezeStep(row.step);
  }
  return Object.keys(out).length === 0 ? undefined : Object.freeze(out);
}

/** 引用的形状：两段都是非空、有界的字符串。多余的键丢掉。 */
export function freezeAbout(about: unknown, where = "about"): PendingAbout | undefined {
  if (about === undefined) {
    return undefined;
  }
  const one = about as { session?: unknown; input?: unknown } | null;
  const session = one?.session;
  const input = one?.input;
  if (typeof session !== "string" || typeof input !== "string" || session.length < 1 || input.length < 1
      || session.length > ABOUT_FIELD_CHARS || input.length > ABOUT_FIELD_CHARS) {
    throw createPrologueError(
      "PENDING_KIND_MISMATCH",
      `A pending's ${where} is a { session, input } pair of short, non-empty strings.`,
    );
  }
  return Object.freeze({ session, input });
}

function assertOpenRequest(request: PendingRequest, limits: QuestionnaireLimits): void {
  if (request.kind === "single-choice") {
    if (request.options === undefined || request.options.length < 1) {
      throw createPrologueError("PENDING_KIND_MISMATCH", "A single-choice pending needs options.");
    }
  } else if (request.kind === "questionnaire") {
    assertQuestionsAreBounded(request.questions, limits);
  } else if (request.options !== undefined) {
    throw createPrologueError(
      "PENDING_KIND_MISMATCH",
      `A ${request.kind} pending does not carry options.`,
    );
  }
  if (request.kind !== "questionnaire" && request.questions !== undefined) {
    throw createPrologueError(
      "PENDING_KIND_MISMATCH",
      `A ${request.kind} pending does not carry questions.`,
    );
  }
  if (request.kind === "effect-approval" && request.effectRef === undefined) {
    throw createPrologueError(
      "PENDING_KIND_MISMATCH",
      "An effect-approval pending must name the effect it gates.",
    );
  }
}

/** `limits`：这台 Runtime 的问卷上界（`config.tool.questionnaire`），不给就是缺省那一份。 */
export function createHeldPending(
  request: PendingRequest,
  now: ClockReading,
  limits: QuestionnaireLimits = QUESTIONNAIRE_LIMITS,
): HeldPending {
  assertOpenRequest(request, limits);
  const ttlMs = request.ttlMs !== undefined && Number.isFinite(request.ttlMs) ? Math.max(0, request.ttlMs) : undefined;
  return {
    kind: request.kind,
    state: "open",
    why: request.why,
    options: Object.freeze([...(request.options ?? [])]),
    questions: freezeQuestions(request.questions, limits),
    ...(request.purpose === "information" && (request.kind === "text" || request.kind === "questionnaire")
      && !request.effectRef && request.questionParent && { purpose: request.purpose, questionParent: Object.freeze({ ...request.questionParent }) }),
    effectRef: request.effectRef,
    origin: freezeOrigin(request.origin),
    ...(request.about === undefined ? {} : { about: freezeAbout(request.about) as PendingAbout }),
    ...(ttlMs === undefined ? {} : { expiresAtMs: now.monotonicMs + ttlMs, deadlineWallMs: now.wallTimeMs + ttlMs }),
    preparedAtMs: now.wallTimeMs,
    adjusted: undefined,
  };
}

export function viewPending(id: string, entry: HeldPending): Pending {
  return {
    ref: mintRef("pending", id),
    kind: entry.kind,
    state: entry.state,
    why: entry.why,
    options: entry.options,
    questions: entry.questions,
    ...(entry.purpose && { purpose: entry.purpose }),
    ...(entry.questionParent && { questionParent: entry.questionParent }),
    ...(entry.answeredBy && { answeredBy: entry.answeredBy }),
    effectRef: entry.effectRef,
    origin: entry.origin,
    ...(entry.about === undefined ? {} : { about: entry.about }),
    ...(entry.expiresAtMs === undefined ? {} : { expiresAtMs: entry.expiresAtMs }),
    preparedAtMs: entry.preparedAtMs,
  };
}

/** 过期判定只看 Host 给的单调钟，不看系统时钟。没有期限的等待永不过期。 */
export function expireHeldIfDue(entry: HeldPending, now: ClockReading): HeldPending {
  if (entry.state === "open" && entry.expiresAtMs !== undefined && now.monotonicMs >= entry.expiresAtMs) {
    return { ...entry, state: "expired" };
  }
  return entry;
}

export function cancelHeldPending(entry: HeldPending): HeldPending {
  if (entry.state !== "open") {
    throw createPrologueError("PENDING_ALREADY_SETTLED", `This pending is already ${entry.state}.`);
  }
  return { ...entry, state: "cancelled" };
}

// Only the runtime that verifies the two live board bindings stamps an answer.
// Plain data submitted to the public Pending ledger cannot set this field.
const parentSource = Symbol("parentSource");
export function parentAnswer<T extends PendingAnswer>(answer: T, source: NonNullable<Pending["answeredBy"]>): T {
  return { ...answer, [parentSource]: Object.freeze(source) };
}

function settle(
  entry: HeldPending,
  extra?: {
    readonly adjusted?: Readonly<Record<string, unknown>>;
    readonly value?: string | boolean;
    readonly picked?: readonly QuestionnairePick[];
  },
): HeldPending {
  return {
    ...entry,
    state: "settled",
    ...(extra?.adjusted === undefined ? {} : { adjusted: extra.adjusted }),
    ...(extra?.value === undefined ? {} : { value: extra.value }),
    ...(extra?.picked === undefined ? {} : { picked: extra.picked }),
  };
}

/**
 * 纯回答转换。种类对不上、编号越界、已结束再答——**等待零变化**。
 *
 * 过期用本进程单调钟。`later` 新开一笔，期限和来源原样带走。
 */
export function answerHeldPending(
  entry: HeldPending,
  answer: PendingAnswer & { readonly [parentSource]?: Pending["answeredBy"] },
  now: ClockReading,
  newId: () => string,
): AnsweredPending {
  const current = expireHeldIfDue(entry, now);
  if (current.state !== "open") {
    throw createPrologueError(
      current.state === "expired" ? "PENDING_EXPIRED" : "PENDING_ALREADY_SETTLED",
      `This pending is ${current.state}; answering it changes nothing.`,
    );
  }
  if (answer.kind !== current.kind) {
    throw createPrologueError(
      "PENDING_KIND_MISMATCH",
      `This pending expects a ${current.kind} answer, not ${answer.kind}.`,
    );
  }

  if ((answer.kind === "text" && typeof answer.text !== "string") ||
      (answer.kind === "confirmation" && typeof answer.yes !== "boolean")) {
    throw createPrologueError("PENDING_KIND_MISMATCH", "The value does not match the original question.");
  }
  const answeredBy = answer[parentSource];
  if (answeredBy && (entry.purpose !== "information" || entry.effectRef || (answer.kind !== "text" && answer.kind !== "questionnaire"))) {
    throw createPrologueError("PENDING_KIND_MISMATCH", "A parent step can only supply information, never a decision.");
  }
  const question = answeredBy ? { ...current, answeredBy } : current;
  if (answer.kind === "text") {
    return {
      held: settle(question, { value: answer.text }),
      outcome: { authorized: false, value: answer.text },
      reopened: undefined,
    };
  }
  if (answer.kind === "single-choice") {
    const picked = current.options.find((option) => option.index === answer.index);
    if (picked === undefined) {
      throw createPrologueError(
        "PENDING_KIND_MISMATCH",
        "That option index is not one of the frozen options.",
      );
    }
    return {
      held: settle(current, { value: picked.label }),
      outcome: { authorized: false, value: picked.label },
      reopened: undefined,
    };
  }
  if (answer.kind === "confirmation") {
    return {
      held: settle(current, { value: answer.yes }),
      outcome: { authorized: false, value: answer.yes },
      reopened: undefined,
    };
  }
  if (answer.kind === "questionnaire") {
    const picked = pickAnswers(current.questions, answer.answers);
    return {
      held: settle(question, { picked }),
      outcome: { authorized: false, picked },
      reopened: undefined,
    };
  }

  switch (answer.answer) {
    case "allow":
      return {
        held: settle(current),
        outcome: {
          authorized: true,
          ...(answer.remember === undefined ? { lifespan: "once" } : { remember: answer.remember, lifespan: "permanent" }),
        },
        reopened: undefined,
      };
    case "deny":
      return {
        held: settle(current),
        outcome: { authorized: false },
        reopened: undefined,
      };
    case "adjust": {
      if (answer.adjusted === undefined) {
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          "An adjust answer must submit the changed input together with the answer.",
        );
      }
      const adjusted = Object.freeze({ ...answer.adjusted });
      return {
        held: settle(current, { adjusted }),
        outcome: { authorized: false, adjusted },
        reopened: undefined,
      };
    }
    case "later": {
      const id = newId();
      const reopened: HeldPending = {
        kind: current.kind,
        state: "open",
        why: current.why,
        options: current.options,
        questions: current.questions,
        effectRef: current.effectRef,
        origin: current.origin,
        ...(current.expiresAtMs === undefined ? {} : { expiresAtMs: current.expiresAtMs }),
        ...(current.deadlineWallMs === undefined ? {} : { deadlineWallMs: current.deadlineWallMs }),
        preparedAtMs: current.preparedAtMs,
        adjusted: undefined,
      };
      return {
        held: settle(current),
        outcome: { authorized: false },
        reopened: { id, held: reopened },
      };
    }
  }
}

type RevivedPending = { readonly status: "open" | "expired" | "ended"; readonly held: HeldPending };

/**
 * 把落盘记录换到新进程的单调钟上。
 *
 * 已结束的保持终态，不进可回答集合。**没有期限的等待跨重启照样开着**——重启不是关闭等待的理由；
 * 有期限的用墙钟剩多少去换新的单调钟，不重置、不延长。
 */
export function reviveHeldPending(entry: HeldPending, now: ClockReading): RevivedPending {
  if (entry.state === "settled" || entry.state === "cancelled") {
    return { status: "ended", held: entry };
  }
  if (entry.deadlineWallMs === undefined) {
    return entry.state === "expired" ? { status: "expired", held: entry } : { status: "open", held: entry };
  }
  const remaining = entry.deadlineWallMs - now.wallTimeMs;
  if (remaining <= 0 || entry.state === "expired") {
    return {
      status: "expired",
      held: {
        ...entry,
        state: "expired",
        expiresAtMs: now.monotonicMs,
      },
    };
  }
  return {
    status: "open",
    held: {
      ...entry,
      state: "open",
      expiresAtMs: now.monotonicMs + remaining,
    },
  };
}
