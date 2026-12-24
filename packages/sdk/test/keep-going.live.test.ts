import { expect, it } from "vitest";
import type { DynamicTool } from "../src/index.js";
import { kinds, lab as openLab, WINDOW, type Lab, type Step } from "./keep-going-lab.js";

/** 装满了不停：同一跑里收起旧内容接着做；人说的话、做完的事各一行、结局不明的写入都还在；下一跑从收好的地方开。 */
const log = (n: number): string => `FAIL case-${n}\n${"output ".repeat(330)}MIDDLE-${n}.\n${"output ".repeat(330)}\nTests ${n} failed`;
const work = (count: number, from = 0): Step[] => Array.from({ length: count }, (_, n) => [{ name: "run-tests", args: { n: from + n } }]);
const tools: DynamicTool[] = [{ registration: { name: "run-tests", description: "Run the tests", effectKind: "exec", timeoutMs: 5_000,
  parameters: { type: "object", properties: { n: { type: "integer" } } } }, run: ({ args }) => Promise.resolve(log(Number(args.n))) }];
const lab = (use: (lab: Lab) => Promise<void>) => openLab(use, { tools, toolNames: ["run-tests"] });
/** Only in the full output: a receipt keeps its start and its end. */
const whole = (n: number): string => `MIDDLE-${n}.`;

it("命令结果攒满窗口，摘要一直写不成：同一跑里接着做完，人的话每次都在，做过的各留一行", async () => {
  await lab(async ({ round, bodies }) => {
    const seen = await round("full", "Fix the export. 别动数据库。", work(14), { compactor: () => Promise.reject(new Error("no summary")) });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(seen.filter((event) => event.type === "compacted").length).toBeGreaterThan(0);
    expect(seen.find((event) => event.type === "compacted")).toMatchObject({ withoutSummary: true });
    expect(bodies).toHaveLength(15);
    for (const body of bodies) expect(body).toContain("别动数据库");
    const last = bodies.at(-1)!;
    expect(last).toContain(whole(13));
    expect(last).not.toContain(whole(0));
    // The first run's receipt: what was asked, and how it ended.
    expect(last).toContain("tool-receipt");
    expect(last).toContain("FAIL case-0");
    expect(last).toContain("Tests 0 failed");
    expect(last).toContain("earlier-content-released");
  });
});

it("摘要写成了：旧命令不再原样留着，摘要和每笔一行都在，窗口真的空出来", async () => {
  await lab(async ({ round, bodies, made }) => {
    const seen = await round("summed", "Fix the export. 别动数据库。", work(12));
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(made()).toBeGreaterThan(0);
    expect(made()).toBeLessThan(6);
    const last = bodies.at(-1)!;
    expect(last).toContain(`summary-${made()}`);
    expect(last).toContain("Tests 0 failed");
    expect(last).not.toContain(whole(0));
    // Lines for finished steps come before the summary: the next compaction leaves them where they are.
    expect(last.indexOf("Tests 0 failed")).toBeLessThan(last.indexOf(`summary-${made()}`));
  });
});

it("下一跑从收好的地方开：不重压整段历史，每跑换了固定资料也接得上", async () => {
  await lab(async ({ round, bodies, made }) => {
    await round("one", "Fix the export. 别动数据库。", work(12), { material: "board as of round one" });
    const before = made();
    const seen = await round("two", "Now write it up.", [], { material: "board as of round two" });
    expect(kinds(seen)).not.toContain("compaction-started");
    expect(made()).toBe(before);
    const last = bodies.at(-1)!;
    expect(last).toContain(`summary-${before}`);
    expect(last).toContain("别动数据库");
    expect(last).toContain("board as of round two");
    expect(last).not.toContain(whole(0));
  });
});

it("对方两次说放不下：先压，再丢掉旧内容，同一步接着做，不重跑命令", async () => {
  await lab(async ({ round, bodies, refuse }) => {
    let calls = 0;
    const seen = await round("refused", "Fix the export. 别动数据库。", work(4), { window: 1_000_000, above: 900_000, onEvent: (event) => {
      if (event.type === "tool-result" && ++calls === 4) refuse(2);
    } });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(seen.filter((event) => event.type === "tool-result")).toHaveLength(4);
    expect(bodies).toHaveLength(7);
    expect(bodies[6]!.length).toBeLessThan(bodies[5]!.length);
    expect(bodies[5]!.length).toBeLessThan(bodies[4]!.length);
    expect(bodies.at(-1)).toContain("别动数据库");
  });
});

it("在跑时点整理：下一次请求前就变小，不等装满；没有旧内容就说跳过", async () => {
  await lab(async ({ round, bodies, made }) => {
    let calls = 0;
    const seen = await round("asked", "Fix the export. 别动数据库。", work(5), { window: 1_000_000, above: 900_000, onEvent: (event, control) => {
      if (event.type === "tool-result" && ++calls === 4) control.compact();
    } });
    expect(seen.at(-1)).toMatchObject({ type: "completed" });
    expect(made()).toBe(1);
    expect(bodies[4]!.length).toBeLessThan(bodies[3]!.length);
    expect(bodies[4]).toContain("summary-1");
    const nothing = await round("nothing", "And now?", work(1), { window: 1_000_000, above: 900_000, onEvent: (event, control) => {
      if (event.type === "tool-call") control.compact();
    } });
    expect(nothing.at(-1)).toMatchObject({ type: "completed" });
  });
});

it("停着时点整理：当场存下，不开新的一跑、不发给主模型；下一跑直接用", async () => {
  await lab(async ({ round, bodies, made, compactNow, runs }) => {
    await round("one", "Fix the export. 别动数据库。", work(6), { window: 1_000_000, above: 900_000 });
    const sent = bodies.length;
    const outcome = await compactNow({ window: 1_000_000, above: 900_000 });
    expect(outcome).toMatchObject({ status: "compacted" });
    expect(made()).toBe(1);
    expect(await runs()).toBe(1);
    expect(bodies).toHaveLength(sent);
    await round("two", "Now write it up.", [], { window: 1_000_000, above: 900_000 });
    const last = bodies.at(-1)!;
    expect(last.length).toBeLessThan(bodies[sent - 1]!.length / 2);
    expect(last).toContain("summary-1");
    expect(last).toContain("Tests 0 failed");
    expect(last).toContain("别动数据库");
    expect(made()).toBe(1);
  });
});

it("停着整理没写成：抛出原因，历史和上一份都不变；正在跑的会话不收", async () => {
  await lab(async ({ round, bodies, compactNow }) => {
    let busy: Promise<unknown> | undefined;
    await round("one", "Fix the export.", work(4), { window: 1_000_000, above: 900_000, onEvent: (event) => {
      if (event.type === "tool-call" && !busy) busy = compactNow().then(() => "ran", (error: { code?: string }) => error.code);
    } });
    expect(await busy).toBe("SESSION_RUN_ACTIVE");
    await expect(compactNow({ compactor: () => Promise.reject(new Error("offline")) })).rejects.toThrow("offline");
    await expect(compactNow({ signal: AbortSignal.abort() })).rejects.toMatchObject({ code: "CANCELLED" });
    await round("two", "Now write it up.", [], { window: 1_000_000, above: 900_000 });
    expect(bodies.at(-1)).toContain(whole(0));
  });
});

it("留多少按这一跑说的算", async () => {
  await lab(async ({ round, bodies }) => {
    await round("wide", "Fix it.", work(6), { keepTailRatio: 0.6, above: 11_000 });
    const wide = bodies.at(-1)!.split("tool_call_id").length;
    await expect(round("bad", "x", [], { keepTailRatio: 2 })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(wide).toBeGreaterThan(2);
  });
});

/** 目标没做完、收工钩子挡下、一个字没说、被截断：运行时说的那一句，说在哪就留在哪，到压缩盖过它为止。 */
it("运行时自己写的提示说在哪就留在哪，下一跑也在原处；压缩盖过它就没有了，摘要器拿不到它", async () => {
  let checks = 0;
  const steps = [[{ name: "send", args: { n: 1 } }], [{ name: "send", args: { n: 2 } }]];
  const replies = [undefined, "", "Not yet.", undefined, "Still going.", "Done now."];
  const NUDGES = ["That turn produced nothing", "The objective still needs: THE LAST PART"];
  let at = -1;
  const send = { registration: { name: "send", description: "Send", parameters: { type: "object", properties: { n: { type: "number" } } }, effectKind: "external_send" as const, timeoutMs: 1000 },
    run: () => Promise.resolve("sent") };
  await openLab(async ({ round, bodies, session, compactNow }) => {
    await session().setObjective({ description: "Finish it", conditions: [{ kind: "verifier", verifierId: "done", label: "THE LAST PART" }], maxStalledTurns: 50 });
    await round("one", "FIRST TASK", steps);
    const noted = bodies.map((body) => NUDGES.map((words) => body.split(words).length - 1));
    // send · empty · (told so) "Not yet." · (told so) send · "Still going." · (told so) "Done now."
    expect(noted).toEqual([[0, 0], [0, 0], [1, 0], [1, 1], [1, 1], [1, 2]]);
    const rows = (body: string) => (JSON.parse(body) as { messages: { role: string; content: string | null }[] }).messages.map((one) => one.content ?? "");
    // Long enough to fill the tail a compaction keeps: a nudge still inside it stays until the next one.
    await round("two", `SECOND TASK ${"word ".repeat(2_000)}`, []);
    const last = rows(bodies.at(-2)!), next = rows(bodies.at(-1)!), places = next.flatMap((row, index) => NUDGES.some((words) => row.includes(words)) ? [index] : []);
    expect(places).toHaveLength(3);
    // Each stands right behind what it was said about.
    expect(places.slice(1).map((index) => next[index - 1])).toEqual(["Not yet.", "Still going."]);
    // It stands there as a user message for good, so it says whose words it is: the same bytes in both Runs.
    for (const index of places) expect(next[index]).toMatch(/^\[Runtime notice, not written by the person\.\]\n(?!\[)/);
    expect(places.map((index) => last[index])).toEqual(places.map((index) => next[index]));
    const given: string[] = [];
    expect(await compactNow({ compactor: (input) => { given.push(JSON.stringify(input)); return Promise.resolve("so far so good"); } })).toMatchObject({ status: "compacted" });
    expect(given.join()).toContain("Not yet.");
    await round("three", "THIRD TASK", []);
    expect(bodies.at(-1)).toContain("so far so good");
    for (const words of NUDGES) { expect(given.join()).not.toContain(words); expect(bodies.at(-1)).not.toContain(words); }
  }, { tools: [send as never], toolNames: ["send"], reply: () => replies[++at],
    runtime: { objectiveVerifiers: { done: () => ({ status: ++checks < 3 ? "continue" as const : "met" as const }) } } });
});
