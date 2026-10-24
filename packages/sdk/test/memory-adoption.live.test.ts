import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, type MemoryAdoptionRecord, type MemoryAuthority, type MemoryClassification, type MemoryPolicyConfig, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.adoption-test", appVersion: "0.1.0" };
const scope = { scope: "user", owner: "alice" } as const;
const context = { consumer: "maintainer", currentScene: "legacy", purpose: "management" } as const;
const classification: MemoryClassification = { scenes: ["legacy"], lifecycle: "lasting" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function policy(): MemoryPolicyConfig {
  return { version: 1, preset: "off", taxonomy: { version: 1,
    scenes: { values: [{ id: "legacy", label: "Unclassified legacy" }] },
    kinds: { values: [{ id: "convention", label: "Convention" }] },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }, { id: "expires", label: "Expires", retention: "expiry" }] },
  }, matrix: { default: { actions: ["manage-read", "delete"], formation: [] } } };
}
async function ready(options: { root?: string; authority?: Partial<MemoryAuthority> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-adoption-"));
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const authority: MemoryAuthority = {
    defaultContext: context,
    authorize: async (requests) => requests.every((r) => r.appId === APP.appId && r.context.consumer === context.consumer
      && r.context.purpose === "management" && r.target.scope === scope.scope && r.target.owner === scope.owner && r.action === "manage-read"),
    authorizeManagement: async (r) => ({ allowed: r.appId === APP.appId && r.context.consumer === context.consumer
      && r.context.purpose === "management" && r.scope === scope.scope && r.owner === scope.owner }),
    authorizeAdoption: async (r) => r.appId === APP.appId && r.context.consumer === context.consumer
      && r.scopes.every((s) => s.scope === scope.scope && s.owner === scope.owner),
    ...options.authority,
  };
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy() }, memoryAuthority: authority });
  runtimes.push(runtime);
  return { root, host, runtime, maintenance: runtime.bindMemory(context) };
}
type Kind = "memory" | "memory-candidate";
const registryKind = (kind: Kind) => kind === "memory" ? "memories" : "memory-candidates";
function formal(id: string, patch: Record<string, unknown> = {}) {
  return { id, ...scope, text: "Original person statement", origin: "person-message", tags: ["retained"], version: 4,
    tombstoned: false, meta: { kind: "convention", source: "said", basis: "explicit", evidence: [{ kind: "quote", text: "Original person statement" }] },
    createdAtMs: 100, updatedAtMs: 200, ...patch };
}
function candidate(id: string, patch: Record<string, unknown> = {}) {
  return { id, ...scope, text: "Candidate statement", origin: "old-extractor", tags: ["retained"],
    meta: { kind: "convention", source: "extraction", basis: "explicit", evidence: [{ kind: "quote", text: "Candidate statement" }] },
    state: "pending", createdAtMs: 100, ...patch };
}
async function seed(runtime: Runtime, kind: Kind, shape: number, value: ReturnType<typeof formal> | ReturnType<typeof candidate>) {
  const owner = `${value.scope}-${encodeURIComponent(value.owner).replaceAll("%", "_")}`;
  const id = `owner.${owner}.${value.id}.v1`;
  await runtime.store.commit({ kind: registryKind(kind), id, expectedVersion: 0,
    metadata: { scope: `owner.${owner}`, rowId: value.id, version: 1, state: "active", shape },
    secureBody: new TextEncoder().encode(JSON.stringify(value)) });
  return id;
}
async function stored(runtime: Runtime, kind: Kind, id: string) {
  const row = await runtime.store.get({ kind: registryKind(kind), id });
  return { row, value: JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: registryKind(kind), id }))) as Record<string, unknown> };
}
const request = (kind: Kind, extra = {}) => ({ ...scope, kind, classify: () => classification, ...extra });
function barrier() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>((resolve) => { enter = resolve; });
  const held = new Promise<void>((resolve) => { release = resolve; });
  return { entered, enter, held, release };
}

describe("explicit offline memory adoption on real Node storage", () => {
  it.each([3, 4, 5].flatMap(shape => (["missing", "purged"] as const).map(state => ({ shape, state })) ))(
    "keeps shape $shape pending reservations unresolved after Session is $state", async ({ shape, state }) => {
    const { runtime, maintenance } = await ready({ authority: { authorize: async () => true } });
    const session = await runtime.sessions.create();
    const sessionRef = state === "missing" ? { ...session.ref, id: "missing-reservation" } : session.ref;
    if (state === "purged") await session.purge(await session.previewPurge());
    const value = candidate("reserved-current", { version: 1, meta: { kind: "convention", sessionRef }, decision: {
      input: JSON.stringify({ state: "accepted", text: "Original reserved body", meta: { kind: "convention", sessionRef } }),
      operationId: "accept-original", expectedVersion: 1,
    } });
    const id = await seed(runtime, "memory-candidate", shape, value), before = await stored(runtime, "memory-candidate", id);
    const page = await maintenance.previewAdoptionCleanup({ ...scope, kind: "memory-candidate" });
    expect(page).toEqual({ outcome: "partial", exhausted: true, items: [], issues: [{ code: "STORAGE_RECONCILE_REQUIRED" }] });
    await expect(maintenance.candidates.purge({ kind: "memory-candidate", id: value.id, revision: 1 }, {
      identity: scope, expectedVersion: 1, operationId: "must-not-clear-reservation",
    })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(await stored(runtime, "memory-candidate", id)).toEqual(before);
  });
  it("freezes cleanup input before authority waits and drops identities on final cancellation", async () => {
    const gate = barrier(), abort = new AbortController(); let scopeChecks = 0, cancel = false;
    const { runtime, maintenance } = await ready({ authority: {
      authorize: async () => true,
      authorizeManagement: async () => {
        if (++scopeChecks === 1) { gate.enter(); await gate.held; }
        if (cancel && scopeChecks === 3) abort.abort();
        return { allowed: true };
      },
    } });
    const id = await seed(runtime, "memory", 1, formal("snapshot", { meta: { kind: "convention", sessionRef: { kind: "session", id: "missing-snapshot", revision: 1 } } }));
    const before = await stored(runtime, "memory", id);
    const input = { ...scope, owner: "alice", kind: "memory" as const, signal: abort.signal };
    const pending = maintenance.previewAdoptionCleanup(input);
    await gate.entered; input.owner = "bob"; gate.release();
    expect((await pending).items[0]!.identity).toEqual(scope);
    scopeChecks = 0; cancel = true;
    expect(await maintenance.previewAdoptionCleanup({ ...scope, kind: "memory", signal: abort.signal }))
      .toEqual({ outcome: "cancelled", items: [], issues: [], exhausted: false });
    expect(await stored(runtime, "memory", id)).toEqual(before);
  });
  it("pages through only ended Sessions and never exposes active, archived or unbound bodies", async () => {
    const { runtime, maintenance } = await ready({ authority: { authorize: async () => true } });
    const active = await runtime.sessions.create(), archived = await runtime.sessions.create(), purged = await runtime.sessions.create();
    await archived.archive(); await purged.purge(await purged.previewPurge());
    const refs = [active.ref, archived.ref, purged.ref, { ...active.ref, id: "missing-page" }, undefined];
    for (const [index, sessionRef] of refs.entries()) await seed(runtime, "memory", 1, formal(`page-${index}`, {
      meta: { kind: "convention", ...(sessionRef === undefined ? {} : { sessionRef }) },
    }));
    const found: string[] = []; let cursor: string | undefined, pages = 0;
    do {
      const page = await maintenance.previewAdoptionCleanup({ ...scope, kind: "memory", limit: 1, ...(cursor === undefined ? {} : { cursor }) });
      expect(page.outcome).toBe("completed");
      expect(page.items.length).toBeLessThanOrEqual(1);
      found.push(...page.items.map(item => item.ref.id)); cursor = page.cursor; pages++;
      if (cursor !== undefined) await expect(maintenance.adoptStorage(request("memory", { cursor }))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    } while (cursor !== undefined);
    expect(found.sort()).toEqual(["page-2", "page-3"]); expect(pages).toBeGreaterThanOrEqual(5);
    expect((await runtime.store.list({ kind: "memories" })).records).toHaveLength(5);
  });

  it.each(["memory", "memory-candidate"] as const)("keeps unresolved or malformed %s rows as body-free issues", async kind => {
    const { runtime, maintenance } = await ready({ authority: { authorize: async () => true } });
    const sessionRef = { kind: "session", id: "missing-issues", revision: 1 };
    const make = kind === "memory" ? formal : candidate;
    const values = [make("valid", { meta: { kind: "convention", sessionRef } }),
      make("unknown-shape", { meta: { kind: "convention", sessionRef } }),
      make("unknown-field", { extraPrivateBody: "NEVER_RETURN", meta: { kind: "convention", sessionRef } }),
      kind === "memory" ? formal("unresolved", { tombstoned: true, paused: { reason: "old", atMs: 150 }, meta: { kind: "convention", sessionRef } })
        : candidate("unresolved", { decision: { input: "PRIVATE_DECISION" }, meta: { kind: "convention", sessionRef } })];
    for (const [index, value] of values.entries()) await seed(runtime, kind, index === 1 ? 99 : 1, value);
    if (kind === "memory") await seed(runtime, kind, 1, formal("no-identity", { tombstoned: true, meta: undefined }));
    const page = await maintenance.previewAdoptionCleanup({ ...scope, kind });
    expect(page.outcome).toBe("partial"); expect(page.items.map(item => item.ref.id)).toEqual(["valid"]);
    expect(page.issues).toEqual(expect.arrayContaining([{ code: "REGISTRY_SHAPE_AHEAD" }, { code: "MEMORY_NOT_ACCEPTED" }, { code: "STORAGE_RECONCILE_REQUIRED" }]));
    expect(page.issues.every(issue => Object.keys(issue).join() === "code")).toBe(true);
    expect(JSON.stringify(page)).not.toMatch(/PRIVATE|NEVER_RETURN|Original person statement|Candidate statement|evidence|origin|decision|namespace/);
  });

  it.each(["scope", "owner", "task", "delete", "revoked-scope", "revoked-delete", "cancelled", "cancelled-late"] as const)(
    "fails closed for %s without changing any stored row", async failure => {
    let managementCalls = 0, deleteCalls = 0, armed = false;
    const abort = new AbortController();
    const { runtime, maintenance, host } = await ready({ authority: {
      authorizeManagement: async request => ({ allowed: failure !== "scope" && request.owner === scope.owner
        && !(failure === "revoked-scope" && ++managementCalls > 1) }),
      authorize: async () => {
        deleteCalls++;
        if (armed && failure === "cancelled-late") abort.abort();
        return failure !== "delete" && !(failure === "revoked-delete" && deleteCalls > 1);
      },
    } });
    const id = await seed(runtime, "memory", 1, formal("protected", { meta: { kind: "convention", sessionRef: { kind: "session", id: "missing-protected", revision: 1 } } }));
    const before = await stored(runtime, "memory", id);
    let reads = 0, writes = 0;
    const read = host.storage.readSecure.bind(host.storage), commit = host.storage.commit.bind(host.storage);
    host.storage.readSecure = async input => { reads++; return read(input); };
    host.storage.commit = async input => { writes++; return commit(input); };
    if (failure === "cancelled") abort.abort(); armed = true;
    const view = failure === "task" ? runtime.bindMemory({ ...context, purpose: "task" }) : maintenance;
    const result = view.previewAdoptionCleanup({ ...scope, owner: failure === "owner" ? "bob" : scope.owner, kind: "memory", signal: abort.signal });
    if (failure.startsWith("cancelled")) expect(await result).toEqual({ outcome: "cancelled", items: [], issues: [], exhausted: false });
    else await expect(result).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    if (["scope", "owner", "task", "cancelled"].includes(failure)) expect(reads).toBe(0);
    expect(writes).toBe(0); expect(await stored(runtime, "memory", id)).toEqual(before);
  });

  it.each(["read-failed", "metadata-invalid"] as const)("never treats Session %s as missing", async failure => {
    const { runtime, maintenance, host } = await ready({ authority: { authorize: async () => true } });
    const session = await runtime.sessions.create();
    const id = await seed(runtime, "memory", 1, formal("read-fault", { meta: { kind: "convention", sessionRef: session.ref } }));
    const before = await stored(runtime, "memory", id);
    if (failure === "metadata-invalid") {
      const held = await runtime.store.get({ kind: "sessions", id: session.ref.id });
      await runtime.store.commit({ kind: "sessions", id: session.ref.id, expectedVersion: held!.version, metadata: { state: "not-a-state" } });
    } else {
      const get = host.storage.get.bind(host.storage);
      host.storage.get = async input => { if (input.kind.endsWith("~sessions")) throw new Error("session read failed"); return get(input); };
    }
    if (failure === "metadata-invalid") await expect(maintenance.previewAdoptionCleanup({ ...scope, kind: "memory" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    else await expect(maintenance.previewAdoptionCleanup({ ...scope, kind: "memory" })).rejects.toThrow("session read failed");
    expect(await stored(runtime, "memory", id)).toEqual(before);
  });

  it.each(["version", "session", "session-proof", "authority-fence", "scope-after-read"] as const)(
    "rejects %s changes after the first observation", async change => {
    let deletes = 0, scopeCalls = 0, current = true, duringFinalGrant: (() => Promise<void>) | undefined;
    const { runtime, maintenance, host } = await ready({ authority: {
      authorize: async () => { if (++deletes === 2) await duringFinalGrant?.(); return true; },
      authorizeManagement: async () => ({ allowed: !(change === "scope-after-read" && ++scopeCalls === 3) }),
      assertCurrent: () => { if (!current) throw createPrologueError("MEMORY_SCOPE_DENIED", "Current authority revoked."); },
    } });
    const ended = await runtime.sessions.create(); await ended.purge(await ended.previewPurge());
    const sessionRef = change === "session-proof" ? ended.ref : { ...ended.ref, id: "missing-race" };
    const id = await seed(runtime, "memory", 1, formal("raced", { meta: { kind: "convention", sessionRef } }));
    const before = await stored(runtime, "memory", id);
    duringFinalGrant = async () => {
      if (change === "version") await runtime.store.commit({ kind: "memories", id, expectedVersion: before.row!.version,
        metadata: before.row!.metadata, secureBody: new TextEncoder().encode(JSON.stringify({ ...before.value, version: 5 })) });
      if (change === "session") await runtime.store.commit({ kind: "sessions", id: sessionRef.id, expectedVersion: 0, metadata: { state: "active" } });
      if (change === "session-proof") await expect(ended.archive()).rejects.toBeDefined();
      if (change === "authority-fence") {
        const get = host.storage.get.bind(host.storage);
        host.storage.get = async input => { const value = await get(input); if (input.kind.endsWith("~sessions")) current = false; return value; };
      }
    };
    await expect(maintenance.previewAdoptionCleanup({ ...scope, kind: "memory" })).rejects.toMatchObject({
      code: change === "version" || change === "session" ? "STORAGE_CONFLICT" : "MEMORY_SCOPE_DENIED",
    });
    const after = await stored(runtime, "memory", id);
    expect(after.value).toEqual(change === "version" ? { ...before.value, version: 5 } : before.value);
    expect(after.row!.tombstoned).toBe(false);
  });
  it.each(["missing", "purged"] as const)("previews unregistered legacy cleanup without body when Session is %s", async state => {
    const first = await ready({ authority: { authorize: async requests => requests.every(r => r.target.owner === scope.owner && ["manage-read", "delete"].includes(r.action)) } });
    const session = await first.runtime.sessions.create();
    const sessionRef = state === "missing" ? { ...session.ref, id: "missing-unregistered" } : session.ref;
    if (state === "purged") await session.purge(await session.previewPurge());
    for (const kind of ["memory", "memory-candidate"] as const) {
      const value = kind === "memory" ? formal("unregistered", { tombstoned: true, meta: { kind: "convention", sessionRef } })
        : candidate("unregistered", { meta: { kind: "convention", sessionRef } });
      const id = await seed(first.runtime, kind, 1, value), before = await stored(first.runtime, kind, id);
      await expect(first.maintenance.adoptStorage(request(kind))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const page = await first.maintenance.previewAdoptionCleanup({ ...scope, kind });
      expect(page).toEqual({ outcome: "completed", exhausted: true, issues: [], items: [{
        ref: { kind, id: value.id, revision: 1 }, expectedVersion: kind === "memory" ? 4 : 1,
        identity: scope, sessionRef, state: kind === "memory" ? "tombstoned" : "pending", reason: `session-${state}`,
      }] });
      expect(await stored(first.runtime, kind, id)).toEqual(before);
      const item = page.items[0]!;
      if (item.ref.kind === "memory") await first.runtime.memory.purge(item.ref, { expectedVersion: item.expectedVersion, identity: item.identity, operationId: "fixed-preview" });
      else await first.runtime.memoryCandidates.purge(item.ref, { expectedVersion: item.expectedVersion, identity: item.identity, operationId: "fixed-preview" });
      await expect(first.runtime.store.readSecure({ kind: registryKind(kind), id })).rejects.toBeDefined();
    }
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root });
    let cursor: string | undefined;
    do {
      const page = await reopened.maintenance.verifyAdoption({ scopes: [scope], ...(cursor === undefined ? {} : { cursor }) });
      expect(page.outcome).toBe("complete"); cursor = page.cursor;
    } while (cursor !== undefined);
  });
  it.each([1, 2].flatMap(shape => ["missing", "purged"].flatMap(sessionState => (["memory", "memory-candidate"] as const).map(kind => ({ shape, sessionState, kind })))))(
    "explicitly clears legacy shape $shape $kind terminal bodies after their Session is $sessionState", async ({ shape, sessionState, kind }) => {
    const first = await ready({ authority: { authorize: async requests => requests.every(r => r.target.scope === scope.scope
      && r.target.owner === scope.owner && ["manage-read", "delete"].includes(r.action)) } });
    const session = await first.runtime.sessions.create();
    const sessionRef = sessionState === "missing" ? { ...session.ref, id: "missing-legacy-session" } : session.ref;
    if (sessionState === "purged") await session.purge(await session.previewPurge());
    const old = kind === "memory" ? formal("ended-formal", { tombstoned: true, meta: { kind: "convention", sessionRef } })
      : candidate("ended-candidate", { version: 1, state: "accepted", settledAtMs: 200, entryId: "old-formal",
        meta: { kind: "convention", sessionRef }, decision: { input: "retained old decision body" } });
    const id = await seed(first.runtime, kind, shape, old);
    await expect(first.maintenance.adoptStorage(request(kind))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const options = { expectedVersion: kind === "memory" ? 4 : 1, operationId: "delete-ended", identity: scope };
    if (kind === "memory") await first.runtime.memory.purge({ kind, id: old.id, revision: 1 }, options);
    else await first.runtime.memoryCandidates.purge({ kind, id: old.id, revision: 1 }, options);
    expect((await first.runtime.store.get({ kind: registryKind(kind), id }))?.tombstoned).toBe(true);
    await expect(first.runtime.store.readSecure({ kind: registryKind(kind), id })).rejects.toBeDefined();
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root });
    let cursor: string | undefined;
    do {
      const verification = await reopened.maintenance.verifyAdoption({ scopes: [scope], ...(cursor === undefined ? {} : { cursor }) });
      expect(verification.outcome).toBe("complete"); cursor = verification.cursor;
    } while (cursor !== undefined);
  });

  it.each((["memory", "memory-candidate"] as const).flatMap(kind =>
    ["version", "owner", "denied", "revoked", "cancelled", "unresolved", "malformed"].map(reason => ({ kind, reason }))))(
    "rejects $reason legacy $kind deletion with zero writes", async ({ kind, reason }) => {
    let grants = 0;
    const first = await ready({ authority: { authorize: async requests => requests.every(r => {
      if (r.action === "delete") grants++;
      return reason !== "denied" && r.target.owner === scope.owner && (reason !== "revoked" || grants < 2);
    }) } });
    const owner = reason === "owner" ? "bob" : scope.owner;
    const old = kind === "memory" ? formal("negative", { owner, tombstoned: true,
      meta: { kind: "convention", sessionRef: { kind: "session", id: "missing-session", revision: 1 } },
      ...(reason === "unresolved" ? { paused: { reason: "old pause", atMs: 150 } } : {}) })
      : candidate("negative", { owner, state: reason === "unresolved" ? "pending" : "accepted", settledAtMs: 200,
        entryId: "formal-link", decision: { input: "old private decision" },
        meta: { kind: "convention", sessionRef: { kind: "session", id: "missing-session", revision: 1 } } });
    const id = await seed(first.runtime, kind, kind === "memory" ? 2 : 1, { ...old, ...(reason === "malformed" ? { unknownField: "must reject" } : {}) });
    const before = await stored(first.runtime, kind, id);
    let writes = 0;
    const commit = first.host.storage.commit.bind(first.host.storage), remove = first.host.storage.remove.bind(first.host.storage), purge = first.host.storage.purge.bind(first.host.storage);
    first.host.storage.commit = async input => { writes++; return commit(input); };
    first.host.storage.remove = async input => { writes++; return remove(input); };
    first.host.storage.purge = async input => { writes++; return purge(input); };
    const abort = new AbortController(); if (reason === "cancelled") abort.abort();
    const options = { expectedVersion: reason === "version" ? 9 : kind === "memory" ? 4 : 1,
      operationId: "delete-negative", identity: { ...scope, owner }, signal: abort.signal };
    const pending = kind === "memory" ? first.runtime.memory.purge({ kind, id: old.id, revision: 1 }, options)
      : first.runtime.memoryCandidates.purge({ kind, id: old.id, revision: 1 }, options);
    await expect(pending).rejects.toMatchObject({ code: reason === "version" ? "STORAGE_CONFLICT" : reason === "cancelled" ? "CANCELLED"
      : ["owner", "denied", "revoked"].includes(reason) ? "MEMORY_SCOPE_DENIED" : "MEMORY_NOT_ACCEPTED" });
    expect(writes).toBe(0); expect(await stored(first.runtime, kind, id)).toEqual(before);
    if (kind === "memory-candidate") {
      await expect(first.runtime.memoryCandidates.hydrate([{ ...scope, owner }])).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    }
  });

  it.each(["memory", "memory-candidate"] as const)("keeps the original observed at when legacy %s changes during delete authorization", async kind => {
    const gate = barrier(); let hold = true;
    const first = await ready({ authority: { authorize: async requests => {
      if (hold && requests.some(r => r.action === "delete")) { hold = false; gate.enter(); await gate.held; }
      return true;
    } } });
    const old = kind === "memory" ? formal("conflict", { tombstoned: true })
      : candidate("conflict", { state: "discarded", settledAtMs: 200, decision: { input: "old decision" } });
    const id = await seed(first.runtime, kind, kind === "memory" ? 2 : 1, old), before = await stored(first.runtime, kind, id);
    const options = { expectedVersion: kind === "memory" ? 4 : 1, operationId: "fixed-delete", identity: scope };
    const pending = kind === "memory" ? first.runtime.memory.purge({ kind, id: old.id, revision: 1 }, options)
      : first.runtime.memoryCandidates.purge({ kind, id: old.id, revision: 1 }, options);
    await gate.entered;
    const winner = { ...old, version: options.expectedVersion + 1, text: "Newer retained body" };
    await first.runtime.store.commit({ kind: registryKind(kind), id, expectedVersion: before.row!.version,
      metadata: before.row!.metadata, secureBody: new TextEncoder().encode(JSON.stringify(winner)) });
    gate.release();
    await expect(pending).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await stored(first.runtime, kind, id)).value).toEqual(winner);
  });

  it.each(["memory", "memory-candidate"] as const)("reopens an acknowledged-lost legacy %s deletion without replaying the removed body", async kind => {
    const first = await ready({ authority: { authorize: async () => true } });
    const old = kind === "memory" ? formal("lost-delete", { tombstoned: true })
      : candidate("lost-delete", { state: "expired", settledAtMs: 200, decision: { input: "old decision" } });
    const id = await seed(first.runtime, kind, kind === "memory" ? 2 : 1, old);
    const remove = first.host.storage.remove.bind(first.host.storage);
    first.host.storage.remove = async input => { await remove(input); throw new Error("lost deletion response"); };
    const options = { expectedVersion: kind === "memory" ? 4 : 1, operationId: "same-delete", identity: scope };
    const pending = kind === "memory" ? first.runtime.memory.purge({ kind, id: old.id, revision: 1 }, options)
      : first.runtime.memoryCandidates.purge({ kind, id: old.id, revision: 1 }, options);
    await expect(pending).rejects.toThrow("lost deletion response");
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, authority: { authorize: async () => true } });
    let writes = 0; const commit = reopened.host.storage.commit.bind(reopened.host.storage), removeAgain = reopened.host.storage.remove.bind(reopened.host.storage);
    reopened.host.storage.commit = async input => { writes++; return commit(input); };
    reopened.host.storage.remove = async input => { writes++; return removeAgain(input); };
    if (kind === "memory") await reopened.runtime.memory.purge({ kind, id: old.id, revision: 1 }, options);
    else await reopened.runtime.memoryCandidates.purge({ kind, id: old.id, revision: 1 }, options);
    expect(writes).toBe(0);
    expect((await reopened.runtime.store.get({ kind: registryKind(kind), id }))?.tombstoned).toBe(true);
    await expect(reopened.runtime.store.readSecure({ kind: registryKind(kind), id })).rejects.toBeDefined();
  });

  it.each(["kind", "owner", "classify"])("rejects a public %s accessor without invoking it or touching storage", async (field) => {
    const { maintenance, runtime, host } = await ready();
    await seed(runtime, "memory", 2, formal("accessor-safe"));
    let invoked = 0, writes = 0;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => { writes++; return commit(input); };
    const input = request("memory");
    Object.defineProperty(input, field, { enumerable: true, get() { invoked++; return field === "kind" ? "memory" : field === "owner" ? "alice" : () => classification; } });
    await expect(maintenance.adoptStorage(input)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(invoked).toBe(0); expect(writes).toBe(0);
  });

  it("preserves refs, versions, evidence, expiry and creation inputs across adoption and reopen", async () => {
    const first = await ready(); const seen: MemoryAdoptionRecord[] = [];
    const old = formal("old.formal", { meta: { kind: "convention", source: "said", basis: "explicit", evidence: [{ kind: "quote", text: "private evidence" }], expiresAtMs: 1 },
      paused: { reason: "person paused", atMs: 150 }, creationInput: "original idempotent input" });
    const id = await seed(first.runtime, "memory", 2, old);
    const result = await first.maintenance.adoptStorage(request("memory", { classify: (record: MemoryAdoptionRecord) => {
      seen.push(record); return { scenes: ["legacy"], lifecycle: "expires" };
    } }));
    expect(result).toMatchObject({ outcome: "completed", exhausted: true, issues: [], items: [{ version: 4, fromShape: 2, toShape: 8, outcome: "adopted" }] });
    expect(seen).toHaveLength(1); expect(JSON.stringify(seen)).not.toContain("private evidence");
    expect(JSON.stringify(seen)).not.toContain(old.text); expect(JSON.stringify(seen)).not.toContain("original idempotent input");
    const adopted = await stored(first.runtime, "memory", id);
    expect(adopted.row?.metadata.shape).toBe(8);
    expect(adopted.value).toEqual({ ...old, meta: { ...old.meta, classification: { scenes: ["legacy"], lifecycle: "expires" } } });
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root });
    await reopened.runtime.memory.hydrate([scope]);
    const entry = await reopened.runtime.memory.get({ kind: "memory", id: old.id, revision: 1 });
    expect(entry).toMatchObject({ text: old.text, version: 4, paused: { reason: "person paused", atMs: 150 }, meta: { expiresAtMs: 1 } });
    let remapped = false;
    const again = await reopened.maintenance.adoptStorage(request("memory", { classify: () => { remapped = true; return classification; } }));
    expect(again.items[0]?.outcome).toBe("current"); expect(remapped).toBe(false);
    expect((await stored(reopened.runtime, "memory", id)).row?.version).toBe(adopted.row?.version);
  });

  it("retires only terminal legacy reservations and preserves completed formal links", async () => {
    const { runtime, maintenance } = await ready();
    const rows = ["accepted", "promoted", "discarded", "expired"].map((state) => candidate(`old.${state}`, {
      state, settledAtMs: 200, ...(["accepted", "promoted"].includes(state) ? { entryId: "old.formal" } : {}), decision: { input: `legacy ${state} body` },
    }));
    const ids = await Promise.all(rows.map((row) => seed(runtime, "memory-candidate", 1, row)));
    const page = await maintenance.adoptStorage(request("memory-candidate"));
    expect(page.outcome).toBe("completed"); expect(page.items).toHaveLength(4);
    for (const [at, old] of rows.entries()) {
      const result = await stored(runtime, "memory-candidate", ids[at]!);
      expect(result.row?.metadata.shape).toBe(5);
      expect(result.value).toEqual({ ...old, decision: undefined, version: 1, meta: { ...old.meta, classification } });
      expect(result.value).not.toHaveProperty("entryVersion"); expect(result.value).not.toHaveProperty("sources");
    }
    await runtime.memoryCandidates.hydrate([scope]);
    expect((await runtime.memoryCandidates.list(scope)).map((one) => one.state).sort()).toEqual(["accepted", "discarded", "expired", "promoted"]);
  });

  it("leaves pending legacy decisions and paused tombstones untouched and visible as blockers", async () => {
    const { runtime, maintenance, host } = await ready();
    const a = await seed(runtime, "memory-candidate", 1, candidate("blocked", { decision: { input: "unknown old target" } }));
    const b = await seed(runtime, "memory", 2, formal("removed", { tombstoned: true, paused: { reason: "earlier pause", atMs: 150 } }));
    const before = [await stored(runtime, "memory-candidate", a), await stored(runtime, "memory", b)];
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (input) => { writes += 1; return commit(input); };
    for (const kind of ["memory-candidate", "memory"] as const) {
      const page = await maintenance.adoptStorage(request(kind));
      expect(page).toMatchObject({ outcome: "partial", items: [{ outcome: "needs-reconcile" }] });
    }
    expect(writes).toBe(0);
    expect([await stored(runtime, "memory-candidate", a), await stored(runtime, "memory", b)]).toEqual(before);
  });

  it("preserves old unclassified metadata without defaults and allows cleanup of genuine old secrets", async () => {
    const { runtime, maintenance } = await ready();
    const old = formal("unknown-kind", { text: `sk-${"a".repeat(48)}`, meta: { kind: "retired-kind", source: "manual" } });
    const id = await seed(runtime, "memory", 2, old);
    const page = await maintenance.adoptStorage(request("memory", { classify: () => undefined }));
    expect(page.items[0]?.outcome).toBe("adopted");
    expect((await stored(runtime, "memory", id)).value).toEqual(old);
  });

  it("rejects new invalid classification without losing successful preceding item receipts", async () => {
    const { runtime, maintenance } = await ready();
    await seed(runtime, "memory", 2, formal("a-valid"));
    const bad = await seed(runtime, "memory", 2, formal("b-bad"));
    const page = await maintenance.adoptStorage(request("memory", { classify: (record: MemoryAdoptionRecord) => record.ref.id === "b-bad"
      ? { scenes: ["unknown"], lifecycle: "lasting" } : classification }));
    expect(page.outcome).toBe("partial"); expect(page.items[0]?.outcome).toBe("adopted"); expect(page.issues).toHaveLength(1);
    expect((await stored(runtime, "memory", bad)).row?.metadata.shape).toBe(2);
  });

  it("reports future shapes and bad identities without rewriting or returning the raw malformed fields", async () => {
    const { runtime, maintenance, host } = await ready();
    await seed(runtime, "memory", 100, formal("future"));
    const bad = await seed(runtime, "memory", 2, formal("bad", { owner: "alice", version: 0 }));
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (input) => { writes += 1; return commit(input); };
    const page = await maintenance.adoptStorage(request("memory"));
    expect(page).toMatchObject({ outcome: "partial", items: [], issues: [{ code: "MEMORY_NOT_ACCEPTED" }, { code: "REGISTRY_SHAPE_AHEAD" }] });
    expect(JSON.stringify(page)).not.toContain("Original person statement"); expect(writes).toBe(0);
    expect((await stored(runtime, "memory", bad)).row?.metadata.shape).toBe(2);
  });

  it("recovers an acknowledged-lost format commit from the canonical row without a second write", async () => {
    const { runtime, maintenance, host } = await ready();
    await seed(runtime, "memory", 2, formal("lost-receipt"));
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (input) => { writes += 1; await commit(input); throw new Error("lost receipt"); };
    const result = await maintenance.adoptStorage(request("memory"));
    expect(result.items[0]?.outcome).toBe("adopted"); expect(writes).toBe(1);
    expect((await maintenance.adoptStorage(request("memory"))).items[0]?.outcome).toBe("current"); expect(writes).toBe(1);
  });

  it("uses the originally observed at when another Runtime commits during classification authorization", async () => {
    const gate = barrier(); let hold = false;
    const first = await ready({ authority: { authorize: async (requests) => {
      if (hold && requests.some((r) => r.before !== undefined && r.target.classification !== undefined)) { hold = false; gate.enter(); await gate.held; }
      return true;
    } } });
    const id = await seed(first.runtime, "memory", 2, formal("concurrent"));
    const other = await ready({ root: first.root }); hold = true;
    const pending = first.maintenance.adoptStorage(request("memory"));
    await gate.entered;
    const winner = await other.maintenance.adoptStorage(request("memory", { classify: () => undefined }));
    expect(winner.items[0]?.outcome).toBe("adopted"); gate.release();
    expect((await pending).items[0]?.outcome).toBe("conflict");
    expect((await stored(other.runtime, "memory", id)).value.meta).not.toHaveProperty("classification");
  });

  it("returns completed writes on cancellation and safely resumes from the beginning of that page", async () => {
    const { runtime, maintenance, host } = await ready(); const abort = new AbortController();
    await seed(runtime, "memory", 2, formal("a")); await seed(runtime, "memory", 2, formal("b"));
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (input) => { const receipt = await commit(input); writes += 1; if (writes === 1) abort.abort(); return receipt; };
    const partial = await maintenance.adoptStorage(request("memory", { signal: abort.signal }));
    expect(partial).toMatchObject({ outcome: "cancelled", exhausted: false, items: [{ outcome: "adopted" }] });
    const resumed = await maintenance.adoptStorage(request("memory"));
    expect(resumed.items.map((one) => one.outcome)).toEqual(["current", "adopted"]); expect(writes).toBe(2);
  });

  it("rejects missing or denied management before scanning and rechecks final grants", async () => {
    for (const authorizeManagement of [undefined, async () => ({ allowed: false })]) {
      const { maintenance, host } = await ready({ authority: { authorizeManagement } as Partial<MemoryAuthority> });
      let scans = 0; const list = host.storage.list.bind(host.storage);
      host.storage.list = async (input) => { scans += 1; return list(input); };
      await expect(maintenance.adoptStorage(request("memory"))).rejects.toMatchObject({ code: authorizeManagement ? "MEMORY_SCOPE_DENIED" : "RUNTIME_MODULE_UNAVAILABLE" });
      expect(scans).toBe(0);
    }
    let allowed = true;
    const { runtime, maintenance, host } = await ready({ authority: { authorizeManagement: async () => ({ allowed }) } });
    await seed(runtime, "memory", 2, formal("revoke"));
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => { const receipt = await commit(input); allowed = false; return receipt; };
    await expect(maintenance.adoptStorage(request("memory"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it.each(["memory", "memory-candidate"] as const)("keeps %s adoption unchanged when its exact grant closes before commit dispatch", async (kind) => {
    let classified = false, commitRead = false, allowed = true;
    const first = await ready({ authority: { assertCurrent: (requests) => {
      if (!allowed && requests.some((r) => r.target.ref.id === "final-adoption")) throw createPrologueError("MEMORY_SCOPE_DENIED", "That adoption grant was revoked.");
      if (commitRead) {
        commitRead = false;
        // Revoke after this synchronous check but before its awaiting owner resumes.
        queueMicrotask(() => { allowed = false; });
      }
    } } });
    const id = await seed(first.runtime, kind, kind === "memory" ? 2 : 1, kind === "memory" ? formal("final-adoption") : candidate("final-adoption"));
    const before = await stored(first.runtime, kind, id);
    const get = first.host.storage.get.bind(first.host.storage), commit = first.host.storage.commit.bind(first.host.storage);
    let writes = 0;
    first.host.storage.get = async (input) => {
      const row = await get(input);
      if (classified && input.id === id) commitRead = true;
      return row;
    };
    first.host.storage.commit = async (input) => { writes++; return commit(input); };
    await expect(first.maintenance.adoptStorage(request(kind, { classify: () => { classified = true; return classification; } })))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root });
    expect(await stored(reopened.runtime, kind, id)).toEqual(before);
  });

  it("binds opaque page continuation to the original kind, owner and management context", async () => {
    const { runtime, maintenance } = await ready();
    await seed(runtime, "memory", 2, formal("a")); await seed(runtime, "memory", 2, formal("b"));
    const first = await maintenance.adoptStorage(request("memory", { limit: 1 }));
    expect(first.exhausted).toBe(false);
    for (const changed of [{ kind: "memory-candidate" }, { owner: "bob" }]) {
      await expect(maintenance.adoptStorage({ ...request("memory"), cursor: first.cursor!, ...changed } as Parameters<typeof maintenance.adoptStorage>[0])).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    }
    const last = await maintenance.adoptStorage(request("memory", { limit: 1, cursor: first.cursor }));
    expect(last).toMatchObject({ exhausted: true, outcome: "completed", items: [{ outcome: "adopted" }] });
  });

  it("fixes the adoption scope and classification callback before entering the existing owner queue", async () => {
    const { runtime, maintenance } = await ready();
    const id = await seed(runtime, "memory", 2, formal("queued-input"));
    const input: Parameters<typeof maintenance.adoptStorage>[0] & { owner: string } = request("memory");
    const pending = maintenance.adoptStorage(input);
    input.owner = "bob";
    const page = await pending;
    expect(page.items[0]?.outcome).toBe("adopted");
    expect((await stored(runtime, "memory", id)).value.owner).toBe("alice");
  });

  it("checks whole-App coverage without decrypting undeclared owners or leaking their identities", async () => {
    const { runtime, maintenance, host } = await ready();
    await seed(runtime, "memory", 2, formal("private", { owner: "unknown-person" }));
    let bodies = 0; const read = host.storage.readSecure.bind(host.storage);
    host.storage.readSecure = async (input) => { bodies += 1; return read(input); };
    const first = await maintenance.verifyAdoption({ scopes: [scope], limit: 1 });
    expect(first).toMatchObject({ outcome: "needs-reconcile", exhausted: false });
    expect(bodies).toBe(0); expect(JSON.stringify(first)).not.toContain("unknown-person"); expect(JSON.stringify(first)).not.toContain("private");
    const last = await maintenance.verifyAdoption({ scopes: [scope], cursor: first.cursor! });
    expect(last).toEqual({ outcome: "complete", exhausted: true });
    // The last page deliberately cannot erase the earlier needs-reconcile outcome.
    expect([first, last].every((one) => one.outcome === "complete")).toBe(false);
  });

  it("distinguishes legacy incomplete, pending reconciliation and adopted complete pages", async () => {
    const { runtime, maintenance } = await ready();
    await seed(runtime, "memory", 2, formal("legacy"));
    await seed(runtime, "memory-candidate", 1, candidate("pending", { decision: { input: "unknown" } }));
    const before = await maintenance.verifyAdoption({ scopes: [scope] });
    expect(before.outcome).toBe("incomplete");
    expect((await maintenance.verifyAdoption({ scopes: [scope], cursor: before.cursor! })).outcome).toBe("needs-reconcile");
    await maintenance.adoptStorage(request("memory"));
    expect((await maintenance.verifyAdoption({ scopes: [scope] })).outcome).toBe("complete");
  });

  it("requires independent whole-App authorization and denies zero-I/O without it", async () => {
    for (const authorizeAdoption of [undefined, async () => false]) {
      const { host, maintenance } = await ready({ authority: { authorizeAdoption } as Partial<MemoryAuthority> });
      let scans = 0; const list = host.storage.list.bind(host.storage);
      host.storage.list = async (input) => { scans += 1; return list(input); };
      await expect(maintenance.verifyAdoption({ scopes: [scope] })).rejects.toMatchObject({ code: authorizeAdoption ? "MEMORY_SCOPE_DENIED" : "RUNTIME_MODULE_UNAVAILABLE" });
      expect(scans).toBe(0);
    }
  });

  it("rechecks whole-App permission before returning and fixes caller scope input before waits", async () => {
    const gate = barrier(); let calls = 0;
    const { runtime, maintenance } = await ready({ authority: { authorizeAdoption: async () => {
      calls += 1; if (calls === 1) { gate.enter(); await gate.held; } return calls === 1;
    } } });
    await seed(runtime, "memory", 2, formal("source"));
    const scopes: { scope: "user"; owner: string }[] = [{ ...scope }];
    const pending = maintenance.verifyAdoption({ scopes }); await gate.entered; scopes[0]!.owner = "other"; gate.release();
    await expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" }); expect(calls).toBe(2);
  });

  it("does not decrypt malformed metadata and recognizes retained identity tombstones", async () => {
    const { runtime, maintenance, host } = await ready();
    const id = await seed(runtime, "memory", 2, formal("removed"));
    await runtime.store.remove({ kind: "memories", id, expectedVersion: 1 });
    let bodies = 0; const read = host.storage.readSecure.bind(host.storage);
    host.storage.readSecure = async (input) => { bodies += 1; return read(input); };
    expect((await maintenance.verifyAdoption({ scopes: [scope] })).outcome).toBe("complete");
    await runtime.store.commit({ kind: "memories", id: "bad-identity", expectedVersion: 0, metadata: { invalid: "not an SDK identity" }, secureBody: new TextEncoder().encode("private") });
    expect((await maintenance.verifyAdoption({ scopes: [scope] })).outcome).toBe("needs-reconcile"); expect(bodies).toBe(0);
  });

  it("does not confuse a domain tombstone retaining ciphertext with a cleared Host identity", async () => {
    const { runtime, maintenance } = await ready();
    const old = formal("domain-tombstone", { tombstoned: true });
    const id = await seed(runtime, "memory", 2, old);
    expect((await maintenance.verifyAdoption({ scopes: [scope] })).outcome).toBe("incomplete");
    const adopted = await maintenance.adoptStorage(request("memory"));
    expect(adopted.items[0]?.outcome).toBe("adopted");
    expect((await stored(runtime, "memory", id)).value).toEqual({ ...old, deletedIdentity: { kind: "convention" } });
    await runtime.memory.hydrate([scope]);
    expect(await runtime.memory.get({ kind: "memory", id: old.id, revision: 1 })).toBeUndefined();
  });

  it("keeps a legacy tombstone without authorization metadata unresolved without inventing an identity", async () => {
    const { runtime, maintenance, host } = await ready();
    const id = await seed(runtime, "memory", 1, formal("unknown-deleted", { tombstoned: true, meta: undefined }));
    const before = await stored(runtime, "memory", id);
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (input) => { writes += 1; return commit(input); };
    expect(await maintenance.adoptStorage(request("memory"))).toMatchObject({ outcome: "partial", items: [], issues: [{ code: "MEMORY_NOT_ACCEPTED" }] });
    expect((await maintenance.verifyAdoption({ scopes: [scope] })).outcome).toBe("needs-reconcile");
    expect(await stored(runtime, "memory", id)).toEqual(before); expect(writes).toBe(0);
  });

  it("retains earlier receipts when the trusted classification callback fails", async () => {
    const { runtime, maintenance } = await ready();
    await seed(runtime, "memory", 2, formal("a")); const id = await seed(runtime, "memory", 2, formal("b"));
    const result = await maintenance.adoptStorage(request("memory", { classify: (record: MemoryAdoptionRecord) => {
      if (record.ref.id === "b") throw new Error("private App failure details"); return classification;
    } }));
    expect(result).toMatchObject({ outcome: "partial", items: [{ outcome: "adopted" }], issues: [{ code: "MEMORY_META_INVALID" }] });
    expect(JSON.stringify(result)).not.toContain("private App failure details");
    expect((await stored(runtime, "memory", id)).row?.metadata.shape).toBe(2);
  });

  it("returns cancelled pages with zero writes when cancellation occurs during a bounded Host scan", async () => {
    for (const verification of [false, true]) {
      const { runtime, maintenance, host } = await ready(); const abort = new AbortController();
      await seed(runtime, "memory", 2, formal("cancel-scan"));
      const list = host.storage.list.bind(host.storage), commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.list = async (input) => { const page = await list(input); abort.abort(); return page; };
      host.storage.commit = async (input) => { writes += 1; return commit(input); };
      const result = verification ? await maintenance.verifyAdoption({ scopes: [scope], signal: abort.signal })
        : await maintenance.adoptStorage(request("memory", { signal: abort.signal }));
      expect(result).toMatchObject({ outcome: "cancelled", exhausted: false }); expect(writes).toBe(0);
    }
  });
});
