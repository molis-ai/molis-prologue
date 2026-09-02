import {
  createPrologueError,
  errorFromUnknown,
  takeSecretBytes,
  validateClockReading,
  validateExactRef,
  zeroize,
} from "../../kernel/core/index.js";
import type {
  CredentialSnapshot,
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
    async handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt> {
      const raw = await call("handshake", { app: input.app });
      return readHandshake(raw);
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
    async prepareModelNetwork(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle> {
      const raw = await call("model_network_prepare", {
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
  const capabilities = value.capabilities;
  if (
    value.schemaVersion !== 1 ||
    protocol?.major !== 1 ||
    protocol?.minor !== 0 ||
    typeof value.hostInstanceId !== "string" ||
    !Array.isArray(capabilities)
  ) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Capability manifest was invalid.");
  }
  const platform = value.platform;
  if (platform !== "macos" && platform !== "windows" && platform !== "linux" && platform !== "unknown") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host platform was invalid.");
  }
  return {
    schemaVersion: 1,
    protocol: { major: 1, minor: 0 },
    hostInstanceId: value.hostInstanceId,
    platform,
    capabilities: capabilities.map((item) => {
      if (typeof item !== "string") {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Capability id was invalid.");
      }
      return item;
    }),
  };
}

function readCredential(raw: unknown): CredentialSnapshot {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Credential snapshot was not an object.");
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.label !== "string" || value.state !== "ready") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Credential snapshot was invalid.");
  }
  if ("plaintext" in value || "secret" in value || "key" in value) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Host returned credential secret material.");
  }
  return {
    ref: validateExactRef(value.ref, "credential"),
    label: value.label,
    state: "ready",
  };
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

function readFileResult(raw: unknown): { path: string; text: string } {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "File read was not an object.");
  }
  const path = (raw as { path?: unknown }).path;
  const text = (raw as { text?: unknown }).text;
  if (typeof path !== "string" || typeof text !== "string") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "File read was invalid.");
  }
  return { path, text };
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
