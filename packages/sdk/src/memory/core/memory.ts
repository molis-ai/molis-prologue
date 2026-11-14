import { MemoryPurgePreview, type MemoryPurgePreviewInput, type MemoryPurgePreviewPage } from "./purge-preview.js";
import { MemoryAdoptionCleanup, type MemoryAdoptionCleanupInput, type MemoryAdoptionCleanupPage } from "./adoption-cleanup.js";
import { freezeMemoryRecaller } from "./recall-plugin.js";
import type { MemoryRecaller } from "./recaller.js";
import {
createPrologueError,
type ExactRef
} from "../../kernel/core/index.js";
import { MemoryMutations } from "./memory-mutations.js";
import { MemoryReads, type MemoryReadSnapshot } from "./memory-read.js";
import { MemoryRecords } from "./memory-storage.js";
import { MemoryDecisionReconciliation, type MemoryCandidateDecision, type MemoryDecisionProof } from "./memory-reconciliation.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import { MemoryManagement, type MemoryPageQuery, type MemoryPage, type MemoryPreviewInput,
  type MemoryBatchPreview, type MemoryBatchResult } from "./management.js";
import { MemoryAdoption, type MemoryAdoptionInput, type MemoryAdoptionPage } from "./adoption.js";
import { legacyMemoryRow } from "./legacy-memory.js";

import {
checkMemoryCancellation,
type MemoryChange,type MemoryEntry,type MemoryHistory,type MemoryInput,type MemoryMeta,type MemoryMutationOptions,type MemoryPurgeOptions,
type MemoryRestoreOptions,type MemoryRowStore,type MemoryScope
} from "./memory-record.js";
export {
appendMemoryRevision,assertMemoryMeta,assertMemoryMutation,checkMemoryCancellation,historyFromHeld,revisionFromEntry,
type MemoryApproval,type MemoryChange,type MemoryEntry,type MemoryHistory,type MemoryInput,type MemoryMeta,
type MemoryMutationOptions,type MemoryObjectRef,type MemoryPurgeOptions,type MemoryRestoreOptions,type MemoryRevision,type MemoryRowStore,type MemoryScope,type MemoryStoredRow,type StoredMemory,
type MemoryBusinessKey,type MemoryAppendInput,type MemoryKeyCreateInput,type MemoryKeyReplaceInput
} from "./memory-record.js";

import { CLOSED_MEMORY_ACCESS,createMemoryAccess,memoryAccessTarget,type MemoryAccess,type MemoryAccessRequest,type MemoryAccessTarget,type MemoryAuthority,type MemoryCallerContext,type MemorySessionState } from "./access.js";
import { compileMemoryPolicy,type MemoryPolicyConfig,type MemoryReadMode } from "./policy.js";

export interface MemoryReadOptions { readonly readMode?: MemoryReadMode }
export interface MemoryHistoryOptions {
  readonly scope?: MemoryScope;
  readonly owner?: string;
  readonly signal?: AbortSignal;
}
export type MemoryModelOrigin = "description" | "label";
export const DEFAULT_MEMORY_MODEL_ORIGIN: MemoryModelOrigin = "description";
/** One read of complete granted collections; scopes are de-duplicated and authorized together before returning. */
export interface MemoryListScopesInput extends MemoryReadOptions {
  readonly scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  readonly signal?: AbortSignal;
}
export interface MemoryStandaloneBinding {
  readonly appId: string; readonly context?: MemoryCallerContext; readonly authority?: MemoryAuthority;
  readonly policy?: MemoryPolicyConfig; readonly sessionState?: MemorySessionState;
}

import type { RecallHit, RecallQuery, RecallResult, MemoryContextSelection } from "./memory-recall.js";
export type { RecallHit, RecallQuery, RecallResult, MemoryRecallReference, MemoryRecallLimits, MemoryRecallFilter, MemoryRecallCost,
  MemoryContextSelection } from "./memory-recall.js";

export interface MemoryContextItem {
  /** Common policy ceiling for these selected entries; count final wrappers before use. */
  readonly budgetTokens?: number;
  readonly ref: ExactRef<"memory">;
  readonly version: number;
  readonly text: string;
  readonly origin: string;
}

/**
 * 从一段话切出召回关键词：英文、数字按词（三个字符起，小写），中日韩文字按相邻两字，单字的片段保留单字。
 * **确定性**：同一段话永远切出同一组词。
 */
export function memoryKeywords(text: string): readonly string[] {
  const latin = text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const cjk = [...text.matchAll(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/g)].flatMap((run) => {
    const chars = [...run[0]];
    return chars.length === 1 ? [chars[0]!] : chars.slice(0, -1).map((char, index) => char + chars[index + 1]!);
  });
  return Object.freeze([...new Set([...latin, ...cjk])].slice(0, 60));
}

/** 可选的向量后端。缺省策略使用关键词；显式 vector 未装配时不可用，不静默回退。 */
export type VectorBackend = (query: RecallQuery, entries: readonly MemoryEntry[]) => readonly RecallHit[];

export interface ScopePreview {
  readonly scope: MemoryScope;
  readonly owner: string;
  /** 范围内有几条。 */
  readonly count: number;
  /** 每条的身份和出处。**不给正文**——预览是给人扫一眼的。 */
  readonly entries: readonly {
    readonly ref: ExactRef<"memory">;
    readonly origin: string;
    readonly version: number;
  }[];
  /**
   * 这一份预览的指纹。**确认时要带回来**——范围里的东西在人看完之后
   * 又变了的话，那次确认批的就不是他看见的那一份。
   */
  readonly fingerprint: string;
}

export interface MemoryStore {
  page(query: MemoryPageQuery): Promise<MemoryPage>;
  preview(input: MemoryPreviewInput): Promise<MemoryBatchPreview>;
  mutateBatch(input: { readonly preview: MemoryBatchPreview; readonly signal?: AbortSignal }): Promise<MemoryBatchResult>;
  /**
   * 把落盘的那份读回来。**重启后先调它**，否则这张表只剩这个进程里
   * 发生过的。不给存储就是不落盘——那时它是个纯内存表。
   */
  hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void>;
  write(input: MemoryInput): Promise<MemoryEntry>;
  get(ref: ExactRef<"memory">, options?: MemoryReadOptions): Promise<MemoryEntry | undefined>;
  history(ref: ExactRef<"memory">, options?: MemoryHistoryOptions): Promise<MemoryHistory | undefined>;
  getMany(refs: readonly ExactRef<"memory">[], options?: MemoryReadOptions): Promise<readonly MemoryEntry[]>;
  list(query: { readonly scope: MemoryScope; readonly owner: string } & MemoryReadOptions): Promise<readonly MemoryEntry[]>;
  /** Read complete granted collections in one call; final authorization covers the whole returned set. */
  listScopes(input: MemoryListScopesInput): Promise<readonly MemoryEntry[]>;
  update(ref: ExactRef<"memory">, change: MemoryChange, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 恢复到保留窗口内的指定历史版本并推进领域版本；已裁剪版本明确报 MEMORY_REVISION_PRUNED。 */
  restore(ref: ExactRef<"memory">, options: MemoryRestoreOptions): Promise<MemoryEntry>;
  /** 换掉结构化信息，同样推进领域版本。 */
  setMeta(ref: ExactRef<"memory">, meta: MemoryMeta, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 暂停：还在，不召回。 */
  pause(ref: ExactRef<"memory">, reason: string, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 显式停用；只有 resume 可以重新启用，编辑和改类不改变停用状态。 */
  disable(ref: ExactRef<"memory">, reason: string, options: MemoryMutationOptions): Promise<MemoryEntry>;
  resume(ref: ExactRef<"memory">, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** Explicitly renew an expired formal entry without changing its raw state or identity. */
  renew(ref: ExactRef<"memory">, expiresAtMs: number, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 先墓碑。**不是只在列表里藏起来**——召回也不再命中。 */
  remove(ref: ExactRef<"memory">, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 过保留窗口之后物理清除。**按密钥作废。** */
  purge(ref: ExactRef<"memory">, options: MemoryPurgeOptions): Promise<void>;
  recall(query: RecallQuery): Promise<RecallResult>;
  /**
   * 把召回结果做成能进上下文的条目。
   *
   * **注入的是数据，不是系统指令。** 所以这里只产出文字和出处，
   * 由 Context 按不可信来源打标——这个模块不碰信任等级。
   */
  toContextItems(result: MemoryContextSelection, budgetChars: number): Promise<readonly MemoryContextItem[]>;
  /**
   * 按范围删除，第一步：**先看见**。
   *
   * 不预览就删的话，人点下去那一刻不知道自己删掉的是三条还是三千条。
   */
  previewScope(query: { readonly scope: MemoryScope; readonly owner: string }): Promise<ScopePreview>;
  /**
   * 按范围删除，第二步：**照着刚才那一份确认**。
   *
   * 指纹对不上就拒绝——中间又写进来几条的话，那次确认批的不是他
   * 看见的那一份。每条按其预览版本提交；中途失败不回滚已提交项。
   */
  removeScope(input: {
    readonly scope: MemoryScope;
    readonly owner: string;
    readonly fingerprint: string;
    readonly operationId: string;
    readonly signal?: AbortSignal;
  }): Promise<readonly ExactRef<"memory">[]>;
}

export interface MemoryStoreOwner {
  /** Canonical replacement identity for proposal authorization, without exposing its body. */
  candidateRequest(target: MemoryAccessTarget, replacement?: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number }): Promise<MemoryAccessRequest>;
  adoptStorage(input: MemoryAdoptionInput, access: MemoryAccess): Promise<MemoryAdoptionPage>;
  previewPurge(input: MemoryPurgePreviewInput, access: MemoryAccess): Promise<MemoryPurgePreviewPage>;
  previewAdoptionCleanup(input: MemoryAdoptionCleanupInput, access: MemoryAccess): Promise<MemoryAdoptionCleanupPage>;
  reconcileCandidate(input: MemoryCandidateDecision, options: MemoryMutationOptions, access: MemoryAccess, candidate: MemoryAccessRequest): Promise<MemoryDecisionProof>;
  /** Synchronous final fence over this owner's already-observed canonical versions. */
  assertCurrent(entries: readonly { readonly id: string; readonly version: number }[]): void;
  checkReads(access: MemoryAccess, entries: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[]): Promise<() => void>;
  captureReads(entries: Parameters<MemoryStoreOwner["checkReads"]>[1]): readonly MemoryReadSnapshot[];
  refreshReads(access: MemoryAccess, snapshots: readonly MemoryReadSnapshot[], signal?: AbortSignal): Promise<readonly MemoryReadSnapshot[]>;
  contextItems(access: MemoryAccess, entries: Parameters<MemoryStoreOwner["checkReads"]>[1], budgetChars: number): Promise<readonly MemoryContextItem[]>;
  checkWrite(input: MemoryInput, access: MemoryAccess, action: "accept" | "promote", creationId?: string): Promise<void>;
  checkUpdate(ref: ExactRef<"memory">, change: MemoryChange, options: MemoryMutationOptions, access: MemoryAccess, action: "accept" | "promote"): Promise<void>;
  checkCandidateEntry(entry: MemoryEntry, access: MemoryAccess, candidate: MemoryAccessRequest): Promise<void>;
  bind(access?: MemoryAccess, action?: "accept" | "promote", candidate?: { readonly beforeNewCommit: (request: MemoryAccessRequest, transition: { readonly before?: MemoryEntry; readonly after: MemoryEntry }) => Promise<void | (() => void)>; readonly creationId?: string }): MemoryStore;
}

export interface MemoryStoreInput {
  readonly newId: () => string;
  /**
   * 墙钟（毫秒），走 Runtime 的 Port。时间戳用它，最近一次读到的也用来判到期。
   * 不给就不记时刻（记 0）——**这一册不直取系统时钟**。
   */
  readonly now?: () => Promise<number>;
  /** Monotonic Host clock for bounded retrieval deadlines. */
  readonly monotonicNow?: () => Promise<number>;
  readonly vector?: VectorBackend;
  readonly recaller?: MemoryRecaller;
  /** 落盘。**不给就是不落盘**——那时它是个纯内存表，和以前一样。 */
  readonly store?: MemoryRowStore;
}

export function createMemoryStore(input: MemoryStoreInput & { readonly binding?: MemoryStandaloneBinding }): MemoryStore {
  const binding = input.binding;
  const policy = binding?.policy === undefined ? undefined : compileMemoryPolicy(binding.policy, {
    appId: binding.appId, recallAlgorithms: ["keyword", ...(input.vector === undefined ? [] : ["vector"]), ...(input.recaller === undefined ? [] : [input.recaller.algorithm])], enforcedBudgets: ["maxItems", "maxChars", "maxScanned", "maxCandidates", "timeoutMs"],
  });
  const { policy: _policy, ...identity } = binding ?? {};
  const access = binding === undefined ? CLOSED_MEMORY_ACCESS : createMemoryAccess({ ...identity, appId: binding.appId,
    ...(policy === undefined ? {} : { policy }), now: input.now ?? (async () => 0) });
  return createMemoryStoreOwner(input).bind(access);
}

export function createMemoryStoreOwner(input: MemoryStoreInput): MemoryStoreOwner {
  const recaller = freezeMemoryRecaller(input.recaller);
  const records = new MemoryRecords({ ...input, ...(recaller === undefined ? {} : { recaller }) });
  return {
    candidateRequest: async (target, replacement) => {
      if (replacement === undefined) return { action: "propose", target };
      const { held } = await records.readScoped(replacement.ref, target);
      if (held === undefined || held.entry.tombstoned || held.entry.version !== replacement.expectedVersion) {
        throw createPrologueError("STORAGE_CONFLICT", "That replacement memory changed before its candidate was authorized.");
      }
      const before = memoryAccessTarget(held.entry);
      return { action: "propose", target: { ...target, ...(before.key === undefined ? {} : { key: before.key }) }, before };
    },
    previewPurge: (request, access) => new MemoryPurgePreview(input.store, access, legacyMemoryRow).run(request, records.enqueueCreation),
    previewAdoptionCleanup: (request, access) => new MemoryAdoptionCleanup(input.store, access, legacyMemoryRow).run(request, records.enqueueCreation),
    adoptStorage: (request, access) => new MemoryAdoption(input.store, access, legacyMemoryRow).run(request, records.enqueueCreation),
    reconcileCandidate: (request, options, access, candidate) => new MemoryDecisionReconciliation(records, access).reconcile(request, options, candidate),
    assertCurrent: records.assertCurrent,
    checkReads: (access, entries) => new MemoryReads(records, access).checkReads(entries),
    captureReads: (entries) => new MemoryReads(records, CLOSED_MEMORY_ACCESS).captureReads(entries),
    refreshReads: (access, snapshots, signal) => new MemoryReads(records, access).refreshReads(snapshots, signal),
    contextItems: (access, entries, budgetChars) => new MemoryReads(records, access).contextItems(entries, budgetChars),
    checkCandidateEntry: async (entry, access, candidate) => {
      const current = await records.reread(entry.ref);
      if (current === undefined || current.entry.version !== entry.version || current.entry.tombstoned) {
        throw createPrologueError("STORAGE_CONFLICT", "That promoted memory changed before its history was reconciled.");
      }
      await access.checkCandidateCommitted({ action: "promote", target: memoryAccessTarget(current.entry),
        ...(current.entry.key === undefined ? {} : { writeMode: "replace" }) }, candidate);
      records.assertCurrent([{ id: current.entry.ref.id, version: current.entry.version }]);
    },
    checkWrite: (request, access, action, creationId) => new MemoryMutations(records, access, action, creationId === undefined ? undefined : { creationId, beforeNewCommit: async () => undefined }).checkWrite(request),
    checkUpdate: (ref, change, options, access, action) => new MemoryMutations(records, access, action).checkUpdate(ref, change, options),
    bind(access = CLOSED_MEMORY_ACCESS, action, candidate): MemoryStore {
    const reads = new MemoryReads(records, access);
    const writes = new MemoryMutations(records, access, action ?? "save", candidate);
    const management = new MemoryManagement(records, access, writes);
    const store: MemoryStore = {
      page: async (query) => management.page(query),
      preview: async (request) => management.preview(request),
      mutateBatch: async (request) => management.mutateBatch(request),
      async hydrate(scopes) { access.assertAvailable(); await records.hydrate(scopes); },
      write: async (request) => writes.write(request),
      get: async (ref, options) => reads.get(ref, options),
      history: async (ref, options) => reads.history(ref, options),
      getMany: async (refs, options) => reads.getMany(refs, options),
      list: async (query) => reads.list(query),
      listScopes: async (query) => reads.listScopes(query),
      update: async (ref, change, options) => writes.enqueue(ref, { kind: "update", change }, options),
      restore: async (ref, options) => {
        const fixed = snapshotMemoryContent(options, access.contentLimits, { signal: true });
        return writes.enqueue(ref, {
          kind: "restore",
          version: fixed?.version as number,
          ...(fixed?.note === undefined ? {} : { note: fixed.note }),
        }, fixed);
      },
      setMeta: async (ref, meta, options) => writes.enqueue(ref, { kind: "setMeta", meta }, options),
      pause: async (ref, reason, options) => writes.enqueue(ref, { kind: "pause", reason }, options),
      disable: async (ref, reason, options) => writes.enqueue(ref, { kind: "disable", reason }, options),
      resume: async (ref, options) => writes.enqueue(ref, { kind: "resume" }, options),
      renew: async (ref, expiresAtMs, options) => writes.enqueue(ref, { kind: "renew", expiresAtMs }, options),
      remove: async (ref, options) => writes.enqueue(ref, { kind: "remove" }, options),
      purge: async (ref, options) => writes.purge(ref, options),
      previewScope: async (query) => reads.previewScope(query),
      recall: async (query) => reads.recall(query),
      toContextItems: async (result, budget) => reads.toContextItems(result, budget),
    async removeScope(request): Promise<readonly ExactRef<"memory">[]> {
      const { scope, owner, fingerprint, operationId, signal } = snapshotMemoryContent(
        memoryDataFields(request, access.contentLimits.maxContentNodes), access.contentLimits, { signal: true },
      );
      if (typeof operationId !== "string" || !operationId.trim()) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A scope removal needs an operation ID.");
      checkMemoryCancellation(signal);
      const preview = await store.previewScope({ scope, owner });
      if (preview.fingerprint !== fingerprint) {
        /*
         * **范围变了就拒绝。**
         *
         * 中间又写进来几条的话，那次确认批的不是他看见的那一份——而
         * 这一步删的是一整批，看错一次的代价比一条大得多。
         */
        throw createPrologueError(
          "MEMORY_SCOPE_CHANGED",
          "That scope changed since it was previewed; nothing was removed. Preview it again.",
        );
      }
      // 固定预览中的每条版本；中途失败保留已提交的删除，不宣称整批原子。
      const removed: ExactRef<"memory">[] = [];
      for (const one of preview.entries) {
        removed.push((await store.remove(one.ref, { expectedVersion: one.version, operationId: `${operationId}:${one.ref.id}`, ...(signal === undefined ? {} : { signal }) })).ref);
      }
      return Object.freeze(removed);
    },
    };
    return store;
  } };
}

export type { MemoryPromotionLatch } from "./promotion.js";
