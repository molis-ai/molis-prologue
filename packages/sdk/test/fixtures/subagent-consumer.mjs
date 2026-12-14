import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createRuntime, isTerminalEventType } from '@prologue/sdk';
import { createNodeHost } from '@prologue/sdk/node';

const requests = [];
let parentCalls = 0;
const frame = delta => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`;
const server = createServer(async (request, response) => {
  let body = ''; for await (const chunk of request) body += chunk;
  requests.push(body);
  const child = JSON.parse(body).messages.some(row => row.role === 'user' && JSON.stringify(row.content).includes('CHILD_TASK'));
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  response.end(child ? frame({ content: body.includes('follow-up') ? 'second result' : 'first result' })
    : ++parentCalls === 1 ? frame({ tool_calls: [{ index: 0, id: 'dispatch', function: { name: 'dispatch-subagent',
      arguments: JSON.stringify({ instruction: 'CHILD_TASK', tools: [], idempotencyKey: 'kid', background: true }) } }] })
      : frame({ content: 'parent done' }));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const app = { appId: 'installed.child-input', appVersion: '1.0.0' };
const open = () => createRuntime({ app, host: createNodeHost({ storageRoot: join(process.cwd(), 'child-store') }),
  preset: 'local-agent', network: { model: true, loopback: true }, rules: [{ source: 'user', effect: 'allow', match: { what: 'tool' } }] });
const finished = run => new Promise((resolve, reject) => run.subscribe(event => {
  if (isTerminalEventType(event.type)) event.type === 'completed' ? resolve() : reject(new Error(event.type));
}));
const until = async read => {
  for (let i = 0; i < 100; i++) { if (await read()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  throw new Error('The original owner did not commit its update');
};
let runtime;
try {
  runtime = await open();
  const credentialRef = (await runtime.credentials.write({ label: 'synthetic', secret: { plaintext: new TextEncoder().encode('test-only') } })).ref;
  const start = { protocol: 'openai-compatible', endpoint: `http://127.0.0.1:${server.address().port}/chat`, model: 'scripted', credentialRef };
  const parent = await runtime.sessions.create();
  const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [{ id: 'root', title: 'root',
    dependsOn: [], onFailure: 'block-for-human', assignee: parent.ref }] });
  let observed;
  const launched = await runtime.startAgentRun({ session: parent, workspace: 'app', collaboration: { board: board.ref.id, node: 'root' },
    start: { ...start, messages: [{ role: 'user', text: 'parent task' }] }, agent: { idempotencyKey: 'parent', mode: 'build', toolNames: ['dispatch-subagent'] },
    subagents: { onStarted: child => { observed = child; child.control.pause(); } } });
  await finished(launched.run);
  const child = runtime.subagents.list()[0];
  const target = { child: child.ref, parent: { session: parent.ref, run: launched.run.ref }, expectedRun: child.run };
  const message = { ...target, text: 'Exact user input in the child', key: 'input-one' };
  const receipt = await runtime.subagents.send(message);
  assert.deepEqual(await runtime.subagents.send(message), { ...receipt, replayed: true });
  observed.control.resume(); await finished(observed.run);
  await until(() => runtime.subagents.get(child.ref).state === 'completed');
  const prompts = (await observed.childSession.replay(child.run)).filter(event => event.type === 'prompt' && event.steerId);
  assert.equal(prompts.length, 1); assert.equal(prompts[0].text, message.text);
  assert.ok(requests.some(body => body.includes(message.text)));
  const command = { command: 'child-followup', key: 'one', fingerprint: 'same-child-and-text' };
  let next;
  const original = await runtime.idempotent(command, async () => {
    const result = await runtime.subagents.continue({ child: child.ref, expected: target, history: 'session',
      start: { ...start, messages: [{ role: 'user', text: 'follow-up' }] }, agent: { idempotencyKey: 'second', mode: 'build' } });
    next = result.run; return { child: child.ref, run: next.ref };
  });
  await finished(next);
  await until(() => runtime.delivery.list({ to: parent.ref }).some(one => one.state === 'completed' &&
    one.attachments.some(link => link.kind === 'subagent-result' && link.id === next.ref.id)));
  await runtime.shutdown(); const requestCount = requests.length;
  runtime = await open();
  assert.deepEqual(await runtime.inspectIdempotent(command), { state: 'completed', value: original.value });
  assert.deepEqual(await runtime.idempotent(command, async () => { throw new Error('duplicate execution'); }), { ...original, replayed: true });
  assert.deepEqual(runtime.subagents.get(child.ref).attempts, [child.run, next.ref]);
  const restored = await runtime.sessions.open(parent.ref);
  assert.equal((await restored.terminalRuns()).length, 1);
  assert.equal(requests.length, requestCount);
  const again = (await runtime.credentials.write({ label: 'reopened', secret: { plaintext: new TextEncoder().encode('test-only') } })).ref;
  const receive = await restored.startRun({ ...start, credentialRef: again, messages: [{ role: 'user', text: 'check child reports' }] });
  await finished(receive);
  const notices = (await restored.replay(receive.ref)).filter(e => e.type === 'prompt' && e.source === 'peer');
  assert.equal(notices.filter(one => one.text.includes(receipt.inputId)).length, 1);
  assert.equal(notices.filter(one => one.text.includes(`run ${next.ref.id}`)).length, 1);
  assert.equal(requests.length, requestCount + 1);
  assert.ok(requests.at(-1).includes(receipt.inputId));
  console.log('Installed SDK: exact child input, same-child continuation, parent reports and request recovery passed.');
} finally {
  await runtime?.shutdown();
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
