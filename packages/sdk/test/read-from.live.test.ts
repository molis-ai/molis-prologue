import { expect, it, vi } from "vitest";
import { createSameModelCompactor, type AgentControl, type ContextCompactor, type DynamicTool, type ExactRef, type ModelEvent } from "../src/index.js";
import { bench, opensTheSame, PROTOCOLS, type Bench, type Reply } from "./support/scripted-provider.js";
import { pendingTools } from "./support/history-rows.js";

vi.setConfig({ testTimeout: 30_000 });

/**
 * 很长的资料由 App 自己的工具一段一段读给模型。工具说清读自哪一份（`readFrom`）；那一份收回以后，读过的几段在往后的请求里都没有，
 * 调用还在，AI 自己写下的话也还在。
 */
const CLAUSES = Array.from({ length: 6 }, (_, at) => `CLAUSE-${String(at)} ${"lorem ipsum ".repeat(20)}`), GONE = "was taken back or has expired";
async function contract(one: Bench): Promise<ExactRef<"resource">> {
  const bytes = new TextEncoder().encode(CLAUSES.join("\n")), stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label: "contract" });
  stage.write(bytes);
  return (await stage.publishDurable()).ref;
}
const pager = (ref: () => ExactRef<"resource">, repeat = 1): DynamicTool => ({
  registration: { name: "read-clause", description: "Read one clause", effectKind: "read", idempotent: true, timeoutMs: 5_000, parameters: { type: "object", properties: { at: { type: "integer" } }, required: ["at"] } },
  run: ({ args }) => Promise.resolve({ text: `${CLAUSES[Number(args.at)]!}\n`.repeat(repeat), readFrom: [{ ref: ref(), as: "original" as const }] }),
});
const clause = (at: number): Reply => ({ thinking: `THOUGHT ${String(at)}`, text: `Clause ${String(at)} says lorem.`, calls: [["read-clause", { at }]] });
const file = (name: string): Reply => ({ thinking: `THOUGHT ${name}`, text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] });
const last = (one: Bench): string => JSON.stringify(one.bodies.at(-1));
const times = (body: unknown, part: string): number => JSON.stringify(body).split(part).length - 1;
const agent = { toolNames: ["read", "read-clause", "read-resource", "run-script"] };

const WHEN = ["两次请求之间", "请求正要发出的那一刻"] as const;
it.each(PROTOCOLS.flatMap((protocol) => WHEN.flatMap((when) => [true, false].map((thinks) => [when, protocol, thinks] as const))))("翻着读过的几段，%s收回：当轮、下一轮、重启以后的请求里都没有，调用还在（%s，想：%s）", async (when, protocol, thinks) => {
  const params = !thinks ? {} : protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  const said = (replies: readonly Reply[]) => thinks ? replies : replies.map(({ thinking: _none, ...reply }) => reply);
  let taking: (() => Promise<void>) | undefined;
  await bench(protocol, async (one) => {
    const ref = await contract(one), tools = [pager(() => ref)], take = () => one.runtime.resources.revoke(ref);
    let results = 0;
    await one.run("FIRST TASK", said([clause(0), clause(1), file("a"), file("b")]), { params, agent, tools }, (event, control) => {
      if (event.type !== "tool-result" || (results += 1) !== 3) return;
      if (when === "请求正要发出的那一刻") { taking = take; return; }
      control.pause();
      void take().then(() => { control.resume(); });
    });
    expect(one.bodies.map((body) => times(body, "CLAUSE-"))).toEqual([0, 1, 2, 0, 0]);
    expect(one.bodies.map((body) => times(body, GONE))).toEqual([0, 0, 0, 2, 2]);
    // The calls stand, and so does what the model wrote itself; what it thought with the text in sight does not.
    expect(last(one)).toMatch(/Clause 0 says lorem[^]*read-clause[^]*Clause 1 says lorem[^]*read-clause[^]*A line[^]*B line/);
    expect(last(one)).not.toMatch(/THOUGHT [01a]"/);
    expect(pendingTools(last(one))).toBe(false);
    const first = one.bodies.length - 1;
    await one.run("SECOND TASK", said([file("c")]), { params, agent, tools });
    // Steps whose reasoning is gone are told as data from then on, and the next Run words that once more.
    if (!thinks) opensTheSame(one, first);
    const second = one.bodies.length - 1;
    await one.restart();
    await one.run("THIRD TASK", [], { agent, tools });
    if (!thinks) opensTheSame(one, second);
    for (const body of one.bodies.slice(first)) expect([times(body, "CLAUSE-"), times(body, GONE)]).toEqual([0, 2]);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible", dispatch: { beforeModelDispatch: async () => { const now = taking; taking = undefined; await now?.(); } } });
});

it.each(PROTOCOLS)("没收回的照旧：下一轮一个字不差，重启以后也还在（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const ref = await contract(one), tools = [pager(() => ref)];
    await one.run("FIRST TASK", [clause(0), clause(1)].map(({ thinking: _none, ...reply }) => reply), { agent, tools });
    for (const between of [() => Promise.resolve(), one.restart]) {
      const at = one.bodies.length - 1;
      await between();
      await one.run("NEXT TASK", [], { agent, tools });
      opensTheSame(one, at);
      expect(times(one.bodies.at(-1), "CLAUSE-")).toBe(2);
    }
  });
});

it("一段太长、整份存了起来的，写在脚本里读的，收回以后一样没有；存起来的那份也翻不了了", async () => {
  await bench("openai-compatible", async (one) => {
    const ref = await contract(one), tools = [pager(() => ref, 400)], stored: string[] = [], pages: (string | undefined)[] = [];
    const page = (at: number): Reply => ({ get calls() { return [["read-resource", { resource: stored[at]! }]] as const; } });
    await one.run("FIRST TASK", [clause(0), { calls: [["run-script", { steps: [{ id: "one", call: "read-clause", args: { at: { literal: 1 } } }] }]] }, page(0), page(1), page(0), page(1)], { agent, tools }, (event, control) => {
      if (event.type !== "tool-result") return;
      if (event.name !== "read-resource") { stored.push(event.resourceRef!.id); return; }
      if (pages.push(event.errorCode) !== 2) return;
      control.pause();
      void one.runtime.resources.revoke(ref).then(() => { control.resume(); });
    });
    expect(pages).toEqual([undefined, undefined, "RESOURCE_NOT_PUBLISHED", "RESOURCE_NOT_PUBLISHED"]);
    expect(one.bodies.map((body) => /CLAUSE-/.test(JSON.stringify(body)))).toEqual([false, true, true, true, false, false, false]);
    await one.run("SECOND TASK", [], { agent, tools });
    expect(last(one)).not.toContain("CLAUSE-");
  });
});

/** Once the stored whole is gone, by a restart or past its retention, the words given of it stay. They still go when what they came from is taken back. */
it.each(["App 的工具读的一段", "SDK 自己读的长文件"] as const)("%s太长、存着的整份已经没了：之后才收回，当轮下一次请求、写好的摘要、下一轮都没有", async (which) => {
  const own = which === "App 的工具读的一段";
  for (const [how, compacts] of [["重启", false], ["重启", true], ["过了保存期", false]] as const) await bench("openai-compatible", async (one) => {
    const ref = await contract(one), tools = own ? [pager(() => ref, 400)] : [], words = own ? "CLAUSE-0" : "A line", compactor: ContextCompactor = () => Promise.resolve("A SUMMARY WITH IT IN SIGHT");
    let from: ExactRef<"resource"> | undefined = own ? ref : undefined, results = 0;
    const take = () => one.runtime.resources.revoke(from!), first = own ? clause(0) : file("a");
    const middle = (at: number) => (event: ModelEvent, control: AgentControl) => {
      if (event.type !== "tool-result") return;
      results += 1;
      if (event.resourceRef && results === 1) { from ??= event.resourceRef; if (how === "过了保存期") one.runtime.resources.expireAt(event.resourceRef, 1); }
      if (compacts && results === at - 1) control.compact();
      if (results !== at) return;
      control.pause();
      void take().then(() => { control.resume(); });
    };
    const has = () => one.bodies.map((body) => JSON.stringify(body).includes(words));
    if (how === "重启") {
      await one.run("FIRST TASK", [first], { agent, tools }, (event) => { if (event.type === "tool-result") from ??= event.resourceRef; });
      await one.restart();
      one.bodies.length = 0;
      await one.run("SECOND TASK", [file("b"), file("c"), file("d")], { agent, tools, compactor }, middle(2));
      expect(has()).toEqual([true, !compacts, false, false]);
      expect(one.bodies.map((body) => JSON.stringify(body).includes("A SUMMARY"))).toEqual([false, compacts, false, false]);
    } else {
      await one.run("FIRST TASK", [first, file("b"), file("c"), file("d")], { agent, tools, compactor }, middle(3));
      expect(has()).toEqual([false, true, true, false, false]);
    }
    one.bodies.length = 0;
    await one.run("THIRD TASK", [], { agent, tools, compactor });
    expect([has(), last(one).includes("A SUMMARY")]).toEqual([[false], false]);
  }, { lines: own ? 80 : 9_000 });
});

it("看着那几段写的摘要也不算数，接着做", async () => {
  await bench("openai-compatible", async (one) => {
    const ref = await contract(one), tools = [pager(() => ref)];
    const compactor: ContextCompactor = (request) => createSameModelCompactor({ sessions: () => one.runtime.sessions, target: () => ({ protocol: "openai-compatible", model: "m", ...one.at }) })(request);
    let results = 0;
    await one.run("FIRST TASK", [clause(0), clause(1), file("a"), { text: "SUMMARY: the contract ends in May" }, file("b")], { agent, tools, compactor }, (event, control) => {
      if (event.type === "tool-result" && (results += 1) === 3) control.compact();
    });
    expect(last(one)).toContain("SUMMARY: the contract ends in May");
    await one.runtime.resources.revoke(ref);
    await one.run("SECOND TASK", [file("c")], { agent, tools, compactor });
    expect(last(one)).not.toMatch(/CLAUSE-|ends in May/);
    expect(last(one)).toMatch(/FIRST TASK[^]*SECOND TASK[^]*C line/);
  });
});

it.each(PROTOCOLS)("写成了的那一步，读的资料收回以后，不说成没写成：当轮、下一轮、想过和没想过都一样（%s）", async (protocol) => {
  for (const thinks of [true, false]) await bench(protocol, async (one) => {
    const ref = await contract(one), params = !thinks ? {} : protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
    const wrote: DynamicTool = { registration: { ...pager(() => ref).registration, name: "file-clause", effectKind: "local_write", idempotent: false }, run: () => Promise.resolve({ text: `Filed ${CLAUSES[0]!}`, readFrom: [{ ref, as: "original" as const }] }) };
    const own = { params, agent: { toolNames: ["read", "file-clause"] }, tools: [wrote] }, said = ({ thinking, ...reply }: Reply): Reply => ({ ...reply, ...(thinks && { thinking }) });
    await one.run("FIRST TASK", [said({ thinking: "THOUGHT", calls: [["file-clause", { at: 0 }]] }), said(file("b"))], own, (event, control) => {
      // By the second result it has thought with the text in sight: those thoughts go, and the steps are told as data.
      if (event.type !== "tool-result" || event.name === "file-clause") return;
      control.pause();
      void one.runtime.resources.revoke(ref).then(() => { control.resume(); });
    });
    await one.run("SECOND TASK", [], own);
    for (const body of one.bodies.slice(2)) {
      expect([times(body.messages, GONE), times(body.messages, "CLAUSE-")]).toEqual([1, 0]);
      expect(JSON.stringify(body.messages)).not.toMatch(/failed|"is_error":true/);
    }
  }, { binds: protocol === "anthropic-compatible" });
});

it("分支出去的对话也认得：收回以后两边都没有；分支时写摘要的那次请求也不带", async () => {
  const given: string[] = [];
  await bench("openai-compatible", async (one) => {
    const ref = await contract(one), tools = [pager(() => ref)];
    await one.run("FIRST TASK", [clause(0), file("a")], { agent, tools });
    const before = await one.session.fork({ inheritance: "all" });
    await one.runtime.resources.revoke(ref);
    for (const session of [before.session, (await one.session.fork({ inheritance: "all", summarise: true })).session, one.session]) {
      await one.run("NEXT TASK", [], { agent, tools, session });
      expect([times(one.bodies.at(-1), "CLAUSE-"), times(one.bodies.at(-1), GONE)]).toEqual([0, 1]);
      expect(last(one)).toMatch(/Clause 0 says lorem[^]*A line/);
    }
    expect(given).toHaveLength(1);
    expect(given[0]).not.toContain("CLAUSE-");
    expect(given[0]).toContain(GONE);
  }, { slots: { "context-compaction": { implementation: "test", version: "1", impl: (input: object) => { given.push(JSON.stringify(input)); return Promise.resolve("A BRANCH"); } } } });
});

it("分支的摘要正要去写时、写好以后才收回的：这一次没有摘要，发出去的请求里也没有", async () => {
  for (const when of ["正要去写", "写好以后", "没收回"] as const) {
    let taking: (() => Promise<void>) | undefined;
    await bench("openai-compatible", async (one) => {
      const ref = await contract(one), tools = [pager(() => ref)], take = () => one.runtime.resources.revoke(ref);
      const compactor: ContextCompactor = async (request) => {
        if (when === "正要去写") taking = take;
        const written = await createSameModelCompactor({ sessions: () => one.runtime.sessions, target: () => ({ protocol: "openai-compatible", model: "m", ...one.at }) })(request);
        if (when === "写好以后") await take();
        return written;
      };
      summarises = compactor;
      await one.run("FIRST TASK", [clause(0), file("a")], { agent, tools });
      const from = one.bodies.length, { receipt } = await one.session.fork({ inheritance: "all", summarise: true });
      expect([one.bodies.length - from, receipt.summary]).toEqual(when === "正要去写" ? [0, undefined] : [1, when === "没收回" ? "All done." : undefined]);
    }, { dispatch: { beforeModelDispatch: async () => { const now = taking; taking = undefined; await now?.(); } }, slots: { "context-compaction": { implementation: "test", version: "1", impl: (input: Parameters<ContextCompactor>[0]) => summarises(input) } } });
  }
});
let summarises: ContextCompactor;

it("读着资料做完的写入，压缩后只留一行，不引读到的字，重启以后也一个字不差；收回以后还看得出做过；结果不明的照旧不明", async () => {
  await bench("openai-compatible", async (one) => {
    const ref = await contract(one), wrote: DynamicTool = { registration: { ...pager(() => ref).registration, name: "file-clause", effectKind: "local_write", idempotent: false },
      run: ({ args }) => Promise.resolve({ text: `Filed ${CLAUSES[Number(args.at)]!}`, readFrom: [{ ref, as: "original" as const }] }) };
    const filing = (at: number): Reply => ({ text: `Filing ${String(at)}.`, calls: [["file-clause", { at }]] }), tools = [wrote], own = { toolNames: ["read", "file-clause"] };
    const compactor: ContextCompactor = () => Promise.resolve("A SUMMARY OF NOTHING READ");
    let results = 0;
    await one.run("FIRST TASK", [filing(0), ..."abcdabcd"].map((next) => typeof next === "string" ? file(next) : next), { agent: own, tools, compactor }, (event, control) => {
      if (event.type === "tool-result" && (results += 1) === 7) control.compact();
    });
    const line = (body: unknown) => (body as { messages: { content: unknown }[] }).messages.map(({ content }) => JSON.stringify(content)).filter((words) => words.includes("tool-receipt") && words.includes("file-clause"));
    const before = line(one.bodies.at(-1));
    expect(before).toHaveLength(1);
    expect(before[0]).toMatch(/returned[^]*read from another source/);
    expect(before[0]).not.toContain("CLAUSE-");
    for (const between of [() => Promise.resolve(), one.restart]) {
      await between();
      await one.run("NEXT TASK", [], { agent: own, tools, compactor });
      expect(line(one.bodies.at(-1))).toEqual(before);
    }
    // Taken back while a Run stands on that line: the summary made from the result goes, the line does not.
    await one.run("ANOTHER TASK", [file("a")], { agent: own, tools, compactor }, (event, control) => {
      if (event.type !== "tool-result") return;
      control.pause();
      void one.runtime.resources.revoke(ref).then(() => { control.resume(); });
    });
    expect(JSON.stringify(one.bodies.at(-2))).toContain("A SUMMARY");
    expect(last(one)).not.toContain("A SUMMARY");
    expect(line(one.bodies.at(-1))).toEqual(before);
    // The next Run has no summary to stand on: the call itself is back, without what it read.
    await one.run("NEXT TASK", [], { agent: own, tools, compactor });
    expect([times(one.bodies.at(-1)!.messages, "file-clause"), times(one.bodies.at(-1), GONE), times(one.bodies.at(-1), "CLAUSE-")]).toEqual([1, 1, 0]);
    const kept = await contract(one);
    const seen = await one.run("LAST TASK", [filing(5)], { agent: own, tools: [{ ...wrote, run: () => Promise.resolve({ text: "MAYBE", readFrom: [{ ref: kept, as: "original" }], unknownOutcome: true }) }], compactor });
    expect(seen.find((event) => event.type === "tool-result")).toMatchObject({ unknownOutcome: true });
  });
});

it("readFrom 不给、给空的，和直接返回一段字一模一样；说了找不到的一份、写得不对的，就当已经收回，调用不失败", async () => {
  await bench("openai-compatible", async (one) => {
    const ref = await contract(one), answers: unknown[] = ["SAME WORDS", { text: "SAME WORDS" }, { text: "SAME WORDS", readFrom: [] }, { text: "SAME WORDS", readFrom: [{ ref, as: "original" }, { ref: { ...ref, id: "nobody-knows" }, as: "original" }] },
      // One not in a list counts as it is; what names no resource counts as one that is gone. None of them fails the call.
      { text: "SAME WORDS", readFrom: { ref, as: "original" } }, { text: "SAME WORDS", readFrom: null }, { text: "SAME WORDS", readFrom: [null] }, { text: "SAME WORDS", readFrom: [{ ref: { id: 7 } }] }, { text: "SAME WORDS", readFrom: "contract" },
      // A picture has no words to take out again: it does not go with them.
      { text: "SAME WORDS", readFrom: [{ ref, as: "original" }], image: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") }];
    const tools: DynamicTool[] = [{ ...pager(() => ref), run: () => Promise.resolve(answers.shift() as string) }];
    const seen = await one.run("FIRST TASK", Array.from({ length: 10 }, () => clause(0)).map(({ calls }) => ({ calls })) as Reply[], { agent, tools });
    const rows = seen.flatMap((event) => { if (event.type !== "tool-result") return []; const { callId: _id, ...row } = event; return [row]; });
    expect(rows[1]).toEqual(rows[0]);
    expect(rows[2]).toEqual(rows[0]);
    expect([times(one.bodies.at(-1), "SAME WORDS"), times(one.bodies.at(-1), GONE)]).toEqual([6, 4]);
    expect(rows.some((row) => "imageRef" in row)).toBe(false);
    expect(last(one)).not.toContain("image");
    expect(rows.every((row) => row.outcome === "returned")).toBe(true);
  });
});
