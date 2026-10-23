import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthorizationRequest, type MemoryEntry, type Runtime } from "../src/index.js";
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

async function ready(options: { root?: string; atMs?: number; authorize?: (requests: readonly MemoryAuthorizationRequest[]) => Promise<boolean> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-state-"));
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  if (options.atMs !== undefined) { const clock = host.readClock.bind(host); host.readClock = async () => ({ ...await clock(), wallTimeMs: options.atMs! }); }
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read", "delete"]);
  const policy = { ...fixture.config.memory, keyDomains: [KEY.domain], matrix: { default: {
    ...fixture.config.memory.matrix.default, write: { keyDomains: [KEY.domain], modes: ["append", "reject", "replace"] as const },
  } } };
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy }, memoryAuthority: {
    defaultContext: fixture.memoryAuthority.defaultContext!,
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
    expect((await persisted(reopened.runtime)).record.metadata.shape).toBe(7);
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

  it("reads existing shape5 state and writes the first disable as the current shape7", async () => {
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
    expect((await persisted(reopened.runtime)).record.metadata.shape).toBe(7);
  });
});
