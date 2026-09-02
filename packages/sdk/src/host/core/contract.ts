import type {
  AppIdentity,
  ClockReading,
  ExactRef,
  SecretIngress,
} from "../../kernel/core/index.js";

export type CredentialState = "ready";

export interface HostHandshakeRequest {
  readonly app: AppIdentity;
}

/** 本协议版本。Host 报的 major 对不上就失败，不降级成「先用着」。 */
export const HOST_PROTOCOL_MAJOR = 1;
export const HOST_PROTOCOL_MINOR = 0;

/**
 * Host 能力闭集。每一项对应一份需求分册，新增能力要先有分册。
 * 不用自由字符串——扁平字符串表只能表达「有」，说不清「不可用」和「未确定」。
 */
export const HOST_CAPABILITIES = [
  "secrets",
  "network",
  "clock",
  "storage",
  "sandbox",
  "workspace.read",
  "workspace.write",
  "workspace.command",
] as const;

export type HostCapability = (typeof HOST_CAPABILITIES)[number];

/**
 * - `present`：真的有，可以用。
 * - `absent`：这台 Host 没这个能力。
 * - `unavailable`：有实现但当前用不了（钥匙串锁了、驱动缺了）。
 * - `undetermined`：探不出来。**不能当有**——按缺处理。
 */
export type HostCapabilityState = "present" | "absent" | "unavailable" | "undetermined";

export type HostCapabilityTable = Readonly<Record<HostCapability, HostCapabilityState>>;

export interface HostCapabilityManifest {
  readonly schemaVersion: 1;
  readonly protocol: Readonly<{ major: number; minor: number }>;
  readonly hostInstanceId: string;
  readonly platform: "macos" | "windows" | "linux" | "unknown";
  readonly capabilities: HostCapabilityTable;
}

/** 只有 `present` 算有。其余三态一律按缺处理。 */
export function isCapabilityPresent(table: HostCapabilityTable, capability: HostCapability): boolean {
  return table[capability] === "present";
}

export interface HostHandshakeReceipt {
  readonly ownerSubjectId: string;
  readonly runtimeInstanceId: string;
  readonly hostInstanceId: string;
  readonly manifest: HostCapabilityManifest;
  readonly clockBaseline: ClockReading;
}

export interface CredentialWriteInput {
  readonly label: string;
  readonly secret: SecretIngress;
}

export interface CredentialSnapshot {
  readonly ref: ExactRef<"credential">;
  readonly label: string;
  readonly state: CredentialState;
}

export type ModelAuthScheme = "bearer" | "x-api-key";

export interface ModelNetworkPrepareInput {
  readonly endpoint: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly body: Uint8Array;
  readonly timeoutMs: number;
  readonly authScheme: ModelAuthScheme;
  readonly extraHeaders?: Readonly<Record<string, string>>;
}

export interface ModelNetworkHandle {
  readonly id: string;
}

export type ModelNetworkInspectStatus = "prepared" | "running" | "completed" | "failed" | "cancelled";

export interface ModelNetworkInspect {
  readonly status: ModelNetworkInspectStatus;
}

export type ModelNetworkExecuteOutcome = "completed" | "cancelled";

export interface WorkspaceGrant {
  readonly ref: ExactRef<"authorized-root">;
  readonly displayName: string;
}

export interface WorkspaceEntry {
  readonly path: string;
  readonly kind: "file" | "dir";
}

export interface WorkspaceMatch {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  /** 领域问「现在几点」的唯一入口。Host 内部可以用系统钟，领域不行。 */
  readClock(): Promise<ClockReading>;
  writeCredential(input: CredentialWriteInput): Promise<CredentialSnapshot>;
  prepareModelNetwork(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle>;
  executeModelNetwork(input: {
    readonly handle: ModelNetworkHandle;
    readonly onFrame: (chunk: string) => void;
  }): Promise<ModelNetworkExecuteOutcome>;
  cancelModelNetwork(handle: ModelNetworkHandle): Promise<void>;
  inspectModelNetwork(handle: ModelNetworkHandle): Promise<ModelNetworkInspect>;
  authorizeRoot(input: { readonly path: string }): Promise<WorkspaceGrant>;
  listDir(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  searchFiles(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly query: string;
    readonly path: string;
  }): Promise<{ readonly matches: readonly WorkspaceMatch[] }>;
  readFile(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly path: string; readonly text: string }>;
}
