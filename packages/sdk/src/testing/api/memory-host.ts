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
import {
  checkNetworkTarget,
  DENY_ALL,
  HOST_PROTOCOL_MAJOR,
  HOST_PROTOCOL_MINOR,
  isChannelAllowed,
  type NetworkAllowance,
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
  ModelNetworkInspectStatus,
  PrologueHost,
  WorkspaceEntry,
  WorkspaceGrant,
  WorkspaceMatch,
} from "../../host/core/index.js";

export interface MemoryHostScript {
  readonly frames?: readonly string[];
  readonly turns?: readonly { readonly frames: readonly string[] }[];
  readonly fail?: Readonly<{ code: "MODEL_HTTP_ERROR" | "MODEL_NETWORK_FAILED"; message: string }>;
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
    retryAfterMs?: number;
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
  authScheme?: string;
  toolsInBody?: boolean;
  /** 最后一次真的送到线上的请求体。用来核「旋钮有没有真的写进去」。 */
  bodyText?: string;
  /** 最后一次发去了哪个地址。用来核「换了目标就真的换了地址」。 */
  endpoint?: string;
  /** 出网准备被调用了几次。**核「零次」要靠它**。 */
  prepareCount?: number;
}

interface CallRecord {
  status: ModelNetworkInspectStatus;
  dispatched: boolean;
  retryable: boolean;
  retryAfterMs: number | undefined;
  abort: (() => void) | undefined;
  /** 一次性许可的 id，不是长期密钥的 id。 */
  useTokenId: string;
}

/** 与真实 Host 同一份语义：签发一次、消费一次、过期作废。 */
const USE_TOKEN_TTL_MS = 60_000;

interface UseToken {
  readonly credentialId: string;
  readonly expiresAtMs: number;
}

function cancelled(record: CallRecord): boolean {
  return record.status === "cancelled";
}

/** SHA-256 十六进制。走 WebCrypto，**因为这个 Host 不许碰 `node:`**。 */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createMemoryHost(
  options: MemoryHostOptions = {},
  probe: MemoryHostPrepareProbe = {},
): PrologueHost & { readonly clock: VirtualClock; readonly commandCount: () => number } {
  const credentials = new Map<string, { label: string; version: number }>();
  /** 这一次的沙箱档。默认最严——不声明就是只读。 */
  let posture: HostSandboxPosture = "read-only";
  /** 发号器单调——用 size 的话删一把之后新 id 会撞上活着的那把。 */
  let nextCredential = 1;
  const calls = new Map<string, CallRecord>();
  const files = { ...(options.files ?? {}) };
  let nextCall = 1;
  let nextTurn = 0;
  let rootId: string | undefined;
  /** `failTimes` 不给就是无限次挂——保持老脚本的行为不变。 */
  let failuresLeft = options.script?.failTimes ?? Number.POSITIVE_INFINITY;
  const script: MemoryHostScript = options.script ?? {
    frames: ['data: {"choices":[{"delta":{"content":"Hello"}}]}\n', "data: [DONE]\n"],
  };
  const clock = createVirtualClock(options.startWallTimeMs);
  /** 派出栅栏。**落在存储里**，所以换一个 Runtime 也读得回来。 */
  let nextDispatch = 1;
  const dispatches = new Map<string, {
    state: "not-dispatched" | "dispatched" | "unknown";
    permitId: string;
    policyReceipt: string;
    expiresAtMs: number;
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
  const logs = new Map<string, Uint8Array[]>();
  const leases = new Map<
    string,
    { id: string; resource: string; holder: string; expiresAtMs: number }
  >();
  const background = new Map<string, CommandReceipt>();
  const interactive = new Map<string, { written: string[]; alive: boolean }>();
  const checkpoints = new Map<
    string,
    {
      path: string;
      before: string | undefined;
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
    storage: new MemoryStorage(),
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
          capabilities: { ...DEFAULT_CAPABILITIES, ...(options.capabilities ?? {}) },
          // 内存 Host 跟着测试进程走。**不假称能脱离前台。**
          detached: options.detached ?? false,
        },
        clockBaseline: clock.read(),
      };
    },
    async readClock(): Promise<ClockReading> {
      commandCount += 1;
      return clock.read();
    },
    async declareSandbox(input: { posture: HostSandboxPosture }): Promise<void> {
      // 和真实 Host 同一条语义。测试 Host **不能冒充本机安全**，
      // 但它得让同一套状态机跑得起来。
      posture = input.posture;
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
      if (!isChannelAllowed(allowance, input.channel)) {
        throw createPrologueError(
          "NETWORK_CHANNEL_DENIED",
          `Egress on the "${input.channel}" channel was never allowed for this Runtime.`,
        );
      }
      checkNetworkTarget(input.endpoint, allowance);
      probe.authScheme = input.authScheme;
      probe.bodyText = new TextDecoder().decode(input.body);
      probe.endpoint = input.endpoint;
      probe.toolsInBody = probe.bodyText.includes('"tools"');
      probe.prepareCount = (probe.prepareCount ?? 0) + 1;
      /*
       * **`model` 通道必须带钥匙。** 一次没有钥匙的模型调用是 bug
       * 不是功能——放过去只会在对方那边变成一个 401。
       *
       * `web` 通道可以不带：公开网页没有钥匙。
       */
      if (input.credentialRef === undefined) {
        if (input.channel !== "web") {
          throw createPrologueError(
            "MODEL_NETWORK_FAILED",
            `Egress on the "${input.channel}" channel needs a credential.`,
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
        useTokenId,
      });
      return { id };
    },
    async executeModelNetwork(input): Promise<ModelNetworkExecuteOutcome> {
      const record = calls.get(input.handle.id);
      if (record === undefined) {
        throw createPrologueError("MODEL_NETWORK_FAILED", "Unknown model network handle.");
      }
      record.status = "running";

      // 消费许可：取走再核过期。重放同一个 handle 时表里已经没有它了。
      const token = useTokens.get(record.useTokenId);
      useTokens.delete(record.useTokenId);
      if (token === undefined) {
        record.status = "failed";
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_SPENT",
          "This request's one-time credential permit was already used or never issued.",
        );
      }
      if (clock.read().monotonicMs > token.expiresAtMs) {
        record.status = "failed";
        throw createPrologueError(
          "CREDENTIAL_USE_TOKEN_EXPIRED",
          "This request's one-time credential permit expired before dispatch.",
        );
      }

      if (script.fail && failuresLeft > 0) {
        failuresLeft -= 1;
        record.status = "failed";
        record.dispatched = true;
        for (const frame of (script.frames ?? []).slice(0, script.failAfterFrames ?? 0)) {
          input.onFrame(frame);
        }
        const signal = script.failSignal;
        record.dispatched = signal?.dispatched !== false;
        record.retryable = signal?.retryable === true;
        record.retryAfterMs = signal?.retryAfterMs;
        throw createPrologueError(script.fail.code, script.fail.message);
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
      for (const frame of frames) {
        if (cancelled(record)) {
          return "cancelled";
        }
        input.onFrame(frame);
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
        retryAfterMs: record?.retryAfterMs,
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
        expiresAtMs: permit.expiresAtMs,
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
      if (CLOCK().monotonicMs > held.expiresAtMs) {
        throw createPrologueError("CREDENTIAL_USE_TOKEN_EXPIRED", "That dispatch permit expired.");
      }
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
       * **只有两种证明收得了口。**
       *
       * 回执要真的是这一笔的；「已知没发生」要给出理由。别的都无效，
       * 无效就还是 `unknown`——继续对账，不许自动重做。
       */
      if (input.proof.kind === "host-receipt") {
        if (held.receiptId === undefined || held.receiptId !== input.proof.receiptId) {
          return { fingerprint: input.fingerprint, state: "unknown", receiptId: held.receiptId, ok: undefined };
        }
        await writeDispatch(input.fingerprint, { ...held, state: "dispatched" });
        return { fingerprint: input.fingerprint, state: "dispatched", receiptId: held.receiptId, ok: held.ok };
      }
      if (input.proof.why.trim().length < 1) {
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
      rootId = "root-1";
      return { ref: mintRef("authorized-root", rootId), displayName: "fixture" };
    },
    async listDir(input) {
      const prefix = relativeKey(input.rootRef, input.path);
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
      return { entries: [...entries.values()] };
    },
    async searchFiles(input) {
      if (input.query.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "query is required.");
      }
      const prefix = relativeKey(input.rootRef, input.path);
      const matches: WorkspaceMatch[] = [];
      for (const [filePath, text] of Object.entries(files)) {
        if (prefix !== "." && filePath !== prefix && !filePath.startsWith(`${prefix}/`)) {
          continue;
        }
        const lines = text.split("\n");
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index] ?? "";
          if (!line.includes(input.query)) {
            continue;
          }
          matches.push({ path: filePath, line: index + 1, text: line });
        }
      }
      return { matches };
    },
    async startBackgroundCommand(request) {
      // 这个 Host 的命令**同步跑完**：后台和前台的差别在这里看不出来，
      // 所以「后台」在这里就是「跑完之后攒着等人来取」。
      const commandId = request.commandId ?? `bg-${nextCheckpoint++}`;
      background.set(commandId, await this.runCommand(request));
      return { commandId };
    },
    async readBackgroundOutput(input) {
      const held = background.get(input.commandId);
      if (held === undefined) {
        throw createPrologueError("COMMAND_FAILED", "There is no background command by that id.");
      }
      return {
        stdout: held.stdout.slice(input.cursor ?? 0),
        stderr: held.stderr,
        cursor: held.stdout.length,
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
      const lease = {
        id: `lease-${nextCheckpoint++}`,
        resource: input.resource,
        holder: "memory-host",
        expiresAtMs: nowMs + Math.max(1, input.ttlMs),
      };
      leases.set(input.resource, lease);
      return lease;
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
    },
    async listLeases() {
      const nowMs = clock.read().wallTimeMs;
      return [...leases.values()].map((one) => ({ ...one, expired: one.expiresAtMs <= nowMs }));
    },
    async openLog(input) {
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
            partialTail: complete < slice.byteLength,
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
      // 这个 Host 里没有真进程。交互会话就是一份**攒着的记录**：
      // 写进去什么原样留着，好让上层验「写有没有过门、留没留回执」。
      const sessionId = request.commandId ?? `pty-${nextCheckpoint++}`;
      interactive.set(sessionId, { written: [], alive: true });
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
    },
    async readInteractive(input) {
      const held = interactive.get(input.sessionId);
      if (held === undefined) {
        throw createPrologueError("COMMAND_FAILED", "There is no interactive session by that id.");
      }
      const all = held.written.join("");
      return {
        stdout: all.slice(input.cursor ?? 0),
        stderr: "",
        cursor: all.length,
        done: !held.alive,
        exitCode: held.alive ? undefined : 0,
        truncated: false,
      };
    },
    async closeInteractive(sessionId) {
      const held = interactive.get(sessionId);
      if (held !== undefined) {
        held.alive = false;
      }
    },
    async cancelCommand(commandId) {
      // 这个 Host 的命令是**同步跑完**的：等到有人来掐的时候它早跑完了。
      // 所以永远是「没有可掐的」——`false` 不是失败。
      void commandId;
      return false;
    },
    async listCheckpoints(input) {
      return [...checkpoints.entries()]
        .filter(([, one]) => input.sessionId === undefined || one.sessionId === input.sessionId)
        .map(([id, one]) => ({
          checkpointId: id,
          sessionId: one.sessionId,
          runId: one.runId,
          paths: [one.path],
          takenAtMs: one.takenAtMs,
        }));
    },
    async previewRewind(input) {
      const held = checkpoints.get(input.checkpointId);
      if (held === undefined) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this authorized root.",
        );
      }
      const current = files[held.path];
      const digest = async (text: string | undefined) =>
        text === undefined ? undefined : sha256Hex(new TextEncoder().encode(text));
      const file = {
        path: held.path,
        current: await digest(current),
        restored: await digest(held.before),
      };
      return {
        checkpointId: input.checkpointId,
        files: [file],
        fingerprint: `${file.path}:${file.current ?? "-"}`,
      };
    },
    async changePath(input) {
      commandCount += 1;
      const path = normalizeRelativePath(input.path);
      const current = files[path];
      if (current === undefined) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          `"${input.path}" does not exist; nothing was changed.`,
        );
      }
      const id = `cp-${nextCheckpoint++}`;
      checkpoints.set(id, {
        path,
        before: current,
        // 归属跟着这一笔走，和真 Host 同一条：一次删文件打的检查点
        // 也要属于某个人，否则按 Session 列不到、回退也回不了。
        sessionId: input.sessionId,
        runId: input.runId,
        takenAtMs: clock.read().wallTimeMs,
      });
      delete files[path];
      const to = input.to === undefined ? undefined : normalizeRelativePath(input.to);
      if (to !== undefined) {
        files[to] = current;
      }
      return { path, to, checkpointId: id };
    },
    async applyPatch(proposal) {
      commandCount += 1;
      const path = normalizeRelativePath(proposal.path);
      const current = files[path];
      const expected = proposal.baseText === "" ? undefined : proposal.baseText;
      // 和真实 Host 同一条判据：基础内容不一致就冲突，不覆盖。
      if (current !== expected) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          "That file changed after the patch was prepared; the patch was not applied.",
        );
      }
      const id = `cp-${nextCheckpoint++}`;
      checkpoints.set(id, {
        path,
        before: current,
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
      if (input.expectPreview !== undefined) {
        const now = await this.previewRewind({
          rootRef: input.rootRef,
          checkpointId: input.checkpointId,
        });
        if (now.fingerprint !== input.expectPreview) {
          throw createPrologueError(
            "CHECKPOINT_STALE",
            "The files changed since that rewind was previewed; nothing was written.",
          );
        }
      }
      commandCount += 1;
      const held = checkpoints.get(input.checkpointId);
      if (held === undefined) {
        throw createPrologueError("CHECKPOINT_NOT_FOUND", "There is no such checkpoint.");
      }
      if (held.before === undefined) {
        delete files[held.path];
      } else {
        files[held.path] = held.before;
      }
      return { restored: [held.path] };
    },
    async runCommand(request) {
      commandCount += 1;
      // 内存 Host 不真的起进程。它只证明状态机：脚本给什么就回什么。
      const scripted = options.commands?.[request.executable];
      if (scripted === undefined) {
        return { exitCode: 127, stdout: "", stderr: "not found", truncated: false, timedOut: false };
      }
      return {
        exitCode: scripted.exitCode ?? 0,
        stdout: scripted.stdout ?? "",
        stderr: scripted.stderr ?? "",
        truncated: scripted.truncated ?? false,
        timedOut: scripted.timedOut ?? false,
      };
    },
    async readFile(input) {
      const path = relativeKey(input.rootRef, input.path);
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
      return { path, text, digest: await sha256Hex(new TextEncoder().encode(text)) };
    },
    async readBytes(input) {
      const path = relativeKey(input.rootRef, input.path);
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

function nextFrames(script: MemoryHostScript, turn: number): readonly string[] {
  if (script.turns !== undefined) {
    const current = script.turns[turn];
    if (current === undefined) {
      throw createPrologueError("MODEL_NETWORK_FAILED", "No more scripted model turns.");
    }
    return current.frames;
  }
  return script.frames ?? [];
}

function relativeKey(rootRef: ExactRef<"authorized-root">, path: string): string {
  if (rootRef.kind !== "authorized-root") {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "rootRef is invalid.");
  }
  return normalizeRelativePath(path);
}

function childOf(prefix: string, filePath: string): string | undefined {
  if (prefix === ".") {
    return filePath;
  }
  if (filePath === prefix) {
    return filePath.slice(filePath.lastIndexOf("/") + 1);
  }
  if (filePath.startsWith(`${prefix}/`)) {
    return filePath.slice(prefix.length + 1);
  }
  return undefined;
}
