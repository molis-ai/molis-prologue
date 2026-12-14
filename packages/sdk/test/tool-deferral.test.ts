import { describe, expect, it } from "vitest";
import { createRuntime, type ExactRef, type PrologueError, type Runtime } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const call = (id: string, name: string, args: unknown) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
      args,
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});
const done = {
  frames: [
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
    'data: {"type":"message_stop"}\n',
  ],
};

/** 几件登记进来的外部工具。名字和说明都真的不一样,好让搜索有东西可搜。 */
const EXTRA = [
  { name: "calendar-create-event", description: "Put a new event on the person's calendar." },
  { name: "calendar-list-events", description: "List events on the person's calendar." },
  { name: "invoice-send", description: "Send an invoice to a customer by email." },
  { name: "warehouse-stock-check", description: "Check how many units are in the warehouse." },
  { name: "payroll-run", description: "Run payroll for the current period." },
];

async function bench(deferBeyond?: number, options?: { pinnedToolNames?: readonly string[]; deferLoading?: boolean; observation?: { maxBytes?: number }; discovery?: { pageSize?: number; rosterSize?: number; summaryChars?: number } }, publishBytes?: number) {
  const turns: { readonly frames: readonly string[] }[] = [];
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true }, script: { turns } }, probe);
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    ...(deferBeyond === undefined ? {} : { config: { tool: { deferToolSchemasBeyond: deferBeyond, ...options },
      ...(publishBytes === undefined ? {} : { resource: { publish: { maxBytes: publishBytes } } }) } }),
    rules: [
      { source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
    ] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
  });
  for (const one of EXTRA) {
    runtime.tools.register({
      name: one.name,
      description: one.description,
      parameters: {
        type: "object",
        properties: { who: { type: "string", description: "Which person or account." } },
        required: ["who"],
        additionalProperties: false,
      },
      effectKind: "read",
      timeoutMs: 10_000,
      idempotent: true,
    });
  }
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, turns, cred, grant, host, probe };
}

describe("工具 schema 按需带", () => {
  it("**不配就一个都不延后**，行为一个字不变", async () => {
    /*
     * 延后是要模型多花一次调用的。大多数装配的工具本来就不多,默认打开
     * 等于让所有人替少数几台接了一堆 MCP 的付账。
     */
    const kit = await bench();
    kit.turns.push(done);
    const { sentTools } = await runOnceCapturing(kit);
    for (const one of EXTRA) {
      const sent = sentTools.find((each) => each.name === one.name);
      expect(sent, `${one.name} 该在名单里`).toBeDefined();
      expect(sent?.hasParameters, `${one.name} 该带着形状`).toBe(true);
    }
    await kit.runtime.shutdown();
  }, 30_000);

  it("**没延后的时候连那个搜索入口都不摆出来**", async () => {
    // 它自己也是一份 schema。默认不延后的装配占绝大多数,让它们每一轮
    // 白付这几十个 token,正是这一刀要省的那笔钱。
    const kit = await bench();
    kit.turns.push(done);
    const { sentTools } = await runOnceCapturing(kit);
    expect(sentTools.map((one) => one.name)).not.toContain("find-tools");
    // 但闭集里它仍然在场——不因为这一次用不上就少一个。
    expect(kit.runtime.systemTools.map((one) => one.name)).toContain("find-tools");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**超了就把闭集外的形状收走,名字留着**", async () => {
    const kit = await bench(10);
    kit.turns.push(done);
    const { sentTools } = await runOnceCapturing(kit);
    for (const one of EXTRA) {
      const sent = sentTools.find((each) => each.name === one.name);
      // 名字和那一句话**照样在**：看不见名字的话,模型连该搜什么都不知道。
      expect(sent, `${one.name} 的名字该留着`).toBeUndefined();
    }
    // 形状收走了,但名册摆进了搜索入口那一句话里。
    const find = sentTools.find((one) => one.name === "find-tools");
    expect(find).toBeDefined();
    for (const one of EXTRA) {
      expect(find?.description).toContain(one.name);
    }
    await kit.runtime.shutdown();
  }, 30_000);

  it("**闭集一条都不延后**", async () => {
    // 闭集是模型干活的地基,延后它等于每一轮先搜一次再干活。
    const kit = await bench(1);
    kit.turns.push(done);
    const { sentTools } = await runOnceCapturing(kit);
    for (const name of ["read", "write", "edit", "run-command", "list", "search"]) {
      const sent = sentTools.find((one) => one.name === name);
      expect(sent, `${name} 该在`).toBeDefined();
      expect(sent?.hasParameters, `${name} 该带着形状`).toBe(true);
    }
    await kit.runtime.shutdown();
  }, 30_000);

  it("**真的省下来了**：延后之后请求体小一大截", async () => {
    // 这一条是整刀的理由。不验体积的话,「延后」可能只是把 schema 挪了
    // 个地方。
    const wide = await bench();
    wide.turns.push(done);
    const before = (await runOnceCapturing(wide)).bodyLength;
    await wide.runtime.shutdown();

    const narrow = await bench(10);
    narrow.turns.push(done);
    const after = (await runOnceCapturing(narrow)).bodyLength;
    await narrow.runtime.shutdown();

    expect(after).toBeLessThan(before);
  }, 30_000);
});

describe("那个搜索入口", () => {
  it("**搜得到,而且回的是整份形状**", async () => {
    const kit = await bench(10);
    kit.turns.push(call("t1", "find-tools", { query: "calendar" }), done);
    const { results } = await runOnceCapturing(kit);
    expect(results[0]).toContain("calendar-create-event");
    expect(results[0]).toContain("calendar-list-events");
    // **整份 schema 原样回。** 截断它等于让模型拿着半份形状去调。
    expect(results[0]).toContain('"who"');
    expect(results[0]).toContain("required");
    // 没问的那几个不回——回全部就等于没延后。
    expect(results[0]).not.toContain("payroll-run");
    await kit.runtime.shutdown();
  }, 30_000);

  it("查询**按得分排**：每个词各自打分，命中在名字上的、命中多的排前面，一个词没命中的不至于一样都找不到", async () => {
    const kit = await bench(10);
    kit.turns.push(call("t1", "find-tools", { query: "calendar list" }), done);
    const { results } = await runOnceCapturing(kit);
    const text = results[0] ?? "";
    // 两个词都在名字里的排第一，只命中一个词的也回来，排在后面。
    expect(text.indexOf("calendar-list-events")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("calendar-create-event")).toBeGreaterThan(text.indexOf("calendar-list-events"));
    expect(text).not.toContain("payroll-run");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**空查询就列全部**——「这台机器上还有什么」问的就是这个", async () => {
    const kit = await bench(10);
    kit.turns.push(call("t1", "find-tools", {}), done);
    const { results } = await runOnceCapturing(kit);
    for (const one of EXTRA) {
      expect(results[0]).toContain(one.name);
    }
    await kit.runtime.shutdown();
  }, 30_000);

  it("**一条也没命中就说一条也没命中**，不是回一段空的", async () => {
    // 回空的话,模型看到的和「这个工具坏了」是同一个样子。
    const kit = await bench(10);
    kit.turns.push(call("t1", "find-tools", { query: "submarine" }), done);
    const { results } = await runOnceCapturing(kit);
    expect(results[0]).toContain("No deferred tool matches");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**一条都没延后的时候它根本不在名单上**，硬点只回一条 AGENT_TOOL_NOT_ALLOWED、不执行", async () => {
    /*
     * 这一条钉的是「摘掉」真的摘掉了。回一句「现在没有延后的东西」听起来
     * 更客气，但那要求它**在名单上**——而它在名单上就要每一轮付那份 schema，
     * 正是这一刀要省的那笔钱。
     */
    const kit = await bench();
    kit.turns.push(call("t1", "find-tools", { query: "anything" }), done);
    const { events, results } = await runOnceCapturing(kit);
    expect(events.filter(event => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(results).toHaveLength(1);
    expect(results[0]).toContain("AGENT_TOOL_NOT_ALLOWED");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**延后了的工具照样调得动**，不用先取形状", async () => {
    /*
     * 加一道「取过才准调」的闩要多记一本「这一轮它看过哪几份 schema」
     * 的账,而那本账跨不过重启也跨不过分支:一条恢复出来的 Run 会突然
     * 「没看过」它上一轮刚用过的工具。
     */
    const kit = await bench(10);
    kit.turns.push(call("t1", "calendar-list-events", { who: "me" }), done);
    const { events, results } = await runOnceCapturing(kit);
    // 两道门都过了：Model 那道门没有整批拒（没有「没声明」的纠正），调用进了工具链。
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(events.some((event) => event.startsWith("tool-call:") && event.includes('"calendar-list-events"'))).toBe(true);
    // 没有执行器,所以它会报「这个工具没有实现」——**不是**「你没取过形状」。
    expect(results).toHaveLength(1);
    expect(results.join("\n")).not.toContain("find-tools");
    await kit.runtime.shutdown();
  }, 30_000);
});

describe("tool declaration policy", () => {
  it("pins a visible registration without restoring disabled or unknown tools", async () => {
    const pins = ["payroll-run", "unknown"];
    const kit = await bench(1, { pinnedToolNames: pins });
    try {
      pins.push("invoice-send");
      const session = await kit.runtime.sessions.create();
      kit.turns.push(done, done);
      const first = await runCapturingEvery(kit, session);
      expect(first.requests[0]?.find(t => t.name === "payroll-run")?.hasParameters).toBe(true);
      expect(first.requests[0]?.map(t => t.name)).not.toContain("invoice-send");
      expect(first.requests[0]?.map(t => t.name)).not.toContain("unknown");
      kit.runtime.tools.setDisabled("payroll-run", true);
      const second = await runCapturingEvery(kit, session, "session");
      expect(JSON.stringify(second.requests)).not.toContain("payroll-run");
    } finally { await kit.runtime.shutdown(); }
  });
  it.each([true, false])("excludes a withdrawn schema from both immediate and restored messages (native %s)", async deferLoading => {
    const kit = await bench(1, { deferLoading });
    try {
      const session = await kit.runtime.sessions.create();
      kit.turns.push(call("q", "find-tools", { query: "warehouse" }), done, done);
      const first = await runCapturingEvery(kit, session, undefined, undefined, () => {
        kit.runtime.tools.setDisabled("warehouse-stock-check", true);
      });
      expect(first.results[0]).toContain("Check how many units");
      await runCapturingEvery(kit, session, "session");
      expect(kit.probe.bodies).toHaveLength(3);
      for (const body of kit.probe.bodies!.slice(1)) {
        expect(body).not.toContain("Check how many units");
        expect(body).not.toContain("warehouse-stock-check");
      }
    } finally { await kit.runtime.shutdown(); }
  });
  it("keeps declarations stable across native discovery, with no breakpoint on a deferred tool", async () => {
    const kit = await bench(1, { pinnedToolNames: ["payroll-run"], deferLoading: true });
    try {
      const session = await kit.runtime.sessions.create();
      kit.turns.push(call("q", "find-tools", { query: "warehouse-stock-check" }), done);
      const first = await runCapturingEvery(kit, session);
      expect(first.requests).toHaveLength(2);
      type Wire = { tools: { name: string; defer_loading?: boolean; cache_control?: unknown }[];
        messages: { content: unknown }[] };
      const [a, b] = kit.probe.bodies!.map(raw => JSON.parse(raw) as Wire);
      expect(a!.tools).toEqual(b!.tools);
      expect(a!.tools.find(t => t.name === "warehouse-stock-check")?.defer_loading).toBe(true);
      expect(a!.tools.find(t => t.name === "payroll-run")?.defer_loading).toBeUndefined();
      expect(a!.tools.filter(t => t.cache_control)).toEqual([a!.tools.filter(t => !t.defer_loading).at(-1)]);
      expect(b!.messages.flatMap(m => m.content)).toContainEqual(expect.objectContaining({
        type: "tool_result", tool_use_id: "q", content: [{ type: "tool_reference", tool_name: "warehouse-stock-check" }],
      }));
      kit.turns.push(done);
      await runCapturingEvery(kit, session, "session");
      const restored = JSON.parse(kit.probe.bodies!.at(-1)!) as Wire;
      expect(restored.tools.find(t => t.name === "warehouse-stock-check")).toBeDefined();
      expect(restored.tools.find(t => t.name === "warehouse-stock-check")?.defer_loading).toBeUndefined();
    } finally { await kit.runtime.shutdown(); }
  });
});

describe("找到过的工具", () => {
  it("does not consume a page when publication fails, even across runs", async () => {
    const kit = await bench(1, { observation: { maxBytes: 32 }, discovery: { pageSize: 1 } }, 16);
    try {
      const session = await kit.runtime.sessions.create();
      const agent = { toolNames: ["calendar-list-events", "calendar-create-event"] };
      for (const history of [undefined, "session"] as const) {
        kit.turns.push(call("search-" + history, "find-tools", { query: "" }), done);
        const { requests, events, results } = await runCapturingEvery(kit, session, history, agent);
        expect(results[0]).toContain("RESOURCE_LIMIT_EXCEEDED");
        expect(events.filter(line => line.startsWith("tools-found:"))).toEqual([]);
        expect(requests).toHaveLength(2);
        for (const request of requests) expect(request.map(tool => tool.name)).toEqual(["find-tools"]);
      }
    } finally { await kit.runtime.shutdown(); }
  });

  it.each([false, true])("delivers references even if the preview was shortened and read-resource is absent (native %s)", async deferLoading => {
    const kit = await bench(1, { deferLoading, observation: { maxBytes: 32 }, discovery: { pageSize: 1 } });
    try {
      const session = await kit.runtime.sessions.create();
      const names = ["calendar-create-event", "calendar-list-events"];
      const agent = { toolNames: names };
      kit.turns.push(call("a", "find-tools", {}), call("b", "find-tools", {}), done, done);
      const first = await runCapturingEvery(kit, session, undefined, agent);
      expect(first.results).toHaveLength(2);
      for (const text of first.results) expect(text).toContain("truncated");
      expect(first.events.filter(event => event.startsWith("tools-found:")).map(
        line => JSON.parse(line.slice("tools-found:".length)).names)).toEqual(names.map(name => [name]));
      expect(first.requests[2]?.map(tool => tool.name)).toEqual(names);
      const restored = await runCapturingEvery(kit, session, "session", agent);
      expect(restored.requests[0]?.map(tool => tool.name)).toEqual(names);
    } finally { await kit.runtime.shutdown(); }
  });

  it("retries the same page after cancellation between lookup and delivery", async () => {
    const kit = await bench(1, { discovery: { pageSize: 1 } });
    try {
      const session = await kit.runtime.sessions.create();
      const names = ["report-01", "report-02"];
      for (const name of names) kit.runtime.tools.register({ name, description: "Daily report data", effectKind: "read", idempotent: true,
        parameters: { type: "object", properties: {} }, timeoutMs: 1_000 });
      kit.turns.push(call("search", "find-tools", {}));
      const first = await runCapturingEvery(kit, session, undefined, { toolNames: names }, undefined, true);
      expect(first.events.at(-1)).toMatch(/^cancelled:/);
      expect(first.events.filter(event => event.startsWith("tools-found:"))).toEqual([]);
      const a = call("a", "find-tools", {});
      const b = call("b", "find-tools", {});
      kit.turns.push({ frames: [...a.frames.slice(0, -1), ...b.frames] }, done);
      const next = await runCapturingEvery(kit, session, "session", { toolNames: names });
      expect(next.results[0]).toContain("report-01");
      expect(next.results[1]).toContain("report-02");
    } finally { await kit.runtime.shutdown(); }
  });

  it.each([false, true])("pages through a wide search without repeating tools, native %s", async deferLoading => {
    const kit = await bench(1, { deferLoading, discovery: { pageSize: 2, rosterSize: 1, summaryChars: 8 } });
    try {
      const names = Array.from({ length: 14 }, (_, i) => "report-" + String(i).padStart(2, "0"));
      for (const name of names) kit.runtime.tools.register({ name, description: "Daily report data", effectKind: "read", idempotent: true,
        parameters: { type: "object", properties: {} }, timeoutMs: 1_000 });
      kit.turns.push(call("page1", "find-tools", { query: "report absent" }),
        call("page2", "find-tools", { query: "report", limit: 11 }),
        call("page3", "find-tools", { query: "report" }), done);
      const session = await kit.runtime.sessions.create();
      const { requests, events } = await runCapturingEvery(kit, session, undefined, { toolNames: names });
      const picked = events.filter(line => line.startsWith("tools-found:")).map(line => JSON.parse(line.slice("tools-found:".length)).names);
      expect(picked).toEqual([names.slice(0, 2), names.slice(2, 13), names.slice(13)]);
      const roster = requests[0]?.find(one => one.name === "find-tools")?.description;
      expect(roster).toContain("report-00");
      expect(roster).not.toContain("report-01");
      expect(roster).not.toContain("Daily report data");
      const after = requests[1]?.find(one => one.name === "find-tools")?.description;
      if (deferLoading) {
        expect(after).toContain("Initial catalog");
        expect(after).toEqual(roster);
        const systems = kit.probe.bodies!.map(raw => JSON.stringify(JSON.parse(raw).system));
        expect(systems[1]).toContain("12 deferred tools remain");
        expect(systems[2]).toContain("1 deferred tool remains");
        expect(systems[3]).not.toContain("deferred tool");
      } else {
        expect(after).toContain("report-02");
        expect(after).not.toContain("report-00");
      }
      expect(requests[3]?.map(one => one.name)).not.toContain("find-tools");
      expect(requests[3]?.filter(one => one.hasParameters).map(one => one.name)).toEqual(names);
    } finally { await kit.runtime.shutdown(); }
  });

  it("finds beyond the original roster across Runs, including a long single-line description", async () => {
    const kit = await bench(1, { discovery: { rosterSize: Infinity, summaryChars: Infinity } });
    try {
      const names = Array.from({ length: 70 }, (_, i) => "report-" + String(i).padStart(2, "0"));
      for (const name of names) kit.runtime.tools.register({ name, description: ("x".repeat(175) + " included."), effectKind: "read",
        idempotent: true, parameters: { type: "object", properties: {} }, timeoutMs: 1_000 });
      const session = await kit.runtime.sessions.create();
      kit.turns.push(call("page", "find-tools", { query: "" }), done);
      const first = await runCapturingEvery(kit, session, undefined, { toolNames: names });
      expect(first.requests[0]?.find(one => one.name === "find-tools")?.description).toContain("report-69: " + "x".repeat(175) + " included.");
      kit.turns.push(call("more", "find-tools", { query: "" }), done);
      const second = await runCapturingEvery(kit, session, "session", { toolNames: names });
      expect(second.requests[1]?.filter(one => one.name.startsWith("report-")).map(one => one.name)).toEqual(names.slice(0, 16));
    } finally { await kit.runtime.shutdown(); }
  });

  it("**`find-tools` 交出形状之后，下一次请求照常声明它**，调得动，还没找的仍只在名册上", async () => {
    /*
     * 只把形状写进一条工具结果不够：模型不调这次请求没声明的工具，调了也会在 Model 那道门上被整批拒掉。
     */
    const kit = await bench(10);
    kit.turns.push(call("t1", "find-tools", { query: "calendar list" }), call("t2", "calendar-list-events", { who: "me" }), done);
    const { events, results, requests } = await runCapturingEvery(kit, await kit.runtime.sessions.create());
    expect(requests).toHaveLength(3);
    expect(requests[0]!.find((one) => one.name === "calendar-list-events")).toBeUndefined();
    const after = requests[1]!.find((one) => one.name === "calendar-list-events");
    expect(after?.hasParameters, "找到之后带着形状").toBe(true);
    const roster = requests[1]!.find((one) => one.name === "find-tools")?.description ?? "";
    expect(roster).not.toContain("calendar-list-events");
    expect(roster, "没找的仍在名册上").toContain("invoice-send");
    expect(requests[1]!.find((one) => one.name === "invoice-send")).toBeUndefined();
    // 过了 Model 那道门：没有「没声明」的纠正，调用进了工具链（没有执行器，所以结果是一条「没有实现」）。
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(results).toHaveLength(2);
    expect(events.filter((event) => event.startsWith("tools-found:"))).toEqual([expect.stringContaining('"names":["calendar-list-events"')]);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**接着这段历史的下一跑照样声明**：账在 Run 的事件上，不在这一跑的内存里", async () => {
    const kit = await bench(10);
    const session = await kit.runtime.sessions.create();
    kit.turns.push(call("t1", "find-tools", { query: "calendar list" }), done);
    await runCapturingEvery(kit, session);
    kit.turns.push(done);
    const { requests } = await runCapturingEvery(kit, session, "session");
    expect(requests[0]!.find((one) => one.name === "calendar-list-events")?.hasParameters).toBe(true);
    // 不接历史的一跑是独立起跑，模型没见过那次搜索，就不带。
    kit.turns.push(done);
    const fresh = await runCapturingEvery(kit, session);
    expect(fresh.requests[0]!.find((one) => one.name === "calendar-list-events")).toBeUndefined();
    await kit.runtime.shutdown();
  }, 30_000);

  it("**这一轮看不见了就不再带**：找到过不等于一直可用", async () => {
    const kit = await bench(10);
    const session = await kit.runtime.sessions.create();
    kit.turns.push(call("t1", "find-tools", { query: "calendar list" }), done);
    await runCapturingEvery(kit, session);
    kit.runtime.tools.setDisabled("calendar-list-events", true);
    kit.turns.push(done);
    const { requests } = await runCapturingEvery(kit, session, "session");
    expect(requests[0]!.find((one) => one.name === "calendar-list-events")).toBeUndefined();
    expect(requests[0]!.find((one) => one.name === "find-tools")?.description ?? "").not.toContain("calendar-list-events");
    await kit.runtime.shutdown();
  }, 30_000);
});

describe("没点 find-tools 的角色和名单", () => {
  /*
   * 延后的工具只在 `find-tools` 的名册上有名字。角色或这一轮的名单没点它，名册跟着它一起没了——模型手上的
   * 工具一下少了一截，而它不知道还有别的。所以这一轮只要延后了东西，`find-tools` 就带名册在场、调得动，
   * 不看角色和名单点没点它；一条都没延后时照旧摘掉。
   */
  const NAMES = EXTRA.map((one) => one.name);
  const lister = (kit: Awaited<ReturnType<typeof bench>>, id = "lister") => {
    const made = kit.runtime.characters.create({ id, name: "Lister", role: "looks things up", tools: ["read", ...NAMES] });
    return made.ref;
  };
  const notAllowed = (results: readonly string[]) => results.filter((text) => text.includes("AGENT_TOOL_NOT_ALLOWED"));

  it("**角色没点它，超过界限时请求照样带它和名册**；先找再调都调得动", async () => {
    const kit = await bench(3);
    kit.turns.push(call("t1", "find-tools", { query: "calendar list" }), call("t2", "calendar-list-events", { who: "me" }), done);
    const { events, results, requests } = await runCapturingEvery(kit, await kit.runtime.sessions.create(), undefined, { characterRef: lister(kit) });
    expect(requests).toHaveLength(3);
    const roster = requests[0]!.find((one) => one.name === "find-tools")?.description;
    expect(roster, "延后了就带 find-tools").toBeDefined();
    for (const name of NAMES) expect(roster, `${name} 在名册上`).toContain(name);
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(notAllowed(results)).toEqual([]);
    expect(results[0], "find-tools 跑了，交出形状").toContain('"who"');
    expect(requests[1]!.find((one) => one.name === "calendar-list-events")?.hasParameters, "找到之后带着形状").toBe(true);
    expect(events.some((event) => event.startsWith("tool-call:") && event.includes('"calendar-list-events"'))).toBe(true);
    expect(results).toHaveLength(2);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**这一轮的名单没点它也一样**：先找再调都调得动", async () => {
    const kit = await bench(3);
    kit.turns.push(call("t1", "find-tools", { query: "invoice" }), call("t2", "invoice-send", { who: "acme" }), done);
    const { events, results, requests } = await runCapturingEvery(kit, await kit.runtime.sessions.create(), undefined, { toolNames: ["read", ...NAMES] });
    expect(requests[0]!.find((one) => one.name === "find-tools")?.description ?? "").toContain("invoice-send");
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(notAllowed(results)).toEqual([]);
    expect(results[0], "find-tools 跑了，交出形状").toContain('"who"');
    expect(requests[1]!.find((one) => one.name === "invoice-send")?.hasParameters).toBe(true);
    expect(results).toHaveLength(2);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**按名册上的名字直接调**也调得动，不用先找", async () => {
    const kit = await bench(3);
    kit.turns.push(call("t1", "warehouse-stock-check", { who: "north" }), done);
    const { events, results, requests } = await runCapturingEvery(kit, await kit.runtime.sessions.create(), undefined, { characterRef: lister(kit) });
    expect(requests[0]!.find((one) => one.name === "find-tools")?.description ?? "", "名字在名册上").toContain("warehouse-stock-check");
    expect(requests[0]!.find((one) => one.name === "warehouse-stock-check"), "没带形状").toBeUndefined();
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(events.some((event) => event.startsWith("tool-call:") && event.includes('"warehouse-stock-check"'))).toBe(true);
    expect(notAllowed(results)).toEqual([]);
    expect(results).toHaveLength(1);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**一条都没延后时仍看不到它**，硬点只回一条 AGENT_TOOL_NOT_ALLOWED", async () => {
    const kit = await bench(10);
    kit.turns.push(call("t1", "find-tools", { query: "anything" }), done);
    const { events, results, requests } = await runCapturingEvery(kit, await kit.runtime.sessions.create(), undefined, { characterRef: lister(kit) });
    expect(requests[0]!.map((one) => one.name)).not.toContain("find-tools");
    for (const name of NAMES) expect(requests[0]!.find((one) => one.name === name)?.hasParameters, `${name} 带着形状`).toBe(true);
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(notAllowed(results)).toHaveLength(1);
    expect(results).toHaveLength(1);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**延后的都找过了就摘掉**：名册空了，没点它的角色也不再收它", async () => {
    const kit = await bench(3);
    kit.turns.push(call("t1", "find-tools", { query: "" }), call("t2", "find-tools", { query: "calendar" }), done);
    const { events, results, requests } = await runCapturingEvery(kit, await kit.runtime.sessions.create(), undefined, { characterRef: lister(kit) });
    // 第一次找到了全部；第二次它已经不在名单上，只回一条失败。
    expect(results).toHaveLength(2);
    expect(notAllowed(results)).toHaveLength(1);
    for (const name of NAMES) expect(requests[1]!.find((one) => one.name === name)?.hasParameters, `${name} 找过了，照常声明`).toBe(true);
    expect(requests[1]!.map((one) => one.name)).not.toContain("find-tools");
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**接管换上的角色没点它也一样**：同一个 Run 的下一轮照样带名册，先找再调都调得动", async () => {
    const kit = await bench(3);
    const general = kit.runtime.characters.create({ id: "general", name: "General", role: "does what it is asked", tools: ["read", "hand-off", ...NAMES] });
    lister(kit);
    kit.turns.push(call("t0", "hand-off", { character: "lister" }), call("t1", "find-tools", { query: "calendar list" }), call("t2", "calendar-list-events", { who: "me" }), done);
    const { events, results, requests } = await runCapturingEvery(kit, await kit.runtime.sessions.create(), undefined, { characterRef: general.ref });
    expect(events.filter((event) => event.startsWith("handed-off:"))).toHaveLength(1);
    expect(requests).toHaveLength(4);
    expect(requests[1]!.map((one) => one.name), "接管之后是 Lister 的名单").not.toContain("hand-off");
    expect(requests[1]!.find((one) => one.name === "find-tools")?.description ?? "", "接管之后的名册").toContain("calendar-list-events");
    expect(requests[2]!.find((one) => one.name === "calendar-list-events")?.hasParameters, "找到之后带着形状").toBe(true);
    expect(events.filter((event) => event.startsWith("model-response-repair:"))).toEqual([]);
    expect(notAllowed(results)).toEqual([]);
    expect(results).toHaveLength(3);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**子运行同一个判据**：派出去的孩子只拿闭集里的工具，闭集从不延后，所以它的请求里也没有 find-tools", async () => {
    /*
     * 派子 Agent 的天花板是闭集（`dispatch-subagent` 的 `tools` 只认系统工具）：孩子拿不到目录里的工具，
     * 它那一轮也就没有可延后的。父亲那一轮延后了，孩子照旧不带搜索入口。
     */
    const kit = await bench(3);
    const reader = kit.runtime.characters.create({ id: "reader", name: "Reader", role: "reads", tools: ["read"] });
    kit.turns.push(call("c1", "dispatch-subagent", { instruction: "read the notes", idempotencyKey: "k1", tools: ["read"], character: "reader" }), done, done);
    const { run } = await kit.runtime.startAgentRun({
      ...(await bound(kit.runtime)),
      rootRef: kit.grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: kit.cred.ref,
        messages: [{ role: "user", text: "have someone read the notes" }],
      },
      agent: { idempotencyKey: `child-${Math.random()}`, mode: "build", toolNames: ["read", "dispatch-subagent", ...NAMES] },
    });
    const terminal = await new Promise<string>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event.type);
      });
    });
    expect(terminal).toBe("completed");
    const names = (raw: string) => ((JSON.parse(raw) as { tools?: { name: string }[] }).tools ?? []).map((one) => one.name);
    const bodies = kit.probe.bodies ?? [];
    expect(bodies).toHaveLength(3);
    expect(names(bodies[0]!), "父亲那一轮延后了").toContain("find-tools");
    // The dispatcher also gives the child the two board tools for the step it holds; the closed set is not deferred.
    expect(names(bodies[1]!), "孩子只有它点的闭集工具＋自己那一步的两件 board 工具").toEqual(["read", "board-read", "board-report"]);
    expect(bodies[2]).toContain("subagent reader completed");
    await kit.runtime.shutdown();
  }, 30_000);
});

/** 在给定的会话上跑一轮，取回这一轮**每一次**真的发出去的请求里的工具。 */
async function runCapturingEvery(kit: Awaited<ReturnType<typeof bench>>, session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, history?: "session",
  agent?: { readonly characterRef?: ExactRef<"character">; readonly toolNames?: readonly string[] },
  onFound?: () => void, cancelOnReturn = false): Promise<{
  results: string[];
  events: string[];
  requests: { name: string; description: string; hasParameters: boolean }[][];
}> {
  let pendingCancel = cancelOnReturn;
  if (cancelOnReturn) kit.runtime.hooks.register({ id: "stop-discovery", event: "tool-after", handler: async () => {
    if (pendingCancel) {
      pendingCancel = false;
      void run.cancel();
    }
    return { kind: "allow" as const };
  } });
  const before = kit.probe.bodies?.length ?? 0;
  const { run } = await kit.runtime.startAgentRun({
    session,
    rootRef: kit.grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: kit.cred.ref,
      promptCache: "best-effort",
      messages: [{ role: "user", text: "do the thing" }],
    },
    agent: { idempotencyKey: `found-${Math.random()}`, mode: "build", ...agent },
    ...(history === undefined ? {} : { history }),
  });
  const results: string[] = [];
  const events: string[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "tools-found") onFound?.();
      events.push(`${event.type}:${JSON.stringify(event).slice(0, 300)}`);
      if (event.type === "tool-result") results.push(event.text);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  const requests = (kit.probe.bodies ?? []).slice(before).map((raw) =>
    ((JSON.parse(raw) as { tools?: { name: string; description: string; input_schema?: unknown }[] }).tools ?? []).map((one) => ({
      name: one.name,
      description: one.description,
      hasParameters: Object.keys((one.input_schema ?? {}) as object).length > 0,
    })));
  return { results, events, requests };
}

/** 跑一轮并且把**线上真的发出去**的那份请求体取回来。 */
async function runOnceCapturing(kit: Awaited<ReturnType<typeof bench>>, mcpConnections?: readonly string[]): Promise<{
  results: string[];
  events: string[];
  sentTools: { name: string; description: string; hasParameters: boolean }[];
  bodyLength: number;
}> {
  const { run } = await kit.runtime.startAgentRun({
    session: await kit.runtime.sessions.create(),
    rootRef: kit.grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: kit.cred.ref,
      messages: [{ role: "user", text: "do the thing" }],
    },
    agent: { idempotencyKey: `defer-${Math.random()}`, mode: "build", ...(mcpConnections === undefined ? {} : {mcpConnections}) },
    // **点一个不常见的窗口**：默认那个数太好猜，写死成它也验不出来。
    context: { windowTokens: 41_234 },
  });
  const results: string[] = [];
  const events: string[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      events.push(`${event.type}:${JSON.stringify(event).slice(0, 300)}`);
      if (event.type === "tool-result") {
        results.push(event.text);
      }
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  /*
   * **看线上真的发出去的那一份**，不看我们自己算出来的名单。两者之间
   * 正是这一刀最容易出错的地方：算对了但没接上去，名单看起来是对的。
   *
   * 取第一次那一份：后面还有工具调用之后的第二次、第三次。
   */
  const raw = kit.probe.bodies?.[0] ?? "{}";
  const body = JSON.parse(raw) as {
    tools?: { name: string; description: string; input_schema?: unknown }[];
  };
  return {
    results,
    events,
    sentTools: (body.tools ?? []).map((one) => ({
      name: one.name,
      description: one.description,
      hasParameters: Object.keys((one.input_schema ?? {}) as object).length > 0,
    })),
    bodyLength: raw.length,
  };
}

/**
 * 直接对着那两个纯函数。
 *
 * 上面几组走的是真 Runtime,验的是「接上去了」;这一组验的是边界——而
 * 边界要的是**正好那个数**,从 Runtime 那边数工具个数太脆。
 */
describe("分堆和搜索本身", () => {
  const spec = (name: string, description = `does ${name}`) => ({
    name,
    description,
    parameters: { type: "object", properties: { a: { type: "string" } } },
  });

  it("**正好等于那个数不延后,多一个才延后**", async () => {
    const { splitDeferredTools } = await import("../src/index.js");
    const three = [spec("read"), spec("alpha"), spec("beta")];
    expect(
      splitDeferredTools({ specs: three, alwaysPresent: ["read"], deferBeyond: 3 }).deferred,
    ).toHaveLength(0);
    expect(
      splitDeferredTools({ specs: three, alwaysPresent: ["read"], deferBeyond: 2 }).deferred.map(
        (one) => one.name,
      ),
    ).toEqual(["alpha", "beta"]);
  });

  it("**延后的那一份里没有 `parameters`**", async () => {
    // 有的话就等于没延后——省的正是那一份。
    const { splitDeferredTools } = await import("../src/index.js");
    const split = splitDeferredTools({
      specs: [spec("read"), spec("alpha")],
      alwaysPresent: ["read"],
      deferBeyond: 1,
    });
    expect(Object.keys(split.deferred[0] ?? {}).sort()).toEqual(["description", "name"]);
  });

  it("搜索**回的条数有上限**", async () => {
    // 一次回几十份 schema，和一开始就全带着是同一笔账。
    const { findDeferredTools } = await import("../src/index.js");
    const many = Array.from({ length: 30 }, (_, at) => spec(`thing-${String(at)}`, "a thing"));
    const found = findDeferredTools({
      deferred: many.map((one) => ({ name: one.name, description: one.description })),
      specs: many,
      query: "thing",
      limit: 8,
    });
    expect(found).toHaveLength(8);
  });

  it("**名单上有名字、规格表里没有：当场失败**", async () => {
    /*
     * 少回一条在模型那边看起来就是「没有这个工具」,而它其实有——那是
     * 这一层自己拼错了,该当场炸掉。
     */
    const { findDeferredTools } = await import("../src/index.js");
    expect(() =>
      findDeferredTools({
        deferred: [{ name: "ghost", description: "not in the spec table" }],
        specs: [],
        query: "ghost",
        limit: 8,
      }),
    ).toThrow(/deferred/);
  });
});

/**
 * **模型数不了自己的 token。**
 *
 * 不给它这个数，它只能等着被截断——而截断发生在它已经把活干到一半的
 * 时候。给了它才谈得上「先把要紧的写下来再继续」。
 */
describe("这一轮还剩多少地方", () => {
  it("**说得出剩多少、用了多少、窗口多大**", async () => {
    const kit = await bench();
    kit.turns.push(call("t1", "context-remaining", {}), done);
    const { results } = await runOnceCapturing(kit);
    const said = results[0] ?? "";
    const hit = /(\d+) of (\d+) tokens left \((\d+) used\)/.exec(said);
    expect(hit, said).not.toBeNull();
    const [left, window, used] = [Number(hit?.[1]), Number(hit?.[2]), Number(hit?.[3])];
    /*
     * **三个数要对得上。** 光看格式的话，把「剩多少」算成「用了多少」、
     * 或者把窗口写死成一个大数，都照样匹配——而模型会照着那个假数规划。
     */
    expect(left + used).toBe(window);
    expect(used).toBeGreaterThan(0);
    /*
     * **窗口是这一次真的按它装的那个数。**
     *
     * 这一条只有点名一个不常见的窗口才验得出来：写死成一个大数的话，
     * 上面那三个数照样对得上（大数减用掉的，再加回去还是大数），而模型
     * 会照着一个不存在的余量往下规划。
     */
    expect(window).toBe(41_234);
    expect(used).toBeLessThan(window);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**说清这是估的**，不是对方的计数", async () => {
    /*
     * 真正的计数在对方那边，而两边的分词器不一样。当成精确数用来卡边界，
     * 会在最紧的那一次差出几百——而那一次正是它要派上用场的那一次。
     */
    const kit = await bench();
    kit.turns.push(call("t1", "context-remaining", {}), done);
    const { results } = await runOnceCapturing(kit);
    expect(results[0]).toContain("an estimate from this side");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**一次 Run 之外照实报不可用**", async () => {
    // 那时没有「这一轮」可言：装一份假的窗口出来，模型会照着它规划。
    const kit = await bench();
    const grant = await kit.runtime.workspace.authorize({ path: "/project" });
    const runner = kit.runtime.createSystemToolRunner(grant.ref);
    await expect(
      runner({
        registration: kit.runtime.systemTools.find((one) => one.name === "context-remaining")!
          .registration,
        args: {},
      }),
    ).rejects.toMatchObject({ code: "TOOL_UNAVAILABLE" });
    await kit.runtime.shutdown();
  }, 30_000);
});


describe("MCP resource tools obey the frozen run selection", () => {
  it.each([["allowed"], []])("lists only selected live resources; empty selection exposes none (%j)", async (...selected: string[]) => {
    const kit = await bench();
    try {
      for (const id of ["allowed", "foreign", "offline"]) {
        const connection = kit.runtime.mcp.add({id, transport:"stdio",label:id,protocolMajor:1});
        if (id !== "offline") await kit.runtime.mcp.connect(connection.ref, async()=>({protocolMajor:1,tools:[],resources:["fixture://"+id],prompts:[]}));
      }
      kit.turns.push(call("list", "list-mcp-resources", {}), call("read", "read-mcp-resource", {connection:"foreign",uri:"fixture://foreign"}), done);
      const {results}=await runOnceCapturing(kit,selected);
      expect(results[0]).not.toContain("fixture://foreign");
      if(selected.length)expect(results[0]).toContain("fixture://allowed");
      else expect(results[0]).toContain("No MCP connections are available in this tool's current scope");
      expect(results[1]).toContain("not selected for this run");
    } finally { await kit.runtime.shutdown(); }
  });
});
