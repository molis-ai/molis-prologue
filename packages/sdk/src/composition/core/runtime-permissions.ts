/**
 * **App 统一权限服务的接线**：每一跑的身份登记与派生、策略主体到权限目标的映射、诊断、撤销的订阅与中止。
 *
 * 求值顺序与「App 的回答在哪一档生效」归副作用链（`effect-policy`）；这里只回答链问的那几句：这一笔是**谁**、在哪个
 * 授权根上、对**什么**做；撤销从哪儿来；正在执行的那一跑怎么停。身份按提案的 `origin.run` 查这一跑登记的那一份——
 * 链在**准备那一刻**问一次，定在那一笔上落盘；没有 `origin.run` 的（App 直接准备）用 Runtime 级那一份；属于某一跑却
 * 查不到的不拿 Runtime 级身份顶替。`origin` 只用来查表，不是认人的依据。SDK 绝不自己拼 principal。
 */
import type { AuditEntry } from "../../observability/core/index.js";
import type { Run } from "../../session/core/index.js";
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

/** 装配根私下记的那张表：哪一跑是谁、在哪个授权根上。 */
export interface RunPermissions {
  readonly wiring: PermissionWiring;
  /** 这一跑开始驱动时登记一次。 */
  bind(run: string, identity: PermissionIdentity | undefined, rootId: string | undefined): void;
  /** 这一跑到终态时扔掉。 */
  release(run: string): void;
  /** 一个父跑派出的孩子用哪个身份：有 `deriveIdentity` 就用它的返回值，没有就是父级那一份。 */
  childIdentity(parentRun: string | undefined, child: { readonly kind: "subagent" | "fork"; readonly session: string }): PermissionIdentity;
  /** `shutdown` 时退订 App 的撤销（订阅在链收下接线时发生，即 `createRuntime` 时一次）。 */
  close(): void;
}

export function createRunPermissions(
  given: RuntimePermissions | undefined,
  ledger: AuditEntry[],
  live: ReadonlySet<Run>,
): RunPermissions | undefined {
  if (given === undefined) return undefined;
  const runtimeIdentity = frozenIdentity(given.identity);
  const runs = new Map<string, { readonly identity: PermissionIdentity; readonly rootId: string | undefined }>();
  const identityOf = (run: string | undefined): PermissionIdentity =>
    (run === undefined ? undefined : runs.get(run)?.identity) ?? runtimeIdentity;
  let unsubscribe: (() => void) | undefined;
  return {
    wiring: {
      port: given.port,
      locate: (origin) => {
        const run = origin?.run;
        if (run === undefined) return { identity: runtimeIdentity };
        const held = runs.get(run);
        return held === undefined ? undefined : { identity: held.identity, ...(held.rootId === undefined ? {} : { rootId: held.rootId }) };
      },
      target: (subject, rootId, kind) => permissionTargetOf(subject, rootId, kind === "destructive"),
      onIssue: (kind, detail) => {
        ledger.push({ seq: ledger.length + 1, kind, detail });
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
    bind: (run, identity, rootId) => {
      runs.set(run, { identity: identity === undefined ? runtimeIdentity : frozenIdentity(identity), rootId });
    },
    release: (run) => {
      runs.delete(run);
    },
    childIdentity: (parentRun, child) => {
      const parent = identityOf(parentRun);
      return given.deriveIdentity === undefined ? parent : frozenIdentity(given.deriveIdentity(parent, child));
    },
    close: () => {
      unsubscribe?.();
      unsubscribe = undefined;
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
      return { what: "command", argv: [subject.executable, ...subject.argv] };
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
