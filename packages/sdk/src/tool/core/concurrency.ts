import { DEFAULT_TOOL_LIMITS, type ToolRegistration } from "./catalog.js";

/**
 * **同一轮里哪些工具调用可以同时飞。** 一处定义，Agent 循环（流里提前开跑与流后补跑）和 `invokeAll` 共用。
 *
 * 只有同参同果的只读（`effectKind: "read"` 且 `idempotent: true`）可以：它们不改世界，谁先完成都一样，
 * 结果仍按模型给的顺序交回。其余一律是**屏障**——写、跑命令、要问人的、提问、派活——独占、按原序一个一个来；
 * 读和写之间也总是屏障（一条读可能依赖前面那条写）。目录里认不出的名字按屏障算，不猜。
 */
export function runsConcurrently(registration: ToolRegistration | undefined): boolean {
  return registration?.effectKind === "read" && registration.idempotent === true;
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
export function concurrencySegments<T>(
  items: readonly T[],
  concurrent: (item: T) => boolean,
): readonly (readonly { readonly item: T; readonly index: number }[])[] {
  const segments: { item: T; index: number }[][] = [];
  let open: { item: T; index: number }[] | undefined;
  for (const [index, item] of items.entries()) {
    if (!concurrent(item)) {
      open = undefined;
      segments.push([{ item, index }]);
      continue;
    }
    if (open === undefined) {
      open = [];
      segments.push(open);
    }
    open.push({ item, index });
  }
  return segments;
}
