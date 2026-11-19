import type { MemoryPurgeCoverageInput } from "../../memory/core/index.js";
import { assertReady } from "./runtime-support.js";
import { assembleMemoryOwners } from "../../memory/core/index.js";
/**
 * **领域注册表：角色、记忆、资产、资料来源、函数引擎，以及 Session 层的依赖包。**
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { createArtifactRegistry, type StoredArtifact } from "../../artifact/core/index.js";
import { createCharacterRegistry } from "../../character/core/index.js";
import type { TerminalOutcome } from "../../delivery/core/index.js";
import {
  type MemoryAdoptionInput,
  type MemoryAdoptionCleanupInput,
  type MemoryPurgePreviewInput,
  type MemoryAdoptionVerificationInput,
  createMemoryAccess,
  compileMemoryPolicy,
  freezeMemoryRecaller,
  freezeMemoryPromotion,
  type MemoryRecaller,
  type MemoryExtractor,
  type MemoryCallerContext,
  type MemoryPolicyConfig,
} from "../../memory/core/index.js";
import { createSourceRegistry } from "../../source/core/index.js";
import { freezeSessionPackBinding } from "../../scenario-pack/core/index.js";
import type { AuditEntry } from "../../observability/core/index.js";
import { mintRef, createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { assertCapability, createRegistryStore, slotImpl } from "../../runtime/core/index.js";
import { resolveModuleConfig, type ModuleConfig, type ResolvedConfig } from "./config.js";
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
import { createFunctionRegistry, createFunctionEngine, isFunctionAttempt, type FunctionAttempt } from "../../function/core/index.js";
import { decodeMetadata, encodeMetadata } from "../../host/core/index.js";
import { parkedRunCheck } from "../../orchestration/core/index.js";

/** Paginate every non-tombstoned function attempt so recovery never drops records past page 1. */
async function loadAllFunctionAttempts(store: RuntimeScope["store"]): Promise<readonly FunctionAttempt[]> {
  const out: FunctionAttempt[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await store.list(cursor === undefined ? { kind: "function-attempt" } : { kind: "function-attempt", cursor });
    for (const one of page.records) {
      if (!one.tombstoned) out.push(decodeMetadata(one, isFunctionAttempt, "function attempt"));
    }
    if (page.cursor === undefined) break;
    if (seenCursors.has(page.cursor)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Function attempt pagination cursor did not advance.");
    }
    seenCursors.add(page.cursor);
    cursor = page.cursor;
  }
  return out;
}

/** Bind all Memory views to the same owners; identity and Session state remain Runtime-owned. */
type MemoryDomainScope = Pick<RuntimeScope, "input" | "identity" | "runtimeConfig" | "domainId" | "store" | "runtime" | "assembly" | "cells" | "report">;
function assembleMemory(scope: MemoryDomainScope, lifecycle: ReturnType<typeof createSessionLifecycle>) {
  const { input, identity, runtimeConfig, domainId, store } = scope;
  if (runtimeConfig.memory.extraction) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Assistant-reply extraction is unavailable; use source-bound persistent candidates.");
  }
  const promotion = freezeMemoryPromotion(input.memoryPromotion);
  const now = async () => (await input.host.readClock()).wallTimeMs;
  const recaller = freezeMemoryRecaller(slotImpl<MemoryRecaller>(scope.assembly, input.slots, "memory-recaller"));
  const suppliedExtractor = slotImpl<MemoryExtractor>(scope.assembly, input.slots, "memory-extractor");
  if (suppliedExtractor !== undefined && typeof suppliedExtractor.extract !== "function") {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A memory extractor needs an extraction implementation.");
  }
  const extractor = suppliedExtractor === undefined ? undefined : Object.freeze({ extract: suppliedExtractor.extract.bind(suppliedExtractor) });
  const { memoryOwner, candidateOwner, verifyAdoption, verifyPurgeCoverage } = assembleMemoryOwners({ appId: identity.app.appId, store, memory: {
    ...(recaller === undefined ? {} : { recaller }),
    newId: domainId, now, monotonicNow: async () => (await input.host.readClock()).monotonicMs,
    ...(input.vectorRecall === undefined ? {} : { vector: input.vectorRecall }),
  }, candidates: {
    now,
    monotonicNow: async () => (await input.host.readClock()).monotonicMs,
    ...(extractor === undefined ? {} : { extractor }),
    ...(promotion === undefined ? {} : { promotion }),
    ...(input.memorySources === undefined ? {} : { sources: input.memorySources }),
  } });
  const bind = (context: MemoryCallerContext | undefined, config: typeof runtimeConfig.memory) => {
    const { extraction, modelOrigin: _modelOrigin, maxRevisionsPerEntry, ...policyConfig } = config;
    if (extraction) throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Legacy memory extraction is unavailable.");
    if (policyConfig.taxonomy === undefined && (policyConfig.version !== undefined || policyConfig.matrix !== undefined
      || policyConfig.budgets !== undefined || policyConfig.limits !== undefined || policyConfig.keyDomains !== undefined || policyConfig.formation !== undefined
      || (policyConfig.preset !== undefined && !["manual", "off"].includes(policyConfig.preset)))) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Memory policy needs an App taxonomy and versioned matrix.");
    }
    const policy = policyConfig.taxonomy === undefined ? undefined : compileMemoryPolicy({
      ...(policyConfig as MemoryPolicyConfig),
      limits: { maxRevisionsPerEntry, ...policyConfig.limits },
    }, {
      appId: identity.app.appId, extractorAvailable: extractor !== undefined,
      promotionAvailable: promotion !== undefined, undoAvailable: promotion !== undefined,
      recallAlgorithms: ["keyword", ...(input.vectorRecall === undefined ? [] : ["vector"]), ...(recaller === undefined ? [] : [recaller.algorithm])],
      enforcedBudgets: ["budgetTokens", "maxItems", "maxChars", "maxScanned", "maxCandidates", "timeoutMs"],
    });
    const access = createMemoryAccess({
      appId: identity.app.appId, now, maxRevisionsPerEntry,
      ...(context === undefined ? {} : { context }),
      ...(input.memoryAuthority === undefined ? {} : { authority: input.memoryAuthority }),
      ...(policy === undefined ? {} : { policy }),
      captureSession: lifecycle.capture,
      sessionState: (ref) => {
        assertReady(scope.cells.state);
        assertCapability(scope.report, "storage", "Reading a persisted session state");
        return readSessionState(store, ref);
      },
    });
    return Object.freeze({ memory: memoryOwner.bind(access), candidates: candidateOwner.bind(access), access });
  };
  const { memory, candidates: memoryCandidates } = bind(input.memoryAuthority?.defaultContext, runtimeConfig.memory);
  const bindMemory = (context: MemoryCallerContext) => {
    const { memory, candidates, access } = bind(context, runtimeConfig.memory);
    return Object.freeze({ memory, candidates,
      adoptStorage: (request: MemoryAdoptionInput) => request !== null && typeof request === "object"
        && Object.getOwnPropertyDescriptor(request, "kind")?.value === "memory"
        ? memoryOwner.adoptStorage(request, access) : candidateOwner.adoptStorage(request, access),
      previewPurge: (request: MemoryPurgePreviewInput) => request !== null && typeof request === "object"
        && Object.getOwnPropertyDescriptor(request, "kind")?.value === "memory"
        ? memoryOwner.previewPurge(request, access) : candidateOwner.previewPurge(request, access),
      previewAdoptionCleanup: (request: MemoryAdoptionCleanupInput) => request !== null && typeof request === "object"
        && Object.getOwnPropertyDescriptor(request, "kind")?.value === "memory"
        ? memoryOwner.previewAdoptionCleanup(request, access) : candidateOwner.previewAdoptionCleanup(request, access),
      verifyPurgeCoverage: (request: MemoryPurgeCoverageInput) => verifyPurgeCoverage(request, access),
      verifyAdoption: (request: MemoryAdoptionVerificationInput) => verifyAdoption(request, access),
    });
  };
  const bindRunMemory = (context: MemoryCallerContext, config: typeof runtimeConfig.memory) => {
    const { memory, access } = bind(context, config);
    return Object.freeze({ memory,
      checkReads: (entries: Parameters<typeof memoryOwner.checkReads>[1]) => memoryOwner.checkReads(access, entries),
      captureReads: memoryOwner.captureReads,
      refreshReads: (snapshots: Parameters<typeof memoryOwner.refreshReads>[1], signal?: AbortSignal) => memoryOwner.refreshReads(access, snapshots, signal),
      contextItems: (entries: Parameters<typeof memoryOwner.contextItems>[1], budgetChars: number) => memoryOwner.contextItems(access, entries, budgetChars),
    });
  };
  return { memory, memoryCandidates, bindMemory, bindRunMemory, assertMemoryVersions: memoryOwner.assertCurrent };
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
    | "assembled" | "sessionLifecycle" | "purgeSessionWaits"
    | "bindAttachmentsHere"
    | "cells"
    | "compactorImpl"
    | "effects"
    | "ledgerFailures"
    | "continuations"
    | "live"
    | "liveRuns"
    | "notifier"
    | "random"
    | "recordAudit"
    | "recoveringSessions"
    | "parkedRuns"
    | "boards"
    | "runSeals"
    | "resources"
    | "selectAdapter"
    | "sessionPacks"
    | "startingSessions"
    | "usage"
  > & MemoryDomainScope,
): Pick<
  RuntimeScope,
  | "characters"
  | "memory"
  | "bindMemory"
  | "bindRunMemory"
  | "assertMemoryVersions"
  | "memoryCandidates"
  | "artifacts"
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
    // 资产登记表落盘。**存法和上面几张表同一份合同。**
    store: createRegistryStore<StoredArtifact>({ store, kind: "artifacts" }),
  });
  const sources = createSourceRegistry();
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
    /**
     * 尝试账落盘。**崩溃之后要问得出「准备没准备、派出没派出」**——
     * 只记「成功了没有」的话，崩在派出和回执之间的那一次看起来像
     * 从没发生过，而它可能已经花了钱。
     */
    attempts: {
      load: () => loadAllFunctionAttempts(store),
      async save(attempt) {
        const held = await store.get({
          kind: "function-attempt",
          id: attempt.idempotencyKey,
        });
        await store.commit({
          kind: "function-attempt",
          id: attempt.idempotencyKey,
          expectedVersion: held?.version ?? 0,
          metadata: encodeMetadata(attempt),
        });
      },
    },
    now: async () => (await scope.runtime.readClock()).wallTimeMs,
    call: async (call) => {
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
  const configWith = (installed: ReturnType<typeof freezeSessionPackBinding>) =>
    installed === undefined
      ? runtimeConfig
      : resolveModuleConfig(installed.pack.config as unknown as ModuleConfig, input.config);

  const sessionDeps = () => ({
    lifecycle, purgeSessionWaits: scope.purgeSessionWaits,
    assertMutable: () => assertReady(cells.state),
    parkedCheck: (sessionId: string) => parkedRunCheck({ parked: parkedRuns, effects, boards: scope.boards, readClock: () => input.host.readClock() }, sessionId),
    sealable: (runId: string, seal: () => Promise<void>) => { runSeals.set(runId, seal); },
    acquireRunStart: (sessionId: string) => acquireSessionStart(recoveringSessions, startingSessions, liveRuns, sessionId, freed),
    ...sessionLimits(runtimeConfig.session),
    /*
     * 模型参数的默认档按**这条会话**冻住的配置算：装了包的会话拿包那
     * 一层，没装的拿 Runtime 那一份。显式给的盖它，合并在 Session 里做。
     */
    modelParamDefaults: (sessionId: string) => ({
      reasoningEffort: configWith(freezeSessionPackBinding(sessionPacks.get(sessionId))).model
        .reasoningEffort,
    }),
    /*
     * 生成分支摘要和压缩共用一个摘要器：两件事要的是同一样东西
     * ——「把一长段对话收成一小段」。分两个槽只会让装配的人挂两遍
     * 同一份实现，然后有一天只更新其中一份。
     */
    ...(compactorImpl === undefined ? {} : { summariseBranch: compactorImpl }),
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
      const entry: AuditEntry = {
        kind: "ledger-write-failed",
        seq: 0,
        detail: `run ${runRef.id}`,
        code:
          (error as { code?: string } | undefined)?.code ??
          "STORAGE_WRITE_FAILED",
      };
      ledgerFailures.push(entry);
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
       * **`tripped` 是护栏绊停，不是熔断。** 熔断发的是
       * `circuit-tripped`：这一跑到终态，会话留着，人给新指示之后另起 Run。
       * 通知里熔断是 `tripped`，绊停是 `guardrail`，不能混。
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
          case "circuit-tripped":
            return "tripped";
        }
      })(settled.state);
      const last = settled.events[settled.events.length - 1];
      void notifier.settled({
        runRef: settled.runRef,
        sessionRef: settled.sessionRef,
        outcome,
        // **只带错误码，不带错误正文**——正文不该经通知这条路搬出去。
        ...(last?.type === "failed" ? { reason: last.error.code } : {}),
      });
    },
    bindAttachments: bindAttachmentsHere,
    assertBindable: (binding: ResourceBinding) =>
      resources.assertUsableAs(binding.ref, binding.as),
    track: (run: Run, origin: { readonly session: string; readonly startedAtMs: number }) => {
      live.add(run);
      let detach: (() => void) | undefined;
      let terminal = false;
      /*
       * **这一轮到终态，绑在它上面的「这一轮都准」跟着扔掉。** 每次终态（完成、失败、取消、熔断）
       * 都从这里过一遍——接在循环的正常出口上会漏掉取消那条路。那几条本来就只认这一轮的提案，
       * 这一下管的是「说扔就真扔了」，以及之后再也绑不上。
       */
      detach = run.subscribe(event => {
        if (isTerminalEventType(event.type)) { terminal = true; live.delete(run); runSeals.delete(run.ref.id); effects.releaseRun(run.ref); detach?.(); }
      });
      if (terminal) detach();
      if (isTerminalRunState(run.state)) {
        runSeals.delete(run.ref.id);
        effects.releaseRun(run.ref);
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
    branchSummaryChars: config.branchSummaryChars,
    entryLimits: { maxEntries: config.maxEntries, maxEntryBytes: config.maxEntryBytes },
    inputLimits: {
      maxQueued: config.maxQueuedInputs,
      maxRecords: config.maxInputRecords,
      maxOriginalChars: config.maxInputOriginalChars,
    },
  };
}
