import { isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import {
  describeSubagentReport,
  type SubagentHandle,
  type SubagentRegistry,
  type SubagentReport,
} from "../../orchestration/core/index.js";
import type { DeliveryBox } from "../../delivery/core/index.js";
import type { AgentControl } from "../../agent/core/index.js";
import type { Run } from "../../session/core/index.js";
import type { SubagentWakeObserver, SubagentYieldObserver } from "./subagent-workspaces.js";

/**
 * 孩子的结果**自己回到父亲手上**。
 *
 * 三条路，说的是同一句话（`describeSubagentReport`）：
 *
 * 1. 父跑还在跑 → 留给确定性提醒（下一次工具观察后面），这里不动。
 * 2. 父跑已经收工 → 走投递 + 父 Session 自己的写入口，进它的**下一轮
 *    上下文**——和跨会话注入同一条路，不直写事件账，也不伪造一条回合。
 * 3. 父亲让给了这个孩子 → **叫醒**：在同一条父 Session 上起一次续跑，
 *    报告就是那一轮的用户任务。叫不醒（Session 没了、需对账）就退回第 2 条，
 *    报告不丢。
 *
 * 同一个孩子只写回一次：这里记一份、投递按幂等键、Session 按信封去重。
 * 它只组合已有主人——投递箱、Session 写入口、`startAgentRun`——**不另开
 * 事件账，不另开第二条循环**。
 */
interface SubagentWritebackDeps {
  readonly registry: Pick<SubagentRegistry, "list" | "reportOf" | "noteWake">;
  readonly delivery: Pick<DeliveryBox, "send" | "markDelivered">;
  readonly parentSession: ExactRef<"session">;
  readonly readClock: () => Promise<{ readonly wallTimeMs: number }>;
  /**
   * 收下一封已送达的注入信：投递箱记「接受」，再经**父 Session 现有的那个
   * 实例**自己的写入口收下。**不另开一个实例**——两个实例并发写同一条会话
   * 记录会互相踩版本，而 Run 收工那笔一旦踩输，终态事件就发不出来了。
   */
  readonly acceptInjection: (envelope: ExactRef<"envelope">) => Promise<unknown>;
  /** 父跑现在怎么样：还在跑、让出收的工、还是别的终态。 */
  readonly parentOutcome: () => "running" | "completed" | "other";
  /** 在父 Session 上起续跑。抛出去就是叫不醒。 */
  readonly wakeRun: (child: SubagentHandle, text: string) => Promise<{ readonly run: Run; readonly control: AgentControl }>;
  readonly onWake?: SubagentWakeObserver | undefined;
  /** 续跑归 App：给了就不自己叫醒，写回之后交给它（见 `SubagentRunOptions.onYieldSettled`）。 */
  readonly onYieldSettled?: SubagentYieldObserver | undefined;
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

  const wake = async (handle: SubagentHandle, report: SubagentReport): Promise<void> => {
    if (deps.parentOutcome() !== "completed") {
      // 父跑不是让出收的工（被取消、失败了）：**不叫**，报告仍进下一轮。
      deps.registry.noteWake(handle.ref, { state: "skipped" });
      await inject(handle, report);
      return;
    }
    if (deps.onYieldSettled !== undefined) {
      // 续跑归 App：报告先落进下一轮（持久），再告诉它谁回来了。写回失败就抛给 deliver 记账，不告诉它。
      await inject(handle, report);
      deps.registry.noteWake(handle.ref, { state: "handed" });
      try {
        await deps.onYieldSettled({ child: handle, report, parentSession: deps.parentSession });
      } catch (error) {
        deps.onFailure?.("subagent-yield-observer", error);
      }
      return;
    }
    let woken: { readonly run: Run; readonly control: AgentControl };
    try {
      woken = await deps.wakeRun(handle, describeSubagentReport(handle, report));
    } catch (error) {
      deps.registry.noteWake(handle.ref, {
        state: "failed",
        ...(isPrologueError(error) ? { code: error.code } : {}),
      });
      deps.onFailure?.("subagent-wake", error);
      // 叫不醒也不丢：退回写进下一轮。
      await inject(handle, report);
      return;
    }
    deps.registry.noteWake(handle.ref, { state: "started", run: woken.run.ref });
    if (deps.onWake !== undefined) {
      try {
        await deps.onWake({
          child: handle,
          report,
          parentSession: deps.parentSession,
          run: woken.run,
          control: woken.control,
        });
      } catch (error) {
        // 观察口炸了不影响那一跑；它已经起来了。
        deps.onFailure?.("subagent-wake-observer", error);
      }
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
        if (handle.wake?.state === "pending") {
          await wake(handle, report);
        } else {
          await inject(handle, report);
        }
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
      if (deps.parentOutcome() === "running") {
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
