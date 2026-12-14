import { createNodeHost } from "../src/node.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 一张真的能被解码的 1×1 PNG。不是「假装是图片的文本」。 */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

/** 这台 Host 的暂存在 `intake/<pid>-<随机>/<kind>` 下。 */
function intakeDirs(store: string, kind: "staged" | "published"): string[] {
  const base = join(store, "intake");
  return existsSync(base) ? readdirSync(base).map((name) => join(base, name, kind)) : [];
}

describe("真实本机吸入", () => {
  let project: string;
  let store: string;
  let runtime: Runtime;
  /** 留住这一份 host：销毁那条要**经同一个实例**调，密钥表在它身上。 */
  let host: ReturnType<typeof createNodeHost>;
  let rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];

  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "prologue-intake-"));
    store = mkdtempSync(join(tmpdir(), "prologue-intake-store-"));
    mkdirSync(join(project, "photos"), { recursive: true });
    for (let i = 0; i < 8; i += 1) {
      // 每张内容不同，摘要才区分得开。
      writeFileSync(join(project, "photos", `p${i}.png`), Buffer.concat([PNG, Buffer.from([i])]));
    }
    host = createNodeHost({ storageRoot: store });
    runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      require: ["resource.intake"],
    });
    rootRef = (await runtime.workspace.authorize({ path: project })).ref;
  });

  afterEach(async () => {
    await runtime.shutdown();
    for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
  });

  it("一批真实图片走完吸入发布，域代码一个字节都没拿到", async () => {
    const batch = runtime.beginIntake(rootRef);
    for (let i = 0; i < 8; i += 1) {
      const item = await batch.add(`photos/p${i}.png`);
      // 回执只有长度和摘要。**这个调用不返回字节，也没有别的入口能拿到整份。**
      expect(item.byteLength).toBe(PNG.byteLength + 1);
      expect(item.digest).toMatch(/^[0-9a-f]{64}$/);
      // 这条守的是「回执里不许长出装字节的字段」。加字段就得在这里过一眼。
      expect(Object.keys(item).sort()).toEqual([
        "byteLength",
        "digest",
        "label",
        "mediaType",
        "ref",
      ]);
    }
    // 八张图各不相同——不是同一份被搬了八遍。
    expect(new Set(batch.items.map((i) => i.digest)).size).toBe(8);

    const handles = await batch.publish();
    expect(handles).toHaveLength(8);
    expect(batch.state).toBe("published");

    // 发布之后才可读，而且**只能分块读**。
    const first = handles[0]!;
    const chunk = await runtime.resources.readChunk(first.ref, 0, 4);
    expect(chunk.bytes.byteLength).toBe(4);
    // PNG 魔数：确实是那份文件的字节，不是占位。
    expect([...chunk.bytes]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    // 同步读要说实话：不是「没发布」，是字节根本不在这一侧。
    const wrong = await failure(async () => runtime.resources.read(first.ref, 0, 4));
    expect(wrong.code).toBe("RESOURCE_HOST_BACKED");
  });

  it("取消之后读正式资源失败", async () => {
    const batch = runtime.beginIntake(rootRef);
    const item = await batch.add("photos/p0.png");
    await batch.cancel();
    expect(batch.state).toBe("cancelled");

    const error = await failure(() => runtime.resources.readChunk(item.ref, 0, 4));
    expect(error.code).toBe("RESOURCE_NOT_PUBLISHED");
    // 取消过的批不能再发布。
    expect((await failure(() => batch.publish())).code).toBe("RESOURCE_BATCH_FAILED");
  });

  it("越根和符号链接逃逸都失败，而且一个字节都没搬", async () => {
    const outside = mkdtempSync(join(tmpdir(), "prologue-outside-"));
    writeFileSync(join(outside, "secret.png"), PNG);
    symlinkSync(join(outside, "secret.png"), join(project, "photos", "link.png"));

    const batch = runtime.beginIntake(rootRef);
    expect((await failure(() => batch.add("../outside/secret.png"))).code).toBe("ROOT_PATH_DENIED");
    // O_NOFOLLOW：最后一段是符号链接就是逃逸尝试，不是「找不到」。
    expect((await failure(() => batch.add("photos/link.png"))).code).toBe("ROOT_PATH_DENIED");
    expect(batch.items).toHaveLength(0);
    rmSync(outside, { recursive: true, force: true });
  });

  it("上限在搬字节之前就拦", async () => {
    const tight = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "prologue-tight-")) }),
      preset: "local-agent",
      require: ["resource.intake"],
      config: { resource: { intake: { maxItemsPerBatch: 2, maxItemBytes: 4, maxBatchBytes: 1024 } } },
    });
    const root = (await tight.workspace.authorize({ path: project })).ref;
    const batch = tight.beginIntake(root);
    // 单份过大：这张 PNG 比 4 字节大。Host 在 fstat 那一刻就判，
    // **一个字节都没读**——不是整份读完算完摘要再说「太大了」。
    const tooBig = await failure(() => batch.add("photos/p0.png"));
    expect(tooBig.code).toBe("RESOURCE_LIMIT_EXCEEDED");
    expect(tooBig.message).toContain("nothing was read");
    await tight.shutdown();
  });

  it("HP-25：启动时清掉已经不在的进程留下的暂存（密钥随进程没了，解不开），活着的进程的不碰", async () => {
    const dead = join(store, "intake", "2147483646-dead", "published");
    const live = join(store, "intake", `${String(process.pid)}-beef`, "published");
    for (const dir of [dead, live]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "left-over"), "ciphertext");
    }
    createNodeHost({ storageRoot: store });
    expect(existsSync(join(store, "intake", "2147483646-dead"))).toBe(false);
    expect(existsSync(join(live, "left-over"))).toBe(true);
  });

  it("发布中途一份不见了，整批一个都不发", async () => {
    const batch = runtime.beginIntake(rootRef);
    await batch.add("photos/p0.png");
    const second = await batch.add("photos/p1.png");
    // 把 Host 暂存里的一份抹掉，模拟发布时它已经不在了。
    for (const dir of intakeDirs(store, "staged")) rmSync(dir, { recursive: true, force: true });

    expect((await failure(() => batch.publish())).code).toBe("RESOURCE_BATCH_FAILED");
    // 关键：**没有发一半**——另一份也读不出来。
    expect((await failure(() => runtime.resources.readChunk(second.ref, 0, 4))).code).toBe(
      "RESOURCE_NOT_PUBLISHED",
    );
  });

  /*
   * 敏感正文落盘必须是密文，而且**每一份自己一把密钥**。
   *
   * 「销毁先废这一条的密钥」只有在每份一把密钥时才说得通——共享一把的话，
   * 毁一条等于毁全部。这里直接翻磁盘：那份文件里不能出现原始字节。
   */
  it("暂存的字节在盘上是密文，不是明文躺着", async () => {
    const marker = Buffer.from("SENSITIVE-MARKER-DO-NOT-LEAK", "utf8");
    writeFileSync(join(project, "photos", "secret.png"), Buffer.concat([PNG, marker]));

    const batch = runtime.beginIntake(rootRef);
    await batch.add("photos/secret.png");
    await batch.publish();

    // 把 intake 目录整个翻一遍，一个字节一个字节地找那串标记。
    const roots = [...intakeDirs(store, "staged"), ...intakeDirs(store, "published")];
    let looked = 0;
    for (const dir of roots) {
      let names: string[] = [];
      try {
        names = readdirSync(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        const raw = readFileSync(join(dir, name));
        looked += 1;
        expect(raw.includes(marker)).toBe(false);
        // 连 PNG 头都不该以明文出现。
        expect(raw.subarray(0, 8).equals(PNG.subarray(0, 8))).toBe(false);
      }
    }
    // 别让这条因为「一个文件都没翻到」而假绿。
    expect(looked).toBeGreaterThan(0);
  });

  /*
   * 销毁：**先废这一条的密钥**。
   *
   * 判据不是「文件没了」——那只证明删掉了。真正的判据是**别的那份不受
   * 影响**：每份一把密钥，毁一条不能连坐。共享一把密钥的实现过不了这条。
   */
  it("销毁一份之后它读不出来，而同一批里另一份照常读得到", async () => {
    const batch = runtime.beginIntake(rootRef);
    const doomed = await batch.add("photos/p0.png");
    const kept = await batch.add("photos/p1.png");
    await batch.publish();

    // 两份本来都读得到。
    expect((await runtime.resources.readChunk(doomed.ref, 0)).bytes.byteLength).toBeGreaterThan(0);
    expect((await runtime.resources.readChunk(kept.ref, 0)).bytes.byteLength).toBeGreaterThan(0);

    // 经**资源层**撤销——App 拿不到 stageId，那是 Host 内部的事。
    await runtime.resources.revoke(doomed.ref);

    // 被毁的那份：**密钥没了就解不开**，报的是不可用而不是空内容。
    await expect(runtime.resources.readChunk(doomed.ref, 0)).rejects.toThrow();
    // 另一份一点没受影响——这才说明每份一把密钥。
    expect((await runtime.resources.readChunk(kept.ref, 0)).bytes.byteLength).toBeGreaterThan(0);
  });

  /*
   * 大于一块的文件要能完整读回来。
   *
   * 加密改成了定长分块，这条守的是分块边界没写错——不然只有小文件是对的，
   * 大文件会在第二块开头就崩，而现有测试用的都是几十字节的 PNG。
   */
  it("跨多个块的文件，读回来和原文一模一样", async () => {
    // 三块多一点：64KB 的块，这里放 150KB。
    const big = Buffer.alloc(150 * 1024);
    for (let i = 0; i < big.byteLength; i += 1) {
      big[i] = (i * 31 + 7) % 251;
    }
    writeFileSync(join(project, "photos", "big.bin"), big);

    const batch = runtime.beginIntake(rootRef);
    const item = await batch.add("photos/big.bin");
    expect(item.byteLength).toBe(big.byteLength);
    await batch.publish();

    // 经公开入口分块读回来，拼起来必须逐字节等于原文。
    const parts: Uint8Array[] = [];
    let offset = 0;
    for (;;) {
      const chunk = await runtime.resources.readChunk(item.ref, offset);
      if (chunk.bytes.byteLength === 0) {
        break;
      }
      parts.push(chunk.bytes);
      offset += chunk.bytes.byteLength;
      if (chunk.done) {
        break;
      }
    }
    expect(Buffer.concat(parts.map((p) => Buffer.from(p))).equals(big)).toBe(true);
  });

  it("holdBytes 按 4096 字节窗口识别 WebM、带 XML 头的 SVG 与 DOCX，与 open/stage 一致", async () => {
    const host = createNodeHost({ storageRoot: store });
    const intake = host.intake!;
    const svg = new TextEncoder().encode(
      '<?xml version="1.0" encoding="UTF-8"?>\n<!-- header --><svg xmlns="http://www.w3.org/2000/svg"/>',
    );
    const svgReceipt = await intake.holdBytes({ stageId: "hold-svg", bytes: svg });
    expect(svgReceipt.mediaType).toBe("image/svg+xml");

    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(24, 0x9f), Buffer.from("webm")]);
    const webmReceipt = await intake.holdBytes({ stageId: "hold-webm", bytes: webm });
    expect(webmReceipt.mediaType).toBe("video/webm");

    const docx = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(26, 0), Buffer.from("word/document.xml")]);
    const docxReceipt = await intake.holdBytes({ stageId: "hold-docx", bytes: docx });
    expect(docxReceipt.mediaType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");

    const unknown = await failure(() =>
      intake.holdBytes({ stageId: "hold-bad", bytes: new TextEncoder().encode("plain text") }),
    );
    expect(unknown.code).toBe("RESOURCE_PARSE_FAILED");
  });
});

describe("没挂上这个能力时", () => {
  it("内存 Host 明确报不可用，且外部副作用为零", async () => {
    const host = createMemoryHost();
    // 能力表说得诚实：absent，不是 present 配一个假实现。
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    expect(runtime.capabilities["resource.intake"]).toBe("absent");
    expect(host.intake).toBeUndefined();

    let code: string | undefined;
    try {
      runtime.beginIntake({ kind: "authorized-root", id: "nope", revision: 1 });
    } catch (error) {
      code = (error as PrologueError).code;
    }
    expect(code).toBe("HOST_CAPABILITY_MISSING");
    await runtime.shutdown();
  });

  it("App 要求这个能力而 Host 没有时，创建就失败", async () => {
    const error = await failure(() =>
      createRuntime({ app: APP, host: createMemoryHost(), require: ["resource.intake"] }),
    );
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
  });
});
