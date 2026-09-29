import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * The App's last check before model bytes leave (`beforeModelDispatch`) said no: a Character was disabled, a grant
 * withdrawn. That is a denial, not a network failure — nothing was sent, and sending again or to a fallback target
 * gets the same answer. It used to surface as `MODEL_NETWORK_FAILED`, which sent people off to check their network.
 */
function end(run: Run) {
  return new Promise<ModelEvent[]>((resolve, reject) => {
    const events: ModelEvent[] = [];
    const timer = setTimeout(() => reject(new Error(`Run did not finish: ${events.map(e => e.type).join(",")}`)), 8000);
    run.subscribe(event => { events.push(event); if (["completed", "failed", "cancelled"].includes(event.type)) { clearTimeout(timer); resolve(events); } });
  });
}
function say(response: ServerResponse) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "provider-model", choices: [{ delta: { content: "answered" } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}
async function fixture(guard: () => Promise<void>) {
  const home = mkdtempSync(join(tmpdir(), "prologue-dispatch-denied-"));
  const requests: unknown[] = [];
  const server = createServer(async (request, response) => { let raw = ""; for await (const chunk of request) raw += chunk; requests.push(JSON.parse(raw)); say(response); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing endpoint");
  const host = createNodeHost({ storageRoot: join(home, "store"), beforeModelDispatch: guard });
  const runtime = await createRuntime({ app: { appId: "prologue.dispatch-denied", appVersion: "1.0.0" }, host, preset: "local-agent",
    network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" }, permissionMode: { mode: "ask-always" } });
  const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const target = (model: string) => ({ protocol: "openai-compatible" as const, endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model });
  return { runtime, requests, target, async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); } };
}

it("an agent round the App refuses fails as a denial with the App's reason, sends nothing and does not fall back", async () => {
  const f = await fixture(async () => { throw new Error("Character disabled"); });
  try {
    const session = await f.runtime.sessions.create();
    const { run } = await f.runtime.startAgentRun({ session, workspace: "none", history: "session",
      start: { ...f.target("primary"), fallback: [f.target("backup")], messages: [{ role: "user", text: "task" }] },
      agent: { idempotencyKey: "denied", toolNames: [] } });
    const events = await end(run);
    const last = events.at(-1);
    expect(last?.type).toBe("failed");
    if (last?.type !== "failed") return;
    expect(last.error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(last.error.safeMessage).toMatch(/Character disabled/);
    expect(events.some(event => event.type === "fallback")).toBe(false);
    expect(f.requests).toHaveLength(0);
  } finally { await f.close(); }
});

it("a one-shot run the App refuses fails as a denial, not a network failure", async () => {
  const f = await fixture(async () => { throw new Error("grant withdrawn"); });
  try {
    const session = await f.runtime.sessions.create({ ephemeral: true });
    const run = await session.startRun({ ...f.target("primary"), messages: [{ role: "user", text: "hello" }], timeoutMs: 5000 });
    const last = (await end(run)).at(-1);
    expect(last?.type).toBe("failed");
    if (last?.type !== "failed") return;
    expect(last.error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(last.error.safeMessage).toMatch(/grant withdrawn/);
    expect(f.requests).toHaveLength(0);
  } finally { await f.close(); }
});

it("cancelling while the App is still deciding stays a cancellation", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const f = await fixture(async () => { entered.resolve(); await release.promise; });
  try {
    const session = await f.runtime.sessions.create({ ephemeral: true });
    const run = await session.startRun({ ...f.target("primary"), messages: [{ role: "user", text: "hello" }], timeoutMs: 5000 });
    const ended = end(run);
    await entered.promise;
    await run.cancel();
    expect((await ended).at(-1)?.type).toBe("cancelled");
    expect(f.requests).toHaveLength(0);
  } finally { release.resolve(); await f.close(); }
});
