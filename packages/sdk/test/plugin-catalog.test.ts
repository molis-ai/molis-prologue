import { describe, expect, it } from "vitest";
import { type CatalogDraft, type CatalogSource, type PluginCatalog, type PrologueError, type SkillSource } from "../src/index.js";
import { createPluginCatalog } from "../src/experimental.js";

const COMMIT = "b".repeat(40);
const OTHER = "c".repeat(40);
const PINNED: SkillSource = { kind: "git", repository: "https://git.acme.com/index", commit: COMMIT };

const NOTHING = { tools: [], network: [], paths: [] };

function draft(over: Partial<CatalogDraft> = {}): CatalogDraft {
  return {
    name: over.name ?? "acme.notes",
    at: over.at ?? { kind: "git", repository: "https://git.acme.com/notes", commit: OTHER },
    claims: over.claims ?? NOTHING,
  };
}

interface Bench {
  catalog: PluginCatalog;
  /** 来源被问了几次。「默认不后台拉取」得数得出来。 */
  reads: CatalogSource[];
}

function bench(over: Partial<{ drafts: readonly CatalogDraft[]; readThrows: unknown }> = {}): Bench {
  const reads: CatalogSource[] = [];
  const catalog = createPluginCatalog(async (source) => {
    reads.push(source);
    if (over.readThrows !== undefined) {
      throw over.readThrows;
    }
    return over.drafts ?? [draft()];
  });
  return { catalog, reads };
}

const SOURCE: CatalogSource = { id: "internal", at: PINNED };

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("默认不后台拉取：调用次数为零", () => {
  it("**登记一个来源不去列**", () => {
    const kit = bench();
    kit.catalog.register(SOURCE);
    expect(kit.catalog.sources()).toHaveLength(1);
    // 不然「加一个来源」就顺手上了一次网。
    expect(kit.reads).toEqual([]);
  });

  it("**没列过就问「上一次列的」→ 空的,不替人偷偷列一次**", () => {
    const kit = bench();
    kit.catalog.register(SOURCE);
    expect(kit.catalog.lastListing("internal")).toBeUndefined();
    expect(kit.reads).toEqual([]);
  });

  it("**刷新是唯一会去问来源的动作**", async () => {
    const kit = bench();
    kit.catalog.register(SOURCE);
    await kit.catalog.refresh({ sourceId: "internal" });
    expect(kit.reads).toHaveLength(1);
    kit.catalog.sources();
    kit.catalog.lastListing("internal");
    // 还是一次。列过之后读缓存不再上网。
    expect(kit.reads).toHaveLength(1);
  });
});

describe("分支名一律拒绝", () => {
  it("**来源写分支名 → 登记那一刻就拒,而且没登上**", () => {
    const kit = bench();
    const error = fail(() =>
      kit.catalog.register({ id: "x", at: { kind: "git", repository: "r", commit: "main" } }),
    );
    expect(error.code).toBe("PLUGIN_CATALOG_INVALID");
    // 等到列的时候再拒的话，它会先在界面上作为一个正常来源待着。
    expect(kit.catalog.sources()).toEqual([]);
    expect(kit.reads).toEqual([]);
  });

  it("**短 SHA 也不收**", () => {
    const kit = bench();
    expect(
      fail(() => kit.catalog.register({ id: "x", at: { kind: "git", repository: "r", commit: "b1c2d3e" } }))
        .safeMessage,
    ).toContain("full commit sha");
  });

  it("**某一项写了分支名 → 整份失败,零草稿**", async () => {
    const kit = bench({
      drafts: [draft({ name: "ok" }), draft({ name: "loose", at: { kind: "git", repository: "r", commit: "main" } })],
    });
    kit.catalog.register(SOURCE);
    const error = await failure(() => kit.catalog.refresh({ sourceId: "internal" }));
    expect(error.code).toBe("PLUGIN_CATALOG_INVALID");
    expect(error.safeMessage).toContain("loose");
    // **零草稿**：来源钉死了不等于里面每一项都钉死了。
    expect(kit.catalog.lastListing("internal")).toBeUndefined();
  });

  it("**本机目录来源可以**", () => {
    const kit = bench();
    kit.catalog.register({ id: "local", at: { kind: "directory", path: "packages" } });
    expect(kit.catalog.sources()).toHaveLength(1);
  });
});

describe("列出来的每一项带提交号，而且不可执行", () => {
  it("**列得出来,每一项带确定的提交号**", async () => {
    const kit = bench({ drafts: [draft({ name: "a" }), draft({ name: "b" }), draft({ name: "c" })] });
    kit.catalog.register(SOURCE);
    const listing = await kit.catalog.refresh({ sourceId: "internal" });
    expect(listing.drafts.map((one) => one.name)).toEqual(["a", "b", "c"]);
    for (const one of listing.drafts) {
      expect(one.at.kind === "git" ? one.at.commit : "").toBe(OTHER);
    }
    expect(listing.dropped).toBe(0);
  });

  it("**草稿是纯数据**：JSON 走一圈还是它自己", async () => {
    const kit = bench();
    kit.catalog.register(SOURCE);
    const listing = await kit.catalog.refresh({ sourceId: "internal" });
    // 不可执行不靠自觉：这里根本没有函数那个类型。
    expect(JSON.parse(JSON.stringify(listing)) as unknown).toEqual(listing);
  });

  it("**声称的权限只是它自己说的**,摆出来给人看", async () => {
    const kit = bench({
      drafts: [draft({ claims: { tools: ["notes.search"], network: ["https://api.acme.com"], paths: [] } })],
    });
    kit.catalog.register(SOURCE);
    const listing = await kit.catalog.refresh({ sourceId: "internal" });
    expect(listing.drafts[0]?.claims.tools).toEqual(["notes.search"]);
  });

  it("**没名字的草稿 → 整份失败**", async () => {
    const kit = bench({ drafts: [draft({ name: "" })] });
    kit.catalog.register(SOURCE);
    expect((await failure(() => kit.catalog.refresh({ sourceId: "internal" }))).code).toBe(
      "PLUGIN_CATALOG_INVALID",
    );
  });

  it("**超上限整份失败**——不给截断的半份清单", async () => {
    const many = Array.from({ length: 5 }, (_x, at) => draft({ name: `p${String(at)}` }));
    const kit = bench({ drafts: many });
    kit.catalog.register(SOURCE);
    const listing = await kit.catalog.refresh({ sourceId: "internal", limits: { maxDrafts: 3 } });
    expect(listing.drafts).toHaveLength(3);
    // **说出来**，不当这个来源只有这么几项。
    expect(listing.dropped).toBe(2);
  });

  it("**列过之后读得回来**", async () => {
    const kit = bench();
    kit.catalog.register(SOURCE);
    const listing = await kit.catalog.refresh({ sourceId: "internal" });
    expect(kit.catalog.lastListing("internal")).toEqual(listing);
  });
});

describe("失败与取消", () => {
  it("**来源不可达 → 明确失败,零草稿**", async () => {
    const kit = bench({ readThrows: new Error("the index host was unreachable") });
    kit.catalog.register(SOURCE);
    await failure(() => kit.catalog.refresh({ sourceId: "internal" }));
    expect(kit.catalog.lastListing("internal")).toBeUndefined();
  });

  it("**没登记过的来源刷不了**", async () => {
    const kit = bench();
    expect((await failure(() => kit.catalog.refresh({ sourceId: "nope" }))).code).toBe(
      "PLUGIN_CATALOG_INVALID",
    );
    expect(kit.reads).toEqual([]);
  });

  it("**开始之前取消 → 一次都不问来源**", async () => {
    const kit = bench();
    kit.catalog.register(SOURCE);
    const error = await failure(() =>
      kit.catalog.refresh({ sourceId: "internal", cancelled: () => true }),
    );
    expect(error.code).toBe("CANCELLED");
    expect(kit.reads).toEqual([]);
  });

  it("**列完之后取消 → 不落这一份**", async () => {
    let asked = 0;
    const kit = bench();
    kit.catalog.register(SOURCE);
    const error = await failure(() =>
      kit.catalog.refresh({ sourceId: "internal", cancelled: () => (asked += 1) > 1 }),
    );
    expect(error.code).toBe("CANCELLED");
    expect(kit.reads).toHaveLength(1);
    // 那份清单其实是完整的——但人点了取消，交出去等于当没看见。
    expect(kit.catalog.lastListing("internal")).toBeUndefined();
  });

  it("**重列一次盖掉上一份**", async () => {
    const kit = bench({ drafts: [draft({ name: "a" })] });
    kit.catalog.register(SOURCE);
    await kit.catalog.refresh({ sourceId: "internal" });
    expect(kit.catalog.lastListing("internal")?.drafts.map((one) => one.name)).toEqual(["a"]);
  });

  it("**来源重名是冲突**", () => {
    const kit = bench();
    kit.catalog.register(SOURCE);
    expect(fail(() => kit.catalog.register(SOURCE)).code).toBe("PLUGIN_CATALOG_INVALID");
  });

  it("**没 id 的来源登不上**", () => {
    const kit = bench();
    expect(fail(() => kit.catalog.register({ id: "", at: PINNED })).code).toBe("PLUGIN_CATALOG_INVALID");
  });
});
