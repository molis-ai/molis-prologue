import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { TaskBoard, TaskBoardStore, TaskNode } from "./taskboard.js";

/**
 * 让图**真的会干活**。
 *
 * 分册的完成门写着「能吸入一张无环计划并**按依赖做完**」——「做完」
 * 要求真的有一个东西去跑节点。在这之前图只会改颜色：进图、改状态，
 * 但没有任何一处会因为「这个节点可以开工了」而去派它。
 *
 * 不拥有：图的形状和状态机（那在 `taskboard`）、节点里到底跑什么。
 * 这一册只管**什么时候派、派了之后怎么记回去**。
 */

/**
 * 派一个节点去跑。**装配根接上**——这一册不知道一个节点意味着什么。
 *
 * 回来的是这一次的收场。抛出去按失败算：一个派不出去的节点和一个跑
 * 失败的节点，对图来说是同一件事——它没做成。
 */
export type NodeDispatcher = (node: TaskNode) => Promise<{
  readonly state: "succeeded" | "failed" | "cancelled" | "blocked";
  readonly why?: string;
}>;

export interface ScheduleLimits {
  /** 同时最多跑几个。**有界**——一张两百个节点的图不该一次全撒出去。 */
  readonly maxInFlight: number;
  /** 总共最多派几次。挡的是「改图 → 又可开工 → 再派」转不完。 */
  readonly maxDispatches: number;
}

export const DEFAULT_SCHEDULE_LIMITS: ScheduleLimits = { maxInFlight: 4, maxDispatches: 1_000 };

export interface ScheduleRun {
  readonly board: TaskBoard;
  /** 派过几次。 */
  readonly dispatched: number;
  /** 为什么停下来。 */
  readonly stoppedBecause:
    /** 没有可开工的了，而且没有在跑的。**图走到头了。** */
    | "settled"
    /** 撞上了派出次数上限。 */
    | "budget"
    /** 有人叫停。 */
    | "cancelled";
}

/** 这一刻可以开工的那几个。**依赖没满足的不在里面。** */
export function readyNodes(board: TaskBoard): readonly TaskNode[] {
  return board.nodes.filter((one) => one.state === "ready");
}

function inFlight(board: TaskBoard): number {
  return board.nodes.filter((one) => one.state === "running").length;
}

/**
 * 一直跑到图走不动为止。
 *
 * **每一次改图都带当前版本。** 两个调度者同时驱动同一张图时，后写赢
 * 会静默丢掉一次转换——而丢掉的那一次可能是「这个节点失败了」。
 */
export async function driveBoard(input: {
  readonly boards: TaskBoardStore;
  readonly ref: ExactRef<"task-board">;
  readonly dispatch: NodeDispatcher;
  readonly limits?: ScheduleLimits;
  /** 每一批之间问一次。**一个在跑的节点不切断。** */
  readonly cancelled?: () => boolean;
}): Promise<ScheduleRun> {
  const limits = input.limits ?? DEFAULT_SCHEDULE_LIMITS;
  let board = input.boards.get(input.ref);
  let dispatched = 0;

  for (;;) {
    if (input.cancelled?.() === true) {
      /*
       * **已经在跑的那几个不撤。**
       *
       * 它们的副作用已经在外面了；把节点改回「没开工」只会让下一次
       * 驱动把它们再做一遍。
       */
      return { board, dispatched, stoppedBecause: "cancelled" };
    }
    const ready = readyNodes(board);
    /*
     * 没有可开工的了。
     *
     * **终态图也走这一条**：到终态意味着每个节点都在终态，也就没有
     * 「可开工」的了。单独判一次 `board.terminal` 观察不出差别，写了
     * 只会让下一个人以为那是一道门。
     */
    if (ready.length === 0) {
      /*
       * 这**不一定**是做完了——可能全卡在 `blocked` 上等人。图自己
       * 会说它到没到终态，这里只说「我推不动了」。
       */
      return { board, dispatched, stoppedBecause: "settled" };
    }
    const room = Math.max(0, limits.maxInFlight - inFlight(board));
    if (room === 0) {
      /*
       * 这条路走不到：`driveBoard` 是把一批跑完才回来的，回到这里时
       * 在跑的永远是 0。留着它是为了下一个人往里加「不等一批跑完就
       * 继续挑」的时候，上界已经在这儿了。
       */
      return { board, dispatched, stoppedBecause: "settled" };
    }
    const batch = ready.slice(0, room);
    if (dispatched + batch.length > limits.maxDispatches) {
      return { board, dispatched, stoppedBecause: "budget" };
    }

    /*
     * **先整批标成 `running`，再去跑。**
     *
     * 反过来的话，一个节点跑起来了而图上还写着「可开工」——这时候
     * 另一个调度者看见它，会把同一个节点再派一次。
     */
    for (const node of batch) {
      board = await input.boards.transition({
        ref: input.ref,
        expectedVersion: board.version,
        nodeId: node.id,
        to: "running",
      });
    }

    const settled = await Promise.all(
      batch.map(async (node) => {
        try {
          return { node, outcome: await input.dispatch(node) };
        } catch (error) {
          /*
           * **派不出去按失败算。**
           *
           * 对图来说「这个节点没做成」，而它的失败策略正是为这一刻
           * 冻住的。当成没发生的话，图会永远停在 `running` 上。
           */
          return {
            node,
            outcome: {
              state: "failed" as const,
              why: error instanceof Error ? error.message : String(error),
            },
          };
        }
      }),
    );
    dispatched += batch.length;

    for (const one of settled) {
      board = await input.boards.transition({
        ref: input.ref,
        expectedVersion: board.version,
        nodeId: one.node.id,
        to: one.outcome.state,
      });
    }
  }
}
