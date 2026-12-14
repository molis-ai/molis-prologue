import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTauriHost } from "../src/tauri.js";
import type { ModelNetworkResponseInfo, PrologueError } from "../src/index.js";

type ExecuteOutcome = "completed" | "cancelled";

const invoke = vi.fn();

class FakeChannel {
  onmessage: ((message: unknown) => void) | null = null;
  emit(message: unknown): void {
    this.onmessage?.(message);
  }
}

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args?: Record<string, unknown>) => invoke(cmd, args),
  Channel: FakeChannel,
}));

const PLUGIN = "plugin:prologue-host-tauri";
const BODY = "alpha-head|mayEdit(session, now|omega-tail";

function defer<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
}

function leakText(error: PrologueError): string {
  return `${error.message}\n${error.safeMessage}\n${JSON.stringify(error)}`;
}

describe("Tauri 网络流：单通道双门完成", () => {
  let gate: ReturnType<typeof defer<unknown>>;
  let channel: FakeChannel | undefined;

  beforeEach(() => {
    invoke.mockReset();
    gate = defer<unknown>();
    channel = undefined;
    invoke.mockImplementation((_cmd: string, args?: Record<string, unknown>) => {
      channel = args?.onFrame as FakeChannel;
      return gate.promise;
    });
    (globalThis as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__ = {
      invoke,
    };
  });

  afterEach(() => {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("runs the per-request final fence in JS, synchronously right before the IPC call", async () => {
    const order: string[] = [];
    invoke.mockImplementation((_cmd: string, args?: Record<string, unknown>) => {
      order.push("ipc");
      channel = args?.onFrame as FakeChannel;
      return gate.promise;
    });
    const beforeDispatch = vi.fn(async () => {
      order.push("authorize");
      return () => { order.push("fence"); };
    });
    const pending = createTauriHost().executeModelNetwork({ handle: { id: "prepared" }, onFrame() {}, beforeDispatch });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(order).toEqual(["authorize", "fence", "ipc"]);
    channel?.emit({ type: "finished", outcome: "completed" });
    gate.resolve("completed");
    await expect(pending).resolves.toBe("completed");
  });

  it("a cancel or revoke that lands before dispatch stops it: no execute IPC is sent and native prepared call is failed & spent", async () => {
    invoke.mockResolvedValue(undefined);
    const controller = new AbortController();
    const beforeDispatch = vi.fn(async () => {
      controller.abort();
      return () => { controller.signal.throwIfAborted(); };
    });
    await expect(createTauriHost().executeModelNetwork({ handle: { id: "prepared" }, onFrame() {}, beforeDispatch }))
      .rejects.toBeDefined();
    expect(invoke.mock.calls).toEqual([[`${PLUGIN}|model_network_cancel`, { handle: { id: "prepared" }, failed: true }]]);
    invoke.mockClear();
    const refused = vi.fn(async () => { throw Object.assign(new Error("revoked"), { code: "EFFECT_NOT_AUTHORIZED" }); });
    await expect(createTauriHost().executeModelNetwork({ handle: { id: "prepared" }, onFrame() {}, beforeDispatch: refused }))
      .rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(invoke.mock.calls).toEqual([[`${PLUGIN}|model_network_cancel`, { handle: { id: "prepared" }, failed: true }]]);
  });

  it.each(["immediate", "authorizing"])("a cancel (%s) returns cancelled, like Node, and sends nothing", async when => {
    invoke.mockImplementation(async () => undefined);
    const held = defer<() => void>();
    const fence = vi.fn();
    const host = createTauriHost();
    const entered = defer<void>();
    const pending = host.executeModelNetwork({ handle: { id: "prepared" }, onFrame() {}, beforeDispatch: () => {
      entered.resolve(undefined);
      return held.promise;
    } });
    if (when === "authorizing") await entered.promise;
    await host.cancelModelNetwork({ id: "prepared" });
    await expect(pending).resolves.toBe("cancelled");
    held.resolve(fence);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fence).not.toHaveBeenCalled();
    expect(invoke.mock.calls.map(([cmd]) => cmd)).toEqual([`${PLUGIN}|model_network_cancel`]);
  });

  it("concurrent executeModelNetwork on the same handle rejects SPENT without clobbering the first cancel controller", async () => {
    invoke.mockImplementation(async () => undefined);
    const held = defer<() => void>();
    const host = createTauriHost();
    const first = host.executeModelNetwork({ handle: { id: "same-handle" }, onFrame() {}, beforeDispatch: () => held.promise });
    await expect(
      host.executeModelNetwork({ handle: { id: "same-handle" }, onFrame() {}, beforeDispatch: async () => () => {} }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_USE_TOKEN_SPENT" });
    // The second call must not have overwritten or deleted the first call's cancel controller or sent IPC.
    expect(invoke).not.toHaveBeenCalled();
    await host.cancelModelNetwork({ id: "same-handle" });
    await expect(first).resolves.toBe("cancelled");
    held.resolve(() => {});
  });

  it("an asynchronous or missing final fence is refused before execute IPC and marks the prepared native call failed", async () => {
    invoke.mockResolvedValue(undefined);
    const asyncFence = vi.fn(async () => (() => Promise.resolve()) as unknown as () => void);
    await expect(createTauriHost().executeModelNetwork({ handle: { id: "prepared" }, onFrame() {}, beforeDispatch: asyncFence }))
      .rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    const noFence = vi.fn(async () => undefined as unknown as () => void);
    await expect(createTauriHost().executeModelNetwork({ handle: { id: "prepared" }, onFrame() {}, beforeDispatch: noFence }))
      .rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(invoke.mock.calls).toEqual([
      [`${PLUGIN}|model_network_cancel`, { handle: { id: "prepared" }, failed: true }],
      [`${PLUGIN}|model_network_cancel`, { handle: { id: "prepared" }, failed: true }],
    ]);
  });

  it("prepareModelNetwork sends one request struct with a base64 body and every bounded option to Rust", async () => {
    invoke.mockResolvedValueOnce({ id: "call-gemini" });
    const host = createTauriHost();
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent",
      credentialRef: { kind: "credential", id: "cred-gemini", revision: 1 },
      body: new Uint8Array([0x7b, 0xff, 0x00, 0x7d]),
      timeoutMs: 10_000,
      connectTimeoutMs: 2_000,
      idleTimeoutMs: 30_000,
      maxResponseBytes: 1024,
      authScheme: "x-goog-api-key",
    });
    expect(handle).toEqual({ id: "call-gemini" });
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|model_network_prepare`, {
      request: expect.objectContaining({
        channel: "model",
        authScheme: "x-goog-api-key",
        method: "POST",
        // 字节走 base64，不是数字数组。
        body: "e/8AfQ==",
        connectTimeoutMs: 2_000,
        idleTimeoutMs: 30_000,
        maxResponseBytes: 1024,
      }),
    });

    // 本机模型不带钥匙、改图下载：都交给 Rust 判，不在 JS 这一侧先拒。
    invoke.mockReset();
    invoke.mockResolvedValue({ id: "call-local" });
    await host.prepareModelNetwork({
      channel: "model", endpoint: "http://127.0.0.1:11434/v1/chat/completions", body: new Uint8Array(), timeoutMs: 5_000, authScheme: "none",
    });
    await host.prepareModelNetwork({
      channel: "model", method: "GET", endpoint: "https://images.example.com/a.png", body: new Uint8Array(), timeoutMs: 5_000,
      authScheme: "none", imageDownloadOf: { id: "call-1" }, maxResponseBytes: 2048,
    });
    expect(invoke.mock.calls.map(([, args]) => (args as { request: Record<string, unknown> }).request)).toMatchObject([
      { authScheme: "none", body: "" },
      { method: "GET", imageDownloadOf: { id: "call-1" }, maxResponseBytes: 2048 },
    ]);
  });

  it("inspect and Host errors carry the bounded retry and rejection fields from the wire", async () => {
    const host = createTauriHost();
    invoke.mockResolvedValueOnce({ status: "failed", dispatched: true, retryable: true, retryAfterMs: 7000, unanswered: true });
    await expect(host.inspectModelNetwork({ id: "call-1" })).resolves.toEqual({
      status: "failed", dispatched: true, retryable: true, retryAfterMs: 7000, unanswered: true,
    });
    invoke.mockRejectedValueOnce({
      code: "MODEL_HTTP_ERROR", message: "The model provider rejected the request (400, context-overflow).",
      status: 400, providerReason: "context-overflow", retryable: true,
      // 认不出的键一概不读。
      providerText: "maximum context length is 8192 tokens",
    });
    const error = await failure(() => host.prepareModelNetwork({
      channel: "model", endpoint: "https://api.example.com/v1", credentialRef: { kind: "credential", id: "c", revision: 1 },
      body: new Uint8Array(), timeoutMs: 1_000, authScheme: "bearer",
    }));
    expect(error).toMatchObject({ code: "MODEL_HTTP_ERROR", status: 400, providerReason: "context-overflow", retryable: true });
    expect(leakText(error)).not.toContain("maximum context length");
    // 只有出网错误才读这几样：别的码（工具、存储……）保持它们自己的形状。
    invoke.mockRejectedValueOnce({ code: "STORAGE_CONFLICT", message: "busy", status: 409, retryable: true, providerReason: "auth-invalid" });
    const other = await failure(() => host.inspectModelNetwork({ id: "call-1" }));
    expect(other.code).toBe("STORAGE_CONFLICT");
    expect(other.status).toBeUndefined();
    expect(other.retryable).toBeUndefined();
    expect(other.providerReason).toBeUndefined();
    invoke.mockRejectedValueOnce({ code: "MODEL_HTTP_ERROR", message: "x", status: 200, providerReason: "made-up" });
    const odd = await failure(() => host.inspectModelNetwork({ id: "call-1" }));
    expect(odd.status).toBeUndefined();
    expect(odd.providerReason).toBeUndefined();
    expect(odd.retryable).toBeUndefined();
  });

  async function start(input?: {
    readonly onResponse?: (info: ModelNetworkResponseInfo) => void;
    readonly onFrame?: (chunk: string) => void;
    readonly wantBytes?: boolean;
  }): Promise<{
    frames: string[];
    bytes: Uint8Array[];
    responses: ModelNetworkResponseInfo[];
    resolved: { value: ExecuteOutcome | "pending" | "threw" };
    running: Promise<ExecuteOutcome>;
  }> {
    const frames: string[] = [];
    const bytes: Uint8Array[] = [];
    const responses: ModelNetworkResponseInfo[] = [];
    const resolved: { value: ExecuteOutcome | "pending" | "threw" } = { value: "pending" };
    const host = createTauriHost();
    const running = host
      .executeModelNetwork({
        handle: { id: "call-1" },
        onFrame: (chunk) => {
          frames.push(chunk);
          input?.onFrame?.(chunk);
        },
        ...(input?.onResponse === undefined
          ? {}
          : {
              onResponse: (info: ModelNetworkResponseInfo) => {
                responses.push(info);
                input.onResponse?.(info);
              },
            }),
        ...(input?.wantBytes === true
          ? {
              onBytes: (chunk: Uint8Array) => {
                bytes.push(chunk);
              },
            }
          : {}),
      })
      .then(
        (outcome) => {
          resolved.value = outcome;
          return outcome;
        },
        (error: unknown) => {
          resolved.value = "threw";
          throw error;
        },
      );
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalled();
      expect(channel).toBeDefined();
    });
    return { frames, bytes, responses, resolved, running };
  }

  function emit(message: unknown): void {
    expect(channel).toBeDefined();
    channel?.emit(message);
  }

  it("invoke 先完成时仍等排队的正文和 finished，交完才返回，之后不再回调", async () => {
    const { frames, resolved, running } = await start();
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|model_network_execute`, {
      handle: { id: "call-1" },
      onFrame: channel,
      // 这一次没要字节。**传 `false` 而不是不传**：不传的话，一个把
      // 「没说」当成「要字节」的原生实现照样能过。
      binary: false,
      withResponse: false,
    });

    gate.resolve("completed");
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved.value).toBe("pending");
    expect(frames).toEqual([]);

    emit({ type: "chunk", text: "alpha-head|" });
    emit({ type: "chunk", text: "mayEdit(session, now|" });
    emit({ type: "chunk", text: "omega-tail" });
    expect(resolved.value).toBe("pending");
    expect(frames.join("")).toBe(BODY);
    emit({ type: "finished", outcome: "completed" });

    await expect(running).resolves.toBe("completed");
    expect(frames.join("")).toBe(BODY);
    emit({ type: "chunk", text: "LATE" });
    emit({ type: "finished", outcome: "cancelled" });
    expect(frames.join("")).toBe(BODY);
  });

  it("finished 先到时不能提前报成功，等 invoke 一致后才返回", async () => {
    const { frames, resolved, running } = await start();
    emit({ type: "chunk", text: BODY });
    emit({ type: "finished", outcome: "completed" });
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved.value).toBe("pending");
    expect(frames).toEqual([BODY]);

    gate.resolve("completed");
    await expect(running).resolves.toBe("completed");
    expect(frames).toEqual([BODY]);
    emit({ type: "chunk", text: "LATE" });
    expect(frames).toEqual([BODY]);
  });

  it("请求 onResponse 时元数据至多一次且先于正文；命令带 withResponse", async () => {
    const order: string[] = [];
    const { frames, responses, running } = await start({
      onResponse: (info) => {
        order.push(`response:${info.status}`);
      },
      onFrame: (chunk) => {
        order.push(`chunk:${chunk}`);
      },
    });
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|model_network_execute`, {
      handle: { id: "call-1" },
      onFrame: channel,
      // 这一次没要字节。**传 `false` 而不是不传**：不传的话，一个把
      // 「没说」当成「要字节」的原生实现照样能过。
      binary: false,
      withResponse: true,
    });

    emit({
      type: "response",
      info: { status: 200, contentType: "text/plain", mcpSessionId: "sess-1" },
    });
    emit({ type: "chunk", text: "one" });
    emit({ type: "chunk", text: "two" });
    emit({ type: "finished", outcome: "completed" });
    expect(order).toEqual(["response:200", "chunk:one", "chunk:two"]);
    gate.resolve("completed");
    await expect(running).resolves.toBe("completed");
    expect(frames).toEqual(["one", "two"]);
    expect(responses).toEqual([{ status: 200, contentType: "text/plain", mcpSessionId: "sess-1" }]);
    emit({ type: "response", info: { status: 500 } });
    expect(responses).toHaveLength(1);
  });

  it("预取消：没有正文，两边都是 cancelled", async () => {
    const { frames, resolved, running } = await start();
    emit({ type: "finished", outcome: "cancelled" });
    await Promise.resolve();
    expect(resolved.value).toBe("pending");
    gate.resolve("cancelled");
    await expect(running).resolves.toBe("cancelled");
    expect(frames).toEqual([]);
  });

  it("invoke 拒绝时不等待 marker，立刻稳定失败", async () => {
    const { frames, running } = await start();
    gate.reject({
      code: "MODEL_HTTP_ERROR",
      message: "The model provider rejected the request (404).",
    });
    const error = await failure(() => running);
    expect(error.code).toBe("MODEL_HTTP_ERROR");
    expect(frames).toEqual([]);
    emit({ type: "chunk", text: "LATE" });
    expect(frames).toEqual([]);
  });

  it("非法传输消息立刻失败，不泄漏原文，之后不再回调", async () => {
    const { frames, running } = await start();
    emit({ type: "nope", payload: "SECRET_TOKEN_SHOULD_NOT_LEAK" });
    const error = await failure(() => running);
    expect(error.code).toBe("HOST_RESPONSE_INVALID");
    expect(leakText(error)).not.toContain("SECRET_TOKEN_SHOULD_NOT_LEAK");
    emit({ type: "chunk", text: "SECRET_TOKEN_SHOULD_NOT_LEAK" });
    expect(frames).toEqual([]);
  });

  it("回调抛错不会变成未处理异常，也不会一直挂起", async () => {
    const { running } = await start({
      onFrame: () => {
        throw new Error("callback exploded");
      },
    });
    emit({ type: "chunk", text: "x" });
    const error = await failure(() => running);
    expect(error.code).toBe("HOST_RESPONSE_INVALID");
    expect(error.safeMessage).toContain("callback exploded");
  });

  it("invoke 与 marker 不一致是稳定失败", async () => {
    const { running } = await start();
    emit({ type: "finished", outcome: "cancelled" });
    gate.resolve("completed");
    const error = await failure(() => running);
    expect(error.code).toBe("HOST_RESPONSE_INVALID");
  });

  it("请求了 onResponse 却先到 chunk，传输失败且不投递正文", async () => {
    const { frames, running } = await start({
      onResponse: () => undefined,
    });
    emit({ type: "chunk", text: "too-early" });
    const error = await failure(() => running);
    expect(error.code).toBe("HOST_RESPONSE_INVALID");
    expect(frames).toEqual([]);
  });
});

/**
 * 按字节收正文。
 *
 * 这条路是给语音合成、下一张图这类回二进制的调用用的：那条 IPC 是 JSON
 * 的，所以字节 base64 编着过来。**要的和给的对不上就当场失败**——悄悄
 * 解一遍或者编一遍都能跑下去，然后在播放那一步坏掉。
 */
describe("Tauri 网络流：按字节收正文", () => {
  let gate: ReturnType<typeof defer<unknown>>;
  let channel: FakeChannel | undefined;
  let lastArgs: Record<string, unknown> | undefined;

  beforeEach(() => {
    invoke.mockReset();
    gate = defer<unknown>();
    channel = undefined;
    lastArgs = undefined;
    invoke.mockImplementation((_cmd: string, args?: Record<string, unknown>) => {
      channel = args?.onFrame as FakeChannel;
      lastArgs = args;
      return gate.promise;
    });
    (globalThis as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__ = {
      invoke,
    };
  });

  afterEach(() => {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  async function startBytes(): Promise<{
    bytes: Uint8Array[];
    running: Promise<ExecuteOutcome>;
  }> {
    const bytes: Uint8Array[] = [];
    const host = createTauriHost();
    const running = host.executeModelNetwork({
      handle: { id: "call-1" },
      onFrame: () => {
        throw new Error("text frames must not arrive on a byte request");
      },
      onBytes: (chunk) => {
        bytes.push(chunk);
      },
    });
    await vi.waitFor(() => {
      expect(channel).toBeDefined();
    });
    return { bytes, running };
  }

  it("**命令上带 `binary: true`**", async () => {
    // 不带的话原生那侧照旧解成文本，而这一侧要的是字节——两边对不上
    // 的那一次是静默的。
    const { running } = await startBytes();
    expect(lastArgs?.["binary"]).toBe(true);
    channel?.emit({ type: "finished", outcome: "completed" });
    gate.resolve("completed");
    await running;
  });

  it("**每个字节一个不差**，包括 UTF-8 解不出来的那些", async () => {
    const { bytes, running } = await startBytes();
    const every = Uint8Array.from({ length: 256 }, (_, at) => at);
    channel?.emit({ type: "bytes", base64: Buffer.from(every).toString("base64") });
    channel?.emit({ type: "finished", outcome: "completed" });
    gate.resolve("completed");
    await running;
    expect([...(bytes[0] ?? new Uint8Array())]).toEqual([...every]);
  });

  it("多块按序拼得起来", async () => {
    const { bytes, running } = await startBytes();
    channel?.emit({ type: "bytes", base64: Buffer.from([1, 2]).toString("base64") });
    channel?.emit({ type: "bytes", base64: Buffer.from([3, 4]).toString("base64") });
    channel?.emit({ type: "finished", outcome: "completed" });
    gate.resolve("completed");
    await running;
    expect(bytes.map((one) => [...one])).toEqual([[1, 2], [3, 4]]);
  });

  it("**要字节却收到文本帧：当场失败**", async () => {
    // 悄悄把它编回字节也能跑下去，然后在播放那一步坏掉——而那时离这儿
    // 已经很远了。
    const { running } = await startBytes();
    channel?.emit({ type: "chunk", text: "not audio" });
    gate.resolve("completed");
    const error = await failure(() => running);
    expect(error.code).toBe("HOST_RESPONSE_INVALID");
    // 说的是**这一次要的是字节**，不是一句笼统的「这一帧不对」——后者
    // 听起来像原生那侧发坏了，而实际上是两边说的不是一回事。
    expect(error.message).toContain("asked for bytes");
  });

  it("**没要字节却收到字节帧：当场失败**", async () => {
    const host = createTauriHost();
    const running = host.executeModelNetwork({
      handle: { id: "call-1" },
      onFrame: () => undefined,
    });
    await vi.waitFor(() => {
      expect(channel).toBeDefined();
    });
    channel?.emit({ type: "bytes", base64: "AQI=" });
    gate.resolve("completed");
    const error = await failure(() => running);
    expect(error.code).toBe("HOST_RESPONSE_INVALID");
    expect(error.message).toContain("asked for text");
  });
});

it("bounds command IPC previews, detaches late channels and permits calls without a subscriber", async ({ onTestFinished }) => {
  vi.stubGlobal("__TAURI_INTERNALS__", { invoke });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const host = createTauriHost();
  const request = { rootRef: { kind: "authorized-root" as const, id: "r", revision: 1 },
    executable: "echo", argv: [], cwd: ".", timeoutMs: 500, envAllowlist: [] };
  const receipt = { exitCode: 0, stdout: "ok", stderr: "", truncated: false, timedOut: false, cancelled: false };
  let channel!: FakeChannel;
  invoke.mockReset().mockImplementationOnce((cmd, args) => {
    expect(cmd).toBe(PLUGIN + "|workspace_run_command");
    channel = args.onProgress;
    channel.emit({ bytes: 0, tail: [] });
    channel.emit({ bytes: -1, tail: [] });
    channel.emit({ bytes: 12, tail: ["ok", "a".repeat(300), "bad\nline"] });
    channel.emit({ bytes: 12, tail: ["duplicate"] });
    return receipt;
  }).mockResolvedValueOnce(receipt);
  const events: unknown[] = [];
  await expect(host.runCommand(request, event => { events.push(event); throw new Error("observer"); })).resolves.toEqual(receipt);
  channel.emit({ bytes: 20, tail: ["late"] });
  expect(events).toEqual([{ bytes: 0, tail: [] }, { bytes: 12, tail: ["ok"] }]);
  await host.runCommand(request);
  expect(invoke.mock.calls.at(-1)![1]).toHaveProperty("onProgress", null);
  invoke.mockResolvedValueOnce(receipt);
  await host.runCommand({ ...request, timeoutMs: Infinity });
  expect(JSON.parse(JSON.stringify(invoke.mock.calls.at(-1)![1])).timeoutMs).toBe(Number.MAX_SAFE_INTEGER);
  invoke.mockResolvedValueOnce({commandId:"continuing"});
  await host.startBackgroundCommand({...request, timeoutMs:Infinity});
  expect(JSON.parse(JSON.stringify(invoke.mock.calls.at(-1)![1])).timeoutMs).toBe(Number.MAX_SAFE_INTEGER);
});
