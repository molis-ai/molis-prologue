import { createPrologueError, errorFromUnknown, isPrologueError, redactPublicText } from "../../kernel/core/index.js";
import { clipHeadTail } from "./head-tail.js";
import { isUnknownWriteError, markUnknownWriteError } from "./invoke.js";

/**
 * 在一个**有界解释器**里跑一小段编排脚本。
 *
 * 不拥有：有界脚本（`workspace/command` 的 `应有`，未做，不在系统工具闭集里）、沙箱档位、工具目录。
 *
 * 脚本能做的只有一件事：**按顺序调用已经批准的工具**。它碰不到磁盘，
 * 也出不了网——不是因为我们拦着，是因为这门语言里**没有那两个词**。
 * 挡住「脚本里直接 fetch / fs」最可靠的办法，是不给它这个能力。
 *
 * 和 `workspace/command` 里的「有界脚本」不是一回事：那一条是在沙箱里跑
 * **任意**一小段代码（能碰盘），这一条只能调工具，是编排不是执行。
 */

/**
 * 一个值。**没有算术，没有条件，没有自定义函数。**
 *
 * 每加一种表达式都是一片新的攻击面，而这门语言的全部价值在于「一个
 * 来回代替五个来回」——那用不着一门通用语言。
 */
export type CodeValue =
  /** 字面量。 */
  | { readonly literal: unknown }
  /** 前面某一步的结果。**只能引用已经跑过的那几步。** */
  | { readonly from: string }
  /** `forEach` 当前这一项。 */
  | { readonly item: true }
  /** 拼一个对象，值可以是上面几种。 */
  | { readonly object: Readonly<Record<string, CodeValue>> }
  /** 拼一个列表。 */
  | { readonly list: readonly CodeValue[] };

export type CodeStep =
  | {
      readonly id: string;
      /** 调一件工具。**名字在准备时就要在允许集里。** */
      readonly call: string;
      readonly args: Readonly<Record<string, CodeValue>>;
    }
  | {
      readonly id: string;
      /** 对一个列表逐项跑一段。**没有 while，没有递归**——步数有底。 */
      readonly forEach: CodeValue;
      readonly body: readonly CodeStep[];
    };

export interface CodeScript {
  readonly steps: readonly CodeStep[];
  /** 交回去的那一份。不给就是最后一步的结果。 */
  readonly result?: CodeValue;
}

export interface CodeLimits {
  /** 总共能调几次工具。**这是硬上限**，循环也吃这一份预算。 */
  readonly maxCalls: number;
  /** 墙钟。 */
  readonly maxMs: number;
  /** 交回去的那份最多多少字。超了留开头一半、结尾一半，中间一行省略说明（`resultTruncated`）。 */
  readonly maxResultChars: number;
  /** 嵌套多深。**没有底的嵌套是另一种循环。** */
  readonly maxDepth: number;
}

export const DEFAULT_CODE_LIMITS: CodeLimits = {
  maxCalls: 32,
  maxMs: 60_000,
  maxResultChars: 32_768,
  maxDepth: 3,
};

/** 一次调用的回执。**每一次都独立留一条**，不合并成一句总结。 */
export interface CodeCallReceipt {
  readonly stepId: string;
  readonly tool: string;
  readonly state: "succeeded" | "failed";
  readonly text: string;
}

export interface CodeRun {
  readonly state: "succeeded" | "failed" | "cancelled";
  /** 跑过的每一次调用，按发生顺序。**只到停下来那一次为止。** */
  readonly calls: readonly CodeCallReceipt[];
  readonly result: unknown;
  /** 停在哪一步。全部跑完时没有。 */
  readonly stoppedAt?: string;
  readonly why?: string;
  /**
   * 交回去的那份超过 `maxResultChars`，`result` 是截过的字（头 + 尾，中间一行省略说明）。没截过就没有这一项。
   * 截过照样是 `succeeded`：前面的调用都真的发生过、回执一条不少，模型不该因为结果太长就当失败重做。
   */
  readonly resultTruncated?: boolean;
}

/** 脚本里点名了哪些工具。**求交靠它。** */
export function toolsNamedIn(script: CodeScript): readonly string[] {
  const names = new Set<string>();
  const walk = (steps: readonly CodeStep[]): void => {
    for (const step of steps) {
      if ("call" in step) {
        names.add(step.call);
      } else {
        walk(step.body);
      }
    }
  };
  walk(script.steps);
  return Object.freeze([...names]);
}

function assertShape(steps: readonly CodeStep[], depth: number, limits: CodeLimits, seen: Set<string>): void {
  if (depth > limits.maxDepth) {
    throw createPrologueError(
      "CODE_MODE_INVALID",
      `That script nests ${depth} levels deep; the limit is ${limits.maxDepth}.`,
    );
  }
  for (const step of steps) {
    if (typeof step.id !== "string" || step.id.length === 0) {
      throw createPrologueError("CODE_MODE_INVALID", "Every step needs an id.");
    }
    if (seen.has(step.id)) {
      // 重名会让「停在哪一步」和 `{from}` 各自指向两个地方。
      throw createPrologueError("CODE_MODE_INVALID", `Two steps share the id "${step.id}".`);
    }
    seen.add(step.id);
    if ("call" in step) {
      if (typeof step.call !== "string" || step.call.length === 0) {
        throw createPrologueError("CODE_MODE_INVALID", `Step "${step.id}" names no tool.`);
      }
      continue;
    }
    if (!Array.isArray(step.body) || step.body.length === 0) {
      throw createPrologueError("CODE_MODE_INVALID", `Step "${step.id}" loops over nothing.`);
    }
    assertShape(step.body, depth + 1, limits, seen);
  }
}

/**
 * 准备。**跑之前就把该失败的失败掉。**
 *
 * 求交在这里做：脚本里点名的工具不在这次 Run 的允许集里，整段拒绝，
 * 一次调用都不发。中途才发现的话，前面那几次已经是真副作用了——而
 * 人当初批的是「这一段」，不是它的前半截。
 */
export function prepareCodeScript(input: {
  readonly script: CodeScript;
  /** 这次 Run 真正开放的工具名单。**权限岛**。 */
  readonly allowed: readonly string[];
  readonly limits?: CodeLimits;
}): { readonly tools: readonly string[] } {
  const limits = input.limits ?? DEFAULT_CODE_LIMITS;
  if (!Array.isArray(input.script.steps) || input.script.steps.length === 0) {
    throw createPrologueError("CODE_MODE_INVALID", "That script has no steps.");
  }
  assertShape(input.script.steps, 1, limits, new Set());

  const named = toolsNamedIn(input.script);
  const allowed = new Set(input.allowed);
  const missing = named.filter((one) => !allowed.has(one));
  if (missing.length > 0) {
    /*
     * **一次说全。**
     *
     * 人要决定「这段脚本能不能跑」，得看见它一共点了几件够不着的，
     * 而不是补一件再撞一件。
     */
    throw createPrologueError(
      "CODE_MODE_TOOL_NOT_ALLOWED",
      `This run does not allow ${missing.map((one) => `"${one}"`).join(", ")}; the whole script was refused and nothing ran.`,
    );
  }
  return { tools: named };
}

/** 跑一次工具。**背后就是这一轮工具调用走的那条链。** */
export type CodeToolRunner = (input: {
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
}) => Promise<string>;

class Stopped extends Error {
  constructor(
    readonly stepId: string,
    readonly why: string,
    readonly kind: "failed" | "cancelled",
  ) {
    super(why);
  }
}

function resolve(
  value: CodeValue,
  results: ReadonlyMap<string, unknown>,
  item: unknown,
  stepId: string,
): unknown {
  if ("literal" in value) {
    return value.literal;
  }
  if ("item" in value) {
    return item;
  }
  if ("from" in value) {
    if (!results.has(value.from)) {
      /*
       * **只能引用已经跑过的那几步。**
       *
       * 引用一个还没跑的（或根本不存在的）步骤，如果悄悄当成
       * `undefined`，那次工具调用会带着一个空参数真的发出去。
       */
      throw new Stopped(
        stepId,
        `Step "${stepId}" reads "${value.from}", which has not run.`,
        "failed",
      );
    }
    return results.get(value.from);
  }
  if ("object" in value) {
    const out: Record<string, unknown> = {};
    for (const [key, one] of Object.entries(value.object)) {
      out[key] = resolve(one, results, item, stepId);
    }
    return out;
  }
  if ("list" in value) {
    return value.list.map((one) => resolve(one, results, item, stepId));
  }
  throw new Stopped(stepId, `Step "${stepId}" has a value this interpreter does not know.`, "failed");
}

/**
 * 跑一段脚本。
 *
 * **每一次调用逐个过同一道门**——不能因为「已经在脚本里了」就跳过
 * 策略求交。`run` 背后就是那道门。
 */
export async function runCodeScript(input: {
  readonly script: CodeScript;
  readonly allowed: readonly string[];
  readonly run: CodeToolRunner;
  /**
   * 现在几点。**走 Port**——上界要能在测试里拨快。
   *
   * 异步，因为 Host 时钟就是异步的；而且要的是**单调读数**：墙钟会
   * 往回跳（对时、夏令时），跳一下就能让一段超时的脚本又「没超」。
   */
  readonly now: () => Promise<number>;
  /** 取消。**每次调用之间问一次**——一次调用跑到一半不切断。 */
  readonly cancelled?: () => boolean;
  readonly limits?: CodeLimits;
}): Promise<CodeRun> {
  const limits = input.limits ?? DEFAULT_CODE_LIMITS;
  prepareCodeScript({ script: input.script, allowed: input.allowed, limits });

  /*
   * **清单和名单都在这里冻住。**
   *
   * 直接读活的数组，跑第一步的时候往里塞一步，那一步就跟着跑了。
   */
  const plan = Object.freeze(input.script.steps.map((one) => Object.freeze({ ...one })));
  const allowed = new Set(input.allowed);
  const startedAt = await input.now();

  const calls: CodeCallReceipt[] = [];
  const results = new Map<string, unknown>();
  let last: unknown;

  const walk = async (steps: readonly CodeStep[], item: unknown): Promise<void> => {
    for (const step of steps) {
      if (input.cancelled?.() === true) {
        throw new Stopped(step.id, "cancelled before this step", "cancelled");
      }
      if ((await input.now()) - startedAt > limits.maxMs) {
        throw new Stopped(step.id, `The script ran longer than ${limits.maxMs}ms.`, "failed");
      }
      if (!("call" in step)) {
        const over = resolve(step.forEach, results, item, step.id);
        if (!Array.isArray(over)) {
          throw new Stopped(step.id, `Step "${step.id}" loops over something that is not a list.`, "failed");
        }
        for (const one of over) {
          await walk(step.body, one);
        }
        continue;
      }
      if (calls.length >= limits.maxCalls) {
        /*
         * **超步数停下,已执行的不回滚也不重放。**
         *
         * 已经调过的那几次是真副作用；抹掉账不会把它们抹掉，重放会
         * 把它们再做一遍。
         */
        throw new Stopped(step.id, `The script tried more than ${limits.maxCalls} calls.`, "failed");
      }
      // **每一步临跑前再核一次名单。** 准备时那一遍查的是清单。
      if (!allowed.has(step.call)) {
        throw new Stopped(step.id, `Step "${step.id}" names "${step.call}", which this run does not allow.`, "failed");
      }
      const args: Record<string, unknown> = {};
      for (const [key, one] of Object.entries(step.args)) {
        args[key] = resolve(one, results, item, step.id);
      }
      let text: string;
      try {
        text = await input.run({ tool: step.call, args });
      } catch (error) {
        const message = redactPublicText(error instanceof Error ? error.message : String(error));
        // **失败的那一次也留回执**：它真的发生过。
        calls.push({
          stepId: step.id,
          tool: step.call,
          state: "failed",
          text: message,
        });
        const code = isPrologueError(error)
          ? error.code
          : typeof error === "object" && error !== null
            ? (error as { code?: unknown }).code
            : undefined;
        const reconcileRequired = isUnknownWriteError(error) || code === "EFFECT_RECONCILE_REQUIRED";
        if (reconcileRequired || code === "CANCELLED") {
          const prior = calls.slice(0, -1);
          if (reconcileRequired && prior.length > 0) {
            const mapped = errorFromUnknown(error);
            const summary = prior
              .map((one) => {
                const clean = redactPublicText(one.text);
                const clipped = clean.length > 160 ? `${clean.slice(0, 160)}…` : clean;
                return `${one.stepId} (${one.tool}): ${one.state === "failed" ? "failed — " : ""}${clipped}`;
              })
              .join("; ");
            const propagated = createPrologueError(
              mapped.code,
              `${mapped.safeMessage} (prior script steps already ran and were not undone: ${summary})`,
            );
            Object.defineProperty(propagated, "cause", { value: error, enumerable: false });
            Object.defineProperty(propagated, "priorCalls", { value: Object.freeze([...prior]), enumerable: false });
            markUnknownWriteError(propagated);
            throw propagated;
          }
          if (reconcileRequired) {
            markUnknownWriteError(error);
          }
          throw error;
        }
        throw new Stopped(step.id, message, "failed");
      }
      calls.push({ stepId: step.id, tool: step.call, state: "succeeded", text });
      results.set(step.id, text);
      last = text;
    }
  };

  let value: unknown;
  try {
    await walk(plan, undefined);
    value =
      input.script.result === undefined
        ? last
        : resolve(input.script.result, results, undefined, "result");
  } catch (error) {
    if (error instanceof Stopped) {
      return Object.freeze({
        state: error.kind,
        calls: Object.freeze(calls),
        result: undefined,
        stoppedAt: error.stepId,
        why: error.why,
      });
    }
    throw error;
  }

  const text = typeof value === "string" ? value : JSON.stringify(value ?? null);
  /*
   * **超限截字，不抛错。** 抛错的话前面那几次真副作用的回执跟着丢掉，模型看到「脚本失败了」会照着重做一遍。
   * 截过就明说（省略那一行 + `resultTruncated`）：截过的看起来不能和完整的一样。
   */
  const clip = clipHeadTail(text, { maxLines: Number.POSITIVE_INFINITY, maxUnits: limits.maxResultChars, unit: "chars" });
  if (clip !== undefined) {
    return Object.freeze({
      state: "succeeded" as const,
      calls: Object.freeze(calls),
      result: [...(clip.head === "" ? [] : [clip.head]), clip.omission, ...(clip.tail === "" ? [] : [clip.tail])].join("\n"),
      resultTruncated: true,
    });
  }
  return Object.freeze({ state: "succeeded" as const, calls: Object.freeze(calls), result: value });
}
