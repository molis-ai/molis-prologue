import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, type MemoryAuthority, type MemorySessionPurgeSelection, type MemoryPurgePreviewItem, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
const APP = { appId: "prologue.purge-coverage", appVersion: "0.1.0" };
const PROJECT = { scope: "project" as const, owner: "project-one" }, CHARACTER = { scope: "character" as const, owner: "historic.hash.owner" };
const context = { consumer: "test-person", currentScene: "coding", purpose: "management" } as const;
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
async function ready(authority: Partial<MemoryAuthority> = {}, root?: string) {
  root ??= mkdtempSync(join(tmpdir(), "prologue-purge-coverage-")); if (!roots.includes(root)) roots.push(root);
  const fixture = memoryFixture(APP.appId, [PROJECT, CHARACTER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: {
    ...fixture.memoryAuthority, authorizePurgeInspection: async request => request.appId === APP.appId && request.context.purpose === "management",
    assertPurgeInspectionCurrent: () => {}, ...authority,
  }, memorySources: { resolve: async request => request.refs.map(ref => ({ ...ref, text: "Private source body", speaker: { kind: "person" as const, id: "person" }, derivation: "original" as const, occurredAtMs: 1 })), check: async () => true } });
  runtimes.push(runtime); return { root, host, runtime, view: runtime.bindMemory(context) };
}
const value = (text: string) => ({ ...CHARACTER, text, origin: "person" });
async function selection(runtime: Runtime) { const session = await runtime.sessions.create(); return { session, selected: { kind: "session", sessionRef: session.ref, operationId: "parent-original" } as const }; }
async function preview(view: ReturnType<Runtime["bindMemory"]>, selected: MemorySessionPurgeSelection, kind: "memory" | "memory-candidate") {
  const items: MemoryPurgePreviewItem[] = []; let cursor: string | undefined;
  do { const page = await view.previewPurge({ kind, selection: selected, limit: 1, ...(cursor ? { cursor } : {}) }); expect(page.outcome).toBe("completed"); items.push(...page.items); cursor = page.cursor; } while (cursor);
  return items;
}
async function coverage(view: ReturnType<Runtime["bindMemory"]>, knownScopes = [PROJECT, CHARACTER]) {
  const pages = []; let cursor: string | undefined;
  do { const page = await view.verifyPurgeCoverage({ operationId: "delete-project", knownScopes, limit: 1, ...(cursor ? { cursor } : {}) }); pages.push(page); cursor = page.cursor; } while (cursor);
  return pages;
}
const denied = () => { throw createPrologueError("MEMORY_SCOPE_DENIED", "Original deletion revoked."); };

describe("exact Session purge and metadata owner coverage", () => {
  it.each([undefined, 2])("rejects new noncanonical Session revision %s in both write channels", async revision => {
    const f = await ready(), { session } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const sessionRef = { kind: "session", id: session.ref.id, ...(revision === undefined ? {} : { revision }) };
    let commits = 0; const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async input => { commits++; return commit(input); };
    const input = { ...value("Rejected private body"), meta: { sessionRef } } as never;
    await expect(bound.memory.write(input)).rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
    await expect(bound.candidates.propose(input, { expectedVersion: 0, operationId: "bad-ref" })).rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
    expect(commits).toBe(0);
  });

  it.each(["memory", "memory-candidate", "tombstone"] as const)("reports historical %s with a noncanonical binding as partial", async kind => {
    const f = await ready(), { selected } = await selection(f.runtime);
    const key = { kind: kind === "memory-candidate" ? "memory-candidates" : "memories", id: "owner.character-historic.hash.owner.legacy.v1" };
    const bad = { sessionRef: { kind: "session", id: selected.sessionRef.id } };
    const row = { id: "legacy", ...value("Private legacy"), tags: [], version: 1, createdAtMs: 1,
      ...(kind === "memory-candidate" ? { state: "pending", meta: bad } : kind === "tombstone" ? { tombstoned: true, deletedIdentity: bad } : { tombstoned: false, meta: bad }) };
    await f.runtime.store.commit({ ...key, expectedVersion: 0, metadata: { scope: "owner.character-historic.hash.owner", rowId: "legacy", version: 1, state: "active", shape: 1 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
    const before = await f.runtime.store.get(key), body = await f.runtime.store.readSecure(key);
    const page = await f.view.previewPurge({ kind: kind === "memory-candidate" ? kind : "memory", selection: selected });
    expect(page).toMatchObject({ outcome: "partial", items: [], issues: [{ code: "MEMORY_META_INVALID" }] });
    expect(await f.runtime.store.get(key)).toEqual(before); expect(await f.runtime.store.readSecure(key)).toEqual(body);
  });

  it.each(["coverage-update", "preview-unselected", "candidate-header"] as const)("rejects %s during final authorization", async mode => {
    let armed = false, calls = 0, mutate = async () => {};
    const f = await ready({ authorizePurgeInspection: async () => { if (armed && ++calls === 2) await mutate(); return true; } });
    const { session, selected } = await selection(f.runtime);
    const entry = await f.runtime.memory.write(value("Original unbound body"));
    await f.runtime.memoryCandidates.propose(value("Candidate original"), { expectedVersion: 0, operationId: "candidate" });
    const other = await ready({}, f.root); await other.runtime.memory.hydrate([CHARACTER]);
    let cursor: string | undefined;
    if (mode === "candidate-header") {
      cursor = (await f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [CHARACTER] })).cursor; expect(cursor).toBeDefined();
      const row = (await other.runtime.store.list({ kind: "memory-candidates", limit: 10 })).records[0]!;
      mutate = async () => { await other.runtime.store.commit({ kind: "memory-candidates", id: row.id, expectedVersion: row.version,
        metadata: { ...(row.metadata as object), shape: 999 }, secureBody: await other.runtime.store.readSecure({ kind: "memory-candidates", id: row.id }) }); };
    } else if (mode === "preview-unselected") mutate = async () => { await other.runtime.bindMemory({ ...context, sessionRef: session.ref }).memory.setMeta(entry.ref,
      { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" }, sessionRef: session.ref }, { expectedVersion: 1, operationId: "bind" }); };
    else mutate = async () => { await other.runtime.memory.update(entry.ref, { text: "Successor" }, { expectedVersion: 1, operationId: "update" }); };
    armed = true;
    await expect(mode === "preview-unselected" ? f.view.previewPurge({ kind: "memory", selection: selected })
      : f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [CHARACTER], ...(cursor === undefined ? {} : { cursor }) })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(calls).toBe(2);
    if (mode === "preview-unselected") expect((await preview(f.view, selected, "memory")).map(item => item.ref.id)).toEqual([entry.ref.id]);
  });

  it("finds unknown Character-bound originals after Session purge and preserves source-only long-term data", async () => {
    let maintenance = false;
    const f = await ready({ authorize: async requests => requests.every(request => !maintenance || request.action !== "delete"
      || request.purgeSelection?.operationId === "parent-original") });
    const { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const formal = await bound.memory.write({ ...value("Private bound formal"), meta: { sessionRef: session.ref } });
    const candidate = await bound.candidates.propose({ ...value("Private bound candidate"), meta: { sessionRef: session.ref } }, { expectedVersion: 0, operationId: "candidate" });
    const survivor = await f.runtime.memory.write({ ...value("Keep evidence only"), meta: { evidence: [{ kind: "session", ref: session.ref.id }] } });
    const sourceOnly = await f.runtime.memoryCandidates.propose({ ...value("Keep source only"), sources: [{ eventId: session.ref.id, version: "1" }] }, { expectedVersion: 0, operationId: "source-only" });
    await session.purge(await session.previewPurge()); maintenance = true;
    const items = [...await preview(f.view, selected, "memory"), ...await preview(f.view, selected, "memory-candidate")];
    expect(items.map(item => item.ref.id).sort()).toEqual([formal.ref.id, candidate.ref.id].sort());
    expect(JSON.stringify(items)).not.toMatch(/Private|text|origin/);
    const plan = new Map(items.map(item => [item.ref.id, item]));
    for (const item of items) {
      const options = { identity: item.identity, expectedVersion: item.expectedVersion, operationId: `child-${item.ref.id}`, selection: selected };
      if (item.kind === "memory") await f.view.memory.purge(item.ref, options); else await f.view.candidates.purge(item.ref, options);
    }
    expect(await preview(f.view, selected, "memory")).toEqual([]); expect(await preview(f.view, selected, "memory-candidate")).toEqual([]);
    await f.runtime.shutdown();
    const reopened = await ready({ authorizePurgeInspection: async request => request.purpose !== "session-purge" || (() => {
      const original = plan.get(request.ref.id);
      return original !== undefined && request.selection.operationId === selected.operationId && request.operationId === `child-${request.ref.id}`
        && request.expectedVersion === original.expectedVersion && request.identity.scope === original.identity.scope && request.identity.owner === original.identity.owner;
    })() }, f.root);
    for (const item of items) {
      const options = { identity: item.identity, expectedVersion: item.expectedVersion, operationId: `child-${item.ref.id}`, selection: selected };
      if (item.kind === "memory") await reopened.view.memory.purge(item.ref, options); else await reopened.view.candidates.purge(item.ref, options);
      if (item.kind === "memory") await expect(reopened.view.memory.purge(item.ref, { ...options, operationId: "another" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      else await expect(reopened.view.candidates.purge(item.ref, { ...options, expectedVersion: 2 })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const otherParent = { ...options, selection: { ...selected, operationId: "another-parent" } };
      if (item.kind === "memory") await expect(reopened.view.memory.purge(item.ref, otherParent)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      else await expect(reopened.view.candidates.purge(item.ref, otherParent)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    }
    await reopened.runtime.memory.hydrate([CHARACTER]); await reopened.runtime.memoryCandidates.hydrate([CHARACTER]);
    expect((await reopened.runtime.memory.get(survivor.ref))?.text).toBe("Keep evidence only");
    expect((await reopened.runtime.memoryCandidates.get(sourceOnly.ref))?.text).toBe("Keep source only");
  });

  it("reports unknown owners with zero body reads and cannot reuse coverage as a deletion grant", async () => {
    const f = await ready(); const entry = await f.runtime.memory.write(value("Historical unmapped original"));
    await f.runtime.memoryCandidates.propose(value("Historical candidate"), { expectedVersion: 0, operationId: "first" });
    let reads = 0; const secure = f.host.storage.readSecure.bind(f.host.storage);
    f.host.storage.readSecure = async key => { reads++; return secure(key); };
    const unknown = await coverage(f.view, [PROJECT]);
    expect(unknown.some(page => page.status === "needs-reconcile")).toBe(true);
    expect((await coverage(f.view)).every(page => page.status === "covered")).toBe(true); expect(reads).toBe(0);
    // Public result has only status/issue/cursor. The cursor contains the caller's own known scopes, never discovered identities.
    expect(JSON.stringify(unknown.map(({ cursor: _cursor, ...page }) => page))).not.toMatch(/historic|Historical|owner|ref|count/);
    const { selected } = await selection(f.runtime);
    await expect(f.view.memory.purge(entry.ref, { selection: selected, identity: CHARACTER, expectedVersion: 1, operationId: "wrong-binding" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect((await f.runtime.memory.get(entry.ref))?.text).toBe("Historical unmapped original");
  });

  it.each(["authorize", "current"] as const)("requires %s before any new-mode scan", async missing => {
    const f = await ready(missing === "authorize" ? { authorizePurgeInspection: undefined } as unknown as Partial<MemoryAuthority>
      : { assertPurgeInspectionCurrent: undefined } as unknown as Partial<MemoryAuthority>);
    await f.runtime.memory.write(value("Nonempty")); const { selected } = await selection(f.runtime);
    let scans = 0; const list = f.host.storage.list.bind(f.host.storage); f.host.storage.list = async q => { scans++; return list(q); };
    await expect(f.view.previewPurge({ kind: "memory", selection: selected })).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    await expect(f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [] })).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" }); expect(scans).toBe(0);
  });

  it.each(["preview", "coverage"] as const)("rejects late revoke on empty %s page", async mode => {
    let armed = false, allowed = true, calls = 0;
    const f = await ready({ authorizePurgeInspection: async () => { const grant = allowed; if (armed && ++calls === 2) queueMicrotask(() => { allowed = false; }); return grant; },
      assertPurgeInspectionCurrent: () => { if (!allowed) denied(); } });
    await f.runtime.memory.write(value("Nonempty unrelated")); const { selected } = await selection(f.runtime);
    const cursor = mode === "coverage" ? (await f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [CHARACTER] })).cursor : undefined;
    if (mode === "coverage") expect(cursor).toBeDefined(); armed = true;
    await expect(mode === "preview" ? f.view.previewPurge({ kind: "memory-candidate", selection: selected })
      : f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [CHARACTER], cursor: cursor! })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" }); expect(allowed).toBe(false);
  });

  it.each(["preview-cancel", "preview-revoke", "coverage-cancel", "coverage-revoke"] as const)("keeps empty and cleared %s page proofs across the final await", async mode => {
    let allowed = true;
    const f = await ready({ assertPurgeInspectionCurrent: () => { if (!allowed) denied(); } }), { selected } = await selection(f.runtime);
    const entry = await f.runtime.memory.write(value("Cleared original"));
    await f.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "clear" });
    let armed = false, calls = 0;
    const list = f.host.storage.list.bind(f.host.storage);
    f.host.storage.list = async query => {
      const page = await list(query);
      if (armed && ++calls === 2) { if (mode.endsWith("cancel")) abort.abort(); else allowed = false; }
      return page;
    };
    const abort = new AbortController(); armed = true;
    await expect(mode.startsWith("preview") ? f.view.previewPurge({ kind: "memory-candidate", selection: selected, signal: abort.signal })
      : f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [], signal: abort.signal })).rejects.toMatchObject({ code: mode.endsWith("cancel") ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    expect(calls).toBe(2);
  });

  it("binds continuations to full decisions and rejects mixed scope/selection", async () => {
    const f = await ready(), { selected } = await selection(f.runtime);
    await f.runtime.memory.write(value("One")); await f.runtime.memory.write(value("Two"));
    const first = await f.view.previewPurge({ kind: "memory", selection: selected, limit: 1 }); expect(first.cursor).toBeDefined();
    await expect(f.view.previewPurge({ kind: "memory", selection: { ...selected, operationId: "other" }, cursor: first.cursor! })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(f.view.previewPurge({ kind: "memory", selection: selected, ...CHARACTER } as never)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const page = await f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [PROJECT, CHARACTER], limit: 1 });
    await expect(f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [CHARACTER], cursor: page.cursor! })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(f.view.verifyPurgeCoverage({ operationId: "other", knownScopes: [PROJECT, CHARACTER], cursor: page.cursor! })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("deletes a legacy canonical binding even when no Session or App Index exists, but absence is not proof", async () => {
    const f = await ready(), sessionRef = { kind: "session" as const, id: "missing-session", revision: 1 };
    const selected = { kind: "session" as const, sessionRef, operationId: "original-delete" };
    const row = { id: "legacy", ...CHARACTER, text: "Private legacy", origin: "person", tags: [], version: 4, tombstoned: false, meta: { kind: "convention", sessionRef }, createdAtMs: 1, updatedAtMs: 2 };
    await f.runtime.store.commit({ kind: "memories", id: "owner.character-historic.hash.owner.legacy.v1", expectedVersion: 0,
      metadata: { scope: "owner.character-historic.hash.owner", rowId: "legacy", version: 1, state: "active", shape: 1 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
    const items = await preview(f.view, selected, "memory"); expect(items).toHaveLength(1); expect(items[0]?.expectedVersion).toBe(4);
    const ref = { kind: "memory" as const, id: "legacy", revision: 1 }, options = { identity: CHARACTER, selection: selected, expectedVersion: 4, operationId: "child" };
    await expect(f.view.memory.purge(ref, { ...options, expectedVersion: 3 })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await f.view.memory.purge(ref, options);
    await expect(f.view.memory.purge({ ...ref, id: "missing" }, options)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(f.view.candidates.purge({ kind: "memory-candidate", id: "missing", revision: 1 }, options)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(f.view.memory.purge(ref, { selection: selected, expectedVersion: 4, operationId: "child" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it.each(["address", "shape", "header"] as const)("does not turn %s damage into empty complete", async damage => {
    const f = await ready(), { selected } = await selection(f.runtime);
    const key = { kind: "memories", id: "owner.character-historic.hash.owner.broken.v1" };
    const row = { id: "broken", ...(damage === "address" ? PROJECT : CHARACTER), text: "Private corrupted", origin: "person", tags: [], version: 1,
      tombstoned: false, meta: { kind: "convention", sessionRef: selected.sessionRef }, createdAtMs: 1, updatedAtMs: 1 };
    await f.runtime.store.commit({ ...key, expectedVersion: 0, metadata: { scope: damage === "header" ? "owner.project-other" : "owner.character-historic.hash.owner",
      rowId: "broken", version: 1, state: "active", shape: damage === "shape" ? 999 : 1 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
    const page = await f.view.previewPurge({ kind: "memory", selection: selected }); expect(page.outcome).toBe("partial"); expect(page.items).toEqual([]);
    expect(JSON.stringify(page)).not.toContain("Private corrupted");
    if (damage !== "address") expect((await coverage(f.view)).some(page => page.status === "needs-reconcile")).toBe(true);
    // Metadata-only coverage intentionally does not claim secure-body identity health.
    else expect((await coverage(f.view)).every(page => page.status === "covered")).toBe(true);
  });

  it("rechecks a changed canonical binding instead of accepting the old preview tuple", async () => {
    const f = await ready(), { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const entry = await bound.memory.write({ ...value("Original binding"), meta: { sessionRef: session.ref } });
    expect((await preview(f.view, selected, "memory"))[0]?.ref).toEqual(entry.ref);
    await bound.memory.setMeta(entry.ref, { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" } }, { expectedVersion: 1, operationId: "unbind" });
    await expect(f.view.memory.purge(entry.ref, { identity: CHARACTER, selection: selected, expectedVersion: 1, operationId: "original-child" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect((await f.runtime.memory.get(entry.ref))?.text).toBe("Original binding");
  });

  it.each(["revoke", "cancel", "version"] as const)("stops actual purge on %s across the entry authorization await", async action => {
    let armed = false, allowed = true, entered!: () => void, release!: () => void;
    const gate = new Promise<void>(resolve => { entered = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
    const abort = new AbortController();
    const f = await ready({ authorize: async requests => { if (armed && requests.some(request => request.action === "delete")) { armed = false; entered(); await held; } return true; },
      assertPurgeInspectionCurrent: () => { if (!allowed) denied(); } });
    const { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const entry = await bound.memory.write({ ...value("Retain original"), meta: { sessionRef: session.ref } });
    let writes = 0, attempts = 0; const commit = f.host.storage.commit.bind(f.host.storage); f.host.storage.commit = async input => { attempts++; const receipt = await commit(input); writes++; return receipt; };
    armed = true;
    const pending = f.view.memory.purge(entry.ref, { selection: selected, identity: CHARACTER, expectedVersion: 1, operationId: "child", signal: abort.signal });
    await gate;
    if (action === "revoke") allowed = false;
    else if (action === "cancel") abort.abort();
    else {
      const second = await ready({}, f.root); await second.runtime.memory.hydrate([CHARACTER]);
      await second.runtime.bindMemory({ ...context, sessionRef: session.ref }).memory.update(entry.ref, { text: "Successor survives" }, { expectedVersion: 1, operationId: "successor" });
    }
    release();
    await expect(pending).rejects.toMatchObject({ code: action === "revoke" ? "MEMORY_SCOPE_DENIED" : action === "cancel" ? "CANCELLED" : "STORAGE_CONFLICT" });
    expect(writes).toBe(0); expect(attempts).toBe(action === "version" ? 1 : 0);
    expect(await bound.memory.get(entry.ref)).toMatchObject({ version: action === "version" ? 2 : 1, text: action === "version" ? "Successor survives" : "Retain original" });
  });

  it("keeps metadata coverage separate from an actual unresolved acceptance", async () => {
    const f = await ready(), { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const candidate = await bound.candidates.propose({ ...value("Pending decision"), meta: { sessionRef: session.ref } }, { expectedVersion: 0, operationId: "propose" });
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && request.expectedVersion >= 2) throw new Error("interrupted candidate completion");
      return commit(request);
    };
    await expect(bound.candidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("interrupted candidate completion");
    f.host.storage.commit = commit;
    expect((await coverage(f.view)).every(page => page.status === "covered")).toBe(true);
    const page = await f.view.previewPurge({ kind: "memory-candidate", selection: selected });
    expect(page).toMatchObject({ outcome: "partial", items: [], issues: [{ code: "STORAGE_RECONCILE_REQUIRED" }] });
    // A half-made decision no longer blocks deletion of its candidate.
    await expect(f.view.candidates.purge(candidate.ref, { selection: selected, identity: CHARACTER, expectedVersion: 1, operationId: "child" })).resolves.toBeUndefined();
  });

  it("rejects thenable current permission before scanning", async () => {
    const f = await ready({ assertPurgeInspectionCurrent: () => Promise.resolve() });
    await f.runtime.memory.write(value("Retain original")); let scans = 0;
    const list = f.host.storage.list.bind(f.host.storage); f.host.storage.list = async q => { scans++; return list(q); };
    await expect(f.view.verifyPurgeCoverage({ operationId: "delete", knownScopes: [CHARACTER] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" }); expect(scans).toBe(0);
  });


  it.each(["memory", "memory-candidate"] as const)("rechecks current after the actual %s removal await and preserves retry proof", async kind => {
    let allowed = true;
    const f = await ready({ assertPurgeInspectionCurrent: () => { if (!allowed) denied(); } });
    const { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const input = { ...value("Original"), meta: { sessionRef: session.ref } };
    const entry = kind === "memory" ? await bound.memory.write(input) : await bound.candidates.propose(input, { expectedVersion: 0, operationId: "propose" });
    const remove = f.host.storage.remove.bind(f.host.storage); let removals = 0;
    f.host.storage.remove = async request => { const result = await remove(request); removals++; allowed = false; return result; };
    const options = { identity: CHARACTER, selection: selected, expectedVersion: 1, operationId: "original-child" };
    const purge = () => entry.ref.kind === "memory" ? f.view.memory.purge(entry.ref, options) : f.view.candidates.purge(entry.ref, options);
    await expect(purge()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" }); expect(removals).toBe(1);
    allowed = true; f.host.storage.remove = remove;
    expect(await preview(f.view, selected, kind)).toEqual([]);
    await purge(); expect(removals).toBe(1);
  });

});
