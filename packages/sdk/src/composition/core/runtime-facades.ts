/**
 * **句柄上几个小门面：心跳、会话、凭据，以及模型探测和系统工具执行器的构造点。**
 *
 * 从 `createRuntime` 的字面量里搬出来的，函数体 / 表达式原样；各自读 `RuntimeScope`。
 */

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady, isRuntimeReady, pushLedgerFailure } from "./runtime-support.js";
import { sessionRecovery } from "./session-recovery.js";
import { sessionSurface } from "./session-surface.js";
import { DEFAULT_MODEL_TIMEOUT_MS, PROBE_PROMPT } from "../../model/core/index.js";
import { type ExactRef, createPrologueError } from "../../kernel/core/index.js";
import { assertAssembled, assertSlotReady } from "../../runtime/core/index.js";
import type {
  CredentialWriteInput,
  CredentialSnapshot,
  CredentialReplaceInput,
  CredentialDestruction,
} from "../../host/core/index.js";
import { openSession } from "../../session/core/index.js";
import { refreshClosedSubagentRuns, unknownWritesCheck } from "../../orchestration/core/index.js";
import { createSystemToolRunner } from "../../agent/core/index.js";
import { applyToolReadiness } from "./system-tool-readiness.js";
import type { ToolRunner } from "../../tool/core/index.js";

export function runtimeHeartbeats(scope: Pick<RuntimeScope, "cells" | "heartbeats" | "runtime">): Runtime["heartbeats"] {
  const { cells, heartbeats } = scope;

  return {
    async register(input) {
      assertReady(cells);
      /*
       * **先确认那条会话真的在。**
       *
       * 登记一条指着不存在的会话的心跳，等于到点了才发现续不上——
       * 而那时人早就以为「它在盯着」了。
       */
      const session = await scope.runtime.sessions.open(input.sessionRef);
      if (session === undefined) {
        throw createPrologueError(
          "SESSION_NOT_ACTIVE",
          "That session is not open on this Runtime, so nothing can be scheduled to continue it.",
        );
      }
      return heartbeats.register(
        {
          sessionRef: input.sessionRef,
          everyMs: input.everyMs,
          ...(input.maxBeats === undefined ? {} : { maxBeats: input.maxBeats }),
          beat: async () => {
            /*
             * **每一跳都重新打开原来那条会话**，不是攥着登记时那个
             * 对象。中间被关掉、被清掉的话，这一跳就是一次失败——
             * **不新开一条无关的顶上**。
             */
            const still = await scope.runtime.sessions.open(input.sessionRef);
            if (still === undefined) {
              throw createPrologueError(
                "SESSION_NOT_ACTIVE",
                "That session is gone, so this heartbeat could not continue it.",
              );
            }
            await input.onBeat(still);
          },
        },
        await scope.runtime.readClock(),
      );
    },
    get: (ref) => heartbeats.get(ref),
    list: () => heartbeats.list(),
    stop: (ref) => heartbeats.stop(ref),
    tick: async () => {
      /*
       * **关了之后问「跳了几次」，答案是零，不是一句报错。**
       *
       * 这一格的完成门就是「关掉 Runtime 后心跳次数为零」——观察得
       * 到零，它才算成立。读时钟要 Runtime 还在，所以先答这一句。
       */
      if (!isRuntimeReady(cells)) {
        heartbeats.stopAll();
        return { beats: 0, held: "runtime-stopped" };
      }
      return heartbeats.tick((await scope.runtime.readClock()).monotonicMs);
    },
  };
}

/**
 * 会话那一族**搬到了 `session-surface.ts`**。
 *
 * 它需要的十来样全从这里递进去，自己不捕获装配根的局部——所以那边
 * 一屏之内说得完「会话怎么来、怎么找、怎么回到之前那一刻」，而这边
 * 只剩「谁把什么接给了它」。
 */
export function runtimeSessions(scope: Pick<
    RuntimeScope,
    "input"
    | "assembled"
    | "runtimeConfig"
    | "cells"
    | "report"
    | "store"
    | "effects"
    | "systemTools"
    | "images"
    | "webSearch"
    | "speech"
    | "sessionPacks"
    | "pinnedPackBindings"
    | "activePackBindings"
    | "sessionDynamicTools"
    | "tools"
    | "providedExecutorNames"
    | "packs"
    | "skills"
    | "subagentStore"
    | "subagentRegistry"
    | "knownSessions"
    | "liveRuns"
    | "recoveringSessions"
    | "startingSessions"
    | "characters"
    | "sessionDeps"
    | "rewindMutator"
    | "ledgersOf"
    | "runtime"
    | "parkedRuns"
    | "sessionTreeEdges"
    | "boards"
    | "ledgerFailures"
    | "recordAudit"
  >): Runtime["sessions"] {
  const {
    input, assembled, runtimeConfig, cells, report, store, effects, systemTools, images, webSearch, speech, sessionPacks, sessionDynamicTools, tools,
    providedExecutorNames, packs, skills, subagentStore, subagentRegistry, knownSessions, liveRuns,
    recoveringSessions, startingSessions, characters, sessionDeps, rewindMutator, ledgersOf,
  } = scope;

  return sessionSurface({
    recovery: sessionRecovery({ store, effects, assertReady: () => assertReady(cells),
      liveSession: id => startingSessions.has(id) || [...liveRuns.values()].some(run => run.session === id),
      pending: () => scope.runtime.restorePendings(), readClock: () => input.host.readClock(), recovering: recoveringSessions,
      sessionState: async (ref) => (await openSession(sessionDeps(), ref))?.state,
      captureSession: sessionDeps().lifecycle.capture,
      parked: scope.parkedRuns, boards: scope.boards, ledgerFailures: scope.ledgerFailures,
      unknownWrites: unknownWritesCheck(effects, scope.sessionTreeEdges),
      onLedgerFailure: (run, error) => sessionDeps().onLedgerFailure?.(run, error),
      inputLimits: { maxQueued: runtimeConfig.session.maxQueuedInputs, maxRecords: runtimeConfig.session.maxInputRecords },
      refreshClosedRuns: async session => {
        await refreshClosedSubagentRuns({ rows: (await subagentStore.list({ kind: "global" })).map(row => row.value),
          registry: subagentRegistry, openSession: ref => openSession(sessionDeps(), ref),
          maxSummaryChars: runtimeConfig.orchestration.maxReportSummaryChars, sessionId: session.id });
        subagentRegistry.refreshCurrentProjection();
      },
    }),

    assertReady: () => assertReady(cells),
    report,
    assembled,
    store,
    sessionDeps,
    knownSessions,
    ledgersOf,
    rewindMutator,
    readClock: () => input.host.readClock(),
    packs,
    characters,
    /*
     * 技能名 → 精确引用。**按名字在当前目录里找那一份。**
     *
     * 目录按可用工具过滤，所以「这台 Runtime 上跑不起来的技能」在这
     * 一步认不出来（回 `undefined`）。场景包那边把认不出的非必需技能
     * 记进 `missingSkills` 跳过，包照常启用——不因为少一份技能整个不开。
     */
    skillRefOf: (name) => {
      // 系统闭集里可用的 + 目录里登记着的（插件 / 包 / MCP）：要插件或 MCP 工具的技能也认得出。
      const available = [
        ...applyToolReadiness(systemTools, { images, webSearch, speech })
          .filter((tool) => tool.available)
          .map((tool) => tool.name),
        ...tools.list().map((entry) => entry.name),
      ];
      const found = skills
        .catalog({ capabilities: available })
        .entries.find((entry) => entry.id === name);
      return found?.ref;
    },
    providedExecutorNames,
    sessionPacks,
    pinnedPackBindings: scope.pinnedPackBindings,
    activePackBindings: scope.activePackBindings,
    sessionDynamicTools,
    toolLimits: tools.limits,
    ...(input.packResolver === undefined ? {} : { packResolver: input.packResolver }),
    notePackRestoreFailed: (detail, code) => {
      const entry = pushLedgerFailure(scope.ledgerFailures, { kind: "pack-restore-failed", detail, ...(code === undefined ? {} : { code }) });
      scope.recordAudit(entry);
    },
  });
}

/**
 * 凭据那一族。**写、换时 Host 回的快照顺手记下名字**（`credentialNames`：只有标签和引用；`inspect` 只补认不得的），要凭据的 Skill
 * 才说得出「`github` 配好了没有」——明文从来不经过这里。
 */
export function runtimeCredentials(scope: Pick<RuntimeScope, "input" | "cells" | "credentialNames">): Runtime["credentials"] {
  const { input, cells, credentialNames } = scope;
  const noted = (snapshot: CredentialSnapshot): CredentialSnapshot => {
    credentialNames.note(snapshot);
    return snapshot;
  };

  return {
    async write(
      writeInput: CredentialWriteInput,
    ): Promise<CredentialSnapshot> {
      assertReady(cells);
      return noted(await input.host.writeCredential(writeInput));
    },
    async replace(
      replaceInput: CredentialReplaceInput,
    ): Promise<CredentialSnapshot> {
      assertReady(cells);
      return noted(await input.host.replaceCredential(replaceInput));
    },
    async destroy(
      ref: ExactRef<"credential">,
    ): Promise<CredentialDestruction> {
      assertReady(cells);
      const destroyed = await input.host.deleteCredential({ ref });
      credentialNames.forget(ref);
      return destroyed;
    },
    async inspect(
      ref: ExactRef<"credential">,
      label: string,
    ): Promise<CredentialSnapshot> {
      assertReady(cells);
      const snapshot = await input.host.inspectCredential({ ref, label });
      // 回来的标签是这里传进去的：只补认不得的，不改写、换时记下的那个。
      credentialNames.learn(snapshot);
      return snapshot;
    },
  };
}

export async function runtimeProbeModel(
  scope: Pick<RuntimeScope, "input" | "assembly" | "cells" | "models" | "selectAdapter" | "runtimeConfig">,
  probeInput: {
      readonly ref: ExactRef<"model">;
      /** 不给就不带钥匙探（`authScheme: "none"`）：只有 App 放行的回环或点了名的主机收。 */
      readonly credentialRef?: ExactRef<"credential">;
      readonly signal?: AbortSignal;
      readonly timeoutMs?: number;
    },
) {
  const { input, assembly, cells, models, selectAdapter, runtimeConfig } = scope;

  assertReady(cells);
  assertSlotReady(assembly, "model-protocol", "Probing a model");
  const probeRef = probeInput.ref;
  const readiness = models.readinessOf(probeRef);
  if (
    readiness.readiness === "missing" ||
    readiness.readiness === "unknown"
  ) {
    /*
     * 目录里没有，或者这个构建说不了它那套协议——两种都**组不出**
     * 这条请求。不发网。
     *
     * `disabled` 和 `error` 不挡：想在重新打开前先探一下，正是
     * 这个探测存在的理由。
     */
    return { ref: probeRef, reachable: false, why: readiness.why };
  }
  const resolved = models.resolve({ ref: probeRef });
  const cancelled = (): never => {
    throw createPrologueError("CANCELLED", "The probe was cancelled; nothing more was sent.");
  };
  if (probeInput.signal?.aborted === true) cancelled();
  // 这一次等多久：调用方给了正数就用它（取整），没给或写坏了跟真调用同一张表。
  const waitMs = typeof probeInput.timeoutMs === "number" && probeInput.timeoutMs >= 1
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(probeInput.timeoutMs))
    : runtimeConfig.model.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS;
  let handle: Awaited<ReturnType<typeof input.host.prepareModelNetwork>> | undefined;
  const abort = (): void => {
    if (handle !== undefined) void input.host.cancelModelNetwork(handle).catch(() => undefined);
  };
  probeInput.signal?.addEventListener("abort", abort, { once: true });
  try {
    /*
     * 请求体由这条协议装上的 adapter 组：上限字段名（推理族的 `max_completion_tokens`）、鉴权头和版本头都和真调用
     * 一致，探测不会因为自己拼错而误报连不上。**固定内容**：调用方给不了提示，不计入业务 token 预算。
     *
     * 也照真调用那样只带这条协议认的旋钮（113-7 OM-C11）：不认输出上限的线（App 自带的 Gemini / Ollama 那类）
     * 就不带，免得探测因为一个真调用根本不会发的字段被对方拒掉。等多久也跟真调用同一张表
     * （`config.model.timeoutMs`）：本机模型冷启动时第一帧常要十几秒，原来写死的 5 / 10 秒会把它误报成连不上。
     */
    const adapter = selectAdapter(resolved.protocol);
    handle = await input.host.prepareModelNetwork({
      channel: "model",
      endpoint: resolved.endpoint,
      ...(probeInput.credentialRef === undefined ? {} : { credentialRef: probeInput.credentialRef }),
      body: adapter.buildBody({
        model: resolved.model,
        messages: [{ role: "user", text: PROBE_PROMPT }],
        params: adapter.supports.includes("maxOutputTokens")
          ? { maxOutputTokens: runtimeConfig.model.probeMaxTokens }
          : {},
      }),
      timeoutMs: waitMs,
      authScheme: probeInput.credentialRef === undefined ? "none" : adapter.authScheme,
      extraHeaders: adapter.extraHeaders(),
    });
    // 准备期间就取消了：撤掉刚签的那一笔，不派出。
    if (probeInput.signal?.aborted === true) {
      abort();
      cancelled();
    }
    // **探测不读内容**：对方回完就算连得上。
    const outcome = await input.host.executeModelNetwork({ handle, onFrame: () => {} });
    if (probeInput.signal?.aborted === true) cancelled();
    if (outcome !== "completed") {
      return { ref: probeRef, reachable: false, why: `The probe did not complete (${String(outcome)}).` };
    }
    // 一次成功就清掉上一次记下的失败：不永久挂着 `error`。
    models.clearFailure(probeRef);
    return { ref: probeRef, reachable: true, why: undefined };
  } catch (error) {
    // 取消不是「连不上」：照实抛，调用方分得清。
    if (probeInput.signal?.aborted === true) cancelled();
    return {
      ref: probeRef,
      reachable: false,
      why:
        error instanceof Error
          ? error.message
          : "The probe could not reach that model.",
    };
  } finally {
    probeInput.signal?.removeEventListener("abort", abort);
  }
}

export function runtimeCreateSystemToolRunner(
  scope: Pick<
    RuntimeScope,
    | "assembled"
    | "assembly"
    | "runtimeConfig"
    | "cells"
    | "workspace"
    | "callMcpTool"
    | "sharedSystemToolDeps"
  >,
  rootRef: ExactRef<"authorized-root">,
): ToolRunner {
  const { assembled, assembly, runtimeConfig, cells, workspace, callMcpTool, sharedSystemToolDeps } = scope;

  assertReady(cells);
  assertAssembled(assembled, "workspace", "Running a system tool");
  assertSlotReady(assembly, "tool-executor", "Running a system tool");
  /**
   * 这一份执行器**不带派子 Agent、不带调用 Skill、也不带编排面**。
   *
   * 前两样不是漏了：它们的权限岛必须 ⊆ **父亲这一次冻住的名单**，
   * 而在一次 Run 之外根本没有「父亲」可以求交。给一个默认宽的父亲
   * 就是扩权；给一个空的父亲则永远失败。
   *
   * 编排面（那七个 `session-*`）同理：它要「当前这条会话」才说得清
   * 从哪儿分叉、往哪儿注入，而这里没有当前会话。
   *
   * 三样都在这里明确不可用，理由写清楚——真正带着它们的是
   * `startAgentRun` 里那一份。
   */
  return createSystemToolRunner({
    ...sharedSystemToolDeps({
      rootRef,
      ignore: workspace.ignoreFor(rootRef),
      intakeLimits: runtimeConfig.resource.intake,
    }),
    inputWaitTtlMs: runtimeConfig.tool.inputWaitTtlMs,
    ...(runtimeConfig.tool.askUserQuestionTypes === undefined ? {} : { askUserQuestionTypes: runtimeConfig.tool.askUserQuestionTypes }),
    ...(runtimeConfig.tool.askUserReferenceKinds === undefined ? {} : { askUserReferenceKinds: runtimeConfig.tool.askUserReferenceKinds }),
    // MCP 带进来的工具在这条路上也要发得出去。
    callMcpTool,
  });
}
