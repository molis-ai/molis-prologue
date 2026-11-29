import {
  createPrologueError,
  decodeBase64,
  errorFromUnknown,
  takeSecretBytes,
  validateClockReading,
  validateExactRef,
  zeroize,
  type ClockReading,
} from "../../kernel/core/index.js";
import {
  HOST_CAPABILITIES,
  HOST_PROTOCOL_MAJOR,
  MAX_RESPONSE_CONTENT_TYPE_CHARS,
  MAX_RESPONSE_SESSION_ID_CHARS,
} from "../core/index.js";
import type { NetworkAllowance } from "../core/index.js";
import { TauriStorage } from "./tauri-storage.js";
import type {
  CommandReceipt,
  BackgroundOutput,
  CheckpointSummary,
  PatchReceipt,
  PathChangeReceipt,
  RewindPreview,
  CredentialDestruction,
  HostSandboxPosture,
  CredentialSnapshot,
  CredentialState,
  HostCapability,
  HostCapabilityState,
  HostCapabilityTable,
  HostHandshakeReceipt,
  HostHandshakeRequest,
  Lease,
  LeaseRecord,
  ModelNetworkExecuteOutcome,
  DispatchPermit,
  DispatchReceipt,
  ModelNetworkHandle,
  ModelNetworkInspect,
  ModelNetworkPrepareInput,
  ModelNetworkResponseInfo,
  PrologueHost,
  WorkspaceGrant,
} from "../core/index.js";

const PLUGIN = "plugin:prologue-host-tauri";

interface TauriIpc {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  Channel: new () => { onmessage: ((message: unknown) => void) | null };
}

async function ipc(): Promise<TauriIpc> {
  const internals = (globalThis as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__;
  if (internals?.invoke === undefined) {
    throw createPrologueError(
      "HOST_TRANSPORT_UNAVAILABLE",
      "Tauri Host is not available. This build must run inside the desktop window, not a browser tab.",
    );
  }
  const mod = (await import("@tauri-apps/api/core")) as {
    invoke: TauriIpc["invoke"];
    Channel: TauriIpc["Channel"];
  };
  return { invoke: mod.invoke, Channel: mod.Channel };
}

export function createTauriHost(): PrologueHost {
  return {
    storage: new TauriStorage(call),
    async handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt> {
      const raw = await call("handshake", { app: input.app });
      return readHandshake(raw);
    },
    async readClock(): Promise<ClockReading> {
      const raw = await call("read_clock", {});
      try {
        return validateClockReading(raw);
      } catch {
        throw createPrologueError("HOST_RESPONSE_INVALID", "The Host returned an unusable clock reading.");
      }
    },
    async writeCredential(input): Promise<CredentialSnapshot> {
      const bytes = takeSecretBytes(input.secret);
      try {
        const raw = await call("credential_write", {
          label: input.label,
          secret: Array.from(bytes),
        });
        return readCredential(raw);
      } finally {
        zeroize(bytes);
      }
    },
    async replaceCredential(input): Promise<CredentialSnapshot> {
      const bytes = takeSecretBytes(input.secret);
      try {
        const raw = await call("credential_replace", {
          credentialRef: input.ref,
          secret: Array.from(bytes),
          expectedVersion: input.expectedVersion,
        });
        return readCredential(raw);
      } finally {
        zeroize(bytes);
      }
    },
    async deleteCredential(input): Promise<CredentialDestruction> {
      const raw = await call("credential_delete", { credentialRef: input.ref });
      return readDestruction(raw);
    },
    async declareSandbox(input: { posture: HostSandboxPosture }): Promise<void> {
      await call("sandbox_declare", { posture: input.posture });
    },
    async allowNetwork(next: NetworkAllowance): Promise<void> {
      // 每一条通道**总是带上**，没开就是 `false`：条件展开的话线上会有
      // 两种形状，而 Rust 那边只写了一种。
      await call("network_allow", {
        model: next.model === true,
        web: next.web === true,
        mcp: next.mcp === true,
        loopback: next.loopback === true,
      });
    },
    async inspectCredential(input): Promise<CredentialSnapshot> {
      const raw = await call("credential_inspect", {
        credentialRef: input.ref,
        label: input.label,
      });
      return readCredential(raw);
    },
    async prepareModelNetwork(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle> {
      if (input.imageDownloadOf || input.maxResponseBytes !== undefined || input.channel === "model" && input.authScheme === "none") throw createPrologueError("HOST_CAPABILITY_MISSING", "This Tauri Host does not support bounded native model requests yet.");
      const raw = await call("model_network_prepare", {
        channel: input.channel,
        endpoint: input.endpoint,
        credentialRef: input.credentialRef,
        body: Array.from(input.body),
        timeoutMs: input.timeoutMs,
        authScheme: input.authScheme,
        method: input.method ?? "POST",
        extraHeaders: input.extraHeaders ?? {},
      });
      return readHandle(raw);
    },
    async executeModelNetwork(input): Promise<ModelNetworkExecuteOutcome> {
      return executeTauriModelNetwork(ipc, input);
    },
    async cancelModelNetwork(handle: ModelNetworkHandle): Promise<void> {
      await call("model_network_cancel", { handle });
    },
    async inspectModelNetwork(handle: ModelNetworkHandle): Promise<ModelNetworkInspect> {
      const raw = await call("model_network_inspect", { handle });
      if (typeof raw !== "object" || raw === null) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Host inspect payload was not an object.");
      }
      const status = (raw as { status?: unknown }).status;
      if (
        status !== "prepared" &&
        status !== "running" &&
        status !== "completed" &&
        status !== "failed" &&
        status !== "cancelled"
      ) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Host inspect status was invalid.");
      }
      const row = raw as {
        dispatched?: unknown;
        retryable?: unknown;
        retryAfterMs?: unknown;
      };
      /*
       * 三个字段都**只认真值**。Host 少给一个、给了个字符串，都落到
       * 「已经派出、不可重试」——一个说不清楚的回答不该被读成允许重发。
       */
      const retryAfterMs =
        typeof row.retryAfterMs === "number" && Number.isFinite(row.retryAfterMs) && row.retryAfterMs >= 0
          ? row.retryAfterMs
          : undefined;
      return {
        status,
        dispatched: row.dispatched !== false,
        retryable: row.retryable === true,
        retryAfterMs,
      };
    },
    /*
     * 派出权威全在**原生那侧**。
     *
     * 这里只是一层薄壳：栅栏和回执落在 Rust 的存储上，所以 WebView
     * 重载、进程重启都还在。壳自己不记任何东西——记了就是第二份真值。
     */
    async openDispatch(input): Promise<DispatchPermit> {
      const raw = await call("dispatch_open", {
        fingerprint: input.fingerprint,
        policyReceipt: input.policyReceipt,
        ttlMs: input.ttlMs,
      });
      const row = raw as { id?: unknown; fingerprint?: unknown; expiresAtMs?: unknown };
      if (typeof row.id !== "string" || typeof row.expiresAtMs !== "number") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Host dispatch permit was invalid.");
      }
      return { id: row.id, fingerprint: input.fingerprint, expiresAtMs: row.expiresAtMs };
    },
    async closeDispatch(input): Promise<DispatchReceipt> {
      return readDispatchReceipt(
        await call("dispatch_close", { permit: input.permit, ok: input.ok }),
        input.permit.fingerprint,
      );
    },
    async inspectDispatch(input): Promise<DispatchReceipt> {
      return readDispatchReceipt(
        await call("dispatch_inspect", { fingerprint: input.fingerprint }),
        input.fingerprint,
      );
    },
    async settleDispatch(input): Promise<DispatchReceipt> {
      return readDispatchReceipt(
        await call("dispatch_settle", { fingerprint: input.fingerprint, proof: input.proof }),
        input.fingerprint,
      );
    },
    async authorizeRoot(input): Promise<WorkspaceGrant> {
      const raw = await call("workspace_authorize", { path: input.path });
      return readGrant(raw);
    },
    async listDir(input) {
      const raw = await call("workspace_list", { rootRef: input.rootRef, path: input.path });
      return readEntries(raw);
    },
    async searchFiles(input) {
      const raw = await call("workspace_search", {
        rootRef: input.rootRef,
        query: input.query,
        path: input.path,
      });
      return readMatches(raw);
    },
    async startBackgroundCommand(request) {
      const raw = await call("workspace_start_background", {
        rootRef: request.rootRef,
        executable: request.executable,
        argv: [...request.argv],
        cwd: request.cwd,
        envAllowlist: [...request.envAllowlist],
        timeoutMs: request.timeoutMs,
        commandId: request.commandId ?? null,
      });
      if (typeof raw !== "object" || raw === null || typeof (raw as { commandId?: unknown }).commandId !== "string") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Background handle was invalid.");
      }
      return { commandId: (raw as { commandId: string }).commandId };
    },
    async readBackgroundOutput(input) {
      const raw = await call("workspace_read_background", {
        commandId: input.commandId,
        cursor: input.cursor ?? 0,
      });
      if (typeof raw !== "object" || raw === null) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Background output was invalid.");
      }
      return raw as BackgroundOutput;
    },
    async waitBackgroundCommand(commandId) {
      const raw = await call("workspace_wait_background", { commandId });
      return readCommandReceipt(raw);
    },
    async acquireLease(input) {
      const raw = await call("lease_acquire", {
        resource: input.resource,
        ttlMs: input.ttlMs,
      });
      return readLease(raw);
    },
    async waitLease(input) {
      /*
       * 等在原生那一侧：票、队首、复核都由 Rust 记。JS 只拿一个 `waitId`
       * 用来取消——取消是另一条命令，让原生那边的等待当场返回并撤票。
       * 取消和拿到撞车时（原生刚建出租约，取消才到），拿到的那份当场
       * 放开，不留一份没人要的租约。
       */
      const waitId = `wait-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const pending = call("lease_wait", {
        resource: input.resource,
        ttlMs: input.ttlMs,
        timeoutMs: input.timeoutMs,
        waitId,
      });
      const signal = input.signal;
      if (signal === undefined) {
        return readLease(await pending);
      }
      return new Promise<Lease>((resolve, reject) => {
        let settled = false;
        const onAbort = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          void call("lease_wait_cancel", { waitId }).catch(() => undefined);
          void pending.then(
            (raw) => call("lease_release", { leaseId: readLease(raw).id }).catch(() => undefined),
            () => undefined,
          );
          reject(createPrologueError("CANCELLED", `Waiting for "${input.resource}" was cancelled.`));
        };
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
        pending.then(
          (raw) => {
            if (settled) {
              return;
            }
            settled = true;
            signal.removeEventListener("abort", onAbort);
            try {
              resolve(readLease(raw));
            } catch (error) {
              reject(error);
            }
          },
          (error: unknown) => {
            if (settled) {
              return;
            }
            settled = true;
            signal.removeEventListener("abort", onAbort);
            reject(error);
          },
        );
      });
    },
    async renewLease(input) {
      const raw = await call("lease_renew", {
        leaseId: input.leaseId,
        ttlMs: input.ttlMs,
      });
      return readLease(raw);
    },
    async releaseLease(leaseId) {
      await call("lease_release", { leaseId });
    },
    async listLeases() {
      const raw = await call("lease_list", {});
      return readLeaseRecords(raw);
    },
    async openLog(input) {
      /*
       * **还没接。** 物理日志要几条 Rust 命令（打开、追加、按偏移读），
       * 而那几条要落到 Tauri 的应用数据目录里。接它是另一件事。
       *
       * 这里**明确报不可用**，不给一个写进内存、重启就没的假日志——
       * 那和「写下去了」在观感上一模一样，而恢复正是靠它。
       */
      void input;
      throw createPrologueError(
        "STORAGE_UNAVAILABLE",
        "This host does not have an append-only log wired yet.",
      );
    },
    async watchWorkspace(input) {
      /*
       * **还没接。**
       *
       * 监视要一条从 Rust 往 WebView 推事件的通道（Tauri 的事件系统），
       * 而 `call` 是一问一答的形状，推不回来。接它是另一件事。
       *
       * 这里**明确报不可用**，不是给一个永远不发事件的订阅——后者和
       * 「没人动过」在观感上一模一样。
       */
      void input;
      throw createPrologueError(
        "WORKSPACE_WATCH_UNAVAILABLE",
        "This host does not have a change-event channel wired yet.",
      );
    },
    async openInteractive(request) {
      const raw = await call("workspace_open_interactive", {
        rootRef: request.rootRef,
        executable: request.executable,
        argv: [...request.argv],
        cwd: request.cwd,
        envAllowlist: [...request.envAllowlist],
        commandId: request.commandId ?? null,
      });
      if (typeof raw !== "object" || raw === null || typeof (raw as { sessionId?: unknown }).sessionId !== "string") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Interactive handle was invalid.");
      }
      return { sessionId: (raw as { sessionId: string }).sessionId };
    },
    async writeInteractive(input) {
      await call("workspace_write_interactive", {
        sessionId: input.sessionId,
        text: input.text,
      });
    },
    async readInteractive(input) {
      const raw = await call("workspace_read_interactive", {
        sessionId: input.sessionId,
        cursor: input.cursor ?? 0,
      });
      if (typeof raw !== "object" || raw === null) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Interactive output was invalid.");
      }
      return raw as BackgroundOutput;
    },
    async closeInteractive(sessionId) {
      await call("workspace_close_interactive", { sessionId });
    },
    async cancelCommand(commandId) {
      const raw = await call("workspace_cancel_command", { commandId });
      return raw === true;
    },
    async listCheckpoints(input) {
      const raw = await call("workspace_list_checkpoints", {
        rootRef: input.rootRef,
        sessionId: input.sessionId ?? null,
      });
      if (!Array.isArray(raw)) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Checkpoint list was invalid.");
      }
      return raw as readonly CheckpointSummary[];
    },
    async previewRewind(input) {
      const raw = await call("workspace_preview_rewind", {
        rootRef: input.rootRef,
        checkpointId: input.checkpointId,
        sessionId: input.sessionId ?? null,
        includeContents: input.includeContents === true,
        maxBytes: input.maxBytes ?? null,
      });
      return readRewindPreview(raw);
    },
    async changePath(input) {
      // `to` **总是带上**，删除时是 `null`。按条件展开的话线上有两种
      // 形状，而 Rust 那边只写了一种；`Option<String>` 收 `null` 就是
      // `None`，所以统一带着最简单。
      // 归属**总是带上**，没有就是 `null`。删和移也要带：不带的话
      // 那个检查点谁也不属于，按 Session 列不到、回退也回不了它。
      const raw = await call("workspace_change_path", {
        rootRef: input.rootRef,
        path: input.path,
        to: input.to ?? null,
        sessionId: input.sessionId ?? null,
        runId: input.runId ?? null,
      });
      return readPathChangeReceipt(raw);
    },
    async applyPatch(proposal) {
      // 归属**总是带上**，没有时是 `null`。条件展开的话线上有两种
      // 形状，而 Rust 那边只写了一种。
      const raw = await call("workspace_apply_patch", {
        rootRef: proposal.rootRef,
        path: proposal.path,
        baseExists: proposal.baseExists,
        baseText: proposal.baseText,
        nextText: proposal.nextText,
        sessionId: proposal.sessionId ?? null,
        runId: proposal.runId ?? null,
      });
      return readPatchReceipt(raw);
    },
    async rewindToCheckpoint(input) {
      // 预览过就带上指纹复验；没预览过是 `null`，那时没有「预览时
      // 那一版」可比。Session 范围同样：没有就是 `null`。
      const raw = await call("workspace_rewind", {
        rootRef: input.rootRef,
        checkpointId: input.checkpointId,
        expectPreview: input.expectPreview ?? null,
        sessionId: input.sessionId ?? null,
      });
      if (typeof raw !== "object" || raw === null || !Array.isArray((raw as { restored?: unknown }).restored)) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind receipt was invalid.");
      }
      const restored = (raw as { restored: unknown[] }).restored;
      if (restored.some((one) => typeof one !== "string")) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind receipt was invalid.");
      }
      return { restored: restored as string[] };
    },
    async runCommand(request) {
      const raw = await call("workspace_run_command", {
        rootRef: request.rootRef,
        executable: request.executable,
        argv: [...request.argv],
        cwd: request.cwd,
        envAllowlist: [...request.envAllowlist],
        timeoutMs: request.timeoutMs,
        commandId: request.commandId ?? null,
        // 点名的声明跟着过线；Rust 侧再核绝对路径，报 `absent` 的它也不假装放开了什么。
        grants: request.grants ?? null,
      });
      return readCommandReceipt(raw);
    },
    async readFile(input) {
      // An absent maxBytes is dropped when serialised, and Rust reads it as None (the 64 KiB cap).
      const raw = await call("workspace_read", { rootRef: input.rootRef, path: input.path, maxBytes: input.maxBytes });
      return readFileResult(raw);
    },
    async readBytes(input) {
      const raw = await call("workspace_read_bytes", {
        rootRef: input.rootRef,
        path: input.path,
        offset: input.offset,
        length: input.length,
      });
      return readBytesResult(raw);
    },
  };
}

/**
 * 帧和 invoke 走两条 IPC。只等 invoke 会在排队的帧还没到时关掉解析器；
 * 只等 finished 会在原生还没返回时提前报成功。两边到齐且一致才返回。
 */
async function executeTauriModelNetwork(
  connect: () => Promise<TauriIpc>,
  input: Parameters<PrologueHost["executeModelNetwork"]>[0],
): Promise<ModelNetworkExecuteOutcome> {
  // 最后一道围栏在 JS 侧、过线前跑：先等异步复核，再在发起 IPC 的同一拍同步跑围栏（取消 / 撤权落在其前就一个字节不发）。
  // 原生侧重定向不回 JS 复核；SSRF / 地址硬边界仍由 Rust 逐跳强制。
  const fence = input.beforeDispatch === undefined ? undefined : await input.beforeDispatch();
  if (input.beforeDispatch !== undefined && typeof fence !== "function") throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch authorization did not return a fence.");
  const api = await connect();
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
      finish(Promise.reject(errorFromUnknown(invokeGate.error)));
      return;
    }
    if (markerGate.kind === "error") {
      settled = true;
      close();
      finish(Promise.reject(errorFromUnknown(markerGate.error)));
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

  const checked: unknown = fence?.(); // 同一拍：围栏过了才发起 IPC，中间没有 await。
  if (checked !== null && typeof checked === "object" && "then" in checked && typeof checked.then === "function") {
    void Promise.resolve(checked).catch(() => undefined);
    throw createPrologueError("HOST_RESPONSE_INVALID", "The final dispatch fence must complete synchronously.");
  }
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

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    const api = await ipc();
    return await api.invoke(`${PLUGIN}|${name}`, args);
  } catch (error) {
    throw errorFromUnknown(error);
  }
}

function optionalPreviewId(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    return value;
  }
  throw createPrologueError("HOST_RESPONSE_INVALID", `Rewind preview ${label} was invalid.`);
}

function optionalDigest(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    return value;
  }
  throw createPrologueError("HOST_RESPONSE_INVALID", `Rewind preview ${label} was invalid.`);
}

function readRewindContentsSide(raw: unknown, label: string): { exists: boolean; text: string } {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", `Rewind preview ${label} was invalid.`);
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.exists !== "boolean" || typeof value.text !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", `Rewind preview ${label} was invalid.`);
  }
  if (value.exists === false && value.text !== "") {
    throw createPrologueError("HOST_RESPONSE_INVALID", `Rewind preview ${label} was invalid.`);
  }
  return { exists: value.exists, text: value.text };
}

function readRewindPreviewFile(raw: unknown): RewindPreview["files"][number] {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind preview file was invalid.");
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.path !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind preview file was invalid.");
  }
  const file: RewindPreview["files"][number] = {
    path: value.path,
    current: optionalDigest(value.current, "current digest"),
    restored: optionalDigest(value.restored, "restored digest"),
  };
  if (value.contents === undefined || value.contents === null) {
    return file;
  }
  if (typeof value.contents !== "object") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind preview contents were invalid.");
  }
  const contents = value.contents as Record<string, unknown>;
  return {
    ...file,
    contents: {
      current: readRewindContentsSide(contents.current, "current contents"),
      restored: readRewindContentsSide(contents.restored, "restored contents"),
    },
  };
}

function readRewindPreview(raw: unknown): RewindPreview {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind preview was invalid.");
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.checkpointId !== "string" || typeof value.fingerprint !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind preview was invalid.");
  }
  if (!Array.isArray(value.files)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind preview was invalid.");
  }
  return {
    checkpointId: value.checkpointId,
    files: value.files.map((one) => readRewindPreviewFile(one)),
    fingerprint: value.fingerprint,
    sessionId: optionalPreviewId(value.sessionId, "sessionId"),
    runId: optionalPreviewId(value.runId, "runId"),
  };
}

function readHandshake(raw: unknown): HostHandshakeReceipt {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Handshake receipt was not an object.");
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.ownerSubjectId !== "string" || value.ownerSubjectId.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Handshake missing ownerSubjectId.");
  }
  if (typeof value.runtimeInstanceId !== "string" || value.runtimeInstanceId.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Handshake missing runtimeInstanceId.");
  }
  if (typeof value.hostInstanceId !== "string" || value.hostInstanceId.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Handshake missing hostInstanceId.");
  }
  let clockBaseline;
  try {
    clockBaseline = validateClockReading(value.clockBaseline);
  } catch {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Handshake clock baseline was invalid.");
  }
  return {
    ownerSubjectId: value.ownerSubjectId,
    runtimeInstanceId: value.runtimeInstanceId,
    hostInstanceId: value.hostInstanceId,
    manifest: readManifest(value.manifest),
    clockBaseline,
  };
}

function readManifest(raw: unknown): HostHandshakeReceipt["manifest"] {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Capability manifest was not an object.");
  }
  const value = raw as Record<string, unknown>;
  const protocol = value.protocol as { major?: unknown; minor?: unknown } | undefined;
  if (typeof protocol?.major !== "number" || typeof protocol.minor !== "number") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Capability manifest was invalid.");
  }
  // major 对不上就是对不上，不降级成「先用着」。minor 可以往前走：
  // 那正是 minor 的用处，Host 多报几个能力不该让老 App 起不来。
  if (protocol.major !== HOST_PROTOCOL_MAJOR) {
    throw createPrologueError(
      "HOST_PROTOCOL_MISMATCH",
      `This build speaks Host protocol ${HOST_PROTOCOL_MAJOR}.x; the Host speaks ${protocol.major}.${protocol.minor}.`,
    );
  }
  if (value.schemaVersion !== 1 || typeof value.hostInstanceId !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Capability manifest was invalid.");
  }
  const platform = value.platform;
  if (platform !== "macos" && platform !== "windows" && platform !== "linux" && platform !== "unknown") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host platform was invalid.");
  }
  return {
    schemaVersion: 1,
    protocol: { major: protocol.major, minor: protocol.minor },
    hostInstanceId: value.hostInstanceId,
    platform,
    capabilities: readCapabilityTable(value.capabilities),
    /*
     * 原生那侧走 reqwest（rustls，webpki 内置根）：默认跟系统 / 进程环境里的
     * 代理设置，不认操作系统信任库里加装的 CA。**照它真实的样子报**，
     * 而不是留空让上层猜。
     */
    enterpriseNetwork: { proxy: "system", trust: "bundled" },
    /*
     * **只有原生那边明说 `true` 才算 true。**
     *
     * 少一个字段、写错类型、老版本的原生壳——一律按 `false` 读。
     * 「关窗口还在跑」这句话说错的代价是单向的：说小了只是不能吹，
     * 说大了是让人关掉窗口去睡觉，而那件事根本没在跑。
     */
    detached: value.detached === true,
  };
}

/**
 * 能力表必须每一项都在。少报一项不等于「没有」——那是说不清，
 * 说不清就是 HOST_RESPONSE_INVALID，不能默默当成 absent 放过去。
 */
function readCapabilityTable(raw: unknown): HostCapabilityTable {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Capability table was not an object.");
  }
  const value = raw as Record<string, unknown>;
  const table: Partial<Record<HostCapability, HostCapabilityState>> = {};
  for (const capability of HOST_CAPABILITIES) {
    const state = value[capability];
    if (state !== "present" && state !== "absent" && state !== "unavailable" && state !== "undetermined") {
      throw createPrologueError(
        "HOST_RESPONSE_INVALID",
        `The Host did not report a usable state for capability "${capability}".`,
      );
    }
    table[capability] = state;
  }
  return table as HostCapabilityTable;
}

function readCredential(raw: unknown): CredentialSnapshot {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Credential snapshot was not an object.");
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.label !== "string" || !isCredentialState(value.state)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Credential snapshot was invalid.");
  }
  // Host 永远不该把明文送回来。真送了就是合同失败，不是「多了个字段」。
  if ("plaintext" in value || "secret" in value || "key" in value) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host returned credential secret material.");
  }
  // 版本缺了就是无效回执：没有版本就没法做 CAS 替换，而默认一个 0
  // 会让「我要换掉我刚读到的那一份」永远对不上。
  if (typeof value.version !== "number") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Credential snapshot had no version.");
  }
  return {
    ref: validateExactRef(value.ref, "credential"),
    label: value.label,
    state: value.state,
    version: value.version,
  };
}

function readDestruction(raw: unknown): CredentialDestruction {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Destruction receipt was not an object.");
  }
  const value = raw as Record<string, unknown>;
  /*
   * `destroyed` 必须是 Host 明说的 `true`。
   *
   * 「没报错就算毁了」不成立——那只能证明调用没抛，不能证明钥匙串里
   * 那份材料真的没了。
   */
  if (value.destroyed !== true) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host did not confirm the key material was destroyed.");
  }
  return { ref: validateExactRef(value.ref, "credential"), destroyed: true };
}

function isCredentialState(value: unknown): value is CredentialState {
  return (
    value === "ready" ||
    value === "missing" ||
    value === "reauth_required" ||
    value === "unavailable" ||
    value === "reconcile"
  );
}

function readGrant(raw: unknown): WorkspaceGrant {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Workspace grant was not an object.");
  }
  const value = raw as { ref?: unknown; displayName?: unknown };
  if (typeof value.displayName !== "string" || value.displayName.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Workspace grant displayName was invalid.");
  }
  return {
    ref: validateExactRef(value.ref, "authorized-root"),
    displayName: value.displayName,
  };
}

function readEntries(raw: unknown): { entries: { path: string; kind: "file" | "dir" }[] } {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Directory listing was not an object.");
  }
  const entries = (raw as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Directory listing was invalid.");
  }
  return {
    entries: entries.map((entry) => {
      if (typeof entry !== "object" || entry === null) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Directory entry was invalid.");
      }
      const path = (entry as { path?: unknown }).path;
      const kind = (entry as { kind?: unknown }).kind;
      if (typeof path !== "string" || (kind !== "file" && kind !== "dir")) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Directory entry was invalid.");
      }
      return { path, kind };
    }),
  };
}

function readMatches(raw: unknown): { matches: { path: string; line: number; text: string }[] } {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Search result was not an object.");
  }
  const matches = (raw as { matches?: unknown }).matches;
  if (!Array.isArray(matches)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Search result was invalid.");
  }
  return {
    matches: matches.map((match) => {
      if (typeof match !== "object" || match === null) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Search match was invalid.");
      }
      const path = (match as { path?: unknown }).path;
      const line = (match as { line?: unknown }).line;
      const text = (match as { text?: unknown }).text;
      if (typeof path !== "string" || typeof line !== "number" || typeof text !== "string") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Search match was invalid.");
      }
      return { path, line, text };
    }),
  };
}

function readFileResult(raw: unknown): { path: string; text: string; digest: string } {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "File read was not an object.");
  }
  const path = (raw as { path?: unknown }).path;
  const text = (raw as { text?: unknown }).text;
  const digest = (raw as { digest?: unknown }).digest;
  /*
   * 摘要**缺了就是无效响应**，不给一个空串糊过去。
   *
   * 一个空摘要会让上层的「还是不是刚才那一份」永远答「是」——
   * 那比没有这个字段更糟。
   */
  if (typeof path !== "string" || typeof text !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "File read was invalid.");
  }
  if (typeof digest !== "string" || digest.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "File read had no digest.");
  }
  return { path, text, digest };
}

function readHandle(raw: unknown): ModelNetworkHandle {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Network handle was not an object.");
  }
  const id = (raw as { id?: unknown }).id;
  if (typeof id !== "string" || id.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Network handle id was invalid.");
  }
  return { id };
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

function readPathChangeReceipt(raw: unknown): PathChangeReceipt {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Path change receipt was invalid.");
  }
  const held = raw as { path?: unknown; to?: unknown; checkpointId?: unknown };
  if (typeof held.path !== "string" || typeof held.checkpointId !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Path change receipt was invalid.");
  }
  return {
    path: held.path,
    to: typeof held.to === "string" ? held.to : undefined,
    checkpointId: held.checkpointId,
  };
}

function readPatchReceipt(raw: unknown): PatchReceipt {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Patch receipt was not an object.");
  }
  const value = raw as Record<string, unknown>;
  if (
    typeof value.path !== "string" ||
    typeof value.byteLength !== "number" ||
    typeof value.checkpointId !== "string"
  ) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Patch receipt was invalid.");
  }
  // 摘要缺了就是无效回执：一个空摘要会让「存到哪一版了」永远答得出来。
  if (typeof value.digest !== "string" || value.digest.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Patch receipt had no digest.");
  }
  return {
    path: value.path,
    byteLength: value.byteLength,
    checkpointId: value.checkpointId,
    digest: value.digest,
  };
}

function readCommandReceipt(raw: unknown): CommandReceipt {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Command receipt was not an object.");
  }
  const value = raw as Record<string, unknown>;
  if (
    typeof value.stdout !== "string" ||
    typeof value.stderr !== "string" ||
    typeof value.truncated !== "boolean" ||
    typeof value.timedOut !== "boolean"
  ) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Command receipt was invalid.");
  }
  if (typeof value.cancelled !== "boolean") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Command receipt was invalid.");
  }
  return {
    exitCode: typeof value.exitCode === "number" ? value.exitCode : undefined,
    stdout: value.stdout,
    stderr: value.stderr,
    truncated: value.truncated,
    timedOut: value.timedOut,
    cancelled: value.cancelled,
  };
}

function readLease(raw: unknown): Lease {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host lease was not an object.");
  }
  const id = (raw as { id?: unknown }).id;
  const resource = (raw as { resource?: unknown }).resource;
  const holder = (raw as { holder?: unknown }).holder;
  const expiresAtMs = (raw as { expiresAtMs?: unknown }).expiresAtMs;
  if (typeof id !== "string" || id.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host lease id was invalid.");
  }
  if (typeof resource !== "string" || resource.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host lease resource was invalid.");
  }
  if (typeof holder !== "string" || holder.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host lease holder was invalid.");
  }
  if (typeof expiresAtMs !== "number" || !Number.isFinite(expiresAtMs)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host lease expiry was invalid.");
  }
  return { id, resource, holder, expiresAtMs };
}

function readLeaseRecords(raw: unknown): readonly LeaseRecord[] {
  if (!Array.isArray(raw)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host lease list was not an array.");
  }
  return Object.freeze(
    raw.map((item) => {
      const lease = readLease(item);
      const expired = (item as { expired?: unknown }).expired;
      if (typeof expired !== "boolean") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Host lease record was invalid.");
      }
      return { ...lease, expired };
    }),
  );
}

/**
 * 读一份派出回执。**三态之外的答案不接**——一个说不清楚的回答被读成
 * 「没派出」就等于允许自动重做，那是这一册明确禁的。
 */
function readDispatchReceipt(raw: unknown, fingerprint: string): DispatchReceipt {
  const row = raw as { state?: unknown; receiptId?: unknown; ok?: unknown };
  if (row.state !== "not-dispatched" && row.state !== "dispatched" && row.state !== "unknown") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host dispatch state was invalid.");
  }
  return {
    fingerprint,
    state: row.state,
    receiptId: typeof row.receiptId === "string" ? row.receiptId : undefined,
    ok: typeof row.ok === "boolean" ? row.ok : undefined,
  };
}

/**
 * 核一次按字节读的回执。
 *
 * 字节走 IPC 会变成数字数组——**这里就把它收回 `Uint8Array`**，不让
 * 一个 `number[]` 顺着流到下游。形状不对就失败：一份读错的字节没法
 * 被下游发现。
 */
function readBytesResult(raw: unknown): {
  bytes: Uint8Array;
  totalBytes: number;
  digest: string;
  mediaType: string | undefined;
} {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host byte-read payload was not an object.");
  }
  const row = raw as {
    bytes?: unknown;
    totalBytes?: unknown;
    digest?: unknown;
    mediaType?: unknown;
  };
  if (!Array.isArray(row.bytes) || typeof row.totalBytes !== "number" || typeof row.digest !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host byte-read payload was malformed.");
  }
  return {
    bytes: new Uint8Array(row.bytes as readonly number[]),
    totalBytes: row.totalBytes,
    digest: row.digest,
    // 认不出就是 `undefined`，**不猜**。
    mediaType: typeof row.mediaType === "string" ? row.mediaType : undefined,
  };
}
