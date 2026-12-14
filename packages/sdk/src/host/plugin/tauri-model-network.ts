/**
 * **Tauri 上的模型请求：派发前的最后一道复核、流式执行、派发前取消。**
 *
 * 复核和取消共用一份「还在等复核的那几笔」，所以两者放在一起；读帧、两道门到齐才算完成的那一段是
 * `executeTauriModelNetwork`。原生侧重定向逐跳不回 JS 复核——已知缺口，留给后续 Rust 切片；
 * SSRF / 地址硬边界仍由 Rust 逐跳强制。
 */
import { createPrologueError, decodeBase64 } from "../../kernel/core/index.js";
import { MAX_RESPONSE_CONTENT_TYPE_CHARS, MAX_RESPONSE_SESSION_ID_CHARS } from "../core/index.js";
import type { ModelNetworkExecuteOutcome, ModelNetworkHandle, ModelNetworkResponseInfo, PrologueHost } from "../core/index.js";
import { call, hostError, PLUGIN, type TauriIpc } from "./tauri-ipc.js";

/** 执行和取消一对：取消要够得着还在等派发前复核的那几笔——那时原生侧还没收到这一次执行，只有 JS 这一侧拦得住。 */
export function createTauriModelDispatch(
  connect: () => Promise<TauriIpc>,
): Pick<PrologueHost, "executeModelNetwork" | "cancelModelNetwork"> {
  const authorizing = new Map<string, AbortController>();
  return {
    executeModelNetwork: (input) =>
      authorizeTauriDispatch(connect, input, authorizing, (api) => executeTauriModelNetwork(api, input)),
    async cancelModelNetwork(handle: ModelNetworkHandle): Promise<void> {
      authorizing.get(handle.id)?.abort();
      await call("model_network_cancel", { handle });
    },
  };
}

/**
 * **最后一道围栏在 JS 侧、过线前跑。**
 *
 * 异步复核和取消赛跑：取消了就和 Node 一样回 `"cancelled"`，一个字节不发。过了之后同步跑围栏，再同步交给
 * `dispatch` 建通道、发起 IPC——围栏和过线之间没有 await，取消 / 撤权落在其前，围栏当场抛。
 */
async function authorizeTauriDispatch(
  connect: () => Promise<TauriIpc>,
  input: Parameters<PrologueHost["executeModelNetwork"]>[0],
  authorizing: Map<string, AbortController>,
  dispatch: (api: TauriIpc) => Promise<ModelNetworkExecuteOutcome>,
): Promise<ModelNetworkExecuteOutcome> {
  if (authorizing.has(input.handle.id)) {
    throw createPrologueError(
      "CREDENTIAL_USE_TOKEN_SPENT",
      "This request's one-time credential permit was already used or never issued.",
    );
  }
  const cancel = new AbortController();
  authorizing.set(input.handle.id, cancel);
  let api: TauriIpc;
  const releasePrepared = async (): Promise<void> => {
    // 派发前复核失败或围栏拒权时通知原生侧标失败并消费 UseToken，
    // 使 inspect 返回 "failed" 且重放抛出 CREDENTIAL_USE_TOKEN_SPENT（与 Node Host 一致）。
    await call("model_network_cancel", { handle: input.handle, failed: true }).catch(() => undefined);
  };
  try {
    api = await untilAborted(connect(), cancel.signal);
    if (cancel.signal.aborted) return "cancelled";
    const fence =
      input.beforeDispatch === undefined
        ? undefined
        : await untilAborted(input.beforeDispatch(), cancel.signal);
    if (input.beforeDispatch !== undefined && typeof fence !== "function") {
      throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch authorization did not return a fence.");
    }
    if (cancel.signal.aborted) return "cancelled";
    const checked: unknown = fence?.();
    if (checked !== null && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
      void Promise.resolve(checked).catch(() => undefined);
      throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch fence must complete synchronously.");
    }
    if (cancel.signal.aborted) return "cancelled";
  } catch (error) {
    if (cancel.signal.aborted) return "cancelled";
    await releasePrepared();
    throw error;
  } finally {
    if (authorizing.get(input.handle.id) === cancel) {
      authorizing.delete(input.handle.id);
    }
  }
  return dispatch(api);
}

/**
 * 帧和 invoke 走两条 IPC。只等 invoke 会在排队的帧还没到时关掉解析器；
 * 只等 finished 会在原生还没返回时提前报成功。两边到齐且一致才返回。
 */
async function executeTauriModelNetwork(
  api: TauriIpc,
  input: Parameters<PrologueHost["executeModelNetwork"]>[0],
): Promise<ModelNetworkExecuteOutcome> {
  const onFrame = new api.Channel();
  const wantResponse = input.onResponse !== undefined;
  /*
   * 要字节的时候原生那侧改送 `bytes` 帧。
   *
   * **走 base64 而不是数字数组**：这条 IPC 是 JSON 的，一份一兆的音频
   * 编成 `[137,80,...]` 是四兆多，base64 是一点四兆。
   */
  const wantBytes = input.onBytes !== undefined;
  const deliverBytes = input.onBytes;
  const deliverResponse = input.onResponse;

  type Gate =
    | { readonly kind: "unset" }
    | { readonly kind: "outcome"; readonly value: ModelNetworkExecuteOutcome }
    | { readonly kind: "error"; readonly error: unknown };

  let invokeGate: Gate = { kind: "unset" };
  let markerGate: Gate = { kind: "unset" };
  let settled = false;
  let suppress = false;
  let sawResponse = false;
  let sawChunk = false;
  let sawFinished = false;

  let finish!: (result: Promise<ModelNetworkExecuteOutcome>) => void;
  const done = new Promise<ModelNetworkExecuteOutcome>((resolve, reject) => {
    finish = (result) => {
      void result.then(resolve, reject);
    };
  });

  const close = (): void => {
    suppress = true;
    onFrame.onmessage = () => undefined;
  };

  const settle = (): void => {
    if (settled) {
      return;
    }
    if (invokeGate.kind === "error") {
      settled = true;
      close();
      finish(Promise.reject(hostError(invokeGate.error)));
      return;
    }
    if (markerGate.kind === "error") {
      settled = true;
      close();
      finish(Promise.reject(hostError(markerGate.error)));
      return;
    }
    if (invokeGate.kind === "outcome" && markerGate.kind === "outcome") {
      settled = true;
      close();
      if (invokeGate.value !== markerGate.value) {
        finish(
          Promise.reject(
            createPrologueError(
              "HOST_RESPONSE_INVALID",
              "Host execute outcome did not match the stream marker.",
            ),
          ),
        );
        return;
      }
      finish(Promise.resolve(invokeGate.value));
    }
  };

  const failTransport = (error: unknown): void => {
    if (suppress || settled || markerGate.kind !== "unset") {
      close();
      return;
    }
    markerGate = { kind: "error", error };
    settle();
  };

  const deliver = (raw: unknown): void => {
    if (suppress || settled) {
      return;
    }
    if (sawFinished) {
      return;
    }
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Host stream message was not an object.");
    }
    const type = (raw as { type?: unknown }).type;
    if (type === "response") {
      if (!wantResponse || deliverResponse === undefined) {
        throw createPrologueError(
          "HOST_RESPONSE_INVALID",
          "Host sent response metadata that was not requested.",
        );
      }
      if (sawResponse || sawChunk || sawFinished) {
        throw createPrologueError(
          "HOST_RESPONSE_INVALID",
          "Host sent response metadata out of order.",
        );
      }
      sawResponse = true;
      deliverResponse(readNetworkResponse((raw as { info?: unknown }).info));
      return;
    }
    if (type === "chunk" || type === "bytes") {
      if (wantResponse && !sawResponse) {
        throw createPrologueError(
          "HOST_RESPONSE_INVALID",
          "Host sent a body chunk before response metadata.",
        );
      }
      if ((type === "bytes") !== wantBytes) {
        /*
         * **要的和给的对不上就当场失败。**
         *
         * 悄悄把字节解成文本，或者把文本编回字节，都能跑下去——然后在
         * 播放那一步或者解析那一步坏掉，而那时已经离这儿很远了。
         */
        throw createPrologueError(
          "HOST_RESPONSE_INVALID",
          wantBytes
            ? "Host sent a text chunk for a request that asked for bytes."
            : "Host sent a byte chunk for a request that asked for text.",
        );
      }
      if (type === "bytes") {
        const encoded = (raw as { base64?: unknown }).base64;
        if (typeof encoded !== "string" || deliverBytes === undefined) {
          throw createPrologueError("HOST_RESPONSE_INVALID", "Host stream chunk was invalid.");
        }
        sawChunk = true;
        // 空块直接交出去。**不为它加一道判断**——一道永远不改变结果的
        // 判断和没有它是同一件事，而下游攒字节的那一段本来就受得了。
        deliverBytes(decodeBase64(encoded));
        return;
      }
      const text = (raw as { text?: unknown }).text;
      if (typeof text !== "string") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Host stream chunk was invalid.");
      }
      sawChunk = true;
      if (text.length > 0) {
        input.onFrame(text);
      }
      return;
    }
    if (type === "finished") {
      const outcome = (raw as { outcome?: unknown }).outcome;
      if (outcome !== "completed" && outcome !== "cancelled") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Host stream marker was invalid.");
      }
      if (outcome === "completed" && wantResponse && !sawResponse) {
        throw createPrologueError(
          "HOST_RESPONSE_INVALID",
          "Host completed the stream without response metadata.",
        );
      }
      sawFinished = true;
      markerGate = { kind: "outcome", value: outcome };
      settle();
      return;
    }
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host sent an unknown stream message.");
  };

  onFrame.onmessage = (raw: unknown) => {
    try {
      deliver(raw);
    } catch (error) {
      failTransport(error);
    }
  };

  let invokePromise: Promise<unknown>;
  try {
    invokePromise = api.invoke(`${PLUGIN}|model_network_execute`, {
      handle: input.handle,
      onFrame,
      withResponse: wantResponse,
      // 要不要字节**跟着这一次的调用走**，不存在准备那一步：存两处就有
      // 两处会对不上，而对不上的那一次是静默的。
      binary: wantBytes,
    });
  } catch (error) {
    invokeGate = { kind: "error", error };
    settle();
    return done;
  }

  void invokePromise.then(
    (raw) => {
      if (settled) {
        return;
      }
      if (raw === "completed" || raw === "cancelled") {
        invokeGate = { kind: "outcome", value: raw };
      } else {
        invokeGate = {
          kind: "error",
          error: createPrologueError("HOST_RESPONSE_INVALID", "Host returned an unknown execute outcome."),
        };
      }
      settle();
    },
    (error: unknown) => {
      if (settled) {
        return;
      }
      invokeGate = { kind: "error", error };
      settle();
    },
  );

  return done;
}

/** 等复核，但取消一到就不等了（复核本身照跑完，结果丢掉）。 */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void work.catch(() => undefined);
    return Promise.reject(signal.reason);
  }
  return new Promise<T>((resolve, reject) => {
    const stop = (): void => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    work.then(
      (value) => { signal.removeEventListener("abort", stop); resolve(value); },
      (error: unknown) => { signal.removeEventListener("abort", stop); reject(error); },
    );
  });
}

function readNetworkResponse(raw: unknown): ModelNetworkResponseInfo {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Network response metadata was not an object.");
  }
  const held = raw as {
    status?: unknown;
    contentType?: unknown;
    mcpSessionId?: unknown;
  };
  if (typeof held.status !== "number" || !Number.isFinite(held.status)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Network response status was invalid.");
  }
  if (held.contentType !== undefined && held.contentType !== null) {
    if (typeof held.contentType !== "string" || held.contentType.length > MAX_RESPONSE_CONTENT_TYPE_CHARS) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Network response content type was invalid.");
    }
  }
  if (held.mcpSessionId !== undefined && held.mcpSessionId !== null) {
    if (typeof held.mcpSessionId !== "string" || held.mcpSessionId.length > MAX_RESPONSE_SESSION_ID_CHARS) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Network response session id was invalid.");
    }
  }
  return {
    status: held.status,
    ...(typeof held.contentType === "string" ? { contentType: held.contentType } : {}),
    ...(typeof held.mcpSessionId === "string" ? { mcpSessionId: held.mcpSessionId } : {}),
  };
}
