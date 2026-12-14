/**
 * 检查点：每次写之前把「应用前的内容」记下来，回退按它写回去。
 *
 * 拥有：检查点索引（内存 + 落盘）、目录身份、列出与回退预览。
 * 不拥有：怎么写盘、怎么排队——那是 `NodeMutation`（补丁、删挪、回退落盘）。
 *
 * **检查点绑定的是目录身份，不是授权 id**：重启或重新授权之后，认的仍是同一个目录。
 */

import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
  type BigIntStats,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createPrologueError, decodeBase64 } from "../../kernel/core/index.js";
import type { CheckpointSummary, RewindPreview } from "../core/index.js";

/** 应用前的文件快照：文本直接存字符串，二进制以 `{ base64 }` 原样保存，避免 `changePath` 损坏或丢失二进制字节。 */
export type BeforeSnapshot = string | { readonly base64: string };

export function snapshotFromBytes(bytes: Buffer): BeforeSnapshot {
  if (!bytes.includes(0)) {
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      // 非 UTF-8，按原始字节保存。
    }
  }
  return { base64: bytes.toString("base64") };
}

export function snapshotToBytes(snapshot: BeforeSnapshot): Buffer {
  if (typeof snapshot === "string") {
    return Buffer.from(snapshot, "utf8");
  }
  try {
    return Buffer.from(decodeBase64(snapshot.base64));
  } catch {
    throw createPrologueError("PATCH_APPLY_FAILED", "The checkpoint snapshot could not be decoded.");
  }
}

function snapshotToText(snapshot: BeforeSnapshot): string {
  if (typeof snapshot === "string") {
    return snapshot;
  }
  throw createPrologueError(
    "WORKSPACE_NOT_TEXT",
    "That file is not text; it cannot be reviewed for rewind.",
  );
}

/**
 * 一份检查点。**只记路径和原文或原字节**，不整树拷贝——
 * 只有被这次补丁或删挪碰过的文件才需要能回退。
 */
interface Checkpoint {
  readonly id: string;
  /**
   * Host 私有目录身份。由当前规范路径和设备 / inode 得出，
   * **不是**短期授权 id。缺了就不匹配，不猜测。
   */
  readonly directoryIdentity: string | undefined;
  /** 相对路径 → 应用前的内容。`undefined` 表示当时不存在。 */
  readonly before: Map<string, BeforeSnapshot | undefined>;
  /** 哪个 Session 打的。跨 Session 隔离按它。 */
  readonly sessionId: string | undefined;
  /** 哪一次 Run 打的。按消息回退按它挑。 */
  readonly runId: string | undefined;
  readonly takenAtMs: number;
}

export class NodeCheckpoints {
  private readonly checkpoints = new Map<string, Checkpoint>();
  /**
   * 检查点索引落在哪。**重启之后还在**——不落盘的话，「上次那笔写入
   * 对应哪个检查点」在重启后就永远答不上来，而那正是人最想回退的时候。
   *
   * 存的是**应用前的内容本身**，不是一个引用：回退要靠它把文件写回去，
   * 而那份内容此刻已经不在盘上任何地方了。
   */
  private checkpointDir: string | undefined;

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
        const before = new Map<string, BeforeSnapshot | undefined>();
        let malformed = false;
        for (const row of held.before) {
          // 只有明确的 `null` 表示当时不存在，字符串是原文，`{ base64 }` 是原字节。
          // 缺第二项或其他类型都让整份记录不可用，不把坏值当成缺失。
          if (!Array.isArray(row) || typeof row[0] !== "string" || row.length < 2) {
            malformed = true;
            break;
          }
          const value = row[1];
          if (value === null) {
            before.set(row[0], undefined);
          } else if (typeof value === "string") {
            before.set(row[0], value);
          } else if (
            typeof value === "object" &&
            value !== null &&
            typeof (value as { base64?: unknown }).base64 === "string"
          ) {
            const rawBase64 = (value as { base64: string }).base64;
            try {
              decodeBase64(rawBase64);
            } catch {
              malformed = true;
              break;
            }
            before.set(row[0], { base64: rawBase64 });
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

  remember(checkpoint: Checkpoint): void {
    const dir = this.checkpointDir;
    if (dir !== undefined) {
      try {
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
            before: [...checkpoint.before].map(([path, snap]) => [path, snap ?? null]),
          }),
          "utf8",
        );
      } catch {
        throw createPrologueError("PATCH_APPLY_FAILED", "The checkpoint could not be written to disk.");
      }
    }
    this.checkpoints.set(checkpoint.id, checkpoint);
  }

  /** 写入/重命名/删除失败时撤掉刚刚预记的检查点，避免在内存和磁盘留下幽灵检查点。 */
  forget(checkpointId: string): void {
    this.checkpoints.delete(checkpointId);
    const dir = this.checkpointDir;
    if (dir === undefined) {
      return;
    }
    try {
      rmSync(join(dir, `${checkpointId}.json`), { force: true });
    } catch {
      // 清不掉不掩盖原始写入错误。
    }
  }

  /** 当前授权必须有效；身份只从这一次解析到的根上取。 */
  identityFor(rootId: string): string {
    return directoryIdentity(this.resolve(rootId, "."));
  }

  /** 按 id 取一份检查点。归属（目录身份、Session）由调用方核。 */
  get(checkpointId: string): Checkpoint | undefined {
    return this.checkpoints.get(checkpointId);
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

  previewHeld(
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
      if (includeContents) {
        const current = inspectRegularUtf8(absolute);
        const restoredExists = before !== undefined;
        const restoredText = before === undefined ? "" : snapshotToText(before);
        const row: RewindPreview["files"][number] = {
          path,
          current: current.exists ? digestBytes(Buffer.from(current.text, "utf8")) : undefined,
          restored: before === undefined ? undefined : digestBytes(snapshotToBytes(before)),
          contents: {
            current: { exists: current.exists, text: current.exists ? current.text : "" },
            restored: { exists: restoredExists, text: restoredText },
          },
        };
        return row;
      }
      const current = inspectRegularBytes(absolute);
      const restored = before === undefined ? undefined : snapshotToBytes(before);
      const row: RewindPreview["files"][number] = {
        path,
        current: current.exists ? digestBytes(current.bytes) : undefined,
        restored: restored === undefined ? undefined : digestBytes(restored),
        byteLengths: { current: current.exists ? current.bytes.length : null, restored: restored?.length ?? null },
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
      fingerprint: digestBytes(Buffer.from(JSON.stringify(files.map(one => [one.path, one.current, one.restored])))),
    };
  }
}

/**
 * 按原字节检查常规文件（`O_NOFOLLOW`；在无 `O_NOFOLLOW` 的平台如 Windows 上先 `lstatSync` 拒绝符号链接并在打开后校验句柄一致性）：
 * 不存在返回 `{ exists: false }`，链接、目录、不可读各自失败。
 */
export function inspectRegularBytes(
  absolute: string,
): { exists: false } | { exists: true; bytes: Buffer } {
  return inspectRegularBytesWithFlags(absolute, fsConstants.O_NOFOLLOW ?? 0);
}

/** @internal 供单测在 Unix 上直接覆盖无 `O_NOFOLLOW`（Windows）回退路径。 */
export function inspectRegularBytesWithFlags(
  absolute: string,
  noFollowFlag: number,
): { exists: false } | { exists: true; bytes: Buffer } {
  const hasNoFollow = noFollowFlag !== 0;
  let preStat: BigIntStats | undefined;
  if (!hasNoFollow) {
    try {
      preStat = lstatSync(absolute, { bigint: true });
    } catch (error) {
      if ((error as { code?: string } | undefined)?.code === "ENOENT") {
        return { exists: false };
      }
      throw createPrologueError("WORKSPACE_READ_FAILED", "The current file could not be read.");
    }
    if (preStat.isSymbolicLink()) {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    if (preStat.isDirectory()) {
      throw createPrologueError(
        "WORKSPACE_IS_DIRECTORY",
        "That path is a directory; list it instead of reading it.",
      );
    }
    if (!preStat.isFile()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be read.");
    }
  }
  let handle: number;
  try {
    handle = openSync(absolute, hasNoFollow ? fsConstants.O_RDONLY | noFollowFlag : fsConstants.O_RDONLY);
  } catch (error) {
    const code = (error as { code?: string } | undefined)?.code;
    if (code === "ENOENT") {
      return { exists: false };
    }
    if (code === "ELOOP") {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    throw createPrologueError("WORKSPACE_READ_FAILED", "The current file could not be read.");
  }
  try {
    const st = fstatSync(handle, { bigint: true });
    if (!hasNoFollow) {
      let postStat: BigIntStats;
      try {
        postStat = lstatSync(absolute, { bigint: true });
      } catch {
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
      if (
        postStat.isSymbolicLink() ||
        preStat === undefined ||
        st.dev !== preStat.dev ||
        st.ino !== preStat.ino ||
        postStat.dev !== st.dev ||
        postStat.ino !== st.ino
      ) {
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
    }
    if (st.isDirectory()) {
      throw createPrologueError(
        "WORKSPACE_IS_DIRECTORY",
        "That path is a directory; list it instead of reading it.",
      );
    }
    if (!st.isFile()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be read.");
    }
    const size = Number(st.size);
    const buf = Buffer.alloc(size);
    let filled = 0;
    while (filled < size) {
      const n = readSync(handle, buf, filled, size - filled, filled);
      if (n === 0) {
        break;
      }
      filled += n;
    }
    return { exists: true, bytes: buf.subarray(0, filled) };
  } finally {
    closeSync(handle);
  }
}

/**
 * 回退预检用的当前正文。读错误不是不存在；链接、目录、非文本各自失败。
 */
export function inspectRegularUtf8(absolute: string): { exists: boolean; text: string } {
  const inspected = inspectRegularBytes(absolute);
  if (!inspected.exists) {
    return { exists: false, text: "" };
  }
  if (inspected.bytes.includes(0)) {
    throw createPrologueError(
      "WORKSPACE_NOT_TEXT",
      "That file is not text; it cannot be reviewed for rewind.",
    );
  }
  try {
    return { exists: true, text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(inspected.bytes) };
  } catch {
    throw createPrologueError(
      "WORKSPACE_NOT_TEXT",
      "That file is not text; it cannot be reviewed for rewind.",
    );
  }
}

function digestBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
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
