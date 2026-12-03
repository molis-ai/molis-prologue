import { closeSync, existsSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import type { LogAppendReceipt, LogHandle, LogSlice } from "../core/index.js";

/** 一条记录的分隔符。**换行**，所以一行就是一条。 */
const RECORD_END = 0x0a;

/**
 * 一条最多多大。
 *
 * 有界是为了「写到一半的尾巴」判得出来：一条能有任意大的话，
 * 「还没写完」和「这条就是这么长」永远分不开。
 */
const MAX_RECORD_BYTES = 1024 * 1024;

/**
 * 只能往后追加、可以按偏移往回读的一段字节流。
 *
 * **一条一行**：追加时补一个换行，读回来时按换行切。最后一段没有
 * 换行就是**写到一半的尾巴**——崩在那里的那条不能当成完整记录，
 * 它反序列化出来可能刚好是个合法对象，而里面少了半截。
 */
export function openNodeLog(input: {
  readonly directory: string;
  readonly name: string;
}): LogHandle {
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(input.name)) {
    // 名字要当得了文件名。放过去的话，一个 `../` 就写到别处去了。
    throw createPrologueError(
      "STORAGE_KEY_INVALID",
      `A log name must be one safe segment; "${input.name}" is not.`,
    );
  }
  mkdirSync(input.directory, { recursive: true });
  const path = join(input.directory, `${input.name}.log`);
  const sizeOf = (): number => (existsSync(path) ? statSync(path).size : 0);

  let closed = false;
  /**
   * 还没落盘的追加，按到达顺序。**一批一次写、一次 fsync**（`HP-25`）：原来每条记录各自同步写盘再
   * 同步 fsync，一串并发追加就是一串 fsync，事件循环也跟着卡住。现在同一时刻排着的几条一起写进去、
   * 一起落盘，再一起回执——「回执发出去了就一定读得回来」不变，偏移也照到达顺序连续发。
   */
  const pending: {
    readonly line: Uint8Array;
    readonly resolve: (receipt: LogAppendReceipt) => void;
    readonly reject: (error: unknown) => void;
  }[] = [];
  let flushing: Promise<void> | undefined;

  const assertOpen = (): void => {
    if (closed) {
      throw createPrologueError("STORAGE_UNAVAILABLE", "That log handle is closed.");
    }
  };

  const flush = async (): Promise<void> => {
    try {
      while (pending.length > 0) {
        const batch = pending.splice(0);
        if (closed) {
          const error = createPrologueError("STORAGE_UNAVAILABLE", "That log handle is closed.");
          for (const one of batch) one.reject(error);
          continue;
        }
        try {
          const at = sizeOf();
          const handle = await open(path, "a");
          try {
            // **写满才算写了**：`write` 可能只写进去一部分（盘快满时）。写不进去的那一刻就抛，
            // 这一批一条回执都不发——不能让一条没落盘的记录拿到「读得回来」的回执。
            const joined = Buffer.concat(batch.map((one) => one.line));
            let written = 0;
            while (written < joined.byteLength) {
              const { bytesWritten } = await handle.write(joined, written, joined.byteLength - written);
              if (bytesWritten <= 0) throw Object.assign(new Error("short write"), { code: "ENOSPC" });
              written += bytesWritten;
            }
            /*
             * **落到盘上再回执。**
             *
             * 不 fsync 的话，「追加成功」只是「进了页缓存」——而恢复要靠
             * 的正是「回执发出去了就一定读得回来」。磁盘满和配额在这里
             * 抛出来，是**稳定错误**，不是静默成功。
             */
            await handle.sync();
          } catch (error) {
            // 写进去的半截截掉：留着的话，下一条追加会接在它后面，拼成一条看起来完整的坏记录。
            await handle.truncate(at).catch(() => undefined);
            throw error;
          } finally {
            await handle.close();
          }
          let next = at;
          for (const one of batch) {
            one.resolve({ at: next, end: next + one.line.byteLength });
            next += one.line.byteLength;
          }
        } catch (error) {
          const code =
            typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string"
              ? ` (${(error as { code: string }).code})`
              : "";
          const failed = createPrologueError("STORAGE_UNAVAILABLE", `That log record could not be written${code}.`);
          for (const one of batch) one.reject(failed);
        }
      }
    } finally {
      flushing = undefined;
    }
  };

  return {
    name: input.name,
    // 打开这一刻的末尾。重启后它就是「上次写到哪」。
    end: sizeOf(),

    async append(bytes): Promise<LogAppendReceipt> {
      assertOpen();
      if (bytes.byteLength > MAX_RECORD_BYTES) {
        throw createPrologueError(
          "STORAGE_QUOTA_EXCEEDED",
          `A log record may not exceed ${MAX_RECORD_BYTES} bytes.`,
        );
      }
      const line = new Uint8Array(bytes.byteLength + 1);
      line.set(bytes, 0);
      line[bytes.byteLength] = RECORD_END;
      const receipt = new Promise<LogAppendReceipt>((resolve, reject) => {
        pending.push({ line, resolve, reject });
      });
      flushing ??= flush();
      return receipt;
    },

    async read({ at, maxBytes }): Promise<LogSlice> {
      assertOpen();
      const size = sizeOf();
      if (!Number.isInteger(at) || at < 0 || at > size) {
        // **越界是错误，不是空结果。** 回一段空的会让调用方以为
        // 「读到头了」，而它其实问错了地方。
        throw createPrologueError(
          "STORAGE_KEY_INVALID",
          `Offset ${at} is outside this log, which is ${size} bytes.`,
        );
      }
      const take = Math.max(0, Math.min(maxBytes, size - at));
      const buffer = Buffer.alloc(take);
      if (take > 0) {
        const fd = openSync(path, "r");
        try {
          readSync(fd, buffer, 0, take, at);
        } finally {
          closeSync(fd);
        }
      }
      /*
       * 最后一段没有换行就是**没写完**。
       *
       * 两种情况会这样：崩在写一半，或者这一次没读到那条的末尾。
       * 两种都不该被当成完整记录——所以只把**到最后一个换行为止**
       * 的部分交出去，并说清尾巴不完整。
       */
      const lastEnd = buffer.lastIndexOf(RECORD_END);
      const complete = lastEnd >= 0 ? lastEnd + 1 : 0;
      const partialTail = complete < take;
      return {
        bytes: new Uint8Array(buffer.subarray(0, complete)),
        next: at + complete,
        partialTail,
      };
    },

    async close(): Promise<void> {
      // 已经关掉的再关一次不是错误；等待在途 flush 落定，确保返回后零后台写盘。
      closed = true;
      while (flushing !== undefined) {
        await flushing;
      }
    },
  };
}
