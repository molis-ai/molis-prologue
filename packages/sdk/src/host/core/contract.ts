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

export interface HostCapabilityManifest {
  readonly schemaVersion: 1;
  readonly protocol: Readonly<{ major: 1; minor: 0 }>;
  readonly hostInstanceId: string;
  readonly platform: "macos" | "windows" | "linux" | "unknown";
  readonly capabilities: readonly string[];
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
