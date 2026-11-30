import type { ExactRef } from "../../kernel/core/index.js";
import type { SandboxGrants } from "../../host/core/index.js";
import type { EffectKind, PolicyDecision, PolicySubject } from "./rules.js";
import type { EffectOrigin, HeldPending } from "./pending-state.js";
import type { EffectPermission } from "./permission-port.js";

/**
 * 有界 Effect 快照。存储层只认这一份已经校验的形状，不接受任意对象。
 */
export type StoredEffectState =
  | "prepared"
  | "awaiting-approval"
  | "authorized"
  | "dispatching"
  | "completed"
  | "denied"
  | "cancelled"
  | "failed"
  | "reconcile-required";

export interface StoredEffectProposal {
  readonly kind: EffectKind;
  readonly subject: PolicySubject;
  readonly origin: EffectOrigin | undefined;
  readonly escalation: boolean | undefined;
  readonly grants: SandboxGrants | undefined;
  readonly summary: string;
  readonly inputFingerprint: string;
  readonly reviewRef: ExactRef<"resource"> | undefined;
  readonly approvalTtlMs: number | undefined;
}

export interface StoredEffectRecord {
  readonly id: string;
  readonly state: StoredEffectState;
  readonly proposal: StoredEffectProposal;
  readonly decision: PolicyDecision;
  readonly pendingId: string | undefined;
  readonly dispatches: number;
  readonly preparedAtMs: number;
  /** 准备那一刻定下的身份与根（挂了 App 权限口才有）。 */
  readonly permission: EffectPermission | undefined;
  /** 这一笔靠的 App 授权编号，撤销时据此找到它。 */
  readonly grantId: string | undefined;
  /** 人确认已经发生才收成成功的（见 `Effect.confirmedBy`）。 */
  readonly confirmedBy?: import("./chain.js").EffectConfirmation | undefined;
}

export interface StoredPendingRecord {
  readonly id: string;
  readonly held: HeldPending;
}

export interface PolicyLoad {
  readonly effects: readonly StoredEffectRecord[];
  readonly pendings: readonly StoredPendingRecord[];
  readonly effectIssue: Error | undefined;
  readonly pendingIssue: Error | undefined;
}

export interface StoredPolicy {
  commit(input: {
    readonly effects?: readonly StoredEffectRecord[];
    readonly pendings?: readonly StoredPendingRecord[];
    /** Original synchronous preparation fence, immediately before dispatching the Host commit. Never persisted. */
    readonly beforeCommit?: () => void;
  }): Promise<void>;
  loadAll(): Promise<PolicyLoad>;
  /**
   * 按 id 读一笔 Pending。缺失或墓碑为 undefined。
   * 损坏报 STORAGE_RECONCILE_REQUIRED，源不可用报 STORAGE_UNAVAILABLE。
   */
  readPending(id: string): Promise<HeldPending | undefined>;
  /**
   * 重读一笔 Effect 在盘上的版本，只给派出之后已知结果的重试用：第一次写撞上 `STORAGE_CONFLICT`（记着的版本过时了）时
   * 调。盘上那一笔**仍是 `dispatching`、派出次数也是 `dispatches`** 才采用新版本、回 `true`（下一次 `commit` 按它写）；
   * 别的 Runtime 已经收了口、记录没了或已删，回 `false`、什么都不改——不覆盖别人的结论，也不归零重建。不改盘上的内容。
   */
  refreshEffectVersion?(id: string, dispatches: number): Promise<boolean>;
}
