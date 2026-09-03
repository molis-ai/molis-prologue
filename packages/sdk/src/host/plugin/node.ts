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
import {
  checkNetworkTarget,
  checkRedirectTarget,
  DENY_ALL,
  HOST_PROTOCOL_MAJOR,
  HOST_PROTOCOL_MINOR,
  isChannelAllowed,
  MAX_REDIRECTS,
  type CheckedTarget,
  type NetworkAllowance,
} from "../core/index.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { NodeMutation } from "./node-mutation.js";
import { NodeStorage } from "./node-storage.js";
import { NodeIntake, spliceAttachments } from "./node-intake.js";
import { NodeWorkspace } from "./node-workspace.js";

/**
 * 真实读数：墙钟给人看，单调钟给「过了多久」用。
 * `performance.now()` 从进程启动起算且不受校时影响，正是单调钟要的语义。
 */
function readNodeClock(): ClockReading {
  return { wallTimeMs: Date.now(), monotonicMs: performance.now() };
}

/** 一次性许可的存活时间。prepare 到 execute 是同一个用户动作。 */
const USE_TOKEN_TTL_MS = 60_000;

/** 出网前签发的一次性许可。消费一次就删，不能存成可重放的密钥。 */
interface UseToken {
  readonly credentialId: string;
  readonly expiresAtMs: number;
}

interface CallRecord {
  endpoint: string;
  /** 签发许可时的来源。重定向换了来源就不能把认证头带过去。 */
  credentialOrigin: string;
  /** 一次性许可的 id，不是长期密钥的 id。 */
  useTokenId: string;
  body: Uint8Array;
  /** 派出那一刻要替进体里的附件。**内容不在这里，只有 stageId。** */
  attachments: readonly { readonly placeholder: string; readonly stageId: string }[];
  timeoutMs: number;
  authScheme: string;
  extraHeaders: Record<string, string>;
  status: ModelNetworkInspectStatus;
  abort: AbortController;
}

export interface NodeHostOptions {
  /**
   * 落盘根目录。不给就用本机默认位置。**这是 Host 的内部事实**，
   * 只在这里出现一次，不会顺着回执流到 App。
   */
  readonly storageRoot?: string;
}

export function createNodeHost(options: NodeHostOptions = {}): PrologueHost {
  const credentials = new Map<string, string>();
  const calls = new Map<string, CallRecord>();
  const useTokens = new Map<string, UseToken>();
  let nextToken = 1;
  // 默认全拒。App 不声明就一次也出不去。
  let allowance: NetworkAllowance = DENY_ALL;
  const workspace = new NodeWorkspace();
  const storageRoot =
    options.storageRoot ?? join(homedir(), ".prologue", "store", `${process.platform}-node`);
  const storage = new NodeStorage(storageRoot);
  const intake = new NodeIntake(workspace, storageRoot);
  const mutation = new NodeMutation((rootId, relativePath) =>
    workspace.resolveForWrite(rootId, relativePath),
  );
  let nextCall = 1;

  return {
    storage,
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
            storage: "present",
            sandbox: "absent",
            "workspace.read": "present",
            "workspace.write": "present",
            "workspace.command": "present",
    "resource.intake": "present",
          },
        },
        clockBaseline: readNodeClock(),
      };
    },
    async readClock(): Promise<ClockReading> {
      return readNodeClock();
    },
    async allowNetwork(next: NetworkAllowance): Promise<void> {
      // JS 只能收紧：声明了通道，地址闸照样过。
      allowance = { ...next };
    },
    async writeCredential(input): Promise<CredentialSnapshot> {
      if (input.label.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Credential label is required.");
      }
      const bytes = takeSecretBytes(input.secret);
      try {
        const key = new TextDecoder().decode(bytes);
        const id = `cred-${credentials.size + 1}`;
        // 空字节是清除，不是错误。清掉之后状态是 missing。
        if (key.length < 1) {
          credentials.delete(id);
          return { ref: mintRef("credential", id), label: input.label, state: "missing" };
        }
        credentials.set(id, key);
        return { ref: mintRef("credential", id), label: input.label, state: "ready" };
      } finally {
        zeroize(bytes);
      }
    },
    async inspectCredential(input): Promise<CredentialSnapshot> {
      return {
        ref: input.ref,
        label: input.label,
        state: credentials.has(input.ref.id) ? "ready" : "missing",
      };
    },
    async prepareModelNetwork(input): Promise<ModelNetworkHandle> {
      if (!isChannelAllowed(allowance, input.channel)) {
        throw createPrologueError(
          "NETWORK_CHANNEL_DENIED",
          `Egress on the "${input.channel}" channel was never allowed for this Runtime.`,
        );
      }
      // 地址闸在准备阶段就过一次：不放行的目标出网次数为零。
      const target = checkNetworkTarget(input.endpoint, allowance);
      if (!credentials.has(input.credentialRef.id)) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown credential.");
      }
      // 出网前签发一次性许可；prepared call 只握许可 id。
      const useTokenId = `use-${nextToken}`;
      nextToken += 1;
      useTokens.set(useTokenId, {
        credentialId: input.credentialRef.id,
        expiresAtMs: readNodeClock().monotonicMs + USE_TOKEN_TTL_MS,
      });
      const id = `call-${nextCall}`;
      nextCall += 1;
      calls.set(id, {
        endpoint: target.url,
        credentialOrigin: target.origin,
        useTokenId,
        body: input.body,
        attachments: [...(input.attachments ?? [])],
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

      // 消费许可：取走（用过即废），再核过期。重放同一个 handle
      // 时表里已经没有它了，出网次数为零。
      const token = useTokens.get(record.useTokenId);
      useTokens.delete(record.useTokenId);
      if (token === undefined) {
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_SPENT",
          "This request's one-time credential permit was already used or never issued.",
        );
      }
      if (readNodeClock().monotonicMs > token.expiresAtMs) {
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_EXPIRED",
          "This request's one-time credential permit expired before dispatch.",
        );
      }
      const secret = credentials.get(token.credentialId);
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

      // 手动跟重定向。自动跟随会把认证头一路带过去——一个 302 就能
      // 把密钥送到别的主机，或把请求引到元数据地址。所以每一跳都
      // 重新过地址闸并核来源，第一跳干净不代表后面还干净。
      // 附件在这一刻才替进体里。和密钥同一条路子：**内容从头到尾
      // 没进过域代码**，也不在任何回执或事件里。
      const body = await spliceAttachments(record.body, record.attachments, intake);

      const signal = AbortSignal.any([record.abort.signal, AbortSignal.timeout(record.timeoutMs)]);
      let target: CheckedTarget = { url: record.endpoint, origin: record.credentialOrigin };
      let response: Response | undefined;
      for (let hop = 0; ; hop += 1) {
        response = await fetch(target.url, {
          method: "POST",
          headers,
          body,
          redirect: "manual",
          signal,
        }).catch((error: unknown) => {
          if (isCancelled()) {
            return undefined;
          }
          throw errorFromUnknown(error);
        });
        if (isCancelled() || response === undefined) {
          return "cancelled";
        }
        if (response.status < 300 || response.status >= 400) {
          break;
        }
        if (hop >= MAX_REDIRECTS) {
          setStatus("failed");
          throw createPrologueError(
            "NETWORK_TARGET_DENIED",
            "The request kept redirecting past the hop limit.",
          );
        }
        const location = response.headers.get("location");
        if (location === null) {
          setStatus("failed");
          throw createPrologueError(
            "MODEL_NETWORK_FAILED",
            "The provider returned a redirect without a target.",
          );
        }
        // 换来源就在这里失败，认证头不会送到新来源去。
        target = checkRedirectTarget(location, target, record.credentialOrigin, allowance);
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
    async applyPatch(proposal) {
      return mutation.applyPatch(proposal);
    },
    async rewindToCheckpoint(input) {
      return mutation.rewindToCheckpoint(input);
    },
    async runCommand(request) {
      return mutation.runCommand(request);
    },
    // 字节走 Host 的句柄到句柄搬运，域代码拿不到整份。
    intake,
  };
}
