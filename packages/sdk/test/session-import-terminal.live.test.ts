import { sessionCommands } from "../src/session/core/index.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, readReportedUsage, type PrologueError } from "../src/index.js";
import { fingerprintText, mintRef } from "../src/kernel/core/index.js";
import { buildExport } from "../src/session/core/export.js";
import type { ModelEvent } from "../src/model/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "session-import-"));
});
afterEach(() => {
  rmSync(store, { recursive: true, force: true });
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

const PROMPT: ModelEvent = { type: "prompt", role: "user", text: "hi", atMs: 1 };
const DONE: ModelEvent = { type: "cancelled" };

// 真实 Host 证据：真实磁盘落盘，没有模型参与——只验导入这道门。
describe("非终态事件账不可按完成导入", () => {
  it("最后一条非终态的包：明确失败、零落盘", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const dirty = buildExport({
      sessionId: "someone",
      runs: [{ runId: "r1", events: [PROMPT] }],
    });
    const error = await failure(() => runtime.sessions.import(dirty));
    expect(error.code).toBe("SESSION_EXPORT_INVALID");
    await runtime.shutdown();
  });

  it("空账的包：同样失败，不编一个完成出来", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const empty = buildExport({ sessionId: "someone", runs: [{ runId: "r1", events: [] }] });
    const error = await failure(() => runtime.sessions.import(empty));
    expect(error.code).toBe("SESSION_EXPORT_INVALID");
    await runtime.shutdown();
  });

  it("摘要正确的坏事件、Run 与条目在首次写入前拒绝", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    const invalidRuns: unknown[] = [
      [{ runId: "r1", events: [{ ...PROMPT, steerId: "input", acceptedAtMs: "not-a-time" }, DONE] }],
      [{ runId: "r1", events: [{ ...PROMPT, steerId: "input", acceptedAtMs: null }, DONE] }],
      [{ runId: "r1", events: [{ type: "tool-call", call: null }, DONE] }],
      [{ runId: "r1", events: [{ type: "tool-call", call: { id: "c", name: "tool", input: [] } }, DONE] }],
      [{ runId: "r1", events: [{ type: "todo-changed", items: [null] }, DONE] }],
      [{ runId: "r1", events: [{ type: "usage", receipt: {} }, DONE] }],
      [{ runId: "r1", events: [{ type: "usage", callId: 3, receipt: readReportedUsage({ input_tokens: 100 }) }, DONE] }],
      [{ runId: "r1", events: [DONE, PROMPT, DONE] }],
      [{ runId: "r1", events: [null, DONE] }],
      [{ runId: "r1", events: [PROMPT, null] }],
      [{ runId: "r1", events: [DONE] }, { runId: "r1", events: [DONE] }],
      [{ runId: "../bad", events: [DONE] }], [null],
    ];
    const validRuns = [{ runId: "r1", events: [PROMPT, DONE] }];
    const bodies = [
      ...invalidRuns.map(runs => ({ formatVersion: 2, sessionId: "source", runs })),
      ...[null, { seq: 1, atMs: 2, key: "entry", data: {}, about: { run: mintRef("run", "missing") } },
        { seq: 1, atMs: "bad", key: "entry", data: {} },
        { seq: 1, atMs: 2, key: "", data: {} },
      ].map(entry => ({ formatVersion: 2, sessionId: "source", runs: validRuns, entries: [entry] })),
    ];
    const before = await runtime.sessions.list();
    for (const body of bodies) {
      const pack = { ...body, digest: fingerprintText(JSON.stringify(body)) };
      await expect(runtime.sessions.import(pack)).rejects.toMatchObject({ code: "SESSION_EXPORT_INVALID" });
      expect(await runtime.sessions.list()).toEqual(before);
    }
    await runtime.shutdown();
    const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    expect(await reopened.sessions.list()).toEqual(before);
    await reopened.shutdown();
  });

  it("直接 adopt 非终态账：第二道门同样拦下，不编完成", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const session = await runtime.sessions.create();
    const error = await failure(() => sessionCommands(session).adoptRun(mintRef("run", "r9"), [PROMPT]));
    expect(error.code).toBe("RUN_NOT_REPLAYABLE");
    await runtime.shutdown();
  });

  it("整轮回路：收养终态账→导出→换实例导入→回放一致", async () => {
    const first = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const before = await first.sessions.create();
    await sessionCommands(before).adoptRun(mintRef("run", "r1"), [PROMPT, DONE]);
    const pack = await before.exportPackage();
    await first.shutdown();

    // 换实例 = 新进程等价物，不共享内存；包是唯一的交接物。
    const second = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const after = await second.sessions.import(pack);
    expect((await after.replay(mintRef("run", "r1"))).at(-1)?.type).toBe("cancelled");
    await second.shutdown();
  });

  it("导入及分叉的开始观察器可回读继承历史，写入失败无通知", async () => {
    const host = createNodeHost({ storageRoot: store });
    let fail = false;
    const storage = new Proxy(host.storage, { get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== "function") return value;
      if (!["commit", "commitGuarded", "commitBatch"].includes(String(key))) return value.bind(target);
      return async (...args: unknown[]) => {
        const rows = Array.isArray(args[0]) ? args[0] : [args[0]];
        if (fail && rows.some(row => row.kind.endsWith("~runs"))) throw new Error("interrupted adoption");
        return value.apply(target, args);
      };
    } });
    const runtime = await createRuntime({ app: APP, host: { ...host, storage }, preset: "local-agent" });
    try {
      const events: unknown[] = [];
      runtime.hooks.register({ id: "ready", event: "session-start", blocking: true, async handler(context) {
        const id = context.origin!.session!;
        const opened = (await runtime.sessions.open(mintRef("session", id)))!;
        events.push([id, (await opened.exportPackage()).runs.map(run => run.events)]);
        return { kind: "allow" };
      } });
      const clean = buildExport({ sessionId: "origin", runs: [{ runId: "r1", events: [PROMPT, DONE] }] });
      const imported = await runtime.sessions.import(clean);
      expect(events).toEqual([[imported.ref.id, [[PROMPT, DONE]]]]);
      const { session: child } = await imported.fork({ inheritance: "all" });
      expect(events[1]).toEqual([child.ref.id, [[PROMPT, DONE]]]);
      fail = true;
      await expect(runtime.sessions.import(clean)).rejects.toThrow();
      await expect(imported.fork({ inheritance: "all" })).rejects.toThrow();
      expect(events).toHaveLength(2);
    } finally { await runtime.shutdown(); }
  });

  it("终态结尾的包：照常导入、可回放", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const clean = buildExport({
      sessionId: "someone",
      runs: [{ runId: "r1", events: [PROMPT, DONE] }],
    });
    const session = await runtime.sessions.import(clean);
    expect((await session.replay(mintRef("run", "r1"))).at(-1)?.type).toBe("cancelled");
    await runtime.shutdown();
  });
});

it("长历史回读不为每轮另开会话目录，重复读取命中最近回执", async () => {
  const host = createNodeHost({ storageRoot: store });
  const get = host.storage.get.bind(host.storage);
  let directory = 0, ledgers = 0;
  host.storage.get = async request => {
    if (request.kind.endsWith("~sessions")) directory++;
    if (request.kind.endsWith("~runs")) ledgers++;
    return get(request);
  };
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
  try {
    const runs = Array.from({ length: 100 }, (_, index) => ({ runId: "r" + index, events: [PROMPT, DONE] }));
    const created = await runtime.sessions.import(buildExport({ sessionId: "original", runs }));
    const session = (await runtime.sessions.open(created.ref))!;
    expect((await session.conversation()).turns).toHaveLength(runs.length);
    directory = ledgers = 0;
    expect((await session.conversation()).turns.map(turn => turn.runRef.id)).toEqual(runs.map(run => run.runId));
    expect(directory).toBeLessThanOrEqual(2);
    expect(ledgers).toBeLessThan(runs.length);
    directory = 0;
    expect((await session.exportPackage()).runs).toHaveLength(100);
    expect(directory).toBeLessThanOrEqual(2);
  } finally { await runtime.shutdown(); }
});

it("第二轮、条目写入失败后重开无残缺会话，已提交的失回执导入可完整打开", async () => {
  const host = createNodeHost({ storageRoot: store });
  let fault = "";
  const storage = new Proxy(host.storage, { get(target, key) {
    const value = Reflect.get(target, key);
    if (typeof value !== "function") return value;
    if (!["commit", "commitGuarded", "commitBatch"].includes(String(key))) return value.bind(target);
    return async (...args: unknown[]) => {
      const rows = Array.isArray(args[0]) ? args[0] : [args[0]];
      if (fault === "second" && rows.some(row => row.kind.endsWith("~runs") && row.id.endsWith("r2")) ||
          fault === "entries" && rows.some(row => row.kind.endsWith("~entries"))) throw new Error("interrupted");
      const result = await value.apply(target, args);
      if (fault === "reply" && rows.some(row => row.kind.endsWith("~sessions"))) {
        fault = "";
        throw new Error("reply lost");
      }
      return result;
    };
  } });
  const runtime = await createRuntime({ app: APP, host: { ...host, storage }, preset: "local-agent" });
  const source = buildExport({ sessionId: "origin", runs: ["r1", "r2"].map(runId => ({runId, events: [PROMPT, DONE]})),
    entries: [{key: "note", data: "kept", seq: 1, atMs: 2}] });
  try {
    const original = await runtime.sessions.import(source);
    fault = "second";
    await expect(runtime.sessions.import(source)).rejects.toThrow();
    fault = "entries";
    await expect(original.fork({ inheritance: "all" })).rejects.toThrow();
    expect((await runtime.sessions.list()).sessions.map(one => one.ref.id)).toEqual([original.ref.id]);
    fault = "reply";
    const copy = await runtime.sessions.import(source);
    expect(fault).toBe("");
    expect((await copy.entries())[0]?.data).toBe("kept");
  } finally { await runtime.shutdown(); }
  const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }), preset: "local-agent" });
  try {
    const rows = (await reopened.sessions.list()).sessions;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const exported = await (await reopened.sessions.open(row.ref))!.exportPackage();
      expect(exported.runs).toEqual(source.runs);
      expect(exported.entries).toEqual(source.entries);
    }
  } finally { await reopened.shutdown(); }
});

it("导出读首轮时另一个句柄记入下一轮和条目，本次与下次的包都能独立导入", async () => {
  const host = createNodeHost({ storageRoot: store });
  const get = host.storage.get.bind(host.storage);
  const reached = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  let pause = false;
  host.storage.get = async request => {
    if (pause && request.kind.endsWith("~runs")) {
      pause = false;
      reached.resolve();
      await resume.promise;
    }
    return get(request);
  };
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
  try {
    const first = await runtime.sessions.import(buildExport({ sessionId: "origin", runs: [{ runId: "a", events: [PROMPT, DONE] }] }));
    const other = (await runtime.sessions.open(first.ref))!;
    await other.appendEntry({ key: "initial", data: "keep" });
    pause = true;
    const reading = first.exportPackage();
    await reached.promise;
    const run = mintRef("run", "b");
    await sessionCommands(other).adoptRun(run, [PROMPT, DONE]);
    await other.appendEntry({ key: "later", data: "keep too", about: { run } });
    resume.resolve();
    const copy = await runtime.sessions.import(await reading);
    expect((await copy.terminalRuns()).map(item => item.id)).toEqual(["a"]);
    expect((await copy.entries()).map(item => item.key)).toEqual(["initial"]);
    const after = await runtime.sessions.import(await first.exportPackage());
    expect((await after.terminalRuns()).map(item => item.id)).toEqual(["a", "b"]);
    expect((await after.entries()).map(item => item.key)).toEqual(["initial", "later"]);
  } finally { resume.resolve(); await runtime.shutdown(); }
});
