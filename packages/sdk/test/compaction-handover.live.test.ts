import { expect, it } from "vitest";
import { createSameModelCompactor, type ContextCompactor, type DynamicTool } from "../src/index.js";
import { kinds, lab, type Lab, type RoundOptions, type Step } from "./keep-going-lab.js";

/** 整理好的交给下一轮：整份能用才用，不能用就从原始记录开；收起来的时候，没看过的、没结局的、还在跑的都不算完。 */
const file = (tag: string): string => (`${tag} `.repeat(25) + "\n").repeat(90);
const huge = (tag: string): string => `${tag}-HEAD\n${`${tag} line\n`.repeat(9_000)}${tag}-TAIL`;
const files = { "a.txt": file("AAAA"), "b.txt": file("BBBB"), "c.txt": "small c", "big.txt": huge("HUGE") };
const read = (...paths: string[]): Step => paths.map((path) => ({ name: "read", args: { path } }));
const tool = (name: string, effectKind: "exec" | "external_send", run: (args: Readonly<Record<string, unknown>>) => string): DynamicTool =>
  ({ registration: { name, description: name, effectKind, timeoutMs: 5_000, parameters: { type: "object", properties: { n: { type: "integer" }, to: { type: "string" } } } },
    run: ({ args }) => Promise.resolve(run(args)) });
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

it("摘要用过的输出重启后读不到了：整份不用，AI 说过的和账上还在的都看得见", async () => {
  await lab(async ({ round, bodies, restart }) => {
    const wide = { window: 1_000_000, above: 900_000 };
    await round("one", "Look into it.", [read("big.txt"), read("a.txt"), read("c.txt")], { ...wide, onEvent: afterThree() });
    await round("two", "Go on.", [], wide);
    expect(bodies.at(-1)).toContain("summary-1");
    await restart();
    await round("three", "Go on.", [], wide);
    const body = bodies.at(-1)!;
    expect(body).not.toContain("summary-1");
    expect(body).toContain("AAAA AAAA");
    expect(body).toContain("Look into it.");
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

it.each([false, true])("命令还没跑完时说的话，哪一轮压过之后都还在，先后不变（会话什么都不存：%s）", async (ephemeral) => {
  const slow: DynamicTool = { registration: { name: "run-tests", description: "Run the tests", effectKind: "exec", timeoutMs: 5_000, parameters: { type: "object", properties: { n: { type: "integer" } } } },
    run: async ({ args }) => { await new Promise((resolve) => setTimeout(resolve, 40)); return `RUN-${String(args.n)}\n${"output ".repeat(700)}`; } };
  const tests = (count: number, from: number): Step[] => Array.from({ length: count }, (_, n) => [{ name: "run-tests", args: { n: from + n } }]);
  await lab(async ({ round, bodies, made }) => {
    let calls = 0;
    await round("one", "<open-1>", tests(3, 0), { window: 1_000_000, above: 900_000, onEvent: (event, control) => {
      if (event.type !== "tool-call" || ++calls !== 1) return;
      void control.steer({ text: "<said while it ran>" }); void control.steer({ text: "<declined: disk is full>", source: "app" });
    } });
    await round("two", "<open-2>", tests(8, 10), { window: 40_000, above: 9_000 });
    expect(made()).toBeGreaterThan(0);
    await round("three", "<open-3>", [], { window: 40_000, above: 9_000 });
    for (const body of bodies.slice(-2)) {
      const said = ["<open-1>", "<said while it ran>", "<declined: disk is full>", "<open-2>"];
      for (const words of said) expect(body.split(words)).toHaveLength(2);
      const places = said.map((words) => body.indexOf(words));
      expect(places).toEqual([...places].sort((a, b) => a - b));
    }
    expect(bodies.at(-2)).toContain("summary-");
  }, { tools: [slow], toolNames: ["run-tests"], ephemeral });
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
