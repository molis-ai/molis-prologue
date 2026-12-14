import { commandSampler } from "./node-command-progress.js";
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
import { completeEnd, OutputWindow, windowText } from "./node-output-window.js";
import {
  commandProgram,
  FINISHED_BACKGROUND_OUTPUT_WINDOWS,
  normalizeSandboxGrants,
  type BackgroundOutput,
  type CommandProgress,
  type CommandReceipt,
  type CommandRequest,
  type InteractiveRequest,
} from "../core/index.js";

/** 直系进程退出后，等它留下的子孙放开管道的宽限。是收口的步子，不是业务上限。 */
const EXIT_GRACE_MS = 1_000;
/** 已结束后台命令的条数上限，避免 0 字节输出的空命令无限堆积。 */
const MAX_FINISHED_BACKGROUND = 256;
/** 已释放后台命令 id 的有界记忆上限。 */
const MAX_RELEASED_BACKGROUND = 1024;

function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

function outputCapacityExceeded(error: unknown): boolean {
  return error instanceof RangeError || (error instanceof Error && "code" in error &&
    (error.code === "ERR_STRING_TOO_LONG" || error.code === "ERR_BUFFER_TOO_LARGE"));
}

/** 字符串、Buffer 无法再容纳本流时，释放它并继续排空管道，保留另一路和命令结局。 */
function foregroundOutput(limit?: number) {
  let sink: ReturnType<typeof collectOutput> | undefined = collectOutput(limit);
  return {
    push(bytes: Buffer) {
      try { sink?.push(bytes); }
      catch (error) {
        if (!outputCapacityExceeded(error)) throw error;
        sink = undefined;
      }
    },
    decode() {
      try {
        if (sink) return sink.decode();
      } catch (error) {
        if (!outputCapacityExceeded(error)) throw error;
      } finally {
        sink = undefined;
      }
      return { text: "", truncated: true };
    },
  };
}

/** 前台回执按解码后的 UTF-8 字节计，只有实际超额才给省略行腾位置（D-20）。 */
function collectOutput(limit?: number) {
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  if (limit === undefined || !Number.isSafeInteger(limit) || limit < 0) {
    let text = "";
    return {
      push(chunk: Buffer) { text += decoder.decode(chunk, { stream: true }); },
      decode() { return { text: text + decoder.decode(), truncated: false }; },
    };
  }

  const headCapacity = Math.ceil(limit / 2);
  const tailCapacity = limit - headCapacity;
  const head: Buffer[] = [];
  const tail: Buffer[] = [];
  let total = 0;
  let tailBytes = 0;
  function retain(text: string) {
    if (!text) return;
    const chunk = Buffer.from(text);
    const take = Math.min(chunk.length, Math.max(0, headCapacity - total));
    total += chunk.length;
    if (take) head.push(chunk.subarray(0, take));
    if (take === chunk.length || !tailCapacity) return;
    tail.push(chunk.subarray(take));
    tailBytes += chunk.length - take;
    while (tailBytes > tailCapacity) {
      const first = tail[0]!;
      const cut = Math.min(first.length, tailBytes - tailCapacity);
      tailBytes -= cut;
      if (cut === first.length) tail.shift();
      else tail[0] = first.subarray(cut);
    }
  }
  const marker = (bytes: number) => `\n…[${bytes} bytes of output omitted]…\n`;
  return {
    push(chunk: Buffer) { retain(decoder.decode(chunk, { stream: true })); },
    decode() {
      retain(decoder.decode());
      if (total <= limit) return { text: Buffer.concat(head.concat(tail), total).toString(), truncated: false };
      const room = limit - Buffer.byteLength(marker(total));
      if (room < 0) return { text: "", truncated: true };
      const front = Buffer.concat(head).subarray(0, Math.ceil(room / 2));
      const back = Buffer.concat(tail);
      const end = completeEnd(front);
      let start = back.length - Math.floor(room / 2);
      while (start < back.length && (back[start]! & 0xc0) === 0x80) start++;
      const omitted = total - end - (back.length - start);
      return { text: front.toString("utf8", 0, end) + marker(omitted) + back.toString("utf8", start), truncated: true };
    },
  };
}

/** `chmod` 的模式写法（`755`、`u+x`、`go-w,a+r`）。绝对路径和 `..` 永远对不上它。 */
const CHMOD_MODE = /^(?:[0-7]{1,4}|[ugoa]*(?:[-+=][rwxXstugo]*)+(?:,[ugoa]*(?:[-+=][rwxXstugo]*)+)*)$/;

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
  if (commandProgram(basename(executable)).denied) {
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
  /** 交互进程：读到哪就放掉哪之前的，stderr 交出一次就放掉（`HP-27`）。后台命令的读不放掉任何东西。 */
  readonly interactive: boolean;
  readonly stdout: OutputWindow;
  readonly stderr: OutputWindow;
  /** 交互进程：stderr 已经交到哪了。下一次读从这里起；中间滑出去的算丢了。 */
  stderrMark: number;
  done: boolean;
  exitCode: number | undefined;
  cancelled: boolean;
  /** 交互进程：调用方已经关掉它了。 */
  closed?: boolean;
  /** 交互进程：已经有一次读交出了 `done`。 */
  doneSeen?: boolean;
  /** 在等它结束的那些。结束时一次叫醒。 */
  readonly waiters: (() => void)[];
  /** 带 `waitMs` 在等新输出的读。来了输出、结束、关掉都叫醒。 */
  readonly readers: Set<() => void>;
}

function wakeReaders(held: Background): void {
  for (const reader of [...held.readers]) reader();
}

/** 等到有新输出、进程结束（含关掉、取消）或 `waitMs` 到点。分段定时器：再大的 `waitMs` 也不会提前响。 */
function waitForOutput(held: Background, waitMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const wake = (): void => {
      held.readers.delete(wake);
      disarm();
      resolve();
    };
    held.readers.add(wake);
    const disarm = armBoundedTimeout(waitMs, wake);
  });
}

function settleBackground(held: Background, exitCode: number | undefined): void {
  held.done = true;
  held.exitCode = exitCode;
  for (const waiter of held.waiters.splice(0)) waiter();
  wakeReaders(held);
}

/** 一条还在跑的命令。pid 在 spawn 前后都可能为空：取消必须盖住这段临界区。 */
interface RunningCommand {
  pid: number | undefined;
  cancelled: boolean;
  timedOut: boolean;
  onCancel?: () => void;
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

/**
 * 起一个子进程：**三条起进程的路径共用这一处**（前台、后台、交互）。
 *
 * 不经 shell：argv 直接交给内核，没有字符串再被解释一次的机会。自己一个进程组：超时和取消都得能把
 * **整棵树**清干净（`npm test` 被杀了，它拉起来的 vitest 不该还在跑）。环境按名单拼，注入变量、
 * 名字像密钥的一律不给。`request.stdin` 给了就整段写进去随即关掉（命令型钩子的载荷走这里，不走 argv）；
 * 交互进程的 stdin 开着。`spawn` 当场抛错（argv 或可执行名里带 NUL）算起不来，回 `undefined`。
 */
function spawnChild(
  executable: string,
  request: CommandRequest,
  cwd: string,
  keepStdin: boolean,
): ChildProcess | undefined {
  const feed = keepStdin ? undefined : request.stdin;
  let child: ChildProcess;
  try {
    child = spawn(executable, [...request.argv], {
      cwd,
      env: commandEnv(request.envAllowlist, request.envWithoutUserinfo),
      shell: false,
      stdio: [keepStdin || feed !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
      detached: true,
    });
  } catch {
    return undefined;
  }
  if (feed !== undefined) {
    // 子进程不读 stdin 就退出时写会碰上 EPIPE：那不是这一笔的失败。
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(feed);
  }
  return child;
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
  private readonly interactive = new Map<string, ChildProcess["stdin"]>();
  /** 已经结束的后台命令，按结束先后。它们的输出合起来有上限（见 `retire`）。 */
  private readonly finished: string[] = [];
  /** 因为总量放掉了的那几条：再读时说清「结束了、输出放掉了」，不和「没有这一条」混在一起。只记 id。 */
  private readonly released = new Set<string>();

  constructor(
    /** 写侧的根内解析（`cwd`、`rm` 的操作数）：越根、受保护元数据都在这里拒。 */
    private readonly resolve: (rootId: string, relativePath: string, options?: { readonly removal?: boolean }) => string,
    /** 读侧的根内解析：本地脚本（`./scripts/test.sh`、`node_modules/.bin/tsc`）按它找、必须已存在。 */
    private readonly resolveScript: (rootId: string, relativePath: string) => string,
    /** 后台 / 交互输出每一路留多少字节（已夹紧，见 `clampProcessOutputWindow`）。 */
    private readonly outputWindowBytes: number,
    private readonly foregroundOutputBytes?: number,
  ) {
    if (!stopsOnExit) {
      stopsOnExit = true;
      process.once("exit", stopAllLive);
      for (const signal of TERMINATING_SIGNALS) stopOnSignal(signal);
    }
  }

  /** 仅在仍有活跃子进程时把本实例登记到 `LIVE_PROCESSES`，空了立即摘除，避免空闲 `NodeHost` 永驻内存泄漏。 */
  private trackRunning(id: string, entry: RunningCommand): void {
    this.running.set(id, entry);
    LIVE_PROCESSES.add(this);
  }

  private untrackRunning(id: string): void {
    this.running.delete(id);
    if (this.running.size === 0) {
      LIVE_PROCESSES.delete(this);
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
    const { stem, denied, rootBound } = commandProgram(basename(executable));
    // 解析出来的真实文件也按名字认一遍：`./x` 链到根里的 `sudo` 一样拒。
    if (denied) {
      throw createPrologueError("COMMAND_DENIED", `Running "${request.executable}" is denied in every posture.`);
    }
    if (rootBound) {
      for (const operand of pathOperands(stem, request.argv)) {
        try {
          // 操作数会被删、被改权限：Host 自己的存储在它下面也拒。
          this.resolve(request.rootRef.id, insideRoot(operand), { removal: true });
        } catch (error) {
          throw createPrologueError(
            "COMMAND_DENIED",
            `"${request.executable}" may only touch paths inside the authorized root, other than the root itself (${isPrologueError(error) ? error.code : "unresolvable path"}).`,
          );
        }
      }
    }
    if (request.grants !== undefined) {
      /*
       * 沙箱内点名多要的，Host 这一道再核一遍形状（前台、后台、交互统一经此入口）——
       * 绕开 JS 直接打这里的也一样。
       */
      normalizeSandboxGrants(request.grants);
    }
    return { executable, cwd };
  }

  /**
   * 后台和交互共用的起法：输出全速抽进两扇滑动窗口，从不反压子进程（`HP-27`）；退出时叫醒等着的。
   *
   * 返回进程组 pid；起不来是 `undefined`。
   */
  private spawnFor(
    request: CommandRequest,
    commandId: string,
    held: Background,
    /** 交互进程：拿到它活着的 stdin。 */
    onStdin?: (stdin: ChildProcess["stdin"]) => void,
  ): number | undefined {
    const { executable, cwd } = this.commandTarget(request);
    const child = spawnChild(executable, request, cwd, held.interactive);
    if (child === undefined || child.pid === undefined) {
      // `pid === undefined` 时 `spawn` 会在下个 tick 发 `error`；吞掉它并且不挂 `onDone`，避免未启动的命令混进 `finished`。
      child?.on("error", () => undefined);
      return undefined;
    }
    onStdin?.(child.stdin);
    child.stdout?.on("data", (chunk: Buffer) => { held.stdout.push(chunk); wakeReaders(held); });
    child.stderr?.on("data", (chunk: Buffer) => { held.stderr.push(chunk); wakeReaders(held); });
    const onDone = (exitCode: number | undefined): void => {
      if (held.done) return;
      this.untrackRunning(commandId);
      settleBackground(held, exitCode);
      if (held.interactive) {
        this.interactive.delete(commandId);
        if (held.closed === true && held.doneSeen === true) {
          this.background.delete(commandId);
        }
      } else {
        this.retire(commandId);
      }
    };
    // HS-09：子进程一被回收（`exit`）立即清掉 `pid`，不等管道排空，绝不向已回收/复用的 PID 发信号。
    child.on("exit", () => {
      const running = this.running.get(commandId);
      if (running !== undefined) running.pid = undefined;
    });
    child.on("error", () => onDone(undefined));
    child.on("close", (code) => onDone(code ?? undefined));
    return child.pid;
  }

  /**
   * 一条后台命令结束了：记进「已结束」，已结束的输出合起来超过
   * `FINISHED_BACKGROUND_OUTPUT_WINDOWS` 扇窗口或条数超过上限时，从最早结束的那一条起放掉（`L5`，不然每一条结束了的
   * 都一直占着 2 × 窗口或无限累积空命令）。放掉的再读报 `COMMAND_FAILED`；已经在等它的 `waitBackground` 照样拿到回执。
   * 最新结束的那一条不放。
   */
  private retire(commandId: string): void {
    this.finished.push(commandId);
    const budget = this.outputWindowBytes * FINISHED_BACKGROUND_OUTPUT_WINDOWS;
    const kept = (id: string): number => {
      const one = this.background.get(id);
      return one === undefined ? 0 : one.stdout.retained + one.stderr.retained;
    };
    let total = this.finished.reduce((sum, id) => sum + kept(id), 0);
    while ((total > budget || this.finished.length > MAX_FINISHED_BACKGROUND) && this.finished.length > 1) {
      const oldest = this.finished.shift() as string;
      total -= kept(oldest);
      this.background.delete(oldest);
      this.released.add(oldest);
      while (this.released.size > MAX_RELEASED_BACKGROUND) {
        const drop = this.released.values().next().value;
        if (drop === undefined) break;
        this.released.delete(drop);
      }
    }
  }

  private noSuchBackground(commandId: string): ReturnType<typeof createPrologueError> {
    return this.released.has(commandId)
      ? createPrologueError(
          "COMMAND_FAILED",
          "That command finished and its output was released to make room for newer commands.",
        )
      : createPrologueError("COMMAND_FAILED", "There is no background command by that id.");
  }

  private newBackground(interactive: boolean): Background {
    return {
      interactive,
      stdout: new OutputWindow(this.outputWindowBytes),
      stderr: new OutputWindow(this.outputWindowBytes),
      stderrMark: 0,
      done: false,
      exitCode: undefined,
      cancelled: false,
      waiters: [],
      readers: new Set(),
    };
  }

  /**
   * 丢到后台，**立刻返回**。
   *
   * 和前台同一条起法（同一个进程组、同一份环境白名单），差别只在
   * 「不等」。输出攒在这一侧，按游标取。
   */
  async startBackground(request: CommandRequest): Promise<{ commandId: string }> {
    const commandId = request.commandId ?? `bg-${randomBytes(6).toString("hex")}`;
    if (this.running.has(commandId) || this.background.has(commandId)) {
      throw createPrologueError("COMMAND_FAILED", "That command identity is already in use.");
    }
    const held = this.newBackground(false);
    this.released.delete(commandId);
    this.background.set(commandId, held);

    let started: number | undefined;
    try {
      started = this.spawnFor(request, commandId, held);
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
    this.trackRunning(commandId, { pid: started, cancelled: false, timedOut: false });
    return { commandId };
  }

  /**
   * 取到目前为止的输出，游标是 stdout 的字节位置。
   *
   * 交互进程的读**放掉**确认过的：游标之前的 stdout、交出去过的 stderr（`HP-27`）。给了 `waitMs` 且
   * 游标之后还没有新输出、进程也没结束时，等到有新输出、结束、关掉或到点再读（只对交互进程）。
   */
  async readBackground(commandId: string, cursor = 0, waitMs?: number): Promise<BackgroundOutput> {
    const held = this.background.get(commandId);
    if (held === undefined) {
      throw this.noSuchBackground(commandId);
    }
    if (held.interactive) {
      held.stdout.release(cursor);
      const fresh = (): boolean =>
        held.done || held.stdout.readableEnd > cursor || held.stderr.readableEnd > held.stderrMark;
      if (waitMs !== undefined && waitMs > 0 && !fresh()) await waitForOutput(held, waitMs);
    }
    const out = held.stdout.read(cursor, held.done);
    // 后台命令每次交出窗口里全部 stderr（读的人可以有好几个）；交互进程只交上次之后来的。
    const err = held.stderr.read(held.interactive ? held.stderrMark : 0, held.done);
    if (held.interactive) {
      held.stderrMark = err.next;
      held.stderr.release(err.next);
    }
    const slice: BackgroundOutput = {
      stdout: out.text,
      stderr: err.text,
      cursor: out.next,
      done: held.done,
      exitCode: held.exitCode,
      truncated: out.skipped > 0 || err.skipped > 0,
      ...(out.skipped > 0 ? { droppedBytes: out.skipped } : {}),
      ...(err.skipped > 0 ? { stderrDroppedBytes: err.skipped } : {}),
    };
    /*
     * **关掉之后交出 `done` 的这一次读就是最后一次**（`HP-23`）：最后一段交出去了，这一条不再留着——
     * 原来关掉的交互进程永远留在表里，开关一次漏一份。没关的、自己退出的照旧读得到。
     */
    if (held.interactive && held.done) {
      held.doneSeen = true;
      if (held.closed === true) this.background.delete(commandId);
    }
    return slice;
  }

  async waitBackground(commandId: string): Promise<CommandReceipt> {
    const held = this.background.get(commandId);
    if (held === undefined) {
      throw this.noSuchBackground(commandId);
    }
    // **已经结束的立刻返回**，不是再等一遍。
    if (!held.done) {
      await new Promise<void>((resolve) => held.waiters.push(resolve));
    }
    const stdout = windowText(held.stdout);
    const stderr = windowText(held.stderr);
    return {
      exitCode: held.cancelled ? undefined : held.exitCode,
      stdout: stdout.text,
      stderr: stderr.text,
      truncated: stdout.dropped > 0 || stderr.dropped > 0,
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
  async openInteractive(request: InteractiveRequest): Promise<{ sessionId: string }> {
    const sessionId = request.commandId ?? `pty-${randomBytes(6).toString("hex")}`;
    if (this.running.has(sessionId) || this.background.has(sessionId)) {
      throw createPrologueError("COMMAND_FAILED", "That command identity is already in use.");
    }
    const held = this.newBackground(true);
    let stdin: ChildProcess["stdin"] = null;
    const pid = this.spawnFor(request, sessionId, held, (pipe) => {
      stdin = pipe;
      stdin?.on("error", () => {});
    });
    if (pid === undefined) {
      throw createPrologueError("COMMAND_FAILED", "That interactive process could not be started.");
    }
    this.released.delete(sessionId);
    this.background.set(sessionId, held);
    this.interactive.set(sessionId, stdin);
    this.trackRunning(sessionId, { pid, cancelled: false, timedOut: false });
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
    const heldProc = this.running.get(sessionId);
    if (heldProc !== undefined) {
      const pid = heldProc.pid;
      heldProc.pid = undefined;
      if (pid !== undefined) {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          // 组已经没了。
        }
      }
      this.untrackRunning(sessionId);
    }
    this.interactive.get(sessionId)?.destroy();
    this.interactive.delete(sessionId);
    const held = this.background.get(sessionId);
    if (held !== undefined) {
      held.closed = true;
      // V-P1-08：不在这里同步伪造 `done = true`；等子进程真正退出且 stdout/stderr 管道排空
      // 由 `child.on("close")` 落成 `done = true`（仅在脱组子孙久占管道时按 `EXIT_GRACE_MS` 兜底收口）。
      if (!held.done) {
        held.cancelled = true;
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = (): void => {
            if (settled) return;
            settled = true;
            disarm();
            resolve();
          };
          held.waiters.push(finish);
          const disarm = armBoundedTimeout(EXIT_GRACE_MS, () => {
            if (!held.done) settleBackground(held, held.exitCode);
            finish();
          });
        });
      }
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
    held.onCancel?.();
    return true;
  }

  async runCommand(request: CommandRequest, onProgress?: (progress: CommandProgress) => void): Promise<CommandReceipt> {
    const { executable, cwd } = this.commandTarget(request);
    const commandId = request.commandId;
    const entry: RunningCommand = { pid: undefined, cancelled: false, timedOut: false };
    if (commandId !== undefined) {
      // 任何仍在 running（含取消清场中）或 background 的同 id 都必须报重复活跃 id，不能静默回 cancelled。
      if (this.running.has(commandId) || this.background.has(commandId)) {
        throw createPrologueError("COMMAND_FAILED", "That command identity is already in use.");
      }
      // **先占位子再 spawn**：取消盖得住「进程刚起来、id 还没登记」那一瞬。
      this.trackRunning(commandId, entry);
    }

    return new Promise<CommandReceipt>((resolve, reject) => {
      let settled = false;
      /** 管道全关了（`close`）。 */
      let childClosed = false;
      /** 直系进程已被内核回收（`exit`）。 */
      let reaped = false;
      /** 直系进程什么时候退的（`exit`）。 */
      let exitedAtMs: number | undefined;
      let exitCode: number | undefined;
      let killWaitStarted = 0;
      let poll: ReturnType<typeof setInterval> | undefined;
      const progress = onProgress && commandSampler(onProgress);
      const stdout = foregroundOutput(this.foregroundOutputBytes);
      const stderr = foregroundOutput(this.foregroundOutputBytes);

      const finish = (receipt: Omit<CommandReceipt, "stdout" | "stderr" | "truncated">): void => {
        if (settled) {
          return;
        }
        settled = true;
        disarmTimer();
        if (poll !== undefined) {
          clearInterval(poll);
          poll = undefined;
        }
        if (commandId !== undefined) {
          this.untrackRunning(commandId);
        }
        progress?.finish(!receipt.cancelled && !receipt.timedOut);
        const out = stdout.decode();
        const err = stderr.decode();
        resolve({
          ...receipt,
          stdout: out.text,
          stderr: err.text,
          truncated: out.truncated || err.truncated,
        });
      };

      const child = spawnChild(executable, request, cwd, false);
      const pid = child?.pid;
      if (child === undefined || pid === undefined) {
        /*
         * **起不来就是起不来**（不在 PATH 上、没有执行权限、`spawn` 当场抛错）：和后台、交互、Tauri Host 一样报
         * `COMMAND_FAILED`，不交回执。一张没有退出码的回执，和「一个信号结束了它」分不开。`error` 随后照样会来：
         * 接住它，免得成了没人接的错误。
         */
        child?.on("error", () => undefined);
        if (commandId !== undefined) {
          this.untrackRunning(commandId);
        }
        reject(createPrologueError("COMMAND_FAILED", "That executable could not be started."));
        return;
      }
      entry.pid = pid;
      const pgid = pid;

      /** 杀整棵树：负 pid 指的是整个进程组。直系已回收且组已空时绝不再发信号（`HS-09`）。 */
      const killTree = (): void => {
        if (reaped && !groupAlive(pgid)) {
          return;
        }
        try {
          process.kill(-pgid, "SIGKILL");
        } catch {
          // 组已经没了（自己退干净了）。**不是错误。**
        }
      };

      progress?.started();
      child.stdout?.on("data", (chunk: Buffer) => { stdout.push(chunk); progress?.add("stdout", chunk); });
      child.stderr?.on("data", (chunk: Buffer) => { stderr.push(chunk); progress?.add("stderr", chunk); });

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
         * 宽限过了，若进程组内仍有存活子孙才清理该组；组已空绝不再向已回收 PID 发信号（`HS-09`）。
         */
        if (exitedAtMs !== undefined && Date.now() - exitedAtMs > EXIT_GRACE_MS) {
          if (groupAlive(pgid)) {
            killTree();
          }
          finish({ exitCode, timedOut: false, cancelled: false });
        }
      };

      // 只在退出、取消或超时后需要等待进程组清场时才启动 15ms 轮询，避免正常运行期间空转唤醒事件循环。
      const checkOrPoll = (): void => {
        consider();
        if (!settled && poll === undefined) {
          poll = setInterval(consider, 15);
          poll.unref?.();
        }
      };

      entry.onCancel = checkOrPoll;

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
        checkOrPoll();
      });

      if (entry.cancelled) {
        killTree();
        checkOrPoll();
      }

      child.on("error", () => {
        reaped = true;
        entry.pid = undefined;
        childClosed = true;
        checkOrPoll();
      });
      child.on("exit", (code) => {
        // HS-09：直系进程一经回收立即清除 `entry.pid`，不等管道排空，避免 `cancelCommand` 命中已复用 PID。
        reaped = true;
        entry.pid = undefined;
        exitedAtMs ??= Date.now();
        exitCode = code ?? undefined;
        checkOrPoll();
      });
      child.on("close", (code) => {
        reaped = true;
        entry.pid = undefined;
        childClosed = true;
        exitedAtMs ??= Date.now();
        exitCode = code ?? undefined;
        checkOrPoll();
      });
    });
  }
}
