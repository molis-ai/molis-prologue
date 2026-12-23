import { logPolicy, WorkspaceTextDecoder } from "../../host/core/index.js";
import {
  mintRef,
  takeSecretBytes,
  zeroize,
  type AppIdentity,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { normalizeRelativePath } from "../../host/core/workspace-path.js";
import type { HostSandboxPosture } from "../../host/core/index.js";
import { MemoryStorage } from "./memory-storage.js";
import { authorizeMemoryDispatch, cancelled, expireMemoryDispatches, type CallRecord, type UseToken } from "../core/memory-network.js";
import {
  channelAllowance,
  checkedScheme,
  checkNetworkTarget,
  isNamedHost,
  DENY_ALL,
  HOST_PROTOCOL_MAJOR,
  HOST_PROTOCOL_MINOR,
  CHANNELS_NEEDING_CREDENTIAL,
  isChannelAllowed,
  isLoopbackHost,
  type NetworkAllowance,
  patchBaseUnchanged,
} from "../../host/core/index.js";
import type {
  CommandReceipt,
  HostCapabilityTable,
  CredentialSnapshot,
  HostHandshakeReceipt,
  DispatchPermit,
  DispatchReceipt,
  ModelNetworkExecuteOutcome,
  ModelNetworkHandle,
  ModelNetworkInspect,
  PrologueHost,
  RewindPreview,
  WorkspaceEntry,
  WorkspaceGrant,
} from "../../host/core/index.js";

/**
 * 一帧正文。
 *
 * **写 `Uint8Array` 就是一份真的二进制响应**（音频、图片这类）。它和
 * 写字符串的差别不只是形状：调用方没要字节的时候，这个 Host 会像真的
 * Host 那样把它 UTF-8 解一遍——于是「拿文本那条路读二进制会读坏」这件
 * 事在这里也是真的，不用等到接上真服务才发现。
 */
export type MemoryHostFrame = string | Uint8Array;

export interface MemoryHostScript {
  readonly frames?: readonly MemoryHostFrame[];
  readonly turns?: readonly { readonly frames: readonly MemoryHostFrame[] }[];
  readonly fail?: Readonly<{ code: "MODEL_HTTP_ERROR" | "MODEL_NETWORK_FAILED"; message: string; status?: number }>;
  /**
   * 前几次照 `fail` 挂，之后照常吐字。用来测「限流一次、退避、第二次成功」。
   * 不给就是每次都挂。
   */
  readonly failTimes?: number;
  /**
   * 挂之前先吐几帧。用来测「流到一半断了」——那种失败**不许补发**，
   * 补了会把两次的正文拼成一个看起来完整的回答。
   */
  readonly failAfterFrames?: number;
  /**
   * 失败时 `inspectModelNetwork` 该回什么。默认最严：已经派出、不可重试。
   */
  readonly failSignal?: Readonly<{
    dispatched?: boolean;
    retryable?: boolean;
    retryAfterMs?: number; unanswered?: boolean;
  }>;
  readonly hang?: boolean;
}

export interface MemoryHostOptions {
  readonly ownerSubjectId?: string;
  readonly script?: MemoryHostScript;
  readonly files?: Readonly<Record<string, string>>;
  /** 覆盖部分能力状态，用来测「缺能力时创建失败」。未覆盖的取默认。 */
  readonly capabilities?: Partial<HostCapabilityTable>;
  /** 覆盖协议版本，用来测「对不上就失败」。 */
  readonly protocol?: Readonly<{ major: number; minor: number }>;
  /**
   * 假称「关掉窗口我还在」。**默认 `false`。**
   *
   * 用来测后台队列那句「没有接着的进程就不许宣称关窗口仍在跑」的
   * 两边——真无界面那台在 `host-headless.live.test.ts` 里另有证据。
   */
  readonly detached?: boolean;
  /** 虚拟钟起点。测试拨快用 `clock.advance()`。 */
  readonly startWallTimeMs?: number;
  /** 预置出网放行，省掉每个测试都先调 allowNetwork。默认全拒。 */
  readonly network?: NetworkAllowance;
  /** App 点名的主机（同 Node Host 的 `network.allowedPrivateHosts`：局域网主机，或连同端口点名的回环主机）。 */
  readonly allowedPrivateHosts?: readonly string[];
  /** 脚本化命令结果。没脚本的可执行文件回 127。 */
  readonly commands?: Readonly<Record<string, Partial<CommandReceipt>>>;
}

/**
 * 可拨快的虚拟钟。只给测试用——真实 Host 不接受 App 调钟。
 * 拨快后后续读数必须看到新值，这是「拨快能使等待过期」的前提。
 */
export interface VirtualClock {
  advance(ms: number): void;
  read(): ClockReading;
}

export function createVirtualClock(startWallTimeMs = 1_700_000_000_000): VirtualClock {
  let offsetMs = 0;
  return {
    advance(ms: number): void {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new Error("A virtual clock only moves forward.");
      }
      offsetMs += ms;
    },
    read(): ClockReading {
      return { wallTimeMs: startWallTimeMs + offsetMs, monotonicMs: offsetMs };
    },
  };
}

/**
 * 内存 Host 默认能力：进程内能做的报 present，碰不到的诚实报 absent。
 *
 * `storage` 报 `present` 是因为**原语确实实现了**（CAS、墓碑、寻址校验）。
 * 分册说的「Mock 不能证明加密和跨重启」讲的是**证据等级**，不是能力有无：
 * 这台 Host 能落盘的语义，但它证明不了机密性和持久性。
 * 要测「能力不可用」那条路，用 `capabilities` 显式覆盖成 `absent`。
 */
const DEFAULT_CAPABILITIES: HostCapabilityTable = {
  secrets: "present",
  network: "present",
  clock: "present",
  storage: "present",
  sandbox: "absent",
  "workspace.read": "present",
  "workspace.write": "absent",
  "workspace.command": "absent",
    // 内存 Host 没有真实文件可吸。**不给一个假装能吸入的实现。**
    "resource.intake": "absent",
};

export interface MemoryHostPrepareProbe {
  authScheme?: ReturnType<typeof checkedScheme>;
  toolsInBody?: boolean;
  /**
   * 最后一次真的送到线上的请求体，**按 UTF-8 解出来的文本**。
   *
   * **二进制请求体在这儿是失真的**：解不出来的字节会变成替换字符，而
   * 一个替换字符占的字节数和原来那个也不一样。核 JSON 那类文本用它；
   * 要核字节（附件、改图那条路的 multipart）用 `bodyBytes`。
   */
  bodyText?: string;
  /** 最后一次送出去的**原始字节**。二进制请求体只能看这个。 */
  bodyBytes?: Uint8Array;
  /**
   * 每一次送出去的请求体，按顺序。
   *
   * 一条 Run 里派了子 Agent 的时候，线上会有**父亲那几次和孩子那几次**
   * ——只留最后一次的话，「孩子的提示里有那份角色说明、父亲的里没有」
   * 这种事根本没地方看。
   */
  bodies?: string[];
  /** 最后一次发去了哪个地址。用来核「换了目标就真的换了地址」。 */
  endpoint?: string;
  /**
   * 最后一次算的是哪条通道。
   *
   * 「放行了模型不等于放行了网页」这句话只有在这儿看得见：一次走错通道
   * 的调用在一台两条都开着的 Runtime 上**照样成功**，看结果分不出来。
   */
  channel?: string;
  /** 出网准备被调用了几次。**核「零次」要靠它**。 */
  prepareCount?: number;
  /**
   * 最后一次带出去的额外头。
   *
   * 「adapter 说的类型真的写到线上了吗」只有在这儿看得见——Host 那侧
   * 原来会把 `content-type` 无条件盖成 JSON，而那种覆盖是**静默**的。
   */
  extraHeaders?: Readonly<Record<string, string>>;
}

/** 与真实 Host 同一份语义：签发一次、消费一次、过期作废。 */
const USE_TOKEN_TTL_MS = 60_000;

/** SHA-256 十六进制。走 WebCrypto，**因为这个 Host 不许碰 `node:`**。 */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 游标按字节读：不是非负整数按 0。 */
function byteCursor(cursor: number | undefined): number {
  return cursor === undefined || !Number.isFinite(cursor) ? 0 : Math.max(0, Math.floor(cursor));
}

export function createMemoryHost(
  options: MemoryHostOptions = {},
  probe: MemoryHostPrepareProbe = {},
): PrologueHost & { readonly clock: VirtualClock; readonly commandCount: () => number } {
  const credentials = new Map<string, { label: string; version: number }>();
  /** 这一次的沙箱档。默认最严——不声明就是只读。 */
  /** 发号器单调——用 size 的话删一把之后新 id 会撞上活着的那把。 */
  let nextCredential = 1;
  const calls = new Map<string, CallRecord>();
  const initial = { ...options.files };
  type Files = Record<string, string>;
  const roots = new Map<string, Files>();
  const rootHandles = new Map<string, Files>();
  const assertRoot = (ref: ExactRef<"authorized-root">): Files => {
    if (ref.kind !== "authorized-root") {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "rootRef is invalid.");
    }
    const files = rootHandles.get(ref.id);
    if (!files || ref.revision !== 1) {
      throw createPrologueError("ROOT_NOT_FOUND", "Authorized root is not available on this Host.");
    }
    return files;
  };
  let nextCall = 1;
  let nextTurn = 0;
  /** `failTimes` 不给就是无限次挂——保持老脚本的行为不变。 */
  let failuresLeft = options.script?.failTimes ?? Number.POSITIVE_INFINITY;
  const script: MemoryHostScript = options.script ?? {
    frames: ['data: {"choices":[{"delta":{"content":"Hello"}}]}\n', "data: [DONE]\n"],
  };
  const baseClock = createVirtualClock(options.startWallTimeMs);
  /**
   * 拨快之后先结算排队的租约：超时的出队、队首若资源已过期就拿到。
   * 真 Host 靠定时复核做这件事；虚拟钟没有定时器，只有「拨快」这一个
   * 时间前进的时刻。
   */
  const clock: VirtualClock = {
    advance(ms) {
      baseClock.advance(ms);
      settleLeaseWaiters();
      expireMemoryDispatches(calls.values(), baseClock.read().monotonicMs);
    },
    read: () => baseClock.read(),
  };
  /** 派出栅栏。**落在存储里**，所以换一个 Runtime 也读得回来。 */
  let nextDispatch = 1;
  const dispatches = new Map<string, {
    state: "not-dispatched" | "dispatched" | "unknown";
    permitId: string;
    policyReceipt: string;
    receiptId: string | undefined;
    ok: boolean | undefined;
  }>();
  const CLOCK = () => clock.read();
  const readDispatch = async (fingerprint: string) => dispatches.get(fingerprint);
  const writeDispatch = async (fingerprint: string, row: NonNullable<Awaited<ReturnType<typeof readDispatch>>>) => {
    dispatches.set(fingerprint, row);
  };

  const useTokens = new Map<string, UseToken>();
  let nextToken = 1;
  // 与真实 Host 同一默认：不声明就全拒。
  let allowance: NetworkAllowance = options.network ?? DENY_ALL;
  const privateHosts = (options.allowedPrivateHosts ?? []).map((host) => host.trim().toLowerCase());
  const logs = new Map<string, Uint8Array[]>();
  const leases = new Map<
    string,
    { id: string; resource: string; holder: string; expiresAtMs: number }
  >();
  /**
   * 排队等租约的票，按登记顺序。**进程内**——这台 Host 本来就只在
   * 一个进程里成立。语义照抄真 Host：先来先得、不插队、超时撤票、
   * 取消撤票、拿到才出队。
   */
  interface LeaseWaiter {
    readonly resource: string;
    readonly ttlMs: number;
    readonly expiresAtMs: number;
    readonly resolve: (lease: { id: string; resource: string; holder: string; expiresAtMs: number }) => void;
    readonly reject: (error: unknown) => void;
    readonly detach: () => void;
  }
  const leaseWaiters: LeaseWaiter[] = [];
  const leaseFree = (resource: string, nowMs: number): boolean => {
    const held = leases.get(resource);
    return held === undefined || held.expiresAtMs <= nowMs;
  };
  const mintLease = (resource: string, ttlMs: number, nowMs: number) => {
    const lease = {
      id: `lease-${nextCheckpoint++}`,
      resource,
      holder: "memory-host",
      expiresAtMs: nowMs + Math.max(1, ttlMs),
    };
    leases.set(resource, lease);
    return lease;
  };
  /** 超时的出队报 `LEASE_WAIT_TIMEOUT`；每个资源的队首若空着就拿到。 */
  const settleLeaseWaiters = (): void => {
    const nowMs = baseClock.read().wallTimeMs;
    for (const one of [...leaseWaiters]) {
      if (one.expiresAtMs <= nowMs) {
        leaseWaiters.splice(leaseWaiters.indexOf(one), 1);
        one.detach();
        one.reject(
          createPrologueError(
            "LEASE_WAIT_TIMEOUT",
            `"${one.resource}" did not become available in time; the wait was withdrawn.`,
          ),
        );
      }
    }
    const seen = new Set<string>();
    for (const one of [...leaseWaiters]) {
      if (seen.has(one.resource)) {
        continue;
      }
      seen.add(one.resource);
      if (!leaseFree(one.resource, nowMs)) {
        continue;
      }
      leaseWaiters.splice(leaseWaiters.indexOf(one), 1);
      one.detach();
      one.resolve(mintLease(one.resource, one.ttlMs, nowMs));
    }
  };
  const background = new Map<string, CommandReceipt>();
  const interactive = new Map<string, { written: string[]; alive: boolean; readonly readers: Set<() => void> }>();
  const wakeReaders = (held: { readonly readers: Set<() => void> }): void => {
    for (const reader of [...held.readers]) reader();
  };
  const checkpoints = new Map<
    string,
    {
      root: Files;
      before: ReadonlyMap<string, string | undefined>;
      sessionId: string | undefined;
      runId: string | undefined;
      takenAtMs: number;
    }
  >();
  /**
   * 检查点、租约、命令 id 的号码牌。**只是个号码**——检查点的时刻
   * 走 `clock`，不拿它凑：一个名叫 `takenAtMs` 而实际是序号的字段，
   * 会让「按时刻挑检查点」的调用方在这个 Host 上全都对不上，而在
   * 真 Host 上又是对的——那种差异查起来极难。
   */
  let nextCheckpoint = 1;
  // 握手之后还发过几条命令。「缺能力时后续命令次数为零」靠它来断言。
  let commandCount = 0;

  return {
    clock,
    storage: new MemoryStorage(() => clock.read().wallTimeMs),
    commandCount: () => commandCount,
    async handshake(input: { app: AppIdentity }): Promise<HostHandshakeReceipt> {
      return {
        ownerSubjectId: options.ownerSubjectId ?? "test-owner",
        runtimeInstanceId: `runtime-${input.app.appId}`,
        hostInstanceId: "host-test",
        manifest: {
          schemaVersion: 1,
          protocol: options.protocol ?? { major: HOST_PROTOCOL_MAJOR, minor: HOST_PROTOCOL_MINOR },
          hostInstanceId: "host-test",
          platform: "unknown",
          commandEscalation: true,
          capabilities: { ...DEFAULT_CAPABILITIES, ...(options.capabilities ?? {}) },
          // 内存 Host 跟着测试进程走。**不假称能脱离前台。**
          detached: options.detached ?? false,
        },
        clockBaseline: clock.read(),
      };
    },
    async readClock(): Promise<ClockReading> {
      /*
       * **看一眼钟不算一条命令。**
       *
       * 这个计数器上面写着它管什么：「握手之后还发过几条命令」，而断言
       * 它的那几处数的是**出网准备、写密钥、授权根**这类真的动了什么的
       * 调用。读钟一样都不动。
       *
       * 算进来会让「创建过程出网和工具次数为零」变成一句假话：建 Runtime
       * 要把落盘的副作用账读回来，而判哪一笔待批过期得知道现在几点。那
       * 一下读钟是这一步必须的，不是它碰了不该碰的东西。
       *
       * 想数读钟次数的话，`clock` 就在回执上，自己包一层比让这个计数器
       * 同时管两件事强。
       */
      return clock.read();
    },
    async declareSandbox(_input: { posture: HostSandboxPosture }): Promise<void> {
      // 和真实 Host 同一条语义。测试 Host **不能冒充本机安全**，
      // 但它得让同一套状态机跑得起来。
    },
    async allowNetwork(next: NetworkAllowance): Promise<void> {
      allowance = { ...next };
    },
    async writeCredential(input): Promise<CredentialSnapshot> {
      commandCount += 1;
      if (input.label.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Credential label is required.");
      }
      const bytes = takeSecretBytes(input.secret);
      try {
        /*
         * 和真实 Host 同一条语义（§3.5.3 测试笼子和生产笼子同一合同）：
         * 空字节在**写新的**这条路上是错误——没有引用就没有「哪一把」
         * 可清。清除走 `replaceCredential`。
         */
        if (bytes.byteLength < 1) {
          throw createPrologueError(
            "RUNTIME_OPTIONS_INVALID",
            "An empty secret cannot create a credential; clear an existing one with replaceCredential.",
          );
        }
        // 发号器单调。用 size 的话删一把之后新 id 会撞上活着的那把。
        const id = `cred-${nextCredential}`;
        nextCredential += 1;
        credentials.set(id, { label: input.label, version: 1 });
        return { ref: mintRef("credential", id), label: input.label, state: "ready", version: 1 };
      } finally {
        zeroize(bytes);
      }
    },
    async replaceCredential(input): Promise<CredentialSnapshot> {
      commandCount += 1;
      const id = input.ref.id;
      // 和真实 Host 同一条：读—校验—写中间没有 await，单线程下本来就
      // 不可能交错，所以不需要队列（见 `node.ts` 里那段说明）。
      const run = (async () => {
        const held = credentials.get(id);
        if (held === undefined) {
          throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Unknown credential.");
        }
        if (input.expectedVersion !== undefined && input.expectedVersion !== held.version) {
          throw createPrologueError(
            "STORAGE_CONFLICT",
            `That credential moved on: expected version ${input.expectedVersion}, found ${held.version}.`,
          );
        }
        const bytes = takeSecretBytes(input.secret);
        try {
          const version = held.version + 1;
          if (bytes.byteLength < 1) {
            credentials.delete(id);
            return { ref: input.ref, label: held.label, state: "missing" as const, version };
          }
          credentials.set(id, { label: held.label, version });
          return { ref: input.ref, label: held.label, state: "ready" as const, version };
        } finally {
          zeroize(bytes);
        }
      })();
      return run;
    },
    async deleteCredential(input): Promise<{ ref: typeof input.ref; destroyed: true }> {
      commandCount += 1;
      credentials.delete(input.ref.id);
      return { ref: input.ref, destroyed: true as const };
    },
    async listCredentials(): Promise<readonly CredentialSnapshot[]> {
      return Array.from(credentials, ([id, { label, version }]) => ({
        ref: mintRef("credential", id), label, state: "ready" as const, version,
      }));
    },
    async inspectCredential(input): Promise<CredentialSnapshot> {
      const held = credentials.get(input.ref.id);
      return {
        ref: input.ref,
        label: input.label,
        state: held === undefined ? "missing" : "ready",
        version: held?.version ?? 0,
      };
    },
    async prepareModelNetwork(input): Promise<ModelNetworkHandle> {
      commandCount += 1;
      // 不带钥匙只许打 App 放行的回环，或 App 点了名的主机（和 Node Host 同一条）。
      const wanted = URL.canParse(input.endpoint) ? new URL(input.endpoint) : undefined;
      if (wanted === undefined) throw createPrologueError("NETWORK_TARGET_DENIED", "The request target was not a usable URL.");
      const localNoAuth = input.authScheme === "none" && input.credentialRef === undefined
        && ((allowance.loopback === true && isLoopbackHost(wanted.hostname)) || isNamedHost(input.endpoint, privateHosts));
      if (!isChannelAllowed(allowance, input.channel)) {
        throw createPrologueError(
          "NETWORK_CHANNEL_DENIED",
          `Egress on the "${input.channel}" channel was never allowed for this Runtime.`,
        );
      }
      /*
       * 方法与改图下载：和 Node Host 同一份判据、同一个先后（`PL-35`）。网页、MCP 读一页是 GET；模型通道的 GET 只给
       * 「这一次已完成的模型调用回的图片地址」，不带钥匙、不带正文、必须给回包上限，只打公网 HTTPS 或原来那个回环模型源。
       */
      const method = input.method ?? "POST";
      // 认不出的方法和 Node Host 的 `readNetworkMethod` 同一个码。
      if ((method !== "GET" && method !== "POST" && method !== "DELETE") || (method === "DELETE" && input.channel !== "mcp")) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "That HTTP method is not allowed on this network channel.");
      }
      if (input.maxResponseBytes !== undefined && (!Number.isSafeInteger(input.maxResponseBytes) || input.maxResponseBytes < 1)) {
        throw createPrologueError("MODEL_REQUEST_INVALID", "A response bound must be a positive byte count.");
      }
      const parent = input.imageDownloadOf === undefined ? undefined : calls.get(input.imageDownloadOf.id);
      if (input.imageDownloadOf !== undefined && (input.channel !== "model" || method !== "GET" || parent === undefined || parent.channel !== "model"
        || parent.status !== "completed" || parent.imageDownload === true || input.authScheme !== "none" || input.credentialRef !== undefined
        || input.body.byteLength !== 0 || Object.keys(input.extraHeaders ?? {}).length > 0 || (input.attachments?.length ?? 0) > 0 || input.maxResponseBytes === undefined)) {
        throw createPrologueError("MODEL_REQUEST_INVALID", "Image downloads require a completed model call and no credentials or request content.");
      }
      if (method === "GET" && parent === undefined && input.channel === "model") {
        throw createPrologueError("MODEL_REQUEST_INVALID", "GET on the model channel is reserved for image downloads.");
      }
      const sameLoopback = parent !== undefined && localNoAuth && allowance.loopback === true && isLoopbackHost(wanted.hostname) && wanted.origin === parent.origin;
      if (parent !== undefined && (wanted.username !== "" || wanted.password !== "" || (wanted.protocol !== "https:" && !sameLoopback)
        || (isLoopbackHost(wanted.hostname) && wanted.origin !== parent.origin))) {
        throw createPrologueError("NETWORK_TARGET_DENIED", "An image download needs public HTTPS or its original loopback model origin.");
      }
      // 不带钥匙、又不是放行的回环或点了名的主机：和 Node Host 同一个码、同一个先后（先于地址闸）。改图下载本来就不带钥匙。
      if (parent === undefined && input.credentialRef === undefined && CHANNELS_NEEDING_CREDENTIAL.includes(input.channel) && !localNoAuth) {
        throw createPrologueError(
          "MODEL_NETWORK_FAILED",
          `Egress on the "${input.channel}" channel needs a credential.`,
        );
      }
      checkNetworkTarget(input.endpoint, parent === undefined ? channelAllowance(allowance, input.channel) : { ...allowance, loopback: sameLoopback }, privateHosts, input.addressPolicy);
      probe.authScheme = checkedScheme(input);
      if (input.extraHeaders !== undefined) {
        probe.extraHeaders = input.extraHeaders;
      }
      probe.bodyText = new TextDecoder().decode(input.body);
      // **原样留一份。** 上面那份对二进制是失真的，见 `bodyText` 的说明。
      probe.bodyBytes = Uint8Array.from(input.body);
      probe.bodies = [...(probe.bodies ?? []), probe.bodyText];
      probe.endpoint = input.endpoint;
      probe.channel = input.channel;
      probe.toolsInBody = probe.bodyText.includes('"tools"');
      probe.prepareCount = (probe.prepareCount ?? 0) + 1;
      /*
       * **和真 Host 同一份判据，两条。**
       *
       * 一、有几条通道必须带钥匙（名单在 `CHANNELS_NEEDING_CREDENTIAL`，
       * 现役只有 `model`）：一次没有钥匙的模型调用是 bug 不是功能，放过
       * 去只会在对方那边变成一个 401。
       *
       * 二、**声明了钥匙怎么上线，就得真有一把。** `none` 是「这一次没
       * 有钥匙」，不是「钥匙随便」——声明 `bearer` 却不给，真 Host 在派
       * 出那一刻报「凭证不可用」。这一条原来这儿没有，于是一条在真 Host
       * 上**永远走不通**的路在替身上是绿的。
       */
      if (input.credentialRef === undefined) {
        if (input.authScheme !== "none") {
          throw createPrologueError(
            "MODEL_NETWORK_FAILED",
            "Credential is not available.",
          );
        }
      } else if (!credentials.has(input.credentialRef.id)) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown credential.");
      }
      const useTokenId = `use-${nextToken}`;
      nextToken += 1;
      // 没钥匙的那一次也签一张许可——**派出栅栏对两种出网一视同仁**。
      useTokens.set(useTokenId, {
        credentialId: input.credentialRef?.id ?? "",
        expiresAtMs: clock.read().monotonicMs + USE_TOKEN_TTL_MS,
      });
      const id = `call-${nextCall}`;
      nextCall += 1;
      calls.set(id, {
        status: "prepared",
        // 还没发。准备阶段挂掉的确实一个字节都没上线。
        dispatched: false,
        retryable: false,
        retryAfterMs: undefined,
        abort: undefined,
        timeoutMs: input.connectTimeoutMs ?? input.timeoutMs,
        useTokenId,
        channel: input.channel,
        origin: wanted.origin,
        imageDownload: parent !== undefined,
        ...(input.maxResponseBytes === undefined ? {} : { maxResponseBytes: input.maxResponseBytes }),
      });
      return { id };
    },
    async executeModelNetwork(input): Promise<ModelNetworkExecuteOutcome> {
      const record = calls.get(input.handle.id);
      if (record === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown model network handle.");
      }
      const dispatch = await authorizeMemoryDispatch(record, useTokens, () => clock.read().monotonicMs, input.beforeDispatch);
      if (!dispatch()) return "cancelled";
      if (script.fail && failuresLeft > 0) {
        failuresLeft -= 1;
        record.status = "failed";
        record.dispatched = true;
        for (const frame of (script.frames ?? []).slice(0, script.failAfterFrames ?? 0)) {
          deliver(input, frame);
        }
        const signal = script.failSignal;
        record.dispatched = signal?.dispatched !== false;
        record.retryable = signal?.retryable === true;
        record.retryAfterMs = signal?.retryAfterMs; record.unanswered = signal?.unanswered === true;
        throw createPrologueError(script.fail.code, script.fail.message, script.fail.status === undefined ? undefined : { status: script.fail.status });
      }
      record.dispatched = true;
      if (script.hang) {
        await new Promise<void>((resolve) => {
          record.abort = () => {
            record.status = "cancelled";
            resolve();
          };
        });
        return "cancelled";
      }
      const frames = nextFrames(script, nextTurn);
      nextTurn += 1;
      let received = 0;
      for (const frame of frames) {
        if (cancelled(record)) {
          return "cancelled";
        }
        received += typeof frame === "string" ? new TextEncoder().encode(frame).byteLength : frame.byteLength;
        if (record.maxResponseBytes !== undefined && received > record.maxResponseBytes) {
          record.status = "failed";
          throw createPrologueError("MODEL_RESPONSE_INVALID", "The model response exceeded its byte limit.");
        }
        deliver(input, frame);
      }
      if (cancelled(record)) {
        return "cancelled";
      }
      record.status = "completed";
      return "completed";
    },
    async cancelModelNetwork(handle: ModelNetworkHandle): Promise<void> {
      const record = calls.get(handle.id);
      if (record === undefined) {
        return;
      }
      record.status = "cancelled";
      record.abort?.();
    },
    async inspectModelNetwork(handle: ModelNetworkHandle): Promise<ModelNetworkInspect> {
      const record = calls.get(handle.id);
      return {
        status: record?.status ?? "failed",
        // 不认得这次调用，就说不出它出去过没有。按不许重发算。
        dispatched: record?.dispatched ?? true,
        retryable: record?.retryable ?? false,
        retryAfterMs: record?.retryAfterMs, ...(record?.unanswered === true ? { unanswered: true as const } : {}),
      };
    },

    /*
     * 派出栅栏**落盘**。
     *
     * 放在内存里的话，崩溃之后 JavaScript 只知道「我准备过」，答不出
     * 字节有没有真的上路——而那正是这一册要答的那个问题。
     */
    async openDispatch(input): Promise<DispatchPermit> {
      const held = await readDispatch(input.fingerprint);
      if (held !== undefined) {
        // 栅栏：同一指纹第二次来就拒，不管上一次是成了还是未知。
        throw createPrologueError(
          "EFFECT_ALREADY_DISPATCHED",
          `That effect fingerprint already passed the dispatch fence (${held.state}).`,
        );
      }
      const permit: DispatchPermit = {
        id: `dispatch-${nextDispatch++}`,
        fingerprint: input.fingerprint,
        expiresAtMs: CLOCK().monotonicMs + input.ttlMs,
      };
      await writeDispatch(input.fingerprint, {
        state: "unknown",
        permitId: permit.id,
        policyReceipt: input.policyReceipt,
        receiptId: undefined,
        ok: undefined,
      });
      return permit;
    },

    async closeDispatch(input): Promise<DispatchReceipt> {
      const held = await readDispatch(input.permit.fingerprint);
      if (held === undefined || held.permitId !== input.permit.id || held.state !== "unknown") {
        /*
         * **一次性：用掉就没了。**
         *
         * `state !== "unknown"` 意味着这一笔已经收过口了。不拦的话，
         * 同一张许可能把一笔已经记成成功的改成失败——那不是「最多
         * 一次」，那是让回执可以被改写。
         */
        throw createPrologueError("CREDENTIAL_USE_TOKEN_SPENT", "That dispatch permit is not open.");
      }
      // 和真实 Host 一样：收口不看过期（`HP-20`）。
      const receiptId = `receipt-${nextDispatch++}`;
      await writeDispatch(input.permit.fingerprint, {
        ...held,
        state: "dispatched",
        receiptId,
        ok: input.ok,
      });
      return { fingerprint: input.permit.fingerprint, state: "dispatched", receiptId, ok: input.ok };
    },

    async inspectDispatch(input): Promise<DispatchReceipt> {
      const held = await readDispatch(input.fingerprint);
      if (held === undefined) {
        // 没有这一笔的记录 —— **确定没上路**。
        return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined };
      }
      return {
        fingerprint: input.fingerprint,
        state: held.state,
        receiptId: held.receiptId,
        ok: held.ok,
      };
    },

    async settleDispatch(input): Promise<DispatchReceipt> {
      const held = await readDispatch(input.fingerprint);
      if (held === undefined) {
        return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined };
      }
      if (held.state !== "unknown") {
        // 已经收过口了，不重收。
        return { fingerprint: input.fingerprint, state: held.state, receiptId: held.receiptId, ok: held.ok };
      }
      /*
       * 和真实 Host 一样：还停在 `unknown` 的一笔手里没有回执可对，只有「已知没发生」或「人确认已经发生」
       * 收得了口（理由都可省）。无效就还是 `unknown`——继续对账，不许自动重做。
       */
      if (input.proof.kind === "person-confirmed-happened") {
        await writeDispatch(input.fingerprint, { ...held, state: "dispatched", ok: true });
        return { fingerprint: input.fingerprint, state: "dispatched", receiptId: undefined, ok: true };
      }
      if (input.proof.kind !== "known-not-happened") {
        return { fingerprint: input.fingerprint, state: "unknown", receiptId: held.receiptId, ok: undefined };
      }
      await writeDispatch(input.fingerprint, { ...held, state: "not-dispatched", ok: false });
      return { fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: false };
    },
    async authorizeRoot(input): Promise<WorkspaceGrant> {
      commandCount += 1;
      if (typeof input.path !== "string" || input.path.trim().length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "path is required.");
      }
      if (input.id !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(input.id)) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Root id must be a non-empty safe identifier.");
      }
      const path = input.path.trim();
      const digest = await sha256Hex(new TextEncoder().encode(path));
      const leaseKey = `root-${digest.slice(0, 32)}`;
      const ref = mintRef("authorized-root", `root-${crypto.randomUUID()}`);
      const files = roots.get(leaseKey) ?? Object.assign(Object.create(null) as Files, initial);
      roots.set(leaseKey, files);
      rootHandles.set(ref.id, files);
      return {
        ref,
        displayName: "fixture",
        durableKey: input.id ?? leaseKey,
        leaseKey,
      };
    },
    async listDir(input) {
      const files = assertRoot(input.rootRef);
      const prefix = normalizeRelativePath(input.path, "read");
      const entries = new Map<string, WorkspaceEntry>();
      for (const filePath of Object.keys(files)) {
        const rel = childOf(prefix, filePath);
        if (rel === undefined) {
          continue;
        }
        const slash = rel.indexOf("/");
        const name = slash === -1 ? rel : rel.slice(0, slash);
        const path = prefix === "." ? name : `${prefix}/${name}`;
        const kind = slash === -1 ? "file" : "dir";
        if (!entries.has(path)) {
          entries.set(path, { path, kind });
        }
      }
      if (prefix !== "." && !entries.size) throw createPrologueError("ROOT_NOT_FOUND", "Directory was not found.");
      return { entries: [...entries.values()] };
    },
    async startBackgroundCommand(request) {
      // 这个 Host 的命令**同步跑完**：后台和前台的差别在这里看不出来，
      // 所以「后台」在这里就是「跑完之后攒着等人来取」。
      const receipt = await this.runCommand(request);
      const commandId = request.commandId ?? `bg-${nextCheckpoint++}`;
      background.set(commandId, receipt);
      return { commandId };
    },
    async readBackgroundOutput(input) {
      const held = background.get(input.commandId);
      if (held === undefined) {
        throw createPrologueError("COMMAND_FAILED", "There is no background command by that id.");
      }
      const output = (text: string, cursor?: number) => {
        const bytes = new TextEncoder().encode(text);
        return { text: new TextDecoder().decode(bytes.subarray(byteCursor(cursor))), cursor: bytes.length };
      };
      const out = output(held.stdout, input.cursor);
      const err = output(held.stderr, input.stderrCursor);
      return {
        stdout: out.text,
        stderr: err.text,
        cursor: out.cursor,
        stderrCursor: err.cursor,
        done: true,
        exitCode: held.exitCode,
        truncated: held.truncated,
      };
    },
    async waitBackgroundCommand(commandId) {
      const held = background.get(commandId);
      if (held === undefined) {
        throw createPrologueError("COMMAND_FAILED", "There is no background command by that id.");
      }
      return held;
    },
    async acquireLease(input) {
      /*
       * 内存里的租约。**只在这一个 Host 实例里独占**——它模拟不了
       * 跨进程，那正是真实 Host 那一份存在的理由。语义照抄：占着和
       * 丢了分开报，过期不能续。
       */
      const nowMs = clock.read().wallTimeMs;
      const held = leases.get(input.resource);
      if (held !== undefined && held.expiresAtMs > nowMs) {
        throw createPrologueError(
          "LEASE_HELD",
          `"${input.resource}" is held by ${held.holder} until ${held.expiresAtMs}.`,
        );
      }
      // **不插队。** 有人登记在前，空着也不是你的。
      const ahead = leaseWaiters.filter((one) => one.resource === input.resource).length;
      if (ahead > 0) {
        throw createPrologueError(
          "LEASE_HELD",
          `"${input.resource}" is free but ${ahead} ${ahead === 1 ? "waiter is" : "waiters are"} queued ahead; wait your turn.`,
        );
      }
      return mintLease(input.resource, input.ttlMs, nowMs);
    },
    async waitLease(input) {
      if (input.signal?.aborted === true) {
        throw createPrologueError("CANCELLED", `Waiting for "${input.resource}" was cancelled before it started.`);
      }
      const nowMs = clock.read().wallTimeMs;
      return new Promise((resolve, reject) => {
        const onAbort = (): void => {
          const at = leaseWaiters.indexOf(waiter);
          if (at < 0) {
            return;
          }
          leaseWaiters.splice(at, 1);
          reject(createPrologueError("CANCELLED", `Waiting for "${input.resource}" was cancelled.`));
        };
        const waiter: LeaseWaiter = {
          resource: input.resource,
          ttlMs: input.ttlMs,
          expiresAtMs: nowMs + Math.max(1, input.timeoutMs),
          resolve,
          reject,
          detach: () => input.signal?.removeEventListener("abort", onAbort),
        };
        leaseWaiters.push(waiter);
        input.signal?.addEventListener("abort", onAbort, { once: true });
        // 空着而且轮到我，当场拿到。
        settleLeaseWaiters();
      });
    },
    async renewLease(input) {
      const nowMs = clock.read().wallTimeMs;
      const held = [...leases.values()].find((one) => one.id === input.leaseId);
      if (held === undefined || held.expiresAtMs <= nowMs) {
        throw createPrologueError(
          "LEASE_LOST",
          "That lease is gone; whatever it was protecting is no longer safe.",
        );
      }
      const next = { ...held, expiresAtMs: nowMs + Math.max(1, input.ttlMs) };
      leases.set(held.resource, next);
      return next;
    },
    async releaseLease(leaseId) {
      for (const [resource, one] of leases) {
        if (one.id === leaseId) {
          leases.delete(resource);
        }
      }
      // 放开就叫队首，不等谁来复核。
      settleLeaseWaiters();
    },
    async listLeases() {
      const nowMs = clock.read().wallTimeMs;
      return [...leases.values()].map((one) => ({ ...one, expired: one.expiresAtMs <= nowMs }));
    },
    async openLog(input) {
      const check = logPolicy(input);
      /*
       * 内存里的一段字节流。**语义和真实 Host 一样**：一条一行，
       * 尾巴没换行就是没写完，越界是错误——不然拿它写的测试证明
       * 不了真实 Host 上的行为。
       */
      const held = logs.get(input.name) ?? [];
      logs.set(input.name, held);
      const bytesOf = (): Uint8Array => {
        const all = new Uint8Array(held.reduce((sum, one) => sum + one.byteLength, 0));
        let at = 0;
        for (const one of held) {
          all.set(one, at);
          at += one.byteLength;
        }
        return all;
      };
      let closed = false;
      return {
        name: input.name,
        end: bytesOf().byteLength,
        async append(bytes) {
          if (closed) {
            throw createPrologueError("STORAGE_UNAVAILABLE", "That log handle is closed.");
          }
          check(bytes);
          const at = bytesOf().byteLength;
          const line = new Uint8Array(bytes.byteLength + 1);
          line.set(bytes, 0);
          line[bytes.byteLength] = 0x0a;
          held.push(line);
          return { at, end: at + line.byteLength };
        },
        async read({ at, maxBytes }) {
          if (closed) {
            throw createPrologueError("STORAGE_UNAVAILABLE", "That log handle is closed.");
          }
          const all = bytesOf();
          if (!Number.isInteger(at) || at < 0 || at > all.byteLength) {
            throw createPrologueError(
              "STORAGE_KEY_INVALID",
              `Offset ${at} is outside this log, which is ${all.byteLength} bytes.`,
            );
          }
          const slice = all.subarray(at, at + Math.max(0, maxBytes));
          const lastEnd = slice.lastIndexOf(0x0a);
          const complete = lastEnd >= 0 ? lastEnd + 1 : 0;
          return {
            bytes: slice.subarray(0, complete),
            next: at + complete,
            partialTail: complete < slice.byteLength, more: at + slice.byteLength < all.byteLength,
          };
        },
        async close() {
          closed = true;
        },
      };
    },
    async watchWorkspace(input) {
      /*
       * 这个 Host 的文件在内存里，**没有「外部改动」这回事**——没有
       * 别的进程能改它。
       *
       * 所以这里明确报不可用，而不是给一个永远不发事件的订阅：后者
       * 和「没人动过」在观感上一模一样，而那正好是最危险的误会。
       */
      void input;
      throw createPrologueError(
        "WORKSPACE_WATCH_UNAVAILABLE",
        "This in-memory host has no outside world to watch.",
      );
    },
    async openInteractive(request) {
      if (request.program !== undefined) throw createPrologueError("HOST_CAPABILITY_MISSING", "This in-memory Host starts no program.");
      if (request.rootRef !== null) assertRoot(request.rootRef);
      // 这个 Host 里没有真进程。交互会话就是一份**攒着的记录**：
      // 写进去什么原样留着，好让上层验「写有没有过门、留没留回执」。
      const sessionId = request.commandId ?? `pty-${nextCheckpoint++}`;
      interactive.set(sessionId, { written: [], alive: true, readers: new Set() });
      return { sessionId };
    },
    async writeInteractive(input) {
      const held = interactive.get(input.sessionId);
      if (held === undefined || !held.alive) {
        throw createPrologueError(
          "COMMAND_FAILED",
          "There is no live interactive session by that id.",
        );
      }
      held.written.push(input.text);
      wakeReaders(held);
    },
    async readInteractive(input) {
      const held = interactive.get(input.sessionId);
      if (held === undefined) {
        throw createPrologueError("COMMAND_FAILED", "There is no interactive session by that id.");
      }
      // 和真实 Host 一样：给了 `waitMs` 又没有新东西时，等到有人写、关掉或到点（真实时间，不走虚拟钟）。
      const written = (): Uint8Array => new TextEncoder().encode(held.written.join(""));
      if (input.waitMs !== undefined && input.waitMs > 0 && held.alive && written().length <= byteCursor(input.cursor)) {
        await new Promise<void>((resolve) => {
          const wake = (): void => {
            held.readers.delete(wake);
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(wake, Math.min(input.waitMs ?? 0, 2_147_483_647));
          held.readers.add(wake);
        });
      }
      // 游标是 stdout 的**字节**位置，和真实 Host 一样。
      const all = written();
      // 和真实 Host 一样：交出 `done` 的这一次读是最后一次，之后这一条不再留着。
      if (!held.alive) interactive.delete(input.sessionId);
      return {
        stdout: new TextDecoder().decode(all.subarray(Math.min(byteCursor(input.cursor), all.length))),
        stderr: "",
        cursor: all.length,
        stderrCursor: 0,
        done: !held.alive,
        exitCode: held.alive ? undefined : 0,
        truncated: false,
      };
    },
    async closeInteractive(sessionId) {
      const held = interactive.get(sessionId);
      if (held !== undefined) {
        held.alive = false;
        wakeReaders(held);
      }
    },
    async cancelCommand(commandId) {
      // 这个 Host 的命令是**同步跑完**的：等到有人来掐的时候它早跑完了。
      // 所以永远是「没有可掐的」——`false` 不是失败。
      void commandId;
      return false;
    },
    async listCheckpoints(input) {
      const files = assertRoot(input.rootRef);
      return [...checkpoints.entries()]
        .filter(([, one]) => one.root === files && (input.sessionId === undefined || one.sessionId === input.sessionId))
        .map(([id, one]) => ({
          checkpointId: id,
          sessionId: one.sessionId,
          runId: one.runId,
          paths: [...one.before.keys()],
          takenAtMs: one.takenAtMs,
        }));
    },
    async previewRewind(input) {
      const files = assertRoot(input.rootRef);
      const held = checkpoints.get(input.checkpointId);
      if (!held || held.root !== files) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this authorized root.",
        );
      }
      if (input.sessionId !== undefined && held.sessionId !== input.sessionId) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this session.",
        );
      }
      const includeContents = input.includeContents === true;
      if (includeContents) {
        const maxBytes = input.maxBytes;
        if (typeof maxBytes !== "number" || !Number.isInteger(maxBytes) || maxBytes < 1) {
          throw createPrologueError(
            "WORKSPACE_READ_FAILED",
            "A reviewable rewind preview needs a positive maxBytes limit.",
          );
        }
      }
      const encoder = new TextEncoder();
      const preview: RewindPreview["files"] = await Promise.all([...held.before].map(async ([path, before]) => {
        const current = files[path];
        const bytes = current === undefined ? undefined : encoder.encode(current);
        const restored = before === undefined ? undefined : encoder.encode(before);
        return {
          path, current: bytes && await sha256Hex(bytes), restored: restored && await sha256Hex(restored),
          ...(includeContents ? {
            contents: {
              current: { exists: current !== undefined, text: current ?? "" },
              restored: { exists: before !== undefined, text: before ?? "" },
            },
          } : { byteLengths: { current: bytes?.byteLength ?? null, restored: restored?.byteLength ?? null } }),
        };
      }));
      if (includeContents) {
        const payload = encoder.encode(JSON.stringify(preview.map(one => one.contents)));
        if (payload.byteLength > (input.maxBytes as number)) {
          throw createPrologueError(
            "WORKSPACE_TOO_LARGE",
            `That rewind review exceeds the ${input.maxBytes}-byte limit; nothing can be approved.`,
          );
        }
      }
      return {
        checkpointId: input.checkpointId,
        files: preview,
        sessionId: held.sessionId,
        runId: held.runId,
        fingerprint: await sha256Hex(encoder.encode(JSON.stringify(preview.map(one => [one.path, one.current, one.restored])))),
      };
    },
    async changePath(input) {
      const files = assertRoot(input.rootRef);
      commandCount += 1;
      const path = normalizeRelativePath(input.path);
      const current = files[path];
      if (current === undefined) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          `"${input.path}" does not exist; nothing was changed.`,
        );
      }
      const to = input.to === undefined ? undefined : normalizeRelativePath(input.to);
      const before = new Map<string, string | undefined>([[path, current]]);
      if (to !== undefined && to !== path) before.set(to, files[to]);
      const id = `cp-${nextCheckpoint++}`;
      checkpoints.set(id, {
        root: files,
        before,
        sessionId: input.sessionId,
        runId: input.runId,
        takenAtMs: clock.read().wallTimeMs,
      });
      delete files[path];
      if (to !== undefined) {
        files[to] = current;
      }
      return { path, to, checkpointId: id };
    },
    async applyPatch(proposal) {
      const files = assertRoot(proposal.rootRef);
      commandCount += 1;
      const path = normalizeRelativePath(proposal.path);
      const current = files[path];
      // 和真实 Host 同一条判据：分开核对存在性和正文，空文件不是不存在。
      if (!patchBaseUnchanged(current, proposal)) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          current === undefined
            ? "That file no longer exists; the patch was not applied."
            : "That file changed after the patch was prepared; the patch was not applied.",
        );
      }
      const id = `cp-${nextCheckpoint++}`;
      checkpoints.set(id, {
        root: files,
        before: new Map([[path, current]]),
        sessionId: proposal.sessionId,
        runId: proposal.runId,
        takenAtMs: clock.read().wallTimeMs,
      });
      files[path] = proposal.nextText;
      const bytes = new TextEncoder().encode(proposal.nextText);
      return {
        path,
        byteLength: bytes.byteLength,
        checkpointId: id,
        // **真的算**，和这个 Host 的读取侧同一个算法。
        digest: await sha256Hex(bytes),
      };
    },
    async rewindToCheckpoint(input) {
      const files = assertRoot(input.rootRef);
      const held = checkpoints.get(input.checkpointId);
      if (!held || held.root !== files) {
        throw createPrologueError("CHECKPOINT_NOT_FOUND", "There is no such checkpoint.");
      }
      if (input.sessionId !== undefined && held.sessionId !== input.sessionId) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this session.",
        );
      }
      const expected = input.expectPreview;
      if (expected !== undefined) {
        // SHA-256 让出执行权。等结果期间另一笔补丁可能已写入。
        const observed = [...held.before.keys()].map(path => [path, files[path]] as const);
        const now = await this.previewRewind({
          rootRef: input.rootRef,
          checkpointId: input.checkpointId,
          ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
        });
        if (now.fingerprint !== expected || observed.some(([path, text]) => files[path] !== text)) {
          throw createPrologueError(
            "CHECKPOINT_STALE",
            "The files changed since that rewind was previewed; nothing was written.",
          );
        }
      }
      commandCount += 1;
      for (const [path, before] of held.before) {
        if (before === undefined) delete files[path];
        else files[path] = before;
      }
      return { restored: [...held.before.keys()] };
    },
    async runCommand(request) {
      assertRoot(request.rootRef);
      commandCount += 1;
      // 内存 Host 不真的起进程。它只证明状态机：脚本给什么就回什么。
      const scripted = options.commands?.[request.executable];
      if (scripted === undefined) {
        return {
          exitCode: 127,
          stdout: "",
          stderr: "not found",
          truncated: false,
          timedOut: false,
          cancelled: false,
        };
      }
      return {
        exitCode: scripted.exitCode ?? 0,
        stdout: scripted.stdout ?? "",
        stderr: scripted.stderr ?? "",
        truncated: scripted.truncated ?? false,
        timedOut: scripted.timedOut ?? false,
        cancelled: scripted.cancelled ?? false,
      };
    },
    async readFile(input) {
      const files = assertRoot(input.rootRef);
      const path = normalizeRelativePath(input.path, "read");
      const text = files[path];
      if (text === undefined) {
        throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
      }
      /*
       * 摘要**真的算**，不返回一个假值。
       *
       * 内存 Host 的「盘上字节」就是这个字符串的 UTF-8 编码，所以对编码
       * 后的字节做 SHA-256 正是这个 Host 该给的那条事实。给一个占位串会
       * 让依赖「内容变没变」的测试全都变成假绿。
       */
      const bytes = new TextEncoder().encode(text);
      const decoder = new WorkspaceTextDecoder(bytes.length, input);
      decoder.push(bytes);
      return { path, digest: await sha256Hex(bytes), ...decoder.finish() };
    },
    async readBytes(input) {
      const files = assertRoot(input.rootRef);
      const path = normalizeRelativePath(input.path, "read");
      const text = files[path];
      if (text === undefined) {
        throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
      }
      // 内存替身里「文件」就是一段文本——按 UTF-8 取字节，语义和真实
      // Host 一致：**摘要按整份字节算**，不是按这一块。
      const all = new TextEncoder().encode(text);
      const digest = await sha256Hex(all);
      const end = Math.min(all.byteLength, input.offset + input.length);
      return {
        bytes: input.offset >= all.byteLength ? new Uint8Array(0) : all.subarray(input.offset, end),
        totalBytes: all.byteLength,
        digest,
        // 替身不认媒体类型。**认不出就是 `undefined`，不猜。**
        mediaType: undefined,
      };
    },
  };
}

/**
 * 把一帧交出去，**按真实 Host 的规矩**。
 *
 * 要字节就交字节，要文本就交文本——两边不匹配的那两种，走的是真实 Host
 * 会走的那条路：写着字符串的一帧按 UTF-8 编成字节，写着字节的一帧按
 * UTF-8 解成文本（于是解不出来的字节变成替换字符，和线上一模一样）。
 */
function deliver(
  input: {
    readonly onFrame: (chunk: string) => void;
    readonly onBytes?: (chunk: Uint8Array) => void;
  },
  frame: MemoryHostFrame,
): void {
  if (input.onBytes !== undefined) {
    input.onBytes(typeof frame === "string" ? new TextEncoder().encode(frame) : frame);
    return;
  }
  input.onFrame(typeof frame === "string" ? frame : new TextDecoder().decode(frame));
}

function nextFrames(script: MemoryHostScript, turn: number): readonly MemoryHostFrame[] {
  if (script.turns !== undefined) {
    const current = script.turns[turn];
    if (current === undefined) {
      throw createPrologueError("MODEL_NETWORK_FAILED", "No more scripted model turns.");
    }
    return current.frames;
  }
  return script.frames ?? [];
}

function childOf(prefix: string, filePath: string): string | undefined {
  if (prefix === ".") {
    return filePath;
  }
  if (filePath.startsWith(`${prefix}/`)) {
    return filePath.slice(prefix.length + 1);
  }
  return undefined;
}
