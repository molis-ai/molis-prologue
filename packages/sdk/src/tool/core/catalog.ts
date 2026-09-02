import { createPrologueError } from "../../kernel/core/index.js";
import type { EffectKind } from "../../effect-policy/core/index.js";

/** 幂等边界。**未声明就是非幂等**，非幂等的结果未知时不自动重做。 */
export type ToolIdempotency = "pure" | "caller-key" | "none";

/**
 * 一条工具登记。**目录不含 execute**——目录回答「有哪些、什么形状」，
 * 不回答「怎么跑」。列出即执行是这一块明确不学的。
 */
export interface ToolRegistration {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  /** JSON Schema 形状。调用前按它核参数。 */
  readonly parameters: Readonly<Record<string, unknown>>;
  /** 这个工具会造成哪一类副作用。决定它要不要过门。 */
  readonly effectKind: EffectKind;
  /** 声明的超时。**只能比 Runtime 硬上限更短**，不能更长。 */
  readonly timeoutMs: number;
  readonly idempotency: ToolIdempotency;
}

export interface ToolCatalogLimits {
  /** Runtime 默认超时，也是硬上限。 */
  readonly maxTimeoutMs: number;
  /** 同一轮最多并行几个。 */
  readonly maxParallel: number;
}

export const DEFAULT_TOOL_LIMITS: ToolCatalogLimits = {
  maxTimeoutMs: 60_000,
  maxParallel: 4,
};

export interface ToolCatalog {
  register(entry: ToolRegistration): ToolRegistration;
  /** 只许改已有的那条，且名字不变。 */
  update(entry: ToolRegistration): ToolRegistration;
  unregister(name: string): void;
  /** 只读查询。**返回的东西里没有可执行实现。** */
  list(): readonly ToolRegistration[];
  /** 按名字加精确版本取。版本对不上就是没有。 */
  get(name: string, version?: string): ToolRegistration | undefined;
  readonly limits: ToolCatalogLimits;
}

export function createToolCatalog(limits: ToolCatalogLimits = DEFAULT_TOOL_LIMITS): ToolCatalog {
  const held = new Map<string, ToolRegistration>();

  const check = (entry: ToolRegistration): ToolRegistration => {
    if (entry.name.length < 1 || entry.version.length < 1) {
      throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a name and a version.");
    }
    if (!Number.isInteger(entry.timeoutMs) || entry.timeoutMs < 1) {
      throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a positive timeout.");
    }
    // 单个工具的超时只能更短。想比硬上限更长就是配错了，不静默夹住——
    // 夹住会让人以为设生效了。
    if (entry.timeoutMs > limits.maxTimeoutMs) {
      throw createPrologueError(
        "TOOL_REGISTRATION_INVALID",
        `A tool timeout may not exceed the Runtime limit of ${limits.maxTimeoutMs}ms.`,
      );
    }
    return Object.freeze({ ...entry, parameters: Object.freeze({ ...entry.parameters }) });
  };

  return {
    limits,

    register(entry: ToolRegistration): ToolRegistration {
      if (held.has(entry.name)) {
        throw createPrologueError(
          "TOOL_REGISTRATION_INVALID",
          `A tool named "${entry.name}" is already registered; update it instead.`,
        );
      }
      const frozen = check(entry);
      held.set(entry.name, frozen);
      return frozen;
    },

    update(entry: ToolRegistration): ToolRegistration {
      if (!held.has(entry.name)) {
        throw createPrologueError("TOOL_UNKNOWN", `There is no tool named "${entry.name}".`);
      }
      const frozen = check(entry);
      held.set(entry.name, frozen);
      return frozen;
    },

    unregister(name: string): void {
      held.delete(name);
    },

    list(): readonly ToolRegistration[] {
      return [...held.values()].sort((a, b) => a.name.localeCompare(b.name));
    },

    get(name: string, version?: string): ToolRegistration | undefined {
      const entry = held.get(name);
      if (entry === undefined) {
        return undefined;
      }
      // 版本对不上就是没有——不给「差不多那个」。
      return version === undefined || entry.version === version ? entry : undefined;
    },
  };
}
