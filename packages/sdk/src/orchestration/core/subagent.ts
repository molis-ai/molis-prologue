import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { ContextInheritance } from "../../session/core/index.js";

/**
 * 派出一个子 Agent 的有效权限。
 *
 * **有效权限 = 父亲冻住 ∩ 请求 ∩ Host ∩ 策略。只收窄。**
 * 可以和父亲一样窄，不能比父亲更宽——这是这一块唯一真正的硬边界。
 */
export interface EffectivePermissions {
  readonly tools: readonly string[];
  readonly network: { readonly model: boolean; readonly web: boolean };
}

export interface SubagentRequest {
  /** 幂等键。**同一键同一请求只产生一个子运行。** */
  readonly idempotencyKey: string;
  readonly instruction: string;
  /** 想要的工具。**求交之后可能更少**，多要不会多给。 */
  readonly tools: readonly string[];
  readonly network?: { readonly model?: boolean; readonly web?: boolean };
  /** 历史怎么带。正在跑的批准、密钥和授权根能力**不跟着复制**。 */
  readonly inheritance?: ContextInheritance;
  readonly anchor?: ExactRef<"run">;
}

export interface SubagentLimits {
  /** 派出深度上限。**递归会把机器打满**，所以超限稳定失败。 */
  readonly maxDepth: number;
  /** 同时进行的子运行上限。一批最多 8 个。 */
  readonly maxConcurrent: number;
}

export const DEFAULT_SUBAGENT_LIMITS: SubagentLimits = { maxDepth: 3, maxConcurrent: 8 };

export type SubagentState = "running" | "completed" | "failed" | "cancelled";

/**
 * 父亲收回来的东西。
 *
 * **只有摘要、结构化结果、证据和引用。** 子对话原文、推理过程、大工具
 * 输出、路径和密钥不得灌进父亲的消息——父亲的窗口不是子任务的日志。
 */
export interface SubagentReport {
  readonly sessionRef: ExactRef<"session">;
  readonly state: SubagentState;
  readonly summary: string;
  readonly refs: readonly ExactRef<"resource">[];
  /**
   * 终态。
   *
   * **终态 ≠ 做对了 ≠ Goal 已满足。** 三件事分开——把它们混成一个
   * 布尔值是这一块最容易犯的错。
   */
  readonly terminal: boolean;
}

/** 摘要的字数上限。子任务全文不该以「摘要」的名义搬回父亲那里。 */

/**
 * 求交。
 *
 * 四个来源都只能收窄。**多要的部分直接不给，而不是报错**——
 * 请求想要一件父亲没有的工具，是很正常的事（子任务不知道父亲有什么），
 * 但它不能因此拿到。
 */
export function intersectPermissions(input: {
  readonly parent: EffectivePermissions;
  readonly requested: SubagentRequest;
  readonly host: readonly string[];
  readonly policyAllowed: readonly string[];
}): EffectivePermissions {
  const parentTools = new Set(input.parent.tools);
  const host = new Set(input.host);
  const policy = new Set(input.policyAllowed);
  const tools = input.requested.tools.filter(
    (name) => parentTools.has(name) && host.has(name) && policy.has(name),
  );
  return {
    tools,
    network: {
      // 父亲没开的，子的请求开不了。
      model: input.parent.network.model && input.requested.network?.model !== false,
      web: input.parent.network.web && input.requested.network?.web === true,
    },
  };
}

/**
 * 显式给出工具名单时，**父亲已经批准过的集合不自动泄漏给子 Agent**。
 *
 * 这条容易被写成「子的名单为空就继承父亲的」——那正好是泄漏。
 * 空名单的意思是「什么都不要」，不是「都给我」。
 */
export function assertNoImplicitInheritance(request: SubagentRequest): void {
  if (!Array.isArray(request.tools)) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      "A subagent request must state its tool list explicitly; an omitted list is not " +
        "an inheritance of the parent's approved set.",
    );
  }
}

export interface SubagentTracker {
  readonly depth: number;
  readonly running: number;
  /** 派出前问一次。超限**稳定失败**。 */
  assertCanDispatch(): void;
  enter(): void;
  leave(): void;
}

export function createSubagentTracker(
  limits: SubagentLimits = DEFAULT_SUBAGENT_LIMITS,
  depth = 0,
): SubagentTracker {
  let running = 0;

  return {
    depth,
    get running() {
      return running;
    },

    assertCanDispatch(): void {
      if (depth >= limits.maxDepth) {
        throw createPrologueError(
          "SUBAGENT_LIMIT_EXCEEDED",
          `Subagent depth ${depth} already reached the limit of ${limits.maxDepth}; nothing was dispatched.`,
        );
      }
      if (running >= limits.maxConcurrent) {
        throw createPrologueError(
          "SUBAGENT_LIMIT_EXCEEDED",
          `${running} subagents are already running, at the limit of ${limits.maxConcurrent}; ` +
            "nothing was dispatched.",
        );
      }
    },

    enter(): void {
      running += 1;
    },

    leave(): void {
      running = Math.max(0, running - 1);
    },
  };
}

/**
 * 检一份回报。**摘要超限就是把全文搬回来**，拒。
 *
 * 上限由装配根按 `config.orchestration.maxReportSummaryChars` 发下来。
 */
export function assertReportIsBounded(report: SubagentReport, maxChars: number): SubagentReport {
  if (report.summary.length > maxChars) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      `A subagent report may not exceed ${maxChars} characters; ` +
        "that is the child's transcript, not a summary.",
    );
  }
  return report;
}

/**
 * 已经派出去的那几个子运行。
 *
 * **可寻址**：同一个键只出一个，列得出来，取消得掉。没有这一层的话，
 * 「派出去」和「等它做完」就只能是同一次调用——父亲永远只能一个一个
 * 串着派，而它本来是可以同时派三个然后等第一个回来的。
 */
export interface SubagentHandle {
  readonly ref: ExactRef<"subagent">;
  /**
   * 幂等键。**同一键只出一个。**
   *
   * 带上父亲那一段（`父键.子键`）：两个不同的父亲各自用 `step-1` 当
   * 子键是很正常的事，不带父亲的话它们会撞成同一个子运行，而第二个
   * 父亲拿回的是第一个父亲的孩子。
   */
  readonly key: string;
  /** 谁派的。父亲取消时按它找自己的孩子，**不牵连别人的**。 */
  readonly parent: string;
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  readonly state: SubagentState;
  readonly startedAtMs: number;
}

/** 一个子运行的活口：怎么等它、怎么掐它、怎么跟它说话。 */
export interface SubagentControls {
  /** 走到终态时给出这一次的结果。 */
  readonly settled: Promise<SubagentReport>;
  cancel(): Promise<void>;
  /**
   * 跟它说一句。
   *
   * **转向一律在下一个模型边界生效**——当轮已经冻住的东西一律不动，
   * 那是转向这件事的定义。`interrupt` 决定的是要不要把当轮那段话
   * 掐掉：`true` 是「别说了，听我的」，`false` 是「说完这段再看」。
   */
  steer(text: string, interrupt: boolean): void;
}

/** 一条发给在跑的子 Agent 的话最长多少字。**有界**，父亲不是在转发日志。 */
export const MAX_STEER_CHARS = 2_000;

export type WaitMode = "any" | "all";

export interface WaitOutcome {
  /** 已经走到终态的那几个。 */
  readonly settled: readonly { readonly handle: SubagentHandle; readonly report: SubagentReport }[];
  /** 还在跑的那几个。**超时不是失败**，说清楚谁还没回来就行。 */
  readonly pending: readonly SubagentHandle[];
  /** 是不是等到超时才回来的。 */
  readonly timedOut: boolean;
}

export interface SubagentRegistry {
  /**
   * 登记一个子运行。**同一键只出一个**——重复派出拿回的是同一个把手，
   * 而不是第二次执行。
   *
   * `make` 只在这个键头一次出现时才跑。
   */
  claim(
    input: { readonly key: string; readonly parent: string },
    make: () => Promise<{
      readonly session: ExactRef<"session">;
      readonly run: ExactRef<"run">;
      readonly controls: SubagentControls;
    }>,
  ): Promise<SubagentHandle>;
  list(): readonly SubagentHandle[];
  get(ref: ExactRef<"subagent">): SubagentHandle | undefined;
  cancel(ref: ExactRef<"subagent">): Promise<void>;
  /**
   * 父亲取消了，**传给还没走到终态的孩子**。
   *
   * 不传的话，父亲那边显示已取消，而几个子进程还在改文件、还在花钱。
   *
   * 点名 `parent` 就只掐它自己的孩子——**别人的不牵连**。不点名是掐
   * 全部，那是 Runtime 关门时的用法。
   */
  cancelAll(parent?: string): Promise<void>;
  steer(ref: ExactRef<"subagent">, text: string, when: "now" | "next"): void;
  /**
   * 等其中任意一个、或者全部。
   *
   * `timeoutMs` 为 0 就是**立刻看一眼**：谁回来了、谁还在跑，马上给答案。
   */
  wait(input: {
    readonly refs?: readonly ExactRef<"subagent">[];
    readonly mode: WaitMode;
    readonly timeoutMs: number;
  }): Promise<WaitOutcome>;
}

interface Entry {
  handle: SubagentHandle;
  readonly controls: SubagentControls;
  report: SubagentReport | undefined;
}

export function createSubagentRegistry(input: {
  readonly newId: () => string;
  /**
   * 现在几点。**走 Host 的钟**——域代码不直取系统时钟，那是一台机器
   * 上的另一个事实。异步是因为读钟本来就是异步的。
   */
  readonly now: () => Promise<number>;
  /** 睡一小会儿。装配根给，好让测试换掉它。 */
  readonly sleep: (ms: number) => Promise<void>;
}): SubagentRegistry {
  /** 键 → 那一条。**同一键只出一个**靠它。 */
  const byKey = new Map<string, Entry>();
  const byRef = new Map<string, Entry>();
  /** 同一个键正在建的那一次。并发两笔不能各建一个。 */
  const claiming = new Map<string, Promise<SubagentHandle>>();

  const settle = (entry: Entry, state: SubagentState, report: SubagentReport): void => {
    entry.handle = Object.freeze({ ...entry.handle, state });
    entry.report = report;
  };

  return {
    async claim({ key, parent }, make): Promise<SubagentHandle> {
      const held = byKey.get(key);
      if (held !== undefined) {
        return held.handle;
      }
      /*
       * **同一个键并发两笔也只建一个。**
       *
       * `make` 里有 `await`，所以「查过没有」和「登记进去」之间有空档；
       * 两笔同时进来会各建一个子运行，而幂等键说的正是不许这样。
       */
      const building = claiming.get(key);
      if (building !== undefined) {
        return building;
      }
      const started = (async (): Promise<SubagentHandle> => {
        const made = await make();
        const startedAtMs = await input.now();
        const entry: Entry = {
          handle: Object.freeze({
            ref: mintRef("subagent", input.newId()),
            key,
            parent,
            session: made.session,
            run: made.run,
            state: "running" as const,
            startedAtMs: startedAtMs,
          }),
          controls: made.controls,
          report: undefined,
        };
        byKey.set(key, entry);
        byRef.set(entry.handle.ref.id, entry);
        // 它自己走到终态时把状态记下来。**不等谁来问**——没人问的那些
        // 也得能在 `list` 里看出已经结束了。
        void made.controls.settled.then(
          (report) => settle(entry, report.state, report),
          () => undefined,
        );
        return entry.handle;
      })();
      claiming.set(key, started);
      try {
        return await started;
      } finally {
        claiming.delete(key);
      }
    },

    list(): readonly SubagentHandle[] {
      return Object.freeze([...byRef.values()].map((one) => one.handle));
    },

    get(ref): SubagentHandle | undefined {
      return byRef.get(ref.id)?.handle;
    },

    async cancel(ref): Promise<void> {
      const held = byRef.get(ref.id);
      if (held === undefined || held.handle.state !== "running") {
        // 已经结束的再掐一次**不是错误**。
        return;
      }
      await held.controls.cancel();
    },

    async cancelAll(parent): Promise<void> {
      /*
       * 一个掐不掉不该拦住其余的。**父亲已经取消了**，剩下几个还在
       * 改文件才是真正的坏结果。
       */
      await Promise.allSettled(
        [...byRef.values()]
          .filter((one) => one.handle.state === "running")
          .filter((one) => parent === undefined || one.handle.parent === parent)
          .map((one) => one.controls.cancel()),
      );
    },

    steer(ref, text, when): void {
      const held = byRef.get(ref.id);
      if (held === undefined) {
        throw createPrologueError("SUBAGENT_NOT_FOUND", "There is no subagent by that reference.");
      }
      if (held.handle.state !== "running") {
        // 对一个已经结束的说话是**明确的失败**：静默吞掉会让父亲以为
        // 那句话进去了，然后按它没进去的结果继续干。
        throw createPrologueError(
          "SUBAGENT_NOT_RUNNING",
          `That subagent already ended as ${held.handle.state}; it cannot be steered.`,
        );
      }
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw createPrologueError("AGENT_CONTROL_INVALID", "A steer needs something to say.");
      }
      if (trimmed.length > MAX_STEER_CHARS) {
        throw createPrologueError(
          "AGENT_CONTROL_INVALID",
          `A steer may not exceed ${MAX_STEER_CHARS} characters; that is a transcript, not a nudge.`,
        );
      }
      /*
       * 「立刻」= 把当轮那段话掐掉，让它马上走到下一个模型边界；
       * 「排到下一轮」= 等它说完这段。**转向本身两种都在边界生效**
       * ——当轮已经冻住的东西一律不动，那是转向这件事的定义。
       */
      held.controls.steer(trimmed, when === "now");
    },

    async wait({ refs, mode, timeoutMs }): Promise<WaitOutcome> {
      const chosen = (): Entry[] =>
        refs === undefined
          ? [...byRef.values()]
          : refs.map((one) => byRef.get(one.id)).filter((one): one is Entry => one !== undefined);

      const enough = (): boolean => {
        const held = chosen();
        if (held.length === 0) {
          return true;
        }
        const done = held.filter((one) => one.handle.state !== "running");
        return mode === "any" ? done.length > 0 : done.length === held.length;
      };

      const answer = (timedOut: boolean): WaitOutcome => {
        const held = chosen();
        return Object.freeze({
          settled: Object.freeze(
            held
              .filter((one) => one.report !== undefined)
              .map((one) => Object.freeze({ handle: one.handle, report: one.report as SubagentReport })),
          ),
          pending: Object.freeze(
            held.filter((one) => one.handle.state === "running").map((one) => one.handle),
          ),
          timedOut,
        });
      };

      /*
       * `timeoutMs` 为 0 是**立刻看一眼**，不是「等 0 毫秒」。
       *
       * 先判一次再决定要不要睡：不判就睡的话，一个已经全部结束的批次
       * 也要白等一个时间片。
       */
      if (timeoutMs <= 0 || enough()) {
        return answer(timeoutMs <= 0 && !enough());
      }

      const deadline = (await input.now()) + timeoutMs;
      // 轮询而不是各自挂回调：`settled` 那几个 Promise 属于登记表，
      // 在这里再挂一层监听会让「谁在等谁」变成一张说不清的网。
      for (;;) {
        const left = deadline - (await input.now());
        if (left <= 0) {
          return answer(true);
        }
        await input.sleep(Math.min(left, 25));
        if (enough()) {
          return answer(false);
        }
      }
    },
  };
}
