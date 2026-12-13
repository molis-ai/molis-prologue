/**
 * **句柄上「把外面的东西收进来」那一族：解析资源与文档、从资料来源提取与建索引、发现技能。**
 *
 * 解析与派生由资源模块负责。这里连接 Runtime 的配置、时钟、生命周期与 Host。
 */

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import {
  ingestDirectory,
  type IndexBuild,
  extractWindows,
} from "../../source/core/index.js";
import { workspacePath } from "../../workspace/core/index.js";
import { discoverSkills, type DiscoveryIndex } from "../../skill/core/index.js";
import { type ExactRef, createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { assertAssembled } from "../../runtime/core/index.js";
import { parseResourceSource, parseWorkspaceSource } from "../../resource/core/index.js";

function parserInputs(scope: RuntimeScope) {
  return { resources: scope.resources, parsers: scope.documentParsers, limits: scope.runtimeConfig.resource.parse,
    now: scope.clockMs, ready: () => assertReady(scope.cells) };
}

export async function runtimeParseResource(scope: RuntimeScope, { ref }: Parameters<Runtime["parseResource"]>[0]) {
  return parseResourceSource(parserInputs(scope), ref);
}

export async function runtimeParseDocument(scope: RuntimeScope, { rootRef, path }: Parameters<Runtime["parseDocument"]>[0]) {
  assertReady(scope.cells);
  assertAssembled(scope.assembled, "workspace", "Parsing a document");
  return parseWorkspaceSource(parserInputs(scope), scope.input.host, rootRef, path);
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
  return extractWindows({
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
    settle: async receipt => usage.record(receipt, await input.host.readClock().then(clock => clock.wallTimeMs, () => undefined)),
    // 分段抽是好几次调用：每一段发出前问一次预算，耗尽就停（已花的上面照样记了）。
    beforeWindow: () => usage.assertCanDispatch(),
    ...(limits === undefined ? {} : { limits }),
    ...(cancelled === undefined ? {} : { cancelled }),
  });
}

export async function runtimeIngestSourceFrom(
  scope: Pick<RuntimeScope, "assembled" | "cells" | "workspace" | "sources" | "sourceDirectory" | "runtimeConfig">,
  request: Parameters<Runtime["ingestSourceFrom"]>[0],
): Promise<IndexBuild> {
  const { assembled, cells, workspace, sources, runtimeConfig } = scope;
  assertReady(cells);
  assertAssembled(assembled, "workspace", "Ingesting a source");
  const ref = { ...request.sourceRef };
  const root = { ...request.rootRef };
  const definition = scope.sourceDirectory(ref, root);
  const reader = workspace.reader(root, workspace.ignoreFor(root), { observe: false });
  const { signal } = request;
  return ingestDirectory({
    sources, definition, ref, limits: runtimeConfig.source,
    top: workspacePath(workspace.get(root)?.workingDirectory ?? ".", request.dir),
    reader: {
      list: async path => (await reader.list({ path, fromRoot: true })).entries,
      read: async path => (await reader.read({ path, fromRoot: true, forEdit: true })).text,
    },
    assertActive() {
      if (signal?.aborted) throw createPrologueError("CANCELLED", "Ingestion cancelled. No index version was published.");
      assertReady(cells);
    },
  });
}

export async function runtimeDiscoverSkillsIn(
  scope: Pick<RuntimeScope, "assembled" | "runtimeConfig" | "cells" | "workspace">,
  rootRef: ExactRef<"authorized-root">,
  options: { readonly dirs?: readonly string[] } = {},
): Promise<DiscoveryIndex> {
  const { assembled, runtimeConfig, cells, workspace } = scope;

  assertReady(cells);
  assertAssembled(assembled, "agent", "Discovering skills");
  assertAssembled(assembled, "workspace", "Discovering skills");
  // 发现 SKILL.md 只是索引元数据，不是模型读过该文件——不污染 read-before-edit 观察账。
  const root = { ...rootRef };
  const ignore = workspace.ignoreFor(root);
  const reader = workspace.reader(root, ignore, { observe: false });
  const cwd = workspace.get(root)?.workingDirectory ?? ".";
  const problems: NonNullable<DiscoveryIndex["problems"]>[number][] = [];

  async function readEntry<T>(path: string, operation: () => Promise<T>): Promise<T | undefined> {
    assertReady(cells);
    try {
      return await operation();
    } catch (error) {
      if (!isPrologueError(error) || !["WORKSPACE_NOT_TEXT", "WORKSPACE_TOO_LARGE", "WORKSPACE_READ_FAILED",
        "WORKSPACE_IS_DIRECTORY", "ROOT_NOT_FOUND"].includes(error.code)) throw error;
      problems.push({ path, code: "unreadable" });
      return;
    } finally {
      assertReady(cells);
    }
  }
  const result = await discoverSkills({
    maxSummaryChars: runtimeConfig.skill.maxSummaryChars,
    async *read(dir) {
      assertReady(cells);
      const top = workspacePath(cwd, dir);
      if (!ignore.isVisible(top) && top !== ".") return;
      const listed = await reader.list({ path: top, fromRoot: true });
      async function* file(path: string) {
        if (!/(?:^|\/)SKILL\.md$/i.test(path)) return;
        const result = await readEntry(path, () => reader.read({ path, fromRoot: true, forEdit: true }));
        if (result) yield { path, text: result.text };
      }
      for (const { kind, path } of listed.entries) {
        if (kind === "file") yield* file(path);
        if (kind !== "dir") continue;
        const inner = await readEntry(path, () => reader.list({ path, fromRoot: true }));
        for (const child of inner?.entries ?? []) if (child.kind === "file") yield* file(child.path);
      }
    },
    ...(options.dirs === undefined ? {} : { dirs: options.dirs }),
    ignore,
  });
  assertReady(cells);
  return problems.length ? { ...result, problems: [...problems, ...result.problems ?? []] } : result;
}
