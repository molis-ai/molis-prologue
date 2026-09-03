import type { CommandReceipt, PatchReceipt } from "../../host/core/index.js";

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
  /**
   * 写完之后那份内容的摘要。**「改了 a.ts」加上「改成了哪一版」**才是
   * 一条能核对的证据——只有路径的话，事后没法验它说的是不是这一次。
   */
  readonly digest: string;
}

export interface CheckEvidence {
  readonly executable: string;
  readonly argv: readonly string[];
  /** `undefined` 表示没跑完（超时或起不来）。 */
  readonly exitCode: number | undefined;
  readonly timedOut: boolean;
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
    readonly receipt: CommandReceipt;
  }): void;
  /**
   * 收口。`claims` 是这次任务**声称**做到的事；
   * 没有对应回执的一律进 `gaps`。
   */
  settle(claims: readonly EvidenceClaim[]): CompletionEvidence;
}

export function createEvidenceLedger(): EvidenceLedger {
  const changes: ChangeEvidence[] = [];
  const checks: CheckEvidence[] = [];

  return {
    noteChange(receipt: PatchReceipt): void {
      changes.push({
        path: receipt.path,
        byteLength: receipt.byteLength,
        checkpointId: receipt.checkpointId,
        digest: receipt.digest,
      });
    },

    noteCheck({ executable, argv, receipt }): void {
      checks.push({
        executable,
        argv: Object.freeze([...argv]),
        exitCode: receipt.exitCode,
        timedOut: receipt.timedOut,
      });
    },

    settle(claims: readonly EvidenceClaim[]): CompletionEvidence {
      const gaps: EvidenceGap[] = [];

      if (claims.includes("changed-files") && changes.length === 0) {
        gaps.push({
          claim: "changed-files",
          why: "the task said it changed files but no write receipt exists",
        });
      }
      if (claims.includes("ran-checks")) {
        if (checks.length === 0) {
          // 声称测过但没有命令回执 → 未解决。不按模型说的话标完成。
          gaps.push({
            claim: "ran-checks",
            why: "the task said it ran checks but no command receipt exists",
          });
        } else if (checks.every((check) => check.timedOut || check.exitCode === undefined)) {
          // 跑了但一次都没跑完，也算没有可核对的结果。
          gaps.push({
            claim: "ran-checks",
            why: "every check timed out or never started, so there is no usable result",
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
}
