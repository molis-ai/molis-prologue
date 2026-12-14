import { MEDIA_SNIFF_BYTES, sniffMediaType } from "../../kernel/core/index.js";
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { IntakeReceipt, IntakeSource } from "../core/index.js";
import type { NodeWorkspace } from "./node-workspace.js";

const STAGE_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** 这个 pid 的进程还在吗。没权限发信号（`EPERM`）也算在。 */
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: string } | undefined)?.code === "EPERM";
  }
}

function safeIntakeFile(dir: string, stageId: string): string {
  if (typeof stageId !== "string" || !STAGE_ID.test(stageId)) {
    throw createPrologueError("RESOURCE_INTAKE_DENIED", "That intake stage id is invalid.");
  }
  const target = resolve(dir, stageId);
  if (dirname(target) !== resolve(dir)) {
    throw createPrologueError("RESOURCE_INTAKE_DENIED", "That intake stage id escapes the intake store.");
  }
  return target;
}

/** 一次搬多少。**整份从不同时在内存里**——这就是「界面不持有整图」的做法。 */
const COPY_CHUNK = 64 * 1024;

/*
 * 暂存的字节**在盘上是密文**，而且每一份自己一把密钥。
 *
 * 两条要求逼出这个设计：敏感正文进 Host 之后不能以明文躺在磁盘上；
 * 「销毁**先废这一条的密钥**」——共享一把密钥的话，毁一条等于毁全部。
 *
 * 布局按定长块：`[12 字节 nonce][密文][16 字节 tag]`，每块明文最多
 * `COPY_CHUNK`。切块是因为读取要能按偏移来——GCM 认证的是整条消息，
 * 不切块就没法从中间读起。
 */
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const BLOCK_BYTES = NONCE_BYTES + COPY_CHUNK + TAG_BYTES;

/** A filesystem write can complete with fewer bytes than requested. */
function writeChunk(fd: number, bytes: Uint8Array): void {
  let offset = 0;
  while (offset < bytes.byteLength) {
    const count = writeSync(fd, bytes, offset, bytes.byteLength - offset);
    if (!count) throw createPrologueError("RESOURCE_INTAKE_DENIED", "The Host could not store the entire chunk.");
    offset += count;
  }
}

interface OpenSource {
  readonly rootId: string;
  readonly path: string;
  readonly byteLength: number;
  readonly digest: string;
  readonly mediaType: string;
}

/**
 * Node Host 的本机吸入。
 *
 * 字节走 `源文件句柄 → 64KB 缓冲 → 暂存文件句柄`，域代码一个字节都拿不到。
 *
 * **诚实的边界说明**：Node Host 里「Host」和「界面」是同一个进程，所以
 * 「零字节」在这里是**合同性质**——公开面从不交出字节。只有桌面 Host
 * 才让它同时成为**进程性质**。不要把这两件事说成一回事。
 */
export class NodeIntake {
  private readonly sources = new Map<string, OpenSource>();
  private readonly staged = new Map<string, string>();
  private readonly published = new Map<string, string | undefined>();

  /**
   * 这一台 Host 自己的暂存目录：`intake/<pid>-<随机>/`。密钥只在进程内存里，进程一退，它留下的暂存
   * 就再也解不开——所以**启动时清掉已经不在的进程留下的那些**（`HP-25`），活着的别的进程（同一个落盘
   * 位置的另一个窗口）的不碰。
   */
  private readonly instance: string;

  constructor(
    private readonly workspace: NodeWorkspace,
    root: string,
  ) {
    const intake = join(root, "intake");
    this.instance = join(intake, `${String(process.pid)}-${randomBytes(6).toString("hex")}`);
    let names: string[] = [];
    try {
      names = readdirSync(intake);
    } catch {
      return;
    }
    for (const name of names) {
      const pid = /^(\d+)-[0-9a-f]+$/.exec(name)?.[1];
      if (pid !== undefined && !processAlive(Number(pid))) rmSync(join(intake, name), { recursive: true, force: true });
    }
  }

  private dir(kind: "staged" | "published"): string {
    const path = join(this.instance, kind);
    try { mkdirSync(path, { recursive: true, mode: 0o700 }); }
    catch { throw createPrologueError("RESOURCE_INTAKE_DENIED", "The Host could not prepare resource storage."); }
    return path;
  }

  private file(kind: "staged" | "published", stageId: string): string {
    return safeIntakeFile(this.dir(kind), stageId);
  }

  /**
   * 每一份暂存自己那把密钥。**只在进程内存里。**
   *
   * 不落盘是有意的：落了盘就得再回答「那把密钥用什么保护」，而这一册
   * 要的只是「销毁之后那份内容再也读不出来」。进程退出等同于全部销毁，
   * 和「一次性授权进程退出即失效」是同一条口径。
   */
  private readonly keys = new Map<string, Buffer>();

  /** 把一整块明文封成 `[nonce][密文][tag]`。 */
  private seal(key: Buffer, plain: Buffer): Buffer {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([nonce, body, cipher.getAuthTag()]);
  }

  /** 拆一块。tag 对不上就抛——**不返回「尽力解出来的一半」**。 */
  private unseal(key: Buffer, block: Buffer): Buffer {
    const nonce = block.subarray(0, NONCE_BYTES);
    const tag = block.subarray(block.byteLength - TAG_BYTES);
    const body = block.subarray(NONCE_BYTES, block.byteLength - TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  }

  /**
   * 销毁一份暂存：**先废密钥，再删文件**。
   *
   * 顺序是重点。先删文件的话，删到一半崩溃会留下一份还能解的密文；
   * 先废密钥则即使文件残留也读不出来——那才叫销毁。
   */
  private destroy_one(stageId: string): { readonly destroyed: true } {
    const key = this.keys.get(stageId);
    if (key !== undefined) {
      key.fill(0);
      this.keys.delete(stageId);
    }
    for (const kind of ["staged", "published"] as const) {
      rmSync(this.file(kind, stageId), { force: true });
    }
    // Keep the reservation if unlink failed, so a later discard can retry safely.
    this.staged.delete(stageId);
    this.published.delete(stageId);
    return { destroyed: true };
  }

  async open(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
    readonly maxBytes: number;
  }): Promise<IntakeSource> {
    // 越根和符号链接逃逸在这里就失败——**一个字节都还没搬**。
    const opened = this.workspace.openForIntake(input.rootRef, input.path);
    // 体积用 fstat 判，**在读第一个字节之前**。签发要算摘要，先整份读一遍
    // 再说「太大了」等于让一个超大文件白占一次全盘读。
    if (opened.byteLength > input.maxBytes) {
      closeSync(opened.handle);
      throw createPrologueError(
        "RESOURCE_LIMIT_EXCEEDED",
        `That file is larger than the ${input.maxBytes} byte per-item limit; nothing was read.`,
      );
    }
    const hash = createHash("sha256");
    const buffer = Buffer.alloc(COPY_CHUNK);
    let mediaType = "application/octet-stream";
    try {
      let offset = 0;
      for (;;) {
        // 只读到 fstat 报的长度为止：签发之后文件再长，也不跟着读到 EOF（那一份在暂存时按长度不符拒）。
        const want = Math.min(COPY_CHUNK, opened.byteLength - offset);
        const got = want <= 0 ? 0 : readSync(opened.handle, buffer, 0, want, offset);
        if (got <= 0) {
          break;
        }
        if (offset === 0) {
          /*
           * 认不出来回 `application/octet-stream`——**吸入这一侧要一个
           * 答案**：Host 的合同里 `mediaType` 是必填的。认这件事本身
           * 归 `kernel`，一份定义两处用。
           */
          mediaType = sniffMediaType(buffer.subarray(0, got)) ?? "application/octet-stream";
        }
        hash.update(buffer.subarray(0, got));
        offset += got;
      }
    } finally {
      closeSync(opened.handle);
    }
    const digest = hash.digest("hex");
    const id = `src-${randomUUID()}`;
    this.sources.set(id, {
      rootId: input.rootRef.id,
      path: input.path,
      byteLength: opened.byteLength,
      digest,
      mediaType,
    });
    return { ref: mintRef("intake-source", id), byteLength: opened.byteLength, digest, mediaType };
  }

  async stage(input: {
    readonly source: ExactRef<"intake-source">;
    readonly stageId: string;
  }): Promise<IntakeReceipt> {
    const held = input.source.kind === "intake-source" && input.source.revision === 1
      ? this.sources.get(input.source.id) : undefined;
    if (held === undefined) {
      throw createPrologueError("RESOURCE_INTAKE_DENIED", "That intake source is not open.");
    }
    // 先校验 stageId 合法性与唯一性，再打开源文件句柄，避免校验失败导致 FD 泄漏。
    if (this.staged.has(input.stageId) || this.published.has(input.stageId) || this.keys.has(input.stageId)) {
      throw createPrologueError("RESOURCE_INTAKE_DENIED", "That intake stage id is already in use.");
    }
    const target = this.file("staged", input.stageId);
    // 重新打开——句柄不跨调用留着，而且要再过一次根内校验。
    const opened = this.workspace.openForIntake(
      { kind: "authorized-root", id: held.rootId, revision: 1 },
      held.path,
    );
    const temp = `${target}.partial`;
    const hash = createHash("sha256");
    const buffer = Buffer.alloc(COPY_CHUNK);
    const key = randomBytes(32);
    let written = 0;
    let sink: number | undefined;
    const closeSink = (): void => {
      if (sink !== undefined) {
        const fd = sink;
        sink = undefined;
        try {
          closeSync(fd);
        } catch {
          // 关闭失败不掩盖原始错误。
        }
      }
    };
    const removeTemp = (): void => {
      try {
        rmSync(temp, { force: true });
      } catch {
        // 清理失败不掩盖原始错误，也不泄漏宿主机路径。
      }
    };
    try {
      sink = openSync(temp, "w", 0o600);
      for (;;) {
        /*
         * 最多读到签发长度再多一个字节：多出来的那一个就说明文件在签发后变长了，下面按长度不符拒。
         * 不读到 EOF——一个签发后被灌大的文件不该先整份搬进暂存再被拒。
         */
        const want = Math.min(COPY_CHUNK, held.byteLength + 1 - written);
        const got = want <= 0 ? 0 : readSync(opened.handle, buffer, 0, want, written);
        if (got <= 0) break;
        hash.update(buffer.subarray(0, got));
        const sealed = this.seal(key, buffer.subarray(0, got));
        writeChunk(sink, sealed);
        written += got;
      }
      fsyncSync(sink);
    } catch {
      key.fill(0);
      // 先关句柄再删临时文件，避免 Windows 上 EBUSY 泄漏路径并残留 `.partial`。
      closeSink();
      removeTemp();
      throw createPrologueError("RESOURCE_INTAKE_DENIED", "The file could not be taken in.");
    } finally {
      closeSink();
      closeSync(opened.handle);
    }

    const digest = hash.digest("hex");
    if (digest !== held.digest || written !== held.byteLength) {
      key.fill(0);
      removeTemp();
      throw createPrologueError("RESOURCE_INTAKE_DENIED", "That file changed after its intake source was issued; nothing was taken in.");
    }
    try {
      renameSync(temp, target);
    } catch {
      key.fill(0);
      removeTemp();
      throw createPrologueError("RESOURCE_INTAKE_DENIED", "The file could not be taken in.");
    }
    this.sources.delete(input.source.id);
    this.keys.set(input.stageId, key);
    this.staged.set(input.stageId, input.source.id);
    return { byteLength: written, digest, mediaType: held.mediaType };
  }

  async publish(input: { readonly stageIds: readonly string[] }): Promise<void> {
    for (const stageId of input.stageIds) {
      if (!this.staged.has(stageId) || !this.keys.has(stageId)) {
        // 有一份没备齐就整批不发。**不发一半。**
        throw createPrologueError(
          "RESOURCE_BATCH_FAILED",
          "One of the staged items is missing; nothing in this batch was published.",
        );
      }
    }
    const moved: string[] = [];
    try {
      for (const stageId of input.stageIds) {
        renameSync(this.file("staged", stageId), this.file("published", stageId));
        moved.push(stageId);
      }
    } catch {
      // 搬到一半失败：把已经搬过去的搬回来，回到「一个都没发」。
      for (const stageId of moved) {
        try {
          renameSync(this.file("published", stageId), this.file("staged", stageId));
        } catch {
          // 搬不回来也不能把这批说成成功。
        }
      }
      throw createPrologueError(
        "RESOURCE_BATCH_FAILED",
        "This batch could not be published atomically; nothing became a published resource.",
      );
    }
    for (const stageId of input.stageIds) {
      this.published.set(stageId, this.staged.get(stageId));
      this.staged.delete(stageId);
    }
  }

  async discard(input: { readonly stageIds: readonly string[]; readonly sources?: readonly ExactRef<"intake-source">[] }): Promise<void> {
    const abandoned = input.sources && new Set(input.sources
      .filter(source => source.kind === "intake-source" && source.revision === 1).map(source => source.id));
    if (abandoned) for (const id of abandoned) this.sources.delete(id);
    for (const stageId of input.stageIds) {
      if (!this.staged.has(stageId)) continue;
      if (abandoned && !abandoned.has(this.staged.get(stageId) ?? "")) continue;
      this.destroy_one(stageId);
    }
  }

  async destroy(input: {
    readonly stageIds: readonly string[];
    readonly sources?: readonly ExactRef<"intake-source">[];
  }): Promise<{ readonly destroyed: readonly string[] }> {
    const destroyed: string[] = [];
    for (const stageId of input.stageIds) {
      const owner = this.published.get(stageId) ?? this.staged.get(stageId);
      if (input.sources && !input.sources.some(ref => ref.kind === "intake-source" && ref.revision === 1 && ref.id === owner)) continue;
      this.destroy_one(stageId);
      destroyed.push(stageId);
    }
    return { destroyed };
  }

  async read(input: {
    readonly stageId: string;
    readonly offset: number;
    readonly length: number;
  }): Promise<{ readonly bytes: Uint8Array; readonly done: boolean }> {
    if (!this.published.has(input.stageId)) {
      // 未发布的暂存**读不出来**。孤儿不能被当成成功结果。
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "That resource is not published; staged bytes cannot be read.",
      );
    }
    const key = this.keys.get(input.stageId);
    if (key === undefined) {
      /*
       * 密钥没了 = 这一份已经被销毁。
       *
       * 文件在不在都不重要——**没有密钥就解不开**，这正是「先废密钥」
       * 要保证的事。
       */
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "That resource was destroyed; its key no longer exists.",
      );
    }
    const target = this.file("published", input.stageId);
    if (!existsSync(target)) {
      throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource is no longer available.");
    }
    const handle = openSync(target, "r");
    try {
      /*
       * 按块解。偏移落在哪一块就从那一块起解——GCM 认证的是整块，
       * 不能从块中间开始。
       */
      const index = Math.floor(input.offset / COPY_CHUNK);
      const inside = input.offset - index * COPY_CHUNK;
      const raw = Buffer.alloc(BLOCK_BYTES);
      const got = readSync(handle, raw, 0, BLOCK_BYTES, index * BLOCK_BYTES);
      if (got <= 0) {
        return { bytes: new Uint8Array(0), done: true };
      }
      const plain = this.unseal(key, raw.subarray(0, got));
      const wanted = Math.max(0, Math.min(input.length, COPY_CHUNK));
      const slice = plain.subarray(inside, inside + wanted);
      // 这一块没装满一个整块就说明后面没有了。
      const done = got < BLOCK_BYTES && inside + slice.byteLength >= plain.byteLength;
      return { bytes: new Uint8Array(slice), done };
    } finally {
      closeSync(handle);
    }
  }

  /**
   * 收下驱动已经交上来的一张窗口图。
   *
   * 文件吸入那条路不经过这里：那条路的字节从磁盘进暂存。这一张图是驱动
   * 的回执，字节已经在运行时里。收下之后和文件暂存同一份读法，模型请求
   * 里仍然只有占位串。
   */
  async holdBytes(input: {
    readonly stageId: string;
    readonly bytes: Uint8Array;
  }): Promise<IntakeReceipt> {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(input.stageId)) {
      throw createPrologueError(
        "RESOURCE_INTAKE_DENIED",
        "This step's window picture could not be held, so nothing was sent.",
      );
    }
    if (this.published.has(input.stageId) || this.staged.has(input.stageId) || this.keys.has(input.stageId)) {
      throw createPrologueError(
        "RESOURCE_INTAKE_DENIED",
        "This step's window picture could not be held, so nothing was sent.",
      );
    }
    // 认得出的媒体类型都收（`HP-25`）：驱动交 JPEG、WebP、WebM、SVG 一样合法，与 open/stage 用同一 4096 字节窗口。
    const mediaType = sniffMediaType(input.bytes.subarray(0, MEDIA_SNIFF_BYTES));
    if (mediaType === undefined) {
      throw createPrologueError(
        "RESOURCE_PARSE_FAILED",
        "This step's window picture is not a recognized media type, so it was not sent and the turn stops here.",
      );
    }
    const hash = createHash("sha256");
    const target = this.file("published", input.stageId);
    const key = randomBytes(32);
    const temp = `${target}.partial`;
    let sink: number | undefined;
    const closeSink = (): void => {
      if (sink !== undefined) {
        const fd = sink;
        sink = undefined;
        try {
          closeSync(fd);
        } catch {
          // 关闭失败不掩盖原始错误。
        }
      }
    };
    const removeTemp = (): void => {
      try {
        rmSync(temp, { force: true });
      } catch {
        // 清理失败不掩盖原始错误，也不泄漏宿主机路径。
      }
    };
    try {
      sink = openSync(temp, "w", 0o600);
      let written = 0;
      while (written < input.bytes.byteLength) {
        const end = Math.min(input.bytes.byteLength, written + COPY_CHUNK);
        const plain = Buffer.from(input.bytes.subarray(written, end));
        hash.update(plain);
        const sealed = this.seal(key, plain);
        writeChunk(sink, sealed);
        written = end;
      }
      fsyncSync(sink);
    } catch {
      key.fill(0);
      // 先关句柄再删临时文件，避免 Windows 上 EBUSY 泄漏路径并残留 `.partial`。
      closeSink();
      removeTemp();
      throw createPrologueError(
        "RESOURCE_INTAKE_DENIED",
        "This step's window picture could not be held, so nothing was sent.",
      );
    } finally {
      closeSink();
    }
    try {
      renameSync(temp, target);
    } catch {
      key.fill(0);
      removeTemp();
      throw createPrologueError(
        "RESOURCE_INTAKE_DENIED",
        "This step's window picture could not be held, so nothing was sent.",
      );
    }
    this.keys.set(input.stageId, key);
    this.published.set(input.stageId, undefined);
    return { byteLength: input.bytes.byteLength, digest: hash.digest("hex"), mediaType };
  }
}

/**
 * 把体里的占位串换成附件的 base64 内容。
 *
 * 在 Host 里做，而且**在派出那一刻做**。换成让域代码先把整图读成
 * base64 再拼进 body，「界面进程不持有整图」这条就从没成立过。
 */
export async function spliceAttachments(
  body: Uint8Array,
  attachments: readonly { readonly placeholder: string; readonly stageId: string }[],
  intake: NodeIntake,
): Promise<Uint8Array> {
  if (attachments.length === 0) {
    return body;
  }
  let text = Buffer.from(body).toString("utf8");
  for (const attachment of attachments) {
    // 必须**恰好出现一次**。占位串随机，正文里猜不中；但万一撞上了，
    // 替换所有出现就等于把图片塞到了攻击者选的位置。宁可整次不发。
    const occurrences = text.split(attachment.placeholder).length - 1;
    if (occurrences !== 1) {
      throw createPrologueError(
        "MODEL_NETWORK_FAILED",
        occurrences === 0
          ? "An attachment placeholder was not found in the request body; nothing was sent."
          : "An attachment placeholder appeared more than once in the request body; nothing was sent.",
      );
    }
    const parts: Buffer[] = [];
    let offset = 0;
    for (;;) {
      const chunk = await intake.read({ stageId: attachment.stageId, offset, length: COPY_CHUNK });
      if (chunk.bytes.byteLength === 0) {
        break;
      }
      parts.push(Buffer.from(chunk.bytes));
      offset += chunk.bytes.byteLength;
      if (chunk.done) {
        break;
      }
    }
    // JSON 字符串里放的是 base64，所以不需要再转义。恰好一处，用 replace。
    text = text.replace(attachment.placeholder, Buffer.concat(parts).toString("base64"));
  }
  return new TextEncoder().encode(text);
}
