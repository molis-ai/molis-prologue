import {
  createPrologueError,
  stableStringify,
  fingerprintText,
  isPrologueError,
  mintRef,
  type ExactRef,
} from "../../kernel/core/index.js";

import {
  MEMORY_ROW_SHAPE, assertMemoryChange, assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation,
  decodeMemoryRow, encodeMemoryOwner, isUncommittedMemoryMutation, memoryMutationConflict,
  restoreMemoryEntry, serializeMemoryEntry,
  type MemoryChange, type MemoryEntry, type MemoryInput, type MemoryMeta, type MemoryMutationOptions,
  type MemoryRecordCondition, type MemoryRowStore, type MemoryScope, type StoredMemory,
} from "./memory-record.js";
export {
  assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation,
  type MemoryApproval, type MemoryChange, type MemoryEntry, type MemoryInput, type MemoryMeta,
  type MemoryMutationOptions, type MemoryRowStore, type MemoryScope, type MemoryStoredRow, type StoredMemory,
} from "./memory-record.js";

export interface RecallQuery {
  readonly scope: MemoryScope;
  readonly owner: string;
  /** 关键词。**没有向量后端时它必须仍然可用。** */
  readonly keywords?: readonly string[];
  /**
   * 一段话。给了就由这一册切词：英文按词（三个字母起），中日韩文字按相邻两字——
   * **中文没有空格**，按空格切等于一个词也切不出来。回执里写明用的是哪种切法。
   */
  readonly text?: string;
  /** 只召回这几类（`meta.kind`）。 */
  readonly kinds?: readonly string[];
  /**
   * 按哪个时刻判到期（毫秒）。**召回是同步的，而时钟走 Runtime 的 Port**：调用方先读一次时钟再传进来。
   * 不传就用这一册最近一次读到的时刻。
   */
  readonly atMs?: number;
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
  /** 关键词从哪来：调用方给的，还是这一册从 `text` 切出来的（中文按两字切）。 */
  readonly segmentation: "given" | "cjk-bigram";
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

/** 可选的向量后端。**不装就退关键词，而且回执要说出来。** */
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
  /**
   * 把落盘的那份读回来。**重启后先调它**，否则这张表只剩这个进程里
   * 发生过的。不给存储就是不落盘——那时它是个纯内存表。
   */
  hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void>;
  write(input: MemoryInput): Promise<MemoryEntry>;
  get(ref: ExactRef<"memory">): MemoryEntry | undefined;
  list(query: { readonly scope: MemoryScope; readonly owner: string }): readonly MemoryEntry[];
  update(ref: ExactRef<"memory">, change: MemoryChange, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 换掉结构化信息，同样推进领域版本。 */
  setMeta(ref: ExactRef<"memory">, meta: MemoryMeta, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 暂停：还在，不召回。 */
  pause(ref: ExactRef<"memory">, reason: string, options: MemoryMutationOptions): Promise<MemoryEntry>;
  resume(ref: ExactRef<"memory">, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 先墓碑。**不是只在列表里藏起来**——召回也不再命中。 */
  remove(ref: ExactRef<"memory">, options: MemoryMutationOptions): Promise<MemoryEntry>;
  /** 过保留窗口之后物理清除。**按密钥作废。** */
  purge(ref: ExactRef<"memory">, options: MemoryMutationOptions): Promise<void>;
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
   * 看见的那一份。每条按其预览版本提交；中途失败不回滚已提交项。
   */
  removeScope(input: {
    readonly scope: MemoryScope;
    readonly owner: string;
    readonly fingerprint: string;
    readonly operationId: string;
    readonly signal?: AbortSignal;
  }): Promise<readonly ExactRef<"memory">[]>;
  /** 热缓存现在有几条。**它不是第二份持久库。** */
  readonly cacheSize: number;
}

interface Held {
  entry: MemoryEntry;
  at?: number;
  lastOperation?: StoredMemory["lastOperation"];
}

function keywordRecall(query: RecallQuery, entries: readonly MemoryEntry[]): RecallHit[] {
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
}

export function createMemoryStore(input: {
  readonly newId: () => string;
  /**
   * 墙钟（毫秒），走 Runtime 的 Port。时间戳用它，最近一次读到的也用来判到期。
   * 不给就不记时刻（记 0）——**这一册不直取系统时钟**。
   */
  readonly now?: () => Promise<number>;
  readonly vector?: VectorBackend;
  /** 落盘。**不给就是不落盘**——那时它是个纯内存表，和以前一样。 */
  readonly store?: MemoryRowStore;
}): MemoryStore {
  const held = new Map<string, Held>();
  const creations = new Map<string, string | undefined>();
  let creationWrites = Promise.resolve();
  const enqueueCreation = <T>(work: () => Promise<T>): Promise<T> => {
    const run = creationWrites.then(work, work);
    creationWrites = run.then(() => undefined, () => undefined);
    return run;
  };
  /**
   * 热缓存。
   *
   * **持久变更就失效。** 删了持久条目而缓存还能返回旧值，是合同失败——
   * 所以每一次写、改、删都在这里显式清掉那一条。
   */
  const cache = new Map<string, RecallHit>();

  const keyed = (scope: MemoryScope, owner: string): string => `${scope}:${owner}`;

  /** 这一版代码认的行形状。 */
  const SHAPE = MEMORY_ROW_SHAPE;
  let lastSeenMs = 0;
  const clock = async (): Promise<number> => {
    const at = input.now === undefined ? 0 : await input.now();
    lastSeenMs = Math.max(lastSeenMs, at);
    return at;
  };

  const scopeOf = (scope: MemoryScope, owner: string) =>
    ({ kind: "owner" as const, id: `${scope}-${encodeMemoryOwner(owner)}` });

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

  const save = async (entry: MemoryEntry, condition: MemoryRecordCondition): Promise<number | undefined> => {
    if (input.store === undefined) return undefined;
    const receipt = await input.store.put({
      scope: scopeOf(entry.scope, entry.owner), id: entry.ref.id, version: ROW_VERSION, shape: SHAPE,
      expectedAt: condition.expectedAt,
      ...(condition.signal === undefined ? {} : { signal: condition.signal }),
      value: serializeMemoryEntry(entry, condition),
    });
    return receipt.at;
  };

  const restore = (row: StoredMemory, at: number): MemoryEntry => {
    const entry = restoreMemoryEntry(row);
    held.set(row.id, { entry, at, ...(row.lastOperation === undefined ? {} : { lastOperation: row.lastOperation }) });
    if (row.creationInput !== undefined) creations.set(row.id, row.creationInput);
    else creations.delete(row.id);
    return entry;
  };

  const existingCreation = async (id: string, request: MemoryInput, creationInput: string): Promise<MemoryEntry | undefined> => {
    if (creations.has(id) && creations.get(id) === undefined) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory creation key was purged and cannot be reused.");
    }
    const persisted = await input.store?.get(scopeOf(request.scope, request.owner), id, ROW_VERSION);
    const entry = input.store === undefined ? held.get(id)?.entry : persisted === undefined ? undefined
      : restore(decodeMemoryRow(persisted, { ...request, id }), persisted.at);
    if (entry === undefined) return undefined;
    if (entry.tombstoned || creations.get(id) !== creationInput) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "This memory creation key belongs to different input or a removed record.");
    }
    return entry;
  };

  const reread = async (ref: ExactRef<"memory">): Promise<Held | undefined> => {
    const known = held.get(ref.id);
    if (known === undefined || input.store === undefined) return known;
    const row = await input.store.get(scopeOf(known.entry.scope, known.entry.owner), ref.id, ROW_VERSION);
    if (row === undefined) {
      held.delete(ref.id);
      cache.delete(ref.id);
      return undefined;
    }
    restore(decodeMemoryRow(row, { ...known.entry, id: ref.id }), row.at);
    return held.get(ref.id);
  };

  type Command =
    | { readonly kind: "update"; readonly change: MemoryChange }
    | { readonly kind: "setMeta"; readonly meta: MemoryMeta }
    | { readonly kind: "pause"; readonly reason: string }
    | { readonly kind: "resume" | "remove" | "purge" };

  const mutate = async (ref: ExactRef<"memory">, command: Command, options: MemoryMutationOptions): Promise<MemoryEntry> => {
    assertMemoryMutation(options);
    if (command.kind === "update") assertMemoryChange(command.change);
    if (command.kind === "pause" && (typeof command.reason !== "string" || !command.reason.trim() || command.reason.length > 200)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A pause needs a reason of at most 200 characters.");
    }
    const suppliedMeta = command.kind === "update" ? command.change.meta : command.kind === "setMeta" ? command.meta : undefined;
    if (suppliedMeta !== undefined) assertMemoryMeta(suppliedMeta);
    const normalized = stableStringify(command);
    command = JSON.parse(normalized) as Command;
    const meta = command.kind === "update" ? command.change.meta : command.kind === "setMeta" ? command.meta : undefined;
    const matches = (found: Held): boolean => {
      const last = found.lastOperation;
      if (last?.id !== options.operationId) return false;
      if (last.expectedVersion !== options.expectedVersion || last.kind !== command.kind || last.input !== normalized) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That operation ID was already used with different memory input.");
      }
      return true;
    };
    const found = await reread(ref);
    if (found === undefined) throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
    if (matches(found)) return found.entry;
    if (found.entry.version !== options.expectedVersion) {
      throw memoryMutationConflict(found.entry, found.lastOperation, options);
    }
    if (found.entry.tombstoned && command.kind !== "purge") {
      throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry was removed.");
    }
    if (meta !== undefined && meta.namespace !== found.entry.meta.namespace) {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "A memory mutation cannot change its namespace.");
    }
    checkMemoryCancellation(options.signal);
    const at = await clock();
    let next: MemoryEntry = { ...found.entry, version: found.entry.version + 1, updatedAtMs: at };
    if (command.kind === "update") next = { ...next, text: command.change.text,
      ...(command.change.origin === undefined ? {} : { origin: command.change.origin }),
      ...(meta === undefined ? {} : { meta: Object.freeze({ ...meta }) }) };
    else if (command.kind === "setMeta") next = { ...next, meta: Object.freeze({ ...command.meta }) };
    else if (command.kind === "pause") next = { ...next, paused: { reason: command.reason, atMs: at } };
    else if (command.kind === "resume") { const { paused: _ignored, ...rest } = next; next = rest; }
    else {
      const { paused: _ignored, ...rest } = next;
      next = { ...rest, tombstoned: true, text: "", origin: "", tags: [], meta: {} };
    }
    const lastOperation = { id: options.operationId, expectedVersion: options.expectedVersion, kind: command.kind, input: normalized };
    checkMemoryCancellation(options.signal);
    let storageAt: number | undefined;
    try {
      storageAt = await save(next, { expectedAt: found.at ?? 0, lastOperation,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
        ...(next.tombstoned || creations.get(ref.id) === undefined ? {} : { creationInput: creations.get(ref.id)! }) });
    } catch (error) {
      // 回执丢失或同操作并发：只重读确认，不重发目标写入。
      const current = await reread(ref);
      if (current !== undefined && matches(current)) return current.entry;
      if (current !== undefined) {
        const conflict = memoryMutationConflict(current.entry, current.lastOperation, options);
        if (isUncommittedMemoryMutation(conflict)) throw conflict;
      }
      throw error;
    }
    held.set(ref.id, { entry: Object.freeze(next), ...(storageAt === undefined ? {} : { at: storageAt }), lastOperation });
    if (next.tombstoned) creations.delete(ref.id);
    cache.delete(ref.id);
    return next;
  };

  const enqueueMutation = (ref: ExactRef<"memory">, command: Command, options: MemoryMutationOptions): Promise<MemoryEntry> => {
    assertMemoryMutation(options);
    const meta = command.kind === "update" ? command.change.meta : command.kind === "setMeta" ? command.meta : undefined;
    if (meta !== undefined) assertMemoryMeta(meta);
    const fixed = JSON.parse(stableStringify(command)) as Command;
    const condition = { ...options };
    return enqueueCreation(() => mutate(ref, fixed, condition));
  };

  const entriesFor = (scope: MemoryScope, owner: string): MemoryEntry[] =>
    [...held.values()]
      .map((entry) => entry.entry)
      .filter((entry) => entry.scope === scope && entry.owner === owner && !entry.tombstoned);

  const invalidate = (ref: ExactRef<"memory">): void => {
    cache.delete(ref.id);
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
      const rows: { value: StoredMemory; at: number }[] = [];
      for (const one of scopes) {
        for (const row of await input.store.list(scopeOf(one.scope, one.owner))) {
          rows.push({ value: decodeMemoryRow(row, one), at: row.at });
        }
      }
      // 一批全部通过形状与身份检查后才装入，失败不留下半份新缓存。
      for (const one of scopes) for (const [id, current] of held) {
        if (current.entry.scope === one.scope && current.entry.owner === one.owner) {
          held.delete(id); creations.delete(id); cache.delete(id);
        }
      }
      for (const row of rows) restore(row.value, row.at);
    },

    async write(request): Promise<MemoryEntry> {
      if (request.meta !== undefined) assertMemoryMeta(request.meta);
      const signal = request.signal;
      request = JSON.parse(stableStringify({ ...request, signal: undefined })) as MemoryInput;
      return enqueueCreation(async () => {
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
        if (request.meta !== undefined) assertMemoryMeta(request.meta);
        const key = request.idempotencyKey;
        if (key !== undefined && (typeof key !== "string" || key.length === 0)) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory creation key must be nonempty text.");
        }
        const owner = encodeMemoryOwner(request.owner);
        const id = key === undefined ? input.newId() : `once.${request.scope}.${owner.length}.${owner}.${encodeMemoryOwner(key)}`;
        const creationInput = key === undefined ? undefined : stableStringify({ scope: request.scope, owner: request.owner, text: request.text, origin: request.origin, tags: request.tags ?? [], meta: request.meta ?? {} });
        if (creationInput !== undefined) {
          const existing = await existingCreation(id, request, creationInput);
          if (existing !== undefined) return existing;
        }
        checkMemoryCancellation(signal);
        const at = await clock();
        checkMemoryCancellation(signal);
        const entry: MemoryEntry = {
          ref: mintRef("memory", id),
          scope: request.scope,
          owner: request.owner,
          text: request.text,
          origin: request.origin,
          tags: [...(request.tags ?? [])],
          version: 1,
          tombstoned: false,
          meta: Object.freeze({ ...(request.meta ?? {}) }),
          createdAtMs: at,
          updatedAtMs: at,
        };
        // **先落盘，再进表。** 反过来一次写不下去会留下「内存里有、盘上没有」。
        let storageAt: number | undefined;
        try {
          storageAt = await save(entry, { expectedAt: 0, ...(creationInput === undefined ? {} : { creationInput }),
            ...(signal === undefined ? {} : { signal }) });
        } catch (error) {
          if (creationInput === undefined || !isPrologueError(error) || error.code !== "STORAGE_CONFLICT") throw error;
          const winner = await existingCreation(id, request, creationInput);
          if (winner === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory creation key was removed or cannot be recovered.");
          return winner;
        }
        if (creationInput !== undefined) creations.set(id, creationInput);
        held.set(entry.ref.id, { entry, ...(storageAt === undefined ? {} : { at: storageAt }) });
        // 新写的条目让同域的缓存作废：它可能本来就该命中。
        for (const [id, hit] of cache) {
          if (keyed(hit.entry.scope, hit.entry.owner) === keyed(entry.scope, entry.owner)) {
            cache.delete(id);
          }
        }
        return entry;
      });
    },

    get(ref): MemoryEntry | undefined {
      const found = held.get(ref.id);
      // 墓碑对读者就是「没有」。
      return found === undefined || found.entry.tombstoned ? undefined : found.entry;
    },

    list(query): readonly MemoryEntry[] {
      return entriesFor(query.scope, query.owner);
    },

    async update(ref, change, options): Promise<MemoryEntry> {
      return enqueueMutation(ref, { kind: "update", change }, options);
    },
    async setMeta(ref, meta, options): Promise<MemoryEntry> {
      return enqueueMutation(ref, { kind: "setMeta", meta }, options);
    },
    async pause(ref, reason, options): Promise<MemoryEntry> {
      return enqueueMutation(ref, { kind: "pause", reason }, options);
    },
    async resume(ref, options): Promise<MemoryEntry> {
      return enqueueMutation(ref, { kind: "resume" }, options);
    },
    async remove(ref, options): Promise<MemoryEntry> {
      return enqueueMutation(ref, { kind: "remove" }, options);
    },
    async purge(ref, options): Promise<void> {
      assertMemoryMutation(options);
      options = { ...options };
      return enqueueCreation(async () => {
        assertMemoryMutation(options);
        // 物理清除后的重试没有目标正文可再删除；不据此声称旧写入成功。
        const current = await reread(ref);
        if (current === undefined) return;
        const entry = await mutate(ref, { kind: "purge" }, options);
        const committed = held.get(ref.id)!;
        if (input.store !== undefined) {
          await input.store.purge(scopeOf(entry.scope, entry.owner), ref.id, ROW_VERSION,
            { retainIdentity: true, expectedAt: committed.at! });
        }
        creations.set(ref.id, undefined);
        held.delete(ref.id);
        invalidate(ref);
      });
    },

    previewScope({ scope, owner }): ScopePreview {
      const entries = entriesFor(scope, owner);
      /*
       * 指纹认的是**这一刻范围里有哪几条**。
       *
       * 只数条数不够：删掉一条又写进一条，数目一样而内容换了人。
       */
      const batch = fingerprintText(
        entries.map((one) => `${one.ref.id}:${one.version}`).join("|"),
      );
      return {
        scope,
        owner,
        count: entries.length,
        // **不给正文**：预览是给人扫一眼「我要删的是哪一批」。
        entries: Object.freeze(entries.map((one) => ({ ref: one.ref, origin: one.origin, version: one.version }))),
        fingerprint: batch,
      };
    },

    async removeScope({ scope, owner, fingerprint, operationId, signal }): Promise<readonly ExactRef<"memory">[]> {
      if (typeof operationId !== "string" || !operationId.trim()) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A scope removal needs an operation ID.");
      checkMemoryCancellation(signal);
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
      // 固定预览中的每条版本；中途失败保留已提交的删除，不宣称整批原子。
      const removed: ExactRef<"memory">[] = [];
      for (const one of preview.entries) {
        removed.push((await store.remove(one.ref, { expectedVersion: one.version, operationId: `${operationId}:${one.ref.id}`, ...(signal === undefined ? {} : { signal }) })).ref);
      }
      return Object.freeze(removed);
    },

    recall(query): RecallResult {
      const now = query.atMs ?? lastSeenMs;
      // 暂停的、到期的、不是要的类别的：一律不召回。
      const entries = entriesFor(query.scope, query.owner).filter((entry) =>
        entry.paused === undefined
        && (entry.meta.expiresAtMs === undefined || entry.meta.expiresAtMs > now)
        && (query.kinds === undefined || (entry.meta.kind !== undefined && query.kinds.includes(entry.meta.kind))));
      // 给了一段话、没给关键词：这一册来切（中文按两字），回执写明切法。
      const segmented = query.keywords === undefined && query.text !== undefined;
      const effective: RecallQuery = segmented ? { ...query, keywords: memoryKeywords(query.text!) } : query;
      // 有向量后端就用，没有就退关键词——**而且回执如实说是哪一种**。
      const hits = input.vector !== undefined ? input.vector(effective, entries) : keywordRecall(effective, entries);
      const limited = hits.slice(0, query.limit ?? 10);
      for (const hit of limited) {
        // 刚用过的进工作集。
        cache.set(hit.entry.ref.id, hit);
      }
      return { hits: limited, vectorised: input.vector !== undefined, segmentation: segmented ? "cjk-bigram" : "given" };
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

/**
 * 自动晋升的**门闩**。App 装配时给，不给就是关（零调用）。
 *
 * 提炼每提出一条候选就问它一次：`promote` 走同一个写入口入库，入库那条记
 * `approvedBy: { by: "policy", policy, version }`——账上分得清是人点的还是策略
 * 放的；`hold` 留给人；`discard` 丢掉。**模型没有任何工具能接受候选**，门闩
 * 是 App 的代码，不是模型的话。
 */
export interface MemoryPromotionLatch {
  readonly policy: string;
  readonly version: number;
  decide(candidate: MemoryCandidate): "promote" | "hold" | "discard" | Promise<"promote" | "hold" | "discard">;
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
