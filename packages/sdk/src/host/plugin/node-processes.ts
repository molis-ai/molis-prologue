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
import { existsSync, realpathSync, mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { armBoundedTimeout, createPrologueError, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { CommandIsolation, Launch } from "./node-isolation.js";
import { awaitDispatchGuard } from "./node-dispatch-guard.js";
import type { CommandDispatchContext, CommandDispatchGuard } from "./node.js";
import { windowsFileSegment } from "../core/workspace-path.js";
import { absoluteEntries, assertProgramEnv, commandEnv } from "./node-command-env.js";
import { endWithHost, forgetGroup } from "./node-orphans.js";
import { completeEnd, OutputWindow, windowText } from "./node-output-window.js";
import {
  commandProgram,
  FINISHED_BACKGROUND_OUTPUT_WINDOWS,
  normalizeSandboxGrants,
  type BackgroundOutput,
  type CommandProgress,
  type CommandReceipt,
  type CommandRequest,
  type InteractiveProgram,
  type InteractiveRequest,
} from "../core/index.js";

/** 直系进程退出后，等它留下的子孙放开管道的宽限。是收口的步子，不是业务上限。 */
const EXIT_GRACE_MS = 1_000;
/** 已结束后台命令的条数上限，避免 0 字节输出的空命令无限堆积。 */
const DEFAULT_FINISHED_BACKGROUND = 256;
/** 已释放后台命令 id 的有界记忆上限。 */
const MAX_RELEASED_BACKGROUND = 1024;

function groupAlive(pid: number): boolean {
  if (process.platform === "win32") return false; // Job lifetime ends with the companion.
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
function assertRunnable(executable: string, chosenByApp = false): void {
  if (typeof executable !== "string" || executable.trim() === "") {
    throw createPrologueError("COMMAND_DENIED", "A command needs a bare executable name.");
  }
  if (!chosenByApp && (executable.includes("\\") || executable.startsWith("/")) || (process.platform === "win32" && !windowsFileSegment(basename(executable)))) {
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
function waitForOutput(held: Background, waitMs: number, ready: () => boolean): Promise<void> {
  return new Promise<void>((resolve) => {
    const finish = () => {
      held.readers.delete(wake);
      disarm();
      resolve();
    };
    const wake = () => { if (ready() || held.closed) finish(); };
    held.readers.add(wake);
    const disarm = armBoundedTimeout(waitMs, finish);
  });
}

function settleBackground(held: Background, exitCode: number | undefined): void {
  held.done = true;
  held.exitCode = exitCode;
  for (const waiter of held.waiters.splice(0)) waiter();
  wakeReaders(held);
}

/** 等它结束，最多等这么久。 */
function endedWithin(held: Background, ms: number): Promise<void> {
  if (held.done) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = (): void => { disarm(); resolve(); };
    held.waiters.push(finish);
    const disarm = armBoundedTimeout(ms, finish);
  });
}

/** 一条还在跑的命令。pid 在 spawn 前后都可能为空：取消必须盖住这段临界区。 */
interface RunningCommand {
  pid: number | undefined;
  /** Its process group as the watcher knows it, until the whole of it has ended. */
  group?: number;
  cancelled: boolean;
  timedOut: boolean;
  /** A program the App started: closing it ends its input first, so that it can put its files away. */
  endsWithInput?: true;
  onCancel?: () => void;
  closeNetwork?: () => void;
  companion?: ChildProcess;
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
type ProcessRequest = InteractiveRequest & { readonly stdin?: string };

/** The App chose this executable for the person, by its place on disk. A command a model wrote never carries `program`. */
const ownExecutable = (request: ProcessRequest): boolean => request.program !== undefined && isAbsolute(request.executable);

/** What the App's guard is told of a program's choices: the names of its variables, never a value. */
function programFacts(program: InteractiveProgram): NonNullable<CommandDispatchContext["program"]> {
  return Object.freeze({
    env: Object.freeze(Object.keys(program.env ?? {})),
    ...(program.network === undefined ? {} : { network: program.network }),
    ...(program.directory === undefined ? {} : { directory: program.directory }),
    ...(program.isolation === undefined ? {} : { isolation: program.isolation }),
  });
}

interface LaunchTarget extends Launch {
  readonly startup?: PromiseWithResolvers<boolean>;
  readonly cwd: string;
  readonly env: Record<string, string>;
}

/** A sandboxed child whose setup finished (`announcesStart`). Its stderr so far is held for the command's reader. */
interface StartedChild {
  readonly child: ChildProcess & { pid: number };
  takeStderr(consume: (bytes: Buffer) => void): void;
}

/** Launches of a sandbox whose setup failed before the command ran. Each one lists the paths to hide again. */
const SANDBOX_SETUP_ATTEMPTS = 5;
/**
 * Launches that failed because another program removed a path between the list and the mount. Programs that open and
 * close sockets quickly cause several in a row, so they do not count as setup failures.
 */
const SANDBOX_VANISHED_ATTEMPTS = 60;
/** How much of the launcher's own message a setup failure keeps ([L5]). */
const SANDBOX_MESSAGE_CHARS = 1000;

/**
 * Waits for the sandbox launcher's start byte (`announcesStart`). Before it, stderr can only be the launcher's own
 * message; it is kept and, if the command does start, handed on as the command's (the two pipes are read independently).
 */
function sandboxStart(child: ChildProcess, signal: AbortSignal): Promise<StartedChild | { readonly failure: string }> {
  let early: Buffer[] | undefined = [];
  let sink: ((bytes: Buffer) => void) | undefined;
  child.stderr?.on("data", (chunk: Buffer) => { if (sink) sink(chunk); else early?.push(chunk); });
  const announce = child.stdio[4];
  return new Promise((resolve, reject) => {
    let done = false;
    const end = (): void => {
      done = true;
      signal.removeEventListener("abort", onAbort);
      announce?.removeListener("data", onStart);
    };
    const onStart = (): void => {
      if (done) return;
      end();
      announce?.destroy();
      resolve({
        child: child as ChildProcess & { pid: number },
        takeStderr(consume) {
          for (const chunk of early ?? []) consume(chunk);
          early = undefined;
          sink = consume;
        },
      });
    };
    const onFail = (): void => {
      if (done) return;
      end();
      const text = Buffer.concat(early ?? []).toString("utf8").trim();
      resolve({ failure: text.length > SANDBOX_MESSAGE_CHARS ? `${text.slice(0, SANDBOX_MESSAGE_CHARS)}…` : text });
    };
    const onAbort = (): void => {
      if (done) return;
      end();
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* Already gone. */ }
      reject(signal.reason);
    };
    announce?.on("error", () => undefined);
    announce?.on("data", onStart);
    child.once("close", onFail);
    child.once("error", onFail);
    if (signal.aborted) onAbort(); else signal.addEventListener("abort", onAbort, { once: true });
  });
}

// The Windows supervisor writes one binary status byte before forwarding
// the target's stderr. EOF without it means the target never started.
function receiveStderr(child: ChildProcess, target: LaunchTarget, consume: (bytes: Buffer) => void, sandboxed?: StartedChild): () => boolean {
  if (sandboxed) {
    sandboxed.takeStderr(consume);
    return () => true;
  }
  let started = !target.startup;
  child.stderr?.on("data", (chunk: Buffer) => {
    if (!started && target.startup) {
      if (chunk[0] !== 1) return;
      target.startup.resolve(true);
      started = true;
      chunk = chunk.subarray(1);
    }
    if (chunk.length) consume(chunk);
  });
  if (target.startup) child.once("close", () => target.startup!.resolve(false));
  return () => started;
}

function spawnChild(
  target: LaunchTarget,
  request: ProcessRequest,
  keepStdin: boolean,
): ChildProcess | undefined {
  const feed = keepStdin ? undefined : request.stdin;
  let child: ChildProcess;
  try {
    child = spawn(target.executable, target.argv, {
      cwd: target.cwd,
      env: target.env,
      shell: false,
      stdio: [keepStdin || feed !== undefined ? "pipe" : "ignore", "pipe", "pipe",
        ...(target.seccomp || target.announcesStart ? [target.seccomp ? "pipe" as const : "ignore" as const] : []),
        ...(target.announcesStart ? ["pipe" as const] : [])],
      detached: process.platform !== "win32",
      windowsHide: true,
    });
  } catch {
    target.releaseDirectory?.();
    return undefined;
  }
  if (target.releaseDirectory) {
    // `close` may not follow a launch that failed asynchronously; `error` covers that one. Removal is idempotent.
    child.once("close", target.releaseDirectory);
    child.once("error", target.releaseDirectory);
  }
  if (target.endpoint) {
    child.once("error", target.endpoint.close);
    child.once("close", target.endpoint.close);
  }
  if (target.seccomp) {
    const policy = child.stdio[3];
    if (policy && "end" in policy) {
      policy.on("error", () => undefined); // Early launcher failure is reported on its own status.
      policy.end(target.seccomp);
    }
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
  private readonly preparing = new Map<string, AbortController>();
  private readonly running = new Map<string, RunningCommand>();
  /** 还在后台跑的那些：id → 攒下来的输出和结束状态。 */
  private readonly background = new Map<string, Background>();
  /** 交互进程的 stdin。**开着才写得进去**。 */
  private readonly interactive = new Map<string, ChildProcess["stdin"]>();
  /** 已经结束的后台命令，按结束先后。它们的输出合起来有上限（见 `retire`）。 */
  private readonly finished = new Map<string, number>();
  private finishedBytes = 0;
  /** 因为总量放掉了的那几条：再读时说清「结束了、输出放掉了」，不和「没有这一条」混在一起。只记 id。 */
  private readonly released = new Set<string>();

  constructor(
    /** 写侧的根内解析（`cwd`、`rm` 的操作数）：越根、受保护元数据都在这里拒。 */
    private readonly resolve: (rootId: string, relativePath: string, options?: { readonly removal?: boolean; readonly command?: boolean }) => string,
    /** 读侧的根内解析：本地脚本（`./scripts/test.sh`、`node_modules/.bin/tsc`）按它找、必须已存在。 */
    private readonly resolveScript: (rootId: string, relativePath: string) => string,
    private readonly isolation: CommandIsolation,
    /** 后台 / 交互输出每一路留多少字节（已夹紧，见 `clampProcessOutputWindow`）。 */
    private readonly outputWindowBytes: number,
    private readonly foregroundOutputBytes?: number,
    private readonly assertAllowed?: () => void,
    private readonly guard?: CommandDispatchGuard,
    private readonly retainedBytes?: number,
    private readonly retainedCount?: number,
    /** The value of an MCP credential a program's environment names. It goes into that program's environment and nowhere else. */
    private readonly secretOf?: (ref: ExactRef<"credential">) => Promise<string>,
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
    if (entry.pid !== undefined) {
      entry.group = entry.pid;
      endWithHost(entry.pid);
    }
  }

  private untrackRunning(id: string): void {
    const entry = this.running.get(id);
    entry?.closeNetwork?.();
    if (entry?.group !== undefined) forgetGroup(entry.group);
    this.running.delete(id);
    if (this.running.size === 0) {
      LIVE_PROCESSES.delete(this);
    }
  }

  /** Stop every process group still running, at once (process exit or a terminating signal: nothing can be awaited). */
  stopAllNow(): void {
    for (const run of this.running.values()) {
      if (run.pid === undefined) { run.onCancel?.(); continue; }
      try { if (run.companion) run.companion.kill(); else process.kill(-run.pid, "SIGTERM"); } catch { /* already gone */ }
    }
  }

  private async dispatch<T, R extends ProcessRequest>(
    kind: CommandDispatchContext["kind"],
    request: R,
    spawn: (target: LaunchTarget, snapshot: R, sandboxed?: StartedChild) => T | Promise<T>,
  ): Promise<T> {
    this.assertAllowed?.();
    // Keep the command the App reviewed stable across async authorization and OS preparation.
    request = {
      ...request, rootRef: request.rootRef === null ? null : { ...request.rootRef }, argv: [...request.argv],
      envAllowlist: [...request.envAllowlist],
      ...(request.envWithoutUserinfo && { envWithoutUserinfo: [...request.envWithoutUserinfo] }),
      ...(request.checkout && { checkout: { ...request.checkout } }),
      ...(request.grants && { grants: normalizeSandboxGrants(request.grants) }),
      ...(request.program && { program: Object.freeze({ ...request.program, ...(request.program.env && { env: Object.freeze({ ...request.program.env }) }) }) }),
    };
    if (request.program !== undefined) {
      if (kind !== "interactive") throw createPrologueError("COMMAND_DENIED", "Only an interactive program takes these choices.");
      assertProgramEnv(Object.keys(request.program.env ?? {}));
    }
    if (request.checkout !== undefined && kind !== "run") {
      throw createPrologueError("COMMAND_DENIED", "Checkout scopes are only available to foreground commands.");
    }
    if (request.rootRef === null && (kind !== "interactive" || request.cwd !== "." || request.grants ||
        request.checkout || request.escalate || (/[\\/]/.test(request.executable) && !ownExecutable(request)) || commandProgram(basename(request.executable)).rootBound)) {
      throw createPrologueError("COMMAND_DENIED", "This command needs a workspace.");
    }
    let scratch: ReturnType<typeof mkdtempDisposableSync> | undefined;
    const id = request.commandId;
    const pending = new AbortController();
    if (id !== undefined) {
      if (this.preparing.has(id) || this.running.has(id) || this.background.has(id)) {
        throw createPrologueError("COMMAND_FAILED", "That command identity is already in use.");
      }
      this.preparing.set(id, pending);
    }
    try {
      const localPorts = kind !== "interactive" && request.rootRef !== null && this.isolation.opensLocalPorts(request.rootRef);
      const fence = this.guard && await awaitDispatchGuard(() => this.guard!(Object.freeze({
        kind,
        ...(id === undefined ? {} : { commandId: id }),
        rootRef: request.rootRef,
        ...(request.escalate === true && { escalate: true }),
        executable: request.executable,
        argv: Object.freeze([...request.argv]),
        cwd: request.cwd,
        ...(localPorts && { localPorts }),
        ...(request.program && { program: programFacts(request.program) }),
      })), pending.signal);
      pending.signal.throwIfAborted();
      const own = await this.programEnv(request.program);
      pending.signal.throwIfAborted();
      for (let failed = 0, vanished = 0; ; ) {
        // A failed sandbox launch took its temporary directory with it: the next launch gets a new one.
        if (request.rootRef === null) scratch = mkdtempDisposableSync(resolve(realpathSync(tmpdir()), "prologue-mcp-"));
        const prepared = this.commandTarget(request, pending.signal, localPorts, scratch?.path, own);
        const command = prepared instanceof Promise ? await prepared : prepared;
        const owned = scratch;
        const target = owned ? { ...command, releaseDirectory: () => { command.releaseDirectory?.(); owned.remove(); } } : command;
        try {
          target.endpoint?.activate();
          if (localPorts && !this.isolation.opensLocalPorts(request.rootRef!)) {
            throw createPrologueError("COMMAND_DENIED", "This machine's own ports were withdrawn before the command started.");
          }
          this.assertAllowed?.();
          pending.signal.throwIfAborted();
          if (typeof fence === "function") {
            const result: unknown = fence();
            if (result !== undefined) {
              void Promise.resolve(result).catch(() => undefined);
              throw createPrologueError("EFFECT_NOT_AUTHORIZED", "A command dispatch fence must complete synchronously.");
            }
            pending.signal.throwIfAborted();
          }
          if (target.announcesStart) {
            // Until the sandbox is set up the command has not run: a cancel stops the launcher, a setup failure launches
            // again (the paths to hide are listed afresh), and nothing of a failed launch reaches the command's reader.
            const child = spawnChild(target, request, kind === "interactive");
            if (child === undefined || child.pid === undefined) {
              child?.on("error", () => undefined);
              throw createPrologueError("COMMAND_FAILED", "That executable could not be started.");
            }
            const start = await sandboxStart(child, pending.signal);
            if ("failure" in start) {
              const lostPath = target.hidden?.some(path => !existsSync(path)) === true;
              if (lostPath ? ++vanished < SANDBOX_VANISHED_ATTEMPTS : ++failed < SANDBOX_SETUP_ATTEMPTS) continue;
              throw createPrologueError("COMMAND_FAILED", `The command sandbox could not be set up${start.failure ? `: ${start.failure}` : "."}`);
            }
            if (id !== undefined) this.preparing.delete(id);
            const result = await spawn(target, request, start);
            scratch = undefined; // Child now owns cleanup.
            return result;
          }
          // No await between handing over the identity and registering the child.
          // The first progress callback may synchronously cancel that running child.
          if (id !== undefined) this.preparing.delete(id);
          if (process.platform !== "win32") {
            const result = await spawn(target, request);
            scratch = undefined; // Child now owns cleanup.
            return result;
          }
          const startup = Promise.withResolvers<boolean>();
          const [result, started] = await Promise.all([spawn({...target, startup}, request), startup.promise]);
          scratch = undefined;
          if (!started) throw createPrologueError("COMMAND_FAILED", "That executable could not be started.");
          return result;
        } catch (error) {
          target.endpoint?.close();
          // Nothing runs on it now: the command's own temporary directory goes too (idempotent if the child already took it).
          target.releaseDirectory?.();
          throw error;
        }
      }
    } finally {
      scratch?.remove();
      if (id !== undefined && this.preparing.get(id) === pending) this.preparing.delete(id);
    }
  }

  /** The variables an App sets for its own program, credentials filled in. */
  private async programEnv(program: InteractiveProgram | undefined): Promise<Record<string, string>> {
    const env: Record<string, string> = {};
    for (const [name, value] of Object.entries(program?.env ?? {})) {
      if (typeof value !== "string" && !this.secretOf) throw createPrologueError("HOST_CAPABILITY_MISSING", "This Host cannot give a program a stored credential.");
      const text = typeof value === "string" ? value : await this.secretOf!(value);
      const given = name.toUpperCase() === "PATH" ? absoluteEntries(text) : text;
      if (given !== undefined) env[name] = given;
    }
    return env;
  }

  /**
   * 这一笔真正要起的东西：可执行文件和工作目录。**三条起进程的路径共用这一处**。
   *
   * 本地脚本按工作目录在根里解析成真实路径再起（指到根外的符号链接在这里就拒）；
   * `rm` / `rmdir` / `chmod` 的每一个路径操作数都得落在根里（`D-20`）。
   */
  private commandTarget(request: ProcessRequest, signal: AbortSignal, localPorts: boolean, scratch?: string, own: Readonly<Record<string, string>> = {}): LaunchTarget | Promise<LaunchTarget> {
    assertRunnable(request.executable, ownExecutable(request));
    const cwd = scratch ?? this.resolve(request.rootRef!.id, request.cwd);
    const root = scratch ?? this.resolve(request.rootRef!.id, ".");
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
    if (executable.includes("/") && !ownExecutable(request)) {
      executable = this.resolveScript(request.rootRef!.id, insideRoot(executable));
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
          this.resolve(request.rootRef!.id, insideRoot(operand), { removal: true, command: true });
        } catch (error) {
          throw createPrologueError(
            "COMMAND_DENIED",
            `"${request.executable}" may only touch paths inside the authorized root, other than the root itself (${isPrologueError(error) ? error.code : "unresolvable path"}).`,
          );
        }
      }
    }
    const grants = request.grants;
    const env = { ...commandEnv(request.envAllowlist, request.envWithoutUserinfo), ...own };
    const target = this.isolation.prepare(root, here, request, executable, env, signal, grants, localPorts);
    const bind = (launch: Launch) => ({ ...launch, cwd: here, env });
    return target instanceof Promise ? target.then(bind) : bind(target);
  }

  /**
   * 后台和交互共用的起法：输出全速抽进两扇滑动窗口，从不反压子进程（`HP-27`）；退出时叫醒等着的。
   *
   * 返回有 PID 的进程，Windows 通过其句柄结束 Job。起不来是 `undefined`。
   */
  private spawnFor(
    target: LaunchTarget,
    request: ProcessRequest,
    commandId: string,
    held: Background,
    /** 交互进程：拿到它活着的 stdin。 */
    onStdin?: (stdin: ChildProcess["stdin"]) => void,
    sandboxed?: StartedChild,
  ): (ChildProcess & {pid: number}) | undefined {
    const child = sandboxed?.child ?? spawnChild(target, request, held.interactive);
    if (child === undefined || child.pid === undefined) {
      // `pid === undefined` 时 `spawn` 会在下个 tick 发 `error`；吞掉它并且不挂 `onDone`，避免未启动的命令混进 `finished`。
      child?.on("error", () => undefined);
      return undefined;
    }
    onStdin?.(child.stdin);
    child.stdout?.on("data", (chunk: Buffer) => { held.stdout.push(chunk); wakeReaders(held); });
    const launched = receiveStderr(child, target, chunk => { held.stderr.push(chunk); wakeReaders(held); }, sandboxed);
    const group = child.pid;
    let finishDrain: (() => void) | undefined;
    let stopGrace: (() => void) | undefined;
    const onDone = (exitCode: number | undefined): void => {
      stopGrace?.();
      if (held.done) return;
      this.untrackRunning(commandId);
      if (!launched()) {
        this.interactive.delete(commandId);
        this.background.delete(commandId);
        settleBackground(held, undefined);
        return;
      }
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
    // Parent exit and pipe close are different events. Keep the group cancellable
    // while inherited streams drain, without retaining a reclaimed process ID.
    child.once("exit", (code) => {
      const running = this.running.get(commandId);
      if (!running) return;
      running.pid = undefined;
      if (!groupAlive(group)) return;
      const stopGroup = () => {
        if (groupAlive(group)) {
          try { process.kill(-group, "SIGKILL"); } catch { /* The last member exited. */ }
        }
      };
      let streamsClosed = false;
      finishDrain = () => {
        streamsClosed = true;
        if (!groupAlive(group)) onDone(code ?? undefined);
      };
      running.onCancel = stopGroup;
      stopGrace = armBoundedTimeout(EXIT_GRACE_MS, () => {
        stopGroup();
        if (!streamsClosed) {
          child.stdout?.destroy();
          child.stderr?.destroy();
        }
        onDone(code ?? undefined);
      }, { keepAlive: true });
      if (running.cancelled) stopGroup();
    });
    child.once("error", () => onDone(undefined));
    child.once("close", (code) => finishDrain ? finishDrain() : onDone(code ?? undefined));
    return child as ChildProcess & { pid: number };
  }

  /**
   * 一条后台命令结束了：记进「已结束」，已结束的输出合起来超过
   * `FINISHED_BACKGROUND_OUTPUT_WINDOWS` 扇窗口或条数超过上限时，从最早结束的那一条起放掉（`L5`，不然每一条结束了的
   * 都一直占着 2 × 窗口或无限累积空命令）。放掉的再读报 `COMMAND_FAILED`；已经在等它的 `waitBackground` 照样拿到回执。
   * 最新结束的那一条不放。
   */
  private retire(commandId: string): void {
    const item = this.background.get(commandId);
    if (!item) return;
    const bytes = item.stdout.retained + item.stderr.retained;
    this.finished.set(commandId, bytes);
    this.finishedBytes += bytes;
    const budget = Number.isSafeInteger(this.retainedBytes) && this.retainedBytes! >= 0
      ? this.retainedBytes! : this.outputWindowBytes * FINISHED_BACKGROUND_OUTPUT_WINDOWS;
    const count = Number.isSafeInteger(this.retainedCount) && this.retainedCount! >= 0 ? this.retainedCount! : DEFAULT_FINISHED_BACKGROUND;
    while ((this.finishedBytes > budget || this.finished.size > count) && this.finished.size > 1) {
      const [oldest, released] = this.finished.entries().next().value!;
      this.finishedBytes -= released;
      this.finished.delete(oldest);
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
    // Named before the App's guard sees it: the App stops this command by the id it was told.
    const commandId = request.commandId ?? `bg-${randomBytes(6).toString("hex")}`;
    return this.dispatch("background", { ...request, commandId }, (target, snapshot, sandboxed) => this.spawnBackground(commandId, snapshot, target, sandboxed));
  }

  private spawnBackground(commandId: string, request: CommandRequest, target: LaunchTarget, sandboxed?: StartedChild) {
    const held = this.newBackground(false);
    this.released.delete(commandId);
    this.background.set(commandId, held);

    let started: (ChildProcess & {pid: number}) | undefined;
    try {
      started = this.spawnFor(target, request, commandId, held, undefined, sandboxed);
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
    this.trackRunning(commandId, { pid: started.pid, cancelled: false, timedOut: false, ...(target.endpoint && { closeNetwork: target.endpoint.close }), ...(process.platform === "win32" && { companion: started }) });
    return { commandId };
  }

  /**
   * 取到目前为止的输出，游标是 stdout 的字节位置。
   *
   * 交互进程的读**放掉**确认过的：游标之前的 stdout、交出去过的 stderr（`HP-27`）。给了 `waitMs` 且
   * 游标之后还没有新输出、进程也没结束时，等到有新输出、结束、关掉或到点再读（只对交互进程）。
   */
  async readBackground(commandId: string, cursor = 0, waitMs?: number, stderrCursor?: number): Promise<BackgroundOutput> {
    const held = this.background.get(commandId);
    if (held === undefined) {
      throw this.noSuchBackground(commandId);
    }
    const errorFrom = () => stderrCursor ?? (held.interactive ? held.stderrMark : 0);
    if (held.interactive) {
      const fresh = () => held.done || held.closed === true ||
        held.stdout.readableEnd > cursor || held.stderr.readableEnd > errorFrom();
      if (waitMs !== undefined && waitMs > 0 && !fresh()) await waitForOutput(held, waitMs, fresh);
    }
    const out = held.stdout.read(cursor, held.done);
    const err = held.stderr.read(errorFrom(), held.done);
    if (held.interactive) {
      held.stdout.release(Math.min(cursor + out.skipped, out.next));
      if (stderrCursor !== undefined) held.stderr.release(Math.min(stderrCursor + err.skipped, err.next));
    }
    if (held.interactive && stderrCursor === undefined) {
      held.stderrMark = err.next;
      held.stderr.release(err.next);
    }
    const slice: BackgroundOutput = {
      stdout: out.text,
      stderr: err.text,
      cursor: out.next,
      stderrCursor: err.next,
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
    return this.dispatch("interactive", request, (target, snapshot, sandboxed) => this.spawnInteractive(snapshot, target, sandboxed));
  }

  private spawnInteractive(request: InteractiveRequest, target: LaunchTarget, sandboxed?: StartedChild) {
    const sessionId = request.commandId ?? `pty-${randomBytes(6).toString("hex")}`;
    const held = this.newBackground(true);
    let stdin: ChildProcess["stdin"] = null;
    const started = this.spawnFor(target, request, sessionId, held, (pipe) => {
      stdin = pipe;
      stdin?.on("error", () => {});
    }, sandboxed);
    if (started === undefined) {
      throw createPrologueError("COMMAND_FAILED", "That interactive process could not be started.");
    }
    this.released.delete(sessionId);
    this.background.set(sessionId, held);
    this.interactive.set(sessionId, stdin);
    this.trackRunning(sessionId, { pid: started.pid, cancelled: false, timedOut: false, ...(request.program && { endsWithInput: true }), ...(target.endpoint && { closeNetwork: target.endpoint.close }), ...(process.platform === "win32" && { companion: started }) });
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
    const held = this.background.get(sessionId);
    const input = this.interactive.get(sessionId);
    if (held && !held.done && input && this.running.get(sessionId)?.endsWithInput) {
      this.interactive.set(sessionId, null);
      input.end();
      await endedWithin(held, EXIT_GRACE_MS);
      input.destroy();
    }
    // 已经关掉的再关一次**不是错误**。
    if (this.interactive.has(sessionId)) await this.cancelCommand(sessionId);
    this.interactive.get(sessionId)?.destroy();
    this.interactive.delete(sessionId);
    if (held !== undefined) {
      held.closed = true;
      // V-P1-08：不在这里同步伪造 `done = true`；等子进程真正退出且 stdout/stderr 管道排空
      // 由 `child.on("close")` 落成 `done = true`（仅在脱组子孙久占管道时按 `EXIT_GRACE_MS` 兜底收口）。
      if (!held.done) {
        held.cancelled = true;
        await endedWithin(held, EXIT_GRACE_MS);
        if (!held.done) {
          this.untrackRunning(sessionId);
          settleBackground(held, held.exitCode);
        }
      }
      // 最后一段早已交出去过（读到过 `done`）就不再留着；否则留到关掉之后那一次读（见 `readBackground`）。
      if (held.doneSeen === true) this.background.delete(sessionId);
    }
  }

  /**
   * The person changed their informed decision to run commands without OS isolation. It applies to every dispatch that follows;
   * withdrawing it on a Host without isolation also stops every command still being prepared or running here, since each of them
   * runs without it (revoked authority stops what it allowed). Where isolation works the decision changes nothing.
   */
  async setUnisolatedConsent(approved: boolean): Promise<void> {
    this.isolation.setConsent(approved);
    if (approved || this.isolation.capability !== "absent") return;
    for (const id of [...this.preparing.keys(), ...this.running.keys()]) await this.cancelCommand(id);
  }

  /**
   * 掐掉一条还在跑的命令。**整棵树一起**。
   *
   * 已经跑完的就是跑完了——`false` 不是失败，是「没有可掐的」。
   */
  async cancelCommand(commandId: string): Promise<boolean> {
    const pending = this.preparing.get(commandId);
    if (pending) {
      if (pending.signal.aborted) return false;
      pending.abort(createPrologueError("CANCELLED", "The command was cancelled before dispatch."));
      return true;
    }
    const held = this.running.get(commandId);
    if (held === undefined) {
      return false;
    }
    if (held.cancelled && held.pid === undefined) {
      // 已经掐过、进程也已经不在了。**重复取消无重复动作。**
      return false;
    }
    held.closeNetwork?.();
    held.cancelled = true;
    const pid = held.pid;
    held.pid = undefined;
    if (pid !== undefined) {
      try {
        if (held.companion) held.companion.kill(); else process.kill(-pid, "SIGKILL");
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
    return this.dispatch("run", request, (target, snapshot, sandboxed) => this.spawnForeground(snapshot, target, onProgress, sandboxed));
  }

  private spawnForeground(request: CommandRequest, target: LaunchTarget, onProgress?: (progress: CommandProgress) => void, sandboxed?: StartedChild) {
    const commandId = request.commandId;
    const entry: RunningCommand = { pid: undefined, cancelled: false, timedOut: false };
    if (commandId !== undefined) {
      // **先占位子再 spawn**：取消盖得住「进程刚起来、id 还没登记」那一瞬。
      if (target.endpoint) entry.closeNetwork = target.endpoint.close;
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
        target.endpoint?.close();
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

      const child = sandboxed?.child ?? spawnChild(target, request, false);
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
      if (process.platform === "win32") entry.companion = child;
      if (commandId !== undefined) {
        entry.group = pid;
        endWithHost(pid);
      }
      const pgid = pid;

      /** 杀整棵树：负 pid 指的是整个进程组。直系已回收且组已空时绝不再发信号（`HS-09`）。 */
      const killTree = (): void => {
        if (reaped && !groupAlive(pgid)) {
          return;
        }
        try {
          if (entry.companion) entry.companion.kill(); else process.kill(-pgid, "SIGKILL");
        } catch {
          // 组已经没了（自己退干净了）。**不是错误。**
        }
      };

      progress?.started();
      child.stdout?.on("data", (chunk: Buffer) => { stdout.push(chunk); progress?.add("stdout", chunk); });
      receiveStderr(child, target, chunk => { stderr.push(chunk); progress?.add("stderr", chunk); }, sandboxed);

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
          if ((process.platform === "win32" ? childClosed : !groupAlive(pgid)) || Date.now() - killWaitStarted > 2_000) {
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
          // A standalone consumer awaiting this receipt still needs this event loop.
        }
      };

      entry.onCancel = () => {
        if (reaped) killTree();
        checkOrPoll();
      };

      /*
       * 命令时限来自请求（模型的 `run-command` 是调用期限，可以配得很大）。原生 `setTimeout` 过了 2^31-1 ms 会在约 1 ms
       * 后就响，命令一起来就被当成超时掐掉：用分段的定时器，到点才响。
       */
      const disarmTimer = armBoundedTimeout(Math.max(request.timeoutMs, 1), () => {
        if (settled || entry.cancelled) {
          return;
        }
        target.endpoint?.close();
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
