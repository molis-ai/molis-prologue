import { describe, expect, it } from "vitest";
import {
  createRuntime,
  TAVILY,
  type PrologueError,
  type Runtime,
  type WebSearchAdapter,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 对方回的那一份。整个正文一帧送回来——搜索接口不是流式的。 */
const answer = (body: Record<string, unknown>) => ({ frames: [JSON.stringify(body)] });

const hit = (over: Record<string, unknown> = {}) => ({
  title: "Tides at dawn",
  url: "https://example.org/tides",
  content: "The tide turns about an hour before sunrise.",
  score: 0.91,
  ...over,
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

async function ready(
  script: { readonly frames: readonly string[] },
  options: {
    readonly adapters?: readonly WebSearchAdapter[];
    readonly network?: { model?: boolean; web?: boolean };
    readonly probe?: MemoryHostPrepareProbe;
  } = {},
) {
  const network = options.network ?? { web: true };
  const host = createMemoryHost({ network, script }, options.probe ?? {});
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    network,
    ...(options.adapters === undefined ? {} : { webSearchAdapters: options.adapters }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("tvly-x") },
  });
  return { runtime, host, cred };
}

const shot = (over: Record<string, unknown> = {}) => ({
  protocol: "tavily",
  endpoint: "https://api.tavily.com/search",
  query: "when does the tide turn",
  ...over,
});

/**
 * **App 不起 Agent 也要搜得了。**
 *
 * 和出图同一个理由：参照物里几家都只把搜索做成一个给模型点的工具，于是
 * 他们的 App 想搜一次，得先假装派一个 Agent 出来。
 */
describe("搜索是一种能力，不只是一个给模型点的按钮", () => {
  it("**App 直接搜就拿得到结果**", async () => {
    const { runtime, cred } = await ready(answer({ results: [hit()] }));
    const found = await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    expect(found.hits).toHaveLength(1);
    expect(found.hits[0]?.url).toBe("https://example.org/tides");
    expect(found.hits[0]?.snippet).toContain("hour before sunrise");
    await runtime.shutdown();
  });

  it("对方那句直接回答**单独放着，不混进结果里**", async () => {
    // 它是模型写的，而调用方有权知道自己看的是一句生成的话还是几条链接。
    const { runtime, cred } = await ready(
      answer({ results: [hit()], answer: "About an hour before sunrise." }),
    );
    const found = await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    expect(found.answer).toContain("an hour before sunrise");
    expect(found.hits).toHaveLength(1);
    await runtime.shutdown();
  });

  it("对方说不出发布时间就是 `undefined`，**不拿今天顶上**", async () => {
    const { runtime, cred } = await ready(answer({ results: [hit()] }));
    const found = await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    expect(found.hits[0]?.publishedAt).toBeUndefined();
    await runtime.shutdown();
  });

  it("一条也没搜到**是一次正常的空结果**，不是失败", async () => {
    const { runtime, cred } = await ready(answer({ results: [] }));
    const found = await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    expect(found.hits).toHaveLength(0);
    await runtime.shutdown();
  });
});

describe("走的是网页那条通道，不是模型那条", () => {
  it("**只放行了模型的 Runtime 搜不了**", async () => {
    /*
     * 这是 `NetworkChannel` 上那句「放行了模型不等于放行了网页」第一次
     * 有真的产出方。往搜索服务发的那句查询，和往模型发的那句话，是两次
     * 不同的外泄，而且去的是两家。
     */
    const { runtime, cred } = await ready(answer({ results: [hit()] }), {
      network: { model: true },
    });
    const error = await failure(() =>
      runtime.webSearch.search({ ...shot(), credentialRef: cred.ref }),
    );
    expect(error.message).toContain("web");
    await runtime.shutdown();
  });

  it("**真的按 `web` 算的**", async () => {
    // 上面那条在一台两条都开着的 Runtime 上验不出来：走错通道照样成功。
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), {
      network: { model: true, web: true },
      probe,
    });
    await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    expect(probe.channel).toBe("web");
    await runtime.shutdown();
  });
});

describe("出网之前就该拦下的几样", () => {
  it("**空查询：出网次数为零**", async () => {
    /*
     * 几家服务对空查询的反应各不一样：有的报错，有的回一批热门结果
     * ——而一批热门结果看起来和一次真的搜索一模一样。
     */
    const { runtime, host, cred } = await ready(answer({ results: [hit()] }));
    const before = host.commandCount();
    const error = await failure(() =>
      runtime.webSearch.search({ ...shot({ query: "   " }), credentialRef: cred.ref }),
    );
    expect(error.code).toBe("SOURCE_SEARCH_INVALID");
    expect(host.commandCount()).toBe(before);
    await runtime.shutdown();
  });

  it("**PL-33：要的条数超过这家说的上限，夹到上限照常搜**——发出去的就是夹过的数", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), { probe });
    const found = await runtime.webSearch.search({ ...shot({ limit: 50 }), credentialRef: cred.ref });
    expect(found.hits).toHaveLength(1);
    expect(JSON.parse(probe.bodyText ?? "{}")).toMatchObject({ max_results: 20 });
    await runtime.shutdown();
  });

  it("PL-33：条数不是整数取整、小于 1 按 1，不拦", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), { probe });
    await runtime.webSearch.search({ ...shot({ limit: 2.5 }), credentialRef: cred.ref });
    expect(JSON.parse(probe.bodyText ?? "{}")).toMatchObject({ max_results: 2 });
    await runtime.webSearch.search({ ...shot({ limit: 0 }), credentialRef: cred.ref });
    expect(JSON.parse(probe.bodyText ?? "{}")).toMatchObject({ max_results: 1 });
    await runtime.shutdown();
  });

  it("PL-33：只认 GET 的那家，查询拼进地址、请求不带体", async () => {
    const getAdapter: WebSearchAdapter = {
      protocol: "get-search",
      method: "GET",
      authScheme: "none",
      maxPerCall: 10,
      extraHeaders: () => ({}),
      buildBody: ({ request }) => ({
        bytes: new Uint8Array(0),
        query: { q: request.query, ...(request.limit === undefined ? {} : { count: String(request.limit) }) },
      }),
      readOutcome: TAVILY.readOutcome,
    };
    const { runtime, host } = await ready(answer({ results: [hit()] }), { adapters: [getAdapter] });
    // 内存 Host 不放 GET（那是真 Host 的事）：在它前面记下这一次发了什么，再按 POST 交给它回脚本。
    const seen: { method?: string; endpoint: string; body: number }[] = [];
    const prepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = (input) => {
      seen.push({ ...(input.method === undefined ? {} : { method: input.method }), endpoint: input.endpoint, body: input.body.byteLength });
      const { method: _method, ...rest } = input;
      return prepare(rest);
    };
    const found = await runtime.webSearch.search({
      protocol: "get-search",
      endpoint: "https://search.example/api?lang=en",
      query: "tide & moon",
      limit: 99,
    });
    expect(found.hits).toHaveLength(1);
    expect(seen).toEqual([{ method: "GET", endpoint: "https://search.example/api?lang=en&q=tide+%26+moon&count=10", body: 0 }]);
    // 地址带 `#…` 片段时，参数接在查询串里，不接到片段后面（那样对方收不到）。
    await runtime.webSearch.search({ protocol: "get-search", endpoint: "https://search.example/api#top", query: "moon" });
    expect(runtime.usageEntries({ sinceMs: 1 })).toHaveLength(2);
    expect(seen[1]?.endpoint).toBe("https://search.example/api?q=moon#top");
    expect(new URL(seen[1]?.endpoint ?? "").searchParams.get("q")).toBe("moon");
    await runtime.shutdown();
  });

  it("**没登记的服务：明确不可用，不悄悄换一家**", async () => {
    // 静默换一家会让 App 以为自己接上了，而实际发出去的是另一条线，
    // 账也记在另一家。
    const { runtime, host, cred } = await ready(answer({ results: [hit()] }));
    const before = host.commandCount();
    expect(
      (
        await failure(() =>
          runtime.webSearch.search({ ...shot({ protocol: "brave" }), credentialRef: cred.ref }),
        )
      ).code,
    ).toBe("SOURCE_SEARCH_UNSUPPORTED");
    expect(host.commandCount()).toBe(before);
    await runtime.shutdown();
  });

  it("两家抢同一个名字**在装配时就失败**", async () => {
    // 取到哪份要看装配顺序，而那是不确定的。
    const twin: WebSearchAdapter = { ...TAVILY, protocol: "tavily" };
    const host = createMemoryHost({ network: { web: true }, script: answer({ results: [] }) });
    await expect(
      createRuntime({ app: APP, host, network: { web: true }, webSearchAdapters: [twin, twin] }),
    ).rejects.toMatchObject({ code: "SOURCE_SEARCH_UNSUPPORTED" });
  });
});

describe("请求体和钥匙", () => {
  it("**声明 `none` 的那家，不给钥匙也搜得了**", async () => {
    /*
     * 自建的那几家（SearxNG 一类）真的没有钥匙。这一条要紧是因为它很容易
     * 写成一条**永远走不通**的路：`authScheme` 如果只有 `bearer` 和
     * `x-api-key` 两种，声明了却不给钥匙，Host 会在派出前就报「凭证不可
     * 用」——于是「钥匙可以不给」那句话从来没成立过。
     */
    const keyless: WebSearchAdapter = { ...TAVILY, protocol: "selfhosted", authScheme: "none" };
    const probe: MemoryHostPrepareProbe = {};
    const { runtime } = await ready(answer({ results: [hit()] }), {
      adapters: [keyless],
      probe,
    });
    const found = await runtime.webSearch.search({ ...shot({ protocol: "selfhosted" }) });
    expect(found.hits).toHaveLength(1);
    expect(probe.authScheme).toBe("none");
    await runtime.shutdown();
  });

  it("**声明要钥匙却不给：在派出前失败**", async () => {
    // 这一条是上面那条的另一半：`none` 是「这一次没有钥匙」，不是
    // 「钥匙随便」。
    const { runtime } = await ready(answer({ results: [hit()] }));
    await failure(() => runtime.webSearch.search({ ...shot() }));
    await runtime.shutdown();
  });

  it("**钥匙不进请求体**", async () => {
    /*
     * Tavily 两种都收（`api_key` 字段，或者 Bearer 头）。走头是因为明文
     * 钥匙从来不该经过 JavaScript——它由 Host 在派出那一刻贴上。
     */
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), { probe });
    await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    expect(probe.bodyText ?? "").not.toContain("api_key");
    expect(probe.bodyText ?? "").not.toContain("tvly-x");
    expect(probe.authScheme).toBe("bearer");
    await runtime.shutdown();
  });

  it("时间窗**翻成这家自己的写法**", async () => {
    // 每家的写法都不一样（`pd`/`day`/`qdr:d`）。调用方说的是意思，翻译
    // 留在 adapter 里——否则每个 App 各翻一遍，而且各翻各的。
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), { probe });
    await runtime.webSearch.search({
      ...shot({ freshness: "week" }),
      credentialRef: cred.ref,
    });
    expect(JSON.parse(probe.bodyText ?? "{}")).toMatchObject({ days: 7 });
    await runtime.shutdown();
  });

  it("没说的那几样**一个字都不发**", async () => {
    // 发一个空数组和不发，在几家那边是两个意思：前者是「一个域名都不
    // 要」，后者是「不限域名」。
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), { probe });
    await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    const sent = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(Object.keys(sent)).toEqual(["query"]);
    await runtime.shutdown();
  });

  it("**空的域名清单不发**——它和「不限域名」正好相反", async () => {
    /*
     * 发一个空数组在对方那边是「一个域名都不要」，于是一条结果也回不
     * 来；不发才是「不限域名」。这两件事在这一层看起来只差一个空数组。
     */
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), { probe });
    await runtime.webSearch.search({
      ...shot({ includeDomains: [], excludeDomains: [] }),
      credentialRef: cred.ref,
    });
    expect(Object.keys(JSON.parse(probe.bodyText ?? "{}") as object)).toEqual(["query"]);
    await runtime.shutdown();
  });

  it("域名过滤带得出去", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit()] }), { probe });
    await runtime.webSearch.search({
      ...shot({ includeDomains: ["noaa.gov"], excludeDomains: ["spam.example"] }),
      credentialRef: cred.ref,
    });
    expect(JSON.parse(probe.bodyText ?? "{}")).toMatchObject({
      include_domains: ["noaa.gov"],
      exclude_domains: ["spam.example"],
    });
    await runtime.shutdown();
  });
});

describe("对方回的东西解不出来就是失败", () => {
  it("**不是 JSON：失败，不是「没搜到」**", async () => {
    const { runtime, cred } = await ready({ frames: ["<html>rate limited</html>"] });
    expect(
      (await failure(() => runtime.webSearch.search({ ...shot(), credentialRef: cred.ref }))).code,
    ).toBe("SOURCE_SEARCH_FAILED");
    await runtime.shutdown();
  });

  it("**没有结果数组：失败，不是「没搜到」**", async () => {
    // 前者说明对方回的东西我们根本没看懂，后者是一次正常的空结果。
    const { runtime, cred } = await ready(answer({ detail: "unauthorized" }));
    expect(
      (await failure(() => runtime.webSearch.search({ ...shot(), credentialRef: cred.ref }))).code,
    ).toBe("SOURCE_SEARCH_FAILED");
    await runtime.shutdown();
  });

  it("**PL-33：有一条没有网址，跳过那一条**，别的照常交回", async () => {
    // 为一条坏结果让整次搜索失败，另外几条好的也一起没了。
    const { runtime, cred } = await ready(
      answer({ results: [hit(), { title: "no link", content: "…" }, null, hit({ url: "https://example.org/moon" })] }),
    );
    const found = await runtime.webSearch.search({ ...shot(), credentialRef: cred.ref });
    expect(found.hits.map((one) => one.url)).toEqual(["https://example.org/tides", "https://example.org/moon"]);
    await runtime.shutdown();
  });
});

/**
 * **模型那条路走的是同一家 adapter。**
 *
 * 这一组和上面几组测的不是同一件事：上面测能力，这里测「模型点得到，
 * 而且点到的是同一份能力」。两条路分叉的话，App 搜到的和模型搜到的会
 * 来自不同的服务，账也记在不同的地方。
 */
describe("闭集里的那个按钮", () => {
  const call = (id: string, name: string, args: unknown) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        args,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });
  const say = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  async function bench() {
    const turns: { readonly frames: readonly string[] }[] = [];
    // 模型和网页**两条通道都开**：这一组测的不是通道，是那个按钮。
    const host = createMemoryHost({ network: { model: true, web: true }, script: { turns } });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true, web: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
      ] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, turns, cred, grant };
  }

  async function runOnce(kit: Awaited<ReturnType<typeof bench>>): Promise<readonly string[]> {
    const { run } = await kit.runtime.startAgentRun({
      session: await kit.runtime.sessions.create(),
      rootRef: kit.grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: kit.cred.ref,
        messages: [{ role: "user", text: "when does the tide turn" }],
      },
      agent: { idempotencyKey: `search-${Math.random()}`, mode: "build" },
    });
    const results: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "tool-result") {
          results.push(event.text);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return results;
  }

  it("**模型点得到，拿回的是链接**", async () => {
    const kit = await bench();
    kit.runtime.webSearch.useDefaults({
      protocol: "tavily",
      endpoint: "https://api.tavily.com/search",
      credentialRef: kit.cred.ref,
    });
    kit.turns.push(
      call("t1", "web-search", { query: "when does the tide turn" }),
      // 这一帧是搜索那次调用的响应——它和模型那几轮共用同一个脚本。
      { frames: [JSON.stringify({ results: [hit()] })] },
      say("done"),
    );
    const results = await runOnce(kit);
    expect(results[0]).toContain("https://example.org/tides");
    await kit.runtime.shutdown();
  }, 30_000);

  it("摘要**标明是搜索服务写的**", async () => {
    /*
     * 它没经过这台机器上任何一道读取的门，也没有对应的字节在库里。
     * 不标的话模型会把它当成自己读过的正文往下推。
     */
    const kit = await bench();
    kit.runtime.webSearch.useDefaults({
      protocol: "tavily",
      endpoint: "https://api.tavily.com/search",
      credentialRef: kit.cred.ref,
    });
    kit.turns.push(
      call("t1", "web-search", { query: "tide" }),
      { frames: [JSON.stringify({ results: [hit()], answer: "An hour before sunrise." })] },
      say("done"),
    );
    const results = await runOnce(kit);
    expect(results[0]).toContain("summary from the search service");
    // 对方那句直接回答也标出来是它写的。
    expect(results[0]).toContain("wrote this answer itself");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**一条也没搜到就说一条也没有**，不是回一个空串", async () => {
    // 回空串的话，模型看到的和「工具坏了」是同一个样子。
    const kit = await bench();
    kit.runtime.webSearch.useDefaults({
      protocol: "tavily",
      endpoint: "https://api.tavily.com/search",
      credentialRef: kit.cred.ref,
    });
    kit.turns.push(
      call("t1", "web-search", { query: "nothing at all" }),
      { frames: [JSON.stringify({ results: [] })] },
      say("done"),
    );
    const results = await runOnce(kit);
    expect(results[0]).toContain("No results for");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**没设默认配置：照实报不可用，工具仍在闭集里**", async () => {
    const kit = await bench();
    const entry = kit.runtime.systemTools.find((one) => one.name === "web-search");
    expect(entry).toMatchObject({ available: false, unavailableBecause: expect.stringContaining("search defaults") });
    kit.turns.push(call("t1", "web-search", { query: "anything" }), say("done"));
    const results = await runOnce(kit);
    expect(results.join("\n")).toContain("AGENT_TOOL_NOT_ALLOWED");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**闭集外的时间窗当场失败**——不原样递下去让对方忽略它", async () => {
    const kit = await bench();
    kit.runtime.webSearch.useDefaults({
      protocol: "tavily",
      endpoint: "https://api.tavily.com/search",
      credentialRef: kit.cred.ref,
    });
    kit.turns.push(
      call("t1", "web-search", { query: "x", freshness: "decade" }),
      say("done"),
    );
    const results = await runOnce(kit);
    expect(results.join("\n")).toContain("day, week, month or year");
    await kit.runtime.shutdown();
  }, 30_000);
});

describe("one search surface, provider-specific wire contracts", () => {
  it("asks only for search on the anonymous AnySearch transport and keeps original positions", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime } = await ready(answer({ jsonrpc: "2.0", id: 1, result: { content: [{
      type: "text", text: "## Search Results (2 results)\n### 1. Bad\n- **URL**: file:///etc/invalid\n### 2. Tide\n- **URL**: https://example.org/tide\n- hello",
    }] } }), { probe });
    const result = await runtime.webSearch.search({ protocol: "anysearch", endpoint: "https://api.anysearch.com/mcp", query: "潮汐", limit: 80 });
    expect(probe.channel).toBe("web");
    expect(probe.authScheme).toBe("none");
    expect(JSON.parse(probe.bodyText ?? "{}")).toEqual({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: { query: "潮汐", max_results: 10 } } });
    expect(result).toMatchObject({ protocol: "anysearch", skipped: 1, hits: [{ rank: 2, title: "Tide", snippet: "hello" }] });
    await runtime.shutdown();
  });

  it("does not treat exhausted quota or a tool error as a successful empty list", async () => {
    const { runtime } = await ready(answer({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "Free quota exhausted today" }] } }));
    await expect(runtime.webSearch.search({ ...shot({ protocol: "anysearch" }) })).rejects.toThrow(/quota exhausted/);
    await runtime.shutdown();
  });

  it("sends just the query and count to DeepSeek and keeps summary separate", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, cred } = await ready(answer({ results: [hit({ site_name: "Observatory", snippet: "short", summary: "long", date: "2026-06-10", rerank_score: 2.5 })] }), { probe });
    const result = await runtime.webSearch.search({ ...shot({ protocol: "deepseek-search", query: "潮 & 汐", limit: 56 }), credentialRef: cred.ref });
    expect(JSON.parse(probe.bodyText ?? "{}")).toEqual({ query: "潮 & 汐", count: 50 });
    expect(probe.authScheme).toBe("bearer");
    expect(result.hits).toMatchObject([{ rank: 1, snippet: "short", summary: "long", site: "Observatory", publishedAt: "2026-06-10", score: 2.5 }]);
    await runtime.shutdown();
  });

  it("sends Brave GET with a Host subscription token and never includes it in the URL", async () => {
    const { runtime, host, cred } = await ready(answer({ web: { results: [hit({ description: "short", extra_snippets: ["one", "two"] })] } }));
    const prepare = host.prepareModelNetwork.bind(host);
    const wires: unknown[] = [];
    host.prepareModelNetwork = input => {
      const { method, ...rest } = input;
      wires.push([method, input.channel, input.authScheme, input.endpoint, input.body.byteLength]);
      return prepare(rest);
    };
    const result = await runtime.webSearch.search({ protocol: "brave-search", query: "a & b", endpoint: "https://api.search.brave.com/res/v1/web/search", credentialRef: cred.ref, freshness: "week" });
    expect(wires).toEqual([["GET", "web", "x-subscription-token", "https://api.search.brave.com/res/v1/web/search?q=a+%26+b&text_decorations=false&freshness=pw", 0]]);
    expect(result.hits).toMatchObject([{ rank: 1, snippet: "short", fragments: ["one", "two"] }]);
    await runtime.shutdown();
  });
});
