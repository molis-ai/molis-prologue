import { createPrologueError } from "../../kernel/core/index.js";
import { isPlainRecord, isStringArray } from "../../host/core/index.js";
import { boundLimit, plainJson, type EntryValue } from "./entries.js";

/**
 * 在会话上登记一个「**干到做成为止**」的目标。
 *
 * 目标还活着的时候，循环**不许自然收工**——模型说「我做完了」不算数，
 * 得按证据关掉。参考引擎里的「keep going until done」多数只是提示词
 * 里的一句话，模型说停就停；这里把它做成引擎的状态。
 *
 * 产品目标树与业务验收由 App 拥有。这里定义这条会话的停止条件。
 */

/** 关闭条件。**只能引用真实回执**，不能引用模型的自述。 */
export type ObjectiveCheck = "met" | "continue" | "park" | "stalled";
export interface ObjectiveVerification {
  readonly status: ObjectiveCheck;
  /** Opaque progress marker. Only equality is meaningful to the SDK. */
  readonly progressDigest?: string;
}

export type ObjectiveCondition =
  | Readonly<{ kind: "verifier"; verifierId: string; params?: EntryValue; label?: string }>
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
  /** Original text, including whitespace and trailing constraints. */
  readonly description: string;
  /** Present only when the display budget omits part of the original. */
  readonly descriptionPreview?: Readonly<{ text: string; truncated: true }>;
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
  /** 目标预览码点数，原文不截断。 */
  readonly maxChars: number;
  /** 最多几条关闭条件；超了拒——丢掉一条条件等于让目标更容易「做完」。 */
  readonly maxConditions: number;
}

export const DEFAULT_OBJECTIVE_LIMITS: ObjectiveLimits = Object.freeze({ maxChars: 500, maxConditions: Number.MAX_SAFE_INTEGER });
/** 默认卡到几轮就交给人。**不能无限烧预算。** */
export const DEFAULT_MAX_STALLED_TURNS = 3;

export interface ObjectiveInput {
  readonly description: string;
  readonly conditions: readonly ObjectiveCondition[];
  readonly maxStalledTurns?: number;
}

const positiveCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function isCondition(value: unknown): value is ObjectiveCondition {
  if (!isPlainRecord(value)) return false;
  if (value.kind === "verifier") return typeof value.verifierId === "string" && !!value.verifierId.trim() &&
    (value.label === undefined || typeof value.label === "string");
  if (value.kind === "changed-files") return (value.minimum === undefined || Number.isFinite(value.minimum)) &&
    (value.paths === undefined || isStringArray(value.paths));
  return value.kind === "checks-passed" && typeof value.executable === "string" &&
    (value.argv === undefined || isStringArray(value.argv)) &&
    (value.argvPrefix === undefined || typeof value.argvPrefix === "boolean");
}

const isConditions = (value: unknown): value is readonly ObjectiveCondition[] => {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (const item of value) if (!isCondition(item)) return false;
  return true;
};

/** A readable stored condition need not be a valid proof of completion. */
export function assertReceiptConditions(conditions: readonly ObjectiveCondition[]): void {
  for (const condition of conditions) {
    if (condition.kind === "verifier") continue;
    if (condition.kind === "changed-files" ? !positiveCount(condition.minimum ?? 1) : !condition.executable.trim()) {
      throw createPrologueError("SESSION_OBJECTIVE_INVALID", "Replace or close this objective. A file count must be positive and a check needs a command.");
    }
  }
}

/** Version of the session row the last objective edit was based on. Not a public goal field. */
export type StoredObjective = Omit<SessionObjective, "descriptionPreview"> & { readonly changedAt?: number };

export function isStoredObjective(value: unknown): value is StoredObjective {
  return isPlainRecord(value) && typeof value.description === "string" && value.description.trim() !== "" &&
    (value.changedAt === undefined || positiveCount(value.changedAt)) &&
    isConditions(value.conditions) && (value.state === "open" || value.state === "met" || value.state === "stalled" || value.state === "closed") &&
    positiveCount(value.maxStalledTurns) && (value.stalledTurns === 0 || positiveCount(value.stalledTurns));
}

function snapshotParams(raw: unknown): EntryValue {
  try { return plainJson(raw, "params", 0, new Set(), true); }
  catch { throw createPrologueError("SESSION_OBJECTIVE_INVALID", "Verifier parameters must be plain JSON data."); }
}

function snapshotCondition(condition: ObjectiveCondition): ObjectiveCondition {
  if (condition.kind === "verifier") {
    const { kind, verifierId, label, params } = condition;
    return Object.freeze({ kind, verifierId, ...(label === undefined ? {} : { label }),
      ...(params === undefined ? {} : { params: snapshotParams(params) }) });
  }
  if (condition.kind === "changed-files") {
    const { kind, minimum, paths } = condition;
    return Object.freeze({ kind, ...(minimum === undefined ? {} : { minimum }),
      ...(paths === undefined ? {} : { paths: Object.freeze([...paths]) }) });
  }
  const { kind, executable, argv, argvPrefix } = condition;
  return Object.freeze({ kind, executable, ...(argv === undefined ? {} : { argv: Object.freeze([...argv]) }),
    ...(argvPrefix === undefined ? {} : { argvPrefix }) });
}

/** Derive the display projection from the one stored original. Never scan the entire text just to clip a prefix. */
export function snapshotObjective(objective: StoredObjective, limits: ObjectiveLimits = DEFAULT_OBJECTIVE_LIMITS): SessionObjective {
  const { description, conditions, state, stalledTurns, maxStalledTurns } = objective;
  const max = boundLimit(limits.maxChars, DEFAULT_OBJECTIVE_LIMITS.maxChars);
  const snapshot = { description, conditions: Object.freeze(conditions.map(snapshotCondition)), state, stalledTurns, maxStalledTurns };
  if (description.length > max) {
    let end = 0, count = 0;
    for (const point of description) {
      if (count === max) {
        return Object.freeze({ ...snapshot, descriptionPreview: Object.freeze({ text: description.slice(0, end), truncated: true as const }) });
      }
      count++;
      end += point.length;
    }
  }
  return Object.freeze(snapshot);
}

export function assertObjective(input: ObjectiveInput, limits: ObjectiveLimits = DEFAULT_OBJECTIVE_LIMITS): SessionObjective {
  if (typeof input.description !== "string" || input.description.trim() === "") {
    throw createPrologueError(
      "SESSION_OBJECTIVE_INVALID",
      "An objective needs a description a person can read.",
    );
  }
  const maxConditions = boundLimit(limits.maxConditions, DEFAULT_OBJECTIVE_LIMITS.maxConditions);
  if (!isConditions(input.conditions)) {
    throw createPrologueError("SESSION_OBJECTIVE_INVALID", "An objective needs one or more valid receipt conditions.");
  }
  if (input.conditions.length > maxConditions) {
    throw createPrologueError(
      "SESSION_OBJECTIVE_INVALID",
      `An objective may not carry more than ${maxConditions} conditions.`,
    );
  }
  assertReceiptConditions(input.conditions);
  const maxStalledTurns = input.maxStalledTurns ?? DEFAULT_MAX_STALLED_TURNS;
  if (!positiveCount(maxStalledTurns)) {
    throw createPrologueError(
      "SESSION_OBJECTIVE_INVALID",
      "An objective must give up after a whole number of stalled turns, at least one.",
    );
  }
  return snapshotObjective({
    description: input.description,
    conditions: input.conditions,
    state: "open",
    stalledTurns: 0,
    maxStalledTurns,
  }, limits);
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
    readonly cancelled?: boolean;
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
function conditionMet(condition: Exclude<ObjectiveCondition, { kind: "verifier" }>, evidence: ObjectiveEvidence): boolean {
  if (condition.kind === "changed-files") {
    const changed =
      condition.paths === undefined
        ? evidence.changes
        : evidence.changes.filter((one) => condition.paths?.includes(one.path) === true);
    return new Set(changed.map(one => one.path)).size >= (condition.minimum ?? 1);
  }
  return evidence.checks.some(
    (one) =>
      one.executable === condition.executable &&
      argvMatches(condition, one.argv) &&
      // **跑过不等于过了。** 超时和非零退出都不算。
      !one.timedOut && !one.cancelled &&
      one.exitCode === 0,
  );
}

export interface ObjectiveVerdict {
  readonly status: ObjectiveCheck;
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
  if (condition.kind === "verifier") return condition.label ?? `application check ${condition.verifierId}`;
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
  readonly decisions?: ReadonlyMap<number, ObjectiveCheck>;
  readonly progressed: boolean;
}): ObjectiveVerdict {
  const { objective } = input;
  if (objective.state !== "open") {
    // 已经关掉或者已经放弃的，不再拦。
    return Object.freeze({ status: "park" as const, mayFinish: true, missing: [], giveUp: false, next: objective });
  }

  assertReceiptConditions(objective.conditions);
  const missing: string[] = [];
  let stalled = false;
  for (const [index, condition] of objective.conditions.entries()) {
    const result = condition.kind === "verifier" ? input.decisions?.get(index) :
      conditionMet(condition, input.evidence) ? "met" : "continue";
    if (result === undefined) throw createPrologueError("SESSION_OBJECTIVE_INVALID", "No decision for an application check.");
    if (result === "park") return { status: result, mayFinish: true, missing: [], giveUp: false, next: objective };
    if (result === "stalled") stalled = true;
    if (result !== "met") missing.push(describeCondition(condition));
  }
  if (missing.length === 0) {
    return Object.freeze({
      status: "met" as const,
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
  const giveUp = stalled || stalledTurns >= objective.maxStalledTurns;
  return Object.freeze({
    // 放弃的时候**也允许收工**——但那是「卡住了」，不是「做完了」，
    // 由 `giveUp` 分开说。假装完成比停下来坏得多。
    status: giveUp ? "stalled" as const : "continue" as const,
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
