/**
 * **句柄上 MCP 那一族：连、读资料、读提示、把工具收进目录。**
 *
 * 从 `createRuntime` 的字面量里搬出来的，函数体原样；各自读 `RuntimeScope`。
 */

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import {
  type McpPromptSpec,
  type McpSnapshot,
  type McpToolSpec,
  clampListPages,
  combineMcpSignals,
  listDeclared,
  listToolsRequest,
  readToolList,
  readMcpPrompt,
  readMcpResource,
  toolRegistrationsFrom,
} from "../../mcp/core/index.js";
import { openMcpStdio } from "../../mcp/plugin/stdio.js";
import { openMcpHttp } from "../../mcp/plugin/http.js";
import { type ExactRef, createPrologueError } from "../../kernel/core/index.js";

export async function runtimeConnectMcp(
  scope: Pick<
    RuntimeScope,
    | "input"
    | "identity"
    | "cells"
    | "mcpLifecycle"
    | "mcpShutdown"
    | "mcp"
    | "markMcpDead"
  >,
  { ref, transport, signal }: Parameters<Runtime["connectMcp"]>[0],
): Promise<McpSnapshot> {
  const { input, identity, cells, mcpLifecycle, mcpShutdown, mcp, markMcpDead } = scope;

  assertReady(cells);
  if (mcpShutdown.signal.aborted) {
    throw createPrologueError("RUNTIME_NOT_READY", "Runtime is not ready.");
  }
  const current = mcp.list().find((one) => one.ref.id === ref.id);
  if (current?.health === "connected") {
    mcp.disconnect(ref);
  }
  const attempt = mcpLifecycle.beginConnect(ref.id);
  const combined = combineMcpSignals(signal, mcpShutdown.signal, attempt.signal);
  try {
    await attempt.previous;
    if (mcpShutdown.signal.aborted) {
      throw createPrologueError("RUNTIME_NOT_READY", "Runtime is not ready.");
    }
    if (combined?.aborted === true) {
      throw createPrologueError(
        "CANCELLED",
        "That MCP connect was cancelled before the handshake finished.",
      );
    }
    const snapshot = await mcp.connect(ref, async (connection) => {
      if (combined?.aborted === true) {
        throw createPrologueError(
          "CANCELLED",
          "That MCP connect was cancelled before the handshake finished.",
        );
      }
      const session =
        transport.kind === "stdio"
          ? await openMcpStdio({
              port: {
                openInteractive: (request) =>
                  input.host.openInteractive({ ...request, rootRef: transport.rootRef }),
                writeInteractive: (held) => input.host.writeInteractive(held),
                readInteractive: (held) =>
                  input.host.readInteractive({
                    sessionId: held.sessionId,
                    ...(held.cursor === undefined ? {} : { cursor: held.cursor }),
                    ...(held.waitMs === undefined ? {} : { waitMs: held.waitMs }),
                  }),
                closeInteractive: (sessionId) => input.host.closeInteractive(sessionId),
              },
              spec: transport,
              clientName: identity.app.appId,
              now: async () => (await input.host.readClock()).monotonicMs,
              onClosed: () => {
                if (!mcpLifecycle.isBound(ref.id, attempt.epoch)) {
                  return;
                }
                markMcpDead(ref.id);
              },
              ...(combined === undefined ? {} : { signal: combined }),
              /*
               * 对方反过来问人的那条路。**只有 stdio 有**：HTTP 那一侧是
               * 「发一次、读一段回来」，没有一条能把答复送回去的路，硬接
               * 只能假装答过——所以那一支在类型上就没有这个字段。
               *
               * 没给就不给：这一层会明着回一句拒绝，而不是沉默——对方那
               * 一笔在等回答，不答它会一直等到自己超时。
               */
              ...(transport.onElicit === undefined ? {} : { onElicit: transport.onElicit }),
            })
          : await openMcpHttp({
              port: {
                prepareModelNetwork: (request) => input.host.prepareModelNetwork(request),
                executeModelNetwork: (request) => input.host.executeModelNetwork(request),
                cancelModelNetwork: (handle) => input.host.cancelModelNetwork(handle),
                inspectModelNetwork: (handle) => input.host.inspectModelNetwork(handle),
              },
              spec: transport,
              clientName: identity.app.appId,
              ...(combined === undefined ? {} : { signal: combined }),
              onInvalidated: () => {
                if (!mcpLifecycle.isBound(ref.id, attempt.epoch)) {
                  return;
                }
                markMcpDead(ref.id);
              },
            });
      if (!mcpLifecycle.hold(ref.id, attempt.epoch, session)) {
        throw createPrologueError(
          "CANCELLED",
          "That MCP handshake finished after the connection was revoked.",
        );
      }
      return {
        protocolMajor: connection.protocolMajor,
        tools: session.tools,
        /*
         * 资源和提示**按对方声明的列出来**。
         *
         * 三个控制面分开报，App 才说得清这个服务能干什么；拿不到
         * 名字就无从去读——`readMcpResource` 通不通是另一回事。
         * 判据是 `capabilities` 里有没有那个键，只有 `listDeclared`
         * 那一份，两条管子和两个握手包装共用它。
         */
        ...(await listDeclared({ session, capabilities: session.capabilities })),
      };
    });
    if (!mcpLifecycle.bind(ref.id, attempt.epoch)) {
      mcp.disconnect(ref);
      throw createPrologueError(
        "MCP_NOT_CONNECTED",
        "That MCP handshake finished after the connection was revoked.",
      );
    }
    return snapshot;
  } catch (error) {
    await mcpLifecycle.abandon(ref.id, attempt.epoch);
    throw error;
  } finally {
    attempt.settle();
  }
}

/** Discover over the current transport; registry commits only a complete, still-current snapshot. */
export async function runtimeRefreshMcp(
  scope: Pick<RuntimeScope, "cells" | "mcp" | "mcpShutdown" | "liveMcp" | "registeredMcp">,
  { ref, signal }: Parameters<Runtime["refreshMcp"]>[0],
): Promise<McpSnapshot> {
  const { cells, mcp, mcpShutdown, liveMcp, registeredMcp } = scope;
  assertReady(cells);
  const session = liveMcp(ref.id);
  const combined = combineMcpSignals(signal, mcpShutdown.signal);
  const control = combined ? { signal: combined } : undefined;
  const current = (): void => {
    if (combined?.aborted) throw createPrologueError("CANCELLED", "That MCP discovery was cancelled; no snapshot was kept.");
    if (registeredMcp(ref).health !== "connected" || liveMcp(ref.id) !== session) {
      throw createPrologueError("MCP_NOT_CONNECTED", "The MCP session changed during discovery; no snapshot was kept.");
    }
  };
  current();
  return mcp.connect(ref, async (connection) => {
    const tools: McpToolSpec[] = [];
    if (session.capabilities.tools) {
      const maxPages = clampListPages((session as { readonly maxListPages?: number }).maxListPages);
      const seenCursors = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page += 1) {
        current();
        const one = readToolList(
          await session.request((id) => listToolsRequest(id, cursor), control),
          session.trustReadOnlyHint === true,
        );
        tools.push(...one.tools);
        if (one.nextCursor === undefined || seenCursors.has(one.nextCursor)) break;
        seenCursors.add(one.nextCursor);
        cursor = one.nextCursor;
      }
    }
    current();
    const declared = await listDeclared({
      session: { request: (build) => { current(); return session.request(build, control); } },
      capabilities: session.capabilities,
    });
    current();
    return { protocolMajor: connection.protocolMajor, tools: Object.freeze(tools), ...declared };
  });
}

export async function runtimeReadMcpResource(
  scope: Pick<
    RuntimeScope,
    | "runtimeConfig"
    | "cells"
    | "resources"
    | "liveMcp"
    | "registeredMcp"
    | "mcpResourcePort"
  >,
  { ref, uri, limits }: Parameters<Runtime["readMcpResource"]>[0],
) {
  const { runtimeConfig, cells, resources, liveMcp, registeredMcp, mcpResourcePort } = scope;

  assertReady(cells);
  const session = liveMcp(ref.id);
  return readMcpResource({
    connection: registeredMcp(ref),
    capabilities: session.capabilities,
    port: mcpResourcePort(session),
    uri,
    /*
     * 大正文进资源库，**不进事件账**。
     *
     * 标成不可信来源：这一段是外部服务给的，而资源那一册按来源
     * 决定它接下来能不能被当成指令读。
     */
    sink: ({ label, mimeType, text }) => {
      const bytes = new TextEncoder().encode(text);
      const stage = resources.stage({
        mediaKind: "text",
        byteLength: bytes.byteLength,
        label: `mcp:${ref.id} ${label}${mimeType === undefined ? "" : ` (${mimeType})`}`,
      });
      try {
        const chunkSize = runtimeConfig.resource.publish.maxChunkBytes;
        for (let offset = 0; offset < bytes.length; offset += chunkSize) stage.write(bytes.subarray(offset, offset + chunkSize));
        return stage.publish().ref;
      } catch (error) { stage.discard(); throw error; }
    },
    ...(limits === undefined ? {} : { limits }),
  });
}

/**
 * 一份快照对应的提示模板形状（名字 → 参数表）。**只是优化**：同一份快照上再读提示不再把整张清单拉一遍；
 * 缓存里找不到这个名字时照样再问对方一次（对方刚加了一份、快照还没刷新），问到的那张顶替缓存。
 * 键是快照对象本身，刷新或重连换了快照就按新快照重列；快照不再被引用时这一份跟着回收。
 */
const promptSpecsBySnapshot = new WeakMap<McpSnapshot, Promise<ReadonlyMap<string, McpPromptSpec>>>();

export async function runtimeReadMcpPrompt(
  scope: Pick<RuntimeScope, "cells" | "liveMcp" | "registeredMcp" | "mcpResourcePort" | "mcp">,
  { ref, name, args }: Parameters<Runtime["readMcpPrompt"]>[0],
) {
  const { cells, liveMcp, registeredMcp, mcpResourcePort, mcp } = scope;

  assertReady(cells);
  const session = liveMcp(ref.id);
  const snapshot = mcp.snapshotOf(ref);
  let spec: McpPromptSpec | undefined;
  if (!session.capabilities.prompts) {
    // 对方没声明提示这一项：交给 `readMcpPrompt` 照实报不支持，一次都不去问。
    spec = { name, description: undefined, arguments: [] };
  } else {
    const relist = (): Promise<ReadonlyMap<string, McpPromptSpec>> => {
      const listed = mcpResourcePort(session).listPrompts(ref)
        .then((page) => new Map(page.prompts.map((one) => [one.name, one] as const)));
      promptSpecsBySnapshot.set(snapshot, listed);
      listed.catch(() => {
        if (promptSpecsBySnapshot.get(snapshot) === listed) promptSpecsBySnapshot.delete(snapshot);
      });
      return listed;
    };
    // 同一份快照只列一次（113-7 OM-C10）；缓存里没有这个名字就再问一次，不凭缓存说「没有」。
    const cached = promptSpecsBySnapshot.get(snapshot);
    spec = (await (cached ?? relist())).get(name);
    if (spec === undefined && cached !== undefined) spec = (await relist()).get(name);
  }
  if (spec === undefined) {
    /*
     * **对方没有这一份就说没有。**
     *
     * 编一份空形状出来的话，参数校验会全过——而那正是「参数按
     * 它自己声明的形状校验」要挡的事。
     */
    throw createPrologueError(
      "MCP_PROMPT_ARGUMENTS_INVALID",
      `That server has no prompt called "${name}".`,
    );
  }
  return readMcpPrompt({
    connection: registeredMcp(ref),
    capabilities: session.capabilities,
    port: mcpResourcePort(session),
    spec,
    args: args ?? {},
  });
}

export function runtimeAdoptMcpTools(
  scope: Pick<RuntimeScope, "cells" | "tools" | "mcp" | "runtimeConfig">,
  ref: ExactRef<"mcp-connection">,
): readonly string[] {
  const { cells, tools, mcp, runtimeConfig } = scope;

  assertReady(cells);
  // 快照取不到就在这里失败——**断开的连接并不进目录**，
  // 那会让一批调不通的工具出现在模型眼前。
  const snapshot = mcp.snapshotOf(ref);
  const adopted: string[] = [];
  for (const registration of toolRegistrationsFrom(snapshot, {
    // 跟这台 Runtime 的工具天花板走（`config.tool.maxTimeoutMs`），不另写死一个数。
    timeoutMs: runtimeConfig.tool.maxTimeoutMs,
  })) {
    // 已经在的就更新——对方改了形状，版本跟着变。
    if (tools.get(registration.name) !== undefined) {
      tools.update(registration);
    } else {
      tools.register(registration);
    }
    adopted.push(registration.name);
  }
  return adopted;
}
