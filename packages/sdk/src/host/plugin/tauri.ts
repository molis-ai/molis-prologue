import { fileByteLimit, validateTextWindow, type WorkspaceTextFile, type WorkspaceTextRequest } from "../core/workspace-text.js";
import {
  encodeBase64,
  createPrologueError,
  decodeBase64,
  takeSecretBytes,
  validateClockReading,
  validateExactRef,
  zeroize,
  type ClockReading,
} from "../../kernel/core/index.js";
import {
  checkedAnswerFields,
  logPolicy,
  commandDurationMs,
  HOST_CAPABILITIES,
  HOST_PROTOCOL_MAJOR,
  normalizeSandboxGrants,
} from "../core/index.js";
import type { HostIntake, IntakeReceipt, NetworkAllowance } from "../core/index.js";
import { progressSink } from "../core/index.js";
import { normalizeRelativePath } from "../core/workspace-path.js";
import { TauriStorage } from "./tauri-storage.js";
import { call, ipc } from "./tauri-ipc.js";
import { createTauriModelDispatch } from "./tauri-model-network.js";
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
  DispatchPermit,
  DispatchReceipt,
  EnterpriseNetworkDeclaration,
  ModelAnswer,
  ModelNetworkHandle,
  ModelNetworkInspect,
  ModelNetworkPrepareInput,
  PrologueHost,
  WorkspaceGrant,
} from "../core/index.js";

export function createTauriHost(): PrologueHost {
  const host: PrologueHost = {
    storage: new TauriStorage(call),
    async handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt> {
      const raw = await call("handshake", { app: input.app });
      const receipt = readHandshake(raw);
      if (receipt.manifest.capabilities["resource.intake"] === "present") Object.assign(host, { intake: nativeIntake() });
      else Reflect.deleteProperty(host, "intake");
      return receipt;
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
      const payload = Array.from(bytes);
      try {
        // An older host requires secret. Omitting it for a temporary write
        // makes the call fail closed even if the host ignores unknown fields.
        const raw = await call("credential_write", {
          label: input.label,
          secret: input.temporary ? undefined : payload,
          temporarySecret: input.temporary ? payload : undefined,
        });
        return readCredential(raw);
      } finally {
        payload.fill(0);
        zeroize(bytes);
      }
    },
    async replaceCredential(input): Promise<CredentialSnapshot> {
      const bytes = takeSecretBytes(input.secret);
      const payload = Array.from(bytes);
      try {
        const raw = await call("credential_replace", {
          credentialRef: input.ref,
          secret: payload,
          expectedVersion: input.expectedVersion,
        });
        return readCredential(raw);
      } finally {
        payload.fill(0);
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
        hook: next.hook === true,
        loopback: next.loopback === true,
      });
    },
    async listCredentials(): Promise<readonly CredentialSnapshot[]> {
      const raw = await call("credential_list", {});
      if (!Array.isArray(raw)) throw createPrologueError("HOST_RESPONSE_INVALID", "Host credential list was invalid.");
      return raw.map(readCredential);
    },
    async inspectCredential(input): Promise<CredentialSnapshot> {
      const raw = await call("credential_inspect", {
        credentialRef: input.ref,
        label: input.label,
      });
      return readCredential(raw);
    },
    async prepareModelNetwork(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle> {
      if (input.attachments?.length && !host.intake) {
        throw createPrologueError("HOST_CAPABILITY_MISSING", "Native attachments require a Host advertising intake.");
      }
      // 一份结构过线，和 Rust 的 `ModelNetworkPrepareRequest` 一一对应。没给的字段 JSON 里就没有，Rust 读成 `None`。
      const { addressPolicy } = input;
      const request = {
        channel: input.channel,
        endpoint: input.endpoint,
        credentialRef: input.credentialRef,
        method: input.method ?? "POST",
        // **base64**：这条 IPC 是 JSON 的，数字数组是字节数的四倍多。
        ...(input.attachments?.length && { attachments: input.attachments.map(({ stageId, placeholder }) => ({ stageId, placeholder })) }),
        body: encodeBase64(input.body),
        timeoutMs: input.timeoutMs,
        connectTimeoutMs: input.connectTimeoutMs,
        idleTimeoutMs: input.idleTimeoutMs,
        ...(input.answerFields && { answerFields: checkedAnswerFields(input.answerFields) }),
        authScheme: input.authScheme,
        extraHeaders: input.extraHeaders ?? {},
        maxResponseBytes: input.maxResponseBytes,
        imageDownloadOf: input.imageDownloadOf,
        ...(addressPolicy === undefined ? {} : { addressPolicy: { ...addressPolicy } }),
      };
      const raw = await call("model_network_prepare", { request });
      const handle = readHandle(raw);
      if (addressPolicy !== undefined &&
          !(typeof raw === "object" && raw !== null && "addressPolicyApplied" in raw && raw.addressPolicyApplied === true)) {
        // Earlier native shells accept unknown request fields. Discard that permit before returning to the caller.
        await call("model_network_cancel", { handle });
        throw createPrologueError("HOST_CAPABILITY_MISSING", "The native Host could not confirm this request’s address policy.");
      }
      return handle;
    },
    ...createTauriModelDispatch(ipc),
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
        unanswered?: unknown;
        idleTimedOut?: unknown;
        answer?: unknown;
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
        ...(row.unanswered === true ? { unanswered: true as const } : {}),
        ...(row.idleTimedOut === true ? { idleTimedOut: true as const } : {}),
        ...(row.answer === undefined || row.answer === null ? {} : { answer: readNativeAnswer(row.answer) }),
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
      if (typeof raw !== "object" || raw === null) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Host dispatch permit was invalid.");
      }
      const row = raw as { id?: unknown; fingerprint?: unknown; expiresAtMs?: unknown };
      if (typeof row.id !== "string" || typeof row.expiresAtMs !== "number" || !Number.isFinite(row.expiresAtMs)) {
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
      const raw = await call("workspace_authorize", { path: input.path, id: input.id ?? null });
      return readGrant(raw);
    },
    async listDir(input) {
      const raw = await call("workspace_list", { rootRef: input.rootRef, path: input.path });
      return readEntries(raw);
    },
    async startBackgroundCommand(request) {
      if (request.checkout !== undefined) {
        throw createPrologueError("COMMAND_DENIED", "Checkout scopes are only available to foreground commands.");
      }
      const raw = await call("workspace_start_background", {
        rootRef: request.rootRef,
        executable: request.executable,
        argv: [...request.argv],
        cwd: request.cwd,
        envAllowlist: [...request.envAllowlist],
        envWithoutUserinfo: [...(request.envWithoutUserinfo ?? [])],
        stdin: request.stdin ?? null,
        timeoutMs: commandDurationMs(request.timeoutMs),
        commandId: request.commandId ?? null,
        grants: request.grants === undefined ? null : normalizeSandboxGrants(request.grants),
        escalate: request.escalate === true,
      });
      if (typeof raw !== "object" || raw === null || typeof (raw as { commandId?: unknown }).commandId !== "string") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Background handle was invalid.");
      }
      return { commandId: (raw as { commandId: string }).commandId };
    },
    async readBackgroundOutput(input) {
      const raw = await call("workspace_read_background", {
        commandId: input.commandId,
        cursor: wireCursor(input.cursor),
        stderrCursor: input.stderrCursor === undefined ? null : wireCursor(input.stderrCursor),
      });
      return readBackgroundOutput(raw, "Background");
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
      const signal = input.signal;
      if (signal?.aborted === true) {
        throw createPrologueError("CANCELLED", `Waiting for "${input.resource}" was cancelled.`);
      }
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
    async openLog({ name, maxRecordBytes }) {
      const check = logPolicy({ name, ...(maxRecordBytes !== undefined && { maxRecordBytes }) });
      const end = await call("log_open", { name });
      const invalid = () => createPrologueError("HOST_RESPONSE_INVALID", "Invalid native log receipt.");
      if (typeof end !== "number" || !Number.isSafeInteger(end) || end < 0) throw invalid();
      let closed = false;
      let writes = Promise.resolve();
      const ready = () => { if (closed) throw createPrologueError("STORAGE_UNAVAILABLE", "That log handle is closed."); };
      return {
        name, end,
        async append(bytes) {
          ready();
          check(bytes);
          const size = bytes.length;
          const body = encodeBase64(bytes);
          const next = writes.then(async () => {
            const raw = await call("log_append", { name, body, maxRecordBytes }) as { at: number; end: number };
            if (!Number.isSafeInteger(raw?.at) || raw.at < 0 || raw.end !== raw.at + size + 1) throw invalid();
            return { at: raw.at, end: raw.end };
          });
          writes = next.then(() => undefined, () => undefined);
          return next;
        },
        async read({ at, maxBytes }) {
          ready();
          if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(maxBytes) || maxBytes < 0)
            throw createPrologueError("STORAGE_KEY_INVALID", "Invalid log position or window.");
          const raw = await call("log_read", { name, at, maxBytes }) as { bytes: string; next: number; more: boolean; partialTail: boolean };
          if (typeof raw?.bytes !== "string" || typeof raw.more !== "boolean" || typeof raw.partialTail !== "boolean") throw invalid();
          const bytes = decodeBase64(raw.bytes);
          if (bytes.length > maxBytes || raw.next !== at + bytes.length || (bytes.length && bytes.at(-1) !== 10)) throw invalid();
          return { bytes, next: raw.next, partialTail: raw.partialTail, more: raw.more };
        },
        async close() { closed = true; await writes; },
      };
    },
    async watchWorkspace({ rootRef, onChange }) {
      const channel = new (await ipc()).Channel();
      let closed = false;
      channel.onmessage = message => {
        if (closed || !message || typeof message !== "object") return;
        const { path, kind, coalesced } = message as Record<string, unknown>;
        if (typeof path !== "string" || path === "." || (kind !== "changed" && kind !== "removed" && kind !== "added") ||
            typeof coalesced !== "number" || !Number.isSafeInteger(coalesced) || coalesced < 0) return;
        try {
          if (normalizeRelativePath(path, "read") !== path) return;
        } catch { return; }
        onChange({ path, kind, coalesced });
      };
      let watchId: unknown;
      try {
        watchId = await call("workspace_watch", { rootRef, onChange: channel });
        if (typeof watchId !== "string" || !watchId) throw createPrologueError("HOST_RESPONSE_INVALID", "Expected a workspace subscription.");
      } catch (error) {
        closed = true;
        channel.onmessage = () => {};
        throw error;
      }
      let closing: Promise<void> | undefined;
      return {
        close() {
          closed = true;
          channel.onmessage = () => {};
          return closing ??= call("workspace_unwatch", { watchId }).then(() => {}, error => { closing = undefined; throw error; });
        },
      };
    },
    async openInteractive(request) {
      if (request.checkout !== undefined) {
        throw createPrologueError("COMMAND_DENIED", "Checkout scopes are only available to foreground commands.");
      }
      if (request.program !== undefined) {
        throw createPrologueError("HOST_CAPABILITY_MISSING", "This Host starts a program only with a command's own environment, network and folders.");
      }
      const raw = await call("workspace_open_interactive", {
        temporaryDirectory: request.rootRef === null,
        rootRef: request.rootRef,
        executable: request.executable,
        argv: [...request.argv],
        cwd: request.cwd,
        envAllowlist: [...request.envAllowlist],
        envWithoutUserinfo: [...(request.envWithoutUserinfo ?? [])],
        commandId: request.commandId ?? null,
        grants: request.grants === undefined ? null : normalizeSandboxGrants(request.grants),
        escalate: request.escalate === true,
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
        cursor: wireCursor(input.cursor),
        stderrCursor: input.stderrCursor === undefined ? null : wireCursor(input.stderrCursor),
        // 原生那侧等：有新输出、进程结束、关掉或到点就回。不给就立刻回。
        waitMs: input.waitMs === undefined || !(input.waitMs > 0) ? null : Math.min(Math.floor(input.waitMs), Number.MAX_SAFE_INTEGER),
      });
      return readBackgroundOutput(raw, "Interactive");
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
      return readCheckpointSummaries(raw);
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
    async runCommand(request, onProgress) {
      const channel = onProgress && new (await ipc()).Channel();
      if (channel && onProgress) channel.onmessage = progressSink(onProgress);
      try {
        const raw = await call("workspace_run_command", {
          onProgress: channel ?? null,
          rootRef: request.rootRef,
          executable: request.executable,
          argv: [...request.argv],
          cwd: request.cwd,
          envAllowlist: [...request.envAllowlist],
          envWithoutUserinfo: [...(request.envWithoutUserinfo ?? [])],
          stdin: request.stdin ?? null,
          timeoutMs: commandDurationMs(request.timeoutMs),
          commandId: request.commandId ?? null,
          // 点名的声明跟着过线；先经同套正规化核验，Rust 侧再核，报 `absent` 的它也不假装放开了什么。
          grants: request.grants === undefined ? null : normalizeSandboxGrants(request.grants),
          escalate: request.escalate === true,
          checkout: request.checkout ?? null,
        });
        return readCommandReceipt(raw);
      } finally {
        if (channel) channel.onmessage = () => {};
      }
    },
    async readFile(input) {
      const lines = input.lines && { ...input.lines };
      if (lines) validateTextWindow(lines);
      const previewBytes = lines ? undefined : fileByteLimit(input.previewBytes);
      const raw = await call("workspace_read", {
        rootRef: input.rootRef, path: input.path, maxBytes: fileByteLimit(input.maxBytes), lines, previewBytes,
      });
      return readFileResult(raw, { ...(lines && { lines }), ...(previewBytes !== undefined && { previewBytes }) });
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
  return host;
}

function nativeIntake(): HostIntake {
  const invalid = () => createPrologueError("HOST_RESPONSE_INVALID", "Invalid native intake receipt.");
  function receipt(raw: unknown): IntakeReceipt {
    const row = raw as IntakeReceipt;
    if (!Number.isSafeInteger(row?.byteLength) || row.byteLength < 0 ||
        typeof row.digest !== "string" || !/^[a-f0-9]{64}$/.test(row.digest) || typeof row.mediaType !== "string") throw invalid();
    return { byteLength: row.byteLength, digest: row.digest, mediaType: row.mediaType };
  }
  return {
    async open({ rootRef, path, maxBytes }) {
      if (maxBytes !== Infinity && (!Number.isSafeInteger(maxBytes) || maxBytes < 0)) throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", "Invalid file size limit.");
      const raw = await call("intake_open", { rootRef, path, maxBytes: maxBytes === Infinity ? null : maxBytes });
      return { ...receipt(raw), ref: validateExactRef((raw as { ref: unknown }).ref, "intake-source") };
    },
    async stage({ source, stageId }) { return receipt(await call("intake_stage", { source, stageId })); },
    async publish({ stageIds }) { await call("intake_publish", { stageIds }); },
    async discard({ stageIds, sources }) { await call("intake_discard", { stageIds, sources }); },
    async destroy({ stageIds, sources }) {
      const raw = await call("intake_destroy", { stageIds, sources }) as { destroyed: string[] };
      if (!Array.isArray(raw?.destroyed) || !raw.destroyed.every(id => typeof id === "string" && stageIds.includes(id))) throw invalid();
      return { destroyed: raw.destroyed };
    },
    async read({ stageId, offset, length }) {
      const raw = await call("intake_read", { stageId, offset, length }) as { bytes: string; done: boolean };
      if (typeof raw?.bytes !== "string" || typeof raw.done !== "boolean") throw invalid();
      const bytes = decodeBase64(raw.bytes);
      if (bytes.length > length) throw invalid();
      return { bytes, done: raw.done };
    },
    async holdBytes({ stageId, bytes }) {
      return receipt(await call("intake_hold", { stageId, body: encodeBase64(bytes) }));
    },
  };
}

/** 游标是非负整数（Rust 收 `usize`）：不是的按 0 读，和 Node Host 同一条。 */
function wireCursor(cursor: number | undefined): number {
  return cursor === undefined || !Number.isFinite(cursor) ? 0 : Math.min(Math.max(0, Math.floor(cursor)), Number.MAX_SAFE_INTEGER);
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

function rewindLengths(input: unknown): NonNullable<RewindPreview["files"][number]["byteLengths"]> {
  const size = (value: unknown) => {
    if (value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) return value;
    throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind file length was invalid.");
  };
  const row = input as { current?: unknown; restored?: unknown } | null;
  return { current: size(row?.current), restored: size(row?.restored) };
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
    ...(value.byteLengths != null && { byteLengths: rewindLengths(value.byteLengths) }),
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
  const enterpriseNetwork = readEnterpriseNetwork(value.enterpriseNetwork);
  return {
    schemaVersion: 1,
    protocol: { major: protocol.major, minor: protocol.minor },
    hostInstanceId: value.hostInstanceId,
    platform,
    ...(value.commandEscalation === true && { commandEscalation: true }),
    capabilities: readCapabilityTable(value.capabilities),
    // 原生那侧自己报出网怎么走、信谁（它最清楚）。读不出来就没有，不替它猜。
    ...(enterpriseNetwork === undefined ? {} : { enterpriseNetwork }),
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

function readEnterpriseNetwork(raw: unknown): EnterpriseNetworkDeclaration | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { proxy, trust } = raw as { proxy?: unknown; trust?: unknown };
  if (proxy !== "none" && proxy !== "configured" && proxy !== "system") return undefined;
  if (trust !== "bundled" && trust !== "bundled+extra" && trust !== "system") return undefined;
  return { proxy, trust };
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
  const value = raw as { ref?: unknown; displayName?: unknown; durableKey?: unknown; leaseKey?: unknown };
  if (typeof value.displayName !== "string" || value.displayName.length < 1) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Workspace grant displayName was invalid.");
  }
  if (value.leaseKey !== undefined && (typeof value.leaseKey !== "string" || value.leaseKey.length < 1)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Workspace grant leaseKey was invalid.");
  }
  const durableKey =
    typeof value.durableKey === "string" && value.durableKey.length > 0 ? value.durableKey : undefined;
  return {
    ref: validateExactRef(value.ref, "authorized-root"),
    displayName: value.displayName,
    ...(durableKey === undefined ? {} : { durableKey }),
    ...(value.leaseKey === undefined ? {} : { leaseKey: value.leaseKey }),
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

function readFileResult(raw: unknown, request: Pick<WorkspaceTextRequest, "lines" | "previewBytes">): WorkspaceTextFile {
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
  const range = (raw as { range?: unknown }).range;
  return { path, text, digest, ...(range === undefined ? {} : { range: readTextRange(range, request, text) }) };
}

function readTextRange(raw: unknown, request: Pick<WorkspaceTextRequest, "lines" | "previewBytes">, text: string): NonNullable<WorkspaceTextFile["range"]> {
  const invalid = () => createPrologueError("HOST_RESPONSE_INVALID", "File read reported an invalid window.");
  if (typeof raw !== "object" || raw === null) throw invalid();
  const { firstLine, lastLine, totalLines, truncated, partialFirstLine } = raw as Record<string, unknown>;
  if (typeof firstLine !== "number" || typeof lastLine !== "number" || typeof totalLines !== "number" ||
      !Number.isSafeInteger(firstLine) || !Number.isSafeInteger(lastLine) || !Number.isSafeInteger(totalLines) ||
      firstLine < 1 || lastLine < firstLine - 1 || totalLines < 0 || typeof truncated !== "boolean") throw invalid();
  const window = request.lines;
  if (window) {
    const skip = window.skip ?? 0;
    const start = window.from === "head" ? skip : Math.max(0, totalLines - skip - window.take);
    const count = Math.max(0, Math.min(totalLines - skip, window.take));
    if (firstLine !== start + 1 || lastLine !== start + count || truncated !== (count < totalLines)) throw invalid();
  } else if (request.previewBytes === undefined || !truncated || firstLine !== 1 || lastLine > totalLines) throw invalid();
  if (partialFirstLine !== undefined &&
      (partialFirstLine !== true || window || totalLines < 1 || lastLine !== Number(text.length > 0) || text.includes("\n"))) throw invalid();
  return { firstLine, lastLine, totalLines, truncated,
    ...(partialFirstLine === true && { partialFirstLine: true as const }) };
}

/** Only what the contract names; anything else in it means the native side is not the one this shell knows. */
function readNativeAnswer(raw: unknown): ModelAnswer {
  const { status, headers, rejection } = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const holds = (value: unknown, one: (field: unknown) => boolean): value is Record<string, never> =>
    typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every(one);
  if (!Number.isInteger(status) || !holds(headers, field => typeof field === "string") ||
      !holds(rejection, field => ["string", "number", "boolean"].includes(typeof field))) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "The Host's reading of a model answer was invalid.");
  }
  return { status: status as number, headers, rejection };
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
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host dispatch state was invalid.");
  }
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

function readBackgroundOutput(raw: unknown, label: "Background" | "Interactive"): BackgroundOutput {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", `${label} output was invalid.`);
  }
  const row = raw as {
    stdout?: unknown;
    stderr?: unknown;
    cursor?: unknown;
    stderrCursor?: unknown;
    done?: unknown;
    exitCode?: unknown;
    truncated?: unknown;
    droppedBytes?: unknown;
    stderrDroppedBytes?: unknown;
  };
  if (
    typeof row.stdout !== "string" ||
    typeof row.stderr !== "string" ||
    typeof row.cursor !== "number" ||
    !Number.isSafeInteger(row.cursor) ||
    row.cursor < 0 ||
    typeof row.stderrCursor !== "number" ||
    !Number.isSafeInteger(row.stderrCursor) ||
    row.stderrCursor < 0 ||
    typeof row.done !== "boolean" ||
    typeof row.truncated !== "boolean"
  ) {
    throw createPrologueError("HOST_RESPONSE_INVALID", `${label} output was invalid.`);
  }
  if (row.exitCode !== undefined && row.exitCode !== null && (typeof row.exitCode !== "number" || !Number.isFinite(row.exitCode))) {
    throw createPrologueError("HOST_RESPONSE_INVALID", `${label} output exitCode was invalid.`);
  }
  if (
    row.droppedBytes !== undefined &&
    row.droppedBytes !== null &&
    (typeof row.droppedBytes !== "number" || !Number.isFinite(row.droppedBytes) || row.droppedBytes < 0)
  ) {
    throw createPrologueError("HOST_RESPONSE_INVALID", `${label} output droppedBytes was invalid.`);
  }
  if (
    row.stderrDroppedBytes !== undefined &&
    row.stderrDroppedBytes !== null &&
    (typeof row.stderrDroppedBytes !== "number" || !Number.isFinite(row.stderrDroppedBytes) || row.stderrDroppedBytes < 0)
  ) {
    throw createPrologueError("HOST_RESPONSE_INVALID", `${label} output stderrDroppedBytes was invalid.`);
  }
  return {
    stdout: row.stdout,
    stderr: row.stderr,
    cursor: row.cursor,
    stderrCursor: row.stderrCursor,
    done: row.done,
    exitCode: typeof row.exitCode === "number" ? row.exitCode : undefined,
    truncated: row.truncated,
    ...(typeof row.droppedBytes === "number" ? { droppedBytes: row.droppedBytes } : {}),
    ...(typeof row.stderrDroppedBytes === "number" ? { stderrDroppedBytes: row.stderrDroppedBytes } : {}),
  };
}

function readCheckpointSummaries(raw: unknown): readonly CheckpointSummary[] {
  if (!Array.isArray(raw)) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Checkpoint list was invalid.");
  }
  return raw.map((item) => {
    if (typeof item !== "object" || item === null) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Checkpoint summary was invalid.");
    }
    const row = item as {
      checkpointId?: unknown;
      sessionId?: unknown;
      runId?: unknown;
      paths?: unknown;
      takenAtMs?: unknown;
    };
    if (
      typeof row.checkpointId !== "string" ||
      row.checkpointId.length < 1 ||
      !Array.isArray(row.paths) ||
      !row.paths.every((one) => typeof one === "string") ||
      typeof row.takenAtMs !== "number" ||
      !Number.isFinite(row.takenAtMs)
    ) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Checkpoint summary was invalid.");
    }
    if (row.sessionId !== undefined && row.sessionId !== null && typeof row.sessionId !== "string") {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Checkpoint summary sessionId was invalid.");
    }
    if (row.runId !== undefined && row.runId !== null && typeof row.runId !== "string") {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Checkpoint summary runId was invalid.");
    }
    return {
      checkpointId: row.checkpointId,
      sessionId: typeof row.sessionId === "string" ? row.sessionId : undefined,
      runId: typeof row.runId === "string" ? row.runId : undefined,
      paths: row.paths as readonly string[],
      takenAtMs: row.takenAtMs,
    };
  });
}

/**
 * 核一次按字节读的回执。
 *
 * 字节走 **base64** 过线（数字数组是字节数的四倍多），**这里就把它收回 `Uint8Array`**。
 * 形状不对就失败：一份读错的字节没法被下游发现。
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
  if (typeof row.bytes !== "string" || typeof row.totalBytes !== "number" || typeof row.digest !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host byte-read payload was malformed.");
  }
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(row.bytes);
  } catch {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host byte-read payload was malformed.");
  }
  return {
    bytes,
    totalBytes: row.totalBytes,
    digest: row.digest,
    // 认不出就是 `undefined`，**不猜**。
    mediaType: typeof row.mediaType === "string" ? row.mediaType : undefined,
  };
}
