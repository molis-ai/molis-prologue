import { captureHookObserver } from "../../hooks/core/index.js";
import { assertQuiescent } from "./session-handoff.js";
import { assertReady, pushLedgerFailure } from "./runtime-support.js";
import { assembleMemoryOwner } from "../../memory/core/index.js";
/**
 * **领域注册表：角色、记忆、资产、资料来源、函数引擎，以及 Session 层的依赖包。**
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { namedSourceUsable, sourceName } from "../../agent/core/index.js";
import { createArtifactRegistry, type StoredArtifact } from "../../artifact/core/index.js";
import { createCharacterRegistry } from "../../character/core/index.js";
import { waitNoticeSource, type TerminalOutcome } from "../../delivery/core/index.js";
import {
  type MemoryPurgePreviewInput,
  createMemoryAccess,
  isLocalMemoryAuthority,
  compileMemoryPolicy,
  DEFAULT_MEMORY_TAXONOMY,
  LOCAL_MEMORY_CONSUMER,
  freezeMemoryRecaller,
  type MemoryRecaller,
  type MemoryExtractor,
  type MemoryCallerContext,
  type MemoryPolicyConfig,
} from "../../memory/core/index.js";
import { createSourceOwner } from "../../source/core/index.js";
import { freezeSessionPackBinding, releaseSessionPackBinding } from "../../scenario-pack/core/index.js";
import { mintRef, createPrologueError, isPrologueError, redactPublicText, type ExactRef } from "../../kernel/core/index.js";
import { assertCapability, assertSlotReady, createRegistryStore, slotImpl } from "../../runtime/core/index.js";
import { collectConfigClampDiagnostics, modelDefaultsFor, resolveModuleConfig, snapshotModuleConfig, type ModuleConfig, type ResolvedConfig } from "./config.js";
import { freezeReferenceKinds, QUESTIONNAIRE_LIMITS, type QuestionnaireLimits } from "../../effect-policy/core/index.js";
import {
  createSession,
  createSessionLifecycle,
  readSessionState,
  type TerminalRunState,
  type Run,
  isTerminalEventType,
  isTerminalRunState,
} from "../../session/core/index.js";
import type { ModelEvent, ResourceBinding } from "../../model/core/index.js";
import { createCollectionRegistry } from "../../app-data/core/index.js";
import { createFunctionRegistry, createFunctionEngine, type FunctionAttempt } from "../../function/core/index.js";
import { createPrivateResults } from "../../runtime/core/index.js";
import { parkedRunCheck, unknownWritesCheck } from "../../orchestration/core/index.js";

/** Bind all Memory views to the same owners; identity and Session state remain Runtime-owned. */
type MemoryDomainScope = Pick<RuntimeScope, "input" | "identity" | "runtimeConfig" | "domainId" | "store" | "runtime" | "assembly" | "cells" | "report">;
function assembleMemory(scope: MemoryDomainScope, lifecycle: ReturnType<typeof createSessionLifecycle>) {
  const { input, identity, runtimeConfig, domainId, store } = scope;
  const now = async () => (await input.host.readClock()).wallTimeMs;
  const recaller = freezeMemoryRecaller(slotImpl<MemoryRecaller>(scope.assembly, input.slots, "memory-recaller"));
  const suppliedExtractor = slotImpl<MemoryExtractor>(scope.assembly, input.slots, "memory-extractor");
  if (suppliedExtractor !== undefined && typeof suppliedExtractor.extract !== "function") {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A memory extractor needs an extraction implementation.");
  }
  const extractor = suppliedExtractor === undefined ? undefined : Object.freeze({ extract: suppliedExtractor.extract.bind(suppliedExtractor) });
  const memoryOwner = assembleMemoryOwner({ appId: identity.app.appId, store, memory: {
    ...(recaller === undefined ? {} : { recaller }),
    newId: domainId, now, monotonicNow: async () => (await input.host.readClock()).monotonicMs,
    ...(input.vectorRecall === undefined ? {} : { vector: input.vectorRecall }),
    ...(extractor === undefined ? {} : { extractor }),
    ...(input.memoryPromotion === undefined ? {} : { promotion: input.memoryPromotion }),
    ...(input.memorySources === undefined ? {} : { sources: input.memorySources }),
  } });
  // Without an App authority memory stays unavailable. Only the opt-in local authority (createLocalMemoryAuthority)
  // brings the default taxonomy and caller; an App's own authority without a taxonomy behaves as before.
  const authority = input.memoryAuthority, local = isLocalMemoryAuthority(authority);
  const compile = (config: typeof runtimeConfig.memory) => {
    const { modelOrigin: _modelOrigin, maxRevisionsPerEntry, ...policyConfig } = config;
    if (policyConfig.taxonomy === undefined && (policyConfig.matrix !== undefined
      || (!local && (policyConfig.budgets !== undefined || policyConfig.limits !== undefined)) || policyConfig.keyDomains !== undefined || policyConfig.formation !== undefined
      || (policyConfig.preset !== undefined && !["manual", "off"].includes(policyConfig.preset)))) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Memory policy needs an App taxonomy and matrix.");
    }
    if (policyConfig.taxonomy === undefined && !local) return undefined;
    // The opt-in local default reads explicit and task memory (OM-M03); the manual preset itself is unchanged.
    const recipe: MemoryPolicyConfig = policyConfig.taxonomy === undefined
      ? { ...policyConfig, taxonomy: DEFAULT_MEMORY_TAXONOMY, matrix: { default: { read: { modes: ["explicit", "task"] } } } }
      : policyConfig as MemoryPolicyConfig;
    return compileMemoryPolicy({ ...recipe, limits: { maxRevisionsPerEntry, ...recipe.limits } }, {
      appId: identity.app.appId,
      recallAlgorithms: ["keyword", ...(input.vectorRecall === undefined ? [] : ["vector"]), ...(recaller === undefined ? [] : [recaller.algorithm])],
    });
  };
  const bind = (
    context: MemoryCallerContext | undefined,
    config: typeof runtimeConfig.memory,
    policy: ReturnType<typeof compile>,
    sessionLineage?: readonly string[],
  ) => {
    const access = createMemoryAccess({
      appId: identity.app.appId, now, maxRevisionsPerEntry: config.maxRevisionsPerEntry,
      ...(context === undefined ? {} : { context }),
      ...(sessionLineage === undefined || sessionLineage.length === 0 ? {} : { sessionLineage }),
      ...(authority === undefined ? {} : { authority }), ...(policy === undefined ? {} : { policy }),
      captureSession: lifecycle.capture,
      sessionState: (ref) => {
        assertReady(scope.cells);
        assertCapability(scope.report, "storage", "Reading a persisted session state");
        return readSessionState(store, ref);
      },
    });
    return Object.freeze({ memory: memoryOwner.bind(access), candidates: memoryOwner.bindCandidates(access), access });
  };
  const prepare = (appConfig: ModuleConfig | undefined, resolved: ResolvedConfig) => {
    const policy = compile(resolved.memory);
    const scenes = local ? policy!.taxonomy.scenes : undefined;
    const context: MemoryCallerContext | undefined = authority?.defaultContext ?? (scenes === undefined ? undefined
      : { consumer: LOCAL_MEMORY_CONSUMER, currentScene: scenes.default?.[0] ?? scenes.values[0]!.id, purpose: "management" });
    const { memory, candidates } = bind(context, resolved.memory, policy);
    return { appConfig, resolved, policy, memory, candidates };
  };
  let current = prepare(input.config, runtimeConfig);
  const replaceMemoryConfig = (memory: NonNullable<ModuleConfig["memory"]>) => {
    const appConfig = { ...input.config, ...snapshotModuleConfig({ memory }) };
    current = prepare(appConfig, resolveModuleConfig(appConfig));
  };
  const bindMemory = (context: MemoryCallerContext) => {
    const { memory, candidates, access } = bind(context, current.resolved.memory, current.policy);
    return Object.freeze({ memory, candidates,
      previewPurge: (request: MemoryPurgePreviewInput) => memoryOwner.previewPurge(request, access),
    });
  };
  const bindRunMemory = (context: MemoryCallerContext, config: typeof runtimeConfig.memory, sessionLineage?: readonly string[]) => {
    const { memory, access, candidates } = bind(context, config, compile(config), sessionLineage);
    return Object.freeze({ memory, formCandidates: candidates.form.bind(candidates),
      checkReads: (entries: Parameters<typeof memoryOwner.checkReads>[1]) => memoryOwner.checkReads(access, entries),
      captureReads: memoryOwner.captureReads,
      refreshReads: (snapshots: Parameters<typeof memoryOwner.refreshReads>[1], signal?: AbortSignal) => memoryOwner.refreshReads(access, snapshots, signal),
      contextItems: (entries: Parameters<typeof memoryOwner.contextItems>[1], budgetChars: number) => memoryOwner.contextItems(access, entries, budgetChars),
    });
  };
  return { currentMemory: () => current, replaceMemoryConfig, bindMemory, bindRunMemory, assertMemoryVersions: memoryOwner.assertCurrent };
}

/**
 * 角色、记忆、资产、资料来源、函数引擎，以及 Session 层要的那一包依赖（`sessionDeps`）。
 *
 * `sessionDeps` 是**所有会话入口共用的唯一构造点**：建、开、恢复、函数引擎的模型往返，
 * 拿的都是同一份。
 */
export function assembleDomains(
  scope: Pick<
    RuntimeScope,
    | "clockMs" | "lineageUnknown" | "subagentRegistry" | "background" | "waits"
    | "assembled" | "sessionLifecycle" | "purgeOrchestrationRecords" | "hooks"
    | "bindAttachmentsHere"
    | "cells"
    | "compactorImpl"
    | "effects"
    | "runPermissions"
    | "ledgerFailures"
    | "continuations"
    | "cancelRunWaits"
    | "live"
    | "liveRuns"
    | "notifier"
    | "defaults"
    | "random"
    | "recordAudit"
    | "recoveringSessions"
    | "parkedRuns"
    | "delivery"
    | "sessionTreeEdges"
    | "boards"
    | "runSeals"
    | "resources"
    | "selectAdapter"
    | "sessionPacks" | "activePackBindings" | "sessionDynamicTools" | "knownSessions" | "subagentLineage" | "subagentParents"
    | "startingSessions"
    | "usage"
  > & MemoryDomainScope,
): Pick<
  RuntimeScope,
  | "characters"
  | "currentMemory"
  | "replaceMemoryConfig"
  | "bindMemory"
  | "bindRunMemory"
  | "assertMemoryVersions"
  | "artifacts"
  | "selectSources"
  | "sourceDirectory"
  | "sources"
  | "collections"
  | "functions"
  | "functionEngine"
  | "configWith"
  | "sessionDeps"
> {
  const {
    input, assembled, runtimeConfig, cells, ledgerFailures, store, random, live, resources,
    compactorImpl, selectAdapter, sessionPacks, bindAttachmentsHere, recordAudit, usage, liveRuns,
    recoveringSessions, startingSessions, domainId, notifier, effects, parkedRuns, runSeals,
  } = scope;
  const freed = sessionFreed(startingSessions, liveRuns, scope.continuations);

  const characters = createCharacterRegistry({
    // **内置目录 App 可以整份关掉**——不强制产品人格。
    includeBuiltIns: runtimeConfig.character.includeBuiltIns,
  });
  const lifecycle = scope.sessionLifecycle;
  const memoryDomain = assembleMemory(scope, lifecycle);
  const artifacts = createArtifactRegistry({
    newId: domainId,
    now: () => scope.clockMs(),
    ready: () => assertReady(cells),
    verifyBody: async ref => { await resources.readChunk(ref, 0, 1); },
    checkBody: (ref, now) => {
      if (!resources.inspect(ref)) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That artifact body is not available.");
      resources.assertUsable(ref, now);
    },
    skipped: () => { pushLedgerFailure(ledgerFailures, { kind: "stored-row-skipped", detail: "An invalid artifact was skipped." }); },
    // 资产登记表落盘。**存法和上面几张表同一份合同。**
    store: createRegistryStore<StoredArtifact>({ store, kind: "artifacts" }),
  });
  // `build` 不带上界时按 `config.source`（包括 `ingestSourceFrom` 那一路）。
  const { sources, sourceDirectory, selectSources } = createSourceOwner(undefined, runtimeConfig.source);
  const collections = createCollectionRegistry({ store, mintRef });
  const functions = createFunctionRegistry();
  /**
   * 函数引擎的模型往返**接在同一套 Session / Run 上**。
   *
   * 它开一个临时 Session 打一次模型，然后把整段文本交回去校验。
   * 另写一条循环就等于让取消、终态、回放、对账各有两份实现——
   * 迟早对不上。
   */
  const functionEngine = createFunctionEngine({
    registry: functions,
    /** 带键成功的结果落盘，重启之后同键同内容照样回放、不再打模型。 */
    results: createPrivateResults<FunctionAttempt>(store, "function-attempt"),
    now: () => scope.clockMs(),
    onSkipped() {
      const entry = pushLedgerFailure(ledgerFailures, { kind: "stored-row-skipped", detail: "An unreadable function result could not be replayed." });
      try { recordAudit(entry); } catch { /* Audit cannot change the read outcome. */ }
    },
    call: async (call) => {
      assertSlotReady(scope.assembly, "model-protocol", "Running a function");
      const session = await createSession(sessionDeps(), { ephemeral: true });
      const run = await session.startRun({
        protocol: call.protocol,
        endpoint: call.endpoint,
        model: call.model,
        credentialRef: call.credentialRef,
        messages: [{ role: "user", text: call.text }],
        ...(call.params === undefined ? {} : { params: call.params }),
        ...(call.timeoutMs === undefined ? {} : { timeoutMs: call.timeoutMs }),
      });
      let text = "";
      const terminal = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "text-delta") {
            text += event.text;
          }
          if (
            event.type === "completed" ||
            event.type === "failed" ||
            event.type === "cancelled"
          ) {
            resolve(event);
          }
        });
      });
      return { runRef: run.ref, text, terminal };
    },
  });

  /**
   * 这条会话冻住的配置：包的 config 作为**一层**进来，在 App 显式之下、
   * 模块默认之上。
   *
   * `resolveModuleConfig` 本来就是分层的（后一层盖前一层），所以这条链
   * 一行都不用改：包在前、App 在后，于是**App 压得住包**——它是最终
   * 装配者；而包压得住模块默认。硬边界和地板不在这条链上，它们不是配置项。
   *
   * 包的 config 是**运行时数据**，形状上只是「模块名 → 一堆值」。往下这
   * 一层只认得自己那几个模块键，别的原样不看；认得的键里放错类型的值，
   * 编译期挡不住——那和 App 在 `input.config` 里写错同级，都是 App 自己
   * 的数据。包**从哪儿来**才是信任边界，那归安装那一册。
   *
   * Agent 开跑和纯模型调用共用这一份判据：两条路各算一遍，总有一天只改一边。
   */
  const notedPackDiagnostics = new Set<string>();
  const notePackDiagnostic = (packId: string, detail: string): void => {
    const key = `${packId}\0${detail}`;
    if (notedPackDiagnostics.has(key)) return;
    notedPackDiagnostics.add(key);
    const entry = pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped", detail });
    try {
      recordAudit(entry);
    } catch {
      // 审计挂了不改变业务结果。
    }
  };
  const configWith = (installed: ReturnType<typeof freezeSessionPackBinding>) => {
    const current = memoryDomain.currentMemory();
    if (installed === undefined) return current.resolved;
    const rawPack = installed.pack.config as unknown as ModuleConfig | undefined;
    const { sanitized, ignoredKeys } = stripRuntimeOnlyFromPack(
      rawPack,
      current.resolved.tool.questionnaire ?? QUESTIONNAIRE_LIMITS,
    );
    const packOnly = resolveModuleConfig(sanitized);
    const resolved = resolveModuleConfig(sanitized, current.appConfig);
    if (ignoredKeys.length > 0) {
      notePackDiagnostic(
        installed.pack.id,
        `pack "${installed.pack.id}" config set runtime-only keys (${ignoredKeys.join(", ")}); they were ignored in favor of the Runtime config.`,
      );
    }
    for (const detail of collectConfigClampDiagnostics(sanitized, packOnly, `pack "${installed.pack.id}" config`)) {
      notePackDiagnostic(installed.pack.id, detail);
    }
    return resolved;
  };

  const sessionDeps = (observe = captureHookObserver(scope.hooks)) => ({
    handoffPurge: {
      boards: scope.boards.exclusiveBoards,
      assertIdle: (id: string) => assertQuiescent(scope, id),
      async remove(sessions: ReadonlySet<string>, boards: ReturnType<typeof scope.boards.exclusiveBoards>) {
        for (const board of boards) {
          assertReady(cells);
          await scope.boards.removeExclusive(sessions, board);
        }
      },
    },
    lifecycle, purgeOrchestrationRecords: scope.purgeOrchestrationRecords, onPurge: (id: string) => {
      scope.knownSessions.delete(id);
      const releasedPack = sessionPacks.get(id);
      sessionPacks.delete(id);
      releaseSessionPackBinding({
        released: releasedPack,
        remaining: scope.activePackBindings(),
        characters,
      });
      scope.sessionDynamicTools.delete(id);
      scope.subagentLineage.delete(id);
      scope.subagentParents.delete(id);
    },
    assertMutable: () => assertReady(cells),
    isStopping: () => cells.stopping === true,
    // 清会话时数、撤它握着的资源：审阅从效果链上按来源读，撤销走资源仓（内存的、盘上的一起；已经不在的什么都不做）。
    reviewResourcesOf: (held: { readonly session: string; readonly runs: ReadonlySet<string> }) => effects.reviewsOf(held),
    purgeResources: async (ids: readonly string[], current: () => void) => {
      for (const id of ids) {
        current();
        await resources.revoke(mintRef("resource", id));
      }
    },
    canCarryInjection(sessionId: string, envelope: string) {
      const source = waitNoticeSource(scope.delivery, envelope);
      return !source || scope.boards.canDeliverWait(source, sessionId);
    },
    parkedCheck: (sessionId: string) => parkedRunCheck({ parked: parkedRuns, effects, boards: scope.boards, readClock: () => input.host.readClock(),
      unknownWrites: unknownWritesCheck(effects, scope.sessionTreeEdges) }, sessionId),
    sealable: (runId: string, seal: () => Promise<void>) => { runSeals.set(runId, seal); },
    acquireRunStart: (sessionId: string) => {
      assertSlotReady(scope.assembly, "model-protocol", "Starting a model run");
      return acquireSessionStart(recoveringSessions, startingSessions, liveRuns, sessionId, freed);
    },
    branchCompaction: (sessionId: string) => {
      const { session, context } = configWith(freezeSessionPackBinding(sessionPacks.get(sessionId)));
      const { maxSummaryBytes, maxOriginChars } = context.compaction;
      return { branchSummaryChars: session.branchSummaryChars,
        ...(maxSummaryBytes !== undefined && { maxSummaryBytes }), ...(maxOriginChars !== undefined && { maxOriginChars }) };
    },
    ...sessionLimits(runtimeConfig.session),
    // Single calls historically send once. An explicit policy or chain opts them into Runtime recovery.
    modelRetry: (hasFallback: boolean) => hasFallback || input.defaults?.retry
      ? { policy: scope.defaults.retry, random } : undefined,
    modelAnswers: input.modelAnswers,
    /*
     * 模型参数的默认档按**这条会话**冻住的配置算：装了包的会话拿包那
     * 一层，没装的拿 Runtime 那一份。显式给的盖它，合并在 Session 里做。
     */
    modelParamDefaults: (sessionId: string, protocol?: import("../../model/core/index.js").ModelProtocol) =>
      modelDefaultsFor(configWith(freezeSessionPackBinding(sessionPacks.get(sessionId))).model, selectAdapter, protocol),
    modelTimeoutMs: (sessionId: string) => configWith(freezeSessionPackBinding(sessionPacks.get(sessionId))).model.timeoutMs,
    /*
     * 生成分支摘要和压缩共用一个摘要器：两件事要的是同一样东西
     * ——「把一长段对话收成一小段」。分两个槽只会让装配的人挂两遍
     * 同一份实现，然后有一天只更新其中一份。
     */
    ...(compactorImpl === undefined ? {} : { summariseBranch: compactorImpl }),
    takenBack: async () => {
      const { wallTimeMs } = await input.host.readClock();
      return (names: readonly string[]) => names.some(name => sourceName.isResource(name) && namedSourceUsable(name, { resources, listing: () => undefined }, wallTimeMs) !== true);
    },
    host: input.host,
    assembled,
    store,
    selectAdapter,
    usage,
    /**
     * 事件账落不下去时报出来。**不吞**——吞了就等于「重启后回放不了，
     * 而没人知道为什么」。
     *
     * App 挂了 sink 就走 sink；没挂就落到 `unhandledLedgerFailures`，
     * 让它至少在这个 Runtime 上问得出来，而不是彻底消失。
     */
    onLedgerFailure: (runRef: ExactRef<"run">, error: unknown) => {
      const entry = pushLedgerFailure(ledgerFailures, {
        kind: "ledger-write-failed",
        detail: `run ${runRef.id}`,
        code:
          (error as { code?: string } | undefined)?.code ??
          "STORAGE_WRITE_FAILED",
      });
      // 审计挂了不改变业务结果，所以它自己抛也不能往上传。
      try {
        recordAudit(entry);
      } catch {
        // 落点坏了不是业务失败。上面那份账仍然记住了这件事。
      }
    },
    /**
     * 终态告诉 App。**引擎发**，App 只决定弹不弹。
     *
     * 从事件账最后那一条读收场：Run 自己的状态机不外露，而账上那一条
     * 正是它写的——两处各判一次的话，判据会有两份。
     */
    async onSessionTransition(session: string, event: "session-start" | "session-end") {
      if (event === "session-end") {
        for (const wait of scope.waits.list({ session, states: ["waiting"] })) {
          if (wait.scope.kind !== "session") continue;
          try {
            await scope.waits.cancel(wait.ref.id, await scope.clockMs());
          } catch (error) {
            if (isPrologueError(error) && error.code === "TASKBOARD_CONFLICT") continue;
            pushLedgerFailure(scope.ledgerFailures, {
              kind: "collaboration-attempt-failed",
              detail: `session-end wait cancel ${wait.ref.id}: ${redactPublicText((error as Error | undefined)?.message ?? "unknown reason")}`,
              ...(isPrologueError(error) ? { code: error.code } : {}),
            });
          }
        }
      }
      return observe({ event, origin: { session }, input: { session } });
    },
    onRunSettled: (settled: {
      readonly sessionRef: ExactRef<"session">;
      readonly runRef: ExactRef<"run">;
      readonly state: TerminalRunState;
      readonly events: readonly ModelEvent[];
    }) => {
      /*
       * 收场**由 Run 的状态机说**，不是从事件里再猜一遍。
       *
       * 猜的话判据就有两份，而只有那一份看得见状态转换。这张表因此
       * 这张表因此是**全的**：用 `switch` 而不是查表，是因为查表在
       * `noUncheckedIndexedAccess` 下要么多一个 `| undefined`、要么
       * 靠一次断言把它盖掉——两样都让「少一种 tsc 会说话」变成假的。
       *
       * Run 的 `tripped` 是护栏绊停，通知里报 `guardrail`。
       */
      const outcome = ((state: TerminalRunState): TerminalOutcome => {
        switch (state) {
          case "completed":
            return "completed";
          case "failed":
            return "failed";
          case "cancelled":
            return "cancelled";
          case "tripped":
            return "guardrail";
        }
      })(settled.state);
      const last = settled.events[settled.events.length - 1];
      // Shutdown closes the wait registry first; hydration honours the same committed stop on reopen.
      if (settled.state === "cancelled" && !cells.stopping) {
        void scope.cancelRunWaits(settled.sessionRef.id, settled.runRef.id).catch((error: unknown) =>
          pushLedgerFailure(ledgerFailures, { kind: "ledger-write-failed", detail: `could not close waits for stopped run ${settled.runRef.id}`,
            ...(isPrologueError(error) ? { code: error.code } : {}) }));
      }
      void notifier.settled({
        runRef: settled.runRef,
        sessionRef: settled.sessionRef,
        outcome,
        // **只带错误码，不带错误正文**——正文不该经通知这条路搬出去。
        ...(last?.type === "failed" ? { reason: last.error.code } : {}),
      });
      if (settled.state === "failed" && last?.type === "failed") {
        const origin = { session: settled.sessionRef.id, run: settled.runRef.id };
        return observe({ event: "session-stop-failed", origin, input: { ...origin, code: last.error.code } });
      }
    },
    bindAttachments: bindAttachmentsHere,
    assertBindable: (binding: ResourceBinding) =>
      resources.assertUsableAs(binding.ref, binding.as),
    track: (run: Run, origin: { readonly session: string; readonly startedAtMs: number; readonly canAct: () => boolean }) => {
      live.add(run);
      let detach: (() => void) | undefined;
      let terminal = false;
      // 每次终态（含取消那条路）收「只这一轮」：绑在它上的批准、它留下的等待与已批未派的；长期批准不动。
      const endThisRun = (): void => { effects.releaseRun(run.ref); scope.runPermissions?.release(run.ref.id); void effects.endRun(run.ref).catch((failure: unknown) => pushLedgerFailure(ledgerFailures, { kind: "pending-store-failed",
          detail: `run ${run.ref.id} ended but its open waits could not be closed`, ...(isPrologueError(failure) ? { code: failure.code } : {}) })); };
      detach = run.subscribe(event => {
        if (isTerminalEventType(event.type)) { terminal = true; live.delete(run); runSeals.delete(run.ref.id); endThisRun(); detach?.(); }
      });
      if (terminal) detach();
      if (isTerminalRunState(run.state)) {
        runSeals.delete(run.ref.id);
        endThisRun();
        return;
      }
      trackLive(liveRuns, run, origin, freed);
    },
    // id 走 Runtime 的随机源加一个进程内计数器：种子下可复现，
    // 同一个 Runtime 内不会撞。**不编码时间**——领域不直取系统时钟。
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
  });
  return {
    characters,
    ...memoryDomain,
    artifacts,
    selectSources,
    sourceDirectory,
    sources,
    collections,
    functions,
    functionEngine,
    configWith,
    sessionDeps,
  };
}

/** A session with no run going and none starting: what waited for it to be free is offered again (接续, 一会话一轮). */
function sessionFreed(startingSessions: ReadonlyMap<string, number>, liveRuns: ReadonlyMap<string, { readonly session: string }>,
  continuations: Pick<RuntimeScope["continuations"], "sessionIdle">): (session: string) => void {
  return (session) => {
    if (startingSessions.has(session) || [...liveRuns.values()].some((run) => run.session === session)) return;
    void continuations.sessionIdle(session).catch(() => undefined);
  };
}

/** A live run counts for its session until its terminal event; then the session may be free. */
function trackLive<T extends { readonly session: string }>(liveRuns: Map<string, T>, run: Run, origin: T, freed: (session: string) => void): void {
  liveRuns.set(run.ref.id, origin);
  const stop = run.subscribe((event) => {
    if (!isTerminalEventType(event.type)) return;
    liveRuns.delete(run.ref.id);
    stop();
    freed(origin.session);
  });
}

/**
 * Admission and release of the Session start reservation; recovery cannot take the same owner concurrently. A session runs
 * one round at a time (docs/slices/taskboard-collaboration.md, 接续): a start while another run of it is live or starting is
 * refused before anything is written, and the caller (a person's input first, a continuation after) tries again once it ends.
 */
function acquireSessionStart(recoveringSessions: ReadonlySet<string>, startingSessions: Map<string, number>,
  liveRuns: ReadonlyMap<string, { readonly session: string }>, sessionId: string, freed: (session: string) => void): () => void {
  if (recoveringSessions.has(sessionId)) throw createPrologueError("SESSION_RECOVERY_BUSY", "This session is being recovered.");
  if (startingSessions.has(sessionId) || [...liveRuns.values()].some((run) => run.session === sessionId)) {
    throw createPrologueError("SESSION_RUN_ACTIVE", "This session already has a run under way; a session runs one round at a time.");
  }
  startingSessions.set(sessionId, (startingSessions.get(sessionId) ?? 0) + 1);
  return () => {
    const count = (startingSessions.get(sessionId) ?? 1) - 1;
    if (count) startingSessions.set(sessionId, count); else startingSessions.delete(sessionId);
    freed(sessionId);
  };
}

/** Project the App configuration into the Session owner's existing bounded ports. */
function sessionLimits(config: ResolvedConfig["session"]) {
  return {
    entryLimits: { maxEntries: config.maxEntries, maxEntryBytes: config.maxEntryBytes },
    objectiveLimits: { maxChars: config.maxObjectiveChars, maxConditions: config.maxObjectiveConditions },
    inputLimits: {
      maxQueued: config.maxQueuedInputs,
      maxRecords: config.maxInputRecords,
      maxOriginalChars: config.maxInputOriginalChars,
    },
  };
}

/**
 * 包那一层里**只认 Runtime 层**的几项拿掉（113-7 R4-09 / AC-04）：
 * `tool.questionnaire`、`tool.askUserReferenceKinds`、`resource.publish` / `resource.parse`、
 * `orchestration.subagent.maxDepth` / `maxConcurrent`、`context.maxUntrustedChars` 都属于 Runtime 级治理上界，
 * 场景包不能覆盖——一律以 App / Runtime 为准并记开发期诊断（`resource.intake` 仍按 Session 生效）。
 */
function stripRuntimeOnlyFromPack(
  config: ModuleConfig | undefined,
  questionnaireLimits: QuestionnaireLimits,
): { readonly sanitized: ModuleConfig | undefined; readonly ignoredKeys: readonly string[] } {
  if (config === undefined) return { sanitized: undefined, ignoredKeys: [] };
  const ignoredKeys: string[] = [];
  let next: Record<string, unknown> = { ...config };

  if (config.model !== undefined) {
    const model = { ...config.model };
    for (const key of ["priceEstimator", "tokenBudget"] as const) {
      if (model[key] === undefined) continue;
      delete model[key];
      ignoredKeys.push(`model.${key}`);
    }
    next = { ...next, model };
  }

  if (config.tool !== undefined) {
    const toolCopy: Record<string, unknown> = { ...config.tool };
    if (config.tool.questionnaire !== undefined) {
      delete toolCopy.questionnaire;
      ignoredKeys.push("tool.questionnaire");
    }
    if (config.tool.askUserReferenceKinds !== undefined) {
      // 保留超界名单的显式核验，再剥离以免场景包覆盖 Runtime 的对象种类或静默启用 reference 题型。
      freezeReferenceKinds(
        config.tool.askUserReferenceKinds,
        (detail) => createPrologueError("RUNTIME_OPTIONS_INVALID", `tool.askUserReferenceKinds ${detail}`),
        questionnaireLimits,
      );
      delete toolCopy.askUserReferenceKinds;
      ignoredKeys.push("tool.askUserReferenceKinds");
    }
    next = { ...next, tool: toolCopy };
  }

  if (config.resource !== undefined) {
    const resourceCopy: Record<string, unknown> = { ...config.resource };
    let changed = false;
    if (config.resource.publish !== undefined) {
      delete resourceCopy.publish;
      ignoredKeys.push("resource.publish");
      changed = true;
    }
    if (config.resource.parse !== undefined) {
      delete resourceCopy.parse;
      ignoredKeys.push("resource.parse");
      changed = true;
    }
    if (changed) {
      next = { ...next, resource: resourceCopy };
    }
  }

  if (config.orchestration?.subagent !== undefined) {
    const subagentCopy: Record<string, unknown> = { ...config.orchestration.subagent };
    let changed = false;
    if (config.orchestration.subagent.maxDepth !== undefined) {
      delete subagentCopy.maxDepth;
      ignoredKeys.push("orchestration.subagent.maxDepth");
      changed = true;
    }
    if (config.orchestration.subagent.maxConcurrent !== undefined) {
      delete subagentCopy.maxConcurrent;
      ignoredKeys.push("orchestration.subagent.maxConcurrent");
      changed = true;
    }
    if (changed) {
      next = {
        ...next,
        orchestration: { ...config.orchestration, subagent: subagentCopy },
      };
    }
  }

  if (config.context?.maxUntrustedChars !== undefined) {
    const contextCopy: Record<string, unknown> = { ...config.context };
    delete contextCopy.maxUntrustedChars;
    ignoredKeys.push("context.maxUntrustedChars");
    next = { ...next, context: contextCopy };
  }

  return { sanitized: next as ModuleConfig, ignoredKeys };
}
