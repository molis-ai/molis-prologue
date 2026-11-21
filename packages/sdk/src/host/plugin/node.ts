import { createOutboundTransport, type NodeNetworkOptions } from "./node-outbound.js";
import { lookup as dnsLookup } from "node:dns/promises";
import {
  createPrologueError,
  type AppIdentity,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  HOST_PROTOCOL_MAJOR,
  HOST_PROTOCOL_MINOR,
  type CommandRequest,
  type HostHandshakeReceipt,
  type HostSandboxPosture,
  type HostStorage,
  type PrologueHost,
} from "../core/index.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { NodeCheckpoints } from "./node-checkpoints.js";
import { NodeCredentials } from "./node-credentials.js";
import { NodeDispatchFence } from "./node-dispatch.js";
import { NodeMutation } from "./node-mutation.js";
import { NodeNetwork, type NetworkDispatchOptions } from "./node-network.js";
import { NodeProcesses } from "./node-processes.js";
import { NodeStorage } from "./node-storage.js";
import { recoveryCloseFailure } from "./node-indexed-records.js";
import { NodeIntake } from "./node-intake.js";
import { NodeWorkspace, watchRoot } from "./node-workspace.js";
import { openNodeLog } from "./node-log.js";
import { createNodeLeases } from "./node-lease.js";

/**
 * 真实读数：墙钟给人看，单调钟给「过了多久」用。
 * `performance.now()` 从进程启动起算且不受校时影响，正是单调钟要的语义。
 */
export function readNodeClock(): ClockReading {
  return { wallTimeMs: Date.now(), monotonicMs: performance.now() };
}

export interface CommandDispatchContext {
  readonly kind: "run" | "background" | "interactive";
  readonly commandId?: string;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd: string;
}

/**
 * Trusted App revocation check before spawning any command or interactive process on `NodeHost`.
 * May await external authority checks, then return a synchronous read-only denial fence invoked immediately
 * before `spawn`. Never bypasses Host sandbox posture, `NEVER_RUN`, or workspace containment.
 */
export type CommandDispatchGuard = (
  context: CommandDispatchContext,
) => void | (() => void) | Promise<void | (() => void)>;

export interface NodeHostOptions extends NetworkDispatchOptions {
  /** Trusted App revocation check before spawning a foreground, background, or interactive process. */
  readonly beforeCommandDispatch?: CommandDispatchGuard;
  /** Opt-in physical format for the two Memory kinds declared by Runtime assembly. No migration. */
  readonly memoryStorageFormat?: "indexed-v1";
  /** Ordinary Memory list ciphertext proofs only. Either zero disables reuse.
   * Defaults: 1024 entries / 16 MiB of complete serialized envelope bytes. */
  readonly memoryObservationCache?: { readonly maxEntries: number; readonly maxBytes: number };
  /**
   * 落盘根目录。不给就用本机默认位置。**这是 Host 的内部事实**，
   * 只在这里出现一次，不会顺着回执流到 App。
   */
  readonly storageRoot?: string;
  /**
   * 主机名怎么解析成地址。默认走系统 DNS。
   *
   * 做成可换的，是因为「名字是公网、地址在内网」这条判据**不该靠外面的
   * DNS 才验得了**：真去解析一个公网域名，测试就会随环境（企业 DNS、
   * 拦截、离线）时绿时红。换掉它就能确定地验自己这套逻辑——
   * 语义一个字不改（AGENTS.md §3.5.3：两者可替换接线，不可替换语义）。
   */
  readonly resolveHost?: (hostname: string) => Promise<readonly string[]>;
  /**
   * 企业网络：代理与额外信任的 CA。**这是这台机器的事实**，所以在 Host 上，
   * 不在 Runtime 的 `config` 里。不给就直连、只认内置根。
   */
  readonly network?: NodeNetworkOptions;
  /**
   * 排队等租约时多久复核一次别的进程放开了没有。默认 50ms。
   *
   * 别的进程放开这件事从这个进程看不见，只能复核；同一进程里放开的
   * 立刻叫醒，不经这个间隔。跑批的 CI 可以拉长，交互式窗口保持默认。
   */
  readonly leaseWaitPollMs?: number;
  /**
   * App 担保：在这个进程整个生命里，它握着 `storageRoot` 的 OS 级独占锁，没有别的进程会写这里；
   * 或先停完所有共用此 Host 的 Runtime 和 App I/O，再成功 closeStorage，之后才提前归还原锁。
   * 有这份担保，开起来时清掉上一个崩溃的主人遗留的写声明（见 `NodeStorage`）；没有就照旧——
   * 遗留声明让那条记录明确冲突、等人对账。默认没有。
   */
  readonly exclusiveOwner?: boolean;
}

export interface NodeHost extends PrologueHost {
  /** With requireCanonical, issue a grant only if this exact path is still canonical at authorization. */
  authorizeRoot(input: { readonly path: string; readonly requireCanonical?: true }): ReturnType<PrologueHost["authorizeRoot"]>;
  /** Stop every sharing Runtime and App I/O first. Success closes only this Host's original Node storage resources;
   * it neither completes recovery nor destroys other Host services. Closed indexed storage cannot be reused. */
  closeStorage(): Promise<void>;
}

/** The Node Host owns the same identity derivation for execution and offline inspection. */
export function nodeHostIdentity(appId: string) {
  return { ownerSubjectId: process.env.USER ?? "node-user", runtimeInstanceId: `runtime-${appId}-${process.pid}` };
}

/** Node storage and its same-resource cleanup have one lifetime inside this Host. */
function createHostStorage(options: NodeHostOptions) {
  const storageRoot = options.storageRoot ?? join(homedir(), ".prologue", "store", `${process.platform}-node`);
  const storage = new NodeStorage(storageRoot, { exclusiveOwner: options.exclusiveOwner === true,
    ...(options.memoryStorageFormat === undefined ? {} : { memoryStorageFormat: options.memoryStorageFormat }),
    ...(options.memoryObservationCache === undefined ? {} : { memoryObservationCache: options.memoryObservationCache }) });
  let storageClosing: Promise<void> | undefined;
  const closeStorage = (): Promise<void> => storageClosing ??= (async () => { storage.closeIndexed(); })()
    .catch(() => { storageClosing = undefined; throw recoveryCloseFailure(closeStorage); });
  return { storageRoot, storage, closeStorage };
}

/** Gate foreground, background, and interactive spawns behind posture + optional App sync fence. */
function createCommandDispatcher(
  processes: NodeProcesses,
  assertCommandAllowed: () => void,
  guard: CommandDispatchGuard | undefined,
) {
  const preparing = new Map<string, { cancelled: boolean }>();
  const invokeSync = (fence: () => void): void => {
    const result: unknown = fence();
    if (result !== undefined) {
      void Promise.resolve(result).catch(() => undefined);
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "A command dispatch fence must complete synchronously.");
    }
  };
  const dispatch = async <T>(
    kind: CommandDispatchContext["kind"],
    request: CommandRequest,
    spawn: () => Promise<T>,
  ): Promise<T> => {
    assertCommandAllowed();
    if (guard === undefined) return spawn();
    const id = request.commandId;
    const pending = id === undefined ? undefined : { cancelled: false };
    if (id !== undefined) {
      if (preparing.has(id)) {
        throw createPrologueError("COMMAND_DENIED", "That command is already being prepared for dispatch.");
      }
      preparing.set(id, pending!);
    }
    try {
      const fence = await guard(Object.freeze({
        kind,
        ...(id === undefined ? {} : { commandId: id }),
        rootRef: request.rootRef,
        executable: request.executable,
        argv: Object.freeze([...request.argv]),
        cwd: request.cwd,
      }));
      assertCommandAllowed();
      if (pending?.cancelled === true) {
        throw createPrologueError("CANCELLED", "The command was cancelled before dispatch.");
      }
      if (typeof fence === "function") invokeSync(fence);
      if (id !== undefined && preparing.get(id) === pending) preparing.delete(id);
      return spawn();
    } finally {
      if (id !== undefined && preparing.get(id) === pending) preparing.delete(id);
    }
  };
  return {
    run: (request: CommandRequest) => dispatch("run", request, () => processes.runCommand(request)),
    background: (request: CommandRequest) => dispatch("background", request, () => processes.startBackground(request)),
    interactive: (request: CommandRequest) => dispatch("interactive", request, () => processes.openInteractive(request)),
    async cancel(commandId: string): Promise<boolean> {
      const pending = preparing.get(commandId);
      if (pending !== undefined) {
        pending.cancelled = true;
        return true;
      }
      return processes.cancelCommand(commandId);
    },
  };
}

export function createNodeHost(options: NodeHostOptions = {}): NodeHost {
  /**
   * 这一次的沙箱档。**默认最严**——不声明就是只读。
   *
   * 每一次读、写、跑命令之前都要再核一遍。只在开始核一次的话，跨过
   * 边界之后的每一步都等于被放行了。
   */
  let posture: HostSandboxPosture = "read-only";

  /** 每一次执行前再核一遍：这一档允不允许这一类动作。 */
  const assertPostureAllows = (action: "read" | "write" | "command"): void => {
    if (action === "read") {
      return;
    }
    /*
     * 判据照 `effect-policy/posture.ts` 那份定义：**只有 `read-only`
     * 拒写和命令**。`workspace-write` 是「授权根内可写」，命令归策略和
     * 能力档管，不由沙箱档再拒一次——那会变成第二套判据。
     */
    if (posture === "read-only") {
      throw createPrologueError(
        "COMMAND_DENIED",
        `The "read-only" sandbox posture does not allow ${action === "write" ? "writing files" : "running commands"}.`,
      );
    }
  };

  /*
   * 出网传输在建 Host 时定下：不合法的代理形态、读不到的 CA 文件都在这里
   * 失败，不留到第一次出网。证书字节只在它的闭包里。
   */
  const outbound = createOutboundTransport(options.network);

  /** 默认走系统 DNS。测试可以换掉它，语义不变。 */
  const resolveHost =
    options.resolveHost ??
    (async (hostname: string): Promise<readonly string[]> =>
      (await dnsLookup(hostname, { all: true })).map((one) => one.address));
  const credentials = new NodeCredentials();
  const workspace = new NodeWorkspace();
  const { storageRoot, storage, closeStorage } = createHostStorage(options);
  const intake = new NodeIntake(workspace, storageRoot);
  const network = new NodeNetwork({ outbound, resolveHost, credentials, intake, clock: readNodeClock }, options);
  /**
   * 租约。**持有者写成「这个进程」**——崩溃之后列出来时看得出是谁，
   * 而 pid 在进程没了之后仍然是个能对上号的名字。
   */
  const leases = createNodeLeases({
    directory: join(storageRoot, "leases"),
    holder: `pid-${process.pid}`,
    now: () => Date.now(),
    ...(options.leaseWaitPollMs === undefined ? {} : { pollMs: options.leaseWaitPollMs }),
  });
  const resolveForWrite = (rootId: string, relativePath: string): string =>
    workspace.resolveForWrite(rootId, relativePath);
  // 检查点索引和别的落盘放一起。**重启之后还在**。
  const checkpoints = new NodeCheckpoints(resolveForWrite, join(storageRoot, "checkpoints"));
  const processes = new NodeProcesses(resolveForWrite, () => workspace.rootPaths());
  const commands = createCommandDispatcher(processes, () => assertPostureAllows("command"), options.beforeCommandDispatch);
  const mutation = new NodeMutation(resolveForWrite, checkpoints);
  const dispatch = new NodeDispatchFence(dispatchStorageOf(storage), readNodeClock);

  return {
    storage: guardPublicNodeStorage(storage),
    closeStorage,
    async handshake(input: { app: AppIdentity }): Promise<HostHandshakeReceipt> {
      const hostInstanceId = `host-node-${process.pid}`;
      return {
        ...nodeHostIdentity(input.app.appId),
        hostInstanceId,
        manifest: {
          schemaVersion: 1,
          protocol: { major: HOST_PROTOCOL_MAJOR, minor: HOST_PROTOCOL_MINOR },
          hostInstanceId,
          platform: process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux",
          // 诚实声明：这台 Host 只有进程内的东西。密钥在内存里而不是钥匙串，
          // `secrets: present` 只表示「能收引用、能注入」，**不表示钥匙串级隔离**；
          // 同进程代码读得到这块内存。存储和 OS 隔离确实没有，报 absent。
          capabilities: {
            secrets: "present",
            network: "present",
            clock: "present",
            storage: "present",
            sandbox: "absent",
            "workspace.read": "present",
            "workspace.write": "present",
            "workspace.command": "present",
            "resource.intake": "present",
          },
          // 出网走不走代理、信谁签的证书：照实报，字节和口令不在这里。
          enterpriseNetwork: outbound.declaration,
          /*
           * **报 false，即使这个进程其实没有窗口。**
           *
           * 这台执行器最常见的落点是桌面壳托管——窗口一关它就没了。
           * 拿不准就报小：说小了只是不能吹「关窗口还在跑」，说大了是
           * 让人关掉窗口去睡觉，而那件事根本没在跑。真要脱离前台，
           * 装的是无界面那一台（`node-headless.ts`）。
           */
          detached: false,
        },
        clockBaseline: readNodeClock(),
      };
    },
    async readClock(): Promise<ClockReading> {
      return readNodeClock();
    },
    async declareSandbox(input: { posture: HostSandboxPosture }): Promise<void> {
      // 只能收紧。JS 想从 read-only 放宽到别的档，这里照收——真正的
      // 硬边界是**每次执行再核**，不是这一次声明。
      posture = input.posture;
    },
    // 凭据、出网、派出栅栏各有自己的主人，见 node-credentials / node-network / node-dispatch。
    allowNetwork: (next) => network.allow(next),
    writeCredential: (input) => credentials.write(input),
    replaceCredential: (input) => credentials.replace(input),
    deleteCredential: (input) => credentials.destroy(input),
    inspectCredential: (input) => credentials.inspect(input),
    prepareModelNetwork: (input) => network.prepare(input),
    executeModelNetwork: (input) => network.execute(input),
    cancelModelNetwork: (handle) => network.cancel(handle),
    inspectModelNetwork: (handle) => network.inspect(handle),
    openDispatch: (input) => dispatch.open(input),
    closeDispatch: (input) => dispatch.close(input),
    inspectDispatch: (input) => dispatch.inspect(input),
    settleDispatch: (input) => dispatch.settle(input),
    async authorizeRoot(input) {
      return workspace.authorize(input.path, input.requireCanonical === true);
    },
    async listDir(input) {
      return workspace.list(input.rootRef, input.path);
    },
    async searchFiles(input) {
      return workspace.search(input.rootRef, input.query, input.path);
    },
    async readFile(input) {
      return workspace.read(input.rootRef, input.path, input.maxBytes);
    },
    async readBytes(input) {
      return workspace.readBytes(input.rootRef, input.path, input.offset, input.length);
    },
    startBackgroundCommand: (request) => commands.background(request),
    async readBackgroundOutput(input) {
      return processes.readBackground(input.commandId, input.cursor);
    },
    async waitBackgroundCommand(commandId) {
      return processes.waitBackground(commandId);
    },
    async acquireLease(input) {
      return leases.acquire(input.resource, input.ttlMs);
    },
    async waitLease(input) {
      return leases.wait(input.resource, input.ttlMs, input.timeoutMs, input.signal);
    },
    async renewLease(input) {
      return leases.renew(input.leaseId, input.ttlMs);
    },
    async releaseLease(leaseId) {
      return leases.release(leaseId);
    },
    async listLeases() {
      return leases.list();
    },
    async openLog(input) {
      return openNodeLog({ directory: join(storageRoot, "logs"), name: input.name });
    },
    async watchWorkspace(input) {
      // 忽略规则在**域那一侧**过：Host 不认识规则，它只报「盘上什么
      // 变了」。Host 替域层挑该不该报，规则就成了两处各一份。
      return watchRoot({
        absolute: workspace.absolutePathOf(input.rootRef),
        onChange: input.onChange,
      });
    },
    openInteractive: (request) => commands.interactive(request),
    async writeInteractive(input) {
      // 往 stdin 写**也是一次副作用**，不能因为进程已经开着就免检。
      assertPostureAllows("command");
      return processes.writeInteractive(input.sessionId, input.text);
    },
    async readInteractive(input) {
      return processes.readBackground(input.sessionId, input.cursor);
    },
    async closeInteractive(sessionId) {
      return processes.closeInteractive(sessionId);
    },
    cancelCommand: (commandId) => commands.cancel(commandId),
    async listCheckpoints(input) {
      return checkpoints.listCheckpoints(input.rootRef.id, input.sessionId);
    },
    async previewRewind(input) {
      return checkpoints.previewRewind(input.rootRef.id, input.checkpointId, {
        ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
        ...(input.includeContents === undefined ? {} : { includeContents: input.includeContents }),
        ...(input.maxBytes === undefined ? {} : { maxBytes: input.maxBytes }),
      });
    },
    async changePath(input) {
      // 删和挪都是写。**每一次都再核一遍档位**，和补丁一个待遇。
      assertPostureAllows("write");
      return mutation.changePath(input);
    },
    async applyPatch(proposal) {
      // **每一次都再核一遍**。JS 侧的档位是它自己的账，Host 有自己的。
      assertPostureAllows("write");
      return mutation.applyPatch(proposal);
    },
    async rewindToCheckpoint(input) {
      // 回退也是一次写。
      assertPostureAllows("write");
      return mutation.rewindToCheckpoint(input);
    },
    runCommand: (request) => commands.run(request),
    // 字节走 Host 的句柄到句柄搬运，域代码拿不到整份。
    intake,
  };
}

/**
 * Reserved internal kinds owned by Host subsystems (such as `NodeDispatchFence`'s `"dispatch"`).
 * Aligned with Tauri `reject_reserved_storage_kind`: public callers cannot read, forge, or wipe
 * the bare `"dispatch"` bucket through `NodeHost.storage`, while internal `NodeDispatchFence` keeps
 * using the underlying `NodeStorage` directly.
 */
function rejectReservedStorageKind(kind: string): void {
  if (kind.toLowerCase() === "dispatch") {
    throw createPrologueError(
      "STORAGE_KEY_INVALID",
      "That storage kind is reserved for the Node Host.",
    );
  }
}

const SINGLE_KIND_METHODS = new Set<PropertyKey>([
  "get", "list", "commit", "remove", "purge", "discard", "readSecure",
]);
const BATCH_KIND_METHODS = new Set<PropertyKey>(["commitBatch", "commitGuarded"]);
const PUBLIC_STORAGE_METHODS = new Set<PropertyKey>([
  ...SINGLE_KIND_METHODS,
  ...BATCH_KIND_METHODS,
  "observations",
  "mountMemory",
]);

function dispatchStorageOf(storage: NodeStorage): Pick<HostStorage, "get" | "commit"> {
  return { get: storage.get.bind(storage), commit: storage.commit.bind(storage) };
}

function guardPublicNodeStorage(inner: NodeStorage): HostStorage {
  return new Proxy(inner, {
    has(target, prop) {
      return PUBLIC_STORAGE_METHODS.has(prop) && Reflect.has(target, prop);
    },
    get(target, prop) {
      if (!PUBLIC_STORAGE_METHODS.has(prop)) return undefined;
      const value: unknown = Reflect.get(target, prop, target);
      if (typeof value !== "function") return undefined;
      if (SINGLE_KIND_METHODS.has(prop)) {
        return async (input: { readonly kind: string }) => {
          rejectReservedStorageKind(input.kind);
          return value.call(target, input);
        };
      }
      if (BATCH_KIND_METHODS.has(prop)) {
        return async (inputs: readonly { readonly kind: string }[], ...rest: unknown[]) => {
          for (const one of inputs) rejectReservedStorageKind(one.kind);
          return value.call(target, inputs, ...rest);
        };
      }
      if (prop === "observations") {
        return (kind: string) => {
          rejectReservedStorageKind(kind);
          return value.call(target, kind);
        };
      }
      return (kinds: readonly string[]) => {
        for (const kind of kinds) rejectReservedStorageKind(kind);
        return value.call(target, kinds);
      };
    },
  });
}
