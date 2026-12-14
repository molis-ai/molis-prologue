import { createPrologueError, validateExactRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import {
  answerHeldPending,
  cancelHeldPending,
  createHeldPending,
  expireHeldIfDue,
  reviveHeldPending,
  viewPending,
  type ApprovalAnswer,
  type ApprovalReply,
  type ChoiceAnswer,
  type ConfirmationAnswer,
  type HeldPending,
  type Pending,
  type PendingAnswer,
  type PendingAbout,
  type PendingKind,
  type PendingOption,
  type PendingOutcome,
  type PendingQuestion,
  type PendingRequest,
  type PendingState,
  type QuestionnaireAnswer,
  type QuestionnairePick,
  type TextAnswer,
  QUESTIONNAIRE_LIMITS,
} from "./pending-state.js";
import { pendingReadDamaged } from "./stored-policy.js";
import { PolicyOrigins } from "./stored-policy-metadata.js";
import type { StoredPolicy } from "./stored-policy.js";
import type { QuestionnaireLimits } from "./questionnaire.js";
import {
  bindWhenSettled,
  createPendingWaiters,
  settlementFromHeld,
  type PendingSettlement,
} from "./pending-wait.js";

export type { PendingSettlement } from "./pending-wait.js";

export type {
  ApprovalAnswer,
  ApprovalReply,
  ChoiceAnswer,
  ConfirmationAnswer,
  HeldPending,
  Pending,
  PendingAbout,
  PendingAnswer,
  PendingKind,
  PendingOption,
  PendingOutcome,
  PendingQuestion,
  PendingRequest,
  PendingState,
  QuestionnaireAnswer,
  QuestionnairePick,
  TextAnswer,
};
export { QUESTIONNAIRE_LIMITS };
export {
  isPendingQuestionType,
  PENDING_QUESTION_TYPES,
  validateQuestionnaireAnswer,
  type PendingQuestionType,
  type PendingReference,
  type QuestionnaireProblem,
  type QuestionnaireProblemReason,
  type QuestionnaireValue,
} from "./pending-state.js";

/** `answer` 的选项。 */
export interface PendingAnswerOptions {
  /**
   * 写入前的最后一道核对，同步：在等待账的临界区里、这一笔落盘的正前方调用，和写入之间不让出事件循环。抛错就什么都不写；
   * 返回 Promise 算违约，同样什么都不写。要等的检查（读库、问网关）在调 `answer` 之前做完，这里只按版本或令牌再核一次。
   */
  readonly assertBeforeAnswer?: () => void;
}

/** 调 `assertBeforeAnswer`：抛错原样抛出；返回 Promise 的拒绝（它的结果不等）。 */
export function assertBeforeAnswer(options: PendingAnswerOptions | undefined): void {
  const checked: unknown = options?.assertBeforeAnswer?.();
  if (checked !== null && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
    void Promise.resolve(checked).catch(() => undefined);
    throw createPrologueError("RUN_NOT_REPLAYABLE", "assertBeforeAnswer must be synchronous; nothing was answered.");
  }
}

export interface PendingLedger {
  open(request: PendingRequest, now: ClockReading): Promise<Pending>;
  get(ref: ExactRef<"pending">): Pending | undefined;
  /**
   * 精确读取原问题，含已结束记录。优先当前已提交视图，否则按 id 读盘。
   * 不装回现役集合，不授予回答资格，不写盘，不按当前时钟重判期限。
   */
  read(ref: ExactRef<"pending">): Promise<Pending | undefined>;
  /**
   * 精确读取一笔等待和它落定时交给执行者的那份结果（答案在这里），含已结束记录、含重启前的。和 `read` 一样不装回、不写盘、
   * 不授予回答资格。等待那一跑没了以后（重启、停放），把已回答的答案交给下一跑靠它。
   */
  readSettlement(ref: ExactRef<"pending">): Promise<PendingSettlement | undefined>;
  /** Read original questions for one exact origin, including ended waits, without reopening them. */
  readByOrigin(origin: { readonly session: string; readonly run: string }): Promise<readonly Pending[]>;
  /** 回答。种类对不上、编号越界、已结束再答——**等待和动作零变化**。 */
  answer(ref: ExactRef<"pending">, answer: PendingAnswer, now: ClockReading, options?: PendingAnswerOptions): Promise<PendingOutcome>;
  cancel(ref: ExactRef<"pending">): Promise<Pending>;
  /**
   * 等到原问题落定，返回持久答案。已提交的立刻返回；仍开放的注册等待。
   * 执行者取消经 `signal`；提交成功后清监听。
   */
  whenSettled(
    ref: ExactRef<"pending">,
    now: ClockReading,
    signal?: AbortSignal,
  ): Promise<PendingSettlement>;
  /** 当前进程是否有执行者在等这一笔。重启后即使仍 open 也是 false。 */
  hasLiveWaiter(ref: ExactRef<"pending">): boolean;
  /** 一个会话此刻开着的那几笔（问题与待批都在内），按准备先后。只读现役集合，不读盘、不按时钟重判。 */
  openOf(session: string): readonly Pending[];
  /** 开着的那几笔变了（开了一笔、一笔落定或过期）。只是一声，不带内容；回的是退订。 */
  subscribe(listener: () => void): () => void;
  /**
   * 结束当前进程里还在等的那些。Runtime 关闭走这里。
   * 没有活等待者的 open 问题不动——那是要显式恢复/结束的孤儿题。
   *
   * `park` 里的不结束：只撤掉本进程的等待者，题在盘上仍开着，期限照旧。关机停放一跑时由装配根给。
   */
  endLiveWaits(options?: { readonly park?: readonly ExactRef<"pending">[] }): Promise<void>;
  /** 按当前时钟把过期的定死。过期就是过期，不能往后推。 */
  sweep(now: ClockReading): Promise<readonly Pending[]>;
  /**
   * 从落盘里把打开中的等待读回来。**重启后它们还在。**
   *
   * 只读**打开中**的：已经结束的读回来就等于让人能再答一次一笔结掉
   * 的等待，那是这一册明确禁的。过期判定仍走 Host 时钟——读回来的
   * 那一刻就按当前读数扫一遍。
   */
  restore(now: ClockReading, session?: string): Promise<readonly Pending[]>;
  /** 落盘失败往哪报。**不吞**——吞了重启后等待悄悄不见而没人知道。 */
  onStoreFailure(sink: (id: string, error: unknown) => void): void;
}

interface PendingLedgerInternals {
  readonly public: PendingLedger;
  peek(id: string): HeldPending | undefined;
  install(id: string, held: HeldPending): void;
  ids(session?: string): readonly string[];
  readonly history: Pick<PolicyOrigins, "origin" | "forget">;
  remember(id: string, entry: HeldPending): void;
  persist(input: { readonly upsert: readonly { readonly id: string; readonly held: HeldPending }[] }): Promise<void>;
  notifyFailure(id: string, error: unknown): void;
  notifyCommitted(id: string): void;
  hasLiveWaiter(id: string): boolean;
  liveWaitIds(): readonly string[];
  readonly waits: ReturnType<typeof createPendingWaiters>;
}

/**
 * 等待账。纯转换在 `pending-state`；这里只保存现役视图并在有存储时
 * 等提交完成后再暴露。
 */
export function createPendingBook(
  newId: () => string,
  store?: StoredPolicy,
  /** 问卷的上界（`config.tool.questionnaire`）：开题和答题用同一份。 */
  questionnaireLimits?: QuestionnaireLimits,
): PendingLedgerInternals {
  const held = new Map<string, HeldPending>();
  const origins = new PolicyOrigins();
  const remember = (id: string, entry: HeldPending): void => origins.add(id, entry.origin);
  const install = (id: string, entry: HeldPending): void => {
    if (!held.has(id)) remember(id, entry);
    held.set(id, entry);
  };
  const ids = (session?: string): readonly string[] => session === undefined ? [...held.keys()] : origins.ids(session);
  const waits = createPendingWaiters();
  let onStoreFailure: ((id: string, error: unknown) => void) | undefined;
  let writes = Promise.resolve();
  const { changed, subscribe } = changeSignal();

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = writes.then(work, work);
    writes = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const persist = async (upsert: readonly { readonly id: string; readonly held: HeldPending }[], check?: () => void): Promise<void> => {
    check?.();
    if (store === undefined || upsert.length === 0) return;
    let refused = false;
    try {
      await store.commit({ pendings: upsert.map((one) => ({ id: one.id, held: one.held })),
        ...(check && { beforeCommit: () => { try { check(); } catch (error) { refused = true; throw error; } } }),
      });
    } catch (error) {
      if (refused) throw error;
      for (const one of upsert) {
        onStoreFailure?.(one.id, error);
      }
      throw error;
    }
  };

  const view = (id: string, entry: HeldPending): Pending => viewPending(id, entry);

  const openOnes = (): Pending[] => {
    const back: Pending[] = [];
    for (const [id, entry] of held) {
      if (entry.state === "open") {
        back.push(view(id, entry));
      }
    }
    return back;
  };

  const sweepNow = async (now: ClockReading, session?: string): Promise<readonly Pending[]> => {
    const expired: Pending[] = [];
    const upsert: { id: string; held: HeldPending }[] = [];
    for (const id of ids(session)) {
      const entry = held.get(id);
      if (!entry) continue;
      const next = expireHeldIfDue(entry, now);
      if (entry.state === "open" && next.state === "expired") {
        upsert.push({ id, held: next });
        expired.push(view(id, next));
      }
    }
    if (upsert.length > 0) {
      await persist(upsert);
      for (const one of upsert) {
        install(one.id, one.held);
        waits.notify(one.id, one.held);
      }
      changed();
    }
    return expired;
  };

  const persistTerminal = async (id: string, next: HeldPending): Promise<void> => {
    await persist([{ id, held: next }]);
    install(id, next);
    waits.notify(id, next);
    changed();
  };

  const notifyCommitted = (id: string): void => {
    const entry = held.get(id);
    if (entry !== undefined) {
      waits.notify(id, entry);
    }
  };

  const publicLedger: PendingLedger = {
    open(request: PendingRequest, now: ClockReading): Promise<Pending> {
      const id = newId();
      const entry = createHeldPending(request, now, questionnaireLimits);
      return enqueue(async () => {
        await persist([{ id, held: entry }]);
        install(id, entry);
        changed();
        return view(id, entry);
      });
    },

    get(ref: ExactRef<"pending">): Pending | undefined {
      const entry = held.get(ref.id);
      return entry === undefined ? undefined : view(ref.id, entry);
    },

    async readByOrigin({ session, run }) {
      if (typeof session !== "string" || !session || typeof run !== "string" || !run) {
        throw createPrologueError("EFFECT_ORIGIN_INVALID", "A Session and Run are required for this lookup.");
      }
      return enqueue(async () => {
        const selected = origins.ids(session, run);
        const candidates = new Map<string, HeldPending>();
        if (store) {
          const loaded = await store.loadAll({ observeOnly: true, select: { effects: [], pendings: selected } });
          if (loaded.pendingIssue) throw loaded.pendingIssue;
          if (loaded.unreadable?.some(one => one.kind === "pending")) {
            throw pendingReadDamaged();
          }
          for (const item of loaded.pendings) candidates.set(item.id, item.held);
        }
        for (const id of selected) {
          const item = held.get(id);
          // Current process deadlines and expiry come from revival, not the previous clock.
          if (item) candidates.set(id, item);
        }
        return Object.freeze([...candidates].filter(([, item]) => item.origin?.session === session && item.origin.run === run)
          .map(([id, item]) => view(id, item)));
      });
    },

    async read(ref: ExactRef<"pending">): Promise<Pending | undefined> {
      const exact = validateExactRef(ref, "pending");
      return enqueue(async () => {
        if (exact.revision !== 1) {
          return undefined;
        }
        const live = held.get(exact.id);
        if (live !== undefined) {
          return view(exact.id, live);
        }
        if (store === undefined) {
          return undefined;
        }
        const stored = await store.readPending(exact.id);
        // EffectChain may have committed/restored this record while storage was read.
        const committed = held.get(exact.id) ?? stored;
        return committed === undefined ? undefined : view(exact.id, committed);
      });
    },

    async readSettlement(ref: ExactRef<"pending">): Promise<PendingSettlement | undefined> {
      const exact = validateExactRef(ref, "pending");
      return enqueue(async () => {
        if (exact.revision !== 1) {
          return undefined;
        }
        const live = held.get(exact.id);
        if (live !== undefined || store === undefined) {
          return live === undefined ? undefined : settlementFromHeld(exact.id, live);
        }
        const stored = await store.readPending(exact.id);
        // As in `read`: the chain may have committed this record while storage was read.
        const committed = held.get(exact.id) ?? stored;
        return committed === undefined ? undefined : settlementFromHeld(exact.id, committed);
      });
    },

    answer(ref: ExactRef<"pending">, answer: PendingAnswer, now: ClockReading, options?: PendingAnswerOptions): Promise<PendingOutcome> {
      return enqueue(async () => {
        const entry = held.get(ref.id);
        if (entry === undefined) {
          throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
        }
        const due = expireHeldIfDue(entry, now);
        if (due.state === "expired" && entry.state === "open") {
          await persistTerminal(ref.id, due);
          throw createPrologueError("PENDING_EXPIRED", "This pending is expired; answering it changes nothing.");
        }
        const answered = answerHeldPending(entry, answer, now, newId);
        const upsert = [{ id: ref.id, held: answered.held }];
        if (answered.reopened !== undefined) {
          upsert.push({ id: answered.reopened.id, held: answered.reopened.held });
        }
        await persist(upsert, options?.assertBeforeAnswer && (() => assertBeforeAnswer(options)));
        install(ref.id, answered.held);
        waits.notify(ref.id, answered.held);
        if (answered.reopened !== undefined) {
          install(answered.reopened.id, answered.reopened.held);
        }
        changed();
        return {
          pending: view(ref.id, answered.held),
          ...answered.outcome,
          ...(answered.reopened === undefined
            ? {}
            : { reopened: view(answered.reopened.id, answered.reopened.held) }),
        };
      });
    },

    cancel(ref: ExactRef<"pending">): Promise<Pending> {
      return enqueue(async () => {
        const entry = held.get(ref.id);
        if (entry === undefined) {
          throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
        }
        const next = cancelHeldPending(entry);
        await persistTerminal(ref.id, next);
        return view(ref.id, next);
      });
    },

    whenSettled: bindWhenSettled({
      enqueue,
      peek: (id) => held.get(id),
      persistTerminal,
      expireDue: (at) => sweepNow(at).then(() => undefined),
      waits,
    }),

    hasLiveWaiter(ref: ExactRef<"pending">): boolean {
      return waits.hasLiveWaiter(ref.id);
    },

    subscribe,
    openOf(session) {
      const items: Pending[] = [];
      for (const id of origins.ids(session)) {
        const entry = held.get(id);
        if (entry?.state === "open") items.push(viewPending(id, entry));
      }
      return Object.freeze(items.sort((a, b) => a.preparedAtMs - b.preparedAtMs));
    },

    endLiveWaits(options): Promise<void> {
      return enqueue(async () => {
        const parked = new Set(options?.park?.map((ref) => ref.id));
        for (const id of parked) waits.detach(id);
        for (const id of waits.liveIds()) {
          const entry = held.get(id);
          if (entry === undefined) {
            continue;
          }
          if (entry.state !== "open") {
            waits.notify(id, entry);
          } else if (entry.origin?.run !== undefined) {
            await persistTerminal(id, cancelHeldPending(entry)); // 它那一跑随关机结束
          } else {
            waits.detach(id); // 不属于哪一跑：题在盘上仍开着
          }
        }
      });
    },

    async restore(now: ClockReading, session?: string): Promise<readonly Pending[]> {
      if (store === undefined) {
        return session === undefined ? Object.freeze(openOnes()) : publicLedger.openOf(session);
      }
      return enqueue(async () => {
        const loaded = await store.loadAll();
        if (loaded.pendingIssue !== undefined && loaded.pendings.length === 0) {
          throw loaded.pendingIssue;
        }
        for (const one of loaded.pendings) {
          const revived = reviveHeldPending(one.held, now);
          if (revived.status === "ended") {
            remember(one.id, revived.held);
            continue;
          }
          install(one.id, revived.held);
        }
        await sweepNow(now, session);
        return session === undefined ? Object.freeze(openOnes()) : publicLedger.openOf(session);
      });
    },

    onStoreFailure(sink: (id: string, error: unknown) => void): void {
      onStoreFailure = sink;
    },

    sweep(now: ClockReading): Promise<readonly Pending[]> {
      return enqueue(async () => sweepNow(now));
    },
  };

  return {
    public: publicLedger,
    peek: (id) => held.get(id),
    install(id, entry) { install(id, entry); changed(); },
    ids, remember, history: origins,
    persist(input) {
      return persist(input.upsert);
    },
    notifyFailure(id, error) {
      onStoreFailure?.(id, error);
    },
    notifyCommitted,
    hasLiveWaiter(id) {
      return waits.hasLiveWaiter(id);
    },
    liveWaitIds() {
      return waits.liveIds();
    },
    waits,
  };
}

export function createPendingLedger(newId: () => string, store?: StoredPolicy): PendingLedger {
  return createPendingBook(newId, store).public;
}

/** A bare "something changed" signal: no content, one listener's failure is its own. */
function changeSignal(): { readonly changed: () => void; readonly subscribe: (listener: () => void) => () => void } {
  const listeners = new Set<() => void>();
  return {
    changed() {
      for (const listener of [...listeners]) {
        try { listener(); } catch { /* a listener's failure is its own */ }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
