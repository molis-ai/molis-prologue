import type { EnvelopeAttachment } from "../../delivery/core/index.js";
import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { describeWait, type WaitRegistry } from "./waits.js";
import { MAX_DISPATCH_REFUSAL_CODE_CHARS, MAX_DISPATCH_REFUSAL_NOTE_CHARS, type CollaborationHost, type ContinuationStartAnswer } from "./collaboration-host.js";
import { boundedNote } from "./taskboard-contract.js";
import type { Continuation, RunBinding, RunBoard, TaskNode } from "./taskboard.js";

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
 *   记在这里，等那个会话没有跑了（`sessionIdle`）再走一次。只在内存里：重开之后 `resume` 本来就把每条 `eligible` 的走一遍。
 *
 * Runtime 不带自己的「第二种」起跑实现：新跑只由 App 起。
 */
export interface ContinuationDriver {
  /** 一跑绑到步骤上开起来了：它能在下一个模型边界接住这一步等待的结果。 */
  enter(input: { readonly run: ExactRef<"run">; readonly session: ExactRef<"session">; readonly binding: RunBinding; readonly cancel: () => Promise<void> }): void;
  /** 这一跑此刻接住的（确定性提醒那一栏，同步）。接住的接续在后台记 `started`。 */
  take(run: string): readonly string[];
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
    Promise<{ readonly revision: number; readonly own: boolean } | undefined>;
  /** 开跑成功：记 `started`。接续在这期间作废了（交接、取消），这一跑立刻取消，不绑定。 */
  beginAtStart(input: { readonly binding: RunBinding; readonly revision: number; readonly run: ExactRef<"run">; readonly cancel: () => Promise<void> }): Promise<void>;
  /** 开跑没成：回 `eligible`。 */
  abandonAtStart(input: { readonly binding: Pick<RunBinding, "board" | "node">; readonly revision: number }): Promise<void>;
  /**
   * 重开时（只动图）：`claimed{start}` 按开跑记录（这一步上请求键开的那次尝试）——绑了 Run 就补成 `started`，没有就回
   * `eligible`；`claimed{deliver}` 的那一跑已经不在了，回 `eligible`。不另造键、不重起。
   */
  recover(): Promise<void>;
  /** 句柄交出去之后：每条 `eligible` 的接续往前走一次（重开之后，或没有人在的时候满足的）。 */
  resume(): Promise<void>;
  /** 这个会话没有跑在跑、也没有正在开的了：为它先放着的接续再走一次。 */
  sessionIdle(session: string): Promise<void>;
}

interface Live {
  readonly run: ExactRef<"run">;
  readonly session: ExactRef<"session">;
  readonly binding: RunBinding;
  readonly cancel: () => Promise<void>;
  /** 占成 `deliver`、还没被它吃下的：占用之后那条接续的 revision 与要交的话。 */
  readonly queue: { readonly board: string; readonly node: string; readonly revision: number; readonly text: string }[];
}

export function createContinuationDriver(deps: {
  readonly boards: RunBoard;
  /** The target session takes a new turn now (active, not archived or gone); the check it returns fails once that changes. */
  readonly authorizeSession?: (ref: ExactRef<"session">) => Promise<() => void>;
  readonly waits: Pick<WaitRegistry, "get">;
  /** 起跑前置：把材料提交给下一轮，同键只放一次；失败原样阻止接续，不能当成缺省材料继续。 */
  readonly material: (session: ExactRef<"session">, key: string, text: string, from?: ExactRef<"session">, attachments?: readonly EnvelopeAttachment[]) => Promise<void>;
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
  const deferred = new Map<string, { readonly board: string; readonly node: string; readonly session: string }>();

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
  const materialOnce = (continuation: Continuation): Promise<void> => {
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
      await deps.material(continuation.target.session, `continuation:${continuation.requestKey}`, materialOf(continuation));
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

  const pushOnce = async (board: string, node: string): Promise<void> => {
    const step = stepOf(board, node);
    const continuation = step?.continuation;
    if (step === undefined || continuation === undefined || continuation.state !== "eligible") return;
    const ref = mintRef("task-board", board);
    const current = await deps.authorizeSession?.(continuation.target.session) ?? (() => undefined);
    current();
    const text = materialOf(continuation);
    const running = [...live.values()].find((one) => one.binding.board === board && one.binding.node === node &&
      one.binding.generation === step.generation && one.session.id === continuation.target.session.id);
    if (running !== undefined) {
      try {
        await boards.claimContinuation({ ref, nodeId: node, revision: continuation.revision, claim: { mode: "deliver", run: running.run } });
      } catch (error) {
        if (conflict(error)) return;
        throw error;
      }
      current();
      // Ended meanwhile: it will not take it; back to eligible, and on without it.
      if (!live.has(running.run.id)) {
        await boards.releaseContinuation({ ref, nodeId: node, revision: continuation.revision + 1, to: "eligible" });
        await pushOnce(board, node);
        return;
      }
      running.queue.push({ board, node, revision: continuation.revision + 1, text });
      return;
    }
    // No run of the step is alive: what the waited-on steps' subagents reported, then the wait's word, go into the session's
    // next turn first, whoever starts that turn.
    await materialOnce(continuation);
    current();
    if (!continuation.auto || deferred.has(continuation.requestKey)) return;
    if (deps.sessionBusy?.(continuation.target.session.id) === true) {
      deferred.set(continuation.requestKey, { board, node, session: continuation.target.session.id });
      return;
    }
    await startWithHost({ boards, host: deps.host, live, deferred, stepOf, onFailure: deps.onFailure }, board, node, step, continuation, current);
  };

  const driver: ContinuationDriver = {
    enter({ run, session, binding, cancel }) {
      live.set(run.id, { run, session, binding, cancel, queue: [] });
    },

    take(run) {
      const held = live.get(run);
      if (held === undefined || held.queue.length < 1) return [];
      const taken = held.queue.splice(0, held.queue.length);
      for (const one of taken) {
        void boards.beginContinuation({ ref: mintRef("task-board", one.board), nodeId: one.node, revision: one.revision, run: held.run })
          .catch((error: unknown) => deps.onFailure("continuation-begin", error));
      }
      return taken.map((one) => one.text);
    },

    async leave(run) {
      const held = live.get(run);
      live.delete(run);
      if (held === undefined) return;
      for (const one of held.queue) {
        await boards.releaseContinuation({ ref: mintRef("task-board", one.board), nodeId: one.node, revision: one.revision, to: "eligible" })
          .catch((error: unknown) => { if (!conflict(error)) deps.onFailure("continuation-release", error); });
      }
      await driver.push(held.binding.board, held.binding.node).catch((error: unknown) => deps.onFailure("continuation-push", error));
    },

    // A run ending and the board's event may both push a step: the claim's revision lets one through, and what the wait
    // brought is put in once.
    push(board, node) {
      return ready ? pushOnce(board, node) : Promise.resolve();
    },

    async claimAtStart({ binding, key, session }) {
      const step = stepOf(binding.board, binding.node);
      const continuation = step?.continuation;
      if (continuation === undefined || continuation.requestKey !== key) return undefined;
      deferred.delete(key);
      if (continuation.target.session.id !== session.id && (continuation.state === "claimed" || continuation.state === "eligible")) {
        throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT", `"${binding.node}"'s continuation goes on in session ${continuation.target.session.id}, not this one.`);
      }
      if (continuation.state === "claimed" && continuation.claim?.mode === "start") {
        await materialOnce(continuation);
        return { revision: continuation.revision, own: false };
      }
      if (continuation.state === "eligible") {
        await boards.claimContinuation({ ref: mintRef("task-board", binding.board), nodeId: binding.node, revision: continuation.revision, claim: { mode: "start" } });
        await materialOnce(continuation);
        return { revision: continuation.revision + 1, own: true };
      }
      throw createPrologueError("TASKBOARD_CONTINUATION_CONFLICT",
        `"${binding.node}"'s continuation is ${continuation.state}; a run under its request key starts only while it is eligible or claimed to start.`);
    },

    async beginAtStart({ binding, revision, run, cancel }) {
      try {
        await boards.beginContinuation({ ref: mintRef("task-board", binding.board), nodeId: binding.node, revision, run });
      } catch (error) {
        if (!conflict(error)) throw error;
        // Handed over or cancelled while the run was starting: this run is not the step's continuation any more.
        await cancel().catch(() => undefined);
      }
    },

    async abandonAtStart({ binding, revision }) {
      await boards.releaseContinuation({ ref: mintRef("task-board", binding.board), nodeId: binding.node, revision, to: "eligible" })
        .catch((error: unknown) => { if (!conflict(error)) throw error; });
    },

    async recover() {
      for (const ref of boards.refs()) {
        for (const node of boards.get(ref).nodes) {
          const continuation = node.continuation;
          if (continuation?.state !== "claimed") continue;
          const started = continuation.claim?.mode === "start"
            ? node.attempts.find((one) => one.requestKey === `start:${continuation.requestKey}` && one.run !== undefined)?.run
            : undefined;
          if (started !== undefined) await boards.beginContinuation({ ref, nodeId: node.id, revision: continuation.revision, run: started });
          else await boards.releaseContinuation({ ref, nodeId: node.id, revision: continuation.revision, to: "eligible" });
        }
      }
    },

    async sessionIdle(session) {
      for (const [key, one] of [...deferred]) {
        if (one.session !== session) continue;
        deferred.delete(key);
        await driver.push(one.board, one.node).catch((error: unknown) => deps.onFailure("continuation-push", error));
      }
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
const codeOf = (error: unknown): string | undefined => (isPrologueError(error) ? error.code : undefined);

interface StartContext {
  readonly boards: RunBoard;
  readonly host: CollaborationHost | undefined;
  readonly live: ReadonlyMap<string, Live>;
  readonly deferred: Map<string, { readonly board: string; readonly node: string; readonly session: string }>;
  readonly stepOf: (board: string, node: string) => TaskNode | undefined;
  readonly onFailure: (what: string, error: unknown) => void;
}

/** Ask the App to start a continuation that is eligible, claimed to start first; its answer decides where it goes. */
async function startWithHost(at: StartContext, board: string, node: string, step: TaskNode, continuation: Continuation, assertCurrent: () => void): Promise<void> {
  const { boards, live, deferred, stepOf } = at;
  assertCurrent();
  const ref = mintRef("task-board", board);
  const host = at.host;
  if (host?.startContinuation === undefined) return;
  let claimed: Continuation;
  try {
    const after = await boards.claimContinuation({ ref, nodeId: node, revision: continuation.revision, claim: { mode: "start" } });
    claimed = after.nodes.find((one) => one.id === node)?.continuation as Continuation;
  } catch (error) {
    if (conflict(error)) return;
    throw error;
  }
  // The session's authority changed after the claim (archived, restored, purged): the claim is not left held — before the App
  // is asked it goes back to eligible (as the restart recovery gives back a claim no run took up), after it the App's answer
  // still decides where it goes; then the push fails as one that met the change before the claim does.
  try { assertCurrent(); } catch (error) {
    // A give-back that fails is told as its own failure; the push still fails for the change that stopped it.
    await boards.releaseContinuation({ ref, nodeId: node, revision: claimed.revision, to: "eligible" })
      .catch((release: unknown) => { if (!conflict(release)) at.onFailure("continuation-release", release); });
    throw error;
  }
  const answer = await host.startContinuation({ continuation: claimed, scope: { board, node, generation: step.generation } })
    .then(readAnswer, (error: unknown): ContinuationStartAnswer => (BUSY.has(codeOf(error)) ? { later: { code: codeOf(error) as string } } : { refused: { code: "HOST_FAILED" } }));
  let stale: { error: unknown } | undefined;
  try { assertCurrent(); } catch (error) { stale = { error }; }
  const now = stepOf(board, node);
  const current = now?.continuation;
  if ("later" in answer) {
    // Not now: back to eligible without asking again until the session is free; the App may start it under the key itself.
    if (current?.state === "claimed" && current.revision === claimed.revision) {
      deferred.set(claimed.requestKey, { board, node, session: claimed.target.session.id });
      await boards.releaseContinuation({ ref, nodeId: node, revision: claimed.revision, to: "eligible" })
        .catch((error: unknown) => { deferred.delete(claimed.requestKey); if (!conflict(error)) throw error; });
    }
    if (stale !== undefined) throw stale.error;
    return;
  }
  if ("refused" in answer) {
    if (current?.state === "claimed" && current.revision === claimed.revision) {
      await boards.releaseContinuation({ ref, nodeId: node, revision: claimed.revision, to: "blocked", reason: answer.refused })
        .catch((error: unknown) => { if (!conflict(error)) throw error; });
    }
    if (stale !== undefined) throw stale.error;
    return;
  }
  // The App started a run: it is the step's continuation whatever the session did meanwhile (the board does not follow the
  // session's lifecycle), so it is bound or, gone meanwhile, cancelled as below; then a stale session still fails the push.
  // The App started it under the request key: the start already took the continuation up. Otherwise bind it here, while
  // it is still this claim and the step's authority has not changed; a continuation gone meanwhile cancels the run.
  if (current?.state === "started" && current.run?.id === answer.run.id) {
    if (stale !== undefined) throw stale.error;
    return;
  }
  if (current?.state === "claimed" && current.revision === claimed.revision && now?.generation === step.generation) {
    await boards.beginContinuation({ ref, nodeId: node, revision: claimed.revision, run: answer.run });
    if (stale !== undefined) throw stale.error;
    return;
  }
  const running = live.get(answer.run.id);
  if (running !== undefined) await running.cancel().catch(() => undefined);
  else at.onFailure("continuation-start", createPrologueError("TASKBOARD_CONTINUATION_CONFLICT",
    `The App started run ${answer.run.id} for a continuation that is no longer waiting for it, and the run is not one this Runtime can stop.`));
  if (stale !== undefined) throw stale.error;
}

/**
 * App 的答复按规矩读；认不出是哪一种按拒绝算（`HOST_FAILED`）。原因码是标识，原样收、不合规（不是 1–64 字的字符串）就
 * 认不出；说明是给人看的，超长截断、不是字符串就丢掉，都不改判（113-7 `OM-O11`，与 `readDispatchVerdict` 同一口径）。
 */
function readAnswer(answer: unknown): ContinuationStartAnswer {
  type Reason = { code?: unknown; note?: unknown };
  const one = answer as { run?: { kind?: unknown; id?: unknown }; refused?: Reason; later?: Reason } | undefined;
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
  const later = reason(one?.later);
  if (later !== undefined) return { later };
  return { refused: { code: "HOST_FAILED" } };
}
