import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createLocalMemoryAuthority, type AgentControl, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { bench, opensTheSame, type Bench, type Reply } from "./support/scripted-provider.js";
import { pendingTools } from "./support/history-rows.js";

vi.setConfig({ testTimeout: 30_000 });

/**
 * 有的 Claude 模型给每段思考签名时连它前面的一切一起签：系统提示、工具、每一条消息。前面换过一个字还带着它，就是一次 400。
 * 这里的服务照文档核：前面对不上的、中间缺了一段的，一律拒收。会话因此只往后加；真换过的地方，后面想过的不再带。
 */
const params = { thinking: "adaptive" } as const;
const reading = (name: string, thinking = `THOUGHT ${name}`): Reply => ({ thinking, text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] });
const said = (thinking: string, text = "Done."): Reply => ({ thinking: `THOUGHT ${thinking}`, text });
/** The thoughts one request carries, in order. */
const thoughts = (one: Bench, at = -1): string[] => (JSON.stringify(one.bodies.at(at)).match(/"thinking":"THOUGHT [^"]+"/g) ?? []).map((words) => words.slice(20, -1));
const run = (one: Bench, words: string, replies: readonly Reply[], extra: Parameters<Bench["run"]>[2] = {}, during?: (event: ModelEvent, control: AgentControl) => void) =>
  one.run(words, replies, { params, ...extra }, during);
const system = (text: string) => ({ start: { messages: [{ role: "system" as const, text: "Keep it short." }, { role: "system" as const, zone: "dynamic" as const, text }, { role: "user" as const, text: "GO ON" }] } });

it("什么都没换：想过的一段不少，一次也没有被拒", async () => {
  await bench("anthropic-compatible", async (one) => {
    await run(one, "FIRST TASK", [reading("a"), said("one")]);
    const last = one.bodies.length - 1;
    await run(one, "SECOND TASK", [reading("b"), said("two")]);
    opensTheSame(one, last);
    await run(one, "THIRD TASK", [said("three")]);
    expect(thoughts(one)).toEqual(["a", "one", "b", "two"]);
    expect(one.refused).toEqual([]);
  }, { binds: true });
});

/** What one Run can have in front of its steps that the next one has not. `first` and `later` are the two ways of starting. */
const MOVED: Record<string, { readonly later: Parameters<Bench["run"]>[2]; readonly first: Parameters<Bench["run"]>[2] | ((one: Bench) => Promise<Parameters<Bench["run"]>[2]>) }> = {
  "系统提示": { first: system("The ticket is open."), later: system("The ticket is closed.") },
  "工具": { first: {}, later: { agent: { toolNames: ["read", "write"] } } },
  "只给一跑看的资料": { later: {}, first: async (one) => {
    const stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: 5, label: "board" });
    stage.write(new TextEncoder().encode("BOARD"));
    return { agent: { mount: { textResources: [{ ref: stage.publish().ref, as: "original" }] } } };
  } },
  "只给一跑看的记忆": { later: { agent: { memory: { consumer: "agent", currentScene: "general", pinned: [] } } }, first: async (one) => {
    const { ref } = await one.runtime.memory.write({ scope: "app", owner: "same-writing.example", text: "Prefers amber.", origin: "settings" });
    return { agent: { memory: { consumer: "agent", currentScene: "general", readMode: "explicit", pinned: [ref] } } };
  } },
};
it.each(Object.keys(MOVED))("下一跑前面换了%s：换过的地方后面想过的不带，步骤照旧；换过之后想的接着带", async (what) => {
  const { first, later } = MOVED[what]!;
  await bench("anthropic-compatible", async (one) => {
    await run(one, "FIRST TASK", [reading("a"), said("one")], typeof first === "function" ? await first(one) : first);
    await run(one, "SECOND TASK", [reading("b"), said("two")], later);
    const at = one.bodies.length - 1;
    expect(thoughts(one)).toEqual(["b"]);
    // The step itself is still a call with its result.
    expect(JSON.stringify(one.bodies[at])).not.toContain("[historical tool-result");
    expect(pendingTools(JSON.stringify(one.bodies[at]))).toBe(false);
    await run(one, "THIRD TASK", [said("three")], later);
    opensTheSame(one, at);
    expect(thoughts(one)).toEqual(["b", "two"]);
    expect(one.refused).toEqual([]);
  }, { binds: true, memoryAuthority: createLocalMemoryAuthority() });
});

it("过了零点，系统提示里的日期换了：昨天想过的不带，今天的接着带", async () => {
  const node = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "midnight-")) });
  let ahead = 0;
  const host = Object.create(node, { readClock: { value: async () => { const now = await node.readClock(); return { ...now, wallTimeMs: now.wallTimeMs + ahead }; } } }) as typeof node;
  await bench("anthropic-compatible", async (one) => {
    await run(one, "FIRST TASK", [reading("a"), said("one")]);
    const yesterday = JSON.stringify(one.bodies.at(-1)!.system);
    ahead = 24 * 60 * 60 * 1000;
    await run(one, "SECOND TASK", [reading("b"), said("two")]);
    expect(JSON.stringify(one.bodies.at(-1)!.system)).not.toBe(yesterday);
    expect(thoughts(one)).toEqual(["b"]);
    await run(one, "THIRD TASK", [said("three")]);
    expect(thoughts(one)).toEqual(["b", "two"]);
    expect(one.refused).toEqual([]);
  }, { binds: true, host });
});

it("一跑里被打回、被截断、人插话：说过的话都留在原处，想过的一段不少，下一跑也一样", async () => {
  let checks = 0;
  await bench("anthropic-compatible", async (one) => {
    await one.session.setObjective({ description: "Finish", conditions: [{ kind: "verifier", verifierId: "done" }] });
    let steered = false;
    await run(one, "FIRST TASK", [reading("a"), said("early", "Too early."), {}, reading("b"), reading("c"), said("end")], {}, (event, control) => {
      if (event.type !== "tool-result" || steered) return;
      steered = true;
      void control.steer({ text: "MIND THE NAMES" });
    });
    expect(thoughts(one)).toEqual(["a", "early", "b", "c"]);
    const last = one.bodies.length - 1;
    await run(one, "SECOND TASK", [said("two")]);
    opensTheSame(one, last);
    expect(thoughts(one)).toEqual(["a", "early", "b", "c", "end"]);
    expect(one.refused).toEqual([]);
  }, { binds: true, objectiveVerifiers: { done: () => ({ status: ++checks === 1 ? "continue" : "met" }) } });
});

it("旧结果缩短、整理过历史：从那里往后想过的不带，长的一跑照样做完", async () => {
  await bench("anthropic-compatible", async (one) => {
    const long = [..."abcdabcdabcdab"].map((name, at) => reading(name, `THOUGHT ${String(at)}`));
    await run(one, "FIRST TASK", [...long, said("end")]);
    expect(JSON.stringify(one.bodies.at(-1))).toContain("observation compacted");
    // The first stands in front of everything that was shortened. Of the others, those thought since the last time.
    expect(thoughts(one)).toEqual(["0", "12", "13"]);
    const last = one.bodies.length - 1;
    let results = 0;
    const seen = await run(one, "SECOND TASK", [reading("a", "THOUGHT more"), reading("b", "THOUGHT after"), said("two")], { compactor: () => Promise.resolve("so far so good") },
      (event, control) => { if (event.type === "tool-result" && ++results === 1) control.compact(); });
    opensTheSame(one, last);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    // The summary is new in front of everything that stayed: only what was thought behind it goes on.
    expect(thoughts(one)).toEqual(["after"]);
    expect(one.refused).toEqual([]);
  }, { binds: true, lines: 400 });
});

it("只给签名、不给字的思考：原样送回，一跑之内和下一跑都是；前面换过、对方不收，和有字的一样；没有签名的不送", async () => {
  const sealed = (name: string): Reply => ({ ...reading(name, "") });
  /** The signatures one request carries, in order: with no words in it, that is all there is to a thought. */
  const signed = (one: Bench, at = -1) => one.bodies.at(at)!.messages.flatMap((message) => message.role === "assistant" ? message.content as { type: string; thinking?: string; signature?: string }[] : [])
    .filter((block) => block.type === "thinking").map(({ thinking, signature }) => { expect(thinking).toBe(""); return signature; });
  await bench("anthropic-compatible", async (one) => {
    await run(one, "FIRST TASK", [sealed("a"), sealed("b"), { thinking: "", text: "Done." }]);
    expect(signed(one)).toHaveLength(2);
    const last = one.bodies.length - 1, before = signed(one);
    await run(one, "SECOND TASK", [sealed("c"), { thinking: "", text: "Done." }]);
    opensTheSame(one, last);
    expect(signed(one)).toHaveLength(4);
    expect(signed(one).slice(0, 2)).toEqual(before);
    // Other system text in front: what was signed behind the old one stays out, what comes after it is carried on.
    await run(one, "THIRD TASK", [sealed("d"), { thinking: "", text: "Done." }], system("The ticket is closed."));
    expect(signed(one)).toHaveLength(1);
    expect(one.refused).toEqual([]);
    const from = one.bodies.length;
    await run(one, "FOURTH TASK", [{ status: 400 }, { text: "Fine." }], system("The ticket is closed."));
    expect(one.bodies.slice(from).map((_body, at) => signed(one, from + at).length)).toEqual([2, 0]);
    await run(one, "FIFTH TASK", [{ ...sealed("a"), unsigned: true }, { text: "Fine." }]);
    expect(signed(one)).toEqual([]);
    expect(JSON.stringify(one.bodies.at(-1)!.messages)).not.toContain('"type":"thinking"');
    expect(one.refused).toEqual([]);
  }, { binds: true });
});

it("对方还是不收：想过的全部拿掉重写一份再发，每次请求只这样一回；不是因为思考的 400 照旧失败", async () => {
  await bench("anthropic-compatible", async (one) => {
    await run(one, "FIRST TASK", [reading("a"), said("one")]);
    const from = one.bodies.length;
    await run(one, "SECOND TASK", [{ status: 400 }, reading("b"), said("two")]);
    expect(one.bodies.slice(from).map((_body, at) => thoughts(one, from + at))).toEqual([["a", "one"], [], ["b"]]);
    const seen = await run(one, "THIRD TASK", [{ status: 400 }, { status: 400 }, said("three")], { ends: "failed" });
    expect(seen.at(-1)).toMatchObject({ type: "failed", error: { code: "MODEL_HTTP_ERROR", status: 400 } });
    expect(one.bodies).toHaveLength(from + 5);
    const bare = one.bodies.length;
    await run(one, "FOURTH TASK", [{ status: 400 }], { ends: "failed" });
    expect(one.bodies).toHaveLength(bare + 1);
  }, { binds: true });
});
