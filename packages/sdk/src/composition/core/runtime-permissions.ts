/**
 * **App 统一权限服务的接线**：每一跑的身份登记与派生、策略主体到权限目标的映射、诊断、撤销的订阅与中止。
 *
 * 求值顺序与「App 的回答在哪一档生效」归副作用链（`effect-policy`）；这里只回答链问的那几句：这一笔是**谁**、在哪个
 * 授权根上、对**什么**做；撤销从哪儿来；正在执行的那一跑怎么停。身份按提案的 `origin.run` 查这一跑登记的那一份——
 * 链在**准备那一刻**问一次，定在那一笔上落盘；没有 `origin.run` 的（App 直接准备）用 Runtime 级那一份；属于某一跑却
 * 查不到的不拿 Runtime 级身份顶替。`origin` 只用来查表，不是认人的依据。SDK 绝不自己拼 principal。
 */
import { redactPublicText } from "../../kernel/core/index.js";
import type { AuditEntry } from "../../observability/core/index.js";
import { pushLedgerFailure } from "./runtime-support.js";
import type { Run } from "../../session/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { MCP_TOOL_PREFIX } from "../../mcp/core/index.js";
import type {
  PermissionIdentity,
  PermissionPort,
  PermissionRevocation,
  PermissionTarget,
  PermissionWiring,
  PolicySubject,
} from "../../effect-policy/core/index.js";

/** `createRuntime({ permissions })` 收的那一份。 */
export interface RuntimePermissions {
  readonly port: PermissionPort;
  /** Runtime 级身份：不在任何一跑里的提案用它，开跑时没给 `identity` 的那一跑也用它。 */
  readonly identity: PermissionIdentity;
  /** 子代理 / 分叉的身份。不给就原样沿用父级那一份。 */
  readonly deriveIdentity?: (
    parent: PermissionIdentity,
    child: { readonly kind: "subagent" | "fork"; readonly session: string },
  ) => PermissionIdentity;
}

/** 孩子会话的身份存在这张表里，按孩子会话的 id 记一条（派出时写，重启时读回）。 */
const CHILD_IDENTITY_KIND = "permission-child-identities";

/** 装配根私下记的那张表：哪一跑是谁、在哪个授权根上；哪条孩子会话是谁。 */
export interface RunPermissions {
  readonly wiring: PermissionWiring;
  /**
   * 这一跑开始驱动时登记一次。身份按这个顺序定：开跑时显式给的；这条会话是分叉出来的（会话树上有父亲，`child`）时，派出时记下的
   * 那一份；有父亲却没有记录（App 自己分叉、身份没来得及落盘就断了、父跑当时就说不出是谁）就**说不出是谁**——这一跑的提案按
   * 「问人」处理，「记住」只批一次，绝不拿 Runtime 级身份顶替；没有父亲才用 Runtime 级身份。
   */
  resolve(start: { readonly identity: PermissionIdentity | undefined; readonly session: string; readonly child: boolean }): PermissionIdentity | undefined;
  bind(run: string, start: {
    readonly identity: PermissionIdentity | undefined;
    readonly rootId: string | undefined;
    readonly session: string;
    readonly child: boolean;
  }): void;
  /** 这一跑到终态时扔掉。 */
  release(run: string): void;
  /**
   * 一个父跑派出孩子：定下孩子会话的身份（有 `deriveIdentity` 就用它的返回值，没有就是父级那一份），本进程里**当场**就认，
   * 之后续跑都按孩子会话认它；落盘在后台写，不挡孩子起跑（写失败照旧记 `permission-record-failed`），重启后的恢复按落盘那份认。
   * 父跑自己说不出是谁时孩子也说不出（回 `undefined`，不落盘）。
   */
  rememberChild(parentRun: string | undefined, child: { readonly kind: "subagent" | "fork"; readonly session: string }): PermissionIdentity | undefined;
  /** 会话被清除或临时会话释放时回收内存映射与盘上孩子身份记录，避免永久泄漏。 */
  forgetSession(session: string): Promise<void>;
  /** 重启后把孩子会话的身份读回来（`createRuntime` 读回落盘状态时一次）。读不成的那一条当没有。 */
  hydrate(): Promise<void>;
  /** `shutdown` 时退订 App 的撤销（订阅在链收下接线时发生，即 `createRuntime` 时一次）。 */
  close(): void;
  /** 等还在后台写的孩子身份写完（`shutdown` 封闭存储之前一次）。 */
  flush(): Promise<void>;
}

export function createRunPermissions(
  given: RuntimePermissions | undefined,
  ledger: AuditEntry[],
  live: ReadonlySet<Run>,
  store: ScopedStorage,
): RunPermissions | undefined {
  if (given === undefined) return undefined;
  const runtimeIdentity = frozenIdentity(given.identity);
  /** 一跑 → 它的身份（`undefined`：说不出是谁）与根。 */
  const runs = new Map<string, { readonly identity: PermissionIdentity | undefined; readonly rootId: string | undefined }>();
  /** 孩子会话 → 派出时定下的身份（`undefined`：父跑当时就说不出是谁）。 */
  const children = new Map<string, PermissionIdentity | undefined>();
  /** 还在后台写/删的孩子身份（完成自己出表）；关机封闭存储前等它们。 */
  const writing = new Set<Promise<void>>();
  /** 按会话 id 串行化孩子身份落盘与清除，杜绝在飞写盖回已清除记录。 */
  const perSession = new Map<string, Promise<void>>();
  const runForSession = (session: string, task: () => Promise<void>): Promise<void> => {
    const prev = perSession.get(session) ?? Promise.resolve();
    const tracked = prev.then(task, task).finally(() => {
      if (perSession.get(session) === tracked) perSession.delete(session);
      writing.delete(tracked);
    });
    perSession.set(session, tracked);
    writing.add(tracked);
    return tracked;
  };
  let unsubscribe: (() => void) | undefined;
  const storeChild = async (session: string, identity: PermissionIdentity): Promise<void> => {
    if (children.get(session) !== identity) return;
    try {
      const current = await store.get({ kind: CHILD_IDENTITY_KIND, id: session });
      if (children.get(session) !== identity) return;
      await store.commit({
        kind: CHILD_IDENTITY_KIND,
        id: session,
        expectedVersion: current?.version ?? 0,
        metadata: { scope: identity.scope, principal: identity.principal },
      });
    } catch (error) {
      // 本进程里照样认它；重启后这条孩子会话说不出是谁（按「问人」），不会拿 Runtime 级身份顶替。
      const reason = redactPublicText((error as Error | undefined)?.message ?? "unknown reason").slice(0, 200);
      pushLedgerFailure(ledger, {
        kind: "permission-record-failed",
        detail: `The identity of child session ${session} could not be stored: ${reason}`,
      });
    }
  };
  const resolve: RunPermissions["resolve"] = start => start.identity !== undefined
    ? frozenIdentity(start.identity)
    : start.child ? children.get(start.session) : runtimeIdentity;
  return {
    wiring: {
      port: given.port,
      locate: (origin) => {
        const run = origin?.run;
        if (run === undefined) return { identity: runtimeIdentity };
        const held = runs.get(run);
        return held?.identity === undefined ? undefined : { identity: held.identity, ...(held.rootId === undefined ? {} : { rootId: held.rootId }) };
      },
      target: (subject, rootId, kind) => permissionTargetOf(subject, rootId, kind === "destructive"),
      onIssue: (kind, detail) => {
        pushLedgerFailure(ledger, { kind, detail });
      },
      onRevoked: (listener) => {
        unsubscribe?.();
        // 同进程可信，只读到不至于崩为止：读不出授权编号的那一条没有可撤的。
        const off: unknown = given.port.onRevoked((revoked: PermissionRevocation) => {
          const grantId: unknown = (revoked as Partial<PermissionRevocation> | null | undefined)?.grantId;
          if (typeof grantId === "string" && grantId.length > 0) listener(grantId);
        });
        unsubscribe = typeof off === "function" ? off as () => void : undefined;
      },
      // 原有取消路径：取消那一跑（掐前台命令、关网络、停子任务、迟到的结果改不了已取消的跑）。
      abortRun: (run) => {
        for (const one of live) {
          if (one.ref.id === run) void one.cancel().catch(() => undefined);
        }
      },
    },
    resolve,
    bind: (run, start) => {
      const identity = resolve(start);
      runs.set(run, { identity, rootId: start.rootId });
    },
    release: (run) => {
      runs.delete(run);
    },
    rememberChild: (parentRun, child) => {
      const parent = parentRun === undefined ? undefined : runs.get(parentRun)?.identity;
      const identity = parent === undefined
        ? undefined
        : given.deriveIdentity === undefined ? parent : frozenIdentity(given.deriveIdentity(parent, child));
      children.set(child.session, identity);
      if (identity !== undefined) {
        void runForSession(child.session, () => storeChild(child.session, identity));
      }
      return identity;
    },
    forgetSession: async (session) => {
      children.delete(session);
      await runForSession(session, async () => {
        if (children.has(session)) return;
        try {
          await store.discard({ kind: CHILD_IDENTITY_KIND, id: session });
        } catch {
          // 存储已关闭或记录已清理时不再阻断会话释放/清除流程。
        }
      });
    },
    hydrate: async () => {
      let cursor: string | undefined;
      do {
        const page = await store.list({ kind: CHILD_IDENTITY_KIND, ...(cursor === undefined ? {} : { cursor }) });
        for (const record of page.records) {
          const { scope, principal } = record.metadata;
          if (!record.tombstoned && typeof scope === "string" && typeof principal === "string") {
            children.set(record.id, frozenIdentity({ scope, principal }));
          }
        }
        cursor = page.cursor;
      } while (cursor !== undefined);
    },
    close: () => {
      unsubscribe?.();
      unsubscribe = undefined;
    },
    flush: async () => {
      while (writing.size > 0) {
        await Promise.all([...writing]);
      }
    },
  };
}

function frozenIdentity(identity: PermissionIdentity): PermissionIdentity {
  return Object.freeze({ scope: identity.scope, principal: identity.principal });
}

/**
 * 策略主体到权限目标。数据源改写那一类（`other`）没有对应的目标：App 对它没有意见。
 *
 * - MCP 工具（`mcp:<连接>/<工具>`）拆成 `serverId` 和 `toolName`；
 * - 命令把可执行文件放在 argv 最前；
 * - 路径带这一跑的授权根 id，原样转交；不在任何一跑里（或那一跑没有根）时不给——没有稳定根的路径不进长期授权；
 * - 出网把 origin 拆成 scheme / host / port（默认端口不给）；
 * - 界面的 `action` 只在上传与收不回的那一下（`destructive`）给。
 */
export function permissionTargetOf(subject: PolicySubject, rootId: string | undefined, destructive = false): PermissionTarget | undefined {
  switch (subject.what) {
    case "tool": {
      const rest = subject.name.startsWith(MCP_TOOL_PREFIX) ? subject.name.slice(MCP_TOOL_PREFIX.length) : undefined;
      const slash = rest?.indexOf("/") ?? -1;
      return rest !== undefined && slash > 0
        ? { what: "mcp-tool", serverId: rest.slice(0, slash), toolName: rest.slice(slash + 1) }
        : { what: "tool", name: subject.name };
    }
    case "command":
      return { what: "command", argv: [subject.executable, ...subject.argv],
        ...(subject.executionMode && { executionMode: subject.executionMode }),
        ...(subject.afterWrite && { afterWrite: { ...subject.afterWrite, rootRef: { ...subject.afterWrite.rootRef } } }) };
    case "path":
      return { what: "path", ...(rootId === undefined ? {} : { rootId }), segments: subject.segments };
    case "network":
      return { what: "network", origin: originParts(subject.origin) };
    case "surface":
      return {
        what: "surface",
        surface: subject.surface,
        site: subject.scope,
        ...(subject.action === "upload" || destructive ? { action: subject.action } : {}),
      };
    default:
      return undefined;
  }
}

function originParts(origin: string): { readonly scheme: string; readonly host: string; readonly port?: number } {
  try {
    const url = new URL(origin);
    return {
      scheme: url.protocol.replace(/:$/, ""),
      host: url.hostname,
      ...(url.port === "" ? {} : { port: Number(url.port) }),
    };
  } catch {
    // 读不成 URL 的 origin 原样当主机名交出去：App 认不得就没有意见。
    return { scheme: "", host: origin };
  }
}
