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
   * 把落盘的那一份读回来。**重启后先调它**，否则这张表只剩这个进程
   * 里发生过的。不给存储就是不落盘——那时它是个纯内存表，和以前一样。
   */
  hydrate(): Promise<void>;
  /**
   * 计划器出的提案。
   *
   * **只是提案。** 落下之前 Goal 处于 `draft`，而且这一步
   * **图、Run、Agent 的写入次数为零**——这个函数根本没有能力碰它们。
   */
  propose(input: GoalInput): Promise<Goal>;
  /** 用户或权威确认。确认之后才可执行。 */
  confirm(ref: ExactRef<"goal">): Promise<Goal>;
  resolve(ref: ExactRef<"goal">): Goal;
  /** 把一张图绑到某一版 Goal 的某一片叶子上。 */
  bind(binding: ExecutionBinding): Promise<ExecutionBinding>;
  bindingsOf(ref: ExactRef<"goal">): readonly ExecutionBinding[];
  /**
   * 记一次验收。
   *
   * **节点终态不自动改写 Goal。** 所以这个入口只收「验收怎么说」，
   * 不收「图跑完了没有」——后者根本不是 Goal 满足与否的依据。
   */
  accept(ref: ExactRef<"goal">, outcome: AcceptanceOutcome): Promise<Goal>;
  void(ref: ExactRef<"goal">): Promise<Goal>;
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

/**
 * 这张表落盘要用到的那两件事。
 *
 * **只要这两样。** 登记表落盘的完整合同住在 `runtime/`，而
 * `runtime` 反过来要认识各域——从这里 import 回去会成环（§3.6：跨模块
 * 只走窄口，接线归装配根）。所以这里只声明「我要什么」，装配根把
 * 真的那一份传进来。
 */
export interface GoalRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredGoal;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<
    readonly { readonly value: StoredGoal }[]
  >;
}

/**
 * 落盘的那一份长什么样。
 *
 * **和内存里的 `Entry` 分开**：那个带着一个 `ExactRef`，而引用是这个
 * 进程里铸出来的——存下去再读回来会变成一个看着像引用、其实谁也不
 * 认识的东西。存 id 和版本，读回来时重新铸。
 */
export interface StoredGoal {
  readonly input: GoalInput;
  readonly state: GoalState;
  readonly bindings: readonly ExecutionBinding[];
  readonly children: number;
}

function keyOf(id: string, version: number): string {
  return `${id}@${version}`;
}

export function createGoalRegistry(
  /**
   * 落在哪。
   *
   * **不给就是不落盘**——那时它和以前一样是个纯内存表。给了的话，
   * 每一次写都**等它落下去**再返回：写不下去是稳定错误，不能让调用方
   * 以为登记成功了。
   */
  store?: GoalRowStore,
): GoalRegistry {
  const entries = new Map<string, Entry>();
  /** 这张表落在全局作用域：Goal 不绑某一条会话。 */
  const scope = { kind: "global" } as const;
  /** 这一版代码认的行形状。 */
  const SHAPE = 1;

  const save = async (entry: Entry): Promise<void> => {
    if (store === undefined) {
      return;
    }
    await store.put({
      scope,
      id: entry.input.id,
      version: entry.input.version,
      shape: SHAPE,
      value: {
        input: entry.input,
        state: entry.state,
        bindings: entry.bindings,
        children: entry.children,
      },
    });
  };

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
    async hydrate(): Promise<void> {
      if (store === undefined) {
        return;
      }
      /*
       * **落盘那份是真相。** 重启后先把它读回来，否则这张表只剩这个
       * 进程里发生过的——而「跨进程还在」正是这一册要的。
       */
      for (const row of await store.list(scope)) {
        const key = keyOf(row.value.input.id, row.value.input.version);
        entries.set(key, {
          input: row.value.input,
          // 引用**重新铸**：存下去的那个是上一个进程铸的。
          ref: mintRef("goal", key),
          state: row.value.state,
          bindings: [...row.value.bindings],
          children: row.value.children,
        });
      }
    },

    async propose(input): Promise<Goal> {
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
      const parent = input.parent === undefined ? undefined : entries.get(input.parent.id);
      if (input.parent !== undefined && parent === undefined) {
        throw createPrologueError("GOAL_INVALID", "That parent goal version is not registered.");
      }
      /*
       * **先落盘，再改内存。**
       *
       * 反过来的话，一次写不下去会留下「内存里有、盘上没有」——而这个
       * 进程从此认为它登记成功了，直到重启才发现它从来没存在过。
       * 分册的原话是「写不下去是稳定错误，不能让调用方以为登记成功了」。
       */
      await save(entry);
      if (parent !== undefined) {
        // 父亲的 children 也变了，跟着落一次。
        await save({ ...parent, children: parent.children + 1 });
        parent.children += 1;
      }
      entries.set(key, entry);
      return view(entry);
    },

    async confirm(ref): Promise<Goal> {
      const entry = entryOf(ref);
      if (entry.state !== "draft") {
        throw createPrologueError("GOAL_INVALID", `A ${entry.state} goal cannot be confirmed again.`);
      }
      // **先落盘，再改内存**——同上。
      await save({ ...entry, state: "confirmed" });
      entry.state = "confirmed";
      return view(entry);
    },

    resolve(ref): Goal {
      return view(entryOf(ref));
    },

    async bind(binding): Promise<ExecutionBinding> {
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
      // **先落盘，再改内存**——同上。
      await save({ ...entry, bindings: [...entry.bindings, binding], state: "executing" });
      entry.bindings.push(binding);
      entry.state = "executing";
      return binding;
    },

    bindingsOf(ref): readonly ExecutionBinding[] {
      return [...entryOf(ref).bindings];
    },

    async accept(ref, outcome): Promise<Goal> {
      const entry = entryOf(ref);
      if (outcome.goalRef.id !== entry.ref.id) {
        throw createPrologueError("GOAL_INVALID", "That acceptance outcome is for another goal.");
      }
      /*
       * **认不出来的条件编号一律拒**，不分过没过。
       *
       * 只在通过那条路上查的话，一份「没过，欠 `made-up-id`」的结论会
       * 被安静地收下——而它对应的验收条件根本不在这个 Goal 上，人看着
       * 那条 `unmet` 会去找一件不存在的事。
       */
      const unknown = outcome.unmet.filter(
        (id) => !entry.input.acceptance.some((check) => check.id === id),
      );
      if (unknown.length > 0) {
        throw createPrologueError("GOAL_INVALID", `Unknown acceptance checks: ${unknown.join(", ")}.`);
      }
      if (outcome.passed && outcome.unmet.length > 0) {
        /*
         * **「过了，但还欠几条」不是一个结论。**
         *
         * 收下它就等于让调用方自己决定「欠几条也算过」——而这一册的
         * 全部意义就是那个决定不归它。
         */
        throw createPrologueError(
          "GOAL_INVALID",
          `That outcome says the goal passed while ${outcome.unmet.length} acceptance checks are still unmet.`,
        );
      }
      if (!outcome.passed) {
        // 不通过。**只能追加有界修补，不能把图成功写成 Goal 成功。**
        // 所以这里不改状态——它还在执行中，欠的东西写在 `unmet` 里。
        return view(entry);
      }
      // **先落盘，再改内存**——同上。
      await save({ ...entry, state: "satisfied" });
      entry.state = "satisfied";
      return view(entry);
    },

    async void(ref): Promise<Goal> {
      const entry = entryOf(ref);
      // **取消下面的图不等于 Goal 消失**——只有走这里才作废。
      // **先落盘，再改内存**——同上。
      await save({ ...entry, state: "void" });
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
