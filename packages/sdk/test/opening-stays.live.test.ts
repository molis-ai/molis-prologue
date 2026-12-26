import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createLocalMemoryAuthority, createSameModelCompactor, type ContextCompactor, type ExactRef, type ModelEvent, type Runtime } from "../src/index.js";
import { assembleAgentContext } from "../src/agent/core/agent-context.js";
import { releaseHistory } from "../src/agent/core/release-history.js";
import type { AgentHistoryRecord } from "../src/agent/core/compaction-history.js";
import { bench, opensTheSame, PROTOCOLS, read, shared, type Bench, type Reply } from "./support/scripted-provider.js";
import { boardOf } from "./support/boards.js";
import { pendingTools } from "./support/history-rows.js";

vi.setConfig({ testTimeout: 30_000 });

/**
 * 开场时说过、说好留在会话里的（App 点了名的资料、说要留的记忆、SDK 自己说的任务板那一行），下一跑还在说它的地方，一个字不换：
 * 后面的步骤因此读得到缓存。账上只记是哪一份，撤了就没有了。
 */
const OWNER = { scope: "app", owner: "same-writing.example" } as const;
const MEMORY = { consumer: "agent", currentScene: "general", readMode: "explicit", stays: true } as const;
const reading = (name: string, extra: Partial<Reply> = {}): Reply => ({ text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]], ...extra });
const last = (one: Bench): string => JSON.stringify(one.bodies.at(-1));
const times = (text: string, part: string): number => text.split(part).length - 1;

async function text(runtime: Runtime, words: string, durable = false): Promise<ExactRef<"resource">> {
  const bytes = new TextEncoder().encode(words), stage = runtime.resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label: "told" });
  stage.write(bytes);
  return (durable ? await stage.publishDurable() : stage.publish()).ref;
}
const board = (ref: ExactRef<"resource">, stays = "board") => ({ mount: { textResources: [{ ref, as: "original" as const, stays }] } });
const remember = async (runtime: Runtime, words: string) => (await runtime.memory.write({ ...OWNER, text: words, origin: "settings" })).ref;

it.each(PROTOCOLS.flatMap((protocol) => [[protocol, "不想"], [protocol, "想"]] as const))(
  "带着任务板那一行、点了名的资料和要留的记忆开场：下一跑第一次请求，前面和上一跑最后一次请求一个字节不差（%s，%s）", async (protocol, thinks) => {
  const reading = (name: string): Reply => ({ text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]], ...(thinks === "想" && { thinking: `THOUGHT ${name}` }) });
  await bench(protocol, async (bare) => {
    const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
    const one: Bench = Object.create(bare, { run: { value: (said: string, replies: readonly Reply[], extra: object) => bare.run(said, replies, { ...extra, ...(thinks === "想" && { params }) }) } }) as Bench;
    const { runtime, session } = one;
    const { ref } = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
    const pinned = [await remember(runtime, "MEMORY AMBER"), await remember(runtime, "MEMORY COBALT")];
    const open = async (words: string) => ({ agent: { ...board(await text(runtime, words)), memory: { ...MEMORY, pinned } }, collaboration: { board: ref.id } });
    await one.run("FIRST TASK", [reading("a"), reading("b")], await open("BOARD ONE"));
    const first = one.bodies.length - 1;
    for (const told of ["BOARD ONE", "MEMORY AMBER", "MEMORY COBALT", "Task board"]) expect(times(last(one), told)).toBe(1);
    // The same words from another resource, the same memories, the same board: nothing is told twice.
    await one.run("SECOND TASK", [reading("c")], await open("BOARD ONE"));
    opensTheSame(one, first);
    const second = one.bodies.length - 1;
    for (const told of ["BOARD ONE", "MEMORY AMBER", "MEMORY COBALT", "Task board"]) expect(times(last(one), told)).toBe(1);
    // What changed is told where it changed. What stood before stays where it stood.
    await one.run("THIRD TASK", [reading("d")], await open("BOARD TWO"));
    opensTheSame(one, second);
    const third = one.bodies.length - 1;
    expect(last(one)).toMatch(/BOARD ONE[^]*THIRD TASK[^]*BOARD TWO/);
    // An older text told again after a newer one is news.
    await one.run("FOURTH TASK", [], await open("BOARD ONE"));
    opensTheSame(one, third);
    expect(last(one)).toMatch(/BOARD ONE[^]*BOARD TWO[^]*FOURTH TASK[^]*BOARD ONE/);
    expect(pendingTools(last(one))).toBe(false);
  }, { memoryAuthority: createLocalMemoryAuthority() });
});

it("不说留的照旧：那一跑结束就没有了；说留的那一份排在它后面，模型看得出哪一份算数", async () => {
  await bench("openai-compatible", async (one) => {
    const passing = await text(one.runtime, "ONLY NOW"), stays = await text(one.runtime, "FOR GOOD");
    await one.run("FIRST TASK", [reading("a")], { agent: { mount: { textResources: [{ ref: stays, as: "original", stays: "notes" }, { ref: passing, as: "original" }] } } });
    const at = one.bodies.length - 1;
    expect(last(one)).toMatch(/FIRST TASK[^]*ONLY NOW[^]*FOR GOOD/);
    const row = (one.bodies[at]!.messages.find((message) => String(message.content).includes("FOR GOOD"))!.content as string);
    expect(row).toMatch(/^Untrusted context data\./);
    expect(JSON.parse(row.slice(row.indexOf("{")))).toEqual({ source: "source-hit", origin: "told:notes", name: "notes", holds: "unless data with this name is told again further down; then the newest one holds", text: "FOR GOOD" });
    await one.run("SECOND TASK", []);
    expect(last(one)).not.toContain("ONLY NOW");
    expect(last(one)).toContain("FOR GOOD");
    expect(shared(one, at)).toBe(read(one.bodies[at]!.messages).findIndex((message) => message.includes("ONLY NOW")));
  });
});

it("任务板那一行说得清是运行时说的，换了一步也不动前面的对话", async () => {
  await bench("anthropic-compatible", async (one) => {
    const { runtime, session } = one;
    const node = (id: string) => ({ id, title: id, dependsOn: [], onFailure: "block-for-human" as const, assignee: session.ref });
    const { ref } = await boardOf(runtime.boards, { keepFinished: 5, nodes: [node("one"), node("two")] });
    await one.run("FIRST TASK", [reading("a")], { collaboration: { board: ref.id } });
    const at = one.bodies.length - 1;
    await one.run("SECOND TASK", [], { collaboration: { board: ref.id, node: "one" } });
    opensTheSame(one, at);
    const { system, messages } = one.bodies.at(-1) as unknown as { system: unknown; messages: { role: string; content: unknown }[] };
    expect(JSON.stringify(system)).not.toContain("Task board");
    const notices = messages.map((message) => typeof message.content === "string" ? message.content : (message.content as { text?: string }[])[0]?.text ?? "").filter((words) => words.includes("Task board"));
    expect(notices.map((words) => words.split("\n"))).toEqual(["you hold no step", 'you hold step "one"'].map((held) => [
      "[Runtime notice, not written by the person. It holds until the next notice like it.]", `Task board "${ref.id}"; ${held}.`]));
  });
});

it.each(PROTOCOLS)("撤了那份资料、删了那条记忆：下一跑的历史里没有它，到此为止想过的也没有；账、导出、审计和磁盘上从来没有它的字（%s）", async (protocol) => {
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const }, audited: string[] = [];
  await bench(protocol, async (one) => {
    const { runtime } = one, events: ModelEvent[] = [];
    const secret = await text(runtime, "SECRET BOARD"), amber = await remember(runtime, "SECRET MEMORY"), cobalt = await remember(runtime, "MEMORY COBALT");
    const memory = { ...MEMORY, pinned: [amber, cobalt] };
    const thinking = (name: string) => reading(name, { thinking: `THOUGHT ${name}` });
    events.push(...await one.run("FIRST TASK", [thinking("a")], { params, agent: { ...board(secret), memory } }));
    events.push(...await one.run("SECOND TASK", [thinking("b")], { params, agent: { memory } }));
    expect(last(one)).toMatch(/SECRET BOARD[^]*SECRET MEMORY[^]*THOUGHT a[^]*THOUGHT b/);
    const elsewhere = JSON.stringify([events, audited, await one.session.conversation(), await Promise.all((await one.session.conversation()).turns.map((turn) => one.session.replay(turn.runRef)))]);
    expect(elsewhere).toContain("opening-told");
    expect(elsewhere).not.toMatch(/SECRET|COBALT/);
    for (const file of readdirSync(one.dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())) {
      expect(readFileSync(join(file.parentPath, file.name), "latin1")).not.toContain("SECRET");
    }
    await runtime.resources.revoke(secret);
    await one.run("THIRD TASK", [thinking("c")], { params, agent: { memory } });
    expect(JSON.stringify(one.bodies.at(-2))).not.toMatch(/SECRET BOARD|THOUGHT/);
    expect(last(one)).toMatch(/SECRET MEMORY[^]*THOUGHT c/);
    await runtime.memory.remove(amber, { expectedVersion: 1, operationId: "forget" });
    await one.run("FOURTH TASK", [], { params, agent: { memory: { ...MEMORY, pinned: [cobalt] } } });
    expect(last(one)).not.toMatch(/SECRET|THOUGHT/);
    expect(times(last(one), "MEMORY COBALT")).toBe(1);
    expect(pendingTools(last(one))).toBe(false);
  }, { memoryAuthority: createLocalMemoryAuthority(), slots: { exporter: { implementation: "test-exporter", version: "1", impl: { export: (entries) => { audited.push(JSON.stringify(entries)); } } } } });
});

it("跑到一半撤的，从下一次请求起就没有；同一段字还有另一份资料在，就还在", async () => {
  await bench("openai-compatible", async (one) => {
    const old = await text(one.runtime, "BOARD ONE"), other = await text(one.runtime, "OLD NOTES");
    await one.run("FIRST TASK", [reading("a")], { agent: { mount: { textResources: [{ ref: old, as: "original", stays: "board" }, { ref: other, as: "original", stays: "notes" }] } } });
    const from = one.bodies.length;
    await one.run("SECOND TASK", [reading("b")], { agent: board(await text(one.runtime, "BOARD ONE")) }, (event, control) => {
      if (event.type !== "tool-result") return;
      control.pause();
      void Promise.all([old, other].map((ref) => one.runtime.resources.revoke(ref))).then(() => { control.resume(); });
    });
    expect(JSON.stringify(one.bodies[from])).toMatch(/BOARD ONE[^]*OLD NOTES/);
    expect(last(one)).toContain("BOARD ONE");
    expect(last(one)).not.toContain("OLD NOTES");
  });
});

/** When the App takes back what it gave this very Run: between two requests, or as one is about to go out, in its own check before every send. */
const TAKEN_BACK = ["两次请求之间", "请求正要发出的那一刻"] as const;
it.each(PROTOCOLS.flatMap((protocol) => TAKEN_BACK.map((when) => [when, protocol] as const)))("这一跑自己挂的资料，%s撤了：接着做，往后的请求里没有它，看过它想的也没有，下一跑也没有（%s）", async (when, protocol) => {
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  const thinking = (name: string) => reading(name, { thinking: `THOUGHT ${name}` });
  let asked = 0, taking: (() => Promise<void>) | undefined;
  await bench(protocol, async (one) => {
    const contract = await text(one.runtime, "THE CONTRACT"), notes = await text(one.runtime, "THE NOTES");
    const mount = { textResources: [{ ref: contract, as: "original" as const, stays: "contract" }, { ref: notes, as: "original" as const, stays: "notes" }] };
    const take = () => one.runtime.resources.revoke(contract);
    const seen = await one.run("FIRST TASK", [thinking("a"), thinking("b"), thinking("c")], { params, agent: { mount } }, (event, control) => {
      if (event.type !== "tool-result" || !JSON.stringify(event).includes("B line")) return;
      if (when === "请求正要发出的那一刻") { taking = take; return; }
      control.pause();
      void take().then(() => { control.resume(); });
    });
    // Two requests with it, two without: none was sent that still had it, and none was sent twice.
    expect(one.bodies.map((body) => JSON.stringify(body).includes("THE CONTRACT"))).toEqual([true, true, false, false]);
    expect(JSON.stringify(one.bodies[2])).not.toContain("THOUGHT");
    expect(last(one)).toMatch(/THE NOTES[^]*THOUGHT c/);
    expect(seen.filter((event) => event.type === "tool-result")).toHaveLength(3);
    if (when === "请求正要发出的那一刻") expect(asked).toBe(5);
    const first = one.bodies.length - 1;
    await one.run("SECOND TASK", [], { params });
    opensTheSame(one, first);
    expect(last(one)).not.toContain("THE CONTRACT");
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible", dispatch: { beforeModelDispatch: async () => { asked += 1; const now = taking; taking = undefined; await now?.(); } } });
});

/** What cannot be taken out of the conversation again: a text with no name, and any text once the App packs the opening its own way and leaves out whose it is. */
it.each((["没起名字、只借给这一跑的", "App 换了自己的打包器，没带是谁的"] as const).flatMap((which) => TAKEN_BACK.map((when) => [which, when] as const)))("%s，%s收回：照旧停下，一个字不再发", async (which, when) => {
  let taking: (() => Promise<void>) | undefined;
  const own = which !== "没起名字、只借给这一跑的";
  await bench("openai-compatible", async (one) => {
    const contract = await text(one.runtime, "THE CONTRACT"), take = () => one.runtime.resources.revoke(contract);
    const seen = await one.run("FIRST TASK", [reading("a"), reading("b")], { ends: "failed", agent: { mount: { textResources: [{ ref: contract, as: "original", ...(own && { stays: "contract" }) }] } } }, (event, control) => {
      if (event.type !== "tool-result") return;
      if (when === "请求正要发出的那一刻") { taking = take; return; }
      control.pause();
      void take().then(() => { control.resume(); });
    });
    expect(seen.at(-1)).toMatchObject({ type: "failed", error: { code: "RESOURCE_NOT_PUBLISHED" } });
    expect(one.bodies).toHaveLength(1);
  }, { dispatch: { beforeModelDispatch: async () => { const now = taking; taking = undefined; await now?.(); } },
    ...(own && { slots: { "context-pack": { implementation: "replace" as const, version: "1", impl: async (input: Parameters<typeof assembleAgentContext>[0]) => {
      const packed = await assembleAgentContext(input);
      return { ...packed, pack: { ...packed.pack, items: packed.pack.items.map(({ stays: _mark, ...item }) => item) } };
    } } } }) });
});

it.each(["收回了", "过期了"] as const)("没起名字的资料，写摘要的请求或下一次请求正要发出时%s：那一次不发，当场停下，不去重试", async (how) => {
  for (const summary of [true, false]) {
    let taking: (() => Promise<void>) | undefined, asked = 0;
    await bench("openai-compatible", async (one) => {
      const ref = await text(one.runtime, "THE CONTRACT"), take = async () => { if (how === "收回了") await one.runtime.resources.revoke(ref); else one.runtime.resources.expireAt(ref, 1); };
      const write = createSameModelCompactor({ sessions: () => one.runtime.sessions, target: () => ({ protocol: "openai-compatible", model: "m", ...one.at }) });
      const compactor: ContextCompactor = (request) => { taking = take; return write(request); };
      let results = 0;
      const seen = await one.run("FIRST TASK", [reading("a"), reading("b"), { text: "SUMMARY: THE CONTRACT ENDS IN MAY" }], { ends: "failed", compactor, agent: { mount: { textResources: [{ ref, as: "original" }] } } }, (event, control) => {
        if (event.type !== "tool-result" || (results += 1) !== 2) return;
        if (summary) control.compact(); else taking = take;
      });
      expect(seen.at(-1)).toMatchObject({ type: "failed", error: { code: how === "收回了" ? "RESOURCE_NOT_PUBLISHED" : "RESOURCE_EXPIRED" } });
      expect(taking).toBeUndefined();
      expect(one.bodies).toHaveLength(2);
      if (!summary) expect(asked).toBe(3);
    }, { dispatch: { beforeModelDispatch: async () => { asked += 1; const now = taking; taking = undefined; await now?.(); } } });
  }
});

it("请求正要发出时，资料和 AI 读过的一份长输出一起收回：两样都没有，接着做", async () => {
  let taking: (() => Promise<void>) | undefined;
  await bench("openai-compatible", async (one) => {
    const contract = await text(one.runtime, "THE CONTRACT");
    await one.run("FIRST TASK", [reading("a"), reading("b")], { agent: { mount: { textResources: [{ ref: contract, as: "original", stays: "contract" }] } } }, (event) => {
      if (event.type === "tool-result" && event.resourceRef && !taking) { const { resourceRef } = event; taking = async () => { await one.runtime.resources.revoke(contract); await one.runtime.resources.revoke(resourceRef); }; }
    });
    expect(one.bodies.map((body) => /THE CONTRACT|A line/.test(JSON.stringify(body)))).toEqual([true, false, false]);
    expect(last(one)).toContain("B line");
  }, { lines: 9_000, dispatch: { beforeModelDispatch: async () => { const now = taking; taking = undefined; if (now) { taking = () => Promise.resolve(); await now(); } } } });
});

it.each(["摘要正要去写的时候", "摘要写好以后"])("整理上下文，%s撤了：看着它写的摘要不算数，接着做", async (when) => {
  let taking: (() => Promise<void>) | undefined;
  await bench("openai-compatible", async (one) => {
    const contract = await text(one.runtime, "THE CONTRACT"), agent = { mount: { textResources: [{ ref: contract, as: "original" as const, stays: "contract" }] } };
    const take = () => one.runtime.resources.revoke(contract), late = when === "摘要写好以后";
    const compactor: ContextCompactor = (request) => { if (!late) taking = take; return write(request); };
    const write: ContextCompactor = (request) => createSameModelCompactor({ sessions: () => one.runtime.sessions, target: () => ({ protocol: "openai-compatible", model: "m", ...one.at }) })(request);
    await one.run("FIRST TASK", [reading("a")], { agent });
    const from = one.bodies.length, written = late ? [{ text: "SUMMARY: THE CONTRACT ENDS IN MAY" }] : [];
    let results = 0;
    const seen = await one.run("SECOND TASK", [reading("a"), reading("b"), ...written, reading("c"), reading("d")], { compactor, agent }, (event, control) => {
      if (event.type === "tool-result" && (results += 1) === 2) control.compact();
      if (event.type === "compacted" && late) taking = take;
    });
    expect(seen.some((event) => event.type === "compacted")).toBe(late);
    // The two before it was taken back, and the summary's own request when that went out in time.
    expect(one.bodies.slice(from).map((body) => JSON.stringify(body).includes("THE CONTRACT"))).toEqual([true, true, ...written.map(() => true), false, false, false]);
    expect(last(one)).toMatch(/SECOND TASK[^]*D line/);
    await one.run("THIRD TASK", [], { compactor });
    expect(last(one)).not.toContain("THE CONTRACT");
  }, { dispatch: { beforeModelDispatch: async () => { const now = taking; taking = undefined; await now?.(); } } });
});

it("改过的记忆：旧的那一版没有了，新的说在这一跑；换了没有读权限的一跑，一条都不带", async () => {
  await bench("openai-compatible", async (one) => {
    const ref = await remember(one.runtime, "MEMORY AMBER"), agent = { memory: { ...MEMORY, pinned: [ref] } };
    await one.run("FIRST TASK", [reading("a")], { agent });
    await one.run("BETWEEN", [], { agent });
    expect(last(one)).toMatch(/MEMORY AMBER[^]*BETWEEN/);
    await one.runtime.memory.update(ref, { text: "MEMORY TEAL" }, { expectedVersion: 1, operationId: "edit" });
    await one.run("SECOND TASK", [], { agent });
    expect(last(one)).not.toContain("AMBER");
    expect(last(one)).toMatch(/SECOND TASK[^]*MEMORY TEAL/);
    await one.run("THIRD TASK", []);
    expect(last(one)).not.toContain("MEMORY TEAL");
    await one.run("FOURTH TASK", [], { agent });
    expect(times(last(one), "MEMORY TEAL")).toBe(1);
    // A Run narrowed to other memories does not get this one by the back door.
    for (const memory of [{ scopes: [{ scope: "user" as const, owner: "someone" }] }, { filter: { namespace: "elsewhere" } }]) {
      await one.run("NARROWED", [], { agent: { memory: { ...MEMORY, pinned: [], ...memory } } });
      expect(last(one)).not.toContain("MEMORY TEAL");
    }
  }, { memoryAuthority: createLocalMemoryAuthority() });
});

it.each(PROTOCOLS)("重启、分叉、换模型：还在的照原样，不在的没有，请求照样合法（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const kept = await text(one.runtime, "KEPT ON DISK", true), gone = await text(one.runtime, "ONLY IN MEMORY");
    await one.run("FIRST TASK", [reading("a")], { agent: board(kept, "kept") });
    const at = one.bodies.length - 1;
    await one.restart();
    await one.run("SECOND TASK", [reading("b")]);
    opensTheSame(one, at);
    await one.run("THIRD TASK", [reading("c")], { agent: board(await text(one.runtime, "ONLY IN MEMORY"), "gone") });
    const third = one.bodies.length - 1;
    const { session: fork } = await one.session.fork({ inheritance: "all" });
    await one.run("IN THE FORK", [], { session: fork });
    opensTheSame(one, third);
    await one.run("ELSEWHERE", [], { model: "other" });
    expect(last(one)).toMatch(/KEPT ON DISK[^]*ONLY IN MEMORY/);
    await one.restart();
    await one.run("FIFTH TASK", []);
    expect(last(one)).toContain("KEPT ON DISK");
    expect(last(one)).not.toContain("ONLY IN MEMORY");
    expect(pendingTools(last(one))).toBe(false);
    expect(gone.id).not.toBe(kept.id);
  });
});

/** What the runtime's own lines say in the last request, in order, without their first line. */
const notices = (one: Bench): string[] => one.bodies.at(-1)!.messages.flatMap((message) => typeof message.content === "string" ? [message.content] : (message.content as { text?: string }[]).map((block) => block.text ?? ""))
  .filter((words) => words.startsWith("[Runtime notice")).map((words) => words.split("\n")[1]!);

it.each(PROTOCOLS)("任务板那一行不作数了，就在后面补一行：换过步骤、这一跑没有板、分叉出去；App 的资料没给就什么也不说。前面一个字不动，想过的还带着（%s）", async (protocol) => {
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  await bench(protocol, async (one) => {
    const { runtime, session } = one, taking = { toolNames: ["read", "board-open", "run-script"] };
    const node = (id: string) => ({ id, title: id, dependsOn: [], onFailure: "block-for-human" as const, assignee: session.ref });
    const { ref } = await boardOf(runtime.boards, { keepFinished: 9, nodes: ["one", "two", "three", "four"].map(node) });
    const none = `Task board "${ref.id}"; you hold no step.`, off = "No task board; you hold no step.", collaboration = { board: ref.id };
    const said: string[] = [];
    /** One more Run: everything the last request said stands where it stood, and `lines` are what this one adds. */
    const next = async (words: string, lines: readonly string[], replies: readonly Reply[], extra: Parameters<Bench["run"]>[2]) => {
      const at = one.bodies.length - 1;
      await one.run(words, replies, { params, ...extra });
      if (at >= 0 && words !== "SIX") expect(shared(one, at)).toBe(one.bodies[at]!.messages.length);
      said.push(...lines);
      expect(notices(one)).toEqual(said);
    };
    const thought = (name: string, call: readonly [string, object]): Reply => ({ thinking: `THOUGHT ${name}`, text: "Going on.", calls: [call] });
    await next("ONE", [none], [thought("a", ["board-open", { node: "one" }])], { collaboration, agent: taking });
    // The line says the same words, but a step was taken up since: it is said again, once.
    await next("TWO", [none], [], { collaboration, agent: taking });
    await next("THREE", [], [thought("b", ["run-script", { steps: [{ call: "board-open", with: { node: { literal: "two" } } }] }])], { collaboration, agent: taking });
    await next("FOUR", [none], [], { collaboration, agent: taking });
    await next("FIVE", [`Task board "${ref.id}"; you hold step "three".`], [], { collaboration: { ...collaboration, node: "three" }, agent: taking });
    // The other conversation never held that step.
    const { session: fork } = await session.fork({ inheritance: "all" });
    await one.run("IN THE FORK", [], { params, session: fork, agent: taking });
    expect(notices(one)).toEqual([...said, off]);
    one.bodies.pop();
    // Without a board there is no `board-open` either: with other tools in front, what was signed so far goes. The words stay.
    await next("SIX", [off], [thought("c", ["read", { path: "a.txt" }])], { agent: taking });
    await next("SEVEN", [], [], { agent: taking });
    // A text of the App's was told once and goes on holding. The App ends a state by telling the new one under its name.
    const notes = async (words: string) => ({ ...taking, ...board(await text(runtime, words), "notes") });
    await next("EIGHT", [], [], { agent: await notes("THE NOTES") });
    await next("NINE", [], [], { agent: taking });
    await next("TEN", [], [], { agent: await notes("THE NOTES") });
    expect(times(last(one), "THE NOTES")).toBe(1);
    await next("ELEVEN", [], [], { agent: await notes("No notes are open.") });
    expect(last(one)).toMatch(/THE NOTES[^]*ELEVEN[^]*No notes are open\./);
    expect(last(one)).toMatch(protocol === "anthropic-compatible" ? /THOUGHT c/ : /THOUGHT a[^]*THOUGHT b[^]*THOUGHT c/);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible" });
});

/** Asks for a compaction once the Run has this many results. */
const compactAt = (count: number): NonNullable<Parameters<Bench["run"]>[3]> => {
  let results = 0;
  return (event, control) => { if (event.type === "tool-result" && ++results === count) control.compact(); };
};
const summarizer = (given: string[]) => (input: object) => { given.push(JSON.stringify(input)); return Promise.resolve(`SUMMARY ${String(given.length)}`); };

it.each(PROTOCOLS.flatMap((protocol) => [[protocol, "同一个进程"], [protocol, "每跑之间重启"]] as const))(
  "这一跑挂着的，压缩拿不走，前几跑说过、这一跑又挂的也一样；下一跑还在原处。下一跑没挂的，压缩写进摘要（%s，%s）", async (protocol, between) => {
  await bench(protocol, async (one) => {
    const given: string[] = [], compactor = summarizer(given), settle = async () => { if (between === "每跑之间重启") await one.restart(); };
    const mount = async (texts: Record<string, string>) => ({ mount: { textResources: await Promise.all(Object.entries(texts).map(async ([stays, words]) => ({ ref: await text(one.runtime, words, true), as: "original" as const, stays }))) } });
    await one.run("FIRST TASK", [reading("a")], { compactor, agent: await mount({ goal: "THE GOAL", old: "AN OLD TEXT" }) });
    await settle();
    await one.run("SECOND TASK", [..."abcdabcd"].map((name) => reading(name)), { compactor, agent: await mount({ goal: "THE GOAL", plan: "THE PLAN" }) }, compactAt(6));
    // Only what this Run does not mount went to the summarizer.
    expect(given).toHaveLength(1);
    expect(given[0]).toContain("AN OLD TEXT");
    expect(given[0]).not.toMatch(/THE GOAL|THE PLAN/);
    expect(last(one)).toMatch(/FIRST TASK[^]*THE GOAL[^]*SECOND TASK[^]*THE PLAN[^]*SUMMARY 1/);
    expect(last(one)).not.toContain("AN OLD TEXT");
    const second = one.bodies.length - 1;
    await settle();
    // Told once, and mounted by nobody since: it is still there, in its place, until a compaction gets to it.
    await one.run("THIRD TASK", [..."abcdabcd"].map((name) => reading(name)), { compactor }, compactAt(6));
    const third = one.bodies.findIndex((body) => JSON.stringify(body).includes("THIRD TASK"));
    expect(third).toBe(second + 1);
    opensTheSame(one, second);
    for (const words of ["THE GOAL", "THE PLAN"]) expect(times(JSON.stringify(one.bodies[third]), words)).toBe(1);
    expect(given).toHaveLength(2);
    expect(given[1]).toMatch(/THE GOAL[^]*THE PLAN/);
    expect(last(one)).toContain("SUMMARY 2");
    expect(last(one)).not.toMatch(/THE GOAL|THE PLAN/);
    const end = one.bodies.length - 1;
    await settle();
    await one.run("FOURTH TASK", [], { compactor, agent: await mount({ goal: "THE GOAL" }) });
    opensTheSame(one, end);
    expect(last(one)).toMatch(/SUMMARY 2[^]*FOURTH TASK[^]*THE GOAL/);
    expect(times(last(one), "THE GOAL")).toBe(1);
    expect(pendingTools(last(one))).toBe(false);
  });
});

it("人要整理而能收的只有这一跑挂着的：没有可收的。停着的时候，下一跑要挂的也留着，不挂的才写进摘要", async () => {
  await bench("openai-compatible", async (one) => {
    const given: string[] = [], compactor = summarizer(given), agent = { ...board(await text(one.runtime, "THE GOAL ".repeat(200)), "goal"), toolNames: ["read"] };
    const seen = await one.run("FIRST TASK", [reading("a"), reading("b")], { compactor, agent }, compactAt(1));
    expect(given).toEqual([]);
    expect(seen.some((event) => event.type === "compacted")).toBe(false);
    expect(last(one)).toContain("THE GOAL");
    const { session, runtime, at } = one, start = { protocol: "openai-compatible" as const, model: "m", ...at };
    const quiet = await runtime.sessions.create();
    await one.run("ONE QUESTION", [], { compactor, agent, session: quiet });
    const compact = (mounted: object) => runtime.compactSession({ session: quiet, start, compactor, context: { compactAboveTokens: 1 }, agent: { toolNames: ["read"], ...mounted } });
    expect(await compact(agent)).toMatchObject({ status: "skipped" });
    expect(given).toEqual([]);
    expect(await compact({})).toMatchObject({ status: "compacted" });
    expect(given.join()).toContain("THE GOAL");
    expect(session.ref.id).not.toBe(quiet.ref.id);
  });
});

it("又挂了一次的也算这一跑必需的：连它都放不下，开跑前就说，不发请求也不找摘要器；放得下就一直在", async () => {
  await bench("openai-compatible", async (one) => {
    const given: string[] = [], compactor = summarizer(given);
    for (const [size, ends] of [[2_800, "refused"], [1_600, "runs"]] as const) {
      const session = await one.runtime.sessions.create(), agent = board(await text(one.runtime, "DOCUMENT ".repeat(size)), "document");
      await one.run("FIRST TASK", [..."abcd"].map((name) => reading(name)), { compactor, agent, session });
      const sent = one.bodies.length, next = one.run("SECOND TASK", [], { compactor, agent, session, context: { windowTokens: 9_000 } });
      if (ends === "refused") {
        await expect(next).rejects.toMatchObject({ code: "CONTEXT_BUDGET_EXCEEDED" });
        expect([one.bodies.length, given.length]).toEqual([sent, 0]);
      } else {
        await next;
        expect(times(last(one), JSON.stringify("DOCUMENT ".repeat(size)).slice(1, -1))).toBe(1);
      }
    }
  }, { lines: 400 });
});

it("不调模型、丢旧内容腾地方：前几跑说过、这一跑又挂的不改成开头加出处，腾不出来就说放不下", () => {
  const row = (words: string, extra: object): AgentHistoryRecord => ({ kind: "text", role: "user", text: words.repeat(300), preserve: true, ...extra });
  const history = [row("said ", { source: "user" }), row("held ", { source: "context-data", told: { name: "text:goal", runId: "1" } }), row("task ", { source: "user", attachHere: true })];
  const release = (most: number) => releaseHistory({ history, windowTokens: 10_000, fits: (rows) => rows.reduce((sum, one) => sum + one.text.length, 0) <= most })?.history.map((one) => one.text);
  const kept = release(3_800)!;
  expect(kept.some((words) => words.includes("earlier-message-not-shown"))).toBe(true);
  expect(kept).toEqual(expect.arrayContaining([history[1]!.text, history[2]!.text]));
  expect(release(3_100)).toBeUndefined();
});

it("运行时那一行拿不走，压过之后换了一行，前一行也还在原处；照着资料写的摘要，资料撤了就不再用", async () => {
  await bench("openai-compatible", async (one) => {
    const node = { id: "one", title: "one", dependsOn: [], onFailure: "block-for-human" as const, assignee: one.session.ref };
    const { ref: bound } = await boardOf(one.runtime.boards, { nodes: [node] }), collaboration = { board: bound.id };
    const ref = await text(one.runtime, "BOARD ONE"), given: string[] = [], compactor = summarizer(given), agent = { toolNames: ["read"] };
    await one.run("RUN ZERO", [reading("a")], { compactor, collaboration, agent: { ...board(ref), ...agent } });
    await one.run("FIRST TASK", [..."abcdabcd"].map((name) => reading(name)), { compactor, collaboration, agent }, compactAt(6));
    expect(given.join()).toContain("BOARD ONE");
    expect(last(one)).not.toContain("BOARD ONE");
    expect(times(last(one), "you hold no step")).toBe(1);
    for (const [words, on] of [["SECOND TASK", { ...collaboration, node: "one" }], ["THIRD TASK", { ...collaboration, node: "one" }]] as const) {
      const at = one.bodies.length - 1;
      await one.run(words, [], { compactor, collaboration: on, agent });
      opensTheSame(one, at);
      expect(last(one)).toMatch(/you hold no step[^]*SUMMARY 1[^]*you hold step/);
    }
    await one.runtime.resources.revoke(ref);
    await one.run("FOURTH TASK", [], { compactor, agent });
    expect(last(one)).not.toMatch(/SUMMARY 1|BOARD ONE/);
    expect(last(one)).toContain("FIRST TASK");
  });
});

it("说要留的记忆，压过一次之后：这一跑拿不走的那种（`addressable`），下一跑没召回它也还在原处，删了就没有", async () => {
  await bench("openai-compatible", async (one) => {
    const given: string[] = [], compactor = summarizer(given), ref = await remember(one.runtime, "MEMORY AMBER");
    const recalling = (pinned: readonly (typeof ref)[]) => ({ toolNames: ["read"], memory: { ...MEMORY, addressable: true, pinned } });
    await one.run("FIRST TASK", [..."abcdabcd"].map((name) => reading(name)), { compactor, agent: recalling([ref]) }, compactAt(6));
    expect(given).toHaveLength(1);
    expect(given[0]).not.toContain("AMBER");
    const at = one.bodies.length - 1;
    await one.run("SECOND TASK", [], { compactor, agent: recalling([]) });
    opensTheSame(one, at);
    expect(times(last(one), "MEMORY AMBER")).toBe(1);
    await one.runtime.memory.remove(ref, { expectedVersion: 1, operationId: "forget" });
    await one.run("THIRD TASK", [], { compactor, agent: recalling([]) });
    expect(last(one)).toContain("SUMMARY 1");
    expect(last(one)).not.toContain("AMBER");
  }, { memoryAuthority: createLocalMemoryAuthority() });
});

it("放不下全部记忆时，从这一跑重新说起，不是每跑少一行", async () => {
  await bench("openai-compatible", async (one) => {
    const refs: ExactRef<"memory">[] = [];
    for (const name of ["ONE", "TWO", "THREE"]) refs.push(await remember(one.runtime, `MEMORY ${name} ${"word ".repeat(120)}`));
    const recall = (pinned: typeof refs) => ({ agent: { memory: { ...MEMORY, pinned, budgetTokens: 700 } } });
    await one.run("FIRST TASK", [], recall([refs[0]!]));
    await one.run("SECOND TASK", [], recall([refs[1]!]));
    expect(last(one)).toMatch(/MEMORY ONE[^]*SECOND TASK[^]*MEMORY TWO/);
    const seen = await one.run("THIRD TASK", [], recall([refs[1]!, refs[2]!]));
    expect(last(one)).not.toContain("MEMORY ONE");
    expect(last(one)).toMatch(/THIRD TASK[^]*MEMORY TWO[^]*MEMORY THREE/);
    expect(seen.find((event) => event.type === "memory-recalled")).toMatchObject({ injected: [{ id: refs[1]!.id }, { id: refs[2]!.id }], omitted: [] });
    const again = await one.run("FOURTH TASK", [], recall([refs[1]!]));
    expect(times(last(one), "MEMORY TWO")).toBe(1);
    expect(again.find((event) => event.type === "memory-recalled")).toMatchObject({ injected: [{ id: refs[1]!.id }], omitted: [] });
  }, { memoryAuthority: createLocalMemoryAuthority() });
});

it("App 自己换了打包器：它看不到留着的记忆，这一跑要说的每样都交给它", async () => {
  const packed: string[] = [];
  await bench("openai-compatible", async (one) => {
    const agent = { ...board(await text(one.runtime, "BOARD ONE")), memory: { ...MEMORY, pinned: [await remember(one.runtime, "MEMORY AMBER")] } };
    await one.run("FIRST TASK", [reading("a")], { agent });
    await one.run("SECOND TASK", [], { agent });
    expect(last(one)).toMatch(/SECOND TASK[^]*BOARD ONE[^]*MEMORY AMBER/);
    expect(times(last(one), "MEMORY AMBER")).toBe(1);
    expect(packed.at(-1)).toContain("BOARD ONE");
    expect(packed.join()).not.toContain("AMBER");
  }, { memoryAuthority: createLocalMemoryAuthority(), slots: { "context-pack": { implementation: "test-pack", version: "1", impl: (input: Parameters<typeof assembleAgentContext>[0]) => {
    packed.push(JSON.stringify([input.conversation, input.mounted]));
    return assembleAgentContext(input);
  } } } });
});

it("名字写得不对、一次用两回，开跑前就说", async () => {
  await bench("openai-compatible", async (one) => {
    const ref = await text(one.runtime, "BOARD ONE"), other = await text(one.runtime, "BOARD TWO");
    for (const stays of ["", "two words", "x".repeat(65)]) await expect(one.run("TASK", [], { agent: board(ref, stays) })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    await expect(one.run("TASK", [], { agent: { mount: { textResources: [ref, other].map((one) => ({ ref: one, as: "original" as const, stays: "board" })) } } }))
      .rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(one.bodies).toHaveLength(0);
  });
});
