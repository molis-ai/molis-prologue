import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import {
  cancelHeldPending,
  expireHeldIfDue,
  viewPending,
  type HeldPending,
  type Pending,
  type QuestionnairePick,
} from "./pending-state.js";

/**
 * 一笔等待落定后交给执行者的结果。
 *
 * 答案来自原 HeldPending 上持久化的 value/picked，不是另一张表。
 * 旧的已结束记录没有答案时，`unavailable` 明确说不可恢复。
 */
export interface PendingSettlement {
  readonly pending: Pending;
  readonly authorized: boolean;
  readonly value?: string | boolean;
  readonly picked?: readonly QuestionnairePick[];
  /** 已结束但盘上没有可恢复的答案。不是还能再答一次。 */
  readonly unavailable?: true;
}

export function settlementFromHeld(id: string, entry: HeldPending): PendingSettlement {
  const pending = viewPending(id, entry);
  if (entry.state === "settled") {
    const hasAnswer = entry.value !== undefined || entry.picked !== undefined;
    if (!hasAnswer) {
      return { pending, authorized: false, unavailable: true };
    }
    return {
      pending,
      authorized: false,
      ...(entry.value === undefined ? {} : { value: entry.value }),
      ...(entry.picked === undefined ? {} : { picked: entry.picked }),
    };
  }
  return { pending, authorized: false };
}

/**
 * 某一笔 Pending 上的活等待者。
 *
 * 注册与提交走同一条队列；真正等人在队列外，避免把整本账堵住。
 * 没有全局轮询：只有有人在等时才给这一笔上 Host 期限的定时器。
 */
export function createPendingWaiters(): {
  hasLiveWaiter(id: string): boolean;
  liveIds(): readonly string[];
  register(id: string, resolve: (settlement: PendingSettlement) => void, detach?: () => void): void;
  unregister(id: string, resolve: (settlement: PendingSettlement) => void): void;
  /** 撤掉这一笔上本进程的等待者：不结算、不唤醒、不写盘，期限定时器一并拆掉。 */
  detach(id: string): void;
  notify(id: string, entry: HeldPending): void;
  armExpiry(id: string, leftMs: number, onFire: () => void): void;
  clearTimer(id: string): void;
} {
  const waiters = new Map<string, Set<(settlement: PendingSettlement) => void>>();
  const detachers = new Map<(settlement: PendingSettlement) => void, () => void>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const clearTimer = (id: string): void => {
    const timer = timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(id);
    }
  };

  return {
    hasLiveWaiter(id) {
      return (waiters.get(id)?.size ?? 0) > 0;
    },
    liveIds() {
      return [...waiters.entries()].filter(([, set]) => set.size > 0).map(([id]) => id);
    },
    register(id, resolve, detach) {
      const list = waiters.get(id) ?? new Set<(settlement: PendingSettlement) => void>();
      list.add(resolve);
      waiters.set(id, list);
      if (detach !== undefined) detachers.set(resolve, detach);
    },
    unregister(id, resolve) {
      const list = waiters.get(id);
      list?.delete(resolve);
      detachers.delete(resolve);
      if (list?.size === 0) {
        waiters.delete(id);
        clearTimer(id);
      }
    },
    detach(id) {
      clearTimer(id);
      for (const resolve of [...(waiters.get(id) ?? [])]) {
        const detach = detachers.get(resolve);
        detachers.delete(resolve);
        detach?.();
      }
      waiters.delete(id);
    },
    notify(id, entry) {
      clearTimer(id);
      const list = waiters.get(id);
      if (list === undefined || list.size === 0) {
        return;
      }
      waiters.delete(id);
      const settlement = settlementFromHeld(id, entry);
      for (const resolve of list) {
        resolve(settlement);
      }
    },
    armExpiry(id, leftMs, onFire) {
      clearTimer(id);
      const MAX_STEP_MS = 2_147_483_647;
      const schedule = (remaining: number): void => {
        const step = Math.min(Math.max(0, remaining), MAX_STEP_MS);
        const timer = setTimeout(() => {
          const rest = remaining - step;
          if (rest > 0) {
            schedule(rest);
            return;
          }
          timers.delete(id);
          onFire();
        }, step);
        timer.unref?.();
        timers.set(id, timer);
      };
      schedule(Math.max(0, leftMs));
    },
    clearTimer,
  };
}

/**
 * 等到原问题落定。检查是否已答、注册等待者必须和回答/取消走同一条
 * 提交队列；人答完之后的 Promise 在队列外，避免堵住别的 Pending。
 */
export function bindWhenSettled(input: {
  readonly enqueue: <T>(work: () => Promise<T>) => Promise<T>;
  readonly peek: (id: string) => HeldPending | undefined;
  readonly persistTerminal: (id: string, held: HeldPending) => Promise<void>;
  readonly expireDue: (now: ClockReading) => Promise<void>;
  readonly waits: ReturnType<typeof createPendingWaiters>;
}): (
  ref: ExactRef<"pending">,
  now: ClockReading,
  signal?: AbortSignal,
) => Promise<PendingSettlement> {
  return async (ref, now, signal) => {
    type Gate =
      | { readonly ready: PendingSettlement }
      | { readonly wait: Promise<PendingSettlement> };
    const gate = await input.enqueue(async (): Promise<Gate> => {
      const id = ref.id;
      const entry = input.peek(id);
      if (entry === undefined) {
        throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
      }
      const due = expireHeldIfDue(entry, now);
      if (due.state === "expired" && entry.state === "open") {
        await input.persistTerminal(id, due);
        return { ready: settlementFromHeld(id, due) };
      }
      if (due.state !== "open") {
        return { ready: settlementFromHeld(id, due) };
      }
      if (signal?.aborted) {
        const cancelled = cancelHeldPending(due);
        await input.persistTerminal(id, cancelled);
        return { ready: settlementFromHeld(id, cancelled) };
      }

      let resolveWait: (settlement: PendingSettlement) => void = () => undefined;
      let rejectWait: (error: unknown) => void = () => undefined;
      const wait = new Promise<PendingSettlement>((resolve, reject) => {
        resolveWait = resolve;
        rejectWait = reject;
      });
      let onAbort: (() => void) | undefined;
      const cleanup = (): void => {
        if (signal !== undefined && onAbort !== undefined) {
          signal.removeEventListener("abort", onAbort);
        }
        input.waits.unregister(id, finish);
      };
      const finish = (settlement: PendingSettlement): void => {
        cleanup();
        resolveWait(settlement);
      };
      const fail = (error: unknown): void => {
        cleanup();
        rejectWait(error);
      };
      onAbort = (): void => {
        void input.enqueue(async () => {
          const live = input.peek(id);
          if (live === undefined) {
            return;
          }
          if (live.state !== "open") {
            input.waits.notify(id, live);
            return;
          }
          await input.persistTerminal(id, cancelHeldPending(live));
        }).catch(fail);
      };
      // 停放时只撤掉这一位：它的取消监听也摘掉，之后谁取消这一跑都不会替这道题写下「取消」。
      input.waits.register(id, finish, cleanup);
      if (signal !== undefined) {
        signal.addEventListener("abort", onAbort);
      }
      // 没有期限（App 没给有限 TTL）就不挂定时器：等到人答、取消或这一跑结束为止。
      if (due.expiresAtMs !== undefined) {
        const leftMs = Math.max(0, due.expiresAtMs - now.monotonicMs);
        input.waits.armExpiry(id, leftMs, () => {
          void input.enqueue(async () => {
            await input.expireDue({
              wallTimeMs: now.wallTimeMs,
              monotonicMs: now.monotonicMs + leftMs,
            });
          }).catch(fail);
        });
      }
      return { wait };
    });
    return "ready" in gate ? gate.ready : await gate.wait;
  };
}
