import { assertMatchingCachedProposal, assertSynchronousPreparation, createEffectPersistence, ReviewPublications, type ReviewMaterial, resolvePreparedDecision } from "./effect-persistence.js";
import type { DispatchPermit, DispatchProof, DispatchReceipt, SandboxGrants } from "../../host/core/index.js";
import {
  armBoundedTimeout,
  operationDigest, createPrologueError,
  mintRef,
  type ClockReading,
  type DeniedBy,
  type ExactRef,
} from "../../kernel/core/index.js";
import { EffectDispatch } from "./dispatch.js";
import { PendingEffects } from "./pending-effects.js";
import {
  createHeldPending,
  freezeOrigin,
  reviveHeldPending,
  viewPending,
  type EffectOrigin,
  type HeldPending
} from "./pending-state.js";
import { bindWhenSettled } from "./pending-wait.js";
import {
  createPendingBook,
  type Pending,
  type PendingLedger
} from "./pending.js";
import type { Posture } from "./posture.js";
import { isRootlessPath, readPermissionAnswer, type EffectPermission, type PermissionAnswer, type PermissionWiring } from "./permission-port.js";
import { RememberedRules } from "./remembered-rules.js";
import {
  evaluate,
  tightening,
  type EffectKind,
  type PolicyDecision,
  type PolicyOutcome,
  type PolicyRule,
  type PolicySubject,
  type PolicyTarget,
  type RuleMatcher
} from "./rules.js";
import type { StoredEffectRecord, StoredPolicy, UnreadablePolicyRow } from "./stored-policy.js";
import { pendingReadDamaged } from "./stored-policy.js";
import { fingerprintDigestOf, PolicyOrigins } from "./stored-policy-metadata.js";
import type { QuestionnaireLimits } from "./questionnaire.js";

export type { EffectOrigin };

/** Private composition capability; proposal origin is never permission authority. */
export interface EffectScopeAuthority {
  readonly id: string;
  readonly rules: readonly PolicyRule[];
  readonly active: () => boolean;
}

// Scoped facades retain the same ledger reader while overriding prepare and dispatch.
const dispatchObservers = new WeakMap<EffectChain["get"], {
  readonly listeners: Set<(id: string, entry: Held) => void>;
  readonly ledger: ReadonlyMap<string, Held>;
}>();

/**
 * Internal helper for `ToolInvoker`: observe non-read effects that enter `dispatching` on this chain
 * during one tool invocation, and report whether any matched effect is still `dispatching` or
 * `reconcile-required` when the invocation ends.
 */
export function observeDispatchedWrites(
  chain: Pick<EffectChain, "get">,
  match?: (origin: EffectOrigin | undefined) => boolean,
  includePriorInRun = false,
): { readonly dispatched: () => boolean; readonly hasUnknownOutcome: () => boolean; readonly dispose: () => void;
  readonly completed: () => readonly Pick<Effect, "ref" | "proposal">[] } {
  const source = dispatchObservers.get(chain.get);
  if (source === undefined) {
    return { dispatched: () => false, hasUnknownOutcome: () => false, dispose: () => undefined, completed: () => [] };
  }
  const seen = new Set<string>();
  const onDispatched = (id: string, entry: Held): void => {
    if (entry.proposal.kind === "read") return;
    if (match !== undefined && !match(entry.proposal.origin)) return;
    seen.add(id);
  };
  const { listeners } = source;
  // Only a goal set after admission needs a one-time catch-up. Ordinary tool tracking remains forward-only.
  if (includePriorInRun && match) {
    for (const [id, entry] of source.ledger) {
      if (entry.state === "completed" || entry.state === "dispatching" || entry.state === "reconcile-required") onDispatched(id, entry);
    }
  }
  listeners.add(onDispatched);
  return {
    dispatched: () => seen.size > 0,
    completed() {
      const completed: Pick<Effect, "ref" | "proposal">[] = [];
      for (const id of seen) {
        const effect = chain.get(mintRef("effect", id));
        if (effect?.state === "completed") completed.push({ ref: effect.ref, proposal: effect.proposal });
      }
      return completed;
    },
    hasUnknownOutcome(): boolean {
      for (const id of seen) {
        const current = chain.get(mintRef("effect", id));
        if (current !== undefined && (current.state === "dispatching" || current.state === "reconcile-required")) {
          return true;
        }
      }
      return false;
    },
    dispose(): void {
      listeners.delete(onDispatched);
    },
  };
}

/**
 * 副作用的唯一一条门。
 *
 * ```text
 * 准备 → 策略求交 → 需要时等人 → Host 再检查 → 派出栅栏 → 最多一次 → 回执/对账
 * ```
 *
 * 写文件、跑命令、工具出网、改数据库、对外投递都从这里过。
 * **模型出网不在这条链上**（见 `engines/agent/modes.md`：两者分开计数）。
 */
export type EffectState =
  | "prepared"
  | "awaiting-approval"
  | "authorized"
  | "dispatching"
  | "completed"
  | "denied"
  | "cancelled"
  | "failed"
  | "reconcile-required";

export interface EffectProposal {
  /** Only the trusted application submission boundary sets this. Engine proposals have their own executor. */
  readonly executor?: "app";
  readonly kind: EffectKind;
  /** 这一笔动的是什么。**有类型的**——见 `PolicySubject`。 */
  readonly subject: PolicySubject;
  /**
   * 从哪来。**不进指纹**——同一笔动作换个角色提仍是同一笔，而指纹
   * 是「这是不是同一笔」的判据。
   *
   * 归属里引擎盖的几项（`toolCall`、`modelCall`、`step`）同理不进指纹：同一个指纹第二次来，回的是已有的那一笔，
   * **它身上留的是第一次提的那份归属**——后来者的调用编号、模型调用、板上步骤都不会补上去，也不会改写。
   */
  readonly origin?: EffectOrigin;
  /** 这一笔要逃出沙箱。见 `PolicyTarget.escalation`。 */
  readonly escalation?: boolean;
  /** 这一笔在沙箱内点名再要的路径或网络。见 `PolicyTarget.grants`。 */
  readonly grants?: SandboxGrants;
  /** 给人看的提案。不含密钥和不必需正文。 */
  readonly summary: string;
  /** 输入指纹。**同一键同一内容只准备一次**，不新长版本。 */
  readonly inputFingerprint: string;
  /**
   * 不可变审查资源引用。副作用主人在等待通知前发布；链只保留关联，
   * 不解析工作区业务、不复制正文。没有/读不到就不能假装可审查。
   */
  readonly reviewRef?: ExactRef<"resource">;
  /** 等人的存活时间。**不给（或非有限数）就永不过期**；只有 App 给的有限值才计时，到点按拒绝收口。 */
  readonly approvalTtlMs?: number;
  /** Structured UI action snapshot (display/review metadata only; text actions hold only resource refs, never plaintext). */
  readonly uiProposal?: import("./stored-policy-types.js").UiProposalSnapshot;
}

export interface Effect {
  readonly ref: ExactRef<"effect">;
  readonly state: EffectState;
  readonly proposal: EffectProposal;
  readonly decision: PolicyDecision;
  readonly pending: Pending | undefined;
  /** 实际准备时刻。墙钟，不从 TTL 反推。 */
  readonly preparedAtMs: number;
  /**
   * 这一笔靠 App 的哪条授权放行：求值时盖得住的那条候选，或人「允许并记住」后 App 记下交回的编号。
   * 只在挂了权限口时才有；随这一笔落盘，App 撤销这一条（`onRevoked`）时据此找到它。
   */
  readonly grantId?: string;
  /**
   * 这一笔是**人确认、或 App 查明已经发生**才收成 `completed` 的（`person-confirmed-happened`、`app-confirmed-happened`），
   * 没有 Host 回执。审计据此分得清「Host 说做成了」「人说做成了」「App 查明做成了」。`why` 是给出它的 App 带的话。
   */
  readonly confirmedBy?: EffectConfirmation;
  /** Only on a denied effect: `person` when a person said no, otherwise `policy` (a rule, or an approval nobody answered). */
  readonly deniedBy?: DeniedBy;
}

/** 一笔结果未知的写，谁说它已经发生：人，或 App 按自己的记录查明。由给出它的 App 担保，SDK 核不了。 */
export interface EffectConfirmation {
  readonly by: "person" | "app";
  readonly why?: string;
}

/**
 * 收口用的证明：Host 认的那三种，加上 App 自己查明已经发生（比如它自己的任务板上已经有了这次派活）。和人确认一样收成
 * 成功、没有 Host 回执；账上分得清是谁说的。Host 那一行只记发生了没有，不记是谁说的。
 */
export type EffectProof = DispatchProof | { readonly kind: "app-confirmed-happened"; readonly why?: string };
/** 说它已经发生的是谁。Host 回执和「没发生」不算。 */
export const confirmedHappenedBy = (proof: EffectProof | undefined): EffectConfirmation["by"] | undefined =>
  proof?.kind === "person-confirmed-happened" ? "person" : proof?.kind === "app-confirmed-happened" ? "app" : undefined;

/**
 * 外面那一层对这一笔知道的事。
 *
 * **一次动作只准备一笔，由副作用的主人准备**（见需求 `chain.md` 的
 * 「一次动作一笔」）。经手的中间层——Tool 那道经纪人就是——不另起一笔，
 * 只把这几件**只有它知道**的事递下来。
 */

export interface EffectGate {
  /**
   * 外层那套规则想把这一笔收到多紧。**只能加严**，和钩子同一条规矩。
   *
   * 不给 = **没意见**。这里要的是「想不想收紧」，不是「这一笔准不准」
   * ——见 `tightening`。
   */
  readonly restrict?: PolicyOutcome;
  /** 谁在要。**主人不知道这个**：它不认识 Run，也不认识角色。 */
  readonly origin?: EffectOrigin;
  /** 这个问题能站多久。不给就永不过期（链没有默认倒计时）。 */
  readonly approvalTtlMs?: number;
  /**
   * 这一笔落到等人上了：**发事件，然后停下来等**。
   *
   * 停哪条循环是调用方的事——链不认识循环，主人也没有循环可停。不给
   * 就不等：那时 `dispatch` 会因为没授权失败，和 App 自己直接调这几个
   * 入口时一样。
   *
   * **醒不等于被批准。** 回来的是那一笔当时的状态。
   */
  readonly awaitApproval?: (effect: Effect, now: ClockReading) => Promise<Effect>;
}

/** Host 在执行前重新核对当前事实。返回 `false` 就是不执行。 */
export type HostRecheck = (effect: Effect) => Promise<boolean> | boolean;

/** 真正动手的那一下。抛出去表示失败；结果未知要抛 `reconcile`。 */
export type EffectRun = (effect: Effect, late: (outcome: Promise<LateOutcome>) => void) => Promise<void>;

/**
 * How a change turned out whose caller had already stopped waiting, from the one that carried it out. `happened` and
 * `not-happened` are facts it holds, never a guess: anything less is `unknown`, and the change stays for a person to check.
 */
export type LateOutcome = "happened" | "not-happened" | "unknown";

export interface EffectReceipt {
  readonly ref: ExactRef<"effect">;
  readonly state: EffectState;
  /** 派出过几次。**最多一次**——这是硬约束，不是统计。 */
  readonly dispatches: number;
}

export interface EffectChain {
  evaluate(proposal: EffectProposal): PolicyDecision;
  restriction(proposal: EffectProposal): PolicyOutcome | undefined;
  /**
   * 准备。**这一步目标副作用次数为零**，也不签发批准或派出名额。
   * 持久提交完成前不返回、不公布可批准状态。
   * assertCurrent 是进程内同步检查，在原队列及最终 Host 提交前执行，不保存进提案。
   */
  prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome, assertCurrent?: () => void, review?: ReviewMaterial): Promise<Effect>;
  get(ref: ExactRef<"effect">): Effect | undefined;
  /**
   * 还没落定的那些：**已经派出、结果未知**的。
   *
   * 崩溃之后要列得出来——这一类不能自动重派，也不能当成没发生过。
   */
  openEffects(): readonly Effect[];
  /**
   * 挂在这些来源上的审阅资源（只看手里的记录，含已结束的）：`origin.session` 是这条会话，或 `origin.run` 是这几跑之一。
   * 带上提案的 `origin.run`，让调用方认得出哪一份还被别的会话的同一跑握着。不读盘、不改任何状态。会话清除用它撤审阅。
   */
  reviewsOf(input: { readonly session: string; readonly runs: ReadonlySet<string> }): readonly { readonly id: string; readonly run?: string }[];
  find(inputFingerprint: string): Effect | undefined;
  /** 回答等人。授权与否由等人账说，不由调用方猜。关联审批一次提交。 */
  readonly pendings: PendingLedger;
  /**
   * 跨时间的那一类（还在跑的后台命令、交互进程……）登记它是靠哪一笔放行的：那一笔所靠的 App 授权被撤（`onRevoked`）时
   * 叫一次 `stop`。授权早已撤掉的立刻叫。回来的是退订。没挂权限口时什么都不记（也就永远不会叫）。
   */
  stopOnRevoke(ref: ExactRef<"effect">, stop: () => void): () => void;
  /** 派出。Host 先复核，回来后重核，再同步占名额，最多执行一次。 */
  dispatch(
    ref: ExactRef<"effect">,
    input: {
      readonly recheck: HostRecheck;
      readonly run: EffectRun;
      /**
       * 这一下最多跑多久（毫秒）。派出许可的有效期跟着它走（再加一段缓冲）；不给按一分钟。只是给 Host 的提示：
       * 跑得比它久的照样收得了口。
       */
      readonly timeoutMs?: number;
    },
  ): Promise<EffectReceipt>;
  /** 取消尚未派出的。**已派出的不能用取消冒充没执行。** */
  cancel(ref: ExactRef<"effect">): Promise<Effect>;
  inspectDispatch(ref: ExactRef<"effect">): Promise<DispatchReceipt>;
  reconcile(ref: ExactRef<"effect">, proof: EffectProof): Promise<Effect>;
  /**
   * 记下一条人批过的规则（只收带 `standing` 的 `allow`；旧的 `approved` 按 `normalizeRule` 读）。
   *
   * 给了 `run` 就**只活这一轮**：只认 `origin.run` 正好是这一次的提案；不落盘，不进
   * `remembered()`；这一轮走到终态时由装配根 `releaseRun` 扔掉。对已经结束的那一轮，它什么都不做。
   *
   * **按来源认是安全的，因为它只会更窄**：同一条规则不绑，就是给所有提案的；绑了，伪造来源
   * 的人拿到的也不会多于不绑时本来就给出去的。没有来源的提案一律不认。
   */
  remember(rule: PolicyRule, options?: { readonly run?: ExactRef<"run"> }): void;
  /**
   * 记住的、**活到 Runtime 关掉**的那几条——App 拿去落盘到 user / project 的。只活一轮的不在这里。
   * 挂了权限口时，人「允许并记住」的交给 App 记（`recordGrant`），不在这里。
   */
  remembered(): readonly PolicyRule[];
  /**
   * 收回记住的批准：匹配条件**完全相同**的那几条从此不再算数。回来的是收回了几条。
   *
   * 只碰人记住的那一档——App 装配时给的规则、组织和项目的地板都不在这里；人「以后别再问我」
   * 说过的，人也得说得回来，而不是只能重启。只活一轮的那几条也一样收得回。
   */
  forget(match: RuleMatcher): number;
  /** 这一轮结束了：绑在它上面的「只这一轮」批准全部扔掉，回来扔了几条。装配根每次 Run 终态叫一次；长期批准不动。 */
  releaseRun(run: ExactRef<"run">): number;
  /** 这一轮的收场：关掉它还开着的等待（有无等待者都关，关联审批跟着取消）、取消它已批未派的。幂等；结果未知的照旧对账。 */
  endRun(run: ExactRef<"run">): Promise<void>;
  /** 可选取消信号结束原未派出提案；持久成功后才唤醒等待。 */
  whenSettled(ref: ExactRef<"effect">, now: ClockReading, signal?: AbortSignal): Promise<Effect>;
  /**
   * 把落盘里的 Effect/Pending 读回现役账。不请求模型、不执行目标、
   * 不重建旧闭包。派出意图按 Host inspectDispatch 分类。
   */
  hydrate(now: ClockReading): Promise<void>;
  /** 等待那一种整种列不出来（存储读不了）。单条坏行不在这里，见 `unreadableRecords`。 */
  readonly pendingRecoveryIssue: Error | undefined;
  /** 效果那一种整种列不出来（存储读不了）：说不清哪条会话有没有未知写。单条坏行不在这里，见 `unreadableRecords`。 */
  readonly effectRecoveryIssue: Error | undefined;
  /**
   * 启动读回时单独跳过的坏行（读不出、或和别的记录对不上），还没被 `clearUnreadable` 清掉的那几条。别的记录照常读回、
   * 照常可用；`unknownOutcome` 的那几笔效果按「结果未知的写」处理——它所在的会话树停写、子任务与板上的尝试按有未知写
   * 收，直到清掉。说不出归属（`session` 没有）的按每一棵树都算。
   */
  unreadableRecords?(): readonly UnreadableRecord[];
  /**
   * App 收口一条坏行：从盘上清掉它，挂在它上面的停写随之解除。可能是一笔结果未知的写（`unknownOutcome`）时要 App 担保
   * 的证明（`known-not-happened`、`person-confirmed-happened` 或 `app-confirmed-happened`，和 `reconcile` 同一种担保，SDK 核不了），别的不要证明。
   * 不是坏行（或已经清掉）就什么都不做。
   */
  clearUnreadable?(ref: ExactRef<"effect"> | ExactRef<"pending">, proof?: EffectProof): Promise<void>;
  /**
   * 当前作用域内已有 Effect 的只读恢复快照，含仍打开、未知与已结束的原记录。
   * 关联 Pending 保留原引用、真实终态、来源和时刻；不把结束等待装回可回答集合。
   */
  readRecovery(scope?: { readonly session: string }): Promise<EffectRecoveryReport>;
}

/** 一条读不出来的效果或等待记录（坏行）：编号，和元数据里还读得出的归属。不带正文。 */
export interface UnreadableRecord {
  readonly kind: "effect" | "pending";
  readonly id: string;
  readonly session?: string;
  readonly run?: string;
  /**
   * 说不清它是不是一笔已经派出、结果未知的写：元数据读不出，或记着已派出 / 待对账、又不是读。是就按未知写处理
   * （底线 #3：读不出不等于没发生）。等待永远是 `false`。
   */
  readonly unknownOutcome: boolean;
  /**
   * 它的正文钥匙解不开，而这一类里别的正文也一条都没解开：分不清是它真坏了还是钥匙暂时不在（钥匙串锁着、换了机器），
   * 这一类整本按读不出算。**带这个标记的可能是健康记录**——清掉就再也读不回来了。先修钥匙 / 重启再看；
   * 确认是真坏的密文再清。这样的几条都清掉之后整本放行。没有这个标记的是单条坏行。
   */
  readonly whole?: true;
}

export interface EffectRecoveryReport {
  readonly effects: readonly Effect[];
  readonly unavailable: readonly {
    readonly kind: "pending" | "effect";
    readonly why: string;
    /** 单条坏行时是它的编号（交给 `resolveUnreadable`）；整种列不出来时没有。 */
    readonly id?: string;
    /** 坏行元数据里读得出的归属。 */
    readonly session?: string;
    readonly run?: string;
  }[];
}

export interface DispatchAuthority {
  openDispatch(input: {
    readonly fingerprint: string;
    readonly policyReceipt: string;
    readonly ttlMs: number;
  }): Promise<DispatchPermit>;
  closeDispatch(input: { readonly permit: DispatchPermit; readonly ok: boolean }): Promise<DispatchReceipt>;
  inspectDispatch(input: { readonly fingerprint: string }): Promise<DispatchReceipt>;
  settleDispatch(input: {
    readonly fingerprint: string;
    readonly proof: DispatchProof;
  }): Promise<DispatchReceipt>;
}

export interface Held {
  state: EffectState;
  proposal: EffectProposal;
  decision: PolicyDecision;
  pendingRef: ExactRef<"pending"> | undefined;
  dispatches: number;
  preparedAtMs: number;
  /** Who caused a denied state (human rejection vs policy refusal). */
  deniedBy?: DeniedBy;
  /** 准备那一刻定下的「谁、在哪个根上」（挂了权限口才有）。之后问 App、交给 App 记只读它。 */
  readonly permission?: EffectPermission;
  /** 这一笔靠的 App 授权（见 `Effect.grantId`）。 */
  readonly grantId?: string;
  /** 见 `Effect.confirmedBy`。 */
  readonly confirmedBy?: EffectConfirmation;
  /**
   * 派出前被 `dispatchHold` 撤掉的（会话树停写）。人或 App 撤掉的那一笔同一指纹不复活；这一种不算人撤的，收口之后
   * 同一件事再来是新的一笔。只在本进程里有意义（按指纹复用只在同一跑里），不落盘。
   */
  readonly heldBack?: true;
}

/** One storage address per App request, even when two owners first submit concurrently.
 * The key is only an address. Reuse still compares the complete proposal in the ledger. */
async function appOperationId(fingerprint: string): Promise<string> {
  return "app-" + await operationDigest(fingerprint);
}

/** 收下一份提案：归属过 `freezeOrigin` 的判据（不合规就 `EFFECT_ORIGIN_INVALID`），空归属不留。 */
function isolateProposal(proposal: EffectProposal): EffectProposal {
  const { origin: given, approvalTtlMs, uiProposal, ...rest } = proposal;
  const reviewRef = proposal.reviewRef;
  const origin = freezeOrigin(given);
  const frozenUi = uiProposal === undefined ? undefined : Object.freeze({
    surface: uiProposal.surface,
    action: Object.freeze(structuredClone(uiProposal.action)),
    ...(uiProposal.irreversible === undefined ? {} : { irreversible: uiProposal.irreversible }),
  });
  return {
    ...rest,
    subject: isolateSubject(proposal.subject),
    // 非有限数的期限 = 没有期限，不落成 JSON `null`。
    ...(approvalTtlMs === undefined || !Number.isFinite(approvalTtlMs) ? {} : { approvalTtlMs }),
    ...(origin === undefined ? {} : { origin }),
    ...(frozenUi === undefined ? {} : { uiProposal: frozenUi }),
    ...(reviewRef === undefined
      ? {}
      : { reviewRef: mintRef(reviewRef.kind, reviewRef.id, reviewRef.revision) }),
  };
}

function isolateSubject(subject: PolicySubject): PolicySubject {
  if (subject.what === "path") {
    return { what: "path", segments: [...subject.segments] };
  }
  if (subject.what === "command") {
    return { what: "command", executable: subject.executable, argv: [...subject.argv],
      ...(subject.executionMode && { executionMode: subject.executionMode }),
      ...(subject.afterWrite && { afterWrite: { ...subject.afterWrite, rootRef: { ...subject.afterWrite.rootRef } } }) };
  }
  if (subject.what === "network") {
    return { what: "network", origin: subject.origin };
  }
  if (subject.what === "tool") {
    return { what: "tool", name: subject.name, input: subject.input };
  }
  if (subject.what === "surface") {
    return { what: "surface", surface: subject.surface, scope: subject.scope, action: subject.action };
  }
  return { what: "other", label: subject.label };
}

function isolateRecoveryProposal(proposal: EffectProposal): EffectProposal {
  const reviewRef = proposal.reviewRef;
  const origin = proposal.origin;
  return {
    ...proposal,
    subject: isolateSubject(proposal.subject),
    ...(origin === undefined ? {} : { origin: { ...origin } }),
    ...(reviewRef === undefined
      ? {}
      : { reviewRef: mintRef(reviewRef.kind, reviewRef.id, reviewRef.revision) }),
  };
}

function isolateRecoveryPending(id: string, entry: HeldPending): Pending {
  const effectRef = entry.effectRef;
  const origin = entry.origin;
  return {
    ref: mintRef("pending", id),
    kind: entry.kind,
    state: entry.state,
    why: entry.why,
    options: entry.options.map((one) => ({ index: one.index, label: one.label })),
    questions: entry.questions.map((one) => ({
      index: one.index,
      prompt: one.prompt,
      options: one.options.map((option) => ({ index: option.index, label: option.label })),
      ...(one.multiple === undefined ? {} : { multiple: one.multiple }),
      ...(one.allowOther === undefined ? {} : { allowOther: one.allowOther }),
    })),
    effectRef:
      effectRef === undefined ? undefined : mintRef(effectRef.kind, effectRef.id, effectRef.revision),
    origin: origin === undefined ? undefined : { ...origin },
    ...(entry.expiresAtMs === undefined ? {} : { expiresAtMs: entry.expiresAtMs }),
    preparedAtMs: entry.preparedAtMs,
  };
}

function isolateRecoveryEffect(id: string, entry: Held, pending: Pending | undefined): Effect {
  return {
    ref: mintRef("effect", id),
    state: entry.state,
    proposal: isolateRecoveryProposal(entry.proposal),
    decision: { ...entry.decision },
    pending,
    preparedAtMs: entry.preparedAtMs,
    ...(entry.grantId === undefined ? {} : { grantId: entry.grantId }),
    ...(entry.confirmedBy === undefined ? {} : { confirmedBy: { ...entry.confirmedBy } }),
    ...(entry.state === "denied" ? { deniedBy: entry.deniedBy ?? "policy" } : {}),
  };
}

/** App 撤了这一笔所靠的授权：它不再是一次批准。 */
const REVOKED: PolicyDecision = Object.freeze({
  outcome: "deny",
  reason: "rule-deny",
  why: "The App revoked the grant this effect relied on.",
});

function storedDecision(decision: PolicyDecision): PolicyDecision {
  if (decision.detail === undefined) return decision;
  const { detail: _detail, ...rest } = decision;
  return rest;
}

function sourceWhy(error: unknown): string {
  const row = error as { safeMessage?: string; message?: string } | undefined;
  return row?.safeMessage ?? row?.message ?? "that source could not be read";
}

function asStoredProposal(proposal: EffectProposal): StoredEffectRecord["proposal"] {
  return {
    kind: proposal.kind,
    ...(proposal.executor && { executor: proposal.executor }),
    subject: proposal.subject,
    origin: proposal.origin,
    escalation: proposal.escalation,
    grants: proposal.grants,
    summary: proposal.summary,
    inputFingerprint: proposal.inputFingerprint,
    reviewRef: proposal.reviewRef,
    approvalTtlMs: proposal.approvalTtlMs !== undefined && Number.isFinite(proposal.approvalTtlMs) ? proposal.approvalTtlMs : undefined,
    ...(proposal.uiProposal === undefined ? {} : { uiProposal: proposal.uiProposal }),
  };
}

export function fromStoredProposal(proposal: StoredEffectRecord["proposal"]): EffectProposal {
  return {
    kind: proposal.kind,
    ...(proposal.executor && { executor: proposal.executor }),
    subject: proposal.subject,
    summary: proposal.summary,
    inputFingerprint: proposal.inputFingerprint,
    ...(proposal.origin === undefined ? {} : { origin: proposal.origin }),
    ...(proposal.escalation === undefined ? {} : { escalation: proposal.escalation }),
    ...(proposal.grants === undefined ? {} : { grants: proposal.grants }),
    ...(proposal.reviewRef === undefined ? {} : { reviewRef: proposal.reviewRef }),
    ...(proposal.approvalTtlMs === undefined ? {} : { approvalTtlMs: proposal.approvalTtlMs }),
    ...(proposal.uiProposal === undefined ? {} : { uiProposal: proposal.uiProposal }),
  };
}

/** 一条坏行在链里的样子：给外面看的那一份，加上清掉它、认出同一指纹要用的两样。 */
interface HeldUnreadable {
  readonly record: UnreadableRecord;
  readonly version?: number;
  readonly fingerprintDigest?: string;
}

type UnreadableRow = Pick<UnreadablePolicyRow, "kind" | "id" | "session" | "run">;

const SETTLED_EFFECT_STATES: ReadonlySet<string> = new Set(["completed", "failed", "denied", "cancelled"]);
const UNSENT_EFFECT_STATES: ReadonlySet<string> = new Set(["prepared", "awaiting-approval", "authorized"]);

/**
 * 一条读不出的效果是不是可能已经派出、结果未知的写。元数据和正文同一笔落盘，元数据读得出时按它判：记着已了结的、
 * 记着没派出过的、读，都不是；元数据读不出（状态、档位不明）一律算是——读不出不等于没发生（底线 #3）。
 */
function unknownOutcomeOf(row: UnreadablePolicyRow): boolean {
  if (row.kind !== "effect" || row.effectKind === "read") return false;
  if (row.state !== undefined && SETTLED_EFFECT_STATES.has(row.state)) return false;
  return !(row.state !== undefined && UNSENT_EFFECT_STATES.has(row.state) && row.dispatches === 0);
}

export function createEffectChain(input: {
  readonly newId: () => string;
  readonly scopeAuthority?: { get(request: object): EffectScopeAuthority | undefined };
  readonly rules: readonly PolicyRule[];
  /** 问卷的上界（`config.tool.questionnaire`）。不给就是 `QUESTIONNAIRE_LIMITS`。 */
  readonly questionnaireLimits?: QuestionnaireLimits;
  readonly posture: Posture;
  readonly approval?: import("./approval-policy.js").ApprovalStance;
  readonly store?: StoredPolicy;
  /** Supplied by Runtime from the same handshake as ScopedStorage. */
  readonly appId?: string;
  readonly authority?: DispatchAuthority;
  /**
   * 原 Review 是否仍可读。由装配根接 Resource 主人，链不解析正文。
   * 缺原 Review 的待审不能当成可批准的完整操作。
   */
  readonly reviewAvailable?: (ref: ExactRef<"resource">) => boolean | Promise<boolean>;
  /** App 的统一权限服务。不给就是原来的样子：长期批准记在这台 Runtime 里。 */
  readonly permissions?: PermissionWiring;
  /**
   * 派出前最后一道「现在不许派」：装配根给（一棵会话树里有结果未知的写时，那棵树里的改写都先停着）。回一句原因就是
   * 现在不派——这一笔撤成 `cancelled`、Host 那边一行都不开、抛 `EFFECT_PAUSED_FOR_RECONCILE`。每一次派出（普通的、
   * 主人自己派的、排队等租约之后的）都过这里。不给就是不停。
   */
  readonly dispatchHold?: (effect: Effect) => string | undefined;
  /**
   * 派出之后已知的结果（做完、明确失败）重试一次仍没落上盘：报给装配根记一笔。内存里照样是那个结果，不进对账；
   * 盘上留着 `dispatching`，重启时按 Host 派出栅栏重新分类。不给就只是不报。
   */
  readonly onDispatchStoreFailure?: (id: string, error: unknown) => void;
}): EffectChain {
  const remembered = new RememberedRules(input.rules, input.permissions);
  /**
   * 问 App 这一笔：同步、不等。抛错当成 App 回了「问」（`neverPrompt` 下即拒），记一条诊断，绝不放行。
   *
   * `permission` 是这一笔准备那一刻定下的身份与根。属于某一跑、却说不出是谁的（那一跑没登记，或落盘的旧记录没带身份），
   * 不拿 Runtime 级身份顶替：不问 App，按「问人」处理。没有稳定根的路径：App 交回的候选盖不住它（`deny` / `ask` /
   * 直接 `allow` 照常）。
   */
  const askApp = (proposal: EffectProposal, permission: EffectPermission | undefined): (() => PermissionAnswer | undefined) | undefined => {
    const wiring = input.permissions;
    if (wiring === undefined) return undefined;
    return () => {
      const target = wiring.target(proposal.subject, permission?.rootId, proposal.kind);
      if (target === undefined) return undefined;
      if (permission === undefined) return { outcome: "ask", why: "Who is asking for this could not be told, so this needs an answer." };
      const origin = proposal.origin;
      let answer: PermissionAnswer | undefined;
      try {
        answer = readPermissionAnswer(wiring.port.check({
          identity: permission.identity,
          target,
          kind: proposal.kind,
          ...(proposal.escalation === true ? { escalation: true } : {}),
          ...(proposal.grants === undefined ? {} : { grants: proposal.grants }),
          ...(origin?.session === undefined || origin.run === undefined ? {} : { origin: { session: origin.session, run: origin.run } }),
        }));
      } catch (error) {
        wiring.onIssue("permission-check-failed", `The App's permission check failed: ${(error as Error | undefined)?.message ?? "unknown reason"}`);
        return { outcome: "ask", why: "The App's permission check failed, so this needs an answer." };
      }
      if (answer?.outcome !== "candidates") return answer;
      // 候选在 SDK 一侧再筛一道：没有稳定根的路径谁也盖不住；App 撤过的那几条（它的缓存可能还没跟上）不再算数。
      return {
        outcome: "candidates",
        candidates: isRootlessPath(target) ? [] : answer.candidates.filter((one) => !revoked.has(one.grantId)),
      };
    };
  };
  /** 一笔提案按这一刻的规则怎么判：记住的、这一跑作用域里的规则、App 的权限口，加上 Runtime 的审批档。 */
  const decide = (proposal: EffectProposal, permission: EffectPermission | undefined, scope = scopeOf(proposal)): PolicyDecision => {
    return evaluate(remembered.inForce(proposal, scope?.rules ?? []), targetOf(proposal), input.posture, input.approval, askApp(proposal, permission));
  };
  /** 这一刻按提案归属查到的身份与根（没挂权限口时没有）。 */
  const located = (proposal: EffectProposal): EffectPermission | undefined => input.permissions?.locate(proposal.origin);
  /** App 撤过的授权（本进程里）。重启后靠落盘的「已拒」，以及 App 之后的 `check` 不再交回它。 */
  const revoked = new Set<string>();
  /** 跨时间登记：一笔 Effect 的编号 → 它所靠的授权被撤时要叫的那几个 `stop`。 */
  const holds = new Map<string, Set<() => void>>();
  const effectScopes = new Map<string, EffectScopeAuthority>();
  const scopeOf = (request: object): EffectScopeAuthority | undefined => {
    const scope = input.scopeAuthority?.get(request);
    if (scope !== undefined && !scope.active()) throw createPrologueError("EFFECT_NOT_AUTHORIZED", "This Run's trusted grants expired.");
    return scope;
  };
  const waiters = new Map<string, ((effect?: Effect) => void)[]>();
  // Share the original store for read-only history; linked mutations below still commit together.
  const book = createPendingBook(input.newId, input.store, input.questionnaireLimits);
  const held = new Map<string, Held>();
  const origins = new PolicyOrigins();
  const byFingerprint = new Map<string, Set<string>>();
  const indexFingerprint = (fingerprint: string, id: string): void => {
    let ids = byFingerprint.get(fingerprint);
    if (ids === undefined) {
      ids = new Set<string>();
      byFingerprint.set(fingerprint, ids);
    }
    ids.add(id);
  };
  const findReusableByFingerprint = (
    fingerprint: string,
    origin: EffectOrigin | undefined,
  ): { readonly id: string; readonly entry: Held } | undefined => {
    const ids = byFingerprint.get(fingerprint);
    if (ids === undefined || ids.size === 0) return undefined;
    const list = [...ids];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const candidateId = list[i]!;
      const candidate = held.get(candidateId);
      if (
        candidate !== undefined &&
        candidate.proposal.origin?.session === origin?.session &&
        candidate.proposal.origin?.run === origin?.run &&
        candidate.heldBack !== true
      ) {
        return { id: candidateId, entry: candidate };
      }
    }
    return undefined;
  };
  let pendingRecoveryIssue: Error | undefined;
  let effectRecoveryIssue: Error | undefined;
  /** 启动读回时单独跳过的坏行，键是「种类:编号」。`clearUnreadable` 清掉之前一直在。 */
  const unreadable = new Map<string, HeldUnreadable>();
  const noteUnreadable = (row: UnreadablePolicyRow, unknownOutcome = unknownOutcomeOf(row)): void => {
    unreadable.set(`${row.kind}:${row.id}`, {
      record: Object.freeze({ kind: row.kind, id: row.id, unknownOutcome,
        ...(row.session === undefined ? {} : { session: row.session }), ...(row.run === undefined ? {} : { run: row.run }),
        ...(row.whole === true ? { whole: true as const } : {}) }),
      ...(row.version === undefined ? {} : { version: row.version }),
      ...(row.fingerprintDigest === undefined ? {} : { fingerprintDigest: row.fingerprintDigest }),
    });
  };
  /** 读不出的那一笔效果，或指纹摘要相同的那一笔：报它读不出，不当成没有（不让同一件事借「没有」再来一遍）。 */
  const unreadableEffect = (match: (one: HeldUnreadable) => boolean): Error | undefined => {
    for (const one of unreadable.values()) {
      if (one.record.kind === "effect" && match(one)) {
        return createPrologueError("STORAGE_RECONCILE_REQUIRED",
          `The stored record of effect ${one.record.id} could not be read; it was not treated as missing. Settle it with effects.resolveUnreadable.`);
      }
    }
    return undefined;
  };
  let writes = Promise.resolve();
  let hydrated = false;

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = writes.then(work, work);
    writes = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const nowPlus = (reading: ClockReading, ms: number): ClockReading => ({
    wallTimeMs: reading.wallTimeMs,
    monotonicMs: reading.monotonicMs + ms,
  });

  const targetOf = (proposal: EffectProposal): PolicyTarget => ({
    kind: proposal.kind,
    subject: proposal.subject,
    ...(proposal.escalation === undefined ? {} : { escalation: proposal.escalation }),
    ...(proposal.grants === undefined ? {} : { grants: proposal.grants }),
  });

  const wake = (id: string, effect: Effect): void => {
    const list = waiters.get(id);
    if (list === undefined) {
      return;
    }
    waiters.delete(id);
    for (const resolve of list) {
      resolve(effect);
    }
  };

  const assertScope = (id: string, request: object): void => {
    const expected = effectScopes.get(id);
    const actual = scopeOf(request);
    if (expected !== actual || (expected === undefined && held.get(id)?.proposal.inputFingerprint.startsWith("@run-scope:"))) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "This effect belongs to a different or expired Run authority.");
    }
  };

  const view = (id: string, entry: Held): Effect => {
    const grantId = entry.grantId;
    return {
      ref: mintRef("effect", id),
      state: entry.state,
      proposal: isolateProposal(entry.proposal),
      decision: { ...entry.decision },
      pending: entry.pendingRef === undefined ? undefined : book.public.get(entry.pendingRef),
      preparedAtMs: entry.preparedAtMs,
      ...(grantId === undefined ? {} : { grantId }),
      ...(entry.confirmedBy === undefined ? {} : { confirmedBy: entry.confirmedBy }),
      ...(entry.state === "denied" ? { deniedBy: entry.deniedBy ?? "policy" } : {}),
    };
  };

  const snapshot = (id: string, entry: Held): StoredEffectRecord => ({
    id,
    state: entry.state,
    proposal: asStoredProposal(entry.proposal),
    // App 拒绝带的载荷不落盘：它是 App 自己的不透明值，未必写得成 JSON。
    decision: storedDecision(entry.decision),
    pendingId: entry.pendingRef?.id,
    dispatches: entry.dispatches,
    preparedAtMs: entry.preparedAtMs,
    permission: entry.permission,
    grantId: entry.grantId,
    confirmedBy: entry.confirmedBy,
    deniedBy: entry.deniedBy,
  });

  const persist = createEffectPersistence({ store: input.store, snapshot, notifyFailure: (id, error) => book.notifyFailure(id, error) });

  const sourceUnavailable = (issue: Error | undefined, present: boolean): void => {
    if (!present && issue !== undefined) {
      throw issue;
    }
  };

  const originalReviewAvailable = async (
    ref: ExactRef<"resource"> | undefined,
  ): Promise<boolean> => {
    if (ref === undefined || input.reviewAvailable === undefined) {
      return true;
    }
    try {
      return Boolean(await input.reviewAvailable(ref));
    } catch {
      return false;
    }
  };

  const rejectIfReviewUnavailable = async (entry: Held): Promise<void> => {
    if (await originalReviewAvailable(entry.proposal.reviewRef)) {
      return;
    }
    throw createPrologueError(
      "EFFECT_NOT_AUTHORIZED",
      "The original review is unavailable; this approval cannot complete the operation.",
    );
  };

  const load = (ref: ExactRef<"effect">): { id: string; entry: Held } => {
    const entry = held.get(ref.id);
    if (entry === undefined) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "There is no such effect.");
    }
    return { id: ref.id, entry };
  };

  const fireHolds = (id: string): void => {
    const list = holds.get(id);
    if (list === undefined) return;
    holds.delete(id);
    for (const stop of list) {
      try {
        stop();
      } catch {
        // 停不下来的那一位自己负责报；撤销照常往下走。
      }
    }
  };

  const abortRevokedDispatching = (entry: Held): void => {
    const run = entry.proposal.origin?.run;
    if (run !== undefined) {
      input.permissions?.abortRun(run);
    } else {
      // App 自己派出的那一笔没有可以取消的一跑：还没动手的在动手前被拒（`dispatch` 里那道复核），已经在跑的停不下来。
      input.permissions?.onIssue("permission-revoke-failed",
        "An effect the App dispatched outside any run relied on a revoked grant and may already be executing; it could not be stopped (what was registered with stopOnRevoke was).");
    }
  };

  /**
   * 一笔所靠的授权被撤了：跨时间登记的都叫停；正在执行的停下它所在的那一跑（原有取消路径）；还没派出的改成拒、零执行
   * （回来的是要落盘的那一份）。已经结束的不改：回执就是回执。
   */
  const revokedEntry = (id: string, entry: Held): Held | undefined => {
    fireHolds(id);
    if (entry.state === "dispatching") {
      abortRevokedDispatching(entry);
      return undefined;
    }
    return entry.state === "authorized" && entry.dispatches === 0 ? { ...entry, state: "denied", decision: REVOKED } : undefined;
  };

  /** 给一笔要问人的 Effect 开那道审批题（还没落盘）。 */
  const openApproval = (effectId: string, proposal: EffectProposal, decision: PolicyDecision, now: ClockReading): { id: string; held: HeldPending } => ({
    id: input.newId(),
    held: createHeldPending(
      {
        kind: "effect-approval",
        why: decision.why ?? proposal.summary,
        ...(proposal.approvalTtlMs === undefined ? {} : { ttlMs: proposal.approvalTtlMs }),
        effectRef: mintRef("effect", effectId),
        ...(proposal.origin === undefined ? {} : { origin: proposal.origin }),
      },
      now,
    ),
  });

  /**
   * 复用的那一笔靠一条 App 授权批下、还没派出，可此刻的求值不再落在同一条授权上（例如 App 在 SDK 没在跑时撤了它，或撤销后
   * 「已拒」没落上盘）：旧批准不再算数，按此刻的结论重新过门——要问就开题等人，放行就换成此刻的依据。
   */
  const regate = async (id: string, entry: Held, decision: PolicyDecision, now: ClockReading, check?: () => void): Promise<Held> => {
    const { grantId: _stale, ...rest } = entry;
    const pending = decision.outcome === "ask" ? openApproval(id, entry.proposal, decision, now) : undefined;
    const next: Held = {
      ...rest,
      decision,
      state: decision.outcome === "ask" ? "awaiting-approval" : "authorized",
      pendingRef: pending === undefined ? entry.pendingRef : mintRef("pending", pending.id),
      ...(decision.grantId === undefined ? {} : { grantId: decision.grantId }),
    };
    await persist({ effects: [{ id, entry: next }], pendings: pending === undefined ? [] : [pending] }, check);
    if (pending !== undefined) book.install(pending.id, pending.held);
    held.set(id, next);
    return next;
  };

  /**
   * 只由 App 的 `onRevoked` 触发：同步段只登记撤权、停掉在途 holds 并取消当前 `dispatching` 的 Run，绝不在写队列外
   * 修改 `held` 或预拍快照；全部状态改写、二次 `dispatching` 核查与持久化在写队列内基于实时 `held` 执行。
   */
  const revokeGrant = (grantId: string): Promise<void> => {
    revoked.add(grantId);
    const aborted = new Set<string>();
    for (const [id, entry] of held) {
      if (entry.grantId !== grantId) continue;
      fireHolds(id);
      if (entry.state === "dispatching") {
        aborted.add(id);
        abortRevokedDispatching(entry);
      }
    }
    return enqueue(async () => {
      const toPersist: { id: string; entry: Held }[] = [];
      for (const [id, entry] of held) {
        if (entry.grantId !== grantId) continue;
        fireHolds(id);
        if (entry.state === "dispatching") {
          if (!aborted.has(id)) {
            aborted.add(id);
            abortRevokedDispatching(entry);
          }
          continue;
        }
        if (entry.state === "authorized" && entry.dispatches === 0) {
          toPersist.push({ id, entry: { ...entry, state: "denied", decision: REVOKED } });
        }
      }
      if (toPersist.length === 0) return;
      try {
        await persist({ effects: toPersist });
      } catch (error) {
        input.permissions?.onIssue("permission-revoke-failed", `A revoked effect could not be stored as denied: ${(error as Error | undefined)?.message ?? "unknown reason"}`);
      }
      for (const one of toPersist) {
        held.set(one.id, one.entry);
        wake(one.id, view(one.id, one.entry));
      }
    });
  };

  /**
   * 「允许并记住」后 App 交回的编号记到这一笔上并落盘（已在 `answer` 的写链内调用）；
   * 若落盘前或落盘期间该授权已被撤回，按撤销转成 `denied` 再落盘；等待者由 `answerOne` 统一唤醒一次。
   */
  const bindGrant = async (id: string, grantId: string): Promise<void> => {
    const entry = held.get(id);
    if (entry === undefined) return;
    const bound: Held = { ...entry, grantId };
    let next = revoked.has(grantId) ? (revokedEntry(id, bound) ?? bound) : bound;
    try {
      await persist({ effects: [{ id, entry: next }] });
    } catch (error) {
      input.permissions?.onIssue("permission-record-failed", `The App's grant id could not be stored with this effect: ${(error as Error | undefined)?.message ?? "unknown reason"}`);
    }
    if (next.state !== "denied" && revoked.has(grantId)) {
      const denied = revokedEntry(id, next);
      if (denied !== undefined) {
        next = denied;
        try {
          await persist({ effects: [{ id, entry: next }] });
        } catch (error) {
          input.permissions?.onIssue("permission-revoke-failed", `A revoked effect could not be stored as denied: ${(error as Error | undefined)?.message ?? "unknown reason"}`);
        }
      }
    }
    held.set(id, next);
  };

  input.permissions?.onRevoked((grantId) => {
    void revokeGrant(grantId).catch((error: unknown) => {
      input.permissions?.onIssue("permission-revoke-failed", `A revocation could not be applied: ${(error as Error | undefined)?.message ?? "unknown reason"}`);
    });
  });

  const dispatchListeners = new Set<(id: string, entry: Held) => void>();
  const pendingEffects = new PendingEffects({ held, book, persist, load, view, wake, rejectIfReviewUnavailable, remembered,
    noteGrant: bindGrant }, input.newId);
  // The App id cannot contain the storage separator. Per-process identity is deliberately excluded.
  const dispatchKey = (key: string): string => input.appId === undefined ? key : input.appId + "~" + key;
  const assertNoUnresolvedWrite = (inputFingerprint: string): void => {
    sourceUnavailable(effectRecoveryIssue, false);
    if (unreadable.size > 0) {
      const digest = fingerprintDigestOf(inputFingerprint);
      // 只挡可能是未知写的那几条：记着已了结或没派出过的，同一件事再提就是新的一笔。
      sourceUnavailable(unreadableEffect((one) => one.record.unknownOutcome && one.fingerprintDigest === digest), false);
    }
  };
  const dispatching = new EffectDispatch({ dispatchKey, load, view, held, enqueue, persist, assertScope,
    holdReason: (id, entry) => input.dispatchHold?.(view(id, entry)),
    storeFailed: (id, error) => input.onDispatchStoreFailure?.(id, error),
    // Through the chain's own entry, so whoever listens to a reconciliation hears of this one too.
    reconcile: (ref, proof) => chain.reconcile(ref, proof),
    refreshStored: async (id, dispatches) => (await input.store?.refreshEffectVersion?.(id, dispatches)) === true,
    isRevoked: (entry) => entry.grantId !== undefined && revoked.has(entry.grantId),
    assertGranted: (id, entry) => {
      const current = decide(entry.proposal, entry.permission, effectScopes.get(id));
      if (current.outcome === "deny" || (entry.decision.outcome === "allow" && current.outcome !== "allow")
        || (entry.proposal.executor === "app" && entry.grantId !== undefined && current.grantId !== entry.grantId)) {
        throw createPrologueError("EFFECT_NOT_AUTHORIZED", "The current policy no longer permits this operation.");
      }
      if (entry.grantId !== undefined && revoked.has(entry.grantId)) {
        throw createPrologueError("EFFECT_NOT_AUTHORIZED", "The App revoked the grant this effect relied on; nothing was executed.");
      }
    },
    onDispatched: (id, entry) => {
      for (const listener of [...dispatchListeners]) {
        listener(id, entry);
      }
    } }, input.authority);
  const pendings: PendingLedger = {
    open(request, now) {
      return enqueue(async () => {
        const id = input.newId();
        const entry = createHeldPending(request, now, input.questionnaireLimits);
        await persist({ pendings: [{ id, held: entry }] });
        book.install(id, entry);
        return viewPending(id, entry);
      });
    },
    get: (ref) => book.public.get(ref),
    read: (ref) => book.public.read(ref),
    readSettlement: (ref) => book.public.readSettlement(ref),
    async readByOrigin({ session, run }) {
      if (pendingRecoveryIssue) throw pendingRecoveryIssue;
      for (const { record } of unreadable.values()) {
        if (record.kind === "pending" && record.session === session && (record.run === undefined || record.run === run)) {
          throw pendingReadDamaged();
        }
      }
      return book.public.readByOrigin({ session, run });
    },
    answer(ref, answer, now, options) {
      return enqueue(() => pendingEffects.answerOne(ref, answer, now, options));
    },
    cancel(ref) {
      return enqueue(() => pendingEffects.cancelPendingOne(ref));
    },
    whenSettled: bindWhenSettled({
      enqueue,
      peek: (id) => book.peek(id),
      persistTerminal: async (id, next) => {
        if (next.state === "cancelled") {
          if (book.peek(id)?.state === "open") {
            await pendingEffects.cancelPendingOne(mintRef("pending", id));
            return;
          }
          book.notifyCommitted(id);
          return;
        }
        if (next.state === "expired" && next.deadlineWallMs !== undefined && next.expiresAtMs !== undefined) {
          await pendingEffects.expireLinked({
            wallTimeMs: next.deadlineWallMs,
            monotonicMs: next.expiresAtMs,
          });
          return;
        }
        await persist({ pendings: [{ id, held: next }] });
        book.install(id, next);
        book.notifyCommitted(id);
      },
      expireDue: async (at) => {
        await pendingEffects.expireLinked(at);
      },
      waits: book.waits,
    }),
    hasLiveWaiter: (ref) => book.hasLiveWaiter(ref.id),
    openOf: (session) => book.public.openOf(session),
    subscribe: (listener) => book.public.subscribe(listener),
    endLiveWaits(options) {
      return enqueue(async () => {
        // Stop observing without answering or cancelling the durable App request.
        for (const [id, list] of waiters) {
          waiters.delete(id);
          for (const finish of list) finish();
        }
        for (const ref of options?.park ?? []) book.waits.detach(ref.id);
        for (const id of book.liveWaitIds()) {
          const entry = book.peek(id);
          if (entry === undefined) {
            continue;
          }
          if (entry.state !== "open") {
            book.notifyCommitted(id);
          } else if (entry.origin?.run !== undefined) {
            await pendingEffects.cancelPendingOne(mintRef("pending", id)); // 它那一跑随关机结束
          } else {
            book.waits.detach(id); // 不属于哪一跑：题在盘上仍开着，重启后照样答得了
          }
        }
      });
    },
    restore(now, session) {
      return enqueue(async () => {
        if (!hydrated && input.store !== undefined) {
          await hydrateOne(now);
        } else {
          await pendingEffects.expireLinked(now, session);
        }
        const back: Pending[] = [];
        for (const id of book.ids(session)) {
          const entry = book.peek(id);
          if (entry?.state === "open") {
            back.push(viewPending(id, entry));
          }
        }
        if (session === undefined && pendingRecoveryIssue !== undefined && back.length === 0) {
          throw pendingRecoveryIssue;
        }
        return Object.freeze(back);
      });
    },
    onStoreFailure(sink) {
      book.public.onStoreFailure(sink);
    },
    sweep(now) {
      return enqueue(() => pendingEffects.expireLinked(now));
    },
  };

  async function hydrateOne(now: ClockReading): Promise<void> {
    if (input.store === undefined) {
      hydrated = true;
      return;
    }
    const loaded = await input.store.loadAll();
    pendingRecoveryIssue = loaded.pendingIssue;
    effectRecoveryIssue = loaded.effectIssue;
    unreadable.clear();
    for (const row of loaded.unreadable ?? []) noteUnreadable(row);
    const effectsById = new Map(loaded.effects.map((one) => [one.id, one]));
    const openByEffect = new Map<string, { id: string; held: HeldPending }>();

    for (const one of loaded.pendings) {
      const revived = reviveHeldPending(one.held, now);
      if (revived.status === "ended") {
        book.remember(one.id, revived.held);
        continue;
      }
      if (revived.held.kind === "effect-approval") {
        const effectId = revived.held.effectRef?.id;
        if (effectId === undefined || !effectsById.has(effectId)) {
          // 它批的那一笔没了（或读不出）：这道审批不当成可批的装回来；还开着的单独记成坏行（已过期的没什么可批，不列），别的照常。
          if (revived.status === "open") {
            noteUnreadable({ kind: "pending", id: one.id,
              ...(revived.held.origin?.session === undefined ? {} : { session: revived.held.origin.session }),
              ...(revived.held.origin?.run === undefined ? {} : { run: revived.held.origin.run }) });
          }
          continue;
        }
        if (revived.status === "open") {
          openByEffect.set(effectId, { id: one.id, held: revived.held });
        }
      }
      book.install(one.id, revived.held);
    }

    const dirtyEffects: { id: string; entry: Held }[] = [];
    const dirtyPendings: { id: string; held: HeldPending }[] = [];

    for (const record of loaded.effects) {
      let entry: Held = {
        state: record.state,
        proposal: isolateProposal(fromStoredProposal(record.proposal)),
        decision: record.decision,
        pendingRef: record.pendingId === undefined ? undefined : mintRef("pending", record.pendingId),
        dispatches: record.dispatches,
        preparedAtMs: record.preparedAtMs,
        ...(record.permission === undefined ? {} : { permission: record.permission }),
        ...(record.grantId === undefined ? {} : { grantId: record.grantId }),
        ...(record.confirmedBy === undefined ? {} : { confirmedBy: record.confirmedBy }),
        ...(record.deniedBy === undefined ? {} : { deniedBy: record.deniedBy }),
      };
      // 已批未派的保持已批：重启不收回批准（那一跑结束或 App `cancel` 才收）。
      if (record.state === "dispatching" || record.state === "reconcile-required") {
        entry = await dispatching.classifyDispatched(entry);
        if (entry.state !== record.state) dirtyEffects.push({ id: record.id, entry });
      } else if (entry.grantId !== undefined && revoked.has(entry.grantId)) {
        // 读回之前 App 就撤了它所靠的那一条。
        const denied = revokedEntry(record.id, entry);
        if (denied !== undefined) {
          entry = denied;
          dirtyEffects.push({ id: record.id, entry });
        }
      } else if (record.state === "awaiting-approval") {
        const open = openByEffect.get(record.id);
        const named = record.pendingId === undefined ? undefined : book.peek(record.pendingId);
        const current =
          named?.state === "open"
            ? { id: record.pendingId as string, held: named }
            : open;
        if (current === undefined) {
          entry = {
            ...entry,
            state: "denied",
            pendingRef: named === undefined ? entry.pendingRef : mintRef("pending", record.pendingId as string),
          };
          // 等它的那道审批没了：这一笔收成拒（零执行、落盘），不当成可批的装回来；别的记录不受牵连。
          dirtyEffects.push({ id: record.id, entry });
        } else {
          const pendingRef = mintRef("pending", current.id);
          entry = { ...entry, pendingRef };
          if (pendingRef.id !== record.pendingId) {
            dirtyEffects.push({ id: record.id, entry });
          }
        }
      }
      // 等审批、原审查却读不出的那一笔照样装回来：批准那一下按原样拒（`rejectIfReviewUnavailable`），拒绝与取消照常；
      // 同一件事在新的一跑里再提，会带着新生成的审查成为新的一笔（按指纹复用只在同一跑里）。别的记录不受牵连。
      held.set(record.id, entry);
      origins.add(record.id, entry.proposal.origin);
      indexFingerprint(entry.proposal.inputFingerprint, record.id);
    }

    for (const id of book.ids()) {
      const pending = book.peek(id);
      if (pending === undefined || pending.state !== "expired" || pending.kind !== "effect-approval") {
        continue;
      }
      const linked = pendingEffects.linkedEffect(pending);
      if (
        linked !== undefined &&
        linked.entry.state === "awaiting-approval" &&
        linked.entry.pendingRef?.id === id
      ) {
        const denied = { ...linked.entry, state: "denied" as const };
        held.set(linked.id, denied);
        dirtyEffects.push({ id: linked.id, entry: denied });
      }
    }

    await pendingEffects.expireLinked(now);

    if (dirtyEffects.length > 0 || dirtyPendings.length > 0) {
      try {
        await persist({ effects: dirtyEffects, pendings: dirtyPendings });
      } catch (error) {
        pendingRecoveryIssue =
          pendingRecoveryIssue ??
          (error instanceof Error
            ? error
            : createPrologueError("STORAGE_UNAVAILABLE", "Hydrated policy could not be committed."));
      }
    }
    hydrated = true;
  }

  const reviews = new ReviewPublications();
  const chain: EffectChain = {
    pendings,
    get pendingRecoveryIssue() {
      return pendingRecoveryIssue;
    },
    get effectRecoveryIssue() {
      return effectRecoveryIssue;
    },

    evaluate(proposal: EffectProposal): PolicyDecision {
      return decide(proposal, located(proposal));
    },

    restriction(proposal: EffectProposal): PolicyOutcome | undefined {
      return tightening(decide(proposal, located(proposal)));
    },

    async prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome, assertCurrent?: () => void, review?: ReviewMaterial): Promise<Effect> {
      const check = assertCurrent === undefined ? undefined : (): void => assertSynchronousPreparation(assertCurrent);
      const attempt = async (ref?: ExactRef<"resource">): Promise<Effect | undefined> => {
        check?.();
        // 先收下：归属读不回来的提案进门就拒，指纹相同也一样——不让它借一笔已有的效果过关。
        const isolated = isolateProposal(proposal);
        const said = restrict === "allow" ? undefined : restrict;
        const effectiveSaid = said === "ask" && input.approval?.neverPrompt === true ? "deny" : said;
        // 按指纹复用只在同一会话、同一跑里；不同跑各自索引，绝不覆盖或隐藏别的跑的待批 / 已批 / 待对账记录。
        // 会话树停写时在派出前被撤的那一笔不复用：收口之后同一件事再来，是新的一笔。人或 App 撤掉的照旧不复活。
        const matched = findReusableByFingerprint(proposal.inputFingerprint, isolated.origin);
        const existing = matched?.id;
        const cached = matched?.entry;
        const reusable = existing !== undefined && cached !== undefined;
        // 身份与根在准备那一刻定下：复用的那一笔用它自己落下的那一份，新的一笔现查。
        const permission = reusable ? cached.permission : located(isolated);
        const decision = resolvePreparedDecision(decide(proposal, permission), effectiveSaid);
        const needsReview = review !== undefined &&
          (decision.outcome === "ask" || (decision.outcome === "allow" && review.retainAllowed));
        const withReview = (source: EffectProposal): EffectProposal =>
          !needsReview || !ref || source.reviewRef ? source : { ...source, reviewRef: mintRef("resource", ref.id, ref.revision) };
        if (reusable) {
          assertScope(existing, proposal);
          const reused = assertMatchingCachedProposal(cached, proposal, effectiveSaid);
          if (decision.outcome === "deny" && reused.dispatches === 0
              && (reused.state === "authorized" || reused.state === "awaiting-approval")) {
            return view(existing, await pendingEffects.denyCached(existing, reused, decision));
          }
          const lostGrant = reused.grantId !== undefined && decision.grantId !== reused.grantId;
          const needsApproval = reused.decision.outcome === "allow" && decision.outcome === "ask";
          if (reused.state === "authorized" && reused.dispatches === 0 && (lostGrant || needsApproval)) {
            if (needsReview && !reused.proposal.reviewRef && !ref) return undefined;
            return view(existing, await regate(existing, { ...reused, proposal: withReview(reused.proposal) }, decision, now, check));
          }
          return view(existing, reused);
        }

        if (needsReview && !isolated.reviewRef && !ref) return undefined;
        const id = isolated.executor === "app" ? await appOperationId(dispatchKey(isolated.inputFingerprint)) : input.newId();
        // A missing live view is not proof that the durable operation is absent.
        if (isolated.executor === "app") {
          assertNoUnresolvedWrite(isolated.inputFingerprint);
          sourceUnavailable(unreadableEffect(one => one.record.id === id), false);
        }
        const scoped = scopeOf(proposal);
        const entry: Held = {
          state:
            decision.outcome === "deny"
              ? "denied"
              : decision.outcome === "ask"
                ? "awaiting-approval"
                : "authorized",
          proposal: withReview(isolated),
          decision,
          pendingRef: undefined,
          dispatches: 0,
          preparedAtMs: now.wallTimeMs,
          ...(permission === undefined ? {} : { permission }),
          ...(decision.grantId === undefined ? {} : { grantId: decision.grantId }),
        };

        const pending = decision.outcome === "ask" ? openApproval(id, entry.proposal, decision, now) : undefined;
        if (pending !== undefined) entry.pendingRef = mintRef("pending", pending.id);

        await persist({
          effects: [{ id, entry }],
          pendings: pending === undefined ? [] : [pending],
        }, check);
        if (pending !== undefined) {
          book.install(pending.id, pending.held);
        }
        held.set(id, entry);
        if (scoped !== undefined) effectScopes.set(id, scoped);
        origins.add(id, entry.proposal.origin);
        indexFingerprint(proposal.inputFingerprint, id);
        return view(id, entry);
      };
      if (!review) return (await enqueue(attempt))!;
      return reviews.prepare(proposal, review, enqueue, attempt);
    },

    find(inputFingerprint: string): Effect | undefined {
      const ids = byFingerprint.get(inputFingerprint);
      if (ids !== undefined && ids.size > 0) {
        const rank = (state: EffectState): number =>
          state === "reconcile-required"
            ? 0
            : state === "dispatching"
              ? 1
              : state === "awaiting-approval" || state === "authorized"
                ? 2
                : 3;
        let chosenId: string | undefined;
        let chosenEntry: Held | undefined;
        let chosenRank = 4;
        for (const id of ids) {
          const entry = held.get(id);
          if (entry === undefined) continue;
          const r = rank(entry.state);
          // 待对账 / 派出中 / 待批或已批优先，且在活跃态内保最早（后来的 Run 绝不盖掉先前的）；全已终态时取最新。
          if (r < chosenRank || (r === 3 && chosenRank === 3)) {
            chosenId = id;
            chosenEntry = entry;
            chosenRank = r;
          }
        }
        if (chosenId !== undefined && chosenEntry !== undefined) {
          return view(chosenId, chosenEntry);
        }
      }
      assertNoUnresolvedWrite(inputFingerprint);
      return undefined;
    },

    get(ref: ExactRef<"effect">): Effect | undefined {
      const entry = held.get(ref.id);
      if (entry !== undefined) {
        return view(ref.id, entry);
      }
      sourceUnavailable(effectRecoveryIssue, false);
      sourceUnavailable(unreadableEffect((one) => one.record.id === ref.id), false);
      return undefined;
    },

    unreadableRecords(): readonly UnreadableRecord[] {
      return Object.freeze([...unreadable.values()].map((one) => one.record));
    },

    clearUnreadable(ref: ExactRef<"effect"> | ExactRef<"pending">, proof?: EffectProof): Promise<void> {
      return enqueue(async () => {
        const kind = ref.kind === "effect" ? "effect" : "pending";
        const key = `${kind}:${ref.id}`;
        // 活着的记录（这台 Runtime 手里的效果、等待账里的等待）不是坏行：不墓碑它，照实拒。
        if (kind === "effect" ? held.has(ref.id) : book.peek(ref.id) !== undefined) {
          throw createPrologueError("STORAGE_CONFLICT", `The stored ${kind} ${ref.id} is live and readable; it is settled through its own controls, not cleared.`);
        }
        const one = unreadable.get(key);
        if (one === undefined) return;
        // 可能是一笔结果未知的写：和 `reconcile` 一样只认 App 担保的那几种证明；Host 回执在这里核不了（指纹读不出）。
        if (one.record.unknownOutcome && proof?.kind !== "known-not-happened" && confirmedHappenedBy(proof) === undefined) {
          throw createPrologueError("EFFECT_RECONCILE_REQUIRED",
            "This unreadable effect may be a dispatched write with an unknown outcome; clearing it needs the App's word (known-not-happened, person-confirmed-happened or app-confirmed-happened).");
        }
        await input.store?.clearUnreadable?.({ kind, id: ref.id, ...(one.version === undefined ? {} : { version: one.version }) });
        if (kind === "pending") book.history.forget(ref.id);
        unreadable.delete(key);
        // 这一类整本读不出只因为这几条解不开（分不清坏密文和钥匙不在）：都清掉了就放行，不粘到进程结束。
        if (one.record.whole === true && ![...unreadable.values()].some((other) => other.record.whole === true && other.record.kind === kind)) {
          if (kind === "effect") effectRecoveryIssue = undefined;
          else pendingRecoveryIssue = undefined;
        }
      });
    },

    reviewsOf({ session, runs }) {
      const out: { readonly id: string; readonly run?: string }[] = [];
      for (const entry of held.values()) {
        const review = entry.proposal.reviewRef, origin = entry.proposal.origin;
        if (review === undefined || origin === undefined) continue;
        if (origin.session !== session && (origin.run === undefined || !runs.has(origin.run))) continue;
        out.push(origin.run === undefined ? { id: review.id } : { id: review.id, run: origin.run });
      }
      return out;
    },

    openEffects(): readonly Effect[] {
      return Object.freeze(
        [...held.entries()]
          .filter(([, entry]) => entry.state === "reconcile-required")
          .map(([id, entry]) => view(id, entry)),
      );
    },

    async whenSettled(ref: ExactRef<"effect">, now: ClockReading, signal?: AbortSignal): Promise<Effect> {
      if (signal?.aborted) {
        return enqueue(() => pendingEffects.cancelEffectOne(ref));
      }
      const { id, entry } = load(ref);
      if (entry.state !== "awaiting-approval") {
        return view(id, entry);
      }
      const pending = entry.pendingRef;
      if (pending === undefined) {
        return view(id, entry);
      }
      const open = book.peek(pending.id);
      // 没有期限（App 没给有限 TTL）就不挂定时器：等到人答、取消或这一跑结束为止。
      const deadline = open === undefined ? now.monotonicMs : open.expiresAtMs;
      return new Promise<Effect>((resolve, reject) => {
        const cleanup = (): void => {
          disarm();
          signal?.removeEventListener("abort", cancel);
          const remaining = waiters.get(id)?.filter(one => one !== finish);
          if (remaining?.length) waiters.set(id, remaining);
          else waiters.delete(id);
        };
        const finish = (effect?: Effect): void => {
          cleanup();
          if (effect) resolve(effect);
          else reject(createPrologueError("RUNTIME_NOT_READY", "The Runtime stopped while waiting for a decision."));
        };
        const fail = (error: unknown): void => {
          cleanup();
          reject(error);
        };
        const cancel = (): void => {
          void enqueue(() => pendingEffects.cancelEffectOne(ref)).then(finish, fail);
        };
        const list = waiters.get(id) ?? [];
        list.push(finish);
        waiters.set(id, list);
        // 没有期限就是 Infinity：分段定时器什么都不挂。
        const leftMs = deadline === undefined ? Number.POSITIVE_INFINITY : Math.max(0, deadline - now.monotonicMs);
        const disarm = armBoundedTimeout(leftMs, () => {
          void enqueue(async () => {
            await pendingEffects.expireLinked(nowPlus(now, leftMs));
            const list2 = waiters.get(id);
            if (list2 !== undefined) {
              waiters.delete(id);
              const current = held.get(id) as Held;
              for (const one of list2) {
                one(view(id, current));
              }
            }
          }).catch(fail);
        });
        signal?.addEventListener("abort", cancel, { once: true });
        if (signal?.aborted) cancel();
      });
    },

    stopOnRevoke(ref: ExactRef<"effect">, stop: () => void): () => void {
      if (input.permissions === undefined) return () => undefined;
      const { id, entry } = load(ref);
      if (entry.grantId !== undefined && revoked.has(entry.grantId)) {
        stop();
        return () => undefined;
      }
      const list = holds.get(id) ?? new Set<() => void>();
      list.add(stop);
      holds.set(id, list);
      return () => {
        list.delete(stop);
        if (list.size === 0 && holds.get(id) === list) holds.delete(id);
      };
    },

    dispatch: dispatching.dispatch,

    inspectDispatch: dispatching.inspectDispatch,

    reconcile: dispatching.reconcile,

    remember: remembered.remember,

    remembered: remembered.remembered,

    forget: remembered.forget,

    releaseRun: remembered.releaseRun,

    cancel(ref: ExactRef<"effect">): Promise<Effect> {
      return enqueue(() => pendingEffects.cancelEffectOne(ref));
    },

    endRun: (run) => enqueue(() => pendingEffects.endRun(run)),

    hydrate(now: ClockReading): Promise<void> {
      return enqueue(() => hydrateOne(now));
    },

    async readRecovery(scope): Promise<EffectRecoveryReport> {
      const session = scope?.session;
      if (scope !== undefined && (typeof session !== "string" || !session)) {
        throw createPrologueError("EFFECT_ORIGIN_INVALID", "A Session is required for scoped recovery.");
      }
      return enqueue(async () => {
        const select = session === undefined ? undefined : { effects: origins.ids(session), pendings: book.ids(session) };
        const unavailable: EffectRecoveryReport["unavailable"][number][] = [];
        const seen = new Set<string>();
        const note = (kind: "pending" | "effect", error: unknown): void => {
          const why = sourceWhy(error);
          const key = `${kind}:${why}`;
          if (seen.has(key)) {
            return;
          }
          seen.add(key);
          unavailable.push({ kind, why });
        };
        if (effectRecoveryIssue !== undefined) {
          note("effect", effectRecoveryIssue);
        }
        if (pendingRecoveryIssue !== undefined) {
          note("pending", pendingRecoveryIssue);
        }
        const rows = new Map([...unreadable.values()].map((one) => [`${one.record.kind}:${one.record.id}`, one.record as UnreadableRow]));

        const storedPendings = new Map<string, HeldPending>();
        if (input.store !== undefined) {
          try {
            const loaded = await input.store.loadAll({ observeOnly: true, ...(select && { select }) });
            if (loaded.effectIssue !== undefined) {
              note("effect", loaded.effectIssue);
            }
            if (loaded.pendingIssue !== undefined) {
              note("pending", loaded.pendingIssue);
            }
            // 启动之后才坏掉的那一条：从此和启动时跳过的一样记着（停写、可清），不只在这一次报出来。这台 Runtime 手里活着的
            // 那几条不算——手里那一份就是真值，这一次读盘没读通（别的 Runtime 正在写、一时读不了）不把它改判成未知。
            for (const damaged of loaded.unreadable ?? []) {
              const known = (damaged.kind === "effect" ? origins : book.history).origin(damaged.id);
              const row = known ? { ...damaged, ...known } : damaged;
              if (unreadable.has(`${row.kind}:${row.id}`)) continue;
              if (row.kind === "effect" ? held.has(row.id) : book.peek(row.id) !== undefined) {
                // Never clear a live row via the damaged-row API. A scoped close still needs its evidence.
                if (select) rows.set(`${row.kind}:${row.id}`, row);
                continue;
              }
              // 这一次整本没解开（钥匙或坏密文分不清）：这一次报整本读不出就够了，不把它们记成坏行粘下去，下一次重读。
              if (row.whole === true) continue;
              noteUnreadable(row);
              rows.set(`${row.kind}:${row.id}`, row);
            }
            for (const one of loaded.pendings) {
              storedPendings.set(one.id, one.held);
            }
          } catch (error) {
            note("effect", error);
            note("pending", error);
          }
        }

        for (const row of rows.values()) {
          if (session !== undefined && row.session !== undefined && session !== row.session) continue;
          unavailable.push({ kind: row.kind, id: row.id, why: `stored ${row.kind} ${row.id} could not be read`,
            ...(row.session === undefined ? {} : { session: row.session }), ...(row.run === undefined ? {} : { run: row.run }) });
        }

        const effects = (select?.effects ?? [...held.keys()]).map(id => {
          const entry = held.get(id)!;
          const pendingId = entry.pendingRef?.id;
          let pending: Pending | undefined;
          if (pendingId !== undefined) {
            const live = book.peek(pendingId);
            if (live !== undefined) {
              pending = isolateRecoveryPending(pendingId, live);
            } else {
              const stored = storedPendings.get(pendingId);
              if (stored !== undefined && stored.state !== "open") {
                pending = isolateRecoveryPending(pendingId, stored);
              }
            }
          }
          return isolateRecoveryEffect(id, entry, pending);
        });

        return Object.freeze({
          effects: Object.freeze(effects),
          unavailable: Object.freeze(unavailable),
        });
      });
    },
  };
  dispatchObservers.set(chain.get, { listeners: dispatchListeners, ledger: held });
  return chain;
}
