import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, type MemoryAuthority, type MemoryMeta, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.purge-preview", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "project-one" }, OTHER = { scope: "project" as const, owner: "project-two" };
const PERSONAL = { scope: "user" as const, owner: "person" };
const DOTTED = { scope: "project" as const, owner: "review.project" };
const context = { consumer: "test-person", currentScene: "coding", purpose: "management" } as const;
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function ready(options: { root?: string; authority?: Partial<MemoryAuthority> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-purge-preview-"));
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER, PERSONAL, DOTTED], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const memory = { ...fixture.config.memory, limits: { maxPageItems: 3, maxScanRecords: 3 },
    taxonomy: { ...fixture.config.memory.taxonomy, lifecycles: { values: [...fixture.config.memory.taxonomy.lifecycles.values,
      { id: "conversation", label: "Conversation", retention: "session" as const }], default: "long-term" } } };
  const runtime = await createRuntime({ app: APP, host, config: { memory }, memoryAuthority: {
    ...fixture.memoryAuthority, ...options.authority,
  }, memorySources: { resolve: async request => request.refs.map(ref => ({ ...ref, text: "Private original source",
    speaker: { kind: "person" as const, id: "person" }, derivation: "original" as const, occurredAtMs: 1 })), check: async () => true } });
  runtimes.push(runtime);
  return { root, host, runtime, view: runtime.bindMemory(context) };
}
const input = (text: string, meta?: MemoryMeta) => ({ ...OWNER, text, origin: "person", ...(meta === undefined ? {} : { meta }) });
function barrier() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  return { enter, release, entered, held };
}

describe("online body-free purge preview on real Node storage", () => {
  it("finds raw Session originals after purge without granting ordinary reads or offline maintenance", async () => {
    let adoption = 0;
    const f = await ready({ authority: { authorizeAdoption: async () => { adoption++; return false; } } });
    const session = await f.runtime.sessions.create(), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const meta = { classification: { scenes: ["coding"], lifecycle: "conversation" } };
    const original = await bound.memory.write(input("Private formal body", meta));
    const candidate = await bound.candidates.propose({ ...input("Private candidate body", meta), sources: [{ eventId: "event", version: "3" }] }, { expectedVersion: 0, operationId: "propose" });
    const other = await f.runtime.memory.write({ ...OTHER, text: "Keep other owner", origin: "person" });
    await session.purge(await session.previewPurge());
    expect((await f.runtime.memory.page(OWNER)).items).toEqual([]);
    expect(await f.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    const commit = f.host.storage.commit.bind(f.host.storage); let writes = 0;
    f.host.storage.commit = async value => { writes++; return commit(value); };
    const page = await f.view.previewPurge({ kind: "memory", ...OWNER });
    const candidates = await f.view.previewPurge({ kind: "memory-candidate", ...OWNER });
    expect(page).toMatchObject({ outcome: "completed", exhausted: true, issues: [], items: [{ kind: "memory", ref: original.ref,
      expectedVersion: 1, identity: OWNER, state: "active", sessionRef: session.ref }] });
    expect(candidates.items).toEqual([{ kind: "memory-candidate", ref: candidate.ref, expectedVersion: 1, identity: OWNER,
      state: "pending", sessionRef: session.ref, sources: [{ eventId: "event", version: "3" }] }]);
    expect(JSON.stringify([page, candidates])).not.toMatch(/Private|origin|meta|text|speaker/);
    expect(writes).toBe(0); expect(adoption).toBe(0);
    await expect(f.view.memory.get(original.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(f.view.memory.purge(original.ref, { identity: OWNER, expectedVersion: 2, operationId: "wrong" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await f.view.memory.purge(original.ref, { identity: OWNER, expectedVersion: 1, operationId: "fixed-original" });
    await f.view.candidates.purge(candidate.ref, { identity: OWNER, expectedVersion: 1, operationId: "fixed-candidate" });
    await f.runtime.shutdown(); const reopened = await ready({ root: f.root });
    for (const kind of ["memory", "memory-candidate"] as const)
      expect(await reopened.view.previewPurge({ kind, ...OWNER })).toEqual({ outcome: "completed", exhausted: true, items: [], issues: [] });
    await reopened.runtime.memory.hydrate([OTHER]);
    expect((await reopened.runtime.memory.get(other.ref))?.text).toBe("Keep other owner");
  });

  it("uses delete independently from manage-read, but scope denial performs no storage reads", async () => {
    let read = true, remove = true, scope = true;
    const f = await ready({ authority: {
      authorize: async requests => requests.every(request => request.action === "manage-read" ? read : request.action === "delete" ? remove : true),
      authorizeManagement: async () => ({ allowed: scope }),
    } });
    const entry = await f.runtime.memory.write(input("Not disclosed")); read = false;
    expect((await f.view.previewPurge({ ...OWNER, kind: "memory" })).items[0]?.ref).toEqual(entry.ref);
    await expect(f.runtime.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    read = true; remove = false;
    await expect(f.view.previewPurge({ ...OWNER, kind: "memory" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    scope = false; let scans = 0, bodies = 0;
    const list = f.host.storage.list.bind(f.host.storage), secure = f.host.storage.readSecure.bind(f.host.storage);
    f.host.storage.list = async request => { scans++; return list(request); };
    f.host.storage.readSecure = async request => { bodies++; return secure(request); };
    await expect(f.view.previewPurge({ ...OWNER, kind: "memory" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect([scans, bodies]).toEqual([0, 0]);
    await expect(f.runtime.bindMemory({ ...context, purpose: "task" }).previewPurge({ ...OWNER, kind: "memory" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("preserves exact states, records missing candidate sources as unknown, and bounds continuation", async () => {
    const f = await ready();
    const active = await f.runtime.memory.write(input("active"));
    const paused = await f.runtime.memory.write(input("paused"));
    await f.runtime.memory.pause(paused.ref, "review", { expectedVersion: 1, operationId: "pause" });
    const disabled = await f.runtime.memory.write(input("disabled"));
    await f.runtime.memory.disable(disabled.ref, "person", { expectedVersion: 1, operationId: "disable" });
    const removed = await f.runtime.memory.write(input("removed"));
    await f.runtime.memory.remove(removed.ref, { expectedVersion: 1, operationId: "remove" });
    const pending = await f.runtime.memoryCandidates.propose(input("suggestion"), { expectedVersion: 0, operationId: "suggest" });
    const candidatePage = await f.view.previewPurge({ ...OWNER, kind: "memory-candidate" });
    expect(candidatePage.items).toEqual([{ kind: "memory-candidate", ref: pending.ref, identity: OWNER, expectedVersion: 1, state: "pending", sources: null }]);
    let cursor: string | undefined; const states: string[] = [], ids: string[] = [];
    do {
      const page = await f.view.previewPurge({ ...OWNER, kind: "memory", limit: 1, ...(cursor ? { cursor } : {}) });
      expect(page.items).toHaveLength(1); expect(page.outcome).toBe("completed");
      states.push(page.items[0]!.state); ids.push(page.items[0]!.ref.id); cursor = page.cursor;
      if (cursor) {
        const old = JSON.parse(cursor);
        expect(JSON.parse(old.query).version).toBe(2);
        old.query = JSON.stringify({ ...JSON.parse(old.query), version: 1 });
        await expect(f.view.previewPurge({ ...OWNER, kind: "memory", cursor: JSON.stringify(old) })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
        for (const request of [{ ...OTHER, kind: "memory" as const }, { ...OWNER, kind: "memory-candidate" as const }])
          await expect(f.view.previewPurge({ ...request, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
        await expect(f.view.previewAdoptionCleanup({ ...OWNER, kind: "memory", cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
        await expect(f.runtime.bindMemory({ ...context, consumer: "other" }).previewPurge({ ...OWNER, kind: "memory", cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      } else expect(page.exhausted).toBe(true);
    } while (cursor);
    expect(states.sort()).toEqual(["active", "disabled", "paused", "tombstoned"]);
    expect(new Set(ids).size).toBe(4); expect(ids).toContain(active.ref.id);
    await expect(f.view.previewPurge({ ...OWNER, kind: "memory", limit: 4 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("reports a real unsettled candidate reservation without purging or completing it", async () => {
    const f = await ready(), candidate = await f.runtime.memoryCandidates.propose(input("Unsettled original"), { expectedVersion: 0, operationId: "propose" });
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && request.secureBody
        && JSON.parse(new TextDecoder().decode(request.secureBody)).state === "accepted") throw new Error("injected candidate completion failure");
      return commit(request);
    };
    await expect(f.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("injected candidate completion failure");
    f.host.storage.commit = commit;
    const before = (await f.runtime.store.list({ kind: "memory-candidates" })).records;
    expect(await f.view.previewPurge({ ...OWNER, kind: "memory-candidate" })).toEqual({ outcome: "partial", exhausted: true,
      items: [], issues: [{ code: "STORAGE_RECONCILE_REQUIRED" }] });
    expect((await f.runtime.store.list({ kind: "memory-candidates" })).records).toEqual(before);
    expect((await f.runtime.memory.list(OWNER))).toHaveLength(1);
  });

  it.each(["version", "session-aba", "cancel", "revoke", "scope-revoke"] as const)("does not refresh or disclose the page after %s at its final gate", async change => {
    const gate = barrier(), abort = new AbortController(); let checks = 0, granted = true, scopeGranted = true;
    const f = await ready({ authority: {
      authorizeManagement: async () => { if (++checks === 2) { gate.enter(); await gate.held; } return { allowed: scopeGranted }; },
      authorize: async () => granted,
      assertCurrent: () => { if (!granted) throw createPrologueError("MEMORY_SCOPE_DENIED", "Revoked"); },
    } });
    const session = await f.runtime.sessions.create(), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
    const original = await bound.memory.write(input("Original body", { classification: { scenes: ["coding"], lifecycle: "conversation" } }));
    const promise = f.view.previewPurge({ ...OWNER, kind: "memory", signal: abort.signal });
    await gate.entered;
    if (change === "session-aba") { await session.archive(); await session.restore(); }
    if (change === "version") {
      const second = await ready({ root: f.root }); await second.runtime.memory.hydrate([OWNER]);
      await second.runtime.bindMemory({ ...context, sessionRef: session.ref }).memory.update(original.ref, { text: "Successor body" }, { expectedVersion: 1, operationId: "successor" });
    }
    if (change === "cancel") abort.abort();
    if (change === "revoke") granted = false;
    if (change === "scope-revoke") scopeGranted = false;
    gate.release();
    if (change === "cancel") expect(await promise).toEqual({ outcome: "cancelled", exhausted: false, items: [], issues: [] });
    else await expect(promise).rejects.toMatchObject({ code: change === "version" ? "STORAGE_CONFLICT" : "MEMORY_SCOPE_DENIED" });
    granted = true; scopeGranted = true;
    const after = await f.view.previewPurge({ ...OWNER, kind: "memory" });
    expect(after.items[0]?.expectedVersion).toBe(change === "version" ? 2 : 1);
  });

  it("does not disguise unsupported or damaged stored rows as an exhausted complete owner", async () => {
    const f = await ready();
    const good = await f.runtime.memory.write(input("Good original"));
    // These decoder fixtures use the public Store; ordinary Memory writes cannot create an unknown shape or corrupt row.
    for (const [id, shape, value] of [["future", 999, {}], ["broken", 8, { text: "Private damaged body" }]] as const)
      await f.runtime.store.commit({ kind: "memories", id: `owner.project-project-one.${id}.v1`, expectedVersion: 0,
        metadata: { scope: "owner.project-project-one", rowId: id, version: 1, state: "active", shape }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    let cursor: string | undefined; const codes: string[] = [], refs: string[] = [];
    do {
      const page = await f.view.previewPurge({ ...OWNER, kind: "memory", limit: 1, ...(cursor ? { cursor } : {}) });
      expect(JSON.stringify(page)).not.toContain("Private damaged body");
      if (page.issues.length) expect(page.outcome).toBe("partial");
      codes.push(...page.issues.map(issue => issue.code)); refs.push(...page.items.map(item => item.ref.id)); cursor = page.cursor;
    } while (cursor);
    expect(codes.sort()).toEqual(["MEMORY_NOT_ACCEPTED", "REGISTRY_SHAPE_AHEAD"]);
    expect(refs).toEqual([good.ref.id]);
    const session = await f.runtime.sessions.create();
    const filtered = await f.view.previewPurge({ ...OWNER, kind: "memory", sessionRef: session.ref });
    expect(filtered).toMatchObject({ outcome: "partial", exhausted: true, items: [] });
    expect(filtered.issues.map(issue => issue.code).sort()).toEqual(codes.sort());
  });

  it("finds a strict legacy missing-Session identity without adopting it or disclosing its body", async () => {
    const f = await ready(), ref = { kind: "session" as const, id: "missing-original-session", revision: 1 };
    const id = "owner.project-project-one.legacy.v1";
    const value = { id: "legacy", ...OWNER, text: "Private legacy body", origin: "person", tags: [], version: 4, tombstoned: false,
      meta: { kind: "convention", sessionRef: ref }, createdAtMs: 1, updatedAtMs: 2 };
    await f.runtime.store.commit({ kind: "memories", id, expectedVersion: 0,
      metadata: { scope: "owner.project-project-one", rowId: "legacy", version: 1, state: "active", shape: 1 }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    const before = await f.runtime.store.get({ kind: "memories", id });
    const page = await f.view.previewPurge({ ...OWNER, kind: "memory" });
    expect(page.items).toEqual([{ kind: "memory", ref: { kind: "memory", id: "legacy", revision: 1 }, expectedVersion: 4,
      identity: OWNER, state: "active", sessionRef: ref }]);
    expect(await f.runtime.store.get({ kind: "memories", id })).toEqual(before);
    expect(JSON.stringify(page)).not.toMatch(/Private|"text":|"origin":/);
  });

  it.each(["missing", "mismatched", "invalid-scope-key", "ambiguous-scope-key"] as const)("rejects a %s scope header before it can hide a canonical original", async damage => {
    const f = await ready(), session = await f.runtime.sessions.create();
    const identity = damage === "ambiguous-scope-key" ? DOTTED : OWNER;
    const entry = await f.runtime.memory.write({ ...input("Retained canonical body"), ...identity });
    const key = { kind: "memories", id: `owner.project-${identity.owner}.${entry.ref.id}.v1` };
    const record = (await f.runtime.store.get(key))!, body = await f.runtime.store.readSecure(key);
    const { scope: _scope, ...rest } = record.metadata;
    const metadata = damage === "missing" ? rest : damage === "mismatched" ? { ...rest, scope: "owner.project-project-two" }
      : damage === "invalid-scope-key" ? { ...rest, scope: "owner", rowId: `project-project-one.${entry.ref.id}` }
      : { ...rest, scope: "owner.project-review", rowId: `project.${entry.ref.id}` };
    await f.runtime.store.commit({ ...key, expectedVersion: record.version, metadata, secureBody: body });
    const read = f.host.storage.readSecure.bind(f.host.storage), commit = f.host.storage.commit.bind(f.host.storage);
    let reads = 0, writes = 0;
    f.host.storage.readSecure = async request => { reads++; return read(request); };
    f.host.storage.commit = async request => { writes++; return commit(request); };
    for (const sessionRef of [undefined, session.ref]) {
      await expect(f.view.previewPurge({ ...identity, kind: "memory", ...(sessionRef === undefined ? {} : { sessionRef }) }))
        .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    }
    expect([reads, writes]).toEqual([0, 0]);
    expect(new TextDecoder().decode(await f.runtime.store.readSecure(key))).toContain("Retained canonical body");
    // Existing offline scoped enumeration is unchanged; whole-App adoption coverage remains its separate owner.
    expect(await f.view.previewAdoptionCleanup({ ...identity, kind: "memory" }))
      .toEqual({ outcome: "completed", exhausted: true, items: [], issues: [] });
  });

  it("cancels a continuation at its original cursor before scanning and freezes input while scope authorization waits", async () => {
    const gate = barrier(); let hold = false;
    const f = await ready({ authority: { authorizeManagement: async () => { if (hold) { hold = false; gate.enter(); await gate.held; } return { allowed: true }; } } });
    await f.runtime.memory.write(input("one")); await f.runtime.memory.write(input("two"));
    const first = await f.view.previewPurge({ ...OWNER, kind: "memory", limit: 1 }); expect(first.cursor).toBeDefined();
    const abort = new AbortController(); abort.abort();
    expect(await f.view.previewPurge({ ...OWNER, kind: "memory", limit: 1, cursor: first.cursor!, signal: abort.signal }))
      .toEqual({ outcome: "cancelled", items: [], issues: [], exhausted: false, cursor: first.cursor });
    const query = { ...OWNER, owner: OWNER.owner, kind: "memory" as const, limit: 1 }; hold = true;
    const pending = f.view.previewPurge(query); await gate.entered; query.owner = OTHER.owner; gate.release();
    expect((await pending).items[0]?.identity).toEqual(OWNER);
    expect((await f.view.previewPurge({ ...OTHER, kind: "memory" })).items).toEqual([]);
  });

  it("selects only a fixed canonical personal Session without requiring unrelated delete grants or following evidence links", async () => {
    let selected = ""; const checked: string[] = [];
    const f = await ready({ authority: { authorize: async requests => requests.every(request => {
      if (request.action !== "delete") return true;
      checked.push(request.target.ref.id); return request.target.sessionRef?.id === selected;
    }) } });
    const session = await f.runtime.sessions.create(), unrelated = await f.runtime.sessions.create(); selected = session.ref.id;
    const bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref }), kept = f.runtime.bindMemory({ ...context, sessionRef: unrelated.ref });
    const meta = { classification: { scenes: ["coding"], lifecycle: "conversation" } };
    const target = await bound.memory.write({ ...PERSONAL, text: "Target", origin: "person", meta });
    const survivor = await kept.memory.write({ ...PERSONAL, text: "Unrelated", origin: "person", meta });
    const evidence = await f.runtime.memory.write({ ...PERSONAL, text: "Evidence only", origin: "person",
      meta: { evidence: [{ kind: "session", ref: session.ref.id }] } });
    const targetCandidate = await bound.candidates.propose({ ...PERSONAL, text: "Target suggestion", origin: "person", meta }, { expectedVersion: 0, operationId: "target" });
    const keptCandidate = await kept.candidates.propose({ ...PERSONAL, text: "Keep suggestion", origin: "person", meta }, { expectedVersion: 0, operationId: "keep" });
    await session.purge(await session.previewPurge());
    let cursor: string | undefined; const ids: string[] = []; let sawEmpty = false;
    do {
      const page = await f.view.previewPurge({ ...PERSONAL, kind: "memory", sessionRef: session.ref, limit: 1, ...(cursor ? { cursor } : {}) });
      expect(page.outcome).toBe("completed"); ids.push(...page.items.map(item => item.ref.id)); sawEmpty ||= page.items.length === 0;
      cursor = page.cursor;
      if (cursor) await expect(f.view.previewPurge({ ...PERSONAL, kind: "memory", sessionRef: unrelated.ref, limit: 1, cursor }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    } while (cursor);
    expect(ids).toEqual([target.ref.id]); expect(sawEmpty).toBe(true);
    const candidates = await f.view.previewPurge({ ...PERSONAL, kind: "memory-candidate", sessionRef: session.ref });
    expect(candidates.items.map(item => item.ref.id)).toEqual([targetCandidate.ref.id]);
    expect(checked.every(id => [target.ref.id, targetCandidate.ref.id].includes(id))).toBe(true);
    await f.runtime.memory.purge(target.ref, { identity: PERSONAL, expectedVersion: 1, operationId: "fixed-personal" });
    await f.runtime.memoryCandidates.purge(targetCandidate.ref, { identity: PERSONAL, expectedVersion: 1, operationId: "fixed-personal-candidate" });
    expect((await f.runtime.memory.get(survivor.ref))?.text).toBe("Unrelated");
    expect((await f.runtime.memory.get(evidence.ref))?.text).toBe("Evidence only");
    expect((await f.runtime.memoryCandidates.get(keptCandidate.ref))?.text).toBe("Keep suggestion");
  });
});
