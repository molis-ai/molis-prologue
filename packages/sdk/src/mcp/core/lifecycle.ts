import { createPrologueError, redactPublicText } from "../../kernel/core/index.js";
import type { McpToolSpec } from "./connection.js";
import { redactMcpError } from "./invoke.js";
import {
  callToolRequest,
  readNotification,
  readToolResult,
  type JsonRpcRequest,
  type McpCapabilities,
} from "./protocol.js";

/**
 * 一次 MCP 请求的停止意图。
 *
 * 形状和 Tool 那一侧的 abort 对得上，所以装配根可以把 ToolAbort 原样
 * 递进来。MCP 不依赖 tool 模块。
 */
export interface McpAbort {
  readonly requested: () => boolean;
  subscribe(listener: () => void | Promise<void>): () => void;
}

/** 这一笔请求要听哪些停止信号。 */
export interface McpRequestControl {
  readonly signal?: AbortSignal;
  readonly abort?: McpAbort;
}

/** Structured outbound MCP request metadata handed to `McpRequestGuard` (zero JSON-RPC re-parsing). */
export interface McpOutboundRequest {
  readonly transport: "stdio" | "http";
  /** The JSON-RPC method, or `"listen"` for the event stream an HTTP session opens to hear the server (`onNotification`). */
  readonly method: string;
  readonly requestId?: number;
  readonly tool?: Readonly<{
    readonly name: string;
    readonly arguments: Readonly<Record<string, unknown>>;
  }>;
  readonly sessionId?: string;
}

/** Per-request synchronous authorization lease returned by `McpRequestGuard.authorizeRequest`. */
export interface McpRequestGuardLease {
  /** Final synchronous check immediately before bytes leave the transport (and on HTTP redirects). */
  readonly assertCurrent?: () => void;
  /** Invoked at most once once the transport confirms dispatch. */
  readonly onDispatched?: () => void;
  /**
   * Synchronous check invoked before accepting response metadata/frames or returning a matched reply.
   * Throwing marks a dispatched request as `EFFECT_RECONCILE_REQUIRED` without tearing down a shared transport.
   */
  readonly assertResultCurrent?: () => void;
}

/**
 * Trusted App per-request authorization guard for MCP stdio and HTTP transports.
 * Can only deny or mark a dispatched reply unknown; never bypasses Host or MCP protocol boundaries.
 */
export interface McpRequestGuard {
  authorizeRequest(
    request: McpOutboundRequest,
  ): McpRequestGuardLease | void | Promise<McpRequestGuardLease | void>;
}

/** Extract structured `tools/call` tool name and arguments from a JSON-RPC request. */
export function extractMcpToolCall(request: {
  readonly method: string;
  readonly params?: Readonly<Record<string, unknown>>;
}): McpOutboundRequest["tool"] {
  if (request.method !== "tools/call") return undefined;
  const name = request.params?.name;
  const args = request.params?.arguments;
  if (typeof name !== "string" || args === null || typeof args !== "object" || Array.isArray(args)) {
    return undefined;
  }
  return Object.freeze({ name, arguments: args as Readonly<Record<string, unknown>> });
}

/** Invoke a synchronous MCP guard check, rejecting Promises or non-undefined returns fail-closed. */
export function invokeMcpSyncCheck(check: (() => void) | undefined): void {
  if (check === undefined) return;
  const result: unknown = check();
  if (result !== undefined) {
    void Promise.resolve(result).catch(() => undefined);
    throw createPrologueError(
      "EFFECT_NOT_AUTHORIZED",
      "An MCP authorization check must complete synchronously.",
    );
  }
}

/** Hand a server's own notification to the App. What the App does with it cannot disturb the session. */
export function hear(listener: ((method: string) => void) | undefined, line: string): void {
  const method = listener && readNotification(line);
  if (method === undefined) return;
  try { listener!(method); } catch { /* The App's own failure. */ }
}

/** Run an optional `McpRequestGuard` on a frozen outbound request descriptor. */
export async function authorizeMcpRequest(
  guard: McpRequestGuard | undefined,
  request: McpOutboundRequest,
): Promise<McpRequestGuardLease | undefined> {
  if (guard === undefined) return undefined;
  const lease = await guard.authorizeRequest(Object.freeze(request));
  return lease === undefined ? undefined : lease;
}

/**
 * 一条活着的传输会话。stdio 和 HTTP 都是这个形状。
 *
 * 登记表不握它；生命周期主人握它。
 */
export interface McpLiveSession {
  request(
    build: (id: number) => JsonRpcRequest,
    control?: McpRequestControl,
  ): Promise<Readonly<Record<string, unknown>>>;
  close(): Promise<void>;
  readonly maxListPages?: number;
  readonly toolsTruncated?: boolean;
  readonly tools: readonly McpToolSpec[];
  readonly capabilities: McpCapabilities;
  readonly serverName: string;
  /** See `McpStdioSession.hearing`. */
  readonly hearing?: () => number | undefined;
  /** 这台服务器的 `trustReadOnlyHint`（服务器配置），重新发现时照它读工具清单。不给按不信。 */
  readonly trustReadOnlyHint?: boolean;
}

export interface McpConnectAttempt {
  readonly epoch: number;
  readonly signal: AbortSignal;
  /**
   * 这一次去 open 之前必须等的旧资源。
   *
   * 撤权是立刻的；真正收回旧进程 / 旧握手是另一件事。重连在这之后
   * 才能起新的 Host 调用，免得旧关闭回调落到新会话上。
   */
  readonly previous: Promise<void>;
  /**
   * 这一次 open / handshake（含失败清理）结束时必须调用。
   *
   * Connecting 不只握 abort 和握手后的 session，也握尚未返回的 Host
   * 调用。`close` / `closeAll` 等它，关机才等得到。
   */
  settle(): void;
}

export interface McpLifecycle {
  /**
   * 开始一次连接。旧会话立刻封上并请求关闭；在途的握手被取消。
   * 迟到的握手拿着旧世代，不能绑定。调用方在 `previous` 落地前不得
   * 去 open。
   */
  beginConnect(connectionId: string): McpConnectAttempt;
  /** 握手过程中先把已打开的会话攥住，撤销时才能关得掉。 */
  hold(connectionId: string, epoch: number, session: McpLiveSession): boolean;
  /** 握手成功且世代仍在，才把会话绑成当前活的那一条。 */
  bind(connectionId: string, epoch: number): boolean;
  /** 握手失败或被撤销：把攥着的未绑定会话关掉。 */
  abandon(connectionId: string, epoch: number): Promise<void>;
  sessionOf(connectionId: string): McpLiveSession;
  /** 当前绑着的是不是这一代。旧会话的关闭回调拿来对照。 */
  isBound(connectionId: string, epoch: number): boolean;
  /** 立刻封新外发并请求关闭。不等待关闭完成。 */
  revoke(connectionId: string): void;
  /** 封上并等到传输收回。 */
  close(connectionId: string): Promise<void>;
  closeAll(): Promise<void>;
  callTool(input: {
    readonly connection: string;
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly signal?: AbortSignal;
    readonly abort?: McpAbort;
  }): Promise<string>;
}

interface Bound {
  readonly session: McpLiveSession;
  readonly epoch: number;
}

interface Connecting {
  readonly epoch: number;
  readonly abort: AbortController;
  held: McpLiveSession | undefined;
  readonly previous: Promise<void>;
  readonly done: Promise<void>;
  settle(): void;
}

/**
 * MCP 连接和请求的完整生命周期。
 *
 * 登记表管元数据和快照；这里管实际会话。composition 不再另握一份 Map。
 */
export function createMcpLifecycle(): McpLifecycle {
  const sessions = new Map<string, Bound>();
  const connecting = new Map<string, Connecting>();
  let epochSeq = 0;
  const closingOf = new WeakMap<McpLiveSession, Promise<void>>();
  const closingGroups = new Map<string, Set<Promise<void>>>();
  const inflight = new Map<string, Set<Promise<void>>>();

  const join = (jobs: readonly (Promise<void> | undefined)[]): Promise<void> =>
    Promise.all(jobs.filter((one): one is Promise<void> => one !== undefined)).then(() => undefined);

  const watch = (connectionId: string, job: Promise<void>): void => {
    let group = inflight.get(connectionId);
    if (group === undefined) {
      group = new Set();
      inflight.set(connectionId, group);
    }
    group.add(job);
    void job.finally(() => {
      group.delete(job);
      if (group.size === 0 && inflight.get(connectionId) === group) {
        inflight.delete(connectionId);
      }
    });
  };

  const requestClose = (session: McpLiveSession, connectionId: string): Promise<void> => {
    const existing = closingOf.get(session);
    if (existing !== undefined) {
      return existing;
    }
    const job = session.close().catch(() => undefined);
    closingOf.set(session, job);
    let group = closingGroups.get(connectionId);
    if (group === undefined) {
      group = new Set();
      closingGroups.set(connectionId, group);
    }
    group.add(job);
    void job.finally(() => {
      group.delete(job);
      if (group.size === 0 && closingGroups.get(connectionId) === group) {
        closingGroups.delete(connectionId);
      }
    });
    return job;
  };

  const dropBound = (connectionId: string): Promise<void> | undefined => {
    const bound = sessions.get(connectionId);
    if (bound === undefined) {
      return undefined;
    }
    sessions.delete(connectionId);
    return requestClose(bound.session, connectionId);
  };

  const dropConnecting = (connectionId: string): Promise<void> | undefined => {
    const attempt = connecting.get(connectionId);
    if (attempt === undefined) {
      return undefined;
    }
    connecting.delete(connectionId);
    if (!attempt.abort.signal.aborted) {
      attempt.abort.abort();
    }
    const closeHeld =
      attempt.held === undefined ? undefined : requestClose(attempt.held, connectionId);
    return join([closeHeld, attempt.done]);
  };

  const pendingCloses = (connectionId: string): Promise<void>[] => [
    ...(closingGroups.get(connectionId) ?? []),
    ...(inflight.get(connectionId) ?? []),
  ];

  const revokeOne = (connectionId: string): void => {
    dropBound(connectionId);
    dropConnecting(connectionId);
  };

  return {
    beginConnect(connectionId): McpConnectAttempt {
      const bound = dropBound(connectionId);
      const inbound = dropConnecting(connectionId);
      const previous = join([bound, inbound, ...pendingCloses(connectionId)]);
      epochSeq += 1;
      let resolveDone!: () => void;
      let settled = false;
      const done = new Promise<void>((resolve) => {
        resolveDone = resolve;
      });
      const attempt: Connecting = {
        epoch: epochSeq,
        abort: new AbortController(),
        held: undefined,
        previous,
        done,
        settle(): void {
          if (settled) {
            return;
          }
          settled = true;
          resolveDone();
        },
      };
      connecting.set(connectionId, attempt);
      watch(connectionId, done);
      return {
        epoch: attempt.epoch,
        signal: attempt.abort.signal,
        previous,
        settle: () => attempt.settle(),
      };
    },

    hold(connectionId, epoch, session): boolean {
      const attempt = connecting.get(connectionId);
      if (attempt === undefined || attempt.epoch !== epoch || attempt.abort.signal.aborted) {
        void requestClose(session, connectionId);
        return false;
      }
      if (attempt.held !== undefined && attempt.held !== session) {
        void requestClose(attempt.held, connectionId);
      }
      attempt.held = session;
      return true;
    },

    bind(connectionId, epoch): boolean {
      const attempt = connecting.get(connectionId);
      if (
        attempt === undefined ||
        attempt.epoch !== epoch ||
        attempt.held === undefined ||
        attempt.abort.signal.aborted
      ) {
        return false;
      }
      connecting.delete(connectionId);
      sessions.set(connectionId, { session: attempt.held, epoch: attempt.epoch });
      return true;
    },

    async abandon(connectionId, epoch): Promise<void> {
      const attempt = connecting.get(connectionId);
      if (attempt === undefined || attempt.epoch !== epoch) {
        return;
      }
      connecting.delete(connectionId);
      if (!attempt.abort.signal.aborted) {
        attempt.abort.abort();
      }
      if (attempt.held !== undefined) {
        await requestClose(attempt.held, connectionId);
      }
    },

    sessionOf(connectionId): McpLiveSession {
      const session = sessions.get(connectionId)?.session;
      if (session === undefined) {
        throw createPrologueError(
          "MCP_NOT_CONNECTED",
          `There is no live connection to "${connectionId}"; nothing was sent.`,
        );
      }
      return session;
    },

    isBound(connectionId, epoch): boolean {
      return sessions.get(connectionId)?.epoch === epoch;
    },

    revoke(connectionId): void {
      revokeOne(connectionId);
    },

    async close(connectionId): Promise<void> {
      const bound = dropBound(connectionId);
      const inbound = dropConnecting(connectionId);
      await join([bound, inbound, ...pendingCloses(connectionId)]);
    },

    async closeAll(): Promise<void> {
      const ids = new Set<string>([
        ...sessions.keys(),
        ...connecting.keys(),
        ...closingGroups.keys(),
        ...inflight.keys(),
      ]);
      await Promise.all([...ids].map((id) => this.close(id)));
    },

    callTool(input): Promise<string> {
      let session: McpLiveSession;
      try {
        session = this.sessionOf(input.connection);
      } catch (error) {
        return Promise.reject(error);
      }
      // 不再包一层 async：工具期限那一侧按「先到的那个失败」认未知结果，多绕几拍就会被期限抢先。
      return callToolOn(session, input.tool, input.args, {
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        ...(input.abort === undefined ? {} : { abort: input.abort }),
      });
    },
  };
}

/**
 * 经一条活会话发一次 `tools/call`，结果读成一段文字。stdio、HTTP、生命周期主人都走这一份。
 *
 * 参数原样透传：对方的 schema 由对方判，本地不再复验一遍。派出去没拿到结果时**一律进对账、
 * 不自动重放**；只有 App 对这台服务器打开了 `trustReadOnlyHint`、对方又把这件标成只读时
 * （快照里才有 `readOnly`），照普通失败或取消报，可以重试。
 */
export async function callToolOn(
  session: Pick<McpLiveSession, "request" | "tools">,
  name: string,
  args: Readonly<Record<string, unknown>>,
  control?: McpRequestControl,
): Promise<string> {
  let reply: Readonly<Record<string, unknown>>;
  try {
    reply = await session.request((id) => callToolRequest(id, name, args), control);
  } catch (error) {
    const readOnly = session.tools.some((one) => one.name === name && one.readOnly === true);
    if (readOnly && (error as { code?: unknown } | undefined)?.code === "EFFECT_RECONCILE_REQUIRED") {
      throw mcpControlAborted(control)
        ? cancelledAfterSend("tools/call", true)
        : unknownMcpResult("tools/call", undefined, true);
    }
    throw error;
  }
  const held = readToolResult(reply);
  if (held.isError) {
    // **跑成了但结果是失败**，和传输失败不是一回事。
    throw createPrologueError("MCP_CALL_FAILED", `That MCP tool reported a failure: ${redactPublicText(held.text)}`);
  }
  return held.dropped > 0
    ? `${held.text}\n(${held.dropped} non-text block(s) were not read)`
    : held.text;
}

/** 把若干停止信号合成一个。已经响过的立刻算取消。 */
export function combineMcpSignals(
  ...signals: readonly (AbortSignal | undefined)[]
): AbortSignal | undefined {
  const live = signals.filter((one): one is AbortSignal => one !== undefined);
  if (live.length === 0) {
    return undefined;
  }
  if (live.length === 1) {
    return live[0];
  }
  return AbortSignal.any(live);
}

/**
 * 这一笔该停的时候通知一次。已经响过的补一次。
 *
 * 返回的函数拆掉监听，请求结束时必须拆，免得一条停掉的 Run 再去动
 * 后来那一笔。
 */
export function whenMcpAborted(
  control: McpRequestControl | undefined,
  listener: () => void | Promise<void>,
): () => void {
  const jobs: (() => void)[] = [];
  if (control?.signal !== undefined) {
    const signal = control.signal;
    const onAbort = (): void => {
      void Promise.resolve(listener()).catch(() => undefined);
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort);
      jobs.push(() => signal.removeEventListener("abort", onAbort));
    }
  }
  if (control?.abort !== undefined) {
    jobs.push(control.abort.subscribe(listener));
  }
  return () => {
    for (const stop of jobs) {
      stop();
    }
  };
}

export function mcpControlAborted(control: McpRequestControl | undefined): boolean {
  return control?.signal?.aborted === true || control?.abort?.requested() === true;
}

/**
 * 派出去了，却没拿到最终结果。
 *
 * **只有写类 `tools/call` 可能已经在对方那边落了一笔**——那一种进对账、不自动重放。
 * 其余方法（三张清单、读资源、取提示、`ping`）和 App 选择信其只读声明的工具只读：照普通失败报，
 * 可以重试，绝不把会话锁进对账。
 */
export function unknownMcpResult(
  method: string,
  detail?: string,
  readOnly: boolean = method !== "tools/call",
  /** The HTTP status the server answered with instead of a result, or why its answer could not be taken. */
  answered?: { readonly status?: number; readonly reason?: string },
): ReturnType<typeof createPrologueError> {
  if (readOnly) {
    return createPrologueError(
      "MCP_CALL_FAILED",
      `The MCP request "${method}" got no final result${detail === undefined ? "" : ` (${detail})`}; ` +
        "it only reads, so it can be tried again.",
      answered,
    );
  }
  const suffix = detail === undefined ? "it was not retried." : `${detail}; it was not retried.`;
  return createPrologueError(
    "EFFECT_RECONCILE_REQUIRED",
    `The MCP request "${method}" was dispatched but has no final result; ${suffix}`,
    answered,
  );
}

/** 对方答了一句错误。那句话是数据：脱敏后跟在我们自己的话后面，不让它冒充我们的错误文本。 */
export function mcpRefused(method: string, code: number, message: string): ReturnType<typeof createPrologueError> {
  return createPrologueError("MCP_CALL_FAILED", `That MCP server refused ${method} (code ${code}): ${redactMcpError(message)}`, { rpcCode: code });
}

/** 派出去之后被取消。写类同样进对账（见 `unknownMcpResult`）；只读的就是一次普通取消。 */
export function cancelledAfterSend(
  method: string,
  readOnly: boolean = method !== "tools/call",
): ReturnType<typeof createPrologueError> {
  return readOnly
    ? createPrologueError(
        "CANCELLED",
        `The MCP request "${method}" was cancelled after it was sent; it only reads, so nothing needs reconciling.`,
      )
    : unknownMcpResult(method);
}

export function cancelledBeforeSend(method: string): ReturnType<typeof createPrologueError> {
  return createPrologueError(
    "CANCELLED",
    `The MCP request "${method}" was cancelled before it was sent; nothing ran.`,
  );
}
