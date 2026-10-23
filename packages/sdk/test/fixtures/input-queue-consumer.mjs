// S2 (docs/slices/input-queue.md): copy into a clean consumer after installing the packed SDK; no source imports.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { createRuntime, isTerminalEventType, projectInputReceipts } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const bodies = [];
const original = { text: "RAW_PERSON_NOT_A_SECOND_MODEL_MESSAGE", source: "person" };
let held;
const frame = text => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;
const server = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  bodies.push(body);
  response.writeHead(200, { "content-type": "text/event-stream" });
  if (bodies.length === 1) {
    held = response;
    response.write(frame("working"));
  } else {
    response.end(`${frame("finished")}data: [DONE]\n\n`);
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const storageRoot = join(process.cwd(), "queue-store");
const open = () => createRuntime({
  app: { appId: "prologue.queue.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot }), preset: "local-agent",
  network: { model: true, loopback: true },
});
const startOf = (endpoint, credentialRef, text) => ({
  protocol: "openai-compatible", endpoint, credentialRef, model: "scripted", messages: [{ role: "user", text }],
});
const finished = run => new Promise(resolve => {
  const events = [];
  run.subscribe(event => {
    events.push(event);
    if (isTerminalEventType(event.type)) resolve(events);
  });
});
let runtime;
try {
  runtime = await open();
  const endpoint = `http://127.0.0.1:${server.address().port}/chat`;
  const session = await runtime.sessions.create();
  let credential = await runtime.credentials.write({ label: "local-test", secret: { plaintext: new TextEncoder().encode("synthetic") } });

  // One run is stopped with an unread supplement; it stays in the Session queue with the same id.
  const first = await runtime.startAgentRun({ session, workspace: "none", start: startOf(endpoint, credential.ref, "go"),
    agent: { idempotencyKey: "queue-first", toolNames: [] } });
  const events = [];
  let began;
  const streaming = new Promise(resolve => { began = resolve; });
  const firstEnded = new Promise(resolve => first.run.subscribe(event => {
    events.push(event);
    if (event.type === "text-delta") began();
    if (isTerminalEventType(event.type)) { began(); resolve(event); }
  }));
  await streaming;
  const unread = await first.control.steer({ text: "QUEUED keep the fixtures", key: "c-1", source: "app", original });
  first.control.stop("cancelled");
  assert.equal((await firstEnded).type, "cancelled");
  held.destroy();

  // The app queues one more on its own; same key and content is the same input, different content conflicts.
  const submitted = { text: "QUEUED write the changelog", key: "c-2" };
  const queuing = session.queueInput(submitted);
  submitted.text = "mutated by caller";
  const direct = await queuing;
  assert.deepEqual(await session.queueInput({ text: "QUEUED write the changelog", key: "c-2" }), { inputId: direct.inputId, replayed: true });
  await assert.rejects(session.queueInput({ text: "QUEUED other", key: "c-2" }), { code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  const dropped = await session.queueInput({ text: "QUEUED withdraw me" });
  await session.withdrawQueuedInput(dropped.inputId);
  await session.withdrawQueuedInput(dropped.inputId);
  const before = await session.inputQueue();
  const originalTimes = new Map(before.queued.map(one => [one.inputId, one.acceptedAtMs]));
  assert.ok([...originalTimes.values()].every(Number.isFinite));
  assert.equal(before.carry, "ask");
  assert.deepEqual(before.queued[0].original, original);
  assert.deepEqual(before.queued.map(one => [one.inputId, one.from?.run]), [[unread.steerId, first.run.ref.id], [direct.inputId, undefined]]);
  assert.deepEqual(before.settled.map(one => [one.inputId, one.outcome]), [[dropped.inputId, "withdrawn"]]);

  // Close and reopen on the same disk: the queue is the same; keys still deduplicate.
  const sessionRef = session.ref;
  await runtime.shutdown();
  runtime = await open();
  credential = await runtime.credentials.write({ label: "local-test", secret: { plaintext: new TextEncoder().encode("synthetic") } });
  const reopened = await runtime.sessions.open(sessionRef);
  assert.deepEqual(await reopened.inputQueue(), before);
  assert.deepEqual(await reopened.locateInput(direct.inputId), { state: "queued", input: before.queued[1] });
  assert.deepEqual(await reopened.locateInput(dropped.inputId), { state: "withdrawn", inputId: dropped.inputId });
  assert.equal(await reopened.locateInput("missing"), undefined);
  assert.deepEqual(await reopened.queueInput({ text: "QUEUED keep the fixtures", key: "c-1", source: "app", original }), { inputId: unread.steerId, replayed: true });

  // Not asked to carry: the continuation does not see the queued text, and the queue is unchanged.
  const plain = await runtime.startAgentRun({ session: reopened, workspace: "none", start: startOf(endpoint, credential.ref, "what next?"),
    agent: { idempotencyKey: "queue-plain", toolNames: [] }, history: "session" });
  assert.equal((await finished(plain.run)).at(-1).type, "completed");
  assert.doesNotMatch(bodies.at(-1), /QUEUED keep the fixtures|QUEUED write the changelog/);
  assert.match(bodies.at(-1), /input-unread/);
  assert.equal((await reopened.inputQueue()).queued.length, 2);

  // Asked to carry: the real request carries the text; same ids, marked carried, read by the kept reply.
  const carried = await runtime.startAgentRun({ session: reopened, workspace: "none", start: startOf(endpoint, credential.ref, "carry on"),
    agent: { idempotencyKey: "queue-carry", toolNames: [] }, history: "session", queued: "carry" });
  const carriedEvents = await finished(carried.run);
  assert.equal(carriedEvents.at(-1).type, "completed");
  assert.match(bodies.at(-1), /QUEUED keep the fixtures/);
  assert.match(bodies.at(-1), /QUEUED write the changelog/);
  assert.doesNotMatch(bodies.at(-1), /mutated by caller|QUEUED withdraw me/);
  const receipts = projectInputReceipts(carriedEvents);
  assert.deepEqual(receipts[0].original, original);
  assert.ok(bodies.every(body => !body.includes(original.text)));
  const exported = await reopened.exportPackage();
  assert.equal(exported.formatVersion, 2);
  const imported = await runtime.sessions.import(exported);
  assert.deepEqual(projectInputReceipts(await imported.replay(carried.run.ref))[0].original, original);
  assert.deepEqual(receipts.map(one => one.acceptedAtMs), receipts.map(one => originalTimes.get(one.steerId)));
  const callId = carriedEvents.filter(event => event.type === "usage-recorded").at(-1).callId;
  assert.deepEqual(receipts.map(one => [one.steerId, one.state, one.readBy, one.carried]), [
    [unread.steerId, "read", callId, { from: first.run.ref.id }],
    [direct.inputId, "read", callId, {}],
  ]);
  const after = await reopened.inputQueue();
  assert.deepEqual(await reopened.locateInput(direct.inputId), { state: "run", inputId: direct.inputId, run: carried.run.ref });
  assert.deepEqual(after.queued, []);
  assert.deepEqual(after.settled.map(one => [one.inputId, one.outcome]), [
    [dropped.inputId, "withdrawn"], [unread.steerId, "carried"], [direct.inputId, "carried"],
  ]);
  await assert.rejects(runtime.startAgentRun({ session: reopened, workspace: "none", start: startOf(endpoint, credential.ref, "again"),
    agent: { idempotencyKey: "queue-again", toolNames: [] }, queued: [unread.steerId] }), { code: "AGENT_START_INVALID" });
  process.stdout.write("S2 passed: installed package, Node Host, HTTP, queue, carry, receipts and disk reopen\n");
} finally {
  await runtime?.shutdown();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
