import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../src/index.js";
import { createMemoryAccess } from "../src/memory/core/access.js";
import { createCandidateBoxOwner } from "../src/memory/core/candidates.js";
import { createMemoryStoreOwner } from "../src/memory/core/memory.js";
import { compileMemoryPolicy } from "../src/memory/core/policy.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const OWNER = { scope: "user" as const, owner: "alice" }, APP = "memory.no-store-current";
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };

describe("Memory owners consume the final fence without a persistent store", () => {
  it("preserves a candidate when deletion is revoked while the access Port returns its prepared fence", async () => {
    const fixture = memoryFixture(APP, [OWNER], ["write", "read"]);
    const revocation = new AbortController();
    let holdDeletion = false;
    const entered = deferred(), release = deferred();
    const policy = compileMemoryPolicy(fixture.binding.policy, { appId: APP });
    const access = createMemoryAccess({ ...fixture.binding, policy, now: async () => 1000, authority: { ...fixture.memoryAuthority,
      authorize: async request => ({ ...await fixture.memoryAuthority.authorize(request), revoked: revocation.signal }) } });
    // Same owner Port and real decision; only its asynchronous delivery is paused.
    const delayed = { ...access, async checkCurrent(...args: Parameters<typeof access.checkCurrent>) {
      const current = await access.checkCurrent(...args);
      if (holdDeletion && args[0].some(request => request.action === "delete")) { entered.resolve(); await release.promise; }
      return current;
    } };
    const owner = createCandidateBoxOwner({ appId: APP, memory: createMemoryStoreOwner({ newId: () => "formal" }) });
    const candidates = owner.bind(delayed);
    const candidate = await candidates.propose({ ...OWNER, text: "retain me", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
    holdDeletion = true;
    const purging = candidates.purge(candidate.ref, { operationId: "delete", expectedVersion: candidate.version })
      .then(value => ({ value }), error => ({ error }));
    await entered.promise; revocation.abort(); release.resolve();
    expect(await purging).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
    const current = owner.bind(createMemoryAccess({ ...fixture.binding, policy, now: async () => 1000 }));
    expect(await current.get(candidate.ref)).toEqual(candidate);
  });

  it("refuses the physical deletion of a formal tombstone without removing its in-memory record", async () => {
    const fixture = memoryFixture(APP, [OWNER], ["write", "read"]);
    let physicalDelete = false, deletes = 0;
    const access = createMemoryAccess({ ...fixture.binding, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }),
      now: async () => 1000, authority: { ...fixture.memoryAuthority, authorize: async request => {
        // The tombstone step asks first; the physical deletion asks again.
        if (request.operation === "delete" && ++deletes === 2 && !physicalDelete) return { allowed: false };
        return fixture.memoryAuthority.authorize(request);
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
    const fixture = memoryFixture(APP, [OWNER], ["write", "read"]);
    const entered = deferred(), release = deferred(), controller = new AbortController();
    let deletes = 0;
    const memory = createMemoryStore({ newId: () => "cancel-formal", now: async () => 1000,
      binding: { ...fixture.binding, authority: { ...fixture.memoryAuthority, async authorize(request) {
        const decision = await fixture.memoryAuthority.authorize(request);
        if (request.operation === "delete" && ++deletes === 2) { entered.resolve(); await release.promise; }
        return decision;
      } } } });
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

describe("the one App decision keeps floor #5 and scope isolation", () => {
  const OTHER = { scope: "user" as const, owner: "bob" };
  const allowAll = () => {
    const asked: string[] = [];
    return { asked, authority: { authorize: async (request: { readonly operation: string; readonly origin: string }) => {
      asked.push(`${request.origin}:${request.operation}`); return { allowed: true };
    } } };
  };
  const target = (owner: typeof OWNER) => ({ ref: { kind: "memory" as const, id: `entry-${owner.owner}`, revision: 1 as const }, version: 1,
    scope: owner.scope, owner: owner.owner, kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" },
    createdAtMs: 1, identityKnown: true });

  it("refuses a model-originated approval before the App is asked, even when the App allows everything", async () => {
    const fixture = memoryFixture(APP, [OWNER], ["write", "approve", "read"]), { asked, authority } = allowAll();
    const access = createMemoryAccess({ appId: APP, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }), now: async () => 1, authority,
      context: { consumer: "test-agent", currentScene: "coding", purpose: "task" } });
    for (const operation of ["accept", "promote"] as const) {
      await expect(access.authorize({ operation, scopes: [OWNER], refs: [target(OWNER).ref] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(access.check({ action: operation, target: { ...target(OWNER), approvedBy: { by: "person" } } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    }
    expect(asked).toEqual([]);
    await access.authorize({ operation: "read", scopes: [OWNER] });
    expect(asked).toEqual(["model:read"]);
  });

  it("refuses a model-originated formal write or delete before the App is asked", async () => {
    const fixture = memoryFixture(APP, [OWNER], ["write", "approve", "read"]), { asked, authority } = allowAll();
    const policy = compileMemoryPolicy(fixture.binding.policy, { appId: APP });
    const access = createMemoryAccess({ appId: APP, policy, now: async () => 1, authority,
      context: { consumer: "test-agent", currentScene: "coding", purpose: "task" } });
    for (const operation of ["save", "delete", "manage-read"] as const) {
      await expect(access.authorize({ operation, scopes: [OWNER] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    }
    const owner = createMemoryStoreOwner({ newId: () => "formal" });
    await expect(owner.bind(access).write({ ...OWNER, text: "model write", origin: "model" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const manager = createMemoryAccess({ appId: APP, policy, now: async () => 1, authority: fixture.memoryAuthority,
      context: { consumer: "test-person", currentScene: "coding", purpose: "management" } });
    const entry = await owner.bind(manager).write({ ...OWNER, text: "person write", origin: "person" });
    await expect(owner.bind(access).remove(entry.ref, { expectedVersion: 1, operationId: "model-remove" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(asked).toEqual([]);
  });

  it("a decision for one scope never covers an entry of another scope", async () => {
    const fixture = memoryFixture(APP, [OWNER, OTHER], ["write", "read"]), { asked, authority } = allowAll();
    const access = createMemoryAccess({ appId: APP, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }), now: async () => 1, authority,
      context: { consumer: "test-person", currentScene: "coding", purpose: "management" } });
    const grant = await access.authorize({ operation: "manage-read", scopes: [OWNER] });
    await access.check({ action: "manage-read", target: target(OWNER) }, grant);
    await expect(access.check({ action: "manage-read", target: target(OTHER) }, grant)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    // Nor does a read decision cover a write, or a decision naming one ref cover another.
    await expect(access.check({ action: "save", target: target(OWNER) }, grant)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const named = await access.authorize({ operation: "manage-read", scopes: [OWNER], refs: [{ kind: "memory", id: "another", revision: 1 }] });
    await expect(access.check({ action: "manage-read", target: target(OWNER) }, named)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(asked).toEqual(["app:manage-read", "app:manage-read"]);
  });
});
