import { createPathQueue, unifiedDiff, type ObservationLog, type UnifiedDiff } from "./patch.js";
import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type {
  BackgroundOutput,
  CheckpointSummary,
  CommandReceipt,
  PatchReceipt,
  PathChangeReceipt,
  PrologueHost,
  RewindPreview,
} from "../../host/core/index.js";

import { pathSegments, type EffectChain } from "../../effect-policy/core/index.js";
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
import { isReadOnlyMetadata, type AuthorizedRoot } from "./root.js";

/**
 * 一次可见的补丁提案。**准备阶段磁盘写入为零**——它只读当前内容、
 * 算出 Diff，然后等人看。
 */
export interface PatchPlan {
  readonly path: string;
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
   * 取消这一笔用的凭据。**准备时就定下来**——取消要在命令还没返回的
   * 时候发得出去，而那时回执还没有。
   */
  readonly commandId: string;
  readonly fingerprint: string;
}

function fingerprintOf(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export interface WorkspaceMutator {
  /** 准备一次补丁。**磁盘写入为零。** */
  preparePatch(input: { readonly path: string; readonly nextText: string }): Promise<PatchPlan>;
  /**
   * 应用。走副作用链：过门 → Host 复核基础内容 → 派出栅栏 → 最多一次。
   * **拒绝零写入；基础内容变了就冲突，不覆盖。**
   */
  applyPatch(plan: PatchPlan, now: ClockReading): Promise<PatchReceipt>;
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
  }): CommandPlan;
  /** 跑。同样走副作用链。**退出码不是产品结论。** */
  runCommand(plan: CommandPlan, now: ClockReading): Promise<CommandReceipt>;
  /**
   * 掐掉一条还在跑的命令。**整棵子进程树一起。**
   *
   * 按 `CommandPlan.commandId` 找。返回 `false` 表示没有可掐的
   * （已经跑完了）——**那不是失败**。
   */
  cancelCommand(commandId: string): Promise<boolean>;
  /**
   * 把一条命令丢到后台，**循环立刻往下走**。
   *
   * **放后台不降低门槛**：过的是和前台同一条副作用链、同一道策略。
   * 这里只是不等它结束。
   */
  startBackground(plan: CommandPlan, now: ClockReading): Promise<{ readonly commandId: string }>;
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
   */
  rewind(
    checkpointId: string,
    now: ClockReading,
    expectPreview?: string,
  ): Promise<{ readonly restored: readonly string[] }>;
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
}): WorkspaceMutator {
  const rootRef: ExactRef<"authorized-root"> = input.root.ref;
  /** 写盘那一刻这是哪一次 Run。不给就是不属于任何一次。 */
  const runIdNow = (): string | undefined => input.runId?.();
  /** 同一路径上的写按顺序排队。**进程内那一半**，跨进程要租约。 */
  const queue = createPathQueue();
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
      let baseDigest: string | undefined;
      try {
        const held = await input.host.readFile({ rootRef, path });
        baseText = held.text;
        baseDigest = held.digest;
      } catch (error) {
        const code = (error as { code?: unknown } | undefined)?.code;
        if (code !== "ROOT_NOT_FOUND") {
          throw error;
        }
        // 文件还不存在：基础是空串，这就是新建。
      }
      if (baseText === nextText) {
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
       * 存在的东西没什么可看的。
       */
      if (baseText !== "" && input.observed !== undefined) {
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
      return Object.freeze({
        path,
        baseText,
        nextText,
        preview: unifiedDiff({ path, before: baseText, after: nextText }),
        fingerprint: fingerprintOf({ kind: "patch", path, baseText, nextText }),
      });
    },

    async applyPatch(plan, now): Promise<PatchReceipt> {
      assertMayMutate(plan.path);
      const effect = input.effects.prepare(
        {
          kind: "mutate-local",
          subject: { what: "path", segments: pathSegments(plan.path) },
          summary: `${plan.preview.hunks.length} hunk(s) in ${plan.path}`,
          inputFingerprint: plan.fingerprint,
        },
        now,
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
         */
        const lease = await input.host.acquireLease({
          resource: `patch:${rootRef.id}:${plan.path}`,
          ttlMs: PATCH_LEASE_MS,
        });
        try {
          await input.effects.dispatch(effect.ref, {
            // Host 复核在它自己那一侧：applyPatch 会比对基础内容。
            // 这里只再确认一次档位没变。
            recheck: () => input.limits.mayMutateFiles && input.canWrite(plan.path),
            run: async () => {
              const runNow = runIdNow();
              receipt = await input.host.applyPatch({
                rootRef,
                path: plan.path,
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
      const effect = input.effects.prepare(
        {
          kind: "mutate-local",
          subject: { what: "path", segments: pathSegments(path) },
          summary: to === undefined ? `delete ${path}` : `move ${path} to ${to}`,
          inputFingerprint: fingerprintOf({ kind: "change-path", path, to }),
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

    prepareCommand({ executable, argv, cwd, envAllowlist, timeoutMs, escalate }): CommandPlan {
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
      const plan = {
        executable,
        argv: Object.freeze([...(argv ?? [])]),
        cwd: cwd ?? input.root.workingDirectory,
        envAllowlist: Object.freeze([...(envAllowlist ?? DEFAULT_ENV_ALLOWLIST)]),
        timeoutMs: timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
        // 进指纹：沙箱内外是**两笔**，不是同一笔换了个开关。
        ...(escalate === true ? { escalate: true as const } : {}),
      };
      /*
       * `commandId` **不进指纹**。
       *
       * 指纹回答的是「这是不是同一笔」；两次同样的命令就该是同一笔，
       * 而它们各有各的取消凭据。把它算进去的话，幂等和批准都会因为
       * 一个每次都不同的 id 而永远对不上。
       */
      const commandId = `cmd-${input.newId()}`;
      return Object.freeze({
        ...plan,
        commandId,
        fingerprint: fingerprintOf({ kind: "command", ...plan }),
      });
    },

    async cancelCommand(commandId): Promise<boolean> {
      started.delete(commandId);
      return input.host.cancelCommand(commandId);
    },

    async startBackground(plan, now): Promise<{ commandId: string }> {
      const effect = input.effects.prepare(
        {
          kind: "mutate-external",
          subject: { what: "command", executable: plan.executable, argv: plan.argv },
          ...(plan.escalate === true ? { escalation: true as const } : {}),
          // 摘要里说清是后台——人批的是「让它在后台一直跑」，那和
          // 「跑一下就完」不是同一件事。
          summary: `${plan.executable} ${plan.argv.join(" ")}`.trim() + " (in the background)",
          inputFingerprint: plan.fingerprint,
        },
        now,
      );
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
      started.add(handle.commandId);
      return handle;
    },

    async openInteractive(plan, now): Promise<{ sessionId: string }> {
      const effect = input.effects.prepare(
        {
          kind: "mutate-external",
          subject: { what: "command", executable: plan.executable, argv: plan.argv },
          ...(plan.escalate === true ? { escalation: true as const } : {}),
          summary: `${plan.executable} ${plan.argv.join(" ")}`.trim() + " (interactive session)",
          inputFingerprint: plan.fingerprint,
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
      const effect = input.effects.prepare(
        {
          kind: "mutate-external",
          subject: { what: "command", executable: "stdin", argv: [sessionId] },
          summary: `write to interactive session ${sessionId}: ${text.slice(0, 200)}`,
          inputFingerprint: fingerprintOf({ kind: "stdin", sessionId, text }),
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

    async runCommand(plan, now): Promise<CommandReceipt> {
      const effect = input.effects.prepare(
        {
          kind: "mutate-external",
          subject: { what: "command", executable: plan.executable, argv: plan.argv },
          // 逃出沙箱的一律再问。见 `PolicyTarget.escalation`。
          ...(plan.escalate === true ? { escalation: true as const } : {}),
          summary: `${plan.executable} ${plan.argv.join(" ")}`.trim() +
            (plan.escalate === true ? " (outside the sandbox)" : ""),
          inputFingerprint: plan.fingerprint,
        },
        now,
      );
      let receipt: CommandReceipt | undefined;
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands,
        run: async () => {
          receipt = await input.host.runCommand({ rootRef, ...plan });
        },
      });
      if (receipt === undefined) {
        throw createPrologueError("COMMAND_FAILED", "The command produced no receipt.");
      }
      return receipt;
    },

    async checkpoints(sessionId): Promise<readonly CheckpointSummary[]> {
      return input.host.listCheckpoints({
        rootRef,
        ...(sessionId === undefined ? {} : { sessionId }),
      });
    },

    async previewRewind(checkpointId): Promise<RewindPreview> {
      return input.host.previewRewind({ rootRef, checkpointId });
    },

    async rewind(checkpointId, now, expectPreview): Promise<{ restored: readonly string[] }> {
      // 回退不是「撤销」，它是**另一次受控动作**：同样要过门。
      const effect = input.effects.prepare(
        {
          kind: "mutate-local",
          subject: { what: "path", segments: pathSegments(checkpointId) },
          summary: `rewind to checkpoint ${checkpointId}`,
          inputFingerprint: fingerprintOf({ kind: "rewind", checkpointId }),
        },
        now,
      );
      let restored: readonly string[] = [];
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayMutateFiles,
        run: async () => {
          restored = (
            await input.host.rewindToCheckpoint({
              rootRef,
              checkpointId,
              ...(expectPreview === undefined ? {} : { expectPreview }),
            })
          ).restored;
        },
      });
      return { restored };
    },
  };
}
