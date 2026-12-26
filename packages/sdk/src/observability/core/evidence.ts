import type { CommandReceipt, PatchReceipt } from "../../host/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";

/**
 * 完成证据：一份**可核对的清单**——哪些变更回执、哪些测试回执真正存在。
 *
 * 它是**投影**：只引用工作区、副作用、Session 已经有的回执，
 * **不能自己发明「测试已过」**。缺了就标未解决，而不是根据模型说的话
 * 标完成。
 */
export type EvidenceClaim = "changed-files" | "ran-checks";

export interface ChangeEvidence {
  readonly path: string;
  readonly byteLength: number;
  readonly checkpointId: string;
  /** 写完之后盘上那些字节的 SHA-256。**可核对**就是拿它对盘上的文件。 */
  readonly digest: string;
}

export interface CheckEvidence {
  readonly executable: string;
  readonly argv: readonly string[];
  /** `undefined` 表示没有退出码（超时、取消，或一个信号结束了它）。起不来的命令没有回执，也就不记。 */
  readonly exitCode: number | undefined;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
  readonly truncated: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly commandId: string;
  readonly effectRef: ExactRef<"effect">;
  /**
   * 执行层确认的停止原因。**原样转发，不猜。**
   *
   * 只有回执确认被停止且主人给了原因时才有。Host 的 `timedOut` /
   * `cancelled` 仍是原始字段。
   */
  readonly stopReason?: "cancelled" | "timed-out";
}

export interface EvidenceGap {
  readonly claim: EvidenceClaim;
  readonly why: string;
}

export interface CompletionEvidence {
  readonly changes: readonly ChangeEvidence[];
  readonly checks: readonly CheckEvidence[];
  /** 声称做了但没有回执支撑的。**非空就是未解决。** */
  readonly gaps: readonly EvidenceGap[];
  /** 有缺项就不是完成。 */
  readonly resolved: boolean;
}

export interface EvidenceLedger {
  /** 记一笔真实的写入回执。 */
  noteChange(receipt: PatchReceipt): void;
  /** 记一笔真实的命令回执。 */
  noteCheck(input: {
    readonly executable: string;
    readonly argv: readonly string[];
    readonly receipt: CommandReceipt & { readonly stopReason?: "cancelled" | "timed-out" };
    readonly commandId: string;
    readonly effectRef: ExactRef<"effect">;
  }): void;
  /**
   * 到目前为止记下的检查回执。
   *
   * 收口那一步会重新算一遍；这个入口是给「跑完一条检查之后**当下**
   * 就该让模型知道」用的——等到收口才说，模型已经照着一个它以为通过
   * 的状态往下干了好几轮。
   */
  checksSoFar(): readonly CheckEvidence[];
  /** 到目前为止记下的写入回执。 */
  changesSoFar(): readonly ChangeEvidence[];
  /**
   * 这一轮新记的写入回执：**取走即清游标**。循环在每一轮工具批次跑完
   * 时取一次，发成 `turn-changes`——这一轮实际改了哪些文件，从回执
   * 算出来，不靠模型口头汇报。
   */
  takeTurnChanges(): readonly ChangeEvidence[];
  /** 这一轮到现在为止改了哪些文件（每个一次，留最后一次写的）、跑过几条命令。只看不取。 */
  turnSoFar(): { readonly changes: readonly ChangeEvidence[]; readonly commands: number };
  /**
   * 收口。`claims` 是这次任务**声称**做到的事；
   * 没有对应回执的一律进 `gaps`。
   */
  settle(claims: readonly EvidenceClaim[]): CompletionEvidence;
}

/** 单次 Run 证据账的 `L5` 防 OOM 窗口（保留最新记录，同时以布尔标保住 `settle()` 判定不丢真值）。 */
const MAX_EVIDENCE_CHANGES = 10_000;
const MAX_EVIDENCE_CHECKS = 1_000;

/** The internal check cursor advances with the window, not with the current array length in composition. */
export function createRunEvidence() {
  let checkCursor = 0;
  const changes: ChangeEvidence[] = [];
  const checks: CheckEvidence[] = [];
  let sawChange = false;
  let sawCheck = false;
  let sawCompletedCheck = false;
  /** 上一次按轮取走到哪。 */
  let turnCursor = 0;
  let turnCommands = 0;

  const ledger: EvidenceLedger = {
    noteChange(receipt: PatchReceipt): void {
      sawChange = true;
      changes.push({
        path: receipt.path,
        byteLength: receipt.byteLength,
        checkpointId: receipt.checkpointId,
        digest: receipt.digest,
      });
      if (changes.length > MAX_EVIDENCE_CHANGES) {
        changes.shift();
        turnCursor = Math.max(0, turnCursor - 1);
      }
    },

    noteCheck({ executable, argv, receipt, commandId, effectRef }): void {
      sawCheck = true;
      turnCommands += 1;
      if (!receipt.timedOut && !receipt.cancelled && receipt.exitCode !== undefined) {
        sawCompletedCheck = true;
      }
      const stopReason =
        receipt.cancelled && (receipt.stopReason === "cancelled" || receipt.stopReason === "timed-out")
          ? receipt.stopReason
          : undefined;
      checks.push({
        executable,
        argv: Object.freeze([...argv]),
        exitCode: receipt.exitCode,
        timedOut: receipt.timedOut,
        cancelled: receipt.cancelled,
        truncated: receipt.truncated,
        stdout: receipt.stdout,
        stderr: receipt.stderr,
        commandId,
        effectRef,
        ...(stopReason === undefined ? {} : { stopReason }),
      });
      if (checks.length > MAX_EVIDENCE_CHECKS) {
        checks.shift();
        if (checkCursor) checkCursor--;
      }
    },

    checksSoFar(): readonly CheckEvidence[] {
      return Object.freeze([...checks]);
    },

    changesSoFar(): readonly ChangeEvidence[] {
      return Object.freeze([...changes]);
    },

    takeTurnChanges(): readonly ChangeEvidence[] {
      const fresh = changes.slice(turnCursor);
      turnCursor = changes.length;
      turnCommands = 0;
      return Object.freeze(fresh);
    },

    turnSoFar() {
      const last = new Map(changes.slice(turnCursor).map((change) => [change.path, change]));
      return Object.freeze({ changes: Object.freeze([...last.values()]), commands: turnCommands });
    },

    settle(claims: readonly EvidenceClaim[]): CompletionEvidence {
      const gaps: EvidenceGap[] = [];

      if (claims.includes("changed-files") && !sawChange) {
        gaps.push({
          claim: "changed-files",
          why: "the task said it changed files but no write receipt exists",
        });
      }
      if (claims.includes("ran-checks")) {
        if (!sawCheck) {
          // 声称测过但没有命令回执 → 未解决。不按模型说的话标完成。
          gaps.push({
            claim: "ran-checks",
            why: "the task said it ran checks but no command receipt exists",
          });
        } else if (!sawCompletedCheck) {
          // 跑了但一次都没跑完，也算没有可核对的结果。
          gaps.push({
            claim: "ran-checks",
            why: "every check timed out, was cancelled, or was ended by a signal, so there is no usable result",
          });
        }
      }

      return Object.freeze({
        changes: Object.freeze([...changes]),
        checks: Object.freeze([...checks]),
        gaps: Object.freeze(gaps),
        resolved: gaps.length === 0,
      });
    },
  };
  return {
    ledger,
    takeTurnChecks(): readonly CheckEvidence[] {
      const fresh = checks.slice(checkCursor);
      checkCursor = checks.length;
      return fresh;
    },
  };
}
