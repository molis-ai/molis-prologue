import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryStore, createRuntime, type MemoryAuthorizationRequest, type MemoryEntry, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-state", appVersion: "0.1.0" };
const OWNER = { scope: "user" as const, owner: "alice" };
const KEY = { domain: "preferences", key: "package-manager" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function ready(options: { root?: string; atMs?: number; now?: () => number; maxTtlMs?: number; maxRevisionsPerEntry?: number; assertCurrent?: (requests: readonly MemoryAuthorizationRequest[]) => void; authorize?: (requests: readonly MemoryAuthorizationRequest[]) => Promise<boolean> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-state-"));
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  if (options.atMs !== undefined || options.now !== undefined) { const clock = host.readClock.bind(host); host.readClock = async () => ({ ...await clock(), wallTimeMs: options.now?.() ?? options.atMs! }); }
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read", "delete"]);
  const policy = { ...fixture.config.memory,
    ...(options.maxRevisionsPerEntry === undefined ? {} : { maxRevisionsPerEntry: options.maxRevisionsPerEntry }),
    ...(options.maxTtlMs === undefined ? {} : { taxonomy: { ...fixture.config.memory.taxonomy,
      lifecycles: { values: [{ id: "short-term", label: "Short term", retention: "expiry" as const }], default: "short-term" },
    } }), keyDomains: [KEY.domain], matrix: { default: {
    ...fixture.config.memory.matrix.default, ...(options.maxTtlMs === undefined ? {} : { retention: { mode: "expiry" as const, maxTtlMs: options.maxTtlMs } }), write: { keyDomains: [KEY.domain], modes: ["append", "reject", "replace"] as const },
  } } };
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy }, memoryAuthority: {
    defaultContext: fixture.memoryAuthority.defaultContext!,
    ...(options.assertCurrent === undefined ? {} : { assertCurrent: options.assertCurrent }),
    authorizeManagement: (request) => fixture.memoryAuthority.authorizeManagement!(request),
    authorizeRecall: (request) => fixture.memoryAuthority.authorizeRecall!(request),
    authorize: async (requests) => await fixture.memoryAuthority.authorize(requests) && (await options.authorize?.(requests) ?? true),
  } });
  runtimes.push(runtime);
  const task = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" });
  return { root, host, runtime, task };
}
const input = (text = "Use pnpm") => ({ ...OWNER, text, origin: "person" });
const condition = (entry: MemoryEntry, operationId: string) => ({ expectedVersion: entry.version, operationId });
async function persisted(runtime: Runtime) {
  const record = (await runtime.store.list({ kind: "memories" })).records[0]!;
  const value = JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: "memories", id: record.id })));
  return { record, value };
}

// MEM-04/15/28/29/34/40: public Runtime and real Node storage; no model calls or real Home.
describe("memory disable and explicit recovery", () => {
  it.each(["pause", "disable"] as const)("allows management %s after expiry without renewing, editing or restoring the memory", async (action) => {
    const atMs = 1_900_000_000_000, first = await ready({ atMs });
    const entry = await first.runtime.memory.write({ ...input(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create-expiring",
      meta: { expiresAtMs: atMs + 1 } });
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, atMs: atMs + 2 });
    await reopened.runtime.memory.hydrate([OWNER]);
    const stopped = await reopened.runtime.memory[action](entry.ref, "expired basis", condition(entry, "stop-expired"));
    expect(stopped).toMatchObject({ ref: entry.ref, text: entry.text, key: KEY, version: 2, meta: entry.meta });
    expect(stopped[action === "pause" ? "paused" : "disabled"]).toEqual({ reason: "expired basis", atMs: atMs + 2 });
    await reopened.runtime.shutdown();
    const third = await ready({ root: first.root, atMs: atMs + 3 });
    await third.runtime.memory.hydrate([OWNER]);
    const commit = third.host.storage.commit.bind(third.host.storage); let writes = 0;
    third.host.storage.commit = async request => { writes++; return commit(request); };
    expect(await third.runtime.memory.get(entry.ref)).toEqual(stopped);
    expect(await third.runtime.memory[action](entry.ref, "expired basis", condition(entry, "stop-expired"))).toEqual(stopped);
    expect((await third.task.memory.recall({ receiptId: `expired-${action}`, scopes: [OWNER] })).hits).toEqual([]);
    await expect(third.task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const { expiresAtMs: _expiry, ...withoutExpiry } = stopped.meta;
    for (const operation of [
      () => third.runtime.memory.resume(entry.ref, condition(stopped, "resume-expired")),
      () => third.runtime.memory.update(entry.ref, { text: "new body" }, condition(stopped, "edit-expired")),
      () => third.runtime.memory.setMeta(entry.ref, { ...stopped.meta, source: "manual" }, condition(stopped, "meta-expired")),
      () => third.runtime.memory.setMeta(entry.ref, withoutExpiry, condition(stopped, "clear-expiry")),
      () => third.runtime.memory.update(entry.ref, { text: "renewed body", meta: { ...stopped.meta, expiresAtMs: atMs + 100_000 } }, condition(stopped, "renew-expiry")),
      () => third.runtime.memory.write({ ...input("new keyed body"), mode: "replace", ref: entry.ref, key: KEY,
        ...condition(stopped, "replace-expired"), tags: [...stopped.tags], meta: stopped.meta }),
    ]) await expect(operation()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    expect((await persisted(third.runtime)).value).toMatchObject({ version: 2, meta: { expiresAtMs: atMs + 1 } });
    expect(await third.runtime.memory.get(entry.ref)).toEqual(stopped);
  });

  it("refuses clearing or extending the original expiry before a deactivation has happened", async () => {
    const first = await ready({ atMs: 1_900_000_000_000 });
    const entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: 1_900_000_000_001 } });
    await first.runtime.shutdown();
    const current = await ready({ root: first.root, atMs: 1_900_000_000_002 });
    await current.runtime.memory.hydrate([OWNER]);
    const commit = current.host.storage.commit.bind(current.host.storage); let writes = 0;
    current.host.storage.commit = async request => { writes++; return commit(request); };
    const { expiresAtMs: _expiry, ...withoutExpiry } = entry.meta;
    await expect(current.runtime.memory.setMeta(entry.ref, withoutExpiry, condition(entry, "remove-expiry")))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(current.runtime.memory.update(entry.ref, { text: "renewed", meta: { ...entry.meta, expiresAtMs: 1_900_000_100_000 } }, condition(entry, "renew-expiry")))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0); expect(await current.runtime.memory.get(entry.ref)).toEqual(entry);
  });

  it.each(["pause", "disable"] as const)("keeps current save permission and CAS for expired %s", async (action) => {
    let allowed = true;
    const first = await ready({ atMs: 1_900_000_000_000 });
    const entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: 1_900_000_000_001 } });
    await first.runtime.shutdown();
    const current = await ready({ root: first.root, atMs: 1_900_000_000_002,
      authorize: async requests => requests.every(request => request.action !== "save" || allowed) });
    await current.runtime.memory.hydrate([OWNER]);
    const commit = current.host.storage.commit.bind(current.host.storage); let writes = 0;
    current.host.storage.commit = async request => { writes++; return commit(request); };
    allowed = false;
    await expect(current.runtime.memory[action](entry.ref, "expiry", condition(entry, "denied"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    allowed = true;
    const outsider = current.runtime.bindMemory({ consumer: "other-person", currentScene: "coding", purpose: "management" });
    await expect(outsider.memory[action](entry.ref, "expiry", condition(entry, "foreign"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(current.task.memory[action](entry.ref, "expiry", condition(entry, "task"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const aborted = new AbortController(); aborted.abort();
    await expect(current.runtime.memory[action](entry.ref, "expiry", { ...condition(entry, "cancelled"), signal: aborted.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(writes).toBe(0); expect(await current.runtime.memory.get(entry.ref)).toEqual(entry);
    const stopped = await current.runtime.memory[action](entry.ref, "expiry", condition(entry, "allowed"));
    expect(writes).toBe(1);
    await expect(current.runtime.memory[action](entry.ref, "stale", condition(entry, "stale"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(writes).toBe(1); expect((await persisted(current.runtime)).value.version).toBe(stopped.version);
  });

  it.each(["cancel", "revoke"] as const)("rechecks %s at the final expired-disable commit guard", async (failure) => {
    let allowed = true;
    const first = await ready({ atMs: 1_900_000_000_000 });
    const entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: 1_900_000_000_001 } });
    await first.runtime.shutdown();
    const current = await ready({ root: first.root, atMs: 1_900_000_000_002, authorize: async () => allowed });
    await current.runtime.memory.hydrate([OWNER]);
    const controller = new AbortController(), get = current.host.storage.get.bind(current.host.storage), commit = current.host.storage.commit.bind(current.host.storage);
    let reads = 0, writes = 0;
    current.host.storage.get = async request => {
      const row = await get(request);
      if (request.kind.endsWith("~memories") && ++reads === 3) {
        if (failure === "cancel") controller.abort(); else allowed = false;
      }
      return row;
    };
    current.host.storage.commit = async request => { writes++; return commit(request); };
    await expect(current.runtime.memory.disable(entry.ref, "expired", { ...condition(entry, "expired-final"), signal: controller.signal }))
      .rejects.toMatchObject({ code: failure === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    expect(reads).toBeGreaterThanOrEqual(3); expect(writes).toBe(0); allowed = true;
    expect(await current.runtime.memory.get(entry.ref)).toEqual(entry);
    expect((await persisted(current.runtime)).value.version).toBe(1);
  });

  it("disables without deleting the body, blocks task use and restores only by explicit resume", async () => {
    const { runtime, task } = await ready();
    const entry = await runtime.memory.write(input());
    const recall = await task.memory.recall({ receiptId: "memory-state-lifecycle-recall-1", scopes: [OWNER] });
    const disabled = await runtime.memory.disable(entry.ref, "person opted out", condition(entry, "disable"));
    expect(disabled).toMatchObject({ text: entry.text, tombstoned: false, version: 2, disabled: { reason: "person opted out" } });
    expect(disabled.paused).toBeUndefined();
    expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
    await expect(task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(task.memory.getMany([entry.ref])).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await task.memory.list(OWNER)).toEqual([]);
    expect((await task.memory.recall({ receiptId: "memory-state-lifecycle-recall-2", scopes: [OWNER] })).hits).toEqual([]);
    await expect(task.memory.toContextItems(recall, 1000)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const resumed = await runtime.memory.resume(entry.ref, condition(disabled, "resume"));
    expect(resumed.disabled).toBeUndefined();
    expect((await task.memory.get(entry.ref))?.text).toBe(entry.text);
  });

  // A replay must ask exactly what its first call asked, whatever the entry's state was before it: the operation keeps that state.
  it.each([
    { start: "active", action: "pause", paused: false, disabled: false },
    { start: "active", action: "disable", paused: false, disabled: false },
    { start: "paused", action: "pause", paused: true, disabled: false },
    { start: "paused", action: "disable", paused: true, disabled: false },
    { start: "disabled", action: "disable", paused: false, disabled: true },
  ] as const)("MEM-20 a replayed $action of a $start memory asks the Authority its first question, before and after reopening", async ({ start, action, paused, disabled }) => {
    const asked: MemoryAuthorizationRequest[] = [];
    const record = async (requests: readonly MemoryAuthorizationRequest[]) => {
      asked.push(...requests.filter(request => request.action === "save" && request.before !== undefined
        && (request.target.paused || request.target.disabled) && request.target.version > 1 + (start === "active" ? 0 : 1)));
      return true;
    };
    const first = await ready({ authorize: record });
    const entry = await first.runtime.memory.write(input());
    const from = start === "active" ? entry : await first.runtime.memory[start === "paused" ? "pause" : "disable"](entry.ref, "earlier", condition(entry, "earlier"));
    const stopped = await first.runtime.memory[action](entry.ref, "person opted out", condition(from, "stop"));
    const original = asked.splice(0);
    expect(original.length).toBeGreaterThan(0);
    expect(original[0]!.before).toMatchObject({ version: from.version, paused, disabled });
    const replayedOn = async (runtime: Runtime) => {
      expect(await runtime.memory[action](entry.ref, "person opted out", condition(from, "stop"))).toEqual(stopped);
      const replay = asked.splice(0);
      expect(replay.length).toBeGreaterThan(0);
      for (const request of replay) { expect(request.target).toEqual(original[0]!.target); expect(request.before).toEqual(original[0]!.before); }
    };
    await replayedOn(first.runtime);
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, authorize: record });
    await reopened.runtime.memory.hydrate([OWNER]);
    await replayedOn(reopened.runtime);
  });

  it("a stored pause written before operations kept the earlier state replays without before", async () => {
    const asked: MemoryAuthorizationRequest[] = [];
    const record = async (requests: readonly MemoryAuthorizationRequest[]) => { asked.push(...requests.filter(request => request.action === "save" && request.target.paused)); return true; };
    const first = await ready({ authorize: record });
    const entry = await first.runtime.memory.write(input());
    const paused = await first.runtime.memory.pause(entry.ref, "review", condition(entry, "pause"));
    const { record: row, value } = await persisted(first.runtime);
    expect(value.lastOperation).toMatchObject({ kind: "pause", before: { paused: false, disabled: false } });
    const { before: _before, ...older } = value.lastOperation;
    await first.runtime.store.commit({ kind: "memories", id: row.id, expectedVersion: row.version,
      metadata: row.metadata, secureBody: new TextEncoder().encode(JSON.stringify({ ...value, lastOperation: older })) });
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, authorize: record });
    await reopened.runtime.memory.hydrate([OWNER]);
    asked.length = 0;
    expect(await reopened.runtime.memory.pause(entry.ref, "review", condition(entry, "pause"))).toEqual(paused);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every(request => request.before === undefined)).toBe(true);
  });

  // The stored earlier state is read strictly: only on pause or disable, exactly two booleans, and never a state no entry can have.
  it.each([
    { name: "the untampered disable after a pause loads", tamper: null },
    { name: "before on another operation kind", tamper: (op: Record<string, unknown>) => ({ ...op, kind: "update" }) },
    { name: "an extra key", tamper: (op: Record<string, unknown>) => ({ ...op, before: { paused: true, disabled: false, extra: true } }) },
    { name: "a missing key", tamper: (op: Record<string, unknown>) => ({ ...op, before: { paused: true } }) },
    { name: "a value that is not a boolean", tamper: (op: Record<string, unknown>) => ({ ...op, before: { paused: "yes", disabled: false } }) },
    { name: "before that is not an object", tamper: (op: Record<string, unknown>) => ({ ...op, before: null }) },
    { name: "a pause recorded as already disabled", tamper: (op: Record<string, unknown>) => ({ ...op, kind: "pause", before: { paused: false, disabled: true } }) },
    { name: "an entry both paused and disabled", tamper: (op: Record<string, unknown>) => ({ ...op, before: { paused: true, disabled: true } }) },
  ])("reading a stored disable: $name", async ({ tamper }) => {
    const first = await ready();
    const entry = await first.runtime.memory.write(input());
    const paused = await first.runtime.memory.pause(entry.ref, "review", condition(entry, "pause"));
    const disabled = await first.runtime.memory.disable(entry.ref, "decision", condition(paused, "disable"));
    const { record: row, value } = await persisted(first.runtime);
    expect(value.lastOperation).toMatchObject({ kind: "disable", before: { paused: true, disabled: false } });
    if (tamper !== null) await first.runtime.store.commit({ kind: "memories", id: row.id, expectedVersion: row.version, metadata: row.metadata,
      secureBody: new TextEncoder().encode(JSON.stringify({ ...value, lastOperation: tamper(value.lastOperation) })) });
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root });
    const read = (async () => { await reopened.runtime.memory.hydrate([OWNER]); return reopened.runtime.memory.get(entry.ref); })();
    if (tamper === null) expect(await read).toEqual(disabled);
    else await expect(read).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("replaces paused with disabled, retains it across edits and keyed replacement, and reopens unchanged", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...input(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create" });
    const paused = await first.runtime.memory.pause(entry.ref, "basis under review", condition(entry, "pause"));
    const disabled = await first.runtime.memory.disable(entry.ref, "person opted out", condition(paused, "disable"));
    expect(disabled.paused).toBeUndefined();
    expect(disabled.disabled).toEqual({ reason: "person opted out", atMs: disabled.updatedAtMs });
    await expect(first.runtime.memory.pause(entry.ref, "do not downgrade", condition(disabled, "pause-again")))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const edited = await first.runtime.memory.update(entry.ref, { text: "Use npm" }, condition(disabled, "edit"));
    const classified = await first.runtime.memory.setMeta(entry.ref, { ...edited.meta, source: "manual" }, condition(edited, "meta"));
    const replaced = await first.runtime.memory.write({ ...input("Use bun"), mode: "replace", ref: entry.ref, key: KEY,
      ...condition(classified, "replace"), tags: [], meta: classified.meta });
    for (const changed of [edited, classified, replaced]) {
      expect(changed.disabled).toEqual(disabled.disabled);
      expect(changed.paused).toBeUndefined();
      expect(changed.ref).toEqual(entry.ref);
      expect(changed.key).toEqual(KEY);
    }
    const reopened = await ready({ root: first.root });
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memory.get(entry.ref)).toEqual(replaced);
    expect((await persisted(reopened.runtime)).record.metadata.shape).toBe(9);
    const resumed = await reopened.runtime.memory.resume(entry.ref, condition(replaced, "resume"));
    expect(resumed).toMatchObject({ version: 7, key: KEY, text: "Use bun" });
    expect(resumed.disabled).toBeUndefined();
    expect((await reopened.task.memory.get(entry.ref))?.ref).toEqual(entry.ref);
  });

  it("filters each real state and freezes batch disable/resume without expanding to later records", async () => {
    const { runtime } = await ready();
    const a = await runtime.memory.write(input("Active A")), b = await runtime.memory.write(input("Active B"));
    const preview = await runtime.memory.preview({ ...OWNER, items: [
      { ref: a.ref, ...condition(a, "disable-a"), mutation: { kind: "disable", reason: "person decision" } },
    ] });
    const later = await runtime.memory.write(input("Later"));
    expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "completed", version: 2 }]);
    await runtime.memory.pause(b.ref, "review basis", condition(b, "pause-b"));
    for (const [state, expected] of [["active", later.ref], ["paused", b.ref], ["disabled", a.ref]] as const) {
      const page = await runtime.memory.page({ ...OWNER, filter: { states: [state] } });
      expect(page.items.map((entry) => entry.ref)).toEqual([expected]);
      expect(page.total).toEqual({ kind: "exact", value: 1 });
    }
    const disabled = (await runtime.memory.get(a.ref))!;
    const restore = await runtime.memory.preview({ ...OWNER, items: [{ ref: a.ref, ...condition(disabled, "resume-a"), mutation: { kind: "resume" } }] });
    expect((await runtime.memory.mutateBatch({ preview: restore })).results).toMatchObject([{ status: "completed", version: 3 }]);
    expect((await runtime.memory.page({ ...OWNER, filter: { states: ["disabled"] } })).total).toEqual({ kind: "exact", value: 0 });
  });

  it.each(["expiry", "revocation"] as const)("refuses resume after %s without changing the stored version", async (failure) => {
    let allowed = true;
    const { host, runtime } = await ready({ authorize: async () => allowed });
    const clock = host.readClock.bind(host); let now = (await clock()).wallTimeMs;
    host.readClock = async () => ({ ...await clock(), wallTimeMs: now });
    const entry = await runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 60_000 } });
    const disabled = await runtime.memory.disable(entry.ref, "hold", condition(entry, "disable"));
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (request) => { writes += 1; return commit(request); };
    if (failure === "expiry") now += 60_001; else allowed = false;
    await expect(runtime.memory.resume(entry.ref, condition(disabled, "resume"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    allowed = true;
    expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
    expect((await persisted(runtime)).value.version).toBe(2);
  });

  it("rejects empty or oversized reasons before writing and freezes a valid reason in the record", async () => {
    const { runtime, host } = await ready(), entry = await runtime.memory.write(input());
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (request) => { writes += 1; return commit(request); };
    for (const reason of ["", " ", "x".repeat(201)]) {
      await expect(runtime.memory.disable(entry.ref, reason, condition(entry, "invalid"))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    }
    expect(writes).toBe(0);
    expect(await runtime.memory.get(entry.ref)).toEqual(entry);
    const disabled = await runtime.memory.disable(entry.ref, "x".repeat(200), condition(entry, "valid"));
    expect(Object.isFrozen(disabled.disabled)).toBe(true);
    expect(disabled.disabled?.reason).toHaveLength(200);
  });

  it.each(["cancel", "revoke"] as const)("rechecks %s after asynchronous Registry preparation and before dispatch", async (failure) => {
    let allowed = true;
    const { runtime, host } = await ready({ authorize: async () => allowed });
    const entry = await runtime.memory.write(input());
    const disabled = await runtime.memory.disable(entry.ref, "hold", condition(entry, "disable"));
    const controller = new AbortController(), get = host.storage.get.bind(host.storage), commit = host.storage.commit.bind(host.storage);
    let reads = 0, writes = 0;
    host.storage.get = async (request) => {
      const row = await get(request);
      if (request.kind.endsWith("~memories") && ++reads === 3) {
        if (failure === "cancel") controller.abort(); else allowed = false;
      }
      return row;
    };
    host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(runtime.memory.resume(entry.ref, { ...condition(disabled, "resume"), signal: controller.signal }))
      .rejects.toMatchObject({ code: failure === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    expect(reads).toBeGreaterThanOrEqual(3); expect(writes).toBe(0);
    allowed = true;
    expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
  });

  it("preserves the winning disable when an overlapping edit tries to commit its old version", async () => {
    const first = await ready(), entry = await first.runtime.memory.write(input());
    const second = await ready({ root: first.root });
    await second.runtime.memory.hydrate([OWNER]);
    expect(await second.runtime.memory.get(entry.ref)).toEqual(entry);
    let release!: () => void, arrive!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const reached = new Promise<void>((resolve) => { arrive = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) { arrive(); await waiting; } return commit(request); };
    const stale = first.runtime.memory.update(entry.ref, { text: "stale body" }, condition(entry, "stale"));
    const rejected = expect(stale).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    let winner!: MemoryEntry;
    try { await reached; winner = await second.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable")); }
    finally { release(); }
    await rejected;
    await expect(second.runtime.memory.resume(entry.ref, condition(entry, "stale-resume"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    const reopened = await ready({ root: first.root });
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memory.get(entry.ref)).toEqual(winner);
  });

  it("keeps an unknown committed disable, reopens to reconcile it, and does not repeat a completed resume", async () => {
    const first = await ready(), entry = await first.runtime.memory.write(input());
    const commit = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage);
    let lost = false;
    first.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (request.kind.endsWith("~memories")) { lost = true; throw new Error("Lost state receipt"); }
      return receipt;
    };
    first.host.storage.get = async (request) => { if (lost && request.kind.endsWith("~memories")) throw new Error("Reconciliation unavailable"); return get(request); };
    await expect(first.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable"))).rejects.toThrow("Reconciliation unavailable");
    const reopened = await ready({ root: first.root });
    await reopened.runtime.memory.hydrate([OWNER]);
    const secondCommit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
    reopened.host.storage.commit = async (request) => { writes += 1; return secondCommit(request); };
    const disabled = await reopened.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable"));
    expect(disabled).toMatchObject({ text: entry.text, version: 2, disabled: { reason: "person decision" } });
    expect(writes).toBe(0);
    await expect(reopened.runtime.memory.disable(entry.ref, "changed decision", condition(entry, "disable"))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const resumed = await reopened.runtime.memory.resume(entry.ref, condition(disabled, "resume"));
    expect(await reopened.runtime.memory.resume(entry.ref, condition(disabled, "resume"))).toEqual(resumed);
    expect(writes).toBe(1);
    await expect(reopened.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  });

  it("reports a committed disable when cancellation arrives with its receipt", async () => {
    const { runtime, host } = await ready(), entry = await runtime.memory.write(input());
    const controller = new AbortController(), commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (request.kind.endsWith("~memories")) { writes += 1; controller.abort(); }
      return receipt;
    };
    const disabled = await runtime.memory.disable(entry.ref, "person decision", { ...condition(entry, "disable"), signal: controller.signal });
    expect(controller.signal.aborted).toBe(true);
    expect(writes).toBe(1);
    expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
    expect((await persisted(runtime)).value).toMatchObject({ version: 2, disabled: { reason: "person decision" } });
  });

  it.each(["remove", "purge"] as const)("%s erases the disabled reason and cannot be resumed", async (action) => {
    const { runtime } = await ready();
    const entry = await runtime.memory.write(input("private body"));
    const disabled = await runtime.memory.disable(entry.ref, "private reason", condition(entry, "disable"));
    await runtime.memory[action](entry.ref, condition(disabled, action));
    expect(await runtime.memory.get(entry.ref)).toBeUndefined();
    await expect(runtime.memory.resume(entry.ref, { expectedVersion: 3, operationId: "resume-deleted" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_FOUND" });
    const row = (await runtime.store.list({ kind: "memories" })).records[0]!;
    if (action === "purge") await expect(runtime.store.readSecure({ kind: "memories", id: row.id })).rejects.toBeDefined();
    else {
      const { value } = await persisted(runtime);
      expect(value.disabled).toBeUndefined(); expect(value.paused).toBeUndefined();
      expect(JSON.stringify(value)).not.toContain("private");
    }
  });

  it.each(["old-shape-disabled", "old-shape-command", "both-states", "empty-reason", "long-reason", "future-shape"] as const)("rejects %s on disk without rewriting it", async (variant) => {
    const first = await ready(), entry = await first.runtime.memory.write(input());
    await first.runtime.memory.disable(entry.ref, "decision", condition(entry, "disable"));
    const { record, value } = await persisted(first.runtime);
    if (variant === "old-shape-command") delete value.disabled;
    if (variant === "both-states") value.paused = { reason: "review", atMs: value.updatedAtMs };
    if (variant === "empty-reason") value.disabled.reason = " ";
    if (variant === "long-reason") value.disabled.reason = "x".repeat(201);
    const shape = variant.startsWith("old-shape") ? 5 : variant === "future-shape" ? 99 : 6;
    const written = await first.runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
      metadata: { ...record.metadata, shape }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    const reopened = await ready({ root: first.root }), commit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
    reopened.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(reopened.runtime.memory.hydrate([OWNER])).rejects.toMatchObject({ code: variant === "future-shape" ? "REGISTRY_SHAPE_AHEAD" : "MEMORY_NOT_ACCEPTED" });
    expect(writes).toBe(0);
    expect((await reopened.runtime.store.get({ kind: "memories", id: record.id }))?.version).toBe(written.version);
  });

  it("reads existing shape5 state and writes the first disable as the current shape9", async () => {
    const first = await ready(), entry = await first.runtime.memory.write(input());
    const paused = await first.runtime.memory.pause(entry.ref, "review", condition(entry, "pause"));
    const { record, value } = await persisted(first.runtime);
    await first.runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
      metadata: { ...record.metadata, shape: 5 }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    const reopened = await ready({ root: first.root });
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memory.get(entry.ref)).toEqual(paused);
    const disabled = await reopened.runtime.memory.disable(entry.ref, "decision", condition(paused, "disable"));
    expect(disabled.paused).toBeUndefined();
    expect((await persisted(reopened.runtime)).record.metadata.shape).toBe(9);
  });
});


describe("explicit expired memory renewal", () => {
  it.each(["active", "paused", "disabled"] as const)("renews the original %s entry, preserves its fields and replays after restart", async (state) => {
    let now = 1_900_000_000_000;
    const first = await ready({ now: () => now });
    let entry = await first.runtime.memory.write({ ...input(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create",
      tags: ["original"], meta: { expiresAtMs: now + 1, source: "manual", basis: "explicit", approvedBy: { by: "person" } } });
    if (state !== "active") entry = await first.runtime.memory[state === "paused" ? "pause" : "disable"](entry.ref, "person choice", condition(entry, "state"));
    if (state === "active") {
      const { record, value } = await persisted(first.runtime);
      await first.runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
        metadata: { ...record.metadata, shape: 7 }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    }
    now += 2;
    expect((await first.task.memory.recall({ receiptId: "before-renewal", scopes: [OWNER] })).hits).toEqual([]);
    const expiresAtMs = now + 1000, options = condition(entry, "renew");
    const renewed = await first.runtime.memory.renew(entry.ref, expiresAtMs, options);
    expect(renewed).toEqual({ ...entry, version: entry.version + 1, updatedAtMs: now, meta: { ...entry.meta, expiresAtMs } });
    if (state === "active") expect(await first.task.memory.get(entry.ref)).toEqual(renewed);
    else expect((await first.task.memory.recall({ receiptId: "after-renewal", scopes: [OWNER] })).hits).toEqual([]);
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, now: () => now });
    await reopened.runtime.memory.hydrate([OWNER]);
    const commit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
    reopened.host.storage.commit = async request => { writes++; return commit(request); };
    expect(await reopened.runtime.memory.renew(entry.ref, expiresAtMs, options)).toEqual(renewed);
    await expect(reopened.runtime.memory.renew(entry.ref, expiresAtMs + 1, options)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(writes).toBe(0);
    expect(await reopened.runtime.memory.get(entry.ref)).toEqual(renewed);
    const stored = await persisted(reopened.runtime);
    expect(stored.record.metadata.shape).toBe(9);
    expect(stored.value.lastOperation).toMatchObject({ id: "renew", kind: "renew", expectedVersion: entry.version });
    now = expiresAtMs;
    await expect(reopened.runtime.memory.renew(entry.ref, expiresAtMs, options)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
  });

  it("rejects invalid deadlines, live or timeless entries, task/foreign callers, current denial and batch renewal without writes", async () => {
    let now = 1_900_000_000_000, allowed = true;
    const { runtime, host, task } = await ready({ now: () => now, authorize: async () => allowed, maxTtlMs: 100 });
    const entry = await runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
    const timelessContext = await ready({ now: () => now });
    const timeless = await timelessContext.runtime.memory.write(input("No expiry"));
    const timelessCommit = timelessContext.host.storage.commit.bind(timelessContext.host.storage); let timelessWrites = 0;
    timelessContext.host.storage.commit = async request => { timelessWrites++; return timelessCommit(request); };
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async request => { writes++; return commit(request); };
    await expect(runtime.memory.renew(entry.ref, now + 50, condition(entry, "still-live"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    now += 2;
    for (const expiry of [NaN, Infinity, -1, 1.5, null, "later"]) {
      await expect(runtime.memory.renew(entry.ref, expiry as number, condition(entry, "invalid"))).rejects.toBeDefined();
    }
    for (const expiry of [now, now - 1, now + 100]) {
      await expect(runtime.memory.renew(entry.ref, expiry, condition(entry, "out-of-policy"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    }
    await expect(timelessContext.runtime.memory.renew(timeless.ref, now + 50, condition(timeless, "no-original-expiry"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(task.memory.renew(entry.ref, now + 50, condition(entry, "task"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const foreign = runtime.bindMemory({ consumer: "other-person", currentScene: "coding", purpose: "management" });
    await expect(foreign.memory.renew(entry.ref, now + 50, condition(entry, "foreign"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    allowed = false;
    await expect(runtime.memory.renew(entry.ref, now + 50, condition(entry, "denied"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    allowed = true;
    await expect(runtime.memory.preview({ ...OWNER, items: [{ ref: entry.ref, ...condition(entry, "batch"),
      // @ts-expect-error Renewal is deliberately not a batch operation.
      mutation: { kind: "renew", expiresAtMs: now + 50 } }] })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(writes).toBe(0); expect(await runtime.memory.get(entry.ref)).toEqual(entry);
    expect(timelessWrites).toBe(0); expect(await timelessContext.runtime.memory.get(timeless.ref)).toEqual(timeless);
    const renewed = await runtime.memory.renew(entry.ref, entry.createdAtMs + 100, condition(entry, "within-original-limit"));
    expect(renewed.createdAtMs).toBe(entry.createdAtMs);
    expect(renewed.meta.expiresAtMs).toBe(entry.createdAtMs + 100); expect(writes).toBe(1);
  });

  it.each(["cancel", "revoke", "expiry", "session"] as const)("rejects %s while the final renewal authorization waits", async failure => {
    let now = 1_900_000_000_000, allowed = true, armed = false, saveChecks = 0;
    let arrive!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
    const { runtime, host } = await ready({ now: () => now, authorize: async requests => {
      if (armed && requests.some(request => request.action === "save" && request.before !== undefined) && ++saveChecks === 2) { arrive(); await waiting; }
      return allowed;
    } });
    const session = await runtime.sessions.create();
    const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
    const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
    now += 2;
    const expiresAtMs = now + 100, controller = new AbortController(), commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
    armed = true;
    const pending = manager.memory.renew(entry.ref, expiresAtMs, { ...condition(entry, "waiting"), signal: controller.signal });
    const rejected = expect(pending).rejects.toMatchObject({ code: failure === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    try {
      await reached;
      if (failure === "cancel") controller.abort();
      else if (failure === "revoke") allowed = false;
      else if (failure === "expiry") now = expiresAtMs;
      else await session.archive();
    } finally { release(); }
    await rejected; allowed = true;
    expect(writes).toBe(0); expect(await manager.memory.get(entry.ref)).toEqual(entry);
    expect((await persisted(runtime)).value.version).toBe(1);
  });

  it("keeps the final synchronous grant check after the asynchronous renewal grant", async () => {
    let now = 1_900_000_000_000, allowed = true, armed = false, saveChecks = 0, waitClock = false;
    let arrive!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
    const { runtime, host } = await ready({ now: () => now, authorize: async requests => {
      if (armed && requests.some(request => request.action === "save") && ++saveChecks === 2) waitClock = true;
      return allowed;
    }, assertCurrent: requests => {
      if (!allowed && requests.some(request => request.action === "save")) throw Object.assign(new Error("Revoked"), { code: "MEMORY_SCOPE_DENIED" });
    } });
    const entry = await runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
    now += 2;
    const clock = host.readClock.bind(host), commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.readClock = async () => { const reading = await clock(); if (waitClock) { waitClock = false; arrive(); await waiting; } return reading; };
    host.storage.commit = async request => { writes++; return commit(request); };
    armed = true;
    const pending = runtime.memory.renew(entry.ref, now + 100, condition(entry, "final"));
    const rejected = expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    try { await reached; allowed = false; } finally { release(); }
    await rejected;
    allowed = true; expect(writes).toBe(0);
    expect(await runtime.memory.get(entry.ref)).toEqual(entry); expect((await persisted(runtime)).value.version).toBe(1);
  });

  it("rejects Session archival during the final renewal clock wait with zero writes", async () => {
    let now = 1_900_000_000_000, armed = false, saveChecks = 0, waitClock = false;
    let arrive!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
    const { runtime, host } = await ready({ now: () => now, authorize: async requests => {
      if (armed && requests.some(request => request.action === "save") && ++saveChecks === 2) waitClock = true;
      return true;
    } });
    const session = await runtime.sessions.create();
    const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
    const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
    now += 2;
    const clock = host.readClock.bind(host), commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.readClock = async () => { const reading = await clock(); if (waitClock) { waitClock = false; arrive(); await waiting; } return reading; };
    host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
    armed = true;
    const outcome = manager.memory.renew(entry.ref, now + 100, condition(entry, "archive-after-session-check"))
      .then(value => ({ value }), error => ({ error }));
    try { await reached; await session.archive(); } finally { release(); }
    expect.soft(await outcome).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    expect.soft(writes).toBe(0);
    expect.soft(await manager.memory.get(entry.ref)).toEqual(entry);
    expect((await persisted(runtime)).value.version).toBe(1);
  });

  it.each(["archive", "purge", "archive-restore", "failed-archive"] as const)("invalidates the renewal proof across another handle %s", async action => {
    let now = 1_900_000_000_000, armed = false, saveChecks = 0, waitClock = false;
    let arrive!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
    const { runtime, host } = await ready({ now: () => now, authorize: async requests => {
      if (armed && requests.some(request => request.action === "save") && ++saveChecks === 2) waitClock = true;
      return true;
    } });
    const session = await runtime.sessions.create();
    const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
    const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
    const other = (await runtime.sessions.open(session.ref))!;
    const preview = await other.previewPurge();
    now += 2;
    const clock = host.readClock.bind(host), commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.readClock = async () => { const reading = await clock(); if (waitClock) { waitClock = false; arrive(); await waiting; } return reading; };
    host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
    armed = true;
    const outcome = manager.memory.renew(entry.ref, now + 100, condition(entry, "archive-after-session-check"))
      .then(value => ({ value }), error => ({ error }));
    try {
      await reached;
      if (action === "purge") await other.purge(preview);
      else if (action === "failed-archive") {
        host.storage.commit = async request => { if (request.kind.endsWith("~sessions")) throw new Error("Session commit failed"); return commit(request); };
        await expect(other.archive()).rejects.toThrow("Session commit failed");
        host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
      } else {
        await other.archive();
        if (action === "archive-restore") await other.restore();
      }
    } finally { release(); }
    expect.soft(await outcome).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    expect.soft(writes).toBe(0);
    if (action === "purge") await expect(manager.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    else expect.soft(await manager.memory.get(entry.ref)).toEqual(entry);
    expect((await persisted(runtime)).value.version).toBe(1);
    armed = false;
    if (action === "archive-restore" || action === "failed-archive") {
      expect((await manager.memory.renew(entry.ref, now + 100, condition(entry, "fresh-session-proof"))).version).toBe(2);
      expect(writes).toBe(1);
    }
  });

  it("does not renew across a different or ended Session and never reconstructs removed entries", async () => {
    let now = 1_900_000_000_000;
    const { runtime, host } = await ready({ now: () => now });
    const session = await runtime.sessions.create(), other = await runtime.sessions.create();
    const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
    const foreign = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: other.ref });
    const entry = await manager.memory.write({ ...input(), meta: { sessionRef: session.ref, expiresAtMs: now + 1 } });
    now += 2;
    await expect(foreign.memory.renew(entry.ref, now + 100, condition(entry, "foreign-session"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await session.archive();
    await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "archived"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await session.restore();
    await session.purge(await session.previewPurge());
    await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "purged-session"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const removed = await runtime.memory.remove(entry.ref, condition(entry, "remove"));
    // A mutation authorizes the purged Session's retained identity before inspecting its tombstone.
    // An unrelated tombstone independently retains the original not-found/no-reconstruction contract.
    const unrelated = await runtime.memory.write({ ...input("unrelated expired memory"), meta: { expiresAtMs: now + 1 } });
    now += 2;
    const unrelatedRemoved = await runtime.memory.remove(unrelated.ref, condition(unrelated, "remove-unrelated"));
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async request => { writes++; return commit(request); };
    await expect(runtime.memory.renew(entry.ref, now + 100, condition(removed, "removed"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await runtime.memory.get(entry.ref)).toBeUndefined();
    await expect(runtime.memory.renew(unrelated.ref, now + 100, condition(unrelatedRemoved, "removed-unrelated"))).rejects.toMatchObject({ code: "MEMORY_NOT_FOUND" });
    expect(await runtime.memory.get(unrelated.ref)).toBeUndefined(); expect(writes).toBe(0);
  });

  it("denies new renewal checks until every queued Session transition has settled", async () => {
    let now = 1_900_000_000_000;
    const { runtime, host } = await ready({ now: () => now });
    const session = await runtime.sessions.create();
    const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
    const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
    now += 2;
    let firstArrive!: () => void, firstRelease!: () => void, secondArrive!: () => void, secondRelease!: () => void;
    const firstReached = new Promise<void>(resolve => { firstArrive = resolve; });
    const firstWait = new Promise<void>(resolve => { firstRelease = resolve; });
    const secondReached = new Promise<void>(resolve => { secondArrive = resolve; });
    const secondWait = new Promise<void>(resolve => { secondRelease = resolve; });
    const commit = host.storage.commit.bind(host.storage); let transitions = 0, writes = 0;
    host.storage.commit = async request => {
      if (request.kind.endsWith("~memories")) writes++;
      if (request.kind.endsWith("~sessions")) {
        if (++transitions === 1) { firstArrive(); await firstWait; throw new Error("First transition failed"); }
        secondArrive(); await secondWait;
      }
      return commit(request);
    };
    const first = session.archive().then(() => undefined, error => error);
    let second: Promise<void> | undefined;
    try {
      await firstReached;
      second = session.restore();
      await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "during-first"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      firstRelease();
      expect(await first).toMatchObject({ message: "First transition failed" });
      await secondReached;
      await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "during-second"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      expect((await persisted(runtime)).value.version).toBe(1);
    } finally { firstRelease(); secondRelease(); await second; }
    expect((await manager.memory.renew(entry.ref, now + 100, condition(entry, "after-transitions"))).version).toBe(2);
    expect(writes).toBe(1);
  });

  it("preserves standalone Session state observation through its public binding", async () => {
    const now = 1_900_000_000_000, { runtime } = await ready({ atMs: now });
    const session = await runtime.sessions.create();
    const fixture = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read", "delete"]);
    // The standalone store uses its public in-memory owner; Session state is read from real Node storage.
    const memory = createMemoryStore({ newId: () => "standalone-session-memory", now: async () => now,
      binding: { ...fixture.binding, context: { ...fixture.binding.context, sessionRef: session.ref },
        sessionState: async ref => (await runtime.sessions.open(ref))?.state } });
    const entry = await memory.write({ ...input(), meta: { sessionRef: session.ref } });
    expect(entry.version).toBe(1);
    const other = (await runtime.sessions.open(session.ref))!;
    await other.archive();
    await expect(memory.update(entry.ref, { text: "Must not persist" }, condition(entry, "standalone-archived")))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await memory.get(entry.ref)).toEqual(entry);
    await other.restore();
    const updated = await memory.update(entry.ref, { text: "After restore" }, condition(entry, "standalone-restored"));
    expect(updated).toMatchObject({ ref: entry.ref, version: 2, text: "After restore" });
    await other.purge(await other.previewPurge());
    await expect(memory.update(entry.ref, { text: "After purge" }, condition(updated, "standalone-purged")))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("observes completed Session changes after restart and from another Runtime without caching state", async () => {
    const now = 1_900_000_000_000, first = await ready({ atMs: now });
    const session = await first.runtime.sessions.create();
    const context = { consumer: "test-person", currentScene: "coding", purpose: "management" as const, sessionRef: session.ref };
    const entry = await first.runtime.bindMemory(context).memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
    await session.archive(); await first.runtime.shutdown();
    const second = await ready({ root: first.root, atMs: now + 2 });
    const manager = second.runtime.bindMemory(context);
    await manager.memory.hydrate([OWNER]);
    const commit = second.host.storage.commit.bind(second.host.storage); let writes = 0;
    second.host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
    await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "restarted-archived"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    const third = await ready({ root: first.root, atMs: now + 2 });
    const other = (await third.runtime.sessions.open(session.ref))!;
    await other.restore();
    const renewed = await manager.memory.renew(entry.ref, now + 100, condition(entry, "observed-restored"));
    expect(renewed.version).toBe(2); expect(writes).toBe(1);
    await other.purge(await other.previewPurge());
    const task = second.runtime.bindMemory({ ...context, consumer: "test-agent", purpose: "task" });
    await expect(task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(manager.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(1);
    await manager.memory.purge(entry.ref, condition(renewed, "management-delete-after-session"));
    expect(await manager.memory.get(entry.ref)).toBeUndefined();
  });

  it("reconciles a lost renewal receipt after restart without overwriting a later edit", async () => {
    let now = 1_900_000_000_000;
    const first = await ready({ now: () => now }), entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
    now += 2;
    const options = condition(entry, "lost-renewal"), expiresAtMs = now + 1000;
    const commit = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage); let lost = false;
    first.host.storage.commit = async request => { const receipt = await commit(request); if (request.kind.endsWith("~memories")) { lost = true; throw new Error("Lost renewal receipt"); } return receipt; };
    first.host.storage.get = async request => { if (lost && request.kind.endsWith("~memories")) throw new Error("Reconciliation unavailable"); return get(request); };
    await expect(first.runtime.memory.renew(entry.ref, expiresAtMs, options)).rejects.toThrow("Reconciliation unavailable");
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, now: () => now });
    await reopened.runtime.memory.hydrate([OWNER]);
    const retryCommit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
    reopened.host.storage.commit = async request => { writes++; return retryCommit(request); };
    const renewed = await reopened.runtime.memory.renew(entry.ref, expiresAtMs, options);
    expect(renewed).toMatchObject({ ref: entry.ref, version: 2, meta: { expiresAtMs } }); expect(writes).toBe(0);
    const edited = await reopened.runtime.memory.update(entry.ref, { text: "Later personal edit" }, condition(renewed, "later-edit"));
    await expect(reopened.runtime.memory.renew(entry.ref, expiresAtMs, options)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(writes).toBe(1); expect(await reopened.runtime.memory.get(entry.ref)).toEqual(edited);
  });

  it("keeps the winning CAS when two runtimes renew the same expired version", async () => {
    let now = 1_900_000_000_000;
    const first = await ready({ now: () => now }), entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
    now += 2;
    const second = await ready({ root: first.root, now: () => now }); await second.runtime.memory.hydrate([OWNER]);
    let arrive!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async request => { if (request.kind.endsWith("~memories")) { arrive(); await waiting; } return commit(request); };
    const stale = first.runtime.memory.renew(entry.ref, now + 100, condition(entry, "first"));
    const rejected = expect(stale).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    let winner!: MemoryEntry;
    try { await reached; winner = await second.runtime.memory.renew(entry.ref, now + 200, condition(entry, "second")); }
    finally { release(); }
    await rejected;
    expect(await second.runtime.memory.get(entry.ref)).toEqual(winner);
  });

  it.each(["old-shape", "wrong-expiry", "unknown-kind"] as const)("rejects a persisted renewal with %s before any write", async corruption => {
    let now = 1_900_000_000_000;
    const first = await ready({ now: () => now }), entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
    now += 2;
    await first.runtime.memory.renew(entry.ref, now + 100, condition(entry, "renew"));
    const { record, value } = await persisted(first.runtime);
    if (corruption === "wrong-expiry") value.lastOperation.input = JSON.stringify({ kind: "renew", expiresAtMs: now + 101 });
    if (corruption === "unknown-kind") value.lastOperation.kind = "renew-anything";
    await first.runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
      metadata: { ...record.metadata, ...(corruption === "old-shape" ? { shape: 7 } : {}) }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, now: () => now });
    const commit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
    reopened.host.storage.commit = async request => { writes++; return commit(request); };
    await expect(reopened.runtime.memory.hydrate([OWNER])).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(writes).toBe(0);
  });
});

describe("MEM-10 & MEM-19: bounded revision history and restore", () => {
  it("retains bounded revisions, advances prunedThroughVersion, restores retained versions, and rejects pruned or missing versions", async () => {
    let now = 1_900_000_000_000;
    const first = await ready({ now: () => (now += 10), maxRevisionsPerEntry: 3 });
    const v1 = await first.runtime.memory.write({ ...input("v1 text"), tags: ["t1"], meta: { kind: "convention", source: "said", basis: "explicit" } });
    const v2 = await first.runtime.memory.update(v1.ref, { text: "v2 text" }, condition(v1, "to-v2"));
    const v3 = await first.runtime.memory.update(v1.ref, { text: "v3 text" }, condition(v2, "to-v3"));
    const v4 = await first.runtime.memory.update(v1.ref, { text: "v4 text" }, condition(v3, "to-v4"));

    const history = await first.runtime.memory.history(v1.ref);
    expect(history).toMatchObject({
      ref: v1.ref,
      scope: OWNER.scope,
      owner: OWNER.owner,
      currentVersion: 4,
      prunedThroughVersion: 1,
    });
    expect(history?.revisions.map((r) => ({ version: r.version, text: r.text }))).toEqual([
      { version: 2, text: "v2 text" },
      { version: 3, text: "v3 text" },
      { version: 4, text: "v4 text" },
    ]);

    await expect(first.task.memory.history(v1.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(first.runtime.memory.restore(v1.ref, { version: 1, ...condition(v4, "restore-pruned") }))
      .rejects.toMatchObject({ code: "MEMORY_REVISION_PRUNED" });
    await expect(first.runtime.memory.restore(v1.ref, { version: 5, ...condition(v4, "restore-missing") }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_FOUND" });

    const v5 = await first.runtime.memory.restore(v1.ref, { version: 2, note: "rollback to v2", ...condition(v4, "restore-v2") });
    expect(v5).toMatchObject({ ref: v1.ref, version: 5, text: "v2 text", tags: ["t1"] });

    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root, now: () => now, maxRevisionsPerEntry: 3 });
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memory.restore(v1.ref, { version: 2, note: "rollback to v2", expectedVersion: 4, operationId: "restore-v2" }))
      .toEqual(v5);
    await expect(reopened.runtime.memory.restore(v1.ref, { version: 3, note: "rollback to v2", expectedVersion: 4, operationId: "restore-v2" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("preserves disabled/paused state across restore, supports batch restore, and leaves zero historical body on remove or purge (MEM-19)", async () => {
    const { runtime } = await ready({ maxRevisionsPerEntry: 5 });
    const v1 = await runtime.memory.write(input("secret v1 body"));
    const v2 = await runtime.memory.update(v1.ref, { text: "secret v2 body" }, condition(v1, "edit-v2"));
    const v3 = await runtime.memory.disable(v1.ref, "hold", condition(v2, "disable-v3"));
    const preview = await runtime.memory.preview({
      ...OWNER,
      items: [{ ref: v1.ref, ...condition(v3, "batch-restore"), mutation: { kind: "restore", version: 1, note: "restore v1" } }],
    });
    const batch = await runtime.memory.mutateBatch({ preview });
    expect(batch.results).toMatchObject([{ status: "completed", version: 4 }]);
    const v4 = (await runtime.memory.get(v1.ref))!;
    expect(v4).toMatchObject({ version: 4, text: "secret v1 body", disabled: v3.disabled });

    await runtime.memory.remove(v1.ref, condition(v4, "remove-v5"));
    expect(await runtime.memory.history(v1.ref)).toBeUndefined();
    const { value } = await persisted(runtime);
    expect(value.revisions).toBeUndefined();
    expect(value.prunedThroughVersion).toBeUndefined();
    expect(JSON.stringify(value)).not.toContain("secret v1 body");
    expect(JSON.stringify(value)).not.toContain("secret v2 body");
  });
});
