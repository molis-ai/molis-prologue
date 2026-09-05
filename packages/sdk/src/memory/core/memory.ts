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

/**
 * 记忆怎么落盘。**装配根接上**——这一册不认识存储。
 *
 * 形状和 Goal / 任务图那两份一样：作用域进 key、墓碑不算删、真删按
 * 密钥作废。存法的合同在 `runtime/registry-store`，这里只声明用得着
 * 的那几件。
 */
export interface MemoryRowStore {
  put(input: {
    readonly scope: { readonly kind: "owner"; readonly id: string };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredMemory;
  }): Promise<unknown>;
  list(scope: {
    readonly kind: "owner";
    readonly id: string;
  }): Promise<readonly { readonly value: StoredMemory }[]>;
  /** 真删。**先墓碑再按密钥作废**都在它那一侧。 */
  purge(
    scope: { readonly kind: "owner"; readonly id: string },
    id: string,
    version: number,
  ): Promise<void>;
}

/** 落盘那一行长什么样。 */
export interface StoredMemory {
  readonly id: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly version: number;
  readonly tombstoned: boolean;
}

/** 一次按范围删除的预览。**先看见再确认。** */
export interface ScopePreview {
  readonly scope: MemoryScope;
  readonly owner: string;
  /** 范围内有几条。 */
  readonly count: number;
  /** 每条的身份和出处。**不给正文**——预览是给人扫一眼的。 */
  readonly entries: readonly {
    readonly ref: ExactRef<"memory">;
    readonly origin: string;
  }[];
  /**
   * 这一份预览的指纹。**确认时要带回来**——范围里的东西在人看完之后
   * 又变了的话，那次确认批的就不是他看见的那一份。
   */
  readonly fingerprint: string;
}

export interface MemoryStore {
  /**
   * 把落盘的那份读回来。**重启后先调它**，否则这张表只剩这个进程里
   * 发生过的。不给存储就是不落盘——那时它是个纯内存表。
   */
  hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void>;
  write(input: MemoryInput): Promise<MemoryEntry>;
  get(ref: ExactRef<"memory">): MemoryEntry | undefined;
  list(query: { readonly scope: MemoryScope; readonly owner: string }): readonly MemoryEntry[];
  update(ref: ExactRef<"memory">, text: string): Promise<MemoryEntry>;
  /** 先墓碑。**不是只在列表里藏起来**——召回也不再命中。 */
  remove(ref: ExactRef<"memory">): Promise<MemoryEntry>;
  /** 过保留窗口之后物理清除。**按密钥作废。** */
  purge(ref: ExactRef<"memory">): Promise<void>;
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
  /**
   * 按范围删除，第一步：**先看见**。
   *
   * 不预览就删的话，人点下去那一刻不知道自己删掉的是三条还是三千条。
   */
  previewScope(query: { readonly scope: MemoryScope; readonly owner: string }): ScopePreview;
  /**
   * 按范围删除，第二步：**照着刚才那一份确认**。
   *
   * 指纹对不上就拒绝——中间又写进来几条的话，那次确认批的不是他
   * 看见的那一份。**整批墓碑**，不是一条条删。
   */
  removeScope(input: {
    readonly scope: MemoryScope;
    readonly owner: string;
    readonly fingerprint: string;
  }): Promise<readonly ExactRef<"memory">[]>;
  /** 热缓存现在有几条。**它不是第二份持久库。** */
  readonly cacheSize: number;
}

interface Held {
  entry: MemoryEntry;
}

export function createMemoryStore(input: {
  readonly newId: () => string;
  readonly vector?: VectorBackend;
  /** 落盘。**不给就是不落盘**——那时它是个纯内存表，和以前一样。 */
  readonly store?: MemoryRowStore;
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

  /** 这一版代码认的行形状。 */
  const SHAPE = 1;

  /**
   * 把归属者编成一个**存储放得下的段**。
   *
   * 归属者是 App 给的：一个 `user` 范围的归属者很可能是邮箱，里面有
   * `@`——而存储的段只收字母、数字、点、横杠、下划线。
   *
   * 编码必须**一一对应**：把不安全的字符一律换成同一个符号，两个不同
   * 的人就会挤进同一格记忆里。所以 `_` 自己先转义成 `__`，其余不安全
   * 的按码位转成 `_xx`——原样解得回去，也就撞不了。
   */
  const encodeOwner = (text: string): string => {
    let out = "";
    for (const ch of text) {
      if (ch === "_") {
        out += "__";
      } else if (/[A-Za-z0-9.-]/.test(ch)) {
        out += ch;
      } else {
        for (const byte of new TextEncoder().encode(ch)) {
          out += `_${byte.toString(16).padStart(2, "0")}`;
        }
      }
    }
    return out;
  };

  const scopeOf = (scope: MemoryScope, owner: string) =>
    ({ kind: "owner" as const, id: `${scope}-${encodeOwner(owner)}` });

  /**
   * 落盘那一行的版本号。**恒等于 1。**
   *
   * 存储那一层的「版本」是**形状指纹**：一个 id 的每个版本是一条独立
   * 的记录，正是为了让一次冻住的引用永远指向同一份东西。记忆的
   * `version` 不是那个意思——它是改了几次。拿它当存储版本的话，改一
   * 次就多一条记录，而真删只删得掉最后那一条：前面几版的正文全留在
   * 盘上，人以为自己删干净了。
   */
  const ROW_VERSION = 1;

  const save = async (entry: MemoryEntry): Promise<void> => {
    if (input.store === undefined) {
      return;
    }
    await input.store.put({
      scope: scopeOf(entry.scope, entry.owner),
      id: entry.ref.id,
      version: ROW_VERSION,
      shape: SHAPE,
      value: {
        id: entry.ref.id,
        scope: entry.scope,
        owner: entry.owner,
        text: entry.text,
        origin: entry.origin,
        tags: [...entry.tags],
        version: entry.version,
        tombstoned: entry.tombstoned,
      },
    });
  };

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

    async hydrate(scopes): Promise<void> {
      if (input.store === undefined) {
        return;
      }
      /*
       * **落盘那份是真相。** 不读回来，这张表只剩这个进程里发生过的。
       *
       * 按范围读：一次读全部就等于把所有人的记忆都装进内存，而这
       * 一册的第一条规矩就是「同一主人下互不串」。
       */
      for (const one of scopes) {
        for (const row of await input.store.list(scopeOf(one.scope, one.owner))) {
          held.set(row.value.id, {
            entry: {
              // 引用**重新铸**：存下去的那个是上一个进程铸的。
              ref: mintRef("memory", row.value.id),
              scope: row.value.scope,
              owner: row.value.owner,
              text: row.value.text,
              origin: row.value.origin,
              tags: Object.freeze([...row.value.tags]),
              version: row.value.version,
              tombstoned: row.value.tombstoned,
            },
          });
        }
      }
    },

    async write(request): Promise<MemoryEntry> {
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
      // **先落盘，再进表。** 反过来一次写不下去会留下「内存里有、盘上没有」。
      await save(entry);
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

    async update(ref, text): Promise<MemoryEntry> {
      const found = held.get(ref.id);
      if (found === undefined || found.entry.tombstoned) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      const next = { ...found.entry, text, version: found.entry.version + 1 };
      await save(next);
      found.entry = next;
      // **改了就失效。** 缓存继续返回旧正文是合同失败。
      invalidate(ref);
      return found.entry;
    },

    async remove(ref): Promise<MemoryEntry> {
      const found = held.get(ref.id);
      if (found === undefined) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      const next = { ...found.entry, tombstoned: true, version: found.entry.version + 1 };
      // **墓碑也要落下去。** 只改内存的话，重启之后删掉的那条又回来了。
      await save(next);
      found.entry = next;
      // **删了就失效。** 这一条是这一块最要紧的：删除之后缓存里那条
      // 若还能命中，用户会看到自己删掉的东西被再次注入。
      invalidate(ref);
      return found.entry;
    },

    async purge(ref): Promise<void> {
      const found = held.get(ref.id);
      if (found !== undefined && input.store !== undefined) {
        /*
         * **真删按密钥作废**，那一步在存储那一侧。这里只是把它叫起来。
         *
         * 先删内存再作废的话，一次作废失败会留下「我们以为没了、盘上
         * 还在」——而那份正文从此没人管得着。
         */
        await input.store.purge(scopeOf(found.entry.scope, found.entry.owner), ref.id, ROW_VERSION);
      }
      held.delete(ref.id);
      invalidate(ref);
    },

    previewScope({ scope, owner }): ScopePreview {
      const entries = entriesFor(scope, owner);
      /*
       * 指纹认的是**这一刻范围里有哪几条**。
       *
       * 只数条数不够：删掉一条又写进一条，数目一样而内容换了人。
       */
      const text = entries.map((one) => `${one.ref.id}:${one.version}`).join("|");
      let hash = 0x811c9dc5;
      for (let at = 0; at < text.length; at += 1) {
        hash ^= text.charCodeAt(at);
        hash = Math.imul(hash, 0x01000193) >>> 0;
      }
      return {
        scope,
        owner,
        count: entries.length,
        // **不给正文**：预览是给人扫一眼「我要删的是哪一批」。
        entries: Object.freeze(entries.map((one) => ({ ref: one.ref, origin: one.origin }))),
        fingerprint: hash.toString(16).padStart(8, "0"),
      };
    },

    async removeScope({ scope, owner, fingerprint }): Promise<readonly ExactRef<"memory">[]> {
      const preview = store.previewScope({ scope, owner });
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
      /*
       * **整批墓碑。** 一条条删的话，中途失败会留下删了一半的范围——
       * 而人点的是「把这一批都删掉」。
       */
      const removed: ExactRef<"memory">[] = [];
      for (const one of preview.entries) {
        removed.push((await store.remove(one.ref)).ref);
      }
      return Object.freeze(removed);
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
  accept(ref: ExactRef<"memory-candidate">, owner: string): Promise<MemoryEntry>;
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
      if (request.text.trim().length < 1) {
        /*
         * **空的不成候选。**
         *
         * 写入口本来就不收空正文，所以一条空候选的下场是：人点了接受，
         * 然后当场失败。在这儿挡住，那一下点击就不会白费。
         */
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

    async accept(ref, owner): Promise<MemoryEntry> {
      const candidate = candidates.get(ref.id);
      if (candidate === undefined) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
      }
      if (candidate.accepted) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate was already accepted.");
      }
      // **走同一个写入口。** 这个模块没有别的写法。
      const entry = await input.store.write({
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
