import type { ExactRef } from "../../kernel/core/index.js";

type EphemeralState = () => "active" | "archived" | "purged";

/** 一条会话在这台 Runtime 里的控制态：代数、在途的状态变更、写链，和临时会话的状态。 */
interface Held {
  generation: number;
  /** `begin` 开了、还没结束的状态变更。 */
  pending: number;
  /** 写链上还没走完的活。 */
  queued: number;
  tail: Promise<void>;
  handle?: () => import("./session.js").Session;
  ephemeral?: EphemeralState;
  /** 临时会话手里的那几跑（分叉时子会话接过父会话的跑，编号不变）。清掉之后不再答。 */
  runs?: () => Iterable<string>;
  /** 与临时会话共享 Run 的持久目录候选。只用于定位，撤销前读盘确认。 */
  durablePeers?: Set<string>;
  objective?: { version: number; open: boolean; changedAt: number };
  objectiveListeners?: Set<() => void>;
  purged?: boolean;
  handedOff?: boolean;
  /** 离开的会话不再被其他清理计入共享。 */
  leaving?: boolean;
}

/** 临时会话握着的那一份。句柄（和它的闭包）还在，表就认得它。 */
export interface EphemeralLease {
  /** 已清除：此后只答 `purged`，不再握着会话的状态闭包。 */
  purged(): void;
}

/**
 * Session-owned, Runtime-local invalidation; persisted state remains the only state authority.
 *
 * **表只弱引用每条会话的控制态。** 常驻进程里每用过一条会话就留一份、永不放手，会话越多堆越大——
 * 临时会话更糟：它的状态闭包握着整份会话内存态。所以一份控制态只在还有人看得见它的时候活着：
 *
 * - 写链上有活、或有在途的状态变更：表自己钉住它；
 * - `capture` 给出去的检查还在：检查握着它，所以之后的 `begin` 一定打在**同一份**上，旧代数不会被误判为可用；
 * - 临时会话的句柄还在：句柄握着 `bindEphemeral` 交回的租约。
 *
 * 这几样都没有了，就没有谁还能分辨它和一份新建的（代数 0、无在途）——回收它不改任何答复。
 */
const PURGED: EphemeralState = () => "purged";

export function createSessionLifecycle(options?: {
  readonly onEphemeralReleased?: (id: string) => void;
  /** 这条会话开始归档、恢复、清除或交接：替它留在内存里的东西到此为止。 */
  readonly onTransition?: (id: string) => void;
}) {
  const sessions = new Map<string, WeakRef<Held>>();
  /** 有活在走的那几份。只有它们是表自己强引用的。 */
  const busy = new Set<Held>();
  const forget = new FinalizationRegistry<string>((id) => {
    // 同一个 id 可能已经换上了新的一份；只删已经死掉的那个。
    if (sessions.get(id)?.deref() === undefined) sessions.delete(id);
  });
  const onEphemeralReleased = options?.onEphemeralReleased;
  const forgetEphemeral =
    onEphemeralReleased === undefined
      ? undefined
      : new FinalizationRegistry<string>((id) => {
          if (sessions.get(id)?.deref() === undefined) onEphemeralReleased(id);
        });
  const control = (id: string): Held => {
    let held = sessions.get(id)?.deref();
    if (held === undefined) {
      held = { generation: 0, pending: 0, queued: 0, tail: Promise.resolve() };
      sessions.set(id, new WeakRef(held));
      forget.register(held, id);
    }
    return held;
  };
  function liveEphemeralRuns(): Set<string> {
    const runs = new Set<string>();
    for (const weak of sessions.values()) {
      const held = weak.deref();
      if (!held?.runs || held.leaving || held.ephemeral?.() === "purged") continue;
      for (const run of held.runs()) runs.add(run);
    }
    return runs;
  }
  // Only track transitions that overlap a live directory read. Never pin every Session listed.
  const directoryReads = new Set<Set<string>>();
  const settle = (held: Held): void => {
    if (held.pending === 0 && held.queued === 0) busy.delete(held);
  };
  return Object.freeze({
    directoryRead() {
      const changed = new Set<string>();
      directoryReads.add(changed);
      return {
        current: (id: string) => !changed.has(id) && !sessions.get(id)?.deref()?.pending,
        close: () => { directoryReads.delete(changed); },
      };
    },
    /** One Session-owned write lane across handles; the App still owns exclusive use of its store. */
    serialize<T>(id: string, work: () => Promise<T>): Promise<T> {
      const held = control(id);
      held.queued++; busy.add(held);
      const run = held.tail.then(work, work);
      const done = (): void => { held.queued--; settle(held); };
      held.tail = run.then(done, done);
      return run;
    },
    /** 临时会话的状态。返回的租约要由会话自己握着：表不替它续命。 */
    bindEphemeral(id: string, state: EphemeralState, runs?: () => Iterable<string>, handle?: () => import("./session.js").Session): EphemeralLease {
      const held = control(id);
      if (handle) held.handle = handle;
      held.ephemeral = state;
      if (runs !== undefined) held.runs = runs;
      forgetEphemeral?.register(held, id);
      return Object.freeze({ purged: () => { held.ephemeral = PURGED; delete held.durablePeers; delete held.runs; delete held.handle; } });
    },
    ephemeralHandle(id: string) { return sessions.get(id)?.deref()?.handle?.(); },
    ephemeral(id: string) { return sessions.get(id)?.deref()?.ephemeral?.(); },
    ephemeralRuns: liveEphemeralRuns,
    inheritPeers(id: string, parent: string) {
      const peers = sessions.get(parent)?.deref()?.durablePeers;
      if (peers?.size) control(id).durablePeers = new Set(peers);
    },
    noteAdoption(id: string, runs: ReadonlySet<string>) {
      if (!runs.size) return;
      for (const weak of sessions.values()) {
        const held = weak.deref();
        if (!held?.runs) continue;
        for (const run of held.runs()) if (runs.has(run)) {
          (held.durablePeers ??= new Set()).add(id);
          break;
        }
      }
    },
    /**
     * 开始清一条临时会话：先把它标成「正在清」，再列别的、还没清也没在清的临时会话手里的跑——这几跑上的资源（回执、审阅）
     * 还被别人握着，不撤。只看还活着的句柄：句柄没了的临时会话再也读不到这些资源，不算握着。清没成（`stay`）就取消标记。
     */
    leaveEphemeral(id: string) {
      const self = control(id);
      self.leaving = true;
      return { elsewhere: liveEphemeralRuns(), peers: self.durablePeers, stay: () => { self.leaving = false; } };
    },
    // A hint from the existing session read. Authoritative conditions and writes stay in the session row.
    markPurged(id: string) { control(id).purged = true; },
    purged(id: string) { return sessions.get(id)?.deref()?.purged === true; },
    markHandoff(id: string) { control(id).handedOff = true; },
    handedOff(id: string) { return sessions.get(id)?.deref()?.handedOff === true; },
    objectivePresence(id: string) {
      const held = control(id);
      return {
        changedAt: () => held.objective?.changedAt ?? 0,
        note(open: boolean, version: number, changedAt = (held.objective?.changedAt ?? 0) + 1) {
          if ((held.objective?.version ?? 0) > version) return;
          held.objective = { open, version, changedAt };
          if (open) {
            const listeners = held.objectiveListeners;
            delete held.objectiveListeners;
            listeners?.forEach(start => start());
          }
        },
        onOpen(start: () => void) {
          if (held.objective?.open) start();
          else (held.objectiveListeners ??= new Set()).add(start);
          return () => { held.objectiveListeners?.delete(start); };
        },
      };
    },
    capture(ref: ExactRef<"session">): () => boolean {
      const held = control(ref.id), generation = held.generation, available = held.pending === 0;
      return () => available && held.pending === 0 && held.generation === generation;
    },
    begin(id: string): () => void {
      const held = control(id);
      for (const read of directoryReads) read.add(id);
      options?.onTransition?.(id);
      held.generation++; held.pending++; busy.add(held);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        for (const read of directoryReads) read.add(id);
        held.generation++; held.pending--; settle(held);
      };
    },
    /** 诊断：表里还认得几条会话（含已无人引用、等回收的）。 */
    tracked(): number { return sessions.size; },
  });
}
