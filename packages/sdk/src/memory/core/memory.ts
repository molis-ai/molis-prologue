import {
  createPrologueError,
  stableStringify,
  fingerprintText,
  isPrologueError,
  mintRef,
  type ExactRef,
} from "../../kernel/core/index.js";

/**
 * 一条记忆能被谁看见。
 *
 * **彼此隔离。** 会话范围的记忆不该在另一条会话里冒出来。
 *
 * `project`：App 自己的一个项目（归属者是项目标识）。同一个人在两个项目里记下的东西各在各的格子里，
 * 不因为是同一个人、同一个角色就互相召回——不是给个人记忆贴一张项目标签。
 */
export type MemoryScope = "user" | "app" | "character" | "session" | "project";

/**
 * App 记在条目上的**有界**结构化信息：是什么、什么时候用、凭什么、谁批准的、什么时候到期。
 *
 * **它不是第二份正文**：只放短字段，整份 JSON 有上限，超了就拒绝写，不静默截断。
 * 召回只认其中两件事——`expiresAtMs`（到期不召回）和 `kind`（按类别过滤）；
 * 其余是 App 自己的解释，这一册原样保存、原样交还。
 */
export interface MemoryMeta {
  /** App 的类别，例如 preference / convention / fact / experience。 */
  readonly kind?: string;
  /** App 的来源，例如 said / accepted / auto / imported / manual。 */
  readonly source?: string;
  readonly basis?: "explicit" | "repeated" | "inferred";
  /** 什么时候适用。字符串数组各不超过 20 项。 */
  readonly appliesWhen?: {
    readonly plugins?: readonly string[];
    readonly objectKinds?: readonly string[];
    readonly goals?: readonly string[];
    readonly task?: string;
    readonly fromMs?: number;
    readonly untilMs?: number;
  };
  /** 依据：原话摘录或对象引用。最多 6 条，原话不超过 200 字。 */
  readonly evidence?: readonly {
    readonly kind: string;
    readonly text?: string;
    readonly ref?: string;
    readonly atMs?: number;
  }[];
  /** 到期时刻。**过了就不召回**，条目还在，由 App 决定停用还是删。 */
  readonly expiresAtMs?: number;
  /**
   * 谁批准它进库的。**模型不能自己批准自己**：要么是人，要么是 App 登记过的确定性策略（带版本）。
   * 经候选箱 `accept` / `promote` 进库的条目由候选箱写上，不从调用方读。
   */
  readonly approvedBy?: MemoryApproval;
  /** 插件自己的命名空间：只有它自己能读写。 */
  readonly namespace?: string;
}

export type MemoryApproval =
  | { readonly by: "person" }
  | { readonly by: "policy"; readonly policy: string; readonly version: number };

/** 结构化信息的上限。**超了拒绝**——一个塞进几万字的 meta 就是第二份正文。 */
export const MEMORY_META_LIMITS = Object.freeze({
  maxJsonChars: 4096,
  maxEvidence: 6,
  maxEvidenceText: 200,
  maxListItems: 20,
  maxShortText: 200,
});

export interface MemoryInput {
  /** 同一 scope/owner/key 只创建一次；内容不同拒绝，已删除的记录不复活。 */
  readonly idempotencyKey?: string;
  readonly scope: MemoryScope;
  /** 作用域内的归属者。`app` 范围下是应用身份，`session` 下是那条 Session。 */
  readonly owner: string;
  readonly text: string;
  /** 出处。**召回时要带着**——注入的东西必须说得出从哪来。 */
  readonly origin: string;
  readonly tags?: readonly string[];
  readonly meta?: MemoryMeta;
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
  /** 结构化信息。没有就是空对象。 */
  readonly meta: MemoryMeta;
  /**
   * 暂停：条目还在、列得出来，但**不召回**。用在“人停用了”或“依据已经不在了”。
   * 和墓碑不同：暂停能恢复，墓碑不能。
   */
  readonly paused?: { readonly reason: string; readonly atMs: number };
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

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
    readonly expectedAt?: number;
  }): Promise<unknown>;
  /** 幂等创建必须能按稳定键重读；未提供时不能声明支持持久幂等。 */
  get?(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<{ readonly value: StoredMemory } | undefined>;
  list(scope: {
    readonly kind: "owner";
    readonly id: string;
  }): Promise<readonly { readonly value: StoredMemory }[]>;
  /** 真删正文；有幂等键时只保留墓碑身份，避免清除后重试复活。 */
  purge(
    scope: { readonly kind: "owner"; readonly id: string },
    id: string,
    version: number,
    options?: { readonly retainIdentity?: boolean },
  ): Promise<void>;
}

/** 落盘那一行长什么样。第 1 版的行没有后面四项，读回来按空值补。 */
export interface StoredMemory {
  readonly id: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly version: number;
  readonly tombstoned: boolean;
  readonly meta?: MemoryMeta;
  readonly paused?: { readonly reason: string; readonly atMs: number };
  readonly createdAtMs?: number;
  readonly updatedAtMs?: number;
  /** 首次创建的输入，后续更新仍保留；只在加密正文里，不进入公开条目。 */
  readonly creationInput?: string;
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
  /** 换掉结构化信息。**不算改正文**：`version` 不变。 */
  setMeta(ref: ExactRef<"memory">, meta: MemoryMeta): Promise<MemoryEntry>;
  /** 暂停：还在，不召回。 */
  pause(ref: ExactRef<"memory">, reason: string): Promise<MemoryEntry>;
  resume(ref: ExactRef<"memory">): Promise<MemoryEntry>;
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

/** 结构化信息合不合形状、超没超界。**不合就拒绝写**，不修剪。 */
export function assertMemoryMeta(meta: MemoryMeta): void {
  const fail = (why: string): never => {
    throw createPrologueError("MEMORY_META_INVALID", `Memory metadata is not usable: ${why}`);
  };
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) fail("it must be an object.");
  const known = ["kind", "source", "basis", "appliesWhen", "evidence", "expiresAtMs", "approvedBy", "namespace"];
  for (const key of Object.keys(meta)) if (!known.includes(key)) fail(`"${key}" is not a metadata field.`);
  const short = (value: unknown, what: string): void => {
    if (value !== undefined && (typeof value !== "string" || value.length > MEMORY_META_LIMITS.maxShortText)) {
      fail(`${what} must be text of at most ${MEMORY_META_LIMITS.maxShortText} characters.`);
    }
  };
  const time = (value: unknown, what: string): void => {
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) fail(`${what} must be a time in milliseconds.`);
  };
  const list = (value: unknown, what: string): void => {
    if (value === undefined) return;
    if (!Array.isArray(value) || value.length > MEMORY_META_LIMITS.maxListItems
      || value.some((one) => typeof one !== "string" || one.length > MEMORY_META_LIMITS.maxShortText)) {
      fail(`${what} must be at most ${MEMORY_META_LIMITS.maxListItems} short texts.`);
    }
  };
  short(meta.kind, "kind");
  short(meta.source, "source");
  short(meta.namespace, "namespace");
  if (meta.basis !== undefined && !["explicit", "repeated", "inferred"].includes(meta.basis)) fail("basis must be explicit, repeated or inferred.");
  time(meta.expiresAtMs, "expiresAtMs");
  if (meta.appliesWhen !== undefined) {
    const when = meta.appliesWhen;
    if (when === null || typeof when !== "object" || Array.isArray(when)) fail("appliesWhen must be an object.");
    for (const key of Object.keys(when)) {
      if (!["plugins", "objectKinds", "goals", "task", "fromMs", "untilMs"].includes(key)) fail(`appliesWhen.${key} is not a field.`);
    }
    list(when.plugins, "appliesWhen.plugins");
    list(when.objectKinds, "appliesWhen.objectKinds");
    list(when.goals, "appliesWhen.goals");
    short(when.task, "appliesWhen.task");
    time(when.fromMs, "appliesWhen.fromMs");
    time(when.untilMs, "appliesWhen.untilMs");
  }
  if (meta.evidence !== undefined) {
    if (!Array.isArray(meta.evidence) || meta.evidence.length > MEMORY_META_LIMITS.maxEvidence) fail(`evidence must be at most ${MEMORY_META_LIMITS.maxEvidence} items.`);
    for (const one of meta.evidence) {
      if (one === null || typeof one !== "object" || typeof one.kind !== "string" || one.kind.length > 32) fail("each evidence item needs a short kind.");
      if (one.text !== undefined && (typeof one.text !== "string" || one.text.length > MEMORY_META_LIMITS.maxEvidenceText)) {
        fail(`evidence text is at most ${MEMORY_META_LIMITS.maxEvidenceText} characters.`);
      }
      short(one.ref, "evidence ref");
      time(one.atMs, "evidence atMs");
    }
  }
  if (meta.approvedBy !== undefined) {
    const by = meta.approvedBy as { by?: unknown; policy?: unknown; version?: unknown };
    if (by.by === "person") {
      if (Object.keys(by).length !== 1) fail("approvedBy person takes no other fields.");
    } else if (by.by === "policy") {
      if (typeof by.policy !== "string" || !by.policy || by.policy.length > 120 || !Number.isSafeInteger(by.version) || (by.version as number) < 1) {
        fail("approvedBy policy needs a policy name and a version.");
      }
    } else fail("approvedBy is a person or a policy.");
  }
  if (JSON.stringify(meta).length > MEMORY_META_LIMITS.maxJsonChars) fail(`it is longer than ${MEMORY_META_LIMITS.maxJsonChars} characters.`);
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
  const SHAPE = 2;
  let lastSeenMs = 0;
  const clock = async (): Promise<number> => {
    const at = input.now === undefined ? 0 : await input.now();
    lastSeenMs = Math.max(lastSeenMs, at);
    return at;
  };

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

  const save = async (entry: MemoryEntry, creationInput = creations.get(entry.ref.id), expectedAt?: number): Promise<void> => {
    if (input.store === undefined) {
      return;
    }
    await input.store.put({
      scope: scopeOf(entry.scope, entry.owner),
      id: entry.ref.id,
      version: ROW_VERSION,
      shape: SHAPE,
      ...(expectedAt === undefined ? {} : { expectedAt }),
      value: {
        id: entry.ref.id,
        scope: entry.scope,
        owner: entry.owner,
        text: entry.text,
        origin: entry.origin,
        tags: [...entry.tags],
        version: entry.version,
        tombstoned: entry.tombstoned,
        meta: entry.meta,
        ...(entry.paused === undefined ? {} : { paused: entry.paused }),
        createdAtMs: entry.createdAtMs,
        updatedAtMs: entry.updatedAtMs,
        ...(creationInput === undefined ? {} : { creationInput }),
      },
    });
  };

  const restore = (row: StoredMemory): MemoryEntry => {
    const entry: MemoryEntry = {
      ref: mintRef("memory", row.id), scope: row.scope, owner: row.owner,
      text: row.text, origin: row.origin, tags: Object.freeze([...row.tags]),
      version: row.version, tombstoned: row.tombstoned,
      meta: Object.freeze({ ...(row.meta ?? {}) }),
      ...(row.paused === undefined ? {} : { paused: row.paused }),
      createdAtMs: row.createdAtMs ?? 0, updatedAtMs: row.updatedAtMs ?? 0,
    };
    held.set(row.id, { entry });
    if (row.creationInput !== undefined) creations.set(row.id, row.creationInput);
    return entry;
  };

  const existingCreation = async (id: string, request: MemoryInput, creationInput: string): Promise<MemoryEntry | undefined> => {
    if (creations.has(id) && creations.get(id) === undefined) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory creation key was purged and cannot be reused.");
    }
    const persisted = await input.store?.get?.(scopeOf(request.scope, request.owner), id, ROW_VERSION);
    const entry = input.store === undefined ? held.get(id)?.entry : persisted === undefined ? undefined : restore(persisted.value);
    if (entry === undefined) return undefined;
    if (entry.tombstoned || creations.get(id) !== creationInput) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "This memory creation key belongs to different input or a removed record.");
    }
    return entry;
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
          // 引用重新铸；旧行缺失的信息按空值，不编造时间。
          restore(row.value);
        }
      }
    },

    async write(request): Promise<MemoryEntry> {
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
        if (key !== undefined && input.store !== undefined && input.store.get === undefined) {
          throw createPrologueError("STORAGE_UNAVAILABLE", "Idempotent memory creation needs a store that can reread its record.");
        }
        const owner = encodeOwner(request.owner);
        const id = key === undefined ? input.newId() : `once.${request.scope}.${owner.length}.${owner}.${encodeOwner(key)}`;
        const creationInput = key === undefined ? undefined : stableStringify({ scope: request.scope, owner: request.owner, text: request.text, origin: request.origin, tags: request.tags ?? [], meta: request.meta ?? {} });
        if (creationInput !== undefined) {
          const existing = await existingCreation(id, request, creationInput);
          if (existing !== undefined) return existing;
        }
        const at = await clock();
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
        try {
          await save(entry, creationInput, creationInput === undefined ? undefined : 0);
        } catch (error) {
          if (creationInput === undefined || !isPrologueError(error) || error.code !== "STORAGE_CONFLICT") throw error;
          const winner = await existingCreation(id, request, creationInput);
          if (winner === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory creation key was removed or cannot be recovered.");
          return winner;
        }
        if (creationInput !== undefined) creations.set(id, creationInput);
        held.set(entry.ref.id, { entry });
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

    async update(ref, text): Promise<MemoryEntry> {
      const found = held.get(ref.id);
      if (found === undefined || found.entry.tombstoned) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      const next = { ...found.entry, text, version: found.entry.version + 1, updatedAtMs: await clock() };
      await save(next);
      found.entry = next;
      // **改了就失效。** 缓存继续返回旧正文是合同失败。
      invalidate(ref);
      return found.entry;
    },

    async setMeta(ref, meta): Promise<MemoryEntry> {
      const found = held.get(ref.id);
      if (found === undefined || found.entry.tombstoned) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      assertMemoryMeta(meta);
      const next = { ...found.entry, meta: Object.freeze({ ...meta }), updatedAtMs: await clock() };
      await save(next);
      found.entry = next;
      // 类别、到期变了，召回结果跟着变：缓存里的那条作废。
      invalidate(ref);
      return found.entry;
    },

    async pause(ref, reason): Promise<MemoryEntry> {
      const found = held.get(ref.id);
      if (found === undefined || found.entry.tombstoned) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      const at = await clock();
      const next = { ...found.entry, paused: { reason: reason.trim().slice(0, 200) || "paused", atMs: at }, updatedAtMs: at };
      await save(next);
      found.entry = next;
      // **暂停就不召回**：缓存里那条若还能命中，就等于没暂停。
      invalidate(ref);
      return found.entry;
    },

    async resume(ref): Promise<MemoryEntry> {
      const found = held.get(ref.id);
      if (found === undefined || found.entry.tombstoned) {
        throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
      }
      const { paused: _paused, ...rest } = found.entry;
      const next: MemoryEntry = { ...rest, updatedAtMs: await clock() };
      await save(next);
      found.entry = next;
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
        await input.store.purge(scopeOf(found.entry.scope, found.entry.owner), ref.id, ROW_VERSION,
          creations.has(ref.id) ? { retainIdentity: true } : undefined);
      }
      if (creations.has(ref.id)) creations.set(ref.id, undefined);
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
      const batch = fingerprintText(
        entries.map((one) => `${one.ref.id}:${one.version}`).join("|"),
      );
      return {
        scope,
        owner,
        count: entries.length,
        // **不给正文**：预览是给人扫一眼「我要删的是哪一批」。
        entries: Object.freeze(entries.map((one) => ({ ref: one.ref, origin: one.origin }))),
        fingerprint: batch,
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
