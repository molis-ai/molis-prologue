import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 一条记忆能被谁看见。
 *
 * **彼此隔离。** 会话范围的记忆不该在另一条会话里冒出来。
 */
export type MemoryScope = "user" | "app" | "character" | "session";

export interface MemoryInput {
  readonly scope: MemoryScope;
  /** 作用域内的归属者。`app` 范围下是应用身份，`session` 下是那条 Session。 */
  readonly owner: string;
  readonly text: string;
  /** 出处。**召回时要带着**——注入的东西必须说得出从哪来。 */
  readonly origin: string;
  readonly tags?: readonly string[];
}

export interface MemoryEntry {
  readonly ref: ExactRef<"memory">;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly version: number;
  /** 墓碑。**默认召回不见**，过保留窗口再物理清除。 */
  readonly tombstoned: boolean;
}

export interface RecallQuery {
  readonly scope: MemoryScope;
  readonly owner: string;
  /** 关键词。**没有向量后端时它必须仍然可用。** */
  readonly keywords?: readonly string[];
  readonly limit?: number;
}

export interface RecallHit {
  readonly entry: MemoryEntry;
  readonly score: number;
  /**
   * 用哪种方式命中的。
   *
   * **`keyword` 就是 `keyword`。** 没有向量后端时报成 `vector`
   * 等于假装已经向量化了。
   */
  readonly by: "keyword" | "vector";
}

export interface RecallResult {
  readonly hits: readonly RecallHit[];
  /** 这次召回**有没有真的用上向量**。没有就是没有。 */
  readonly vectorised: boolean;
}

/** 可选的向量后端。**不装就退关键词，而且回执要说出来。** */
export type VectorBackend = (query: RecallQuery, entries: readonly MemoryEntry[]) => readonly RecallHit[];

export interface MemoryStore {
  write(input: MemoryInput): MemoryEntry;
  get(ref: ExactRef<"memory">): MemoryEntry | undefined;
  list(query: { readonly scope: MemoryScope; readonly owner: string }): readonly MemoryEntry[];
  update(ref: ExactRef<"memory">, text: string): MemoryEntry;
  /** 先墓碑。**不是只在列表里藏起来**——召回也不再命中。 */
  remove(ref: ExactRef<"memory">): MemoryEntry;
  /** 过保留窗口之后物理清除。**按密钥作废。** */
  purge(ref: ExactRef<"memory">): void;
  recall(query: RecallQuery): RecallResult;
  /**
   * 把召回结果做成能进上下文的条目。
   *
   * **注入的是数据，不是系统指令。** 所以这里只产出文字和出处，
   * 由 Context 按不可信来源打标——这个模块不碰信任等级。
   */
  toContextItems(result: RecallResult, budgetChars: number): readonly {
    readonly text: string;
    readonly origin: string;
  }[];
  /** 热缓存现在有几条。**它不是第二份持久库。** */
  readonly cacheSize: number;
}

interface Held {
  entry: MemoryEntry;
}

export function createMemoryStore(input: {
  readonly newId: () => string;
  readonly vector?: VectorBackend;
}): MemoryStore {
  const held = new Map<string, Held>();
  /**
   * 热缓存。
   *
   * **持久变更就失效。** 删了持久条目而缓存还能返回旧值，是合同失败——
   * 所以每一次写、改、删都在这里显式清掉那一条。
   */
  const cache = new Map<string, RecallHit>();

  const keyed = (scope: MemoryScope, owner: string): string => `${scope}:${owner}`;

  const entriesFor = (scope: MemoryScope, owner: string): MemoryEntry[] =>
    [...held.values()]
      .map((entry) => entry.entry)
      .filter((entry) => entry.scope === scope && entry.owner === owner && !entry.tombstoned);

  const invalidate = (ref: ExactRef<"memory">): void => {
    cache.delete(ref.id);
  };

  const keywordRecall = (query: RecallQuery, entries: readonly MemoryEntry[]): RecallHit[] => {
    const needles = (query.keywords ?? []).map((word) => word.toLowerCase()).filter((word) => word.length > 0);
    const hits: RecallHit[] = [];
    for (const entry of entries) {
      const text = entry.text.toLowerCase();
      const matched = needles.length === 0 ? 1 : needles.filter((word) => text.includes(word)).length;
      if (needles.length > 0 && matched === 0) {
        continue;
      }
      hits.push({ entry, score: needles.length === 0 ? 0.5 : matched / needles.length, by: "keyword" });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits;
  };

  const store: MemoryStore = {
    get cacheSize() {
      return cache.size;
    },

    write(request): MemoryEntry {
      if (request.text.trim().length < 1) {
        throw createPrologueError("MEMORY_NOT_FOUND", "A memory entry needs text.");
      }
      if (request.origin.trim().length < 1) {
        // 出处缺了，召回之后就说不出这句话从哪来——那样的东西不该进上下文。
        throw createPrologueError(
          "MEMORY_NOT_FOUND",
          "A memory entry needs an origin; recalled text must be able to say where it came from.",
        );
      }
      const entry: MemoryEntry = {
        ref: mintRef("memory", input.newId()),
        scope: request.scope,
        owner: request.owner,
        text: request.text,
        origin: request.origin,
        tags: [...(request.tags ?? [])],
        version: 1,
        tombstoned: false,
      };
      held.set(entry.ref.id, { entry });
      // 新写的条目让同域的缓存作废：它可能本来就该命中。
      for (const [id, hit] of cache) {
        if (keyed(hit.entry.scope, hit.entry.owner) === keyed(entry.scope, entry.owner)) {
          cache.delete(id);
        }
      }
      return entry;
    },

    get(ref): MemoryEntry | undefined {
      const found = held.get(ref.id);
      // 墓碑对读者就是「没有」。
      return found === undefined || found.entry.tombstoned ? undefined : found.entry;
    },

    list(query): readonly MemoryEntry[] {
      return entriesFor(query.scope, query.owner);
    },

    update(ref, text): MemoryEntry {
      const found = held.get(ref.id);
      if (found === undefined || found.entry.tombstoned) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      found.entry = { ...found.entry, text, version: found.entry.version + 1 };
      // **改了就失效。** 缓存继续返回旧正文是合同失败。
      invalidate(ref);
      return found.entry;
    },

    remove(ref): MemoryEntry {
      const found = held.get(ref.id);
      if (found === undefined) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      found.entry = { ...found.entry, tombstoned: true, version: found.entry.version + 1 };
      // **删了就失效。** 这一条是这一块最要紧的：删除之后缓存里那条
      // 若还能命中，用户会看到自己删掉的东西被再次注入。
      invalidate(ref);
      return found.entry;
    },

    purge(ref): void {
      held.delete(ref.id);
      invalidate(ref);
    },

    recall(query): RecallResult {
      const entries = entriesFor(query.scope, query.owner);
      // 有向量后端就用，没有就退关键词——**而且回执如实说是哪一种**。
      const hits = input.vector !== undefined ? input.vector(query, entries) : keywordRecall(query, entries);
      const limited = hits.slice(0, query.limit ?? 10);
      for (const hit of limited) {
        // 刚用过的进工作集。
        cache.set(hit.entry.ref.id, hit);
      }
      return { hits: limited, vectorised: input.vector !== undefined };
    },

    toContextItems(result, budgetChars): readonly { text: string; origin: string }[] {
      const out: { text: string; origin: string }[] = [];
      let used = 0;
      for (const hit of result.hits) {
        if (used + hit.entry.text.length > budgetChars) {
          // 预算不够先裁。**裁掉 ≠ 删持久**——被裁掉的条目还在库里。
          break;
        }
        used += hit.entry.text.length;
        out.push({ text: hit.entry.text, origin: hit.entry.origin });
      }
      return out;
    },
  };

  return store;
}

/**
 * 提炼出来的候选。
 *
 * **默认关。** 打开之后也只是候选——**模型不能自己批准自己**，
 * 接受必须走同一个写入口。
 */
export interface MemoryCandidate {
  readonly ref: ExactRef<"memory-candidate">;
  readonly text: string;
  readonly origin: string;
  readonly suggestedScope: MemoryScope;
  readonly accepted: boolean;
}

export interface ExtractionInbox {
  /** 提炼是否打开。**默认关，此时本块调用次数为零。** */
  readonly enabled: boolean;
  /** 抽出候选。去重。关着的时候返回空且不做任何事。 */
  propose(input: {
    readonly text: string;
    readonly origin: string;
    readonly suggestedScope: MemoryScope;
  }): MemoryCandidate | undefined;
  list(): readonly MemoryCandidate[];
  /**
   * 人明确接受。
   *
   * **只委托同一个写入口。** 这个模块自己不写库——禁止第二条写入路径。
   */
  accept(ref: ExactRef<"memory-candidate">, owner: string): MemoryEntry;
  discard(ref: ExactRef<"memory-candidate">): void;
}

export function createExtractionInbox(input: {
  readonly store: MemoryStore;
  readonly newId: () => string;
  /** **默认关。** */
  readonly enabled?: boolean;
}): ExtractionInbox {
  const enabled = input.enabled === true;
  const candidates = new Map<string, MemoryCandidate>();
  const seen = new Set<string>();

  return {
    enabled,

    propose(request): MemoryCandidate | undefined {
      if (!enabled) {
        // **调用次数为零。** 关着就是什么也不做，不是「记下来不写」。
        return undefined;
      }
      const fingerprint = `${request.suggestedScope}:${request.text.trim()}`;
      if (seen.has(fingerprint)) {
        // 去重。同一句话反复出现不该变成一堆候选。
        return undefined;
      }
      seen.add(fingerprint);
      const candidate: MemoryCandidate = {
        ref: mintRef("memory-candidate", input.newId()),
        text: request.text,
        origin: request.origin,
        suggestedScope: request.suggestedScope,
        accepted: false,
      };
      candidates.set(candidate.ref.id, candidate);
      return candidate;
    },

    list(): readonly MemoryCandidate[] {
      return [...candidates.values()];
    },

    accept(ref, owner): MemoryEntry {
      const candidate = candidates.get(ref.id);
      if (candidate === undefined) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
      }
      if (candidate.accepted) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate was already accepted.");
      }
      // **走同一个写入口。** 这个模块没有别的写法。
      const entry = input.store.write({
        scope: candidate.suggestedScope,
        owner,
        text: candidate.text,
        origin: candidate.origin,
      });
      candidates.set(ref.id, { ...candidate, accepted: true });
      return entry;
    },

    discard(ref): void {
      // **未接受的候选不入库。** 丢弃就是它从来没进去过。
      candidates.delete(ref.id);
    },
  };
}
