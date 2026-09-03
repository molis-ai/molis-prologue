import {
  mintRef,
  takeSecretBytes,
  zeroize,
  type AppIdentity,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { normalizeRelativePath } from "../../host/core/workspace-path.js";
import { MemoryStorage } from "./memory-storage.js";
import {
  checkNetworkTarget,
  DENY_ALL,
  HOST_PROTOCOL_MAJOR,
  HOST_PROTOCOL_MINOR,
  isChannelAllowed,
  type NetworkAllowance,
} from "../../host/core/index.js";
import type {
  CommandReceipt,
  HostCapabilityTable,
  CredentialSnapshot,
  HostHandshakeReceipt,
  ModelNetworkExecuteOutcome,
  ModelNetworkHandle,
  ModelNetworkInspect,
  ModelNetworkInspectStatus,
  PrologueHost,
  WorkspaceEntry,
  WorkspaceGrant,
  WorkspaceMatch,
} from "../../host/core/index.js";

export interface MemoryHostScript {
  readonly frames?: readonly string[];
  readonly turns?: readonly { readonly frames: readonly string[] }[];
  readonly fail?: Readonly<{ code: "MODEL_HTTP_ERROR" | "MODEL_NETWORK_FAILED"; message: string }>;
  readonly hang?: boolean;
}

export interface MemoryHostOptions {
  readonly ownerSubjectId?: string;
  readonly script?: MemoryHostScript;
  readonly files?: Readonly<Record<string, string>>;
  /** 覆盖部分能力状态，用来测「缺能力时创建失败」。未覆盖的取默认。 */
  readonly capabilities?: Partial<HostCapabilityTable>;
  /** 覆盖协议版本，用来测「对不上就失败」。 */
  readonly protocol?: Readonly<{ major: number; minor: number }>;
  /** 虚拟钟起点。测试拨快用 `clock.advance()`。 */
  readonly startWallTimeMs?: number;
  /** 预置出网放行，省掉每个测试都先调 allowNetwork。默认全拒。 */
  readonly network?: NetworkAllowance;
  /** 脚本化命令结果。没脚本的可执行文件回 127。 */
  readonly commands?: Readonly<Record<string, Partial<CommandReceipt>>>;
}

/**
 * 可拨快的虚拟钟。只给测试用——真实 Host 不接受 App 调钟。
 * 拨快后后续读数必须看到新值，这是「拨快能使等待过期」的前提。
 */
export interface VirtualClock {
  advance(ms: number): void;
  read(): ClockReading;
}

export function createVirtualClock(startWallTimeMs = 1_700_000_000_000): VirtualClock {
  let offsetMs = 0;
  return {
    advance(ms: number): void {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new Error("A virtual clock only moves forward.");
      }
      offsetMs += ms;
    },
    read(): ClockReading {
      return { wallTimeMs: startWallTimeMs + offsetMs, monotonicMs: offsetMs };
    },
  };
}

/**
 * 内存 Host 默认能力：进程内能做的报 present，碰不到的诚实报 absent。
 *
 * `storage` 报 `present` 是因为**原语确实实现了**（CAS、墓碑、寻址校验）。
 * 分册说的「Mock 不能证明加密和跨重启」讲的是**证据等级**，不是能力有无：
 * 这台 Host 能落盘的语义，但它证明不了机密性和持久性。
 * 要测「能力不可用」那条路，用 `capabilities` 显式覆盖成 `absent`。
 */
const DEFAULT_CAPABILITIES: HostCapabilityTable = {
  secrets: "present",
  network: "present",
  clock: "present",
  storage: "present",
  sandbox: "absent",
  "workspace.read": "present",
  "workspace.write": "absent",
  "workspace.command": "absent",
    // 内存 Host 没有真实文件可吸。**不给一个假装能吸入的实现。**
    "resource.intake": "absent",
};

export interface MemoryHostPrepareProbe {
  authScheme?: string;
  toolsInBody?: boolean;
  /** 最后一次真的送到线上的请求体。用来核「旋钮有没有真的写进去」。 */
  bodyText?: string;
  /** 出网准备被调用了几次。**核「零次」要靠它**。 */
  prepareCount?: number;
}

interface CallRecord {
  status: ModelNetworkInspectStatus;
  abort: (() => void) | undefined;
  /** 一次性许可的 id，不是长期密钥的 id。 */
  useTokenId: string;
}

/** 与真实 Host 同一份语义：签发一次、消费一次、过期作废。 */
const USE_TOKEN_TTL_MS = 60_000;

interface UseToken {
  readonly credentialId: string;
  readonly expiresAtMs: number;
}

function cancelled(record: CallRecord): boolean {
  return record.status === "cancelled";
}

/** SHA-256 十六进制。走 WebCrypto，**因为这个 Host 不许碰 `node:`**。 */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createMemoryHost(
  options: MemoryHostOptions = {},
  probe: MemoryHostPrepareProbe = {},
): PrologueHost & { readonly clock: VirtualClock; readonly commandCount: () => number } {
  const credentials = new Map<string, { label: string }>();
  const calls = new Map<string, CallRecord>();
  const files = { ...(options.files ?? {}) };
  let nextCall = 1;
  let nextTurn = 0;
  let rootId: string | undefined;
  const script: MemoryHostScript = options.script ?? {
    frames: ['data: {"choices":[{"delta":{"content":"Hello"}}]}\n', "data: [DONE]\n"],
  };
  const clock = createVirtualClock(options.startWallTimeMs);
  const useTokens = new Map<string, UseToken>();
  let nextToken = 1;
  // 与真实 Host 同一默认：不声明就全拒。
  let allowance: NetworkAllowance = options.network ?? DENY_ALL;
  const checkpoints = new Map<string, { path: string; before: string | undefined }>();
  let nextCheckpoint = 1;
  // 握手之后还发过几条命令。「缺能力时后续命令次数为零」靠它来断言。
  let commandCount = 0;

  return {
    clock,
    storage: new MemoryStorage(),
    commandCount: () => commandCount,
    async handshake(input: { app: AppIdentity }): Promise<HostHandshakeReceipt> {
      return {
        ownerSubjectId: options.ownerSubjectId ?? "test-owner",
        runtimeInstanceId: `runtime-${input.app.appId}`,
        hostInstanceId: "host-test",
        manifest: {
          schemaVersion: 1,
          protocol: options.protocol ?? { major: HOST_PROTOCOL_MAJOR, minor: HOST_PROTOCOL_MINOR },
          hostInstanceId: "host-test",
          platform: "unknown",
          capabilities: { ...DEFAULT_CAPABILITIES, ...(options.capabilities ?? {}) },
        },
        clockBaseline: clock.read(),
      };
    },
    async readClock(): Promise<ClockReading> {
      commandCount += 1;
      return clock.read();
    },
    async allowNetwork(next: NetworkAllowance): Promise<void> {
      allowance = { ...next };
    },
    async writeCredential(input): Promise<CredentialSnapshot> {
      commandCount += 1;
      if (input.label.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Credential label is required.");
      }
      const bytes = takeSecretBytes(input.secret);
      try {
        const id = `cred-${credentials.size + 1}`;
        // 空字节是清除，不是错误。
        if (bytes.byteLength < 1) {
          credentials.delete(id);
          return { ref: mintRef("credential", id), label: input.label, state: "missing" };
        }
        credentials.set(id, { label: input.label });
        return {
          ref: mintRef("credential", id),
          label: input.label,
          state: "ready",
        };
      } finally {
        zeroize(bytes);
      }
    },
    async inspectCredential(input): Promise<CredentialSnapshot> {
      const held = credentials.get(input.ref.id);
      return {
        ref: input.ref,
        label: input.label,
        state: held === undefined ? "missing" : "ready",
      };
    },
    async prepareModelNetwork(input): Promise<ModelNetworkHandle> {
      commandCount += 1;
      if (!isChannelAllowed(allowance, input.channel)) {
        throw createPrologueError(
          "NETWORK_CHANNEL_DENIED",
          `Egress on the "${input.channel}" channel was never allowed for this Runtime.`,
        );
      }
      checkNetworkTarget(input.endpoint, allowance);
      probe.authScheme = input.authScheme;
      probe.bodyText = new TextDecoder().decode(input.body);
      probe.toolsInBody = probe.bodyText.includes('"tools"');
      probe.prepareCount = (probe.prepareCount ?? 0) + 1;
      if (!credentials.has(input.credentialRef.id)) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown credential.");
      }
      const useTokenId = `use-${nextToken}`;
      nextToken += 1;
      useTokens.set(useTokenId, {
        credentialId: input.credentialRef.id,
        expiresAtMs: clock.read().monotonicMs + USE_TOKEN_TTL_MS,
      });
      const id = `call-${nextCall}`;
      nextCall += 1;
      calls.set(id, { status: "prepared", abort: undefined, useTokenId });
      return { id };
    },
    async executeModelNetwork(input): Promise<ModelNetworkExecuteOutcome> {
      const record = calls.get(input.handle.id);
      if (record === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown model network handle.");
      }
      record.status = "running";

      // 消费许可：取走再核过期。重放同一个 handle 时表里已经没有它了。
      const token = useTokens.get(record.useTokenId);
      useTokens.delete(record.useTokenId);
      if (token === undefined) {
        record.status = "failed";
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_SPENT",
          "This request's one-time credential permit was already used or never issued.",
        );
      }
      if (clock.read().monotonicMs > token.expiresAtMs) {
        record.status = "failed";
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_EXPIRED",
          "This request's one-time credential permit expired before dispatch.",
        );
      }

      if (script.fail) {
        record.status = "failed";
        throw createPrologueError(script.fail.code, script.fail.message);
      }
      if (script.hang) {
        await new Promise<void>((resolve) => {
          record.abort = () => {
            record.status = "cancelled";
            resolve();
          };
        });
        return "cancelled";
      }
      const frames = nextFrames(script, nextTurn);
      nextTurn += 1;
      for (const frame of frames) {
        if (cancelled(record)) {
          return "cancelled";
        }
        input.onFrame(frame);
      }
      if (cancelled(record)) {
        return "cancelled";
      }
      record.status = "completed";
      return "completed";
    },
    async cancelModelNetwork(handle: ModelNetworkHandle): Promise<void> {
      const record = calls.get(handle.id);
      if (record === undefined) {
        return;
      }
      record.status = "cancelled";
      record.abort?.();
    },
    async inspectModelNetwork(handle: ModelNetworkHandle): Promise<ModelNetworkInspect> {
      const record = calls.get(handle.id);
      return { status: record?.status ?? "failed" };
    },
    async authorizeRoot(input): Promise<WorkspaceGrant> {
      commandCount += 1;
      if (typeof input.path !== "string" || input.path.trim().length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "path is required.");
      }
      rootId = "root-1";
      return { ref: mintRef("authorized-root", rootId), displayName: "fixture" };
    },
    async listDir(input) {
      const prefix = relativeKey(input.rootRef, input.path);
      const entries = new Map<string, WorkspaceEntry>();
      for (const filePath of Object.keys(files)) {
        const rel = childOf(prefix, filePath);
        if (rel === undefined) {
          continue;
        }
        const slash = rel.indexOf("/");
        const name = slash === -1 ? rel : rel.slice(0, slash);
        const path = prefix === "." ? name : `${prefix}/${name}`;
        const kind = slash === -1 ? "file" : "dir";
        if (!entries.has(path)) {
          entries.set(path, { path, kind });
        }
      }
      return { entries: [...entries.values()] };
    },
    async searchFiles(input) {
      if (input.query.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "query is required.");
      }
      const prefix = relativeKey(input.rootRef, input.path);
      const matches: WorkspaceMatch[] = [];
      for (const [filePath, text] of Object.entries(files)) {
        if (prefix !== "." && filePath !== prefix && !filePath.startsWith(`${prefix}/`)) {
          continue;
        }
        const lines = text.split("\n");
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index] ?? "";
          if (!line.includes(input.query)) {
            continue;
          }
          matches.push({ path: filePath, line: index + 1, text: line });
        }
      }
      return { matches };
    },
    async applyPatch(proposal) {
      commandCount += 1;
      const path = normalizeRelativePath(proposal.path);
      const current = files[path];
      const expected = proposal.baseText === "" ? undefined : proposal.baseText;
      // 和真实 Host 同一条判据：基础内容不一致就冲突，不覆盖。
      if (current !== expected) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          "That file changed after the patch was prepared; the patch was not applied.",
        );
      }
      const id = `cp-${nextCheckpoint++}`;
      checkpoints.set(id, { path, before: current });
      files[path] = proposal.nextText;
      const bytes = new TextEncoder().encode(proposal.nextText);
      return {
        path,
        byteLength: bytes.byteLength,
        checkpointId: id,
        // **真的算**，和这个 Host 的读取侧同一个算法。
        digest: await sha256Hex(bytes),
      };
    },
    async rewindToCheckpoint(input) {
      commandCount += 1;
      const held = checkpoints.get(input.checkpointId);
      if (held === undefined) {
        throw createPrologueError("CHECKPOINT_NOT_FOUND", "There is no such checkpoint.");
      }
      if (held.before === undefined) {
        delete files[held.path];
      } else {
        files[held.path] = held.before;
      }
      return { restored: [held.path] };
    },
    async runCommand(request) {
      commandCount += 1;
      // 内存 Host 不真的起进程。它只证明状态机：脚本给什么就回什么。
      const scripted = options.commands?.[request.executable];
      if (scripted === undefined) {
        return { exitCode: 127, stdout: "", stderr: "not found", truncated: false, timedOut: false };
      }
      return {
        exitCode: scripted.exitCode ?? 0,
        stdout: scripted.stdout ?? "",
        stderr: scripted.stderr ?? "",
        truncated: scripted.truncated ?? false,
        timedOut: scripted.timedOut ?? false,
      };
    },
    async readFile(input) {
      const path = relativeKey(input.rootRef, input.path);
      const text = files[path];
      if (text === undefined) {
        throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
      }
      /*
       * 摘要**真的算**，不返回一个假值。
       *
       * 内存 Host 的「盘上字节」就是这个字符串的 UTF-8 编码，所以对编码
       * 后的字节做 SHA-256 正是这个 Host 该给的那条事实。给一个占位串会
       * 让依赖「内容变没变」的测试全都变成假绿。
       */
      return { path, text, digest: await sha256Hex(new TextEncoder().encode(text)) };
    },
  };
}

function nextFrames(script: MemoryHostScript, turn: number): readonly string[] {
  if (script.turns !== undefined) {
    const current = script.turns[turn];
    if (current === undefined) {
      throw createPrologueError("MODEL_NETWORK_FAILED", "No more scripted model turns.");
    }
    return current.frames;
  }
  return script.frames ?? [];
}

function relativeKey(rootRef: ExactRef<"authorized-root">, path: string): string {
  if (rootRef.kind !== "authorized-root") {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "rootRef is invalid.");
  }
  return normalizeRelativePath(path);
}

function childOf(prefix: string, filePath: string): string | undefined {
  if (prefix === ".") {
    return filePath;
  }
  if (filePath === prefix) {
    return filePath.slice(filePath.lastIndexOf("/") + 1);
  }
  if (filePath.startsWith(`${prefix}/`)) {
    return filePath.slice(prefix.length + 1);
  }
  return undefined;
}
