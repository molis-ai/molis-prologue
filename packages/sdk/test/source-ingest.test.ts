import { describe, expect, it } from "vitest";
import {
  chunkText,
  createSourceRegistry,
  DEFAULT_INGEST_LIMITS,
  ingest,
  ingestWebPage,
  type IngestItem,
  type IngestProgress,
  type PrologueError,
  type SourceCitation,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

function ready() {
  const registry = createSourceRegistry();
  const source = registry.register({
    id: "docs",
    kind: "local-directory",
    label: "the docs",
    // 本地来源必须给 **Host 签发的不透明根引用**，不给路径。
    rootRef: mintRef("authorized-root", "r1"),
  });
  return { registry, ref: source.ref };
}

const file = (origin: string, text: string): IngestItem => ({ origin, read: async () => text });
const broken = (origin: string): IngestItem => ({
  origin,
  read: async () => {
    throw new Error("permission denied");
  },
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("切块", () => {
  it("**按空行切,不从句子中间劈开**", () => {
    // 纯按长度切的话，命中之后人看到的是半句话。
    const chunks = chunkText("第一段。\n\n第二段。\n\n第三段。", "a.md");
    expect(chunks.map((one) => one.text)).toEqual(["第一段。", "第二段。", "第三段。"]);
    // 每一块都带着出处——**命中要带着它**。
    expect(chunks.every((one) => one.origin === "a.md")).toBe(true);
  });

  it("**一段太长了才按长度硬切**", () => {
    const chunks = chunkText("x".repeat(50), "a.md", { maxChunkChars: 20, maxChunks: 100 });
    expect(chunks.map((one) => one.text.length)).toEqual([20, 20, 10]);
  });

  it("空段落不成块", () => {
    expect(chunkText("\n\n   \n\n", "a.md")).toEqual([]);
  });
});

describe("摄入是一次有界动作", () => {
  it("**摄完之后搜得到,而且命中带出处**", async () => {
    const { registry, ref } = ready();
    const receipt = await ingest({
      registry,
      ref,
      items: [file("a.md", "登录失败要有测试"), file("b.md", "部署走 staging")],
    });
    expect(receipt.build.ready).toBe(true);
    expect(receipt.read).toBe(2);
    const found = registry.search({ ref, query: "登录" });
    expect(found.hits).toHaveLength(1);
    expect(found.hits[0]?.chunk.origin).toBe("a.md");
  });

  it("**有进度**", async () => {
    const seen: IngestProgress[] = [];
    const { registry, ref } = ready();
    await ingest({
      registry,
      ref,
      items: [file("a.md", "一"), file("b.md", "二"), file("c.md", "三")],
      onProgress: (one) => seen.push(one),
    });
    expect(seen.map((one) => one.done)).toEqual([1, 2, 3]);
    expect(seen.every((one) => one.total === 3)).toBe(true);
    expect(seen.map((one) => one.at)).toEqual(["a.md", "b.md", "c.md"]);
  });

  it("**坏块隔离,不拖垮整源**", async () => {
    /*
     * 一份读不了的文件（权限、坏字节、软链断了）不该让另外九十九份
     * 也进不来。
     */
    const { registry, ref } = ready();
    const receipt = await ingest({
      registry,
      ref,
      items: [file("a.md", "好的"), broken("bad.md"), file("c.md", "也好的")],
    });
    expect(receipt.read).toBe(2);
    expect(receipt.quarantined).toBe(1);
    // 隔离名单里说得出是哪一份、为什么。
    expect(receipt.build.quarantined.map((one) => one.id)).toContain("bad.md");
    expect(receipt.build.quarantined.find((one) => one.id === "bad.md")?.why).toContain(
      "permission denied",
    );
    // 而好的那两份进了索引。
    expect(registry.search({ ref, query: "好的" }).hits.length).toBeGreaterThan(0);
  });

  it("**可取消,而且取消的半成品不是就绪**", async () => {
    /*
     * 拿读到一半的那几份去建版本，切出来的东西看起来像一版完整索引
     * ——而它缺了后面全部内容，搜的人不会知道。
     */
    const { registry, ref } = ready();
    let at = 0;
    const receipt = await ingest({
      registry,
      ref,
      items: [file("a.md", "一"), file("b.md", "二"), file("c.md", "三")],
      cancelled: () => {
        at += 1;
        return at > 2;
      },
    });
    expect(receipt.cancelled).toBe(true);
    expect(receipt.build.ready).toBe(false);
    // 没有就绪版本，所以搜索明确失败——不是「搜出来是空的」。
    expect(
      (await failure(async () => registry.search({ ref, query: "一" }))).code,
    ).toBe("SOURCE_INDEX_NOT_READY");
  });

  it("**一份读到一半不切断**", async () => {
    // 切在中间的话，那一份是完整读进来的还是半份，谁也说不清。
    let inside = false;
    const { registry, ref } = ready();
    const receipt = await ingest({
      registry,
      ref,
      items: [
        {
          origin: "a.md",
          read: async () => {
            inside = true;
            await new Promise((resolve) => setTimeout(resolve, 5));
            return "读完了";
          },
        },
      ],
      cancelled: () => inside,
    });
    expect(receipt.cancelled).toBe(false);
    expect(receipt.read).toBe(1);
  });

  it("**超界就整份不索引,不静默丢后面的**", async () => {
    // 静默丢掉的话，搜不到的东西看起来只是「没有」——而它明明在源里。
    const { registry, ref } = ready();
    const error = await failure(() =>
      ingest({
        registry,
        ref,
        items: Array.from({ length: 20 }, (_, at) => file(`f${at}.md`, `第 ${at} 份`)),
        limits: { maxChunkChars: 100, maxChunks: 5 },
      }),
    );
    expect(error.code).toBe("SOURCE_LIMIT_EXCEEDED");
    expect(error.message).toContain("nothing was indexed");
  });
});

describe("公开网页摄入", () => {
  it("**抓一次就变成可检索的资料版本**", async () => {
    const { registry } = ready();
    const source = registry.register({
      id: "spec",
      kind: "web-page",
      label: "the spec page",
    });
    const receipt = await ingestWebPage({
      registry,
      ref: source.ref,
      url: "https://example.com/spec",
      fetch: async () => ({ text: "第一节。\n\n第二节讲登录。", truncated: false }),
    });
    expect(receipt.build.ready).toBe(true);
    const found = registry.search({ ref: source.ref, query: "登录" });
    expect(found.hits).toHaveLength(1);
    // 出处是那个地址——命中说得出从哪来。
    expect(found.hits[0]?.chunk.origin).toBe("https://example.com/spec");
  });

  it("**默认不订阅**：抓一次就是一次", async () => {
    /*
     * 这是一次抓取，不是一个盯着那个地址的东西。要更新就再摄一次
     * ——而那是人的决定。
     */
    let hits = 0;
    const { registry } = ready();
    const source = registry.register({ id: "spec", kind: "web-page", label: "x" });
    await ingestWebPage({
      registry,
      ref: source.ref,
      url: "https://example.com/spec",
      fetch: async () => {
        hits += 1;
        return { text: "内容", truncated: false };
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(hits).toBe(1);
  });

  it("**截断的那一份不进索引**", async () => {
    /*
     * 半页内容建出来的索引和整页的长得一模一样，而搜的人会以为
     * 「这一页里没有」——它可能就在被切掉的后半截里。
     */
    const { registry } = ready();
    const source = registry.register({ id: "spec", kind: "web-page", label: "x" });
    const receipt = await ingestWebPage({
      registry,
      ref: source.ref,
      url: "https://example.com/big",
      fetch: async () => ({ text: "前半页", truncated: true }),
    });
    // 抓失败按坏块算：这一份进隔离名单，而不是建出一版残索引。
    expect(receipt.quarantined).toBe(1);
    expect(receipt.build.quarantined[0]?.why).toContain("not indexed");
  });

  it("**和本地走同一道门**：都交给同一个 `build`", async () => {
    // 分两条路的话，两边的坏块隔离、上界、取消迟早会长得不一样。
    const { registry } = ready();
    const web = registry.register({ id: "w", kind: "web-page", label: "w" });
    const receipt = await ingestWebPage({
      registry,
      ref: web.ref,
      url: "https://example.com/a",
      fetch: async () => ({ text: "一段。\n\n又一段。", truncated: false }),
    });
    // 同一份回执形状、同一个就绪判据。
    expect(Object.keys(receipt).sort()).toEqual(["build", "cancelled", "quarantined", "read"]);
    expect(receipt.build.chunks).toHaveLength(2);
  });
});

describe("从上下文拿掉 ≠ 删除源", () => {
  const pack = (registry: ReturnType<typeof createSourceRegistry>, ref: ReturnType<typeof mintRef>) =>
    [
      { sourceRef: ref, revision: 1, chunkId: "a.md#0" },
      { sourceRef: mintRef("source", "other"), revision: 1, chunkId: "z#0" },
    ] as unknown as readonly SourceCitation[];

  it("**从这次打包里拿掉,源还在,别处照样搜得到**", async () => {
    const { registry, ref } = ready();
    await ingest({ registry, ref, items: [file("a.md", "还在的内容")] });
    const trimmed = registry.omitFromPack({ pack: pack(registry, ref), ref });
    expect(trimmed).toHaveLength(1);
    // **源一点没动。**
    expect(registry.get(ref).revoked).toBe(false);
    expect(registry.search({ ref, query: "还在" }).hits.length).toBeGreaterThan(0);
  });

  it("**这个函数连改那张表的能力都没有**", async () => {
    // 「拿掉 ≠ 删除」在结构上成立，不是一句注释。
    const { registry, ref } = ready();
    await ingest({ registry, ref, items: [file("a.md", "内容")] });
    const before = registry.list().length;
    registry.omitFromPack({ pack: pack(registry, ref), ref });
    registry.omitFromPack({ pack: pack(registry, ref), ref });
    expect(registry.list()).toHaveLength(before);
  });

  it("**真删要先撤**", async () => {
    /*
     * 一个还在被搜、被引的源突然消失，正在用它的那一次会拿到一个
     * 说不清的失败。
     */
    const { registry, ref } = ready();
    await ingest({ registry, ref, items: [file("a.md", "内容")] });
    const error = await failure(() => registry.purge(ref));
    expect(error.code).toBe("SOURCE_NOT_FOUND");
    expect(error.message).toContain("revoke it first");
    expect(registry.list()).toHaveLength(1);
  });

  it("**撤过之后才删得掉,而且叫得动按密钥作废**", async () => {
    const purged: string[] = [];
    const registry = createSourceRegistry(async (ref) => {
      purged.push(ref.id);
    });
    const source = registry.register({
      id: "docs",
      kind: "local-directory",
      label: "x",
      rootRef: mintRef("authorized-root", "r1"),
    });
    await ingest({ registry, ref: source.ref, items: [file("a.md", "内容")] });
    registry.revoke(source.ref);
    await registry.purge(source.ref);
    expect(registry.list()).toEqual([]);
    // **按密钥作废那一步真的被叫起来了。**
    expect(purged).toEqual([source.ref.id]);
  });

  it("**没接作废的时候不假装做了真删**", async () => {
    // 不给就是「只从内存里清掉」——它没有能力做真删。
    const { registry, ref } = ready();
    registry.revoke(ref);
    await expect(registry.purge(ref)).resolves.toBeUndefined();
    expect(registry.list()).toEqual([]);
  });

  it("**再删一次不是错误**", async () => {
    const { registry, ref } = ready();
    registry.revoke(ref);
    await registry.purge(ref);
    await expect(registry.purge(ref)).resolves.toBeUndefined();
  });
});
