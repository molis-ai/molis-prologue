import type { WorkspaceTextFile, WorkspaceTextRequest } from "./workspace-text.js";
import type { NetworkAddressPolicy, NetworkAllowance, NetworkChannel } from "./network-guard.js";
import type { SandboxGrants } from "./sandbox-grants.js";
import type { HostStorage } from "./storage-contract.js";
import type {
  AppIdentity,
  ClockReading,
  ExactRef,
  SecretIngress,
  PrologueErrorCode,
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

/**
 * 本协议版本。Host 报的 major 对不上就失败，不降级成「先用着」。**和 Rust `prologue-host-contract` 同一对数。**
 *
 * 握手只看 major，所以**线形状变了就升 major**：minor 只给「多报几样、老的一侧照样读得懂」的变化。
 * major 2：握手带 `detached` 与 `enterpriseNetwork`；`hook` 通道；准备请求是一份结构；正文与字节走 base64；
 * 错误信封带有界的 `status` / `providerReason` / `retryable`。老的原生壳（1.x）在握手时就被拒，不会等到第一次出网才炸。
 * major 3：命令请求带 `stdin` 与 `envWithoutUserinfo`，交互读带 `waitMs`，后台 / 交互输出是滑动窗口
 * （`droppedBytes` / `stderrDroppedBytes`）。老壳（2.x）会悄悄丢掉 `stdin`（只会拦的命令型钩子就成了什么也不做）
 * 和 `envWithoutUserinfo`（带凭据的代理地址交给 MCP 子进程），所以握手就拒。
 * major 4：按需选择行窗与预览，显式指定整读拒绝条件。旧壳缺省 64 KiB，忽略选区和进度。
 * major 5：凭据枚举、独立命令字节游标与 Host 对等。
 */
export const HOST_PROTOCOL_MAJOR = 5;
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

/**
 * 这台 Host 出网怎么走、信谁签的证书。**照实报。**
 *
 * - `proxy`：`none` 直连；`configured` Host 自己配了一台；`system` 跟操作系统或
 *   进程环境里的代理设置。
 * - `trust`：`bundled` 只认内置根；`bundled+extra` 内置根之上再加 Host 配的一份；
 *   `system` 操作系统信任库。
 */
export interface EnterpriseNetworkDeclaration {
  readonly proxy: "none" | "configured" | "system";
  readonly trust: "bundled" | "bundled+extra" | "system";
}

export interface HostCapabilityManifest {
  readonly schemaVersion: 1;
  readonly protocol: Readonly<{ major: number; minor: number }>;
  readonly hostInstanceId: string;
  readonly platform: "macos" | "windows" | "linux" | "unknown";
  /** The native Host explicitly enables individually approved commands outside the workspace. */
  readonly commandEscalation?: boolean;
  readonly capabilities: HostCapabilityTable;
  /**
   * 企业网络：代理与信任。两台 Host 都照实报；**读不出来就是 `undefined`**，读的一侧不猜。
   * 证书字节和代理口令永远不在这里——这里只说「走不走、信谁」。
   */
  readonly enterpriseNetwork?: EnterpriseNetworkDeclaration;
  /**
   * 图形窗口关掉之后，这台 Host 还在不在。
   *
   * **只有 Host 答得出**，而且**没有它就没人能诚实回答「关窗口还在跑
   * 吗」**：后台队列拿它决定能不能这么说。桌面壳里托管的那个进程跟着
   * 窗口一起没，所以报 `false`；无界面装配报 `true`。
   *
   * **拿不准就报 `false`。** 说小了只是不能吹这一句，说大了是让人
   * 关掉窗口去睡觉，而那件事根本没在跑。
   */
  readonly detached: boolean;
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
  /** Only in Host memory. An unsupported native backend rejects the write. */
  readonly temporary?: true;
  readonly label: string;
  /** 空字节表示清除。清除之后状态是 `missing`，不是错误。 */
  readonly secret: SecretIngress;
}

export interface CredentialSnapshot {
  readonly ref: ExactRef<"credential">;
  readonly label: string;
  readonly state: CredentialState;
  /**
   * 这一把钥匙被换过几次。**替换要按它做 CAS**。
   *
   * 没有版本就没法说「我要换掉的是我刚读到的那一份」——两个并发的
   * 轮换会互相盖掉，而且谁都不知道。
   */
  readonly version: number;
}

/** 替换：**按引用换掉同一把钥匙**，不是再写一把新的。 */
export interface CredentialReplaceInput {
  readonly ref: ExactRef<"credential">;
  /** 空字节表示清除这一把。清除之后状态是 `missing`，不是错误。 */
  readonly secret: SecretIngress;
  /**
   * 期望的当前版本。给了就做 CAS：对不上报冲突且**一个字节都不换**。
   * 不给就是无条件替换——只有在调用方确实不关心并发时才该这么用。
   */
  readonly expectedVersion?: number;
}

/**
 * 毁钥回执。
 *
 * `destroyed` 是 Host 说的：钥匙串里那份材料**真的没了**。JS 侧删掉自己
 * 那张表不算数——那只是忘了它在哪，不是它不在了。
 */
export interface CredentialDestruction {
  readonly ref: ExactRef<"credential">;
  readonly destroyed: true;
}

/**
 * Host 认得的沙箱档。
 *
 * 和 `effect-policy` 那个同名类型是**同一套字面量**，但故意各自声明：
 * Host 不该 import 领域模块（跨模块只走 Port），而这份合同是 Host 的。
 */
export type HostSandboxPosture = "read-only" | "workspace-write" | "danger-full-access";

/**
 * 钥匙怎么放进请求。`none` 表示**这一次没有钥匙**——公开网页、公开 MCP、钩子，以及本机模型。
 *
 * 模型通道上的 `none` 只许打回环（显式放行了回环）和 App 点名的局域网主机（Node Host 的
 * `allowedPrivateHosts`）：无密码的 Ollama / LM Studio / vLLM。别的模型调用不带钥匙，Host 在准备时就拒。
 * 模型模块用的是同一个类型（`model/core/types.ts` 转出这一份）。
 */
export type ModelAuthScheme = "bearer" | "x-api-key" | "x-goog-api-key" | "x-subscription-token" | "none";

/** 出网允许的 HTTP 方法。缺省 POST；DELETE 只给 MCP 结束会话。 */
export type ModelNetworkMethod = "POST" | "DELETE" | "GET";

/**
 * 最终 HTTP 响应头里 MCP 需要的那三个有界字段。
 *
 * **不是任意 headers。** session id 只给 MCP 消费，不进普通错误或日志。
 */
/**
 * 响应元信息那两个字段各自的上界。
 *
 * **两台 Host 共用这一份。** 各记一份的话，一边调了另一边不会跟着调，
 * 于是同一份响应在一台 Host 上收得下、另一台收不下——而那种差别只会在
 * 换 Host 的时候冒出来。
 */
export const MAX_RESPONSE_CONTENT_TYPE_CHARS = 256;
export const MAX_RESPONSE_SESSION_ID_CHARS = 4096;

export interface ModelNetworkResponseInfo {
  readonly status: number;
  readonly contentType?: string;
  readonly mcpSessionId?: string;
}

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
  /** Restricts each literal and resolved address, including dispatch-time DNS. Never grants Host network access. */
  readonly addressPolicy?: NetworkAddressPolicy;
  /** Only GET of an image URL returned by this completed model call. No body, credentials, headers or redirects. */
  readonly imageDownloadOf?: ModelNetworkHandle;
  /** Bounds both declared and streamed response bytes at the Host. */
  readonly maxResponseBytes?: number;
  /** 这一次算哪一类出网。放行了模型不等于放行了网页。 */
  readonly channel: NetworkChannel;
  readonly endpoint: string;
  /**
   * 这一次用哪把钥匙。**`web` / `mcp` / `hook` 通道可以不给**——公开网页和本机
   * MCP 服务常常没有钥匙。
   *
   * `model` 通道不给时 `authScheme` 必须是 `none`，而且只许打回环或 App 点名的局域网主机
   * （本机模型）；别处 Host 在准备时就拒。
   */
  readonly credentialRef?: ExactRef<"credential">;
  /**
   * 这一次用哪一种 HTTP 方法。不给就是 POST。
   *
   * DELETE **只给 mcp 通道**；GET 给 web / mcp 和模型通道的改图下载；别的组合 Host 在准备时拒绝。
   */
  readonly method?: ModelNetworkMethod;
  readonly body: Uint8Array;
  /**
   * 下面两张表的缺省值。**不是整条流的总时长**——一条一直在吐字的长流不该被它掐掉。
   */
  readonly timeoutMs: number;
  /**
   * 「连上」的上限：发出去到拿到最终响应头（含重定向各跳），**拿到头就撤**。不给就用 `timeoutMs`。
   */
  readonly connectTimeoutMs?: number;
  /**
   * 「等新字节」的上限：帧与帧之间；`model` 通道上还有请求发完之后等第一个字节那一段。不给就用 `timeoutMs`。
   *
   * 不设总时长表：总超时会掐掉还在吐字的长流，拿到头后只看静默（两台 Host 同一口径）。
   */
  readonly idleTimeoutMs?: number;
  /** What the App reads from the provider's answer, by name (`ModelNetworkInspect.answer`). Nothing else of it leaves the Host. */
  readonly answerFields?: ModelAnswerFields;
  readonly authScheme: ModelAuthScheme | { readonly mcpHeader: string };
  readonly extraHeaders?: Readonly<Record<string, string>>;
  /**
   * 派出前要替进体里的附件。**Host 侧替换**——把整图 base64 进 JS
   * 再拼进 body，就等于「界面进程不持有整图」那条从没成立过。
   *
   * 暂存来自 `resource.intake` 或原生 Host 的 `claimModelImage`，后者不授予导入或读取权限。
   */
  readonly attachments?: readonly AttachmentSubstitution[];
}

export interface ModelNetworkHandle {
  readonly id: string;
}

/** Failure facts shared by the next authorization check and the dispatched call's receipt. */
export interface ModelAttemptFailure {
  readonly code: PrologueErrorCode;
  readonly status?: number;
  readonly retryable: boolean;
  readonly dispatched: boolean;
  readonly unanswered: boolean;
}

/** One candidate send. No credential reference, request body, headers, URL userinfo, query or fragment. */
export interface ModelDispatchAttempt {
  readonly callId: string;
  /** One-based per logical call. A failed preparation can advance the sequence without a send. */
  readonly sequence: number;
  readonly kind: "first" | "retry" | "fallback";
  /** Whether this send targets the primary endpoint or a fallback entry (preserved across retries of that fallback). */
  readonly route?: "primary" | "fallback";
  /** Zero-based index into `fallback` when `route === "fallback"`. */
  readonly fallbackIndex?: number;
  readonly target: Readonly<{ protocol: string; endpoint: string; model: string }>;
  readonly previousFailure?: ModelAttemptFailure;
}

/**
 * Named parts of a provider's answer an App may read: its own gateway's headers and error codes. At most
 * `MAX_ANSWER_FIELDS` of each, and never a header that carries a key or a cookie. A value over `MAX_ANSWER_FIELD_CHARS`
 * characters, one that holds the key this call was sent with, or a rejection field that is not text, a finite number or a
 * boolean, is left out rather than cut. A rejection's body is read for a few seconds and `PROVIDER_REJECTION_READ_BYTES` at
 * most: of a longer one, or one that is not JSON, no field is known. Only for the `model` channel.
 */
export interface ModelAnswerFields {
  /** Response header names. */
  readonly headers?: readonly string[];
  /** Fields of the JSON body of a rejection, by dotted path (`error.code`), up to three levels deep. */
  readonly rejection?: readonly string[];
}
export const MAX_ANSWER_FIELDS = 16;
export const MAX_ANSWER_FIELD_CHARS = 256;

/** What a provider answered with, limited to the fields that were asked for by name. */
export interface ModelAnswer {
  readonly status: number;
  /** By lower-case name. */
  readonly headers: Readonly<Record<string, string>>;
  /** By the path asked for; empty for an answer that was not a rejection. */
  readonly rejection: Readonly<Record<string, string | number | boolean>>;
}

export type ModelNetworkInspectStatus = "prepared" | "running" | "completed" | "failed" | "cancelled";

export interface ModelNetworkInspect {
  readonly status: ModelNetworkInspectStatus;
  /**
   * 这次的字节**有没有真的出去过**。
   *
   * `false` 只在 Host 能确定它从没上线时才给——域名没解出来、连接被
   * 拒、许可在派出前就作废。**说不清楚就是 `true`**：结果未知不等于
   * 没发生，那一次可能已经跑完并计了费。
   */
  readonly dispatched: boolean;
  /**
   * 对方**明确说**这次可以安全再发一次（429、503 这类）。
   *
   * 默认 `false`。不是「我们猜它幂等」，是「它自己这么说」。
   */
  readonly retryable: boolean;
  /**
   * 对方给的 `Retry-After`，毫秒。给了就按它等，不自己拍一个退避。
   * `undefined` 表示没给。
   */
  readonly retryAfterMs: number | undefined;
  /** 断时一个回答字节都没收到（对方可能已计费）：重试按 `RetryPolicy.maxUnansweredAttempts` 小上限算。 */
  readonly unanswered?: true;
  /** 请求发完之后等太久没有新字节，掐断了：一直不回头，或回了头之后静默。 */
  readonly idleTimedOut?: true;
  /** What was asked for by `answerFields`, once the final response headers were in. */
  readonly answer?: ModelAnswer;
}

export type ModelNetworkExecuteOutcome = "completed" | "cancelled";

/**
 * 「这一笔到底派出去没有」。**只有 Host 答得出。**
 *
 * - `not-dispatched`：Host 确定它没上路。重做是安全的。
 * - `dispatched`：上路了，而且有可寻址回执。
 * - `unknown`：准备过，但没等到回执——**进对账，不许自动重做**。
 *
 * JavaScript 侧的计数器不算：那是本进程的记忆，崩溃就没了。
 */
export type DispatchState = "not-dispatched" | "dispatched" | "unknown";

/** 一次性派出许可。用掉就没了，过期作废。 */
export interface DispatchPermit {
  readonly id: string;
  /** Opaque Host address, equal to openDispatch's input key. It is not the App's original request key. */
  readonly fingerprint: string;
  readonly expiresAtMs: number;
}

/** 按指纹问回来的答案。 */
export interface DispatchReceipt {
  readonly fingerprint: string;
  readonly state: DispatchState;
  /** `dispatched` 才有：可寻址的回执 id。 */
  readonly receiptId: string | undefined;
  /** 成功还是失败。`unknown` 时说不出来，就是 `undefined`。 */
  readonly ok: boolean | undefined;
}

/**
 * 收口用的证明。**哪一种都只收口、不再做。**
 *
 * - `host-receipt`：Host 自己那份回执。
 * - `known-not-happened`：「已知没发生」的断言（例如目标文件的内容证明那次写从没落地）。理由可省。收成失败。
 *   与人确认一样只能经 App 的 `runtime.effects.reconcile` 给，由 App 担保；唯一的例外是动手的那个执行器在自己那次
 *   调用里交出的 `lateOutcome`。
 * - `person-confirmed-happened`：人确认那一笔已经发生了。收成成功，但**没有 Host 回执**；`Effect.confirmedBy`
 *   记下这是人确认的。SDK 不核是不是真人——由给出它的 App 担保（和记忆的 `by: "person"` 一样）。只能经 App 的
 *   `runtime.effects.reconcile` 给，模型与工具够不着。
 *
 * 别的都无效，无效就继续对账——`禁止自动再做`。
 */
export type DispatchProof =
  | { readonly kind: "host-receipt"; readonly receiptId: string }
  | { readonly kind: "known-not-happened"; readonly why?: string }
  | { readonly kind: "person-confirmed-happened"; readonly why?: string };

export interface WorkspaceGrant {
  readonly ref: ExactRef<"authorized-root">;
  readonly displayName: string;
  /** 持久化路径权限使用的根标识。调用方可显式指定，默认由 Host 从规范根路径派生。 */
  readonly durableKey?: string;
  /** 文件写入租约使用的根标识。Host 从规范根路径派生，同一目录经不同权限 id 授权仍共用。 */
  readonly leaseKey?: string;
}

export interface WorkspaceEntry {
  readonly path: string;
  readonly kind: "file" | "dir";
}

/** 一次补丁提案。**基础内容要一起交**，Host 应用前拿它核对。 */
export interface PatchProposal {
  readonly rootRef: ExactRef<"authorized-root">;
  readonly path: string;
  /**
   * 准备时读到的正文。空串只表示当时是空文件或还不存在——
   * **存在性看 `baseExists`**，禁止把空串猜成「没有这个文件」。
   */
  readonly baseText: string;
  /** 准备时目标是否存在。从实际读取结果取得，不是从空串推断。 */
  readonly baseExists: boolean;
  readonly nextText: string;
  /**
   * 这一笔属于哪个 Session。检查点按它隔离。
   *
   * 不给就是没有归属——那时它仍然记得下来，只是按 Session 列的时候
   * 列不到。**不编一个**：编出来的归属会让人回退到别的会话的改动上。
   */
  readonly sessionId?: string;
  /**
   * 这一笔属于哪一次 Run。
   *
   * 「回到那条消息那一刻」靠的就是它：**哪几本账在那条消息之后，
   * 它们打的检查点就要回**。时刻做不了这件事——一次提问和紧接着的
   * 一次写落在同一毫秒里是常事，那时先后是分不出来的。
   *
   * 不给就是不属于任何一次 Run（App 自己改的），**回退不碰它**。
   */
  readonly runId?: string;
}

/**
 * Host 分开核对存在性和正文。空文件不是不存在。
 *
 * `current === undefined` 只表示目标缺失；读失败必须在走到这里之前
 * 变成错误，不能冒充缺失。
 */
export function patchBaseUnchanged(
  current: string | undefined,
  proposal: Pick<PatchProposal, "baseExists" | "baseText">,
): boolean {
  if (proposal.baseExists) {
    return current !== undefined && current === proposal.baseText;
  }
  return current === undefined;
}

export interface Lease {
  readonly id: string;
  readonly resource: string;
  /** 谁占着。崩溃之后靠它看出是谁。 */
  readonly holder: string;
  readonly expiresAtMs: number;
}

export interface LeaseRecord extends Lease {
  /** 已经过期。**过期不等于操作没做完**——上层要自己去核。 */
  readonly expired: boolean;
}

export interface LogAppendReceipt {
  /** 这一条从第几个字节开始。 */
  readonly at: number;
  /** 写完之后末尾在哪。 */
  readonly end: number;
}

export interface LogSlice {
  readonly bytes: Uint8Array;
  /** 下一次从这里读。 */
  readonly next: number;
  /**
   * 尾巴不完整。
   *
   * 崩在写一半的那条**不能当成完整记录**——它反序列化出来可能刚好
   * 是个合法对象，而里面少了半截。
   */
  /** More physical bytes follow this window. */
  readonly more?: boolean;
  readonly partialTail: boolean;
}

export interface LogHandle {
  readonly name: string;
  /** 打开这一刻最后完整记录的末尾偏移。崩溃残尾不占用下一笔的起点。 */
  readonly end: number;
  /**
   * 追加一段。**同一段日志的追加是串行的**，回这一条的起止偏移。
   *
   * 磁盘满和配额是**稳定错误**——不能让调用方以为写成功了。
   */
  append(bytes: Uint8Array): Promise<LogAppendReceipt>;
  /**
   * 按偏移读。**读不到就是读不到，不补零**；偏移越界是错误，
   * 不是空结果。
   */
  read(input: { readonly at: number; readonly maxBytes: number }): Promise<LogSlice>;
  /** 关掉。**关掉之后旧句柄失效。** */
  close(): Promise<void>;
}

export interface WorkspaceChange {
  /** **根内相对路径**，不带绝对路径——那会泄露本机布局。 */
  readonly path: string;
  readonly kind: "added" | "changed" | "removed";
  /**
   * 洪水时合并了多少条。`0` 表示这一条就是一条。
   *
   * **合并要标明**：一条不说自己代表五十条的事件，会让上层以为
   * 只动过一次。
   */
  readonly coalesced: number;
}

export interface WorkspaceWatch {
  /** 取消订阅。**已经取消的再取消一次不是错误。** */
  close(): Promise<void>;
}

export interface BackgroundOutput {
  readonly stdout: string;
  readonly stderr: string;
  /** Absolute raw byte positions, excluding an unfinished UTF-8 sequence until EOF. */
  readonly cursor: number;
  readonly stderrCursor: number;
  /** 进程结束了没有。 */
  readonly done: boolean;
  /** 结束了才有。超时或被掐时是 `undefined`。 */
  readonly exitCode: number | undefined;
  /** 因为有界而没给全。**说出来**，不是悄悄截断。 */
  readonly truncated: boolean;
  /**
   * 这一次读跳过了多少字节的 stdout：游标之后、还没读到就已经滑出输出窗口的那一段（`HP-27`）。
   * 没跳过就不出现。
   */
  readonly droppedBytes?: number;
  /** 返回的 stderr 之前丢掉了多少字节：还没交出去就已经滑出输出窗口的那一段。没丢就不出现。 */
  readonly stderrDroppedBytes?: number;
}

/**
 * 一个检查点。
 *
 * `listCheckpoints` **按打的先后回**，早的在前。这不是为了好看：同一
 * 毫秒里打两个检查点很常见，`takenAtMs` 打平的时候，调用方只能靠这个
 * 顺序把先后分开——一次要倒着回好几个检查点的回退，顺序错了就会停在
 * 中间某一版上，而人以为回到头了。
 */
export interface CheckpointSummary {
  readonly checkpointId: string;
  /** 哪个 Session 打的。跨 Session 隔离按它。 */
  readonly sessionId: string | undefined;
  /** 哪一次 Run 打的。**按消息回退按它挑**，不按时刻。 */
  readonly runId: string | undefined;
  /** 这个检查点覆盖哪几条路径。 */
  readonly paths: readonly string[];
  readonly takenAtMs: number;
}

export interface RewindFileContents {
  readonly exists: boolean;
  readonly text: string;
}

export interface RewindPreview {
  readonly checkpointId: string;
  readonly files: readonly {
    readonly path: string;
    /** 盘上现在的摘要。文件不存在时 `undefined`。 */
    readonly current: string | undefined;
    /** 回退之后会变成的那一版的摘要。当时不存在则 `undefined`（回退＝删掉）。 */
    readonly restored: string | undefined;
    /** Byte previews with verified originals. null means absent, never “unavailable”. */
    readonly byteLengths?: { readonly current: number | null; readonly restored: number | null };
    /**
     * 完整两端正文。只在 `includeContents=true` 且未超限时出现。
     * 不存在时 `exists=false` 且 `text` 为空串；已存在空文件是 `exists=true`。
     */
    readonly contents?: {
      readonly current: RewindFileContents;
      readonly restored: RewindFileContents;
    };
  }[];
  /**
   * 这一份预览的指纹。**确认时带回来复验**——外面改过或预览过期，
   * 确认必须失败且零写入。
   */
  readonly fingerprint: string;
  /** 检查点实际所属 Session。没有就明确缺失，不编造。 */
  readonly sessionId: string | undefined;
  /** 检查点实际所属 Run。没有就明确缺失。 */
  readonly runId: string | undefined;
}

export interface PathChangeReceipt {
  readonly path: string;
  /** 移动到哪。删除时是 `undefined`。 */
  readonly to: string | undefined;
  /** 动手之前打的检查点。回退按它找。 */
  readonly checkpointId: string;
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
  /** Separately authorized workspace expansion for this command only. */
  readonly escalate?: boolean;
  /** Dedicated checkout chosen by the trusted installer, never taken from model tool input. */
  readonly checkout?: { readonly directory: string; readonly localSource?: string };
  readonly rootRef: ExactRef<"authorized-root">;
  /** 可执行文件名。**不是一段 shell 字符串。** */
  readonly executable: string;
  readonly argv: readonly string[];
  /** 相对授权根的工作目录。 */
  readonly cwd: string;
  /** 允许透传的环境变量名。名单之外一律不给。 */
  readonly envAllowlist: readonly string[];
  /**
   * 名单里的这几个**值里带用户名或密码时不给**（`http://用户:密码@代理` 这种写法），其余照给。
   *
   * 判据在 Host 那一侧：读进程环境的是 Host，读不到环境的一侧（例如 WebView）查不了。
   * 不在 `envAllowlist` 里的名字不因为写在这里就被给出去。
   */
  readonly envWithoutUserinfo?: readonly string[];
  /**
   * 写进子进程 stdin 的内容。给了就整段写进去、随即关掉 stdin；不给时子进程的 stdin 是空的。
   *
   * 载荷走这里而不是 argv：argv 有长度上限（`ARG_MAX`），而且同机的人用 `ps` 就看得见。
   * 只对前台和后台命令有效；交互进程的 stdin 是活的，用 `writeInteractive` 写。
   */
  readonly stdin?: string;
  readonly timeoutMs: number;
  /**
   * 这一笔的取消凭据。**由调用方给**——Host 不发一个 id 回来，因为
   * 取消要在命令还没返回的时候发得出去，而那时回执还没有。
   */
  readonly commandId?: string;
  /**
   * 这一笔在沙箱**之内**点名再要的路径或网络。见 `SandboxGrants`。
   *
   * Host 拿到之后**再核一遍**（形状、绝对路径），有 OS 隔离时按声明
   * 放开点名的那几处、其余照旧；报 `sandbox: absent` 的 Host 需有缺失隔离的知情同意，
   * 不假装已隔离。和「跑在沙箱外」不是一回事——那一笔不带这个字段。
   */
  readonly grants?: SandboxGrants;
}

/**
 * A program the App starts for the person, such as an MCP server they chose: not a command a model wrote. The App answers for each
 * choice here, `beforeCommandDispatch` sees them, and `executable` may be an absolute path outside the workspace. A Host that cannot
 * honour them refuses the request (`HOST_CAPABILITY_MISSING`).
 */
export interface InteractiveProgram {
  /**
   * Variables this program gets besides `envAllowlist`: a value, or an MCP credential the Host fills in as the program starts. A
   * variable that changes what a program loads (`LD_*`, `DYLD_*`, `NODE_OPTIONS`…) is refused.
   */
  readonly env?: Readonly<Record<string, string | ExactRef<"credential">>>;
  /** `"open"`: it may connect to any address and serve on this machine. Isolation still keeps it to its files. Left out: no network. */
  readonly network?: "open";
  /**
   * An existing absolute folder the App keeps for this program alone, where a package it downloads and its own settings go.
   * Everything in it is the program's to change, `node_modules` and `.git` included.
   */
  readonly directory?: string;
  /** `"off"`: the person decided this program runs outside the OS isolation, with the access they have. Left out: isolated. */
  readonly isolation?: "off";
}

/** 开交互进程的请求：和命令同形，只是没有一次写完就关的 `stdin`——交互进程的 stdin 是活的。 */
/** null selects a Host-owned empty directory for an unrooted service. */
export type InteractiveRequest = Omit<CommandRequest, "stdin" | "rootRef"> & {
  readonly rootRef: CommandRequest["rootRef"] | null;
  readonly program?: InteractiveProgram;
};

/** A bounded live snapshot. A zero count confirms the process has started. */
export interface CommandProgress {
  readonly bytes: number;
  readonly tail: readonly string[];
}

export interface CommandReceipt {
  /**
   * 退出码。**这不是「测试通过」的产品结论**，只是执行事实。
   *
   * 没有退出码（`undefined`）：被取消、超时，或一个信号结束了它。起不来的命令没有回执（见 `runCommand`）。
   */
  readonly exitCode: number | undefined;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly timedOut: boolean;
  /**
   * 这一笔是被取消掐掉的。**不是超时，也不是非零退出。**
   *
   * 正常结束、非零退出、超时、启动失败都不能写成 `true`，也不能冒充
   * 退出码 0。
   */
  readonly cancelled: boolean;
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
  /** 丢弃已签发但未消费的来源和暂存。带 sources 时只清理来源匹配的未发布暂存。重复丢弃无动作。 */
  discard(input: {
    readonly stageIds: readonly string[];
    readonly sources?: readonly ExactRef<"intake-source">[];
  }): Promise<void>;
  /**
   * 销毁已发布的内容：**先废这一条的密钥，再删文件**。
   *
   * 顺序是重点。先删文件的话，删到一半崩溃会留下一份还能解的密文；
   * 先废密钥则即使文件残留也读不出来——那才叫销毁。
   *
   * 每一份暂存自己一把密钥，所以毁一条不影响别的。
   */
  destroy(input: {
    readonly stageIds: readonly string[];
    /** When present, retire only the named sources, even if an id has been reused. */
    readonly sources?: readonly ExactRef<"intake-source">[];
  }): Promise<{ readonly destroyed: readonly string[] }>;
  /** 分块读回已发布的字节。一次最多 `length`，永远不给整份。 */
  read(input: {
    readonly stageId: string;
    readonly offset: number;
    readonly length: number;
  }): Promise<{ readonly bytes: Uint8Array; readonly done: boolean }>;
  /**
   * 收下驱动已经交上来的一张窗口图，写成和文件吸入同一份暂存。
   *
   * 驱动的回执里本来就有这几个字节。收下之后，模型请求里仍只有占位串，
   * 派出那一刻才换成图。不是一条把任意文件读进进程的新入口。
   */
  holdBytes(input: {
    readonly stageId: string;
    readonly bytes: Uint8Array;
  }): Promise<IntakeReceipt>;
}

/**
 * 出网这一段的窄口。**只有四个方法。**
 *
 * Agent 循环和单次调用只需要这四样。把整个 `PrologueHost` 递给它们，
 * 意味着循环手里能摸到 `writeCredential`、`applyPatch`、`runCommand`
 * ——它一个都不该碰。§3.6 说跨模块只能加 Port，而一个二十来个方法
 * 的 Host 不是 Port。
 */
export interface ModelNetworkPort {
  prepareModelNetwork(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle>;
  /**
   * 派出一次已准备好的请求。
   *
   * **成功返回之前**，这一次请求过的 `onResponse` 和每一块 `onFrame` 必须
   * 已经按序交完，各恰好一次；返回之后不准再来回调。这是 Host 的完成
   * 边界，不是调用方再等一拍能补上的。`cancelled` 同样：返回时这一次
   * 的正文已经停了。
   */
  executeModelNetwork(input: {
    readonly handle: ModelNetworkHandle;
    /** Run metadata for the existing App dispatch check. Never sent on the wire. */
    readonly modelAttempt?: ModelDispatchAttempt;
    /** Same-handle authorization after Host preparation/guards, before every send. Await it, then run its fence synchronously before dispatch; unsupported Hosts must refuse. */
    readonly beforeDispatch?: () => Promise<() => void>;
    /** Invoked at most once right when the Host marks this call as dispatched on the wire. */
    readonly onDispatched?: () => void;
    readonly onFrame: (chunk: string) => void;
    /**
     * 最终 HTTP 响应头。**至多一次，先于 onFrame**。非 2xx 同样可见。
     *
     * 传了就是调用方自己看 HTTP 状态：完整消费的非 2xx 返回 `completed`，
     * 由回调里的 `status` 判断。不传则保持原来的 model / web 行为，
     * 非 2xx 仍是 `MODEL_HTTP_ERROR`。没有这个回调时不读取、不校验
     * 响应元信息。`mcpSessionId` 只在 mcp 通道出现。
     *
     * 成功完成时，若请求了这个回调，它一定已经发生过，且在任何 onFrame 之前。
     */
    readonly onResponse?: (info: ModelNetworkResponseInfo) => void;
    /**
     * 正文按**字节**交，一块一块。
     *
     * 传了它，Host 就**不再调 `onFrame`**：这一次的正文原样交出来，中间
     * 不过 UTF-8。
     *
     * 为什么要有这条路：语音合成、下一张图这类回的是音频和图片的字节，
     * 而 UTF-8 解不出来的那些字节会变成替换字符——**一份解码过的音频
     * 不是一份坏掉的音频，它是一份别的东西**，而坏在哪要到播放的时候
     * 才看得出来。
     *
     * 不传就是原来的行为，一个字节都不变。
     */
    readonly onBytes?: (chunk: Uint8Array) => void;
  }): Promise<ModelNetworkExecuteOutcome>;
  cancelModelNetwork(handle: ModelNetworkHandle): Promise<void>;
  inspectModelNetwork(handle: ModelNetworkHandle): Promise<ModelNetworkInspect>;
}

/**
 * 工作区**只读**那一段的窄口。
 *
 * 授权根的解析和挡回仍在 Host 那侧强制——这个口只是不把改动方法
 * 一起递过去：读文件的那一层没有理由摸得到 `applyPatch`。
 */
export interface WorkspaceReadPort {
  authorizeRoot(input: { readonly path: string; readonly id?: string }): Promise<WorkspaceGrant>;
  /**
   * 监视外部改动。**只读**——监视只发事件，不改文件，所以它在这个
   * 只读口里，不在写那一侧。
   */
  watchWorkspace(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly onChange: (event: WorkspaceChange) => void;
  }): Promise<WorkspaceWatch>;
  listDir(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  readFile(input: WorkspaceTextRequest): Promise<WorkspaceTextFile>;
}

/** 读钟。**只读**——拨钟不是任何域模块的事。 */
export interface ClockPort {
  readClock(): Promise<ClockReading>;
}

export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  /**
   * App 声明它要用哪些出网通道。**默认全关**：不声明就一次也出不去。
   * 这是收紧，不是授权——Host 仍然独立挡住私网、明文和跨来源重定向。
   */
  allowNetwork(allowance: NetworkAllowance): Promise<void>;
  /**
   * App 声明这一次的沙箱档。**默认最严**：不声明就是只读。
   *
   * 和 `allowNetwork` 同一个路子：这是**收紧**，不是授权。Host 自己那道
   * 仍然独立生效——**JavaScript 不能自己宣布已隔离**。
   *
   * 声明之后，Host 在**每一次**读、写、跑命令之前再核一遍当前档位。
   * 只在开始时核一次，等于把跨过边界之后的每一步都放行了。
   */
  declareSandbox(input: { readonly posture: HostSandboxPosture }): Promise<void>;
  /**
   * 本机持久化原语。**能力表里 `storage` 不是 `present` 时这里必须不可用**，
   * 不能给一个装作能落盘的实现。
   */
  readonly storage: HostStorage;
  /** 领域问「现在几点」的唯一入口。Host 内部可以用系统钟，领域不行。 */
  readClock(): Promise<ClockReading>;
  /**
   * 写一把**新的**钥匙。
   *
   * 空字节在这里是错误，不是清除——没有引用就没有「哪一把」可清。
   * 清除走 `replaceCredential`，销毁走 `deleteCredential`。
   */
  writeCredential(input: CredentialWriteInput): Promise<CredentialSnapshot>;
  /**
   * 按引用替换。**同一把钥匙的替换是串行的**（单飞）：并发的两次轮换
   * 排队进行，不会交错成「一半新一半旧」。
   *
   * **已经签发出去的一次性许可继续用当时那一份**——飞行中的请求不会
   * 因为这次替换而中途换钥匙。
   */
  replaceCredential(input: CredentialReplaceInput): Promise<CredentialSnapshot>;
  /**
   * 按引用删除并证明材料已毁。删了之后这个引用查状态是 `missing`。
   *
   * 和替换一样：**飞行中的许可不受影响**。
   */
  deleteCredential(input: { readonly ref: ExactRef<"credential"> }): Promise<CredentialDestruction>;
  /** 当前应用的凭据元数据。 */
  listCredentials(): Promise<readonly CredentialSnapshot[]>;
  /** 查状态，不读明文。 */
  inspectCredential(input: {
    readonly ref: ExactRef<"credential">;
    readonly label: string;
  }): Promise<CredentialSnapshot>;
  prepareModelNetwork(input: ModelNetworkPrepareInput): Promise<ModelNetworkHandle>;
  /**
   * 见 `ModelNetworkPort`。成功返回前回调和正文必须已经按序交完；
   * 返回之后不再投递。
   */
  executeModelNetwork(input: Parameters<ModelNetworkPort["executeModelNetwork"]>[0]): Promise<ModelNetworkExecuteOutcome>;
  cancelModelNetwork(handle: ModelNetworkHandle): Promise<void>;
  inspectModelNetwork(handle: ModelNetworkHandle): Promise<ModelNetworkInspect>;
  /**
   * 开一笔派出。**这一步外部副作用为零。**
   *
   * Host 在这里钉栅栏：同一指纹第二次来就拒。栅栏**落盘**——放在
   * JavaScript 的内存里，崩溃之后那一笔就成了薛定谔的。
   */
  openDispatch(input: {
    readonly fingerprint: string;
    /** 当时批的是哪一份策略回执。对不上就在派出前失败。 */
    readonly policyReceipt: string;
    readonly ttlMs: number;
  }): Promise<DispatchPermit>;
  /** 做完了。成功失败都留下可寻址回执。 */
  closeDispatch(input: {
    readonly permit: DispatchPermit;
    readonly ok: boolean;
  }): Promise<DispatchReceipt>;
  /** 按指纹问状态。**重启后也答得出上面三种之一。** */
  inspectDispatch(input: { readonly fingerprint: string }): Promise<DispatchReceipt>;
  /**
   * 把 `unknown` 收成成功或失败。
   *
   * **证明无效就还是 `unknown`**——继续对账，不许自动重做。
   */
  settleDispatch(input: {
    readonly fingerprint: string;
    readonly proof: DispatchProof;
  }): Promise<DispatchReceipt>;
  authorizeRoot(input: { readonly path: string; readonly id?: string }): Promise<WorkspaceGrant>;
  listDir(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  /**
   * 读一个文件。**摘要和正文出自同一次读取**。
   *
   * `digest` 是那些字节的 SHA-256，算在 UTF-8 解码之前——所以它认的是
   * 盘上的字节。上层靠它回答「这份内容还是不是刚才那一份」；在 JS 里
   * 重算会经过一次编解码往返，那就不是同一个断言了。
   */
  readFile(input: WorkspaceTextRequest): Promise<WorkspaceTextFile>;
  /**
   * 按**字节**读授权根里的一份文件。
   *
   * 和 `readFile` 分开，是因为图片和二进制没有「文本」这回事：
   * 硬解成 UTF-8 会把字节改坏，而改坏的字节没法被发现。
   *
   * **正文不进事件也不进回执**——它经资源引用走，磁盘路径和整份
   * base64 都不该出现在模型看得到的地方。
   */
  readBytes(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
    readonly offset: number;
    readonly length: number;
  }): Promise<{
    readonly bytes: Uint8Array;
    /** 整份多少字节。分块读靠它判读完没有。 */
    readonly totalBytes: number;
    /** 整份内容的 SHA-256。**是整份的身份**，不是这一块的。 */
    readonly digest: string;
    /** Host 认出来的媒体类型；认不出就是 `undefined`，**不猜**。 */
    readonly mediaType: string | undefined;
  }>;
  /**
   * 应用一次补丁。**Host 在写之前重新核对基础内容**——
   * 不一致就冲突，不做谁后写谁赢。同一工作区的写入串行。
   */
  applyPatch(proposal: PatchProposal): Promise<PatchReceipt>;
  /**
   * 删一条路径，或者把它挪到别处。
   *
   * **是 Host 的一等动作，不是让模型去拼 `rm` / `mv`。** 拼命令的话，
   * 这两件事就绕过了预览和审批那条链——而删文件恰恰是最该让人看一眼
   * 的动作之一；顺带还得指望模型把路径转义写对。
   *
   * 和补丁一样：应用前打检查点，回退按它找。
   */
  changePath(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
    /** 给了就是移动，不给就是删除。 */
    readonly to?: string;
    /**
     * 归属，和 `applyPatch` 同一套。
     *
     * **删和移也要带**：一次删文件打的检查点没有归属的话，按 Session
     * 列就列不到它，回退也就回不了它——而删掉的文件恰恰是最该回得来的。
     */
    readonly sessionId?: string;
    readonly runId?: string;
  }): Promise<PathChangeReceipt>;
  /**
   * 这一份根上有哪些检查点。**重启之后还在**——索引落盘。
   *
   * 不落盘的话，「上次那笔写入对应哪个检查点」在重启后就永远答不上来，
   * 而那正是人最想回退的时候。
   */
  listCheckpoints(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    /** 只看某一个 Session 的。不给就是这一份根上的全部。 */
    readonly sessionId?: string;
  }): Promise<readonly CheckpointSummary[]>;
  /**
   * 回退之前先看**将要恢复哪些文件**。
   *
   * 回执带一个指纹：确认那一刻 Host 会**再核一遍盘**，和预览时对不上
   * 就失败且零写入。外面改过的文件不该被一次「按了确认」悄悄盖掉。
   */
  previewRewind(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly checkpointId: string;
    /** 只看某一个 Session 的检查点。不给就是当前授权根上按归属能见的。 */
    readonly sessionId?: string;
    /**
     * 要完整两端正文。为 true 时必须带合法正整数 `maxBytes`。
     * 超限或缺内容明确不可审查，不能截断后当作可批准结果。
     */
    readonly includeContents?: boolean;
    readonly maxBytes?: number;
  }): Promise<RewindPreview>;
  /** 按检查点回退。回退本身也是一次受控动作，由调用方过门。 */
  rewindToCheckpoint(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly checkpointId: string;
    /**
     * 预览时那一版的指纹。给了就**确认时复验**：盘上不是那一版就失败。
     *
     * 不给表示调用方没预览过——那时不复验，因为没有「预览时那一版」
     * 可比。**能预览的路径上都该给**。
     */
    readonly expectPreview?: string;
    /** 确认时核验检查点仍属于这个 Session。 */
    readonly sessionId?: string;
  }): Promise<{ readonly restored: readonly string[] }>;
  /**
   * 跑一条命令。`executable + argv`，Host 不调 shell 解释字符串。
   *
   * 起不来（不在 PATH 上、没有执行权限）报 `COMMAND_FAILED`，**不交回执**：和后台、交互进程同一句。
   */
  runCommand(request: CommandRequest, onProgress?: (progress: CommandProgress) => void): Promise<CommandReceipt>;
  /**
   * 掐掉一条还在跑的命令。**整棵子进程树一起**。
   *
   * 只杀直接子进程的话，`npm test` 被杀了它拉起来的那些还在跑、还在
   * 占端口、还在写文件——「已经停了」就成了一句假话。
   *
   * 返回 `false` 表示没有可掐的（已经跑完了）。**那不是失败。**
   */
  cancelCommand(commandId: string): Promise<boolean>;
  /**
   * 把一条命令丢到后台，**立刻返回**。
   *
   * 循环不等它结束——`npm run dev` 要跑十分钟，等它就等于这十分钟里
   * 什么也干不了。**放后台不降低门槛**：过的是同一道策略和沙箱，
   * 这里只是不等。
   *
   * 起不来就是起不来，**句柄不发**：发一个指向不存在进程的句柄，
   * 调用方会一直等一个永远不来的结束。
   */
  startBackgroundCommand(request: CommandRequest): Promise<{ readonly commandId: string }>;
  /**
   * 取到目前为止的输出。**有界**，可带游标续取。
   *
   * 不把整段输出塞回上下文——一条跑了十分钟的构建能吐出几兆日志，
   * 而其中有用的往往是报错那三行。
   *
   * 游标是 stdout 的**字节**位置。输出攒在只留最新字节的滑动窗口里（`HP-27`，大小是 Host 的选项）：
   * 窗口外的旧字节丢了，丢了多少写在 `droppedBytes` / `stderrDroppedBytes`。读不放掉任何东西——
   * 一条后台命令可以有好几个读的人，各拿各的游标。
   */
  readBackgroundOutput(input: {
    readonly commandId: string;
    /** 上次取到哪。不给就从头。 */
    readonly cursor?: number;
    readonly stderrCursor?: number;
  }): Promise<BackgroundOutput>;
  /** 等它结束。**已经结束的立刻返回**，不是再等一遍。 */
  waitBackgroundCommand(commandId: string): Promise<CommandReceipt>;
  /**
   * 开一个**可复用的交互进程**：同一个进程活着，来回说话。
   *
   * `cd` 之后下一条命令还在那个目录——那是人的直觉，而每次新进程
   * 给不了。
   *
   * **不是真正的 TTY。** 走的是管道：`isatty` 为假，所以要终端才肯
   * 干活的程序（彩色输出、交互式密码提示）在这里行为不同。要真 TTY
   * 得引一个原生模块，那是另一件事——这里说清楚，比给一个看起来像
   * 终端、关键时刻不像的东西好。
   */
  openInteractive(request: InteractiveRequest): Promise<{ readonly sessionId: string }>;
  /**
   * 往 stdin 写一段。
   *
   * **每一次写都是一次副作用**——不能因为进程已经开着就免检。交互
   * 进程最容易变成一个不过门的通用执行器，而过门在调用方那一侧。
   */
  writeInteractive(input: { readonly sessionId: string; readonly text: string }): Promise<void>;
  /**
   * 读到目前为止的输出。按游标续取。
   *
   * 游标是 stdout 的**字节**位置。读到哪就把哪之前的放掉；stderr 有独立游标时亦同，省略时交出去一次就放掉（`HP-27`）。
   * 输出攒在一个只留最新字节的滑动窗口里（大小是 Host 的选项）：读得太慢，窗口外的旧字节就丢了，
   * 丢了多少写在 `droppedBytes` / `stderrDroppedBytes` 里——子进程从不因为没人读而卡住。
   *
   * 给了 `waitMs`：游标之后还没有新的 stdout、进程也还没结束时，Host 等到有新输出（stdout 或
   * stderr）、进程结束或 `waitMs` 到点再回，而不是让调用方隔几毫秒轮询一次。关掉、取消这一个
   * 进程会立刻叫醒等着的读。
   */
  readInteractive(input: {
    readonly sessionId: string;
    readonly cursor?: number;
    readonly stderrCursor?: number;
    readonly waitMs?: number;
  }): Promise<BackgroundOutput>;
  /** 关掉，杀整棵进程树。**已经关掉的再关一次不是错误。** */
  closeInteractive(sessionId: string): Promise<void>;
  /**
   * 打开一段**只能往后追加、可以按偏移往回读**的字节流。
   *
   * 它不认识业务事件，只认识「第 N 个字节」。上层把每条事件序列化
   * 成一行交给它，它回一个偏移——**换 Host 不该重写事件语义**，
   * 所以这一层只留物理部分。
   */
  openLog(input: { readonly name: string; readonly maxRecordBytes?: number }): Promise<LogHandle>;
  /**
   * 拿一段有期限的**跨进程独占**。
   *
   * 两个窗口同时改同一个文件时，第一个拿到、第二个拿不到。
   * **只有 Host 记租约**——JavaScript 侧自己宣布「我拿到了」，等于把
   * 跨进程的独占降级成本进程的一个布尔值。
   *
   * 拿不到时报 `LEASE_HELD`（等一等），和 `LEASE_LOST`（这一笔已经
   * 不安全了）**分开**：上层对这两种该做的事完全不同。
   */
  acquireLease(input: {
    readonly resource: string;
    readonly ttlMs: number;
  }): Promise<Lease>;
  /**
   * 拿不到就登记排队，**轮到我叫我**。
   *
   * 先来先得：Host 记一张带到期时刻的票，轮到这张票而且资源空着时把
   * 租约交回来，形状和 `acquireLease` 一样。**不插队**——有人登记在前
   * 时，`acquireLease` 也报 `LEASE_HELD`。
   *
   * `timeoutMs` 内没轮到 → `LEASE_WAIT_TIMEOUT`，票撤掉；`signal` 取消
   * → `CANCELLED`，票撤掉。**已经拿到的不会因为取消悄悄留着**：取消和
   * 拿到撞车时，拿到的那份当场放开。崩溃的等待者靠票的到期时刻出队。
   *
   * 只有 Host 记票。JavaScript 侧自己轮询 `acquireLease` 等于把「轮到我」
   * 降级成「我恰好抢到」。
   */
  waitLease(input: {
    readonly resource: string;
    readonly ttlMs: number;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  }): Promise<Lease>;
  /** 续约。**只有持有者能续，过期之后不能续**——只能重新申请。 */
  renewLease(input: { readonly leaseId: string; readonly ttlMs: number }): Promise<Lease>;
  /** 释放。**已经放开的再放一次不是错误。** */
  releaseLease(leaseId: string): Promise<void>;
  /**
   * 列出来。**崩溃的进程留下的租约看得出来**，带持有者和到期时刻；
   * 到期由 Host 时钟说了算，不由那个已经不在了的进程说了算。
   */
  listLeases(): Promise<readonly LeaseRecord[]>;
  /**
   * 监视授权根里的**外部改动**。
   *
   * 只回答「盘上那份还是不是准备时那一版」——**不自动做任何事**，
   * 尤其不自动覆盖正在准备的补丁，也不把改动重新读进上下文（那会让
   * 上下文在模型不知情的时候变）。
   *
   * 起不来要**明确不可用**：静默退化成「不发事件」会让上层以为
   * 「没有人动过」，而那正好是最危险的误会。
   */
  watchWorkspace(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly onChange: (event: WorkspaceChange) => void;
  }): Promise<WorkspaceWatch>;
  /**
   * 本机大文件吸入。**能力表里 `resource.intake` 不是 `present` 时
   * 这里必须是 `undefined`**——不能给一个假装能吸入的实现。
   */
  readonly intake?: HostIntake;
  /** Redeem a one-use model image grant scoped to this host instance.
   * The native endpoint owns bytes, validates expiry again at dispatch and
   * must invalidate outstanding grants on cancellation or shutdown. */
  claimModelImage?(ticket: string): Promise<{
    readonly stageId: string;
    readonly mediaType: "image/png" | "image/jpeg";
    readonly digest: string;
    readonly byteLength: number;
    readonly expiresAtMs: number;
    destroy(): Promise<void>;
  }>;
}
