import { describe, expect, it } from "vitest";
import type { ModelEvent } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { openSessionCheckpoint, projectConversationTurn, writtenBy } from "../src/session/core/index.js";
import { foldReceipts, historyForPack, historyWithCheckpoint, isReceiptLine, projectSnapshotPart, snapshotText, toldRow, type RunReach } from "../src/context/core/index.js";
import { buildOpenAICompatibleBody } from "../src/model/plugin/openai-compatible.js";
import { buildResponsesBody } from "../src/model/plugin/openai-responses.js";
import { compactionProjection, filterRunHistory, historyToWire, openingToHistory, partsIn, recordsToSum, reduceBefore, toolResultRecord, assistantToolsRecord, type AgentHistoryRecord } from "../src/agent/core/compaction-history.js";
import { recordedOpening, withRunOpening } from "../src/agent/core/agent-context.js";
import { refreshObservations } from "../src/agent/core/loop-boundary.js";
import { releaseHistory } from "../src/agent/core/release-history.js";
import { tellGoneSteps } from "../src/agent/core/thinking.js";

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

it("一份输出被收回后，它留下的那一行里也没有它了", async () => {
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

it("收回的是拿回来的内容，不是做过的事：那一行照样说跑了什么、怎么结束的，哪条路收起来都一样", async () => {
  const lost = { work: { canUseObservation: () => false }, run: { now: () => Promise.resolve({ wallTimeMs: 0, monotonicMs: 0 } as never) } };
  const end = { kind: "text", role: "user", text: "NEXT", source: "user", preserve: true } as const;
  const lines = (rows: readonly { text: string; receipt?: string }[]) => rows.filter(isReceiptLine).map(row => JSON.parse(row.text.slice(row.text.indexOf("\n") + 1)) as Record<string, unknown>);
  for (const failed of [false, true]) {
    const live = [assistantToolsRecord("", [{ id: "c1", name: "read", input: {} }, { id: "c2", name: "write", input: { path: "a.ts" } }] as never),
      { ...toolResultRecord({ callId: "c1", name: "read", text: "PRIVATE READ", rereadable: true }), observationIds: ["gone"] },
      { ...toolResultRecord({ callId: "c2", name: "write", text: "PRIVATE LINE", rereadable: false, ...(failed && { failed }) }), observationIds: ["gone"] }];
    const extra = { outcome: failed ? "failed" : "returned", observationIds: ["gone"] };
    const turns = [turn("a", [call("read", "c1"), call("write", "c2", { path: "a.ts" }), result("read", "c1", "PRIVATE READ", { outcome: "returned", rereadable: true, observationIds: ["gone"] }), result("write", "c2", "PRIVATE LINE", extra)])];
    const opened = (checkpoint: object) => openingToHistory(recordedOpening(historyWithCheckpoint(turns, checkpoint), historyWithCheckpoint(turns, checkpoint)));
    const target = { protocol: "openai-compatible", endpoint: "http://x", model: "m" } as const, gone = live.map(row => row.kind === "assistant-tools" ? { ...row, nativeTarget: target } : row);
    expect(tellGoneSteps(gone, target, { reasoningReplay: true } as never, "a")).toBe(true);
    const seen: Record<string, unknown>[] = [];
    for (const history of [gone, live, opened({}), opened(covered("a")), [...reduceBefore({ history: compactionProjection([...live, end]), cut: 3, standsIn: [] })]]) {
      await refreshObservations(lost, history);
      const left = reduceBefore({ history: compactionProjection([...history, end]), cut: history.length, standsIn: [] });
      expect(JSON.stringify(left)).not.toContain("PRIVATE");
      expect(left.some(row => row.kind !== "text")).toBe(false);
      seen.push(...lines(left));
    }
    expect(seen).toHaveLength(5);
    expect(seen[0]).toMatchObject({ name: "write", callId: "c2", input: '{"path":"a.ts"}', outcome: failed ? "failed" : "returned" });
    for (const one of seen) expect(one).toEqual(seen[0]);
  }
});

it("切点落在调用和工具跑着时插的那句话之间：从这一步摘的那一份不丢", () => {
  const rows = openingToHistory([{ role: "user", text: "CALL", preserve: false, source: "context-data", toolRound: "r", cursor: { runId: "a", through: { entries: 1 } } }, { role: "user", text: "RESULT", preserve: false, source: "tool-result", toolRound: "r", cursor: { runId: "a", through: { entries: 2 } } },
    { role: "user", text: "MEANWHILE", preserve: true, source: "user", toolRound: "r" }]);
  const pick = { kind: "text", role: "user", text: "PICK" } as const;
  const left = reduceBefore({ history: rows, cut: 3, standsIn: [], excerptsAt: index => index === 1 ? [pick] : [] });
  expect(left.map(row => [row.text, row.place])).toEqual([["PICK", { runId: "a", through: { entries: 2 } }], ["MEANWHILE", undefined]]);
});

it("一步只剩一部分时当数据说，不写成调用加结果", () => {
  const over = [turn("a", [said("go"), call("read", "c1"), call("read", "c2"), result("read", "c1", "x", { outcome: "returned", rereadable: true }), result("read", "c2", "y", { outcome: "returned", rereadable: true })])];
  const sameWriting = { protocol: "p", model: "m", pages: true, takes: () => true, writtenBy: () => [{ text: "", reply: { callId: "m1", protocol: "p", model: "m" } }] };
  const kinds = (through?: number) => {
    const rows = historyWithCheckpoint(over, { sameWriting, ...(through && { snapshot: { parts: [], covered: [{ runId: "a", through: { entries: through } }] } }) });
    return openingToHistory(recordedOpening(rows, rows)).map(row => row.kind);
  };
  expect(kinds().filter(kind => kind !== "text")).toEqual(["assistant-tools", "tool-result", "tool-result"]);
  for (const through of [2, 3, 4]) expect(new Set(kinds(through))).toEqual(new Set(["text"]));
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

describe("存下的每份摘要各有位置和来源", () => {
  const matter = (id: string): Turn => turn(id, [said(`ask ${id}`), call("read", `c-${id}`, { path: `${id}.ts` }), result("read", `c-${id}`, `raw ${id}`, { outcome: "returned", rereadable: true }), { kind: "assistant", text: `reply ${id}` }]);
  const turns = ["a", "b", "c", "d"].map(matter);
  const part = (text: string, runId: string | undefined, sources: readonly string[] = [], through: RunReach = "end") =>
    ({ part: { kind: "summary" as const, text }, ...(runId && { place: { runId, through } }), sources });
  type Next = Parameters<Awaited<ReturnType<typeof openSessionCheckpoint>>["replace"]>[2];
  async function saved(next: Partial<Next>, over: readonly Turn[] = turns) {
    const rows = new Map<string, { version: number; metadata: Record<string, unknown>; body?: Uint8Array }>(over.map(({ runRef: { id } }) => [`run/s.${id}`, { version: 1, metadata: { sessionId: "s", runId: id, state: "completed", through: 9 } }]));
    const at = ({ kind, id }: { kind: string; id: string }) => `${kind}/${id}`;
    const store = {
      get: (key: { kind: string; id: string }) => Promise.resolve([...rows].find(([name]) => name === at(key) || (key.kind !== "compaction-checkpoint" && name.endsWith(key.id)))?.[1]),
      readSecure: (key: { kind: string; id: string }) => Promise.resolve(rows.get(at(key))!.body!.slice()),
      commit: ({ kind, id, metadata, secureBody }: { kind: string; id: string; metadata: Record<string, unknown>; secureBody: Uint8Array }) => {
        rows.set(at({ kind, id }), { version: 1, metadata, body: secureBody.slice() });
        return Promise.resolve({ version: 1 });
      },
    } as unknown as Parameters<typeof openSessionCheckpoint>[0]["store"];
    const open = () => openSessionCheckpoint({ store, sessionId: "s", binding: "b", turns: over, contested: "replace" });
    const save = async (into: Awaited<ReturnType<typeof open>>, what: Partial<Next>) => into.replace(over.at(-1)!.runRef.id, 1, { volatile: false, parts: [], covered: [], ...what }, () => undefined);
    await save(await open(), next);
    return { open, save, rewrite: (body: string) => rows.set("compaction-checkpoint/s", { ...rows.get("compaction-checkpoint/s")!, body: new TextEncoder().encode(body) }),
      body: () => new TextDecoder().decode(rows.get("compaction-checkpoint/s")!.body) };
  }
  /** What a later Run reads, each row by its first words. */
  const reads = (checkpoint: Awaited<ReturnType<typeof openSessionCheckpoint>>, over: readonly Turn[] = turns): string[] =>
    historyWithCheckpoint(over, { snapshot: checkpoint.snapshot }).filter(row => !row.text.includes("run-terminal"))
      .map(row => /SUMMARY-\w+|earlier-content-released|ask \w+|raw \w+|reply \w+|"tool-call"/u.exec(row.text)![0]);
  const whole = (id: string) => [`ask ${id}`, '"tool-call"', `raw ${id}`, `reply ${id}`];
  const three = { parts: [part("SUMMARY-a", "a", ["x"]), part("SUMMARY-b", "b", ["y"]), part("SUMMARY-c", "c", ["x", "z"])], covered: ["a", "b", "c"].map(runId => ({ runId, through: "end" as const })) };

  it("重开后各回各的位置：站在它替下的最后一行后面", async () => {
    const { open } = await saved(three);
    const checkpoint = await open();
    checkpoint.forget(() => true);
    expect(reads(checkpoint)).toEqual(["ask a", "SUMMARY-a", "ask b", "SUMMARY-b", "ask c", "SUMMARY-c", ...whole("d")]);
    expect(historyWithCheckpoint(turns, { snapshot: checkpoint.snapshot }).filter(row => row.snapshot).map(row => [row.place?.runId, row.observationIds])).toEqual([["a", ["x"]], ["b", ["y"]], ["c", ["x", "z"]]]);
  });

  it("收回一份来源，只有用到它的那几份作废，各自盖住的那一段照原始记录读回来", async () => {
    const { open } = await saved(three);
    const after = async (gone: string) => { const checkpoint = await open(); checkpoint.forget(id => id !== gone); return reads(checkpoint); };
    expect(await after("y")).toEqual(["ask a", "SUMMARY-a", ...whole("b"), "ask c", "SUMMARY-c", ...whole("d")]);
    expect(await after("z")).toEqual(["ask a", "SUMMARY-a", "ask b", "SUMMARY-b", ...whole("c"), ...whole("d")]);
    expect(await after("x")).toEqual([...whole("a"), "ask b", "SUMMARY-b", ...whole("c"), ...whole("d")]);
    const none = await open();
    none.forget(() => false);
    expect(none.snapshot).toBeUndefined();
    expect(reads(none)).toEqual(turns.flatMap(one => whole(one.runRef.id)));
  });

  it("一轮里分成两段：前一段作废只读回前一段，后一段作废只读回后一段", async () => {
    const long = [turn("a", [...matter("a").entries, ...matter("b").entries]), matter("d")];
    const { open } = await saved({ parts: [part("SUMMARY-a", "a", ["x"], { entries: 4 }), part("SUMMARY-b", "a", ["y"])], covered: [{ runId: "a", through: "end" }] }, long);
    const after = async (gone: string) => { const checkpoint = await open(); checkpoint.forget(id => id !== gone); return reads(checkpoint, long); };
    expect(await after("none")).toEqual(["ask a", "SUMMARY-a", "ask b", "SUMMARY-b", ...whole("d")]);
    expect(await after("x")).toEqual([...whole("a"), "ask b", "SUMMARY-b", ...whole("d")]);
    expect(await after("y")).toEqual(["ask a", "SUMMARY-a", ...whole("b"), ...whole("d")]);
  });

  it("最后一份作废以后再压，压到哪里算哪里：没压到的那几行不会跟着不见", async () => {
    const { open, save } = await saved(three);
    const checkpoint = await open();
    checkpoint.forget(id => id !== "z");
    // This compaction ends inside what came back: the reply of `c` is still word for word in its tail.
    await save(checkpoint, { parts: [part("SUMMARY-new", "c", [], { entries: 3 })], covered: [{ runId: "c", through: { entries: 3 } }] });
    expect(reads(await open())).toEqual(["ask a", "ask b", "ask c", "SUMMARY-new", "reply c", ...whole("d")]);
  });

  it("中间一份作废以后再压，新的一份盖过它，不留空档", async () => {
    const { open, save } = await saved(three);
    const checkpoint = await open();
    checkpoint.forget(id => id !== "y");
    await save(checkpoint, { parts: [part("SUMMARY-new", "c")], covered: [{ runId: "b", through: "end" }] });
    expect(reads(await open())).toEqual(["ask a", "ask b", "ask c", "SUMMARY-new", ...whole("d")]);
  });

  it("中间一份作废以后放不下、只丢了一部分：没丢到的那几行存下以后还在，再压过去才盖上", async () => {
    const { open, save } = await saved(three);
    const checkpoint = await open();
    checkpoint.forget(id => id !== "y");
    const left = [three.parts[0]!, three.parts[2]!];
    await save(checkpoint, { released: true, parts: left, covered: [{ runId: "b", through: { entries: 2 } }, { runId: "b", through: { entries: 3 } }] });
    const again = await open();
    expect(reads(again)).toEqual(["ask a", "SUMMARY-a", "ask b", "reply b", "ask c", "SUMMARY-c", "earlier-content-released", ...whole("d")]);
    await save(again, { parts: left, covered: [{ runId: "b", through: "end" }] });
    expect(reads(await open())).toEqual(["ask a", "SUMMARY-a", "ask b", "ask c", "SUMMARY-c", ...whole("d")]);
  });

  it("「现在的情况」替下的不是哪一段：来源收回就只拿掉它；还作数时始终排在最后，不影响旁边的段作废", async () => {
    const segment = (id: string, source: string) => ({ part: { kind: "segment" as const, rounds: [1, 1] as const, entry: `${id}:0..${id}:end`, title: "T", text: `SUMMARY-${id}` }, place: { runId: id, through: "end" as const }, sources: [source] });
    const page = (sources: readonly string[]) => ({ part: { kind: "page" as const, text: "NOW" }, place: { runId: "b", through: "end" as const }, sources });
    const kindsLeft = async (sources: readonly string[], gone: string) => {
      const checkpoint = await (await saved({ parts: [segment("a", "x"), segment("b", "y"), page(sources)], covered: three.covered.slice(0, 2) })).open();
      checkpoint.forget(id => id !== gone);
      return [checkpoint.snapshot?.parts.map(one => one.part.kind === "segment" ? one.part.text : one.part.kind), checkpoint.snapshot?.covered.map(one => one.runId)];
    };
    expect(await kindsLeft(["x", "y", "z"], "none")).toEqual([["SUMMARY-a", "SUMMARY-b", "page"], ["a", "b"]]);
    expect(await kindsLeft(["x", "y", "z"], "z")).toEqual([["SUMMARY-a", "SUMMARY-b"], ["a", "b"]]);
    expect(await kindsLeft(["x", "y"], "x")).toEqual([["SUMMARY-b"], ["b"]]);
    // Standing at the place of the last part, it does not make that part's stretch open.
    expect(await kindsLeft([], "x")).toEqual([["SUMMARY-b", "page"], ["b"]]);
  });

  it("说不出位置的一份作废，就整份从原始记录读；不作废照用，排在盖住的那一段最后", async () => {
    const { open } = await saved({ parts: [part("SUMMARY-a", undefined, ["x"]), part("SUMMARY-b", "b", ["y"])], covered: three.covered.slice(0, 2) });
    expect(reads(await open())).toEqual(["ask a", "ask b", "SUMMARY-a", "SUMMARY-b", ...whole("c"), ...whole("d")]);
    const checkpoint = await open();
    checkpoint.forget(id => id !== "y");
    expect(checkpoint.snapshot).toBeUndefined();
  });

  it("先后收回两份，前一次放回来的那一段还在", async () => {
    const { open, save } = await saved({ parts: ["a", "b", "c", "d"].map(id => part(`SUMMARY-${id}`, id, [id])), covered: ["a", "b", "c", "d"].map(runId => ({ runId, through: "end" as const })) });
    const once = await open();
    once.forget(id => id !== "b");
    const left = once.snapshot!.parts.map(({ part: kept, place, sources }) => ({ part: kept, ...(place && { place }), ...(sources && { sources }) }));
    // Only the call and its result are taken again: the reply of `b` stays open in what is saved.
    await save(once, { released: true, parts: left, covered: [{ runId: "b", through: { entries: 3 } }] });
    const twice = await open();
    twice.forget(id => id !== "d");
    expect(reads(twice)).toEqual(["ask a", "SUMMARY-a", "ask b", "reply b", "ask c", "SUMMARY-c", "earlier-content-released", ...whole("d")]);
  });

  it("同一轮里先后放回两段：前一段没压到的几行，和后一段一起在", async () => {
    const long = [turn("a", ["a", "b", "c"].flatMap(id => matter(id).entries)), matter("d")];
    const first = part("SUMMARY-a", "a", ["x"], { entries: 4 }), last = part("SUMMARY-c", "a", ["z"]);
    const { open, save } = await saved({ parts: [first, part("SUMMARY-b", "a", ["y"], { entries: 8 }), last], covered: [{ runId: "a", through: "end" }] }, long);
    const once = await open();
    once.forget(id => id !== "y");
    expect(reads(once, long)).toEqual(["ask a", "SUMMARY-a", ...whole("b"), "ask c", "SUMMARY-c", ...whole("d")]);
    // The row at 8 stays, and a middle part keeps the last one's stretch apart from it.
    await save(once, { parts: [first, part("SUMMARY-b2", "a", ["y"], { entries: 8 }), last], covered: [{ runId: "a", through: { entries: 7 } }] });
    const twice = await open();
    twice.forget(id => id !== "z");
    expect(reads(twice, long)).toEqual(["ask a", "SUMMARY-a", "ask b", "SUMMARY-b2", "reply b", ...whole("c"), ...whole("d")]);
  });

  it("站在同一处的几份替下的是同一步：一份作废，那一步读回来，另一份照用", async () => {
    const { open } = await saved({ parts: [part("SUMMARY-a", "a"), part("SUMMARY-b", "b", ["x"], { entries: 3 }), part("SUMMARY-c", "b", ["y"], { entries: 3 })], covered: [{ runId: "a", through: "end" }, { runId: "b", through: { entries: 3 } }] });
    for (const [gone, stays] of [["x", "SUMMARY-c"], ["y", "SUMMARY-b"]]) {
      const checkpoint = await open();
      checkpoint.forget(id => id !== gone);
      const [first, summary, ...rest] = reads(checkpoint);
      expect([first, summary]).toEqual(["ask a", "SUMMARY-a"]);
      expect(rest.filter(row => row !== stays)).toEqual([...whole("b"), ...whole("c"), ...whole("d")]);
      expect(rest).toContain(stays);
    }
  });

  it("最前面那一步整个读回来：从它摘的另一份排在它后面，不跑到第一句话前面", async () => {
    const over = [turn("a", [...matter("a").entries, ...matter("b").entries]), matter("c")];
    const pair = (through: RunReach) => [part("SUMMARY-x", "a", ["x"], through), part("SUMMARY-y", "a", ["y"], through)];
    for (const [covers, parts, expected] of [
      [{ entries: 4 }, pair({ entries: 4 }), [...whole("a"), ...whole("b"), ...whole("c")]],
      ["end", [...pair({ entries: 4 }), part("SUMMARY-b", "a")], [...whole("a"), "SUMMARY-y", "ask b", "SUMMARY-b", ...whole("c")]],
      ["end", [part("SUMMARY-a", "a", [], { entries: 4 }), ...pair("end")], ["ask a", "SUMMARY-a", ...whole("b"), "SUMMARY-y", ...whole("c")]],
    ] as const) {
      const checkpoint = await (await saved({ parts, covered: [{ runId: "a", through: covers }] }, over)).open();
      checkpoint.forget(id => id !== "x");
      expect(reads(checkpoint, over)).toEqual(expected);
    }
    // The first Run as a whole, with a later one still covered.
    const checkpoint = await (await saved({ parts: [...pair("end"), part("SUMMARY-b", "b")], covered: three.covered.slice(0, 2) })).open();
    checkpoint.forget(id => id !== "x");
    expect(reads(checkpoint)).toEqual([...whole("a"), "SUMMARY-y", "ask b", "SUMMARY-b", ...whole("c"), ...whole("d")]);
  });

  it("位置前后颠倒，说不清各自替下了哪一段：作废一份就整份从原始记录读", async () => {
    const { open } = await saved({ ...three, parts: [three.parts[1]!, three.parts[0]!, three.parts[2]!] });
    const checkpoint = await open();
    checkpoint.forget(id => id !== "y");
    expect(checkpoint.snapshot).toBeUndefined();
  });

  it("开场说过的资料跟着那一段一起回来", async () => {
    const item = { kind: "text", name: "brief", resource: "r1", revision: 1, as: "original" } as const;
    const over = [turn("a", [{ kind: "told", items: [item] } as Fact, ...matter("a").entries]), matter("b"), matter("d")];
    const { open } = await saved({ parts: [part("SUMMARY-a", "a", ["x"]), part("SUMMARY-b", "b", ["y"])], covered: three.covered.slice(0, 2) }, over);
    const checkpoint = await open();
    const rows = () => historyWithCheckpoint(over, { snapshot: checkpoint.snapshot, told: () => [{ text: "THE BRIEF", origin: "t", source: "context-data", told: { name: "text:brief", telling: item } }] }).map(row => row.text);
    expect(rows()).not.toContain("THE BRIEF");
    checkpoint.forget(id => id !== "x");
    expect(checkpoint.snapshot!.parts).toHaveLength(1);
    expect(rows()).toContain("THE BRIEF");
  });

  it("旧的一版跟着那一段回来，新的一版才跟着回来；旧的已经收回，就不带新的", async () => {
    const item = (resource: string) => ({ kind: "text", name: "goal", resource, revision: 1, as: "original" }) as const, old = item("r1"), now = item("r2");
    const over = [turn("a", [{ kind: "told", items: [old] } as Fact, ...matter("a").entries]), turn("b", [{ kind: "told", items: [now] } as Fact, ...matter("b").entries]), matter("d")];
    const { open } = await saved({ parts: [part("SUMMARY-a", "a", ["x"]), part("SUMMARY-b", "b", ["y"])], covered: three.covered.slice(0, 2) }, over);
    const checkpoint = await open();
    checkpoint.forget(id => id !== "x");
    const goals = (withdrawn: boolean) => historyWithCheckpoint(over, { snapshot: checkpoint.snapshot, told: one => one.kind !== "text" || (withdrawn && one.resource === "r1") ? [] :
      [{ text: `GOAL ${one.resource}`, origin: "t", source: "context-data", told: { name: "text:goal", telling: one } }] }).map(row => row.text).filter(text => text.startsWith("GOAL"));
    expect(goals(false)).toEqual(["GOAL r1", "GOAL r2"]);
    expect(goals(true)).toEqual([]);
  });

  it("位置或来源写坏了，整份不用", async () => {
    const { open, body, rewrite } = await saved(three);
    const good = JSON.parse(body()) as { stands: Record<string, unknown>[] };
    for (const broken of [{ place: { runId: "nobody", through: "end" } }, { place: { runId: "a", through: { entries: 99 } } }, { sources: ["x", 1] }]) {
      rewrite(JSON.stringify({ ...good, stands: [{ ...good.stands[0], ...broken }, ...good.stands.slice(1)] }));
      expect((await open()).snapshot).toBeUndefined();
    }
    rewrite(JSON.stringify({ ...good, covered: [{ runId: "a", through: "end", open: [{ through: { entries: 99 } }] }] }));
    expect((await open()).snapshot).toBeUndefined();
    const { stands, ...rest } = good;
    rewrite(JSON.stringify({ ...rest, parts: stands.map(one => one.part), sources: ["x"] }));
    expect((await open()).snapshot).toBeUndefined();
  });

  it("压的时候就记下位置；放不下丢旧内容时，以前的摘要不挪窝", () => {
    const history = openingToHistory(recordedOpening(historyWithCheckpoint(turns, {}), historyWithCheckpoint(turns, {})));
    const cut = history.findIndex(record => record.text.includes("ask c"));
    const summary = { kind: "text", role: "user", text: "SUMMARY", source: "cross-session", snapshot: projectSnapshotPart({ kind: "summary", text: "SUMMARY" }) } as const;
    const once = reduceBefore({ history, cut, standsIn: [summary] });
    expect(once.find(record => record.snapshot)!.place).toEqual({ runId: "b", through: "end" });
    const released = releaseHistory({ history: once, fits: () => true, windowTokens: 40 })!.history;
    const order = released.flatMap(record => record.snapshot ? ["summary"] : record.released ? ["note"] : record.source === "user" ? [record.text] : []);
    expect(order.slice(0, 4)).toEqual(["ask a", "ask b", "summary", "ask c"]);
    expect(order).toContain("note");
    expect(partsIn(released)).toEqual([{ part: expect.objectContaining({ text: "SUMMARY" }), place: { runId: "b", through: "end" } }]);
  });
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

  it("各段只写一次：差一点就先从最早的收成几行；还不够就拿掉旧步骤、各段不动；再不够才收各段和那几行，原话最后才动", () => {
    const part = (n: number) => { const snapshot = projectSnapshotPart({ kind: "segment", rounds: [n, n], entry: `r${n}:0..r${n}:end`, title: `Title ${n}`, text: `Point ${n}.\nWay ${n} failed.\n\n${"rest ".repeat(200)}` });
      return { kind: "text" as const, role: "user" as const, text: snapshotText(snapshot.part), source: "cross-session" as const, sent: true as const, origin: "compaction", snapshot, place: { runId: `r${n}`, through: "end" as const } }; };
    const seen = (rows: readonly AgentHistoryRecord[]) => rows.map((row) => row.snapshot?.visible ?? row.text), size = (rows: readonly AgentHistoryRecord[]) => seen(rows).reduce((sum, text) => sum + text.length, 0);
    const parted = [...openingToHistory([earlier]), part(1), part(2), part(3), ...openingToHistory([task]), ...step(1, "a".repeat(6_000), { rereadable: true }), ...step(2, "b".repeat(2_000))];
    const release = (short: number) => seen(releaseHistory({ history: parted, fits: (rows) => size(rows) <= size(parted) - short, windowTokens: 100_000, keepTailRatio: 0 })!.history).join("\n");
    const full = (text: string) => [1, 2, 3].filter((n) => new RegExp(`Way ${n} failed\\.\\\\n\\\\n(?:rest ){200}`, "u").test(text));
    const little = release(500), more = release(4_500), most = release(8_400);
    expect([full(little), full(more), full(most)]).toEqual([[2, 3], [1, 2, 3], []]);
    expect(little).toContain("round 1: Title 1 (entry r1):\\n  Point 1.\\n  Way 1 failed.");
    expect([little, more, most].map((text) => text.includes("aaaa"))).toEqual([true, false, false]);
    for (const text of [little, more, most]) expect(text).toContain(earlier.text);
  });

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
