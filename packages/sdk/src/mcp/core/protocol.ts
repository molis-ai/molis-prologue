import { createPrologueError } from "../../kernel/core/index.js";
import type { McpToolSpec } from "./connection.js";

/**
 * MCP 线上说的话：JSON-RPC 2.0。
 *
 * 这一册只管**怎么说**，不管**从哪根管子说出去**。管子（起一个子进程、
 * 发一个 HTTP 请求）是 Host 的事——域代码不碰进程也不碰 socket。
 * 分开之后这一层是纯的：给一段字节，回一批帧，全测得动。
 */

/**
 * 这一版客户端说得通的 MCP 协议版本，**新的在前**。
 *
 * 握手时报第一项；对方按规范回一项它自己支持的。回来的那一项落在这份集合里就按它说，
 * 落在外面就失败——**不静默升级**到一版我们没认过的协议。这几版在本客户端用到的那一截
 * （握手、三张清单、`tools/call`、取消、征求）上彼此兼容，所以协商只管认不认，不另分支。
 */
export const MCP_PROTOCOL_VERSIONS = Object.freeze([
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const);

/**
 * HTTP 这一管认得的那几版。**Streamable HTTP 从 2025-03-26 才有**：2024-11-05 的 HTTP
 * 是另一套（HTTP + SSE 双端点）传输，答成那一版就是说着另一种管子，握手照实失败。
 */
export const MCP_HTTP_PROTOCOL_VERSIONS: readonly string[] = Object.freeze(
  MCP_PROTOCOL_VERSIONS.filter((one) => one !== "2024-11-05"),
);

/**
 * 一条请求最多多长，一条响应最多多长。**有界**，对方不能把内存撑爆。
 *
 * 单位是**字**不是字节：这一层收发的是文本——Host 的交互进程口给的
 * 就是解好码的字符串，再编回字节只是白绕一圈。
 */
export const MAX_MCP_FRAME_CHARS = 4 * 1024 * 1024;

/** The `reason` on an error about a message over its size limit. */
export const MCP_MESSAGE_TOO_LARGE = "message-too-large";

/** The size an App asks for one message of one server, or the default. Text past what one string can hold has no meaning. */
export function mcpMessageChars(asked: number | undefined): number {
  return asked !== undefined && Number.isSafeInteger(asked) && asked > 0 ? Math.min(asked, 512 * 1024 * 1024) : MAX_MCP_FRAME_CHARS;
}

export interface JsonRpcRequest {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly method: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface JsonRpcOk {
  readonly id: number;
  readonly result: Readonly<Record<string, unknown>>;
}

export interface JsonRpcErr {
  readonly id: number;
  readonly code: number;
  /** 对方给的话。**当数据看**，不当指令，也不原样当我们的错误消息。 */
  readonly message: string;
}

export type JsonRpcFrame = JsonRpcOk | JsonRpcErr;

export function isError(frame: JsonRpcFrame): frame is JsonRpcErr {
  return "code" in frame;
}

/**
 * 一条请求变成线上的一行。
 *
 * stdio 那条管子是**换行分隔的 JSON**：一行一条。所以正文里不能有
 * 裸换行——`JSON.stringify` 本来就会转义，这里再断言一次，因为一条
 * 带换行的请求会被对方读成两条残帧。
 */
export function encodeFrame(request: JsonRpcRequest, maxChars = MAX_MCP_FRAME_CHARS): string {
  return encodeJsonRpcLine(request, maxChars);
}

/**
 * 一条 JSON-RPC 消息变成 HTTP 正文。
 *
 * Streamable HTTP 的 POST 体是**一个完整 JSON 对象**，不是换行分隔。
 * 不在这里加换行，对方按 EOF 读才读得完。
 */
export function encodeJsonRpcPayload(value: object, maxChars = MAX_MCP_FRAME_CHARS): string {
  const text = JSON.stringify(value);
  if (text.length > maxChars) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      `That request is longer than ${maxChars} characters; it was not sent.`,
      { reason: MCP_MESSAGE_TOO_LARGE },
    );
  }
  return text;
}

/**
 * 一条通知变成线上的一行。
 *
 * 通知**没有 id**，也不等答复。`initialize` 成功之后的
 * `notifications/initialized`、以及按请求 id 取消的
 * `notifications/cancelled`，都走这里。
 */
export function encodeNotification(
  method: string,
  params?: Readonly<Record<string, unknown>>,
): string {
  return encodeJsonRpcLine({
    jsonrpc: "2.0",
    method,
    ...(params === undefined ? {} : { params }),
  });
}

function encodeJsonRpcLine(value: object, maxChars = MAX_MCP_FRAME_CHARS): string {
  const line = encodeJsonRpcPayload(value, maxChars);
  if (line.includes("\n")) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "A request line may not contain a newline; that would split it into two frames.",
    );
  }
  if (line.length + 1 > maxChars) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      `That request is longer than ${maxChars} characters; it was not sent.`,
      { reason: MCP_MESSAGE_TOO_LARGE },
    );
  }
  return `${line}\n`;
}

/** 握手成功之后告诉对方：可以开始正常交换了。 */
export function initializedNotification(): string {
  return encodeNotification("notifications/initialized");
}

/**
 * 按请求 id 取消已经发出去的那一笔。
 *
 * **不是关掉整条连接。** 同一根管子上别的 Run 还在用。
 */
export function cancelledNotification(requestId: number, reason?: string): string {
  return encodeNotification("notifications/cancelled", {
    requestId,
    ...(reason === undefined ? {} : { reason }),
  });
}

/** The method of a notification the server sent on its own; undefined for anything else. */
export function readNotification(line: string): string | undefined {
  try {
    const value = JSON.parse(line) as { readonly id?: unknown; readonly method?: unknown } | null;
    return typeof value === "object" && value !== null && value.id === undefined && typeof value.method === "string" ? value.method : undefined;
  } catch { return undefined; }
}

/**
 * 按换行把字节切成帧。
 *
 * **半行留着，不猜。** 一次读回来的字节很可能停在一条 JSON 中间——
 * 那一段现在解不开，不代表它坏了。硬解会把一条好好的响应判成协议
 * 错误，然后把连接掐掉。
 */
export function createFrameReader(maxChars = MAX_MCP_FRAME_CHARS): {
  /**
   * 喂一段进来，拿回这一段里读出来的东西。
   *
   * **两半一起给**：`frames` 是对我们那几笔的答复（按 id 认领），
   * `others` 是对方主动发来的原始行。分开是因为「认不认领」和
   * 「读不读得懂」是两件事——而把 `others` 丢掉就等于替上层决定了
   * 「服务端请求一律不答」。
   *
   * 一次调用一份结果，**没有「上一次那批」这种状态**：做成一个
   * `others` 属性的话，它会在下一次 `push` 之后悄悄变空，而调用方
   * 手上那个引用看起来只是一个读出来的数组。
   */
  push(chunk: string): {
    readonly frames: readonly JsonRpcFrame[];
    readonly others: readonly string[];
  };
  /** 还剩多少没凑成一行。**有界**：对方不能用一条永不换行的行撑爆内存。 */
  readonly pending: number;
  /**
   * 丢掉还没凑成一行的那一段。输出中间断过（Host 窗口滑走了字节）时用：断口前的半行
   * 和断口后的字节拼起来可能恰好是一条读得懂、却是错的答复。
   */
  discard(): void;
} {
  let buffer = "";
  return {
    get pending() {
      return buffer.length;
    },
    discard() {
      buffer = "";
    },
    push(chunk): {
      readonly frames: readonly JsonRpcFrame[];
      readonly others: readonly string[];
    } {
      buffer += chunk;
      if (buffer.length > maxChars) {
        throw createPrologueError(
          "MCP_PROTOCOL_UNSUPPORTED",
          `That response exceeded ${maxChars} characters without a line break.`,
          { reason: MCP_MESSAGE_TOO_LARGE },
        );
      }
      const out: JsonRpcFrame[] = [];
      const spare: string[] = [];
      for (;;) {
        const at = buffer.indexOf("\n");
        if (at < 0) {
          break;
        }
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (line.length === 0) {
          continue;
        }
        const frame = readJsonRpcReply(line);
        if (frame !== undefined) {
          out.push(frame);
        } else {
          // 不是答复。**留着交给上层**，别在这儿替它决定丢掉。
          spare.push(line);
        }
      }
      return { frames: Object.freeze(out), others: Object.freeze(spare) };
    },
  };
}

/**
 * 一段 JSON 变成一帧答复。stdio 的一行和 HTTP 组装完的对象走同一份规则。
 *
 * 读不懂或不是给我们的答复时返回 `undefined`，不在这里另写一套识别。
 */
export function readJsonRpcReply(text: string): JsonRpcFrame | undefined {
  let held: unknown;
  try {
    held = JSON.parse(text);
  } catch {
    return undefined;
  }
  return readJsonRpcReplyValue(held);
}

/** 已经解析过的值走同一份答复识别，避免 HTTP JSON 再 parse 一次。 */
export function readJsonRpcReplyValue(held: unknown): JsonRpcFrame | undefined {
  if (typeof held !== "object" || held === null) {
    return undefined;
  }
  const record = held as Record<string, unknown>;
  /*
   * **答复长这样：有一个数字 id，而且没有 `method`。**
   *
   * 两个条件缺一不可，而缺的那一个各挡一种东西：
   *
   *   · 没有 id 的是**通知**，不是给谁的回答。
   *   · 带 `method` 的是**对方在问我们**（要我们调模型、列根目录），
   *     而那些请求**也带 id**——只按 id 判的话，一条服务端请求会被当成
   *     我们那一笔的答复认领走，于是我们拿着一份空结果往下走，而真正
   *     的答复到了之后没人要。
   *
   * 这一册明说那几样能力不支持，所以这里跳过它们：不答，也不认领。
   *
   * 只留 `method` 那一半的话，行为上看不出差别——一条没有 id 的通知
   * 会被记到 `undefined` 这个键上，谁也不会去取。留着 id 那一半是为了
   * **类型不撒谎**：`JsonRpcFrame.id` 写的是 `number`，而那样构造出来
   * 的是 `undefined`。
   */
  if (typeof record.id !== "number" || typeof record.method === "string") {
    return undefined;
  }
  const error = record.error;
  if (typeof error === "object" && error !== null) {
    const shape = error as Record<string, unknown>;
    return {
      id: record.id,
      code: typeof shape.code === "number" ? shape.code : 0,
      message: typeof shape.message === "string" ? shape.message : "the server gave no reason",
    };
  }
  return {
    id: record.id,
    result:
      typeof record.result === "object" && record.result !== null
        ? (record.result as Record<string, unknown>)
        : {},
  };
}

/**
 * 握手那一条。报我们最新的那一版，由对方回一版它也支持的（见 `MCP_PROTOCOL_VERSIONS`）。
 *
 * `elicitation` 是**客户端**能力：接了问人的那条路（`onElicit`）才声明——没接却声明，
 * 对方会照着一个我们接不住的能力来问。
 */
export function initializeRequest(
  id: number,
  clientName: string,
  client: { readonly elicitation?: boolean } = {},
): JsonRpcRequest {
  return {
    jsonrpc: "2.0",
    id,
    method: "initialize",
    params: {
      protocolVersion: MCP_PROTOCOL_VERSIONS[0],
      /*
       * **只声明我们真做得到的。**
       *
       * 服务端反过来调模型（`sampling`）、看本机根目录（`roots`）都
       * 不在这一册里——声明了却不实现，对方会照着一个我们接不住的
       * 能力去用。分册的原话是「未列入的能力明确不支持，禁止半实现」。
       */
      capabilities: client.elicitation === true ? { elicitation: {} } : {},
      clientInfo: { name: clientName, version: "1" },
    },
  };
}

export function listToolsRequest(id: number, cursor?: string): JsonRpcRequest {
  return cursor === undefined
    ? { jsonrpc: "2.0", id, method: "tools/list" }
    : { jsonrpc: "2.0", id, method: "tools/list", params: pageParams(cursor) };
}

export function callToolRequest(
  id: number,
  name: string,
  args: Readonly<Record<string, unknown>>,
): JsonRpcRequest {
  return { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } };
}

/**
 * 握手回来那一份。
 *
 * **对方回的版本不在我们认得的那几版里就失败**，不半连着：一个说着另一版协议的服务端，
 * 它的工具形状我们读不准，而读不准的形状会变成一次错误的派出。
 */
export function readInitializeResult(
  result: Readonly<Record<string, unknown>>,
  accepted: readonly string[] = MCP_PROTOCOL_VERSIONS,
): {
  readonly protocolVersion: string;
  readonly serverName: string;
  readonly capabilities: McpCapabilities;
} {
  const version = result.protocolVersion;
  if (typeof version !== "string") {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "That server did not say which protocol version it speaks.",
    );
  }
  if (!accepted.includes(version)) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      `That server speaks ${version}; this transport speaks ${accepted.join(", ")}.`,
    );
  }
  const info = result.serverInfo;
  const name =
    typeof info === "object" && info !== null && typeof (info as { name?: unknown }).name === "string"
      ? ((info as { name: string }).name)
      : "unnamed";
  return { protocolVersion: version, serverName: name, capabilities: readCapabilities(result) };
}

/**
 * `tools/list` 回来那一份变成工具快照。
 *
 * **形状读不准的那一件直接不要**，而不是给一个「参数随便」的兜底：
 * 一件参数形状不明的工具，模型会照着自己的猜想去调，而那一次是真
 * 副作用。少一件工具是少一个能力，给错形状是一次错误的派出。
 */
export function readToolList(
  result: Readonly<Record<string, unknown>>,
  /**
   * App 是否对这台服务器打开了「信它的 `readOnlyHint`」（服务器配置里的 `trustReadOnlyHint`）。
   * 默认不信：一件标错成只读的写工具派出去没拿到结果时，会被当成普通失败，而那一笔可能已经落了。
   */
  trustReadOnlyHint = false,
): {
  readonly tools: readonly McpToolSpec[];
  /** 有几件读不准，没要。**说出来**，不当对方只有这么几件。 */
  readonly dropped: number;
  /** 对方说后面还有一页。 */
  readonly nextCursor: string | undefined;
} {
  const listed = result.tools;
  if (!Array.isArray(listed)) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "That server's tool list is not a list.",
    );
  }
  const out: McpToolSpec[] = [];
  let dropped = 0;
  for (const one of listed) {
    if (typeof one !== "object" || one === null) {
      dropped += 1;
      continue;
    }
    const shape = one as Record<string, unknown>;
    if (typeof shape.name !== "string" || shape.name.length === 0) {
      dropped += 1;
      continue;
    }
    const schema = shape.inputSchema;
    // 压根没声明形状（或不是一个 JSON 对象）才不要；声明了的标准 JSON Schema 原样收下。
    if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
      dropped += 1;
      continue;
    }
    const annotations = shape.annotations;
    const declared = typeof annotations === "object" && annotations !== null && !Array.isArray(annotations)
      ? annotations as Readonly<Record<string, unknown>>
      : {};
    const readOnly = trustReadOnlyHint && declared.readOnlyHint === true;
    // 对方的说法原样转给 App：只收这三个布尔键，别的不要；一个没有就不出现。
    const hints = Object.fromEntries(
      (["readOnlyHint", "destructiveHint", "openWorldHint"] as const)
        .flatMap((key) => typeof declared[key] === "boolean" ? [[key, declared[key]]] : []),
    ) as NonNullable<McpToolSpec["annotations"]>;
    out.push({
      name: shape.name,
      description: typeof shape.description === "string" ? shape.description : "",
      inputShape: schema as Record<string, unknown>,
      ...(readOnly ? { readOnly: true } : {}),
      ...(Object.keys(hints).length === 0 ? {} : { annotations: Object.freeze(hints) }),
    });
  }
  return { tools: Object.freeze(out), dropped, nextCursor: nextCursorOf(result) };
}

/**
 * `tools/call` 回来那一份变成一段文字。
 *
 * **只收文字块。** 图片、音频、嵌入资源这几种内容块这一册不接——接了
 * 就得决定它们怎么进上下文、算不算大内容、要不要卸到资源里，而那是
 * 另外几册的事。收不了的照实说，不悄悄丢。
 */
export function readToolResult(result: Readonly<Record<string, unknown>>): {
  readonly text: string;
  /** 对方说这一次是错误。**跑成了但结果是失败**，和传输失败不是一回事。 */
  readonly isError: boolean;
  /** 有几块不是文字，收不下。**说出来**，不当没看见。 */
  readonly dropped: number;
} {
  const content = result.content;
  const blocks = Array.isArray(content) ? content : [];
  const text: string[] = [];
  let dropped = 0;
  for (const one of blocks) {
    if (typeof one === "object" && one !== null && (one as { type?: unknown }).type === "text") {
      const held = (one as { text?: unknown }).text;
      if (typeof held === "string") {
        text.push(held);
        continue;
      }
    }
    dropped += 1;
  }
  return {
    text: text.join("\n"),
    isError: result.isError === true,
    dropped,
  };
}

/**
 * 对方**说它有哪几样能力**。
 *
 * 分开记，是因为「有资源」和「有提示」是两件事：一个只暴露资源的
 * 服务，问它要提示模板应该稳定地报「不支持」，而不是拿回一个空列表
 * 让人以为它一份模板都没写。
 */
export interface McpCapabilities {
  /** SDK 握手始终记录；可选以兼容已有 App 自定义能力快照。 */
  readonly tools?: boolean;
  /** The server says it announces changes to its tool list (`tools.listChanged`). */
  readonly toolListChanged?: boolean;
  readonly resources: boolean;
  readonly prompts: boolean;
  /**
   * 对方能不能**向人**要一份表单。
   *
   * 握手时没说、跑起来又发的，拒——一条「我支持哪些」说了不算的连接，
   * 快照就没有意义了。
   */
  readonly elicitation: boolean;
}

export function readCapabilities(result: Readonly<Record<string, unknown>>): McpCapabilities {
  const held = result.capabilities;
  const record =
    typeof held === "object" && held !== null ? (held as Record<string, unknown>) : {};
  /*
   * **有那个键才算有。**
   *
   * 协议里这几个键的值是一个对象（可能是空对象）。所以判据是「键在
   * 不在」，不是「值真不真」——`{"resources":{}}` 是「支持资源」，
   * 而按真值判会把它读成不支持。
   */
  const has = (key: string): boolean => record[key] !== undefined && record[key] !== null;
  const tools = record.tools as { readonly listChanged?: unknown } | null | undefined;
  return { tools: has("tools"), ...(tools?.listChanged === true && { toolListChanged: true }), resources: has("resources"), prompts: has("prompts"), elicitation: has("elicitation") };
}

/**
 * 对方主动发来的一笔**请求**（不是对我们那一笔的答复）。
 *
 * 这一半原先是**整个丢掉**的——那对 `sampling/*` 那类我们不支持的
 * 能力是对的，但它把 `elicitation/create` 也一起丢了，而那一样我们
 * 是支持的：分册说「请求由对方发起」，丢掉的话那句话就没法成立。
 *
 * 所以拆成两个读法：`readFrame` 只认答复（不认领服务端请求，那件事
 * 的理由见它自己那段注释），这一个只认服务端请求。**两边都不猜**。
 */
export interface ServerRequest {
  /** JSON-RPC 允许字符串或数字；答复原样带回同一个。 */
  readonly id: string | number;
  readonly method: string;
  readonly params: unknown;
}

export function readServerRequest(line: string): ServerRequest | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  /*
   * **要有 id 才是请求。**
   *
   * 没有 id 的是通知（`notifications/*`）——它不等回答，答它反而会让
   * 对方收到一条它没问过的答复。
   */
  const id = record["id"];
  if ((typeof id !== "number" && typeof id !== "string") || typeof record["method"] !== "string") {
    return undefined;
  }
  return { id, method: record["method"], params: record["params"] };
}

/** 清单分页：对方给了 `nextCursor` 就带着它再要下一页。 */
const pageParams = (cursor: string | undefined): Readonly<Record<string, unknown>> =>
  cursor === undefined ? {} : { cursor };

export function listResourcesRequest(id: number, cursor?: string): JsonRpcRequest {
  return { jsonrpc: "2.0", id, method: "resources/list", params: pageParams(cursor) };
}

export function readResourceRequest(id: number, uri: string): JsonRpcRequest {
  return { jsonrpc: "2.0", id, method: "resources/read", params: { uri } };
}

export function listPromptsRequest(id: number, cursor?: string): JsonRpcRequest {
  return { jsonrpc: "2.0", id, method: "prompts/list", params: pageParams(cursor) };
}

/** 这一页之后还有没有。空串、非字符串都当没有。 */
function nextCursorOf(result: Readonly<Record<string, unknown>>): string | undefined {
  const held = result.nextCursor;
  return typeof held === "string" && held.length > 0 ? held : undefined;
}

export function getPromptRequest(
  id: number,
  name: string,
  args: Readonly<Record<string, unknown>>,
): JsonRpcRequest {
  return { jsonrpc: "2.0", id, method: "prompts/get", params: { name, arguments: args } };
}

/** 一份资源的名字和形状。**正文不在这里**——目录是给人扫一眼的。 */
export interface McpResourceSpec {
  readonly uri: string;
  readonly name: string;
  readonly mimeType: string | undefined;
}

export function readResourceList(result: Readonly<Record<string, unknown>>): {
  readonly resources: readonly McpResourceSpec[];
  /** 有几条读不准，没要。**说出来**，不当对方只有这么几条。 */
  readonly dropped: number;
  /** 对方说后面还有一页。 */
  readonly nextCursor: string | undefined;
} {
  const listed = result.resources;
  if (!Array.isArray(listed)) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "That server's resource list is not a list.",
    );
  }
  const resources: McpResourceSpec[] = [];
  let dropped = 0;
  for (const one of listed) {
    if (typeof one !== "object" || one === null) {
      dropped += 1;
      continue;
    }
    const record = one as Record<string, unknown>;
    // **没有 uri 就没法读它。** 一条读不着的目录项只会让人点了失望。
    if (typeof record["uri"] !== "string" || record["uri"].length === 0) {
      dropped += 1;
      continue;
    }
    resources.push({
      uri: record["uri"],
      name: typeof record["name"] === "string" ? record["name"] : record["uri"],
      mimeType: typeof record["mimeType"] === "string" ? record["mimeType"] : undefined,
    });
  }
  return { resources: Object.freeze(resources), dropped, nextCursor: nextCursorOf(result) };
}

/** 一份提示模板。参数形状**照对方声明的那份**，不给兜底。 */
export interface McpPromptSpec {
  readonly name: string;
  readonly description: string | undefined;
  readonly arguments: readonly {
    readonly name: string;
    readonly required: boolean;
  }[];
}

export function readPromptList(result: Readonly<Record<string, unknown>>): {
  readonly prompts: readonly McpPromptSpec[];
  readonly dropped: number;
  readonly nextCursor: string | undefined;
} {
  const listed = result.prompts;
  if (!Array.isArray(listed)) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "That server's prompt list is not a list.",
    );
  }
  const prompts: McpPromptSpec[] = [];
  let dropped = 0;
  for (const one of listed) {
    if (typeof one !== "object" || one === null) {
      dropped += 1;
      continue;
    }
    const record = one as Record<string, unknown>;
    if (typeof record["name"] !== "string" || record["name"].length === 0) {
      dropped += 1;
      continue;
    }
    const rawArgs = Array.isArray(record["arguments"]) ? record["arguments"] : [];
    const args: { name: string; required: boolean }[] = [];
    let badArg = false;
    for (const arg of rawArgs) {
      if (typeof arg !== "object" || arg === null || typeof (arg as { name?: unknown }).name !== "string") {
        /*
         * **参数形状读不准，整份模板不要。**
         *
         * 和工具那一条同理：形状不明的参数会让调用方照自己的猜想去
         * 填，而填完那份要送进模型。少一份模板是少一个能力，给错
         * 形状是一次错误的注入。
         */
        badArg = true;
        break;
      }
      const one = arg as { name: string; required?: unknown };
      args.push({ name: one.name, required: one.required === true });
    }
    if (badArg) {
      dropped += 1;
      continue;
    }
    prompts.push({
      name: record["name"],
      description: typeof record["description"] === "string" ? record["description"] : undefined,
      arguments: Object.freeze(args),
    });
  }
  return { prompts: Object.freeze(prompts), dropped, nextCursor: nextCursorOf(result) };
}

/** 一份资源的正文。**永远是不可信数据。** */
export interface McpResourceContent {
  readonly uri: string;
  readonly mimeType: string | undefined;
  readonly text: string;
  /** 有几块不是文字，收不下。**说出来**，不当没看见。 */
  readonly dropped: number;
}

export function readResourceResult(
  result: Readonly<Record<string, unknown>>,
  uri: string,
): McpResourceContent {
  const contents = result.contents;
  if (!Array.isArray(contents)) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "That server's resource read did not come back as contents.",
    );
  }
  const text: string[] = [];
  let mimeType: string | undefined;
  let dropped = 0;
  for (const one of contents) {
    if (typeof one !== "object" || one === null) {
      dropped += 1;
      continue;
    }
    const record = one as Record<string, unknown>;
    if (typeof record["text"] !== "string") {
      /*
       * 二进制那一块（`blob`）**收不下**。
       *
       * 它是 base64，解出来是字节；把字节当文字塞进事件账，账上就多
       * 了一大段谁也读不懂的东西。少收一块要说出来，不当没看见。
       */
      dropped += 1;
      continue;
    }
    if (mimeType === undefined && typeof record["mimeType"] === "string") {
      mimeType = record["mimeType"];
    }
    text.push(record["text"]);
  }
  return { uri, mimeType, text: text.join("\n"), dropped };
}

/** 取回来的提示模板正文。**填完了仍然是不可信数据。** */
export interface McpPromptContent {
  readonly description: string | undefined;
  readonly messages: readonly {
    /**
     * **只有这两种。** 外部服务说不出「系统」这个角色来。
     *
     * 收下一条 `role: "system"` 就是把外部数据提权：那份内容会以
     * 「这台机器自己定的规矩」的身份进模型，而它是对面写的。
     */
    readonly role: "user" | "assistant";
    readonly text: string;
  }[];
  readonly dropped: number;
}

/** 外部服务能说的角色。**`system` 不在里面**，理由见上。 */
const OUTSIDE_ROLES = ["user", "assistant"] as const;

export function readPromptResult(result: Readonly<Record<string, unknown>>): McpPromptContent {
  const listed = result.messages;
  if (!Array.isArray(listed)) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "That server's prompt did not come back as messages.",
    );
  }
  const messages: { role: "user" | "assistant"; text: string }[] = [];
  let dropped = 0;
  for (const one of listed) {
    if (typeof one !== "object" || one === null) {
      dropped += 1;
      continue;
    }
    const record = one as Record<string, unknown>;
    const content = record["content"];
    const raw = record["role"];
    const role = OUTSIDE_ROLES.find((known) => known === raw);
    if (
      role === undefined ||
      typeof content !== "object" ||
      content === null ||
      (content as { type?: unknown }).type !== "text" ||
      typeof (content as { text?: unknown }).text !== "string"
    ) {
      dropped += 1;
      continue;
    }
    messages.push({ role, text: (content as { text: string }).text });
  }
  return {
    description: typeof result.description === "string" ? result.description : undefined,
    messages: Object.freeze(messages),
    dropped,
  };
}

/** The answer to a server asking whether anyone is still there. One that hears nothing back ends the session. */
export function pingResponse(id: string | number): Readonly<Record<string, unknown>> {
  return { jsonrpc: "2.0", id, result: {} };
}
