import { isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { NodeState, TaskBoard, TaskBoardStore, TaskNode } from "./taskboard.js";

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
  /** 同时最多跑几个。**有界**——一张两百个节点的图不该一次全撒出去。空出一个位子就补一个，不等同批的都跑完。 */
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
 * **一个池子，不是一批一批。** 在跑的不到 `maxInFlight` 个、又有可开工的，就补一个上去；一个慢节点不挡住别的可开工节点
 * （不队头阻塞）。图上别人在跑的节点也占位子。
 *
 * **每一次改图都读最新的图。** 派出时带当前版本：两个调度者同时驱动同一张图时，后写赢会静默丢掉一次转换。记结果时按
 * 派出那一代核：跑着的那一跑自己已经把节点报成别的状态（成功、卡住、在等……），或者节点这期间换了代（交接、改派、
 * 取消、重试），图上的就是结论，迟到的结果不改写它。
 *
 * 停下之前，已经派出去的都等它跑完、记回图上：不留一个 `running` 却没人记的节点。
 */
export async function driveBoard(input: {
  readonly boards: TaskBoardStore;
  readonly ref: ExactRef<"task-board">;
  readonly dispatch: NodeDispatcher;
  readonly limits?: ScheduleLimits;
  /** 每补一个之前问一次。**一个在跑的节点不切断**：叫停后不再派新的，派出去的跑完、记回图上再返回。 */
  readonly cancelled?: () => boolean;
}): Promise<ScheduleRun> {
  const limits = input.limits ?? DEFAULT_SCHEDULE_LIMITS;
  const { boards, ref } = input;
  let dispatched = 0;
  let stop: ScheduleRun["stoppedBecause"] | undefined;
  let failure: { readonly error: unknown } | undefined;
  /** 这一次驱动派出去、还没记回图上的：节点编号 → 跑完并记回的那一步。 */
  const flying = new Map<string, Promise<void>>();

  /** 跑一个节点，把结果记回图上。 */
  const fly = async (node: TaskNode): Promise<void> => {
    let outcome: Awaited<ReturnType<NodeDispatcher>>;
    try {
      outcome = await input.dispatch(node);
    } catch (error) {
      /*
       * **派不出去按失败算。**
       *
       * 对图来说「这个节点没做成」，而它的失败策略正是为这一刻
       * 冻住的。当成没发生的话，图会永远停在 `running` 上。
       */
      outcome = { state: "failed", why: error instanceof Error ? error.message : String(error) };
    }
    await settle(node, outcome.state);
  };

  /**
   * 记回图上：只在节点还是派出那一代、还在 `running` 时。按这一代核（`scope`），不比整张板的版本——别的节点随时在动。
   * 核与写之间被别人改了（冲突、换代），再读一次：节点已经不是那一代的 `running`，结论就是图上的；否则照实报错。
   */
  const settle = async (node: TaskNode, to: NodeState): Promise<void> => {
    const ours = (): boolean => {
      const now = boards.get(ref).nodes.find((one) => one.id === node.id);
      return now !== undefined && now.state === "running" && now.generation === node.generation;
    };
    if (!ours()) return;
    try {
      await boards.transition({ ref, nodeId: node.id, to, scope: { node: node.id, generation: node.generation } });
    } catch (error) {
      if (isPrologueError(error) && (error.code === "TASKBOARD_CONFLICT" || error.code === "TASKBOARD_STALE_GENERATION") && !ours()) return;
      throw error;
    }
  };

  for (;;) {
    if (stop === undefined && failure === undefined) {
      if (input.cancelled?.() === true) {
        /*
         * **已经在跑的那几个不撤。**
         *
         * 它们的副作用已经在外面了；把节点改回「没开工」只会让下一次
         * 驱动把它们再做一遍。
         */
        stop = "cancelled";
      } else {
        const board = boards.get(ref);
        const next = readyNodes(board).find((one) => !flying.has(one.id));
        const room = limits.maxInFlight - Math.max(flying.size, inFlight(board));
        if (next !== undefined && room > 0) {
          if (dispatched >= limits.maxDispatches) {
            stop = "budget";
          } else {
            /*
             * **先标成 `running`，再去跑。**
             *
             * 反过来的话，一个节点跑起来了而图上还写着「可开工」——这时候
             * 另一个调度者看见它，会把同一个节点再派一次。
             */
            const started = await boards.transition({ ref, expectedVersion: board.version, nodeId: next.id, to: "running" })
              .catch((error: unknown) => { failure = { error }; return undefined; });
            if (started !== undefined) {
              const node = started.nodes.find((one) => one.id === next.id) as TaskNode;
              dispatched += 1;
              const flight = fly(node)
                .catch((error: unknown) => { failure ??= { error }; })
                .finally(() => { flying.delete(node.id); });
              flying.set(node.id, flight);
            }
            continue;
          }
        }
      }
    }
    if (flying.size === 0) {
      if (failure !== undefined) throw failure.error;
      /*
       * 没有可开工的了，也没有这一次派出去还在跑的。
       *
       * **这不一定是做完了**——可能全卡在 `blocked` 上等人，或者别人还有节点在跑。图自己会说它到没到终态，
       * 这里只说「我推不动了」。
       */
      return { board: boards.get(ref), dispatched, stoppedBecause: stop ?? "settled" };
    }
    // 等任何一个跑完、记回图上，再看有没有能补上的。
    await Promise.race(flying.values());
  }
}
