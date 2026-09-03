import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { CommandReceipt, PatchReceipt, PrologueHost } from "../../host/core/index.js";
import type { EffectChain } from "../../effect-policy/core/index.js";
import type { ModeLimits } from "../../agent/core/index.js";
import { isReadOnlyMetadata, type AuthorizedRoot } from "./root.js";

/**
 * 一次可见的补丁提案。**准备阶段磁盘写入为零**——它只读当前内容、
 * 算出 Diff，然后等人看。
 */
export interface PatchPlan {
  readonly path: string;
  readonly baseText: string;
  /**
   * 准备时盘上那份的摘要。`undefined` 表示**那个文件当时不存在**。
   *
   * 它就是这份文档的「上一版是哪一版」。Host 给的，算在字节上——
   * 上层拿它标一份文档的修订，不用自己在 JS 里再算一遍。
   */
  readonly baseDigest: string | undefined;
  readonly nextText: string;
  /** 给人看的行级 Diff。 */
  readonly diff: readonly string[];
  /** 输入指纹：同一键同一内容只准备一次。 */
  readonly fingerprint: string;
}

export interface CommandPlan {
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly envAllowlist: readonly string[];
  readonly timeoutMs: number;
  readonly fingerprint: string;
}

/** 极简行级 Diff。够人看清改了什么，不做三方合并。 */
function lineDiff(before: string, after: string): readonly string[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after.split("\n");
  const out: string[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === right) {
      continue;
    }
    if (left !== undefined) out.push(`-${left}`);
    if (right !== undefined) out.push(`+${right}`);
  }
  return out;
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
  }): CommandPlan;
  /** 跑。同样走副作用链。**退出码不是产品结论。** */
  runCommand(plan: CommandPlan, now: ClockReading): Promise<CommandReceipt>;
  /** 按检查点回退。**回退本身也是一次受控动作**，同样过门。 */
  rewind(checkpointId: string, now: ClockReading): Promise<{ readonly restored: readonly string[] }>;
}

const DEFAULT_ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TZ"] as const;
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;

export function createWorkspaceMutator(input: {
  readonly host: PrologueHost;
  readonly root: AuthorizedRoot;
  readonly effects: EffectChain;
  readonly limits: ModeLimits;
  readonly canWrite: (relativePath: string) => boolean;
}): WorkspaceMutator {
  const rootRef: ExactRef<"authorized-root"> = input.root.ref;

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
        const read = await input.host.readFile({ rootRef, path });
        baseText = read.text;
        baseDigest = read.digest;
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
      return Object.freeze({
        path,
        baseText,
        baseDigest,
        nextText,
        diff: Object.freeze(lineDiff(baseText, nextText)),
        fingerprint: fingerprintOf({ kind: "patch", path, baseText, nextText }),
      });
    },

    async applyPatch(plan, now): Promise<PatchReceipt> {
      assertMayMutate(plan.path);
      const effect = input.effects.prepare(
        {
          kind: "mutate-local",
          target: `path:${plan.path}`,
          summary: `${plan.diff.length} changed lines in ${plan.path}`,
          inputFingerprint: plan.fingerprint,
        },
        now,
      );
      let receipt: PatchReceipt | undefined;
      await input.effects.dispatch(effect.ref, {
        // Host 复核在它自己那一侧：applyPatch 会比对基础内容。
        // 这里只再确认一次档位没变。
        recheck: () => input.limits.mayMutateFiles && input.canWrite(plan.path),
        run: async () => {
          receipt = await input.host.applyPatch({
            rootRef,
            path: plan.path,
            baseText: plan.baseText,
            nextText: plan.nextText,
          });
        },
      });
      if (receipt === undefined) {
        throw createPrologueError("PATCH_APPLY_FAILED", "The patch produced no receipt.");
      }
      return receipt;
    },

    prepareCommand({ executable, argv, cwd, envAllowlist, timeoutMs }): CommandPlan {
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
      };
      return Object.freeze({ ...plan, fingerprint: fingerprintOf({ kind: "command", ...plan }) });
    },

    async runCommand(plan, now): Promise<CommandReceipt> {
      const effect = input.effects.prepare(
        {
          kind: "mutate-external",
          target: `command:${plan.executable}`,
          summary: `${plan.executable} ${plan.argv.join(" ")}`.trim(),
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

    async rewind(checkpointId, now): Promise<{ restored: readonly string[] }> {
      // 回退不是「撤销」，它是**另一次受控动作**：同样要过门。
      const effect = input.effects.prepare(
        {
          kind: "mutate-local",
          target: `path:${checkpointId}`,
          summary: `rewind to checkpoint ${checkpointId}`,
          inputFingerprint: fingerprintOf({ kind: "rewind", checkpointId }),
        },
        now,
      );
      let restored: readonly string[] = [];
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayMutateFiles,
        run: async () => {
          restored = (await input.host.rewindToCheckpoint({ rootRef, checkpointId })).restored;
        },
      });
      return { restored };
    },
  };
}
