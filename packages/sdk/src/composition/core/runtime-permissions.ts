/**
 * **App 统一权限服务的接线**：每一跑的身份登记与派生、策略主体到权限目标的映射、两条诊断。
 *
 * 求值顺序与「App 的回答在哪一档生效」归副作用链（`effect-policy`）；这里只回答链问的那一句：这一笔是**谁**、
 * 对**什么**做。身份按提案的 `origin.run` 查这一跑登记的那一份；查不到（App 直接准备、不在任何一跑里）就用
 * Runtime 级的那一份。`origin` 只用来查表，不是认人的依据。SDK 绝不自己拼 principal。
 */
import type { AuditEntry } from "../../observability/core/index.js";
import { MCP_TOOL_PREFIX } from "../../mcp/core/index.js";
import type {
  PermissionIdentity,
  PermissionPort,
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
}

export function createRunPermissions(
  given: RuntimePermissions | undefined,
  ledger: AuditEntry[],
): RunPermissions | undefined {
  if (given === undefined) return undefined;
  const runtimeIdentity = frozenIdentity(given.identity);
  const runs = new Map<string, { readonly identity: PermissionIdentity; readonly rootId: string | undefined }>();
  const identityOf = (run: string | undefined): PermissionIdentity =>
    (run === undefined ? undefined : runs.get(run)?.identity) ?? runtimeIdentity;
  return {
    wiring: {
      port: given.port,
      locate: (proposal) => {
        const run = proposal.origin?.run;
        const held = run === undefined ? undefined : runs.get(run);
        return { identity: held?.identity ?? runtimeIdentity, target: permissionTargetOf(proposal.subject, held?.rootId, proposal.kind === "destructive") };
      },
      onIssue: (kind, detail) => {
        ledger.push({ seq: ledger.length + 1, kind, detail });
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
 * - 路径带这一跑的授权根 id，不在任何一跑里（或那一跑没有根）时是空串；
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
      return { what: "path", rootId: rootId ?? "", segments: subject.segments };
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
