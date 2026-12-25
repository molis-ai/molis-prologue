import { describe, expect, it } from "vitest";
import { createSourceRegistry } from "./support/owners.js";
import {
  chunkText,
  createPrologueError,
  createRuntime,
  
  DEFAULT_INGEST_LIMITS,
  ingest,
  ingestWebPage,
  type IngestItem,
  type IngestProgress,
  type PrologueError,
  type SourceCitation,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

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

  it("**PL-32：超界只收前面那么多、标 truncated**，不整份拒，也不静默丢", async () => {
    // 整份拒的话大目录永远建不出可搜的一版；静默丢的话，搜不到的东西看起来只是「没有」。
    const { registry, ref } = ready();
    const reads: string[] = [];
    const receipt = await ingest({
      registry,
      ref,
      items: Array.from({ length: 20 }, (_, at) => ({
        origin: `f${at}.md`,
        read: async () => {
          reads.push(`f${at}.md`);
          return `第 ${at} 份`;
        },
      })),
      limits: { maxChunkChars: 100, maxChunks: 5 },
    });
    expect(receipt.truncated).toBe(true);
    expect(receipt.build.truncated).toBe(true);
    expect(receipt.build.ready).toBe(true);
    expect(receipt.build.chunks.map((one) => one.origin)).toEqual(["f0.md", "f1.md", "f2.md", "f3.md", "f4.md"]);
    // 装满之后后面那几份不再读。
    expect(reads).toEqual(["f0.md", "f1.md", "f2.md", "f3.md", "f4.md"]);
    let called = false;
    const none = await ingest({ registry, ref, items: [{ origin: "empty", read: async () => { called = true; return "blank"; } }],
      limits: { maxChunkChars: 100, maxChunks: 0 } });
    expect(called).toBe(false);
    expect(none.truncated).toBe(true);
    expect(registry.search({ ref, query: "第 4 份" }).hits[0]?.chunk.origin).toBe("f4.md");
  });

  it("**PL-32：有坏块也切就绪**——好的那几块照样搜得到，坏的进隔离名单", () => {
    const { registry, ref } = ready();
    const build = registry.build({
      ref,
      chunks: [
        { id: "a#0", text: "好的内容", origin: "a.md" },
        { id: "b#0", text: "x".repeat(50), origin: "b.md" },
        { id: "c#0", text: "没出处", origin: " " },
      ],
      limits: { maxChunkChars: 10, maxChunks: 10 },
    });
    expect(build.ready).toBe(true);
    expect(build.quarantined.map((one) => one.id)).toEqual(["b#0", "c#0"]);
    expect(registry.get(ref).readyRevision).toBe(build.revision);
    expect(registry.search({ ref, query: "好的" }).hits).toHaveLength(1);
    // 一块好的都没有才不切：上一版继续服务。
    const empty = registry.build({ ref, chunks: [{ id: "b#0", text: "x".repeat(50), origin: "b.md" }], limits: { maxChunkChars: 10, maxChunks: 10 } });
    expect(empty.ready).toBe(false);
    expect(registry.get(ref).readyRevision).toBe(build.revision);
  });

  it("**PL-32：块数超界在建索引那一步同样截断**", () => {
    const { registry, ref } = ready();
    const build = registry.build({
      ref,
      chunks: Array.from({ length: 4 }, (_, at) => ({ id: `c${at}`, text: `块 ${at}`, origin: "a.md" })),
      limits: { maxChunkChars: 100, maxChunks: 2 },
    });
    expect(build.ready).toBe(true);
    expect(build.truncated).toBe(true);
    expect(build.chunks.map((one) => one.id)).toEqual(["c0", "c1"]);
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

  it("**PL-32：长网页照样进索引，标 truncated**", async () => {
    // 整页拒的话，一篇长文档永远搜不了；标出来，搜的人知道后半截没进来。
    const { registry } = ready();
    const source = registry.register({ id: "spec", kind: "web-page", label: "x" });
    const receipt = await ingestWebPage({
      registry,
      ref: source.ref,
      url: "https://example.com/big",
      fetch: async () => ({ text: "前半页讲登录", truncated: true }),
    });
    expect(receipt.quarantined).toBe(0);
    expect(receipt.truncated).toBe(true);
    expect(receipt.build.truncated).toBe(true);
    expect(receipt.build.ready).toBe(true);
    expect(registry.search({ ref: source.ref, query: "登录" }).hits).toHaveLength(1);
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

  it("**PL-32：没撤过也能直接真删**——先撤再清，旧引用在出网前失败", async () => {
    const purged: string[] = [];
    const registry = createSourceRegistry(async (one) => {
      purged.push(one.id);
    });
    const source = registry.register({ id: "docs", kind: "local-directory", label: "x", rootRef: mintRef("authorized-root", "r1") });
    const receipt = await ingest({ registry, ref: source.ref, items: [file("a.md", "内容")] });
    const citation = { sourceRef: source.ref, revision: receipt.build.revision, chunkIds: ["a.md#0"] };
    await registry.purge(source.ref);
    expect(registry.list()).toEqual([]);
    expect(purged).toEqual([source.ref.id]);
    // 撤权之后零读：引用用不了、搜不到。
    expect(() => registry.assertCitationUsable(citation)).toThrowError(expect.objectContaining({ code: "SOURCE_REVISION_REVOKED" }));
    expect((await failure(async () => registry.search({ ref: source.ref, query: "内容" }))).code).toBe("SOURCE_NOT_FOUND");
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

  it.each(["other", "purge", "reopen"] as const)("a source page cannot continue on a new registration after %s", async when => {
    const registry = createSourceRegistry();
    const register = (owner: typeof registry, id: string) => {
      const { ref } = owner.register({ id, kind: "web-page", label: id });
      owner.build({ ref, chunks: ["doc", "doc#2 text", "TEXT", "doc#2 TEXT", "doc#2 text"].map((text, i) => ({ id: "c" + i, text, origin: "one" })) });
      return ref;
    };
    const ref = register(registry, "first");
    const query = "doc#2   text TEXT";
    const page = registry.search({ ref, query, limit: 2 });
    expect(page.hits.map(hit => hit.chunk.id)).toEqual(["c1", "c3"]);
    expect(page.cursor).toBeDefined();
    const rest = registry.search({ ref, query, cursor: page.cursor!, limit: Infinity });
    expect(rest.hits.map(hit => [hit.chunk.id, hit.score])).toEqual([["c4", 1], ["c2", 0.5]]);
    expect(rest.cursor).toBeUndefined();
    if (when === "purge") await registry.purge(ref);
    const current = when === "reopen" ? createSourceRegistry() : registry;
    const next = register(current, when === "other" ? "second" : "first");
    expect(() => current.search({ ref: next, query, cursor: page.cursor! })).toThrow(expect.objectContaining({ code: "SOURCE_CURSOR_STALE" }));
    expect(current.search({ ref: next, query, limit: 1 }).hits[0]?.chunk.id).toBe("c1");
  });

  it.each(["purge", "reopen"] as const)("old ref and citation cannot act on a new source with the same id after %s", async when => {
    const registry = createSourceRegistry();
    const seed = { id: "same", kind: "web-page" as const, label: "Page" };
    const original = registry.register(seed);
    const first = registry.build({ ref: original.ref, chunks: [{ id: "a", text: "old", origin: "one" }] });
    const citation = { sourceRef: original.ref, revision: first.revision, chunkIds: ["a"] };
    if (when === "purge") await registry.purge(original.ref);
    const active = when === "purge" ? registry : createSourceRegistry();
    const replacement = active.register(seed);
    const second = active.build({ ref: replacement.ref, chunks: [{ id: "a", text: "fresh", origin: "one" }] });
    expect(first.revision).toEqual(second.revision);
    expect(() => active.assertCitationUsable(citation)).toThrow(expect.objectContaining({ code: "SOURCE_REVISION_REVOKED" }));
    expect(() => active.search({ ref: original.ref, query: "fresh" })).toThrow(expect.objectContaining({ code: "SOURCE_NOT_FOUND" }));
    expect(() => active.revoke(original.ref)).toThrow(expect.objectContaining({ code: "SOURCE_NOT_FOUND" }));
    await active.purge(original.ref);
    expect(active.search({ ref: { ...replacement.ref }, query: "fresh" }).hits[0]?.chunk.text).toBe("fresh");
  });

  it("**再删一次不是错误**", async () => {
    const { registry, ref } = ready();
    registry.revoke(ref);
    await registry.purge(ref);
    await expect(registry.purge(ref)).resolves.toBeUndefined();
  });
});

describe("PL-32：多词搜索与条数夹紧", () => {
  it("**分词打分**：词不必连着出现，出现得多的排前面", async () => {
    const { registry, ref } = ready();
    await ingest({
      registry,
      ref,
      items: [file("a.md", "token refresh happens here"), file("b.md", "login flow and token refresh"), file("c.md", "nothing related")],
    });
    const hits = registry.search({ ref, query: "login token" }).hits;
    // 旧算法要整句连着出现才算命中，这里一条都搜不到。
    expect(hits.map((one) => one.chunk.origin)).toEqual(["b.md", "a.md"]);
    expect(hits[0]?.score).toBe(1);
    expect(hits[1]?.score).toBe(0.5);
  });

  it("**limit 夹紧，不拒、不原地转圈**", async () => {
    const { registry, ref } = ready();
    await ingest({ registry, ref, items: [file("a.md", "一\n\n一\n\n一")] });
    // 0 按 1：游标会往前走，翻页转得出去。
    const first = registry.search({ ref, query: "一", limit: 0 });
    expect(first.hits).toHaveLength(1);
    expect(first.cursor).toBeDefined();
    expect(registry.search({ ref, query: "一", limit: 1.7 }).hits).toHaveLength(1);
    expect(registry.search({ ref, query: "一", limit: Number.POSITIVE_INFINITY }).hits).toHaveLength(3);
    expect(registry.search({ ref, query: "一", limit: Number.NaN }).hits).toHaveLength(3);
  });
});

describe("从授权根摄入（113-7 R4-09 M3）", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const DOCS = {
    "docs/a.md": "alpha runbook\n",
    "docs/b.md": "beta runbook\n",
    "docs/c.md": "gamma runbook\n",
    "docs/sub/d.md": "delta runbook\n",
  };

  /**
   * 一台内存 Host，外面套一层：记下列了哪些目录、试过读和读成了哪些文件，`revoke()` 之后根就不可用了
   * （列和读都报 Host 说的「授权根不在了」）。`failRead` 给哪份文件一个错误，`holdRead` 让哪份文件的读停在那儿
   * 等它给的那个 Promise，`onRead` 在每读成一份之后跑一次。
   */
  async function rig(input: {
    readonly files?: Readonly<Record<string, string>>;
    readonly config?: Parameters<typeof createRuntime>[0]["config"];
    readonly failRead?: (path: string) => Error | undefined;
    readonly holdRead?: (path: string) => Promise<void> | undefined;
    readonly onRead?: (path: string) => void;
  } = {}) {
    const inner = createMemoryHost({ files: input.files ?? DOCS });
    const listed: string[] = [];
    const tried: string[] = [];
    const read: string[] = [];
    let revoked = false;
    const rootGone = () => createPrologueError("ROOT_NOT_FOUND", "Authorized root is not available.");
    const host: typeof inner = {
      ...inner,
      async listDir(request) {
        if (revoked) throw rootGone();
        listed.push(request.path);
        return inner.listDir(request);
      },
      async readFile(request) {
        tried.push(request.path);
        if (revoked) throw rootGone();
        await input.holdRead?.(request.path);
        const failed = input.failRead?.(request.path);
        if (failed !== undefined) throw failed;
        const file = await inner.readFile(request);
        read.push(request.path);
        input.onRead?.(request.path);
        return file;
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      require: ["workspace.read"],
      ...(input.config === undefined ? {} : { config: input.config }),
    });
    const root = await runtime.workspace.authorize({ path: "/project" });
    // Authorization already read the ignore files. Count only calls made by ingestion.
    tried.length = read.length = listed.length = 0;
    const source = runtime.sources.register({ id: "docs", kind: "local-directory", label: "l", rootRef: root.ref });
    return {
      source,
      runtime,
      listed,
      tried,
      read,
      revoke: () => {
        revoked = true;
      },
      ingest: (signal?: AbortSignal) =>
        runtime.ingestSourceFrom({
          sourceRef: source.ref,
          rootRef: root.ref,
          dir: "docs",
          ...(signal === undefined ? {} : { signal }),
        }),
      search: (query: string) => runtime.sources.search({ ref: source.ref, query }),
    };
  }

  it("limits enumeration even if the tree is mostly empty and reports an incomplete walk", async () => {
    const one = await rig({ config: { source: { maxDirectories: 1 } } });
    try {
      const build = await one.ingest();
      expect(one.listed).toEqual(["docs"]);
      expect(build.truncated).toBe(true);
      expect(build.skippedByReason).toEqual({});
      expect(build.ready).toBe(true);
    } finally { await one.runtime.shutdown(); }
  });

  it.each(["revoke", "replace"])("does not supersede %s while reads are in flight", async action => {
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const one = await rig({ holdRead: async path => { if (path.startsWith("docs/")) { entered.resolve(); await resume.promise; } } });
    try {
      const pending = one.ingest();
      await entered.promise;
      const ref = one.source.ref;
      if (action === "revoke") one.runtime.sources.revoke(ref);
      else one.runtime.sources.build({ ref, chunks: [{ id: "new", text: "winner", origin: "other" }] });
      resume.resolve();
      await expect(pending).rejects.toMatchObject({ code: action === "revoke" ? "SOURCE_NOT_FOUND" : "SOURCE_REVISION_REVOKED" });
      if (action === "replace") expect(one.search("winner").hits).toHaveLength(1);
    } finally { resume.resolve(); await one.runtime.shutdown(); }
  });

  it.each([{ maxChunks: 0 }, { maxDirectories: 0 }])("显式零额度 %j 不列也不读", async source => {
    const one = await rig({ config: { source } });
    try {
      const build = await one.ingest();
      expect(build.truncated).toBe(true);
      expect(one.listed).toEqual([]);
      expect(one.tried).toEqual([]);
    } finally { await one.runtime.shutdown(); }
  });

  it("并发读也受剩余块数约束，够一块时不试第二份", async () => {
    const one = await rig({ config: { source: { maxChunks: 1, maxParallelReads: 8 } },
      failRead: path => path === "docs/a.md" ? undefined : new Error("unreadable") });
    try {
      expect((await one.ingest()).truncated).toBe(true);
      expect(one.tried).toEqual(["docs/a.md"]);
      expect(one.listed).toEqual(["docs"]);
    } finally { await one.runtime.shutdown(); }
  });

  it("块数满了同时停列：后面那层子目录根本不列", async () => {
    const one = await rig({ config: { source: { maxChunks: 1, maxParallelReads: 1 } } });
    try {
      const build = await one.ingest();
      expect(build.truncated).toBe(true);
      expect(build.chunks).toHaveLength(1);
      expect(one.listed).toEqual(["docs"]);
      expect(one.tried).toEqual(["docs/a.md"]);
      expect(one.read).toEqual(["docs/a.md"]);
    } finally {
      await one.runtime.shutdown();
    }
  });

  it("读不了的单个文件跳过、计进 skipped；整次照样成", async () => {
    const one = await rig({
      failRead: (path) => (path === "docs/b.md" ? createPrologueError("ROOT_NOT_FOUND", "File was not found.") : undefined),
    });
    try {
      const build = await one.ingest();
      expect(build.ready).toBe(true);
      expect(build.skipped).toBe(1);
      expect(build.chunks.map((chunk) => chunk.id).sort()).toEqual(["docs/a.md", "docs/c.md", "docs/sub/d.md"]);
    } finally {
      await one.runtime.shutdown();
    }
  });

  it("摄入中途撤了根：照实抛，不建一版更少的；上一版照旧可搜", async () => {
    let armed = false;
    let revoke = (): void => undefined;
    const one = await rig({
      config: { source: { maxParallelReads: 1 } },
      onRead: () => {
        if (armed) revoke();
      },
    });
    revoke = one.revoke;
    try {
      const first = await one.ingest();
      expect(first.chunks).toHaveLength(4);
      armed = true;
      await expect(one.ingest()).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
      // 那一次只读到一份就断了：没有一版「只有一块」的新修订顶掉上一版。
      const hits = one.search("runbook").hits;
      expect(hits).toHaveLength(4);
      expect(new Set(hits.map((hit) => hit.chunk.origin)).size).toBe(4);
    } finally {
      await one.runtime.shutdown();
    }
  });

  it("头一次摄入就撤根：照实抛，这份资料仍没有就绪版本", async () => {
    let revoke = (): void => undefined;
    const one = await rig({ config: { source: { maxParallelReads: 1 } }, onRead: () => revoke() });
    revoke = one.revoke;
    try {
      await expect(one.ingest()).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
      expect(() => one.search("runbook")).toThrow(expect.objectContaining({ code: "SOURCE_INDEX_NOT_READY" }));
    } finally {
      await one.runtime.shutdown();
    }
  });

  it("取消：抛 CANCELLED、不建新版本；一开始就取消的连列都不列", async () => {
    const controller = new AbortController();
    const one = await rig({ config: { source: { maxParallelReads: 1 } }, onRead: () => controller.abort() });
    try {
      await expect(one.ingest(controller.signal)).rejects.toMatchObject({ code: "CANCELLED" });
      expect(one.read).toEqual(["docs/a.md"]);
      expect(() => one.search("runbook")).toThrow(expect.objectContaining({ code: "SOURCE_INDEX_NOT_READY" }));
      const listedBefore = one.listed.length;
      await expect(one.ingest(AbortSignal.abort())).rejects.toMatchObject({ code: "CANCELLED" });
      expect(one.listed).toHaveLength(listedBefore);
    } finally {
      await one.runtime.shutdown();
    }
  });

  it("根还在、单份 ROOT_PATH_DENIED（符号链接逃逸）：只计 skipped，不抛", async () => {
    const one = await rig({
      failRead: (path) =>
        path === "docs/c.md" ? createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.") : undefined,
    });
    try {
      const build = await one.ingest();
      expect(build.skipped).toBe(1);
      expect(build.chunks.map((chunk) => chunk.id).sort()).toEqual(["docs/a.md", "docs/b.md", "docs/sub/d.md"]);
    } finally {
      await one.runtime.shutdown();
    }
  });

  it("说不清的错误（Host 传输断）：根还在就只跳过这一份；起点也列不出就照实抛，不建一版更少的", async () => {
    const broken = () => new Error("host channel closed");
    const alive = await rig({ failRead: (path) => (path === "docs/b.md" ? broken() : undefined) });
    try {
      const build = await alive.ingest();
      expect(build.skipped).toBe(1);
      expect(build.chunks).toHaveLength(3);
    } finally {
      await alive.runtime.shutdown();
    }
    let revoke = (): void => undefined;
    const dead = await rig({
      config: { source: { maxParallelReads: 1 } },
      failRead: (path) => {
        if (path !== "docs/b.md") return undefined;
        revoke();
        return broken();
      },
    });
    revoke = dead.revoke;
    try {
      // 再列一次起点也列不出：抛的是根不可用那一句。
      await expect(dead.ingest()).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
      expect(() => dead.search("runbook")).toThrow(expect.objectContaining({ code: "SOURCE_INDEX_NOT_READY" }));
    } finally {
      await dead.runtime.shutdown();
    }
  });

  it("同层一个读碰上致命错误，别的读也停：不再向不可用的根发读", async () => {
    let releaseB = (): void => undefined;
    const heldB = new Promise<void>((resolve) => {
      releaseB = resolve;
    });
    let bRead = (): void => undefined;
    const bDone = new Promise<void>((resolve) => {
      bRead = resolve;
    });
    let revoke = (): void => undefined;
    const one = await rig({
      files: { ...DOCS, "docs/e.md": "epsilon runbook\n", "docs/f.md": "zeta runbook\n" },
      config: { source: { maxParallelReads: 2 } },
      holdRead: (path) => (path === "docs/b.md" ? heldB : undefined),
      onRead: (path) => {
        if (path === "docs/b.md") bRead();
      },
      failRead: (path) => {
        if (path !== "docs/a.md") return undefined;
        revoke();
        return createPrologueError("ROOT_NOT_FOUND", "Authorized root is not available.");
      },
    });
    revoke = one.revoke;
    try {
      await expect(one.ingest()).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
      // 放开被卡住的那一份，让另一个 worker 走完这一轮，再看它有没有接着去读。
      releaseB();
      await bDone;
      // 那一份读成之后到下一次发读之间只有微任务：排一个宏任务就都走完了。
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(one.tried.filter((path) => path.startsWith("docs/"))).toEqual(["docs/a.md", "docs/b.md"]);
    } finally {
      await one.runtime.shutdown();
    }
  });

  it(".git 是一个文件（worktree 的指针）也不进；大小写不同也认得", async () => {
    const one = await rig({ files: { ...DOCS, "docs/.git": "gitdir: ../.git/worktrees/x\n", "docs/sub/.GIT/HEAD": "ref\n" } });
    try {
      const build = await one.ingest();
      expect(build.chunks.map((chunk) => chunk.id).sort()).toEqual(["docs/a.md", "docs/b.md", "docs/c.md", "docs/sub/d.md"]);
      expect(one.tried.some((path) => path.startsWith("docs/") && path.toLowerCase().includes(".git"))).toBe(false);
      expect(one.listed.some((path) => path.toLowerCase().includes(".git"))).toBe(false);
    } finally {
      await one.runtime.shutdown();
    }
  });

  it(".git 无条件不进，哪怕 App 把忽略名单清空了", async () => {
    const one = await rig({
      files: { ...DOCS, "docs/.git/HEAD": "ref: refs/heads/main\n", "docs/.git/config": "[core]\n" },
      config: { context: { ignored: [] } },
    });
    try {
      const build = await one.ingest();
      expect(build.chunks.map((chunk) => chunk.id).sort()).toEqual(["docs/a.md", "docs/b.md", "docs/c.md", "docs/sub/d.md"]);
      expect(one.listed).not.toContain("docs/.git");
      expect(one.read.some((path) => path.includes(".git"))).toBe(false);
    } finally {
      await one.runtime.shutdown();
    }
  });
});

it("同一来源的并发清理等待同一结果，失败仍撤销，允许显式重试", async () => {
  const started = Promise.withResolvers<void>();
  const completion = Promise.withResolvers<void>();
  let calls = 0;
  const registry = createSourceRegistry(async () => {
    if (++calls === 1) { started.resolve(); await completion.promise; }
  });
  const source = registry.register({ id: "one", kind: "web-page", label: "one" });
  const first = registry.purge(source.ref);
  await started.promise;
  const again = registry.purge(source.ref);
  completion.reject(new Error("not cleared"));
  const results = await Promise.allSettled([first, again]);
  expect(results.map(item => item.status)).toEqual(["rejected", "rejected"]);
  expect(registry.get(source.ref).revoked).toBe(true);
  expect(calls).toBe(1);
  await registry.purge(source.ref);
  await registry.purge(source.ref);
  expect(calls).toBe(2);
  expect(registry.list()).toEqual([]);
});

it("直接摄入和索引不替应用截断第 501 或 5001 块", async () => {
  const { registry, ref } = ready();
  const items = Array.from({ length: 5_001 }, (_, i) => file(i + ".txt", i === 5000 ? "lastWord" : "other"));
  const receipt = await ingest({ registry, ref, items });
  expect(receipt.build.chunks).toHaveLength(items.length);
  expect(registry.search({ ref, query: "lastWord" }).hits.map(hit => hit.chunk.text)).toEqual(["lastWord"]);
});
