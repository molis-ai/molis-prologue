import { createPrologueError } from "../../kernel/core/index.js";
import { boundLimit } from "./entries.js";

/**
 * 在会话上登记一个「**干到做成为止**」的目标。
 *
 * 目标还活着的时候，循环**不许自然收工**——模型说「我做完了」不算数，
 * 得按证据关掉。参考引擎里的「keep going until done」多数只是提示词
 * 里的一句话，模型说停就停；这里把它做成引擎的状态。
 *
 * 和 `orchestration/goal` 不是一回事：那一册管产品意义上的 Goal 树和
 * 验收，这一册只管**这一条会话的循环什么时候允许停**。
 */

/** 关闭条件。**只能引用真实回执**，不能引用模型的自述。 */
export type ObjectiveCondition =
  /**
   * 至少改过这么多个文件。不点名路径就是「改过任何文件」。
   *
   * 判据是**写入回执**，不是模型说它改了。
   */
  | Readonly<{ kind: "changed-files"; minimum?: number; paths?: readonly string[] }>
  /**
   * 这个命令跑过而且**退出码是 0**。
   *
   * 「所有测试通过」就是这一条：模型跑完一轮说完成了，但证据里没有
   * 命令回执，循环就不收，继续下一轮。
   */
  | Readonly<{
    kind: "checks-passed";
    executable: string;
    argv?: readonly string[];
    /**
     * `true` 时 `argv` 是前缀：跑过的命令以这几个参数开头即可（例如 `["test"]` 认 `test --run`）。
     * 缺省逐个参数完全相等。
     */
    argvPrefix?: boolean;
  }>;

export type ObjectiveState =
  /** 还活着，循环不许自然收工。 */
  | "open"
  /** 条件成立了，可以收工。 */
  | "met"
  /** 反复卡死到上限，**停下来交给人**。 */
  | "stalled"
  /** 人关掉的。 */
  | "closed";

export interface SessionObjective {
  /** 有界描述，给人看的。 */
  readonly description: string;
  readonly conditions: readonly ObjectiveCondition[];
  readonly state: ObjectiveState;
  /**
   * 连着多少轮没有任何进展。
   *
   * **跟着会话落盘**：重启后接着算，不重新开始计——不然一次崩溃就等于
   * 把卡死计数清零，而那正是「无限烧预算」的入口。
   */
  readonly stalledTurns: number;
  /** 卡到这么多轮就停下来交给人。 */
  readonly maxStalledTurns: number;
}

/** 目标的描述与条件上限。装配根按 `config.session` 发下来——换一个场景这两个数会变。 */
export interface ObjectiveLimits {
  /** 描述最长多少字；超了截断。 */
  readonly maxChars: number;
  /** 最多几条关闭条件；超了拒——丢掉一条条件等于让目标更容易「做完」。 */
  readonly maxConditions: number;
}

export const DEFAULT_OBJECTIVE_LIMITS: ObjectiveLimits = Object.freeze({ maxChars: 500, maxConditions: 8 });
/** 默认卡到几轮就交给人。**不能无限烧预算。** */
export const DEFAULT_MAX_STALLED_TURNS = 3;

export interface ObjectiveInput {
  readonly description: string;
  readonly conditions: readonly ObjectiveCondition[];
  readonly maxStalledTurns?: number;
}

export function assertObjective(input: ObjectiveInput, limits: ObjectiveLimits = DEFAULT_OBJECTIVE_LIMITS): SessionObjective {
  const trimmed = input.description.trim();
  if (trimmed.length === 0) {
    throw createPrologueError(
      "SESSION_OBJECTIVE_INVALID",
      "An objective needs a description a person can read.",
    );
  }
  // 描述是给人看的，超长截断（不拆代理对），不拒登记。
  const maxChars = boundLimit(limits.maxChars, DEFAULT_OBJECTIVE_LIMITS.maxChars);
  const maxConditions = boundLimit(limits.maxConditions, DEFAULT_OBJECTIVE_LIMITS.maxConditions);
  const chars = Array.from(trimmed);
  const description = chars.length > maxChars ? chars.slice(0, maxChars).join("").trimEnd() : trimmed;
  if (input.conditions.length === 0) {
    /*
     * **没有关闭条件的目标是关不掉的。**
     *
     * 它会让循环一直跑到卡死上限，然后以「卡住了」收场——而真正的
     * 毛病是登记的时候就没说清楚「做成」长什么样。当场报出来。
     */
    throw createPrologueError(
      "SESSION_OBJECTIVE_INVALID",
      "An objective needs at least one condition; otherwise nothing can ever close it.",
    );
  }
  if (input.conditions.length > maxConditions) {
    throw createPrologueError(
      "SESSION_OBJECTIVE_INVALID",
      `An objective may not carry more than ${maxConditions} conditions.`,
    );
  }
  const maxStalledTurns = input.maxStalledTurns ?? DEFAULT_MAX_STALLED_TURNS;
  if (!Number.isInteger(maxStalledTurns) || maxStalledTurns < 1) {
    throw createPrologueError(
      "SESSION_OBJECTIVE_INVALID",
      "An objective must give up after a whole number of stalled turns, at least one.",
    );
  }
  return Object.freeze({
    description,
    conditions: Object.freeze(input.conditions.map((one) => Object.freeze({ ...one }))),
    state: "open" as const,
    stalledTurns: 0,
    maxStalledTurns,
  });
}

/**
 * 目标判定要读的证据——**只是它读的那几个字段**。
 *
 * 证据账本（`observability`）的 `CompletionEvidence` 结构上满足它。这里自己
 * 声明窄口、不 import 那一册：内核层不依赖模块层，两边由装配根接线。
 */
export interface ObjectiveEvidence {
  readonly changes: readonly { readonly path: string }[];
  readonly checks: readonly {
    readonly executable: string;
    readonly argv: readonly string[];
    readonly exitCode: number | undefined;
    readonly timedOut: boolean;
  }[];
}

/** 逐个参数比，不拼成一行再比（`["a b"]` 和 `["a", "b"]` 是两条命令）。 */
function argvMatches(condition: Extract<ObjectiveCondition, { kind: "checks-passed" }>, argv: readonly string[]): boolean {
  const expected = condition.argv;
  if (expected === undefined) return true;
  if (condition.argvPrefix === true ? argv.length < expected.length : argv.length !== expected.length) return false;
  return expected.every((one, index) => argv[index] === one);
}

/** 一条条件成没成立。**只看证据。** */
function conditionMet(condition: ObjectiveCondition, evidence: ObjectiveEvidence): boolean {
  if (condition.kind === "changed-files") {
    const changed =
      condition.paths === undefined
        ? evidence.changes
        : evidence.changes.filter((one) => condition.paths?.includes(one.path) === true);
    return changed.length >= (condition.minimum ?? 1);
  }
  return evidence.checks.some(
    (one) =>
      one.executable === condition.executable &&
      argvMatches(condition, one.argv) &&
      // **跑过不等于过了。** 超时和非零退出都不算。
      !one.timedOut &&
      one.exitCode === 0,
  );
}

export interface ObjectiveVerdict {
  /** 这一轮循环可不可以收工。 */
  readonly mayFinish: boolean;
  /** 还差哪几条。给人看，也塞回给模型看。 */
  readonly missing: readonly string[];
  /** 卡死到上限了：**停下来说明卡在哪，不假装完成**。 */
  readonly giveUp: boolean;
  readonly next: SessionObjective;
}

/** 一条条件写成一句人话。**不含正文**，只说形状。 */
export function describeCondition(condition: ObjectiveCondition): string {
  if (condition.kind === "changed-files") {
    const where = condition.paths === undefined ? "any file" : condition.paths.join(", ");
    return `a real write receipt for ${condition.minimum ?? 1} of: ${where}`;
  }
  const argv = condition.argv === undefined ? "" : ` ${condition.argv.join(" ")}`;
  const more = condition.argvPrefix === true && condition.argv !== undefined ? " (or more arguments)" : "";
  return `a real command receipt for "${condition.executable}${argv}"${more} exiting 0`;
}

/**
 * 一轮结束时判一次。
 *
 * `progressed` 说的是**这一轮有没有往前走**（有新的回执）。没往前走就
 * 加一次卡死计数；往前走了就清零——「卡死」说的是原地打转，不是慢。
 */
export function judgeObjective(input: {
  readonly objective: SessionObjective;
  readonly evidence: ObjectiveEvidence;
  readonly progressed: boolean;
}): ObjectiveVerdict {
  const { objective } = input;
  if (objective.state !== "open") {
    // 已经关掉或者已经放弃的，不再拦。
    return Object.freeze({ mayFinish: true, missing: [], giveUp: false, next: objective });
  }

  const missing = objective.conditions
    .filter((one) => !conditionMet(one, input.evidence))
    .map((one) => describeCondition(one));

  if (missing.length === 0) {
    return Object.freeze({
      mayFinish: true,
      missing: [],
      giveUp: false,
      next: Object.freeze({ ...objective, state: "met" as const, stalledTurns: 0 }),
    });
  }

  /*
   * 没达成。**卡死计数只在「这一轮什么也没往前推」时才加。**
   *
   * 按轮数一律加的话，一个正在稳步干活的循环也会被判成卡死——那时
   * 停下来交给人，人看到的是一个进展良好却被掐掉的任务。
   */
  const stalledTurns = input.progressed ? 0 : objective.stalledTurns + 1;
  const giveUp = stalledTurns >= objective.maxStalledTurns;
  return Object.freeze({
    // 放弃的时候**也允许收工**——但那是「卡住了」，不是「做完了」，
    // 由 `giveUp` 分开说。假装完成比停下来坏得多。
    mayFinish: giveUp,
    missing: Object.freeze(missing),
    giveUp,
    next: Object.freeze({
      ...objective,
      stalledTurns,
      ...(giveUp ? { state: "stalled" as const } : {}),
    }),
  });
}
