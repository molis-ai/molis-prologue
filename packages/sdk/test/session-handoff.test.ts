import { expect, it } from "vitest";
import { createPrologueError, createRuntime, type PrologueHost, type StorageGuard, type UnknownForHandoff } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { assembleRuntime } from "../src/composition/core/assemble-runtime.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";
import { boardOf } from "./support/boards.js";

const app = { appId: "studio.subtitles", appVersion: "1.0.0" };
const rt = (host: PrologueHost = createMemoryHost()) => createRuntime({ app, host, preset: "local-agent" });
const node = (id: string) => ({ id, title: id, dependsOn: [], onFailure: "block-for-human" as const });

it("纯会话交接只移动未读输入与开放目标，保留原文、输入键和携带方式，源只读，竞态重送只认一条链", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create();
  const other = await runtime.sessions.open(a.ref);
  const goal = await a.setObjective({ description: "   deliver everything   ", conditions: [{ kind: "verifier", verifierId: "done" }] });
  const text = "untouched ".repeat(700) + "explicit end";
  const first = await a.queueInput({ key: "view", text });
  const gone = await a.queueInput({ text: "drop this" });
  await a.withdrawQueuedInput(gone.inputId);
  const queue = await a.inputQueue();
  const req = { from: a.ref, idempotencyKey: "same" };
  const [one, two] = await Promise.all([runtime.handoffSession(req), runtime.handoffSession(req)]);
  expect(one.replayed).toBe(false);
  expect(one.checkFirst).toEqual([]);
  expect(two).toEqual({ ...one, replayed: true });
  expect(a.state).toBe("archived");
  expect(other?.state).toBe("archived");
  await expect(a.restore()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await expect(other!.queueInput({ text: "too late" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await expect(runtime.handoffSession({ ...req, idempotencyKey: "different" })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  const b = (await runtime.sessions.open(one.sessionSuccessor))!;
  expect((await b.inputQueue()).queued).toEqual(queue.queued);
  expect(await b.queueInput({ key: "view", text })).toEqual({ ...first, replayed: true });
  expect(await b.objective()).toEqual(goal);
  const second = await runtime.handoffSession({ from: b.ref, idempotencyKey: "same" });
  expect(second.handoffChain).toEqual([a.ref, b.ref, second.sessionSuccessor]);
  expect(await runtime.handoffSession(req)).toEqual(two);
  await runtime.shutdown();
});

it("只转所选板本人的未完成格，去重并冻结输入，旧代失效", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create(), b = await runtime.sessions.create();
  const first = await boardOf(runtime.boards, { nodes: [{ ...node("mine"), assignee: a.ref }, { ...node("other"), assignee: b.ref }, node("neutral"), { ...node("done"), assignee: a.ref }] });
  const second = await boardOf(runtime.boards, { nodes: [{ ...node("x"), assignee: a.ref }] });
  for (const to of ["running", "succeeded"] as const) {
    await runtime.boards.report({ ref: first.ref, expectedVersion: runtime.boards.get(first.ref).version, nodeId: "done",
      by: undefined, app: true, note: to, atMs: 1, to });
  }
  const before = runtime.boards.get(first.ref);
  const selected = [first.ref, first.ref];
  const task = runtime.handoffSession({ from: a.ref, boards: selected, idempotencyKey: "specific" });
  selected.splice(0, 2, second.ref);
  const { sessionSuccessor } = await task;
  const next = runtime.boards.get(first.ref);
  expect(next.nodes[0]).toMatchObject({ assignee: sessionSuccessor, generation: before.nodes[0]!.generation + 1 });
  expect(next.nodes.slice(1)).toEqual(before.nodes.slice(1));
  expect(runtime.boards.get(second.ref)).toEqual(second);
  expect(() => runBoardOf(runtime).assertScope(first.ref, { node: "mine", generation: before.nodes[0]!.generation })).toThrow();
  await expect(runtime.handoffSession({ from: a.ref, boards: "assigned", idempotencyKey: "specific" }))
    .rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  expect(runtime.boards).not.toHaveProperty("transferSession");
  await runtime.shutdown();
});

it("未起跑的续跑阻止交接，包括不点名板及原负责会话", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create(), b = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [{ ...node("work"), assignee: a.ref }] });
  const internal = runBoardOf(runtime);
  await internal.resume({ ref: board.ref, nodeId: "work", session: b.ref, note: "continue", atMs: 3 });
  for (const from of [a.ref, b.ref]) {
    await expect(runtime.handoffSession({ from, idempotencyKey: "blocked" })).rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
  }
  expect((await runtime.sessions.open(a.ref))?.state).toBe("active");
  await runtime.shutdown();
});
it("别人给我的格挂了只结束步骤的等待，仍挡住交接。归档源不能再建等待", async () => {
  const runtime = await rt();
  const a = await runtime.sessions.create(), b = await runtime.sessions.create();
  const c = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [
    { ...node("owned"), assignee: a.ref }, { ...node("waited"), assignee: c.ref },
  ] });
  for (const nodeId of ["owned", "waited"]) {
    await runtime.boards.report({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId, by: undefined, app: true,
      note: "start", atMs: 1, to: "running" });
  }
  const arm = (session: typeof a.ref) => runtime.waits.arm({ session, reason: "pending result", by: "app",
    arrangement: { scope: { kind: "board-step" as const, board: board.ref.id, node: "owned", generation: 1 }, mode: "all", until: "success",
      onFailure: "block", onEarlyContinue: "keep", on: [{ kind: "node", board: board.ref.id, node: "waited" }],
      autoContinue: false, afterwards: "end-step" },
  });
  const { wait } = await arm(b.ref);
  expect(runtime.boards.get(board.ref).nodes[0]!.state).toBe("running");
  await expect(runtime.handoffSession({ from: a.ref, boards: "assigned", idempotencyKey: "key" }))
    .rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
  expect(runtime.waits.get(wait.ref.id)?.state).toBe("waiting");
  const other = await runtime.sessions.create();
  await runtime.handoffSession({ from: other.ref, idempotencyKey: "plain" });
  await expect(arm(other.ref)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await runtime.shutdown();
});

async function pendingWrites(storageGuard?: StorageGuard, host: PrologueHost = createMemoryHost()) {
  const { runtime, effects: owner, store, effectTreePause } = await assembleRuntime({ app, host, preset: "local-agent", ...(storageGuard && { storageGuard }),
    rules: [{ source: "user", effect: "allow", kinds: ["external_send"] }] });
  const source = await runtime.sessions.create();
  const run = { kind: "run", id: "original", revision: 1 } as const;
  const proposal = { kind: "external_send", subject: { what: "tool", name: "send", input: "{}" }, summary: "send",
    origin: { session: source.ref.id, run: run.id } } as const;
  let calls = 0;
  const start = async (fingerprint: string) => {
    const effect = (await owner.prepare({ ...proposal, inputFingerprint: fingerprint }, await runtime.readClock())).ref;
    const started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    const dispatched = owner.dispatch(effect, { recheck: () => true, run: async () => {
      calls++;
      started.resolve();
      await finish.promise;
      throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "Receipt unavailable");
    } });
    await Promise.race([started.promise, dispatched]);
    return async (): Promise<UnknownForHandoff> => {
      finish.resolve();
      await expect(dispatched).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      return { run, effect, dispatchFingerprint: (await runtime.effects.inspectDispatch(effect)).fingerprint };
    };
  };
  const request = { from: source.ref, idempotencyKey: "transfer" };
  return { runtime, source, request, owner, store, effectTreePause, start, proposal, calls: () => calls };
}

it("待查清单格式、引用种类或修订错误在交接前报输入无效", async () => {
  const { runtime, source, request, start } = await pendingWrites();
  try {
    const item = await (await start("original"))();
    for (const acknowledgeUnknown of [
      item, null, [{ ...item, run: item.effect }], [{ ...item, effect: item.run }],
      [{ ...item, run: { ...item.run, revision: 2 } }], [{ ...item, effect: { ...item.effect, revision: 2 } }],
    ]) {
      // @ts-expect-error JS consumers can pass malformed lists and references.
      await expect(runtime.handoffSession({ ...request, acknowledgeUnknown })).rejects.toMatchObject({ code: "SESSION_INPUT_INVALID" });
    }
    expect(source.state).toBe("active");
    expect((await runtime.sessions.list()).sessions).toHaveLength(1);
    expect(runtime.effects.get(item.effect)?.state).toBe("reconcile-required");
  } finally { await runtime.shutdown(); }
});

it("只承接本树逐笔列出的未知写，拒绝漏项、错跑、错指纹和额外项，不改派出事实", async () => {
  const { runtime, source, request, owner, store, start, calls } = await pendingWrites();
  try {
    const first = await start("send:private-argument-A"), second = await start("send:private-argument-B");
    const a = await first(), b = await second();
    const other = await runtime.sessions.create();
    const busy = { code: "SESSION_HANDOFF_BUSY" };
    await expect(runtime.handoffSession(request)).rejects.toMatchObject(busy);
    await expect(runtime.handoffSession({ ...request, from: other.ref, acknowledgeUnknown: [a] })).rejects.toMatchObject(busy);
    for (const acknowledgeUnknown of [
      [a], [a, a], [a, b, { ...a, effect: { ...a.effect, id: "missing" } }],
      [a, { ...b, dispatchFingerprint: a.dispatchFingerprint }], [a, { ...b, run: { ...b.run, id: "wrong" } }],
    ]) await expect(runtime.handoffSession({ ...request, acknowledgeUnknown })).rejects.toMatchObject(busy);
    expect(source.state).toBe("active");
    expect((await runtime.sessions.list()).sessions).toHaveLength(2);
    const changed = { ...a, run: { ...a.run }, effect: { ...a.effect } };
    const selected = [changed, b];
    const moving = runtime.handoffSession({ ...request, acknowledgeUnknown: selected });
    changed.dispatchFingerprint = "mutated";
    changed.run.id = "mutated";
    changed.effect.id = "mutated";
    selected.pop();
    const moved = await moving;
    expect(moved.checkFirst).toEqual([a, b]);
    expect(await runtime.handoffSession({ ...request, acknowledgeUnknown: [a, b] })).toEqual({ ...moved, replayed: true });
    expect(await runtime.handoffSession({ ...request, acknowledgeUnknown: [b, a] })).toEqual({ ...moved, replayed: true });
    await expect(runtime.handoffSession({ ...request, acknowledgeUnknown: [a] })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    expect(JSON.stringify((await store.get({ kind: "sessions", id: source.ref.id }))!.metadata)).not.toContain("private-argument");
    for (const item of moved.checkFirst) {
      expect(runtime.effects.get(item.effect)?.state).toBe("reconcile-required");
      expect((await runtime.effects.inspectDispatch(item.effect)).state).toBe("unknown");
      await expect(owner.dispatch(item.effect, { recheck: () => true, run: async () => { throw new Error("replayed"); } }))
        .rejects.toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
    }
    const onward = { ...request, from: moved.sessionSuccessor };
    await expect(runtime.handoffSession(onward)).rejects.toMatchObject(busy);
    await expect(runtime.sessions.purge(source.ref)).rejects.toMatchObject(busy);
    await runtime.effects.reconcile(a.effect, { kind: "known-not-happened" });
    await expect(runtime.handoffSession({ ...onward, acknowledgeUnknown: [a, b] })).rejects.toMatchObject(busy);
    const last = await runtime.handoffSession({ ...onward, acknowledgeUnknown: [b] });
    expect(last.checkFirst).toEqual([b]);
    await runtime.effects.reconcile(b.effect, { kind: "person-confirmed-happened" });
    expect((await runtime.handoffSession({ ...request, from: last.sessionSuccessor })).checkFirst).toEqual([]);
    expect((await runtime.handoffSession(request)).checkFirst).toEqual([a, b]);
    expect(calls()).toBe(2);
  } finally { await runtime.shutdown(); }
});

it("尚未看到交接的 Runtime 只重放回执，也按原清单停写", async () => {
  const host = createMemoryHost();
  const { runtime, request, start } = await pendingWrites(undefined, host);
  const item = await (await start("original"))();
  const peer = await assembleRuntime({ app, host, preset: "local-agent" });
  try {
    const first = await runtime.handoffSession({ ...request, acknowledgeUnknown: [item] });
    const replay = await peer.runtime.handoffSession(request);
    expect(replay).toEqual({ ...first, replayed: true });
    expect(peer.effectTreePause.pausedNotice(replay.sessionSuccessor.id, { name: "send", kind: "external_send" })).toContain(item.effect.id);
    await expect(peer.runtime.handoffSession({ from: replay.sessionSuccessor, idempotencyKey: "onward" }))
      .rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
  } finally { await Promise.all([runtime.shutdown(), peer.runtime.shutdown()]); }
});

it.each(["effect", "approval", "version", "receipt", "unloaded", "settled"])("提交等待中发生 %s 变化，交接整批拒绝", async change => {
  let intervening: (() => Promise<void>) | undefined;
  let candidate: string | undefined;
  const host = createMemoryHost();
  let close!: () => ReturnType<PrologueHost["closeDispatch"]>;
  const { runtime, source, request, owner, store, effectTreePause, start, proposal } = await pendingWrites({
    async beforeWrite({ entries }) {
      if (!intervening || !entries.some(one => one.kind === "sessions")) return;
      candidate = entries.find(one => one.kind === "sessions" && one.id !== source.ref.id)?.id;
      const act = intervening;
      intervening = undefined;
      await act();
    },
  }, {
    ...host,
    async openDispatch(input) {
      const permit = await host.openDispatch(input);
      close = () => host.closeDispatch({ permit, ok: true });
      return permit;
    },
  });
  try {
    const board = await boardOf(runtime.boards, { nodes: [{ ...node("work"), assignee: source.ref }] });
    const first = await start("first");
    const second = change === "effect" ? await start("another") : undefined;
    const item = await first();
    const input = await source.queueInput({ text: "still here" });
    intervening = async () => {
      if (second) await second();
      else if (change === "approval") {
        await owner.prepare({ ...proposal, inputFingerprint: "pending" }, await runtime.readClock(), "ask");
      } else if (change === "receipt") {
        await close();
      } else if (change === "unloaded") {
        const inspect = owner.inspectDispatch;
        owner.inspectDispatch = ref => inspect({ ...ref, id: "unloaded" });
      } else if (change === "settled") {
        await runtime.effects.reconcile(item.effect, { kind: "known-not-happened" });
      } else {
        const key = { kind: "effects", id: item.effect.id };
        const row = (await store.get(key))!;
        await store.commit({ ...key, expectedVersion: row.version, metadata: row.metadata, secureBody: await store.readSecure(key) });
      }
    };
    await expect(runtime.handoffSession({ ...request, boards: "assigned", acknowledgeUnknown: [item] }))
      .rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
    expect(intervening).toBeUndefined();
    expect(candidate).toBeDefined();
    expect(effectTreePause.pausedNotice(candidate, { name: "send", kind: "external_send" })).toBeUndefined();
    expect(source.state).toBe("active");
    expect((await runtime.sessions.list()).sessions).toHaveLength(1);
    expect((await source.inputQueue()).queued[0]?.inputId).toBe(input.inputId);
    expect(runtime.boards.get(board.ref)).toEqual(board);
    expect(runtime.effects.get(item.effect)?.state).toBe(change === "settled" ? "failed" : "reconcile-required");
    if (change === "approval") expect(runtime.effects.pendings.openOf(source.ref.id)).toHaveLength(1);
    if (change === "receipt") expect(await runtime.effects.inspectDispatch(item.effect)).toMatchObject({ state: "dispatched", ok: true });
    if (second) expect(runtime.effects.openEffects()).toHaveLength(2);
  } finally { await runtime.shutdown(); }
});

it.each(["无交接", "有前驱引用", "有双向记录"])("重启遇到损坏会话（%s）只停相关写入，无关会话仍能交接", async kind => {
  const host = createMemoryHost();
  const { runtime, request, store, start } = await pendingWrites(undefined, host);
  const item = await (await start("original"))();
  let successor: string | undefined;
  try {
    if (kind !== "无交接") successor = (await runtime.handoffSession({ ...request, acknowledgeUnknown: [item] })).sessionSuccessor.id;
    const key = { kind: "sessions", id: request.from.id };
    const row = (await store.get(key))!;
    const metadata = kind === "有前驱引用" ? {} : { ...row.metadata, state: "damaged" };
    await store.commit({ ...key, expectedVersion: row.version, metadata, secureBody: await store.readSecure(key) });
  } finally { await runtime.shutdown(); }
  const { runtime: restored, effectTreePause } = await assembleRuntime({ app, host, preset: "local-agent" });
  try {
    expect(restored.ledgerFailures.some(one => one.kind === "stored-row-skipped" && one.detail?.includes(request.from.id))).toBe(true);
    expect(restored.effects.get(item.effect)?.state).toBe("reconcile-required");
    const paused = (session: string) => effectTreePause.pausedNotice(session, { name: "send", kind: "external_send" });
    expect(paused(successor ?? request.from.id)).toContain(item.effect.id);
    const other = { from: (await restored.sessions.create()).ref, idempotencyKey: "unrelated" };
    expect(paused(other.from.id)).toBeUndefined();
    expect((await restored.handoffSession(other)).checkFirst).toEqual([]);
    await restored.effects.reconcile(item.effect, { kind: "known-not-happened" });
    expect(paused(successor ?? request.from.id)).toBeUndefined();
  } finally { await restored.shutdown(); }
});

it("损坏行有待查标记却无法定位继任者，核销前仍按归属不明处理", async () => {
  const host = createMemoryHost();
  const { runtime, request, store, start } = await pendingWrites(undefined, host);
  const item = await (await start("original"))();
  try {
    const key = { kind: "sessions", id: request.from.id };
    const row = (await store.get(key))!;
    await store.commit({ ...key, expectedVersion: row.version, metadata: { sessionSuccessor: { hasCheckFirst: true } },
      secureBody: await store.readSecure(key) });
  } finally { await runtime.shutdown(); }
  const restored = await rt(host);
  try {
    const other = { from: (await restored.sessions.create()).ref, idempotencyKey: "unplaced" };
    await expect(restored.handoffSession(other)).rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
    await restored.effects.reconcile(item.effect, { kind: "known-not-happened" });
    expect((await restored.handoffSession(other)).checkFirst).toEqual([]);
  } finally { await restored.shutdown(); }
});
