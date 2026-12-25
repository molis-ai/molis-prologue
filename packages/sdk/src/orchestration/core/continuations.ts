import type { SubagentRegistry } from "./subagent.js";
import { subagentResultMaterial } from "./subagent-writeback.js";
import type { EnvelopeAttachment } from "../../delivery/core/index.js";
import { armBoundedTimeout, createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { describeWait, type WaitRegistry } from "./waits.js";
import { MAX_DISPATCH_REFUSAL_CODE_CHARS, MAX_DISPATCH_REFUSAL_NOTE_CHARS, type CollaborationHost, type ContinuationStartRequest, type ContinuationStartAnswer } from "./collaboration-host.js";
import { boundedNote } from "./taskboard-contract.js";
import type { Continuation, RunBinding, RunBoard, TaskNode } from "./taskboard.js";

export const DEFAULT_CONTINUATION_COALESCE_MS = 0;
/** The first and the longest pause before asking again about a session nothing will tell of (`later.again`). */
const ASK_AGAIN_MS = { first: 2_000, most: 30_000 };
type StartStep = Pick<ContinuationStartRequest, "scope" | "continuation">;

/**
 * 接续：等待结束之后，这一步由谁、怎样接着干（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「接续」）。
 *
 * 一条 `eligible` 的接续只有一条路往前走，占用用接续自己的 revision 做 CAS：
 *
 * - **这一步还有活着的跑**（登记等待的那一跑还没结束）：占成 `deliver`，等待的结果在它下一个模型边界作为宿主来源的
 *   材料交给它；它吃下了才记 `started`。它没吃到就结束了，回 `eligible`，按下一条走。
 * - **没有活着的跑**：等待的结果先进那个会话的下一轮（投递 + 会话自己的写入口，同子任务的写回），然后——
 *   `auto` 且 App 给了 `startContinuation`：占成 `start`，请 App 起跑；App 用请求键起跑时由开跑那一步认出来、记 `started`。
 *   拒绝记 `blocked`。没有那一口：停在 `eligible`，App 看图事件自己用同一个键起。
 * - **一个会话同时只起一轮**：那个会话此刻有一跑在跑或正在开，先不问 App；App 答「过后再说」（`later`）也一样——接续回 `eligible`
 *   记在这里，等那个会话没有跑了（`sessionIdle`）再走一次；带 `again` 的隔一会儿自己再走，留给本人的（`held`）不按时间走。只在内存里：
 *   重开之后 `resume` 本来就把每条 `eligible` 的走一遍。同一个会话一次只问一件。
 *
 * Runtime 不带自己的「第二种」起跑实现：新跑只由 App 起。
 */
export interface ContinuationDriver {
  /** 一跑绑到步骤上开起来了：它能在下一个模型边界接住这一步等待的结果。 */
  enter(input: { readonly run: ExactRef<"run">; readonly session: ExactRef<"session">; readonly binding: RunBinding; readonly cancel: () => Promise<void> }): void;
  /** 组装输入时暂留，收到真实派发证据后逐项记 started。 */
  offer(run: string): readonly { readonly text: string; readonly acknowledge: () => void }[];
  /** 这一跑结束了：交给它而它没吃到的回 `eligible`，这一步的接续接着往前走。 */
  leave(run: string): Promise<void>;
  /** 让一条 `eligible` 的接续往前走（见上）。不是 `eligible` 就什么都不做。 */
  push(board: string, node: string): Promise<void>;
  /**
   * 开跑之前：这一跑的开始键就是这一步接续的请求键，它就是那条接续的跑。`eligible` 的先占成 `start`（`own`）；已经为它占着的照用。
   * 回来之前，等待的结果已经在会话的下一轮里（同一份只放一次，推进那边正放着就等它），开跑打的包里就有。回占用之后的
   * revision；不是接续的跑回 `undefined`。接续已经不在这两档、或接着干的不是这个会话，`TASKBOARD_CONTINUATION_CONFLICT`，不开跑。
   */
  claimAtStart(input: { readonly binding: Pick<RunBinding, "board" | "node">; readonly key: string; readonly session: ExactRef<"session"> }):
    Promise<{ readonly continuationId: string; readonly revision: number; readonly own: boolean } | undefined>;
  /** 开跑成功：记 `started`。接续在这期间作废了（交接、取消），这一跑立刻取消，不绑定。 */
  beginAtStart(input: { readonly binding: RunBinding; readonly continuationId: string; readonly revision: number; readonly run: ExactRef<"run">; readonly cancel: () => Promise<void> }): Promise<void>;
  /** 开跑没成：回 `eligible`。 */
  abandonAtStart(input: { readonly binding: Pick<RunBinding, "board" | "node">; readonly continuationId: string; readonly revision: number }): Promise<void>;
  /**
   * 重开时（只动图）：`claimed{start}` 按开跑记录（这一步上请求键开的那次尝试）——绑了 Run 就补成 `started`，没有就回
   * `eligible`；`claimed{deliver}` 的那一跑已经不在了，回 `eligible`。不另造键、不重起。
   */
  recover(): Promise<void>;
  /** 句柄交出去之后：每条 `eligible` 的接续往前走一次（重开之后，或没有人在的时候满足的）。 */
  resume(): Promise<void>;
  close(): void;
  /** 这个会话没有跑在跑、也没有正在开的了：为它先放着的接续再走一次。 */
  sessionIdle(session: string): Promise<void>;
  /** App 说可以再问了：先放着的、留给本人的都再走一次；不给会话就是全部。 */
  askAgain(session?: string): Promise<void>;
}

interface DeferredStart {
  readonly board: string;
  readonly node: string;
  readonly session: string;
  /** `next`: another of its session's is being asked for. `held`: the App left it to the person. `failed`: getting to ask broke. */
  phase: "asking" | "notified" | "idle-needed" | "next" | "held" | "failed";
}

interface Live {
  readonly run: ExactRef<"run">;
  readonly session: ExactRef<"session">;
  readonly binding: RunBinding;
  readonly cancel: () => Promise<void>;
  /** 占成 `deliver`、还没被它吃下的：占用之后那条接续的 revision 与要交的话。 */
  readonly queue: { offered?: boolean; readonly board: string; readonly node: string; readonly continuationId: string; readonly revision: number; readonly text: string }[];
}

export function createContinuationDriver(deps: {
  readonly coalesceMs?: number;
  readonly boards: RunBoard;
  /** The target session takes a new turn now (active, not archived or gone); the check it returns fails once that changes. */
  readonly authorizeSession?: (ref: ExactRef<"session">) => Promise<() => void>;
  readonly waits: Pick<WaitRegistry, "get" | "unreadable">;
  /** 起跑前置：把材料提交给下一轮，同键只放一次；失败原样阻止接续，不能当成缺省材料继续。 */
  readonly material: (session: ExactRef<"session">, key: string, text: string, from?: ExactRef<"session">, attachments?: readonly EnvelopeAttachment[], source?: StartStep["scope"] & { readonly continuationId: string }) => Promise<void>;
  /**
   * 在这一步上做过的子任务的回报，等它们结束（键与写回那一份相同：先到的写，后到的是同一封）。等待的结果之前先放进去，
   * 接着干的那一跑一定看得见孩子说了什么。
   */
  readonly reportsOf: (board: string, node: string) => Promise<readonly { readonly key: string; readonly text: string; readonly from: ExactRef<"session">; readonly attachments?: readonly EnvelopeAttachment[] }[]>;
  readonly host?: CollaborationHost;
  /** 这个会话此刻有一跑在跑或正在开（一个会话同时只起一轮）。不给就当从不忙。 */
  readonly sessionBusy?: (session: string) => boolean;
  /** 记一笔没做成的附加物；不改变谁的结果。 */
  readonly onFailure: (what: string, error: unknown) => void;
}): ContinuationDriver {
  const { boards } = deps;
  const live = new Map<string, Live>();
  /** Until the handle is out (`resume`), nothing goes on: what became eligible meanwhile is pushed then. */
  let ready = false;
  /** Eligible continuations put by until their session is free (busy, or the App said later), by request key. */
  const deferred = new Map<string, DeferredStart>();

  /** Sessions being asked for, and those to be asked for again after a pause (`cancel` while one is running), with its length. */
  const asking = new Set<string>();
  const pauses = new Map<string, { readonly ms: number; readonly cancel?: () => void }>();
  const pausing = (session: string): boolean => pauses.get(session)?.cancel !== undefined;
  const askLater = (session: string): void => {
    const before = pauses.get(session);
    if (!ready || before?.cancel) return;
    const ms = before === undefined ? ASK_AGAIN_MS.first : Math.min(ASK_AGAIN_MS.most, before.ms * 2);
    pauses.set(session, { ms, cancel: armBoundedTimeout(ms, () => {
      pauses.set(session, { ms });
      void pushDeferred(one => one.session === session && (one.phase === "idle-needed" || one.phase === "failed"));
    }) });
  };
  /** Answered some other way, or asked for now: the next pause is the first again. */
  const endPause = (session: string): void => { pauses.get(session)?.cancel?.(); pauses.delete(session); };
  /** Getting to ask broke (storage, a session that takes no turn): kept here, or nothing would ask again before a restart. */
  const keep = ({ board, node }: { readonly board: string; readonly node: string }, error: unknown): void => {
    const now = stepOf(board, node)?.continuation;
    if (!ready || now?.state !== "eligible" || !now.auto || deferred.has(now.requestKey)) return;
    const session = now.target.session.id;
    deferred.set(now.requestKey, { board, node, session, phase: "failed" });
    if (PASSING.has(codeOf(error))) askLater(session);
  };
  const pushDeferred = async (which: (one: DeferredStart) => boolean): Promise<void> => {
    for (const [key, one] of [...deferred]) {
      if (deferred.get(key) !== one || !which(one)) continue;
      deferred.delete(key);
      if (stepOf(one.board, one.node)?.continuation?.requestKey !== key) continue;
      await driver.push(one.board, one.node).catch((error: unknown) => deps.onFailure("continuation-push", error));
    }
  };

  const stepOf = (board: string, node: string): TaskNode | undefined => {
    try {
      return boards.get(mintRef("task-board", board)).nodes.find((one) => one.id === node);
    } catch {
      return undefined;
    }
  };

  /** 等待的结果，作为宿主来源的材料：等的是什么、每一项怎样了。 */
  const materialOf = (continuation: Continuation): string => {
    const wait = deps.waits.get(continuation.wait.ref.id);
    const head = "Host note: the wait on your step is over; go on from here.";
    return wait === undefined ? `${head}\nwait ${continuation.wait.ref.id}` : `${head}\nYou were waiting for: ${wait.reason}\n${describeWait(wait)}`;
  };

  /**
   * What the wait brought, into the session's next turn: the reports of the subagents that worked on the waited-on steps
   * (once they ended), then the wait's word. Once per continuation: the push and a start under the request key share it.
   * A failed attempt is not kept: the callers that shared it see the failure, the next push or start tries again. Each write
   * is keyed (the same key puts it once), so trying again never puts it twice.
   */
  const MAX_SETTLED_MATERIALS = 2_048;
  const materials = new Map<string, Promise<void>>();
  const settledMaterials = new Set<string>();
  const materialOnce = (continuation: Continuation, scope: StartStep["scope"]): Promise<void> => {
    const known = materials.get(continuation.requestKey);
    if (known !== undefined) return known;
    const work = (async () => {
      const wait = deps.waits.get(continuation.wait.ref.id);
      for (const [index, condition] of (wait?.on ?? []).entries()) {
        if (condition.kind !== "node") continue;
        if (!ended(wait?.observations[index])) continue;
        for (const one of await deps.reportsOf(condition.board, condition.node)) {
          await deps.material(continuation.target.session, one.key, one.text, one.from, one.attachments);
        }
      }
      await deps.material(continuation.target.session, `continuation:${continuation.requestKey}`, materialOf(continuation),
        undefined, undefined, { ...scope, continuationId: continuation.ref.id });
    })();
    materials.set(continuation.requestKey, work);
    work.then(
      () => {
        if (materials.get(continuation.requestKey) === work) {
          settledMaterials.add(continuation.requestKey);
          while (settledMaterials.size > MAX_SETTLED_MATERIALS) {
            const oldest = settledMaterials.values().next().value;
            if (oldest === undefined) break;
            settledMaterials.delete(oldest);
            materials.delete(oldest);
          }
        }
      },
      () => {
        if (materials.get(continuation.requestKey) === work) materials.delete(continuation.requestKey);
        settledMaterials.delete(continuation.requestKey);
      },
    );
    return work;
  };

  // One fixed window per idle session. Arrival does not reset the timer, so
  // continuous activity cannot starve the first result. No timer at zero.
  const delay = deps.coalesceMs ?? DEFAULT_CONTINUATION_COALESCE_MS;
  const windows = new Map<string, { cancel(): void; steps: Map<string, StartStep> }>();
  const alreadyOffered = (one: StartStep) => deferred.has(one.continuation.requestKey);
  const eligible = (one: StartStep): boolean => {
    const step = stepOf(one.scope.board, one.scope.node);
    const now = step?.continuation;
    return step?.generation === one.scope.generation && now?.state === "eligible" && now.auto &&
      now.ref.id === one.continuation.ref.id && now.revision === one.continuation.revision && !alreadyOffered(one);
  };
  const offer = async (steps: readonly StartStep[], current: () => void) => {
    const first = steps[0];
    if (!ready || !first) return;
    current();
    const session = first.continuation.target.session.id;
    // Busy, asked for shortly, or being asked for: it goes with that, never beside it.
    const phase = deps.sessionBusy?.(session) || pausing(session) ? "idle-needed" : asking.has(session) ? "next" : undefined;
    if (phase) {
      for (const one of steps) {
        const { board, node } = one.scope;
        deferred.set(one.continuation.requestKey, { board, node, session, phase });
      }
      return;
    }
    asking.add(session);
    try {
      await startWithHost({ boards, host: deps.host, live, deferred, pushOnce: pushKept, stepOf, askLater, endPause, onFailure: deps.onFailure }, steps, () => {
        current();
        if (!ready) throw createPrologueError("RUNTIME_NOT_READY", "The runtime closed before the continuation could start.");
      });
    } catch (error) {
      for (const one of steps) keep(one.scope, error);
      throw error;
    } finally {
      asking.delete(session);
      await pushDeferred(one => one.session === session && one.phase === "next");
    }
  };
  const drain = async (session: string, steps: readonly StartStep[]) => {
    const current = await deps.authorizeSession?.(mintRef("session", session)) ?? (() => undefined);
    for (const one of steps) {
      if (!ready) return;
      current();
      if (eligible(one)) await materialOnce(one.continuation, one.scope);
    }
    await offer(steps.filter(eligible), current);
  };
  const collect = (one: StartStep): void => {
    const session = one.continuation.target.session.id;
    let window = windows.get(session);
    if (!window) {
      const steps = new Map<string, StartStep>();
      const cancel = armBoundedTimeout(delay, () => {
        windows.delete(session);
        void drain(session, [...steps.values()]).catch((error: unknown) => {
          for (const one of steps.values()) keep(one.scope, error);
          deps.onFailure("continuation-coalesce", error);
        });
      });
      window = { cancel, steps };
      windows.set(session, window);
    }
    window.steps.set(one.continuation.ref.id, one);
  };

  const pushOnce = async (board: string, node: string): Promise<void> => {
    const step = stepOf(board, node);
    const continuation = step?.continuation;
    if (step === undefined || continuation === undefined || continuation.state !== "eligible" ||
        deps.waits.unreadable?.(continuation.wait.ref.id)) return;
    const ref = mintRef("task-board", board);
    const current = await deps.authorizeSession?.(continuation.target.session) ?? (() => undefined);
    current();
    const stillEligible = () => {
      const now = stepOf(board, node)?.continuation;
      return now?.ref.id === continuation.ref.id && now.revision === continuation.revision && now.state === "eligible";
    };
    if (!stillEligible()) return;
    const text = materialOf(continuation);
    const running = [...live.values()].find((one) => one.binding.board === board && one.binding.node === node &&
      one.binding.generation === step.generation && one.session.id === continuation.target.session.id);
    if (running !== undefined) {
      try {
        await boards.claimContinuation({ ref, nodeId: node, continuationId: continuation.ref.id, revision: continuation.revision, claim: { mode: "deliver", run: running.run } });
      } catch (error) {
        if (conflict(error)) return;
        throw error;
      }
      try { current(); } catch (error) {
        await boards.releaseContinuation({ ref, nodeId: node, continuationId: continuation.ref.id, revision: continuation.revision + 1, to: "eligible" })
          .catch((release: unknown) => { if (!conflict(release)) deps.onFailure("continuation-release", release); });
        throw error;
      }
      // Ended meanwhile: it will not take it; back to eligible, and on without it.
      if (!live.has(running.run.id)) {
        await boards.releaseContinuation({ ref, nodeId: node, continuationId: continuation.ref.id, revision: continuation.revision + 1, to: "eligible" });
        await pushOnce(board, node);
        return;
      }
      running.queue.push({ board, node, continuationId: continuation.ref.id, revision: continuation.revision + 1, text });
      return;
    }
    if (!ready || deferred.has(continuation.requestKey)) return;
    const one = { continuation, scope: { board, node, generation: step.generation } };
    if (continuation.auto && pausing(continuation.target.session.id)) {
      // The session is asked for again shortly: this goes with it, so one round reads them all.
      await materialOnce(continuation, one.scope);
      current();
      if (!stillEligible() || deferred.has(continuation.requestKey)) return;
      if (pausing(continuation.target.session.id)) {
        deferred.set(continuation.requestKey, { board, node, session: continuation.target.session.id, phase: "idle-needed" });
        return;
      }
    }
    if (delay > 0 && continuation.auto && deps.host?.startContinuation && !deps.sessionBusy?.(continuation.target.session.id)) {
      collect(one);
      return;
    }
    // No run of the step is alive: what the waited-on steps' subagents reported, then the wait's word, go into the session's
    // next turn first, whoever starts that turn.
    await materialOnce(continuation, one.scope);
    current();
    if (!stillEligible() || !continuation.auto || deferred.has(continuation.requestKey)) return;
    await offer([one], current);
  };

  const pushKept = (board: string, node: string): Promise<void> => pushOnce(board, node).catch((error: unknown) => {
    keep({ board, node }, error);
    throw error;
  });

  /** Whatever was put off may be possible now. What is being asked for this moment is looked at once it is answered. */
  const nowPossible = async (session?: string): Promise<void> => {
    for (const paused of session === undefined ? [...pauses.keys()] : [session]) endPause(paused);
    const concerns = (one: DeferredStart) => session === undefined || one.session === session;
    for (const one of deferred.values()) if (concerns(one) && one.phase === "asking") one.phase = "notified";
    await pushDeferred(one => concerns(one) && one.phase !== "asking" && one.phase !== "notified" && one.phase !== "next");
  };

  const driver: ContinuationDriver = {
    enter({ run, session, binding, cancel }) {
      live.set(run.id, { run, session, binding, cancel, queue: [] });
    },

    offer(run) {
      const held = live.get(run);
      if (!held?.queue.length) return [];
      return held.queue.flatMap(one => {
        if (one.offered) return [];
        const current = stepOf(one.board, one.node)?.continuation;
        if (current?.ref.id !== one.continuationId || current.state !== "claimed" || current.revision !== one.revision) return [];
        one.offered = true;
        return [{ text: one.text, acknowledge() {
          const index = held.queue.indexOf(one);
          if (index < 0 || live.get(run) !== held) return;
          held.queue.splice(index, 1);
          void boards.beginContinuation({ ref: mintRef("task-board", one.board), nodeId: one.node,
            continuationId: one.continuationId, revision: one.revision, run: held.run })
            .catch((error: unknown) => { if (!conflict(error)) deps.onFailure("continuation-begin", error); });
        } }];
      });
    },

    async leave(run) {
      const held = live.get(run);
      live.delete(run);
      if (held === undefined) return;
      for (const one of held.queue) {
        await boards.releaseContinuation({ ref: mintRef("task-board", one.board), nodeId: one.node, continuationId: one.continuationId, revision: one.revision, to: "eligible" })
          .catch((error: unknown) => { if (!conflict(error)) deps.onFailure("continuation-release", error); });
      }
      await driver.push(held.binding.board, held.binding.node).catch((error: unknown) => deps.onFailure("continuation-push", error));
    },

    // A run ending and the board's event may both push a step: the claim's revision lets one through, and what the wait
    // brought is put in once.
    push(board, node) {
      if (!ready) return Promise.resolve();
      const key = stepOf(board, node)?.continuation?.requestKey;
      if (key !== undefined && deferred.get(key)?.phase === "failed") deferred.delete(key);
      return pushKept(board, node);
    },

    async claimAtStart({ binding, key, session }) {
      const step = stepOf(binding.board, binding.node);
      const continuation = step?.continuation;
      if (continuation === undefined || continuation.requestKey !== key) return undefined;
      if (deps.waits.unreadable?.(continuation.wait.ref.id)) {
        throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The original wait for this continuation is unavailable.");
      }
      if (continuation.target.session.id !== session.id && (continuation.state === "claimed" || continuation.state === "eligible")) {
        throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", `"${binding.node}"'s continuation goes on in session ${continuation.target.session.id}, not this one.`);
      }
      if (continuation.state === "claimed" && continuation.claim?.mode === "start") {
        if (continuation.claim.via) throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", "This wait is already part of another start.");
        await materialOnce(continuation, { board: binding.board, node: binding.node, generation: step!.generation });
        return { continuationId: continuation.ref.id, revision: continuation.revision, own: false };
      }
      if (continuation.state === "eligible") {
        // Only a matching manual start can consume an idle notification.
        await boards.claimContinuation({ ref: mintRef("task-board", binding.board), nodeId: binding.node, continuationId: continuation.ref.id, revision: continuation.revision, claim: { mode: "start" } });
        deferred.delete(key);
        // Its session has a round now; what else was put off is looked at when that one is over.
        endPause(session.id);
        await materialOnce(continuation, { board: binding.board, node: binding.node, generation: step!.generation });
        return { continuationId: continuation.ref.id, revision: continuation.revision + 1, own: true };
      }
      throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT",
        `"${binding.node}"'s continuation is ${continuation.state}; a run under its request key starts only while it is eligible or claimed to start.`);
    },

    async beginAtStart({ binding, continuationId, revision, run, cancel }) {
      try {
        await boards.beginContinuation({ ref: mintRef("task-board", binding.board), nodeId: binding.node, continuationId, revision, run });
      } catch (error) {
        if (!conflict(error)) throw error;
        // Handed over or cancelled while the run was starting: this run is not the step's continuation any more.
        await cancel().catch(() => undefined);
      }
    },

    async abandonAtStart({ binding, continuationId, revision }) {
      await boards.releaseContinuation({ ref: mintRef("task-board", binding.board), nodeId: binding.node, continuationId, revision, to: "eligible" })
        .catch((error: unknown) => { if (!conflict(error)) throw error; });
    },

    async recover() {
      for (const ref of boards.refs()) {
        for (const node of boards.get(ref).nodes) {
          const continuation = node.continuation;
          if (continuation?.state !== "claimed" || deps.waits.unreadable?.(continuation.wait.ref.id)) continue;
          const via = continuation.claim?.mode === "start" ? continuation.claim.via : undefined;
          const source = via ? stepOf(via.board, via.node) : node;
          const started = continuation.claim?.mode === "start"
            ? recordedStart(source, via?.continuationId ?? continuation.ref.id, via?.requestKey ?? continuation.requestKey, continuation.target.session.id)
            : undefined;
          if (started !== undefined) await boards.beginContinuation({ ref, nodeId: node.id, continuationId: continuation.ref.id, revision: continuation.revision, run: started });
          else await boards.releaseContinuation({ ref, nodeId: node.id, continuationId: continuation.ref.id, revision: continuation.revision, to: "eligible" });
        }
      }
    },

    sessionIdle: session => nowPossible(session),

    askAgain: session => nowPossible(session),

    close() {
      ready = false;
      for (const window of windows.values()) window.cancel();
      windows.clear();
      for (const session of [...pauses.keys()]) endPause(session);
      deferred.clear();
    },

    async resume() {
      ready = true;
      for (const ref of boards.refs()) {
        for (const node of boards.get(ref).nodes) {
          if (node.continuation?.state !== "eligible") continue;
          await driver.push(ref.id, node.id).catch((error: unknown) => deps.onFailure("continuation-push", error));
        }
      }
    },
  };
  return driver;
}

const conflict = (error: unknown): boolean => isPrologueError(error) && error.code === "TASKBOARD_CONTINUATION_CONFLICT";
// Only a step that ended has a report. One that only asked (its observation names the question), or is still going under a
// wait the first to settle decides, reports when it ends.
const ended = (seen: { readonly status: string; readonly source?: unknown } | undefined): boolean =>
  seen?.source === undefined && (seen?.status === "satisfied" || seen?.status === "failed");
// A start the session cannot take now (a round going or starting, recovery, a parked run) is not now, not a refusal.
const BUSY = new Set<string | undefined>(["SESSION_RUN_ACTIVE", "SESSION_RECOVERY_BUSY", "SESSION_RUN_PARKED"]);
// Storage that may be there again by itself. Anything else waits for a round, the App or a restart.
const PASSING = new Set<string | undefined>(["STORAGE_UNAVAILABLE", "STORAGE_CONFLICT"]);
const codeOf = (error: unknown): string | undefined => (isPrologueError(error) ? error.code : undefined);

interface StartContext {
  readonly boards: RunBoard;
  readonly host: CollaborationHost | undefined;
  readonly live: ReadonlyMap<string, Live>;
  readonly pushOnce: (board: string, node: string) => Promise<void>;
  readonly deferred: Map<string, DeferredStart>;
  readonly stepOf: (board: string, node: string) => TaskNode | undefined;
  readonly askLater: (session: string) => void;
  readonly endPause: (session: string) => void;
  readonly onFailure: (what: string, error: unknown) => void;
}

/** A real start wins over a late refusal, a busy answer, or a later wait on the step. */
function recordedStart(node: TaskNode | undefined, continuationId: string, key: string, session: string): ExactRef<"run"> | undefined {
  const current = node?.continuation;
  if (current?.ref.id === continuationId && current.target.session.id === session && current.state === "started") return current.run;
  return node?.attempts.find(one => one.requestKey === `start:${key}` && one.session.id === session && one.run !== undefined)?.run;
}

interface ClaimedStep extends StartStep { readonly pending: DeferredStart }

function location(one: StartStep) {
  return { ref: mintRef("task-board", one.scope.board), nodeId: one.scope.node,
    continuationId: one.continuation.ref.id, revision: one.continuation.revision };
}

async function askForStart(ask: NonNullable<CollaborationHost["startContinuation"]>, first: StartStep,
  rest: readonly StartStep[]): Promise<ContinuationStartAnswer> {
  const request = ({ scope, continuation }: StartStep) => ({ scope: { ...scope }, continuation });
  try {
    return readAnswer(await ask({ ...request(first), ...(rest.length && { coalesced: rest.map(request) }) }));
  } catch (error) {
    const code = codeOf(error);
    return code !== undefined && BUSY.has(code) ? { later: { code } } : { refused: { code: "HOST_FAILED" } };
  }
}

/** One Host request after the material has been delivered. Every step retains its own CAS identity. */
async function startWithHost(at: StartContext, steps: readonly StartStep[], assertCurrent: () => void): Promise<void> {
  const { boards, live, deferred, stepOf, host } = at;
  if (!host?.startContinuation) return;
  const held: ClaimedStep[] = [];
  const owns = (one: StartStep) => {
    const now = stepOf(one.scope.board, one.scope.node);
    const current = now?.continuation;
    return now?.generation === one.scope.generation && current?.ref.id === one.continuation.ref.id &&
      current.state === "claimed" && current.revision === one.continuation.revision;
  };
  const forget = (one: ClaimedStep) => {
    if (deferred.get(one.continuation.requestKey) === one.pending) deferred.delete(one.continuation.requestKey);
  };
  const release = async (one: ClaimedStep, answer?: ContinuationStartAnswer) => {
    try {
      await boards.releaseContinuation({ ...location(one), ...(answer && "refused" in answer ? { to: "blocked", reason: answer.refused }
        : { to: "eligible", ...(answer && "held" in answer && { reason: answer.held }) }) });
    } catch (error) {
      forget(one);
      if (!conflict(error)) throw error;
    }
  };
  const putBack = async () => {
    for (const one of held) {
      if (owns(one)) await release(one).catch((error: unknown) => at.onFailure("continuation-release", error));
      forget(one);
    }
  };
  try {
    for (const one of steps) {
      assertCurrent();
      const first = held[0];
      const via = first && { board: first.scope.board, node: first.scope.node, continuationId: first.continuation.ref.id,
        requestKey: first.continuation.requestKey };
      const { board, node } = one.scope;
      let after;
      try {
        after = await boards.claimContinuation({ ...location(one), claim: { mode: "start", ...(via && { via }) } });
      } catch (error) {
        if (conflict(error)) continue;
        throw error;
      }
      const claimed = after.nodes.find(step => step.id === node)!.continuation!;
      const pending: DeferredStart = { board, node, session: claimed.target.session.id, phase: "asking" };
      deferred.set(claimed.requestKey, pending);
      held.push({ scope: one.scope, continuation: claimed, pending });
    }
    assertCurrent();
  } catch (error) {
    await putBack();
    throw error;
  }

  const [first, ...others] = held;
  if (!first) return;
  const startedRun = () => recordedStart(stepOf(first.scope.board, first.scope.node), first.continuation.ref.id,
    first.continuation.requestKey, first.continuation.target.session.id);
  if (!owns(first) && !startedRun()) {
    // The primary was cancelled during another step's durable claim. The
    // release notification alone was suppressed while we owned these claims.
    await putBack();
    assertCurrent();
    for (const one of others) {
      const { board, node } = one.scope;
      if (stepOf(board, node)?.continuation?.ref.id === one.continuation.ref.id) await at.pushOnce(board, node);
    }
    return;
  }
  const early = startedRun();
  const reply = early ? { run: early } : await askForStart(host.startContinuation.bind(host), first, others.filter(owns));
  const started = startedRun();
  const answer = started ? { run: started } : reply;
  let stale: { error: unknown } | undefined;
  try { assertCurrent(); } catch (error) { stale = { error }; }

  // Hold all idle notifications through all release commits. In particular an
  // eligible event from the board is not a request to retry a busy session.
  const retry: ClaimedStep[] = [];
  let accepted = started !== undefined;
  let failure: { error: unknown } | undefined;
  for (const one of held) {
    const { continuation, scope } = one;
    const current = stepOf(scope.board, scope.node)?.continuation;
    try {
      if ("run" in answer) {
        const already = current?.ref.id === continuation.ref.id && current.state === "started" && current.run?.id === answer.run.id;
        if (!already && owns(one) && (one === first || accepted)) {
          await boards.beginContinuation({ ...location(one), run: answer.run });
        } else if (!already) {
          if (owns(one)) await release(one);
          continue;
        }
        if (one === first) accepted = true;
      } else if (owns(one)) {
        await release(one, answer);
        if (!("refused" in answer) && deferred.get(continuation.requestKey) === one.pending) retry.push(one);
      }
    } catch (error) {
      if (!conflict(error)) failure ??= { error };
      if (one === first && "run" in answer && !conflict(error)) {
        // The Host already started it. A failed ledger update is recovered by
        // the run attempt, never by asking for another start.
        accepted = true;
      }
    }
  }
  if ("run" in answer && !accepted) {
    const running = live.get(answer.run.id);
    if (running !== undefined) await running.cancel().catch(() => undefined);
    else at.onFailure("continuation-start", createPrologueError("TASKBOARD_CONTINUATION_CONFLICT",
      `The App started run ${answer.run.id} for a continuation that is no longer waiting for it, and the run is not one this Runtime can stop.`));
  }
  const wake = stale === undefined && retry.some(one => one.pending.phase === "notified");
  const waiting = new Set(retry);
  for (const one of held) {
    if (!wake && waiting.has(one)) one.pending.phase = "held" in answer ? "held" : "idle-needed";
    else forget(one);
  }
  const { session } = first.pending;
  if ("later" in answer && answer.later.again && !wake && stale === undefined) at.askLater(session);
  else at.endPause(session);
  if (stale !== undefined) throw stale.error;
  if (wake) {
    assertCurrent();
    for (const one of retry) {
      const { board, node } = one.scope;
      if (stepOf(board, node)?.continuation?.ref.id === one.continuation.ref.id) await at.pushOnce(board, node);
    }
  }
  if (failure) throw failure.error;
}

/**
 * App 的答复按规矩读；认不出是哪一种按拒绝算（`HOST_FAILED`）。原因码是标识，原样收、不合规（不是 1–64 字的字符串）就
 * 认不出；说明是给人看的，超长截断、不是字符串就丢掉，都不改判（113-7 `OM-O11`，与 `readDispatchVerdict` 同一口径）。
 */
function readAnswer(answer: unknown): ContinuationStartAnswer {
  type Reason = { code?: unknown; note?: unknown };
  const one = answer as { run?: { kind?: unknown; id?: unknown }; refused?: Reason; later?: Reason & { again?: unknown }; held?: Reason } | undefined;
  if (one?.run?.kind === "run" && typeof one.run.id === "string") return { run: mintRef("run", one.run.id) };
  const reason = (said: Reason | undefined): { code: string; note?: string } | undefined => {
    const code = said?.code, note = said?.note;
    if (typeof code !== "string" || code.length < 1 || code.length > MAX_DISPATCH_REFUSAL_CODE_CHARS) return undefined;
    return {
      code,
      ...(typeof note === "string" ? { note: boundedNote(note, MAX_DISPATCH_REFUSAL_NOTE_CHARS) } : {}),
    };
  };
  // 带了 `refused` 就按拒绝读：码不合规是整条答复认不出（`HOST_FAILED`），不改按 `later` 走。
  if (one?.refused !== undefined) return { refused: reason(one.refused) ?? { code: "HOST_FAILED" } };
  const held = reason(one?.held);
  if (held !== undefined) return { held };
  const later = reason(one?.later);
  if (later !== undefined) return { later: { ...later, ...(one?.later?.again === true && { again: true }) } };
  return { refused: { code: "HOST_FAILED" } };
}

/** Only the children that actually worked on this step contribute a report to the next turn. */
export async function stepReports(boards: Pick<RunBoard, "get">, subagentRegistry: Pick<SubagentRegistry, "links" | "reportOf" | "settledOf">,
  board: string, node: string): Promise<ReturnType<typeof subagentResultMaterial>[]> {
  let nodes: ReturnType<typeof boards.get>["nodes"];
  try {
    nodes = boards.get(mintRef("task-board", board)).nodes;
  } catch (error) {
    if (isPrologueError(error) && error.code === "TASKBOARD_NOT_FOUND") return [];
    throw error;
  }
  const step = nodes.find((one) => one.id === node);
  const runs = new Set((step?.attempts ?? []).flatMap((one) => (one.run === undefined ? [] : [one.run.id])));
  const out: ReturnType<typeof subagentResultMaterial>[] = [];
  for (const child of subagentRegistry.links().filter((one) => !one.queued && one.unstartedRun !== one.run.id && runs.has(one.run.id))) {
    const report = await (subagentRegistry.settledOf(child.ref) ?? Promise.resolve(subagentRegistry.reportOf(child.ref)));
    if (report !== undefined) out.push(subagentResultMaterial(child, report));
  }
  return out;
}

/** Early continuation may end an unfinished step and its running child. */
export function prepareWaitStepCancellation(boards: Pick<RunBoard, "get" | "transition">, subagents: Pick<SubagentRegistry, "linkForSession" | "cancel">,
  { board, node }: { readonly board: string; readonly node: string }): (() => Promise<void>) | undefined {
  const ref = mintRef("task-board", board);
  const read = () => {
    try { return boards.get(ref).nodes.find(one => one.id === node); }
    catch (error) {
      if (isPrologueError(error) && error.code === "TASKBOARD_NOT_FOUND") return;
      throw error;
    }
  };
  const step = read();
  const terminal = (one: TaskNode) => ["succeeded", "failed", "cancelled"].includes(one.state);
  if (!step || terminal(step)) return;
  const active = (one: TaskNode) => one.attempts.find(attempt => attempt.generation === one.generation &&
    (attempt.state === "dispatching" || attempt.state === "running"));
  const attempt = active(step);
  const replaced = () => {
    const other = read();
    return !other || terminal(other) || other.generation !== step.generation || active(other)?.id !== attempt?.id;
  };
  return async () => {
    if (replaced()) return;
    try {
      await boards.transition({ ref, nodeId: node, to: "cancelled", expectedVersion: boards.get(ref).version,
        scope: { node, generation: step.generation } });
    } catch (error) {
      if (isPrologueError(error) && ["TASKBOARD_CONFLICT", "TASKBOARD_STALE_GENERATION", "TASKBOARD_NOT_FOUND"].includes(error.code) && replaced()) return;
      throw error;
    }
    if (!attempt?.run || step.assignee?.kind !== "session" || attempt.session.id !== step.assignee.id) return;
    const child = subagents.linkForSession(attempt.session.id, attempt.run.id);
    if (child) await subagents.cancel(child.ref).catch(() => undefined);
  };
}
