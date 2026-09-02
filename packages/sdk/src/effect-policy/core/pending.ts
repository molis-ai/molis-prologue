import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";

/**
 * **全世界只有一种等待。** 四种形态共用同一个实体和同一套终态，
 * 不给审批另开一套。
 */
export type PendingKind = "text" | "single-choice" | "confirmation" | "effect-approval";

export type PendingState = "open" | "settled" | "expired" | "cancelled";

/** 副作用审批的四种答复。**`later` 不是放行。** */
export type ApprovalAnswer = "allow" | "adjust" | "deny" | "later";

export interface PendingOption {
  /** 选项编号。系统按编号从**准备时冻住的**选项里精确取值。 */
  readonly index: number;
  readonly label: string;
}

export interface PendingRequest {
  readonly kind: PendingKind;
  /** 给人看的安全说明。不含密钥和不必需正文。 */
  readonly why: string;
  /** 单选才有。准备时冻住，回答时不接受新选项。 */
  readonly options?: readonly PendingOption[];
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
export interface ApprovalReply {
  readonly kind: "effect-approval";
  readonly answer: ApprovalAnswer;
  /** `adjust` 才有：改过的输入。新旧必须一次提交。 */
  readonly adjusted?: Readonly<Record<string, unknown>>;
}

export type PendingAnswer = TextAnswer | ChoiceAnswer | ConfirmationAnswer | ApprovalReply;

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
}

export interface PendingLedger {
  open(request: PendingRequest, now: ClockReading): Pending;
  get(ref: ExactRef<"pending">): Pending | undefined;
  /** 回答。种类对不上、编号越界、已结束再答——**等待和动作零变化**。 */
  answer(ref: ExactRef<"pending">, answer: PendingAnswer, now: ClockReading): PendingOutcome;
  cancel(ref: ExactRef<"pending">): Pending;
  /** 按当前时钟把过期的定死。过期就是过期，不能往后推。 */
  sweep(now: ClockReading): readonly Pending[];
}

interface Held {
  kind: PendingKind;
  state: PendingState;
  why: string;
  options: readonly PendingOption[];
  effectRef: ExactRef<"effect"> | undefined;
  expiresAtMs: number;
}

export function createPendingLedger(newId: () => string): PendingLedger {
  const held = new Map<string, Held>();

  const view = (id: string, entry: Held): Pending => ({
    ref: mintRef("pending", id),
    kind: entry.kind,
    state: entry.state,
    why: entry.why,
    options: entry.options,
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
      } else if (request.options !== undefined) {
        // 确认没有机器选项；文本就是一段有界文字。
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          `A ${request.kind} pending does not carry options.`,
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
        effectRef: request.effectRef,
        expiresAtMs: now.monotonicMs + request.ttlMs,
      });
      return view(id, held.get(id) as Held);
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
        // 值从冻住的选项里精确取出，不接受调用方送来的值。
        return { pending: view(ref.id, entry), authorized: false, value: picked.label };
      }
      if (answer.kind === "confirmation") {
        entry.state = "settled";
        return { pending: view(ref.id, entry), authorized: false, value: answer.yes };
      }

      // 副作用审批。
      switch (answer.answer) {
        case "allow":
          entry.state = "settled";
          return { pending: view(ref.id, entry), authorized: true };
        case "deny":
          entry.state = "settled";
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
          return {
            pending: view(ref.id, entry),
            authorized: false,
            adjusted: Object.freeze({ ...answer.adjusted }),
          };
        }
        case "later": {
          // 只新开一笔仍打开的等待。动作不变、不授权、**过期时间不往后推**。
          entry.state = "settled";
          const nextId = newId();
          held.set(nextId, {
            kind: entry.kind,
            state: "open",
            why: entry.why,
            options: entry.options,
            effectRef: entry.effectRef,
            expiresAtMs: entry.expiresAtMs,
          });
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
      return view(ref.id, entry);
    },

    sweep(now: ClockReading): readonly Pending[] {
      const expired: Pending[] = [];
      for (const [id, entry] of held) {
        const before = entry.state;
        expireIfDue(entry, now);
        if (before === "open" && entry.state === "expired") {
          expired.push(view(id, entry));
        }
      }
      return expired;
    },
  };
}
