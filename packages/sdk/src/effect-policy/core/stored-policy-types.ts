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

export interface UiProposalSnapshot {
  readonly surface: "browser" | "desktop";
  readonly action: Readonly<Record<string, unknown>>;
  readonly irreversible?: string;
}

export interface StoredEffectProposal {
  readonly executor?: "app";
  readonly kind: EffectKind;
  readonly subject: PolicySubject;
  readonly origin: EffectOrigin | undefined;
  readonly escalation: boolean | undefined;
  readonly grants: SandboxGrants | undefined;
  readonly summary: string;
  readonly inputFingerprint: string;
  readonly reviewRef: ExactRef<"resource"> | undefined;
  readonly approvalTtlMs: number | undefined;
  readonly uiProposal?: UiProposalSnapshot;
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
  /** Who denied it (see `Effect.deniedBy`), so a person's "no" is still theirs after a restart. */
  readonly deniedBy?: import("../../kernel/core/index.js").DeniedBy | undefined;
}

export interface StoredPendingRecord {
  readonly id: string;
  readonly held: HeldPending;
}

/**
 * 读不出来的一条记录（坏行：信封、正文或形状读不出）。只带盘上的编号和元数据里还读得出的那几样，不带正文。
 * 整种都列不出来不算坏行，见 `PolicyLoad.effectIssue` / `pendingIssue`。
 */
export interface UnreadablePolicyRow {
  readonly kind: "effect" | "pending";
  readonly id: string;
  /** 元数据里记着的归属；读不出就没有（说不清是哪条会话的）。 */
  readonly session?: string;
  readonly run?: string;
  /** 元数据里记着的状态（效果是 `EffectState`，等待是 `PendingState`）。 */
  readonly state?: string;
  /** 效果的副作用档（`EffectKind`）。 */
  readonly effectKind?: string;
  readonly dispatches?: number;
  /** 效果输入指纹的摘要：同一指纹再来时认得出是这一条。 */
  readonly fingerprintDigest?: string;
  /** 盘上的版本：清掉时按它墓碑。信封都读不出的没有，按作废索引删。 */
  readonly version?: number;
  /**
   * 这一条的正文钥匙解不开，而这一类里别的正文也一条都没解开：分不清是它坏了还是钥匙不在，所以这一类整本按读不出算
   * （`effectIssue` / `pendingIssue` 同时有值）。这样的几条都清掉之后整本放行。
   */
  readonly whole?: true;
}

export interface PolicyLoad {
  readonly effects: readonly StoredEffectRecord[];
  readonly pendings: readonly StoredPendingRecord[];
  /** 整种列不出来（存储读不了）。单条坏行不在这里，在 `unreadable`。 */
  readonly effectIssue: Error | undefined;
  readonly pendingIssue: Error | undefined;
  /** 单独跳过的坏行。其余照常读回。 */
  readonly unreadable?: readonly UnreadablePolicyRow[];
}

export interface StoredPolicy {
  commit(input: {
    readonly effects?: readonly StoredEffectRecord[];
    readonly pendings?: readonly StoredPendingRecord[];
    /** Original synchronous preparation fence, immediately before dispatching the Host commit. Never persisted. */
    readonly beforeCommit?: () => void;
  }): Promise<void>;
  /** A read-only report must not advance the versions attached to earlier business snapshots. */
  /** Only a full hydration can acquire write versions. An empty id selection reads no rows. */
  loadAll(options?: { readonly observeOnly: true; readonly select?: {
    readonly effects: readonly string[]; readonly pendings: readonly string[];
  } }): Promise<PolicyLoad>;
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
  /** 清掉一条坏行：有版本就墓碑，没有（信封读不出）由 Host 在清理事务内确认仍然损坏。已经没了也算清掉。 */
  clearUnreadable?(row: Pick<UnreadablePolicyRow, "kind" | "id" | "version">): Promise<void>;
}
