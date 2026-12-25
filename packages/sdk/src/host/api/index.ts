export type {
  DispatchPermit,
  DispatchProof,
  DispatchReceipt,
  DispatchState,
} from "../core/index.js";
export type {
  CommandProgress,
  CommandReceipt,
  CredentialSnapshot,
  CredentialWriteInput,
  HostCapability,
  HostCapabilityManifest,
  HostCapabilityState,
  HostCapabilityTable,
  HostHandshakeReceipt,
  HostHandshakeRequest,
  InteractiveProgram,
  ModelAuthScheme,
  ModelNetworkHandle,
  ModelAnswer,
  ModelAnswerFields,
  ModelAttemptFailure,
  ModelDispatchAttempt,
  ModelNetworkMethod,
  ModelNetworkResponseInfo,
  NetworkAllowance,
  NetworkChannel,
  ModelNetworkPrepareInput,
  PrologueHost,
  SandboxGrants,
  SandboxPathGrant,
  WorkspaceGrant,
} from "../core/index.js";
export { HOST_CAPABILITIES } from "../core/index.js";
/*
 * **这里只有契约，没有实现。**
 *
 * 两个 Host 各自从 `@prologue/sdk/node` 和 `@prologue/sdk/tauri` 拿——
 * 把实现 re-export 到这里等于让契约面把 `node:fs` 带给每个消费者。
 */
export type { WorkspaceChange, WorkspaceWatch } from "../core/index.js";
