import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../src/index.js";
import { createMemoryAccess } from "../src/memory/core/access.js";
import { createCandidateBoxOwner } from "../src/memory/core/candidates.js";
import { createMemoryStoreOwner } from "../src/memory/core/memory.js";
import { compileMemoryPolicy } from "../src/memory/core/policy.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const OWNER = { scope: "user" as const, owner: "alice" }, APP = "memory.no-store-current";
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
const denied = () => Object.assign(new Error("current deletion denied"), { code: "MEMORY_SCOPE_DENIED" });

describe("Memory owners consume the final fence without a persistent store", () => {
  it("preserves a candidate when deletion is revoked while the access Port returns its prepared fence", async () => {
    const fixture = memoryFixture(APP, [OWNER], ["propose", "delete", "manage-read"]);
    let allowed = true, holdDeletion = false;
    const entered = deferred(), release = deferred();
    const access = createMemoryAccess({ ...fixture.binding, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }),
      now: async () => 1000, authority: { ...fixture.memoryAuthority,
        assertCurrent: requests => { if (!allowed && requests.some(request => request.action === "delete")) throw denied(); },
      } });
    // Same owner Port and real decision; only its asynchronous delivery is paused.
    const delayed = { ...access, async checkCurrent(...args: Parameters<typeof access.checkCurrent>) {
      const current = await access.checkCurrent(...args);
      if (holdDeletion && args[0].some(request => request.action === "delete")) { entered.resolve(); await release.promise; }
      return current;
    } };
    const memory = createMemoryStoreOwner({ newId: () => "formal" });
    const candidates = createCandidateBoxOwner({ appId: APP, memory }).bind(delayed);
    const candidate = await candidates.propose({ ...OWNER, text: "retain me", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    holdDeletion = true;
    const purging = candidates.purge(candidate.ref, { operationId: "delete", expectedVersion: candidate.version })
      .then(value => ({ value }), error => ({ error }));
    await entered.promise; allowed = false; release.resolve();
    expect(await purging).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    expect(await candidates.get(candidate.ref)).toEqual(candidate);
  });

  it("rechecks a formal tombstone's exact identity before removing its in-memory record", async () => {
    const fixture = memoryFixture(APP, [OWNER], ["save", "delete", "manage-read"]);
    let physicalDelete = false;
    const access = createMemoryAccess({ ...fixture.binding, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }),
      now: async () => 1000, authority: { ...fixture.memoryAuthority, assertCurrent: requests => {
        if (!physicalDelete && requests.some(request => request.action === "delete" && request.target.tombstoned && !request.before)) throw denied();
      } } });
    const memory = createMemoryStoreOwner({ newId: () => "formal" }).bind(access);
    const entry = await memory.write({ ...OWNER, text: "forget me", origin: "person" });
    const operation = { operationId: "purge", expectedVersion: entry.version };
    await expect(memory.purge(entry.ref, operation)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    physicalDelete = true;
    await expect(memory.purge(entry.ref, operation)).resolves.toBeUndefined();
    expect(await memory.get(entry.ref)).toBeUndefined();
  });

  it("retains a formal tombstone when cancellation arrives during final deletion authorization", async () => {
    const fixture = memoryFixture(APP, [OWNER], ["save", "delete", "manage-read"]);
    const entered = deferred(), release = deferred(), controller = new AbortController();
    const memory = createMemoryStore({ newId: () => "cancel-formal", now: async () => 1000,
      binding: { ...fixture.binding, authority: { ...fixture.memoryAuthority, async authorize(requests) {
        const allowed = await fixture.memoryAuthority.authorize(requests);
        if (requests.some(request => request.action === "delete" && request.target.tombstoned && !request.before)) {
          entered.resolve(); await release.promise;
        }
        return allowed;
      }, assertCurrent: () => undefined } } });
    const entry = await memory.write({ ...OWNER, text: "cancel physical deletion", origin: "person" });
    const operation = { operationId: "cancel-purge", expectedVersion: entry.version };
    const purging = memory.purge(entry.ref, { ...operation, signal: controller.signal })
      .then(value => ({ value }), error => ({ error }));
    await entered.promise; controller.abort(); release.resolve();
    expect(await purging).toMatchObject({ error: { code: "CANCELLED" } });
    // A retained version-two tombstone conflicts with another version-one
    // operation; an incorrectly removed row would silently return success.
    await expect(memory.purge(entry.ref, { ...operation, operationId: "different-purge" }))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await memory.purge(entry.ref, operation);
    await expect(memory.purge(entry.ref, { ...operation, operationId: "now-absent" })).resolves.toBeUndefined();
  });
});
