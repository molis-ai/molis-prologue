import type { ExactRef } from "../../kernel/core/index.js";
import {
  describeSubagentReport,
  type SubagentHandle,
  type SubagentRegistry,
  type SubagentReport,
} from "../../orchestration/core/index.js";
import type { DeliveryBox } from "../../delivery/core/index.js";

/**
 * 孩子的结果**自己回到父亲手上**。
 *
 * 两条路，说的是同一句话（`describeSubagentReport`）：
 *
 * 1. 父跑还在跑 → 留给确定性提醒（下一次工具观察后面），这里不动。
 * 2. 父跑已经收工 → 走投递 + 父 Session 自己的写入口，进它的**下一轮
 *    上下文**——和跨会话注入同一条路，不直写事件账，也不伪造一条回合。
 *
 * 父亲那一步要不要接着干，不在这里：只由那一步上的等待与接续决定（让出的父亲等的是孩子那一步结束，
 * [统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「接续」）。Runtime 不自己起续跑。
 *
 * 同一个孩子只写回一次：这里记一份、投递按幂等键、Session 按信封去重。
 * 它只组合已有主人——投递箱、Session 写入口——**不另开事件账，不另开第二条循环**。
 */
interface SubagentWritebackDeps {
  readonly registry: Pick<SubagentRegistry, "list" | "reportOf">;
  readonly delivery: Pick<DeliveryBox, "send" | "markDelivered">;
  readonly parentSession: ExactRef<"session">;
  readonly readClock: () => Promise<{ readonly wallTimeMs: number }>;
  /**
   * 收下一封已送达的注入信：投递箱记「接受」，再经**父 Session 现有的那个
   * 实例**自己的写入口收下。**不另开一个实例**——两个实例并发写同一条会话
   * 记录会互相踩版本，而 Run 收工那笔一旦踩输，终态事件就发不出来了。
   */
  readonly acceptInjection: (envelope: ExactRef<"envelope">) => Promise<unknown>;
  /** 父跑现在还在跑吗：在跑就留给提醒。 */
  readonly parentRunning: () => boolean;
  /** 写回失败往哪报。**不吞**——吞了父亲就静静地少了一份结果。 */
  readonly onFailure?: (what: string, error: unknown) => void;
}

export interface SubagentWriteback {
  /** 孩子到终态。父跑还在跑就留给提醒；父跑已收工就写回或叫醒。 */
  onChildSettled(handle: SubagentHandle, report: SubagentReport): Promise<void>;
  /** 父跑收工那一刻：这一跑派出的、已到终态、还没提醒过的，一次刷进去。 */
  flushForRun(parentRun: ExactRef<"run">, reminded: ReadonlySet<string>): Promise<void>;
}

export function createSubagentWriteback(deps: SubagentWritebackDeps): SubagentWriteback {
  /** 已经写回或叫醒过的孩子。**一次**。 */
  const written = new Set<string>();
  const writing = new Map<string, Promise<void>>();

  const inject = async (handle: SubagentHandle, report: SubagentReport): Promise<void> => {
    const now = (await deps.readClock()).wallTimeMs;
    /*
     * 送达 ≠ 接受 ≠ 完成——三步各走各的。这里 Runtime 既是寄信的（孩子
     * 那条 Session）也是收信人的代理：父亲派的孩子，父亲要它的结果，
     * 所以送到就替父亲收下。同键再送回的是原信，状态不倒退。
     */
    const sent = deps.delivery.send(
      {
        to: deps.parentSession,
        from: handle.session,
        kind: "inject",
        body: describeSubagentReport(handle, report),
        idempotencyKey: `subagent-report:${handle.ref.id}`,
      },
      now,
    );
    const delivered = sent.state === "queued" ? deps.delivery.markDelivered(sent.ref, now) : sent;
    if (delivered.state === "delivered" || delivered.state === "accepted") {
      await deps.acceptInjection(delivered.ref);
    }
  };

  const deliver = async (handle: SubagentHandle, report: SubagentReport): Promise<void> => {
    if (written.has(handle.ref.id)) {
      return;
    }
    const active = writing.get(handle.ref.id);
    if (active !== undefined) return active;
    const work = (async () => {
      try {
        await inject(handle, report);
        written.add(handle.ref.id);
      } catch (error) {
        deps.onFailure?.("subagent-writeback", error);
      } finally {
        writing.delete(handle.ref.id);
      }
    })();
    writing.set(handle.ref.id, work);
    return work;
  };

  return {
    async onChildSettled(handle, report) {
      if (deps.parentRunning()) {
        // 提醒会在下一次工具观察后面带上它；父跑收工时再刷一遍没带上的。
        return;
      }
      await deliver(handle, report);
    },

    async flushForRun(parentRun, reminded) {
      for (const one of deps.registry.list()) {
        if (
          one.parentRun.id !== parentRun.id ||
          one.parentRun.revision !== parentRun.revision ||
          one.parentSession.id !== deps.parentSession.id ||
          one.state === "running" ||
          reminded.has(one.ref.id)
        ) {
          continue;
        }
        const report = deps.registry.reportOf(one.ref);
        if (report === undefined) {
          continue;
        }
        await deliver(one, report);
      }
    },
  };
}
