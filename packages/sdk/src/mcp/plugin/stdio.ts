import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { BackgroundOutput } from "../../host/core/index.js";
import type { McpConnection, McpHandshake, McpToolSpec } from "../core/index.js";
import {
  callToolRequest,
  createFrameReader,
  encodeFrame,
  getPromptRequest,
  initializeRequest,
  isError,
  listPromptsRequest,
  listResourcesRequest,
  listToolsRequest,
  readInitializeResult,
  readPromptList,
  readPromptResult,
  readResourceList,
  readResourceRequest,
  readResourceResult,
  readToolList,
  readToolResult,
  type McpCapabilities,
  type McpPromptContent,
  type McpPromptSpec,
  type McpResourceContent,
  type McpResourceSpec,
  type JsonRpcFrame,
  type JsonRpcRequest,
} from "../core/index.js";

/**
 * 按 stdio 真正连上一个外部 MCP 服务。
 *
 * **管子是 Host 的，话是 `mcp/core` 说的。** 这一层只把两头接起来：
 * 起进程、往 stdin 写一行、按游标读 stdout、切成帧。域代码不碰
 * `child_process`——那是 Host 那一侧的事。
 *
 * 用的是 Host 已有的交互进程口（合同里写明「走的是管道」，正是
 * JSON-RPC 要的）。**因此它要一份授权根**：起一个本机进程本来就该
 * 先有人授权过这台机器上的什么东西。另开一条不过门的起进程路径会
 * 好用得多，也正是这套东西不许有的那种路径。
 */

/** 这一层要 Host 的哪几件事。**只要这四样。** */
export interface McpProcessPort {
  openInteractive(request: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly executable: string;
    readonly argv: readonly string[];
    readonly cwd: string;
    readonly envAllowlist: readonly string[];
    readonly timeoutMs: number;
  }): Promise<{ readonly sessionId: string }>;
  writeInteractive(input: { readonly sessionId: string; readonly text: string }): Promise<void>;
  readInteractive(input: {
    readonly sessionId: string;
    readonly cursor?: number;
  }): Promise<BackgroundOutput>;
  closeInteractive(sessionId: string): Promise<void>;
}

export interface StdioServerSpec {
  readonly rootRef: ExactRef<"authorized-root">;
  readonly executable: string;
  readonly argv?: readonly string[];
  /** 相对授权根的工作目录。 */
  readonly cwd?: string;
  /** 允许透传的环境变量名。**名单之外一律不给**——密钥不靠环境变量漏过去。 */
  readonly envAllowlist?: readonly string[];
  /** 一次请求等多久。 */
  readonly requestTimeoutMs?: number;
}

export const DEFAULT_MCP_REQUEST_TIMEOUT_MS = 30_000;

/**
 * 不点名时透传哪几个环境变量。
 *
 * 和工作区跑命令那一处同一份名单。**空名单起不来任何服务**：没有
 * `PATH` 就找不到可执行文件，而那不是「更安全」，是「不可用」。
 * 密钥不靠这几个漏出去——要密钥的服务在清单里声明类别，由 Host 注入。
 */
export const DEFAULT_MCP_ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TZ"] as const;

/** 一条连上的 stdio 会话：能发请求，也能关掉。 */
export interface McpStdioSession {
  /** 发一条请求。**id 由会话自己发**，调用方不必也不该管。 */
  request(build: (id: number) => JsonRpcRequest): Promise<Readonly<Record<string, unknown>>>;
  close(): Promise<void>;
  readonly tools: readonly McpToolSpec[];
  readonly serverName: string;
  /** 对方**自己说**它有哪几样。资源和提示按它决定给不给得出。 */
  readonly capabilities: McpCapabilities;
}

/**
 * 起进程、握手、拉工具快照。
 *
 * **握手不过就不留着进程。** 版本对不上、对方不回话，都要把它关掉再
 * 抛——留一个连不上的进程在那儿，下一次重连会再起一个，而第一个还
 * 占着 stdin 等我们说话。
 */
export async function openMcpStdio(input: {
  readonly port: McpProcessPort;
  readonly spec: StdioServerSpec;
  readonly clientName: string;
  /** 睡一小会儿再看一眼输出。由装配根给，好让测试换掉它。 */
  readonly sleep: (ms: number) => Promise<void>;
  /** 现在几点。**走 Host 的钟**——域代码不直取系统时钟。 */
  readonly now: () => Promise<number>;
}): Promise<McpStdioSession> {
  const timeoutMs = input.spec.requestTimeoutMs ?? DEFAULT_MCP_REQUEST_TIMEOUT_MS;
  const opened = await input.port.openInteractive({
    rootRef: input.spec.rootRef,
    executable: input.spec.executable,
    argv: input.spec.argv ?? [],
    cwd: input.spec.cwd ?? ".",
    envAllowlist: input.spec.envAllowlist ?? DEFAULT_MCP_ENV_ALLOWLIST,
    timeoutMs,
  });

  const reader = createFrameReader();
  /** 已经收到、还没被人认领的帧。按 id 找。 */
  const arrived = new Map<number, JsonRpcFrame>();
  let cursor = 0;
  let nextId = 1;
  let closed = false;

  const pump = async (): Promise<void> => {
    const slice = await input.port.readInteractive({ sessionId: opened.sessionId, cursor });
    cursor = slice.cursor;
    if (slice.stdout.length > 0) {
      for (const frame of reader.push(slice.stdout)) {
        arrived.set(frame.id, frame);
      }
    }
    if (slice.done) {
      /*
       * 进程自己退了。
       *
       * **说出来**，不是接着轮询到超时——「对方挂了」和「对方在想」
       * 对调用方是两件事：前者该报错，后者该等。
       */
      closed = true;
    }
  };

  const request = async (
    build: (id: number) => JsonRpcRequest,
  ): Promise<Readonly<Record<string, unknown>>> => {
    /*
     * **每一条自己发 id。**
     *
     * 两条请求共用一个 id 时，先回来的那一条会被后一条认领走——而
     * 它们问的根本不是同一件事。
     */
    const built = build(nextId++);
    if (closed) {
      throw createPrologueError("MCP_NOT_CONNECTED", "That MCP server is no longer running.");
    }
    await input.port.writeInteractive({
      sessionId: opened.sessionId,
      text: encodeFrame(built),
    });
    const deadline = (await input.now()) + timeoutMs;
    for (;;) {
      await pump();
      const frame = arrived.get(built.id);
      if (frame !== undefined) {
        arrived.delete(built.id);
        if (isError(frame)) {
          /*
           * 对方说这一次不行。**它的话当数据看**——原样当我们的错误
           * 消息，等于让一个外部服务写我们的错误文本。
           */
          throw createPrologueError(
            "MCP_CALL_FAILED",
            `That MCP server refused ${built.method} (code ${frame.code}).`,
          );
        }
        return frame.result;
      }
      if (closed) {
        throw createPrologueError(
          "MCP_NOT_CONNECTED",
          `That MCP server exited before answering ${built.method}.`,
        );
      }
      if ((await input.now()) > deadline) {
        throw createPrologueError(
          "MCP_CALL_FAILED",
          `That MCP server did not answer ${built.method} within ${timeoutMs}ms.`,
        );
      }
      await input.sleep(10);
    }
  };

  try {
    const hello = readInitializeResult(
      await request((id) => initializeRequest(id, input.clientName)),
    );
    const listed = readToolList(await request((id) => listToolsRequest(id)));
    return {
      tools: listed.tools,
      serverName: hello.serverName,
      capabilities: hello.capabilities,
      request,
      close: async () => {
        closed = true;
        await input.port.closeInteractive(opened.sessionId);
      },
    };
  } catch (error) {
    /*
     * **握手不过就不留着进程。**
     *
     * 留一个连不上的在那儿，下一次重连会再起一个，而第一个还占着
     * stdin 等我们说话——重试几次就是一把没人管的进程。
     */
    await input.port.closeInteractive(opened.sessionId).catch(() => undefined);
    throw error;
  }
}

/**
 * 把一条 stdio 会话包成 `McpHandshake`。
 *
 * 登记表要的就是这个形状——**SDK 自带传输**之后，App 不必再注入一个
 * 握手函数才能连上。注入那条路留着：进程内挂接仍然只能由装配根给。
 */
export function stdioHandshake(input: {
  readonly port: McpProcessPort;
  readonly spec: StdioServerSpec;
  readonly clientName: string;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => Promise<number>;
  /** 连上之后把会话交出去，好让 `tools/call` 走同一条管子。 */
  readonly onOpen: (session: McpStdioSession) => void;
}): McpHandshake {
  return async (connection: McpConnection) => {
    const session = await openMcpStdio({
      port: input.port,
      spec: input.spec,
      clientName: input.clientName,
      sleep: input.sleep,
      now: input.now,
    });
    input.onOpen(session);
    return {
      // 大版本由 `readInitializeResult` 钉死过了，这里回登记时说的那个。
      protocolMajor: connection.protocolMajor,
      tools: session.tools,
      /*
       * 资源和提示**按对方说的来**。
       *
       * 三个控制面分开报，正是为了让「这个服务能干什么」说得清楚：
       * 它没声明的那一样，快照里就是空的，而问它要会稳定地报「不
       * 支持」——不是拿一个空列表让人以为它一份都没写。
       */
      resources: session.capabilities.resources
        ? (await listResourcesOn(session)).map((one) => one.uri)
        : [],
      prompts: session.capabilities.prompts
        ? (await listPromptsOn(session)).map((one) => one.name)
        : [],
    };
  };
}

/** 经这条会话发一次 `tools/call`。**同一条管子**，不另开连接。 */
export async function callOverStdio(
  session: McpStdioSession,
  name: string,
  args: Readonly<Record<string, unknown>>,
): Promise<string> {
  const held = readToolResult(await session.request((id) => callToolRequest(id, name, args)));
  if (held.isError) {
    // **跑成了但结果是失败**，和传输失败不是一回事。
    throw createPrologueError("MCP_CALL_FAILED", `That MCP tool reported a failure: ${held.text}`);
  }
  return held.dropped > 0
    ? `${held.text}\n(${held.dropped} non-text block(s) were not read)`
    : held.text;
}

/**
 * 经这条会话拉一次资源目录。**同一条管子**，不另开连接。
 *
 * 和 `tools/list` 同一个道理：**读不准的那一条直接不要**，而不是给
 * 一个占位——一条读不着的目录项只会让人点了失望。
 */
export async function listResourcesOn(
  session: McpStdioSession,
): Promise<readonly McpResourceSpec[]> {
  return (await readResourceList(await session.request((id) => listResourcesRequest(id))))
    .resources;
}

export async function listPromptsOn(
  session: McpStdioSession,
): Promise<readonly McpPromptSpec[]> {
  return (await readPromptList(await session.request((id) => listPromptsRequest(id)))).prompts;
}

/** 经这条会话读一份资源。**正文是不可信数据。** */
export async function readResourceOn(
  session: McpStdioSession,
  uri: string,
): Promise<McpResourceContent> {
  return readResourceResult(await session.request((id) => readResourceRequest(id, uri)), uri);
}

/** 经这条会话取一份提示模板。**填完的内容仍然是不可信数据。** */
export async function getPromptOn(
  session: McpStdioSession,
  name: string,
  args: Readonly<Record<string, unknown>>,
): Promise<McpPromptContent> {
  return readPromptResult(await session.request((id) => getPromptRequest(id, name, args)));
}
