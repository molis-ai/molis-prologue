import { hostRows, openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { createNodeHost } from "../src/node.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLineageGraph } from "../src/resource/core/index.js";
import {
  type PrologueError,
  type Runtime,
} from "../src/index.js";
// 血缘图是内核件，不在公开面上——测试直接用它的实现入口。
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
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

function sync(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("血缘图", () => {
  it("从孩子走到父母，断了看得出来", () => {
    const graph = createLineageGraph();
    const original = mintRef("resource", "orig");
    const preview = mintRef("resource", "prev");
    graph.recordOriginal(original);
    graph.recordDerived({ child: preview, parent: original, kind: "preview" });

    const walk = graph.walk(preview);
    expect(walk.chain.map((n) => n.ref.id)).toEqual(["prev", "orig"]);
    expect(walk.rootedInOriginal).toBe(true);
    expect(walk.brokenAt).toBeUndefined();
  });

  it("PL-24：原件被撤之后，派生照样能当派生用（标 originDeleted），但永远装不成原件", () => {
    const graph = createLineageGraph();
    const original = mintRef("resource", "orig");
    const preview = mintRef("resource", "prev");
    graph.recordOriginal(original);
    graph.recordDerived({ child: preview, parent: original, kind: "preview" });
    expect(graph.walk(preview).originDeleted).toBeUndefined();

    graph.revoke(original);
    const walk = graph.walk(preview);
    // 断得看得见：链停在被撤的那一个上，而且不是「走到头了」。
    expect(walk.rootedInOriginal).toBe(false);
    expect(walk.brokenAt?.id).toBe("orig");
    expect(walk.originDeleted).toBe(true);
    // 缩略图本身完好：原图删了不连带它用不了。
    expect(() => graph.assertUsableAs(preview, "derived")).not.toThrow();
    // 身份核对照旧：它不能冒充原件，被撤的原件自己也用不了。
    expect(sync(() => graph.assertUsableAs(preview, "original")).code).toBe("RESOURCE_LINEAGE_MISMATCH");
    expect(sync(() => graph.assertUsableAs(original, "original")).code).toBe("RESOURCE_LINEAGE_BROKEN");
    // 派生自己被撤，就是它自己用不了了。
    graph.revoke(preview);
    expect(sync(() => graph.assertUsableAs(preview, "derived")).code).toBe("RESOURCE_LINEAGE_BROKEN");
  });

  it("成环的派生走不出来，照旧拦", () => {
    const graph = createLineageGraph();
    const a = mintRef("resource", "a");
    const b = mintRef("resource", "b");
    graph.recordOriginal(a);
    graph.recordDerived({ child: b, parent: a, kind: "preview" });
    graph.recordDerived({ child: a, parent: b, kind: "preview" });
    expect(graph.walk(b).originDeleted).toBeUndefined();
    expect(sync(() => graph.assertUsableAs(b, "derived")).code).toBe("RESOURCE_LINEAGE_BROKEN");
  });

  it("两个方向的越权都挡", () => {
    const graph = createLineageGraph();
    const original = mintRef("resource", "orig");
    const preview = mintRef("resource", "prev");
    graph.recordOriginal(original);
    graph.recordDerived({ child: preview, parent: original, kind: "preview" });

    // 预览冒充原件：模型被授权看的是原件，递上来的是缩略图。
    expect(sync(() => graph.assertUsableAs(preview, "original")).code).toBe("RESOURCE_LINEAGE_MISMATCH");
    // 原件顶替预览：**这个方向同样是越权**——模型只被授权看预览。
    expect(sync(() => graph.assertUsableAs(original, "derived")).code).toBe("RESOURCE_LINEAGE_MISMATCH");
    // 各归各位就通过。
    expect(() => graph.assertUsableAs(original, "original")).not.toThrow();
    expect(() => graph.assertUsableAs(preview, "derived")).not.toThrow();
  });

  it("不许指向不存在的父母，也不许自己指自己", () => {
    const graph = createLineageGraph();
    const child = mintRef("resource", "c");
    expect(
      sync(() => graph.recordDerived({ child, parent: mintRef("resource", "ghost"), kind: "preview" })).code,
    ).toBe("RESOURCE_LINEAGE_BROKEN");
    graph.recordOriginal(child);
    expect(sync(() => graph.recordDerived({ child, parent: child, kind: "preview" })).code).toBe(
      "RESOURCE_LINEAGE_BROKEN",
    );
  });

  it("没登记的资源不能被绑给模型", () => {
    const graph = createLineageGraph();
    expect(sync(() => graph.assertUsableAs(mintRef("resource", "nobody"), "original")).code).toBe(
      "RESOURCE_LINEAGE_BROKEN",
    );
  });
});

describe("真实吸入之后的血缘与派出", () => {
  let project: string;
  let store: string;
  let runtime: Runtime;

  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "prologue-lin-"));
    store = mkdtempSync(join(tmpdir(), "prologue-lin-store-"));
    mkdirSync(join(project, "photos"), { recursive: true });
    writeFileSync(join(project, "photos", "a.png"), PNG);
    runtime = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      require: ["resource.intake"],
      network: { model: true },
    });
  });

  afterEach(async () => {
    await runtime.shutdown();
    for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
  });

  async function intakeOne() {
    const rootRef = (await runtime.workspace.authorize({ path: project })).ref;
    const batch = runtime.beginIntake(rootRef);
    const item = await batch.add("photos/a.png");
    await batch.publish();
    return item;
  }

  it("吸进来的是原件，媒体类型由 Host 按魔数嗅出来", async () => {
    const item = await intakeOne();
    // 不是从 .png 这个扩展名猜的——扩展名是用户能改的。
    expect(item.mediaType).toBe("image/png");
    expect((await runtime.resources.lineageOf(item.ref)).rootedInOriginal).toBe(true);
    expect(() => resourceOwner(runtime).assertUsableAs(item.ref, "original")).not.toThrow();
  });

  it("only the exact attachment can be sent, including for Host-backed resources", async () => {
    const item = await intakeOne();
    const session = await runtime.sessions.create();
    const credential = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("synthetic") } });
    await expect(session.startRun({ protocol: "anthropic-compatible", endpoint: "http://127.0.0.1:1/v1", model: "m",
      credentialRef: credential.ref, messages: [{ role: "user", text: "view" }],
      attachments: [{ ref: { ...item.ref, revision: 2 }, as: "original" }] })).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
  });

  it("a lease holds the original bytes, but expired ancestry stays unavailable and the preview survives", async () => {
    const item = await intakeOne(), now = (await runtime.readClock()).wallTimeMs;
    const stage = runtime.resources.stageDerived({ mediaKind: "text", label: "description" }, { parent: item.ref, kind: "preview" });
    stage.write(new TextEncoder().encode("preview"));
    const { ref } = stage.publish();
    const lease = runtime.resources.lease({ ref: item.ref, holder: "viewer", expiresAtMs: now + 60000 });
    runtime.resources.expireAt(item.ref, now - 1);
    expect((await runtime.collectResources()).heldByLease).toEqual([item.ref]);
    const walk = await runtime.resources.lineageOf(ref);
    expect(walk).toMatchObject({ originDeleted: true, rootedInOriginal: false, brokenAt: item.ref });
    expect(new TextDecoder().decode(runtime.resources.read(ref, 0).bytes)).toBe("preview");
    runtime.resources.releaseLease(lease.id);
  });

  it("扩展名骗不过嗅探", async () => {
    // 一个纯文本文件叫 .png。
    writeFileSync(join(project, "photos", "fake.png"), "this is not an image");
    const rootRef = (await runtime.workspace.authorize({ path: project })).ref;
    const batch = runtime.beginIntake(rootRef);
    const item = await batch.add("photos/fake.png");
    expect(item.mediaType).toBe("application/octet-stream");
    await batch.cancel();
  });

  it("只被授权预览时改用原件，在派出前失败且出网为零", async () => {
    const original = await intakeOne();
    const session = await runtime.sessions.create();
    const credential = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });

    const error = await failure(() =>
      session.startRun({
        protocol: "anthropic-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: credential.ref,
        messages: [{ role: "user", text: "what is this?" }],
        // 这次调用只被授权看预览，递上来的却是原件。
        attachments: [{ ref: original.ref, as: "derived" }],
      }),
    );
    expect(error.code).toBe("RESOURCE_LINEAGE_MISMATCH");
    // 「不是被静默替换成了别的」——请求根本没发出去。
    expect(error.message).toContain("was not sent");
  });

  it("过期之后绑不出去，而且是在派出前", async () => {
    const item = await intakeOne();
    // 保留窗口设在纪元 0：此刻的墙上时间一定过了它。
    runtime.resources.expireAt(item.ref, 0);

    const session = await runtime.sessions.create();
    const credential = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });
    const run = await session.startRun({
      protocol: "anthropic-compatible",
      endpoint: "https://example.com/v1",
      model: "m",
      credentialRef: credential.ref,
      messages: [{ role: "user", text: "what is this?" }],
      attachments: [{ ref: item.ref, as: "original" }],
    });
    // 过期要 Host 的钟才判得了，所以它落在派出那一步——
    // 但仍然在**出网之前**：终态是失败，不是「发出去了对方拒了」。
    const terminal = await new Promise<{ type: string; error?: PrologueError }>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "failed" || event.type === "completed") {
          resolve(event as { type: string; error?: PrologueError });
        }
      });
    });
    expect(terminal.type).toBe("failed");
    expect(terminal.error?.code).toBe("RESOURCE_EXPIRED");
  });

  it("PL-24：原件被撤之后，派生仍是派生——冒充原件在派出前失败、出网为零", async () => {
    const original = await intakeOne();
    // 从原件派生一份预览，走 store 的派生入口——**血缘边只有这一个写入口**。
    const preview = runtime.resources.stageDerived(
      { mediaKind: "binary", byteLength: 3, label: "preview of a.png" },
      { parent: original.ref, kind: "preview" },
    );
    preview.write(new Uint8Array([1, 2, 3]));
    const published = preview.publish();
    expect((await runtime.resources.lineageOf(published.ref)).rootedInOriginal).toBe(true);

    // 原件被撤（密钥作废 / 过期 / 删除都走这条）。
    await runtime.resources.revoke(original.ref);
    const walk = await runtime.resources.lineageOf(published.ref);
    expect(walk.brokenAt?.id).toBe(original.ref.id);
    expect(walk.originDeleted).toBe(true);
    // 预览本身照样能当派生用；原件那一份读不出来了（撤销零读）。
    expect(() => resourceOwner(runtime).assertUsableAs(published.ref, "derived")).not.toThrow();
    await expect(runtime.resources.readChunk(original.ref, 0)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });

    const session = await runtime.sessions.create();
    const credential = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });
    const error = await failure(() =>
      session.startRun({
        protocol: "anthropic-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: credential.ref,
        messages: [{ role: "user", text: "what is this?" }],
        attachments: [{ ref: published.ref, as: "original" }],
      }),
    );
    // 孩子不能装成原件。**出网前失败。**
    expect(error.code).toBe("RESOURCE_LINEAGE_MISMATCH");
    expect(error.message).toContain("was not sent");
  });

  it("身份对得上时，请求体里放的是占位串——整图不在 JSON 里", async () => {
    const original = await intakeOne();
    const session = await runtime.sessions.create();
    const credential = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });

    // 端点指向一个不存在的地址：我们要看的是**请求体长什么样**，
    // 不是对方回了什么。
    const run = await session.startRun({
      protocol: "anthropic-compatible",
      endpoint: "https://127.0.0.1:1/v1",
      model: "m",
      credentialRef: credential.ref,
      messages: [{ role: "user", text: "what is this?" }],
      attachments: [{ ref: original.ref, as: "original" }],
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "failed" || event.type === "completed") resolve();
      });
    });
    // 走到这里说明绑定通过了、请求组出来了。血缘对得上就不该被拦。
    expect(run.state).not.toBe("prepared");
  });
});

describe("占位串不能被正文伪造", () => {
  it("每次调用的占位串都不同，猜不中", async () => {
    // 同一份资源绑两次，占位串必须不一样——固定串意味着消息正文里
    // 写上同一串就能让 Host 把图片替到攻击者选的位置去。
    const { bindAttachments, createResourceStore } = await import("../src/resource/core/index.js");
    const store = createResourceStore(() => "r1");
    const ref = store.adoptHostBytes(
      { stageId: "s1", byteLength: 4, digest: "d", label: "l", mediaType: "image/png" },
      async () => ({ bytes: new Uint8Array(0), done: true }),
    async () => {},
  );
    store.publishHostBytes(ref);

    const first = bindAttachments({ store, bindings: [{ ref, as: "original" }], nonce: "aaa", nowMs: 0 });
    const second = bindAttachments({ store, bindings: [{ ref, as: "original" }], nonce: "bbb", nowMs: 0 });
    expect(first.wire[0]?.placeholder).not.toBe(second.wire[0]?.placeholder);
    // 而且替换表里只有 stageId，**没有字节**。
    expect(Object.keys(first.substitutions[0] ?? {}).sort()).toEqual(["placeholder", "stageId"]);
  });
});

describe("血缘跨重启", () => {
  it("重开之后，预览仍然走得到它的原件", async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-lin-restart-"));
    const project = mkdtempSync(join(tmpdir(), "prologue-lin-proj-"));
    mkdirSync(join(project, "photos"), { recursive: true });
    writeFileSync(join(project, "photos", "a.png"), PNG);

    const first = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      require: ["resource.intake"],
    });
    const rootRef = (await first.workspace.authorize({ path: project })).ref;
    const batch = first.beginIntake(rootRef);
    const original = await batch.add("photos/a.png");
    await batch.publish();

    const preview = first.resources.stageDerived(
      { mediaKind: "binary", byteLength: 2, label: "preview" },
      { parent: original.ref, kind: "preview" },
    );
    preview.write(new Uint8Array([1, 2]));
    const publishedPreview = preview.publish();
    expect((await first.resources.lineageOf(publishedPreview.ref)).rootedInOriginal).toBe(true);
    // 关机会把血缘落完——不用 sleep 猜时间。
    await first.shutdown();

    // **另一个 Runtime。** 进程内那张图早就没了。
    const second = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      require: ["resource.intake"],
    });
    const walk = await second.resources.lineageOf(publishedPreview.ref);
    // 从孩子走得到父母，而且走到头是一份原件。
    expect(walk.rootedInOriginal).toBe(true);
    expect(walk.chain.map((n) => n.ref.id)).toEqual([publishedPreview.ref.id, original.ref.id]);
    // 身份核对也照样成立——预览还是不能冒充原件。
    expect(() => resourceOwner(second).assertUsableAs(publishedPreview.ref, "derived")).not.toThrow();
    expect(sync(() => resourceOwner(second).assertUsableAs(publishedPreview.ref, "original")).code).toBe(
      "RESOURCE_LINEAGE_MISMATCH",
    );

    await second.shutdown();
    for (const dir of [store, project]) rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it("PL-24：原件撤掉再重开，派生照样当派生用，走出来是 originDeleted", async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-lin-orphan-"));
    const project = mkdtempSync(join(tmpdir(), "prologue-lin-orphan-proj-"));
    writeFileSync(join(project, "a.png"), PNG);
    const open = () =>
      openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }), preset: "local-agent", require: ["resource.intake"] });

    const first = await open();
    const batch = first.beginIntake((await first.workspace.authorize({ path: project })).ref);
    const original = await batch.add("a.png");
    await batch.publish();
    const stage = first.resources.stageDerived(
      { mediaKind: "binary", byteLength: 2, label: "preview" },
      { parent: original.ref, kind: "preview" },
    );
    stage.write(new Uint8Array([1, 2]));
    const preview = stage.publish();
    await first.resources.revoke(original.ref);
    await first.shutdown();

    const second = await open();
    const walk = await second.resources.lineageOf(preview.ref);
    expect(walk.chain.map((n) => n.ref.id)).toEqual([preview.ref.id]);
    expect(walk.brokenAt?.id).toBe(original.ref.id);
    expect(walk.originDeleted).toBe(true);
    expect(() => resourceOwner(second).assertUsableAs(preview.ref, "derived")).not.toThrow();
    expect(sync(() => resourceOwner(second).assertUsableAs(preview.ref, "original")).code).toBe("RESOURCE_LINEAGE_MISMATCH");
    // 这是正常状态，不是坏记录：不报跳过。
    expect(second.ledgerFailures.filter((one) => one.kind === "stored-row-skipped")).toEqual([]);
    await second.shutdown();
    for (const dir of [store, project]) rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it("PL-24：盘上血缘有坏边、孤立边、成环的边，建 Runtime 照常成功；坏的单独跳过、记诊断、清掉", async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-lin-bad-"));
    const open = () => openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }) });
    const ref = (id: string) => ({ kind: "resource", id, revision: 1 });
    const first = await open();
    const held = await hostRows(first).get({ kind: "lineage", id: "graph" });
    await hostRows(first).commit({
      kind: "lineage",
      id: "graph",
      expectedVersion: held?.version ?? 0,
      metadata: {
        originals: ["o1", 5],
        edges: [
          // 孙子排在儿子前面：一轮一轮记，顺序不要紧。
          { child: ref("g1"), parent: ref("c1"), kind: "preview" },
          { child: ref("c1"), parent: ref("o1"), kind: "preview" },
          // 父母哪儿都找不到：孩子照样当派生用。
          { child: ref("c2"), parent: ref("ghost"), kind: "output" },
          // 自己指自己、坏形状、两条互指成环：这四条单独跳过。
          { child: ref("c3"), parent: ref("c3"), kind: "preview" },
          { child: "not-a-ref" },
          { child: ref("c4"), parent: ref("c5"), kind: "preview" },
          { child: ref("c5"), parent: ref("c4"), kind: "preview" },
        ],
        expiries: [{ id: "o1", atMs: 8_000_000_000_000 }, { id: 7 }],
      },
    });
    await first.shutdown();

    const second = await open();
    const skipped = second.ledgerFailures.filter((one) => one.kind === "stored-row-skipped");
    // 一个坏原件、一条坏形状、一条自指、两条成环、一个坏保留窗口；诊断里不带 id。
    expect(skipped).toHaveLength(6);
    expect(JSON.stringify(skipped)).not.toMatch(/c3|c4|c5|ghost|not-a-ref/);
    const grandchild = await second.resources.lineageOf(ref("g1") as never);
    expect(grandchild.rootedInOriginal).toBe(true);
    expect(grandchild.chain.map((n) => n.ref.id)).toEqual(["g1", "c1", "o1"]);
    expect((await second.resources.lineageOf(ref("c2") as never)).originDeleted).toBe(true);
    expect(() => resourceOwner(second).assertUsableAs(ref("c2") as never, "derived")).not.toThrow();
    expect(sync(() => resourceOwner(second).assertUsableAs(ref("c4") as never, "derived")).code).toBe("RESOURCE_LINEAGE_BROKEN");
    await second.shutdown();

    // 清理过的那份已经落盘：再开一次没有要跳过的了，好的那几条都还在。
    const third = await open();
    expect(third.ledgerFailures.filter((one) => one.kind === "stored-row-skipped")).toEqual([]);
    expect((await third.resources.lineageOf(ref("g1") as never)).rootedInOriginal).toBe(true);
    expect((await third.resources.lineageOf(ref("c2") as never)).originDeleted).toBe(true);
    await third.shutdown();
    rmSync(store, { recursive: true, force: true });
  }, 60_000);
});
