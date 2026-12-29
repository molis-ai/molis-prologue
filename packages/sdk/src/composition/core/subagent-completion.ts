import type { ExactRef } from "../../kernel/core/index.js";
import {
  SubagentPlacement,
  attemptReport,
  handBackStep,
  type SubagentHandle,
  type SubagentControls,
  type SubagentAuthority,
  type SubagentReport
} from "../../orchestration/core/index.js";
import { type Session } from "../../session/core/index.js";
import type { Runtime } from "./runtime.js";
import type { subagentDispatcher } from './subagent-dispatch.js';
type DispatchDeps = Parameters<typeof subagentDispatcher>[0];

/** Both the initial dispatch and continuation use the same input owner and source attestation. */
export function childControls(started: Awaited<ReturnType<Runtime["startAgentRun"]>>, settled: Promise<SubagentReport>, authority?: () => SubagentAuthority,
  onInput?: (child: SubagentHandle, inputId: string) => Promise<void> | undefined): SubagentControls {
  return {
    settled, ...(authority === undefined ? {} : { authority }),
    cancel: () => started.run.cancel(),
    steer: async (text, interrupt) => { await started.control.steer({ text, interrupt, source: "peer" }); },
    send: async (message, child) => {
      const receipt = await started.control.steer({ ...message, source: message.original === undefined ? "person" : "app" });
      await onInput?.(child, receipt.steerId);
      return { inputId: receipt.steerId, replayed: receipt.replayed };
    },
  };
}
/** Single terminal subscription: bounded report, uncertainty, step handback and settlement. */
export function attachChildReport(input: {
  readonly child: Session; readonly childRun: Awaited<ReturnType<Runtime['startAgentRun']>>; readonly parentSession: ExactRef<'session'>;
  readonly plan: ReturnType<SubagentPlacement['planStep']>; readonly step: { node: string; generation: number };
  readonly summaryChars: number; readonly childKey: string; readonly settleReport: (report: SubagentReport) => void;
  readonly onHandback: (generation: number) => void;
  readonly deps: Pick<DispatchDeps, 'subagents' | 'registry' | 'fireSubagent'>;
}): void {
  const { child, childRun, parentSession, plan, step, summaryChars, childKey, settleReport, deps } = input;
  const { subagents } = deps;
  const summary = attemptReport(child.ref, summaryChars, () => deps.registry.requiresReconciliation(child.ref.id));
  childRun.run.subscribe((event) => {
    const report = summary.observe(event);
    if (!report) return;
    const { state } = report;
    subagents.leave();
    /*
     * 走到终态就叫一声。**完成、失败、被取消都算一次**——只在
     * 成功那一支叫的话，一个挂掉的子任务在钩子看来等于从没结束。
     */
    void deps.fireSubagent?.("end", childKey);
    /*
     * What the child leaves unfinished comes back before the parent hears it ended, so the parent reads its step
     * back as its own. A step the child finished stays as it reported it. It goes to whoever holds the
     * parent's step now (the dispatching session, unless that step has since changed hands).
     */
    deps.registry.trackSettlement(handBackStep({ boards: plan.boards, ref: plan.ref, step, above: plan.scope?.node, child: child.ref, parentSession, outcome: { childKey, state },
      onHandback: input.onHandback }).catch(() => undefined).then(() => settleReport(report)));
  });

}

/** Announce only after durable registration; terminal notification reads the same registry settlement. */
export function announceChild(input: {
  readonly handle: SubagentHandle; readonly settled: Promise<SubagentReport>; readonly characterRef: ExactRef<'character'> | undefined;
  readonly deps: Pick<DispatchDeps, 'registry' | 'emitToRun' | 'onChildSettled'>;
}): void {
  const { handle, settled, characterRef, deps } = input;
  const { registry } = deps;
  deps.emitToRun?.({
    type: "subagent-started",
    ref: handle.ref,
    key: handle.key,
    session: handle.session,
    run: handle.run,
    parentSession: handle.parentSession,
    parentRun: handle.parentRun,
    ...(characterRef === undefined
      ? {}
      : { character: characterRef.id }),
    ...(handle.workspace === undefined ? {} : { workspace: handle.workspace.id }),
  });
  void (registry.settledOf(handle.ref) ?? settled).then(
    (report) => {
      deps.emitToRun?.({
        type: "subagent-ended",
        ref: handle.ref,
        state: report.state,
        session: handle.session,
        run: handle.run,
        parentSession: handle.parentSession,
        parentRun: handle.parentRun,
        ...(handle.workspace === undefined ? {} : { workspace: handle.workspace.id }),
      });
      // 结果自己回到父亲手上。**读登记表上那一份把手**——让出的标记在它上面。
      deps.onChildSettled?.(handle, report);
    },
    () => undefined,
  );
}
