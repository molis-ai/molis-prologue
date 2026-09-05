import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { McpConnection } from "./connection.js";
import type { McpPromptContent, McpPromptSpec, McpResourceContent, McpResourceSpec } from "./protocol.js";

/**
 * 把 MCP 快照里的 `resources` 和 `prompts` **真的读回来**。
 *
 * 不拥有：连接与握手、工具调用、资料源索引。
 *
 * 读回来的东西**是外部不可信数据**。它不能拿来提权，也不能当指令
 * 执行——这一册结构上做不到那两件事：它只产文本和资源引用，没有
 * 任何通往「系统提示」「工具名单」「策略」的入口。
 */

/** 一次读的上界。**大正文走资源引用**，不塞进事件账。 */
export interface ResourceReadLimits {
  /** 超过这么多字就进资源引用。 */
  readonly inlineChars: number;
  /** 再大就不收了。**不返回半份。** */
  readonly maxChars: number;
}

export const DEFAULT_RESOURCE_READ_LIMITS: ResourceReadLimits = {
  inlineChars: 4_096,
  maxChars: 4 * 1024 * 1024,
};

/**
 * 读回来的一份。**要么正文在手，要么一个引用**，不会两个都给。
 *
 * 两个都给的话，「大正文不进事件账」这句就只是一句愿望——调用方
 * 拿着正文，照样会把它写进去。
 */
export type ReadResource =
  | {
      readonly kind: "inline";
      readonly uri: string;
      readonly mimeType: string | undefined;
      readonly text: string;
      readonly dropped: number;
    }
  | {
      readonly kind: "resource";
      readonly uri: string;
      readonly mimeType: string | undefined;
      readonly ref: ExactRef<"resource">;
      readonly chars: number;
      readonly dropped: number;
    };

/** 大正文往哪儿放。**装配根接上**——这一册不认识资源库。 */
export type ResourceSink = (input: {
  readonly label: string;
  readonly mimeType: string | undefined;
  readonly text: string;
}) => ExactRef<"resource">;

/** 这一册要连接那一侧的哪几件事。**只要这四样。** */
export interface McpResourcePort {
  listResources(ref: ExactRef<"mcp-connection">): Promise<{
    readonly resources: readonly McpResourceSpec[];
    readonly dropped: number;
  }>;
  readResource(
    ref: ExactRef<"mcp-connection">,
    uri: string,
  ): Promise<McpResourceContent>;
  listPrompts(ref: ExactRef<"mcp-connection">): Promise<{
    readonly prompts: readonly McpPromptSpec[];
    readonly dropped: number;
  }>;
  getPrompt(
    ref: ExactRef<"mcp-connection">,
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<McpPromptContent>;
}

/**
 * 对方到底支不支持。
 *
 * **不支持就是不支持**：回一个空列表会让人以为「它有这个能力，只是
 * 一份都没写」，然后去那边找一个根本不存在的配置项。
 */
export function assertSupports(
  connection: McpConnection,
  what: "resources" | "prompts",
  capabilities: { readonly resources: boolean; readonly prompts: boolean } | undefined,
): void {
  if (capabilities === undefined || !capabilities[what]) {
    throw createPrologueError(
      "MCP_CAPABILITY_UNSUPPORTED",
      `The server on "${connection.id}" does not offer ${what}.`,
    );
  }
}

/**
 * 快照还是不是当初那一份。
 *
 * **连接断了或服务停用，旧引用不能继续读。** 一份过期快照看起来和活
 * 的一模一样，而按它读回来的东西会被当成「现在那边就是这样」。
 */
export function assertSnapshotLive(connection: McpConnection): void {
  if (connection.health !== "connected" || !connection.enabled) {
    throw createPrologueError(
      "MCP_NOT_CONNECTED",
      `The connection "${connection.id}" is not live; re-handshake before reading — an old snapshot is not proof of what that server holds now.`,
    );
  }
}

/**
 * 读一份资源。
 *
 * 顺序刻意：**先核连接活不活、再核对方支不支持、最后才发请求**。
 * 反过来的话，一次针对已断连接的读会先真的走一遍传输。
 */
export async function readMcpResource(input: {
  readonly connection: McpConnection;
  readonly capabilities: { readonly resources: boolean; readonly prompts: boolean } | undefined;
  readonly port: McpResourcePort;
  readonly uri: string;
  readonly sink: ResourceSink;
  readonly limits?: ResourceReadLimits;
}): Promise<ReadResource> {
  assertSnapshotLive(input.connection);
  assertSupports(input.connection, "resources", input.capabilities);
  const limits = input.limits ?? DEFAULT_RESOURCE_READ_LIMITS;

  const content = await input.port.readResource(input.connection.ref, input.uri);
  if (content.text.length > limits.maxChars) {
    /*
     * **不返回半份。**
     *
     * 截断之后那份东西看起来仍然像一份完整的配置文件，而它少了后半段
     * ——照着它做决定的人不会知道自己看的是残的。
     */
    throw createPrologueError(
      "MCP_RESOURCE_TOO_LARGE",
      `"${input.uri}" came back with ${content.text.length} characters; the limit is ${limits.maxChars} and nothing partial is returned.`,
    );
  }
  if (content.text.length <= limits.inlineChars) {
    return {
      kind: "inline",
      uri: input.uri,
      mimeType: content.mimeType,
      text: content.text,
      dropped: content.dropped,
    };
  }
  return {
    kind: "resource",
    uri: input.uri,
    mimeType: content.mimeType,
    ref: input.sink({
      label: input.uri,
      mimeType: content.mimeType,
      text: content.text,
    }),
    chars: content.text.length,
    dropped: content.dropped,
  };
}

/**
 * 参数按对方声明的那份校验。
 *
 * 缺一个必填的就失败——把一个缺参数的模板填出来送进模型，模型看到
 * 的是一句话中间空了一块，而它会**自己把那块补上**。
 */
export function checkPromptArguments(
  spec: McpPromptSpec,
  args: Readonly<Record<string, unknown>>,
): void {
  const missing = spec.arguments.filter((one) => one.required && args[one.name] === undefined);
  if (missing.length > 0) {
    throw createPrologueError(
      "MCP_PROMPT_ARGUMENTS_INVALID",
      `Prompt "${spec.name}" needs ${missing.map((one) => `"${one.name}"`).join(", ")}.`,
    );
  }
  const known = new Set(spec.arguments.map((one) => one.name));
  const extra = Object.keys(args).filter((one) => !known.has(one));
  if (extra.length > 0) {
    /*
     * **多给的也拒。**
     *
     * 一个拼错了名字的参数会安静地不起作用，而人以为自己传了。
     */
    throw createPrologueError(
      "MCP_PROMPT_ARGUMENTS_INVALID",
      `Prompt "${spec.name}" does not take ${extra.map((one) => `"${one}"`).join(", ")}.`,
    );
  }
}

/**
 * 取一份提示模板，参数填进去。
 *
 * **填完的内容仍然是不可信数据。** 它以「读回来的一段文本」的身份
 * 交给调用方，不是以系统提示的身份——把它直接当系统提示注入，就是
 * 把外部数据提权，那是这一册明确不学的那件事。
 */
export async function readMcpPrompt(input: {
  readonly connection: McpConnection;
  readonly capabilities: { readonly resources: boolean; readonly prompts: boolean } | undefined;
  readonly port: McpResourcePort;
  readonly spec: McpPromptSpec;
  readonly args: Readonly<Record<string, unknown>>;
}): Promise<McpPromptContent> {
  assertSnapshotLive(input.connection);
  assertSupports(input.connection, "prompts", input.capabilities);
  checkPromptArguments(input.spec, input.args);
  return input.port.getPrompt(input.connection.ref, input.spec.name, input.args);
}
