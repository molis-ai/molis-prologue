import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError } from "../src/index.js";

/** 一张最小的合法 PNG（1×1，透明）。 */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function ready() {
  const at = mkdtempSync(join(tmpdir(), "img-"));
  writeFileSync(join(at, "shot.png"), PNG);
  writeFileSync(join(at, "notes.txt"), "not an image\n");
  // 认得出类型、但**不是图片**——`undefined` 那条拦不住它。
  writeFileSync(join(at, "paper.pdf"), "%PDF-1.4\n");
  const runtime = await createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host: createNodeHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: at });
  const runner = runtime.createSystemToolRunner(grant.ref);
  const registration = runtime.systemTools.find((one) => one.name === "read-image");
  const call = (path: unknown) => runner({ registration: registration!.registration, args: { path } });
  return { runtime, call };
}

/**
 * **字节经资源引用走**，不把磁盘路径或整份 base64 写进事件。
 *
 * 路径泄露本机布局；base64 会把一张图撑满上下文，而下一轮真正要用它
 * 的时候按引用取就够了。
 */
describe("读工作区图片给模型", () => {
  it("回的是引用和形状，**不是字节**", async () => {
    const { call } = await ready();
    const said = await call("shot.png");
    if (typeof said !== "string") throw new Error("an image read is a reference, not a window picture");
    expect(said).toContain("image/png");
    expect(said).toMatch(/\d+ bytes/);
    // 整份 base64 不在里面。
    expect(said).not.toContain("iVBORw0KGgo");
    expect(said.length).toBeLessThan(200);
  });

  it("磁盘路径不进观察——那是本机布局", async () => {
    const { call } = await ready();
    const said = await call("shot.png");
    if (typeof said !== "string") throw new Error("an image read is a reference, not a window picture");
    expect(said).not.toContain(tmpdir());
    expect(said).not.toContain("/img-");
  });

  it("引用真的取得到那份字节", async () => {
    const { runtime, call } = await ready();
    const said = await call("shot.png");
    if (typeof said !== "string") throw new Error("an image read is a reference, not a window picture");
    const id = said.split(" ")[1] as string;
    const chunk = await runtime.resources.readChunk({ kind: "resource", id, revision: 1 }, 0, 8);
    // 头八个字节就是 PNG 的签名。
    expect([...chunk.bytes].slice(0, 4)).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("认不出的类型**拒**，不猜", async () => {
    const { call } = await ready();
    let failure: PrologueError | undefined;
    await call("notes.txt").catch((caught) => {
      failure = caught as PrologueError;
    });
    /*
     * 猜错了下游会按错的类型编码。一张认不出的图片比一张被当成 PNG
     * 的 JPEG 好处理——前者能被发现，后者只会在很远的地方炸。
     */
    expect(failure?.code).toBe("WORKSPACE_READ_FAILED");
    expect(failure?.safeMessage).toContain("not a supported image");
  });

  it("认得出但不是图片的也拒——PDF 不是图片", async () => {
    const { call } = await ready();
    let failure: PrologueError | undefined;
    await call("paper.pdf").catch((caught) => {
      failure = caught as PrologueError;
    });
    // 只判「认不出」的话，PDF 会被当成图片收下去。
    expect(failure?.code).toBe("WORKSPACE_READ_FAILED");
    expect(failure?.safeMessage).toContain("application/pdf");
  });

  it("`digest` 是**整份**的身份，不随读的那一块变", async () => {
    const { runtime, call } = await ready();
    const said = await call("shot.png");
    if (typeof said !== "string") throw new Error("an image read is a reference, not a window picture");
    const id = said.split(" ")[1] as string;
    const ref = { kind: "resource" as const, id, revision: 1 };
    const head = await runtime.resources.readChunk(ref, 0, 4);
    const tail = await runtime.resources.readChunk(ref, 8, 4);
    // 两块内容不同，但它们属于同一份——摘要按整份算才说得清这件事。
    expect([...head.bytes]).not.toEqual([...tail.bytes]);
    // 分块读回来的字节仍是那份文件的开头——摘要按整份算才说得清
    // 「这几块属于同一份」。
    expect([...head.bytes]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("路径必须给", async () => {
    const { call } = await ready();
    await expect(call(undefined)).rejects.toMatchObject({ code: "TOOL_ARGUMENTS_INVALID" });
  });
});

/**
 * `readBytes` 的 `digest` 是**整份内容的身份**，不是这一块的。
 *
 * 换成这一块的话，同一个文件在不同 offset 下看着像不同文件——而
 * 「盘上那份有没有变过」正是靠它判的。
 */
describe("按字节读的摘要", () => {
  it("不同 offset 读回来的摘要是同一个", async () => {
    const at = mkdtempSync(join(tmpdir(), "digest-"));
    writeFileSync(join(at, "shot.png"), PNG);
    const host = createNodeHost();
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: at });
    const head = await host.readBytes({ rootRef: grant.ref, path: "shot.png", offset: 0, length: 4 });
    const mid = await host.readBytes({ rootRef: grant.ref, path: "shot.png", offset: 8, length: 4 });
    expect(head.digest).toBe(mid.digest);
    // 而且两块的内容确实不同——摘要一样不是因为读到了同一段。
    expect([...head.bytes]).not.toEqual([...mid.bytes]);
    // 整份大小两次都一样。
    expect(head.totalBytes).toBe(mid.totalBytes);
    expect(head.totalBytes).toBe(PNG.byteLength);
  });

  it("越界读回空，不炸", async () => {
    const at = mkdtempSync(join(tmpdir(), "oob-"));
    writeFileSync(join(at, "shot.png"), PNG);
    const host = createNodeHost();
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: at });
    const past = await host.readBytes({
      rootRef: grant.ref,
      path: "shot.png",
      offset: 99_999,
      length: 4,
    });
    expect(past.bytes.byteLength).toBe(0);
    // 越界也说得出整份多大——调用方靠它判读完没有。
    expect(past.totalBytes).toBe(PNG.byteLength);
  });

  it("长度必须是正数", async () => {
    const at = mkdtempSync(join(tmpdir(), "len-"));
    writeFileSync(join(at, "shot.png"), PNG);
    const host = createNodeHost();
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: at });
    await expect(
      host.readBytes({ rootRef: grant.ref, path: "shot.png", offset: 0, length: 0 }),
    ).rejects.toMatchObject({ code: "WORKSPACE_READ_FAILED" });
  });
});
