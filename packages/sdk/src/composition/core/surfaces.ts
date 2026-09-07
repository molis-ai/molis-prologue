/**
 * **模型点得到的那几个面。**
 *
 * 会话编排、派子 Agent、调 Skill——三样都是「模型在一次 Run 里点一下，
 * 引擎替它去找已有的主人办」。它们放在一起，是因为三件事的形状一样：
 * 拿这一次冻住的名单和配置，委托给对应模块的**唯一写入口**，不另存
 * 一份状态。
 *
 * 从装配根里搬出来的：那个文件是接线的地方，而这三样是**被接的东西**
 * ——它们不闭包捕获装配根的任何局部，全靠参数拿。
 */

import { freezeStart, isToolAllowed } from "../../agent/core/index.js";
import { createDeliveryBox } from "../../delivery/core/index.js";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import {
  assertNoImplicitInheritance,
  assertReportIsBounded,
  createSubagentTracker,
  intersectPermissions,
  type SubagentRegistry,
  type SubagentReport,
} from "../../orchestration/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";
import type { ResolvedConfig } from "../../runtime/core/index.js";
import { judgeObjective } from "../../session/core/objective.js";
import { createSession, openSession, type Session } from "../../session/core/session.js";
import {
  assertIntentUnchanged,
  assertRecipeMayNotDispatch,
  fillSkillBody,
  prepareSkillIntent,
  runRecipe,
  type RecipeStep,
  type SkillRegistry,
} from "../../skill/core/index.js";
import type { SystemToolAvailability } from "../../tool/core/index.js";
import type { Runtime } from "./runtime.js";
import { createSystemToolRunner, type SessionControlSurface } from "./system-tools.js";

export function sessionControlSurface(deps: {
  readonly knownSessions: Set<string>;
  readonly sessionDeps: () => Parameters<typeof createSession>[0];
  readonly runtime: Runtime;
  readonly delivery: ReturnType<typeof createDeliveryBox>;
  readonly session: Session;
}): SessionControlSurface {
  const { knownSessions, sessionDeps, runtime, delivery, session } = deps;
  return {
    async listSessions() {
      // 只给引用。**读回来的是数据**，不带标题正文。
      return [...knownSessions];
    },
    async createSession() {
      const created = await createSession(sessionDeps());
      knownSessions.add(created.ref.id);
      return created.ref.id;
    },
    async forkSession(request) {
      const parent = await openSession(
        sessionDeps(),
        mintRef("session", request.session),
      );
      if (parent === undefined) {
        throw createPrologueError(
          "SESSION_NOT_ACTIVE",
          "That session is not available.",
        );
      }
      const { session: child } = await parent.fork({
        inheritance: request.inheritance,
        ...(request.anchor === undefined
          ? {}
          : { anchor: mintRef("run", request.anchor) }),
      });
      knownSessions.add(child.ref.id);
      return child.ref.id;
    },
    async send(request) {
      const envelope = delivery.send(
        {
          to: mintRef("session", request.to),
          from: session.ref,
          kind: request.kind as never,
          body: request.body,
          idempotencyKey: request.idempotencyKey,
        },
        (await runtime.readClock()).wallTimeMs,
      );
      return { id: envelope.ref.id, state: envelope.state };
    },
    async waitOn(envelope) {
      // **游标仍在 Session。** 这里只读一眼投递的状态。
      return { state: delivery.get(mintRef("envelope", envelope)).state };
    },
    async archiveSession(target) {
      const held = await openSession(sessionDeps(), mintRef("session", target));
      if (held === undefined) {
        throw createPrologueError(
          "SESSION_NOT_ACTIVE",
          "That session is not available.",
        );
      }
      await held.archive();
    },
    async inject(request) {
      // 注入**走投递**，由收件 Session 自己的写入口接进去——
      // 不直写它的事件账本。
      const envelope = delivery.send(
        {
          to: mintRef("session", request.session),
          from: session.ref,
          kind: "inject",
          body: request.text,
          idempotencyKey: request.idempotencyKey,
        },
        (await runtime.readClock()).wallTimeMs,
      );
      return { id: envelope.ref.id, state: envelope.state };
    },
  };
}

/**
 * **这一轮该不该收工。**
 *
 * 循环每轮问它一次：登记的目标达成了没、是不是在原地打转。它自己记着
 * 上一次量到几份回执——所以它有状态，而那点状态是它自己的事，不该摊在
 * 装配根的躯干里。
 *
 * 判断本身归 `judgeObjective`（那是纯函数，在 `session/core`）。这一层
 * 只做三件事：把盘上的回执收口一次、拿新旧份数比出「有没有往前走」、
 * 把新状态写回会话。**卡死计数跟着落盘**，重启后接着算。
 *
 * 窄口只要它真碰的那两样：会话的目标读写、证据账的收口。给整个
 * `Session` 反而说不清它到底动了什么。
 */
export function objectiveJudge(deps: {
  readonly session: Pick<Session, "objective" | "noteObjective">;
  readonly evidence: Pick<EvidenceLedger, "settle">;
}): () => Promise<{
  readonly mayFinish: boolean;
  readonly missing: readonly string[];
  readonly giveUp: boolean;
}> {
  const { session, evidence } = deps;
  /*
   * 上一次问的时候手上有几份回执。
   *
   * **从 0 起，不是从「还没量过」起。** Run 开始时账上确实是零份，
   * 拿「没有基线」当「没进展」的话，第一次判就会把一个刚干完活的
   * 循环算成原地打转——而 `maxStalledTurns: 1` 时那一下就直接放弃了。
   */
  let lastReceipts = 0;
  return async () => {
    const held = await session.objective();
    if (held === undefined) {
      // 压根没登记。**这一整段等于不存在。** 已经关掉或已经放弃的
      // 那几种由 `judgeObjective` 一处说了算，不在这儿再判一遍——
      // 两处判同一件事，改一处就会和另一处对不上。
      return { mayFinish: true, missing: [], giveUp: false };
    }
    /*
     * 收口一次看现在手上有哪些回执。
     *
     * `claims` 传空：这里问的不是「它声称做了什么」，而是「盘上
     * 到底有什么」——目标的条件只认后者。
     */
    const settled = evidence.settle([]);
    const receipts = settled.changes.length + settled.checks.length;
    // **有新回执才算往前走。** 按轮数一律加卡死计数的话，一个正在
    // 稳步干活的循环也会被判成卡死，而人看到的是一个进展良好却被
    // 掐掉的任务。
    const progressed = receipts > lastReceipts;
    lastReceipts = receipts;
    const verdict = judgeObjective({
      objective: held,
      evidence: settled,
      progressed,
    });
    // 新状态写回会话。
    await session.noteObjective(verdict.next);
    return {
      mayFinish: verdict.mayFinish,
      missing: verdict.missing,
      giveUp: verdict.giveUp,
    };
  };
}

/**
 * 派一个子任务。
 *
 * 从 `startAgentRun` 里抽出来的九十行。父亲的有效名单是**本 Run 真正
 * 开着的那些**——装配了的、而且没被开始输入收窄掉，不是闭集全体；
 * 子任务的权限跟它求交，**只能更窄**。
 *
 * 抽出来之后，「怎么派活」这件事才有一个说得出名字的落点。它和
 * `sessionControlSurface` 一起构成 `collaboration` 那一槽的两半。
 */
export function subagentDispatcher(deps: {
  readonly subagents: ReturnType<typeof createSubagentTracker>;
  readonly registry: SubagentRegistry;
  /** 起停各叫一声。**不给就是没装钩子。** */
  readonly fireSubagent?: (when: "start" | "end", key: string) => Promise<unknown>;
  readonly systemTools: readonly SystemToolAvailability[];
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly config: ResolvedConfig;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly runtime: Runtime;
  readonly session: Session;
  readonly start: Parameters<Runtime["startAgentRun"]>[0]["start"];
}): NonNullable<
  Parameters<typeof createSystemToolRunner>[0]["dispatchSubagent"]
> {
  const {
    subagents,
    registry,
    systemTools,
    frozen,
    config,
    rootRef,
    runtime,
    session,
    start,
  } = deps;
  return async (request) => {
    assertNoImplicitInheritance(request);
    subagents.assertCanDispatch();
    const effective = intersectPermissions({
      parent: {
        // 父亲的有效名单 = 本 Run **真正开着**的那些：装配了、
        // 而且没被开始输入收窄掉。不是闭集全体。
        tools: systemTools
          .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
          .map((tool) => tool.name),
        network: {
          model: frozen.network.model === true,
          web: frozen.network.web === true,
        },
      },
      requested: request,
      host: systemTools
        .filter((tool) => tool.available)
        .map((tool) => tool.name),
      policyAllowed: systemTools.map((tool) => tool.name),
    });
    subagents.enter();
    /**
     * 派完就登记。**登记表是「谁还开着」的唯一真相**——没有它，
     * 「派出去」和「等它做完」只能是同一次调用，父亲永远同时
     * 只有一个孩子在跑。
     */
    let settleReport: (report: SubagentReport) => void = () => undefined;
    const settled = new Promise<SubagentReport>((resolve) => {
      settleReport = resolve;
    });
    /*
     * **只在这一次真的派出去时才登记。** 同一个键第二次进来，
     * `claim` 直接回上一个把手，下面这段一个字节都不跑——幂等
     * 键说的正是这件事。
     */
    // 派出去之前叫一声。**确定性触发**，不靠模型记得说。
    await deps.fireSubagent?.("start", request.idempotencyKey);
    const handle = await registry.claim(
      {
        // 带上父亲那一段：两个父亲各自用 `step-1` 当子键很正常，
        // 不带的话它们会撞成同一个子运行。
        key: `${frozen.idempotencyKey}.${request.idempotencyKey}`,
        parent: frozen.idempotencyKey,
      },
      async () => {
        // 子线从父线的**已提交历史**分出去，所以打开中的批准、
        // 密钥和授权根能力都不跟着走——分叉搬的是已终态事件账。
        const { session: child } = await session.fork({
          inheritance: request.inheritance ?? "none",
          ...(request.anchor === undefined ? {} : { anchor: request.anchor }),
        });
        /**
         * 子循环。**同一个 `startAgentRun`**——同一套 Session / Run /
         * Effect / 事件账。它是调度，不是第二套执行核。
         *
         * 权限用求交之后那份：`toolNames` 就是 `effective.tools`，
         * 所以子 Agent 只可能和父亲一样窄。
         */
        const childRun = await runtime.startAgentRun({
          session: child,
          rootRef,
          start: {
            ...start,
            messages: [{ role: "user", text: request.instruction }],
            /*
             * **子任务有自己的预算。** 不给的话它花的是父亲那一
             * 本，于是「一个跑飞的孩子」和「父亲自己跑飞」在账上
             * 分不开，而该被掐掉的只有前者。
             */
            ...(request.maxToolCalls === undefined &&
            request.maxTurns === undefined
              ? {}
              : {
                  budget: {
                    ...(request.maxToolCalls === undefined
                      ? {}
                      : { maxToolCalls: request.maxToolCalls }),
                    ...(request.maxTurns === undefined
                      ? {}
                      : { maxTurns: request.maxTurns }),
                  },
                }),
          },
          agent: {
            // 用 `.` 而不是 `/` 接父子：这个键要当寻址片段用，斜杠在那里
            // 不是合法字符。父子关系仍然看得出来。
            idempotencyKey: `${frozen.idempotencyKey}.${request.idempotencyKey}`,
            mode: frozen.limits.mode,
            toolNames: effective.tools,
            network: {
              model: effective.network.model,
              web: effective.network.web,
            },
          },
        });

        /*
         * 攒它说的话，走到终态时收成一份回报。
         *
         * **订阅一次就够。** 前台等待和后台回灌读的是同一个
         * `settled`，各订一次的话两边攒出来的摘要会不一样。
         */
        let text = "";
        childRun.run.subscribe((event) => {
          if (event.type === "text-delta") {
            text += event.text;
          }
          const state =
            event.type === "completed"
              ? "completed"
              : event.type === "failed"
                ? "failed"
                : event.type === "cancelled"
                  ? "cancelled"
                  : undefined;
          if (state === undefined) {
            return;
          }
          subagents.leave();
          /*
           * 走到终态就叫一声。**完成、失败、被取消都算一次**——只在
           * 成功那一支叫的话，一个挂掉的子任务在钩子看来等于从没结束。
           */
          void deps.fireSubagent?.("end", request.idempotencyKey);
          /**
           * **只回摘要。** 子对话原文、推理过程、大工具输出都不进
           * 父亲的消息——父亲的窗口不是子任务的日志。这里截断，
           * 而 `assertReportIsBounded` 是第二道。
           */
          settleReport(
            assertReportIsBounded(
              {
                sessionRef: child.ref,
                state,
                summary:
                  text.trim().length > 0
                    ? text
                        .trim()
                        .slice(0, config.orchestration.maxReportSummaryChars)
                    : `the subagent ended as ${state} without saying anything`,
                // 已终态 Run 的事件账在 Session 那边，要细节按引用去读。
                refs: [],
                terminal: true,
              },
              config.orchestration.maxReportSummaryChars,
            ),
          );
        });

        return {
          session: child.ref,
          run: childRun.run.ref,
          controls: {
            settled,
            cancel: () => childRun.run.cancel(),
            steer: (text: string, interrupt: boolean) =>
              childRun.control.steer({ text, interrupt }),
          },
        };
      },
    );

    /*
     * 前台就在这儿等它；后台立刻回把手。
     *
     * **后台那条不编结果**：那时它才刚开始跑，把一个还没发生的
     * 结果说成「已完成」，父亲会照着它往下干。
     */
    if (request.background === true) {
      return { handle, report: undefined };
    }
    return { handle, report: await settled };
  };
}

/**
 * 调一个技能。
 *
 * 抽出来是为了让「哪些技能可用」这件事有一处可读的落点：可用集是
 * **本 Run 真正开着的工具**求交出来的，不是技能自己声明的那一串。
 * 接受之前还要复验指纹——人改了参数再点执行，旧意图必须作废。
 */
export function skillInvoker(deps: {
  readonly skills: SkillRegistry;
  readonly systemTools: readonly SystemToolAvailability[];
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly config: ResolvedConfig;
  /** 仓库自带的 Skill 要问一句那个根信不信得过。 */
  readonly assertRootTrusted: (
    ref: ExactRef<"authorized-root">,
    what: string,
  ) => void;
  /** `fork` 那条路要它。没有 Agent 模块时隔离模式明确不可用。 */
  readonly dispatchSubagent?: Parameters<typeof createSystemToolRunner>[0]["dispatchSubagent"];
  /**
   * 跑配方里的一步。
   *
   * **每步仍走完整的门**——这个 Port 背后就是这一轮工具调用走的那条
   * 链（同一个 invoker、同一个执行器、同一次策略复核）。配方不是一条
   * 绕过门的近路，它只是**没有循环**。
   */
  readonly runRecipeStep?: (step: RecipeStep) => Promise<string>;
}): NonNullable<Parameters<typeof createSystemToolRunner>[0]["invokeSkill"]> {
  const { skills, systemTools, frozen, config } = deps;
  return async (request) => {
    const [id, version] = request.skill.split("@");
    if (
      id !== undefined &&
      frozen.skillNames !== undefined &&
      !frozen.skillNames.includes(id)
    ) {
      // 点了名单就只有名单里的。**名单之外调用为零**——
      // 静默跳过会让模型以为它调过了。
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        `This run may only invoke ${frozen.skillNames.join(", ")}; "${id}" is not on its list.`,
      );
    }
    if (id === undefined || version === undefined) {
      throw createPrologueError(
        "SKILL_VERSION_REQUIRED",
        'A skill reference must be exact, as "id@version"; there is no "latest by name".',
      );
    }
    const intent = prepareSkillIntent({
      registry: skills,
      skillRef: mintRef("skill", `${id}@${version}`),
      parameters: request.parameters,
      mode: request.mode,
      parentTools: systemTools
        .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
        .map((tool) => tool.name),
      hostTools: systemTools
        .filter((tool) => tool.available)
        .map((tool) => tool.name),
      configuredCredentials: [],
    });
    // 接受之前复验指纹。**用户改了参数再点执行，旧意图必须失效。**
    assertIntentUnchanged(intent);

    /*
     * 仓库自带的那一份，**要那个根被信任过才跑**。
     *
     * 发现是只读的，所以「列得出」一直成立；跑起来是另一回事——从网上
     * 克隆的仓库里那份配方，没人点头之前执行次数为零。报的是「未信任」
     * 而不是「没找到」：后者会让人去改一个根本没问题的配置。
     */
    const manifest0 = skills.resolve(intent.skillRef).manifest;
    if (manifest0.fromRoot !== undefined) {
      deps.assertRootTrusted(manifest0.fromRoot, `The skill "${id}"`);
    }

    /*
     * **到这儿才是真执行。**
     *
     * 以前这里回一句「prepared with tools [...]」就完了——工具名字叫
     * `invoke`，而它从不 invoke：模型拿回一句听起来像做完了的话，然后
     * 照着它往下干。这和「后台派出不能编一个还没发生的结果」是同一
     * 条：**没发生的事不能报成发生了**。
     */
    const manifest = skills.resolve(intent.skillRef).manifest;

    /*
     * **有限配方走自己那条路。**
     *
     * 它不把正文交给模型——那正是「开放循环」。它按钉死的步骤跑完就
     * 完了：不动态发现工具、不再派子 Agent、不自己决定多跑一轮。
     */
    if (manifest.recipe !== undefined) {
      if (intent.mode !== "inline") {
        // `fork` 是「派一个子 Agent 去跑」，而有限配方的定义就是不派。
        assertRecipeMayNotDispatch(intent.skillRef);
      }
      if (deps.runRecipeStep === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `Skill "${id}" is a bounded recipe, but this runtime has no way to run its steps.`,
        );
      }
      /*
       * 名单就是**这一次 Run 冻住的那份**（`intent.tools` 已经是
       * 父亲 ∩ Host ∩ 策略求过交的权限岛）。
       *
       * 配方自己点名的那几件不另算一道门：每一步点的工具按定义都在
       * 它自己那份清单里，拿它去过滤永远是个恒等式。真正的门是这一
       * 句——**清单里有、这一轮不给的，整份拒绝。**
       */
      const done = await runRecipe({
        recipe: manifest.recipe,
        allowed: intent.tools,
        run: deps.runRecipeStep,
      });
      const lines = done.steps.map((one) =>
        one.state === "succeeded"
          ? `${one.stepId}: ${one.text}`
          : one.state === "failed"
            ? `${one.stepId}: failed — ${one.why}`
            : `${one.stepId}: cancelled`,
      );
      return {
        skillRef: intent.skillRef,
        mode: intent.mode,
        /*
         * **跑到哪儿就说到哪儿。**
         *
         * 停在第二步就说停在第二步——报一句「做完了」会让模型照着一个
         * 没发生的结果往下干，而前面那两步的副作用是真的。
         */
        summary:
          done.state === "succeeded"
            ? lines.join("\n")
            : `${lines.join("\n")}\n(stopped at ${done.stoppedAt ?? "?"}; earlier steps already happened and were not undone)`,
        refs: [],
      };
    }

    const filled = fillSkillBody({
      body: manifest.body ?? "",
      parameters: intent.parameters,
      ...(manifest.parameters === undefined ? {} : { schema: manifest.parameters }),
    });

    if (intent.mode === "inline") {
      /*
       * 在当前会话展开：**填好的正文原样回给模型**，这一轮接着跑。
       *
       * 它以工具结果的身份进上下文，也就是 `data` 而不是 `instruction`
       * ——正文是 App 登记的配方，但它是**模型这一轮点来的**，不是人
       * 当面说的话。权限半点没变：这一轮开着哪些工具在开跑时就冻住了，
       * 正文里写什么都改不动（`intent.tools` 是求交出来的权限岛）。
       */
      return {
        skillRef: intent.skillRef,
        mode: intent.mode,
        summary: filled,
        refs: [],
      };
    }

    /*
     * 隔离执行：派一个子任务，**只把摘要传回**。
     *
     * 走的是子 Agent 那一套（同一个 `startAgentRun`、同一本事件账、
     * 同一条副作用链），工具名单就是权限岛——所以隔离模式也不可能比
     * 父亲宽。父亲的消息里没有子任务全文。
     */
    if (deps.dispatchSubagent === undefined) {
      throw createPrologueError(
        "TOOL_UNAVAILABLE",
        'Running a skill in "fork" mode needs the agent module; this runtime has none.',
      );
    }
    const dispatched = await deps.dispatchSubagent({
      idempotencyKey: `skill.${id}.${version}.${intent.fingerprint}`,
      instruction: filled,
      tools: intent.tools,
    });
    const report = dispatched.report;
    return {
      skillRef: intent.skillRef,
      mode: intent.mode,
      summary:
        report === undefined
          ? `that skill is running as ${dispatched.handle.ref.id}`
          : `${report.state}: ${report.summary}`.slice(0, config.skill.maxSummaryChars),
      refs: report?.refs ?? [],
    };
  };
}

/**
 * App 传的槽声明**逐字段盖**在装配根算好的那份上。
 *
 * 整份换掉的话，一个只给了 `impl`、没给名字的槽会把算好的
 * `implementation` 抹成 `undefined`——回执就说不出这一槽装的是谁那
 * 一份，而那正是这份回执存在的理由。
 */
