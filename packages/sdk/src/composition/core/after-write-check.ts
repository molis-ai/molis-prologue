/**
 * **写后检查**：`write` / `edit` 落盘之后跑一次 App 的检查命令，事实拼进这次写入的观察。
 *
 * 执行器**只解析不执行**：拿到写入的路径，回一条命令，或一句「不查」的原因。命令在这里再核一遍，然后和
 * `run-command` 走同一份 `workspace-command` 审查、同一条副作用链、同一个回执口。模型给的只有写入的路径；
 * 命令长什么样只由执行器定。
 *
 * 它自己不能让写入失败：盘上已经改了，说「没写」是假话。没跑成的一律写「not checked: <原因>」。
 */

import { isPrologueError } from "../../kernel/core/index.js";
import { normalizeRelativePath } from "../../host/core/index.js";
import { isCommandAllowed } from "../../agent/core/index.js";
import type { EffectGate } from "../../effect-policy/core/index.js";
import type { SystemToolInput, ToolCall, ToolContext } from "./system-tools-context.js";

/** 这一跑停下了，检查没跑完。 */
const STOPPED = "stopped (cancelled)";

/** 命令那一半只认这几个键。`grants`、`escalate`、`envAllowlist` 都不是一次检查能要的。 */
const COMMAND_KEYS: readonly string[] = ["executable", "argv", "cwd", "timeoutMs"];

interface CheckCommand {
  readonly executable: string;
  readonly argv: readonly string[];
  /** 相对授权根，已正规化。 */
  readonly cwd: string;
  readonly timeoutMs?: number;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 读执行器的回答。**拒在任何审查和进程之前**：形状不对、带了不许带的键、可执行文件带路径、目录出了
 * 授权根、时限越界，都写成「没跑」的原因。shell 字符串由 `prepareCommand` 那一条拦（和 `run-command` 同一条）。
 */
function readCheckAnswer(text: string, maxTimeoutMs: number): { readonly command: CheckCommand } | { readonly unchecked: string } {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return { unchecked: "the checker's answer is not JSON" };
  }
  if (!isRecord(answer) || Object.keys(answer).length !== 1 || !("command" in answer || "unchecked" in answer)) {
    return { unchecked: 'the checker must answer with exactly one of "command" or "unchecked"' };
  }
  if ("unchecked" in answer) {
    return typeof answer.unchecked === "string" && answer.unchecked.trim() !== ""
      ? { unchecked: answer.unchecked.trim() }
      : { unchecked: 'the checker\'s "unchecked" is not a reason' };
  }
  const refused = (why: string) => ({ unchecked: `refused before review: ${why}` });
  const command = answer.command;
  if (!isRecord(command)) return refused('"command" is not an object');
  const extra = Object.keys(command).filter((key) => !COMMAND_KEYS.includes(key));
  if (extra.length > 0) return refused(`a check may not set ${extra.map((key) => `"${key}"`).join(", ")}`);
  const { executable, argv, cwd, timeoutMs } = command;
  if (typeof executable !== "string" || executable.trim() === "") return refused("no executable");
  /*
   * 只认裸名，和 Host 那一道同一条（`node-processes.ts` 不跑任何带路径的可执行文件，`NEVER_RUN` 也按名字认）。
   * 在这里先拒，带路径的就不会先过一张审查卡、批了再被 Host 拒。相对路径还会按目录解析到模型刚写的文件。
   */
  if (/[\\/]/.test(executable)) {
    return refused("a check names a bare executable (found on the Host's PATH); the Host runs no paths");
  }
  if (!Array.isArray(argv) || argv.some((one) => typeof one !== "string")) return refused('"argv" is not a list of strings');
  if (cwd !== undefined && typeof cwd !== "string") return refused('"cwd" is not a string');
  let inside: string;
  try {
    // 字面上先核一遍；Host 起进程时照旧按真实路径再核。
    inside = normalizeRelativePath(cwd);
  } catch (error) {
    return refused(isPrologueError(error) && error.code === "ROOT_PATH_PROTECTED" ? "cwd is protected metadata" : "cwd is outside the authorized root");
  }
  if (timeoutMs !== undefined && (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > maxTimeoutMs)) {
    return refused(`timeoutMs must be a whole number of milliseconds from 1 to ${maxTimeoutMs}`);
  }
  return { command: { executable, argv, cwd: inside, ...(timeoutMs === undefined ? {} : { timeoutMs }) } };
}

/**
 * 问执行器，等到它答、这一跑停下、或过了它登记的时限，先到的算。后两种把信号递给执行器，它迟到的回答丢掉，
 * 不起进程；这一跑已经停了就不问。
 */
async function askChecker(
  check: NonNullable<SystemToolInput["afterWrite"]>,
  path: string,
): Promise<{ readonly answer: string } | { readonly unchecked: string }> {
  const run = check.runSignal();
  if (run?.aborted === true) return { unchecked: STOPPED };
  const asking = new AbortController();
  let why: string | undefined;
  let gaveUp!: () => void;
  const givenUp = new Promise<undefined>((resolve) => {
    gaveUp = () => resolve(undefined);
  });
  const giveUp = (reason: string) => {
    if (why !== undefined) return;
    why = reason;
    gaveUp();
    asking.abort();
  };
  const onRunStop = () => giveUp(STOPPED);
  run?.addEventListener("abort", onRunStop, { once: true });
  const timer = setTimeout(() => giveUp(`the checker did not answer within ${check.answerWithinMs} ms`), check.answerWithinMs);
  try {
    const answering = check.resolve(path, asking.signal);
    // 放弃之后它才失败，也不算没人接的拒绝。
    answering.catch(() => undefined);
    const answer = await Promise.race([answering, givenUp]);
    return answer === undefined ? { unchecked: why! } : { answer };
  } catch (error) {
    // 执行器的原话可能带路径或正文，只回码。
    return { unchecked: isPrologueError(error) ? `${error.code}: ${error.safeMessage}` : "the checker's executor failed" };
  } finally {
    clearTimeout(timer);
    run?.removeEventListener("abort", onRunStop);
  }
}

/**
 * 问、核、跑、记，回这一次检查的事实（不带标题）。
 *
 * 跑着时这一跑停下：Run 的取消经 `mutator.abortForeground` 掐掉在途的命令（和 `run-command` 同一条），回执照实
 * 记下它被停了。
 *
 * `operationKey` 让「同一条命令在同一跑里修完再查」成为新的一笔，审查卡上也看得出是写后检查。
 */
export async function checkAfterWrite(
  tool: ToolContext,
  check: NonNullable<SystemToolInput["afterWrite"]>,
  path: string,
  call: Pick<ToolCall, "callId" | "gate">,
  operationKey: string,
): Promise<string> {
  const { input, mutatorOf } = tool;
  const notChecked = (why: string) => `not checked: ${why}`;
  const asked = await askChecker(check, path);
  if ("unchecked" in asked) return notChecked(asked.unchecked);
  const read = readCheckAnswer(asked.answer, check.maxTimeoutMs);
  if ("unchecked" in read) return notChecked(read.unchecked);
  const { executable, argv, cwd, timeoutMs } = read.command;
  const line = [executable, ...argv].join(" ");
  if (input.limits !== undefined && !isCommandAllowed(input.limits, line)) {
    return notChecked(`the "${input.limits.mode}" mode runs only named diagnostics`);
  }
  /*
   * 递下去的只有「谁在要」和「怎么等人」。写入那一层的加严说的是写入那一笔，不是这条命令；命令自己的
   * 规则和审查在链上照常走。
   */
  const gate: EffectGate | undefined = call.gate === undefined ? undefined : {
    ...(call.gate.origin === undefined ? {} : { origin: call.gate.origin }),
    ...(call.gate.awaitApproval === undefined ? {} : { awaitApproval: call.gate.awaitApproval }),
  };
  let plan: ReturnType<ReturnType<typeof mutatorOf>["prepareCommand"]>;
  let receipt: Awaited<ReturnType<ReturnType<typeof mutatorOf>["runCommand"]>>;
  try {
    const at = await input.now();
    /*
     * 执行器答完之后这一跑才停下：在这里看最后一次。钟要先读——这里到 `runCommand` 把命令记进在途之间不能再有
     * `await`，之后再停下，由 `abortForeground` 掐在途的那一条。
     */
    if (check.runSignal()?.aborted === true) return notChecked(STOPPED);
    plan = mutatorOf().prepareCommand({ executable, argv, cwd, ...(timeoutMs === undefined ? {} : { timeoutMs }), operationKey });
    receipt = await mutatorOf().runCommand(plan, at, gate);
  } catch (error) {
    return notChecked(isPrologueError(error) ? `${error.code}: ${error.safeMessage}` : "the command failed");
  }
  // 回执挂在写入那次调用上。**一次写入只有这一张**：每次写入只走到这里一次。
  let unsaved = "";
  if (call.callId !== undefined && input.onCommandReceipt !== undefined) {
    try {
      await input.onCommandReceipt(`${call.callId}:diagnostics`, { kind: "workspace-command-receipt", version: 1,
        rootRef: input.rootRef!, executable, argv, receipt });
    } catch {
      unsaved = "\nreceipt: not saved (the check ran; its receipt could not be stored)";
    }
  }
  if (receipt.cancelled || receipt.timedOut) {
    const stopped = receipt.stopReason ?? (receipt.timedOut ? "timed-out" : "cancelled");
    return notChecked(stopped === "timed-out" ? `timed out after ${plan.timeoutMs} ms` : `stopped (${stopped})`) + unsaved;
  }
  return [
    `command: ${line}${cwd === "." ? "" : ` (in ${cwd})`}`,
    `exit ${receipt.exitCode}`,
    receipt.stdout && `stdout:\n${receipt.stdout}`,
    receipt.stderr && `stderr:\n${receipt.stderr}`,
  ].filter(Boolean).join("\n") + unsaved;
}
