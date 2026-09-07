import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { McpConnection, McpHandshake, McpToolSpec } from "../core/index.js";
import {
  createFrameReader,
  encodeFrame,
  initializeRequest,
  isError,
  listToolsRequest,
  readInitializeResult,
  readToolList,
  type JsonRpcRequest,
  type McpCapabilities,
} from "../core/index.js";

/**
 * 按 HTTP 真正连上一个外部 MCP 服务。
 *
 * **同一条出网路径，第三条通道。** 地址闸、只认 https（回环除外）、
 * 重定向换来源要拒——这几条判据在出网那一侧只有一份，这里不重写。
 * 通道标成 `mcp`：**放行了网页不等于放行了 MCP**，前者是读一页公开
 * 内容，后者是让一个外部服务往这台机器上挂一批能被模型点名的工具。
 *
 * 和 stdio 那一半的分工：话都是 `mcp/core` 说的，只有管子不同。
 */

/** 这一层要 Host 的哪两件事。**只要出网那两个方法。** */
export interface McpHttpPort {
  prepareModelNetwork(input: {
    readonly channel: "mcp";
    readonly endpoint: string;
    readonly credentialRef?: ExactRef<"credential">;
    readonly body: Uint8Array;
    readonly timeoutMs: number;
    readonly authScheme: "bearer" | "none";
  }): Promise<{ readonly id: string }>;
  executeModelNetwork(input: {
    readonly handle: { readonly id: string };
    /** 一块**已经解好码的文本**——出网那一侧就是这么给的，不是字节。 */
    readonly onFrame: (chunk: string) => void;
    /** 完成还是被掐了。**这一层不看**，但要如实转出去。 */
  }): Promise<unknown>;
}

export interface HttpServerSpec {
  readonly endpoint: string;
  /**
   * 这一次用哪把钥匙。
   *
   * **不给就是不带**——本机起的 MCP 服务多半没有钥匙。密钥的值从头到尾
   * 不进 JavaScript：这里只握一个引用，Host 在派出那一刻才换成真内容。
   */
  readonly credentialRef?: ExactRef<"credential">;
  readonly requestTimeoutMs?: number;
}

export const DEFAULT_MCP_HTTP_TIMEOUT_MS = 30_000;

export interface McpHttpSession {
  request(build: (id: number) => JsonRpcRequest): Promise<Readonly<Record<string, unknown>>>;
  readonly tools: readonly McpToolSpec[];
  readonly serverName: string;
  /**
   * 对方**自己说**它有哪几样。
   *
   * 和 stdio 那一半同一份：能力是握手结果的一部分，两种管子读到的
   * 是同一句话——只在其中一边带上的话，「这个服务支不支持资料」
   * 会变成「你走的是哪条管子」。
   */
  readonly capabilities: McpCapabilities;
}

/**
 * 连上、握手、拉工具快照。
 *
 * HTTP 这条路**一次请求一次往返**：没有长连接，也就没有「连着」这个
 * 状态可以假装——每一笔都自己出网、自己过闸。
 */
export async function openMcpHttp(input: {
  readonly port: McpHttpPort;
  readonly spec: HttpServerSpec;
  readonly clientName: string;
}): Promise<McpHttpSession> {
  let nextId = 1;

  const request = async (
    build: (id: number) => JsonRpcRequest,
  ): Promise<Readonly<Record<string, unknown>>> => {
    const built = build(nextId++);
    const handle = await input.port.prepareModelNetwork({
      channel: "mcp",
      endpoint: input.spec.endpoint,
      ...(input.spec.credentialRef === undefined
        ? {}
        : { credentialRef: input.spec.credentialRef }),
      body: new TextEncoder().encode(encodeFrame(built)),
      timeoutMs: input.spec.requestTimeoutMs ?? DEFAULT_MCP_HTTP_TIMEOUT_MS,
      // 没钥匙就一个认证头也不加。**不编一个空 Bearer。**
      authScheme: input.spec.credentialRef === undefined ? "none" : "bearer",
    });

    /*
     * 回来的字节按和 stdio 同一套切帧。
     *
     * 一次响应可能是一行 JSON，也可能是 SSE 那种多行——两种都按换行
     * 切得动，因为我们只认「有数字 id 且没有 method」的那几行，别的
     * 一律跳过。**不为 SSE 另写一套解析**：那会变成第二份「什么算一帧」
     * 的判断，而两份判断迟早会不一致。
     */
    const reader = createFrameReader();
    let answer: Readonly<Record<string, unknown>> | undefined;
    let refused: string | undefined;
    await input.port.executeModelNetwork({
      handle,
      onFrame: (chunk) => {
        /*
         * **这一侧不接对方主动发来的请求。**
         *
         * 不是漏了：HTTP 这条管子是「发一次、读一段回来」，没有一条
         * 能把答复送回去的路——而征求要的正是「对方问、我们答、它
         * 接着做完这一次」。硬接的话只能假装答过，那比不接更坏。
         *
         * 要支持的话得先有双向通道（SSE 加回帖那种），那是另一件事。
         * stdio 那一侧有双向管子，所以征求接在那儿。
         */
        for (const frame of reader.push(chunk).frames) {
          if (frame.id !== built.id) {
            continue;
          }
          if (isError(frame)) {
            // 对方的话**当数据看**，不原样当我们的错误消息。
            refused = `That MCP server refused ${built.method} (code ${frame.code}).`;
            continue;
          }
          answer = frame.result;
        }
      },
    });
    if (refused !== undefined) {
      throw createPrologueError("MCP_CALL_FAILED", refused);
    }
    if (answer === undefined) {
      /*
       * 一次往返回来了，却没有这一笔的答复。
       *
       * **说出来**，不是给一份空结果：空结果会被当成「对方说没有」，
       * 而实际上是我们没读到它说的话。
       */
      throw createPrologueError(
        "MCP_CALL_FAILED",
        `That MCP server did not answer ${built.method}.`,
      );
    }
    return answer;
  };

  const hello = readInitializeResult(
    await request((id) => initializeRequest(id, input.clientName)),
  );
  const listed = readToolList(await request((id) => listToolsRequest(id)));
  return {
    tools: listed.tools,
    serverName: hello.serverName,
    capabilities: hello.capabilities,
    request,
  };
}

/**
 * 把一条 HTTP 会话包成 `McpHandshake`。**SDK 自带传输**之后 App 不必再注入。
 *
 * **现在没有消费者**：装配根的 `connectMcp` 自己手工组装快照，没走这里。
 * 要么接上，要么删掉——留着一份没人调的握手，下一个人会以为连上 HTTP
 * MCP 走的是这条路。
 */
export function httpHandshake(input: {
  readonly port: McpHttpPort;
  readonly spec: HttpServerSpec;
  readonly clientName: string;
  readonly onOpen: (session: McpHttpSession) => void;
}): McpHandshake {
  return async (connection: McpConnection) => {
    const session = await openMcpHttp({
      port: input.port,
      spec: input.spec,
      clientName: input.clientName,
    });
    input.onOpen(session);
    return {
      protocolMajor: connection.protocolMajor,
      tools: session.tools,
      /*
       * **这一半还没按能力真列**，先交空的。
       *
       * 「明确不支持」是 MCP sampling / roots 的立场，resources / prompts
       * 不在其中：需求要三个控制面分开报，判据是对方 `capabilities` 里
       * **有没有那个键**（见 `mcp/resources.md`）。stdio 那一半的
       * `stdioHandshake` 已经这么做了，这一半没有——所以从这条路连上的
       * App 看不到有哪些资源可读，尽管 `readResourceOn` 本身是通的。
       */
      resources: [],
      prompts: [],
    };
  };
}
