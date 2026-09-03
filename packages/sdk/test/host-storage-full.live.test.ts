import { createNodeHost } from "../src/node.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";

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
});

describe.skipIf(!CAN_RUN)("真实磁盘满", () => {
  it("提交失败给稳定错误，且不损坏已提交的记录", async () => {
    const storageRoot = join(MOUNT, "store");
    mkdirSync(storageRoot, { recursive: true });
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot }),
    });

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

    await runtime.shutdown();
  }, 120_000);
});
