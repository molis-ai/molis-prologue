import { createPrologueError } from "../../kernel/core/index.js";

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
 */
export type TodoState = "pending" | "in-progress" | "done" | "abandoned";

export interface TodoItem {
  readonly id: string;
  readonly text: string;
  readonly state: TodoState;
  /**
   * 有任务图时可以引用图上的节点。
   *
   * **引用是给人看的，不是同步关系**——清单仍然不是任务图的投影。
   */
  readonly nodeRef?: string;
}

/** 清单变了就发一条。界面照着画。 */
export interface TodoEvent {
  readonly type: "todo-changed";
  readonly items: readonly TodoItem[];
}

/** 一份清单最多几条。**有界**——一份三十步的清单没人看得完。 */
export const MAX_TODO_ITEMS = 20;
/** 一条最多多长。 */
export const MAX_TODO_CHARS = 200;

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
  /** 登记一批。**整批换掉**——模型重排步骤时是给一份新清单，不是打补丁。 */
  replace(entries: readonly { readonly text: string; readonly nodeRef?: string }[]): void;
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
      items = Object.freeze(
        entries.map((entry) =>
          Object.freeze({
            id: input.newId(),
            text: entry.text,
            state: "pending" as const,
            ...(entry.nodeRef === undefined ? {} : { nodeRef: entry.nodeRef }),
          }),
        ),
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
