import {
  createPrologueError,
  fingerprintText,
  mintRef,
  redactSecrets,
  stableStringify,
  type ExactRef,
} from "../../kernel/core/index.js";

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

/**
 * 一封 agents 受众的信在任务图上的位置：同一张图里，发送的步骤（`from`）和收件的步骤（`to`）。
 * 由发送一侧从受信的跑上下文派生，不是模型给的；投递前经装配根接的窄口核（`admitScope`）。
 */
export interface EnvelopeScope {
  readonly board: string;
  readonly from: string;
  readonly to: string;
}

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
  /** The envelope this one answers. */
  readonly inReplyTo?: ExactRef<"envelope">;
  /** The sender will wait for an answer before going on with what depends on it. */
  readonly awaitReply?: boolean;
  /** The App's own references it carries (a fixed report, a change set): opaque here, kept and given back as they are. */
  readonly attachments?: readonly EnvelopeAttachment[];
  /**
   * Who it is for. `agents` (the default): the recipient's model hears it. `people`: the App shows it to the people
   * working the sessions and never hands it to a model — an exchange they run themselves, such as a delegation.
   */
  readonly audience?: "agents" | "people";
  /** Who sent it, for its history (a person, when the App sends for one). */
  readonly by?: string;
  /** Where on the task graph it travels between: required for an agents envelope of the kinds the graph rules over. */
  readonly scope?: EnvelopeScope;
}

/** An App's own reference, carried by an envelope as it is. */
export interface EnvelopeAttachment {
  readonly kind: string;
  readonly id: string;
  readonly version?: number;
  readonly title?: string;
  /** Bounded display text for this exact reference, never instructions or authority. */
  readonly summary?: string;
}

/** One entry of an envelope's history: what happened, who did it, and why. */
export interface EnvelopeReceipt {
  readonly event: string;
  /** The envelope's state after it. */
  readonly state: EnvelopeState;
  readonly atMs: number;
  readonly by?: string;
  readonly note?: string;
  readonly attachments?: readonly EnvelopeAttachment[];
  /** Came after the envelope ended: kept as a fact, changing nothing. */
  readonly late?: true;
}

/** Who moved an envelope, and why; `event` names it when the App's word for it is not the state's. */
export interface EnvelopeDetail {
  readonly by?: string;
  readonly note?: string;
  readonly event?: string;
  readonly attachments?: readonly EnvelopeAttachment[];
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
  readonly attachments: readonly EnvelopeAttachment[];
  readonly audience: "agents" | "people";
  /** Every step it went through, oldest first (bounded). */
  readonly history: readonly EnvelopeReceipt[];
  readonly inReplyTo?: ExactRef<"envelope">;
  readonly awaitReply?: boolean;
  readonly sentAtMs: number;
  readonly scope?: EnvelopeScope;
}

/** What happened to an envelope, for whoever delivers it. */
export type EnvelopeEvent =
  | { readonly type: "sent"; readonly envelope: Envelope }
  | { readonly type: "state"; readonly envelope: Envelope };

/** Where envelopes are kept so they outlive the process: the same row shape the task boards use. */
export interface EnvelopeRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredEnvelope;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly value: StoredEnvelope }[]>;
}

export interface StoredEnvelope {
  readonly id: string;
  readonly input: EnvelopeInput;
  readonly body: string;
  readonly hops: number;
  readonly expiresAtMs: number;
  readonly sentAtMs: number;
  readonly state: EnvelopeState;
  readonly lateReplies: readonly string[];
  readonly history?: readonly EnvelopeReceipt[];
  /**
   * Change-detection fingerprint of the content as it was sent, before secrets were redacted: the idempotency check
   * compares this, so a retry carrying a different secret still conflicts. Only the fingerprint is kept, never the raw
   * text. Rows written before it existed are compared by their stored content.
   */
  readonly contentDigest?: string;
}

export interface DeliveryLimits {
  readonly maxBodyChars: number;
  /** 防循环：一封信最多转几手。**放宽可以，但别关掉**——两个 Session 来回弹就靠它停。 */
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
  /** A body for people (a delegated task) may be longer than one between agents. */
  readonly maxPeopleBodyChars?: number;
}

const DEFAULT_PEOPLE_BODY_CHARS = 64_000;

export const DEFAULT_DELIVERY_LIMITS: DeliveryLimits = {
  maxBodyChars: 16_000,
  maxHops: 8,
  maxFanOut: 32,
  defaultTtlMs: 24 * 60 * 60 * 1000,
  // **默认关**：不问就不发，这一册最要紧的一条。
  notify: "off",
  maxPeopleBodyChars: DEFAULT_PEOPLE_BODY_CHARS,
};

/**
 * A real credential never travels in an envelope, whoever reads it: high-confidence secret formats are redacted on the
 * way in. Paths and ordinary words (`src/foo.ts`, `api_endpoint`, `token_budget`) are the message and go as written.
 */
function scrub(text: string): string {
  return redactSecrets(text).text;
}

export interface DeliveryBox {
  send(input: EnvelopeInput, nowMs: number): Envelope;
  /** Trusted recipient accepts this injection at creation; durable handoff to Session must follow. */
  receiveInjection(input: Omit<EnvelopeInput, "kind">, nowMs: number): Envelope;
  /** 标记送到。**送达不是接受。** */
  markDelivered(ref: ExactRef<"envelope">, nowMs: number, detail?: EnvelopeDetail): Envelope;
  /** 对方接受或拒绝（排队中或已送达都可以直接答）。**接受不是完成。** */
  respond(ref: ExactRef<"envelope">, accepted: boolean, nowMs: number, detail?: EnvelopeDetail): Envelope;
  /** 事情真的做完了。排队中、已送达、已接受都可以直接完成；已终态的不行。 */
  complete(ref: ExactRef<"envelope">, nowMs: number, detail?: EnvelopeDetail): Envelope;
  /** 取消。**幂等**：已终态的原样返回，不记、不改。 */
  cancel(ref: ExactRef<"envelope">, detail?: EnvelopeDetail, nowMs?: number): Envelope;
  /**
   * Note something on an envelope's history without moving it (work started on it, say). After it ended, the entry is
   * kept as late and changes nothing.
   */
  record(ref: ExactRef<"envelope">, detail: EnvelopeDetail & { readonly event: string }, nowMs: number): Envelope;
  /**
   * 终态之后来的答复。
   *
   * **只记录，不再改业务对象。** 取消之后再来的迟到答复不能写错原来的任务。
   */
  recordLate(ref: ExactRef<"envelope">, note: string): Envelope;
  inboxOf(session: ExactRef<"session">): readonly Envelope[];
  get(ref: ExactRef<"envelope">): Envelope;
  /** Envelopes sent by or to a session, oldest first. */
  list(filter?: { readonly from?: ExactRef<"session">; readonly to?: ExactRef<"session"> }): readonly Envelope[];
  /** Hear of every send and state change. Returns a way to stop. */
  subscribe(listener: (event: EnvelopeEvent) => void): () => void;
  /** Read back what was kept. Before any send. */
  hydrate(): Promise<void>;
  /** Wait until every change so far is kept; a write that failed is thrown here. */
  flush(): Promise<void>;
}

interface Held {
  readonly ref: ExactRef<"envelope">;
  readonly input: EnvelopeInput;
  readonly body: string;
  readonly hops: number;
  readonly expiresAtMs: number;
  readonly sentAtMs: number;
  state: EnvelopeState;
  lateReplies: string[];
  history: EnvelopeReceipt[];
  /** See `StoredEnvelope.contentDigest`. */
  readonly contentDigest: string;
}

/** What the idempotency check compares, fingerprinted from the content as sent (before redaction). */
function contentDigestOf(request: EnvelopeInput): string {
  return fingerprintText(stableStringify({
    body: request.body, to: request.to.id, from: request.from.id, kind: request.kind,
    scope: request.scope ?? null, attachments: request.attachments ?? [],
  }));
}

const MAX_ATTACHMENTS = 30;
const MAX_HISTORY = 100;
const MAX_NOTE_CHARS = 2000;

const TERMINAL: readonly EnvelopeState[] = ["rejected", "completed", "expired", "cancelled"];

/** Attachments are the App's own references: bounded in number and size, and nothing more is read into them. */
function checkAttachments(attachments: readonly EnvelopeAttachment[]): readonly EnvelopeAttachment[] {
  if (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENTS) {
    throw createPrologueError("DELIVERY_LIMIT_EXCEEDED", `An envelope carries at most ${String(MAX_ATTACHMENTS)} attachments.`);
  }
  return Object.freeze(attachments.map((one) => {
    if (typeof one?.kind !== "string" || typeof one.id !== "string" || one.kind.length < 1 || one.kind.length > 64 || one.id.length < 1 || one.id.length > 512
      || (one.version !== undefined && !Number.isSafeInteger(one.version)) || (one.title !== undefined && (typeof one.title !== "string" || one.title.length > 200))
      || (one.summary !== undefined && typeof one.summary !== "string")) {
      throw createPrologueError("DELIVERY_LIMIT_EXCEEDED", "An attachment is a kind, an id, and optionally a version and a short title.");
    }
    return Object.freeze({ kind: one.kind, id: one.id, ...(one.version === undefined ? {} : { version: one.version }), ...(one.title === undefined ? {} : { title: scrub(one.title) }), ...(one.summary === undefined ? {} : { summary: scrub(one.summary) }) });
  }));
}

function peopleBodyLimit(limits: DeliveryLimits): number {
  return Math.max(limits.maxBodyChars, limits.maxPeopleBodyChars ?? DEFAULT_PEOPLE_BODY_CHARS);
}

function admitSummaries(attachments: readonly EnvelopeAttachment[], limits: DeliveryLimits, audience?: "people" | "agents"): void {
  const max = audience === "people" ? peopleBodyLimit(limits) : limits.maxBodyChars;
  let chars = 0;
  for (const one of attachments) {
    chars += one.summary?.length ?? 0;
    if (chars > max) throw createPrologueError("DELIVERY_LIMIT_EXCEEDED", "Envelope attachment summaries exceed the body limit.");
  }
}

interface DeliveryBoxDeps {
  readonly newId: () => string;
  /** 收件人存在且有权。**不存在、已关、越权，发出前拒绝。** */
  readonly canReceive: (session: ExactRef<"session">) => boolean;
  /**
   * 投递前问一句这封信的位置合不合规矩（任务图那一侧的窄口，装配根接线）。不合就抛，信不入队、零投递。
   * `original` 按引用读一封已有的信，核回信用。不给就不核位置（单独用投递箱的场合）。
   */
  readonly admitScope?: (request: EnvelopeInput, original: (ref: ExactRef<"envelope">) => Envelope | undefined) => void;
  readonly limits?: DeliveryLimits;
  /** Where envelopes are kept. Not given: they live only as long as the process, as before. */
  readonly store?: EnvelopeRowStore;
}

/** Hydration retains accepted facts; a new sending limit cannot invalidate an old receipt. */
function restoredEnvelope(value: StoredEnvelope): Held {
  return { ref: mintRef("envelope", value.id), input: { ...value.input,
    ...(value.input.attachments ? { attachments: checkAttachments(value.input.attachments) } : {}) }, body: value.body, hops: value.hops,
    expiresAtMs: value.expiresAtMs, sentAtMs: value.sentAtMs ?? 0, state: value.state, lateReplies: [...value.lateReplies],
    history: (value.history ?? []).map(one => ({ ...one, ...(one.attachments ? { attachments: checkAttachments(one.attachments) } : {}) })),
    contentDigest: value.contentDigest ?? contentDigestOf(value.input) };
}

export function createDeliveryBox(input: DeliveryBoxDeps): DeliveryBox {
  const limits = input.limits ?? DEFAULT_DELIVERY_LIMITS;
  const held = new Map<string, Held>();
  const byKey = new Map<string, string>();
  const listeners = new Set<(event: EnvelopeEvent) => void>();
  const scope = { kind: "global" } as const;
  interface WriteBatch {
    tail: Promise<void>;
    count: number;
    failed: boolean;
    firstError: unknown;
  }
  let writeTail: Promise<void> = Promise.resolve();
  const newBatch = (): WriteBatch => ({ tail: writeTail, count: 0, failed: false, firstError: undefined });
  let currentBatch: WriteBatch = newBatch();
  let inflightFlush: WriteBatch | undefined;
  const writeSeq = new Map<string, number>();
  /** 每个信封最近一次已确认落盘的基线快照：写盘失败回滚时始终回到已落盘基线，避免交错双败回退到未落盘内存态。 */
  const persisted = new Map<string, Held>();
  const cloneHeld = (entry: Held): Held => ({
    ...entry,
    lateReplies: [...entry.lateReplies],
    history: [...entry.history],
  });
  const effectiveState = (entry: Held, nowMs?: number): EnvelopeState =>
    nowMs !== undefined && !TERMINAL.includes(entry.state) && !(entry.state === "accepted" && entry.input.kind === "inject") && nowMs >= entry.expiresAtMs
      ? "expired"
      : entry.state;
  const snapshotOf = (entry: Held, state: EnvelopeState = entry.state): Envelope => ({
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
    attachments: [...(entry.input.attachments ?? [])],
    audience: entry.input.audience ?? "agents",
    history: entry.history.map(one => ({ ...one, ...(one.attachments ? { attachments: [...one.attachments] } : {}) })),
    ...(entry.input.inReplyTo === undefined ? {} : { inReplyTo: entry.input.inReplyTo }),
    ...(entry.input.awaitReply === true ? { awaitReply: true } : {}),
    sentAtMs: entry.sentAtMs,
    ...(entry.input.scope === undefined ? {} : { scope: { ...entry.input.scope } }),
  });
  const announce = (event: EnvelopeEvent): void => {
    for (const listener of listeners) {
      try { listener(event); } catch { /* a listener's failure is its own */ }
    }
  };
  /** Changes are kept in the order they happen; `flush` says when, and surfaces a write that failed. */
  const keep = (entry: Held): void => {
    const store = input.store;
    if (store === undefined) return;
    const id = entry.ref.id;
    const seq = (writeSeq.get(id) ?? 0) + 1;
    writeSeq.set(id, seq);
    const batch = currentBatch;
    const intended = cloneHeld(entry);
    const value: StoredEnvelope = { id, input: intended.input, body: intended.body, hops: intended.hops,
      expiresAtMs: intended.expiresAtMs, sentAtMs: intended.sentAtMs, state: intended.state,
      lateReplies: [...intended.lateReplies], history: [...intended.history],
      contentDigest: intended.contentDigest };
    const op = writeTail.then(() => store.put({ scope, id, version: 1, shape: 1, value })).then(
      () => {
        persisted.set(id, intended);
        if (writeSeq.get(id) === seq) writeSeq.delete(id);
      },
      (error: unknown) => {
        if (!batch.failed) {
          batch.failed = true;
          batch.firstError = error;
        }
        // 写盘失败且尚未被更新的写入覆盖时，回滚至最近已落盘基线（首次落盘失败则删除内存记录并清理 writeSeq）。
        if (writeSeq.get(id) === seq) {
          writeSeq.delete(id);
          const baseline = persisted.get(id);
          if (baseline === undefined) {
            held.delete(id);
            if (byKey.get(intended.input.idempotencyKey) === id) {
              byKey.delete(intended.input.idempotencyKey);
            }
          } else {
            const restored = cloneHeld(baseline);
            held.set(id, restored);
            announce({ type: "state", envelope: snapshotOf(restored) });
          }
        }
      },
    );
    writeTail = op;
    batch.tail = op;
    batch.count += 1;
  };
  /** Keep and tell of a state change. */
  const moved = (entry: Held, envelope: Envelope): Envelope => {
    keep(entry);
    announce({ type: "state", envelope });
    return envelope;
  };

  const note = (entry: Held, event: string, atMs: number, detail?: EnvelopeDetail, late?: true, next?: EnvelopeState): void => {
    const attachments = detail?.attachments === undefined ? undefined : checkAttachments(detail.attachments);
    if (attachments) admitSummaries(attachments, limits, entry.input.audience);
    if (next !== undefined) entry.state = next;
    entry.history.push({ event, state: entry.state, atMs, ...(detail?.by === undefined ? {} : { by: scrub(detail.by).slice(0, 200) }),
      ...(detail?.note === undefined || detail.note === "" ? {} : { note: scrub(detail.note).slice(0, MAX_NOTE_CHARS) }),
      ...(attachments === undefined ? {} : { attachments }), ...(late ? { late } : {}) });
    if (entry.history.length > MAX_HISTORY) entry.history.splice(0, entry.history.length - MAX_HISTORY);
  };
  const view = (entry: Held, nowMs?: number): Envelope => {
    // 到点就是过期。**用传进来的时刻判**——领域不直取系统钟。
    const state = effectiveState(entry, nowMs);
    const justExpired = state === "expired" && entry.state !== "expired";
    if (justExpired) {
      entry.state = "expired";
      note(entry, "expired", nowMs ?? entry.expiresAtMs);
    }
    const snapshot = snapshotOf(entry, state);
    if (justExpired) {
      // 延迟过期同样落盘并广播，防止重启复活及让 WaitRegistry 收到过期事件。
      keep(entry);
      announce({ type: "state", envelope: snapshot });
    }
    return snapshot;
  };

  const entryOf = (ref: ExactRef<"envelope">): Held => {
    const found = held.get(ref.id);
    if (found === undefined) {
      throw createPrologueError("DELIVERY_NOT_FOUND", "That envelope does not exist.");
    }
    return found;
  };

  const send = (request: EnvelopeInput, nowMs: number, receive = false): Envelope => {
      // Fingerprint what was asked for before anything is redacted: same key + a different secret is a different envelope.
      const contentDigest = contentDigestOf(request);
      request = { ...request, body: scrub(request.body),
        ...(request.by === undefined ? {} : { by: scrub(request.by) }),
        ...(request.attachments === undefined ? {} : { attachments: checkAttachments(request.attachments) }) };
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
        if (previous.contentDigest !== contentDigest) {
          throw createPrologueError(
            "DELIVERY_CONFLICT",
            "That idempotency key was already used for different content.",
          );
        }
        return view(previous, nowMs);
      }
      // 位置。**不合规矩的信不入队**：跨图、越级、伪造身份、伪回信都在这里停，零投递。
      // 只读视图校验：send() 校验未通过前不对无关信封触发惰性过期写盘或广播副作用。
      input.admitScope?.(request, (ref) => {
        const found = held.get(ref.id);
        return found === undefined ? undefined : snapshotOf(found, effectiveState(found, nowMs));
      });
      // 三、体积与跳数。
      const forPeople = request.audience === "people";
      const maxBody = forPeople ? peopleBodyLimit(limits) : limits.maxBodyChars;
      if (request.body.length > maxBody) {
        throw createPrologueError(
          "DELIVERY_LIMIT_EXCEEDED",
          `An envelope body may not exceed ${maxBody} characters; put it in a resource instead.`,
        );
      }
      if (request.attachments) admitSummaries(request.attachments, limits, request.audience);
      const hops = request.hops ?? 0;
      if (hops >= limits.maxHops) {
        // 一封信在两个 Session 之间来回弹，是很容易发生的事。
        throw createPrologueError(
          "DELIVERY_LIMIT_EXCEEDED",
          `That envelope already made ${hops} hops, at the limit of ${limits.maxHops}.`,
        );
      }
      // 四、扇出：一个 Session 同时还开着的信（纯只读判定，不提前触发无关信封惰性过期落盘/广播）。
      // An exchange between people (a delegation) is theirs to pace: it does not use up a session's agent fan-out.
      const already = forPeople || receive ? 0 : [...held.values()].filter((entry) => entry.input.from.id === request.from.id && entry.input.audience !== "people" &&
        !TERMINAL.includes(effectiveState(entry, nowMs)) && !(entry.state === "accepted" && entry.input.kind === "inject")).length;
      if (already >= limits.maxFanOut) {
        throw createPrologueError(
          "DELIVERY_LIMIT_EXCEEDED",
          `That session already has ${already} envelopes open, at the fan-out limit of ${limits.maxFanOut}.`,
        );
      }
      if (request.inReplyTo !== undefined && !held.has(request.inReplyTo.id)) {
        throw createPrologueError("DELIVERY_NOT_FOUND", "The envelope this answers does not exist.");
      }
      const entry: Held = {
        ref: mintRef("envelope", input.newId()),
        input: request,
        body: request.body,
        hops: hops + 1,
        expiresAtMs: nowMs + (request.ttlMs ?? limits.defaultTtlMs),
        sentAtMs: nowMs,
        state: "queued",
        lateReplies: [],
        history: [],
        contentDigest,
      };
      note(entry, "sent", nowMs, { ...(request.by === undefined ? {} : { by: request.by }) });
      if (receive) {
        entry.state = "delivered"; note(entry, "delivered", nowMs);
        entry.state = "accepted"; note(entry, "accepted", nowMs);
      }
      const expiredNow = effectiveState(entry, nowMs) === "expired";
      if (expiredNow) {
        entry.state = "expired";
        note(entry, "expired", nowMs);
      }
      held.set(entry.ref.id, entry);
      byKey.set(request.idempotencyKey, entry.ref.id);
      const sent = snapshotOf(entry);
      keep(entry);
      // 始终先发 sent 再发 state:expired（ttlMs <= 0 时不颠倒顺序且仅一次落盘）。
      announce({ type: "sent", envelope: sent });
      if (expiredNow) {
        announce({ type: "state", envelope: sent });
      }
      return sent;
    };

  return {
    send: (request, now) => send(request, now),
    receiveInjection: (request, now) => send({ ...request, kind: "inject" }, now, true),

    markDelivered(ref, nowMs, detail): Envelope {
      const entry = entryOf(ref);
      const current = view(entry, nowMs);
      if (current.state !== "queued") {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          `That envelope is ${current.state}; it cannot be marked delivered.`,
        );
      }
      note(entry, detail?.event ?? "delivered", nowMs, detail, undefined, "delivered");
      return moved(entry, view(entry, nowMs));
    },

    respond(ref, accepted, nowMs, detail): Envelope {
      const entry = entryOf(ref);
      const current = view(entry, nowMs);
      // A recipient may answer straight from the queue: being told it arrived is not a step it has to wait for.
      if (current.state !== "queued" && current.state !== "delivered") {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          `That envelope is ${current.state}; the recipient cannot answer it now.`,
        );
      }
      // **接受不是完成。** 接受之后事情才开始做。
      note(entry, detail?.event ?? (accepted ? "accepted" : "rejected"), nowMs, detail, undefined, accepted ? "accepted" : "rejected");
      return moved(entry, view(entry, nowMs));
    },

    complete(ref, nowMs, detail): Envelope {
      const entry = entryOf(ref);
      const current = view(entry, nowMs);
      // Work can be done before anyone marked it delivered or accepted; only an ended envelope cannot complete.
      if (TERMINAL.includes(current.state)) {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          `That envelope is already ${current.state}; it cannot complete.`,
        );
      }
      note(entry, detail?.event ?? "completed", nowMs, detail, undefined, "completed");
      return moved(entry, view(entry, nowMs));
    },

    cancel(ref, detail, nowMs): Envelope {
      const entry = entryOf(ref);
      // Idempotent: an envelope that already ended (including past its TTL) is given back as it is.
      const current = view(entry, nowMs);
      if (TERMINAL.includes(current.state)) return current;
      note(entry, detail?.event ?? "cancelled", nowMs ?? entry.history.at(-1)?.atMs ?? entry.sentAtMs, detail, undefined, "cancelled");
      return moved(entry, view(entry));
    },

    record(ref, detail, nowMs): Envelope {
      const entry = entryOf(ref);
      const late = TERMINAL.includes(view(entry, nowMs).state) ? true : undefined;
      note(entry, detail.event, nowMs, detail, late);
      return moved(entry, view(entry, nowMs));
    },

    recordLate(ref, note): Envelope {
      const entry = entryOf(ref);
      if (!TERMINAL.includes(entry.state)) {
        throw createPrologueError(
          "DELIVERY_CONFLICT",
          "That envelope is still open; answer it instead of recording a late reply.",
        );
      }
      entry.lateReplies.push(scrub(note).slice(0, 500));
      return moved(entry, view(entry));
    },

    inboxOf(session): readonly Envelope[] {
      return [...held.values()]
        .filter((entry) => entry.input.to.id === session.id)
        .map((entry) => view(entry));
    },

    get(ref): Envelope {
      return view(entryOf(ref));
    },

    list(filter): readonly Envelope[] {
      return [...held.values()]
        .filter((entry) => (filter?.from === undefined || entry.input.from.id === filter.from.id) &&
          (filter?.to === undefined || entry.input.to.id === filter.to.id))
        .sort((a, b) => a.sentAtMs - b.sentAtMs)
        .map((entry) => view(entry));
    },

    subscribe(listener): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async hydrate(): Promise<void> {
      if (input.store === undefined) return;
      for (const row of await input.store.list(scope)) {
        try {
          const value = row.value;
          if (
            value === null ||
            typeof value !== "object" ||
            typeof value.id !== "string" ||
            value.input === null ||
            typeof value.input !== "object" ||
            typeof value.input.idempotencyKey !== "string"
          ) {
            continue;
          }
          const restored = restoredEnvelope(value);
          held.set(value.id, restored);
          persisted.set(value.id, cloneHeld(restored));
          byKey.set(value.input.idempotencyKey, value.id);
        } catch {
          // 单条损坏信封行隔离跳过，不炸毁其余信封恢复。
        }
      }
    },

    async flush(): Promise<void> {
      let target: WriteBatch | undefined;
      if (currentBatch.count > 0) {
        target = currentBatch;
        currentBatch = newBatch();
        inflightFlush = target;
      } else if (inflightFlush !== undefined) {
        target = inflightFlush;
      } else {
        return;
      }
      const cutoff = target.tail;
      try {
        await cutoff;
      } finally {
        if (inflightFlush === target) inflightFlush = undefined;
      }
      if (target.failed) {
        throw target.firstError;
      }
    },
  };
}
