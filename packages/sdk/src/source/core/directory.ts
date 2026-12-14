import { createPrologueError, globToRegExp, type ExactRef } from "../../kernel/core/index.js";
import { beginSourceRead, DEFAULT_SOURCE_INGEST_PARALLEL, DEFAULT_SOURCE_LIMITS, type Chunk, type IndexBuild,
  type SourceInput, type SourceLimits, type SourceRegistry } from "./source.js";
import { takeChunks } from "./ingest.js";

interface DirectoryReader {
  list(path: string): Promise<readonly { readonly kind: "file" | "dir"; readonly path: string }[]>;
  read(path: string): Promise<string>;
}

/** 只说「这一份」的错误：跳过它，不必再问根还在不在。 */
const ONE_FILE_ONLY: ReadonlySet<string> = new Set([
  "WORKSPACE_NOT_TEXT",
  "WORKSPACE_TOO_LARGE",
  "WORKSPACE_IS_DIRECTORY",
  "WORKSPACE_PATH_HIDDEN",
]);

/** Directory selection, bounded walking, deterministic chunk identity and version handoff have one owner. */
export async function ingestDirectory(input: {
  readonly sources: Pick<SourceRegistry, "get" | "build">;
  readonly definition: SourceInput;
  readonly ref: ExactRef<"source">;
  readonly top: string;
  readonly limits: SourceLimits;
  readonly reader: DirectoryReader;
  readonly assertActive: () => void;
}): Promise<IndexBuild> {
  const { reader, ref, limits, top, sources, definition } = input;
  const { assertCurrent } = beginSourceRead(sources, ref, "local-directory");
  const width = limits.maxParallelReads ?? DEFAULT_SOURCE_INGEST_PARALLEL;
  const maxDirectories = limits.maxDirectories ?? DEFAULT_SOURCE_LIMITS.maxDirectories ?? Infinity;
  const includes = definition.include?.map(globToRegExp);
  const excludes = definition.exclude?.map(globToRegExp) ?? [];
  const checkLive = (): void => {
    input.assertActive();
    assertCurrent();
  };
  const rootStillThere = async (error: unknown): Promise<void> => {
    checkLive();
    const code = (error as { code?: unknown } | undefined)?.code;
    if (code === "CANCELLED" || code === "RUNTIME_NOT_READY") throw error;
    if (typeof code === "string" && ONE_FILE_ONLY.has(code)) return;
    await reader.list(top);
    checkLive();
  };
  // Host 按大小写不敏感的文件系统也挡 `.git`（`.GIT` 在那上面就是同一个目录）。
  const isGit = (path: string): boolean => path.split("/").pop()?.toLowerCase() === ".git";

  const chunks: Chunk[] = [];
  let skipped = 0;
  let truncated = false;
  const reasons: Partial<Record<keyof NonNullable<IndexBuild["skippedByReason"]>, number>> = {};
  const skip = (reason: keyof typeof reasons) => {
    skipped++;
    reasons[reason] = (reasons[reason] ?? 0) + 1;
  };
  const excludeDirectory = (path: string) => excludes.some(re => re.test(path) || re.test(path + "/"));
  const parts = top.split("/");
  if (parts.some((part, i) => isGit(part) || excludeDirectory(parts.slice(0, i + 1).join("/")))) {
    throw createPrologueError("SOURCE_INGEST_DENIED", "The requested directory is excluded from this source.");
  }
  const dirs = [top];
  for (let next = 0; next < dirs.length; next++) {
    if (chunks.length >= limits.maxChunks || next >= maxDirectories) {
      truncated = true;
      break;
    }
    checkLive();
    let listed: Awaited<ReturnType<typeof reader.list>>;
    try {
      listed = await reader.list(dirs[next]!);
    } catch (error) {
      // 起点列不出是调用方点错了（或根不可用），照实失败；下面某一层列不出只跳过那一层。
      if (next === 0) throw error;
      await rootStillThere(error);
      skip("directory");
      continue;
    }
    checkLive();
    const files: string[] = [];
    for (const { path, kind } of listed) {
      if (isGit(path) || (kind === "dir" ? excludeDirectory(path) : excludes.some(re => re.test(path)))) continue;
      if (kind === "file") {
        if (!includes || includes.some(re => re.test(path))) files.push(path);
      } else if (dirs.length < maxDirectories) {
        dirs.push(path);
      } else {
        truncated = true;
      }
    }
    // 这一层按文件顺序放回：并发读完的先后不改变块的顺序，同一棵树每次建出同一版。
    const perFile: (readonly Chunk[] | undefined)[] = new Array(files.length);
    let cursor = 0;
    let taken = chunks.length;
    // 一个 worker 碰上要整次失败的错误，同层别的 worker 也停：不再向一个已经不可用的根发读。
    let stopped = false;
    const worker = async (): Promise<void> => {
      try {
        // Each in-flight file reserves one chunk until its actual size is known.
        while (!stopped && cursor < files.length && taken < limits.maxChunks) {
          taken++;
          checkLive();
          const index = cursor++;
          const path = files[index]!;
          try {
            const text = await reader.read(path);
            checkLive();
            const id = path.replaceAll("#", "##");
            const pieces = text.length <= limits.maxChunkChars
              ? [{ id, text, origin: path }]
              : takeChunks(text, path, limits, limits.maxChunks - chunks.length + 1)
                .map((chunk, i) => ({ ...chunk, id: id + "#" + i }));
            perFile[index] = pieces;
            taken += pieces.length - 1;
          } catch (error) {
            taken--;
            await rootStillThere(error);
            const code = (error as { code?: unknown } | undefined)?.code;
            skip(code === "WORKSPACE_NOT_TEXT" ? "binary" : code === "WORKSPACE_TOO_LARGE" ? "too-large" : "unreadable");
          }
        }
      } catch (error) {
        stopped = true;
        throw error;
      }
    };
    const readers = Math.min(width, files.length, limits.maxChunks - chunks.length);
    await Promise.all(Array.from({ length: readers }, worker));
    checkLive();
    if (cursor < files.length) truncated = true;
    for (const one of perFile) {
      if (!one) continue;
      for (const chunk of one) {
        if (chunks.length > limits.maxChunks) break;
        chunks.push(chunk);
      }
    }
  }
  checkLive();
  const build = sources.build({ ref, chunks });
  return Object.freeze({ ...build, skipped, skippedByReason: Object.freeze(reasons), ...(truncated && { truncated }) });
}
