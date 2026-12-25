import type { ModelEvent } from "../../model/core/index.js";
import {
  hasRawPath,
  hasSecretLike,
  redactRawPaths,
  redactSecrets,
  type PrologueError,
} from "../../kernel/core/index.js";

/**
 * 一次 Run 的安全摘要。**这是投影，不是执行账**——它只读，
 * 写不回去，也不许卡住执行。
 *
 * 载荷刻意窄：没有密钥，没有裸路径，没有 Provider 原始报文。
 * 不认识的事件种类标成 `unknown`，不编造成功。
 */
export type AuditKind =
  | "run-started"
  /** 一次模型调用记进了用量账（`usage-recorded`）。 */
  | "model-dispatched"
  /** 人说了一句，或补充要求放进 / 读到 / 撤回。**只记发生了，不记说的什么。** */
  | "prompt"
  /** 模型出了字或推理。**不抄正文。** */
  | "text"
  /** 工具调用、工具结果（失败带机器码）、命令回执。 */
  | "tool-activity"
  /** 模型那一侧的事：报了哪个模型、换目标、等重试、人换模型、用量、回复纠正、找到延后的工具、历史投影。 */
  | "model-activity"
  /** 在等人：等批准、等输入，以及那道题落定（回答 / 过期 / 取消）。只记种类，不记题目和回答。 */
  | "waiting"
  /** 控制面：暂停 / 继续 / 睡、换角色、重复提醒、恢复中断的跑。 */
  | "control"
  /** 子 Agent 起停。 */
  | "subagent"
  /** 上下文那一侧：压缩、记忆召回与注入、待办变化、这一轮写过的文件数。只记数，不记正文。 */
  | "context"
  /** 一条外来内容被入站筛选报了可疑。只记种类和响了哪几条规则。 */
  | "inbound-flagged"
  | "run-completed"
  | "run-failed"
  | "run-cancelled"
  /** 被护栏拦下收工（终态）。 */
  | "run-tripped"
  /**
   * 已终态事件账没落下去。
   *
   * 落盘是异步的、事件是同步发的，所以只能事后报。**必须报**——
   * 悄悄吞掉就等于「重启后回放不了，而没人知道为什么」。
   */
  | "ledger-write-failed"
  /**
   * 终态通知没发出去。
   *
   * 和落账失败同一类：**附加物没做成，不是这一跑没做成**。分开记，
   * 因为该看的人和该做的事完全不同。
   */
  | "notify-failed"
  /**
   * 等待账没落下去。
   *
   * 同理必须报：吞了就等于重启之后那笔等待悄悄不见了，而链上那一笔
   * 副作用还在等一个**永远不来的答案**。
   */
  | "pending-store-failed"
  /**
   * 孩子的结果没能写回父亲（投递、注入或叫醒失败）。
   *
   * 同一类：**附加物没做成，不是孩子没做成**——登记表上那份回报还在，
   * 只是父亲的下一轮里没有它。吞了就是父亲静静地少了一份结果。
   */
  | "subagent-writeback-failed"
  /**
   * 绑了任务图节点的跑，尝试没能收场（板没了、尝试已被别处收走、板写盘失败）。
   *
   * 同一类：**附加物没做成，不是这一跑没做成**。吞了就是图上留着一次永远 `running` 的尝试。
   */
  | "collaboration-attempt-failed"
  /** 接续没走成的一步（把等待的结果放进会话、占用、记起跑、请 App 起跑）：附加物没做成，等待与步骤的结果不变。 */
  | "continuation-failed"
  /** 自动晋升的门闩炸了或入库失败。候选还在等人，这一跑不受影响。 */
  | "memory-promotion-failed"
  | "process-cleanup-failed"
  | "storage-guard-cleanup-failed"
  /** 关机时没能把只在等人回答的那一跑停放下来（标记写不下去）。那道题照没有停放时的规则结束，这一跑留成崩溃那样的孤儿。 */
  | "run-park-failed"
  /** 停放的那道题已回答，交给下一跑的那一笔（终态、目录、排队）没写成。题号还在，下一次查看、回答或重开时补上。 */
  | "run-park-delivery-failed"
  /** 重开一条记着包身份的会话时，场景包没能还原（解析器炸了、交回的不是那一包、或绑不上）。会话照常打开，只是不带包。 */
  | "pack-restore-failed"
  /**
   * 一条后台（不挡业务的）钩子挂了、超时了或说了 `deny`。只记钩子 id、触发点和结果码，不记它看到的输入和理由；
   * 业务结果不变（`D-52`）。
   */
  | "hook-detached-failed"
  /**
   * 一笔结果未知的写收了口（App 经 `runtime.effects.reconcile`，或执行器交出的晚到结果）：哪一笔、用的哪一种证明、收成了什么；人确认已经发生的
   * 标明来源。证明无效、还停在对账的也记一笔。
   */
  | "effect-reconciled"
  /**
   * 启动时读回的一条记录读不出，单独跳过了，Runtime 照常打开：函数结果缓存的一条（那把键下次真跑），
   * 资源血缘里的一条（坏形状、成环的边），Run 记录（按没结束算）、效果 / 等待记录（可能是未知写的按未知写停它的树，
   * 等 App `effects.clearUnreadable`），会话树的一条边（那条会话的未知写算进每一棵树），或停放那道题。
   */
  | "stored-row-skipped"
  /** exporter 自己炸了。只记，不再导出这一条——不然一条坏出口会把自己的失败无限送出去。 */
  | "exporter-failed"
  /** 开发期诊断：开始输入或角色档案点了这台 Runtime 没有的工具名，已滤掉、照常开跑。业务结果不变。 */
  | "tool-names-ignored"
  /**
   * 开发期诊断：配置里的一个数被夹紧了——一条工具登记声明的超时高过 `config.tool.maxTimeoutMs`（已按天花板登记），
   * `config.tool.maxParallel` 小于 1 / 不是数（已按 1 算），或别的计数 / 超时 / 问卷上界写坏了（已夹紧或按缺省算，
   * 113-7 `OM-C13`）。名字沿用最早那一种，不另开一类。业务结果不变。
   */
  | "tool-timeout-clamped"
  /** 同一个开始键重发时，账上那份挂载里已经搜不了的资料源（撤销了、没了）被滤掉，照常开跑。 */
  | "mount-sources-dropped"
  /** App 的权限口 `check` 抛错了。那一笔按「问人」处理（`neverPrompt` 下即拒），绝不放行。 */
  | "permission-check-failed"
  /**
   * 人「允许并记住」的授权没交给 App 记上（`recordGrant` 抛错或 reject；说不出是谁、没有稳定根、这类动作没有目标时退化为只批
   * 一次），或 App 交回的编号没随那一笔落上盘。那一笔照做，不重试。
   */
  | "permission-record-failed"
  /** App 撤了一条授权，靠它的那笔「已拒」没落上盘。本进程里照样拒、零执行；重启后要等 App 的 `check` 不再交回它。 */
  | "permission-revoke-failed"
  | "unknown";

export interface AuditEntry {
  readonly kind: AuditKind;
  /** 事件在这次 Run 里的序号。投影不自己发明序号。 */
  readonly seq: number;
  /** 有界的安全上下文。可能为空——为空好过编一个。 */
  readonly detail?: string;
  /** 失败时的稳定机器码。 */
  readonly code?: string;
  /** 同一种记录并起来时，到这一条为止一共发生了几次（目前只有 `hook-detached-failed` 带）。 */
  readonly count?: number;
}

/**
 * 审计落点。**挂了不能改变业务结果**——所以调用方永远不会看到
 * 它抛出来的东西。关键授权的审计策略归第 6 段，那时才有「按策略失败」。
 */
export interface AuditSink {
  record(entry: AuditEntry): void;
}

/**
 * 审计投影往外送的那一段（`exporter` 槽）。
 *
 * 收到的是**脱敏后的** `AuditEntry` 批，不是事件账；一批送不出去只记
 * 一条 `exporter-failed`，业务结果不变。**SDK 不带任何后端**——OTLP、
 * 日志系统、文件都由实现出；内置的 `createLineExporter` 只做序列化。
 */
export interface AuditExporter {
  export(entries: readonly AuditEntry[]): void | Promise<void>;
}

function redactDetail(text: string): string {
  const noPaths = redactRawPaths(text, "[redacted-path]").text;
  return redactSecrets(noPaths, "[redacted-secret]").text;
}

/**
 * 送出前再脱敏一遍：**无密钥无裸路径**是这一册的硬边界，不靠上游每一处
 * 都记得。原条目不改，回的是新的一份。
 */
export function redactAuditEntry(entry: AuditEntry): AuditEntry {
  if (entry.detail === undefined) return entry;
  const detail = redactDetail(entry.detail);
  return detail === entry.detail ? entry : { ...entry, detail };
}

/** 有界文本：先全量脱敏再截断，杜绝跨 200 字边界的密钥或裸路径前缀原样漏出。 */
function bounded(text: string, max = 200): string {
  const clean = redactDetail(text);
  return clean.length <= max ? clean : `${clean.slice(0, max)}…(truncated)`;
}

/**
 * 一条 Run 事件投影成一条审计。**只留种类、名字、计数和机器码**：正文、题目、回答、参数、路径一样都不抄。
 * 认不得的事件种类标成 `unknown`，不丢弃，也不当成成功。
 */
function project(event: ModelEvent, seq: number): AuditEntry {
  switch (event.type) {
    case "prompt":
      // 只记有人说了话，不把正文抄进审计。
      return { kind: "prompt", seq };
    case "steer-applied":
    case "steer-read":
    case "steer-withdrawn":
      return { kind: "prompt", seq, detail: event.type };
    case "text-delta":
      // 只记有没有字出来，不把模型正文抄进审计。
      return { kind: "text", seq };
    case "reasoning-delta":
      return { kind: "text", seq, detail: "reasoning" };
    case "tool-call":
      return { kind: "tool-activity", seq, detail: bounded(event.call.name) };
    case "tool-result":
      return {
        kind: "tool-activity",
        seq,
        detail: bounded(`result:${event.name}${event.outcome === "failed" ? ":failed" : ""}`),
        ...(event.errorCode === undefined ? {} : { code: event.errorCode }),
      };
    case "command-receipt":
      return { kind: "tool-activity", seq, detail: "command-receipt" };
    case "usage-recorded":
      return { kind: "model-dispatched", seq };
    case "model-reported":
      return { kind: "model-activity", seq, detail: bounded(`model:${event.model}`) };
    case "fallback":
      return { kind: "model-activity", seq, detail: bounded(`fallback:${event.from}->${event.to}`) };
    case "retry-waiting":
      return { kind: "model-activity", seq, detail: bounded(`retry-waiting:${event.reason}:attempt-${event.attempt}`) };
    case "model-switched":
      return { kind: "model-activity", seq, detail: bounded(`switched:${event.from.model}->${event.to.model}`) };
    case "usage":
    case "compaction-usage-recorded":
    case "history-projected":
    case "opening-told":
      return { kind: "model-activity", seq, detail: event.type };
    case "context-truncated":
      return { kind: "model-activity", seq, detail: bounded(`context-truncated:${event.source}`) };
    case "model-response-repair":
      return { kind: "model-activity", seq, detail: `repair:${event.reason}` };
    case "tools-found":
      return { kind: "model-activity", seq, detail: `tools-found:${event.names.length}` };
    case "awaiting-approval":
      return { kind: "waiting", seq, detail: "approval" };
    case "awaiting-input":
      return { kind: "waiting", seq, detail: `input:${event.kind}` };
    case "pending-settled":
    case "pending-expired":
    case "pending-cancelled":
      return { kind: "waiting", seq, detail: event.type };
    case "agent-control":
      return { kind: "control", seq, detail: `agent:${event.state}` };
    case "handed-off":
      return { kind: "control", seq, detail: bounded(`handed-off:${event.from}->${event.to}`) };
    case "runtime-said":
      return { kind: "control", seq, detail: event.type };
    case "repeat-noticed":
      return { kind: "control", seq, detail: `repeat:${event.kind}:${event.count}` };
    case "run-recovered":
      return { kind: "control", seq, detail: `recovered:${event.operations.length}` };
    case "effect-unknown":
      return { kind: "waiting", seq, detail: bounded(`effect-unknown:${event.effectKind}:${event.effectRef.id}`) };
    case "subagent-started":
      return { kind: "subagent", seq, detail: "started" };
    case "subagent-ended":
      return { kind: "subagent", seq, detail: `ended:${event.state}` };
    case "objective-checked": return { kind: "context", seq, detail: `objective:${event.status}` };
    case "compaction-started":
    case "compaction-skipped":
    case "compaction-cancelled":
    case "compacted":
    case "todo-changed":
    case "memory-context":
      return { kind: "context", seq, detail: event.type };
    case "compaction-failed":
      return { kind: "context", seq, detail: event.type, code: event.error.code };
    case "memory-recalled":
      return { kind: "context", seq, detail: `memory-recalled:${event.method}:${event.injected.length}` };
    case "turn-changes":
      return { kind: "context", seq, detail: `turn-changes:${event.changes.length}` };
    case "inbound-flagged":
      return { kind: "inbound-flagged", seq, detail: bounded(`${event.kind}:${event.rules.join(",")}`) };
    case "completed":
      return { kind: "run-completed", seq };
    case "cancelled":
      return { kind: "run-cancelled", seq };
    case "tripped":
      return { kind: "run-tripped", seq, detail: bounded(`${event.stage}:${event.rail}${event.railFailed ? ":rail-failed" : ""}`) };
    case "failed":
      return { kind: "run-failed", seq, code: event.error.code, detail: bounded(event.error.safeMessage) };
    default:
      // 不认识就是不认识。不丢弃，也不当成成功。
      return { kind: "unknown", seq, detail: bounded(String((event as { type?: unknown }).type)) };
  }
}

/** 投影自己手上缺省留多少条（最新的那些）。每一条照样都交给 sink；这只是内存里的那一窗。 */
const DEFAULT_AUDIT_WINDOW = 1_000;

/**
 * 把一次 Run 的事件投影成脱敏时间线。
 *
 * sink 抛出来一律吞掉：分册说得很清楚，普通指标失败**不得改变业务结果**。
 * 投影自己坏了，执行照跑。
 *
 * `entries` 是**有界的最近一窗**（缺省最近 1000 条，`maxEntries` 可改）：一次跑了几个小时、出了几万段字的 Run 不该
 * 在内存里攒下等长的一份。每一条都已经交给 sink，要全量的从那一侧拿。
 */
export function createAuditProjection(
  sink: AuditSink,
  options: { readonly maxEntries?: number } = {},
): {
  readonly entries: readonly AuditEntry[];
  observe(event: ModelEvent): void;
  start(): void;
} {
  const rawMax = options.maxEntries;
  const window =
    rawMax !== undefined && Number.isFinite(rawMax)
      ? Math.max(1, Math.floor(rawMax))
      : DEFAULT_AUDIT_WINDOW;
  const entries: AuditEntry[] = [];
  let seq = 0;
  const push = (entry: AuditEntry): void => {
    const clean = redactAuditEntry(entry);
    entries.push(clean);
    if (entries.length > window) entries.shift();
    try {
      sink.record(clean);
    } catch {
      // 指标挂了不影响写入是否发生。
    }
  };
  return {
    entries,
    start(): void {
      seq += 1;
      push({ kind: "run-started", seq });
    },
    observe(event: ModelEvent): void {
      seq += 1;
      let entry: AuditEntry;
      try {
        entry = project(event, seq);
      } catch {
        // 一条少了字段的旧事件投影不出来：记成认不得，不让投影炸到执行那一侧。
        entry = { kind: "unknown", seq, detail: bounded(String((event as { type?: unknown }).type)) };
      }
      push(entry);
    },
  };
}

/**
 * 公开错误的清洁判据。密钥和裸路径不能出现在给 App 的错误里——
 * 这条由测试守着，不靠人记得。
 */
export function isPublicErrorClean(error: PrologueError): boolean {
  const text = `${error.code} ${error.safeMessage}`;
  return !hasRawPath(text) && !hasSecretLike(text);
}
