import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createRuntime, buildExport, isTerminalEventType } from '@prologue/sdk';
import { createNodeHost } from '@prologue/sdk/node';
const server = createServer(async (request, response) => {
  for await (const _ of request) { /* Drain the actual request. */ }
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'packaged answer' } }] })}\n\ndata: [DONE]\n\n`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const open = () => createRuntime({ app: { appId: 'quality.consumer', appVersion: '1.0.0' },
  host: createNodeHost({ storageRoot: join(process.cwd(), 'store') }), network: { model: true, loopback: true } });
let runtime;
try {
  runtime = await open();
  runtime.collections.register({ id: 'notes', shapeVersion: 1, sensitivity: 'header-only' });
  const notes = runtime.collections.open('notes');
  await assert.rejects(notes.create({ id: 'bad', header: { profile: [{ apiKey: 'synthetic' }] } }), { code: 'APPDATA_HEADER_UNSAFE' });
  assert.deepEqual((await notes.list()).rows, []);
  const bad = buildExport({ sessionId: 'external', runs: [{ runId: 'bad', events: [{ type: 'tool-call', call: null }, { type: 'cancelled' }] }] });
  const before = await runtime.sessions.list();
  await assert.rejects(runtime.sessions.import(bad), { code: 'SESSION_EXPORT_INVALID' });
  assert.deepEqual(await runtime.sessions.list(), before);
  const session = await runtime.sessions.create();
  const credential = await runtime.credentials.write({ label: 'loopback', secret: { plaintext: new TextEncoder().encode('synthetic') } });
  const run = await session.startRun({ protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`,
    model: 'scripted', credentialRef: credential.ref, messages: [{ role: 'user', text: 'hello' }] });
  await new Promise(resolve => run.subscribe(event => { if (isTerminalEventType(event.type)) resolve(); }));
  assert.equal(run.state, 'completed');
  const exported = await session.exportPackage();
  const imported = await runtime.sessions.import(exported);
  assert.ok(JSON.stringify(await imported.conversation()).includes('packaged answer'));
  await runtime.shutdown();
  await assert.rejects(session.appendEntry({ key: 'late', data: null }), { code: 'RUNTIME_NOT_READY' });
  await assert.rejects(session.archive(), { code: 'RUNTIME_NOT_READY' });
  runtime = await open();
  const restored = await runtime.sessions.open(session.ref);
  assert.equal(restored.state, 'active');
  assert.deepEqual(await restored.entries(), []);
  assert.ok(JSON.stringify(await restored.conversation()).includes('packaged answer'));
  console.log('Installed SDK: boundary rejection, loopback HTTP, import replay and disk reopen passed.');
} finally { await runtime?.shutdown(); await new Promise(resolve => server.close(resolve)); }
