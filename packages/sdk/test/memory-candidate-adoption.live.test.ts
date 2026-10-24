import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPrologueError, createRuntime, type ExactRef, type MemoryAuthorizationRequest, type MemoryCallerContext,
  type MemoryMeta, type MemoryPolicyConfig, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "memory.candidate-adoption", appVersion: "1.0.0" };
const OWNER = { scope: "user" as const, owner: "alice" };
const CONTEXT = { consumer: "person", currentScene: "coding", purpose: "management" } as const;
const CLASSIFICATION = { scenes: ["coding"], lifecycle: "lasting" };
const META: MemoryMeta = { kind: "fact", classification: CLASSIFICATION };
const REF: ExactRef<"memory-candidate"> = { kind: "memory-candidate", id: "old-candidate", revision: 1 };
const STORED_ID = `owner.user-alice.${REF.id}.v1`;
const DECISION = { expectedVersion: 1, operationId: "person-adopts-old-candidate" };
type Mode = "accept" | "settleInto";
const roots: string[] = [], runtimes: Runtime[] = [];
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function policy(oldRead = true): MemoryPolicyConfig {
  return { version: 1, preset: "manual", taxonomy: { version: 1,
    scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
    kinds: { values: [{ id: "legacy", label: "Legacy" }, { id: "fact", label: "Fact" }], default: "fact" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
  }, matrix: { default: { actions: ["save", "propose", "accept", "promote", "read", "manage-read", "delete"],
    formation: [], read: { modes: ["explicit", "task"] }, write: { approval: "person-or-policy" } },
  rows: [{ id: "legacy-management", selector: { kinds: ["legacy"] }, actions: oldRead ? ["manage-read", "delete"] : ["delete"] }] } };
}

async function ready(options: { root?: string; oldRead?: boolean; owner?: string } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-candidate-adoption-"));
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root }), readClock = host.readClock.bind(host);
  const denied = new Set<"old" | "new">(), checked: (readonly MemoryAuthorizationRequest[])[] = [];
  const unexpectedPromotion = (): never => { throw new Error("An unclassified candidate must fail before App promotion callbacks."); };
  const gate = { armed: false, waiting: false, entered: deferred(), release: deferred() };
  const allowed = (requests: readonly MemoryAuthorizationRequest[]) => requests.every(request => request.appId === APP.appId
    && request.context.consumer === CONTEXT.consumer && request.context.currentScene === CONTEXT.currentScene
    && [request.target, ...(request.before === undefined ? [] : [request.before])].every(target => target.scope === OWNER.scope
      && target.owner === (options.owner ?? OWNER.owner) && target.namespace === undefined)
    && !(denied.has("old") && request.before?.kind === "legacy")
    && !(denied.has("new") && request.target.kind === "fact"));
  host.readClock = async () => {
    const reading = await readClock();
    if (gate.waiting) { gate.waiting = false; gate.entered.resolve(); await gate.release.promise; }
    return { ...reading, wallTimeMs: 1000 };
  };
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy(options.oldRead) },
    // Make promotion an assembled capability so its rejection cannot be a missing-plugin result.
    memoryPromotion: { policy: "automatic", version: 1, decide: unexpectedPromotion,
      undo: { prepare: async () => unexpectedPromotion(), record: async () => unexpectedPromotion() } }, memoryAuthority: {
    defaultContext: CONTEXT,
    authorize: async requests => {
      const grant = allowed(requests);
      if (grant && gate.armed && requests.some(r => r.action === "accept" && r.target.ref.kind === "memory")
        && requests.some(r => r.action === "accept" && r.target.ref.kind === "memory-candidate")) {
        gate.armed = false; gate.waiting = true;
      }
      return grant;
    },
    assertCurrent: requests => {
      checked.push(requests);
      if (!allowed(requests)) throw createPrologueError("MEMORY_SCOPE_DENIED", "The current grant is closed.");
    },
    authorizeManagement: async request => ({ allowed: request.scope === OWNER.scope && request.owner === (options.owner ?? OWNER.owner) }),
  } });
  runtimes.push(runtime);
  const writes: string[] = [], commit = host.storage.commit.bind(host.storage);
  host.storage.commit = async request => { writes.push(request.kind); return commit(request); };
  return { root, runtime, host, writes, denied, checked, gate };
}
type Setup = Awaited<ReturnType<typeof ready>>;

// Seed only through the public Store, then let the production adoption gate own the shape change.
async function seedAdopted(setup: Setup, meta: MemoryMeta = { kind: "legacy" }, owner = OWNER.owner) {
  const id = `owner.user-${owner}.${REF.id}.v1`;
  await setup.runtime.store.commit({ kind: "memory-candidates", id, expectedVersion: 0,
    metadata: { scope: `owner.user-${owner}`, rowId: REF.id, version: 1, state: "active", shape: 1 },
    secureBody: new TextEncoder().encode(JSON.stringify({ id: REF.id, ...OWNER, owner,
      text: "Original candidate text", origin: "legacy conversation", tags: [], meta, state: "pending", createdAtMs: 100 })) });
  expect(await setup.runtime.bindMemory(CONTEXT).adoptStorage({ ...OWNER, owner, kind: "memory-candidate", classify: () => undefined }))
    .toMatchObject({ outcome: "completed", items: [{ outcome: "adopted" }] });
}
async function adopted(meta?: MemoryMeta) {
  const first = await ready(); await seedAdopted(first, meta); await first.runtime.shutdown();
  const reopened = await ready({ root: first.root });
  await reopened.runtime.memoryCandidates.hydrate([OWNER]);
  return reopened;
}
async function stored(runtime: Runtime, id = STORED_ID) {
  const row = await runtime.store.get({ kind: "memory-candidates", id });
  const value = JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: "memory-candidates", id }))) as Record<string, unknown>;
  return { row, value };
}
async function decision(setup: Setup, mode: Mode, meta: MemoryMeta = META, context: MemoryCallerContext = CONTEXT) {
  const target = mode === "settleInto" ? await setup.runtime.memory.write({ ...OWNER, text: "Existing formal text", origin: "person", meta: META }) : undefined;
  setup.writes.length = 0;
  const decide = (on = setup.runtime, nextMeta = meta) => {
    const candidates = on.bindMemory(context).candidates;
    return mode === "accept" ? candidates.accept(REF, DECISION, { text: "Person-approved text", meta: nextMeta })
      : candidates.settleInto(REF, { ref: target!.ref, expectedVersion: target!.version,
        change: { text: "Person-approved text", meta: nextMeta } }, { by: "person" }, DECISION);
  };
  return { target, decide };
}

describe("person adoption of a canonical candidate without classification", () => {
  it.each(["accept", "settleInto"] as const)("%s preserves the old identity and replays only the original result after restart", async mode => {
    const setup = await adopted(), { decide } = await decision(setup, mode);
    const entry = await decide();
    expect(entry).toMatchObject({ text: "Person-approved text", meta: { ...META, approvedBy: { by: "person" } } });
    expect(entry.meta.source).toBeUndefined(); expect(entry.meta.basis).toBeUndefined();
    expect(await setup.runtime.memoryCandidates.get(REF)).toMatchObject({ state: "accepted", version: 2, entry: entry.ref, meta: { kind: "legacy" } });
    expect((await setup.runtime.memoryCandidates.get(REF))?.sources).toBeUndefined();
    const requests = setup.checked.flat().filter(r => r.action === "accept" && r.target.ref.kind === "memory-candidate");
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every(r => r.before !== undefined && r.before.ref.id === REF.id && r.before.kind === "legacy" && r.before.classification === undefined
      && r.before.owner === OWNER.owner && r.target.kind === "fact")).toBe(true);
    expect(setup.writes.filter(kind => kind.endsWith("~memories"))).toHaveLength(1);
    await setup.runtime.shutdown();
    const reopened = await ready({ root: setup.root }); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await decide(reopened.runtime)).toEqual(entry); expect(reopened.writes).toEqual([]);
    await expect(decide(reopened.runtime, { ...META, source: "different-decision" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await reopened.runtime.memory.update(entry.ref, { text: "Later version" }, { expectedVersion: entry.version, operationId: "later-edit" });
    reopened.writes.length = 0;
    await expect(decide(reopened.runtime)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(reopened.writes).toEqual([]); expect((await reopened.runtime.memory.get(entry.ref))?.text).toBe("Later version");
  });

  it.each(["accept", "settleInto"] as const)("%s recovers a formal commit whose candidate association was never committed", async mode => {
    const setup = await adopted(), { decide } = await decision(setup, mode);
    const commit = setup.host.storage.commit.bind(setup.host.storage); let candidateWrites = 0;
    setup.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && ++candidateWrites === 2) throw new Error("candidate finish unavailable");
      return commit(request);
    };
    await expect(decide()).rejects.toThrow("candidate finish unavailable");
    expect((await stored(setup.runtime)).value).toMatchObject({ state: "pending", version: 1, decision: { operationId: DECISION.operationId } });
    const originals = await setup.runtime.memory.list(OWNER);
    expect(originals).toHaveLength(1); expect(originals[0]?.text).toBe("Person-approved text");
    await setup.runtime.shutdown();
    const reopened = await ready({ root: setup.root }); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    await expect(decide(reopened.runtime, { ...META, source: "changed" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(await decide(reopened.runtime)).toEqual(originals[0]);
    expect(reopened.writes.filter(kind => kind.endsWith("~memories"))).toEqual([]);
    expect((await stored(reopened.runtime)).value).toMatchObject({ state: "accepted", version: 2, entryId: originals[0]!.ref.id });
  });

  it.each([
    { label: "missing classification", meta: { kind: "fact" } },
    { label: "missing kind", meta: { classification: CLASSIFICATION } },
    { label: "unknown kind", meta: { ...META, kind: "unknown" } },
    { label: "unknown scene", meta: { ...META, classification: { scenes: ["unknown"], lifecycle: "lasting" } } },
  ])("rejects $label in the new destination without supplying defaults", async ({ meta }) => {
    const setup = await adopted(), before = await stored(setup.runtime), { decide } = await decision(setup, "accept", meta);
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(setup.writes).toEqual([]); expect(await stored(setup.runtime)).toEqual(before);
    expect(await setup.runtime.memory.list(OWNER)).toEqual([]);
  });

  it.each(["task", "promote", "policy-settlement", "old-read-denied", "classified-old", "invalid-old"] as const)("does not widen %s into this exception", async deniedCase => {
    const setup = await adopted(deniedCase === "classified-old" ? { kind: "legacy", classification: CLASSIFICATION }
      : deniedCase === "invalid-old" ? { kind: "legacy", classification: { scenes: ["unknown"], lifecycle: "lasting" } } : undefined);
    const active = deniedCase === "old-read-denied" ? await ready({ root: setup.root, oldRead: false }) : setup;
    await active.runtime.memoryCandidates.hydrate([OWNER]);
    const before = await stored(active.runtime), candidates = active.runtime.memoryCandidates;
    const target = deniedCase === "policy-settlement" ? await active.runtime.memory.write({ ...OWNER, text: "Existing", origin: "person", meta: META }) : undefined;
    active.writes.length = 0;
    const operation = deniedCase === "task" ? active.runtime.bindMemory({ ...CONTEXT, purpose: "task" }).candidates.accept(REF, DECISION, { meta: META })
      : deniedCase === "promote" ? candidates.promote(REF, { policy: "automatic", version: 1 }, DECISION, { meta: META })
        : deniedCase === "policy-settlement" ? candidates.settleInto(REF, { ref: target!.ref, expectedVersion: target!.version, change: { text: "Rejected", meta: META } }, { by: "policy", policy: "automatic", version: 1 }, DECISION)
          : candidates.accept(REF, DECISION, { meta: META });
    await expect(operation).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(active.writes).toEqual([]); expect(await stored(active.runtime)).toEqual(before);
    expect((await active.runtime.memory.list(OWNER)).map(entry => entry.text)).toEqual(target ? ["Existing"] : []);
  });

  it("requires a current owner grant for the adopted candidate", async () => {
    const owner = "other-owner", first = await ready({ owner });
    await seedAdopted(first, { kind: "legacy" }, owner); await first.runtime.shutdown();
    const setup = await ready({ root: first.root }); await setup.runtime.memoryCandidates.hydrate([{ ...OWNER, owner }]);
    const id = `owner.user-${owner}.${REF.id}.v1`, before = await stored(setup.runtime, id);
    await expect(setup.runtime.memoryCandidates.accept(REF, DECISION, { meta: META })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(setup.writes).toEqual([]); expect(await stored(setup.runtime, id)).toEqual(before);
    expect(await setup.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("does not use the candidate exception to replace an unclassified formal entry", async () => {
    const setup = await adopted(), id = "owner.user-alice.old-formal.v1";
    await setup.runtime.store.commit({ kind: "memories", id, expectedVersion: 0,
      metadata: { scope: "owner.user-alice", rowId: "old-formal", version: 1, state: "active", shape: 2 },
      secureBody: new TextEncoder().encode(JSON.stringify({ id: "old-formal", ...OWNER, text: "Old formal body", origin: "person",
        tags: [], version: 1, tombstoned: false, meta: { kind: "legacy" }, createdAtMs: 100, updatedAtMs: 100 })) });
    expect(await setup.runtime.bindMemory(CONTEXT).adoptStorage({ ...OWNER, kind: "memory", classify: () => undefined }))
      .toMatchObject({ outcome: "completed" });
    await setup.runtime.shutdown();
    const reopened = await ready({ root: setup.root }); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const before = await stored(reopened.runtime), formalBefore = await reopened.runtime.store.get({ kind: "memories", id });
    await expect(reopened.runtime.memoryCandidates.settleInto(REF, { ref: { kind: "memory", id: "old-formal", revision: 1 },
      expectedVersion: 1, change: { text: "Rejected replacement", meta: META } }, { by: "person" }, DECISION))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(reopened.writes).toEqual([]); expect(await stored(reopened.runtime)).toEqual(before);
    expect(await reopened.runtime.store.get({ kind: "memories", id })).toEqual(formalBefore);
    expect((await reopened.runtime.memory.list(OWNER)).map(entry => entry.text)).toEqual(["Old formal body"]);
  });

  it.each(["accept", "settleInto"] as const)("%s rejects either identity revoked during the final joint authorization wait", async mode => {
    for (const side of ["old", "new"] as const) {
      const setup = await adopted(), { target, decide } = await decision(setup, mode);
      setup.gate.armed = true;
      const pending = decide().then(value => ({ value }), error => ({ error }));
      await setup.gate.entered.promise; setup.denied.add(side); setup.gate.release.resolve();
      expect(await pending).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(setup.writes.filter(kind => kind.endsWith("~memories"))).toEqual([]);
      expect((await stored(setup.runtime)).value).toMatchObject({ state: "pending", version: 1 });
      await setup.runtime.shutdown();
      const reopened = await ready({ root: setup.root }); reopened.denied.add(side);
      await reopened.runtime.memoryCandidates.hydrate([OWNER]);
      await expect(decide(reopened.runtime)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(reopened.writes).toEqual([]); reopened.denied.clear();
      expect((await reopened.runtime.memory.list(OWNER)).map(entry => [entry.text, entry.version])).toEqual(target ? [[target.text, target.version]] : []);
    }
  });

  it.each((["accept", "settleInto"] as const).flatMap(mode =>
    (["removed", "replaced", "wrong-context", "archived", "preserved"] as const).map(state => ({ mode, state }))))("$mode keeps the canonical Session binding: $state", async ({ mode, state }) => {
    const first = await ready(), session = await first.runtime.sessions.create(), other = await first.runtime.sessions.create();
    await seedAdopted(first, { kind: "legacy", sessionRef: session.ref });
    if (state === "archived") await session.archive();
    await first.runtime.shutdown();
    const setup = await ready({ root: first.root }); await setup.runtime.memoryCandidates.hydrate([OWNER]);
    const before = await stored(setup.runtime);
    const meta = { ...META, ...(state === "removed" ? {} : { sessionRef: state === "replaced" ? other.ref : session.ref }) };
    const context = { ...CONTEXT, sessionRef: state === "wrong-context" || state === "replaced" ? other.ref : session.ref };
    const { target, decide } = await decision(setup, mode, meta, context);
    if (state === "preserved") expect((await decide()).meta.sessionRef).toEqual(session.ref);
    else {
      await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(setup.writes).toEqual([]); expect(await stored(setup.runtime)).toEqual(before);
      expect((await setup.runtime.memory.list(OWNER)).map(entry => [entry.text, entry.version])).toEqual(target ? [[target.text, target.version]] : []);
    }
  });
});
