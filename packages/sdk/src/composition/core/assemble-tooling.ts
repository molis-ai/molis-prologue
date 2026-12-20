import { fetchWebPage, withStoredText, type ToolObservationScope } from "../../tool/core/index.js";
/**
 * **工具与写入口的接线。**
 *
 * 这里的东西都是**定义**：系统工具的共有依赖、工具调用器的构造点、写入口的构造点。
 * 装配时一次也不调用，所以排在最后，那时前面各相要的东西都已经备好。
 */

import { surfaceToolResources } from "../../ui-control/core/index.js";
import type { Runtime } from "./runtime.js";
import type { RuntimeScope, SharedToolScope, SharedToolDeps } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import { parseCharacterRef } from "../../character/core/index.js";
import { createMcpResourcePages, mcpUriStillOffered } from "../../mcp/core/index.js";
import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { assertAssembled, newInstanceId } from "../../runtime/core/index.js";
import type { RewindWorkspacePort, Session, LedgerSlice } from "../../session/core/index.js";
import {
  createWorkspaceMutator,
  workspacePath,
  WORKSPACE_COMMAND_KIND,
  type CommandReview,
  type PatchReview,
  type DigestRewindReview,
  type RewindReview,
  type WorkspaceMutator,
} from "../../workspace/core/index.js";
import { readAgentMode, resolveModeLimits } from "../../agent/core/index.js";
import { taskBoardSurface } from "./surfaces.js";
import { narrowerSandbox } from "../../agent/core/index.js";
import {
  type SystemToolAvailability, type ToolInvoker, type ToolRegistration,
  createToolInvoker, gatedByBroker, overlayFrozenToolCatalog,
  windowPictureMediaType,
} from "../../tool/core/index.js";
import { beginIntake } from "../../resource/core/index.js";
import type { EffectChain, EffectOrigin } from "../../effect-policy/core/index.js";

/**
 * 系统工具执行器和调用器共有的那几样依赖，以及工具调用器的构造点。
 *
 * 这两个都只是**定义**，装配时一次也不调用；它们要的东西（MCP、板、角色、各个面、
 * 句柄自己）都在前面各相里备好了。`runtime` 在这里只能晚读（`scope.runtime`）：句柄
 * 要等最后一步才建出来。
 */
export function assembleToolDeps(
  scope: Pick<
    RuntimeScope,
    | "boards"
    | "cells"
    | "characters"
    | "effects"
    | "ownerDeliveryEffects"
    | "effectTreePause"
    | "hooks"
    | "images"
    | "input"
    | "prepareCapacity"
    | "mcp"
    | "random"
    | "resources"
    | "runtime"
    | "runtimeConfig"
    | "speech"
    | "surfaceForTools"
    | "surfaceGuard"
    | "systemTools"
    | "tools"
    | "webSearch"
    | "workspace"
  >,
): Pick<RuntimeScope, "sharedSystemToolDeps" | "buildInvoker"> {
  const {
    input, runtimeConfig, cells, random, resources, effects, workspace, tools, systemTools,
    hooks, mcp, boards, images, webSearch, speech, surfaceForTools, characters,
  } = scope;

  /**
   * 系统工具执行器**共有的那几样**。
   *
   * 之前公开入口和 Agent 循环各建一份，于是接网页抓取的时候只接上了
   * 一边——**一个必须接上的东西，只有在唯一的构造点上才谈得上「一定
   * 接上」**。这个函数就是那个点。
   *
   * 跑起来才有的那几样（子任务派出、编排面、技能调用）不在这里：它们
   * 要冻住的配方和当前 Session，公开入口拿不到。
   */
  const sharedSystemToolDeps = (at: SharedToolScope): SharedToolDeps => {
    const pages = createMcpResourcePages({
      readChunk: (ref, offset, length) => resources.readChunk(ref, offset, length),
      byteLength: ref => resources.inspect(ref)?.byteLength,
      maxBytes: (at.observation ?? runtimeConfig.tool.observation).maxBytes,
      maxLines: (at.observation ?? runtimeConfig.tool.observation).maxLines,
      maxChunkBytes: runtimeConfig.resource.publish.maxChunkBytes,
    });
    /** 读的这一会儿对方清单变了：只有目标 uri 没了才算失败（断开了 `snapshotOf` 自己就报 `MCP_NOT_CONNECTED`）。 */
    const assertStillOffered = (then: ReturnType<typeof mcp.snapshotOf>, ref: Parameters<typeof mcp.snapshotOf>[0], uri: string): void => {
      if (!mcpUriStillOffered(then, mcp.snapshotOf(ref), uri)) {
        throw createPrologueError("MCP_NOT_CONNECTED", "That server stopped listing this resource while it was being read; nothing was returned.");
      }
    };
    return ({
    workspace,
    ...(at.rootRef && { noteRead: workspace.observedOn(at.rootRef).note }),
    rootRef: at.rootRef,
    /**
     * MCP 那一侧的资料和提示模板。**只念快照，不再连一次。**
     *
     * 快照是握手那一刻冻住的：现连一次的话，同一条 Run 里前后两轮
     * 看见的清单可能不一样，而模型会以为是自己记错了。
     */
    mcpResources: (which: string | undefined) =>
      mcp
        .list()
        .filter((one) => one.enabled && one.health === "connected"
          && (at.mcpConnections === undefined || at.mcpConnections.includes(one.id))
          && (which === undefined || one.id === which))
        .map((one) => {
          const snapshot = mcp.snapshotOf(one.ref);
          return {
            connection: one.id,
            resources: snapshot.resources,
            prompts: snapshot.prompts,
          };
        }),
    readMcpResource: async (held: { readonly connection: string; readonly uri: string;
      readonly resource?: string; readonly offset?: number; readonly maxBytes?: number }) => {
      if (at.mcpConnections !== undefined && !at.mcpConnections.includes(held.connection)) {
        throw createPrologueError("MCP_NOT_CONNECTED", "That MCP connection is not selected for this run; nothing was read.");
      }
      const connection = mcp.list().find((one) => one.id === held.connection);
      if (connection === undefined) {
        /*
         * **认不出连接名就明确失败**，不去别的连接上碰运气：两台
         * 服务器可以暴露同一个 uri，而它们的内容完全不同。
         */
        throw createPrologueError(
          "MCP_NOT_CONNECTED",
          `No MCP connection named "${held.connection}" is on this runtime.`,
        );
      }
      const snapshot = mcp.snapshotOf(connection.ref);
      if (held.resource !== undefined) {
        const page = await pages.read({ connection: held.connection, uri: held.uri, snapshot,
          resource: held.resource, offset: held.offset ?? 0,
          ...(held.maxBytes === undefined ? {} : { maxBytes: held.maxBytes }) });
        assertStillOffered(snapshot, connection.ref, held.uri);
        return page;
      }
      const read = await scope.runtime.readMcpResource({ ref: connection.ref, uri: held.uri });
      // 读的时候连接刷新过、重连过都不算失败；只有这个 uri 从对方清单里没了才算（113-7 OM-C10）。
      assertStillOffered(snapshot, connection.ref, held.uri);
      if (read.kind === "inline") return { text: read.text, mimeType: read.mimeType, dropped: read.dropped };
      pages.remember({ ref: read.ref, connection: held.connection, uri: held.uri, snapshot,
        mimeType: read.mimeType, dropped: read.dropped });
      /*
       * 第一次就点了页（`offset` / `max_bytes`）：直接交那一页，不让模型先白读一次引用再来翻。
       * 小到整份放得下的那种已经整份给了，用不着翻。
       */
      if (held.offset !== undefined || held.maxBytes !== undefined) {
        return pages.read({ connection: held.connection, uri: held.uri, snapshot, resource: read.ref.id,
          offset: held.offset ?? 0, ...(held.maxBytes === undefined ? {} : { maxBytes: held.maxBytes }) });
      }
      return { ref: read.ref.id, mimeType: read.mimeType, dropped: read.dropped };
    },
    /**
     * 模型伸得到的那块任务图。**接在这个唯一构造点上**，因为板不属于
     * 某一次 Run：一次 Run 里派出去的角色、下一次 Run、以及 App 自己，
     * 读写的都得是同一张。
     */
    board: taskBoardSurface({
      boards,
      characters,
      limits: at.boardLimits ?? runtimeConfig.orchestration.board,
      by: at.by ?? (() => undefined),
      ...(at.session === undefined ? {} : { session: at.session }),
      ...(at.name === undefined ? {} : { name: at.name }),
      ...(at.collaboration === undefined ? {} : { collaboration: at.collaboration }),
      ...(at.openStep === undefined ? {} : { open: at.openStep }),
      ...(at.reach === undefined ? {} : { reach: at.reach }),
      ...(at.bound === undefined ? {} : { bound: at.bound }),
      ...(at.sessionPresent === undefined ? {} : { sessionPresent: at.sessionPresent }),
      ...(scope.input.boardAccess === undefined ? {} : { access: scope.input.boardAccess }),
      now: async () => (await scope.runtime.readClock()).wallTimeMs,
    }),
    mutator: at.rootRef === undefined ? undefined : scope.runtime.createMutator({
      rootRef: at.rootRef,
      mode: "build" as const,
    }),
    pendings: effects.pendings,
    questionParent(run: string) {
      const at = boards.attemptOf({ kind: "run", id: run, revision: 1 });
      if (!at) return;
      const nodes = boards.get(at.board).nodes;
      const child = nodes.find(one => one.id === at.node && one.generation === at.generation);
      const parent = child?.parent && nodes.find(one => one.id === child.parent);
      return parent && parent.assignee?.kind === "session"
        ? { session: parent.assignee.id, generation: parent.generation } : undefined;
    },
    // 和开题那一边（效应链的等待账）同一份问卷上界：模型发的题按它核，App 答的也按它核。
    ...(runtimeConfig.tool.questionnaire === undefined ? {} : { questionnaireLimits: runtimeConfig.tool.questionnaire }),
    /**
     * 浏览器与桌面控制。**接在这个唯一构造点上**，理由和板一样：挂着
     * 的那台界面不属于某一次 Run——这一跑观察到的那一页，下一跑和 App
     * 自己看到的得是同一台。
     */
    /**
     * 模型那条路的出图。**和 `runtime.images` 是同一个 adapter**——
     * 这一项只是那个按钮，能力本身在模型那一册里。
     *
     * 没设默认配置就是这一项不可用：工具仍在闭集里，调用时照实报。
     */
    generateImage: async (wanted: Omit<Parameters<typeof images.generate>[0], "protocol" | "endpoint" | "credentialRef" | "model">, callId?: string) => {
      const held = images.defaults();
      if (held === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'Generating images needs this Runtime\'s image defaults; call runtime.images.useDefaults first.',
        );
      }
      /*
       * **`held` 放在后面。**
       *
       * 这是第四道，前三道已经拦住了：工具 schema 没声明这三个字段，Tool 那一层
       * 把没声明的键剥掉（模型递不进来）、`wanted` 的类型 `Omit` 掉了它们、
       * 执行器只逐字段取它认识的那几样。
       *
       * 所以这一句**单独拿掉现在不改变任何行为**，也就没有单独的用例钉
       * 它——写在这儿是因为它免费：将来谁把模型的参数原样透传进来，顺序
       * 反的那一版会让模型盖掉 provider、端点和钥匙，而那等于把选 provider
       * 和选钥匙的权力交给提示词。
       */
      return images.generate({ ...wanted, ...held }, at.toolUsage?.(callId), at.imageLimits);
    },
    /**
     * 模型那条路的网页搜索。**和 `runtime.webSearch` 是同一家 adapter**。
     *
     * 没设默认配置就是这一项不可用：工具仍在闭集里，调用时照实报。
     */
    webSearch: async (wanted: Omit<Parameters<typeof webSearch.search>[0], "protocol" | "endpoint" | "credentialRef">, callId?: string) => {
      const held = webSearch.defaults();
      if (held === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'Searching the web needs this Runtime\'s search defaults; call runtime.webSearch.useDefaults first.',
        );
      }
      // `held` 放在后面，理由和出图那条一模一样：模型不该盖得掉 provider、
      // 端点和钥匙。没声明的键在 Tool 那一层已被剥掉，这一句是免费的又一道。
      const signal = wanted.signal && held.signal
        ? AbortSignal.any([wanted.signal, held.signal])
        : wanted.signal ?? held.signal;
      return webSearch.search({ ...wanted, ...held, ...(signal === undefined ? {} : { signal }) }, at.toolUsage?.(callId));
    },
    /**
     * 模型那条路的说话与听写。**和 `runtime.speech` 是同一份 adapter。**
     *
     * 两样各自判各自的默认：只设了听写的构建，`speak` 仍照实报不可用。
     */
    speak: async (wanted: { readonly text: string; readonly voice?: string; readonly format?: "mp3" | "wav" | "opus" | "aac" | "flac" | "pcm"; readonly speed?: number }, callId?: string) => {
      const held = speech.speechDefaults();
      if (held === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'Speaking needs this Runtime\'s speech defaults; call runtime.speech.useSpeechDefaults first.',
        );
      }
      // `held` 在后面：模型不该盖得掉 provider、端点和钥匙。理由同出图。
      return speech.speak({ ...wanted, ...held }, at.toolUsage?.(callId));
    },
    transcribe: async (wanted: { readonly audio: ExactRef<"resource">; readonly language?: string; readonly hint?: string }, callId?: string) => {
      const held = speech.transcriptDefaults();
      if (held === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'Transcribing needs this Runtime\'s transcription defaults; call runtime.speech.useTranscriptDefaults first.',
        );
      }
      return speech.transcribe({ ...wanted, ...held }, at.toolUsage?.(callId));
    },
    surfaces: {
      control: surfaceForTools(at.uiLimits ?? runtimeConfig["ui-control"]),
      guard: scope.surfaceGuard,
      ...surfaceToolResources(resources),
      ...(at.uiLimits && { storedText: withStoredText }),
      limits: at.surfaceLimits ?? runtimeConfig.tool.surface,
      ...(at.onResultMeta === undefined ? {} : { onResultMeta: at.onResultMeta }),
    },
    ignore: at.ignore,
    now: () => scope.runtime.readClock(),
    /*
     * 抓一页公开网页。**走的是同一条出网路径**，只是通道标成 `web`
     * ——网页地址闸（回环、私网、链路本地、云元数据一律拒，不吃回环开关；
     * 明文只给 App 点了名的局域网主机）、重定向逐跳复核，这几条判据在出网那一侧
     * 只有一份，不在这儿再写一遍。
     *
     * 出网放行没开 `web` 的话，`prepareModelNetwork` 自己就拒了。
     */
    fetchPage: (url, timeoutMs = runtimeConfig.tool.maxTimeoutMs, signal) => {
      const pool = runtimeConfig.resource.publish;
      const inline = (at.observation ?? runtimeConfig.tool.observation).maxBytes;
      return fetchWebPage(input.host, url, { maxBytes: Math.max(inline, Math.min(pool.maxBytes, pool.maxTotalBytes)) }, timeoutMs, signal);
    },

    readImage: async (path: string, checkCall?: () => void) => {
      const rootRef = at.rootRef;
      if (rootRef === undefined) throw createPrologueError("TOOL_UNAVAILABLE", "This run has no authorized workspace to read an image from.");
      const assertActive = (): void => {
        assertReady(cells);
        checkCall?.();
      };
      assertActive();
      const root = workspace.get(rootRef);
      if (root === undefined) throw createPrologueError("ROOT_NOT_FOUND", "The workspace is no longer available.");
      const resolvedPath = workspacePath(root.workingDirectory, path);
      const limits = at.intakeLimits;
      // One read-image call takes in exactly one file, so both intake byte limits apply to it.
      const maxImageBytes = Math.min(at.maxImageBytes ?? Infinity, limits.maxItemBytes, limits.maxBatchBytes);
      if (input.host.intake !== undefined) {
        const batch = beginIntake({
          prepareCapacity: scope.prepareCapacity,
          intake: input.host.intake, store: resources, rootRef, assertActive,
          newId: () => `image-${newInstanceId()}`,
          // The Host checks this at open, before hashing or copying the file.
          limits: { ...limits, maxItemBytes: maxImageBytes },
          resourceLimits: runtimeConfig.resource.publish,
        });
        try {
          const item = await batch.add(resolvedPath);
          assertToolImageType(item.mediaType);
          await batch.publish();
          return { ref: item.ref.id, mediaType: item.mediaType, byteLength: item.byteLength, attach: item.ref };
        } catch (error) {
          if (batch.state === "open") await batch.cancel();
          throw error;
        }
      }

      // A Host without intake can still serve bounded reads from the original file.
      const head = await input.host.readBytes({ rootRef, path: resolvedPath, offset: 0, length: 1 });
      assertActive();
      assertToolImageType(head.mediaType);
      if (head.totalBytes > maxImageBytes) {
        throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", `The image exceeds the ${maxImageBytes} byte per-image limit.`);
      }
      const ref = resources.adoptHostBytes(
        {
          // 字节在 Host 里，这里只记它在哪、多大、是什么。
          stageId: `image:${rootRef.id}:${resolvedPath}`,
          byteLength: head.totalBytes,
          digest: head.digest,
          label: resolvedPath,
          mediaType: head.mediaType,
        },
        async (offset: number, length: number) => {
          const part = await input.host.readBytes({
            rootRef,
            path: resolvedPath,
            offset,
            length,
          });
          return {
            bytes: part.bytes,
            done: offset + part.bytes.byteLength >= part.totalBytes,
          };
        },
        // 磁盘上的原文件不归资源账管——**回收不删用户的文件**。
        async () => undefined,
      );
      resources.publishHostBytes(ref);
      return {
        ref: ref.id,
        mediaType: head.mediaType,
        byteLength: head.totalBytes,
      };
    },
  });
  };

  /**
   * @param tool 观察上限与池宽（`config.tool.observation` / `maxParallel`）。**不给就用 Runtime 那份。**
   *
   * 一次 Run 要能传自己那份：这条会话装的场景包配得动它（`tool` 那一
   * 组），而这里冻的时候只看得见 Runtime 级的——不收这个参数的话，包
   * 把上限调到 500 行，模型拿到的还是 200 行截断，而回执上写着 500。
   * @param runSystemTools 这一跑看到的闭集（没有根时工作区那几样标不可用）。**不给就用 Runtime 那份。**
   */
  const buildInvoker = (
    tool: Pick<typeof runtimeConfig.tool, "observation" | "maxParallel" | "maxImageBytes" | "maxTimeoutMs" | "quickTimeoutMs"> = runtimeConfig.tool,
    origin?: () => EffectOrigin | undefined,
    scopedEffects: EffectChain = effects,
    dynamicTools?: readonly ToolRegistration[],
    byOwner = false,
    runSystemTools: readonly SystemToolAvailability[] = systemTools,
    observationScope?: Omit<ToolObservationScope, "now">,
  ): ToolInvoker =>
    createToolInvoker({
      ...(origin === undefined ? {} : { origin }),
      // 这一跑所在的会话树里有结果未知的写时，改写类调用停在门口（`effect-tree-pause.ts`）。
      ...(origin === undefined ? {} : { paused: (action: { readonly name: string; readonly kind: string; readonly system: boolean }) => {
        const session = origin()?.session;
        // 内置投递那两样只在内置执行器答它时才算「只写投递队列」；App 的执行器答它，就当外部写。
        return session === undefined ? undefined : scope.effectTreePause.pausedNotice(session, { ...action, system: action.system && byOwner });
      } }),
      // A subagent's character is named by its id; one that does not exist fails before the dispatch is reviewed.
      precheck: (name, args) => {
        if (name !== "dispatch-subagent" || typeof args.character !== "string") return;
        const ref = parseCharacterRef(args.character);
        if (ref === undefined) return;
        try {
          characters.resolve(ref);
        } catch {
          const known = characters.list().map((one) => one.ref.id);
          throw createPrologueError(
            "CHARACTER_NOT_FOUND",
            `There is no character "${args.character}"${known.length ? `; use one of: ${known.join(", ")}` : ""}. Nothing was dispatched.`,
          );
        }
      },
      /*
       * **在这里冻一份。**
       *
       * 每次建调用器都拍一份新快照，所以一次 Run 从头到尾用的是它开跑
       * 那一刻的定义；登记表后来怎么改，都改不动正在跑的这一次。
       */
      catalog: overlayFrozenToolCatalog(tools.freeze(), dynamicTools ?? []),
      effects: !byOwner ? scopedEffects : Object.freeze<EffectChain>({
        ...scopedEffects,
        async dispatch(ref, request) {
          const current = scopedEffects.get(ref);
          const isOwnerDelivery = current !== undefined && current.proposal.executor !== "app" &&
            current.proposal.kind === "local_write" && current.proposal.subject.what === "tool" &&
            (current.proposal.subject.name === "session-send" || current.proposal.subject.name === "session-inject");
          if (isOwnerDelivery) scope.ownerDeliveryEffects.add(ref.id);
          try { return await scopedEffects.dispatch(ref, request); }
          finally { if (isOwnerDelivery) scope.ownerDeliveryEffects.delete(ref.id); }
        },
      }),
      ...(observationScope && { observationScope: { ...observationScope, now: async () => (await scope.runtime.readClock()).wallTimeMs } }),
      prepareCapacity: scope.prepareCapacity,
      resources,
      maxImageBytes: tool.maxImageBytes ?? Infinity,
      maxTimeoutMs: tool.maxTimeoutMs,
      quickTimeoutMs: tool.quickTimeoutMs,
      observation: tool.observation,
      ...(tool.maxParallel === undefined ? {} : { maxParallel: tool.maxParallel }),
      allowed: byOwner ? runSystemTools : gatedByBroker(runSystemTools),
      hooks,
      /*
       * 没有钥匙的非幂等调用靠它区分两次调用。
       *
       * 不给的话，两个参数一样的非幂等调用会算出同一个指纹，第二次
       * 撞上派出栅栏——而非幂等的意思恰恰是「每次都是新的一笔」。
       */
      newNonce: () => {
        cells.nextId += 1;
        return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
      },
      holdWindowPicture: (bytes, mediaType, assertOpen) => holdWindowPictureBytes(scope, bytes, mediaType, assertOpen),
    });
  return {
    sharedSystemToolDeps,
    buildInvoker,
  };
}

function assertToolImageType(mediaType: string | undefined): asserts mediaType is string {
  if (windowPictureMediaType(mediaType) === undefined) {
    throw createPrologueError("WORKSPACE_READ_FAILED",
      `That file is not a supported image (${mediaType ?? "unrecognised type"}). Use PNG, JPEG or WebP.`);
  }
}

async function holdWindowPictureBytes(
  scope: Pick<RuntimeScope, "input" | "resources">,
  bytes: Uint8Array,
  /** 调用器按头几个字节认出来的类型（PNG / JPEG / WebP）。Host 暂存那条路由 Host 自己再认一遍。 */
  mediaType: string,
  assertOpen: () => void,
): Promise<ExactRef<"resource">> {
  const stageId = `window-${newInstanceId()}`;
  const intake = scope.input.host.intake;
  if (intake !== undefined) {
    const receipt = await intake.holdBytes({ stageId, bytes });
    let ref: ExactRef<"resource"> | undefined;
    try {
      assertOpen();
      ref = scope.resources.adoptHostBytes(
        {
          stageId,
          byteLength: receipt.byteLength,
          digest: receipt.digest,
          label: "target window",
          mediaType: receipt.mediaType,
        },
        (offset, length) => intake.read({ stageId, offset, length }),
        async () => { await intake.destroy({ stageIds: [stageId] }); },
      );
      scope.resources.publishHostBytes(ref);
      return ref;
    } catch (error) {
      if (ref) await scope.resources.revoke(ref);
      else await intake.destroy({ stageIds: [stageId] });
      throw error;
    }
  }
  const ref = scope.resources.adoptHostBytes(
    { stageId, byteLength: bytes.byteLength, digest: "window", label: "target window", mediaType },
    async (offset, length) => {
      const slice = bytes.subarray(offset, Math.min(bytes.byteLength, offset + length));
      return { bytes: slice, done: offset + slice.byteLength >= bytes.byteLength };
    },
    async () => undefined,
  );
  try {
    scope.resources.publishHostBytes(ref);
    return ref;
  } catch (error) {
    await scope.resources.revoke(ref);
    throw error;
  }
}

/**
 * 写入口：回退用的那份、按发生顺序排的终态账，以及 `createMutator` 的构造点。
 *
 * 档位按**模式 ∩ Runtime 姿态 ∩ 装配**求交，只会更窄；Runtime 状态在这里是 `cells.state`。
 */
export function assembleMutation(
  scope: Pick<
    RuntimeScope,
    | "assembled"
    | "cells"
    | "effects"
    | "input"
    | "posture"
    | "random"
    | "receipt"
    | "resources"
    | "runtime"
    | "runtimeConfig"
    | "secretScanner"
    | "workspace"
  >,
): Pick<RuntimeScope, "rewindMutator" | "ledgersOf" | "makeMutator"> {
  const {
    input, assembled, posture, runtimeConfig, secretScanner, cells, random, resources, effects,
    workspace,
  } = scope;

  /**
   * 回退用的那份写入口。
   *
   * **档位按 `build`**，不是按模型当前那个模式。模式是拴模型的绳子——
   * 「这一轮只准看不准改」说的是模型；而回退是**人**按下去的，人不该
   * 因为上一轮 Agent 跑在 plan 里就回不了自己的文件。
   *
   * 这不是放宽：`resolveModeLimits` 求的是模式 ∩ Runtime 姿态 ∩ 装配，
   * 所以一份 `read-only` 的根照样拒，规则那一关也照样过。松掉的只有
   * 「模型这一轮能干什么」这一项，而这一笔本来就不是模型干的。
   */
  const rewindMutator = (
    rootRef: ExactRef<"authorized-root">,
    sessionId: string,
  ): RewindWorkspacePort =>
    makeMutator({ rootRef, mode: "build", sessionId }, effects, undefined, true);

  /** 一条会话所有已终态的账，**按发生顺序**。回退按它排。 */
  const ledgersOf = async (
    session: Session,
  ): Promise<readonly LedgerSlice[]> => {
    const out: LedgerSlice[] = [];
    for (const run of await session.terminalRuns()) {
      out.push({ run, events: await session.replay(run) });
    }
    return out;
  };

  const makeMutator = ({
      rootRef,
      mode,
      requireObserved,
      sessionId,
      runId,
      sandbox: sandboxCeiling,
    }: Parameters<Runtime["createMutator"]>[0], scopedEffects: EffectChain = effects,
      onFileReceipt?: Parameters<typeof createWorkspaceMutator>[0]["onFileReceipt"], sessionRewind = false): WorkspaceMutator => {
      assertReady(cells);
      assertAssembled(assembled, "workspace", "Changing files in a project");
      const root = workspace.get(rootRef);
      if (root === undefined) {
        throw createPrologueError(
          "ROOT_NOT_FOUND",
          "That authorized root is not available.",
        );
      }
      const sandbox =
        sandboxCeiling === undefined
          ? root.posture
          : narrowerSandbox(sandboxCeiling, root.posture);
      // 档位来自模式 ∩ Runtime 姿态 ∩ 装配——三者求交，只会更窄。
      const limits = resolveModeLimits({
        mode: readAgentMode(mode ?? "read-only"),
        posture: { ...posture, sandbox },
        assembled,
      });
      return createWorkspaceMutator({
        ...(onFileReceipt && { onFileReceipt }),
        host: input.host,
        commandEscalation: scope.receipt.manifest.commandEscalation === true,
        root,
        effects: scopedEffects,
        limits,
        canWrite: (path) => workspace.canWrite(rootRef, path),
        newId: () => {
          cells.nextId += 1;
          return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
        },
        sessionRewind,
        reviewMaxBytes: runtimeConfig.resource.publish.maxBytes,
        secrets: secretScanner,
        assertActive: () => assertReady(cells),
        retainAllowedReviews: runtimeConfig.workspace.retainAllowedReviews === true,
        leaseWaitMs: runtimeConfig.workspace.leaseWaitMs,
        ...(runtimeConfig.workspace.commandTimeoutMs === undefined ? {} : { commandTimeoutMs: runtimeConfig.workspace.commandTimeoutMs }),
        discardReview: ref => resources.revoke(ref),
        publishReview: async (review: PatchReview | CommandReview | RewindReview | DigestRewindReview) => {
          const bytes = new TextEncoder().encode(JSON.stringify(review));
          const stage = resources.stage({
            mediaKind: "json",
            byteLength: bytes.byteLength,
            label:
              review.kind === "workspace-patch"
                ? `workspace-patch:${review.path}`
                : review.kind === WORKSPACE_COMMAND_KIND
                  ? `workspace-command:${review.executable}`
                  : `workspace-rewind:${review.checkpointId}`,
          });
          try {
            const chunk = Math.max(1, runtimeConfig.resource.publish.maxChunkBytes);
            for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
              stage.write(bytes.subarray(offset, Math.min(offset + chunk, bytes.byteLength)));
            }
            return (await stage.publishDurable()).ref;
          } catch (error) {
            stage.discard();
            throw error;
          }
        },
        /*
         * **只在模型那条路上要「先读后写」。**
         *
         * 这条规矩挡的是「凭记忆改文件」——而记忆是模型才有的问题：
         * 它可能记的是上一次会话、另一个分支、或者干脆是它编的。App
         * 自己调这个入口时手上就有内容（不然它拼不出 `nextText`），
         * 逼它再读一遍是白加一道，挡不住任何东西。
         */
        ...(requireObserved === true
          ? { observed: workspace.observedOn(rootRef) }
          : {}),
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(runId === undefined ? {} : { runId }),
      });
  };
  return {
    rewindMutator,
    ledgersOf,
    makeMutator,
  };
}
