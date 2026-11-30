/**
 * **句柄上「把外面的东西收进来」那一族：解析资源与文档、从资料来源提取与建索引、发现技能。**
 *
 * 从 `createRuntime` 的字面量里搬出来的，函数体原样；各自读 `RuntimeScope`。
 */

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import { extractFromSource, type IndexBuild } from "../../source/core/index.js";
import { discoverSkills, type DiscoveryIndex } from "../../skill/core/index.js";
import { type ExactRef, createPrologueError } from "../../kernel/core/index.js";
import { assertAssembled } from "../../runtime/core/index.js";
import { pickParser, parseDocument, readAllBytes } from "../../resource/core/index.js";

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
  if (held.mediaType === undefined) {
    /*
     * **认不出类型就不猜。** 猜错了解析器会把一份别的东西当成
     * PDF 读，而读出来的「文本」看起来像文本。
     */
    throw createPrologueError(
      "RESOURCE_PARSER_UNAVAILABLE",
      "This build cannot tell what kind of bytes that resource holds; nothing was parsed.",
    );
  }
  /*
   * **挑解析器在读字节之前。** 读完再说不认识，白读了一份可能几十
   * 兆的正文——而「解析次数为零」的承诺里，那一次读也该是零。
   */
  const parser = pickParser(documentParsers, held.mediaType);
  const bytes = await readAllBytes(resources, request.ref, runtimeConfig.resource.parse.maxBytes);
  const parsed = await parseDocument({
    parser,
    bytes,
    mediaType: held.mediaType,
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
   * **能力检查在读字节之前。**
   *
   * 读完再说不认识，白读了一份可能几十兆的文件——而「解析次数
   * 为零」的承诺里，那一次读也该是零。
   */
  const bytes = await input.host.readBytes({
    rootRef: request.rootRef,
    path: request.path,
    offset: 0,
    length: 1,
  });
  if (bytes.mediaType === undefined) {
    // **认不出类型就不猜。** 猜错了解析器会把一份别的东西当成
    // PDF 读，而读出来的「文本」看起来像文本。
    throw createPrologueError(
      "RESOURCE_PARSER_UNAVAILABLE",
      `This build cannot tell what kind of file "${request.path}" is; nothing was parsed.`,
    );
  }
  const parser = pickParser(documentParsers, bytes.mediaType);
  if (bytes.totalBytes > runtimeConfig.resource.parse.maxBytes) {
    /*
     * **拦在整份读之前。** 那一个字节的探针已经说了它有多大；
     * 读完再说太大，那份内存已经吃下去了。
     */
    throw createPrologueError(
      "RESOURCE_LIMIT_EXCEEDED",
      `"${request.path}" is over the ${String(runtimeConfig.resource.parse.maxBytes)}-byte ceiling for parsing; nothing was parsed.`,
    );
  }

  const whole = await input.host.readBytes({
    rootRef: request.rootRef,
    path: request.path,
    offset: 0,
    length: bytes.totalBytes,
  });
  const parsed = await parseDocument({
    parser,
    bytes: whole.bytes,
    mediaType: bytes.mediaType,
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
      mediaType: bytes.mediaType,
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

export async function runtimeIngestSourceFrom(
  scope: Pick<RuntimeScope, "assembled" | "cells" | "workspace" | "sources">,
  request: Parameters<Runtime["ingestSourceFrom"]>[0],
): Promise<IndexBuild> {
  const { assembled, cells, workspace, sources } = scope;

  assertReady(cells);
  assertAssembled(assembled, "workspace", "Ingesting a source");
  const reader = workspace.reader(
    request.rootRef,
    workspace.ignoreFor(request.rootRef),
  );
  const dir = request.dir ?? ".";
  const listed = await reader.list({ path: dir });
  const chunks = [];
  for (const entry of listed.entries) {
    if (entry.kind !== "file") {
      continue;
    }
    const path = entry.path;
    try {
      const file = await reader.read({ path });
      // 整份读只交了前段的（超过整份读上限）跳过，和原来一样：前段当整份进索引，搜到的就是半份文件。
      if (file.truncated) continue;
      // 出处就是根内的相对路径。**不带绝对路径**——那是 Host 的内部事实。
      chunks.push({ id: path, text: file.text, origin: path });
    } catch {
      // 读不了的（二进制、太大、符号链接逃逸）跳过。
      // 它们进不了索引，但**不该让整次摄入失败**。
    }
  }
  return sources.build({ ref: request.sourceRef, chunks });
}

export async function runtimeDiscoverSkillsIn(
  scope: Pick<RuntimeScope, "assembled" | "runtimeConfig" | "cells" | "workspace">,
  rootRef: ExactRef<"authorized-root">,
  options: { readonly dirs?: readonly string[] } = {},
): Promise<DiscoveryIndex> {
  const { assembled, runtimeConfig, cells, workspace } = scope;

  assertReady(cells);
  assertAssembled(assembled, "workspace", "Discovering skills");
  const reader = workspace.reader(rootRef, workspace.ignoreFor(rootRef));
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
