/**
 * **模型边界**：下一次模型请求之前的安全点——等暂停结束、认取消、一次吃掉排队的转向、落地中途换模型。
 *
 * 轮次开头走这里；异步压缩结束之后、对方报窗口溢出压完之后也要再走一次——摘要在飞时请求的暂停或转向，不能等下一轮才看见。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import { isReceiptLine, TAKEN_BACK_RESULT, WITHDRAWN_OUTPUT, type ContextMemoryReference } from "../../context/core/index.js";
import { keyFor, type ModelTarget } from "../../model/core/index.js";
import { dispatchReceipt, filterRunHistory, leaveToLetters, openingToHistory, releasedNote, shownExcerpt, steerRecord, type AgentHistoryRecord } from "./compaction-history.js";
import type { AgentLoopInput } from "./loop-contract.js";
import { withoutLostTitles } from "./segmented-compaction.js";
import type { RepeatWatch } from "./repeat-notice.js";
import { sourceName } from "./thinking-carry.js";

export function switchedTarget(start: ModelTarget, next: ModelTarget): ModelTarget {
  const { credentialRef } = keyFor(next, start);
  return { protocol: next.protocol, endpoint: next.endpoint, model: next.model, ...(credentialRef && { credentialRef }) };
}

/** 造出模型边界那一步：回 `false` 表示该收尾了（已取消、已停止，或暂停期间被取消）。 */
export function createModelBoundary(parts: {
  readonly input: AgentLoopInput;
  readonly state: { currentTarget: ModelTarget };
  readonly history: AgentHistoryRecord[];
  readonly repeats: RepeatWatch;
}): () => Promise<boolean> {
  const { input, state, history, repeats } = parts;
  /**
   * 在模型边界等暂停结束。恢复为 true，取消/终态为 false。
   *
   * 取消走 Run 的 signal（`onCancelRequest`），不另加轮询。
   */
  const waitForResume = async (): Promise<boolean> => {
    if (input.guards.control.shouldStop() || input.run.isCancelled()) {
      return false;
    }
    if (!input.guards.control.shouldHaltAtBoundary()) {
      return true;
    }
    const signal = input.run.signal;
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      };
      const onAbort = (): void => finish(false);
      if (signal !== undefined) {
        signal.addEventListener("abort", onAbort);
        if (signal.aborted) {
          finish(false);
          return;
        }
      }
      if (input.run.isCancelled() || input.guards.control.shouldStop()) {
        finish(false);
        return;
      }
      void input.guards.control.waitAtBoundary().then(finish);
    });
  };
  const applyModelBoundary = async (): Promise<boolean> => {
    const filter = input.recipe.takeHistoryFilter?.();
    if (filter?.length) {
      filterRunHistory(history, filter);
      if (filter.includes("reminders")) repeats.noteNewInstruction();
    }
    await input.run.flushProgress?.();
    for (;;) {
      await input.guards.control.waitForSteers();
      if (input.guards.control.shouldStop() || input.run.isCancelled()) {
        return false;
      }
      if (input.guards.control.shouldHaltAtBoundary()) {
        const continued = await waitForResume();
        if (!continued || input.guards.control.shouldStop() || input.run.isCancelled()) {
          return false;
        }
        continue;
      }
      history.push(...openingToHistory(input.recipe.takeMemory?.() ?? [], { assignAnchor: false }));
      const injected = await input.recipe.receiveInjections?.() ?? [];
      leaveToLetters(history, injected);
      history.push(...openingToHistory(injected, { assignAnchor: false }));
      await input.guards.control.waitForSteers();
      if (input.guards.control.shouldStop() || input.run.isCancelled()) return false;
      if (input.guards.control.shouldHaltAtBoundary()) continue;
      for (let steer = input.guards.control.takeSteerInput(); steer !== undefined; ) {
        history.push(steerRecord(steer.text, steer.source));
        // 人给了新指示：重复提醒从头数。
        repeats.noteNewInstruction();
        steer = input.guards.control.takeSteerInput();
      }
      const switched = input.guards.control.takeModelSwitch();
      if (switched !== undefined) {
        input.run.emit({
          type: "model-switched",
          from: { protocol: state.currentTarget.protocol, model: state.currentTarget.model },
          to: { protocol: switched.protocol, model: switched.model },
        });
        // 换过去的目标没给钥匙：同一个来源才沿用开始时那把（C-02，见 `keyFor`）。
        state.currentTarget = switchedTarget(input.recipe.start, switched);
      }
      // Clear interrupt BEFORE final flushProgress so an interrupt/steer/pause arriving during flush is preserved.
      input.guards.control.clearInterrupt();
      await input.run.flushProgress?.();
      if (input.run.isCancelled() || input.guards.control.shouldStop()) {
        return false;
      }
      if (
        input.guards.control.shouldHaltAtBoundary() ||
        input.guards.control.queuedSteers > 0 ||
        input.guards.control.shouldInterrupt()
      ) {
        continue;
      }
      return true;
    }
  };


  return applyModelBoundary;
}

export type ObservationScope = {
  readonly work: Pick<AgentLoopInput["work"], "canUseObservation" | "canReadObservation">;
  readonly run: Pick<AgentLoopInput["run"], "now">;
};
export function observationLoss(input: ObservationScope, record: AgentHistoryRecord, wallTimeMs: number) {
  if ((record.skillAccess && !record.skillAccess()) ||
      (input.work.canUseObservation && record.observationIds?.some(id => !input.work.canUseObservation!(id, wallTimeMs)))) {
    return "content";
  }
  if (record.resourceRef && input.work.canReadObservation && !input.work.canReadObservation(record.resourceRef.id, wallTimeMs)) {
    return "reference";
  }
  return undefined;
}

/** Reuse the page reader's current scope and bindings. No new access or page read. */
export async function refreshObservations(input: ObservationScope, history: AgentHistoryRecord[]): Promise<boolean> {
  if (!history.some(record => record.skillAccess || record.resourceRef || record.observationIds)) return false;
  const { wallTimeMs } = await input.run.now();
  let changed = false;
  let kept = 0;
  for (const record of history) {
    const lost = observationLoss(input, record, wallTimeMs);
    if (!lost) {
      history[kept++] = record;
      continue;
    }
    changed = true;
    // A summary goes with what it was made from. The stretch it stood for is gone too, and is said to be.
    if (record.snapshot) {
      // The page stood for no rows, and a list of titles only loses the ones that were made from it. A stretch is written again, from
      // its records and without what was withdrawn, before the next request goes out (`isTorn`).
      const { kind } = record.snapshot.part, titles = withoutLostTitles(record, id => input.work.canUseObservation?.(id, wallTimeMs) !== false);
      if (kind !== "page") history[kept++] = titles ?? releasedNote(record.place, kind === "segment");
      continue;
    }
    if (record.told) continue;
    // An independent skill declaration has no paired call on the wire. Removing it leaves the user's task intact.
    if (record.skillAccess && record.kind === "text" && !record.toolRound && !record.attachHere) continue;
    const { resourceRef: _gone, ...standing } = record;
    if (lost === "content") {
      const { skillAccess: _access, observationIds: _sources, origin: _origin, ...rest } = standing;
      const { reminderStart: _offset, [dispatchReceipt]: _receipt, [shownExcerpt]: _excerpt, receipt: _line, receiptWithdrawn: receipt, ...withdrawn } = rest;
      // The call did what it did, and its step stays one step. Only what it read is gone, from the line that step would leave too.
      const takenBack = _sources?.some(id => sourceName.isResource(id) && !input.work.canUseObservation!(id, wallTimeMs));
      history[kept++] = { ...withdrawn, ...(receipt !== undefined && { receipt }),
        text: receipt !== undefined && isReceiptLine(record) ? receipt : takenBack ? TAKEN_BACK_RESULT : WITHDRAWN_OUTPUT };
    } else {
      // Without its stored whole, what was given of it stays word for word, and goes on naming what it came from.
      history[kept++] = standing;
    }
  }
  history.length = kept;
  return changed;
}

/** Remove only SDK-associated history, after the Memory owner checks current permission. Returns true if any entry was removed. */
export async function refreshMemoryHistory(input: AgentLoopInput, history: AgentHistoryRecord[]): Promise<boolean> {
  if (input.guards.refreshMemory === undefined || !history.some((one) => one.memory !== undefined)) return false;
  const signal = input.run.signal;
  if (signal?.aborted || input.run.isCancelled()) throw createPrologueError("CANCELLED", "Memory context preparation was cancelled.");
  let cancel!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    cancel = () => reject(createPrologueError("CANCELLED", "Memory context preparation was cancelled."));
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted || input.run.isCancelled()) cancel();
  });
  cancelled.catch(() => undefined);
  let invalid: readonly ContextMemoryReference[];
  try {
    const refresh = Promise.resolve().then(() =>
      input.guards.refreshMemory!(history.map((one) => ({ text: one.text,
        ...(one.memory === undefined ? {} : { memory: one.memory }) })), signal),
    );
    refresh.catch(() => undefined);
    invalid = await Promise.race([refresh, cancelled]);
  } finally { signal?.removeEventListener("abort", cancel); }
  if (signal?.aborted || input.run.isCancelled()) throw createPrologueError("CANCELLED", "Memory context preparation was cancelled.");
  if (invalid.length === 0) return false;
  const matches = (one: ContextMemoryReference) => invalid.some((old) => old.receiptId === one.receiptId && old.ref.id === one.ref.id && old.version === one.version);
  let changed = false;
  const kept = history.flatMap((one) => {
    if (one.memory === undefined || !one.memory.sources.some(matches)) return [one];
    changed = true;
    return one.snapshot ? [releasedNote(one.place)] : [];
  });
  history.splice(0, history.length, ...kept);
  input.run.emit({ type: "memory-recalled", method: "recall", segmentation: "given", injected: [], omitted: [],
    unavailable: [...new Set(invalid.map((one) => one.ref.id))] });
  return changed;
}
