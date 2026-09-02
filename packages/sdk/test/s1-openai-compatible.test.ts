import { describe, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import type { ModelEvent, Run } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function waitForTerminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

describe("s1 openai-compatible", () => {
  it("handshakes, writes a credential without reading it back, and streams text", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    expect(runtime.state).toBe("ready");
    expect(runtime.identity.ownerSubjectId).toBe("test-owner");

    const secret = { plaintext: new Uint8Array([1, 2, 3, 4]) };
    const snapshot = await runtime.credentials.write({ label: "openai", secret });
    expect(secret.plaintext.byteLength).toBe(0);
    expect(snapshot.state).toBe("ready");
    expect(snapshot.label).toBe("openai");
    expect(snapshot).not.toHaveProperty("plaintext");
    expect(snapshot).not.toHaveProperty("secret");
    expect(JSON.stringify(snapshot)).not.toContain("1,2,3,4");

    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://example.test/v1/chat/completions",
      model: "gpt-test",
      credentialRef: snapshot.ref,
      messages: [{ role: "user", text: "hi" }],
    });
    const deltas: string[] = [];
    run.subscribe((event) => {
      if (event.type === "text-delta") {
        deltas.push(event.text);
      }
    });
    const terminal = await waitForTerminal(run);
    expect(terminal.type).toBe("completed");
    expect(deltas.join("")).toBe("Hello");
    expect(run.state).toBe("completed");
  });

  it("cancels an in-flight run", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const snapshot = await runtime.credentials.write({
      label: "openai",
      secret: { plaintext: new Uint8Array([9]) },
    });
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://example.test/v1/chat/completions",
      model: "gpt-test",
      credentialRef: snapshot.ref,
      messages: [{ role: "user", text: "hi" }],
    });
    await run.cancel();
    const terminal = await waitForTerminal(run);
    expect(terminal.type).toBe("cancelled");
    expect(run.state).toBe("cancelled");
  });

  it("rejects unsupported protocols without calling the host network", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const snapshot = await runtime.credentials.write({
      label: "openai",
      secret: { plaintext: new Uint8Array([9]) },
    });
    const session = await runtime.sessions.create();
    await expect(
      session.startRun({
        protocol: "unknown-protocol" as "openai-compatible",
        endpoint: "https://example.test/v1/chat/completions",
        model: "gpt-test",
        credentialRef: snapshot.ref,
        messages: [{ role: "user", text: "hi" }],
      }),
    ).rejects.toMatchObject({ code: "MODEL_PROTOCOL_UNSUPPORTED" });
  });

  it("surfaces a provider failure as a public error", async () => {
    const host = createMemoryHost({
      script: { fail: { code: "MODEL_HTTP_ERROR", message: "The model provider rejected the request." } },
    });
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const snapshot = await runtime.credentials.write({
      label: "openai",
      secret: { plaintext: new Uint8Array([9]) },
    });
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://example.test/v1/chat/completions",
      model: "gpt-test",
      credentialRef: snapshot.ref,
      messages: [{ role: "user", text: "hi" }],
    });
    const terminal = await waitForTerminal(run);
    expect(terminal.type).toBe("failed");
    if (terminal.type === "failed") {
      expect(terminal.error.code).toBe("MODEL_HTTP_ERROR");
      expect(JSON.stringify(terminal.error)).not.toMatch(/sk-|api[_-]?key/i);
    }
    expect(run.state).toBe("failed");
  });
});
