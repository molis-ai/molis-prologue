import type { SandboxGrants } from "../../host/core/index.js";
import type { EffectKind, PolicyRule, PolicySubject, RuleMatcher } from "./rules.js";

/**
 * App 的统一权限服务接进来的那一个口。**长期授权只存 App 一处**：挂了它，人「以后别再问」的批准经
 * `recordGrant` 交给 App，求值时经 `check` 问 App；SDK 自己不再记。没挂就是原来的样子，两者不并存。
 *
 * 口里的东西对任何 App 都通用：身份和授权编号是 App 给的不透明值，SDK 原样带回；覆盖范围由 SDK 定，
 * App 原样存、原样交回、不解读。
 */
export interface PermissionIdentity {
  /** App 给的不透明作用域，SDK 原样带回。 */
  readonly scope: string;
  /** App 给的不透明「谁在做」，SDK 原样带回。 */
  readonly principal: string;
}

/**
 * 「对什么做」：按种类给结构化字段。
 *
 * - `command.argv`：可执行文件在前，后面是这一次的参数。
 * - `path.rootId`：这一笔所在授权根的 id；提案不在任何一跑里（App 直接准备）、或那一跑没有根时是空串。
 *   `segments` 是根内的相对路径段。
 * - `surface.site`：浏览器上是 origin，桌面上是应用身份；`action` 只在上传与收不回的那一下（`destructive`）给。
 */
export type PermissionTarget =
  | { readonly what: "tool"; readonly name: string }
  | { readonly what: "mcp-tool"; readonly serverId: string; readonly toolName: string }
  | { readonly what: "command"; readonly argv: readonly string[] }
  | { readonly what: "path"; readonly rootId: string; readonly segments: readonly string[] }
  | { readonly what: "network"; readonly origin: { readonly scheme: string; readonly host: string; readonly port?: number } }
  | { readonly what: "surface"; readonly surface: "browser" | "desktop"; readonly site: string; readonly action?: string };

export interface PermissionCheck {
  readonly identity: PermissionIdentity;
  readonly target: PermissionTarget;
  readonly kind: EffectKind;
  readonly escalation?: true;
  readonly grants?: SandboxGrants;
  /** 只供诊断，不是认人的依据。 */
  readonly origin?: { readonly session: string; readonly run: string };
}

/** 覆盖范围：内容由 SDK 定，App 原样存、原样交回，不解读。 */
export interface PermissionCoverage {
  readonly match: RuleMatcher;
  readonly kinds?: readonly EffectKind[];
  readonly escalation?: true;
  readonly grants?: SandboxGrants;
}

export interface PermissionCandidate {
  readonly grantId: string;
  readonly via: "persistent_grant" | "action_as_grant";
  readonly coverage: PermissionCoverage;
}

export type PermissionAnswer =
  | { readonly outcome: "candidates"; readonly candidates: readonly PermissionCandidate[] }
  | { readonly outcome: "allow"; readonly via: "action_as_grant" | "scope_default" | "tier_default" }
  | { readonly outcome: "deny"; readonly why?: string; readonly detail?: unknown }
  | { readonly outcome: "ask"; readonly why?: string };

export interface PermissionGrant {
  readonly identity: PermissionIdentity;
  readonly target: PermissionTarget;
  readonly kind: EffectKind;
  readonly origin: "explicit_grant" | "action_as_grant";
  readonly coverage: PermissionCoverage;
  readonly why: string;
  readonly at: number;
}

export interface PermissionRevocation { readonly grantId: string }

export interface PermissionPort {
  /** 同步、只查 App 内存 / 缓存。不认得返回 `undefined`（没意见）。 */
  check(request: PermissionCheck): PermissionAnswer | undefined;
  /** 只收长期授权（只批一次 / 只活一轮的不经 Port）。返回 grantId。 */
  recordGrant(grant: PermissionGrant): { readonly grantId: string } | Promise<{ readonly grantId: string }>;
  /** SDK 在 createRuntime 时订阅一次，返回退订函数。批量撤销由 App 一条条发。 */
  onRevoked(listener: (revoked: PermissionRevocation) => void): () => void;
}

/** 两条诊断：问 App 炸了（按「问人」处理）、交给 App 记没记上（这一笔照做）。都不重试。 */
export type PermissionIssue = "permission-check-failed" | "permission-record-failed";

/**
 * 链收的那一份接线（装配根给）：口本身、这一笔是谁对什么做、诊断往哪儿记。
 *
 * `locate` 回的 `target` 为 `undefined` 时这一类动作没有对应的目标（数据源改写这种），App 对它没有意见。
 */
export interface PermissionWiring {
  readonly port: PermissionPort;
  readonly locate: (proposal: {
    readonly subject: PolicySubject;
    readonly kind: EffectKind;
    readonly origin?: { readonly session?: string; readonly run?: string };
  }) => { readonly identity: PermissionIdentity; readonly target: PermissionTarget | undefined };
  readonly onIssue: (kind: PermissionIssue, detail: string) => void;
}

/**
 * 读 App 的回答：同进程可信，只读到不至于崩为止。认不得的结论是「没意见」；候选里缺授权编号或覆盖范围的那一条跳过。
 */
export function readPermissionAnswer(raw: unknown): PermissionAnswer | undefined {
  if (raw === null || typeof raw !== "object") return undefined;
  const answer = raw as { readonly outcome?: unknown; readonly candidates?: unknown };
  switch (answer.outcome) {
    case "allow":
    case "deny":
    case "ask":
      return raw as PermissionAnswer;
    case "candidates":
      return {
        outcome: "candidates",
        candidates: Array.isArray(answer.candidates)
          ? (answer.candidates as unknown[]).filter((one): one is PermissionCandidate => {
            const candidate = one as Partial<PermissionCandidate> | null;
            return typeof candidate?.grantId === "string" && typeof candidate.coverage?.match === "object" && candidate.coverage.match !== null;
          })
          : [],
      };
    default:
      return undefined;
  }
}

/** 一条候选当成「人批过的」规则判，和 SDK 自己记住的那一条同一个形状。 */
export function candidateRule(candidate: PermissionCandidate): PolicyRule {
  const { coverage } = candidate;
  return {
    source: "user",
    effect: "allow",
    standing: true,
    match: coverage.match,
    ...(coverage.kinds === undefined ? {} : { kinds: coverage.kinds }),
    ...(coverage.escalation === true ? { escalation: true } : {}),
    ...(coverage.grants === undefined ? {} : { grants: coverage.grants }),
  };
}

/** 一条记住的规则交给 App 时的覆盖范围：同一份 match / kinds / escalation / grants。 */
export function coverageOf(rule: PolicyRule): PermissionCoverage {
  return {
    match: rule.match as RuleMatcher,
    ...(rule.kinds === undefined ? {} : { kinds: rule.kinds }),
    ...(rule.escalation === true ? { escalation: true } : {}),
    ...(rule.grants === undefined ? {} : { grants: rule.grants }),
  };
}
