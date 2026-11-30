/**
 * 命令与进程：前台命令、后台命令、交互进程，以及取消。
 *
 * 拥有：还在跑的进程表、后台输出缓冲、进程退出时的清场。
 * 不拥有：能不能跑——沙箱档由 `createNodeHost` 每次再核；硬拒绝名单和点名扩权的形状在这里再核一遍。
 *
 * 前台和后台共用同一处起子进程的写法（进程组、环境白名单、输出上界）。
 */

import { spawn, type ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { armBoundedTimeout, createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { commandEnv } from "./node-command-env.js";
import {
  normalizeSandboxGrants,
  type BackgroundOutput,
  type CommandReceipt,
  type CommandRequest,
} from "../core/index.js";

/** 命令输出上限。超了截断并标明，不把整份日志塞回内存。按**字节**计。 */
const MAX_OUTPUT_BYTES = 64 * 1024;

/** 直系进程退出后，等它留下的子孙放开管道的宽限。是收口的步子，不是业务上限。 */
const EXIT_GRACE_MS = 1_000;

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

/** 留头留尾时中间那行「丢了多少字节」的说明占的位子。 */
const OMISSION_ROOM = 64;

/** 去掉末尾不完整的那个 UTF-8 字符后的长度。 */
function completeEnd(bytes: Buffer): number {
  for (let index = bytes.length - 1; index >= Math.max(0, bytes.length - 4); index -= 1) {
    const lead = bytes[index] as number;
    if ((lead & 0xc0) === 0x80) continue;
    const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
    return index + need <= bytes.length ? bytes.length : index;
  }
  return bytes.length;
}

/**
 * 前台命令的输出：**留头也留尾**（`D-20` / `T-05`）。
 *
 * 构建和测试的错误多半在最后几行；原来只留前 64 KiB，超长时恰好把要看的那段丢了。现在前一半
 * 留开头、后一半留最近的输出，中间丢掉的字节数写进正文，两头都切在完整字符上。
 */
function createBoundedOutput(): {
  push(chunk: Buffer): void;
  decode(): { text: string; truncated: boolean };
} {
  // 两半各一份，中间那行说明的位子先留出来：整份仍不过上限。
  const half = (MAX_OUTPUT_BYTES - OMISSION_ROOM) / 2;
  const head: Buffer[] = [];
  let headBytes = 0;
  const tail: Buffer[] = [];
  let tailBytes = 0;
  let omitted = 0;
  return {
    push(chunk) {
      let rest = chunk;
      if (headBytes < half) {
        const take = Math.min(half - headBytes, rest.length);
        head.push(rest.subarray(0, take));
        headBytes += take;
        rest = rest.subarray(take);
      }
      if (rest.length === 0) return;
      tail.push(rest);
      tailBytes += rest.length;
      while (tailBytes > half) {
        const first = tail[0] as Buffer;
        const cut = Math.min(first.length, tailBytes - half);
        omitted += cut;
        tailBytes -= cut;
        if (cut === first.length) tail.shift();
        else tail[0] = first.subarray(cut);
      }
    },
    decode() {
      const front = Buffer.concat(head, headBytes);
      const back = Buffer.concat(tail, tailBytes);
      if (omitted === 0) {
        const { text, cut } = capDecodedUtf8(Buffer.concat([front, back]).toString("utf8"));
        return { text, truncated: cut };
      }
      // 头切在字符开头之前，尾从下一个字符开头起：中间那半个字符算进丢掉的字节。
      const frontEnd = completeEnd(front);
      let backStart = 0;
      while (backStart < back.length && ((back[backStart] as number) & 0xc0) === 0x80) backStart += 1;
      const dropped = omitted + (front.length - frontEnd) + backStart;
      return {
        text: `${front.subarray(0, frontEnd).toString("utf8")}\n…[${String(dropped)} bytes of output omitted]…\n${back.subarray(backStart).toString("utf8")}`,
        truncated: true,
      };
    },
  };
}

/** 在所有姿态下都拒的可执行文件。危险档也关不掉。 */
const NEVER_RUN = ["mkfs", "dd", "shutdown", "reboot", "sudo", "su", "chown"];

/**
 * 只动**授权根里**的路径才放行的那几个（`D-20`）：每一个路径操作数都得落在根里、不是根本身、
 * 不碰受保护的元数据。越界删照旧拒——这是工作区里的 `rm`，不是整台机器的。
 */
const ROOT_BOUND = ["rm", "rmdir", "chmod"];

/** `chmod` 的模式写法（`755`、`u+x`、`go-w,a+r`）。绝对路径和 `..` 永远对不上它。 */
const CHMOD_MODE = /^(?:[0-7]{1,4}|[ugoa]*(?:[-+=][rwxXstugo]*)+(?:,[ugoa]*(?:[-+=][rwxXstugo]*)+)*)$/;

const stemOf = (executable: string): string => executable.replace(/\.(?:exe|cmd|bat)$/i, "").toLowerCase();

/**
 * 硬拒绝：任何一条起进程的路径都先过这里。
 *
 * 前台、后台、交互共用同一个 `commandTarget`，所以判据只写一份。之前这两道
 * 只在 `runCommand` 里，后台和交互直接 `spawn`——同一台 Host 对同一条
 * 危险命令给出两种答案。
 */
function assertRunnable(executable: string): void {
  if (typeof executable !== "string" || executable.trim() === "") {
    throw createPrologueError("COMMAND_DENIED", "A command needs a bare executable name.");
  }
  if (executable.includes("\\") || executable.startsWith("/")) {
    throw createPrologueError(
      "COMMAND_DENIED",
      "A command is a bare executable name, or a script path relative to its working directory inside the authorized root.",
    );
  }
  // 按文件名认：`./tools/sudo` 和 `sudo` 是同一个东西。
  if (NEVER_RUN.includes(stemOf(basename(executable)))) {
    // 硬拒绝：危险档也关不掉。
    throw createPrologueError(
      "COMMAND_DENIED",
      `Running "${executable}" is denied in every posture.`,
    );
  }
}

/**
 * 路径操作数：跳过开关，`--` 之后都算操作数。
 *
 * `chmod` 照 GNU 的读法找模式：第一个长得像模式的（含 `-w`、`+x`、`=r` 这种以符号开头的）才是模式，
 * 其后再像模式的一律当路径核——`chmod -w u+x` 里 `u+x` 是文件。`--reference=…` 给了就没有模式。
 * 拿不准的都当路径核：多核一个无害，漏核一个就越界了。
 */
function pathOperands(stem: string, argv: readonly string[]): string[] {
  const operands: string[] = [];
  let flags = true;
  let modeSeen = stem !== "chmod" || argv.some((arg) => arg.startsWith("--reference"));
  for (const arg of argv) {
    if (flags && arg === "--") {
      flags = false;
      continue;
    }
    if (!modeSeen && CHMOD_MODE.test(arg)) {
      modeSeen = true;
      continue;
    }
    if (flags && arg.startsWith("-") && arg !== "-" && !CHMOD_MODE.test(arg)) continue;
    operands.push(arg);
  }
  return operands;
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
  /** 交互进程：调用方已经关掉它了。 */
  closed?: boolean;
  /** 交互进程：已经有一次读交出了 `done`。 */
  doneSeen?: boolean;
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
    /** 写侧的根内解析（`cwd`、`rm` 的操作数）：越根、受保护元数据都在这里拒。 */
    private readonly resolve: (rootId: string, relativePath: string) => string,
    /** 读侧的根内解析：本地脚本（`./scripts/test.sh`、`node_modules/.bin/tsc`）按它找、必须已存在。 */
    private readonly resolveScript: (rootId: string, relativePath: string) => string,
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
   * 这一笔真正要起的东西：可执行文件和工作目录。**三条起进程的路径共用这一处**。
   *
   * 本地脚本按工作目录在根里解析成真实路径再起（指到根外的符号链接在这里就拒）；
   * `rm` / `rmdir` / `chmod` 的每一个路径操作数都得落在根里（`D-20`）。
   */
  private commandTarget(request: CommandRequest): { executable: string; cwd: string } {
    assertRunnable(request.executable);
    const cwd = this.resolve(request.rootRef.id, request.cwd);
    const root = this.resolve(request.rootRef.id, ".");
    // 操作数按**真实的**工作目录解析：工作目录里有一段是链回根（或更浅处）的符号链接时，
    // 字面上的 `..` 和内核走的 `..` 不是同一个地方。
    let here: string;
    try {
      here = realpathSync(cwd);
    } catch {
      throw createPrologueError("ROOT_NOT_FOUND", "The working directory does not exist.");
    }
    const insideRoot = (path: string): string => {
      /*
       * **带 `..` 段的一律拒。** 字面上消掉 `..` 和内核走的不是一回事：`shared` 是链到根外的符号链接时，
       * `shared/../important` 字面上是根里的 `important`，内核却先跟链接再退一级，删到根外去。
       */
      if (path.split(/[\\/]/).includes("..")) {
        throw createPrologueError("ROOT_PATH_DENIED", "A path with a \"..\" segment is not accepted here.");
      }
      const rel = relative(root, resolve(here, path));
      if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
      return rel.split(sep).join("/");
    };
    let executable = request.executable;
    if (executable.includes("/")) {
      executable = this.resolveScript(request.rootRef.id, insideRoot(executable));
    }
    const stem = stemOf(basename(executable));
    // 解析出来的真实文件也按名字认一遍：`./x` 链到根里的 `sudo` 一样拒。
    if (NEVER_RUN.includes(stem)) {
      throw createPrologueError("COMMAND_DENIED", `Running "${request.executable}" is denied in every posture.`);
    }
    if (ROOT_BOUND.includes(stem)) {
      for (const operand of pathOperands(stem, request.argv)) {
        try {
          this.resolve(request.rootRef.id, insideRoot(operand));
        } catch (error) {
          throw createPrologueError(
            "COMMAND_DENIED",
            `"${request.executable}" may only touch paths inside the authorized root, other than the root itself (${isPrologueError(error) ? error.code : "unresolvable path"}).`,
          );
        }
      }
    }
    return { executable, cwd };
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
    const { executable, cwd } = this.commandTarget(request);
    const env = commandEnv(request.envAllowlist);
    let child;
    try {
      child = spawn(executable, [...request.argv], {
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
      const slice = { stdout: held.stdout, stderr: held.stderr, cursor: held.stdoutBase + held.stdout.length,
        done: held.done, exitCode: held.exitCode, truncated: missed || held.truncated };
      /*
       * **关掉之后交出 `done` 的这一次读就是最后一次**（`HP-23`）：最后一段交出去了，这一条不再留着——
       * 原来关掉的交互进程永远留在表里，开关一次漏一份。没关的、自己退出的照旧读得到（游标核对仍在）。
       */
      if (held.done) {
        held.doneSeen = true;
        if (held.closed === true) this.background.delete(commandId);
      }
      return slice;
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
    this.interactive.get(sessionId)?.stdin?.destroy();
    this.interactive.delete(sessionId);
    const held = this.background.get(sessionId);
    if (held !== undefined) {
      held.done = true;
      for (const waiter of held.waiters.splice(0)) {
        waiter();
      }
    }
    if (held !== undefined) {
      held.closed = true;
      // 最后一段早已交出去过（读到过 `done`）就不再留着；否则留到关掉之后那一次读（见 `readBackground`）。
      if (held.doneSeen === true) this.background.delete(sessionId);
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
    const { executable, cwd } = this.commandTarget(request);
    if (request.grants !== undefined) {
      /*
       * 沙箱内点名多要的，Host 这一道再核一遍形状——绕开 JS 直接打这里的
       * 也一样。这台 Host 报 `sandbox: absent`：它本来就没在挡，所以这里
       * 没有可放开的东西；声明是这一笔被批准的范围，**不是这台已隔离**。
       * 有 OS 隔离的 Host 在这一步按声明放开点名的那几处、其余照旧。
       */
      normalizeSandboxGrants(request.grants);
    }
    const env = commandEnv(request.envAllowlist);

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
      /** 管道全关了（`close`）。 */
      let childClosed = false;
      /** 直系进程什么时候退的（`exit`）。 */
      let exitedAtMs: number | undefined;
      let exitCode: number | undefined;
      let killWaitStarted = 0;
      const stdout = createBoundedOutput();
      const stderr = createBoundedOutput();

      const finish = (receipt: Omit<CommandReceipt, "stdout" | "stderr" | "truncated">): void => {
        if (settled) {
          return;
        }
        settled = true;
        disarmTimer();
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
          return spawn(executable, [...request.argv], {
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
        // 直系进程退了不算完：继承了管道的子孙可能还在写。组空了、管道也关了才收口。
        if (childClosed && !groupAlive(pgid)) {
          finish({ exitCode, timedOut: false, cancelled: false });
          return;
        }
        /*
         * **直系进程退了，给一小段宽限就交退出码**（`HP-23`）。原来要等整个组空——直系进程拉起的
         * 一个常驻子孙（监视器、开发服务器）占着管道不放，一条早已跑完的命令就一直挂到超时。
         * 宽限过了，留下的子孙随这一笔一起清掉：前台命令不在背后留进程。
         */
        if (exitedAtMs !== undefined && Date.now() - exitedAtMs > EXIT_GRACE_MS) {
          killTree();
          finish({ exitCode, timedOut: false, cancelled: false });
        }
      };

      /*
       * 命令时限来自请求（模型的 `run-command` 是调用期限，可以配得很大）。原生 `setTimeout` 过了 2^31-1 ms 会在约 1 ms
       * 后就响，命令一起来就被当成超时掐掉：用分段的定时器，到点才响。
       */
      const disarmTimer = armBoundedTimeout(Math.max(request.timeoutMs, 1), () => {
        if (settled || entry.cancelled) {
          return;
        }
        entry.timedOut = true;
        killTree();
        consider();
      });

      const poll = setInterval(consider, 15);
      poll.unref?.();

      child.on("error", () => {
        childClosed = true;
        consider();
      });
      child.on("exit", (code) => {
        exitedAtMs ??= Date.now();
        exitCode = code ?? undefined;
        consider();
      });
      child.on("close", (code) => {
        childClosed = true;
        exitedAtMs ??= Date.now();
        exitCode = code ?? undefined;
        consider();
      });
    });
  }
}
