import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { intersectPermissions, type EffectivePermissions } from "./subagent.js";

/**
 * 另派一个隔离的评审者来看产物。**默认关。**
 *
 * 不拥有：Agent 默认的同轮校验、任务图验收、产品审稿 UI。
 *
 * 「谁来审这次产物」是**一个**决定的两档：
 *
 * 1. **同轮校验（默认开）** ——在同一个 Run 里核一遍，归 Agent。
 *    关掉就没有评审开销；**关掉是合法配置，不是降级**。
 * 2. **隔离评审（默认关，要显式打开）** ——就是这一册。独立评审者、
 *    轮数和预算，通不过就停给人。
 *
 * 两档不互相顶：**打开隔离评审不会把同轮那一档关掉**，同轮成立也不
 * 代表隔离这一档成立。净室笔记里「不学每 Run 默认再烧一轮隔离评审」
 * 说的就是默认那一档为什么是关的。
 */

export type RefineState =
  /** 没打开。**调用次数为零。** */
  | "off"
  | "reviewing"
  | "passed"
  /** 轮数或预算用完，通不过。**交人。** */
  | "handed-to-human"
  | "cancelled";

/** 评审者交回来的结构化结果。**`wait` 完了不等于「对」。** */
export interface ReviewVerdict {
  readonly passed: boolean;
  /** 没过的话，哪几条。给人看，也给下一轮修。 */
  readonly findings: readonly string[];
}

export interface RefineBudget {
  /** 最多评几轮。**有界**——不然一份改不好的产物会一直烧下去。 */
  readonly maxRounds: number;
  /** 最多花多少。单位由 App 定，这一册只管别超。 */
  readonly maxSpend: number;
  /**
   * 最多评多久。
   *
   * 和轮数、预算**是三件事**：一个评审者可以一轮不花钱地卡住很久。
   * 轮数管「来回几次」，预算管「烧掉多少」，这一条管「人还要等多久」。
   */
  readonly maxMillis: number;
}

export const DEFAULT_REFINE_BUDGET: RefineBudget = {
  maxRounds: 3,
  maxSpend: 100,
  maxMillis: 5 * 60_000,
};

export interface RefineRequest {
  /** 审哪一份产物。 */
  readonly artifactRef: ExactRef<"artifact">;
  /**
   * 派活的那个 Run。**评审者的权限不能比它宽。**
   */
  readonly parent: EffectivePermissions;
  /** 评审者要哪些工具。**求交之后可能更少**，多要不会多给。 */
  readonly wants: readonly string[];
  readonly budget?: RefineBudget;
}

export interface RefineRound {
  readonly round: number;
  readonly verdict: ReviewVerdict;
  readonly spent: number;
}

export interface RefineSession {
  readonly ref: ExactRef<"refine">;
  readonly artifactRef: ExactRef<"artifact">;
  readonly state: RefineState;
  /** 评审者这一次真正拿到的权限。**父亲 ∩ 请求 ∩ Host ∩ 策略。** */
  readonly permissions: EffectivePermissions;
  readonly rounds: readonly RefineRound[];
  readonly spent: number;
  /** 为什么停在这儿。交人时是这一句。 */
  readonly why: string | undefined;
}

/**
 * 派一个评审者出去，等它把结构化结果交回来。
 *
 * **App 或插件提供。** 这一册不认识评审者怎么跑——它只管隔离、轮数、
 * 预算，以及「谁不能给自己盖章」。
 */
export type Reviewer = (input: {
  readonly artifactRef: ExactRef<"artifact">;
  readonly permissions: EffectivePermissions;
  readonly round: number;
}) => Promise<{ readonly verdict: ReviewVerdict; readonly spent: number }>;

export interface RefineDeps {
  readonly newId: () => string;
  /**
   * 单调钟。**Host 那一份**，不是域代码自己去取的系统时钟。
   *
   * 判「过了多久」只看单调钟：墙钟一起推的话，一次校时就能把超时算错。
   */
  readonly now: () => Promise<number>;
  /** 这台 Host 支持哪些工具。求交的一元。 */
  readonly hostTools: () => readonly string[];
  /** 策略这一刻放行哪些工具。求交的一元。 */
  readonly policyTools: () => readonly string[];
  /**
   * 派评审者。**不给就是没打开这一档**——`open` 当场失败，而不是
   * 建一个永远等不到结果的评审。
   */
  readonly reviewer?: Reviewer;
  /**
   * 还有几笔结果未知的副作用。
   *
   * **有就挡住自动再评。** 上一轮做没做成都不知道，就照着它再审一遍，
   * 审的是一份说不清的产物。
   */
  readonly unsettled?: () => number;
}

export interface RefineEngine {
  /**
   * 默认关。**没显式打开时这个数一直是零。**
   *
   * 「未启用却声称已评审」是这一册的头号失败，所以次数得数得出来。
   */
  readonly reviews: number;
  /** 显式打开一次隔离评审。**不打开就一次都不派。** */
  open(request: RefineRequest, cancelled?: () => boolean): Promise<RefineSession>;
  get(ref: ExactRef<"refine">): RefineSession | undefined;
}

export function createRefineEngine(deps: RefineDeps): RefineEngine {
  const held = new Map<string, RefineSession>();
  let reviews = 0;

  return {
    get reviews() {
      return reviews;
    },

    async open(request, cancelled): Promise<RefineSession> {
      if (deps.reviewer === undefined) {
        /*
         * **没装评审者就是这一档没打开。**
         *
         * 建一个「在评审中」但永远等不到结果的会话更糟：界面上它一直
         * 转着，而没有任何东西在跑。
         */
        throw createPrologueError(
          "REFINE_UNAVAILABLE",
          "Detached review is not configured on this Runtime; nothing was reviewed.",
        );
      }
      const reviewer = deps.reviewer;
      const budget = request.budget ?? DEFAULT_REFINE_BUDGET;
      if (budget.maxRounds < 1) {
        throw createPrologueError("REFINE_UNAVAILABLE", "A detached review needs at least one round.");
      }
      /*
       * **权限岛：父亲 ∩ 请求 ∩ Host ∩ 策略，只收窄。**
       *
       * 借的是子 Agent 那一册那个求交——评审者本来就是一个子 Agent，
       * 两处各写一份的话，其中一处迟早会漏掉某一元。
       */
      const permissions = intersectPermissions({
        parent: request.parent,
        requested: { idempotencyKey: "refine", instruction: "review", tools: request.wants },
        host: deps.hostTools(),
        policyAllowed: deps.policyTools(),
      });

      const ref = mintRef("refine", deps.newId());
      const startedAt = await deps.now();
      const rounds: RefineRound[] = [];
      let spent = 0;
      let state: RefineState = "reviewing";
      let why: string | undefined;

      const settle = (): RefineSession => {
        const session: RefineSession = {
          ref,
          artifactRef: request.artifactRef,
          state,
          permissions,
          rounds: Object.freeze([...rounds]),
          spent,
          why,
        };
        held.set(ref.id, session);
        return session;
      };

      for (let round = 1; round <= budget.maxRounds; round += 1) {
        if (cancelled?.() === true) {
          /*
           * **没评完的不把产物标成已通过。**
           *
           * 取消是取消，不是「审过了」——这两件事在界面上差一个字，
           * 在后果上差一次没人看过的发布。
           */
          state = "cancelled";
          why = "That review was cancelled; the artifact was not marked as reviewed.";
          return settle();
        }
        if ((deps.unsettled?.() ?? 0) > 0) {
          /*
           * **未知副作用挡住自动再评。**
           *
           * 上一轮做没做成都不知道，照着它再审一遍，审的是一份说不清
           * 的产物。交人，不是自己接着评。
           */
          state = "handed-to-human";
          why = "There is an effect whose outcome is unknown; a person needs to reconcile it before reviewing again.";
          return settle();
        }
        reviews += 1;
        const done = await reviewer({ artifactRef: request.artifactRef, permissions, round });
        spent += done.spent;
        rounds.push({ round, verdict: done.verdict, spent: done.spent });
        if (done.verdict.passed) {
          state = "passed";
          return settle();
        }
        if ((await deps.now()) - startedAt >= budget.maxMillis) {
          /*
           * 时间用完。**交人。**
           *
           * 和预算分开判：一个评审者完全可能一轮不花钱地卡在那儿，那时
           * 预算这一条永远不会响，而人已经等了很久。
           */
          state = "handed-to-human";
          why = `That review ran past its ${String(budget.maxMillis)}ms limit without passing; a person needs to look.`;
          return settle();
        }
        if (spent >= budget.maxSpend) {
          /*
           * 预算用完。**交人**，不是「就这样吧」。
           *
           * 判在这里而不是下一轮开头：下一轮开头判的话，最后那一轮
           * 会先花掉再发现超了。
           */
          state = "handed-to-human";
          why = `That review spent ${String(spent)} of a ${String(budget.maxSpend)} budget without passing; a person needs to look.`;
          return settle();
        }
      }
      // 轮数用完还没过。**交人。**
      state = "handed-to-human";
      why = `That review used all ${String(budget.maxRounds)} round(s) without passing; a person needs to look.`;
      return settle();
    },

    get(ref): RefineSession | undefined {
      return held.get(ref.id);
    },
  };
}

/**
 * 评审者**不能当自己的批准门**。
 *
 * 副作用链上那一笔的批准者不能是这次评审的评审者——盖章的和被审的
 * 是同一个的话，「审过了」这三个字就没有任何信息。
 *
 * **单独一个断言，不藏在 `open` 里**：批准发生在链上，而链不认识评审
 * 这件事；把判断放在这里，接线的人就必须显式叫它一次。
 */
export function assertNotSelfAccepted(input: {
  readonly reviewerSubject: string;
  readonly approverSubject: string;
}): void {
  if (input.reviewerSubject === input.approverSubject) {
    throw createPrologueError(
      "REFINE_SELF_ACCEPTED",
      "The reviewer cannot be the one who approves its own review; a different subject has to sign off.",
    );
  }
}
