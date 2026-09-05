import { createPrologueError } from "../../kernel/core/index.js";
import { assertSchemaSupported, type JsonSchema } from "../../model/core/index.js";
import { fingerprintShape } from "./invoke.js";
import type { McpToolSpec } from "./connection.js";

/**
 * MCP 线上说的话：JSON-RPC 2.0。
 *
 * 这一册只管**怎么说**，不管**从哪根管子说出去**。管子（起一个子进程、
 * 发一个 HTTP 请求）是 Host 的事——域代码不碰进程也不碰 socket。
 * 分开之后这一层是纯的：给一段字节，回一批帧，全测得动。
 */

/** 这个构建认哪一版协议。**握手时钉死，禁止静默升级。** */
export const MCP_PROTOCOL_VERSION = "2024-11-05";

/**
 * 一条请求最多多长，一条响应最多多长。**有界**，对方不能把内存撑爆。
 *
 * 单位是**字**不是字节：这一层收发的是文本——Host 的交互进程口给的
 * 就是解好码的字符串，再编回字节只是白绕一圈。
 */
export const MAX_MCP_FRAME_CHARS = 4 * 1024 * 1024;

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
export function encodeFrame(request: JsonRpcRequest): string {
  const line = JSON.stringify(request);
  if (line.includes("\n")) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "A request line may not contain a newline; that would split it into two frames.",
    );
  }
  if (line.length + 1 > MAX_MCP_FRAME_CHARS) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      `That request is longer than ${MAX_MCP_FRAME_CHARS} characters; it was not sent.`,
    );
  }
  return `${line}\n`;
}

/**
 * 按换行把字节切成帧。
 *
 * **半行留着，不猜。** 一次读回来的字节很可能停在一条 JSON 中间——
 * 那一段现在解不开，不代表它坏了。硬解会把一条好好的响应判成协议
 * 错误，然后把连接掐掉。
 */
export function createFrameReader(): {
  push(chunk: string): readonly JsonRpcFrame[];
  /** 还剩多少没凑成一行。**有界**：对方不能用一条永不换行的行撑爆内存。 */
  readonly pending: number;
} {
  let buffer = "";
  return {
    get pending() {
      return buffer.length;
    },
    push(chunk): readonly JsonRpcFrame[] {
      buffer += chunk;
      if (buffer.length > MAX_MCP_FRAME_CHARS) {
        throw createPrologueError(
          "MCP_PROTOCOL_UNSUPPORTED",
          `That response exceeded ${MAX_MCP_FRAME_CHARS} characters without a line break.`,
        );
      }
      const out: JsonRpcFrame[] = [];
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
        const frame = readFrame(line);
        if (frame !== undefined) {
          out.push(frame);
        }
      }
      return Object.freeze(out);
    },
  };
}

/**
 * 一行变成一帧。
 *
 * 读不懂的一行**跳过**，不是把整条连接判死：MCP 服务端也会主动发
 * 通知（没有 `id`），而那些不是给我们这次请求的回答。整条掐掉的话，
 * 一个多话的服务端就永远连不上。
 */
function readFrame(line: string): JsonRpcFrame | undefined {
  let held: unknown;
  try {
    held = JSON.parse(line);
  } catch {
    return undefined;
  }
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

/** 握手那一条。 */
export function initializeRequest(id: number, clientName: string): JsonRpcRequest {
  return {
    jsonrpc: "2.0",
    id,
    method: "initialize",
    params: {
      protocolVersion: MCP_PROTOCOL_VERSION,
      /*
       * **只声明我们真做得到的。**
       *
       * 服务端反过来调模型（`sampling`）、看本机根目录（`roots`）都
       * 不在这一册里——声明了却不实现，对方会照着一个我们接不住的
       * 能力去用。分册的原话是「未列入的能力明确不支持，禁止半实现」。
       */
      capabilities: {},
      clientInfo: { name: clientName, version: "1" },
    },
  };
}

export function listToolsRequest(id: number): JsonRpcRequest {
  return { jsonrpc: "2.0", id, method: "tools/list" };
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
 * **大版本对不上就失败**，不半连着：一个说着另一版协议的服务端，
 * 它的工具形状我们读不准，而读不准的形状会变成一次错误的派出。
 */
export function readInitializeResult(result: Readonly<Record<string, unknown>>): {
  readonly protocolVersion: string;
  readonly serverName: string;
} {
  const version = result.protocolVersion;
  if (typeof version !== "string") {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      "That server did not say which protocol version it speaks.",
    );
  }
  const major = (text: string): string => (text.split("-")[0] ?? text);
  if (major(version) !== major(MCP_PROTOCOL_VERSION)) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      `That server speaks ${version}; this build speaks ${MCP_PROTOCOL_VERSION}.`,
    );
  }
  const info = result.serverInfo;
  const name =
    typeof info === "object" && info !== null && typeof (info as { name?: unknown }).name === "string"
      ? ((info as { name: string }).name)
      : "unnamed";
  return { protocolVersion: version, serverName: name };
}

/**
 * `tools/list` 回来那一份变成工具快照。
 *
 * **形状读不准的那一件直接不要**，而不是给一个「参数随便」的兜底：
 * 一件参数形状不明的工具，模型会照着自己的猜想去调，而那一次是真
 * 副作用。少一件工具是少一个能力，给错形状是一次错误的派出。
 */
export function readToolList(result: Readonly<Record<string, unknown>>): {
  readonly tools: readonly McpToolSpec[];
  /** 有几件读不准，没要。**说出来**，不当对方只有这么几件。 */
  readonly dropped: number;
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
    /*
     * 压根没声明形状。
     *
     * **这一句删掉结果一样**——下面那个 `assertSchemaSupported` 会在
     * `undefined` 上抛 TypeError，照样落进 `catch`。留着是因为「没声明」
     * 和「声明了但核不动」是两回事，靠一个验证器里的 TypeError 来兜
     * 前一种，不叫检查。
     */
    if (typeof schema !== "object" || schema === null) {
      dropped += 1;
      continue;
    }
    const inputShape = schema as Record<string, unknown>;
    /*
     * **这个构建核不动的形状，这一件就不要。**
     *
     * 给一个核不动的 schema 等于给模型一份没人验得了的说明书；少一件
     * 工具是少一个能力，给错形状是一次错误的派出。
     */
    try {
      assertSchemaSupported(inputShape as unknown as JsonSchema);
    } catch {
      dropped += 1;
      continue;
    }
    out.push({
      name: shape.name,
      description: typeof shape.description === "string" ? shape.description : "",
      shapeFingerprint: fingerprintShape(inputShape),
      inputShape,
    });
  }
  return { tools: Object.freeze(out), dropped };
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
