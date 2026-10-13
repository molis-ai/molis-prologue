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

/** 一份清单最多几条。**有界**——一份三十步的清单没人看得完。 */
export const MAX_TODO_ITEMS = 20;
/** 一条最多多长。 */
export const MAX_TODO_CHARS = 200;
/** 模型自己给的编号：简短、不含空白与控制字符。 */
const TODO_ID = /^[A-Za-z0-9._-]{1,40}$/;

/**
 * 合法的状态转换。
 *
 * `done` 和 `abandoned` 是终态：一条做完了又变回「进行中」，界面上
 * 的进度就会倒着走，而人看到那种画面只会以为界面坏了。
 */
const NEXT: Readonly<Record<TodoState, readonly TodoState[]>> = {
  pending: ["in-progress", "done", "abandoned"],
  "in-progress": ["done", "abandoned", "pending"],
  done: [],
  abandoned: [],
};

export interface TodoList {
  readonly items: readonly TodoItem[];
  /**
   * 登记一批。**整批换掉**——模型重排步骤时是给一份新清单，不是打补丁。
   * 条目可以带模型自己给的 `id`：新清单里同一个 `id` 就是同一条，**保留它原来的状态**（文字可以改），
   * 处理说明里指向它的目标不会因为重排而失效；不带 `id` 就由引擎铸，铸的编号避开这一批和旧清单里已有的。
   */
  replace(entries: readonly { readonly text: string; readonly nodeRef?: string; readonly id?: string }[]): void;
  /** 改一条的状态。非法转换直接拒。 */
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
}): TodoList {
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

    replace(entries): void {
      assertOpen();
      if (entries.length > MAX_TODO_ITEMS) {
        throw createPrologueError(
          "AGENT_CONTROL_INVALID",
          `A todo list holds at most ${MAX_TODO_ITEMS} items; that one had ${entries.length}.`,
        );
      }
      for (const entry of entries) {
        if (typeof entry.text !== "string" || entry.text.trim() === "") {
          throw createPrologueError("AGENT_CONTROL_INVALID", "A todo item needs something to say.");
        }
        if (entry.text.length > MAX_TODO_CHARS) {
          throw createPrologueError(
            "AGENT_CONTROL_INVALID",
            `A todo item is at most ${MAX_TODO_CHARS} characters.`,
          );
        }
      }
      const given = new Set<string>();
      for (const entry of entries) {
        if (entry.id === undefined) continue;
        if (typeof entry.id !== "string" || !TODO_ID.test(entry.id)) {
          throw createPrologueError(
            "AGENT_CONTROL_INVALID",
            "A todo id is 1-40 characters of letters, digits, '.', '_' or '-'.",
          );
        }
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
        entries.map((entry) => {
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
      if (!(NEXT[held.state] ?? []).includes(state)) {
        throw createPrologueError(
          "AGENT_CONTROL_INVALID",
          `A todo item cannot go from ${held.state} to ${state}.`,
        );
      }
      /*
       * **同时只允许一条进行中。**
       *
       * 挡的是「模型声称在并行推进三件事」而实际上什么都没干——一份
       * 三条都亮着的清单，看的人分不出它是真的在并行还是忘了改状态。
       */
      if (state === "in-progress") {
        const busy = items.find((one) => one.state === "in-progress" && one.id !== id);
        if (busy !== undefined) {
          throw createPrologueError(
            "AGENT_CONTROL_INVALID",
            `"${busy.text}" is already in progress; finish or drop it before starting another.`,
          );
        }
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
