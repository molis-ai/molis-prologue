import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type MemoryPromotionPolicy, type Runtime } from "../src/index.js";
import { exportMemories } from "../src/memory/core/export.js";
import { createNodeHost, openNodeRecoveryInspection } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "memory.decision-race", appVersion: "1.0.0" }, OWNER = { scope: "project" as const, owner: "repo" };
const OTHER = { scope: "project" as const, owner: "elsewhere" };
const POLICY = { policy: "app-rule", version: 1 }, OP = { operationId: "decide", expectedVersion: 1 };
const dirs: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };

async function ready(dir?: string, options: { decide?: MemoryPromotionPolicy["decide"]; authorize?: MemoryAuthority["authorize"] } = {}) {
  const root = dir ?? mkdtempSync(join(tmpdir(), "prologue-decision-race-")); if (!dirs.includes(root)) dirs.push(root);
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["write", "approve", "read"]);
  const host = createNodeHost({ storageRoot: root });
  const memoryAuthority: MemoryAuthority = { ...fixture.memoryAuthority, authorizeAdoption: async () => true,
    ...(options.authorize === undefined ? {} : { authorize: async (requests) => await options.authorize!(requests) && fixture.memoryAuthority.authorize(requests) }) };
  const runtime = await createRuntime({ app: APP, host, memoryAuthority,
    config: { memory: { ...fixture.config.memory, preset: "assisted", matrix: { default: { ...fixture.config.memory.matrix.default!, write: { approval: "person-or-policy" } } } } },
    memoryPromotion: { ...POLICY, decide: options.decide ?? (() => "promote") } });
  runtimes.push(runtime);
  return { root, host, runtime, fixture, memoryAuthority };
}
/** Hold the next formal (memories) commit until released. */
function holdFormalCommit(setup: Awaited<ReturnType<typeof ready>>) {
  const entered = deferred(), release = deferred(), commit = setup.host.storage.commit.bind(setup.host.storage);
  setup.host.storage.commit = async (request) => {
    if (request.kind.endsWith("~memories")) { entered.resolve(); await release.promise; }
    return commit(request);
  };
  return { entered: entered.promise, release: release.resolve };
}

describe("a winning discard seals an unfinished decision against a late commit (floor #4)", () => {
  it("create: Runtime A's late accept fails after Runtime B discards; no active entry exists", async () => {
    const a = await ready();
    const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const gate = holdFormalCommit(a);
    const accepting = a.runtime.memoryCandidates.accept(candidate.ref, OP).then((value) => ({ value }), (error: unknown) => ({ error }));
    await gate.entered;
    const b = await ready(a.root); await b.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await b.runtime.memoryCandidates.discard(candidate.ref, { operationId: "discard", expectedVersion: 1 })).toMatchObject({ state: "discarded" });
    gate.release();
    // The sealed create address refuses the late formal create.
    expect(await accepting).toMatchObject({ error: { code: "MEMORY_NOT_ACCEPTED" } });
    const c = await ready(a.root); await c.runtime.memory.hydrate([OWNER]); await c.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await c.runtime.memory.list(OWNER)).toEqual([]);
    expect((await c.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("discarded");
    await expect(c.runtime.memoryCandidates.accept(candidate.ref, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(await c.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("replace: Runtime A's late settleInto fails after Runtime B expires the candidate; the target keeps its text", async () => {
    const a = await ready();
    const target = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
    const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const gate = holdFormalCommit(a);
    const settling = a.runtime.memoryCandidates.settleInto(candidate.ref, { ref: target.ref, expectedVersion: 1, change: { text: "Use pnpm" } }, { by: "person" }, OP)
      .then((value) => ({ value }), (error: unknown) => ({ error }));
    await gate.entered;
    const b = await ready(a.root); await b.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await b.runtime.memoryCandidates.expire(candidate.ref, { operationId: "expire", expectedVersion: 1 })).toMatchObject({ state: "expired" });
    gate.release();
    expect(await settling).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
    const c = await ready(a.root); await c.runtime.memory.hydrate([OWNER]);
    expect(await c.runtime.memory.get(target.ref)).toMatchObject({ text: "Use npm", version: 2 });
  });

  it("resuming a reserved policy promotion re-runs the App policy before committing", async () => {
    const a = await ready();
    const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const commit = a.host.storage.commit.bind(a.host.storage);
    a.host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) throw new Error("crash before formal commit"); return commit(request); };
    await expect(a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toThrow("crash before formal commit");
    let decisions = 0;
    const b = await ready(a.root, { decide: () => { decisions += 1; return "hold"; } }); await b.runtime.memoryCandidates.hydrate([OWNER]);
    await expect(b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
    expect(decisions).toBe(1);
    await b.runtime.memory.hydrate([OWNER]);
    expect(await b.runtime.memory.list(OWNER)).toEqual([]);
  });
});

describe("authority and identity edges", () => {
  it("the App authority sees the exact operation and can refuse deletes while allowing edits", async () => {
    const { runtime } = await ready(undefined, { authorize: async (requests) => requests.every((request) => request.operation !== "delete") });
    const entry = await runtime.memory.write({ ...OWNER, text: "Keep me", origin: "person" });
    const edited = await runtime.memory.update(entry.ref, { text: "Keep me, edited" }, { operationId: "edit", expectedVersion: 1 });
    expect(edited.version).toBe(2);
    await expect(runtime.memory.remove(entry.ref, { operationId: "remove", expectedVersion: 2 })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("a purge naming the wrong scope/owner identity is not found, never already-absent", async () => {
    const { runtime } = await ready();
    const entry = await runtime.memory.write({ ...OWNER, text: "Mine", origin: "person" });
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Mine too", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const refused = { code: expect.stringMatching(/^(STORAGE_NOT_FOUND|MEMORY_SCOPE_DENIED)$/) };
    await expect(runtime.memory.purge(entry.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject(refused);
    await expect(runtime.memoryCandidates.purge(candidate.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject(refused);
    // A fresh owner that never saw the row: nothing at the named identity is not-found.
    const fresh = await ready((await ready()).root);
    await expect(fresh.runtime.memory.purge(entry.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
    expect((await runtime.memory.get(entry.ref))?.text).toBe("Mine");
    await runtime.memory.purge(entry.ref, { operationId: "right", expectedVersion: 1, identity: OWNER });
    // The retained cleared identity at the right address proves the earlier completion.
    await expect(runtime.memory.purge(entry.ref, { operationId: "right", expectedVersion: 1, identity: OWNER })).resolves.toBeUndefined();
  });
});

describe("old stored data reads into the current shape", () => {
  it("a legacy cancelled candidate and cancelCandidate formal rows read through list, recall, export and recovery inspection", async () => {
    const a = await ready();
    const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Old suggestion", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const entry = await a.runtime.memory.write({ ...OWNER, text: "Remember the release checklist", origin: "person" });
    await a.runtime.memory.update(entry.ref, { text: "Remember the release checklist always" }, { operationId: "edit", expectedVersion: 1 });
    const rewrite = async (kind: string, match: (value: Record<string, unknown>) => boolean, change: (value: Record<string, unknown>) => Record<string, unknown>) => {
      for (const record of (await a.runtime.store.list({ kind })).records) {
        const value = JSON.parse(new TextDecoder().decode(await a.runtime.store.readSecure({ kind, id: record.id }))) as Record<string, unknown>;
        if (!match(value)) continue;
        await a.runtime.store.commit({ kind, id: record.id, expectedVersion: record.version, metadata: record.metadata,
          secureBody: new TextEncoder().encode(JSON.stringify(change(value))) });
      }
    };
    await rewrite("memory-candidates", (value) => value.id === candidate.ref.id, (value) => ({ ...value, state: "cancelled", version: 2, settledAtMs: 1,
      resolution: { expectedVersion: 1, receipt: { outcome: "closed" } } }));
    await rewrite("memories", (value) => value.id === entry.ref.id, (value) => ({ ...value,
      lastOperation: { id: "old-cancel", kind: "cancelCandidate", expectedVersion: 1, input: "{}" } }));
    // An old empty-text create barrier: a version-1 tombstone whose last operation was the retired cancellation.
    const barrierKey = { kind: "memories", id: `owner.project-${OWNER.owner}.candidate.legacy.v1` };
    await a.runtime.store.commit({ ...barrierKey, expectedVersion: 0,
      metadata: { scope: `owner.project-${OWNER.owner}`, rowId: "candidate.legacy", version: 1, state: "active", shape: 1 },
      secureBody: new TextEncoder().encode(JSON.stringify({ id: "candidate.legacy", scope: OWNER.scope, owner: OWNER.owner, text: "", origin: "", tags: [],
        version: 1, tombstoned: true, meta: {}, createdAtMs: 1, updatedAtMs: 1,
        lastOperation: { id: "old-barrier", kind: "cancelCandidate", expectedVersion: 0, input: "{}" } })) });
    await a.runtime.shutdown(); runtimes.splice(runtimes.indexOf(a.runtime), 1);

    const b = await ready(a.root); await b.runtime.memory.hydrate([OWNER]); await b.runtime.memoryCandidates.hydrate([OWNER]);
    expect((await b.runtime.memoryCandidates.list(OWNER)).map((one) => one.state)).toEqual(["discarded"]);
    expect((await b.runtime.memory.list(OWNER)).map((one) => one.text)).toEqual(["Remember the release checklist always"]);
    expect((await b.runtime.memory.recall({ receiptId: "legacy", scopes: [OWNER], text: "release checklist" })).hits.map((hit) => hit.entry.ref.id)).toEqual([entry.ref.id]);
    expect((await exportMemories({ store: b.runtime.memory, scopes: [OWNER], ownerMapping: { [OWNER.owner]: OWNER.owner } })).entries).toHaveLength(1);
    await b.runtime.shutdown(); runtimes.splice(runtimes.indexOf(b.runtime), 1);

    const inspection = await openNodeRecoveryInspection({ storageRoot: a.root, app: APP, assertCurrent: () => {},
      memory: { policy: a.fixture.config.memory, context: a.fixture.binding.context, authority: a.memoryAuthority, scopes: [OWNER] } });
    try {
      expect(await inspection.inspectMemory({ ref: entry.ref, identity: OWNER })).toMatchObject({ state: "present", target: { ref: entry.ref, expectedVersion: 2 } });
      expect(await inspection.inspectMemory({ ref: candidate.ref, identity: OWNER })).toMatchObject({ state: "present" });
    } finally { await inspection.close(); }
  });
});

const CHARACTER = { scope: "character" as const, owner: "historic.hash.owner" };
const MANAGER = { consumer: "test-person", currentScene: "coding", purpose: "management" } as const;
/** Session-selected purges need an explicit purge-inspection grant; everything else is the shared fixture. */
async function sessionReady(root?: string, refuseFormalDelete = false) {
  const dir = root ?? mkdtempSync(join(tmpdir(), "prologue-decision-seal-")); if (!dirs.includes(dir)) dirs.push(dir);
  const fixture = memoryFixture(APP.appId, [CHARACTER], ["write", "approve", "read"]);
  const host = createNodeHost({ storageRoot: dir });
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: { ...fixture.memoryAuthority,
    authorizePurgeInspection: async () => true, assertPurgeInspectionCurrent: () => {},
    // An App may refuse deleting formal entries while still letting people discard suggestions.
    authorize: async (requests) => requests.every((request) => !refuseFormalDelete || request.operation !== "delete" || request.target.ref.kind !== "memory")
      && fixture.memoryAuthority.authorize(requests) } });
  runtimes.push(runtime);
  const session = await runtime.sessions.create();
  return { root: dir, host, runtime, session, view: runtime.bindMemory(MANAGER), bound: runtime.bindMemory({ ...MANAGER, sessionRef: session.ref }),
    selected: { kind: "session" as const, sessionRef: session.ref, operationId: "parent" } };
}
function crashFormalCommits(host: ReturnType<typeof createNodeHost>) {
  const commit = host.storage.commit.bind(host.storage);
  host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) throw new Error("crash"); return commit(request); };
  return () => { host.storage.commit = commit; };
}

describe("seal edges", () => {
  it.each([false, true])("a Session-selected purge removes a half-decided replace candidate whose target is outside the Session (App refuses formal deletes: %s)", async (refuse) => {
    const f = await sessionReady(undefined, refuse);
    const target = await f.runtime.memory.write({ ...CHARACTER, text: "Use npm", origin: "person" });
    const candidate = await f.bound.candidates.propose({ ...CHARACTER, text: "Use pnpm", origin: "person", meta: { sessionRef: f.session.ref } }, { expectedVersion: 0, operationId: "c" });
    const restore = crashFormalCommits(f.host);
    await expect(f.bound.candidates.settleInto(candidate.ref, { ref: target.ref, expectedVersion: 1, change: { text: "Use pnpm" } }, { by: "person" }, { operationId: "d", expectedVersion: 1 })).rejects.toThrow("crash");
    restore();
    const page = await f.view.previewPurge({ kind: "memory-candidate", selection: f.selected });
    expect(page).toMatchObject({ outcome: "completed", items: [{ ref: candidate.ref }] });
    const item = page.items[0]!;
    await f.view.candidates.purge(candidate.ref, { identity: item.identity, expectedVersion: item.expectedVersion, operationId: "child", selection: f.selected });
    expect(await f.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    // The seal keeps text and recency; only the domain version moves so the late update cannot land.
    expect(await f.runtime.memory.get(target.ref)).toMatchObject({ text: "Use npm", version: 2, updatedAtMs: target.updatedAtMs });
  });

  it("a crash between sealing and closing leaves the candidate pending, the create sealed and no Session phantom", async () => {
    const f = await sessionReady();
    const candidate = await f.bound.candidates.propose({ ...CHARACTER, text: "Use pnpm", origin: "person", meta: { sessionRef: f.session.ref } }, { expectedVersion: 0, operationId: "c" });
    const restoreFormal = crashFormalCommits(f.host);
    await expect(f.bound.candidates.accept(candidate.ref, { operationId: "d", expectedVersion: 1 })).rejects.toThrow("crash");
    restoreFormal();
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async (request) => { if (request.kind.endsWith("~memory-candidates")) throw new Error("crash2"); return commit(request); };
    await expect(f.runtime.memoryCandidates.discard(candidate.ref, { operationId: "x", expectedVersion: 1 })).rejects.toThrow("crash2");
    f.host.storage.commit = commit;
    const g = await sessionReady(f.root); await g.runtime.memory.hydrate([CHARACTER]); await g.runtime.memoryCandidates.hydrate([CHARACTER]);
    expect((await g.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    await expect(g.runtime.bindMemory({ ...MANAGER, sessionRef: f.session.ref }).candidates.accept(candidate.ref, { operationId: "d", expectedVersion: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(await g.runtime.memory.list(CHARACTER)).toEqual([]);
    expect((await g.view.previewPurge({ kind: "memory", selection: f.selected })).items).toEqual([]);
    expect(await g.runtime.memoryCandidates.discard(candidate.ref, { operationId: "x2", expectedVersion: 1 })).toMatchObject({ state: "discarded" });
  });

  it("a resumed promotion the re-run policy now holds releases its reservation; a person can still accept", async () => {
    const a = await ready();
    const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const restore = crashFormalCommits(a.host);
    await expect(a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toThrow("crash");
    restore();
    const b = await ready(a.root, { decide: () => "hold" }); await b.runtime.memoryCandidates.hydrate([OWNER]);
    await expect(b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
    expect(await b.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "pending", version: 2 });
    expect(await b.runtime.memoryCandidates.accept(candidate.ref, { operationId: "person", expectedVersion: 2 })).toMatchObject({ text: "Use pnpm", meta: { approvedBy: { by: "person" } } });
  });
});
