import { listDeclared, type McpRequester } from "./resources.js";
import type { McpCapabilities } from "./protocol.js";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 怎么连。
 *
 * `in-process` **只能在 Runtime 装配根注入**，不允许用插件登记——
 * 那等于让任意一个插件把一段可执行对象挂成「一个 MCP 服务」。
 * 而且它**每次启动都要重挂**：可执行对象不落盘。
 */
export type McpTransport = "stdio" | "http" | "in-process";

export interface McpConnectionInput {
  readonly id: string;
  readonly transport: McpTransport;
  readonly label: string;
  /** 这一端能接受的协议大版本。**握手时钉死，禁止静默升级。** */
  readonly protocolMajor: number;
  readonly enabled?: boolean;
}

export type McpHealth = "connected" | "disconnected" | "unavailable" | "not-reattached";

export interface McpConnection {
  readonly ref: ExactRef<"mcp-connection">;
  readonly id: string;
  readonly transport: McpTransport;
  readonly label: string;
  readonly enabled: boolean;
  /** **健康不泄露密钥。** 这里只有状态，没有配置细节。 */
  readonly health: McpHealth;
  readonly protocolMajor: number;
}

/** 对方声明的一件工具。参数形状原样做成快照，刷新时整份换新。 */
export interface McpToolSpec {
  readonly name: string;
  readonly description: string;
  /**
   * 对方声明的参数形状本身。
   *
   * **要真的写进工具目录。** 原来目录里放的是
   * `{ type: "object", additionalProperties: true }` 这样一个占位——
   * 模型只能照自己的猜想填参数，而填错的那一次是真副作用。
   */
  readonly inputShape: Readonly<Record<string, unknown>>;
  /**
   * 对方在 `annotations.readOnlyHint` 里声明这件工具只读，**而且 App 对这台服务器打开了
   * `trustReadOnlyHint`**。没打开时这一项永远不出现——对方说只读不等于真只读。
   *
   * 只用来回答一件事：**派出去却没拿到结果时要不要对账**——只读的不进对账，照普通失败
   * 或取消报，可以重试。它不改这件工具在目录里的效应档（仍是 `external_send`，照样过门）。
   */
  readonly readOnly?: boolean;
  /**
   * 对方在 `tools/list` 里给这件工具标的 `annotations`，**原样照抄给 App**：只收值为布尔的这三个键，
   * 其余键与非布尔值丢掉；对方一个都没给时这一项不出现。不受 `trustReadOnlyHint` 影响。
   *
   * **这是对方的说法，SDK 不据此做任何判断**：不改效应档、不改过门、不改对账（对账只看上面的 `readOnly`）。
   * App 要不要按它决定问不问人，是 App 的事。
   */
  readonly annotations?: {
    readonly readOnlyHint?: boolean;
    readonly destructiveHint?: boolean;
    readonly openWorldHint?: boolean;
  };
}

/** 会分页的三张清单。 */
export type McpListName = "tools" | "resources" | "prompts";

/**
 * 握手之后冻住的快照。
 *
 * 三个控制面**分开报**：工具、资源、提示。混成一张表会让「这个服务能
 * 干什么」说不清——一个只提供提示的服务不该看起来像能执行工具。
 */
export interface McpSnapshot {
  readonly connectionRef: ExactRef<"mcp-connection">;
  readonly protocolMajor: number;
  readonly tools: readonly McpToolSpec[];
  readonly resources: readonly string[];
  readonly prompts: readonly string[];
  /** 哪几张清单拉到页数上限还没完（后面还有，没进快照）。没有就不出现。 */
  readonly truncated?: readonly McpListName[];
}

/** 一次握手。由 App 或装配根提供实现——**SDK 不自带传输**。 */
export type McpHandshake = (connection: McpConnection, signal?: AbortSignal) => Promise<{
  readonly protocolMajor: number;
  readonly tools: readonly McpToolSpec[];
  readonly resources: readonly string[];
  readonly prompts: readonly string[];
  readonly truncated?: readonly McpListName[];
}>;

/**
 * 登记表撤权时通知传输主人的窄口。
 *
 * 登记表只写元数据和快照；真正的会话、请求和进程不在这里。
 * 断开、停用、删除都走这一下，好让传输侧立刻封新外发并请求关闭。
 */
export interface McpRegistryHooks {
  readonly onInvalidate?: (ref: ExactRef<"mcp-connection">) => void;
}

export interface McpRegistry {
  add(input: McpConnectionInput): McpConnection;
  remove(ref: ExactRef<"mcp-connection">): void;
  setEnabled(ref: ExactRef<"mcp-connection">, enabled: boolean): McpConnection;
  list(): readonly McpConnection[];
  /**
   * 连上并冻住快照。
   *
   * 协议大版本对不上就失败——**不半实现**。未列入的能力（服务端反过来
   * 调模型、看本机根目录）明确不支持。
   *
   * 握手过程中若被撤销、停用、删除或换成一次更新的连接，迟到的握手
   * **不得把状态改回 connected**。
   */
  connect(ref: ExactRef<"mcp-connection">, handshake: McpHandshake, signal?: AbortSignal): Promise<McpSnapshot>;
  /** 断线。**快照不能冒充仍活着**——拿快照的人要看得出连接掉了。 */
  disconnect(ref: ExactRef<"mcp-connection">): void;
  /**
   * 取已冻住的快照。
   *
   * 连接不在 `connected` 时**取不到**：一份过期快照看起来和活的一样，
   * 那正是「假装还连着」。
   */
  snapshotOf(ref: ExactRef<"mcp-connection">): McpSnapshot;
}

interface Entry {
  readonly input: McpConnectionInput;
  readonly ref: ExactRef<"mcp-connection">;
  enabled: boolean;
  health: McpHealth;
  snapshot: McpSnapshot | undefined;
  /** The current discovery owns its cancellation and publication right. */
  discovery: AbortController | undefined;
}

/** Low-level adapters own the transport until discovery and handover both succeed. */
export function sessionHandshake<Session extends McpRequester & {
  readonly capabilities: McpCapabilities;
  readonly tools: readonly McpToolSpec[];
  readonly toolsTruncated?: boolean;
  close(): Promise<void>;
}>(open: (signal?: AbortSignal) => Promise<Session>, onOpen: (session: Session) => void): McpHandshake {
  return async (connection, signal) => {
    const session = await open(signal);
    try {
      const declared = await listDeclared({ session, capabilities: session.capabilities, ...(signal && { control: { signal } }) });
      if (signal?.aborted) throw createPrologueError("CANCELLED", "MCP discovery was cancelled before handover.");
      const snapshot = { protocolMajor: connection.protocolMajor, tools: session.tools, ...declared };
      onOpen(session);
      return snapshot;
    } catch (error) {
      await session.close().catch(() => undefined);
      throw error;
    }
  };
}

export function createMcpRegistry(hooks: McpRegistryHooks = {}): McpRegistry {
  const entries = new Map<string, Entry>();

  const shape = (entry: Entry): McpConnection => ({
    ref: entry.ref,
    id: entry.input.id,
    transport: entry.input.transport,
    label: entry.input.label,
    enabled: entry.enabled,
    health: entry.health,
    protocolMajor: entry.input.protocolMajor,
  });

  const entryOf = (ref: ExactRef<"mcp-connection">): Entry => {
    const held = entries.get(ref.id);
    if (held === undefined) {
      throw createPrologueError("MCP_NOT_CONNECTED", "That MCP connection is not configured.");
    }
    return held;
  };

  const invalidate = (entry: Entry): void => {
    entry.discovery?.abort();
    entry.health = entry.input.transport === "in-process" ? "not-reattached" : "disconnected";
    // 快照跟着作废。**不能冒充仍活着。**
    entry.snapshot = undefined;
    hooks.onInvalidate?.(entry.ref);
  };

  return {
    add(input): McpConnection {
      if (entries.has(input.id)) {
        throw createPrologueError("MCP_NOT_CONNECTED", `An MCP connection "${input.id}" already exists.`);
      }
      const entry: Entry = {
        input,
        ref: mintRef("mcp-connection", input.id),
        enabled: input.enabled !== false,
        // 进程内挂接**重启后必须重挂**。所以它的起点不是「断开」，
        // 而是「没重挂」——两者的修法不一样，报错也该不一样。
        health: input.transport === "in-process" ? "not-reattached" : "disconnected",
        snapshot: undefined,
        discovery: undefined,
      };
      entries.set(input.id, entry);
      return shape(entry);
    },

    remove(ref): void {
      const held = entries.get(ref.id);
      if (held !== undefined) {
        held.discovery?.abort();
        hooks.onInvalidate?.(held.ref);
      }
      entries.delete(ref.id);
    },

    setEnabled(ref, enabled): McpConnection {
      const entry = entryOf(ref);
      entry.enabled = enabled;
      if (!enabled) {
        // 停用就是断开。留着快照会让停用后的服务看起来还能调。
        invalidate(entry);
      }
      return shape(entry);
    },

    list(): readonly McpConnection[] {
      return [...entries.values()].map(shape);
    },

    async connect(ref, handshake, signal): Promise<McpSnapshot> {
      const entry = entryOf(ref);
      if (!entry.enabled) {
        throw createPrologueError("MCP_NOT_CONNECTED", `MCP connection "${entry.input.id}" is disabled.`);
      }
      if (signal?.aborted) throw createPrologueError("CANCELLED", "MCP discovery was cancelled before starting.");
      const previous = entry.discovery;
      const discovery = new AbortController();
      entry.discovery = discovery;
      previous?.abort();
      const combined = signal ? AbortSignal.any([signal, discovery.signal]) : discovery.signal;
      const checkCurrent = () => {
        if (signal?.aborted) throw createPrologueError("CANCELLED", "MCP discovery was cancelled before publishing.");
        if (discovery.signal.aborted) {
          throw createPrologueError("MCP_NOT_CONNECTED", "Connection changed during MCP discovery. No snapshot was published.");
        }
      };
      let held: Awaited<ReturnType<McpHandshake>>;
      try {
        checkCurrent();
        held = await handshake(shape(entry), combined);
      } catch (error) {
        checkCurrent();
        throw error;
      } finally {
        if (entry.discovery === discovery) entry.discovery = undefined;
      }
      checkCurrent();
      if (held.protocolMajor !== entry.input.protocolMajor) {
        // **禁止静默升级。** 对方换了大版本就是另一套语义。
        entry.health = "unavailable";
        throw createPrologueError(
          "MCP_PROTOCOL_UNSUPPORTED",
          `Connection "${entry.input.id}" is pinned to MCP protocol ${entry.input.protocolMajor} ` +
            `but the server speaks ${held.protocolMajor}; nothing was pulled.`,
        );
      }
      const snapshot: McpSnapshot = {
        connectionRef: entry.ref,
        protocolMajor: held.protocolMajor,
        tools: [...held.tools],
        resources: [...held.resources],
        prompts: [...held.prompts],
        ...(held.truncated === undefined || held.truncated.length === 0 ? {} : { truncated: [...held.truncated] }),
      };
      entry.snapshot = snapshot;
      entry.health = "connected";
      return snapshot;
    },

    disconnect(ref): void {
      invalidate(entryOf(ref));
    },

    snapshotOf(ref): McpSnapshot {
      const entry = entryOf(ref);
      if (entry.health !== "connected" || entry.snapshot === undefined) {
        throw createPrologueError(
          entry.health === "not-reattached" ? "MCP_NOT_REATTACHED" : "MCP_NOT_CONNECTED",
          entry.health === "not-reattached"
            ? `Connection "${entry.input.id}" is in-process and was not re-attached after startup; ` +
              "its tools are unavailable."
            : `Connection "${entry.input.id}" is not connected; there is no live snapshot.`,
        );
      }
      return entry.snapshot;
    },
  };
}
