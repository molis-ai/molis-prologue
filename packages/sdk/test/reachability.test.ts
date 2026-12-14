import { expect, it } from "vitest";
import { assembleAgentContext, collectRun, createRuntime, type Notification } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

// 其他槽的替换行为由 slot-injection、memory、compaction、exporter 和 document 各自覆盖。
// MCP 服务端发起的征求走 mcp-elicit.live 的真实进程。
it("routes the configured tool through Agent context, model follow-up, replay and notification", async () => {
  const probe: MemoryHostPrepareProbe = {};
  const call = { index: 0, id: "r1", function: { name: "read", arguments: JSON.stringify({ path: "a.txt" }) } };
  const frame = (delta: object) => ({ frames: ["data: " + JSON.stringify({ choices: [{ delta }] }) + "\n", "data: [DONE]\n"] });
  const host = createMemoryHost({
    files: { "a.txt": "original" },
    script: { turns: [frame({ tool_calls: [call] }), frame({ content: "done" })] },
  }, probe);
  const order: string[] = [];
  const notified = Promise.withResolvers<Notification>();
  const runtime = await createRuntime({
    app: { appId: "acme.editor", appVersion: "1.0.0" }, host, preset: "local-agent", network: { model: true },
    config: { delivery: { notify: "always" } },
    onRunSettled: value => { order.push("settled"); notified.resolve(value); },
    slots: {
      "context-pack": { version: "1", impl: async input => {
        order.push("context");
        return assembleAgentContext(input);
      } },
      "tool-executor": { version: "1", impl: async request => {
        order.push(request.registration.name);
        return "answer from supplied slot";
      } },
    },
  });
  try {
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("example") } });
    const root = await runtime.workspace.authorize({ path: "/virtual" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({ session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions",
        model: "test", credentialRef: credential.ref, messages: [{ role: "user", text: "read a.txt" }] },
      agent: { idempotencyKey: "read-via-slot", mode: "plan", toolNames: ["read"] } });
    await collectRun(run, { maxEvents: 100, maxTextChars: 2000, signal: AbortSignal.timeout(8000) });
    expect((await session.replay(run.ref)).filter(event => event.type === "tool-result"))
      .toMatchObject([{ name: "read", outcome: "returned", callId: "r1", text: expect.stringContaining("answer from supplied slot") }]);
    const second = JSON.parse(probe.bodies![1]!) as { messages: { role: string; content: string }[] };
    expect(second.messages.filter(m => m.role === "tool")).toMatchObject([
      { content: expect.stringContaining("answer from supplied slot") },
    ]);
    expect(await notified.promise).toMatchObject({ sessionRef: session.ref, runRef: run.ref, outcome: "completed" });
    expect(order).toEqual(["context", "read", "settled"]);
  } finally { await runtime.shutdown(); }
});
