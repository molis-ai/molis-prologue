import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { BackgroundOutput } from "../../host/core/index.js";
import type { McpConnection, McpHandshake, McpToolSpec } from "../core/index.js";
import {
  elicitResponse,
  isElicitRequest,
  readElicitRequest,
  readServerRequest,
  type ElicitReply,
  type ElicitRequest,
} from "../core/index.js";
import {
  authorizeMcpRequest,
  callToolOn,
  cancelledAfterSend,
  clampListPages,
  cancelledBeforeSend,
  cancelledNotification,
  combineMcpSignals,
  createFrameReader,
  encodeFrame,
  extractMcpToolCall,
  initializedNotification,
  initializeRequest,
  invokeMcpSyncCheck,
  isError,
  listDeclared,
  listToolsRequest,
  mcpControlAborted,
  mcpRefused,
  readInitializeResult,
  readToolList,
  unknownMcpResult,
  whenMcpAborted,
  type McpCapabilities,
  type JsonRpcFrame,
  type JsonRpcRequest,
  type McpRequestControl,
  type McpRequestGuard,
  type McpRequestGuardLease,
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
  /**
   * 允许透传的环境变量名。**名单之外一律不给**——密钥不靠环境变量漏过去。
   *
   * 不给就用 `DEFAULT_MCP_ENV_ALLOWLIST`，其中的代理变量值里带用户名 / 密码时那一个不给
   * （见 `onDiagnostic`）。这里**点名**的变量原样透传——那是 App 的决定。
   */
  readonly envAllowlist?: readonly string[];
  /** 起进程时有哪个缺省透传的变量没给、为什么。不带变量的值。 */
  readonly onDiagnostic?: (diagnostic: McpStdioDiagnostic) => void;
  /** 一次请求等多久。 */
  readonly requestTimeoutMs?: number;
  /**
   * 信这台服务器给工具标的 `readOnlyHint`。**默认不信**：没打开时每一笔 `tools/call` 派出后
   * 结果未知都进对账；打开后，标了只读的那几件超时报普通失败、取消报普通取消。App 配置，不问人。
   */
  readonly trustReadOnlyHint?: boolean;
  /** 资源 / 提示清单最多拉几页（DoS 地板）。缺省 100，夹紧到 1..10 000；拉到上限标 `truncated`。 */
  readonly maxListPages?: number;
  /**
   * Structured per-request authorization guard (pre-send sync fence, dispatch notification, and response check).
   * Eliminates wire-level JSON-RPC re-parsing at the Host boundary.
   */
  readonly guard?: McpRequestGuard;
  /**
   * Check the original request after its reply is matched, before its content can leave the transport.
   * Return undefined synchronously. A throw or another return value leaves the original dispatched effect unknown.
   */
  readonly assertResponseCurrent?: (request: {
    readonly sessionId: string;
    readonly requestId: number;
    readonly method: string;
  }) => void;
}

export const DEFAULT_MCP_REQUEST_TIMEOUT_MS = 30_000;

type StdioReply = { readonly ok: true; readonly result: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly error: unknown };

function responseIsCurrent(
  spec: StdioServerSpec,
  lease: McpRequestGuardLease | undefined,
  sessionId: string,
  request: JsonRpcRequest,
): boolean {
  try {
    invokeMcpSyncCheck(lease?.assertResultCurrent);
    const result: unknown = spec.assertResponseCurrent?.({ sessionId, requestId: request.id, method: request.method });
    if (result === undefined) return true;
    void Promise.resolve(result).catch(() => undefined);
    return false;
  } catch {
    return false;
  }
}

function checkedReply(
  spec: StdioServerSpec,
  lease: McpRequestGuardLease | undefined,
  sessionId: string,
  request: JsonRpcRequest,
  frame: JsonRpcFrame,
): StdioReply {
  if (!responseIsCurrent(spec, lease, sessionId, request)) {
    return { ok: false, error: unknownMcpResult(request.method, "the original response is no longer authorized") };
  }
  if (isError(frame)) {
    return { ok: false, error: mcpRefused(request.method, frame.code, frame.message) };
  }
  return { ok: true, result: frame.result };
}

async function authorizeStdioOutbound(
  guard: McpRequestGuard | undefined,
  sessionId: string,
  method: string,
  request?: JsonRpcRequest,
): Promise<McpRequestGuardLease | undefined> {
  const tool = request === undefined ? undefined : extractMcpToolCall(request);
  return authorizeMcpRequest(guard, {
    transport: "stdio",
    method,
    sessionId,
    ...(request === undefined ? {} : { requestId: request.id }),
    ...(tool === undefined ? {} : { tool }),
  });
}

/**
 * 不点名时透传哪几个环境变量。
 *
 * 和工作区跑命令那一处同一套名单起点，外加子进程常用的临时目录、用户名、XDG 目录与
 * 企业代理（代理地址带用户名 / 密码时那一个不给，见 `StdioServerSpec.envAllowlist`）。**空名单起不来任何服务**：没有 `PATH` 就找不到可执行文件，而那不是
 * 「更安全」，是「不可用」。密钥不靠这几个漏出去——要密钥的服务在清单里声明类别，
 * 由 Host 注入；注入类变量（`LD_*`、`DYLD_*`、`NODE_OPTIONS`…）与 `SSH_AUTH_SOCK`
 * 由 Host 硬拦，写进名单也不给。
 */
export const DEFAULT_MCP_ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "LANG",
  "TZ",
  "TMPDIR",
  "USER",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
  "XDG_RUNTIME_DIR",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
] as const;

/** 缺省名单里会带上凭据的那几个：代理地址可以写成 `http://用户:密码@代理`。 */
const PROXY_VARIABLES: ReadonlySet<string> = new Set(["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]);

/** 起 stdio 子进程时记下的一条诊断。**不带变量的值，也不带里面的凭据。** */
export interface McpStdioDiagnostic {
  readonly kind: "env-withheld";
  readonly variable: string;
  /**
   * `proxy-userinfo`：值里带用户名或密码；`env-unreadable`：这一侧读不到进程环境（例如 WebView），
   * 查不了有没有带，就不给。要给就在 `envAllowlist` 里点名。
   */
  readonly reason: "proxy-userinfo" | "env-unreadable";
  readonly message: string;
}

/** 一个代理地址里带没带用户名 / 密码。没写 scheme 的按 `http://` 读；读不成时见 `@` 就当带了。 */
function carriesUserinfo(value: string): boolean {
  const text = value.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    return url.username !== "" || url.password !== "";
  } catch {
    return text.includes("@");
  }
}

/**
 * 缺省名单：代理变量的值带凭据时那一个不给，其余照给。
 *
 * 子进程是第三方代码：`http://user:pass@proxy` 原样递过去，就是把一份凭据交给了外面。
 * 值在这一侧读（Node Host 与 SDK 同进程，读到的就是 Host 要透传的那一份）；读不到进程
 * 环境时查不了，代理变量一律不给。诊断只说哪个变量、为什么，不带值。
 */
function defaultEnvAllowlist(note: ((diagnostic: McpStdioDiagnostic) => void) | undefined): readonly string[] {
  const env = (globalThis as { process?: { env?: Readonly<Record<string, string | undefined>> } }).process?.env;
  return DEFAULT_MCP_ENV_ALLOWLIST.filter((name) => {
    if (!PROXY_VARIABLES.has(name)) return true;
    const value = env === undefined ? undefined : env[name];
    if (env !== undefined && (value === undefined || !carriesUserinfo(value))) return true;
    const reason = env === undefined ? "env-unreadable" : "proxy-userinfo";
    note?.({
      kind: "env-withheld",
      variable: name,
      reason,
      message: reason === "proxy-userinfo"
        ? `${name} was not passed to the MCP server: its proxy address carries a user name or password. List it in envAllowlist to pass it anyway.`
        : `${name} was not passed to the MCP server: the environment could not be checked for proxy credentials here. List it in envAllowlist to pass it anyway.`,
    });
    return false;
  });
}

/** 一条连上的 stdio 会话：能发请求，也能关掉。 */
export interface McpStdioSession {
  /** 发一条请求。**id 由会话自己发**，调用方不必也不该管。 */
  request(
    build: (id: number) => JsonRpcRequest,
    control?: McpRequestControl,
  ): Promise<Readonly<Record<string, unknown>>>;
  close(): Promise<void>;
  readonly tools: readonly McpToolSpec[];
  readonly serverName: string;
  /** 对方**自己说**它有哪几样。资源和提示按它决定给不给得出。 */
  readonly capabilities: McpCapabilities;
  /** 资源 / 提示清单最多拉几页（已夹紧）。 */
  readonly maxListPages: number;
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
  /**
   * 对方向人要一份表单时问谁。
   *
   * **不接就是不支持**：那时对方会收到一句明确的拒绝，而不是一直
   * 等着。接了的话，这一层把它交出去，答案怎么来的这一层不管——
   * 那是等人账本的事。
   */
  readonly onElicit?: (request: ElicitRequest) => Promise<ElicitReply>;
  /** 连接 / 握手过程中取消。**initialize 本身不发 cancelled**，取消连接用关传输。 */
  readonly signal?: AbortSignal;
  /** 对端进程自己退了。装配根用来更新健康，不另做事件系统。 */
  readonly onClosed?: () => void;
}): Promise<McpStdioSession> {
  const timeoutMs = input.spec.requestTimeoutMs ?? DEFAULT_MCP_REQUEST_TIMEOUT_MS;
  const opened = await input.port.openInteractive({
    rootRef: input.spec.rootRef,
    executable: input.spec.executable,
    argv: input.spec.argv ?? [],
    cwd: input.spec.cwd ?? ".",
    envAllowlist: input.spec.envAllowlist ?? defaultEnvAllowlist(input.spec.onDiagnostic),
    timeoutMs,
  });

  const reader = createFrameReader();

  /**
   * 对方向人要一份表单。
   *
   * **这一层只负责把话接过来、把答案送回去**：读成有界表单、进等人
   * 账本、等人答，全在 `mcp/core/elicit` 和等人账本那一侧。没接
   * `onElicit` 就是不支持——那时**明着回一句拒绝**，不是沉默：
   * 对方那一笔在等回答，不答它会一直等到自己超时。
   */
  const answerElicitation = async (asked: {
    readonly id: string | number;
    readonly params: unknown;
  }): Promise<void> => {
    let reply: ElicitReply;
    try {
      if (input.onElicit === undefined) {
        throw createPrologueError(
          "MCP_ELICIT_UNSUPPORTED",
          "This connection has nobody to ask.",
        );
      }
      reply = await input.onElicit(readElicitRequest(asked.params));
    } catch {
      /*
       * 读不成、没人可问、人拒绝了——**对方看到的都是「没给」**。
       *
       * 不把失败原因回过去：那句话里可能有我们这边的细节，而对方
       * 只需要知道这一次没拿到。
       */
      reply = { action: "decline" };
    }
    if (!closed) {
      await input.port.writeInteractive({
        sessionId: opened.sessionId,
        text: `${JSON.stringify(elicitResponse(asked.id, reply))}\n`,
      }).catch(() => undefined);
    }
  };
  /** 已经收到、还没被人认领的帧。按 id 找。 */
  const arrived = new Map<number, JsonRpcFrame>();
  let cursor = 0;
  let nextId = 1;
  let closed = false;
  let ready = false;
  let announcedClosed = false;
  let closeJob: Promise<void> | undefined;
  let pumping: Promise<void> | undefined;
  const waiters = new Set<() => void>();

  const announceClosed = (): void => {
    if (announcedClosed) return;
    announcedClosed = true;
    input.onClosed?.();
  };

  const wake = (): void => { for (const one of waiters) one(); };

  const close = async (): Promise<void> => {
    if (closeJob !== undefined) return closeJob;
    closed = true;
    wake();
    closeJob = input.port.closeInteractive(opened.sessionId).catch(() => undefined).then(() => { announceClosed(); });
    return closeJob;
  };

  const pump = async (): Promise<void> => {
    if (pumping !== undefined) return pumping;
    const job = (async () => {
      const slice = await input.port.readInteractive({ sessionId: opened.sessionId, cursor });
      cursor = slice.cursor;
      if (slice.stdout.length > 0) {
        const read = reader.push(slice.stdout);
        for (const frame of read.frames) arrived.set(frame.id, frame);
        for (const line of read.others) {
          const asked = readServerRequest(line);
          if (asked === undefined || !isElicitRequest(asked)) continue;
          void answerElicitation(asked);
        }
      }
      if (slice.done) {
        closed = true;
        wake();
        announceClosed();
      }
    })();
    pumping = job;
    try { await job; } finally { if (pumping === job) pumping = undefined; }
  };

  const waitTick = async (signal: AbortSignal): Promise<void> => {
    if (signal.aborted || closed) {
      return;
    }
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) {
          return;
        }
        done = true;
        waiters.delete(onWake);
        signal.removeEventListener("abort", onAbort);
        resolve();
      };
      const onWake = (): void => finish();
      const onAbort = (): void => finish();
      waiters.add(onWake);
      signal.addEventListener("abort", onAbort, { once: true });
      void input.sleep(10).then(finish);
    });
  };

  const handshakeLost = (method: string): ReturnType<typeof createPrologueError> =>
    method === "initialize" || !ready
      ? cancelledBeforeSend(method)
      : unknownMcpResult(method);

  const request = (
    build: (id: number) => JsonRpcRequest,
    control?: McpRequestControl,
  ): Promise<Readonly<Record<string, unknown>>> => {
    /*
     * **每一条自己发 id。**
     *
     * 两条请求共用一个 id 时，先回来的那一条会被后一条认领走——而
     * 它们问的根本不是同一件事。
     */
    const built = build(nextId++);
    if (closed) {
      return Promise.reject(
        createPrologueError("MCP_NOT_CONNECTED", "That MCP server is no longer running."),
      );
    }
    if (mcpControlAborted(control)) {
      return Promise.reject(cancelledBeforeSend(built.method));
    }

    let sent = false;
    let settled = false;
    let sealed = false;
    let cancelJob: Promise<void> | undefined;
    let abortError: unknown | undefined;
    let resolve!: (result: Readonly<Record<string, unknown>>) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<Readonly<Record<string, unknown>>>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const localAbort = new AbortController();
    const combined = combineMcpSignals(control?.signal, localAbort.signal) ?? localAbort.signal;

    const settle = (next: StdioReply): void => {
      if (settled) {
        return;
      }
      settled = true;
      sealed = true;
      localAbort.abort();
      wake();
      if (next.ok) {
        resolve(next.result);
      } else {
        reject(next.error);
      }
    };

    const finish = (next: StdioReply): void => {
      if (settled || sealed) {
        return;
      }
      settle(next);
    };

    const abortThis = async (error?: unknown): Promise<void> => {
      if (settled) {
        return;
      }
      if (!sent || built.method === "initialize" || !ready) {
        /*
         * 没发出去，或取消的是握手 / initialize。
         * **不发 cancelled 通知**，取消连接用关传输。
         */
        finish({ ok: false, error: error ?? cancelledBeforeSend(built.method) });
        if (built.method === "initialize" || !ready) {
          await close();
        }
        return;
      }
      /*
       * 立刻封掉迟到成功；按 id 只写一次 cancelled；等这条写完才结算。
       * 期限和控制面上的 abort 共用这一段未完收尾，不让调用方先拿到终态。
       */
      abortError ??= error ?? cancelledAfterSend(built.method);
      if (cancelJob === undefined) {
        sealed = true;
        localAbort.abort();
        wake();
        cancelJob = input.port
          .writeInteractive({
            sessionId: opened.sessionId,
            text: cancelledNotification(built.id),
          })
          .catch(() => undefined);
      }
      await cancelJob;
      settle({ ok: false, error: abortError ?? cancelledAfterSend(built.method) });
    };

    const stopListening = whenMcpAborted(control, abortThis);
    void (async () => {
      try {
        if (mcpControlAborted(control) || closed) { await abortThis(); return; }
        const lease = await authorizeStdioOutbound(input.spec.guard, opened.sessionId, built.method, built);
        if (mcpControlAborted(control) || closed) { await abortThis(); return; }
        invokeMcpSyncCheck(lease?.assertCurrent);
        await input.port.writeInteractive({ sessionId: opened.sessionId, text: encodeFrame(built) });
        sent = true;
        lease?.onDispatched?.();
        if (mcpControlAborted(control) || closed) { await abortThis(); return; }

        const deadline = (await input.now()) + timeoutMs;
        while (!settled) {
          await pump();
          if (settled) break;
          const frame = arrived.get(built.id);
          if (frame !== undefined) {
            arrived.delete(built.id);
            if (sealed) break;
            if (mcpControlAborted(control)) { await abortThis(); break; }
            finish(checkedReply(input.spec, lease, opened.sessionId, built, frame));
            break;
          }
          if (sealed) break;
          if (closed) {
            finish({
              ok: false,
              error: sent
                ? handshakeLost(built.method)
                : createPrologueError(
                    "MCP_NOT_CONNECTED",
                    `That MCP server exited before answering ${built.method}.`,
                  ),
            });
            break;
          }
          if ((await input.now()) > deadline) {
            await abortThis(
              sent && ready && built.method !== "initialize"
                ? unknownMcpResult(
                    built.method,
                    `it did not finish within ${timeoutMs}ms`,
                  )
                : createPrologueError(
                    "MCP_CALL_FAILED",
                    `That MCP server did not answer ${built.method} within ${timeoutMs}ms.`,
                  ),
            );
            break;
          }
          await waitTick(combined);
        }
      } catch (error) {
        finish({ ok: false, error });
      } finally {
        stopListening();
      }
    })();

    return promise;
  };

  const handshakeControl: McpRequestControl | undefined =
    input.signal === undefined ? undefined : { signal: input.signal };

  try {
    if (input.signal?.aborted === true) {
      await close();
      throw cancelledBeforeSend("initialize");
    }
    const hello = readInitializeResult(
      await request(
        (id) => initializeRequest(id, input.clientName, { elicitation: input.onElicit !== undefined }),
        handshakeControl,
      ),
    );
    const initLease = await authorizeStdioOutbound(input.spec.guard, opened.sessionId, "notifications/initialized");
    invokeMcpSyncCheck(initLease?.assertCurrent);
    await input.port.writeInteractive({ sessionId: opened.sessionId, text: initializedNotification() });
    initLease?.onDispatched?.();
    const listed = hello.capabilities.tools === false
      ? { tools: [], dropped: 0 }
      : readToolList(
          await request((id) => listToolsRequest(id), handshakeControl),
          input.spec.trustReadOnlyHint === true,
        );
    ready = true;
    return {
      tools: listed.tools,
      serverName: hello.serverName,
      capabilities: hello.capabilities,
      maxListPages: clampListPages(input.spec.maxListPages),
      request,
      close,
    };
  } catch (error) {
    /*
     * **握手不过就不留着进程。**
     *
     * 留一个连不上的在那儿，下一次重连会再起一个，而第一个还占着
     * stdin 等我们说话——重试几次就是一把没人管的进程。
     */
    await close();
    throw error;
  }
}

/**
 * 把一条 stdio 会话包成 `McpHandshake`。
 *
 * 登记表要的就是这个形状——**SDK 自带传输**之后，App 不必再注入一个
 * 握手函数才能连上。注入那条路留着：进程内挂接仍然只能由装配根给。
 *
 * **它和装配根的 `connectMcp` 现在填的是同一份清单**（`listDeclared`）：
 * 两条路各写一遍「按能力列」的话，迟早只有一条是对的——之前就是这样，
 * 这一份按需求列着，走的那一份恒置空。
 *
 * 仍然没有消费者：装配根用自己那条，因为它还要把会话留住（`tools/call`
 * 得走同一条管子）、还要把 `onElicit` 透下去。这一份留给「App 想自己挑
 * 管子但不想自己写握手」——**它接不了征求**：这里没有那个口子，对方问
 * 过来会被回一句拒绝。要答就走 `connectMcp`。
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
      // 资源和提示**按对方说的来**，判据在 `listDeclared` 里只有一份。
      ...(await listDeclared({ session, capabilities: session.capabilities })),
    };
  };
}

/** 经这条会话发一次 `tools/call`。**同一条管子**，不另开连接；读法与生命周期主人同一份（`callToolOn`）。 */
export function callOverStdio(
  session: McpStdioSession,
  name: string,
  args: Readonly<Record<string, unknown>>,
  control?: McpRequestControl,
): Promise<string> {
  return callToolOn(session, name, args, control);
}

/*
 * 资源目录、读一份资源、提示模板那几件事**不在这一册**。
 *
 * 它们搬去了 `mcp/core/resources.ts`——那一册是「资源与提示」的主人，
 * 而那几个函数一个都没用到 stdio 会话的别的成员，只要「能发一条请求」。
 * 留在这里的话，HTTP 那条管子想说同一句话就得反过来 import 一个
 * stdio 插件，两个适配器互相依赖；而想把「按能力列清单」放进 core，
 * core 又得反向依赖 plugin。
 */
