import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createRuntime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { bound } from "./support/bound.js";

const cleanup: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const APP = { appId: "prologue.work-injection.live", appVersion: "1.0.0" };
const say = (text: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;

it("SAI-07/10: Node HTTP consumes an ordinary Work notice live; a later notice survives two hours and process reopen without an automatic Run", async () => {
  const home = mkdtempSync(join(tmpdir(), "prologue-work-notice-"));
  cleanup.push(() => rmSync(home, { recursive: true, force: true }));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), bodies: string[] = [];
  let board = "";
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk;
    bodies.push(body); response.writeHead(200, { "content-type": "text/event-stream" });
    if (bodies.length === 1) {
      entered.resolve(); await release.promise;
      response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "read", function: { name: "board-read", arguments: JSON.stringify({ board }) } }] } }] })}\n\ndata: [DONE]\n\n`);
    } else response.end(say("read the Work notice"));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(async () => { release.resolve(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No loopback endpoint");
  const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: home }), preset: "local-agent", network: { model: true, loopback: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
  cleanup.push(() => runtime.shutdown(), () => release.resolve());
  const target = await bound(runtime); board = target.collaboration.board;
  const from = await runtime.sessions.create(), credentialRef = (await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
  const model = { protocol: "openai-compatible" as const, endpoint: `http://127.0.0.1:${address.port}/chat`, model: "scripted", credentialRef };
  const launched = await runtime.startAgentRun({ ...target, workspace: "app", start: { ...model, messages: [{ role: "user", text: "parent working" }] },
    agent: { idempotencyKey: "parent", mode: "build", toolNames: ["board-read"] } });
  await entered.promise;
  const receive = async (key: string) => {
    const envelope = runtime.delivery.receiveInjection({ to: target.session.ref, from: from.ref, body: `Work notice ${key}`, idempotencyKey: key }, Date.now());
    await runtime.delivery.flush(); await runtime.acceptInjection({ envelope: envelope.ref, accepted: true }); await runtime.delivery.flush(); return envelope;
  };
  const live = await receive("live"); release.resolve();
  await vi.waitFor(() => expect(launched.run.state).toBe("completed"));
  expect(bodies).toHaveLength(2); expect(bodies[0]).not.toContain(live.body); expect(bodies[1]).toContain(live.body);
  expect(await target.session.pendingInjections()).toEqual([]);
  const after = await receive("after-parent-end");
  expect(await target.session.terminalRuns()).toHaveLength(1);
  await runtime.shutdown();
  const count = bodies.length;
  const program = `
    import { createRuntime } from './packages/sdk/dist/index.js';
    import { createNodeHost } from './packages/sdk/dist/node.js';
    const data = JSON.parse(process.argv[1]);
    const host = createNodeHost({storageRoot:data.home}), readClock = host.readClock.bind(host);
    host.readClock = async () => ({...await readClock(), wallTimeMs: Date.now() + 7200000});
    const runtime = await createRuntime({app:data.app,host,preset:'local-agent',network:{model:true,loopback:true}});
    const session = await runtime.sessions.open(data.target);
    const before = {pending:await session.pendingInjections(),runs:await session.terminalRuns()};
    const credentialRef = (await runtime.credentials.write({label:'synthetic-reopened',secret:{plaintext:new TextEncoder().encode('test-only')}})).ref;
    const next = await runtime.startAgentRun({session,collaboration:data.collaboration,workspace:'app',history:'session',
      start:{...data.model,credentialRef,messages:[{role:'user',text:'explicitly continue'}]},agent:{idempotencyKey:'explicit-next',mode:'build',toolNames:[]}});
    while (!['completed','failed','cancelled'].includes(next.run.state)) await new Promise(resolve=>setTimeout(resolve,10));
    const replay = await session.replay(next.run.ref);
    await runtime.acceptInjection({envelope:data.envelope,accepted:true});
    const after = await session.pendingInjections();
    await runtime.shutdown(); process.stdout.write(JSON.stringify({before,after,replay,state:next.run.state}));
  `;
  const reopened = JSON.parse((await promisify(execFile)(process.execPath, ["--input-type=module", "-e", program,
    JSON.stringify({ app: APP, home, target: target.session.ref, collaboration: target.collaboration, model, envelope: after.ref })], { cwd: process.cwd() })).stdout);
  expect(reopened.before.runs).toHaveLength(1); expect(reopened.before.pending.map((one: {text: string}) => one.text)).toEqual([after.body]);
  expect(reopened.state, JSON.stringify(reopened.replay.filter((one: {type:string}) => one.type === "failed"))).toBe("completed"); expect(reopened.after).toEqual([]);
  expect(bodies).toHaveLength(count + 1); expect(bodies.at(-1)).toContain(after.body);
  expect(reopened.replay.filter((one: {type: string; text?: string}) => one.type === "prompt" && one.text?.includes(after.body))).toHaveLength(1);
}, 30_000);
