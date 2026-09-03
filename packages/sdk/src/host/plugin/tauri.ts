import {
  createPrologueError,
  errorFromUnknown,
  takeSecretBytes,
  validateClockReading,
  validateExactRef,
  zeroize,
  type ClockReading,
} from "../../kernel/core/index.js";
import { HOST_CAPABILITIES, HOST_PROTOCOL_MAJOR } from "../core/index.js";
import type { NetworkAllowance } from "../core/index.js";
import { TauriStorage } from "./tauri-storage.js";
import type {
  CommandReceipt,
  PatchReceipt,
  CredentialSnapshot,
  CredentialState,
  HostCapability,
  HostCapabilityState,
  HostCapabilityTable,
  HostHandshakeReceipt,
  HostHandshakeRequest,
  ModelNetworkExecuteOutcome,
  ModelNetworkHandle,
  ModelNetworkInspect,
  ModelNetworkPrepareInput,
  PrologueHost,
  WorkspaceGrant,
} from "../core/index.js";

const PLUGIN = "plugin:prologue-host-tauri";

interface TauriIpc {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  Channel: new () => { onmessage: ((message: string) => void) | null };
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
    async allowNetwork(next: NetworkAllowance): Promise<void> {
      await call("network_allow", {
        model: next.model === true,
        web: next.web === true,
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
      const raw = await call("model_network_prepare", {
        channel: input.channel,
        endpoint: input.endpoint,
        credentialRef: input.credentialRef,
        body: Array.from(input.body),
        timeoutMs: input.timeoutMs,
        authScheme: input.authScheme,
        extraHeaders: input.extraHeaders ?? {},
      });
      return readHandle(raw);
    },
    async executeModelNetwork(input): Promise<ModelNetworkExecuteOutcome> {
      const api = await ipc();
      const onFrame = new api.Channel();
      onFrame.onmessage = input.onFrame;
      const raw = await api.invoke(`${PLUGIN}|model_network_execute`, {
        handle: input.handle,
        onFrame,
      });
      if (raw === "completed" || raw === "cancelled") {
        return raw;
      }
      throw createPrologueError("HOST_RESPONSE_INVALID", "Host returned an unknown execute outcome.");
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
      return { status };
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
    async applyPatch(proposal) {
      const raw = await call("workspace_apply_patch", {
        rootRef: proposal.rootRef,
        path: proposal.path,
        baseText: proposal.baseText,
        nextText: proposal.nextText,
      });
      return readPatchReceipt(raw);
    },
    async rewindToCheckpoint(input) {
      const raw = await call("workspace_rewind", {
        rootRef: input.rootRef,
        checkpointId: input.checkpointId,
      });
      if (typeof raw !== "object" || raw === null || !Array.isArray((raw as { restored?: unknown }).restored)) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Rewind receipt was invalid.");
      }
      return { restored: (raw as { restored: string[] }).restored };
    },
    async runCommand(request) {
      const raw = await call("workspace_run_command", {
        rootRef: request.rootRef,
        executable: request.executable,
        argv: [...request.argv],
        cwd: request.cwd,
        envAllowlist: [...request.envAllowlist],
        timeoutMs: request.timeoutMs,
      });
      return readCommandReceipt(raw);
    },
    async readFile(input) {
      const raw = await call("workspace_read", { rootRef: input.rootRef, path: input.path });
      return readFileResult(raw);
    },
  };
}

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    const api = await ipc();
    return await api.invoke(`${PLUGIN}|${name}`, args);
  } catch (error) {
    throw errorFromUnknown(error);
  }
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
  return {
    ref: validateExactRef(value.ref, "credential"),
    label: value.label,
    state: value.state,
  };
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
  return {
    exitCode: typeof value.exitCode === "number" ? value.exitCode : undefined,
    stdout: value.stdout,
    stderr: value.stderr,
    truncated: value.truncated,
    timedOut: value.timedOut,
  };
}
