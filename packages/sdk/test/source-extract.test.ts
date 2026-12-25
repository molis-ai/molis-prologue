import { describe, expect, it } from "vitest";
import { createSourceRegistry } from "./support/owners.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import {
  createRuntime,
  
  DEFAULT_EXTRACT_LIMITS,
  extractFromSource,
  ingest,
  UNKNOWN_COUNT,
  type Extractor,
  type PrologueError,
  type SourceCitation,
  type UsageReceipt,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const SPENT: UsageReceipt = {
  input: { source: "reported", tokens: 900 },
  output: { source: "reported", tokens: 30 },
  cacheRead: UNKNOWN_COUNT,
  cacheWrite: UNKNOWN_COUNT,
  cost: { source: "reported", amount: 0.002, currency: "USD" },
};

/** 一页八万字里那一句。 */
const PAGE = [
  "这个库很好用。".repeat(50),
  "最低需要 Node 20。",
  "别的都无所谓。".repeat(50),
].join("\n\n");

async function ready(text = PAGE) {
  const registry = createSourceRegistry();
  const source = registry.register({ id: "docs", kind: "web-page", label: "the page" });
  const receipt = await ingest({
    registry,
    ref: source.ref,
    items: [{ origin: "https://example.com/readme", read: async () => text }],
  });
  const citation: SourceCitation = {
    sourceRef: source.ref,
    revision: receipt.build.revision,
    chunkIds: receipt.build.chunks.map((one) => one.id),
  };
  return { registry, ref: source.ref, citation };
}

function tracker(answer: string): { readonly calls: string[]; readonly extract: Extractor } {
  const calls: string[] = [];
  return {
    calls,
    extract: async ({ prompt, text }) => {
      calls.push(`${prompt} | ${text.length}`);
      return { text: answer, usage: SPENT };
    },
  };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("一句话加出处，不是八万字", () => {
  it("**抽出来的带原页出处**", async () => {
    /*
     * 抽取产出的是不可信数据，和原页一样——一句说不出从哪来的话
     * 没法让人核。
     */
    const { registry, citation } = await ready();
    const spent: UsageReceipt[] = [];
    const got = await extractFromSource({
      registry,
      citation,
      prompt: "最低 Node 版本是多少",
      extract: tracker("最低需要 Node 20。").extract,
      noteUsage: (one) => spent.push(one),
    });
    expect(got.text).toBe("最低需要 Node 20。");
    expect(got.citation).toEqual(citation);
    // 主模型拿到的是那一句，不是整页。
    expect(got.text.length).toBeLessThan(PAGE.length / 10);
  });

  it("**这次抽取的 token 记进这次 Run 的用量**", async () => {
    // 另开一本账的话，「这一跑一共花了多少」会少掉抽取那一截。
    const { registry, citation } = await ready();
    const spent: UsageReceipt[] = [];
    await extractFromSource({
      registry,
      citation,
      prompt: "最低 Node 版本",
      extract: tracker("Node 20").extract,
      noteUsage: (one) => spent.push(one),
    });
    expect(spent).toHaveLength(1);
    expect(spent[0]?.input.tokens).toBe(900);
  });

  it("**抽不到那一次也记账**", async () => {
    /*
     * 那一次调用真的发生过，token 真的花掉了。只在成功时记的话，
     * 一串失败的抽取在账上等于免费。
     */
    const { registry, citation } = await ready();
    const spent: UsageReceipt[] = [];
    await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "作者的生日",
        extract: tracker("   ").extract,
        noteUsage: (one) => spent.push(one),
      }),
    );
    expect(spent).toHaveLength(1);
  });

  it("**引用点的每一块都送到了小模型手上**", async () => {
    /*
     * 只数长度不够：答案那一句在中间那一块里，而少送几块的话
     * 抽取会「抽不到」——人却以为这一页里真的没有。
     */
    const { registry, citation } = await ready();
    const seen: string[] = [];
    await extractFromSource({
      registry,
      citation,
      prompt: "最低 Node 版本",
      extract: async ({ prompt, text }) => {
        seen.push(prompt, text);
        return { text: "Node 20", usage: SPENT };
      },
      noteUsage: () => undefined,
    });
    expect(seen[0]).toBe("最低 Node 版本");
    // 三块都在：头、中间那句答案、尾。
    expect(seen[1]).toContain("这个库很好用");
    expect(seen[1]).toContain("最低需要 Node 20");
    expect(seen[1]).toContain("别的都无所谓");
    expect(citation.chunkIds).toHaveLength(3);
  });
});

describe("抽不到就是抽不到", () => {
  it("**明确失败,而且不回落成整页注入**", async () => {
    /*
     * 回落听起来体贴，但它悄悄改变了披露量——人批准的是「抓一页、
     * 抽一句」，不是「把八万字塞进上下文」。
     */
    const { registry, citation } = await ready();
    const error = await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "作者的生日",
        extract: tracker("").extract,
        noteUsage: () => undefined,
      }),
    );
    expect(error.code).toBe("SOURCE_EXTRACT_EMPTY");
    // 报出来的话里**没有整页正文**。
    expect(error.message).not.toContain("这个库很好用");
    expect(error.message).toContain("was not injected instead");
  });

  it("**只有空白也算抽不到**", async () => {
    const { registry, citation } = await ready();
    expect(
      (
        await failure(() =>
          extractFromSource({
            registry,
            citation,
            prompt: "x",
            extract: tracker("  \n ").extract,
            noteUsage: () => undefined,
          }),
        )
      ).code,
    ).toBe("SOURCE_EXTRACT_EMPTY");
  });

  it("**「抽不到」和「出错了」分得开**", async () => {
    // 前者是这一页里没有，后者是这一次没跑成——该做的事不一样。
    const { registry, citation } = await ready();
    const empty = await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "x",
        extract: tracker("").extract,
        noteUsage: () => undefined,
      }),
    );
    const broken = await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "",
        extract: tracker("x").extract,
        noteUsage: () => undefined,
      }),
    );
    expect(empty.code).toBe("SOURCE_EXTRACT_EMPTY");
    expect(broken.code).toBe("SOURCE_EXTRACT_FAILED");
  });
});

describe("有界", () => {
  it("**PL-33：抽出来超界就截到上限、标 truncated**，不把花了钱的答案整份扔掉", async () => {
    const { registry, citation } = await ready();
    const result = await extractFromSource({
      registry,
      citation,
      prompt: "x",
      extract: tracker("x".repeat(2001)).extract,
      limits: { ...DEFAULT_EXTRACT_LIMITS, maxChars: 2000 },
      noteUsage: () => undefined,
    });
    expect(result.text).toHaveLength(2000);
    expect(result.truncated).toBe(true);
    // 没超的不带这个标。
    const fine = await extractFromSource({ registry, citation, prompt: "x", extract: tracker("Node 20").extract, noteUsage: () => undefined });
    expect(fine.truncated).toBeUndefined();
  });

  it("**PL-33：原文超过一次的窗口就按块分段抽**，不截一半、不整份拒；每段各记一次账", async () => {
    /*
     * 截一半抽出来的东西和整页抽的长得一模一样，而答案可能就在被
     * 切掉的后半截——分段抽，每一段都看得到。
     */
    const { registry, citation } = await ready();
    const sent: string[] = [];
    const noted: UsageReceipt[] = [];
    const result = await extractFromSource({
      registry,
      citation,
      prompt: "最低 Node 版本",
      extract: async ({ text }) => {
        sent.push(text);
        return { text: text.includes("Node 20") ? "Node 20" : "", usage: SPENT };
      },
      noteUsage: (receipt) => noted.push(receipt),
      limits: { maxChars: 100, maxSourceChars: 400 },
    });
    // 三块约 350、13、350 字：按块边界装成两段（350+13 一段，350 一段），每段都不超窗口。
    expect(sent).toHaveLength(2);
    expect(sent.every((one) => one.length <= 400)).toBe(true);
    expect(sent[0]).toContain("最低需要 Node 20");
    expect(sent[1]).toContain("别的都无所谓");
    // 空答案的那一段不拼进去。
    expect(result.text).toBe("Node 20");
    expect(noted).toHaveLength(2);
    expect(result.usage.input).toEqual({ source: "reported", tokens: 1800 });
    expect(result.usage.cost).toEqual({ source: "reported", amount: 0.004, currency: "USD" });
  });

  it("上一窗异步结算之后才检查下一窗，写入失败不再派出", async () => {
    const { registry, citation } = await ready();
    const order: string[] = [];
    await expect(extractFromSource({
      registry, citation, prompt: "node", limits: { maxChars: 100, maxSourceChars: 400 },
      beforeWindow: () => { order.push("check"); },
      extract: async () => { order.push("call"); return { text: "ok", usage: SPENT }; },
      noteUsage: async () => {
        await Promise.resolve();
        order.push("record");
        throw new Error("ledger failed");
      },
    })).rejects.toThrow("ledger failed");
    expect(order).toEqual(["check", "call", "record"]);
  });

  it("**PL-33：只点后面那一块也取得到**（以前按块数取最前面那几块，点后面的一块都筛不出来）", async () => {
    const { registry, citation } = await ready();
    const seen: string[] = [];
    const result = await extractFromSource({
      registry,
      citation: { ...citation, chunkIds: [citation.chunkIds[1]!] },
      prompt: "最低 Node 版本",
      extract: async ({ text }) => {
        seen.push(text);
        return { text: "Node 20", usage: SPENT };
      },
      noteUsage: () => undefined,
    });
    expect(seen).toEqual(["最低需要 Node 20。"]);
    expect(result.text).toBe("Node 20");
  });

  it("**分段抽时中途取消**：还没发的那几段不发", async () => {
    const { registry, citation } = await ready();
    let calls = 0;
    const error = await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "x",
        extract: async () => {
          calls += 1;
          return { text: "", usage: SPENT };
        },
        noteUsage: () => undefined,
        limits: { maxChars: 100, maxSourceChars: 400 },
        cancelled: () => calls >= 1,
      }),
    );
    expect(error.code).toBe("SOURCE_EXTRACT_FAILED");
    expect(calls).toBe(1);
  });

  it("**C-09：分段抽到一半源被清掉，后面的段一个字都不再发**", async () => {
    const { registry, citation, ref } = await ready();
    let calls = 0;
    const error = await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "x",
        extract: async () => {
          calls += 1;
          // 第一段在飞的时候，人把这个源删了。
          if (calls === 1) await registry.purge(ref);
          return { text: "", usage: SPENT };
        },
        noteUsage: () => undefined,
        limits: { maxChars: 100, maxSourceChars: 200 },
      }),
    );
    expect(error.code).toBe("SOURCE_REVISION_REVOKED");
    expect(calls).toBe(1);
  });

  it("**预算在第一段之后耗尽：第二段不发、报预算错，已花的照样记账**", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      config: { model: { tokenBudget: 900 } },
      extractor: async () => ({ text: "", usage: SPENT }),
    });
    const source = runtime.sources.register({ id: "docs", kind: "web-page", label: "the page" });
    const receipt = await ingest({
      registry: runtime.sources,
      ref: source.ref,
      items: [{ origin: "https://example.com/readme", read: async () => PAGE }],
    });
    const error = await failure(() =>
      runtime.extractFromSource({
        citation: { sourceRef: source.ref, revision: receipt.build.revision, chunkIds: receipt.build.chunks.map((one) => one.id) },
        prompt: "最低 Node 版本",
        limits: { maxChars: 100, maxSourceChars: 400 },
      }),
    );
    expect(error.code).toBe("MODEL_BUDGET_EXCEEDED");
    // 第一段那一次真的花了：930 个 token 记在账上，第二段没发。
    expect(runtime.usageEntries({ sinceMs: 1 })).toHaveLength(1);
    expect(runtime.usage.spentTokens).toBe(930);
    expect(runtime.usage.unknownCalls).toBe(0);
    await runtime.shutdown();
  });

  it("**硬切不劈开一个字**：切口落在代理对中间时往前让一位", async () => {
    const emoji = "😀".repeat(5);
    const { registry, citation } = await ready(emoji);
    const sent: string[] = [];
    await extractFromSource({
      registry,
      citation,
      prompt: "x",
      extract: async ({ text }) => {
        sent.push(text);
        return { text: "y", usage: SPENT };
      },
      noteUsage: () => undefined,
      limits: { maxChars: 100, maxSourceChars: 3 },
    });
    expect(sent.join("")).toBe(emoji);
    expect(sent.every((one) => !/[\uD800-\uDBFF]$/.test(one) && !/^[\uDC00-\uDFFF]/.test(one))).toBe(true);
  });

  it("**没有提示就不是「按提示抽取」**", async () => {
    // 放行的话，小模型会自己决定这一页里什么算重点。
    const { registry, citation } = await ready();
    const trace = tracker("x");
    const error = await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "   ",
        extract: trace.extract,
        noteUsage: () => undefined,
      }),
    );
    expect(error.message).toContain("decides what matters");
    expect(trace.calls).toEqual([]);
  });
});

describe("引用先核，再花那一次调用", () => {
  it("**源撤了就在这里失败,不先花一次模型调用**", async () => {
    const { registry, ref, citation } = await ready();
    registry.revoke(ref);
    const trace = tracker("x");
    const error = await failure(() =>
      extractFromSource({
        registry,
        citation,
        prompt: "x",
        extract: trace.extract,
        noteUsage: () => undefined,
      }),
    );
    expect(error.code).toBe("SOURCE_REVISION_REVOKED");
    expect(trace.calls).toEqual([]);
  });

  it("**块不在那一版里也失败**", async () => {
    const { registry, citation } = await ready();
    const trace = tracker("x");
    const error = await failure(() =>
      extractFromSource({
        registry,
        citation: { ...citation, chunkIds: ["从没有过的#0"] },
        prompt: "x",
        extract: trace.extract,
        noteUsage: () => undefined,
      }),
    );
    // 这一条由引用那道门拦下——**在花掉一次模型调用之前**。
    expect(error.code).toBe("SOURCE_REVISION_REVOKED");
    expect(trace.calls).toEqual([]);
  });

  it("**一块都不点的引用也失败**", async () => {
    /*
     * 「点了但不在那一版里」由引用那道门拦；**一块都没点**它拦不住
     * （没有缺的块），而抽出来是空的——那会把一段空正文喂给小模型，
     * 然后拿回一句它自己编的话。
     */
    const { registry, citation } = await ready();
    const trace = tracker("我猜是 Node 18");
    const error = await failure(() =>
      extractFromSource({
        registry,
        citation: { ...citation, chunkIds: [] },
        prompt: "x",
        extract: trace.extract,
        noteUsage: () => undefined,
      }),
    );
    expect(error.code).toBe("SOURCE_EXTRACT_FAILED");
    expect(error.message).toContain("names no chunks");
    expect(trace.calls).toEqual([]);
  });

  it("**原页留着,抽取不替换摄入的那一版**", async () => {
    const { registry, ref, citation } = await ready();
    const before = registry.search({ ref, query: "Node" }).hits.length;
    await extractFromSource({
      registry,
      citation,
      prompt: "x",
      extract: tracker("Node 20").extract,
      noteUsage: () => undefined,
    });
    expect(registry.search({ ref, query: "Node" }).hits).toHaveLength(before);
    expect(registry.get(ref).readyRevision).toBe(citation.revision);
  });

  it("**取消在发出之前**", async () => {
    // 一次调用发出去就不切断。
    const { registry, citation } = await ready();
    const trace = tracker("x");
    expect(
      (
        await failure(() =>
          extractFromSource({
            registry,
            citation,
            prompt: "x",
            extract: trace.extract,
            noteUsage: () => undefined,
            cancelled: () => true,
          }),
        )
      ).message,
    ).toContain("cancelled");
    expect(trace.calls).toEqual([]);
    void mintRef;
  });
});

it.each(["only totals", "different cache conventions", "invalid price"])("aggregates the settled window receipts for %s", async mode => {
  let count = 0;
  const runtime = await createRuntime({
    app: { appId: "prologue.windows", appVersion: "1.0.0" }, host: createMemoryHost(),
    extractor: async () => {
      const first = ++count === 1;
      const reported = (tokens: number) => ({ source: "reported" as const, tokens });
      const cost = { source: "reported" as const, currency: mode === "invalid price" ? " " : "USD", amount: first ? 0.1 : 0.2 };
      return { text: "found", usage: mode === "only totals"
        ? { ...SPENT, input: UNKNOWN_COUNT, output: UNKNOWN_COUNT, total: reported(77), cost }
        : { ...SPENT, input: reported(first ? 10 : 11), output: reported(3), cacheRead: reported(4), promptIncludesCache: first, cost } };
    },
  });
  try {
    const source = runtime.sources.register({ id: "docs", kind: "web-page", label: "docs" });
    const { build } = await ingest({ registry: runtime.sources, ref: source.ref,
      items: [{ origin: "https://example.com/readme", read: async () => PAGE }] });
    const { usage } = await runtime.extractFromSource({ citation: { sourceRef: source.ref, revision: build.revision, chunkIds: build.chunks.map(c => c.id) },
      prompt: "identify", limits: { maxChars: 100, maxSourceChars: mode === "invalid price" ? 1000 : 400 } });
    if (mode === "invalid price") {
      expect(count).toBe(1);
      expect(usage).toEqual(runtime.usageEntries()[0]?.receipt);
      expect(usage.cost.source).toBe("unknown");
    } else {
      expect(count).toBe(2);
      expect(runtime.usage.spentTokens).toBe(mode === "only totals" ? 154 : 31);
      if (mode === "only totals") {
        expect(usage.total).toEqual({ source: "reported", tokens: 154 });
        expect(usage.input).toEqual(UNKNOWN_COUNT);
      } else {
        expect(usage).toMatchObject({ input: { tokens: 25 }, cacheRead: { tokens: 8 }, output: { tokens: 6 }, promptIncludesCache: true });
      }
      expect(usage.cost).toEqual({ amount: 0.3, source: "reported", currency: "USD" });
    }
  } finally { await runtime.shutdown(); }
});

it.each([false, true])("跨窗期间调用方替换引用，派发与返回仍属于原来源 (撤销 %s)", async revoke => {
  const { registry, citation, ref } = await ready("abcdefgh");
  const second = registry.register({ id: "other", kind: "web-page", label: "second" });
  const other = await ingest({ registry, ref: second.ref, items: [{ origin: "https://example.com/other", read: async () => "other" }] });
  const handed = structuredClone(citation), limits = { maxSourceChars: 4, maxChars: 100 };
  const windows: string[] = [];
  const costs: UsageReceipt[] = [];
  const first = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const done = extractFromSource({
    registry, citation: handed, limits, prompt: "read", noteUsage: bill => costs.push(bill),
    extract: async ({ text }) => {
      windows.push(text);
      first.resolve();
      await resume.promise;
      return { text, usage: SPENT };
    },
  });
  await first.promise;
  Object.assign(handed.sourceRef, second.ref);
  Object.assign(handed, { revision: other.build.revision, chunkIds: other.build.chunks.map(one => one.id) });
  limits.maxChars = 1;
  if (revoke) registry.revoke(ref);
  resume.resolve();
  if (revoke) {
    await expect(done).rejects.toMatchObject({ code: "SOURCE_REVISION_REVOKED" });
    expect(windows).toEqual(["abcd"]);
    expect(costs).toHaveLength(1);
  } else {
    expect(await done).toMatchObject({ citation, text: "abcd\n\nefgh" });
    expect(windows).toEqual(["abcd", "efgh"]);
    expect(costs).toHaveLength(2);
  }
});

it("预算回调内撤销原件后零派发", async () => {
  const { registry, citation, ref } = await ready();
  const probe = tracker("x");
  await expect(extractFromSource({ registry, citation, prompt: "x", extract: probe.extract, noteUsage: () => undefined,
    beforeWindow: () => { registry.revoke(ref); } })).rejects.toMatchObject({ code: "SOURCE_REVISION_REVOKED" });
  expect(probe.calls).toEqual([]);
});

it("未提供额度时抽取保留完整结尾", async () => {
  const { registry, citation } = await ready();
  const text = "一".repeat(16_000) + "末";
  const result = await extractFromSource({ registry, citation, prompt: "full", extract: tracker(text).extract, noteUsage: () => undefined });
  expect(result.text).toBe(text);
  expect(result.truncated).toBeUndefined();
});

it("稀疏引用按原索引顺序抽取，同一筛选内分页，换组不能复用游标", async () => {
  const registry = createSourceRegistry();
  const { ref } = registry.register({ id: "sparse", kind: "web-page", label: "sparse" });
  const { revision } = registry.build({ ref, chunks: ["a", "b", "c", "d"].map(id => ({ id, origin: "doc", text: id })) });
  const chunkIds = ["d", "b", "d"];
  const first = registry.search({ ref, query: "", chunkIds, limit: 1 });
  expect(first.hits.map(hit => hit.chunk.id)).toEqual(["b"]);
  const cursor = first.cursor!;
  expect(registry.search({ ref, query: "", chunkIds, cursor }).hits.map(hit => hit.chunk.id)).toEqual(["d"]);
  expect(() => registry.search({ ref, query: "", chunkIds: ["a"], cursor })).toThrow();
  const texts: string[] = [];
  await extractFromSource({ registry, citation: { sourceRef: ref, revision, chunkIds }, prompt: "copy",
    extract: async ({ text }) => { texts.push(text); return { text, usage: SPENT }; }, noteUsage() {} });
  expect(texts.join("").replace(/\s/g, "")).toBe("bd");
});
