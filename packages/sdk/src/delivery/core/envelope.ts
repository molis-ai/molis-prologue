import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 同一应用里，一个 Session 给另一个 Session 寄一封可恢复的信。
 *
 * **寄出不等于对方接受，更不等于事情做完。** 三件事各有回执——把它们
 * 合成一个「已发送」是这一块最容易犯的错。
 */
export type EnvelopeKind =
  | "notice"
  | "request"
  | "reply"
  | "handoff"
  | "status"
  | "cancel-request"
  | "inject";

export type EnvelopeState =
  /** 入队了。**还没送到。** */
  | "queued"
  /** 送到了。**对方还没接受。** */
  | "delivered"
  /** 对方接受了。**事情还没做完。** */
  | "accepted"
  | "rejected"
  | "completed"
  | "expired"
  | "cancelled";

export interface EnvelopeInput {
  readonly to: ExactRef<"session">;
  readonly from: ExactRef<"session">;
  readonly kind: EnvelopeKind;
  /** 有界正文。太长的走资源引用。 */
  readonly body: string;
  /** 大正文的引用。 */
  readonly refs?: readonly ExactRef<"resource">[];
  /** 同一键同一内容只一条；内容不同冲突。 */
  readonly idempotencyKey: string;
  readonly ttlMs?: number;
  /** 已经转过几手。**防止一封信在两个 Session 之间来回弹。** */
  readonly hops?: number;
}

export interface Envelope {
  readonly ref: ExactRef<"envelope">;
  readonly to: ExactRef<"session">;
  readonly from: ExactRef<"session">;
  readonly kind: EnvelopeKind;
  readonly body: string;
  readonly refs: readonly ExactRef<"resource">[];
  readonly state: EnvelopeState;
  readonly hops: number;
  readonly expiresAtMs: number;
  /** 终态之后来的答复只记在这里，**不再改业务对象**。 */
  readonly lateReplies: readonly string[];
}

export interface DeliveryLimits {
  readonly maxBodyChars: number;
  readonly maxHops: number;
  /** 一个 Session 一次最多寄给几个人。 */
  readonly maxFanOut: number;
  readonly defaultTtlMs: number;
  /**
   * 终态通知档位：关 / 只失败 / 每次。**默认关。**
   *
   * 放在这一族里是因为它归投递那一册；语义和上界都在 `notify`。
   */
  readonly notify: "off" | "failures" | "always";
}

export const DEFAULT_DELIVERY_LIMITS: DeliveryLimits = {
  maxBodyChars: 4000,
  maxHops: 4,
  maxFanOut: 8,
  defaultTtlMs: 30 * 60 * 1000,
  // **默认关**：不问就不发，这一册最要紧的一条。
  notify: "off",
};

/** 正文里不许出现的东西。**信是要被别人读的。** */
const SECRET_SHAPED = /\b(?:sk|pk|api|key|token|bearer|secret)[-_][A-Za-z0-9_-]{8,}\b/gi;
const ABSOLUTE_PATH = /(?:\/(?:Users|home|var|tmp|etc|opt|private)\/[^\s"']*|[A-Za-z]:\\[^\s"']*)/g;

export interface DeliveryBox {
  send(input: EnvelopeInput, nowMs: number): Envelope;
  /** 标记送到。**送达不是接受。** */
  markDelivered(ref: ExactRef<"envelope">, nowMs: number): Envelope;
  /** 对方接受或拒绝。**接受不是完成。** */
  respond(ref: ExactRef<"envelope">, accepted: boolean, nowMs: number): Envelope;
  /** 事情真的做完了。 */
  complete(ref: ExactRef<"envelope">, nowMs: number): Envelope;
  cancel(ref: ExactRef<"envelope">): Envelope;
  /**
   * 终态之后来的答复。
   *
   * **只记录，不再改业务对象。** 取消之后再来的迟到答复不能写错原来的任务。
   */
  recordLate(ref: ExactRef<"envelope">, note: string): Envelope;
  inboxOf(session: ExactRef<"session">): readonly Envelope[];
  get(ref: ExactRef<"envelope">): Envelope;
}

interface Held {
  readonly ref: ExactRef<"envelope">;
  readonly input: EnvelopeInput;
  readonly body: string;
  readonly hops: number;
  readonly expiresAtMs: number;
  state: EnvelopeState;
  lateReplies: string[];
}

const TERMINAL: readonly EnvelopeState[] = ["rejected", "completed", "expired", "cancelled"];

export function createDeliveryBox(input: {
  readonly newId: () => string;
  /** 收件人存在且有权。**不存在、已关、越权，发出前拒绝。** */
  readonly canReceive: (session: ExactRef<"session">) => boolean;
  readonly limits?: DeliveryLimits;
}): DeliveryBox {
  const limits = input.limits ?? DEFAULT_DELIVERY_LIMITS;
  const held = new Map<string, Held>();
  const byKey = new Map<string, string>();
  const sentBy = new Map<string, number>();

  const view = (entry: Held, nowMs?: number): Envelope => {
    // 到点就是过期。**用传进来的时刻判**——领域不直取系统钟。
    const state =
      nowMs !== undefined && !TERMINAL.includes(entry.state) && nowMs >= entry.expiresAtMs
        ? "expired"
        : entry.state;
    if (state === "expired") {
      entry.state = "expired";
    }
    return {
      ref: entry.ref,
      to: entry.input.to,
      from: entry.input.from,
      kind: entry.input.kind,
      body: entry.body,
      refs: [...(entry.input.refs ?? [])],
      state,
      hops: entry.hops,
      expiresAtMs: entry.expiresAtMs,
      lateReplies: [...entry.lateReplies],
    };
  };

  const entryOf = (ref: ExactRef<"envelope">): Held => {
    const found = held.get(ref.id);
    if (found === undefined) {
      throw createPrologueError("DELIVERY_NOT_FOUND", "That envelope does not exist.");
    }
    return found;
  };

  return {
    send(request, nowMs): Envelope {
      // 一、收件人。**发出前拒绝**，不入队再退。
      if (!input.canReceive(request.to)) {
        throw createPrologueError(
          "DELIVERY_RECIPIENT_INVALID",
          "That recipient session does not exist, is closed, or is out of reach; nothing was queued.",
        );
      }
      // 二、幂等。同键同内容只一条；内容不同冲突。
      const existing = byKey.get(request.idempotencyKey);
      if (existing !== undefined) {
        const previous = held.get(existing) as Held;
        if (previous.input.body !== request.body || previous.input.to.id !== request.to.id) {
          throw createPrologueError(
            "DELIVERY_CONFLICT",
            "That idempotency key was already used for different content.",
          );
        }
        return view(previous, nowMs);
      }
      // 三、体积与跳数。
      if (request.body.length > limits.maxBodyChars) {
        throw createPrologueError(
          "DELIVERY_LIMIT_EXCEEDED",
          `An envelope body may not exceed ${limits.maxBodyChars} characters; put it in a resource instead.`,
        );
      }
      const hops = request.hops ?? 0;
      if (hops >= limits.maxHops) {
        // 一封信在两个 Session 之间来回弹，是很容易发生的事。
        throw createPrologueError(
          "DELIVERY_LIMIT_EXCEEDED",
          `That envelope already made ${hops} hops, at the limit of ${limits.maxHops}.`,
        );
      }
      // 四、扇出。
      const already = sentBy.get(request.from.id) ?? 0;
      if (already >= limits.maxFanOut) {
        throw createPrologueError(
          "DELIVERY_LIMIT_EXCEEDED",
          `That session already sent ${already} envelopes, at the fan-out limit of ${limits.maxFanOut}.`,
        );
      }
      // 五、不许携带密钥和裸路径。**信是要被别人读的。**
      if (SECRET_SHAPED.test(request.body) || ABSOLUTE_PATH.test(request.body)) {
        SECRET_SHAPED.lastIndex = 0;
        ABSOLUTE_PATH.lastIndex = 0;
        throw createPrologueError(
          "DELIVERY_BODY_UNSAFE",
          "An envelope may not carry secrets or absolute paths; nothing was queued.",
        );
      }
      SECRET_SHAPED.lastIndex = 0;
      ABSOLUTE_PATH.lastIndex = 0;

      const entry: Held = {
        ref: mintRef("envelope", input.newId()),
        input: request,
        body: request.body,
        hops: hops + 1,
        expiresAtMs: nowMs + (request.ttlMs ?? limits.defaultTtlMs),
        state: "queued",
        lateReplies: [],
      };
      held.set(entry.ref.id, entry);
      byKey.set(request.idempotencyKey, entry.ref.id);
      sentBy.set(request.from.id, already + 1);
      return view(entry, nowMs);
    },

    markDelivered(ref, nowMs): Envelope {
      const entry = entryOf(ref);
      const current = view(entry, nowMs);
      if (current.state !== "queued") {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          `That envelope is ${current.state}; it cannot be marked delivered.`,
        );
      }
      entry.state = "delivered";
      return view(entry, nowMs);
    },

    respond(ref, accepted, nowMs): Envelope {
      const entry = entryOf(ref);
      const current = view(entry, nowMs);
      if (current.state !== "delivered") {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          `That envelope is ${current.state}; the recipient cannot answer it now.`,
        );
      }
      // **接受不是完成。** 接受之后事情才开始做。
      entry.state = accepted ? "accepted" : "rejected";
      return view(entry, nowMs);
    },

    complete(ref, nowMs): Envelope {
      const entry = entryOf(ref);
      const current = view(entry, nowMs);
      if (current.state !== "accepted") {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          `That envelope is ${current.state}; only an accepted envelope can complete.`,
        );
      }
      entry.state = "completed";
      return view(entry, nowMs);
    },

    cancel(ref): Envelope {
      const entry = entryOf(ref);
      if (TERMINAL.includes(entry.state)) {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          `That envelope is already ${entry.state}; cancelling would not undo it.`,
        );
      }
      entry.state = "cancelled";
      return view(entry);
    },

    recordLate(ref, note): Envelope {
      const entry = entryOf(ref);
      if (!TERMINAL.includes(entry.state)) {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          "That envelope is still open; answer it instead of recording a late reply.",
        );
      }
      // **只记录。** 状态一个字都不动——取消之后来的答复不能写错原来的任务。
      entry.lateReplies.push(note.slice(0, 500));
      return view(entry);
    },

    inboxOf(session): readonly Envelope[] {
      return [...held.values()]
        .filter((entry) => entry.input.to.id === session.id)
        .map((entry) => view(entry));
    },

    get(ref): Envelope {
      return view(entryOf(ref));
    },
  };
}
