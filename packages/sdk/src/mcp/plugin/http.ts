import { armBoundedTimeout, awaitWhileActive, createPrologueError, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ModelNetworkHandle, ModelNetworkPort, ModelNetworkResponseInfo, NetworkAddressPolicy } from "../../host/core/index.js";
import type { McpHandshake, McpToolSpec } from "../core/index.js";
import {
  elicitResponse,
  isElicitRequest,
  readElicitRequest,
  pingResponse,
  readServerRequest,
  type ElicitReply,
  type ElicitRequest,
  type ServerRequest,
} from "../core/index.js";
import {
  authorizeMcpRequest,
  cancelledAfterSend,
  cancelledBeforeSend,
  clampListPages,
  encodeJsonRpcPayload,
  extractMcpToolCall,
  hear,
  initializeRequest,
  invokeMcpSyncCheck,
  isError,
  sessionHandshake,
  listToolsOn,
  mcpControlAborted,
  mcpMessageChars,
  mcpRefused,
  readInitializeResult,
  readJsonRpcReply,
  readJsonRpcReplyValue,
  unknownMcpResult,
  whenMcpAborted,
  MCP_HTTP_PROTOCOL_VERSIONS,
  type JsonRpcRequest,
  type McpCapabilities,
  type McpOutboundRequest,
  type McpRequestControl,
  type McpRequestGuard,
  type McpRequestGuardLease,
} from "../core/index.js";
import {
  createHttpJsonAssembler,
  createSseAssembler,
  isJsonMediaType,
  isSseMediaType,
} from "./http-response.js";

/**
 * 按 HTTP 真正连上一个外部 MCP 服务。
 *
 * Streamable HTTP（2025-11-25）：每个 JSON-RPC 消息一次 POST，
 * 按响应 Content-Type 读 JSON 或 SSE。会话协议状态在这里；
 * 地址闸、许可、凭据和真实网络仍是 Host 的。
 */

const ACCEPT = "application/json, text/event-stream";

/** 这一层要 Host 的哪几件事。**只要出网那四个方法。** */
export interface McpHttpPort {
  prepareModelNetwork(input: {
    readonly channel: "mcp";
    readonly endpoint: string;
    readonly credentialRef?: ExactRef<"credential">;
    readonly body: Uint8Array;
    readonly timeoutMs: number;
    readonly connectTimeoutMs?: number;
    /** 帧与帧之间最多静默多久。不给就是 `timeoutMs`。 */
    readonly idleTimeoutMs?: number;
    readonly authScheme: "bearer" | "none" | { readonly mcpHeader: string };
    readonly extraHeaders?: Readonly<Record<string, string>>;
    readonly method?: "POST" | "DELETE" | "GET";
  }): Promise<{ readonly id: string }>;
  executeModelNetwork(input: {
    readonly handle: { readonly id: string };
    readonly beforeDispatch?: () => Promise<() => void>;
    /** 一块**已经解好码的文本**——出网那一侧就是这么给的，不是字节。 */
    readonly onFrame: (chunk: string) => void;
    readonly onResponse?: (info: ModelNetworkResponseInfo) => void;
  }): Promise<unknown>;
  /**
   * 取消这一次已经准备或正在执行的出网。
   *
   * **走已有 Host 口**，不升级 MCP HTTP 协议，也不新增 Host 方法。
   */
  cancelModelNetwork(handle: { readonly id: string }): Promise<void>;
  /**
   * 这一次字节有没有真的出去过。
   *
   * **只问 Host 已经有的 inspect**，用来区分 execute 阶段「确定没上线」
   * 和「已经派出但没有最终答复」。不根据模型文案或错误码名单猜。
   */
  inspectModelNetwork(handle: { readonly id: string }): Promise<{ readonly dispatched: boolean }>;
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
  /** Host places the referenced MCP credential verbatim in this header. Default is Authorization: Bearer. */
  readonly credentialHeader?: string;
  /** Fallback for both connection and idle time. Active streams have no aggregate timeout. */
  readonly requestTimeoutMs?: number;
  readonly connectTimeoutMs?: number;
  readonly idleTimeoutMs?: number;
  /**
   * The longest single message sent to or read from this server, in characters. A larger one is refused. Default 4 Mi
   * (`MAX_MCP_FRAME_CHARS`); an App that hands whole files or pictures through a server asks for more.
   */
  readonly maxMessageChars?: number;
  /** 信这台服务器给工具标的 `readOnlyHint`。**默认不信**，见 `StdioServerSpec.trustReadOnlyHint`。 */
  readonly trustReadOnlyHint?: boolean;
  /**
   * Hears each notification the server sends, by its method (`notifications/tools/list_changed`…). The rest of it is the server's own data
   * and is not handed on. Asking for it also opens the server's event stream (GET) for as long as the session is open; a server without one is not asked again.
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
   * 对方在某一笔的 SSE 答复流里反过来**向人**要一份表单时，找谁答。
   *
   * 和 stdio 那一条同一个合同：接了才在握手里声明 `elicitation`；没接时对方真问过来，
   * 回一句明确的拒绝（`decline`），不让它一直等。答案怎么来的归 App——拿
   * `elicitToPending` 开进同一个等人账本，再用 `elicitReplyFrom` 取回冻住的值。
   */
  readonly onElicit?: (
    request: ElicitRequest,
    /** `signal` 在那一笔调用结束、被取消或连接关掉时响——人还没答也该收手，答了也不会再送出去。 */
    call: { readonly signal: AbortSignal },
  ) => Promise<ElicitReply>;
}

/**
 * 接了 `onElicit` 时交给 Host 的「帧间静默」上限：JS 单次定时器的物理上限。
 *
 * 人答征求那段流是静默的，而 Host 的静默计时停不下来；这一笔的真期限由下面那只能停表的
 * 期限管（等人那段不算），所以 Host 这一层只留物理上限。
 */
const PERSON_WAIT_IDLE_MS = 2_147_483_647;
/** How long after its event stream ended the server is asked for another: longer each time, from the start again once it told something. */
const LISTEN_AGAIN_MS = 1_000;
const LISTEN_AGAIN_MAX_MS = 60_000;

interface HttpGuardTracker {
  readonly beforeDispatch: (() => Promise<() => void>) | undefined;
  checkResult(): boolean;
  noteDispatched(): void;
}

function createHttpGuardTracker(
  lease: McpRequestGuardLease | undefined,
  rpcMethod: string,
  inspectDispatched: () => Promise<boolean>,
  onResultUnauthorized: (error: ReturnType<typeof unknownMcpResult>) => void,
): HttpGuardTracker {
  let reported = false;
  const noteDispatched = (): void => {
    if (reported) return;
    reported = true;
    lease?.onDispatched?.();
  };
  const observeDispatch = (): void => {
    if (reported || lease?.onDispatched === undefined) return;
    void inspectDispatched().then((sent) => { if (sent) noteDispatched(); }, () => undefined);
  };
  return {
    beforeDispatch: lease?.assertCurrent === undefined && lease?.onDispatched === undefined
      ? undefined
      : async () => () => {
          invokeMcpSyncCheck(lease.assertCurrent);
          // Host marks `dispatched` synchronously immediately after the `beforeSend` fence.
          if (!reported && lease.onDispatched !== undefined) queueMicrotask(observeDispatch);
        },
    checkResult(): boolean {
      if (lease?.assertResultCurrent === undefined) return true;
      try {
        invokeMcpSyncCheck(lease.assertResultCurrent);
        return true;
      } catch {
        noteDispatched();
        onResultUnauthorized(unknownMcpResult(rpcMethod, "the original response is no longer authorized"));
        return false;
      }
    },
    noteDispatched,
  };
}

export const DEFAULT_MCP_HTTP_TIMEOUT_MS = 30_000;

export interface McpHttpSession {
  request(
    build: (id: number) => JsonRpcRequest,
    control?: McpRequestControl,
  ): Promise<Readonly<Record<string, unknown>>>;
  close(): Promise<void>;
  readonly tools: readonly McpToolSpec[];
  readonly toolsTruncated?: boolean;
  readonly serverName: string;
  /**
   * 对方**自己说**它有哪几样。
   *
   * 和 stdio 那一半同一份：能力是握手结果的一部分，两种管子读到的
   * 是同一句话——只在其中一边带上的话，「这个服务支不支持资料」
   * 会变成「你走的是哪条管子」。
   */
  readonly capabilities: McpCapabilities;
  /** 资源 / 提示清单最多拉几页。 */
  readonly maxListPages: number;
  /** 服务器配置 `trustReadOnlyHint`，重新发现时照它读工具清单。 */
  readonly trustReadOnlyHint: boolean;
  /** See `McpStdioSession.hearing`. Over HTTP only the open event stream can tell of a change. */
  readonly hearing: () => number | undefined;
}

function assertMcpSessionId(value: string): string {
  if (value.length === 0 || value.length > 4096) {
    throw createPrologueError("MCP_PROTOCOL_UNSUPPORTED", "That MCP session id is not usable.");
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x21 || code > 0x7e) {
      throw createPrologueError("MCP_PROTOCOL_UNSUPPORTED", "That MCP session id is not usable.");
    }
  }
  return value;
}

function mcpHeaders(
  sessionId: string | undefined,
  protocolVersion: string | undefined,
): Record<string, string> {
  return {
    accept: ACCEPT,
    ...(protocolVersion === undefined ? {} : { "mcp-protocol-version": protocolVersion }),
    ...(sessionId === undefined ? {} : { "mcp-session-id": sessionId }),
  };
}

/**
 * 连上、握手、拉工具快照。
 *
 * HTTP 这条路**一次请求一次往返**：没有长连接。会话 id 只在 initialize
 * 那一次收下，之后自己带着，不被无关响应替换。
 */
export async function openMcpHttp(input: {
  readonly port: McpHttpPort;
  readonly spec: HttpServerSpec;
  readonly clientName: string;
  /** 连接 / 握手过程中取消。 */
  readonly signal?: AbortSignal;
  /**
   * 会话被对端 404 判失效时通知登记表。走同一条撤权窄口。
   * 旧回调不能撤销新连接——调用方用 epoch 挡。
   */
  readonly onInvalidated?: () => void;
}): Promise<McpHttpSession> {
  let nextId = 1;
  let closed = false;
  let ready = false;
  let sessionId: string | undefined;
  let protocolVersion: string | undefined;
  const inflight = new Map<string, { readonly id: string }>();
  const owned = new Set<Promise<unknown>>();
  let closing: Promise<void> | undefined;

  const timeoutMs = input.spec.requestTimeoutMs ?? DEFAULT_MCP_HTTP_TIMEOUT_MS;
  const connectTimeoutMs = input.spec.connectTimeoutMs ?? timeoutMs;
  const idleTimeoutMs = input.spec.idleTimeoutMs ?? timeoutMs;
  const maxChars = mcpMessageChars(input.spec.maxMessageChars);
  const emptyBody = new Uint8Array(0);

  const watch = (job: Promise<unknown>): void => {
    owned.add(job);
    void job.finally(() => {
      owned.delete(job);
    });
  };

  const prepare = (
    body: Uint8Array,
    method: "POST" | "DELETE" | "GET" = "POST",
    headerSession: string | undefined = sessionId,
    mayElicit = false,
  ) =>
    input.port.prepareModelNetwork({
      channel: "mcp",
      endpoint: input.spec.endpoint,
      ...(input.spec.credentialRef === undefined ? {} : { credentialRef: input.spec.credentialRef }),
      body,
      timeoutMs,
      connectTimeoutMs,
      idleTimeoutMs: method === "GET" || (mayElicit && input.spec.onElicit) ? PERSON_WAIT_IDLE_MS : idleTimeoutMs,
      authScheme: input.spec.credentialHeader === undefined
        ? input.spec.credentialRef === undefined ? "none" : "bearer"
        : { mcpHeader: input.spec.credentialHeader },
      extraHeaders: mcpHeaders(headerSession, protocolVersion),
      method,
    });

  const expireSession = (): void => {
    if (closed) return;
    sessionId = undefined;
    closed = true;
    queueMicrotask(() => {
      input.onInvalidated?.();
    });
  };

  const tryDelete = async (): Promise<void> => {
    const held = sessionId;
    if (held === undefined) {
      return;
    }
    sessionId = undefined;
    try {
      const handle = await prepare(emptyBody, "DELETE", held);
      inflight.set(handle.id, handle);
      try {
        await input.port.executeModelNetwork({
          handle,
          onFrame: () => undefined,
          onResponse: () => undefined,
        });
      } finally {
        inflight.delete(handle.id);
      }
    } catch {
      // 服务器失败不能让已撤销连接重活。405 在有 onResponse 时不会抛。
    }
  };

  let streams = 0;
  let streaming = false;
  let listenAgainMs = LISTEN_AGAIN_MS;
  let disarmListen: (() => void) | undefined;
  /** The server's own event stream: what it tells between requests. One that ends is opened again; one it does not offer is left alone. */
  const listen = async (): Promise<void> => {
    const events = createSseAssembler(maxChars);
    // Refused for good: the App's guard says no, or the server answers that it has no such stream. Anything else may pass.
    let refused = true;
    try {
      const lease = await authorizeMcpRequest(input.spec.guard, { transport: "http", method: "listen", ...(sessionId === undefined ? {} : { sessionId }) });
      refused = false;
      if (closed) return;
      const handle = await prepare(emptyBody, "GET");
      inflight.set(handle.id, handle);
      try {
        if (closed) { await input.port.cancelModelNetwork(handle); return; }
        await input.port.executeModelNetwork({
          handle,
          ...(lease?.assertCurrent === undefined ? {} : { beforeDispatch: async () => () => { invokeMcpSyncCheck(lease.assertCurrent); } }),
          onResponse: (info) => {
            refused = info.status < 500 && info.status !== 408 && info.status !== 429 && (info.status !== 200 || !isSseMediaType(info.contentType));
            if (refused || info.status !== 200) return;
            streams += 1;
            streaming = true;
          },
          onFrame: (chunk) => {
            if (!streaming) return;
            for (const payload of events.push(chunk)) {
              listenAgainMs = LISTEN_AGAIN_MS;
              const asked = readServerRequest(payload);
              if (asked?.method === "ping") answerPing(asked);
              else hear(input.spec.onNotification, payload);
            }
          },
        });
      } finally { inflight.delete(handle.id); }
    } catch { /* The session works without it. */ }
    streaming = false;
    if (closed || refused) return;
    disarmListen = armBoundedTimeout(listenAgainMs, () => watch(listen()));
    listenAgainMs = Math.min(listenAgainMs * 2, LISTEN_AGAIN_MAX_MS);
  };

  const close = (): Promise<void> => {
    if (closing !== undefined) {
      return closing;
    }
    closed = true;
    disarmListen?.();
    closing = (async () => {
      const handles = [...inflight.values()];
      await Promise.all(
        handles.map((handle) => input.port.cancelModelNetwork(handle).catch(() => undefined)),
      );
      await Promise.all([...owned].map((job) => Promise.resolve(job).catch(() => undefined)));
      await tryDelete();
    })();
    return closing;
  };

  const post = (inputPost: {
    readonly body: Uint8Array;
    readonly method?: "POST" | "DELETE";
    readonly captureSession?: boolean;
    readonly expectReply: boolean;
    readonly requestId?: number;
    readonly rpcMethod: string;
    readonly tool?: McpOutboundRequest["tool"];
    readonly control?: McpRequestControl;
  }): Promise<Readonly<Record<string, unknown>>> => {
    if (closed) {
      return Promise.reject(createPrologueError("MCP_NOT_CONNECTED", "That MCP connection is closed."));
    }
    if (mcpControlAborted(inputPost.control)) {
      return Promise.reject(cancelledBeforeSend(inputPost.rpcMethod));
    }

    let dispatched = false;
    let settled = false;
    let sealed = false;
    let handle: { readonly id: string } | undefined;
    let guardTracker: HttpGuardTracker | undefined;
    let cancelJob: Promise<void> | undefined;
    let abortError: unknown | undefined;
    let resolve!: (result: Readonly<Record<string, unknown>>) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<Readonly<Record<string, unknown>>>((res, rej) => {
      resolve = res;
      reject = rej;
    });

    /**
     * 这一笔的期限。**等人答征求的那段不算**：对方在流里问人时停表，答复送回去之后重新起表
     * ——不然一件会问人的工具，人还没答完就被判成超时、进了对账。等多久由 App 那一侧的
     * 等人账本决定（它到期就收场，`onElicit` 跟着回来）；调用被取消照样立刻停。
     */
    const deadline = new AbortController();
    const timeout = deadline.signal;
    let disarmDeadline: (() => void) | undefined;
    let phaseTimeoutMs = connectTimeoutMs;
    let waitingOnPerson = 0;
    const clearDeadline = (): void => {
      if (disarmDeadline !== undefined) {
        disarmDeadline();
        disarmDeadline = undefined;
      }
    };
    const armDeadline = (): void => {
      clearDeadline();
      if (!settled && waitingOnPerson === 0) {
        disarmDeadline = armBoundedTimeout(phaseTimeoutMs, () => deadline.abort());
      }
    };
    const received = () => {
      phaseTimeoutMs = idleTimeoutMs;
      armDeadline();
    };
    /** 这一笔结束（结算、取消、超时）时响：问人的那一侧据此收手，迟到的答复不再送出去。 */
    const callEnded = new AbortController();
    const personWait = {
      signal: callEnded.signal,
      hold: (): void => {
        waitingOnPerson += 1;
        armDeadline();
      },
      release: (): void => {
        waitingOnPerson = Math.max(0, waitingOnPerson - 1);
        armDeadline();
      },
    };

    const settle = (
      next:
        | { readonly ok: true; readonly result: Readonly<Record<string, unknown>> }
        | { readonly ok: false; readonly error: unknown },
    ): void => {
      if (settled) {
        return;
      }
      settled = true;
      sealed = true;
      clearDeadline();
      callEnded.abort();
      if (next.ok) {
        resolve(next.result);
      } else {
        reject(next.error);
      }
    };

    const finish = (
      next:
        | { readonly ok: true; readonly result: Readonly<Record<string, unknown>> }
        | { readonly ok: false; readonly error: unknown },
    ): void => {
      if (settled || sealed) {
        return;
      }
      settle(next);
    };

    /** 停下来的这一笔怎么报：没派出是取消；派出后超时或被取消，写类进对账、只读的照普通失败 / 取消。 */
    const unknownOrCancel = (): unknown => {
      if (!(dispatched && ready && inputPost.rpcMethod !== "initialize")) {
        return cancelledBeforeSend(inputPost.rpcMethod);
      }
      return timeout.aborted && !mcpControlAborted(inputPost.control)
        ? unknownMcpResult(inputPost.rpcMethod, `no response data arrived for ${phaseTimeoutMs}ms`)
        : cancelledAfterSend(inputPost.rpcMethod);
    };

    const stopHostStream = async (): Promise<void> => {
      if (handle === undefined) {
        return;
      }
      await input.port.cancelModelNetwork(handle).catch(() => undefined);
    };

    const sendCancelled = async (): Promise<void> => {
      if (
        closed ||
        !dispatched ||
        !ready ||
        inputPost.rpcMethod === "initialize" ||
        inputPost.requestId === undefined
      ) {
        return;
      }
      try {
        const notice = await prepare(
          new TextEncoder().encode(
            encodeJsonRpcPayload({
              jsonrpc: "2.0",
              method: "notifications/cancelled",
              params: { requestId: inputPost.requestId },
            }),
          ),
        );
        inflight.set(notice.id, notice);
        try {
          await input.port.executeModelNetwork({
            handle: notice,
            onFrame: () => undefined,
            onResponse: () => undefined,
          });
        } finally {
          inflight.delete(notice.id);
        }
      } catch {
        // 对端忽略取消时仍按未知结算。
      }
    };

    /**
     * 取消意图立刻封住迟到结果。这一笔的公开结算只在 work 真正离开
     * prepare/execute，并且已经启动的取消通知（含 prepare）也结束后。
     * 不在 work 里面等 work。
     */
    const finalizeAborted = async (): Promise<void> => {
      if (settled) {
        return;
      }
      if (cancelJob !== undefined) {
        await Promise.resolve(cancelJob).catch(() => undefined);
      }
      if (!settled) {
        settle({
          ok: false,
          error: abortError ?? unknownOrCancel(),
        });
      }
    };

    const abortThis = async (): Promise<void> => {
      if (settled) {
        await stopHostStream();
        return;
      }
      sealed = true;
      callEnded.abort();
      if (cancelJob === undefined) {
        cancelJob = (async () => {
          // Entering execute is not proof of dispatch: the Host may still be awaiting the App's final authority check.
          await stopHostStream();
          if (handle !== undefined) {
            const inspected = await input.port.inspectModelNetwork(handle).catch(() => undefined);
            if (inspected?.dispatched === false) dispatched = false;
            else if (dispatched) guardTracker?.noteDispatched();
          }
          abortError = unknownOrCancel();
          await sendCancelled();
        })();
        watch(cancelJob);
      }
      await cancelJob;
      await stopHostStream();
    };

    armDeadline();
    const stopListening = whenMcpAborted(
      {
        signal:
          inputPost.control?.signal === undefined
            ? timeout
            : AbortSignal.any([inputPost.control.signal, timeout]),
        ...(inputPost.control?.abort === undefined ? {} : { abort: inputPost.control.abort }),
      },
      abortThis,
    );

    const work = (async () => {
      let httpStatus: number | undefined;
      let contentType: string | undefined;
      /** The server no longer knows the session this request belongs to. */
      let expired = false;
      const answered = () => httpStatus === undefined ? undefined : { status: httpStatus };
      const json = createHttpJsonAssembler(maxChars);
      const sse = createSseAssembler(maxChars);
      let mode: "json" | "sse" | undefined;

      const acceptEvent = (payload: string): void => {
        if (sealed || inputPost.requestId === undefined) return;
        const asked = readServerRequest(payload);
        if (asked !== undefined) {
          // 对方在这一笔的流里反过来问人，或者问还在不在。别的服务端请求这一册不支持：不答，也不认领。
          if (isElicitRequest(asked)) void answerElicitation(asked, personWait);
          else if (asked.method === "ping") answerPing(asked);
          return;
        }
        const frame = readJsonRpcReply(payload);
        if (frame === undefined) hear(input.spec.onNotification, payload);
        if (frame === undefined || frame.id !== inputPost.requestId) return;
        if (guardTracker && !guardTracker.checkResult()) return;
        if (isError(frame)) {
          finish({ ok: false, error: mcpRefused(inputPost.rpcMethod, frame.code, frame.message) });
        } else {
          finish({ ok: true, result: frame.result });
        }
        void stopHostStream();
      };

      const absorb = (chunk: string): void => {
        if (guardTracker && !guardTracker.checkResult()) return;
        if (chunk.length) received();
        if (sealed && mode !== "sse") return;
        if (mode === undefined) {
          if (isSseMediaType(contentType)) mode = "sse";
          else if (isJsonMediaType(contentType)) mode = "json";
          else return;
        }
        if (mode === "sse") {
          if (sealed) return;
          for (const payload of sse.push(chunk)) acceptEvent(payload);
          return;
        }
        if (!sealed) json.push(chunk);
      };

      try {
        if (mcpControlAborted(inputPost.control) || closed || timeout.aborted) { await abortThis(); return; }
        const lease = await authorizeMcpRequest(input.spec.guard, {
          transport: "http", method: inputPost.rpcMethod,
          ...(inputPost.requestId === undefined ? {} : { requestId: inputPost.requestId }),
          ...(sessionId === undefined ? {} : { sessionId }),
          ...(inputPost.tool === undefined ? {} : { tool: inputPost.tool }),
        });
        guardTracker = createHttpGuardTracker(lease, inputPost.rpcMethod, async () => handle !== undefined && (await input.port.inspectModelNetwork(handle).catch(() => undefined))?.dispatched === true, (error) => { finish({ ok: false, error }); void stopHostStream(); });
        if (mcpControlAborted(inputPost.control) || closed || timeout.aborted) { await abortThis(); return; }
        const sentFor = sessionId;
        handle = await prepare(inputPost.body, inputPost.method ?? "POST", sentFor, inputPost.expectReply);
        inflight.set(handle.id, handle);
        if (mcpControlAborted(inputPost.control) || closed || timeout.aborted) { await abortThis(); return; }

        dispatched = true;
        const outcome = await input.port.executeModelNetwork({
          handle,
          ...(guardTracker.beforeDispatch === undefined ? {} : { beforeDispatch: guardTracker.beforeDispatch }),
          onResponse: (info) => {
            if (sealed || (guardTracker && !guardTracker.checkResult())) return;
            received();
            httpStatus = info.status;
            contentType = info.contentType;
            if (inputPost.captureSession && info.mcpSessionId !== undefined) sessionId = assertMcpSessionId(info.mcpSessionId);
            if (info.status === 404 && sentFor !== undefined && !inputPost.captureSession) {
              expired = true;
              expireSession();
            }
          },
          onFrame: absorb,
        });
        if (dispatched) guardTracker.noteDispatched();
        if (settled) return;
        if (mode === "sse") {
          for (const event of sse.finish()) acceptEvent(event);
        } else {
          const text = json.finish();
          if (text !== undefined) {
            if (!isJsonMediaType(contentType)) {
              throw createPrologueError("MCP_PROTOCOL_UNSUPPORTED", "That MCP response used an unsupported content type.");
            }
            let held: unknown;
            try { held = JSON.parse(text); } catch {
              throw createPrologueError("MCP_PROTOCOL_UNSUPPORTED", "That MCP response was not valid JSON.", answered());
            }
            const frame = readJsonRpcReplyValue(held);
            if (frame !== undefined && inputPost.requestId !== undefined && frame.id === inputPost.requestId) {
              if (guardTracker && !guardTracker.checkResult()) return;
              if (isError(frame)) {
                finish({ ok: false, error: mcpRefused(inputPost.rpcMethod, frame.code, frame.message) });
              } else {
                finish({ ok: true, result: frame.result });
              }
            }
          } else if (inputPost.expectReply && contentType !== undefined && !isJsonMediaType(contentType) && !isSseMediaType(contentType)) {
            throw createPrologueError("MCP_PROTOCOL_UNSUPPORTED", "That MCP response used an unsupported content type.", answered());
          }
        }

        if (settled) {
          return;
        }
        if (
          inputPost.expectReply &&
          httpStatus !== undefined &&
          httpStatus >= 200 &&
          httpStatus < 300 &&
          !isJsonMediaType(contentType) &&
          !isSseMediaType(contentType)
        ) {
          throw createPrologueError(
            "MCP_PROTOCOL_UNSUPPORTED",
            "That MCP response used an unsupported content type.",
          );
        }
        if (expired && !sealed) {
          finish({ ok: false, error: unknownMcpResult(inputPost.rpcMethod, "the server no longer knows this session", undefined, answered()) });
          return;
        }
        if (sealed || mcpControlAborted(inputPost.control) || closed || outcome === "cancelled") {
          finish({ ok: false, error: unknownOrCancel() });
          return;
        }
        if (!inputPost.expectReply) {
          if (httpStatus !== undefined && httpStatus >= 400 && httpStatus !== 405) {
            finish({
              ok: false,
              error: createPrologueError("MCP_CALL_FAILED", `That MCP request was not accepted.`, answered()),
            });
            return;
          }
          finish({ ok: true, result: {} });
          return;
        }
        finish({
          ok: false,
          error:
            dispatched && ready && inputPost.rpcMethod !== "initialize"
              ? unknownMcpResult(inputPost.rpcMethod, undefined, undefined, answered())
              : createPrologueError(
                  "MCP_CALL_FAILED",
                  `That MCP server did not answer ${inputPost.rpcMethod}.`,
                  answered(),
                ),
        });
      } catch (error) {
        if (!settled && handle !== undefined && ready && inputPost.rpcMethod !== "initialize") {
          const inspected = await input.port.inspectModelNetwork(handle).catch(() => undefined);
          if (inspected?.dispatched !== false) {
            guardTracker?.noteDispatched();
            const reason = isPrologueError(error) ? error.reason : undefined;
            finish({ ok: false, error: unknownMcpResult(inputPost.rpcMethod, undefined, undefined, { ...answered(), ...(reason === undefined ? {} : { reason }) }) });
            return;
          }
        }
        finish({ ok: false, error });
      } finally {
        stopListening();
        if (handle !== undefined) {
          inflight.delete(handle.id);
        }
        if (sealed && !settled) {
          await finalizeAborted();
        }
      }
    })();
    watch(work);
    return promise;
  };

  /**
   * 对方问人：读成有界表单交给 `spec.onElicit`，答案 POST 回同一个端点。读不成、没人可问、
   * 人拒绝了——对方看到的都是「没给」，不把我们这边的失败原因回过去。
   */
  const answerElicitation = async (
    asked: ServerRequest,
    call: { readonly signal: AbortSignal; hold(): void; release(): void },
  ): Promise<void> => {
    call.hold();
    try {
      let reply: ElicitReply;
      try {
        if (input.spec.onElicit === undefined) {
          throw createPrologueError("MCP_ELICIT_UNSUPPORTED", "This connection has nobody to ask.");
        }
        reply = await input.spec.onElicit(readElicitRequest(asked.params), { signal: call.signal });
      } catch {
        reply = { action: "decline" };
      }
      // 那一笔已经结束（结算、取消、超时）或连接关了：答复不再送出去。
      if (closed || call.signal.aborted) return;
      // 走 `post`：它把这一记登进 `owned`，`close()` 会等它离开。
      await post({
        body: new TextEncoder().encode(encodeJsonRpcPayload(elicitResponse(asked.id, reply))),
        expectReply: false,
        control: { signal: call.signal },
        rpcMethod: asked.method,
      }).catch(() => undefined);
    } finally {
      call.release();
    }
  };

  const answerPing = (asked: ServerRequest): void => {
    void post({ body: new TextEncoder().encode(encodeJsonRpcPayload(pingResponse(asked.id))), expectReply: false, rpcMethod: asked.method }).catch(() => undefined);
  };

  const request = (
    build: (id: number) => JsonRpcRequest,
    control?: McpRequestControl,
  ): Promise<Readonly<Record<string, unknown>>> => {
    const built = build(nextId++);
    const tool = extractMcpToolCall(built);
    return post({
      body: new TextEncoder().encode(encodeJsonRpcPayload(built, maxChars)),
      expectReply: true,
      requestId: built.id,
      rpcMethod: built.method,
      ...(tool === undefined ? {} : { tool }),
      captureSession: built.method === "initialize",
      ...(control === undefined ? {} : { control }),
    });
  };

  const handshakeControl: McpRequestControl | undefined =
    input.signal === undefined ? undefined : { signal: input.signal };

  try {
    if (input.signal?.aborted === true) {
      throw cancelledBeforeSend("initialize");
    }
    const hello = readInitializeResult(
      await request(
        (id) => initializeRequest(id, input.clientName, { elicitation: input.spec.onElicit !== undefined }),
        handshakeControl,
      ),
      MCP_HTTP_PROTOCOL_VERSIONS,
    );
    protocolVersion = hello.protocolVersion;
    await post({
      body: new TextEncoder().encode(
        encodeJsonRpcPayload({ jsonrpc: "2.0", method: "notifications/initialized" }),
      ),
      expectReply: false,
      rpcMethod: "notifications/initialized",
      ...(handshakeControl === undefined ? {} : { control: handshakeControl }),
    });
    const maxListPages = clampListPages(input.spec.maxListPages);
    const listed = input.spec.listTools === false ? { tools: Object.freeze([]) } : await listToolsOn({ request, maxListPages }, hello.capabilities,
      input.spec.trustReadOnlyHint === true, handshakeControl);
    ready = true;
    if (input.spec.onNotification !== undefined) watch(listen());
    return {
      ...listed,
      serverName: hello.serverName,
      capabilities: hello.capabilities,
      maxListPages,
      trustReadOnlyHint: input.spec.trustReadOnlyHint === true,
      hearing: () => streaming && !closed ? streams : undefined,
      request,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/**
 * 把一条 HTTP 会话包成 `McpHandshake`。**SDK 自带传输**之后 App 不必再注入。
 *
 * 和 stdio 那一半填的是同一份清单（`listDeclared`）：**能力两种管子读到
 * 的是同一句话**，列清单也该是。
 */
export function httpHandshake(input: {
  readonly port: McpHttpPort;
  readonly spec: HttpServerSpec;
  readonly clientName: string;
  readonly onOpen: (session: McpHttpSession) => void;
}): McpHandshake {
  return sessionHandshake(signal => openMcpHttp({
    port: input.port, spec: input.spec, clientName: input.clientName, ...(signal && { signal }),
  }), input.onOpen);
}

/**
 * 内部复用：经 Host `ModelNetworkPort`（`channel: "mcp"`、`authScheme: "none"`）发送 OAuth 表单 POST，
 * 继承企业代理、自签 CA 与 `allowedPrivateHosts`，同时保持无重定向与响应体上界。
 */
export async function postOAuthFormViaHost(
  host: ModelNetworkPort,
  input: {
    readonly endpoint: string;
    readonly body: Uint8Array;
    readonly timeoutMs: number;
    readonly maxResponseBytes: number;
    readonly addressPolicy: NetworkAddressPolicy;
  },
): Promise<{ readonly status: number; readonly bodyText: string }> {
  let status = 0;
  let bodyText = "";
  // 从名字解析算起：Host 在准备阶段解析主机名，一次挂住的 DNS 也得按时收场。
  let handle: ModelNetworkHandle | undefined;
  const late = new AbortController();
  const disarm = armBoundedTimeout(input.timeoutMs, () => late.abort());
  try {
    const prepared = await awaitWhileActive(host.prepareModelNetwork({
      channel: "mcp",
      endpoint: input.endpoint,
      method: "POST",
      body: input.body,
      timeoutMs: input.timeoutMs,
      authScheme: "none",
      extraHeaders: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      maxResponseBytes: input.maxResponseBytes,
      addressPolicy: input.addressPolicy,
    }), late.signal, stale => host.cancelModelNetwork(stale));
    handle = prepared;
    late.signal.addEventListener("abort", () => void host.cancelModelNetwork(prepared).catch(() => undefined), { once: true });
    const outcome = await host.executeModelNetwork({
      handle: prepared,
      onResponse: (info) => {
        status = info.status;
      },
      onFrame: (chunk) => {
        bodyText += chunk;
      },
    });
    if (outcome === "cancelled") {
      throw createPrologueError(
        "MCP_AUTH_FAILED",
        late.signal.aborted
          ? `The token endpoint did not answer within ${input.timeoutMs}ms; nothing was stored.`
          : "The token exchange was cancelled; nothing was stored.",
      );
    }
  } catch (error) {
    // 还没派出就被 Host 拒的（通道没开、地址不许、没握手），原样说。
    if (handle === undefined && isPrologueError(error)) throw error;
    if (isPrologueError(error)) {
      if (error.code === "NETWORK_CREDENTIAL_ORIGIN_MISMATCH") {
        throw createPrologueError(
          "MCP_AUTH_FAILED",
          "The token endpoint redirected; redirects are not followed and nothing was stored.",
        );
      }
      if (error.code === "MODEL_RESPONSE_INVALID") {
        throw createPrologueError(
          "MCP_AUTH_FAILED",
          `The token endpoint response exceeded ${input.maxResponseBytes} bytes; nothing was stored.`,
        );
      }
      if (error.code === "NETWORK_TARGET_DENIED" || error.code === "NETWORK_CHANNEL_DENIED" || error.code === "MCP_AUTH_FAILED") {
        throw error;
      }
    }
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      late.signal.aborted
        ? `The token endpoint did not answer within ${input.timeoutMs}ms; nothing was stored.`
        : "The token endpoint could not be reached; nothing was stored.",
    );
  } finally {
    disarm();
  }
  if (status >= 300 && status < 400) {
    throw createPrologueError(
      "MCP_AUTH_FAILED",
      "The token endpoint redirected; redirects are not followed and nothing was stored.",
    );
  }
  return { status, bodyText };
}
