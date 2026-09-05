import type { DispatchPermit, DispatchProof, DispatchReceipt } from "../../host/core/index.js";
import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  evaluate,
  OUTCOME_SEVERITY,
  type EffectKind,
  type PolicyDecision,
  type PolicyOutcome,
  type PolicyRule,
  narrowestMatch,
  type PolicySubject,
  type PolicyTarget,
  type RuleMatcher,
  type RuleScope,
} from "./rules.js";
import {
  createPendingLedger,
  type Pending,
  type PendingLedger,
  type PendingStore,
} from "./pending.js";
import type { Posture } from "./posture.js";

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
  /** 这一笔要逃出沙箱。见 `PolicyTarget.escalation`。 */
  readonly escalation?: boolean;
  /** 给人看的提案。不含密钥和不必需正文。 */
  readonly summary: string;
  /** 输入指纹。**同一键同一内容只准备一次**，不新长版本。 */
  readonly inputFingerprint: string;
  /** 等人的存活时间。 */
  readonly approvalTtlMs?: number;
}

export interface Effect {
  readonly ref: ExactRef<"effect">;
  readonly state: EffectState;
  readonly proposal: EffectProposal;
  readonly decision: PolicyDecision;
  readonly pending: Pending | undefined;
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
  /**
   * 只求值，不准备。
   *
   * 钩子要在**策略地板之上**加严，所以它得先知道地板是什么。而准备一笔
   * 再取消，会在账上留下一条从没打算做的动作。所以给一个纯求值入口。
   */
  evaluate(proposal: EffectProposal): PolicyDecision;
  /**
   * 准备。**这一步目标副作用次数为零**，也不签发批准或派出名额。
   *
   * `restrict` 是钩子这类外层加的额外收紧。**只能加严**：它把放行变成
   * 询问或拒绝，但把不了拒绝变成放行——那是硬边界。
   */
  prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome): Effect;
  get(ref: ExactRef<"effect">): Effect | undefined;
  /**
   * 还没落定的那些：**已经派出、结果未知**的。
   *
   * 崩溃之后要列得出来——这一类不能自动重派，也不能当成没发生过。
   */
  openEffects(): readonly Effect[];
  /**
   * 按内容指纹找那一笔。
   *
   * 链上本来就维护着「同键同内容只准备一次」这张映射——这里只是把它读
   * 出来。**没有这个读口，消费 App 就做不出审批界面**：`dispatch` 在
   * 未授权时抛错，而抛错里没有待处理项的引用，于是「有一笔写在等你点」
   * 这件事在界面上无从表达，审批也就只剩「失败」一种观感。
   */
  find(inputFingerprint: string): Effect | undefined;
  /** 回答等人。授权与否由等人账说，不由调用方猜。 */
  readonly pendings: PendingLedger;
  /**
   * 把等人的结果接回动作。
   *
   * `remember` 是人点允许时顺带说的「以后都行」。写回在这里做，**不
   * 让调用方自己去调 `remember`**：那等于把「记没记住」变成 App 会不
   * 会忘的事，而人以为自己已经设好了。
   */
  settle(
    ref: ExactRef<"effect">,
    authorized: boolean,
    remember?: Readonly<{ scope: RuleScope; match?: RuleMatcher }>,
  ): Effect;
  /** 派出。Host 先复核，再占名额，最多执行一次。 */
  dispatch(
    ref: ExactRef<"effect">,
    input: { readonly recheck: HostRecheck; readonly run: EffectRun },
  ): Promise<EffectReceipt>;
  /** 取消尚未派出的。**已派出的不能用取消冒充没执行。** */
  cancel(ref: ExactRef<"effect">): Effect;
  /**
   * 按指纹问 Host：这一笔到底派出去没有。
   *
   * **只有 Host 答得出。** 重启之后 JS 侧只知道「我准备过」，
   * 而「我这边没记录所以大概没发出」正是这一册禁的那句话。
   */
  inspectDispatch(ref: ExactRef<"effect">): Promise<DispatchReceipt>;
  /**
   * 凭证明把 `unknown` 收成成功或失败。
   *
   * **只有两种证明收得了口**：Host 自己那份回执，或者「已知没发生」
   * 的断言。**证明无效就继续对账**——禁止自动再做。
   */
  reconcile(ref: ExactRef<"effect">, proof: DispatchProof): Promise<Effect>;
  /**
   * 把人刚批的这一笔**记成一条规则**，下次同类不再问。
   *
   * 只接 `allow` 之后的调用——见 `PendingLedger` 那一侧的判断。
   * 写进来的规则**排在冻住的规则集之后**：它加不进新的允许优先级，
   * 只是在没人拒绝、也没人要问的时候把结果变成放行。
   *
   * 冻住的是**外面给的**规则集。人在这次运行里自己批的算这次运行的
   * 一部分，所以它对后面几笔立刻生效——那正是人点「以后都允许」时
   * 想要的；等到下一次 Run 才生效等于没记。
   */
  remember(rule: PolicyRule): void;
  /** 这次运行里人自己批出来的规则。App 拿它落盘到 user / project。 */
  remembered(): readonly PolicyRule[];
  /**
   * 等到这一笔**不再等人**。
   *
   * 这是「引擎停住」的落点：没有它，工具那道门只能把「在等人」当成
   * 一次失败抛出去，于是模型收到一句「你的工具挂了」然后接着干——
   * 人还没点，Run 已经往下走了。
   *
   * 人答完（`settle`）、被取消、或者那笔等待过期，都会醒。**醒不等于
   * 被批准**：回来的是那一笔当时的状态，授权与否看它自己。
   */
  whenSettled(ref: ExactRef<"effect">, now: ClockReading): Promise<Effect>;
}

/**
 * 派出权威这一口。**只要 Host 那四个方法**，不要整个 Host。
 *
 * 窄到这个程度，是因为链只关心「派出去没有」这一个事实；把整个
 * `PrologueHost` 传进来会让这一层顺手拿到出网和文件，那不是它的事。
 */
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

/**
 * 派出许可活多久。
 *
 * 准备到执行是**同一个用户动作**，给足余量就行；久到能被捡起来重放
 * 就失去意义了。
 */
const DISPATCH_TTL_MS = 60_000;

interface Held {
  state: EffectState;
  proposal: EffectProposal;
  decision: PolicyDecision;
  pendingRef: ExactRef<"pending"> | undefined;
  dispatches: number;
}

export function createEffectChain(input: {
  readonly newId: () => string;
  readonly rules: readonly PolicyRule[];
  readonly posture: Posture;
  /**
   * 等待账落盘用的口。**不给就是纯内存的**——进程一重启，「有一笔写
   * 在等你点」这件事就消失了。
   */
  readonly pendingStore?: PendingStore;
  /**
   * 派出权威。**「这一笔派出去没有」的真值来源。**
   *
   * 不给的话，栅栏就只剩 JS 侧那个计数器——它在崩溃之后不成立，
   * 所以对账也就无从收口。
   */
  readonly authority?: DispatchAuthority;
}): EffectChain {
  /** 人在这次运行里自己批出来的。**永远排在冻住的规则集后面。** */
  const learned: PolicyRule[] = [];
  /** 在等这一笔醒过来的人。一笔可以有多个等的人。 */
  const waiters = new Map<string, ((effect: Effect) => void)[]>();

/**
 * 往前推一段时间的读数。
 *
 * 只推单调钟：过期判定只看它。墙钟一起推的话，一次校时就能把「过期」
 * 算错——那正是不用墙钟判过期的原因。
 */
  const nowPlus = (reading: ClockReading, ms: number): ClockReading => ({
    wallTimeMs: reading.wallTimeMs,
    monotonicMs: reading.monotonicMs + ms,
  });

  /** 提案 → 策略目标。`escalation` 不给就是不逃。 */
  const targetOf = (proposal: EffectProposal): PolicyTarget => ({
    kind: proposal.kind,
    subject: proposal.subject,
    ...(proposal.escalation === undefined ? {} : { escalation: proposal.escalation }),
  });

  /** 这一笔离开「等人」了，叫醒所有等的人。 */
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
  const inForce = (): readonly PolicyRule[] =>
    learned.length < 1 ? input.rules : [...input.rules, ...learned];
  const held = new Map<string, Held>();
  // 同一输入指纹只准备一次，不新长版本。
  const byFingerprint = new Map<string, string>();
  const pendings = createPendingLedger(input.newId, input.pendingStore);

  const view = (id: string, entry: Held): Effect => ({
    ref: mintRef("effect", id),
    state: entry.state,
    proposal: entry.proposal,
    decision: entry.decision,
    pending: entry.pendingRef === undefined ? undefined : pendings.get(entry.pendingRef),
  });

  const load = (ref: ExactRef<"effect">): { id: string; entry: Held } => {
    const entry = held.get(ref.id);
    if (entry === undefined) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "There is no such effect.");
    }
    return { id: ref.id, entry };
  };

  return {
    pendings,

    evaluate(proposal: EffectProposal): PolicyDecision {
      return evaluate(inForce(), targetOf(proposal), input.posture);
    },

    prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome): Effect {
      const existing = byFingerprint.get(proposal.inputFingerprint);
      if (existing !== undefined) {
        // 同一键同一内容再来一次：回原来那一笔，不新长版本。
        return view(existing, held.get(existing) as Held);
      }

      const target: PolicyTarget = targetOf(proposal);
      const ruled = evaluate(inForce(), target, input.posture);
      // **只能加严。** 外层给的 `restrict` 把放行变成询问或拒绝，
      // 但把不了拒绝变成放行。
      const decision: PolicyDecision =
        restrict === undefined || OUTCOME_SEVERITY[restrict] <= OUTCOME_SEVERITY[ruled.outcome]
          ? ruled
          : { ...ruled, outcome: restrict, reason: "hook-restricted" };

      const id = input.newId();
      const entry: Held = {
        state: decision.outcome === "deny" ? "denied" : decision.outcome === "ask" ? "awaiting-approval" : "authorized",
        proposal,
        decision,
        pendingRef: undefined,
        dispatches: 0,
      };

      if (decision.outcome === "ask") {
        // 不能先把动作标成等待却没有等待记录——所以这两件事一起落。
        const pending = pendings.open(
          {
            kind: "effect-approval",
            why: decision.why ?? proposal.summary,
            ttlMs: proposal.approvalTtlMs ?? 10 * 60 * 1000,
            effectRef: mintRef("effect", id),
          },
          now,
        );
        entry.pendingRef = pending.ref;
      }

      held.set(id, entry);
      byFingerprint.set(proposal.inputFingerprint, id);
      return view(id, entry);
    },

    find(inputFingerprint: string): Effect | undefined {
      const id = byFingerprint.get(inputFingerprint);
      return id === undefined ? undefined : view(id, held.get(id) as Held);
    },

    get(ref: ExactRef<"effect">): Effect | undefined {
      const entry = held.get(ref.id);
      return entry === undefined ? undefined : view(ref.id, entry);
    },

    openEffects(): readonly Effect[] {
      return Object.freeze(
        [...held.entries()]
          .filter(([, entry]) => entry.state === "reconcile-required")
          .map(([id]) => view(id, held.get(id) as never)),
      );
    },

    settle(
      ref: ExactRef<"effect">,
      authorized: boolean,
      remember?: Readonly<{ scope: RuleScope; match?: RuleMatcher }>,
    ): Effect {
      const { id, entry } = load(ref);
      if (entry.state !== "awaiting-approval") {
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `This effect is ${entry.state}; it is not waiting on a person.`,
        );
      }
      // 只有 allow 会把动作变成已授权。`later` 传进来的是 false——
      // 不能因为没人点按钮就把询问当成已经批准。
      entry.state = authorized ? "authorized" : "denied";
      if (authorized && remember !== undefined) {
        /*
         * 写回只跟着**真的授权**走。没批准就记一条允许，等于把一次
         * 犹豫读成了同意。
         *
         * 不给 `match` 就取最窄的那条：人点的是「这一次可以」，放宽
         * 得是人自己再说一次。
         */
        learned.push({
          source: remember.scope === "session" ? "runtime" : remember.scope,
          // **`approved` 不是 `allow`。** 见 `RuleEffect`：一条普通的允许
          // 盖不过站着的 `ask`，那样「下次不再问」根本不成立。
          effect: "approved",
          match: remember.match ?? narrowestMatch(entry.proposal.subject),
          why: "A person allowed this and asked to be remembered.",
        });
      }
      const settled = view(id, entry);
      wake(id, settled);
      return settled;
    },

    async whenSettled(ref: ExactRef<"effect">, now: ClockReading): Promise<Effect> {
      const { id, entry } = load(ref);
      if (entry.state !== "awaiting-approval") {
        // 已经不在等人了。**不挂在这儿等一个永远不来的答案。**
        return view(id, entry);
      }
      const pending = entry.pendingRef;
      if (pending === undefined) {
        return view(id, entry);
      }
      const open = pendings.get(pending);
      /*
       * 也给过期留一条醒的路。
       *
       * 过期时没人会调 `settle`，只挂在 `settle` 上就会等到天荒地老——
       * 而那笔等待早就作废了。所以到点自己去扫一次。
       */
      const leftMs = Math.max(0, (open?.expiresAtMs ?? now.monotonicMs) - now.monotonicMs);
      return new Promise<Effect>((resolve) => {
        const list = waiters.get(id) ?? [];
        list.push(resolve);
        waiters.set(id, list);
        const timer = setTimeout(() => {
          // 到点了：把过期定死，然后按当时的状态醒。
          pendings.sweep(nowPlus(now, leftMs));
          const list2 = waiters.get(id);
          if (list2 !== undefined) {
            waiters.delete(id);
            for (const one of list2) {
              one(view(id, entry));
            }
          }
        }, leftMs);
        timer.unref?.();
      });
    },

    async dispatch(ref, { recheck, run }): Promise<EffectReceipt> {
      const { id, entry } = load(ref);
      if (entry.state === "dispatching" || entry.dispatches > 0) {
        // 派出栅栏：已派出不得再派。同一批准被重试，不变成第二次执行。
        throw createPrologueError(
          "EFFECT_ALREADY_DISPATCHED",
          "This effect already claimed its single dispatch slot.",
        );
      }
      if (entry.state !== "authorized") {
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `This effect is ${entry.state}; only an authorized effect may be dispatched.`,
        );
      }

      // Host 在执行前重新核对当前事实。不过就失败，执行次数为零。
      const stillGood = await recheck(view(id, entry));
      if (!stillGood) {
        entry.state = "failed";
        throw createPrologueError(
          "POLICY_DENIED",
          "The Host rechecked current facts before dispatch and refused; nothing was executed.",
        );
      }

      /*
       * **栅栏的真值在 Host 那边。**
       *
       * JS 侧那个 `dispatches` 计数器是本进程的记忆——崩溃就没了，
       * 重启之后这一笔就成了薛定谔的。所以先跟 Host 开一笔：同一指纹
       * 第二次来它自己会拒，而且它的记录**落盘**。
       */
      const permit = await input.authority?.openDispatch({
        fingerprint: entry.proposal.inputFingerprint,
        policyReceipt: id,
        ttlMs: DISPATCH_TTL_MS,
      });
      entry.state = "dispatching";
      entry.dispatches += 1;
      try {
        await run(view(id, entry));
        entry.state = "completed";
        if (permit !== undefined) {
          await input.authority?.closeDispatch({ permit, ok: true });
        }
      } catch (error) {
        // 结果未知的那种失败进对账，绝不自动再做一次。
        const code = (error as { code?: unknown } | undefined)?.code;
        const unknown = code === "EFFECT_RECONCILE_REQUIRED";
        entry.state = unknown ? "reconcile-required" : "failed";
        if (permit !== undefined && !unknown) {
          /*
           * 明确失败的收口，让 Host 也记下来。
           *
           * **结果未知的那一笔不收** —— 收了就等于替它断言「没发生」，
           * 而那正是要靠证明才能说的话。
           */
          await input.authority?.closeDispatch({ permit, ok: false }).catch(() => undefined);
        }
        throw error;
      }
      return { ref, state: entry.state, dispatches: entry.dispatches };
    },

    async inspectDispatch(ref: ExactRef<"effect">): Promise<DispatchReceipt> {
      const { entry } = load(ref);
      if (input.authority === undefined) {
        /*
         * 没接派出权威。**不许猜。**
         *
         * 「我这边没记录，所以大概没发出」正是这一册禁的那句话——
         * 说不出就报 `unknown`，让它留在对账里。
         */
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
        // 没有真值来源就收不了口。留在对账里。
        return view(id, entry);
      }
      const settled = await input.authority.settleDispatch({
        fingerprint: entry.proposal.inputFingerprint,
        proof,
      });
      /*
       * **证明无效就还是对账中。**
       *
       * Host 回 `unknown` 表示这份证明它不认——那这一笔就不动，
       * 不许因为「有人交了个东西过来」就当收了口。
       */
      if (settled.state === "unknown") {
        return view(id, entry);
      }
      entry.state = settled.state === "dispatched" && settled.ok === true ? "completed" : "failed";
      return view(id, entry);
    },

    remember(rule: PolicyRule): void {
      if (rule.effect !== "approved") {
        /*
         * 写回只写**人批过的那一档**。
         *
         * 拒绝和询问也能写回的话，一次「这次别做」就会变成一条谁也看
         * 不见的长期禁令——而那本该是 App 明确配的规则，不是从一次
         * 回答里长出来的。
         */
        throw createPrologueError(
          "POLICY_RULE_INVALID",
          "Only a standing approval can be remembered from an approval.",
        );
      }
      learned.push(rule);
    },

    remembered(): readonly PolicyRule[] {
      return Object.freeze([...learned]);
    },

    cancel(ref: ExactRef<"effect">): Effect {
      const { id, entry } = load(ref);
      if (entry.dispatches > 0 || entry.state === "dispatching") {
        // 已经派出的不能用取消冒充没执行。
        throw createPrologueError(
          "EFFECT_ALREADY_DISPATCHED",
          "This effect was already dispatched; cancelling cannot pretend it did not happen.",
        );
      }
      if (entry.state === "completed" || entry.state === "denied" || entry.state === "cancelled") {
        return view(id, entry);
      }
      if (entry.pendingRef !== undefined) {
        const pending = pendings.get(entry.pendingRef);
        if (pending?.state === "open") {
          pendings.cancel(entry.pendingRef);
        }
      }
      entry.state = "cancelled";
      return view(id, entry);
    },
  };
}
