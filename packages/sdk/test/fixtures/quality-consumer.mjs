import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createRuntime, buildExport, isTerminalEventType } from '@prologue/sdk';
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance } from '@prologue/sdk/node';
const requests = [];
const server = createServer(async (request, response) => {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  requests.push(JSON.parse(raw));
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  const current = requests.at(-1);
  const delta = current.model === 'scripted-expand' && !current.messages.some(message => message.role === 'tool')
    ? { tool_calls: [{ index: 0, id: 'installed-expand', type: 'function', function: { name: 'expand-approved', arguments: '{}' } }] }
    : { content: 'packaged answer' };
  response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let memoryAllowed = true;
const owner = { scope: 'user', owner: 'installed-consumer' };
const memoryAuthority = {
  defaultContext: { consumer: 'person', currentScene: 'review', purpose: 'management' },
  authorizeManagement: async request => ({ allowed: memoryAllowed && request.appId === 'quality.consumer'
    && request.scope === owner.scope && request.owner === owner.owner && request.filter.namespace === undefined
    && request.context.currentScene === 'review' && request.context.purpose === 'management' && request.context.consumer === 'person',
    storageCost: 'visible' }),
  authorizeRecall: async request => ({ allowed: memoryAllowed && request.appId === 'quality.consumer'
    && request.scopes.every(scope => scope.scope === owner.scope && scope.owner === owner.owner)
    && request.filter.namespace === undefined && request.context.currentScene === 'review'
    && (request.context.purpose === 'management' ? request.context.consumer === 'person' : request.context.consumer === 'reader') }),
  authorize: async requests => memoryAllowed && requests.every(request => request.appId === 'quality.consumer'
    && request.target.scope === owner.scope && request.target.owner === owner.owner
    && request.target.namespace === undefined && request.context.currentScene === 'review'
    && (request.context.purpose === 'management' ? request.context.consumer === 'person'
      : request.context.consumer === 'reader' && request.action === 'read')),
};
const memoryPolicy = {
  version: 1, preset: 'manual', keyDomains: ['preference'],
  taxonomy: { version: 1,
    scenes: { values: [{ id: 'review', label: 'Review' }], default: ['review'] },
    kinds: { values: [{ id: 'note', label: 'Note' }], default: 'note' },
    lifecycles: { values: [{ id: 'durable', label: 'Durable', retention: 'persistent' }], default: 'durable' },
  },
  matrix: { default: { actions: ['save', 'propose', 'accept', 'read', 'manage-read', 'delete'], formation: [], write: { keyDomains: ['preference'], modes: ['append', 'reject', 'replace'] } } },
  budgets: { maxItems: 1, maxChars: 8 },
};
const open = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
  preset: 'local-agent',
  host: createNodeHost({ storageRoot: join(process.cwd(), 'store') }), network: { model: true, loopback: true },
  contextTokenCounter: { basis: 'conservative-estimate', count: text => ({ tokens: text.length, basis: 'conservative-estimate' }) },
  memoryAuthority, config: { memory: memoryPolicy } });
let runtime;
try {
  runtime = await open();
  const childCommand = { command: 'installed-child-followup', key: 'same-original-request' };
  assert.deepEqual(await runtime.inspectIdempotent(childCommand), { state: 'absent' });
  await runtime.idempotent({ ...childCommand, fingerprint: 'same-input' }, async () => undefined);
  assert.deepEqual(await runtime.inspectIdempotent(childCommand), { state: 'completed', value: undefined });
  runtime.collections.register({ id: 'notes', shapeVersion: 1, sensitivity: 'header-only' });
  const notes = runtime.collections.open('notes');
  await assert.rejects(notes.create({ id: 'bad', header: { profile: [{ apiKey: 'synthetic' }] } }), { code: 'APPDATA_HEADER_UNSAFE' });
  assert.deepEqual((await notes.list()).rows, []);
  const bad = buildExport({ sessionId: 'external', runs: [{ runId: 'bad', events: [{ type: 'tool-call', call: null }, { type: 'cancelled' }] }] });
  const before = await runtime.sessions.list();
  await assert.rejects(runtime.sessions.import(bad), { code: 'SESSION_EXPORT_INVALID' });
  assert.deepEqual(await runtime.sessions.list(), before);
  const session = await runtime.sessions.create();
  const input = await session.queueInput({ text: 'Retained original', key: 'installed-input' });
  assert.deepEqual(await session.locateInput(input.inputId), { state: 'queued', input: (await session.inputQueue()).queued[0] });
  await session.withdrawQueuedInput(input.inputId);
  assert.deepEqual(await session.locateInput(input.inputId), { state: 'withdrawn', inputId: input.inputId });
  assert.equal(await session.locateInput('unknown-input'), undefined);
  const credential = await runtime.credentials.write({ label: 'loopback', secret: { plaintext: new TextEncoder().encode('synthetic') } });
  const run = await session.startRun({ protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`,
    model: 'scripted', credentialRef: credential.ref, messages: [{ role: 'user', text: 'hello' }] });
  await new Promise(resolve => run.subscribe(event => { if (isTerminalEventType(event.type)) resolve(); }));
  assert.equal(run.state, 'completed');
  const exported = await session.exportPackage();
  const imported = await runtime.sessions.import(exported);
  assert.ok(JSON.stringify(await imported.conversation()).includes('packaged answer'));
  const memory = await runtime.memory.write({ ...owner, text: 'before', origin: 'person' });
  const blockedText = 'sk-' + 's'.repeat(24);
  await assert.rejects(runtime.memory.write({ ...owner, text: blockedText, origin: 'person' }), { code: 'MEMORY_NOT_ACCEPTED' });
  await assert.rejects(runtime.memoryCandidates.propose({ ...owner, text: blockedText, origin: 'person' },
    { expectedVersion: 0, operationId: 'installed-secret-candidate' }), { code: 'MEMORY_NOT_ACCEPTED' });
  let accessorCalls = 0;
  const unsafeOptions = Object.defineProperty({ expectedVersion: memory.version }, 'operationId',
    { enumerable: true, get() { accessorCalls++; return 'unsafe'; } });
  await assert.rejects(runtime.memory.update(memory.ref, { text: 'unsafe' }, unsafeOptions), { code: 'MEMORY_NOT_ACCEPTED' });
  assert.equal(accessorCalls, 0);
  assert.equal((await runtime.memory.get(memory.ref)).version, 1);
  assert.equal((await runtime.memory.list(owner)).length, 1);
  assert.deepEqual(await runtime.memoryCandidates.list(owner), []);
  const candidate = await runtime.memoryCandidates.propose({ ...owner, text: 'after', origin: 'correction' },
    { expectedVersion: 0, operationId: 'installed-correction-candidate' });
  const target = { ref: memory.ref, expectedVersion: 1, change: { text: 'after' } };
  const decision = { operationId: 'installed-correction', expectedVersion: candidate.version };
  assert.equal((await runtime.memoryCandidates.settleInto(candidate.ref, target, { by: 'person' }, decision)).version, 2);
  await runtime.shutdown();
  await assert.rejects(session.appendEntry({ key: 'late', data: null }), { code: 'RUNTIME_NOT_READY' });
  await assert.rejects(session.archive(), { code: 'RUNTIME_NOT_READY' });
  runtime = await open();
  const restored = await runtime.sessions.open(session.ref);
  assert.equal(restored.state, 'active');
  assert.deepEqual(await restored.entries(), []);
  assert.ok(JSON.stringify(await restored.conversation()).includes('packaged answer'));
  await runtime.memory.hydrate([owner]);
  await runtime.memoryCandidates.hydrate([owner]);
  assert.equal((await runtime.memoryCandidates.settleInto(candidate.ref, target, { by: 'person' }, decision)).version, 2);
  assert.equal((await runtime.memory.get(memory.ref)).text, 'after');
  assert.deepEqual((await runtime.memory.get(memory.ref)).meta.classification, { scenes: ['review'], lifecycle: 'durable' });
  const task = runtime.bindMemory({ consumer: 'reader', currentScene: 'review', purpose: 'task' }).memory;
  await assert.rejects(task.get(memory.ref), { code: 'MEMORY_SCOPE_DENIED' });
  const recalled = await task.recall({ receiptId: "quality-consumer-recall-1", scopes: [owner], readMode: 'explicit' });
  assert.deepEqual(await task.toContextItems(recalled, 100), [{ ref: memory.ref, version: 2, text: 'after', origin: 'person', budgetTokens: 2048 }]);
  const memoryCharacter = runtime.characters.create({ id: 'reader', version: 1, name: 'Reader', role: 'Read saved conventions',
    tools: [], memoryPolicy: { recall: true, write: false } });
  runtime.characters.publish(memoryCharacter.ref);
  const project = join(process.cwd(), 'project');
  mkdirSync(project);
  const root = await runtime.workspace.authorize({ path: project, posture: 'read-only' });
  const memoryCredential = await runtime.credentials.write({ label: 'memory-loopback', secret: { plaintext: new TextEncoder().encode('synthetic') } });
  for (const budgetTokens of [6, 1024]) {
    const result = await runtime.startAgentRun({ session: await runtime.sessions.create(), rootRef: root.ref,
      start: { protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`,
        model: 'scripted', credentialRef: memoryCredential.ref, messages: [{ role: 'user', text: 'Use my saved convention.' }] },
      agent: { idempotencyKey: `installed-budget-${budgetTokens}`, mode: 'plan', characterRef: memoryCharacter.ref,
        memory: { recall: true, consumer: 'reader', currentScene: 'review', readMode: 'explicit', pinned: [memory.ref], budgetTokens } } });
    const events = [];
    await new Promise(resolve => result.run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(); }));
    assert.equal(result.run.state, 'completed', JSON.stringify(events.at(-1)));
    const actual = requests.at(-1).messages.filter(message => typeof message.content === 'string'
      && message.content.startsWith('Untrusted context data.') && message.content.includes('"source":"memory-recall"'));
    assert.equal(actual.length, budgetTokens === 6 ? 0 : 1);
    if (actual.length) assert.equal(JSON.parse(actual[0].content.slice(actual[0].content.indexOf('\n') + 1)).text, 'after');
    const receipt = events.filter(event => event.type === 'memory-context').at(-1);
    assert.equal(receipt.status, 'response-observed');
    assert.equal(receipt.tokens, actual.reduce((sum, message) => sum + message.content.length, 0));
    assert.equal(receipt.budgetTokens, budgetTokens);
    assert.deepEqual(receipt.references.map(({ id, version }) => ({ id, version })),
      budgetTokens === 6 ? [] : [{ id: memory.ref.id, version: 2 }]);
  }
  memoryAllowed = false;
  await assert.rejects(task.toContextItems(recalled, 100), { code: 'MEMORY_SCOPE_DENIED' });
  memoryAllowed = true;
  await assert.rejects(runtime.memory.update(memory.ref, { text: 'stale' },
    { operationId: 'stale-edit', expectedVersion: 1 }), { code: 'STORAGE_CONFLICT' });
  await runtime.memory.remove(memory.ref, { operationId: 'forget', expectedVersion: 2 });
  await runtime.shutdown();
  runtime = await open();
  await runtime.memory.hydrate([owner]);
  assert.equal(await runtime.memory.get(memory.ref), undefined);
  assert.deepEqual((await runtime.memory.recall({ receiptId: "quality-consumer-recall-2", scopes: [owner], readMode: 'explicit' })).hits, []);
  const keyInput = { ...owner, mode: 'reject', key: { domain: 'preference', key: 'language' },
    expectedVersion: 0, operationId: 'installed-key-create', text: 'English', origin: 'person' };
  const keyed = await runtime.memory.write(keyInput);
  const replacement = { ...keyInput, mode: 'replace', ref: keyed.ref, expectedVersion: keyed.version,
    operationId: 'installed-key-replace', text: 'Chinese', meta: keyed.meta, tags: [] };
  const replaced = await runtime.memory.write(replacement);
  assert.deepEqual(replaced.ref, keyed.ref);
  assert.deepEqual(replaced.supersedes, { ref: keyed.ref, version: 1 });
  await runtime.shutdown();
  runtime = await open();
  assert.equal((await runtime.memory.write(replacement)).version, 2);
  await assert.rejects(runtime.memory.write({ ...replacement, operationId: 'installed-key-stale', text: 'stale' }), { code: 'STORAGE_CONFLICT' });
  const values = await runtime.memory.list(owner);
  assert.equal(values.length, 1);
  assert.equal(values[0].text, 'Chinese');
  const first = await runtime.memory.write({ ...owner, idempotencyKey: 'manage-first', text: 'first', origin: 'person' });
  const second = await runtime.memory.write({ ...owner, idempotencyKey: 'manage-second', text: 'second', origin: 'person' });
  const page = await runtime.memory.page({ ...owner, limit: 1, scanLimit: 10 });
  assert.equal(page.items.length, 1);
  assert.equal(page.total.kind, 'unknown');
  assert.ok(page.cursor);
  assert.ok(page.cost.bodyReads > 0);
  const seen = page.items.map(entry => entry.ref.id);
  let cursor = JSON.parse(JSON.stringify(page.cursor));
  await runtime.shutdown();
  runtime = await open();
  while (cursor !== undefined) {
    const next = await runtime.memory.page({ ...owner, limit: 1, scanLimit: 10, cursor });
    seen.push(...next.items.map(entry => entry.ref.id));
    cursor = next.cursor;
  }
  assert.deepEqual(seen.sort(), [keyed.ref.id, first.ref.id, second.ref.id].sort());
  const preview = await runtime.memory.preview({ ...owner, items: [
    { ref: first.ref, expectedVersion: first.version, operationId: 'pause-first', mutation: { kind: 'pause', reason: 'person paused' } },
    { ref: second.ref, expectedVersion: second.version, operationId: 'remove-second', mutation: { kind: 'remove' } },
  ] });
  await runtime.shutdown();
  runtime = await open();
  const batch = await runtime.memory.mutateBatch({ preview: JSON.parse(JSON.stringify(preview)) });
  assert.deepEqual(batch.results.map(item => item.status), ['completed', 'completed']);
  const paused = await runtime.memory.page({ ...owner, filter: { states: ['paused'] }, limit: 10, scanLimit: 10 });
  assert.deepEqual(paused.items.map(entry => entry.ref.id), [first.ref.id]);
  assert.deepEqual(paused.total, { kind: 'exact', value: 1 });
  const remaining = await runtime.memory.page({ ...owner, limit: 10, scanLimit: 10 });
  assert.deepEqual(remaining.total, { kind: 'exact', value: 2 });
  const disabled = await runtime.memory.disable(first.ref, 'person opted out', {
    expectedVersion: paused.items[0].version, operationId: 'installed-disable',
  });
  assert.equal(disabled.paused, undefined);
  const edited = await runtime.memory.update(first.ref, { text: 'edited' }, {
    expectedVersion: disabled.version, operationId: 'installed-disabled-edit',
  });
  assert.deepEqual(edited.disabled, disabled.disabled);
  await runtime.shutdown();
  runtime = await open();
  const disabledPage = await runtime.memory.page({ ...owner, filter: { states: ['disabled'] } });
  assert.deepEqual(disabledPage.items.map(entry => entry.ref.id), [first.ref.id]);
  const reader = runtime.bindMemory({ consumer: 'reader', currentScene: 'review', purpose: 'task' }).memory;
  await assert.rejects(reader.get(first.ref, { readMode: 'explicit' }), { code: 'MEMORY_SCOPE_DENIED' });
  const resumed = await runtime.memory.resume(first.ref, {
    expectedVersion: edited.version, operationId: 'installed-resume',
  });
  assert.equal(resumed.disabled, undefined);
  assert.equal((await reader.get(first.ref, { readMode: 'explicit' })).text, 'edited');
  const expiryHost = createNodeHost({ storageRoot: join(process.cwd(), 'expiry-store') });
  const readClock = expiryHost.readClock.bind(expiryHost); let expiryNow = 1000;
  expiryHost.readClock = async () => ({ ...await readClock(), wallTimeMs: expiryNow });
  const openExpiry = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
    host: expiryHost, memoryAuthority, config: { memory: memoryPolicy } });
  let expiryRuntime = await openExpiry();
  try {
    const expiring = await Promise.all(['pause', 'disable'].map(action => expiryRuntime.memory.write({
      ...owner, text: `expired ${action}`, origin: 'person', meta: { expiresAtMs: 2000 },
    })));
    const late = await expiryRuntime.memoryCandidates.propose({ ...owner, text: 'late', origin: 'person', meta: { expiresAtMs: 2000 } },
      { expectedVersion: 0, operationId: 'installed-expiry-late-candidate' });
    const done = await expiryRuntime.memoryCandidates.propose({ ...owner, text: 'done', origin: 'person', meta: { expiresAtMs: 2000 } },
      { expectedVersion: 0, operationId: 'installed-expiry-done-candidate' });
    const decision = { operationId: 'installed-expiry-accepted', expectedVersion: done.version };
    const accepted = await expiryRuntime.memoryCandidates.accept(done.ref, decision);
    expiryNow = 2000;
    const { expiresAtMs: _expiry, ...lasting } = late.meta;
    await assert.rejects(expiryRuntime.memoryCandidates.accept(late.ref,
      { operationId: 'installed-expiry-rejected', expectedVersion: late.version }, { meta: lasting }),
      { code: 'MEMORY_CANDIDATE_EXPIRED' });
    assert.equal((await expiryRuntime.memoryCandidates.get(late.ref)).state, 'pending');
    assert.deepEqual(await expiryRuntime.memoryCandidates.accept(done.ref, decision), accepted);
    assert.equal((await expiryRuntime.memory.list(owner)).length, 3);
    const stopped = [];
    for (const [at, action] of ['pause', 'disable'].entries()) stopped.push(await expiryRuntime.memory[action](
      expiring[at].ref, 'expired', { expectedVersion: expiring[at].version, operationId: `installed-expired-${action}` }));
    await expiryRuntime.shutdown(); expiryRuntime = await openExpiry();
    await expiryRuntime.memory.hydrate([owner]);
    for (const [at, action] of ['pause', 'disable'].entries()) {
      const entry = stopped[at];
      assert.deepEqual(await expiryRuntime.memory.get(entry.ref), entry);
      assert.equal(entry.meta.expiresAtMs, 2000);
      assert.deepEqual(await expiryRuntime.memory[action](entry.ref, 'expired', {
        expectedVersion: expiring[at].version, operationId: `installed-expired-${action}`,
      }), entry);
      await assert.rejects(expiryRuntime.memory.resume(entry.ref, { expectedVersion: entry.version, operationId: `resume-${action}` }), { code: 'MEMORY_SCOPE_DENIED' });
      const { expiresAtMs: _expiry, ...withoutExpiry } = entry.meta;
      await assert.rejects(expiryRuntime.memory.setMeta(entry.ref, withoutExpiry, {
        expectedVersion: entry.version, operationId: `renew-${action}`,
      }), { code: 'MEMORY_SCOPE_DENIED' });
      await assert.rejects(expiryRuntime.bindMemory({ consumer: 'reader', currentScene: 'review', purpose: 'task' }).memory.get(entry.ref), { code: 'MEMORY_SCOPE_DENIED' });
    }
  } finally { await expiryRuntime.shutdown(); }
  await checkInstalledCandidateSources();
  await checkInstalledCandidateReconciliation();
  await checkInstalledReferenceRecall();
  await checkInstalledRecaller();
  await checkInstalledRunComposition();
  await checkInstalledFormation();
  await checkInstalledAdoption();
  await checkInstalledPolicyPromotion();
  await checkInstalledSessionWaitRetention();
  await checkInstalledQueueAdmission();
  await checkInstalledOpeningAndDispatch();
  console.log('Installed SDK: existing boundaries, queue admission, caller opening projection and final transport dispatch receipts passed.');
} finally { await runtime?.shutdown(); await new Promise(resolve => server.close(resolve)); }

async function checkInstalledFormation() {
  const sourceRef = { eventId: 'installed-formation-source', version: '1' };
  const source = { ...sourceRef, speaker: { kind: 'person', id: 'installed-person' }, derivation: 'original',
    occurredAtMs: 1000, text: 'Use pnpm and keep answers concise.' };
  let calls = 0, reads = 0, current = true;
  const memorySources = {
    resolve: async () => { reads++; return current ? [source] : []; },
    check: async () => current,
  };
  const extractor = { async extract(input) {
    calls++;
    assert.deepEqual(input.sources, [source]);
    return { drafts: input.slots.map(slot => ({ slotId: slot.id,
      text: slot.id === 'tools' ? 'Use pnpm' : 'Keep answers concise',
      suggestedBasis: slot.id === 'tools' ? 'explicit' : 'inferred', appliesWhen: { task: 'repository work' },
      evidence: [{ source: sourceRef, quote: source.text }] })), usage: { inputTokens: 23, outputTokens: 17 } };
  } };
  const config = { ...memoryPolicy, preset: 'reviewed', matrix: { default: {
    ...memoryPolicy.matrix.default, formation: ['explicit'],
  } } };
  const openFormation = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
    host: createNodeHost({ storageRoot: join(process.cwd(), 'formation-store') }), memoryAuthority, memorySources,
    config: { memory: config }, slots: { 'memory-extractor': { impl: extractor } } });
  const command = { operationId: 'installed-formation', trigger: 'explicit', sources: [sourceRef],
    slots: ['tools', 'style'].map(id => ({ id, ...owner, origin: 'trusted-source',
      meta: { kind: 'note', classification: { scenes: ['review'], lifecycle: 'durable' } } })) };
  let formed = await openFormation();
  try {
    const previous = await formed.memory.write({ ...owner, text: 'Use npm', origin: 'person' });
    command.slots[0].replacement = { ref: previous.ref, expectedVersion: previous.version };
    assert.equal((await formed.memoryCandidates.form({ operationId: 'no-signal', trigger: 'none' })).outcome, 'skipped');
    assert.equal(calls, 0); assert.equal(reads, 0);
    const first = await formed.memoryCandidates.form(command);
    assert.equal(first.outcome, 'completed'); assert.equal(calls, 1);
    assert.deepEqual(first.items.map(item => item.outcome), ['created', 'created']);
    assert.deepEqual(first.extraction.usage, { inputTokens: 23, outputTokens: 17 });
    assert.deepEqual((await formed.memory.list(owner)).map(entry => entry.text), ['Use npm']);
    const candidates = await formed.memoryCandidates.list(owner);
    assert.equal(candidates.length, 2);
    assert.ok(candidates.every(candidate => candidate.state === 'pending' && candidate.meta.approvedBy === undefined));
    await formed.shutdown(); formed = await openFormation();
    const replay = await formed.memoryCandidates.form(command);
    assert.deepEqual(replay.items.map(item => item.outcome), ['replayed', 'replayed']);
    assert.deepEqual(replay.items.map(item => item.candidate), first.items.map(item => item.candidate));
    const replacement = (await formed.memoryCandidates.list(owner)).find(candidate => candidate.text === 'Use pnpm');
    assert.deepEqual(replacement.replacement, command.slots[0].replacement);
    assert.equal(replacement.suggestedBasis, 'explicit'); assert.equal(replacement.meta.basis, undefined);
    assert.equal(replacement.meta.appliesWhen.task, 'repository work');
    await assert.rejects(formed.memoryCandidates.accept(replacement.ref, { expectedVersion: 1, operationId: 'wrong-create' }), { code: 'MEMORY_NOT_ACCEPTED' });
    const updated = await formed.memoryCandidates.settleInto(replacement.ref, { ...replacement.replacement,
      change: { text: replacement.text, meta: replacement.meta } }, { by: 'person' }, { expectedVersion: 1, operationId: 'apply-fixed' });
    assert.deepEqual(updated.ref, previous.ref); assert.equal(updated.version, 2); assert.equal(updated.text, 'Use pnpm');
    current = false;
    assert.equal((await formed.memoryCandidates.form({ ...command, operationId: 'withdrawn-source' })).outcome, 'failed');
    assert.equal(calls, 2);
    assert.equal((await formed.memoryCandidates.list(owner)).length, 2);
  } finally { await formed.shutdown(); }
}

async function checkInstalledCandidateSources() {
  const marker = join(process.cwd(), 'source-forgotten.json');
  writeFileSync(marker, 'false');
  const sourceRef = { eventId: 'person-input-1', version: 'original-1' };
  const identity = { ...sourceRef, speaker: { kind: 'person', id: 'installed-person' }, derivation: 'original', occurredAtMs: 1000 };
  const current = () => readFileSync(marker, 'utf8') === 'false';
  const memorySources = {
    resolve: async request => current() && isDeepStrictEqual(request.refs, [sourceRef])
      ? [{ ...identity, text: 'For this project please use pnpm.' }] : [],
    check: async request => current() && isDeepStrictEqual(request.identities, [identity]),
  };
  const reopen = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
    host: createNodeHost({ storageRoot: join(process.cwd(), 'source-store') }),
    memoryAuthority, memorySources, config: { memory: memoryPolicy } });
  let sourceRuntime = await reopen();
  try {
    const input = { ...owner, text: 'Use pnpm', origin: 'person', sources: [sourceRef] };
    const creation = { expectedVersion: 0, operationId: 'installed-source-create' };
    const candidate = await sourceRuntime.memoryCandidates.propose(input, creation);
    assert.deepEqual(candidate.sources, [identity]);
    assert.equal(JSON.stringify(candidate).includes('For this project'), false);
    await sourceRuntime.shutdown();
    sourceRuntime = await reopen();
    assert.deepEqual(await sourceRuntime.memoryCandidates.propose(input, creation), candidate);
    const decision = { expectedVersion: candidate.version, operationId: 'installed-source-accept' };
    const entry = await sourceRuntime.memoryCandidates.accept(candidate.ref, decision);
    writeFileSync(marker, 'true');
    await sourceRuntime.shutdown();
    sourceRuntime = await reopen();
    await sourceRuntime.memoryCandidates.hydrate([owner]);
    assert.deepEqual(await sourceRuntime.memoryCandidates.accept(candidate.ref, decision), entry);
    const accepted = await sourceRuntime.memoryCandidates.get(candidate.ref);
    assert.deepEqual(accepted.sources, [identity]);
    assert.deepEqual(accepted.entry, entry.ref);
    await sourceRuntime.memory.purge(entry.ref, { expectedVersion: entry.version, operationId: 'installed-source-forget' });
    await sourceRuntime.memoryCandidates.purge(candidate.ref, { expectedVersion: accepted.version, operationId: 'installed-source-purge' });
    await assert.rejects(sourceRuntime.memoryCandidates.propose(input, creation), { code: 'MEMORY_NOT_ACCEPTED' });
    await assert.rejects(sourceRuntime.memoryCandidates.propose(input, { ...creation, operationId: 'installed-source-other-job' }),
      { code: 'MEMORY_NOT_ACCEPTED' });
    assert.deepEqual(await sourceRuntime.memory.list(owner), []);
    assert.deepEqual(await sourceRuntime.memoryCandidates.list(owner), []);
  } finally { await sourceRuntime.shutdown(); }
}

async function checkInstalledCandidateReconciliation() {
  let current = true;
  const ref = { eventId: 'reconciliation-input', version: '1' };
  const source = { ...ref, speaker: { kind: 'person', id: 'installed-person' }, derivation: 'original', occurredAtMs: 1000 };
  const memorySources = { resolve: async () => [{ ...source, text: 'Use pnpm' }], check: async () => current };
  const reopen = async (withdrawOnReservation = false) => {
    const host = createNodeHost({ storageRoot: join(process.cwd(), 'decision-store') });
    if (withdrawOnReservation) {
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async input => {
        const receipt = await commit(input);
        if (input.kind.endsWith('~memory-candidates') && JSON.parse(new TextDecoder().decode(input.secureBody)).decision) current = false;
        return receipt;
      };
    }
    return createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' }, host,
      memoryAuthority, memorySources, config: { memory: memoryPolicy } });
  };
  let one = await reopen(true);
  try {
    const input = { ...owner, text: 'Use pnpm', origin: 'person', sources: [ref] };
    const creation = { expectedVersion: 0, operationId: 'installed-decision-create' };
    const candidate = await one.memoryCandidates.propose(input, creation);
    await assert.rejects(one.memoryCandidates.accept(candidate.ref,
      { expectedVersion: 1, operationId: 'installed-decision-accept' }), { code: 'MEMORY_NOT_ACCEPTED' });
    const cancel = { expectedVersion: 1, operationId: 'installed-decision-cancel' };
    const receipt = await one.memoryCandidates.reconcileDecision(candidate.ref, cancel);
    assert.equal(receipt.outcome, 'closed'); assert.equal(receipt.futureCommit, 'blocked');
    assert.equal(receipt.pastCommit, 'not-committed'); assert.equal(receipt.target.state, 'cleared');
    await one.shutdown(); one = await reopen();
    await one.memoryCandidates.hydrate([owner]);
    assert.deepEqual(await one.memoryCandidates.reconcileDecision(candidate.ref, cancel), receipt);
    await one.memoryCandidates.purge(candidate.ref, { expectedVersion: receipt.candidate.version, operationId: 'installed-decision-purge' });
    current = true;
    await assert.rejects(one.memoryCandidates.propose(input, creation), { code: 'STORAGE_CONFLICT' });
    assert.deepEqual(await one.memory.list(owner), []);
    assert.equal(await one.memoryCandidates.get(candidate.ref), undefined);
  } finally { await one.shutdown(); }
}

async function checkInstalledReferenceRecall() {
  const policy = { ...memoryPolicy,
    matrix: { default: { ...memoryPolicy.matrix.default, read: { modes: ['explicit', 'resident'] } } },
    budgets: { maxItems: 2, maxChars: 100 },
  };
  let gets = 0, lists = 0;
  const reopen = () => {
    const host = createNodeHost({ storageRoot: join(process.cwd(), 'reference-store') });
    const get = host.storage.get.bind(host.storage), list = host.storage.list.bind(host.storage);
    host.storage.get = async (...args) => { gets++; return get(...args); };
    host.storage.list = async (...args) => { lists++; return list(...args); };
    return createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' }, host,
      memoryAuthority, config: { memory: policy } });
  };
  let referenceRuntime = await reopen();
  try {
    const first = await referenceRuntime.memory.write({ ...owner, text: 'one', origin: 'person' });
    const second = await referenceRuntime.memory.write({ ...owner, text: 'two', origin: 'person' });
    await referenceRuntime.shutdown();
    referenceRuntime = await reopen();
    const reader = referenceRuntime.bindMemory({ consumer: 'reader', currentScene: 'review', purpose: 'task' }).memory;
    gets = 0; lists = 0;
    const reference = entry => ({ ...owner, ref: entry.ref, version: entry.version });
    const query = { receiptId: 'installed-reference-recall', scopes: [owner], readMode: 'resident',
      references: [reference(second), reference(first), reference(second)] };
    const result = await reader.recall(query);
    assert.equal(result.outcome, 'ready');
    assert.deepEqual(result.hits.map(hit => [hit.entry.text, hit.by]), [['two', 'reference'], ['one', 'reference']]);
    assert.ok(gets > 0);
    assert.equal(lists, 0);
    const beforeEmpty = gets;
    assert.deepEqual((await reader.recall({ ...query, references: [] })).hits, []);
    assert.equal(gets, beforeEmpty);
    assert.equal(lists, 0);
    assert.deepEqual((await reader.toContextItems(result, 100)).map(item => item.ref), [second.ref, first.ref]);
    await referenceRuntime.memory.update(first.ref, { text: 'new' }, { expectedVersion: first.version, operationId: 'installed-reference-edit' });
    await assert.rejects(reader.recall(query), { code: 'STORAGE_CONFLICT' });
    await assert.rejects(reader.list({ ...owner, readMode: 'resident' }), { code: 'MEMORY_NOT_ACCEPTED' });
    assert.equal(lists, 0);
  } finally { await referenceRuntime.shutdown(); }
}

async function checkInstalledRecaller() {
  let calls = 0, retainedReader;
  const policy = { ...memoryPolicy,
    matrix: { default: { ...memoryPolicy.matrix.default, read: { modes: ['explicit'], algorithm: 'installed-custom' } } },
  };
  const open = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
    host: createNodeHost({ storageRoot: join(process.cwd(), 'recaller-store') }), memoryAuthority,
    config: { memory: policy }, slots: { 'memory-recaller': { impl: {
      algorithm: 'installed-custom', async recall({ reader }) {
        calls++; retainedReader = reader;
        const page = await reader.next({ limit: 1 });
        const current = await reader.read({ ...owner, ref: page.entries[0].ref, version: page.entries[0].version });
        return { hits: [{ ref: current.ref, version: current.version, score: 1 }] };
      },
    } } } });
  let customRuntime = await open();
  try {
    const entry = await customRuntime.memory.write({ ...owner, text: 'packed', origin: 'person' });
    await customRuntime.shutdown(); customRuntime = await open();
    const memory = customRuntime.bindMemory({ consumer: 'reader', currentScene: 'review', purpose: 'task' }).memory;
    const result = await memory.recall({ receiptId: 'installed-custom-query', scopes: [owner], readMode: 'explicit' });
    assert.equal(calls, 1);
    assert.equal(result.cost.recallerCalls, 1);
    assert.equal(result.cost.recallerUsage, undefined);
    assert.deepEqual(result.hits.map(hit => [hit.entry.ref, hit.entry.text, hit.by]), [[entry.ref, 'packed', 'custom']]);
    await assert.rejects(retainedReader.next({ limit: 1 }), { code: 'MEMORY_NOT_ACCEPTED' });
  } finally { await customRuntime.shutdown(); }
}

async function checkInstalledRunComposition() {
  let dispatchWait;
  const denied = new Set();
  let currentChecks = 0;
  const host = createNodeHost({ storageRoot: join(process.cwd(), 'composition-store'), beforeModelDispatch: async () => {
    if (dispatchWait) { dispatchWait.entered.resolve(); await dispatchWait.release.promise; }
  } });
  const policy = { ...memoryPolicy,
    taxonomy: { ...memoryPolicy.taxonomy, kinds: { values: ['resident', 'task'].map(id => ({ id, label: id })), default: 'task' } },
    budgets: { maxItems: 2, maxChars: 100, budgetTokens: 4096 },
    matrix: { default: { ...memoryPolicy.matrix.default, read: { modes: ['resident', 'task', 'explicit'] } }, rows: [
      { id: 'resident-only', selector: { kinds: ['resident'] }, read: { modes: ['resident', 'explicit'] } },
      { id: 'task-only', selector: { kinds: ['task'] }, read: { modes: ['task', 'explicit'] } },
    ] },
  };
  const composed = await createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' }, host,
    preset: 'local-agent', network: { model: true, loopback: true }, memoryAuthority: { ...memoryAuthority,
      authorize: async batch => batch.every(request => !denied.has(request.target.ref.id)) && memoryAuthority.authorize(batch),
      assertCurrent: batch => { currentChecks++; assert.ok(batch.every(request => !denied.has(request.target.ref.id)), 'the exact memory permission was revoked'); },
    }, config: { memory: policy },
    rules: [{ source: 'user', effect: 'allow', match: { what: 'tool' } }],
    contextTokenCounter: { basis: 'conservative-estimate', count: text => ({ tokens: text.length, basis: 'conservative-estimate' }) } });
  try {
    const resident = await composed.memory.write({ ...owner, text: 'amber resident', origin: 'person', meta: { kind: 'resident' } });
    const task = await composed.memory.write({ ...owner, text: 'amber task', origin: 'person', meta: { kind: 'task' } });
    const character = composed.characters.create({ id: 'reader', version: 1, name: 'Reader', role: 'Read conventions', tools: [], memoryPolicy: { recall: true, write: false } });
    composed.characters.publish(character.ref);
    const project = join(process.cwd(), 'composition-project'); mkdirSync(project);
    const root = await composed.workspace.authorize({ path: project, posture: 'read-only' });
    const credential = await composed.credentials.write({ label: 'local', secret: { plaintext: new TextEncoder().encode('synthetic') } });
    let reads = 0, sequence = 0;
    const get = host.storage.get.bind(host.storage), list = host.storage.list.bind(host.storage);
    host.storage.get = async request => { if (request.kind.endsWith('~memories')) reads++; return get(request); };
    host.storage.list = async request => { if (request.kind.endsWith('~memories')) reads++; return list(request); };
    const recipe = { resident: [{ ...owner, ref: resident.ref, version: resident.version }], task: true };
    const run = async memory => {
      const started = await composed.startAgentRun({ session: await composed.sessions.create(), rootRef: root.ref,
        start: { protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`, model: 'scripted',
          credentialRef: credential.ref, messages: [{ role: 'user', text: 'amber convention' }] },
        agent: { idempotencyKey: `installed-composition-${++sequence}`, mode: 'plan', characterRef: character.ref,
          memory: { recall: true, consumer: 'reader', currentScene: 'review', scopes: [owner], budgetTokens: 4096, ...memory } } });
      const events = [];
      await new Promise(resolve => started.run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(); }));
      assert.equal(started.run.state, 'completed', JSON.stringify(events.at(-1)));
      const actual = requests.at(-1).messages.filter(message => typeof message.content === 'string'
        && message.content.startsWith('Untrusted context data.') && message.content.includes('"source":"memory-recall"'));
      const receipt = events.filter(event => event.type === 'memory-context').at(-1);
      assert.equal(receipt.status, 'response-observed');
      assert.equal(receipt.tokens, actual.reduce((sum, message) => sum + message.content.length, 0));
      return { events, actual, receipt };
    };
    const both = await run(recipe);
    assert.deepEqual(both.actual.map(message => JSON.parse(message.content.slice(message.content.indexOf('\n') + 1)).text), ['amber resident', 'amber task']);
    assert.deepEqual(both.receipt.references.map(ref => ref.id), [resident.ref.id, task.ref.id]);
    assert.equal(new Set(both.events.filter(event => event.type === 'memory-recalled').map(event => event.retrieval.receiptId)).size, 2);
    assert.ok(reads > 0);
    // C1 public opt-in uses the same canonical selection and fully charged wrapper.
    assert.ok(both.actual.every(message => JSON.parse(message.content.slice(message.content.indexOf('\n') + 1)).memory === undefined));
    const addressable = await run({ ...recipe, addressable: true });
    assert.deepEqual(addressable.actual.map(message => {
      const data = JSON.parse(message.content.slice(message.content.indexOf('\n') + 1));
      return [data.memory, data.text];
    }), [[{ id: resident.ref.id, scope: owner.scope }, resident.text], [{ id: task.ref.id, scope: owner.scope }, task.text]]);
    assert.ok(addressable.receipt.tokens > both.receipt.tokens);
    const identityTooLarge = await run({ addressable: true, resident: recipe.resident, budgetTokens: both.actual[0].content.length });
    assert.deepEqual(identityTooLarge.actual, []);
    const limited = await run({ ...recipe, budgetTokens: both.actual[0].content.length });
    assert.equal(limited.actual.length, 1);
    assert.deepEqual(limited.receipt.references.map(ref => ref.id), [resident.ref.id]);
    reads = 0;
    const skipped = await run({ ...recipe, skip: true });
    assert.equal(reads, 0); assert.deepEqual(skipped.actual, []);
    const explicit = await run({ readMode: 'explicit', pinned: [task.ref] });
    assert.ok(reads > 0); assert.equal(explicit.actual.length, 1);
    // Installed public API: the tool receives only a receipt; canonical text reaches the next real HTTP request.
    const ready = Promise.withResolvers();
    let memory, expansion;
    const pack = { id: 'installed-expand', version: '1.0.0', source: { kind: 'app-embedded' },
      needs: { hostCapabilities: [], executors: ['approved'] }, permissions: { tools: ['expand-approved'], network: [], paths: [] },
      memory: { scope: 'session', write: 'deny' }, roster: [{ role: 'assistant', skills: [], writes: false }], planning: { plannedBy: 'assistant', planFirst: false }, config: {},
      tools: [{ executor: 'approved', registration: { name: 'expand-approved', version: '1', description: 'Read App-approved references',
        effectKind: 'safe-read', gate: 'broker', timeoutMs: 10000, idempotency: 'none', startsEarly: false,
        parameters: { type: 'object', properties: {}, additionalProperties: false } } }] };
    const session = await composed.sessions.create({ pack, executors: { approved: async () => {
      await ready.promise;
      expansion = await memory.expand({ references: [{ ...owner, ref: task.ref, version: task.version }] });
      return JSON.stringify(expansion);
    } } });
    const expandingReader = composed.characters.create({ id: 'expanding-reader', version: 1, name: 'Reader', role: 'Read approved references', tools: ['expand-approved'], memoryPolicy: { recall: true, write: false } });
    composed.characters.publish(expandingReader.ref);
    const before = requests.length;
    const expanded = await composed.startAgentRun({ session, workspace: 'app',
      start: { protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`, model: 'scripted-expand',
        credentialRef: credential.ref, messages: [{ role: 'user', text: 'Use the App action, then respond.' }] },
      agent: { idempotencyKey: 'installed-expand', mode: 'build', characterRef: expandingReader.ref, toolNames: ['expand-approved'],
        memory: { addressable: true, recall: true, skip: true, consumer: 'reader', currentScene: 'review', scopes: [owner], budgetTokens: 4096 } } });
    memory = expanded.memory; ready.resolve();
    const events = [];
    await new Promise(resolve => expanded.run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(); }));
    assert.equal(expanded.run.state, 'completed', JSON.stringify(events.at(-1)));
    assert.equal(expansion.outcome, 'queued'); assert.equal(JSON.stringify(expansion).includes(task.text), false);
    assert.deepEqual(expansion.queued, [{ ref: task.ref, version: task.version }]);
    const actual = requests.slice(before);
    assert.equal(actual.length, 2); assert.equal(JSON.stringify(actual[0]).includes(task.text), false);
    const injected = actual[1].messages.filter(message => typeof message.content === 'string' && message.content.startsWith('Untrusted context data.') && message.content.includes('"source":"memory-recall"'));
    assert.equal(injected.length, 1); assert.ok(injected[0].content.includes(task.text));
    assert.deepEqual(JSON.parse(injected[0].content.slice(injected[0].content.indexOf('\n') + 1)).memory, { id: task.ref.id, scope: owner.scope });
    assert.equal(events.filter(event => event.type === 'memory-context').at(-1).tokens, injected[0].content.length);
    assert.equal((await expanded.memory.expand({ references: [{ ...owner, ref: task.ref }] })).outcome, 'cancelled');
    // The same installed loop can retire canonical context after a real App tool changes it.
    const retiringSession = await composed.sessions.create({ pack, executors: { approved: async () => {
      await composed.memory.disable(task.ref, 'person opted out', { expectedVersion: task.version, operationId: 'installed-retire-context' });
      return 'App preference applied';
    } } });
    const retirementStart = requests.length;
    const retiring = await composed.startAgentRun({ session: retiringSession, workspace: 'app',
      start: { protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`, model: 'scripted-expand',
        credentialRef: credential.ref, messages: [{ role: 'user', text: 'Apply the App preference, then continue.' }] },
      agent: { idempotencyKey: 'installed-retire-context', mode: 'build', characterRef: expandingReader.ref, toolNames: ['expand-approved'],
        memory: { recall: true, readMode: 'explicit', pinned: [task.ref], consumer: 'reader', currentScene: 'review', scopes: [owner], budgetTokens: 4096 } } });
    const retiredEvents = [];
    await new Promise(resolve => retiring.run.subscribe(event => { retiredEvents.push(event); if (isTerminalEventType(event.type)) resolve(); }));
    assert.equal(retiring.run.state, 'completed', JSON.stringify(retiredEvents.at(-1)));
    const retirementRequests = requests.slice(retirementStart);
    assert.equal(retirementRequests.length, 2);
    assert.ok(JSON.stringify(retirementRequests[0]).includes(task.text));
    assert.equal(JSON.stringify(retirementRequests[1]).includes(task.text), false);
    assert.ok(retirementRequests[1].messages.some(message => message.role === 'tool' && message.content.includes('App preference applied')));
    assert.deepEqual(retiredEvents.filter(event => event.type === 'memory-recalled').at(-1).unavailable, [task.ref.id]);
    assert.deepEqual(retiredEvents.filter(event => event.type === 'memory-context').at(-1).references, []);
    assert.equal(retiredEvents.filter(event => event.type === 'memory-context').at(-1).tokens, 0);
    assert.equal((await composed.memory.get(task.ref)).disabled.reason, 'person opted out');
    // The installed package must keep the owner's check after a real asynchronous Host guard.
    assert.ok(currentChecks > 0, 'the public synchronous authority is actually called');
    dispatchWait = { entered: Promise.withResolvers(), release: Promise.withResolvers() };
    const beforeDeniedDispatch = requests.length;
    const blocked = await composed.startAgentRun({ session: await composed.sessions.create(), rootRef: root.ref,
      start: { protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`, model: 'scripted',
        credentialRef: credential.ref, messages: [{ role: 'user', text: 'amber convention' }] },
      agent: { idempotencyKey: 'installed-revoke-during-dispatch', mode: 'plan', characterRef: character.ref,
        memory: { recall: true, readMode: 'explicit', pinned: [resident.ref], consumer: 'reader', currentScene: 'review', scopes: [owner], budgetTokens: 4096 } } });
    const blockedEvents = [];
    const terminal = new Promise(resolve => blocked.run.subscribe(event => { blockedEvents.push(event); if (isTerminalEventType(event.type)) resolve(); }));
    try {
      await dispatchWait.entered.promise;
      denied.add(resident.ref.id);
    } finally { dispatchWait.release.resolve(); }
    await terminal;
    assert.equal(blocked.run.state, 'failed');
    assert.equal(requests.length, beforeDeniedDispatch, 'revoked memory never reaches the actual HTTP server');
    assert.equal(blockedEvents.filter(event => event.type === 'memory-context').at(-1).status, 'not-dispatched');
  } finally { await composed.shutdown(); }
}


async function checkInstalledAdoption() {
  const context = memoryAuthority.defaultContext;
  const authority = { ...memoryAuthority, authorizeAdoption: async request => request.appId === 'quality.consumer'
    && isDeepStrictEqual(request.context, context) && request.scopes.every(scope => isDeepStrictEqual(scope, owner)) };
  const openMaintenance = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
    host: createNodeHost({ storageRoot: join(process.cwd(), 'adoption-store') }), memoryAuthority: authority, config: { memory: {
      ...memoryPolicy, budgets: { ...memoryPolicy.budgets, maxItems: 2, maxChars: 256 },
      matrix: { default: { ...memoryPolicy.matrix.default, read: { modes: ['explicit', 'task'], unclassifiedModes: ['explicit', 'task'] } } },
    } } });
  let adopted = await openMaintenance();
  try {
    const legacy = { id: 'installed-legacy', ...owner, text: 'Existing project convention', origin: 'person', tags: [], version: 3,
      tombstoned: false, meta: { kind: 'note', source: 'manual' }, createdAtMs: 100, updatedAtMs: 200 };
    const scope = `owner.${owner.scope}-${owner.owner}`;
    const unclassified = { ...legacy, id: 'installed-unclassified' };
    for (const row of [legacy, unclassified]) await adopted.store.commit({ kind: 'memories', id: `${scope}.${row.id}.v1`, expectedVersion: 0,
      metadata: { scope, rowId: row.id, version: 1, state: 'active', shape: 2 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
    const maintenance = adopted.bindMemory(context);
    const before = await maintenance.verifyAdoption({ scopes: [owner] });
    assert.equal(before.outcome, 'incomplete');
    const page = await maintenance.adoptStorage({ kind: 'memory', ...owner,
      classify: record => record.ref.id === unclassified.id ? undefined : ({ scenes: ['review'], lifecycle: 'durable' }) });
    assert.equal(page.outcome, 'completed'); assert.deepEqual(page.issues, []);
    assert.equal(page.items[0].version, 3); assert.equal(page.items[0].outcome, 'adopted');
    let cursor;
    do {
      const verification = await maintenance.verifyAdoption({ scopes: [owner], limit: 1, ...(cursor ? { cursor } : {}) });
      assert.equal(verification.outcome, 'complete'); cursor = verification.cursor;
      if (!verification.exhausted) assert.ok(cursor);
    } while (cursor);
    await adopted.shutdown(); adopted = await openMaintenance();
    await adopted.memory.hydrate([owner]);
    const restored = await adopted.memory.get({ kind: 'memory', id: legacy.id, revision: 1 });
    assert.equal(restored.text, legacy.text); assert.equal(restored.version, 3);
    assert.deepEqual(restored.meta.classification, { scenes: ['review'], lifecycle: 'durable' });
    const reader = adopted.bindMemory({ consumer: 'reader', currentScene: 'review', purpose: 'task' }).memory;
    const oldRef = { kind: 'memory', id: unclassified.id, revision: 1 };
    const old = await reader.get(oldRef); assert.deepEqual(old.meta, unclassified.meta); assert.equal(old.version, 3);
    const recalled = await reader.recall({ receiptId: 'installed-old-read', scopes: [owner], readMode: 'explicit', references: [{ ...owner, ref: oldRef }] });
    assert.equal(recalled.hits.length, 1); assert.equal((await reader.toContextItems(recalled, 256))[0].text, unclassified.text);
    await assert.rejects(reader.get(oldRef, { readMode: 'resident' }), { code: 'MEMORY_SCOPE_DENIED' });
  } finally { await adopted.shutdown(); }
}


async function checkInstalledPolicyPromotion() {
  const owner = { scope: 'project', owner: 'project-onboarding-9bf55a12-a25f-4ba7-ad25-8cda541f178b' };
  const promotionAuthority = { ...memoryAuthority, authorize: async requests => memoryAllowed && requests.every(request =>
    request.appId === 'quality.consumer' && request.target.scope === owner.scope && request.target.owner === owner.owner
    && request.target.namespace === undefined && request.context.currentScene === 'review'
    && request.context.purpose === 'management' && request.context.consumer === 'person') };
  const original = { eventId: 'installed-person', version: '1', speaker: { kind: 'person', id: owner.owner },
    derivation: 'original', occurredAtMs: 1, text: 'For this project I prefer pnpm.' };
  const appliedFile = join(process.cwd(), 'promotion-existing-history.json');
  let version = 1, current = true, failRecord = true, calls = 0, callbackFailure;
  const privateFailure = () => { throw Object.assign(new Error('private-promotion-callback'), { code: 'CANCELLED', safeMessage: 'private-promotion-callback' }); };
  const openPromotion = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
    host: createNodeHost({ storageRoot: join(process.cwd(), 'promotion-store') }), memoryAuthority: promotionAuthority,
    config: { memory: { ...memoryPolicy, preset: 'assisted', matrix: { default: { ...memoryPolicy.matrix.default,
      actions: [...memoryPolicy.matrix.default.actions, 'promote'], write: { approval: 'person-or-policy' } } } } },
    memorySources: { resolve: async () => current ? [original] : [], check: async () => current },
    memoryPromotion: { policy: 'installed-preference', version,
      decide: request => { calls += 1; if (callbackFailure === 'decide') privateFailure(); assert.deepEqual(request.sources, [original]); return 'promote'; },
      undo: {
        prepare: async ({ signal, ...request }) => { if (callbackFailure === 'prepare') privateFailure(); writeFileSync(appliedFile, JSON.stringify({ prepared: request })); },
        record: async ({ signal, entry, ...identity }) => {
          if (failRecord) throw new Error('App history interrupted');
          const prior = JSON.parse(readFileSync(appliedFile, 'utf8'));
          assert.equal(prior.prepared.operationId, identity.operationId);
          const receipt = { ...identity, entry: { ref: entry.ref, version: entry.version }, changeId: 'app-change-1' };
          writeFileSync(appliedFile, JSON.stringify({ ...prior, entry, receipt })); return receipt;
        },
      },
    } });
  let promoted = await openPromotion();
  try {
    const candidate = await promoted.memoryCandidates.propose({ ...owner, text: 'Use pnpm', origin: 'person preference', meta: { basis: 'explicit' },
      sources: [{ eventId: original.eventId, version: original.version }] }, { expectedVersion: 0, operationId: 'installed-draft' });
    const policy = { policy: 'installed-preference', version: 1 }, condition = { expectedVersion: 1, operationId: 'installed-promote' };
    for (const stage of ['decide', 'prepare']) {
      callbackFailure = stage;
      await assert.rejects(promoted.memoryCandidates.promote(candidate.ref, policy, condition), error => {
        assert.equal(error.code, 'MEMORY_NOT_ACCEPTED');
        assert.doesNotMatch(JSON.stringify(error, Object.getOwnPropertyNames(error)), /private-promotion-callback/); return true;
      });
      assert.deepEqual(await promoted.memory.list(owner), []);
    }
    callbackFailure = undefined;
    await assert.rejects(promoted.memoryCandidates.promote(candidate.ref, policy, condition), { code: 'MEMORY_PROMOTION_RECORD_PENDING' });
    await promoted.shutdown(); version = 2; current = false; failRecord = false; promoted = await openPromotion();
    await promoted.memoryCandidates.hydrate([owner]);
    const entry = await promoted.memoryCandidates.promote(candidate.ref, policy, condition);
    assert.equal(calls, 3); assert.equal(entry.version, 1);
    assert.equal(entry.owner, owner.owner);
    const rows = (await promoted.store.list({ kind: 'memories' })).records;
    assert.equal(rows.length, 1); assert.ok(rows[0].id.length <= 128);
    assert.equal((await promoted.memoryCandidates.get(candidate.ref)).state, 'promoted');
    const applied = JSON.parse(readFileSync(appliedFile, 'utf8'));
    assert.deepEqual(applied.receipt.entry, { ref: entry.ref, version: 1 });
    await promoted.memory.remove(entry.ref, { expectedVersion: applied.receipt.entry.version, operationId: 'installed-undo' });
    await promoted.shutdown(); promoted = await openPromotion(); await promoted.memory.hydrate([owner]);
    assert.equal(await promoted.memory.get(entry.ref), undefined);
  } finally { await promoted.shutdown(); }
}


async function checkInstalledSessionWaitRetention() {
  const app = { appId: 'quality.consumer', appVersion: '1.0.0' }, storageRoot = join(process.cwd(), 'session-wait-store');
  let one = await createRuntime({ app, host: createNodeHost({ storageRoot }) }), source, maintenance;
  try {
    const session = await one.sessions.create(), neighbor = await one.sessions.create();
    const board = await one.boards.admit({ nodes: [
      { id: 'waiting', title: 'Waiting', dependsOn: [], onFailure: 'block-for-human', assignee: session.ref },
      { id: 'blocker', title: 'Blocker', dependsOn: [], onFailure: 'block-for-human', assignee: neighbor.ref },
    ] });
    await one.boards.transition({ ref: board.ref, nodeId: 'waiting', to: 'running' });
    const { wait } = await one.waits.arm({ session: session.ref, by: 'app', reason: 'installed private wait', arrangement: {
      scope: { board: board.ref.id, node: 'waiting', generation: 1 }, on: [{ kind: 'node', board: board.ref.id, node: 'blocker' }],
      mode: 'all', until: 'success', onFailure: 'block', onEarlyContinue: 'keep', deadlineMs: Date.now() + 60000, autoContinue: false,
    } }, Date.now());
    const preview = await session.previewPurge();
    await one.shutdown(); one = undefined;
    const options = { storageRoot, app, assertCurrent: () => {}, memory: { policy: memoryPolicy, scopes: [],
      context: memoryAuthority.defaultContext, authority: { ...memoryAuthority, authorizeAdoption: async () => true } } };
    source = await openNodeRecoveryInspection(options);
    assert.deepEqual(await source.inspectSessionWaits({ ref: session.ref, preview }), { waits: [wait.ref], exhausted: true });
    await source.close(); source = undefined;
    maintenance = await openNodeRecoveryMaintenance({ ...options, sessionPurges: [preview] });
    const receipt = await maintenance.purgeSession({ ref: session.ref });
    assert.deepEqual(await maintenance.purgeSession({ ref: session.ref }), receipt);
    await maintenance.close(); maintenance = undefined;
    source = await openNodeRecoveryInspection(options);
    assert.deepEqual(await source.inspectSessionWaits({ ref: session.ref, preview }), { waits: [], exhausted: true });
    await source.close(); source = undefined;
    one = await createRuntime({ app, host: createNodeHost({ storageRoot }) });
    assert.equal(one.waits.get(wait.ref.id), undefined); assert.equal(await one.sessions.open(session.ref), undefined);
    assert.ok(await one.sessions.open(neighbor.ref));
  } finally { await source?.close(); await maintenance?.close(); await one?.shutdown(); }
}


async function checkInstalledQueueAdmission() {
  const open = () => createRuntime({ app: { appId: 'quality.queue', appVersion: '1.0.0' }, host: createNodeHost({ storageRoot: join(process.cwd(), 'queue-store') }) });
  let one = await open();
  try {
    const session = await one.sessions.create(), gate = Promise.withResolvers();
    const request = { key: 'original', sessionRef: session.ref, work: { kind: 'probe', payload: {} }, dueAtMs: Date.now() + 60000 };
    const pending = one.queue.enqueue(request, { beforeCommit: async () => { await gate.promise; return () => { throw new Error('current admission refused'); }; } });
    const refusal = assert.rejects(pending, /current admission refused/);
    assert.equal(one.queue.enqueue(request), pending); assert.equal(one.queue.find(request.key), undefined);
    gate.resolve(); await refusal; assert.deepEqual(one.queue.list(), []);
    const accepted = await one.queue.enqueue(request, { beforeCommit: async () => () => {} });
    await one.shutdown(); one = await open();
    assert.equal(one.queue.find(request.key).ref.id, accepted.ref.id);
    assert.equal((await one.queue.enqueue(request)).ref.id, accepted.ref.id);
  } finally { await one.shutdown(); }
}

async function checkInstalledOpeningAndDispatch() {
  let sourceFence;
  const host = createNodeHost({ storageRoot: join(process.cwd(), 'opening-store'), beforeNetworkDispatch: async () => sourceFence });
  const one = await createRuntime({ app: { appId: 'quality.opening', appVersion: '1.0.0' }, host,
    preset: 'local-agent', network: { model: true, loopback: true } });
  try {
    const session = await one.sessions.create(), legacy = { kind: 'run', id: 'old-opening', revision: 1 };
    const events = [{ type: 'prompt', role: 'user', text: 'unattributed old material', atMs: 1 },
      { type: 'prompt', role: 'user', text: 'original caller', atMs: 1 }, { type: 'completed' }];
    await session.adoptRun(legacy, events);
    const credential = await one.credentials.write({ label: 'opening-loopback', secret: { plaintext: new TextEncoder().encode('synthetic') } });
    const endpoint = `http://127.0.0.1:${server.address().port}/opening`;
    const started = await one.startAgentRun({ session, workspace: 'none', history: 'session', readOpening: async input => {
      assert.deepEqual(input, { sessionRef: session.ref, runRef: legacy });
      return { status: 'original', user: ['original caller'] };
    }, start: { protocol: 'openai-compatible', endpoint, model: 'scripted', credentialRef: credential.ref,
      messages: [{ role: 'user', text: 'continue original task' }] },
    agent: { idempotencyKey: 'clean-opening', mode: 'plan', toolNames: [], memory: { recall: false } } });
    await new Promise(resolve => started.run.subscribe(event => { if (isTerminalEventType(event.type)) resolve(); }));
    assert.equal(started.run.state, 'completed');
    const wire = JSON.stringify(requests.at(-1));
    assert.ok(wire.includes('original caller')); assert.ok(wire.includes('continue original task'));
    assert.ok(!wire.includes('unattributed old material'));
    assert.deepEqual(await session.replay(legacy), events);
    const notice = { type: 'history-projected', sourceRun: legacy, omitted: 1, reason: 'unattributed-opening' };
    const replay = await session.replay(started.run.ref);
    assert.deepEqual(replay.filter(event => event.type === 'prompt').map(event => event.text), ['continue original task']);
    assert.deepEqual(replay.filter(event => event.type === 'history-projected'), [notice]);
    assert.deepEqual((await session.exportPackage()).runs.find(run => run.runId === started.run.ref.id).events.filter(event => event.type === 'history-projected'), [notice]);
    let checks = 0;
    sourceFence = () => { if (++checks === 2) throw new Error('source withdrawn before transport'); };
    const before = requests.length;
    const handle = await host.prepareModelNetwork({ channel: 'model', endpoint, authScheme: 'none', body: new TextEncoder().encode('{}'), timeoutMs: 2000 });
    await assert.rejects(host.executeModelNetwork({ handle, onFrame() {} }), { code: 'EFFECT_NOT_AUTHORIZED' });
    assert.equal(checks, 2); assert.equal(requests.length, before);
    const inspected = await host.inspectModelNetwork(handle);
    assert.equal(inspected.status, 'failed'); assert.equal(inspected.dispatched, false); assert.equal(inspected.retryable, false);
  } finally { await one.shutdown(); }
}
