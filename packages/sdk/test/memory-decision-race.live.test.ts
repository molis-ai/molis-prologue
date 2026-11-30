import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type MemoryAuthorizationRequest, type MemoryPromotionPolicy, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "memory.decision-race", appVersion: "1.0.0" }, OWNER = { scope: "project" as const, owner: "repo" };
const OTHER = { scope: "project" as const, owner: "elsewhere" };
const POLICY = { policy: "app-rule", version: 1 }, OP = { operationId: "decide", expectedVersion: 1 };
const dirs: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };

async function ready(dir?: string, options: { decide?: MemoryPromotionPolicy["decide"]; authorize?: (request: MemoryAuthorizationRequest) => Promise<boolean>;
  revoked?: AbortSignal } = {}) {
  const root = dir ?? mkdtempSync(join(tmpdir(), "prologue-decision-race-")); if (!dirs.includes(root)) dirs.push(root);
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["write", "approve", "read"]);
  const host = createNodeHost({ storageRoot: root });
  const memoryAuthority: MemoryAuthority = { ...fixture.memoryAuthority,
    ...(options.authorize === undefined && options.revoked === undefined ? {} : { authorize: async (request) => ({
      allowed: (await options.authorize?.(request) ?? true) && (await fixture.memoryAuthority.authorize(request)).allowed,
      ...(options.revoked === undefined ? {} : { revoked: options.revoked }) }) }) };
  const runtime = await createRuntime({ app: APP, host, memoryAuthority,
    config: { memory: { ...fixture.config.memory, preset: "assisted", matrix: { default: { ...fixture.config.memory.matrix.default!, write: { approval: "person-or-policy" } } } } },
    memoryPromotion: { ...POLICY, decide: options.decide ?? (() => "promote") } });
  runtimes.push(runtime);
  return { root, host, runtime, fixture, memoryAuthority };
}
/** Hold every memories write (single or batch) until released. */
function holdFormalCommit(setup: Awaited<ReturnType<typeof ready>>) {
  const entered = deferred(), release = deferred(), storage = setup.host.storage;
  const commit = storage.commit.bind(storage), batch = storage.commitBatch.bind(storage);
  storage.commit = async (request) => {
    if (request.kind.endsWith("~memories")) { entered.resolve(); await release.promise; }
    return commit(request);
  };
  storage.commitBatch = async (requests) => {
    if (requests.some((request) => request.kind.endsWith("~memories"))) { entered.resolve(); await release.promise; }
    return batch(requests);
  };
  return { entered: entered.promise, release: release.resolve };
}
/** Run `after` once, right after the first memories write (single or batch) has landed. */
function afterFirstWrite(setup: Awaited<ReturnType<typeof ready>>, after: () => void) {
  const storage = setup.host.storage, commit = storage.commit.bind(storage), batch = storage.commitBatch.bind(storage);
  let fired = false, writes = 0;
  const once = () => { writes += 1; if (!fired) { fired = true; after(); } };
  storage.commit = async (request) => { const receipt = await commit(request); if (request.kind.endsWith("~memories")) once(); return receipt; };
  storage.commitBatch = async (requests) => { const receipts = await batch(requests); if (requests.some((request) => request.kind.endsWith("~memories"))) once(); return receipts; };
  return { writes: () => writes };
}

describe("one record, compare-and-set status transitions (no last write wins)", () => {
  it("cross-Runtime: a settle racing another Runtime's decision on the candidate lands nowhere; the candidate is applied once", async () => {
    const a = await ready(), target = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
    const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const b = await ready(a.root); await b.runtime.memory.hydrate([OWNER]);
    const held = holdFormalCommit(b);
    const settling = b.runtime.memoryCandidates.settleInto(candidate.ref, { ref: target.ref, expectedVersion: 1, change: { text: "Use pnpm" } },
      { by: "person" }, { operationId: "settle", expectedVersion: 1 }).catch((error: unknown) => error);
    await held.entered;
    const accepted = await a.runtime.memoryCandidates.accept(candidate.ref, OP);
    held.release();
    expect(await settling).toMatchObject({ code: "STORAGE_CONFLICT" });
    const c = await ready(a.root); await c.runtime.memory.hydrate([OWNER]);
    // The settle wrote nothing: the target is untouched and the candidate was applied once, by the accept.
    expect(await c.runtime.memory.get(target.ref)).toMatchObject({ version: 1, text: "Use npm" });
    expect(await c.runtime.memory.get(candidate.ref)).toEqual(accepted);
  });

  it.each(["cancel", "revoke"] as const)("settle is one commit: a %s right after the first storage write leaves both records written or neither", async (stop) => {
    const control = new AbortController(), revoke = new AbortController();
    const a = await ready(undefined, { revoked: revoke.signal }), target = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
    const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    afterFirstWrite(a, () => (stop === "cancel" ? control : revoke).abort());
    const result = await a.runtime.memoryCandidates.settleInto(candidate.ref, { ref: target.ref, expectedVersion: 1, change: { text: "Use pnpm" } },
      { by: "person" }, { operationId: "settle", expectedVersion: 1, signal: control.signal }).catch((error: unknown) => error);
    const c = await ready(a.root); await c.runtime.memory.hydrate([OWNER]);
    const after = await c.runtime.memory.get(target.ref), pending = await c.runtime.memoryCandidates.get(candidate.ref);
    // Never half: the change is in the target exactly when the candidate is consumed, and a failure reported nothing written.
    if (after!.version === 2) {
      expect(after).toMatchObject({ text: "Use pnpm", meta: { approvedBy: { by: "person" } } });
      expect(pending).toBeUndefined();
      expect(result).toMatchObject({ ref: target.ref, version: 2 });
    } else {
      expect(after).toMatchObject({ version: 1, text: "Use npm" });
      expect(pending).toMatchObject({ status: "candidate", version: 1 });
      expect(result).toMatchObject({ code: stop === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    }
  });

  it("candidate rows are written in the shape that older single-status readers refuse", async () => {
    const a = await ready();
    await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const [row] = (await a.runtime.store.list({ kind: "memories" })).records;
    // Shape 1 readers ignore `status` and would read a candidate as approved memory; shape 2 makes them refuse it.
    expect(row!.metadata.shape).toBe(2);
  });

  it("cross-Runtime: a late accept fails its CAS after another Runtime removed the candidate; nothing becomes active", async () => {
    const a = await ready(), candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const b = await ready(a.root); await b.runtime.memory.hydrate([OWNER]);
    const held = holdFormalCommit(a);
    const accepting = a.runtime.memoryCandidates.accept(candidate.ref, OP).catch((error: unknown) => error);
    await held.entered;
    expect(await b.runtime.memory.remove(candidate.ref, { operationId: "remove", expectedVersion: 1 })).toMatchObject({ tombstoned: true, version: 2 });
    held.release();
    expect(await accepting).toMatchObject({ code: "STORAGE_CONFLICT" });
    const c = await ready(a.root); await c.runtime.memory.hydrate([OWNER]);
    expect(await c.runtime.memory.list(OWNER)).toEqual([]);
    expect(await c.runtime.memoryCandidates.list(OWNER)).toEqual([]);
  });

  it("cross-Runtime: two approvals of the same candidate commit once; the loser is refused, never overwrites", async () => {
    const a = await ready(), candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    const b = await ready(a.root); await b.runtime.memory.hydrate([OWNER]);
    const held = holdFormalCommit(a);
    const late = a.runtime.memoryCandidates.accept(candidate.ref, { operationId: "a-accept", expectedVersion: 1 }, { text: "Use pnpm (A)" }).catch((error: unknown) => error);
    await held.entered;
    const winner = await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, { operationId: "b-promote", expectedVersion: 1 });
    held.release();
    expect(await late).toMatchObject({ code: "STORAGE_CONFLICT" });
    const c = await ready(a.root); await c.runtime.memory.hydrate([OWNER]);
    expect(await c.runtime.memory.list(OWNER)).toEqual([winner]);
    expect(winner).toMatchObject({ ref: candidate.ref, status: "active", version: 2, text: "Use pnpm", meta: { approvedBy: { by: "policy", ...POLICY } } });
  });
});

describe("authority and identity edges", () => {
  it("the App authority sees the exact operation and can refuse deletes while allowing edits", async () => {
    const { runtime } = await ready(undefined, { authorize: async (request) => request.operation !== "delete" });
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
    await expect(runtime.memory.purge(candidate.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject(refused);
    // A fresh owner that never saw the row: nothing at the named identity is not-found.
    const fresh = await ready((await ready()).root);
    await expect(fresh.runtime.memory.purge(entry.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
    expect((await runtime.memory.get(entry.ref))?.text).toBe("Mine");
    await runtime.memory.purge(entry.ref, { operationId: "right", expectedVersion: 1, identity: OWNER });
    // The retained cleared identity at the right address proves the earlier completion.
    await expect(runtime.memory.purge(entry.ref, { operationId: "right", expectedVersion: 1, identity: OWNER })).resolves.toBeUndefined();
  });
});

