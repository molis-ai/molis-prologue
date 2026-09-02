import {
  assertClockAdvanced,
  createPrologueError,
  validateAppIdentity,
  type AppIdentity,
  type ClockReading,
  type ExactRef,
  type RuntimeIdentity,
} from "../../kernel/core/index.js";
import { DENY_ALL, HOST_PROTOCOL_MAJOR, isCapabilityPresent } from "../../host/core/index.js";
import {
  assertCapability,
  buildCapabilityReport,
  createSeededRandom,
  createSystemRandom,
  runIdempotent,
  ScopedStorage,
  type CapabilityReport,
  type IdempotentOutcome,
  type RandomSource,
} from "../../runtime/core/index.js";
import type {
  CredentialSnapshot,
  CredentialWriteInput,
  HostCapability,
  HostCapabilityTable,
  HostHandshakeReceipt,
  NetworkAllowance,
  PrologueHost,
  WorkspaceGrant,
} from "../../host/core/index.js";
import { createSession, type Session } from "../../session/core/session.js";

export type RuntimeState = "starting" | "ready" | "failed" | "stopped";

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  /** Host 报的能力表原样透出。App 可以读，但不能自己宣布已隔离。 */
  readonly capabilities: HostCapabilityTable;
  /** 请求要的和实际具备的都在这里，事后对得上「当时装了什么」。 */
  readonly capabilityReport: CapabilityReport;
  /**
   * 按本应用身份隔离的本机存储。两个 App 在同一台电脑上读不到彼此的
   * 数据；越权的形状是「没有」而不是「不许」。
   */
  readonly store: ScopedStorage;
  /**
   * 可复现随机源。领域不直取系统随机——抖动要能在同一颗种子下复现。
   */
  readonly random: RandomSource;
  /**
   * 幂等地跑一次命令。同键同内容回放上次结果，同键不同内容冲突。
   */
  idempotent<T>(
    input: { readonly command: string; readonly key: string; readonly fingerprint: string },
    run: () => Promise<T>,
  ): Promise<IdempotentOutcome<T>>;
  /** 领域和 App 问「现在几点」的唯一入口，不直取系统时钟。 */
  readClock(): Promise<ClockReading>;
  readonly credentials: {
    /** 写入或清除（空字节即清除）。回来只有引用和状态，没有明文。 */
    write(input: CredentialWriteInput): Promise<CredentialSnapshot>;
    /** 查状态，不读明文。 */
    inspect(input: {
      readonly ref: ExactRef<"credential">;
      readonly label: string;
    }): Promise<CredentialSnapshot>;
  };
  readonly sessions: {
    create(): Promise<Session>;
  };
  readonly workspace: {
    authorize(input: { readonly path: string }): Promise<WorkspaceGrant>;
  };
  shutdown(): Promise<void>;
}

export interface CreateRuntimeInput {
  readonly app: AppIdentity;
  readonly host: PrologueHost;
  /**
   * App 声明自己非要有的 Host 能力。任一项不是 `present` 就创建失败，
   * 而不是先建出 Runtime、跑到一半才发现没有。
   *
   * 时钟不用写：Runtime 自己就靠它，永远是必需的。
   */
  readonly require?: readonly HostCapability[];
  /**
   * App 声明它要用哪些出网通道。**默认全关**——不写就一次也出不去。
   * 这是收紧，不是授权：Host 仍然独立挡住私网、明文和跨来源重定向。
   */
  readonly network?: NetworkAllowance;
  /**
   * 固定随机种子。**只给测试用**：同一颗种子下对外可见的抖动可复现。
   * 不给就用系统源。
   */
  readonly randomSeed?: number;
}

/** Runtime 本身离不开的能力。App 的 `require` 只能加，不能减。 */
const ALWAYS_REQUIRED: readonly HostCapability[] = ["clock"];

export async function createRuntime(input: CreateRuntimeInput): Promise<Runtime> {
  const app = validateAppIdentity(input.app);
  if (input.host === undefined || input.host === null) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A Host is required.");
  }

  // 握手是这条链上唯一先发的命令。它之后的每一次检查失败都必须
  // 让后续 Host 命令次数为零——所以先全部核完，再交出 Runtime。
  const receipt = await input.host.handshake({ app });
  assertProtocol(receipt.manifest);
  assertCapabilities(receipt.manifest.capabilities, input.require ?? []);
  // 放行声明必须在交出 Runtime 之前落到 Host 上，否则会出现
  // 「Runtime 已 ready 但闸还没设」的空窗。
  await input.host.allowNetwork(input.network ?? DENY_ALL);

  const identity: RuntimeIdentity = {
    app,
    ownerSubjectId: receipt.ownerSubjectId,
    runtimeInstanceId: receipt.runtimeInstanceId,
  };
  let state: RuntimeState = "ready";
  let lastClock: ClockReading = receipt.clockBaseline;
  const report = buildCapabilityReport(receipt.manifest.capabilities, input.require ?? []);
  const store = new ScopedStorage(input.host.storage, identity);
  const random =
    input.randomSeed === undefined ? createSystemRandom() : createSeededRandom(input.randomSeed);
  const runtime: Runtime = {
    get identity() {
      return identity;
    },
    get state() {
      return state;
    },
    get capabilities() {
      return receipt.manifest.capabilities;
    },
    get capabilityReport() {
      return report;
    },
    get store() {
      // 落盘要 Host 真有存储。没有就在这里失败，外部副作用为零，
      // 而不是给一个假装能落盘的视图。
      assertReady(state);
      assertCapability(report, "storage", "Local persistence");
      return store;
    },
    get random() {
      return random;
    },
    async idempotent<T>(
      idempotentInput: { readonly command: string; readonly key: string; readonly fingerprint: string },
      run: () => Promise<T>,
    ): Promise<IdempotentOutcome<T>> {
      assertReady(state);
      assertCapability(report, "storage", "Idempotency keys");
      return runIdempotent(store, idempotentInput, run);
    },
    async readClock(): Promise<ClockReading> {
      assertReady(state);
      return assertClockAdvanced(lastClock, (lastClock = await input.host.readClock()));
    },
    credentials: {
      async write(writeInput: CredentialWriteInput): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.writeCredential(writeInput);
      },
      async inspect(inspectInput: {
        readonly ref: ExactRef<"credential">;
        readonly label: string;
      }): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.inspectCredential(inspectInput);
      },
    },
    sessions: {
      async create(): Promise<Session> {
        assertReady(state);
        return createSession({ host: input.host });
      },
    },
    workspace: {
      async authorize(authorizeInput: { readonly path: string }): Promise<WorkspaceGrant> {
        assertReady(state);
        return input.host.authorizeRoot(authorizeInput);
      },
    },
    async shutdown(): Promise<void> {
      state = "stopped";
    },
  };
  return runtime;
}

function assertProtocol(manifest: HostHandshakeReceipt["manifest"]): void {
  if (manifest.protocol.major !== HOST_PROTOCOL_MAJOR) {
    throw createPrologueError(
      "HOST_PROTOCOL_MISMATCH",
      `This build speaks Host protocol ${HOST_PROTOCOL_MAJOR}.x; the Host speaks ` +
        `${manifest.protocol.major}.${manifest.protocol.minor}.`,
    );
  }
}

/**
 * 求交，不是求并：Runtime 只能收紧，不能替 Host 宣布有什么。
 * `undetermined` 按缺处理——探不出来的隔离不能当成已有。
 */
function assertCapabilities(
  table: HostCapabilityTable,
  requested: readonly HostCapability[],
): void {
  const needed = [...new Set([...ALWAYS_REQUIRED, ...requested])];
  const missing = needed
    .filter((capability) => !isCapabilityPresent(table, capability))
    .map((capability) => `${capability} is ${table[capability]}`);
  if (missing.length > 0) {
    throw createPrologueError(
      "HOST_CAPABILITY_MISSING",
      `This Host cannot provide every required capability: ${missing.join(", ")}.`,
    );
  }
}

function assertReady(state: RuntimeState): void {
  if (state !== "ready") {
    throw createPrologueError("RUNTIME_NOT_READY", "Runtime is not ready.");
  }
}
