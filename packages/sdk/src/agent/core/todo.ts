import { createPrologueError } from "../../kernel/core/index.js";
import type { TodoItem, TodoState } from "../../model/core/index.js";

/**
 * 一次 Run 内部的待办清单：模型把打算做的几步写下来，做完一步改一步。
 *
 * ## 它**没有权威**
 *
 * 这是一份*意图声明*，不是执行状态：
 *
 * - **没有任何东西从它调度。** 没有人因为清单上写了第三步就去执行
 *   第三步。
 * - **它不是任何东西的真相。** 「这一轮到底改了什么」看证据账；
 *   「这个计划走到哪了」看任务图。
 * - **和任务图对不上也没关系**，因为它没有声称在描述任务图。
 *
 * 正因为没有权威，它不构成第二个执行状态写主人——那条禁令要挡的是
 * 两处都能声称「这一步已完成」并被别人当真。这里靠**取消它的权威**
 * 挡住，而不是靠禁止它存在。
 *
 * 引擎只保管，不解释语义：**不会因为清单没做完就不许收工。**
 *
 * （两个类型 `TodoState` / `TodoItem` 的定义在 `model/core/types.ts`，因为它们是
 * `todo-changed` 事件的载荷；这里转出来，名字不变。）
 */
export type { TodoItem, TodoState };

/** 清单变了就发一条。界面照着画。 */
export interface TodoEvent {
  readonly type: "todo-changed";
  readonly items: readonly TodoItem[];
}

/**
 * 清单的界：最多几条、一条最多多长。**超了截断并在工具结果里说清**，不拒——一份长清单是模型写多了，不是错。
 * 装配根按 `config.agent.todo` 发下来。
 */
export interface TodoLimits {
  readonly maxItems: number;
  readonly maxChars: number;
}

export const DEFAULT_TODO_LIMITS: TodoLimits = Object.freeze({ maxItems: 100, maxChars: 1000 });

/** 一次 `replace` 截掉了什么：多出来的条数、被截短的条数。都是 0 就是没截。 */
export interface TodoTrim {
  readonly droppedItems: number;
  readonly shortenedItems: number;
}

/**
 * 截到至多 `max` 个 UTF-16 单元，不把一个代理对劈成两半（劈开的那半个字符在界面上是乱码）。上限小到连第一个字符
 * 都放不下（`max` 为 1、第一个字符在辅助平面）时留下整个第一个字符：截成空串就不是一条待办了。
 */
function cutAt(text: string, max: number): string {
  const code = text.charCodeAt(max - 1);
  if (!(code >= 0xd800 && code <= 0xdbff)) return text.slice(0, max);
  return text.slice(0, max === 1 ? 2 : max - 1);
}

/** 四种状态。之间都能来回改：清单没有权威，重开一条只是模型改了主意。 */
const TODO_STATES: readonly TodoState[] = ["pending", "in-progress", "done", "abandoned"];

export interface TodoList {
  readonly items: readonly TodoItem[];
  /**
   * 登记一批。**整批换掉**——模型重排步骤时是给一份新清单，不是打补丁。
   * 条目可以带模型自己给的 `id`：新清单里同一个 `id` 就是同一条，**保留它原来的状态**（文字可以改），
   * 按编号改状态不会因为重排而失效；不带 `id` 就由引擎铸，铸的编号避开这一批和旧清单里已有的。
   */
  replace(entries: readonly { readonly text: string; readonly nodeRef?: string; readonly id?: string }[]): TodoTrim;
  /**
   * 改一条的状态。四种状态之间都能来回改（做完的、放弃的可以重开），可以同时有几条在进行中。
   * 没有这一条才拒。
   */
  setState(id: string, state: TodoState): void;
  /** Run 结束。**未完成的不改写成完成。** */
  finish(): void;
  /** 结束之后不再收改动。 */
  readonly closed: boolean;
}

export function createTodoList(input: {
  readonly emit: (event: TodoEvent) => void;
  /** 造 id。由调用方给，域代码不自己摸随机源。 */
  readonly newId: () => string;
  /** 不给用 {@link DEFAULT_TODO_LIMITS}。 */
  readonly limits?: TodoLimits;
}): TodoList {
  const limits = input.limits ?? DEFAULT_TODO_LIMITS;
  let items: readonly TodoItem[] = Object.freeze([]);
  let closed = false;

  const assertOpen = (): void => {
    if (closed) {
      throw createPrologueError(
        "AGENT_CONTROL_INVALID",
        "This run's todo list is closed; it does not outlive the run.",
      );
    }
  };

  const changed = (): void => {
    input.emit({ type: "todo-changed", items });
  };

  return {
    get items() {
      return items;
    },
    get closed() {
      return closed;
    },

    replace(entries): TodoTrim {
      assertOpen();
      for (const entry of entries) {
        if (typeof entry.text !== "string" || entry.text.trim() === "") {
          throw createPrologueError("AGENT_CONTROL_INVALID", "A todo item needs something to say.");
        }
        if (entry.id !== undefined && (typeof entry.id !== "string" || entry.id.trim() === "")) {
          throw createPrologueError("AGENT_CONTROL_INVALID", "A todo id, when given, is non-empty text.");
        }
      }
      // 多出来的条数丢掉，太长的截短：都在回执里说清。
      const kept = entries.slice(0, limits.maxItems);
      const droppedItems = entries.length - kept.length;
      let shortenedItems = 0;
      const trimmed = kept.map((entry) => {
        if (entry.text.length <= limits.maxChars) return entry;
        shortenedItems += 1;
        return { ...entry, text: cutAt(entry.text, limits.maxChars) };
      });
      const given = new Set<string>();
      for (const entry of trimmed) {
        if (entry.id === undefined) continue;
        if (given.has(entry.id)) {
          throw createPrologueError("AGENT_CONTROL_INVALID", `The todo id "${entry.id}" appears twice in one list.`);
        }
        given.add(entry.id);
      }
      const before = new Map(items.map((one) => [one.id, one]));
      // 铸的编号不能撞上模型给的，也不能撞上旧清单里还在的。
      const taken = new Set<string>([...given, ...before.keys()]);
      const mint = (): string => {
        let id = input.newId();
        while (taken.has(id)) id = input.newId();
        taken.add(id);
        return id;
      };
      items = Object.freeze(
        trimmed.map((entry) => {
          const id = entry.id ?? mint();
          // 同一个编号是同一条：状态跟着走（做完的不会因为重排倒回去）。
          const state = before.get(id)?.state ?? "pending";
          return Object.freeze({
            id,
            text: entry.text,
            state,
            ...(entry.nodeRef === undefined ? {} : { nodeRef: entry.nodeRef }),
          });
        }),
      );
      changed();
      return { droppedItems, shortenedItems };
    },

    setState(id, state): void {
      assertOpen();
      const at = items.findIndex((one) => one.id === id);
      const held = items[at];
      if (held === undefined) {
        throw createPrologueError("AGENT_CONTROL_INVALID", `There is no todo item "${id}".`);
      }
      if (held.state === state) {
        return;
      }
      if (!TODO_STATES.includes(state)) {
        throw createPrologueError("AGENT_CONTROL_INVALID", `"${String(state)}" is not a todo state; use pending, in-progress, done or abandoned.`);
      }
      items = Object.freeze(
        items.map((one, index) => (index === at ? Object.freeze({ ...one, state }) : one)),
      );
      changed();
    },

    finish(): void {
      if (closed) {
        return;
      }
      closed = true;
      /*
       * **未完成的不改写成完成。**
       *
       * 一次被取消的跑，清单上那两条没做的就是没做。把它们抹平成
       * 「完成」，事后看这次跑就成了一次圆满收工——而它不是。
       */
      changed();
    },
  };
}
