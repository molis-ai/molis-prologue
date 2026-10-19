import type { DispatchPermit, DispatchProof, DispatchReceipt, SandboxGrants } from "../../host/core/index.js";
import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  evaluate,
  narrowestMatch,
  stricter,
  tightening,
  type EffectKind,
  type PolicyDecision,
  type PolicyOutcome,
  type PolicyRule,
  type PolicySubject,
  type PolicyTarget,
  type RuleMatcher,
  type RuleScope,
} from "./rules.js";
import {
  assertBeforeAnswer,
  createPendingBook,
  type Pending,
  type PendingAnswer,
  type PendingAnswerOptions,
  type PendingLedger,
  type PendingOutcome,
} from "./pending.js";
import { bindWhenSettled } from "./pending-wait.js";
import {
  answerHeldPending,
  cancelHeldPending,
  createHeldPending,
  expireHeldIfDue,
  freezeOrigin,
  reviveHeldPending,
  viewPending,
  type EffectOrigin,
  type HeldPending,
} from "./pending-state.js";
import type { Posture } from "./posture.js";
import type { StoredEffectRecord, StoredPolicy } from "./stored-policy.js";

export type { EffectOrigin };

/** Private composition capability; proposal origin is never permission authority. */
export interface EffectScopeAuthority {
  readonly id: string;
  readonly rules: readonly PolicyRule[];
  readonly active: () => boolean;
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
  /** 等人的存活时间。 */
  readonly approvalTtlMs?: number;
}

export interface Effect {
  readonly ref: ExactRef<"effect">;
  readonly state: EffectState;
  readonly proposal: EffectProposal;
  readonly decision: PolicyDecision;
  readonly pending: Pending | undefined;
  /** 实际准备时刻。墙钟，不从 TTL 反推。 */
  readonly preparedAtMs: number;
}

/**
 * 外面那一层对这一笔知道的事。
 *
 * **一次动作只准备一笔，由副作用的主人准备**（见需求 `chain.md` 的
 * 「一次动作一笔」）。经手的中间层——Tool 那道经纪人就是——不另起一笔，
 * 只把这几件**只有它知道**的事递下来。
 */
/** Key order does not make two matchers different. */
function canonicalMatcher(match: RuleMatcher): Record<string, unknown> {
  return Object.fromEntries(Object.entries(match as Record<string, unknown>).filter(([, value]) => value !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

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
  /** 这个问题能站多久。不给就用链的默认。 */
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
export type EffectRun = (effect: Effect) => Promise<void>;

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
   */
  prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome): Promise<Effect>;
  get(ref: ExactRef<"effect">): Effect | undefined;
  /**
   * 还没落定的那些：**已经派出、结果未知**的。
   *
   * 崩溃之后要列得出来——这一类不能自动重派，也不能当成没发生过。
   */
  openEffects(): readonly Effect[];
  find(inputFingerprint: string): Effect | undefined;
  /** 回答等人。授权与否由等人账说，不由调用方猜。关联审批一次提交。 */
  readonly pendings: PendingLedger;
  /** 派出。Host 先复核，回来后重核，再同步占名额，最多执行一次。 */
  dispatch(
    ref: ExactRef<"effect">,
    input: { readonly recheck: HostRecheck; readonly run: EffectRun },
  ): Promise<EffectReceipt>;
  /** 取消尚未派出的。**已派出的不能用取消冒充没执行。** */
  cancel(ref: ExactRef<"effect">): Promise<Effect>;
  inspectDispatch(ref: ExactRef<"effect">): Promise<DispatchReceipt>;
  reconcile(ref: ExactRef<"effect">, proof: DispatchProof): Promise<Effect>;
  /**
   * 记下一条人批过的规则（只收 `approved` 那一档）。
   *
   * 给了 `run` 就**只活这一轮**：只认 `origin.run` 正好是这一次的提案；不落盘，不进
   * `remembered()`；这一轮走到终态时由装配根 `releaseRun` 扔掉。已经结束的那一轮绑不上
   * （`RUN_NOT_RUNNING`）——留一条永远不会生效的规则，等于让 App 以为人那一下点成了。
   *
   * **按来源认是安全的，因为它只会更窄**：同一条规则不绑，就是给所有提案的；绑了，伪造来源
   * 的人拿到的也不会多于不绑时本来就给出去的。没有来源的提案一律不认。
   */
  remember(rule: PolicyRule, options?: { readonly run?: ExactRef<"run"> }): void;
  /** 记住的、**活到 Runtime 关掉**的那几条——App 拿去落盘到 user / project 的。只活一轮的不在这里。 */
  remembered(): readonly PolicyRule[];
  /**
   * 收回记住的批准：匹配条件**完全相同**的那几条从此不再算数。回来的是收回了几条。
   *
   * 只碰人记住的那一档——App 装配时给的规则、组织和项目的地板都不在这里；人「以后别再问我」
   * 说过的，人也得说得回来，而不是只能重启。只活一轮的那几条也一样收得回。
   */
  forget(match: RuleMatcher): number;
  /**
   * 这一轮结束了：绑在它上面的批准全部扔掉，之后也绑不上。回来的是扔了几条。
   *
   * 装配根在每次 Run 走到终态时叫一次。**不靠这一下也安全**——那几条本来就只认这一轮的提案；
   * 这一下管的是「说扔就真扔了」，以及别留一条永远用不上的规则在内存里。
   */
  releaseRun(run: ExactRef<"run">): number;
  /** 可选取消信号结束原未派出提案；持久成功后才唤醒等待。 */
  whenSettled(ref: ExactRef<"effect">, now: ClockReading, signal?: AbortSignal): Promise<Effect>;
  /**
   * 把落盘里的 Effect/Pending 读回现役账。不请求模型、不执行目标、
   * 不重建旧闭包。派出意图按 Host inspectDispatch 分类。
   */
  hydrate(now: ClockReading): Promise<void>;
  readonly pendingRecoveryIssue: Error | undefined;
  readonly effectRecoveryIssue: Error | undefined;
  /**
   * 当前作用域内已有 Effect 的只读恢复快照，含仍打开、未知与已结束的原记录。
   * 关联 Pending 保留原引用、真实终态、来源和时刻；不把结束等待装回可回答集合。
   */
  readRecovery(): Promise<EffectRecoveryReport>;
}

export interface EffectRecoveryReport {
  readonly effects: readonly Effect[];
  readonly unavailable: readonly {
    readonly kind: "pending" | "effect";
    readonly why: string;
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

const DISPATCH_TTL_MS = 60_000;
const DEFAULT_APPROVAL_TTL_MS = 10 * 60 * 1000;

interface Held {
  state: EffectState;
  proposal: EffectProposal;
  decision: PolicyDecision;
  pendingRef: ExactRef<"pending"> | undefined;
  dispatches: number;
  preparedAtMs: number;
}

/** 收下一份提案：归属过 `freezeOrigin` 的判据（不合规就 `EFFECT_ORIGIN_INVALID`），空归属不留。 */
function isolateProposal(proposal: EffectProposal): EffectProposal {
  const { origin: given, ...rest } = proposal;
  const reviewRef = proposal.reviewRef;
  const origin = freezeOrigin(given);
  return {
    ...rest,
    ...(origin === undefined ? {} : { origin }),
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
    return { what: "command", executable: subject.executable, argv: [...subject.argv] };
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
    expiresAtMs: entry.expiresAtMs,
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
  };
}

function sourceWhy(error: unknown): string {
  const row = error as { safeMessage?: string; message?: string } | undefined;
  return row?.safeMessage ?? row?.message ?? "that source could not be read";
}

function asStoredProposal(proposal: EffectProposal): StoredEffectRecord["proposal"] {
  return {
    kind: proposal.kind,
    subject: proposal.subject,
    origin: proposal.origin,
    escalation: proposal.escalation,
    grants: proposal.grants,
    summary: proposal.summary,
    inputFingerprint: proposal.inputFingerprint,
    reviewRef: proposal.reviewRef,
    approvalTtlMs: proposal.approvalTtlMs,
  };
}

function fromStoredProposal(proposal: StoredEffectRecord["proposal"]): EffectProposal {
  return {
    kind: proposal.kind,
    subject: proposal.subject,
    summary: proposal.summary,
    inputFingerprint: proposal.inputFingerprint,
    ...(proposal.origin === undefined ? {} : { origin: proposal.origin }),
    ...(proposal.escalation === undefined ? {} : { escalation: proposal.escalation }),
    ...(proposal.grants === undefined ? {} : { grants: proposal.grants }),
    ...(proposal.reviewRef === undefined ? {} : { reviewRef: proposal.reviewRef }),
    ...(proposal.approvalTtlMs === undefined ? {} : { approvalTtlMs: proposal.approvalTtlMs }),
  };
}

export function createEffectChain(input: {
  readonly newId: () => string;
  readonly scopeAuthority?: { get(request: object): EffectScopeAuthority | undefined };
  readonly rules: readonly PolicyRule[];
  readonly posture: Posture;
  readonly store?: StoredPolicy;
  readonly authority?: DispatchAuthority;
  /**
   * 原 Review 是否仍可读。由装配根接 Resource 主人，链不解析正文。
   * 缺原 Review 的待审不能当成可批准的完整操作。
   */
  readonly reviewAvailable?: (ref: ExactRef<"resource">) => boolean | Promise<boolean>;
}): EffectChain {
  const learned: PolicyRule[] = [];
  /*
   * 只活一轮的批准，按 Run 分开放。**只在内存里**：重启之后那一轮已经不在了，落了盘的
   * 「这一轮都准」就是一张永久通行证。
   */
  const boundToRun = new Map<string, PolicyRule[]>();
  /*
   * 已经走到终态、扔过一次的那几轮。**为的是让「绑到一轮已经结束的 Run 上」当场失败**，而
   * 不是悄悄留下一条永远不会生效的规则——App 会以为人点的那一下起作用了。每轮一个 id，
   * 随 Runtime 一起没。
   */
  const releasedRuns = new Set<string>();
  const effectScopes = new Map<string, EffectScopeAuthority>();
  const scopeOf = (request: object): EffectScopeAuthority | undefined => {
    const scope = input.scopeAuthority?.get(request);
    if (scope !== undefined && !scope.active()) throw createPrologueError("EFFECT_NOT_AUTHORIZED", "This Run's trusted grants expired.");
    return scope;
  };
  const waiters = new Map<string, ((effect: Effect) => void)[]>();
  // Share the original store for read-only history; linked mutations below still commit together.
  const book = createPendingBook(input.newId, input.store);
  const held = new Map<string, Held>();
  const byFingerprint = new Map<string, string>();
  let pendingRecoveryIssue: Error | undefined;
  let effectRecoveryIssue: Error | undefined;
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

  const inForce = (proposal: EffectProposal): readonly PolicyRule[] => {
    const scoped = scopeOf(proposal)?.rules ?? [];
    /*
     * **只认这一轮的提案。** 来源是引擎在过门那一刻记的；没有来源的提案（App 直接准备的那
     * 一笔）一条都认不上——朝关着的方向错。
     */
    const run = proposal.origin?.run;
    const thisRun = run === undefined ? [] : (boundToRun.get(run) ?? []);
    return learned.length < 1 && scoped.length < 1 && thisRun.length < 1
      ? input.rules
      : [...input.rules, ...learned, ...thisRun, ...scoped];
  };
  const assertScope = (id: string, request: object): void => {
    const expected = effectScopes.get(id);
    const actual = scopeOf(request);
    if (expected !== actual || (expected === undefined && held.get(id)?.proposal.inputFingerprint.startsWith("@run-scope:"))) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "This effect belongs to a different or expired Run authority.");
    }
  };

  const view = (id: string, entry: Held): Effect => ({
    ref: mintRef("effect", id),
    state: entry.state,
    proposal: isolateProposal(entry.proposal),
    decision: entry.decision,
    pending: entry.pendingRef === undefined ? undefined : book.public.get(entry.pendingRef),
    preparedAtMs: entry.preparedAtMs,
  });

  const snapshot = (id: string, entry: Held): StoredEffectRecord => ({
    id,
    state: entry.state,
    proposal: asStoredProposal(entry.proposal),
    decision: entry.decision,
    pendingId: entry.pendingRef?.id,
    dispatches: entry.dispatches,
    preparedAtMs: entry.preparedAtMs,
  });

  const persist = async (batch: {
    readonly effects?: readonly { readonly id: string; readonly entry: Held }[];
    readonly pendings?: readonly { readonly id: string; readonly held: HeldPending }[];
  }): Promise<void> => {
    if (input.store === undefined) {
      return;
    }
    try {
      await input.store.commit({
        ...(batch.effects === undefined
          ? {}
          : { effects: batch.effects.map((one) => snapshot(one.id, one.entry)) }),
        ...(batch.pendings === undefined ? {} : { pendings: batch.pendings }),
      });
    } catch (error) {
      for (const one of batch.pendings ?? []) {
        book.notifyFailure(one.id, error);
      }
      throw error;
    }
  };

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

  const rejectUnlessDispatchable = (entry: Held): void => {
    if (entry.state === "dispatching" || entry.dispatches > 0) {
      throw createPrologueError(
        "EFFECT_ALREADY_DISPATCHED",
        "This effect already claimed its single dispatch slot.",
      );
    }
    if (entry.state !== "authorized") {
      throw createPrologueError(
        "EFFECT_NOT_AUTHORIZED",
        `This effect is ${entry.state}; only an authorized effect may be dispatched.` +
          (entry.state === "denied"
            ? ` Policy blocked it: ${entry.decision.why ?? `the decision was "${entry.decision.reason}"`}`
            : ""),
      );
    }
  };

  const hostKnowsNotDispatched = async (entry: Held): Promise<boolean> => {
    if (input.authority === undefined) {
      return false;
    }
    try {
      const receipt = await input.authority.inspectDispatch({
        fingerprint: entry.proposal.inputFingerprint,
      });
      return receipt.state === "not-dispatched";
    } catch {
      return false;
    }
  };

  const classifyDispatched = async (entry: Held): Promise<Held> => {
    if (input.authority === undefined) {
      return { ...entry, state: "reconcile-required" };
    }
    let receipt: DispatchReceipt;
    try {
      receipt = await input.authority.inspectDispatch({
        fingerprint: entry.proposal.inputFingerprint,
      });
    } catch {
      return { ...entry, state: "reconcile-required" };
    }
    if (receipt.state === "not-dispatched") {
      return { ...entry, state: "failed" };
    }
    if (receipt.state === "unknown") {
      return { ...entry, state: "reconcile-required" };
    }
    return {
      ...entry,
      state: receipt.ok === true ? "completed" : "failed",
    };
  };

  const applyRemember = (
    entry: Held,
    remember: Readonly<{ scope: RuleScope; match?: RuleMatcher }> | undefined,
  ): void => {
    if (remember === undefined) {
      return;
    }
    learned.push({
      source: remember.scope === "session" ? "runtime" : remember.scope,
      effect: "approved",
      /*
       * **最窄那一条也带上这一笔的类别。** 同一个应用里批过一次能撤回的点击（改本机），
       * 不等于批过一次收不回的「发送」（改外部）——两笔的目标一模一样，差的正是类别；不
       * 带的话，一次「以后这样的点击别问我」就顺手把「发送」也放了过去。人点名给了匹配器
       * 的，那是他自己说的范围，这里不替他再收。
       */
      ...(remember.match === undefined ? { kinds: Object.freeze([entry.proposal.kind]) } : {}),
      match: remember.match ?? narrowestMatch(entry.proposal.subject),
      why: "A person allowed this and asked to be remembered.",
    });
  };

  const linkedEffect = (pending: HeldPending): { id: string; entry: Held } | undefined => {
    const effectId = pending.effectRef?.id;
    if (effectId === undefined) {
      return undefined;
    }
    const entry = held.get(effectId);
    if (entry === undefined) {
      return undefined;
    }
    return { id: effectId, entry };
  };

  const answerOne = async (
    ref: ExactRef<"pending">,
    answer: PendingAnswer,
    now: ClockReading,
    options?: PendingAnswerOptions,
  ): Promise<PendingOutcome> => {
    const entry = book.peek(ref.id);
    if (entry === undefined) {
      throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
    }
    const due = expireHeldIfDue(entry, now);
    if (due.state === "expired" && entry.state === "open") {
      await expireLinked(now);
      throw createPrologueError("PENDING_EXPIRED", "This pending is expired; answering it changes nothing.");
    }
    const answered = answerHeldPending(entry, answer, now, input.newId);
    const linked = entry.kind === "effect-approval" ? linkedEffect(entry) : undefined;
    if (entry.kind === "effect-approval") {
      if (linked === undefined || linked.entry.pendingRef?.id !== ref.id) {
        throw createPrologueError(
          "PENDING_KIND_MISMATCH",
          "This approval is not the unique pending currently linked to its effect.",
        );
      }
      if (linked.entry.state !== "awaiting-approval") {
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `This effect is ${linked.entry.state}; it is not waiting on a person.`,
        );
      }
      if (answered.outcome.authorized) {
        await rejectIfReviewUnavailable(linked.entry);
      }
    }

    const nextEffect: Held | undefined =
      linked === undefined
        ? undefined
        : {
            ...linked.entry,
            state: answered.outcome.authorized
              ? "authorized"
              : answered.reopened !== undefined
                ? "awaiting-approval"
                : "denied",
            pendingRef:
              answered.reopened === undefined
                ? linked.entry.pendingRef
                : mintRef("pending", answered.reopened.id),
          };

    const pendings = [{ id: ref.id, held: answered.held }];
    if (answered.reopened !== undefined) {
      pendings.push({ id: answered.reopened.id, held: answered.reopened.held });
    }
    // The last check, in this critical section with no await before the write it guards.
    assertBeforeAnswer(options);
    await persist({
      pendings,
      effects: nextEffect === undefined || linked === undefined ? [] : [{ id: linked.id, entry: nextEffect }],
    });
    book.install(ref.id, answered.held);
    book.notifyCommitted(ref.id);
    if (answered.reopened !== undefined) {
      book.install(answered.reopened.id, answered.reopened.held);
    }
    if (linked !== undefined && nextEffect !== undefined) {
      held.set(linked.id, nextEffect);
      if (answered.outcome.authorized) {
        applyRemember(nextEffect, answered.outcome.remember);
      }
      if (answered.reopened === undefined) {
        wake(linked.id, view(linked.id, nextEffect));
      }
    }
    return {
      pending: viewPending(ref.id, answered.held),
      ...answered.outcome,
      ...(answered.reopened === undefined
        ? {}
        : { reopened: viewPending(answered.reopened.id, answered.reopened.held) }),
    };
  };

  const cancelPendingOne = async (ref: ExactRef<"pending">): Promise<Pending> => {
    const entry = book.peek(ref.id);
    if (entry === undefined) {
      throw createPrologueError("PENDING_ALREADY_SETTLED", "There is no such pending.");
    }
    const next = cancelHeldPending(entry);
    const linked = entry.kind === "effect-approval" ? linkedEffect(entry) : undefined;
    const nextEffect =
      linked !== undefined &&
      linked.entry.pendingRef?.id === ref.id &&
      linked.entry.state === "awaiting-approval" &&
      linked.entry.dispatches === 0
        ? { ...linked.entry, state: "cancelled" as const }
        : undefined;
    await persist({
      pendings: [{ id: ref.id, held: next }],
      effects: nextEffect === undefined || linked === undefined ? [] : [{ id: linked.id, entry: nextEffect }],
    });
    book.install(ref.id, next);
    book.notifyCommitted(ref.id);
    if (linked !== undefined && nextEffect !== undefined) {
      held.set(linked.id, nextEffect);
      wake(linked.id, view(linked.id, nextEffect));
    }
    return viewPending(ref.id, next);
  };

  const expireLinked = async (now: ClockReading): Promise<readonly Pending[]> => {
    const expired: Pending[] = [];
    const pendings: { id: string; held: HeldPending }[] = [];
    const effects: { id: string; entry: Held }[] = [];
    const wakes: string[] = [];
    for (const id of book.ids()) {
      const entry = book.peek(id);
      if (entry === undefined) {
        continue;
      }
      const next = expireHeldIfDue(entry, now);
      if (entry.state !== "open" || next.state !== "expired") {
        continue;
      }
      pendings.push({ id, held: next });
      expired.push(viewPending(id, next));
      const linked = next.kind === "effect-approval" ? linkedEffect(next) : undefined;
      if (
        linked !== undefined &&
        linked.entry.pendingRef?.id === id &&
        linked.entry.state === "awaiting-approval" &&
        linked.entry.dispatches === 0
      ) {
        const denied = { ...linked.entry, state: "denied" as const };
        effects.push({ id: linked.id, entry: denied });
        wakes.push(linked.id);
      }
    }
    if (pendings.length === 0 && effects.length === 0) {
      return expired;
    }
    await persist({ pendings, effects });
    for (const one of pendings) {
      book.install(one.id, one.held);
      book.notifyCommitted(one.id);
    }
    for (const one of effects) {
      held.set(one.id, one.entry);
    }
    for (const id of wakes) {
      const entry = held.get(id);
      if (entry !== undefined) {
        wake(id, view(id, entry));
      }
    }
    return expired;
  };

  const cancelEffectOne = async (ref: ExactRef<"effect">): Promise<Effect> => {
    const { id, entry } = load(ref);
    if (entry.dispatches > 0 || entry.state === "dispatching") {
      throw createPrologueError(
        "EFFECT_ALREADY_DISPATCHED",
        "This effect was already dispatched; cancelling cannot pretend it did not happen.",
      );
    }
    if (
      entry.state === "completed" ||
      entry.state === "denied" ||
      entry.state === "cancelled" ||
      entry.state === "failed" ||
      entry.state === "reconcile-required"
    ) {
      return view(id, entry);
    }
    let pendingHeld: { id: string; held: HeldPending } | undefined;
    if (entry.pendingRef !== undefined) {
      const pending = book.peek(entry.pendingRef.id);
      if (pending?.state === "open") {
        pendingHeld = { id: entry.pendingRef.id, held: cancelHeldPending(pending) };
      }
    }
    const next: Held = { ...entry, state: "cancelled" };
    await persist({
      effects: [{ id, entry: next }],
      pendings: pendingHeld === undefined ? [] : [pendingHeld],
    });
    if (pendingHeld !== undefined) {
      book.install(pendingHeld.id, pendingHeld.held);
      book.notifyCommitted(pendingHeld.id);
    }
    held.set(id, next);
    const cancelled = view(id, next);
    wake(id, cancelled);
    return cancelled;
  };

  const pendings: PendingLedger = {
    open(request, now) {
      return enqueue(async () => {
        const id = input.newId();
        const entry = createHeldPending(request, now);
        await persist({ pendings: [{ id, held: entry }] });
        book.install(id, entry);
        return viewPending(id, entry);
      });
    },
    get(ref) {
      return book.public.get(ref);
    },
    read(ref) {
      return book.public.read(ref);
    },
    readSettlement(ref) {
      return book.public.readSettlement(ref);
    },
    readByOrigin(origin) {
      return book.public.readByOrigin(origin);
    },
    answer(ref, answer, now, options) {
      return enqueue(() => answerOne(ref, answer, now, options));
    },
    cancel(ref) {
      return enqueue(() => cancelPendingOne(ref));
    },
    whenSettled: bindWhenSettled({
      enqueue,
      peek: (id) => book.peek(id),
      persistTerminal: async (id, next) => {
        if (next.state === "cancelled") {
          if (book.peek(id)?.state === "open") {
            await cancelPendingOne(mintRef("pending", id));
            return;
          }
          book.notifyCommitted(id);
          return;
        }
        if (next.state === "expired") {
          await expireLinked({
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
        await expireLinked(at);
      },
      waits: book.waits,
    }),
    hasLiveWaiter(ref) {
      return book.hasLiveWaiter(ref.id);
    },
    endLiveWaits(options) {
      return enqueue(async () => {
        for (const ref of options?.park ?? []) book.waits.detach(ref.id);
        for (const id of book.liveWaitIds()) {
          const entry = book.peek(id);
          if (entry === undefined) {
            continue;
          }
          if (entry.state === "open") {
            await cancelPendingOne(mintRef("pending", id));
          } else {
            book.notifyCommitted(id);
          }
        }
      });
    },
    restore(now) {
      return enqueue(async () => {
        if (!hydrated && input.store !== undefined) {
          await hydrateOne(now);
        } else {
          await expireLinked(now);
        }
        const back: Pending[] = [];
        for (const id of book.ids()) {
          const entry = book.peek(id);
          if (entry?.state === "open") {
            back.push(viewPending(id, entry));
          }
        }
        if (pendingRecoveryIssue !== undefined && back.length === 0) {
          throw pendingRecoveryIssue;
        }
        return Object.freeze(back);
      });
    },
    onStoreFailure(sink) {
      book.public.onStoreFailure(sink);
    },
    sweep(now) {
      return enqueue(() => expireLinked(now));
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
    const effectsById = new Map(loaded.effects.map((one) => [one.id, one]));
    const openByEffect = new Map<string, { id: string; held: HeldPending }>();

    for (const one of loaded.pendings) {
      const revived = reviveHeldPending(one.held, now);
      if (revived.status === "unrecoverable") {
        pendingRecoveryIssue =
          pendingRecoveryIssue ??
          createPrologueError(
            "STORAGE_RECONCILE_REQUIRED",
            "A stored pending had no usable cross-process deadline and was not revived as an approval.",
          );
        continue;
      }
      if (revived.status === "ended") {
        continue;
      }
      if (revived.held.kind === "effect-approval") {
        const effectId = revived.held.effectRef?.id;
        if (effectId === undefined || !effectsById.has(effectId)) {
          pendingRecoveryIssue =
            pendingRecoveryIssue ??
            createPrologueError(
              "STORAGE_RECONCILE_REQUIRED",
              "A stored approval pending is missing its effect and was not treated as approvable.",
            );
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
      };
      if (record.state === "dispatching" || record.state === "reconcile-required") {
        entry = await classifyDispatched(entry);
        if (entry.state !== record.state) {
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
          const namedExpired = named?.state === "expired";
          entry = {
            ...entry,
            state: "denied",
            pendingRef: named === undefined ? entry.pendingRef : mintRef("pending", record.pendingId as string),
          };
          if (!namedExpired && named === undefined) {
            pendingRecoveryIssue =
              pendingRecoveryIssue ??
              createPrologueError(
                "STORAGE_RECONCILE_REQUIRED",
                "An awaiting effect is missing a coherent pending and was not revived as approvable.",
              );
          }
          dirtyEffects.push({ id: record.id, entry });
        } else {
          const pendingRef = mintRef("pending", current.id);
          entry = { ...entry, pendingRef };
          if (pendingRef.id !== record.pendingId) {
            dirtyEffects.push({ id: record.id, entry });
          }
        }
      }
      if (
        entry.state === "awaiting-approval" &&
        !(await originalReviewAvailable(entry.proposal.reviewRef))
      ) {
        effectRecoveryIssue =
          effectRecoveryIssue ??
          createPrologueError(
            "STORAGE_RECONCILE_REQUIRED",
            "The original review is unavailable; this approval cannot complete the operation.",
          );
      }
      held.set(record.id, entry);
      byFingerprint.set(entry.proposal.inputFingerprint, record.id);
    }

    for (const id of book.ids()) {
      const pending = book.peek(id);
      if (pending === undefined || pending.state !== "expired" || pending.kind !== "effect-approval") {
        continue;
      }
      const linked = linkedEffect(pending);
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

    await expireLinked(now);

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

  return {
    pendings,
    get pendingRecoveryIssue() {
      return pendingRecoveryIssue;
    },
    get effectRecoveryIssue() {
      return effectRecoveryIssue;
    },

    evaluate(proposal: EffectProposal): PolicyDecision {
      return evaluate(inForce(proposal), targetOf(proposal), input.posture);
    },

    restriction(proposal: EffectProposal): PolicyOutcome | undefined {
      return tightening(evaluate(inForce(proposal), targetOf(proposal), input.posture));
    },

    prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome): Promise<Effect> {
      return enqueue(async () => {
        // 先收下：归属读不回来的提案进门就拒，指纹相同也一样——不让它借一笔已有的效果过关。
        const isolated = isolateProposal(proposal);
        const existing = byFingerprint.get(proposal.inputFingerprint);
        if (existing !== undefined) {
          assertScope(existing, proposal);
          return view(existing, held.get(existing) as Held);
        }

        const target: PolicyTarget = targetOf(proposal);
        const ruled = evaluate(inForce(proposal), target, input.posture);
        const said = restrict === "allow" ? undefined : restrict;
        const merged = stricter(tightening(ruled), said);
        const decision: PolicyDecision =
          merged === undefined || merged === ruled.outcome
            ? ruled
            : { ...ruled, outcome: merged, reason: "hook-restricted" };

        const id = input.newId();
        const scoped = scopeOf(proposal);
        const entry: Held = {
          state:
            decision.outcome === "deny"
              ? "denied"
              : decision.outcome === "ask"
                ? "awaiting-approval"
                : "authorized",
          proposal: isolated,
          decision,
          pendingRef: undefined,
          dispatches: 0,
          preparedAtMs: now.wallTimeMs,
        };

        let pending: { id: string; held: HeldPending } | undefined;
        if (decision.outcome === "ask") {
          const pendingId = input.newId();
          pending = {
            id: pendingId,
            held: createHeldPending(
              {
                kind: "effect-approval",
                why: decision.why ?? proposal.summary,
                ttlMs: proposal.approvalTtlMs ?? DEFAULT_APPROVAL_TTL_MS,
                effectRef: mintRef("effect", id),
                ...(isolated.origin === undefined ? {} : { origin: isolated.origin }),
              },
              now,
            ),
          };
          entry.pendingRef = mintRef("pending", pendingId);
        }

        await persist({
          effects: [{ id, entry }],
          pendings: pending === undefined ? [] : [pending],
        });
        if (pending !== undefined) {
          book.install(pending.id, pending.held);
        }
        held.set(id, entry);
        if (scoped !== undefined) effectScopes.set(id, scoped);
        byFingerprint.set(proposal.inputFingerprint, id);
        return view(id, entry);
      });
    },

    find(inputFingerprint: string): Effect | undefined {
      const id = byFingerprint.get(inputFingerprint);
      if (id !== undefined) {
        return view(id, held.get(id) as Held);
      }
      sourceUnavailable(effectRecoveryIssue, false);
      return undefined;
    },

    get(ref: ExactRef<"effect">): Effect | undefined {
      const entry = held.get(ref.id);
      if (entry !== undefined) {
        return view(ref.id, entry);
      }
      sourceUnavailable(effectRecoveryIssue, false);
      return undefined;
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
        return enqueue(() => cancelEffectOne(ref));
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
      const leftMs = Math.max(0, (open?.expiresAtMs ?? now.monotonicMs) - now.monotonicMs);
      return new Promise<Effect>((resolve, reject) => {
        const cleanup = (): void => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", cancel);
          const remaining = waiters.get(id)?.filter(one => one !== finish);
          if (remaining?.length) waiters.set(id, remaining);
          else waiters.delete(id);
        };
        const finish = (effect: Effect): void => {
          cleanup();
          resolve(effect);
        };
        const fail = (error: unknown): void => {
          cleanup();
          reject(error);
        };
        const cancel = (): void => {
          void enqueue(() => cancelEffectOne(ref)).then(finish, fail);
        };
        const list = waiters.get(id) ?? [];
        list.push(finish);
        waiters.set(id, list);
        const timer = setTimeout(() => {
          void enqueue(async () => {
            await expireLinked(nowPlus(now, leftMs));
            const list2 = waiters.get(id);
            if (list2 !== undefined) {
              waiters.delete(id);
              const current = held.get(id) as Held;
              for (const one of list2) {
                one(view(id, current));
              }
            }
          }).catch(fail);
        }, leftMs);
        timer.unref?.();
        signal?.addEventListener("abort", cancel, { once: true });
        if (signal?.aborted) cancel();
      });
    },

    async dispatch(ref, request): Promise<EffectReceipt> {
      const { recheck, run } = request;
      const loaded = load(ref);
      assertScope(loaded.id, request);
      rejectUnlessDispatchable(loaded.entry);
      const stillGood = await recheck(view(loaded.id, loaded.entry));
      await enqueue(async () => {
        const { id, entry } = load(ref);
        rejectUnlessDispatchable(entry);
        assertScope(id, request);
        if (!stillGood) {
          const failed: Held = { ...entry, state: "failed" };
          await persist({ effects: [{ id, entry: failed }] });
          held.set(id, failed);
          throw createPrologueError(
            "POLICY_DENIED",
            "The Host rechecked current facts before dispatch and refused; nothing was executed.",
          );
        }
        const next: Held = { ...entry, state: "dispatching", dispatches: entry.dispatches + 1 };
        await persist({ effects: [{ id, entry: next }] });
        held.set(id, next);
      });

      const { id, entry } = load(ref);
      const rememberResult = async (next: Held, required: boolean): Promise<void> => {
        await enqueue(async () => {
          const live = load(ref).entry;
          const written: Held = { ...live, state: next.state };
          try {
            await persist({ effects: [{ id, entry: written }] });
            held.set(id, written);
          } catch (error) {
            held.set(id, { ...live, state: "reconcile-required" });
            if (required) {
              throw error;
            }
          }
        });
      };

      let permit: DispatchPermit | undefined;
      try {
        permit = await input.authority?.openDispatch({
          fingerprint: entry.proposal.inputFingerprint,
          policyReceipt: id,
          ttlMs: DISPATCH_TTL_MS,
        });
      } catch (error) {
        const knownClear = await hostKnowsNotDispatched(load(ref).entry);
        await rememberResult({ ...load(ref).entry, state: knownClear ? "failed" : "reconcile-required" }, false);
        throw error;
      }
      try {
        assertScope(id, request);
        await run(view(id, load(ref).entry));
      } catch (error) {
        const code = (error as { code?: unknown } | undefined)?.code;
        const unknown = code === "EFFECT_RECONCILE_REQUIRED";
        await rememberResult(
          { ...load(ref).entry, state: unknown ? "reconcile-required" : "failed" },
          true,
        );
        if (permit !== undefined && !unknown) {
          await input.authority?.closeDispatch({ permit, ok: false }).catch(() => undefined);
        }
        throw error;
      }
      try {
        if (permit !== undefined) {
          await input.authority?.closeDispatch({ permit, ok: true });
        }
      } catch (error) {
        await rememberResult({ ...load(ref).entry, state: "reconcile-required" }, false);
        throw error;
      }
      try {
        await rememberResult({ ...load(ref).entry, state: "completed" }, true);
      } catch (error) {
        await rememberResult({ ...load(ref).entry, state: "reconcile-required" }, false);
        throw error;
      }
      const done = load(ref).entry;
      return { ref, state: done.state, dispatches: done.dispatches };
    },

    async inspectDispatch(ref: ExactRef<"effect">): Promise<DispatchReceipt> {
      const { entry } = load(ref);
      if (input.authority === undefined) {
        return {
          fingerprint: entry.proposal.inputFingerprint,
          state: "unknown",
          receiptId: undefined,
          ok: undefined,
        };
      }
      return input.authority.inspectDispatch({ fingerprint: entry.proposal.inputFingerprint });
    },

    async reconcile(ref: ExactRef<"effect">, proof: DispatchProof): Promise<Effect> {
      const { id, entry } = load(ref);
      if (entry.state !== "reconcile-required") {
        throw createPrologueError(
          "EFFECT_RECONCILE_REQUIRED",
          `This effect is ${entry.state}; only a reconciling effect can be settled with a proof.`,
        );
      }
      if (input.authority === undefined) {
        return view(id, entry);
      }
      const settled = await input.authority.settleDispatch({
        fingerprint: entry.proposal.inputFingerprint,
        proof,
      });
      if (settled.state === "unknown") {
        return view(id, entry);
      }
      return enqueue(async () => {
        const current = held.get(id);
        if (current === undefined || current.state !== "reconcile-required") {
          return view(id, current ?? entry);
        }
        current.state = settled.state === "dispatched" && settled.ok === true ? "completed" : "failed";
        await persist({ effects: [{ id, entry: current }] });
        return view(id, current);
      });
    },

    remember(rule: PolicyRule, options?: { readonly run?: ExactRef<"run"> }): void {
      if (rule.effect !== "approved") {
        throw createPrologueError(
          "POLICY_RULE_INVALID",
          "Only a standing approval can be remembered from an approval.",
        );
      }
      const run = options?.run;
      if (run === undefined) {
        learned.push(rule);
        return;
      }
      if (run.kind !== "run" || typeof run.id !== "string" || run.id.length === 0) {
        throw createPrologueError("POLICY_RULE_INVALID", "An approval bound to a run needs that run's reference.");
      }
      if (releasedRuns.has(run.id)) {
        throw createPrologueError(
          "RUN_NOT_RUNNING",
          "That run has already ended; an approval bound to it would never apply.",
        );
      }
      // 冻一份：App 手里那个对象之后再改，改不到这一轮已经认下的东西。
      const frozen: PolicyRule = Object.freeze({
        ...rule,
        ...(rule.kinds === undefined ? {} : { kinds: Object.freeze([...rule.kinds]) }),
        ...(rule.match === undefined ? {} : { match: Object.freeze(structuredClone(rule.match)) }),
      });
      const list = boundToRun.get(run.id) ?? [];
      list.push(frozen);
      boundToRun.set(run.id, list);
    },

    remembered(): readonly PolicyRule[] {
      return Object.freeze([...learned]);
    },

    forget(match: RuleMatcher): number {
      const wanted = JSON.stringify(canonicalMatcher(match));
      let removed = 0;
      const sweep = (list: PolicyRule[]): void => {
        for (let index = list.length - 1; index >= 0; index -= 1) {
          const held = list[index]!.match;
          if (held !== undefined && JSON.stringify(canonicalMatcher(held)) === wanted) {
            list.splice(index, 1);
            removed += 1;
          }
        }
      };
      sweep(learned);
      for (const [run, list] of boundToRun) {
        sweep(list);
        if (list.length === 0) boundToRun.delete(run);
      }
      return removed;
    },

    releaseRun(run: ExactRef<"run">): number {
      releasedRuns.add(run.id);
      const dropped = boundToRun.get(run.id)?.length ?? 0;
      boundToRun.delete(run.id);
      return dropped;
    },

    cancel(ref: ExactRef<"effect">): Promise<Effect> {
      return enqueue(() => cancelEffectOne(ref));
    },

    hydrate(now: ClockReading): Promise<void> {
      return enqueue(() => hydrateOne(now));
    },

    readRecovery(): Promise<EffectRecoveryReport> {
      return enqueue(async () => {
        const unavailable: { kind: "pending" | "effect"; why: string }[] = [];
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

        const storedPendings = new Map<string, HeldPending>();
        if (input.store !== undefined) {
          try {
            const loaded = await input.store.loadAll();
            if (loaded.effectIssue !== undefined) {
              note("effect", loaded.effectIssue);
            }
            if (loaded.pendingIssue !== undefined) {
              note("pending", loaded.pendingIssue);
            }
            for (const one of loaded.pendings) {
              storedPendings.set(one.id, one.held);
            }
          } catch (error) {
            note("effect", error);
            note("pending", error);
          }
        }

        const effects = [...held.entries()].map(([id, entry]) => {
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
}
