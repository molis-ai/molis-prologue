import { sessionCommands } from "../src/session/core/index.js";
import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import type { StorageCommitInput } from "../src/host/core/index.js";

/*
 * 流式文字先推后存（D-62）：`text-delta` / `reasoning-delta` 进账当拍就推，其余边界事件存下才推，
 * 进度以只追加的过程块落盘。这里只走公开入口；崩溃那一条是真进程、真磁盘、SIGKILL。
 */

const APP = { appId: "prologue.streamed-progress.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/streamed-progress-child.mjs", import.meta.url));
const SECRET = "sk-streamed-progress-secret";

let root: string | undefined;
afterEach(() => {
  if (root !== undefined) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

const isStreamed = (event: ModelEvent): boolean => event.type === "text-delta" || event.type === "reasoning-delta" || event.type === "tool-generation";

async function ready(host = createMemoryHost()) {
  const runtime = await openForInspection({ app: APP, host, network: { model: true } });
  const credential = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode(SECRET) } });
  const start = {
    protocol: "openai-compatible" as const,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "m",
    credentialRef: credential.ref,
    messages: [{ role: "user" as const, text: "hi" }],
  };
  return { host, runtime, start };
}

function settled(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    const stop = run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") { stop(); resolve(event); }
    });
  });
}

describe("流式文字先推后存", () => {
  it("崩在「推了还没存」之间：重开后读到的等于盘上的，边界事件没有一条先于落盘被推", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-streamed-"));
    root = temp;
    const child = spawn(process.execPath, [CHILD, temp], { stdio: ["ignore", "pipe", "pipe"] });
    let before: { session: { kind: "session"; id: string; revision: number }; run: { kind: "run"; id: string; revision: number };
      observed: ModelEvent[]; earlyBoundary: unknown[]; persistedTo: number };
    try {
      before = await new Promise((resolve, reject) => {
        let out = "", err = "";
        const timer = setTimeout(() => reject(new Error("Producer did not reach its crash point: " + err.slice(-600))), 20_000);
        child.stderr!.on("data", (chunk) => { err += chunk; });
        child.stdout!.on("data", (chunk) => {
          out += chunk;
          const end = out.indexOf("\n");
          if (end >= 0) { clearTimeout(timer); resolve(JSON.parse(out.slice(0, end))); }
        });
        child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Producer exited early: ${code} ${err.slice(-600)}`)); });
      });
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill("SIGKILL");
        await exited;
      }
    }
    expect(before.earlyBoundary).toEqual([]);
    // 推出去的比存下的多：多的全是流式文字，那一条挂住的边界事件和排在它后面的都没推。
    expect(before.observed.length).toBeGreaterThan(before.persistedTo);
    expect(before.observed.slice(before.persistedTo).every(isStreamed)).toBe(true);
    expect(before.observed.some((event) => event.type === "fallback")).toBe(false);

    let modelCalls = 0;
    const runtime = await openForInspection({ app: APP, host: {
      ...createNodeHost({ storageRoot: join(temp, "store") }),
      prepareModelNetwork: async () => { modelCalls += 1; throw new Error("No model during recovery"); },
    } });
    try {
      const session = (await runtime.sessions.open(before.session))!;
      const saved = await session.readRunProgress(before.run);
      expect(saved).toHaveLength(before.persistedTo);
      expect(saved).toEqual(before.observed.slice(0, saved.length));
      expect(saved.filter((event) => event.type === "tool-call")).toHaveLength(1);
      const interrupted = (await runtime.sessions.inspectRecovery(before.session)).runs[0]!;
      await runtime.sessions.recoverRun(before.session, before.run, interrupted.version);
      const closed = await (await runtime.sessions.open(before.session))!.replay(before.run);
      expect(closed.slice(0, saved.length)).toEqual(saved);
      expect(closed.slice(saved.length).map((event) => event.type)).toEqual(["run-recovered", "failed"]);
      // 收口留下的只有占住下一块号的栅栏（没有起止号）。
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records.map((record) => record.metadata)).toEqual([{ sessionId: before.session.id, runId: before.run.id, closed: true }]);
      expect(modelCalls).toBe(0);
    } finally { await runtime.shutdown(); }
  }, 30_000);

  it("终态之后再喂进来的片段不推也不写（C-09）", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    let late: ((event: ModelEvent) => void) | undefined;
    const run = await sessionCommands(session).startRun(start, async ({ emit }) => {
      emit({ type: "text-delta", text: "on time" });
      emit({ type: "completed" });
      late = emit;
    });
    const seen: ModelEvent[] = [];
    run.subscribe((event) => seen.push(event));
    try {
      await settled(run);
      await session.replay(run.ref);
      const writes: StorageCommitInput[] = [];
      const commit = host.storage.commit.bind(host.storage);
      const batch = host.storage.commitBatch.bind(host.storage);
      host.storage.commit = async (input) => { if (/~runs?(-blocks)?$/.test(input.kind)) writes.push(input); return commit(input); };
      host.storage.commitBatch = async (inputs) => { writes.push(...inputs.filter((input) => /~runs?(-blocks)?$/.test(input.kind))); return batch(inputs); };
      late!({ type: "text-delta", text: "too late" });
      late!({ type: "reasoning-delta", text: "too late" });
      late!({ type: "tool-call", call: { id: "x", name: "read", input: {} } });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(seen.map((event) => event.type)).toEqual(["prompt", "text-delta", "completed"]);
      expect((await session.replay(run.ref)).map((event) => event.type)).toEqual(["prompt", "text-delta", "completed"]);
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records).toEqual([]);
      expect(writes).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("已确认的输入不被下一块拒写推翻", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    const commit = host.storage.commit.bind(host.storage);
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    let blocks = 0;
    host.storage.commit = async input => {
      if (input.kind.endsWith("~run-blocks")) {
        if (++blocks === 2) throw new Error("second block refused");
        entered.resolve();
        await gate.promise;
      }
      return commit(input);
    };
    const ack = Promise.withResolvers<boolean>();
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress }) => {
      emit({ type: "prompt", role: "user", steerId: "confirmed", atMs: 123, source: "peer", text: "saved" });
      void flushProgress("current").then(() => ack.resolve(true), () => ack.resolve(false));
      await entered.promise;
      emit({ type: "text-delta", text: "x".repeat(8192) });
      gate.resolve();
      await flushProgress().catch(() => undefined);
    });
    try {
      await settled(run);
      expect(blocks).toBe(2);
      expect(await ack.promise).toBe(true);
      expect((await session.inputQueue()).queued.map(item => item.text)).toEqual(["saved"]);
    } finally { gate.resolve(); await runtime.shutdown(); }
  });

  it("写块挂起时取消：收成 cancelled，推过的片段全在回放里", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    const commit = host.storage.commit.bind(host.storage);
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    host.storage.commit = async (input) => {
      if (input.kind.endsWith("~run-blocks")) { entered.resolve(); await gate.promise; }
      return commit(input);
    };
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress, onCancelRequest }) => {
      const cancelled = new Promise<void>((resolve) => onCancelRequest(resolve));
      for (let i = 0; i < 10; i += 1) emit({ type: "text-delta", text: `a${i} ` });
      void flushProgress().catch(() => undefined);
      for (let i = 0; i < 10; i += 1) emit({ type: "text-delta", text: `b${i} ` });
      await cancelled;
    });
    const seen: ModelEvent[] = [];
    run.subscribe((event) => seen.push(event));
    try {
      await entered.promise;
      expect(seen.filter(isStreamed)).toHaveLength(20);
      const ending = settled(run);
      const cancelling = run.cancel();
      gate.resolve();
      await cancelling;
      expect(await ending).toMatchObject({ type: "cancelled" });
      const replayed = await session.replay(run.ref);
      expect(replayed).toEqual(seen);
      expect(replayed.filter(isStreamed)).toHaveLength(20);
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records).toEqual([]);
    } finally { gate.resolve(); await runtime.shutdown(); }
  });

  it("并回记录后、删块前崩溃：读回没有重复，块的明文元数据只有身份和起止号", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    const discard = host.storage.discard.bind(host.storage);
    let discards = "fail" as "fail" | "work";
    host.storage.discard = async (input) => {
      if (discards === "fail" && input.kind.endsWith("~run-blocks")) throw new Error("killed before the old blocks were deleted");
      return discard(input);
    };
    const step = Promise.withResolvers<void>();
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress }) => {
      // 每次 flush 一块；块数和字节都会触发并块。
      for (let i = 0; i < 80; i += 1) {
        emit({ type: "text-delta", text: `part ${i} ${"x".repeat(i)} ` });
        await flushProgress();
      }
      emit({ type: "tool-call", call: { id: "c", name: "read", input: {} } });
      await flushProgress();
      await step.promise;
      emit({ type: "completed" });
    });
    const seen: ModelEvent[] = [];
    run.subscribe((event) => seen.push(event));
    try {
      for (let i = 0; i < 200 && !seen.some((event) => event.type === "tool-call"); i += 1) await new Promise((r) => setTimeout(r, 5));
      const head = (await hostRows(runtime).list({ kind: "runs" })).records.find((record) => record.id.endsWith(run.ref.id))!;
      const blocks = (await hostRows(runtime).list({ kind: "run-blocks" })).records;
      // 并过（`through` 往前走了），旧块却没删掉：它们的起始号都在 `through` 之前。
      expect(head.metadata.through as number).toBeGreaterThan(1);
      expect(blocks.some((record) => (record.metadata.to as number) <= (head.metadata.through as number))).toBe(true);
      for (const record of blocks) {
        expect(Object.keys(record.metadata).sort()).toEqual(["from", "runId", "sessionId", "to"]);
        expect(JSON.stringify(record.metadata)).not.toContain(SECRET);
        expect(JSON.stringify(record.metadata)).not.toContain("part");
        expect(record.hasSecureBody).toBe(true);
      }
      const saved = await session.readRunProgress(run.ref);
      expect(saved).toEqual(seen);
      expect(new Set(saved.filter(isStreamed).map((event) => (event as { text: string }).text)).size).toBe(80);
      discards = "work";
      step.resolve();
      await settled(run);
      expect(await session.replay(run.ref)).toEqual(seen);
      // 删不掉过的旧块在终态时补删。
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records).toEqual([]);
    } finally { step.resolve(); await runtime.shutdown(); }
  });

  it("写量随账长线性：N 个片段写下的字节不超过终账字节的常数倍", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    let written = 0;
    let terminalBytes = 0;
    const commit = host.storage.commit.bind(host.storage);
    const batch = host.storage.commitBatch.bind(host.storage);
    const count = (inputs: readonly StorageCommitInput[]) => {
      for (const input of inputs) {
        if (!input.kind.endsWith("~runs") && !input.kind.endsWith("~run-blocks")) continue;
        written += input.secureBody?.byteLength ?? 0;
        if (input.metadata.state === "completed") terminalBytes = input.secureBody?.byteLength ?? 0;
      }
    };
    host.storage.commit = async (input) => { count([input]); return commit(input); };
    host.storage.commitBatch = async (inputs) => { count(inputs); return batch(inputs); };
    const N = 4000;
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress }) => {
      for (let i = 0; i < N; i += 1) {
        emit({ type: "text-delta", text: `token${i} ` });
        // 隔一阵让写链跑起来，像真实的流那样分好几块存。
        if (i % 50 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        if (i % 1000 === 999) { emit({ type: "tool-call", call: { id: `c${i}`, name: "read", input: {} } }); await flushProgress(); }
      }
      emit({ type: "completed" });
    });
    try {
      await settled(run);
      expect(terminalBytes).toBeGreaterThan(0);
      // 原来每存一次都重写整本账（N 条约 N/2 倍）；现在：块各写一次（≈1×）+ 倍增并块（≤2×）+ 终态一次（1×），加每块的封套。
      expect(written / terminalBytes).toBeLessThanOrEqual(5);
    } finally { await runtime.shutdown(); }
  });

  it("中间少一块：readRunProgress 停在断口前，经账失败口报一次，只有起止号不带正文", async () => {
    const { runtime, start } = await ready();
    const session = await runtime.sessions.create();
    // 开场够大，几块小块既不到并块的字节也不到块数：五块都留在盘上。
    const big = { ...start, messages: [{ role: "user" as const, text: `opening ${"o".repeat(100_000)}` }] };
    const step = Promise.withResolvers<void>();
    const run = await sessionCommands(session).startRun(big, async ({ emit, flushProgress }) => {
      for (let i = 0; i < 5; i += 1) {
        emit({ type: "text-delta", text: `part-${i} ` });
        await flushProgress();
      }
      await step.promise;
      emit({ type: "completed" });
    });
    const seen: ModelEvent[] = [];
    run.subscribe((event) => seen.push(event));
    try {
      for (let i = 0; i < 200 && seen.filter(isStreamed).length < 5; i += 1) await new Promise((r) => setTimeout(r, 5));
      await new Promise((r) => setTimeout(r, 20));
      const blocks = [...(await hostRows(runtime).list({ kind: "run-blocks" })).records]
        .sort((a, b) => (a.metadata.from as number) - (b.metadata.from as number));
      expect(blocks).toHaveLength(5);
      expect(await session.readRunProgress(run.ref)).toEqual(seen);
      expect(runtime.ledgerFailures).toEqual([]);
      await hostRows(runtime).discard({ kind: "run-blocks", id: blocks[2]!.id });
      const saved = await session.readRunProgress(run.ref);
      expect(saved).toEqual(seen.slice(0, 3));
      const reported = runtime.ledgerFailures.filter((entry) => entry.kind === "ledger-write-failed");
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({ detail: `run ${run.ref.id}`, code: "STORAGE_RECONCILE_REQUIRED" });
      expect(JSON.stringify(reported)).not.toContain("part-");
      expect(JSON.stringify(reported)).not.toContain(SECRET);
      step.resolve();
      await settled(run);
      // 终态整本账来自内存：断口不影响收场后的回放。
      expect(await session.replay(run.ref)).toEqual(seen);
    } finally { step.resolve(); await runtime.shutdown(); }
  });

  it("并块与读交错：每次读到的不少于读之前已推的边界事件，不抛错、不误报断口", async () => {
    const { runtime, start } = await ready();
    const session = await runtime.sessions.create();
    const done = Promise.withResolvers<void>();
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress }) => {
      for (let i = 0; i < 400; i += 1) {
        emit({ type: "text-delta", text: `t${i} ` });
        emit({ type: "tool-call", call: { id: `c${i}`, name: "read", input: {} } });
        await flushProgress();
      }
      await done.promise;
      emit({ type: "completed" });
    });
    const seen: ModelEvent[] = [];
    run.subscribe((event) => seen.push(event));
    const boundaries = () => seen.filter((event) => !isStreamed(event)).length;
    let reads = 0;
    try {
      while (seen.filter((event) => event.type === "tool-call").length < 400) {
        const before = boundaries();
        const saved = await session.readRunProgress(run.ref);
        reads += 1;
        expect(saved.filter((event) => !isStreamed(event)).length).toBeGreaterThanOrEqual(before);
        const common = Math.min(saved.length, seen.length);
        expect(saved.slice(0, common)).toEqual(seen.slice(0, common));
      }
      expect(reads).toBeGreaterThan(10);
      expect(runtime.ledgerFailures).toEqual([]);
      done.resolve();
      await settled(run);
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records).toEqual([]);
    } finally { done.resolve(); await runtime.shutdown(); }
  });

  it("全是边界事件、上千块：写量仍随账长线性（确定性计数）", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    let written = 0;
    let terminalBytes = 0;
    let blocks = 0;
    const commit = host.storage.commit.bind(host.storage);
    const batch = host.storage.commitBatch.bind(host.storage);
    const count = (inputs: readonly StorageCommitInput[]) => {
      for (const input of inputs) {
        if (input.kind.endsWith("~run-blocks")) blocks += 1;
        if (!input.kind.endsWith("~runs") && !input.kind.endsWith("~run-blocks")) continue;
        written += input.secureBody?.byteLength ?? 0;
        if (input.metadata.state === "completed") terminalBytes = input.secureBody?.byteLength ?? 0;
      }
    };
    host.storage.commit = async (input) => { count([input]); return commit(input); };
    host.storage.commitBatch = async (inputs) => { count(inputs); return batch(inputs); };
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress }) => {
      for (let i = 0; i < 1500; i += 1) {
        emit({ type: "tool-call", call: { id: `call-${i}`, name: "read", input: { path: `f${i}.txt` } } });
        await flushProgress();
      }
      emit({ type: "completed" });
    });
    try {
      await settled(run);
      expect(blocks).toBe(1500);
      // 块各写一次（1×）+ 并块：门随已并条数长（每次并让记录至少长 1/8），整份重写合起来 ≤ 约 9×；终态一次（1×）。
      // 实测约 9.9 倍。原来每 32 块整账重写一次，倍数随块数平方长（1000 块约 17.7 倍）。
      expect(written / terminalBytes).toBeLessThanOrEqual(12);
    } finally { await runtime.shutdown(); }
  });

  it("并块一直失败：块照存、Run 照常收场；只记一条诊断，并块尝试按对数退避", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    const commit = host.storage.commit.bind(host.storage);
    let attempts = 0;
    host.storage.commit = async (input) => {
      if (input.kind.endsWith("~runs") && input.metadata.nextBlock !== undefined && input.metadata.state === "running") {
        attempts += 1;
        throw new Error("disk hiccup while folding");
      }
      return commit(input);
    };
    const N = 600;
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress }) => {
      for (let i = 0; i < N; i += 1) {
        emit({ type: "tool-call", call: { id: `c${i}`, name: "read", input: {} } });
        await flushProgress();
      }
      emit({ type: "completed" });
    });
    const seen: ModelEvent[] = [];
    run.subscribe((event) => seen.push(event));
    try {
      expect(await settled(run)).toMatchObject({ type: "completed" });
      expect(await session.replay(run.ref)).toEqual(seen);
      // 第一次失败之后，没并的块数翻倍才再试：N 块只试 O(log N) 次，不是每块重写一次整账。
      expect(attempts).toBeGreaterThan(0);
      expect(attempts).toBeLessThanOrEqual(Math.ceil(Math.log2(N)) + 2);
      const reported = runtime.ledgerFailures.filter((entry) => entry.kind === "ledger-write-failed");
      expect(reported).toHaveLength(1);
      expect(reported[0]?.detail).toBe(`run ${run.ref.id}`);
      expect(JSON.stringify(reported)).not.toContain(SECRET);
    } finally { await runtime.shutdown(); }
  });

  it("慢读者碰上频繁并块：零误报，读到的边界事件不少于读前已推；同进程不失败，裸读不稳时只报可重试码", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    // 只拖慢读块（写这一侧从不读块），让读者明显慢于写者。
    const get = host.storage.get.bind(host.storage);
    const readSecure = host.storage.readSecure.bind(host.storage);
    const slow = () => new Promise((resolve) => setImmediate(resolve));
    host.storage.get = async (input) => { if (input.kind.endsWith("~run-blocks")) await slow(); return get(input); };
    host.storage.readSecure = async (input) => { if (input.kind.endsWith("~run-blocks")) await slow(); return readSecure(input); };
    const done = Promise.withResolvers<void>();
    let finished = false;
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress }) => {
      for (let i = 0; i < 1500; i += 1) {
        emit({ type: "text-delta", text: `t${i} ` });
        emit({ type: "tool-call", call: { id: `c${i}`, name: "read", input: {} } });
        await flushProgress();
      }
      finished = true;
      await done.promise;
      emit({ type: "completed" });
    });
    const seen: ModelEvent[] = [];
    run.subscribe((event) => seen.push(event));
    const boundaries = (events: readonly ModelEvent[]) => events.filter((event) => !isStreamed(event)).length;
    const { readUnfinishedRun } = await import("../src/session/core/run-journal.js");
    const gaps: unknown[] = [];
    const bare = { reads: 0, unavailable: 0 };
    let sessionReads = 0;
    try {
      const viaSession = async () => {
        while (!finished) {
          const before = boundaries(seen);
          const saved = await session.readRunProgress(run.ref);
          sessionReads += 1;
          expect(boundaries(saved)).toBeGreaterThanOrEqual(before);
        }
      };
      const bareReader = async () => {
        while (!finished) {
          const before = boundaries(seen);
          try {
            const read = await readUnfinishedRun(hostRows(runtime), session.ref.id, run.ref.id, (error) => gaps.push(error));
            bare.reads += 1;
            expect(boundaries(read!.events)).toBeGreaterThanOrEqual(before);
          } catch (error) {
            expect(error).toMatchObject({ code: "STORAGE_UNAVAILABLE" });
            bare.unavailable += 1;
          }
        }
      };
      await Promise.all([viaSession(), viaSession(), bareReader(), bareReader()]);
      expect(sessionReads).toBeGreaterThan(0);
      expect(bare.reads).toBeGreaterThan(0);
      expect(gaps).toEqual([]);
      expect(runtime.ledgerFailures).toEqual([]);
      done.resolve();
      await settled(run);
      expect(await session.replay(run.ref)).toEqual(seen);
    } finally { done.resolve(); await runtime.shutdown(); }
  });

  it("收口那一笔占住下一块号：别处还在写的那一跑落不下下一块，盘上不剩它的块", async () => {
    const { runtime, host, start } = await ready();
    const session = await runtime.sessions.create();
    const commit = host.storage.commit.bind(host.storage);
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    let holding = false;
    host.storage.commit = async (input) => {
      // 写者已核过「这一跑还没收场」，正要写下一块时停住——像另一台 Runtime 上还在跑。
      if (holding && input.kind.endsWith("~run-blocks") && input.metadata.closed === undefined) { entered.resolve(); await gate.promise; }
      return commit(input);
    };
    const next = Promise.withResolvers<void>();
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress, onCancelRequest }) => {
      emit({ type: "tool-call", call: { id: "a", name: "read", input: {} } });
      await flushProgress();
      await next.promise;
      emit({ type: "tool-call", call: { id: "b", name: "read", input: {} } });
      await flushProgress().catch(() => undefined);
      await new Promise<void>((resolve) => onCancelRequest(resolve));
    });
    const ended = settled(run);
    const { closeInterruptedRun } = await import("../src/session/core/recovery.js");
    try {
      for (let i = 0; i < 100 && (await hostRows(runtime).list({ kind: "run-blocks" })).records.length === 0; i += 1) await new Promise((r) => setTimeout(r, 5));
      holding = true;
      next.resolve();
      await entered.promise;
      const head = (await hostRows(runtime).list({ kind: "runs" })).records.find((record) => record.id.endsWith(run.ref.id))!;
      await closeInterruptedRun({ store: hostRows(runtime), session: session.ref, run: run.ref, expectedVersion: head.version, atMs: 1, operations: [] });
      gate.resolve();
      expect(await ended).toMatchObject({ type: "failed", error: { code: "SESSION_LEDGER_COMMIT_FAILED" } });
      const left = (await hostRows(runtime).list({ kind: "run-blocks" })).records;
      expect(left.map((record) => record.metadata)).toEqual([{ sessionId: session.ref.id, runId: run.ref.id, closed: true }]);
      const closed = await (await runtime.sessions.open(session.ref))!.replay(run.ref);
      expect(closed.filter((event) => event.type === "tool-call").map((event) => (event as { call: { id: string } }).call.id)).toEqual(["a"]);
    } finally { gate.resolve(); next.resolve(); await runtime.shutdown(); }
  });

  it("已终态的 Run 再收口：只解记录正文，残留的 0 号块不算断口", async () => {
    const { runtime, start } = await ready();
    const session = await runtime.sessions.create();
    const asked = Promise.withResolvers<void>();
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress, onCancelRequest }) => {
      emit({ type: "text-delta", text: "before crash " });
      emit({ type: "tool-call", call: { id: "c", name: "read", input: {} } });
      await flushProgress();
      asked.resolve();
      await new Promise<void>((resolve) => onCancelRequest(resolve));
    });
    await asked.promise;
    const closeInterruptedRun = (await import("../src/session/core/recovery.js")).closeInterruptedRun;
    const gaps: unknown[] = [];
    try {
      const close = (version: number) => closeInterruptedRun({ store: hostRows(runtime), session: session.ref, run: run.ref,
        expectedVersion: version, atMs: 1, operations: [], onGap: (error) => gaps.push(error) });
      const head = (await hostRows(runtime).list({ kind: "runs" })).records.find((record) => record.id.endsWith(run.ref.id))!;
      await close(head.version);
      // 收口提交后、删块前崩溃：0 号块还在。
      const leftover = { kind: "run-blocks", id: `${session.ref.id}.${run.ref.id}.0`, expectedVersion: 0,
        metadata: { sessionId: session.ref.id, runId: run.ref.id, from: 1, to: 3 }, secureBody: new TextEncoder().encode("{}") };
      await hostRows(runtime).commit(leftover);
      await close(head.version);
      expect(gaps).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("断口处那一块在、但接不上：收口第一次就成、不放栅栏，诊断只报一次，Run 记录收成终态", async () => {
    const { runtime, start } = await ready();
    const session = await runtime.sessions.create();
    const asked = Promise.withResolvers<void>();
    // 开场够大，四块都不并、都留在盘上。
    const big = { ...start, messages: [{ role: "user" as const, text: `opening ${"o".repeat(100_000)}` }] };
    const run = await sessionCommands(session).startRun(big, async ({ emit, flushProgress, onCancelRequest }) => {
      for (let i = 0; i < 4; i += 1) { emit({ type: "tool-call", call: { id: `c${i}`, name: "read", input: {} } }); await flushProgress(); }
      asked.resolve();
      await new Promise<void>((resolve) => onCancelRequest(resolve));
    });
    const { closeInterruptedRun } = await import("../src/session/core/recovery.js");
    try {
      await asked.promise;
      const id = `${session.ref.id}.${run.ref.id}.1`;
      const broken = (await hostRows(runtime).get({ kind: "run-blocks", id }))!;
      const body = await hostRows(runtime).readSecure({ kind: "run-blocks", id });
      await hostRows(runtime).commit({ kind: "run-blocks", id, expectedVersion: broken.version,
        metadata: { ...broken.metadata, from: (broken.metadata.from as number) + 5, to: (broken.metadata.to as number) + 5 }, secureBody: body });
      const gaps: unknown[] = [];
      const head = (await hostRows(runtime).list({ kind: "runs" })).records.find((record) => record.id.endsWith(run.ref.id))!;
      await closeInterruptedRun({ store: hostRows(runtime), session: session.ref, run: run.ref, expectedVersion: head.version, atMs: 1,
        operations: [], onGap: (error) => gaps.push(error) });
      expect(gaps).toHaveLength(1);
      expect(gaps[0]).toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      const closed = (await hostRows(runtime).list({ kind: "runs" })).records.find((record) => record.id.endsWith(run.ref.id))!;
      expect(closed.metadata.state).toBe("failed");
      const replayed = await (await runtime.sessions.open(session.ref))!.replay(run.ref);
      expect(replayed.filter((event) => event.type === "tool-call")).toHaveLength(1);
      // 没放栅栏；接不上的坏块和它前后的块都按号删了。
      expect((await hostRows(runtime).list({ kind: "run-blocks" })).records).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("读的中途这一跑收场或不在了：交回 undefined（上层报 RUN_NOT_REPLAYABLE），不报 STORAGE_UNAVAILABLE", async () => {
    const { runtime, start } = await ready();
    const session = await runtime.sessions.create();
    const asked = Promise.withResolvers<void>();
    const run = await sessionCommands(session).startRun(start, async ({ emit, flushProgress, onCancelRequest }) => {
      emit({ type: "tool-call", call: { id: "c", name: "read", input: {} } });
      await flushProgress();
      asked.resolve();
      await new Promise<void>((resolve) => onCancelRequest(resolve));
    });
    const { readUnfinishedRun } = await import("../src/session/core/run-journal.js");
    try {
      await asked.promise;
      // 第二次取 Run 记录（读完那一次）时它已不在。
      let runGets = 0;
      const vanishing = new Proxy(hostRows(runtime), { get(target, key) {
        const value = Reflect.get(target, key) as unknown;
        if (key === "get") return async (input: { kind: string; id: string }) => (input.kind === "runs" && ++runGets >= 2 ? undefined : target.get(input));
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      } });
      expect(await readUnfinishedRun(vanishing, session.ref.id, run.ref.id)).toBeUndefined();
      expect(runGets).toBe(2);
    } finally { await runtime.shutdown(); }
  });
});
