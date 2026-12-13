import { sessionCommands } from "../src/session/core/index.js";
import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { createPrologueError, type ModelEvent, type PrologueError, type Run } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createSession, createSessionLifecycle } from "../src/session/core/index.js";
import { discardRunBlocks } from "../src/session/core/run-journal.js";
import { RUN_BLOCK_KIND } from "../src/session/core/records.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { createUsageLedger } from "../src/model/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OTHER = { appId: "someone.else", appVersion: "0.1.0" };

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(host = createMemoryHost(), app = APP) {
  const runtime = await openForInspection({ app, host, network: { model: true } });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  return { host, runtime, credentialRef: written.ref };
}

function start(credentialRef: { kind: "credential"; id: string; revision: number }) {
  return {
    protocol: "openai-compatible" as const,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "m",
    credentialRef,
    messages: [{ role: "user" as const, text: "hi" }],
  };
}

function terminal(run: Run): Promise<void> {
  return new Promise((resolve) => {
    const stop = run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        stop();
        resolve();
      }
    });
  });
}

describe("Session 生命周期", () => {
  it("临时 Session 的 purge 也在开始、结束及失败时使原生命周期 proof 失效", async () => {
    const host = createMemoryHost(), lifecycle = createSessionLifecycle();
    const unused = (): never => { throw new Error("No model or resource work belongs to this lifecycle test."); };
    const deps = { host, lifecycle,
      store: new ScopedStorage(host.storage, { app: APP, ownerSubjectId: "person", runtimeInstanceId: "proof-test" }),
      assembled: { model: false, typedFunction: false, agent: false, workspace: false },
      track: unused, branchCompaction: () => ({ branchSummaryChars: 100 }), entryLimits: { maxEntries: 10, maxEntryBytes: 1000 },
      newId: () => "ephemeral-proof", selectAdapter: unused, bindAttachments: unused, assertBindable: unused, usage: createUsageLedger() };
    const session = await createSession(deps, { ephemeral: true });
    const preview = await session.previewPurge(), before = lifecycle.capture(session.ref);
    let release!: () => void;
    const held = lifecycle.serialize(session.ref.id, () => new Promise<void>(resolve => { release = resolve; }));
    await Promise.resolve();
    const purging = session.purge(preview), during = lifecycle.capture(session.ref);
    expect(before()).toBe(false); expect(during()).toBe(false);
    release(); await held; await purging;
    expect(session.state).toBe("purged"); expect(before()).toBe(false); expect(during()).toBe(false);
    const other = await createSession({ ...deps, newId: () => "another-proof" }, { ephemeral: true });
    const invalid = await other.previewPurge(), beforeFailure = lifecycle.capture(other.ref);
    await expect(other.purge({ ...invalid, atVersion: invalid.atVersion + 1 })).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
    expect(beforeFailure()).toBe(false);
  });

  it("默认落盘且加密——记录挂着加密体", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    expect(session.state).toBe("active");
    expect(session.ephemeral).toBe(false);
    const record = await hostRows(runtime).get({ kind: "sessions", id: session.ref.id });
    expect(record?.hasSecureBody).toBe(true);
  });

  it("临时 Session 要显式声明，且不落盘", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create({ ephemeral: true });
    expect(session.ephemeral).toBe(true);
    expect(await hostRows(runtime).get({ kind: "sessions", id: session.ref.id })).toBeUndefined();
  });

  it("没有落盘能力时，持久 Session 创建失败，临时的仍可用", async () => {
    const host = createMemoryHost({ capabilities: { storage: "absent" } });
    const runtime = await openForInspection({ app: APP, host });
    const error = await failure(() => runtime.sessions.create());
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    await expect(runtime.sessions.create({ ephemeral: true })).resolves.toBeDefined();
  });

  it("归档之后能按引用再打开，状态就是归档", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await session.archive();
    expect(session.state).toBe("archived");

    const reopened = await runtime.sessions.open(session.ref);
    expect(reopened?.state).toBe("archived");
    // 归档不是删除——能恢复成活跃。
    await reopened?.restore();
    expect((await runtime.sessions.open(session.ref))?.state).toBe("active");
  });

  it("归档的 Session 不能开 Run", async () => {
    const { runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    await session.archive();
    const error = await failure(() => session.startRun(start(credentialRef)));
    expect(error.code).toBe("SESSION_NOT_ACTIVE");
  });

  it("清除之后不可读，也打不开", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    const preview = await session.previewPurge();
    await session.purge(preview);
    expect(session.state).toBe("purged");

    // 正文与密钥作废；同 key 只保留可恢复、可重读的原决定回执。
    expect(await runtime.sessions.open(session.ref)).toBeUndefined();
    expect(await hostRows(runtime).get({ kind: "sessions", id: session.ref.id })).toMatchObject({
      hasSecureBody: false, metadata: { state: "purged", purge: { preview, phase: "complete" } },
    });
    expect(await runtime.sessions.purge(preview)).toEqual({ state: "purged", preview, version: preview.atVersion + 2 });
  });

  it("过期预览不能拿来真删", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    const stale = await session.previewPurge();
    // 预览之后状态又变过——那份预览就作废了。
    await session.archive();
    const error = await failure(() => session.purge(stale));
    expect(error.code).toBe("SESSION_PURGE_PREVIEW_STALE");
    // 没删掉。
    expect(await runtime.sessions.open(session.ref)).toBeDefined();
  });

  it("别的 Session 的预览不能用来删这一个", async () => {
    const { runtime } = await ready();
    const mine = await runtime.sessions.create();
    const other = await runtime.sessions.create();
    const error = await failure(async () => mine.purge(await other.previewPurge()));
    expect(error.code).toBe("SESSION_NOT_ACTIVE");
  });

  it("清除之后不能归档也不能恢复", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await session.purge(await session.previewPurge());
    expect((await failure(() => session.archive())).code).toBe("SESSION_NOT_ACTIVE");
    expect((await failure(() => session.restore())).code).toBe("SESSION_NOT_ACTIVE");
  });

  it("异应用打不开——看到的是「没有」", async () => {
    // 共用一个 Host，隔离只能来自应用身份。
    const host = createMemoryHost();
    const mine = await ready(host, APP);
    const theirs = await ready(host, OTHER);
    const session = await mine.runtime.sessions.create();

    expect(await theirs.runtime.sessions.open(session.ref)).toBeUndefined();
    expect(await mine.runtime.sessions.open(session.ref)).toBeDefined();
  });
});

describe("Run 终态回放", () => {
  it("已终态的 Run 按精确引用回放，Provider 调用次数为零", async () => {
    const { host, runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await terminal(run);
    expect(run.state).toBe("completed");

    const afterRun = host.commandCount();
    const replayed = await session.replay(run.ref);

    // 回放读的是事件账——一条 Host 命令都没多发。
    expect(host.commandCount()).toBe(afterRun);
    expect(replayed.some((event) => event.type === "completed")).toBe(true);
    expect(replayed.some((event) => event.type === "text-delta")).toBe(true);
  });

  it("回放两次给出同一份账", async () => {
    const { runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await terminal(run);
    expect(await session.replay(run.ref)).toEqual(await session.replay(run.ref));
  });

  it("没到终态的引用不可回放，也不会悄悄再打一次模型", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await new Promise((resolve) => setTimeout(resolve, 10));

    const before = host.commandCount();
    const error = await failure(() => session.replay(run.ref));
    expect(error.code).toBe("RUN_NOT_REPLAYABLE");
    expect(host.commandCount()).toBe(before);
    await run.cancel();
  });

  it("不是本 Session 的 Run 引用不可回放", async () => {
    const { runtime, credentialRef } = await ready();
    const a = await runtime.sessions.create();
    const b = await runtime.sessions.create();
    const run = await a.startRun(start(credentialRef));
    await terminal(run);
    expect((await failure(() => b.replay(run.ref))).code).toBe("RUN_NOT_REPLAYABLE");
  });

  it("取消的 Run 也是终态，回放读到取消", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await new Promise((resolve) => setTimeout(resolve, 10));
    await run.cancel();
    expect(run.state).toBe("cancelled");
    expect((await session.replay(run.ref)).some((event) => event.type === "cancelled")).toBe(true);
  });

  it("持久 Session 在开跑前就有 Run 记录，终态目录里还没有", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    const records = (await hostRows(runtime).list({ kind: "runs" })).records.filter((one) => !one.tombstoned);
    expect(records).toHaveLength(1);
    expect(records[0]?.metadata).toMatchObject({
      sessionId: session.ref.id,
      runId: run.ref.id,
      state: "prepared",
    });
    expect(typeof records[0]?.metadata.startedAtMs).toBe("number");
    expect(await session.terminalRuns()).toEqual([]);
    await run.cancel();
    expect(await session.terminalRuns()).toEqual([run.ref]);
  });

  it("不合法输入不会留下已执行的 Run 记录", async () => {
    const { runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    const error = await failure(() =>
      session.startRun({ ...start(credentialRef), endpoint: "http://insecure.example" }),
    );
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
    expect((await hostRows(runtime).list({ kind: "runs" })).records.filter((one) => !one.tombstoned)).toEqual([]);
  });

  it.each([true, false])("开始记录失败则不开模型，也不留下假历史，原生错误=%s", async typed => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const original = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => {
      if (String(input.kind).endsWith("~runs") || input.kind === "runs") {
        if (typed) throw createPrologueError("STORAGE_UNAVAILABLE", "storage busy");
        throw Object.assign(new Error("disk full"), { code: "STORAGE_UNAVAILABLE" });
      }
      return original(input);
    };
    const session = await runtime.sessions.create();
    let modelCalls = 0;
    const originalPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (input) => {
      modelCalls += 1;
      return originalPrepare(input);
    };
    const error = await failure(() => session.startRun(start(credentialRef)));
    expect(error.code).toBe("SESSION_LEDGER_COMMIT_FAILED");
    expect(modelCalls).toBe(0);
    expect(await session.terminalRuns()).toEqual([]);
    expect((await runtime.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
  });

  it("临时 Session 的 Run 不落盘，本次进程仍能看见", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const session = await runtime.sessions.create({ ephemeral: true });
    const run = await session.startRun(start(credentialRef));
    expect((await hostRows(runtime).list({ kind: "runs" })).records).toEqual([]);
    expect((await runtime.listOpenWork()).items.some((item) => item.id === run.ref.id)).toBe(true);
    await run.cancel();
  });

  it("清除会清掉未结束的 Run 记录，迟到终态不能写回来", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    const published: ModelEvent[] = [];
    run.subscribe(event => published.push(event));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const deleting = (await runtime.sessions.open(session.ref))!;
    await deleting.purge(await deleting.previewPurge());
    const alreadyPublished = [...published];
    expect((await hostRows(runtime).list({ kind: "runs" })).records.filter((one) => !one.tombstoned)).toEqual([]);
    await run.cancel();
    expect(published).toEqual(alreadyPublished);
    expect((await hostRows(runtime).list({ kind: "runs" })).records.filter((one) => !one.tombstoned)).toEqual([]);
    expect(await runtime.sessions.open(session.ref)).toBeUndefined();
  });

  it("开始后的注入消费提交被挂住时清除，也不能在最后一次 await 后派模型", async () => {
    const { host, runtime, credentialRef } = await ready(createMemoryHost({ script: { hang: true } }));
    const session = await runtime.sessions.create();
    await sessionCommands(session).acceptInjected({ envelope: { kind: "envelope", id: "in-flight", revision: 1 }, from: session.ref, text: "kept in the prepared run" });
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const commit = host.storage.commitBatch.bind(host.storage), prepare = host.prepareModelNetwork.bind(host);
    let modelCalls = 0;
    host.storage.commitBatch = async inputs => {
      if (inputs.some(input => input.kind.endsWith("~sessions") && Array.isArray(input.metadata.injected) && input.metadata.injected.length === 0)) { enter(); await held; }
      return commit(inputs);
    };
    host.prepareModelNetwork = async input => { modelCalls++; return prepare(input); };
    const starting = session.startRun(start(credentialRef)).then(() => "unexpected-start", (error: { code: string }) => error.code);
    try {
      await entered;
      const purging = runtime.sessions.purge(await session.previewPurge()).then(() => "unexpected-purge", (error: { code: string }) => error.code);
      release();
      expect(await starting).toBe("SESSION_NOT_ACTIVE");
      expect(await purging).toBe("SESSION_PURGE_PREVIEW_STALE");
      expect(modelCalls).toBe(0);
      expect((await runtime.sessions.inspectRecovery(session.ref)).runs).toHaveLength(1);
      await runtime.sessions.purge(await session.previewPurge());
      expect((await hostRows(runtime).list({ kind: "runs" })).records).toEqual([]);
    } finally { release(); await runtime.shutdown(); }
  });

  it("开始记录提交被挂住时清除，完成后不得再派模型或留下 Run", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    let recordKey: { kind: string; id: string } | undefined;
    let entered!: () => void;
    let release!: () => void;
    const atStartCommit = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let modelCalls = 0;
    const originalCommit = host.storage.commit.bind(host.storage);
    const originalPrepare = host.prepareModelNetwork.bind(host);
    host.storage.commit = async (input) => {
      if ((String(input.kind).endsWith("~runs") || input.kind === "runs") && recordKey === undefined) {
        recordKey = { kind: input.kind, id: input.id };
        entered();
        await held;
      }
      return originalCommit(input);
    };
    host.prepareModelNetwork = async (input) => {
      modelCalls += 1;
      return originalPrepare(input);
    };
    const session = await runtime.sessions.create();
    let run: Run | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const starting = session.startRun(start(credentialRef)).then(
      (value) => {
        run = value;
        return "started";
      },
      (error: { code?: string }) => error.code,
    );
    await atStartCommit;
    const purging = session.purge(await session.previewPurge());
    const purgedWhileHeld = await Promise.race([
      purging.then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), 300);
      }),
    ]);
    clearTimeout(timer);
    release();
    await starting;
    await purging;
    await run?.cancel();
    expect(session.state).toBe("purged");
    if (recordKey === undefined) {
      throw new Error("No initial Run commit was observed.");
    }
    const stored = await host.storage.get(recordKey);
    const report = await runtime.listOpenWork();
    expect({
      modelCallsAfterCompletedPurge: purgedWhileHeld ? modelCalls : 0,
      unclearedRunRecord: stored !== undefined && !stored.tombstoned,
      unfinishedRunIds: report.items.filter((item) => item.kind === "run").map((item) => item.id),
    }).toEqual({
      modelCallsAfterCompletedPurge: 0,
      unclearedRunRecord: false,
      unfinishedRunIds: [],
    });
  }, 20_000);

  it("删一跑的过程块：元数据读不出的块只认整个编号对上的，编号带点的别的跑不按前缀误删（R4-10 第三轮 L2）", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      for (const id of ["s.r1.0", "s.r1.1", "s.r1.x.0"]) await hostRows(runtime).commit({ kind: RUN_BLOCK_KIND, id, expectedVersion: 0, metadata: {} });
      await discardRunBlocks(hostRows(runtime), "s", "r1");
      const left = (await hostRows(runtime).list({ kind: RUN_BLOCK_KIND })).records.filter(one => !one.tombstoned).map(one => one.id);
      expect(left).toEqual(["s.r1.x.0"]);
    } finally { await runtime.shutdown(); }
  });
});

describe("Run 事件发布", () => {
  it("过程写入挂起时流式文字已推、边界事件不推；已存的是已推的前缀，连续片段合成一块，终态回放等于已推", async () => {
    const { runtime, host, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const commit = host.storage.commit.bind(host.storage);
    let snapshots = 0;
    let concurrent = 0;
    let maxConcurrent = 0;
    host.storage.commit = async input => {
      if (!input.kind.endsWith("~run-blocks")) return commit(input);
      snapshots += 1;
      maxConcurrent = Math.max(maxConcurrent, ++concurrent);
      try { enter(); await held; return await commit(input); }
      finally { concurrent -= 1; }
    };
    const run = await sessionCommands(session).startRun(start(credentialRef), async ({ emit, flushProgress }) => {
      for (let i = 0; i < 100; i += 1) emit({ type: "text-delta", text: `${i} ` });
      emit({ type: "tool-call", call: { id: "c1", name: "read", input: {} } });
      for (let i = 0; i < 5; i += 1) emit({ type: "reasoning-delta", text: `after ${i}` });
      await flushProgress();
      emit({ type: "completed" });
    });
    const seen: ModelEvent[] = [];
    run.subscribe(event => seen.push(event));
    try {
      await entered;
      // 写着的这一块里有一条边界事件：它和排在它后面的流式文字都等这一块存下。
      expect(seen.map(event => event.type)).toEqual(["prompt", ...Array<string>(100).fill("text-delta")]);
      const saved = await session.readRunProgress(run.ref);
      expect(seen.slice(0, saved.length)).toEqual(saved);
      expect(saved.map(event => event.type)).toEqual(["prompt"]);
      expect(await session.terminalRuns()).toEqual([]);
      const ended = terminal(run);
      release();
      await ended;
      expect(seen.map(event => event.type).slice(100)).toEqual(["text-delta", "tool-call", ...Array<string>(5).fill("reasoning-delta"), "completed"]);
      expect(await session.replay(run.ref)).toEqual(seen);
      expect({ snapshots, maxConcurrent }).toEqual({ snapshots: 1, maxConcurrent: 1 });
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records).toEqual([]);
    } finally { release(); await runtime.shutdown(); }
  });

  it("过程持久化失败时取消驱动，不派下一步，也不发布假完成", async () => {
    const { runtime, host, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async input => {
      if (input.kind.endsWith("~run-blocks")) throw new Error("disk full");
      return commit(input);
    };
    let nextStep = 0;
    let cancelled = 0;
    const run = await sessionCommands(session).startRun(start(credentialRef), async ({ emit, flushProgress, onCancelRequest }) => {
      onCancelRequest(() => { cancelled += 1; });
      emit({ type: "text-delta", text: "Uncommitted progress" });
      await flushProgress();
      nextStep += 1;
      emit({ type: "completed" });
    });
    try {
      await terminal(run);
      const events = await session.replay(run.ref);
      expect({ nextStep, cancelled, state: run.state }).toEqual({ nextStep: 0, cancelled: 1, state: "failed" });
      expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "SESSION_LEDGER_COMMIT_FAILED" } });
      expect(events.some(event => event.type === "completed")).toBe(false);
    } finally { await runtime.shutdown(); }
  });

  it("清除与正在保存的过程交错时，不留下或复活 Run", async () => {
    const { runtime, host, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async input => {
      if (input.kind.endsWith("~run-blocks")) { enter(); await held; }
      return commit(input);
    };
    const run = await sessionCommands(session).startRun(start(credentialRef), async ({ emit, flushProgress }) => {
      emit({ type: "text-delta", text: "Before purge" });
      await flushProgress();
      emit({ type: "text-delta", text: "After purge request" });
      await flushProgress();
      emit({ type: "completed" });
    });
    try {
      await entered;
      const purging = session.purge(await session.previewPurge());
      release();
      await purging;
      await run.cancel();
      expect(await runtime.sessions.open(session.ref)).toBeUndefined();
      expect((await hostRows(runtime).list({ kind: "runs" })).records.filter(record => !record.tombstoned)).toEqual([]);
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records).toEqual([]);
    } finally { release(); await runtime.shutdown(); }
  });

  it("订阅回调同步请求暂停时，每个观察者按账序各收到一次工具结果", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"read-once","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
                "data: [DONE]\n",
              ],
            },
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"content":"Finished."}}]}\n',
                "data: [DONE]\n",
              ],
            },
          ],
        },
        files: { "a.ts": "export const a = 1;\n" },
      }),
      preset: "local-agent",
      network: { model: true },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const { run, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "Read a.ts once." }],
      },
      agent: { idempotencyKey: "read-once-with-pause", mode: "plan" },
    });
    const before: ModelEvent[] = [];
    const after: ModelEvent[] = [];
    const ended = new Promise<void>((resolve) => {
      run.subscribe((event) => {
        before.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        control.pause();
      }
    });
    run.subscribe((event) => {
      after.push(event);
    });
    const paused = new Promise<void>((resolve) => {
      const stop = control.subscribe(() => {
        if (control.state === "paused") {
          stop();
          resolve();
        }
      });
    });
    await paused;
    control.resume();
    await ended;
    const ledger = await session.replay(run.ref);
    const sequence = (events: readonly ModelEvent[]) =>
      events.flatMap((event) =>
        event.type === "tool-result" ? [event.name] : event.type === "agent-control" ? [event.state] : [],
      );
    expect({
      recordedToolResults: ledger.filter((event) => event.type === "tool-result").length,
      before: sequence(before),
      after: sequence(after),
    }).toEqual({
      recordedToolResults: 1,
      before: ["read", "pausing", "paused", "running"],
      after: ["read", "pausing", "paused", "running"],
    });
    await runtime.shutdown();
  }, 20_000);

  it("迟到订阅者在历史回放里请求暂停时，每个观察者按账序各收到一次", async () => {
    const host = createMemoryHost({
      script: {
        turns: [
          {
            frames: [
              'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"read-once","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
              "data: [DONE]\n",
            ],
          },
          {
            frames: [
              'data: {"choices":[{"index":0,"delta":{"content":"Finished."}}]}\n',
              "data: [DONE]\n",
            ],
          },
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    let prepared = 0;
    let releaseModel = (): void => undefined;
    const heldModel = new Promise<void>((resolve) => {
      releaseModel = resolve;
    });
    const originalPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (input) => {
      prepared += 1;
      if (prepared === 2) {
        await heldModel;
      }
      return originalPrepare(input);
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const session = await runtime.sessions.create();
      const { run, control } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "Read a.ts once." }],
        },
        agent: { idempotencyKey: "read-once-with-pause", mode: "plan" },
      });
      const live: ModelEvent[] = [];
      const late: ModelEvent[] = [];
      const firstTool = new Promise<void>((resolve) => {
        run.subscribe((event) => {
          live.push(event);
          if (event.type === "tool-result") {
            resolve();
          }
        });
      });
      await firstTool;
      let paused = false;
      let publishedPause = (): void => undefined;
      const pausePublished = new Promise<void>((resolve) => { publishedPause = resolve; });
      run.subscribe((event) => {
        late.push(event);
        if (event.type === "agent-control" && event.state === "pausing") publishedPause();
        if (event.type === "tool-result" && !paused) {
          paused = true;
          control.pause();
        }
      });
      // 持久事件在保存之后发布；同步 pause 请求不等于已经发布。
      await pausePublished;
      const sequence = (events: readonly ModelEvent[]) =>
        events.flatMap((event) =>
          event.type === "tool-result" ? [event.name] : event.type === "agent-control" ? [event.state] : [],
        );
      expect({ live: sequence(live), late: sequence(late) }).toEqual({
        live: ["read", "pausing"],
        late: ["read", "pausing"],
      });
    } finally {
      releaseModel();
      await runtime.shutdown();
    }
  }, 20_000);
});

describe("App session versus the internal journal", () => {
  it("only the SDK can drive the run, adopt history or inject an unreceived envelope", async () => {
    const { runtime, credentialRef } = await ready();
    try {
      const session = await runtime.sessions.create();
      const issued = await session.fork({ inheritance: "none" });
      const opened = (await runtime.sessions.open(issued.session.ref))!;
      for (const value of [session, issued.session, opened]) {
        for (const key of ["adoptRun", "adoptEntries", "pendingInjections", "acceptInjected", "noteRewound"]) {
          expect(key in value).toBe(false);
        }
      }
      let called = false;
      await expect(Reflect.apply(session.startRun, session, [start(credentialRef), () => { called = true; }]))
        .rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(called).toBe(false);
      expect(await session.terminalRuns()).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it.each([true, false])("live observers and replay cannot edit another consumer's history, temporary=%s", async ephemeral => {
    const { runtime, credentialRef } = await ready();
    try {
      const session = await runtime.sessions.create({ ephemeral });
      const original = { ...session.ref };
      Reflect.set(session.ref, "id", "edits");
      expect(session.ref).toEqual(original);
      const request = start(credentialRef);
      const work = session.startRun(request);
      request.messages[0]!.text = "changed after submitting";
      const run = await work;
      const ref = { ...run.ref };
      Reflect.set(run.ref, "id", "changed");
      expect(run.ref).toEqual(ref);
      const seen: string[] = [];
      run.subscribe(event => { if (event.type === "prompt") Reflect.set(event, "text", "mutated"); });
      run.subscribe(event => { if (event.type === "prompt") seen.push(event.text); });
      await terminal(run);
      expect(seen).toEqual(["hi"]);
      const history = await session.replay(ref);
      const prompt = history.find(one => one.type === "prompt")!;
      expect(prompt.text).toBe("hi");
      Reflect.set(prompt, "text", "not mine");
      Reflect.set(history, "length", 0);
      expect((await session.replay(ref)).find(one => one.type === "prompt")?.text).toBe("hi");
      await expect(session.replay({ ...ref, revision: 2 })).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    } finally { await runtime.shutdown(); }
  });

  it("rewind is bound to the previewing Session and its target survives caller edits", async () => {
    const { runtime, credentialRef } = await ready();
    try {
      const session = await runtime.sessions.create(), other = await runtime.sessions.create();
      const run = await session.startRun(start(credentialRef));
      await terminal(run);
      const to = { run: { ...run.ref }, seq: 0 };
      const preview = runtime.sessions.previewRewind({ session, to, scope: "conversation-only" });
      to.seq = 1000;
      const plan = await preview;
      await expect(runtime.sessions.rewind({ session: other, plan })).rejects.toMatchObject({ code: "SESSION_REWIND_TARGET_INVALID" });
      await expect(runtime.sessions.rewind({ session, plan: { ...plan } })).rejects.toMatchObject({ code: "SESSION_REWIND_TARGET_INVALID" });
      expect(await other.rewinds()).toEqual([]);
      Reflect.set(plan.target, "seq", 2);
      const receipt = await runtime.sessions.rewind({ session, plan });
      expect(receipt.target).toEqual({ run: run.ref, seq: 0 });
      expect(await session.rewinds()).toMatchObject([{ runId: run.ref.id, seq: 0 }]);
    } finally { await runtime.shutdown(); }
  });
});

describe("Session request snapshots", () => {
  it("opens exactly the requested session and never widens a fork while waiting", async () => {
    const { runtime, credentialRef } = await ready();
    try {
      const parent = await runtime.sessions.create(), other = await runtime.sessions.create();
      const run = await parent.startRun(start(credentialRef));
      await terminal(run);
      const ref = { ...parent.ref };
      const opened = runtime.sessions.open(ref);
      ref.id = other.ref.id;
      expect((await opened)?.ref).toEqual(parent.ref);
      expect(await runtime.sessions.open({ ...parent.ref, revision: 2 })).toBeUndefined();
      const request: { inheritance: "none" | "all" } = { inheritance: "none" };
      const fork = parent.fork(request);
      request.inheritance = "all";
      const { session, receipt } = await fork;
      expect(receipt.inherited).toEqual([]);
      expect(await session.terminalRuns()).toEqual([]);
      await expect(parent.fork({ inheritance: "anchored", anchor: { ...run.ref, revision: 2 } }))
        .rejects.toMatchObject({ code: "SESSION_FORK_INVALID" });
    } finally { await runtime.shutdown(); }
  });
  it.each([false, true])("holds annotations and privacy across awaits, ephemeral=%s", async ephemeral => {
    const { runtime, credentialRef } = await ready();
    try {
      const session = await runtime.sessions.create({ ephemeral });
      const run = await session.startRun(start(credentialRef));
      await terminal(run);
      const patch = { privacy: true, tags: ["keep"] };
      const saving = session.updateMetadata(patch);
      patch.privacy = false; patch.tags[0] = "switched";
      expect(await saving).toMatchObject({ privacy: true, tags: ["keep"] });
      const about = { run: { ...run.ref } }, data = { note: "kept" };
      const pending = session.appendEntry({ key: "snapshot", about, data });
      about.run.id = "made-up"; data.note = "mutated";
      const entry = await pending;
      Reflect.set(entry.about!.run, "id", "switched");
      expect(await session.entries()).toMatchObject([{ data: { note: "kept" }, about: { run: run.ref } }]);
    } finally { await runtime.shutdown(); }
  });
});
