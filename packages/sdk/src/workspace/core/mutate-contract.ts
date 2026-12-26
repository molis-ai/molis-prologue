/**
 * **工作区写入口的合同：补丁、命令、交互进程、检查点这些公开形状，和 `WorkspaceMutator` 本身。**
 *
 * 只有类型。实现在 `mutate-patch.ts`（补丁与路径）、`mutate-command.ts`（命令与进程）和 `checkpoint.ts`（检查点），
 * 由 `mutate.ts` 的 `createWorkspaceMutator` 装起来；共用的底座在 `mutate-context.ts`。
 */

import type { ObservationLog, UnifiedDiff } from "./patch.js";
import type { SecretScanner } from "./secrets.js";
import type { DigestRewindReview, RewindReview, WorkspaceRewindReceipt } from "./checkpoint.js";
import type { WORKSPACE_COMMAND_KIND, WORKSPACE_COMMAND_RECEIPT_KIND } from "./resource-kinds.js";
import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import { gitDiagnostic } from "../../host/core/index.js";
import type {
  BackgroundOutput,
  CheckpointSummary,
  CommandReceipt,
  PatchReceipt,
  PathChangeReceipt,
  PrologueHost,
  RewindPreview,
  SandboxGrants,
} from "../../host/core/index.js";
import type { EffectChain, EffectGate } from "../../effect-policy/core/index.js";
import type { AuthorizedRoot } from "./root.js";

/**
 * 工作区从这一次的模式里**只要三样**。
 *
 * 不 import `agent` 的 `ModeLimits`：那样工作区就离不开 Agent 的类型，
 * 而工作区在没有 Agent 的装配里（`model-only` / `typed-function`）也
 * 要能用。窄口写在自己这边，`ModeLimits` 结构上满足它。
 */
export interface MutationLimits {
  /** 只用来把「哪个模式不许」写进错误里。 */
  readonly mode: string;
  readonly mayMutateFiles: boolean;
  readonly mayRunCommands: boolean;
  /** 只许跑点名的这几条（只读模式的只读命令）。不给 = 模式这一层不额外限制。 */
  readonly diagnosticCommands?: readonly string[] | undefined;
}

/** 只读模式只跑点名的只读命令：目录只读拦的是写，不拦看。没点名就当场拒，零派出。 */
export function assertNamedCommand(limits: MutationLimits, command: string): void {
  if (isNamedCommand(limits.diagnosticCommands, command)) return;
  throw createPrologueError(
    "COMMAND_DENIED",
    `The "${limits.mode}" mode only runs named read-only commands: ${limits.diagnosticCommands?.join(", ") ?? ""}.`,
  );
}

/**
 * 一条命令是不是名单里点名的那几条之一。
 *
 * 比的是**开头**：`git status --short` 算 `git status` 那一条。整条精确匹配的话，多带了参数的只读命令就跑
 * 不了；按子串比又会让 `rm -rf /` 后面缀一句 `git status` 混过去。
 */
export function isNamedCommand(named: readonly string[] | undefined, command: string): boolean {
  if (named === undefined) return true;
  const normalized = command.trim().replace(/\s+/g, " ");
  let argTokens: readonly string[] | undefined;
  for (const one of named) {
    if (one.endsWith("$")) {
      if (normalized === one.slice(0, -1).trim()) {
        argTokens = [];
        break;
      }
    } else if (normalized === one) {
      argTokens = [];
      break;
    } else if (normalized.startsWith(`${one} `)) {
      const rest = normalized.slice(one.length).trim();
      argTokens = rest.length === 0 ? [] : rest.split(" ");
      break;
    }
  }
  if (argTokens === undefined) return false;
  const executable = normalized.split(" ")[0] ?? "";
  return !argTokens.some((token) => unsafeReadOnlyArg(executable, token));
}

/**
 * 判一个路径值会不会跳出授权根：绝对路径（`/`、`\`、盘符）、家目录（`~` / `~/`）或 `..` 路径段。
 *
 * **绝不全串禁 `..` 或 `~`**：`git diff main..HEAD`、`A...B`、`origin/main..HEAD` 与 `HEAD~1`
 * 都是正常的 Git 修订范围，既不是 `..` 路径段也不是 `~/` 家目录。
 */
function isEscapingPathValue(value: string): boolean {
  if (value.length === 0) return false;
  if (
    value.startsWith("/") ||
    value.startsWith("\\") ||
    /^[A-Za-z]:[\\/]/.test(value) ||
    value.startsWith("file://")
  ) {
    return true;
  }
  if (value === "~" || value.startsWith("~/") || value.startsWith("~\\")) {
    return true;
  }
  return value.split(/[\\/]/).includes("..");
}

/** Git 接受长开关的唯一前缀缩写（如 `--outp=`、`--ext-d`、`--textc`、`--no-ind`），按前缀一起拦。 */
const GIT_BLOCKED_LONG_FLAG_PREFIXES: readonly { readonly full: string; readonly minLen: number }[] = [
  { full: "--output", minLen: 3 },
  { full: "--ext-diff", minLen: 4 },
  { full: "--textconv", minLen: 7 },
  { full: "--no-index", minLen: 6 },
  { full: "--git-dir", minLen: 5 },
  { full: "--work-tree", minLen: 6 },
  { full: "--exec-path", minLen: 6 },
  { full: "--config", minLen: 5 },
];

/** 纯展示/筛选模式开关：其 `=` 后面的值不是文件路径（如 `--format=%H`、`--pretty=format:%s`）。 */
const GIT_NON_PATH_VALUE_FLAGS: ReadonlySet<string> = new Set([
  "--format",
  "--pretty",
  "--grep",
  "--author",
  "--committer",
]);

/** 这一个参数会不会让一条「查看类」命令写盘、越根读盘或调外部程序。 */
function unsafeReadOnlyArg(executable: string, token: string): boolean {
  if (token === "--") return false;
  if (token.startsWith("--")) {
    const eq = token.indexOf("=");
    const flag = eq < 0 ? token : token.slice(0, eq);
    const val = eq < 0 ? undefined : token.slice(eq + 1);
    if (
      executable === "git" &&
      GIT_BLOCKED_LONG_FLAG_PREFIXES.some(({ full, minLen }) => flag.length >= minLen && full.startsWith(flag))
    ) {
      return true;
    }
    if (val !== undefined && !GIT_NON_PATH_VALUE_FLAGS.has(flag) && isEscapingPathValue(val)) {
      return true;
    }
    return false;
  }
  if (token.startsWith("-") && token !== "-") {
    // `git diff -O<orderfile>` 会按给定路径读任意文件；带越根值的短开关同样挡住。
    if (executable === "git" && (token === "-O" || token.startsWith("-O"))) {
      return true;
    }
    if (token.length > 2 && isEscapingPathValue(token.slice(2))) {
      return true;
    }
    return false;
  }
  if (isEscapingPathValue(token)) {
    return true;
  }
  if (executable === "git") {
    const colon = token.indexOf(":");
    if (colon >= 0 && isEscapingPathValue(token.slice(colon + 1))) {
      return true;
    }
  }
  return false;
}

/** 会走 diff 驱动的那几个 git 子命令：仓库配置的 `diff.external` / textconv 默认就会被它们调起来。 */
const GIT_DIFF_SUBCOMMANDS: ReadonlySet<string> = new Set(["diff", "log", "show"]);

/** 只读模式下为所有 git 命令前置的安全配置：关掉仓库可配的 fsmonitor 与 hooks。 */
const READ_ONLY_GIT_SAFE_FLAGS = gitDiagnostic.prefix;

/**
 * 只读模式下真正交给 Host 的 argv。名单核过之后：
 * - 所有 `git` 只读命令（含 `git status` / `diff` / `log` / `show`）一律前置
 *   `-c core.fsmonitor=false -c core.hooksPath=/dev/null`，阻止不受信任仓库借配置执行命令；
 * - `git diff` / `log` / `show` 另在子命令后面补上 `--no-ext-diff --no-textconv`，挡住仓库自配的外部 diff 与 textconv 驱动
 *   （显式的 `--ext-diff` / `--textconv` / `--output*` / `--no-index` 及其缩写已在 `isNamedCommand` 里拒掉）。
 * 不在只读模式（名单是 `undefined`）就原样返回。
 */
export function readOnlyArgv(limits: MutationLimits, executable: string, argv: readonly string[]): readonly string[] {
  if (limits.diagnosticCommands === undefined || executable !== "git") return argv;
  if (GIT_DIFF_SUBCOMMANDS.has(argv[0] ?? "")) {
    return [...READ_ONLY_GIT_SAFE_FLAGS, argv[0]!, "--no-ext-diff", "--no-textconv", ...argv.slice(1)];
  }
  return [...READ_ONLY_GIT_SAFE_FLAGS, ...argv];
}

/**
 * 一次可见的补丁提案。**准备阶段磁盘写入为零**——它只读当前内容、
 * 算出 Diff，然后等人看。
 */
export interface PatchPlan {
  readonly path: string;
  /** 准备时目标是否存在。从实际读取结果取得，不是从空串推断。 */
  readonly baseExists: boolean;
  readonly baseText: string;
  readonly nextText: string;
  /**
   * 首次读取才计算给人看的**统一 diff**，按块带上下文、有界。
   *
   * 不交整份新文件：交整份的话，人要在几百行里自己找出改了哪三行，
   * 而审批恰恰是靠「看清改了什么」才有意义的。
   */
  readonly preview: UnifiedDiff;
  /** 输入指纹：同一键同一内容只准备一次。 */
  readonly fingerprint: string;
}

/**
 * 一次待审补丁的不可变载荷。经资源引用公开读取，不进 Effect 本身。
 *
 * JSON：`kind: "workspace-patch"`、`version: 1`、rootRef、path、
 * baseExists、baseText、nextText、preview。
 */
export interface PatchReview {
  readonly kind: "workspace-patch";
  readonly version: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly path: string;
  readonly baseExists: boolean;
  readonly baseText: string;
  readonly nextText: string;
  readonly preview: UnifiedDiff;
}

export interface CommandPlan {
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly envAllowlist: readonly string[];
  readonly timeoutMs: number;
  /**
   * 这一次要**跑在沙箱外**：在沙箱里被拒过，或者明确要升权。
   *
   * 它进指纹，所以它是**另一笔**——不是「同一笔换了个开关」。上一笔
   * 在沙箱里的批准盖不住这一笔。
   */
  readonly escalate?: boolean;
  /**
   * 这一笔在沙箱**之内**点名再要的路径或网络。和 `escalate` 是两件事；
   * 出沙箱的那一笔不再单列它（出沙箱已经盖住）。已正规化（去重、排序）；进指纹，所以也是另一笔。
   */
  readonly grants?: SandboxGrants;
  /**
   * 执行侧给出的调用身份。**同 Run 里每一次明确的新调用各有一份。**
   *
   * 不给则保留同计划幂等，并至少绑定授权根和真实 Run。不进取消凭据，
   * 也不用模型给的 tool call id。
   */
  readonly operationKey?: string;
  /** 整段写进子进程标准输入、随即关掉。进指纹，也进审查：换了输入就是另一笔。只给前台和后台命令。 */
  readonly stdin?: string;
  /**
   * 取消这一笔用的凭据。**准备时就定下来**——取消要在命令还没返回的
   * 时候发得出去，而那时回执还没有。
   *
   * **不进指纹**：它是取消句柄，不是「批准的是哪次操作」。
   */
  readonly commandId: string;
  /** Quick plan comparison only. The command approval also binds the execution mode selected at dispatch. */
  readonly fingerprint: string;
}

/**
 * 一次待审命令的不可变载荷。经资源引用公开读取，不进 Effect 本身。
 *
 * JSON：`kind: "workspace-command"`、`version: 1`、rootRef、executable、
 * 分项 argv、根内 cwd、envAllowlist 名称、timeoutMs、escalate、点名的
 * grants，以及可关联实际操作的身份。环境值、绝对根和凭据不进入预览。
 */
export interface CommandReview {
  readonly kind: typeof WORKSPACE_COMMAND_KIND;
  readonly version: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly envAllowlist: readonly string[];
  readonly timeoutMs: number;
  readonly escalate: boolean;
  /** 这一笔点名再要的路径或网络。人点头的就是这一份，和送到 Host 的一字不差。 */
  readonly grants?: SandboxGrants;
  readonly operationKey?: string;
  /** What the command is given on its standard input. */
  readonly stdin?: string;
  /** Started in the background: it does not end the tool call, and runs on after it. */
  readonly background?: true;
  /** A background command that keeps running after the run that started it ends. */
  readonly outlivesRun?: true;
  readonly interactive?: true;
}

/** 工作区跑完一条命令后的公开回执：Host 事实加上 commandId 与 Effect 关联。 */
export interface WorkspaceCommandReceipt extends CommandReceipt {
  readonly commandId: string;
  readonly effectRef: ExactRef<"effect">;
  /**
   * 执行层确认的停止原因。**只有结果确认被停止时才有。**
   *
   * Host 的 `timedOut` / `cancelled` 仍是原始物理事实；这一栏回答
   * 「是谁下的停止令」——工具期限是 `timed-out`，人工取消是
   * `cancelled`。正常完成、非零退出、Host 自己超时都不写。
   */
  readonly stopReason?: "cancelled" | "timed-out";
}

/** Durable, versioned command facts for Run consumers. */
export interface WorkspaceCommandRecord {
  readonly kind: typeof WORKSPACE_COMMAND_RECEIPT_KIND;
  readonly version: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly executable: string;
  readonly argv: readonly string[];
  readonly receipt: WorkspaceCommandReceipt;
}

/** `createWorkspaceMutator` 的入参。 */
export interface WorkspaceMutatorInput {
  readonly onFileReceipt?: (effectRef: ExactRef<"effect">, checkpointId: string) => Promise<void>;
  readonly commandEscalation?: boolean;
  readonly host: PrologueHost;
  readonly root: AuthorizedRoot;
  readonly effects: EffectChain;
  readonly limits: MutationLimits;
  readonly canWrite: (relativePath: string) => boolean;
  /**
   * 调用方看过哪些文件。**改已有文件前必须先看过当前这一版。**
   *
   * 不给就是这一条不设防——`createMutator` 在一次 Run 之外也造得出来，
   * 那时根本没有「模型看过什么」可言。
   */
  readonly observed?: ObservationLog;
  /** 这一份 mutator 属于哪个 Session。检查点按它隔离。 */
  readonly sessionId?: string;
  /**
   * 这一份 mutator 属于哪一次 Run。**按消息回退按它挑检查点。**
   *
   * 是个取值的方法，不是一个值：mutator 在 Run 造出来之前就得存在
   * （工具执行器要闭包住它），而那时还没有 Run 可写。写盘那一刻才问，
   * 那时循环已经在跑了，答案是确定的。
   *
   * 不给、或者问出来是 `undefined`，就是不属于任何一次 Run（App 自己
   * 改的），回退不碰它。
   */
  readonly runId?: () => string | undefined;
  /** 造 id 用。**域代码不自己摸随机源。** */
  readonly newId: () => string;
  /**
   * 把真实准备的补丁预览发布成有界资源。composition 接到 ResourceStore；
   * 本模块不依赖资源实现。失败则这一笔不可审查，不能交出半份提案。
   */
  readonly publishReview: (
    review: PatchReview | CommandReview | RewindReview | DigestRewindReview,
  ) => Promise<ExactRef<"resource">>;
  readonly discardReview?: (ref: ExactRef<"resource">) => Promise<void>;
  readonly assertActive?: () => void;
  readonly retainAllowedReviews?: boolean;
  /** 完整审查载荷上限。来自现有 resource.publish.maxBytes，交给 Host。 */
  readonly sessionRewind?: boolean;
  readonly reviewMaxBytes: number;
  /**
   * 写前扫密钥。装配根按 `config.workspace.secretPatterns` 造一份发下来；
   * **不给就用只有内置名单的那一份**——这一条没有「不设防」的口子。
   */
  readonly secrets?: SecretScanner;
  /**
   * 补丁租约被别的窗口占着时最多等多久。**不给或 `0` 就不等**，立刻报
   * `LEASE_HELD`。大于零时登记排队、轮到再写——等到之后 Host 仍核基础
   * 内容，另一个窗口真改过就是 `PATCH_BASE_CHANGED`，不覆盖。
   */
  readonly leaseWaitMs?: number;
  /**
   * 调用方不给 `timeoutMs` 时一条命令跑多久（`config.workspace.commandTimeoutMs`）。不给按
   * `DEFAULT_COMMAND_TIMEOUT_MS`（按可表示的整毫秒范围）。
   */
  readonly commandTimeoutMs?: number;
}

export interface WorkspaceCommandProgress {
  readonly phase: "authorized" | "dispatched" | "running" | "finished";
  readonly commandId: string;
  readonly bytes?: number;
  readonly tail?: readonly string[];
}

export interface WorkspaceMutator {
  /** 准备一次补丁。**磁盘写入为零。** */
  preparePatch(input: { readonly path: string; readonly nextText: string } | import("./text-edits.js").FileEdits, signal?: AbortSignal): Promise<PatchPlan>;
  /**
   * 应用。走副作用链：过门 → Host 复核基础内容 → 派出栅栏 → 最多一次。
   * **拒绝零写入；基础内容变了就冲突，不覆盖。**
   *
   * `gate` 是经手那一层递下来的（Tool 那道经纪人就是）：它那层的加严、
   * 谁在要、以及该问人时怎么停下来等。**这一笔仍然只有这里准备一次**
   * ——过门的是这条路径，不是「叫 write 的工具」。
   */
  applyPatch(plan: PatchPlan, now: ClockReading, gate?: EffectGate, signal?: AbortSignal): Promise<PatchReceipt & { readonly leaseReleaseFailed?: true }>;
  /** 准备一条命令。`executable + argv`，不接受 shell 字符串。 */
  prepareCommand(input: {
    readonly executable: string;
    readonly argv?: readonly string[];
    readonly cwd?: string;
    readonly envAllowlist?: readonly string[];
    /** 不给按 `config.workspace.commandTimeoutMs`（默认不设业务截止）。 */
    readonly timeoutMs?: number;
    /**
     * 要求跑在**沙箱外**。在沙箱里被拒过、或者明确要升权时给它。
     *
     * 给了就一律再问——上一笔在沙箱里的批准盖不住这一笔。见
     * `PolicyTarget.escalation`。
     */
    readonly escalate?: boolean;
    /**
     * 在沙箱**之内**点名再要的路径或网络。**不是出沙箱**；和 `escalate` 一起给时按出沙箱那一笔算，
     * 这几样不再单列。形状在这里过第一道（绝对路径、非空），Host 执行前再核。
     * 见 `SandboxGrants`。
     */
    readonly grants?: SandboxGrants;
    /**
     * 执行侧的调用身份。系统执行器按当前 Run 内调用次序给出。
     * 直接 App 不提供时保留同计划幂等，并至少绑定 root/Run。
     */
    readonly operationKey?: string;
    /** 写进子进程标准输入的内容，见 `CommandPlan.stdin`。 */
    readonly stdin?: string;
  }): CommandPlan;
  /** 跑。同样走副作用链。**退出码不是产品结论。** */
  runCommand(plan: CommandPlan, now: ClockReading, gate?: EffectGate, onProgress?: (progress: WorkspaceCommandProgress) => void): Promise<WorkspaceCommandReceipt>;
  /**
   * 立刻通知这一份 mutator 上还在跑或还在等人的前台命令停掉。
   *
   * Run.cancel / control.stop 走这里，不能等命令自己结束再杀。
   */
  abortForeground(): Promise<void>;
  /**
   * 掐掉一条还在跑的命令。**整棵子进程树一起。**
   *
   * 按 `CommandPlan.commandId` 找。返回 `false` 表示没有可掐的
   * （已经跑完了）——**那不是失败**。
   *
   * `reason` 是执行层的停止原因：工具期限传 `timed-out`，其余（含省略）
   * 仍是人工取消。只对本 mutator 的前台操作记第一次已接受的原因，
   * 迟到的期限改不掉更早的取消。后台行为不变。
   */
  cancelCommand(commandId: string, reason?: "cancelled" | "timed-out"): Promise<boolean>;
  /**
   * 把一条命令丢到后台，**循环立刻往下走**。
   *
   * **放后台不降低门槛**：过的是和前台同一条副作用链、同一道策略。
   * 这里只是不等它结束。
   */
  /** With `outlive`, the command is not stopped when this mutator's run ends: it belongs to the session. */
  startBackground(plan: CommandPlan, now: ClockReading, options?: { readonly outlive?: boolean; readonly gate?: EffectGate }): Promise<{ readonly commandId: string }>;
  /** 取到目前为止的输出。有界，可带游标续取。 */
  backgroundOutput(commandId: string, cursor?: number, stderrCursor?: number): Promise<BackgroundOutput>;
  /** 等它结束。已经结束的立刻返回。 */
  waitBackground(commandId: string): Promise<CommandReceipt>;
  /**
   * 开一个**可复用的交互进程**：同一个进程活着，来回说话。
   *
   * `cd` 之后下一条命令还在那个目录。**不是真 TTY**（走管道），要终端
   * 才肯干活的程序在这里行为不同。
   */
  openInteractive(
    plan: CommandPlan,
    now: ClockReading,
    options?: { readonly gate?: EffectGate },
  ): Promise<{ readonly sessionId: string }>;
  /**
   * 往 stdin 写一段。**每一次写单独过门**——不能因为进程已经开着就免检。
   *
   * 写了什么进回执：交互进程最容易变成一个不过门的通用执行器。
   */
  writeInteractive(
    input: { readonly sessionId: string; readonly text: string },
    now: ClockReading,
    options?: { readonly gate?: EffectGate },
  ): Promise<void>;
  /** 读到目前为止的输出。有界，按游标续取。 */
  readInteractive(sessionId: string, cursor?: number, stderrCursor?: number, waitMs?: number): Promise<BackgroundOutput>;
  /** 关掉，杀整棵进程树。已经关掉的再关一次不是错误。 */
  closeInteractive(sessionId: string): Promise<void>;
  /**
   * 还活着的后台命令**全部按取消处理**，进程树一起杀掉。
   *
   * Run 结束时调。不调的话，一次跑完的会话会留下一堆还在占端口、
   * 还在写文件的进程，而没有任何地方记着它们。
   */
  reapBackground(): Promise<readonly string[]>;
  /**
   * 删一条路径，或者把它挪到别处。**走同一条副作用链**：预览 → 批准
   * → 回执，而不是让模型去拼 `rm` / `mv`。
   *
   * 拼命令的话这两件事就绕过了预览和审批——而删文件恰恰是最该让人
   * 看一眼的动作之一。
   */
  changePath(
    input: { readonly path: string; readonly to?: string },
    now: ClockReading,
    options?: { readonly gate?: EffectGate },
  ): Promise<PathChangeReceipt & { readonly leaseReleaseFailed?: true }>;
  /** 这一份根上有哪些检查点。**重启之后还在。** */
  checkpoints(sessionId?: string): Promise<readonly CheckpointSummary[]>;
  /**
   * 回退之前先看**将要恢复哪些文件**。回执带指纹，确认时复验。
   */
  previewRewind(checkpointId: string): Promise<RewindPreview>;
  /**
   * 按检查点回退。**回退本身也是一次受控动作**，同样过门。
   *
   * `expectPreview` 给了就在**确认那一刻**再核一遍盘——人是照着预览
   * 按的确认，预览之后外面又改过的话，那次确认针对的是一份已经不存在
   * 的现状。
   *
   * `gate` 沿用现有审批来源、期限和 awaitApproval。不给时仍可公开取得
   * Pending，回答后再对同一未变化操作调用。
   *
   * `operationKey` 由受信任消费方在用户明确开始一次新操作时给出。同一
   * 次操作的等待、决定、重试复用同一值。不给则完整保留原身份语义。空
   * 字符串是无效输入，Effect 和目标写入均为零。
   */
  rewind(
    checkpointId: string,
    now: ClockReading,
    expectPreview?: string,
    gate?: EffectGate,
    operationKey?: string,
    /** Defaults to full text. Digest mode requires a version 2 review consumer. */
    reviewMode?: "text" | "digest",
  ): Promise<WorkspaceRewindReceipt>;
}

export type { DigestRewindReview, RewindReview, WorkspaceRewindReceipt } from "./checkpoint.js";
