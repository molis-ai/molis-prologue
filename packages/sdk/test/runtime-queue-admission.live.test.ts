import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { createPrologueError, createRuntime, type PrologueHost, type Runtime } from "../src/index.js";

import type { StoredTask } from "../src/orchestration/core/index.js";

const clock = new WeakMap<Runtime, { floor: number; offset: number }>();
const wakeAt = async (runtime: Runtime, now: number) => {
  clock.get(runtime)!.floor = now;
  return runtime.queue.runDue();
};
const app = { appId: "queue.admission.test", appVersion: "1.0.0" };
let directory: string, runtimes: Runtime[];
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "queue-admission-")); runtimes = []; });
afterEach(async () => { for (const runtime of runtimes.reverse()) await runtime.shutdown(); rmSync(directory, { recursive: true, force: true }); });
const open = async (host: PrologueHost, runner: NonNullable<Parameters<typeof createRuntime>[0]["onQueuedWork"]> = async () => {}) => {
  const time = { floor: 0, offset: 0 };
  const runtime = await createRuntime({ app, host: { ...host, async readClock() {
    const actual = await host.readClock();
    return { ...actual, wallTimeMs: Math.max(time.floor, actual.wallTimeMs + time.offset) };
  } }, onQueuedWork: runner });
  clock.set(runtime, time); runtimes.push(runtime); return runtime;
};
const close = async (runtime: Runtime) => { await runtime.shutdown(); runtimes = runtimes.filter(item => item !== runtime); };
type Writer = PrologueHost["storage"]["commit"];
type Reader = PrologueHost["storage"]["get"];
function wrapStorage(host: PrologueHost, overrides: {
  commit(input: Parameters<Writer>[0], commit: Writer): ReturnType<Writer>;
  get?(input: Parameters<Reader>[0], get: Reader): ReturnType<Reader>;
}): PrologueHost["storage"] {
  const { storage } = host;
  const commit = storage.commit.bind(storage);
  storage.commit = request => overrides.commit(request, commit);
  const read = overrides.get;
  if (read) {
    const get = storage.get.bind(storage);
    storage.get = request => read(request, get);
  }
  return storage;
}
const input = (session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, key: string, dueAtMs = Date.now() + 60_000) =>
  ({ key, sessionRef: session.ref, work: { kind: "admission-test", payload: { instruction: "original" } }, dueAtMs, maxAttempts: 1 });
const queued = (request: Parameters<PrologueHost["storage"]["commit"]>[0]): StoredTask | undefined => {
  if (!request.secureBody) return undefined;
  const value = JSON.parse(new TextDecoder().decode(request.secureBody)) as StoredTask;
  return value?.work?.kind === "admission-test" ? value : undefined;
};

it("pending admission is invisible to an existing real timer; concurrent callers share a final refusal and can retry with fresh control", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })), fired = Promise.withResolvers<void>(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const writes: string[] = [], ran: string[] = [];
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request); if (task) writes.push(task.key); return commit(request);
  } }) }, async task => { ran.push(task.key); if (task.key === "older") fired.resolve(); });
  const session = await runtime.sessions.create();
  await runtime.queue.enqueue(input(session, "older", Date.now() + 30));
  let allowed = true, checks = 0;
  const request = input(session, "new", Date.now());
  const first = runtime.queue.enqueue(request, { beforeCommit: async () => { checks++; entered.resolve(); await release.promise;
    return () => { if (!allowed) throw createPrologueError("CANCELLED", "Admission withdrawn."); }; } });
  const rejection = expect(first).rejects.toMatchObject({ code: "CANCELLED" });
  const second = runtime.queue.enqueue({ ...request, dueAtMs: 0 }, { beforeCommit: async () => { throw new Error("second control must not replace the first"); } });
  expect(second).toBe(first); await entered.promise;
  expect(runtime.queue.find("new")).toBeUndefined(); expect(runtime.queue.list().map(task => task.key)).toEqual(["older"]);
  await fired.promise; expect(ran).toEqual(["older"]); expect(writes).not.toContain("new");
  allowed = false; release.resolve(); await rejection; expect(checks).toBe(1); expect(writes).not.toContain("new");
  const accepted = await runtime.queue.enqueue(request, { beforeCommit: async () => { checks++; return () => {}; } });
  expect(accepted.state).toBe("queued"); expect(checks).toBe(2);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(reopened.queue.list().filter(task => task.key === "new")).toHaveLength(1);
});

it("same-key admission shares one successful disk commit and preserves its first input", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })), gate = Promise.withResolvers<void>(), entered = Promise.withResolvers<void>();
  let writes = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => { if (queued(request)) writes++; return commit(request); } }) });
  const session = await runtime.sessions.create(), request = input(session, "shared");
  const options = { beforeCommit: async () => { entered.resolve(); await gate.promise; } };
  const first = runtime.queue.enqueue(request, options);
  options.beforeCommit = async () => { throw new Error("replacement check must not be used"); };
  await entered.promise;
  const second = runtime.queue.enqueue({ ...request, work: { kind: "admission-test", payload: { instruction: "changed" } } });
  expect(second).toBe(first); expect(runtime.queue.find("shared")).toBeUndefined(); gate.resolve();
  const [a, b] = await Promise.all([first, second]);
  expect(a.ref).toEqual(b.ref); expect(a.work).toEqual(request.work); expect(writes).toBe(1);
});

it("a committed row with a lost acknowledgement is adopted once and keeps its original identity across restart", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let initialWrites = 0, writtenId = "";
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request); const result = await commit(request);
    if (task?.state === "queued" && task.attempts === 0) { initialWrites++; writtenId = task.id; throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Acknowledgement lost after commit."); }
    return result;
  } }) });
  const session = await runtime.sessions.create(), request = input(session, "ack-lost");
  const accepted = await runtime.queue.enqueue(request); expect(accepted.ref.id).toBe(writtenId); expect(initialWrites).toBe(1);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  const again = await reopened.queue.enqueue(request);
  expect(again.ref.id).toBe(writtenId); expect(reopened.queue.list()).toHaveLength(1);
});

it("unreadable uncertain admission does not dispatch or rewrite; later confirmation uses the same original row", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let unreadable = true, writes = 0, target: { kind: string; id: string } | undefined, originalId = "";
  let runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, {
    get: async (request, get) => { if (unreadable && target?.kind === request.kind && target.id === request.id) throw new Error("temporary read failure"); return get(request); },
    commit: async (request, commit) => {
      const task = queued(request), saved = await commit(request);
      if (task?.state === "queued" && task.attempts === 0) { writes++; target = request; originalId = task.id; throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Acknowledgement lost."); }
      return saved;
    },
  }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "uncertain");
  await expect(runtime.queue.enqueue(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await expect(runtime.queue.enqueue(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await wakeAt(runtime, Number.MAX_SAFE_INTEGER); expect(runs).toBe(0); expect(runtime.queue.list()).toEqual([]); expect(writes).toBe(1);
  unreadable = false;
  const accepted = await runtime.queue.enqueue({ ...request, work: { kind: "admission-test", payload: { instruction: "different" } } });
  expect(accepted.ref.id).toBe(originalId); expect(accepted.work).toEqual(request.work); expect(writes).toBe(1);
  await wakeAt(runtime, Number.MAX_SAFE_INTEGER); expect(runs).toBe(1); expect(runtime.queue.find(request.key)?.state).toBe("done");
});

it.each(["done", "cancelled", "failed", "reconcile-required", "running"] as const)("uncertain admission adopts actual persisted %s without overwriting it as queued", async state => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request), saved = await commit(request);
    if (task?.state === "queued" && task.attempts === 0) {
      await commit({ ...request, expectedVersion: saved.version,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...task, state, attempts: 1, runs: 1 })) });
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Acknowledgement lost.");
    }
    return saved;
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "state");
  const accepted = await runtime.queue.enqueue(request);
  expect(accepted.state).toBe(state === "running" ? "reconcile-required" : state);
  await wakeAt(runtime, Number.MAX_SAFE_INTEGER); expect(runs).toBe(0);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { runs++; });
  expect((await reopened.queue.enqueue(request)).state).toBe(accepted.state);
  await wakeAt(reopened, Number.MAX_SAFE_INTEGER); expect(runs).toBe(0);
});


it("a clock failure after commit keeps the original admission for reconciliation and never reuses its old permission", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let committed = false, clockFailed = false, checks = 0, writes = 0, allowed = true, effects = 0;
  const runtime = await open({ ...host,
    readClock: async () => { if (committed && !clockFailed) { clockFailed = true; throw new Error("clock unavailable"); } return host.readClock(); },
    storage: wrapStorage(host, { commit: async (request, commit) => {
      const saved = await commit(request), task = queued(request);
      if (task?.state === "queued" && task.attempts === 0) { committed = true; writes++; }
      return saved;
    } }),
  }, async () => { if (!allowed) throw new Error("current permission refused"); effects++; });
  const session = await runtime.sessions.create(), request = input(session, "clock", Date.now());
  await expect(runtime.queue.enqueue(request, { beforeCommit: async () => { checks++; return () => { if (!allowed) throw new Error("old permission refused"); }; } })).rejects.toThrow("clock unavailable");
  expect(runtime.queue.find("clock")).toBeUndefined(); expect(writes).toBe(1);
  allowed = false;
  const accepted = await runtime.queue.enqueue(request, { beforeCommit: async () => { throw new Error("accepted fact is not resubmitted"); } });
  expect(accepted.state).toBe("queued"); expect(writes).toBe(1);
  await wakeAt(runtime, Number.MAX_SAFE_INTEGER);
  expect(runtime.queue.find("clock")?.state).toBe("failed"); expect(effects).toBe(0); expect(checks).toBe(1);
});


it("a complete missing-row read permits fresh complete input and control under the same original identity", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let writes = 0, originalId = "", checks = 0, runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request);
    if (task) { writes++; originalId ||= task.id; expect(task.id).toBe(originalId); if (writes === 1) throw new Error("submission did not reach storage"); }
    return commit(request);
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), laterSession = await runtime.sessions.create();
  const request = input(session, "missing", Date.now() - 1000);
  await expect(runtime.queue.enqueue(request, { beforeCommit: async () => { checks++; } })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  const fresh = { ...input(laterSession, "missing"), work: { kind: "admission-test", payload: { instruction: "fresh" } }, maxAttempts: 4 };
  const accepted = await runtime.queue.enqueue(fresh, { beforeCommit: async () => { checks++; } });
  expect(accepted.ref.id).toBe(originalId); expect(accepted.work).toEqual(fresh.work); expect(accepted.sessionRef).toEqual(laterSession.ref);
  expect(accepted.dueAtMs).toBe(fresh.dueAtMs); expect(checks).toBe(2); expect(writes).toBe(2);
  await wakeAt(runtime, request.dueAtMs + 1); expect(runs).toBe(0);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(reopened.queue.find("missing")).toEqual(accepted);
});


it("a row appearing after confirmed absence cannot replace the fresh admission's requested due time", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let submissions = 0, originalDue = 0, runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request);
    if (task) {
      submissions++;
      if (submissions === 1) { originalDue = task.dueAtMs; throw new Error("submission did not reach storage"); }
      // A concurrent owner wins the same original ID after our complete missing read.
      await commit({ ...request, secureBody: new TextEncoder().encode(JSON.stringify({ ...task, dueAtMs: originalDue })) });
    }
    return commit(request);
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "appeared");
  await expect(runtime.queue.enqueue(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await expect(runtime.queue.enqueue({ ...request, dueAtMs: request.dueAtMs + 60_000 })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(runtime.queue.find(request.key)).toBeUndefined(); await wakeAt(runtime, Number.MAX_SAFE_INTEGER); expect(runs).toBe(0);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(reopened.queue.find(request.key)?.dueAtMs).toBe(originalDue);
});

it("uncertain admission preserves a real persisted retry's owner-updated due time without another submission", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let submissions = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request), saved = await commit(request);
    if (task) {
      submissions++;
      await commit({ ...request, expectedVersion: saved.version,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...task, attempts: 1, runs: 1, dueAtMs: task.dueAtMs + 5000, lastFailure: "known retryable failure" })) });
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Acknowledgement lost after a known retry transition.");
    }
    return saved;
  } }) });
  const session = await runtime.sessions.create(), request = input(session, "retry");
  const accepted = await runtime.queue.enqueue(request);
  expect(accepted.state).toBe("queued"); expect(accepted.attempts).toBe(1); expect(accepted.dueAtMs).toBe(request.dueAtMs + 5000); expect(submissions).toBe(1);
});


it("an asynchronous final check cannot commit a real Node row or dispatch work", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let writes = 0, runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    if (queued(request)) writes++; return commit(request);
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "async-fence", Date.now());
  await expect(runtime.queue.enqueue(request, { beforeCommit: async () => async () => { throw new Error("late refusal"); } }))
    .rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  await wakeAt(runtime, Number.MAX_SAFE_INTEGER); expect(writes).toBe(0); expect(runs).toBe(0); expect(runtime.queue.list()).toEqual([]);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(reopened.queue.find(request.key)).toBeUndefined();
});

it("overdue work and the next alarm survive a real Node restart without shifting the second deadline", async () => {
  const first = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  const session = await first.sessions.create();
  clock.get(first)!.offset = -3 * 86_400_000;
  await first.queue.enqueue(input(session, "overdue", Date.now() - 2 * 86_400_000));
  await first.queue.enqueue(input(session, "later", Date.now() + 350));
  await close(first);
  const ran: string[] = [];
  const second = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async task => { ran.push(task.key); });
  await vi.waitFor(() => expect(second.queue.find("later")?.state).toBe("done"), { timeout: 3000 });
  expect(ran).toEqual(["overdue", "later"]);
  await close(second);
  const third = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(third.queue.list().map(task => [task.state, task.runs])).toEqual([["done", 1], ["done", 1]]);
});

it.each(["cancelled", "done", "queued"] as const)("a lost %s reply is reconciled before another dispatch and agrees with SQLite after restart", async state => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  let submitted = false, lost = false, calls = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request);
    const result = await commit(request);
    if (submitted && task?.state === state && !lost) {
      lost = true;
      throw createPrologueError("HOST_RESPONSE_INVALID", "reply lost");
    }
    return result;
  } }) }, async () => {
    calls++;
    if (state === "queued" && calls === 1) return { outcome: "retry" };
  });
  const session = await runtime.sessions.create();
  const item = await runtime.queue.enqueue({ ...input(session, "lost"), maxAttempts: 4 });
  submitted = true;
  if (state === "cancelled") await runtime.queue.cancel(item.ref);
  await wakeAt(runtime, item.dueAtMs);
  expect(lost).toBe(true);
  const actual = runtime.queue.get(item.ref)!;
  expect(actual.state).toBe(state);
  await close(runtime);
  const next = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { calls++; });
  expect(next.queue.get(item.ref)).toEqual(actual);
  await wakeAt(next, actual.dueAtMs + 10_000);
  expect(calls).toBe(state === "cancelled" ? 0 : state === "done" ? 1 : 2);
  expect(next.queue.get(item.ref)?.state).toBe(state === "cancelled" ? "cancelled" : "done");
});

it("a rejected terminal write does not claim success or attempt the work again", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  let calls = 0;
  const first = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    if (queued(request)?.state === "done") throw createPrologueError("STORAGE_UNAVAILABLE", "not committed");
    return commit(request);
  } }) }, async () => { calls++; });
  const item = await first.queue.enqueue(input(await first.sessions.create(), "lost-result"));
  await expect(wakeAt(first, item.dueAtMs)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
  expect(first.queue.get(item.ref)).toMatchObject({ state: "reconcile-required", runs: 1 });
  await close(first);
  const next = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { calls++; });
  await wakeAt(next, item.dueAtMs + 10_000);
  expect(next.queue.get(item.ref)).toMatchObject({ state: "reconcile-required", runs: 1 });
  expect(calls).toBe(1);
});

it("shutdown during the running commit restores the undispatched occurrence and never starts it on a closed Runtime", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let calls = 0;
  const first = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const saved = await commit(request);
    if (queued(request)?.state === "running") { entered.resolve(); await release.promise; }
    return saved;
  } }) }, async () => { calls++; });
  const item = await first.queue.enqueue(input(await first.sessions.create(), "closing"));
  const checking = wakeAt(first, item.dueAtMs);
  await entered.promise;
  const stopping = close(first);
  release.resolve();
  expect((await Promise.all([checking, stopping]))[0]).toEqual({ runs: 0, done: 0 });
  expect(first.state).toBe("stopped");
  expect(calls).toBe(0);
  const second = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { calls++; });
  expect(second.queue.get(item.ref)).toMatchObject({ state: "queued", runs: 0, attempts: 0, occurrence: 1 });
  await wakeAt(second, item.dueAtMs);
  expect(calls).toBe(1);
  expect(second.queue.get(item.ref)?.state).toBe("done");
});

it("the next occurrence survives restart without catch-up, and a stale decision cannot replay a later unknown write", async () => {
  const due = Date.now() + 60_000;
  const seen: number[] = [];
  const first = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async task => {
    seen.push(task.occurrence);
    clock.get(first)!.floor = due + 300_000;
  });
  const item = await first.queue.enqueue({ ...input(await first.sessions.create(), "repeating", due), everyMs: 1000 });
  expect(Object.keys(first.queue).sort()).toEqual(["cancel", "claim", "enqueue", "find", "get", "list", "resolveReconcile", "runDue"]);
  expect((await first.queue.runDue()).runs).toBe(0);
  await wakeAt(first, due + 200_000);
  const scheduledAtMs = due + 301_000;
  expect(first.queue.get(item.ref)).toMatchObject({ state: "queued", runs: 1, occurrence: 2, attempts: 0,
    dueAtMs: scheduledAtMs, scheduledAtMs });
  await close(first);
  const second = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async task => {
    seen.push(task.occurrence);
    if (task.runs === 2) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "unknown");
    return { outcome: "reconcile-required" };
  });
  await wakeAt(second, scheduledAtMs - 1);
  expect(seen).toEqual([1]);
  await wakeAt(second, scheduledAtMs);
  const prior = second.queue.find("repeating")!;
  expect(prior).toMatchObject({ state: "reconcile-required", runs: 2, occurrence: 2, scheduledAtMs });
  await second.queue.resolveReconcile(prior, "retry");
  await wakeAt(second, scheduledAtMs + 1);
  expect(await second.queue.resolveReconcile(prior, "retry")).toMatchObject({ state: "reconcile-required", runs: 3 });
  expect(await second.queue.resolveReconcile(prior, "cancel")).toMatchObject({ state: "reconcile-required", runs: 3 });
  await wakeAt(second, scheduledAtMs + 500_000);
  expect(seen).toEqual([1, 2, 2]);
  const late = second.queue.get(item.ref)!;
  expect(late).toMatchObject({ scheduledAtMs, occurrence: 2, state: "reconcile-required", runs: 3 });
  expect((await second.queue.resolveReconcile(late, "cancel")).state).toBe("cancelled");
});

it("shutdown drains an admission already entering the Host, but a joining caller can withdraw", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    if (queued(request)) { entered.resolve(); await release.promise; }
    return commit(request);
  } }) });
  const request = input(await runtime.sessions.create(), "first-commit");
  const accepted = runtime.queue.enqueue(request);
  await entered.promise;
  const joiner = new AbortController();
  const joining = runtime.queue.enqueue(request, { signal: joiner.signal });
  joiner.abort();
  await expect(joining).rejects.toMatchObject({ code: "CANCELLED" });
  let stopped = false;
  const closing = close(runtime).then(() => { stopped = true; });
  await new Promise(resolve => setImmediate(resolve));
  const tooEarly = stopped;
  release.resolve();
  const result = await Promise.allSettled([accepted, closing]);
  expect(tooEarly).toBe(false);
  expect(result.map(item => item.status)).toEqual(["fulfilled", "fulfilled"]);
  let calls = 0;
  const second = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { calls++; });
  const same = await second.queue.enqueue(request);
  expect(same.ref).toEqual((await accepted).ref);
  expect(second.queue.list()).toHaveLength(1);
  expect(await wakeAt(second, request.dueAtMs)).toEqual({ runs: 1, done: 1 });
  expect(calls).toBe(1);
});

it("shutdown never waits for App permission, and a late check cannot submit new work", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const first = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  const request = input(await first.sessions.create(), "late-admission");
  const accepting = first.queue.enqueue(request, { beforeCommit: async () => { entered.resolve(); await release.promise; } });
  await entered.promise;
  await close(first);
  const second = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  const accepted = await second.queue.enqueue(request);
  release.resolve();
  await expect(accepting).rejects.toMatchObject({ code: "CANCELLED" });
  await close(second);
  const third = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(third.queue.list()).toEqual([accepted]);
});

it("checks time again after the durable running reservation and counts actual dispatches", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let calls = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const saved = await commit(request);
    if (queued(request)?.state === "running") { entered.resolve(); await release.promise; }
    return saved;
  } }) }, async () => { calls++; });
  const item = await runtime.queue.enqueue({ ...input(await runtime.sessions.create(), "backwards"), everyMs: 5000 });
  const dispatch = wakeAt(runtime, item.dueAtMs);
  await entered.promise;
  clock.get(runtime)!.floor = item.dueAtMs - 30_000;
  release.resolve();
  expect(await dispatch).toEqual({ runs: 0, done: 0 });
  expect(runtime.queue.get(item.ref)).toEqual(item);
  expect(calls).toBe(0);
  expect(await wakeAt(runtime, item.dueAtMs)).toEqual({ runs: 1, done: 1 });
  expect(calls).toBe(1);
});

it.each(["repeat", "retry"])("a lost completion clock holds %s across restart until a full delay elapses", async mode => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  let broken = false, calls = 0;
  const first = await open({ ...host, async readClock() {
    if (broken) throw createPrologueError("HOST_RESPONSE_INVALID", "Clock unavailable.");
    return host.readClock();
  } }, async () => {
    calls++; broken = true;
    if (mode === "retry") return { outcome: "retry" };
  });
  const item = await first.queue.enqueue({ ...input(await first.sessions.create(), mode), maxAttempts: 2,
    ...(mode === "repeat" ? { everyMs: 5000 } : {}) });
  expect((await wakeAt(first, item.dueAtMs)).runs).toBe(1);
  expect(first.queue.get(item.ref)).toMatchObject({ state: "queued", awaitingClock: true, runs: 1 });
  broken = false;
  await close(first);
  const second = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { calls++; });
  const recovered = item.dueAtMs + 90_000;
  expect(await wakeAt(second, recovered)).toEqual({ runs: 0, done: 0 });
  const due = recovered + (mode === "repeat" ? 5000 : 1000);
  expect(second.queue.get(item.ref)).toMatchObject({ dueAtMs: due, scheduledAtMs: mode === "repeat" ? due : item.dueAtMs,
    occurrence: mode === "repeat" ? 2 : 1, attempts: mode === "repeat" ? 0 : 1 });
  expect(await wakeAt(second, due - 1)).toEqual({ runs: 0, done: 0 });
  expect(await wakeAt(second, due)).toEqual({ runs: 1, done: 1 });
  expect(calls).toBe(2);
});

it("an overdue timer waits until all recovery has succeeded and the app has its Runtime", async () => {
  const first = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  clock.get(first)!.offset = -86_400_000;
  const task = await first.queue.enqueue(input(await first.sessions.create(), "ready", Date.now() - 500));
  await close(first);
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), fired = Promise.withResolvers<void>();
  const list = host.storage.list.bind(host.storage);
  host.storage.list = async request => {
    if (request.kind.endsWith("~effects")) { entered.resolve(); await release.promise; }
    return list(request);
  };
  const dispatch: boolean[] = [];
  let ready = false;
  const starting = open(host, async one => { dispatch.push(ready && one.ref.id === task.ref.id); fired.resolve(); });
  await entered.promise;
  await new Promise(resolve => setTimeout(resolve, 25));
  release.resolve();
  await starting;
  ready = true;
  await fired.promise;
  expect(dispatch).toEqual([true]);
});

it("cancel during the next occurrence write reports a refused cancellation to the caller", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let refuse = true;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async (request, commit) => {
    const task = queued(request);
    if (refuse && task?.state === "cancelled") throw createPrologueError("STORAGE_UNAVAILABLE", "Cancelled write refused.");
    const result = await commit(request);
    if (task?.state === "queued" && task.occurrence === 2) { entered.resolve(); await release.promise; }
    return result;
  } }) });
  const item = await runtime.queue.enqueue({ ...input(await runtime.sessions.create(), "next"), everyMs: 60_000 });
  const started = wakeAt(runtime, item.dueAtMs);
  await entered.promise;
  const cancelled = runtime.queue.cancel(item.ref);
  release.resolve();
  await Promise.all([expect(started).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" }),
    expect(cancelled).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" })]);
  expect(runtime.queue.get(item.ref)).toMatchObject({ occurrence: 2, state: "queued", runs: 1 });
  refuse = false;
  expect((await runtime.queue.cancel(item.ref)).state).toBe("cancelled");
  await wakeAt(runtime, item.dueAtMs + 90_000);
  expect(runtime.queue.get(item.ref)?.runs).toBe(1);
});

it("a human retry after uncertain clock recovery replaces the missing clock and survives restart", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  let broken = false, blockStore = false, calls = 0;
  const runtime = await open({ ...host, async readClock() {
    if (broken) throw createPrologueError("HOST_RESPONSE_INVALID", "Clock unavailable.");
    return host.readClock();
  }, storage: wrapStorage(host, {
    async commit(request, commit) {
      if (blockStore && queued(request)) throw createPrologueError("STORAGE_UNAVAILABLE", "Cannot write.");
      return commit(request);
    },
    async get(request, get) {
      if (blockStore && request.kind.endsWith("~queued-tasks")) throw createPrologueError("STORAGE_UNAVAILABLE", "Cannot read.");
      return get(request);
    },
  }) }, async () => { calls++; broken = true; return { outcome: "retry" }; });
  const item = await runtime.queue.enqueue({ ...input(await runtime.sessions.create(), "anchor"), maxAttempts: 2 });
  await wakeAt(runtime, item.dueAtMs);
  expect(runtime.queue.get(item.ref)?.awaitingClock).toBe(true);
  broken = false; blockStore = true;
  await expect(runtime.queue.runDue()).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  const failed = runtime.queue.get(item.ref)!;
  expect(failed.state).toBe("reconcile-required");
  blockStore = false;
  const resolved = await runtime.queue.resolveReconcile(failed, "retry");
  expect(resolved.awaitingClock).toBeUndefined();
  await close(runtime);
  const second = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { calls++; });
  expect(second.queue.get(item.ref)).toEqual(resolved);
  expect(await wakeAt(second, resolved.dueAtMs)).toEqual({ runs: 1, done: 1 });
  expect(calls).toBe(2);
});

it("isolates a damaged queue entry without freeing its key or blocking unrelated work", async () => {
  const host = createNodeHost({ storageRoot: directory }), first = await open(host);
  const session = await first.sessions.create();
  const bad = input(session, "bad"), good = input(session, "good");
  await first.queue.enqueue(bad);
  const kind = app.appId + "~queued-tasks";
  const original = (await host.storage.list({ kind })).records[0]!;
  await first.queue.enqueue(good);
  const key = { kind, id: original.id };
  await host.storage.commit({ ...key, expectedVersion: original.version, metadata: original.metadata, secureBody: Uint8Array.of(1) });
  await close(first);
  const ran: string[] = [];
  const next = await open(createNodeHost({ storageRoot: directory }), async task => { ran.push(task.key); });
  expect(next.ledgerFailures.some(item => item.kind === "stored-row-skipped")).toBe(true);
  await expect(next.queue.enqueue(bad)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await next.queue.enqueue(input(session, "fresh"));
  await wakeAt(next, Number.MAX_SAFE_INTEGER);
  expect(ran.sort()).toEqual(["fresh", "good"]);
});

it("two already open runtimes cannot both dispatch the same due queue item", async () => {
  const host = () => createNodeHost({ storageRoot: directory });
  const ran: string[] = [], run = async (task: { key: string }) => { ran.push(task.key); };
  const a = await open(host(), run);
  const session = await a.sessions.create();
  const one = await a.queue.enqueue(input(session, "once"));
  const b = await open(host(), run);
  expect(b.queue.find("once")?.ref).toEqual(one.ref);
  await Promise.allSettled([a, b].map(runtime => wakeAt(runtime, Number.MAX_SAFE_INTEGER)));
  expect(ran).toEqual(["once"]);
  expect((await open(host())).queue.find("once")?.state).toBe("done");
});

it("a lost start cannot adopt the competing writer's running reservation", async () => {
  const mine = withoutObservations(createNodeHost({ storageRoot: directory }));
  const ran: string[] = [];
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  wrapStorage(mine, { commit: async (request, commit) => {
    if (queued(request)?.state === "running") { await entered.promise; throw new Error("no receipt"); }
    return commit(request);
  } });
  const a = await open(mine, async () => { ran.push("wrong"); });
  const session = await a.sessions.create();
  await a.queue.enqueue(input(session, "contest"));
  const b = await open(createNodeHost({ storageRoot: directory }), async () => {
    ran.push("winner"); entered.resolve(); await release.promise;
  });
  const other = wakeAt(b, Number.MAX_SAFE_INTEGER);
  try {
    await entered.promise;
    await Promise.allSettled([wakeAt(a, Number.MAX_SAFE_INTEGER)]);
    expect(ran).toEqual(["winner"]);
  } finally { release.resolve(); await other; }
  expect((await open(createNodeHost({ storageRoot: directory }))).queue.find("contest")?.state).toBe("done");
});

it("a failed reservation cannot overwrite a concurrent cancellation", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory }));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let ran = 0;
  wrapStorage(host, { commit: async (request, commit) => {
    if (queued(request)?.state === "running") {
      entered.resolve(); await release.promise; throw new Error("no reservation reply");
    }
    return commit(request);
  } });
  const a = await open(host, async () => { ran++; });
  const one = await a.queue.enqueue({ ...input(await a.sessions.create(), "no-replay"), maxAttempts: 3 });
  const b = await open(createNodeHost({ storageRoot: directory }));
  const work = wakeAt(a, one.dueAtMs);
  await entered.promise;
  try { expect((await b.queue.cancel(one.ref)).state).toBe("cancelled"); }
  finally { release.resolve(); await Promise.allSettled([work]); }
  const next = await open(createNodeHost({ storageRoot: directory }), async () => { ran++; });
  expect(next.queue.get(one.ref)?.state).toBe("cancelled");
  await wakeAt(next, Number.MAX_SAFE_INTEGER);
  expect(ran).toBe(0);
});

it("入队回执、列表、单查和回调都不能改写任务归属", async () => {
  const observed: string[] = [];
  const host = createNodeHost({ storageRoot: directory });
  const runtime = await open(host, async task => {
    observed.push(task.sessionRef.id);
    Object.assign(task.sessionRef, { id: "different" });
    Object.assign(task.ref, { id: "different" });
  });
  const session = await runtime.sessions.create(), owner = session.ref.id;
  const receipt = await runtime.queue.enqueue(input(session, "immutable"));
  const ref = { ...receipt.ref };
  for (const copy of [receipt, runtime.queue.list()[0]!, runtime.queue.find("immutable")!, runtime.queue.get(ref)!]) {
    Object.assign(copy.sessionRef, { id: "edited" });
    Object.assign(copy.ref, { id: "edited" });
    Object.assign(copy.work.payload, { instruction: "edited" });
    expect(runtime.queue.find("immutable")).toMatchObject({ ref, sessionRef: { id: owner }, work: { payload: { instruction: "original" } } });
  }
  await wakeAt(runtime, Number.MAX_SAFE_INTEGER);
  expect(observed).toEqual([owner]);
  await runtime.shutdown();
  const again = await open(createNodeHost({ storageRoot: directory }));
  expect(again.queue.find("immutable")).toMatchObject({ ref, state: "done", sessionRef: { id: owner } });
});

it.each([new Map([["x", 1]]), new Date(0), NaN])("有损载荷不进入可重启队列 %s", async value => {
  const runtime = await open(createNodeHost({ storageRoot: directory }));
  const request = input(await runtime.sessions.create(), "lossy");
  await expect(runtime.queue.enqueue({ ...request, work: { kind: request.work.kind, payload: { value } } }))
    .rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  expect(runtime.queue.list()).toEqual([]);
  await runtime.shutdown();
  expect((await open(createNodeHost({ storageRoot: directory }))).queue.list()).toEqual([]);
});

it("入队前拒绝不能写进回执的会话编号，已有同类坏行独立隔离且原键仍占用", async () => {
  const host = createNodeHost({ storageRoot: directory });
  const first = await open(host);
  const session = await first.sessions.create();
  const invalid = { ...input(session, "invalid"), sessionRef: { ...session.ref, id: "bad id" } };
  await expect(first.queue.enqueue(invalid)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  const kind = app.appId + "~queued-tasks";
  expect((await host.storage.list({ kind })).records).toHaveLength(0);
  const original = input(session, "damaged-id");
  await first.queue.enqueue(original);
  const row = (await host.storage.list({ kind })).records[0]!;
  const key = { kind, id: row.id };
  const value = JSON.parse(new TextDecoder().decode(await host.storage.readSecure(key))) as StoredTask;
  await first.queue.enqueue(input(session, "valid"));
  await host.storage.commit({ ...key, expectedVersion: row.version, metadata: row.metadata,
    secureBody: new TextEncoder().encode(JSON.stringify({ ...value, sessionId: "bad id" })) });
  await close(first);
  const ran: string[] = [];
  const next = await open(createNodeHost({ storageRoot: directory }), async task => { ran.push(task.key); });
  expect(next.ledgerFailures.some(item => item.kind === "stored-row-skipped")).toBe(true);
  await expect(next.queue.enqueue(original)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await wakeAt(next, Number.MAX_SAFE_INTEGER);
  expect(ran).toEqual(["valid"]);
});
