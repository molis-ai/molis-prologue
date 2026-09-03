import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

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

/** 一次索引构建。**全部成功才切就绪指针。** */
export interface IndexBuild {
  readonly sourceRef: ExactRef<"source">;
  readonly revision: number;
  readonly chunks: readonly Chunk[];
  /** 坏块。**隔离，不拖垮整源。** */
  readonly quarantined: readonly { readonly id: string; readonly why: string }[];
  readonly ready: boolean;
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

/**
 * 一份引用。
 *
 * **钉死 源 + 版本 + 块。** 那一版被撤掉之后，拿它去打包必须在
 * 出网前失败——不能拿旧块继续装。
 */
export interface SourceCitation {
  readonly sourceRef: ExactRef<"source">;
  readonly revision: number;
  readonly chunkIds: readonly string[];
}

export interface SourceLimits {
  readonly maxChunkChars: number;
  readonly maxChunks: number;
}

export const DEFAULT_SOURCE_LIMITS: SourceLimits = { maxChunkChars: 4000, maxChunks: 5000 };

export interface SourceRegistry {
  register(input: SourceInput): Source;
  get(ref: ExactRef<"source">): Source;
  list(): readonly Source[];
  /**
   * 建一版索引。
   *
   * **全部成功才切就绪指针。** 建到一半失败时搜索仍打到旧的就绪版本；
   * 取消的半成品**不是就绪**。
   */
  build(input: {
    readonly ref: ExactRef<"source">;
    readonly chunks: readonly Chunk[];
    readonly limits?: SourceLimits;
  }): IndexBuild;
  /** 取消一次构建。**半成品不得标为就绪。** */
  abandon(ref: ExactRef<"source">, revision: number): void;
  /** 在**就绪版本**上搜。没有就绪版本就明确失败。 */
  search(input: {
    readonly ref: ExactRef<"source">;
    readonly query: string;
    readonly limit?: number;
    readonly cursor?: string;
  }): SearchResult;
  /** 撤掉一个来源。**引用跟着失效。** */
  revoke(ref: ExactRef<"source">): Source;
  /**
   * 打包前核一份引用。
   *
   * 源被撤、版本不是就绪的那一版、块不在里面——**都在出网前失败**。
   */
  assertCitationUsable(citation: SourceCitation): void;
}

interface Revision {
  readonly revision: number;
  readonly chunks: Map<string, Chunk>;
  readonly quarantined: { id: string; why: string }[];
  ready: boolean;
}

interface Held {
  readonly input: SourceInput;
  readonly ref: ExactRef<"source">;
  revisions: Map<number, Revision>;
  readyRevision: number | undefined;
  nextRevision: number;
  revoked: boolean;
}

export function createSourceRegistry(): SourceRegistry {
  const held = new Map<string, Held>();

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
    if (found === undefined) {
      throw createPrologueError("SOURCE_NOT_FOUND", "That source is not registered.");
    }
    return found;
  };

  return {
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
      const entry: Held = {
        input: request,
        ref: mintRef("source", request.id),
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
      const limits = request.limits ?? DEFAULT_SOURCE_LIMITS;
      if (request.chunks.length > limits.maxChunks) {
        throw createPrologueError(
          "SOURCE_INGEST_DENIED",
          `That build has ${request.chunks.length} chunks, over the limit of ${limits.maxChunks}.`,
        );
      }

      const revision: Revision = {
        revision: entry.nextRevision,
        chunks: new Map(),
        quarantined: [],
        ready: false,
      };
      entry.nextRevision += 1;

      for (const chunk of request.chunks) {
        // **坏块隔离。** 一块坏了不该让整个来源消失。
        if (chunk.text.length > limits.maxChunkChars) {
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
        revision.chunks.set(chunk.id, chunk);
      }

      entry.revisions.set(revision.revision, revision);

      // **全部成功才切。** 有坏块就不切——旧的就绪版本继续服务。
      if (revision.quarantined.length === 0 && revision.chunks.size > 0) {
        revision.ready = true;
        entry.readyRevision = revision.revision;
      }

      return {
        sourceRef: entry.ref,
        revision: revision.revision,
        chunks: [...revision.chunks.values()],
        quarantined: [...revision.quarantined],
        ready: revision.ready,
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
      const stamp = `${entry.readyRevision}:${request.query}`;
      let from = 0;
      if (request.cursor !== undefined) {
        const at = request.cursor.lastIndexOf("#");
        if (at < 0 || request.cursor.slice(0, at) !== stamp) {
          throw createPrologueError(
            "SOURCE_CURSOR_STALE",
            "That cursor was taken on a different query or index version; start the search again.",
          );
        }
        from = Number.parseInt(request.cursor.slice(at + 1), 10);
      }

      const needle = request.query.toLowerCase();
      const all = [...revision.chunks.values()]
        .map((chunk) => ({
          chunk,
          score: chunk.text.toLowerCase().includes(needle) ? 1 : 0,
        }))
        .filter((hit) => hit.score > 0);
      const limit = request.limit ?? 10;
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

    assertCitationUsable(citation): void {
      const entry = held.get(citation.sourceRef.id);
      if (entry === undefined || entry.revoked) {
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
}
