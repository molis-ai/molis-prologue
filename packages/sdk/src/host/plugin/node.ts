import { CommandNetwork } from "./node-command-network.js";
import { CommandIsolation, commandCaches } from "./node-isolation.js";
import { createOutboundTransport, type NodeNetworkOptions } from "./node-outbound.js";
import { lookup as dnsLookup } from "node:dns/promises";
import {
  createPrologueError,
  type AppIdentity,
  type ClockReading,
  type ExactRef,
  zeroize,
} from "../../kernel/core/index.js";
import {
  clampProcessOutputWindow,
  HOST_PROTOCOL_MAJOR,
  HOST_PROTOCOL_MINOR,
  type CommandRequest,
  type CredentialSnapshot,
  type HostHandshakeReceipt,
  type HostSandboxPosture,
  type HostStorage,
  type InteractiveProgram,
  type PrologueHost,
} from "../core/index.js";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, isAbsolute, sep } from "node:path";
import { NodeCheckpoints } from "./node-checkpoints.js";
import { NodeCredentialPairs } from "./node-credential-pairs.js";
import { isMcpCredentialLabel, NodeCredentials } from "./node-credentials.js";
import { NodeDispatchFence } from "./node-dispatch.js";
import { NodeMutation } from "./node-mutation.js";
import { NodeNetwork, type NetworkDispatchOptions } from "./node-network.js";
import { NodeProcesses } from "./node-processes.js";
import { NodeStorage } from "./node-storage.js";
import { NodeIntake } from "./node-intake.js";
import { NodeWorkspace, watchRoot, appPaths } from "./node-workspace.js";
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
  readonly escalate?: boolean;
  readonly kind: "run" | "background" | "interactive";
  readonly commandId?: string;
  readonly rootRef: ExactRef<"authorized-root"> | null;
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd: string;
  /** This command will be able to use the machine's own ports (`network.commandLocalPorts`) for as long as it runs. */
  readonly localPorts?: true;
  /** A program the App starts itself (`InteractiveRequest.program`): its choices, and the names of the variables it sets. Never a value. */
  readonly program?: Omit<InteractiveProgram, "env"> & { readonly env: readonly string[] };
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
  /** Supply only after the user has accepted running without OS isolation on an unsupported Host.
   * Ignored on supported Hosts. This never satisfies require: ["sandbox"]. The App changes it later with
   * `setSandboxUnavailableConsent`. */
  readonly sandboxUnavailable?: "user-approved";
  /** Opt into separately approved writes outside the workspace on a supported Host. */
  readonly allowCommandEscalation?: boolean;
  /**
   * Writable caches for isolated commands, in addition to the workspace and each command's own temporary directory.
   * Existing absolute directories only. Never the home directory or above it, the Host's store, a protected path, a
   * `.git` or `node_modules` tree, or a directory holding the person's Git configuration. None by default.
   */
  readonly commandCaches?: readonly string[];
  /**
   * The App's own files and folders that neither the workspace tools nor an isolated command may reach, such as the credential of a
   * service the App itself runs on this machine. Kept like the Host's store, which always is. Absolute, real paths, asked for every
   * operation and every command; a wrong answer refuses it. Name the folder rather than the file: a new credential is often written
   * beside the old one first. On Linux a command is kept only from what exists when it starts.
   */
  readonly privatePaths?: () => readonly string[];
  /**
   * Files and folders that workspace tools and isolated commands may read but never change, replace, remove or move away, such as the
   * configuration that says which checks run on the model's own work. Absolute paths, asked for every write and every command; a wrong
   * answer refuses it. On macOS a path that does not exist yet cannot be created either; on Linux a command is held only to what exists
   * when it starts. A command the person let run without OS isolation is not held to it.
   */
  readonly readOnlyPaths?: () => readonly string[];
  /** Absolute path of the trusted prologue-command-job.exe installed with the Windows app.
   * Omit when installed alongside the Node Host module. Does not grant permission to run. */
  readonly windowsJobPath?: string;
  /** Trusted App revocation check before spawning a foreground, background, or interactive process. */
  readonly beforeCommandDispatch?: CommandDispatchGuard;
  /** Ciphertext envelope cache. Every read authenticates again. Either zero disables caching.
   * Defaults: 1024 entries / 16 MiB of complete serialized envelope bytes. */
  readonly observationCache?: { readonly maxEntries: number; readonly maxBytes: number };
  /**
   * 这台 Host 没有前台窗口（CI、本机服务）：关窗口它还在。握手照实报 `detached`，
   * 后台队列拿它决定能不能说「关窗口仍在跑」。默认 `false`——拿不准就报小。
   */
  readonly detached?: boolean;
  /**
   * 只许授权这些目录**及其子目录**。不给就不限（桌面上由人亲手选目录）。
   * 没有窗口可点时，名单就是那个人；名单外的路径 `ROOT_PATH_DENIED`。点名的目录必须存在。
   */
  readonly allowedRoots?: readonly string[];
  /**
   * 从环境变量注入的凭据：**标签 → 环境变量名**。值在建 Host 那一刻交给只写入口，之后只剩引用
   * （`NodeHost.envCredentials`）。没设的变量记 `missing`，不炸启动；命令环境永远拿不到这些变量。
   */
  readonly envCredentials?: Readonly<Record<string, string>>;
  /** Where `envCredentials` are read from. Defaults to `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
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
   * 后台命令、交互进程每一路输出（stdout、stderr 各一份）最多留多少字节，只留最新的（`HP-27`）。
   * 缺省 4 MiB，最少容纳四字节 UTF-8 字符。读得慢于这个量时旧字节滑出去，读的人从 `droppedBytes` 知道丢了多少；
   * 子进程从不因为没人读而卡住。前台命令另配。
   */
  /** 已结束后台命令的保留量。默认合计八窗、256 条，最少保留最新一条。 */
  readonly finishedBackgroundBytes?: number;
  readonly finishedBackgroundCount?: number;
  readonly processOutputWindowBytes?: number;
  /** 前台每流保留的 UTF-8 文本字节。默认全文，零不留正文，超出时尽量保留头尾。 */
  readonly foregroundOutputBytes?: number;
}

export interface NodeHost extends PrologueHost {
  /** With requireCanonical, issue a grant only if this exact path is still canonical at authorization. */
  authorizeRoot(input: { readonly path: string; readonly id?: string; readonly requireCanonical?: true }): ReturnType<PrologueHost["authorizeRoot"]>;
  /** Stop every sharing Runtime and App I/O first. Closes only this Host's storage connection (idempotent);
   * other Host services keep working. A closed store cannot be reused. */
  closeStorage(): Promise<void>;
  /** `envCredentials` by label: a credential reference, or `"missing"` when the variable was not set. Never a value. */
  readonly envCredentials: ReadonlyMap<string, ExactRef<"credential"> | "missing">;
  /**
   * Trusted App only, after the user decided: whether commands may run while OS isolation is missing, for the commands that
   * follow (the Node form of the native `set_sandbox_unavailable_consent`). Withdrawing it also stops every command still running
   * on a Host without isolation. Ignored where isolation works: it never turns isolation off, never changes the capability table and
   * never satisfies `require: ["sandbox"]`.
   */
  setSandboxUnavailableConsent(approved: boolean): Promise<void>;
}

// Private association for the package's Node composition root. Never exported by the SDK.
const credentialStores = new WeakMap<NodeHost, NodeCredentialPairs>();
export function nodeCredentialPairs(host: NodeHost): NodeCredentialPairs {
  const pairs = credentialStores.get(host);
  if (!pairs) throw createPrologueError("MCP_AUTH_FAILED", "Use the Node Host that owns this connection.");
  return pairs;
}

/** The Node Host owns the same identity derivation for execution and offline inspection. */
export function nodeHostIdentity(appId: string) {
  return { ownerSubjectId: process.env.USER ?? "node-user", runtimeInstanceId: `runtime-${appId}-${process.pid}` };
}

/** Node storage has one lifetime inside this Host. */
function createHostStorage(options: NodeHostOptions) {
  // Settled once: a relative path must not follow a later change of the working directory.
  const storageRoot = resolve(options.storageRoot ?? join(homedir(), ".prologue", "store", `${process.platform}-node`));
  const storage = new NodeStorage(storageRoot, options.observationCache === undefined ? {} : { observationCache: options.observationCache });
  const closeStorage = async (): Promise<void> => { storage.close(); };
  return { storageRoot, storage, closeStorage };
}

/**
 * Configured roots, canonicalized once with the OS's own spelling (`realpathSync.native`): `/tmp` and `/private/tmp`
 * are the same place on macOS, and a case-insensitive disk spells a folder one way only.
 * Returns the canonical path that was checked; the caller authorizes exactly that path, requiring it to still be canonical,
 * so a symlink swapped in between cannot widen the grant.
 */
function allowedRootsOf(roots: readonly string[] | undefined): ((path: string) => string) | undefined {
  if (roots === undefined) return undefined;
  const named = roots.map((one) => {
    try { return realpathSync.native(resolve(one)); }
    catch { throw createPrologueError("ROOT_NOT_FOUND", "A configured authorized root does not exist; nothing was authorized."); }
  });
  return (path) => {
    let canonical: string;
    try { canonical = realpathSync.native(resolve(path)); }
    catch { throw createPrologueError("ROOT_NOT_FOUND", "The folder does not exist."); }
    const inside = named.some((root) => {
      const rest = relative(root, canonical);
      return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
    });
    if (!inside) throw createPrologueError("ROOT_PATH_DENIED", "That folder is outside this Host's configured roots; nothing was authorized.");
    return canonical;
  };
}

/** Environment credentials go straight into the write-only store; this side keeps no copy of a value. */
function adoptEnvCredentials(credentials: NodeCredentials, options: NodeHostOptions) {
  const env = options.env ?? process.env;
  const refs = new Map<string, ExactRef<"credential"> | "missing">();
  for (const [label, variable] of Object.entries(options.envCredentials ?? {})) {
    const raw = env[variable];
    if (raw === undefined || raw.length === 0) { refs.set(label, "missing"); continue; }
    const bytes = new TextEncoder().encode(raw);
    try {
      const snapshot: CredentialSnapshot = credentials.writeNow({ label, secret: { plaintext: bytes } });
      refs.set(label, snapshot.ref);
    } finally {
      zeroize(bytes);
    }
  }
  const variables = new Set(Object.values(options.envCredentials ?? {}).map((name) => name.toUpperCase()));
  /** A command never inherits a credential variable, even when the request names it. */
  const strip = <T extends Pick<CommandRequest, "envAllowlist">>(request: T): T => variables.size === 0 ? request
    : { ...request, envAllowlist: request.envAllowlist.filter((name) => !variables.has(name.toUpperCase())) };
  return { refs, strip };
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
  const { storageRoot, storage, closeStorage } = createHostStorage(options);
  const pairs = new NodeCredentialPairs(storageRoot);
  const credentials = new NodeCredentials(pairs);
  const env = adoptEnvCredentials(credentials, options);
  const assertAllowedRoot = allowedRootsOf(options.allowedRoots);
  // Host 自己的存储（会话、检查点、租约、日志）只有 Host 一个写主人：工作区经任何一份根都碰不到它。
  const privatePaths = appPaths("privatePaths", options.privatePaths);
  const readOnlyPaths = appPaths("readOnlyPaths", options.readOnlyPaths);
  const workspace = new NodeWorkspace([storageRoot], privatePaths, readOnlyPaths);
  const intake = new NodeIntake(workspace, storageRoot);
  // 名单条目在地址闸里解析（主机名 / IP 字面量，可带端口，IPv6 带方括号），这里只去空白、统一小写。
  const privateHosts = (options.network?.allowedPrivateHosts ?? []).map((host) => host.trim().toLowerCase());
  const network = new NodeNetwork({ outbound, resolveHost, credentials, intake, clock: readNodeClock, privateHosts }, options);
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
  const resolveForWrite = (rootId: string, relativePath: string, options?: Parameters<typeof workspace.resolveForWrite>[2]): string =>
    workspace.resolveForWrite(rootId, relativePath, options);
  // 检查点索引和别的落盘放一起。**重启之后还在**。
  const checkpoints = new NodeCheckpoints(resolveForWrite, join(storageRoot, "checkpoints"));
  const commandHosts = options.network?.commandHosts;
  const isolation = new CommandIsolation(
    storageRoot, options.sandboxUnavailable, options.allowCommandEscalation === true, options.windowsJobPath,
    commandHosts ? new CommandNetwork(commandHosts, privateHosts, resolveHost, outbound) : undefined,
    commandCaches(options.commandCaches, storageRoot), options.network?.commandLocalPorts, privatePaths, readOnlyPaths,
  );
  const processes = new NodeProcesses(
    resolveForWrite,
    (rootId, relativePath) => workspace.resolveScript(rootId, relativePath),
    isolation,
    clampProcessOutputWindow(options.processOutputWindowBytes),
    options.foregroundOutputBytes,
    () => assertPostureAllows("command"),
    options.beforeCommandDispatch,
    options.finishedBackgroundBytes, options.finishedBackgroundCount,
    async ref => {
      const held = await credentials.get(ref.id);
      if (held === undefined) throw createPrologueError("COMMAND_DENIED", "Unknown credential.");
      // HS-20: a program gets an MCP credential only, never a model's key.
      if (!isMcpCredentialLabel(held.label)) throw createPrologueError("COMMAND_DENIED", "A model credential cannot be given to a program.");
      return held.secret;
    },
  );
  const mutation = new NodeMutation(resolveForWrite, checkpoints);
  const dispatch = new NodeDispatchFence(dispatchStorageOf(storage), readNodeClock);

  const host: NodeHost = {
    storage: guardPublicNodeStorage(storage),
    async closeStorage() { pairs.close(); await closeStorage(); },
    envCredentials: env.refs,
    async handshake(input: { app: AppIdentity }): Promise<HostHandshakeReceipt> {
      pairs.bind(input.app.appId);
      const hostInstanceId = `host-node-${process.pid}`;
      return {
        ...nodeHostIdentity(input.app.appId),
        hostInstanceId,
        manifest: {
          schemaVersion: 1,
          protocol: { major: HOST_PROTOCOL_MAJOR, minor: HOST_PROTOCOL_MINOR },
          hostInstanceId,
          ...(isolation.commandEscalation && { commandEscalation: true }),
          platform: process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux",
          // 诚实声明：这台 Host 只有进程内的东西。密钥在内存里而不是钥匙串，
          // `secrets: present` 只表示「能收引用、能注入」，**不表示钥匙串级隔离**；
          // 同进程代码读得到这块内存。OS 隔离按实际探测结果报告。
          capabilities: {
            secrets: "present",
            network: "present",
            clock: "present",
            storage: "present",
            sandbox: isolation.capability,
            "workspace.read": "present",
            "workspace.write": "present",
            "workspace.command": "present",
            "resource.intake": "present",
          },
          // 出网走不走代理、信谁签的证书：照实报，字节和口令不在这里。
          enterpriseNetwork: outbound.declaration,
          // 默认报小：说小了只是不能吹「关窗口还在跑」，说大了是让人关掉窗口去睡觉。
          detached: options.detached === true,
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
    listCredentials: () => credentials.list(),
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
      if (assertAllowedRoot === undefined) return workspace.authorize(input.path, input.requireCanonical === true, input.id);
      return workspace.authorize(assertAllowedRoot(input.path), true, input.id);
    },
    async listDir(input) {
      return workspace.list(input.rootRef, input.path);
    },
    async readFile(input) {
      return workspace.read(input);
    },
    async readBytes(input) {
      return workspace.readBytes(input.rootRef, input.path, input.offset, input.length);
    },
    startBackgroundCommand: (request) => processes.startBackground(env.strip(request)),
    async readBackgroundOutput(input) {
      return processes.readBackground(input.commandId, input.cursor, undefined, input.stderrCursor);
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
      return openNodeLog({ ...input, directory: join(storageRoot, "logs") });
    },
    async watchWorkspace(input) {
      // 忽略规则在**域那一侧**过：Host 不认识规则，它只报「盘上什么
      // 变了」。Host 替域层挑该不该报，规则就成了两处各一份。
      return watchRoot({
        absolute: workspace.absolutePathOf(input.rootRef),
        onChange: input.onChange,
        hostDirs: [storageRoot, ...privatePaths()],
      });
    },
    openInteractive: (request) => processes.openInteractive(env.strip(request)),
    async writeInteractive(input) {
      // 往 stdin 写**也是一次副作用**，不能因为进程已经开着就免检。
      assertPostureAllows("command");
      return processes.writeInteractive(input.sessionId, input.text);
    },
    async readInteractive(input) {
      return processes.readBackground(input.sessionId, input.cursor, input.waitMs, input.stderrCursor);
    },
    async closeInteractive(sessionId) {
      return processes.closeInteractive(sessionId);
    },
    cancelCommand: (commandId) => processes.cancelCommand(commandId),
    setSandboxUnavailableConsent: (approved) => processes.setUnisolatedConsent(approved === true),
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
    runCommand: (request, report) => processes.runCommand(env.strip(request), report),
    // 字节走 Host 的句柄到句柄搬运，域代码拿不到整份。
    intake,
  };
  credentialStores.set(host, pairs);
  return host;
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
      return (kind: string) => {
        rejectReservedStorageKind(kind);
        return value.call(target, kind);
      };
    },
  });
}
