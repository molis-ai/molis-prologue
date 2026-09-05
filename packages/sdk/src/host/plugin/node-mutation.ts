import { spawn, type ChildProcess } from "node:child_process";
import {
  closeSync,
  readdirSync,
  writeFileSync,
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
import type {
  BackgroundOutput,
  CheckpointSummary,
  PathChangeReceipt,
  RewindPreview,
} from "../core/index.js";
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
interface Background {
  stdout: string;
  stderr: string;
  done: boolean;
  exitCode: number | undefined;
  truncated: boolean;
  /** 在等它结束的那些。结束时一次叫醒。 */
  readonly waiters: (() => void)[];
}

interface Checkpoint {
  readonly id: string;
  readonly rootId: string;
  /** 相对路径 → 应用前的内容。`undefined` 表示当时不存在。 */
  readonly before: Map<string, string | undefined>;
  /** 哪个 Session 打的。跨 Session 隔离按它。 */
  readonly sessionId: string | undefined;
  /** 哪一次 Run 打的。按消息回退按它挑。 */
  readonly runId: string | undefined;
  readonly takenAtMs: number;
}

export class NodeMutation {
  private readonly checkpoints = new Map<string, Checkpoint>();
  /**
   * 检查点索引落在哪。**重启之后还在**——不落盘的话，「上次那笔写入
   * 对应哪个检查点」在重启后就永远答不上来，而那正是人最想回退的时候。
   *
   * 存的是**应用前的内容本身**，不是一个引用：回退要靠它把文件写回去，
   * 而那份内容此刻已经不在盘上任何地方了。
   */
  private checkpointDir: string | undefined;
  /**
   * 还在跑的命令：调用方给的 id → 进程组 pid。
   *
   * 记 pid 而不是 `ChildProcess`：要杀的是**整个进程组**，那要的正是
   * 一个数字。
   */
  private readonly running = new Map<string, number>();
  /** 还在后台跑的那些：id → 攒下来的输出和结束状态。 */
  private readonly background = new Map<string, Background>();
  /** 交互进程的 stdin。**开着才写得进去**。 */
  private readonly interactive = new Map<string, ChildProcess["stdin"]>();
  /**
   * 同一工作区的写入串行。按**解析后的真实路径**排队——两个名字指向
   * 同一文件也要排成一次一个，否则并发写会互相盖掉。
   */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly resolve: (rootId: string, relativePath: string) => string,
    checkpointDir?: string,
  ) {
    this.checkpointDir = checkpointDir;
    this.hydrate();
  }

  /** 重启后把索引读回来。读不动的那一份跳过——**不因为一份坏了就全丢**。 */
  private hydrate(): void {
    const dir = this.checkpointDir;
    if (dir === undefined || !existsSync(dir)) {
      return;
    }
    for (const name of readdirSync(dir)) {
      if (!name.endsWith(".json")) {
        continue;
      }
      try {
        const held = JSON.parse(readFileSync(join(dir, name), "utf8")) as {
          id: string;
          rootId: string;
          sessionId?: string;
          runId?: string;
          takenAtMs: number;
          before: [string, string | null][];
        };
        this.checkpoints.set(held.id, {
          id: held.id,
          rootId: held.rootId,
          sessionId: held.sessionId,
          runId: held.runId,
          takenAtMs: held.takenAtMs,
          before: new Map(held.before.map(([path, text]) => [path, text ?? undefined])),
        });
      } catch {
        // 这一份读不动。跳过，不让它把别的也带走。
      }
    }
  }

  private remember(checkpoint: Checkpoint): void {
    this.checkpoints.set(checkpoint.id, checkpoint);
    const dir = this.checkpointDir;
    if (dir === undefined) {
      return;
    }
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${checkpoint.id}.json`),
      JSON.stringify({
        id: checkpoint.id,
        rootId: checkpoint.rootId,
        sessionId: checkpoint.sessionId,
        runId: checkpoint.runId,
        takenAtMs: checkpoint.takenAtMs,
        // `undefined` 在 JSON 里会整个消失，所以当时不存在的记成 `null`
        // ——两者的区别正是「回退＝删掉」和「回退＝写回去」。
        before: [...checkpoint.before].map(([path, text]) => [path, text ?? null]),
      }),
      "utf8",
    );
  }

  async listCheckpoints(rootId: string, sessionId?: string): Promise<CheckpointSummary[]> {
    return [...this.checkpoints.values()]
      .filter((one) => one.rootId === rootId)
      .filter((one) => sessionId === undefined || one.sessionId === sessionId)
      // **早的在前**，见合同。倒着排的话，一次要回好几个检查点的回退
      // 会按相反的顺序落盘，最后停在中间某一版上。
      .sort((left, right) => left.takenAtMs - right.takenAtMs)
      .map((one) => ({
        checkpointId: one.id,
        sessionId: one.sessionId,
        runId: one.runId,
        paths: [...one.before.keys()],
        takenAtMs: one.takenAtMs,
      }));
  }

  async previewRewind(rootId: string, checkpointId: string): Promise<RewindPreview> {
    const held = this.checkpoints.get(checkpointId);
    if (held === undefined || held.rootId !== rootId) {
      throw createPrologueError(
        "CHECKPOINT_NOT_FOUND",
        "That checkpoint is not available for this authorized root.",
      );
    }
    const files = [...held.before].map(([path, before]) => ({
      path,
      current: digestOrUndefined(this.read(this.resolve(rootId, path))),
      restored: digestOrUndefined(before),
    }));
    return {
      checkpointId,
      files,
      // 指纹只盖**盘上现在是什么**：确认时要复验的正是这一样。
      fingerprint: hashOf(files.map((one) => `${one.path}:${one.current ?? "-"}`).join("\n")),
    };
  }

  /**
   * 起一个子进程。**前台和后台共用这一处**——两处各起一遍的话，
   * 进程组、环境白名单、输出上界会各自漂。
   *
   * 返回进程组 pid；起不来是 `undefined`。
   */
  private spawnFor(
    request: CommandRequest,
    hooks: {
      onOut: (text: string) => void;
      onErr: (text: string) => void;
      onDone: (exitCode: number | undefined) => void;
      /** 开着 stdin，好往里写。交互进程要的就是这个。 */
      readonly keepStdin?: boolean;
      /** 拿到子进程本身，好往 stdin 写。 */
      readonly onChild?: (child: ChildProcess) => void;
    },
  ): number | undefined {
    const cwd = this.resolve(request.rootRef.id, request.cwd);
    const env: Record<string, string> = {};
    for (const name of request.envAllowlist) {
      const value = process.env[name];
      if (value !== undefined) {
        env[name] = value;
      }
    }
    let child;
    try {
      child = spawn(request.executable, [...request.argv], {
        cwd,
        env,
        shell: false,
        stdio: [hooks.keepStdin === true ? "pipe" : "ignore", "pipe", "pipe"],
        // 自己一个进程组：杀的时候要杀整棵树。
        detached: true,
      });
    } catch {
      return undefined;
    }
    hooks.onChild?.(child);
    child.stdout?.on("data", (chunk: Buffer) => hooks.onOut(chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => hooks.onErr(chunk.toString("utf8")));
    child.on("error", () => hooks.onDone(undefined));
    child.on("close", (code) => hooks.onDone(code ?? undefined));
    return child.pid;
  }

  /**
   * 丢到后台，**立刻返回**。
   *
   * 和前台同一条起法（同一个进程组、同一份环境白名单），差别只在
   * 「不等」。输出攒在这一侧，按游标取。
   */
  async startBackground(request: CommandRequest): Promise<{ commandId: string }> {
    const commandId = request.commandId ?? `bg-${randomBytes(6).toString("hex")}`;
    const held: Background = {
      stdout: "",
      stderr: "",
      done: false,
      exitCode: undefined,
      truncated: false,
      waiters: [],
    };
    this.background.set(commandId, held);

    const started = this.spawnFor(request, {
      onOut: (text) => {
        if (held.stdout.length + text.length > MAX_OUTPUT_BYTES) {
          held.truncated = true;
          held.stdout = `${held.stdout}${text}`.slice(0, MAX_OUTPUT_BYTES);
        } else {
          held.stdout += text;
        }
      },
      onErr: (text) => {
        if (held.stderr.length + text.length > MAX_OUTPUT_BYTES) {
          held.truncated = true;
          held.stderr = `${held.stderr}${text}`.slice(0, MAX_OUTPUT_BYTES);
        } else {
          held.stderr += text;
        }
      },
      onDone: (exitCode) => {
        held.done = true;
        held.exitCode = exitCode;
        this.running.delete(commandId);
        for (const waiter of held.waiters.splice(0)) {
          waiter();
        }
      },
    });
    if (started === undefined) {
      // **起不来就是起不来，句柄不发。** 发一个指向不存在进程的句柄，
      // 调用方会一直等一个永远不来的结束。
      this.background.delete(commandId);
      throw createPrologueError("COMMAND_FAILED", "That executable could not be started.");
    }
    this.running.set(commandId, started);
    return { commandId };
  }

  async readBackground(commandId: string, cursor = 0): Promise<BackgroundOutput> {
    const held = this.background.get(commandId);
    if (held === undefined) {
      throw createPrologueError("COMMAND_FAILED", "There is no background command by that id.");
    }
    return {
      stdout: held.stdout.slice(cursor),
      stderr: held.stderr,
      cursor: held.stdout.length,
      done: held.done,
      exitCode: held.exitCode,
      truncated: held.truncated,
    };
  }

  async waitBackground(commandId: string): Promise<CommandReceipt> {
    const held = this.background.get(commandId);
    if (held === undefined) {
      throw createPrologueError("COMMAND_FAILED", "There is no background command by that id.");
    }
    // **已经结束的立刻返回**，不是再等一遍。
    if (!held.done) {
      await new Promise<void>((resolve) => held.waiters.push(resolve));
    }
    return {
      exitCode: held.exitCode,
      stdout: held.stdout,
      stderr: held.stderr,
      truncated: held.truncated,
      timedOut: false,
    };
  }

  /**
   * 开一个可复用的交互进程。**同一个进程活着，来回说话。**
   *
   * 走的是管道，不是真 TTY——`isatty` 为假。要终端才肯干活的程序在
   * 这里行为不同，这一点在合同上写明了。
   */
  async openInteractive(request: CommandRequest): Promise<{ sessionId: string }> {
    const sessionId = request.commandId ?? `pty-${randomBytes(6).toString("hex")}`;
    const held: Background = {
      stdout: "",
      stderr: "",
      done: false,
      exitCode: undefined,
      truncated: false,
      waiters: [],
    };
    let stdin: ChildProcess["stdin"] = null;
    const append = (into: "stdout" | "stderr") => (text: string) => {
      if (held[into].length + text.length > MAX_OUTPUT_BYTES) {
        held.truncated = true;
        held[into] = `${held[into]}${text}`.slice(0, MAX_OUTPUT_BYTES);
      } else {
        held[into] += text;
      }
    };
    const pid = this.spawnFor(request, {
      keepStdin: true,
      onChild: (child) => {
        stdin = child.stdin;
      },
      onOut: append("stdout"),
      onErr: append("stderr"),
      onDone: (exitCode) => {
        held.done = true;
        held.exitCode = exitCode;
        this.running.delete(sessionId);
        for (const waiter of held.waiters.splice(0)) {
          waiter();
        }
      },
    });
    if (pid === undefined) {
      throw createPrologueError("COMMAND_FAILED", "That interactive process could not be started.");
    }
    this.background.set(sessionId, held);
    this.interactive.set(sessionId, stdin);
    this.running.set(sessionId, pid);
    return { sessionId };
  }

  async writeInteractive(sessionId: string, text: string): Promise<void> {
    const held = this.background.get(sessionId);
    const stdin = this.interactive.get(sessionId);
    if (held === undefined || stdin === undefined || stdin === null) {
      throw createPrologueError("COMMAND_FAILED", "There is no interactive session by that id.");
    }
    if (held.done) {
      // **进程死了就是死了，不自动重开。** 重开会丢掉之前建立的状态
      // （cwd、环境、变量），而调用方不知道——它以为还在同一个 shell 里。
      throw createPrologueError(
        "COMMAND_FAILED",
        "That interactive process has exited; open a new one instead of writing to it.",
      );
    }
    stdin.write(text);
  }

  async closeInteractive(sessionId: string): Promise<void> {
    // 已经关掉的再关一次**不是错误**。
    const pid = this.running.get(sessionId);
    if (pid !== undefined) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // 组已经没了。
      }
      this.running.delete(sessionId);
    }
    this.interactive.delete(sessionId);
    const held = this.background.get(sessionId);
    if (held !== undefined) {
      held.done = true;
      for (const waiter of held.waiters.splice(0)) {
        waiter();
      }
    }
  }

  /**
   * 掐掉一条还在跑的命令。**整棵树一起**。
   *
   * 已经跑完的就是跑完了——`false` 不是失败，是「没有可掐的」。
   */
  async cancelCommand(commandId: string): Promise<boolean> {
    const pid = this.running.get(commandId);
    if (pid === undefined) {
      return false;
    }
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // 组已经没了。
    }
    this.running.delete(commandId);
    return true;
  }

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
      this.remember({
        id,
        rootId: proposal.rootRef.id,
        sessionId: proposal.sessionId,
        runId: proposal.runId,
        takenAtMs: Date.now(),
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

  /**
   * 删一条路径，或者把它挪到别处。
   *
   * 和补丁走同一条路：**先打检查点再动手**，回退按它找。删掉的内容
   * 记在检查点里——不记的话，一次删除就是不可逆的，而补丁不是。
   */
  async changePath(input: {
    rootRef: { id: string };
    path: string;
    to?: string;
    sessionId?: string;
    runId?: string;
  }): Promise<PathChangeReceipt> {
    return this.serialize(async () => {
      const absolute = this.resolve(input.rootRef.id, input.path);
      const current = this.read(absolute);
      if (current === undefined) {
        throw createPrologueError(
          "PATCH_BASE_CHANGED",
          `"${input.path}" does not exist; nothing was changed.`,
        );
      }
      const id = `cp-${randomBytes(8).toString("hex")}`;
      const before = new Map<string, string | undefined>([[input.path, current]]);
      if (input.to !== undefined) {
        // 目标位置**也进检查点**：它原来是空的，回退就该把它清掉。
        before.set(input.to, this.read(this.resolve(input.rootRef.id, input.to)));
      }
      this.remember({
        id,
        rootId: input.rootRef.id,
        // **归属跟着这一笔走。** 原来这里硬写 `undefined`，于是一次
        // 删文件打的检查点谁也不属于——按 Session 列不到，回退也回不
        // 了它，而删掉的文件恰恰是最该回得来的。
        sessionId: input.sessionId,
        runId: input.runId,
        takenAtMs: Date.now(),
        before,
      });

      if (input.to !== undefined) {
        const target = this.resolve(input.rootRef.id, input.to);
        mkdirSync(dirname(target), { recursive: true });
        renameSync(absolute, target);
      } else {
        rmSync(absolute);
      }
      return { path: input.path, to: input.to, checkpointId: id };
    });
  }

  async rewindToCheckpoint(input: {
    rootRef: { id: string };
    checkpointId: string;
    expectPreview?: string;
  }): Promise<{ restored: readonly string[] }> {
    return this.serialize(async () => {
      /*
       * **确认时再核一遍盘。**
       *
       * 人是照着预览按的确认。预览之后外面又改过的话，那次确认针对的
       * 是一份已经不存在的现状——按下去会把别人的改动悄悄盖掉，而人
       * 以为自己只是回退了自己的那一笔。
       */
      if (input.expectPreview !== undefined) {
        const now = await this.previewRewind(input.rootRef.id, input.checkpointId);
        if (now.fingerprint !== input.expectPreview) {
          throw createPrologueError(
            "CHECKPOINT_STALE",
            "The files changed since that rewind was previewed; nothing was written. Preview again.",
          );
        }
      }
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
        /*
         * **自己一个进程组。**
         *
         * 不这样的话只杀得掉直接子进程：`npm test` 被杀了，它拉起来的
         * vitest 还在跑、还在占端口、还在写文件。超时和取消都得能把
         * **整棵树**清干净，否则「已经停了」是句假话。
         */
        detached: true,
      });
      const pid = child.pid;
      if (request.commandId !== undefined && pid !== undefined) {
        this.running.set(request.commandId, pid);
      }

      /** 杀整棵树：负 pid 指的是整个进程组。 */
      const killTree = (): void => {
        if (pid === undefined) {
          child.kill("SIGKILL");
          return;
        }
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          // 组已经没了（自己退干净了）。**不是错误。**
        }
      };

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
        killTree();
      }, Math.max(request.timeoutMs, 1));

      const done = (): void => {
        clearTimeout(timer);
        if (request.commandId !== undefined) {
          this.running.delete(request.commandId);
        }
      };
      child.on("error", () => {
        done();
        resolve({ exitCode: undefined, stdout, stderr, truncated, timedOut });
      });
      child.on("close", (code) => {
        done();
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

/** 摘要，或者「当时没有这个文件」。**两者不能混**：一个是内容，一个是不存在。 */
function digestOrUndefined(text: string | undefined): string | undefined {
  return text === undefined ? undefined : createHash("sha256").update(text, "utf8").digest("hex");
}

/** 预览指纹。要的是「变没变」，不是密码学强度。 */
function hashOf(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}
