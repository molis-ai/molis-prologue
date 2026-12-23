import { armBoundedTimeout, createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { carriesUserinfo, type BackgroundOutput, type InteractiveProgram } from "../../host/core/index.js";
import type { McpHandshake, McpToolSpec } from "../core/index.js";
import {
  elicitResponse,
  isElicitRequest,
  readElicitRequest,
  pingResponse,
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
  createFrameReader,
  encodeFrame,
  extractMcpToolCall,
  hear,
  initializedNotification,
  initializeRequest,
  invokeMcpSyncCheck,
  isError,
  sessionHandshake,
  listToolsOn,
  mcpControlAborted,
  mcpMessageChars,
  mcpRefused,
  readInitializeResult,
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
    readonly rootRef: ExactRef<"authorized-root"> | null;
    readonly executable: string;
    readonly argv: readonly string[];
    readonly cwd: string;
    readonly envAllowlist: readonly string[];
    readonly envWithoutUserinfo?: readonly string[];
    readonly program?: InteractiveProgram;
    readonly timeoutMs: number;
  }): Promise<{ readonly sessionId: string }>;
  writeInteractive(input: { readonly sessionId: string; readonly text: string }): Promise<void>;
  /** 带 `waitMs`：Host 等到有新输出、进程结束或到点再回（`HP-15`）。 */
  readInteractive(input: {
    readonly sessionId: string;
    readonly cursor?: number;
    readonly waitMs?: number;
  }): Promise<BackgroundOutput>;
  closeInteractive(sessionId: string): Promise<void>;
}

export interface StdioServerSpec {
  /** Omit for an independent service. The Host supplies a private empty directory. */
  readonly rootRef?: ExactRef<"authorized-root">;
  readonly executable: string;
  readonly argv?: readonly string[];
  /** 相对授权根的工作目录。 */
  readonly cwd?: string;
  /**
   * 允许透传的环境变量名。**名单之外一律不给**——密钥不靠环境变量漏过去。
   *
   * 不给就用 `DEFAULT_MCP_ENV_ALLOWLIST`，其中的代理变量值里带用户名 / 密码时那一个不给——
   * 判据在 Host 那一侧（`CommandRequest.envWithoutUserinfo`），读不到进程环境的一侧（Tauri WebView）
   * 也一样。这里**点名**的变量原样透传——那是 App 的决定。
   */
  readonly envAllowlist?: readonly string[];
  /**
   * 起进程时有哪个缺省透传的变量没给、为什么。不带变量的值。
   *
   * 只在这一侧读得到进程环境时报（Node Host 与 SDK 同进程）；读不到环境的一侧照样不给，只是不报。
   */
  readonly onDiagnostic?: (diagnostic: McpStdioDiagnostic) => void;
  /**
   * What the App chose for this program: variables with their values, an open network, a folder of its own, or no isolation. With it
   * `executable` may be an absolute path. See `InteractiveProgram`; left out, the server runs like any command.
   */
  readonly program?: InteractiveProgram;
  /** 一次请求等多久。 */
  readonly requestTimeoutMs?: number;
  /**
   * The longest single message sent to or read from this server, in characters. A larger one is refused. Default 4 Mi
   * (`MAX_MCP_FRAME_CHARS`); an App that hands whole files or pictures through a server asks for more.
   */
  readonly maxMessageChars?: number;
  /**
   * 信这台服务器给工具标的 `readOnlyHint`。**默认不信**：没打开时每一笔 `tools/call` 派出后
   * 结果未知都进对账；打开后，标了只读的那几件超时报普通失败、取消报普通取消。App 配置，不问人。
   */
  readonly trustReadOnlyHint?: boolean;
  /**
   * Hears each notification the server sends, by its method (`notifications/tools/list_changed`…). The rest of it is the server's own data
   * and is not handed on. What a request in flight waits for does not depend on it.
   */
  readonly onNotification?: (method: string) => void;
  /**
   * `false`: the session opens without asking for the tool list, and its `tools` is empty. For an App that lists them itself with
   * `request`, for example to keep fields the SDK does not.
   */
  readonly listTools?: false;
  /** 工具、资源和提示的分页预算。默认拉完，应用可指定有限页数；拉到上限标 `truncated`。 */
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

/**
 * 一次带 `waitMs` 的读空手而回之后歇多久再读。认 `waitMs` 的 Host 只在到点时空手而回，这一下不碰它；
 * 不认的窗口（App 自己包的 Host 没把 `waitMs` 递下去）当场就回，没有这一下就成了不让出的空转。
 */
const EMPTY_READ_BACKOFF_MS = 10;
/** How long one read between requests waits before it starts over. */
const IDLE_READ_MS = 30_000;
/** A window that ignores `waitMs` is asked less and less often while nothing comes. */
const IDLE_BACKOFF_MAX_MS = 1_000;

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
const PROXY_VARIABLES: readonly string[] = ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"];

/** 起 stdio 子进程时记下的一条诊断。**不带变量的值，也不带里面的凭据。** */
export interface McpStdioDiagnostic {
  readonly kind: "env-withheld";
  readonly variable: string;
  /** `proxy-userinfo`：值里带用户名或密码。要给就在 `envAllowlist` 里点名。 */
  readonly reason: "proxy-userinfo";
  readonly message: string;
}

/**
 * 缺省名单下，哪几个代理变量会因为值里带凭据被 Host 扣下：读得到进程环境时逐个报一声。
 *
 * 扣不扣由 Host 决定（它读的就是要透传的那一份）；这里只是让 App 知道少了什么。读不到环境时不报。
 */
function noteWithheldProxies(note: ((diagnostic: McpStdioDiagnostic) => void) | undefined): void {
  const env = (globalThis as { process?: { env?: Readonly<Record<string, string | undefined>> } }).process?.env;
  if (note === undefined || env === undefined) return;
  for (const name of PROXY_VARIABLES) {
    const value = env[name];
    if (value === undefined || !carriesUserinfo(value)) continue;
    note({
      kind: "env-withheld",
      variable: name,
      reason: "proxy-userinfo",
      message: `${name} was not passed to the MCP server: its proxy address carries a user name or password. List it in envAllowlist to pass it anyway.`,
    });
  }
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
  readonly toolsTruncated?: boolean;
  readonly serverName: string;
  /** 对方**自己说**它有哪几样。资源和提示按它决定给不给得出。 */
  readonly capabilities: McpCapabilities;
  /** 资源 / 提示清单最多拉几页。 */
  readonly maxListPages: number;
  /** 服务器配置 `trustReadOnlyHint`，重新发现时照它读工具清单。 */
  readonly trustReadOnlyHint: boolean;
  /**
   * Whether the server can tell of a change right now, for an App that keeps what it listed: undefined when it cannot. A different number
   * means it could not for a while in between, and a change may have been missed.
   */
  readonly hearing: () => number | undefined;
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
  /** 现在几点。**走 Host 的钟**——域代码不直取系统时钟。 */
  readonly now: () => Promise<number>;
  /**
   * 对方向人要一份表单时问谁。
   *
   * **不接就是不支持**：那时对方会收到一句明确的拒绝，而不是一直
   * 等着。接了的话，这一层把它交出去，答案怎么来的这一层不管——
   * 那是等人账本的事。
   */
  readonly onElicit?: (request: ElicitRequest, call: { readonly signal: AbortSignal }) => Promise<ElicitReply>;
  /** 连接 / 握手过程中取消。**initialize 本身不发 cancelled**，取消连接用关传输。 */
  readonly signal?: AbortSignal;
  /** 对端进程自己退了。装配根用来更新健康，不另做事件系统。 */
  readonly onClosed?: () => void;
}): Promise<McpStdioSession> {
  const timeoutMs = input.spec.requestTimeoutMs ?? DEFAULT_MCP_REQUEST_TIMEOUT_MS;
  const named = input.spec.envAllowlist;
  if (named === undefined) noteWithheldProxies(input.spec.onDiagnostic);
  const opened = await input.port.openInteractive({
    rootRef: input.spec.rootRef ?? null,
    executable: input.spec.executable,
    argv: input.spec.argv ?? [],
    cwd: input.spec.cwd ?? ".",
    ...(named === undefined
      ? { envAllowlist: DEFAULT_MCP_ENV_ALLOWLIST, envWithoutUserinfo: PROXY_VARIABLES }
      : { envAllowlist: named }),
    ...(input.spec.program === undefined ? {} : { program: input.spec.program }),
    timeoutMs,
  });

  const maxChars = mcpMessageChars(input.spec.maxMessageChars);
  const reader = createFrameReader(maxChars);

  interface ActiveRequestState {
    readonly id: number;
    readonly ended: AbortController;
    activeElicits: number;
    pauseStartedAt: number | undefined;
    pauseStartPromise: Promise<number | undefined> | undefined;
    pausedTotalMs: number;
    closingPauses: number;
    pauseEpoch: number;
    readonly onElicitEnd: Set<() => void>;
  }

  /** 已经收到、还没被人认领的帧。按 id 找；只收仍在飞的请求。 */
  const arrived = new Map<number, JsonRpcFrame>();
  const inFlightIds = new Set<number>();
  const activeRequests = new Map<number, ActiveRequestState>();
  const sessionEnded = new AbortController();
  let lastClockMs: number | undefined;
  let cursor = 0;
  let nextId = 1;
  let closed = false;
  let ready = false;
  let announcedClosed = false;
  let closeJob: Promise<void> | undefined;
  let pumping: Promise<boolean> | undefined;
  /**
   * 输出断过几次（Host 窗口滑走了还没读到的 stdout）。断口只让读取对齐到下一行，**不结束任何请求**：
   * 并行的另一笔的答复可能完好地落在断口之后，按 id 照收。答复真丢在断口里的那一笔等到自己的期限，
   * 才以「结果不明」结束（期限说明里带上「输出断过」）。断口本身从不发 `notifications/cancelled`。
   * 只有握手（`initialize`、还没就绪）断了输出会当场失败并断开——连接还没立起来，没有可续的。
   */
  let gaps = 0;
  /** 断过之后，到下一个换行之前的字节都属于被切坏的那一行：丢掉。 */
  let skipping = false;

  const readClock = async (): Promise<number | undefined> => {
    try {
      const value = await input.now();
      lastClockMs = lastClockMs === undefined ? value : Math.max(lastClockMs, value);
      return value;
    } catch {
      return undefined;
    }
  };

  const totalPausedAt = (req: ActiveRequestState, atMs: number): number =>
    req.pausedTotalMs + (req.pauseStartedAt === undefined ? 0 : Math.max(0, atMs - req.pauseStartedAt));

  const notifyOwnerElicitEnd = (req: ActiveRequestState): void => {
    const callbacks = [...req.onElicitEnd];
    req.onElicitEnd.clear();
    for (const notify of callbacks) notify();
  };

  const notifyAllElicitEnd = (): void => {
    for (const req of activeRequests.values()) {
      notifyOwnerElicitEnd(req);
    }
  };

  const relatedRequestIdOf = (params: unknown): number | undefined => {
    if (typeof params !== "object" || params === null) return undefined;
    const meta = (params as { _meta?: unknown })._meta;
    if (typeof meta !== "object" || meta === null) return undefined;
    const raw = (meta as { relatedRequestId?: unknown; requestId?: unknown }).relatedRequestId
      ?? (meta as { requestId?: unknown }).requestId;
    return typeof raw === "number" && Number.isSafeInteger(raw) ? raw : undefined;
  };

  /**
   * 将服务端征求精准绑定到单一在飞请求：优先匹配 `_meta.relatedRequestId`，
   * 否则选定一个当前尚未被征求暂停的在飞请求（或最早的在飞请求）；
   * 无在飞请求时的无主征求返回 `undefined`（直接拒绝且永不冻结后续请求超时）。
   */
  const pickElicitOwner = (params: unknown): ActiveRequestState | undefined => {
    const relatedId = relatedRequestIdOf(params);
    if (relatedId !== undefined) {
      const exact = activeRequests.get(relatedId);
      if (exact !== undefined) return exact;
    }
    for (const req of activeRequests.values()) {
      if (req.activeElicits === 0) return req;
    }
    return activeRequests.values().next().value;
  };

  /**
   * 对方向人要一份表单。
   *
   * **这一层只负责把话接过来、把答案送回去**：读成有界表单、进等人
   * 账本、等人答，全在 `mcp/core/elicit` 和等人账本那一侧。没接
   * `onElicit` 就是不支持——那时**明着回一句拒绝**，不是沉默：
   * 对方那一笔在等回答，不答它会一直等到自己超时。
   */
  const startElicitation = (asked: {
    readonly id: string | number;
    readonly params: unknown;
  }): void => {
    if (closed || sessionEnded.signal.aborted) return;
    const owner = pickElicitOwner(asked.params);
    if (owner === undefined) {
      // 无在飞请求时的无主征求直接明着拒绝，绝不冻结后续请求超时。
      void input.port.writeInteractive({
        sessionId: opened.sessionId,
        text: `${JSON.stringify(elicitResponse(asked.id, { action: "decline" }))}\n`,
      }).catch(() => undefined);
      return;
    }
    // 同步推进该请求的 activeElicits 与 pauseEpoch，避免异步读钟竞态。
    const wasIdle = owner.activeElicits === 0;
    owner.activeElicits += 1;
    if (wasIdle) {
      const myEpoch = ++owner.pauseEpoch;
      owner.pauseStartedAt = lastClockMs;
      owner.pauseStartPromise = readClock().then((startedAt) => {
        const effective = startedAt ?? lastClockMs;
        if (owner.pauseEpoch === myEpoch && owner.activeElicits > 0) {
          owner.pauseStartedAt = effective;
        }
        return effective;
      });
    }

    const elicitAbort = new AbortController();
    const cleanups: (() => void)[] = [];
    const abortElicit = (): void => {
      if (!elicitAbort.signal.aborted) elicitAbort.abort();
    };
    if (closed || sessionEnded.signal.aborted || owner.ended.signal.aborted) {
      abortElicit();
    } else {
      sessionEnded.signal.addEventListener("abort", abortElicit, { once: true });
      cleanups.push(() => sessionEnded.signal.removeEventListener("abort", abortElicit));
      owner.ended.signal.addEventListener("abort", abortElicit, { once: true });
      cleanups.push(() => owner.ended.signal.removeEventListener("abort", abortElicit));
    }

    void (async (): Promise<void> => {
      try {
        let reply: ElicitReply;
        try {
          if (input.onElicit === undefined) {
            throw createPrologueError(
              "MCP_ELICIT_UNSUPPORTED",
              "This connection has nobody to ask.",
            );
          }
          reply = await input.onElicit(readElicitRequest(asked.params), { signal: elicitAbort.signal });
        } catch {
          /*
           * 读不成、没人可问、人拒绝了——**对方看到的都是「没给」**。
           *
           * 不把失败原因回过去：那句话里可能有我们这边的细节，而对方
           * 只需要知道这一次没拿到。
           */
          reply = { action: "decline" };
        }
        if (!closed && !elicitAbort.signal.aborted) {
          await input.port.writeInteractive({
            sessionId: opened.sessionId,
            text: `${JSON.stringify(elicitResponse(asked.id, reply))}\n`,
          }).catch(() => undefined);
        }
      } finally {
        for (const cleanup of cleanups) cleanup();
        // 先在同步段减计数并封存本次暂停区间，再异步读钟累加 pausedTotalMs，彻底杜绝并发征求时钟竞态。
        owner.activeElicits -= 1;
        if (owner.activeElicits === 0) {
          const startedPromise = owner.pauseStartPromise;
          const fallbackStart = owner.pauseStartedAt;
          owner.pauseStartPromise = undefined;
          owner.pauseStartedAt = undefined;
          owner.closingPauses += 1;
          try {
            const startedAt = (await startedPromise) ?? fallbackStart;
            const endedAt = await readClock();
            if (startedAt !== undefined && endedAt !== undefined) {
              owner.pausedTotalMs += Math.max(0, endedAt - startedAt);
            }
          } finally {
            owner.closingPauses -= 1;
            if (owner.activeElicits === 0 && owner.closingPauses === 0) {
              notifyOwnerElicitEnd(owner);
            }
          }
        }
      }
    })();
  };

  const announceClosed = (): void => {
    if (announcedClosed) return;
    announcedClosed = true;
    input.onClosed?.();
  };

  const close = async (): Promise<void> => {
    if (closeJob !== undefined) return closeJob;
    closed = true;
    sessionEnded.abort();
    inFlightIds.clear();
    arrived.clear();
    notifyAllElicitEnd();
    closeJob = (async () => {
      try {
        await input.port.closeInteractive(opened.sessionId);
        // A normal interactive owner may still want the final bytes. This transport owns
        // the last read and has no consumer for it once the session is closed.
        await input.port.readInteractive({ sessionId: opened.sessionId, cursor, waitMs: 0 });
      } catch {
        // The concurrent pump can already have consumed the final read.
      } finally { announceClosed(); }
    })();
    return closeJob;
  };

  /**
   * 读一次输出、切成帧。**同一时刻只有一次在读**，别的请求等这一次。
   *
   * 带 `waitMs`：Host 那侧等到有新输出、进程结束或到点再回（`HP-15`），不在这里隔几毫秒轮询一次。
   * 读得慢于输出窗口时 Host 会丢掉旧字节（`droppedBytes`）。那时丢掉半行缓冲、跳到下一个换行，
   * **绝不把断口两边拼成一行**——拼出来的可能是一条读得懂的错答复；并记一次断口，让还在等的请求结束。
   */
  const pump = async (waitMs: number): Promise<boolean> => {
    if (pumping !== undefined) return pumping;
    const job = (async (): Promise<boolean> => {
      const slice = await input.port.readInteractive({ sessionId: opened.sessionId, cursor, waitMs });
      cursor = slice.cursor;
      let text = slice.stdout;
      if ((slice.droppedBytes ?? 0) > 0) {
        gaps += 1;
        reader.discard();
        skipping = true;
      }
      if (skipping) {
        const at = text.indexOf("\n");
        if (at < 0) {
          text = "";
        } else {
          text = text.slice(at + 1);
          skipping = false;
        }
      }
      const newlyAsked: { readonly id: string | number; readonly params: unknown }[] = [];
      if (text.length > 0) {
        const read = reader.push(text);
        for (const frame of read.frames) {
          if (inFlightIds.has(frame.id)) arrived.set(frame.id, frame);
        }
        for (const line of read.others) {
          const asked = readServerRequest(line);
          if (closed) continue;
          if (asked === undefined) { hear(input.spec.onNotification, line); continue; }
          if (asked.method === "ping") {
            void input.port.writeInteractive({ sessionId: opened.sessionId, text: `${JSON.stringify(pingResponse(asked.id))}\n` }).catch(() => undefined);
            continue;
          }
          if (!isElicitRequest(asked)) continue;
          newlyAsked.push(asked);
        }
      }
      // 先处理 slice.done，确保即便后续时钟/征求异常也绝不跳过 closed 与 announceClosed。
      if (slice.done) {
        closed = true;
        sessionEnded.abort();
        notifyAllElicitEnd();
        announceClosed();
      } else if (newlyAsked.length > 0) {
        for (const asked of newlyAsked) {
          startElicitation(asked);
        }
      }
      return slice.stdout.length > 0 || slice.stderr.length > 0 || slice.done;
    })();
    pumping = job;
    try { return await job; } finally { if (pumping === job) pumping = undefined; }
  };

  /**
   * 这一笔等这一次读，**最多等到它自己的期限**：读是共享的，等多久由发起那次读的那一笔定，剩得少的这一笔搭上一次
   * 长的读，对方一直不吭声时就要等到那次读回来才发现自己早到期了。所以各自拿自己剩下的时间和那次读赛跑：
   * 读先回来照常（`true` 读到了东西 / `false` 空手而回），自己的期限先到就回 `"due"`，那次读留给别的等着的那几笔。
   * 请求取消 / 结算立刻撤表；等人答征求期间停表，答完后按剩余期限继续计。
   */
  const pumpUntil = (
    remaining: number,
    signal: AbortSignal,
    pauseForElicit: boolean,
    elicitWaiters: Set<() => void>,
  ): Promise<boolean | "due" | "ended" | "elicit-ended"> => {
    if (signal.aborted) return Promise.resolve("ended");
    return new Promise((resolve, reject) => {
      let done = false;
      let disarm: (() => void) | undefined;
      const finish = (cb: () => void): void => {
        if (done) return;
        done = true;
        disarm?.();
        signal.removeEventListener("abort", onAbort);
        elicitWaiters.delete(onElicitDone);
        cb();
      };
      const onAbort = (): void => finish(() => resolve("ended"));
      const onElicitDone = (): void => finish(() => resolve("elicit-ended"));
      signal.addEventListener("abort", onAbort, { once: true });
      if (pauseForElicit) {
        elicitWaiters.add(onElicitDone);
      } else {
        disarm = armBoundedTimeout(remaining, () => finish(() => resolve("due")), { keepAlive: true });
      }
      pump(pauseForElicit ? timeoutMs : remaining).then(
        (got) => finish(() => resolve(got)),
        (error: unknown) => finish(() => reject(error)),
      );
    });
  };

  /** 空手而回之后歇一下（见 `EMPTY_READ_BACKOFF_MS`）。请求结束时立刻撤表。 */
  const backOff = (ms: number, signal: AbortSignal, keepAlive = true): Promise<void> => {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        disarm();
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const disarm = armBoundedTimeout(ms, finish, { keepAlive });
      signal.addEventListener("abort", finish, { once: true });
    });
  };

  /**
   * Between requests too: what the server says on its own, and that it has ended, are heard when they happen. A request under way shares
   * the read (`pump`).
   */
  let listening = false;
  const listen = async (): Promise<void> => {
    listening = true;
    let rest = EMPTY_READ_BACKOFF_MS;
    try {
      while (!closed) {
        if (await pump(IDLE_READ_MS)) { rest = EMPTY_READ_BACKOFF_MS; continue; }
        await backOff(rest, sessionEnded.signal, false);
        rest = Math.min(rest * 2, IDLE_BACKOFF_MAX_MS);
      }
    } catch { /* The next request says why. */ }
    finally { listening = false; }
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
    const requestEnded = new AbortController();
    const reqState: ActiveRequestState = {
      id: built.id,
      ended: requestEnded,
      activeElicits: 0,
      pauseStartedAt: undefined,
      pauseStartPromise: undefined,
      pausedTotalMs: 0,
      closingPauses: 0,
      pauseEpoch: 0,
      onElicitEnd: new Set(),
    };
    activeRequests.set(built.id, reqState);
    let resolve!: (result: Readonly<Record<string, unknown>>) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<Readonly<Record<string, unknown>>>((res, rej) => {
      resolve = res;
      reject = rej;
    });

    const releaseRequest = (): void => {
      inFlightIds.delete(built.id);
      arrived.delete(built.id);
      activeRequests.delete(built.id);
      notifyOwnerElicitEnd(reqState);
      if (!requestEnded.signal.aborted) requestEnded.abort();
    };

    const settle = (next: StdioReply): void => {
      if (settled) {
        return;
      }
      settled = true;
      sealed = true;
      releaseRequest();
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
        releaseRequest();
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
        const gapsAtSend = gaps;
        inFlightIds.add(built.id);
        await input.port.writeInteractive({ sessionId: opened.sessionId, text: encodeFrame(built, maxChars) });
        sent = true;
        lease?.onDispatched?.();
        if (mcpControlAborted(control) || closed) { await abortThis(); return; }

        const startAt = await input.now();
        lastClockMs = lastClockMs === undefined ? startAt : Math.max(lastClockMs, startAt);
        const startPaused = totalPausedAt(reqState, startAt);
        while (!settled) {
          // 别的请求那次读可能已经把这一条的答复取回来了：先看一眼，再去读。
          const frame = arrived.get(built.id);
          if (frame !== undefined) {
            arrived.delete(built.id);
            if (sealed) break;
            if (mcpControlAborted(control)) { await abortThis(); break; }
            finish(checkedReply(input.spec, lease, opened.sessionId, built, frame));
            break;
          }
          if (sealed) break;
          if (gaps !== gapsAtSend && (!ready || built.method === "initialize")) {
            // 握手时输出就断了：连接还没立起来，当场失败并断开。
            await abortThis(
              createPrologueError(
                "MCP_CALL_FAILED",
                `Part of the MCP server's output was dropped before ${built.method} was answered.`,
              ),
            );
            break;
          }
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
          const nowMs = await input.now();
          lastClockMs = lastClockMs === undefined ? nowMs : Math.max(lastClockMs, nowMs);
          const paused = reqState.activeElicits > 0 || reqState.closingPauses > 0;
          const elapsed = Math.max(0, (nowMs - startAt) - Math.max(0, totalPausedAt(reqState, nowMs) - startPaused));
          if (!paused && elapsed >= timeoutMs) {
            await abortThis(
              sent && ready && built.method !== "initialize"
                ? unknownMcpResult(
                    built.method,
                    gaps !== gapsAtSend
                      ? `part of the server's output was dropped and no reply arrived within ${timeoutMs}ms`
                      : `it did not finish within ${timeoutMs}ms`,
                  )
                : createPrologueError(
                    "MCP_CALL_FAILED",
                    `That MCP server did not answer ${built.method} within ${timeoutMs}ms.`,
                  ),
            );
            break;
          }
          const remaining = Math.max(1, timeoutMs - elapsed);
          // The idle read may have brought the answer while the clock was asked; the next read would not tell of it again.
          if (arrived.has(built.id) || closed) continue;
          const got = await pumpUntil(remaining, requestEnded.signal, paused, reqState.onElicitEnd);
          if (got === "ended" || sealed) break;
          if (got === false) {
            // 空手而回：到点了，或者这个窗口不认 `waitMs`、当场就回。后者不能变成一圈不让出的空转。
            await backOff(Math.min(remaining, EMPTY_READ_BACKOFF_MS), requestEnded.signal);
          }
        }
      } catch (error) {
        finish({ ok: false, error });
      } finally {
        releaseRequest();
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
    const maxListPages = clampListPages(input.spec.maxListPages);
    const listed = input.spec.listTools === false ? { tools: Object.freeze([]) } : await listToolsOn({ request, maxListPages }, hello.capabilities,
      input.spec.trustReadOnlyHint === true, handshakeControl);
    ready = true;
    void listen();
    return {
      ...listed,
      serverName: hello.serverName,
      capabilities: hello.capabilities,
      maxListPages,
      trustReadOnlyHint: input.spec.trustReadOnlyHint === true,
      hearing: () => closed || !listening ? undefined : gaps,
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
  readonly now: () => Promise<number>;
  /** 连上之后把会话交出去，好让 `tools/call` 走同一条管子。 */
  readonly onOpen: (session: McpStdioSession) => void;
}): McpHandshake {
  return sessionHandshake(signal => openMcpStdio({
    port: input.port, spec: input.spec, clientName: input.clientName, ...(signal && { signal }), now: input.now,
  }), input.onOpen);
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
