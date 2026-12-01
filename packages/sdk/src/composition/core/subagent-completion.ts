import { mintRef, type ExactRef } from "../../kernel/core/index.js";
import {
  SubagentPlacement,
  assertReportIsBounded,
  finishedStep,
  passSteps,
  type SubagentHandle,
  type SubagentControls,
  type SubagentAuthority,
  type SubagentReport
} from "../../orchestration/core/index.js";
import { type Session } from "../../session/core/index.js";
import type { Runtime } from "./runtime.js";
import type { subagentDispatcher } from './subagent-dispatch.js';
import { subagentReportStateFromEvent } from "../../orchestration/core/index.js";
type DispatchDeps = Parameters<typeof subagentDispatcher>[0];

/** Both the initial dispatch and continuation use the same input owner and source attestation. */
export function childControls(started: Awaited<ReturnType<Runtime["startAgentRun"]>>, settled: Promise<SubagentReport>, authority?: () => SubagentAuthority,
  onInput?: (child: SubagentHandle, inputId: string) => Promise<void> | undefined): SubagentControls {
  return {
    settled, ...(authority === undefined ? {} : { authority }),
    cancel: () => started.run.cancel(),
    steer: (text, interrupt) => started.control.steer({ text, interrupt, source: "peer" }),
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
  let text = "";
  childRun.run.subscribe((event) => {
    if (event.type === "text-delta") {
      text += event.text;
    }
    const state = subagentReportStateFromEvent(event.type);
    if (state === undefined) {
      return;
    }
    subagents.leave();
    /*
     * 走到终态就叫一声。**完成、失败、被取消都算一次**——只在
     * 成功那一支叫的话，一个挂掉的子任务在钩子看来等于从没结束。
     */
    void deps.fireSubagent?.("end", childKey);
    const error =
      event.type === "failed" ? { code: event.error.code } : undefined;
    /*
     * 这个孩子的子树里还有结果未知的写（它自己的，或它派出的孩子的）：回报另带一个 `reconcileRequired`，它自己的收场原因
     * 照旧——父亲（和更上面的祖先）读到的不能是一句普通的「完成了」（OM-C15）。这只是收场那一刻的快照，挡住重做的是
     * 执行与派出时现查的那道门。
     */
    const uncertain = deps.registry.requiresReconciliation(child.ref.id);
    /**
     * **只回摘要。** 子对话原文、推理过程、大工具输出都不进
     * 父亲的消息——父亲的窗口不是子任务的日志。这里截断，
     * 而 `assertReportIsBounded` 是第二道。
     */
    const report = assertReportIsBounded(
      {
        sessionRef: child.ref,
        state,
        summary:
          text.trim().length > 0
            ? text
              .trim()
              .slice(0, summaryChars)
            : `the subagent ended as ${event.type} without saying anything`,
        // 已终态 Run 的事件账在 Session 那边，要细节按引用去读。
        refs: [],
        terminal: true,
        ...(error === undefined ? {} : { error }),
        ...(uncertain ? { reconcileRequired: true as const } : {}),
      },
      summaryChars,
    );
    /*
     * What the child leaves unfinished comes back before the parent hears it ended, so the parent reads its step
     * back as its own. A step the child finished stays as it reported it. It goes to whoever holds the
     * parent's step now (the dispatching session, unless that step has since changed hands).
     */
    void handBackStep({ boards: plan.boards, ref: plan.ref, step, above: plan.scope?.node, child: child.ref, parentSession, childKey, state,
      onHandback: input.onHandback }).catch(() => undefined).then(() => settleReport(report));
  });

}

/**
 * What a child's attempt leaves unfinished goes back to whoever holds the step above it now (the dispatching session, unless
 * that step has since changed hands); a step the child finished stays as it reported it. Dispatch and continuation share it.
 */
export function handBackStep(input: {
  readonly boards: Parameters<typeof passSteps>[0]["boards"]; readonly ref: ExactRef<"task-board">;
  readonly step: { readonly node: string; readonly generation: number }; readonly above: string | undefined;
  readonly child: ExactRef<"session">; readonly parentSession: ExactRef<"session">; readonly childKey: string; readonly state: string;
  readonly onHandback: (generation: number) => void;
}): Promise<void> {
  const { boards, ref, step, child, parentSession } = input;
  const owner = (() => {
    const holder = input.above === undefined ? undefined : boards.store.get(ref).nodes.find((one) => one.id === input.above)?.assignee;
    return holder?.kind === "session" ? mintRef("session", holder.id) : parentSession;
  })();
  return passSteps({
    boards,
    ref,
    ids: [step.node],
    scope: { node: step.node, generation: step.generation },
    to: () => owner,
    note: `subagent "${input.childKey}" ended (${input.state}) without finishing this step; it is back with the one that dispatched it`,
    mayPass: (node) => !finishedStep(node.state) && node.assignee?.kind === "session" && node.assignee.id === child.id,
    passed: (_id, _from, committed) => {
      if (owner.id === parentSession.id) input.onHandback(committed.generation);
    },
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
