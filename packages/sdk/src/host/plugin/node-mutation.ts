import { spawn, type ChildProcess } from "node:child_process";
import {
  closeSync,
  constants as fsConstants,
  fchmodSync,
  readdirSync,
  writeFileSync,
  existsSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createPrologueError } from "../../kernel/core/index.js";
import {
  normalizeSandboxGrants,
  patchBaseUnchanged,
  type BackgroundOutput,
  type CheckpointSummary,
  type CommandReceipt,
  type CommandRequest,
  type PatchProposal,
  type PatchReceipt,
  type PathChangeReceipt,
  type RewindPreview,
} from "../core/index.js";

/** 命令输出上限。超了截断并标明，不把整份日志塞回内存。按**字节**计。 */
const MAX_OUTPUT_BYTES = 64 * 1024;

function groupAlive(pid: number | undefined): boolean {
  if (pid === undefined) {
    return false;
  }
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
 * 一份检查点。**只记路径和原文**，不整树拷贝——
 * 只有被这次补丁碰过的文件才需要能回退。
 */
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

interface Checkpoint {
  readonly id: string;
  /**
   * Host 私有目录身份。由当前规范路径和设备 / inode 得出，
   * **不是**短期授权 id。缺了就不匹配，不猜测。
   */
  readonly directoryIdentity: string | undefined;
  /** 相对路径 → 应用前的内容。`undefined` 表示当时不存在。 */
  readonly before: Map<string, string | undefined>;
  /** 哪个 Session 打的。跨 Session 隔离按它。 */
  readonly sessionId: string | undefined;
  /** 哪一次 Run 打的。按消息回退按它挑。 */
  readonly runId: string | undefined;
  readonly takenAtMs: number;
}

/**
 * Every Host in this process with commands still running. When the process exits — a service stopped without closing
 * its Runtime — their process groups go with it: a command left running in the background must not outlive the
 * process that watches it (there would be no one to read it, stop it, or say how it ended).
 */
const LIVE_MUTATIONS = new Set<NodeMutation>();
let stopsOnExit = false;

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
    LIVE_MUTATIONS.add(this);
    if (!stopsOnExit) {
      stopsOnExit = true;
      process.once("exit", () => { for (const one of LIVE_MUTATIONS) one.stopAllNow(); });
    }
  }

  /** Stop every process group still running, at once (process exit: nothing can be awaited). */
  stopAllNow(): void {
    for (const run of this.running.values()) {
      if (run.pid === undefined) continue;
      try { process.kill(-run.pid, "SIGTERM"); } catch { /* already gone */ }
    }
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
          id?: unknown;
          directoryIdentity?: unknown;
          sessionId?: unknown;
          runId?: unknown;
          takenAtMs?: unknown;
          before?: unknown;
        };
        if (typeof held.id !== "string" || held.id.length < 1 || !Array.isArray(held.before)) {
          continue;
        }
        const before = new Map<string, string | undefined>();
        let malformed = false;
        for (const row of held.before) {
          // 只有明确的 `null` 表示当时不存在，只有字符串是原文。
          // 缺第二项、对象或其他类型都让整份记录不可用，不把坏值当成缺失。
          if (!Array.isArray(row) || typeof row[0] !== "string" || row.length < 2) {
            malformed = true;
            break;
          }
          const text = row[1];
          if (text === null) {
            before.set(row[0], undefined);
          } else if (typeof text === "string") {
            before.set(row[0], text);
          } else {
            malformed = true;
            break;
          }
        }
        if (malformed) {
          continue;
        }
        this.checkpoints.set(held.id, {
          id: held.id,
          // 旧记录没有身份：留下文件，但不匹配任何当前授权。
          directoryIdentity:
            typeof held.directoryIdentity === "string" && held.directoryIdentity.length > 0
              ? held.directoryIdentity
              : undefined,
          sessionId: typeof held.sessionId === "string" ? held.sessionId : undefined,
          runId: typeof held.runId === "string" ? held.runId : undefined,
          takenAtMs: typeof held.takenAtMs === "number" ? held.takenAtMs : 0,
          before,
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
        directoryIdentity: checkpoint.directoryIdentity,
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

  /** 当前授权必须有效；身份只从这一次解析到的根上取。 */
  private identityFor(rootId: string): string {
    return directoryIdentity(this.resolve(rootId, "."));
  }

  async listCheckpoints(rootId: string, sessionId?: string): Promise<CheckpointSummary[]> {
    const identity = this.identityFor(rootId);
    return [...this.checkpoints.values()]
      .filter((one) => one.directoryIdentity === identity)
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

  async previewRewind(
    rootId: string,
    checkpointId: string,
    options: {
      sessionId?: string;
      includeContents?: boolean;
      maxBytes?: number;
    } = {},
  ): Promise<RewindPreview> {
    const identity = this.identityFor(rootId);
    const held = this.checkpoints.get(checkpointId);
    if (held === undefined || held.directoryIdentity !== identity) {
      throw createPrologueError(
        "CHECKPOINT_NOT_FOUND",
        "That checkpoint is not available for this authorized root.",
      );
    }
    if (options.sessionId !== undefined && held.sessionId !== options.sessionId) {
      throw createPrologueError(
        "CHECKPOINT_NOT_FOUND",
        "That checkpoint is not available for this session.",
      );
    }
    return this.previewHeld(rootId, held, options);
  }

  private previewHeld(
    rootId: string,
    held: Checkpoint,
    options: {
      includeContents?: boolean;
      maxBytes?: number;
    },
  ): RewindPreview {
    const includeContents = options.includeContents === true;
    if (includeContents) {
      const maxBytes = options.maxBytes;
      if (typeof maxBytes !== "number" || !Number.isInteger(maxBytes) || maxBytes < 1) {
        throw createPrologueError(
          "WORKSPACE_READ_FAILED",
          "A reviewable rewind preview needs a positive maxBytes limit.",
        );
      }
    }
    const files = [...held.before].map(([path, before]) => {
      const absolute = this.resolve(rootId, path);
      const current = inspectRegularUtf8(absolute);
      const restoredExists = before !== undefined;
      const restoredText = before ?? "";
      const row: RewindPreview["files"][number] = {
        path,
        current: current.exists ? digestOrUndefined(current.text) : undefined,
        restored: restoredExists ? digestOrUndefined(restoredText) : undefined,
        ...(includeContents
          ? {
              contents: {
                current: { exists: current.exists, text: current.exists ? current.text : "" },
                restored: { exists: restoredExists, text: restoredText },
              },
            }
          : {}),
      };
      return row;
    });
    if (includeContents) {
      const payload = Buffer.from(
        JSON.stringify(files.map((one) => one.contents)),
        "utf8",
      );
      if (payload.byteLength > (options.maxBytes as number)) {
        throw createPrologueError(
          "WORKSPACE_TOO_LARGE",
          `That rewind review exceeds the ${options.maxBytes}-byte limit; nothing can be approved.`,
        );
      }
    }
    return {
      checkpointId: held.id,
      files,
      sessionId: held.sessionId,
      runId: held.runId,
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
        stdin = child.stdin;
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

  /**
   * 临时文件 + fsync + 原子改名。写一半不会让原文变坏。
   * 改已有文件时沿用它原来的权限（可执行的脚本改完仍可执行）；新文件按普通文件的默认权限（0666 减去 umask）。
   */
  private write(absolute: string, text: string): number {
    mkdirSync(dirname(absolute), { recursive: true });
    const temp = `${absolute}.${randomBytes(6).toString("hex")}.tmp`;
    const bytes = Buffer.from(text, "utf8");
    let mode: number | undefined;
    try {
      mode = statSync(absolute).mode & 0o7777;
    } catch {
      mode = undefined;
    }
    try {
      const handle = openSync(temp, "wx", mode ?? 0o666);
      try {
        if (mode !== undefined) fchmodSync(handle, mode);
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
      let current: string | undefined;
      try {
        current = readFileSync(absolute, "utf8");
      } catch (error) {
        const code = (error as { code?: string } | undefined)?.code;
        if (code !== "ENOENT") {
          throw createPrologueError(
            "WORKSPACE_READ_FAILED",
            "The current file could not be read; the patch was not applied.",
          );
        }
      }

      // 分开核对存在性和正文。空文件不是不存在；读失败不是缺失。
      // 这一刻的磁盘才是真值，准备时读到的只是当时的样子。
      if (!patchBaseUnchanged(current, proposal)) {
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
        directoryIdentity: this.identityFor(proposal.rootRef.id),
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
        directoryIdentity: this.identityFor(input.rootRef.id),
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
    sessionId?: string;
  }): Promise<{ restored: readonly string[] }> {
    return this.serialize(async () => {
      const identity = this.identityFor(input.rootRef.id);
      const held = this.checkpoints.get(input.checkpointId);
      if (held === undefined || held.directoryIdentity !== identity) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this authorized root.",
        );
      }
      if (input.sessionId !== undefined && held.sessionId !== input.sessionId) {
        throw createPrologueError(
          "CHECKPOINT_NOT_FOUND",
          "That checkpoint is not available for this session.",
        );
      }
      const planned: { path: string; absolute: string; before: string | undefined }[] = [];
      for (const [path, before] of held.before) {
        const absolute = this.resolve(input.rootRef.id, path);
        inspectRegularUtf8(absolute);
        planned.push({ path, absolute, before });
      }
      if (input.expectPreview !== undefined) {
        const now = this.previewHeld(input.rootRef.id, held, {});
        if (now.fingerprint !== input.expectPreview) {
          throw createPrologueError(
            "CHECKPOINT_STALE",
            "The files changed since that rewind was previewed; nothing was written. Preview again.",
          );
        }
      }
      const restored: string[] = [];
      let started = false;
      try {
        for (const one of planned) {
          if (one.before === undefined) {
            try {
              rmSync(one.absolute);
            } catch (error) {
              const code = (error as { code?: string } | undefined)?.code;
              if (code !== "ENOENT") {
                throw createPrologueError(
                  "PATCH_APPLY_FAILED",
                  `"${one.path}" could not be removed; rewind did not finish.`,
                );
              }
            }
          } else {
            this.write(one.absolute, one.before);
          }
          started = true;
          restored.push(one.path);
        }
      } catch (error) {
        if (started) {
          throw createPrologueError(
            "EFFECT_RECONCILE_REQUIRED",
            "Rewind started writing targets but could not confirm the whole batch.",
          );
        }
        throw error;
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

    // 环境变量白名单。名单之外一律不给——继承整个 env 等于把
    // 密钥和路径全交出去。
    const env: Record<string, string> = {};
    for (const name of request.envAllowlist) {
      const value = process.env[name];
      if (value !== undefined) {
        env[name] = value;
      }
    }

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

    return new Promise<CommandReceipt>((resolve) => {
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
      entry.pid = pid;
      const pgid = pid;

      /** 杀整棵树：负 pid 指的是整个进程组。 */
      const killTree = (): void => {
        if (pgid === undefined) {
          child.kill("SIGKILL");
          return;
        }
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

/**
 * 回退预检用的当前正文。读错误不是不存在；链接、目录、非文本各自失败。
 */
function inspectRegularUtf8(absolute: string): { exists: boolean; text: string } {
  let handle: number;
  try {
    handle = openSync(absolute, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (error) {
    const code = (error as { code?: string } | undefined)?.code;
    if (code === "ENOENT") {
      return { exists: false, text: "" };
    }
    if (code === "ELOOP") {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    throw createPrologueError("WORKSPACE_READ_FAILED", "The current file could not be read.");
  }
  try {
    const st = fstatSync(handle);
    if (st.isDirectory()) {
      throw createPrologueError(
        "WORKSPACE_IS_DIRECTORY",
        "That path is a directory; list it instead of reading it.",
      );
    }
    if (!st.isFile()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be read.");
    }
    const buf = Buffer.alloc(st.size);
    let filled = 0;
    while (filled < st.size) {
      const n = readSync(handle, buf, filled, st.size - filled, filled);
      if (n === 0) {
        break;
      }
      filled += n;
    }
    const bytes = buf.subarray(0, filled);
    if (bytes.includes(0)) {
      throw createPrologueError(
        "WORKSPACE_NOT_TEXT",
        "That file is not text; it cannot be reviewed for rewind.",
      );
    }
    try {
      return { exists: true, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    } catch {
      throw createPrologueError(
        "WORKSPACE_NOT_TEXT",
        "That file is not text; it cannot be reviewed for rewind.",
      );
    }
  } finally {
    closeSync(handle);
  }
}

/** 摘要，或者「当时没有这个文件」。**两者不能混**：一个是内容，一个是不存在。 */
function digestOrUndefined(text: string | undefined): string | undefined {
  return text === undefined ? undefined : createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Host 私有目录身份：规范路径 + 设备 / inode。
 * 不进回执、事件或错误；缺身份的旧记录不能靠旧 id 或路径后缀猜回来。
 */
function directoryIdentity(rootPath: string): string {
  let canonical: string;
  try {
    canonical = realpathSync(rootPath);
  } catch {
    throw createPrologueError("ROOT_NOT_FOUND", "Authorized root is not available.");
  }
  let st: ReturnType<typeof statSync>;
  try {
    st = statSync(canonical);
  } catch {
    throw createPrologueError("ROOT_NOT_FOUND", "Authorized root is not available.");
  }
  if (!st.isDirectory()) {
    throw createPrologueError("ROOT_NOT_FOUND", "Authorized root is not available.");
  }
  return createHash("sha256").update(`${canonical}\0${st.dev}:${st.ino}`).digest("hex");
}

/** 预览指纹。要的是「变没变」，不是密码学强度。 */
function hashOf(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}
