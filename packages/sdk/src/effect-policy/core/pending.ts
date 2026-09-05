import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { RuleMatcher, RuleScope } from "./rules.js";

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
  readonly expiresAtMs: number;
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

export interface PendingLedger {
  open(request: PendingRequest, now: ClockReading): Pending;
  get(ref: ExactRef<"pending">): Pending | undefined;
  /** 回答。种类对不上、编号越界、已结束再答——**等待和动作零变化**。 */
  answer(ref: ExactRef<"pending">, answer: PendingAnswer, now: ClockReading): PendingOutcome;
  cancel(ref: ExactRef<"pending">): Pending;
  /** 按当前时钟把过期的定死。过期就是过期，不能往后推。 */
  sweep(now: ClockReading): readonly Pending[];
  /**
   * 从落盘里把打开中的等待读回来。**重启后它们还在。**
   *
   * 只读**打开中**的：已经结束的读回来就等于让人能再答一次一笔结掉
   * 的等待，那是这一册明确禁的。过期判定仍走 Host 时钟——读回来的
   * 那一刻就按当前读数扫一遍。
   */
  restore(now: ClockReading): Promise<readonly Pending[]>;
  /** 落盘失败往哪报。**不吞**——吞了重启后等待悄悄不见而没人知道。 */
  onStoreFailure(sink: (id: string, error: unknown) => void): void;
}

interface Held {
  kind: PendingKind;
  state: PendingState;
  why: string;
  options: readonly PendingOption[];
  questions: readonly PendingQuestion[];
  effectRef: ExactRef<"effect"> | undefined;
  expiresAtMs: number;
}

/** 一组题必须有界，而且题号和选项号都要自洽。 */
function assertQuestionsAreBounded(questions: readonly PendingQuestion[] | undefined): void {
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
      // 题号撞了就说不清「第 2 题」指的是哪一道。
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
      // 单选题给两个答案，挑一个就是替人做决定。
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
        // 开放输入要显式开。**没开就是没开**，不因为人填了就接受。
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
      // 一题也不能空着交。空着不是「没意见」，是没答。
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

/**
 * 等待账落盘用的窄口。**只搬状态，不认识存储是什么。**
 *
 * 没有它，等待就是纯内存的：进程一重启，「有一笔写在等你点」这件事
 * 就消失了——而那笔副作用还在链上等着，谁也叫不醒它。
 */
export interface PendingStore {
  save(id: string, row: Readonly<Record<string, unknown>>): Promise<void>;
  drop(id: string): Promise<void>;
  loadAll(): Promise<readonly Readonly<{ id: string; row: Readonly<Record<string, unknown>> }>[]>;
}

export function createPendingLedger(newId: () => string, store?: PendingStore): PendingLedger {
  const held = new Map<string, Held>();

  /**
   * 落盘是**追着状态走**的，失败只报不拦。
   *
   * 拦的话，一次磁盘满就能让人点不动「允许」；不报的话，重启之后那笔
   * 等待悄悄不见了而没人知道为什么。
   */
  const persist = (id: string, entry: Held): void => {
    if (store === undefined) {
      return;
    }
    void store.save(id, { ...entry }).catch((error: unknown) => {
      onStoreFailure?.(id, error);
    });
  };
  let onStoreFailure: ((id: string, error: unknown) => void) | undefined;

  /** 把到点的定死并落盘。过期就是过期，不能往后推。 */
  const sweepNow = (now: ClockReading): readonly Pending[] => {
    const expired: Pending[] = [];
    for (const [id, entry] of held) {
      const before = entry.state;
      expireIfDue(entry, now);
      if (before === "open" && entry.state === "expired") {
        expired.push(view(id, entry));
        // 过期也要落盘，不然重启之后它又变回打开中的。
        persist(id, entry);
      }
    }
    return expired;
  };

  const view = (id: string, entry: Held): Pending => ({
    ref: mintRef("pending", id),
    kind: entry.kind,
    state: entry.state,
    why: entry.why,
    options: entry.options,
    questions: entry.questions,
    effectRef: entry.effectRef,
    expiresAtMs: entry.expiresAtMs,
  });

  /** 过期判定只看 Host 给的单调钟，不看系统时钟。 */
  const expireIfDue = (entry: Held, now: ClockReading): void => {
    if (entry.state === "open" && now.monotonicMs >= entry.expiresAtMs) {
      entry.state = "expired";
    }
  };

  return {
    open(request: PendingRequest, now: ClockReading): Pending {
      if (request.kind === "single-choice") {
        if (request.options === undefined || request.options.length < 1) {
          throw createPrologueError("PENDING_KIND_MISMATCH", "A single-choice pending needs options.");
        }
      } else if (request.kind === "questionnaire") {
        assertQuestionsAreBounded(request.questions);
      } else if (request.options !== undefined) {
        // 确认没有机器选项；文本就是一段有界文字。
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          `A ${request.kind} pending does not carry options.`,
        );
      }
      if (request.kind !== "questionnaire" && request.questions !== undefined) {
        // 别的种类不带题目。**带了就是种类用错了**，不是「顺手多给点」。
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
      const id = newId();
      held.set(id, {
        kind: request.kind,
        state: "open",
        why: request.why,
        options: Object.freeze([...(request.options ?? [])]),
        // **冻住。** 回答时只认这一份里的编号。
        questions: Object.freeze(
          (request.questions ?? []).map((one) =>
            Object.freeze({ ...one, options: Object.freeze([...one.options]) }),
          ),
        ),
        effectRef: request.effectRef,
        expiresAtMs: now.monotonicMs + request.ttlMs,
      });
      const entry = held.get(id) as Held;
      persist(id, entry);
      return view(id, entry);
    },

    get(ref: ExactRef<"pending">): Pending | undefined {
      const entry = held.get(ref.id);
      return entry === undefined ? undefined : view(ref.id, entry);
    },

    answer(ref: ExactRef<"pending">, answer: PendingAnswer, now: ClockReading): PendingOutcome {
      const entry = held.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
      }
      expireIfDue(entry, now);
      if (entry.state !== "open") {
        // 已经结束的等待不能再答、不能稍后、不能取消。零变化。
        throw createPrologueError(
          entry.state === "expired" ? "PENDING_EXPIRED" : "PENDING_ALREADY_SETTLED",
          `This pending is ${entry.state}; answering it changes nothing.`,
        );
      }
      if (answer.kind !== entry.kind) {
        // 种类对不上：等待和动作都零变化。
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          `This pending expects a ${entry.kind} answer, not ${answer.kind}.`,
        );
      }

      if (answer.kind === "text") {
        entry.state = "settled";
        persist(ref.id, entry);
        return { pending: view(ref.id, entry), authorized: false, value: answer.text };
      }
      if (answer.kind === "single-choice") {
        const picked = entry.options.find((option) => option.index === answer.index);
        if (picked === undefined) {
          // 编号越界：零变化，等待还开着。
          throw createPrologueError(
            "PENDING_KIND_MISMATCH",
            "That option index is not one of the frozen options.",
          );
        }
        entry.state = "settled";
        persist(ref.id, entry);
        // 值从冻住的选项里精确取出，不接受调用方送来的值。
        return { pending: view(ref.id, entry), authorized: false, value: picked.label };
      }
      if (answer.kind === "confirmation") {
        entry.state = "settled";
        persist(ref.id, entry);
        return { pending: view(ref.id, entry), authorized: false, value: answer.yes };
      }
      if (answer.kind === "questionnaire") {
        /*
         * 每题恰好答一次。
         *
         * 漏答不能当成「这题没意见」——那会让一份半填的表被读成填完了；
         * 重复答也不行，两个答案里挑一个就是替人做决定。
         */
        const picked = pickAnswers(entry.questions, answer.answers);
        entry.state = "settled";
        persist(ref.id, entry);
        // 一组题不是一次授权。**它只是问了几句话。**
        return { pending: view(ref.id, entry), authorized: false, picked };
      }

      // 副作用审批。
      switch (answer.answer) {
        case "allow":
          entry.state = "settled";
          persist(ref.id, entry);
        persist(ref.id, entry);
          return {
            pending: view(ref.id, entry),
            authorized: true,
            ...(answer.remember === undefined ? {} : { remember: answer.remember }),
          };
        case "deny":
          entry.state = "settled";
          persist(ref.id, entry);
        persist(ref.id, entry);
          return { pending: view(ref.id, entry), authorized: false };
        case "adjust": {
          if (answer.adjusted === undefined) {
            throw createPrologueError(
              "PENDING_KIND_MISMATCH",
              "An adjust answer must submit the changed input together with the answer.",
            );
          }
          // 旧等待结束，旧批准作废，**这一步不直接授权**。
          entry.state = "settled";
          persist(ref.id, entry);
        persist(ref.id, entry);
          return {
            pending: view(ref.id, entry),
            authorized: false,
            adjusted: Object.freeze({ ...answer.adjusted }),
          };
        }
        case "later": {
          // 只新开一笔仍打开的等待。动作不变、不授权、**过期时间不往后推**。
          entry.state = "settled";
          persist(ref.id, entry);
        persist(ref.id, entry);
          const nextId = newId();
          held.set(nextId, {
            kind: entry.kind,
            state: "open",
            why: entry.why,
            options: entry.options,
            questions: entry.questions,
            effectRef: entry.effectRef,
            // **过期时间不往后推。** 稍后是挂起，不是续命。
            expiresAtMs: entry.expiresAtMs,
          });
          // 新开的那一笔也要落盘，不然重启后它就没了。
          persist(nextId, held.get(nextId) as Held);
          return {
            pending: view(ref.id, entry),
            authorized: false,
            reopened: view(nextId, held.get(nextId) as Held),
          };
        }
      }
    },

    cancel(ref: ExactRef<"pending">): Pending {
      const entry = held.get(ref.id);
      if (entry === undefined) {
        throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
      }
      if (entry.state !== "open") {
        throw createPrologueError("PENDING_ALREADY_SETTLED", `This pending is already ${entry.state}.`);
      }
      entry.state = "cancelled";
      persist(ref.id, entry);
      return view(ref.id, entry);
    },

    async restore(now: ClockReading): Promise<readonly Pending[]> {
      if (store === undefined) {
        return [];
      }
      const rows = await store.loadAll();
      for (const one of rows) {
        const parsed = one.row as unknown as Held;
        if (typeof parsed.kind !== "string" || typeof parsed.expiresAtMs !== "number") {
          // 读回来一行不成形的。**报出来，不当成一笔等待。**
          onStoreFailure?.(one.id, new Error("That stored pending row was not shaped like a pending."));
          continue;
        }
        /*
         * **已经结束的不读回来。**
         *
         * 读回来就等于让人能再答一次一笔结掉的等待——那是这一册明确
         * 禁的。落盘里那一行留着做审计，不进现役账。
         */
        if (parsed.state === "open") {
          held.set(one.id, parsed);
        }
      }
      // 过期判定仍走 Host 时钟：读回来这一刻就按当前读数扫一遍。
      sweepNow(now);
      const back: Pending[] = [];
      for (const [id, entry] of held) {
        if (entry.state === "open") {
          back.push(view(id, entry));
        }
      }
      return Object.freeze(back);
    },

    onStoreFailure(sink: (id: string, error: unknown) => void): void {
      onStoreFailure = sink;
    },

    sweep(now: ClockReading): readonly Pending[] {
      return sweepNow(now);
    },
  };
}
