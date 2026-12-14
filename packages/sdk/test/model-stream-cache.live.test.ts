import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { expect, it } from "vitest";
import { collectRun, createRuntime, isTerminalEventType } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

async function fixture() {
  const store = mkdtempSync(join(tmpdir(), "prologue-wire-"));
  const bodies: string[] = [];
  const closed = Promise.withResolvers<void>();
  const server = createServer(async (req, res) => {
    let body = "";
    req.setEncoding("utf8");
    for await (const part of req) body += part;
    bodies.push(body);
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (req.url === "/stream") {
      res.once("close", () => closed.resolve());
      res.write('data: {"choices":[{"delta":{"content":"first"}}]}\n\n');
      return;
    }
    res.end('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n\ndata: {"type":"message_stop"}\n\n');
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("missing address");
  const runtime = await createRuntime({ app: { appId: "acme.wire", appVersion: "1.0.0" },
    host: createNodeHost({ storageRoot: store }), preset: "local-agent", network: { model: true, loopback: true } });
  const session = await runtime.sessions.create();
  const key = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
  return { runtime, session, credentialRef: key.ref, bodies, closed: closed.promise, origin: `http://127.0.0.1:${addr.port}`,
    async close() {
      server.closeAllConnections();
      server.close();
      await runtime.shutdown();
      rmSync(store, { force: true, recursive: true });
    } };
}

it("cancels an open SSE after the first visible chunk, closes the socket and stores only one terminal", async () => {
  const f = await fixture();
  try {
    const run = await f.session.startRun({ protocol: "openai-compatible", model: "test", endpoint: f.origin + "/stream",
      credentialRef: f.credentialRef, messages: [{ role: "user", text: "begin" }] });
    const first = Promise.withResolvers<string>();
    run.subscribe(e => {
      if (e.type === "text-delta") first.resolve(e.text);
      if (isTerminalEventType(e.type)) first.resolve("");
    });
    expect(await first.promise).toBe("first");
    await run.cancel();
    await f.closed;
    expect(f.bodies).toHaveLength(1);
    const ledger = await f.session.replay(run.ref);
    expect(ledger.filter(e => e.type === "text-delta").map(e => e.text).join("")).toBe("first");
    expect(ledger.filter(e => isTerminalEventType(e.type)).map(e => e.type)).toEqual(["cancelled"]);
  } finally { await f.close(); }
});

it("sends the same cacheable bytes across actual requests and leaves changing data outside", async () => {
  const f = await fixture();
  try {
    for (const turn of [1, 2]) {
      const { run } = await f.runtime.startAgentRun({
        session: f.session, ...(turn === 2 ? { history: "session" as const } : {}),
        start: { protocol: "anthropic-compatible", model: "test", endpoint: f.origin + "/messages",
          credentialRef: f.credentialRef, promptCache: "best-effort",
          messages: [{ role: "system", text: "固定说明" }, { role: "user", text: `turn ${turn}` }] },
        agent: { idempotencyKey: `cache-${turn}`, mode: "plan", toolNames: [] },
        context: { dynamicInstructions: [{ origin: "app:turn", text: `status-${turn}` }] },
      });
      await collectRun(run, { maxEvents: 100, maxTextChars: 2048, signal: AbortSignal.timeout(5000) });
      expect(run.state).toBe("completed");
    }
    expect(f.bodies).toHaveLength(2);
    const parts = f.bodies.map((body, index) => {
      const { system, messages } = JSON.parse(body) as { system: { text: string; cache_control?: unknown }[]; messages: unknown[] };
      expect(system).toHaveLength(2);
      expect(system[0]).toMatchObject({ text: expect.stringContaining("固定说明"), cache_control: { type: "ephemeral" } });
      expect(system[0]!.text).not.toContain("status-");
      expect(system[1]!.text).toContain(`status-${index + 1}`);
      expect(system[1]!.cache_control).toBeUndefined();
      expect(JSON.stringify(messages)).toContain(`turn ${index + 1}`);
      // Compare the exact bytes observed by the receiver, including whitespace.
      const encoded = JSON.stringify(system[0]);
      const offset = body.indexOf(encoded);
      expect(offset).toBeGreaterThanOrEqual(0);
      return Buffer.from(body.slice(offset, offset + encoded.length));
    });
    expect(parts[0]).toEqual(parts[1]);
  } finally { await f.close(); }
});
