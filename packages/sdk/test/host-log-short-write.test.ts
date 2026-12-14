import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * 盘快满时 `write` 只写进去一部分：那一批**一条回执都不能发**（`HP-25` 批量刷盘）。
 * 回执的意思是「读得回来」，而只写进一半的记录读不回来。
 */
const shortWrite = { on: false };

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...real,
    open: async (...args: Parameters<typeof real.open>) => {
      const handle = await real.open(...args);
      if (!shortWrite.on) return handle;
      let calls = 0;
      return new Proxy(handle, {
        get(target, prop) {
          if (prop === "write") {
            return async (buffer: Buffer, offset = 0, length = buffer.byteLength - offset) => {
              calls += 1;
              // 第一次只写进去一半，第二次盘满了。
              if (calls === 1) return target.write(buffer, offset, Math.max(1, Math.floor(length / 2)));
              throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
            };
          }
          const value: unknown = Reflect.get(target, prop);
          return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
        },
      });
    },
  };
});

const { openNodeLog } = await import("../src/host/plugin/node-log.js");

let dir: string | undefined;
afterEach(() => {
  shortWrite.on = false;
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

describe("日志批量落盘遇到只写进一半", () => {
  it("这一批的追加全部失败、不发回执；写进去的半截截掉，后面的追加不受连累", async () => {
    dir = mkdtempSync(join(tmpdir(), "log-short-"));
    const log = await openNodeLog({ directory: dir, name: "events" });
    await log.append(new TextEncoder().encode("first"));
    shortWrite.on = true;
    const results = await Promise.allSettled([
      log.append(new TextEncoder().encode("second-record")),
      log.append(new TextEncoder().encode("third-record")),
    ]);
    expect(results.map((one) => one.status)).toEqual(["rejected", "rejected"]);
    expect(results[0]).toMatchObject({ reason: { code: "STORAGE_QUOTA_EXCEEDED" } });
    shortWrite.on = false;
    const slice = await log.read({ at: 0, maxBytes: 1024 });
    expect(new TextDecoder().decode(slice.bytes)).toBe("first\n");
    // 半截被截掉了：下一条追加不会接在半截后面拼成一条坏记录。
    expect(slice.partialTail).toBe(false);
    expect(readFileSync(join(dir, "events.log")).byteLength).toBe("first\n".length);
    await log.append(new TextEncoder().encode("fourth"));
    expect(new TextDecoder().decode((await log.read({ at: 0, maxBytes: 1024 })).bytes)).toBe("first\nfourth\n");
  });
});
