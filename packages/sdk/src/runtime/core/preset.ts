import { createPrologueError } from "../../kernel/core/index.js";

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
