/**
 * 命令与进程：前台命令、后台命令、交互进程，以及取消。
 *
 * 拥有：还在跑的进程表、后台输出缓冲、进程退出时的清场。
 * 不拥有：能不能跑——沙箱档由 `createNodeHost` 每次再核；硬拒绝名单和点名扩权的形状在这里再核一遍。
 *
 * 前台和后台共用同一处起子进程的写法（进程组、环境白名单、输出上界）。
 */

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createPrologueError } from "../../kernel/core/index.js";
import { commandEnv } from "./node-command-env.js";
import {
  normalizeSandboxGrants,
  type BackgroundOutput,
  type CommandReceipt,
  type CommandRequest,
} from "../core/index.js";

/** 命令输出上限。超了截断并标明，不把整份日志塞回内存。按**字节**计。 */
const MAX_OUTPUT_BYTES = 64 * 1024;

function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * 把已解码文本收到 64 KiB 完整字符边界。
 *
 * 非法字节先按标准解码器换成替换符，再按**解码后的 UTF-8 字节**封顶，
 * 避免 0xFF 这类单字节膨胀成三字节替换符后撑破上限。
 */
function capDecodedUtf8(text: string): { text: string; cut: boolean } {
  const encoded = Buffer.from(text, "utf8");
  if (encoded.length <= MAX_OUTPUT_BYTES) {
    return { text, cut: false };
  }
  let end = MAX_OUTPUT_BYTES;
  while (end > 0 && ((encoded[end] as number) & 0xc0) === 0x80) {
    end -= 1;
  }
  return { text: encoded.subarray(0, end).toString("utf8"), cut: true };
}

function createBoundedOutput(): {
  push(chunk: Buffer): void;
  decode(): { text: string; truncated: boolean };
} {
  const parts: Buffer[] = [];
  let stored = 0;
  let truncated = false;
  return {
    push(chunk) {
      if (stored >= MAX_OUTPUT_BYTES) {
        truncated = true;
        return;
      }
      if (stored + chunk.length > MAX_OUTPUT_BYTES) {
        truncated = true;
        const take = MAX_OUTPUT_BYTES - stored;
        if (take > 0) {
          parts.push(chunk.subarray(0, take));
          stored += take;
        }
        return;
      }
      parts.push(chunk);
      stored += chunk.length;
    },
    decode() {
      const bytes = stored === 0 ? Buffer.alloc(0) : Buffer.concat(parts, stored);
      const { text, cut } = capDecodedUtf8(bytes.toString("utf8"));
      return { text, truncated: truncated || cut };
    },
  };
}

/** 在所有姿态下都拒的可执行文件。危险档也关不掉。 */
const NEVER_RUN = ["rm", "rmdir", "mkfs", "dd", "shutdown", "reboot", "sudo", "su", "chown", "chmod"];

/**
 * 硬拒绝：任何一条起进程的路径都先过这里。
 *
 * 前台、后台、交互共用同一个 `spawnFor`，所以判据只写一份。之前这两道
 * 只在 `runCommand` 里，后台和交互直接 `spawn`——同一台 Host 对同一条
 * 危险命令给出两种答案。
 */
function assertRunnable(executable: string): void {
  if (typeof executable !== "string" || executable.trim() === "") {
    throw createPrologueError("COMMAND_DENIED", "A command needs a bare executable name.");
  }
  if (executable.includes("/") || executable.includes("\\")) {
    throw createPrologueError(
      "COMMAND_DENIED",
      "A command must be a bare executable name, not a path.",
    );
  }
  const stem = executable.replace(/\.(?:exe|cmd|bat)$/i, "").toLowerCase();
  if (NEVER_RUN.includes(stem)) {
    // 硬拒绝：危险档也关不掉。
    throw createPrologueError(
      "COMMAND_DENIED",
      `Running "${executable}" is denied in every posture.`,
    );
  }
}

interface Background {
  /** Interactive stdout is retained from this absolute cursor onward. */
  stdoutBase?: number;
  stdout: string;
  stderr: string;
  done: boolean;
  exitCode: number | undefined;
  truncated: boolean;
  cancelled: boolean;
  /** 在等它结束的那些。结束时一次叫醒。 */
  readonly waiters: (() => void)[];
}

/** 一条还在跑的命令。pid 在 spawn 前后都可能为空：取消必须盖住这段临界区。 */
interface RunningCommand {
  pid: number | undefined;
  cancelled: boolean;
  timedOut: boolean;
}

/**
 * Every Host in this process with commands still running. When the process exits — a service stopped without closing
 * its Runtime — their process groups go with it: a command left running in the background must not outlive the
 * process that watches it (there would be no one to read it, stop it, or say how it ended).
 */
const LIVE_PROCESSES = new Set<NodeProcesses>();
let stopsOnExit = false;

/**
 * Signals that end a Node process without running its `exit` listeners. Each one stops the commands only when it is
 * about to kill the process — that is, when nothing else listens for it: then the commands are stopped and the signal
 * is raised again with this listener gone, so the process dies of it exactly as it would have. When the App listens
 * for it too, the App decides what the signal means (a CLI's Ctrl-C may only cancel one step); it ends the process with
 * `process.exit()` or by closing the Runtime, and both of those stop the commands already.
 */
const TERMINATING_SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

function stopAllLive(): void {
  for (const one of LIVE_PROCESSES) one.stopAllNow();
}

function stopOnSignal(signal: (typeof TERMINATING_SIGNALS)[number]): void {
  const onSignal = (): void => {
    if (process.listenerCount(signal) > 1) return;
    stopAllLive();
    process.removeListener(signal, onSignal);
    process.kill(process.pid, signal);
  };
  process.on(signal, onSignal);
}

export class NodeProcesses {
  /**
   * 还在跑的命令：调用方给的 id → 进程组。
   *
   * 记 pid 而不是 `ChildProcess`：要杀的是**整个进程组**，那要的正是
   * 一个数字。pid 尚未填上时也要占着位子，否则派出临界区的取消会漏掉
   * 刚起来的进程。
   */
  private readonly running = new Map<string, RunningCommand>();
  /** 还在后台跑的那些：id → 攒下来的输出和结束状态。 */
  private readonly background = new Map<string, Background>();
  /** 交互进程的 stdin。**开着才写得进去**。 */
  private readonly interactive = new Map<string, { stdin: ChildProcess["stdin"]; stdout: ChildProcess["stdout"] }>();

  constructor(
    private readonly resolve: (rootId: string, relativePath: string) => string,
    /** 已授权的所有根（真实路径）。`PATH` 里指进其中任何一个的项都丢掉：模型写得进每一个。 */
    private readonly roots: () => readonly string[],
  ) {
    LIVE_PROCESSES.add(this);
    if (!stopsOnExit) {
      stopsOnExit = true;
      process.once("exit", stopAllLive);
      for (const signal of TERMINATING_SIGNALS) stopOnSignal(signal);
    }
  }

  /** Stop every process group still running, at once (process exit or a terminating signal: nothing can be awaited). */
  stopAllNow(): void {
    for (const run of this.running.values()) {
      if (run.pid === undefined) continue;
      try { process.kill(-run.pid, "SIGTERM"); } catch { /* already gone */ }
    }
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
    assertRunnable(request.executable);
    const cwd = this.resolve(request.rootRef.id, request.cwd);
    const env = commandEnv(request.envAllowlist, this.roots());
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
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => hooks.onOut(chunk));
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => hooks.onErr(chunk));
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
      cancelled: false,
      waiters: [],
    };
    this.background.set(commandId, held);

    let started: number | undefined;
    try {
      started = this.spawnFor(request, {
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
    } catch (error) {
      // 硬拒绝或起不来：不留一个指向不存在进程的句柄。
      this.background.delete(commandId);
      throw error;
    }
    if (started === undefined) {
      // **起不来就是起不来，句柄不发。** 发一个指向不存在进程的句柄，
      // 调用方会一直等一个永远不来的结束。
      this.background.delete(commandId);
      throw createPrologueError("COMMAND_FAILED", "That executable could not be started.");
    }
    this.running.set(commandId, { pid: started, cancelled: false, timedOut: false });
    return { commandId };
  }

  async readBackground(commandId: string, cursor = 0): Promise<BackgroundOutput> {
    const held = this.background.get(commandId);
    if (held === undefined) {
      throw createPrologueError("COMMAND_FAILED", "There is no background command by that id.");
    }
    if (held.stdoutBase !== undefined) {
      if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > held.stdoutBase + held.stdout.length) {
        throw createPrologueError("COMMAND_FAILED", "That interactive output cursor is invalid.");
      }
      const missed = cursor < held.stdoutBase;
      if (cursor > held.stdoutBase) {
        held.stdout = held.stdout.slice(cursor - held.stdoutBase);
        held.stdoutBase = cursor;
      }
      if (Buffer.byteLength(held.stdout, "utf8") < MAX_OUTPUT_BYTES) this.interactive.get(commandId)?.stdout?.resume();
      return { stdout: held.stdout, stderr: held.stderr, cursor: held.stdoutBase + held.stdout.length,
        done: held.done, exitCode: held.exitCode, truncated: missed || held.truncated };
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
      exitCode: held.cancelled ? undefined : held.exitCode,
      stdout: held.stdout,
      stderr: held.stderr,
      truncated: held.truncated,
      timedOut: false,
      cancelled: held.cancelled,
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
      stdoutBase: 0,
      stdout: "",
      stderr: "",
      done: false,
      exitCode: undefined,
      truncated: false,
      cancelled: false,
      waiters: [],
    };
    let stdin: ChildProcess["stdin"] = null;
    let stdout: ChildProcess["stdout"] = null;
    const pid = this.spawnFor(request, {
      keepStdin: true,
      onChild: (child) => {
        stdin = child.stdin; stdin?.on("error", () => {});
        stdout = child.stdout;
      },
      onOut: (text) => {
        held.stdout += text;
        // At most the water mark plus one pipe chunk is retained. Consumers
        // acknowledge a prefix with their next cursor before we resume the pipe.
        if (Buffer.byteLength(held.stdout, "utf8") >= MAX_OUTPUT_BYTES) stdout?.pause();
      },
      onErr: (text) => {
        const capped = capDecodedUtf8(held.stderr + text);
        held.stderr = capped.text;
        held.truncated ||= capped.cut;
      },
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
    this.interactive.set(sessionId, { stdin, stdout });
    this.running.set(sessionId, { pid, cancelled: false, timedOut: false });
    return { sessionId };
  }

  async writeInteractive(sessionId: string, text: string): Promise<void> {
    const held = this.background.get(sessionId);
    const stdin = this.interactive.get(sessionId)?.stdin;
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
    const heldProc = this.running.get(sessionId);
    if (heldProc?.pid !== undefined) {
      try {
        process.kill(-heldProc.pid, "SIGKILL");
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
    const held = this.running.get(commandId);
    if (held === undefined) {
      return false;
    }
    if (held.cancelled && held.pid === undefined) {
      // 已经掐过、进程也已经不在了。**重复取消无重复动作。**
      return false;
    }
    held.cancelled = true;
    const pid = held.pid;
    held.pid = undefined;
    if (pid !== undefined) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // 组已经没了。
      }
    }
    const background = this.background.get(commandId);
    if (background !== undefined) {
      background.cancelled = true;
    }
    return true;
  }

  async runCommand(request: CommandRequest): Promise<CommandReceipt> {
    assertRunnable(request.executable);
    if (request.grants !== undefined) {
      /*
       * 沙箱内点名多要的，Host 这一道再核一遍形状——绕开 JS 直接打这里的
       * 也一样。这台 Host 报 `sandbox: absent`：它本来就没在挡，所以这里
       * 没有可放开的东西；声明是这一笔被批准的范围，**不是这台已隔离**。
       * 有 OS 隔离的 Host 在这一步按声明放开点名的那几处、其余照旧。
       */
      normalizeSandboxGrants(request.grants);
    }
    const cwd = this.resolve(request.rootRef.id, request.cwd);
    const env = commandEnv(request.envAllowlist, this.roots());

    const commandId = request.commandId;
    const entry: RunningCommand = { pid: undefined, cancelled: false, timedOut: false };
    if (commandId !== undefined) {
      const existing = this.running.get(commandId);
      if (existing?.cancelled === true) {
        // 派出前就已经被掐：零启动。
        return {
          exitCode: undefined,
          stdout: "",
          stderr: "",
          truncated: false,
          timedOut: false,
          cancelled: true,
        };
      }
      // **先占位子再 spawn**：取消盖得住「进程刚起来、id 还没登记」那一瞬。
      this.running.set(commandId, entry);
    }

    return new Promise<CommandReceipt>((resolve, reject) => {
      let settled = false;
      let childExited = false;
      let exitCode: number | undefined;
      let killWaitStarted = 0;
      const stdout = createBoundedOutput();
      const stderr = createBoundedOutput();

      const finish = (receipt: Omit<CommandReceipt, "stdout" | "stderr" | "truncated">): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        clearInterval(poll);
        if (commandId !== undefined) {
          this.running.delete(commandId);
        }
        const out = stdout.decode();
        const err = stderr.decode();
        resolve({
          ...receipt,
          stdout: out.text,
          stderr: err.text,
          truncated: out.truncated || err.truncated,
        });
      };

      // 不经 shell：argv 直接交给内核，没有字符串再被解释一次的机会。
      const child = (() => {
        try {
          return spawn(request.executable, [...request.argv], {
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
        } catch {
          // `spawn` 同步抛错（argv 或可执行名里带 NUL，`prepareCommand` 不拦）：和后台的 `spawnFor` 一样，算起不来。
          return undefined;
        }
      })();
      const pid = child?.pid;
      if (child === undefined || pid === undefined) {
        /*
         * **起不来就是起不来**（不在 PATH 上、没有执行权限、`spawn` 当场抛错）：和后台、交互、Tauri Host 一样报
         * `COMMAND_FAILED`，不交回执。一张没有退出码的回执，和「一个信号结束了它」分不开。`error` 随后照样会来：
         * 接住它，免得成了没人接的错误。
         */
        child?.on("error", () => undefined);
        if (commandId !== undefined) {
          this.running.delete(commandId);
        }
        reject(createPrologueError("COMMAND_FAILED", "That executable could not be started."));
        return;
      }
      entry.pid = pid;
      const pgid = pid;

      /** 杀整棵树：负 pid 指的是整个进程组。 */
      const killTree = (): void => {
        try {
          process.kill(-pgid, "SIGKILL");
        } catch {
          // 组已经没了（自己退干净了）。**不是错误。**
        }
      };

      if (entry.cancelled) {
        killTree();
      }

      child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
      child.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk));

      const consider = (): void => {
        if (settled) {
          return;
        }
        const cancelled = entry.cancelled;
        const timedOut = entry.timedOut && !cancelled;
        if (cancelled || timedOut) {
          if (killWaitStarted === 0) {
            killWaitStarted = Date.now();
          }
          if (!groupAlive(pgid) || Date.now() - killWaitStarted > 2_000) {
            finish({
              exitCode: undefined,
              timedOut,
              cancelled,
            });
          }
          return;
        }
        // 直系进程退了不算完：继承了管道的子孙可能还在写。组空了才收口。
        if (childExited && !groupAlive(pgid)) {
          finish({
            exitCode,
            timedOut: false,
            cancelled: false,
          });
        }
      };

      const timer = setTimeout(() => {
        if (settled || entry.cancelled) {
          return;
        }
        entry.timedOut = true;
        killTree();
        consider();
      }, Math.max(request.timeoutMs, 1));
      timer.unref?.();

      const poll = setInterval(consider, 15);
      poll.unref?.();

      child.on("error", () => {
        childExited = true;
        consider();
      });
      child.on("close", (code) => {
        childExited = true;
        exitCode = code ?? undefined;
        consider();
      });
    });
  }
}
