import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createMemoryStore, type MemoryAuthority, type MemoryAuthorizationRequest, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "memory.final-authority", appVersion: "1.0.0" };
const OWNER = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

type WaitingCall = { consumer: string; armed: boolean; waitClock: boolean; waiting: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> };
const waitingCall = (consumer: string): WaitingCall => ({ consumer, armed: true, waitClock: false, waiting: deferred(), release: deferred() });

// The App revokes a caller as its unified permission service would: decisions already handed out abort, new ones are refused.
async function ready(options: { root?: string } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-final-authority-"));
  if (!roots.includes(root)) roots.push(root);
  const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
  const allowed = new Set(["alpha", "beta", "test-person"]), calls = new AsyncLocalStorage<WaitingCall>();
  const revocations = new Map<string, AbortController>(), decided: MemoryAuthorizationRequest[] = [];
  const revoke = (consumer: string) => { allowed.delete(consumer); revocations.get(consumer)?.abort(); };
  const authority: MemoryAuthority = { ...fixture.memoryAuthority,
    authorize: async request => {
      const call = calls.getStore();
      // Wait at the first Host clock read after this decision: only the commit fence can still stop the write.
      if (call?.armed) { call.armed = false; call.waitClock = true; }
      decided.push(request);
      let controller = revocations.get(request.context.consumer);
      if (controller === undefined || controller.signal.aborted) revocations.set(request.context.consumer, controller = new AbortController());
      return { allowed: allowed.has(request.context.consumer), revoked: controller.signal };
    },
  };
  const host = createNodeHost({ storageRoot: root }), readClock = host.readClock.bind(host);
  host.readClock = async () => {
    const reading = await readClock(), call = calls.getStore();
    if (call?.waitClock) { call.waitClock = false; call.waiting.resolve(); await call.release.promise; }
    return reading;
  };
  const runtime = await createRuntime({ app: APP, host, config: { memory: { ...fixture.config.memory,
    taxonomy: { ...fixture.config.memory.taxonomy, kinds: { values: [{ id: "fact", label: "Fact" }, { id: "convention", label: "Convention" }], default: "convention" } },
  } }, memoryAuthority: authority });
  runtimes.push(runtime);
  const commit = host.storage.commit.bind(host.storage), writes: string[] = [];
  host.storage.commit = async request => { writes.push(request.kind); return commit(request); };
  const bound = (consumer: string) => runtime.bindMemory({ consumer, currentScene: "coding", purpose: "management" });
  return { runtime, root, revoke, calls, decided, bound, writes };
}
const input = (text: string) => ({ ...OWNER, text, origin: "person" });

describe("a revoke reaches the final Memory commit fence", () => {
  it.each(["formal", "candidate"] as const)("rejects a real Node %s write revoked during the final lifecycle clock wait", async kind => {
    const a = await ready(), call = waitingCall("alpha");
    const target = { ...input("must not persist"), meta: { kind: "fact" } };
    const writing = a.calls.run(call, () => kind === "formal" ? a.bound("alpha").memory.write(target)
      : a.bound("alpha").candidates.propose(target, { expectedVersion: 0, operationId: "revoked-candidate-target" }));
    const outcome = writing.then(value => ({ value }), error => ({ error }));
    await call.waiting.promise;
    a.revoke("alpha");
    call.release.resolve();
    expect(await outcome).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(a.writes).toEqual([]);
    const reopened = await ready({ root: a.root });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
  });

  it("keeps two callers and targets separate on the one write queue", async () => {
    const a = await ready(), alpha = waitingCall("alpha"), beta = waitingCall("beta");
    const first = a.calls.run(alpha, () => a.bound("alpha").memory.write({ ...input("alpha formal"), meta: { kind: "fact" } }))
      .then(value => ({ value }), error => ({ error }));
    await alpha.waiting.promise;
    // One record owner serializes its writes: the second caller waits behind the first, and alpha's revoke stops only alpha.
    const second = a.calls.run(beta, () => a.bound("beta").candidates.propose(input("beta candidate"), { operationId: "beta", expectedVersion: 0 }));
    a.revoke("alpha"); alpha.release.resolve();
    expect(await first).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    await beta.waiting.promise;
    beta.release.resolve();
    const candidate = await second;
    expect(a.decided.some(request => request.context.consumer === "beta" && (request.refs ?? []).some(ref => ref.id === candidate.ref.id))).toBe(true);
    expect(a.decided.some(request => request.context.consumer === "alpha" && (request.refs ?? []).some(ref => ref.kind === "memory"))).toBe(true);
    const reopened = await ready({ root: a.root });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ text: "beta candidate" });
  });

  it("commits a write allowed at its decision point when nothing is revoked", async () => {
    const a = await ready(), call = waitingCall("alpha");
    const writing = a.calls.run(call, () => a.bound("alpha").memory.write({ ...input("allowed at decision point"), meta: { kind: "fact" } }));
    await call.waiting.promise;
    call.release.resolve();
    const entry = await writing;
    expect(entry.text).toBe("allowed at decision point");
    expect(a.writes.filter(kind => kind.endsWith("~memories"))).toHaveLength(1);
    const reopened = await ready({ root: a.root });
    expect((await reopened.runtime.memory.list(OWNER)).map(row => row.text)).toEqual([entry.text]);
  });

  it("also checks the revoke signal for a store without persistence", async () => {
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    const revoked = new AbortController(); revoked.abort();
    const store = createMemoryStore({ newId: () => "no-store", binding: { ...fixture.binding, authority: {
      ...fixture.memoryAuthority, authorize: async () => ({ allowed: true, revoked: revoked.signal }),
    } } });
    await expect(store.write(input("no in-memory bypass"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });
});
