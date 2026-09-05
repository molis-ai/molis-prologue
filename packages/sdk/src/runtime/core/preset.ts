import { createPrologueError } from "../../kernel/core/index.js";
import type { RetryPolicy } from "../../model/core/index.js";

/**
 * 装配预设。默认预设零配置可用，只装「跑到第一个真实结果」所需的最小模块。
 *
 * - `model-only`：只安全地调模型。Agent 与工作区入口不可用。
 * - `typed-function`：加上有输入输出合同的 AI 函数。
 * - `local-agent`：开放 Agent——读改本地项目、用工具。
 */
export type RuntimePreset = "model-only" | "typed-function" | "local-agent";

/**
 * 这次装配了哪些域。**未装配的域入口就是不可用**，不是「调了没反应」，
 * 也不是静默换成另一套。
 */
/**
 * Runtime 的运行默认。**这是 Runtime 的默认，不是某个 Character 的人格。**
 *
 * 分开是因为两者的生命周期不同：档案换了不该动 Runtime 的并发上限，
 * 而 Runtime 换了默认也不该改写某个角色的设定。
 */
export interface RuntimeDefaults {
  /** 同一 Session 同时能跑多少 Agent。**默认保守**：一个。 */
  readonly maxConcurrentAgents: number;
  /** 子任务默认用哪个模型（精确引用）。不给就回落到这次开跑指定的。 */
  readonly subagentModel: string | undefined;
  /** 子任务默认推理力度。**模型不支持这一档时发出前失败**，不静默降级。 */
  readonly subagentEffort: "low" | "medium" | "high" | undefined;
  /** 打断时给模型看的那句说明。 */
  readonly interruptNotice: string;
  /**
   * 模型调用的退避策略。**只有模型这一层用它**——工具和命令的重试
   * 归副作用链，不共用这套数。
   */
  readonly retry: RetryPolicy;
}

/** 默认保守。想并发、想给子任务换模型，都得显式配。 */
export const DEFAULT_RUNTIME_DEFAULTS: RuntimeDefaults = Object.freeze({
  maxConcurrentAgents: 1,
  subagentModel: undefined,
  subagentEffort: undefined,
  interruptNotice: "The person interrupted this turn. Stop what you were doing and read what they said.",
  // 默认只补发一次，而且只在对方明说安全的时候。
  retry: Object.freeze({ maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 20_000 }),
});

export interface AssembledModules {
  readonly model: boolean;
  readonly typedFunction: boolean;
  readonly agent: boolean;
  readonly workspace: boolean;
}

/**
 * 硬边界不是槽。这几样不能被关掉，也不能换成另一套实现——
 * 它们是笼子本身，不是笼子里的摆设。
 */
export const HARD_BOUNDARIES = [
  "effect-chain",
  "pending-approval",
  "host-enforcement",
  "single-writer",
  "system-tool-atoms",
] as const;

export type HardBoundary = (typeof HARD_BOUNDARIES)[number];

const PRESETS: Readonly<Record<RuntimePreset, AssembledModules>> = {
  "model-only": { model: true, typedFunction: false, agent: false, workspace: false },
  "typed-function": { model: true, typedFunction: true, agent: false, workspace: false },
  "local-agent": { model: true, typedFunction: true, agent: true, workspace: true },
};

/**
 * 解析预设并冻住。想关硬边界就在这里失败——创建失败，
 * 而不是先建出一个少了笼子的 Runtime。
 */
export function resolvePreset(
  preset: RuntimePreset,
  disable: readonly string[] = [],
): AssembledModules {
  const locked = disable.filter((name) => (HARD_BOUNDARIES as readonly string[]).includes(name));
  if (locked.length > 0) {
    throw createPrologueError(
      "RUNTIME_HARD_BOUNDARY_LOCKED",
      `These are hard boundaries, not slots, and cannot be turned off: ${locked.join(", ")}.`,
    );
  }
  const assembled = PRESETS[preset];
  if (assembled === undefined) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", `Unknown runtime preset "${preset}".`);
  }
  return assembled;
}

/** 未装配的域入口调用前核对。不可用就抛，外部副作用为零。 */
export function assertAssembled(
  assembled: AssembledModules,
  domain: keyof AssembledModules,
  what: string,
): void {
  if (assembled[domain]) {
    return;
  }
  throw createPrologueError(
    "RUNTIME_MODULE_UNAVAILABLE",
    `${what} needs the "${domain}" module, which this Runtime's preset did not assemble.`,
  );
}
