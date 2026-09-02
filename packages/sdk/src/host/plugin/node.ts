import {
  createPrologueError,
  errorFromUnknown,
  mintRef,
  takeSecretBytes,
  zeroize,
  type AppIdentity,
  type ClockReading,
} from "../../kernel/core/index.js";
import type {
  CredentialSnapshot,
  HostHandshakeReceipt,
  ModelNetworkExecuteOutcome,
  ModelNetworkHandle,
  ModelNetworkInspect,
  ModelNetworkInspectStatus,
  PrologueHost,
} from "../core/index.js";
import { HOST_PROTOCOL_MAJOR, HOST_PROTOCOL_MINOR } from "../core/index.js";
import { NodeWorkspace } from "./node-workspace.js";

/**
 * 真实读数：墙钟给人看，单调钟给「过了多久」用。
 * `performance.now()` 从进程启动起算且不受校时影响，正是单调钟要的语义。
 */
function readNodeClock(): ClockReading {
  return { wallTimeMs: Date.now(), monotonicMs: performance.now() };
}

interface CallRecord {
  endpoint: string;
  credentialId: string;
  body: Uint8Array;
  timeoutMs: number;
  authScheme: string;
  extraHeaders: Record<string, string>;
  status: ModelNetworkInspectStatus;
  abort: AbortController;
}

export function createNodeHost(): PrologueHost {
  const credentials = new Map<string, string>();
  const calls = new Map<string, CallRecord>();
  const workspace = new NodeWorkspace();
  let nextCall = 1;

  return {
    async handshake(input: { app: AppIdentity }): Promise<HostHandshakeReceipt> {
      const hostInstanceId = `host-node-${process.pid}`;
      return {
        ownerSubjectId: process.env.USER ?? "node-user",
        runtimeInstanceId: `runtime-${input.app.appId}-${process.pid}`,
        hostInstanceId,
        manifest: {
          schemaVersion: 1,
          protocol: { major: HOST_PROTOCOL_MAJOR, minor: HOST_PROTOCOL_MINOR },
          hostInstanceId,
          platform: process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux",
          // 诚实声明：这台 Host 只有进程内的东西。密钥在内存里而不是钥匙串，
          // 所以 secrets 报 present 但它的安全等级由 Host 自己的文档说清；
          // 存储和 OS 隔离确实没有，报 absent，不留给上层猜。
          capabilities: {
            secrets: "present",
            network: "present",
            clock: "present",
            storage: "absent",
            sandbox: "absent",
            "workspace.read": "present",
            "workspace.write": "absent",
            "workspace.command": "absent",
          },
        },
        clockBaseline: readNodeClock(),
      };
    },
    async readClock(): Promise<ClockReading> {
      return readNodeClock();
    },
    async writeCredential(input): Promise<CredentialSnapshot> {
      const bytes = takeSecretBytes(input.secret);
      try {
        const key = new TextDecoder().decode(bytes);
        if (key.length < 1) {
          throw createPrologueError("CREDENTIAL_WRITE_FAILED", "Secret was empty.");
        }
        const id = `cred-${credentials.size + 1}`;
        credentials.set(id, key);
        return { ref: mintRef("credential", id), label: input.label, state: "ready" };
      } finally {
        zeroize(bytes);
      }
    },
    async prepareModelNetwork(input): Promise<ModelNetworkHandle> {
      if (!credentials.has(input.credentialRef.id)) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown credential.");
      }
      const id = `call-${nextCall}`;
      nextCall += 1;
      calls.set(id, {
        endpoint: input.endpoint,
        credentialId: input.credentialRef.id,
        body: input.body,
        timeoutMs: input.timeoutMs,
        authScheme: input.authScheme,
        extraHeaders: { ...(input.extraHeaders ?? {}) },
        status: "prepared",
        abort: new AbortController(),
      });
      return { id };
    },
    async executeModelNetwork(input): Promise<ModelNetworkExecuteOutcome> {
      const record = calls.get(input.handle.id);
      if (record === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown model network handle.");
      }
      // status 由 cancelModelNetwork 跨闭包改写，读写都走这两个入口，
      // 免得 TypeScript 把它收窄成赋值那一刻的字面量。
      const setStatus = (next: ModelNetworkInspectStatus): void => {
        record.status = next;
      };
      const isCancelled = (): boolean => record.status === "cancelled";
      setStatus("running");
      const secret = credentials.get(record.credentialId);
      if (secret === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Credential is not available.");
      }
      const headers = new Headers(record.extraHeaders);
      headers.set("content-type", "application/json");
      if (record.authScheme === "x-api-key") {
        headers.set("x-api-key", secret);
      } else {
        headers.set("authorization", `Bearer ${secret}`);
      }
      const response = await fetch(record.endpoint, {
        method: "POST",
        headers,
        body: record.body,
        signal: AbortSignal.any([record.abort.signal, AbortSignal.timeout(record.timeoutMs)]),
      }).catch((error: unknown) => {
        if (isCancelled()) {
          return undefined;
        }
        throw errorFromUnknown(error);
      });
      if (isCancelled() || response === undefined) {
        return "cancelled";
      }
      if (!response.ok) {
        setStatus("failed");
        throw createPrologueError(
          "MODEL_HTTP_ERROR",
          `The model provider rejected the request (${response.status}).`,
        );
      }
      if (response.body === null) {
        setStatus("completed");
        return "completed";
      }
      const decoder = new TextDecoder();
      for await (const chunk of response.body) {
        if (isCancelled()) {
          return "cancelled";
        }
        input.onFrame(decoder.decode(chunk, { stream: true }));
      }
      input.onFrame(decoder.decode());
      if (isCancelled()) {
        return "cancelled";
      }
      setStatus("completed");
      return "completed";
    },
    async cancelModelNetwork(handle): Promise<void> {
      const record = calls.get(handle.id);
      if (record === undefined) {
        return;
      }
      record.status = "cancelled";
      record.abort.abort();
    },
    async inspectModelNetwork(handle): Promise<ModelNetworkInspect> {
      return { status: calls.get(handle.id)?.status ?? "failed" };
    },
    async authorizeRoot(input) {
      return workspace.authorize(input.path);
    },
    async listDir(input) {
      return workspace.list(input.rootRef, input.path);
    },
    async searchFiles(input) {
      return workspace.search(input.rootRef, input.query, input.path);
    },
    async readFile(input) {
      return workspace.read(input.rootRef, input.path);
    },
  };
}
