// P2g (docs/slices/taskboard-collaboration.md): copy into a clean consumer after installing the packed SDK; no source imports.
// Covers communication through the public entries: an envelope may carry its place on the task graph as a label (between
// any two steps, and it has to hold); a run bound to a step sends with a place it did not choose; a handoff names steps.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const project = mkdtempSync(join(tmpdir(), "letters-consumer-"));
const requests = [];
let turn = 0;
const say = (response, text) => {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "m", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
};
const callTool = (response, name, args) => {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 3 }, choices: [{ delta: { tool_calls: [{ index: 0, id: `c${String(turn)}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\ndata: [DONE]\n\n`);
};
const script = [];
const model = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  requests.push(JSON.parse(raw));
  script[turn++](response);
});
await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));
const endpoint = `http://127.0.0.1:${String(model.address().port)}/chat`;
const NODE = { dependsOn: [], onFailure: "block-for-human" };
const codeOf = async (fn) => { try { await fn(); } catch (error) { return error.code; } return undefined; };

const runtime = await createRuntime({
  app: { appId: "prologue.letters.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot: join(project, "store") }),
  preset: "local-agent",
  network: { model: true, loopback: true },
  posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
});
try {
  const a = await runtime.sessions.create();
  const b = await runtime.sessions.create();
  const c = await runtime.sessions.create();
  const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [
    { id: "p", title: "p", ...NODE, assignee: a.ref },
    { id: "k1", title: "k1", ...NODE, parent: "p", assignee: b.ref },
    { id: "k2", title: "k2", ...NODE, parent: "p", assignee: c.ref },
    { id: "g", title: "g", ...NODE, parent: "k1", assignee: c.ref },
  ] });
  const place = (from, to) => ({ board: board.ref.id, from, to });
  const send = (key, extra) => runtime.delivery.post({ to: b.ref, from: a.ref, kind: "request", body: "go", idempotencyKey: key, ...extra });

  // The App's own path: the place is an optional label, between any two steps; when given it has to hold.
  await send("none", {});
  await send("grand", { to: c.ref, scope: place("p", "g") });
  assert.equal(await codeOf(() => send("wrong-holder", { to: c.ref, scope: place("p", "k1") })), "DELIVERY_SCOPE_REFUSED");
  assert.equal(runtime.delivery.list({ to: b.ref }).length, 1, "only the unlabelled letter reached b");
  assert.equal(runtime.delivery.list({ to: c.ref }).length, 1, "the grandparent's letter reached c; the mislabelled one did not");
  const asked = await send("down", { scope: place("p", "k1") });
  assert.deepEqual(asked.scope, place("p", "k1"));
  await runtime.delivery.post({ to: a.ref, from: b.ref, kind: "reply", body: "done", idempotencyKey: "up", inReplyTo: asked.ref, scope: place("k1", "p") });
  assert.equal(await codeOf(() => runtime.delivery.post({ to: a.ref, from: b.ref, kind: "reply", body: "done", idempotencyKey: "fake", inReplyTo: asked.ref, scope: place("k2", "p") })), "DELIVERY_SCOPE_REFUSED");
  // A status or an injection needs no place; a letter between people never does.
  await runtime.delivery.post({ to: b.ref, from: a.ref, kind: "status", body: "x", idempotencyKey: "st" });
  await runtime.delivery.post({ to: b.ref, from: a.ref, kind: "request", body: "x", idempotencyKey: "people", audience: "people" });

  // A bound run: the model names only the recipient; the place comes from the run's own step.
  const credential = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const grant = await runtime.workspace.authorize({ path: project });
  const names = (body) => (body.tools ?? []).map((tool) => tool.function.name);
  script.push(
    (response) => say(response, "unbound"),
    (response) => callTool(response, "session-send", { to: b.ref.id, kind: "notice", body: "hello", idempotencyKey: "m1" }),
    (response) => callTool(response, "session-send", { to: c.ref.id, kind: "notice", body: "psst", idempotencyKey: "m2" }),
    (response) => say(response, "bound done"),
  );
  const begin = (key, extra) => runtime.startAgentRun({
    session: a,
    rootRef: grant.ref,
    start: { protocol: "openai-compatible", endpoint, credentialRef: credential, model: "m", messages: [{ role: "user", text: "go" }] },
    agent: { idempotencyKey: key, mode: "build" },
    ...extra,
  });
  const ended = (run) => new Promise((resolve) => {
    const texts = [];
    run.subscribe((event) => {
      if (event.type === "tool-result") texts.push(event.text);
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve({ type: event.type, texts });
    });
  });
  const plain = await begin("plain-run", {});
  assert.equal((await ended(plain.run)).type, "completed");
  assert.ok(!names(requests[0]).includes("session-send"), "an unbound run is not offered session-send");
  const parent = await begin("bound-run", { collaboration: { board: board.ref.id, node: "p" } });
  const done = await ended(parent.run);
  assert.equal(done.type, "completed");
  assert.ok(names(requests[1]).includes("session-send"), "a bound run is offered session-send");
  assert.match(done.texts[0], /envelope .* is queued/);
  assert.match(done.texts[1], /envelope .* is queued/);
  const hello = runtime.delivery.list({ to: b.ref }).find((one) => one.body === "hello");
  assert.deepEqual(hello.scope, place("p", "k1"));
  // c holds two steps (k2 and g): the label goes to the most recently active one, not a refusal.
  const psst = runtime.delivery.list({ to: c.ref }).find((one) => one.body === "psst");
  assert.ok(psst.scope !== undefined && ["k2", "g"].includes(psst.scope.to));
  console.log("task board letters consumer check passed: optional place, label accuracy, reply direction, derived place and bound-only sending through the public entry");
} finally {
  await runtime.shutdown();
  model.closeAllConnections();
  await new Promise((resolve) => model.close(resolve));
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
