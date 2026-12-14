import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { collectRun, createRuntime, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const script = `const fs = require("fs");
  process.stdout.write("阶段一\\n");
  const started = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - started > 8000) process.exit(9);
    if (fs.existsSync("observer")) {
      clearInterval(timer);
      fs.writeFileSync("result", "acknowledged");
      process.stderr.write("done\\n");
    }
  }, 10);`;

it("delivers actual progress before process exit and keeps the live tail out of a restarted journal", async () => {
  let calls = 0;
  const server = createServer((request, response) => {
    request.resume();
    const output = ++calls === 1
      ? { type: "function_call", id: "fc", call_id: "call", name: "run-command",
          arguments: JSON.stringify({ executable: "node", argv: ["-e", script] }) }
      : { type: "message", role: "assistant", content: [{ type: "output_text", text: "ok" }] };
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.end("data: " + JSON.stringify({ type: "response.completed", response: { status: "completed", model: "example",
      output: [output], usage: { input_tokens: 10, output_tokens: 8 } } }) + "\r\n\r\n");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const root = await mkdtemp(join(tmpdir(), "command-live-"));
  const store = await mkdtemp(join(tmpdir(), "command-durable-"));
  onTestFinished(async () => {
    server.closeAllConnections();
    server.close();
    await Promise.all([root, store].map(path => rm(path, { recursive: true, force: true })));
  });
  const boot = () => createRuntime({ app: { appId: "prologue.command", appVersion: "1.0.0" },
    host: createNodeHost({ storageRoot: store }), preset: "local-agent", network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }] });
  let runtime = await boot();
  try {
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({ session, rootRef: (await runtime.workspace.authorize({ path: root })).ref,
      start: { protocol: "openai-responses", model: "example", endpoint: "http://127.0.0.1:" +
        String((server.address() as { port: number }).port) + "/v1/responses", messages: [{ role: "user", text: "Run." }] },
      agent: { idempotencyKey: "command", mode: "build", toolNames: ["run-command"] } });
    const events: ModelEvent[] = [];
    let ack: Promise<void> | undefined;
    run.subscribe(event => {
      events.push(event);
      if (event.type === "command-progress" && event.tail?.includes("阶段一")) {
        ack ??= writeFile(join(root, "observer"), "seen");
      }
    });
    const result = await collectRun(run, { maxEvents: 100, maxTextChars: 1000, signal: AbortSignal.timeout(15000) });
    await ack;
    expect(result.terminal).toMatchObject({ type: "completed" });
    const phases = events.filter(e => e.type === "command-progress");
    expect(phases.map(p => p.phase)).toEqual(["authorized", "dispatched", "running", "running", "running", "finished"]);
    expect(phases.map(p => p.bytes)).toEqual([undefined, undefined, 0, 10, 15, 15]);
    expect(phases[3]?.tail).toEqual(["阶段一"]);
    expect(phases[4]?.tail).toEqual(["阶段一", "done"]);
    expect(events.findIndex(e => e.type === "command-receipt")).toBeGreaterThan(events.indexOf(phases.at(-1)!));
    expect(await readFile(join(root, "result"), "utf8")).toBe("acknowledged");
    await runtime.shutdown();
    runtime = await boot();
    const resumed = (await runtime.sessions.open(session.ref))!;
    const ledger = await resumed.replay(run.ref);
    const persisted = ledger.filter(e => e.type === "command-progress");
    expect(persisted.map(e => e.phase)).toEqual(["authorized", "dispatched", "running", "finished"]);
    expect(persisted.every(e => e.tail === undefined)).toBe(true);
    expect(ledger.filter(e => e.type === "command-receipt")).toMatchObject([{ callId: "call", commandId: phases[0]!.commandId }]);
  } finally {
    await runtime.shutdown();
  }
}, 24000);
