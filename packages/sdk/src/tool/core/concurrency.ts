import { DEFAULT_TOOL_LIMITS, type ToolRegistration } from "./catalog.js";
import { stripUndeclaredArgs } from "./args-schema.js";

/**
 * **同一轮里哪些工具调用可以同时飞。** 一处定义，Agent 循环（流里提前开跑与流后补跑）和 `invokeAll` 共用。
 *
 * 读调用的显式调度声明优先，省略时沿用幂等读的默认行为。写、命令、提问、派活和未知工具仍是屏障。
 * 调度不授予执行权。参数校验、钩子和权限复核仍由调用器负责。
 */
export function runsConcurrently(
  registration: ToolRegistration | undefined,
  args: Readonly<Record<string, unknown>>,
): boolean {
  if (registration?.effectKind !== "read") return false;
  const rule = registration.concurrentRead;
  if (rule === undefined) return registration.idempotent === true;
  if (typeof rule !== "function") return rule === true;
  try {
    return rule(structuredClone(stripUndeclaredArgs(registration.parameters, args))) === true;
  } catch {
    // 调度发生在参数校验前。无法判定时按原序执行，单次调用的问题不打断整批。
    return false;
  }
}

/**
 * 池宽：同时在飞的可并发调用最多几个。不给用 `DEFAULT_TOOL_LIMITS.maxParallel`；小于 1 或不是数一律按 1（逐个跑，
 * 与改动前的逐个等待逐字相同），回 `clamped: true` 好让装配根记一条开发期诊断。
 */
export function toolPoolWidth(value: number | undefined): { readonly width: number; readonly clamped: boolean } {
  if (value === undefined) return { width: DEFAULT_TOOL_LIMITS.maxParallel, clamped: false };
  if (typeof value !== "number" || Number.isNaN(value) || value < 1) return { width: 1, clamped: true };
  return { width: Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value)), clamped: false };
}

/**
 * 按并发规则把一批调用切成段：连着的可并发调用是一段，屏障自己一段。顺序就是给进来的顺序。
 */
export function concurrencySegments<T>(items: readonly T[], concurrent: (item: T) => boolean) {
  const segments: { concurrent: boolean; calls: { item: T; index: number }[] }[] = [];
  for (const [index, item] of items.entries()) {
    const allowed = concurrent(item);
    const last = segments.at(-1);
    if (allowed && last?.concurrent) last.calls.push({ item, index });
    else segments.push({ concurrent: allowed, calls: [{ item, index }] });
  }
  return segments;
}
