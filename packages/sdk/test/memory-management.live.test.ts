import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createMemoryStore, type MemoryAuthorizationRequest, type MemoryBatchItem, type MemoryRecord, type MemoryPolicyConfig, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";

const scope = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function policy(version = 1): MemoryPolicyConfig {
  return { version, preset: "manual", taxonomy: { version,
    scenes: { values: [{ id: "coding", label: "Coding" }, { id: "assistant", label: "Assistant" }], default: ["coding"] },
    kinds: { values: [{ id: "habit", label: "Habit" }, { id: "fact", label: "Fact" }], default: "habit" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
  }, matrix: { default: { actions: ["write", "read"], formation: [], read: { modes: ["explicit", "task"] },
    write: { classes: { scenes: ["coding", "assistant"] } } } } };
}
async function ready(options: { root?: string; version?: number; limits?: MemoryPolicyConfig["limits"]; authorize?: (request: MemoryAuthorizationRequest) => boolean | Promise<boolean> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-management-"));
  if (!roots.includes(root)) roots.push(root);
  const host = withoutObservations(createNodeHost({ storageRoot: root }));
  const grants = { enabled: true };
  const runtime = await createRuntime({ app: { appId: "prologue.management-test", appVersion: "0.1.0" }, host, config: { memory: { ...policy(options.version), ...(options.limits === undefined ? {} : { limits: options.limits }) } }, memoryAuthority: {
    defaultContext: { consumer: "manager", currentScene: "coding", purpose: "management" },
    authorize: async (request) => ({ allowed: grants.enabled && request.appId === "prologue.management-test"
      && ["manager", "other-manager"].includes(request.context.consumer) && request.context.purpose === "management"
      && request.context.currentScene === "coding"
      && request.scopes.every((one) => one.scope === "user" && ["alice", "bob"].includes(one.owner))
      && (await options.authorize?.(request) ?? true) }),
  } });
  runtimes.push(runtime);
  return { root, host, runtime, grants };
}
const input = (text: string) => ({ ...scope, text, origin: "person" });
const item = (entry: MemoryRecord, mutation: MemoryBatchItem["mutation"], operationId = `op-${entry.ref.id}`): MemoryBatchItem =>
  ({ ref: entry.ref, expectedVersion: entry.version, operationId, mutation });

// Public Runtime, real Node storage, isolated directories and no model calls.
describe("bounded memory management", () => {
  it("rejects a noncanonical memory reference before preview or any batch dispatch", async () => {
    const { runtime, host } = await ready();
    const a = await runtime.memory.write(input("Keep A")), b = await runtime.memory.write(input("Keep B"));
    const items = [item(a, { kind: "remove" }), item(b, { kind: "remove" })];
    const preview = await runtime.memory.preview({ ...scope, items });
    const malformed = { ...preview, items: [items[0]!, { ...items[1]!, ref: { ...b.ref, revision: 2 } }] };
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(runtime.memory.preview({ ...scope, items: malformed.items })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(runtime.memory.mutateBatch({ preview: malformed })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(writes).toBe(0);
    expect((await runtime.memory.get(a.ref))?.version).toBe(1);
    expect((await runtime.memory.get(b.ref))?.version).toBe(1);
  });

  it("consumes bounded record slots, crosses empty filtered pages and reports real body reads", async () => {
    const { runtime, host } = await ready();
    const wanted: string[] = [];
    for (let at = 0; at < 8; at += 1) {
      const entry = await runtime.memory.write({ ...input(`Record ${at}`), meta: { kind: at % 2 ? "fact" : "habit", source: "manual" } });
      if (at % 2 === 0) wanted.push(entry.ref.id);
    }
    await runtime.memory.write({ ...input("Another owner"), owner: "bob" });
    const list = host.storage.list.bind(host.storage), secure = host.storage.readSecure.bind(host.storage);
    const sizes: number[] = []; let bodies = 0;
    host.storage.list = async (request) => { if (request.kind.endsWith("~memories")) sizes.push(request.limit!); return list(request); };
    host.storage.readSecure = async (request) => { if (request.kind.endsWith("~memories")) bodies += 1; return secure(request); };
    const seen: string[] = []; let cursor: string | undefined;
    for (let pageNumber = 0; pageNumber < 15; pageNumber += 1) {
      const before = bodies;
      const page = await runtime.memory.page({ ...scope, filter: { kinds: ["habit"] }, limit: 2, scanLimit: 2, ...(cursor ? { cursor } : {}) });
      expect(page.scanned).toBeLessThanOrEqual(2);
      expect(page.cost.bodyReads).toBe(bodies - before);
      expect(page.cost.directoryTraversal).toBe("bounded");
      expect(page.total.kind).toBe("unknown");
      seen.push(...page.items.map((entry) => entry.ref.id));
      if (page.exhausted) { cursor = undefined; break; }
      cursor = page.cursor;
      expect(cursor).toBeTruthy();
    }
    expect(cursor).toBeUndefined();
    expect(seen.sort()).toEqual(wanted.sort());
    expect(sizes.every((size) => size <= 2)).toBe(true);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("serializes its cursor and continues after deleting the consumed last row and restarting", async () => {
    const first = await ready();
    for (let at = 0; at < 5; at += 1) await first.runtime.memory.write(input(`Restart ${at}`));
    const page = await first.runtime.memory.page({ ...scope, limit: 2, scanLimit: 2 });
    const cursor = JSON.parse(JSON.stringify(page.cursor)) as string;
    const removed = page.items[1]!;
    await first.runtime.memory.purge(removed.ref, { expectedVersion: removed.version, operationId: "delete-last-consumed" });
    await first.runtime.shutdown(); runtimes.splice(runtimes.indexOf(first.runtime), 1);
    const again = await ready({ root: first.root });
    const next = await again.runtime.memory.page({ ...scope, limit: 10, scanLimit: 20, cursor });
    expect(next.exhausted).toBe(true);
    expect(next.total).toEqual({ kind: "unknown" });
    expect(next.items).toHaveLength(3);
    expect(next.items.some((entry) => page.items.some((old) => old.ref.id === entry.ref.id))).toBe(false);
  });

  it("binds continuation to scope, filters, trusted caller and policy version", async () => {
    const first = await ready();
    await first.runtime.memory.write(input("One")); await first.runtime.memory.write(input("Two"));
    const page = await first.runtime.memory.page({ ...scope, limit: 1 });
    expect(page.cursor).toBeTypeOf("string");
    const cursor = page.cursor!;
    await expect(first.runtime.memory.page({ ...scope, owner: "bob", cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(first.runtime.memory.page({ ...scope, filter: { kinds: ["habit"] }, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const other = first.runtime.bindMemory({ consumer: "other-manager", currentScene: "coding", purpose: "management" });
    await expect(other.memory.page({ ...scope, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const changed = await ready({ root: first.root, version: 2 });
    await expect(changed.runtime.memory.page({ ...scope, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("distinguishes an empty namespace from an absent namespace in exact filters", async () => {
    const { runtime } = await ready();
    const absent = await runtime.memory.write(input("Absent namespace"));
    const empty = await runtime.memory.write({ ...input("Empty namespace"), meta: { namespace: "" } });
    await runtime.memory.write({ ...input("Named namespace"), meta: { namespace: "named" } });
    expect((await runtime.memory.page({ ...scope, filter: { namespace: "" } })).items.map((entry) => entry.ref.id)).toEqual([empty.ref.id]);
    expect((await runtime.memory.page({ ...scope, filter: { namespace: null } })).items.map((entry) => entry.ref.id)).toEqual([absent.ref.id]);
    expect((await runtime.memory.page(scope)).items).toHaveLength(3);
  });

  it("uses one query-start Host clock for expiry filtering across internal pages", async () => {
    let armed = false, at = 0;
    const { runtime, host } = await ready();
    const clock = host.readClock.bind(host); at = (await clock()).wallTimeMs;
    host.readClock = async () => ({ ...await clock(), wallTimeMs: at });
    const a = await runtime.memory.write({ ...input("Expires A"), meta: { expiresAtMs: at + 1_000 } });
    const b = await runtime.memory.write({ ...input("Expires B"), meta: { expiresAtMs: at + 1_000 } });
    const list = host.storage.list.bind(host.storage);
    // Time moves on while the query reads its first internal page; filtering keeps the query-start instant.
    host.storage.list = async (request) => {
      const page = await list(request.kind.endsWith("~memories") ? { ...request, limit: 1 } : request);
      if (armed && request.kind.endsWith("~memories")) { armed = false; at += 2_000; }
      return page;
    };
    armed = true;
    const result = await runtime.memory.page({ ...scope, filter: { expired: false }, limit: 2, scanLimit: 2 });
    expect(result.items.map((entry) => entry.ref.id).sort()).toEqual([a.ref.id, b.ref.id].sort());
    expect(result.total).toEqual({ kind: "exact", value: 2 });
    expect((await runtime.memory.page({ ...scope, filter: { expired: false } })).items).toEqual([]);
    expect((await runtime.memory.page({ ...scope, filter: { expired: true } })).items).toHaveLength(2);
  });

  it("counts only a complete query and filters actual disable, expiry, source and tombstone state", async () => {
    const { runtime, host } = await ready();
    const active = await runtime.memory.write({ ...input("Active"), meta: { source: "manual" } });
    const paused = await runtime.memory.write({ ...input("Paused"), meta: { source: "imported" } });
    const expired = await runtime.memory.write({ ...input("Expires"), meta: { expiresAtMs: (await host.readClock()).wallTimeMs + 10_000 } });
    await runtime.memory.disable(paused.ref, "a reason", { expectedVersion: 1, operationId: "pause" });
    const clock = host.readClock.bind(host); host.readClock = async () => ({ ...await clock(), wallTimeMs: expired.meta.expiresAtMs! + 1 });
    const byState = await runtime.memory.page({ ...scope, filter: { states: ["disabled"], sources: ["imported"] } });
    expect(byState.items.map((entry) => entry.ref.id)).toEqual([paused.ref.id]);
    expect(byState.total).toEqual({ kind: "exact", value: 1 });
    expect((await runtime.memory.page({ ...scope, filter: { expired: true } })).items.map((entry) => entry.ref.id)).toEqual([expired.ref.id]);
    await runtime.memory.remove(active.ref, { expectedVersion: 1, operationId: "remove" });
    const tombstones = await runtime.memory.page({ ...scope, filter: { tombstone: true, kinds: ["habit"] } });
    expect(tombstones.items).toMatchObject([{ ref: active.ref, tombstoned: true, text: "", meta: {} }]);
    expect((await runtime.memory.page(scope)).items).toHaveLength(2);
  });

  it("disables without a reason, directly and in a batch; the state reads back after a restart and a blank reason records none", async () => {
    const first = await ready();
    const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B")), c = await first.runtime.memory.write(input("C"));
    const direct = await first.runtime.memory.disable(a.ref, undefined, { expectedVersion: 1, operationId: "bare" });
    expect(direct).toMatchObject({ status: "disabled", disabled: { atMs: expect.any(Number) } });
    expect(direct.disabled?.reason).toBeUndefined();
    const blank = await first.runtime.memory.disable(c.ref, " ".repeat(300), { expectedVersion: 1, operationId: "blank" });
    expect(blank.disabled?.reason).toBeUndefined();
    const preview = await first.runtime.memory.preview({ ...scope, items: [item(b, { kind: "disable" })] });
    expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "completed", version: 2 }]);
    await expect(first.runtime.memory.disable(b.ref, "x".repeat(201), { expectedVersion: 2, operationId: "too-long" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await first.runtime.shutdown();
    const again = await ready({ root: first.root });
    const page = await again.runtime.memory.page({ ...scope, filter: { states: ["disabled"] } });
    expect(page.items.map((one) => one.ref.id).sort()).toEqual([a.ref.id, b.ref.id, c.ref.id].sort());
    expect(page.items.every((one) => one.disabled !== undefined && one.disabled.reason === undefined)).toBe(true);
    const history = await again.runtime.memory.history(a.ref);
    expect(history?.revisions.at(-1)).toMatchObject({ status: "disabled" });
    expect((await again.runtime.memory.resume(a.ref, { expectedVersion: 2, operationId: "resume" })).status).toBe("active");
  });

  it("rejects a page the App refuses, and cannot expose task management", async () => {
    let rejectGroup = false;
    const { runtime } = await ready({ authorize: (request) => !rejectGroup || request.operation !== "manage-read" });
    await runtime.memory.write(input("First")); await runtime.memory.write(input("Second"));
    rejectGroup = true;
    await expect(runtime.memory.page(scope)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const task = runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "task" });
    await expect(task.memory.page(scope)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("fixes each action and observed version, excludes later creations and resumes the same operation", async () => {
    const first = await ready();
    const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B"));
    const preview = await first.runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "person decided" }), item(b, { kind: "update", change: { text: "Edited B" } })] });
    const added = await first.runtime.memory.write(input("Later creation"));
    const serialized = JSON.parse(JSON.stringify(preview));
    const result = await first.runtime.memory.mutateBatch({ preview: serialized });
    expect(result.results.map((one) => one.status)).toEqual(["completed", "completed"]);
    expect((await first.runtime.memory.get(added.ref))?.version).toBe(1);
    const again = await ready({ root: first.root });
    const repeated = await again.runtime.memory.mutateBatch({ preview: serialized });
    expect(repeated.results).toEqual(result.results);
    expect((await again.runtime.memory.get(b.ref))?.version).toBe(2);
  });

  it("reports concurrent edits as conflicts without replacing the person's newer value", async () => {
    const { runtime } = await ready();
    const entry = await runtime.memory.write(input("Original"));
    const preview = await runtime.memory.preview({ ...scope, items: [item(entry, { kind: "update", change: { text: "Batch edit" } })] });
    await runtime.memory.update(entry.ref, { text: "Person edit" }, { expectedVersion: 1, operationId: "person-edit" });
    expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "conflict" }]);
    expect((await runtime.memory.get(entry.ref))?.text).toBe("Person edit");
  });

  it("does not call a superseded committed operation a conflict when its batch is retried", async () => {
    const first = await ready();
    const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B"));
    const preview = await first.runtime.memory.preview({ ...scope, items: [item(a, { kind: "update", change: { text: "Batch A" } }), item(b, { kind: "disable", reason: "Batch B" })] });
    expect((await first.runtime.memory.mutateBatch({ preview })).results.map((result) => result.status)).toEqual(["completed", "completed"]);
    await first.runtime.memory.update(a.ref, { text: "Later personal edit" }, { expectedVersion: 2, operationId: "later-edit" });
    await first.runtime.shutdown(); runtimes.splice(runtimes.indexOf(first.runtime), 1);
    const again = await ready({ root: first.root });
    let commits = 0;
    const commit = again.host.storage.commit.bind(again.host.storage);
    again.host.storage.commit = async (request) => { commits += 1; return commit(request); };
    expect((await again.runtime.memory.mutateBatch({ preview: JSON.parse(JSON.stringify(preview)) })).results).toMatchObject([
      { status: "unknown", code: "STORAGE_CONFLICT" },
      { status: "not-executed", reason: "stopped" },
    ]);
    expect(commits).toBe(0);
    expect((await again.runtime.memory.get(a.ref))?.text).toBe("Later personal edit");
    expect((await again.runtime.memory.page({ ...scope, filter: { states: ["disabled"] } })).items).toMatchObject([{ ref: b.ref, version: 2 }]);
  });

  it("keeps a completed mutation and does not dispatch remaining items after cancellation", async () => {
    const { runtime, host } = await ready();
    const a = await runtime.memory.write(input("A")), b = await runtime.memory.write(input("B"));
    const preview = await runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "pause A" }), item(b, { kind: "disable", reason: "pause B" })] });
    const controller = new AbortController(), commit = host.storage.commit.bind(host.storage); let commits = 0;
    host.storage.commit = async (request) => { const receipt = await commit(request); if (request.kind.endsWith("~memories")) { commits += 1; controller.abort(); } return receipt; };
    const result = await runtime.memory.mutateBatch({ preview, signal: controller.signal });
    expect(result.results).toMatchObject([{ status: "completed", version: 2 }, { status: "not-executed", reason: "cancelled" }]);
    expect(commits).toBe(1);
    expect((await runtime.memory.get(b.ref))?.disabled).toBeUndefined();
  });

  it("retains unknown commit facts, stops remaining items and reconciles after a real restart", async () => {
    const first = await ready();
    const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B"));
    const preview = await first.runtime.memory.preview({ ...scope, items: [item(a, { kind: "update", change: { text: "A committed" } }), item(b, { kind: "disable", reason: "pause B" })] });
    const commit = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage);
    let lost = false, commits = 0;
    first.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (request.kind.endsWith("~memories")) { lost = true; commits += 1; throw new Error("Lost commit receipt"); }
      return receipt;
    };
    first.host.storage.get = async (request) => { if (lost && request.kind.endsWith("~memories")) throw new Error("Read unavailable during reconciliation"); return get(request); };
    expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "unknown" }, { status: "not-executed", reason: "stopped" }]);
    expect(commits).toBe(1);
    await first.runtime.shutdown(); runtimes.splice(runtimes.indexOf(first.runtime), 1);
    const again = await ready({ root: first.root });
    const result = await again.runtime.memory.mutateBatch({ preview: JSON.parse(JSON.stringify(preview)) });
    expect(result.results).toMatchObject([{ status: "completed", version: 2 }, { status: "completed", version: 2 }]);
    expect((await again.runtime.memory.get(a.ref))?.text).toBe("A committed");
  });

  it("reports a missing non-purge retry as unknown and does not dispatch its remaining item", async () => {
    const { runtime, host } = await ready();
    const a = await runtime.memory.write(input("A")), b = await runtime.memory.write(input("B"));
    const preview = await runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "Pause A" }), item(b, { kind: "disable", reason: "Pause B" })] });
    await runtime.memory.purge(a.ref, { expectedVersion: 1, operationId: "separate-purge" });
    let commits = 0;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (request) => { commits += 1; return commit(request); };
    expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([
      { status: "unknown", code: "MEMORY_NOT_FOUND" }, { status: "not-executed", reason: "stopped" },
    ]);
    expect(commits).toBe(0);
    expect((await runtime.memory.get(b.ref))?.version).toBe(1);
  });

  it("rechecks grants after preview and validates the entire decision before any dispatch", async () => {
    const { runtime, host, grants } = await ready();
    const a = await runtime.memory.write(input("A")), b = await runtime.memory.write(input("B"));
    const preview = await runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "Pause A" }), item(b, { kind: "disable", reason: "Pause B" })] });
    let commits = 0;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (request) => { commits += 1; return commit(request); };
    const malformed = JSON.parse(JSON.stringify(preview));
    malformed.items[1].mutation = { kind: "unexpected-delete" };
    await expect(runtime.memory.mutateBatch({ preview: malformed })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    grants.enabled = false;
    expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([
      { status: "unknown", code: "MEMORY_SCOPE_DENIED" }, { status: "not-executed", reason: "stopped" },
    ]);
    expect(commits).toBe(0);
    grants.enabled = true;
    expect((await runtime.memory.get(a.ref))?.version).toBe(1);
    expect((await runtime.memory.get(b.ref))?.version).toBe(1);
  });

  it("freezes a query before asynchronous Host reads and preserves entries outside a partial page", async () => {
    const { runtime, host } = await ready();
    const a = await runtime.memory.write(input("Alice A")), b = await runtime.memory.write(input("Alice B"));
    await runtime.memory.write({ ...input("Bob"), owner: "bob" });
    const query = { ...scope, owner: "alice", limit: 1, scanLimit: 1 };
    const list = host.storage.list.bind(host.storage);
    host.storage.list = async (request) => { query.owner = "bob"; return list(request); };
    const page = await runtime.memory.page(query);
    expect(page.items.map((entry) => entry.owner)).toEqual(["alice"]);
    expect((await runtime.memory.get(a.ref))?.text).toBe("Alice A");
    expect((await runtime.memory.get(b.ref))?.text).toBe("Alice B");
  });

  it("leaves all items undispatched on cancellation before the batch starts", async () => {
    const { runtime, host } = await ready();
    const entry = await runtime.memory.write(input("Remains"));
    const preview = await runtime.memory.preview({ ...scope, items: [item(entry, { kind: "disable", reason: "Pause" })] });
    let commits = 0;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (request) => { commits += 1; return commit(request); };
    const controller = new AbortController(); controller.abort();
    expect((await runtime.memory.mutateBatch({ preview, signal: controller.signal })).results).toMatchObject([{ status: "not-executed", reason: "cancelled" }]);
    expect(commits).toBe(0);
    expect((await runtime.memory.get(entry.ref))?.version).toBe(1);
  });


  it.each(["purge", "update"] as const)("reads once after the App decides, so another Runtime's %s during the decision is what it sees", async (change) => {
    let effect: (() => Promise<void>) | undefined;
    const first = await ready({ authorize: async (request) => {
      if (effect !== undefined && request.action === "read") {
        const run = effect; effect = undefined; await run();
      }
      return true;
    } });
    const entry = await first.runtime.memory.write(input("Original selected body"));
    const other = await ready({ root: first.root });
    await other.runtime.memory.hydrate([scope]);
    effect = async () => {
      if (change === "purge") await other.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "other-purge" });
      else await other.runtime.memory.update(entry.ref, { text: "Another person's newer body" }, { expectedVersion: 1, operationId: "other-edit" });
    };
    if (change === "purge") {
      const result = await first.runtime.memory.page(scope);
      expect(result.items).toEqual([]);
      expect(result.total).toEqual({ kind: "exact", value: 0 });
      expect(await first.runtime.memory.get(entry.ref)).toBeUndefined();
    } else {
      expect((await first.runtime.memory.page(scope)).items.map((one) => one.text)).toEqual(["Another person's newer body"]);
      expect((await first.runtime.memory.get(entry.ref))?.text).toBe("Another person's newer body");
    }
  });

  /*
   * Crossing the Host page limit needs more records than one page holds, and that page is a fixed 1,000 per request
   * (not configurable), so 1,001 real writes are the least that proves it. Each write is fsync'd: about 15 s on a quiet
   * machine, past 60 s at a load average near 26. Nothing here claims a speed, so the limit only has to catch a hang.
   */
  it("honors a configured total budget above the Host page limit using bounded pages", async () => {
    const { runtime, host } = await ready({ limits: { maxPageItems: 2000, maxScanRecords: 2000 } });
    for (let at = 0; at < 1001; at += 1) await runtime.memory.write(input(`Bounded result ${at}`));
    const list = host.storage.list.bind(host.storage), sizes: number[] = [];
    host.storage.list = async (request) => { if (request.kind.endsWith("~memories")) sizes.push(request.limit!); return list(request); };
    const result = await runtime.memory.page(scope);
    expect(result.items).toHaveLength(1001);
    expect(new Set(result.items.map((entry) => entry.ref.id)).size).toBe(1001);
    expect(result.total).toEqual({ kind: "exact", value: 1001 });
    expect(result.scanned).toBe(1001);
    expect(sizes).toHaveLength(2);
    expect(sizes.every((limit) => limit <= 1000)).toBe(true);
  }, 300_000);

  it("does not return a late creation receipt after a fixed batch has observed its purge", async () => {
    const first = await ready();
    let release!: () => void, arrived!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const committed = new Promise<void>((resolve) => { arrived = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage); let hold = true;
    first.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (hold && request.kind.endsWith("~memories")) { hold = false; arrived(); await barrier; }
      return receipt;
    };
    const pending = first.runtime.memory.write(input("Purged before first receipt")).then(
      (entry) => ({ status: "returned" as const, entry }), (error: unknown) => ({ status: "rejected" as const, error }));
    try {
      await committed;
      const entry = (await first.runtime.memory.page(scope)).items[0]!;
      const preview = await first.runtime.memory.preview({ ...scope, items: [item(entry, { kind: "purge" }, "planned-purge")] });
      const other = await ready({ root: first.root }); await other.runtime.memory.hydrate([scope]);
      await other.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "other-purge" });
      expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "already-absent" }]);
      release();
      expect(await pending).toMatchObject({ status: "rejected", error: { code: "STORAGE_CONFLICT" } });
      expect(await first.runtime.memory.get(entry.ref)).toBeUndefined();
      expect((await other.runtime.memory.page(scope)).items).toEqual([]);
    } finally { release(); await pending; }
  });

  it.each(["scan", "read"] as const)("reports unavailable before I/O when a store lacks the %s management port", async (missing) => {
    let lists = 0, scans = 0;
    const memory = createMemoryStore({ newId: () => "one", store: {
      list: async () => { lists += 1; return []; }, get: async () => undefined,
      ...(missing === "read" ? { scan: async () => {
        scans += 1;
        return { rows: [], exhausted: true, scanned: 0, cost: { directoryEntries: 0, directoryEnumerations: 0,
          directoryTraversal: "bounded" as const, metadataReads: 0, bodyReads: 0 } };
      } } : {}),
      put: async () => { throw new Error("No write expected"); }, purge: async () => { throw new Error("No purge expected"); },
    }, binding: { appId: "prologue.management-test", context: { consumer: "manager", currentScene: "coding", purpose: "management" },
      policy: policy(), authority: {
        authorize: async (request) => ({ allowed: request.appId === "prologue.management-test"
          && request.scopes.every((one) => one.scope === "user" && one.owner === "alice") && request.context.consumer === "manager" }) } } });
    await expect(memory.page(scope)).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    expect(lists).toBe(0);
    expect(scans).toBe(0);
  });

  it("does not equate an absent purged record with this operation committing", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write(input("Forget me"));
    const preview = await first.runtime.memory.preview({ ...scope, items: [item(entry, { kind: "purge" })] });
    expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "completed", version: 2 }]);
    const again = await ready({ root: first.root });
    expect((await again.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "already-absent" }]);
    expect((await again.runtime.memory.page(scope)).items).toEqual([]);
  });
});
