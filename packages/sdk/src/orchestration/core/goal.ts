import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 长期 Goal 是**跨任务图、跨 Session、跨多次 Run 仍然稳定的结果承诺**。
 *
 * 它不是一张任务图，也不是一次 Agent 跑完。任务可以重排、重试、换成别的
 * 步骤；Goal 还在那里，直到被明确改掉或验收。
 */
export type GoalState = "draft" | "confirmed" | "executing" | "satisfied" | "void";

export interface AcceptanceCheck {
  readonly id: string;
  /** 人能读的验收条件。**不是提示词。** */
  readonly statement: string;
}

export interface GoalInput {
  readonly id: string;
  /** 精确版本。**改 Goal 只产生新版本**，不改旧的。 */
  readonly version: number;
  readonly statement: string;
  readonly constraints: readonly string[];
  readonly acceptance: readonly AcceptanceCheck[];
  /** 父 Goal。叶子才可执行。 */
  readonly parent?: ExactRef<"goal">;
  /** 预算。**非法预算不得落下。** */
  readonly budget?: { readonly maxTasks: number };
}

export interface Goal {
  readonly ref: ExactRef<"goal">;
  readonly input: GoalInput;
  readonly state: GoalState;
  /** 是不是叶子。**任务计划器只吃已确认的可执行叶子。** */
  readonly leaf: boolean;
}

/**
 * 一张任务图指向 Goal 的**执行绑定**。
 *
 * 「这张图在为哪一版 Goal 的哪一片叶子干活」。**只有这一份**——
 * 已经绑了 Goal 权威之后，不得再在任务图里建第二份 Goal 仓库。
 */
export interface ExecutionBinding {
  readonly boardRef: ExactRef<"task-board">;
  readonly goalRef: ExactRef<"goal">;
  readonly goalVersion: number;
}

/** 一次验收的结论。**不通过就是不通过**，图全绿也一样。 */
export interface AcceptanceOutcome {
  readonly goalRef: ExactRef<"goal">;
  readonly passed: boolean;
  /** 哪几条没过。 */
  readonly unmet: readonly string[];
}

export interface GoalRegistry {
  /**
   * 计划器出的提案。
   *
   * **只是提案。** 落下之前 Goal 处于 `draft`，而且这一步
   * **图、Run、Agent 的写入次数为零**——这个函数根本没有能力碰它们。
   */
  propose(input: GoalInput): Goal;
  /** 用户或权威确认。确认之后才可执行。 */
  confirm(ref: ExactRef<"goal">): Goal;
  resolve(ref: ExactRef<"goal">): Goal;
  /** 把一张图绑到某一版 Goal 的某一片叶子上。 */
  bind(binding: ExecutionBinding): ExecutionBinding;
  bindingsOf(ref: ExactRef<"goal">): readonly ExecutionBinding[];
  /**
   * 记一次验收。
   *
   * **节点终态不自动改写 Goal。** 所以这个入口只收「验收怎么说」，
   * 不收「图跑完了没有」——后者根本不是 Goal 满足与否的依据。
   */
  accept(ref: ExactRef<"goal">, outcome: AcceptanceOutcome): Goal;
  void(ref: ExactRef<"goal">): Goal;
  /** 安全摘要。**不把原始目标正文泄漏到普通错误里。** */
  summarize(ref: ExactRef<"goal">): string;
}

interface Entry {
  readonly input: GoalInput;
  readonly ref: ExactRef<"goal">;
  state: GoalState;
  bindings: ExecutionBinding[];
  children: number;
}

function keyOf(id: string, version: number): string {
  return `${id}@${version}`;
}

export function createGoalRegistry(): GoalRegistry {
  const entries = new Map<string, Entry>();

  const entryOf = (ref: ExactRef<"goal">): Entry => {
    const held = entries.get(ref.id);
    if (held === undefined) {
      throw createPrologueError("GOAL_NOT_FOUND", "That goal version is not registered.");
    }
    return held;
  };

  const view = (entry: Entry): Goal => ({
    ref: entry.ref,
    input: entry.input,
    state: entry.state,
    leaf: entry.children === 0,
  });

  return {
    propose(input): Goal {
      if (!Number.isInteger(input.version) || input.version < 1) {
        throw createPrologueError("GOAL_INVALID", "A goal version must be a positive integer.");
      }
      if (input.statement.trim().length < 1) {
        throw createPrologueError("GOAL_INVALID", "A goal needs a statement of what it promises.");
      }
      if (input.acceptance.length < 1) {
        // 没有验收条件的 Goal，唯一的判定依据就只剩「图跑完了」——
        // 而那正是这一块要挡住的事。
        throw createPrologueError(
          "GOAL_INVALID",
          "A goal needs at least one acceptance check; without one, the only way to call it " +
            "satisfied would be that its task graph finished, and that is not the same thing.",
        );
      }
      if (input.budget !== undefined && (!Number.isInteger(input.budget.maxTasks) || input.budget.maxTasks < 1)) {
        // **非法预算不得落下。**
        throw createPrologueError("GOAL_INVALID", "A goal budget must allow at least one task.");
      }
      const key = keyOf(input.id, input.version);
      if (entries.has(key)) {
        throw createPrologueError("GOAL_INVALID", `Goal "${key}" already exists; propose a new version.`);
      }
      const entry: Entry = {
        input,
        ref: mintRef("goal", key),
        // **只是草案。** 确认之前它约束不了任何执行。
        state: "draft",
        bindings: [],
        children: 0,
      };
      entries.set(key, entry);
      if (input.parent !== undefined) {
        const parent = entries.get(input.parent.id);
        if (parent === undefined) {
          entries.delete(key);
          throw createPrologueError("GOAL_INVALID", "That parent goal version is not registered.");
        }
        parent.children += 1;
      }
      return view(entry);
    },

    confirm(ref): Goal {
      const entry = entryOf(ref);
      if (entry.state !== "draft") {
        throw createPrologueError("GOAL_INVALID", `A ${entry.state} goal cannot be confirmed again.`);
      }
      entry.state = "confirmed";
      return view(entry);
    },

    resolve(ref): Goal {
      return view(entryOf(ref));
    },

    bind(binding): ExecutionBinding {
      const entry = entryOf(binding.goalRef);
      if (entry.state !== "confirmed" && entry.state !== "executing") {
        // **任务计划器只吃已确认、可执行的叶子。**
        throw createPrologueError(
          "GOAL_NOT_EXECUTABLE",
          `Goal "${entry.ref.id}" is ${entry.state}; only a confirmed goal can have work bound to it.`,
        );
      }
      if (entry.children > 0) {
        throw createPrologueError(
          "GOAL_NOT_EXECUTABLE",
          `Goal "${entry.ref.id}" has sub-goals; work binds to leaves, not to branches.`,
        );
      }
      if (binding.goalVersion !== entry.input.version) {
        throw createPrologueError(
          "GOAL_NOT_EXECUTABLE",
          "That binding names a different goal version than the one it points at.",
        );
      }
      entry.bindings.push(binding);
      entry.state = "executing";
      return binding;
    },

    bindingsOf(ref): readonly ExecutionBinding[] {
      return [...entryOf(ref).bindings];
    },

    accept(ref, outcome): Goal {
      const entry = entryOf(ref);
      if (outcome.goalRef.id !== entry.ref.id) {
        throw createPrologueError("GOAL_INVALID", "That acceptance outcome is for another goal.");
      }
      if (!outcome.passed) {
        // 不通过。**只能追加有界修补，不能把图成功写成 Goal 成功。**
        // 所以这里不改状态——它还在执行中，欠的东西写在 `unmet` 里。
        return view(entry);
      }
      const unknown = outcome.unmet.filter(
        (id) => !entry.input.acceptance.some((check) => check.id === id),
      );
      if (unknown.length > 0) {
        throw createPrologueError("GOAL_INVALID", `Unknown acceptance checks: ${unknown.join(", ")}.`);
      }
      entry.state = "satisfied";
      return view(entry);
    },

    void(ref): Goal {
      const entry = entryOf(ref);
      // **取消下面的图不等于 Goal 消失**——只有走这里才作废。
      entry.state = "void";
      return view(entry);
    },

    summarize(ref): string {
      const entry = entryOf(ref);
      // 只给身份和状态。**原始目标正文不进普通错误和摘要**——
      // 它可能含用户的私事。
      return `goal ${entry.ref.id} (${entry.state}, ${entry.input.acceptance.length} acceptance checks)`;
    },
  };
}
