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

async function ready(dir?: string, options: { decide?: MemoryPromotionPolicy["decide"]; authorize?: (request: MemoryAuthorizationRequest) => Promise<boolean> } = {}) {
  const root = dir ?? mkdtempSync(join(tmpdir(), "prologue-decision-race-")); if (!dirs.includes(root)) dirs.push(root);
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["write", "approve", "read"]);
  const host = createNodeHost({ storageRoot: root });
  const memoryAuthority: MemoryAuthority = { ...fixture.memoryAuthority,
    ...(options.authorize === undefined ? {} : { authorize: async (request) => ({ allowed: await options.authorize!(request) && (await fixture.memoryAuthority.authorize(request)).allowed }) }) };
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

describe("one record, compare-and-set status transitions (no last write wins)", () => {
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

