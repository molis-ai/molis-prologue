import { createNodeHost } from "../../packages/sdk/src/node.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
  device = execFileSync("hdiutil", ["attach", "-nomount", "ram://4096"]).toString().trim();
  execFileSync("diskutil", ["eraseVolume", "HFS+", VOLUME, device], { stdio: "ignore" });
}, 60_000);

afterAll(() => {
  if (device !== undefined) {
    try {
      execFileSync("diskutil", ["eject", device], { stdio: "ignore" });
    } catch {
      // 弹不掉不该让测试结果变色；ram disk 重启就没了。
    }
  }
}, 60_000);

describe.skipIf(!CAN_RUN)("真实磁盘满", () => {
  /*
   * 每条测试自己把盘填满，跑完要腾回去。
   *
   * 不腾的话下一条连目录都建不出来——上一条的判据成了下一条的环境。
   * 这类相互影响最难查，所以清理放在 `afterEach`，不靠各条自己记得。
   */
  afterEach(() => {
    for (const name of readdirSync(MOUNT)) {
      if (name.startsWith("fill-") || name.startsWith("bfill-")) {
        try {
          rmSync(join(MOUNT, name), { force: true });
        } catch {
          // 腾不掉不改变判据本身。
        }
      }
    }
  });

  it("提交失败给稳定错误，且不损坏已提交的记录", async () => {
    const storageRoot = join(MOUNT, "store");
    mkdirSync(storageRoot, { recursive: true });
    const host = createNodeHost({ storageRoot });
    const runtime = await createRuntime({
      app: APP,
      host,
    });
    try {
      // 一、盘还空着时先提交一条，读得回来。
      const kept = await runtime.store.commit({
        kind: "notes",
        id: "keep-me",
        expectedVersion: 0,
        metadata: { text: "this must survive" },
      });
      expect(kept.version).toBe(1);

      // 二、把盘真填满。**逐级缩小块**——只用 64KB 会在末尾留下一条缝，
      // 一条几 KB 的记录照样塞得进去，那就没测到磁盘满。
      let filled = 0;
      let index = 0;
      for (const size of [64 * 1024, 4096, 512, 1]) {
        const chunk = Buffer.alloc(size, 0x61);
        for (;;) {
          try {
            writeFileSync(join(MOUNT, `fill-${index}`), chunk);
            index += 1;
            filled += 1;
          } catch {
            break;
          }
        }
      }
      expect(filled).toBeGreaterThan(0);

      // 三、这时提交必须**失败**，而且是一个说得出名字的错——
      // 不是随便一个 ENOSPC 冒泡上来。
      let code: string | undefined;
      try {
        await runtime.store.commit({
          kind: "notes",
          id: "cannot-fit",
          expectedVersion: 0,
          metadata: { text: "x".repeat(4096) },
        });
      } catch (error) {
        code = (error as PrologueError).code;
      }
      expect(code).toBe("STORAGE_QUOTA_EXCEEDED");

      // 四、关键的一半：**先前那条还在，而且没被写坏**。
      // 临时文件加原子改名的意义就在这里——写不下的那次不会波及已提交的。
      const survivor = await runtime.store.get({ kind: "notes", id: "keep-me" });
      expect(survivor?.version).toBe(1);
      expect(survivor?.metadata).toEqual({ text: "this must survive" });

      // 五、错误里没有路径——App 拿不到数据库在哪。
      expect(JSON.stringify(survivor)).not.toContain(MOUNT);
    } finally {
      await runtime.shutdown();
      await host.closeStorage();
    }
  }, 120_000);

  /*
   * 批量提交：**要么全成要么全不成**。
   *
   * 关键是让批次**写到一半**才失败——盘一开始就满的话第一条就写不下，
   * 回滚那条路根本没走到（我第一版就是这样，变异测试照样绿）。
   * 所以先填满，再腾出一小块：够第一条小记录落盘，不够第二条大的。
   */
  it("一批写到一半失败时，已经落盘的那几条被放回原样", async () => {
    const storageRoot = join(MOUNT, "batch-store");
    mkdirSync(storageRoot, { recursive: true });
    const host = createNodeHost({ storageRoot });
    const runtime = await createRuntime({ app: APP, host });
    try {
      await runtime.store.commit({
        kind: "notes",
        id: "existing",
        expectedVersion: 0,
        metadata: { text: "original" },
      });

      // 填满，同时记下那些 4KB 的块——待会儿腾一个出来。
      const small: string[] = [];
      let index = 0;
      for (const size of [64 * 1024, 4096, 512, 1]) {
        const chunk = Buffer.alloc(size, 0x62);
        for (;;) {
          const name = join(MOUNT, `bfill-${index}`);
          try {
            writeFileSync(name, chunk);
            if (size === 4096) small.push(name);
            index += 1;
          } catch {
            break;
          }
        }
      }
      // 腾出约 12KB：够几条小记录，不够一条 64KB 的。
      for (const name of small.slice(0, 3)) {
        rmSync(name, { force: true });
      }

      let failed = false;
      try {
        await runtime.store.commitBatch([
          // 这一条小，落得下。
          { kind: "notes", id: "existing", expectedVersion: 1, metadata: { text: "CHANGED" } },
          // 这一条 64KB，落不下——批次在这里断。
          { kind: "notes", id: "fresh", expectedVersion: 0, metadata: { text: "z".repeat(64 * 1024) } },
        ]);
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);

      for (let i = 0; i < index; i += 1) {
        try {
          rmSync(join(MOUNT, `bfill-${i}`), { force: true });
        } catch {
          // 腾不掉不改变判据。
        }
      }

      // **第一条被放回原样**——不是批次里那个 CHANGED。没有回滚的话这里会是 CHANGED。
      const existing = await runtime.store.get({ kind: "notes", id: "existing" });
      expect(existing?.metadata).toEqual({ text: "original" });
      expect(existing?.version).toBe(1);
      // 第二条本来就没写成。
      expect(await runtime.store.get({ kind: "notes", id: "fresh" })).toBeUndefined();
    } finally {
      await runtime.shutdown();
      await host.closeStorage();
    }
  }, 120_000);
});
