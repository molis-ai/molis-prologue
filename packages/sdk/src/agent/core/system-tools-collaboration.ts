/**
 * 系统工具的一族：**多个执行单元之间怎么协作**——派子任务、等子任务、转向，会话编排
 * （session-*）和任务板（board-*）。
 *
 * 从 `createSystemToolRunner` 的分派里拆出来，函数体原样搬过来，没有改行为。
 */

import { awaitWhileActive, createPrologueError, errorFromUnknown, mintRef } from "../../kernel/core/index.js";
import {
  describeWait,
  generatedWaitReason,
  type JsonValue,
  type WaitCondition,
  describeAssignee,
  describeSubagentReport,
  type BoardAssignee,
  type FailurePolicy,
  type NodeProposal,
  type NodeReport,
  type NodeState,
  type RunBinding,
  type SubagentReport,
  type TaskNode,
} from "../../orchestration/core/index.js";
import type { InputPointer } from "../../model/core/index.js";
import { boundedWait, mergeAbort, type ToolCall, type ToolContext } from "./system-tools-context.js";
import { parsePattern } from "../../kernel/core/index.js";

/** Model planning may omit this field. Opening new work and direct App proposals still require an explicit policy. */
function failurePolicy(value: unknown, fallback?: FailurePolicy): FailurePolicy {
  if (value === undefined && fallback) return fallback;
  if (
    value === "fail-dependents" ||
    value === "cancel-dependents" ||
    value === "block-for-human"
  ) {
    return value;
  }
  throw createPrologueError(
    "TOOL_ARGUMENTS_INVALID",
    '"onFailure" must be "fail-dependents", "cancel-dependents" or "block-for-human".',
  );
}

/**
 * `not-started` 只可筛选。回报 ready 仅用于解除既有 blocked，下面再核对原节点。
 */
function nodeState(value: string, reporting: boolean): NodeState {
  const movable: readonly NodeState[] = [
    "ready",
    "running",
    "succeeded",
    "failed",
    "blocked",
    "cancelled",
  ];
  const askable: readonly NodeState[] = [...movable, "not-started", "ready", "waiting", "needs-reconciliation"];
  const allowed = reporting ? movable : askable;
  if ((allowed as readonly string[]).includes(value)) {
    return value as NodeState;
  }
  throw createPrologueError(
    "TOOL_ARGUMENTS_INVALID",
    `"state" must be one of ${allowed.join(", ")}.`,
  );
}

/** The step id a subagent is asked to take on, as the model wrote it. Shape only; the board checks the rest. */
function subagentNode(value: unknown): string {
  if (typeof value !== "string" || value.length < 1) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"node" is the id of a ready step under yours.');
  }
  return value;
}

/**
 * 这一跑持着一步才往下走。没持就是 `TASKBOARD_NOT_BOUND`：零派出、零改图。
 * （和协作口没装配的 `TOOL_UNAVAILABLE` 是两回事：那是这台 Runtime 没有协作，这是这一跑没持步骤。）
 */
function requireBound(tool: ToolContext, what: string): RunBinding {
  const bound = tool.input.collaboration?.();
  if (bound === undefined) {
    throw createPrologueError(
      "TASKBOARD_NOT_BOUND",
      tool.input.boundBoard === undefined
        ? `${what} needs a run bound to a task board; this run is not bound to one, so nothing was done.`
        : `${what} needs a step this run holds; it holds none (take one up with board-open), so nothing was done.`,
    );
  }
  return bound;
}

/** 这一跑绑在一张板上才往下走（不必持着步骤）。没绑就是 `TASKBOARD_NOT_BOUND`。 */
function requireBoard(tool: ToolContext, what: string): string {
  // A run holding a step is bound to that step's board.
  const board = tool.input.boundBoard ?? tool.input.collaboration?.()?.board;
  if (board === undefined) {
    throw createPrologueError("TASKBOARD_NOT_BOUND", `${what} needs a run bound to a task board; this run is not bound to one, so nothing was done.`);
  }
  return board;
}

/**
 * 一个节点讲给模型听。
 *
 * 不点名时只有身份、状态、负责人和标题，加一句「有几条进展」——一次
 * 把两百个节点的进展全念出来会把上下文撑满，而**读的一方自己决定要
 * 多少**：想看就点名读那一个。
 */
function describeNode(
  node: TaskNode,
  detailed: boolean,
  named?: (assignee: BoardAssignee) => string,
): string {
  // A role reads as its reference, as it always has; sessions and people say which they are.
  const name = (assignee: BoardAssignee): string =>
    named?.(assignee) ?? (assignee.kind === "character" ? assignee.id : describeAssignee(assignee));
  const who = (report: NodeReport): string =>
    report.handover !== undefined
      ? `handed from ${report.handover.from === undefined ? "no one" : name(report.handover.from)} to ${
          report.handover.to === undefined ? "no one" : name(report.handover.to)
        }`
      : report.human !== undefined
        ? name(report.human)
        : report.by !== undefined
          ? report.by.id
          : report.session !== undefined
            ? name(report.session)
            : "unattributed";
  const head = [
    `${node.id} [${node.state}${node.abandoned === undefined ? "" : ", put down"}]`,
    node.title,
    node.assignee === undefined ? "unowned" : `owner ${name(node.assignee)}`,
    node.parent === undefined ? undefined : `under ${node.parent}`,
    node.dependsOn.length < 1 ? undefined : `waits on ${node.dependsOn.join(", ")}`,
  ]
    .filter((one): one is string => one !== undefined)
    .join(" — ");
  if (!detailed) {
    return node.reports.length < 1 ? head : `${head} — ${String(node.reports.length)} note(s)`;
  }
  const down = node.abandoned;
  const putDown = down === undefined ? [] : [
    `  put down by ${down.app === true ? "the app" : down.session === undefined ? "unattributed" : name(down.session)} at ${new Date(down.atMs).toISOString()}: ${down.note}`,
  ];
  if (node.reports.length < 1) {
    return [head, ...putDown, "  (no progress reported yet)"].join("\n");
  }
  return [
    head,
    ...putDown,
    ...node.reports.map((report) => `  · ${who(report)}: ${report.note}`),
  ].join("\n");
}

/** Parse and validate `dispatch-subagent` arguments into the narrow request payload. */
function parseDispatchRequest(
  args: ToolCall["args"],
  tool: Pick<ToolContext, "text" | "exactCharacter">,
): Parameters<NonNullable<ToolContext["input"]["dispatchSubagent"]>>[0] {
  // 不给名单就承接这一跑授权的全部工具；给了就只收窄到这几样（多要的不给，永远不比父亲宽）。
  if (args.tools !== undefined && !Array.isArray(args.tools)) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"tools" is a list of tool names; omit it to keep all of this run\'s tools.');
  }
  const network = args.network;
  if (network !== undefined && (typeof network !== "object" || network === null || Array.isArray(network))) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"network" is an object such as { "web": false }.');
  }
  const off = network as { readonly model?: unknown; readonly web?: unknown } | undefined;
  if (args.cacheSafeFork !== undefined && typeof args.cacheSafeFork !== "boolean") {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"cacheSafeFork" must be a boolean.');
  }
  return {
    idempotencyKey: tool.text(args.idempotencyKey, "idempotencyKey"),
    instruction: tool.text(args.instruction, "instruction"),
    ...(Array.isArray(args.tools) ? { tools: (args.tools as unknown[]).map((name) => String(name)) } : {}),
    // 出网只能关：父亲没开的这里开不了（求交在派出那一侧）。
    ...(off === undefined || (off.model !== false && off.web !== false) ? {} : {
      network: { ...(off.model === false ? { model: false } : {}), ...(off.web === false ? { web: false } : {}) },
    }),
    // 让出隐含后台：让出的父亲不站着等。
    background: args.background === true || args.yield === true,
    // 点名的角色在这儿从字符串变成精确版本引用（不按名字取最新）。
    ...(args.character === undefined ? {} : { characterRef: tool.exactCharacter(tool.text(args.character, "character")) }),
    ...(typeof args.maxToolCalls === "number" ? { maxToolCalls: args.maxToolCalls } : {}),
    ...(typeof args.maxTurns === "number" ? { maxTurns: args.maxTurns } : {}),
    ...(typeof args.workspace === "string" ? { workspace: args.workspace } : {}),
    ...(args.node === undefined ? {} : { node: subagentNode(args.node) }),
    ...(args.cacheSafeFork === true ? { cacheSafeFork: true as const } : {}),
  };
}

/** A report whose tree holds a write nobody knows the end of says so beside its text, not only in it. */
type Reported = string | { readonly text: string; readonly unknownOutcome: true };
const reported = (text: string, unknown: boolean): Reported => unknown ? { text, unknownOutcome: true } : text;

/** 这一族的执行体。 */
export function collaborationTools(tool: ToolContext) {
  const { input, text, exactCharacter } = tool;

  return {
    async dispatchSubagent({ args, afterDispatch, abort, signal }: ToolCall): Promise<Reported> {
      if (input.dispatchSubagent === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "dispatch-subagent" tool has no executor wired on this Runtime.',
        );
      }
      // Bound to a board is enough: holding no step, the child's step goes on the board's top level.
      requireBoard(tool, "Dispatching a subagent");
      // Yielding hangs a wait on this run's step: only a top-level run bound to a step has one to hang it on.
      if (args.yield === true && (input.waits === undefined || !input.waits.canPark)) {
        throw createPrologueError("TOOL_ARGUMENTS_INVALID",
          'Only a top-level run bound to a step yields; dispatch with "background" and collect the result with await-subagents.');
      }
      const dispatched = await input.dispatchSubagent(parseDispatchRequest(args, tool), afterDispatch !== undefined);
      /*
       * 说得出这活是谁干的。**派了三个角色出去就得分得清**——只说
       * 「一个子 Agent 完成了」的话，父亲手上三份摘要长得一样。
       */
      const who =
        dispatched.handle.character === undefined
          ? "subagent"
          : `subagent ${dispatched.handle.character.id}`;
      const workspaceId = dispatched.handle.workspace?.id;
      const where = workspaceId === undefined ? "" : ` workspace ${workspaceId}`;
      /*
       * 回给模型的**只有摘要和引用**（`describeSubagentReport`：终态、摘要、可续跑引用），
       * 外加一句「这是有界摘要」——完整回报按引用分页去读。
       */
      const summarize = (report: SubagentReport): Reported =>
        reported([
          describeSubagentReport(dispatched.handle, report),
          `[bounded summary, not the full report; read the original final assistant result with await-subagents refs=["${dispatched.handle.ref.id}"] mode="all" timeoutMs=0 reportOffset=0]`,
        ].join("\n"), report.reconcileRequired === true);
      if (dispatched.collect !== undefined && afterDispatch !== undefined) {
        const collect = dispatched.collect;
        afterDispatch(async () => summarize(await collect()));
      }
      if (dispatched.report === undefined) {
        const progress = dispatched.handle.queued ? "queued for capacity and has not started" : "running";
        /*
         * 丢到后台了。**回的是把手，不是结果**——把一个还没发生的
         * 结果说成「已完成」，父亲会照着它往下干。
         */
        if (args.yield === true && input.waits !== undefined && dispatched.step !== undefined) {
          /*
           * Yield: this step waits on the child's step (ended either way: a failure is this step's to deal with), and the
           * run ends after this batch. A question or an ending wakes this step's continuation — the Runtime starts
           * nothing itself (docs/slices/taskboard-collaboration.md, 接续).
           */
          const instruction = text(args.instruction, "instruction");
          let waited;
          try {
            waited = await input.waits.arm({
              on: [{ kind: "node", board: dispatched.step.board, node: dispatched.step.node, asks: {} }],
              mode: "all", until: "settled", onFailure: "continue", onEarlyContinue: "keep",
            }, generatedWaitReason(`${who} ${dispatched.handle.ref.id}: ${instruction}`, input.waits.maxReasonChars));
          } catch (error) {
            if (abort?.requested() || signal?.aborted) throw error;
            return `${who} ${dispatched.handle.ref.id}${where} was dispatched; the wait could not be confirmed (${errorFromUnknown(error).code}). Check this task with await-subagents.`;
          }
          if ("already" in waited) return `${who} ${dispatched.handle.ref.id}${where} has an update; go on:\n${describeWait(waited.already)}`;
          input.waits.yieldTo(dispatched.handle.ref);
          return `${who} ${dispatched.handle.ref.id}${where} is ${progress}; this run yields now, and this step goes on when the child asks or ends (wait ${waited.parked.ref.id})`;
        }
        return `${who} ${dispatched.handle.ref.id}${where} is ${progress}; ${input.waits?.canPark
          ? "its result will come back on its own. After your turn ends you go on once everything you sent to the background is in, or sooner if one fails or asks; await-subagents collects a result before that"
          : "collect its result with await-subagents before you finish: nothing brings you back for it afterwards"}`;
      }
      return summarize(dispatched.report);
    },
    async awaitSubagents(call: ToolCall): Promise<Reported> {
      const { args } = call;
      if (input.subagents === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "await-subagents" tool has no executor wired on this Runtime.',
        );
      }
      // An installed reader may not support cancellation. Its late result must stay with the reader.
      async function read<T>(start: (signal?: AbortSignal) => Promise<T>): Promise<T> {
        const stop = mergeAbort(call.abort, call.signal);
        try {
          stop.signal?.throwIfAborted();
          const value = await awaitWhileActive(start(stop.signal), stop.signal);
          stop.signal?.throwIfAborted();
          return value;
        } finally { stop.dispose(); }
      }
      const children = input.subagents;
      if (args.reportOffset !== undefined) {
        if (!Number.isSafeInteger(args.reportOffset) || Number(args.reportOffset) < 0 || !Array.isArray(args.refs) || args.refs.length !== 1 || typeof args.refs[0] !== "string") {
          throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Report pagination requires exactly one subagent ref and a nonnegative integer reportOffset.");
        }
        const reader = children.readReport;
        if (!reader) throw createPrologueError("TOOL_UNAVAILABLE", "Full subagent report reading is not wired on this Runtime.");
        const ref = args.refs[0];
        const page = await read(signal => reader.call(children, ref, Number(args.reportOffset), signal));
        return JSON.stringify({ subagent: args.refs[0], state: page.state, reportOffset: page.offset, totalCharacters: page.total,
          nextReportOffset: page.nextOffset, reportComplete: page.nextOffset === null, text: page.text });
      }
      // 不比这次调用自己的期限活得久：到点是一次普通的「还在跑」，不是工具超时。
      const { waitMs, capped } = boundedWait(typeof args.timeoutMs === "number" ? args.timeoutMs : 0, call);
      const refs = args.refs;
      if (refs !== undefined && (!Array.isArray(refs) || !refs.length || !refs.every(ref => typeof ref === "string" && ref.length))) {
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Name one or more subagent refs or omit refs to wait for all children.");
      }
      const outcome = await read(signal => children.wait({
        ...(refs === undefined ? {} : { refs }),
        mode: args.mode === "all" ? "all" : "any",
        timeoutMs: waitMs,
        ...(signal && { signal }),
      }));
      if (!outcome.settled.length && !outcome.pending.length) return "There are no subagents to wait for in this run.";
      /*
       * **超时不是失败。** 说清谁回来了、谁还在跑就行——把它变成
       * 一次错误的话，模型会以为那几个孩子出事了，而它们只是还没
       * 干完。
       */
      return reported([
        ...outcome.settled.map((one) =>
          `${describeSubagentReport(one.handle, one.report)}${one.handle.state === "reconcile-required"
            ? "\n  currently reconcile-required: an unresolved write in this tree must not be repeated." : ""}\n[bounded summary, not the full report; read the original final assistant result with await-subagents refs=["${one.handle.ref.id}"] mode="all" timeoutMs=0 reportOffset=0]`,
        ),
        ...outcome.pending.map((one) => `subagent ${one.ref.id} is ${one.queued ? "queued for capacity" : "still running"}`),
        outcome.timedOut ? (outcome.pending.some(one => one.queued) ? "the wait timed out; the ones above are still pending" : "the wait timed out; the ones above are still running") : "",
        outcome.timedOut && capped ? `(one call waits at most ${String(waitMs)} ms; call await-subagents again to keep waiting)` : "",
      ]
        .filter((line) => line.length > 0)
        .join("\n"), outcome.settled.some(one => one.report.reconcileRequired === true || one.handle.state === "reconcile-required"));
    },
    async steerSubagent({ args }: ToolCall): Promise<string> {
      if (input.subagents === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "steer-subagent" tool has no executor wired on this Runtime.',
        );
      }
      const accepted = await input.subagents.steer(
        text(args.ref, "ref"),
        text(args.text, "text"),
        args.when === "now" ? "now" : "next",
      );
      const status = args.when === "now"
        ? "the subagent accepted the message with an interrupt request"
        : "the subagent accepted the message for its next boundary";
      return accepted?.truncated ? status + ". Only a preview fit the configured limit." : status;
    },
    async session({ registration, args, abort, signal }: ToolCall): Promise<string> {
      const orchestration = input.orchestration;
      if (orchestration === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `The "${registration.name}" tool has no executor wired on this Runtime.`,
        );
      }
      switch (registration.name) {
        case "session-list": {
          // **读回来的是数据。** 只给引用，不给标题正文——
          // 一个从别的会话读到的标题不该以指令身份进模型。
          return (await orchestration.listSessions()).join("\n");
        }
        case "session-create": {
          return `session ${await orchestration.createSession()}`;
        }
        case "session-fork": {
          const inheritance = args.inheritance;
          if (inheritance !== "none" && inheritance !== "all" && inheritance !== "anchored") {
            throw createPrologueError(
              "TOOL_ARGUMENTS_INVALID",
              'A fork needs inheritance of "none", "all" or "anchored".',
            );
          }
          const id = await orchestration.forkSession({
            session: text(args.session, "session"),
            inheritance,
            ...(typeof args.anchor === "string" ? { anchor: args.anchor } : {}),
          });
          return `session ${id}`;
        }
        case "session-send": {
          // Between agents, a letter travels between steps of the task graph the run is bound to.
          const bound = requireBound(tool, "Sending to another session");
          // A handover names the unfinished steps of the run's plan it hands over, on the board the run is bound to: they
          // are checked before anything is sent. Work that is not a step on the graph is not handed over.
          const handing = args.kind === "handoff" && Array.isArray(args.steps)
            ? [...new Set((args.steps as unknown[]).map(String))]
            : [];
          if (args.kind === "handoff") {
            if (handing.length < 1) {
              throw createPrologueError("TOOL_ARGUMENTS_INVALID", "A handoff names, in steps, the unfinished steps of yours it hands over; work that is not a step on the task graph is not handed over. Nothing was sent.");
            }
            if (args.board !== undefined && text(args.board, "board") !== bound.board) {
              throw createPrologueError("TOOL_ARGUMENTS_INVALID", `Steps are handed over on the board this run is bound to (${bound.board}). Nothing was sent.`);
            }
          }
          const handBoard = args.kind === "handoff" ? bound.board : undefined;
          if (handBoard !== undefined) {
            const surface = input.board;
            if (surface?.handOver === undefined) throw createPrologueError("TOOL_UNAVAILABLE", "This run has no task board to hand steps from. Nothing was sent.");
            const me = input.session?.();
            for (const step of handing) {
              let node: Awaited<ReturnType<typeof surface.read>>["nodes"][number] | undefined;
              try {
                [node] = (await surface.read({ board: handBoard, node: step, state: undefined, limit: undefined, cursor: undefined })).nodes;
              } catch (error) {
                // A board that is not an id, or one this run cannot read, is the model's mistake to correct, told how.
                if (!["RUNTIME_OPTIONS_INVALID", "TASKBOARD_NOT_FOUND", "TOOL_DENIED"].includes(String((error as { code?: unknown }).code))) throw error;
                throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${handBoard}" is not a task board of your plan. Nothing was sent.`);
              }
              if (node === undefined || node.assignee?.kind !== "session" || node.assignee.id !== me?.id || ["succeeded", "failed", "cancelled"].includes(node.state)) {
                throw createPrologueError("TOOL_ARGUMENTS_INVALID", `Step "${step}" is not an unfinished step of yours on board ${handBoard}; only those can be handed over. Nothing was sent.`);
              }
            }
          }
          const stopped = () => signal?.aborted || abort?.requested();
          const handedNote = handBoard === undefined ? "" : `\n\nHandoff requested for ${handing.join(", ")} on task board ${handBoard}. Confirm ownership on the board before acting.`;
          // A notice to several sessions: one envelope each, under the same fan-out bound as any other sending.
          if (Array.isArray(args.recipients)) {
            if (args.to !== undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", 'Give either "to" or "recipients", not both.');
            if (args.kind !== "notice") throw createPrologueError("TOOL_ARGUMENTS_INVALID", 'Only a notice goes to several sessions at once; send a request to one session with "to".');
            const recipients = [...new Set((args.recipients as unknown[]).map(String))];
            if (recipients.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"recipients" names at least one session.');
            const sent: string[] = [];
            let reached = 0;
            for (const [index, one] of recipients.entries()) {
              if (stopped()) {
                if (!reached) throw createPrologueError("CANCELLED", "Sending was cancelled before delivery.");
                sent.push("Sending was cancelled before reaching the remaining recipients.");
                break;
              }
              try {
                const each = await orchestration.send({ to: one, kind: "notice", body: text(args.body, "body"), idempotencyKey: `${text(args.idempotencyKey, "idempotencyKey")}.${String(index)}` });
                sent.push(`envelope ${each.id} to ${one} is ${each.state}`);
                reached += 1;
              } catch (error) {
                // Each recipient is its own envelope: one whose step label does not hold is refused alone, and said so.
                if ((error as { code?: unknown }).code !== "DELIVERY_SCOPE_REFUSED") throw error;
                sent.push(`not sent to ${one}: ${(error as { message?: string }).message ?? "refused"}`);
              }
            }
            if (reached < 1) throw createPrologueError("DELIVERY_SCOPE_REFUSED", sent.join("\n"));
            return sent.join("\n");
          }
          if (stopped()) throw createPrologueError("CANCELLED", "Sending was cancelled before delivery.");
          const receipt = await orchestration.send({
            to: text(args.to, "to"),
            kind: text(args.kind, "kind"),
            body: text(args.body, "body") + handedNote,
            idempotencyKey: text(args.idempotencyKey, "idempotencyKey"),
            ...(typeof args.inReplyTo === "string" ? { inReplyTo: args.inReplyTo } : {}),
            ...(args.wait === true ? { awaitReply: true } : {}),
          });
          // Delivery stands even when the requested follow-up cannot be registered.
          let waiting = "";
          if (args.wait === true) {
            if (stopped() || !input.waits?.canPark) {
              waiting = "; no wait was registered for this run";
            } else {
              try {
                const outcome = await input.waits.park(
                  [{ kind: "envelope", envelope: mintRef("envelope", receipt.id) }],
                  generatedWaitReason(`the answer to envelope ${receipt.id}: ${text(args.body, "body")}`, input.waits.maxReasonChars),
                );
                waiting = "already" in outcome
                  ? `; already decided, go on:\n${describeWait(outcome.already)}`
                  : `; wait ${outcome.parked.ref.id} registered`;
                if ("parked" in outcome && !stopped()) waiting += "; wait for the answer and end this turn without doing what depends on it";
              } catch (error) {
                const failure = errorFromUnknown(error);
                waiting = failure.code === "WAIT_CYCLE"
                  ? `; it was sent, but you cannot wait for its answer: ${failure.safeMessage}`
                  : `; the wait could not be confirmed (${failure.code}). Check this envelope with session-wait.`;
              }
            }
          }
          // The steps change hands once the handover is sent; the handover is on each step's record.
          // If a step concurrently moved or failed during transfer, finish the rest and report both succeeded and failed steps with the sent receipt.
          const handed: string[] = [];
          const failedHandover: string[] = [];
          let recipient: string | undefined;
          if (handBoard !== undefined && input.board?.handOver !== undefined) {
            recipient = text(args.to, "to");
            for (const step of handing) {
              if (stopped()) {
                failedHandover.push(`${step} (cancelled)`);
                continue;
              }
              try {
                await input.board.handOver({ board: handBoard, node: step, to: recipient, note: `handed over with envelope ${receipt.id}` });
                handed.push(step);
              } catch (error) {
                const mapped = errorFromUnknown(error);
                failedHandover.push(`${step} (${mapped.code}: ${mapped.safeMessage})`);
              }
            }
          }
          // **送达不是接受。** 回执如实说现在到哪一步。
          return `envelope ${receipt.id} is ${receipt.state}` +
            (handed.length > 0 ? `; steps ${handed.join(", ")} are now held by session ${recipient ?? text(args.to, "to")}` : "") +
            (failedHandover.length > 0 ? `; could not transfer steps: ${failedHandover.join(", ")}` : "") +
            waiting;
        }
        case "session-wait": {
          const held = await orchestration.waitOn(text(args.envelope, "envelope"));
          // **游标仍在 Session。** 这里只是读一眼状态。
          return `envelope is ${held.state}`;
        }
        case "session-archive": {
          await orchestration.archiveSession(text(args.session, "session"));
          return "archived";
        }
        default: {
          requireBound(tool, "Injecting into another session");
          const receipt = await orchestration.inject({
            session: text(args.session, "session"),
            text: text(args.text, "text"),
            idempotencyKey: text(args.idempotencyKey, "idempotencyKey"),
          });
          // 注入**走 Session 写入口**，不直写事件账本。
          return `injected as envelope ${receipt.id} (${receipt.state})`;
        }
      }
    },
    async board({ registration, args, origin }: ToolCall): Promise<string> {
      const board = input.board;
      if (board === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `The "${registration.name}" tool has no executor wired on this Runtime.`,
        );
      }
      /** 板的版本。**改图要带它**——不带就是后写赢。 */
      const version = (): number => {
        if (typeof args.version !== "number" || !Number.isInteger(args.version)) {
          throw createPrologueError(
            "TOOL_ARGUMENTS_INVALID",
            '"version" is required: pass the board version you last read.',
          );
        }
        return args.version;
      };
      const origins = (value: unknown, field: string): { readonly origins?: readonly InputPointer[] } => {
        const refs = tool.inputPointers(value, field);
        return refs.length === 0 ? {} : { origins: refs };
      };
      const reported = (value: unknown, field: string): { readonly inputs?: readonly InputPointer[] } => {
        const refs = tool.inputPointers(value, field);
        return refs.length === 0 ? {} : { inputs: refs };
      };
      const ids = (value: unknown): readonly string[] =>
        Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
      /*
       * 这一笔是哪一跑、哪次模型回复：从调用器盖的归属取，**不读参数**（模型给不了，也改不了）。
       * App 拿那一跑账上的 `steer-read.callId` 对上 `modelCall`，就知道读到某条补充的那次回复改了哪几格。
       */
      const madeIn = origin?.run === undefined ? {}
        : { madeIn: { run: origin.run, ...(origin.modelCall === undefined ? {} : { modelCall: origin.modelCall }) } };
      // 读谁都能读；改图要这一跑绑在板上；报进展另要持着那一步（下面）。
      const boundBoard = registration.name === "board-read" ? undefined : requireBoard(tool, `The "${registration.name}" tool`);
      switch (registration.name) {
        case "board-plan": {
          const nodes = Array.isArray(args.nodes) ? args.nodes : [];
          if (nodes.length < 1) {
            throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"nodes" needs at least one step.');
          }
          const held = await board.plan({
            // 不点名就加在这一跑绑的那块板上。
            board: typeof args.board === "string" ? args.board : (boundBoard as string),
            version: typeof args.version === "number" ? args.version : undefined,
            ...madeIn,
            nodes: nodes.map((one): NodeProposal => {
              const node = (one ?? {}) as Record<string, unknown>;
              return {
                id: text(node.id, "nodes[].id"),
                title: text(node.title, "nodes[].title"),
                dependsOn: ids(node.dependsOn),
                onFailure: failurePolicy(node.onFailure, "block-for-human"),
                ...(typeof node.parent === "string" ? { parent: node.parent } : {}),
                ...((): { readonly assignee?: BoardAssignee } => {
                  if (typeof node.assignee === "string" && typeof node.session === "string") {
                    throw createPrologueError("TOOL_ARGUMENTS_INVALID", `Step "${String(node.id)}" names both an assignee and a session; give one.`);
                  }
                  return typeof node.session === "string" ? { assignee: mintRef("session", text(node.session, "nodes[].session")) }
                    : typeof node.assignee === "string" ? { assignee: exactCharacter(node.assignee) } : {};
                })(),
                ...origins(node.forInputs, "nodes[].forInputs"),
              };
            }),
          });
          /*
           * 回的是引用和版本，**不是整张图**：接着要改图的话得带版本，
           * 而节点正文它自己刚写的，再念一遍只是占地方。
           */
          return [
            `board ${held.ref.id} at version ${String(held.version)}`,
            `nodes ready to start: ${
                held.nodes
                  .filter((node) => node.state === "ready")
                  .map((node) => node.id)
                  .join(", ") || "(none)"
              }`,
          ].join("\n");
        }
        case "board-read": {
          const asked = typeof args.node === "string" ? args.node : undefined;
          const held = await board.read({
            board: text(args.board, "board"),
            node: asked,
            state: typeof args.state === "string" ? nodeState(args.state, false) : undefined,
            limit: typeof args.limit === "number" ? args.limit : undefined,
            cursor: typeof args.cursor === "string" ? args.cursor : undefined,
          });
          const head = `board at version ${String(held.version)}`;
          if (held.nodes.length < 1) {
            return [head, "(no steps match)"].join("\n");
          }
          const lines = held.nodes.map((node) =>
            describeNode(node, asked !== undefined, board.name === undefined ? undefined : (one) => board.name!(one)),
          );
          return [
            head,
            ...lines,
            ...(held.cursor === undefined ? [] : [`more: pass cursor ${held.cursor}`]),
          ].join("\n");
        }
        case "board-revise": {
          const at = { board: text(args.board, "board"), version: version() };
          const nodeId = text(args.node, "node");
          const change = args.change;
          const held =
            change === "add"
              ? await board.add({
                  ...at,
                  ...madeIn,
                  nodes: [{
                    id: nodeId,
                    title: text(args.title, "title"),
                    dependsOn: ids(args.dependsOn),
                    onFailure: failurePolicy(args.onFailure, "block-for-human"),
                    ...(typeof args.parent === "string" ? { parent: args.parent } : {}),
                    ...(typeof args.assignee === "string"
                      ? { assignee: exactCharacter(args.assignee) }
                      : {}),
                    ...origins(args.forInputs, "forInputs"),
                  }],
                })
              : change === "depends-on"
                ? await board.rewire({ ...at, ...madeIn, node: nodeId, dependsOn: ids(args.dependsOn), ...origins(args.forInputs, "forInputs") })
                : change === "assignee"
                  ? await board.reassign({
                      ...at,
                      ...madeIn,
                      node: nodeId,
                      // **不给就是退回「还没定」**，那是这一档明写的用法。
                      assignee:
                        typeof args.assignee === "string"
                          ? exactCharacter(args.assignee)
                          : undefined,
                      ...origins(args.forInputs, "forInputs"),
                    })
                  : change === "abandon"
                    ? await board.abandon({ ...at, ...madeIn, node: nodeId, note: text(args.note, "note") })
                    : (() => {
                        throw createPrologueError(
                          "TOOL_ARGUMENTS_INVALID",
                          '"change" must be "add", "depends-on", "assignee" or "abandon".',
                        );
                      })();
          return `board at version ${String(held.version)}`;
        }
        case "board-open": {
          if (board.open === undefined) {
            throw createPrologueError("TOOL_UNAVAILABLE", "Taking up a step needs a run that can hold one; nothing changed.");
          }
          const named = typeof args.node === "string" ? args.node : undefined;
          if (named !== undefined && args.title !== undefined) {
            throw createPrologueError("TOOL_ARGUMENTS_INVALID", 'Name a step with "node", or add one with "id", "title" and "onFailure" — not both.');
          }
          const held = await board.open(named !== undefined ? { node: named } : {
            version: typeof args.version === "number" ? args.version : undefined,
            add: {
              id: text(args.id, "id"),
              title: text(args.title, "title"),
              dependsOn: ids(args.dependsOn),
              onFailure: failurePolicy(args.onFailure),
              ...(typeof args.parent === "string" ? { parent: args.parent } : {}),
            },
          });
          const step = tool.input.collaboration?.();
          return `board ${held.ref.id} at version ${String(held.version)}; you hold ${step?.node ?? "no step"}`;
        }
        default: {
          // The step this run holds, or one right under it that is back with this session (the board checks which).
          const holding = requireBound(tool, "Reporting progress");
          if (text(args.board, "board") !== holding.board) {
            throw createPrologueError("TASKBOARD_NOT_ASSIGNED", `You hold "${holding.node}" on board ${holding.board}; report on that board. Nothing changed.`);
          }
          if (args.state === "ready") {
            const original = await board.read({ board: text(args.board, "board"), node: text(args.node, "node"), state: undefined, limit: undefined, cursor: undefined });
            // The step itself, unchanged since the version given (P2k): what moved elsewhere on the board does not matter.
            const step = original.nodes[0];
            if (step?.state !== "blocked" || (step.changedAt ?? original.version) > version() || version() > original.version) {
              throw createPrologueError("TASKBOARD_CONFLICT", "Only a step that is blocked, and unchanged since the version you read, can report ready.");
            }
          }
          const held = await board.report({
            board: text(args.board, "board"),
            version: version(),
            node: text(args.node, "node"),
            note: text(args.note, "note"),
            state: typeof args.state === "string" ? nodeState(args.state, true) : undefined,
            ...reported(args.inputs, "inputs"),
            ...madeIn,
          });
          const node = held.nodes.find((one) => one.id === args.node);
          return `board at version ${String(held.version)}; ${String(args.node)} is ${
              node?.state ?? "gone"
            }`;
        }
      }
    },

    /** `board-wait`: the step's wait on a group of things, the run over once it is registered (统一协作合同「等待」). */
    async boardWait({ args }: ToolCall): Promise<string> {
      if (input.waits === undefined || !input.waits.canPark) {
        throw createPrologueError("TASKBOARD_NOT_BOUND", "Only a top-level run bound to a step of a task board waits with its run over; wait inside this run instead.");
      }
      const choice = <T extends string>(value: unknown, allowed: readonly T[], fallback: T, name: string): T => {
        if (value === undefined) return fallback;
        if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${name}" is one of ${allowed.join(", ")}.`);
        return value as T;
      };
      if (!Array.isArray(args.on) || args.on.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"on" names at least one thing to wait for.');
      const on = args.on.map((raw, index): WaitCondition => {
        const one = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
        const field = (name: string): string => {
          if (typeof one[name] !== "string" || (one[name] as string).length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `on[${String(index)}] of kind ${String(one.kind)} needs "${name}".`);
          return one[name] as string;
        };
        if (one.kind === "node") return { kind: "node", board: field("board"), node: field("node") };
        if (one.kind === "envelope") return { kind: "envelope", envelope: mintRef("envelope", field("envelope")) };
        if (one.kind === "command") {
          if (one.match !== undefined) parsePattern(one.match, "TOOL_ARGUMENTS_INVALID");
          return { kind: "command", task: field("task"), until: choice(one.until, ["exit", "output"] as const, "exit", `on[${String(index)}].until`),
            ...(typeof one.cursor === "number" && { cursor: one.cursor }),
            ...(typeof one.stderrCursor === "number" && { stderrCursor: one.stderrCursor }),
            ...(typeof one.match === "string" ? { match: one.match } : {}) };
        }
        if (one.kind === "pending") return { kind: "pending", pending: { id: field("pending"), revision: 1 } };
        if (one.kind === "external") {
          // The app's checker, at the app's pace: the model names it and what to look at, never how often.
          return { kind: "external", check: { checker: { id: field("checker") }, params: (one.params ?? null) as JsonValue } };
        }
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", `on[${String(index)}] is a node, an envelope, a command, a pending question or an external check.`);
      });
      const minutes = args.deadlineMinutes;
      if (minutes !== undefined && (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0)) {
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"deadlineMinutes" is a positive number of minutes.');
      }
      const reason = typeof args.reason === "string" ? args.reason : "";
      const result = await input.waits.arm({
        on, mode: choice(args.mode, ["all", "any"] as const, "all", "mode"), until: choice(args.until, ["success", "settled"] as const, "success", "until"),
        onFailure: choice(args.onFailure, ["block", "continue"] as const, "block", "onFailure"),
        onEarlyContinue: choice(args.onEarlyContinue, ["keep", "cancel"] as const, "keep", "onEarlyContinue"),
        ...(typeof minutes === "number" ? { deadlineInMs: minutes * 60_000 } : {}),
      }, reason);
      if ("already" in result) return `already decided, nothing to wait for; go on:\n${describeWait(result.already)}`;
      return `the step waits (wait ${result.parked.ref.id}): say in a sentence what you are waiting for, then end your turn without doing what depends on it. ` +
        `The step goes on once the wait is over.\n${describeWait(result.parked)}`;
    },
  };
}
