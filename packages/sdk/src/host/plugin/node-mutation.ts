import { spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createPrologueError } from "../../kernel/core/index.js";
import type { CommandReceipt, CommandRequest, PatchProposal, PatchReceipt } from "../core/index.js";

/** 命令输出上限。超了截断并标明，不把整份日志塞回内存。 */
const MAX_OUTPUT_BYTES = 64 * 1024;

/** 在所有姿态下都拒的可执行文件。危险档也关不掉。 */
const NEVER_RUN = ["rm", "rmdir", "mkfs", "dd", "shutdown", "reboot", "sudo", "su", "chown", "chmod"];

/**
 * 一份检查点。**只记路径和原文**，不整树拷贝——
 * 只有被这次补丁碰过的文件才需要能回退。
 */
interface Checkpoint {
  readonly id: string;
  readonly rootId: string;
  /** 相对路径 → 应用前的内容。`undefined` 表示当时不存在。 */
  readonly before: Map<string, string | undefined>;
}

export class NodeMutation {
  private readonly checkpoints = new Map<string, Checkpoint>();
  /**
   * 同一工作区的写入串行。按**解析后的真实路径**排队——两个名字指向
   * 同一文件也要排成一次一个，否则并发写会互相盖掉。
   */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly resolve: (rootId: string, relativePath: string) => string) {}

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    // 队列本身不因为某一次失败而断掉。
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private read(absolute: string): string | undefined {
    return existsSync(absolute) ? readFileSync(absolute, "utf8") : undefined;
  }

  /** 临时文件 + fsync + 原子改名。写一半不会让原文变坏。 */
  private write(absolute: string, text: string): number {
    mkdirSync(dirname(absolute), { recursive: true });
    const temp = `${absolute}.${randomBytes(6).toString("hex")}.tmp`;
    const bytes = Buffer.from(text, "utf8");
    try {
      const handle = openSync(temp, "wx", 0o600);
      try {
        writeSync(handle, bytes);
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
      renameSync(temp, absolute);
      return bytes.byteLength;
    } catch (error) {
      try {
        rmSync(temp, { force: true });
      } catch {
        // 清不掉临时文件不改变「这次没写成」这个事实。
      }
      throw createPrologueError("PATCH_APPLY_FAILED", "The patch could not be written to disk.");
    }
  }

  async applyPatch(proposal: PatchProposal): Promise<PatchReceipt> {
    return this.serialize(async () => {
      const absolute = this.resolve(proposal.rootRef.id, proposal.path);
      const current = this.read(absolute);
      const expected = proposal.baseText === "" ? undefined : proposal.baseText;

      // Host 在写之前重新核对基础内容。不一致就冲突——**不覆盖**。
      // 这一刻的磁盘才是真值，准备时读到的只是当时的样子。
      if (current !== expected) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          current === undefined
            ? "That file no longer exists; the patch was not applied."
            : "That file changed after the patch was prepared; the patch was not applied.",
        );
      }

      // 先打检查点再写。回执要能指到它。
      const id = `cp-${randomBytes(8).toString("hex")}`;
      this.checkpoints.set(id, {
        id,
        rootId: proposal.rootRef.id,
        before: new Map([[proposal.path, current]]),
      });

      const byteLength = this.write(absolute, proposal.nextText);
      return {
        path: proposal.path,
        byteLength,
        checkpointId: id,
        // 摘要按**刚写下去的那些字节**算，和读取侧同一个算法。
        digest: createHash("sha256").update(proposal.nextText, "utf8").digest("hex"),
      };
    });
  }

  async rewindToCheckpoint(input: { rootRef: { id: string }; checkpointId: string }): Promise<{
    restored: readonly string[];
  }> {
    return this.serialize(async () => {
      const held = this.checkpoints.get(input.checkpointId);
      if (held === undefined || held.rootId !== input.rootRef.id) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this authorized root.",
        );
      }
      const restored: string[] = [];
      for (const [path, before] of held.before) {
        const absolute = this.resolve(held.rootId, path);
        if (before === undefined) {
          // 当时不存在，回退就是删掉。
          rmSync(absolute, { force: true });
        } else {
          this.write(absolute, before);
        }
        restored.push(path);
      }
      return { restored };
    });
  }

  async runCommand(request: CommandRequest): Promise<CommandReceipt> {
    if (request.executable.includes("/") || request.executable.includes("\\")) {
      throw createPrologueError(
        "COMMAND_DENIED",
        "A command must be a bare executable name, not a path.",
      );
    }
    if (NEVER_RUN.includes(request.executable)) {
      // 硬拒绝：危险档也关不掉。
      throw createPrologueError(
        "COMMAND_DENIED",
        `Running "${request.executable}" is denied in every posture.`,
      );
    }
    const cwd = this.resolve(request.rootRef.id, request.cwd);

    // 环境变量白名单。名单之外一律不给——继承整个 env 等于把
    // 密钥和路径全交出去。
    const env: Record<string, string> = {};
    for (const name of request.envAllowlist) {
      const value = process.env[name];
      if (value !== undefined) {
        env[name] = value;
      }
    }

    return new Promise<CommandReceipt>((resolve) => {
      // 不经 shell：argv 直接交给内核，没有字符串再被解释一次的机会。
      const child = spawn(request.executable, [...request.argv], {
        cwd,
        env,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      let truncated = false;
      let timedOut = false;

      const collect = (into: "out" | "err") => (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        if (into === "out") {
          if (stdout.length + text.length > MAX_OUTPUT_BYTES) {
            truncated = true;
            stdout = `${stdout}${text}`.slice(0, MAX_OUTPUT_BYTES);
          } else {
            stdout += text;
          }
        } else if (stderr.length + text.length > MAX_OUTPUT_BYTES) {
          truncated = true;
          stderr = `${stderr}${text}`.slice(0, MAX_OUTPUT_BYTES);
        } else {
          stderr += text;
        }
      };
      child.stdout.on("data", collect("out"));
      child.stderr.on("data", collect("err"));

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, Math.max(request.timeoutMs, 1));

      child.on("error", () => {
        clearTimeout(timer);
        resolve({ exitCode: undefined, stdout, stderr, truncated, timedOut });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        // 超时和「跑完了但失败」是两件事，回执分得开。
        resolve({
          exitCode: timedOut ? undefined : (code ?? undefined),
          stdout,
          stderr,
          truncated,
          timedOut,
        });
      });
    });
  }
}
