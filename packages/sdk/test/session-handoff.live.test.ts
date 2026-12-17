import { sessionCommands } from "../src/session/core/index.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { createPrologueError, createRuntime, type PrologueHost } from "../src/index.js";
import { assembleRuntime } from "../src/composition/core/assemble-runtime.js";
import type { RuntimeScope } from "../src/composition/core/runtime-scope.js";
import { createNodeHost } from "../src/node.js";
import { boardOf } from "./support/boards.js";

const app = { appId: "handoff.local", appVersion: "1.0.0" };
const open = (host: PrologueHost) => createRuntime({ app, host, preset: "local-agent" });
let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

async function sendWithoutReceipt(scope: RuntimeScope, session: string) {
  const run = { kind: "run", id: "original", revision: 1 } as const;
  const effect = (await scope.effects.prepare({
    kind: "external_send", subject: { what: "tool", name: "send", input: "{}" }, summary: "send",
    origin: { session, run: run.id }, inputFingerprint: "original-send",
  }, await scope.runtime.readClock())).ref;
  await expect(scope.effects.dispatch(effect, { recheck: () => true, run: async () => {
    throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "Missing send receipt.");
  } })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
  return { run, effect, dispatchFingerprint: (await scope.runtime.effects.inspectDispatch(effect)).fingerprint };
}

it.each(["同进程", "重启后"])("SQLite 交接丢应答且回读失败，%s同键重试及再次交接都保留停写", async when => {
  dir = mkdtempSync(join(tmpdir(), "prologue-handoff-hold-"));
  const host = createNodeHost({ storageRoot: dir });
  const reopen = () => assembleRuntime({ app, host: createNodeHost({ storageRoot: dir }), preset: "local-agent" });
  let scope = await assembleRuntime({ app, host, preset: "local-agent",
    rules: [{ source: "user", effect: "allow", kinds: ["external_send"] }] });
  const action = { name: "send", kind: "external_send" };
  try {
    const source = await scope.runtime.sessions.create();
    const input = await source.queueInput({ text: "check the original send" });
    const item = await sendWithoutReceipt(scope, source.ref.id);
    const { effect } = item;
    const request = { from: source.ref, idempotencyKey: "first", acknowledgeUnknown: [item] };

    // Commit on the real Host, then lose both the reply and the immediate read of the original Session.
    const commit = host.storage.commitGuarded!.bind(host.storage);
    const get = host.storage.get.bind(host.storage);
    const failedRead = createPrologueError("STORAGE_UNAVAILABLE", "Could not confirm the handoff.");
    let noticeAtCommit: string | undefined;
    host.storage.commitGuarded = async (rows, current) => {
      if (!rows.some(row => row.kind.endsWith("~effects") && row.batchAction === "compare")) return commit(rows, current);
      const target = rows.find(row => row.kind.endsWith("~sessions") && row.expectedVersion === 0)!;
      await commit(rows, () => {
        current();
        noticeAtCommit = scope.effectTreePause.pausedNotice(target.id, action);
      });
      host.storage.commitGuarded = commit;
      host.storage.get = async key => {
        if (!key.kind.endsWith("~sessions") || key.id !== source.ref.id) return get(key);
        host.storage.get = get;
        throw failedRead;
      };
      throw createPrologueError("STORAGE_UNAVAILABLE", "Lost handoff reply.");
    };
    await expect(scope.runtime.handoffSession(request)).rejects.toBe(failedRead);
    expect(noticeAtCommit).toContain(effect.id);
    const successor = (await scope.runtime.sessions.list()).sessions.find(one => one.state === "active")!.ref;
    expect(scope.effectTreePause.pausedNotice(successor.id, action)).toContain(effect.id);
    if (when === "重启后") {
      await scope.runtime.shutdown();
      scope = await reopen();
      expect(scope.effectTreePause.pausedNotice(successor.id, action)).toContain(effect.id);
    }
    const retry = await scope.runtime.handoffSession(request);
    expect(retry).toMatchObject({ replayed: true, sessionSuccessor: successor, checkFirst: [item] });
    expect(scope.effectTreePause.pausedNotice(successor.id, action)).toContain(effect.id);
    const onward = { from: successor, idempotencyKey: "onward" };
    await expect(scope.runtime.handoffSession(onward)).rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
    const next = await scope.runtime.handoffSession({ ...onward, acknowledgeUnknown: [item] });
    expect(next.handoffChain).toEqual([source.ref, successor, next.sessionSuccessor]);
    await scope.runtime.shutdown();

    scope = await reopen();
    const last = next.sessionSuccessor;
    expect(scope.effectTreePause.pausedNotice(last.id, action)).toContain(effect.id);
    const move = { from: last, idempotencyKey: "last" };
    await expect(scope.runtime.handoffSession(move)).rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
    expect(await scope.runtime.handoffSession(onward)).toEqual({ ...next, replayed: true });
    const carried = (await scope.runtime.sessions.open(last))!;
    expect((await carried.inputQueue()).queued).toMatchObject([{ inputId: input.inputId }]);
    await scope.runtime.effects.reconcile(effect, { kind: "known-not-happened" });
    expect(scope.effectTreePause.pausedNotice(last.id, action)).toBeUndefined();
    expect((await scope.runtime.handoffSession(move)).checkFirst).toEqual([]);
  } finally { await scope.runtime.shutdown(); }
});

it("SQLite 源会话元数据损坏且中间会话读不出，重启后末端会话仍停写至核销", async () => {
  dir = mkdtempSync(join(tmpdir(), "prologue-handoff-damaged-"));
  let scope = await assembleRuntime({ app, host: createNodeHost({ storageRoot: dir }), preset: "local-agent",
    rules: [{ source: "user", effect: "allow", kinds: ["external_send"] }] });
  try {
    const source = await scope.runtime.sessions.create();
    const item = await sendWithoutReceipt(scope, source.ref.id);
    const { sessionSuccessor: middle } = await scope.runtime.handoffSession({
      from: source.ref, idempotencyKey: "first", acknowledgeUnknown: [item],
    });
    const { sessionSuccessor: last } = await scope.runtime.handoffSession({
      from: middle, idempotencyKey: "second", acknowledgeUnknown: [item],
    });

    // The owner loses its forward link. Only the unreadable middle row could point back to it.
    const key = { kind: "sessions", id: source.ref.id };
    const row = (await scope.store.get(key))!;
    await scope.store.commit({ ...key, expectedVersion: row.version, metadata: {}, secureBody: await scope.store.readSecure(key) });
    await scope.runtime.shutdown();
    const db = new DatabaseSync(join(dir, "records.sqlite"));
    try {
      db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from("{torn"), app.appId + "~sessions", middle.id);
    } finally { db.close(); }

    scope = await assembleRuntime({ app, host: createNodeHost({ storageRoot: dir }), preset: "local-agent" });
    expect((await scope.store.list({ kind: "sessions" })).damaged).toEqual([middle.id]);
    const paused = () => scope.effectTreePause.pausedNotice(last.id, { name: "send", kind: "external_send" });
    expect(paused()).toContain(item.effect.id);
    await scope.runtime.effects.reconcile(item.effect, { kind: "known-not-happened" });
    expect(paused()).toBeUndefined();
  } finally { await scope.runtime.shutdown(); }
});

it.each(["before", "after"])("真实 SQLite 多板交接，%s commit 断开后同键重开只移交一次", async failAt => {
  dir = mkdtempSync(join(tmpdir(), "prologue-handoff-"));
  const host = createNodeHost({ storageRoot: dir });
  let lose = false, hit = 0;
  const storage = new Proxy(host.storage, { get(target, key) {
    const value = Reflect.get(target, key);
    if (typeof value !== "function") return value;
    if (key !== "commitBatch" && key !== "commitGuarded") return value.bind(target);
    return async (...args: unknown[]) => {
      if (!lose) return value.apply(target, args);
      hit++;
      if (failAt === "after") await value.apply(target, args);
      throw new Error("broken transport");
    };
  } });
  const first = await open({ ...host, storage });
  const a = await first.sessions.create();
  const observed: string[] = [];
  for (const event of ["session-start", "session-end"] as const) first.hooks.register({
    event, id: event, blocking: true, async handler(context) {
      const target = await first.sessions.open({ ...a.ref, id: context.origin!.session! });
      observed.push(event + "/" + target!.state);
      return { kind: "allow" };
    },
  });
  const input = await a.queueInput({ text: "do not lose this" });
  const boards = await Promise.all(["proof", "index"].map(id => boardOf(first.boards, { nodes: [
    { id, title: id, assignee: a.ref, dependsOn: [], onFailure: "block-for-human" },
  ] })));
  const req = { from: a.ref, boards: "assigned", idempotencyKey: "take-over" } as const;
  lose = true;
  await expect(first.handoffSession(req)).rejects.toThrow();
  lose = false;
  expect(observed).toEqual(failAt === "after" ? ["session-end/archived", "session-start/active"] : []);
  expect(hit).toBe(1);
  if (failAt === "after") {
    expect(a.state).toBe("archived");
    for (const board of boards) {
      const node = first.boards.get(board.ref).nodes[0]!;
      expect(node.generation).toBe(board.nodes[0]!.generation + 1);
      expect(node.assignee).not.toEqual(a.ref);
    }
  }
  await first.shutdown();
  const second = await open(createNodeHost({ storageRoot: dir }));
  const status = failAt === "after" ? "archived" : "active";
  expect((await second.sessions.open(a.ref))?.state).toBe(status);
  for (const board of boards) {
    expect(second.boards.get(board.ref).nodes[0]!.generation).toBe(board.nodes[0]!.generation + (failAt === "after" ? 1 : 0));
  }
  const receipt = await second.handoffSession(req);
  expect(receipt.replayed).toBe(failAt === "after");
  const b = (await second.sessions.open(receipt.sessionSuccessor))!;
  expect((await b.inputQueue()).queued).toMatchObject([{ inputId: input.inputId, text: "do not lose this" }]);
  for (const board of boards) {
    expect(second.boards.get(board.ref).nodes[0]).toMatchObject({ assignee: b.ref, generation: board.nodes[0]!.generation + 1 });
  }
  expect(await second.handoffSession(req)).toEqual({ ...receipt, replayed: true });
  await second.shutdown();
}, 15_000);

it("从中段删除需要全链预览。输入变化阻止旧决定，整链同一屏障可重开，其他共享板原封不动", async () => {
  dir = mkdtempSync(join(tmpdir(), "prologue-purge-chain-"));
  const rt = await open(createNodeHost({ storageRoot: dir }));
  const a = await rt.sessions.create(), independent = await rt.sessions.create();
  const fresh = { id: "step", title: "step", dependsOn: [], onFailure: "block-for-human" as const };
  await sessionCommands(a).adoptRun({ kind: "run", id: "published", revision: 1 }, [{ type: "prompt", role: "user", text: "original", atMs: 1 }, { type: "cancelled" }]);
  const mine = await boardOf(rt.boards, { nodes: [{ ...fresh, assignee: a.ref }] });
  const shared = await boardOf(rt.boards, { nodes: [{ ...fresh, assignee: a.ref }, { ...fresh, id: "theirs", assignee: independent.ref }] });
  const appBoard = await boardOf(rt.boards, { nodes: [{ ...fresh, assignee: a.ref }, { ...fresh, id: "tracked" }] });
  const move = async (from: typeof a.ref) => (await rt.sessions.open((await rt.handoffSession({ from, idempotencyKey: "next", boards: "assigned" })).sessionSuccessor))!;
  const b = await move(a.ref), c = await move(b.ref);
  const refs = [a.ref, b.ref, c.ref];
  const stale = await b.previewPurge();
  expect(stale.handoffChain?.map(one => one.sessionRef)).toEqual(refs);
  expect(stale.relatedBoards?.map(one => one.ref)).toEqual([mine.ref]);
  expect(await b.deleteIfEmpty()).toBe(false);
  await c.queueInput({ text: "new input" });
  await expect(rt.sessions.purge(stale)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
  for (const member of refs) expect(await rt.sessions.open(member)).toBeDefined();
  const old = await b.previewPurge();
  const entry = await c.appendEntry({ key: "status", data: "latest" });
  await expect(b.appendEntry({ key: "late", data: "refused" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await expect(sessionCommands(a).adoptEntries([entry])).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  await expect(rt.sessions.purge(old)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
  const preview = await b.previewPurge();
  expect(preview.runs).toBe(1);
  const falseCounts = preview.handoffChain!.map(one => ({ ...one, runs: 0 }));
  for (const altered of [{ ...preview, runs: 0, handoffChain: falseCounts }, { ...preview, relatedBoards: [] },
    { ...preview, relatedBoards: [{ ref: shared.ref, version: rt.boards.get(shared.ref).version }] }]) {
    await expect(rt.sessions.purge(altered)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
    expect(await rt.sessions.open(a.ref)).toBeDefined();
  }
  const { handoffChain: _chain, relatedBoards: _boards, ...single } = preview;
  await expect(rt.sessions.purge(single)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
  const before = [shared, appBoard].map(one => rt.boards.get(one.ref));
  const receipt = await rt.sessions.purge(preview);
  expect(receipt.preview).toEqual(preview);
  expect(() => rt.boards.get(mine.ref)).toThrow();
  await rt.shutdown();
  const reopened = await open(createNodeHost({ storageRoot: dir }));
  expect(await reopened.sessions.purge(preview)).toEqual(receipt);
  for (const member of refs) expect(await reopened.sessions.open(member)).toBeUndefined();
  expect(await reopened.sessions.open(independent.ref)).toBeDefined();
  expect(() => reopened.boards.get(mine.ref)).toThrow();
  expect([shared, appBoard].map(one => reopened.boards.get(one.ref))).toEqual(before);
  await reopened.shutdown();
});

it("删除中断，单独拿叶子预览不能越过整链决定。按原决定重试一次清完", async () => {
  dir = mkdtempSync(join(tmpdir(), "prologue-purge-retry-"));
  const host = createNodeHost({ storageRoot: dir });
  const rt = await open(host);
  const a = await rt.sessions.create();
  const mine = await boardOf(rt.boards, { nodes: [{ id: "task", title: "private", dependsOn: [], onFailure: "block-for-human", assignee: a.ref }] });
  const move = async (from: typeof a.ref) => (await rt.handoffSession({ from, idempotencyKey: "one", boards: "assigned" })).sessionSuccessor;
  const b = await move(a.ref), c = await move(b);
  const next = (await rt.sessions.open(c))!;
  const preview = await next.previewPurge();
  const remove = host.storage.remove.bind(host.storage);
  let fail = true;
  host.storage.remove = async input => {
    if (fail && input.kind.endsWith("~taskboards")) {
      fail = false;
      throw new Error("interrupted cleanup");
    }
    return remove(input);
  };
  await expect(rt.sessions.purge(preview)).rejects.toThrow();
  expect(fail).toBe(false);
  expect(a.state).toBe("purged");
  expect(next.state).toBe("purged");
  await rt.shutdown();
  const reopened = await open(createNodeHost({ storageRoot: dir }));
  const item = preview.handoffChain![1]!;
  await expect(reopened.sessions.purge({ ...item, destroysKey: true })).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
  expect(reopened.boards.get(mine.ref).nodes[0]!.assignee).toEqual(c);
  const recovered = await reopened.sessions.purge(item.sessionRef);
  expect(recovered.preview).toEqual({ ...preview, sessionRef: item.sessionRef, atVersion: item.atVersion });
  expect(await reopened.sessions.purge(item.sessionRef)).toEqual(recovered);
  const result = await reopened.sessions.purge(preview);
  expect(() => reopened.boards.get(mine.ref)).toThrow();
  expect(await reopened.sessions.purge(preview)).toEqual(result);
  await reopened.shutdown();
});

it("handoff finishes an accepted direct injection once, leaves undecided mail alone and preserves the source on failure", async () => {
  dir = mkdtempSync(join(tmpdir(), "prologue-mail-handoff-"));
  const host = createNodeHost({ storageRoot: dir });
  const first = await open(host);
  const request = { idempotencyKey: "unread" };
  const to = await first.sessions.create(), from = await first.sessions.create();
  const post = async (body: string) => {
    const letter = await first.delivery.post({ to: to.ref, from: from.ref, body, kind: "inject", idempotencyKey: body });
    await first.delivery.acknowledge({ recipient: to.ref, envelope: letter.ref, action: "deliver" });
    return letter.ref;
  };
  try {
    const pending = await post("undecided");
    const accepted = await post("accepted");
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async row => {
      if (row.kind.endsWith("~sessions") && row.id === to.ref.id && Array.isArray(row.metadata.injected) && row.metadata.injected.length) {
        throw new Error("injection temporarily unavailable");
      }
      return commit(row);
    };
    await expect(first.acceptInjection({ envelope: accepted, accepted: true })).rejects.toThrow();
    expect(first.delivery.get(accepted).state).toBe("accepted");
    const move = { ...request, from: to.ref };
    await expect(first.handoffSession(move)).rejects.toThrow();
    expect((await first.sessions.open(to.ref))?.state).toBe("active");
    await first.handoffSession({ from: from.ref, idempotencyKey: "sender" });
    host.storage.commit = commit;
    const result = await first.handoffSession(move);
    expect(first.delivery.get(accepted).state).toBe("completed");
    expect(first.delivery.get(pending).state).toBe("delivered");
    expect((await first.handoffSession(move)).sessionSuccessor).toEqual(result.sessionSuccessor);
  } finally { await first.shutdown(); }
  const again = await open(createNodeHost({ storageRoot: dir }));
  try {
    const result = await again.handoffSession({ ...request, from: to.ref });
    const next = (await again.sessions.open(result.sessionSuccessor))!;
    expect(await sessionCommands(next).pendingInjections()).toMatchObject([{ text: "accepted", from: from.ref }]);
  } finally { await again.shutdown(); }
});

it.each(["handoff", "purge", "archive"])("cannot append the first input after another Runtime finishes %s", async mode => {
  dir = mkdtempSync(join(tmpdir(), "prologue-input-handoff-"));
  const host = createNodeHost({ storageRoot: dir });
  let hold = false;
  const blocked = Promise.withResolvers<void>(), go = Promise.withResolvers<void>();
  const a = await createRuntime({ app, host, preset: "local-agent", storageGuard: {
    async beforeWrite({ entries }) {
      if (hold && entries.some(e => e.kind === "inputs")) {
        blocked.resolve();
        await go.promise;
      }
    },
  } });
  const b = await open(createNodeHost({ storageRoot: dir }));
  try {
    const source = await a.sessions.create();
    const other = (await b.sessions.open(source.ref))!;
    hold = true;
    const result = source.queueInput({ text: "late" }).catch((e: { code: string }) => e.code);
    await blocked.promise;
    if (mode === "handoff") await b.handoffSession({ from: source.ref, boards: "assigned", idempotencyKey: "adopt" });
    else if (mode === "archive") await other.archive();
    else await other.purge(await other.previewPurge());
    go.resolve();
    expect(await result).toBe("STORAGE_CONFLICT");
    expect((await host.storage.list({ kind: app.appId + "~inputs." + source.ref.id, limit: 10 })).records).toEqual([]);
  } finally { go.resolve(); await Promise.all([a.shutdown(), b.shutdown()]); }
});
