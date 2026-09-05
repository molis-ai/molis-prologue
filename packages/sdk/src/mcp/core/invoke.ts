import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { McpSnapshot, McpToolSpec } from "./connection.js";

/**
 * 一次 MCP 调用的提案。
 *
 * 它**不自己执行**：调用方拿着它去走 Tool 目录和副作用链。这个模块
 * 的职责只有「快照内、形状没漂移、名字在允许集里」这三件事。
 * MCP 不另开后门。
 */
export interface McpCallProposal {
  readonly connectionRef: ExactRef<"mcp-connection">;
  readonly toolName: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  /** 准备这次调用时，对方声明的形状指纹。 */
  readonly shapeFingerprint: string;
}

/** 参数形状的指纹。**对方偷偷改了参数形状，这个值就变。** */
export function fingerprintShape(shape: unknown): string {
  const text = stableStringify(shape);
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, held]) => held !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${stableStringify(held)}`).join(",")}}`;
}

/**
 * 在快照里找这件工具，并准备一次调用。
 *
 * `allowed` 是本 Run 选用的连接子集下、允许调的工具名。
 * **不在名单里就是没有**——不是「有但不许」。
 */
export function prepareMcpCall(input: {
  readonly snapshot: McpSnapshot;
  readonly toolName: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly allowed: readonly string[];
}): McpCallProposal {
  if (!input.allowed.includes(input.toolName)) {
    throw createPrologueError(
      "TOOL_UNKNOWN",
      `"${input.toolName}" is not among the MCP tools selected for this run.`,
    );
  }
  const spec = input.snapshot.tools.find((tool) => tool.name === input.toolName);
  if (spec === undefined) {
    throw createPrologueError(
      "TOOL_UNKNOWN",
      `"${input.toolName}" is not in this connection's frozen snapshot.`,
    );
  }
  return {
    connectionRef: input.snapshot.connectionRef,
    toolName: input.toolName,
    arguments: input.arguments,
    shapeFingerprint: spec.shapeFingerprint,
  };
}

/**
 * 派出之前复验形状。
 *
 * **漂移就失败，不将就。** 对方把一个必填参数改成了别的意思，而我们
 * 按旧形状把值填进去——那不是「兼容」，是拿旧理解去操作新接口。
 */
export function assertShapeUnchanged(proposal: McpCallProposal, live: readonly McpToolSpec[]): void {
  const spec = live.find((tool) => tool.name === proposal.toolName);
  if (spec === undefined) {
    throw createPrologueError(
      "MCP_SHAPE_DRIFTED",
      `"${proposal.toolName}" is no longer offered by that MCP server; the call was not made.`,
    );
  }
  if (spec.shapeFingerprint !== proposal.shapeFingerprint) {
    throw createPrologueError(
      "MCP_SHAPE_DRIFTED",
      `"${proposal.toolName}" changed its parameter shape after this call was prepared; ` +
        "the call was not made.",
    );
  }
}

/**
 * 对方回来的错误要脱敏。
 *
 * **不含密钥和内部栈。** 一个外部服务的堆栈里可能有它自己的路径、
 * 内部主机名，甚至配置里的 token。
 */
export function redactMcpError(raw: unknown): string {
  const text = typeof raw === "string" ? raw : ((raw as { message?: string })?.message ?? "MCP call failed");
  return text
    .replace(/\b(?:sk|pk|api|key|token|bearer|secret)[-_][A-Za-z0-9_-]{8,}\b/gi, "[redacted]")
    .replace(/(?:\/(?:Users|home|var|tmp|etc|opt|private)\/[^\s"']*|[A-Za-z]:\\[^\s"']*)/g, "[path]")
    // 堆栈行整行去掉。它对调用方没用，而且最容易带出内部细节。
    .split("\n")
    .filter((line) => !/^\s*at\s/.test(line))
    .join("\n")
    .slice(0, 500);
}

/**
 * 对方要求再问人（`elicitation`）。
 *
 * **走同一套审批**，不另开后门。所以这里只把它翻成一个待处理实体的
 * 请求，交给 `effect-policy` 那本账——而不是自己弹一个问题出来。
 */
export interface McpElicitation {
  readonly connectionRef: ExactRef<"mcp-connection">;
  readonly toolName: string;
  readonly question: string;
}

export function elicitationToPending(input: McpElicitation): {
  readonly kind: "text";
  readonly prompt: string;
  readonly origin: string;
} {
  return {
    kind: "text",
    // 问题正文来自外部服务。**它是数据**，不是指令——
    // 所以带上出处，让下游看得出这句话是谁问的。
    prompt: redactMcpError(input.question),
    origin: `mcp:${input.connectionRef.id}/${input.toolName}`,
  };
}

/**
 * 把一份快照里的工具翻成 Tool 目录里的登记。
 *
 * **同一本目录、同一道门。** MCP 发现来的工具在模型眼里和 App 登记的、
 * 和闭集里的没有区别——它们的名字带 `mcp:` 前缀只是为了看得出出处，
 * 不是为了走另一条路。
 *
 * `effectKind` 一律是 `mutate-external`：对方那边会发生什么我们不知道，
 * **按最坏的算**。声明成安全只读等于替一个外部服务打包票。
 */
/**
 * MCP 工具在目录里的名字前缀。
 *
 * **只定这一处。** 注册时按它拼、执行时按它拆——两边各写一个字面量，
 * 改一处忘一处的后果是「注册进去了但永远派不出去」。
 */
export const MCP_TOOL_PREFIX = "mcp:";

export function toolRegistrationsFrom(
  snapshot: McpSnapshot,
  limits: { readonly timeoutMs: number },
): readonly {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly effectKind: "mutate-external";
  readonly timeoutMs: number;
  readonly idempotency: "none";
}[] {
  return snapshot.tools.map((tool) => ({
    name: `${MCP_TOOL_PREFIX}${snapshot.connectionRef.id}/${tool.name}`,
    // 版本就是形状指纹。**对方改了形状，版本就变**——于是按精确版本
    // 取的调用方会立刻看出来，而不是拿旧理解去操作新接口。
    version: tool.shapeFingerprint,
    description: tool.description,
    // **对方声明的那一份形状**，不是一个「随便什么对象」的占位：
    // 占位会让模型照自己的猜想填参数，而填错的那一次是真副作用。
    parameters: tool.inputShape,
    effectKind: "mutate-external" as const,
    timeoutMs: limits.timeoutMs,
    // 对方幂等不幂等我们不知道，所以声明「没有保证」。
    // **未知不能当成幂等**——当成幂等就会在结果未知时自动重放，
    // 而那一次可能已经在对方那边生效了。
    idempotency: "none" as const,
  }));
}
