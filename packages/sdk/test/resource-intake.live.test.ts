import { createNodeHost } from "../src/node.js";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

describe("真实本机吸入", () => {
  let project: string;
  let store: string;
  let runtime: Runtime;
  let rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];

  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "prologue-intake-"));
    store = mkdtempSync(join(tmpdir(), "prologue-intake-store-"));
    mkdirSync(join(project, "photos"), { recursive: true });
    for (let i = 0; i < 8; i += 1) {
      // 每张内容不同，摘要才区分得开。
      writeFileSync(join(project, "photos", `p${i}.png`), Buffer.concat([PNG, Buffer.from([i])]));
    }
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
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
      intakeLimits: { maxItemsPerBatch: 2, maxItemBytes: 4, maxBatchBytes: 1024 },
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

  it("发布中途一份不见了，整批一个都不发", async () => {
    const batch = runtime.beginIntake(rootRef);
    await batch.add("photos/p0.png");
    const second = await batch.add("photos/p1.png");
    // 把 Host 暂存里的一份抹掉，模拟发布时它已经不在了。
    rmSync(join(store, "intake", "staged"), { recursive: true, force: true });

    expect((await failure(() => batch.publish())).code).toBe("RESOURCE_BATCH_FAILED");
    // 关键：**没有发一半**——另一份也读不出来。
    expect((await failure(() => runtime.resources.readChunk(second.ref, 0, 4))).code).toBe(
      "RESOURCE_NOT_PUBLISHED",
    );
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
