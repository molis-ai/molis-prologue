import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 大正文对外**只给精确引用**。事件、错误、任务图里都不放整段正文——
 * 一次把整份塞进内存就是这一块要挡住的事。
 */
export type ResourceMediaKind = "text" | "binary" | "json";

export interface ResourceDeclaration {
  readonly mediaKind: ResourceMediaKind;
  /** 声明的总字节数。超限在**分配阶段**就失败，不等到撑爆内存。 */
  readonly byteLength: number;
  /** 人能看的简短说明。不是正文。 */
  readonly label: string;
}

export interface ResourceHandle {
  readonly ref: ExactRef<"resource">;
  readonly mediaKind: ResourceMediaKind;
  readonly byteLength: number;
  readonly label: string;
}

export interface ResourceChunk {
  readonly offset: number;
  readonly bytes: Uint8Array;
  /** 还有没有后续块。 */
  readonly done: boolean;
}

/** 容量上限。单块、累计、同时打开的暂存数都有界。 */
export interface ResourceLimits {
  readonly maxBytes: number;
  readonly maxChunkBytes: number;
  readonly maxOpenStages: number;
  readonly maxTotalBytes: number;
}

export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  maxBytes: 8 * 1024 * 1024,
  maxChunkBytes: 64 * 1024,
  maxOpenStages: 16,
  maxTotalBytes: 64 * 1024 * 1024,
};

export interface ResourceStage {
  readonly ref: ExactRef<"resource">;
  /** 往暂存块里写。写满声明的字节数才能发布。 */
  write(bytes: Uint8Array): void;
  /** 原子发布。成功之后才可按引用读；失败则仍不可读。 */
  publish(): ResourceHandle;
  /** 放弃暂存。未发布的块不能被当成成功结果读出。 */
  discard(): void;
}

export interface ResourceStore {
  stage(declaration: ResourceDeclaration): ResourceStage;
  /** 按精确引用取句柄。未发布或已放弃的取不到。 */
  inspect(ref: ExactRef<"resource">): ResourceHandle | undefined;
  /** 分块读。一次最多 `maxChunkBytes`，不把整份返回。 */
  read(ref: ExactRef<"resource">, offset: number, length?: number): ResourceChunk;
  /** 当前累计已发布字节数，用来判累计上限。 */
  readonly publishedBytes: number;
}

interface Staged {
  readonly declaration: ResourceDeclaration;
  readonly parts: Uint8Array[];
  filled: number;
  published: boolean;
}

export function createResourceStore(
  newId: () => string,
  limits: ResourceLimits = DEFAULT_RESOURCE_LIMITS,
): ResourceStore {
  const staged = new Map<string, Staged>();
  const published = new Map<string, { handle: ResourceHandle; bytes: Uint8Array }>();
  let publishedBytes = 0;

  const store: ResourceStore = {
    get publishedBytes() {
      return publishedBytes;
    },

    stage(declaration: ResourceDeclaration): ResourceStage {
      if (!Number.isInteger(declaration.byteLength) || declaration.byteLength < 0) {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "A resource needs a byte length.");
      }
      // 超限在分配阶段就失败，而不是先收下再撑爆。
      if (declaration.byteLength > limits.maxBytes) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          `A single resource may not exceed ${limits.maxBytes} bytes.`,
        );
      }
      if (publishedBytes + declaration.byteLength > limits.maxTotalBytes) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          "Publishing this resource would pass the total capacity limit.",
        );
      }
      const open = [...staged.values()].filter((entry) => !entry.published).length;
      if (open >= limits.maxOpenStages) {
        throw createPrologueError(
          "RESOURCE_LIMIT_EXCEEDED",
          `Only ${limits.maxOpenStages} staged resources may be open at once.`,
        );
      }

      const ref = mintRef("resource", newId());
      const entry: Staged = { declaration, parts: [], filled: 0, published: false };
      staged.set(ref.id, entry);

      return {
        ref,
        write(bytes: Uint8Array): void {
          if (entry.published) {
            throw createPrologueError("RESOURCE_NOT_PUBLISHED", "This resource was already published.");
          }
          if (entry.filled + bytes.byteLength > entry.declaration.byteLength) {
            throw createPrologueError(
              "RESOURCE_LIMIT_EXCEEDED",
              "This write would exceed the declared byte length.",
            );
          }
          entry.parts.push(new Uint8Array(bytes));
          entry.filled += bytes.byteLength;
        },
        publish(): ResourceHandle {
          if (entry.published) {
            throw createPrologueError("RESOURCE_NOT_PUBLISHED", "This resource was already published.");
          }
          // 摘要对不上就不发布：要么完整新值，要么完整旧值，
          // 不留下「看起来成功、内容残缺」的资源。
          if (entry.filled !== entry.declaration.byteLength) {
            throw createPrologueError(
              "RESOURCE_DECLARATION_INVALID",
              `This resource declared ${entry.declaration.byteLength} bytes but staged ${entry.filled}.`,
            );
          }
          const bytes = new Uint8Array(entry.filled);
          let at = 0;
          for (const part of entry.parts) {
            bytes.set(part, at);
            at += part.byteLength;
          }
          const handle: ResourceHandle = {
            ref,
            mediaKind: entry.declaration.mediaKind,
            byteLength: entry.declaration.byteLength,
            label: entry.declaration.label,
          };
          // 原子：published 里出现的那一刻才可读。
          published.set(ref.id, { handle, bytes });
          publishedBytes += bytes.byteLength;
          entry.published = true;
          staged.delete(ref.id);
          return handle;
        },
        discard(): void {
          staged.delete(ref.id);
        },
      };
    },

    inspect(ref: ExactRef<"resource">): ResourceHandle | undefined {
      return published.get(ref.id)?.handle;
    },

    read(ref: ExactRef<"resource">, offset: number, length?: number): ResourceChunk {
      const held = published.get(ref.id);
      if (held === undefined) {
        // 未发布的块读不成正式资源——这是本块最要紧的一条。
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "That resource is not published; a staged block cannot be read as a finished resource.",
        );
      }
      if (!Number.isInteger(offset) || offset < 0 || offset > held.bytes.byteLength) {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "That read offset is out of range.");
      }
      const want = Math.min(length ?? limits.maxChunkBytes, limits.maxChunkBytes);
      const end = Math.min(offset + want, held.bytes.byteLength);
      return {
        offset,
        bytes: held.bytes.subarray(offset, end),
        done: end >= held.bytes.byteLength,
      };
    },
  };

  return store;
}
