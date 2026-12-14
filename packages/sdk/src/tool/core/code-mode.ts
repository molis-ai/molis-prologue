import { armBoundedTimeout, createPrologueError, redactPublicText } from "../../kernel/core/index.js";
import { clipHeadTail } from "./head-tail.js";
import { type StepOutput, receiptText, rethrowStepInterruption, runWithStepReceipts } from "./step-failure.js";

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
  /** 调用方选定的总调用次数，循环共用。 */
  readonly maxCalls: number;
  /** 步骤间检查的单调耗时。 */
  readonly maxMs: number;
  /** 交回去的那份最多多少字。超了留开头一半、结尾一半，中间一行省略说明（`resultTruncated`）。 */
  readonly maxResultChars: number;
  /** 调用方选定的嵌套深度，顶层为一层。 */
  readonly maxDepth: number;
}

type CodeBudget = Omit<CodeLimits, "maxResultChars">;

export const DEFAULT_CODE_BUDGET: CodeBudget = Object.freeze({ maxCalls: Infinity, maxMs: Infinity, maxDepth: Infinity });
export const DEFAULT_CODE_LIMITS: CodeLimits = Object.freeze({ ...DEFAULT_CODE_BUDGET, maxResultChars: Infinity });

function budgetValue(value: number | undefined, below: number): number {
  if (value === Infinity) return value;
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(Math.floor(value), Number.MAX_SAFE_INTEGER) : below;
}

export function resolveCodeBudget(requested?: Partial<CodeBudget>, below = DEFAULT_CODE_BUDGET): CodeBudget {
  if (requested === undefined) return below;
  return Object.freeze({
    maxCalls: budgetValue(requested.maxCalls, below.maxCalls),
    maxMs: budgetValue(requested.maxMs, below.maxMs),
    maxDepth: budgetValue(requested.maxDepth, below.maxDepth),
  });
}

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

/** Read and execution share the same declaration order and shape rules. */
function inspectScript(script: CodeScript, limits: CodeBudget, source = script) {
  if (!Array.isArray(script?.steps) || script.steps.length === 0) {
    throw createPrologueError("CODE_MODE_INVALID", "That script has no steps.");
  }
  const calls = new Map<string, Extract<CodeStep, { call: string }>>();
  const names = new Set<string>();
  const ids = new Set<string>();
  // Check the captured values. A live reference may only stop a changed call, never add one.
  const stack = [{ steps: script.steps.values(), originals: source.steps.values() }];
  while (stack.length) {
    if (stack.length > limits.maxDepth) {
      throw createPrologueError("CODE_MODE_INVALID", `That script nests ${stack.length} levels deep; the limit is ${limits.maxDepth}.`);
    }
    const frame = stack[stack.length - 1]!;
    const next = frame.steps.next();
    if (next.done) { stack.pop(); continue; }
    const step: CodeStep = next.value;
    const original: CodeStep | undefined = frame.originals.next().value;
    if (!step || typeof step !== "object" || typeof step.id !== "string" || !step.id.length) {
      throw createPrologueError("CODE_MODE_INVALID", "Every step needs an id.");
    }
    if (ids.has(step.id)) throw createPrologueError("CODE_MODE_INVALID", `Two steps share the id "${step.id}".`);
    ids.add(step.id);
    if ("call" in step) {
      if (typeof step.call !== "string" || !step.call.length) {
        throw createPrologueError("CODE_MODE_INVALID", `Step "${step.id}" names no tool.`);
      }
      if (typeof step.args !== "object" || !step.args || Array.isArray(step.args)) {
        throw createPrologueError("CODE_MODE_INVALID", `Step "${step.id}" needs an argument object.`);
      }
      if (!original || !("call" in original) || original.call !== step.call) {
        throw createPrologueError("CODE_MODE_INVALID", "A tool changed during script preparation.");
      }
      calls.set(step.id, original);
      names.add(step.call);
    } else {
      if (!Array.isArray(step.body) || !step.body.length || !step.forEach || typeof step.forEach !== "object") {
        throw createPrologueError("CODE_MODE_INVALID", `Step "${step.id}" loops over nothing.`);
      }
      if (!original || !("body" in original) || !Array.isArray(original.body)) {
        throw createPrologueError("CODE_MODE_INVALID", "A loop changed during script preparation.");
      }
      stack.push({ steps: step.body.values(), originals: original.body.values() });
    }
  }
  return { calls, tools: Object.freeze([...names]) };
}

export function toolsNamedIn(script: CodeScript): readonly string[] {
  return inspectScript(script, DEFAULT_CODE_LIMITS).tools;
}

interface ScriptRequest {
  readonly script: CodeScript;
  readonly allowed: readonly string[];
  readonly limits?: Partial<CodeLimits>;
}

/** Preflight every referenced tool before the first effect. */
function approve(input: ScriptRequest, limits: CodeBudget, source?: CodeScript) {
  const declared = inspectScript(input.script, limits, source);
  const named = declared.tools;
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
  return declared;
}

export function prepareCodeScript(input: ScriptRequest): { readonly tools: readonly string[] } {
  return { tools: approve(input, resolveCodeBudget(input.limits)).tools };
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

// Scheduling cadence only. On a sustained list walk this gives pending UI
// and Host cancellation events a turn without a timer on every iteration.
const stepsPerYield = 4096;
const outsideLoop = Symbol("outside a script iteration");

function resolve(
  value: CodeValue,
  results: ReadonlyMap<string, unknown>,
  item: unknown,
  stepId: string,
  ancestors?: Set<CodeValue>,
): unknown {
  if (!value || typeof value !== "object") {
    throw new Stopped(stepId, `Step "${stepId}" needs a value expression.`, "failed");
  }
  if ("literal" in value) {
    return value.literal;
  }
  if ("item" in value) {
    if (value.item !== true || item === outsideLoop) {
      throw new Stopped(stepId, `Step "${stepId}" can only use {item:true} in a loop body.`, "failed");
    }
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
  const active = ancestors ?? new Set<CodeValue>();
  if (active.has(value)) throw new Stopped(stepId, `Step "${stepId}" has a circular expression.`, "failed");
  active.add(value);
  const nested = (one: CodeValue) => resolve(one, results, item, stepId, active);
  try {
    if ("object" in value && value.object && typeof value.object === "object" && !Array.isArray(value.object)) {
      return Object.fromEntries(Object.entries(value.object).map(([key, one]) => [key, nested(one)]));
    }
    if ("list" in value && Array.isArray(value.list)) return value.list.map(nested);
  } finally {
    active.delete(value);
  }
  throw new Stopped(stepId, `Step "${stepId}" has a value this interpreter does not know.`, "failed");
}

async function readScriptTime(now: () => Promise<number>, signal: AbortSignal | undefined): Promise<number> {
  let interrupt: (() => void) | undefined;
  try {
    if (!signal) return await now();
    const halted = new Promise<number>(resolve => {
      interrupt = () => resolve(NaN);
      signal.addEventListener("abort", interrupt, { once: true });
    });
    return await Promise.race([now(), halted]);
  } catch {
    return NaN;
  } finally {
    if (interrupt) signal?.removeEventListener("abort", interrupt);
  }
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
   * 只在显式 maxMs 有限时需要。
   *
   * 异步，因为 Host 时钟就是异步的；而且要的是**单调读数**：墙钟会
   * 往回跳（对时、夏令时），跳一下就能让一段超时的脚本又「没超」。
   */
  readonly now?: () => Promise<number>;
  /** 取消。**每次调用之间问一次**——一次调用跑到一半不切断。 */
  readonly cancelled?: () => boolean;
  readonly limits?: Partial<CodeLimits>;
}): Promise<CodeRun> {
  return runScopedCodeScript(input);
}

export async function runScopedCodeScript(input: Omit<Parameters<typeof runCodeScript>[0], "run"> & {
  readonly run: (request: Parameters<CodeToolRunner>[0]) => Promise<StepOutput>;
}, signal?: AbortSignal): Promise<CodeRun> {
  const limits = resolveCodeBudget(input.limits);
  const maxResultChars = budgetValue(input.limits?.maxResultChars, DEFAULT_CODE_LIMITS.maxResultChars);
  const { script, allowed, run, now, cancelled } = input;
  let plan: CodeScript;
  try { plan = structuredClone(script); }
  catch { throw createPrologueError("CODE_MODE_INVALID", "The script could not be captured before execution."); }
  const declared = approve({ script: plan, allowed }, limits, script);
  const clock = Number.isFinite(limits.maxMs) ? now : undefined;
  if (Number.isFinite(limits.maxMs) && typeof clock !== "function") {
    throw createPrologueError("CODE_MODE_INVALID", "Provide a monotonic clock for an explicit maxMs budget.");
  }
  const checkCancellation = (id: string) => {
    if (signal?.aborted || cancelled?.() === true) throw new Stopped(id, "cancelled before this step", "cancelled");
  };
  let startedAt: number | undefined;
  let previous: number | undefined;
  const calls: CodeCallReceipt[] = [];
  const results = new Map<string, unknown>();
  let last: unknown;

  let sinceYield = 0;
  const walk = async (steps: readonly CodeStep[], item: unknown): Promise<void> => {
    for (const step of steps) {
      if ((signal || cancelled) && ++sinceYield >= stepsPerYield) {
        sinceYield = 0;
        await new Promise<void>(resume => armBoundedTimeout(0, resume, { keepAlive: true }));
      }
      checkCancellation(step.id);
      if (clock) {
        if (startedAt === undefined) {
          startedAt = limits.maxMs === 0 ? 0 : await readScriptTime(clock, signal);
          checkCancellation(step.id);
          previous = startedAt;
        }
        const at = limits.maxMs === 0 || !Number.isFinite(startedAt) ? startedAt : await readScriptTime(clock, signal);
        checkCancellation(step.id);
        if (!Number.isFinite(at) || at < (previous ?? startedAt)) {
          throw new Stopped(step.id, "The monotonic clock could not verify the script deadline.", "failed");
        }
        previous = at;
        if (at - startedAt >= limits.maxMs) {
          throw new Stopped(step.id, `The script reached its ${limits.maxMs}ms deadline.`, "failed");
        }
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
      if (declared.calls.get(step.id)?.call !== step.call) {
        throw new Stopped(step.id, `This run does not allow changing the tool of step "${step.id}" after preflight.`, "failed");
      }
      const args = Object.fromEntries(Object.entries(step.args).map(
        ([key, one]) => [key, resolve(one, results, item, step.id)],
      ));
      let output: StepOutput;
      try {
        output = await run({ tool: step.call, args: structuredClone(args) });
      } catch (error) {
        rethrowStepInterruption(error, calls);
        const message = redactPublicText(error instanceof Error ? error.message : String(error));
        // **失败的那一次也留回执**：它真的发生过。
        calls.push({
          stepId: step.id,
          tool: step.call,
          state: "failed",
          text: message,
        });
        throw new Stopped(step.id, message, "failed");
      }
      const receipt = receiptText(output);
      const { text } = receipt;
      calls.push({ stepId: step.id, tool: step.call, state: "succeeded", ...receipt });
      results.set(step.id, text);
      last = text;
    }
  };

  let value: unknown;
  try {
    await runWithStepReceipts(signal, () => calls, () => walk(plan.steps, outsideLoop));
    value =
      plan.result === undefined
        ? last
        : resolve(plan.result, results, outsideLoop, "result");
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

  const completed = Object.freeze({ state: "succeeded" as const, calls: Object.freeze(calls), result: value });
  if (maxResultChars === Infinity) return completed;
  let text: string;
  try { text = typeof value === "string" ? value : JSON.stringify(value ?? null); }
  catch {
    return Object.freeze({ ...completed, result: "Result preview unavailable for this value.", resultTruncated: true });
  }
  /*
   * **超限截字，不抛错。** 抛错的话前面那几次真副作用的回执跟着丢掉，模型看到「脚本失败了」会照着重做一遍。
   * 截过就明说（省略那一行 + `resultTruncated`）：截过的看起来不能和完整的一样。
   */
  const clip = clipHeadTail(text, { maxLines: Number.POSITIVE_INFINITY, maxUnits: maxResultChars, unit: "chars" });
  if (clip !== undefined) {
    return Object.freeze({
      ...completed,
      result: [...(clip.head === "" ? [] : [clip.head]), clip.omission, ...(clip.tail === "" ? [] : [clip.tail])].join("\n"),
      resultTruncated: true,
    });
  }
  return completed;
}
