/**
 * **写后检查**：`write` / `edit` 落盘之后跑一次 App 的检查命令，事实拼进这次写入的观察。
 *
 * App 的解析函数**只解析不执行**：拿到写入的路径，回一条命令，或一句「不查」的原因。命令在这里再核一遍，然后和
 * `run-command` 走同一份 `workspace-command` 审查、同一条副作用链、同一个回执口。模型给的只有写入的路径；
 * 命令由 App 选择。
 *
 * 它自己不能让写入失败：盘上已经改了，说「没写」是假话。没跑成的一律写「not checked: <原因>」。
 */

import { armBoundedTimeout, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { commandDurationMs, commandProgram, normalizeRelativePath, type PatchReceipt } from "../../host/core/index.js";
import { isCommandAllowed } from "./modes.js";
import type { EffectGate } from "../../effect-policy/core/index.js";
import { DEFAULT_TOOL_LIMITS } from "../../tool/core/index.js";
import { DEFAULT_COMMAND_TIMEOUT_MS, isCommandToken, prepareWriteCheck, WORKSPACE_COMMAND_RECEIPT_KIND } from "../../workspace/core/index.js";
import type { SystemToolInput, ToolCall, ToolContext } from "./system-tools-context.js";
import { type CommandResult, exitOutcome, NO_EXIT_CODE } from "./command-outcome.js";

/** 写后检查的 `operationKey` 都是它后面跟一个次序。 */
const OPERATION_KEY_PREFIX = "after-write-check:";
const OPERATION_KEY = /^after-write-check:[1-9][0-9]*(?:\.[1-9][0-9]*)?$/;

/**
 * 一次写后检查的 `operationKey`：这一份执行器里的第几次写后检查。它进命令的指纹，也在审查资源（`workspace-command`）上；
 * 问执行器时原样递给它（`operationKey`）。
 *
 * **按次序数，不用写入的 callId。** 指纹要它在同一跑里每次都不同（同一条命令修完再查是新的一笔），callId 做不到：
 * 脚本（`run-script`）和配方（`invoke-skill`）里的写入没有 callId；模型那一路的 callId 是服务商给的，服务商没给时
 * OpenAI 兼容那一路用工具名、Anthropic 兼容那一路按这一条回复里的次序编，同一跑里会重。
 */
export function afterWriteCheckOperationKey(order: number): string {
  return `${OPERATION_KEY_PREFIX}${order}`;
}

/** 这个 `operationKey` 是不是一次写后检查的。App 认审查卡用它，不自己拼前缀。 */
export function isAfterWriteCheckOperationKey(operationKey: string | undefined): boolean {
  return operationKey !== undefined && OPERATION_KEY.test(operationKey);
}

/**
 * 一次写入的检查回执挂在哪：写入那次调用的 callId 后面加 `:diagnostics`，一次写入一张。写入没有 callId（脚本、配方里的）
 * 就不存回执，检查照样跑、事实照样进观察。
 */
export function afterWriteCheckReceiptKey(writeCallId: string): string {
  return `${writeCallId}:diagnostics`;
}

/** 这一跑停下了，检查没跑完。 */
const STOPPED = "stopped (cancelled)";

/** Data only. This declaration carries no grants, environment or executable path. */
export interface CheckCommand {
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd?: string;
  readonly timeoutMs?: number;
  /** Written to the command's standard input, which is then closed. Part of what is reviewed. */
  readonly stdin?: string;
}

/** The SDK supplies the identity of the write that actually landed. */
export interface WriteCheckContext {
  readonly path: string;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly session?: ExactRef<"session">;
  readonly run?: ExactRef<"run">;
  readonly operationKey: string;
  readonly writeCallId?: string;
  readonly signal: AbortSignal;
}

/** Select one diagnostic or explain why none applies. The Host owns execution. */
export type ResolveCheck = (context: WriteCheckContext) => Promise<CheckCommand | { readonly unchecked: string }>;

export type AfterWriteCommandCheck =
  | { readonly ok: true; readonly command: ReadyCheck }
  | { readonly ok: false; readonly reason: "program-name" | "program-denied" | "arguments" | "directory" | "protected-directory" | "timeout" | "stdin" };

/** A check as it will run: its folder and time limit filled in. */
export type ReadyCheck = Required<Omit<CheckCommand, "stdin">> & Pick<CheckCommand, "stdin">;

export type CheckLimits = { readonly maxTimeoutMs?: number; readonly commandTimeoutMs?: number };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** No PATH, filesystem or process access. Pass the effective tool maximum and workspace default for this Run. */
export function checkAfterWriteCommand(input: unknown, limits: CheckLimits = {}): AfterWriteCommandCheck {
  if (!isRecord(input)) return { ok: false, reason: "program-name" };
  const { executable, argv, cwd, timeoutMs, stdin } = input;
  if (!isCommandToken(executable) || /[\\/]/.test(executable) || executable === "." || executable === ".." || /^[a-z]:/i.test(executable)) {
    return { ok: false, reason: "program-name" };
  }
  if (commandProgram(executable).denied) return { ok: false, reason: "program-denied" };
  if (!Array.isArray(argv)) return { ok: false, reason: "arguments" };
  const args: string[] = [];
  for (const value of argv) {
    if (typeof value !== "string" || value.includes("\0")) return { ok: false, reason: "arguments" };
    args.push(value);
  }
  if (cwd !== undefined && (typeof cwd !== "string" || cwd.includes("\0"))) return { ok: false, reason: "directory" };
  let inside: string;
  try {
    inside = normalizeRelativePath(cwd);
  } catch (error) {
    return { ok: false, reason: isPrologueError(error) && error.code === "ROOT_PATH_PROTECTED" ? "protected-directory" : "directory" };
  }
  const duration = timeoutMs === undefined ? commandDurationMs(limits.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS) : timeoutMs;
  const maximum = commandDurationMs(limits.maxTimeoutMs ?? DEFAULT_TOOL_LIMITS.maxTimeoutMs);
  if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 1 || !Number.isInteger(maximum) || maximum < 1) {
    return { ok: false, reason: "timeout" };
  }
  if (stdin !== undefined && typeof stdin !== "string") return { ok: false, reason: "stdin" };
  return { ok: true, command: Object.freeze({ executable, argv: Object.freeze(args), cwd: inside, timeoutMs: Math.min(duration, maximum),
    ...(stdin === undefined ? {} : { stdin }) }) };
}

const refusal = {
  "program-name": "COMMAND_DENIED: a check needs a bare executable name",
  "program-denied": "COMMAND_DENIED: this program is denied in every posture",
  arguments: "argv must be a list of argument strings",
  directory: "cwd is outside the authorized root or invalid",
  "protected-directory": "cwd is protected metadata",
  timeout: "timeoutMs must be a positive whole number of milliseconds",
  stdin: "stdin must be text",
} as const;

export function readCheckCommand(answer: unknown, limits: CheckLimits): { readonly command: ReadyCheck } | { readonly unchecked: string } {
  if (!isRecord(answer) || ("unchecked" in answer && "executable" in answer)) {
    return { unchecked: "the checker must return a command or an unchecked reason" };
  }
  if ("unchecked" in answer) {
    return typeof answer.unchecked === "string" && answer.unchecked.trim() !== ""
      ? { unchecked: answer.unchecked.trim() }
      : { unchecked: 'the checker\'s "unchecked" is not a reason' };
  }
  const checked = checkAfterWriteCommand(answer, limits);
  return checked.ok ? checked : { unchecked: `refused before review: ${refusal[checked.reason]}` };
}

/**
 * 问执行器，等到它答、这一跑停下、或过了本轮的解析时限，先到的算。后两种把信号递给执行器，它迟到的回答丢掉，
 * 不起进程；这一跑已经停了就不问。
 */
export async function askChecker<Read>(
  check: { readonly answerWithinMs: number; readonly ask: (signal: AbortSignal) => Promise<unknown>; readonly read: (answer: unknown) => Read },
  run: AbortSignal | undefined,
): Promise<Read | { readonly unchecked: string }> {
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
  const disarm = armBoundedTimeout(check.answerWithinMs, () =>
    giveUp(`the checker did not answer within ${check.answerWithinMs} ms`),
  );
  try {
    const answering = Promise.resolve().then(() => check.ask(asking.signal));
    void answering.catch(() => undefined);
    const answer = await Promise.race([answering, givenUp]);
    return why === undefined ? check.read(answer) : { unchecked: why };
  } catch (error) {
    // 执行器的原话可能带路径或正文，只回码。
    return { unchecked: isPrologueError(error) ? `${error.code}: ${error.safeMessage}` : "the checker's executor failed" };
  } finally {
    disarm();
    run?.removeEventListener("abort", onRunStop);
  }
}

/**
 * 问、核、跑、记，回这一次检查的事实（不带标题）。
 *
 * 跑着时这一跑停下：Run 的取消经 `mutator.abortForeground` 掐掉在途的命令（和 `run-command` 同一条），回执照实
 * 记下它被停了。
 *
 * `operationKey`（`afterWriteCheckOperationKey`）让「同一条命令在同一跑里修完再查」成为新的一笔，审查卡上也看得出是
 * 写后检查。执行器拿到的、审查资源上的、指纹里的是同一份。
 */
export async function checkAfterWrite(
  tool: ToolContext,
  check: NonNullable<SystemToolInput["afterWrite"]>,
  written: PatchReceipt,
  call: Pick<ToolCall, "callId" | "gate">,
  operationKey: string,
  signal: AbortSignal | undefined,
): Promise<string | CommandResult> {
  const { input } = tool;
  const sessionRef = tool.input.session?.();
  const runRef = tool.input.run?.();
  if (!input.rootRef) return notChecked("no workspace");
  const context: Omit<WriteCheckContext, "signal"> = {
    path: written.path, operationKey, rootRef: Object.freeze({ ...input.rootRef }),
    ...(call.callId === undefined ? {} : { writeCallId: call.callId }),
    ...(sessionRef === undefined ? {} : { session: Object.freeze({ ...sessionRef }) }),
    ...(runRef === undefined ? {} : { run: Object.freeze({ ...runRef }) }),
  };
  const read = await askChecker({
    answerWithinMs: check.answerWithinMs,
    ask: (asking) => check.resolveCheck(Object.freeze({ ...context, signal: asking })),
    read: (answer) => readCheckCommand(answer, check),
  }, signal);
  if ("unchecked" in read) return notChecked(read.unchecked);
  /*
   * 递下去的只有「谁在要」和「怎么等人」。写入那一层的加严说的是写入那一笔，不是这条命令；命令自己的
   * 规则和审查在链上照常走。
   */
  const gate: EffectGate | undefined = call.gate === undefined ? undefined : {
    ...(call.gate.origin === undefined ? {} : { origin: call.gate.origin }),
    ...(call.gate.awaitApproval === undefined ? {} : { awaitApproval: call.gate.awaitApproval }),
  };
  return runCheckCommand(tool, read.command, {
    operationKey, written, runSignal: check.runSignal,
    ...(gate === undefined ? {} : { gate }),
    // 回执挂在写入那次调用上。**一次写入只有这一张**：每次写入只走到这里一次。
    ...(call.callId === undefined ? {} : { receiptKey: afterWriteCheckReceiptKey(call.callId) }),
  }, signal);
}

const notChecked = (why: string) => `not checked: ${why}`;

/** 核过的一条检查：过审查、跑、记回执，回它的事实。盯着一次写入的那种带上写入回执，许可只认那一次写的那个文件。 */
export async function runCheckCommand(
  tool: ToolContext,
  command: ReadyCheck,
  as: {
    readonly operationKey: string;
    readonly receiptKey?: string;
    readonly written?: PatchReceipt;
    readonly gate?: EffectGate;
    readonly runSignal: () => AbortSignal | undefined;
  },
  signal: AbortSignal | undefined,
): Promise<string | CommandResult> {
  const { input, mutatorOf } = tool;
  const { operationKey, written, gate } = as;
  const { executable, argv, cwd } = command;
  const line = [executable, ...argv].join(" ");
  if (input.limits !== undefined && !isCommandAllowed(input.limits, line)) {
    return notChecked(`the "${input.limits.mode}" mode runs only named diagnostics`);
  }
  let plan: ReturnType<ReturnType<typeof mutatorOf>["prepareCommand"]>;
  let receipt: Awaited<ReturnType<ReturnType<typeof mutatorOf>["runCommand"]>>;
  try {
    const at = await input.now();
    if (signal?.aborted === true) return notChecked(STOPPED);
    const writer = mutatorOf();
    const planned = { ...command, operationKey };
    plan = written === undefined ? writer.prepareCommand(planned) : prepareWriteCheck(writer, written, planned);
    const stop = () => {
      // Run 取消由 abortForeground 接管。仅外层工具到期时，不打断同一跑的其他命令。
      if (!as.runSignal()?.aborted) void writer.cancelCommand(plan.commandId, "timed-out").catch(() => undefined);
    };
    signal?.addEventListener("abort", stop, { once: true });
    try {
      receipt = await writer.runCommand(plan, at, gate);
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  } catch (error) {
    if (isPrologueError(error) && error.code === "EFFECT_RECONCILE_REQUIRED") throw error;
    return notChecked(isPrologueError(error) ? `${error.code}: ${error.safeMessage}` : "the command failed");
  }
  let unsaved = "";
  if (as.receiptKey !== undefined && input.onCommandReceipt !== undefined) {
    try {
      await input.onCommandReceipt(as.receiptKey, { kind: WORKSPACE_COMMAND_RECEIPT_KIND, version: 1,
        rootRef: input.rootRef!, executable, argv, receipt });
    } catch {
      unsaved = "\nreceipt: not saved (the check ran; its receipt could not be stored)";
    }
  }
  if (receipt.cancelled || receipt.timedOut) {
    const stopped = receipt.stopReason ?? (receipt.timedOut ? "timed-out" : "cancelled");
    return notChecked(stopped === "timed-out" ? `timed out after ${plan.timeoutMs} ms` : `stopped (${stopped})`) + unsaved;
  }
  /*
   * 一个信号结束了它（检查器爆堆、被 OOM 杀掉）：没有退出码就没有检查的结论，照实写「没查成」，不写成一个退出码。
   * 是哪条命令、它的 stderr 照样留下（和有退出码时一样，由 Host 按应用配置保留）：为什么死往往就写在那里
   * （`FATAL ERROR: … heap out of memory`）。stdout 不留：没跑完的那一半不是检查的结论。
   */
  const noExitCode = receipt.exitCode === undefined;
  const outcome = [
    `command: ${line}${cwd === "." ? "" : ` (in ${cwd})`}`,
    noExitCode ? notChecked(`no exit code (${NO_EXIT_CODE})`) : `exit ${exitOutcome(receipt)}`,
  ].join("\n");
  return { outcome, receipt, omitStdout: noExitCode, suffix: unsaved };
}
