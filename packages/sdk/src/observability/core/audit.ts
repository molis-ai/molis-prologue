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
  | "model-dispatched"
  /** 人说了一句。**只记发生了，不记说的什么。** */
  | "prompt"
  | "text"
  | "tool-activity"
  | "run-completed"
  | "run-failed"
  | "run-cancelled"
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
  /** 关机时没能把只在等人回答的那一跑停放下来（标记写不下去）。那道题照没有停放时的规则结束，这一跑留成崩溃那样的孤儿。 */
  | "run-park-failed"
  /** 停放的那道题已回答，交给下一跑的那一笔（终态、目录、排队）没写成。题号还在，下一次查看、回答或重开时补上。 */
  | "run-park-delivery-failed"
  /** 重开一条记着包身份的会话时，场景包没能还原（解析器炸了、交回的不是那一包、或绑不上）。会话照常打开，只是不带包。 */
  | "pack-restore-failed"
  /** exporter 自己炸了。只记，不再导出这一条——不然一条坏出口会把自己的失败无限送出去。 */
  | "exporter-failed"
  /** 开发期诊断：开始输入或角色档案点了这台 Runtime 没有的工具名，已滤掉、照常开跑。业务结果不变。 */
  | "tool-names-ignored"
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

/**
 * 送出前再脱敏一遍：**无密钥无裸路径**是这一册的硬边界，不靠上游每一处
 * 都记得。原条目不改，回的是新的一份。
 */
export function redactAuditEntry(entry: AuditEntry): AuditEntry {
  if (entry.detail === undefined) return entry;
  const noPaths = redactRawPaths(entry.detail, "[redacted-path]").text;
  const detail = redactSecrets(noPaths, "[redacted-secret]").text;
  return detail === entry.detail ? entry : { ...entry, detail };
}

/** 有界文本：截断而不是塞爆，且标明截断过。 */
function bounded(text: string, max = 200): string {
  return text.length <= max ? text : `${text.slice(0, max)}…(truncated)`;
}

function project(event: ModelEvent, seq: number): AuditEntry {
  switch (event.type) {
    case "prompt":
      // 同上：只记有人说了话，不把正文抄进审计。
      return { kind: "prompt", seq };
    case "text-delta":
      // 只记有没有字出来，不把模型正文抄进审计。
      return { kind: "text", seq };
    case "tool-call":
      return { kind: "tool-activity", seq, detail: bounded(event.call.name) };
    case "tool-result":
      return { kind: "tool-activity", seq, detail: "result" };
    case "completed":
      return { kind: "run-completed", seq };
    case "cancelled":
      return { kind: "run-cancelled", seq };
    case "failed":
      return { kind: "run-failed", seq, code: event.error.code, detail: bounded(event.error.safeMessage) };
    default:
      // 不认识就是不认识。不丢弃，也不当成成功。
      return { kind: "unknown", seq, detail: bounded(String((event as { type?: unknown }).type)) };
  }
}

/**
 * 把一次 Run 的事件投影成脱敏时间线。
 *
 * sink 抛出来一律吞掉：分册说得很清楚，普通指标失败**不得改变业务结果**。
 * 投影自己坏了，执行照跑。
 */
export function createAuditProjection(sink: AuditSink): {
  readonly entries: readonly AuditEntry[];
  observe(event: ModelEvent): void;
  start(): void;
} {
  const entries: AuditEntry[] = [];
  let seq = 0;
  const push = (entry: AuditEntry): void => {
    const clean = redactAuditEntry(entry);
    entries.push(clean);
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
      push(project(event, seq));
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
