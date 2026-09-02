import { createPrologueError } from "../../kernel/core/index.js";
import { isCapabilityPresent, type HostCapability, type HostCapabilityTable } from "../../host/core/index.js";

/**
 * 一次装配的能力回执：**请求要的和实际具备的都在里面**。
 * 选不到就失败，不静默换成另一套——所以两边都得留痕，
 * 事后能对得上「当时到底装了什么」。
 */
export interface CapabilityReport {
  /** App 明确要求的。 */
  readonly requested: readonly HostCapability[];
  /** Host 报出来的全表，四态原样。 */
  readonly actual: HostCapabilityTable;
  /** 实际可用的那些：只有 `present` 算。 */
  readonly effective: readonly HostCapability[];
}

export function buildCapabilityReport(
  table: HostCapabilityTable,
  requested: readonly HostCapability[],
): CapabilityReport {
  const effective = (Object.keys(table) as HostCapability[])
    .filter((capability) => isCapabilityPresent(table, capability))
    .sort();
  return { requested: [...requested], actual: table, effective };
}

/**
 * 调用前核对。不可用就抛，**外部副作用为零**——不能先动手再发现没有。
 * `undetermined` 按缺处理：探不出来的能力不能当成有。
 */
export function assertCapability(
  report: CapabilityReport,
  capability: HostCapability,
  what: string,
): void {
  if (isCapabilityPresent(report.actual, capability)) {
    return;
  }
  throw createPrologueError(
    "HOST_CAPABILITY_MISSING",
    `${what} needs the "${capability}" capability, which this Host reports as ${report.actual[capability]}.`,
  );
}
