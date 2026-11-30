import type { PolicyRule, RuleMatcher } from "./rules.js";

/**
 * 审批档。**只管默认该不该问**；硬拒绝、地板、显式规则与记住的批准都排在它前面。
 *
 * - `ask-all`：本机写也问。只读照样不问——读不改世界。
 * - `ask-external`（默认）：同一作用域里读和本机写默认放行，跑命令问一声。
 * - `auto`：命令也默认放行。
 *
 * 三档里**往外送（`external_send`）和破坏（`destructive`）都问**，除非有记住的批准或 App 显式允许。
 */
export type ApprovalTier = "ask-all" | "ask-external" | "auto";

/**
 * 唯一一套审批配置。取代旧的审批姿态、姿态预设和权限模式三张网格。
 *
 * `allow` / `deny` 是 App 写死的名单，展开成 `runtime` 来源的规则走同一个求值器，
 * 所以组织和项目的地板照样盖得住它们。`neverPrompt` 把每一句「问一声」变成拒绝，
 * 关不掉硬拒绝，也变不出允许。
 */
export interface ApprovalPolicy {
  readonly tier?: ApprovalTier;
  readonly allow?: readonly RuleMatcher[];
  readonly deny?: readonly RuleMatcher[];
  readonly neverPrompt?: boolean;
}

/** 求值器真正读的那两项。名单已经展开进规则，不在这里。 */
export interface ApprovalStance {
  readonly tier: ApprovalTier;
  readonly neverPrompt: boolean;
}

export const DEFAULT_APPROVAL: ApprovalStance = Object.freeze({ tier: "ask-external", neverPrompt: false });

const TIERS: readonly ApprovalTier[] = ["ask-all", "ask-external", "auto"];

/** 认不得的档位夹回默认档，不让一次拼写错误把询问关掉。 */
export function resolveApprovalPolicy(input: ApprovalPolicy = {}): ApprovalStance {
  const tier = (TIERS as readonly unknown[]).includes(input.tier) ? input.tier! : DEFAULT_APPROVAL.tier;
  return Object.freeze({ tier, neverPrompt: input.neverPrompt === true });
}

/** 这一跑盖掉审批档时用的那一份（旧的 `ask` 模式读回来是 `ask-all`）；不盖就是 Runtime 那一份。 */
export function stanceForRun(runtime: ApprovalStance | undefined, runTier: ApprovalTier | undefined): ApprovalStance {
  const base = runtime ?? DEFAULT_APPROVAL;
  return runTier === undefined ? base : Object.freeze({ ...base, tier: runTier });
}

/** 把名单展开成规则，交给同一个求值器。不另开一套优先级。 */
export function approvalPolicyRules(input: ApprovalPolicy = {}): readonly PolicyRule[] {
  return Object.freeze([
    ...(input.deny ?? []).map((match): PolicyRule => Object.freeze({ source: "runtime", effect: "deny", match, why: "This target is on this runtime's deny list." })),
    ...(input.allow ?? []).map((match): PolicyRule => Object.freeze({ source: "runtime", effect: "allow", match, why: "This target is on this runtime's allow list." })),
  ]);
}
