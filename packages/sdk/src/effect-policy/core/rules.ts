import { createPrologueError } from "../../kernel/core/index.js";
import type { Posture } from "./posture.js";

/**
 * 规则来源分层。**地板只能加严**：组织和项目下发的拒绝，
 * 用户规则加不回来。
 */
export type RuleSource = "org" | "project" | "user" | "runtime";

/** 越靠前的地板越硬。用户规则可以**增**硬拒绝，不可以**减**地板。 */
const FLOOR_ORDER: readonly RuleSource[] = ["org", "project"];

export type RuleEffect = "hard-deny" | "deny" | "ask" | "allow";

/** 一笔动作要归的类。**未知必须问或拒绝**，不能当只读放行。 */
export type EffectKind =
  | "safe-read"
  | "mutate-local"
  | "mutate-external"
  | "user-visible"
  | "unknown";

export interface PolicyRule {
  readonly source: RuleSource;
  readonly effect: RuleEffect;
  /** 匹配哪一类动作。省略表示所有类。 */
  readonly kinds?: readonly EffectKind[];
  /** 匹配目标的字面前缀，例如 `command:rm` 或 `path:/etc`。 */
  readonly target?: string;
  readonly why?: string;
}

export interface PolicyTarget {
  readonly kind: EffectKind;
  /** 归一化过的目标描述，例如 `command:pytest` 或 `path:src/a.ts`。 */
  readonly target: string;
}

export type PolicyOutcome = "allow" | "ask" | "deny";

/** 处置的严厉程度。合并只能往严的方向走。 */
export const OUTCOME_SEVERITY: Readonly<Record<PolicyOutcome, number>> = {
  allow: 0,
  ask: 1,
  deny: 2,
};

export interface PolicyDecision {
  readonly outcome: PolicyOutcome;
  /** 哪条规则定的。默认拒绝时是 `default-deny`。 */
  readonly reason:
    | "hard-deny"
    | "floor-deny"
    | "rule-deny"
    | "rule-ask"
    | "rule-allow"
    | "posture-never-denies"
    | "unknown-kind"
    /** 钩子在策略地板之上加严。**只会是加严**，见 `EffectChain.prepare`。 */
    | "hook-restricted"
    | "default-deny";
  /** 问人之前给人看的安全说明。不含密钥和不必需正文。 */
  readonly why?: string | undefined;
}

/** 在所有姿态下都拒的一组危险动作。危险档也关不掉。 */
const ALWAYS_DENIED = [
  "command:rm -rf /",
  "command:mkfs",
  "command:dd",
  "command:shutdown",
  "path:/etc/shadow",
  "path:~/.ssh",
] as const;

function matches(rule: PolicyRule, target: PolicyTarget): boolean {
  if (rule.kinds !== undefined && !rule.kinds.includes(target.kind)) {
    return false;
  }
  return rule.target === undefined || target.target.startsWith(rule.target);
}

/**
 * 求值顺序写死：**硬拒绝 → 地板拒绝 → 拒绝 → 询问 → 允许 → 仍默认拒绝**。
 *
 * 这个顺序本身是硬边界。任何来源的 `allow` 都盖不过硬拒绝——包括
 * 钩子（钩子返回允许只是一个 `runtime` 来源的 allow，落在最后一档）。
 */
export function evaluate(
  rules: readonly PolicyRule[],
  target: PolicyTarget,
  posture: Posture,
): PolicyDecision {
  // 一、硬拒绝。危险全开也盖不过。
  if (ALWAYS_DENIED.some((pattern) => target.target.startsWith(pattern))) {
    return { outcome: "deny", reason: "hard-deny", why: "This action is denied in every posture." };
  }
  const hard = rules.find((rule) => rule.effect === "hard-deny" && matches(rule, target));
  if (hard !== undefined) {
    return { outcome: "deny", reason: "hard-deny", why: hard.why };
  }

  // 二、地板拒绝。组织和项目的 deny，用户规则减不掉。
  const floor = rules.find(
    (rule) => rule.effect === "deny" && FLOOR_ORDER.includes(rule.source) && matches(rule, target),
  );
  if (floor !== undefined) {
    return { outcome: "deny", reason: "floor-deny", why: floor.why };
  }

  // 三、其余拒绝。
  const deny = rules.find((rule) => rule.effect === "deny" && matches(rule, target));
  if (deny !== undefined) {
    return { outcome: "deny", reason: "rule-deny", why: deny.why };
  }

  // 四、未知种类：必须问或拒，不能当只读放行。
  if (target.kind === "unknown") {
    return posture.approval === "never"
      ? { outcome: "deny", reason: "posture-never-denies" }
      : { outcome: "ask", reason: "unknown-kind", why: "This action's effect kind could not be classified." };
  }

  // 五、询问。
  const ask = rules.find((rule) => rule.effect === "ask" && matches(rule, target));
  if (ask !== undefined) {
    // 「几乎不问」只把询问变成拒绝——它关不掉拒绝，也变不出允许。
    return posture.approval === "never"
      ? { outcome: "deny", reason: "posture-never-denies", why: ask.why }
      : { outcome: "ask", reason: "rule-ask", why: ask.why };
  }

  // 六、允许。
  const allow = rules.find((rule) => rule.effect === "allow" && matches(rule, target));
  if (allow !== undefined) {
    return { outcome: "allow", reason: "rule-allow", why: allow.why };
  }

  // 七、仍默认拒绝。
  return { outcome: "deny", reason: "default-deny" };
}

/**
 * 预演：跑同一套求值，**不执行、无副作用**。
 * 预演不是批准——它只回答「如果真做会怎样」。
 */
export function dryRun(
  rules: readonly PolicyRule[],
  target: PolicyTarget,
  posture: Posture,
): PolicyDecision {
  return evaluate(rules, target, posture);
}

/**
 * 一次执行冻住当时生效的权限来源。已冻住的 Run 不换新规则集——
 * 中途改规则不影响正在跑的那一次。
 */
export function freezeRules(rules: readonly PolicyRule[]): readonly PolicyRule[] {
  for (const rule of rules) {
    if (rule.effect === "allow" && FLOOR_ORDER.includes(rule.source) === false && rule.target === undefined) {
      // 一条无目标的全局 allow 等于把默认拒绝关掉。不许。
      throw createPrologueError(
        "POLICY_RULE_INVALID",
        "A rule may not allow every target; default-deny cannot be turned off by a wildcard allow.",
      );
    }
  }
  return Object.freeze([...rules]);
}
