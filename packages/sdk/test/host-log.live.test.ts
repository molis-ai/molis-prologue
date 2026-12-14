import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import type { PrologueHost, PrologueError } from "../src/index.js";

let store: string;
beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "log-store-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

const text = (one: string) => new TextEncoder().encode(one);
const read = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 两个 Host 上跑同一套：内存那份是真实那份的模型，语义得一样。 */
const hosts: readonly [string, () => PrologueHost][] = [
  ["node", () => createNodeHost({ storageRoot: store })],
  ["memory", () => createMemoryHost({ files: {} })],
];

describe.each(hosts)("物理日志（%s）", (_name, make) => {
  it("追加拿到**单调偏移**，按偏移读回同一段字节", async () => {
    const host = make();
    const log = await host.openLog({ name: "events" });
    const one = await log.append(text("first"));
    const two = await log.append(text("second"));
    expect(one.at).toBe(0);
    expect(two.at).toBe(one.end);

    const all = await log.read({ at: 0, maxBytes: 1024 });
    expect(read(all.bytes)).toBe("first\nsecond\n");
    expect(all.next).toBe(two.end);
    expect(all.partialTail).toBe(false);

    // 从中间读也对得上。
    const rest = await log.read({ at: one.end, maxBytes: 1024 });
    expect(read(rest.bytes)).toBe("second\n");
  });

  it("**读不到就是读不到，不补零**；越界是错误不是空结果", async () => {
    // 回一段空的会让调用方以为「读到头了」，而它其实问错了地方。
    const host = make();
    const log = await host.openLog({ name: "events" });
    await log.append(text("one"));
    expect((await failure(() => log.read({ at: 999, maxBytes: 10 }))).code).toBe(
      "STORAGE_KEY_INVALID",
    );
    expect((await failure(() => log.read({ at: -1, maxBytes: 10 }))).code).toBe(
      "STORAGE_KEY_INVALID",
    );
  });

  it("**没读到换行的那截不当完整记录**", async () => {
    // 崩在写一半的那条反序列化出来可能刚好是个合法对象，而里面
    // 少了半截。
    const host = make();
    const log = await host.openLog({ name: "events" });
    await log.append(text("a-long-record"));
    const partial = await log.read({ at: 0, maxBytes: 5 });
    expect(partial.bytes.byteLength).toBe(0);
    expect(partial.partialTail).toBe(true);
    // 下一次仍然从头读——**没吃掉那半截**。
    expect(partial.next).toBe(0);
  });

  it("关掉之后旧句柄失效", async () => {
    const host = make();
    const log = await host.openLog({ name: "events" });
    await log.close();
    // 已经关掉的再关一次不是错误。
    await log.close();
    expect((await failure(() => log.append(text("nope")))).code).toBe("STORAGE_UNAVAILABLE");
  });

  it("名字必须当得了寻址片段", async () => {
    const host = make();
    if (_name === "memory") {
      return;
    }
    expect((await failure(() => host.openLog({ name: "../escape" }))).code).toBe(
      "STORAGE_KEY_INVALID",
    );
  });
});

describe("物理日志跨重启（真实盘）", () => {
  it("**追加三条再重启，顺序和内容一致**", async () => {
    const first = createNodeHost({ storageRoot: store });
    const log = await first.openLog({ name: "run-1" });
    for (const one of ["a", "b", "c"]) {
      await log.append(text(one));
    }
    const endBefore = (await log.read({ at: 0, maxBytes: 4096 })).next;

    // 换一个 Host，同一个落盘位置。
    const second = createNodeHost({ storageRoot: store });
    const again = await second.openLog({ name: "run-1" });
    // 打开这一刻的末尾就是「上次写到哪」。
    expect(again.end).toBe(endBefore);
    expect(read((await again.read({ at: 0, maxBytes: 4096 })).bytes)).toBe("a\nb\nc\n");
  });

  it("**写到一半的尾巴识别得出来**，而且不影响前面那些", async () => {
    const host = createNodeHost({ storageRoot: store });
    const log = await host.openLog({ name: "crashy" });
    await log.append(text("complete"));
    // 模拟崩在写一半：直接往文件尾巴上补半条，没有换行。
    appendFileSync(join(store, "logs", "crashy.log"), "half-writ");

    const held = await log.read({ at: 0, maxBytes: 4096 });
    expect(read(held.bytes)).toBe("complete\n");
    expect(held.partialTail).toBe(true);
    // 前面那条照常读得到，半截那条一个字节都没交出去。
    const reopened = await host.openLog({ name: "crashy" });
    expect(reopened.end).toBe(9);
    expect(await reopened.append(text("later"))).toEqual({ at: 9, end: 15 });
    expect(read((await reopened.read({ at: reopened.end, maxBytes: 6 })).bytes)).toBe("later\n");
    expect(read(held.bytes)).not.toContain("half-writ");
  });

  it("超大记录是**稳定错误**，不是静默成功", async () => {
    const host = createNodeHost({ storageRoot: store });
    const log = await host.openLog({ name: "big", maxRecordBytes: 1024 * 1024 });
    const failed = await failure(() => log.append(new Uint8Array(2 * 1024 * 1024)));
    expect(failed.code).toBe("STORAGE_QUOTA_EXCEEDED");
    // 一个字节都没写下去。
    expect((await log.read({ at: 0, maxBytes: 16 })).bytes.byteLength).toBe(0);
  });

  it("跨 Host 句柄的回执与落盘区间一致，应用未设配额时长行可续读", async () => {
    const [a, b] = await Promise.all([1, 2].map(() => createNodeHost({ storageRoot: store }).openLog({ name: "joined" })));
    const long = new Uint8Array(2 * 1024 * 1024).fill(65);
    const [one, two] = await Promise.all([a!.append(long), b!.append(text("other"))]);
    expect(one.at === two.end || two.at === one.end).toBe(true);
    expect(read((await a!.read({ at: two.at, maxBytes: 6 })).bytes)).toBe("other\n");
    expect(await b!.read({ at: one.at, maxBytes: 16 })).toMatchObject({ partialTail: true, more: true, next: one.at });
    expect((await b!.read({ at: one.at, maxBytes: long.length + 1 })).bytes.byteLength).toBe(long.length + 1);
    await Promise.all([a!.close(), b!.close()]);
  });

  it("同一段日志的追加是**串行**的：偏移不互相错开", async () => {
    const host = createNodeHost({ storageRoot: store });
    const log = await host.openLog({ name: "concurrent" });
    const receipts = await Promise.all(
      Array.from({ length: 8 }, (_, n) => log.append(text(`row-${n}`))),
    );
    const starts = receipts.map((one) => one.at).sort((a, b) => a - b);
    // 每一条的起点正好是上一条的终点——没有两条抢到同一个偏移。
    expect(new Set(starts).size).toBe(8);
    for (const [index, one] of receipts.entries()) {
      if (index > 0) {
        expect(one.at).toBe(receipts[index - 1]?.end);
      }
    }
  });

  it("非法 maxBytes（负数 / NaN / 非整数）报 STORAGE_KEY_INVALID，不静默返回空片", async () => {
    const host = createNodeHost({ storageRoot: store });
    const log = await host.openLog({ name: "bounds" });
    await log.append(text("hello"));
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
      expect((await failure(() => log.read({ at: 0, maxBytes: bad }))).code).toBe(
        "STORAGE_KEY_INVALID",
      );
    }
  });

  it("跨进程 SQLite 写锁竞争时等待而非立刻 SQLITE_BUSY", async () => {
    const { spawn } = await import("node:child_process");
    const host = createNodeHost({ storageRoot: store });
    const log = await host.openLog({ name: "contended" });
    await log.append(text("seed"));
    const mutexPath = join(store, "logs", "contended.log.mutex.sqlite");
    const holder = spawn(
      process.execPath,
      [
        "-e",
        "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1], { allowExtension: false, timeout: 5000 }); db.exec('BEGIN IMMEDIATE'); console.log('LOCKED'); setTimeout(() => { db.exec('COMMIT'); db.close(); }, 150);",
        mutexPath,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    try {
      await new Promise<void>((resolve, reject) => {
        holder.once("error", reject);
        holder.stdout.on("data", (chunk: Buffer) => {
          if (chunk.toString("utf8").includes("LOCKED")) resolve();
        });
      });
      const receipt = await log.append(text("after-lock"));
      expect(receipt.at).toBe(5);
    } finally {
      await new Promise<void>((resolve) => {
        if (holder.exitCode !== null) resolve();
        else holder.once("close", () => resolve());
      });
    }
  });
});
