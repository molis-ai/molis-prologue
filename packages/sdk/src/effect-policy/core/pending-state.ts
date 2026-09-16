import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { RuleMatcher, RuleScope } from "./rules.js";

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
export interface EffectOrigin {
  /** 确知的 Session。单独发起的工作区操作可以只有这一项。 */
  readonly session?: string;
  /** 哪一次 Run。子 Agent 在自己那条上，所以这里认得出它。 */
  readonly run?: string;
  /**
   * 那一刻是哪个角色在跑，精确到 `id@version`。
   *
   * **没点名就是没有**，不编一个：默认执行者不是一份隐形档案。
   */
  readonly character?: string;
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

export interface PendingOption {
  /** 选项编号。系统按编号从**准备时冻住的**选项里精确取值。 */
  readonly index: number;
  readonly label: string;
}

/**
 * 一道题。选项**在准备时就冻住**：回答只给编号，值由系统从冻住的
 * 那份里精确取出——否则调用方可以送来一个从没出现过的答案。
 */
export interface PendingQuestion {
  readonly index: number;
  readonly prompt: string;
  readonly options: readonly PendingOption[];
  /** 可以多选吗。**默认单选。** */
  readonly multiple?: boolean;
  /** 允许填「其他」。**默认不允许**——开放输入要显式开。 */
  readonly allowOther?: boolean;
}

/**
 * 一组题的上界。
 *
 * **这不是旋钮。** 它挡的是「模型一次甩出五百道题」——那不是在问人，
 * 那是把人当成一个填表机器。有界是这一册的要求，不是某个场景的偏好。
 */
export const QUESTIONNAIRE_LIMITS = Object.freeze({
  maxQuestions: 10,
  maxOptionsPerQuestion: 20,
  maxOtherChars: 500,
});

export interface PendingRequest {
  readonly kind: PendingKind;
  /** 给人看的安全说明。不含密钥和不必需正文。 */
  readonly why: string;
  /** 单选才有。准备时冻住，回答时不接受新选项。 */
  readonly options?: readonly PendingOption[];
  /** `questionnaire` 才有。准备时冻住，回答时不接受新题也不接受新选项。 */
  readonly questions?: readonly PendingQuestion[];
  /** 相对现在多久过期。过期判定走 Host 时钟。 */
  readonly ttlMs: number;
  /** 副作用审批才有：这一笔动作的引用。 */
  readonly effectRef?: ExactRef<"effect">;
  /** 谁在要。见 `EffectOrigin`——**引擎记的，不是调用方说的**。 */
  readonly origin?: EffectOrigin;
}

export interface Pending {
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
  readonly expiresAtMs: number;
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

/** 一组题的答复。**每题恰好答一次**，不接受漏答或重复。 */
export interface QuestionnaireAnswer {
  readonly kind: "questionnaire";
  readonly answers: readonly Readonly<{
    /** 答的是哪一道。必须是准备时那组题里的编号。 */
    question: number;
    /** 选了哪几项。**只给编号**，值由系统从冻住的选项里取。 */
    indexes: readonly number[];
    /** 「其他」那一栏。**只有开了 `allowOther` 的题才接。** */
    other?: string;
  }>[];
}

/** 一道题取出来的答案。值来自**冻住的**选项，不是调用方送的。 */
export interface QuestionnairePick {
  readonly question: number;
  readonly labels: readonly string[];
  readonly other: string | undefined;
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
}

/**
 * 等待的内部记录。纯状态，不含存储版本。
 *
 * `deadlineWallMs` 是跨进程可比较的墙钟期限；`expiresAtMs` 是本进程
 * 单调钟。恢复时用墙钟剩多少去换新的单调钟，不重置、不延长 TTL。
 */
export interface HeldPending {
  readonly kind: PendingKind;
  readonly state: PendingState;
  readonly why: string;
  readonly options: readonly PendingOption[];
  readonly questions: readonly PendingQuestion[];
  readonly effectRef: ExactRef<"effect"> | undefined;
  readonly origin: EffectOrigin | undefined;
  readonly expiresAtMs: number;
  readonly deadlineWallMs: number;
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

export interface OpenedPending {
  readonly id: string;
  readonly held: HeldPending;
}

export interface AnsweredPending {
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

export function freezeOrigin(origin: EffectOrigin | undefined): EffectOrigin | undefined {
  if (origin === undefined) {
    return undefined;
  }
  return Object.freeze({
    ...(origin.session === undefined ? {} : { session: origin.session }),
    ...(origin.run === undefined ? {} : { run: origin.run }),
    ...(origin.character === undefined ? {} : { character: origin.character }),
  });
}

export function freezeQuestions(
  questions: readonly PendingQuestion[] | undefined,
): readonly PendingQuestion[] {
  return Object.freeze(
    (questions ?? []).map((one) =>
      Object.freeze({
        index: one.index,
        prompt: one.prompt,
        options: Object.freeze([...one.options]),
        ...(one.multiple === undefined ? {} : { multiple: one.multiple }),
        ...(one.allowOther === undefined ? {} : { allowOther: one.allowOther }),
      }),
    ),
  );
}

/** 一组题必须有界，而且题号和选项号都要自洽。 */
export function assertQuestionsAreBounded(questions: readonly PendingQuestion[] | undefined): void {
  if (questions === undefined || questions.length < 1) {
    throw createPrologueError("PENDING_KIND_MISMATCH", "A questionnaire pending needs questions.");
  }
  if (questions.length > QUESTIONNAIRE_LIMITS.maxQuestions) {
    throw createPrologueError(
      "PENDING_KIND_MISMATCH",
      `A questionnaire may ask at most ${QUESTIONNAIRE_LIMITS.maxQuestions} questions.`,
    );
  }
  const seen = new Set<number>();
  for (const one of questions) {
    if (seen.has(one.index)) {
      throw createPrologueError("PENDING_KIND_MISMATCH", `Question ${one.index} appears twice.`);
    }
    seen.add(one.index);
    if (one.options.length < 1) {
      throw createPrologueError(
        "PENDING_KIND_MISMATCH",
        `Question ${one.index} needs at least one option.`,
      );
    }
    if (one.options.length > QUESTIONNAIRE_LIMITS.maxOptionsPerQuestion) {
      throw createPrologueError(
        "PENDING_KIND_MISMATCH",
        `Question ${one.index} may offer at most ${QUESTIONNAIRE_LIMITS.maxOptionsPerQuestion} options.`,
      );
    }
  }
}

export function assertOpenRequest(request: PendingRequest): void {
  if (request.kind === "single-choice") {
    if (request.options === undefined || request.options.length < 1) {
      throw createPrologueError("PENDING_KIND_MISMATCH", "A single-choice pending needs options.");
    }
  } else if (request.kind === "questionnaire") {
    assertQuestionsAreBounded(request.questions);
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

export function createHeldPending(request: PendingRequest, now: ClockReading): HeldPending {
  assertOpenRequest(request);
  const ttlMs = Number.isFinite(request.ttlMs) ? Math.max(0, request.ttlMs) : 0;
  return {
    kind: request.kind,
    state: "open",
    why: request.why,
    options: Object.freeze([...(request.options ?? [])]),
    questions: freezeQuestions(request.questions),
    effectRef: request.effectRef,
    origin: freezeOrigin(request.origin),
    expiresAtMs: now.monotonicMs + ttlMs,
    deadlineWallMs: now.wallTimeMs + ttlMs,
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
    effectRef: entry.effectRef,
    origin: entry.origin,
    expiresAtMs: entry.expiresAtMs,
    preparedAtMs: entry.preparedAtMs,
  };
}

/** 过期判定只看 Host 给的单调钟，不看系统时钟。 */
export function expireHeldIfDue(entry: HeldPending, now: ClockReading): HeldPending {
  if (entry.state === "open" && now.monotonicMs >= entry.expiresAtMs) {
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

/**
 * 按编号从**冻住的**那组题里取值。
 *
 * 值一律从冻住的选项里取，不用调用方送来的字符串——否则界面上从没
 * 出现过的选项也能被「选中」。
 */
function pickAnswers(
  questions: readonly PendingQuestion[],
  answers: QuestionnaireAnswer["answers"],
): readonly QuestionnairePick[] {
  if (answers.length !== questions.length) {
    throw createPrologueError(
      "PENDING_KIND_MISMATCH",
      `This questionnaire has ${questions.length} questions; the answer covered ${answers.length}.`,
    );
  }
  const answered = new Set<number>();
  const picks: QuestionnairePick[] = [];
  for (const one of answers) {
    const question = questions.find((each) => each.index === one.question);
    if (question === undefined) {
      throw createPrologueError(
        "PENDING_KIND_MISMATCH",
        `Question ${one.question} is not one of the frozen questions.`,
      );
    }
    if (answered.has(one.question)) {
      throw createPrologueError(
        "PENDING_KIND_MISMATCH",
        `Question ${one.question} was answered twice.`,
      );
    }
    answered.add(one.question);
    if (question.multiple !== true && one.indexes.length > 1) {
      throw createPrologueError(
        "PENDING_KIND_MISMATCH",
        `Question ${one.question} is single-select; it got ${one.indexes.length} choices.`,
      );
    }
    const seen = new Set<number>();
    const labels: string[] = [];
    for (const index of one.indexes) {
      if (seen.has(index)) {
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          `Question ${one.question} picked option ${index} twice.`,
        );
      }
      seen.add(index);
      const option = question.options.find((each) => each.index === index);
      if (option === undefined) {
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          `Option ${index} is not one of question ${one.question}'s frozen options.`,
        );
      }
      labels.push(option.label);
    }
    if (one.other !== undefined) {
      if (question.allowOther !== true) {
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          `Question ${one.question} does not accept an "other" answer.`,
        );
      }
      if (one.other.length > QUESTIONNAIRE_LIMITS.maxOtherChars) {
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          `An "other" answer may not exceed ${QUESTIONNAIRE_LIMITS.maxOtherChars} characters.`,
        );
      }
    }
    if (labels.length < 1 && one.other === undefined) {
      throw createPrologueError(
        "PENDING_KIND_MISMATCH",
        `Question ${one.question} was left blank.`,
      );
    }
    picks.push(
      Object.freeze({
        question: one.question,
        labels: Object.freeze(labels),
        other: one.other,
      }),
    );
  }
  return Object.freeze(picks);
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
  answer: PendingAnswer,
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

  if (answer.kind === "text") {
    return {
      held: settle(current, { value: answer.text }),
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
      held: settle(current, { picked }),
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
          ...(answer.remember === undefined ? {} : { remember: answer.remember }),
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
        expiresAtMs: current.expiresAtMs,
        deadlineWallMs: current.deadlineWallMs,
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

export type RevivedPending =
  | { readonly status: "open" | "expired" | "ended"; readonly held: HeldPending }
  | { readonly status: "unrecoverable" };

/**
 * 把落盘记录换到新进程的单调钟上。
 *
 * 没有有效墙钟期限的旧数据不得复活为可批准。已结束的保持终态，
 * 不进可回答集合。
 */
export function reviveHeldPending(entry: HeldPending, now: ClockReading): RevivedPending {
  if (entry.state === "settled" || entry.state === "cancelled") {
    return { status: "ended", held: entry };
  }
  if (!Number.isFinite(entry.deadlineWallMs) || entry.deadlineWallMs <= 0) {
    return { status: "unrecoverable" };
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
