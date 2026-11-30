import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { createPrologueError, createRuntime, type PrologueHost, type Runtime, type StoredTask } from "../src/index.js";

const app = { appId: "queue.admission.test", appVersion: "1.0.0" };
let directory: string, runtimes: Runtime[];
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "queue-admission-")); runtimes = []; });
afterEach(async () => { for (const runtime of runtimes.reverse()) await runtime.shutdown(); rmSync(directory, { recursive: true, force: true }); });
const open = async (host: PrologueHost, runner: NonNullable<Parameters<typeof createRuntime>[0]["onQueuedWork"]> = async () => {}) => {
  const runtime = await createRuntime({ app, host, onQueuedWork: runner }); runtimes.push(runtime); return runtime;
};
const close = async (runtime: Runtime) => { await runtime.shutdown(); runtimes = runtimes.filter(item => item !== runtime); };
const wrapStorage = (host: PrologueHost, overrides: Partial<PrologueHost["storage"]>): PrologueHost["storage"] =>
  new Proxy(host.storage, { get(target, key) {
    if (Object.hasOwn(overrides, key)) return Reflect.get(overrides, key);
    const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
  } });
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
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => {
    const task = queued(request); if (task) writes.push(task.key); return host.storage.commit(request);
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
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => { if (queued(request)) writes++; return host.storage.commit(request); } }) });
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
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => {
    const task = queued(request); const result = await host.storage.commit(request);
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
    get: async request => { if (unreadable && target?.kind === request.kind && target.id === request.id) throw new Error("temporary read failure"); return host.storage.get(request); },
    commit: async request => {
      const task = queued(request), saved = await host.storage.commit(request);
      if (task?.state === "queued" && task.attempts === 0) { writes++; target = request; originalId = task.id; throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Acknowledgement lost."); }
      return saved;
    },
  }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "uncertain");
  await expect(runtime.queue.enqueue(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await expect(runtime.queue.enqueue(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await runtime.queue.tick(Number.MAX_SAFE_INTEGER); expect(runs).toBe(0); expect(runtime.queue.list()).toEqual([]); expect(writes).toBe(1);
  unreadable = false;
  const accepted = await runtime.queue.enqueue({ ...request, work: { kind: "admission-test", payload: { instruction: "different" } } });
  expect(accepted.ref.id).toBe(originalId); expect(accepted.work).toEqual(request.work); expect(writes).toBe(1);
  await runtime.queue.tick(Number.MAX_SAFE_INTEGER); expect(runs).toBe(1); expect(runtime.queue.find(request.key)?.state).toBe("done");
});

it.each(["done", "cancelled", "failed", "reconcile-required", "running"] as const)("uncertain admission adopts actual persisted %s without overwriting it as queued", async state => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => {
    const task = queued(request), saved = await host.storage.commit(request);
    if (task?.state === "queued" && task.attempts === 0) {
      await host.storage.commit({ ...request, expectedVersion: saved.version,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...task, state, attempts: 1, runs: 1 })) });
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Acknowledgement lost.");
    }
    return saved;
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "state");
  const accepted = await runtime.queue.enqueue(request);
  expect(accepted.state).toBe(state === "running" ? "reconcile-required" : state);
  await runtime.queue.tick(Number.MAX_SAFE_INTEGER); expect(runs).toBe(0);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })), async () => { runs++; });
  expect((await reopened.queue.enqueue(request)).state).toBe(accepted.state);
  await reopened.queue.tick(Number.MAX_SAFE_INTEGER); expect(runs).toBe(0);
});


it("a clock failure after commit keeps the original admission for reconciliation and never reuses its old permission", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let committed = false, clockFailed = false, checks = 0, writes = 0, allowed = true, effects = 0;
  const runtime = await open({ ...host,
    readClock: async () => { if (committed && !clockFailed) { clockFailed = true; throw new Error("clock unavailable"); } return host.readClock(); },
    storage: wrapStorage(host, { commit: async request => {
      const saved = await host.storage.commit(request), task = queued(request);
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
  await runtime.queue.tick(Number.MAX_SAFE_INTEGER);
  expect(runtime.queue.find("clock")?.state).toBe("failed"); expect(effects).toBe(0); expect(checks).toBe(1);
});


it("a complete missing-row read permits fresh complete input and control under the same original identity", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let writes = 0, originalId = "", checks = 0, runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => {
    const task = queued(request);
    if (task) { writes++; originalId ||= task.id; expect(task.id).toBe(originalId); if (writes === 1) throw new Error("submission did not reach storage"); }
    return host.storage.commit(request);
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), laterSession = await runtime.sessions.create();
  const request = input(session, "missing", Date.now() - 1000);
  await expect(runtime.queue.enqueue(request, { beforeCommit: async () => { checks++; } })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  const fresh = { ...input(laterSession, "missing"), work: { kind: "admission-test", payload: { instruction: "fresh" } }, maxAttempts: 4 };
  const accepted = await runtime.queue.enqueue(fresh, { beforeCommit: async () => { checks++; } });
  expect(accepted.ref.id).toBe(originalId); expect(accepted.work).toEqual(fresh.work); expect(accepted.sessionRef).toEqual(laterSession.ref);
  expect(accepted.dueAtMs).toBe(fresh.dueAtMs); expect(checks).toBe(2); expect(writes).toBe(2);
  await runtime.queue.tick(request.dueAtMs + 1); expect(runs).toBe(0);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(reopened.queue.find("missing")).toEqual(accepted);
});


it("a row appearing after confirmed absence cannot replace the fresh admission's requested due time", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let submissions = 0, originalDue = 0, runs = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => {
    const task = queued(request);
    if (task) {
      submissions++;
      if (submissions === 1) { originalDue = task.dueAtMs; throw new Error("submission did not reach storage"); }
      // A concurrent owner wins the same original ID after our complete missing read.
      await host.storage.commit({ ...request, secureBody: new TextEncoder().encode(JSON.stringify({ ...task, dueAtMs: originalDue })) });
    }
    return host.storage.commit(request);
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "appeared");
  await expect(runtime.queue.enqueue(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await expect(runtime.queue.enqueue({ ...request, dueAtMs: request.dueAtMs + 60_000 })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(runtime.queue.find(request.key)).toBeUndefined(); await runtime.queue.tick(Number.MAX_SAFE_INTEGER); expect(runs).toBe(0);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(reopened.queue.find(request.key)?.dueAtMs).toBe(originalDue);
});

it("uncertain admission preserves a real persisted retry's owner-updated due time without another submission", async () => {
  const host = withoutObservations(createNodeHost({ storageRoot: directory })); let submissions = 0;
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => {
    const task = queued(request), saved = await host.storage.commit(request);
    if (task) {
      submissions++;
      await host.storage.commit({ ...request, expectedVersion: saved.version,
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
  const runtime = await open({ ...host, storage: wrapStorage(host, { commit: async request => {
    if (queued(request)) writes++; return host.storage.commit(request);
  } }) }, async () => { runs++; });
  const session = await runtime.sessions.create(), request = input(session, "async-fence", Date.now());
  await expect(runtime.queue.enqueue(request, { beforeCommit: async () => async () => { throw new Error("late refusal"); } }))
    .rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  await runtime.queue.tick(Number.MAX_SAFE_INTEGER); expect(writes).toBe(0); expect(runs).toBe(0); expect(runtime.queue.list()).toEqual([]);
  await close(runtime);
  const reopened = await open(withoutObservations(createNodeHost({ storageRoot: directory })));
  expect(reopened.queue.find(request.key)).toBeUndefined();
});
