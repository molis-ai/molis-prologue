import { describe, expect, it } from "vitest";
import type { ModelEvent } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { openSessionCheckpoint, projectConversationTurn, writtenBy } from "../src/session/core/index.js";
import { foldReceipts, historyForPack, historyWithCheckpoint, isReceiptLine, projectSnapshotPart, toldRow } from "../src/context/core/index.js";
import { buildOpenAICompatibleBody } from "../src/model/plugin/openai-compatible.js";
import { buildResponsesBody } from "../src/model/plugin/openai-responses.js";
import { compactionProjection, filterRunHistory, historyToWire, openingToHistory, recordsToSum, reduceBefore, toolResultRecord, assistantToolsRecord } from "../src/agent/core/compaction-history.js";
import { recordedOpening, withRunOpening } from "../src/agent/core/agent-context.js";
import { refreshObservations } from "../src/agent/core/loop-boundary.js";
import { releaseHistory } from "../src/agent/core/release-history.js";

type Turn = Parameters<typeof historyWithCheckpoint>[0][number];
type Fact = Turn["entries"][number];
const call = (name: string, callId: string, input: Record<string, unknown> = {}): Fact => ({ kind: "tool-call", name, callId, input });
const result = (name: string, callId: string, text: string, extra: object = { outcome: "returned" }): Fact => ({ kind: "tool-result", name, callId, text, ...extra } as Fact);
const said = (text: string): Fact => ({ kind: "user", text });
const turn = (id: string, entries: readonly Fact[]): Turn => ({ runRef: { id }, state: "completed", entries });
const covered = (...ids: string[]) => ({ snapshot: { parts: [], covered: ids.map((runId) => ({ runId, through: "end" as const })) } });

describe("压到哪里为止，重开时按同一套规则收", () => {
  const long = `exit 1\n${"noise ".repeat(400)}\n3 failed`;
  const turns = [turn("a", [said("别动数据库"), call("run-command", "c1", { executable: "pnpm", argv: ["test"] }), result("run-command", "c1", long),
    call("write", "c2", { path: "src/a.ts", content: "x".repeat(5_000) }), result("write", "c2", "", { outcome: "failed", errorCode: "EFFECT_RECONCILE_REQUIRED" }),
    call("ask-user", "c3", { question: "Which one?" }), result("ask-user", "c3", `The left one. ${"Because of reasons. ".repeat(40)}`),
    call("read", "c4", { path: "a.ts" }), result("read", "c4", "file text", { outcome: "returned", rereadable: true }), { kind: "assistant", text: "Old reply." }])];

  it("人的话、人的回答和结局不明的写入一字不动；做完的命令一行；能再读的拿掉", () => {
    const rows = historyWithCheckpoint(turns, covered("a"));
    const text = rows.map((row) => row.text).join("\n");
    expect(rows[0]).toMatchObject({ role: "user", text: "别动数据库", source: "user" });
    expect(text).toContain("Because of reasons. ".repeat(40).trim());
    // An unknown outcome keeps its call too: one line would read as if it had ended.
    expect(text).toContain("x".repeat(5_000));
    expect(text).toContain("EFFECT_RECONCILE_REQUIRED");
    const lines = rows.filter(isReceiptLine);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toContain('"callId":"c1"');
    expect(lines[0]!.text).toContain("exit 1");
    expect(lines[0]!.text).toContain("3 failed");
    expect(lines[0]!.text.length).toBeLessThan(900);
    expect(text).not.toContain("file text");
    expect(text).not.toContain("Old reply.");
  });

  it("正常交回、里面有一笔不知道成没成的，也一字不动", () => {
    const text = `child finished: ${"details ".repeat(80)}\n  do not redo it until it is reconciled\n${"resource ".repeat(40)}`;
    const report = (extra: object) => historyWithCheckpoint([turn("a", [said("go"), call("dispatch-subagent", "c1", { instruction: "Send it" }), result("dispatch-subagent", "c1", text, { outcome: "returned", ...extra })])], covered("a"));
    expect(report({}).filter(isReceiptLine)).toHaveLength(1);
    const kept = report({ unknownOutcome: true });
    expect(kept.filter(isReceiptLine)).toHaveLength(0);
    expect(kept.map((row) => row.text).join("\n")).toContain("do not redo it until it is reconciled");
  });

  it("失败的一步留下的那行说得出前面几步已经做了", () => {
    const text = `STEP_FAILED: The step "s4" needs a recipient. (prior steps already ran and were not undone: ${"s0 (send-mail): sent; ".repeat(12)})`;
    const rows = historyWithCheckpoint([turn("a", [said("go"), call("run-script", "c1", { steps: [] }), result("run-script", "c1", text, { outcome: "failed", errorCode: "STEP_FAILED" })])], covered("a"));
    expect(rows.find(isReceiptLine)!.text).toContain("already ran and were not undone");
  });

  it("一步还没结束时说的话不跟着那一步收掉：人补的、App 替人转的拒绝理由都一字不动", () => {
    const steer = (steerId: string, text: string, source?: "app"): Fact => ({ kind: "user", text, steerId, ...(source && { source }) } as Fact);
    const during = [turn("a", [said("go"), call("run-command", "c1", { executable: "pnpm", argv: ["test"] }), steer("s1", "别动数据库"), steer("s2", "declined: 磁盘快满了", "app"),
      { kind: "steer-applied", steerId: "s1" } as Fact, result("run-command", "c1", long),
      call("read", "c2", { path: "a.ts" }), steer("s3", "用中文写提示"), result("read", "c2", "file text", { outcome: "returned", rereadable: true }), { kind: "assistant", text: "Old reply." }])];
    const check = (rows: readonly { readonly text: string }[]) => {
      const text = rows.map((row) => row.text).join("\n");
      for (const words of ["别动数据库", "declined: 磁盘快满了", "用中文写提示"]) expect(text.split(words)).toHaveLength(2);
      expect(text).toContain('"kind":"tool-receipt"');
      expect(text).not.toContain("noise ".repeat(40));
      expect(text).not.toContain("file text");
    };
    check(historyWithCheckpoint(during, covered("a")));
    // A round that opens with the whole of it, and then compacts itself.
    const history = openingToHistory(recordedOpening(historyWithCheckpoint(during, {}), historyWithCheckpoint(during, {})));
    check(reduceBefore({ history: compactionProjection(history, history.length), cut: history.length, standsIn: [] }));
  });

  it("运行时自己记的几条不跟着人的话留下，在没结局的一步中间也一样", () => {
    const steer = (steerId: string, text: string, extra: object = {}): Fact[] => [{ kind: "user", text, steerId, ...extra } as Fact, { kind: "steer-applied", steerId } as Fact];
    const rows = historyWithCheckpoint([turn("a", [said("go"), ...steer("s1", "别动数据库"), ...steer("s2", "没读到的话", { unread: true }),
      call("write", "c1", { path: "a.ts" }), ...steer("s3", "用中文写"), result("write", "c1", "", { outcome: "failed", errorCode: "EFFECT_RECONCILE_REQUIRED" })])], covered("a"));
    const text = rows.map((row) => row.text).join("\n");
    for (const words of ["go", "别动数据库", "用中文写", "EFFECT_RECONCILE_REQUIRED"]) expect(text).toContain(words);
    for (const fact of ["steer-received", "steer-applied", "input-unread"]) expect(text).not.toContain(fact);
  });

  it("没被压过的历史一条不少，只是知道哪几步以后能收", () => {
    const rows = historyWithCheckpoint(turns, {});
    expect(rows.map((row) => row.text).join("\n")).toContain("noise ".repeat(400).trim());
    expect(rows.some((row) => row.settled)).toBe(true);
  });

  it("摘要和它的分隔符每次重开都一样，前缀不断", () => {
    const { part } = projectSnapshotPart({ kind: "summary", text: "So far so good." });
    const again = projectSnapshotPart(part);
    expect(again.visible).toBe(projectSnapshotPart(part).visible);
    expect(projectSnapshotPart({ kind: "summary", text: "So far so good." }).visible).not.toBe(again.visible);
  });
});

it("只由排队里的话开的一跑，附件挂在新来的话上，不挂到以前的任务", () => {
  const before = historyWithCheckpoint([turn("a", [said("OLD TASK")])], {});
  type Carried = Parameters<typeof withRunOpening>[2];
  const anchor = (carried: readonly object[], opening: Parameters<typeof withRunOpening>[1] = []) =>
    openingToHistory(withRunOpening({ conversation: historyForPack(before) } as never, opening, carried as Carried, before)).filter((row) => row.attachHere).map((row) => row.text);
  const note = { inputId: "q1", source: "app", text: "NEW NOTE" }, words = { inputId: "q2", source: "person", text: "NEW WORDS" };
  expect(anchor([note])).toEqual([expect.stringContaining("NEW NOTE")]);
  expect(anchor([words, note])).toEqual(["NEW WORDS"]);
  expect(anchor([note], [{ role: "user", text: "NEW TASK", source: "user", preserve: true, attachHere: true }])).toEqual(["NEW TASK"]);
});

it("一份输出被收回后，它留下的那一行也跟着没了", async () => {
  const turns = [turn("a", [said("go"), call("run-command", "c1", { executable: "cat" }), result("run-command", "c1", "PRIVATE LINE", { outcome: "returned", observationIds: ["gone"] })])];
  const asWritten = { sameWriting: { protocol: "p", model: "m", pages: true, takes: () => true, writtenBy: () => [{ text: "", reply: { callId: "m1", protocol: "p", model: "m" } }] } };
  expect(openingToHistory(recordedOpening(historyWithCheckpoint(turns, asWritten), historyWithCheckpoint(turns, asWritten))).map((row) => row.kind)).toContain("tool-result");
  for (const checkpoint of [{}, covered("a"), asWritten]) {
    const history = openingToHistory(recordedOpening(historyWithCheckpoint(turns, checkpoint), historyWithCheckpoint(turns, checkpoint)));
    expect(JSON.stringify(history)).toContain("PRIVATE LINE");
    await refreshObservations({ work: { canUseObservation: () => false }, run: { now: () => Promise.resolve({ wallTimeMs: 0, monotonicMs: 0 } as never) } }, history);
    expect(JSON.stringify(history)).not.toContain("PRIVATE LINE");
    expect(JSON.stringify(reduceBefore({ history, cut: history.length, standsIn: [] }))).not.toContain("PRIVATE LINE");
  }
});

it("长结果换成引用后留给摘要的那一小段：不带后面的提醒，不送上线，来源收回时跟着没了", async () => {
  const long = `PRIVATE HEAD ${"x".repeat(5_000)} PRIVATE TAIL`, text = `${long}\nSTALE REMINDER`;
  const read = () => compactionProjection([assistantToolsRecord("", [{ id: "c1", name: "read", input: {} }] as never),
    { ...toolResultRecord({ callId: "c1", name: "read", text, rereadable: true, resourceRef: { kind: "resource", id: "r1" } as never }), observationIds: ["gone"], reminderStart: long.length }]);
  const summed = (rows: ReturnType<typeof read>) => recordsToSum(rows).map(row => row.text).join("\n");
  const history = read();
  expect(history[1]!.text).toContain("observation compacted");
  expect(history[1]!.text).toContain("STALE REMINDER");
  expect(JSON.stringify(historyToWire(history))).not.toContain("PRIVATE");
  expect(summed(history)).toMatch(/PRIVATE HEAD[\s\S]*omitted[\s\S]*PRIVATE TAIL/u);
  filterRunHistory(history, ["reminders"]);
  expect(summed(history)).toContain("PRIVATE HEAD");
  expect(summed(history)).not.toContain("STALE REMINDER");
  // However many there are, the request to sum them up grows by a bounded amount: the latest ones speak.
  const many = recordsToSum(Array.from({ length: 1_000 }, () => history[1]!)), speaking = many.map(row => row.text.includes("PRIVATE HEAD"));
  expect([speaking[0], speaking.at(-1), many.reduce((sum, row) => sum + row.text.length, 0) < 200_000]).toEqual([false, true, true]);
  await refreshObservations({ work: { canUseObservation: () => false }, run: { now: () => Promise.resolve({ wallTimeMs: 0, monotonicMs: 0 } as never) } }, history);
  expect(summed(history)).not.toContain("PRIVATE");
});

it("一步要写成调用加结果，得是一次回复里的几个调用、后面紧跟着它们的结果；次序不对的当数据带", () => {
  const bill = (callId: string): ModelEvent => ({ type: "usage-recorded", callId, receipt: {}, attempt: { sequence: 1, kind: "first", protocol: "p", model: "m", outcome: "completed" } }) as unknown as ModelEvent;
  const asks = (id: string): ModelEvent => ({ type: "tool-call", call: { id, name: "read", input: { id } } });
  const gives = (callId: string): ModelEvent => ({ type: "tool-result", callId, name: "read", text: `out ${callId}`, outcome: "returned", rereadable: true });
  const says = (text: string): ModelEvent => ({ type: "text-delta", text });
  const kinds = (...events: ModelEvent[]) => {
    const turn = projectConversationTurn(mintRef("run", "r"), [{ type: "prompt", role: "user", text: "go", atMs: 1 }, ...events, { type: "completed" }]);
    const rows = historyWithCheckpoint([turn], { sameWriting: { protocol: "p", model: "m", pages: true, takes: () => true, writtenBy } });
    return openingToHistory(recordedOpening(rows, rows)).slice(1, -1).map((row) => row.kind === "assistant-tools" ? row.calls.map((one) => one.id).join("+") : row.kind === "tool-result" ? `=${row.callId}` : "text");
  };
  expect(kinds(asks("a"), says("mid"), asks("b"), bill("m1"), gives("b"), gives("a"))).toEqual(["a+b", "=b", "=a"]);
  // One reply's call still open while the next reply calls, and a call that comes after a result.
  expect(kinds(asks("a"), bill("m1"), says("next"), asks("b"), bill("m2"), gives("a"), gives("b"))).toEqual(["text", "text", "text", "text", "text"]);
  expect(kinds(asks("a"), asks("b"), bill("m1"), gives("a"), asks("c"), bill("m2"), gives("b"), gives("c"))).toEqual(Array(6).fill("text"));
  // A call that was lifted out of the text comes after the bill of the reply it was in.
  expect(kinds(says("Look."), bill("m1"), asks("lift"), gives("lift"), asks("c"), bill("m2"), gives("c"))).toEqual(["text", "text", "text", "c", "=c"]);
});

it("一个位置只有一行：能分开拿走的两行，位置或名字总有一样不同", () => {
  const letter = (text: string, unread = false): Fact => ({ kind: "user", text, source: "peer", ...(unread && { unread: true }) });
  const steer = (steerId: string): Fact => ({ kind: "user", text: steerId, steerId, unread: true });
  const items = [{ kind: "text", name: "doc", resource: "r1", revision: 1, as: "original" }, { kind: "text", name: "plan", resource: "r2", revision: 1, as: "original" }] as const;
  const rows = historyWithCheckpoint([turn("a", [letter("read 1"), letter("read 2"), letter("not read 1", true), letter("not read 2", true), said("go"), { kind: "told", items },
    { kind: "assistant", text: "One." }, { kind: "runtime-said", text: "Go on." }, call("read", "c1"), call("read", "c2"), result("read", "c1", "x", { rereadable: true, outcome: "returned" }), result("read", "c2", "y", { rereadable: true, outcome: "returned" }),
    steer("s1"), steer("s2"), { kind: "assistant", text: "Done." }])],
  { told: (item) => [0, 1, 2].map((part) => ({ text: `part ${part}`, origin: "told", source: "context-data", told: { name: item.kind === "text" ? item.name : "", telling: item, part } })) });
  const apart = rows.filter((row) => !row.preserve).map((row) => JSON.stringify([row.cursor!.through, row.told && toldRow(row.told.name, row.told.part)]));
  expect(apart.length).toBeGreaterThan(14);
  expect(new Set(apart).size).toBe(apart.length);
});

it("跑着的时候按结果数和写下它的那次调用记到哪里，读账时换成第几条；账上找不到就不算盖过", async () => {
  const bill = (callId: string) => ({ type: "usage-recorded", callId, receipt: {} }) as unknown as ModelEvent;
  const turns = [projectConversationTurn(mintRef("run", "r"), [
    { type: "prompt", role: "user", text: "go", atMs: 1 }, { type: "text-delta", text: "A long reply." }, bill("m1"), { type: "runtime-said", text: "Go on." },
    { type: "tool-call", call: { id: "a", name: "read", input: {} } }, bill("m2"), { type: "tool-result", callId: "a", name: "read", text: "out", outcome: "returned", rereadable: true },
    { type: "text-delta", text: "Another." }, bill("m3"), { type: "completed" }])];
  const reaches = async (through: object) => {
    const rows = new Map<string, { version: number; metadata: Record<string, unknown>; body: Uint8Array }>([["run:s.r", { version: 1, metadata: { sessionId: "s", runId: "r", state: "completed", through: 9 }, body: new Uint8Array() }]]);
    const at = ({ kind, id }: { kind: string; id: string }) => id === "s.r" ? "run:s.r" : `${kind}:${id}`;
    const store = {
      get: (address: { kind: string; id: string }) => Promise.resolve(rows.get(at(address))),
      readSecure: (address: { kind: string; id: string }) => Promise.resolve(rows.get(at(address))!.body.slice()),
      commit: ({ kind, id, metadata, secureBody }: { kind: string; id: string; metadata: Record<string, unknown>; secureBody: Uint8Array }) => {
        rows.set(at({ kind, id }), { version: 1, metadata, body: secureBody.slice() });
        return Promise.resolve({ version: 1 });
      },
    } as unknown as Parameters<typeof openSessionCheckpoint>[0]["store"];
    const open = () => openSessionCheckpoint({ store, sessionId: "s", binding: "b", turns, contested: "replace" });
    await (await open()).replace("r", 1, { volatile: false, released: true, parts: [], covered: [{ through: through as never }] }, () => undefined);
    const { snapshot } = await open();
    expect(snapshot).toBeDefined();
    return snapshot!.covered.map((one) => one.through);
  };
  // go · A long reply. · Go on. · the call · its result · Another.
  expect(await reaches({ results: 0, reply: "m1" })).toEqual([{ entries: 2 }]);
  expect(await reaches({ results: 1 })).toEqual([{ entries: 5 }]);
  expect(await reaches({ results: 1, reply: "m3" })).toEqual([{ entries: 6 }]);
  expect(await reaches({ results: 1, reply: "nobody" })).toEqual([{ entries: 5 }]);
  expect(await reaches({ results: 0, reply: "nobody" })).toEqual([]);
});

it("行数太多时最早的合成一条数目，一次退一批", () => {
  type Row = { text: string; receipt?: string; folded?: number };
  const rows: Row[] = Array.from({ length: 300 }, (_, n) => ({ text: `r${n}`, receipt: `r${n}` }));
  const make = (count: number): Row => ({ text: `${count} earlier`, folded: count });
  const folded = foldReceipts(rows, make);
  expect(folded[0]).toEqual({ text: "64 earlier", folded: 64 });
  expect(folded).toHaveLength(237);
  expect(foldReceipts(folded, make)).toBe(folded);
  // Nothing before the cut moves until a whole batch is due.
  expect(foldReceipts([...folded, ...rows.slice(0, 19)], make)[0]).toEqual({ text: "64 earlier", folded: 64 });
  expect(foldReceipts([...folded, ...rows.slice(0, 20)], make)[0]).toEqual({ text: "128 earlier", folded: 128 });
  expect(foldReceipts(rows, make, 0)).toEqual([{ text: "300 earlier", folded: 300 }]);
  // What was started in the background may still be going on: its line, the only place with its handle, goes last.
  const running = [{ ...rows[0]!, standing: true as const }, ...rows.slice(1)];
  expect(foldReceipts(running, make)[0]).toBe(running[0]);
  expect(foldReceipts(running, make, 1).map(row => row.text)).toEqual(["r0", "298 earlier", "r299"]);
  expect(foldReceipts(running, make, 0)).toHaveLength(1);
});

describe("放不下时一档一档收", () => {
  const step = (n: number, text: string, extra: object = {}) => [
    assistantToolsRecord(`thinking ${n}`, [{ id: `c${n}`, name: "send", input: { n } }]),
    toolResultRecord({ callId: `c${n}`, name: "send", text, rereadable: false, ...extra }),
  ];
  const size = (rows: readonly { text: string }[]) => rows.reduce((sum, row) => sum + row.text.length, 0);
  const fit = (limit: number) => (rows: readonly { text: string }[]) => size(rows) <= limit;
  const earlier = { role: "user" as const, text: `Never touch the database. ${"detail ".repeat(400)}`, preserve: true, source: "user" as const };
  const task = { role: "user" as const, text: "Fix the export.", preserve: true, source: "user" as const, attachHere: true as const };
  const history = [...openingToHistory([earlier, task]), ...step(1, "a".repeat(4_000)), ...step(2, "b".repeat(4_000), { unknownOutcome: true }), ...step(3, "c".repeat(9_000))];
  const release = (limit: number) => releaseHistory({ history, fits: fit(limit), windowTokens: 100_000, keepTailRatio: 0 })?.history;

  it("先收旧步骤，再截最近一步，最后才动更早的原话；这一轮的任务始终原样", () => {
    const first = release(17_500)!;
    expect(first.some((row) => row.text === "c".repeat(9_000))).toBe(true);
    expect(first.some((row) => row.text === earlier.text)).toBe(true);
    expect(first.some((row) => row.text.includes("a".repeat(500)))).toBe(false);
    const cut = release(10_000)!;
    expect(cut.some((row) => row.text.includes("cut to fit this window"))).toBe(true);
    expect(cut.some((row) => row.text === earlier.text)).toBe(true);
    const pointed = release(7_000)!;
    expect(pointed.some((row) => row.text.includes("earlier-message-not-shown") && row.text.includes("Never touch the database."))).toBe(true);
    for (const rows of [first, cut, pointed]) {
      expect(rows.some((row) => row.text === task.text)).toBe(true);
      // The write nobody knows the outcome of is never reduced.
      expect(rows.some((row) => row.text === "b".repeat(4_000))).toBe(true);
    }
    expect(release(2_000)).toBeUndefined();
  });

  it("技能正文只在放不下时拿掉，留下的那行不带它的字", () => {
    const skilled = [...openingToHistory([task]), ...step(1, "SECRET METHOD ".repeat(50)).map((row) => row.kind === "tool-result" ? { ...row, skillAccess: (): boolean => true } : row), ...step(2, "done")];
    const normal = reduceBefore({ history: compactionProjection(skilled), cut: 3, standsIn: [] });
    expect(size(normal)).toBeGreaterThan(700);
    const rows = releaseHistory({ history: skilled, fits: fit(900), windowTokens: 100_000, keepTailRatio: 0 })!.history;
    expect(rows.some((row) => row.text.includes("SECRET METHOD"))).toBe(false);
    expect(rows.some((row) => row.skillAccess)).toBe(false);
  });
});

it("每轮会变的指令能排到对话后面、任务前面；不说就还在最前面", () => {
  const transcript = [{ kind: "text", role: "system", text: "static" }, { kind: "text", role: "system", zone: "dynamic", text: "today" },
    { kind: "text", role: "user", text: "earlier" }, { kind: "text", role: "assistant", text: "reply" }, { kind: "text", role: "user", text: "task", attachHere: true }] as const;
  const order = (build: typeof buildOpenAICompatibleBody, params: object): string[] => {
    const body = JSON.parse(new TextDecoder().decode(build({ model: "m", messages: [], transcript, params }))) as { messages?: { content: string }[]; input?: { content: string }[] };
    return (body.messages ?? body.input)!.map((one) => one.content);
  };
  for (const build of [buildOpenAICompatibleBody, buildResponsesBody] as (typeof buildOpenAICompatibleBody)[]) {
    expect(order(build, {})).toEqual(["static", "today", "earlier", "reply", "task"]);
    expect(order(build, { dynamicSystem: "before-task" })).toEqual(["static", "earlier", "reply", "today", "task"]);
  }
});
