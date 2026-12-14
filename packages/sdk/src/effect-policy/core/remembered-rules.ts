import {
  createPrologueError,
  type ExactRef
} from "../../kernel/core/index.js";
import type { SandboxGrants } from "../../host/core/index.js";
import type { EffectChain, EffectProposal, Held } from './chain.js';
import { coverageOf, isRootlessPath, type PermissionWiring } from "./permission-port.js";
import {
  assertValidToolNamePrefixes,
  narrowestMatch,
  normalizeRule,
  subjectMatches,
  type PolicyRule,
  type RuleMatcher,
  type RuleScope
} from "./rules.js";

const MAX_RELEASED_RUNS = 4096;
/** 深冻一份点名：记下的批准之后不随提案或 App 手里那个对象变。 */
function frozenGrants(grants: SandboxGrants): SandboxGrants {
  return Object.freeze({
    ...(grants.paths === undefined ? {} : { paths: Object.freeze(grants.paths.map((one) => Object.freeze({ ...one }))) }),
    ...(grants.network === undefined ? {} : { network: grants.network }),
  });
}
function canonicalMatcher(match: RuleMatcher): Record<string, unknown> {
  if (match.what === "after-write-check") {
    const { rootRef, path, cwd, timeoutMs, executable, argv } = match;
    return { what: match.what, rootRef: [rootRef.kind, rootRef.id, rootRef.revision], path, cwd, timeoutMs, executable, argv };
  }
  return Object.fromEntries(Object.entries(match as Record<string, unknown>).filter(([, value]) => value !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}
/**
 * Owns remembered approvals and their Run lifetime; no effect dispatch or storage.
 *
 * With the App's permission port attached, a person's "allow and remember" is handed to the App (`recordGrant`) and
 * nothing is kept here: long-term grants live in one place. Run-bound rules stay here either way.
 */
export class RememberedRules {
  private readonly learned: PolicyRule[] = [];
  private readonly boundToRun = new Map<string, PolicyRule[]>();
  private readonly releasedRuns = new Set<string>();
  constructor(private readonly base: readonly PolicyRule[], private readonly permissions?: PermissionWiring) { }
  inForce = (proposal: EffectProposal, scoped: readonly PolicyRule[]): readonly PolicyRule[] => {
    /*
     * **只认这一轮的提案。** 来源是引擎在过门那一刻记的；没有来源的提案（App 直接准备的那
     * 一笔）一条都认不上——朝关着的方向错。
     */
    const run = proposal.origin?.run;
    const thisRun = run === undefined ? [] : (this.boundToRun.get(run) ?? []);
    return this.learned.length < 1 && scoped.length < 1 && thisRun.length < 1
      ? this.base
      : [...this.base, ...this.learned, ...thisRun, ...scoped];
  };
  /**
   * 人点了「允许（长期有效）」。没挂权限口：记进这台 Runtime；挂了：同一条覆盖范围交给 App 记，用的是这一笔**准备那一刻**
   * 定下的身份与根（`entry.permission`），交回的编号经 `granted` 记在这一笔上。App 记不上（抛错或 reject）只记一条诊断：
   * 这一笔照做，不重试。
   *
   * 记不成长期的退化为只批这一次（回 `once`，记一条 `permission-record-failed`）：说不出是谁（属于某一跑却没登记、落盘的
   * 旧记录没带身份）、这类动作没有权限目标（数据源改写）、路径没有稳定根。回来的是这次批准实际活多久。
   *
   * 约束：本方法在 `EffectChain` 串行写队列内被 `await`，因此 App 提供的 `recordGrant` 不可重入同一条链的异步写入口，
   * 否则会与写锁形成死锁。
   */
  applyRemember = async (
    entry: Held,
    remember: Readonly<{ scope: RuleScope; match?: RuleMatcher }> | undefined,
    atMs: number,
    granted: (grantId: string) => void | Promise<void>,
  ): Promise<"permanent" | "once"> => {
    if (remember === undefined) {
      return "once";
    }
    const rule = normalizeRule(this.rememberedRule(entry, remember));
    const wiring = this.permissions;
    if (wiring === undefined) {
      this.learned.push(rule);
      return "permanent";
    }
    const note = (why: string): void => wiring.onIssue("permission-record-failed", `This grant was not recorded: ${why}`);
    const failed = (error: unknown): void => note((error as Error | undefined)?.message ?? "the App gave no reason");
    const permission = entry.permission;
    const target = wiring.target(entry.proposal.subject, permission?.rootId, entry.proposal.kind);
    if (permission === undefined) {
      note("who asked for it could not be told, so it was allowed this once");
      return "once";
    }
    if (target === undefined) {
      note("this kind of action has no permission target, so it was allowed this once");
      return "once";
    }
    if (isRootlessPath(target)) {
      note("this path has no stable root, so it was allowed this once");
      return "once";
    }
    try {
      const recorded = await wiring.port.recordGrant({
        identity: permission.identity,
        target,
        kind: entry.proposal.kind,
        origin: "explicit_grant",
        coverage: coverageOf(rule),
        why: rule.why ?? "",
        at: atMs,
      });
      if (typeof recorded?.grantId === "string") {
        await granted(recorded.grantId);
      }
      return "permanent";
    } catch (error) {
      failed(error);
      return "once";
    }
  };
  /** 一次「记住」写成的那条规则：人点名的匹配器盖得住就用它，否则最窄那条（连同类别），带上批的沙箱能力。 */
  private rememberedRule(entry: Held, remember: Readonly<{ scope: RuleScope; match?: RuleMatcher }>): PolicyRule {
    /*
     * 人点名给的匹配器得**真的盖得住这一笔**，否则它记下的是一条和这次批准无关的规则；
     * 盖不住（或带无效空 `namePrefix`）就退回最窄的那条（连同类别）。
     */
    const invalidPrefix =
      remember.match?.what === "tool" &&
      remember.match.namePrefix !== undefined &&
      (typeof remember.match.namePrefix !== "string" || remember.match.namePrefix.length === 0);
    const own = !invalidPrefix && remember.match !== undefined && subjectMatches(remember.match, entry.proposal.subject)
      ? remember.match
      : undefined;
    return {
      source: remember.scope === "session" ? "runtime" : remember.scope,
      effect: "allow",
      standing: true,
      /*
       * **最窄那一条也带上这一笔的类别。** 同一个应用里批过一次能撤回的点击（改本机），
       * 不等于批过一次收不回的「发送」（改外部）——两笔的目标一模一样，差的正是类别；不
       * 带的话，一次「以后这样的点击别问我」就顺手把「发送」也放了过去。人点名给了匹配器
       * 的，那是他自己说的范围，这里不替他再收。
       */
      ...(own === undefined ? { kinds: Object.freeze([entry.proposal.kind]) } : {}),
      match: own ?? narrowestMatch(entry.proposal.subject, entry.proposal.kind),
      /*
       * **批的是哪种沙箱能力也记下来。** 对逃出沙箱 / 点名多要的那一笔点的头，才免得掉
       * 之后同样的那一问；沙箱里点的头不替人批沙箱外。
       */
      ...(entry.proposal.escalation === true ? { escalation: true } : {}),
      ...(entry.proposal.grants === undefined ? {} : { grants: frozenGrants(entry.proposal.grants) }),
      why: "A person allowed this and asked to be remembered.",
    };
  }
  remember: EffectChain['remember'] = (given: PolicyRule, options?: { readonly run?: ExactRef<"run"> }) => {
    const rule = normalizeRule(given);
    assertValidToolNamePrefixes([rule]);
    if (rule.effect !== "allow" || rule.standing !== true) {
      throw createPrologueError(
        "POLICY_RULE_INVALID",
        "Only a standing approval can be remembered from an approval.",
      );
    }
    const run = options?.run;
    if (run === undefined) {
      this.learned.push(rule);
      return;
    }
    if (run.kind !== "run" || typeof run.id !== "string" || run.id.length === 0) {
      throw createPrologueError("POLICY_RULE_INVALID", "An approval bound to a run needs that run's reference.");
    }
    // 那一轮已经到终态：绑上去也永远用不上，安全地什么都不做，不当成错误。
    if (this.releasedRuns.has(run.id)) return;
    // 冻一份：App 手里那个对象之后再改，改不到这一轮已经认下的东西。
    const frozen: PolicyRule = Object.freeze({
      ...rule,
      ...(rule.kinds === undefined ? {} : { kinds: Object.freeze([...rule.kinds]) }),
      ...(rule.match === undefined ? {} : { match: Object.freeze(structuredClone(rule.match)) }),
      ...(rule.grants === undefined ? {} : { grants: frozenGrants(rule.grants) }),
    });
    const list = this.boundToRun.get(run.id) ?? [];
    list.push(frozen);
    this.boundToRun.set(run.id, list);
  };
  remembered: EffectChain['remembered'] = () => {
    return Object.freeze([...this.learned]);
  };
  forget: EffectChain['forget'] = (match: RuleMatcher) => {
    const wanted = JSON.stringify(canonicalMatcher(match));
    let removed = 0;
    const sweep = (list: PolicyRule[]): void => {
      for (let index = list.length - 1;index >= 0;index -= 1) {
        const held = list[index]!.match;
        if (held !== undefined && JSON.stringify(canonicalMatcher(held)) === wanted) {
          list.splice(index, 1);
          removed += 1;
        }
      }
    };
    sweep(this.learned);
    for (const [run, list] of this.boundToRun) {
      sweep(list);
      if (list.length === 0) this.boundToRun.delete(run);
    }
    return removed;
  };
  releaseRun: EffectChain['releaseRun'] = (run: ExactRef<"run">) => {
    this.releasedRuns.delete(run.id);
    this.releasedRuns.add(run.id);
    while (this.releasedRuns.size > MAX_RELEASED_RUNS) {
      const oldest = this.releasedRuns.values().next().value;
      if (oldest === undefined) break;
      this.releasedRuns.delete(oldest);
    }
    const dropped = this.boundToRun.get(run.id)?.length ?? 0;
    this.boundToRun.delete(run.id);
    return dropped;
  };
}
