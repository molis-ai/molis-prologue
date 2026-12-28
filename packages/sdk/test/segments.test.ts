import { describe, expect, it } from "vitest";
import { mintRef } from "../src/kernel/core/index.js";
import type { ModelEvent } from "../src/index.js";
import { readRecordedRound } from "../src/index.js";
import { compactInSegments, withLentKept } from "../src/agent/core/segmented-compaction.js";
import { assistantToolsRecord, compactionProjection, releasedNote, toolResultRecord, type AgentHistoryRecord } from "../src/agent/core/compaction-history.js";
import { beginningOf, briefOf, createConservativeCounter, entryOf, follows, ledgerRows, mainPointOf, projectSnapshotPart, restoreSnapshotParts, roundEntry, shorterTitles, snapshotText, splitStretch, stretchName, stretchOf, titleAndText, type HistoryTurn, type LedgerRow, type StretchTitle } from "../src/context/core/index.js";
import { projectEntries, recordedConversation } from "../src/session/core/index.js";
import { segmentWriter } from "./support/segment-writer.js";

type Fact = HistoryTurn["entries"][number];
const said = (text: string, extra: object = {}): Fact => ({ kind: "user", text, ...extra } as Fact);
const call = (name: string, callId: string, input: Record<string, unknown> = {}): Fact => ({ kind: "tool-call", name, callId, input });
const result = (name: string, callId: string, text: string, extra: object = { outcome: "returned" }): Fact => ({ kind: "tool-result", name, callId, text, ...extra } as Fact);
const reply = (text: string): Fact => ({ kind: "assistant", text });
const turn = (id: string, entries: readonly Fact[], extra: object = {}): HistoryTurn => ({ runRef: { id }, state: "completed", entries, ...extra });
/** A step of so many tokens, a character each. */
const step = (id: string, size: number): Fact[] => [call("read", id), result("read", id, "x".repeat(size))];
const size = (row: LedgerRow): number => row.record?.source === "tool-result" ? row.record.text.length : 0;
const spots = (rows: readonly LedgerRow[]) => { const { run, entries } = rows.at(-1)!.spot; return [run, entries]; };
const cuts = (turns: readonly HistoryTurn[], limits = { shortest: 30, longest: 200 }) => splitStretch(ledgerRows(turns, false), size, limits).map(spots);

describe("切在哪：由账决定", () => {
  it("一件事一段，到那一轮做完为止", () => {
    expect(cuts([turn("a", [said("one"), ...step("1", 100)]), turn("b", [said("two"), ...step("2", 100)])])).toEqual([[0, Infinity], [1, Infinity]]);
  });

  it("太短的和后面一件并成一段；最后一件太短，就并进前面那段；只有一件时自己成一段", () => {
    const short = (id: string) => turn(id, [said(id), ...step(id, 10)]), long = (id: string) => turn(id, [said(id), ...step(id, 100)]);
    expect(cuts([short("a"), long("b"), long("c")])).toEqual([[1, Infinity], [2, Infinity]]);
    expect(cuts([short("a"), short("b"), short("c"), short("d")])).toEqual([[3, Infinity]]);
    expect(cuts([long("a"), short("b")])).toEqual([[1, Infinity]]);
    expect(cuts([short("a")])).toEqual([[0, Infinity]]);
  });

  it("一轮太长时在一次工具调用完整结束的地方切，调用和它的结果不拆开", () => {
    const parallel = [call("read", "p1"), call("read", "p2"), result("read", "p1", "x".repeat(90)), result("read", "p2", "x".repeat(90))];
    const pieces = splitStretch(ledgerRows([turn("a", [said("go"), ...step("1", 90), reply("Then."), ...parallel, ...step("3", 90)])], false), size, { shortest: 30, longest: 200 });
    // Said right before its calls, a reply is part of that step.
    expect(pieces.map(spots)).toEqual([[0, 3], [0, 8], [0, Infinity]]);
    for (const piece of pieces) expect(piece.filter((row) => row.record?.text.includes('"tool-call"')).length).toBe(piece.filter((row) => row.record?.source === "tool-result").length);
    // One step longer than that stays whole.
    expect(cuts([turn("a", [said("go"), ...step("1", 500), ...step("2", 100)])])).toEqual([[0, 3], [0, Infinity]]);
  });

  it("人说的话不单独成一段：再长也和后面做的事在一起；后面什么也没有，就和前面的在一起", () => {
    const words = (id: string, n: number) => said(`${id}${"w".repeat(n)}`), counted = (row: LedgerRow): number => row.record?.text.length ?? 0;
    const pieces = (turns: readonly HistoryTurn[]) => splitStretch(ledgerRows(turns, false), counted, { shortest: 30, longest: 300 }).map(spots);
    expect(pieces([turn("a", [words("a", 250), ...step("1", 400)]), turn("b", [words("b", 250)]), turn("c", [words("c", 5), ...step("2", 400)])])).toEqual([[0, Infinity], [2, Infinity]]);
    expect(pieces([turn("a", [said("go"), ...step("1", 400)]), turn("b", [words("b", 250)])])).toEqual([[1, Infinity]]);
  });

  it("一轮切开以后，剩下的短结尾归这一轮，不并进后面一件", () => {
    expect(cuts([turn("a", [said("one"), ...step("1", 150), ...step("2", 100), ...step("3", 10), reply("Done.")]), turn("b", [said("two"), ...step("4", 100)])])).toEqual([[0, 3], [0, Infinity], [1, Infinity]]);
    expect(cuts([turn("a", [said("one"), ...step("1", 500), ...step("2", 10)]), turn("b", [said("two"), ...step("3", 100)])])).toEqual([[0, Infinity], [1, Infinity]]);
  });

  it("说得出一段从哪里开始：从人的哪句话，或者从哪一步", () => {
    const rows = (turns: readonly HistoryTurn[]) => ledgerRows(turns, false);
    expect(beginningOf(rows([turn("a", [said("Fix the import"), ...step("1", 5)])]))).toBe('the user\'s message that starts "Fix the import", the last of the user\'s messages');
    expect(beginningOf(rows([turn("a", [said("One")]), turn("b", [said("Two"), ...step("1", 5)])]))).toContain('starts "One", the first of the last 2 of');
    expect(beginningOf(rows([turn("a", [...step("1", 5)])]))).toMatch(/^the step right behind what was written of before, which starts ".*read/u);
  });

  it("先找任务板上一步做完的地方；没做成的汇报、只留一句话的汇报都不算", () => {
    const report = (id: string, state?: string, extra?: object) => [call("board-report", id, state ? { state } : {}), result("board-report", id, "ok", extra)];
    const long = (done: Fact[]) => [turn("a", [said("go"), ...step("1", 80), ...done, ...step("2", 80), ...step("3", 80)])];
    expect(cuts(long(report("r", "succeeded")))[0]).toEqual([0, 5]);
    expect(cuts(long(report("r")))[0]).toEqual([0, 7]);
    expect(cuts(long(report("r", "running")))[0]).toEqual([0, 7]);
    expect(cuts(long(report("r", "succeeded", { outcome: "failed" })))[0]).toEqual([0, 7]);
  });
});

describe("一段的原文", () => {
  const texts = (turns: readonly HistoryTurn[], textOf?: Parameters<typeof ledgerRows>[2]) => ledgerRows(turns, false, textOf).flatMap((row) => row.record ? [`${row.record.source}: ${row.record.text}`] : []);

  it("长结果给的是账上的全文；记忆和技能正文不给，只说给过；失败的写明失败", () => {
    const body = `HEAD ${"y".repeat(9_000)} TAIL`;
    const rows = texts([turn("a", [said("go"), { kind: "told", items: [{ kind: "memory", memory: "m", version: 1, readMode: "explicit", receiptId: "r" }] },
      call("read", "1"), result("read", "1", body, { outcome: "returned", rereadable: true, resourceRef: { kind: "resource", id: "big", revision: 1 } }),
      call("invoke-skill", "2"), result("invoke-skill", "2", "THE METHOD", { outcome: "returned", skillBound: true }), call("write", "3"), result("write", "3", "no", { outcome: "failed", errorCode: "DENIED" })])]);
    expect(rows).toContain(`tool-result: ${body}`);
    expect(rows).toContain("tool-result: [failed: DENIED]\nno");
    expect(rows.join()).not.toContain("THE METHOD");
    // The same rule the conversation itself goes by: an older ledger does not mark them, and a script may have read one.
    for (const [name, input] of [["read-skill", {}], ["read-resource", {}], ["run-script", { steps: [{ call: "invoke-skill" }] }]] as const) {
      expect(texts([turn("a", [call(name, "4", input), result(name, "4", "THE METHOD")])]).join()).not.toContain("THE METHOD");
    }
    expect(texts([turn("a", [call("run-script", "4", { steps: [{ call: "read" }] }), result("run-script", "4", "PLAIN")])]).join()).toContain("PLAIN");
    expect(rows.filter((row) => row.includes("memory"))).toHaveLength(1);
  });

  it("App 起了名字给的资料照当时的给，写明出自哪一份；撤了的一个字不提", () => {
    const told = [turn("a", [said("go"), { kind: "told", items: [{ kind: "text", name: "brief", resource: "b", revision: 1, as: "original" }, { kind: "text", name: "gone", resource: "g", revision: 1, as: "original" }] }])];
    const rows = ledgerRows(told, false, (item) => item.kind === "text" && item.name === "brief" ? "THE BRIEF" : undefined);
    expect(rows.find((row) => row.record?.text === "THE BRIEF")).toMatchObject({ sources: ["b"], record: { source: "context-data" } });
    expect(JSON.stringify(rows)).not.toMatch(/gone|"g"/u);
  });

  it("跑中补的话排在它生效的地方；没读到的不算说过；人贴的长文只给开头，说明还剩多少", () => {
    const rows = texts([turn("a", [said("go"), call("read", "1"), said("ALSO THIS", { steerId: "s" }), said("NEVER READ", { steerId: "u", unread: true }), result("read", "1", "RAW"), { kind: "steer-applied", steerId: "s" }, reply("Done."), said("A LETTER", { source: "peer", unread: true })])]);
    expect(rows.map((row) => /RAW|ALSO THIS|Done|NEVER READ|A LETTER|go/u.exec(row)?.[0]).filter(Boolean)).toEqual(["go", "RAW", "ALSO THIS", "Done", "A LETTER"]);
    const [pasted] = texts([turn("a", [said("z".repeat(5_000))])]);
    expect(pasted!.length).toBeLessThan(2_200);
    expect(pasted).toContain("3000 more characters");
  });

  it("别的会话来的信不会留在对话里，给全文；App 转来、会留下的话只给开头", () => {
    const long = `LETTER ${"w".repeat(6_000)} END`;
    const [letter, note] = texts([turn("a", [said(long, { source: "peer" }), said(long, { source: "app" })])]);
    expect(letter).toContain("END");
    expect(letter).not.toContain("more characters");
    expect(note).toContain("more characters");
  });

  it("说不清做没做成的写入写明没人知道，不说成失败；中断过的那一步不挡住后面切段", () => {
    const [, , write] = texts([turn("a", [said("go"), call("write", "1"), result("write", "1", "no answer", { outcome: "failed", errorCode: "EFFECT_RECONCILE_REQUIRED" })])]);
    expect(write).toContain("nobody knows whether this was done");
    expect(write).not.toContain("[failed");
    const broken = turn("a", [said("go"), call("write", "1"), { kind: "recovery", text: "recovered" } as Fact, ...step("2", 100), ...step("3", 100), ...step("4", 100)]);
    expect(cuts([broken]).length).toBeGreaterThan(1);
  });

  it("还在跑的这一轮也读得到，位置按它自己数的结果换算", () => {
    const events: ModelEvent[] = [{ type: "prompt", role: "user", text: "go", atMs: 1 }, { type: "tool-call", call: { id: "1", name: "read", input: {} } }, { type: "tool-result", callId: "1", name: "read", text: "RAW ONE", outcome: "returned" },
      { type: "tool-call", call: { id: "2", name: "read", input: {} } }, { type: "tool-result", callId: "2", name: "read", text: "RAW TWO", outcome: "returned" }];
    const recorded = recordedConversation([turn("old", [said("before")]), { runRef: { id: "now" }, entries: projectEntries(mintRef("run", "now"), events).entries }]);
    expect(recorded.spotOf({ through: { results: 1 } })).toEqual({ run: 1, entries: 3 });
    expect(recorded.spotOf({ runId: "old", through: "end" })).toEqual({ run: 0, entries: Infinity });
    expect(recorded.spotOf({ runId: "nobody", through: "end" })).toBeUndefined();
    expect(recorded.rows.at(-1)).toMatchObject({ spot: { run: 1, entries: 5 }, record: { text: "RAW TWO" } });
  });
});

describe("入口、标题和存档", () => {
  const runs = ["7-8f", "b..c:d", "z"];

  it("入口说得清是哪一段，认不出的不认", () => {
    for (const [after, through] of [[undefined, { run: 0, entries: Infinity }], [{ run: 0, entries: 3 }, { run: 0, entries: 9 }], [{ run: 0, entries: Infinity }, { run: 2, entries: 4 }]] as const) {
      const name = stretchName(["7-8f", "bcd", "z"], after, through);
      const from = after === undefined ? { run: 0, entries: 0 } : after.entries === Infinity ? { run: after.run + 1, entries: 0 } : after;
      expect(stretchOf(name, ["7-8f", "bcd", "z"])).toEqual({ after: from, through });
    }
    for (const bad of ["", "7-8f", "7-8f:0..nobody:3", "7-8f:9..7-8f:3", "7-8f:x..z:end", "7-8f:0..z:end..z:end"]) expect(stretchOf(bad, runs)).toBeUndefined();
  });

  it("按入口打开：分轮列出步骤，结果的正文不在里面", async () => {
    const ledger: Record<string, ModelEvent[]> = {
      a: [{ type: "prompt", role: "user", text: "Fix the import", atMs: 1 }, { type: "opening-told", items: [{ kind: "text", name: "brief", resource: "res", revision: 1, as: "original" }] }, { type: "tool-call", call: { id: "1", name: "read", input: { path: "x" } } }, { type: "tool-result", callId: "1", name: "read", text: "SECRET BODY", outcome: "returned" }, { type: "text-delta", text: "Fixed." }, { type: "completed" }],
      b: [{ type: "prompt", role: "user", text: "And the export", atMs: 1 }, { type: "tool-call", call: { id: "2", name: "write", input: { path: "y" } } }, { type: "tool-result", callId: "2", name: "write", text: "no", outcome: "failed" }, { type: "tool-call", call: { id: "3", name: "write", input: {} } }] };
    const open = (entry: string) => readRecordedRound({ entry, runs: ["a", "b"], events: (id) => Promise.resolve(ledger[id]!) });
    expect(await open("r1")).toEqual({ round: 1, runId: "a", entry: "r1", said: ["Fix the import"], given: [{ name: "brief", ref: { kind: "resource", id: "res", revision: 1 } }], replies: ["Fixed."], steps: [{ callId: "1", name: "read", input: { path: "x" }, outcome: "returned" }] });
    expect(await open("r2")).toEqual({ round: 2, runId: "b", entry: "r2", said: ["And the export"], given: [], replies: [], steps: [{ callId: "2", name: "write", input: { path: "y" }, outcome: "failed" }, { callId: "3", name: "write", input: {}, outcome: "unknown" }] });
    expect(JSON.stringify([await open("r1"), await open("r2")])).not.toContain("SECRET BODY");
    // Only what comes behind so many of its entries, and never a round that is not there.
    expect((await open("r2.3"))!.steps.map((one) => one.callId)).toEqual(["3"]);
    expect([(await open(" R2 "))!.round, (await open("r2."))!.round]).toEqual([2, 2]);
    // Its end alone is left behind the last of them: that is still this round.
    expect(await open("r2.4")).toEqual({ round: 2, runId: "b", entry: "r2.4", said: [], given: [], replies: [], steps: [] });
    for (const none of ["r0", "r3", "r2.6", "a:0..b:4", "r1..r2", "2", "", "r1.x"]) expect(await open(none), none).toBeUndefined();
  });

  it("没读到的话排在那一轮的账后面：段停在它那里，下一段的名字照样打得开", async () => {
    const events: ModelEvent[] = [{ type: "prompt", role: "user", text: "go", atMs: 1 }, { type: "prompt", role: "user", text: "NEVER READ", atMs: 2, steerId: "s" }, { type: "text-delta", text: "Done." }, { type: "completed" }];
    const entries = projectEntries(mintRef("run", "a"), events).entries, spots = ledgerRows([{ runRef: { id: "a" }, state: "completed", entries }], false).map((row) => row.spot.entries).filter(Number.isFinite), last = Math.max(...spots);
    expect(last).toBeGreaterThan(entries.length);
    expect(await readRecordedRound({ entry: roundEntry(1, last), runs: ["a"], events: () => Promise.resolve(events) })).toMatchObject({ round: 1, steps: [] });
  });

  it("步骤太多分批列，每批说出接着打开哪里，接起来一步不少", async () => {
    const events: ModelEvent[] = [{ type: "prompt", role: "user", text: "go", atMs: 1 }, ...Array.from({ length: 120 }, (_, n): ModelEvent[] => [{ type: "tool-call", call: { id: `c${n}`, name: "read", input: {} } }, { type: "tool-result", callId: `c${n}`, name: "read", text: "x", outcome: "returned" }]).flat()];
    const listed: string[] = [];
    for (let entry: string | undefined = "r1"; entry !== undefined;) {
      const page: Awaited<ReturnType<typeof readRecordedRound>> = await readRecordedRound({ entry, runs: ["a"], events: () => Promise.resolve(events) });
      expect(page!.steps.length).toBeLessThanOrEqual(50);
      expect(page!.steps.every((one) => one.outcome === "returned")).toBe(true);
      listed.push(...page!.steps.map((one) => one.callId));
      entry = page!.more;
    }
    expect(listed).toEqual(Array.from({ length: 120 }, (_, n) => `c${n}`));
  });

  it("入口按轮说：一轮一个，从中间开始的带上位置；写进段和短行里的都这么说", () => {
    expect([roundEntry(5), roundEntry(5, 7)]).toEqual(["r5", "r5.7"]);
    expect([entryOf("r5"), entryOf("r5.7"), entryOf("r")]).toEqual([{ round: 5, behind: 0 }, { round: 5, behind: 7 }, undefined]);
    const under = (first: number, last: number, entry: string) => /(entr.*)\.\]/u.exec(snapshotText({ kind: "segment", rounds: [first, last], entry, title: "T", text: "body" }))![1];
    expect([under(5, 5, "a:0..a:end"), under(5, 5, "a:b:7..a:b:9"), under(4, 5, "a:3..b:6"), under(4, 9, "a:0..f:end")]).toEqual(["entry r5", "entry r5.7", "entries r4.3 and r5", "entries r4 to r9"]);
    const short = snapshotText({ kind: "titles", titles: [{ rounds: [1, 3], entry: "a:0..c:end", of: 3 }, { rounds: [4, 4], entry: "d:0..d:end", title: "T4", point: "P4" }, { rounds: [5, 5], entry: "e:2..e:end", title: "T5", brief: "P5\nQ5" }] });
    expect(short.split("\n").slice(1)).toEqual(["rounds 1-3: 3 parts (entries r1 to r3)", "round 4: T4 — P4 (entry r4)", "round 5: T5 (entry r5.2):", "  P5", "  Q5"]);
  });

  it("再缩短：先从最早的把几行收成一行，再去掉要点，都没有了，最早的两行收成一行，盖住它们的轮次；只剩一行就不再缩", () => {
    const line = (n: number, more: Partial<StretchTitle> = {}) => ({ rounds: [n, n] as const, entry: `r${n}:0..r${n}:end`, title: `T${n}`, ...more, sources: [`s${n}`] });
    const steps = [[line(1, { brief: "P1\nQ1" }), line(2, { brief: "P2\nQ2" }), line(3)] as readonly StretchTitle[]];
    for (let next = shorterTitles(steps[0]!); next; next = shorterTitles(next)) steps.push(next);
    expect(steps.map((one) => one.map(({ title, brief, point, of }) => of ?? `${title}${brief?.replace("\n", "+") ?? point ?? ""}`)))
      .toEqual([["T1P1+Q1", "T2P2+Q2", "T3"], ["T1P1", "T2P2+Q2", "T3"], ["T1P1", "T2P2", "T3"], ["T1", "T2P2", "T3"], ["T1", "T2", "T3"], [2, "T3"], [3]]);
    expect(steps.at(-1)![0]).toEqual({ rounds: [1, 3], of: 3, entry: "r1:0..r3:end" });
    expect(steps[4]![0]).toEqual({ rounds: [1, 1], entry: "r1:0..r1:end", title: "T1", sources: ["s1"] });
  });

  it("留下的几行就是写在最前面的那几行：到空行为止，太多太长就到放得下的那一行；只有一行的不算", () => {
    const brief = (text: string) => briefOf(titleAndText(text));
    expect(brief("Seats\nThe key lacked the coach.\n- 61 seats\n- locking the table stops refunds\n\nThe rest.\nMore.")).toBe("The key lacked the coach.\n- 61 seats\n- locking the table stops refunds");
    // An empty line under the first is only how some set it.
    expect(brief("Seats\n\nThe key lacked the coach.\n\n- 61 seats\n- refunds\n\nThe rest.")).toBe("The key lacked the coach.\n- 61 seats\n- refunds");
    expect(brief(`Seats\n${Array.from({ length: 9 }, (_, n) => `line ${n}`).join("\n")}`)!.split("\n")).toHaveLength(6);
    expect(brief(`Seats\nFirst.\nSecond.\n${"字".repeat(500)}`)).toBe("First.\nSecond.");
    expect(brief(`Seats\nFirst.\n${"w".repeat(1_300)}`)).toBeUndefined();
    expect(brief("Seats\nOne line.")).toBeUndefined();
    expect(brief("Seats\n---\nSeats\n- The key lacked the coach.\n- 61 seats\n***\nThe rest.")).toBe("- The key lacked the coach.\n- 61 seats");
    expect(brief("Only one paragraph, no title.")).toBeUndefined();
  });

  it("要点就是标题下面那一行，不另写；只有一段话、没有标题的，没有要点；太长只留开头", () => {
    expect(mainPointOf(titleAndText("Seats\nThe key lacked the coach.\n\nMore."))).toBe("The key lacked the coach.");
    expect(mainPointOf(titleAndText("Import\nImport failed because of the encoding.\nMore."))).toBe("Import failed because of the encoding.");
    expect(snapshotText({ kind: "segment", rounds: [1, 1], entry: "a:0..a:end", title: "Import", text: "Import failed because of the encoding." })).toContain("\nImport\nImport failed");
    expect(mainPointOf(titleAndText("Only one paragraph, no title."))).toBeUndefined();
    // The mark of a list is not part of what it says, a sign is.
    expect([mainPointOf({ title: "T", text: "- The key lacked the coach." }), mainPointOf({ title: "T", text: "-5 degrees" }), mainPointOf({ title: "T", text: "---\nOnly line." })]).toEqual(["The key lacked the coach.", "-5 degrees", "Only line."]);
    // As long a sentence in one language as in another.
    expect(mainPointOf(titleAndText(`Seats\n${"字".repeat(400)}\nMore.`))).toBe(`${"字".repeat(150)}…`);
    expect(mainPointOf(titleAndText(`Seats\n${"w".repeat(500)}\nMore.`))).toBe(`${"w".repeat(450)}…`);
  });

  it("两段之间隔着没写成的，不算接着", () => {
    const part = (first: number, last: number, entry: string) => ({ rounds: [first, last] as const, entry });
    expect(follows(part(1, 2, "a:0..b:end"), part(3, 3, "c:0..c:4"))).toBe(true);
    expect(follows(part(3, 3, "c:0..c:4"), part(3, 4, "c:4..d:end"))).toBe(true);
    expect(follows(part(1, 2, "a:0..b:end"), part(4, 4, "d:0..d:end"))).toBe(false);
    expect(follows(part(3, 3, "c:0..c:4"), part(3, 3, "c:6..c:end"))).toBe(false);
  });

  it("第一行是标题；只有一段话时开头当标题，那段话一字不少", () => {
    expect(titleAndText("## Import broke\nThe file was GB18030.")).toEqual({ title: "Import broke", text: "The file was GB18030." });
    const one = `The import broke because ${"of the encoding ".repeat(20)}`.trim();
    expect(titleAndText(one).text).toBe(one);
    expect(titleAndText(one).title.length).toBeLessThan(110);
  });

  it("存下再读回来一字不差；写坏的整份不用", () => {
    const parts = [{ kind: "titles", titles: [{ rounds: [1, 2], entry: "a:0..b:end", title: "T", point: "P", sources: ["s"] }, { rounds: [3, 3], entry: "c:0..c:end", title: "U", brief: "P\nQ" }] }, { kind: "segment", rounds: [4, 4], entry: "d:0..d:end", title: "D", text: "body" }, { kind: "page", text: "now" }] as const;
    const saved = parts.map((part) => projectSnapshotPart(part)), back = restoreSnapshotParts(JSON.parse(JSON.stringify(saved.map((one) => one.part))));
    expect(back).toEqual(saved);
    for (const broken of [{ kind: "segment", title: "D", text: "body" }, { kind: "segment", rounds: [0, 1], entry: "e", title: "D", text: "body" }, { kind: "titles", titles: [] }, { kind: "titles", titles: [{ rounds: [1, 1] }] }, { kind: "titles", titles: [{ rounds: [1, 1], entry: "e", brief: 1 }] }, { kind: "page", text: " " }]) expect(restoreSnapshotParts([broken])).toBeUndefined();
  });
});

describe("放回原位", () => {
  const compact = (history: AgentHistoryRecord[], recorded: Parameters<typeof compactInSegments>[0]["recorded"], writer: ReturnType<typeof segmentWriter>, page: Parameters<typeof compactInSegments>[0]["page"] = () => Promise.resolve("PAGE"), windowTokens = 40_000, cut = history.length - 2) =>
    compactInSegments({ history, cut, mend: false, recorded, writing: writer.compactor.segments!, windowTokens, counter: createConservativeCounter(), usable: () => true, reading: () => undefined, ask: {}, page, pageSources: () => [] });
  const person = (text: string, extra: object): AgentHistoryRecord => ({ kind: "text", role: "user", text, source: "user", preserve: true, sent: true, ...extra });

  it.each([["ask-user", true], ["read", true], ["ask-user", false]] as const)("前面的都丢掉了，这一轮从 %s 开始（还留着那句说明：%s）：补上的段不插进调用和它的结果中间", async (first, noted) => {
    const taken = (id: string, name: string, results: number): AgentHistoryRecord[] => [assistantToolsRecord("", [{ id, name, input: {} }]),
      { ...toolResultRecord({ callId: id, name, text: "x".repeat(4_000), ...(name === "read" && { rereadable: true }) }), cursor: { through: { results } }, sent: true }];
    const facts = (id: string, name: string, extra: object = { outcome: "returned" }) => [call(name, id), result(name, id, "x".repeat(4_000), name === "read" ? { ...extra, rereadable: true } : extra)];
    const history = withLentKept(compactionProjection([person("do a", { cursor: { runId: "a", through: { entries: 1 } } }), ...noted ? [releasedNote({ runId: "a", through: "end" })] : [], person("do now", { attachHere: true }),
      ...taken("n1", first, 1), ...taken("n2", "read", 2), ...taken("n3", "read", 3)]));
    const recorded = recordedConversation([turn("a", [said("do a"), ...facts("a1", "read"), reply("ok")]), { runRef: { id: "now" }, entries: [said("do now"), ...facts("n1", first), ...facts("n2", "read"), ...facts("n3", "read")] }]);
    const made = await compact(history, recorded, segmentWriter({ limits: { shortest: 0.001 } }));
    const rows = made.history.map((row) => row.snapshot ? `<${row.snapshot.part.kind}>` : row.kind === "assistant-tools" ? `call ${row.calls[0]!.id}` : row.kind === "tool-result" ? `result ${row.callId}` : row.text);
    if (noted) expect(rows.slice(0, 3)).toEqual(["do a", "<segment>", "do now"]);
    expect(rows).toContain("<segment>");
    for (const [at, row] of rows.entries()) if (row.startsWith("call")) expect(rows[at + 1]).toBe(row.replace("call", "result"));
    expect(rows.includes("call n1")).toBe(first === "ask-user");
  });

  it("回答只是重复了问话里的一个词，而回答已经不在上一次请求里：这一段单独写", async () => {
    const steps = [call("read", "b1"), result("read", "b1", "RAW B", { outcome: "returned", rereadable: true })], at = (entries: number) => ({ cursor: { runId: "a", through: { entries } } });
    const recorded = recordedConversation([turn("a", [said("8441 or 9441?"), reply("9441"), said("and now this"), ...steps]), { runRef: { id: "now" }, entries: [said("do now")] }]);
    const rows = (answered: boolean): AgentHistoryRecord[] => [person("8441 or 9441?", at(1)), ...answered ? [{ kind: "text", role: "assistant", text: "9441", source: "assistant", sent: true, ...at(2) } as const] : [], person("and now this", at(3)),
      assistantToolsRecord("", [{ id: "b1", name: "read", input: {} }]), { ...toolResultRecord({ callId: "b1", name: "read", text: "RAW B", rereadable: true }), ...at(5), sent: true }, person("do now", { attachHere: true })];
    for (const answered of [true, false]) {
      const writer = segmentWriter(), history = withLentKept(compactionProjection(rows(answered)));
      await compactInSegments({ history, cut: history.length - 1, mend: false, recorded, writing: writer.compactor.segments!, windowTokens: 40_000, counter: createConservativeCounter(), usable: () => true, reading: () => undefined, ask: {}, page: () => Promise.resolve("PAGE"), pageSources: () => [],
        sent: { rows: history, behind: () => ({ ask: () => Promise.resolve(undefined), sources: () => [] }) } });
      expect(writer.stretches.map((request) => request.begins !== undefined)).toEqual([answered]);
    }
  });

  it("丢掉的那几轮里只有人说的话：没有什么没读到，也不写段", async () => {
    const writer = segmentWriter(), told: unknown[] = [];
    const history = withLentKept(compactionProjection([person("do a", { cursor: { runId: "a", through: { entries: 1 } } }), releasedNote({ runId: "a", through: "end" }), person("do now", { attachHere: true })]));
    await compact(history, recordedConversation([turn("a", [said("do a")]), { runRef: { id: "now" }, entries: [said("do now")] }]), writer, (_, besides) => { told.push(...besides); return Promise.resolve("PAGE"); }, 40_000, 2);
    expect(told).toEqual([]);
    expect(writer.stretches).toHaveLength(0);
  });

  it("按字节限长时也一样：几行占到一半就先缩短它们，近处还有全文", async () => {
    const turns = Array.from({ length: 12 }, (_, at) => turn(`r${at}`, [said(`do ${at}`), ...step(`s${at}`, 9_000), reply("ok")]));
    const history = turns.flatMap((one, at): AgentHistoryRecord[] => [person(`do ${at}`, { cursor: { runId: one.runRef.id, through: { entries: 1 } } }), { kind: "text", role: "assistant", text: "ok", source: "assistant", sent: true, cursor: { runId: one.runRef.id, through: "end" } }]);
    let count = 0;
    const writer = segmentWriter({ stretch: () => `Title ${++count}\nPoint ${count}, ${"in some words ".repeat(6)}.\n${"The rest. ".repeat(20)}` });
    const made = await compactInSegments({ history, cut: history.length, mend: false, recorded: recordedConversation(turns), writing: writer.compactor.segments!, windowTokens: 128_000, counter: createConservativeCounter(), usable: () => true, reading: () => undefined, ask: {}, page: () => Promise.resolve("PAGE"), pageSources: () => [], maxSummaryBytes: 5_000 });
    const shownParts = made.history.flatMap((row) => row.snapshot ? [row.snapshot] : []);
    expect(shownParts.reduce((sum, one) => sum + Buffer.byteLength(one.visible), 0)).toBeLessThanOrEqual(5_000);
    expect(shownParts.some((one) => one.part.kind === "segment")).toBe(true);
  });

  it("有长有短的很多段一起写：长的按份收短，短的也不低于最低长度", async () => {
    const writer = segmentWriter({ limits: { leastTokens: 400 } }), windowTokens = 128_000;
    const turns = Array.from({ length: 14 }, (_, at) => turn(`r${at}`, [said(`do ${at}`), ...step(`s${at}`, at % 2 ? 16_000 : 90_000), reply("ok")]));
    const history = turns.flatMap((one, at): AgentHistoryRecord[] => [person(`do ${at}`, { cursor: { runId: one.runRef.id, through: { entries: 1 } } }), { kind: "text", role: "assistant", text: "ok", source: "assistant", sent: true, cursor: { runId: one.runRef.id, through: "end" } }]);
    await compact(history, recordedConversation(turns), writer, undefined, windowTokens, history.length);
    const asked = writer.stretches.map((request) => request.maxTokens);
    expect(asked).toHaveLength(14);
    expect(Math.min(...asked)).toBe(400);
    expect(Math.max(...asked)).toBeGreaterThan(400);
    expect(asked.reduce((sum, one) => sum + one, 0)).toBeLessThan(windowTokens * 0.1);
  });
});
