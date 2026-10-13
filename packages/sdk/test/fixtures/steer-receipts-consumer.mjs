// S1-10: copy into a clean consumer after installing the packed SDK; no source imports.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { createRuntime, isTerminalEventType, projectInputReceipts } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const bodies = [];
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
const storageRoot = join(process.cwd(), "receipt-store");
const open = () => createRuntime({
  app: { appId: "prologue.receipts.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot }), preset: "local-agent",
  network: { model: true, loopback: true },
});
let runtime;
try {
  runtime = await open();
  const session = await runtime.sessions.create();
  const credential = await runtime.credentials.write({ label: "local-test", secret: { plaintext: new TextEncoder().encode("synthetic") } });
  const start = {
    protocol: "openai-compatible", endpoint: `http://127.0.0.1:${server.address().port}/chat`,
    credentialRef: credential.ref, model: "scripted", messages: [{ role: "user", text: "go" }],
  };
  const { run, control } = await runtime.startAgentRun({ session, workspace: "none", start,
    agent: { idempotencyKey: "first-run", toolNames: [] } });
  const events = [];
  let began;
  let ended;
  const streaming = new Promise(resolve => { began = resolve; });
  const terminal = new Promise(resolve => { ended = resolve; });
  run.subscribe(event => {
    events.push(event);
    if (event.type === "text-delta") began();
    if (isTerminalEventType(event.type)) { began(); ended(event); }
  });
  await streaming;
  const input = { text: "keep this instruction", key: "one", source: "app", about: "prior-input" };
  const accepting = control.steer(input);
  input.text = "mutated by caller";
  input.source = "person";
  const kept = await accepting;
  assert.deepEqual(await control.steer({ text: "keep this instruction", key: "one", source: "app", about: "prior-input" }),
    { steerId: kept.steerId, replayed: true });
  assert.throws(() => control.steer({ text: "different content", key: "one" }), { code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  const dropped = await control.steer({ text: "withdraw this instruction" });
  await control.withdrawSteer(dropped.steerId);
  await control.withdrawSteer(dropped.steerId);
  held.end("data: [DONE]\n\n");
  assert.equal((await terminal).type, "completed");
  assert.throws(() => control.withdrawSteer(dropped.steerId), { code: "RUN_NOT_RUNNING" });
  assert.equal(bodies.length, 2);
  assert.match(bodies[1], /keep this instruction/);
  assert.match(bodies[1], /app note, not the person's words/);
  assert.doesNotMatch(bodies[1], /withdraw this instruction|mutated by caller/);
  const receipts = projectInputReceipts(events);
  assert.deepEqual(receipts.map(item => [item.steerId, item.state]), [[kept.steerId, "read"], [dropped.steerId, "withdrawn"]]);
  assert.equal(receipts[0].source, "app");
  assert.equal(receipts[0].about, "prior-input");
  assert.equal(receipts[0].readBy, events.filter(event => event.type === "usage-recorded").at(-1).callId);
  assert.equal(events.filter(event => event.type === "prompt" && event.steerId === kept.steerId).length, 1);
  assert.equal(events.filter(event => event.type === "steer-withdrawn").length, 1);
  const sessionRef = session.ref;
  const runRef = run.ref;
  await runtime.shutdown();
  runtime = await open();
  const reopened = await runtime.sessions.open(sessionRef);
  assert.deepEqual(projectInputReceipts(await reopened.replay(runRef)), receipts);
  assert.equal(bodies.length, 2);
  process.stdout.write("S1-10 passed: installed package, Node Host, HTTP, receipts and disk replay\n");
} finally {
  await runtime?.shutdown();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
