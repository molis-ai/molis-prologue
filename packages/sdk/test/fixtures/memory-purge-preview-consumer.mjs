import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const root = mkdtempSync(join(tmpdir(), "prologue-purge-preview-installed-"));
const app = { appId: "prologue.purge-preview-consumer", appVersion: "1.0.0" };
const scope = { scope: "project", owner: "original-project" }, other = { scope: "project", owner: "other-project" };
const context = { consumer: "person", currentScene: "coding", purpose: "management" };
const actions = ["save", "propose", "accept", "delete", "read", "manage-read"];
let runtime, adoptionCalls = 0, writes = 0, selectedPersonalSession;
const previewAll = async (view, kind, identity, selection = {}) => {
  let cursor; const items = [];
  do {
    const page = await view.previewPurge({ kind, ...identity, ...selection, limit: 1, ...(cursor ? { cursor } : {}) });
    assert.equal(page.outcome, "completed"); assert.deepEqual(page.issues, []);
    assert.equal(JSON.stringify(page).includes("private body"), false);
    items.push(...page.items); cursor = page.cursor;
    if (!cursor) assert.equal(page.exhausted, true);
  } while (cursor);
  return { outcome: "completed", exhausted: true, items };
};
const ready = async () => {
  const host = createNodeHost({ storageRoot: root });
  for (const method of ["commit", "commitBatch", "remove", "purge"]) {
    const original = host.storage[method].bind(host.storage);
    host.storage[method] = (...args) => { writes++; return original(...args); };
  }
  return createRuntime({ app, host, config: { memory: { version: 1, preset: "manual",
    taxonomy: { version: 1,
      scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
      kinds: { values: [{ id: "fact", label: "Fact" }], default: "fact" },
      lifecycles: { values: [{ id: "session", label: "Session", retention: "session" },
        { id: "long", label: "Long", retention: "persistent" }], default: "long" } },
    matrix: { default: { actions, formation: [], read: { modes: ["explicit", "task"] } } },
  } }, memoryAuthority: {
    defaultContext: context,
    authorize: async requests => requests.every(request => actions.includes(request.action)
      && (request.target.scope === "project" && [scope.owner, other.owner].includes(request.target.owner)
        || request.target.scope === "user" && request.target.owner === "person"
          && (request.action !== "delete" || request.target.sessionRef?.id === selectedPersonalSession))),
    authorizeManagement: async request => ({ allowed: request.scope === "project" && [scope.owner, other.owner].includes(request.owner)
      || request.scope === "user" && request.owner === "person" }),
    authorizeAdoption: async () => { adoptionCalls++; return false; },
  }, memorySources: {
    resolve: async request => request.refs.map(ref => ({ ...ref, text: "source private body",
      speaker: { kind: "person", id: "person" }, derivation: "original", occurredAtMs: 1 })),
    check: async () => true,
  } });
};
try {
  runtime = await ready();
  const session = await runtime.sessions.create(), bound = runtime.bindMemory({ ...context, sessionRef: session.ref });
  const meta = { kind: "fact", classification: { scenes: ["coding"], lifecycle: "session" } };
  const entry = await bound.memory.write({ ...scope, text: "formal private body", origin: "person", meta });
  const candidate = await bound.candidates.propose({ ...scope, text: "candidate private body", origin: "person", meta,
    sources: [{ eventId: "original-event", version: "1" }] }, { expectedVersion: 0, operationId: "propose" });
  const survivor = await runtime.memory.write({ ...other, text: "keep other owner", origin: "person" });
  await runtime.sessions.purge(await session.previewPurge());
  assert.deepEqual((await runtime.memory.page(scope)).items, []);
  assert.deepEqual(await runtime.memoryCandidates.list(scope), []);
  const view = runtime.bindMemory(context), before = writes;
  const formal = await previewAll(view, "memory", scope);
  const candidates = await previewAll(view, "memory-candidate", scope);
  assert.equal(writes, before, "preview must perform no persistent mutation");
  assert.equal(adoptionCalls, 0, "online deletion does not borrow offline permission");
  for (const page of [formal, candidates]) {
    assert.equal(page.outcome, "completed"); assert.equal(page.exhausted, true);
    assert.equal(page.items.length, 1); assert.deepEqual(page.items[0].sessionRef, session.ref);
    assert.equal(JSON.stringify(page).includes("private body"), false);
  }
  assert.deepEqual(formal.items[0].ref, entry.ref);
  assert.deepEqual(candidates.items[0].sources, [{ eventId: "original-event", version: "1" }]);
  await assert.rejects(view.memory.purge(entry.ref, { identity: scope, expectedVersion: entry.version + 1, operationId: "wrong" }), { code: "STORAGE_CONFLICT" });
  assert.deepEqual((await previewAll(view, "memory", scope)).items, formal.items);
  await view.memory.purge(entry.ref, { identity: scope, expectedVersion: entry.version, operationId: "fixed-original" });
  await view.candidates.purge(candidate.ref, { identity: scope, expectedVersion: candidate.version, operationId: "fixed-candidate" });
  await runtime.shutdown(); runtime = await ready();
  for (const kind of ["memory", "memory-candidate"]) {
    const page = await previewAll(runtime.bindMemory(context), kind, scope);
    assert.equal(page.outcome, "completed"); assert.equal(page.exhausted, true); assert.deepEqual(page.items, []);
  }
  await runtime.memory.hydrate([other]);
  assert.equal((await runtime.memory.get(survivor.ref)).text, "keep other owner");
  const personal = { scope: "user", owner: "person" }, personalSession = await runtime.sessions.create();
  selectedPersonalSession = personalSession.ref.id;
  const target = await runtime.bindMemory({ ...context, sessionRef: personalSession.ref }).memory.write({ ...personal,
    text: "personal target", origin: "person", meta });
  const evidence = await runtime.memory.write({ ...personal, text: "unrelated evidence-only original", origin: "person",
    meta: { evidence: [{ kind: "session", ref: personalSession.ref.id }] } });
  await personalSession.purge(await personalSession.previewPurge());
  const personalPreview = await previewAll(runtime.bindMemory(context), "memory", personal, { sessionRef: personalSession.ref });
  assert.deepEqual(personalPreview.items.map(item => item.ref), [target.ref]);
  assert.equal(personalPreview.outcome, "completed"); assert.equal(personalPreview.exhausted, true);
  await runtime.memory.purge(target.ref, { identity: personal, expectedVersion: 1, operationId: "fixed-personal" });
  assert.equal((await runtime.memory.get(evidence.ref)).text, "unrelated evidence-only original");
  // Public Memory creation above is real; only index corruption uses a Store fixture.
  const survivorKey = { kind: "memories", id: `owner.project-other-project.${survivor.ref.id}.v1` };
  const survivorRecord = await runtime.store.get(survivorKey), survivorBody = await runtime.store.readSecure(survivorKey);
  const { scope: _scope, ...damaged } = survivorRecord.metadata;
  await runtime.store.commit({ ...survivorKey, expectedVersion: survivorRecord.version, metadata: damaged, secureBody: survivorBody });
  const beforeInvalidPreview = writes;
  await assert.rejects(previewAll(runtime.bindMemory(context), "memory", other), { code: "STORAGE_RECONCILE_REQUIRED" });
  assert.equal(writes, beforeInvalidPreview);
  assert.equal(new TextDecoder().decode(await runtime.store.readSecure(survivorKey)).includes("keep other owner"), true);
  console.log(JSON.stringify({ node: process.version, rawPurgedSessionTargets: 2, originalVersionDeletion: true,
    bodyFree: true, previewWrites: 0, adoptionCalls, reopenedEmpty: true, otherOwnerPreserved: true,
    personalCanonicalSelection: true, invalidScopeRejectedWithoutMutation: true }));
} finally { await runtime?.shutdown(); rmSync(root, { recursive: true, force: true }); }
