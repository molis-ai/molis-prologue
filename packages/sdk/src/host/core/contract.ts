import type { NetworkAllowance, NetworkChannel } from "./network-guard.js";
import type { HostStorage } from "./storage-contract.js";
import type {
  AppIdentity,
  ClockReading,
  ExactRef,
  SecretIngress,
} from "../../kernel/core/index.js";

/**
 * 密钥的状态。查状态不是读明文——这些值里永远没有那串字符。
 *
 * - `ready`：能用。
 * - `missing`：没有（含被空字符串清除掉的）。
 * - `reauth_required`：还在，但要用户重新验证。
 * - `unavailable`：钥匙串本身开不出来。和 `missing` 意思不同：
 *   一个该让用户重填，一个不该。
 * - `reconcile`：上一次写入结果未知，要人来核。
 *
 * 现役 Host 会产出 `ready` / `missing` / `unavailable`；
 * 另两个要等刷新轮换和持久化进入切片才有产出方，但消费方现在就得处理。
 */
export type CredentialState =
  | "ready"
  | "missing"
  | "reauth_required"
  | "unavailable"
  | "reconcile";

export interface HostHandshakeRequest {
  readonly app: AppIdentity;
}

/** 本协议版本。Host 报的 major 对不上就失败，不降级成「先用着」。 */
export const HOST_PROTOCOL_MAJOR = 1;
export const HOST_PROTOCOL_MINOR = 0;

/**
 * Host 能力闭集。每一项对应一份需求分册，新增能力要先有分册。
 * 不用自由字符串——扁平字符串表只能表达「有」，说不清「不可用」和「未确定」。
 */
export const HOST_CAPABILITIES = [
  "secrets",
  "network",
  "clock",
  "storage",
  "sandbox",
  "workspace.read",
  "workspace.write",
  "workspace.command",
  "resource.intake",
] as const;

export type HostCapability = (typeof HOST_CAPABILITIES)[number];

/**
 * - `present`：真的有，可以用。
 * - `absent`：这台 Host 没这个能力。
 * - `unavailable`：有实现但当前用不了（钥匙串锁了、驱动缺了）。
 * - `undetermined`：探不出来。**不能当有**——按缺处理。
 */
export type HostCapabilityState = "present" | "absent" | "unavailable" | "undetermined";

export type HostCapabilityTable = Readonly<Record<HostCapability, HostCapabilityState>>;

export interface HostCapabilityManifest {
  readonly schemaVersion: 1;
  readonly protocol: Readonly<{ major: number; minor: number }>;
  readonly hostInstanceId: string;
  readonly platform: "macos" | "windows" | "linux" | "unknown";
  readonly capabilities: HostCapabilityTable;
}

/** 只有 `present` 算有。其余三态一律按缺处理。 */
export function isCapabilityPresent(table: HostCapabilityTable, capability: HostCapability): boolean {
  return table[capability] === "present";
}

export interface HostHandshakeReceipt {
  readonly ownerSubjectId: string;
  readonly runtimeInstanceId: string;
  readonly hostInstanceId: string;
  readonly manifest: HostCapabilityManifest;
  readonly clockBaseline: ClockReading;
}

export interface CredentialWriteInput {
  readonly label: string;
  /** 空字节表示清除。清除之后状态是 `missing`，不是错误。 */
  readonly secret: SecretIngress;
}

export interface CredentialSnapshot {
  readonly ref: ExactRef<"credential">;
  readonly label: string;
  readonly state: CredentialState;
}

export type ModelAuthScheme = "bearer" | "x-api-key";

/**
 * 请求体里的一个附件占位。
 *
 * 体里放的是占位串，**字节由 Host 在派出那一刻替进去**——和密钥走的是
 * 同一条路子：域代码从头到尾没见过内容。
 */
export interface AttachmentSubstitution {
  /** 体里那段占位串。Host 找到它，换成 base64 的内容。 */
  readonly placeholder: string;
  /** Host 暂存里的哪一份。 */
  readonly stageId: string;
}

export interface ModelNetworkPrepareInput {
  /** 这一次算哪一类出网。放行了模型不等于放行了网页。 */
  readonly channel: NetworkChannel;
  readonly endpoint: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly body: Uint8Array;
  readonly timeoutMs: number;
  readonly authScheme: ModelAuthScheme;
  readonly extraHeaders?: Readonly<Record<string, string>>;
  /**
   * 派出前要替进体里的附件。**Host 侧替换**——把整图 base64 进 JS
   * 再拼进 body，就等于「界面进程不持有整图」那条从没成立过。
   */
  readonly attachments?: readonly AttachmentSubstitution[];
}

export interface ModelNetworkHandle {
  readonly id: string;
}

export type ModelNetworkInspectStatus = "prepared" | "running" | "completed" | "failed" | "cancelled";

export interface ModelNetworkInspect {
  readonly status: ModelNetworkInspectStatus;
}

export type ModelNetworkExecuteOutcome = "completed" | "cancelled";

export interface WorkspaceGrant {
  readonly ref: ExactRef<"authorized-root">;
  readonly displayName: string;
}

export interface WorkspaceEntry {
  readonly path: string;
  readonly kind: "file" | "dir";
}

export interface WorkspaceMatch {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/** 一次补丁提案。**基础内容要一起交**，Host 应用前拿它核对。 */
export interface PatchProposal {
  readonly rootRef: ExactRef<"authorized-root">;
  readonly path: string;
  /** 准备时读到的内容。空串表示「这个文件当时不存在」。 */
  readonly baseText: string;
  readonly nextText: string;
}

export interface PatchReceipt {
  readonly path: string;
  /** 磁盘上现在的字节数。 */
  readonly byteLength: number;
  /** 应用前打的检查点。回退按它找。 */
  readonly checkpointId: string;
  /**
   * 写完之后**盘上那些字节**的 SHA-256。
   *
   * 读取给的是「写之前是哪一份」，这个给的是「现在是哪一份」。两头都由
   * Host 说，上层才能不猜地回答「这份东西存到哪一版了」。
   */
  readonly digest: string;
}

export interface CommandRequest {
  readonly rootRef: ExactRef<"authorized-root">;
  /** 可执行文件名。**不是一段 shell 字符串。** */
  readonly executable: string;
  readonly argv: readonly string[];
  /** 相对授权根的工作目录。 */
  readonly cwd: string;
  /** 允许透传的环境变量名。名单之外一律不给。 */
  readonly envAllowlist: readonly string[];
  readonly timeoutMs: number;
}

export interface CommandReceipt {
  /** 退出码。**这不是「测试通过」的产品结论**，只是执行事实。 */
  readonly exitCode: number | undefined;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly timedOut: boolean;
}

/**
 * 不透明来源。**JS 拿不到路径，也拿不到字节**——只有一个引用、长度和摘要。
 * 摘要用来核「发布的和当初点的是同一份」。
 */
export interface IntakeSource {
  readonly ref: ExactRef<"intake-source">;
  readonly byteLength: number;
  /** 内容摘要（sha-256 的十六进制）。 */
  readonly digest: string;
  /** Host 按魔数嗅出来的类型。**不信文件扩展名**——那是用户能改的。 */
  readonly mediaType: string;
}

export interface IntakeReceipt {
  readonly byteLength: number;
  readonly digest: string;
  readonly mediaType: string;
}

/**
 * Host 侧的吸入。字节从磁盘直接进 Host 暂存区，
 * **一次也不经过 JavaScript**。
 */
export interface HostIntake {
  /**
   * 在授权根内签发来源。越根或符号链接逃逸都失败，且不写任何字节。
   *
   * `maxBytes` 在**读第一个字节之前**判——签发要算摘要，先把整份读一遍
   * 再说「太大了」，等于让一个超大文件白占一次全盘读。
   */
  open(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
    readonly maxBytes: number;
  }): Promise<IntakeSource>;
  /**
   * 把来源的字节写进 Host 暂存。回执只有长度和摘要——
   * 返回字节就等于把「界面进程不持有整图」这条作废了。
   */
  stage(input: {
    readonly source: ExactRef<"intake-source">;
    readonly stageId: string;
  }): Promise<IntakeReceipt>;
  /** 整批发布。**要么全部成为正式内容，要么一个都不是。** */
  publish(input: { readonly stageIds: readonly string[] }): Promise<void>;
  /** 丢弃暂存。取消或崩溃留下的孤儿走这里。 */
  discard(input: { readonly stageIds: readonly string[] }): Promise<void>;
  /** 分块读回已发布的字节。一次最多 `length`，永远不给整份。 */
  read(input: {
    readonly stageId: string;
    readonly offset: number;
    readonly length: number;
  }): Promise<{ readonly bytes: Uint8Array; readonly done: boolean }>;
}

export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  /**
   * App 声明它要用哪些出网通道。**默认全关**：不声明就一次也出不去。
   * 这是收紧，不是授权——Host 仍然独立挡住私网、明文和跨来源重定向。
   */
  allowNetwork(allowance: NetworkAllowance): Promise<void>;
  /**
   * 本机持久化原语。**能力表里 `storage` 不是 `present` 时这里必须不可用**，
   * 不能给一个装作能落盘的实现。
   */
  readonly storage: HostStorage;
  /** 领域问「现在几点」的唯一入口。Host 内部可以用系统钟，领域不行。 */
  readClock(): Promise<ClockReading>;
  writeCredential(input: CredentialWriteInput): Promise<CredentialSnapshot>;
  /** 查状态，不读明文。 */
  inspectCredential(input: {
    readonly ref: ExactRef<"credential">;
    readonly label: string;
  }): Promise<CredentialSnapshot>;
  prepareModelNetwork(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle>;
  executeModelNetwork(input: {
    readonly handle: ModelNetworkHandle;
    readonly onFrame: (chunk: string) => void;
  }): Promise<ModelNetworkExecuteOutcome>;
  cancelModelNetwork(handle: ModelNetworkHandle): Promise<void>;
  inspectModelNetwork(handle: ModelNetworkHandle): Promise<ModelNetworkInspect>;
  authorizeRoot(input: { readonly path: string }): Promise<WorkspaceGrant>;
  listDir(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  searchFiles(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly query: string;
    readonly path: string;
  }): Promise<{ readonly matches: readonly WorkspaceMatch[] }>;
  /**
   * 读一个文件。**摘要和正文出自同一次读取**。
   *
   * `digest` 是那些字节的 SHA-256，算在 UTF-8 解码之前——所以它认的是
   * 盘上的字节。上层靠它回答「这份内容还是不是刚才那一份」；在 JS 里
   * 重算会经过一次编解码往返，那就不是同一个断言了。
   */
  readFile(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly path: string; readonly text: string; readonly digest: string }>;
  /**
   * 应用一次补丁。**Host 在写之前重新核对基础内容**——
   * 不一致就冲突，不做谁后写谁赢。同一工作区的写入串行。
   */
  applyPatch(proposal: PatchProposal): Promise<PatchReceipt>;
  /** 按检查点回退。回退本身也是一次受控动作，由调用方过门。 */
  rewindToCheckpoint(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly checkpointId: string;
  }): Promise<{ readonly restored: readonly string[] }>;
  /** 跑一条命令。`executable + argv`，Host 不调 shell 解释字符串。 */
  runCommand(request: CommandRequest): Promise<CommandReceipt>;
  /**
   * 本机大文件吸入。**能力表里 `resource.intake` 不是 `present` 时
   * 这里必须是 `undefined`**——不能给一个假装能吸入的实现。
   */
  readonly intake?: HostIntake;
}
