import { expect, it } from "vitest";
import { createSameModelCompactor, type ContextCompactor, type DynamicTool, type ModelEvent } from "../src/index.js";
import { kinds, lab, type Lab, type RoundOptions, type Step } from "./keep-going-lab.js";

/** 整理好的交给下一轮：整份能用才用，不能用就从原始记录开；收起来的时候，没看过的、没结局的、还在跑的都不算完。 */
const file = (tag: string): string => (`${tag} `.repeat(25) + "\n").repeat(90);
const huge = (tag: string): string => `${tag}-HEAD\n${`${tag} line\n`.repeat(9_000)}${tag}-TAIL`;
const files = { "a.txt": file("AAAA"), "b.txt": file("BBBB"), "c.txt": "small c", "big.txt": huge("HUGE") };
const read = (...paths: string[]): Step => paths.map((path) => ({ name: "read", args: { path } }));
const tool = (name: string, effectKind: "exec" | "external_send", run: (args: Readonly<Record<string, unknown>>) => string): DynamicTool =>
  ({ registration: { name, description: name, effectKind, timeoutMs: 5_000, parameters: { type: "object", properties: { n: { type: "integer" }, to: { type: "string" } } } },
    run: ({ args }) => Promise.resolve(run(args)) });
const roomy: RoundOptions = { window: 1_000_000, above: 900_000 };
/** Compacts once, by its own request, when the third result is in. */
const afterThree = (): NonNullable<RoundOptions["onEvent"]> => {
  let results = 0;
  return (event, control) => { if (event.type === "tool-result" && ++results === 3) control.compact(); };
};
const sameModel = ({ runtime, target }: Pick<Lab, "runtime" | "target">): ContextCompactor =>
  (request) => createSameModelCompactor({ sessions: () => runtime().sessions, target })(request);

it("换了角色或挂的资产不同，上一份摘要不交给它，从原始记录开", async () => {
  await lab(async ({ round, bodies, runtime }) => {
    const { ref: a } = runtime().characters.create({ id: "a", name: "A", role: "Negotiator" });
    const { ref: b } = runtime().characters.create({ id: "b", name: "B", role: "Public writer" });
    runtime().artifacts.registerType({ name: "note", revertible: true });
    const { ref: note } = await runtime().artifacts.create({ type: "note", title: "UNRELEASED-PLAN" });
    const as = (agent: NonNullable<RoundOptions["agent"]>): RoundOptions => ({ window: 1_000_000, above: 900_000, agent });
    await round("one", "Compare.", [read("a.txt"), read("b.txt"), read("c.txt")], { ...as({ characterRef: a }), onEvent: afterThree() });
    await round("same", "Go on.", [], as({ characterRef: a }));
    expect(bodies.at(-1)).toContain("summary-1");
    expect(bodies.at(-1)).not.toContain("AAAA AAAA");
    for (const other of [{ characterRef: b }, { characterRef: a, mount: { artifacts: [note.id] } }]) {
      await round(JSON.stringify(other), "Go on.", [], as(other));
      expect(bodies.at(-1)).not.toContain("summary-1");
      expect(bodies.at(-1)).toContain("AAAA AAAA");
    }
  }, { files, toolNames: ["read"] });
});

/** The stored whole of the long result in these events. */
const storedOf = (seen: readonly ModelEvent[]) => seen.flatMap((event) => event.type === "tool-result" && event.resourceRef ? [event.resourceRef] : [])[0]!;
const sent = (body: string): string => JSON.stringify((JSON.parse(body) as { messages: unknown[] }).messages).slice(0, -1);
const wide: RoundOptions = { window: 1_000_000, above: 900_000 };

it.each(["过了保存期，已经清掉", "重启过"])("长结果的整份读不到了（%s）：不算收回，盖住它的摘要照样用，没盖住的那一截一个字不变", async (how) => {
  await lab(async ({ round, bodies, runtime, restart }) => {
    const first = await round("one", "Look into it.", [read("big.txt"), read("a.txt"), read("c.txt")], { ...wide, onEvent: afterThree() });
    const second = await round("two", "Again.", [read("big.txt")], wide);
    const before = bodies.at(-1)!;
    expect(before).toContain("summary-1");
    expect(before).toContain("HUGE-HEAD");
    if (how === "重启过") await restart();
    else {
      for (const seen of [first, second]) runtime().resources.expireAt(storedOf(seen), (await runtime().readClock()).wallTimeMs);
      expect((await runtime().collectResources()).purged).toHaveLength(2);
    }
    await round("three", "Go on.", [], wide);
    expect(sent(bodies.at(-1)!).startsWith(sent(before))).toBe(true);
  }, { files, toolNames: ["read", "read-resource"] });
});

it.each(["整份还在", "先清掉过整份", "先重启过、又清掉过整份"])("长结果被收回了：摘要和那一截都不再出现，重启也不会回来（%s）", async (how) => {
  await lab(async ({ round, bodies, runtime, restart }) => {
    const big = storedOf(await round("one", "Look into it.", [read("big.txt"), read("a.txt"), read("c.txt")], { ...wide, onEvent: afterThree() }));
    if (how.includes("重启")) await restart();
    if (how !== "整份还在") {
      runtime().resources.expireAt(big, (await runtime().readClock()).wallTimeMs);
      await runtime().collectResources();
    }
    await runtime().resources.revoke(big);
    for (const key of ["two", "three"]) {
      await round(key, "Go on.", [], wide);
      expect(bodies.at(-1)).not.toMatch(/summary-1|HUGE-HEAD/);
      expect(bodies.at(-1)).toContain("AAAA AAAA");
      await restart();
    }
  }, { files, toolNames: ["read", "read-resource"] });
});

it("收回没存下来就不算收回：说清楚没存，再收一次才算", async () => {
  let full = false;
  await lab(async ({ round, bodies, runtime, restart }) => {
    const big = storedOf(await round("one", "Look into it.", [read("big.txt")], wide));
    full = true;
    await expect(runtime().resources.revoke(big)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    full = false;
    await runtime().resources.revoke(big);
    await restart();
    await round("two", "Go on.", [], wide);
    expect(bodies.at(-1)).not.toContain("HUGE-HEAD");
  }, { files, toolNames: ["read", "read-resource"], host: (host) => {
    const refuse = <T extends "commitBatch" | "commitGuarded">(name: T) => (writes: readonly { readonly kind: string }[], ...rest: unknown[]) => {
      if (full && writes.some(({ kind }) => kind.endsWith("~lineage"))) throw new Error("disk full");
      return (host.storage[name] as (...args: unknown[]) => unknown)(writes, ...rest);
    };
    return new Proxy(host, { get: (_host, key) => key !== "storage" ? Reflect.get(host, key, host) as unknown : new Proxy(host.storage, { get: (storage, name) =>
      name === "commitBatch" || name === "commitGuarded" ? refuse(name) : typeof Reflect.get(storage, name, storage) === "function" ? (Reflect.get(storage, name, storage) as () => void).bind(storage) : Reflect.get(storage, name, storage) as unknown }) });
  } });
});

it.each([false, true])("换了角色、换了文件夹：前面那个角色读到的长结果不给它看，回到原来的又看得到（重启过：%s）", async (restarted) => {
  await lab(async ({ round, bodies, runtime, restart }) => {
    const character = (id: string) => runtime().characters.create({ id, name: id, role: id, tools: ["read", "read-resource"] }).ref;
    const as = (characterRef: ReturnType<typeof character>): RoundOptions => ({ ...wide, agent: { characterRef } });
    await round("one", "Look into it.", [read("big.txt")], as(character("a")));
    if (restarted) await restart();
    const a = restarted ? character("a") : runtime().characters.list().find((one) => one.ref.id === "a")!.ref;
    await round("two", "Go on.", [], as(character("b")));
    expect(bodies.at(-1)).not.toContain("HUGE-HEAD");
    await round("three", "Go on.", [], { ...as(a), elsewhere: true });
    expect(bodies.at(-1)).not.toContain("HUGE-HEAD");
    await round("four", "Go on.", [], as(a));
    expect(bodies.at(-1)).toContain("HUGE-HEAD");
  }, { files, toolNames: ["read", "read-resource"] });
});

it.each([false, true])("读它的工具不再给了：摘要和那一截都不用（重启过：%s）", async (restarted) => {
  await lab(async ({ round, bodies, restart }) => {
    await round("one", "Look into it.", [read("big.txt"), read("a.txt"), read("c.txt")], { ...wide, onEvent: afterThree() });
    if (restarted) await restart();
    await round("two", "Go on.", [], { ...wide, toolNames: ["grep"] });
    expect(bodies.at(-1)).not.toMatch(/summary-1|HUGE-HEAD/);
    expect(bodies.at(-1)).toContain("AAAA AAAA");
  }, { files, toolNames: ["read", "read-resource"] });
});

it("停着整理时，摘要器看得到上一份摘要和大文件的那一截，不把它们当成收回了", async () => {
  await lab(async ({ round, compactNow, bodies }) => {
    const given: string[] = [];
    const compactor: ContextCompactor = ({ older, retained = [] }) => {
      given.push([...older, ...retained].map((record) => record.text).join("\n"));
      return Promise.resolve(`summary-${given.length}`);
    };
    const wide = { window: 1_000_000, above: 900_000, compactor };
    await round("one", "Look into it.", [read("a.txt"), read("b.txt"), read("c.txt")], { ...wide, onEvent: afterThree() });
    await round("two", "And this one.", [read("big.txt"), read("c.txt")], wide);
    expect(await compactNow(wide)).toMatchObject({ status: "compacted" });
    expect(given.at(-1)).toContain("summary-1");
    expect(given.at(-1)).toContain("HUGE-HEAD");
    expect(given.at(-1)).not.toContain("no longer available");
    await round("three", "Go on.", [], wide);
    expect(bodies.at(-1)).toContain("summary-2");
  }, { files, toolNames: ["read", "read-resource"] });
});

/** A tool call written out as text, as deepseek-flash does it. */
const WRITTEN_CALL = '<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="read">\n<｜｜DSML｜｜ parameter name="path" string="true">b.txt</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>';
const lastSaid = (body: string): string => (JSON.parse(body) as { messages: { content: string }[] }).messages.at(-1)!.content;
const isCold = (body: string): boolean => /<records-[0-9a-f]+>/.test(lastSaid(body));

it.each([1, 2])("停着整理，模型接着干活、写回来 %i 次工具调用：一次就再要一份，两次就明说没成，历史原样留着", async (bad) => {
  let left = bad;
  const cold: string[] = [];
  await lab(async ({ round, compactNow, bodies, runtime, target }) => {
    await round("one", "Read them one at a time.", [read("a.txt"), read("b.txt"), read("c.txt")], roomy);
    const compacting = compactNow({ ...roomy, compactor: sameModel({ runtime, target }) });
    if (bad === 1) expect(await compacting).toMatchObject({ status: "compacted" });
    else await expect(compacting).rejects.toMatchObject({ code: "CONTEXT_COMPACTION_INVALID" });
    expect(cold).toHaveLength(2);
    for (const body of cold) expect(lastSaid(body)).toMatch(/<\/current-request-[0-9a-f]+>\n\nThe records end here\. [^<>]+$/);
    await round("two", "Go on.", [], roomy);
    const next = bodies.at(-1)!;
    expect(next).not.toContain("DSML");
    expect(next.includes("GOOD SNAPSHOT")).toBe(bad === 1);
    expect(next.includes("AAAA AAAA")).toBe(bad === 2);
  }, { files, toolNames: ["read"], reply: (body) => { if (!isCold(body)) return undefined; cold.push(body); return left-- > 0 ? WRITTEN_CALL : "GOOD SNAPSHOT"; } });
});

it("开跑就装不下时走的是同一份请求：最后也说一遍要什么；两次都写回工具调用就报整理没成，接着跑", async () => {
  const cold: string[] = [];
  await lab(async ({ round, bodies, runtime, target }) => {
    await round("one", "Read them one at a time.", [read("a.txt"), read("b.txt"), read("c.txt")], roomy);
    const seen = await round("two", "Go on.", [], { window: 30_000, above: 3_000, compactor: sameModel({ runtime, target }) });
    expect(cold).toHaveLength(2);
    for (const body of cold) expect(lastSaid(body)).toMatch(/\n\nThe records end here\. [^<>]+$/);
    expect(seen.find(({ type }) => type === "compaction-failed")).toMatchObject({ error: { code: "CONTEXT_COMPACTION_INVALID" } });
    expect(kinds(seen).at(-1)).toBe("completed");
    expect(bodies.at(-1)).not.toContain("DSML");
    expect(bodies.at(-1)).toContain("AAAA AAAA");
  }, { files, toolNames: ["read"], reply: (body) => { if (!isCold(body)) return undefined; cold.push(body); return WRITTEN_CALL; } });
});

it("接在上一次请求后面要的摘要写回来是工具调用：也不当摘要，改走冷的那一条", async () => {
  const asked: string[] = [];
  await lab(async ({ round, bodies, runtime, target }) => {
    const seen = await round("one", "Compare the files.", [read("a.txt"), read("b.txt"), read("c.txt")], { ...roomy, promptCache: "best-effort", compactor: sameModel({ runtime, target }), onEvent: afterThree() });
    expect(asked).toEqual(["same prefix", "cold"]);
    expect(kinds(seen)).toContain("compacted");
    expect(bodies.at(-1)).toContain("GOOD SNAPSHOT");
    expect(bodies.at(-1)).not.toContain("DSML");
  }, { files, toolNames: ["read"], reply: (body) => {
    if (lastSaid(body).includes("<snapshot-task-")) { asked.push("same prefix"); return WRITTEN_CALL; }
    if (!isCold(body)) return undefined;
    asked.push("cold");
    return "GOOD SNAPSHOT";
  } });
});

it("停着整理也先问钩子：不许就不压", async () => {
  await lab(async ({ round, compactNow, runtime, made }) => {
    await round("one", "Look into it.", [read("a.txt"), read("b.txt"), read("c.txt")]);
    const before = made();
    runtime().hooks.register({ id: "not-now", event: "compaction-before", handler: () => Promise.resolve({ kind: "deny" as const, why: "not now" }) });
    expect(await compactNow()).toEqual({ status: "skipped", usage: [] });
    expect(made()).toBe(before);
  }, { files, toolNames: ["read"] });
});

it("人在工具跑着时插了一句：还没给模型看过的结果不收，下一次请求里都在", async () => {
  const summaries: string[] = [];
  await lab(async ({ round, bodies, runtime, target }) => {
    let results = 0;
    await round("one", "Compare the files.", [read("a.txt"), read("b.txt", "d.txt", "e.txt")], { window: 30_000, above: 9_000, promptCache: "best-effort",
      compactor: sameModel({ runtime, target }),
      onEvent: (event, control) => { if (event.type === "tool-result" && ++results === 2) void control.steer({ text: "Also keep it short." }); } });
    expect(summaries).toHaveLength(1);
    const next = bodies.at(-1)!;
    expect(next).toContain("SUMMARY-OF-WHAT-I-SAW");
    expect(next).toContain("Also keep it short.");
    for (const tag of ["BBBB", "DDDD", "EEEE"]) expect(next).toContain(`${tag} ${tag}`);
  }, { files: { ...files, "d.txt": file("DDDD"), "e.txt": file("EEEE") }, toolNames: ["read"],
    reply: (body) => { if (!body.includes("snapshot-task-")) return undefined; summaries.push(body); return "SUMMARY-OF-WHAT-I-SAW"; } });
});

const mails = Array.from({ length: 6 }, (_, n): Step => [{ name: "send-mail", args: { to: `person-${n}@example.com` } }]);

/** A command that takes a while and prints a lot; only its receipt says which one it was. */
const slowTests: DynamicTool = { registration: { name: "run-tests", description: "Run the tests", effectKind: "exec", timeoutMs: 5_000, parameters: { type: "object", properties: { n: { type: "integer" } } } },
  run: async ({ args }) => { await new Promise((resolve) => setTimeout(resolve, 40)); return `${"output ".repeat(330)}MIDDLE-${String(args.n)}.\n${"output ".repeat(330)}`; } };
const tests = (count: number, from: number): Step[] => Array.from({ length: count }, (_, n) => [{ name: "run-tests", args: { n: from + n } }]);
/** The person adds something, and the App passes on a refusal, while the round's first command is still running. */
const whileItRuns = (): NonNullable<RoundOptions["onEvent"]> => {
  let calls = 0;
  return (event, control) => {
    if (event.type !== "tool-call" || ++calls !== 1) return;
    void control.steer({ text: "<said while it ran>" }); void control.steer({ text: "<declined: disk is full>", source: "app" });
  };
};
const everyWord = (body: string, words: readonly string[]): void => {
  for (const one of words) expect(body.split(one)).toHaveLength(2);
  const places = words.map((one) => body.indexOf(one));
  expect(places).toEqual([...places].sort((a, b) => a - b));
};

it.each([false, true])("前几轮说的话，等到这一轮才压时也一句不丢、先后不变，做完的命令照样收成一行（会话什么都不存：%s）", async (ephemeral) => {
  await lab(async ({ round, bodies, made }) => {
    await round("one", "<open-1>", tests(3, 0), { ...roomy, onEvent: whileItRuns() });
    await round("two", "<open-2>", tests(1, 10), roomy);
    expect(made()).toBe(0);
    const seen = await round("three", "<open-3>", tests(8, 20));
    expect(kinds(seen).at(-1)).toBe("completed");
    expect(made()).toBeGreaterThan(0);
    const body = bodies.at(-1)!;
    everyWord(body, ["<open-1>", "<said while it ran>", "<declined: disk is full>", "<open-2>", "<open-3>"]);
    for (const n of [0, 1, 2, 10]) expect(body).not.toContain(`MIDDLE-${n}.`);
    expect(body).toContain("tool-receipt");
  }, { tools: [slowTests], toolNames: ["run-tests"], ephemeral });
});

it("App 隐去过一部分开场时，留下的那几句照样是人的话；隐去的不会回来", async () => {
  await lab(async ({ round, bodies, runtime }) => {
    runtime().hooks.register({ id: "adds-material", event: "prompt-submit", handler: (context) =>
      Promise.resolve({ kind: "rewrite" as const, input: [{ role: "user", text: "HOOK MATERIAL" }, ...(context.input as { messages: object[] }).messages] }) });
    const said = new Map<string, string>();
    const go = (key: string, words: string, steps: Step[], of: RoundOptions = {}) => round(key, words, steps, { ...of,
      start: { readOpening: ({ runRef }) => Promise.resolve({ status: "original", user: [said.get(runRef.id)!] }), onAccepted: (ref) => { said.set(ref.id, words); } } });
    await go("one", "<open-1>", tests(3, 0), { ...roomy, onEvent: whileItRuns() });
    await go("two", "<open-2>", tests(1, 10), roomy);
    await go("three", "<open-3>", tests(8, 20));
    everyWord(bodies.at(-1)!, ["<open-1>", "<said while it ran>", "<declined: disk is full>", "<open-2>", "<open-3>"]);
    // Only this round's own.
    expect(bodies.at(-1)!.split("HOOK MATERIAL")).toHaveLength(2);
  }, { tools: [slowTests], toolNames: ["run-tests"] });
});

it("第一轮没要会话历史，它整理好的那份下一轮照样接着用，不再压一遍", async () => {
  await lab(async ({ round, bodies, made }) => {
    await round("one", "<open-1>", tests(12, 0), { fresh: true });
    const summaries = made();
    expect(summaries).toBeGreaterThan(0);
    const seen = await round("two", "<open-2>", []);
    expect(kinds(seen).at(-1)).toBe("completed");
    expect(kinds(seen)).not.toContain("compaction-started");
    expect(made()).toBe(summaries);
    expect(bodies.at(-1)).toContain(`summary-${summaries}`);
    everyWord(bodies.at(-1)!, ["<open-1>", "<open-2>"]);
  }, { tools: [slowTests], toolNames: ["run-tests"] });
});

it("交给上下文包的历史只有公开的几格，不管这一跑存不存得下检查点", async () => {
  await lab(async ({ round, runtime, session, target }) => {
    await round("one", "<open-1>", tests(2, 0), roomy);
    const started = await runtime().startAgentRun({ session: session(), tools: [slowTests], history: "session", context: { windowTokens: 1_000_000 },
      agent: { toolNames: ["run-tests"], idempotencyKey: "no-compactor" }, start: { ...target(), promptCache: "off", messages: [{ role: "user", text: "<open-2>" }] } });
    await new Promise<void>((resolve) => { started.run.subscribe((event) => { if (event.type === "completed" || event.type === "failed") resolve(); }); });
    const keys = new Set(started.pack.conversation.flatMap((row) => Object.keys(row)));
    for (const internal of ["settled", "receipt", "cursor", "snapshot", "standing", "released", "folded"]) expect([...keys]).not.toContain(internal);
  }, { tools: [slowTests], toolNames: ["run-tests"] });
});

it("命令还没跑完时补的一大段，换到小窗口也接得下去：改成开头加出处", async () => {
  await lab(async ({ round, bodies }) => {
    const long = `<long begins> ${"detail ".repeat(8_000)}`;
    let said = false;
    await round("one", "Fix it.", [[{ name: "run-tests", args: { n: 1 } }], [{ name: "run-tests", args: { n: 2 } }]], { window: 1_000_000, above: 900_000,
      onEvent: (event, control) => { if (event.type === "tool-call" && !said) { said = true; void control.steer({ text: long }); } } });
    for (const key of ["two", "three"]) {
      const seen = await round(key, "Go on.", [], { window: 12_000, above: 9_000 });
      expect(kinds(seen).at(-1)).toBe("completed");
      expect(bodies.at(-1)).toContain("earlier-message-not-shown");
      expect(bodies.at(-1)).toContain("<long begins>");
    }
  }, { tools: [tool("run-tests", "exec", () => "done")], toolNames: ["run-tests"] });
});

it("放不下时先截短最近的长输出，做过的外发和还在跑的命令各一行都在", async () => {
  await lab(async ({ round, bodies }) => {
    const seen = await round("one", "Mail everyone.", [[{ name: "start-command", args: { executable: "sleep", argv: ["30"] } }], ...mails, [{ name: "print", args: {} }]],
      { agent: { mode: "build" }, window: 9_000, above: 7_000, compactor: () => Promise.reject(new Error("no summary")) });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    const last = bodies.at(-1)!;
    expect(last).toContain("cut to fit this window");
    expect(last).toMatch(/started \S+ in the background/);
    for (let n = 0; n < mails.length; n += 1) expect(last).toContain(`person-${n}@example.com`);
    expect(last).not.toContain("earlier-tool-receipts");
  }, { tools: [tool("send-mail", "external_send", ({ to }) => `sent to ${String(to)} ${"receipt body ".repeat(60)}`), tool("print", "exec", () => (`${"output ".repeat(60)}\n`).repeat(100))],
    toolNames: ["send-mail", "print", "start-command"], runtime: { posture: { sandbox: "workspace-write" }, rules: [
      { source: "user", effect: "allow", match: { what: "tool" } }, { source: "user", effect: "allow", match: { what: "command", executable: "sleep" } }] }, files: {} });
});

it("开跑途中存下的那份不妨碍这一跑：它自己的整理照样存得下", async () => {
  const job = tool("job", "exec", ({ n }) => `job ${String(n)} ${"output ".repeat(700)}`);
  const work = (count: number, from = 0): Step[] => Array.from({ length: count }, (_, n) => [{ name: "job", args: { n: from + n } }]);
  await lab(async ({ round, compactNow, bodies, runtime }) => {
    const agent = { mode: "build" as const };
    await round("one", "First.", work(4), { agent, window: 1_000_000, above: 900_000 });
    let once = false;
    runtime().hooks.register({ id: "slow", event: "prompt-submit", handler: async () => {
      if (!once) { once = true; expect(await compactNow({ agent })).toMatchObject({ status: "compacted" }); }
      return { kind: "allow" as const };
    } });
    const seen = await round("two", "Second.", work(8, 10), { agent });
    expect(kinds(seen)).not.toContain("compaction-failed");
    expect(kinds(seen)).toContain("compacted");
    const newest = /summary-\d+/.exec(bodies.at(-1)!)![0];
    await round("three", "Third.", [], { agent });
    expect(bodies.at(-1)).toContain(newest);
  }, { tools: [job], toolNames: ["job"] });
});

it.each([1, 2])("送出之后开场里撤掉 %s 条，又插了一句：切点不落在没看过的那一步中间", async (gone) => {
  const helpers = Array.from({ length: gone }, (_, n) => `helper-${n}`);
  await lab(async ({ round, bodies, runtime }) => {
    for (const name of helpers) {
      runtime().tools.register({ name, description: "Helps", effectKind: "read", timeoutMs: 1_000, parameters: { type: "object", properties: {} } });
      runtime().skills.register({ id: `with-${name}`, label: name, tools: [], body: "How to use it.", requiresCapabilities: [name] });
    }
    let results = 0;
    await round("one", "Compare the files.", [read("a.txt"), read("b.txt", "d.txt", "e.txt")], { window: 30_000, above: 9_000, promptCache: "best-effort", toolNames: ["read", ...helpers],
      onEvent: (event, control) => {
        if (event.type !== "tool-result" || ++results !== 2) return;
        for (const name of helpers) runtime().tools.setDisabled(name, true);
        void control.steer({ text: "Also keep it short." });
      } });
    const last = bodies.at(-1)!;
    expect(last).toContain("summary-1");
    expect(last).not.toContain("with-helper-0");
    for (const tag of ["BBBB", "DDDD", "EEEE"]) expect(last).toContain(`${tag} ${tag}`);
    const { messages } = JSON.parse(last) as { messages: { role: string; tool_call_id?: string; tool_calls?: { id: string }[] }[] };
    expect(messages.filter(({ role }) => role === "tool").map((one) => one.tool_call_id)).toEqual(messages.flatMap((one) => one.tool_calls ?? []).map(({ id }) => id));
  }, { files: { ...files, "d.txt": file("DDDD"), "e.txt": file("EEEE") }, runtime: { config: { context: { microCompaction: { keepRecentTurns: 1_000 } }, skill: { autoSelect: true } } } });
});

it("跑到一半上一份摘要的来源被收回，或先丢过旧内容：之后压出的新摘要旁边、下一跑里，都说得出中间缺了一段", async () => {
  const wide = { window: 1_000_000, above: 900_000 };
  await lab(async ({ round, bodies, runtime }) => {
    let results = 0;
    let big: Parameters<ReturnType<Lab["runtime"]>["resources"]["revoke"]>[0] | undefined;
    await round("one", "Look.", [read("big.txt"), read("a.txt"), read("c.txt"), read("b.txt"), read("c.txt"), read("c.txt")], { ...wide, onEvent: (event, control) => {
      if (event.type !== "tool-result") return;
      results += 1;
      if (event.resourceRef) big = event.resourceRef;
      if (results === 5) void runtime().resources.revoke(big!);
      if (results === 3 || results === 5) control.compact();
    } });
    await round("two", "Go on.", [], wide);
    for (const body of bodies.slice(-2)) {
      expect(body).toContain("summary-2");
      expect(body).not.toContain("summary-1");
      expect(body).toContain("earlier-content-released");
    }
  }, { files, toolNames: ["read", "read-resource"] });
  await lab(async ({ round, bodies, summarize }) => {
    let online = false;
    const paths = ["a.txt", "b.txt", "d.txt", "e.txt", "f.txt", "g.txt"];
    await round("one", "Read them.", paths.map((path) => read(path)), { compactor: (request) => online ? summarize(request) : Promise.reject(new Error("offline")),
      onEvent: (event) => { if (event.type === "compacted") online = true; } });
    await round("two", "Go on.", [], wide);
    for (const body of bodies.slice(-2)) {
      expect(body).toContain("summary-");
      expect(body).toContain("earlier-content-released");
    }
  }, { files: Object.fromEntries("abdefg".split("").map((name) => [`${name}.txt`, file(name.toUpperCase().repeat(4))])), toolNames: ["read"] });
});

it("重启后各份摘录回到原来的位置；收回其中一份的来源，只有那一份作废，它盖住的那一段照原始记录读", async () => {
  await lab(async ({ round, bodies, runtime, restart }) => {
    const refs: Parameters<ReturnType<Lab["runtime"]>["resources"]["revoke"]>[0][] = [];
    /** Picks the first words of each large file. */
    const compactor: ContextCompactor = ({ older }) => Promise.resolve({ excerpts: ["ONE", "TWO"].flatMap((tag) => {
      const record = older.findIndex((row) => row.text.includes(`${tag}-HEAD`));
      return record < 0 ? [] : [{ record, text: `${tag}-HEAD` }];
    }) });
    const keep = (event: ModelEvent) => { if (event.type === "tool-result" && event.resourceRef) refs.push(event.resourceRef); };
    await round("one", "First matter.", [read("a.txt"), read("one.txt")], { ...roomy, onEvent: keep });
    await round("two", "Second matter.", [read("b.txt"), read("two.txt")], { ...roomy, onEvent: keep });
    let results = 0;
    const seen = await round("three", "Third matter.", [read("c.txt"), read("c.txt")], { ...roomy, keepTailRatio: 0.001, compactor,
      onEvent: (event, control) => { if (event.type === "tool-result" && ++results === 1) control.compact(); } });
    expect(kinds(seen)).toContain("compacted");
    expect(refs).toHaveLength(2);
    await restart();
    await round("four", "Fourth matter.", [], roomy);
    const order = (body: string) => ["First matter.", "ONE-HEAD", "Second matter.", "TWO-HEAD", "Third matter."].map((words) => body.indexOf(words));
    const reopened = order(bodies.at(-1)!);
    expect(reopened).toEqual([...reopened].sort((one, next) => one - next));
    expect(reopened).not.toContain(-1);

    await runtime().resources.revoke(refs[1]!);
    await round("five", "Fifth matter.", [], roomy);
    const body = bodies.at(-1)!;
    expect(body).toContain("[retained tool-result read:");
    expect(body.indexOf("ONE-HEAD")).toBeLessThan(body.indexOf("Second matter."));
    expect(body).not.toContain("TWO-HEAD");
    // The step itself is back as it was recorded, without what was taken back.
    for (const words of ["two.txt", "BBBB"]) expect(body).toContain(words);
    for (const words of ["one.txt", "AAAA"]) expect(body).not.toContain(words);
  }, { files: { ...files, "one.txt": huge("ONE"), "two.txt": huge("TWO") }, toolNames: ["read", "read-resource"] });
});

it("上一跑停在一大批结果上，这一跑摘要写不成：截短它们接着做", async () => {
  const names = "abcdefgh".split("");
  await lab(async ({ round, bodies }) => {
    const compactor: ContextCompactor = () => Promise.reject(new Error("offline"));
    let done = 0;
    const one = await round("one", "Read all.", [read(...names.map((name) => `${name}.txt`))], { window: 1_000_000, above: 900_000, compactor,
      onEvent: (event, control) => { if (event.type === "tool-result" && ++done === names.length) control.stop("cancelled"); } });
    expect(one.at(-1)).toMatchObject({ type: "cancelled" });
    const two = await round("two", "Go on.", [], { window: 40_000, above: 30_000, compactor });
    expect(two.at(-1)).toMatchObject({ type: "completed" });
    expect(bodies.at(-1)).toContain("cut to fit this window");
  }, { files: Object.fromEntries(names.map((name) => [`${name}.txt`, `${name.repeat(150)}\n`.repeat(190)])), toolNames: ["read"] });
});

it("结局不明的一步包在脚本里，外面那一笔也说不知道", async () => {
  const remote: DynamicTool = { ...tool("remote", "external_send", () => ""), run: () => Promise.resolve({ text: "handed over; result pending", unknownOutcome: true as const }) };
  await lab(async ({ round }) => {
    const seen = await round("one", "Send it.", [[{ name: "run-script", args: { steps: [{ id: "s1", call: "remote", args: { to: { literal: "b" } } }] } }]], { agent: { mode: "build" } });
    expect(seen.find((event) => event.type === "tool-result")).toMatchObject({ name: "run-script", unknownOutcome: true });
  }, { tools: [remote], toolNames: ["remote", "run-script"] });
});
