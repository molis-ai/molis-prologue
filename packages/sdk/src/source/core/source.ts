import { createSystemRandom } from "../../runtime/core/index.js";
import { assertGlobIsUsable, createPrologueError, mintRef, type ExactRef, type SourceCitation } from "../../kernel/core/index.js";

/**
 * 一份资料来源。
 *
 * **默认不订阅、不后台刷新。** 摄入是一次动作，不是一条长期管道——
 * 把它做成订阅，等于让 SDK 自己在后台上网。
 */
export type SourceKind = "local-directory" | "web-page";

export interface SourceInput {
  readonly id: string;
  readonly kind: SourceKind;
  readonly label: string;
  /** 本地来源必须给**Host 签发的不透明根引用**，不给路径。 */
  readonly rootRef?: ExactRef<"authorized-root">;
  readonly include?: readonly string[];
  readonly exclude?: readonly string[];
}

export interface Source {
  readonly ref: ExactRef<"source">;
  readonly id: string;
  readonly kind: SourceKind;
  readonly label: string;
  /** 当前**就绪**的索引版本。`undefined` 表示还没有可搜的版本。 */
  readonly readyRevision: number | undefined;
  readonly revoked: boolean;
}

export interface Chunk {
  readonly id: string;
  readonly text: string;
  /** 出处。**命中要带着它。** */
  readonly origin: string;
}

/** 一次索引构建。**有一块好的就切就绪指针。** */
export interface IndexBuild {
  readonly sourceRef: ExactRef<"source">;
  readonly revision: number;
  readonly chunks: readonly Chunk[];
  /** 坏块。**隔离，不拖垮整源**：其余好块照样进这一版、照样就绪。 */
  readonly quarantined: readonly { readonly id: string; readonly why: string }[];
  readonly ready: boolean;
  /**
   * 这一版**没装下全部内容**：块数到了 `maxChunks`，后面的没进来；或者网页长过这次抓取读的上限，
   * 只索引了前面那一截。搜不到的东西可能就在没进来的那部分里。装全了时不出现。
   */
  readonly truncated?: boolean;
  /**
   * 从授权根摄入时**读不了、跳过了**几份文件或几层子目录（二进制、太大、符号链接逃逸、读到一半没了）。
   * 只有 `ingestSourceFrom` 给；别的构建不出现。
   */
  /** Counts only entries that could not be ingested. Pattern exclusions are intentional. */
  readonly skippedByReason?: Readonly<Partial<Record<"binary" | "too-large" | "unreadable" | "directory", number>>>;
  readonly skipped?: number;
}

export interface SearchHit {
  readonly chunk: Chunk;
  readonly score: number;
}

export interface SearchResult {
  readonly sourceRef: ExactRef<"source">;
  readonly revision: number;
  readonly hits: readonly SearchHit[];
  /** 翻页游标。**绑查询、过滤和版本**——漂移则重开。 */
  readonly cursor: string | undefined;
}

export interface SourceLimits {
  readonly maxChunkChars: number;
  readonly maxChunks: number;
  /**
   * 从授权目录摄入时（`runtime.ingestSourceFrom`）同时读几份文件。缺省 `DEFAULT_SOURCE_INGEST_PARALLEL`；
   * 正整数，实际并发还取决于本目录的文件与剩余索引容量。
   */
  readonly maxParallelReads?: number;
  /** Candidate hits per mounted source before Context packing. Infinity selects every match. */
  readonly maxMountedHits?: number;
  /** Includes the starting directory, independent of the number of indexable documents. */
  readonly maxDirectories?: number;
}

/** 摄入时同时读几份文件的缺省值。 */
export const DEFAULT_SOURCE_INGEST_PARALLEL = 4;

export const DEFAULT_SOURCE_LIMITS: SourceLimits = { maxChunkChars: 4000, maxChunks: Infinity, maxDirectories: Infinity, maxParallelReads: DEFAULT_SOURCE_INGEST_PARALLEL, maxMountedHits: 3 };

export interface SourceRegistry {
  register(input: SourceInput): Source;
  get(ref: ExactRef<"source">): Source;
  list(): readonly Source[];
  /**
   * 建一版索引。
   *
   * **有一块好的就切就绪指针。** 坏块隔离、记进 `quarantined`，不拖住其余好块；一块好的都没有
   * 时不切，搜索仍打到旧的就绪版本。块数超过 `maxChunks` 时只收前面那么多、标 `truncated`。
   * 取消的半成品**不是就绪**（它根本不建版本，见摄入）。
   */
  build(input: {
    readonly ref: ExactRef<"source">;
    readonly chunks: readonly Chunk[];
    readonly limits?: SourceLimits;
  }): IndexBuild;
  /** 取消一次构建。**半成品不得标为就绪。** */
  abandon(ref: ExactRef<"source">, revision: number): void;
  /**
   * 在**就绪版本**上搜。没有就绪版本就明确失败。
   *
   * 查询按空白分成几个词，一块里出现的词越多分越高，按分排序（同分保持块的原顺序）。
   * 空查询命中全部块。`limit` 缺省 10；不是正整数的按 1 起、取整，`Infinity` 即全部。
   */
  search(input: {
    readonly ref: ExactRef<"source">;
    readonly query: string;
    /** Filter within the ready revision. Ties follow index order. */
    readonly chunkIds?: readonly string[];
    readonly limit?: number;
    readonly cursor?: string;
  }): SearchResult;
  /**
   * 撤掉一个来源。**引用跟着失效。**
   *
   * 撤掉不是删掉：块还在，只是搜不到、引不了。**真删走 `purge`。**
   */
  revoke(ref: ExactRef<"source">): Source;
  /**
   * 从这次打包里拿掉一份资料。
   *
   * **这不是删除源。** 它只说「这一次别把它装进去」——源还在，别的
   * 会话照样搜得到，下一次打包也可以再把它装回来。
   *
   * 分开是因为这两件事的后果差着一个数量级：一个是这一次的取舍，
   * 另一个是把人攒了很久的东西抹掉。合成一个入口的话，界面上那个
   * 「移除」按钮迟早会变成后者。
   */
  omitFromPack(input: {
    readonly pack: readonly SourceCitation[];
    readonly ref: ExactRef<"source">;
  }): readonly SourceCitation[];
  /**
   * 真删。**先撤，再按密钥作废**——没撤过的这里顺手先撤，调用方不用先调 `revoke`。
   *
   * 顺序仍是「先让它引不了，再清掉」：撤的那一刻起搜索和引用都失败（`SOURCE_REVISION_REVOKED`
   * 在出网前），之后才清块。
   */
  purge(ref: ExactRef<"source">): Promise<void>;
  /**
   * 打包前核一份引用。
   *
   * 源被撤、版本不是就绪的那一版、块不在里面——**都在出网前失败**。
   */
  assertCitationUsable(citation: SourceCitation): void;
}

interface Revision {
  readonly revision: number;
  readonly chunks: Map<string, number>;
  readonly ordered: Chunk[];
  readonly quarantined: { id: string; why: string }[];
  ready: boolean;
}

interface Held {
  readonly input: SourceInput;
  readonly ref: ExactRef<"source">;
  clearing?: Promise<void>;
  revisions: Map<number, Revision>;
  readyRevision: number | undefined;
  nextRevision: number;
  revoked: boolean;
}

/**
 * 一块对一句查询的分。查询按空白分成几个词，分数是这块里出现了几成的词（0 到 1）；
 * 空查询给每一块 1 分。整句原样连着出现的，词都在，自然是满分。
 */
function scoreOf(text: string, terms: readonly string[]): number {
  if (!terms.length) return 1;
  const haystack = text.toLowerCase();
  let matched = 0;
  for (const term of terms) if (haystack.includes(term)) matched++;
  return matched / terms.length;
}

/**
 * 一页几条。**夹紧，不拒**：缺省 10；不是数的按缺省；小于 1 的按 1（给 0 会回一页空的、
 * 游标原地不动，调用方翻页就转不出去）；小数取整；`Infinity` 即全部。
 */
function pageSize(limit: number | undefined): number {
  if (limit === undefined || Number.isNaN(limit)) {
    return 10;
  }
  return limit === Number.POSITIVE_INFINITY ? limit : Math.max(1, Math.floor(limit));
}

/** Bind a mounted result to the exact registration and revision. A ready revision
 * is immutable, so after admission checking one citation per result is sufficient. */
export function mountedSourceHits(registry: Pick<SourceRegistry, "search">, ref: ExactRef<"source">, query: string, limit: number) {
  const { sourceRef, revision, hits } = registry.search({ ref, query, limit });
  return hits.map(({ chunk }) => Object.freeze({
    text: chunk.text,
    origin: `${ref.id}#${chunk.origin}`,
    citation: Object.freeze({ sourceRef, revision, chunkIds: Object.freeze([chunk.id]) }),
  }));
}

/** Only the built-in pack can prove which original hits were omitted. */
export function bindMountedCitations(
  registry: Pick<SourceRegistry, "assertCitationUsable">,
  materials: readonly { readonly citation?: SourceCitation }[],
): (() => void) | undefined {
  const pinned = new Map<ExactRef<"source">, SourceCitation>();
  for (const { citation } of materials) {
    if (citation && !pinned.has(citation.sourceRef)) pinned.set(citation.sourceRef, citation);
  }
  if (!pinned.size) return;
  return () => { for (const citation of pinned.values()) registry.assertCitationUsable(citation); };
}

export function createSourceRegistry(
  /**
   * 按密钥作废那一份块。**装配根接上**——这一册不认识存储。
   *
   * 不给就是「只从内存里清掉」：那时这一册**没有能力**做真删，而
   * 不是假装做了。
   */
  purgeChunks?: (ref: ExactRef<"source">) => Promise<void>,
  /** `build` 不带 `limits` 时用的上界。装配根给的是 `config.source`；不给就是 `DEFAULT_SOURCE_LIMITS`。 */
  defaults: SourceLimits = DEFAULT_SOURCE_LIMITS,
): SourceRegistry {
  return createSourceOwner(purgeChunks, defaults).sources;
}

/** Freeze one authority and one ready version through the read. Publishing the new index is synchronous. */
export function beginSourceRead(registry: Pick<SourceRegistry, "get">, requested: ExactRef<"source">, kind?: SourceKind) {
  const ref = Object.freeze({ ...requested });
  const read = () => {
    const source = registry.get(ref);
    if (source.revoked) {
      throw createPrologueError("SOURCE_NOT_FOUND", "The source is no longer available.");
    }
    if (kind && source.kind !== kind) throw createPrologueError("SOURCE_INGEST_DENIED", "The source was registered for a different kind of ingestion.");
    return source.readyRevision;
  };
  const previous = read();
  return { ref, assertCurrent: () => {
    if (read() !== previous) throw createPrologueError("SOURCE_REVISION_REVOKED", "The ready index changed during ingestion. The newer version was kept.");
  } };
}

function sameRegistration(a: ExactRef<"source">, b: ExactRef<"source">): boolean {
  return a.kind === b.kind && a.id === b.id && a.revision === b.revision;
}

export function createSourceOwner(purgeChunks?: (ref: ExactRef<"source">) => Promise<void>, defaults = DEFAULT_SOURCE_LIMITS) {
  const held = new Map<string, Held>();
  // Registration identity is independent of deterministic model/test seeds. It grants no authority.
  const registrations = createSystemRandom();

  const view = (entry: Held): Source => ({
    ref: entry.ref,
    id: entry.input.id,
    kind: entry.input.kind,
    label: entry.input.label,
    readyRevision: entry.readyRevision,
    revoked: entry.revoked,
  });

  const entryOf = (ref: ExactRef<"source">): Held => {
    const found = held.get(ref.id);
    if (!found || !sameRegistration(found.ref, ref)) {
      throw createPrologueError("SOURCE_NOT_FOUND", "That source is not registered.");
    }
    return found;
  };

  const sources: SourceRegistry = {
    register(request): Source {
      if (held.has(request.id)) {
        throw createPrologueError("SOURCE_NOT_FOUND", `A source "${request.id}" already exists.`);
      }
      if (request.kind === "local-directory" && request.rootRef === undefined) {
        // **只接受 Host 签发的不透明根引用。** 给路径就等于让调用方
        // 自己决定读哪儿。
        throw createPrologueError(
          "SOURCE_INGEST_DENIED",
          "A local source needs a Host-issued authorized root reference, not a path.",
        );
      }
      for (const glob of [...(request.include ?? []), ...(request.exclude ?? [])]) assertGlobIsUsable(glob);
      const entry: Held = {
        input: Object.freeze({
          ...request,
          ...(request.rootRef && { rootRef: Object.freeze({ ...request.rootRef }) }),
          ...(request.include && { include: Object.freeze([...request.include]) }),
          ...(request.exclude && { exclude: Object.freeze([...request.exclude]) }),
        }),
        ref: Object.freeze(mintRef("source", request.id, 1 + registrations.nextBelow(Number.MAX_SAFE_INTEGER))),
        revisions: new Map(),
        readyRevision: undefined,
        nextRevision: 1,
        revoked: false,
      };
      held.set(request.id, entry);
      return view(entry);
    },

    get(ref): Source {
      return view(entryOf(ref));
    },

    list(): readonly Source[] {
      return [...held.values()].map(view);
    },

    build(request): IndexBuild {
      const entry = entryOf(request.ref);
      if (entry.revoked) {
        throw createPrologueError("SOURCE_NOT_FOUND", "That source was revoked.");
      }
      const rawLimits = request.limits ?? defaults;
      const fallbackChunks = Number.isFinite(defaults.maxChunks)
        ? Math.max(0, Math.floor(defaults.maxChunks))
        : DEFAULT_SOURCE_LIMITS.maxChunks;
      const fallbackChars = Number.isFinite(defaults.maxChunkChars)
        ? Math.max(1, Math.floor(defaults.maxChunkChars))
        : DEFAULT_SOURCE_LIMITS.maxChunkChars;
      const maxChunks = Number.isFinite(rawLimits.maxChunks)
        ? Math.max(0, Math.floor(rawLimits.maxChunks))
        : fallbackChunks;
      const maxChunkChars = Number.isFinite(rawLimits.maxChunkChars)
        ? Math.max(1, Math.floor(rawLimits.maxChunkChars))
        : fallbackChars;
      let truncated = false;

      const revision: Revision = {
        revision: entry.nextRevision,
        chunks: new Map(), ordered: [],
        quarantined: [],
        ready: false,
      };
      entry.nextRevision += 1;

      for (const chunk of request.chunks) {
        if (revision.chunks.size >= maxChunks) {
          // **超了只收前面那么多**，标出来：后面的没进这一版，搜不到它们的人得知道。
          truncated = true;
          break;
        }
        // **坏块隔离。** 一块坏了不该让整个来源消失。
        if (chunk.text.length > maxChunkChars) {
          revision.quarantined.push({ id: chunk.id, why: "chunk is over the size limit" });
          continue;
        }
        if (chunk.origin.trim().length < 1) {
          revision.quarantined.push({ id: chunk.id, why: "chunk has no origin" });
          continue;
        }
        if (revision.chunks.has(chunk.id)) {
          revision.quarantined.push({ id: chunk.id, why: "duplicate chunk id" });
          continue;
        }
        revision.chunks.set(chunk.id, revision.ordered.length);
        revision.ordered.push(Object.freeze({ ...chunk }));
      }

      /*
       * **有一块好的就切。** 坏块已经隔离在名单里、人看得见；为了它们让整版不就绪，
       * 等于让一个坏文件把整个来源永远卡在「还没有可搜的版本」。一块好的都没有才不切
       * ——旧的就绪版本继续服务，空版本也不留在内存里占表。切到新就绪版本后同步释放旧版本。
       */
      if (revision.chunks.size > 0) {
        revision.ready = true;
        entry.readyRevision = revision.revision;
        entry.revisions.set(revision.revision, revision);
        for (const rev of entry.revisions.keys()) {
          if (rev !== revision.revision) entry.revisions.delete(rev);
        }
      }

      return {
        sourceRef: entry.ref,
        revision: revision.revision,
        chunks: [...revision.ordered],
        quarantined: [...revision.quarantined],
        ready: revision.ready,
        ...(truncated ? { truncated: true } : {}),
      };
    },

    abandon(ref, revision): void {
      const entry = entryOf(ref);
      const found = entry.revisions.get(revision);
      if (found === undefined || found.ready) {
        // 已经就绪的不是半成品。
        return;
      }
      // **半成品不是就绪。** 丢掉它，就绪指针一动不动。
      entry.revisions.delete(revision);
    },

    search(request): SearchResult {
      const entry = entryOf(request.ref);
      if (entry.revoked) {
        throw createPrologueError("SOURCE_NOT_FOUND", "That source was revoked.");
      }
      if (entry.readyRevision === undefined) {
        // **搜索只认就绪版本。** 没有就明确说没有。
        throw createPrologueError(
          "SOURCE_INDEX_NOT_READY",
          "That source has no ready index version yet; there is nothing to search.",
        );
      }
      const revision = entry.revisions.get(entry.readyRevision) as Revision;

      // 游标绑查询和版本。**漂移则重开**——不把两版的结果混成一页。
      const stamp = JSON.stringify([entry.ref.id, entry.ref.revision, entry.readyRevision, request.query,
        ...(request.chunkIds === undefined ? [] : [request.chunkIds])]);
      let from = 0;
      if (request.cursor !== undefined) {
        const at = request.cursor.lastIndexOf("#");
        if (at < 0 || request.cursor.slice(0, at) !== stamp) {
          throw createPrologueError(
            "SOURCE_CURSOR_STALE",
            "That cursor was taken on a different source, query or index version; start the search again.",
          );
        }
        const offsetText = request.cursor.slice(at + 1);
        if (!/^\d+$/.test(offsetText)) {
          throw createPrologueError(
            "SOURCE_CURSOR_STALE",
            "That cursor has an invalid offset; start the search again.",
          );
        }
        const parsedOffset = Number(offsetText);
        if (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0) {
          throw createPrologueError(
            "SOURCE_CURSOR_STALE",
            "That cursor has an invalid offset; start the search again.",
          );
        }
        from = parsedOffset;
      }

      const terms = [...new Set(request.query.toLowerCase().split(/\s+/).filter(Boolean))];
      const limit = pageSize(request.limit);
      const all: SearchHit[] = [];
      let perfect = 0;
      let candidates = revision.ordered;
      if (request.chunkIds !== undefined) {
        const positions = new Set<number>();
        for (const id of request.chunkIds) {
          const index = revision.chunks.get(id);
          if (index !== undefined) positions.add(index);
        }
        candidates = [...positions].sort((a, b) => a - b).map(index => revision.ordered[index]!);
      }
      for (const chunk of candidates) {
        const score = scoreOf(chunk.text, terms);
        if (!score) continue;
        if (score === 1) perfect++;
        all.push({ chunk, score });
        // Later ties cannot displace a full page of perfect matches. Keep evidence of another page.
        if (perfect >= from + limit && all.length > from + limit) break;
      }
      if (perfect !== all.length) all.sort((a, b) => b.score - a.score);
      const page = all.slice(from, from + limit);
      const next = from + page.length;

      return {
        sourceRef: entry.ref,
        revision: entry.readyRevision,
        hits: page,
        cursor: next < all.length ? `${stamp}#${next}` : undefined,
      };
    },

    revoke(ref): Source {
      const entry = entryOf(ref);
      entry.revoked = true;
      // 就绪指针一起撤掉——**引用跟着失效**。
      entry.readyRevision = undefined;
      return view(entry);
    },

    omitFromPack({ pack, ref }): readonly SourceCitation[] {
      /*
       * **只是从这一份清单里筛掉。**
       *
       * 这个函数碰不到 `held`——它连改那张表的能力都没有，所以
       * 「拿掉 ≠ 删除」在结构上成立，不是一句注释。
       */
      return Object.freeze(pack.filter((one) => !sameRegistration(one.sourceRef, ref)));
    },

    async purge(ref): Promise<void> {
      const entry = held.get(ref.id);
      if (!entry || !sameRegistration(entry.ref, ref)) {
        // 已经不在了。**再删一次不是错误。**
        return;
      }
      /*
       * **先撤。** 撤的那一刻起它引不了、搜不到：正在用它的那一次在出网前拿到
       * `SOURCE_REVISION_REVOKED`，而不是一个说不清的失败。没撤过的这里顺手撤掉。
       */
      entry.revoked = true;
      entry.readyRevision = undefined;
      // **按密钥作废**那一步在存储那一侧；这里先把块从内存里清掉。
      for (const revision of entry.revisions.values()) {
        revision.chunks.clear();
        revision.ordered.length = 0;
      }
      if (!purgeChunks) {
        held.delete(entry.ref.id);
        return;
      }
      // Keep registration reserved until the store confirms. A failed cleanup stays revoked and can be retried.
      entry.clearing ??= Promise.resolve()
        .then(() => purgeChunks(entry.ref))
        .then(() => { held.delete(entry.ref.id); })
        .finally(() => { delete entry.clearing; });
      await entry.clearing;
    },

    assertCitationUsable(citation): void {
      const entry = held.get(citation.sourceRef.id);
      if (!entry || !sameRegistration(entry.ref, citation.sourceRef) || entry.revoked) {
        // **在出网前失败。** 不能拿旧块继续装。
        throw createPrologueError(
          "SOURCE_REVISION_REVOKED",
          "That citation points at a source that no longer exists; the request was not sent.",
        );
      }
      if (entry.readyRevision !== citation.revision) {
        throw createPrologueError(
          "SOURCE_REVISION_REVOKED",
          `That citation pins revision ${citation.revision}, but the ready revision is ` +
            `${entry.readyRevision ?? "none"}; the request was not sent.`,
        );
      }
      const revision = entry.revisions.get(citation.revision) as Revision;
      const missing = citation.chunkIds.filter((id) => !revision.chunks.has(id));
      if (missing.length > 0) {
        throw createPrologueError(
          "SOURCE_REVISION_REVOKED",
          `That citation names chunks that are not in revision ${citation.revision}: ${missing.join(", ")}.`,
        );
      }
    },
  };

  function sourceDirectory(ref: ExactRef<"source">, root: ExactRef<"authorized-root">): SourceInput {
    const entry = entryOf(ref);
    const bound = entry.input.rootRef;
    if (entry.revoked) throw createPrologueError("SOURCE_NOT_FOUND", "That source was revoked.");
    if (entry.input.kind !== "local-directory" || !bound || bound.kind !== root.kind || root.kind !== "authorized-root" ||
        bound.id !== root.id || bound.revision !== root.revision) {
      throw createPrologueError("SOURCE_INGEST_DENIED", "A directory must be ingested through its registered root.");
    }
    return entry.input;
  }
  /** Resolve only the names requested. "all" selects the ready registrations at this instant. */
  function selectSources(names: readonly string[] | "all"): Map<string, ExactRef<"source">> {
    const selected = new Map<string, ExactRef<"source">>();
    if (names === "all") {
      for (const [name, entry] of held) if (!entry.revoked && entry.readyRevision !== undefined) selected.set(name, entry.ref);
    } else {
      for (const name of names) {
        const entry = held.get(name);
        if (entry) selected.set(name, entry.ref);
      }
    }
    return selected;
  }

  return { sources, sourceDirectory, selectSources };
}
