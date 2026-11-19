import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthorizationRequest, type MemoryMeta, type Runtime } from "../src/index.js";
import { exportMemories } from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-session-purge", appVersion: "0.1.0" };
const OWNER = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
const sessionMeta: MemoryMeta = { classification: { scenes: ["coding"], lifecycle: "conversation" } };
const lastingMeta: MemoryMeta = { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" } };
const condition = (operationId: string) => ({ expectedVersion: 1, operationId });
const input = (text: string) => ({ ...OWNER, text, origin: "person" });
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function ready(options: { root?: string; authorize?: (requests: readonly MemoryAuthorizationRequest[]) => Promise<void> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-session-purge-"));
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const memory = { ...fixture.config.memory, taxonomy: { ...fixture.config.memory.taxonomy,
    lifecycles: { values: [...fixture.config.memory.taxonomy.lifecycles.values,
      { id: "conversation", label: "Conversation", retention: "session" as const }], default: "long-term" },
  } };
  const runtime = await createRuntime({ app: APP, host, config: { memory }, memoryAuthority: {
    ...fixture.memoryAuthority,
    authorize: async requests => { await options.authorize?.(requests); return fixture.memoryAuthority.authorize(requests); },
  } });
  runtimes.push(runtime);
  return { runtime, host, root };
}
const manager = (runtime: Runtime, sessionRef: NonNullable<MemoryMeta["sessionRef"]>) => runtime.bindMemory({
  consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef,
});
async function stored(runtime: Runtime, kind = "memories") {
  const records = (await runtime.store.list({ kind })).records;
  return Promise.all(records.map(async record => ({ record,
    value: JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind, id: record.id }))),
  })));
}

// Production public Runtime, Memory and Session APIs on real Node storage. No model or App-owned cascade.
describe("Session permanent end at the Memory boundary", () => {
  it("keeps archived management and original retention, but cannot remove an archived binding to regain write access", async () => {
    const first = await ready(), session = await first.runtime.sessions.create(), bound = manager(first.runtime, session.ref);
    const entry = await bound.memory.write({ ...input("Archived formal body"), meta: sessionMeta });
    const candidate = await bound.candidates.propose({ ...input("Archived candidate body"), meta: sessionMeta }, { expectedVersion: 0, operationId: "propose" });
    await session.archive(); await first.runtime.shutdown();
    const reopened = await ready({ root: first.root });
    const archived = await reopened.runtime.sessions.open(session.ref); expect(archived?.state).toBe("archived");
    await reopened.runtime.memory.hydrate([OWNER]); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memory.get(entry.ref)).toEqual(entry);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toEqual(candidate);
    expect((await exportMemories({ store: reopened.runtime.memory, scopes: [OWNER], ownerMapping: {} })).entries.map(item => item.text)).toEqual([entry.text]);
    const oldView = manager(reopened.runtime, session.ref);
    await expect(oldView.memory.setMeta(entry.ref, lastingMeta, condition("remove-archived-binding"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect((await stored(reopened.runtime))[0]!.value).toMatchObject({ version: 1, text: entry.text, meta: entry.meta });
    await archived!.restore();
    const corrected = await oldView.memory.setMeta(entry.ref, lastingMeta, condition("active-reclassification"));
    expect(corrected.version).toBe(2); expect(corrected.meta.sessionRef).toBeUndefined();
    expect(corrected.meta.classification?.lifecycle).toBe("long-term");
  });

  it.each(["cleaning", "complete"] as const)("blocks old and reopened management while purge is %s, while delete still removes retained bodies", async phase => {
    const first = await ready(), session = await first.runtime.sessions.create(), bound = manager(first.runtime, session.ref);
    const entry = await bound.memory.write({ ...input("Permanently ended formal body"), meta: sessionMeta });
    const candidate = await bound.candidates.propose({ ...input("Permanently ended candidate body"), meta: sessionMeta }, { expectedVersion: 0, operationId: "propose" });
    const preview = await session.previewPurge(), commit = first.host.storage.commit.bind(first.host.storage);
    let sessionWrites = 0;
    first.host.storage.commit = async request => {
      if (request.kind.endsWith("~sessions") && ++sessionWrites === 2 && phase === "cleaning") throw new Error("interrupted final Session receipt");
      return commit(request);
    };
    if (phase === "cleaning") await expect(session.purge(preview)).rejects.toThrow("interrupted final Session receipt");
    else await session.purge(preview);
    first.host.storage.commit = commit;
    expect((await first.runtime.store.get({ kind: "sessions", id: session.ref.id }))?.metadata).toMatchObject({ state: "purged", purge: { phase } });
    expect(await first.runtime.sessions.open(session.ref)).toBeUndefined();
    await expect(bound.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(bound.candidates.get(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect((await stored(first.runtime))[0]!.value).toMatchObject({ version: 1, text: entry.text });
    await first.runtime.shutdown();
    const reopened = await ready({ root: first.root });
    await reopened.runtime.memory.hydrate([OWNER]); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    await expect(reopened.runtime.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(reopened.runtime.memoryCandidates.get(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
    expect((await reopened.runtime.memory.page(OWNER)).items).toEqual([]);
    expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    expect((await exportMemories({ store: reopened.runtime.memory, scopes: [OWNER], ownerMapping: {} })).entries).toEqual([]);
    const removed = await reopened.runtime.memory.remove(entry.ref, condition("remove-ended"));
    await reopened.runtime.memory.purge(entry.ref, { expectedVersion: removed.version, operationId: "purge-ended" });
    await reopened.runtime.memoryCandidates.purge(candidate.ref, condition("purge-candidate"));
    const record = (await reopened.runtime.store.list({ kind: "memories" })).records[0]!;
    expect(record.tombstoned).toBe(true);
    await expect(reopened.runtime.store.readSecure({ kind: "memories", id: record.id })).rejects.toBeDefined();
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
  });

  it("checks canonical-before as well as the new target for formal edits and both candidate settlement directions", async () => {
    const { runtime, host } = await ready(), session = await runtime.sessions.create(), bound = manager(runtime, session.ref);
    const entry = await bound.memory.write({ ...input("Original session body"), meta: sessionMeta });
    const candidate = await bound.candidates.propose({ ...input("Original session candidate"), meta: sessionMeta }, { expectedVersion: 0, operationId: "session-candidate" });
    const other = await runtime.sessions.create(), otherView = manager(runtime, other.ref);
    const plain = await runtime.memory.write(input("Unbound target"));
    const plainCandidate = await runtime.memoryCandidates.propose(input("Unbound suggestion"), { expectedVersion: 0, operationId: "plain-candidate" });
    await session.purge(await session.previewPurge());
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async request => { writes++; return commit(request); };
    for (const command of [
      () => bound.memory.setMeta(entry.ref, lastingMeta, condition("drop-binding")),
      () => bound.memory.update(entry.ref, { text: "Revived", meta: lastingMeta }, condition("replace-body")),
      () => otherView.memory.setMeta(entry.ref, { ...sessionMeta, kind: "convention", sessionRef: other.ref }, condition("change-session")),
      () => bound.candidates.accept(candidate.ref, condition("accept-unbound"), { meta: lastingMeta }),
      () => otherView.candidates.accept(candidate.ref, condition("accept-other-session"), { meta: { ...sessionMeta, kind: "convention", sessionRef: other.ref } }),
      () => bound.candidates.settleInto(candidate.ref, { ref: plain.ref, expectedVersion: 1, change: { text: "From ended session", meta: lastingMeta } }, { by: "person" }, condition("settle-ended-candidate")),
      () => bound.candidates.settleInto(plainCandidate.ref, { ref: entry.ref, expectedVersion: 1, change: { text: "Into ended target", meta: lastingMeta } }, { by: "person" }, condition("settle-ended-target")),
      () => bound.memory.write({ ...input("New session body"), meta: { ...sessionMeta, sessionRef: session.ref } }),
    ]) await expect(command()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    expect((await stored(runtime)).map(item => ({ text: item.value.text, version: item.value.version }))).toEqual(expect.arrayContaining([
      { text: entry.text, version: 1 }, { text: plain.text, version: 1 },
    ]));
    expect((await runtime.memoryCandidates.get(plainCandidate.ref))?.state).toBe("pending");
  });

  it.each(["manage-read", "save", "accept"] as const)("invalidates %s even when the last Session read observed active before purge", async action => {
    let arm = false, afterAuthorization = false;
    const { runtime, host } = await ready({ authorize: async requests => {
      if (arm && requests.some(request => request.action === action)) { arm = false; afterAuthorization = true; }
    } });
    const session = await runtime.sessions.create(), bound = manager(runtime, session.ref);
    const entry = await bound.memory.write({ ...input("Waiting formal body"), meta: sessionMeta });
    const candidate = await bound.candidates.propose({ ...input("Waiting candidate body"), meta: sessionMeta }, { expectedVersion: 0, operationId: "propose" });
    const preview = await session.previewPurge(), get = host.storage.get.bind(host.storage), commit = host.storage.commit.bind(host.storage);
    let endedDuringRead = false, memoryWrites = 0;
    host.storage.get = async request => {
      const record = await get(request);
      if (afterAuthorization && request.kind.endsWith("~sessions")) {
        afterAuthorization = false; await session.purge(preview); endedDuringRead = true;
      }
      return record; // The real read's earlier snapshot, not a fabricated lifecycle result.
    };
    host.storage.commit = async request => {
      if (request.kind.endsWith("~memories") || request.kind.endsWith("~memory-candidates")) memoryWrites++;
      return commit(request);
    };
    arm = true;
    const attempt = action === "manage-read" ? bound.memory.get(entry.ref)
      : action === "save" ? bound.memory.setMeta(entry.ref, lastingMeta, condition("waiting-reclassify"))
        : bound.candidates.accept(candidate.ref, condition("waiting-accept"), { meta: lastingMeta });
    await expect(attempt).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(endedDuringRead).toBe(true); expect(memoryWrites).toBe(0);
    expect(await runtime.sessions.open(session.ref)).toBeUndefined();
    expect((await stored(runtime))[0]!.value).toMatchObject({ text: entry.text, version: 1, meta: entry.meta });
    expect((await stored(runtime, "memory-candidates"))[0]!.value).toMatchObject({ text: candidate.text, version: 1, state: "pending" });
  });
});
