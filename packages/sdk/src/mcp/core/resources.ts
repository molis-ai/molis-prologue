import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { McpConnection, McpListName, McpToolSpec } from "./connection.js";
import type { McpRequestControl } from "./lifecycle.js";
import {
  getPromptRequest, listToolsRequest, readToolList,
  listPromptsRequest,
  listResourcesRequest,
  readPromptList,
  readPromptResult,
  readResourceList,
  readResourceRequest,
  readResourceResult,
  type JsonRpcRequest,
  type McpCapabilities,
  type McpPromptContent,
  type McpPromptSpec,
  type McpResourceContent,
  type McpResourceSpec,
} from "./protocol.js";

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
  inlineChars: 32_768,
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
    /** 拉到页数上限还没完：后面还有，没拉。 */
    readonly truncated?: boolean;
  }>;
  readResource(
    ref: ExactRef<"mcp-connection">,
    uri: string,
  ): Promise<McpResourceContent>;
  listPrompts(ref: ExactRef<"mcp-connection">): Promise<{
    readonly prompts: readonly McpPromptSpec[];
    readonly dropped: number;
    readonly truncated?: boolean;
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

/**
 * 能发一条请求、收一条答复的任何一条会话。**这一册只要这一件事。**
 *
 * 下面那几个函数曾经写死收 `McpStdioSession`，可它们一个都没用到那个
 * 类型的别的成员——于是 HTTP 那条管子想用同一套话，只能靠调用点
 * `as McpStdioSession` 强转过去。那个 `as` 掩盖的正是这里说清的事实：
 * **资源和提示跟走哪条管子无关**，两种管子读到的是同一句话。
 */
export interface McpRequester {
  request(
    build: (id: number) => JsonRpcRequest,
    control?: McpRequestControl,
  ): Promise<Readonly<Record<string, unknown>>>;
  /** 一张清单最多拉几页（服务器配置 `maxListPages`）。不给用 `DEFAULT_MCP_LIST_MAX_PAGES`。 */
  readonly maxListPages?: number;
}

/** Only the application sets the finite budget. A server cannot extend it with new cursors. */
export const DEFAULT_MCP_LIST_MAX_PAGES = Infinity;

export function clampListPages(value: number | undefined): number {
  if (value === undefined || !Number.isSafeInteger(Math.floor(value))) return DEFAULT_MCP_LIST_MAX_PAGES;
  return Math.max(1, Math.floor(value));
}

/**
 * 按 `nextCursor` 把一整张清单拉完。
 *
 * 对方重复给同一个游标、或者给了一页什么都没有的还说「还有」，就停在那儿；拉满
 * `maxPages` 页还有下一页也停，并标 `truncated`。取消信号随每一页请求下去，断开连接时
 * 在飞的那一页失败，循环跟着结束——不会挂住。
 */
async function allPages<T>(
  maxPages: number,
  fetchPage: (cursor: string | undefined) => Promise<{
    readonly items: readonly T[];
    readonly dropped: number;
    readonly nextCursor: string | undefined;
  }>,
): Promise<{ readonly items: readonly T[]; readonly dropped: number; readonly truncated: boolean }> {
  const items: T[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  let cursor: string | undefined;
  for (let pages = 1; ; pages += 1) {
    const page = await fetchPage(cursor);
    for (const item of page.items) items.push(item);
    dropped += page.dropped;
    const next = page.nextCursor;
    const done = next === undefined || seen.has(next) || page.items.length + page.dropped === 0;
    if (done || pages >= maxPages) {
      return { items: Object.freeze(items), dropped, truncated: next !== undefined };
    }
    seen.add(next);
    cursor = next;
  }
}

export async function listToolsOn(
  session: McpRequester, capabilities: McpCapabilities, trust: boolean, control?: McpRequestControl,
): Promise<{ readonly tools: readonly McpToolSpec[]; readonly toolsTruncated?: boolean }> {
  if (capabilities.tools === false) return { tools: Object.freeze([]) };
  const all = await allPages(session.maxListPages ?? DEFAULT_MCP_LIST_MAX_PAGES, async cursor => {
    const page = readToolList(await session.request(id => listToolsRequest(id, cursor), control), trust);
    return { items: page.tools, dropped: page.dropped, nextCursor: page.nextCursor };
  });
  return { tools: all.items, ...(all.truncated && { toolsTruncated: true }) };
}

/**
 * 拉资源目录，**同一条管子**，不另开连接；对方分页就一页页拉完。
 *
 * 和 `tools/list` 同一个道理：**读不准的那一条直接不要**，而不是给一个
 * 占位——一条读不着的目录项只会让人点了失望。丢了几条如实报，别让
 * 调用方以为对方只有这么几条。
 */
export async function listResourcesOn(session: McpRequester, control?: McpRequestControl): Promise<{
  readonly resources: readonly McpResourceSpec[];
  readonly dropped: number;
  readonly truncated?: boolean;
}> {
  const all = await allPages(session.maxListPages ?? DEFAULT_MCP_LIST_MAX_PAGES, async (cursor) => {
    const page = readResourceList(await session.request((id) => listResourcesRequest(id, cursor), control));
    return { items: page.resources, dropped: page.dropped, nextCursor: page.nextCursor };
  });
  return { resources: all.items, dropped: all.dropped, ...(all.truncated ? { truncated: true } : {}) };
}

export async function listPromptsOn(session: McpRequester, control?: McpRequestControl): Promise<{
  readonly prompts: readonly McpPromptSpec[];
  readonly dropped: number;
  readonly truncated?: boolean;
}> {
  const all = await allPages(session.maxListPages ?? DEFAULT_MCP_LIST_MAX_PAGES, async (cursor) => {
    const page = readPromptList(await session.request((id) => listPromptsRequest(id, cursor), control));
    return { items: page.prompts, dropped: page.dropped, nextCursor: page.nextCursor };
  });
  return { prompts: all.items, dropped: all.dropped, ...(all.truncated ? { truncated: true } : {}) };
}

/** 读一份资源。**正文是不可信数据。** */
export async function readResourceOn(
  session: McpRequester,
  uri: string,
): Promise<McpResourceContent> {
  return readResourceResult(await session.request((id) => readResourceRequest(id, uri)), uri);
}

/** 取一份提示模板。**填完的内容仍然是不可信数据。** */
export async function getPromptOn(
  session: McpRequester,
  name: string,
  args: Readonly<Record<string, unknown>>,
): Promise<McpPromptContent> {
  return readPromptResult(await session.request((id) => getPromptRequest(id, name, args)));
}

/**
 * 握手时把对方**声明了**的资源与提示列出来，填进快照。
 *
 * 三个控制面分开报，正是为了让「这个服务能干什么」说得清楚：一个只
 * 提供提示的服务不该看起来像能执行工具。App 拿不到名字就无从去读
 * ——`readResourceOn` 通不通是另一回事，「有哪些」得先说得出来。
 *
 * **判据是有没有那个键**，不是值真不真：协议里这几个键的值是一个可以
 * 为空的对象，按真值判会把 `{"resources":{}}` 读成不支持。`readCapabilities`
 * 已经按键判过了，这里只是照它的结论决定问不问。
 *
 * 没声明的那一样**不去问**，快照里就是空的——而问它要会稳定地报
 * 「不支持」（`assertSupports`）。这两件事配起来才是「不支持就是不
 * 支持」：不是拿一个空列表让人以为它一份都没写。
 *
 * 名字之外的形状（resource 的 mimeType、prompt 的参数表）这里不带：
 * 快照的两个字段是名字表，而形状在读的那一刻由 `readResourceOn` /
 * `readMcpPrompt` 给，后者还会按对方声明的参数表校验。
 */
export async function listDeclared(input: {
  readonly session: McpRequester & { readonly toolsTruncated?: boolean };
  readonly capabilities: McpCapabilities;
  readonly control?: McpRequestControl;
}): Promise<{
  readonly resources: readonly string[];
  readonly prompts: readonly string[];
  /** 哪几张拉到页数上限还没完。没有就不出现。 */
  readonly truncated?: readonly McpListName[];
}> {
  const resources = input.capabilities.resources
    ? await listResourcesOn(input.session, input.control)
    : undefined;
  const prompts = input.capabilities.prompts
    ? await listPromptsOn(input.session, input.control)
    : undefined;
  const truncated: McpListName[] = [
    ...(input.session.toolsTruncated ? (["tools"] as const) : []),
    ...(resources?.truncated === true ? (["resources"] as const) : []),
    ...(prompts?.truncated === true ? (["prompts"] as const) : []),
  ];
  return {
    resources: resources?.resources.map((one) => one.uri) ?? [],
    prompts: prompts?.prompts.map((one) => one.name) ?? [],
    ...(truncated.length > 0 ? { truncated: Object.freeze(truncated) } : {}),
  };
}
