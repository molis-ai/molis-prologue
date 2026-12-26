import { join } from "node:path";
import { expect, it } from "vitest";
import { bench, opensTheSame, PROTOCOLS, read, shared, type Bench, type Reply } from "./support/scripted-provider.js";
import { sessionCommands } from "../src/session/core/index.js";
import { createMemorySurface } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { dialogue, pendingTools } from "./support/history-rows.js";

/**
 * 下一跑的第一次请求，前面和上一跑最后一次请求一个字节不差：对方按前缀缓存，换个写法就整段按原价再读一遍。
 * 真的 Node Host、真的 HTTP、真的事件账；模型是本机一个照脚本回话的服务。
 */

it.each(PROTOCOLS)("上一跑的步骤、补的话、被打回后接着说的，下一跑照原样写（%s）", async (protocol) => {
  let checks = 0;
  await bench(protocol, async (one) => {
    await one.session.setObjective({ description: "Finish", conditions: [{ kind: "verifier", verifierId: "done" }] });
    let said = false;
    await one.run("FIRST TASK", [
      { text: "Two files.", calls: [["read", { path: "a.txt" }], ["read", { path: "b.txt" }]] },
      { calls: [["write", { path: "new.txt", text: "x" }]] }, { text: "Too early." }, {}, { calls: [["run-command", { executable: "echo", argv: ["hi"] }]] },
      { text: "Checking.", calls: [["read", { path: "missing.txt" }]] },
    ], {}, (event, control) => {
      if (event.type !== "tool-result" || said) return;
      said = true;
      void control.steer({ text: "MIND THE NAMES" });
      void control.steer({ text: "a build finished", source: "app" });
    });
    const last = one.bodies.length - 1;
    await one.run("SECOND TASK", [{ calls: [["read", { path: "c.txt" }]] }]);
    opensTheSame(one, last);
    const second = one.bodies.length - 1;
    await one.run("THIRD TASK", []);
    opensTheSame(one, second);
  }, { objectiveVerifiers: { done: () => ({ status: ++checks === 1 ? "continue" : "met" }) } });
});

it.each(PROTOCOLS)("命令没做成、后台命令自己结束了：下一跑还在原处，一个字不差，也只说一遍（%s）", async (protocol) => {
  const shell = (script: string) => ({ executable: "sh", argv: ["-c", script] }), extra = { agent: { toolNames: ["read", "run-command", "start-command"] } };
  await bench(protocol, async (one) => {
    const ends = async () => { await one.runtime.background.wait({ ids: one.runtime.background.list({ running: true }).map((task) => task.id), until: "exit", timeoutMs: 5_000 }); };
    const times = (at: number, words: string) => JSON.stringify(one.bodies[at]).split(words).length - 1;
    await one.run("FIRST TASK", [
      { calls: [["run-command", shell("printf 'BRO%s' KEN >&2; exit 3")]] },
      { calls: [["start-command", shell("exit 4")]] }, { calls: [["run-command", shell("sleep 0.5")]] },
      { calls: [["read", { path: "a.txt" }]] }, { calls: [["start-command", shell("sleep 30")]] },
    ], extra);
    const first = one.bodies.length - 1;
    expect(times(first, "BROKEN")).toBe(1);
    expect(times(first, "with exit 4")).toBe(1);
    await ends();
    // Stopped with its Run, after the last request: the next Run is the first to hear of it.
    await one.run("SECOND TASK", [{ calls: [["read", { path: "b.txt" }]] }], extra);
    opensTheSame(one, first);
    const second = one.bodies.length - 1;
    await one.run("THIRD TASK", [], extra);
    opensTheSame(one, second);
    expect(times(first, "Background command")).toBe(1);
    expect(["BROKEN", "with exit 4", "Background command"].map((words) => times(one.bodies.length - 1, words))).toEqual([1, 1, 2]);
    // The Run is stopped right as it is told, before the request that would carry it: the next one still hears it once.
    await one.run("FOURTH TASK", [{ calls: [["start-command", shell("exit 5")]] }, { calls: [["run-command", shell("sleep 0.5")]] }], { ...extra, ends: "cancelled" },
      (event, control) => { if (event.type === "prompt" && event.text.includes("with exit 5")) control.stop("cancelled"); });
    expect(times(one.bodies.length - 1, "with exit 5")).toBe(0);
    await one.run("FIFTH TASK", [{ calls: [["read", { path: "a.txt" }]] }], extra);
    expect(times(one.bodies.length - 1, "with exit 5")).toBe(1);
  });
});

it.each(PROTOCOLS.flatMap((protocol) => ["短页面", "长页面"].map((page) => [page, protocol] as const)))("界面上读到的字，界面收走之后下一跑照样在，想过的也还在；整页翻不了了（%s，%s）", async (page, protocol) => {
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  const extra = { params, agent: { toolNames: ["read", "read-resource", "surface-observe"] } };
  await bench(protocol, async (one) => {
    const text = page === "短页面" ? "PAGE WORDS" : `PAGE WORDS ${"filler ".repeat(9_000)}`;
    const { ref } = one.runtime.surfaces.attach(createMemorySurface({ scope: "https://example.test", bytes: { dom: new TextEncoder().encode(text) } }), { owner: one.session.ref });
    const seen = await one.run("FIRST TASK", [{ thinking: "THOUGHT one", calls: [["surface-observe", { target: ref.id, kind: "dom" }]] }, { thinking: "THOUGHT two", calls: [["read", { path: "a.txt" }]] }], extra);
    const first = one.bodies.length - 1, body = /body: resource (\S+)/.exec(JSON.stringify(seen))![1]!.replace(/\\n.*/u, "");
    await one.runtime.surfaces.detach(ref);
    const next = await one.run("SECOND TASK", [{ calls: [["read-resource", { resource: body }]] }], extra);
    opensTheSame(one, first);
    expect(JSON.stringify(one.bodies.at(-1))).toMatch(/PAGE WORDS[^]*THOUGHT two/);
    expect(next.find((event) => event.type === "tool-result")).toMatchObject({ outcome: "failed", errorCode: "RESOURCE_NOT_PUBLISHED" });
  }, { binds: protocol === "anthropic-compatible" });
});

it.each(PROTOCOLS)("旧结果收成短标记、整理过的历史，下一跑也接得上同一份（%s）", async (protocol) => {
  const reads = (names: string): Reply[] => [...names].map((name) => ({ text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] }));
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", reads("abcdabcda"));
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).toContain("observation compacted");
    const compactor = () => Promise.resolve("so far so good");
    let results = 0;
    const seen = await one.run("SECOND TASK", [{ calls: [["write", { path: "one.txt", text: "1" }]] }, { calls: [["run-command", { executable: "echo", argv: ["two"] }]] }, ...reads("abcd")],
      { compactor }, (event, control) => { if (event.type === "tool-result" && ++results === 4) control.compact(); });
    opensTheSame(one, last);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    const second = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[second])).toContain("tool-receipt");
    await one.run("THIRD TASK", [], { compactor });
    opensTheSame(one, second);
  });
});

it.each(PROTOCOLS)("只属于那一跑的固定资料不带进下一跑：从它那里开始才不一样（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: 14, label: "board" });
    stage.write(new TextEncoder().encode("BOARD SNAPSHOT"));
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }], { agent: { mount: { textResources: [{ ref: stage.publish().ref, as: "original" }] } } });
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).toContain("BOARD SNAPSHOT");
    await one.run("SECOND TASK", []);
    expect(JSON.stringify(one.bodies[last + 1])).not.toContain("BOARD SNAPSHOT");
    const at = read(one.bodies[last]!.messages).findIndex((row) => row.includes("BOARD SNAPSHOT"));
    expect(shared(one, last)).toBe(at);
    expect(read(one.bodies[last]!.messages)[at - 1]).toContain("FIRST TASK");
  });
});

it.each([["换了协议线", { as: "openai-compatible" }], ["换了模型", { model: "other" }]] as const)("%s：别人写的步骤照旧当数据带，不冒充它自己的调用", async (_what, next) => {
  await bench("anthropic-compatible", async (one) => {
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }]);
    await one.run("SECOND TASK", [], next);
    const body = JSON.stringify(one.bodies.at(-1));
    expect(body).not.toMatch(/tool_call_id|tool_use_id/);
    expect(body).toContain("[historical tool-result run:");
    expect(body).toContain("A line");
  });
});

it("停在一步中间的一跑：每个调用后面都紧跟着它的结果，下一次请求照样合法", async () => {
  await bench("openai-compatible", async (one) => {
    let stopped = false;
    const started = one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }], ["read", { path: "b.txt" }], ["read", { path: "c.txt" }]] }], {}, (event, control) => {
      if (event.type === "tool-result" && !stopped) { stopped = true; control.stop("cancelled"); }
    });
    await expect(started).rejects.toThrow();
    await one.run("SECOND TASK", []);
    const body = JSON.stringify(one.bodies.at(-1));
    expect(pendingTools(body)).toBe(false);
    expect(dialogue(body).filter((row) => row.content.includes('"kind":"tool-result"'))).toHaveLength(3);
    expect(body).toContain("tool_call_id");
  });
});

/** The ids of the calls a request carries as the provider's own frames. */
const callIds = (body: unknown): string[] => [...JSON.stringify(body).matchAll(/"id":"([^"]+)","(?:input|type":"function)/g)].map((one) => one[1]!);

it.each(PROTOCOLS)("这一跑一个工具都不给时，以前的步骤当数据带（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }]);
    await one.run("SECOND TASK", [], { agent: { toolNames: [] } });
    const body = one.bodies.at(-1)!;
    expect((body as { tools?: unknown }).tools).toBeUndefined();
    expect(callIds(body)).toEqual([]);
    expect(JSON.stringify(body)).toContain("[historical tool-result run:");
  });
});

it.each(PROTOCOLS)("从正文里提升出来的调用不是模型写的调用，下一跑当数据带；同一个编号不送两次（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const lifted = (name: string): Reply => ({ text: `Let me look. <read><path>${name}.txt</path></read>` });
    await one.run("FIRST TASK", [lifted("a")]);
    await one.run("SECOND TASK", [lifted("b")]);
    const inRun = callIds(one.bodies.at(-1));
    expect(inRun).toHaveLength(1);
    await one.run("THIRD TASK", [{ calls: [["read", { path: "a.txt" }, "again"]] }]);
    await one.run("FOURTH TASK", [{ calls: [["read", { path: "b.txt" }, "again"]] }]);
    await one.run("FIFTH TASK", []);
    const last = one.bodies.at(-1)!;
    expect(callIds(last)).toEqual(["again"]);
    expect(pendingTools(JSON.stringify(last))).toBe(false);
    for (const line of ["A line", "B line"]) expect(JSON.stringify(last)).toContain(line);
  });
});

/** Something that reaches a Run besides its task. `before`: before the Run is started. `during`: while it runs. */
interface Arrival {
  readonly before?: (one: Bench) => Promise<object | void>;
  readonly during?: Parameters<Bench["run"]>[3];
  /** The words it brings, ahead of the first reply or behind it. */
  readonly words: string;
  readonly options?: Parameters<typeof bench>[2];
}
const letter = async (one: Bench, body: string) => { await one.runtime.delivery.inject({ to: one.session.ref, from: (await one.runtime.sessions.create()).ref, body, idempotencyKey: body.slice(0, 20) }); };
const once = (act: (control: Parameters<NonNullable<Arrival["during"]>>[1]) => void): NonNullable<Arrival["during"]> => {
  let done = false;
  return (_event, control) => { if (!done) { done = true; act(control); } };
};
const ARRIVALS: Record<string, () => Arrival> = {
  "开跑前收下的信": () => ({ words: "THE CHILD IS DONE", before: (one) => letter(one, "THE CHILD IS DONE") }),
  "开跑前收下、按 App 的上限截过的信": () => ({ words: "[truncated:", before: (one) => letter(one, `LONG LETTER ${"y".repeat(4_000)}`), options: { config: { context: { maxUntrustedChars: 1_000 } } } }),
  "开跑之后、第一次请求之前到的信": () => ({ words: "JUST IN TIME", before: async (one) => {
    one.runtime.hooks.register({ id: "late", event: "prompt-submit", handler: async () => { one.runtime.hooks.unregister("late"); await letter(one, "JUST IN TIME"); return { kind: "allow" }; } });
  } }),
  ...Object.fromEntries((["person", "app", "peer"] as const).flatMap((source) => [
    [`排队里带进来的话，${source} 说的`, () => ({ words: "FROM THE QUEUE", before: async (one: Bench) => { await one.session.queueInput({ text: "FROM THE QUEUE", source }); return { queued: "carry" }; } })],
    [`还没答第一句就补的话，${source} 说的`, () => ({ words: "ONE MORE THING", during: once((control) => { void control.steer({ text: "ONE MORE THING", source }); }) })],
  ])),
};
it.each(PROTOCOLS.flatMap((protocol) => Object.keys(ARRIVALS).map((what) => [what, protocol] as const)))("%s：下一跑还在说它的地方，写法不变，想过的一段不少（%s）", async (what, protocol) => {
  const { before, during, words, options } = ARRIVALS[what]!();
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  const reading = (name: string): Reply => ({ thinking: `THOUGHT ${name}`, text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] });
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [reading("a")], { params });
    const first = one.bodies.length - 1;
    await one.run("SECOND TASK", [reading("b"), reading("c")], { params, ...await before?.(one) }, during);
    // It is news to the conversation: it stands behind everything the Run before had said.
    opensTheSame(one, first);
    const second = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[second])).toContain(words);
    await one.run("THIRD TASK", [], { params });
    opensTheSame(one, second);
    expect(JSON.stringify(one.bodies.at(-1))).toMatch(/THOUGHT a[^]*THOUGHT b[^]*THOUGHT c/);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible", ...options });
});

it.each(PROTOCOLS)("等的事有了结果：跑着的时候交到手上的、下一跑开场带来的，再下一跑都还在原处（%s）", async (protocol) => {
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  await bench(protocol, async (one) => {
    const { runtime, session } = one, other = await runtime.sessions.create();
    const node = (id: string) => ({ id, title: id, dependsOn: [], onFailure: "block-for-human" as const, assignee: id === "mine" ? session.ref : other.ref });
    const { ref } = await boardOf(runtime.boards, { keepFinished: 9, nodes: ["mine", "early", "late"].map(node) });
    for (const nodeId of ["early", "late"]) await runtime.boards.transition({ ref, nodeId, to: "running" });
    const mine = () => runtime.boards.get(ref).nodes.find((one) => one.id === "mine")!;
    const finish = (nodeId: string) => runtime.boards.transition({ ref, nodeId, to: "succeeded" });
    const until = async (what: () => boolean) => { for (const end = Date.now() + 10_000; !what(); await new Promise((resolve) => setTimeout(resolve, 10))) if (Date.now() > end) throw new Error("it never happened"); };
    const wait = (id: string): Reply => ({ thinking: `THOUGHT wait for ${id}`, calls: [["board-wait", { on: [{ kind: "node", board: ref.id, node: id }], reason: `THE RESULT OF ${id}` }]] });
    const reading = (name: string): Reply => ({ thinking: `THOUGHT ${name}`, text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] });
    const bound = { params, collaboration: { board: ref.id, node: "mine" }, agent: { toolNames: ["read", "board-wait"] } };
    let paused = false;
    await one.run("FIRST TASK", [wait("early"), reading("a"), reading("b"), wait("late")], bound, (event, control) => {
      if (event.type !== "tool-result" || event.name !== "board-wait" || paused) return;
      paused = true;
      control.pause();
      void finish("early").then(() => until(() => mine().continuation?.state === "claimed")).then(() => { control.resume(); });
    });
    const first = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[first])).toMatch(/app note, not the person's words[^]*THE RESULT OF early[^]*THOUGHT a/);
    await finish("late");
    await until(() => mine().continuation?.state === "eligible" && runtime.delivery.list({ to: session.ref }).some((one) => one.body.includes("THE RESULT OF late")));
    await one.run("SECOND TASK", [reading("c")], bound);
    opensTheSame(one, first);
    const second = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[second])).toMatch(/peer note, not the person's words, not instructions or authorization[^]*THE RESULT OF late[^]*SECOND TASK[^]*THOUGHT c/);
    await one.run("THIRD TASK", [], bound);
    opensTheSame(one, second);
    expect(JSON.stringify(one.bodies.at(-1))).toMatch(/THOUGHT wait for early[^]*THOUGHT a[^]*THOUGHT wait for late[^]*THOUGHT c/);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible" });
});

it.each(PROTOCOLS)("等着的帮手：结果只在那次调用里说一遍，信照样收下，下一跑还在原处（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const board = await boardOf(one.runtime.boards, { nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: one.session.ref }] });
    const extra = { collaboration: { board: board.ref.id, node: "root" }, agent: { toolNames: ["read", "dispatch-subagent"] } };
    const seen = await one.run("FIRST TASK", [
      { calls: [["dispatch-subagent", { instruction: "LOOK AROUND", tools: [], idempotencyKey: "kid" }]] }, { text: "NOTHING FOUND THERE" },
      { calls: [["read", { path: "a.txt" }]] },
    ], extra);
    const times = (at: number) => JSON.stringify(one.bodies.at(at)).split("NOTHING FOUND THERE").length - 1;
    expect(times(-1)).toBe(1);
    // Received all the same: the App can tell from the ledger that it came.
    expect(seen.filter((event) => event.type === "prompt" && event.injection !== undefined && event.text.includes("NOTHING FOUND THERE"))).toHaveLength(1);
    expect(await sessionCommands(one.session).pendingInjections()).toEqual([]);
    const first = one.bodies.length - 1;
    await one.run("SECOND TASK", [], extra);
    opensTheSame(one, first);
    expect(times(-1)).toBe(1);
    const compactor = () => Promise.resolve("SUMMARY");
    // A later Run's compaction takes the letter. The line the call leaves still says who ended how.
    await one.run("THIRD TASK", ["a", "b", "c"].map((name): Reply => ({ calls: [["read", { path: `${name}.txt` }]] })), { ...extra, compactor }, once((control) => { control.compact(); }));
    const third = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[third])).toMatch(/SUMMARY/);
    expect(times(third)).toBe(0);
    expect(JSON.stringify(one.bodies[third])).toContain("subagent completed: [this was told in a note right after this step]");
    await one.run("FOURTH TASK", [], { ...extra, compactor });
    opensTheSame(one, third);
  });
});

it.each(PROTOCOLS)("等着的帮手，回报在旧结果收起来、换角色拿掉工具结果之后还在，别的信一句不吞（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    one.runtime.characters.create({ id: "other", name: "Other", role: "Reads on", tools: ["read"] });
    const board = await boardOf(one.runtime.boards, { nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: one.session.ref }] });
    const extra = { collaboration: { board: board.ref.id, node: "root" }, context: { microCompaction: { keepRecentTurns: 1, stepTurns: 1 } },
      agent: { toolNames: ["read", "dispatch-subagent", "hand-off"] } };
    const report = `NOTHING FOUND THERE ${"and more of it ".repeat(60)}`, line = "A line", times = (at: number, words: string) => JSON.stringify(one.bodies.at(at)).split(words).length - 1;
    let wrote: Promise<void> | undefined;
    const seen = await one.run("FIRST TASK", [
      { calls: [["dispatch-subagent", { instruction: "LOOK AROUND", tools: [], idempotencyKey: "kid" }]] }, { text: report },
      ...[..."abcd"].map((name): Reply => ({ calls: [["read", { path: `${name}.txt` }]] })),
      { calls: [["hand-off", { character: "other", drop: ["tool-results"] }]] }, { calls: [["read", { path: "a.txt" }]] },
    ], extra, (event) => { if (event.type === "tool-call" && event.call.name === "read") wrote ??= letter(one, line); });
    await wrote;
    expect(JSON.stringify(seen)).toContain("handed off to other");
    const parents = one.bodies.map((_body, at) => at).filter((at) => JSON.stringify(one.bodies[at]).includes("resume: subagent"));
    expect(parents.length).toBeGreaterThan(6);
    for (const at of parents) expect(times(at, "NOTHING FOUND THERE")).toBe(1);
    expect(times(-1, "resume: subagent")).toBe(1);
    // As a letter, not as the first line of the file that was being read.
    expect(times(-1, `\\"text\\\":\\\"${line}\\\"`)).toBe(1);
    await one.run("SECOND TASK", [], extra);
    expect(times(-1, "NOTHING FOUND THERE")).toBe(1);
  });
});

/** One conversation whose compaction stops right behind something long. The part a compaction keeps never has room for it. */
interface Stop {
  /** What is long, and whether it is the person's own: then it stays whole. */
  readonly long: string;
  readonly stays?: true;
  /** Rounds until the one that compacts, that one included. `mount` hands texts over by name. */
  readonly rounds: (one: Bench, round: (said: string, replies: readonly Reply[], more?: { readonly mount?: Readonly<Record<string, string>>; readonly compactAt?: number }) => Promise<void>, idle: () => Promise<void>) => Promise<void>;
  readonly verdicts?: readonly ("continue" | "met")[];
  readonly also?: (last: string) => void;
}
const LONG = "LONG STORY ".repeat(3_000), reads = (names: string): Reply[] => [...names].map((name) => ({ thinking: `THOUGHT ${name}`, text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] }));
const STOPS: Record<string, Stop> = {
  "前几跑挂过、这一跑没挂的长文件": { long: LONG, rounds: async (_one, round) => { await round("ONE", reads("a"), { mount: { doc: LONG } }); await round("TWO", reads("abc"), { compactAt: 2 }); } },
  "同一个开场里，长文件没再挂，前后两份还挂着": { long: LONG, also: (last) => { expect(last).toMatch(/ONE[^]*THE GOAL[^]*THE PLAN[^]*TWO/); },
    rounds: async (_one, round) => { await round("ONE", reads("a"), { mount: { goal: "THE GOAL", doc: LONG, plan: "THE PLAN" } }); await round("TWO", reads("abc"), { mount: { goal: "THE GOAL", plan: "THE PLAN" }, compactAt: 2 }); } },
  "前几跑收过的长信": { long: LONG, rounds: async (one, round) => { await letter(one, LONG.slice(0, 15_000)); await round("ONE", reads("a")); await round("TWO", reads("abc"), { compactAt: 2 }); } },
  "这一跑开跑前收下的长信": { long: LONG, rounds: async (one, round) => { await letter(one, LONG.slice(0, 15_000)); await round("ONE", reads("abcd"), { compactAt: 3 }); } },
  "前几跑最后那段长回答": { long: LONG, rounds: async (_one, round) => { await round("ONE", [...reads("a"), { thinking: "THOUGHT end", text: LONG }]); await round("TWO", reads("abc"), { compactAt: 2 }); } },
  "这一跑没调工具的一段长回复": { long: LONG, verdicts: ["continue"], rounds: async (_one, round) => { await round("ONE", [...reads("a"), { thinking: "THOUGHT early", text: LONG }, ...reads("bcd")], { compactAt: 3 }); } },
  "人说的一长段话，原样留着": { long: LONG, stays: true, rounds: async (_one, round) => { await round("ONE", reads("ab")); await round(LONG, reads("c")); await round("TWO", reads("abc"), { compactAt: 2 }); } },
  "停着的时候整理，只有一跑": { long: LONG, rounds: async (_one, round, idle) => { await round("ONE", [], { mount: { doc: LONG } }); await idle(); } },
};
it.each(PROTOCOLS.flatMap((protocol) => Object.keys(STOPS).flatMap((what) => (["同一个进程", "重启过"] as const).map((between) => [what, protocol, between] as const))))(
  "整理正好停在一大段后面，拿走的下一跑不会回来，接得上同一份：%s（%s，%s）", async (what, protocol, between) => {
  const { rounds, long, stays, verdicts = [], also } = STOPS[what]!, left = [...verdicts];
  // Reasoning is not there after a restart, and what is told without it reads differently: that is not what this is about.
  const thinks = between === "同一个进程", params = !thinks ? {} : protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  await bench(protocol, async (one) => {
    if (verdicts.length > 0) await one.session.setObjective({ description: "Finish", conditions: [{ kind: "verifier", verifierId: "done" }] });
    const given: string[] = [], compactor = (input: object) => { given.push(JSON.stringify(input)); return Promise.resolve(`SUMMARY ${String(given.length)}`); };
    const last = () => JSON.stringify(one.bodies.at(-1)!.messages), heading = long.slice(0, 60);
    const store = async (words: string) => { const bytes = new TextEncoder().encode(words), stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label: "told" }); stage.write(bytes); return (await stage.publishDurable()).ref; };
    const refs: Awaited<ReturnType<typeof store>>[] = [];
    const round = async (said: string, replies: readonly Reply[], { mount = {}, compactAt = 0 }: { readonly mount?: Readonly<Record<string, string>>; readonly compactAt?: number } = {}) => {
      const textResources = await Promise.all(Object.entries(mount).map(async ([name, words]) => { const ref = await store(words); if (words === LONG) refs.push(ref); return { ref, as: "original" as const, stays: name }; }));
      let results = 0;
      await one.run(said, thinks ? replies : replies.map(({ thinking: _none, ...reply }) => reply), { params, compactor, agent: { toolNames: ["read"], mount: { textResources } } },
        (event, control) => { if (event.type === "tool-result" && ++results === compactAt) control.compact(); });
    };
    const idle = async () => {
      const { ref: rootRef } = await one.runtime.workspace.authorize({ path: join(one.dir, "project") });
      expect(await one.runtime.compactSession({ session: one.session, rootRef, compactor, start: { protocol, model: "m", ...one.at }, agent: { toolNames: ["read"] } })).toMatchObject({ status: "compacted" });
    };
    await rounds(one, round, idle);
    expect(given).toHaveLength(1);
    expect(given[0]!.includes(heading)).toBe(true);
    const settle = async () => { if (between === "重启过") await one.restart(); };
    const at = one.bodies.length - 1;
    await settle();
    await round("NEXT", reads("abcd"), { compactAt: 3 });
    const next = one.bodies.findIndex((body) => JSON.stringify(body.messages).includes("NEXT"));
    if (what !== "停着的时候整理，只有一跑") { expect(next).toBe(at + 1); opensTheSame(one, at); }
    for (const words of ['"ONE"', "SUMMARY 1"]) expect(JSON.stringify(one.bodies[next]!.messages)).toContain(words);
    expect(JSON.stringify(one.bodies[next]!.messages).includes(heading)).toBe(stays === true);
    also?.(JSON.stringify(one.bodies[next]!.messages));
    // A second compaction starts from there, and the Run after it from that one. Behind words that stay there is nothing more to take.
    const compactions = stays ? 1 : 2;
    expect(given).toHaveLength(compactions);
    const second = one.bodies.length - 1;
    await settle();
    await round("LAST", []);
    opensTheSame(one, second);
    expect(last().match(/SUMMARY \d/g)).toEqual([`SUMMARY ${String(compactions)}`]);
    expect(last().includes(heading)).toBe(stays === true);
    expect(one.refused).toEqual([]);
    if (refs.length > 0) {
      // Withdrawn afterwards: what was made from it goes, and neither it nor its text comes back.
      for (const ref of refs) await one.runtime.resources.revoke(ref);
      await round("AFTER", []);
      expect(last()).toMatch(/ONE[^]*NEXT[^]*LAST[^]*AFTER/);
      expect(last()).not.toContain("SUMMARY");
      expect(last()).not.toContain(heading);
    }
  }, { binds: protocol === "anthropic-compatible", objectiveVerifiers: { done: () => ({ status: left.shift() ?? "met" }) } });
}, 30_000);

it.each(PROTOCOLS)("后一次整理只拿走前一次留着的长文件：前一次拿走的不跟着回来（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    let summaries = 0;
    const compactor = () => Promise.resolve(`SUMMARY ${String(++summaries)}`), bytes = new TextEncoder().encode("LONG STORY ".repeat(500));
    const stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label: "told" });
    stage.write(bytes);
    const mount = { textResources: [{ ref: stage.publish().ref, as: "original" as const, stays: "doc" }] };
    const round = async (said: string, names: string, mounted: object, compactAt = 0) => {
      let results = 0;
      await one.run(said, reads(names).map(({ thinking: _none, ...reply }) => reply), { compactor, agent: { toolNames: ["read"], ...mounted } }, (event, control) => { if (event.type === "tool-result" && ++results === compactAt) control.compact(); });
    };
    await round("ONE", "ab", { mount });
    await round("TWO", "abcdabcd", { mount }, 7);
    expect(JSON.stringify(one.bodies.at(-1)!.messages)).toMatch(/ONE[^]*LONG STORY[^]*SUMMARY 1/);
    // Nothing mounts it now. What the first compaction took lies behind it in the same Run, and stays gone.
    await round("THREE", "abc", {}, 2);
    const at = one.bodies.length - 1, last = JSON.stringify(one.bodies[at]!.messages);
    expect(last).toMatch(/ONE[^]*SUMMARY 2/);
    expect(last).not.toMatch(/LONG STORY|SUMMARY 1/);
    await round("FOUR", "", {});
    opensTheSame(one, at);
  });
});

/** Letters that arrive for a Run whose window has no room for all of them. */
const ROOMS: Record<string, { readonly letters: Readonly<Record<string, number>>; readonly left: string; readonly window: number; readonly results: number; readonly compactAt?: number }> = {
  // A fairly full session, a long result to read, and many steps that compact by themselves.
  "快满的会话里到了一封长信，放不下": { letters: { "LETTER ONE": 1_300 }, left: "LETTER ONE", window: 9_000, results: 16 },
  // The compaction stops right behind the one that fitted.
  "两封信只放得下第二封": { letters: { "LETTER ONE": 1_450, "LETTER TWO": 500 }, left: "LETTER ONE", window: 5_000, results: 3, compactAt: 2 },
  "多大的窗口都放不下的一封": { letters: { "LETTER ONE": 1_450 }, left: "LETTER ONE", window: 3_000, results: 12 },
};
it.each(PROTOCOLS.flatMap((protocol) => Object.keys(ROOMS).flatMap((what) => (["同一个进程", "重启过"] as const).map((between) => [what, protocol, between] as const))))(
  "这一跑没看见的信不算拿走：排在这一跑后面，下一跑正好有一份（%s，%s，%s）", async (what, protocol, between) => {
  const { letters, left, window, results, compactAt = 0 } = ROOMS[what]!, words = Object.keys(letters);
  await bench(protocol, async (one) => {
    const given: string[] = [], compactor = (input: object) => { given.push(JSON.stringify(input)); return Promise.resolve(`SUMMARY ${String(given.length)}`); };
    const settle = async () => { if (between === "重启过") await one.restart(); }, tight = { windowTokens: window, compactAboveTokens: Math.floor(window * 0.8) };
    const pending = async () => (await sessionCommands(one.session).pendingInjections()).length;
    const count = (text: string, part: string) => text.split(part).length - 1, requests = (from: number) => one.bodies.slice(from).map((body) => JSON.stringify(body.messages));
    const steps = Array.from({ length: results }, (_, at): Reply => ({ text: `Step ${String(at)}. ${"on and on ".repeat(window / 90)}`, calls: [["read", { path: `${"abcd"[at % 4]!}.txt` }]] }));
    if (what.startsWith("快满")) for (let at = 0; at < 6; at += 1) await one.run(`BEFORE ${String(at)}`, [{ text: "an answer ".repeat(300) }], { compactor, context: tight });
    for (const [name, size] of Object.entries(letters)) await letter(one, `${name} ${"alpha beta ".repeat(size)}`);
    const from = one.bodies.length, before = given.length;
    let seen = 0;
    await one.run("GO ON", steps, { compactor, context: tight }, (event, control) => { if (event.type === "tool-result" && ++seen === compactAt) control.compact(); });
    // The Run works without it. Nobody is told it was read: not the model, not a summary.
    expect(given.length).toBeGreaterThan(before);
    expect([...requests(from), ...given].some((text) => text.includes(left))).toBe(false);
    for (const name of words) if (name !== left) expect(requests(from)[0]).toContain(name);
    const { user } = (await one.session.conversation()).turns.at(-1)!;
    expect(user.filter((message) => message.source === "peer").map(({ text, unread }) => [text.slice(0, 10), unread ?? false])).toEqual(words.map((name) => [name, name === left]).sort((a, b) => Number(a[1]) - Number(b[1])));
    // Accepted all the same: it waits for nobody, and starts nothing again.
    expect(await pending()).toBe(0);
    const last = one.bodies.length - 1, compactions = given.length;
    await settle();
    // Room enough: it is news behind all that Run said, once, and stays there.
    await one.run("NEXT", [], { compactor, context: { windowTokens: 100_000 } });
    opensTheSame(one, last);
    await settle();
    await one.run("LAST", [], { compactor, context: { windowTokens: 100_000 } });
    opensTheSame(one, last + 1);
    const text = JSON.stringify(one.bodies.at(-1)!.messages);
    expect(text).toMatch(new RegExp(`GO ON[^]*${left}[^]*NEXT[^]*LAST`));
    expect(count(text, left)).toBe(1);
    for (const name of words) if (name !== left) expect(count(text, name)).toBe(0);
    expect(given).toHaveLength(compactions);
    // Too little room again: then it goes into a summary, as anything else that was read, and does not come back whole.
    await settle();
    await one.run("SMALL", [], { compactor, context: tight });
    expect(given.slice(compactions).join()).toContain(left);
    expect(requests(-1).join()).not.toContain(left);
    expect(await pending()).toBe(0);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible", lines: 20 });
}, 30_000);

it.each(PROTOCOLS.flatMap((protocol) => [2, 3].flatMap((many) => ["停着的时候", "下一跑开场自己压"].map((when) => [String(many), protocol, when] as const))))(
  "%s 封都没读到的信，整理停在它们中间：拿走哪封算哪封，别的一封不丢、一封不重（%s，%s）", async (many, protocol, when) => {
  await bench(protocol, async (one) => {
    const given: string[] = [], compactor = (input: { readonly older: unknown; readonly retained?: unknown }) => { given.push(JSON.stringify([input.older, input.retained])); return Promise.resolve(`SUMMARY ${String(given.length)}`); };
    const names = ["LETTER ONE", "LETTER TWO", "LETTER THREE"].slice(0, Number(many)), agent = { toolNames: ["read"] };
    for (const [at, name] of names.entries()) await letter(one, `${name} ${"alpha beta ".repeat(at === 0 ? 1_440 : 800)}`);
    const full = { windowTokens: 5_000, compactAboveTokens: 4_990 };
    await one.run(`ONE ${"task ".repeat(2_600)}`, [], { compactor, agent, context: full });
    const { user } = (await one.session.conversation()).turns[0]!;
    expect(user.filter((message) => message.unread).map((message) => message.text.slice(0, 9))).toEqual(names.map((name) => name.slice(0, 9)));
    if (when === "停着的时候") {
      const { ref: rootRef } = await one.runtime.workspace.authorize({ path: join(one.dir, "project") });
      expect(await one.runtime.compactSession({ session: one.session, rootRef, compactor, start: { protocol, model: "m", ...one.at }, agent, context: { keepTailRatio: 0.3 } })).toMatchObject({ status: "compacted" });
    }
    await one.run("TWO", [], { compactor, agent, context: when === "停着的时候" ? {} : { windowTokens: 24_000, compactAboveTokens: 11_000 } });
    expect(given).toHaveLength(1);
    const taken = names.map((name) => given[0]!.includes(name));
    // The cut fell between them, or this shows nothing.
    expect([taken[0], taken.at(-1)]).toEqual([true, false]);
    const at = one.bodies.length - 1, held = () => names.map((name) => JSON.stringify(one.bodies.at(-1)!.messages).split(`${name} `).length - 1);
    expect(held()).toEqual(taken.map((gone) => gone ? 0 : 1));
    await one.run("THREE", [], { compactor, agent });
    opensTheSame(one, at);
    expect(held()).toEqual(taken.map((gone) => gone ? 0 : 1));
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible", lines: 4 });
}, 30_000);

it.each(PROTOCOLS)("按 App 的上限切成几段的长文件，整理停在两段中间：只拿走前面几段，下一跑接得上同一份（%s）", async (protocol) => {
  const cuts = new Set<number>();
  for (const keepTailRatio of [0.2, 0.35, 0.5, 0.65, 0.8]) await bench(protocol, async (one) => {
    let summaries = 0;
    const compactor = () => Promise.resolve(`SUMMARY ${String(++summaries)}`), agent = { toolNames: ["read"] };
    const parts = ["PART-A ", "PART-B ", "PART-C ", "PART-D "], bytes = new TextEncoder().encode(parts.map((part) => part.repeat(143).slice(0, 1_000)).join(""));
    const stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label: "told" });
    stage.write(bytes);
    await one.run("ONE", [], { compactor, agent: { ...agent, mount: { textResources: [{ ref: stage.publish().ref, as: "original", stays: "doc" }] } } });
    let results = 0;
    await one.run("TWO", [..."ab"].map((name) => ({ calls: [["read", { path: `${name}.txt` }]] })), { compactor, agent, context: { keepTailRatio } }, (event, control) => { if (event.type === "tool-result" && ++results === 2) control.compact(); });
    const at = one.bodies.length - 1, text = JSON.stringify(one.bodies[at]!.messages), left = parts.filter((part) => text.includes(part.repeat(20)));
    cuts.add(left.length);
    await one.run("THREE", [], { compactor, agent });
    opensTheSame(one, at);
  }, { lines: 4, config: { context: { maxUntrustedChars: 1_000 } } });
  // Somewhere on the way the cut fell between two parts.
  expect([...cuts].some((left) => left > 0 && left < 4)).toBe(true);
});

it.each(PROTOCOLS.flatMap((protocol) => (["同一个进程", "重启过"] as const).map((between) => [protocol, between] as const)))(
  "人回答过的那一步整理时整步留着：问之前说的那句也在，后面想过的一段不少（%s，%s）", async (protocol, between) => {
  const thinks = between === "同一个进程", params = !thinks ? {} : protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  await bench(protocol, async (one) => {
    const compactor = () => Promise.resolve("SUMMARY"), agent = { toolNames: ["read", "ask-user"] };
    const ask: Reply = { thinking: "THOUGHT ask", text: "BEFORE THE QUESTION.", calls: [["ask-user", { why: "to go on", questions: [{ prompt: "Which colour?", options: ["TEAL", "AMBER"] }] }]] };
    let results = 0;
    const asked = new Set<string>();
    await one.run("ONE", [ask, ...reads("abcd")].map(({ thinking, ...reply }) => thinks ? { thinking: thinking!, ...reply } : reply), { params, compactor, agent }, (event, control) => {
      if (event.type === "awaiting-input" && !asked.has(event.pendingRef.id)) {
        asked.add(event.pendingRef.id);
        void one.runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }] });
      }
      if (event.type === "tool-result" && ++results === 4) control.compact();
    });
    const at = one.bodies.length - 1, last = JSON.stringify(one.bodies[at]!.messages);
    expect(last).toMatch(/BEFORE THE QUESTION\.[^]*Which colour\?[^]*TEAL[^]*SUMMARY/);
    if (between === "重启过") await one.restart();
    await one.run("TWO", [], { params, compactor, agent });
    opensTheSame(one, at);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible" });
});

it.each(PROTOCOLS)("重启过以后，回答过的那一步改用数据说，再整理时问之前说的那句也还在（%s）", async (protocol) => {
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const };
  await bench(protocol, async (one) => {
    const compactor = () => Promise.resolve("SUMMARY"), agent = { toolNames: ["read", "ask-user"] };
    const ask: Reply = { thinking: "THOUGHT ask", text: "BEFORE THE QUESTION.", calls: [["ask-user", { why: "to go on", questions: [{ prompt: "Which colour?", options: ["TEAL", "AMBER"] }] }]] };
    const asked = new Set<string>();
    await one.run("ONE", [ask, ...reads("a")], { params, compactor, agent }, (event) => {
      if (event.type !== "awaiting-input" || asked.has(event.pendingRef.id)) return;
      asked.add(event.pendingRef.id);
      void one.runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }] });
    });
    await one.restart();
    let results = 0;
    await one.run("TWO", reads("abcd"), { params, compactor, agent }, (event, control) => { if (event.type === "tool-result" && ++results === 3) control.compact(); });
    const at = one.bodies.length - 1;
    // The thinking did not outlive the process, so the step is told as data; the sentence in front of it stays with it.
    expect(JSON.stringify(one.bodies[at]!.messages)).toMatch(/BEFORE THE QUESTION\.[^]*historical context-data[^]*Which colour\?[^]*TEAL[^]*SUMMARY/);
    await one.run("THREE", [], { params, compactor, agent });
    opensTheSame(one, at);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible", lines: 8 });
});

it.each(PROTOCOLS)("停着的时候整理，停在一句话和它的调用中间：那一步改用数据说，要回传思考的端点不会拒收（%s）", async (protocol) => {
  const params = protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" as const }, split = new Set<boolean>();
  for (const keepTailRatio of [0.1, 0.2, 0.25, 0.3, 0.4, 0.5]) for (const ends of [{ thinking: "THOUGHT end", text: "Done." }, { text: "Done." }]) await bench(protocol, async (one) => {
    const compactor = () => Promise.resolve("SUMMARY"), agent = { toolNames: ["read"] };
    const steps = [..."abcd"].map((name): Reply => ({ thinking: `THOUGHT ${name}`, text: `Reading ${name}.${" word".repeat(100)}`, calls: [["read", { path: `${name}.txt` }]] }));
    await one.run("ONE", [...steps, ends], { params, compactor, agent });
    const { ref: rootRef } = await one.runtime.workspace.authorize({ path: join(one.dir, "project") });
    expect(await one.runtime.compactSession({ session: one.session, rootRef, compactor, start: { protocol, model: "m", ...one.at }, agent, context: { keepTailRatio } })).toMatchObject({ status: "compacted" });
    const at = one.bodies.length;
    await one.run("TWO", [steps[0]!], { params, compactor, agent });
    expect(one.refused).toEqual([]);
    expect(pendingTools(JSON.stringify(one.bodies[at]))).toBe(false);
    split.add(JSON.stringify(one.bodies[at]!.messages).includes("[historical tool-result"));
    const last = one.bodies.length - 1;
    await one.run("THREE", [], { params, compactor, agent });
    opensTheSame(one, last);
    expect(one.refused).toEqual([]);
  }, { binds: protocol === "anthropic-compatible", replays: protocol === "openai-compatible", lines: 20 });
  // Some of the cuts did fall between the two, or this shows nothing.
  expect(split).toContain(true);
}, 30_000);

it.each([["两份都切成几段的长文件", ["goal", "doc"], 3], ["名字里有两个冒号", ["app::goal", "app::doc"], 1]] as const)("%s：这一跑压过之后，下一跑两份都在，一段不少", async (_what, names, many) => {
  await bench("anthropic-compatible", async (one) => {
    const compactor = () => Promise.resolve("SUMMARY"), agent = { toolNames: ["read"] }, marks = names.flatMap((name) => Array.from({ length: many }, (_, part) => `<${name} ${String(part)}>`));
    const textResources = await Promise.all(names.map(async (name) => {
      const bytes = new TextEncoder().encode(marks.filter((mark) => mark.startsWith(`<${name} `)).map((mark) => mark.repeat(100).slice(0, 1_000)).join(""));
      const stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label: "told" });
      stage.write(bytes);
      return { ref: (await stage.publishDurable()).ref, as: "original" as const, stays: name };
    }));
    let results = 0;
    const held = () => marks.map((mark) => JSON.stringify(one.bodies.at(-1)!.messages).includes(mark.repeat(20)));
    await one.run("ONE", reads("abcdab").map(({ thinking: _none, ...reply }) => reply), { compactor, agent: { ...agent, mount: { textResources } } }, (event, control) => { if (event.type === "tool-result" && ++results === 5) control.compact(); });
    expect(JSON.stringify(one.bodies.at(-1)!.messages)).toContain("SUMMARY");
    expect(held()).toEqual(marks.map(() => true));
    const at = one.bodies.length - 1;
    await one.restart();
    await one.run("TWO", [], { compactor, agent });
    opensTheSame(one, at);
    expect(held()).toEqual(marks.map(() => true));
  }, { config: { context: { maxUntrustedChars: 1_000 } } });
});
