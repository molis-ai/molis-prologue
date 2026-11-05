import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createRuntime } from '@prologue/sdk';
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance, verifyNodeStorageContents } from '@prologue/sdk/node';

// An installed-package consumer: all persistent state is inside this fresh synthetic root.
const storageRoot = mkdtempSync(join(process.cwd(), 'indexed-synthetic-'));
const app = { appId: 'indexed.consumer', appVersion: '1.0.0' };
const owner = { scope: 'user', owner: 'synthetic-person' };
const context = { consumer: 'person', currentScene: 'coding', purpose: 'management' };
let allowed = true;
const owns = target => target.scope === owner.scope && target.owner === owner.owner;
const authority = {
  defaultContext: context,
  authorize: async requests => allowed && requests.every(request => request.appId === app.appId && owns(request.target)),
  authorizeManagement: async request => ({ allowed: allowed && request.appId === app.appId && owns(request), storageCost: 'visible' }),
  authorizeRecall: async request => ({ allowed: allowed && request.appId === app.appId && request.scopes.every(owns), storageCost: 'visible' }),
  authorizeAdoption: async request => allowed && request.appId === app.appId && request.scopes.every(owns),
};
const policy = {
  version: 1, preset: 'manual',
  taxonomy: { version: 1,
    scenes: { values: [{ id: 'coding', label: 'Coding' }], default: ['coding'] },
    kinds: { values: [{ id: 'note', label: 'Note' }], default: 'note' },
    lifecycles: { values: [{ id: 'durable', label: 'Durable', retention: 'persistent' }], default: 'durable' },
  },
  matrix: { default: { actions: ['save', 'read', 'manage-read', 'delete', 'propose', 'accept'], formation: [], read: { modes: ['task', 'explicit'] } } },
  budgets: { maxScanned: 1, maxCandidates: 1, maxItems: 1, maxChars: 1000 },
};
const open = () => createRuntime({ app, config: { memory: policy }, memoryAuthority: authority,
  host: createNodeHost({ storageRoot, exclusiveOwner: true, memoryStorageFormat: 'indexed-v1' }) });
const options = { storageRoot, app, memoryStorageFormat: 'indexed-v1', assertCurrent: () => {}, sessionPurges: [],
  memory: { policy, context, authority, scopes: [owner] } };
let runtime;
try {
  runtime = await open();
  assert.equal(existsSync(join(storageRoot, 'records.sqlite')), false);
  const original = await runtime.memory.write({ ...owner, text: 'synthetic alpha', origin: 'person' });
  const candidate = await runtime.memoryCandidates.propose({ ...owner, text: 'synthetic draft', origin: 'person' },
    { expectedVersion: 0, operationId: 'propose' });
  assert.equal(existsSync(join(storageRoot, 'records.sqlite')), true);
  assert.equal(existsSync(join(storageRoot, 'records', app.appId + '~memories')), false);
  assert.equal((await runtime.memory.list(owner))[0].text, 'synthetic alpha');
  const task = runtime.bindMemory({ consumer: 'reader', currentScene: 'coding', purpose: 'task' }).memory;
  const recall = await task.recall({ receiptId: 'installed-recall', scopes: [owner], text: 'alpha' });
  assert.equal(recall.hits.length, 1);
  assert.equal(recall.cost.recordsScanned, 1);
  assert.equal(recall.cost.metadataReads, 2);
  assert.equal(recall.cost.bodyReads, 1);
  allowed = false;
  await assert.rejects(task.get(original.ref), { code: 'MEMORY_SCOPE_DENIED' });
  assert.deepEqual(await task.list(owner), []);
  allowed = true;
  await runtime.shutdown();
  runtime = await open();
  await runtime.memory.hydrate([owner]);
  assert.equal((await runtime.memory.get(original.ref)).text, 'synthetic alpha');
  assert.equal((await runtime.memoryCandidates.list(owner))[0].ref.id, candidate.ref.id);
  await runtime.shutdown();
  const maintenance = await openNodeRecoveryMaintenance(options);
  try {
    const target = { ref: original.ref, identity: owner, expectedVersion: 1, operationId: 'erase-original' };
    assert.deepEqual(await maintenance.purgeMemory(target), { storageFiles: ['records.sqlite'] });
    assert.deepEqual(await maintenance.purgeMemory(target), { storageFiles: ['records.sqlite'] });
    assert.deepEqual(await maintenance.purgeMemory({ ...target, ref: candidate.ref, operationId: 'erase-candidate' }), { storageFiles: ['records.sqlite'] });
  } finally { await maintenance.close(); }
  const inspection = await openNodeRecoveryInspection(options);
  try {
    assert.equal((await inspection.inspectMemory({ ref: original.ref, identity: owner })).state, 'cleared');
    assert.equal((await inspection.inspectMemory({ ref: candidate.ref, identity: owner })).state, 'cleared');
  } finally { await inspection.close(); }
  const snapshot = () => {
    const result = {};
    const visit = dir => { for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) visit(path); else result[relative(storageRoot, path)] = readFileSync(path);
    } };
    visit(storageRoot); return result;
  };
  const before = snapshot();
  await verifyNodeStorageContents({ storageRoot, keyRoot: storageRoot, assertCurrent: () => {} });
  assert.deepEqual(snapshot(), before);
  console.log('installed indexed consumer passed: public Memory, recall cost, revocation, reopen, purge materials, read-only verification; model calls=0');
} finally { await runtime?.shutdown(); }
