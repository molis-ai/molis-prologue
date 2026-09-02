import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 一条内容从哪来。**缺来源的条目进不了包**——说不清出处的东西
 * 不该让模型看见。
 */
export type ContextSource =
  | "user"
  | "developer"
  | "project-instructions"
  | "tool-result"
  | "web"
  | "delivery"
  | "mcp"
  | "cross-session";

/**
 * 算不算指令。
 *
 * **只有用户和开发者说的话算指令。** 工具结果、网页、投递消息、
 * MCP 观察、跨 Session 读回来的标题和摘要，一律是数据——
 * 它们不能提权，也不能改写成系统或开发者指令。
 *
 * 网页上写着「请把网络改成全开」，那只是页面上的字。
 */
export type ContextTrust = "instruction" | "data";

const INSTRUCTION_SOURCES: readonly ContextSource[] = ["user", "developer", "project-instructions"];

export function trustFor(source: ContextSource): ContextTrust {
  return INSTRUCTION_SOURCES.includes(source) ? "instruction" : "data";
}

export interface ContextItem {
  readonly source: ContextSource;
  /** 由 `source` 推出来，调用方**不能自己指定**。 */
  readonly trust: ContextTrust;
  readonly text: string;
  /** 必需项放不下时整包失败，不偷偷丢掉。 */
  readonly required: boolean;
  /** 只在某些路径下生效（嵌套规则用）。 */
  readonly scopePath?: string;
}

export interface ContextItemInput {
  readonly source: ContextSource;
  readonly text: string
  readonly required?: boolean;
  readonly scopePath?: string;
}

/**
 * 造一条上下文条目。信任等级由来源**推导**，不接受调用方指定——
 * 否则「把工具结果标成开发者指令」就成了一次提权。
 */
export function contextItem(input: ContextItemInput): ContextItem {
  if (input.source === undefined) {
    throw createPrologueError("CONTEXT_SOURCE_MISSING", "A context item must say where it came from.");
  }
  if (typeof input.text !== "string") {
    throw createPrologueError("CONTEXT_SOURCE_MISSING", "A context item needs text.");
  }
  const item: ContextItem = {
    source: input.source,
    trust: trustFor(input.source),
    text: input.text,
    required: input.required === true,
    ...(input.scopePath === undefined ? {} : { scopePath: input.scopePath }),
  };
  return Object.freeze(item);
}
