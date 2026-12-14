/**
 * 一条命令怎样结束，说给模型听的那一个词。`run-command` 的观察、`command-output`、诊断提醒、写后检查都从这里取，
 * 同一张回执不会在同一条观察里有两种说法。
 */

/**
 * 命令结束了却没有退出码：一个信号结束了它（爆堆 abort、被 OOM 杀掉、`kill -9`）。只放原因本身，「没有退出码」由各处自己说。
 * 起不来的命令没有回执，真起进程的两台 Host（Node、Tauri）都报 `COMMAND_FAILED`，所以这里只有这一种。不进公开入口。
 */
export const NO_EXIT_CODE = "a signal ended it";

/**
 * 一张回执的结局：停下的原因（`cancelled`、`timed-out`）、退出码，或 `none (a signal ended it)`。前面加 `exit `
 * 就是 `run-command` 观察的第一行。**不写 `undefined`、`unknown`**：前一个像一个退出码，后一个像 SDK 没看见。
 *
 * 后台命令的输出（`BackgroundOutput`）只有退出码，没有停下的原因。
 */
export function exitOutcome(receipt: {
  readonly exitCode: number | undefined;
  readonly cancelled?: boolean;
  readonly timedOut?: boolean;
  readonly stopReason?: "cancelled" | "timed-out";
}): string {
  if (receipt.stopReason !== undefined) return receipt.stopReason;
  if (receipt.cancelled === true) return "cancelled";
  if (receipt.timedOut === true) return "timed-out";
  return receipt.exitCode === undefined ? `none (${NO_EXIT_CODE})` : String(receipt.exitCode);
}

export interface CommandResult {
  readonly outcome: string;
  readonly receipt: { readonly stdout: string; readonly stderr: string; readonly truncated: boolean };
  readonly omitStdout?: boolean;
  readonly suffix?: string;
}

/** 只在最终拼接时处理引擎容量。无论几份检查，优先交付写入事实、结局和存盘提示。 */
export function commandObservation(parts: readonly (string | CommandResult)[]): string {
  const render = (includeOutput: boolean) => parts.map(part => {
    if (typeof part === "string") return part;
    const { receipt, omitStdout, outcome, suffix } = part;
    return [
      outcome,
      receipt.truncated && "[Host output truncated]",
      !includeOutput && (receipt.stderr || (!omitStdout && receipt.stdout)) && "[Output exceeds the host string capacity]",
      includeOutput && !omitStdout && receipt.stdout && `stdout:\n${receipt.stdout}`,
      includeOutput && receipt.stderr && `stderr:\n${receipt.stderr}`,
    ].filter(Boolean).join("\n") + (suffix ?? "");
  }).join("\n");
  try {
    return render(true);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return render(false);
  }
}
