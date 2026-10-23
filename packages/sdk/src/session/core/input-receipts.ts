import type {
  InputHandlingItem,
  ModelEvent,
  InputOriginal,
  SteerSource,
} from "../../model/core/index.js";
import { inputAcceptedAt, snapshotInputOriginal } from "../../model/core/index.js";
import { isTerminalEventType, type TerminalRunState } from "./run.js";

/**
 * 一条补充要求走到了哪一步。
 *
 * - `accepted`：收下了，还在队里。
 * - `applied`：放进了模型上下文，还没有一段被留下的回复带着它。
 * - `read`：模型带着它产出的一段回复被留进了历史。**读到不等于遵循。**
 * - `withdrawn`：放进上下文之前撤回了，它没进过模型视野。
 * - `unread`：这一跑结束了，它没被读到——还在队里，或者放进了上下文却没等到一段被留下的回复。
 */
export type InputReceiptState = "accepted" | "applied" | "read" | "withdrawn" | "unread";

/** 一本账上一条补充要求的回执。只从账上推，不另存一份。 */
export interface InputReceipt {
  readonly steerId: string;
  readonly text: string;
  readonly source: SteerSource;
  readonly original?: InputOriginal;
  /** 该输入在本 Run 的事件时刻，按 Host 的钟。 */
  readonly atMs: number;
  /** 原件首次接受时间；旧 carried 无法证明时省略，不能拿 atMs 当替代。 */
  readonly acceptedAtMs?: number;
  readonly key?: string;
  readonly about?: string;
  readonly state: InputReceiptState;
  /** 进过模型上下文没有。`unread` 时用它分清「一直在队里」和「进了上下文没等到回复」。 */
  readonly applied: boolean;
  /** 读到它的那一次模型调用，和同一个 Run 里那次调用的 `usage-recorded.callId` 相同。 */
  readonly readBy?: string;
  /** 没读到时这一跑以什么终态结束；失败带上失败码（重启收口是 `RUN_INTERRUPTED`）。 */
  readonly endedBy?: { readonly state: TerminalRunState; readonly code?: string };
  /**
   * 这一条是开跑时从会话排队里带进来的（[第二刀](../../../../../docs/slices/input-queue.md)）。
   * `from` 是没读到它、把它留进队列的那一跑；App 直接排进来的没有。带进来即放进上下文。
   */
  readonly carried?: { readonly from?: string };
  /**
   * 模型对它的最新一次说明（AI 的理解）。**说明不改 `state`**：读到仍是读到。
   * 「读到了、没说明」就是 `state === "read" && handling === undefined`，不另起字段。
   */
  readonly handling?: InputHandling;
  /** 说明过几次（改口会再说一次）。没说明过就不给。 */
  readonly handlingRevisions?: number;
  /**
   * 为这条输入问出去的问题（`ask-user` 的 `about` 指着它），按问的顺序。没有就不给这一栏。
   * 只从这本账推：问题的真实状态归 Pending，App 以它为准——账上说不清的记 `unresolved`。
   */
  readonly questions?: readonly InputQuestionReceipt[];
}

/**
 * 一个为某条输入问的问题在这本账上的样子（[第四刀](../../../../../docs/slices/input-board-refs.md)）。
 * `unresolved`：这一跑已经结束，账上却没有它的落定（例如宿主在等回答时崩了）。不猜成取消，以 Pending 为准。
 */
export interface InputQuestionReceipt {
  readonly pending: string;
  readonly state: "open" | "settled" | "expired" | "cancelled" | "unresolved";
}

/**
 * 模型**自称**对一条输入的最新一次说明（[第三刀](../../../../../docs/slices/input-handling.md)）。
 * 没有权威：不改 `state`、不是「已生效」。`callId` 是说这句话的那段回复的调用，`toolCallId` 是那笔工具调用。
 */
export interface InputHandling extends Omit<InputHandlingItem, "steerId"> {
  readonly callId?: string;
  readonly toolCallId?: string;
}

type Draft = {
  -readonly [K in keyof InputReceipt]: InputReceipt[K];
};

/**
 * 从一本 Run 的事件账推出每条补充要求的回执，按收下的顺序。
 *
 * **纯函数，只读账。** 「没读到」不另写事件：Session 内部的几处终态（取消、进度落盘失败、驱动抛错、重启收口）
 * 在终态之前追加不了事件，写成事件的话，恰恰在最要紧的失败里缺一笔。每本账以唯一的终态结尾，
 * 所以从账上推出来的结论是完整的；重启之后用同一本账推，结论不变。
 *
 * 开场的那几句（没有补充编号）不在这里：它们是这一跑本来要做的事，不是中途的补充。
 */
export function projectInputReceipts(events: readonly ModelEvent[]): readonly InputReceipt[] {
  const receipts = new Map<string, Draft>();
  /** 问题编号 → 它是为哪条输入问的、现在什么样；按问的顺序。 */
  const asked = new Map<string, { input: string; state: InputQuestionReceipt["state"] }>();
  let ended: InputReceipt["endedBy"];
  for (const event of events) {
    if (event.type === "prompt") {
      if (event.role !== "user" || event.steerId === undefined || receipts.has(event.steerId)) {
        continue;
      }
      const acceptedAtMs = inputAcceptedAt(event);
      receipts.set(event.steerId, {
        steerId: event.steerId,
        text: event.text,
        source: event.source ?? "person",
        ...(event.original === undefined ? {} : { original: snapshotInputOriginal(event.original, event.source, "SESSION_INPUT_INVALID")! }),
        atMs: event.atMs,
        ...(acceptedAtMs === undefined ? {} : { acceptedAtMs }),
        ...(event.key === undefined ? {} : { key: event.key }),
        ...(event.about === undefined ? {} : { about: event.about }),
        state: "accepted",
        applied: false,
        ...(event.carried === undefined ? {} : { carried: Object.freeze({ ...event.carried }) }),
      });
      continue;
    }
    if (event.type === "steer-applied") {
      const receipt = receipts.get(event.steerId);
      if (receipt !== undefined && receipt.state === "accepted") {
        receipt.state = "applied";
        receipt.applied = true;
      }
      continue;
    }
    if (event.type === "steer-read") {
      for (const steerId of event.steerIds) {
        const receipt = receipts.get(steerId);
        if (receipt !== undefined && receipt.state === "applied") {
          receipt.state = "read";
          receipt.readBy = event.callId;
        }
      }
      continue;
    }
    if (event.type === "inputs-acknowledged") {
      for (const item of event.items) {
        const receipt = receipts.get(item.steerId);
        // 账上有什么就投什么，不重核（核在引擎）；点名了账上没有的输入，那一项没有地方挂。
        if (receipt === undefined) continue;
        const { steerId: _id, ...rest } = item;
        receipt.handling = Object.freeze({
          ...rest,
          ...(event.callId === undefined ? {} : { callId: event.callId }),
          ...(event.toolCallId === undefined ? {} : { toolCallId: event.toolCallId }),
        });
        receipt.handlingRevisions = (receipt.handlingRevisions ?? 0) + 1;
      }
      continue;
    }
    if (event.type === "awaiting-input") {
      if (event.about !== undefined && !asked.has(event.pendingRef.id)) {
        asked.set(event.pendingRef.id, { input: event.about.input, state: "open" });
      }
      continue;
    }
    if (event.type === "pending-settled" || event.type === "pending-expired" || event.type === "pending-cancelled") {
      const question = asked.get(event.pendingRef.id);
      if (question !== undefined && question.state === "open") {
        question.state = event.type === "pending-settled" ? "settled" : event.type === "pending-expired" ? "expired" : "cancelled";
      }
      continue;
    }
    if (event.type === "steer-withdrawn") {
      const receipt = receipts.get(event.steerId);
      if (receipt !== undefined && receipt.state === "accepted") {
        receipt.state = "withdrawn";
      }
      continue;
    }
    if (isTerminalEventType(event.type)) {
      ended = event.type === "failed"
        ? { state: event.type, code: event.error.code }
        : { state: event.type };
    }
  }
  return Object.freeze([...receipts.values()].map((receipt) => {
    if (ended !== undefined && (receipt.state === "accepted" || receipt.state === "applied")) {
      receipt.state = "unread";
      receipt.endedBy = ended;
    }
    const questions = [...asked.entries()]
      .filter(([, question]) => question.input === receipt.steerId)
      .map(([pending, question]) =>
        Object.freeze({ pending, state: ended !== undefined && question.state === "open" ? "unresolved" as const : question.state }));
    if (questions.length > 0) receipt.questions = Object.freeze(questions);
    return Object.freeze(receipt as InputReceipt);
  }));
}
