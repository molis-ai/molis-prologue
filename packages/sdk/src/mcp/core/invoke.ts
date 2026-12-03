import { createPrologueError, redactPublicText, type ExactRef } from "../../kernel/core/index.js";
import type { McpSnapshot } from "./connection.js";

/**
 * 一次 MCP 调用的提案。
 *
 * 它**不自己执行**：调用方拿着它去走 Tool 目录和副作用链。这个模块
 * 的职责只有「在快照内、名字在允许集里」这两件事。
 * MCP 不另开后门。
 */
export interface McpCallProposal {
  readonly connectionRef: ExactRef<"mcp-connection">;
  readonly toolName: string;
  readonly arguments: Readonly<Record<string, unknown>>;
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
  if (!input.snapshot.tools.some((tool) => tool.name === input.toolName)) {
    throw createPrologueError(
      "TOOL_UNKNOWN",
      `"${input.toolName}" is not in this connection's frozen snapshot.`,
    );
  }
  return {
    connectionRef: input.snapshot.connectionRef,
    toolName: input.toolName,
    arguments: input.arguments,
  };
}

/**
 * 对方回来的错误要脱敏。
 *
 * **不含密钥和内部栈。** 一个外部服务的堆栈里可能有它自己的路径、
 * 内部主机名，甚至配置里的 token。
 */
export function redactMcpError(raw: unknown): string {
  const message =
    typeof raw === "string"
      ? raw
      : raw instanceof Error
        ? raw.message
        : typeof (raw as { readonly message?: unknown } | null | undefined)?.message === "string"
          ? (raw as { readonly message: string }).message
          : "MCP call failed";
  // 先全量脱敏再截断：跨 500 字边界的长密钥也不会漏出前半段。
  return redactMcpText(message).slice(0, 500);
}

/**
 * 对方写给人看的一段话脱敏（征求的说明、字段说明）。和错误同一套规则，**但不截断**：
 * 那是要人读的正文，截掉一半人不知道自己少看了什么。
 */
export function redactMcpText(text: string): string {
  return redactPublicText(text)
    // 叠加覆盖 `token_...` / `api_...` / `secret_...` 等常见外部 MCP 自定义令牌形态。
    .replace(/\b(?:sk|pk|api|key|token|bearer|secret)[-_][A-Za-z0-9_-]{8,}\b/gi, "[redacted]")
    // 堆栈行整行去掉。它对调用方没用，而且最容易带出内部细节。
    .split("\n")
    .filter((line) => !/^\s*at\s/.test(line))
    .join("\n");
}


/**
 * 把一份快照里的工具翻成 Tool 目录里的登记。
 *
 * **同一本目录、同一道门。** MCP 发现来的工具在模型眼里和 App 登记的、
 * 和闭集里的没有区别——它们的名字带 `mcp:` 前缀只是为了看得出出处，
 * 不是为了走另一条路。
 *
 * `effectKind` 一律是 `external_send`：对方那边会发生什么我们不知道，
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
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly effectKind: "external_send";
  readonly timeoutMs: number;
}[] {
  return snapshot.tools.map((tool) => ({
    name: `${MCP_TOOL_PREFIX}${snapshot.connectionRef.id}/${tool.name}`,
    description: tool.description,
    // 对方声明的 schema 原样进目录（含 `default` 与注解）：模型照它填，宽容透传。
    parameters: tool.inputShape,
    effectKind: "external_send" as const,
    // 对方幂等不幂等我们不知道，所以不声明 `idempotent`。
    // **未知不能当成幂等**——当成幂等就会在结果未知时自动重放，
    // 而那一次可能已经在对方那边生效了。
    timeoutMs: limits.timeoutMs,
  }));
}
