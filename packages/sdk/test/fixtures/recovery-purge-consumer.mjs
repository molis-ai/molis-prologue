import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { createRuntime } from '@prologue/sdk';
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance } from '@prologue/sdk/node';

// Installed-package smoke. Only published entry points and a new real encrypted directory.
const app = { appId: 'prologue.cold-purge-consumer', appVersion: '0.1.0' };
const scope = { scope: 'character', owner: 'historic.owner' }, other = { scope: 'project', owner: 'other' };
const context = { consumer: 'person', currentScene: 'coding', purpose: 'management' };
const policy = { version: 1, preset: 'manual', taxonomy: { version: 1,
  scenes: { values: [{ id: 'coding', label: 'Coding' }], default: ['coding'] },
  kinds: { values: [{ id: 'convention', label: 'Convention' }], default: 'convention' },
  lifecycles: { values: [{ id: 'long-term', label: 'Long term', retention: 'persistent' }], default: 'long-term' } },
  matrix: { default: { actions: ['save', 'propose', 'accept', 'read', 'manage-read', 'delete'], formation: [], read: { modes: ['explicit', 'task'] } } } };
const storageRoot = mkdtempSync(join(tmpdir(), 'prologue-cold-consumer-'));
const handles = []; let runtime, cold = false, selected, plan = [];
const authority = {
  defaultContext: context,
  authorize: async requests => requests.every(request => !cold || request.action !== 'delete' || request.purgeSelection?.operationId === 'parent'),
  authorizeManagement: async () => ({ allowed: true }), authorizeAdoption: async () => true,
  authorizePurgeInspection: async request => request.purpose !== 'session-purge' || plan.some(item => item.ref.id === request.ref.id
    && item.expectedVersion === request.expectedVersion && item.identity.scope === request.identity.scope && item.identity.owner === request.identity.owner
    && request.selection.operationId === 'parent' && request.operationId === `child-${item.ref.id}`),
  assertPurgeInspectionCurrent() {},
};
function bytes() { const result = {}; const visit = path => { for (const entry of readdirSync(path, { withFileTypes: true })) {
  const next = join(path, entry.name); if (entry.isDirectory()) visit(next); else result[relative(storageRoot, next)] = readFileSync(next).toString('base64');
} }; visit(storageRoot); return result; }
async function pages(handle, knownScopes) { let cursor; const result = []; do {
  const page = await handle.verifyPurgeCoverage({ operationId: 'coverage', knownScopes, limit: 1, ...(cursor ? { cursor } : {}) }); result.push(page); cursor = page.cursor;
} while (cursor); return result; }
try {
  runtime = await createRuntime({ app, host: createNodeHost({ storageRoot }), config: { memory: policy }, memoryAuthority: authority });
  const session = await runtime.sessions.create(); selected = { kind: 'session', sessionRef: session.ref, operationId: 'parent' };
  const view = runtime.bindMemory({ ...context, sessionRef: session.ref });
  const formal = await view.memory.write({ ...scope, text: 'Private selected formal', origin: 'person', meta: { sessionRef: session.ref } });
  const candidate = await view.candidates.propose({ ...scope, text: 'Private selected candidate', origin: 'person', meta: { sessionRef: session.ref } }, { expectedVersion: 0, operationId: 'candidate' });
  const kept = await runtime.memory.write({ ...other, text: 'Retain evidence', origin: 'person', meta: { evidence: [{ kind: 'session', ref: session.ref.id }] } });
  await session.purge(await session.previewPurge()); await runtime.shutdown(); runtime = undefined; cold = true;
  const options = { storageRoot, app, assertCurrent() {}, memory: { policy, context, authority, scopes: [scope, other], purgeSelections: [selected] } };
  const before = bytes(), source = await openNodeRecoveryInspection(options); handles.push(source);
  for (const kind of ['memory', 'memory-candidate']) { let cursor; do {
    const page = await source.previewMemoryPurge({ kind, selection: selected, limit: 1, ...(cursor ? { cursor } : {}) });
    assert.equal(page.outcome, 'completed'); plan.push(...page.items); cursor = page.cursor;
  } while (cursor); }
  assert.deepEqual(plan.map(item => item.ref.id).sort(), [formal.ref.id, candidate.ref.id].sort());
  assert.doesNotMatch(JSON.stringify(plan), /Private|text|origin|evidence/);
  assert.ok((await pages(source, [scope])).some(page => page.status === 'needs-reconcile'));
  assert.ok((await pages(source, [scope, other])).every(page => page.status === 'covered'));
  assert.deepEqual(bytes(), before);
  const missing = await openNodeRecoveryInspection({ ...options, memory: { ...options.memory,
    authority: { authorize: authority.authorize, authorizeAdoption: authority.authorizeAdoption, authorizeManagement: authority.authorizeManagement } } }); handles.push(missing);
  await assert.rejects(missing.verifyPurgeCoverage({ operationId: 'parent', knownScopes: [scope] }), { code: 'RUNTIME_MODULE_UNAVAILABLE' });
  const maintenance = await openNodeRecoveryMaintenance({ ...options, sessionPurges: [] }); handles.push(maintenance);
  assert.ok((await pages(maintenance, [scope, other])).every(page => page.status === 'covered'));
  for (const item of plan) await maintenance.purgeMemory({ ref: item.ref, identity: item.identity, expectedVersion: item.expectedVersion,
    selection: selected, operationId: `child-${item.ref.id}` });
  await maintenance.close(); await source.close();
  const reopened = await openNodeRecoveryMaintenance({ ...options, sessionPurges: [] }); handles.push(reopened);
  const completed = bytes(); for (const item of plan) {
    const input = { ref: item.ref, identity: item.identity, expectedVersion: item.expectedVersion, selection: selected, operationId: `child-${item.ref.id}` };
    await reopened.purgeMemory(input);
    await assert.rejects(reopened.purgeMemory({ ...input, operationId: 'another-child' }), { code: 'MEMORY_SCOPE_DENIED' });
  }
  assert.deepEqual(bytes(), completed);
  cold = false; const final = await openNodeRecoveryInspection(options); handles.push(final);
  assert.equal((await final.inspectMemory({ ref: kept.ref, identity: other })).state, 'present');
  for (const item of plan) assert.deepEqual(await final.inspectMemory({ ref: item.ref, identity: item.identity }), { state: 'cleared' });
  console.log('Installed cold purge consumer passed: body-free selection, independent coverage, original-tuple retry and unselected retention.');
} finally { for (const handle of handles) await handle.close(); await runtime?.shutdown(); rmSync(storageRoot, { recursive: true, force: true }); }
