/**
 * 重复提醒：连续出错、同一工具同一参数连着失败、生成的文本自我重复，到上限就**提醒一次**，不停 Run。
 *
 * 原来的熔断到上限就把这一跑停在 `circuit-tripped`，正常的 `edit → test → fix`（同一条测试命令
 * 反复跑、每次报错不同）因此被误杀。`D-32` 之后它只是一条事实：模型下一次请求里看见一句中立的
 * 说明，自己判断换路子、问人还是收工；App 收到一条非终态事件，可以给人一个温和的提醒和一键停止。
 * 停不停由模型、人和别的上限（轮次、墙钟、预算、目标卡死、护栏、取消）说了算。
 *
 * 提醒一次之后对应的计数从头数：同样的样子再连续出现一整轮才再提醒，不刷屏。
 */
export type RepeatKind = "repeated-errors" | "repeated-calls" | "repeated-text";

/** 连续多少次给一次提醒（`config.agent.repeatNotice`）。某一类设成 `Infinity` 就不提醒那一类。 */
export interface RepeatNoticeLimits {
  /** 连续几次工具失败。 */
  readonly consecutiveErrors: number;
  /** 同一工具同一参数连续失败几次。 */
  readonly repeatedCalls: number;
  /** 同一段文本连续重复几次。 */
  readonly repeatedText: number;
}

export const DEFAULT_REPEAT_NOTICE_LIMITS: RepeatNoticeLimits = Object.freeze({
  consecutiveErrors: 5,
  repeatedCalls: 4,
  repeatedText: 4,
});

export interface RepeatNotice {
  readonly kind: RepeatKind;
  readonly count: number;
  /** 连着失败的那个工具名。只有名字，不带参数。 */
  readonly tool?: string;
}

export interface RepeatWatch {
  /** 一次工具调用的结果。成功就是有进展：失败与重复调用两个计数一起清零。 */
  noteToolCall(input: { readonly name: string; readonly args: string; readonly ok: boolean }): void;
  /** 一轮产出的文本。 */
  noteText(text: string): void;
  /** 人给了新指示：三个计数一起清零。 */
  noteNewInstruction(): void;
  /**
   * 到上限的话取走一条提醒（同时到上限报最具体的那一类），并把这一段的计数清零；没有就是 `undefined`。
   */
  take(): RepeatNotice | undefined;
}

/** 阈值只认 ≥ 1 的有限数或 `Infinity`（不提醒）；别的按默认，不会变成「每一轮都提醒」。 */
function threshold(value: number, fallback: number): number {
  if (value === Number.POSITIVE_INFINITY) return value;
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

export function createRepeatWatch(given: RepeatNoticeLimits = DEFAULT_REPEAT_NOTICE_LIMITS): RepeatWatch {
  const limits: RepeatNoticeLimits = {
    consecutiveErrors: threshold(given.consecutiveErrors, DEFAULT_REPEAT_NOTICE_LIMITS.consecutiveErrors),
    repeatedCalls: threshold(given.repeatedCalls, DEFAULT_REPEAT_NOTICE_LIMITS.repeatedCalls),
    repeatedText: threshold(given.repeatedText, DEFAULT_REPEAT_NOTICE_LIMITS.repeatedText),
  };
  let errors = 0;
  let lastFailedTool: string | undefined;
  let lastCall: string | undefined;
  let lastCallTool: string | undefined;
  let repeatedCalls = 0;
  let lastText: string | undefined;
  let repeatedText = 0;

  return {
    noteToolCall({ name, args, ok }): void {
      if (ok) {
        errors = 0;
        repeatedCalls = 0;
        lastCall = undefined;
        return;
      }
      const key = `${name}\0${args}`;
      // 连续**同一个**才算重复。换了参数就是在试别的路。
      repeatedCalls = key === lastCall ? repeatedCalls + 1 : 1;
      lastCall = key;
      lastCallTool = name;
      lastFailedTool = name;
      errors += 1;
    },

    noteText(text): void {
      const trimmed = text.trim();
      // 空的不算重复：一轮什么也没说是空回合重采样那一档的事。
      if (trimmed === "") return;
      // 提醒过之后同一段还在重复，照样接着数；只有真的新内容才算进展。
      const fresh = trimmed !== lastText;
      repeatedText = fresh ? 1 : repeatedText + 1;
      lastText = trimmed;
      if (fresh) errors = 0;
    },

    noteNewInstruction(): void {
      errors = 0;
      repeatedCalls = 0;
      lastCall = undefined;
      repeatedText = 0;
      lastText = undefined;
    },

    take(): RepeatNotice | undefined {
      /*
       * 同时到上限报最具体的那一类：连着失败多半只是症状，「一直在调同一个东西」才是那件事。
       * 提醒过的那一段连同连续失败一起清零——同一段失败不再报第二遍。
       */
      if (repeatedCalls >= limits.repeatedCalls && lastCallTool !== undefined) {
        const notice = { kind: "repeated-calls" as const, count: repeatedCalls, tool: lastCallTool };
        repeatedCalls = 0;
        errors = 0;
        return notice;
      }
      if (repeatedText >= limits.repeatedText) {
        const notice = { kind: "repeated-text" as const, count: repeatedText };
        repeatedText = 0;
        errors = 0;
        return notice;
      }
      if (errors >= limits.consecutiveErrors) {
        const notice = { kind: "repeated-errors" as const, count: errors, ...(lastFailedTool === undefined ? {} : { tool: lastFailedTool }) };
        errors = 0;
        return notice;
      }
      return undefined;
    },
  };
}

/**
 * 给模型看的那一句：**只说事实**，不叫它停。以运行时的身份进上下文，不是人说的话。
 * **不写工具名**：内部工具名（如 MCP 的 `mcp:<连接>/<名字>`）可能来自不可信的一方，不进模型看得见的运行时文字；
 * 工具名只留在给 App 的事件里。
 */
export function repeatNoticeText(notice: RepeatNotice): string {
  const fact =
    notice.kind === "repeated-calls"
      ? `The same tool call, with the same arguments, was made ${notice.count} times in a row, and each call failed.`
      : notice.kind === "repeated-text"
        ? `Your last ${notice.count} replies were identical.`
        : `The last ${notice.count} tool calls failed.`;
  return `Runtime note: ${fact} The run has not been stopped. You decide what to do next: try a different approach, ask the person, or stop if you judge the task cannot go further.`;
}
