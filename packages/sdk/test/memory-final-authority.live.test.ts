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

type WaitingCall = { consumer: string; authorized: boolean; registryRead: boolean; waitClock: boolean; waiting: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> };
const waitingCall = (consumer: string): WaitingCall => ({ consumer, authorized: false, registryRead: false, waitClock: false, waiting: deferred(), release: deferred() });

async function ready(options: { root?: string; legacy?: boolean; current?: MemoryAuthority["assertCurrent"] } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-final-authority-"));
  if (!roots.includes(root)) roots.push(root);
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const allowed = new Set(["alpha", "beta", "test-person"]), calls = new AsyncLocalStorage<WaitingCall>();
  const blockedKinds = new Set<string>();
  const permitted = (request: MemoryAuthorizationRequest) => allowed.has(request.context.consumer)
    && ![request.target.kind, request.before?.kind].some(kind => kind !== undefined && blockedKinds.has(kind));
  const checked: (readonly MemoryAuthorizationRequest[])[] = [];
  const authority: MemoryAuthority = { ...fixture.memoryAuthority,
    authorize: async requests => {
      const call = calls.getStore();
      if (call?.registryRead) { call.registryRead = false; call.waitClock = true; }
      if (call) call.authorized = true;
      return requests.every(permitted);
    },
    ...(options.legacy ? {} : { assertCurrent: options.current ?? (requests => {
      expect(Object.isFrozen(requests)).toBe(true);
      expect(requests.every(request => Object.isFrozen(request.target) && Object.isFrozen(request.context))).toBe(true);
      checked.push(requests);
      if (!requests.every(permitted)) throw Object.assign(new Error("current category denied"), { code: "MEMORY_SCOPE_DENIED" });
    }) }),
  };
  const host = createNodeHost({ storageRoot: root }), readClock = host.readClock.bind(host), get = host.storage.get.bind(host.storage);
  host.storage.get = async request => {
    const row = await get(request), call = calls.getStore();
    // A candidate's initial readCreation precedes its first proposal authorization;
    // only arm the Registry preparation read after that earlier grant has passed.
    if (call?.authorized && (request.kind.endsWith("~memories") || request.kind.endsWith("~memory-candidates"))) call.registryRead = true;
    return row;
  };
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
  return { runtime, root, allowed, blockedKinds, calls, checked, bound, writes, fixture, authority };
}
const input = (text: string) => ({ ...OWNER, text, origin: "person" });

describe("same-request current authority at the final Memory boundary", () => {
  it.each(["formal", "candidate"] as const)("rejects a real Node %s write when its category closes during the final lifecycle clock wait", async kind => {
    const a = await ready(), call = waitingCall("alpha");
    const target = { ...input("must not persist"), meta: { kind: "fact" } };
    const writing = a.calls.run(call, () => kind === "formal" ? a.bound("alpha").memory.write(target)
      : a.bound("alpha").candidates.propose(target, { expectedVersion: 0, operationId: "revoked-candidate-target" }));
    const outcome = writing.then(value => ({ value }), error => ({ error }));
    await call.waiting.promise;
    a.blockedKinds.add("fact"); // convention remains allowed for the same caller.
    call.release.resolve();
    expect(await outcome).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(a.writes).toEqual([]);
    const reopened = await ready({ root: a.root });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
  });

  it("keeps two callers and targets separate when their final waits finish in reverse order", async () => {
    const a = await ready(), alpha = waitingCall("alpha"), beta = waitingCall("beta");
    const first = a.calls.run(alpha, () => a.bound("alpha").memory.write({ ...input("alpha formal"), meta: { kind: "fact" } }))
      .then(value => ({ value }), error => ({ error }));
    await alpha.waiting.promise;
    const second = a.calls.run(beta, () => a.bound("beta").candidates.propose(input("beta candidate"), { operationId: "beta", expectedVersion: 0 }));
    await beta.waiting.promise;
    beta.release.resolve();
    const candidate = await second;
    a.blockedKinds.add("fact"); alpha.release.resolve();
    expect(await first).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(a.checked.some(batch => batch[0]?.context.consumer === "beta" && batch[0].target.ref.id === candidate.ref.id)).toBe(true);
    expect(a.checked.some(batch => batch[0]?.context.consumer === "alpha" && batch[0].target.ref.kind === "memory")).toBe(true);
    const reopened = await ready({ root: a.root });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ text: "beta candidate" });
  });

  it.each([false, true])("preserves normal writes and the legacy authorizer decision point (legacy=%s)", async legacy => {
    const a = await ready({ legacy }), call = waitingCall("alpha");
    const writing = a.calls.run(call, () => a.bound("alpha").memory.write({ ...input("allowed at decision point"), meta: { kind: "fact" } }));
    await call.waiting.promise;
    if (legacy) a.blockedKinds.add("fact");
    call.release.resolve();
    const entry = await writing;
    expect(entry.text).toBe("allowed at decision point");
    expect(a.writes.filter(kind => kind.endsWith("~memories"))).toHaveLength(1);
    const reopened = await ready({ root: a.root });
    expect((await reopened.runtime.memory.list(OWNER)).map(row => row.text)).toEqual([entry.text]);
  });

  it("rejects a Promise returned by the synchronous authority before a target write", async () => {
    const a = await ready({ current: (() => Promise.resolve()) as unknown as NonNullable<MemoryAuthority["assertCurrent"]> });
    await expect(a.runtime.memory.write(input("invalid asynchronous fence"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(a.writes).toEqual([]);
  });

  it("also invokes the current authority for a store without persistence", async () => {
    const fixture = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read"]);
    const store = createMemoryStore({ newId: () => "no-store", binding: { ...fixture.binding, authority: {
      ...fixture.memoryAuthority, assertCurrent: () => { throw Object.assign(new Error("revoked"), { code: "MEMORY_SCOPE_DENIED" }); },
    } } });
    await expect(store.write(input("no in-memory bypass"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });
});
