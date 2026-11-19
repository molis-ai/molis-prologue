import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 一个长任务被**认领**，认领带一段租约。
 *
 * 不拥有：租约原语本身（在 `host/lease`）、任务图状态、子任务派出。
 * **这一册不自己实现锁**——JavaScript 侧自己宣布「我拿到了」，等于把
 * 跨进程的独占降级成本进程的一个布尔值。
 */

/** 这一册要 Host 的哪四件事。**只要租约那几个方法。** */
export interface ClaimLeasePort {
  acquireLease(input: {
    readonly resource: string;
    readonly ttlMs: number;
  }): Promise<{ readonly id: string; readonly holder: string; readonly expiresAtMs: number }>;
  renewLease(input: {
    readonly leaseId: string;
    readonly ttlMs: number;
  }): Promise<{ readonly id: string; readonly holder: string; readonly expiresAtMs: number }>;
  releaseLease(leaseId: string): Promise<void>;
  listLeases(): Promise<
    readonly {
      readonly id: string;
      readonly resource: string;
      readonly holder: string;
      readonly expiresAtMs: number;
      readonly expired: boolean;
    }[]
  >;
}

/**
 * 这个任务**接不接得下去**。
 *
 * 上一个持有者挂了之后，另一个工人想接。判据只有两条，而且都要**能
 * 证明**，不是「大概没事」：
 */
export type Reentrancy =
  /**
   * 每一步都幂等：做两遍和做一遍一样。**接得。**
   */
  | "idempotent"
  /**
   * 不幂等，但**上一步的状态判定得了**——回执明确说了派没派出。
   * 说了没派出就接得下去；说了派出了，那一步就当它做过。
   */
  | "checkpointed"
  /**
   * 说不清。**接不得**，进对账交给人。
   *
   * 这是默认：一个没人声明过重入性的任务，唯一安全的读法是「不知道」。
   */
  | "unknown";

export interface ClaimInput {
  readonly taskId: string;
  /** 租约多久。**干活期间要续**。 */
  readonly ttlMs: number;
  /**
   * 这个任务接不接得下去。**默认说不清。**
   *
   * 「租约过期就自动重跑」是这一册明确不学的：那对非幂等的任务等于
   * 做两次，而两次转账、两次发信是不一样的。
   */
  readonly reentrancy?: Reentrancy;
}

export interface Claim {
  readonly taskId: string;
  readonly leaseId: string;
  readonly holder: string;
  readonly expiresAtMs: number;
  readonly reentrancy: Reentrancy;
}

/** 崩溃之后列出来的那一条。**不自动重派**——列出来是给人看的。 */
export interface OutstandingClaim {
  readonly taskId: string;
  readonly holder: string;
  readonly expiresAtMs: number;
  readonly expired: boolean;
  /**
   * 过期之后接不接得手。
   *
   * `false` 就是**进对账**：不是「再等等」，是「这一件只有人能决定」。
   */
  readonly reclaimable: boolean;
}

export interface ClaimRegistry {
  /** 认领。**同一任务同时只有一个持有者**——那件事由 Host 的租约保证。 */
  claim(input: ClaimInput): Promise<Claim>;
  /** 续约。**过期不能续**，只能重新认领。 */
  renew(claim: Claim, ttlMs: number): Promise<Claim>;
  /** 释放。**已经放开的再放一次不是错误。** */
  release(claim: Claim): Promise<void>;
  /**
   * 过期之后接手。
   *
   * **只有能证明「还能安全接着做」的那种才允许。** 否则进对账。
   */
  reclaim(input: ClaimInput): Promise<Claim>;
  /** 崩溃后列出「还挂在谁名下、什么时候过期」。**不自动重派。** */
  outstanding(): Promise<readonly OutstandingClaim[]>;
}

/** 任务在租约里叫什么。**带前缀**，不和别的资源撞。 */
function resourceOf(taskId: string): string {
  return `task:${taskId}`;
}

export function createClaimRegistry(port: ClaimLeasePort): ClaimRegistry {
  /**
   * 这个任务声明过什么重入性。
   *
   * **只记声明，不记谁在跑**——「谁在跑」是租约那一侧的事实，在这儿
   * 再存一份就会有两个答案。
   */
  const declared = new Map<string, Reentrancy>();

  const acquire = async (input: ClaimInput): Promise<Claim> => {
    const reentrancy = input.reentrancy ?? "unknown";
    const lease = await port.acquireLease({
      resource: resourceOf(input.taskId),
      ttlMs: input.ttlMs,
    });
    declared.set(input.taskId, reentrancy);
    return {
      taskId: input.taskId,
      leaseId: lease.id,
      holder: lease.holder,
      expiresAtMs: lease.expiresAtMs,
      reentrancy,
    };
  };

  return {
    claim: acquire,

    async renew(claim, ttlMs): Promise<Claim> {
      /*
       * 续约走 Host。**过期能不能续由它说**——这一册再判一次的话，
       * 判据就有两份，而只有一份看得见真实时钟。
       */
      const lease = await port.renewLease({ leaseId: claim.leaseId, ttlMs });
      return { ...claim, holder: lease.holder, expiresAtMs: lease.expiresAtMs };
    },

    async release(claim): Promise<void> {
      await port.releaseLease(claim.leaseId);
    },

    async reclaim(input): Promise<Claim> {
      const prior = declared.get(input.taskId);
      const reentrancy = prior === "unknown" ? "unknown" : (input.reentrancy ?? prior ?? "unknown");
      if (reentrancy === "unknown") {
        /*
         * **说不清就不接。**
         *
         * 「租约过期就自动重跑」对非幂等的任务等于做两次——两次转账、
         * 两次发信不是一回事。进对账，交给人。
         */
        throw createPrologueError(
          "CLAIM_NOT_REENTRANT",
          `Task "${input.taskId}" does not declare that it can be safely resumed; it goes to reconciliation instead of being picked up.`,
        );
      }
      /*
       * 接手仍然**走同一个认领口**。
       *
       * 上一段租约还没过期的话，Host 会拒——「被别人认领了」和「我的
       * 租约丢了」是两件事，而这一层不该自己判哪一件成立。
       */
      return acquire({ ...input, reentrancy });
    },

    async outstanding(): Promise<readonly OutstandingClaim[]> {
      const leases = await port.listLeases();
      return Object.freeze(
        leases
          .filter((one) => one.resource.startsWith("task:"))
          .map((one) => {
            const taskId = one.resource.slice("task:".length);
            const reentrancy = declared.get(taskId) ?? "unknown";
            return {
              taskId,
              holder: one.holder,
              expiresAtMs: one.expiresAtMs,
              expired: one.expired,
              /*
               * **过期了才谈得上接手。**
               *
               * 没过期的那些接不了也不该标成「不可接」——它们只是还
               * 有人在干。
               */
              reclaimable: one.expired && reentrancy !== "unknown",
            };
          }),
      );
    },
  };
}

/** 取消要传到持有者。**这一册只说传给谁**，怎么停是持有者的事。 */
export function holderOf(claim: Claim): { readonly holder: string; readonly leaseId: string } {
  return { holder: claim.holder, leaseId: claim.leaseId };
}
