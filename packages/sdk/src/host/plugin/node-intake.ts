import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { IntakeReceipt, IntakeSource } from "../core/index.js";
import type { NodeWorkspace } from "./node-workspace.js";

/** 一次搬多少。**整份从不同时在内存里**——这就是「界面不持有整图」的做法。 */
const COPY_CHUNK = 64 * 1024;

interface OpenSource {
  readonly rootId: string;
  readonly path: string;
  readonly byteLength: number;
  readonly digest: string;
  readonly mediaType: string;
}

/**
 * 按魔数嗅类型。**不看扩展名**——把 `evil.exe` 改名成 `cat.png` 就能骗过
 * 扩展名，骗不过前几个字节。
 */
function sniffMediaType(head: Buffer): string {
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return "image/jpeg";
  }
  if (head.length >= 6 && head.subarray(0, 6).toString("ascii").startsWith("GIF8")) {
    return "image/gif";
  }
  if (
    head.length >= 12 &&
    head.subarray(0, 4).toString("ascii") === "RIFF" &&
    head.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return "application/octet-stream";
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
  private readonly staged = new Set<string>();
  private readonly published = new Set<string>();
  private nextSource = 1;

  constructor(
    private readonly workspace: NodeWorkspace,
    private readonly root: string,
  ) {}

  private dir(kind: "staged" | "published"): string {
    const path = join(this.root, "intake", kind);
    mkdirSync(path, { recursive: true, mode: 0o700 });
    return path;
  }

  private file(kind: "staged" | "published", stageId: string): string {
    return join(this.dir(kind), stageId);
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
        const got = readSync(opened.handle, buffer, 0, COPY_CHUNK, offset);
        if (got <= 0) {
          break;
        }
        if (offset === 0) {
          mediaType = sniffMediaType(buffer.subarray(0, got));
        }
        hash.update(buffer.subarray(0, got));
        offset += got;
      }
    } finally {
      closeSync(opened.handle);
    }
    const digest = hash.digest("hex");
    const id = `src-${this.nextSource.toString(36)}`;
    this.nextSource += 1;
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
    const held = this.sources.get(input.source.id);
    if (held === undefined) {
      throw createPrologueError("RESOURCE_INTAKE_DENIED", "That intake source is not open.");
    }
    // 重新打开——句柄不跨调用留着，而且要再过一次根内校验。
    const opened = this.workspace.openForIntake(
      { kind: "authorized-root", id: held.rootId, revision: 1 },
      held.path,
    );
    const target = this.file("staged", input.stageId);
    const temp = `${target}.partial`;
    const hash = createHash("sha256");
    const buffer = Buffer.alloc(COPY_CHUNK);
    let written = 0;
    let sink: number | undefined;
    try {
      sink = openSync(temp, "w", 0o600);
      for (;;) {
        const got = readSync(opened.handle, buffer, 0, COPY_CHUNK, written);
        if (got <= 0) {
          break;
        }
        writeSync(sink, buffer, 0, got);
        hash.update(buffer.subarray(0, got));
        written += got;
      }
      fsyncSync(sink);
    } catch {
      rmSync(temp, { force: true });
      throw createPrologueError("RESOURCE_INTAKE_DENIED", "The file could not be taken in.");
    } finally {
      if (sink !== undefined) {
        closeSync(sink);
      }
      closeSync(opened.handle);
    }

    const digest = hash.digest("hex");
    if (digest !== held.digest || written !== held.byteLength) {
      // 签发之后文件被改过。发布它就等于发布一份用户没点过的东西。
      rmSync(temp, { force: true });
      throw createPrologueError(
        "RESOURCE_INTAKE_DENIED",
        "That file changed after its intake source was issued; nothing was taken in.",
      );
    }
    renameSync(temp, target);
    this.staged.add(input.stageId);
    return { byteLength: written, digest, mediaType: held.mediaType };
  }

  async publish(input: { readonly stageIds: readonly string[] }): Promise<void> {
    for (const stageId of input.stageIds) {
      if (!this.staged.has(stageId)) {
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
      this.staged.delete(stageId);
      this.published.add(stageId);
    }
  }

  async discard(input: { readonly stageIds: readonly string[] }): Promise<void> {
    for (const stageId of input.stageIds) {
      rmSync(this.file("staged", stageId), { force: true });
      this.staged.delete(stageId);
    }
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
    const target = this.file("published", input.stageId);
    if (!existsSync(target)) {
      throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource is no longer available.");
    }
    const handle = openSync(target, "r");
    try {
      const buffer = Buffer.alloc(Math.max(0, Math.min(input.length, COPY_CHUNK)));
      const got = readSync(handle, buffer, 0, buffer.byteLength, input.offset);
      return { bytes: new Uint8Array(buffer.subarray(0, got)), done: got < buffer.byteLength };
    } finally {
      closeSync(handle);
    }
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
