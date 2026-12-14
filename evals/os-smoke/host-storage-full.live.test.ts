import { createNodeHost } from "../../packages/sdk/src/node.js";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { StatementSync } from "node:sqlite";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../../packages/sdk/src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
// 真实磁盘满只在 macOS 上做得出来（ram disk 不需要密码）。
// 别的平台**跳过**——不是通过。
const CAN_RUN = process.platform === "darwin";
const VOLUME = `prologuefull${process.pid}`;
const MOUNT = `/Volumes/${VOLUME}`;

let device: string | undefined;

beforeAll(() => {
  if (!CAN_RUN) {
    return;
  }
  // ram://4096 个 512 字节扇区 = 2MB。够放几条记录，不够放一个 4MB 的洞。
  if (existsSync(MOUNT)) throw new Error("test volume name already in use");
  const attached = execFileSync("hdiutil", ["attach", "-nomount", "ram://4096"]).toString().trim();
  if (!/^\/dev\/disk\d+$/.test(attached)) throw new Error("unexpected RAM device");
  device = attached;
  execFileSync("diskutil", ["eraseVolume", "HFS+", VOLUME, device], { stdio: "ignore" });
  const { blocks, bsize } = statfsSync(MOUNT);
  if (blocks * bsize > 4096 * 512) throw new Error("expected an isolated 2 MiB volume");
}, 60_000);

afterAll(() => {
  if (device !== undefined) {
    try {
      execFileSync("diskutil", ["eject", device], { stdio: "ignore" });
    } catch {
      execFileSync("hdiutil", ["detach", device], { stdio: "ignore" });
    }
  }
}, 60_000);

describe.skipIf(!CAN_RUN)("真实磁盘满", () => {
  // 只向本次创建的小卷写。除容量耗尽之外的错误必须让测试失败。
  function fill(): void {
    let index = 0;
    for (const size of [64 * 1024, 4096, 512, 1]) {
      const chunk = Buffer.alloc(size, 0x61);
      for (;;) {
        try {
          writeFileSync(join(MOUNT, "fill-" + index), chunk);
          index++;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOSPC") throw error;
          break;
        }
      }
    }
    expect(index).toBeGreaterThan(0);
  }

  function clearFill(): void {
    for (const name of readdirSync(MOUNT)) {
      if (name.startsWith("fill-")) rmSync(join(MOUNT, name), { force: true });
    }
  }
  afterEach(clearFill);

  it("提交失败给稳定错误，且不损坏已提交的记录", async () => {
    const storageRoot = join(MOUNT, "store");
    mkdirSync(storageRoot, { recursive: true });
    const host = createNodeHost({ storageRoot });
    const runtime = await createRuntime({
      app: APP,
      host,
    });
    runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const runtimeNotes = runtime.collections.open("notes");
    try {
      // 一、盘还空着时先提交一条，读得回来。
      const kept = await runtimeNotes.update({
        id: "keep-me",
        expectedVersion: 0,
        header: { text: "this must survive" },
      });
      expect(kept.version).toBe(1);

      // 二、把盘真填满。**逐级缩小块**——只用 64KB 会在末尾留下一条缝，
      // 一条几 KB 的记录照样塞得进去，那就没测到磁盘满。
      fill();

      // 三、这时提交必须**失败**，而且是一个说得出名字的错——
      // 不是随便一个 ENOSPC 冒泡上来。
      let failure: PrologueError | undefined;
      try {
        await runtimeNotes.update({
          id: "cannot-fit",
          expectedVersion: 0,
          header: { text: "x".repeat(4096) },
        });
      } catch (error) {
        failure = error as PrologueError;
      }
      expect(failure?.code).toBe("STORAGE_QUOTA_EXCEEDED");

      // 四、关键的一半：**先前那条还在，而且没被写坏**。
      // SQLite 事务失败不应波及此前已提交的内容。
      const survivor = await runtimeNotes.get("keep-me");
      expect(survivor?.version).toBe(1);
      expect(survivor?.header).toEqual({ text: "this must survive" });

      // 五、错误里没有路径——App 拿不到数据库在哪。
      expect(JSON.stringify(failure)).not.toContain(MOUNT);
      expect(failure?.message).not.toContain(MOUNT);
    } finally {
      await runtime.shutdown();
      await host.closeStorage();
    }
  }, 120_000);

  it("批量写入第一条成功后容量耗尽，重开不见半批", async () => {
    const storageRoot = join(MOUNT, "batch-store");
    mkdirSync(storageRoot, { recursive: true });
    const host = createNodeHost({ storageRoot });
    const runtime = await createRuntime({ app: APP, host });
    runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const runtimeNotes = runtime.collections.open("notes");
    try {
      await runtimeNotes.update({
        id: "existing", expectedVersion: 0, header: { text: "original" },
      });
      fill();
      // 只观察真实 SQLite 写调用，保留原实现。WAL 可能到提交时才报容量不足。
      const writes = vi.spyOn(StatementSync.prototype, "run");
      try {
        await expect(runtimeNotes.writeBatch([
          { id: "existing", expectedVersion: 1, header: { text: "CHANGED" } },
          { id: "fresh", expectedVersion: 0, header: { text: "z".repeat(64 * 1024) } },
        ])).rejects.toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED" });
        const ids = writes.mock.calls.map(args => args[1]);
        const first = ids.indexOf("existing");
        expect(first).toBeGreaterThanOrEqual(0);
        expect(writes.mock.results[first]?.type).toBe("return");
        expect(ids.indexOf("fresh")).toBeGreaterThan(first);
      } finally {
        writes.mockRestore();
      }
    } finally {
      clearFill();
      await runtime.shutdown();
      await host.closeStorage();
    }

    const nextHost = createNodeHost({ storageRoot });
    const reopened = await createRuntime({ app: APP, host: nextHost });
    reopened.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const reopenedNotes = reopened.collections.open("notes");
    try {
      const existing = await reopenedNotes.get("existing");
      expect(existing?.header).toEqual({ text: "original" });
      expect(existing?.version).toBe(1);
      expect(await reopenedNotes.get("fresh")).toBeUndefined();
    } finally {
      await reopened.shutdown();
      await nextHost.closeStorage();
    }
  }, 120_000);
});
