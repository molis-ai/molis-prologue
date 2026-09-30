import { createPathQueue, unifiedDiff, type ObservationLog, type UnifiedDiff } from "./patch.js";
import { createSecretScanner, type SecretScanner } from "./secrets.js";
import {
  attachCheckpointMutations,
  type RewindReview,
  type WorkspaceRewindReceipt,
} from "./checkpoint.js";
import {
  createPrologueError,
  fingerprintText,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  describeSandboxGrants,
  normalizeSandboxGrants,
  type BackgroundOutput,
  type CheckpointSummary,
  type CommandReceipt,
  type PatchReceipt,
  type PathChangeReceipt,
  type PrologueHost,
  type RewindPreview,
  type SandboxGrants,
} from "../../host/core/index.js";

import {
  pathSegments,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectOrigin,
  type EffectProposal,
} from "../../effect-policy/core/index.js";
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
}
import { isReadOnlyMetadata, MAX_LARGE_READ, type AuthorizedRoot } from "./root.js";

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
   * 给人看的**统一 diff**，按块带上下文、有界。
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
   * 这一笔在沙箱**之内**点名再要的路径或网络。和 `escalate` 是两件事，
   * **不能同时给**。已正规化（去重、排序）；进指纹，所以也是另一笔。
   */
  readonly grants?: SandboxGrants;
  /**
   * 执行侧给出的调用身份。**同 Run 里每一次明确的新调用各有一份。**
   *
   * 不给则保留同计划幂等，并至少绑定授权根和真实 Run。不进取消凭据，
   * 也不用模型给的 tool call id。
   */
  readonly operationKey?: string;
  /**
   * 取消这一笔用的凭据。**准备时就定下来**——取消要在命令还没返回的
   * 时候发得出去，而那时回执还没有。
   *
   * **不进指纹**：它是取消句柄，不是「批准的是哪次操作」。
   */
  readonly commandId: string;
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
  readonly kind: "workspace-command";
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
  /** Started in the background: it does not end the tool call, and runs on after it. */
  readonly background?: true;
  /** A background command that keeps running after the run that started it ends. */
  readonly outlivesRun?: true;
}

/** 工作区跑完一条命令后的公开回执：Host 事实加上 commandId 与 Effect 关联。 */
export type { RewindReview, WorkspaceRewindReceipt } from "./checkpoint.js";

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
  readonly kind: "workspace-command-receipt";
  readonly version: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly executable: string;
  readonly argv: readonly string[];
  readonly receipt: WorkspaceCommandReceipt;
}

function fingerprintOf(value: unknown): string {
  return fingerprintText(JSON.stringify(value));
}

/** 提案摘要里那一句「外加什么」。没点名就什么都不加。 */
function grantsSuffix(grants: SandboxGrants | undefined): string {
  return grants === undefined ? "" : ` (+ ${describeSandboxGrants(grants)})`;
}

export interface WorkspaceMutator {
  /** 准备一次补丁。**磁盘写入为零。** */
  preparePatch(input: { readonly path: string; readonly nextText: string }): Promise<PatchPlan>;
  /**
   * 应用。走副作用链：过门 → Host 复核基础内容 → 派出栅栏 → 最多一次。
   * **拒绝零写入；基础内容变了就冲突，不覆盖。**
   *
   * `gate` 是经手那一层递下来的（Tool 那道经纪人就是）：它那层的加严、
   * 谁在要、以及该问人时怎么停下来等。**这一笔仍然只有这里准备一次**
   * ——过门的是这条路径，不是「叫 write 的工具」。
   */
  applyPatch(plan: PatchPlan, now: ClockReading, gate?: EffectGate): Promise<PatchReceipt>;
  /** 准备一条命令。`executable + argv`，不接受 shell 字符串。 */
  prepareCommand(input: {
    readonly executable: string;
    readonly argv?: readonly string[];
    readonly cwd?: string;
    readonly envAllowlist?: readonly string[];
    readonly timeoutMs?: number;
    /**
     * 要求跑在**沙箱外**。在沙箱里被拒过、或者明确要升权时给它。
     *
     * 给了就一律再问——上一笔在沙箱里的批准盖不住这一笔。见
     * `PolicyTarget.escalation`。
     */
    readonly escalate?: boolean;
    /**
     * 在沙箱**之内**点名再要的路径或网络。**不是出沙箱**，和 `escalate`
     * 不能同时给。形状在这里过第一道（绝对路径、非空），Host 执行前再核。
     * 见 `SandboxGrants`。
     */
    readonly grants?: SandboxGrants;
    /**
     * 执行侧的调用身份。系统执行器按当前 Run 内调用次序给出。
     * 直接 App 不提供时保留同计划幂等，并至少绑定 root/Run。
     */
    readonly operationKey?: string;
  }): CommandPlan;
  /** 跑。同样走副作用链。**退出码不是产品结论。** */
  runCommand(plan: CommandPlan, now: ClockReading, gate?: EffectGate): Promise<WorkspaceCommandReceipt>;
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
  backgroundOutput(commandId: string, cursor?: number): Promise<BackgroundOutput>;
  /** 等它结束。已经结束的立刻返回。 */
  waitBackground(commandId: string): Promise<CommandReceipt>;
  /**
   * 开一个**可复用的交互进程**：同一个进程活着，来回说话。
   *
   * `cd` 之后下一条命令还在那个目录。**不是真 TTY**（走管道），要终端
   * 才肯干活的程序在这里行为不同。
   */
  openInteractive(plan: CommandPlan, now: ClockReading): Promise<{ readonly sessionId: string }>;
  /**
   * 往 stdin 写一段。**每一次写单独过门**——不能因为进程已经开着就免检。
   *
   * 写了什么进回执：交互进程最容易变成一个不过门的通用执行器。
   */
  writeInteractive(
    input: { readonly sessionId: string; readonly text: string },
    now: ClockReading,
  ): Promise<void>;
  /** 读到目前为止的输出。有界，按游标续取。 */
  readInteractive(sessionId: string, cursor?: number): Promise<BackgroundOutput>;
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
  ): Promise<PathChangeReceipt>;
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
  ): Promise<WorkspaceRewindReceipt>;
}

const DEFAULT_ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TZ"] as const;
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;

/**
 * 一次补丁的租约有多长。
 *
 * 按「一次写要多久」定，不按「一个人要想多久」定：租约是给写那一
 * 瞬间用的，人在界面上纠结的那几分钟不该把文件锁着。崩溃留下的那份
 * 到点自动失效，别的窗口等这么久就够了。
 */
const PATCH_LEASE_MS = 30_000;

export function createWorkspaceMutator(input: {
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
    review: PatchReview | CommandReview | RewindReview,
  ) => Promise<ExactRef<"resource">>;
  /** 完整审查载荷上限。来自现有 resource.publish.maxBytes，交给 Host。 */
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
}): WorkspaceMutator {
  const rootRef: ExactRef<"authorized-root"> = input.root.ref;
  const leaseWaitMs = input.leaseWaitMs ?? 0;
  const secrets = input.secrets ?? createSecretScanner();
  /** 写盘那一刻这是哪一次 Run。不给就是不属于任何一次。 */
  const runIdNow = (): string | undefined => input.runId?.();
  /** 同一路径上的写按顺序排队。**进程内那一半**，跨进程要租约。 */
  const queue = createPathQueue();

  /**
   * 送一笔进链，该等人就停在那儿等。
   *
   * `gate` 是经手那一层递下来的。**这一笔只有这里准备一次**——过门的是
   * 这条路径、这条命令，那才是硬拒绝名单和路径规则比得上的形状。
   *
   * 等人**排在租约和排队之前**：租约的存活时长是按「一次写要多久」定
   * 的，不是按「一个人要想多久」定的，占着它等人会把别的进程堵到过期。
   */
  const boundOrigin = (gate?: EffectGate): EffectOrigin | undefined => {
    const session = gate?.origin?.session ?? input.sessionId;
    const run = gate?.origin?.run ?? runIdNow();
    const character = gate?.origin?.character;
    if (session === undefined && run === undefined && character === undefined) {
      return undefined;
    }
    return {
      ...(session === undefined ? {} : { session }),
      ...(run === undefined ? {} : { run }),
      ...(character === undefined ? {} : { character }),
    };
  };
  const gated = async (
    proposal: EffectProposal,
    now: ClockReading,
    gate: EffectGate | undefined,
  ): Promise<Effect> => {
    const origin = boundOrigin(gate);
    const effect = await input.effects.prepare(
      {
        ...proposal,
        ...(origin === undefined ? {} : { origin }),
        ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
      },
      now,
      gate?.restrict,
    );
    return effect.state === "awaiting-approval" && gate?.awaitApproval !== undefined
      ? await gate.awaitApproval(effect, now)
      : effect;
  };
  /**
   * 这一份 mutator 起过、还没收掉的后台命令。Run 结束时按它清场。
   *
   * 名单里留没留一条已经结束的，**在结果上看不出来**：`cancelCommand`
   * 对一条已经结束的命令返回 `false`，收场名单里也就不会有它。所以
   * 下面那几处 `delete` 是**防止这个集合无限长**，不是行为——一个跑了
   * 一整天的 mutator 起过几千条命令，那才是它们的用处。
   */
  const started = new Set<string>();
  /** 这一份 mutator 开过、还没关的交互进程。Run 结束时一起关掉。 */
  const sessions = new Set<string>();
  /**
   * 这一跑已经被取消。之后的前台命令零派出；正在跑的立刻通知 Host。
   *
   * 只对这一份 mutator 生效——相邻 Run 各有各的 mutator。
   */
  let aborted = false;
  /** 排队等租约的那一段按它取消：票撤掉，不留一份没人要的租约。 */
  const abortController = new AbortController();
  /** 正在等人或正在派出的前台命令。取消按它通知 Host。 */
  const inflight = new Set<string>();
  /**
   * 这一笔前台操作第一次已接受的停止原因。
   *
   * 记在 mutator 上、跟 commandId 走：工具期限和 Run 取消都经
   * `cancelCommand`，Host 只看得见「收到了取消」。第一次留下，迟到的
   * 改不掉；已经正常完成的回执不会因为事后通知被改成停止。
   */
  const stopIntent = new Map<string, "cancelled" | "timed-out">();
  /** 正在等待批准的那一笔。取消时立刻叫醒，不能挂到超时。 */
  let awaitingEffect: ExactRef<"effect"> | undefined;
  const checkpointMutations = attachCheckpointMutations({
    host: input.host,
    rootRef,
    effects: input.effects,
    limits: input.limits,
    canWrite: input.canWrite,
    publishReview: (review) => input.publishReview(review),
    reviewMaxBytes: input.reviewMaxBytes,
    gated,
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
    ...(input.runId === undefined ? {} : { runId: input.runId }),
  });

  const rememberStop = (commandId: string, reason: "cancelled" | "timed-out"): void => {
    if (!stopIntent.has(commandId)) {
      stopIntent.set(commandId, reason);
    }
  };

  const requestCancel = async (
    commandId: string,
    reason: "cancelled" | "timed-out",
  ): Promise<boolean> => {
    rememberStop(commandId, reason);
    started.delete(commandId);
    return input.host.cancelCommand(commandId);
  };

  const stoppedBeforeDispatch = (commandId: string): boolean =>
    aborted || stopIntent.has(commandId);

  const notDispatchedError = () =>
    createPrologueError(
      "CANCELLED",
      aborted
        ? "This run was cancelled; the command was not dispatched."
        : "This command was stopped before it was dispatched.",
    );

  const assertMayMutate = (path: string): void => {
    if (!input.limits.mayMutateFiles) {
      // plan 态：写文件次数必须为零。在这里就拦住，连提案都不准备。
      throw createPrologueError(
        "COMMAND_DENIED",
        `The "${input.limits.mode}" mode may not change files.`,
      );
    }
    if (!input.canWrite(path) || isReadOnlyMetadata(path)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        "That path is read-only on this authorized root.",
      );
    }
  };

  return {
    async preparePatch({ path, nextText }): Promise<PatchPlan> {
      assertMayMutate(path);
      // 读当前内容当基础。准备阶段**只读**。
      let baseText = "";
      let baseExists = false;
      let baseDigest: string | undefined;
      try {
        // The base is only diffed, never shown whole, so a file up to 2MB can be changed.
        const held = await input.host.readFile({ rootRef, path, maxBytes: MAX_LARGE_READ });
        baseText = held.text;
        baseDigest = held.digest;
        baseExists = true;
      } catch (error) {
        const code = (error as { code?: unknown } | undefined)?.code;
        if (code !== "ROOT_NOT_FOUND") {
          throw error;
        }
        // 只有「找不到」才是不存在。读失败不是缺失，不能当成新建。
      }
      // 已有目标正文完全相同才是无变化。还不存在的文件写成空串仍是创建。
      if (baseExists && baseText === nextText) {
        throw createPrologueError("PATCH_APPLY_FAILED", "That patch would not change the file.");
      }
      /*
       * **二进制在上面那次读就已经被拒了。**
       *
       * Host 的 `readFile` 探不出编码就失败（`WORKSPACE_READ_FAILED`），
       * 所以走到这里的一定是文本。这里不再判一遍——多一道读不出差别的
       * 检查，下一个人只会以为 Host 那道不可靠。
       */
      /*
       * **改已有文件前必须先看过当前这一版。**
       *
       * 没看过就写，等于凭记忆改文件——而模型的「记忆」可能是上一次
       * 会话、另一个分支、或者干脆是它编的。新建文件不在此列：还不
       * 存在的东西没什么可看的。空文件也是已有文件。
       */
      if (baseExists && input.observed !== undefined) {
        const seen = input.observed.seen(path);
        if (seen === undefined) {
          throw createPrologueError(
            "WORKSPACE_NOT_OBSERVED",
            `Read "${path}" before changing it; nothing was written.`,
          );
        }
        if (seen !== baseDigest) {
          // 看过一版旧的之后文件被别人改了。和没看过一样危险。
          throw createPrologueError(
            "WORKSPACE_NOT_OBSERVED",
            `"${path}" changed since it was read; read it again before changing it.`,
          );
        }
      }
      /*
       * **写前扫密钥，只扫这一笔新加的行。** 扫中就在这里停：没有预览、
       * 没有待审资源、磁盘一个字节不动。错误里只有路径、种类、行号——
       * 把匹配到的那段再抄进错误，等于把密钥送进事件账和模型上下文。
       */
      const found = secrets.findInAddedLines(baseText, nextText);
      if (found !== undefined) {
        throw createPrologueError(
          "WORKSPACE_SECRET_DETECTED",
          `"${path}" line ${found.line} looks like a ${found.kind}; nothing was proposed or written. ` +
            "Keep secrets out of the project; the credential store holds them.",
        );
      }
      const runNow = runIdNow();
      return Object.freeze({
        path,
        baseExists,
        baseText,
        nextText,
        preview: unifiedDiff({ path, before: baseText, after: nextText }),
        fingerprint: fingerprintOf({
          kind: "patch",
          root: rootRef.id,
          path,
          baseExists,
          baseText,
          nextText,
          ...(runNow === undefined ? {} : { run: runNow }),
        }),
      });
    },

    async applyPatch(plan, now, gate): Promise<PatchReceipt> {
      assertMayMutate(plan.path);
      const reviewRef = await input.publishReview(
        Object.freeze({
          kind: "workspace-patch",
          version: 1,
          rootRef,
          path: plan.path,
          baseExists: plan.baseExists,
          baseText: plan.baseText,
          nextText: plan.nextText,
          preview: plan.preview,
        }),
      );
      const effect = await gated(
        {
          kind: "mutate-local",
          subject: { what: "path", segments: pathSegments(plan.path) },
          summary: `${plan.preview.hunks.length} hunk(s) in ${plan.path}`,
          inputFingerprint: plan.fingerprint,
          reviewRef,
        },
        now,
        gate,
      );
      let receipt: PatchReceipt | undefined;
      /*
       * **先排队，再拿租约。**
       *
       * 顺序有讲究：排队挡的是同一个进程里的两笔，租约挡的是别的
       * 进程。反过来的话，同一个进程里的第二笔会立刻撞上自己刚拿到
       * 的租约——而它本该排在后面等一等。
       */
      await queue.run(plan.path, async () => {
        /*
         * 跨进程那一半靠租约。两个窗口各自一个进程，那时排队各排各的，
         * 谁也不知道对方在写。租约由 Host 记，所以「谁占着」这件事在
         * 进程之外也成立。
         *
         * 拿不到就是**别人正在改这个文件**——报出来让人等，不覆盖。
         * App 配了 `leaseWaitMs` 就登记排队、轮到再写：排队解决的是
         * 「瞬时撞上」，不是「合并冲突」——等到之后 Host 仍核基础内容。
         */
        const resource = `patch:${rootRef.id}:${plan.path}`;
        const lease =
          leaseWaitMs > 0
            ? await input.host.waitLease({
                resource,
                ttlMs: PATCH_LEASE_MS,
                timeoutMs: leaseWaitMs,
                signal: abortController.signal,
              })
            : await input.host.acquireLease({ resource, ttlMs: PATCH_LEASE_MS });
        try {
          await input.effects.dispatch(effect.ref, {
            // Host 复核在它自己那一侧：applyPatch 会比对基础内容。
            // 这里只再确认一次档位没变。
            recheck: () => !aborted && input.limits.mayMutateFiles && input.canWrite(plan.path),
            run: async () => {
              const runNow = runIdNow();
              receipt = await input.host.applyPatch({
                rootRef,
                path: plan.path,
                baseExists: plan.baseExists,
                baseText: plan.baseText,
                nextText: plan.nextText,
                // 检查点按 Session 隔离。不给就是没有归属——**不编一个**，
                // 编出来的归属会让人回退到别的会话的改动上。
                ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
                ...(runNow === undefined ? {} : { runId: runNow }),
              });
            },
          });
        } finally {
          // 写完就放开。**不放的话下一次要等到过期**，而过期时长是按
          // 「一次写要多久」定的，不是按「一个人要想多久」定的。
          await input.host.releaseLease(lease.id);
        }
      });
      if (receipt === undefined) {
        throw createPrologueError("PATCH_APPLY_FAILED", "The patch produced no receipt.");
      }
      return receipt;
    },

    async changePath({ path, to }, now): Promise<PathChangeReceipt> {
      assertMayMutate(path);
      if (to !== undefined) {
        // 挪过去那一头**也要能写**。只核来源的话，一次移动就成了往
        // 只读区域写东西的办法。
        assertMayMutate(to);
      }
      const origin = boundOrigin();
      const effect = await input.effects.prepare(
        {
          kind: "mutate-local",
          subject: { what: "path", segments: pathSegments(path) },
          summary: to === undefined ? `delete ${path}` : `move ${path} to ${to}`,
          inputFingerprint: fingerprintOf({ kind: "change-path", path, to }),
          ...(origin === undefined ? {} : { origin }),
        },
        now,
      );
      let receipt: PathChangeReceipt | undefined;
      await queue.run(path, () =>
        input.effects.dispatch(effect.ref, {
          recheck: () =>
            input.limits.mayMutateFiles &&
            input.canWrite(path) &&
            (to === undefined || input.canWrite(to)),
          run: async () => {
            const runNow = runIdNow();
            receipt = await input.host.changePath({
              rootRef,
              path,
              ...(to === undefined ? {} : { to }),
              // 删和移也要带归属，否则按 Session 列不到、回退也回不了。
              ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
              ...(runNow === undefined ? {} : { runId: runNow }),
            });
          },
        }),
      );
      if (receipt === undefined) {
        throw createPrologueError("PATCH_APPLY_FAILED", "That path change produced no receipt.");
      }
      return receipt;
    },

    prepareCommand({ executable, argv, cwd, envAllowlist, timeoutMs, escalate, grants, operationKey }): CommandPlan {
      if (!input.limits.mayRunCommands) {
        // plan 态：命令次数必须为零，**连 shell 一起禁**。
        throw createPrologueError(
          "COMMAND_DENIED",
          `The "${input.limits.mode}" mode may not run commands.`,
        );
      }
      if (typeof executable !== "string" || executable.trim() === "") {
        throw createPrologueError("COMMAND_DENIED", "A command needs an executable name.");
      }
      // 一段 shell 字符串会被拆成「可执行文件」加参数——那正是要挡住的。
      if (/[\s;&|><$`]/.test(executable)) {
        throw createPrologueError(
          "COMMAND_DENIED",
          "A command must be a bare executable name plus argv, not a shell string.",
        );
      }
      if (escalate === true && grants !== undefined) {
        // 「别管我了」和「多给我这几样」是两句话，一笔只能说一句。
        throw createPrologueError(
          "COMMAND_DENIED",
          "A command either runs outside the sandbox (escalate) or names extra grants inside it, not both.",
        );
      }
      // 第一道边界：App 或模型给的原始输入在这里核形状、正规化。
      const named = grants === undefined ? undefined : normalizeSandboxGrants(grants);
      const trustedKey =
        typeof operationKey === "string" && operationKey.trim() !== "" ? operationKey : undefined;
      const plan = {
        executable,
        argv: Object.freeze([...(argv ?? [])]),
        cwd: cwd ?? input.root.workingDirectory,
        envAllowlist: Object.freeze([...(envAllowlist ?? DEFAULT_ENV_ALLOWLIST)]),
        timeoutMs: timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
        // 进指纹：沙箱内外是**两笔**，不是同一笔换了个开关。
        ...(escalate === true ? { escalate: true as const } : {}),
        // 同理：点了名的也是另一笔——人批的是「外加这几样」。
        ...(named === undefined ? {} : { grants: named }),
        ...(trustedKey === undefined ? {} : { operationKey: trustedKey }),
      };
      /*
       * `commandId` **不进指纹**。
       *
       * 指纹回答的是「这是不是同一笔」；两次同样的命令就该是同一笔，
       * 而它们各有各的取消凭据。把它算进去的话，幂等和批准都会因为
       * 一个每次都不同的 id 而永远对不上。
       *
       * 授权根、真实 Run、执行侧 operationKey 要进来：同检查在同 Run
       * 修完再跑是新的一笔；新 Run / 新根也是新的一笔。
       */
      const commandId = `cmd-${input.newId()}`;
      const runNow = runIdNow();
      return Object.freeze({
        ...plan,
        commandId,
        fingerprint: fingerprintOf({
          kind: "command",
          root: rootRef.id,
          ...(runNow === undefined ? {} : { run: runNow }),
          ...(trustedKey === undefined ? {} : { operation: trustedKey }),
          executable: plan.executable,
          argv: plan.argv,
          cwd: plan.cwd,
          envAllowlist: plan.envAllowlist,
          timeoutMs: plan.timeoutMs,
          ...(plan.escalate === true ? { escalate: true } : {}),
          ...(plan.grants === undefined ? {} : { grants: plan.grants }),
        }),
      });
    },

    async cancelCommand(commandId, reason): Promise<boolean> {
      return requestCancel(commandId, reason === "timed-out" ? "timed-out" : "cancelled");
    },

    async abortForeground(): Promise<void> {
      aborted = true;
      abortController.abort();
      // 先记下原因再等 Host：和工具期限交错时，第一次接受的留下。
      for (const id of inflight) {
        rememberStop(id, "cancelled");
      }
      const waiting = awaitingEffect;
      if (waiting !== undefined) {
        try {
          await input.effects.cancel(waiting);
        } catch {
          // 已经派出或已经取消。取消意图仍然要送到 Host。
        }
      }
      await Promise.all([...inflight].map((id) => requestCancel(id, "cancelled")));
    },

    async startBackground(plan, now, options): Promise<{ commandId: string }> {
      /*
       * Reviewed like any command: the person sees exactly what will run, and that it keeps running — the review says
       * it is a background command, and whether it outlives this run.
       */
      const reviewRef = await input.publishReview(
        Object.freeze({
          kind: "workspace-command",
          version: 1,
          rootRef,
          executable: plan.executable,
          argv: plan.argv,
          cwd: plan.cwd,
          envAllowlist: plan.envAllowlist,
          timeoutMs: plan.timeoutMs,
          escalate: plan.escalate === true,
          background: true,
          ...(options?.outlive === true ? { outlivesRun: true } : {}),
          ...(plan.operationKey === undefined ? {} : { operationKey: plan.operationKey }),
        }),
      );
      const effect = await gated(
        {
          kind: "mutate-external",
          subject: { what: "command", executable: plan.executable, argv: plan.argv },
          ...(plan.escalate === true ? { escalation: true as const } : {}),
          ...(plan.grants === undefined ? {} : { grants: plan.grants }),
          // 摘要里说清是后台——人批的是「让它在后台一直跑」，那和
          // 「跑一下就完」不是同一件事。
          summary:
            `${plan.executable} ${plan.argv.join(" ")}`.trim() + grantsSuffix(plan.grants) + " (in the background)",
          inputFingerprint: plan.fingerprint,
          reviewRef,
        },
        now,
        options?.gate,
      );
      if (effect.state === "cancelled") throw notDispatchedError();
      let handle: { commandId: string } | undefined;
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands,
        run: async () => {
          handle = await input.host.startBackgroundCommand({ rootRef, ...plan });
        },
      });
      if (handle === undefined) {
        throw createPrologueError("COMMAND_FAILED", "That background command produced no handle.");
      }
      if (options?.outlive !== true) started.add(handle.commandId);
      return handle;
    },

    async openInteractive(plan, now): Promise<{ sessionId: string }> {
      const origin = boundOrigin();
      const effect = await input.effects.prepare(
        {
          kind: "mutate-external",
          subject: { what: "command", executable: plan.executable, argv: plan.argv },
          ...(plan.escalate === true ? { escalation: true as const } : {}),
          ...(plan.grants === undefined ? {} : { grants: plan.grants }),
          summary:
            `${plan.executable} ${plan.argv.join(" ")}`.trim() + grantsSuffix(plan.grants) + " (interactive session)",
          inputFingerprint: plan.fingerprint,
          ...(origin === undefined ? {} : { origin }),
        },
        now,
      );
      let handle: { sessionId: string } | undefined;
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands,
        run: async () => {
          handle = await input.host.openInteractive({ rootRef, ...plan });
        },
      });
      if (handle === undefined) {
        throw createPrologueError("COMMAND_FAILED", "That interactive session produced no handle.");
      }
      sessions.add(handle.sessionId);
      return handle;
    },

    async writeInteractive({ sessionId, text }, now): Promise<void> {
      /*
       * **每一次写单独过门。**
       *
       * 不能因为进程已经开着就免检——交互进程最容易变成一个不过门的
       * 通用执行器：开的时候批的是 `sh`，之后往里写什么都不再问。
       * 写什么进提案摘要，人看得见。
       */
      const origin = boundOrigin();
      const effect = await input.effects.prepare(
        {
          kind: "mutate-external",
          subject: { what: "command", executable: "stdin", argv: [sessionId] },
          summary: `write to interactive session ${sessionId}: ${text.slice(0, 200)}`,
          inputFingerprint: fingerprintOf({ kind: "stdin", sessionId, text }),
          ...(origin === undefined ? {} : { origin }),
        },
        now,
      );
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands,
        run: async () => {
          await input.host.writeInteractive({ sessionId, text });
        },
      });
    },

    async readInteractive(sessionId, cursor): Promise<BackgroundOutput> {
      return input.host.readInteractive({
        sessionId,
        ...(cursor === undefined ? {} : { cursor }),
      });
    },

    async closeInteractive(sessionId): Promise<void> {
      sessions.delete(sessionId);
      await input.host.closeInteractive(sessionId);
    },

    async backgroundOutput(commandId, cursor): Promise<BackgroundOutput> {
      return input.host.readBackgroundOutput({
        commandId,
        ...(cursor === undefined ? {} : { cursor }),
      });
    },

    async waitBackground(commandId): Promise<CommandReceipt> {
      const receipt = await input.host.waitBackgroundCommand(commandId);
      started.delete(commandId);
      return receipt;
    },

    async reapBackground(): Promise<readonly string[]> {
      const killed: string[] = [];
      // 交互进程和后台命令一起收：两样都是「还活着的子进程」。
      for (const sessionId of [...sessions]) {
        await input.host.closeInteractive(sessionId);
        sessions.delete(sessionId);
        killed.push(sessionId);
      }
      for (const commandId of [...started]) {
        if (await input.host.cancelCommand(commandId)) {
          killed.push(commandId);
        }
        started.delete(commandId);
      }
      return Object.freeze(killed);
    },

    async runCommand(plan, now, gate): Promise<WorkspaceCommandReceipt> {
      inflight.add(plan.commandId);
      try {
        if (stoppedBeforeDispatch(plan.commandId)) {
          throw notDispatchedError();
        }
        const reviewRef = await input.publishReview(
          Object.freeze({
            kind: "workspace-command",
            version: 1,
            rootRef,
            executable: plan.executable,
            argv: plan.argv,
            cwd: plan.cwd,
            envAllowlist: plan.envAllowlist,
            timeoutMs: plan.timeoutMs,
            escalate: plan.escalate === true,
            ...(plan.grants === undefined ? {} : { grants: plan.grants }),
            ...(plan.operationKey === undefined ? {} : { operationKey: plan.operationKey }),
          }),
        );
        const wrappedGate: EffectGate | undefined =
          gate === undefined
            ? undefined
            : {
                ...gate,
                awaitApproval: async (waiting, at) => {
                  awaitingEffect = waiting.ref;
                  try {
                    if (stoppedBeforeDispatch(plan.commandId)) {
                      return await input.effects.cancel(waiting.ref);
                    }
                    const next =
                      gate.awaitApproval !== undefined
                        ? await gate.awaitApproval(waiting, at)
                        : waiting;
                    if (stoppedBeforeDispatch(plan.commandId) && next.state === "awaiting-approval") {
                      return await input.effects.cancel(waiting.ref);
                    }
                    return next;
                  } finally {
                    awaitingEffect = undefined;
                  }
                },
              };
        const effect = await gated(
          {
            kind: "mutate-external",
            subject: { what: "command", executable: plan.executable, argv: plan.argv },
            // 逃出沙箱的一律再问。见 `PolicyTarget.escalation`。
            ...(plan.escalate === true ? { escalation: true as const } : {}),
            // 沙箱内点名多要的也再问。见 `PolicyTarget.grants`。
            ...(plan.grants === undefined ? {} : { grants: plan.grants }),
            summary:
              `${plan.executable} ${plan.argv.join(" ")}`.trim() +
              (plan.escalate === true ? " (outside the sandbox)" : "") +
              grantsSuffix(plan.grants),
            inputFingerprint: plan.fingerprint,
            reviewRef,
          },
          now,
          wrappedGate,
        );
        if (stoppedBeforeDispatch(plan.commandId) || effect.state === "cancelled") {
          if (effect.state === "awaiting-approval") {
            await input.effects.cancel(effect.ref);
          }
          throw notDispatchedError();
        }
        let receipt: CommandReceipt | undefined;
        await input.effects.dispatch(effect.ref, {
          recheck: () => input.limits.mayRunCommands,
          run: async () => {
            if (stoppedBeforeDispatch(plan.commandId)) {
              throw notDispatchedError();
            }
            receipt = await input.host.runCommand({ rootRef, ...plan });
          },
        });
        if (receipt === undefined) {
          throw createPrologueError("COMMAND_FAILED", "The command produced no receipt.");
        }
        const reason = stopIntent.get(plan.commandId);
        return Object.freeze({
          ...receipt,
          commandId: plan.commandId,
          effectRef: effect.ref,
          ...(receipt.cancelled && reason !== undefined ? { stopReason: reason } : {}),
        });
      } finally {
        inflight.delete(plan.commandId);
      }
    },

    checkpoints: checkpointMutations.checkpoints,
    previewRewind: checkpointMutations.previewRewind,
    rewind: checkpointMutations.rewind,
  };
}
