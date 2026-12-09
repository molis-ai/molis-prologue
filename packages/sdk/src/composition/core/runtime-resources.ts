/**
 * **句柄上「把外面的东西收进来」那一族：解析资源与文档、从资料来源提取与建索引、发现技能。**
 *
 * 从 `createRuntime` 的字面量里搬出来的，函数体原样；各自读 `RuntimeScope`。
 */

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import {
  type Chunk,
  type IndexBuild,
  DEFAULT_SOURCE_INGEST_PARALLEL,
  chunkText,
  extractFromSource,
} from "../../source/core/index.js";
import { discoverSkills, type DiscoveryIndex } from "../../skill/core/index.js";
import { type ExactRef, createPrologueError, sniffMediaType } from "../../kernel/core/index.js";
import { assertAssembled } from "../../runtime/core/index.js";
import { type DocumentParser, pickParser, parseDocument, readAllBytes } from "../../resource/core/index.js";

/**
 * 像不像文本：没有 NUL、也没有别的 C0 控制字符（制表、换行、回车、换页、垂直制表与 ESC——终端日志里的颜色码——除外），
 * 而且整份是合法 UTF-8。只用来给认不出的字节定一个最弱的类型，判错了也只是交给文本解析器去说「解不出」。
 */
function looksLikeText(bytes: Uint8Array): boolean {
  for (const byte of bytes) {
    if (byte < 0x20 && !(byte >= 0x09 && byte <= 0x0d) && byte !== 0x1b) return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * 类型认不出时定一个（113-7 OM-C12）：整份是合法 UTF-8 且没有 NUL 就是 `text/plain`，照常交给装上的解析器挑——
 * **这里不解码**，解不解、怎么解（BOM、空文件、坏序列）归那个解析器（如 `createBasicTextDocumentParser()`）。
 * 不是文本的照旧说认不出、不猜：猜错了解析器会把一份别的东西当成 PDF 读，而读出来的「文本」看起来像文本。
 */
function typeOfUnknown(bytes: Uint8Array, unknown: string): string {
  if (looksLikeText(bytes)) return "text/plain";
  throw createPrologueError("RESOURCE_PARSER_UNAVAILABLE", unknown);
}

/**
 * 挑解析器；没有认这种类型的就照合同报不可用、解析次数为零。纯文本那一种多提一句官方默认件（`D-46`）：
 * 「没装文本解析器」是最常见的那一种漏装。
 */
function parserFor(parsers: readonly DocumentParser[], mediaType: string): DocumentParser {
  try {
    return pickParser(parsers, mediaType);
  } catch (error) {
    if (mediaType !== "text/plain") throw error;
    throw createPrologueError(
      "RESOURCE_PARSER_UNAVAILABLE",
      "Nothing on this build parses text/plain; nothing was parsed. " +
        "Assemble a text parser in slots[\"document-parser\"] (for example createBasicTextDocumentParser()).",
    );
  }
}

export async function runtimeParseResource(
  scope: Pick<RuntimeScope, "runtimeConfig" | "cells" | "resources" | "documentParsers">,
  request: Parameters<Runtime["parseResource"]>[0],
): Promise<{
      readonly ref: ExactRef<"resource">;
      readonly text: string;
      readonly truncated: boolean;
      readonly pages: number | undefined;
    }> {
  const { runtimeConfig, cells, resources, documentParsers } = scope;

  assertReady(cells);
  const held = resources.inspect(request.ref);
  if (held === undefined) {
    throw createPrologueError(
      "RESOURCE_NOT_PUBLISHED",
      "That resource is not published; nothing was parsed.",
    );
  }
  /*
   * **挑解析器在读字节之前。** 读完再说不认识，白读了一份可能几十兆的正文。类型认不出的，能走的只有 `text/plain`
   * 那一条：没装认它的解析器就先说不可用、一个字节都不读；装了才读、看过字节确认是文本再交给它
   * （照样按 `config.resource.parse.maxBytes` 整份失败，不给半份）。
   */
  const known = held.mediaType === undefined ? undefined : pickParser(documentParsers, held.mediaType);
  if (held.mediaType === undefined && !documentParsers.some((one) => one.mediaTypes.includes("text/plain"))) {
    throw createPrologueError(
      "RESOURCE_PARSER_UNAVAILABLE",
      "This build cannot tell what kind of bytes that resource holds, and nothing on it parses text/plain; " +
        "nothing was read or parsed. If it is text, assemble a text parser in slots[\"document-parser\"] " +
        "(for example createBasicTextDocumentParser()).",
    );
  }
  const bytes = await readAllBytes(resources, request.ref, runtimeConfig.resource.parse.maxBytes);
  const mediaType = held.mediaType
    ?? typeOfUnknown(bytes, "This build cannot tell what kind of bytes that resource holds; nothing was parsed.");
  const parsed = await parseDocument({
    parser: known ?? parserFor(documentParsers, mediaType),
    bytes,
    mediaType,
    limits: runtimeConfig.resource.parse,
  });
  /*
   * 结果是**派生资源**，父亲就是刚才那一份。这一条比文件那条干净：
   * 父亲本来就在库里，不用先把它收进来。
   */
  const staged = resources.stageDerived(
    {
      mediaKind: "text",
      byteLength: new TextEncoder().encode(parsed.text).byteLength,
      label: `text from ${held.label}`,
    },
    /*
     * **`output` 不是 `preview`**：抽出来的文字是一份新东西，不是
     * 原件的缩略版。
     *
     * SDK 自己不按这个标签分叉——它是**读给上面看的**：审计的时候
     * 「这段文字是从哪来的」和「这张缩略图是哪张的缩略图」是两件事。
     */
    { parent: request.ref, kind: "output" },
  );
  staged.write(new TextEncoder().encode(parsed.text));
  const published = staged.publish();
  return {
    ref: published.ref,
    text: parsed.text,
    truncated: parsed.truncated,
    pages: parsed.pages,
  };
}

export async function runtimeParseDocument(
  scope: Pick<
    RuntimeScope,
    | "input"
    | "assembled"
    | "runtimeConfig"
    | "cells"
    | "resources"
    | "documentParsers"
  >,
  request: Parameters<Runtime["parseDocument"]>[0],
): Promise<{
      readonly ref: ExactRef<"resource">;
      readonly text: string;
      readonly truncated: boolean;
      readonly pages: number | undefined;
    }> {
  const { input, assembled, runtimeConfig, cells, resources, documentParsers } = scope;

  assertReady(cells);
  assertAssembled(assembled, "workspace", "Parsing a document");
  /*
   * **一次读**（113-7 OM-C12）：最多读到 `config.resource.parse.maxBytes`，类型、大小、摘要和正文同一次拿到。原来先读
   * 一个字节探类型、再整份读一遍——而 Host 每读一次都要把整份流一遍算摘要，同一份文件被走了两遍。
   * 超上限的仍整份失败、解析次数为零，不给半份。
   */
  const max = runtimeConfig.resource.parse.maxBytes;
  const whole = await input.host.readBytes({
    rootRef: request.rootRef,
    path: request.path,
    offset: 0,
    length: max,
  });
  if (whole.totalBytes > max) {
    throw createPrologueError(
      "RESOURCE_LIMIT_EXCEEDED",
      `"${request.path}" is over the ${String(max)}-byte ceiling for parsing; nothing was parsed.`,
    );
  }
  /*
   * Host 只按扩展名认几种（图片、PDF）；它认不出时按**头几个字节**再认一次（同一份 `sniffMediaType`）。两样都认不出：
   * 类文本按 `text/plain` 挑解析器，别的照旧说认不出、不猜。没装认它的解析器（含槽被关掉）就照合同报不可用。
   */
  const mediaType = whole.mediaType ?? sniffMediaType(whole.bytes)
    ?? typeOfUnknown(whole.bytes, `This build cannot tell what kind of file "${request.path}" is; nothing was parsed.`);
  const parsed = await parseDocument({
    parser: parserFor(documentParsers, mediaType),
    bytes: whole.bytes,
    mediaType,
    limits: runtimeConfig.resource.parse,
  });

  /*
   * 结果**发布成派生资源**，挂上血缘：它是从哪一份原件来的，
   * 事后查得到。原件先收进来——不然这条派生边没有父亲可挂。
   */
  const originalRef = resources.adoptHostBytes(
    {
      // 原件的字节**留在 Host 里**：一份四十页的 PDF 不该为了挂
      // 一条血缘边被整个搬进 JavaScript。
      stageId: `document:${request.rootRef.id}:${request.path}`,
      byteLength: whole.totalBytes,
      digest: whole.digest,
      label: request.path,
      mediaType,
    },
    async (offset: number, length: number) => {
      const chunk = await input.host.readBytes({
        rootRef: request.rootRef,
        path: request.path,
        offset,
        length,
      });
      return {
        bytes: chunk.bytes,
        done: offset + chunk.bytes.byteLength >= chunk.totalBytes,
      };
    },
    // 磁盘上的原文件不归资源账管——**回收不删用户的文件**。
    async () => undefined,
  );
  resources.publishHostBytes(originalRef);

  const text = new TextEncoder().encode(parsed.text);
  // 抽出来的文本是**产出**不是预览：预览那一档是「同一份东西的
  // 另一种看法」，而这一份是从原件里取出来的新东西。
  const stage = resources.stageDerived(
    {
      mediaKind: "text",
      byteLength: text.byteLength,
      label: `${request.path} (text)`,
    },
    { parent: originalRef, kind: "output" },
  );
  stage.write(text);
  const handle = stage.publish();
  return {
    ref: handle.ref,
    text: parsed.text,
    truncated: parsed.truncated,
    pages: parsed.pages,
  };
}

export async function runtimeExtractFromSource(
  scope: Pick<RuntimeScope, "input" | "cells" | "usage" | "sources">,
  { citation, prompt, limits, cancelled }: Parameters<Runtime["extractFromSource"]>[0],
) {
  const { input, cells, usage, sources } = scope;

  assertReady(cells);
  if (input.extractor === undefined) {
    /*
     * **没装就是没有。**
     *
     * 退回去把整页交出去是这一册明确不学的那件事——它悄悄改变
     * 了披露量，而人批准的是「抓一页、抽一句」。
     */
    throw createPrologueError(
      "SOURCE_EXTRACT_FAILED",
      "This runtime has no extractor; the page was not injected instead.",
    );
  }
  return extractFromSource({
    registry: sources,
    citation,
    prompt,
    extract: input.extractor,
    /*
     * **这一次抽取的 token 进这次 Run 的用量。**
     *
     * 记的是同一本账——另开一本的话，「这一跑一共花了多少」会
     * 少掉抽取那一截，而它是真花掉的。
     */
    noteUsage: (receipt) => usage.record(receipt),
    // 分段抽是好几次调用：每一段发出前问一次预算，耗尽就停（已花的上面照样记了）。
    beforeWindow: () => usage.assertCanDispatch(),
    ...(limits === undefined ? {} : { limits }),
    ...(cancelled === undefined ? {} : { cancelled }),
  });
}

/**
 * 把授权根里一个目录（含子目录，守忽略规则）吃成一版索引（113-7 OM-C12）。
 *
 * - **递归，列一层读一层**：按层走（不用调用栈递归），每列出一层就把这一层的文件读完再列下一层；块数超过
 *   `maxChunks` 就**同时停列、停读**，`build` 只收前面那么多、回执标 `truncated`——不静默丢，也不把整棵树列完。
 *   被忽略的目录（`node_modules/`、`dist/`……）列都不列；`.git` 无条件不进（硬底线 #2 的 `.git` 核心对象，不靠可配的忽略名单）。
 * - **整份读**（到 Host 的 2 MiB 读上限）：长过 `config.source.maxChunkChars` 的文件用 `chunkText` 切成块，块号
 *   `路径#n`；不长的一份一块、块号就是路径。读时不替模型记「看过」（`observe: false`）——摄入不是模型读过这份文件。
 * - **有界并发**：一层里同时读 `config.source.maxParallelReads` 份（装配根夹到 `1..64`）。
 * - **单个文件读不了就跳过**（二进制、太大、符号链接逃逸、读到一半没了），计进回执的 `skipped`，不让整次失败。
 *   **根本身不可用了**（撤根、目录没了、Host 断了）、取消、Runtime 关了，照实抛出，**不建一版更少的**（底线 #4）；
 *   同层别的读跟着停。
 */
/** 只说「这一份」的错误：跳过它，不必再问根还在不在。 */
const ONE_FILE_ONLY: ReadonlySet<string> = new Set([
  "WORKSPACE_NOT_TEXT",
  "WORKSPACE_TOO_LARGE",
  "WORKSPACE_IS_DIRECTORY",
  "WORKSPACE_PATH_HIDDEN",
]);

export async function runtimeIngestSourceFrom(
  scope: Pick<RuntimeScope, "assembled" | "cells" | "workspace" | "sources" | "runtimeConfig">,
  request: Parameters<Runtime["ingestSourceFrom"]>[0],
): Promise<IndexBuild> {
  const { assembled, cells, workspace, sources, runtimeConfig } = scope;

  assertReady(cells);
  assertAssembled(assembled, "workspace", "Ingesting a source");
  const reader = workspace.reader(
    request.rootRef,
    workspace.ignoreFor(request.rootRef),
    { observe: false },
  );
  const limits = runtimeConfig.source;
  const width = limits.maxParallelReads ?? DEFAULT_SOURCE_INGEST_PARALLEL;
  const top = request.dir ?? ".";
  const checkLive = (): void => {
    if (request.signal?.aborted === true) {
      throw createPrologueError("CANCELLED", "That ingest was cancelled; no new index version was built.");
    }
    assertReady(cells);
  };
  /*
   * 一份文件或一层子目录失败时，分清「这一份不行」和「根不行了」。只有说的明明白白是**这一份**的错误（不是文本、
   * 太大、是目录、硬敏感）直接跳过；别的——`ROOT_*`（文件没了和根没了是同一个码）、Host 传输断、说不清的——
   * 再列一次起点：起点也列不出就是根不可用，照实抛、不建一版更少的（多问一次 Host 只发生在失败路径上）。
   */
  const rootStillThere = async (error: unknown): Promise<void> => {
    checkLive();
    const code = (error as { code?: unknown } | undefined)?.code;
    if (code === "CANCELLED" || code === "RUNTIME_NOT_READY") throw error;
    if (typeof code === "string" && ONE_FILE_ONLY.has(code)) return;
    await reader.list({ path: top });
  };
  // Host 按大小写不敏感的文件系统也挡 `.git`（`.GIT` 在那上面就是同一个目录）。
  const isGit = (path: string): boolean => path.split("/").pop()?.toLowerCase() === ".git";

  const chunks: Chunk[] = [];
  let skipped = 0;
  const dirs = [top];
  for (let next = 0; next < dirs.length && chunks.length <= limits.maxChunks; next++) {
    checkLive();
    let listed: Awaited<ReturnType<typeof reader.list>>;
    try {
      listed = await reader.list({ path: dirs[next]! });
    } catch (error) {
      // 起点列不出是调用方点错了（或根不可用），照实失败；下面某一层列不出只跳过那一层。
      if (next === 0) throw error;
      await rootStillThere(error);
      skipped += 1;
      continue;
    }
    const files: string[] = [];
    for (const entry of listed.entries) {
      if (isGit(entry.path)) continue;
      if (entry.kind === "file") files.push(entry.path);
      else if (entry.kind === "dir") dirs.push(entry.path);
    }
    // 这一层按文件顺序放回：并发读完的先后不改变块的顺序，同一棵树每次建出同一版。
    const perFile: (readonly Chunk[] | undefined)[] = new Array(files.length);
    let cursor = 0;
    let taken = chunks.length;
    // 一个 worker 碰上要整次失败的错误，同层别的 worker 也停：不再向一个已经不可用的根发读。
    let stopped = false;
    const worker = async (): Promise<void> => {
      try {
        // 多收一块就够 `build` 判出 `truncated`，不必把剩下的文件都读完。
        while (!stopped && cursor < files.length && taken <= limits.maxChunks) {
          checkLive();
          const index = cursor++;
          const path = files[index]!;
          try {
            const file = await reader.read({ path, forEdit: true });
            // 出处就是根内的相对路径。**不带绝对路径**——那是 Host 的内部事实。
            const pieces = file.text.length <= limits.maxChunkChars
              ? [{ id: path, text: file.text, origin: path }]
              : chunkText(file.text, path, { maxChunkChars: limits.maxChunkChars, maxChunks: limits.maxChunks });
            perFile[index] = pieces;
            taken += pieces.length;
          } catch (error) {
            await rootStillThere(error);
            skipped += 1;
          }
        }
      } catch (error) {
        stopped = true;
        throw error;
      }
    };
    await Promise.all(Array.from({ length: Math.min(width, Math.max(files.length, 1)) }, worker));
    checkLive();
    for (const one of perFile) if (one !== undefined) chunks.push(...one);
  }
  const build = await sources.build({ ref: request.sourceRef, chunks });
  return Object.freeze({ ...build, skipped });
}

export async function runtimeDiscoverSkillsIn(
  scope: Pick<RuntimeScope, "assembled" | "runtimeConfig" | "cells" | "workspace">,
  rootRef: ExactRef<"authorized-root">,
  options: { readonly dirs?: readonly string[] } = {},
): Promise<DiscoveryIndex> {
  const { assembled, runtimeConfig, cells, workspace } = scope;

  assertReady(cells);
  assertAssembled(assembled, "workspace", "Discovering skills");
  // 发现 SKILL.md 只是索引元数据，不是模型读过该文件——不污染 read-before-edit 观察账。
  const reader = workspace.reader(rootRef, workspace.ignoreFor(rootRef), { observe: false });
  return discoverSkills({
    maxSummaryChars: runtimeConfig.skill.maxSummaryChars,
    // **唯一的入口是「读」。** 结构上就跑不了 payload。
    read: async (dir) => {
      // 整份读（到 Host 的 2 MiB 上限），不是整份读上限那一截前段：一份 SKILL.md 只读到前段就会当成整份装进来。
      const whole = async (path: string): Promise<string> => (await reader.read({ path, forEdit: true })).text;
      const listed = await reader.list({ path: dir });
      const files: { path: string; text: string }[] = [];
      for (const entry of listed.entries) {
        // 一层子目录：约定是 `<dir>/<名字>/SKILL.md`。
        if (entry.kind === "dir") {
          const inner = await reader.list({ path: entry.path });
          for (const child of inner.entries) {
            if (
              child.kind === "file" &&
              /(?:^|\/)SKILL\.md$/i.test(child.path)
            ) {
              files.push({ path: child.path, text: await whole(child.path) });
            }
          }
        } else if (/(?:^|\/)SKILL\.md$/i.test(entry.path)) {
          files.push({ path: entry.path, text: await whole(entry.path) });
        }
      }
      return files;
    },
    ...(options.dirs === undefined ? {} : { dirs: options.dirs }),
    // 遵守忽略规则：被忽略的依赖目录里那些 SKILL.md 不出现。
    // **和这一份根上其他所有读用同一份快照**——发现和搜索看见
    // 不同的世界，就说不清模型到底能看见哪些文件了。
    ignore: workspace.ignoreFor(rootRef),
  });
}
