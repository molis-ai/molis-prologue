import { expect, it, vi } from "vitest";
import { createLocalMemoryAuthority, type ContextCompactor, type ExactRef, type ModelEvent } from "../src/index.js";
import { kinds, lab, type Lab, type RoundOptions, type Step } from "./keep-going-lab.js";
import { bench } from "./support/scripted-provider.js";

vi.setConfig({ testTimeout: 60_000 });

/** 存下几份摘录、收回其中一份的来源以后，下一跑看到的：别的几份不动，放回来的那一段是完整的，什么也不会不声不响地不见。 */
const read = (...paths: string[]): Step => paths.map((path) => ({ name: "read", args: { path } }));
const huge = (tag: string): string => `${tag}-HEAD\n${`${tag} line\n`.repeat(9_000)}${tag}-TAIL`;
const files = { "one.txt": huge("ONE"), "two.txt": huge("TWO"), "six.txt": huge("SIX"), "small.txt": "SMALL-FACT", "c.txt": "small c", "a.txt": (`${"AAAA ".repeat(25)}\n`).repeat(90) };
/** Picks the first words of each large file. */
const picks: ContextCompactor = ({ older }) => Promise.resolve({ excerpts: ["ONE", "TWO", "SIX"].flatMap((tag) => {
  const record = older.findIndex((row) => row.text.includes(`${tag}-HEAD`));
  return record < 0 ? [] : [{ record, text: `${tag}-HEAD` }];
}) });
const roomy: RoundOptions = { window: 1_000_000, above: 900_000, keepTailRatio: 0.001, compactor: picks };
type Message = { readonly role: string; readonly content: unknown; readonly tool_calls?: readonly { readonly id: string }[]; readonly tool_call_id?: string };
const messagesOf = (body: string): readonly Message[] => (JSON.parse(body) as { messages: Message[] }).messages;
const times = (text: string, part: string): number => text.split(part).length - 1;
/** Collects what may be taken back, and compacts when that many results are in. */
function watch(refs: ExactRef<"resource">[], compactAt = Infinity): NonNullable<RoundOptions["onEvent"]> {
  let results = 0;
  return (event, control) => {
    if (event.type !== "tool-result") return;
    if (event.resourceRef) refs.push(event.resourceRef);
    if (++results === compactAt) control.compact();
  };
}
/** What a provider checks: every call answered right behind it, every result behind its call. */
function unpaired(body: string): string[] {
  const bad: string[] = [];
  let open = new Set<string>();
  for (const message of messagesOf(body)) {
    if (message.role === "tool") { if (!open.delete(message.tool_call_id!)) bad.push(`result ${message.tool_call_id!} without its call`); continue; }
    for (const id of open) bad.push(`call ${id} without its result`);
    open = new Set(message.tool_calls?.map((call) => call.id));
  }
  for (const id of open) bad.push(`call ${id} without its result`);
  return bad;
}
/** Compacts what was said so far: while a next Run works, or with the session at rest. */
async function compacts({ round, compactNow }: Lab, how: "running" | "idle"): Promise<void> {
  if (how === "idle") expect((await compactNow(roomy)).status).toBe("compacted");
  else expect(kinds(await round("compacting", "COMPACTING TASK", [read("c.txt"), read("c.txt")], { ...roomy, onEvent: watch([], 1) }))).toContain("compacted");
}

it.each((["running", "idle"] as const).flatMap((how) => [0, 1, 2].map((which) => [how, which] as const)))("一步里同时读的几份各摘一句（%s），收回第 %i 份：放回来的调用和结果成对，别的摘录还在", async (how, which) => {
  await lab(async (one) => {
    const refs: ExactRef<"resource">[] = [];
    await one.round("one", "FIRST TASK", [read("one.txt", "two.txt"), read("six.txt"), read("a.txt")], { ...roomy, onEvent: watch(refs) });
    await compacts(one, how);
    await one.runtime().resources.revoke(refs[which]!);
    await one.round("three", "THIRD TASK", [], roomy);
    const body = one.bodies.at(-1)!;
    expect(unpaired(body)).toEqual([]);
    for (const [at, tag] of ["ONE", "TWO", "SIX"].entries()) expect(body.includes(`${tag}-HEAD`), tag).toBe(at !== which);
  }, { files, toolNames: ["read", "read-resource"] });
});

it("一步里又读又发信，后面一份摘录作废再压一次：发过信的那一行始终在", async () => {
  let sent = 0;
  await lab(async (one) => {
    const refs: ExactRef<"resource">[] = [], lines = () => times(one.bodies.at(-1)!, "tool-receipt");
    await one.round("one", "FIRST TASK", [[...read("one.txt"), { name: "send-mail", args: { to: "bob" } }], read("two.txt"), read("six.txt"), read("a.txt")], { ...roomy, onEvent: watch(refs) });
    await compacts(one, "running");
    expect(lines()).toBe(1);
    await one.runtime().resources.revoke(refs[1]!);
    await one.round("three", "THIRD TASK", [read("c.txt"), read("c.txt")], { ...roomy, compactor: () => Promise.resolve("SUMMARY"), onEvent: watch([], 1) });
    expect(one.bodies.at(-1)).toContain("SUMMARY");
    expect(lines()).toBe(1);
    expect(sent).toBe(1);
  }, { files, toolNames: ["read", "read-resource", "send-mail"], tools: [{ registration: { name: "send-mail", description: "send", effectKind: "external_send", timeoutMs: 5_000, parameters: { type: "object", properties: { to: { type: "string" } } } },
    run: ({ args }) => { sent += 1; return Promise.resolve(`SENT TO ${String(args.to)}`); } }] });
});

it("一步里读了两份又发信，先后收回两份、中间压过：调用和结果始终成对，别的摘录和发过信都还在", async () => {
  let sent = 0;
  await lab(async (one) => {
    const refs: ExactRef<"resource">[] = [];
    const now = (body: string) => ({ unpaired: unpaired(body), heads: ["ONE", "TWO", "SIX"].filter((tag) => body.includes(`${tag}-HEAD`)), mail: body.includes("SENT TO bob"), failed: /outcome[\\":]+failed/u.test(body) });
    await one.round("one", "FIRST TASK", [read("six.txt"), [...read("one.txt"), { name: "send-mail", args: { to: "bob" } }, ...read("two.txt")]], { ...roomy, onEvent: watch(refs) });
    await one.runtime().resources.revoke(refs[2]!);
    expect((await one.compactNow(roomy)).status).toBe("compacted");
    await one.round("two", "SECOND TASK", [], roomy);
    expect(now(one.bodies.at(-1)!)).toEqual({ unpaired: [], heads: ["ONE", "SIX"], mail: true, failed: false });
    await one.runtime().resources.revoke(refs[1]!);
    await one.round("three", "THIRD TASK", [], roomy);
    expect(now(one.bodies.at(-1)!)).toEqual({ unpaired: [], heads: ["SIX"], mail: true, failed: false });
    expect(sent).toBe(1);
  }, { files, toolNames: ["read", "read-resource", "send-mail"], tools: [{ registration: { name: "send-mail", description: "send", effectKind: "external_send", timeoutMs: 5_000, parameters: { type: "object", properties: { to: { type: "string" } } } },
    run: ({ args }) => { sent += 1; return Promise.resolve(`SENT TO ${String(args.to)}`); } }] });
});

it.each([false, true])("说要留的记忆压过以后，不管有没有一段放回来（%s），下一跑看得到而且只有一份", async (revoke) => {
  await lab(async (one) => {
    const { ref } = await one.runtime().memory.write({ scope: "app", owner: "keep-going.example", text: "MEMORY AMBER", origin: "settings" });
    const refs: ExactRef<"resource">[] = [];
    const of: RoundOptions = { ...roomy, agent: { memory: { consumer: "agent", currentScene: "general", readMode: "explicit", stays: true, pinned: [ref] } } };
    await one.round("one", "FIRST TASK", [read("one.txt"), read("two.txt")], { ...of, onEvent: watch(refs) });
    expect((await one.compactNow(of)).status).toBe("compacted");
    if (revoke) await one.runtime().resources.revoke(refs[1]!);
    await one.round("two", "SECOND TASK", [], of);
    expect(times(one.bodies.at(-1)!, "MEMORY AMBER")).toBe(1);
  }, { files, toolNames: ["read", "read-resource"], runtime: { memoryAuthority: createLocalMemoryAuthority() } });
});

it("同一条记忆说过两次、都压掉了，前一次的那一段放回来：说过的那条仍在请求里，只有一份", async () => {
  await lab(async (one) => {
    const { ref } = await one.runtime().memory.write({ scope: "app", owner: "keep-going.example", text: "MEMORY AMBER", origin: "settings" });
    const refs: ExactRef<"resource">[] = [];
    const pins: RoundOptions = { ...roomy, agent: { memory: { consumer: "agent", currentScene: "general", readMode: "explicit", stays: true, pinned: [ref] } } };
    await one.round("one", "FIRST TASK", [read("a.txt")], pins);
    expect((await one.compactNow({ ...pins, compactor: one.summarize })).status).toBe("compacted");
    await one.round("two", "SECOND TASK", [read("one.txt")], { ...roomy, onEvent: watch(refs) });
    await one.round("three", "THIRD TASK", [read("two.txt")], pins);
    expect(times(one.bodies.at(-1)!, "MEMORY AMBER")).toBe(1);
    expect((await one.compactNow(pins)).status).toBe("compacted");
    await one.runtime().resources.revoke(refs[0]!);
    await one.round("four", "FOURTH TASK", [], pins);
    expect(times(one.bodies.at(-1)!, "MEMORY AMBER")).toBe(1);
  }, { files, toolNames: ["read", "read-resource"], runtime: { memoryAuthority: createLocalMemoryAuthority() } });
});

it("同一个名字说过两版，旧的那一版跟着放回来时，新的那一版也回来，排在它后面", async () => {
  await lab(async (one) => {
    const goal = (words: string): Pick<RoundOptions, "agent"> => {
      const bytes = new TextEncoder().encode(words), stage = one.runtime().resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label: "goal" });
      stage.write(bytes);
      return { agent: { mount: { textResources: [{ ref: stage.publish().ref, as: "original" as const, stays: "goal" }] } } };
    };
    const refs: ExactRef<"resource">[] = [];
    await one.round("one", "FIRST TASK", [read("one.txt")], { ...roomy, ...goal("GOAL V1"), onEvent: watch(refs) });
    await one.round("two", "SECOND TASK", [read("two.txt")], { ...roomy, ...goal("GOAL V2"), onEvent: watch(refs) });
    expect((await one.compactNow(roomy)).status).toBe("compacted");
    await one.runtime().resources.revoke(refs[0]!);
    await one.round("three", "THIRD TASK", [], roomy);
    const body = one.bodies.at(-1)!;
    expect(body).toContain("TWO-HEAD");
    expect(body.indexOf("GOAL V1")).toBeGreaterThan(-1);
    expect(body.indexOf("GOAL V2")).toBeGreaterThan(body.indexOf("GOAL V1"));
  }, { files, toolNames: ["read", "read-resource"] });
});

it("摘的是正在跑的这一跑调用工具之前说的话：下一跑还排在那句任务后面", async () => {
  await bench("openai-compatible", async (one) => {
    const plan: ContextCompactor = ({ older }) => Promise.resolve({ excerpts: older.flatMap((row, record) => row.text.includes("PLAN: check b first") ? [{ record, text: "PLAN: check b first" }] : []) });
    const of = { compactor: plan, context: { windowTokens: 1_000_000, compactAboveTokens: 900_000, keepTailRatio: 0.001 } };
    await one.run("FIRST TASK", [{ text: "Hello. ".repeat(600) }], of);
    let results = 0;
    await one.run("SECOND TASK", [{ text: "PLAN: check b first", calls: [["read", { path: "b.txt" }]] }, { text: "x", calls: [["read", { path: "c.txt" }]] }, { text: "y", calls: [["read", { path: "d.txt" }]] }], of,
      (event, control) => { if (event.type === "tool-result" && ++results === 2) control.compact(); });
    const order = () => one.bodies.at(-1)!.messages.flatMap((message) => /(?:FIRST|SECOND|THIRD) TASK|PLAN: check b first/u.exec(JSON.stringify(message))?.[0] ?? []);
    expect(order()).toEqual(["FIRST TASK", "SECOND TASK", "PLAN: check b first"]);
    await one.run("THIRD TASK", [], of);
    expect(order()).toEqual(["FIRST TASK", "SECOND TASK", "PLAN: check b first", "THIRD TASK"]);
  }, { lines: 12_000 });
});

it("后一跑放不下、丢掉旧内容再存一次：前一跑的摘录还在原来的位置，来源也还记着", async () => {
  await lab(async (one) => {
    const refs: ExactRef<"resource">[] = [];
    await one.round("one", "FIRST TASK", [read("a.txt"), read("one.txt")], { ...roomy, onEvent: watch(refs) });
    await one.round("two", "SECOND TASK", [read("a.txt"), read("two.txt")], { ...roomy, onEvent: watch(refs) });
    await compacts(one, "running");
    const seen = await one.round("four", "FOURTH TASK", Array.from({ length: 5 }, () => read("a.txt")), { window: 12_000, above: 9_000, compactor: () => Promise.reject(new Error("offline")) });
    expect(seen.some((event) => event.type === "compacted" && event.withoutSummary)).toBe(true);
    await one.restart();
    await one.round("five", "FIFTH TASK", [], roomy);
    const order = ["FIRST TASK", "ONE-HEAD", "SECOND TASK", "TWO-HEAD", "COMPACTING TASK", "earlier-content-released", "FIFTH TASK"].map((words) => one.bodies.at(-1)!.indexOf(words));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((left, right) => left - right));
    await one.runtime().resources.revoke(refs[0]!);
    await one.round("six", "SIXTH TASK", [], roomy);
    expect(one.bodies.at(-1)).not.toContain("ONE-HEAD");
    expect(one.bodies.at(-1)).toContain("TWO-HEAD");
  }, { files, toolNames: ["read", "read-resource"] });
});

it("停着整理把上一份摘要并进新的一份：上一份的来源还记着，收回它，新的一份也不再用", async () => {
  await lab(async (one) => {
    const refs: ExactRef<"resource">[] = [];
    await one.round("one", "FIRST TASK", [read("one.txt"), read("a.txt")], { ...roomy, onEvent: watch(refs) });
    const summary: RoundOptions = { ...roomy, compactor: one.summarize };
    expect((await one.compactNow(summary)).status).toBe("compacted");
    await one.round("two", "SECOND TASK", [read("a.txt"), read("c.txt")], summary);
    expect((await one.compactNow(summary)).status).toBe("compacted");
    await one.round("three", "THIRD TASK", [], summary);
    expect(one.bodies.at(-1)).toContain("summary-2");
    await one.runtime().resources.revoke(refs[0]!);
    await one.round("four", "FOURTH TASK", [], summary);
    expect(one.bodies.at(-1)).not.toContain("summary-");
    expect(one.bodies.at(-1)).toContain("AAAA");
  }, { files, toolNames: ["read", "read-resource"] });
});

it("一步里有一份收回了，压缩照样收走这一步：同一步的另一份交给了摘要，下一跑不会不声不响地少了它", async () => {
  await lab(async (one) => {
    const refs: ExactRef<"resource">[] = [], given: string[] = [];
    const compactor: ContextCompactor = ({ older }) => { given.push(older.map((row) => row.text).join("\n")); return Promise.resolve("SUMMARY"); };
    let results = 0;
    const seen: ModelEvent[] = await one.round("one", "FIRST TASK", [read("one.txt", "small.txt"), read("a.txt"), read("c.txt"), read("c.txt")], { ...roomy, compactor, onEvent: (event, control) => {
      if (event.type !== "tool-result") return;
      if (event.resourceRef) refs.push(event.resourceRef);
      results += 1;
      if (results === 3) { control.pause(); void one.runtime().resources.revoke(refs[0]!).then(() => { control.resume(); }); }
      if (results === 4) control.compact();
    } });
    expect(kinds(seen)).toContain("compacted");
    const still = one.bodies.at(-1)!.includes("SMALL-FACT");
    await one.round("two", "SECOND TASK", [], { ...roomy, compactor });
    expect(one.bodies.at(-1)).toContain("SUMMARY");
    expect(still ? one.bodies.at(-1) : given.join()).toContain("SMALL-FACT");
  }, { files, toolNames: ["read", "read-resource"] });
});
