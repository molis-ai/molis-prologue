import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { logPolicy } from "../core/log.js";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import type { LogAppendReceipt, LogHandle, LogSlice } from "../core/index.js";

/** 一条记录的分隔符。**换行**，所以一行就是一条。 */
const RECORD_END = 0x0a;

// Only queued writers are retained. SQLite coordinates other processes and releases the lock on exit.
const writers = new Map<string, Promise<void>>();
async function completeEnd(handle: import("node:fs/promises").FileHandle) {
  const size = (await handle.stat()).size;
  let at = size;
  const block = Buffer.allocUnsafe(Math.min(size, 8192));
  while (at > 0) {
    const count = Math.min(block.length, at);
    const { bytesRead } = await handle.read(block, 0, count, at - count);
    if (bytesRead !== count) throw new Error("Short log read");
    const end = block.subarray(0, count).lastIndexOf(RECORD_END);
    at -= count;
    if (end >= 0) { at += end + 1; break; }
  }
  return { size, at };
}

async function writeBatch(path: string, joined: Buffer): Promise<number> {
  const previous = writers.get(path);
  const turn = Promise.withResolvers<void>();
  writers.set(path, turn.promise);
  let lock: DatabaseSync | undefined;
  try {
    if (previous) await previous;
    lock = new DatabaseSync(path + ".mutex.sqlite", { allowExtension: false, timeout: 5_000 });
    lock.exec("BEGIN IMMEDIATE");
    const handle = await open(path, "a+");
    try {
      const { size, at } = await completeEnd(handle);
      if (at !== size) await handle.truncate(at);
      try {
        for (let written = 0; written < joined.byteLength;) {
          const { bytesWritten } = await handle.write(joined, written, joined.byteLength - written);
          if (!bytesWritten) throw new Error("Short log write");
          written += bytesWritten;
        }
        await handle.sync();
        return at;
      } catch (error) {
        await handle.truncate(at);
        await handle.sync();
        throw error;
      }
    } finally { await handle.close(); }
  } finally {
    try { lock?.close(); }
    finally {
      turn.resolve();
      if (writers.get(path) === turn.promise) writers.delete(path);
    }
  }
}

/**
 * 只能往后追加、可以按偏移往回读的一段字节流。
 *
 * **一条一行**：追加时补一个换行，读回来时按换行切。最后一段没有
 * 换行就是**写到一半的尾巴**——崩在那里的那条不能当成完整记录，
 * 它反序列化出来可能刚好是个合法对象，而里面少了半截。
 */
export async function openNodeLog(input: {
  readonly directory: string;
  readonly maxRecordBytes?: number;
  readonly name: string;
}): Promise<LogHandle> {
  const check = logPolicy(input);
  mkdirSync(input.directory, { recursive: true });
  const path = join(input.directory, `${input.name}.log`);
  if (lstatSync(input.directory).isSymbolicLink() || lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw createPrologueError("STORAGE_KEY_INVALID", "Invalid log location.");
  }
  const handle = await open(path, "a+");
  const end = await completeEnd(handle).then(({ at }) => at).finally(() => handle.close());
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
        try {
          const at = await writeBatch(path, Buffer.concat(batch.map(one => one.line)));
          let next = at;
          for (const one of batch) {
            one.resolve({ at: next, end: next + one.line.byteLength });
            next += one.line.byteLength;
          }
        } catch (error) {
          const code = (error as NodeJS.ErrnoException)?.code;
          const failed = createPrologueError(code === "ENOSPC" || code === "EDQUOT" || code === "EFBIG"
            ? "STORAGE_QUOTA_EXCEEDED" : "STORAGE_UNAVAILABLE", "The log record could not be written.");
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
    end,

    async append(bytes): Promise<LogAppendReceipt> {
      assertOpen();
      check(bytes);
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
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
        throw createPrologueError("STORAGE_KEY_INVALID", "Invalid log read window.");
      }
      const take = Math.min(maxBytes, size - at);
      const buffer = Buffer.alloc(take);
      if (take > 0) {
        const fd = openSync(path, "r");
        try {
          for (let offset = 0; offset < take;) {
            const n = readSync(fd, buffer, offset, take - offset, at + offset);
            if (!n) throw createPrologueError("STORAGE_UNAVAILABLE", "Log changed while being read.");
            offset += n;
          }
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
        partialTail, more: at + take < size,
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
