import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { createLocalMemoryAuthority, createRuntime, DEFAULT_MEMORY_TAXONOMY, isTerminalEventType, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

describe("Runtime.replaceMemoryConfig", () => {
  const app = { appId: "prologue.memory-config", appVersion: "1.0.0" };
  const owner = { scope: "app", owner: app.appId } as const;
  const note = { ...owner, text: "Meet on the last Friday", origin: "calendar-settings" };
  const initial = { taxonomy: DEFAULT_MEMORY_TAXONOMY, matrix: { default: {} } };
  function withCalendar() {
    const values = [...initial.taxonomy.scenes.values, { id: "calendar", label: "Calendar" }];
    return { ...initial, taxonomy: { ...initial.taxonomy, scenes: { values, default: ["calendar"] } } };
  }
  async function ready() {
    const storageRoot = mkdtempSync(join(tmpdir(), "memory-config-"));
    const host = createNodeHost({ storageRoot });
    onTestFinished(async () => {
      await host.closeStorage();
      rmSync(storageRoot, { recursive: true, force: true });
    });
    const runtime = await createRuntime({
      app, host, preset: "local-agent", network: { model: true, loopback: true }, memoryAuthority: createLocalMemoryAuthority(),
      config: { memory: { ...initial, modelOrigin: "description" }, model: { maxOutputTokens: 321 } },
    });
    onTestFinished(async () => { await runtime.shutdown(); });
    return runtime;
  }

  it("新增场景立即可读写，默认视图一起换，替换失败仍用上次的配置", async () => {
    const runtime = await ready();
    const calendar = () => runtime.bindMemory({ consumer: "manager", currentScene: "calendar", purpose: "management" }).memory;
    await expect(calendar().write(note)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });

    const config = withCalendar();
    runtime.replaceMemoryConfig(config);
    config.taxonomy.scenes.values.pop();
    const view = calendar();
    const saved = await view.write(note);
    expect((await calendar().get(saved.ref))?.text).toBe(note.text);
    expect((await runtime.memory.write({ ...note, text: "Remind me at noon" })).meta.classification?.scenes).toEqual(["calendar"]);
    const draft = await runtime.memoryCandidates.propose(note, { expectedVersion: 0, operationId: "suggest" });
    expect(draft.meta.classification?.scenes).toEqual(["calendar"]);

    expect(() => runtime.replaceMemoryConfig({ taxonomy: initial.taxonomy })).toThrow(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    expect((await calendar().get(saved.ref))?.text).toBe(note.text);
    expect((await runtime.memoryCandidates.get(draft.ref))?.text).toBe(note.text);

    runtime.replaceMemoryConfig({});
    await expect(calendar().list(owner)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect((await view.get(saved.ref))?.text).toBe(note.text);
    expect((await runtime.memory.write(note)).meta.classification?.scenes).toEqual(["general"]);
    await runtime.shutdown();
    expect(() => runtime.replaceMemoryConfig(initial)).toThrow(expect.objectContaining({ code: "RUNTIME_NOT_READY" }));
  });

  it.each([false, true])("已有 Session 开跑时冻结新配置，带场景包=%s", async (packed) => {
    const runtime = await ready();
    const pack = { id: "calendar-pack", config: { memory: { ...initial, modelOrigin: "label" } } };
    const session = await runtime.sessions.create(packed ? { pack } : {});
    const reader = runtime.characters.create({ id: "reader", name: "Reader", role: "Read notes", tools: [], memoryPolicy: { recall: true, write: false } });
    let body = "";
    const server = createServer(async (request, response) => {
      for await (const chunk of request) body += chunk;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end('data: {"choices":[{"delta":{"content":"done"}}]}\n\ndata: [DONE]\n\n');
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing loopback endpoint");
      const config = withCalendar();
      runtime.replaceMemoryConfig(config);
      config.taxonomy.scenes.values.pop();
      const saved = await runtime.memory.write(note);
      const starting = runtime.startAgentRun({ session,
        start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`,
          model: "local", messages: [{ role: "user", text: "When do we meet?" }] },
        agent: { mode: "plan", toolNames: [], characterRef: reader.ref,
          memory: { recall: true, consumer: "agent", currentScene: "calendar", readMode: "explicit", pinned: [saved.ref] } },
      });
      runtime.replaceMemoryConfig({});
      const { run } = await starting;
      const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(event => { if (isTerminalEventType(event.type)) resolve(event); }));
      expect(terminal.type).toBe("completed");
      expect(body).toContain(note.text);
      // The App supplied the new taxonomy but omitted modelOrigin, so only the pack replaces the source with a label.
      expect(body.includes(note.origin)).toBe(!packed);
      expect(JSON.parse(body)).toMatchObject({ max_tokens: 321 });
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
